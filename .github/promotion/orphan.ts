import type { PromotionStore } from "./jobStore";

/**
 * Clearing staging objects nothing claims (issues #113 and #335).
 *
 * ## The ways an object stops being claimed, and who owns each
 *
 * 1. A newer archive replaces a picture (#106), or an upload stored its bytes
 *    and its row was never written. Either way staging holds an object no
 *    row names, and {@link sweepStagedObjects} asks the hub for those.
 * 2. A promoted picture whose staging copy has not been deleted yet. Not this
 *    module. `promote.ts` already drains those from `asset.blob_path`
 *    at the top of every run, gated on the durable tier actually serving the
 *    bytes, and a second sweeper over the same objects would be a second thing
 *    that can delete them without that gate.
 */

/** How many objects one sweep handles. The bucket normally holds none nothing
 *  claims and a replacement adds one, so this bounds a pathological run rather
 *  than a normal one, the way `PROMOTION_BATCH` does. */
export const CLEANUP_BATCH = 200;

/** The one side effect a sweep has, injected for the same reason
 *  `PromotionPorts` is: a test must be able to watch what would be deleted
 *  without a store to delete it from. */
export interface CleanupPorts {
  /** Remove staged objects. Safe to repeat. */
  discardStaged(paths: string[]): Promise<void>;
  say(message: string): void;
}

export interface CleanupResult {
  /** Objects deleted from the staging tier. */
  deleted: number;
  /** Objects left alone because a row claimed them after the listing, each of
   *  which was said out loud. */
  kept: number;
}

// ## How a deletion is made safe
//
// The hub lists what nothing claims (`staged/unclaimed`), and every staging
// deletion, the sweep's and promotion's drain alike, goes through
// {@link deleteStagedObjects}. That reserves each path under a lock an upload
// also takes, so an upload cannot reuse an object between the claim check and
// the delete. `PromotionJob.php` in the hub keeps that lock.

/** One bucket object nothing claims. */
export interface UnclaimedStagedObject {
  path: string;
  bytes: number;
  created_at: string;
}

/**
 * Delete bucket objects nothing claims, and answer with the paths deleted.
 *
 * Reserve, delete, release, in that order. A path some row claims is not
 * reserved and not deleted, and the caller decides what to say about it. A run
 * that dies after reserving leaves the reservation, which refuses any upload
 * of those bytes until {@link sweepStagedObjects} finishes the delete.
 *
 * `queuedIsClaimed` is whether promotion's drain queue (`asset.blob_path`)
 * counts as a claim. True for the sweep, which must leave that queue to
 * promotion. False for the drain itself, which has already checked the durable
 * tier is serving the bytes every entry for that path names.
 */
export async function deleteStagedObjects(
  store: PromotionStore,
  discardStaged: (paths: string[]) => Promise<void>,
  paths: string[],
  queuedIsClaimed: boolean,
): Promise<Set<string>> {
  if (paths.length === 0) return new Set();

  let reserved: string[];
  try {
    reserved = await store.reserve(paths, queuedIsClaimed);
  } catch (error) {
    throw new Error(`Could not reserve bucket objects for deletion: ${reason(error)}`);
  }
  if (reserved.length === 0) return new Set();

  await discardStaged(reserved);
  await releaseStagedDeletions(store, reserved);

  return new Set(reserved);
}

async function releaseStagedDeletions(store: PromotionStore, paths: string[]): Promise<number> {
  try {
    return await store.release(paths);
  } catch (error) {
    throw new Error(`Could not release the deleted bucket objects: ${reason(error)}`);
  }
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * One sweep of the bucket.
 *
 * First the deletions a dead run reserved and never released. A reservation
 * is only ever made for a path nothing claims, and no claim can be written
 * while it stands, so finishing it needs no second check. Then everything
 * nothing claims, through {@link deleteStagedObjects}.
 */
export async function sweepStagedObjects(
  store: PromotionStore,
  ports: CleanupPorts,
  limit: number = CLEANUP_BATCH,
): Promise<CleanupResult> {
  const abandoned = await store.abandoned();
  if (abandoned.length > 0) {
    await ports.discardStaged(abandoned);
    await releaseStagedDeletions(store, abandoned);
    ports.say(`Finished deleting ${abandoned.length} bucket object(s) an earlier run reserved.`);
  }

  const unclaimed = await store.unclaimed(limit);
  const deleted = await deleteStagedObjects(
    store,
    (paths) => ports.discardStaged(paths),
    unclaimed.map((object) => object.path),
    true,
  );

  for (const object of unclaimed) {
    if (!deleted.has(object.path)) {
      ports.say(`keep ${object.path}: a row claimed it after the bucket was listed.`);
    }
  }

  return {
    deleted: abandoned.length + deleted.size,
    kept: unclaimed.length - deleted.size,
  };
}
