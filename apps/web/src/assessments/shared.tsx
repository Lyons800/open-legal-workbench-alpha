import type { AssessmentRunStatus } from '@open-legal-workbench/contracts';
import { ApiError } from '../api.js';
import { Icon } from '../icons.js';
export const time = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
export const denied = (error: unknown) =>
  error instanceof ApiError && [401, 403, 404].includes(error.status);
export const pending = (run: AssessmentRunStatus) =>
  run.status === 'queued' || run.status === 'running';
export const stateName = (run: AssessmentRunStatus): string =>
  run.status === 'completed'
    ? 'Published'
    : run.status === 'failed'
      ? 'Failed'
      : run.status === 'cancelled'
        ? 'Cancelled'
        : run.phase === 'validating'
          ? 'Validating evidence'
          : run.phase === 'response-recorded'
            ? 'Response saved'
            : run.phase === 'dispatching'
              ? 'Sending to processor'
              : 'Queued';
export function Notice({ children, retry }: { children: string; retry?: () => void }) {
  return (
    <div className="assessment-notice" role="alert">
      <p>{children}</p>
      {retry && (
        <button type="button" className="button secondary" onClick={retry}>
          <Icon name="retry" />
          Refresh
        </button>
      )}
    </div>
  );
}
export function Loading({ children }: { children: string }) {
  return (
    <div className="assessment-loading" role="status">
      <p>{children}</p>
      <span />
      <span />
      <span />
    </div>
  );
}
