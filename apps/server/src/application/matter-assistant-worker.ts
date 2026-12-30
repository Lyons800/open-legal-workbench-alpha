import type { MatterAssistantRunStatus } from '@open-legal-workbench/contracts';
import type { ConfiguredProcessor } from '../processing-configuration.js';
import {
  MatterAssistantDomainError,
  MatterConversationDomainError,
} from '../modules/matter-assistant/index.js';
import { AssessmentProtocolError } from './assessmentports.js';
import { ReceiptValidationWorker } from './receipt-validation-worker.js';
import {
  MatterAssistantError,
  type MatterAssistantDraft,
  type MatterAssistantReceiptDecoder,
  type MatterAssistantValidationInput,
  type MatterAssistantWorkerStore,
} from './matter-assistantports.js';

type Failure = NonNullable<MatterAssistantRunStatus['errorCode']>;

/** Validates durable receipts without an inference transport or credential capability. */
export class MatterAssistantValidationWorker extends ReceiptValidationWorker<
  MatterAssistantValidationInput,
  MatterAssistantDraft,
  Failure
> {
  constructor(options: {
    readonly store: MatterAssistantWorkerStore;
    readonly decodeReceipt: MatterAssistantReceiptDecoder;
    readonly profiles: readonly ConfiguredProcessor[];
    readonly workerId: string;
    readonly leaseMs?: number;
    readonly heartbeatMs?: number;
  }) {
    super({
      ...options,
      failValidation: (lease, _profile, code) => options.store.fail(lease, code),
      failureCode: (error): Failure | undefined => {
        if (error instanceof MatterConversationDomainError)
          return error.code === 'INVALID_CONVERSATION_EVIDENCE'
            ? 'INVALID_EVIDENCE'
            : 'INVALID_RESULT';
        if (error instanceof MatterAssistantDomainError)
          return error.code === 'INVALID_EVIDENCE' ? 'INVALID_EVIDENCE' : 'INVALID_RESULT';
        if (error instanceof MatterAssistantError)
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
