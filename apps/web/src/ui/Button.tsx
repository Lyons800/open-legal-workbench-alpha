import type { ComponentProps } from 'react';

type ButtonProps = ComponentProps<'button'> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'compact' | 'default';
  busy?: boolean;
};

/** Native button semantics; workflow owners retain submission and pending state. */
export function Button({
  variant = 'secondary',
  size = 'default',
  busy = false,
  disabled,
  type = 'button',
  className = '',
  ...props
}: ButtonProps) {
  const appearance = variant === 'ghost' ? 'text-button' : variant;
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || props['aria-busy']}
      className={`button ${appearance} ui-button ${size === 'compact' ? 'ui-button-compact' : ''} ${className}`}
    />
  );
}
