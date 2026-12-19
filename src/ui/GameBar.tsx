import type { ReactNode } from 'react';

/** Slim header inside a game view: title, optional status, right-aligned actions. */
export function GameBar({ title, status, right }: { title: string; status?: ReactNode; right?: ReactNode }) {
  return (
    <div className="game-bar">
      <h2>{title}</h2>
      {status ? <span className="muted small">{status}</span> : null}
      <span className="spacer" />
      {right}
    </div>
  );
}
