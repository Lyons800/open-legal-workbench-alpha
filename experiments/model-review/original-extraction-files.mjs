import { execFile } from 'node:child_process';
import { readFile, lstat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  DOCX_MEDIA_TYPE,
  MAX_DOCUMENT_BYTES,
  extractDocument,
} from '../../apps/server/dist/infrastructure/documents/extractor.js';
import { ROOT, canonical, sha } from './harness.mjs';
import { privateBytes, privateParent } from './private-files.mjs';
import { sealOriginalExtraction, verifyOriginalExtraction } from './original-extractions.mjs';
import { sealDocxCase, validateDocxCase, validateDocxManifest } from './docx-cases.mjs';

const invalid = () => {
  throw new Error('PRIVATE_ORIGINAL_EXTRACTION_INVALID');
};

/** Actual fixed Python executable/runtime and the parser/adapter code used by this process. */
export async function extractionImplementation() {
  const { stdout } = await promisify(execFile)(
    '/usr/bin/python3',
    [
      '-I',
      '-B',
      '-c',
      'import json,sys,pyexpat; print(json.dumps({"pythonVersion":sys.version.split()[0],"expatVersion":pyexpat.EXPAT_VERSION}))',
    ],
    {
      cwd: '/',
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
      timeout: 5000,
      maxBuffer: 4096,
    },
  );
  const runtime = JSON.parse(stdout);
  const paths = [
    'services/documents/extract.py',
    'apps/server/src/infrastructure/documents/extractor.ts',
    'apps/server/dist/infrastructure/documents/extractor.js',
    'experiments/model-review/original-extractions.mjs',
    'experiments/model-review/original-extraction-files.mjs',
  ];
  const files = [];
  for (const path of paths.sort())
    files.push({ path, sha256: sha(await readFile(resolve(ROOT, path))) });
  const value = {
    nodeVersion: process.version,
    pythonVersion: runtime.pythonVersion,
    expatVersion: runtime.expatVersion,
    platform: process.platform,
    files,
  };
  return { ...value, sha256: sha(canonical(value)) };
}

async function originalDirectory(directory) {
  if (typeof directory !== 'string') invalid();
  await privateParent(join(resolve(directory), 'original.docx'));
}

async function storeOriginal(directory, bytes) {
  const path = join(resolve(directory), `${sha(bytes)}.docx`);
  try {
    await writeFile(path, bytes, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const stat = await lstat(path);
    if (
      (stat.mode & 0o077) !== 0 ||
      (typeof process.getuid === 'function' && stat.uid !== process.getuid()) ||
      !(await privateBytes(path, MAX_DOCUMENT_BYTES)).equals(bytes)
    )
      invalid();
  }
}

/** Validate all originals/extractions before retaining new content-addressed binary files. */
export async function ingestDocxCase(manifest, inputIdentity, originalsDirectory) {
  validateDocxManifest(manifest);
  await originalDirectory(originalsDirectory);
  const implementation = await extractionImplementation();
  const originals = [],
    extractions = [],
    verifications = [];
  for (const source of manifest.sources) {
    const bytes = await privateBytes(source.path, MAX_DOCUMENT_BYTES);
    if (sha(bytes) !== source.sha256 || bytes.length !== source.byteLength) invalid();
    const extraction = await extractDocument(bytes, DOCX_MEDIA_TYPE);
    const artifact = sealOriginalExtraction(
      { sha256: sha(bytes), byteLength: bytes.length, mediaType: DOCX_MEDIA_TYPE },
      extraction,
      implementation,
    );
    // A second real parser process must reproduce both exact text and warnings.
    const fresh = await extractDocument(bytes, DOCX_MEDIA_TYPE);
    verifications.push(verifyOriginalExtraction(artifact, bytes, fresh, implementation));
    extractions.push(artifact);
    originals.push(bytes);
  }
  if ((await extractionImplementation()).sha256 !== implementation.sha256) invalid();
  const artifact = sealDocxCase(manifest, inputIdentity, extractions, verifications);
  for (const bytes of originals) await storeOriginal(originalsDirectory, bytes);
  return artifact;
}

/** Re-read actual retained originals and rerun the exact declared extractor before preparation. */
export async function verifyDocxCase(artifact, originalsDirectory) {
  validateDocxCase(artifact);
  await originalDirectory(originalsDirectory);
  const implementation = await extractionImplementation();
  const verifications = [];
  for (const extraction of artifact.originalExtractions) {
    const bytes = await privateBytes(
      join(resolve(originalsDirectory), `${extraction.original.sha256}.docx`),
      MAX_DOCUMENT_BYTES,
    );
    if (
      sha(bytes) !== extraction.original.sha256 ||
      bytes.length !== extraction.original.byteLength ||
      implementation.sha256 !== extraction.implementation.sha256
    )
      invalid();
    const fresh = await extractDocument(bytes, DOCX_MEDIA_TYPE);
    verifications.push(verifyOriginalExtraction(extraction, bytes, fresh, implementation));
  }
  if ((await extractionImplementation()).sha256 !== implementation.sha256) invalid();
  const value = {
    schemaVersion: 1,
    kind: 'private-docx-case-verification',
    privateCaseSha256: artifact.sha256,
    implementationSha256: implementation.sha256,
    verificationReceipts: verifications,
    mechanicalVerification: 'reproduced',
    humanFidelity: 'not-assessed',
  };
  return { ...value, sha256: sha(canonical(value)) };
}
