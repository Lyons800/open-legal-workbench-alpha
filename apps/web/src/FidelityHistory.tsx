import type { FidelityReview } from '@open-legal-workbench/contracts';
import { checkLabels, dimensionLabels, statusLabels } from './fidelity-labels.js';

const time = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
export function FidelityHistory({ records }: { records: FidelityReview[] }) {
  return (
    <section className="fidelity-history" aria-label="Saved fidelity reviews">
      <h3>Saved fidelity reviews</h3>
      <p className="muted">
        Immutable observations attributed to the signed-in reviewer. Disagreement and earlier
        records remain visible. Legal acceptance is not assessed.
      </p>
      {records.length === 0 && <p>No fidelity reviews saved for this source.</p>}
      {records.map((record) => (
        <details key={record.id}>
          <summary>
            {statusLabels[record.status]} · {time.format(new Date(record.createdAt))}
          </summary>
          <dl>
            <div>
              <dt>Reviewer ID</dt>
              <dd className="hash">{record.createdBy}</dd>
            </div>
            <div>
              <dt>Record ID</dt>
              <dd className="hash">{record.id}</dd>
            </div>
            <div>
              <dt>Comparison scope</dt>
              <dd>{record.scope.contentScope}</dd>
            </div>
            <div>
              <dt>Intended revision state</dt>
              <dd>{record.scope.revisionState}</dd>
            </div>
            <div>
              <dt>Scope revision notes</dt>
              <dd>{record.scope.revisionNotes || 'None recorded'}</dd>
            </div>
            <div>
              <dt>Completion / coverage</dt>
              <dd>
                {record.review.completion} / {record.review.coverage}
              </dd>
            </div>
            <div>
              <dt>Application</dt>
              <dd>
                {record.review.application.name} {record.review.application.version}
              </dd>
            </div>
            <div>
              <dt>Displayed revision view</dt>
              <dd>
                {record.review.revisionView} ·{' '}
                {record.review.revisionNotes || 'No display notes recorded'}
              </dd>
            </div>
            <div>
              <dt>Preview policy</dt>
              <dd>
                {record.display.previewPolicyVersion} · limitations{' '}
                {record.display.limitationsAcknowledged ? 'acknowledged' : 'not acknowledged'}
              </dd>
            </div>
            <div>
              <dt>Attestations</dt>
              <dd>
                Original opened: {String(record.review.originalOpened)}; extracted text read:{' '}
                {String(record.review.extractedTextRead)}; warnings reviewed:{' '}
                {String(record.review.warningsReviewed)}; exact pair compared:{' '}
                {String(record.review.comparedExactOriginal)}
              </dd>
            </div>
          </dl>
          <ul className="fidelity-check-history">
            {record.review.checks.map((check) => (
              <li key={check.dimension}>
                <strong>{dimensionLabels[check.dimension]}</strong>: {checkLabels[check.status]}
                <p>{check.reason || 'No reason recorded'}</p>
              </li>
            ))}
          </ul>
          {record.review.findings.map((finding, index) => (
            <section key={finding.id} className="fidelity-saved-finding">
              <h4>
                Discrepancy {index + 1} · {dimensionLabels[finding.dimension]}
              </h4>
              <p>
                {finding.severity} · {finding.originalLocator}
              </p>
              <p>{finding.description}</p>
              {finding.extractionEvidence && (
                <>
                  <blockquote>{finding.extractionEvidence.quote}</blockquote>
                  <p>
                    UTF-8 bytes {finding.extractionEvidence.startByte}–
                    {finding.extractionEvidence.endByte}
                  </p>
                </>
              )}
            </section>
          ))}
          <p>{record.review.notes || 'No additional review notes'}</p>
          <details>
            <summary>Exact version binding</summary>
            <dl>
              {Object.entries(record.binding).map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd className="hash">{value}</dd>
                </div>
              ))}
              <div>
                <dt>Submission SHA-256</dt>
                <dd className="hash">{record.submissionSha256}</dd>
              </div>
            </dl>
          </details>
        </details>
      ))}
    </section>
  );
}
