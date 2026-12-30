import { test, expect } from './fixtures.js';
import type { Route } from '@playwright/test';
import { parseContract } from '@open-legal-workbench/contracts';
import { responseGate } from './support/response-gate.js';
import { get, createMatter, uploadText } from './support/api.js';
import { sourceCaretPoint, nativeSourceSelection } from './support/native-source-selection.js';
import { sourceHighlightText } from './support/source-highlight.js';
import {
  prepareInspection,
  openInspection,
  wheelReading,
  characterRect,
  wheelCharacterToTop,
  emptySourceRegistry,
  inspectionQuote,
  readingMarker,
} from './support/source-inspection.js';

test('inspection resumes fresh exact source, scroll and prior keyboard focus through repeated checks', async ({
  page,
}) => {
  const { matter, id, source, paper, hit } = await openInspection(page);
  const scroll = await wheelReading(page, paper);
  const gate = await responseGate(page, `/api/matters/${matter.id}/documents/${id}`, 'GET', {
    all: true,
  });
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await gate.captured()).status).toBe(200);
    await expect(source).toHaveCount(0);
    await emptySourceRegistry(page);
    await gate.release();
    await expect(source).toBeVisible();
    await expect(source).toBeFocused();
    expect(await paper.evaluate((element) => element.scrollTop)).toBe(scroll);
    await expect.poll(() => sourceHighlightText(source)).toBe(hit.quote);
    expect((await nativeSourceSelection(source)).quote).toBe('');
  } finally {
    await gate.dispose();
  }
  const session = await responseGate(page, '/api/session', 'GET', { all: true });
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await session.captured()).status).toBe(200);
    await expect(source).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await session.release();
    await expect(source).toBeFocused();
    expect(await paper.evaluate((element) => element.scrollTop)).toBe(scroll);
  } finally {
    await session.dispose();
  }
});

for (const intent of ['pointer', 'key', 'focus'] as const) {
  test(`inspection resumes reading while later ${intent} intent owns focus across outer concealment`, async ({
    page,
  }) => {
    const { source, paper } = await openInspection(page);
    const scroll = await wheelReading(page, paper);
    const gate = await responseGate(page, '/api/session', 'GET');
    try {
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      expect((await gate.captured()).status).toBe(200);
      await expect(source).toHaveCount(0);
      await emptySourceRegistry(page);
      if (intent === 'pointer') await page.locator('.workspace-loading > .muted').click();
      if (intent === 'key') await page.keyboard.press('Escape');
      if (intent === 'focus') {
        const target = page.getByRole('button', { name: 'Sign out', exact: true });
        await target.focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
      }
      await gate.release();
      await expect(source).toBeVisible();
      await expect(source).not.toBeFocused();
      expect(await paper.evaluate((element) => element.scrollTop)).toBe(scroll);
      if (intent === 'focus')
        await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeFocused();
    } finally {
      await gate.dispose();
    }
  });
}

for (const width of [820, 390]) {
  test(`inspection preserves an exact Unicode reading anchor after concealed wrap to ${width}px`, async ({
    page,
  }) => {
    const { source, paper, text } = await openInspection(page);
    const offset = text.indexOf(readingMarker);
    await wheelCharacterToTop(page, source, paper, offset);
    const before = await characterRect(source, offset);
    const gate = await responseGate(page, '/api/session', 'GET');
    try {
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      expect((await gate.captured()).status).toBe(200);
      await expect(source).toHaveCount(0);
      await page.setViewportSize({ width, height: 1000 });
      await gate.release();
      await expect(source).toBeVisible();
      await expect(source).toHaveJSProperty('textContent', text);
      await expect
        .poll(async () => Math.abs((await characterRect(source, offset)).delta - before.delta))
        .toBeLessThanOrEqual(2);
      await expect(source).toBeFocused();
    } finally {
      await gate.dispose();
    }
  });
}

