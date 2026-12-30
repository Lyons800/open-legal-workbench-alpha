import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  PdfProcessError,
  runPdfProcess,
  spawnOwnedPdfProcess,
  stopOwnedPdfProcess,
} from './pdf-process.js';

const python = (source: string) => ({
  command: '/usr/bin/python3',
  arguments: ['-I', '-S', '-B', '-c', source],
});
// These are candidate-free trusted process controls, not an unconfined product parser path.
test('PDF controller preserves actual successful/nonzero outcomes and refuses a failed launcher', async () => {
  const result = await runPdfProcess(
    python('import sys;sys.stdout.write("owned")'),
    new Uint8Array(),
  );
  assert.equal(result.code, 0);
  assert.equal(result.output.toString(), 'owned');
  assert.equal(result.errors.length, 0);
  assert.equal((await runPdfProcess(python('raise SystemExit(7)'), new Uint8Array())).code, 7);
  await assert.rejects(
    runPdfProcess({ command: '/owned-missing-pdf-control', arguments: [] }, new Uint8Array()),
    (error: unknown) => error instanceof PdfProcessError && error.code === 'PDF_PARSER_UNAVAILABLE',
  );
});
test('PDF controller caps actual stdout and stderr without exposing raw process payloads', async () => {
  for (const [stream, size] of [
    ['stdout', 5 * 1024 * 1024 + 1],
    ['stderr', 4097],
  ] as const) {
    await assert.rejects(
      runPdfProcess(
        python(
          'import sys,time;sys.' +
            stream +
            '.buffer.write(b"x"*' +
            size +
            ');sys.' +
            stream +
            '.flush();time.sleep(30)',
        ),
        new Uint8Array(),
      ),
      (error: unknown) => error instanceof PdfProcessError && error.code === 'PDF_OUTPUT_LIMIT',
    );
  }
});
test('a dead PDF-control leader cannot leave its pipe-holding child or authorize unrelated group signals', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'owned-pdf-process-')),
    pidFile = join(directory, 'child.pid');
  const child =
    'import os,signal,time;signal.signal(signal.SIGTERM,signal.SIG_IGN);open(' +
    JSON.stringify(pidFile) +
    ',"w").write(str(os.getpid()));time.sleep(30)';
  const leader =
    'import os,subprocess,sys,time\nsubprocess.Popen([sys.executable,"-I","-S","-B","-c",' +
    JSON.stringify(child) +
    '])\nwhile not os.path.exists(' +
    JSON.stringify(pidFile) +
    '):time.sleep(0.005)\nos._exit(0)';
  const owned = spawnOwnedPdfProcess(python(leader)),
    unrelated = spawnOwnedPdfProcess(python('import time;time.sleep(30)'));
  try {
    await owned.exited;
    const pid = Number(await readFile(pidFile, 'utf8'));
    await stopOwnedPdfProcess(owned);
    const stat = await readFile('/proc/' + pid + '/stat', 'utf8').catch(() => null);
    assert.ok(
      stat === null || ['Z', 'X'].includes(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[0]!),
    );
    assert.equal(unrelated.child.exitCode, null);
    await assert.rejects(
      stopOwnedPdfProcess({ child: unrelated.child, exited: Promise.resolve() }),
      (error: unknown) =>
        error instanceof PdfProcessError && error.code === 'PDF_CLEANUP_UNCONFIRMED',
    );
    assert.equal(unrelated.child.exitCode, null);
  } finally {
    await stopOwnedPdfProcess(owned);
    await stopOwnedPdfProcess(unrelated);
    owned.child.stdin?.destroy();
    owned.child.stdout?.destroy();
    owned.child.stderr?.destroy();
    unrelated.child.stdin?.destroy();
    unrelated.child.stdout?.destroy();
    unrelated.child.stderr?.destroy();
    await rm(directory, { recursive: true, force: true });
  }
});
test('the actual product controller wall deadline stops an owned sleeping process', async () => {
  const start = Date.now();
  await assert.rejects(
    runPdfProcess(python('import time;time.sleep(30)'), new Uint8Array()),
    (error: unknown) => error instanceof PdfProcessError && error.code === 'PDF_TIMEOUT',
  );
  assert.ok(Date.now() - start >= 4800);
  assert.ok(Date.now() - start < 12000);
});
