// Resolve the same service graph that was tested, without embedding a build context or host paths.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [destination, app, db, pdf, answers] = process.argv.slice(2);
const images = { app, setup: app, ingestion: app, db, 'pdf-text': pdf, answers };
for (const image of Object.values(images)) {
  assert.match(
    image,
    /^(?:ghcr\.io\/[a-z0-9._/-]+@sha256:[a-f0-9]{64}|workbench-(?:app|db|pdf-text|answers):[a-f0-9]{7,40})$/,
  );
}
mkdirSync(destination);
for (const file of ['LICENSE', 'NOTICE']) copyFileSync(file, join(destination, file));
copyFileSync('ops/preview/quickstart.md', join(destination, 'README.md'));
copyFileSync('ops/preview/recovery.md', join(destination, 'recovery.md'));
for (const mode of ['manual', 'ollama', 'openai']) {
  const files = ['-f', 'compose.yaml'];
  if (mode !== 'manual') files.push('-f', 'compose.' + mode + '.yaml');
  const { services, volumes, secrets } = JSON.parse(
    execFileSync(
      'docker',
      [
        'compose',
        ...files,
        'config',
        '--no-interpolate',
        '--no-path-resolution',
        '--no-normalize',
        '--format',
        'json',
      ],
      { encoding: 'utf8' },
    ),
  );
  const names = Object.keys(images).filter((name) => name !== 'answers' || mode !== 'manual');
  assert.deepEqual(Object.keys(services).sort(), names.sort());
  for (const [name, service] of Object.entries(services)) {
    assert.ok(service.build && !service.image);
    delete service.build;
    service.image = images[name];
    // Local tags must never resolve to an unrelated public image on a missing import.
    if (service.image.startsWith('workbench-')) service.pull_policy = 'never';
  }
  assert.equal(!!secrets, mode === 'openai');
  if (secrets) assert.ok(secrets.openai_api_key.file.startsWith('${WORKBENCH_OPENAI_KEY_FILE:?'));
  const config = JSON.stringify({ services, volumes, secrets }, null, 2);
  const output = join(destination, mode === 'manual' ? 'compose.yaml' : mode + '.yaml');
  writeFileSync(output, config + '\n');
  execFileSync('docker', ['compose', '-p', 'verify', '-f', output, 'config', '--quiet'], {
    env: { ...process.env, WORKBENCH_OPENAI_KEY_FILE: '/run/unused/placeholder' },
  });
}
