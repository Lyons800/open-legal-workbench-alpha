import type { CriteriaDraft } from './criteria-draft.js';
export function CriteriaFields({
  draft,
  setDraft,
  locked,
}: {
  draft: CriteriaDraft;
  setDraft: (draft: CriteriaDraft) => void;
  locked: boolean;
}) {
  const update = (index: number, change: Partial<CriteriaDraft['questions'][number]>) =>
    setDraft({
      ...draft,
      questions: draft.questions.map((question, i) =>
        i === index ? { ...question, ...change } : question,
      ),
    });
  return (
    <fieldset disabled={locked}>
      <label>
        Criteria title
        <input
          required
          maxLength={200}
          value={draft.title}
          onChange={(event) => setDraft({ ...draft, title: event.target.value })}
        />
      </label>
      <label>
        Instructions
        <textarea
          maxLength={4000}
          rows={3}
          value={draft.instructions}
          onChange={(event) => setDraft({ ...draft, instructions: event.target.value })}
        />
      </label>
      <label>
        Provenance
        <textarea
          required
          maxLength={2000}
          rows={2}
          placeholder="Describe who authored these questions and where they came from."
          value={draft.provenance}
          onChange={(event) => setDraft({ ...draft, provenance: event.target.value })}
        />
      </label>
      <div className="criteria-questions">
        <h4>Review questions</h4>
        {draft.questions.map((question, index) => (
          <fieldset key={question.id} className="criterion-editor">
            <legend>Question {index + 1}</legend>
            <label>
              Question text
              <textarea
                required
                rows={2}
                maxLength={2000}
                value={question.question}
                onChange={(event) => update(index, { question: event.target.value })}
              />
            </label>
            <div className="criterion-type">
              <label>
                Answer type
                <select
                  value={question.answerType}
                  onChange={(event) =>
                    update(index, {
                      answerType: event.target.value as typeof question.answerType,
                    })
                  }
                >
                  <option value="text">Text</option>
                  <option value="boolean">Yes or no</option>
                  <option value="date">Date</option>
                  <option value="choice">Declared choice</option>
                </select>
              </label>
              <button
                type="button"
                className="button text-button"
                disabled={draft.questions.length === 1}
                onClick={() =>
                  setDraft({ ...draft, questions: draft.questions.filter((_, i) => i !== index) })
                }
              >
                Remove question {index + 1}
              </button>
            </div>
            {question.answerType === 'choice' && (
              <div className="criterion-choices">
                <label>
                  Choices, one per line
                  <textarea
                    required
                    rows={3}
                    aria-describedby={`criterion-choices-${question.id}`}
                    value={question.choices}
                    onChange={(event) => update(index, { choices: event.target.value })}
                  />
                </label>
                <small id={`criterion-choices-${question.id}`}>
                  Use 2–20 distinct choices, up to 120 characters each.
                </small>
              </div>
            )}
          </fieldset>
        ))}
        <button
          type="button"
          className="button secondary"
          disabled={draft.questions.length >= 10}
          onClick={() =>
            setDraft({
              ...draft,
              questions: [
                ...draft.questions,
                { id: crypto.randomUUID(), question: '', answerType: 'text', choices: '' },
              ],
            })
          }
        >
          Add question
        </button>
      </div>
    </fieldset>
  );
}
