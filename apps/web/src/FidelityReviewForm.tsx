import { useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  FIDELITY_DIMENSIONS,
  FIDELITY_CHECK_STATUSES,
  parseContract,
} from '@open-legal-workbench/contracts/browser';
import type {
  CreateFidelityReviewInput,
  FidelityObservation,
  FidelityReview,
  FidelityWorkspace,
} from '@open-legal-workbench/contracts';
import { api, ApiError, errorMessage } from './api.js';
import { locatePassage } from './selection.js';
import { checkLabels, dimensionLabels } from './fidelity-labels.js';
import { DOCX_PREVIEW_ENGINE, DOCX_PREVIEW_VERSION } from './DocxPreview.js';

type Finding = FidelityObservation['findings'][number] & { quoteInput: string };
const initialReview = (): FidelityObservation => ({
  completion: 'partial',
  coverage: 'unknown',
  application: { name: DOCX_PREVIEW_ENGINE, version: DOCX_PREVIEW_VERSION },
  revisionView: 'other',
  revisionNotes: 'Browser approximation; revision display is not a verified Word view.',
  originalOpened: false,
  extractedTextRead: false,
  warningsReviewed: false,
  comparedExactOriginal: false,
  checks: FIDELITY_DIMENSIONS.map((dimension) => ({
    dimension,
    status: 'not-assessed',
    reason: '',
  })),
  findings: [],
  notes: '',
});
type Props = {
  workspace: FidelityWorkspace;
  blocked: boolean;
  previewReady: boolean;
  onSaved: (record: FidelityReview) => void;
  accessLost: () => void;
};

