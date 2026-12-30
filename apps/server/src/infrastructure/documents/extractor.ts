import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parserInvocation,
  parserSetupDiagnostic,
  type ParserDiagnostic,
  type ParserProfile,
} from './parser-sandbox.js';

export interface ExtractionResult {
  readonly normalizedText: string;
  readonly warnings: readonly string[];
  readonly extractorId: string;
  readonly extractorVersion: string;
}

export const DOCX_MEDIA_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;
const MAX_TEXT_BYTES = 2 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 2 * MAX_TEXT_BYTES + 16 * 1024;
const MAX_ERROR_BYTES = 4096;
const TIMEOUT_MS = 5000;
const EXTRACTOR_ID = 'open-legal-workbench-stdlib-text';
const EXTRACTOR_VERSION = '1.0.0';
const parserPath = fileURLToPath(
  new URL('../../../../../services/documents/extract.py', import.meta.url),
);

const parserErrorCodes = [
  'UNSUPPORTED_MEDIA_TYPE',
  'UNSUPPORTED_PLATFORM',
  'EMPTY_INPUT',
  'INPUT_TOO_LARGE',
  'INVALID_UTF8',
  'INVALID_TEXT',
  'INVALID_DOCX',
  'XML_TOO_LARGE',
  'XML_COMPLEXITY_LIMIT',
  'INVALID_XML',
  'UNSAFE_XML',
  'ARCHIVE_LIMIT',
  'UNSAFE_ARCHIVE_PATH',
  'DUPLICATE_ARCHIVE_ENTRY',
  'UNSAFE_ARCHIVE_ENTRY',
  'ENCRYPTED_ARCHIVE',
  'UNSUPPORTED_COMPRESSION',
  'MACROS_NOT_SUPPORTED',
  'TEXT_TOO_LARGE',
  'RESOURCE_LIMIT_UNAVAILABLE',
  'RESOURCE_LIMIT',
  'EXTRACTION_FAILED',
] as const;
type ParserErrorCode = (typeof parserErrorCodes)[number];
export type ExtractionErrorCode =
  | ParserErrorCode
  | 'INVALID_INPUT'
  | 'PARSER_UNAVAILABLE'
  | 'PARSER_SANDBOX_UNAVAILABLE'
  | 'EXTRACTION_TIMEOUT'
  | 'EXTRACTION_OUTPUT_LIMIT'
  | 'INVALID_PARSER_RESPONSE';

