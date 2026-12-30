import type { MatterConversationPlan } from '@open-legal-workbench/contracts';
import { SourceBindings } from '../SourceEvidence.js';
import { conversationTranscript } from './model.js';

export const contextOutcome = (plan: MatterConversationPlan) =>
  ({
    ready: '',
    'no-matches':
      'No matching evidence is available. Try specific clause wording; this does not establish that a clause is absent.',
    'no-searchable-terms': 'Add a legal term or clause wording to find initial evidence.',
    'too-many-terms': 'Use up to 16 distinct search terms.',
    'unsupported-query': 'A query term is too long. Use shorter wording.',
    'incomplete-index':
      'Some source indexes are pending or failed. Check Files, then preview again.',
    'scope-capped': 'This matter exceeds the 500-source search limit. This context cannot be sent.',
    'context-limit':
      'This conversation exceeds a context limit. Start a new conversation; no history or passages have been trimmed.',
  })[plan.outcome];

export function ContextPreview({ plan }: { plan: MatterConversationPlan }) {
  const transcript = conversationTranscript(plan.history);
  return (
    <div className="conversation-context">
      <p className="assistant-muted">
        The next request includes this question, the earlier messages below and these exact source
        passages with their extraction warnings. Earlier answers are conversation context, not
        source evidence.
      </p>
      <section aria-label="Included messages">
        <h4>Earlier messages · {transcript.length}</h4>
        {transcript.length ? (
          transcript.map((turn) => (
            <details key={turn.turnNumber}>
              <summary>
                Turn {turn.turnNumber}: {turn.question}
              </summary>
              <dl>
                <dt>Question</dt>
                <dd>{turn.question}</dd>
                <dt>Outcome</dt>
                <dd>{turn.outcome}</dd>
                {turn.reason && (
                  <>
                    <dt>Reason</dt>
                    <dd>{turn.reason}</dd>
                  </>
                )}
                <dt>Answer</dt>
                <dd>{turn.answer ?? 'No answer'}</dd>
                <dt>Explanation</dt>
                <dd>{turn.explanation}</dd>
                <dt>Limitations</dt>
                <dd>{turn.limitations.join('\n') || 'None recorded'}</dd>
              </dl>
            </details>
          ))
        ) : (
          <p>No earlier messages are included.</p>
        )}
        {plan.history
          .filter((row) => row.contextDisposition !== 'included')
          .map((row) => (
            <p key={row.turn.id}>
              Turn {row.turn.number} was {row.run.status}. Its messages and new passages are
              excluded; its source restrictions still apply.
            </p>
          ))}
      </section>
      <section aria-label="Selected conversation passages">
        <h4>Exact passages · {plan.passages.length}</h4>
        {plan.passages.map((passage, index) => (
          <article
            className="retrieval-passage"
            key={`${passage.documentVersionId}:${passage.startByte}:${passage.endByte}`}
          >
            <strong>
              {index + 1}. {passage.filename}
            </strong>
            <pre>{passage.quote}</pre>
            <details>
              <summary>Exact passage version</summary>
              <dl>
                <dt>Document version</dt>
                <dd>{passage.documentVersionId}</dd>
                <dt>Extraction version</dt>
                <dd>{passage.extractionVersionId}</dd>
                <dt>UTF-8 bytes</dt>
                <dd>
                  {passage.startByte}–{passage.endByte} (end excluded)
                </dd>
                <dt>Quotation SHA-256</dt>
                <dd>{passage.quoteSha256}</dd>
              </dl>
            </details>
          </article>
        ))}
      </section>
      <details>
        <summary>Search coverage and context limits</summary>
        <p>
          Fresh search: {plan.retrieval.outcome}. {plan.retrieval.scope.length} source versions
          inspected. Search finds bounded literal passages, not every relevant clause.
        </p>
        <p>
          {plan.history.length + 1} / 8 attempts · {plan.contextSources.length} / 32 context sources
          · {plan.passageBytes} / 32,768 passage bytes · {plan.transcriptBytes} / 65,536 transcript
          bytes.
        </p>
        <p>
          All {plan.dependencies.length} source restrictions apply, including failed or cancelled
          attempts. Context is refused at a limit, never silently trimmed.
        </p>
        <SourceBindings sources={plan.dependencies} />
      </details>
    </div>
  );
}
