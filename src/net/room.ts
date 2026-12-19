import Peer from 'peerjs';
import type { DataConnection } from 'peerjs';
import type { GameId, GameSettings } from '../types';
import { randomCode, normalizeCode } from './codes';

export { randomCode, normalizeCode };

/**
 * Peer ids are prefixed and uppercased so a room can be joined with a short code.
 * PeerJS lets us choose our own id, so the host claims `cointable-ABCDE`.
 */
const ID_PREFIX = 'cointable-';

/** How long a disconnected seat is kept before it folds/forfeits. */
export const DISCONNECT_GRACE_MS = 20000;
/** How long a client waits for a dropped link to recover before settling. */
export const CLIENT_GRACE_MS = 12000;

export interface LobbyPlayer {
  seat: number;
  name: string;
  ready: boolean;
}

export type ClientMsg =
  | { t: 'hello'; name: string }
  | { t: 'ready' }
  | { t: 'action'; action: unknown }
  | { t: 'bye' };

export type HostMsg =
  | {
      t: 'lobby';
      code: string;
      gameId: GameId;
      seats: number;
      startingChips: number;
      stake: number;
      settings?: GameSettings;
      players: LobbyPlayer[];
      /** Seats whose connection dropped and are inside the grace period. */
      lost: number[];
    }
  | { t: 'start'; seat: number; players: { name: string; chips: number }[] }
  | { t: 'state'; state: unknown }
  | { t: 'presence'; lost: number[] }
  | { t: 'closed'; reason: 'host-left' | 'full' | 'error'; message?: string };

interface HostCallbacks {
  gameId: GameId;
  seats: number;
  startingChips: number;
  stake: number;
  settings?: GameSettings;
  name: string;
  onLobby: (players: LobbyPlayer[], lost: number[]) => void;
  onPresence?: (lost: number[]) => void;
  onReady: (seat: number) => void;
  onAction: (seat: number, action: unknown) => void;
  onLeave: (seat: number) => void;
  onError: (message: string) => void;
}

/**
 * Host side of a room. The host is always seat 0; clients get the next free seat.
 * Every message is JSON-serialisable because game state travels as plain data.
 * A dropped connection is kept for a grace period (so a short network blip
 * does not lose the seat); if it does not recover the seat is dropped and the
 * game module folds/forfeits it.
 */
export class HostRoom {
  code = '';
  players: LobbyPlayer[] = [];
  started = false;
  private callbacks: HostCallbacks;
  private peer: Peer | null = null;
  private conns = new Map<number, DataConnection>();
  private seatByPeer = new Map<string, number>();
  private lostSeats = new Set<number>();
  private graceTimers = new Map<number, number>();
  private closed = false;

  constructor(callbacks: HostCallbacks) {
    this.callbacks = callbacks;
    this.players = [{ seat: 0, name: callbacks.name, ready: false }];
  }

  /** Opens the peer, retrying with a fresh code if an id is taken. */
  async open(attempt = 0): Promise<string> {
    if (attempt > 5) throw new Error('Could not allocate a room code');
    return new Promise<string>((resolve, reject) => {
      const code = randomCode();
      const peer = new Peer(ID_PREFIX + code, { debug: 0 });
      let settled = false;

      const timeout = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        peer.destroy();
        reject(new Error('Connection to the signalling server timed out'));
      }, 15000);

      peer.on('open', () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        this.peer = peer;
        this.code = code;
        resolve(code);
      });

      peer.on('connection', (conn) => this.attach(conn));

