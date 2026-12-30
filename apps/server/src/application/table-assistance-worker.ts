import type { TableAssistanceRunStatus } from '@open-legal-workbench/contracts';
import type { ConfiguredProcessor } from '../processing-configuration.js';
import { TableAssistanceDomainError } from '../modules/table-assistance/index.js';
import { AssessmentProtocolError } from './assessmentports.js';
import { ReceiptValidationWorker } from './receipt-validation-worker.js';
import {
  TableAssistanceError,
  type TableAssistanceDraft,
  type TableAssistanceReceiptDecoder,
  type TableAssistanceValidationInput,
  type TableAssistanceWorkerStore,
} from './table-assistanceports.js';

type Failure = NonNullable<TableAssistanceRunStatus['errorCode']>;

/** Validates durable receipts without an inference transport or credential capability. */
export class TableAssistanceValidationWorker extends ReceiptValidationWorker<
  TableAssistanceValidationInput,
  TableAssistanceDraft,
  Failure
> {
  constructor(options: {
    readonly store: TableAssistanceWorkerStore;
    readonly decodeReceipt: TableAssistanceReceiptDecoder;
    readonly profiles: readonly ConfiguredProcessor[];
    readonly workerId: string;
    readonly leaseMs?: number;
    readonly heartbeatMs?: number;
  }) {
    super({
      ...options,
      failValidation: (lease, _profile, code) => options.store.fail(lease, code),
      failureCode: (error): Failure | undefined => {
        if (error instanceof TableAssistanceDomainError)
          return error.code === 'INVALID_EVIDENCE' ? 'INVALID_EVIDENCE' : 'INVALID_RESULT';
        if (error instanceof TableAssistanceError)
          return error.code === 'PROCESSOR_UNAVAILABLE'
            ? 'PROCESSOR_UNAVAILABLE'
            : 'INVALID_RESULT';
        if (error instanceof AssessmentProtocolError)
          return error.code === 'INVALID_ASSESSMENT' ? 'INVALID_RESULT' : error.code;
        return undefined;
      },
    });
  }
}
