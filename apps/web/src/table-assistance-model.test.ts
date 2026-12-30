import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import type {
  TableAssistancePreflight,
  TableAssistanceResult,
  TableAssistanceRunStatus,
  TableAssistanceSaveMutation,
  SourceSpan,
} from '@open-legal-workbench/contracts';
import type { AssistanceTarget, AssistanceCommand } from './tables/assistance-model.ts';
import { canonical } from './tables/model.ts';
import { characterOffsets } from './selection.ts';
import {
  assistanceDraftValue,
  assistanceStateName,
  assistanceValueLabel,
  assistanceValueText,
  validateAssistancePreflight,
  validateAssistanceResult,
  validateAssistanceRun,
  validateAssistanceSaveMutation,
  validateAssistanceSaves,
} from './tables/assistance-model.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = '2026-11-02T12:00:00.000Z';
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const text = 'Préface 🧭\nConsent is not required.\nSigned by the parties.';
const quote = 'Consent is not required.';
const sha = digest('synthetic original bytes');
const extractionSha = digest(text);
const binding = {
  documentVersionId: id(5),
  documentContentSha256: sha,
  extractionVersionId: id(6),
  extractionTextSha256: extractionSha,
};
function target(): AssistanceTarget {
  const criterion = { id: id(3), question: 'Is consent required?', answerType: 'boolean' as const };
  const cell = {
    rowDocumentVersionId: id(5),
    criterionId: id(3),
    revision: 0,
    answerVersion: 0,
    answer: { state: 'unanswered' as const },
    decision: null,
    locked: false,
    updatedBy: null,
    updatedAt: null,
  };
  return {
    matterId: id(1),
    tableId: id(4),
    rowDocumentVersionId: id(5),
    criterionId: id(3),
    criterion,
    cell,
    detail: {
      table: {
        schemaVersion: 1,
        id: id(4),
        matterId: id(1),
        title: 'Synthetic consent review',
        inputDocuments: [binding],
        criteriaSetId: id(2),
        criteriaVersion: 1,
        criteriaSha256: sha,
        inputSetSha256: sha,
        revision: 0,
        createdBy: id(8),
        createdAt: at,
      },
      criteriaVersion: {
        schemaVersion: 1,
        setId: id(2),
        matterId: id(1),
        version: 1,
        title: 'Consent questions',
        instructions: 'Use the exact source.',
        provenance: 'Owned synthetic fixture',
        criteria: [criterion],
        sourceDocuments: [],
        sha256: sha,
        createdBy: id(8),
        createdAt: at,
      },
      cells: [cell],
    },
    document: {
      id: id(5),
      matterId: id(1),
      filename: 'synthetic-consent.txt',
      mediaType: 'text/plain',
      byteLength: 24,
      createdAt: at,
      status: 'ready',
      warnings: [],
      documentVersion: {
        schemaVersion: 1,
        id: id(5),
        matterId: id(1),
        contentSha256: sha,
        mediaType: 'text/plain',
        byteLength: 24,
        createdAt: at,
      },
      extractionVersion: {
        schemaVersion: 1,
        id: id(6),
        documentVersionId: id(5),
        documentContentSha256: sha,
        normalizedText: text,
        textSha256: extractionSha,
        textEncoding: 'utf-8',
        extractorId: 'synthetic-fixture',
        extractorVersion: '1',
        configurationSha256: sha,
        createdAt: at,
      },
    },
  };
}
function span(): SourceSpan {
  const startByte = Buffer.byteLength(text.slice(0, text.indexOf(quote)));
  return {
    schemaVersion: 1,
    id: id(9),
    ...binding,
    offsetUnit: 'utf8-byte',
    startByte,
    endByte: startByte + Buffer.byteLength(quote),
    quote,
    quoteSha256: digest(quote),
    createdAt: at,
  };
}
function run(): TableAssistanceRunStatus {
  return {
    id: id(10),
    matterId: id(1),
    tableId: id(4),
    rowDocumentVersionId: id(5),
    criterionId: id(3),
    status: 'completed',
    phase: 'validated',
    attempt: 1,
    createdAt: at,
    updatedAt: at,
  };
}
function rehash(result: TableAssistanceResult): TableAssistanceResult {
  const { contentSha256: ignored, ...content } = result;
  void ignored;
  return { ...result, contentSha256: digest(canonical(content)) };
}
function result(): TableAssistanceResult {
  return rehash({
    schemaVersion: 1,
    id: id(11),
    runId: id(10),
    matterId: id(1),
    tableId: id(4),
    rowDocumentVersionId: id(5),
    criterionId: id(3),
    expectedCellRevision: 0,
    manifestSha256: sha,
    contextSha256: sha,
    invocationId: id(12),
    responseSha256: sha,
    providerResponseId: 'synthetic-receipt',
    providerRequestId: null,
    usage: null,
    processor: {
      profileId: 'synthetic',
      configurationSha256: sha,
      adapterVersion: 'table-cell-responses-v1',
      requestedModel: 'synthetic',
      returnedModel: 'synthetic',
    },
    explanation: 'The source expressly says consent is not required.',
    limitations: ['No other source was inspected.'],
    warnings: [],
    createdAt: at,
    contentSha256: sha,
    outcome: 'suggested',
    value: { type: 'boolean', boolean: false },
    spans: [span()],
  });
}
test('assistance result verifies exact result digest, cell coordinates and UTF-8 source quotations', async () => {
  const good = result();
  await validateAssistanceResult(good, run(), target());
  assert.equal(
    text.slice(
      characterOffsets(text, good.spans[0]!).start,
      characterOffsets(text, good.spans[0]!).end,
    ),
    quote,
  );
  for (const key of [
    'matterId',
    'tableId',
    'rowDocumentVersionId',
    'criterionId',
    'runId',
  ] as const)
    await assert.rejects(
      validateAssistanceResult(rehash({ ...good, [key]: id(99) }), run(), target()),
    );
  await assert.rejects(
    validateAssistanceResult({ ...good, explanation: 'Changed after signing.' }, run(), target()),
  );
  await assert.rejects(
    validateAssistanceResult(
      rehash({ ...good, spans: [{ ...span(), extractionVersionId: id(99) }] }),
      run(),
      target(),
    ),
  );
  await assert.rejects(
    validateAssistanceResult(
      rehash({ ...good, spans: [{ ...span(), quoteSha256: sha }] }),
      run(),
      target(),
    ),
  );
  await assert.rejects(
    validateAssistanceResult(
      rehash({ ...good, spans: [{ ...span(), startByte: span().startByte + 1 }] }),
      run(),
      target(),
    ),
  );
  await assert.rejects(
    validateAssistanceResult(
      rehash({ ...good, spans: [span(), { ...span(), id: id(99) }] }),
      run(),
      target(),
    ),
  );
  await assert.rejects(
    validateAssistanceResult(
      rehash({ ...good, outcome: 'suggested', value: { type: 'text', text: 'No' } }),
      run(),
      target(),
    ),
  );
});
test('historical results remain inspectable after a cell revision changes without retargeting', async () => {
  const current = target();
  current.cell.revision = 1;
  await validateAssistanceResult(result(), run(), current);
  assert.notEqual(result().expectedCellRevision, current.cell.revision);
});
test('preflight binds current cell revision and unique processor configuration identities', () => {
  const good: TableAssistancePreflight = {
    tableId: id(4),
    rowDocumentVersionId: id(5),
    criterionId: id(3),
    expectedCellRevision: 0,
    executionEnabled: true,
    profiles: [
      {
        id: 'synthetic',
        configurationSha256: sha,
        model: 'synthetic',
        processingMode: 'customer-controlled-cloud',
        declaredProcessingLocation: 'Loopback fixture',
        dataPolicyReference: 'Owned synthetic fixture',
        storeResponses: false,
        available: true,
        processingAllowed: true,
        processingReason: 'allowed',
      },
    ],
  };
  validateAssistancePreflight(good, target());
  assert.throws(() => validateAssistancePreflight({ ...good, expectedCellRevision: 1 }, target()));
  assert.throws(() =>
    validateAssistancePreflight(
      { ...good, profiles: [good.profiles[0]!, good.profiles[0]!] },
      target(),
    ),
  );
  assert.throws(() => validateAssistanceRun({ ...run(), rowDocumentVersionId: id(99) }, target()));
  assert.throws(() => validateAssistanceRun({ ...run(), phase: 'unknown' }, target()));
});
test('false is an answer and not-found remains an unassessed limitation with honest progress names', () => {
  assert.equal(assistanceValueText({ type: 'boolean', boolean: false }), 'false');
  assert.equal(assistanceValueLabel({ type: 'boolean', boolean: false }), 'No');
  assert.deepEqual(assistanceDraftValue('false', target().criterion), {
    type: 'boolean',
    boolean: false,
  });
  assert.throws(() => assistanceDraftValue('', target().criterion));
  assert.throws(() => assistanceDraftValue('invented', target().criterion));
  assert.throws(() =>
    assistanceDraftValue('Invented', {
      id: id(3),
      question: 'Consent?',
      answerType: 'choice',
      choices: ['Required', 'Not required'],
    }),
  );
  assert.equal(
    assistanceStateName({ ...run(), status: 'failed', phase: 'unknown' }),
    'Submission outcome unknown',
  );
  assert.equal(
    assistanceStateName({ ...run(), status: 'running', phase: 'response-recorded' }),
    'Response saved · validating evidence',
  );
  assert.equal(
    assistanceStateName({ ...run(), status: 'queued', phase: 'not-dispatched' }),
    'Queued',
  );
});
function saved(): {
  response: TableAssistanceSaveMutation;
  command: Extract<AssistanceCommand, { kind: 'save' }>;
} {
  const expected = result();
  const input = {
    operationId: id(13),
    resultId: expected.id,
    resultContentSha256: expected.contentSha256,
    expectedCellRevision: 0,
    value: { type: 'boolean' as const, boolean: false },
    rationale: 'I checked the complete exact source and the cited wording.',
  };
  const detail = structuredClone(target().detail);
  detail.table.revision = 1;
  detail.cells[0] = {
    ...detail.cells[0]!,
    revision: 1,
    answerVersion: 1,
    answer: {
      state: 'answered',
      value: input.value,
      spanIds: [span().id],
      rationale: input.rationale,
    },
    updatedBy: id(8),
    updatedAt: at,
  };
  return {
    command: {
      kind: 'save',
      identityKey: 'synthetic:principal',
      principalId: id(8),
      matterId: id(1),
      tableId: id(4),
      rowDocumentVersionId: id(5),
      criterionId: id(3),
      runId: id(10),
      input,
      result: expected,
      detail: target().detail,
      previousAnswerVersion: 0,
    },
    response: {
      table: detail,
      receipt: {
        kind: 'cell',
        operationId: input.operationId,
        resourceId: id(4),
        rowDocumentVersionId: id(5),
        criterionId: id(3),
        appliedRevision: 1,
      },
      replay: false,
      provenance: {
        schemaVersion: 1,
        id: id(14),
        runId: id(10),
        resultId: expected.id,
        resultContentSha256: expected.contentSha256,
        matterId: id(1),
        tableId: id(4),
        rowDocumentVersionId: id(5),
        criterionId: id(3),
        sourceCellRevision: 0,
        appliedCellRevision: 1,
        answerVersion: 1,
        operationId: input.operationId,
        savedBy: id(8),
        savedAt: at,
        value: input.value,
        rationale: input.rationale,
        spans: expected.spans,
      },
    },
  };
}
test('save acknowledgement binds exact operation, reviewer, result, edited answer and immutable citations', async () => {
  const { response, command } = saved();
  await validateAssistanceSaveMutation(response, command, target());
  for (const patch of [
    { resultId: id(99) },
    { savedBy: id(99) },
    { operationId: id(99) },
    { sourceCellRevision: 1 },
    { answerVersion: 2 },
    { rationale: 'A different request.' },
    { value: { type: 'boolean' as const, boolean: true } },
    { spans: [{ ...span(), id: id(99) }] },
  ])
    await assert.rejects(
      validateAssistanceSaveMutation(
        { ...response, provenance: { ...response.provenance, ...patch } },
        command,
        target(),
      ),
    );
  await assert.rejects(
    validateAssistanceSaveMutation(
      { ...response, receipt: { ...response.receipt, appliedRevision: 2 } },
      command,
      target(),
    ),
  );
  await assert.rejects(
    validateAssistanceSaveMutation(
      {
        ...response,
        table: { ...response.table, cells: [{ ...response.table.cells[0]!, locked: true }] },
      },
      command,
      target(),
    ),
  );
});
test('replay confirms the original saved effect without overwriting an intervening human answer', async () => {
  const { response, command } = saved();
  const current = structuredClone(response);
  current.replay = true;
  current.table.table.revision = 2;
  current.table.cells[0] = {
    ...current.table.cells[0]!,
    revision: 2,
    answerVersion: 2,
    answer: { state: 'not-found', rationale: 'Later human inspection.' },
  };
  await validateAssistanceSaveMutation(current, command, target());
  const currentTarget = { ...target(), detail: current.table, cell: current.table.cells[0] };
  await validateAssistanceSaves(
    {
      tableId: id(4),
      rowDocumentVersionId: id(5),
      criterionId: id(3),
      saves: [response.provenance],
    },
    currentTarget,
  );
  assert.equal(currentTarget.cell.answer.state, 'not-found');
});
test('saved provenance cannot impersonate a different current answer or a future cell revision', async () => {
  const { response } = saved();
  const current = { ...target(), detail: response.table, cell: response.table.cells[0]! };
  const history = {
    tableId: id(4),
    rowDocumentVersionId: id(5),
    criterionId: id(3),
    saves: [response.provenance],
  };
  await validateAssistanceSaves(history, current);
  await assert.rejects(
    validateAssistanceSaves(
      {
        ...history,
        saves: [{ ...response.provenance, value: { type: 'boolean', boolean: true } }],
      },
      current,
    ),
  );
  await assert.rejects(validateAssistanceSaves(history, target()));
  await assert.rejects(
    validateAssistanceSaves(
      { ...history, saves: [response.provenance, response.provenance] },
      current,
    ),
  );
});
