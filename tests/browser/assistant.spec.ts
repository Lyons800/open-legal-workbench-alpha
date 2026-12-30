import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { assertSpan, get, post, unicodeText } from './support/api.js';
import {
  assistant,
  assistantHref,
  assistantPath,
  assistantRunPath,
  currentNote,
  configureAssistantProcessor,
  expectAssistantEvicted,
  notesPath,
  openAssistantQuestion,
  openAssistantDocuments,
  seedAssistant,
  startAssistantQuestion,
  waitForAssistantResult,
  waitForAssistantRun,
} from './support/matter-assistant.js';
import { responseGate } from './support/response-gate.js';
import { expectNoOverflow, signIn } from './support/ui.js';
import { captureWorkspaceWidths } from './support/workspace-captures.js';

test('selected exact Unicode sources produce an inspectable answer and only an explicit edited note save', async ({
  page,
  control,
  surface,
}) => {
  await signIn(page);
  const seed = await seedAssistant(page, 'assistant exact human save', true);
  await control.approveMatterProcessing(
    seed.matter.id,
    seed.sources.map((source) => source.documentVersionId),
  );
  await openAssistantQuestion(page, seed.matter.id, seed.sources);
  await captureWorkspaceWidths(page, surface, 'assistant-question');
  await openAssistantDocuments(page);
  await expect(
    assistant(page).getByRole('checkbox', { name: /Owned assistant source\.txt/u }),
  ).toHaveCount(2);
  await page.keyboard.press('Escape');
  const run = await startAssistantQuestion(page, seed.matter.id);
  const result = await waitForAssistantResult(page, seed.matter.id, run.id);
  expect(result.outcome).toBe('answered');
  expect(result.sources).toHaveLength(2);
  expect(result.spans).toHaveLength(1);
  expect(result.spans[0]!.documentVersionId).toBe(seed.documentId);
  assertSpan(result.spans[0]!, unicodeText, result.spans[0]!.quote);
  expect((await get(page, 'matter-note-list', notesPath(seed.matter.id))).notes).toEqual([]);
  await expect(
    assistant(page).getByRole('heading', { name: 'Suggested answer', exact: true }),
  ).toBeVisible();
  const cited = result.spans[0]!;
  const citationIdentity = assistant(page)
    .getByRole('region', { name: 'Citations', exact: true })
    .locator('[data-document-version-id]');
  await expect(citationIdentity).toHaveCount(1);
  await expect(citationIdentity).toHaveAttribute(
    'data-document-version-id',
    cited.documentVersionId,
  );
  await expect(citationIdentity).toHaveAttribute(
    'data-extraction-version-id',
    cited.extractionVersionId,
  );
  await expect(
    citationIdentity.getByText('Owned assistant source.txt', { exact: true }),
  ).toBeVisible();
  await expect(citationIdentity).toContainText(cited.documentVersionId.slice(0, 8));
  await expect(citationIdentity).toContainText(cited.extractionVersionId.slice(0, 8));
  await captureWorkspaceWidths(page, surface, 'assistant-answer');
  await assistant(page)
    .getByRole('button', { name: 'Show in source', exact: true })
    .first()
    .click();
  await expect(assistant(page).locator('mark')).toHaveText(result.spans[0]!.quote);
  const exactSource = assistant(page).getByRole('complementary', {
    name: 'Exact source',
    exact: true,
  });
  const sourceIdentity = exactSource.locator('[data-document-version-id]');
  await expect(sourceIdentity).toHaveAttribute('data-document-version-id', cited.documentVersionId);
  await expect(sourceIdentity).toHaveAttribute(
    'data-extraction-version-id',
    cited.extractionVersionId,
  );
  await expect(
    sourceIdentity.getByText('Owned assistant source.txt', { exact: true }),
  ).toBeVisible();
  await captureWorkspaceWidths(page, surface, 'assistant-source');
  await assistant(page).getByRole('button', { name: 'Back to work', exact: true }).click();
  // Identical filenames must remain distinguishable when inspecting the uncited selected input.
  const bindings = assistant(page)
    .getByRole('region', { name: 'Request status', exact: true })
    .locator('.assistant-bindings');
  await bindings.locator('summary').click();
  await bindings
    .locator('li')
    .filter({ has: page.getByText(seed.uncitedDocumentId, { exact: true }) })
    .getByRole('button', { name: 'Inspect source', exact: true })
    .click();
  const uncited = result.sources.find(
    (source) => source.documentVersionId === seed.uncitedDocumentId,
  )!;
  await expect(sourceIdentity).toHaveAttribute(
    'data-document-version-id',
    uncited.documentVersionId,
  );
  await expect(sourceIdentity).toHaveAttribute(
    'data-extraction-version-id',
    uncited.extractionVersionId,
  );
  await expect(
    sourceIdentity.getByText('Owned assistant source.txt', { exact: true }),
  ).toBeVisible();
  await exactSource.getByText('Document and extraction versions', { exact: true }).click();
  await expect(exactSource.getByText(uncited.documentVersionId, { exact: true })).toBeVisible();
  await expect(exactSource.getByText(uncited.extractionVersionId, { exact: true })).toBeVisible();
  await expect(exactSource.locator('mark')).toHaveCount(0);
  await assistant(page).getByRole('button', { name: 'Back to work', exact: true }).click();
  await bindings.locator('summary').click();
  await assistant(page).getByRole('button', { name: 'Save as note', exact: true }).click();
  await assistant(page)
    .getByRole('textbox', { name: 'Title', exact: true })
    .fill('Owned reviewed source summary');
  const humanBody =
    'Owned human revision after inspecting the exact quotation. This is not legal acceptance.';
  await assistant(page).getByRole('textbox', { name: 'Note body', exact: true }).fill(humanBody);
  await captureWorkspaceWidths(page, surface, 'assistant-note-draft');
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api${notesPath(seed.matter.id)}` &&
      response.request().method() === 'POST',
  );
  await assistant(page).getByRole('button', { name: 'Save note', exact: true }).click();
  const mutation = parseContract('matter-note-mutation', await (await saved).json());
  expect(mutation.note.latestVersion).toBe(1);
  expect(mutation.note.versions[0]).toMatchObject({
    body: humanBody,
    createdBy: control.principalId,
    origin: { runId: run.id, resultId: result.id, resultContentSha256: result.contentSha256 },
  });
  expect(mutation.note.versions[0]!.sources).toEqual(result.sources);
  expect(await control.matterAssistantRequestCount(run.id)).toBe(1);
  await page.reload();
  await expect(assistant(page).getByText(humanBody, { exact: true })).toBeVisible();
  await captureWorkspaceWidths(page, surface, 'assistant-note');
  expect((await currentNote(page, seed.matter.id, mutation.note.id)).versions[0]!.origin).toEqual(
    mutation.note.versions[0]!.origin,
  );
});

test('held matter request survives reload and cancellation cannot publish the late answer', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedAssistant(page, 'assistant cancellation');
  await control.approveMatterProcessing(
    seed.matter.id,
    seed.sources.map((source) => source.documentVersionId),
  );
  await control.configureMatterAssistantResponse(seed.matter.id, { hold: true });
  await openAssistantQuestion(page, seed.matter.id, seed.sources);
  const run = await startAssistantQuestion(page, seed.matter.id);
  await expect.poll(() => control.matterAssistantRequestCount(run.id)).toBe(1);
  await page.reload();
  await expect(
    assistant(page).getByRole('button', { name: 'Cancel request', exact: true }),
  ).toBeEnabled();
  await assistant(page).getByRole('button', { name: 'Cancel request', exact: true }).click();
  await control.releaseMatterAssistantResponse(run.id);
  await waitForAssistantRun(page, seed.matter.id, run.id, 'cancelled');
  await expect(
    assistant(page).getByRole('heading', { name: 'Suggested answer', exact: true }),
  ).toHaveCount(0);
  expect((await get(page, 'matter-note-list', notesPath(seed.matter.id))).notes).toEqual([]);
  expect(await control.matterAssistantRequestCount(run.id)).toBe(1);
});

for (const mode of ['foreign', 'refusal', 'unassessed'] as const) {
  test(`${mode} matter response cannot become a usable answer or note`, async ({
    page,
    control,
  }) => {
    await signIn(page);
    const seed = await seedAssistant(page, `assistant ${mode}`);
    await control.approveMatterProcessing(
      seed.matter.id,
      seed.sources.map((source) => source.documentVersionId),
    );
    await control.configureMatterAssistantResponse(seed.matter.id, { mode });
    await openAssistantQuestion(page, seed.matter.id, seed.sources);
    const run = await startAssistantQuestion(page, seed.matter.id);
    if (mode === 'unassessed') {
      const result = await waitForAssistantResult(page, seed.matter.id, run.id);
      expect(result.outcome).toBe('unassessed');
      expect(result.spans).toEqual([]);
    } else await waitForAssistantRun(page, seed.matter.id, run.id, 'failed');
    await expect(
      assistant(page).getByRole('button', { name: 'Save as note', exact: true }),
    ).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('owned private diagnostic');
    expect((await get(page, 'matter-note-list', notesPath(seed.matter.id))).notes).toEqual([]);
    expect(await control.matterAssistantRequestCount(run.id)).toBe(1);
  });
}

test('lost admission acknowledgement retries the identical command without another dispatch', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedAssistant(page, 'assistant admission unknown');
  await control.approveMatterProcessing(
    seed.matter.id,
    seed.sources.map((source) => source.documentVersionId),
  );
  await openAssistantQuestion(page, seed.matter.id, seed.sources);
  const path = `/api${assistantPath(seed.matter.id)}/runs`;
  const gate = await responseGate(page, path, 'POST', { sameOriginPost: true });
  const commands: unknown[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === path && request.method() === 'POST')
      commands.push(request.postDataJSON());
  });
  try {
    await assistant(page).getByRole('button', { name: 'Request answer', exact: true }).click();
    const original = parseContract('matter-assistant-run-response', (await gate.captured()).body);
    await gate.abortDelivery();
    await expect(
      assistant(page).getByRole('button', { name: 'Retry same request', exact: true }),
    ).toBeEnabled();
    await assistant(page).getByRole('button', { name: 'Retry same request', exact: true }).click();
    await waitForAssistantResult(page, seed.matter.id, original.run.id);
    await expect(
      assistant(page).getByRole('heading', { name: 'Suggested answer', exact: true }),
    ).toBeVisible();
    expect(commands).toHaveLength(2);
    expect(commands[1]).toEqual(commands[0]);
    expect(
      (await get(page, 'matter-assistant-run-list', `${assistantPath(seed.matter.id)}/runs`)).runs,
    ).toHaveLength(1);
    expect(await control.matterAssistantRequestCount(original.run.id)).toBe(1);
  } finally {
    await gate.dispose();
  }
});

test('revoking an uncited source evicts a result-derived note and every version despite edited prose', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedAssistant(page, 'assistant full restriction union');
  await control.approveMatterProcessing(
    seed.matter.id,
    seed.sources.map((source) => source.documentVersionId),
  );
  await openAssistantQuestion(page, seed.matter.id, seed.sources);
  const run = await startAssistantQuestion(page, seed.matter.id);
  const result = await waitForAssistantResult(page, seed.matter.id, run.id);
  expect(result.outcome).toBe('answered');
  const created = await post(
    page,
    'matter-note-mutation',
    notesPath(seed.matter.id),
    {
      noteId: crypto.randomUUID(),
      operationId: crypto.randomUUID(),
      title: 'Owned restricted result note',
      body: 'Owned restricted initial prose.',
      sources: result.sources,
      origin: { runId: run.id, resultId: result.id, resultContentSha256: result.contentSha256 },
    },
    201,
  );
  const edited = await post(
    page,
    'matter-note-mutation',
    `${notesPath(seed.matter.id)}/${created.note.id}/versions`,
    {
      operationId: crypto.randomUUID(),
      expectedVersion: 1,
      title: 'Owned edited restricted note',
      body: 'Owned edited restricted prose still inherits every source.',
    },
    200,
  );
  expect(edited.note.versions[1]!.sources).toEqual(result.sources);
  await page.goto(assistantHref(seed.matter.id, { noteId: created.note.id }));
  await expect(
    assistant(page).getByText('Owned edited restricted prose still inherits every source.', {
      exact: true,
    }),
  ).toBeVisible();
  await assistant(page).getByRole('button', { name: 'Edit note', exact: true }).click();
  await assistant(page)
    .getByRole('textbox', { name: 'Note body', exact: true })
    .fill('Owned restricted dirty draft.');
  await control.setSourceAccess(seed.matter.id, seed.uncitedDocumentId, false);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expectAssistantEvicted(page, [
    'Owned restricted dirty draft.',
    'Owned edited restricted prose still inherits every source.',
    result.explanation,
  ]);
  for (const path of [
    assistantRunPath(seed.matter.id, run.id),
    `${assistantRunPath(seed.matter.id, run.id)}/result`,
    `${assistantRunPath(seed.matter.id, run.id)}/sources/${seed.documentId}`,
    `${notesPath(seed.matter.id)}/${created.note.id}`,
    `${notesPath(seed.matter.id)}/${created.note.id}/sources/${seed.documentId}`,
  ]) {
    const response = await page.request.get(`/api${path}`);
    expect(response.status()).toBe(404);
    await response.dispose();
  }
});

test('processor approval requirements remain visible after closing the processor picker', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedAssistant(page, 'assistant approval feedback');
  await openAssistantQuestion(page, seed.matter.id, seed.sources);
  await expect(
    assistant(page).getByRole('dialog', { name: 'Choose processor', exact: true }),
  ).toHaveCount(0);
  await expect(assistant(page).getByRole('status')).toHaveText(
    'Processing approval is required for every selected source.',
  );
  await expect(
    assistant(page).getByRole('button', { name: 'Request answer', exact: true }),
  ).toBeDisabled();
  await expect(assistant(page).getByText(/will be sent to/u)).toHaveCount(0);
});

test('processing revocation after preflight blocks dispatch while preserving the readable question draft', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedAssistant(page, 'assistant processing race');
  await control.approveMatterProcessing(
    seed.matter.id,
    seed.sources.map((source) => source.documentVersionId),
  );
  const question = 'Owned question remains available after processing permission changes.';
  await openAssistantQuestion(page, seed.matter.id, seed.sources, question);
  await expect(
    assistant(page).getByRole('button', { name: 'Request answer', exact: true }),
  ).toBeEnabled();
  await control.revokeMatterProcessing(seed.matter.id);
  const rejected = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/api${assistantPath(seed.matter.id)}/runs`,
  );
  await assistant(page).getByRole('button', { name: 'Request answer', exact: true }).click();
  expect((await rejected).status()).toBe(403);
  await expect(assistant(page).getByRole('textbox', { name: 'Question', exact: true })).toHaveValue(
    question,
  );
  expect(
    (await get(page, 'matter-assistant-run-list', `${assistantPath(seed.matter.id)}/runs`)).runs,
  ).toEqual([]);
});

