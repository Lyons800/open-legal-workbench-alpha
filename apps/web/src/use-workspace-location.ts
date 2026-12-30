import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { readWorkspaceLocation, workspaceHref } from './workspace-location.js';
import type { WorkspaceLocation } from './workspace-location.js';

export function useWorkspaceLocation(blocked = false) {
  const [location, setLocation] = useState(() =>
    readWorkspaceLocation(new URL(window.location.href)),
  );
  const guard = useRef({ blocked, location });
  const navigationEpoch = useRef(0);
  guard.current = { blocked, location };
  useLayoutEffect(() => {
    const restore = () => {
      if (guard.current.blocked) {
        window.history.pushState(null, '', workspaceHref(guard.current.location));
        return;
      }
      ++navigationEpoch.current;
      setLocation(readWorkspaceLocation(new URL(window.location.href)));
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);
  const navigate = useCallback((next: WorkspaceLocation) => {
    ++navigationEpoch.current;
    const href = workspaceHref(next);
    if (`${window.location.pathname}${window.location.search}` !== href)
      window.history.pushState(null, '', href);
    setLocation(readWorkspaceLocation(new URL(href, window.location.origin)));
  }, []);
  return { location, navigate, navigationEpoch };
}