      peer.on('error', (err) => {
        const type = (err as { type?: string }).type;
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          peer.destroy();
          if (type === 'unavailable-id' || type === 'network') {
            this.open(attempt + 1).then(resolve, reject);
          } else {
            reject(err);
          }
          return;
        }
        if (!this.closed) this.callbacks.onError(err.message || String(type));
      });

      peer.on('disconnected', () => {
        // The signalling socket dropped; direct WebRTC links still work.
        if (!this.closed) {
          try {
            peer.reconnect();
          } catch {
            /* ignore */
          }
        }
      });
    });
  }

  private freeSeat(): number {
    for (let seat = 1; seat < this.callbacks.seats; seat++) {
      if (!this.players.some((p) => p.seat === seat)) return seat;
    }
    return -1;
  }

  private attach(conn: DataConnection) {
    conn.on('data', (raw) => {
      const msg = raw as ClientMsg;
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'hello') {
        this.handleHello(conn, msg.name);
        return;
      }
      const seat = this.seatByPeer.get(conn.peer);
      if (seat === undefined) return;
      // Any traffic from a seat inside its grace period means the link is back.
      if (this.lostSeats.has(seat)) this.recoverSeat(seat);

      if (msg.t === 'ready') {
        const player = this.players.find((p) => p.seat === seat);
        if (!player) return;
        player.ready = true;
        this.callbacks.onReady(seat);
        this.pushLobby();
      } else if (msg.t === 'action') {
        this.callbacks.onAction(seat, msg.action);
      } else if (msg.t === 'bye') {
        this.leaveSeat(conn);
      }
    });
    conn.on('close', () => this.markLost(conn));
    conn.on('error', () => this.markLost(conn));
    // Abrupt disconnects (closed tab / lost network) surface here first; a
    // short blip often returns to 'connected' inside the grace window.
    conn.on('iceStateChanged', (state) => {
      const seat = this.seatByPeer.get(conn.peer);
      if (seat === undefined) return;
      if (state === 'connected') {
        if (this.lostSeats.has(seat)) this.recoverSeat(seat);
      } else if (state === 'disconnected' || state === 'failed' || state === 'closed') {
        this.markLost(conn);
      }
    });
  }

  private handleHello(conn: DataConnection, name: string) {
    if (this.seatByPeer.has(conn.peer)) return;
    const seat = this.freeSeat();
    if (seat < 0 || this.started) {
      this.sendRaw(conn, { t: 'closed', reason: 'full' });
      window.setTimeout(() => conn.close(), 200);
      return;
    }
    this.seatByPeer.set(conn.peer, seat);
    this.conns.set(seat, conn);
    this.players.push({ seat, name: String(name || 'Player').slice(0, 16), ready: false });
    this.pushLobby();
  }

  private lostList(): number[] {
    return [...this.lostSeats].sort((a, b) => a - b);
  }

  private broadcastPresence() {
    const lost = this.lostList();
    this.broadcast({ t: 'presence', lost });
    this.callbacks.onPresence?.(lost);
  }

  /** Marks a seat as disconnected and starts its grace timer. */
  private markLost(conn: DataConnection) {
    const seat = this.seatByPeer.get(conn.peer);
    if (seat === undefined || this.lostSeats.has(seat)) return;
    this.lostSeats.add(seat);
    const timer = window.setTimeout(() => this.finalizeLost(seat), DISCONNECT_GRACE_MS);
    this.graceTimers.set(seat, timer);
    this.broadcastPresence();
  }

  /** The connection came back inside the grace period. */
  private recoverSeat(seat: number) {
    const timer = this.graceTimers.get(seat);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      this.graceTimers.delete(seat);
    }
    if (!this.lostSeats.delete(seat)) return;
    this.broadcastPresence();
  }

  /** Grace period expired: the seat leaves and the module folds/forfeits it. */
  private finalizeLost(seat: number) {
    this.graceTimers.delete(seat);
    if (!this.lostSeats.delete(seat)) return;
    for (const [peerId, mapped] of this.seatByPeer) {
      if (mapped === seat) this.seatByPeer.delete(peerId);
    }
    const conn = this.conns.get(seat);
    this.conns.delete(seat);
    this.players = this.players.filter((p) => p.seat !== seat);
    try {
      conn?.close();
    } catch {
      /* ignore */
    }
    this.pushLobby();
    this.callbacks.onLeave(seat);
  }

  /** Intentional leave (the client sent "bye"): drop the seat right away. */
  private leaveSeat(conn: DataConnection) {
    const seat = this.seatByPeer.get(conn.peer);
    if (seat === undefined) return;
    const timer = this.graceTimers.get(seat);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      this.graceTimers.delete(seat);
    }
    this.lostSeats.delete(seat);
    this.seatByPeer.delete(conn.peer);
    this.conns.delete(seat);
    this.players = this.players.filter((p) => p.seat !== seat);
    this.pushLobby();
    this.callbacks.onLeave(seat);
    try {
      conn.close();
    } catch {
      /* ignore */
    }
  }

  private sendRaw(conn: DataConnection, msg: HostMsg) {
    try {
      conn.send(msg);
    } catch {
      /* connection died; the close handler cleans up */
    }
  }

  pushLobby() {
    const lost = this.lostList();
    // Keep the host's own lobby UI in sync, then tell every client.
    this.callbacks.onLobby(this.players.slice(), lost);
    this.broadcast({
      t: 'lobby',
      code: this.code,
      gameId: this.callbacks.gameId,
      seats: this.callbacks.seats,
      startingChips: this.callbacks.startingChips,
      stake: this.callbacks.stake,
      settings: this.callbacks.settings,
      players: this.players,
      lost,
    });
  }

  broadcast(msg: HostMsg) {
    for (const conn of this.conns.values()) this.sendRaw(conn, msg);
  }

  sendToSeat(seat: number, msg: HostMsg) {
    const conn = this.conns.get(seat);
    if (conn) this.sendRaw(conn, msg);
  }

  start(players: { name: string; chips: number }[]) {
    this.started = true;
    for (const [seat, conn] of this.conns) {
      this.sendRaw(conn, { t: 'start', seat, players });
    }
  }

  broadcastState(state: unknown) {
    this.broadcast({ t: 'state', state });
  }

  close(reason: 'host-left' | 'error' = 'host-left') {
    if (this.closed) return;
    this.closed = true;
    for (const timer of this.graceTimers.values()) window.clearTimeout(timer);
    this.graceTimers.clear();
    this.broadcast({ t: 'closed', reason });
    for (const conn of this.conns.values()) {
      try {
        conn.close();
      } catch {
        /* ignore */
      }
    }
    this.conns.clear();
    try {
      this.peer?.destroy();
    } catch {
      /* ignore */
    }
    this.peer = null;
  }
}