test('an unsupported selected source keeps the draft and explains the supported formats', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedAssistant(page, 'assistant source format refusal');
  await control.approveMatterProcessing(
    seed.matter.id,
    seed.sources.map((source) => source.documentVersionId),
  );
  const question = 'Owned draft remains after a source format refusal.';
  await openAssistantQuestion(page, seed.matter.id, seed.sources, question);
  let attempts = 0;
  await page.route(`**/api${assistantPath(seed.matter.id)}/runs`, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    attempts++;
    return route.fulfill({
      status: 409,
      json: {
        error: {
          code: 'SOURCE_PROFILE_UNSUPPORTED',
          message:
            'Selected-source questions support DOCX and TXT documents. Review your selection.',
        },
      },
    });
  });
  await assistant(page).getByRole('button', { name: 'Request answer', exact: true }).click();
  await expect(
    assistant(page).getByText(
      'Selected-source questions support DOCX and TXT documents. Review your selection. Your question is kept.',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(assistant(page).getByRole('textbox', { name: 'Question', exact: true })).toHaveValue(
    question,
  );
  await openAssistantDocuments(page);
  await expect(
    assistant(page).locator(`input[data-document-id="${seed.documentId}"]`),
  ).toBeChecked();
  expect(attempts).toBe(1);
});

