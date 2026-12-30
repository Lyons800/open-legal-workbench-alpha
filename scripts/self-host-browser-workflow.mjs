import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { parseContract } from '@open-legal-workbench/contracts';

const project = resolve(import.meta.dirname, '..');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const csp =
  "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

export const initialBrowserPhases = Object.freeze([
  'browser startup',
  'browser context',
  'browser initial navigation',
  'browser response status',
  'browser content security policy',
  'browser sign in request',
  'browser signed in state',
  'browser token exchange',
  'browser session inspection',
  'browser secure session cookie',
]);
const browserSurfaces = new Set([
  'workspace',
  'workspace-config',
  'workspace-login',
  'workspace-callback',
  'identity',
  'identity-authorization',
  'other-origin',
]);
const networkErrors = new Map([
  ['net::ERR_NAME_NOT_RESOLVED', 'name-resolution'],
  ['net::ERR_CONNECTION_REFUSED', 'connection-refused'],
  ['net::ERR_CONNECTION_RESET', 'connection-reset'],
  ['net::ERR_TIMED_OUT', 'timeout'],
  ['net::ERR_CONNECTION_TIMED_OUT', 'timeout'],
  ['net::ERR_ABORTED', 'aborted'],
  ['net::ERR_CERT_AUTHORITY_INVALID', 'certificate'],
  ['net::ERR_CERT_COMMON_NAME_INVALID', 'certificate'],
  ['net::ERR_CERT_DATE_INVALID', 'certificate'],
  ['net::ERR_SSL_PROTOCOL_ERROR', 'tls-protocol'],
  ['net::ERR_PROXY_CONNECTION_FAILED', 'proxy-connection'],
  ['net::ERR_TUNNEL_CONNECTION_FAILED', 'proxy-connection'],
  ['net::ERR_ADDRESS_UNREACHABLE', 'address-unreachable'],
]);
const browserErrorCodes = new Set([...networkErrors.values(), 'unknown-network']);
/** Classify request metadata only; no URL, path, query, token or raw browser exception escapes. */
export function browserRequestDiagnostic({ url, publicOrigin, issuerOrigin, errorText, status }) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  let surface = 'other-origin';
  if (parsed.origin === publicOrigin)
    surface =
      {
        '/api/auth/config': 'workspace-config',
        '/api/auth/login': 'workspace-login',
        '/api/auth/callback': 'workspace-callback',
      }[parsed.pathname] ?? 'workspace';
  else if (parsed.origin === issuerOrigin)
    surface = parsed.pathname === '/authorize' ? 'identity-authorization' : 'identity';
  if (typeof errorText === 'string')
    return Object.freeze({
      surface,
      type: 'network',
      code: networkErrors.get(errorText) ?? 'unknown-network',
    });
  if (Number.isInteger(status) && status >= 400 && status <= 599)
    return Object.freeze({ surface, type: 'http', status });
  return undefined;
}
export function initialBrowserFailureSummary(phase, diagnostic, tokenExchangeObserved) {
  if (!initialBrowserPhases.includes(phase)) return undefined;
  let event = 'none';
  if (diagnostic && browserSurfaces.has(diagnostic.surface)) {
    const keys = Object.keys(diagnostic).sort().join(',');
    if (
      keys === 'code,surface,type' &&
      diagnostic.type === 'network' &&
      browserErrorCodes.has(diagnostic.code)
    )
      event = `${diagnostic.surface}/${diagnostic.code}`;
    else if (
      keys === 'status,surface,type' &&
      diagnostic.type === 'http' &&
      Number.isInteger(diagnostic.status) &&
      diagnostic.status >= 400 &&
      diagnostic.status <= 599
    )
      event = `${diagnostic.surface}/http-${diagnostic.status}`;
  }
  return Object.freeze({
    phase,
    event,
    tokenExchange: tokenExchangeObserved === true ? 'observed' : 'not-observed',
  });
}

