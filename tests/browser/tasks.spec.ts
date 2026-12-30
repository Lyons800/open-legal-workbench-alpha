import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page, Request } from '@playwright/test';
import { parseContract, type WorkTask } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { createMatter, currentReview, get, seedReview } from './support/api.js';
import {
  createTask,
  currentTask,
  taskHref,
  taskLink,
  taskPath,
  updateTask,
} from './support/tasks.js';
import { responseGate } from './support/response-gate.js';
import { expectNoOverflow, signIn } from './support/ui.js';
import { captureWorkspaceWidths, workspaceCaptureEnabled } from './support/workspace-captures.js';

async function openTask(page: Page, task: WorkTask) {
  await page.goto(taskHref(task));
  await expect(page.getByRole('heading', { name: task.title, exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Instructions', exact: true })).toHaveValue(
    task.instructions,
  );
}

async function noFormDisclosure(page: Page, needle: string) {
  expect(await page.locator('body').textContent()).not.toContain(needle);
  expect(
    await page
      .locator('input,textarea')
      .evaluateAll(
        (elements, text) =>
          elements.some(
            (element) =>
              (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
              element.value.includes(text),
          ),
        needle,
      ),
  ).toBe(false);
}

async function focusAgain(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

function captureTaskWrites(page: Page, pathname: string) {
  const bodies: string[] = [];
  const capture = (request: Request) => {
    if (request.method() !== 'POST' || new URL(request.url()).pathname !== pathname) return;
    const body = request.postData();
    if (body === null) throw new Error('A task mutation must carry its exact command body.');
    bodies.push(body);
  };
  page.on('request', capture);
  return { bodies, dispose: () => page.off('request', capture) };
}

function taskMutationResponse(page: Page, pathname: string) {
  return page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === pathname,
  );
}

test('personal task creation, review continuation, edits and manual completion persist at exact URLs', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'personal review task');
  await page.goto(`/?matter=${seed.matter.id}&view=tasks`);
  await page.getByRole('button', { name: 'New task', exact: true }).click();
  const title = 'Review the notice finding 🧾';
  const instructions = 'Owned manual instructions: Café e\u0301.\nKeep the exact source evidence.';
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill(title);
  await page.getByRole('textbox', { name: 'Instructions', exact: true }).fill(instructions);
  await page.getByLabel('Due date', { exact: true }).fill('2099-01-02');
  await page
    .getByRole('combobox', { name: 'Review subject', exact: true })
    .selectOption(seed.detail.review.id);
  await page.getByRole('button', { name: 'Create task', exact: true }).click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  const list = await get(page, 'work-task-list', `/matters/${seed.matter.id}/tasks`);
  expect(list.tasks).toHaveLength(1);
  const task = list.tasks[0]!;
  expect(task.subject).toEqual({
    kind: 'review',
    reviewId: seed.detail.review.id,
    inputSetSha256: seed.detail.review.inputSetSha256,
  });
  expect(task.instructions).toBe(instructions);
  expect(new URL(page.url()).searchParams.get('task')).toBe(task.id);
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Instructions', exact: true })).toHaveValue(
    instructions,
  );
  await page
    .getByRole('textbox', { name: 'Instructions', exact: true })
    .fill('Owned follow-up instructions.');
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect
    .poll(async () => (await currentTask(page, task)).instructions)
    .toBe('Owned follow-up instructions.');
  await page.getByRole('button', { name: 'Mark complete', exact: true }).click();
  await expect.poll(async () => (await currentTask(page, task)).status).toBe('done');
  await page.getByRole('button', { name: 'Reopen task', exact: true }).click();
  await expect.poll(async () => (await currentTask(page, task)).status).toBe('todo');
  expect((await currentReview(page, seed)).review.revision).toBe(seed.detail.review.revision);
  await page.getByRole('link', { name: 'My work', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
  await taskLink(page, task).click();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`task=${task.id}`));
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
});

