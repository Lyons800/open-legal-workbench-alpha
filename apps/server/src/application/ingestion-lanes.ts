/** A fatal lane error stops scheduling, while the peer finishes its in-flight work. */
export async function drainIngestionLanes(
  lanes: readonly (() => Promise<void>)[],
  stop: () => void,
): Promise<void> {
  const outcomes = await Promise.allSettled(
    lanes.map(async (run) => {
      try {
        await run();
      } catch {
        stop();
        throw new Error('An ingestion lane stopped unexpectedly');
      }
    }),
  );
  if (outcomes.some((outcome) => outcome.status === 'rejected'))
    throw new Error('An ingestion lane stopped unexpectedly');
}
