import { createHash, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { parseContract } from '@open-legal-workbench/contracts';
import type { EditProposalWorkspace, SourceSpan } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import {
  concurrentDecision,
  contractResponse,
  get,
  post,
  reviewPath,
  seedReview,
  unicodeQuote,
  type SeededReview,
} from './support/api.js';
import { responseGate } from './support/response-gate.js';
import {
  expectNoOverflow,
  expectReviewEvicted,
  finding,
  observeForbiddenReviewContent,
  openReview,
  reviews,
  section,
  signIn,
} from './support/ui.js';

const proposals = (page: Page) => page.getByRole('region', { name: 'Edit proposals', exact: true });
const proposalPath = (seed: SeededReview) => `${reviewPath(seed)}/edit-proposals`;
const replacement = 'Owned replacement: Café “notice” 🧾 e\u0301, revised.';
const rationale = '  Owned rationale: retain the exact selected occurrence.\n';

async function workspace(page: Page, seed: SeededReview): Promise<EditProposalWorkspace> {
  return (await get(page, 'edit-proposal-workspace-response', proposalPath(seed))).workspace;
}

async function showProposals(page: Page) {
  await reviews(page).getByRole('button', { name: 'Edit proposals', exact: true }).click();
  await expect(proposals(page)).toBeVisible();
}

async function draftProposal(page: Page, title = 'Notice wording') {
  await finding(page, title).getByRole('button', { name: 'Propose edit', exact: true }).click();
  await expect(proposals(page)).toBeVisible();
  await proposals(page)
    .getByRole('textbox', { name: 'Replacement text', exact: true })
    .fill(replacement);
  await proposals(page)
    .getByRole('textbox', { name: 'Proposal rationale', exact: true })
    .fill(rationale);
}

async function saveProposal(page: Page, seed: SeededReview) {
  const response = page.waitForResponse(
    (item) =>
      new URL(item.url()).pathname === `/api${proposalPath(seed)}` &&
      item.request().method() === 'POST',
  );
  await proposals(page).getByRole('button', { name: 'Save proposal', exact: true }).click();
  return contractResponse('edit-proposal-mutation-response', await response, 201);
}

async function selectProposal(page: Page, title = 'Notice wording') {
  await proposals(page)
    .getByRole('button', { name: `Proposal for ${title}`, exact: true })
    .click();
  await expect(
    proposals(page).getByRole('region', { name: 'Original passage', exact: true }),
  ).toBeVisible();
}

async function mutateDecision(
  page: Page,
  seed: SeededReview,
  button: 'Accept proposal' | 'Reject proposal' | 'Reopen proposal',
  note: string,
) {
  await proposals(page)
    .getByRole('textbox', { name: 'Proposal decision note', exact: true })
    .fill(note);
  const response = page.waitForResponse(
    (item) =>
      new URL(item.url()).pathname.startsWith(`/api${proposalPath(seed)}/`) &&
      new URL(item.url()).pathname.endsWith('/decisions') &&
      item.request().method() === 'POST',
  );
  await proposals(page).getByRole('button', { name: button, exact: true }).click();
  return contractResponse('edit-proposal-mutation-response', await response, 201);
}

async function capture(page: Page, state: 'draft' | 'history', surface: string) {
  if (surface !== 'built' || process.env.LEGAL_BROWSER_PROPOSAL_CAPTURE !== '1' || process.env.CI)
    return;
  const directory = resolve(import.meta.dirname, '../../.artifacts/source-bound-proposals');
  await mkdir(directory, { recursive: true });
  if (state === 'history') {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await proposals(page).evaluate((element) => {
      for (let parent = element.parentElement; parent; parent = parent.parentElement)
        parent.scrollTop = 0;
    });
    await expect(
      reviews(page).getByRole('button', { name: 'Edit proposals', exact: true }),
    ).toBeVisible();
    await page.screenshot({ path: resolve(directory, '1440-context.png'), fullPage: true });
  }
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(proposals(page)).toBeVisible();
    // The real workspace scrolls within its review pane. Scroll actual content rather than
    // changing CSS or treating fullPage as if it expanded nested scrolling containers.
    await proposals(page)
      .locator(state === 'draft' ? '.proposal-comparison' : '.proposal-history')
      .evaluate((element) => element.scrollIntoView({ block: 'start', inline: 'nearest' }));
    await expectNoOverflow(page);
    await page.screenshot({ path: resolve(directory, `${width}-${state}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}

async function repeatedOccurrence(page: Page, seed: SeededReview): Promise<SourceSpan> {
  const { document } = await get(
    page,
    'document-response',
    `/matters/${seed.matter.id}/documents/${seed.documentId}`,
  );
  const bytes = Buffer.from(document.extractionVersion.normalizedText);
  const quote = Buffer.from('Repeated clause.');
  const startByte = bytes.lastIndexOf(quote);
  expect(startByte).toBeGreaterThan(bytes.indexOf(quote));
  expect(startByte).not.toBe(
    document.extractionVersion.normalizedText.lastIndexOf('Repeated clause.'),
  );
  const { evidence } = await post(
    page,
    'evidence-response',
    `/matters/${seed.matter.id}/documents/${seed.documentId}/evidence`,
    { startByte, endByte: startByte + quote.length },
  );
  expect(evidence.startByte).toBe(startByte);
  expect(evidence.quoteSha256).toBe(createHash('sha256').update(quote).digest('hex'));
  const { review } = await post(page, 'review-response', `${reviewPath(seed)}/findings`, {
    title: 'Repeated occurrence',
    details: 'Owned finding targets the second occurrence after multibyte text.',
    spanIds: [evidence.id],
    expectedRevision: seed.detail.review.revision,
  });
  seed.detail = review;
  return evidence;
}

test('proposals persist an exact repeated Unicode source binding and version-specific decision history', async ({
  page,
  surface,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'proposal exact versions');
  const target = await repeatedOccurrence(page, seed);
  await openReview(page, seed);
  await draftProposal(page, 'Repeated occurrence');
  await capture(page, 'draft', surface);
  const created = await saveProposal(page, seed);
  const proposal = created.workspace.proposals[0];
  if (!proposal) throw new Error('Owned proposal was not persisted.');
  expect(proposal.target).toEqual(target);
  expect(created.workspace.versions).toHaveLength(1);
  expect(created.workspace.versions[0]?.replacementText).toBe(replacement);
  expect(created.workspace.versions[0]?.rationale).toBe(rationale);
  expect(created.workspace.versions[0]?.replacementSha256).toBe(
    createHash('sha256').update(replacement).digest('hex'),
  );
  await page.reload();
  await expect(finding(page)).toBeVisible();
  await showProposals(page);
  await selectProposal(page, 'Repeated occurrence');
  await expect(
    proposals(page).getByRole('region', { name: 'Original passage', exact: true }),
  ).toContainText(target.quote);
  await expect(
    proposals(page).getByRole('region', { name: 'Proposed replacement', exact: true }),
  ).toContainText(replacement);
  await proposals(page).getByText('Exact source binding', { exact: true }).click();
  await expect(
    proposals(page).getByText(target.extractionVersionId, { exact: true }),
  ).toBeVisible();
  expect(
    await proposals(page)
      .locator('dt')
      .filter({ hasText: /^Extraction SHA-256$/u })
      .evaluate((term) => term.nextElementSibling?.textContent),
  ).toBe(target.extractionTextSha256);
  const decisionNote = '  Owned version-one acceptance.\n';
  const accepted = await mutateDecision(page, seed, 'Accept proposal', decisionNote);
  expect(accepted.workspace.decisions[0]?.proposalContentVersion).toBe(1);
  expect(accepted.workspace.decisions[0]?.note).toBe(decisionNote);
  await proposals(page).getByRole('button', { name: 'Revise proposal', exact: true }).click();
  const nextReplacement = `${replacement}\nOwned second version.`;
  await proposals(page)
    .getByRole('textbox', { name: 'Replacement text', exact: true })
    .fill(nextReplacement);
  await proposals(page)
    .getByRole('textbox', { name: 'Proposal rationale', exact: true })
    .fill('Owned second-version rationale.');
  const revisedResponse = page.waitForResponse(
    (item) =>
      new URL(item.url()).pathname === `/api${proposalPath(seed)}/${proposal.id}/versions` &&
      item.request().method() === 'POST',
  );
  await proposals(page).getByRole('button', { name: 'Save new version', exact: true }).click();
  const revised = await contractResponse(
    'edit-proposal-mutation-response',
    await revisedResponse,
    201,
  );
  expect(revised.workspace.proposals[0]?.target).toEqual(target);
  expect(revised.workspace.versions.map((item) => item.contentVersion).sort()).toEqual([1, 2]);
  expect(revised.workspace.decisions).toEqual(accepted.workspace.decisions);
  await expect(
    proposals(page).getByRole('button', { name: 'Accept proposal', exact: true }),
  ).toBeEnabled();
  await mutateDecision(page, seed, 'Reject proposal', 'Owned version-two rejection.');
  await mutateDecision(page, seed, 'Reopen proposal', 'Owned explicit reconsideration.');
  const persisted = await workspace(page, seed);
  expect(persisted.versions).toHaveLength(2);
  expect(
    persisted.decisions
      .toSorted((left, right) => left.reviewRevision - right.reviewRevision)
      .map((item) => [item.proposalContentVersion, item.disposition]),
  ).toEqual([
    [1, 'accepted'],
    [2, 'rejected'],
    [2, 'unreviewed'],
  ]);
  expect(persisted.versions.find((item) => item.contentVersion === 1)?.replacementText).toBe(
    replacement,
  );
  expect(persisted.versions.find((item) => item.contentVersion === 2)?.replacementText).toBe(
    nextReplacement,
  );
  await proposals(page)
    .getByText(/^Proposal history\b/u)
    .click();
  await expect(
    proposals(page).getByText('Owned version-one acceptance.', { exact: true }),
  ).toBeVisible();
  await expect(
    proposals(page).getByText('Owned version-two rejection.', { exact: true }),
  ).toBeVisible();
  await capture(page, 'history', surface);
  await proposals(page)
    .getByRole('combobox', { name: 'Proposal version', exact: true })
    .selectOption('1');
  await expect(
    proposals(page).getByRole('region', { name: 'Proposed replacement', exact: true }),
  ).toContainText(replacement);
  await expect(
    proposals(page).getByRole('region', { name: 'Proposed replacement', exact: true }),
  ).not.toContainText('Owned second version.');
  await expect(
    proposals(page).getByRole('button', { name: 'Accept proposal', exact: true }),
  ).toBeDisabled();
  await expect(
    proposals(page).getByRole('button', { name: 'Revise proposal', exact: true }),
  ).toBeDisabled();
  const original = await get(
    page,
    'document-response',
    `/matters/${seed.matter.id}/documents/${seed.documentId}`,
  );
  expect(original.document.extractionVersion.normalizedText).not.toContain(replacement);
  expect(original.document.extractionVersion.id).toBe(target.extractionVersionId);
});

test('a refreshed external version cannot silently rebase an old revision draft or decision note', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'proposal external content revision');
  await openReview(page, seed);
  await draftProposal(page);
  const created = await saveProposal(page, seed);
  const proposal = created.workspace.proposals[0];
  if (!proposal) throw new Error('Owned proposal is missing.');
  await selectProposal(page);
  await proposals(page)
    .getByRole('textbox', { name: 'Proposal decision note', exact: true })
    .fill('Owned unsaved note about version one only.');
  await proposals(page).getByRole('button', { name: 'Revise proposal', exact: true }).click();
  const privateDraft = 'Owned unsaved revision based on version one.';
  await proposals(page)
    .getByRole('textbox', { name: 'Replacement text', exact: true })
    .fill(privateDraft);
  const external = await post(
    page,
    'edit-proposal-mutation-response',
    `${proposalPath(seed)}/${proposal.id}/versions`,
    {
      operationId: randomUUID(),
      expectedRevision: created.workspace.review.revision,
      expectedContentVersion: 1,
      replacementText: 'Owned externally saved version two.',
      rationale: 'Owned colleague revision after this draft started.',
    },
  );
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    proposals(page)
      .getByRole('alert')
      .filter({ hasText: 'A newer proposal version is available.' }),
  ).toBeVisible();
  await expect(
    proposals(page).getByRole('textbox', { name: 'Replacement text', exact: true }),
  ).toHaveValue(privateDraft);
  await expect(
    proposals(page).getByRole('button', { name: 'Save new version', exact: true }),
  ).toBeDisabled();
  expect(await workspace(page, seed)).toEqual(external.workspace);
  await proposals(page).getByRole('button', { name: 'Cancel revision', exact: true }).click();
  await expect(
    proposals(page).getByRole('region', { name: 'Proposed replacement', exact: true }),
  ).toContainText('Owned externally saved version two.');
  await expect(
    proposals(page).getByRole('textbox', { name: 'Proposal decision note', exact: true }),
  ).toHaveValue('');
  const persisted = await workspace(page, seed);
  expect(persisted.versions).toHaveLength(2);
  expect(persisted.decisions).toHaveLength(0);
  expect(persisted.versions.some((item) => item.replacementText === privateDraft)).toBe(false);
});

test('a concurrent shared review revision preserves the proposal draft before an explicit fresh save', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'proposal conflict');
  await openReview(page, seed);
  await draftProposal(page);
  const changed = await concurrentDecision(
    page,
    seed,
    'retained',
    'Owned concurrent finding decision.',
  );
  const conflict = page.waitForResponse(
    (item) =>
      new URL(item.url()).pathname === `/api${proposalPath(seed)}` &&
      item.request().method() === 'POST',
  );
  await proposals(page).getByRole('button', { name: 'Save proposal', exact: true }).click();
  expect((await conflict).status()).toBe(409);
  await expect(
    proposals(page).getByRole('textbox', { name: 'Replacement text', exact: true }),
  ).toHaveValue(replacement);
  await expect(
    proposals(page).getByRole('textbox', { name: 'Proposal rationale', exact: true }),
  ).toHaveValue(rationale);
  expect((await workspace(page, seed)).proposals).toHaveLength(0);
  await expect(
    proposals(page).getByRole('button', { name: 'Save proposal', exact: true }),
  ).toBeEnabled();
  const saved = await saveProposal(page, seed);
  expect(saved.workspace.review.revision).toBe(changed.review.revision + 1);
  expect(saved.workspace.proposals).toHaveLength(1);
  expect(saved.workspace.versions).toHaveLength(1);
  expect(saved.workspace.proposals[0]?.target).toEqual(seed.span);
});

test('an unknown successful proposal response retries its exact operation without creating a duplicate', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'proposal unknown response');
  await openReview(page, seed);
  await draftProposal(page);
  const sent: unknown[] = [];
  page.on('request', (request) => {
    if (
      new URL(request.url()).pathname === `/api${proposalPath(seed)}` &&
      request.method() === 'POST'
    )
      sent.push(request.postDataJSON());
  });
  const gate = await responseGate(page, `/api${proposalPath(seed)}`, 'POST');
  try {
    await proposals(page).getByRole('button', { name: 'Save proposal', exact: true }).click();
    const captured = await gate.captured();
    expect(captured.status).toBe(201);
    const committed = parseContract('edit-proposal-mutation-response', captured.body);
    expect((await workspace(page, seed)).proposals).toHaveLength(1);
    await gate.abortDelivery();
    await expect(
      proposals(page).getByRole('button', { name: 'Retry saved request', exact: true }),
    ).toBeEnabled();
    const retriedResponse = page.waitForResponse(
      (item) =>
        new URL(item.url()).pathname === `/api${proposalPath(seed)}` &&
        item.request().method() === 'POST',
    );
    await proposals(page).getByRole('button', { name: 'Retry saved request', exact: true }).click();
    const retried = await contractResponse(
      'edit-proposal-mutation-response',
      await retriedResponse,
      201,
    );
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(retried.receipt).toEqual(committed.receipt);
    expect(retried.workspace).toEqual(committed.workspace);
    expect((await workspace(page, seed)).versions).toHaveLength(1);
    await expect(
      proposals(page).getByRole('button', { name: 'Retry saved request', exact: true }),
    ).toHaveCount(0);
  } finally {
    await gate.dispose();
  }
});

test('a committed proposal settles once while its section is hidden', async ({ page }) => {
  await signIn(page);
  const seed = await seedReview(page, 'proposal hidden completion');
  await openReview(page, seed);
  await draftProposal(page);
  const gate = await responseGate(page, `/api${proposalPath(seed)}`, 'POST');
  try {
    await proposals(page).getByRole('button', { name: 'Save proposal', exact: true }).click();
    expect((await gate.captured()).status).toBe(201);
    await section(page, 'Files');
    await gate.release();
    await expect(
      page.getByRole('textbox', { name: 'Replacement text', exact: true, includeHidden: true }),
    ).toHaveCount(0);
    await section(page, 'Reviews');
    await showProposals(page);
    await expect(
      proposals(page).getByRole('region', { name: 'Original passage', exact: true }),
    ).toBeVisible();
    expect((await workspace(page, seed)).proposals).toHaveLength(1);
    expect((await workspace(page, seed)).versions).toHaveLength(1);
    await expect(
      proposals(page).getByRole('region', { name: 'Proposed replacement', exact: true }),
    ).toContainText(replacement);
  } finally {
    await gate.dispose();
  }
});

test('an older proposal decision response cannot replace a newer authoritative history', async ({
  page,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'proposal stale decision');
  await openReview(page, seed);
  await draftProposal(page);
  const created = await saveProposal(page, seed);
  const proposal = created.workspace.proposals[0];
  if (!proposal) throw new Error('Owned proposal is missing.');
  await selectProposal(page);
  const gate = await responseGate(
    page,
    `/api${proposalPath(seed)}/${proposal.id}/decisions`,
    'POST',
  );
  try {
    await proposals(page)
      .getByRole('textbox', { name: 'Proposal decision note', exact: true })
      .fill('Owned older acceptance.');
    await proposals(page).getByRole('button', { name: 'Accept proposal', exact: true }).click();
    const captured = await gate.captured();
    expect(captured.status).toBe(201);
    const accepted = parseContract('edit-proposal-mutation-response', captured.body);
    await section(page, 'Files');
    const newer = await post(
      page,
      'edit-proposal-mutation-response',
      `${proposalPath(seed)}/${proposal.id}/decisions`,
      {
        operationId: randomUUID(),
        expectedRevision: accepted.workspace.review.revision,
        proposalContentVersion: 1,
        disposition: 'rejected',
        note: 'Owned newer authoritative rejection.',
      },
    );
    await section(page, 'Reviews');
    await showProposals(page);
    await expect(
      proposals(page).getByRole('region', { name: 'Original passage', exact: true }),
    ).toBeVisible();
    await proposals(page)
      .getByText(/^Proposal history\b/u)
      .click();
    await expect(
      proposals(page).getByText('Owned newer authoritative rejection.', { exact: true }).first(),
    ).toBeVisible();
    const inspect = await proposals(page).evaluateHandle((root) => {
      const state = { regressed: false };
      const observer = new MutationObserver((records) => {
        state.regressed ||= root.querySelector('.proposal-status')?.textContent === 'Accepted';
        for (const record of records) {
          state.regressed ||=
            record.type === 'characterData' &&
            record.oldValue === 'Accepted' &&
            record.target.parentElement?.classList.contains('proposal-status') === true;
          for (const node of record.addedNodes)
            if (node instanceof Element)
              state.regressed ||=
                (node.matches('.proposal-status') && node.textContent === 'Accepted') ||
                [...node.querySelectorAll('.proposal-status')].some(
                  (status) => status.textContent === 'Accepted',
                );
        }
      });
      observer.observe(root, {
        subtree: true,
        childList: true,
        characterData: true,
        characterDataOldValue: true,
      });
      return { state, observer };
    });
    try {
      const delivered = page.waitForResponse(
        (item) =>
          new URL(item.url()).pathname === `/api${proposalPath(seed)}/${proposal.id}/decisions` &&
          item.request().method() === 'POST',
      );
      await gate.release();
      await (await delivered).finished();
      await expect(reviews(page).getByRole('article')).toHaveAttribute('aria-busy', 'false');
      expect(await workspace(page, seed)).toEqual(newer.workspace);
      await expect(
        proposals(page).getByRole('button', { name: 'Retry saved request', exact: true }),
      ).toHaveCount(0);
      await expect(
        proposals(page).getByRole('button', { name: 'Reject proposal', exact: true }),
      ).toBeDisabled();
      await expect(proposals(page).getByText('Rejected', { exact: true })).toBeVisible();
      expect(await inspect.evaluate((watch) => watch.state.regressed)).toBe(false);
    } finally {
      await inspect.evaluate((watch) => watch.observer.disconnect());
      await inspect.dispose();
    }
  } finally {
    await gate.dispose();
  }
});

test('uncited-source revocation removes proposal content and hidden drafts before a late success arrives', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'proposal lineage revocation');
  await openReview(page, seed);
  await draftProposal(page);
  const gate = await responseGate(page, `/api${proposalPath(seed)}`, 'POST');
  try {
    await proposals(page).getByRole('button', { name: 'Save proposal', exact: true }).click();
    expect((await gate.captured()).status).toBe(201);
    await section(page, 'Files');
    await control.setSourceAccess(seed.matter.id, seed.uncitedDocumentId, false);
    await section(page, 'Reviews');
    const protectedText = [
      seed.detail.review.title,
      'Notice wording',
      unicodeQuote,
      replacement,
      rationale,
    ];
    await expectReviewEvicted(page, protectedText);
    const observed = await observeForbiddenReviewContent(page, protectedText);
    const delivered = page.waitForResponse(
      (item) =>
        new URL(item.url()).pathname === `/api${proposalPath(seed)}` &&
        item.request().method() === 'POST',
    );
    await gate.release();
    await (await delivered).finished();
    const denied = await page.request.get(`/api${proposalPath(seed)}`);
    try {
      expect(denied.status()).toBe(404);
    } finally {
      await denied.dispose();
    }
    await expectReviewEvicted(page, protectedText);
    expect(await observed()).toBe(false);
  } finally {
    await control.setSourceAccess(seed.matter.id, seed.uncitedDocumentId, true);
    await gate.dispose();
  }
});

test('an equally authorized account cannot inherit the previous subject’s proposal draft', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedReview(page, 'proposal account switch');
  await openReview(page, seed);
  await draftProposal(page);
  const peer = await control.createPeerSession(seed.matter.id);
  await page.context().addCookies([
    {
      name: 'legal_local_session',
      value: peer.token,
      url: new URL(page.url()).origin,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  const switched = page.waitForResponse((item) => new URL(item.url()).pathname === '/api/session');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  expect((await contractResponse('session', await switched, 200)).principal.id).toBe(
    peer.principalId,
  );
  await expect(page.getByText('Synthetic browser peer solicitor', { exact: true })).toBeVisible();
  await expect(finding(page)).toBeVisible();
  for (const needle of [replacement, rationale]) {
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
  expect((await workspace(page, seed)).proposals).toHaveLength(0);
});
