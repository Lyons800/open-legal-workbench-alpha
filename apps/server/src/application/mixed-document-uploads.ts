import { createHash } from 'node:crypto';
import type { UploadDocumentInputV2, WorkspaceContract } from '@open-legal-workbench/contracts';
import {
  documentUploadArgumentsIdentity,
  type DocumentUploadArguments,
} from './document-upload-identity.js';
import type { MixedDocumentReadPort } from './mixed-document-readports.js';

export class DocumentUploadUnavailable extends Error {
  override readonly name = 'DocumentUploadUnavailable';
  constructor() {
    super('Requested document intake is unavailable');
  }
}
export interface DocumentUploadOperationInput {
  readonly operationId: string;
  readonly arguments: DocumentUploadArguments;
  readonly originalBytes: Uint8Array;
}
export interface DocumentUploadOperationReceipt {
  readonly operationId: string;
  readonly jobId: string;
  readonly replay: boolean;
}
export interface DocumentUploadOperationStore {
  submit(
    actor: string,
    matter: string,
    input: DocumentUploadOperationInput,
  ): Promise<DocumentUploadOperationReceipt>;
  reconcile(
    actor: string,
    matter: string,
    operationId: string,
  ): Promise<DocumentUploadOperationReceipt | null>;
}

export class MixedDocumentUploadInputError extends Error {}

const envelope = { schemaVersion: 2, profile: 'mixed-docx-txt-pdf-v1' } as const;
export class MixedDocumentUploads {
  constructor(
    private readonly operations: DocumentUploadOperationStore,
    private readonly reader: Pick<MixedDocumentReadPort, 'ingestion'>,
  ) {}

  async submit(
    actor: string,
    matter: string,
    input: UploadDocumentInputV2,
  ): Promise<WorkspaceContract<'ingestion-response-v2'>> {
    const bytes = Buffer.from(input.contentBase64, 'base64');
    if (bytes.toString('base64') !== input.contentBase64) throw new MixedDocumentUploadInputError();
    let args: Readonly<DocumentUploadArguments>;
    try {
      args = documentUploadArgumentsIdentity({
        ...envelope,
        intakeProfile: input.intakeProfile,
        filename: input.filename,
        mediaType: input.mediaType,
        contentSha256: createHash('sha256').update(bytes).digest('hex'),
        byteLength: bytes.length,
        configurationSha256:
          input.intakeProfile === 'native-pdf-intake-v1' ? input.configurationSha256 : null,
      }).arguments;
    } catch (error) {
      if (error instanceof TypeError) throw new MixedDocumentUploadInputError();
      throw error;
    }
    const principalId = actor.toLowerCase();
    const matterId = matter.toLowerCase();
    const receipt = await this.operations.submit(principalId, matterId, {
      operationId: input.operationId.toLowerCase(),
      arguments: args,
      originalBytes: bytes,
    });
    return {
      ...envelope,
      operationId: receipt.operationId,
      replay: receipt.replay,
      job: await this.reader.ingestion(principalId, matterId, receipt.jobId),
    };
  }

  async reconcile(
    actor: string,
    matter: string,
    id: string,
  ): Promise<WorkspaceContract<'ingestion-operation-response-v2'>> {
    const principalId = actor.toLowerCase();
    const matterId = matter.toLowerCase();
    const operationId = id.toLowerCase();
    const receipt = await this.operations.reconcile(principalId, matterId, operationId);
    return {
      ...envelope,
      matterId,
      operationId,
      outcome: receipt
        ? { kind: 'staged', job: await this.reader.ingestion(principalId, matterId, receipt.jobId) }
        : { kind: 'not-staged' },
    };
  }
}
