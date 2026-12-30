import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createSourceSpan } from '../modules/evidence/index.js';
import {
  createReviewCase,
  addReviewFinding,
  createEditProposal,
  EditProposalError,
} from '../modules/reviews/index.js';
import type { ProposalBindingProjectionResult } from '../modules/reviews/index.js';
import { ApplicationError } from './workbench.js';
import { ProposalSourceBindings } from './proposal-bindings.js';
import type { ProposalBindingSnapshot } from './proposal-bindingports.js';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const now = '2026-10-28T12:00:00.000Z';
function fixture(docx = true): ProposalBindingSnapshot {
  const bytes = Buffer.from('Owned synthetic proposal bytes.');
  const documentVersion = {
    schemaVersion: 1 as const,
    id: randomUUID(),
    matterId: randomUUID(),
    contentSha256: sha256(bytes),
    mediaType: docx
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : 'text/plain',
    byteLength: bytes.length,
    createdAt: now,
  };
  const extractionVersion = {
    schemaVersion: 1 as const,
    id: randomUUID(),
    documentVersionId: documentVersion.id,
    documentContentSha256: documentVersion.contentSha256,
    normalizedText: bytes.toString(),
    textSha256: sha256(bytes),
    textEncoding: 'utf-8' as const,
    extractorId: 'open-legal-workbench-stdlib-text',
    extractorVersion: '1.0.0',
    configurationSha256: sha256(
      Buffer.from(
        JSON.stringify({
          schemaVersion: 1,
          mediaType: documentVersion.mediaType,
          representation: 'accepted-main-body-text',
          lineEndings: 'lf',
        }),
      ),
    ),
    createdAt: now,
  };
  const target = createSourceSpan(
    {
      id: randomUUID(),
      documentVersion,
      extractionVersion,
      startByte: 0,
      endByte: 5,
      createdAt: now,
    },
    sha256,
  );
  const author = { id: randomUUID(), createdBy: randomUUID(), createdAt: now };
  const review = createReviewCase(
    {
      ...author,
      matterId: documentVersion.matterId,
      title: 'Owned inspection fixture',
      inputDocuments: [
        {
          documentVersionId: documentVersion.id,
          documentContentSha256: documentVersion.contentSha256,
          extractionVersionId: extractionVersion.id,
          extractionTextSha256: extractionVersion.textSha256,
        },
      ],
    },
    sha256,
  );
  const finding = addReviewFinding(
    review,
    {
      ...author,
      id: randomUUID(),
      expectedRevision: 0,
      title: 'Owned finding',
      details: 'Owned explanation.',
      spanIds: [target.id],
    },
    [target],
  );
  const proposed = createEditProposal(
    finding.review,
    finding.finding,
    target,
    {
      ...author,
      id: randomUUID(),
      versionId: randomUUID(),
      operationId: randomUUID(),
      expectedRevision: 1,
      findingId: finding.finding.id,
      spanId: target.id,
      replacementText: 'Changed',
      rationale: 'Owned replacement.',
    },
    sha256,
  );
  return {
    workspace: {
      review: proposed.review,
      proposals: [proposed.proposal],
      versions: [proposed.version],
      decisions: [],
    },
    proposal: proposed.proposal,
    version: proposed.version,
    documentVersion,
    extractionVersion,
    warnings: [],
    originalBytes: bytes,
  };
}
const argumentsFor = (snapshot: ProposalBindingSnapshot) =>
  [
    snapshot.version.createdBy,
    snapshot.workspace.review.matterId,
    snapshot.workspace.review.id,
    snapshot.proposal.id,
    1,
  ] as const;
const errorCode = (code: string, status?: number) => (error: unknown) =>
  error instanceof ApplicationError &&
  error.code === code &&
  (status === undefined || error.status === status);

test('binding inspection does not invoke the parser for an unavailable source', async () => {
  let calls = 0;
  const operation = new ProposalSourceBindings({
    store: {
      bindingSource() {
        calls++;
        return Promise.resolve(null);
      },
    },
    inspect: () => Promise.reject(new Error('Unavailable input must not be parsed')),
    sha256,
  });
  await assert.rejects(operation.inspect(...argumentsFor(fixture())), errorCode('NOT_FOUND', 404));
  assert.equal(calls, 1);
});

test('binding inspection reauthorizes even early non-DOCX unsupported responses', async () => {
  const snapshot = fixture(false);
  let calls = 0;
  const operation = new ProposalSourceBindings({
    store: {
      bindingSource() {
        calls++;
        return Promise.resolve(calls === 1 ? snapshot : null);
      },
    },
    inspect: () => Promise.reject(new Error('Non-DOCX input must not be parsed')),
    sha256,
  });
  await assert.rejects(operation.inspect(...argumentsFor(snapshot)), errorCode('NOT_FOUND', 404));
  assert.equal(calls, 2);
});

