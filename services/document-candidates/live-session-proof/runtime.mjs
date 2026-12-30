// Original Apache-2.0 experiment loader. Never import an unverified/stale engine build.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const prefix = '.artifacts/docx-engine-source/npm/dist/';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function inventory(directory, relative = prefix) {
  assert.ok((await lstat(directory)).isDirectory(), 'artifact_directory_invalid');
  const files = [];
  for (const name of (await readdir(directory)).sort()) {
    const path = join(directory, name);
    const info = await lstat(path);
    assert.ok(!info.isSymbolicLink(), 'artifact_symlink_refused');
    if (info.isDirectory()) files.push(...(await inventory(path, `${relative}${name}/`)));
    else {
      assert.ok(info.isFile() && info.size <= 100 * 1024 * 1024, 'artifact_type_or_size_invalid');
      files.push({ path: `${relative}${name}`, sha256: sha256(await readFile(path)) });
    }
    assert.ok(files.length <= 10_000, 'artifact_inventory_limit');
  }
  return files;
}

/** Verify all runtime payloads, not merely the JS wrapper. The local receipt is build evidence,
 * not a signature or proof of reproducible compilation across machines. */
export async function verifyBuiltArtifacts({ repositoryRoot, lock, receipt, patchBytes }) {
  assert.equal(receipt.schemaVersion, 1, 'receipt_schema_mismatch');
  for (const [key, expected] of Object.entries({
    sourceCommit: lock.source.commit,
    sourceArchiveSha256: lock.source.archiveSha256,
    patchSha256: lock.source.patchSha256,
    profile: lock.profile,
    sdkVersion: lock.sdk.version,
    workloadSet: lock.workload.setVersion,
    entryPoint: `${prefix}core.js`,
  }))
    assert.equal(receipt[key], expected, 'receipt_metadata_mismatch');
  assert.equal(sha256(patchBytes), lock.source.patchSha256, 'patch_hash_mismatch');
  assert.ok(
    Array.isArray(receipt.artifacts) && receipt.artifacts.length > 0,
    'receipt_artifacts_missing',
  );
  const expected = [...receipt.artifacts].sort((a, b) => a.path.localeCompare(b.path, 'en'));
  for (const item of expected) {
    assert.ok(
      typeof item.path === 'string' &&
        item.path.startsWith(prefix) &&
        !item.path.split('/').some((part) => part === '..' || part === '.' || part === '') &&
        /^[a-f0-9]{64}$/.test(item.sha256),
      'receipt_artifact_invalid',
    );
  }
  const actual = (await inventory(join(repositoryRoot, prefix))).sort((a, b) =>
    a.path.localeCompare(b.path, 'en'),
  );
  assert.deepEqual(actual, expected, 'artifact_inventory_mismatch');
  for (const suffix of [
    'core.js',
    'session.d.ts',
    '_framework/dotnet.native.wasm',
    '_framework/DocxodusWasm.wasm',
  ]) {
    assert.ok(
      actual.some((entry) => entry.path.endsWith(`/${suffix}`)),
      'compiled_payload_missing',
    );
  }
  return Object.freeze({
    sourceCommit: receipt.sourceCommit,
    sourceArchiveSha256: receipt.sourceArchiveSha256,
    patchSha256: receipt.patchSha256,
    profile: receipt.profile,
    sdkVersion: receipt.sdkVersion,
    workloadSet: receipt.workloadSet,
    artifactCount: actual.length,
    artifactManifestSha256: sha256(JSON.stringify(actual)),
  });
}
