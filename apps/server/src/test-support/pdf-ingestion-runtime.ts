/** Explicit owned proof only. Never imported by a service, worker or operator command. */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { TextDecoder } from 'node:util';
import pg from 'pg';
import type { PdfExtractionResult } from '../infrastructure/documents/pdf-extractor.js';
import type {
  IntakeFailureIntent,
  ProfiledIngestionResult,
} from '../application/pdf-ingestion-policy.js';
import type { IngestionWorkerStore } from '../application/workerports.js';
import type { StagePdfIngestionInput } from '../infrastructure/postgres/pdf-ingestion-repository.js';
import {
  loadPdfProofProduct,
  type PdfProofProductOrigin,
  type PdfProofProductReceipt,
} from './pdf-proof-product.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from './postgres.js';

const hash = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
interface GoldenCase {
  readonly id: string;
  readonly corpus: 'original' | 'shared';
  readonly inputSha256: string;
  readonly expected:
    | { readonly error: string }
    | {
        readonly textSha256: string;
        readonly textBytes: number;
        readonly pages: PdfExtractionResult['pages'];
        readonly warnings: readonly string[];
        readonly resolvedPageSpans: readonly unknown[];
      };
}
export interface PdfIngestionRuntimeProofOptions {
  readonly product: PdfProofProductOrigin;
  readonly connectionString: string;
  readonly runtimeDirectory: string;
  readonly configurationSha256: string;
  readonly corpusDirectory: string;
  readonly goldenPath: string;
}
export interface PdfIngestionRuntimeProofReport {
  readonly schemaVersion: 1;
  readonly scope: string;
  readonly configurationSha256: string;
  productOrigin?: PdfProofProductReceipt;
  capabilityAvailable: boolean;
  goldenSha256?: string;
  cases: Record<string, unknown>[];
  checks: string[];
  failures: { stage: string; code: string }[];
  cleanup: { databaseDropped: boolean };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
async function gate<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Owned proof gate deadline')), 10000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function fingerprint(value: PdfExtractionResult) {
  const text = Buffer.from(value.normalizedText, 'utf8');
  const resolvedPageSpans = value.pages.map((page) => {
    let end = Math.min(page.startByte + 48, page.endByte);
    while (end > page.startByte) {
      try {
        new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
          text.subarray(page.startByte, end),
        );
        break;
      } catch {
        end--;
      }
    }
    return {
      page: page.page,
      startByte: page.startByte,
      endByte: end,
      textSha256: hash(text.subarray(page.startByte, end)),
    };
  });
  return {
    textSha256: value.textSha256,
    textBytes: text.length,
    pages: value.pages,
    warnings: value.warnings,
    resolvedPageSpans,
  };
}
interface QueueState {
  snapshot: {
    status: string;
    attempt: number;
    fence: number;
    commit?: { argumentsSha256: string };
  };
  error_code: string | null;
  pdf_error_code: string | null;
}
function safeFailureCode(error: unknown) {
  const d =
    error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined;
  const code: unknown = d && Object.hasOwn(d, 'value') ? d.value : undefined;
  return typeof code === 'string' && /^(?:ERR_ASSERTION|[0-9A-Z]{5})$/u.test(code)
    ? code
    : 'OWNED_PROOF_FAILED';
}
/** Actual fixed factory -> existing single worker loop -> real-role schema25 store.
 * Two oversize corpus inputs are rejected before queue creation. Injected cleanup policy controls
 * are labeled explicitly and do not claim an actual physical cleanup failure. */
