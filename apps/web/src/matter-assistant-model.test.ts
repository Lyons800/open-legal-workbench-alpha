import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  MatterAssistantResult,
  MatterAssistantRunStatus,
  MatterAssistantSourceResponse,
  MatterNoteDetail,
  MatterNoteVersion,
  ReviewTableInputList,
  SourceSpan,
} from '@open-legal-workbench/contracts';
import { canonical } from './tables/model.ts';
import {
  assistantSourceLabel,
  sameSources,
  textDigest,
  validateNote,
  validateNoteMutation,
  validatePreflight,
  validateRun,
  validateResult,
  validateSource,
  validateSpans,
} from './assistant/model.ts';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const matter = id(1),
  principal = id(2),
  owner = id(3),
  doc = id(4),
  extraction = id(5),
  stamp = '2026-11-03T10:00:00.000Z',
  text = 'BOM \uFEFF — café € 😀\nTermination requires notice.';
const hash = 'a'.repeat(64);
async function fixture() {
  const textHash = await textDigest(text);
  const binding = {
    documentVersionId: doc,
    documentContentSha256: hash,
    extractionVersionId: extraction,
    extractionTextSha256: textHash,
  };
  const source: MatterAssistantSourceResponse = {
    matterId: matter,
    ownerId: owner,
    sources: [binding],
    document: {
      schemaVersion: 1,
      id: doc,
      matterId: matter,
      contentSha256: hash,
      mediaType: 'text/plain',
      byteLength: 90,
      createdAt: stamp,
    },
    extraction: {
      schemaVersion: 1,
      id: extraction,
      documentVersionId: doc,
      documentContentSha256: hash,
      normalizedText: text,
      textSha256: textHash,
      textEncoding: 'utf-8',
      extractorId: 'test',
      extractorVersion: '1',
      configurationSha256: hash,
      createdAt: stamp,
    },
    warnings: [],
  };
  const quote = 'café € 😀',
    startByte = new TextEncoder().encode(text.slice(0, text.indexOf(quote))).length;
  const span: SourceSpan = {
    schemaVersion: 1,
    id: id(6),
    documentVersionId: doc,
    documentContentSha256: hash,
    extractionVersionId: extraction,
    extractionTextSha256: textHash,
    offsetUnit: 'utf8-byte',
    startByte,
    endByte: startByte + new TextEncoder().encode(quote).length,
    quote,
    quoteSha256: await textDigest(quote),
    createdAt: stamp,
  };
  const run: MatterAssistantRunStatus = {
    id: owner,
    matterId: matter,
    requestedBy: principal,
    profileId: 'test-assistant',
    configurationSha256: hash,
    question: 'What notice is required?',
    sources: [binding],
    manifestSha256: hash,
    status: 'completed',
    phase: 'validated',
    attempt: 1,
    createdAt: stamp,
    updatedAt: stamp,
  };
  return { source, binding, span, run };
}
async function note(version = 1): Promise<MatterNoteVersion> {
  const content = {
    schemaVersion: 1 as const,
    noteId: id(8),
    matterId: matter,
    version,
    title: 'Notice summary',
    body: 'Review the notice period.',
    sources: [],
    origin: null,
    createdBy: principal,
    createdAt: stamp,
  };
  return { ...content, contentSha256: await textDigest(canonical(content)) };
}
test('assistant source verification binds owner, full dependency union, extraction digest and exact Unicode byte span', async () => {
  const { source, binding, span } = await fixture();
  await validateSource(source, matter, owner, [binding], doc);
  await assert.rejects(validateSource(source, matter, owner, [binding], id(99)));
  await validateSpans([span], [binding], new Map([[doc, source]]));
  await assert.rejects(validateSource({ ...source, ownerId: id(99) }, matter, owner, [binding]));
  await assert.rejects(
    validateSource(
      { ...source, sources: [binding, { ...binding, documentVersionId: id(90) }] },
      matter,
      owner,
      [binding],
    ),
  );
  await assert.rejects(
    validateSource(
      {
        ...source,
        extraction: { ...source.extraction, normalizedText: text.replace('é', 'e\u0301') },
      },
      matter,
      owner,
      [binding],
    ),
  );
  await assert.rejects(
    validateSpans(
      [{ ...span, startByte: span.startByte + 1 }],
      [binding],
      new Map([[doc, source]]),
    ),
  );
  await assert.rejects(
    validateSpans(
      [{ ...span, quote: span.quote.replace('é', 'e') }],
      [binding],
      new Map([[doc, source]]),
    ),
  );
  await assert.rejects(validateSpans([span, span], [binding], new Map([[doc, source]])));
});
test('assistant run and preflight reject another matter, contradictory completion and substituted extraction', async () => {
  const { run, binding } = await fixture();
  validateRun(run, matter, owner);
  assert.throws(() => validateRun({ ...run, matterId: id(99) }, matter, owner));
  assert.throws(() => validateRun({ ...run, phase: 'unknown' }, matter, owner));
  assert.throws(() => validateRun({ ...run, id: id(99) }, matter, owner));
  const preflight = { matterId: matter, sources: [binding], executionEnabled: false, profiles: [] };
  validatePreflight(preflight, matter, [binding]);
  assert.throws(() =>
    validatePreflight(preflight, matter, [{ ...binding, extractionVersionId: id(99) }]),
  );
  assert.equal(
    sameSources([binding], [{ ...binding, extractionTextSha256: 'b'.repeat(64) }]),
    false,
  );
});
test('note history requires contiguous versions with immutable dependency and origin lineage, even with recomputed hashes', async () => {
  const first = await note(),
    second = await note(2);
  const detail: MatterNoteDetail = {
    id: first.noteId,
    matterId: matter,
    latestVersion: 2,
    versions: [second, first],
  };
  await validateNote(detail, matter, first.noteId);
  await assert.rejects(validateNote({ ...detail, versions: [first, first] }, matter, first.noteId));
  await assert.rejects(validateNote({ ...detail, latestVersion: 3 }, matter, first.noteId));
  const { binding } = await fixture();
  const { contentSha256: originalHash, ...content } = second;
  const changed = { ...content, sources: [binding] };
  const forged = { ...changed, contentSha256: await textDigest(canonical(changed)) };
  assert.notEqual(forged.contentSha256, originalHash);
  await assert.rejects(
    validateNote({ ...detail, versions: [first, forged] }, matter, first.noteId),
  );
  await assert.rejects(
    validateNote(
      { ...detail, versions: [{ ...first, body: 'tampered' }, second] },
      matter,
      first.noteId,
    ),
  );
});
test('note acknowledgement requires exact operation, saved revision/content and actor while accepting current later authorized history on replay', async () => {
  const first = await note(),
    second = await note(2),
    third = await note(3);
  const command = {
    kind: 'revise-note' as const,
    identityKey: 'firm:principal',
    principalId: principal,
    matterId: matter,
    noteId: first.noteId,
    base: first,
    input: { operationId: id(9), expectedVersion: 1, title: second.title, body: second.body },
  };
  const response = {
    note: {
      id: first.noteId,
      matterId: matter,
      latestVersion: 3,
      versions: [first, second, third],
    },
    receipt: {
      operationId: id(9),
      noteId: first.noteId,
      appliedVersion: 2,
      contentSha256: second.contentSha256,
    },
    replay: true,
  };
  await validateNoteMutation(response, command);
  await assert.rejects(validateNoteMutation({ ...response, replay: false }, command));
  await assert.rejects(
    validateNoteMutation(
      { ...response, receipt: { ...response.receipt, operationId: id(99) } },
      command,
    ),
  );
  await assert.rejects(
    validateNoteMutation(response, {
      ...command,
      input: { ...command.input, body: 'different request' },
    }),
  );
  await assert.rejects(validateNoteMutation(response, { ...command, principalId: id(99) }));
});

