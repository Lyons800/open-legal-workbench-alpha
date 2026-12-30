import type {
  AdoptFirmCriteriaInput,
  FirmCriteriaAdoptionMutation,
  FirmCriteriaDetail,
  FirmCriteriaList,
  FirmCriteriaMutation,
  FirmCriteriaVersion,
  PublishFirmCriteriaInput,
  PublishFirmCriteriaVersionInput,
  WithdrawFirmCriteriaInput,
} from '@open-legal-workbench/contracts';
import { equalJson, validateCriteria } from '../tables/model.ts';
import type { PublishedTableCommand } from './published-table-model.ts';

export type FirmCommand =
  | PublishedTableCommand
  | { kind: 'publish'; input: PublishFirmCriteriaInput }
  | {
      kind: 'revise';
      itemId: string;
      before: FirmCriteriaDetail;
      input: PublishFirmCriteriaVersionInput;
    }
  | {
      kind: 'withdraw';
      itemId: string;
      before: FirmCriteriaDetail;
      input: WithdrawFirmCriteriaInput;
    }
  | { kind: 'adopt'; matterId: string; source: FirmCriteriaVersion; input: AdoptFirmCriteriaInput };

const invalid = (): never => {
  throw new Error('The firm criteria response could not be verified. Refresh before continuing.');
};

export function validateFirmList(list: FirmCriteriaList) {
  if (
    new Set(list.items.map((item) => item.itemId)).size !== list.items.length ||
    (!list.canPublish && list.items.some((item) => item.status !== 'published'))
  )
    invalid();
}

/** Relations across closed wire objects are checked before any content or controls are disclosed. */
export function validateFirmDetail(
  detail: FirmCriteriaDetail,
  firmId: string,
  itemId: string,
  version: number,
  listed?: FirmCriteriaList['items'][number],
) {
  const { item, versions, history, publications } = detail;
  if (
    item.id !== itemId ||
    item.firmId !== firmId ||
    item.revision !== history.length ||
    publications.length !== versions.length ||
    !versions.some((entry) => entry.version === version)
  )
    invalid();
  const states = new Map<number, (typeof history)[number]>();
  versions.forEach((entry, index) => {
    if (
      entry.itemId !== itemId ||
      entry.firmId !== firmId ||
      entry.version !== index + 1 ||
      entry.sourceDocuments.length ||
      new Set(entry.criteria.map((question) => question.id)).size !== entry.criteria.length
    )
      invalid();
  });
  let born = 0;
  history.forEach((event, index) => {
    const content = versions[event.version - 1];
    const previous = states.get(event.version);
    if (!content) return invalid();
    if (event.revision !== index + 1 || content.sha256 !== event.sha256) invalid();
    if (!previous) {
      if (
        event.status !== 'published' ||
        event.note !== '' ||
        event.version !== ++born ||
        event.createdBy !== content.createdBy ||
        event.createdAt !== content.createdAt
      )
        invalid();
    } else if (
      event.status !== 'withdrawn' ||
      previous.status !== 'published' ||
      !event.note.trim()
    )
      invalid();
    states.set(event.version, event);
  });
  if (
    born !== versions.length ||
    !equalJson(versions[0]?.createdBy, item.createdBy) ||
    versions[0]?.createdAt !== item.createdAt
  )
    invalid();
  publications.forEach((publication, index) => {
    if (
      publication.version !== index + 1 ||
      !equalJson(states.get(publication.version), publication)
    )
      invalid();
  });
  if (listed) {
    const content = versions[listed.version - 1];
    const stateAtList = history
      .filter((event) => event.revision <= listed.revision && event.version === listed.version)
      .at(-1);
    if (
      listed.itemId !== itemId ||
      listed.revision > item.revision ||
      !content ||
      !stateAtList ||
      listed.title !== content.title ||
      listed.sha256 !== content.sha256 ||
      listed.status !== stateAtList.status ||
      listed.updatedAt !== stateAtList.createdAt
    )
      invalid();
  }
}

export function validateFirmMutation(
  result: FirmCriteriaMutation,
  command: Exclude<FirmCommand, { kind: 'adopt' | 'published-table' }>,
  firmId: string,
  principalId: string,
) {
  const itemId = command.kind === 'publish' ? command.input.itemId : command.itemId;
  const expectedVersion =
    command.kind === 'publish'
      ? 1
      : command.kind === 'revise'
        ? command.before.versions.length + 1
        : command.input.version;
  const expectedRevision = command.kind === 'publish' ? 1 : command.input.expectedRevision + 1;
  validateFirmDetail(result.firmCriteria, firmId, itemId, expectedVersion);
  const version = result.firmCriteria.versions[expectedVersion - 1]!;
  const event = result.firmCriteria.history[expectedRevision - 1];
  if (!event) return invalid();
  if (
    result.receipt.operationId !== command.input.operationId ||
    result.receipt.itemId !== itemId ||
    result.receipt.version !== expectedVersion ||
    result.receipt.appliedRevision !== expectedRevision ||
    result.receipt.sha256 !== version.sha256 ||
    event?.version !== expectedVersion ||
    event.createdBy !== principalId ||
    event.status !== (command.kind === 'withdraw' ? 'withdrawn' : 'published')
  )
    invalid();
  if (command.kind === 'withdraw') {
    if (version.sha256 !== command.input.sha256 || event.note !== command.input.note) invalid();
  } else {
    const { title, instructions, provenance, permissionStatement, criteria } = command.input;
    if (
      !equalJson(
        {
          title: version.title,
          instructions: version.instructions,
          provenance: version.provenance,
          permissionStatement: version.permissionStatement,
          criteria: version.criteria,
        },
        { title, instructions, provenance, permissionStatement, criteria },
      ) ||
      version.createdBy !== principalId
    )
      invalid();
  }
  if (command.kind !== 'publish') {
    const after = result.firmCriteria;
    if (
      after.item.createdAt !== command.before.item.createdAt ||
      after.item.createdBy !== command.before.item.createdBy ||
      !equalJson(
        after.versions.slice(0, command.before.versions.length),
        command.before.versions,
      ) ||
      !equalJson(after.history.slice(0, command.before.history.length), command.before.history)
    )
      invalid();
  }
}

export function validateFirmAdoption(
  result: FirmCriteriaAdoptionMutation,
  command: Extract<FirmCommand, { kind: 'adopt' }>,
  firmId: string,
  principalId: string,
) {
  validateCriteria(result.criteria, command.matterId, command.input.setId);
  const local = result.criteria.versions[0]!;
  const origin = result.origin;
  if (
    origin.firmId !== firmId ||
    origin.matterId !== command.matterId ||
    origin.criteriaSetId !== command.input.setId ||
    origin.criteriaVersion !== 1 ||
    origin.criteriaSha256 !== local.sha256 ||
    origin.itemId !== command.input.itemId ||
    origin.itemVersion !== command.input.version ||
    origin.itemSha256 !== command.input.sha256 ||
    origin.adoptedBy !== principalId ||
    origin.adoptedAt !== local.createdAt ||
    local.createdBy !== principalId ||
    local.sourceDocuments.length ||
    result.criteria.set.sourceDocuments.length ||
    result.receipt.kind !== 'criteria' ||
    result.receipt.operationId !== command.input.operationId ||
    result.receipt.resourceId !== command.input.setId ||
    result.receipt.appliedRevision !== 1 ||
    !equalJson(local.criteria, command.source.criteria) ||
    local.title !== command.source.title ||
    local.instructions !== command.source.instructions ||
    local.provenance !== command.source.provenance
  )
    invalid();
}
