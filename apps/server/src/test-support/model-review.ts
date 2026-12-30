import { createHash, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type {
  CreateModelReviewRunInput,
  DocumentVersion,
  ExtractionVersion,
  Matter,
  Principal,
  ReviewCase,
} from '@open-legal-workbench/contracts';
import { IdentityRepository } from '../infrastructure/postgres/identity-repository.js';
import { ProcessingRepository } from '../infrastructure/postgres/processing-repository.js';
import { WorkbenchRepository } from '../infrastructure/postgres/repository.js';
import { ReviewRepository } from '../infrastructure/postgres/review-repository.js';
import {
  parseProcessingConfiguration,
  type ConfiguredProcessor,
} from '../processing-configuration.js';
import { syntheticProcessingConfiguration } from './processing.js';

export interface ModelReviewFixtureSource {
  readonly documentVersionId: string;
  readonly extractionVersionId: string;
  readonly normalizedText: string;
  readonly documentVersion: DocumentVersion;
  readonly extractionVersion: ExtractionVersion;
}

export interface ModelReviewFixture {
  readonly principal: Principal;
  readonly matter: Matter;
  readonly review: ReviewCase;
  readonly input: CreateModelReviewRunInput;
  readonly sources: readonly [ModelReviewFixtureSource, ModelReviewFixtureSource];
  readonly profile: ConfiguredProcessor;
  readonly operator: ProcessingRepository;
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

function defaultProfile(): ConfiguredProcessor {
  const profile = parseProcessingConfiguration({
    schemaVersion: 1,
    profiles: [
      {
        ...syntheticProcessingConfiguration.profiles[0],
        reviewBudget: {
          currency: 'EUR',
          reservationMicros: 100_000,
          maxOutstandingMicros: 400_000,
          maxConcurrentInvocations: 2,
        },
      },
    ],
  })[0];
  if (!profile) throw new Error('The synthetic processing profile is unavailable.');
  return profile;
}

/**
 * Call only inside the caller's owned, migrated test database with its prepared application role.
 * Each call adds a new synthetic firm; it never migrates, resets or reuses an existing identity.
 * The metadata names no usable processor, credential or real account; no processor is invoked.
 */
export async function createModelReviewFixture(
  owner: Pool,
  application: Pool,
  profile: ConfiguredProcessor = defaultProfile(),
  options?: { readonly warnings: readonly [readonly string[], readonly string[]] },
): Promise<ModelReviewFixture> {
  const principal = await new IdentityRepository(owner).provisionPrincipal(
    {
      id: randomUUID(),
      firmId: randomUUID(),
      displayName: 'Owned synthetic model-review solicitor',
      createFirm: true,
    },
    'Owned synthetic model-review fixture',
  );
  const workbench = new WorkbenchRepository(application);
  const matter = await workbench.createMatter(principal.id, {
    id: randomUUID(),
    reference: `SYNTHETIC-${randomUUID()}`,
    title: 'Owned synthetic model-review matter',
    jurisdiction: 'ireland',
  });
  const storeSource = async (
    filename: string,
    normalizedText: string,
    warnings: readonly string[],
  ): Promise<ModelReviewFixtureSource> => {
    const bytes = Buffer.from(normalizedText, 'utf8');
    const createdAt = new Date().toISOString();
    const documentVersion: DocumentVersion = {
      schemaVersion: 1,
      id: randomUUID(),
      matterId: matter.id,
      contentSha256: sha256(bytes),
      byteLength: bytes.byteLength,
      mediaType: 'text/plain',
      createdAt,
    };
    const extractionVersion: ExtractionVersion = {
      schemaVersion: 1,
      id: randomUUID(),
      documentVersionId: documentVersion.id,
      documentContentSha256: documentVersion.contentSha256,
      normalizedText,
      textSha256: sha256(bytes),
      textEncoding: 'utf-8',
      extractorId: 'owned-model-review-fixture',
      extractorVersion: '1',
      configurationSha256: sha256(Buffer.from('{}')),
      createdAt,
    };
    await workbench.storeDocument(principal.id, matter.id, {
      documentVersion,
      extractionVersion,
      filename,
      warnings,
      originalBytes: bytes,
    });
    return {
      documentVersionId: documentVersion.id,
      extractionVersionId: extractionVersion.id,
      normalizedText,
      documentVersion,
      extractionVersion,
    };
  };
  const contract = await storeSource(
    'owned-synthetic-contract.txt',
    'Synthetic contract — Éire 😀. Notice is thirty days.\n',
    options?.warnings[0] ?? [],
  );
  const amendment = await storeSource(
    'owned-synthetic-amendment.txt',
    'Synthetic amendment. Notice is sixty days, replacing the contract term.\n',
    options?.warnings[1] ?? [],
  );
  const { review } = await new ReviewRepository(application).create(principal.id, matter.id, {
    title: 'Owned synthetic model-review case',
    documentIds: [contract.documentVersionId, amendment.documentVersionId],
    playbookText: 'Assess notice using both exact inputs and explain any limitations.',
  });
  const input: CreateModelReviewRunInput = {
    profileId: profile.id,
    inputs: [
      { documentVersionId: contract.documentVersionId, role: 'contract' },
      { documentVersionId: amendment.documentVersionId, role: 'amendment' },
    ],
    criteria: [{ id: 'notice-period', text: 'Identify the notice period after the amendment.' }],
    idempotencyKey: randomUUID(),
    expectedReviewRevision: review.revision,
  };
  const operator = new ProcessingRepository(owner);
  const scope = {
    firmId: principal.firmId,
    profileId: profile.id,
    configurationSha256: profile.configurationSha256,
    active: true,
  };
  let expectedRevision = await operator.getRevision(principal.firmId);
  ({ revision: expectedRevision } = await operator.setProfile(
    { ...scope, expectedRevision },
    'Owned synthetic model-review fixture',
  ));
  ({ revision: expectedRevision } = await operator.setMatter(
    { ...scope, matterId: matter.id, principalId: principal.id, expectedRevision },
    'Owned synthetic model-review fixture',
  ));
  for (const source of [contract, amendment])
    ({ revision: expectedRevision } = await operator.setSource(
      {
        ...scope,
        matterId: matter.id,
        documentVersionId: source.documentVersionId,
        expectedRevision,
      },
      'Owned synthetic model-review fixture',
    ));
  return { principal, matter, review, input, sources: [contract, amendment], profile, operator };
}
