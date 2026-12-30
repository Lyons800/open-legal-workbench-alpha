import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from './api.js';
import type { IngestionJob } from './api.js';
import './ingestion-jobs.css';

type Props = {
  matterId: string;
  newJob: IngestionJob | null;
  onCompleted: (documentId: string, open: boolean) => void;
};

const pending = (job: IngestionJob) => job.status === 'queued' || job.status === 'running';
const failures: Record<NonNullable<IngestionJob['errorCode']>, string> = {
  INVALID_DOCUMENT: 'This source could not be read. Check the file and upload it again.',
  EXTRACTION_UNAVAILABLE: 'Extraction is unavailable. Try uploading this source again later.',
  EXTRACTION_TIMEOUT: 'Extraction took too long. Try a smaller source or upload it again.',
  ATTEMPTS_EXHAUSTED:
    'Extraction could not finish after its allowed attempts. Upload the source again to retry.',
  ACCESS_REVOKED: 'Access changed before extraction could finish.',
  INTERNAL_ERROR: 'Extraction could not finish. Try uploading this source again.',
};

export function IngestionJobs(props: Props) {
  // A matter change discards every cached filename, completion and pending request.
  return <MatterIngestionJobs key={props.matterId} {...props} />;
}

function MatterIngestionJobs({ matterId, newJob, onCompleted }: Props) {
  const [jobs, setJobs] = useState<IngestionJob[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [retry, setRetry] = useState(0);
  const [cancelling, setCancelling] = useState<Set<string>>(() => new Set());
  const seenCompletions = useRef(new Set<string>());
  const initialized = useRef(false);
  const acknowledgedUploads = useRef(new Set<string>());
  const mounted = useRef(true);
  const request = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const callback = useRef(onCompleted);
  const localJob = newJob?.matterId === matterId ? newJob : null;
  const localJobId = localJob?.id;
  useEffect(() => {
    callback.current = onCompleted;
  }, [onCompleted]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const currentGeneration = ++generation.current;
    const controller = new AbortController();
    request.current = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hasPending = Boolean(localJob && pending(localJob));
    const current = () => !controller.signal.aborted && generation.current === currentGeneration;
    async function load() {
      try {
        const { jobs: result } = await api.ingestions(matterId, controller.signal);
        if (!current()) return;
        if (localJobId) acknowledgedUploads.current.add(localJobId);
        setJobs(result);
        setDenied(false);
        setError(null);
        hasPending = result.some(pending);
        for (const job of result) {
          if (job.status !== 'succeeded' || !job.documentId || seenCompletions.current.has(job.id))
            continue;
          seenCompletions.current.add(job.id);
          // Existing successful history is a baseline, not a request to reopen a source.
          if (initialized.current || job.id === localJobId)
            callback.current(job.documentId, job.id === localJobId);
        }
        initialized.current = true;
      } catch (problem) {
        if (!current()) return;
        if (problem instanceof ApiError && [401, 403, 404].includes(problem.status)) {
          setJobs([]);
          setDenied(true);
          hasPending = false;
          setError(
            'Extraction jobs are no longer available. Reload the workspace to check access.',
          );
        } else setError('Could not refresh extraction status. Check the connection or try again.');
      } finally {
        // Poll only while a known job is pending. Retry and reconnect cover other failures.
        if (current() && hasPending)
          timer = setTimeout(() => {
            void load();
          }, 2000);
      }
    }
    void load();
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [matterId, localJobId, retry]);

  useEffect(() => {
    const reconnect = () => setRetry((value) => value + 1);
    window.addEventListener('online', reconnect);
    window.addEventListener('focus', reconnect);
    return () => {
      window.removeEventListener('online', reconnect);
      window.removeEventListener('focus', reconnect);
    };
  }, []);

  async function cancel(job: IngestionJob) {
    if (cancelling.has(job.id)) return;
    // An earlier list response must not overwrite the authoritative cancellation result.
    generation.current += 1;
    request.current?.abort();
    setCancelling((value) => new Set(value).add(job.id));
    setError(null);
    try {
      const result = await api.cancelIngestion(matterId, job.id);
      if (!mounted.current) return;
      setJobs((value) => value.map((item) => (item.id === job.id ? result.job : item)));
    } catch (problem) {
      if (!mounted.current) return;
      if (problem instanceof ApiError && [401, 403, 404].includes(problem.status)) {
        setJobs([]);
        setDenied(true);
        setError('Extraction jobs are no longer available. Reload the workspace to check access.');
      } else setError('Could not cancel extraction. Refresh its status and try again.');
    } finally {
      // Activity preserves hidden pane state; settlement must also run while its effects are off.
      setCancelling((value) => {
        const next = new Set(value);
        next.delete(job.id);
        return next;
      });
      setRetry((value) => value + 1);
    }
  }

  const visible = denied ? [] : jobs.filter((job) => job.status !== 'succeeded');
  if (
    !denied &&
    localJob &&
    pending(localJob) &&
    !acknowledgedUploads.current.has(localJob.id) &&
    !jobs.some((job) => job.id === localJob.id)
  )
    visible.unshift(localJob);
  if (!visible.length && !error) return null;
  return (
    <section className="ingestion-jobs" aria-label="Source extraction jobs">
      <h3>Source extraction</h3>
      {visible.length > 0 && (
        <ul className="ingestion-job-list">
          {visible.map((job) => (
            <li key={job.id} className="ingestion-job">
              <strong className="ingestion-filename" title={job.filename}>
                {job.filename}
              </strong>
              <p className="ingestion-status" role="status">
                {job.status === 'queued'
                  ? 'Queued for extraction'
                  : job.status === 'running'
                    ? 'Extracting source'
                    : job.status === 'cancelled'
                      ? 'Extraction cancelled'
                      : 'Extraction failed'}
                {job.attempt > 0 && (
                  <span>
                    {' '}
                    · Attempt {job.attempt} of {job.maxAttempts}
                  </span>
                )}
              </p>
              {job.status === 'failed' && (
                <p className="ingestion-failure">
                  {job.errorCode
                    ? failures[job.errorCode]
                    : 'This source could not be extracted. Try uploading it again.'}
                </p>
              )}
              {pending(job) && (
                <button
                  className="button text-button ingestion-cancel"
                  disabled={cancelling.has(job.id)}
                  onClick={() => {
                    void cancel(job);
                  }}
                  aria-label={`Cancel extraction of ${job.filename}`}
                >
                  {cancelling.has(job.id) ? 'Cancelling…' : 'Cancel extraction'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <div className="ingestion-error" role="alert">
          <p>{error}</p>
          <button className="button text-button" onClick={() => setRetry((value) => value + 1)}>
            Refresh status
          </button>
        </div>
      )}
    </section>
  );
}