test('authorized non-DOCX inspection completes without parsing or changing its version', async () => {
  const snapshot = fixture(false);
  let calls = 0;
  const operation = new ProposalSourceBindings({
    store: {
      bindingSource() {
        calls++;
        return Promise.resolve(snapshot);
      },
    },
    inspect: () => Promise.reject(new Error('Non-DOCX input must not be parsed')),
    sha256,
  });
  const result = await operation.inspect(...argumentsFor(snapshot));
  assert.equal(result.inspection.status, 'unsupported');
  if (result.inspection.status === 'unsupported')
    assert.equal(result.inspection.reason, 'non_docx');
  assert.equal(result.inspection.proposalVersionId, snapshot.version.id);
  assert.equal(result.inspection.reviewRevision, snapshot.workspace.review.revision);
  assert.equal(calls, 2);
});

test('parser failure is hidden behind freshly revoked complete-review authority', async () => {
  const snapshot = fixture();
  let parsed!: () => void;
  const started = new Promise<void>((resolve) => {
    parsed = resolve;
  });
  let rejectParser!: (reason: Error) => void;
  const pending = new Promise<ProposalBindingProjectionResult>((_resolve, reject) => {
    rejectParser = reject;
  });
  let current: ProposalBindingSnapshot | null = snapshot;
  const operation = new ProposalSourceBindings({
    store: {
      bindingSource() {
        return Promise.resolve(current);
      },
    },
    inspect: () => {
      parsed();
      return pending;
    },
    sha256,
  });
  const result = operation.inspect(...argumentsFor(snapshot));
  await started;
  current = null;
  rejectParser(new Error('Sensitive parser diagnostic must not escape'));
  await assert.rejects(result, errorCode('NOT_FOUND', 404));
});

test('changed review, proposal, source metadata or bytes refuse after parser completion', async () => {
  for (const mutate of [
    (value: ProposalBindingSnapshot) => {
      value.workspace.review.revision++;
    },
    (value: ProposalBindingSnapshot) => {
      value.version.replacementText = 'Different replacement';
    },
    (value: ProposalBindingSnapshot) => {
      value.proposal.target.startByte++;
    },
    (value: ProposalBindingSnapshot) => {
      value.originalBytes[0] = 1;
    },
    (value: ProposalBindingSnapshot) => {
      value.extractionVersion.textSha256 = '0'.repeat(64);
    },
  ]) {
    const snapshot = fixture();
    const changed = structuredClone(snapshot);
    mutate(changed);
    let calls = 0;
    const operation = new ProposalSourceBindings({
      store: {
        bindingSource() {
          return Promise.resolve(++calls === 1 ? snapshot : changed);
        },
      },
      inspect: () => Promise.reject(new Error('Parser failure still requires a state recheck')),
      sha256,
    });
    await assert.rejects(
      operation.inspect(...argumentsFor(snapshot)),
      (error: unknown) =>
        error instanceof EditProposalError && error.code === 'PROPOSAL_VERSION_CONFLICT',
    );
    assert.equal(calls, 2);
  }
});

test('authorized parser failure exposes a fixed unavailable status after recheck and protects input bytes', async () => {
  const snapshot = fixture();
  const original = new Uint8Array(snapshot.originalBytes);
  let calls = 0;
  const operation = new ProposalSourceBindings({
    store: {
      bindingSource() {
        calls++;
        return Promise.resolve(snapshot);
      },
    },
    inspect: (bytes) => {
      bytes[0] = 0;
      return Promise.reject(new Error('Sensitive parser payload'));
    },
    sha256,
  });
  await assert.rejects(
    operation.inspect(...argumentsFor(snapshot)),
    errorCode('SOURCE_BINDING_UNAVAILABLE', 503),
  );
  assert.equal(calls, 2);
  assert.deepEqual(new Uint8Array(snapshot.originalBytes), original);
});

test('malformed parser observations are unavailable only after authoritative recheck', async () => {
  const snapshot = fixture();
  let calls = 0;
  const operation = new ProposalSourceBindings({
    store: {
      bindingSource() {
        calls++;
        return Promise.resolve(snapshot);
      },
    },
    inspect: () => Promise.resolve({} as ProposalBindingProjectionResult),
    sha256,
  });
  await assert.rejects(
    operation.inspect(...argumentsFor(snapshot)),
    errorCode('SOURCE_BINDING_UNAVAILABLE', 503),
  );
  assert.equal(calls, 2);
});