test('inspection resumes a new native Unicode draft span from fresh canonical bytes without native range replay', async ({
  page,
}) => {
  const { matter, id, source, paper, text } = await openInspection(page);
  const start = text.indexOf(inspectionQuote),
    end = start + inspectionQuote.length;
  await wheelCharacterToTop(page, source, paper, start, 90);
  const from = await sourceCaretPoint(source, end),
    to = await sourceCaretPoint(source, start);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
  expect((await nativeSourceSelection(source)).quote).toBe(inspectionQuote);
  await expect.poll(() => sourceHighlightText(source)).toBe(inspectionQuote);
  const bytes = `Bytes ${Buffer.byteLength(text.slice(0, start))}–${Buffer.byteLength(text.slice(0, end))}`;
  await expect(page.locator('.passage-meta')).toContainText(bytes);
  const gate = await responseGate(page, `/api/matters/${matter.id}/documents/${id}`, 'GET', {
    all: true,
  });
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await gate.captured()).status).toBe(200);
    await expect(source).toHaveCount(0);
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');
    await gate.release();
    await expect(source).toBeVisible();
    await expect.poll(() => sourceHighlightText(source)).toBe(inspectionQuote);
    await expect(page.locator('.passage-meta')).toContainText(bytes);
    expect((await nativeSourceSelection(source)).quote).toBe('');
  } finally {
    await gate.dispose();
  }
});

test('inspection remains concealed after a lost source response and resumes only on explicit authorized retry', async ({
  page,
}) => {
  const { matter, id, source, paper } = await openInspection(page);
  const scroll = await wheelReading(page, paper);
  let evidenceWrites = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/evidence'))
      ++evidenceWrites;
  });
  const gate = await responseGate(page, `/api/matters/${matter.id}/documents/${id}`, 'GET', {
    all: true,
  });
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await gate.captured()).status).toBe(200);
    await gate.abortDelivery();
  } finally {
    await gate.dispose();
  }
  await expect(source).toHaveCount(0);
  await emptySourceRegistry(page);
  const retry = page
    .getByRole('region', { name: 'Source reader', exact: true })
    .getByRole('button', { name: 'Try again', exact: true });
  await expect(retry).toBeVisible();
  let automaticReads = 0;
  page.on('request', (request) => {
    if (
      request.method() === 'GET' &&
      new URL(request.url()).pathname === `/api/matters/${matter.id}/documents/${id}`
    )
      ++automaticReads;
  });
  const session = await responseGate(page, '/api/session', 'GET');
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await session.captured()).status).toBe(200);
    await session.release();
    await expect(page.getByRole('list', { name: 'Search results', exact: true })).toBeVisible();
    await expect(retry).toBeVisible();
    await expect(source).toHaveCount(0);
    expect(automaticReads).toBe(0);
  } finally {
    await session.dispose();
  }
  await retry.click();
  await expect(source).toBeVisible();
  await expect(source).toBeFocused();
  expect(await paper.evaluate((element) => element.scrollTop)).toBe(scroll);
  expect(evidenceWrites).toBe(0);
});

test('inspection denial clears exact continuation and a later grant cannot silently reopen it', async ({
  page,
  control,
}) => {
  const { matter, id, source, result } = await openInspection(page);
  await control.setSourceAccess(matter.id, id, false);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(source).toHaveCount(0);
  await expect(result).toHaveCount(0);
  await emptySourceRegistry(page);
  await expect(page.getByRole('region', { name: 'Source reader', exact: true })).toContainText(
    'unavailable',
  );
  await control.setSourceAccess(matter.id, id, true);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(result).toBeVisible();
  await expect(source).toHaveCount(0);
});

