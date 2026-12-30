import { Ajv, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import { ContractValidationError } from './errors.js';
export { ContractValidationError } from './errors.js';
export type { ContractIssue } from './errors.js';
import {
  DocumentVersionSchema,
  ExtractionVersionSchema,
  SourceSpanSchema,
  type DocumentVersion,
  type ExtractionVersion,
  type SourceSpan,
} from './evidence.js';
import {
  workspaceWireSchemas,
  type WorkspaceContractName,
  type WorkspaceContract,
} from './workspace.js';

const ajv = new Ajv({ allErrors: true, strict: true, coerceTypes: false });
// ajv-formats exposes its plugin through the CommonJS module's `default` property.
addFormats.default(ajv);

const documentValidator = ajv.compile<DocumentVersion>(DocumentVersionSchema);
const extractionValidator = ajv.compile<ExtractionVersion>(ExtractionVersionSchema);
const spanValidator = ajv.compile<SourceSpan>(SourceSpanSchema);
ajv.addSchema(Object.values(workspaceWireSchemas));

function assertValid<T>(
  name: string,
  validator: ValidateFunction<T>,
  value: unknown,
): asserts value is T {
  if (!validator(value)) {
    throw new ContractValidationError(name, validator.errors ?? []);
  }
}

export function assertDocumentVersion(value: unknown): asserts value is DocumentVersion {
  assertValid('DocumentVersion', documentValidator, value);
}

export function assertExtractionVersion(value: unknown): asserts value is ExtractionVersion {
  assertValid('ExtractionVersion', extractionValidator, value);
}

export function assertSourceSpan(value: unknown): asserts value is SourceSpan {
  assertValid('SourceSpan', spanValidator, value);
}

export function isDocumentVersion(value: unknown): value is DocumentVersion {
  return documentValidator(value);
}

export function isExtractionVersion(value: unknown): value is ExtractionVersion {
  return extractionValidator(value);
}

export function isSourceSpan(value: unknown): value is SourceSpan {
  return spanValidator(value);
}

export function assertContract<N extends WorkspaceContractName>(
  name: N,
  value: unknown,
): asserts value is WorkspaceContract<N> {
  const schemaId = workspaceWireSchemas[name].$id;
  if (!schemaId) throw new Error('Contract schema is missing its identifier');
  const validator = ajv.getSchema(schemaId);
  if (!validator) throw new Error('Contract validator was not registered');
  assertValid(name, validator, value);
}

export function parseContract<N extends WorkspaceContractName>(
  name: N,
  value: unknown,
): WorkspaceContract<N> {
  assertContract(name, value);
  return value;
}