test('assistant source selection, result inspection and note draft fit desktop tablet and phone', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedAssistant(page, 'assistant responsive keyboard');
  await control.approveMatterProcessing(
    seed.matter.id,
    seed.sources.map((source) => source.documentVersionId),
  );
  await openAssistantQuestion(page, seed.matter.id, seed.sources);
  const firstSource = assistant(page).locator(
    `input[type="checkbox"][data-document-id="${seed.documentId}"]`,
  );
  await openAssistantDocuments(page);
  await firstSource.focus();
  await page.keyboard.press('Space');
  await expect(firstSource).not.toBeChecked();
  await page.keyboard.press('Space');
  await expect(firstSource).toBeChecked();
  await page.keyboard.press('Escape');
  await configureAssistantProcessor(page);
  const run = await startAssistantQuestion(page, seed.matter.id);
  await waitForAssistantResult(page, seed.matter.id, run.id);
  for (const width of [1440, 1050, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(
      assistant(page).getByRole('heading', { name: 'Suggested answer', exact: true }),
    ).toBeVisible();
    await expectNoOverflow(page);
    await assistant(page)
      .getByRole('button', { name: 'Show in source', exact: true })
      .first()
      .focus();
    await page.keyboard.press('Enter');
    await expect(assistant(page).locator('mark')).toBeVisible();
    await assistant(page).getByRole('button', { name: 'Back to work', exact: true }).click();
  }
  await assistant(page).getByRole('button', { name: 'Save as note', exact: true }).click();
  await expect(
    assistant(page).getByRole('textbox', { name: 'Note body', exact: true }),
  ).toBeEnabled();
  await expectNoOverflow(page);
});

