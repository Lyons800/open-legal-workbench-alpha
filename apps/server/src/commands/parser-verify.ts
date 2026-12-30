import { parserProfile } from '../infrastructure/documents/parser-sandbox.js';
import {
  DocumentRuntimeUnavailableError,
  verifyDocumentRuntime,
} from '../infrastructure/documents/runtime-verification.js';

if (process.argv.length !== 2) {
  console.error('Parser verification accepts no arguments.');
  process.exitCode = 1;
} else {
  const requested = process.env.LEGAL_PARSER_PROFILE ?? 'linux-bubblewrap-v1';
  const safeProfile = ['linux-bubblewrap-v1', 'linux-container-bubblewrap-v1'].includes(requested)
    ? requested
    : undefined;
  try {
    const profile = parserProfile(
      {
        LEGAL_PARSER_PROFILE: requested,
      },
      false,
    );
    await verifyDocumentRuntime(profile);
    console.log(JSON.stringify({ profile, status: 'available' }));
  } catch (error) {
    console.error(
      JSON.stringify({
        ...(safeProfile ? { profile: safeProfile } : {}),
        status: 'unavailable',
        ...(error instanceof DocumentRuntimeUnavailableError
          ? { diagnostic: error.diagnostic }
          : {}),
      }),
    );
    process.exitCode = 1;
  }
}
