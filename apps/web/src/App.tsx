import {
  Activity,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from 'react';
import { OPENAI_PREVIEW, QWEN_PREVIEW } from '@open-legal-workbench/contracts/browser';
import type { SourceSpan } from '@open-legal-workbench/contracts';
import { ApiError, api, errorMessage, uploadInput } from './api.js';
import type {
  CreateMatterInput,
  DocumentDetail,
  DocumentSummary,
  Jurisdiction,
  Matter,
  Session,
  IngestionJob,
} from './api.js';
import { IngestionJobs } from './IngestionJobs.js';
import { ReviewsWorkspace } from './ReviewsWorkspace.js';
import { TeamSettings, sessionChannel, notifySessionChanged } from './Accounts.js';
import { SignIn } from './SignIn.js';
import { FidelityWorkspace } from './FidelityWorkspace.js';
import { Icon, Mark } from './icons.js';
import { MatterHome } from './MatterHome.js';
import { MattersHome } from './MattersHome.js';
import { TaskWorkspace } from './TaskWorkspace.js';
import { AssistantWorkspace } from './assistant/AssistantWorkspace.js';
import { RetrievalWorkspace } from './assistant/RetrievalWorkspace.js';
import { ConversationWorkspace } from './assistant/conversations/ConversationWorkspace.js';
import { LibraryWorkspace } from './LibraryWorkspace.js';
import { WorkspaceLink } from './WorkspaceLink.js';
import { Popover, PopoverContent, PopoverTrigger } from './ui/Popover.js';
import type { NavigateWorkspace } from './WorkspaceLink.js';
import {
  allMattersLocation,
  libraryLocation,
  matterLocation,
  myWorkLocation,
} from './workspace-location.js';
import type { MatterArea as MatterSection, WorkspaceLocation } from './workspace-location.js';
import { useWorkspaceLocation } from './use-workspace-location.js';
import './workspace.css';
import { ExtractionNotes } from './source-reader/ExtractionNotes.js';
import { useSourceHighlight } from './source-reader/use-source-highlight.js';
import { useSourceInspection } from './source-reader/use-source-inspection.js';
import { useInputIntent } from './ui/InputIntent.js';
import type { ReaderContinuation } from './source-search/inspection.js';
import { characterOffsets, locatePassage, selectedPassage } from './selection.js';
import type { Passage } from './selection.js';
import { SourceSearch } from './source-search/SourceSearch.js';
import { isPdfFrameHandoff } from './source-search/pdf-frame-focus.js';
import { UnifiedWorkspace } from './source-search/UnifiedWorkspace.js';
import { PdfSources } from './source-search/PdfSources.js';
import { useSourceSearch } from './source-search/use-source-search.js';
import { confirmedEvidence, hitKey } from './source-search/model.js';
import './source-search/source-search.css';

const jurisdictions: Record<Jurisdiction, string> = {
  'england-wales': 'England and Wales',
  scotland: 'Scotland',
  'northern-ireland': 'Northern Ireland',
  ireland: 'Republic of Ireland',
};
const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTime = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
function size(bytes: number) {
  return bytes < 1024
    ? `${String(bytes)} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
function isAborted(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError';
}
function isAccessLost(error: unknown) {
  return error instanceof ApiError && [401, 403, 404].includes(error.status);
}

function ErrorNotice({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="error-notice" role="alert">
      <p>{message}</p>
      {retry && (
        <button className="button text-button" onClick={retry}>
          <Icon name="retry" />
          Try again
        </button>
      )}
    </div>
  );
}

function LoadingRows() {
  return (
    <div className="loading-rows" role="status" aria-label="Loading">
      <span />
      <span />
      <span />
    </div>
  );
}

function CreateMatter({
  open,
  close,
  created,
}: {
  open: boolean;
  close: () => void;
  created: (matter: Matter) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const revalidationCloses = useRef(0);
  const generation = useRef(0);
  const accepting = useRef(open);
  accepting.current = open;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useLayoutEffect(() => {
    ++generation.current;
    setBusy(false);
    if (open && !dialog.current?.open) {
      setError(null);
      dialog.current?.showModal();
      nameInput.current?.focus();
    }
    if (!open && dialog.current?.open) {
      ++revalidationCloses.current;
      dialog.current.close();
    }
    return () => {
      ++generation.current;
    };
  }, [open]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accepting.current || busy) return;
    const current = generation.current;
    const isCurrent = () => accepting.current && current === generation.current;
    const form = event.currentTarget;
    const data = new FormData(form);
    const fieldValue = (name: string) => {
      const value = data.get(name);
      return typeof value === 'string' ? value.trim() : '';
    };
    const input: CreateMatterInput = {
      title: fieldValue('title'),
      reference: fieldValue('reference'),
      jurisdiction: fieldValue('jurisdiction') as Jurisdiction,
    };
    if (!input.title || !input.reference) {
      setError('Enter a matter name and reference.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.createMatter(input);
      if (!isCurrent()) return;
      created(result.matter);
      form.reset();
    } catch (problem) {
      if (isCurrent()) setError(errorMessage(problem));
    } finally {
      if (isCurrent()) setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="matter-dialog"
      onCancel={(event) => {
        if (busy) event.preventDefault();
        else close();
      }}
      onClose={() => {
        // Revalidation closes the top-layer dialog while retaining a same-subject form.
        if (revalidationCloses.current > 0) {
          --revalidationCloses.current;
          return;
        }
        if (accepting.current) close();
      }}
      aria-labelledby="create-heading"
    >
      <form
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <div className="dialog-heading">
          <h2 id="create-heading">Create a matter</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Close create matter"
            onClick={close}
            disabled={busy}
          >
            <Icon name="close" />
          </button>
        </div>
        <p className="dialog-intro">
          Keep the sources and exact passages for a piece of work together.
        </p>
        <label className="field">
          Matter name
          <input
            ref={nameInput}
            name="title"
            disabled={!open || busy}
            required
            maxLength={180}
            placeholder="e.g. Lease renewal"
            autoFocus
            autoComplete="off"
          />
        </label>
        <label className="field">
          Reference
          <input
            name="reference"
            disabled={!open || busy}
            required
            maxLength={80}
            placeholder="Your matter reference"
            autoComplete="off"
          />
        </label>
        <label className="field">
          Jurisdiction
          <select name="jurisdiction" defaultValue="england-wales" disabled={!open || busy}>
            {Object.entries(jurisdictions).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {error && <ErrorNotice message={error} />}
        <div className="dialog-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="button primary" disabled={!open || busy}>
            {busy ? 'Creating…' : 'Create matter'}
            {!busy && <Icon name="chevron" />}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function App() {
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [matters, setMatters] = useState<Matter[]>([]);
  const activeSubject = useRef<string | null>(null);
  const subjectKey = session ? `${session.principal.firmId}:${session.principal.id}` : 'anonymous';
  const [workMutationBlocked, setWorkMutationBlocked] = useState(false);
  const workMutationGuard = useRef(false);
  const { location, navigate, navigationEpoch } = useWorkspaceLocation(workMutationBlocked);
  useEffect(() => {
    // The shell survives Activity access rechecks; retained intent still needs a leave warning.
    const guard = (event: BeforeUnloadEvent) => {
      if (workMutationGuard.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, []);
  const matterId = location.matterId;
  const rememberedTargets = useRef(
    new Map<
      string,
      {
        documentId: string | null;
        reviewId: string | null;
        tableId: string | null;
        assistantRunId: string | null;
        noteId: string | null;
        assistantMode: WorkspaceLocation['assistantMode'];
        retrievalRunId: string | null;
        retrievalPlanId: string | null;
        conversationId: string | null;
        conversationTurnId: string | null;
        conversationPlanId: string | null;
      }
    >(),
  );
  useLayoutEffect(() => {
    if (!location.matterId) return;
    const previous = rememberedTargets.current.get(location.matterId) ?? {
      documentId: null,
      reviewId: null,
      tableId: null,
      assistantRunId: null,
      noteId: null,
      assistantMode: undefined,
      retrievalRunId: null,
      retrievalPlanId: null,
      conversationId: null,
      conversationTurnId: null,
      conversationPlanId: null,
    };
    rememberedTargets.current.set(location.matterId, {
      documentId: location.area === 'sources' ? location.documentId : previous.documentId,
      reviewId: location.area === 'reviews' ? location.reviewId : previous.reviewId,
      tableId: location.area === 'reviews' ? location.tableId : previous.tableId,
      assistantRunId:
        location.area === 'assistant' ? (location.assistantRunId ?? null) : previous.assistantRunId,
      noteId: location.area === 'assistant' ? (location.noteId ?? null) : previous.noteId,
      assistantMode:
        location.area === 'assistant' ? location.assistantMode : previous.assistantMode,
      retrievalRunId:
        location.area === 'assistant' ? (location.retrievalRunId ?? null) : previous.retrievalRunId,
      retrievalPlanId:
        location.area === 'assistant'
          ? (location.retrievalPlanId ?? null)
          : previous.retrievalPlanId,
      conversationId:
        location.area === 'assistant' ? (location.conversationId ?? null) : previous.conversationId,
      conversationTurnId:
        location.area === 'assistant'
          ? (location.conversationTurnId ?? null)
          : previous.conversationTurnId,
      conversationPlanId:
        location.area === 'assistant'
          ? (location.conversationPlanId ?? null)
          : previous.conversationPlanId,
    });
  }, [location]);
  const sectionLocation = (id: string, area: MatterSection): WorkspaceLocation => {
    const remembered = rememberedTargets.current.get(id);
    const assistantTarget =
      id === location.matterId && location.area === 'assistant' ? location : remembered;
    return {
      ...matterLocation(id, area),
      documentId:
        area === 'sources'
          ? id === location.matterId && area === location.area
            ? location.documentId
            : (remembered?.documentId ?? null)
          : null,
      reviewId:
        area === 'reviews'
          ? id === location.matterId && area === location.area
            ? location.reviewId
            : (remembered?.reviewId ?? null)
          : null,
      tableId:
        area === 'reviews'
          ? id === location.matterId && area === location.area
            ? location.tableId
            : (remembered?.tableId ?? null)
          : null,
      ...(area === 'assistant'
        ? assistantTarget?.assistantMode === 'conversation'
          ? {
              assistantMode: 'conversation' as const,
              conversationId: assistantTarget.conversationId ?? null,
              conversationTurnId: assistantTarget.conversationTurnId ?? null,
              conversationPlanId: assistantTarget.conversationPlanId ?? null,
              assistantRunId: null,
              noteId: null,
            }
          : assistantTarget?.assistantMode === 'retrieval'
            ? {
                assistantMode: 'retrieval' as const,
                retrievalRunId: assistantTarget.retrievalRunId ?? null,
                retrievalPlanId: assistantTarget.retrievalPlanId ?? null,
                assistantRunId: null,
                noteId: null,
              }
            : {
                assistantRunId: assistantTarget?.assistantRunId ?? null,
                noteId: assistantTarget?.noteId ?? null,
              }
        : {}),
    };
  };
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [bootKey, setBootKey] = useState(0);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const navTrigger = useRef<HTMLButtonElement>(null);
  const createTrigger = useRef<HTMLButtonElement>(null);
  const matter = matters.find((item) => item.id === matterId) ?? null;
  useEffect(() => {
    if (!navOpen) return;
    const region = navRef.current;
    const controls = () =>
      Array.from(
        region?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input') ?? [],
      );
    if (!region?.contains(document.activeElement)) controls()[0]?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === 'Escape') {
        setNavOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const items = controls();
      const first = items[0];
      const last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    const resize = () => {
      if (window.innerWidth > 1100) setNavOpen(false);
    };
    window.addEventListener('keydown', keydown);
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('resize', resize);
      navTrigger.current?.focus();
    };
  }, [navOpen]);
  useLayoutEffect(() => {
    if (booting || bootError || workMutationBlocked) setSearchOpen(false);
  }, [booting, bootError, workMutationBlocked]);
  useEffect(() => {
    if (booting || bootError || workMutationBlocked || needsSignIn) return;
    const keydown = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== 'k' ||
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        document.querySelector('dialog[open]')
      )
        return;
      event.preventDefault();
      if (window.innerWidth <= 1100) setNavOpen(true);
      setSearchOpen((value) => !value);
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [booting, bootError, workMutationBlocked, needsSignIn]);
  useLayoutEffect(() => {
    const controller = new AbortController();
    setBooting(true);
    setBootError(null);
    // Session reads never create an identity or silently sign a user back in.
    void api
      .session(controller.signal)
      .then(async (identity) => ({ identity, result: await api.matters(controller.signal) }))
      .then(({ identity, result }) => {
        if (controller.signal.aborted) return;
        const nextSubject = `${identity.principal.firmId}:${identity.principal.id}`;
        if (activeSubject.current !== null && activeSubject.current !== nextSubject) {
          workMutationGuard.current = false;
          setWorkMutationBlocked(false);
          rememberedTargets.current.clear();
          setCreating(false);
          setNavOpen(false);
          setQuery('');
          setSearchOpen(false);
        }
        activeSubject.current = nextSubject;
        if (matterId && !result.matters.some((item) => item.id === matterId)) {
          // A revoked matter discards its task scope, including an uncertain local command.
          workMutationGuard.current = false;
          setWorkMutationBlocked(false);
        }
        setSession(identity);
        setMatters(result.matters);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) {
          workMutationGuard.current = false;
          setWorkMutationBlocked(false);
          setSession(null);
          setMatters([]);
          rememberedTargets.current.clear();
          activeSubject.current = null;
          setCreating(false);
          setNeedsSignIn(true);
        } else if (!isAborted(error)) setBootError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setBooting(false);
      });
    return () => controller.abort();
  }, [bootKey, matterId]);
  const evictSession = useCallback(() => {
    workMutationGuard.current = false;
    setWorkMutationBlocked(false);
    setSession(null);
    setMatters([]);
    rememberedTargets.current.clear();
    activeSubject.current = null;
    navigate(allMattersLocation);
    setQuery('');
    setCreating(false);
    setNavOpen(false);
    setSearchOpen(false);
    setNeedsSignIn(true);
  }, [navigate]);
  useEffect(() => {
    const changes = sessionChannel();
    if (changes) changes.onmessage = () => window.location.reload();
    window.addEventListener('legal-session-expired', evictSession);
    return () => {
      changes?.close();
      window.removeEventListener('legal-session-expired', evictSession);
    };
  }, [evictSession]);
  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    const expires = window.setTimeout(
      evictSession,
      Math.max(0, new Date(session.expiresAt).getTime() - Date.now()),
    );
    const recheck = (event?: Event) => {
      if (isPdfFrameHandoff(event)) return;
      if (document.visibilityState !== 'hidden') setBootKey((value) => value + 1);
    };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => {
      document.removeEventListener('visibilitychange', recheck);
      controller.abort();
      window.clearTimeout(expires);
      window.removeEventListener('focus', recheck);
    };
  }, [session, evictSession]);
  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    evictSession();
    setSignOutError(null);
    try {
      await api.logout();
      notifySessionChanged();
    } catch {
      setSignOutError(
        'Your session could not be revoked. Retry sign out before leaving this browser.',
      );
    } finally {
      setSigningOut(false);
    }
  }
  const recentMatters = [...matters].sort(
    (left, right) =>
      Date.parse(right.createdAt) - Date.parse(left.createdAt) || right.id.localeCompare(left.id),
  );
  const filtered = recentMatters.filter((item) =>
    `${item.title} ${item.reference}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  const navigateWorkspace: NavigateWorkspace = (next) => {
    if ((activeSubject.current ?? 'anonymous') !== subjectKey || workMutationGuard.current) return;
    navigate(next);
    setNavOpen(false);
  };
  const workBlockingChanged = (blocked: boolean) => {
    if (activeSubject.current !== subjectKey) return;
    workMutationGuard.current = blocked;
    setWorkMutationBlocked(blocked);
  };
  if (needsSignIn)
    return (
      <SignIn
        signingOut={signingOut}
        signOutError={signOutError}
        retrySignOut={() => {
          void signOut();
        }}
      />
    );
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to workspace
      </a>
      <header className="mobile-header">
        <button
          ref={navTrigger}
          className="icon-button"
          onClick={() => setNavOpen(true)}
          aria-label="Open matters"
          aria-expanded={navOpen}
        >
          <Icon name="menu" />
        </button>
        <span>Open Legal Workbench</span>
      </header>
      {navOpen && (
        <button
          className="nav-scrim"
          aria-label="Close matters"
          onClick={() => setNavOpen(false)}
        />
      )}
      <aside
        ref={navRef}
        className={`matter-sidebar ${navOpen ? 'is-open' : ''}`}
        aria-label="Matter navigation"
        role={navOpen ? 'dialog' : undefined}
        aria-modal={navOpen ? true : undefined}
      >
        {navOpen && (
          <button
            className="icon-button drawer-close"
            onClick={() => setNavOpen(false)}
            aria-label="Close matters"
          >
            <Icon name="close" />
          </button>
        )}
        <a
          className="brand"
          href="/"
          aria-label="Open Legal Workbench home"
          aria-disabled={workMutationBlocked}
          onClick={(event) => {
            if (workMutationGuard.current) event.preventDefault();
          }}
        >
          <Mark />
          <span>
            Open Legal <strong>Workbench</strong>
          </span>
        </a>
        <button
          ref={createTrigger}
          className="sidebar-create"
          aria-label="Create matter"
          onClick={() => {
            setCreating(true);
            setNavOpen(false);
            setSearchOpen(false);
          }}
          disabled={booting || Boolean(bootError) || workMutationBlocked}
        >
          <Icon name="plus" />
          Create new
        </button>
        <Popover
          open={searchOpen && !booting && !bootError && !workMutationBlocked}
          onOpenChange={setSearchOpen}
        >
          <PopoverTrigger asChild>
            <button
              className="workspace-nav-link sidebar-search-trigger"
              disabled={booting || Boolean(bootError) || workMutationBlocked}
            >
              <Icon name="search" />
              Search
              <kbd>⌘ K</kbd>
            </button>
          </PopoverTrigger>
          <PopoverContent
            className="matter-search-popover"
            side="right"
            align="start"
            aria-label="Find a matter"
          >
            <label className="matter-search">
              <Icon name="search" />
              <input
                aria-label="Find a matter"
                placeholder="Search matters…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <div className="matter-search-results">
              {filtered.slice(0, 20).map((item) => (
                <WorkspaceLink
                  key={item.id}
                  to={matterLocation(item.id)}
                  navigate={navigateWorkspace}
                  className="matter-search-result"
                  onClick={() => setSearchOpen(false)}
                >
                  <Icon name="folder" />
                  <span>
                    <strong>{item.title}</strong>
                    <small>{item.reference}</small>
                  </span>
                </WorkspaceLink>
              ))}
              {filtered.length === 0 && <p>No matching matters.</p>}
            </div>
            <WorkspaceLink
              to={allMattersLocation}
              navigate={navigateWorkspace}
              className="matter-search-all"
              onClick={() => setSearchOpen(false)}
            >
              Browse all matters
              <Icon name="chevron" />
            </WorkspaceLink>
          </PopoverContent>
        </Popover>
        <nav className="workspace-navigation" aria-label="Workspace">
          <WorkspaceLink
            className={`workspace-nav-link ${!matterId && location.area !== 'my-work' && location.area !== 'library' ? 'is-current' : ''}`}
            to={allMattersLocation}
            navigate={navigateWorkspace}
            aria-current={
              !matterId && location.area !== 'my-work' && location.area !== 'library'
                ? 'page'
                : undefined
            }
            aria-disabled={workMutationBlocked}
          >
            <Icon name="folder" />
            All matters
          </WorkspaceLink>
          <WorkspaceLink
            className={`workspace-nav-link ${location.area === 'my-work' ? 'is-current' : ''}`}
            to={myWorkLocation}
            navigate={navigateWorkspace}
            aria-current={location.area === 'my-work' ? 'page' : undefined}
            aria-disabled={workMutationBlocked}
          >
            <Icon name="tasks" />
            My work
          </WorkspaceLink>
          <WorkspaceLink
            className={`workspace-nav-link ${location.area === 'library' ? 'is-current' : ''}`}
            to={libraryLocation}
            navigate={navigateWorkspace}
            aria-current={location.area === 'library' ? 'page' : undefined}
            aria-disabled={workMutationBlocked}
          >
            <Icon name="library" />
            Library
          </WorkspaceLink>
        </nav>
        {!booting && !bootError && matter && (
          <nav className="current-matter-navigation" aria-label="Matter sections">
            <span className="current-matter-title" title={matter.title}>
              {matter.title}
            </span>
            {(['overview', 'sources', 'assistant', 'reviews', 'tasks'] as const).map((area) => (
              <WorkspaceLink
                key={area}
                className={`workspace-nav-link ${location.area === area ? 'is-current' : ''}`}
                to={sectionLocation(matter.id, area)}
                navigate={navigateWorkspace}
                aria-current={location.area === area ? 'page' : undefined}
                aria-disabled={workMutationBlocked}
              >
                <Icon
                  name={
                    area === 'overview'
                      ? 'folder'
                      : area === 'sources'
                        ? 'file'
                        : area === 'tasks'
                          ? 'tasks'
                          : area === 'assistant'
                            ? 'assistant'
                            : 'quote'
                  }
                />
                {area === 'sources'
                  ? 'Files'
                  : area === 'overview'
                    ? 'Overview'
                    : area === 'tasks'
                      ? 'Tasks'
                      : area === 'assistant'
                        ? 'Assistant'
                        : 'Reviews'}
              </WorkspaceLink>
            ))}
          </nav>
        )}
        <div className="sidebar-heading">
          <h2>Recent matters</h2>
        </div>
        <nav className="matter-list" aria-label="Matters">
          {booting ? (
            <LoadingRows />
          ) : bootError ? null : (
            recentMatters.slice(0, 6).map((item) => (
              <WorkspaceLink
                key={item.id}
                to={matterLocation(item.id)}
                navigate={navigateWorkspace}
                className={`matter-link ${item.id === matterId ? 'is-active' : ''}`}
                aria-current={item.id === matterId ? 'page' : undefined}
                aria-disabled={workMutationBlocked}
              >
                <Icon name="folder" />
                <span>
                  <strong title={item.title}>{item.title}</strong>
                  <small className="visually-hidden">{item.reference}</small>
                </span>
              </WorkspaceLink>
            ))
          )}
          {!booting && matters.length === 0 && !bootError && (
            <p className="sidebar-empty">Your matters will appear here.</p>
          )}
        </nav>
        <div className="sidebar-foot">
          <span className="local-label">
            <span className="status-dot" />
            {session?.account?.firm ??
              (session?.mode === 'local-development' ? 'Local development' : 'Firm workspace')}
          </span>
          <span className="principal-name">
            {session?.principal.displayName ?? 'Connecting to workspace…'}
          </span>
          {session?.account?.admin && <TeamSettings key={subjectKey} firm={session.account.firm} />}
          {session && (
            <button
              className="icon-button sign-out"
              aria-label="Sign out"
              title="Sign out"
              onClick={() => {
                void signOut().catch(() => {
                  /* The cached workspace was already evicted. */
                });
              }}
            >
              <Icon name="logout" />
            </button>
          )}
        </div>
      </aside>
      <main id="main" className="main-workspace" tabIndex={-1} inert={navOpen}>
        {booting ? (
          <div className="workspace-loading">
            <span className="muted">Opening workspace</span>
            <LoadingRows />
          </div>
        ) : bootError ? (
          <div className="workspace-empty">
            <h1>Open your workspace</h1>
            <ErrorNotice message={bootError} retry={() => setBootKey((key) => key + 1)} />
          </div>
        ) : null}
        <Activity key={subjectKey} mode={!booting && !bootError ? 'visible' : 'hidden'}>
          {location.area === 'library' ? (
            <LibraryWorkspace
              identityKey={subjectKey}
              requestedCriteriaId={location.libraryCriteriaId ?? null}
              requestedVersion={location.libraryVersion ?? null}
              libraryScope={location.libraryScope}
              requestedItemId={location.libraryItemId ?? null}
              firmId={session?.principal.firmId ?? ''}
              principalId={session?.principal.id ?? ''}
              onBlockingChange={workBlockingChanged}
              navigate={navigateWorkspace}
            />
          ) : location.area === 'my-work' ? (
            <TaskWorkspace
              identityKey={subjectKey}
              principalId={session?.principal.id ?? ''}
              matterId={null}
              requestedTaskId={null}
              matters={matters}
              navigate={navigateWorkspace}
              onBlockingChange={workBlockingChanged}
            />
          ) : matter ? (
            <MatterArea
              key={matter.id}
              identityKey={subjectKey}
              navigationEpoch={navigationEpoch}
              principalId={session?.principal.id ?? ''}
              matter={matter}
              location={location}
              sectionLocation={(area) => sectionLocation(matter.id, area)}
              navigate={navigateWorkspace}
              accessLost={() => setBootKey((value) => value + 1)}
              matters={matters}
              workBlockingChanged={workBlockingChanged}
              workMutationBlocked={workMutationBlocked}
            />
          ) : (
            <MattersHome
              matters={matters}
              navigate={navigateWorkspace}
              create={() => setCreating(true)}
              unavailable={Boolean(matterId)}
              sample={
                !matterId && session?.mode === 'local-development'
                  ? {
                      reference: session.account
                        ? 'OLW-SAMPLE-' + session.principal.id
                        : 'OLW-SAMPLE-001',
                      busy: workMutationBlocked,
                      block: workBlockingChanged,
                      isCurrent: () => activeSubject.current === subjectKey,
                    }
                  : null
              }
            />
          )}
        </Activity>
      </main>
      <CreateMatter
        key={subjectKey}
        open={creating && !booting && !bootError}
        close={() => {
          setCreating(false);
          requestAnimationFrame(() => {
            const target = window.innerWidth <= 1100 ? navTrigger.current : createTrigger.current;
            target?.focus();
          });
        }}
        created={(item) => {
          if (activeSubject.current !== subjectKey) return;
          setMatters((current) => [item, ...current]);
          navigateWorkspace(matterLocation(item.id, 'sources'));
          setCreating(false);
        }}
      />
    </div>
  );
}

