import type * as ProductOwner0 from '../application/ingestion-worker.js';
import type * as ProductOwner1 from '../application/pdf-ingestion-policy.js';
import type * as ProductOwner2 from '../infrastructure/documents/pdf-extractor.js';
import type * as ProductOwner3 from '../infrastructure/documents/pdf-capability.js';
import type * as ProductOwner4 from '../infrastructure/documents/pdf-runtime.js';
import type * as ProductOwner5 from '../infrastructure/postgres/application-role.js';
import type * as ProductOwner6 from '../infrastructure/postgres/migrate.js';
import type * as ProductOwner7 from '../infrastructure/postgres/ingestion-repository.js';
import type * as ProductOwner8 from '../infrastructure/postgres/pdf-ingestion-repository.js';
import type * as ProductOwner9 from '../infrastructure/postgres/pdf-page-evidence-repository.js';
import type * as ProductOwner10 from '../infrastructure/postgres/repository.js';
import type * as ProductOwner11 from '../modules/evidence/index.js';
/** Proof harness only. Product business owners never fall back to the harness workspace. */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type pg from 'pg';

export interface PdfProofProductOrigin {
  readonly kind: 'compiled-source' | 'verified-package';
  readonly directory: string;
}
export interface PdfProofProductReceipt {
  readonly kind: PdfProofProductOrigin['kind'];
  readonly directory: string;
  readonly releaseManifestSha256?: string;
  readonly sourceCommit?: string;
  readonly schemaVersion?: number;
  readonly applicationPgPath: string;
  readonly applicationPgModules: readonly string[];
  readonly modules: readonly { readonly path: string; readonly sha256: string }[];
}
const projectRoot = resolve(import.meta.dirname, '../../../..');
const hash = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
const refused = () => new Error('PDF proof product origin refused.');
function inside(root: string, path: string) {
  const value = relative(root, path);
  return value !== '..' && !value.startsWith('../') && !isAbsolute(value);
}
/** No ambient workspace or ancestor node_modules resolution may support a packaged proof. */
export async function assertPackageDependencyIsolation(directory: string) {
  let parent = dirname(directory);
  for (;;) {
    try {
      await lstat(join(parent, 'node_modules'));
      throw refused();
    } catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT'))
        throw error;
    }
    const next = dirname(parent);
    if (next === parent) break;
    parent = next;
  }
}
interface ReleaseManifest {
  readonly source: { readonly commit: string; readonly workspaceDirty: boolean };
  readonly migrationManifest: readonly unknown[];
  readonly files: readonly {
    readonly path: string;
    readonly type: string;
    readonly bytes?: number;
    readonly sha256?: string;
    readonly mode?: number;
  }[];
}
export async function loadPdfProofProduct(origin: PdfProofProductOrigin) {
  if (
    !origin ||
    !['compiled-source', 'verified-package'].includes(origin.kind) ||
    !isAbsolute(origin.directory) ||
    resolve(origin.directory) !== origin.directory ||
    (await realpath(origin.directory)) !== origin.directory ||
    !(await lstat(origin.directory)).isDirectory()
  )
    throw refused();
  let manifest: ReleaseManifest | undefined, releaseManifestSha256: string | undefined;
  if (origin.kind === 'verified-package') {
    await assertPackageDependencyIsolation(origin.directory);
    const verifier = (await import(
      pathToFileURL(join(projectRoot, 'ops/self-host/verify-release.mjs')).href
    )) as {
      verifyPdfIngestionRelease: (input: { directory: string }) => Promise<ReleaseManifest>;
    };
    manifest = await verifier.verifyPdfIngestionRelease({ directory: origin.directory });
    if (!/^[a-f0-9]{40}$/u.test(manifest.source.commit) || manifest.source.workspaceDirty !== false)
      throw refused();
    if (manifest.files.some((row) => row.path.split('/').includes('test-support'))) throw refused();
    releaseManifestSha256 = hash(await readFile(join(origin.directory, 'release-manifest.json')));
  }
  const modules: { path: string; sha256: string }[] = [];
  async function load<T>(path: string): Promise<T> {
    const file = join(origin.directory, path),
      info = await lstat(file);
    if (!info.isFile() || info.isSymbolicLink() || (await realpath(file)) !== file) throw refused();
    const bytes = await readFile(file),
      sha256 = hash(bytes);
    if (manifest) {
      const entry = manifest.files.find((entry) => entry.path === path && entry.type === 'file');
      if (
        !entry ||
        entry.sha256 !== sha256 ||
        entry.bytes !== bytes.length ||
        entry.mode !== 0o444 ||
        (info.mode & 0o7777) !== 0o444
      )
        throw refused();
    }
    modules.push({ path, sha256 });
    return (await import(pathToFileURL(file).href)) as T;
  }
  // Every public business owner is loaded from the ONE explicitly chosen product directory.
  const [
    worker,
    policy,
    factory,
    capability,
    runtime,
    role,
    migration,
    legacy,
    ingestion,
    pdf,
    repository,
    evidence,
  ] = await Promise.all([
    load<typeof ProductOwner0>('apps/server/dist/application/ingestion-worker.js'),
    load<typeof ProductOwner1>('apps/server/dist/application/pdf-ingestion-policy.js'),
    load<typeof ProductOwner2>('apps/server/dist/infrastructure/documents/pdf-extractor.js'),
    load<typeof ProductOwner3>('apps/server/dist/infrastructure/documents/pdf-capability.js'),
    load<typeof ProductOwner4>('apps/server/dist/infrastructure/documents/pdf-runtime.js'),
    load<typeof ProductOwner5>('apps/server/dist/infrastructure/postgres/application-role.js'),
    load<typeof ProductOwner6>('apps/server/dist/infrastructure/postgres/migrate.js'),
    load<typeof ProductOwner7>('apps/server/dist/infrastructure/postgres/ingestion-repository.js'),
    load<typeof ProductOwner8>(
      'apps/server/dist/infrastructure/postgres/pdf-ingestion-repository.js',
    ),
    load<typeof ProductOwner9>(
      'apps/server/dist/infrastructure/postgres/pdf-page-evidence-repository.js',
    ),
    load<typeof ProductOwner10>('apps/server/dist/infrastructure/postgres/repository.js'),
    load<typeof ProductOwner11>('apps/server/dist/modules/evidence/index.js'),
  ]);
  const require = createRequire(join(origin.directory, 'apps/server/package.json'));
  const pgPath = await realpath(require.resolve('pg'));
  if (!inside(origin.directory, pgPath)) throw refused();
  const dependency = require('pg') as typeof pg;
  function verifyDependencyOrigins(): readonly string[] {
    const visited = new Set<string>();
    function visit(module: NodeModule) {
      if (visited.has(module.filename)) return;
      if (!inside(origin.directory, module.filename)) throw refused();
      visited.add(module.filename);
      for (const child of module.children) visit(child);
    }
    const pgModule = require.cache[pgPath];
    if (!pgModule) throw refused();
    visit(pgModule);
    return Object.freeze([...visited].map((path) => relative(origin.directory, path)).sort());
  }
  const applicationPgModules = verifyDependencyOrigins();
  const owners = {
    IngestionWorker: worker.IngestionWorker,
    createProfiledIngestionPolicy: policy.createProfiledIngestionPolicy,
    pdfFailureForCode: policy.pdfFailureForCode,
    createPdfDocumentExtractor: factory.createPdfDocumentExtractor,
    PdfExtractionError: factory.PdfExtractionError,
    inspectPdfRuntimeCapability: capability.inspectPdfRuntimeCapability,
    loadPdfRuntime: runtime.loadPdfRuntime,
    prepareApplicationRole: role.prepareApplicationRole,
    assertApplicationRoleReady: role.assertApplicationRoleReady,
    migrate: migration.migrate,
    IngestionRepository: legacy.IngestionRepository,
    PdfIngestionRepository: ingestion.PdfIngestionRepository,
    stagePdfIngestionInTransaction: ingestion.stagePdfIngestionInTransaction,
    PdfPageEvidenceRepository: pdf.PdfPageEvidenceRepository,
    WorkbenchRepository: repository.WorkbenchRepository,
    RepositoryConflict: repository.RepositoryConflict,
    transaction: repository.transaction,
    createSourceSpan: evidence.createSourceSpan,
    projectPdfSourceSpan: evidence.projectPdfSourceSpan,
    Pool: dependency.Pool,
  };
  if (
    Object.values(owners).some((value) => typeof value !== 'function') ||
    policy.PDF_INTAKE_PROFILE !== 'native-pdf-intake-v1'
  )
    throw refused();
  if (manifest && !releaseManifestSha256) throw refused();
  const receipt: PdfProofProductReceipt = Object.freeze({
    kind: origin.kind,
    directory: origin.directory,
    ...(manifest && releaseManifestSha256
      ? {
          releaseManifestSha256,
          sourceCommit: manifest.source.commit,
          schemaVersion: manifest.migrationManifest.length,
        }
      : {}),
    applicationPgPath: pgPath,
    applicationPgModules,
    modules: Object.freeze(
      modules.sort((a, b) => a.path.localeCompare(b.path, 'en')).map((row) => Object.freeze(row)),
    ),
  });
  return Object.freeze({
    ...owners,
    PDF_INTAKE_PROFILE: policy.PDF_INTAKE_PROFILE,
    receipt,
    verifyDependencyOrigins,
  });
}
