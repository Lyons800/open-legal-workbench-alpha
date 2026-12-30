/** Public progress never contains original bytes, worker identities, leases or fencing tokens. */
export interface IngestionJob {
  readonly id: string;
  readonly matterId: string;
  readonly filename: string;
  readonly mediaType: string;
  readonly byteLength: number;
  readonly status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly documentId?: string;
  readonly errorCode?: IngestionErrorCode;
}

export type IngestionErrorCode =
  | 'INVALID_DOCUMENT'
  | 'EXTRACTION_UNAVAILABLE'
  | 'EXTRACTION_TIMEOUT'
  | 'ATTEMPTS_EXHAUSTED'
  | 'ACCESS_REVOKED'
  | 'INTERNAL_ERROR';

/** Trusted worker-only handle. A handle is never sufficient without a fresh database lease check. */
export interface IngestionLease {
  readonly jobId: string;
  readonly workerId: string;
  readonly fence: number;
}

export interface IngestionPayload {
  readonly bytes: Uint8Array;
  readonly mediaType: string;
}

export interface ExtractedDocument {
  readonly normalizedText: string;
  readonly warnings: readonly string[];
  readonly extractorId: string;
  readonly extractorVersion: string;
}

export interface IngestionWorkerStore<Result = ExtractedDocument, Failure = IngestionErrorCode> {
  claim(workerId: string, leaseMs: number): Promise<IngestionLease | null>;
  loadPayload(lease: IngestionLease): Promise<IngestionPayload | null>;
  heartbeat(lease: IngestionLease, leaseMs: number): Promise<boolean>;
  complete(lease: IngestionLease, result: Result): Promise<boolean>;
  fail(lease: IngestionLease, code: Failure, retryable: boolean): Promise<boolean>;
}
