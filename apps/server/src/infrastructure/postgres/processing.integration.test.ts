import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { createSourceSpan } from '../../modules/evidence/index.js';
import { createReviewCase } from '../../modules/reviews/index.js';
import type { ProcessingProfileIdentity } from '../../modules/processing/index.js';
import { prepareApplicationRole } from './application-role.js';
import { IdentityRepository } from './identity-repository.js';
import { migrate } from './migrate.js';
import {
  ProcessingPolicyConflict,
  ProcessingPolicyError,
  ProcessingRepository,
} from './processing-repository.js';
import { WorkbenchRepository } from './repository.js';
import { ReviewRepository } from './review-repository.js';
import { workspaceMigration } from './migrations/0001-workspace.js';
import { identityMigration } from './migrations/0002-identity.js';
import { ingestionMigration } from './migrations/0003-ingestions.js';
import { reviewMigration } from './migrations/0004-reviews.js';
import { processingMigration } from './migrations/0005-processing.js';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const identity: ProcessingProfileIdentity = {
  profileId: 'synthetic-review',
  configurationSha256: 'a'.repeat(64),
};
const sqlCode = (code: string) => (error: unknown) =>
  error !== null && typeof error === 'object' && 'code' in error && error.code === code;
const policyError = (code: ProcessingPolicyError['code']) => (error: unknown) =>
  error instanceof ProcessingPolicyError && error.code === code;

