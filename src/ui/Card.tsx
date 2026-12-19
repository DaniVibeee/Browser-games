import type { ReactNode } from 'react';

interface CardProps {
  title?: ReactNode;
  children: ReactNode;
  className?: string;
  as?: 'section' | 'div';
}

/** Surface card. Mirrors the `.panel` style used across the app. */
export function Card({ title, children, className = '', as = 'section' }: CardProps) {
  const Tag = as;
  return (
    <Tag className={`panel ${className}`}>
      {title ? <div className="panel-title">{title}</div> : null}
      {children}
    </Tag>
  );
}
