import { isAbsolute } from 'node:path';
import type { WorkspaceContract } from '@open-legal-workbench/contracts';
import {
  ownPdfIntakeRuntime,
  type OwnedPdfIntakeRuntime,
} from '../../application/pdf-ingestion-policy.js';
import { inspectPdfRuntimeCapability } from './pdf-capability.js';
import { createPdfDocumentExtractor } from './pdf-extractor.js';
import { loadPdfRuntime } from './pdf-runtime.js';

type PdfCapability = WorkspaceContract<'document-capabilities-v2'>['pdf'];
type Reason = Extract<PdfCapability, { available: false }>['reason'];
export interface ConfiguredPdfIntake {
  readonly intake: {
    readonly runtime: OwnedPdfIntakeRuntime;
    readonly configurationCanonicalJson: string;
  } | null;
  readonly capability: () => PdfCapability;
}

const unavailable = (reason: Reason): ConfiguredPdfIntake => ({
  intake: null,
  capability: () => ({ available: false, reason }),
});

/** An explicit, verified local parser closure. Missing or failed PDF capability leaves legacy intake available. */
export async function readConfiguredPdfIntake(
  env: NodeJS.ProcessEnv,
): Promise<ConfiguredPdfIntake> {
  const directory = env.LEGAL_PDF_RUNTIME_DIRECTORY;
  const sha = env.LEGAL_PDF_RUNTIME_CONFIGURATION_SHA256;
  const isolation = env.LEGAL_PDF_RUNTIME_ISOLATION_PROFILE;
  const bootstrap = env.LEGAL_PDF_RUNTIME_BOOTSTRAP_PATH;
  if (
    directory === undefined &&
    sha === undefined &&
    isolation === undefined &&
    bootstrap === undefined
  )
    return unavailable('runtime-unconfigured');
  if (process.platform !== 'linux') return unavailable('unsupported-platform');
  if (
    !directory ||
    !isAbsolute(directory) ||
    !sha ||
    !/^[a-f0-9]{64}$/u.test(sha) ||
    (isolation !== 'linux-bubblewrap-v1' && isolation !== 'linux-container-bubblewrap-v1') ||
    (isolation === 'linux-container-bubblewrap-v1'
      ? !bootstrap || !isAbsolute(bootstrap)
      : bootstrap !== undefined)
  ) {
    return unavailable('profile-mismatch');
  }

  const capability = await inspectPdfRuntimeCapability(directory, sha, isolation, bootstrap);
  if (!capability.available || capability.configurationSha256 !== sha)
    return unavailable('runtime-unavailable');
  try {
    const verified = await loadPdfRuntime(directory, sha, isolation, bootstrap);
    const extract = createPdfDocumentExtractor(verified);
    let available = true;
    const withdraw = () => {
      available = false;
    };
    const runtime = ownPdfIntakeRuntime({
      configurationSha256: verified.configuration.sha256,
      isAvailable: () => available,
      withdraw,
      quarantine: withdraw,
      extract,
    });
    return {
      intake: { runtime, configurationCanonicalJson: verified.configuration.canonicalJson },
      capability: () =>
        runtime.isAvailable()
          ? {
              available: true,
              configurationSha256: sha,
              representationProfile: 'pdf-exact-page-text-lf-v1',
              maxInputBytes: 5_242_880,
              maxPages: 128,
              maxTextBytes: 2_097_152,
            }
          : { available: false, reason: 'runtime-unavailable' },
    };
  } catch {
    return unavailable('runtime-unavailable');
  }
}
