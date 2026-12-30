import { prepareAssessment, sha, validateFixture } from './harness.mjs';
import {
  preparePrivateCase,
  validatePrivateCase,
  validatePrivateCaseInventory,
} from './private-cases.mjs';
import {
  copy,
  count,
  digest,
  evidence,
  fail,
  hash,
  keys,
  list,
  openSeal,
  seal,
  text,
  unique,
  validatePlanInput,
} from './review-schema.mjs';

/** Structural v2 history checks use frozen fields, never today's planner or processor catalog. */
function privateContext(snapshot, supplied) {
  const { fixture, binding, manifest, context } = snapshot;
  if (
    manifest.jurisdictionProfile !== fixture.jurisdiction ||
    (manifest.playbookText ?? null) !== (fixture.playbookText ?? null) ||
    context.baseManifestSha256 !== manifest.manifestSha256 ||
    supplied.manifestSha256 !== manifest.manifestSha256 ||
    supplied.jurisdictionProfile !== manifest.jurisdictionProfile ||
    supplied.playbookText !== (fixture.playbookText ?? null) ||
    hash(supplied.criteria) !== hash(fixture.criteria) ||
    supplied.promptVersion !== manifest.promptVersion ||
    supplied.responseSchemaVersion !== manifest.responseSchemaVersion
  )
    fail();
  const segments = list(context.segments, 1000);
  unique(segments.map((segment) => segment.id));
  const expectedWarnings = [];
  let expectedSegments = 0;
  for (const [index, source] of fixture.sources.entries()) {
    const bound = binding.sources[index];
    const input = manifest.inputs[index];
    const originalSha256 = bound.originalSha256 ?? bound.utf8Sha256;
    if (input.documentContentSha256 !== originalSha256) fail();
    expectedWarnings.push({
      documentVersionId: bound.documentVersionId,
      extractionVersionId: bound.extractionVersionId,
      warnings: source.extractionWarnings,
    });
    const bytes = Buffer.from(source.normalizedText);
    let position = 0;
    for (const segment of segments.filter(
      (item) => item.documentVersionId === bound.documentVersionId,
    )) {
      count(segment.startByte);
      count(segment.endByte);
      text(segment.text, 131072, true);
      if (
        segment.extractionVersionId !== bound.extractionVersionId ||
        segment.documentContentSha256 !== originalSha256 ||
        segment.extractionTextSha256 !== bound.utf8Sha256 ||
        segment.startByte !== position ||
        segment.endByte <= position ||
        segment.endByte > bytes.length ||
        !bytes.subarray(position, segment.endByte).equals(Buffer.from(segment.text)) ||
        segment.textSha256 !== sha(segment.text)
      )
        fail();
      position = segment.endByte;
      expectedSegments++;
    }
    if (position !== bytes.length) fail();
  }
  if (expectedSegments !== segments.length || hash(context.warnings) !== hash(expectedWarnings))
    fail();
}

function checkImplementation(value) {
  keys(value, ['sha256', 'nodeVersion', 'files']);
  digest(value.sha256);
  text(value.nodeVersion, 100);
  for (const file of list(value.files, 1000)) {
    keys(file, ['path', 'sha256']);
    text(file.path, 1000);
    digest(file.sha256);
  }
  if (hash({ nodeVersion: value.nodeVersion, files: value.files }) !== value.sha256) fail();
}

export function referenceStatus(plan, caseId) {
  const reference = plan.input.references.find((item) => item.caseId === caseId);
  return reference.reviewAttestations.filter((item) => item.approved).length >= 2
    ? 'two-reviewer-approval-self-attested'
    : 'pending-reference-review';
}

/** Seal references before adding any model output. No human qualification is authenticated here. */
export function sealReferencePlan(input, preparedByCase, implementation) {
  validatePlanInput(input);
  checkImplementation(implementation);
  keys(
    preparedByCase,
    input.references.map((item) => item.caseId),
  );
  const cases = input.references.map((reference) => {
    const prepared = preparedByCase[reference.caseId];
    if (!prepared) fail();
    const privateMode = input.schemaVersion === 2;
    if (
      privateMode
        ? prepared.privateCase?.sha256 !== reference.privateCaseSha256
        : prepared.fixture.id !== reference.fixtureId
    )
      fail();
    const reproduced = privateMode
      ? preparePrivateCase(
          prepared.privateCase,
          prepared.profile,
          prepared.binding.corpusManifestSha256,
        )
      : prepareAssessment(
          prepared.fixture,
          prepared.binding.fixtureSha256,
          prepared.profile,
          prepared.binding.corpusManifestSha256,
        );
    for (const field of ['binding', 'manifest', 'sources']) {
      if (hash(prepared[field]) !== hash(reproduced[field])) fail();
    }
    if (hash(prepared.plan.context) !== hash(reproduced.plan.context)) fail();
    return {
      caseId: reference.caseId,
      binding: copy(prepared.binding),
      fixture: copy(prepared.fixture),
      manifest: copy(prepared.manifest),
      context: copy(prepared.plan.context),
      requestBody: prepared.plan.body,
      ...(privateMode ? { privateCase: copy(prepared.privateCase) } : {}),
    };
  });
  const result = seal(
    'qualified-review-plan',
    { input, implementation, cases },
    input.schemaVersion,
  );
  validateSealedPlan(result);
  return result;
}

