export function browserCohorts(input: {
  args: readonly string[];
  assessmentFixture: boolean;
  candidateFixture: boolean;
}): string[][];
export function manualBrowserReportTag(
  args: readonly string[],
): 'manual' | 'manual-built' | 'manual-vite' | 'manual-forwarded';
export function assessmentBrowserReportTag(
  args: readonly string[],
):
  | 'assessments'
  | 'assessments-built'
  | 'assessments-vite'
  | 'assessments-forwarded'
  | 'assessments-batches-built'
  | 'assessments-batches-vite';
export function runBrowserCohorts(
  cohorts: readonly (readonly string[])[],
  run: (args: string[]) => Promise<number>,
): Promise<number>;
