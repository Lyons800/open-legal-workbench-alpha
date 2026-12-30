import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { verifyBuiltArtifacts } from './runtime.mjs';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
async function fixture(t) {
  const repositoryRoot = await mkdtemp(join(tmpdir(), 'legal-engine-receipt-'));
  t.after(() => rm(repositoryRoot, { recursive: true, force: true }));
  const prefix = '.artifacts/docx-engine-source/npm/dist/';
  const patchBytes = Buffer.from('owned test patch');
  const lock = {
    source: { commit: 'pinned', archiveSha256: 'archive', patchSha256: sha256(patchBytes) },
    profile: 'release-aot',
    sdk: { version: 'sdk' },
    workload: { setVersion: 'workload' },
  };
  const artifacts = [];
  for (const name of [
    'core.js',
    'session.d.ts',
    '_framework/dotnet.native.wasm',
    '_framework/DocxodusWasm.wasm',
  ]) {
    const path = prefix + name;
    await mkdir(join(repositoryRoot, path, '..'), { recursive: true });
    await writeFile(join(repositoryRoot, path), name);
    artifacts.push({ path, sha256: sha256(name) });
  }
  const receipt = {
    schemaVersion: 1,
    sourceCommit: 'pinned',
    sourceArchiveSha256: 'archive',
    patchSha256: sha256(patchBytes),
    profile: 'release-aot',
    sdkVersion: 'sdk',
    workloadSet: 'workload',
    entryPoint: prefix + 'core.js',
    artifacts,
  };
  return { repositoryRoot, patchBytes, lock, receipt };
}

test('complete payload inventory is verified independently of receipt order', async (t) => {
  const input = await fixture(t);
  input.receipt.artifacts.reverse();
  assert.equal((await verifyBuiltArtifacts(input)).artifactCount, 4);
});

test('a stale WASM payload cannot hide behind an unchanged JS wrapper', async (t) => {
  const input = await fixture(t);
  const wasm = input.receipt.artifacts.find((entry) => entry.path.endsWith('dotnet.native.wasm'));
  await writeFile(join(input.repositoryRoot, wasm.path), 'stale compiled bytes');
  await assert.rejects(verifyBuiltArtifacts(input), /artifact_inventory_mismatch/);
});

test('added files and symbolic-link payloads are refused', async (t) => {
  const input = await fixture(t);
  const path = join(input.repositoryRoot, '.artifacts/docx-engine-source/npm/dist/extra.js');
  await writeFile(path, 'extra');
  await assert.rejects(verifyBuiltArtifacts(input), /artifact_inventory_mismatch/);
  await rm(path);
  await symlink('core.js', path);
  await assert.rejects(verifyBuiltArtifacts(input), /artifact_symlink_refused/);
});

test('mismatched source, patch, profile and SDK metadata refuse before import', async (t) => {
  const input = await fixture(t);
  for (const key of ['sourceCommit', 'patchSha256', 'profile', 'sdkVersion', 'workloadSet']) {
    await assert.rejects(
      verifyBuiltArtifacts({ ...input, receipt: { ...input.receipt, [key]: 'wrong' } }),
      /receipt_metadata_mismatch/,
    );
  }
  await assert.rejects(
    verifyBuiltArtifacts({ ...input, patchBytes: Buffer.from('changed') }),
    /patch_hash_mismatch/,
  );
});

test('path traversal and duplicate inventory entries refuse', async (t) => {
  const input = await fixture(t);
  input.receipt.artifacts.push({
    path: '.artifacts/docx-engine-source/npm/dist/../escape',
    sha256: 'a'.repeat(64),
  });
  await assert.rejects(verifyBuiltArtifacts(input), /receipt_artifact_invalid/);
  input.receipt.artifacts.pop();
  input.receipt.artifacts.push(input.receipt.artifacts[0]);
  await assert.rejects(verifyBuiltArtifacts(input), /artifact_inventory_mismatch/);
});
