import { Pool } from 'pg';
import { createHash, randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { assertIsolatedTestAdmin } from '../../../apps/server/dist/test-support/postgres.js';
import { IdentityRepository } from '../../../apps/server/dist/infrastructure/postgres/identity-repository.js';
import { ProcessingRepository } from '../../../apps/server/dist/infrastructure/postgres/processing-repository.js';
import { ReviewTableRepository } from '../../../apps/server/dist/infrastructure/postgres/review-table-repository.js';
import { ReviewRepository } from '../../../apps/server/dist/infrastructure/postgres/review-repository.js';
import { LibraryPublisherRepository } from '../../../apps/server/dist/infrastructure/postgres/library-publisher-repository.js';
import { parseProcessingConfiguration } from '../../../apps/server/dist/processing-configuration.js';

export type BrowserSurface = 'built' | 'vite' | 'forwarded';
export const BROWSER_PROCESSOR_ID = 'browser-synthetic-review';
export type AssessmentResponseMode = 'valid' | 'foreign' | 'refusal' | 'http-error';
export type TableAssistanceResponseMode = AssessmentResponseMode | 'unassessed';
export type CandidateResponseMode = 'valid' | 'failure' | 'difference' | 'malformed' | 'warnings';
export const BROWSER_PRINCIPAL_ID = '00000000-0000-4000-8000-000000000002';
const firmId = '00000000-0000-4000-8000-000000000001';
const peerPrincipalId = '00000000-0000-4000-8000-000000000b03';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function readBrowserRuntime() {
  const databaseName = process.env.LEGAL_BROWSER_DATABASE_NAME;
  const runtimeId = process.env.LEGAL_BROWSER_RUNTIME_ID;
  if (
    !runtimeId ||
    !/^[a-f0-9]{32}$/.test(runtimeId) ||
    databaseName !== `legal_browser_${runtimeId}`
  )
    throw new Error('Browser tests require the owned browser test controller.');
  function origin(name: string, hostname: string): string {
    let url: URL;
    try {
      url = new URL(process.env[name] ?? '');
    } catch {
      throw new Error('The browser test origin is unavailable.');
    }
    if (
      url.protocol !== 'http:' ||
      url.hostname !== hostname ||
      !url.port ||
      url.origin !== process.env[name]
    )
      throw new Error('The browser test origin is not an owned loopback surface.');
    return url.origin;
  }
  let endpoint: URL;
  try {
    endpoint = new URL(process.env.LEGAL_BROWSER_WS_ENDPOINT ?? '');
  } catch {
    throw new Error('The browser test connection is unavailable.');
  }
  if (
    endpoint.protocol !== 'ws:' ||
    endpoint.hostname !== '127.0.0.1' ||
    !endpoint.port ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    !endpoint.pathname.slice(1)
  )
    throw new Error('The browser test connection is not an owned loopback browser.');
  return Object.freeze({
    databaseName,
    runtimeId,
    assessmentFixture: process.env.LEGAL_BROWSER_ASSESSMENT_FIXTURE === '1',
    candidateFixture: process.env.LEGAL_BROWSER_CANDIDATE_FIXTURE === '1',
    wsEndpoint: endpoint.href,
    origins: Object.freeze({
      built: origin('LEGAL_BROWSER_BUILT_ORIGIN', '127.0.0.1'),
      vite: origin('LEGAL_BROWSER_VITE_ORIGIN', '127.0.0.1'),
      forwarded: origin('LEGAL_BROWSER_FORWARDED_ORIGIN', 'localhost'),
    }),
  });
}

export interface BrowserControl {
  readonly principalId: string;
  setLibraryPublisher(active: boolean): Promise<void>;
  setSourceAccess(matterId: string, documentId: string, active: boolean): Promise<void>;
  setMatterMembership(matterId: string, active: boolean): Promise<void>;
  revokeSessions(): Promise<void>;
  createPeerSession(matterId: string): Promise<{ principalId: string; token: string }>;
  approveReviewProcessing(matterId: string, reviewId: string): Promise<void>;
  revokeReviewProcessing(matterId: string, reviewId: string): Promise<void>;
  configureAssessmentResponse(
    matterId: string,
    reviewId: string,
    options: { hold?: boolean; mode?: AssessmentResponseMode },
  ): Promise<void>;
  assessmentRequestCount(runId: string): Promise<number>;
  releaseAssessmentResponse(runId: string): Promise<void>;
  approveTableProcessing(matterId: string, tableId: string): Promise<void>;
  revokeTableProcessing(matterId: string, tableId: string): Promise<void>;
  configureTableAssistanceResponse(
    matterId: string,
    tableId: string,
    rowId: string,
    criterionId: string,
    options: { hold?: boolean; mode?: TableAssistanceResponseMode },
  ): Promise<void>;
  tableAssistanceRequestCount(runId: string): Promise<number>;
  releaseTableAssistanceResponse(runId: string): Promise<void>;
  expireTableAssistanceLease(runId: string): Promise<void>;
  approveMatterProcessing(matterId: string, documentIds: readonly string[]): Promise<void>;
  revokeMatterProcessing(matterId: string): Promise<void>;
  configureMatterAssistantResponse(
    matterId: string,
    options: { hold?: boolean; mode?: TableAssistanceResponseMode },
  ): Promise<void>;
  matterAssistantRequestCount(runId: string): Promise<number>;
  releaseMatterAssistantResponse(runId: string): Promise<void>;
  expireMatterAssistantLease(runId: string): Promise<void>;
  setCandidateClaimsPaused(paused: boolean): Promise<void>;
  configureCandidateResponse(
    matterId: string,
    reviewId: string,
    options: { hold?: boolean; mode?: CandidateResponseMode },
  ): Promise<void>;
  candidateRequestCount(runId: string): Promise<number>;
  releaseCandidateResponse(runId: string): Promise<void>;
}

/** Narrow test authority; never exposes the owner connection or accepts a principal from a spec. */
export async function createBrowserControl(): Promise<BrowserControl & { close(): Promise<void> }> {
  const runtime = readBrowserRuntime();
  const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
  if (!connectionString) throw new Error('Browser control requires the isolated test runner.');
  const admin = new Pool({ connectionString });
  try {
    await assertIsolatedTestAdmin(admin);
  } finally {
    await admin.end();
  }
  const address = new URL(connectionString);
  address.pathname = `/${runtime.databaseName}`;
  const pool = new Pool({
    connectionString: address.toString(),
    max: 2,
    connectionTimeoutMillis: 3000,
    statement_timeout: 5000,
  });
  try {
    const identity = await pool.query(
      'SELECT 1 FROM workbench.principals WHERE id=$1 AND firm_id=$2 AND active AND current_database()=$3',
      [BROWSER_PRINCIPAL_ID, firmId, runtime.databaseName],
    );
    if (identity.rowCount !== 1)
      throw new Error('The synthetic browser test identity is unavailable.');
  } catch (error) {
    await pool.end();
    throw error;
  }
  async function requireAssessmentReview(matterId: string, reviewId: string) {
    if (!runtime.assessmentFixture || !uuid.test(matterId) || !uuid.test(reviewId))
      throw new Error('Assessment control requires exact owned fixture identifiers.');
    const review = await new ReviewRepository(pool).get(BROWSER_PRINCIPAL_ID, matterId, reviewId);
    if (!review) throw new Error('The exact synthetic review is unavailable.');
    return review;
  }
  async function requireAssessmentRun(runId: string) {
    if (!runtime.assessmentFixture || !uuid.test(runId))
      throw new Error('Assessment control requires an exact owned fixture run.');
    const row = await pool.query(
      `SELECT 1 FROM workbench.model_review_runs WHERE id=$1 AND firm_id=$2
       AND subject_id=$3 AND workflow_version=2`,
      [runId, firmId, BROWSER_PRINCIPAL_ID],
    );
    if (row.rowCount !== 1) throw new Error('The exact synthetic assessment is unavailable.');
  }
  async function requireTable(matterId: string, tableId: string) {
    if (!runtime.assessmentFixture || !uuid.test(matterId) || !uuid.test(tableId))
      throw new Error('Cell assistance control requires exact owned fixture identifiers.');
    const table = await new ReviewTableRepository(pool).getTable(
      BROWSER_PRINCIPAL_ID,
      matterId,
      tableId,
    );
    if (!table) throw new Error('The exact synthetic table is unavailable.');
    return table;
  }
  async function requireTableRun(runId: string) {
    if (!runtime.assessmentFixture || !uuid.test(runId))
      throw new Error('Cell assistance control requires an exact owned fixture run.');
    const row = await pool.query(
      'SELECT 1 FROM workbench.table_assistance_runs WHERE id=$1 AND firm_id=$2 AND subject_id=$3',
      [runId, firmId, BROWSER_PRINCIPAL_ID],
    );
    if (row.rowCount !== 1) throw new Error('The exact synthetic cell assistance is unavailable.');
  }
  async function requireAssistantMatter(matterId: string) {
    if (!runtime.assessmentFixture || !uuid.test(matterId))
      throw new Error('Matter assistant control requires an exact owned fixture matter.');
    const row = await pool.query(
      `SELECT 1 FROM workbench.matter_memberships mm
      JOIN workbench.principals p ON p.id=mm.principal_id AND p.firm_id=mm.firm_id
      JOIN workbench.firms f ON f.id=mm.firm_id
      JOIN workbench.matters m ON m.id=mm.matter_id AND m.firm_id=mm.firm_id
      WHERE mm.matter_id=$1 AND mm.principal_id=$2 AND mm.firm_id=$3
        AND mm.active AND p.active AND f.active AND current_database()=$4`,
      [matterId, BROWSER_PRINCIPAL_ID, firmId, runtime.databaseName],
    );
    if (row.rowCount !== 1) throw new Error('The exact synthetic matter is unavailable.');
  }
  async function requireAssistantRun(runId: string) {
    if (!runtime.assessmentFixture || !uuid.test(runId))
      throw new Error('Matter assistant control requires an exact owned fixture run.');
    const row = await pool.query(
      'SELECT 1 FROM workbench.matter_assistant_runs WHERE id=$1 AND firm_id=$2 AND subject_id=$3',
      [runId, firmId, BROWSER_PRINCIPAL_ID],
    );
    if (row.rowCount !== 1)
      throw new Error('The exact synthetic assistant request is unavailable.');
  }
  async function requireCandidateRun(runId: string) {
    if (!runtime.candidateFixture || !uuid.test(runId))
      throw new Error('Candidate control requires an exact owned fixture run.');
    const row = await pool.query(
      'SELECT 1 FROM workbench.candidate_preparations WHERE id=$1 AND firm_id=$2 AND principal_id=$3',
      [runId, firmId, BROWSER_PRINCIPAL_ID],
    );
    if (row.rowCount !== 1) throw new Error('The exact synthetic candidate is unavailable.');
  }
  async function fixtureProfile() {
    if (!runtime.assessmentFixture)
      throw new Error('Processing controls require the owned assessment fixture.');
    const row = await pool.query<{ profile: unknown }>(
      'SELECT profile FROM browser_fixture.runtime WHERE id=$1',
      [runtime.runtimeId],
    );
    const raw = row.rows[0]?.profile;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
      throw new Error('The owned processor descriptor is unavailable.');
    const { configurationSha256, ...descriptor } = raw as Record<string, unknown>;
    const profile = parseProcessingConfiguration({ schemaVersion: 1, profiles: [descriptor] })[0];
    if (
      !profile ||
      profile.id !== BROWSER_PROCESSOR_ID ||
      profile.configurationSha256 !== configurationSha256
    )
      throw new Error('The owned processor descriptor changed.');
    return profile;
  }
  return Object.freeze({
    principalId: BROWSER_PRINCIPAL_ID,
    async setLibraryPublisher(active: boolean) {
      if (typeof active !== 'boolean')
        throw new Error('Publisher control requires an explicit synthetic grant.');
      const repository = new LibraryPublisherRepository(pool);
      const current = await repository.getPublisher(BROWSER_PRINCIPAL_ID);
      if (current?.active === active) return;
      await repository.setPublisher(
        {
          firmId,
          principalId: BROWSER_PRINCIPAL_ID,
          active,
          expectedRevision: current?.revision ?? 0,
        },
        'Owned synthetic browser publisher operation',
      );
    },
    async setMatterMembership(matterId: string, active: boolean) {
      if (!uuid.test(matterId) || typeof active !== 'boolean')
        throw new Error('Membership control requires an exact synthetic matter.');
      const changed = await pool.query(
        `UPDATE workbench.matter_memberships mm SET active=$4
         FROM workbench.matters m WHERE mm.matter_id=$1 AND mm.principal_id=$2
           AND mm.firm_id=$3 AND m.id=mm.matter_id AND m.firm_id=mm.firm_id
           AND current_database()=$5`,
        [matterId, BROWSER_PRINCIPAL_ID, firmId, active, runtime.databaseName],
      );
      if (changed.rowCount !== 1)
        throw new Error('The exact synthetic browser membership was not found.');
    },
    async setSourceAccess(matterId: string, documentId: string, active: boolean) {
      if (!uuid.test(matterId) || !uuid.test(documentId) || typeof active !== 'boolean')
        throw new Error('Browser control accepts only exact synthetic source identifiers.');
      const changed = await pool.query(
        `UPDATE workbench.document_access da SET active=$5
        FROM workbench.document_versions d WHERE da.matter_id=$1 AND da.document_version_id=$2
        AND da.principal_id=$3 AND da.firm_id=$4 AND d.id=da.document_version_id
        AND d.matter_id=da.matter_id AND d.firm_id=da.firm_id`,
        [matterId, documentId, BROWSER_PRINCIPAL_ID, firmId, active],
      );
      if (changed.rowCount !== 1)
        throw new Error('The exact synthetic browser source grant was not found.');
    },
    async revokeSessions() {
      await pool.query(
        'DELETE FROM workbench.authentication_sessions WHERE principal_id=$1 AND firm_id=$2',
        [BROWSER_PRINCIPAL_ID, firmId],
      );
    },
    async createPeerSession(matterId: string) {
      if (!uuid.test(matterId))
        throw new Error('Peer control requires an exact owned fixture matter.');
      const identity = new IdentityRepository(pool);
      const authorized = await pool.query(
        `SELECT 1 FROM workbench.matter_memberships mm
         JOIN workbench.matters m ON m.id=mm.matter_id AND m.firm_id=mm.firm_id
         JOIN workbench.principals p ON p.id=mm.principal_id AND p.firm_id=mm.firm_id
         JOIN workbench.firms f ON f.id=mm.firm_id
         WHERE mm.matter_id=$1 AND mm.principal_id=$2 AND mm.firm_id=$3
           AND mm.active AND p.active AND f.active AND current_database()=$4`,
        [matterId, BROWSER_PRINCIPAL_ID, firmId, runtime.databaseName],
      );
      if (authorized.rowCount !== 1)
        throw new Error('The browser principal cannot grant this synthetic matter to a peer.');
      await identity.provisionPrincipal(
        { id: peerPrincipalId, firmId, displayName: 'Synthetic browser peer solicitor' },
        'Owned browser fixture peer identity',
      );
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const membership = await client.query(
          `INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id)
           SELECT mm.matter_id,$4,mm.firm_id FROM workbench.matter_memberships mm
           JOIN workbench.principals p ON p.id=mm.principal_id AND p.firm_id=mm.firm_id
           JOIN workbench.firms f ON f.id=mm.firm_id
           WHERE mm.matter_id=$1 AND mm.principal_id=$2 AND mm.firm_id=$3
             AND mm.active AND p.active AND f.active
           ON CONFLICT(matter_id,principal_id) DO UPDATE SET active=true`,
          [matterId, BROWSER_PRINCIPAL_ID, firmId, peerPrincipalId],
        );
        if (membership.rowCount !== 1)
          throw new Error('The exact synthetic matter membership changed.');
        await client.query(
          'UPDATE workbench.document_access SET active=false WHERE matter_id=$1 AND principal_id=$2 AND firm_id=$3',
          [matterId, peerPrincipalId, firmId],
        );
        await client.query(
          `INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id)
           SELECT da.document_version_id,da.matter_id,$4,da.firm_id
           FROM workbench.document_access da
           JOIN workbench.document_versions d ON d.id=da.document_version_id
             AND d.matter_id=da.matter_id AND d.firm_id=da.firm_id
           WHERE da.matter_id=$1 AND da.principal_id=$2 AND da.firm_id=$3 AND da.active
           ON CONFLICT(document_version_id,principal_id) DO UPDATE SET active=true`,
          [matterId, BROWSER_PRINCIPAL_ID, firmId, peerPrincipalId],
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      const token = randomBytes(32).toString('base64url');
      const created = await identity.createLocalSession({
        principalId: peerPrincipalId,
        tokenSha256: createHash('sha256').update(token).digest('hex'),
      });
      if (!created || created.principal.id !== peerPrincipalId)
        throw new Error('The exact synthetic peer session could not be created.');
      return { principalId: peerPrincipalId, token };
    },
    async approveReviewProcessing(matterId: string, reviewId: string) {
      const detail = await requireAssessmentReview(matterId, reviewId);
      const profile = await fixtureProfile();
      const operator = new ProcessingRepository(pool);
      const identity = {
        firmId,
        profileId: profile.id,
        configurationSha256: profile.configurationSha256,
        active: true,
      };
      let expectedRevision = await operator.getRevision(firmId);
      ({ revision: expectedRevision } = await operator.setProfile(
        { ...identity, expectedRevision },
        'Owned browser fixture operator',
      ));
      ({ revision: expectedRevision } = await operator.setMatter(
        { ...identity, matterId, principalId: BROWSER_PRINCIPAL_ID, expectedRevision },
        'Owned browser fixture operator',
      ));
      for (const input of detail.review.inputDocuments) {
        ({ revision: expectedRevision } = await operator.setSource(
          { ...identity, matterId, documentVersionId: input.documentVersionId, expectedRevision },
          'Owned browser fixture operator',
        ));
      }
    },
    async revokeReviewProcessing(matterId: string, reviewId: string) {
      await requireAssessmentReview(matterId, reviewId);
      const profile = await fixtureProfile();
      const operator = new ProcessingRepository(pool);
      await operator.setMatter(
        {
          firmId,
          matterId,
          principalId: BROWSER_PRINCIPAL_ID,
          profileId: profile.id,
          configurationSha256: profile.configurationSha256,
          active: false,
          expectedRevision: await operator.getRevision(firmId),
        },
        'Owned browser fixture operator',
      );
    },
    async configureAssessmentResponse(
      matterId: string,
      reviewId: string,
      options: { hold?: boolean; mode?: AssessmentResponseMode },
    ) {
      await requireAssessmentReview(matterId, reviewId);
      if (
        Object.keys(options).some((key) => !['hold', 'mode'].includes(key)) ||
        (options.hold !== undefined && typeof options.hold !== 'boolean') ||
        (options.mode !== undefined &&
          !['valid', 'foreign', 'refusal', 'http-error'].includes(options.mode))
      )
        throw new Error('Invalid owned assessment response plan.');
      await pool.query(
        'INSERT INTO browser_fixture.response_plans(review_id,matter_id,mode,held) VALUES($1,$2,$3,$4)',
        [reviewId, matterId, options.mode ?? 'valid', options.hold ?? false],
      );
    },
    async assessmentRequestCount(runId: string) {
      await requireAssessmentRun(runId);
      const row = await pool.query<{ request_count: number }>(
        'SELECT request_count FROM browser_fixture.requests WHERE run_id=$1',
        [runId],
      );
      return row.rows[0]?.request_count ?? 0;
    },
    async releaseAssessmentResponse(runId: string) {
      await requireAssessmentRun(runId);
      const changed = await pool.query(
        'UPDATE browser_fixture.requests SET released=true WHERE run_id=$1',
        [runId],
      );
      if (changed.rowCount !== 1)
        throw new Error('The owned assessment response has not reached its latch.');
    },
    async approveTableProcessing(matterId: string, tableId: string) {
      const detail = await requireTable(matterId, tableId);
      const profile = await fixtureProfile();
      const operator = new ProcessingRepository(pool);
      const identity = {
        firmId,
        profileId: profile.id,
        configurationSha256: profile.configurationSha256,
        active: true,
      };
      let expectedRevision = await operator.getRevision(firmId);
      ({ revision: expectedRevision } = await operator.setProfile(
        { ...identity, expectedRevision },
        'Owned browser cell fixture operator',
      ));
      ({ revision: expectedRevision } = await operator.setMatter(
        { ...identity, matterId, principalId: BROWSER_PRINCIPAL_ID, expectedRevision },
        'Owned browser cell fixture operator',
      ));
      const ids = [
        ...new Set(
          [...detail.table.inputDocuments, ...detail.criteriaVersion.sourceDocuments].map(
            (row) => row.documentVersionId,
          ),
        ),
      ].sort();
      for (const documentVersionId of ids)
        ({ revision: expectedRevision } = await operator.setSource(
          { ...identity, matterId, documentVersionId, expectedRevision },
          'Owned browser cell fixture operator',
        ));
    },
    async revokeTableProcessing(matterId: string, tableId: string) {
      await requireTable(matterId, tableId);
      const profile = await fixtureProfile();
      const operator = new ProcessingRepository(pool);
      await operator.setMatter(
        {
          firmId,
          matterId,
          principalId: BROWSER_PRINCIPAL_ID,
          profileId: profile.id,
          configurationSha256: profile.configurationSha256,
          active: false,
          expectedRevision: await operator.getRevision(firmId),
        },
        'Owned browser cell fixture operator',
      );
    },
    async configureTableAssistanceResponse(
      matterId: string,
      tableId: string,
      rowId: string,
      criterionId: string,
      options: { hold?: boolean; mode?: TableAssistanceResponseMode },
    ) {
      const detail = await requireTable(matterId, tableId);
      if (
        !uuid.test(rowId) ||
        !uuid.test(criterionId) ||
        !detail.cells.some(
          (cell) => cell.rowDocumentVersionId === rowId && cell.criterionId === criterionId,
        ) ||
        Object.keys(options).some((key) => !['hold', 'mode'].includes(key)) ||
        (options.hold !== undefined && typeof options.hold !== 'boolean') ||
        (options.mode !== undefined &&
          !['valid', 'foreign', 'refusal', 'http-error', 'unassessed'].includes(options.mode))
      )
        throw new Error('Invalid owned cell assistance response plan.');
      await pool.query(
        'INSERT INTO browser_fixture.cell_response_plans(table_id,matter_id,row_id,criterion_id,mode,held) VALUES($1,$2,$3,$4,$5,$6)',
        [tableId, matterId, rowId, criterionId, options.mode ?? 'valid', options.hold ?? false],
      );
    },
    async tableAssistanceRequestCount(runId: string) {
      await requireTableRun(runId);
      return (
        (
          await pool.query<{ request_count: number }>(
            'SELECT request_count FROM browser_fixture.cell_requests WHERE run_id=$1',
            [runId],
          )
        ).rows[0]?.request_count ?? 0
      );
    },
    async releaseTableAssistanceResponse(runId: string) {
      await requireTableRun(runId);
      const changed = await pool.query(
        'UPDATE browser_fixture.cell_requests SET released=true WHERE run_id=$1',
        [runId],
      );
      if (changed.rowCount !== 1)
        throw new Error('The owned cell assistance response has not reached its latch.');
    },
    async expireTableAssistanceLease(runId: string) {
      await requireTableRun(runId);
      // Test-only crash clock: production heartbeat/claim must discover expiry and fence the real peer.
      const changed = await pool.query(
        "UPDATE workbench.execution_runs SET snapshot=jsonb_set(snapshot,'{lease,expiresAtMs}',to_jsonb(floor(extract(epoch FROM clock_timestamp())*1000)::bigint-1)) WHERE id=$1 AND snapshot->>'status'='running' AND snapshot->'lease' IS NOT NULL",
        [runId],
      );
      if (changed.rowCount !== 1)
        throw new Error('The exact cell assistance lease is unavailable.');
    },
    async approveMatterProcessing(matterId: string, documentIds: readonly string[]) {
      await requireAssistantMatter(matterId);
      const exactDocumentIds: readonly string[] = documentIds;
      if (
        !Array.isArray(documentIds) ||
        exactDocumentIds.length < 1 ||
        exactDocumentIds.length > 4 ||
        new Set(exactDocumentIds).size !== exactDocumentIds.length ||
        exactDocumentIds.some((id) => !uuid.test(id))
      )
        throw new Error('Matter processing control requires exact selected synthetic sources.');
      const visible = await pool.query(
        `SELECT da.document_version_id FROM workbench.document_access da
        JOIN workbench.document_versions d ON d.id=da.document_version_id AND d.matter_id=da.matter_id AND d.firm_id=da.firm_id
        WHERE da.matter_id=$1 AND da.principal_id=$2 AND da.firm_id=$3 AND da.active
          AND da.document_version_id=ANY($4::uuid[])`,
        [matterId, BROWSER_PRINCIPAL_ID, firmId, exactDocumentIds],
      );
      if (visible.rowCount !== exactDocumentIds.length)
        throw new Error('The exact synthetic source set is unavailable.');
      const profile = await fixtureProfile();
      const operator = new ProcessingRepository(pool);
      const identity = {
        firmId,
        profileId: profile.id,
        configurationSha256: profile.configurationSha256,
        active: true,
      };
      let expectedRevision = await operator.getRevision(firmId);
      ({ revision: expectedRevision } = await operator.setProfile(
        { ...identity, expectedRevision },
        'Owned browser matter fixture operator',
      ));
      ({ revision: expectedRevision } = await operator.setMatter(
        { ...identity, matterId, principalId: BROWSER_PRINCIPAL_ID, expectedRevision },
        'Owned browser matter fixture operator',
      ));
      for (const documentVersionId of [...exactDocumentIds].sort())
        ({ revision: expectedRevision } = await operator.setSource(
          { ...identity, matterId, documentVersionId, expectedRevision },
          'Owned browser matter fixture operator',
        ));
    },
    async revokeMatterProcessing(matterId: string) {
      await requireAssistantMatter(matterId);
      const profile = await fixtureProfile();
      const operator = new ProcessingRepository(pool);
      await operator.setMatter(
        {
          firmId,
          matterId,
          principalId: BROWSER_PRINCIPAL_ID,
          profileId: profile.id,
          configurationSha256: profile.configurationSha256,
          active: false,
          expectedRevision: await operator.getRevision(firmId),
        },
        'Owned browser matter fixture operator',
      );
    },
    async configureMatterAssistantResponse(
      matterId: string,
      options: { hold?: boolean; mode?: TableAssistanceResponseMode },
    ) {
      await requireAssistantMatter(matterId);
      if (
        Object.keys(options).some((key) => !['hold', 'mode'].includes(key)) ||
        (options.hold !== undefined && typeof options.hold !== 'boolean') ||
        (options.mode !== undefined &&
          !['valid', 'foreign', 'refusal', 'http-error', 'unassessed'].includes(options.mode))
      )
        throw new Error('Invalid owned matter assistant response plan.');
      await pool.query(
        `INSERT INTO browser_fixture.assistant_response_plans(matter_id,mode,held) VALUES($1,$2,$3)
        ON CONFLICT(matter_id) DO UPDATE SET mode=EXCLUDED.mode,held=EXCLUDED.held`,
        [matterId, options.mode ?? 'valid', options.hold ?? false],
      );
    },
    async matterAssistantRequestCount(runId: string) {
      await requireAssistantRun(runId);
      const row = await pool.query<{ request_count: number }>(
        'SELECT request_count FROM browser_fixture.assistant_requests WHERE run_id=$1',
        [runId],
      );
      return row.rows[0]?.request_count ?? 0;
    },
    async releaseMatterAssistantResponse(runId: string) {
      await requireAssistantRun(runId);
      const changed = await pool.query(
        'UPDATE browser_fixture.assistant_requests SET released=true WHERE run_id=$1',
        [runId],
      );
      if (changed.rowCount !== 1)
        throw new Error('The owned assistant response has not reached its latch.');
    },
    async expireMatterAssistantLease(runId: string) {
      await requireAssistantRun(runId);
      const changed = await pool.query(
        "UPDATE workbench.execution_runs SET snapshot=jsonb_set(snapshot,'{lease,expiresAtMs}',to_jsonb(floor(extract(epoch FROM clock_timestamp())*1000)::bigint-1)) WHERE id=$1 AND snapshot->>'status'='running' AND snapshot->'lease' IS NOT NULL",
        [runId],
      );
      if (changed.rowCount !== 1) throw new Error('The exact assistant lease is unavailable.');
    },
    async setCandidateClaimsPaused(paused: boolean) {
      if (!runtime.candidateFixture || typeof paused !== 'boolean')
        throw new Error('Candidate control requires the owned workflow fixture.');
      const changed = await pool.query(
        'UPDATE browser_candidates.runtime SET claims_paused=$2,paused_ack=false WHERE id=$1',
        [runtime.runtimeId, paused],
      );
      if (changed.rowCount !== 1) throw new Error('The owned candidate runtime is unavailable.');
      if (paused) {
        const until = Date.now() + 5000;
        while (true) {
          const state = await pool.query<{ paused_ack: boolean }>(
            'SELECT paused_ack FROM browser_candidates.runtime WHERE id=$1',
            [runtime.runtimeId],
          );
          if (state.rows[0]?.paused_ack) break;
          if (Date.now() >= until)
            throw new Error('The candidate worker did not acknowledge the owned claim pause.');
          await delay(20);
        }
      }
    },
    async configureCandidateResponse(
      matterId: string,
      reviewId: string,
      options: { hold?: boolean; mode?: CandidateResponseMode },
    ) {
      if (
        !runtime.candidateFixture ||
        !uuid.test(matterId) ||
        !uuid.test(reviewId) ||
        Object.keys(options).some((key) => !['hold', 'mode'].includes(key)) ||
        (options.hold !== undefined && typeof options.hold !== 'boolean') ||
        (options.mode !== undefined &&
          !['valid', 'failure', 'difference', 'malformed', 'warnings'].includes(options.mode))
      )
        throw new Error('Invalid owned candidate response plan.');
      if (!(await new ReviewRepository(pool).get(BROWSER_PRINCIPAL_ID, matterId, reviewId)))
        throw new Error('The exact synthetic review is unavailable.');
      await pool.query(
        'INSERT INTO browser_candidates.response_plans(review_id,matter_id,mode,held) VALUES($1,$2,$3,$4)',
        [reviewId, matterId, options.mode ?? 'valid', options.hold ?? false],
      );
    },
    async candidateRequestCount(runId: string) {
      await requireCandidateRun(runId);
      const row = await pool.query<{ request_count: number }>(
        'SELECT request_count FROM browser_candidates.requests WHERE run_id=$1',
        [runId],
      );
      return row.rows[0]?.request_count ?? 0;
    },
    async releaseCandidateResponse(runId: string) {
      await requireCandidateRun(runId);
      const changed = await pool.query(
        'UPDATE browser_candidates.requests SET released=true WHERE run_id=$1',
        [runId],
      );
      if (changed.rowCount !== 1)
        throw new Error('The owned candidate response has not reached its latch.');
    },
    async close() {
      try {
        if (runtime.candidateFixture) {
          await pool.query(
            'UPDATE browser_candidates.runtime SET claims_paused=false WHERE id=$1',
            [runtime.runtimeId],
          );
          await pool.query(
            `UPDATE browser_candidates.requests q SET released=true FROM workbench.candidate_preparations r
            WHERE r.id=q.run_id AND r.principal_id=$1 AND r.firm_id=$2`,
            [BROWSER_PRINCIPAL_ID, firmId],
          );
          await pool.query(
            `DELETE FROM browser_candidates.response_plans p USING workbench.review_cases r
            WHERE r.id=p.review_id AND r.firm_id=$1`,
            [firmId],
          );
        }
        if (runtime.assessmentFixture) {
          await pool.query(
            'UPDATE browser_fixture.assistant_requests q SET released=true FROM workbench.matter_assistant_runs r WHERE r.id=q.run_id AND r.subject_id=$1 AND r.firm_id=$2',
            [BROWSER_PRINCIPAL_ID, firmId],
          );
          await pool.query(
            'DELETE FROM browser_fixture.assistant_response_plans p USING workbench.matters m WHERE m.id=p.matter_id AND m.firm_id=$1',
            [firmId],
          );
          await pool.query(
            'UPDATE browser_fixture.cell_requests q SET released=true FROM workbench.table_assistance_runs r WHERE r.id=q.run_id AND r.subject_id=$1 AND r.firm_id=$2',
            [BROWSER_PRINCIPAL_ID, firmId],
          );
          await pool.query(
            'DELETE FROM browser_fixture.cell_response_plans p USING workbench.review_tables t WHERE t.id=p.table_id AND t.firm_id=$1',
            [firmId],
          );
          await pool.query(
            `UPDATE browser_fixture.requests q SET released=true FROM workbench.model_review_runs r
             WHERE r.id=q.run_id AND r.subject_id=$1 AND r.firm_id=$2`,
            [BROWSER_PRINCIPAL_ID, firmId],
          );
          await pool.query(
            `DELETE FROM browser_fixture.response_plans p USING workbench.review_cases r
             WHERE r.id=p.review_id AND r.firm_id=$1`,
            [firmId],
          );
        }
      } finally {
        await pool.end();
      }
    },
  });
}