function MatterHeading({ matter, children }: { matter: Matter; children?: ReactNode }) {
  return (
    <header className="matter-header">
      <div className="matter-title">
        <div className="matter-path">
          <Icon name="folder" />
          <h1 title={matter.title}>{matter.title}</h1>
        </div>
        <Popover>
          <PopoverTrigger asChild>
            <button className="icon-button matter-details-trigger" aria-label="Matter details">
              <Icon name="info" />
            </button>
          </PopoverTrigger>
          <PopoverContent className="matter-details-popover" aria-label="Matter details">
            <h2>{matter.title}</h2>
            <dl>
              <div>
                <dt>Reference</dt>
                <dd>{matter.reference}</dd>
              </div>
              <div>
                <dt>Jurisdiction</dt>
                <dd>{jurisdictions[matter.jurisdiction]}</dd>
              </div>
              <div>
                <dt>Created</dt>
                <dd>{date.format(new Date(matter.createdAt))}</dd>
              </div>
            </dl>
          </PopoverContent>
        </Popover>
      </div>
      {children}
    </header>
  );
}

function MatterArea({
  identityKey,
  navigationEpoch,
  principalId,
  matter,
  location,
  sectionLocation,
  navigate,
  accessLost,
  matters,
  workBlockingChanged,
  workMutationBlocked,
}: {
  identityKey: string;
  navigationEpoch: RefObject<number>;
  principalId: string;
  matter: Matter;
  location: WorkspaceLocation;
  sectionLocation: (area: MatterSection) => WorkspaceLocation;
  navigate: NavigateWorkspace;
  accessLost: () => void;
  matters: Matter[];
  workBlockingChanged: (blocked: boolean) => void;
  workMutationBlocked: boolean;
}) {
  const area = location.area;
  const [unified, setUnified] = useState<boolean | null>(null);
  const [processor, setProcessor] = useState<typeof OPENAI_PREVIEW | typeof QWEN_PREVIEW | null>(
    null,
  );
  const canAsk = processor !== null;
  const [advanced, setAdvanced] = useState(false);
  const recovery = useRef(new Map<string, Passage>());
  useEffect(() => {
    const lifetime = new AbortController();
    void fetch('/api/local-workspace', { signal: lifetime.signal, cache: 'no-store' })
      .then(async (response) => (response.ok ? ((await response.json()) as unknown) : null))
      .then(
        (config) => {
          if (lifetime.signal.aborted) return;
          if (config && typeof config === 'object' && 'mixed' in config) {
            setProcessor(
              'processor' in config &&
                (config.processor === QWEN_PREVIEW || config.processor === OPENAI_PREVIEW)
                ? config.processor
                : null,
            );
            setUnified(config.mixed === true);
          } else setUnified(false);
        },
        () => {
          if (!lifetime.signal.aborted) setUnified(false);
        },
      );
    return () => lifetime.abort();
  }, []);
  const navigation = (
    <nav className="matter-views" aria-label="Matter sections">
      {(['overview', 'sources', 'assistant', 'reviews', 'tasks'] as const).map((section) => (
        <WorkspaceLink
          key={section}
          className={area === section ? 'is-current' : ''}
          aria-current={area === section ? 'page' : undefined}
          aria-disabled={workMutationBlocked}
          to={sectionLocation(section)}
          navigate={navigate}
        >
          {section === 'sources'
            ? 'Files'
            : section === 'overview'
              ? 'Overview'
              : section === 'tasks'
                ? 'Tasks'
                : section === 'assistant'
                  ? 'Assistant'
                  : 'Reviews'}
        </WorkspaceLink>
      ))}
    </nav>
  );
  const combined = (mode: 'sources' | 'overview' | 'assistant') => (
    <UnifiedWorkspace
      key={identityKey + matter.id + mode}
      matter={matter.id}
      mode={mode}
      active={area === mode}
      processor={processor}
      documentId={mode === 'sources' ? location.documentId : null}
      navigate={navigate}
      advanced={() => setAdvanced(true)}
      renderText={(source, passage, back, denied) => (
        <SourceReader
          key={source.id}
          source={source}
          initialPassage={passage}
          saveRecovery={recovery.current}
          showBack
          back={back}
          backLabel="Back"
          accessLost={denied}
          openComparison={() => {}}
        />
      )}
    />
  );
  if (unified === null) return <p role="status">Opening workspace…</p>;
  return (
    <>
      <Activity mode={area === 'overview' ? 'visible' : 'hidden'}>
        <MatterHeading matter={matter} />
        {navigation}
        {unified ? (
          combined('overview')
        ) : (
          <MatterHome matterId={matter.id} navigate={navigate} accessLost={accessLost} />
        )}
      </Activity>
      <Activity mode={area === 'sources' ? 'visible' : 'hidden'}>
        {unified ? (
          <>
            <MatterHeading matter={matter} />
            {navigation}
            {combined('sources')}
          </>
        ) : (
          <MatterWorkspace
            active={area === 'sources'}
            identityKey={identityKey}
            navigationEpoch={navigationEpoch}
            matter={matter}
            navigation={navigation}
            requestedDocumentId={location.documentId}
            selectDocument={(documentId) =>
              navigate({ ...matterLocation(matter.id, 'sources'), documentId })
            }
          />
        )}
      </Activity>
      <Activity mode={area === 'reviews' ? 'visible' : 'hidden'}>
        <MatterHeading matter={matter} />
        {navigation}
        <ReviewsWorkspace
          identityKey={identityKey}
          principalId={principalId}
          matter={matter}
          requestedReviewId={location.reviewId}
          requestedTableId={location.tableId}
          navigate={navigate}
          onBlockingChange={workBlockingChanged}
          selectReview={(reviewId) =>
            navigate({ ...matterLocation(matter.id, 'reviews'), reviewId })
          }
        />
      </Activity>
      <Activity mode={area === 'assistant' ? 'visible' : 'hidden'}>
        <MatterHeading matter={matter} />
        {navigation}
        {location.assistantMode === 'conversation' ? (
          <ConversationWorkspace
            identityKey={identityKey}
            principalId={principalId}
            matterId={matter.id}
            requestedConversationId={location.conversationId ?? null}
            requestedTurnId={location.conversationTurnId ?? null}
            requestedPlanId={location.conversationPlanId ?? null}
            navigate={navigate}
            onBlockingChange={workBlockingChanged}
          />
        ) : location.assistantMode === 'retrieval' ? (
          <RetrievalWorkspace
            identityKey={identityKey}
            principalId={principalId}
            matterId={matter.id}
            requestedRunId={location.retrievalRunId ?? null}
            requestedPlanId={location.retrievalPlanId ?? null}
            navigate={navigate}
            onBlockingChange={workBlockingChanged}
          />
        ) : unified && canAsk && !advanced && !location.assistantRunId && !location.noteId ? (
          combined('assistant')
        ) : (
          <>
            {unified && canAsk && (
              <button
                className="button text-button"
                onClick={() => {
                  setAdvanced(false);
                  navigate(matterLocation(matter.id, 'assistant'));
                }}
              >
                Ask across files
              </button>
            )}
            <AssistantWorkspace
              identityKey={identityKey}
              principalId={principalId}
              matterId={matter.id}
              requestedRunId={location.assistantRunId ?? null}
              requestedNoteId={location.noteId ?? null}
              navigate={navigate}
              onBlockingChange={workBlockingChanged}
            />
          </>
        )}
      </Activity>
      <Activity mode={area === 'tasks' ? 'visible' : 'hidden'}>
        <MatterHeading matter={matter} />
        {navigation}
        <TaskWorkspace
          identityKey={identityKey}
          principalId={principalId}
          matterId={matter.id}
          requestedTaskId={location.taskId}
          matters={matters}
          navigate={navigate}
          onBlockingChange={workBlockingChanged}
        />
      </Activity>
    </>
  );
}

