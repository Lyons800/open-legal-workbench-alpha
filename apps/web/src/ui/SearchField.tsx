import { useId } from 'react';
import type { ComponentProps } from 'react';
import { Icon } from '../icons.js';

/** A labelled native search field, without intercepting keyboard or browser behavior. */
export function SearchField({
  label,
  className = '',
  id,
  ...props
}: Omit<ComponentProps<'input'>, 'type'> & { label: string }) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  return (
    <label className={`ui-search ${className}`} htmlFor={inputId}>
      <Icon name="search" />
      <span className="visually-hidden">{label}</span>
      <input {...props} id={inputId} type="text" />
    </label>
  );
}
