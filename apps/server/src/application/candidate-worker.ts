import type {
  CandidateOutput,
  CandidateFailureCode,
  CandidateProfile,
  CandidateWork,
  CandidateWorkerStore,
} from './candidateports.js';

export type CandidateAdapter = (
  work: CandidateWork,
  profile: CandidateProfile,
  signal: AbortSignal,
) => Promise<CandidateOutput>;

export class CandidatePreparationFailure extends Error {
  override readonly name = 'CandidatePreparationFailure';
  constructor(
    readonly code: CandidateFailureCode,
    readonly retryable: boolean,
  ) {
    super(code);
  }
}

/** One fenced preparation at a time; no inference or identity-provider credentials. */
export class CandidatePreparationWorker {
  private active = false;
  private readonly profile: CandidateProfile;
  private readonly leaseMs: number;
  private readonly heartbeatMs: number;
  private stopping = false;
  private controller: AbortController | undefined;
  constructor(
    private readonly options: {
      readonly store: CandidateWorkerStore;
      readonly profile: CandidateProfile;
      readonly prepare: CandidateAdapter;
      readonly workerId: string;
      readonly leaseMs?: number;
      readonly heartbeatMs?: number;
    },
  ) {
    this.profile = Object.freeze({ ...options.profile });
    this.leaseMs = options.leaseMs ?? 30_000;
    this.heartbeatMs = options.heartbeatMs ?? Math.floor(this.leaseMs / 3);
    if (
      !options.workerId ||
      !Number.isSafeInteger(this.leaseMs) ||
      this.leaseMs < 100 ||
      this.leaseMs > 300_000 ||
      !Number.isSafeInteger(this.heartbeatMs) ||
      this.heartbeatMs < 25 ||
      this.heartbeatMs > this.leaseMs / 2
    )
      throw new Error('Invalid candidate lease configuration.');
  }

  /** Shutdown aborts the owned adapter, whose promise settles only after complete cleanup. */
  stop(): void {
    this.stopping = true;
    this.controller?.abort();
  }

  async tick(): Promise<boolean> {
    if (this.active) throw new Error('This candidate worker already has active preparation.');
    if (this.stopping) return false;
    this.active = true;
    try {
      const { store, workerId, prepare } = this.options;
      const profile = this.profile;
      const lease = await store.claim(workerId, this.leaseMs, profile);
      if (!lease) return false;
      const controller = new AbortController();
      this.controller = controller;
      if (this.stopping) controller.abort();
      let busy = false;
      let heartbeat = Promise.resolve();
      const timer = setInterval(() => {
        if (busy || controller.signal.aborted) return;
        busy = true;
        heartbeat = store
          .heartbeat(lease, this.leaseMs, profile)
          .then((valid) => {
            if (!valid) controller.abort();
          })
          .catch(() => {
            controller.abort();
          })
          .finally(() => {
            busy = false;
          });
      }, this.heartbeatMs);
      timer.unref();
      try {
        const work = await store.load(lease, profile);
        if (!work || controller.signal.aborted) return true;
        if (!work.produced) {
          let output: CandidateOutput;
          try {
            output = await prepare(work, profile, controller.signal);
          } catch (error) {
            if (!controller.signal.aborted)
              await store.fail(
                lease,
                profile,
                error instanceof CandidatePreparationFailure ? error.code : 'PREPARATION_FAILED',
                error instanceof CandidatePreparationFailure ? error.retryable : true,
              );
            return true;
          }
          // A heartbeat failure after bytes are prepared cannot publish or stage them.
          await heartbeat;
          if (controller.signal.aborted || !(await store.recordProduced(lease, profile, output)))
            return true;
        }
        await heartbeat;
        if (!controller.signal.aborted) await store.publish(lease, profile);
        return true;
      } finally {
        clearInterval(timer);
        await heartbeat;
        this.controller = undefined;
      }
    } finally {
      this.active = false;
    }
  }
}