function keepSearchControlVisible(list: HTMLElement, control: HTMLElement) {
  const bounds = list.getBoundingClientRect();
  const target = control.getBoundingClientRect();
  if (target.top < bounds.top) list.scrollTop += target.top - bounds.top;
  else if (target.bottom > bounds.bottom) list.scrollTop += target.bottom - bounds.bottom;
}

function MatterWorkspace({
  active,
  identityKey,
  navigationEpoch,
  matter,
  navigation,
  requestedDocumentId,
  selectDocument,
}: {
  active: boolean;
  identityKey: string;
  navigationEpoch: RefObject<number>;
  matter: Matter;
  navigation: ReactNode;
  requestedDocumentId: string | null;
  selectDocument: (id: string) => void;
}) {
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [documentId, setDocumentId] = useState<string | null>(requestedDocumentId);
  const [document, setDocument] = useState<DocumentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [listKey, setListKey] = useState(0);
  const [detailKey, setDetailKey] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [newJob, setNewJob] = useState<IngestionJob | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [view, setView] = useState<'sources' | 'source'>(
    requestedDocumentId ? 'source' : 'sources',
  );
  const [searchMode, setSearchMode] = useState(false);
  const workspace = useRef<HTMLDivElement>(null);
  const sourceList = useRef<HTMLElement>(null);
  const sourceRegion = useRef<HTMLElement>(null);
  const [searchSplitFits, setSearchSplitFits] = useState(false);
  const adjustedSplit = useRef(false);
  const [searchPane, setSearchPane] = useState<'results' | 'reader'>('results');
  const resultReturn = useRef<{
    key: string;
    scroll: number;
    offset: number;
    width: number;
    inputEpoch: number;
  } | null>(null);
  const pendingBackFocus = useRef<{ key: string; inputEpoch: number } | null>(null);
  const retainedResultFocus = useRef<HTMLElement | null>(null);
  const sourceInputIntent = useInputIntent();
  const saveRecovery = useRef(new Map<string, Passage>());
  useLayoutEffect(() => {
    const element = workspace.current;
    if (!searchMode || !active || !element) return;
    const measure = () => {
      if (!element.getClientRects().length) return;
      // Budget for the results lane, the exact text and the desktop Evidence inspector.
      const fits = element.clientWidth >= 1120;
      if (!fits && element.classList.contains('search-split')) {
        const list = sourceList.current;
        const document = element.ownerDocument;
        const selection = document.getSelection();
        const selectedPreview =
          document.activeElement === document.body &&
          selection &&
          !selection.isCollapsed &&
          list?.contains(selection.anchorNode) &&
          list.contains(selection.focusNode);
        const opener = resultReturn.current;
        // The Open action owns the transition even when a pointer does not focus its button.
        const awaitingOpen = opener?.inputEpoch === sourceInputIntent.epoch.current;
        const focused = document.activeElement;
        const showResults = !awaitingOpen && (list?.contains(focused) || selectedPreview);
        retainedResultFocus.current =
          showResults && focused instanceof HTMLElement && list?.contains(focused) ? focused : null;
        setSearchPane(showResults ? 'results' : 'reader');
      }
      setSearchSplitFits(fits);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [searchMode, active, sourceInputIntent]);
  function backToResults() {
    const target = resultReturn.current;
    resultReturn.current = null;
    pendingBackFocus.current = null;
    search.close();
    setSearchPane('results');
    setView('sources');
    const navigation = navigationEpoch.current,
      inputEpoch = sourceInputIntent.epoch.current;
    requestAnimationFrame(() => {
      if (navigation !== navigationEpoch.current || inputEpoch !== sourceInputIntent.epoch.current)
        return;
      const list = sourceList.current;
      if (!list?.getClientRects().length) return;
      const button = target
        ? list.querySelector<HTMLButtonElement>(`[data-source-hit-key="${CSS.escape(target.key)}"]`)
        : null;
      if (target && button) {
        list.scrollTop =
          list.clientWidth === target.width
            ? target.scroll
            : list.scrollTop +
              button.getBoundingClientRect().top -
              list.getBoundingClientRect().top -
              target.offset;
        keepSearchControlVisible(list, button);
      }
      const destination = button ?? list.querySelector<HTMLInputElement>('#source-content-query');
      if (destination) {
        if (!button) keepSearchControlVisible(list, destination);
        destination.focus({ preventScroll: true });
      }
    });
  }
  function showSearchReader() {
    setSearchPane('reader');
    const navigation = navigationEpoch.current,
      inputEpoch = sourceInputIntent.epoch.current;
    requestAnimationFrame(() => {
      if (navigation !== navigationEpoch.current || inputEpoch !== sourceInputIntent.epoch.current)
        return;
      const region = sourceRegion.current;
      if (!region?.getClientRects().length) return;
      const destination =
        region.querySelector<HTMLButtonElement>('.search-reader-back, .fidelity-back') ?? region;
      destination.focus({ preventScroll: true });
    });
  }
  const input = useRef<HTMLInputElement>(null);
  const deniedDocumentId = useRef<string | null>(null);
  const previousDocumentTarget = useRef(requestedDocumentId);
  useLayoutEffect(() => {
    if (requestedDocumentId !== previousDocumentTarget.current) {
      previousDocumentTarget.current = requestedDocumentId;
      if (!requestedDocumentId) {
        setDocumentId(null);
        setView('sources');
        return;
      }
      setDocumentId(requestedDocumentId);
      setView('source');
    }
  }, [requestedDocumentId]);
  // Activity re-entry must hide cached source metadata before its first visible paint.
  useLayoutEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setListError(null);
    void api
      .documents(matter.id, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setDocuments(result.documents);
        setDocumentId((id) => {
          if (deniedDocumentId.current !== null && id === deniedDocumentId.current) return id;
          if (
            requestedDocumentId &&
            !result.documents.some((item) => item.id === requestedDocumentId)
          )
            return requestedDocumentId;
          return result.documents.some((item) => item.id === id)
            ? id
            : (result.documents[0]?.id ?? null);
        });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && !isAborted(error)) setListError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [matter.id, listKey, requestedDocumentId]);
  useLayoutEffect(() => {
    // Search owns its exact fresh disclosure; avoid a second cached/refetched canonical body
    // in the inactive ordinary-file reader while that inspection is active.
    if (searchMode || !documentId) {
      setDocument(null);
      setDetailLoading(false);
      return;
    }
    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError(null);
    void api
      .document(matter.id, documentId, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setDocument(result.document);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAborted(error)) return;
        if (isAccessLost(error)) setDocument(null);
        setDetailError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => controller.abort();
  }, [matter.id, documentId, detailKey, searchMode]);
  async function upload(file: File) {
    if (loading || listError || uploading) return;
    setUploading(true);
    setUploadError(null);
    try {
      const result = await api.upload(matter.id, await uploadInput(file));
      setNewJob(result.job);
      setView('sources');
    } catch (error) {
      setUploadError(errorMessage(error));
    } finally {
      setUploading(false);
      if (input.current) input.current.value = '';
    }
  }
  const chooseFile = () => {
    if (!loading && !listError && !uploading) input.current?.click();
  };
  const accessLost = useCallback(() => {
    // Evict confidential content before authoritative reads recheck access.
    deniedDocumentId.current = documentId;
    setDocument(null);
    setDocuments([]);
    setDetailError(null);
    setDetailLoading(true);
    setListKey((key) => key + 1);
    setDetailKey((key) => key + 1);
  }, [documentId]);
  const search = useSourceSearch(
    matter.id,
    searchMode && active,
    accessLost,
    identityKey,
    navigationEpoch,
  );
  const inspecting = Boolean(search.selection || search.opening || search.sourceError);
  const searchLayout = !inspecting
    ? 'search-browsing'
    : searchSplitFits
      ? 'search-split'
      : searchPane === 'reader'
        ? 'search-inspection'
        : 'search-browsing';
  const selectedKey = search.selection ? hitKey(search.selection.target) : null;
  useLayoutEffect(() => {
    if (!active || !searchMode || search.changedAccess) {
      pendingBackFocus.current = null;
      return;
    }
    if (!selectedKey) return;
    const focused = pendingBackFocus.current;
    pendingBackFocus.current = null;
    const region = sourceRegion.current;
    if (
      focused?.key === selectedKey &&
      focused.inputEpoch === sourceInputIntent.epoch.current &&
      region?.ownerDocument.activeElement === region?.ownerDocument.body
    ) {
      const back = region?.querySelector<HTMLButtonElement>('.search-reader-back');
      if (back?.getClientRects().length) back.focus({ preventScroll: true });
    }
  }, [active, searchMode, search.changedAccess, selectedKey, sourceInputIntent]);
  useLayoutEffect(() => {
    const list = sourceList.current;
    if (searchLayout !== 'search-split') adjustedSplit.current = false;
    if (search.changedAccess || !searchMode || !active || !list?.getClientRects().length) {
      retainedResultFocus.current = null;
      return;
    }
    if (searchLayout === 'search-browsing') {
      const control = retainedResultFocus.current;
      retainedResultFocus.current = null;
      if (control && list.ownerDocument.activeElement === control && list.contains(control))
        keepSearchControlVisible(list, control);
      return;
    }
    if (searchLayout !== 'search-split' || adjustedSplit.current) return;
    const owner = list.ownerDocument.activeElement;
    if (
      owner &&
      owner !== list.ownerDocument.body &&
      !workspace.current?.contains(owner) &&
      resultReturn.current?.inputEpoch !== sourceInputIntent.epoch.current
    )
      return;
    const target = selectedKey ?? (search.opening ? resultReturn.current?.key : null);
    if (!target) return;
    const opener = list.querySelector<HTMLButtonElement>(
      `[data-source-hit-key="${CSS.escape(target)}"]`,
    );
    if (!opener) return;
    adjustedSplit.current = true;
    keepSearchControlVisible(list, opener);
  }, [
    active,
    searchMode,
    searchLayout,
    search.changedAccess,
    search.opening,
    selectedKey,
    sourceInputIntent,
  ]);
  const selectDocumentRef = useRef(selectDocument);
  selectDocumentRef.current = selectDocument;
  const ingestionCompleted = useCallback((id: string, open: boolean) => {
    setListKey((key) => key + 1);
    if (open) {
      deniedDocumentId.current = null;
      setDocumentId(id);
      selectDocumentRef.current(id);
      setView('source');
    }
  }, []);
  return (
    <>
      <MatterHeading matter={matter}>
        <button
          className="button primary upload-top"
          disabled={uploading || loading || Boolean(listError)}
          onClick={chooseFile}
        >
          <Icon name="upload" />
          {uploading ? 'Uploading…' : 'Upload source'}
        </button>
      </MatterHeading>
      {navigation}
      <input
        className="visually-hidden"
        type="file"
        ref={input}
        accept=".docx,.txt,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        aria-label="Upload a DOCX or plain text source"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void upload(file);
        }}
      />
      <div
        ref={workspace}
        className={`source-workspace ${searchMode ? `content-search ${searchLayout}` : `mobile-${view}`}`}
      >
        <section className="source-list-pane" aria-label="Matter sources" ref={sourceList}>
          <div className="source-files-modes" aria-label="Files mode">
            <button
              className="button text-button"
              aria-pressed={!searchMode}
              onClick={() => {
                search.close();
                resultReturn.current = null;
                setSearchPane('results');
                setSearchMode(false);
                setView('sources');
              }}
            >
              Files
            </button>
            <button
              className="button text-button"
              aria-label="Search file content"
              aria-pressed={searchMode}
              onClick={() => {
                search.close();
                resultReturn.current = null;
                setSearchPane('results');
                setSearchMode(true);
                setView('sources');
              }}
            >
              <Icon name="search" />
              Search
            </button>
          </div>
          {searchMode ? (
            <>
              {inspecting && searchLayout === 'search-browsing' && (
                <div className="source-search-resume">
                  <button className="button text-button" onClick={showSearchReader}>
                    Show source reader
                  </button>
                </div>
              )}
              <PdfSources
                key={identityKey + ':' + matter.id}
                matter={matter.id}
                onEnter={() => {
                  search.close();
                  setSearchPane('results');
                }}
                renderLegacy={(source, passage, back, denied) => (
                  <SourceReader
                    source={source}
                    saveRecovery={saveRecovery.current}
                    initialPassage={passage}
                    back={back}
                    backLabel="Back to mixed Search"
                    showBack
                    accessLost={denied}
                    openComparison={() => {
                      setSearchMode(false);
                      setView('source');
                      selectDocument(source.id);
                    }}
                  />
                )}
              >
                <SourceSearch
                  search={search}
                  open={(hit, button) => {
                    const list = sourceList.current;
                    if (list)
                      resultReturn.current = {
                        key: hitKey(hit),
                        scroll: list.scrollTop,
                        offset:
                          button.getBoundingClientRect().top - list.getBoundingClientRect().top,
                        width: list.clientWidth,
                        inputEpoch: sourceInputIntent.epoch.current,
                      };
                    setSearchPane('reader');
                    setView('source');
                    void search.open(hit, selectDocument);
                  }}
                />
              </PdfSources>
            </>
          ) : (
            <>
              <div className="pane-heading">
                <div className="source-files-heading">
                  <h2>Source files</h2>
                  <span className="count" aria-label={`${documents.length} sources`}>
                    {documents.length}
                  </span>
                </div>
                <span className="muted">DOCX · TXT</span>
              </div>
              {loading ? (
                <LoadingRows />
              ) : listError ? (
                <ErrorNotice message={listError} retry={() => setListKey((key) => key + 1)} />
              ) : documents.length === 0 ? (
                <div className="source-list-empty">
                  <p>No sources yet.</p>
                  <span>Add the document you want to work from.</span>
                </div>
              ) : (
                <ul className="source-list">
                  {documents.map((item) => (
                    <li key={item.id}>
                      <button
                        className={`source-link ${documentId === item.id ? 'is-active' : ''}`}
                        onClick={() => {
                          deniedDocumentId.current = null;
                          setDocumentId(item.id);
                          selectDocument(item.id);
                          setView('source');
                        }}
                        aria-current={documentId === item.id ? 'true' : undefined}
                      >
                        <Icon name="file" />
                        <span className="source-link-copy">
                          <strong>{item.filename}</strong>
                          <span>
                            {size(item.byteLength)}
                            <span aria-hidden="true"> · </span>
                            {date.format(new Date(item.createdAt))}
                          </span>
                        </span>
                        <Icon name="chevron" className="source-chevron" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {uploading && (
                <div className="upload-progress" role="status">
                  <span className="progress-line" />
                  <strong>Uploading source</strong>
                  <small>Extraction continues in the background once the upload is saved.</small>
                </div>
              )}
              <IngestionJobs
                matterId={matter.id}
                newJob={newJob}
                onCompleted={ingestionCompleted}
              />
              {uploadError && <ErrorNotice message={uploadError} retry={chooseFile} />}
              <p className="source-limit">DOCX or TXT · Up to 5 MiB</p>
            </>
          )}
        </section>
        <section
          className="document-region"
          aria-label="Source reader"
          tabIndex={searchMode ? -1 : undefined}
          ref={sourceRegion}
        >
          {searchMode ? (
            search.selection ? (
              <SourceReader
                key={`search:${hitKey(search.selection.target)}:${search.selection.continuation.readId}`}
                source={search.selection.source}
                saveRecovery={saveRecovery.current}
                initialPassage={search.selection.passage}
                continuation={search.selection.continuation}
                back={backToResults}
                backLabel="Back to results"
                showBack
                visible={searchLayout !== 'search-browsing'}
                accessLost={search.evict}
                openComparison={() => {
                  search.forgetContinuation();
                  setView('source');
                }}
              />
            ) : (
              <div className="document-empty source-search-reader-state">
                <button
                  className="button text-button search-reader-back"
                  onClick={backToResults}
                  onFocus={() => {
                    const opener = resultReturn.current;
                    if (opener)
                      pendingBackFocus.current = {
                        key: opener.key,
                        inputEpoch: sourceInputIntent.epoch.current,
                      };
                  }}
                >
                  <Icon name="arrow" />
                  Back to results
                </button>
                {search.opening ? (
                  <div role="status">
                    <p>Opening exact passage…</p>
                    <LoadingRows />
                  </div>
                ) : search.sourceError ? (
                  <ErrorNotice
                    message={search.sourceError}
                    {...(search.sourceRetryable ? { retry: search.retrySource } : {})}
                  />
                ) : null}
              </div>
            )
          ) : (
            <>
              {detailLoading && (
                <div className="document-loading">
                  <span className="muted">Opening source</span>
                  <LoadingRows />
                </div>
              )}
              {!detailLoading && detailError && (
                <div className="document-empty">
                  <button
                    className="button text-button mobile-back"
                    onClick={() => setView('sources')}
                  >
                    <Icon name="arrow" />
                    Source files
                  </button>
                  <ErrorNotice message={detailError} retry={() => setDetailKey((key) => key + 1)} />
                </div>
              )}
              {document && document.id === documentId ? (
                <Activity mode={detailLoading || detailError ? 'hidden' : 'visible'}>
                  <SourceReader
                    key={document.extractionVersion.id}
                    source={document}
                    saveRecovery={saveRecovery.current}
                    back={() => setView('sources')}
                    accessLost={accessLost}
                    openComparison={() => setView('source')}
                  />
                </Activity>
              ) : !detailLoading && !detailError ? (
                <div className="document-empty">
                  <div className="empty-line-mark">
                    <Icon name="file" width="30" height="30" />
                  </div>
                  <h2>
                    {documents.length === 0 ? 'Start with a source.' : 'Choose a source to read.'}
                  </h2>
                  <p>
                    {documents.length === 0
                      ? 'Upload a DOCX or plain text file to inspect its extracted text and keep exact passages as evidence.'
                      : 'Select a file from this matter to open the extracted text.'}
                  </p>
                  {documents.length === 0 && (
                    <button
                      className="button primary"
                      disabled={uploading || loading || Boolean(listError)}
                      onClick={chooseFile}
                    >
                      <Icon name="upload" />
                      {uploading ? 'Uploading…' : 'Upload source'}
                    </button>
                  )}
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>
    </>
  );
}

function SourceReader({
  source,
  back,
  accessLost,
  openComparison,
  initialPassage = null,
  continuation,
  backLabel = 'Source files',
  showBack = false,
  visible = true,
  saveRecovery,
}: {
  source: DocumentDetail;
  back: () => void;
  accessLost: () => void;
  openComparison: () => void;
  initialPassage?: Passage | null;
  continuation?: ReaderContinuation | undefined;
  backLabel?: string;
  showBack?: boolean;
  visible?: boolean;
  saveRecovery: Map<string, Passage>;
}) {
  const recoveryKey = `${source.documentVersion.id}:${source.extractionVersion.id}`;
  const recoveredPassage = saveRecovery.get(recoveryKey) ?? initialPassage;
  const [fidelity, setFidelity] = useState(false);
  const [spans, setSpans] = useState<SourceSpan[]>([]);
  const [spansLoading, setSpansLoading] = useState(true);
  const [spansError, setSpansError] = useState<string | null>(null);
  const [evidenceKey, setEvidenceKey] = useState(0);
  const [passage, setPassage] = useState<Passage | null>(recoveredPassage);
  const [quoteInput, setQuoteInput] = useState(recoveredPassage?.quote ?? '');
  const [saveUnknown, setSaveUnknown] = useState(saveRecovery.has(recoveryKey));
  const [reconciling, setReconciling] = useState(false);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [activeEvidence, setActiveEvidence] = useState<string | null>(
    continuation?.view?.activeEvidenceId ?? null,
  );
  const [resolving, setResolving] = useState<string | null>(null);
  const [resolveRevision, setResolveRevision] = useState(0);
  const [evidenceError, setEvidenceError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [railView, setRailView] = useState<'text' | 'evidence'>(
    continuation?.view?.railView ?? 'text',
  );
  const [showInfo, setShowInfo] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(
    continuation?.view?.evidenceOpen ?? Boolean(recoveredPassage),
  );
  const [readerNarrow, setReaderNarrow] = useState<boolean | null>(null);
  const evidenceId = useId();
  const textPanelId = useId(),
    textTabId = useId(),
    evidenceTabId = useId();
  const readerRef = useRef<HTMLDivElement>(null);
  const textTab = useRef<HTMLButtonElement>(null);
  const evidenceTab = useRef<HTMLButtonElement>(null);
  const evidencePanel = useRef<HTMLElement>(null);
  const inputIntent = useInputIntent();
  const sourceIdentity =
    source.matterId + ':' + recoveryKey + ':' + source.extractionVersion.textSha256;
  const ownedFocus = useRef<{ element: HTMLElement; epoch: number; identity: string } | null>(null);
  const previousNarrow = useRef<boolean | null>(null);
  const evidenceToggle = useRef<HTMLButtonElement>(null);
  const textRef = useRef<HTMLPreElement>(null);
  const text = source.extractionVersion.normalizedText;
  const active = spans.find((span) => span.id === activeEvidence);
  const highlighted = useMemo(() => {
    const target = active ?? passage;
    if (!target) return null;
    try {
      return characterOffsets(text, target);
    } catch {
      /* Never highlight a mismatched extraction. */
      return null;
    }
  }, [text, active, passage]);
  const { customHighlights, captureNativeSelection, scrollToHighlight, paneVisible, narrow } =
    useSourceHighlight({
      container: textRef,
      identity: `${source.matterId}:${recoveryKey}:${source.extractionVersion.textSha256}`,
      text,
      offsets: highlighted,
      // After initialization, source visibility follows the committed panel mode.
      visible: visible && !fidelity && (readerNarrow !== true || railView === 'text'),
      evidenceTab: readerNarrow === null && railView === 'evidence',
    });
  const narrowReader = readerNarrow ?? narrow;
  // Activity retains hidden DOM, but must not retain this transient focus owner.
  useLayoutEffect(() => {
    return () => {
      ownedFocus.current = null;
      previousNarrow.current = null;
    };
  }, [sourceIdentity, fidelity]);
  useLayoutEffect(() => {
    const previous = previousNarrow.current;
    const root = readerRef.current;
    const captured = ownedFocus.current;
    const owner =
      root?.isConnected &&
      captured?.identity === sourceIdentity &&
      captured.epoch === inputIntent.epoch.current &&
      captured.element.isConnected &&
      root.contains(captured.element)
        ? captured.element
        : null;

    if (readerNarrow !== narrow) {
      // Keep the wide layout until this decision can be committed with the narrow pane.
      if (
        narrow &&
        previous === false &&
        !fidelity &&
        owner &&
        root?.ownerDocument.activeElement === owner &&
        owner.getClientRects().length &&
        evidencePanel.current?.contains(owner)
      ) {
        setRailView('evidence');
        setEvidenceOpen(true);
      }
      setReaderNarrow(narrow);
      return;
    }

    previousNarrow.current = narrow;
    if (previous === null || previous === narrow || fidelity || !owner || !root) return;
    const document = root.ownerDocument;
    if (
      document.activeElement !== owner &&
      document.activeElement !== document.body &&
      document.activeElement !== document.documentElement
    )
      return;
    if (owner.getClientRects().length) return;
    const target = narrow
      ? railView === 'text'
        ? textTab.current
        : evidenceTab.current
      : railView === 'evidence' && evidenceOpen
        ? evidencePanel.current
        : textRef.current;
    if (target?.isConnected && root.contains(target) && target.getClientRects().length)
      target.focus({ preventScroll: true });
  }, [narrow, readerNarrow, fidelity, sourceIdentity, inputIntent, railView, evidenceOpen]);
  function refreshOwnedFocus() {
    const root = readerRef.current;
    const owner = ownedFocus.current;
    if (
      root?.isConnected &&
      owner?.identity === sourceIdentity &&
      owner.element.isConnected &&
      root.contains(owner.element) &&
      root.ownerDocument.activeElement === owner.element
    )
      owner.epoch = inputIntent.epoch.current;
  }
  function selectReaderTab(view: 'text' | 'evidence') {
    setRailView(view);
    if (view === 'evidence') setEvidenceOpen(true);
  }
  function navigateTab(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (!narrowReader || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let next: 'text' | 'evidence';
    if (event.key === 'Home') next = 'text';
    else if (event.key === 'End') next = 'evidence';
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
      next = railView === 'text' ? 'evidence' : 'text';
    else return;
    event.preventDefault();
    selectReaderTab(next);
    (next === 'text' ? textTab.current : evidenceTab.current)?.focus({ preventScroll: true });
  }
  useSourceInspection({
    container: textRef,
    text,
    continuation,
    visible: paneVisible,
    passage,
    activeEvidenceId: activeEvidence,
    evidenceOpen,
    railView,
    scrollToHighlight,
  });
  const readerGeneration = useRef(0);
  useLayoutEffect(() => {
    ++readerGeneration.current;
    setSaving(false);
    setResolving(null);
    const pending = saveRecovery.get(recoveryKey);
    if (pending) {
      setPassage(pending);
      setSaveUnknown(true);
      void checkSavedEvidence(pending);
    }
    if (initialPassage && !continuation) {
      textRef.current?.focus({ preventScroll: true });
      scrollToHighlight();
    }
    return () => {
      ++readerGeneration.current;
    };
  }, []);
  const textByteLength = useMemo(() => new TextEncoder().encode(text).byteLength, [text]);
  useEffect(() => {
    const controller = new AbortController();
    setSpansLoading(true);
    setSpansError(null);
    void api
      .evidence(source.matterId, source.id, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setSpans(result.spans);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (isAccessLost(error)) accessLost();
        else if (!isAborted(error)) setSpansError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setSpansLoading(false);
      });
    return () => controller.abort();
  }, [source.matterId, source.id, evidenceKey, accessLost]);
  const captureSelection = useCallback(() => {
    if (!textRef.current || saving || resolving !== null || saveUnknown || reconciling) return;
    try {
      const next = selectedPassage(textRef.current, text);
      if (next) {
        captureNativeSelection();
        setEvidenceOpen(true);
        setPassage(next);
        setQuoteInput(next.quote);
        setActiveEvidence(null);
        setSelectionError(null);
        setSavedNotice(null);
      }
    } catch (error) {
      setSelectionError(errorMessage(error));
    }
  }, [text, saving, resolving, saveUnknown, reconciling, captureNativeSelection]);
  function locate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || resolving !== null || saveUnknown || reconciling) return;
    try {
      const next = locatePassage(text, quoteInput);
      setPassage(next);
      setActiveEvidence(null);
      setSelectionError(null);
      setSavedNotice(null);
    } catch (error) {
      setPassage(null);
      setSelectionError(errorMessage(error));
    }
  }
  function acceptSaved(span: SourceSpan, message: string) {
    saveRecovery.delete(recoveryKey);
    setSaveUnknown(false);
    setSpans((current) => [span, ...current.filter((item) => item.id !== span.id)]);
    setActiveEvidence(span.id);
    setSavedNotice(message);
    setEvidenceError(null);
    setPassage(null);
  }
  async function checkSavedEvidence(candidate: Passage) {
    const issued = readerGeneration.current;
    setReconciling(true);
    setEvidenceError(null);
    try {
      const result = await api.evidence(source.matterId, source.id);
      const confirmed = await confirmedEvidence(source, candidate, result.spans);
      if (issued !== readerGeneration.current) return;
      setSpans(result.spans);
      if (confirmed)
        acceptSaved(confirmed, 'Saved evidence confirmed against this exact source version.');
      else
        setEvidenceError(
          'This save is still unconfirmed. No matching saved evidence is currently visible. Check again before continuing.',
        );
    } catch (error) {
      if (issued !== readerGeneration.current) return;
      if (isAccessLost(error)) accessLost();
      else
        setEvidenceError(
          'This save is still unconfirmed. Current saved evidence could not be checked. Try checking again.',
        );
    } finally {
      if (issued === readerGeneration.current) setReconciling(false);
    }
  }
  async function save() {
    if (
      !passage ||
      saving ||
      spansLoading ||
      spansError ||
      saveUnknown ||
      reconciling ||
      saveRecovery.has(recoveryKey)
    )
      return;
    setSaving(true);
    setEvidenceError(null);
    setSavedNotice(null);
    const issued = readerGeneration.current;
    let submitted = false;
    try {
      const existing = await api.evidence(source.matterId, source.id);
      const confirmed = await confirmedEvidence(source, passage, existing.spans);
      if (issued !== readerGeneration.current) return;
      if (confirmed) {
        acceptSaved(confirmed, 'This exact passage is already saved.');
        return;
      }
      saveRecovery.set(recoveryKey, passage);
      submitted = true;
      const result = await api.createEvidence(source.matterId, source.id, {
        startByte: passage.startByte,
        endByte: passage.endByte,
      });
      if (issued !== readerGeneration.current) return;
      if (!(await confirmedEvidence(source, passage, [result.evidence])))
        throw new Error(
          'The saved passage does not match this source version. Reload the source before continuing.',
        );
      if (issued !== readerGeneration.current) return;
      acceptSaved(result.evidence, 'Passage saved to this matter.');
    } catch (error) {
      if (issued !== readerGeneration.current) return;
      if (submitted && (!(error instanceof ApiError) || error.status >= 500)) {
        setSaveUnknown(true);
        await checkSavedEvidence(passage);
      } else {
        if (submitted) saveRecovery.delete(recoveryKey);
        if (isAccessLost(error)) accessLost();
        else setEvidenceError(errorMessage(error));
      }
    } finally {
      if (issued === readerGeneration.current) setSaving(false);
    }
  }
  async function resolve(span: SourceSpan) {
    if (saving || resolving !== null || saveUnknown || reconciling) return;
    setResolving(span.id);
    setEvidenceError(null);
    setSavedNotice(null);
    const issued = readerGeneration.current;
    try {
      const result = await api.resolveEvidence(source.matterId, source.id, span.id);
      if (issued !== readerGeneration.current) return;
      const evidence = result.evidence;
      if (
        evidence.extractionVersionId !== source.extractionVersion.id ||
        evidence.documentVersionId !== source.documentVersion.id ||
        evidence.documentContentSha256 !== source.documentVersion.contentSha256 ||
        evidence.extractionTextSha256 !== source.extractionVersion.textSha256
      )
        throw new Error(
          'This evidence belongs to a different source version. It cannot be shown in this extraction.',
        );
      characterOffsets(text, evidence);
      setActiveEvidence(evidence.id);
      setResolveRevision((revision) => revision + 1);
      setPassage(null);
      setQuoteInput(evidence.quote);
      setRailView('text');
      setSavedNotice('Exact passage resolved against its saved source version.');
    } catch (error) {
      if (issued !== readerGeneration.current) return;
      setActiveEvidence(null);
      if (isAccessLost(error)) accessLost();
      else setEvidenceError(errorMessage(error));
    } finally {
      if (issued === readerGeneration.current) setResolving(null);
    }
  }
  useEffect(() => {
    // A resumed saved passage gets fresh evidence data, but that arrival must not replace
    // the lawyer's reading point with another automatic jump.
    if (activeEvidence && (!continuation?.view || resolveRevision > 0)) scrollToHighlight();
  }, [activeEvidence, resolveRevision, railView, scrollToHighlight, continuation]);
  if (fidelity)
    return (
      <FidelityWorkspace source={source} back={() => setFidelity(false)} accessLost={accessLost} />
    );
  return (
    <div
      ref={readerRef}
      onKeyDownCapture={refreshOwnedFocus}
      onPointerDownCapture={refreshOwnedFocus}
      onCompositionStartCapture={refreshOwnedFocus}
      onFocusCapture={(event) => {
        const element = event.target;
        if (element instanceof HTMLElement && event.currentTarget.contains(element))
          ownedFocus.current = {
            element,
            epoch: inputIntent.epoch.current,
            identity: sourceIdentity,
          };
      }}
      className={`reader-layout ${narrowReader ? 'reader-narrow' : 'reader-wide'} show-${railView} ${evidenceOpen ? 'evidence-open' : 'evidence-closed'}`}
    >
      <div className="reader-controls">
        <div className="reader-toolbar">
          <button
            className={`button text-button ${showBack ? 'search-reader-back' : 'mobile-back'}`}
            onClick={back}
          >
            <Icon name="arrow" />
            {backLabel}
          </button>
          <span className="reader-mode" title={source.filename}>
            <Icon name="file" />
            <span className="reader-filename">{source.filename}</span>
          </span>
          {source.mediaType ===
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document' && (
            <button
              className="button text-button fidelity-open"
              onClick={() => {
                openComparison();
                setFidelity(true);
              }}
            >
              Compare original
            </button>
          )}
          <button
            className="button text-button details-toggle"
            title="Source details"
            aria-expanded={showInfo}
            onClick={() => setShowInfo(!showInfo)}
          >
            Source details
            <Icon name="info" />
          </button>
          <button
            ref={evidenceToggle}
            className="button text-button reader-evidence-toggle"
            aria-expanded={evidenceOpen}
            aria-controls={evidenceId}
            disabled={saving || saveUnknown || reconciling}
            onClick={() => {
              setEvidenceOpen(!evidenceOpen);
              if (evidenceOpen) setRailView('text');
            }}
          >
            <Icon name="quote" />
            Evidence <span className="count">{saveUnknown ? '?' : spans.length}</span>
          </button>
        </div>
        <div className="reader-auxiliary">
          {showInfo && (
            <section className="source-provenance" aria-label="Source details">
              <dl>
                <div>
                  <dt>Original file</dt>
                  <dd>
                    {source.filename} · {size(source.byteLength)}
                  </dd>
                </div>
                <div>
                  <dt>Extracted</dt>
                  <dd>{dateTime.format(new Date(source.extractionVersion.createdAt))}</dd>
                </div>
                <div>
                  <dt>Text size</dt>
                  <dd>{size(textByteLength)}</dd>
                </div>
                <div>
                  <dt>Parser</dt>
                  <dd>
                    {source.extractionVersion.extractorId}{' '}
                    {source.extractionVersion.extractorVersion}
                  </dd>
                </div>
                {source.warnings.length > 0 && (
                  <div>
                    <dt>Parser notes</dt>
                    <dd>{source.warnings.join(', ')}</dd>
                  </div>
                )}
                <div>
                  <dt>Source version</dt>
                  <dd className="hash">{source.documentVersion.id}</dd>
                </div>
                <div>
                  <dt>Extraction version</dt>
                  <dd className="hash">{source.extractionVersion.id}</dd>
                </div>
                <div>
                  <dt>Source SHA-256</dt>
                  <dd className="hash">{source.documentVersion.contentSha256}</dd>
                </div>
                <div>
                  <dt>Text SHA-256</dt>
                  <dd className="hash">{source.extractionVersion.textSha256}</dd>
                </div>
              </dl>
            </section>
          )}
          <ExtractionNotes warnings={source.warnings} />
        </div>
        <div
          className="mobile-reader-tabs"
          role={narrowReader ? 'tablist' : undefined}
          aria-label={narrowReader ? 'Source views' : undefined}
        >
          <button
            ref={textTab}
            id={textTabId}
            role={narrowReader ? 'tab' : undefined}
            aria-selected={narrowReader ? railView === 'text' : undefined}
            aria-controls={narrowReader ? textPanelId : undefined}
            tabIndex={narrowReader && railView === 'text' ? 0 : -1}
            onKeyDown={navigateTab}
            onClick={() => selectReaderTab('text')}
          >
            Text
          </button>
          <button
            ref={evidenceTab}
            id={evidenceTabId}
            role={narrowReader ? 'tab' : undefined}
            aria-selected={narrowReader ? railView === 'evidence' : undefined}
            aria-controls={narrowReader ? evidenceId : undefined}
            tabIndex={narrowReader && railView === 'evidence' ? 0 : -1}
            onKeyDown={navigateTab}
            onClick={() => selectReaderTab('evidence')}
          >
            Evidence ({saveUnknown ? 'unconfirmed' : spans.length})
            {passage && <span className="selection-dot" />}
          </button>
        </div>
      </div>
      <div
        className="reader-main"
        id={textPanelId}
        role={narrowReader ? 'tabpanel' : undefined}
        aria-labelledby={narrowReader ? textTabId : undefined}
      >
        <div className="paper-scroll">
          <article className="source-paper">
            <header className="paper-heading">
              <span>{source.filename}</span>
              <span>Source text</span>
            </header>
            <p className="reading-hint">Select text to save a passage.</p>
            <pre
              className="source-text"
              aria-busy={saving || resolving !== null || reconciling}
              ref={textRef}
              onPointerUp={captureSelection}
              onKeyUp={captureSelection}
              tabIndex={0}
              aria-label={`Extracted text of ${source.filename}`}
            >
              {highlighted && !customHighlights ? (
                <>
                  {text.slice(0, highlighted.start)}
                  <mark>{text.slice(highlighted.start, highlighted.end)}</mark>
                  {text.slice(highlighted.end)}
                </>
              ) : (
                text
              )}
            </pre>
            {text.length === 0 && <p className="muted">This source has no extractable text.</p>}
            <footer className="paper-footer">
              <span>End of extracted text</span>
              <span>Original formatting may differ.</span>
            </footer>
          </article>
        </div>
      </div>
      <aside
        ref={evidencePanel}
        className="evidence-pane"
        id={evidenceId}
        role={narrowReader ? 'tabpanel' : undefined}
        aria-labelledby={narrowReader ? evidenceTabId : undefined}
        aria-label={narrowReader ? undefined : 'Evidence inspector'}
        tabIndex={narrowReader ? 0 : -1}
      >
        <div className="pane-heading evidence-heading">
          <h2>Evidence</h2>
          <span
            className="count"
            aria-label={saveUnknown ? 'Evidence count unconfirmed' : undefined}
          >
            {saveUnknown ? '?' : spans.length}
          </span>
          <button
            className="icon-button evidence-close"
            aria-label="Close evidence"
            disabled={saving || saveUnknown || reconciling}
            onClick={() => {
              setEvidenceOpen(false);
              setRailView('text');
              evidenceToggle.current?.focus({ preventScroll: true });
            }}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="evidence-scroll">
          <section
            className={`passage-draft ${passage ? 'has-passage' : ''}`}
            aria-labelledby="passage-heading"
          >
            <h3 id="passage-heading">{passage ? 'Selected passage' : 'Keep an exact passage'}</h3>
            {passage ? (
              <>
                <blockquote>{passage.quote}</blockquote>
                <div className="passage-meta">
                  Bytes {passage.startByte}–{passage.endByte}
                  <span>UTF-8</span>
                </div>
                <div className="draft-actions">
                  <button
                    className="button primary"
                    disabled={
                      saving ||
                      spansLoading ||
                      Boolean(spansError) ||
                      resolving !== null ||
                      saveUnknown ||
                      reconciling
                    }
                    onClick={() => {
                      void save();
                    }}
                  >
                    <Icon name="quote" />
                    {saving ? 'Saving…' : 'Save evidence'}
                  </button>
                  <button
                    className="button text-button"
                    disabled={saving || resolving !== null || saveUnknown || reconciling}
                    onClick={() => {
                      setPassage(null);
                      setQuoteInput('');
                      setSelectionError(null);
                    }}
                  >
                    Clear
                  </button>
                </div>
                {saveUnknown && (
                  <div className="evidence-recovery" role="status">
                    <p>
                      The save outcome is unconfirmed. Check current saved evidence before
                      continuing; another save will not be sent.
                    </p>
                    <button
                      className="button secondary"
                      disabled={reconciling || saving}
                      onClick={() => {
                        void checkSavedEvidence(passage);
                      }}
                    >
                      {reconciling ? 'Checking saved evidence…' : 'Check saved evidence'}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <p>Select text in the document, or locate a quotation.</p>
            )}
            <details className="locate-disclosure">
              <summary>
                Locate a quotation
                <Icon name="chevron" />
              </summary>
              <form onSubmit={locate}>
                <label className="field" htmlFor="quote-input">
                  Exact text from the source
                  <textarea
                    id="quote-input"
                    disabled={saving || resolving !== null || saveUnknown || reconciling}
                    rows={4}
                    value={quoteInput}
                    onChange={(event) => setQuoteInput(event.target.value)}
                    placeholder="Paste a complete, unique passage…"
                    spellCheck={false}
                  />
                </label>
                <button
                  className="button secondary"
                  disabled={
                    !quoteInput || saving || resolving !== null || saveUnknown || reconciling
                  }
                >
                  Locate passage
                </button>
              </form>
            </details>
            {selectionError && <ErrorNotice message={selectionError} />}
          </section>
          {savedNotice && (
            <p className="evidence-notice" role="status">
              <Icon name="check" />
              {savedNotice}
            </p>
          )}
          {evidenceError && <ErrorNotice message={evidenceError} />}
          <section className="saved-evidence" aria-labelledby="saved-evidence-heading">
            <h3 id="saved-evidence-heading">Saved passages</h3>
            {spansLoading ? (
              <LoadingRows />
            ) : spansError ? (
              <ErrorNotice message={spansError} retry={() => setEvidenceKey((key) => key + 1)} />
            ) : spans.length === 0 ? (
              <div className="evidence-empty">
                <Icon name="quote" />
                <p>{saveUnknown ? 'No saved evidence confirmed.' : 'No evidence saved yet.'}</p>
                <span>
                  {saveUnknown
                    ? 'Use Check saved evidence above to check the current source version.'
                    : 'Saved passages link to their exact source.'}
                </span>
              </div>
            ) : (
              <ol className="evidence-list">
                {spans.map((span, index) => (
                  <li key={span.id} className={span.id === activeEvidence ? 'is-active' : ''}>
                    <div className="evidence-item-top">
                      <span>Passage {spans.length - index}</span>
                      <span>{date.format(new Date(span.createdAt))}</span>
                    </div>
                    <blockquote>{span.quote}</blockquote>
                    <button
                      className="button text-button resolve-button"
                      onClick={() => {
                        void resolve(span);
                      }}
                      disabled={resolving !== null || saving || saveUnknown || reconciling}
                    >
                      {resolving === span.id
                        ? 'Resolving…'
                        : span.id === activeEvidence
                          ? 'Show source passage'
                          : 'Show in source'}
                      <Icon name="chevron" />
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