test(
  'processing policy is explicit, fingerprint-bound, audited and coherent with complete review lineage',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use the isolated PostgreSQL runner');
    const admin = new pg.Pool({ connectionString });
    const suffix = randomUUID().replaceAll('-', '');
    const databaseName = `legal_processing_${suffix}`;
    const publicRole = `processing_public_${suffix}`;
    let owner: pg.Pool | undefined;
    let application: pg.Pool | undefined;
    let unprivileged: pg.Pool | undefined;
    let created = false;
    let roleCreated = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString(), max: 8 });
      await migrate(owner);
      const principal = {
        id: randomUUID(),
        firmId: randomUUID(),
        displayName: 'Synthetic processing solicitor',
      };
      await new WorkbenchRepository(owner).bootstrapDevelopmentIdentity(principal);
      await prepareApplicationRole(owner);
      const appAddress = new URL(address);
      appAddress.username = 'legal_workbench_app';
      application = new pg.Pool({ connectionString: appAddress.toString(), max: 8 });
      const operator = new ProcessingRepository(owner);
      const checked = new ProcessingRepository(application);
      const sources = new WorkbenchRepository(application);
      const reviews = new ReviewRepository(application);
      const newMatter = () =>
        sources.createMatter(principal.id, {
          id: randomUUID(),
          reference: randomUUID(),
          title: 'Owned synthetic processing matter',
          jurisdiction: 'ireland',
        });
      const source = async (matterId: string, text: string) => {
        const bytes = Buffer.from(text);
        const createdAt = new Date().toISOString();
        const documentVersion = {
          schemaVersion: 1 as const,
          id: randomUUID(),
          matterId,
          contentSha256: sha256(bytes),
          byteLength: bytes.byteLength,
          mediaType: 'text/plain',
          createdAt,
        };
        const extractionVersion = {
          schemaVersion: 1 as const,
          id: randomUUID(),
          documentVersionId: documentVersion.id,
          documentContentSha256: documentVersion.contentSha256,
          normalizedText: text,
          textSha256: sha256(bytes),
          textEncoding: 'utf-8' as const,
          extractorId: 'owned-processing-fixture',
          extractorVersion: '1',
          configurationSha256: sha256(Buffer.from('{}')),
          createdAt,
        };
        await sources.storeDocument(principal.id, matterId, {
          documentVersion,
          extractionVersion,
          originalBytes: bytes,
          filename: 'synthetic-processing.txt',
          warnings: [],
        });
        return { documentVersion, extractionVersion };
      };
      const fixture = async () => {
        const matter = await newMatter();
        const contract = await source(matter.id, 'Éire 😀 owned contract: thirty days.');
        const amendment = await source(matter.id, 'Owned amendment changes the notice period.');
        const detail = await reviews.create(principal.id, matter.id, {
          title: 'Owned processing review',
          documentIds: [contract.documentVersion.id, amendment.documentVersion.id],
        });
        const span = createSourceSpan(
          {
            ...contract,
            id: randomUUID(),
            startByte: 0,
            endByte: Buffer.byteLength(contract.extractionVersion.normalizedText),
            createdAt: new Date().toISOString(),
          },
          sha256,
        );
        await sources.storeEvidence(principal.id, matter.id, contract.documentVersion.id, span);
        await reviews.addFinding(principal.id, matter.id, detail.review.id, {
          title: 'Owned manual finding',
          details: 'Only the contract is cited.',
          spanIds: [span.id],
          expectedRevision: 0,
        });
        return { matter, contract, amendment, review: detail.review };
      };
      const base = (profileIdentity = identity) => ({
        firmId: principal.firmId,
        ...profileIdentity,
      });
      const approve = async (
        value: Awaited<ReturnType<typeof fixture>>,
        profileIdentity = identity,
      ) => {
        let expectedRevision = await operator.getRevision(principal.firmId);
        ({ revision: expectedRevision } = await operator.setProfile(
          { ...base(profileIdentity), active: true, expectedRevision },
          'Synthetic operator',
        ));
        ({ revision: expectedRevision } = await operator.setMatter(
          {
            ...base(profileIdentity),
            matterId: value.matter.id,
            principalId: principal.id,
            active: true,
            expectedRevision,
          },
          'Synthetic operator',
        ));
        for (const document of [value.contract, value.amendment])
          ({ revision: expectedRevision } = await operator.setSource(
            {
              ...base(profileIdentity),
              matterId: value.matter.id,
              documentVersionId: document.documentVersion.id,
              active: true,
              expectedRevision,
            },
            'Synthetic operator',
          ));
        return expectedRevision;
      };

      await t.test(
        'reading is insufficient; checks do not create epochs, grants or audit records',
        async () => {
          const value = await fixture();
          assert.ok(await reviews.get(principal.id, value.matter.id, value.review.id));
          assert.equal(await checked.getRevision(principal.firmId), 0);
          assert.equal(
            (await checked.assessReview(principal.id, value.matter.id, value.review.id, identity))
              .allowed,
            false,
          );
          const rows = await owner!.query(
            'SELECT 1 FROM workbench.processing_policy_revisions WHERE firm_id=$1',
            [principal.firmId],
          );
          assert.equal(rows.rowCount, 0);
          assert.equal(
            (await owner!.query('SELECT 1 FROM workbench.processing_admin_audit')).rowCount,
            0,
          );
          await operator.setProfile(
            { ...base(), active: true, expectedRevision: 0 },
            'Synthetic operator',
          );
          assert.deepEqual(
            await checked.assessReview(principal.id, value.matter.id, value.review.id, identity),
            { allowed: false, reason: 'matter-not-approved' },
          );
          await operator.setMatter(
            {
              ...base(),
              matterId: value.matter.id,
              principalId: principal.id,
              active: true,
              expectedRevision: 1,
            },
            'Synthetic operator',
          );
          await operator.setSource(
            {
              ...base(),
              matterId: value.matter.id,
              documentVersionId: value.contract.documentVersion.id,
              active: true,
              expectedRevision: 2,
            },
            'Synthetic operator',
          );
          assert.deepEqual(
            await checked.assessReview(principal.id, value.matter.id, value.review.id, identity),
            { allowed: false, reason: 'source-processing-not-approved' },
          );
          const complete = await operator.setSource(
            {
              ...base(),
              matterId: value.matter.id,
              documentVersionId: value.amendment.documentVersion.id,
              active: true,
              expectedRevision: 3,
            },
            'Synthetic operator',
          );
          assert.deepEqual(
            await checked.assessReview(
              principal.id.toUpperCase(),
              value.matter.id.toUpperCase(),
              value.review.id.toUpperCase(),
              identity,
            ),
            { allowed: true, policyRevision: complete.revision },
          );
        },
      );

      await t.test(
        'the application can check and lock policy but has no grant, audit or PUBLIC-function bypass',
        async () => {
          for (const table of [
            'processing_policy_revisions',
            'processing_profile_approvals',
            'matter_processing_grants',
            'source_processing_grants',
          ]) {
            await application!.query(`SELECT 1 FROM workbench.${table} LIMIT 0`);
            await assert.rejects(
              application!.query(`DELETE FROM workbench.${table} WHERE false`),
              sqlCode('42501'),
            );
            await assert.rejects(
              application!.query(`UPDATE workbench.${table} SET firm_id=firm_id WHERE false`),
              sqlCode('42501'),
            );
          }
          await assert.rejects(
            application!.query('SELECT 1 FROM workbench.processing_admin_audit'),
            sqlCode('42501'),
          );
          await assert.rejects(
            application!.query(
              'INSERT INTO workbench.processing_profile_approvals(firm_id,profile_id,configuration_sha256,active) VALUES($1,$2,$3,true)',
              [principal.firmId, identity.profileId, 'c'.repeat(64)],
            ),
            sqlCode('42501'),
          );
          await assert.rejects(
            checked.setProfile(
              {
                ...base(),
                active: true,
                expectedRevision: await operator.getRevision(principal.firmId),
              },
              'Unauthorized service',
            ),
            sqlCode('42501'),
          );
          await admin.query(
            `CREATE ROLE ${publicRole} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`,
          );
          roleCreated = true;
          await owner!.query(`GRANT USAGE ON SCHEMA workbench TO ${publicRole}`);
          const publicAddress = new URL(address);
          publicAddress.username = publicRole;
          unprivileged = new pg.Pool({ connectionString: publicAddress.toString() });
          await assert.rejects(
            unprivileged.query('SELECT workbench.lock_processing_policy($1)', [principal.firmId]),
            sqlCode('42501'),
          );
          const functions = await owner!.query<{ proname: string }>(
            `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='workbench' AND p.proname LIKE '%processing%' ORDER BY p.proname`,
          );
          assert.deepEqual(
            functions.rows.map((row) => row.proname),
            ['lock_processing_policy'],
          );
          const lock = await application!.query<{ revision: string }>(
            'SELECT workbench.lock_processing_policy($1) AS revision',
            [principal.firmId],
          );
          assert.equal(Number(lock.rows[0]?.revision), await checked.getRevision(principal.firmId));
          for (const privilege of [
            'UPDATE ON workbench.processing_profile_approvals',
            'UPDATE(revision) ON workbench.processing_policy_revisions',
            'INSERT(active) ON workbench.source_processing_grants',
            'DELETE ON workbench.matter_processing_grants',
            'SELECT(operator_label) ON workbench.processing_admin_audit',
          ]) {
            await owner!.query(`GRANT ${privilege} TO legal_workbench_app`);
            try {
              await assert.rejects(
                prepareApplicationRole(owner!),
                /mutation privileges|processing audit privileges/,
              );
            } finally {
              await owner!.query(`REVOKE ${privilege} FROM legal_workbench_app`);
            }
          }
          await prepareApplicationRole(owner!);
        },
      );

      await t.test(
        'an uncited source retains independent read and processing restrictions after success',
        async () => {
          const value = await fixture();
          let expectedRevision = await approve(value);
          assert.equal(
            (await checked.assessReview(principal.id, value.matter.id, value.review.id, identity))
              .allowed,
            true,
          );
          ({ revision: expectedRevision } = await operator.setSource(
            {
              ...base(),
              matterId: value.matter.id,
              documentVersionId: value.amendment.documentVersion.id,
              active: false,
              expectedRevision,
            },
            'Synthetic operator',
          ));
          assert.ok(await reviews.get(principal.id, value.matter.id, value.review.id));
          assert.deepEqual(
            await checked.assessReview(principal.id, value.matter.id, value.review.id, identity),
            { allowed: false, reason: 'source-processing-not-approved' },
          );
          await operator.setSource(
            {
              ...base(),
              matterId: value.matter.id,
              documentVersionId: value.amendment.documentVersion.id,
              active: true,
              expectedRevision,
            },
            'Synthetic operator',
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [principal.id, value.amendment.documentVersion.id],
          );
          try {
            assert.deepEqual(
              await checked.assessReview(principal.id, value.matter.id, value.review.id, identity),
              { allowed: false, reason: 'invalid-snapshot' },
            );
          } finally {
            await owner!.query(
              'UPDATE workbench.document_access SET active=true WHERE principal_id=$1 AND document_version_id=$2',
              [principal.id, value.amendment.documentVersion.id],
            );
          }
          assert.equal(
            (await checked.assessReview(principal.id, value.matter.id, value.review.id, identity))
              .allowed,
            true,
          );
        },
      );

      await t.test(
        'a changed configuration fingerprint needs fresh profile, matter and every source approval',
        async () => {
          const value = await fixture();
          let expectedRevision = await approve(value);
          const changed = { ...identity, configurationSha256: 'b'.repeat(64) };
          assert.deepEqual(
            await checked.assessReview(principal.id, value.matter.id, value.review.id, changed),
            { allowed: false, reason: 'profile-not-approved' },
          );
          ({ revision: expectedRevision } = await operator.setProfile(
            { ...base(changed), active: true, expectedRevision },
            'Synthetic operator',
          ));
          assert.deepEqual(
            await checked.assessReview(principal.id, value.matter.id, value.review.id, changed),
            { allowed: false, reason: 'matter-not-approved' },
          );
          ({ revision: expectedRevision } = await operator.setMatter(
            {
              ...base(changed),
              matterId: value.matter.id,
              principalId: principal.id,
              active: true,
              expectedRevision,
            },
            'Synthetic operator',
          ));
          ({ revision: expectedRevision } = await operator.setSource(
            {
              ...base(changed),
              matterId: value.matter.id,
              documentVersionId: value.contract.documentVersion.id,
              active: true,
              expectedRevision,
            },
            'Synthetic operator',
          ));
          assert.deepEqual(
            await checked.assessReview(principal.id, value.matter.id, value.review.id, changed),
            { allowed: false, reason: 'source-processing-not-approved' },
          );
          const result = await operator.setSource(
            {
              ...base(changed),
              matterId: value.matter.id,
              documentVersionId: value.amendment.documentVersion.id,
              active: true,
              expectedRevision,
            },
            'Synthetic operator',
          );
          assert.deepEqual(
            await checked.assessReview(principal.id, value.matter.id, value.review.id, changed),
            { allowed: true, policyRevision: result.revision },
          );
        },
      );

      await t.test(
        'cross-matter, cross-firm, missing membership and inactive authorities cannot gain processing',
        async () => {
          const value = await fixture();
          await approve(value);
          const other = await fixture();
          const before = await operator.getRevision(principal.firmId);
          await assert.rejects(
            operator.setSource(
              {
                ...base(),
                matterId: other.matter.id,
                documentVersionId: value.contract.documentVersion.id,
                active: true,
                expectedRevision: before,
              },
              'Synthetic operator',
            ),
            policyError('SCOPE_UNAVAILABLE'),
          );
          assert.equal(await operator.getRevision(principal.firmId), before);
          assert.equal(
            (await checked.assessReview(principal.id, other.matter.id, value.review.id, identity))
              .allowed,
            false,
          );
          assert.equal(
            (await checked.assessReview(principal.id, value.matter.id, randomUUID(), identity))
              .allowed,
            false,
          );
          const foreign = {
            id: randomUUID(),
            firmId: randomUUID(),
            displayName: 'Owned other firm principal',
          };
          await new IdentityRepository(owner!).provisionPrincipal(
            { ...foreign, createFirm: true },
            'Synthetic operator',
          );
          await assert.rejects(
            operator.setMatter(
              {
                ...base(),
                matterId: value.matter.id,
                principalId: foreign.id,
                active: true,
                expectedRevision: before,
              },
              'Synthetic operator',
            ),
            policyError('SCOPE_UNAVAILABLE'),
          );
          const forbidden = await checked.assessReview(
            foreign.id,
            value.matter.id,
            value.review.id,
            identity,
          );
          assert.equal(forbidden.allowed, false);
          assert.ok(!JSON.stringify(forbidden).includes(value.contract.documentVersion.id));
          await owner!.query(
            'UPDATE workbench.matter_memberships SET active=false WHERE matter_id=$1 AND principal_id=$2',
            [value.matter.id, principal.id],
          );
          try {
            await assert.rejects(
              operator.setMatter(
                {
                  ...base(),
                  matterId: value.matter.id,
                  principalId: principal.id,
                  active: true,
                  expectedRevision: before,
                },
                'Synthetic operator',
              ),
              policyError('SCOPE_UNAVAILABLE'),
            );
            assert.equal(
              (await checked.assessReview(principal.id, value.matter.id, value.review.id, identity))
                .allowed,
              false,
            );
          } finally {
            await owner!.query(
              'UPDATE workbench.matter_memberships SET active=true WHERE matter_id=$1 AND principal_id=$2',
              [value.matter.id, principal.id],
            );
          }
          for (const table of ['principals', 'firms']) {
            const id = table === 'principals' ? principal.id : principal.firmId;
            await owner!.query(`UPDATE workbench.${table} SET active=false WHERE id=$1`, [id]);
            try {
              assert.equal(
                (
                  await checked.assessReview(
                    principal.id,
                    value.matter.id,
                    value.review.id,
                    identity,
                  )
                ).allowed,
                false,
              );
            } finally {
              await owner!.query(`UPDATE workbench.${table} SET active=true WHERE id=$1`, [id]);
            }
          }
        },
      );

      await t.test(
        'revocation remains possible after profile, principal, firm or membership deactivation',
        async () => {
          const value = await fixture();
          let expectedRevision = await approve(value);
          ({ revision: expectedRevision } = await operator.setProfile(
            { ...base(), active: false, expectedRevision },
            'Synthetic operator',
          ));
          await owner!.query(
            'UPDATE workbench.matter_memberships SET active=false WHERE matter_id=$1 AND principal_id=$2',
            [value.matter.id, principal.id],
          );
          await owner!.query('UPDATE workbench.principals SET active=false WHERE id=$1', [
            principal.id,
          ]);
          await owner!.query('UPDATE workbench.firms SET active=false WHERE id=$1', [
            principal.firmId,
          ]);
          try {
            ({ revision: expectedRevision } = await operator.setMatter(
              {
                ...base(),
                matterId: value.matter.id,
                principalId: principal.id,
                active: false,
                expectedRevision,
              },
              'Synthetic operator',
            ));
            ({ revision: expectedRevision } = await operator.setSource(
              {
                ...base(),
                matterId: value.matter.id,
                documentVersionId: value.amendment.documentVersion.id,
                active: false,
                expectedRevision,
              },
              'Synthetic operator',
            ));
            assert.equal(await operator.getRevision(principal.firmId), expectedRevision);
            await assert.rejects(
              operator.setSource(
                {
                  ...base(),
                  matterId: value.matter.id,
                  documentVersionId: value.amendment.documentVersion.id,
                  active: true,
                  expectedRevision,
                },
                'Synthetic operator',
              ),
              policyError('SCOPE_UNAVAILABLE'),
            );
          } finally {
            await owner!.query('UPDATE workbench.firms SET active=true WHERE id=$1', [
              principal.firmId,
            ]);
            await owner!.query('UPDATE workbench.principals SET active=true WHERE id=$1', [
              principal.id,
            ]);
            await owner!.query(
              'UPDATE workbench.matter_memberships SET active=true WHERE matter_id=$1 AND principal_id=$2',
              [value.matter.id, principal.id],
            );
          }
        },
      );

      await t.test(
        'first concurrent changes CAS one winner and stale changes add no audit or state',
        async () => {
          const firmId = randomUUID();
          await owner!.query('INSERT INTO workbench.firms(id) VALUES($1)', [firmId]);
          const input = { firmId, ...identity, active: true, expectedRevision: 0 };
          const raced = await Promise.allSettled([
            operator.setProfile(input, 'Synthetic A'),
            operator.setProfile(input, 'Synthetic B'),
          ]);
          assert.equal(raced.filter((result) => result.status === 'fulfilled').length, 1);
          assert.ok(
            raced.some(
              (result) =>
                result.status === 'rejected' && result.reason instanceof ProcessingPolicyConflict,
            ),
          );
          await assert.rejects(
            operator.setProfile({ ...input, active: false }, 'Stale operator'),
            ProcessingPolicyConflict,
          );
          assert.equal(await operator.getRevision(firmId), 1);
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.processing_admin_audit WHERE firm_id=$1',
                [firmId],
              )
            ).rowCount,
            1,
          );
          assert.equal(
            (
              await owner!.query<{ active: boolean }>(
                'SELECT active FROM workbench.processing_profile_approvals WHERE firm_id=$1',
                [firmId],
              )
            ).rows[0]?.active,
            true,
          );
        },
      );

      await t.test(
        'late audit failure rolls back grants and initial epoch, and audit records are append-only',
        async () => {
          const firmId = randomUUID();
          await owner!.query('INSERT INTO workbench.firms(id) VALUES($1)', [firmId]);
          await owner!
            .query(`CREATE FUNCTION workbench.fail_processing_audit_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.operator_label='Synthetic failure' THEN RAISE EXCEPTION 'Owned audit failure'; END IF; RETURN NEW; END $$;
        CREATE TRIGGER fail_processing_audit_fixture BEFORE INSERT ON workbench.processing_admin_audit FOR EACH ROW EXECUTE FUNCTION workbench.fail_processing_audit_fixture()`);
          try {
            await assert.rejects(
              operator.setProfile(
                { firmId, ...identity, active: true, expectedRevision: 0 },
                'Synthetic failure',
              ),
              /Owned audit failure/,
            );
          } finally {
            await owner!.query(
              'DROP TRIGGER fail_processing_audit_fixture ON workbench.processing_admin_audit; DROP FUNCTION workbench.fail_processing_audit_fixture()',
            );
          }
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.processing_policy_revisions WHERE firm_id=$1',
                [firmId],
              )
            ).rowCount,
            0,
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.processing_profile_approvals WHERE firm_id=$1',
                [firmId],
              )
            ).rowCount,
            0,
          );
          assert.equal(await operator.getRevision(firmId), 0);
          const label = '😀'.repeat(128);
          await operator.setProfile(
            { firmId, ...identity, active: true, expectedRevision: 0 },
            label,
          );
          const audit = await owner!.query<{
            operator_label: string;
            identifiers: object;
            policy_revision: string;
          }>(
            'SELECT operator_label,identifiers,policy_revision FROM workbench.processing_admin_audit WHERE firm_id=$1',
            [firmId],
          );
          assert.equal(audit.rows[0]?.operator_label, label);
          assert.equal(Number(audit.rows[0]?.policy_revision), 1);
          assert.deepEqual(audit.rows[0]?.identifiers, { ...identity, active: true });
          await assert.rejects(
            owner!.query('DELETE FROM workbench.processing_admin_audit WHERE firm_id=$1', [firmId]),
            sqlCode('55000'),
          );
          await assert.rejects(
            owner!.query(
              "UPDATE workbench.processing_admin_audit SET operator_label='changed' WHERE firm_id=$1",
              [firmId],
            ),
            sqlCode('55000'),
          );
        },
      );

      await t.test(
        'a source revocation that holds its row lock wins, while policy writers wait for the complete check',
        async () => {
          const value = await fixture();
          const expectedRevision = await approve(value);
          const blocker = await owner!.connect();
          let active = false;
          let pendingCheck: ReturnType<ProcessingRepository['assessReview']> | undefined;
          let pendingRevoke: ReturnType<ProcessingRepository['setSource']> | undefined;
          const waiting = async (fragment: string) => {
            const until = Date.now() + 5000;
            for (;;) {
              const result = await owner!.query<{ count: number }>(
                "SELECT count(*)::integer AS count FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE $1",
                [`%${fragment}%`],
              );
              if ((result.rows[0]?.count ?? 0) > 0) return;
              assert.ok(
                Date.now() < until,
                'The owned fixture must reach its database lock boundary',
              );
              await delay(10);
            }
          };
          try {
            await blocker.query('BEGIN');
            active = true;
            await blocker.query(
              'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
              [principal.id, value.amendment.documentVersion.id],
            );
            pendingCheck = checked.assessReview(
              principal.id,
              value.matter.id,
              value.review.id,
              identity,
            );
            void pendingCheck.catch(() => undefined);
            await waiting('lock_authorized_document');
            pendingRevoke = operator.setSource(
              {
                ...base(),
                matterId: value.matter.id,
                documentVersionId: value.amendment.documentVersion.id,
                active: false,
                expectedRevision,
              },
              'Synthetic lock operator',
            );
            void pendingRevoke.catch(() => undefined);
            await waiting('workbench.firms WHERE id=$1 FOR UPDATE');
            assert.equal(await operator.getRevision(principal.firmId), expectedRevision);
            await blocker.query('COMMIT');
            active = false;
            assert.deepEqual(await pendingCheck, { allowed: false, reason: 'invalid-snapshot' });
            assert.equal((await pendingRevoke).revision, expectedRevision + 1);
          } finally {
            if (active) await blocker.query('ROLLBACK');
            blocker.release();
            await pendingCheck;
            await pendingRevoke;
          }
        },
      );

      await t.test(
        'a consistently forged review input hash cannot authorize real source bytes',
        async () => {
          const value = await fixture();
          await approve(value);
          const inputDocuments = value.review.inputDocuments.map((input, index) =>
            index === 0 ? { ...input, documentContentSha256: '0'.repeat(64) } : input,
          );
          const forged = createReviewCase(
            {
              id: randomUUID(),
              matterId: value.matter.id,
              title: 'Owned intentionally invalid hash case',
              inputDocuments,
              createdBy: principal.id,
              createdAt: new Date().toISOString(),
            },
            sha256,
          );
          const client = await owner!.connect();
          try {
            await client.query('BEGIN');
            await client.query(
              'INSERT INTO workbench.review_cases(id,matter_id,firm_id,created_by,input_set_sha256,created_at,revision,metadata) VALUES($1,$2,$3,$4,$5,$6,0,$7::jsonb)',
              [
                forged.id,
                value.matter.id,
                principal.firmId,
                principal.id,
                forged.inputSetSha256,
                forged.createdAt,
                JSON.stringify(forged),
              ],
            );
            for (const input of forged.inputDocuments)
              await client.query(
                'INSERT INTO workbench.review_inputs(review_id,matter_id,firm_id,document_version_id,extraction_version_id,document_content_sha256,extraction_text_sha256) VALUES($1,$2,$3,$4,$5,$6,$7)',
                [
                  forged.id,
                  value.matter.id,
                  principal.firmId,
                  input.documentVersionId,
                  input.extractionVersionId,
                  input.documentContentSha256,
                  input.extractionTextSha256,
                ],
              );
            await client.query('COMMIT');
          } catch (error) {
            await client.query('ROLLBACK');
            throw error;
          } finally {
            client.release();
          }
          assert.equal(
            (await checked.assessReview(principal.id, value.matter.id, forged.id, identity))
              .allowed,
            false,
          );
          assert.equal(
            (await checked.assessReview(principal.id, value.matter.id, value.review.id, identity))
              .allowed,
            true,
          );
        },
      );
    } finally {
      await cleanupTestDatabase({
        admin,
        databaseName,
        created,
        pools: [unprivileged, application, owner],
        afterDrop: async () => {
          if (roleCreated) await admin.query(`DROP ROLE ${publicRole}`);
        },
      });
    }
  },
);