for (const cancel of ['query', 'close', 'page'] as const) {
  test(`inspection late fresh-source response cannot undo a later ${cancel} choice`, async ({
    page,
  }) => {
    const { matter, id, source, query } = await openInspection(page, { dense: cancel === 'page' });
    const gate = await responseGate(page, `/api/matters/${matter.id}/documents/${id}`, 'GET', {
      all: true,
    });
    try {
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      expect((await gate.captured()).status).toBe(200);
      await expect(source).toHaveCount(0);
      if (cancel === 'query') {
        await query.fill('ownedmissingterm');
        await query.press('Enter');
      }
      if (cancel === 'close')
        await page.getByRole('button', { name: 'Search file content', exact: true }).click();
      if (cancel === 'page')
        await page.getByRole('button', { name: 'Next page', exact: true }).click();
      await gate.release();
      await expect(source).toHaveCount(0);
      if (cancel === 'query') {
        await expect(query).toHaveValue('ownedmissingterm');
        await expect(page.getByRole('status')).toContainText('No matching passages');
      }
      if (cancel === 'page')
        await expect(page.getByRole('button', { name: 'First page', exact: true })).toBeEnabled();
    } finally {
      await gate.dispose();
    }
  });
}

test('inspection browser Back and Forward cancel the target while the actual session Activity is concealed', async ({
  page,
}) => {
  const { source, other, id } = await openInspection(page, { history: true });
  expect(new URL(page.url()).searchParams.get('document')).toBe(id);
  const gate = await responseGate(page, '/api/session', 'GET');
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await gate.captured()).status).toBe(200);
    await expect(source).toHaveCount(0);
    await page.goBack();
    await expect.poll(() => new URL(page.url()).searchParams.get('document')).toBe(other);
    await page.goForward();
    await expect.poll(() => new URL(page.url()).searchParams.get('document')).toBe(id);
    await gate.release();
    await expect(
      page.getByRole('textbox', { name: 'Search file content', exact: true }),
    ).toBeVisible();
    await expect(source).toHaveCount(0);
    await emptySourceRegistry(page);
  } finally {
    await gate.dispose();
  }
});

test('inspection actual principal replacement discards query and passage even with an authorized source grant', async ({
  page,
  control,
}) => {
  const { matter, source } = await openInspection(page);
  const peer = await control.createPeerSession(matter.id);
  const cookie = (await page.context().cookies()).find(
    (item) => item.name === 'legal_local_session',
  );
  if (!cookie) throw new Error('The owned identity cookie must exist.');
  await page.context().addCookies([{ ...cookie, value: peer.token }]);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.principal-name')).toContainText('Synthetic browser peer solicitor');
  expect((await get(page, 'session', '/session')).principal.id).toBe(peer.principalId);
  await expect(page.getByRole('button', { name: 'Files', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Search file content', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Search file content', exact: true })).toHaveValue(
    '',
  );
  await expect(source).toHaveCount(0);
  await emptySourceRegistry(page);
});

test('inspection late source reply cannot cross an actual matter navigation', async ({ page }) => {
  const { matter, id, source } = await openInspection(page);
  const other = await createMatter(page, 'other inspection scope');
  await uploadText(page, other.id, 'Owned other matter source.txt', 'OWNED OTHER MATTER ONLY\n');
  // Populate the actual shell's current authorized matter links.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(source).toBeVisible();
  const gate = await responseGate(page, `/api/matters/${matter.id}/documents/${id}`, 'GET', {
    all: true,
  });
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await gate.captured()).status).toBe(200);
    await page
      .getByRole('navigation', { name: 'Matters', exact: true })
      .getByRole('link')
      .filter({ hasText: other.title })
      .click();
    await gate.release();
    await expect.poll(() => new URL(page.url()).searchParams.get('matter')).toBe(other.id);
    await expect(source).toHaveCount(0);
    expect(await page.locator('body').textContent()).not.toContain(inspectionQuote);
    await emptySourceRegistry(page);
  } finally {
    await gate.dispose();
  }
});

test('inspection delayed deliberate open cannot steal focus from a later query-field choice', async ({
  page,
}) => {
  const { matter, id, result, source, query } = await prepareInspection(page);
  const gate = await responseGate(page, `/api/matters/${matter.id}/documents/${id}`, 'GET', {
    all: true,
  });
  try {
    await result.click();
    expect((await gate.captured()).status).toBe(200);
    await query.click();
    await gate.release();
    await expect(source).toBeVisible();
    await expect(query).toBeFocused();
    await expect(source).not.toBeFocused();
  } finally {
    await gate.dispose();
  }
});

