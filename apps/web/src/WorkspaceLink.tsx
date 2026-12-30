import type { AnchorHTMLAttributes } from 'react';
import { workspaceHref } from './workspace-location.js';
import type { WorkspaceLocation } from './workspace-location.js';

export type NavigateWorkspace = (location: WorkspaceLocation) => void;

/** Preserve native link behavior for open-in-new-tab, modifiers and copied destinations. */
export function WorkspaceLink({
  to,
  navigate,
  onClick,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: WorkspaceLocation;
  navigate: NavigateWorkspace;
}) {
  return (
    <a
      {...props}
      href={workspaceHref(to)}
      onClick={(event) => {
        onClick?.(event);
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          props.target === '_blank'
        )
          return;
        event.preventDefault();
        navigate(to);
      }}
    />
  );
}