test('assistant result retains the immutable requested processor identity even when a substituted result has a valid digest', async () => {
  const { run, span, source } = await fixture();
  const content = {
    schemaVersion: 1 as const,
    id: id(11),
    runId: run.id,
    matterId: matter,
    question: run.question,
    sources: run.sources,
    manifestSha256: run.manifestSha256,
    contextSha256: hash,
    invocationId: id(12),
    responseSha256: hash,
    providerResponseId: 'owned-response',
    providerRequestId: null,
    usage: null,
    processor: {
      profileId: run.profileId,
      configurationSha256: run.configurationSha256,
      requestedModel: 'owned-model',
      returnedModel: 'owned-model',
      adapterVersion: 'test/1',
    },
    explanation: 'The cited source contains the passage.',
    limitations: [],
    warnings: [],
    createdAt: stamp,
    outcome: 'answered' as const,
    answer: 'Notice is required.',
    spans: [span],
  };
  const result: MatterAssistantResult = {
    ...content,
    contentSha256: await textDigest(canonical(content)),
  };
  const sources = new Map([[doc, source]]);
  await validateResult(result, run, sources);
  for (const processor of [
    { ...content.processor, profileId: 'other-assistant' },
    { ...content.processor, configurationSha256: 'b'.repeat(64) },
  ]) {
    const substituted = { ...content, processor };
    await assert.rejects(
      validateResult(
        { ...substituted, contentSha256: await textDigest(canonical(substituted)) },
        run,
        sources,
      ),
    );
  }
});

