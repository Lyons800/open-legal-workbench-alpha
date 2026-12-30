import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { get, assertSpan } from './support/api.js';
import { signIn, expectNoOverflow } from './support/ui.js';
import { responseGate } from './support/response-gate.js';
import { captureWorkspaceWidths } from './support/workspace-captures.js';
import {
  retrieval,
  retrievalPath,
  retrievalHref,
  seedRetrieval,
  previewRetrieval,
  chooseRetrievalProcessor,
  startRetrieval,
  retrievalResult,
} from './support/matter-retrieval.js';

test('matter-wide retrieval freezes six source versions, sends selected passages and retains exact citations after reload', async ({
  page,
  control,
  surface,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'exact citations');
  const plan = await previewRetrieval(page, seed.matter.id);
  expect(plan.outcome).toBe('ready');
  expect(plan.scope).toHaveLength(6);
  expect(plan.passages).toHaveLength(1);
  expect(plan.passages[0]!.documentVersionId).toBe(seed.target);
  await retrieval(page)
    .getByRole('button', { name: 'Inspect retrieved passages', exact: true })
    .click();
  const preview = retrieval(page).getByRole('dialog', { name: 'Retrieved passages', exact: true });
  await expect(preview.getByText('Owned notice source.txt', { exact: true })).toBeVisible();
  await expect(preview.locator('pre')).toHaveJSProperty('textContent', seed.text);
  await captureWorkspaceWidths(page, surface, 'retrieved-preview');
  await page.keyboard.press('Escape');
  const run = await startRetrieval(page, seed.matter.id);
  const response = await retrievalResult(page, seed.matter.id, run.id);
  expect(response.plan.planSha256).toBe(plan.planSha256);
  expect(response.result.spans).toHaveLength(1);
  assertSpan(response.result.spans[0]!, seed.text, response.result.spans[0]!.quote);
  await expect(
    retrieval(page).getByRole('heading', { name: 'Suggested answer', exact: true }),
  ).toBeVisible();
  await expect(
    retrieval(page).getByRole('button', { name: 'Save as note', exact: true }),
  ).toHaveCount(0);
  const href = page.url();
  expect(new URL(href).searchParams.get('retrievalRun')).toBe(run.id);
  await page.reload();
  const sections = page.getByRole('navigation', { name: 'Matter sections', exact: true });
  await sections.getByRole('link', { name: 'Files', exact: true }).click();
  await sections.getByRole('link', { name: 'Assistant', exact: true }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('retrievalRun')).toBe(run.id);
  await retrieval(page).getByRole('button', { name: 'Show in source', exact: true }).click();
  await expect(retrieval(page).locator('mark')).toHaveJSProperty(
    'textContent',
    response.result.spans[0]!.quote,
  );
  await captureWorkspaceWidths(page, surface, 'retrieved-source');
  await retrieval(page).getByRole('button', { name: 'Back to work', exact: true }).click();
  await expect(
    retrieval(page).getByRole('button', { name: 'Show in source', exact: true }),
  ).toBeFocused();
  expect(await control.matterAssistantRequestCount(run.id)).toBe(1);
  expect(
    (await get(page, 'matter-assistant-run-list', `/matters/${seed.matter.id}/assistant/runs`))
      .runs,
  ).toEqual([]);
});

test('editing a frozen preview invalidates passages and processor consent before another answer', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'edited preview');
  const plan = await previewRetrieval(page, seed.matter.id);
  await chooseRetrievalProcessor(page);
  await expect(
    retrieval(page).getByRole('button', { name: 'Request answer', exact: true }),
  ).toBeEnabled();
  await retrieval(page)
    .getByRole('textbox', { name: 'Question', exact: true })
    .fill('Which payment terms apply?');
  await expect(
    retrieval(page).getByRole('button', { name: 'Request answer', exact: true }),
  ).toHaveCount(0);
  await expect(
    retrieval(page).getByRole('button', { name: 'Inspect retrieved passages', exact: true }),
  ).toHaveCount(0);
  await expect(
    retrieval(page).getByRole('button', { name: 'Find passages', exact: true }),
  ).toBeEnabled();
  expect(
    (
      await get(
        page,
        'matter-retrieval-plan-response',
        `${retrievalPath(seed.matter.id)}/plans/${plan.id}`,
      )
    ).plan.planSha256,
  ).toBe(plan.planSha256);
  await retrieval(page).getByRole('button', { name: 'Discard question', exact: true }).click();
  await expect(retrieval(page).getByRole('textbox', { name: 'Question', exact: true })).toHaveValue(
    plan.question,
  );
});

