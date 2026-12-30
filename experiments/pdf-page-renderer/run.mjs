/* global window, document, Worker */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer as httpServer, request as httpRequest } from 'node:http';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build, createServer as viteServer } from 'vite';
import { parentCsp, realmCsp, workerCsp } from './profile.mjs';
import { verifyStage } from './verify-stage.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const repo = resolve(here, '../..');
const artifact = resolve(repo, '.artifacts/pdf-renderer-proof');
const publicDir = resolve(artifact, 'public');
const dist = resolve(artifact, 'dist');
const modeOnly = process.argv.slice(2);
assert.ok(
  !modeOnly.length ||
    (modeOnly.length === 2 &&
      modeOnly[0] === '--mode' &&
      ['built', 'vite', 'forwarded'].includes(modeOnly[1])),
);
await mkdir(artifact, { recursive: true });
const stage = await verifyStage(here, publicDir);
const fixtures = JSON.parse(await readFile(resolve(here, 'fixture-index.json')));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const workerPath = (path) =>
  /(?:parse-worker|render-worker|wasm-probe|pdf\.worker|pdf\.renderer)/u.test(path);
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.pdf': 'application/pdf',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain',
  '.gz': 'application/gzip',
  '.xz': 'application/x-xz',
};
function headers(response, path, config) {
  const csp =
    config.role === 'parent'
      ? parentCsp(config.origin, config.realmOrigin)
      : workerPath(path)
        ? workerCsp(config.origin, config.blockWasm)
        : realmCsp(config.origin, config.parentOrigin);
  response.setHeader('Content-Security-Policy', csp);
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Origin-Agent-Cluster', '?1');
}
async function listen(server) {
  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', done);
  });
  return 'http://127.0.0.1:' + server.address().port;
}
async function boundedControl(promise) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Owned control did not reach expected request')),
          5000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
async function rendererSandboxObservation(browser) {
  const session = await browser.newBrowserCDPSession();
  try {
    const { processInfo } = await session.send('SystemInfo.getProcessInfo');
    const observations = [];
    for (const entry of processInfo.filter((entry) => entry.type === 'renderer')) {
      if (!Number.isSafeInteger(entry.id) || entry.id < 1) continue;
      const record = { type: 'renderer', status: 'unavailable' };
      try {
        const status = await readFile('/proc/' + entry.id + '/status', 'utf8');
        record.seccomp = /\nSeccomp:\s*([0-2])\n/u.exec(status)?.[1] ?? 'unavailable';
        record.noNewPrivs = /\nNoNewPrivs:\s*([01])\n/u.exec(status)?.[1] ?? 'unavailable';
        record.status = 'observed-owned-browser-process';
        try {
          const label = await readFile('/proc/' + entry.id + '/attr/current', 'utf8');
          record.appArmor = label.startsWith('legal-workbench-pdf-renderer-ci ')
            ? 'owned-userns-shim'
            : 'other';
        } catch {
          record.appArmor = 'unavailable';
        }
      } catch {
        /* process may have exited or proc may be unavailable */
      }
      observations.push(record);
    }
    return {
      scope: 'point-in-time owned renderer metadata; not complete OS confinement proof',
      observations,
    };
  } finally {
    await session.detach();
  }
}
const stop = (server) =>
  new Promise((done) => {
    server.closeAllConnections?.();
    server.close(done);
  });
