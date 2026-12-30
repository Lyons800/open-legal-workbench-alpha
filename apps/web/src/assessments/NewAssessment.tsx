import { useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  AssessmentProfileOption,
  AssessmentRunRequestSummary,
  AssessmentWorkspace as Workspace,
  CreateAssessmentRunInput,
  ReviewDetail,
} from '@open-legal-workbench/contracts';
import { api, ApiError, errorMessage } from '../api.js';
import { Icon } from '../icons.js';
import type { Source } from './types.js';
import { denied, Notice } from './shared.js';
const pointCount = (text: string) => Array.from(text).length;
type CriterionDraft = { id: string; text: string };
export function NewAssessment({
  matterId,
  review,
  sources,
  workspace,
  blocked,
  previous,
  uncertain,
  onAccessLost,
  onStarted,
  refresh,
  onBusy,
}: {
  matterId: string;
  review: ReviewDetail;
  sources: readonly Source[];
  workspace: Workspace;
  blocked: boolean;
  previous: AssessmentRunRequestSummary | null;
  uncertain: boolean;
  onAccessLost: () => void;
  onStarted: (runId: string) => void;
  refresh: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const [criteria, setCriteria] = useState<CriterionDraft[]>(
    () =>
      previous?.criteria.map((criterion) => ({ ...criterion })) ?? [
        { id: 'criterion-1', text: '' },
      ],
  );
  const [contractId, setContractId] = useState(
    () =>
      previous?.inputs.find((input) => input.role === 'contract')?.documentVersionId ??
      (review.review.inputDocuments.length === 1
        ? review.review.inputDocuments[0]!.documentVersionId
        : ''),
  );
  const [profileId, setProfileId] = useState(() =>
    previous && workspace.profiles.some((profile) => profile.id === previous.profileId)
      ? previous.profileId
      : '',
  );
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<{
    input: CreateAssessmentRunInput;
    configurationSha256: string;
    profile: AssessmentProfileOption;
  } | null>(null);
  const [submittedRun, setSubmittedRun] = useState<string | null>(null);
  const counter = useRef(11);
  const generation = useRef(0);
  const mutating = useRef(false);
  const lookup = useRef<AbortController | null>(null);
  const scope = useRef<HTMLFormElement | null>(null);
  useLayoutEffect(() => {
    ++generation.current;
    return () => {
      ++generation.current;
      lookup.current?.abort();
    };
  }, []);
  const selectedProfile =
    attempt?.profile ?? workspace.profiles.find((profile) => profile.id === profileId);
  const combined =
    pointCount(review.review.playbookText ?? '') +
    criteria.reduce((sum, criterion) => sum + pointCount(criterion.text), 0);
  const supported = workspace.supportedInputSet && review.review.inputDocuments.length <= 2;
  const canStart =
    supported &&
    workspace.executionEnabled &&
    selectedProfile?.available &&
    selectedProfile.processingAllowed &&
    Boolean(contractId) &&
    criteria.length >= 1 &&
    criteria.length <= 10 &&
    criteria.every((criterion) => criterion.text.trim()) &&
    combined <= 12000 &&
    (!uncertain || acknowledged) &&
    !blocked &&
    !busy &&
    !submittedRun;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canStart || mutating.current) return;
    mutating.current = true;
    const input: CreateAssessmentRunInput = attempt?.input ?? {
      profileId,
      inputs:
        review.review.inputDocuments.length === 1
          ? [{ documentVersionId: contractId, role: 'contract' }]
          : [
              { documentVersionId: contractId, role: 'contract' },
              {
                documentVersionId: review.review.inputDocuments.find(
                  (source) => source.documentVersionId !== contractId,
                )!.documentVersionId,
                role: 'amendment',
              },
            ],
      criteria: criteria.map((criterion) => ({ ...criterion })),
      expectedReviewRevision: review.review.revision,
      idempotencyKey: crypto.randomUUID(),
    };
    const configurationSha256 = attempt?.configurationSha256 ?? selectedProfile.configurationSha256;
    Object.freeze(input);
    Object.freeze(input.inputs);
    input.inputs.forEach(Object.freeze);
    Object.freeze(input.criteria);
    input.criteria.forEach(Object.freeze);
    setAttempt({ input, configurationSha256, profile: Object.freeze({ ...selectedProfile }) });
    setBusy(true);
    onBusy(true);
    setError(null);
    const current = generation.current;
    try {
      const response = await api.startAssessment(
        matterId,
        review.review.id,
        input,
        configurationSha256,
      );
      if (!scope.current?.isConnected) return;
      setSubmittedRun(response.run.id);
      if (current === generation.current) onStarted(response.run.id);
    } catch (problem) {
      if (!scope.current?.isConnected) return;
      if (
        problem instanceof ApiError &&
        problem.status === 403 &&
        problem.code === 'PROCESSING_DENIED'
      ) {
        // Permission to disclose to a processor is separate from permission to read the case.
        // A rejected retry also cannot disprove a previously uncertain submission.
        if (!attempt) setAttempt(null);
        refresh();
        setError(
          attempt
            ? 'Processing approval changed. Your earlier submission remains unconfirmed and its exact request has been kept. Check persisted runs before starting another request.'
            : 'Processing approval changed. Your criteria and review drafts have been kept. Ask your workspace operator to check approval for the complete source set, then refresh.',
        );
      } else if (denied(problem)) onAccessLost();
      else {
        if (problem instanceof ApiError && problem.status < 500 && !attempt) {
          setAttempt(null);
          refresh();
          setError(
            problem.code === 'PROCESSOR_CHANGED'
              ? 'The processor configuration changed. Review the refreshed disclosure before explicitly starting again. Your criteria have been kept.'
              : errorMessage(problem),
          );
        } else {
          setError(
            'The earlier submission remains unconfirmed. Check persisted runs by its exact operation key before starting another request. You can also retry the same original submission.',
          );
        }
      }
    } finally {
      mutating.current = false;
      setBusy(false);
      onBusy(false);
    }
  }
  async function reconcile() {
    if (!attempt || busy || mutating.current) return;
    mutating.current = true;
    const controller = new AbortController();
    lookup.current = controller;
    setBusy(true);
    onBusy(true);
    setError(null);
    const current = generation.current;
    try {
      const runs = await api.assessmentRuns(matterId, review.review.id, controller.signal);
      for (const run of runs.runs) {
        if (!scope.current?.isConnected || current !== generation.current) return;
        const summary = await api.assessmentRunRequest(
          matterId,
          review.review.id,
          run.id,
          controller.signal,
        );
        if (
          summary.request.runId !== run.id ||
          summary.request.reviewId !== review.review.id ||
          summary.request.matterId !== matterId ||
          summary.request.inputSetSha256 !== review.review.inputSetSha256
        )
          throw new Error('The saved run does not match this exact review.');
        if (summary.request.idempotencyKey === attempt.input.idempotencyKey) {
          const actual = summary.request;
          if (
            actual.configurationSha256 !== attempt.configurationSha256 ||
            actual.profileId !== attempt.input.profileId ||
            actual.reviewRevision !== attempt.input.expectedReviewRevision ||
            JSON.stringify(actual.criteria) !== JSON.stringify(attempt.input.criteria) ||
            actual.inputs.some(
              (source) =>
                !attempt.input.inputs.some(
                  (input) =>
                    input.documentVersionId === source.documentVersionId &&
                    input.role === source.role,
                ),
            ) ||
            actual.inputs.length !== attempt.input.inputs.length
          )
            throw new Error(
              'The saved operation key does not match this exact submission. Ask your workspace operator to check it.',
            );
          if (!scope.current?.isConnected || current !== generation.current) return;
          setSubmittedRun(run.id);
          onStarted(run.id);
          return;
        }
      }
      if (scope.current?.isConnected && current === generation.current)
        setError(
          'No matching submission appears in the recent run list. Its outcome remains unconfirmed; retry only the same preserved request.',
        );
    } catch (problem) {
      if (scope.current?.isConnected) {
        if (denied(problem)) onAccessLost();
        else if (current === generation.current) setError(errorMessage(problem));
      }
    } finally {
      mutating.current = false;
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <form
      ref={(node) => {
        if (node) scope.current = node;
      }}
      className="assessment-create"
      aria-label="New AI assessment"
      onSubmit={(event) => {
        void submit(event);
      }}
    >
      <h4>{previous ? 'Another assessment' : 'New assessment'}</h4>
      <p className="assessment-intro">
        Send the complete contract and optional amendment against criteria you specify. The source
        documents stay unchanged.
      </p>
      {!workspace.executionEnabled && (
        <p className="assessment-availability">
          AI assessment execution is disabled by your workspace operator. Manual findings remain
          available.
        </p>
      )}
      {!supported && (
        <p className="assessment-availability">
          Assessments currently require a complete review with one contract and at most one
          amendment. This review has {review.review.inputDocuments.length} sources; none will be
          silently omitted.
        </p>
      )}
      {submittedRun ? (
        <div className="assessment-submitted" role="status">
          <p>The assessment was submitted.</p>
          <button
            type="button"
            className="button secondary"
            onClick={() => onStarted(submittedRun)}
          >
            View assessment run
          </button>
        </div>
      ) : (
        <>
          <fieldset className="review-fieldset" disabled={blocked || busy || Boolean(attempt)}>
            <section className="assessment-form-section">
              <h5>Complete source set</h5>
              {review.review.inputDocuments.length === 1 ? (
                <div className="assessment-source-role">
                  <span>Contract</span>
                  <strong>
                    {sources.find((source) => source.id === contractId)?.filename ??
                      'Fixed source version'}
                  </strong>
                </div>
              ) : (
                <label className="field">
                  Contract source
                  <select
                    value={contractId}
                    onChange={(event) => setContractId(event.target.value)}
                    disabled={!supported}
                  >
                    <option value="">Choose the contract</option>
                    {sources.map((source) => (
                      <option key={source.id} value={source.id}>
                        {source.filename}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {review.review.inputDocuments.length === 2 && (
                <p className="assessment-meta">
                  Amendment:{' '}
                  {contractId
                    ? sources.find((source) => source.id !== contractId)?.filename
                    : 'the other source, after the contract is selected'}
                  .
                </p>
              )}
              <p className="assessment-meta">
                Exact versions and existing review instructions are fixed by this review.
              </p>
            </section>
            <section className="assessment-form-section">
              <div className="assessment-form-heading">
                <h5>Review criteria</h5>
                <span>{criteria.length} of 10</span>
              </div>
              {criteria.map((criterion, index) => (
                <div className="assessment-criterion-field" key={criterion.id}>
                  <label className="field">
                    Criterion {index + 1}
                    <textarea
                      value={criterion.text}
                      required
                      rows={3}
                      onChange={(event) =>
                        setCriteria((current) =>
                          current.map((row) =>
                            row.id === criterion.id ? { ...row, text: event.target.value } : row,
                          ),
                        )
                      }
                      placeholder="State what you want checked against these sources."
                    />
                  </label>
                  <button
                    type="button"
                    className="button text-button"
                    disabled={criteria.length === 1}
                    aria-label={`Remove criterion ${index + 1}`}
                    onClick={() =>
                      setCriteria((current) => current.filter((row) => row.id !== criterion.id))
                    }
                  >
                    Remove
                  </button>
                </div>
              ))}
              <div className="assessment-criteria-actions">
                <button
                  type="button"
                  className="button secondary"
                  disabled={criteria.length >= 10}
                  onClick={() => {
                    let id = `criterion-${counter.current++}`;
                    while (criteria.some((criterion) => criterion.id === id))
                      id = `criterion-${counter.current++}`;
                    setCriteria((current) => [...current, { id, text: '' }]);
                  }}
                >
                  <Icon name="plus" />
                  Add criterion
                </button>
                <span className={combined > 12000 ? 'assessment-limit-error' : 'assessment-meta'}>
                  {combined.toLocaleString('en-GB')} of 12,000 characters, including review
                  instructions
                </span>
              </div>
            </section>
            <section className="assessment-form-section">
              <h5>Processor and disclosure</h5>
              <label className="field">
                Processor
                <select value={profileId} onChange={(event) => setProfileId(event.target.value)}>
                  <option value="">Choose a configured processor</option>
                  {workspace.profiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.id} · {profile.model}
                      {!profile.available
                        ? ' · unavailable'
                        : !profile.processingAllowed
                          ? ' · approval required'
                          : ''}
                    </option>
                  ))}
                </select>
              </label>
              {workspace.profiles.length === 0 && (
                <p className="assessment-meta">
                  No processing profile is available for this review. Your workspace operator
                  manages configuration and approvals.
                </p>
              )}
              {selectedProfile && <ProcessorDisclosure profile={selectedProfile} />}
            </section>
            {uncertain && (
              <label className="assessment-acknowledgement">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(event) => setAcknowledged(event.target.checked)}
                />
                <span>
                  The previous request’s outcome is unknown. I understand this is a new request and
                  may incur another charge.
                </span>
              </label>
            )}
          </fieldset>
          {error && <Notice>{error}</Notice>}
          {attempt && !busy && (
            <p className="assessment-meta">
              The original submission is preserved. Retrying sends the same arguments and operation
              key.
            </p>
          )}
          <div className="assessment-form-actions">
            <button type="submit" className="button primary" disabled={!canStart}>
              {busy ? 'Submitting…' : attempt ? 'Retry same submission' : 'Start assessment'}
            </button>
            {attempt && (
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => {
                  void reconcile();
                }}
              >
                Check persisted runs
              </button>
            )}
          </div>
          <p className="assessment-footnote">
            Starting an assessment sends these source texts and instructions to the selected
            processor and may incur a charge. Availability and approval are point-in-time checks;
            budget and current authority are verified again before disclosure.
          </p>
        </>
      )}
    </form>
  );
}
function ProcessorDisclosure({ profile }: { profile: AssessmentProfileOption }) {
  return (
    <div className="assessment-disclosure">
      <dl>
        <div>
          <dt>Model</dt>
          <dd>{profile.model}</dd>
        </div>
        <div>
          <dt>Processing</dt>
          <dd>Customer-controlled cloud</dd>
        </div>
        <div>
          <dt>Declared location</dt>
          <dd>{profile.declaredProcessingLocation}</dd>
        </div>
        <div>
          <dt>Account data-policy reference</dt>
          <dd>{profile.dataPolicyReference}</dd>
        </div>
        <div>
          <dt>Response storage setting</dt>
          <dd>{profile.storeResponses === false ? 'store: false' : 'Unknown'}</dd>
        </div>
      </dl>
      <p>
        These are operator declarations and request settings. They do not verify retention,
        residency, account controls or processor health.
      </p>
      {!profile.available ? (
        <p>Execution is unavailable for this profile.</p>
      ) : !profile.processingAllowed ? (
        <p>Processing approval is required for the complete source set.</p>
      ) : null}
    </div>
  );
}
