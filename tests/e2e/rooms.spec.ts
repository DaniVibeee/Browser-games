import { test, expect, type BrowserContext, type Page } from '@playwright/test';

/**
 * Phase 5 multiplayer check: two separate browser contexts talk through the real
 * PeerJS transport (public broker, direct WebRTC) — the host creates a Ludo room,
 * a guest joins with the code, both ready up, the host's roll is synced to the
 * guest, and when the guest drops the host sees the "connection lost" banner
 * and, after the 20 s grace period, the forfeit and the results table.
 *
 * Runs once (desktop project) because it uses two explicit contexts and takes
 * ~30 s (mostly the grace period). Needs internet access to the PeerJS broker.
 */

function watch(page: Page, errors: string[], label: string) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`${label} console: ${msg.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`${label} pageerror: ${error.message}`));
}

async function openLudoSetup(page: Page) {
  await page.goto('/');
  await expect(page.locator('.game-card')).toHaveCount(10);
  await page.locator('.game-card').nth(9).click(); // Ludo
  await expect(page.locator('.btn.primary.lg.block')).toBeVisible();
}

test.describe('Multiplayer room over PeerJS', () => {
  test('create → join → ready → start → roll sync → disconnect grace → forfeit → results', async ({ browser }) => {
    test.skip(test.info().project.name === 'mobile', 'two-context room test runs once on desktop');
    test.setTimeout(150_000);

    const hostCtx: BrowserContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    // Make the host's first roll a 6 (otherwise a 1–5 in the opening position has
    // no legal move and the reducer clears the die before the state is broadcast).
    await hostCtx.addInitScript(() => {
      const cryptoObj = window.crypto;
      const original = cryptoObj.getRandomValues.bind(cryptoObj);
      Object.defineProperty(cryptoObj, 'getRandomValues', {
        configurable: true,
        writable: true,
        value(arr: Uint8Array) {
          if (arr && arr.length === 1) {
            arr[0] = 5;
            return arr;
          }
          return original(arr);
        },
      });
    });
    const guestCtx: BrowserContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const host = await hostCtx.newPage();
    const guest = await guestCtx.newPage();
    const errors: string[] = [];
    watch(host, errors, 'host');
    watch(guest, errors, 'guest');

    try {
      // 1. Host creates a room.
      await openLudoSetup(host);
      await host.locator('.seg-btn').filter({ hasText: /Създай стая|Create room/i }).click();
      await host.locator('.btn.primary.lg.block').click();
      await expect(host.locator('.lobby-code')).toBeVisible({ timeout: 30_000 });
      const code = (await host.locator('.lobby-code').innerText()).trim();
      expect(code).toMatch(/^[A-Z0-9]{5}$/);

      // 2. Guest joins with that code.
      await openLudoSetup(guest);
      await guest.locator('.seg-btn').filter({ hasText: /Влез в стая|Join room/i }).click();
      await guest.locator('#room-code').fill(code);
      await guest.locator('#player-name').fill('Guest');
      await guest.locator('.btn.primary.lg.block').click();

      // 3. Both lobbies see two players.
      await expect(host.locator('.player-row')).toHaveCount(2, { timeout: 30_000 });
      await expect(guest.locator('.player-row')).toHaveCount(2, { timeout: 30_000 });

      // 4. Guest readies, host starts; both land on the Ludo board.
      await guest.locator('.btn.primary.lg.block').click(); // Ready
      await expect(host.locator('.btn.primary.lg.block')).toBeEnabled({ timeout: 15_000 });
      await host.locator('.btn.primary.lg.block').click(); // Start game
      await expect(host.locator('.ludo-board')).toBeVisible({ timeout: 25_000 });
      await expect(guest.locator('.ludo-board')).toBeVisible({ timeout: 25_000 });

      // 5. Host rolls: the guest receives the host-authoritative state and shows the die.
      const roll = host.getByRole('button', { name: /Хвърли зара|Roll the dice/i }).first();
      await expect(roll).toBeVisible({ timeout: 15_000 });
      await roll.click();
      await expect(guest.locator('.ludo-dice [role="img"]')).toHaveAttribute('aria-label', /^[1-6]$/, {
        timeout: 15_000,
      });

      // 6. Guest drops: host sees the connection-lost banner immediately…
      await guest.close();
      await expect(host.locator('.conn-banner')).toBeVisible({ timeout: 20_000 });
      await expect(host.locator('.conn-banner')).toContainText(/Връзката е загубена|Connection lost/i);

      // …and after the 20 s grace period the seat forfeits, host wins the pot and sees results.
      await expect(host.locator('.results-table')).toBeVisible({ timeout: 45_000 });
      // Host won the whole pot (+100), the disconnected guest forfeited their stake (−100).
      await expect(host.locator('.overlay .modal')).toContainText('Guest');
      await expect(host.locator('.results-table')).toContainText(/\+100/);
      await expect(host.locator('.results-table')).toContainText(/−100|-100/);

      expect(errors).toEqual([]);
    } finally {
      await guestCtx.close().catch(() => undefined);
      await hostCtx.close().catch(() => undefined);
    }
  });
});
