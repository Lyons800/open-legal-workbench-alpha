import { WorkspaceLink, type NavigateWorkspace } from '../WorkspaceLink.js';
import { firmLibraryLocation, libraryLocation } from '../workspace-location.js';

export function LibraryNavigation({
  scope,
  navigate,
  blocked = false,
}: {
  scope: 'firm' | 'matter';
  navigate: NavigateWorkspace;
  blocked?: boolean;
}) {
  return (
    <nav className="library-navigation" aria-label="Library collections">
      <WorkspaceLink
        to={firmLibraryLocation}
        navigate={navigate}
        aria-current={scope === 'firm' ? 'page' : undefined}
        aria-disabled={blocked}
        onClick={(event) => {
          if (blocked) event.preventDefault();
        }}
      >
        Firm criteria
      </WorkspaceLink>
      <WorkspaceLink
        to={libraryLocation}
        navigate={navigate}
        aria-current={scope === 'matter' ? 'page' : undefined}
        aria-disabled={blocked}
        onClick={(event) => {
          if (blocked) event.preventDefault();
        }}
      >
        Matter criteria
      </WorkspaceLink>
    </nav>
  );
}