test('a search miss cannot dispatch and processing refusal remains visible after closing the picker', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'refusals', false);
  const missed = await previewRetrieval(page, seed.matter.id, 'quasarhyperlien');
  expect(missed.outcome).toBe('no-matches');
  await expect(
    retrieval(page)
      .getByText(/No matching passages were found/u)
      .first(),
  ).toBeVisible();
  await expect(
    retrieval(page).getByRole('button', { name: 'Request answer', exact: true }),
  ).toHaveCount(0);
  const plan = await previewRetrieval(page, seed.matter.id);
  expect(plan.outcome).toBe('ready');
  await chooseRetrievalProcessor(page);
  await expect(retrieval(page).getByRole('status')).toHaveText(
    'Processing approval is required for every considered source.',
  );
  await expect(
    retrieval(page).getByRole('button', { name: 'Request answer', exact: true }),
  ).toBeDisabled();
  expect(
    (await get(page, 'matter-retrieval-run-list', `${retrievalPath(seed.matter.id)}/runs`)).items,
  ).toEqual([]);
});

test('lost preview acknowledgement retries the identical operation and binds the original saved plan', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'preview acknowledgement');
  await page.goto(retrievalHref(seed.matter.id));
  await retrieval(page)
    .getByRole('textbox', { name: 'Question', exact: true })
    .fill('What notice period applies?');
  const path = `/api${retrievalPath(seed.matter.id)}/plans`;
  const commands: unknown[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === path && request.method() === 'POST')
      commands.push(request.postDataJSON());
  });
  const gate = await responseGate(page, path, 'POST', { sameOriginPost: true });
  try {
    await retrieval(page).getByRole('button', { name: 'Find passages', exact: true }).click();
    const captured = parseContract('matter-retrieval-plan-response', (await gate.captured()).body);
    await gate.abortDelivery();
    await expect(
      retrieval(page).getByRole('button', { name: 'Retry same request', exact: true }),
    ).toBeEnabled();
    await retrieval(page).getByRole('button', { name: 'Retry same request', exact: true }).click();
    await expect(
      retrieval(page).getByRole('button', { name: 'Inspect retrieved passages', exact: true }),
    ).toBeVisible();
    expect(new URL(page.url()).searchParams.get('retrievalPlan')).toBe(captured.plan.id);
    const saved = await get(
      page,
      'matter-retrieval-plan-response',
      `${retrievalPath(seed.matter.id)}/plans/${captured.plan.id}`,
    );
    expect(saved.plan).toEqual(captured.plan);
    expect(commands).toHaveLength(2);
    expect(commands[1]).toEqual(commands[0]);
  } finally {
    await gate.dispose();
  }
});

test('an uncited source revocation evicts the complete preview and result rather than shrinking the scope', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'uncited authority');
  await previewRetrieval(page, seed.matter.id);
  const run = await startRetrieval(page, seed.matter.id);
  const response = await retrievalResult(page, seed.matter.id, run.id);
  await expect(
    retrieval(page).getByRole('heading', { name: 'Suggested answer', exact: true }),
  ).toBeVisible();
  await control.setSourceAccess(seed.matter.id, seed.documentIds[0]!, false);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    retrieval(page).getByRole('heading', { name: 'Suggested answer', exact: true }),
  ).toHaveCount(0);
  await expect(retrieval(page)).not.toContainText(response.result.answer!);
  await expect(retrieval(page)).not.toContainText('Owned notice source.txt');
  await expect(
    retrieval(page).getByRole('button', { name: 'Refresh assistant', exact: true }),
  ).toBeVisible();
  const denied = await page.request.get(
    `/api${retrievalPath(seed.matter.id)}/runs/${run.id}/result`,
  );
  expect(denied.status()).toBe(404);
  await denied.dispose();
});

test('held retrieved requests survive reload and cancellation cannot publish a late answer', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'cancellation');
  await control.configureMatterAssistantResponse(seed.matter.id, { hold: true });
  await previewRetrieval(page, seed.matter.id);
  const run = await startRetrieval(page, seed.matter.id);
  await expect.poll(() => control.matterAssistantRequestCount(run.id)).toBe(1);
  await page.reload();
  await retrieval(page).getByRole('button', { name: 'Cancel request', exact: true }).click();
  await control.releaseMatterAssistantResponse(run.id);
  await expect
    .poll(
      async () =>
        (
          await get(
            page,
            'matter-retrieval-run-response',
            `${retrievalPath(seed.matter.id)}/runs/${run.id}`,
          )
        ).run.status,
    )
    .toBe('cancelled');
  await expect(
    retrieval(page).getByRole('heading', { name: 'Suggested answer', exact: true }),
  ).toHaveCount(0);
  expect(await control.matterAssistantRequestCount(run.id)).toBe(1);
});

