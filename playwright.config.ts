import { defineConfig } from '@playwright/test';
import { assessmentBrowserReportTag, manualBrowserReportTag } from './scripts/browser-cohorts.mjs';

const assessmentFixture = process.env.LEGAL_BROWSER_ASSESSMENT_FIXTURE === '1';
const candidateFixture = process.env.LEGAL_BROWSER_CANDIDATE_FIXTURE === '1';
if (assessmentFixture && candidateFixture)
  throw new Error('Select only one owned browser fixture profile.');
const manualFixture = !assessmentFixture && !candidateFixture;
const cohort = assessmentFixture
  ? assessmentBrowserReportTag(process.argv.slice(2))
  : candidateFixture
    ? 'candidates'
    : manualBrowserReportTag(process.argv.slice(2));
const endpoint = process.env.LEGAL_BROWSER_WS_ENDPOINT;
if (!endpoint) throw new Error('Run browser tests through pnpm test:browser.');
let address: URL;
try {
  address = new URL(endpoint);
} catch {
  throw new Error('The owned browser test connection is unavailable.');
}
if (address.protocol !== 'ws:' || address.hostname !== '127.0.0.1' || !address.port)
  throw new Error('Browser tests require the controller-owned loopback browser.');

export default defineConfig<{ surface: 'built' | 'vite' | 'forwarded' }>({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  failOnFlakyTests: true,
  timeout: 45_000,
  // Leave time for Playwright diagnostics before the controller's outer deadline.
  globalTimeout: (manualFixture ? 12 : 8) * 60_000,
  expect: { timeout: 10_000 },
  outputDir: `./test-results/browser-${cohort}`,
  reporter: [
    ['list'],
    ['html', { outputFolder: `./playwright-report/${cohort}`, open: 'never' }],
    ['json', { outputFile: `./test-results/browser-${cohort}-summary.json` }],
  ],
  use: {
    browserName: 'chromium',
    connectOptions: { wsEndpoint: endpoint },
    viewport: { width: 1440, height: 1000 },
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
    bypassCSP: false,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    ...(['built', 'vite'] as const).map((surface) => ({
      name: `${surface}-chromium`,
      ...(manualFixture || assessmentFixture
        ? {
            outputDir: `./test-results/browser-${manualFixture ? 'manual' : 'assessments'}-${surface}`,
          }
        : {}),
      testMatch: assessmentFixture
        ? '**/assessment*.spec.ts'
        : candidateFixture
          ? '**/candidate*.spec.ts'
          : '**/*.spec.ts',
      testIgnore: assessmentFixture
        ? ['**/assessment-forwarded.spec.ts', '**/assessment-table-assistance-batches.spec.ts']
        : candidateFixture
          ? ['**/candidate-forwarded.spec.ts']
          : [
              '**/forwarded.spec.ts',
              '**/assessment*.spec.ts',
              '**/candidate*.spec.ts',
              '**/assistant*.spec.ts',
            ],
      use: { surface },
    })),
    ...(assessmentFixture
      ? (['built', 'vite'] as const).map((surface) => ({
          name: `batch-${surface}-chromium`,
          outputDir: `./test-results/browser-assessments-batches-${surface}`,
          testMatch: '**/assessment-table-assistance-batches.spec.ts',
          use: { surface },
        }))
      : []),
    ...(assessmentFixture
      ? (['built', 'vite', 'forwarded'] as const).map((surface) => ({
          name: `assistant-${surface}-chromium`,
          outputDir: `./test-results/browser-assistant-${surface}`,
          testMatch:
            surface === 'forwarded' ? '**/assistant-forwarded.spec.ts' : '**/assistant.spec.ts',
          use: { surface },
        }))
      : []),
    ...(assessmentFixture
      ? (['built', 'vite', 'forwarded'] as const).map((surface) => ({
          name: `retrieval-${surface}-chromium`,
          outputDir: `./test-results/browser-retrieval-${surface}`,
          testMatch:
            surface === 'forwarded'
              ? '**/assistant-retrieval-forwarded.spec.ts'
              : '**/assistant-retrieval.spec.ts',
          use: { surface },
        }))
      : []),
    ...(assessmentFixture
      ? (['built', 'vite', 'forwarded'] as const).map((surface) => ({
          name: `conversation-${surface}-chromium`,
          outputDir: `./test-results/browser-conversation-${surface}`,
          testMatch:
            surface === 'forwarded'
              ? '**/assistant-conversations-forwarded.spec.ts'
              : '**/assistant-conversations.spec.ts',
          use: { surface },
        }))
      : []),
    ...(assessmentFixture
      ? (['built', 'vite', 'forwarded'] as const).map((surface) => ({
          name: `conversation-notes-${surface}-chromium`,
          outputDir: `./test-results/browser-conversation-notes-${surface}`,
          testMatch:
            surface === 'forwarded'
              ? '**/assistant-conversation-notes-forwarded.spec.ts'
              : '**/assistant-conversation-notes.spec.ts',
          use: { surface },
        }))
      : []),
    {
      name: 'forwarded-chromium',
      ...(manualFixture || assessmentFixture
        ? {
            outputDir: `./test-results/browser-${manualFixture ? 'manual' : 'assessments'}-forwarded`,
          }
        : {}),
      testMatch: assessmentFixture
        ? '**/assessment-forwarded.spec.ts'
        : candidateFixture
          ? '**/candidate-forwarded.spec.ts'
          : [
              '**/forwarded.spec.ts',
              '**/library.spec.ts',
              '**/firm-library.spec.ts',
              '**/published-table.spec.ts',
              '**/matter-notes.spec.ts',
              '**/matter-evidence-notes.spec.ts',
              '**/source-workspace.spec.ts',
              '**/source-selection.spec.ts',
              '**/source-reader-refresh-focus.spec.ts',
              '**/source-inspection-continuity.spec.ts',
              '**/workspace-chrome.spec.ts',
            ],
      use: { surface: 'forwarded' },
    },
  ],
});
