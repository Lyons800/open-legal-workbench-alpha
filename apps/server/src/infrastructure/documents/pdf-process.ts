import { spawn, type ChildProcess } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import type { ParserInvocation } from './parser-sandbox.js';

export class PdfProcessError extends Error {
  constructor(
    readonly code:
      'PDF_PARSER_UNAVAILABLE' | 'PDF_TIMEOUT' | 'PDF_OUTPUT_LIMIT' | 'PDF_CLEANUP_UNCONFIRMED',
  ) {
    super(code);
    this.name = 'PdfProcessError';
  }
}
interface Owned {
  readonly child: ChildProcess;
  readonly exited: Promise<void>;
}
interface State {
  groupId: number | undefined;
  stopped: boolean;
  leaderExited: boolean;
  stopping?: Promise<void>;
}
const states = new WeakMap<Owned, State>();
const code = (error: unknown) =>
  error && typeof error === 'object' && 'code' in error ? error.code : undefined;
async function alive(state: State): Promise<boolean> {
  if (!state.groupId || state.stopped) return false;
  try {
    process.kill(-state.groupId, 0);
  } catch (error) {
    if (code(error) === 'ESRCH') return false;
    throw new PdfProcessError('PDF_CLEANUP_UNCONFIRMED');
  }
  if (state.leaderExited) {
    const replacement = await readFile('/proc/' + state.groupId + '/stat', 'utf8').catch(
      (error) => {
        if (code(error) === 'ENOENT') return null;
        throw new PdfProcessError('PDF_CLEANUP_UNCONFIRMED');
      },
    );
    if (replacement !== null) return false;
  }
  const members = await Promise.all(
    (await readdir('/proc'))
      .filter((name) => /^[0-9]+$/.test(name))
      .map(async (name) => {
        const text = await readFile('/proc/' + name + '/stat', 'utf8').catch(() => '');
        const fields = text.slice(text.lastIndexOf(')') + 2).split(' ');
        return Number(fields[2]) === state.groupId && Number(fields[3]) === state.groupId
          ? fields[0]
          : undefined;
      }),
  );
  return members.some((state) => state !== undefined && state !== 'Z' && state !== 'X');
}
function signal(record: Owned, name: NodeJS.Signals): void {
  const state = states.get(record);
  if (!state) throw new PdfProcessError('PDF_CLEANUP_UNCONFIRMED');
  if (!state.groupId || state.stopped) return;
  try {
    process.kill(-state.groupId, name);
  } catch (error) {
    if (code(error) !== 'ESRCH') throw new PdfProcessError('PDF_CLEANUP_UNCONFIRMED');
  }
}
export function spawnOwnedPdfProcess(invocation: ParserInvocation): Owned {
  const child = spawn(invocation.command, [...invocation.arguments], {
    cwd: '/',
    shell: false,
    detached: true,
    env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
    stdio: ['pipe', 'pipe', 'pipe', ...(invocation.filter ? ['pipe' as const] : [])],
  });
  const state: State = { groupId: child.pid, stopped: false, leaderExited: false };
  const exited = new Promise<void>((resolve, reject) => {
    child.once('error', () => reject(new PdfProcessError('PDF_PARSER_UNAVAILABLE')));
    child.once('exit', () => {
      state.leaderExited = true;
      resolve();
    });
  });
  void exited.catch(() => undefined);
  const record = Object.freeze({ child, exited });
  states.set(record, state);
  return record;
}
/** Private captured spawn record, replacement-leader and zombie rules match the reviewed browser
 * controller. No caller PID/group can be substituted. PDF's fixed filter also denies parser forks. */
export async function stopOwnedPdfProcess(record: Owned): Promise<void> {
  const state = states.get(record);
  if (!state) throw new PdfProcessError('PDF_CLEANUP_UNCONFIRMED');
  if (state.stopping) return state.stopping;
  state.stopping = (async () => {
    if (!state.groupId) {
      await record.exited.catch(() => undefined);
      state.stopped = true;
      return;
    }
    if (!(await alive(state))) {
      state.stopped = true;
      return;
    }
    signal(record, 'SIGKILL');
    const deadline = Date.now() + 1500;
    while (await alive(state)) {
      if (Date.now() >= deadline) throw new PdfProcessError('PDF_CLEANUP_UNCONFIRMED');
      await delay(10);
    }
    state.stopped = true;
    await record.exited.catch(() => undefined);
  })();
  return state.stopping;
}
export async function runPdfProcess(
  invocation: ParserInvocation,
  input: Uint8Array,
): Promise<{
  readonly code: number | null;
  readonly output: Buffer;
  readonly errors: Buffer;
}> {
  const record = spawnOwnedPdfProcess(invocation),
    child = record.child;
  const output: Buffer[] = [],
    errors: Buffer[] = [];
  let outputBytes = 0,
    errorBytes = 0,
    failure: PdfProcessError | undefined,
    settled = false;
  let notifyFailure: () => void = () => undefined;
  const failed = new Promise<void>((resolve) => {
    notifyFailure = resolve;
  });
  const fail = (error: PdfProcessError) => {
    if (!failure) {
      failure = error;
      notifyFailure();
    }
  };
  const closed = new Promise<number | null>((resolve) => {
    child.once('close', (exit) => resolve(exit));
    child.once('error', () => fail(new PdfProcessError('PDF_PARSER_UNAVAILABLE')));
  });
  const timer = setTimeout(() => fail(new PdfProcessError('PDF_TIMEOUT')), 5000);
  child.stdout!.on('data', (chunk: Buffer) => {
    outputBytes += chunk.length;
    if (outputBytes > 5 * 1024 * 1024) fail(new PdfProcessError('PDF_OUTPUT_LIMIT'));
    else if (!failure && !settled) output.push(chunk);
  });
  child.stderr!.on('data', (chunk: Buffer) => {
    errorBytes += chunk.length;
    if (errorBytes > 4096) fail(new PdfProcessError('PDF_OUTPUT_LIMIT'));
    else if (!failure && !settled) errors.push(chunk);
  });
  child.stdin!.on('error', () => {
    /* early fixed refusal can close its input */
  });
  if (invocation.filter) {
    const filter = child.stdio[3];
    if (filter && 'end' in filter) {
      filter.on('error', () => undefined);
      filter.end(invocation.filter);
    }
  }
  child.stdin!.end(input);
  try {
    await Promise.race([closed, failed]);
    await stopOwnedPdfProcess(record);
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    const exit = await Promise.race([
      closed,
      new Promise<never>((_, reject) => {
        closeTimer = setTimeout(() => reject(new PdfProcessError('PDF_CLEANUP_UNCONFIRMED')), 1500);
      }),
    ]).finally(() => clearTimeout(closeTimer));
    if (failure) throw failure;
    return Object.freeze({
      code: exit,
      output: Buffer.concat(output),
      errors: Buffer.concat(errors),
    });
  } finally {
    settled = true;
    clearTimeout(timer);
    try {
      await stopOwnedPdfProcess(record);
    } finally {
      child.stdin?.destroy();
      child.stdout?.destroy();
      child.stderr?.destroy();
    }
  }
}
