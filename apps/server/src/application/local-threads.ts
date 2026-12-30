import { QWEN_PREVIEW } from '@open-legal-workbench/contracts';
import type { LocalHistory, LocalInput, LocalQuestion, LocalTurn } from './local-question.js';
import { ApplicationError } from './workbench.js';

export interface LocalJournal {
  history(
    actor: string,
    matter: string,
    threadId?: string,
    expected?: string[],
  ): Promise<LocalHistory>;
  append(
    actor: string,
    matter: string,
    input: LocalInput,
    turn: LocalTurn,
    bindings: string[],
  ): Promise<LocalHistory>;
}
export function staleThread(): never {
  throw new ApplicationError(
    'SOURCE_CHANGED',
    409,
    'The conversation or its files changed. Refresh before continuing.',
  );
}
export class LocalThreads {
  constructor(
    private readonly journal: LocalJournal,
    private readonly questions: LocalQuestion,
  ) {}
  async read(
    actor: string,
    matter: string,
    reauthorize: () => Promise<boolean>,
    threadId?: string,
  ) {
    const history = await this.journal.history(actor, matter, threadId);
    if (!(await reauthorize())) staleThread();
    return history;
  }
  async ask(
    actor: string,
    matter: string,
    input: LocalInput,
    reauthorize: () => Promise<boolean>,
    signal: AbortSignal,
  ) {
    this.questions.assertProcessor(input);
    if ((input.parentId === null) !== (input.threadId === input.turnId)) staleThread();
    const history = await this.read(actor, matter, reauthorize, input.threadId);
    const turns = history.current?.turns ?? [];
    // A follow-up includes the previous question. Do not send local history to a new provider.
    if (turns.some((turn) => (turn.processor ?? QWEN_PREVIEW) !== input.processor)) staleThread();
    const index = turns.findIndex((t) => t.id === input.turnId);
    if (index >= 0) {
      const turn = turns[index]!;
      if (
        (turns[index - 1]?.id ?? null) !== input.parentId ||
        turn.question !== input.question.trim() ||
        JSON.stringify(turn.coverage.map((c) => c.documentVersionId)) !==
          JSON.stringify(input.documents)
      )
        staleThread();
      return history;
    }
    const previous = turns.at(-1);
    if ((previous?.id ?? null) !== input.parentId || turns.length >= 8) staleThread();
    const { answer, coverage, bindings } = await this.questions.prepare(
      actor,
      matter,
      input,
      reauthorize,
      signal,
      previous?.question,
      previous
        ? async (bindings) => {
            const fresh = await this.journal.history(actor, matter, input.threadId, bindings);
            if (fresh.current?.turns.at(-1)?.id !== previous.id || !(await reauthorize()))
              staleThread();
          }
        : undefined,
    );
    signal.throwIfAborted();
    const saved = await this.journal.append(
      actor,
      matter,
      input,
      {
        id: input.turnId,
        processor: input.processor,
        createdAt: new Date().toISOString(),
        question: input.question.trim(),
        claims: answer.claims,
        coverage,
        supplied: answer.supplied,
      },
      bindings,
    );
    if (!(await reauthorize())) staleThread();
    return saved;
  }
}
