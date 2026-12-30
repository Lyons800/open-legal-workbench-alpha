import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseContract, type ProposalBindingProjection } from '@open-legal-workbench/contracts';
import { MAX_DOCUMENT_BYTES } from './extractor.js';
import {
  bindingParserInvocation,
  parserSetupDiagnostic,
  type ParserDiagnostic,
  type ParserProfile,
} from './parser-sandbox.js';

const parserPath = fileURLToPath(
  new URL('../../../../../services/documents/inspect_binding.py', import.meta.url),
);
const extractorPath = fileURLToPath(
  new URL('../../../../../services/documents/extract.py', import.meta.url),
);
const MAX_TEXT_BYTES = 2 * 1024 * 1024;
// JSON may escape each input control byte into six output bytes; include the paragraph view.
const MAX_OUTPUT_BYTES = 6 * MAX_TEXT_BYTES + 512 * 1024;
const MAX_ERROR_BYTES = 4096;
const TIMEOUT_MS = 5000;
const MAX_CONCURRENT_INSPECTIONS = 2;
let activeInspections = 0;

export class ProposalDocumentInspectionError extends Error {
  constructor(readonly diagnostic?: Readonly<ParserDiagnostic>) {
    super('SOURCE_BINDING_UNAVAILABLE');
    this.name = 'ProposalDocumentInspectionError';
  }
}

/** Explicit development adapter. Deployed compositions supply the isolated factory. */
export function inspectProposalDocument(
  bytes: Uint8Array,
  startByte: number,
  endByte: number,
): Promise<ProposalBindingProjection> {
  return inspectProposalWithProfile(bytes, startByte, endByte, 'development-subprocess-v1');
}

/** The optional bootstrap path is an owned-fixture seam, never an HTTP or environment setting. */
export function createProposalDocumentInspector(
  profile: ParserProfile,
  containerBootstrapPath?: string,
) {
  return (bytes: Uint8Array, startByte: number, endByte: number) =>
    inspectProposalWithProfile(
      bytes,
      startByte,
      endByte,
      profile,
      parserPath,
      containerBootstrapPath,
    );
}

/** Internal hostile-parser test seam, never configured through HTTP or environment. */
export async function inspectProposalWithProfile(
  bytes: Uint8Array,
  startByte: number,
  endByte: number,
  profile: ParserProfile,
  programPath: string = parserPath,
  containerBootstrapPath?: string,
): Promise<ProposalBindingProjection> {
  if (
    process.platform !== 'linux' ||
    !(bytes instanceof Uint8Array) ||
    !bytes.byteLength ||
    bytes.byteLength > MAX_DOCUMENT_BYTES ||
    !Number.isSafeInteger(startByte) ||
    !Number.isSafeInteger(endByte) ||
    startByte < 0 ||
    endByte <= startByte ||
    endByte > MAX_TEXT_BYTES
  )
    throw new ProposalDocumentInspectionError();
  if (activeInspections >= MAX_CONCURRENT_INSPECTIONS) throw new ProposalDocumentInspectionError();
  ++activeInspections;
  try {
    const input = Buffer.from(bytes);
    return await new Promise((resolve, reject) => {
      let invocation;
      try {
        invocation = bindingParserInvocation(
          profile,
          programPath,
          extractorPath,
          startByte,
          endByte,
          containerBootstrapPath,
        );
      } catch {
        reject(new ProposalDocumentInspectionError({ stage: 'invocation', reason: 'refused' }));
        return;
      }
      const child = spawn(invocation.command, [...invocation.arguments], {
        cwd: '/',
        shell: false,
        env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
        stdio: ['pipe', 'pipe', 'pipe', ...(invocation.filter ? ['pipe' as const] : [])],
        detached: true,
      });
      const chunks: Buffer[] = [];
      const errors: Buffer[] = [];
      let diagnostic: Readonly<ParserDiagnostic> | undefined;
      let outputSize = 0;
      let errorSize = 0;
      let failed = false;
      const killGroup = () => {
        try {
          if (child.pid) process.kill(-child.pid, 'SIGKILL');
        } catch {
          /* Already reaped. */
        }
      };
      const fail = (detail?: Readonly<ParserDiagnostic>): void => {
        if (failed) return;
        failed = true;
        diagnostic = detail ?? { stage: 'protocol', reason: 'refused' };
        chunks.length = 0;
        errors.length = 0;
        killGroup();
      };
      const timer = setTimeout(() => fail({ stage: 'parser', reason: 'timeout' }), TIMEOUT_MS);
      timer.unref();
      child.on('error', () => fail({ stage: 'launcher', reason: 'refused' }));
      child.stdout.on('data', (chunk: Buffer) => {
        outputSize += chunk.length;
        if (outputSize > MAX_OUTPUT_BYTES) fail({ stage: 'parser', reason: 'output-limit' });
        else if (!failed) chunks.push(chunk);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        errorSize += chunk.length;
        if (errorSize > MAX_ERROR_BYTES) fail({ stage: 'parser', reason: 'output-limit' });
        else if (!failed) errors.push(chunk);
        // Only a fixed category can leave this process boundary, never raw diagnostics.
      });
      child.stdin.on('error', () => {
        /* Early refusal is settled by close. */
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        killGroup();
        if (failed || code !== 0 || errorSize !== 0) {
          reject(
            new ProposalDocumentInspectionError(
              diagnostic ??
                (code !== 0
                  ? parserSetupDiagnostic(Buffer.concat(errors))
                  : { stage: 'protocol', reason: 'refused' }),
            ),
          );
          return;
        }
        try {
          const value: unknown = JSON.parse(
            new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
          );
          const result = parseContract('proposal-binding-projection', value);
          if (
            !result.extraction.normalizedText.isWellFormed() ||
            Buffer.byteLength(result.extraction.normalizedText, 'utf8') > MAX_TEXT_BYTES ||
            (result.selection.status === 'resolved' &&
              (!result.selection.paragraphText.isWellFormed() ||
                Buffer.byteLength(result.selection.paragraphText, 'utf8') > 65_536))
          )
            throw new ProposalDocumentInspectionError();
          resolve(result);
        } catch {
          reject(new ProposalDocumentInspectionError());
        }
      });
      if (invocation.filter) {
        const filter = child.stdio[3];
        if (filter && 'end' in filter) {
          filter.on('error', () => {
            /* Refused setup closes its pipe; close owns settlement. */
          });
          filter.end(invocation.filter);
        }
      }
      child.stdin.end(input);
    });
  } finally {
    --activeInspections;
  }
}
