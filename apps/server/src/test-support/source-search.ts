/** Synthetic recovery proof; services and operators never import this module. */
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import type { SourceSearchHit, SourceSpan } from '@open-legal-workbench/contracts';
import type { SourceSearchStore } from '../application/source-searchports.js';
import type { WorkbenchStore } from '../application/ports.js';
import { createSourceSpan } from '../modules/evidence/index.js';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export interface SourceSearchProof {
  readonly actorId: string;
  readonly matterId: string;
  readonly hit: SourceSearchHit;
  readonly evidence: SourceSpan;
}
export async function exerciseSourceSearch(
  store: SourceSearchStore,
  workbench: WorkbenchStore,
  actorId: string,
  matterId: string,
): Promise<SourceSearchProof> {
  let work = 0;
  while (await store.rebuildNext()) {
    if (++work > 100) throw new Error('Owned recovery projection budget exceeded');
  }
  const result = await store.search(actorId, matterId, { query: 'notice' });
  assert.ok(result);
  assert.ok(result.items.length);
  assert.equal(result.coverage.pending, 0);
  assert.equal(result.coverage.failed, 0);
  const hit = result.items[0]!;
  const source = await workbench.getDocument(actorId, matterId, hit.documentVersionId);
  assert.ok(source);
  assert.equal(source.extractionVersion.id, hit.extractionVersionId);
  const evidence = await workbench.storeEvidence(
    actorId,
    matterId,
    hit.documentVersionId,
    createSourceSpan(
      {
        id: randomUUID(),
        documentVersion: source.documentVersion,
        extractionVersion: source.extractionVersion,
        startByte: hit.startByte,
        endByte: hit.endByte,
        createdAt: new Date().toISOString(),
      },
      sha256,
    ),
  );
  assert.equal(evidence.quote, hit.quote);
  assert.equal(evidence.quoteSha256, hit.quoteSha256);
  return { actorId, matterId, hit, evidence };
}
export async function verifySourceSearch(
  store: SourceSearchStore,
  workbench: WorkbenchStore,
  proof: SourceSearchProof,
) {
  const source = await workbench.getDocument(
    proof.actorId,
    proof.matterId,
    proof.hit.documentVersionId,
  );
  assert.ok(source);
  assert.equal(source.documentVersion.contentSha256, proof.hit.documentContentSha256);
  assert.equal(source.extractionVersion.id, proof.hit.extractionVersionId);
  assert.equal(source.extractionVersion.textSha256, proof.hit.extractionTextSha256);
  assert.equal(
    Buffer.from(source.extractionVersion.normalizedText)
      .subarray(proof.hit.startByte, proof.hit.endByte)
      .toString('utf8'),
    proof.hit.quote,
  );
  const evidence = await workbench.getEvidence(
    proof.actorId,
    proof.matterId,
    proof.hit.documentVersionId,
    proof.evidence.id,
  );
  assert.deepEqual(evidence, proof.evidence);
  const result = await store.search(proof.actorId, proof.matterId, { query: 'notice' });
  assert.ok(result);
  assert.equal(result.coverage.pending, 0);
  assert.deepEqual(
    result.items.find(
      (hit) =>
        hit.documentVersionId === proof.hit.documentVersionId &&
        hit.startByte === proof.hit.startByte,
    ),
    proof.hit,
  );
}
