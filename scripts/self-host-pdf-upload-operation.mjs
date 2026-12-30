// Runs only against the isolated synthetic subject, using the candidate image's restricted role.
export function packagedPdfUploadOperationProgram({ subject, proof }) {
  return `
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
const { default: pg } = await import('/opt/workbench/apps/server/node_modules/pg/lib/index.js');
const { resolveCompositionSecrets } = await import('/opt/workbench/apps/server/dist/infrastructure/configuration/secrets.js');
const { assertApplicationRoleReady } = await import('/opt/workbench/apps/server/dist/infrastructure/postgres/application-role.js');
const { DocumentUploadOperationRepository } = await import('/opt/workbench/apps/server/dist/infrastructure/postgres/document-upload-repository.js');
const environment = await resolveCompositionSecrets(process.env, 'api');
const pool = new pg.Pool({ connectionString: environment.LEGAL_DATABASE_URL, max: 2 });
try {
  await assertApplicationRoleReady(pool);
  const subject = ${JSON.stringify(subject)};
  const proof = ${JSON.stringify(proof ?? null)};
  const operations = new DocumentUploadOperationRepository(pool);
  const bytes = Buffer.from('Owned schema 26 Compose upload replay.');
  const operationId = proof?.operationId ?? randomUUID();
  const request = {
    operationId,
    originalBytes: bytes,
    arguments: {
      schemaVersion: 2,
      profile: 'mixed-docx-txt-pdf-v1',
      intakeProfile: 'docx-txt-intake-v1',
      filename: 'owned-schema26-compose-upload.txt',
      mediaType: 'text/plain',
      contentSha256: createHash('sha256').update(bytes).digest('hex'),
      byteLength: bytes.length,
      configurationSha256: null,
    },
  };
  if (proof) {
    assert.equal((await operations.reconcile(subject.actorId, subject.matterId, operationId))?.jobId, proof.jobId);
  }
  const receipt = await operations.submit(subject.actorId, subject.matterId, request);
  if (proof) {
    assert.deepEqual(receipt, { operationId: proof.operationId, jobId: proof.jobId, replay: true });
    console.log(JSON.stringify({ status: 'passed' }));
  } else {
    assert.equal(receipt.operationId, operationId);
    assert.equal(receipt.replay, false);
    console.log(JSON.stringify({ operationId, jobId: receipt.jobId }));
  }
} finally {
  await pool.end();
}
`;
}
