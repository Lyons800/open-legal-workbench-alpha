export type MatterArea = 'overview' | 'sources' | 'reviews' | 'tasks' | 'assistant';
export type WorkspaceLocation = {
  matterId: string | null;
  area: MatterArea | 'my-work' | 'library';
  documentId: string | null;
  reviewId: string | null;
  taskId: string | null;
  tableId: string | null;
  assistantRunId?: string | null;
  assistantMode?: 'retrieval' | 'conversation';
  retrievalRunId?: string | null;
  retrievalPlanId?: string | null;
  conversationId?: string | null;
  conversationTurnId?: string | null;
  conversationPlanId?: string | null;
  noteId?: string | null;
  libraryCriteriaId?: string | null;
  libraryVersion?: number | null;
  libraryScope?: 'firm';
  libraryItemId?: string | null;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const identity = (parameters: URLSearchParams, name: string) => {
  const values = parameters.getAll(name);
  return values.length === 1 && uuid.test(values[0]!) ? values[0]!.toLowerCase() : null;
};

function readAssistantIdentity(parameters: URLSearchParams, matterId: string | null) {
  const manual = { assistantRunId: null as string | null, noteId: null as string | null };
  const modes = parameters.getAll('mode');
  const conversationKeys = ['conversation', 'conversationTurn', 'conversationPlan'];
  if (modes.length === 1 && modes[0] === 'conversation') {
    const empty = {
      ...manual,
      assistantMode: 'conversation' as const,
      conversationId: null as string | null,
      conversationTurnId: null as string | null,
      conversationPlanId: null as string | null,
    };
    if (
      !matterId ||
      ['run', 'note', 'retrievalRun', 'retrievalPlan'].some((key) => parameters.has(key)) ||
      (parameters.has('conversationTurn') && parameters.has('conversationPlan'))
    )
      return empty;
    const conversationId = identity(parameters, 'conversation');
    const turnId = identity(parameters, 'conversationTurn');
    const planId = identity(parameters, 'conversationPlan');
    if (
      !conversationId ||
      (parameters.has('conversationTurn') && !turnId) ||
      (parameters.has('conversationPlan') && !planId)
    )
      return empty;
    return {
      ...empty,
      conversationId,
      conversationTurnId: turnId,
      conversationPlanId: planId,
    };
  }
  if (modes.length === 1 && modes[0] === 'retrieval') {
    const retrieved = {
      ...manual,
      assistantMode: 'retrieval' as const,
      retrievalRunId: null as string | null,
      retrievalPlanId: null as string | null,
    };
    if (
      !matterId ||
      parameters.has('run') ||
      parameters.has('note') ||
      conversationKeys.some((key) => parameters.has(key)) ||
      (parameters.has('retrievalRun') && parameters.has('retrievalPlan'))
    )
      return retrieved;
    return {
      ...retrieved,
      retrievalRunId: identity(parameters, 'retrievalRun'),
      retrievalPlanId: identity(parameters, 'retrievalPlan'),
    };
  }
  if (
    modes.length ||
    parameters.has('retrievalRun') ||
    parameters.has('retrievalPlan') ||
    conversationKeys.some((key) => parameters.has(key))
  )
    return manual;
  return {
    assistantRunId: matterId && !parameters.has('note') ? identity(parameters, 'run') : null,
    noteId: matterId && !parameters.has('run') ? identity(parameters, 'note') : null,
  };
}

/** Existing matter URLs without a view retain their source-workspace meaning. */
export function readWorkspaceLocation(url: URL): WorkspaceLocation {
  if (url.searchParams.getAll('view').length === 1 && url.searchParams.get('view') === 'library') {
    const criteriaId = identity(url.searchParams, 'criteria');
    const versions = url.searchParams.getAll('version');
    const version =
      versions.length === 1 && /^(?:[1-9]|[12]\d|30)$/.test(versions[0]!)
        ? Number(versions[0])
        : null;
    if (url.searchParams.getAll('scope').length === 1 && url.searchParams.get('scope') === 'firm') {
      const itemId = url.searchParams.has('criteria') ? null : identity(url.searchParams, 'item');
      return {
        ...firmLibraryLocation,
        libraryItemId: itemId && version ? itemId : null,
        libraryVersion: itemId && version ? version : null,
      };
    }
    return {
      ...libraryLocation,
      libraryCriteriaId:
        criteriaId && version && !url.searchParams.has('item') && !url.searchParams.has('scope')
          ? criteriaId
          : null,
      libraryVersion:
        criteriaId && version && !url.searchParams.has('item') && !url.searchParams.has('scope')
          ? version
          : null,
    };
  }
  const matterId = identity(url.searchParams, 'matter');
  const view = url.searchParams.get('view');
  const area =
    !matterId && view === 'my-work'
      ? 'my-work'
      : view === 'overview' ||
          view === 'reviews' ||
          view === 'tasks' ||
          (view === 'assistant' && url.searchParams.getAll('view').length === 1)
        ? view
        : 'sources';
  return {
    matterId,
    area,
    documentId: matterId && area === 'sources' ? identity(url.searchParams, 'document') : null,
    reviewId:
      matterId && area === 'reviews' && !url.searchParams.has('table')
        ? identity(url.searchParams, 'review')
        : null,
    tableId:
      matterId && area === 'reviews' && !url.searchParams.has('review')
        ? identity(url.searchParams, 'table')
        : null,
    taskId: matterId && area === 'tasks' ? identity(url.searchParams, 'task') : null,
    ...(area === 'assistant' ? readAssistantIdentity(url.searchParams, matterId) : {}),
  };
}

export function workspaceHref(location: WorkspaceLocation): string {
  if (location.area === 'library') {
    const query = new URLSearchParams({ view: 'library' });
    const firm = location.libraryScope === 'firm';
    if (firm) query.set('scope', 'firm');
    const id = firm ? location.libraryItemId : location.libraryCriteriaId;
    if (
      id &&
      uuid.test(id) &&
      Number.isInteger(location.libraryVersion) &&
      location.libraryVersion! >= 1 &&
      location.libraryVersion! <= 30
    ) {
      query.set(firm ? 'item' : 'criteria', id.toLowerCase());
      query.set('version', String(location.libraryVersion));
    }
    return `/?${query.toString()}`;
  }
  if (!location.matterId) return location.area === 'my-work' ? '/?view=my-work' : '/';
  const query = new URLSearchParams({ matter: location.matterId });
  if (location.area !== 'sources' || location.documentId) query.set('view', location.area);
  if (location.area === 'sources' && location.documentId)
    query.set('document', location.documentId);
  if (location.area === 'reviews') {
    if (location.reviewId && !location.tableId) query.set('review', location.reviewId);
    else if (location.tableId && !location.reviewId) query.set('table', location.tableId);
  }
  if (location.area === 'tasks' && location.taskId) query.set('task', location.taskId);
  if (location.area === 'assistant') {
    if (location.assistantMode === 'conversation') {
      query.set('mode', 'conversation');
      if (
        location.conversationId &&
        uuid.test(location.conversationId) &&
        !location.assistantRunId &&
        !location.noteId &&
        !location.retrievalRunId &&
        !location.retrievalPlanId &&
        !(location.conversationTurnId && location.conversationPlanId) &&
        (!location.conversationTurnId || uuid.test(location.conversationTurnId)) &&
        (!location.conversationPlanId || uuid.test(location.conversationPlanId))
      ) {
        query.set('conversation', location.conversationId.toLowerCase());
        if (location.conversationTurnId)
          query.set('conversationTurn', location.conversationTurnId.toLowerCase());
        if (location.conversationPlanId)
          query.set('conversationPlan', location.conversationPlanId.toLowerCase());
      }
    } else if (location.assistantMode === 'retrieval') {
      query.set('mode', 'retrieval');
      if (
        !location.assistantRunId &&
        !location.noteId &&
        !location.conversationId &&
        !location.conversationTurnId &&
        !location.conversationPlanId
      ) {
        if (
          location.retrievalRunId &&
          !location.retrievalPlanId &&
          uuid.test(location.retrievalRunId)
        )
          query.set('retrievalRun', location.retrievalRunId.toLowerCase());
        else if (
          location.retrievalPlanId &&
          !location.retrievalRunId &&
          uuid.test(location.retrievalPlanId)
        )
          query.set('retrievalPlan', location.retrievalPlanId.toLowerCase());
      }
    } else if (
      !location.retrievalRunId &&
      !location.retrievalPlanId &&
      !location.conversationId &&
      !location.conversationTurnId &&
      !location.conversationPlanId
    ) {
      if (location.assistantRunId && !location.noteId && uuid.test(location.assistantRunId))
        query.set('run', location.assistantRunId.toLowerCase());
      else if (location.noteId && !location.assistantRunId && uuid.test(location.noteId))
        query.set('note', location.noteId.toLowerCase());
    }
  }
  return `/?${query.toString()}`;
}

export const matterLocation = (
  matterId: string,
  area: MatterArea = 'overview',
): WorkspaceLocation => ({
  matterId,
  area,
  documentId: null,
  reviewId: null,
  taskId: null,
  tableId: null,
  ...(area === 'assistant' ? { assistantRunId: null, noteId: null } : {}),
});
export const allMattersLocation: WorkspaceLocation = {
  matterId: null,
  area: 'sources',
  documentId: null,
  reviewId: null,
  taskId: null,
  tableId: null,
};
export const myWorkLocation: WorkspaceLocation = { ...allMattersLocation, area: 'my-work' };
export const libraryLocation: WorkspaceLocation = {
  ...allMattersLocation,
  area: 'library',
  libraryCriteriaId: null,
  libraryVersion: null,
};
export const libraryCriteriaLocation = (id: string, version: number): WorkspaceLocation => ({
  ...libraryLocation,
  libraryCriteriaId: id,
  libraryVersion: version,
});
export const firmLibraryLocation: WorkspaceLocation = {
  ...libraryLocation,
  libraryScope: 'firm',
  libraryItemId: null,
};
export const firmCriteriaLocation = (id: string, version: number): WorkspaceLocation => ({
  ...firmLibraryLocation,
  libraryItemId: id,
  libraryVersion: version,
});
export const taskLocation = (matterId: string, taskId: string): WorkspaceLocation => ({
  ...matterLocation(matterId, 'tasks'),
  taskId,
});

export const tableLocation = (matterId: string, tableId: string): WorkspaceLocation => ({
  ...matterLocation(matterId, 'reviews'),
  tableId,
});

export const assistantRunLocation = (matterId: string, runId: string): WorkspaceLocation => ({
  ...matterLocation(matterId, 'assistant'),
  assistantRunId: runId,
});
export const matterNoteLocation = (matterId: string, noteId: string): WorkspaceLocation => ({
  ...matterLocation(matterId, 'assistant'),
  noteId,
});

export const retrievalLocation = (matterId: string): WorkspaceLocation => ({
  ...matterLocation(matterId, 'assistant'),
  assistantMode: 'retrieval',
  retrievalRunId: null,
  retrievalPlanId: null,
});
export const retrievalPlanLocation = (matterId: string, planId: string): WorkspaceLocation => ({
  ...retrievalLocation(matterId),
  retrievalPlanId: planId,
});
export const retrievalRunLocation = (matterId: string, runId: string): WorkspaceLocation => ({
  ...retrievalLocation(matterId),
  retrievalRunId: runId,
});

export const conversationLocation = (matterId: string): WorkspaceLocation => ({
  ...matterLocation(matterId, 'assistant'),
  assistantMode: 'conversation',
  conversationId: null,
  conversationTurnId: null,
  conversationPlanId: null,
});
export const conversationThreadLocation = (
  matterId: string,
  conversationId: string,
): WorkspaceLocation => ({ ...conversationLocation(matterId), conversationId });
export const conversationTurnLocation = (
  matterId: string,
  conversationId: string,
  turnId: string,
): WorkspaceLocation => ({
  ...conversationThreadLocation(matterId, conversationId),
  conversationTurnId: turnId,
});
export const conversationPlanLocation = (
  matterId: string,
  conversationId: string,
  planId: string,
): WorkspaceLocation => ({
  ...conversationThreadLocation(matterId, conversationId),
  conversationPlanId: planId,
});