test('a delayed answered-result read cannot repopulate the signed-out workspace', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedAssistant(page, 'assistant delayed result');
  await control.approveMatterProcessing(
    seed.matter.id,
    seed.sources.map((source) => source.documentVersionId),
  );
  await openAssistantQuestion(page, seed.matter.id, seed.sources);
  const run = await startAssistantQuestion(page, seed.matter.id);
  await waitForAssistantResult(page, seed.matter.id, run.id);
  await expect(
    assistant(page).getByRole('heading', { name: 'Suggested answer', exact: true }),
  ).toBeVisible();
  const gate = await responseGate(
    page,
    `/api${assistantRunPath(seed.matter.id, run.id)}/result`,
    'GET',
  );
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await gate.captured();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Open local workspace', exact: true }),
    ).toBeVisible();
    await gate.release();
    await expect(assistant(page)).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('Owned suggested matter answer.');
  } finally {
    await gate.dispose();
  }
});

test('an expired dispatched lease becomes unknown without silently submitting another question', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedAssistant(page, 'assistant dispatch unknown');
  await control.approveMatterProcessing(
    seed.matter.id,
    seed.sources.map((source) => source.documentVersionId),
  );
  await control.configureMatterAssistantResponse(seed.matter.id, { hold: true });
  await openAssistantQuestion(page, seed.matter.id, seed.sources);
  const run = await startAssistantQuestion(page, seed.matter.id);
  await expect.poll(() => control.matterAssistantRequestCount(run.id)).toBe(1);
  await control.expireMatterAssistantLease(run.id);
  await expect
    .poll(
      async () =>
        (await get(page, 'matter-assistant-run-response', assistantRunPath(seed.matter.id, run.id)))
          .run.phase,
      { timeout: 15000 },
    )
    .toBe('unknown');
  await control.releaseMatterAssistantResponse(run.id);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(assistant(page).getByText('Outcome unknown', { exact: true })).toBeVisible();
  await expect(
    assistant(page).getByRole('button', { name: 'Save as note', exact: true }),
  ).toHaveCount(0);
  expect(await control.matterAssistantRequestCount(run.id)).toBe(1);
  expect((await get(page, 'matter-note-list', notesPath(seed.matter.id))).notes).toEqual([]);
});
