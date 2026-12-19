import type { ReactNode } from 'react';

/** CSS-only tooltip. Shows on hover and keyboard focus of the wrapped control. */
export function Tooltip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="tip" data-tip={label}>
      {children}
    </span>
  );
}
