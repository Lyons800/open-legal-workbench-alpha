import { MAX_JSON_BYTES, canonical } from './harness.mjs';

const JURISDICTIONS = ['england-wales', 'scotland', 'northern-ireland', 'ireland'];

export const fail = () => {
  throw new Error('PRIVATE_CASE_INPUT_INVALID');
};

export function keys(value, required, optional = []) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !required.every((key) => Object.hasOwn(value, key)) ||
    !Object.keys(value).every((key) => [...required, ...optional].includes(key))
  )
    fail();
}

export function text(value, maximum = 12000, empty = false) {
  if (
    typeof value !== 'string' ||
    !value.isWellFormed() ||
    (!empty && !value.trim()) ||
    Array.from(value).length > maximum
  )
    fail();
}

export function identifier(value) {
  text(value, 64);
  if (!/^[a-z0-9][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value)) fail();
}

export function digest(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) fail();
}

export function list(value, maximum) {
  if (!Array.isArray(value) || value.length > maximum) fail();
  return value;
}

export function unique(values) {
  if (new Set(values).size !== values.length) fail();
}

/** Supplied text is preserved exactly; this does not verify a binary original or extraction. */
export function validatePrivateCaseInput(value) {
  keys(
    value,
    [
      'schemaVersion',
      'kind',
      'id',
      'version',
      'title',
      'jurisdiction',
      'provenance',
      'classification',
      'sources',
      'criteria',
    ],
    ['playbookText'],
  );
  if (value.schemaVersion !== 1 || value.kind !== 'private-review-case-input') fail();
  identifier(value.id);
  identifier(value.version);
  text(value.title, 256);
  if (!JURISDICTIONS.includes(value.jurisdiction)) fail();

  keys(value.provenance, ['kind', 'authorityReference', 'preparedBy', 'offlineUseAttested']);
  if (
    !['owned-synthetic', 'permissioned-private'].includes(value.provenance.kind) ||
    value.provenance.offlineUseAttested !== true
  )
    fail();
  text(value.provenance.authorityReference, 4096);
  text(value.provenance.preparedBy, 256);

  keys(value.classification, ['role', 'familyId', 'priorExposure', 'exposureNotes']);
  const classification = value.classification;
  if (
    !['development', 'release-evaluation'].includes(classification.role) ||
    !['not-exposed-attested', 'known-exposure', 'unknown'].includes(classification.priorExposure) ||
    (classification.role === 'release-evaluation' &&
      classification.priorExposure !== 'not-exposed-attested')
  )
    fail();
  identifier(classification.familyId);
  text(classification.exposureNotes, 4096, true);

  const sources = list(value.sources, 2);
  if (!sources.some((source) => source?.id === 'contract')) fail();
  let sourceBytes = 0;
  for (const source of sources) {
    keys(source, ['id', 'normalizedText', 'extractionWarnings']);
    if (!['contract', 'amendment'].includes(source.id)) fail();
    text(source.normalizedText, 131072, true);
    sourceBytes += Buffer.byteLength(source.normalizedText, 'utf8');
    list(source.extractionWarnings, 32).forEach((warning) => text(warning, 512, true));
  }
  if (sourceBytes > 131072) fail();
  unique(sources.map((source) => source.id));

  const criteria = list(value.criteria, 10);
  if (!criteria.length) fail();
  for (const criterion of criteria) {
    keys(criterion, ['id', 'text']);
    identifier(criterion.id);
    // Production criteria use slugs beginning with an ASCII letter.
    if (!/^[a-z]/.test(criterion.id)) fail();
    text(criterion.text);
  }
  unique(criteria.map((criterion) => criterion.id));
  if (Object.hasOwn(value, 'playbookText')) text(value.playbookText);
  if (Buffer.byteLength(canonical(value), 'utf8') > MAX_JSON_BYTES - 1024) fail();
  return value;
}
