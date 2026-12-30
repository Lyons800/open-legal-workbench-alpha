import type { ConfiguredProcessor } from '../processing-configuration.js';
import type { ModelReviewLease } from './model-reviewports.js';

export interface ReceiptValidationStore<Input, Draft> {
  claimValidation(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ): Promise<ModelReviewLease | null>;
  loadValidation(lease: ModelReviewLease, profile: ConfiguredProcessor): Promise<Input | null>;
  heartbeat(
    lease: ModelReviewLease,
    leaseMs: number,
    profile: ConfiguredProcessor,
  ): Promise<boolean>;
  publish(lease: ModelReviewLease, profile: ConfiguredProcessor, draft: Draft): Promise<unknown>;
}

/** Resumes durable receipts. This worker has no inference transport or credential capability. */
export class ReceiptValidationWorker<Input, Draft, Code extends string> {
  private active = false;
  private readonly leaseMs: number;
  private readonly heartbeatMs: number;
  constructor(
    private readonly options: {
      readonly store: ReceiptValidationStore<Input, Draft>;
      readonly decodeReceipt: (input: Input) => Draft;
      readonly failureCode: (error: unknown) => Code | undefined;
      readonly failValidation: (
        lease: ModelReviewLease,
        profile: ConfiguredProcessor,
        code: Code,
      ) => Promise<boolean>;
      readonly profiles: readonly ConfiguredProcessor[];
      readonly workerId: string;
      readonly leaseMs?: number;
      readonly heartbeatMs?: number;
    },
  ) {
    this.leaseMs = options.leaseMs ?? 30000;
    this.heartbeatMs = options.heartbeatMs ?? Math.floor(this.leaseMs / 3);
    if (
      !options.workerId ||
      !Number.isSafeInteger(this.leaseMs) ||
      this.leaseMs < 100 ||
      this.leaseMs > 300000 ||
      !Number.isSafeInteger(this.heartbeatMs) ||
      this.heartbeatMs < 25 ||
      this.heartbeatMs > this.leaseMs / 2
    )
      throw new Error('Invalid receipt validation lease configuration.');
  }

  async tick(): Promise<boolean> {
    if (this.active) throw new Error('This worker already has active validation.');
    this.active = true;
    try {
      const { store, profiles, workerId, decodeReceipt } = this.options;
      const lease = await store.claimValidation(workerId, this.leaseMs, profiles);
      if (!lease) return false;
      const profile = profiles.find(
        (item) =>
          item.id === lease.profileId && item.configurationSha256 === lease.configurationSha256,
      );
      if (!profile) return true; // Claim owns terminal cleanup for unavailable pinned configuration.
      let leaseLost = false;
      let busy = false;
      let heartbeat = Promise.resolve();
      const timer = setInterval(() => {
        if (busy || leaseLost) return;
        busy = true;
        heartbeat = store
          .heartbeat(lease, this.leaseMs, profile)
          .then((valid) => {
            if (!valid) leaseLost = true;
          })
          .catch(() => {
            leaseLost = true;
          })
          .finally(() => {
            busy = false;
          });
      }, this.heartbeatMs);
      timer.unref();
      try {
        const input = await store.loadValidation(lease, profile);
        if (!input || leaseLost) return true;
        try {
          const draft = decodeReceipt(input);
          if (!leaseLost) await store.publish(lease, profile, draft);
        } catch (error) {
          // Only deterministic protocol/evidence rejection is terminal. An unknown database
          // acknowledgement must be reconciled from the publication receipt after lease expiry.
          if (leaseLost) return true;
          const code = this.options.failureCode(error);
          if (code !== undefined) await this.options.failValidation(lease, profile, code);
          else throw error;
        }
        return true;
      } finally {
        clearInterval(timer);
        await heartbeat;
      }
    } finally {
      this.active = false;
    }
  }
}
