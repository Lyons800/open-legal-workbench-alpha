import { setTimeout as delay } from 'node:timers/promises';
import type { Pool } from 'pg';

const ownedDatabase = /^(?:legal_[a-z_]+|identity_test|role_test)_[a-f0-9]{32}$/;

/** Test-only capability check: never treat an arbitrary loopback development database as disposable. */
export async function assertIsolatedTestAdmin(admin: Pool): Promise<void> {
  const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
  const directory = process.env.LEGAL_TEST_POSTGRES_DATA_DIRECTORY;
  let address: URL;
  try {
    address = new URL(connectionString ?? '');
  } catch {
    throw new Error('Use the isolated PostgreSQL test runner.');
  }
  if (
    !['postgres:', 'postgresql:'].includes(address.protocol) ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname) ||
    address.pathname !== '/postgres' ||
    admin.options.connectionString !== connectionString ||
    !directory ||
    !/^\/tmp\/legal-workbench-pg-[A-Za-z0-9]+\/data$/.test(directory)
  )
    throw new Error('Refusing an unverified PostgreSQL test administration connection.');
  const result = await admin.query<{ database: string; directory: string }>(
    "SELECT current_database() AS database, current_setting('data_directory') AS directory",
  );
  if (result.rows[0]?.database !== 'postgres' || result.rows[0].directory !== directory)
    throw new Error('The administration connection does not belong to this isolated test cluster.');
}

export interface TestDatabaseCleanup {
  readonly admin: Pool;
  readonly databaseName: string;
  /** Set only after this suite's CREATE DATABASE has succeeded. */
  readonly created: boolean;
  readonly pools: readonly (Pool | undefined)[];
  /** Suite-owned role cleanup runs only after successful database cleanup, while admin is open. */
  readonly afterDrop?: () => Promise<unknown>;
  readonly timeoutMs?: number;
}

/** Drain only the suite's generated database. Never terminate sessions or force a database drop. */
export async function cleanupTestDatabase(options: TestDatabaseCleanup): Promise<void> {
  const { admin, databaseName, created, afterDrop, timeoutMs = 5000 } = options;
  try {
    if (
      !ownedDatabase.test(databaseName) ||
      databaseName.length > 63 ||
      !Number.isSafeInteger(timeoutMs) ||
      timeoutMs < 20 ||
      timeoutMs > 30_000
    )
      throw new Error('Refusing an unverified test database name or cleanup deadline.');
    await assertIsolatedTestAdmin(admin);
    const closed = await Promise.allSettled(
      [...new Set(options.pools.filter((pool): pool is Pool => pool !== undefined))].map((pool) =>
        pool.end(),
      ),
    );
    const failures = closed.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (failures.length)
      throw new AggregateError(
        failures.map((failure): unknown => failure.reason),
        'Test database pools did not close.',
      );
    if (created) {
      // pg-pool.end() can resolve before asynchronous client socket closes are observed by PostgreSQL.
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const remaining = await admin.query<{ count: number }>(
          'SELECT count(*)::integer AS count FROM pg_stat_activity WHERE datname=$1',
          [databaseName],
        );
        if (remaining.rows[0]?.count === 0) break;
        if (Date.now() >= deadline)
          throw new Error(
            'Owned test database still has active connections; refusing to terminate them.',
          );
        await delay(Math.min(10, Math.max(1, deadline - Date.now())));
      }
      await admin.query(`DROP DATABASE ${databaseName}`);
    }
    await afterDrop?.();
  } finally {
    await admin.end();
  }
}