/** Validate a historical seal without comparing it with the current source or compiled build. */
export function validateSealedPlan(value) {
  openSeal(value, 'qualified-review-plan', ['input', 'implementation', 'cases'], [1, 2]);
  validatePlanInput(value.input);
  if (value.schemaVersion !== value.input.schemaVersion) fail();
  const privateMode = value.input.schemaVersion === 2;
  checkImplementation(value.implementation);
  if (list(value.cases, 40).length !== value.input.references.length) fail();
  const inventorySha256 = privateMode
    ? validatePrivateCaseInventory(
        value.cases.map((snapshot) => ({
          caseId: snapshot.caseId,
          artifact: snapshot.privateCase,
        })),
      )
    : null;
  for (const [index, snapshot] of value.cases.entries()) {
    keys(snapshot, [
      'caseId',
      'binding',
      'fixture',
      'manifest',
      'context',
      'requestBody',
      ...(privateMode ? ['privateCase'] : []),
    ]);
    const reference = value.input.references[index];
    if (snapshot.caseId !== reference.caseId) fail();
    if (privateMode) {
      const artifact = validatePrivateCase(snapshot.privateCase);
      if (
        hash(artifact.input) !== hash(snapshot.fixture) ||
        artifact.sha256 !== reference.privateCaseSha256 ||
        snapshot.binding.schemaVersion !== (artifact.schemaVersion === 2 ? 3 : 2) ||
        snapshot.binding.caseKind !==
          (artifact.schemaVersion === 2 ? 'private-docx-extraction' : 'private-normalized-text') ||
        snapshot.binding.privateCaseSha256 !== artifact.sha256 ||
        snapshot.binding.inputSha256 !== artifact.inputSha256 ||
        snapshot.binding.inputByteLength !== artifact.inputByteLength ||
        snapshot.binding.corpusManifestSha256 !== inventorySha256
      )
        fail();
    } else {
      if (
        snapshot.fixture.id !== reference.fixtureId ||
        snapshot.binding.fixtureId !== reference.fixtureId ||
        snapshot.binding.schemaVersion !== undefined
      )
        fail();
      validateFixture(snapshot.fixture);
    }
    const { manifestSha256, ...manifestContent } = snapshot.manifest;
    const { contextSha256, ...contextContent } = snapshot.context;
    if (
      sha(JSON.stringify(manifestContent)) !== manifestSha256 ||
      sha(JSON.stringify(contextContent)) !== contextSha256 ||
      sha(snapshot.requestBody) !== snapshot.binding.requestSha256
    )
      fail();
    if (
      snapshot.manifest.manifestSha256 !== snapshot.binding.manifestSha256 ||
      snapshot.context.contextSha256 !== snapshot.binding.contextSha256 ||
      hash(snapshot.manifest.criteria) !== hash(snapshot.fixture.criteria)
    )
      fail();
    if (
      snapshot.fixture.sources.length !== snapshot.binding.sources.length ||
      snapshot.manifest.inputs.length !== snapshot.binding.sources.length
    )
      fail();
    for (const [sourceIndex, source] of snapshot.fixture.sources.entries()) {
      const bound = snapshot.binding.sources[sourceIndex];
      const manifestInput = snapshot.manifest.inputs[sourceIndex];
      if (privateMode && snapshot.privateCase.schemaVersion === 2) {
        const extraction = snapshot.privateCase.originalExtractions[sourceIndex];
        if (
          bound.originalSha256 !== extraction.original.sha256 ||
          bound.originalBytes !== extraction.original.byteLength ||
          bound.originalMediaType !== extraction.original.mediaType ||
          bound.extractorId !== extraction.extraction.extractorId ||
          bound.extractorVersion !== extraction.extraction.extractorVersion ||
          bound.extractionConfigurationSha256 !== extraction.extraction.configurationSha256
        )
          fail();
      } else if (bound.originalSha256 !== undefined) fail();
      if (
        source.id !== bound.sourceId ||
        sha(source.normalizedText) !== bound.utf8Sha256 ||
        Buffer.byteLength(source.normalizedText) !== bound.utf8Bytes ||
        Array.from(source.normalizedText).length !== bound.codePoints ||
        sha(
          JSON.stringify(Array.from(source.normalizedText).map((point) => point.codePointAt(0))),
        ) !== bound.codePointSequenceSha256 ||
        hash(source.extractionWarnings) !== bound.warningsSha256 ||
        manifestInput.documentVersionId !== bound.documentVersionId ||
        manifestInput.extractionVersionId !== bound.extractionVersionId ||
        manifestInput.extractionTextSha256 !== bound.utf8Sha256 ||
        manifestInput.role !== source.id
      )
        fail();
    }
    const wire = JSON.parse(snapshot.requestBody);
    const supplied = JSON.parse(wire.input[0].content[0].text);
    if (privateMode) privateContext(snapshot, supplied);
    if (
      hash(supplied.context) !== hash(snapshot.context) ||
      sha(wire.instructions) !== snapshot.binding.promptInstructionsSha256 ||
      hash(wire.text.format.schema) !== snapshot.binding.responseSchemaSha256 ||
      wire.model !== snapshot.binding.requestedModel
    )
      fail();
    for (const issue of reference.issues) {
      if (!snapshot.fixture.criteria.some((criterion) => criterion.id === issue.criterionId))
        fail();
      issue.evidence.forEach((span) => evidence(span, snapshot.fixture.sources));
    }
    const scope = snapshot.fixture.jurisdiction;
    for (const review of reference.reviewAttestations) {
      const reviewer = value.input.reviewers.find((item) => item.id === review.reviewerId);
      if (
        !reviewer.jurisdictions.includes(scope) ||
        (review.approved && (reviewer.conflicts.declared || !reviewer.qualifiedForContractReview))
      )
        fail();
    }
    for (const row of value.input.schedule.filter((item) => item.caseId === reference.caseId)) {
      for (const reviewerId of [...row.reviewerIds, row.adjudicatorId]) {
        if (
          !value.input.reviewers
            .find((item) => item.id === reviewerId)
            .jurisdictions.includes(scope)
        )
          fail();
      }
    }
  }
  return value;
}
