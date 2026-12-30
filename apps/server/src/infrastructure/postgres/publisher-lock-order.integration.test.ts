import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { FirmCriteriaConflict } from '../../application/firm-criteriaports.js';
import { prepareApplicationRole } from './application-role.js';
import { IdentityRepository } from './identity-repository.js';
import { LibraryPublisherRepository } from './library-publisher-repository.js';
import { migrate } from './migrate.js';
import { WorkbenchRepository } from './repository.js';

/** Wait for an observed PostgreSQL wait edge, never an assumed scheduling delay. */
async function waitFor(check: () => Promise<boolean>, label: string) {
  const deadline = Date.now() + 10_000;
  while (!(await check()))
    if (Date.now() >= deadline) throw new Error(`Missing owned lock barrier: ${label}`);
}
const outcome = <T>(promise: Promise<T>) =>
  promise.then(
    (value) => ({ status: 'fulfilled' as const, value }),
    (reason: unknown) => ({ status: 'rejected' as const, reason }),
  );

test(
  'publisher policy changes and authorized matter reads do not invert firm/principal locks',
  { timeout: 60_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_publisher_locks_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined,
      app: pg.Pool | undefined,
      created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString() });
      await migrate(owner);
      await prepareApplicationRole(owner);
      address.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: address.toString(), max: 4 });
      const identity = new IdentityRepository(owner);
      const actor = await identity.provisionPrincipal(
        {
          id: randomUUID(),
          firmId: randomUUID(),
          displayName: 'Owned publisher lock fixture',
          createFirm: true,
        },
        'Owned lock fixture',
      );
      const other = await identity.provisionPrincipal(
        {
          id: randomUUID(),
          firmId: actor.firmId,
          displayName: 'Owned other same-firm principal',
          createFirm: false,
        },
        'Owned lock fixture',
      );
      const matter = await new WorkbenchRepository(app).createMatter(actor.id, {
        id: randomUUID(),
        reference: 'LOCKS',
        title: 'Owned publisher lock fixture',
        jurisdiction: 'ireland',
      });

      for (const active of [true, false])
        await t.test(
          `${active ? 'grant' : 'revocation'} finishes while an authorized reader holds the firm lock`,
          async () => {
            const readerReady = Promise.withResolvers<void>();
            const startRead = Promise.withResolvers<void>();
            const startOperator = Promise.withResolvers<void>();
            const resumeOperator = Promise.withResolvers<void>();
            let readerPid = 0,
              operatorPid = 0,
              principalLocked = false;
            const readerPool = new Proxy(app!, {
              get(target, key) {
                if (key !== 'connect') return Reflect.get(target, key) as unknown;
                return async () => {
                  const client = await target.connect();
                  readerPid = (
                    await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')
                  ).rows[0]!.pid;
                  return new Proxy(client, {
                    get(target, key) {
                      if (key !== 'query') return Reflect.get(target, key) as unknown;
                      return async (text: string, values?: unknown[]) => {
                        if (text.includes('workbench.lock_authorized_matter(')) {
                          // Run after transaction setup, immediately before the authority query.
                          // Reproduce the authority function's firm-before-target-principal cut.
                          // This real helper holds the shared firm row via a DIFFERENT principal;
                          // it cannot pre-lock or authorize this reader's target principal/matter.
                          await target.query('SELECT workbench.lock_active_principal($1)', [
                            other.id,
                          ]);
                          readerReady.resolve();
                          await startRead.promise;
                        }
                        return target.query(text, values);
                      };
                    },
                  });
                };
              },
            });
            const operatorPool = new Proxy(owner!, {
              get(target, key) {
                if (key !== 'connect') return Reflect.get(target, key) as unknown;
                return async () => {
                  const client = await target.connect();
                  operatorPid = (
                    await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')
                  ).rows[0]!.pid;
                  return new Proxy(client, {
                    get(target, key) {
                      if (key !== 'query') return Reflect.get(target, key) as unknown;
                      return async (text: string, values?: unknown[]) => {
                        const authority =
                          text.includes('workbench.principals') && text.includes('FOR UPDATE');
                        if (authority) startOperator.resolve();
                        const result = await target.query(text, values);
                        if (authority) {
                          principalLocked = true;
                          await resumeOperator.promise;
                        }
                        return result;
                      };
                    },
                  });
                };
              },
            });
            const blockedBy = async (waiter: number, blocker: number) => {
              const result = await owner!.query<{ blocked: boolean }>(
                'SELECT $2::integer=ANY(pg_blocking_pids($1)) AS blocked',
                [waiter, blocker],
              );
              return result.rows[0]!.blocked;
            };
            const reading = outcome(
              new WorkbenchRepository(readerPool).matterHome(actor.id, matter.id),
            );
            let changing:
              ReturnType<typeof outcome<{ revision: number; active: boolean }>> | undefined;
            try {
              await readerReady.promise;
              changing = outcome(
                new LibraryPublisherRepository(operatorPool).setPublisher(
                  {
                    firmId: actor.firmId,
                    principalId: actor.id,
                    active,
                    expectedRevision: active ? 0 : 1,
                  },
                  'Owned concurrent publisher change',
                ),
              );
              await startOperator.promise;
              await waitFor(
                async () => principalLocked || (await blockedBy(operatorPid, readerPid)),
                'operator owns principal or waits on reader firm',
              );
              startRead.resolve();
              if (principalLocked) {
                // The reader really waits for the operator's principal lock. The operator's firm
                // SHARE remains compatible with the reader, so it can finish and release authority.
                await waitFor(
                  () => blockedBy(readerPid, operatorPid),
                  'reader waits on operator principal',
                );
                resumeOperator.resolve();
              } else {
                // Against the historical joined UPDATE this closes the actual two-session cycle.
                // PostgreSQL aborts one participant, so the assertions below fail without retries.
                await Promise.race([reading, changing]);
                resumeOperator.resolve();
              }
              const [read, change] = await Promise.all([reading, changing]);
              assert.equal(read.status, 'fulfilled', JSON.stringify(read));
              assert.equal(change.status, 'fulfilled', JSON.stringify(change));
              if (read.status === 'fulfilled') assert.equal(read.value?.matter.id, matter.id);
              if (change.status === 'fulfilled')
                assert.deepEqual(change.value, { revision: active ? 1 : 2, active });
            } finally {
              startRead.resolve();
              resumeOperator.resolve();
              await Promise.all([reading, ...(changing ? [changing] : [])]);
            }
          },
        );
      await t.test(
        'competing first publisher grants retain revision CAS and one audit event',
        async () => {
          const publishers = new LibraryPublisherRepository(owner!);
          const command = {
            firmId: actor.firmId,
            principalId: other.id,
            active: true,
            expectedRevision: 0,
          };
          const changes = await Promise.allSettled([
            publishers.setPublisher(command, 'Owned first grant A'),
            publishers.setPublisher(command, 'Owned first grant B'),
          ]);
          assert.equal(changes.filter((result) => result.status === 'fulfilled').length, 1);
          const rejected = changes.find((result) => result.status === 'rejected');
          assert.ok(
            rejected?.status === 'rejected' && rejected.reason instanceof FirmCriteriaConflict,
          );
          assert.deepEqual(await publishers.getPublisher(other.id), { revision: 1, active: true });
          const audit = await owner!.query<{ count: number }>(
            'SELECT count(*)::integer AS count FROM workbench.criteria_library_publisher_audit WHERE principal_id=$1',
            [other.id],
          );
          assert.equal(audit.rows[0]!.count, 1);
        },
      );
      await t.test(
        'inactive principal or firm cannot be granted authority but remains explicitly revocable',
        async () => {
          const publishers = new LibraryPublisherRepository(owner!);
          await identity.setPrincipalActive(other.id, false, 'Owned principal deactivation');
          const principal = { firmId: actor.firmId, principalId: other.id, expectedRevision: 1 };
          await assert.rejects(
            publishers.setPublisher({ ...principal, active: true }, 'Owned denied grant'),
            /Publisher principal unavailable/,
          );
          assert.deepEqual(
            await publishers.setPublisher(
              { ...principal, active: false },
              'Owned inactive-principal revocation',
            ),
            { revision: 2, active: false },
          );
          await identity.setFirmActive(actor.firmId, false, 'Owned firm deactivation');
          const firm = { firmId: actor.firmId, principalId: actor.id, expectedRevision: 2 };
          await assert.rejects(
            publishers.setPublisher({ ...firm, active: true }, 'Owned denied grant'),
            /Publisher principal unavailable/,
          );
          assert.deepEqual(
            await publishers.setPublisher(
              { ...firm, active: false },
              'Owned inactive-firm revocation',
            ),
            { revision: 3, active: false },
          );
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