async function filesBelow(root, prefix = '') {
  const values = [];
  for (const entry of await readdir(resolve(root, prefix), { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) values.push(...(await filesBelow(root, name + '/')));
    else {
      assert.ok(entry.isFile(), name);
      values.push(name);
    }
  }
  return values;
}
function dynamic(path, response, config) {
  if (config.role === 'parent' && path === '/fixtures/proof-config.json') {
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ realmOrigin: config.realmOrigin }));
    return true;
  }
  if (config.role === 'realm' && path === '/realm-config.mjs') {
    response.writeHead(200, { 'Content-Type': 'text/javascript' });
    response.end('export const parentOrigin=' + JSON.stringify(config.parentOrigin) + ';');
    return true;
  }
  return false;
}
async function staticServer(config) {
  const allowed = new Set(await filesBelow(dist));
  const requests = [];
  const server = httpServer((request, response) => {
    const path = new URL(request.url, 'http://owned.invalid').pathname;
    requests.push({ path, cookiePresent: Boolean(request.headers.cookie) });
    if (!config.origin || (config.role === 'parent' ? !config.realmOrigin : !config.parentOrigin)) {
      response.writeHead(503).end();
      return;
    }
    headers(response, path, config);
    if (request.method !== 'GET' || (config.role === 'realm' && request.headers.cookie)) {
      response.writeHead(403).end();
      return;
    }
    if (dynamic(path, response, config)) return;
    const name = path === '/' ? 'index.html' : path.slice(1);
    const roleAllowed =
      config.role === 'parent'
        ? !name.startsWith('pdfjs/') && name !== 'realm.html'
        : name.startsWith('assets/') ||
          name.startsWith('pdfjs/') ||
          ['realm.html', 'wasm-probe.mjs', 'THIRD_PARTY_NOTICES.txt'].includes(name);
    if (!roleAllowed || !allowed.has(name)) {
      response.writeHead(404).end();
      return;
    }
    void readFile(resolve(dist, name))
      .then((data) => {
        response.writeHead(200, {
          'Content-Type': mime[extname(name)] ?? 'application/octet-stream',
          'Content-Length': data.length,
        });
        response.end(data);
      })
      .catch(() => response.destroy());
  });
  const internal = await listen(server);
  return { internal, requests, config, stop: () => stop(server) };
}
const resources = [];
let browser;
const results = [];
try {
  await build({
    configFile: false,
    root: here,
    publicDir,
    build: {
      outDir: dist,
      emptyOutDir: true,
      sourcemap: false,
      rollupOptions: {
        input: { main: resolve(here, 'index.html'), realm: resolve(here, 'realm.html') },
      },
    },
    worker: { format: 'es' },
  });
  await writeFile(resolve(dist, 'wasm-probe.mjs'), await readFile(resolve(here, 'wasm-probe.mjs')));
  const ownedCiExecutable = process.env.PDF_RENDERER_PROOF_EXECUTABLE;
  if (ownedCiExecutable !== undefined)
    assert.equal(
      ownedCiExecutable,
      '/opt/legal-workbench-pdf-renderer-proof/chrome-headless-shell-linux64/chrome-headless-shell',
    );
  browser = await chromium.launch({
    headless: true,
    args: ['--enable-automation'],
    chromiumSandbox: true,
    ...(ownedCiExecutable ? { executablePath: ownedCiExecutable } : {}),
  });
  const cdp = await browser.newBrowserCDPSession();
  const { arguments: launchArguments } = await cdp.send('Browser.getBrowserCommandLine');
  const sandboxDisableFlags = launchArguments.filter((argument) =>
    [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-seccomp-filter-sandbox',
      '--disable-namespace-sandbox',
      '--disable-gpu-sandbox',
      '--single-process',
      '--no-zygote',
    ].some((flag) => argument === flag || argument.startsWith(flag + '=')),
  );
  assert.deepEqual(sandboxDisableFlags, []);
  await cdp.detach();
  for (const mode of ['built', 'vite', 'forwarded'].filter(
    (value) => !modeOnly.length || modeOnly[1] === value,
  )) {
    const parent = { role: 'parent' };
    const realm = { role: 'realm' };
    const built = await staticServer(parent);
    resources.push(built);
    let origin = built.internal;
    if (mode === 'vite') {
      const vite = await viteServer({
        configFile: false,
        root: here,
        publicDir,
        logLevel: 'warn',
        server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
        plugins: [
          {
            name: 'owned-parent-proof-only',
            configureServer(server) {
              server.middlewares.use((request, response, next) => {
                const path = new URL(request.url, 'http://owned.invalid').pathname;
                headers(response, path, parent);
                if (dynamic(path, response, parent)) return;
                if (path.startsWith('/pdfjs/') || path === '/realm.html') {
                  response.writeHead(404).end();
                  return;
                }
                next();
              });
            },
          },
        ],
      });
      resources.push({ stop: () => vite.close() });
      await vite.listen();
      origin = 'http://127.0.0.1:' + vite.httpServer.address().port;
    } else if (mode === 'forwarded') {
      const proxy = httpServer((incoming, outgoing) => {
        const upstream = httpRequest(
          built.internal + incoming.url,
          {
            method: incoming.method,
            headers: {
              host: new URL(built.internal).host,
              'x-forwarded-host': new URL(origin).host,
              'x-forwarded-proto': 'http',
            },
          },
          (response) => {
            outgoing.writeHead(response.statusCode, response.headers);
            response.pipe(outgoing);
          },
        );
        upstream.on('error', () => outgoing.destroy());
        incoming.pipe(upstream);
      });
      resources.push({ stop: () => stop(proxy) });
      origin = (await listen(proxy)).replace('127.0.0.1', 'localhost');
    }
    const isolated = await staticServer(realm);
    resources.push(isolated);
    const realmOrigin =
      mode === 'forwarded'
        ? isolated.internal
        : isolated.internal.replace('127.0.0.1', 'localhost');
    Object.assign(parent, { origin, realmOrigin });
    Object.assign(realm, { origin: realmOrigin, parentOrigin: origin });
    const context = await browser.newContext({ viewport: { width: 1100, height: 1000 } });
    await context.addCookies([
      { name: 'owned-parent-cookie', value: 'synthetic-only', url: origin },
    ]);
    const page = await context.newPage();
    const unexpected = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (
        ![origin, realmOrigin].includes(url.origin) ||
        /quickjs|pdf\.sandbox|pdf_viewer/u.test(url.pathname)
      )
        unexpected.push(url.pathname);
    });
    await page.goto(origin);
    await page.waitForFunction(() => Boolean(window.pdfRendererProof));
    const baselineFonts = await page.evaluate(() => document.fonts.size);
    const own = {
      mode,
      parentOrigin: origin,
      rendererOrigin: realmOrigin,
      cases: [],
      lifecycle: [],
    };
    for (const fixture of fixtures.cases) {
      const result = await page.evaluate(async ({ id, pageNumber }) => {
        try {
          return await window.pdfRendererProof.render(id, { pageNumber });
        } catch {
          return { state: 'refused', diagnostics: window.pdfRendererProof.diagnostics.slice(-3) };
        }
      }, fixture);
      await writeFile(
        resolve(artifact, 'exploratory-observations.json'),
        JSON.stringify(
          {
            mode,
            currentCase: fixture.id,
            result,
            completed: own.cases,
          },
          null,
          2,
        ) + '\n',
      );
      console.log(JSON.stringify({ phase: 'owned-case', mode, fixture: fixture.id, result }));
      // Strict current candidate refuses the pinned unsupported Redact warning.
      // This remains an appearance-adoption gate; do not relabel it faithful readiness.
      const expectedOutcome =
        fixture.id === 'unapplied-redaction' ? 'refused' : fixture.expectedOutcome;
      if (expectedOutcome !== 'observe') assert.equal(result.state, expectedOutcome, fixture.id);
      if (fixture.id === 'unapplied-redaction')
        assert.ok(result.diagnostics.some((item) => item.code === 'UNSUPPORTED_RENDER_WARNING'));
      if (['input_bound', 'input-over-5mib'].includes(fixture.id))
        assert.ok(result.diagnostics.some((d) => d.code === 'INPUT_BOUND'));
      if (['page_bound', 'pages-129'].includes(fixture.id))
        assert.ok(result.diagnostics.some((d) => d.code === 'PAGE_BOUND'));
      own.cases.push({ id: fixture.id, ...result });
      if (result.state === 'ready') {
        if (fixture.id === 'plain') own.rendererSandbox = await rendererSandboxObservation(browser);
        const image = resolve(
          artifact,
          mode + '-' + fixture.id + '-p' + fixture.pageNumber + '.png',
        );
        await page.frameLocator('iframe').locator('canvas').screenshot({ path: image });
        own.cases.at(-1).imageSha256 = digest(await readFile(image));
        assert.equal(await page.evaluate(() => document.fonts.size), baselineFonts);
        if (
          fixture.id === 'static-appearance' ||
          fixture.id === 'unapplied-redaction' ||
          fixture.id === 'blank-interleaved'
        ) {
          const frame = page.frames().find((frame) => frame.url().startsWith(realmOrigin));
          own.cases.at(-1).pixels = await frame.evaluate((id) => {
            const canvas = document.querySelector('canvas'),
              ctx = canvas.getContext('2d');
            if (id === 'static-appearance')
              return { blue: [...ctx.getImageData(170, 154, 1, 1).data].slice(0, 3) };
            const [x, y, w, h] =
              id === 'blank-interleaved' ? [0, 0, canvas.width, canvas.height] : [41, 129, 518, 28];
            const data = ctx.getImageData(x, y, w, h).data;
            let black = 0,
              white = 0;
            for (let i = 0; i < data.length; i += 4) {
              if (data[i] < 5 && data[i + 1] < 5 && data[i + 2] < 5) black++;
              if (data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255) white++;
            }
            return { blackFraction: black / (w * h), whiteFraction: white / (w * h) };
          }, fixture.id);
          const pixels = own.cases.at(-1).pixels;
          if (fixture.id === 'static-appearance') assert.deepEqual(pixels.blue, [31, 89, 204]);
          if (fixture.id === 'unapplied-redaction') assert.ok(pixels.blackFraction > 0.95);
          if (fixture.id === 'blank-interleaved') assert.equal(pixels.whiteFraction, 1);
        }
      }
      await clearAndConfirm(page, baselineFonts);
    }
    const mutated = await page.evaluate(() => window.pdfRendererProof.mutatingCallerControl());
    assert.equal(mutated.state, 'ready');
    const mutationImage = resolve(artifact, mode + '-caller-mutation.png');
    await page.frameLocator('iframe').locator('canvas').screenshot({ path: mutationImage });
    assert.equal(
      digest(await readFile(mutationImage)),
      own.cases.find((c) => c.id === 'plain').imageSha256,
    );
    own.lifecycle.push({ heldDigestCallerMutation: 'original-pixels-preserved' });
    await clearAndConfirm(page, baselineFonts);

    for (const reason of ['DENIED', 'IDENTITY_CHANGED', 'SOURCE_CHANGED']) {
      let release, entered;
      const enteredPromise = new Promise((done) => {
        entered = done;
      });
      const held = new Promise((done) => {
        release = done;
      });
      const delayed = async (route) => {
        entered();
        await held;
        await route.continue().catch(() => {});
      };
      await context.route('**/fixtures/plain.pdf', delayed);
      await page.evaluate(() => {
        window.pendingProof = window.pdfRendererProof.render('plain').then(
          () => 'unexpected',
          () => 'refused',
        );
      });
      await boundedControl(enteredPromise);
      await page.evaluate((code) => window.pdfRendererProof.clear(code), reason);
      release();
      assert.equal(await page.evaluate(() => window.pendingProof), 'refused');
      await context.unroute('**/fixtures/plain.pdf', delayed);
      await clearAndConfirm(page, baselineFonts);
      own.lifecycle.push({ reason, staleOriginalRefused: true });
    }
    // An old held worker/render cannot retain fonts/caches/ports or clear a newer owner realm.
    let release,
      entered,
      first = true;
    const enteredPromise = new Promise((done) => {
      entered = done;
    });
    const held = new Promise((done) => {
      release = done;
    });
    const delayedWorker = async (route) => {
      if (first) {
        first = false;
        entered();
        await held;
      }
      await route.continue().catch(() => {});
    };
    await context.route('**/pdfjs/build/pdf.renderer.mjs', delayedWorker);
    await page.evaluate(() => {
      window.pendingProof = window.pdfRendererProof.render('plain').then(
        () => 'unexpected',
        () => 'refused',
      );
    });
    await boundedControl(enteredPromise);
    await page.evaluate(() => window.pdfRendererProof.clear('DENIED'));
    assert.equal(await page.evaluate(() => window.pendingProof), 'refused');
    await clearAndConfirm(page, baselineFonts);
    const newer = await page.evaluate(() => window.pdfRendererProof.render('plain'));
    assert.equal(newer.state, 'ready');
    release();
    await context.unroute('**/pdfjs/build/pdf.renderer.mjs', delayedWorker);
    assert.equal(await page.locator('iframe').count(), 1);
    assert.equal(await page.evaluate(() => document.fonts.size), baselineFonts);
    own.lifecycle.push({ heldOldWorkerThenNewOwner: 'new-realm-preserved' });
    await clearAndConfirm(page, baselineFonts);
    // Actual uncaught error in a ready owner worker must revoke outer ready state too.
    assert.equal(
      (await page.evaluate(() => window.pdfRendererProof.render('plain'))).state,
      'ready',
    );
    const lateWorker = page.workers().find((worker) => /render-worker/u.test(worker.url()));
    assert.ok(lateWorker);
    await lateWorker.evaluate(() => {
      setTimeout(() => {
        throw new Error('OWNED_LATE_WORKER_FAULT');
      }, 0);
    });
    await page.waitForFunction(() => document.querySelectorAll('iframe').length === 0);
    assert.equal(
      await page.evaluate(() => window.pdfRendererProof.diagnostics.at(-1)?.code),
      'WORKER_FAILED',
    );
    await clearAndConfirm(page, baselineFonts);
    own.lifecycle.push({ lateReadyWorkerFault: 'outer-owner-revoked' });
    for (const module of ['pdf.worker.mjs', 'pdf.renderer.mjs']) {
      const pattern = '**/pdfjs/build/' + module;
      await context.route(pattern, (route) => route.abort());
      assert.equal(
        await page.evaluate(() =>
          window.pdfRendererProof.render('plain').then(
            () => false,
            () => true,
          ),
        ),
        true,
      );
      await context.unroute(pattern);
      await clearAndConfirm(page, baselineFonts);
      own.lifecycle.push({ module, startupFailureRefused: true });
    }
    // Visibly-used nonembedded Helvetica in the new owned control exercises actual font fallback.
    const fontPattern = '**/pdfjs/standard_fonts/*.ttf';
    let refusedFontRequests = 0;
    await context.route(fontPattern, (route) => {
      refusedFontRequests++;
      return route.abort();
    });
    assert.equal(
      await page.evaluate(() =>
        window.pdfRendererProof.render('static-appearance').then(
          () => false,
          () => true,
        ),
      ),
      true,
    );
    assert.ok(refusedFontRequests > 0);
    await context.unroute(fontPattern);
    await clearAndConfirm(page, baselineFonts);
    own.lifecycle.push({ fontFetchFailureRefused: true, requests: refusedFontRequests });
    assert.deepEqual(unexpected, []);
    assert.equal(
      isolated.requests.some((r) => r.cookiePresent || r.path.startsWith('/api/')),
      false,
    );
    results.push(own);
    await context.close();
    // Compile-only proof is explicitly narrower than exercising codec/color decoders.
    for (const blockWasm of [false, true]) {
      const config = { role: 'realm', parentOrigin: origin, blockWasm };
      const control = await staticServer(config);
      resources.push(control);
      const controlOrigin = control.internal.replace('127.0.0.1', new URL(realmOrigin).hostname);
      config.origin = controlOrigin;
      const probe = await browser.newPage();
      await probe.goto(controlOrigin + '/realm.html');
      const value = await probe.evaluate(
        () =>
          new Promise((done, reject) => {
            const worker = new Worker('/wasm-probe.mjs', { type: 'module' });
            const timer = setTimeout(() => {
              worker.terminate();
              reject(new Error('WASM control timeout'));
            }, 5000);
            worker.onmessage = ({ data }) => {
              clearTimeout(timer);
              worker.terminate();
              done(data);
            };
            worker.onerror = () => {
              clearTimeout(timer);
              worker.terminate();
              reject(new Error('WASM control failed'));
            };
            worker.postMessage('compile-only');
          }),
      );
      assert.equal(value.compiled, blockWasm ? 0 : 3);
      assert.equal(value.apiBlocked, true);
      assert.equal(
        control.requests.some((r) => r.path.startsWith('/api/')),
        false,
      );
      results.push({ mode, blockWasm, ...value, scope: 'CSP-compilation-only' });
      await probe.close();
    }
  }
  await writeFile(
    resolve(artifact, 'results.json'),
    JSON.stringify(
      {
        status: 'bounded-local-proof',
        version: '6.5.438',
        browserVersion: browser.version(),
        chromiumSandboxRequested: true,
        sandboxDisableFlags,
        sourceBaseCommit: 'a90966d0e683c221b9ef55fc0194cb1735618c3c',
        stage,
        results,
        gates: [
          'unapplied Redact static appearance refused by strict warning policy; faithful appearance support unproved',
          'independent final pixel/visual review',
          'full hostile decoder corpus',
          'hard OS process/memory proof',
          'product auth/origin installation integration',
          'actual complete release rights/source packaging',
        ],
      },
      null,
      2,
    ) + '\n',
  );
} finally {
  await browser?.close();
  for (const resource of resources.reverse()) await resource.stop();
}
async function clearAndConfirm(page, baselineFonts) {
  await page.evaluate(() => window.pdfRendererProof.clear('DENIED'));
  const deadline = Date.now() + 5000;
  while (page.frames().length !== 1 || page.workers().length) {
    if (Date.now() > deadline) throw new Error('Owner realm/worker teardown unconfirmed');
    await new Promise((done) => setTimeout(done, 20));
  }
  assert.equal(await page.locator('iframe').count(), 0);
  assert.equal(await page.evaluate(() => document.fonts.size), baselineFonts);
  assert.equal(
    await page.evaluate(() =>
      ['pdfjsLib', 'pdfjsWorker', 'pdfjsSandbox'].some((key) => key in window),
    ),
    false,
  );
}
