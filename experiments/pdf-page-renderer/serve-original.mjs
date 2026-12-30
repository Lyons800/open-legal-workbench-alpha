import { once } from 'node:events';
import { cp, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'vite';
import { realmCsp, workerCsp } from './profile.mjs';
import { verifyStage } from './verify-stage.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const types = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.wasm', 'application/wasm'],
  ['.bcmap', 'application/octet-stream'],
  ['.pfb', 'application/octet-stream'],
  ['.ttf', 'font/ttf'],
  ['.icc', 'application/octet-stream'],
  ['.txt', 'text/plain; charset=utf-8'],
]);

// Serve only these three verified source files. Keep the rest of the stage private.
const sourceNames = [
  'fonts-liberation_1.07.4-11.dsc',
  'fonts-liberation_1.07.4.orig.tar.gz',
  'fonts-liberation_1.07.4-11.debian.tar.xz',
];
const noticesPath = '/THIRD_PARTY_NOTICES.txt';

function configuredOrigin(input) {
  const url = new URL(input);
  if (
    url.origin !== input ||
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))
  )
    throw new Error('Use a canonical HTTPS origin for the PDF renderer');
  return input;
}

async function exactFiles(directory, prefix, files) {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, item.name);
    const name = prefix + item.name;
    if (item.isDirectory()) await exactFiles(path, name + '/', files);
    else if (item.isFile() && types.has(extname(item.name))) files.set(name, path);
    else if (!item.isFile()) throw new Error('Unexpected renderer asset');
  }
}

export async function startOriginalPdfRenderer({ origin, parentOrigin, stage, port }) {
  configuredOrigin(parentOrigin);
  const parent = new URL(parentOrigin);
  if (
    origin === undefined &&
    (port !== 0 || parent.protocol !== 'http:' || parent.hostname !== '127.0.0.1')
  )
    throw new Error('An explicit renderer origin is required');
  if (origin !== undefined) configuredOrigin(origin);
  let realm = origin === undefined ? null : new URL(origin);
  if (realm?.hostname === parent.hostname)
    throw new Error('The PDF renderer requires a different hostname');
  const dist = await mkdtemp(join(tmpdir(), 'legal-original-pdf-'));
  let server;
  try {
    const snapshot = join(dist, 'verified-assets');
    await cp(stage, snapshot, { recursive: true, errorOnExist: true, force: false });
    const verified = await verifyStage(here, snapshot);
    if (verified.sourceArchives !== sourceNames.length)
      throw new Error('Review the Liberation source download list');
    const web = join(dist, 'web');
    await build({
      configFile: false,
      root: here,
      publicDir: false,
      logLevel: 'error',
      build: {
        outDir: web,
        emptyOutDir: true,
        rollupOptions: { input: { realm: join(here, 'realm.html') } },
      },
      worker: { format: 'es' },
    });
    const files = new Map([
      ['/realm.html', join(web, 'realm.html')],
      [noticesPath, join(snapshot, 'THIRD_PARTY_NOTICES.txt')],
    ]);
    await exactFiles(join(web, 'assets'), '/assets/', files);
    await exactFiles(join(snapshot, 'pdfjs'), '/pdfjs/', files);
    const assets = new Map();
    for (const [name, file] of files)
      assets.set(name, { data: await readFile(file), type: types.get(extname(file)) });
    const sourcePaths = sourceNames.map((name) => '/sources/liberation/' + name);
    for (const name of sourceNames)
      assets.set('/sources/liberation/' + name, {
        data: await readFile(join(snapshot, 'sources/liberation', name)),
        type: 'application/octet-stream',
        attachment: name,
      });
    server = createServer((request, response) => {
      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('Origin-Agent-Cluster', '?1');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.setHeader('Referrer-Policy', 'no-referrer');
      response.setHeader(
        'Cross-Origin-Resource-Policy',
        request.url === '/realm.html' ? 'cross-origin' : 'same-origin',
      );
      if (
        request.method !== 'GET' ||
        request.headers.host !== realm?.host ||
        request.headers.cookie !== undefined ||
        request.headers.authorization !== undefined
      ) {
        response.writeHead(403).end();
        return;
      }
      if (request.url === '/realm-config.mjs') {
        response.writeHead(200, { 'Content-Type': types.get('.mjs') });
        response.end('export const parentOrigin=' + JSON.stringify(parentOrigin) + ';');
        return;
      }
      const file = assets.get(request.url);
      if (!file) {
        response.writeHead(404).end();
        return;
      }
      response.setHeader(
        'Content-Security-Policy',
        request.url === '/realm.html'
          ? realmCsp(realm.origin, parentOrigin, configuredOrigin)
          : workerCsp(realm.origin, false, configuredOrigin),
      );
      if (file.attachment)
        response.setHeader('Content-Disposition', 'attachment; filename="' + file.attachment + '"');
      if (request.url.endsWith('.ttf'))
        response.setHeader('Link', '<' + noticesPath + '>; rel="license"');
      response.writeHead(200, { 'Content-Type': file.type });
      if (request.url === noticesPath) {
        // Keep the hashed stage unchanged. Use the configured origin, never request headers.
        response.write(file.data);
        response.end(
          '\n\nLiberation Fonts 1.07.4 source downloads\n' +
            sourcePaths.map((path) => realm.origin + path).join('\n') +
            '\n',
        );
        return;
      }
      response.end(file.data);
    });
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    realm ??= new URL('http://localhost:' + server.address().port);
    return {
      origin: realm.origin,
      close: async () => {
        await new Promise((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
        await rm(dist, { recursive: true, force: true });
      },
    };
  } catch (error) {
    server?.close();
    await rm(dist, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      origin: { type: 'string' },
      'app-origin': { type: 'string' },
      stage: { type: 'string' },
      port: { type: 'string' },
    },
  });
  const port = Number(values.port);
  if (
    !values.origin ||
    !values['app-origin'] ||
    !values.stage ||
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535
  )
    throw new Error('Specify --origin, --app-origin, --stage and --port');
  const renderer = await startOriginalPdfRenderer({
    origin: values.origin,
    parentOrigin: values['app-origin'],
    stage: resolve(values.stage),
    port,
  });
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => {
      void renderer.close();
    });
  console.log('PDF renderer listening on loopback');
}
