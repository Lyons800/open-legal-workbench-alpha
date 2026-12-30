import type { ReviewCriteriaVersion, ReviewTableCriterion } from '@open-legal-workbench/contracts';
export type CriteriaDraft = {
  title: string;
  instructions: string;
  provenance: string;
  questions: {
    id: string;
    question: string;
    answerType: 'text' | 'boolean' | 'date' | 'choice';
    choices: string;
  }[];
};
export const blankCriteria = (): CriteriaDraft => ({
  title: '',
  instructions: '',
  provenance: '',
  questions: [{ id: crypto.randomUUID(), question: '', answerType: 'text', choices: '' }],
});
export const criteriaDraft = (
  version: Pick<ReviewCriteriaVersion, 'title' | 'instructions' | 'provenance' | 'criteria'>,
): CriteriaDraft => ({
  title: version.title,
  instructions: version.instructions,
  provenance: version.provenance,
  questions: version.criteria.map((item) => ({
    id: item.id,
    question: item.question,
    answerType: item.answerType,
    choices: item.answerType === 'choice' ? item.choices.join('\n') : '',
  })),
});
export function authoredCriteria(draft: CriteriaDraft) {
  const criteria: ReviewTableCriterion[] = draft.questions.map((item) =>
    item.answerType === 'choice'
      ? {
          id: item.id,
          question: item.question.trim(),
          answerType: 'choice',
          choices: item.choices
            .split('\n')
            .map((value) => value.trim())
            .filter(Boolean),
        }
      : { id: item.id, question: item.question.trim(), answerType: item.answerType },
  );
  return {
    title: draft.title.trim(),
    instructions: draft.instructions,
    provenance: draft.provenance,
    criteria,
  };
}
