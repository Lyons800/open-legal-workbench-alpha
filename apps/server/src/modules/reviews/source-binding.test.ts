import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { ProposalSourceBindingResponse } from '@open-legal-workbench/contracts';
import { createSourceSpan } from '../evidence/index.js';
import { createReviewCase, addReviewFinding } from './domain.js';
import { createEditProposal } from './edit-proposals.js';
import {
  inspectProposalBinding,
  proposalBindingRequiresProjection,
  type ProposalBindingInput,
  type ProposalBindingProjectionResult,
} from './source-binding.js';

const sha256 = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
const hashText = (text: string) => sha256(Buffer.from(text));
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const timestamp = '2026-10-28T12:00:00.000Z';
function fixture(clause = 'Éire e\u0301 🧾: notice is 30 days.') {
  const label = 'Owned source-binding domain control';
  const fullText = `${label}\n${clause}\n${clause}`;
  const paragraphStartByte = Buffer.byteLength(`${label}\n${clause}\n`);
  const startByte = Buffer.byteLength(clause.slice(0, clause.indexOf('30')));
  // Opaque owned bytes: these pure tests validate coordination, not ZIP/XML parsing.
  const originalBytes = Buffer.from('Owned opaque DOCX input for source-binding coordination.');
  const documentVersion = {
    schemaVersion: 1 as const,
    id: randomUUID(),
    matterId: randomUUID(),
    contentSha256: sha256(originalBytes),
    mediaType: DOCX,
    byteLength: originalBytes.length,
    createdAt: timestamp,
  };
  const extractionVersion = {
    schemaVersion: 1 as const,
    id: randomUUID(),
    documentVersionId: documentVersion.id,
    documentContentSha256: documentVersion.contentSha256,
    normalizedText: fullText,
    textSha256: hashText(fullText),
    textEncoding: 'utf-8' as const,
    extractorId: 'open-legal-workbench-stdlib-text',
    extractorVersion: '1.0.0',
    configurationSha256: hashText(
      JSON.stringify({
        schemaVersion: 1,
        mediaType: DOCX,
        representation: 'accepted-main-body-text',
        lineEndings: 'lf',
      }),
    ),
    createdAt: timestamp,
  };
  const span = createSourceSpan(
    {
      id: randomUUID(),
      documentVersion,
      extractionVersion,
      startByte: paragraphStartByte + startByte,
      endByte: paragraphStartByte + startByte + 2,
      createdAt: timestamp,
    },
    sha256,
  );
  const actor = { id: randomUUID(), createdBy: randomUUID(), createdAt: timestamp };
  const review = createReviewCase(
    {
      ...actor,
      matterId: documentVersion.matterId,
      title: 'Owned binding review',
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
  const found = addReviewFinding(
    review,
    {
      ...actor,
      id: randomUUID(),
      expectedRevision: 0,
      title: 'Owned finding',
      details: 'Owned coordination case.',
      spanIds: [span.id],
    },
    [span],
  );
  const proposed = createEditProposal(
    found.review,
    found.finding,
    span,
    {
      ...actor,
      id: randomUUID(),
      versionId: randomUUID(),
      operationId: randomUUID(),
      expectedRevision: 1,
      findingId: found.finding.id,
      spanId: span.id,
      replacementText: '60',
      rationale: 'Owned literal replacement.',
    },
    sha256,
  );
  const input: ProposalBindingInput = {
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
    warnings: ['TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES'],
    originalBytes,
  };
  const projection: ProposalBindingProjectionResult = {
    schemaVersion: 1,
    profileId: 'stdlib-main-single-run-v1',
    profileSha256: 'c49e995a15f7ff4ac74a91c6cbfa9dfc4a86bfc58bbe0a3ab0bb2980b1e6a1ea',
    inputSha256: documentVersion.contentSha256,
    extraction: {
      normalizedText: fullText,
      extractorId: 'open-legal-workbench-stdlib-text',
      extractorVersion: '1.0.0',
      warnings: [...input.warnings],
    },
    selection: {
      status: 'resolved',
      paragraphText: clause,
      target: {
        partUri: '/word/document.xml',
        path: [
          { namespaceUri: W, localName: 'document', sameNameIndex: 1 },
          { namespaceUri: W, localName: 'body', sameNameIndex: 1 },
          { namespaceUri: W, localName: 'p', sameNameIndex: 3 },
        ],
        paragraphStartByte,
        paragraphEndByte: paragraphStartByte + Buffer.byteLength(clause),
        startByte,
        endByte: startByte + 2,
        paragraphTextSha256: hashText(clause),
        nodeSha256: hashText('Owned independently supplied node fingerprint'),
      },
    },
  };
  return structuredClone({ input, projection });
}
function target(projection: ProposalBindingProjectionResult) {
  assert.ok(projection.selection.status === 'resolved');
  return projection.selection.target;
}
function unsupported(value: ProposalSourceBindingResponse, reason: string) {
  assert.equal(value.inspection.status, 'unsupported');
  if (value.inspection.status === 'unsupported') assert.equal(value.inspection.reason, reason);
}

test('exact Unicode offsets distinguish repeated paragraphs without mutation or normalization', () => {
  const f = fixture();
  const original = structuredClone(f);
  assert.equal(proposalBindingRequiresProjection(f.input, sha256), true);
  const result = inspectProposalBinding(f.input, f.projection, sha256);
  assert.equal(result.inspection.status, 'resolved');
  if (result.inspection.status === 'resolved') {
    assert.equal(result.inspection.target.path[2]!.sameNameIndex, 3);
    assert.equal(
      result.inspection.target.paragraphStartByte + result.inspection.target.startByte,
      f.input.proposal.target.startByte,
    );
    assert.equal(result.inspection.sourceSpan.quote, '30');
    assert.ok(result.inspection.target.startByte > 'Éire e\u0301 🧾: notice is '.length);
    result.inspection.target.path[2]!.sameNameIndex = 99;
    result.inspection.sourceSpan.quote = 'Changed response copy';
  }
  assert.deepEqual(f, original);
});

test('wrong source identity, stored content hashes and projection identity refuse', () => {
  for (const change of [
    (f: ReturnType<typeof fixture>) => {
      f.input.originalBytes[0] = 0;
    },
    (f: ReturnType<typeof fixture>) => {
      f.input.extractionVersion.textSha256 = '0'.repeat(64);
    },
    (f: ReturnType<typeof fixture>) => {
      f.input.documentVersion.id = randomUUID();
    },
    (f: ReturnType<typeof fixture>) => {
      f.input.version.replacementSha256 = '0'.repeat(64);
    },
    (f: ReturnType<typeof fixture>) => {
      f.projection.inputSha256 = '0'.repeat(64);
    },
    (f: ReturnType<typeof fixture>) => {
      f.projection.profileSha256 = '0'.repeat(64) as typeof f.projection.profileSha256;
    },
  ]) {
    const f = structuredClone(fixture());
    change(f);
    assert.throws(() => inspectProposalBinding(f.input, f.projection, sha256));
  }
});

test('wrong structural root, namespace, paragraph hash and byte boundaries refuse', () => {
  for (const change of [
    (f: ReturnType<typeof fixture>) => {
      target(f.projection).path[0]!.sameNameIndex = 2;
    },
    (f: ReturnType<typeof fixture>) => {
      target(f.projection).path[1]!.sameNameIndex = 2;
    },
    (f: ReturnType<typeof fixture>) => {
      target(f.projection).path[2]!.namespaceUri = 'urn:wrong' as typeof W;
    },
    (f: ReturnType<typeof fixture>) => {
      target(f.projection).paragraphTextSha256 = '0'.repeat(64);
    },
    (f: ReturnType<typeof fixture>) => {
      target(f.projection).paragraphStartByte--;
    },
    (f: ReturnType<typeof fixture>) => {
      target(f.projection).endByte++;
    },
    (f: ReturnType<typeof fixture>) => {
      target(f.projection).startByte = 1;
    },
    (f: ReturnType<typeof fixture>) => {
      f.input.proposal.target.startByte = target(f.projection).paragraphStartByte + 1;
    },
  ]) {
    const f = structuredClone(fixture());
    change(f);
    assert.throws(() => inspectProposalBinding(f.input, f.projection, sha256));
  }
});

test('complete extraction reproduction and warnings must match the stored representation', () => {
  const textMismatch = fixture();
  textMismatch.projection.extraction.normalizedText += '\nChanged';
  unsupported(
    inspectProposalBinding(textMismatch.input, textMismatch.projection, sha256),
    'extraction_reproduction_mismatch',
  );
  const warningMismatch = fixture();
  warningMismatch.projection.extraction.warnings.push('HEADERS_AND_FOOTERS_OMITTED');
  unsupported(
    inspectProposalBinding(warningMismatch.input, warningMismatch.projection, sha256),
    'extraction_reproduction_mismatch',
  );
});

test('known unsupported media, extractor, configuration and replacements need no projection', () => {
  const plain = fixture();
  plain.input.documentVersion.mediaType = 'text/plain';
  assert.equal(proposalBindingRequiresProjection(plain.input, sha256), false);
  unsupported(inspectProposalBinding(plain.input, undefined, sha256), 'non_docx');
  for (const field of ['extractorId', 'extractorVersion'] as const) {
    const f = fixture();
    f.input.extractionVersion[field] = 'unsupported';
    assert.equal(proposalBindingRequiresProjection(f.input, sha256), false);
    unsupported(inspectProposalBinding(f.input, undefined, sha256), 'unsupported_extractor');
  }
  const configuration = fixture();
  configuration.input.extractionVersion.configurationSha256 = '0'.repeat(64);
  assert.equal(proposalBindingRequiresProjection(configuration.input, sha256), false);
  unsupported(
    inspectProposalBinding(configuration.input, undefined, sha256),
    'unsupported_extractor',
  );
  for (const replacement of ['', 'new\nparagraph', 'new\tcell', '🧾'.repeat(5000)]) {
    const f = fixture();
    f.input.version.replacementText = replacement;
    f.input.version.replacementSha256 = hashText(replacement);
    assert.equal(proposalBindingRequiresProjection(f.input, sha256), false);
    unsupported(inspectProposalBinding(f.input, undefined, sha256), 'unsupported_replacement');
  }
});

test('unsupported native scopes propagate and an ambiguous within-paragraph needle remains unsupported', () => {
  for (const reason of [
    'protected_document',
    'unsupported_target',
    'generated_boundary',
  ] as const) {
    const f = fixture();
    f.projection.selection = { status: 'unsupported', reason };
    unsupported(inspectProposalBinding(f.input, f.projection, sha256), reason);
  }
  const duplicate = fixture('Éire 🧾: 30 then 30 days.');
  unsupported(
    inspectProposalBinding(duplicate.input, duplicate.projection, sha256),
    'unsupported_target',
  );
  const missing = fixture();
  assert.throws(() => inspectProposalBinding(missing.input, undefined, sha256));
});
