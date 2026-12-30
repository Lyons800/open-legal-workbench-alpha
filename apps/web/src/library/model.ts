import type {
  LibraryCriteriaItem,
  LibraryCriteriaList,
  LibraryCriteriaResponse,
  FirmCriteriaAdoption,
  ReviewCriteriaDetail,
} from '@open-legal-workbench/contracts';
import { validateCriteria } from '../tables/model.ts';

const invalid = () => {
  throw new Error('The Library response could not be verified. Refresh to check current access.');
};

export function validateLibraryList(list: LibraryCriteriaList) {
  const ids = new Set<string>();
  const matters = new Map<string, string>();
  for (const item of list.items) {
    if (
      ids.has(item.criteriaSetId) ||
      (matters.has(item.matterId) && matters.get(item.matterId) !== item.matterTitle)
    )
      invalid();
    ids.add(item.criteriaSetId);
    matters.set(item.matterId, item.matterTitle);
  }
}

export function validateMatterOrigin(
  origin: FirmCriteriaAdoption,
  criteria: ReviewCriteriaDetail,
  firmId: string,
  matterId: string,
) {
  const version = criteria.versions[0];
  if (
    !version ||
    origin.firmId !== firmId ||
    origin.matterId !== matterId ||
    origin.criteriaSetId !== criteria.set.id ||
    origin.criteriaVersion !== 1 ||
    origin.criteriaSha256 !== version.sha256 ||
    origin.adoptedBy !== version.createdBy ||
    origin.adoptedAt !== version.createdAt ||
    version.sourceDocuments.length ||
    criteria.set.sourceDocuments.length
  )
    invalid();
}

export function validateLibraryDetail(
  detail: LibraryCriteriaResponse,
  setId: string,
  version: number,
  listed?: LibraryCriteriaItem,
) {
  validateCriteria(detail.criteria, detail.matterId, setId);
  const selected = detail.criteria.versions.find((item) => item.version === version);
  const latest = detail.criteria.versions.at(-1);
  if (
    !selected ||
    !latest ||
    latest.title !== detail.criteria.set.title ||
    (listed &&
      (listed.criteriaSetId !== setId ||
        listed.matterId !== detail.matterId ||
        detail.criteria.set.latestVersion < listed.version))
  )
    invalid();
  if (listed) {
    const advertised = detail.criteria.versions.find((item) => item.version === listed.version);
    if (
      !advertised ||
      advertised.sha256 !== listed.sha256 ||
      advertised.title !== listed.title ||
      advertised.criteria.length !== listed.questionCount ||
      advertised.sourceDocuments.length !== listed.sourceCount ||
      advertised.createdAt !== listed.updatedAt
    )
      invalid();
  }
}
