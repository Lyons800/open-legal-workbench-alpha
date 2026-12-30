import type {
  CreatePublishedReviewTableInput,
  FirmCriteriaVersion,
  PublishedReviewTableMutation,
  ReviewInputDocument,
  ReviewTableInputList,
} from '@open-legal-workbench/contracts';
import { canonical, equalJson, validateTable } from '../tables/model.ts';

export type PublishedTableCommand = {
  kind: 'published-table';
  matterId: string;
  source: FirmCriteriaVersion;
  input: CreatePublishedReviewTableInput;
};
export type PublishedTableDraft = {
  key: string;
  matterId: string;
  title: string;
  inputDocuments: ReviewInputDocument[];
};
const invalid = (): never => {
  throw new Error(
    'The selected documents or saved table could not be verified. Refresh before continuing.',
  );
};
export const orderedInputs = (inputs: readonly ReviewInputDocument[]) =>
  [...inputs].sort((a, b) => a.documentVersionId.localeCompare(b.documentVersionId));

/** Metadata is disclosed only after the list's matter and every document relation agree. */
export function validateTableInputs(list: ReviewTableInputList, matterId: string) {
  if (
    list.matterId !== matterId ||
    (list.hasMore && list.items.length !== list.limit) ||
    new Set(list.items.map(({ document }) => document.id)).size !== list.items.length ||
    new Set(list.items.map(({ input }) => input.extractionVersionId)).size !== list.items.length ||
    list.items.some(
      ({ document, input }) =>
        document.matterId !== matterId || document.id !== input.documentVersionId,
    )
  )
    invalid();
}

export function selectedInputsAvailable(
  selected: readonly ReviewInputDocument[],
  list: ReviewTableInputList,
) {
  return selected.every((input) => list.items.some((item) => equalJson(item.input, input)));
}

async function digest(value: unknown) {
  const bytes = new TextEncoder().encode(canonical(value));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

/** An acknowledgement must bind both receipts, the adopted content and the exact source manifest. */
export async function validatePublishedTable(
  result: PublishedReviewTableMutation,
  command: PublishedTableCommand,
  firmId: string,
  principalId: string,
) {
  const { input, source, matterId } = command;
  const { table: detail, origin, receipt, criteriaReceipt } = result;
  const { table, criteriaVersion: local } = detail;
  validateTable(detail, matterId, input.tableId);
  if (
    source.itemId !== input.itemId ||
    source.version !== input.itemVersion ||
    source.sha256 !== input.itemSha256 ||
    source.firmId !== firmId ||
    table.title !== input.title ||
    table.createdBy !== principalId ||
    table.criteriaSetId !== input.criteriaSetId ||
    table.criteriaVersion !== 1 ||
    !equalJson(table.inputDocuments, orderedInputs(input.inputDocuments)) ||
    local.createdBy !== principalId ||
    local.sourceDocuments.length !== 0 ||
    local.title !== source.title ||
    local.instructions !== source.instructions ||
    local.provenance !== source.provenance ||
    !equalJson(local.criteria, source.criteria) ||
    origin.firmId !== firmId ||
    origin.matterId !== matterId ||
    origin.criteriaSetId !== input.criteriaSetId ||
    origin.criteriaVersion !== 1 ||
    origin.criteriaSha256 !== local.sha256 ||
    origin.itemId !== input.itemId ||
    origin.itemVersion !== input.itemVersion ||
    origin.itemSha256 !== input.itemSha256 ||
    origin.adoptedBy !== principalId ||
    origin.adoptedAt !== local.createdAt ||
    table.createdAt !== origin.adoptedAt ||
    receipt.kind !== 'table' ||
    receipt.operationId !== input.operationId ||
    receipt.resourceId !== input.tableId ||
    receipt.appliedRevision !== 0 ||
    criteriaReceipt.kind !== 'criteria' ||
    criteriaReceipt.operationId !== input.adoptionOperationId ||
    criteriaReceipt.resourceId !== input.criteriaSetId ||
    criteriaReceipt.appliedRevision !== 1 ||
    (!result.replay && table.revision !== 0)
  )
    invalid();
  const {
    schemaVersion,
    setId,
    version,
    title,
    instructions,
    provenance,
    criteria,
    sourceDocuments,
  } = local;
  const [criteriaDigest, inputsDigest, publicationDigest] = await Promise.all([
    digest({
      schemaVersion,
      setId,
      matterId,
      version,
      title,
      instructions,
      provenance,
      criteria,
      sourceDocuments,
    }),
    digest({
      schemaVersion: table.schemaVersion,
      matterId,
      inputDocuments: table.inputDocuments,
      criteriaSetId: table.criteriaSetId,
      criteriaVersion: table.criteriaVersion,
      criteriaSha256: table.criteriaSha256,
    }),
    digest({
      schemaVersion: source.schemaVersion,
      itemId: source.itemId,
      firmId: source.firmId,
      version: source.version,
      title: source.title,
      instructions: source.instructions,
      provenance: source.provenance,
      permissionStatement: source.permissionStatement,
      criteria: source.criteria,
      authorship: source.authorship,
      sourceDocuments: source.sourceDocuments,
    }),
  ]);
  if (
    local.sha256 !== criteriaDigest ||
    table.inputSetSha256 !== inputsDigest ||
    source.sha256 !== publicationDigest
  )
    invalid();
}