test('the evidence preview and processor controls fit keyboard, tablet and phone layouts', async ({
  page,
  control,
  surface,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'responsive preview');
  await previewRetrieval(page, seed.matter.id);
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const trigger = retrieval(page).getByRole('button', {
      name: 'Inspect retrieved passages',
      exact: true,
    });
    await trigger.focus();
    await trigger.press('Enter');
    await expect(
      retrieval(page).getByRole('dialog', { name: 'Retrieved passages', exact: true }),
    ).toBeVisible();
    await expectNoOverflow(page);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
  await captureWorkspaceWidths(page, surface, 'retrieved-question');
});

test('a possibly dispatched retrieved request remains unknown after reload without another send', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedRetrieval(page, control, 'unknown dispatch');
  await control.configureMatterAssistantResponse(seed.matter.id, { hold: true });
  const plan = await previewRetrieval(page, seed.matter.id);
  const run = await startRetrieval(page, seed.matter.id);
  await expect.poll(() => control.matterAssistantRequestCount(run.id)).toBe(1);
  await control.expireMatterAssistantLease(run.id);
  await expect
    .poll(
      async () =>
        (
          await get(
            page,
            'matter-retrieval-run-response',
            `${retrievalPath(seed.matter.id)}/runs/${run.id}`,
          )
        ).run.phase,
      { timeout: 15000 },
    )
    .toBe('unknown');
  await control.releaseMatterAssistantResponse(run.id);
  await page.reload();
  await expect(retrieval(page).getByText('Outcome unknown', { exact: true })).toBeVisible();
  await expect(
    retrieval(page).getByText(
      'The processor may have received this request. It will not be sent again automatically.',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    retrieval(page).getByRole('heading', { name: 'Suggested answer', exact: true }),
  ).toHaveCount(0);
  const saved = await get(
    page,
    'matter-retrieval-run-response',
    `${retrievalPath(seed.matter.id)}/runs/${run.id}`,
  );
  expect(saved.plan.planSha256).toBe(plan.planSha256);
  expect(await control.matterAssistantRequestCount(run.id)).toBe(1);
});

for (const kind of ['start', 'cancel'] as const)
  test(`a lost ${kind} acknowledgement replays the exact retrieved command without another dispatch`, async ({
    page,
    control,
  }) => {
    await signIn(page);
    const seed = await seedRetrieval(page, control, `lost ${kind}`);
    if (kind === 'cancel')
      await control.configureMatterAssistantResponse(seed.matter.id, { hold: true });
    await previewRetrieval(page, seed.matter.id);
    const run = kind === 'cancel' ? await startRetrieval(page, seed.matter.id) : null;
    if (run) await expect.poll(() => control.matterAssistantRequestCount(run.id)).toBe(1);
    else await chooseRetrievalProcessor(page);
    const path = `/api${retrievalPath(seed.matter.id)}/runs${run ? `/${run.id}/cancel` : ''}`;
    const commands: unknown[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === path && request.method() === 'POST')
        commands.push(request.postDataJSON());
    });
    const gate = await responseGate(page, path, 'POST', { sameOriginPost: true });
    try {
      await retrieval(page)
        .getByRole('button', { name: run ? 'Cancel request' : 'Request answer', exact: true })
        .click();
      const captured = await gate.captured();
      expect(captured.status).toBe(run ? 200 : 202);
      const original = parseContract('matter-retrieval-run-response', captured.body);
      await gate.abortDelivery();
      const retry = retrieval(page).getByRole('button', {
        name: 'Retry same request',
        exact: true,
      });
      await expect(retry).toBeEnabled();
      await retry.click();
      if (run) {
        await control.releaseMatterAssistantResponse(run.id);
        await expect
          .poll(
            async () =>
              (
                await get(
                  page,
                  'matter-retrieval-run-response',
                  `${retrievalPath(seed.matter.id)}/runs/${run.id}`,
                )
              ).run.status,
          )
          .toBe('cancelled');
      } else await retrievalResult(page, seed.matter.id, original.run.id);
      expect(commands).toHaveLength(2);
      expect(commands[1]).toEqual(commands[0]);
      expect(await control.matterAssistantRequestCount(original.run.id)).toBe(1);
    } finally {
      await gate.dispose();
    }
  });
