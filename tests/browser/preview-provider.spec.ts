import { randomUUID } from 'node:crypto';
import { OPENAI_PREVIEW, parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { createMatter } from './support/api.js';
import { expectNoOverflow, signIn } from './support/ui.js';

test('cloud questions require confirmation on every send, including Enter and follow-ups', async ({
  page,
}) => {
  await signIn(page);
  const { id: matterId } = await createMatter(page, 'Cloud consent');
  const id = randomUUID();
  const base = { schemaVersion: 2, profile: 'mixed-docx-txt-pdf-v1', matterId };
  const path = '**/api/matters/' + matterId;
  // Simulate only the preview capabilities. No credential, provider or original document.
  await page.route('**/api/local-workspace', (route) =>
    route.fulfill({ json: { mixed: true, processor: OPENAI_PREVIEW } }),
  );
  const document = {
    schemaVersion: 2,
    kind: 'committed',
    filename: 'Example.txt',
    original: {
      kind: 'committed',
      documentVersion: {
        schemaVersion: 1,
        id,
        matterId,
        createdAt: new Date().toISOString(),
        contentSha256: 'a'.repeat(64),
        mediaType: 'text/plain',
        byteLength: 1,
      },
    },
    representation: {
      state: 'canonical-text',
      textState: 'text-present',
      warnings: [],
      extractionVersionId: randomUUID(),
      extractionTextSha256: 'b'.repeat(64),
    },
  };
  await page.route(path + '/documents-v2', (route) =>
    route.fulfill({
      json: parseContract('document-list-v2', { ...base, documents: [document], nextCursor: null }),
    }),
  );
  let sent = 0;
  await page.route(path + '/local-history-v2', (route) => {
    const history = { ...base, threads: [], current: null };
    if (route.request().method() === 'GET') return route.fulfill({ json: history });
    sent++;
    const input = parseContract('local-turn-input-v2', route.request().postDataJSON() as unknown);
    expect(input).toMatchObject({ processor: OPENAI_PREVIEW, sendToOpenAI: true, documents: [id] });
    const turn = {
      id: input.turnId,
      processor: input.processor,
      question: input.question,
      createdAt: new Date().toISOString(),
      claims: [],
      supplied: 0,
      coverage: [{ documentVersionId: id, status: 'no-match', passages: 0, sample: null }],
    };
    return route.fulfill({
      json: parseContract('local-history-v2', {
        ...history,
        current: { id: input.threadId, turns: [turn] },
        threads: [{ id: input.threadId, title: turn.question, updatedAt: turn.createdAt }],
      }),
    });
  });
  await page.goto('/?matter=' + matterId + '&view=assistant');
  const question = page.getByRole('textbox', { name: 'Question', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Send to OpenAI?' });
  await question.fill('Notice period?');
  await question.press('Enter');
  await expect(dialog).toContainText('32 matching excerpts');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(question).toHaveValue('Notice period?');
  expect(sent).toBe(0);
  await page.getByRole('button', { name: 'Ask assistant', exact: true }).click();
  await dialog.getByRole('button', { name: 'Send to OpenAI' }).click();
  await expect(page.getByText('No supported answer')).toBeVisible();
  expect(sent).toBe(1);
  await page.setViewportSize({ width: 375, height: 812 });
  await question.fill('And the amendment?');
  await question.press('Enter');
  await expect(dialog).toContainText('the previous question');
  await expectNoOverflow(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(sent).toBe(1);
});
