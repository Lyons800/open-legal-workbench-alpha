import { parseContract } from '@open-legal-workbench/contracts';
import { test, expect } from './fixtures.js';
import { get } from './support/api.js';
import { cellPath, changeCell, currentTable, seedTable } from './support/review-tables.js';
import { responseGate } from './support/response-gate.js';
import {
  assistance,
  assistancePath,
  configureCellAssistance,
  openAssistedCell,
  waitForCellRun,
} from './support/table-assistance.js';
import { signIn } from './support/ui.js';

test('inline assistance refresh reloads a concurrently edited cell and never rebases the completed result', async ({
  page,
  control,
}) => {
  await signIn(page);
  const seed = await seedTable(page, 'assistance refresh recovery');
  const criterion = seed.detail.criteriaVersion.criteria[0]!.id;
  await control.approveTableProcessing(seed.matter.id, seed.detail.table.id);
  await openAssistedCell(page, seed.detail, seed.documentId);
  await configureCellAssistance(page);
  const gate = await responseGate(
    page,
    `/api${cellPath(seed.detail, seed.documentId, criterion)}/assistance-runs`,
    'POST',
    { sameOriginPost: true },
  );
  try {
    await assistance(page).getByRole('button', { name: 'Request assistance', exact: true }).click();
    const { run } = parseContract('table-assistance-run-response', (await gate.captured()).body);
    // Finish the real response before the concurrent edit. Only the enqueue acknowledgement
    // is delayed, so heartbeat timing cannot create another unknown budget hold.
    await waitForCellRun(page, seed.detail, run.id, 'completed');
    const { result } = await get(
      page,
      'table-assistance-result-response',
      `${assistancePath(seed.detail, run.id)}/result`,
    );
    expect(result.expectedCellRevision).toBe(0);
    await changeCell(page, seed.detail, seed.documentId, criterion, {
      kind: 'answer',
      expectedRevision: 0,
      answer: {
        state: 'answered',
        value: { type: 'text', text: 'Owned newer answer from another reviewer.' },
        rationale: 'Owned reviewer independently inspected the exact source.',
        spanIds: [seed.span.id],
      },
    });
    await gate.release();
    // No focus event: the acknowledgement refresh observes a newer preflight revision.
    const error = assistance(page).getByRole('alert');
    await expect(error).toBeVisible();
    await error.getByRole('button', { name: 'Refresh assistance', exact: true }).click();
    await expect(
      page
        .getByRole('region', { name: 'Cell inspection', exact: true })
        .getByRole('textbox', { name: 'Answer value', exact: true }),
    ).toHaveValue('Owned newer answer from another reviewer.');
    await expect(error).toHaveCount(0);
    await expect(
      assistance(page).getByRole('combobox', { name: 'Request history', exact: true }),
    ).toHaveValue(run.id);
    await expect(
      assistance(page).getByText(/remains inspectable and cannot overwrite this cell/u),
    ).toBeVisible();
    await expect(
      assistance(page).getByRole('button', { name: 'Review suggestion for saving', exact: true }),
    ).toBeDisabled();
    const cell = (await currentTable(page, seed.detail)).cells.find(
      (item) => item.rowDocumentVersionId === seed.documentId && item.criterionId === criterion,
    )!;
    expect(cell.revision).toBe(1);
    expect(cell.answer).toMatchObject({
      state: 'answered',
      value: { type: 'text', text: 'Owned newer answer from another reviewer.' },
    });
    expect(cell.decision).toBeNull();
    expect(await control.tableAssistanceRequestCount(run.id)).toBe(1);
  } finally {
    await gate.dispose();
  }
});
