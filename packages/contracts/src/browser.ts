/** CSP-safe interpreter: importing this entry never imports Ajv's runtime compiler. */
import { FormatRegistry, Kind, TypeRegistry, type TSchema } from '@sinclair/typebox';
import { Check } from '@sinclair/typebox/value';
import { Errors, ValueErrorType } from '@sinclair/typebox/errors';
import { fullFormats } from 'ajv-formats/dist/formats.js';
import { ContractValidationError } from './errors.js';
import {
  wireSchemas as evidenceWireSchemas,
  type DocumentVersion,
  type ExtractionVersion,
  type SourceSpan,
} from './evidence.js';
import {
  workspaceWireSchemas,
  type WorkspaceContractName,
  type WorkspaceContract,
} from './workspace.js';

export { ContractValidationError } from './errors.js';
export type { ContractIssue } from './errors.js';
export { DocumentVersionSchema, ExtractionVersionSchema, SourceSpanSchema } from './evidence.js';
export type { DocumentVersion, ExtractionVersion, SourceSpan } from './evidence.js';
export * from './workspace.js';
export * from './extraction-fidelity.js';
export * from './reviews.js';
export * from './edit-proposals.js';
export * from './proposal-source-binding.js';
export * from './document-candidates.js';
export * from './document-candidate-comparisons.js';
export * from './model-review.js';
export * from './assessments.js';
export * from './assessment-workspace.js';
export * from './tasks.js';
export * from './review-tables.js';
export * from './firm-criteria.js';
export * from './published-review-tables.js';
export * from './table-assistance.js';
export * from './table-assistance-batches.js';
export const wireSchemas = Object.freeze({ ...evidenceWireSchemas, ...workspaceWireSchemas });

function formatValidator(definition: unknown): (value: string) => boolean {
  if (definition instanceof RegExp) return (value) => definition.test(value);
  if (typeof definition === 'object' && definition !== null && 'validate' in definition) {
    return formatValidator(definition.validate);
  }
  if (typeof definition === 'function') {
    const validate = definition as (value: string) => unknown;
    return (value) => Boolean(validate(value));
  }
  throw new Error('Unsupported contract format definition');
}

// Import the format functions directly: the ajv-formats plugin entry imports Ajv code generation.
FormatRegistry.Set('uuid', formatValidator(fullFormats.uuid));
FormatRegistry.Set('date-time', formatValidator(fullFormats['date-time']));
FormatRegistry.Set('date', formatValidator(fullFormats.date));

const stringKind = 'OpenLegalJsonSchemaString';
TypeRegistry.Set(stringKind, (definition, value) => {
  const schema = definition as TSchema;
  if (typeof value !== 'string') return false;
  // TypeBox's built-in string checker counts UTF-16 units; JSON Schema/Ajv count code points.
  if (schema.minLength !== undefined || schema.maxLength !== undefined) {
    let length = 0;
    for (let index = 0; index < value.length; index++) {
      if ((value.codePointAt(index) ?? 0) > 0xffff) index++;
      length++;
    }
    if (typeof schema.minLength === 'number' && length < schema.minLength) return false;
    if (typeof schema.maxLength === 'number' && length > schema.maxLength) return false;
  }
  if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern, 'u').test(value))
    return false;
  if (typeof schema.format === 'string') return FormatRegistry.Get(schema.format)?.(value) ?? false;
  return true;
});

function interpreterView(value: unknown): unknown {
  if (Array.isArray(value)) return (value as unknown[]).map(interpreterView);
  if (typeof value !== 'object' || value === null) return value;
  const copy = { ...value } as Record<PropertyKey, unknown>;
  for (const key of Reflect.ownKeys(copy)) copy[key] = interpreterView(copy[key]);
  if (copy[Kind] === 'String') copy[Kind] = stringKind;
  return copy;
}

// Derive views from canonical schemas without changing the wire schemas or their reference IDs.
const interpreted = Object.fromEntries(
  Object.entries(wireSchemas).map(([name, schema]) => [name, interpreterView(schema) as TSchema]),
);
const references = Object.values(interpreted);

function assertValid(name: string, schema: TSchema, value: unknown): void {
  if (!Check(schema, references, value)) {
    throw new ContractValidationError(
      name,
      [...Errors(schema, references, value)].map((issue) => ({
        path: issue.path,
        keyword: ValueErrorType[issue.type] ?? 'invalid',
        message: 'Invalid value',
      })),
    );
  }
}

export function assertContract<N extends WorkspaceContractName>(
  name: N,
  value: unknown,
): asserts value is WorkspaceContract<N> {
  const schema = interpreted[name];
  if (!schema) throw new Error('Contract validator was not registered');
  assertValid(name, schema, value);
}
export function parseContract<N extends WorkspaceContractName>(
  name: N,
  value: unknown,
): WorkspaceContract<N> {
  assertContract(name, value);
  return value;
}
export function assertDocumentVersion(value: unknown): asserts value is DocumentVersion {
  assertValid('DocumentVersion', interpreted['document-version']!, value);
}
export function assertExtractionVersion(value: unknown): asserts value is ExtractionVersion {
  assertValid('ExtractionVersion', interpreted['extraction-version']!, value);
}
export function assertSourceSpan(value: unknown): asserts value is SourceSpan {
  assertValid('SourceSpan', interpreted['source-span']!, value);
}
export function isDocumentVersion(value: unknown): value is DocumentVersion {
  return Check(interpreted['document-version']!, references, value);
}
export function isExtractionVersion(value: unknown): value is ExtractionVersion {
  return Check(interpreted['extraction-version']!, references, value);
}
export function isSourceSpan(value: unknown): value is SourceSpan {
  return Check(interpreted['source-span']!, references, value);
}

export * from './source-search.js';

export * from './matter-evidence-notes.js';
export * from './matter-conversation-notes.js';

export * from './pdf-page-map.js';

export * from './documents-v2.js';