export function FidelityReviewForm({
  workspace,
  blocked,
  previewReady,
  onSaved,
  accessLost,
}: Props) {
  const [scope, setScope] = useState<CreateFidelityReviewInput['scope']>({
    revisionState: 'unknown',
    revisionNotes: '',
    contentScope: '',
  });
  const [review, setReview] = useState(initialReview);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [acknowledged, setAcknowledged] = useState(false);
  const [externalOriginalOpened, setExternalOriginalOpened] = useState(false);
  const [pending, setPending] = useState<CreateFidelityReviewInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    ++generation.current;
    setBusy(false);
    return () => {
      ++generation.current;
      controller.current?.abort();
    };
  }, [blocked]);
  const locked = blocked || busy || pending !== null;
  function update<K extends keyof FidelityObservation>(key: K, value: FidelityObservation[K]) {
    setReview((current) => ({ ...current, [key]: value }));
  }
  function updateFinding(id: string, changes: Partial<Finding>) {
    setFindings((current) => current.map((f) => (f.id === id ? { ...f, ...changes } : f)));
  }
  function locate(finding: Finding) {
    try {
      updateFinding(finding.id, {
        extractionEvidence: finding.quoteInput
          ? locatePassage(workspace.document.extractionVersion.normalizedText, finding.quoteInput)
          : null,
      });
      setError(null);
    } catch (problem) {
      updateFinding(finding.id, { extractionEvidence: null });
      setError(errorMessage(problem));
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (blocked || busy) return;
    let input: CreateFidelityReviewInput;
    try {
      if (
        !pending &&
        externalOriginalOpened &&
        (!review.application.name.trim() ||
          !review.application.version.trim() ||
          review.application.name === DOCX_PREVIEW_ENGINE)
      )
        throw new Error(
          'Record the approved document application and its version before attesting to an external comparison.',
        );
      input = pending ?? {
        requestId: crypto.randomUUID(),
        binding: workspace.binding,
        scope,
        review: {
          ...review,
          originalOpened: review.originalOpened || externalOriginalOpened,
          findings: findings.map(({ quoteInput, ...finding }) => ({
            ...finding,
            extractionEvidence: quoteInput
              ? locatePassage(workspace.document.extractionVersion.normalizedText, quoteInput)
              : null,
          })),
        },
        display: { limitationsAcknowledged: acknowledged },
      };
      // Reject malformed local values before a write identity is frozen for uncertain recovery.
      try {
        parseContract('create-fidelity-review-input', input);
      } catch {
        throw new Error(
          'Check the comparison scope, discrepancy descriptions and field limits before saving. Required descriptions cannot contain only spaces.',
        );
      }
    } catch (problem) {
      setError(errorMessage(problem));
      return;
    }
    setPending(input);
    setBusy(true);
    setError(null);
    setNotice(null);
    const current = generation.current;
    const request = new AbortController();
    controller.current = request;
    try {
      const result = await api.saveFidelityReview(
        workspace.document.matterId,
        workspace.document.id,
        input,
        request.signal,
      );
      if (current !== generation.current || request.signal.aborted) return;
      if (
        result.record.requestId !== input.requestId ||
        result.record.binding.extractionVersionId !== workspace.binding.extractionVersionId ||
        result.record.binding.documentContentSha256 !== workspace.binding.documentContentSha256
      )
        throw new Error(
          'The saved review does not match this comparison. Refresh before continuing.',
        );
      onSaved(result.record);
      setPending(null);
      setReview(initialReview());
      setFindings([]);
      setAcknowledged(false);
      setExternalOriginalOpened(false);
      setNotice('Fidelity review saved. The original and extraction are unchanged.');
    } catch (problem) {
      if (current !== generation.current || request.signal.aborted) return;
      if (problem instanceof ApiError && [401, 403, 404].includes(problem.status)) {
        accessLost();
        return;
      }
      // Definitive validation rejections permit correction; uncertain writes retry the same immutable input.
      if (problem instanceof ApiError && [400, 409, 413, 422].includes(problem.status))
        setPending(null);
      setError(errorMessage(problem));
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  if (blocked) return null;
  return (
    <form className="fidelity-form" onSubmit={(event) => void save(event)}>
      <h3>Record your comparison</h3>
      <p className="muted">
        Record what you checked and what you could not assess. A browser preview cannot establish
        complete Word fidelity.
      </p>
      <fieldset disabled={locked}>
        <legend>Scope and display</legend>
        <label>
          Comparison scope
          <textarea
            required
            maxLength={4096}
            value={scope.contentScope}
            onChange={(e) => setScope({ ...scope, contentScope: e.target.value })}
            placeholder="Which parts and features did you compare?"
          />
        </label>
        <div className="fidelity-field-pair">
          <label>
            Completion
            <select
              value={review.completion}
              onChange={(e) =>
                update('completion', e.target.value as FidelityObservation['completion'])
              }
            >
              <option value="not-started">Not started</option>
              <option value="partial">Partial</option>
              <option value="complete">Complete for declared scope</option>
            </select>
          </label>
          <label>
            Coverage
            <select
              value={review.coverage}
              onChange={(e) =>
                update('coverage', e.target.value as FidelityObservation['coverage'])
              }
            >
              <option value="unknown">Unknown</option>
              <option value="sample">Sample</option>
              <option value="whole-source">Whole source</option>
            </select>
          </label>
        </div>
        <label>
          Intended revision state
          <select
            value={scope.revisionState}
            onChange={(e) =>
              setScope({ ...scope, revisionState: e.target.value as typeof scope.revisionState })
            }
          >
            <option value="unknown">Unknown</option>
            <option value="insertions-included-deletions-omitted">
              Insertions included, deletions omitted
            </option>
            <option value="other">Other (describe below)</option>
          </select>
        </label>
        <label>
          Scope revision notes
          <textarea
            maxLength={4096}
            value={scope.revisionNotes}
            onChange={(e) => setScope({ ...scope, revisionNotes: e.target.value })}
          />
        </label>
        <details open={externalOriginalOpened || undefined}>
          <summary>Application and revision display</summary>
          <p className="muted">
            The embedded preview uses {DOCX_PREVIEW_ENGINE} {DOCX_PREVIEW_VERSION}. If you also
            opened the downloaded original, record that application and its actual display
            conditions.
          </p>
          <div className="fidelity-field-pair">
            <label>
              Application name
              <input
                maxLength={256}
                value={review.application.name}
                onChange={(e) =>
                  update('application', { ...review.application, name: e.target.value })
                }
              />
            </label>
            <label>
              Application version
              <input
                maxLength={256}
                value={review.application.version}
                onChange={(e) =>
                  update('application', { ...review.application, version: e.target.value })
                }
              />
            </label>
          </div>
          <label>
            Displayed revision view
            <select
              value={review.revisionView}
              onChange={(e) =>
                update('revisionView', e.target.value as FidelityObservation['revisionView'])
              }
            >
              {['other', 'unknown', 'no-markup', 'all-markup', 'original'].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label>
            Display revision notes
            <textarea
              maxLength={4096}
              value={review.revisionNotes}
              onChange={(e) => update('revisionNotes', e.target.value)}
            />
          </label>
        </details>
      </fieldset>
      <fieldset disabled={locked}>
        <legend>Comparison checks</legend>
        <p className="muted">
          Give a reason for every assessed result. Use outside scope or not assessed when the
          preview cannot show a feature. Extraction notes are not a complete feature inventory.
        </p>
        <div className="fidelity-checks">
          {review.checks.map((check, index) => (
            <fieldset key={check.dimension} className="fidelity-check">
              <legend>{dimensionLabels[check.dimension]}</legend>
              <select
                aria-label={`${dimensionLabels[check.dimension]} result`}
                value={check.status}
                onChange={(e) =>
                  update(
                    'checks',
                    review.checks.map((c, i) =>
                      i === index ? { ...c, status: e.target.value as typeof check.status } : c,
                    ),
                  )
                }
              >
                {FIDELITY_CHECK_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {checkLabels[status]}
                  </option>
                ))}
              </select>
              <textarea
                aria-label={`${dimensionLabels[check.dimension]} reason`}
                placeholder="Reason, limitation or observation"
                maxLength={4096}
                value={check.reason}
                onChange={(e) =>
                  update(
                    'checks',
                    review.checks.map((c, i) =>
                      i === index ? { ...c, reason: e.target.value } : c,
                    ),
                  )
                }
              />
            </fieldset>
          ))}
        </div>
      </fieldset>
      <fieldset disabled={locked}>
        <legend>Discrepancies</legend>
        <p className="muted">
          Describe the location in the original. An optional extraction quote must match exactly; it
          is bound using UTF-8 byte offsets.
        </p>
        {findings.map((finding, index) => (
          <fieldset className="fidelity-finding" key={finding.id}>
            <legend>Discrepancy {index + 1}</legend>
            <div className="fidelity-field-pair">
              <label>
                Dimension
                <select
                  value={finding.dimension}
                  onChange={(e) =>
                    updateFinding(finding.id, { dimension: e.target.value as Finding['dimension'] })
                  }
                >
                  {FIDELITY_DIMENSIONS.map((d) => (
                    <option key={d} value={d}>
                      {dimensionLabels[d]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Severity
                <select
                  value={finding.severity}
                  onChange={(e) =>
                    updateFinding(finding.id, { severity: e.target.value as Finding['severity'] })
                  }
                >
                  {['unknown', 'minor', 'material'].map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Original locator
              <input
                required
                maxLength={4096}
                value={finding.originalLocator}
                onChange={(e) => updateFinding(finding.id, { originalLocator: e.target.value })}
              />
            </label>
            <label>
              Description
              <textarea
                required
                maxLength={12000}
                value={finding.description}
                onChange={(e) => updateFinding(finding.id, { description: e.target.value })}
              />
            </label>
            <label>
              Exact extracted passage (optional)
              <textarea
                maxLength={12000}
                value={finding.quoteInput}
                onChange={(e) =>
                  updateFinding(finding.id, {
                    quoteInput: e.target.value,
                    extractionEvidence: null,
                  })
                }
              />
            </label>
            <div className="fidelity-actions">
              <button type="button" className="button secondary" onClick={() => locate(finding)}>
                Locate exact passage
              </button>
              <button
                type="button"
                className="button text-button"
                onClick={() => setFindings((current) => current.filter((f) => f.id !== finding.id))}
              >
                Remove discrepancy {index + 1}
              </button>
            </div>
            {finding.extractionEvidence && (
              <p role="status">
                Exact passage located at UTF-8 bytes {finding.extractionEvidence.startByte}–
                {finding.extractionEvidence.endByte}.
              </p>
            )}
          </fieldset>
        ))}
        <button
          type="button"
          className="button secondary"
          disabled={findings.length >= 100}
          onClick={() =>
            setFindings((current) => [
              ...current,
              {
                id: crypto.randomUUID(),
                dimension: 'body-and-unicode',
                severity: 'unknown',
                originalLocator: '',
                description: '',
                extractionEvidence: null,
                quoteInput: '',
              },
            ])
          }
        >
          Add discrepancy
        </button>
      </fieldset>
      <fieldset disabled={locked}>
        <legend>Reviewer attestations</legend>
        <label className="fidelity-checkbox">
          <input
            type="checkbox"
            disabled={!previewReady}
            checked={review.originalOpened}
            onChange={(e) => update('originalOpened', e.target.checked)}
          />
          I opened the original DOCX preview
        </label>
        <label className="fidelity-checkbox">
          <input
            type="checkbox"
            checked={externalOriginalOpened}
            onChange={(event) => setExternalOriginalOpened(event.target.checked)}
          />
          I opened the exact downloaded original in an approved document app
        </label>
        <label className="fidelity-checkbox">
          <input
            type="checkbox"
            checked={review.extractedTextRead}
            onChange={(e) => update('extractedTextRead', e.target.checked)}
          />
          I read the extracted text
        </label>
        <label className="fidelity-checkbox">
          <input
            type="checkbox"
            checked={review.warningsReviewed}
            onChange={(e) => update('warningsReviewed', e.target.checked)}
          />
          I reviewed the extraction notes
        </label>
        <label className="fidelity-checkbox">
          <input
            type="checkbox"
            checked={review.comparedExactOriginal}
            onChange={(e) => update('comparedExactOriginal', e.target.checked)}
          />
          I compared this exact original and extraction
        </label>
        <label className="fidelity-checkbox">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
          />
          I understand the browser preview limitations
        </label>
        <label>
          Additional review notes
          <textarea
            maxLength={12000}
            value={review.notes}
            onChange={(e) => update('notes', e.target.value)}
          />
        </label>
      </fieldset>
      {error && (
        <p className="fidelity-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {pending && !busy && (
        <p className="muted">
          The save outcome is uncertain. Retry the same review to recover its receipt without
          creating a duplicate.
        </p>
      )}
      <button type="submit" className="button primary" disabled={busy || blocked}>
        {busy ? 'Saving review…' : pending ? 'Retry saving review' : 'Save fidelity review'}
      </button>
    </form>
  );
}