/** Pin the actual shipped UI's revision wire; creation and compatibility reads remain v2. */
function releaseNoteRevision(version, matterId, noteId) {
  assert.ok(version === 2 || version === 3, 'Unknown release note revision contract');
  return Object.freeze({
    contract: `matter-note-mutation-v${version}`,
    path: `/matters/${matterId}/notes-v${version}/${noteId}/versions`,
  });
}

/** Shared synthetic browser proof; owns no database, process or container administration. */
export async function runReleaseBrowserWorkflow({
  publicOrigin,
  issuerOrigin,
  principalId,
  tokenRequestCount,
  restartRuntime,
  restoreRuntime,
  requireRestoredSignIn = false,
  contentSearch = true,
  mixedFiles = contentSearch,
  evidenceNotes = true,
  noteRevisionVersion = 3,
  restartedNoteRevisionVersion = noteRevisionVersion,
  onResources,
  onStage = () => {},
  check = () => {},
  launchOptions = {},
}) {
  assert.equal(typeof requireRestoredSignIn, 'boolean');
  assert.equal(typeof evidenceNotes, 'boolean');
  assert.equal(typeof mixedFiles, 'boolean');
  assert.ok(!mixedFiles || contentSearch);
  // Validate both phases before launching a browser or issuing a request.
  releaseNoteRevision(noteRevisionVersion, 'owned', 'owned');
  releaseNoteRevision(restartedNoteRevisionVersion, 'owned', 'owned');
  let currentNoteRevisionVersion = noteRevisionVersion;
  assert.ok(!requireRestoredSignIn || typeof restoreRuntime === 'function');
  check();
  onStage('browser startup');
  const browser = await chromium.launch({
    headless: true,
    chromiumSandbox: false,
    timeout: 20_000,
    ...launchOptions,
  });
  onResources({ browser });
  onStage('browser context');
  const context = await browser.newContext({
    baseURL: publicOrigin,
    ignoreHTTPSErrors: true,
    viewport: { width: 1440, height: 1000 },
  });
  onResources({ browser, context });
  let foreignRequest = false;
  await context.route('**/*', (route) => {
    if (![publicOrigin, issuerOrigin].includes(new URL(route.request().url()).origin)) {
      foreignRequest = true;
      return route.abort();
    }
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  onStage('browser initial navigation');
  const response = await page.goto('/');
  onStage('browser response status');
  assert.equal(response.status(), 200);
  onStage('browser content security policy');
  assert.equal(response.headers()['content-security-policy'], csp);
  onStage('browser sign in request');
  await page.getByRole('button', { name: 'Sign in with your firm', exact: true }).click();
  onStage('browser signed in state');
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  onStage('browser token exchange');
  assert.ok(tokenRequestCount() > 0);
  const get = async (name, path) => {
    const result = await page.request.get(`/api${path}`);
    try {
      assert.equal(result.status(), 200);
      return parseContract(name, await result.json());
    } finally {
      await result.dispose();
    }
  };
  const write = async (name, path, action, status = 200) => {
    const pending = page.waitForResponse(
      (item) =>
        new URL(item.url()).pathname === `/api${path}` && item.request().method() === 'POST',
    );
    await action();
    const result = await pending;
    assert.equal(result.status(), status);
    return parseContract(name, await result.json());
  };
  onStage('browser session inspection');
  const session = await get('session', '/session');
  assert.equal(session.mode, 'oidc');
  assert.equal(session.principal.id, principalId);
  onStage('browser secure session cookie');
  const cookies = await context.cookies(publicOrigin);
  assert.ok(cookies.some((cookie) => cookie.httpOnly && cookie.secure));
  onStage('matter and original DOCX through UI');
  await page.getByRole('button', { name: 'Create matter', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Create a matter', exact: true });
  await dialog
    .getByRole('textbox', { name: 'Matter name', exact: true })
    .fill('Owned release acceptance matter');
  await dialog.getByRole('textbox', { name: 'Reference', exact: true }).fill('SYNTHETIC-RELEASE');
  await dialog.getByRole('combobox', { name: 'Jurisdiction', exact: true }).selectOption('ireland');
  const { matter } = await write(
    'matter-response',
    '/matters',
    () => dialog.getByRole('button', { name: 'Create matter', exact: true }).click(),
    201,
  );
  const fixturePath = join(project, 'experiments/document-engines/fixtures/01-plain.docx');
  const fixture = await readFile(fixturePath);
  const provenance = JSON.parse(
    await readFile(join(project, 'experiments/document-engines/fixture-manifest.json'), 'utf8'),
  );
  assert.equal(
    provenance.fixtures.find((item) => item.file === '01-plain.docx')?.sha256,
    hash(fixture),
  );
  // Hidden file inputs accept programmatic files even while the source list is still loading.
  // Wait for the same authorized readiness that enables the user's upload action.
  const upload = mixedFiles
    ? page.getByRole('button', { name: 'Upload files', exact: true })
    : page.locator('.matter-header').getByRole('button', { name: 'Upload source', exact: true });
  await expect(upload).toBeEnabled();
  const filename = 'Owned release source.docx';
  const input = mixedFiles ? 'Add source files' : 'Upload a DOCX or plain text source';
  const { job } = await write(
    mixedFiles ? 'ingestion-response-v2' : 'ingestion-response',
    `/matters/${matter.id}/${mixedFiles ? 'documents-v2' : 'documents'}`,
    () =>
      page.getByLabel(input, { exact: true }).setInputFiles({
        name: filename,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: fixture,
      }),
    202,
  );
  // A DOCX uploaded through the mixed workspace must still appear in the legacy job list.
  let documentId;
  await expect
    .poll(
      async () => {
        const { jobs } = await get('ingestion-list', `/matters/${matter.id}/ingestions`);
        const current = jobs.find((item) => item.id === job.id);
        assert.ok(current && !['failed', 'cancelled'].includes(current.status));
        documentId = current.documentId;
        return current.status;
      },
      { timeout: 25_000 },
    )
    .toBe('succeeded');
  const sources = page.getByRole('region', { name: 'Matter sources', exact: true });
  onStage('exact matter content search and passage inspection');
  const searchPath = `/api/matters/${matter.id}/source-search`;
  const search = async () => {
    const response = await page.request.post(searchPath, {
      headers: { Origin: publicOrigin },
      data: { query: 'notice period' },
    });
    try {
      assert.equal(response.status(), 200);
      return parseContract('source-search-response', await response.json());
    } finally {
      await response.dispose();
    }
  };
  const { document } = await get(
    'document-response',
    `/matters/${matter.id}/documents/${documentId}`,
  );
  const quote = contentSearch
    ? document.extractionVersion.normalizedText
    : 'The notice period is 30 days.';
  if (contentSearch) {
    await expect.poll(async () => (await search()).coverage.ready, { timeout: 25_000 }).toBe(1);
    if (mixedFiles) {
      // The mixed list refreshes independently of the ingestion and search endpoints.
      await expect(page.getByText('1 of 1 files with readable text', { exact: true })).toBeVisible({
        timeout: 25_000,
      });
      await page
        .getByRole('searchbox', { name: 'Search all files', exact: true })
        .fill('notice period');
      const result = await write(
        'mixed-source-search-response-v2',
        `/matters/${matter.id}/source-search-v2`,
        () =>
          page
            .locator('.combined-form')
            .getByRole('button', { name: 'Search', exact: true })
            .click(),
      );
      assert.equal(result.items.length, 1);
      const [hit] = result.items;
      assert.equal(hit.documentVersionId, documentId);
      assert.equal(hit.extractionVersionId, document.extractionVersion.id);
      assert.equal(hit.quote, quote);
      await page.getByRole('button', { name: `${filename} · passage`, exact: true }).click();
    } else {
      await sources.getByRole('button', { name: 'Search file content', exact: true }).click();
      await sources
        .getByRole('textbox', { name: 'Search file content', exact: true })
        .fill('notice period');
      await sources.getByRole('button', { name: 'Search', exact: true }).click();
      await sources
        .getByRole('button', { name: `Open passage in ${filename}`, exact: true })
        .click();
    }
    await expect(page.getByLabel(`Extracted text of ${filename}`, { exact: true })).toBeVisible();
  } else {
    // The genuine historical installation predates source search. Its normal evidence
    // flow is retained; the upgraded runtime is tested below before backup/restore.
    await sources
      .locator('.source-list')
      .getByRole('button')
      .filter({ has: page.getByText(filename, { exact: true }) })
      .click();
    await page.getByText('Locate a quotation', { exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Exact text from the source', exact: true })
      .fill(quote);
    await page.getByRole('button', { name: 'Locate passage', exact: true }).click();
  }
  const { evidence } = await write(
    'evidence-response',
    `/matters/${matter.id}/documents/${documentId}/evidence`,
    () => page.getByRole('button', { name: 'Save evidence', exact: true }).click(),
    201,
  );
  const checkOriginalBytes = async () => {
    const original = await page.request.get(
      `/api/matters/${matter.id}/documents/${documentId}/original`,
    );
    try {
      assert.equal(original.status(), 200);
      assert.equal(hash(await original.body()), hash(fixture));
    } finally {
      await original.dispose();
    }
  };
  await checkOriginalBytes();
  assert.equal(document.documentVersion.contentSha256, hash(fixture));
  assert.equal(evidence.documentVersionId, document.documentVersion.id);
  assert.equal(evidence.extractionVersionId, document.extractionVersion.id);
  assert.equal(
    Buffer.from(document.extractionVersion.normalizedText)
      .subarray(evidence.startByte, evidence.endByte)
      .toString(),
    quote,
  );
  let humanEvidenceNote = null;
  const createHumanEvidenceNote = async (captured) => {
    onStage('human-authored note with explicitly selected saved evidence');
    await page.goto(`/?matter=${matter.id}&view=assistant`);
    const assistant = page.getByRole('region', { name: 'Matter assistant', exact: true });
    // The genuine schema-20 package has the original toolbar; the current package
    // places secondary note actions in its menu. Exercise each actual shipped UI.
    const more = assistant.getByRole('button', { name: 'More actions', exact: true });
    const newNote = assistant.getByRole('button', { name: 'New note', exact: true });
    await expect(more.or(newNote)).toBeVisible();
    if (await more.isVisible()) {
      await more.click();
      await assistant.getByRole('menuitem', { name: 'New note', exact: true }).click();
    } else {
      await newNote.click();
    }
    await assistant
      .getByRole('textbox', { name: 'Title', exact: true })
      .fill('Owned human evidence note');
    await assistant
      .getByRole('textbox', { name: 'Note body', exact: true })
      .fill(
        'Authored synthetic interpretation; inspect the selected quotation. No legal acceptance claim.',
      );
    await assistant.locator('summary').filter({ hasText: 'Attach saved evidence' }).click();
    await assistant
      .getByRole('combobox', { name: 'Evidence source', exact: true })
      .selectOption(documentId);
    await assistant.locator(`input[type="checkbox"][data-evidence-id="${captured.id}"]`).check();
    await expect(
      assistant.getByRole('region', { name: 'Selected evidence', exact: true }),
    ).toBeVisible();
    await expect(assistant.getByRole('button', { name: 'Save note', exact: true })).toBeEnabled();
    const made = await write(
      'matter-note-mutation-v2',
      `/matters/${matter.id}/notes-v2`,
      () => assistant.getByRole('button', { name: 'Save note', exact: true }).click(),
      201,
    );
    assert.equal(made.note.versions[0].schemaVersion, 2);
    assert.deepEqual(made.note.versions[0].evidence, [captured]);
    await assistant.getByRole('button', { name: 'Edit note', exact: true }).click();
    await assistant
      .getByRole('textbox', { name: 'Note body', exact: true })
      .fill('A second authored interpretation retains the same immutable selected evidence.');
    const revision = releaseNoteRevision(currentNoteRevisionVersion, matter.id, made.note.id);
    const revised = await write(revision.contract, revision.path, () =>
      assistant.getByRole('button', { name: 'Save new version', exact: true }).click(),
    );
    assert.equal(revised.note.latestVersion, 2);
    for (const version of revised.note.versions) {
      assert.equal(version.schemaVersion, 2);
      assert.equal(version.origin, null);
      assert.deepEqual(version.evidence, [captured]);
      assert.equal(version.sources[0].documentVersionId, captured.documentVersionId);
      assert.equal(version.sources[0].extractionVersionId, captured.extractionVersionId);
    }
    humanEvidenceNote = revised.note;
  };
  const inspectHumanEvidenceNote = async (captured) => {
    assert.ok(humanEvidenceNote);
    const note = await get(
      'matter-note-detail-v2',
      `/matters/${matter.id}/notes-v2/${humanEvidenceNote.id}`,
    );
    assert.deepEqual(note, humanEvidenceNote);
    await page.goto(`/?matter=${matter.id}&view=assistant&note=${humanEvidenceNote.id}`);
    const attached = page
      .getByRole('region', { name: 'Human-selected evidence', exact: true })
      .locator(`li[data-evidence-id="${captured.id}"]`);
    await expect(attached).toBeVisible();
    await attached.getByRole('button', { name: 'Show in source', exact: true }).click();
    const exactSource = page.getByRole('complementary', { name: 'Exact source', exact: true });
    await expect(exactSource).toBeVisible();
    await expect(exactSource.locator('mark')).toHaveText(captured.quote);
    await exactSource.getByRole('button', { name: 'Back to work', exact: true }).click();
  };
  if (evidenceNotes) {
    await createHumanEvidenceNote(evidence);
    await inspectHumanEvidenceNote(evidence);
  }
  onStage('review and task through UI');
  await page
    .getByRole('navigation', { name: 'Matter sections' })
    .getByRole('link', { name: 'Reviews', exact: true })
    .click();
  const reviews = page.getByRole('region', { name: 'Matter reviews', exact: true });
  await reviews.getByRole('button', { name: 'Create a review', exact: true }).click();
  await reviews
    .getByRole('textbox', { name: 'Review name', exact: true })
    .fill('Owned release review');
  await reviews
    .getByRole('textbox', { name: /Review instructions/u })
    .fill('Inspect this owned synthetic source.');
  await reviews
    .getByRole('checkbox', { name: new RegExp(filename.replaceAll('.', '\\.')) })
    .check();
  const { review } = await write(
    'review-response',
    `/matters/${matter.id}/reviews`,
    () =>
      reviews
        .locator('form')
        .filter({ has: page.getByRole('textbox', { name: 'Review name', exact: true }) })
        .getByRole('button', { name: 'Create review', exact: true })
        .click(),
    201,
  );
  await page
    .getByRole('navigation', { name: 'Matter sections' })
    .getByRole('link', { name: 'Tasks', exact: true })
    .click();
  await page.getByRole('button', { name: 'New task', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Title', exact: true })
    .fill('Inspect the release source');
  await page
    .getByRole('textbox', { name: 'Instructions', exact: true })
    .fill('Owned manual continuation task.');
  await page
    .getByRole('combobox', { name: 'Review subject', exact: true })
    .selectOption(review.review.id);
  const taskMutation = await write('work-task-mutation', `/matters/${matter.id}/tasks`, () =>
    page.getByRole('button', { name: 'Create task', exact: true }).click(),
  );
  const task = taskMutation.task;
  onStage('version-bound review table and human answer through UI');
  await page.goto(`/?matter=${matter.id}&view=reviews`);
  await page.getByRole('button', { name: 'Criteria library', exact: true }).click();
  await page.getByRole('button', { name: 'New criteria set', exact: true }).click();
  const criteriaForm = page.getByRole('form', { name: 'New criteria set', exact: true });
  await criteriaForm
    .getByRole('textbox', { name: 'Criteria title', exact: true })
    .fill('Owned release criteria');
  await criteriaForm
    .getByRole('textbox', { name: 'Instructions', exact: true })
    .fill('Answer using exact source evidence.');
  await criteriaForm
    .getByRole('textbox', { name: 'Provenance', exact: true })
    .fill('Original synthetic release acceptance question.');
  await criteriaForm
    .getByRole('textbox', { name: 'Question text', exact: true })
    .fill('What notice period is written?');
  const criteriaMutation = await write(
    'review-criteria-mutation',
    `/matters/${matter.id}/criteria-sets`,
    () => criteriaForm.getByRole('button', { name: 'Save criteria set', exact: true }).click(),
  );
  const criteriaSetId = criteriaMutation.criteria.set.id;
  await page.getByRole('button', { name: 'Review tables', exact: true }).click();
  await page.getByRole('button', { name: 'New table', exact: true }).click();
  const tableForm = page.getByRole('form', { name: 'New review table', exact: true });
  await tableForm
    .getByRole('textbox', { name: 'Table title', exact: true })
    .fill('Owned release review table');
  await tableForm
    .getByRole('combobox', { name: 'Criteria set', exact: true })
    .selectOption(criteriaSetId);
  await tableForm
    .getByRole('combobox', { name: 'Criteria version', exact: true })
    .selectOption('1');
  await tableForm.getByRole('checkbox', { name: filename, exact: true }).check();
  const tableMutation = await write(
    'review-table-mutation',
    `/matters/${matter.id}/review-tables`,
    () => tableForm.getByRole('button', { name: 'Create table', exact: true }).click(),
  );
  const detail = tableMutation.table;
  const row = detail.table.inputDocuments[0],
    criterion = detail.criteriaVersion.criteria[0];
  const tableHref = `/?matter=${matter.id}&view=reviews&table=${detail.table.id}`;
  await page
    .locator(
      `button[data-row-id="${row.documentVersionId}"][data-criterion-id="${criterion.id}"]:visible`,
    )
    .click();
  const inspector = page.getByRole('region', { name: 'Cell inspection', exact: true });
  await inspector.getByRole('textbox', { name: 'Answer value', exact: true }).fill('30 days');
  await inspector.locator(`input[data-span-id="${evidence.id}"]`).check();
  await inspector
    .getByRole('textbox', { name: 'Rationale', exact: true })
    .fill('Owned observation of the exact persisted source.');
  const cellPath = `/matters/${matter.id}/review-tables/${detail.table.id}/rows/${row.documentVersionId}/cells/${criterion.id}`;
  await write('review-table-mutation', `${cellPath}/change`, () =>
    inspector.getByRole('button', { name: 'Save answer', exact: true }).click(),
  );
  await inspector.getByRole('combobox', { name: 'Decision', exact: true }).selectOption('accepted');
  await inspector
    .getByRole('textbox', { name: 'Reviewer note', exact: true })
    .fill('Owned release acceptance observation.');
  await write('review-table-mutation', `${cellPath}/change`, () =>
    inspector.getByRole('button', { name: 'Record decision', exact: true }).click(),
  );
  const before = (
    await get('review-table-response', `/matters/${matter.id}/review-tables/${detail.table.id}`)
  ).table;
  assert.equal(before.cells[0].answer.value.text, '30 days');
  assert.equal(before.cells[0].decision.disposition, 'accepted');
  assert.equal(before.cells[0].answer.spanIds[0], evidence.id);
  const historyBefore = await get('review-table-cell-history', `${cellPath}/history`);
  onStage('browser runtime restart begin');
  check();
  await restartRuntime({ matterId: matter.id, documentId, tableId: detail.table.id });
  currentNoteRevisionVersion = restartedNoteRevisionVersion;
  let searchEvidence = contentSearch ? evidence : null;
  const assertRetained = async (restored = false) => {
    const cycle = restored ? 'browser restored' : 'browser restarted';
    onStage(`${cycle} navigation`);
    await page.goto(tableHref);
    onStage(`${cycle} signed in state`);
    await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
    onStage(`${cycle} session inspection`);
    assert.equal((await get('session', '/session')).principal.id, principalId);
    onStage(`${cycle} retained table`);
    const after = (
      await get('review-table-response', `/matters/${matter.id}/review-tables/${detail.table.id}`)
    ).table;
    assert.deepEqual(after, before);
    onStage(`${cycle} retained history`);
    assert.deepEqual(await get('review-table-cell-history', `${cellPath}/history`), historyBefore);
    onStage(`${cycle} retained document`);
    assert.deepEqual(
      (await get('document-response', `/matters/${matter.id}/documents/${documentId}`)).document,
      document,
    );
    onStage(`${cycle} retained source search and exact evidence`);
    await expect.poll(async () => (await search()).coverage.ready, { timeout: 25_000 }).toBe(1);
    const retainedSearch = await search();
    const retainedHit = retainedSearch.items.find((hit) => hit.documentVersionId === documentId);
    assert.ok(retainedHit);
    assert.equal(retainedHit.quote, document.extractionVersion.normalizedText);
    assert.equal(retainedHit.extractionVersionId, document.extractionVersion.id);
    if (!searchEvidence) {
      const captured = await page.request.post(
        `/api/matters/${matter.id}/documents/${documentId}/evidence`,
        {
          headers: { Origin: publicOrigin },
          data: { startByte: retainedHit.startByte, endByte: retainedHit.endByte },
        },
      );
      try {
        assert.equal(captured.status(), 201);
        searchEvidence = parseContract('evidence-response', await captured.json()).evidence;
      } finally {
        await captured.dispose();
      }
    }
    assert.equal(retainedHit.quoteSha256, searchEvidence.quoteSha256);
    assert.deepEqual(
      (
        await get(
          'evidence-response',
          `/matters/${matter.id}/documents/${documentId}/evidence/${searchEvidence.id}`,
        )
      ).evidence,
      searchEvidence,
    );
    assert.deepEqual(
      (
        await get(
          'evidence-response',
          `/matters/${matter.id}/documents/${documentId}/evidence/${evidence.id}`,
        )
      ).evidence,
      evidence,
    );
    onStage(`${cycle} retained original bytes`);
    await checkOriginalBytes();
    onStage(`${cycle} retained review`);
    assert.deepEqual(
      (await get('review-response', `/matters/${matter.id}/reviews/${review.review.id}`)).review,
      review,
    );
    onStage(`${cycle} retained task`);
    assert.deepEqual(
      (await get('work-task-response', `/matters/${matter.id}/tasks/${task.id}`)).task,
      task,
    );
    onStage(`${cycle} retained cell`);
    await page
      .locator(
        `button[data-row-id="${row.documentVersionId}"][data-criterion-id="${criterion.id}"]:visible`,
      )
      .click();
    await expect(inspector.getByRole('textbox', { name: 'Answer value', exact: true })).toHaveValue(
      '30 days',
    );
    onStage(`${cycle} retained human note and exact selected evidence`);
    if (!humanEvidenceNote) await createHumanEvidenceNote(searchEvidence);
    await inspectHumanEvidenceNote(searchEvidence);
  };
  await assertRetained();
  if (restoreRuntime) {
    onStage('browser runtime fresh volume restore begin');
    await restoreRuntime();
    if (requireRestoredSignIn) {
      onStage('browser recovered session remains revoked');
      const denied = await page.request.get('/api/session');
      try {
        assert.equal(denied.status(), 401);
      } finally {
        await denied.dispose();
      }
      onStage('browser recovered fresh sign in');
      await page.goto('/');
      await page.getByRole('button', { name: 'Sign in with your firm', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
    }
    await assertRetained(true);
  }
  onStage('browser foreign request boundary');
  assert.equal(foreignRequest, false);
  onStage('browser runtime final check');
  check();
  return { sourceFixtureSha256: hash(fixture) };
}
