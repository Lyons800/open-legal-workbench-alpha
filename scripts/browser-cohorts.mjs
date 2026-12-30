// Shared pure planning only. No environment, runtime imports or owned fixture startup.
const projects = Object.freeze({
  'built-chromium': 'manual-built',
  'vite-chromium': 'manual-vite',
  'forwarded-chromium': 'manual-forwarded',
});
const assessmentProjects = Object.freeze({
  'built-chromium': 'assessments-built',
  'vite-chromium': 'assessments-vite',
  'forwarded-chromium': 'assessments-forwarded',
  'batch-built-chromium': 'assessments-batches-built',
  'batch-vite-chromium': 'assessments-batches-vite',
  'assistant-built-chromium': 'assistant-built',
  'assistant-vite-chromium': 'assistant-vite',
  'assistant-forwarded-chromium': 'assistant-forwarded',
  'retrieval-built-chromium': 'retrieval-built',
  'retrieval-vite-chromium': 'retrieval-vite',
  'retrieval-forwarded-chromium': 'retrieval-forwarded',
  'conversation-built-chromium': 'conversation-built',
  'conversation-vite-chromium': 'conversation-vite',
  'conversation-forwarded-chromium': 'conversation-forwarded',
  'conversation-notes-built-chromium': 'conversation-notes-built',
  'conversation-notes-vite-chromium': 'conversation-notes-vite',
  'conversation-notes-forwarded-chromium': 'conversation-notes-forwarded',
});

export function browserCohorts({ args, assessmentFixture, candidateFixture }) {
  // Unknown remote submissions retain concurrency holds. Give each surface a fresh owned
  // installation. Batch cancellation also retains genuine postdispatch holds, so the batch
  // scenarios and matter assistant own installations independently of the other subjects.
  // Retrieval cancellation retains the same dispatching holds, including after a run becomes
  // inactive. It owns separate installations rather than changing genuine processing limits.
  // Multi-turn conversations also retain genuine cancelled dispatches and own fresh fixtures.
  // Their note continuation owns separate fixtures so old unknown holds remain unchanged.
  if (assessmentFixture) {
    if (args.some((arg) => arg === '--project' || arg.startsWith('--project=')))
      return [['--assessment-fixture', ...args]];
    return Object.keys(assessmentProjects).map((name) => [
      '--assessment-fixture',
      `--project=${name}`,
      ...args,
    ]);
  }
  if (candidateFixture) return [['--candidate-fixture', ...args]];
  if (args.length) return [[...args]];
  // Keep the complete Vite suite inside the existing per-lifecycle deadline. Playwright owns
  // the disjoint file partition; both halves receive separate complete fixture lifecycles.
  return Object.keys(projects).flatMap((name) =>
    name === 'vite-chromium'
      ? [1, 2].map((index) => [`--project=${name}`, `--shard=${index}/2`])
      : [[`--project=${name}`]],
  );
}

export function assessmentBrowserReportTag(args) {
  const selected = selectedProjects(args);
  return selected.length === 1 && Object.hasOwn(assessmentProjects, selected[0])
    ? assessmentProjects[selected[0]]
    : 'assessments';
}

/** Only one exact project selector can name a report; patterns and aggregates keep the old tag. */
export function manualBrowserReportTag(args) {
  const selected = selectedProjects(args);
  if (selected.length !== 1 || !Object.hasOwn(projects, selected[0])) return 'manual';
  const base = projects[selected[0]];
  const shards = [];
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === '--shard') shards.push(args[++index]);
    else if (argument.startsWith('--shard=')) shards.push(argument.slice('--shard='.length));
  }
  if (!shards.length) return base;
  if (base === 'manual-vite' && shards.length === 1 && ['1/2', '2/2'].includes(shards[0]))
    return `${base}-${shards[0].replace('/', '-of-')}`;
  return 'manual';
}

function selectedProjects(args) {
  const selected = [];
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === '--project') selected.push(args[++index]);
    else if (argument.startsWith('--project=')) selected.push(argument.slice('--project='.length));
  }
  return selected;
}

/** The next fixture cannot start before the prior complete owned lifecycle and cleanup settle. */
export async function runBrowserCohorts(cohorts, run) {
  for (const args of cohorts) {
    const code = await run([...args]);
    if (code !== 0) return code;
  }
  return 0;
}
