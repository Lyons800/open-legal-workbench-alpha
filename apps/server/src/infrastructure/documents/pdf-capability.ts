import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createPdfDocumentExtractor } from './pdf-extractor.js';
import { loadPdfRuntime, type PdfIsolationProfile } from './pdf-runtime.js';

export type PdfRuntimeCapability =
  | { readonly available: true; readonly configurationSha256: string; readonly profileId: string }
  | { readonly available: false; readonly code: 'PDF_RUNTIME_UNAVAILABLE' };

/** Fixed owned original bytes, never caller-selected. File verification alone is not capability. */
export async function inspectPdfRuntimeCapability(
  directory: string,
  configurationSha256: string,
  isolationProfile: PdfIsolationProfile,
  trustedContainerBootstrapPath?: string,
): Promise<PdfRuntimeCapability> {
  try {
    const fixture: unknown = JSON.parse(
      await readFile(
        new URL('../../../../../services/documents/pdf/self-test.json', import.meta.url),
        'utf8',
      ),
    );
    if (
      !fixture ||
      typeof fixture !== 'object' ||
      !('base64' in fixture) ||
      typeof fixture.base64 !== 'string'
    )
      throw new Error('Fixed PDF probe unavailable.');
    const original = Buffer.from(fixture.base64, 'base64');
    const inputSha256 = '3dca1315b709e69318d2324342632e08ef145b61fc7a7b2d343f72caaf1500e1';
    const textSha256 = '872f841138ea6e843a39c67b662543fb66ce05f622ff86399b59e2d862c22b61';
    if (
      original.length !== 22574 ||
      createHash('sha256').update(original).digest('hex') !== inputSha256
    )
      throw new Error('Fixed PDF probe unavailable.');
    const runtime = await loadPdfRuntime(
      directory,
      configurationSha256,
      isolationProfile,
      trustedContainerBootstrapPath,
    );
    const result = await createPdfDocumentExtractor(runtime)(original);
    if (
      result.inputSha256 !== inputSha256 ||
      result.textSha256 !== textSha256 ||
      result.pages.length !== 1 ||
      result.pages[0]?.page !== 1 ||
      result.pages[0].startByte !== 0 ||
      result.pages[0].endByte !== 60 ||
      result.pages[0].textSha256 !== textSha256 ||
      result.pages[0].state !== 'text-present' ||
      result.pages[0].warnings.length ||
      result.warnings.length
    )
      throw new Error('Fixed PDF probe unavailable.');
    return Object.freeze({
      available: true,
      configurationSha256: runtime.configuration.sha256,
      profileId: result.profileId,
    });
  } catch {
    return Object.freeze({ available: false, code: 'PDF_RUNTIME_UNAVAILABLE' });
  }
}
