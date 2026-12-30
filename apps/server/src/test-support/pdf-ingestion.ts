import { createHash, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { ownPdfIntakeRuntime } from '../application/pdf-ingestion-policy.js';
import { transaction } from '../infrastructure/postgres/repository.js';
import {
  PdfIngestionRepository,
  stagePdfIngestionInTransaction,
} from '../infrastructure/postgres/pdf-ingestion-repository.js';
import {
  canonicalPdfParserConfiguration,
  PDF_PARSER_EXTRACTOR_ID,
  PDF_PARSER_PROFILE_ID,
  PDF_PARSER_VERSION,
  PDF_REPRESENTATION_PROFILE,
} from '../modules/evidence/index.js';
import type { PdfExtractionResult } from '../application/pdf-extractionports.js';
import { syntheticPdfParserConfiguration } from './pdf-parser-configuration.js';
export const pdfTestHash = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');
/** Authored identity metadata/bytes only: NOT a valid PDF, parser truth or runtime capability. */
export function authoredPdfIngestion(texts = ['\uFEFFÉire e\u0301 😀', '', 'Same clause\nend']) {
  const originalBytes = Buffer.from(
    'authored synthetic PDF identity, not parser output ' + randomUUID(),
  );
  const configuration = canonicalPdfParserConfiguration(
    syntheticPdfParserConfiguration(),
    pdfTestHash,
  );
  let start = 0;
  const pages = texts.map((text, index) => {
    const end = start + Buffer.byteLength(text, 'utf8');
    const page = {
      page: index + 1,
      startByte: start,
      endByte: end,
      textSha256: pdfTestHash(text),
      state: text.trim() ? ('text-present' as const) : ('no-extractable-text' as const),
      warnings: [] as string[],
    };
    start = end + 1;
    return page;
  });
  const normalizedText = texts.join('\n');
  const result: PdfExtractionResult = {
    kind: 'pdf',
    profileId: PDF_PARSER_PROFILE_ID,
    representationProfile: PDF_REPRESENTATION_PROFILE,
    normalizedText,
    textSha256: pdfTestHash(normalizedText),
    inputSha256: pdfTestHash(originalBytes),
    warnings: [],
    pages,
    extractorId: PDF_PARSER_EXTRACTOR_ID,
    extractorVersion: PDF_PARSER_VERSION,
    configurationSha256: configuration.sha256,
    configuration,
  };
  return {
    originalBytes,
    result,
    staging: {
      id: randomUUID(),
      documentVersionId: randomUUID(),
      extractionVersionId: randomUUID(),
      pageMapId: randomUUID(),
      filename: 'Owned PDF.pdf',
      originalBytes,
      originalSha256: pdfTestHash(originalBytes),
      configurationCanonicalJson: configuration.canonicalJson,
      configurationSha256: configuration.sha256,
    },
  };
}

/** Persist the authored storage-state fixture through the real fenced queue in an owned test DB. */
export async function commitAuthoredPdfFixture(
  pool: Pool,
  actor: string,
  matter: string,
  fixture = authoredPdfIngestion(),
) {
  await transaction(pool, (client) =>
    stagePdfIngestionInTransaction(client, actor, matter, fixture.staging),
  );
  const runtime = ownPdfIntakeRuntime({
    configurationSha256: fixture.result.configurationSha256,
    isAvailable: () => true,
    withdraw: () => {},
    quarantine: () => {},
    extract: () => Promise.reject(new Error('Authored storage-state fixture')),
  });
  const repository = new PdfIngestionRepository(pool, runtime);
  const lease = await repository.claim('owned-authored-pdf-fixture', 20_000);
  if (!lease || lease.jobId !== fixture.staging.id)
    throw new Error('Owned PDF fixture lease missing');
  await repository.complete(lease, {
    intakeProfile: 'native-pdf-intake-v1',
    extraction: fixture.result,
  });
  return fixture;
}
