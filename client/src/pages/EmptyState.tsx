import type { ReactNode } from 'react';
import { HexagonIcon } from '../ui/icons';

/** Honeycomb empty state from DESIGN.md: says what will appear here and what to do next. */
export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      className="card stack"
      style={{ textAlign: 'center', padding: 'var(--space-6) var(--space-4)' }}
    >
      <HexagonIcon
        size={56}
        style={{ color: 'var(--accent-600)', fill: 'var(--accent-50)', margin: '0 auto' }}
      />
      <h2>{title}</h2>
      <p className="meta">{children}</p>
      {action}
    </div>
  );
}
