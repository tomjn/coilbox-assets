import { expect, test } from "bun:test";
import { servingAfterDeploy } from "./deployWait";

/**
 * A published site that swaps to a new deploy at a known time, and a clock
 * that only moves when something sleeps.
 */
function site(alreadyServed: string[], deploying: string[], landsAt: number, failsAt = Infinity) {
  let clock = 0;
  const sleeps: number[] = [];

  const served = async (path: string) =>
    alreadyServed.includes(path) || (deploying.includes(path) && clock >= landsAt);

  return {
    sleeps,
    wait: {
      landed: served,
      served,
      failed: async () => clock >= failsAt,
      sleep: async (ms: number) => {
        sleeps.push(ms);
        clock += ms;
      },
      now: () => clock,
      timeoutMs: 1000,
      pollMs: 100,
    },
  };
}

// The promotion run of 2026-10-07: the batch opened with an object an earlier
// run had already published, so a wait on the first path ended at once and the
// 50 this run pushed were asked for before their deploy had finished.
test("waits for the deploy when the batch opens with a path that is already served", async () => {
  const world = site(["old"], ["new"], 300);

  const live = await servingAfterDeploy(["old", "new"], new Set(["new"]), world.wait);

  expect(live).toEqual(["old", "new"]);
  expect(world.sleeps).toEqual([100, 100, 100]);
});

test("does not wait when this run committed none of the paths", async () => {
  const world = site(["old"], [], 0);

  const live = await servingAfterDeploy(["old", "absent"], new Set(), world.wait);

  expect(live).toEqual(["old"]);
  expect(world.sleeps).toEqual([]);
});

test("stops waiting at the timeout and reports what is served", async () => {
  const world = site(["old"], ["new"], Infinity);

  const live = await servingAfterDeploy(["old", "new"], new Set(["new"]), world.wait);

  expect(live).toEqual(["old"]);
  expect(world.sleeps.length).toBe(10);
});

test("an empty list asks nothing", async () => {
  const world = site([], [], 0);

  expect(await servingAfterDeploy([], new Set(["new"]), world.wait)).toEqual([]);
  expect(world.sleeps).toEqual([]);
});

// The Pages deploy of 2026-12-01 failed after 22 seconds and the run waited out
// the whole timeout for a site that was never going to change.
test("a deploy that fails ends the wait there, and the new paths are not served", async () => {
  const world = site(["old"], ["new"], Infinity, 200);

  const live = await servingAfterDeploy(["old", "new"], new Set(["new"]), world.wait);

  expect(live).toEqual(["old"]);
  expect(world.sleeps).toEqual([100, 100]);
});

/** A site where each path starts answering at its own time. */
function staggered(answersAt: Record<string, number>) {
  let clock = 0;
  const sleeps: number[] = [];
  const served = async (path: string) => clock >= (answersAt[path] ?? Infinity);

  return {
    sleeps,
    wait: {
      landed: served,
      served,
      failed: async () => false,
      sleep: async (ms: number) => {
        sleeps.push(ms);
        clock += ms;
      },
      now: () => clock,
      timeoutMs: 1000,
      pollMs: 100,
    },
  };
}

// The promotion run of 2026-12-07: the first path the run pushed answered, one
// other of the 200 did not yet, and the run stopped 3 seconds before the Pages
// deploy finished.
test("asks again for a pushed path that answers later than the first", async () => {
  const world = staggered({ first: 300, lagging: 500 });

  const live = await servingAfterDeploy(
    ["first", "lagging"],
    new Set(["first", "lagging"]),
    world.wait,
  );

  expect(live).toEqual(["first", "lagging"]);
  expect(world.sleeps).toEqual([100, 100, 100, 100, 100]);
});

test("does not keep asking for a path this run did not push", async () => {
  const world = staggered({ new: 300 });

  const live = await servingAfterDeploy(["gone", "new"], new Set(["new"]), world.wait);

  expect(live).toEqual(["new"]);
  expect(world.sleeps).toEqual([100, 100, 100]);
});