test('source labels distinguish duplicate filenames and accept display names only for the complete exact authorized source tuple', async () => {
  const { binding } = await fixture();
  const second = { ...binding, documentVersionId: id(99), extractionVersionId: id(98) };
  const summary = (id: string) => ({
    id,
    matterId: matter,
    filename: 'Agreement.docx',
    mediaType: 'text/plain' as const,
    byteLength: 90,
    createdAt: stamp,
    status: 'ready' as const,
    warnings: [],
  });
  const inputs: ReviewTableInputList = {
    matterId: matter,
    items: [
      { input: binding, document: summary(doc) },
      { input: second, document: summary(second.documentVersionId) },
    ],
    scope: 'current-principal-authorized',
    limit: 100,
    hasMore: false,
    observedAt: stamp,
  };
  const label = assistantSourceLabel(binding, inputs),
    other = assistantSourceLabel(second, inputs);
  assert.equal(label.name, 'Agreement.docx');
  assert.equal(other.name, 'Agreement.docx');
  assert.notEqual(label.versions, other.versions);
  assert.equal(label.documentVersionId, binding.documentVersionId);
  assert.equal(label.extractionVersionId, binding.extractionVersionId);
  for (const different of [
    { ...binding, documentVersionId: id(90) },
    { ...binding, documentContentSha256: 'b'.repeat(64) },
    { ...binding, extractionVersionId: id(91) },
    { ...binding, extractionTextSha256: 'b'.repeat(64) },
  ]) {
    const fallback = assistantSourceLabel(different, inputs);
    assert.match(fallback.name, /^Document /);
    assert.equal(fallback.documentVersionId, different.documentVersionId);
    assert.equal(fallback.extractionVersionId, different.extractionVersionId);
    assert.deepEqual(fallback, assistantSourceLabel(different, null));
  }
  assert.match(
    assistantSourceLabel(binding, {
      ...inputs,
      items: [{ input: binding, document: { ...summary(doc), matterId: id(90) } }],
    }).name,
    /^Document /,
  );
});

test('human evidence-note history rejects changed selection, schema downgrade and inherited restriction loss', async () => {
  const { binding, span } = await fixture();
  const firstContent = {
    ...(await note()),
    schemaVersion: 2 as const,
    sources: [binding],
    evidence: [span],
    origin: null,
  };
  const hashContent = async <T extends { contentSha256: string }>(value: T): Promise<T> => {
    const { contentSha256, ...content } = value;
    assert.equal(typeof contentSha256, 'string');
    return { ...value, contentSha256: await textDigest(canonical(content)) };
  };
  const first = await hashContent(firstContent);
  const second = await hashContent({ ...first, version: 2, body: 'Changed human prose.' });
  const detail = {
    id: first.noteId,
    matterId: matter,
    latestVersion: 2,
    versions: [first, second],
  };
  await validateNote(detail, matter, first.noteId);
  const changedQuote = {
    ...span,
    quote: 'Changed literal quotation.',
    quoteSha256: await textDigest('Changed literal quotation.'),
  };
  await assert.rejects(
    validateNote(
      { ...detail, versions: [first, await hashContent({ ...second, evidence: [changedQuote] })] },
      matter,
      first.noteId,
    ),
  );
  const moved = { ...span, id: id(97) };
  await assert.rejects(
    validateNote(
      { ...detail, versions: [first, await hashContent({ ...second, evidence: [moved] })] },
      matter,
      first.noteId,
    ),
  );
  await assert.rejects(
    validateNote(
      { ...detail, versions: [first, await hashContent({ ...second, sources: [] })] },
      matter,
      first.noteId,
    ),
  );
  const old = await note(2);
  await assert.rejects(validateNote({ ...detail, versions: [first, old] }, matter, first.noteId));
});

test('evidence selection verification rejects different record identities and invalid UTF-8 byte lengths', async () => {
  const { binding, span } = await fixture();
  const { validateEvidenceSelection } = await import('./assistant/model.ts');
  const proof = { matterId: matter, sources: [binding], evidence: [span] };
  await validateEvidenceSelection(proof, matter, [span.id]);
  await assert.rejects(validateEvidenceSelection(proof, matter, [id(99)]));
  await assert.rejects(
    validateEvidenceSelection({ ...proof, matterId: id(99) }, matter, [span.id]),
  );
  await assert.rejects(
    validateEvidenceSelection(
      { ...proof, evidence: [{ ...span, endByte: span.endByte + 1 }] },
      matter,
      [span.id],
    ),
  );
  await assert.rejects(
    validateEvidenceSelection(
      { ...proof, evidence: [{ ...span, quote: span.quote.replace('é', 'e\u0301') }] },
      matter,
      [span.id],
    ),
  );
});

test('human evidence selection refuses a coherent oversized quotation without truncation', async () => {
  const { binding, span } = await fixture();
  const { validateEvidenceSelection } = await import('./assistant/model.ts');
  const quote = 'é'.repeat(32_769);
  const oversized = {
    ...span,
    startByte: 0,
    endByte: new TextEncoder().encode(quote).length,
    quote,
    quoteSha256: await textDigest(quote),
  };
  await assert.rejects(
    validateEvidenceSelection(
      { matterId: matter, sources: [binding], evidence: [oversized] },
      matter,
      [span.id],
    ),
  );
});