test('lost create acknowledgement retries the exact operation without creating a duplicate', async ({
  page,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'lost task create');
  await page.goto(`/?matter=${matter.id}&view=overview`);
  await page
    .getByRole('navigation', { name: 'Matter sections', exact: true })
    .getByRole('link', { name: 'Tasks', exact: true })
    .click();
  await page.getByRole('button', { name: 'New task', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Title', exact: true })
    .fill('Owned uncertain task create');
  const pathname = `/api/matters/${matter.id}/tasks`;
  const writes = captureTaskWrites(page, pathname);
  const gate = await responseGate(page, pathname, 'POST');
  try {
    await page.getByRole('button', { name: 'Create task', exact: true }).click();
    const snapshot = await gate.captured();
    expect(snapshot.status).toBe(200);
    const committed = parseContract('work-task-mutation', snapshot.body);
    await gate.abortDelivery();
    await expect(
      page.getByRole('button', { name: 'Retry same operation', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toBeDisabled();
    const pendingUrl = page.url();
    const myWork = page.getByRole('link', { name: 'My work', exact: true });
    await expect(myWork).toHaveAttribute('aria-disabled', 'true');
    // aria-disabled links still receive a browser click; test the synchronous shell guard.
    await myWork.click({ force: true });
    await expect(page).toHaveURL(pendingUrl);
    await expect(
      page.getByRole('button', { name: 'Retry same operation', exact: true }),
    ).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(pendingUrl);
    await expect(
      page.getByRole('button', { name: 'Retry same operation', exact: true }),
    ).toBeVisible();
    await focusAgain(page);
    await expect(
      page.getByRole('button', { name: 'Retry same operation', exact: true }),
    ).toBeVisible();
    const retryResponse = taskMutationResponse(page, pathname);
    await page.getByRole('button', { name: 'Retry same operation', exact: true }).click();
    const retry = await retryResponse;
    expect(retry.status()).toBe(200);
    const replay = parseContract('work-task-mutation', await retry.json());
    expect(replay.replay).toBe(true);
    expect(replay.receipt).toEqual(committed.receipt);
    expect(replay.task.id).toBe(committed.task.id);
    expect(writes.bodies).toHaveLength(2);
    expect(writes.bodies[1]).toBe(writes.bodies[0]);
    const sent = parseContract('create-work-task-input', JSON.parse(writes.bodies[0]!));
    expect(sent.taskId).toBe(committed.task.id);
    expect(sent.operationId).toBe(committed.receipt.operationId);
    await expect(
      page.getByRole('heading', { name: committed.task.title, exact: true }),
    ).toBeVisible();
    const list = await get(page, 'work-task-list', `/matters/${matter.id}/tasks`);
    expect(list.tasks.map((task) => task.id)).toEqual([committed.task.id]);
    expect((await currentTask(page, committed.task)).revision).toBe(1);
  } finally {
    writes.dispose();
    await gate.dispose();
  }
});

test('lost update acknowledgement reconciles the saved revision without repeating the effect', async ({
  page,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'lost task update');
  const task = await createTask(page, matter.id, { title: 'Owned uncertain update task' });
  await openTask(page, task);
  const pathname = `/api${taskPath(task)}/update`;
  const writes = captureTaskWrites(page, pathname);
  const gate = await responseGate(page, pathname, 'POST');
  try {
    await page
      .getByRole('textbox', { name: 'Instructions', exact: true })
      .fill('Owned persisted uncertain update.');
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    const snapshot = await gate.captured();
    expect(snapshot.status).toBe(200);
    const committed = parseContract('work-task-mutation', snapshot.body);
    await gate.abortDelivery();
    await expect(
      page.getByRole('button', { name: 'Retry same operation', exact: true }),
    ).toBeVisible();
    const sessionCheck = await responseGate(page, '/api/session', 'GET');
    try {
      await focusAgain(page);
      expect((await sessionCheck.captured()).status).toBe(200);
      await expect(
        page.getByRole('button', { name: 'Retry same operation', exact: true }),
      ).not.toBeVisible();
      // Activity hides the task subtree while the shell retains the unconfirmed command.
      expect(
        await page.evaluate(() => {
          const event = new Event('beforeunload', { cancelable: true });
          window.dispatchEvent(event);
          return event.defaultPrevented;
        }),
      ).toBe(true);
      await sessionCheck.release();
    } finally {
      await sessionCheck.dispose();
    }
    const retryResponse = taskMutationResponse(page, pathname);
    await page.getByRole('button', { name: 'Retry same operation', exact: true }).click();
    const retry = await retryResponse;
    expect(retry.status()).toBe(200);
    const replay = parseContract('work-task-mutation', await retry.json());
    expect(replay.replay).toBe(true);
    expect(replay.receipt).toEqual(committed.receipt);
    expect(replay.task.id).toBe(task.id);
    expect(writes.bodies).toHaveLength(2);
    expect(writes.bodies[1]).toBe(writes.bodies[0]);
    const sent = parseContract('update-work-task-input', JSON.parse(writes.bodies[0]!));
    expect(sent.operationId).toBe(committed.receipt.operationId);
    expect(sent.expectedRevision + 1).toBe(committed.receipt.appliedRevision);
    await expect(page.getByRole('textbox', { name: 'Instructions', exact: true })).toHaveValue(
      'Owned persisted uncertain update.',
    );
    expect((await currentTask(page, task)).revision).toBe(committed.task.revision);
  } finally {
    writes.dispose();
    await gate.dispose();
  }
});

for (const delivery of ['delivered', 'lost'] as const) {
  test(`a ${delivery} mutation settling while session revalidation hides tasks remains recoverable`, async ({
    page,
  }) => {
    await signIn(page);
    const matter = await createMatter(page, `hidden task ${delivery}`);
    const task = await createTask(page, matter.id, { title: `Owned hidden ${delivery} task` });
    await openTask(page, task);
    const pathname = `/api${taskPath(task)}/update`;
    const writes = captureTaskWrites(page, pathname);
    const mutation = await responseGate(page, pathname, 'POST');
    let sessionCheck: Awaited<ReturnType<typeof responseGate>> | undefined;
    try {
      await page
        .getByRole('textbox', { name: 'Instructions', exact: true })
        .fill(`Owned ${delivery} hidden save.`);
      await page.getByRole('button', { name: 'Save changes', exact: true }).click();
      const saved = await mutation.captured();
      expect(saved.status).toBe(200);
      const committed = parseContract('work-task-mutation', saved.body);
      sessionCheck = await responseGate(page, '/api/session', 'GET');
      await focusAgain(page);
      expect((await sessionCheck.captured()).status).toBe(200);
      await expect(
        page.getByRole('textbox', { name: 'Instructions', exact: true }),
      ).not.toBeVisible();
      if (delivery === 'delivered') {
        const response = taskMutationResponse(page, pathname);
        await mutation.release();
        await (await response).finished();
      } else {
        const failure = page.waitForEvent(
          'requestfailed',
          (request) => request.method() === 'POST' && new URL(request.url()).pathname === pathname,
        );
        await mutation.abortDelivery();
        await failure;
      }
      // Settle the real response handler while the authorized shell read is still held.
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      await sessionCheck.release();
      const retry = page.getByRole('button', { name: 'Retry same operation', exact: true });
      await expect(retry).toBeVisible();
      await expect(retry).toBeEnabled();
      const response = taskMutationResponse(page, pathname);
      await retry.click();
      const replayResponse = await response;
      expect(replayResponse.status()).toBe(200);
      const replay = parseContract('work-task-mutation', await replayResponse.json());
      expect(replay.replay).toBe(true);
      expect(replay.receipt).toEqual(committed.receipt);
      expect(writes.bodies).toHaveLength(2);
      expect(writes.bodies[1]).toBe(writes.bodies[0]);
      await expect(page.getByRole('textbox', { name: 'Instructions', exact: true })).toHaveValue(
        `Owned ${delivery} hidden save.`,
      );
      await page.getByRole('link', { name: 'My work', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
      expect((await currentTask(page, task)).revision).toBe(committed.task.revision);
    } finally {
      writes.dispose();
      await sessionCheck?.dispose();
      await mutation.dispose();
    }
  });
}

test('an uncertain linked-review create cannot redisclose its retained draft after source revocation', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'uncertain task lineage');
  const title = 'Owned restricted pending create title';
  const instructions = 'Owned restricted pending create instructions';
  await page.goto(`/?matter=${seed.matter.id}&view=tasks`);
  await page.getByRole('button', { name: 'New task', exact: true }).click();
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill(title);
  await page.getByRole('textbox', { name: 'Instructions', exact: true }).fill(instructions);
  await page
    .getByRole('combobox', { name: 'Review subject', exact: true })
    .selectOption(seed.detail.review.id);
  const gate = await responseGate(page, `/api/matters/${seed.matter.id}/tasks`, 'POST');
  try {
    await page.getByRole('button', { name: 'Create task', exact: true }).click();
    expect((await gate.captured()).status).toBe(200);
    await gate.abortDelivery();
    await expect(
      page.getByRole('button', { name: 'Retry same operation', exact: true }),
    ).toBeVisible();
    await control.setSourceAccess(seed.matter.id, seed.uncitedDocumentId, false);
    await focusAgain(page);
    await expect(page.getByRole('alert')).toContainText('unavailable');
    await noFormDisclosure(page, title);
    await noFormDisclosure(page, instructions);
    await expect(
      page.getByRole('button', { name: 'Retry same operation', exact: true }),
    ).toHaveCount(0);
  } finally {
    await gate.dispose();
  }
});

test('an unsaved review-linked task never silently becomes unrestricted matter work', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'unsaved task lineage');
  const instructions = 'Owned restricted unsaved task instructions';
  await page.goto(`/?matter=${seed.matter.id}&view=tasks`);
  await page.getByRole('button', { name: 'New task', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Title', exact: true })
    .fill('Owned protected unsaved task');
  await page.getByRole('textbox', { name: 'Instructions', exact: true }).fill(instructions);
  await page
    .getByRole('combobox', { name: 'Review subject', exact: true })
    .selectOption(seed.detail.review.id);
  await control.setSourceAccess(seed.matter.id, seed.uncitedDocumentId, false);
  await focusAgain(page);
  await expect(page.getByRole('alert')).toContainText('unavailable');
  await noFormDisclosure(page, instructions);
  await expect(page.getByRole('button', { name: 'Create task', exact: true })).toHaveCount(0);
  expect((await get(page, 'work-task-list', `/matters/${seed.matter.id}/tasks`)).tasks).toEqual([]);
});

test('losing the active matter releases an uncertain task navigation guard safely', async ({
  page,
  control,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'lost task matter membership');
  const task = await createTask(page, matter.id, {
    title: 'Owned hidden membership task',
    instructions: 'Owned hidden membership instructions',
  });
  await openTask(page, task);
  const gate = await responseGate(page, `/api${taskPath(task)}/update`, 'POST');
  try {
    await page
      .getByRole('textbox', { name: 'Instructions', exact: true })
      .fill('Owned pending membership save');
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    expect((await gate.captured()).status).toBe(200);
    await gate.abortDelivery();
    await expect(
      page.getByRole('button', { name: 'Retry same operation', exact: true }),
    ).toBeVisible();
    await control.setMatterMembership(matter.id, false);
    await focusAgain(page);
    await expect(page.getByRole('link', { name: 'My work', exact: true })).toBeEnabled();
    await page.getByRole('link', { name: 'My work', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
    await noFormDisclosure(page, task.title);
    await noFormDisclosure(page, 'Owned pending membership save');
  } finally {
    await gate.dispose();
  }
});

test('session revocation clears an uncertain task lock before signing in again', async ({
  page,
  control,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'task expired session');
  const task = await createTask(page, matter.id, { title: 'Owned expired-session task' });
  await openTask(page, task);
  const gate = await responseGate(page, `/api${taskPath(task)}/update`, 'POST');
  try {
    await page
      .getByRole('textbox', { name: 'Instructions', exact: true })
      .fill('Owned task saved before session expiry.');
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    expect((await gate.captured()).status).toBe(200);
    await gate.abortDelivery();
    await expect(
      page.getByRole('button', { name: 'Retry same operation', exact: true }),
    ).toBeVisible();
    await control.revokeSessions();
    await focusAgain(page);
    await expect(
      page.getByRole('button', { name: 'Open local workspace', exact: true }),
    ).toBeVisible();
    await noFormDisclosure(page, task.title);
    await page.getByRole('button', { name: 'Open local workspace', exact: true }).click();
    await expect(page.getByRole('link', { name: 'My work', exact: true })).toBeEnabled();
    await page.getByRole('link', { name: 'My work', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
  } finally {
    await gate.dispose();
  }
});

test('a known revision conflict requires current-state inspection before another save', async ({
  page,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'task revision conflict');
  const task = await createTask(page, matter.id, { title: 'Owned task revision conflict' });
  await openTask(page, task);
  await updateTask(page, task, { instructions: 'Owned concurrent authoritative update.' });
  await page
    .getByRole('textbox', { name: 'Instructions', exact: true })
    .fill('Owned stale draft must not overwrite.');
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Reload task', exact: true })).toBeVisible();
  expect((await currentTask(page, task)).instructions).toBe(
    'Owned concurrent authoritative update.',
  );
  await page.getByRole('button', { name: 'Reload task', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Instructions', exact: true })).toHaveValue(
    'Owned concurrent authoritative update.',
  );
});

test('losing an uncited review input evicts its whole task while independent matter work remains', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'task full source lineage');
  const linked = await createTask(page, seed.matter.id, {
    title: 'Owned restricted task title',
    instructions: 'Owned restricted task detail',
    reviewId: seed.detail.review.id,
  });
  const independent = await createTask(page, seed.matter.id, {
    title: 'Owned independent matter work',
  });
  await openTask(page, linked);
  await control.setSourceAccess(seed.matter.id, seed.uncitedDocumentId, false);
  await focusAgain(page);
  await expect
    .poll(
      async () => await page.getByRole('textbox', { name: 'Instructions', exact: true }).count(),
    )
    .toBe(0);
  await noFormDisclosure(page, linked.title);
  await noFormDisclosure(page, linked.instructions);
  const list = await get(page, 'work-task-list', '/tasks');
  expect(list.tasks.map((task) => task.id)).toContain(independent.id);
  expect(list.tasks.map((task) => task.id)).not.toContain(linked.id);
  await page.getByRole('link', { name: 'My work', exact: true }).click();
  await expect(taskLink(page, independent)).toBeVisible();
  await noFormDisclosure(page, linked.title);
});

test('a delayed detail cannot replace a later task selection', async ({ page }) => {
  await signIn(page);
  const matter = await createMatter(page, 'task selection race');
  const first = await createTask(page, matter.id, {
    title: 'Owned first task',
    instructions: 'Owned obsolete task inspector text',
  });
  const second = await createTask(page, matter.id, {
    title: 'Owned second task',
    instructions: 'Owned current task inspector text',
  });
  await page.goto(`/?matter=${matter.id}&view=tasks`);
  const gate = await responseGate(page, `/api${taskPath(first)}`, 'GET');
  try {
    await page.getByRole('link', { name: first.title, exact: true }).click();
    await gate.captured();
    await page.getByRole('link', { name: second.title, exact: true }).click();
    await expect(page.getByRole('heading', { name: second.title, exact: true })).toBeVisible();
    await gate.release();
    await expect(page.getByRole('textbox', { name: 'Instructions', exact: true })).toHaveValue(
      second.instructions,
    );
    await noFormDisclosure(page, first.instructions);
  } finally {
    await gate.dispose();
  }
});

test('late mutation acknowledgement after sign-out cannot restore task text', async ({ page }) => {
  await signIn(page);
  const matter = await createMatter(page, 'task signout race');
  const task = await createTask(page, matter.id, {
    title: 'Owned private signout task',
    instructions: 'Owned private signout instructions',
  });
  await openTask(page, task);
  const gate = await responseGate(page, `/api${taskPath(task)}/update`, 'POST');
  try {
    await page
      .getByRole('textbox', { name: 'Instructions', exact: true })
      .fill('Owned private submitted instructions');
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await gate.captured();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Open local workspace', exact: true }),
    ).toBeVisible();
    await gate.release();
    await noFormDisclosure(page, task.title);
    await noFormDisclosure(page, 'Owned private submitted instructions');
  } finally {
    await gate.dispose();
  }
});

test('an unavailable explicit task never selects another task and malformed replies fail closed', async ({
  page,
}) => {
  await signIn(page);
  const matter = await createMatter(page, 'task unavailable identity');
  const task = await createTask(page, matter.id, {
    title: 'Owned visible task',
    instructions: 'Owned unrelated task inspector',
  });
  const unavailableId = randomUUID();
  const unavailable = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/matters/${matter.id}/tasks/${unavailableId}`,
  );
  await page.goto(taskHref({ id: unavailableId, matterId: matter.id }));
  expect((await unavailable).status()).toBe(404);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('heading', { name: task.title, exact: true })).toHaveCount(0);
  await noFormDisclosure(page, task.instructions);
  await page.route(
    (url) => url.pathname === `/api${taskPath(task)}`,
    async (route) => {
      const upstream = await route.fetch();
      const body = parseContract('work-task-response', await upstream.json());
      await route.fulfill({
        response: upstream,
        json: { task: { ...body.task, ownerId: randomUUID() } },
      });
      await upstream.dispose();
    },
  );
  await page.goto(taskHref(task));
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Instructions', exact: true })).toHaveCount(0);
  await noFormDisclosure(page, task.instructions);
});

test('personal task queues and forms remain usable at desktop, tablet and phone widths', async ({
  page,
  surface,
}) => {
  await signIn(page);
  if (workspaceCaptureEnabled(surface)) {
    await page.goto('/?view=my-work');
    await expect(page.getByRole('heading', { name: 'My work', exact: true })).toBeVisible();
    await captureWorkspaceWidths(page, surface, 'my-work-before-seed');
  }
  const matter = await createMatter(page, 'responsive task work');
  const task = await createTask(page, matter.id, {
    title: 'Inspect notice findings and prepare the next review',
    instructions: 'Owned synthetic manual review follow-up. Keep the source evidence visible.',
    dueOn: '2099-01-02',
  });
  const directory = resolve(import.meta.dirname, '../../.artifacts/legal-work-tasks');
  const capture =
    surface === 'built' && process.env.LEGAL_BROWSER_TASK_CAPTURE === '1' && !process.env.CI;
  if (capture) await mkdir(directory, { recursive: true });
  for (const width of [1440, 1051, 1050, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/?view=my-work');
    await expect(taskLink(page, task)).toBeVisible();
    await expectNoOverflow(page);
    if (capture)
      await page.screenshot({ path: resolve(directory, `my-work-${width}.png`), fullPage: true });
    await openTask(page, task);
    await expectNoOverflow(page);
    if (width === 390) {
      for (const name of ['Save changes', 'Mark complete']) {
        const bounds = await page.getByRole('button', { name, exact: true }).boundingBox();
        expect(bounds?.height).toBeGreaterThanOrEqual(44);
      }
    }
    if (capture)
      await page.screenshot({ path: resolve(directory, `task-${width}.png`), fullPage: true });
    if (width <= 1050) {
      const back = page.getByRole('button', { name: 'Back to task list', exact: true });
      await back.focus();
      await page.keyboard.press('Enter');
      await expect(taskLink(page, task)).toBeFocused();
      await taskLink(page, task).press('Enter');
      await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toBeVisible();
    }
    await page.getByRole('button', { name: 'New task', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toBeVisible();
    await expectNoOverflow(page);
    if (capture)
      await page.screenshot({ path: resolve(directory, `new-task-${width}.png`), fullPage: true });
  }
});