export class DocumentExtractionError extends Error {
  constructor(
    readonly code: ExtractionErrorCode,
    readonly diagnostic?: Readonly<ParserDiagnostic>,
  ) {
    super(code);
    this.name = 'DocumentExtractionError';
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseResult(bytes: Buffer): Readonly<ExtractionResult> {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new DocumentExtractionError('INVALID_PARSER_RESPONSE');
  }
  if (
    !record(value) ||
    Object.keys(value).sort().join(',') !==
      'extractorId,extractorVersion,normalizedText,warnings' ||
    typeof value.normalizedText !== 'string' ||
    !value.normalizedText.isWellFormed() ||
    Buffer.byteLength(value.normalizedText, 'utf8') > MAX_TEXT_BYTES ||
    !Array.isArray(value.warnings) ||
    value.warnings.length > 32 ||
    !value.warnings.every(
      (warning: unknown) => typeof warning === 'string' && /^[A-Z_]{1,128}$/.test(warning),
    ) ||
    value.extractorId !== EXTRACTOR_ID ||
    value.extractorVersion !== EXTRACTOR_VERSION
  ) {
    throw new DocumentExtractionError('INVALID_PARSER_RESPONSE');
  }
  return Object.freeze({
    normalizedText: value.normalizedText,
    warnings: Object.freeze([...(value.warnings as string[])]),
    extractorId: EXTRACTOR_ID,
    extractorVersion: EXTRACTOR_VERSION,
  });
}

function parserFailure(
  bytes: Buffer,
  fallback: ExtractionErrorCode = 'EXTRACTION_FAILED',
  diagnostic?: Readonly<ParserDiagnostic>,
): DocumentExtractionError {
  try {
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (
      record(value) &&
      Object.keys(value).join(',') === 'error' &&
      parserErrorCodes.some((code) => code === value.error)
    ) {
      return new DocumentExtractionError(value.error as ParserErrorCode);
    }
  } catch {
    // Only recognized codes cross the process boundary, never raw parser stderr.
  }
  return new DocumentExtractionError(fallback, diagnostic);
}

/** Explicit development adapter; production selects the isolated profile at composition. */
export async function extractDocument(
  bytes: Uint8Array,
  mediaType: string,
): Promise<Readonly<ExtractionResult>> {
  return extractWithProfile(bytes, mediaType, 'development-subprocess-v1');
}

/** The optional bootstrap path is an owned-fixture seam, never an HTTP or environment setting. */
export function createDocumentExtractor(profile: ParserProfile, containerBootstrapPath?: string) {
  return (bytes: Uint8Array, mediaType: string) =>
    extractWithProfile(bytes, mediaType, profile, parserPath, containerBootstrapPath);
}

/** Internal test seam for hostile synthetic parsers; never configured from env/HTTP. */
export async function extractWithProfile(
  bytes: Uint8Array,
  mediaType: string,
  profile: ParserProfile,
  programPath: string = parserPath,
  containerBootstrapPath?: string,
): Promise<Readonly<ExtractionResult>> {
  if (mediaType !== DOCX_MEDIA_TYPE && mediaType !== 'text/plain') {
    throw new DocumentExtractionError('UNSUPPORTED_MEDIA_TYPE');
  }
  if (!(bytes instanceof Uint8Array)) throw new DocumentExtractionError('INVALID_INPUT');
  if (bytes.byteLength === 0) throw new DocumentExtractionError('EMPTY_INPUT');
  if (bytes.byteLength > MAX_DOCUMENT_BYTES) throw new DocumentExtractionError('INPUT_TOO_LARGE');
  if (process.platform !== 'linux') throw new DocumentExtractionError('UNSUPPORTED_PLATFORM');
  const input = Buffer.from(bytes);

  return new Promise((resolve, reject) => {
    let invocation;
    try {
      invocation = parserInvocation(profile, programPath, mediaType, containerBootstrapPath);
    } catch {
      reject(
        new DocumentExtractionError('PARSER_SANDBOX_UNAVAILABLE', {
          stage: 'invocation',
          reason: 'refused',
        }),
      );
      return;
    }
    const child = spawn(invocation.command, [...invocation.arguments], {
      cwd: '/',
      shell: false,
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
      stdio: ['pipe', 'pipe', 'pipe', ...(invocation.filter ? ['pipe' as const] : [])],
      detached: true,
    });
    const output: Buffer[] = [];
    const errors: Buffer[] = [];
    let outputSize = 0;
    let errorSize = 0;
    let settled = false;
    let failure: DocumentExtractionError | undefined;
    const killGroup = () => {
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch {
        /* Already reaped. */
      }
    };
    const fail = (error: DocumentExtractionError): void => {
      if (settled) return;
      if (failure) return;
      failure = error;
      killGroup();
    };
    const timer = setTimeout(() => {
      fail(
        new DocumentExtractionError('EXTRACTION_TIMEOUT', { stage: 'parser', reason: 'timeout' }),
      );
    }, TIMEOUT_MS);
    timer.unref();

    child.on('error', () =>
      fail(
        new DocumentExtractionError(
          profile !== 'development-subprocess-v1'
            ? 'PARSER_SANDBOX_UNAVAILABLE'
            : 'PARSER_UNAVAILABLE',
          { stage: 'launcher', reason: 'refused' },
        ),
      ),
    );
    child.stdout.on('data', (chunk: Buffer) => {
      outputSize += chunk.length;
      if (outputSize > MAX_OUTPUT_BYTES) {
        fail(
          new DocumentExtractionError('EXTRACTION_OUTPUT_LIMIT', {
            stage: 'parser',
            reason: 'output-limit',
          }),
        );
      } else if (!settled) {
        output.push(chunk);
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      errorSize += chunk.length;
      if (errorSize > MAX_ERROR_BYTES) {
        fail(
          new DocumentExtractionError('EXTRACTION_OUTPUT_LIMIT', {
            stage: 'parser',
            reason: 'output-limit',
          }),
        );
      } else if (!settled) {
        errors.push(chunk);
      }
    });
    child.stdin.on('error', () => {
      // An early parser refusal may close stdin. Its close event supplies the safe error code.
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killGroup();
      if (failure) {
        reject(failure);
        return;
      }
      if (code !== 0) {
        reject(
          parserFailure(
            Buffer.concat(errors),
            profile !== 'development-subprocess-v1'
              ? 'PARSER_SANDBOX_UNAVAILABLE'
              : 'EXTRACTION_FAILED',
            parserSetupDiagnostic(Buffer.concat(errors)),
          ),
        );
        return;
      }
      try {
        if (errorSize !== 0) throw new DocumentExtractionError('INVALID_PARSER_RESPONSE');
        resolve(parseResult(Buffer.concat(output)));
      } catch (error) {
        reject(
          error instanceof DocumentExtractionError
            ? error
            : new DocumentExtractionError('INVALID_PARSER_RESPONSE'),
        );
      }
    });
    if (invocation.filter) {
      const filter = child.stdio[3];
      if (filter && 'end' in filter) {
        filter.on('error', () => {
          /* A refused sandbox closes the setup pipe. */
        });
        filter.end(invocation.filter);
      }
    }
    child.stdin.end(input);
  });
}
