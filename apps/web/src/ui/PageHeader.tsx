import type { ReactNode } from 'react';

export function PageHeader({
  title,
  description,
  meta,
  actions,
  level = 1,
  className = '',
}: {
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  level?: 1 | 2;
  className?: string;
}) {
  const Heading = level === 1 ? 'h1' : 'h2';
  return (
    <header className={`ui-page-header ${className}`}>
      <div className="ui-page-heading">
        <Heading>{title}</Heading>
        {description && <p className="ui-page-description">{description}</p>}
        {meta && <div className="ui-page-meta">{meta}</div>}
      </div>
      {actions && <div className="ui-page-actions">{actions}</div>}
    </header>
  );
}
