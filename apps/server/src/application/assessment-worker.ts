import type { ConfiguredProcessor } from '../processing-configuration.js';
import { AssessmentValidationError } from '../modules/model-review/index.js';
import {
  AssessmentProtocolError,
  type AssessmentReceiptDecoder,
  type AssessmentValidationStore,
  type AssessmentValidationInput,
  type AssessmentDraft,
  type AssessmentFailureCode,
} from './assessmentports.js';
import { ReceiptValidationWorker } from './receipt-validation-worker.js';

/** Existing review-case receipt validation keeps its original protocol and failure semantics. */
export class AssessmentValidationWorker extends ReceiptValidationWorker<
  AssessmentValidationInput,
  AssessmentDraft,
  AssessmentFailureCode
> {
  constructor(options: {
    readonly store: AssessmentValidationStore;
    readonly decodeReceipt: AssessmentReceiptDecoder;
    readonly profiles: readonly ConfiguredProcessor[];
    readonly workerId: string;
    readonly leaseMs?: number;
    readonly heartbeatMs?: number;
  }) {
    super({
      ...options,
      failValidation: (lease, profile, code) => options.store.failValidation(lease, profile, code),
      failureCode: (error) =>
        error instanceof AssessmentProtocolError
          ? error.code
          : error instanceof AssessmentValidationError
            ? error.code === 'INVALID_EVIDENCE'
              ? 'INVALID_EVIDENCE'
              : 'INVALID_ASSESSMENT'
            : undefined,
    });
  }
}
