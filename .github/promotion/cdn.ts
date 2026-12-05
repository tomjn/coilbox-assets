/**
 * Where this repository's Pages site serves the durable tier, which is where
 * the job checks that a push has been published.
 *
 * A constant, because it is a fact about this repository. If the site moves,
 * say to a custom domain, this changes in the same commit as the move.
 */
export const ASSET_CDN_BASE = "https://tomjn.github.io/coilbox-assets/";

/**
 * The absolute URL for a tier relative path.
 *
 * Joined by hand rather than with `new URL(path, base)`, which resolves a path
 * that starts with a slash against the origin and drops `/coilbox-assets`,
 * where every file actually lives.
 */
export function staticTierUrl(path: string): string {
  return ASSET_CDN_BASE + path.replace(/^\/+/, "");
}