test(
  'version-four database upgrades preserve sources and reviews without granting processing',
  { timeout: 30_000 },
  async () => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use the isolated PostgreSQL runner');
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_processing_upgrade_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined;
    let application: pg.Pool | undefined;
    let created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString() });
      const client = await owner.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `CREATE SCHEMA workbench; CREATE TABLE workbench.schema_migrations(version integer PRIMARY KEY,name text NOT NULL,sha256 text NOT NULL,applied_at timestamptz NOT NULL DEFAULT clock_timestamp())`,
        );
        const legacy = [
          { version: 1, name: 'workspace', sql: workspaceMigration },
          { version: 2, name: 'identity', sql: identityMigration },
          { version: 3, name: 'ingestions', sql: ingestionMigration },
          { version: 4, name: 'reviews', sql: reviewMigration },
        ];
        for (const migration of legacy) {
          await client.query(migration.sql);
          await client.query(
            'INSERT INTO workbench.schema_migrations(version,name,sha256) VALUES($1,$2,$3)',
            [migration.version, migration.name, sha256(Buffer.from(migration.sql))],
          );
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      const principal = {
        id: randomUUID(),
        firmId: randomUUID(),
        displayName: 'Owned pre-upgrade solicitor',
      };
      const sources = new WorkbenchRepository(owner);
      await sources.bootstrapDevelopmentIdentity(principal);
      const matter = await sources.createMatter(principal.id, {
        id: randomUUID(),
        reference: 'SYNTHETIC-UPGRADE',
        title: 'Existing owned v4 matter',
        jurisdiction: 'ireland',
      });
      const bytes = Buffer.from('Existing synthetic original Éire 😀.');
      const documentVersion = {
        schemaVersion: 1 as const,
        id: randomUUID(),
        matterId: matter.id,
        contentSha256: sha256(bytes),
        byteLength: bytes.byteLength,
        mediaType: 'text/plain',
        createdAt: new Date().toISOString(),
      };
      const extractionVersion = {
        schemaVersion: 1 as const,
        id: randomUUID(),
        documentVersionId: documentVersion.id,
        documentContentSha256: documentVersion.contentSha256,
        normalizedText: bytes.toString('utf8'),
        textSha256: sha256(bytes),
        textEncoding: 'utf-8' as const,
        extractorId: 'owned-upgrade-fixture',
        extractorVersion: '1',
        configurationSha256: sha256(Buffer.from('{}')),
        createdAt: documentVersion.createdAt,
      };
      const stored = await sources.storeDocument(principal.id, matter.id, {
        documentVersion,
        extractionVersion,
        filename: 'existing-v4.txt',
        warnings: [],
        originalBytes: bytes,
      });
      const review = await new ReviewRepository(owner).create(principal.id, matter.id, {
        title: 'Existing owned v4 review',
        documentIds: [documentVersion.id],
      });
      await migrate(owner);
      await migrate(owner);
      assert.deepEqual(
        await sources.getDocument(principal.id, matter.id, documentVersion.id),
        stored,
      );
      assert.deepEqual(
        await sources.getOriginalBytes(principal.id, matter.id, documentVersion.id),
        new Uint8Array(bytes),
      );
      assert.deepEqual(
        await new ReviewRepository(owner).get(principal.id, matter.id, review.review.id),
        review,
      );
      const registered = await owner.query<{ name: string; sha256: string }>(
        'SELECT name,sha256 FROM workbench.schema_migrations WHERE version=5',
      );
      assert.deepEqual(registered.rows, [
        { name: 'processing', sha256: sha256(Buffer.from(processingMigration)) },
      ]);
      for (const table of [
        'processing_policy_revisions',
        'processing_profile_approvals',
        'matter_processing_grants',
        'source_processing_grants',
        'processing_admin_audit',
      ])
        assert.equal((await owner.query(`SELECT 1 FROM workbench.${table}`)).rowCount, 0);
      assert.equal((await owner.query('SELECT 1 FROM workbench.principals')).rowCount, 1);
      await prepareApplicationRole(owner);
      const appAddress = new URL(address);
      appAddress.username = 'legal_workbench_app';
      application = new pg.Pool({ connectionString: appAddress.toString() });
      const policy = new ProcessingRepository(application);
      assert.equal(await policy.getRevision(principal.firmId), 0);
      assert.equal(
        (await policy.assessReview(principal.id, matter.id, review.review.id, identity)).allowed,
        false,
      );
      assert.equal(
        (await owner.query('SELECT 1 FROM workbench.processing_policy_revisions')).rowCount,
        0,
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [application, owner] });
    }
  },
);