export async function runPdfIngestionRuntimeProof(
  options: PdfIngestionRuntimeProofOptions,
): Promise<PdfIngestionRuntimeProofReport> {
  const report: PdfIngestionRuntimeProofReport = {
    schemaVersion: 1,
    scope:
      options.product.kind === 'verified-package'
        ? 'Explicit packaged-product/native proof; not default composition, HTTP admission, fidelity or legal acceptance'
        : 'Own-source native parser/queue/store proof; not packaged runtime, HTTP admission, fidelity or legal acceptance',
    configurationSha256: options.configurationSha256,
    capabilityAvailable: false,
    cases: [],
    checks: [],
    failures: [],
    cleanup: { databaseDropped: false },
  };
  const admin = new pg.Pool({ connectionString: options.connectionString });
  const databaseName = 'legal_pdf_runtime_' + randomUUID().replaceAll('-', '');
  let owner: pg.Pool | undefined,
    app: pg.Pool | undefined,
    created = false,
    isolated = false,
    stage = 'isolated-admin-guard';
  try {
    await assertIsolatedTestAdmin(admin);
    isolated = true;
    stage = 'explicit-product-owner-loading';
    const product = await loadPdfProofProduct(options.product);
    report.productOrigin = product.receipt;
    const {
      IngestionWorker,
      createProfiledIngestionPolicy,
      pdfFailureForCode,
      PDF_INTAKE_PROFILE,
      createPdfDocumentExtractor,
      PdfExtractionError,
      inspectPdfRuntimeCapability,
      loadPdfRuntime,
      prepareApplicationRole,
      assertApplicationRoleReady,
      migrate,
      IngestionRepository,
      PdfIngestionRepository,
      stagePdfIngestionInTransaction,
      PdfPageEvidenceRepository,
      WorkbenchRepository,
      RepositoryConflict,
      transaction,
      createSourceSpan,
      projectPdfSourceSpan,
      Pool,
    } = product;
    stage = 'fresh-own-source-runtime-probe';
    const capability = await inspectPdfRuntimeCapability(
      options.runtimeDirectory,
      options.configurationSha256,
      'linux-bubblewrap-v1',
    );
    assert.equal(capability.available, true);
    report.capabilityAvailable = true;
    const runtime = await loadPdfRuntime(
      options.runtimeDirectory,
      options.configurationSha256,
      'linux-bubblewrap-v1',
    );
    const actualExtract = createPdfDocumentExtractor(runtime);
    stage = 'frozen-golden';
    const goldenBytes = await readFile(options.goldenPath);
    report.goldenSha256 = hash(goldenBytes);
    // Committed frozen fixture data, independently bounded/hashed by the corpus materializer.
    const golden = JSON.parse(goldenBytes.toString('utf8')) as { cases: GoldenCase[] };
    assert.equal(golden.cases.length, 28);
    assert.equal(new Set(golden.cases.map((item) => item.corpus + '--' + item.id)).size, 28);
    for (const item of golden.cases) {
      assert.ok(
        ['original', 'shared'].includes(item.corpus) && /^[a-z0-9_-]{1,80}$/u.test(item.id),
      );
      assert.match(item.inputSha256, /^[a-f0-9]{64}$/u);
    }
    stage = 'fresh-real-role-database';
    await admin.query('CREATE DATABASE ' + databaseName);
    created = true;
    const address = new URL(options.connectionString);
    address.pathname = '/' + databaseName;
    owner = new Pool({ connectionString: address.toString() });
    await migrate(owner);
    await prepareApplicationRole(owner);
    const appAddress = new URL(address);
    appAddress.username = 'legal_workbench_app';
    app = new Pool({ connectionString: appAddress.toString(), max: 1 });
    await assertApplicationRoleReady(app);
    const sql = owner,
      application = app;
    const actor = {
      id: randomUUID(),
      firmId: randomUUID(),
      displayName: 'Owned actual PDF tester',
    };
    const administration = new WorkbenchRepository(sql);
    await administration.bootstrapDevelopmentIdentity(actor);
    const matter = await administration.createMatter(actor.id, {
      id: randomUUID(),
      reference: randomUUID(),
      title: 'Owned native parser/store proof',
      jurisdiction: 'ireland',
    });
    const workbench = new WorkbenchRepository(application),
      evidence = new PdfPageEvidenceRepository(application);
    const legacy = new IngestionRepository(application);
    const current = async (id: string) => {
      const row = (
        await sql.query<QueueState>(
          'SELECT r.snapshot,j.error_code,j.pdf_error_code FROM workbench.ingestion_jobs j JOIN workbench.execution_runs r ON r.id=j.id WHERE j.id=$1',
          [id],
        )
      ).rows[0];
      assert.ok(row);
      return row;
    };
    const counts = async () => {
      const row = (
        await sql.query<Record<string, number>>(`SELECT
    (SELECT count(*)::int FROM workbench.ingestion_jobs) AS jobs,
    (SELECT count(*)::int FROM workbench.execution_runs) AS runs,
    (SELECT count(*)::int FROM workbench.document_versions) AS documents,
    (SELECT count(*)::int FROM workbench.extraction_versions) AS extractions,
    (SELECT count(*)::int FROM workbench.pdf_page_maps) AS maps,
    (SELECT count(*)::int FROM workbench.pdf_parser_configurations) AS configurations,
    (SELECT count(*)::int FROM workbench.document_access) AS grants,
    (SELECT count(*)::int FROM workbench.evidence_spans) AS spans,
    (SELECT count(*)::int FROM workbench.outbox) AS events`)
      ).rows[0];
      assert.ok(row);
      return row;
    };
    const noNewArtifacts = (before: Record<string, number>, after: Record<string, number>) => {
      for (const key of ['documents', 'extractions', 'maps', 'grants', 'spans'])
        assert.equal(after[key], before[key]);
    };
    const input = (bytes: Uint8Array, filename: string): StagePdfIngestionInput => ({
      id: randomUUID(),
      documentVersionId: randomUUID(),
      extractionVersionId: randomUUID(),
      pageMapId: randomUUID(),
      filename,
      originalBytes: bytes,
      originalSha256: hash(bytes),
      configurationCanonicalJson: runtime.configuration.canonicalJson,
      configurationSha256: runtime.configuration.sha256,
    });
    const stageInput = (value: StagePdfIngestionInput) =>
      transaction(application, (c) =>
        stagePdfIngestionInTransaction(c, actor.id, matter.id, value),
      );
    let parserCalls = 0,
      lastResult: PdfExtractionResult | undefined;
    const policy = createProfiledIngestionPolicy({
      legacyExtract: () =>
        Promise.reject(new Error('No legacy input belongs to this explicit PDF proof')),
      pdfRuntime: {
        configurationSha256: runtime.configuration.sha256,
        isAvailable: () => capability.available,
        extract: async (bytes) => {
          parserCalls++;
          lastResult = undefined;
          const result = await actualExtract(bytes);
          lastResult = result;
          return result;
        },
        withdraw: () => {},
        quarantine: () => {},
      },
    });
    const store = new PdfIngestionRepository(application, policy.runtime);
    const worker = new IngestionWorker({
      store,
      workerId: 'owned-real-pdf',
      leaseMs: 20000,
      heartbeatMs: 500,
      extract: policy.extract,
      hooks: policy.hooks,
    });
    let plain:
      | {
          input: StagePdfIngestionInput;
          result: PdfExtractionResult;
          lease: { jobId: string; workerId: string; fence: number };
        }
      | undefined;
    for (const item of golden.cases) {
      stage = 'corpus:' + item.corpus + '--' + item.id;
      const bytes = await readFile(
        join(options.corpusDirectory, item.corpus + '--' + item.id + '.pdf'),
      );
      assert.equal(hash(bytes), item.inputSha256);
      const value = input(bytes, item.corpus + '--' + item.id + '.pdf'),
        before = await counts();
      if (bytes.length > 5242880) {
        assert.ok('error' in item.expected && item.expected.error === 'PDF_INPUT_TOO_LARGE');
        await assert.rejects(stageInput(value), TypeError);
        assert.deepEqual(await counts(), before);
        report.cases.push({
          id: item.id,
          corpus: item.corpus,
          inputSha256: item.inputSha256,
          phase: 'rejected-before-queue',
          reason: 'intrinsic staging byte bound',
          jobCreated: false,
        });
        continue;
      }
      await stageInput(value);
      await worker.tick();
      const row = await current(value.id);
      if ('error' in item.expected) {
        assert.equal(row.snapshot.status, 'failed');
        assert.equal(row.pdf_error_code, item.expected.error);
        assert.equal(
          row.error_code,
          pdfFailureForCode(row.pdf_error_code as Parameters<typeof pdfFailureForCode>[0]).code
            .errorCode,
        );
        noNewArtifacts(before, await counts());
        report.cases.push({
          id: item.id,
          corpus: item.corpus,
          inputSha256: item.inputSha256,
          phase: 'parser-refused',
          jobId: value.id,
          safePdfCode: row.pdf_error_code,
          attempt: row.snapshot.attempt,
        });
      } else {
        assert.equal(row.snapshot.status, 'completed');
        assert.equal(row.pdf_error_code, null);
        const parsed = lastResult;
        assert.ok(parsed);
        assert.deepEqual(fingerprint(parsed), item.expected);
        const document = await workbench.getDocument(actor.id, matter.id, value.documentVersionId);
        const original = await workbench.getOriginalBytes(
          actor.id,
          matter.id,
          value.documentVersionId,
        );
        const page = await evidence.get(
          actor.id,
          matter.id,
          value.documentVersionId,
          value.extractionVersionId,
        );
        assert.ok(document && original && page);
        assert.equal(hash(original), item.inputSha256);
        assert.equal(document.documentVersion.id, value.documentVersionId);
        assert.equal(document.extractionVersion.id, value.extractionVersionId);
        assert.equal(document.extractionVersion.normalizedText, parsed.normalizedText);
        assert.equal(document.extractionVersion.textSha256, parsed.textSha256);
        assert.deepEqual(document.warnings, parsed.warnings);
        assert.equal(page.pageMap.id, value.pageMapId);
        assert.deepEqual(page.pageMap.pages, parsed.pages);
        assert.equal(page.configurationCanonicalJson, runtime.configuration.canonicalJson);
        assert.equal(page.configurationSha256, options.configurationSha256);
        const quotable = page.pageMap.pages.find(
          (p) => p.state === 'text-present' && p.endByte > p.startByte,
        );
        let evidenceSpanId: string | undefined;
        if (quotable) {
          const canonical = Buffer.from(parsed.normalizedText, 'utf8');
          let end = Math.min(quotable.startByte + 48, quotable.endByte);
          while (end > quotable.startByte) {
            try {
              new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
                canonical.subarray(quotable.startByte, end),
              );
              break;
            } catch {
              end--;
            }
          }
          const span = createSourceSpan(
            {
              documentVersion: document.documentVersion,
              extractionVersion: document.extractionVersion,
              id: randomUUID(),
              startByte: quotable.startByte,
              endByte: end,
              createdAt: new Date().toISOString(),
            },
            hash,
          );
          await workbench.storeEvidence(actor.id, matter.id, value.documentVersionId, span);
          assert.deepEqual(
            await workbench.getEvidence(actor.id, matter.id, value.documentVersionId, span.id),
            span,
          );
          const projection = projectPdfSourceSpan(
            {
              documentVersion: document.documentVersion,
              extractionVersion: document.extractionVersion,
              span,
              limits: { maxPages: 128, maxTextBytes: 2097152 },
              pageMap: {
                ...page.pageMap,
                pages: page.pageMap.pages.map((p) => ({ ...p, warnings: [...p.warnings] })),
              },
            },
            hash,
          );
          assert.deepEqual(projection.pages, [quotable.page]);
          evidenceSpanId = span.id;
        }
        const lease = { jobId: value.id, workerId: 'owned-real-pdf', fence: row.snapshot.fence };
        const retained = await counts(),
          retainedRow = await current(value.id);
        assert.equal(
          await store.complete(lease, { intakeProfile: PDF_INTAKE_PROFILE, extraction: parsed }),
          true,
        );
        assert.deepEqual(await counts(), retained);
        assert.deepEqual(await current(value.id), retainedRow);
        assert.deepEqual(
          await evidence.get(
            actor.id,
            matter.id,
            value.documentVersionId,
            value.extractionVersionId,
          ),
          page,
        );
        if (item.corpus === 'original' && item.id === 'plain')
          plain = { input: value, result: parsed, lease };
        report.cases.push({
          id: item.id,
          corpus: item.corpus,
          inputSha256: item.inputSha256,
          phase: 'published',
          jobId: value.id,
          documentVersionId: value.documentVersionId,
          extractionVersionId: value.extractionVersionId,
          pageMapId: value.pageMapId,
          textSha256: parsed.textSha256,
          pageMapSha256: page.pageMap.sha256,
          pageCount: page.pageMap.pageCount,
          exactReplay: true,
          quotableText: !!quotable,
          ...(evidenceSpanId ? { evidenceSpanId } : {}),
        });
      }
    }
    assert.equal(report.cases.filter((c) => c.phase === 'published').length, 16);
    assert.equal(report.cases.filter((c) => c.phase === 'parser-refused').length, 10);
    assert.equal(report.cases.filter((c) => c.phase === 'rejected-before-queue').length, 2);
    assert.ok(plain);
    const reference = plain;
    stage = 'current-completed-source-grant';
    const unchanged = await counts();
    await sql.query(
      'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
      [reference.input.documentVersionId, actor.id],
    );
    try {
      assert.equal(
        await store.complete(reference.lease, {
          intakeProfile: PDF_INTAKE_PROFILE,
          extraction: reference.result,
        }),
        false,
      );
      assert.equal(
        await evidence.get(
          actor.id,
          matter.id,
          reference.input.documentVersionId,
          reference.input.extractionVersionId,
        ),
        null,
      );
      assert.deepEqual(await counts(), unchanged);
    } finally {
      await sql.query(
        'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
        [reference.input.documentVersionId, actor.id],
      );
    }
    report.checks.push(stage);
    stage = 'revocation-before-real-parser-disclosure';
    const revoked = input(reference.input.originalBytes, 'owned-revocation.pdf');
    await stageInput(revoked);
    const callsBefore = parserCalls,
      revokedBefore = await counts();
    await sql.query(
      'UPDATE workbench.matter_memberships SET active=false WHERE matter_id=$1 AND principal_id=$2',
      [matter.id, actor.id],
    );
    try {
      await worker.tick();
      assert.equal(parserCalls, callsBefore);
      assert.equal((await current(revoked.id)).snapshot.status, 'cancelled');
      noNewArtifacts(revokedBefore, await counts());
    } finally {
      await sql.query(
        'UPDATE workbench.matter_memberships SET active=true WHERE matter_id=$1 AND principal_id=$2',
        [matter.id, actor.id],
      );
    }
    report.checks.push(stage);
    stage = 'actual-parser-stale-fence-and-fresh-reclaim';
    const fenced = input(reference.input.originalBytes, 'owned-fence.pdf');
    await stageInput(fenced);
    const old = await store.claim('owned-old', 1000);
    assert.ok(old);
    const oldPayload = await store.loadPayload(old);
    assert.ok(oldPayload);
    const oldParsed = await policy.extract(oldPayload.bytes, oldPayload.mediaType);
    await delay(1010);
    assert.equal(await store.complete(old, oldParsed), false);
    const fresh = await store.claim('owned-fresh', 20000);
    assert.ok(fresh);
    assert.ok(fresh.fence > old.fence);
    assert.equal(await store.heartbeat(old, 20000), false);
    const refusal = pdfFailureForCode('PDF_ENCRYPTED');
    assert.equal(await store.fail(old, refusal.code, refusal.retryable), false);
    const freshPayload = await store.loadPayload(fresh);
    assert.ok(freshPayload);
    const freshParsed = await policy.extract(freshPayload.bytes, freshPayload.mediaType);
    assert.equal(await store.complete(fresh, freshParsed), true);
    report.checks.push(stage);
    stage = 'actual-result-atomic-rollback-and-retained-replay';
    const rollback = input(reference.input.originalBytes, 'owned-rollback.pdf');
    await stageInput(rollback);
    const lease = await store.claim('owned-rollback', 20000);
    assert.ok(lease);
    const payload = await store.loadPayload(lease);
    assert.ok(payload);
    const parsed = await policy.extract(payload.bytes, payload.mediaType),
      beforeRollback = await counts();
    await sql.query(`CREATE FUNCTION workbench.owned_pdf_proof_abort() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN IF NEW.event_type='ingestion.succeeded' THEN RAISE EXCEPTION 'owned proof abort'; END IF; RETURN NEW; END $$;
   CREATE TRIGGER owned_pdf_proof_abort BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.owned_pdf_proof_abort()`);
    try {
      await assert.rejects(store.complete(lease, parsed), /owned proof abort/);
      assert.deepEqual(await counts(), beforeRollback);
      assert.equal((await current(rollback.id)).snapshot.status, 'running');
    } finally {
      await sql.query(
        'DROP TRIGGER owned_pdf_proof_abort ON workbench.outbox;DROP FUNCTION workbench.owned_pdf_proof_abort()',
      );
    }
    assert.equal(await store.complete(lease, parsed), true);
    await assert.rejects(
      store.complete(lease, {
        intakeProfile: PDF_INTAKE_PROFILE,
        extraction: {
          ...reference.result,
          warnings: ['ANNOTATION_CONTENT_NOT_IN_TEXT'],
        },
      }),
      RepositoryConflict,
    );
    report.checks.push(stage);
    stage = 'real-result-clone-is-owned-before-pool-await';
    const owned = input(reference.input.originalBytes, 'owned-result-snapshot.pdf');
    await stageInput(owned);
    const ownedLease = await store.claim('owned-snapshot', 20000);
    assert.ok(ownedLease);
    const ownedPayload = await store.loadPayload(ownedLease);
    assert.ok(ownedPayload);
    const actual = await policy.extract(ownedPayload.bytes, ownedPayload.mediaType);
    assert.equal(actual.intakeProfile, PDF_INTAKE_PROFILE);
    const mutable = structuredClone(actual),
      hold = await application.connect();
    const completing = store.complete(ownedLease, mutable);
    try {
      Object.assign(mutable.extraction, {
        normalizedText: 'owned mutation',
        textSha256: hash('owned mutation'),
      });
    } finally {
      hold.release();
    }
    assert.equal(await completing, true);
    const published = await workbench.getDocument(actor.id, matter.id, owned.documentVersionId);
    assert.equal(published?.extractionVersion.normalizedText, reference.result.normalizedText);
    report.checks.push(stage);
    stage = 'injected-cleanup-policy-after-real-parser-and-real-lost-fence';
    const beforeInjection = await counts();
    const injected = input(reference.input.originalBytes, 'owned-injected-policy.pdf');
    await stageInput(injected);
    const heartbeatStarted = deferred<void>(),
      releaseHeartbeat = deferred<void>(),
      actualReturned = deferred<boolean>(),
      allowInjected = deferred<void>(),
      quarantined = deferred<void>();
    let failuresRecorded = 0,
      notifications = 0;
    const injectedPolicy = createProfiledIngestionPolicy({
      legacyExtract: () => Promise.reject(new Error('No legacy input in injected policy control')),
      pdfRuntime: {
        configurationSha256: runtime.configuration.sha256,
        isAvailable: () => true,
        extract: async (bytes) => {
          try {
            await actualExtract(bytes);
            actualReturned.resolve(true);
          } catch (error) {
            actualReturned.resolve(false);
            throw error;
          }
          await allowInjected.promise;
          throw new PdfExtractionError('PDF_CLEANUP_UNCONFIRMED');
        },
        withdraw: () => {},
        quarantine: () => {
          notifications++;
          quarantined.resolve(undefined);
        },
      },
    });
    const injectedStore = new PdfIngestionRepository(application, injectedPolicy.runtime);
    const observedStore: IngestionWorkerStore<
      ProfiledIngestionResult,
      Readonly<IntakeFailureIntent>
    > = {
      claim: (id, ms) => injectedStore.claim(id, ms),
      loadPayload: (l) => injectedStore.loadPayload(l),
      complete: (l, r) => injectedStore.complete(l, r),
      fail: (l, c, retry) => {
        failuresRecorded++;
        return injectedStore.fail(l, c, retry);
      },
      heartbeat: async (l, ms) => {
        heartbeatStarted.resolve(undefined);
        await releaseHeartbeat.promise;
        return injectedStore.heartbeat(l, ms);
      },
    };
    const injectedWorker = new IngestionWorker({
      store: observedStore,
      workerId: 'owned-injected',
      leaseMs: 1000,
      heartbeatMs: 25,
      extract: injectedPolicy.extract,
      hooks: injectedPolicy.hooks,
    });
    const ticking = injectedWorker.tick();
    try {
      await gate(heartbeatStarted.promise);
      assert.equal(await gate(actualReturned.promise), true);
      await delay(1010);
      const reclaimed = await store.claim('owned-reclaimed', 20000);
      assert.ok(reclaimed);
      assert.equal(reclaimed.jobId, injected.id);
      allowInjected.resolve(undefined);
      await gate(quarantined.promise);
      assert.equal(injectedPolicy.runtime?.isAvailable(), false);
      assert.equal(failuresRecorded, 0);
      const next = input(reference.input.originalBytes, 'owned-after-quarantine.pdf');
      await stageInput(next);
      assert.equal(await injectedStore.claim('owned-blocked', 20000), null);
      assert.equal((await current(next.id)).snapshot.attempt, 0);
      await legacy.cancel(actor.id, matter.id, next.id);
      assert.equal(notifications, 1);
    } finally {
      allowInjected.resolve(undefined);
      releaseHeartbeat.resolve(undefined);
      await ticking;
      await legacy.cancel(actor.id, matter.id, injected.id);
    }
    assert.equal(failuresRecorded, 0);
    noNewArtifacts(beforeInjection, await counts());
    report.checks.push(stage);
    stage = 'application-dependency-origin-finalization';
    report.productOrigin = Object.freeze({
      ...product.receipt,
      applicationPgModules: product.verifyDependencyOrigins(),
    });
  } catch (error) {
    report.failures.push({ stage, code: safeFailureCode(error) });
  } finally {
    try {
      if (isolated) {
        await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
        report.cleanup.databaseDropped = created;
      } else await admin.end();
    } catch (error) {
      report.failures.push({ stage: 'owned-database-cleanup', code: safeFailureCode(error) });
    }
  }
  return report;
}
