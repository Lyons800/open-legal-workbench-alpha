import { performance } from 'node:perf_hooks';
import { Pool } from 'pg';
import { applicationDatabaseUrl } from '../configuration/application-database.js';
import { inspectDatabasePreflight } from './preflight.js';

const PROBE_BUDGET_MS = 2000;
const CACHE_MS = 1000;

/** API/database snapshot only. Does not contact identity, workers, parsers or providers. */
export class ApiReadiness {
  private readonly pool: Pool;
  private inflight: Promise<boolean> | undefined;
  private controller: AbortController | undefined;
  private cached: { readonly ready: boolean; readonly completedAt: number } | undefined;
  private stopping = false;
  private closing: Promise<void> | undefined;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString: applicationDatabaseUrl(connectionString),
      max: 1,
      connectionTimeoutMillis: 1000,
      statement_timeout: 500,
      query_timeout: 750,
      application_name: 'open-legal-workbench-api-readiness',
    });
    this.pool.on('error', () => {
      // Never disclose database/credential diagnostics; invalidate a previously successful snapshot.
      this.cached = undefined;
    });
  }

  check(): Promise<boolean> {
    if (this.stopping) return Promise.resolve(false);
    if (this.inflight) return this.inflight;
    if (this.cached && performance.now() - this.cached.completedAt < CACHE_MS)
      return Promise.resolve(this.cached.ready);
    const controller = new AbortController();
    this.controller = controller;
    const timer = setTimeout(() => controller.abort(), PROBE_BUDGET_MS);
    this.inflight = inspectDatabasePreflight(this.pool, { signal: controller.signal })
      .then((result) => {
        const ready =
          !this.stopping && !controller.signal.aborted && result.status === 'compatible';
        this.cached = { ready, completedAt: performance.now() };
        return ready;
      })
      .catch(() => false)
      .finally(() => {
        clearTimeout(timer);
        this.controller = undefined;
        this.inflight = undefined;
      });
    return this.inflight;
  }

  /** Refuse readiness immediately; discard any active probe and await owned dependency cleanup. */
  stop(): Promise<void> {
    if (this.closing) return this.closing;
    this.stopping = true;
    this.cached = undefined;
    this.controller?.abort();
    this.closing = (async () => {
      await this.inflight;
      await this.pool.end();
    })();
    return this.closing;
  }
}