test('inspection waits for the actual current-session barrier before requesting a resumed exact source', async ({
  page,
}) => {
  const { matter, id, source } = await openInspection(page);
  const path = `/api/matters/${matter.id}/documents/${id}`;
  let reads = 0;
  page.on('request', (request) => {
    if (request.method() === 'GET' && new URL(request.url()).pathname === path) ++reads;
  });
  const gate = await responseGate(page, '/api/session', 'GET');
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await gate.captured()).status).toBe(200);
    await expect(source).toHaveCount(0);
    expect(reads).toBe(0);
    await gate.release();
    await expect(source).toBeVisible();
    expect(reads).toBeGreaterThan(0);
  } finally {
    await gate.dispose();
  }
});

test('inspection fresh saved-evidence arrival preserves manual reading position and never repeats its write', async ({
  page,
}) => {
  const { source, paper, hit } = await openInspection(page);
  let writes = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/evidence'))
      ++writes;
  });
  await page.getByRole('button', { name: 'Save evidence', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Show source passage', exact: true }),
  ).toBeEnabled();
  const scroll = await wheelReading(page, paper);
  const gate = await responseGate(page, '/api/session', 'GET');
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await gate.captured()).status).toBe(200);
    await expect(source).toHaveCount(0);
    await gate.release();
    await expect(source).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Show source passage', exact: true }),
    ).toBeEnabled();
    await expect.poll(() => sourceHighlightText(source)).toBe(hit.quote);
    expect(await paper.evaluate((element) => element.scrollTop)).toBe(scroll);
    expect(writes).toBe(1);
  } finally {
    await gate.dispose();
  }
});

test('inspection rejects a schema-valid changed canonical source and never replays invalid continuation', async ({
  page,
}) => {
  const { matter, id, source, result } = await openInspection(page);
  const path = `/api/matters/${matter.id}/documents/${id}`;
  const matcher = (url: URL) => url.pathname === path;
  const corrupt = async (route: Route) => {
    const response = await route.fetch();
    try {
      const body = parseContract('document-response', await response.json());
      body.document.extractionVersion.normalizedText += '\nOWNED_SCHEMA_VALID_FOREIGN_TEXT';
      await route.fulfill({ response, json: body });
    } finally {
      await response.dispose();
    }
  };
  await page.route(matcher, corrupt);
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(source).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Source reader', exact: true })).toContainText(
      'could not be verified',
    );
    expect(await page.locator('body').textContent()).not.toContain(
      'OWNED_SCHEMA_VALID_FOREIGN_TEXT',
    );
    await emptySourceRegistry(page);
  } finally {
    await page.unroute(matcher, corrupt);
  }
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(result).toBeVisible();
  await expect(source).toHaveCount(0);
  await result.click();
  await expect(source).toBeFocused();
});

test('inspection retains the reading point when a breakpoint changes only reader padding', async ({
  page,
}, info) => {
  const { source, paper, text } = await openInspection(page);
  await page.getByRole('button', { name: 'Close evidence', exact: true }).click();
  const offset = text.indexOf(readingMarker);
  await wheelCharacterToTop(page, source, paper, offset);
  const before = {
    ...(await characterRect(source, offset)),
    width: (await source.boundingBox())!.width,
  };
  const gate = await responseGate(page, '/api/session', 'GET');
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await gate.captured()).status).toBe(200);
    await expect(source).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 1000 });
    await gate.release();
    await expect(source).toBeVisible();
    const after = {
      ...(await characterRect(source, offset)),
      width: (await source.boundingBox())!.width,
    };
    await info.attach('owned-padding-geometry', {
      body: JSON.stringify({ before, after }),
      contentType: 'application/json',
    });
    expect(
      Math.abs(after.width - before.width),
      'Setup must hold source width fixed across the paper-padding breakpoint.',
    ).toBeLessThan(0.5);
    expect(
      Math.abs(after.delta - before.delta),
      'Same reading point must survive changed content origin, even when text width stays fixed.',
    ).toBeLessThanOrEqual(2);
  } finally {
    await gate.dispose();
  }
});