/** Client side: joins a host peer and queues messages until a handler is attached. */
export class ClientRoom {
  seat = -1;
  players: { name: string; chips: number }[] = [];
  budget = 0;
  seats = 0;
  gameId: GameId | '' = '';
  private peer: Peer;
  private conn: DataConnection;
  private handler: ((msg: HostMsg) => void) | null = null;
  private queue: HostMsg[] = [];
  private closeHandler: ((reason: string) => void) | null = null;
  private closedReason: string | null = null;
  private statusHandler: ((status: 'connected' | 'reconnecting') => void) | null = null;
  private reconnectTimer = 0;

  private constructor(peer: Peer, conn: DataConnection) {
    this.peer = peer;
    this.conn = conn;
    conn.on('data', (raw) => {
      // Data arriving means the link is alive again.
      if (this.reconnectTimer) {
        window.clearTimeout(this.reconnectTimer);
        this.reconnectTimer = 0;
        this.statusHandler?.('connected');
      }
      this.receive(raw as HostMsg);
    });
    conn.on('close', () => this.finish('room-closed'));
    conn.on('error', () => this.finish('connection-error'));
    conn.on('iceStateChanged', (state) => {
      if (state === 'connected') {
        if (this.reconnectTimer) {
          window.clearTimeout(this.reconnectTimer);
          this.reconnectTimer = 0;
        }
        this.statusHandler?.('connected');
      } else if (state === 'disconnected') {
        // Give the direct link a grace window to recover before giving up.
        this.statusHandler?.('reconnecting');
        if (!this.reconnectTimer) {
          this.reconnectTimer = window.setTimeout(() => this.finish('connection-lost'), CLIENT_GRACE_MS);
        }
      } else if (state === 'failed' || state === 'closed') {
        this.finish('connection-lost');
      }
    });
  }

  static connect(code: string, name: string): Promise<ClientRoom> {
    return new Promise((resolve, reject) => {
      const peer = new Peer({ debug: 0 });
      let settled = false;

      const fail = (message: string) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        try {
          peer.destroy();
        } catch {
          /* ignore */
        }
        reject(new Error(message));
      };

      const timeout = window.setTimeout(() => fail('Connection timed out'), 20000);

      peer.on('error', (err) => fail((err as { message?: string }).message || 'Connection failed'));

      peer.on('open', () => {
        const conn = peer.connect(ID_PREFIX + normalizeCode(code), {
          reliable: true,
          serialization: 'json',
        });
        conn.on('open', () => {
          if (settled) return;
          const room = new ClientRoom(peer, conn);
          // Send hello only after listeners exist so nothing is missed.
          try {
            conn.send({ t: 'hello', name } satisfies ClientMsg);
          } catch (err) {
            fail((err as Error).message);
            return;
          }
          settled = true;
          window.clearTimeout(timeout);
          resolve(room);
        });
        conn.on('error', (err) => {
          if (!settled) fail((err as { message?: string }).message || 'Could not reach the room');
        });
      });
    });
  }

  private receive(msg: HostMsg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'start') {
      this.seat = msg.seat;
      this.players = msg.players;
    } else if (msg.t === 'lobby') {
      this.budget = msg.startingChips;
      this.seats = msg.seats;
      this.gameId = msg.gameId;
    } else if (msg.t === 'closed') {
      this.finish(msg.reason);
      return;
    }
    if (this.handler) this.handler(msg);
    else this.queue.push(msg);
  }

  private finish(reason: string) {
    if (this.closedReason) return;
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = 0;
    }
    this.closedReason = reason;
    const handle = this.closeHandler;
    if (handle) handle(reason);
    else this.queue.push({ t: 'closed', reason: 'host-left' });
  }

  onMessage(handler: (msg: HostMsg) => void) {
    this.handler = handler;
    const pending = this.queue;
    this.queue = [];
    for (const msg of pending) handler(msg);
  }

  onClose(handler: (reason: string) => void) {
    this.closeHandler = handler;
    // The socket may already be gone before the UI attaches its handler.
    if (this.closedReason) handler(this.closedReason);
  }

  onStatus(handler: (status: 'connected' | 'reconnecting') => void) {
    this.statusHandler = handler;
  }

  get isClosed() {
    return this.closedReason !== null;
  }

  send(msg: ClientMsg) {
    try {
      this.conn.send(msg);
    } catch {
      /* the close handler will surface the disconnect */
    }
  }

  close() {
    try {
      this.conn.send({ t: 'bye' } satisfies ClientMsg);
    } catch {
      /* ignore */
    }
    window.setTimeout(() => {
      try {
        this.conn.close();
      } catch {
        /* ignore */
      }
      try {
        this.peer.destroy();
      } catch {
        /* ignore */
      }
    }, 60);
  }
}
