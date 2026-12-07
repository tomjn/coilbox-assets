/**
 * Waiting for a push to the assets repo to become the published site.
 */

export interface DeployWait {
  /** The cheap question asked on every poll while the deploy is awaited. */
  landed(path: string): Promise<boolean>;
  /** Whether the published site answers for a path. */
  served(path: string): Promise<boolean>;
  /** Whether the deploy this run asked for has failed for good, so there is
   *  nothing left to wait for. */
  failed(): Promise<boolean>;
  sleep(ms: number): Promise<unknown>;
  now(): number;
  timeoutMs: number;
  pollMs: number;
}

/**
 * Which of these paths the durable tier is serving, having waited for the
 * deploy that carries the ones this run committed.
 *
 * One new path going live means the deploy has started to land. It has to be
 * a path this run committed: a batch also carries objects an earlier run
 * published, and those answer before the deploy has started. With nothing
 * committed there is no deploy to wait for.
 *
 * Other new paths can still miss for a few seconds after that, as on
 * 2026-12-07, so one this run committed that does not answer is asked again
 * until the same deadline. A path it did not commit is asked once, because no
 * deploy is coming that would change its answer.
 *
 * A deploy that fails ends the wait there and then, rather than at the
 * timeout. The paths are then reported as not served, which is the truth.
 */
export async function servingAfterDeploy(
  paths: string[],
  committed: ReadonlySet<string>,
  wait: DeployWait,
): Promise<string[]> {
  const awaited = paths.find((path) => committed.has(path));
  const deadline = wait.now() + wait.timeoutMs;

  if (awaited !== undefined) {
    while (!(await wait.landed(awaited)) && wait.now() < deadline) {
      if (await wait.failed()) break;
      await wait.sleep(wait.pollMs);
    }
  }

  // Confirm every one of them rather than inferring it.
  const live = new Set<string>();
  let unserved = paths;
  for (;;) {
    for (const path of unserved) {
      if (await wait.served(path)) live.add(path);
    }
    unserved = unserved.filter((path) => !live.has(path));
    if (!unserved.some((path) => committed.has(path))) break;
    if (wait.now() >= deadline || (await wait.failed())) break;
    await wait.sleep(wait.pollMs);
  }
  return paths.filter((path) => live.has(path));
}
