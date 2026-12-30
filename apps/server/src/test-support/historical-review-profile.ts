import type { Pool } from 'pg';

/** Recreate the pre-profile writer only for one authored PDF in a disposable database.
 * All authority, journal, source-binding and publication SQL still runs normally. */
export function ownedPreProfileReviewPool(pool: Pool, pdfId: string): Pool {
  const address = new URL(pool.options.connectionString ?? '');
  const controller = new URL(process.env.LEGAL_TEST_DATABASE_URL ?? '');
  if (
    !['localhost', '127.0.0.1', '[::1]'].includes(address.hostname) ||
    !/^\/legal_[a-z_]+_[a-f0-9]{32}$/.test(address.pathname) ||
    address.host !== controller.host ||
    controller.pathname !== '/postgres' ||
    !/^\/tmp\/legal-workbench-pg-[A-Za-z0-9]+\/data$/.test(
      process.env.LEGAL_TEST_POSTGRES_DATA_DIRECTORY ?? '',
    )
  )
    throw new Error('The historical writer requires an owned test database.');
  return new Proxy(pool, {
    get(target, property) {
      // Direct queries use the pool's callback-based connection path.
      if (property === 'query') return target.query.bind(target);
      if (property !== 'connect') return Reflect.get(target, property) as unknown;
      return async () => {
        const client = await target.connect();
        return new Proxy(client, {
          get(target, property) {
            if (property !== 'query') return Reflect.get(target, property) as unknown;
            return (query: string, values?: unknown[]) => {
              if (
                query.includes("bool_and((metadata->>'mediaType'=ANY($4::text[])) IS TRUE)") &&
                Array.isArray(values?.[2]) &&
                values[2].includes(pdfId) &&
                Array.isArray(values[3])
              )
                return target.query(query, [
                  ...values.slice(0, 3),
                  [...(values[3] as readonly unknown[]), 'application/pdf'],
                ]);
              return target.query(query, values);
            };
          },
        });
      };
    },
  });
}
