import { createHash } from 'node:crypto';
import {
  QWEN_PREVIEW,
  OPENAI_PREVIEW,
  type WorkspaceContract,
} from '@open-legal-workbench/contracts';
import type { MixedDocumentReadPort } from './mixed-document-readports.js';
import { ApplicationError } from './workbench.js';
import {
  planSourceSearchPassages,
  SourceSearchProjectionError,
} from '../modules/source-search/domain.js';

type Question = WorkspaceContract<'local-question-input-v2'>;
type Answer = WorkspaceContract<'local-answer-v2'>;
export type LocalHistory = WorkspaceContract<'local-history-v2'>;
export type LocalTurn = NonNullable<LocalHistory['current']>['turns'][number];
export type LocalInput = WorkspaceContract<'local-turn-input-v2'>;
type Citation = Answer['claims'][number]['citation'];
type Summary = WorkspaceContract<'document-summary-v2'>;
type Source = Extract<Summary, { kind: 'committed' }>;
export type LocalInference = (
  question: string,
  passages: string[],
  signal: AbortSignal,
) => Promise<unknown>;
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
function changed(): never {
  throw new ApplicationError(
    'SOURCE_CHANGED',
    409,
    'The file list changed or a file is unreadable. Refresh and try again.',
  );
}
const words = (text: string) =>
  (
    text
      .normalize('NFC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).map((word) => (word.length > 4 && !word.endsWith('ss') ? word.replace(/s$/u, '') : word));
const ignored = new Set(
  'a an and are as at be by can do does for from has have how i in into is it me of on or our please tell that the their there these this to us was we what when where which who will with would did any apply each them those about under could should provide give file document contract agreement say state specified per'.split(
    ' ',
  ),
);

// A model ranks evidence. It cannot supply any of the published words or coordinates.
export function resolveClaims(raw: unknown, passages: Citation[]): Answer['claims'] {
  const invalid = () =>
    new ApplicationError(
      'INVALID_ANSWER',
      502,
      'The assistant could not verify its citations. Try a more specific question.',
    );
  if (!Array.isArray(raw) || raw.length > 6) throw invalid();
  const seen = new Set<number>();
  const claims: Answer['claims'] = [];
  for (const item of raw as unknown[]) {
    if (
      !item ||
      typeof item !== 'object' ||
      Array.isArray(item) ||
      !('source' in item) ||
      typeof item.source !== 'number' ||
      !Number.isSafeInteger(item.source) ||
      Object.keys(item).some((k) => k !== 'source' && k !== 'text')
    )
      throw invalid();
    const citation = passages[item.source - 1];
    if (
      !citation ||
      !citation.quote ||
      citation.quote.length > 600 ||
      ('text' in item && item.text !== citation.quote)
    )
      throw invalid();
    if (!seen.has(item.source)) claims.push({ text: citation.quote, citation });
    seen.add(item.source);
  }
  return claims;
}

const groups = [
  'notice period termination terminate days day month week written writing',
  'amendment amended amend modification change replace replaced supersede superseded variation',
  'obligation required require shall must duty responsible',
  'fee cost budget spending limit cap payment pay payable price',
  'deadline date due january february march april may june july august september october november december',
].map((group) => new Set(words(group)));
function scoring(question: string, previous?: string) {
  const tokens = (value: string) => words(value).filter((w) => !ignored.has(w));
  const terms = new Set(tokens(question));
  // Only short, referential follow-ups inherit the previous topic. A fresh unrelated
  // question must be able to abstain even if the earlier turn had good matches.
  if (
    previous &&
    (terms.size === 0 ||
      /\b(it|that|this|those|them|instead|also|then|above|earlier|same)\b/iu.test(question) ||
      /^(and|what about|how about)\b/iu.test(question))
  )
    for (const word of tokens(previous)) terms.add(word);
  const expanded = new Set<string>();
  for (const group of groups)
    if ([...terms].some((w) => group.has(w)))
      for (const word of group) if (!terms.has(word)) expanded.add(word);
  return (quote: string) => {
    const found = new Set(words(quote));
    let score = 0;
    for (const word of found)
      if (terms.has(word)) score += 5;
      else if (expanded.has(word)) score++;
    if (terms.has('date') && /\b(?:19|20)\d{2}\b/u.test(quote)) score += 2;
    if (
      score &&
      /\b(?:except|unless|however|supersed\w*|replac\w*|amend\w*|notwithstanding)\b/iu.test(quote)
    )
      score += 3;
    return score;
  };
}

// Keep a matching subject and the first body line together so the local model can
// distinguish a reported event from a contractual requirement. Never clip a line.
function withEmailBody(page: string, start: number, subject: string) {
  if (
    !/^subject:/iu.test(subject) ||
    subject.length >= 600 ||
    (start !== 0 && page[start - 1] !== '\n')
  )
    return subject;
  const rest = page.slice(start + subject.length, start + 601);
  const body = /^\r?\n(?:\r?\n)?[^\r\n]+/u.exec(rest);
  if (!body || subject.length + body[0].length > 600) return subject;
  return subject + body[0].trimEnd();
}

export function readableSources(rows: Summary[]) {
  return rows.filter(
    (s): s is Source =>
      s.kind === 'committed' &&
      s.representation.state !== 'unavailable' &&
      s.representation.textState === 'text-present',
  );
}
export function sourceBindings(rows: Summary[]) {
  return readableSources(rows).map((s) => sha(JSON.stringify(s)));
}

export class LocalQuestion {
  constructor(
    private readonly reader: Pick<MixedDocumentReadPort, 'detail'> & {
      questionScope: MixedDocumentReadPort['list'];
    },
    private readonly infer: LocalInference,
    readonly processor: LocalInput['processor'] = QWEN_PREVIEW,
  ) {}
  assertProcessor(input: Question | LocalInput) {
    if (
      input.processor !== this.processor ||
      (this.processor === OPENAI_PREVIEW &&
        (!('sendToOpenAI' in input) || input.sendToOpenAI !== true))
    )
      throw new ApplicationError(
        'PROCESSOR_CHANGED',
        409,
        'The assistant provider changed. Reload before sending another question.',
      );
  }
  async ask(
    actor: string,
    matter: string,
    input: Question,
    reauthorize: () => Promise<boolean>,
    signal: AbortSignal,
  ): Promise<Answer> {
    return (await this.prepare(actor, matter, input, reauthorize, signal)).answer;
  }
  async prepare(
    actor: string,
    matter: string,
    input: Question | LocalInput,
    reauthorize: () => Promise<boolean>,
    signal: AbortSignal,
    previous?: string,
    beforeSend?: (bindings: string[]) => Promise<void>,
  ) {
    this.assertProcessor(input);
    const question = input.question.trim();
    if (!question || !question.isWellFormed() || question.includes('\0'))
      throw new ApplicationError('INVALID_INPUT', 400, 'Enter a question.');
    const scope = async () => {
      signal.throwIfAborted();
      if (!(await reauthorize())) changed();
      const page = await this.reader.questionScope(actor, matter);
      if (page.matterId !== matter || page.nextCursor !== null) changed();
      const sources = readableSources(page.documents);
      if (
        sources.length !== input.documents.length ||
        sources.some((s, i) => s.original.documentVersion.id !== input.documents[i])
      )
        changed();
      return sources;
    };
    const sources = await scope();
    const check = async () => {
      if (JSON.stringify(await scope()) !== JSON.stringify(sources)) changed();
    };
    const scoreQuote = scoring(question, previous);
    const matching = new Set<string>();
    const ranked: { citation: Citation; score: number; ordinal: number }[] = [];
    for (const row of sources) {
      signal.throwIfAborted();
      const original = row.original.documentVersion,
        summary = row.representation;
      const { document } = await this.reader.detail(actor, matter, {
        kind: 'committed',
        id: original.id,
      });
      if (
        document.kind !== 'committed' ||
        summary.state === 'unavailable' ||
        document.representation.state === 'unavailable'
      )
        changed();
      const rep = document.representation,
        extraction = rep.extractionVersion,
        bytes = Buffer.from(extraction.normalizedText);
      if (
        original.matterId !== matter ||
        document.original.documentVersion.id !== original.id ||
        document.original.documentVersion.contentSha256 !== original.contentSha256 ||
        extraction.documentVersionId !== original.id ||
        extraction.documentContentSha256 !== original.contentSha256 ||
        extraction.id !== summary.extractionVersionId ||
        extraction.textSha256 !== summary.extractionTextSha256 ||
        sha(extraction.normalizedText) !== extraction.textSha256 ||
        summary.state !== rep.state
      )
        changed();
      const map = rep.state === 'pdf-page-text' ? rep.pageMap : null;
      if (
        map &&
        (summary.state !== 'pdf-page-text' ||
          map.sha256 !== summary.pageMapSha256 ||
          map.extractionVersionId !== extraction.id)
      )
        changed();
      const candidates: typeof ranked = [];
      for (const page of map?.pages ?? [
        { page: 0, startByte: 0, endByte: bytes.length, textSha256: extraction.textSha256 },
      ]) {
        const text = bytes.subarray(page.startByte, page.endByte).toString('utf8');
        if (sha(text) !== page.textSha256) changed();
        try {
          planSourceSearchPassages(text);
        } catch (error) {
          if (error instanceof SourceSearchProjectionError)
            throw new ApplicationError(
              'UNSUPPORTED_TEXT',
              422,
              'A source contains text that cannot be split safely. No question was sent.',
            );
          throw error;
        }
        // Match on the entire validated page. Search overlap boundaries can bisect exceptions.
        let offset = 0,
          consumed = 0;
        // Split at sentence boundaries without normalizing or crossing physical pages.
        for (const match of text.matchAll(/\S[^\n]*?(?:[.!?](?=\s|$)|(?=\n|$))/gu)) {
          const sentence = match[0].trim();
          offset += Buffer.byteLength(text.slice(consumed, match.index));
          consumed = match.index;
          const startByte = page.startByte + offset;
          const score = scoreQuote(sentence);
          if (!score) continue;
          const quote =
            this.processor === QWEN_PREVIEW ? withEmailBody(text, match.index, sentence) : sentence;
          matching.add(original.id);
          if (
            quote.length > 600 ||
            (candidates.length >= 32 && score <= candidates[31]!.score) ||
            candidates.some(
              (item) => item.citation.startByte === startByte || item.citation.quote === quote,
            )
          )
            continue;
          candidates.push({
            ordinal: candidates.length,
            score,
            citation: {
              documentVersionId: original.id,
              documentContentSha256: original.contentSha256,
              filename: row.filename,
              extractionVersionId: extraction.id,
              extractionTextSha256: extraction.textSha256,
              startByte,
              endByte: startByte + Buffer.byteLength(quote),
              quote,
              quoteSha256: sha(quote),
              location: map
                ? { kind: 'pdf-page', page: page.page, pageMapSha256: map.sha256 }
                : { kind: 'canonical-text' },
            },
          });
          candidates.sort((a, b) => b.score - a.score);
          if (candidates.length > 32) candidates.pop();
        }
      }
      ranked.push(...candidates.slice(0, 32).map((item, ordinal) => ({ ...item, ordinal })));
    }
    ranked.sort((a, b) => a.ordinal - b.ordinal || b.score - a.score);
    const passages: Citation[] = [];
    let budget = 12000;
    for (const { citation } of ranked) {
      const cost = Buffer.byteLength(citation.quote);
      if (passages.length === 32) break;
      if (
        cost > budget ||
        passages.some(
          (p) =>
            p.documentVersionId === citation.documentVersionId &&
            p.startByte === citation.startByte,
        )
      )
        continue;
      budget -= cost;
      passages.push(citation);
    }
    const coverage: LocalTurn['coverage'] = sources.map((s) => {
      const documentVersionId = s.original.documentVersion.id;
      const included = passages.filter((c) => c.documentVersionId === documentVersionId);
      return {
        documentVersionId,
        status: included.length
          ? 'included'
          : matching.has(documentVersionId)
            ? 'limit'
            : 'no-match',
        passages: included.length,
        sample: included[0] ?? null,
      };
    });
    await check();
    let raw: unknown = [];
    if (passages.length) {
      await beforeSend?.(sourceBindings(sources));
      signal.throwIfAborted();
      try {
        raw = await this.infer(
          previous ? JSON.stringify({ previousQuestion: previous, question }) : question,
          passages.map((p) =>
            JSON.stringify({
              file: p.filename.slice(0, 100),
              page: p.location.kind === 'pdf-page' ? p.location.page : null,
              quote: p.quote,
            }),
          ),
          signal,
        );
      } catch {
        throw new ApplicationError(
          'LOCAL_UNAVAILABLE',
          503,
          this.processor === OPENAI_PREVIEW
            ? 'No answer was verified. OpenAI may have processed and billed this request. Check usage before resending.'
            : 'No answer was verified. Check the local worker and Ollama connection.',
        );
      }
    }
    await check();
    const claims = resolveClaims(raw, passages);
    const answer: Answer = {
      schemaVersion: 2,
      profile: 'mixed-docx-txt-pdf-v1',
      matterId: matter,
      considered: sources.length,
      supplied: passages.length,
      claims,
    };
    return { answer, coverage, bindings: sourceBindings(sources) };
  }
}
