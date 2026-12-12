/**
 * Where an asset's bytes sit inside a tier, and which MIME types the hub will
 * take at all (issue #104).
 *
 * The path is derived here and never taken from a caller. `public.asset.path`
 * is tier relative and both tiers serve it verbatim, so a client that chose its
 * own path would choose where the durable tier's git repository puts a file,
 * and `../` in a variant would put it somewhere else again.
 *
 * ## What is in a path, and what is deliberately not
 *
 * The leaf is `hash`, over the encoded bytes, so the path is content addressed:
 * the same bytes always name the same key, which is what lets the durable tier
 * hold one object per picture and what #112 packs an atlas out of.
 *
 * This is also the exact path an upload writes to on the staging bucket, so
 * promotion (#111) copies the object into the durable tier at that same path
 * rather than working one out for it. Promotion still recomputes it from the
 * row, so a staging path that ever disagreed could not choose where a file
 * lands in this repository.
 *
 * `unit_name`, `map_name` and `faction_key` are not in the path, for two
 * different reasons. A faction key is a normalised side name that nothing
 * promises is a safe segment, and two sides of a game can legitimately share a
 * logo, so it follows the unit name rather than the map name.
 * A map name is the full canonical name the engine reports, which is free text
 * with spaces, brackets, quotes and full stops in it, and none of that belongs
 * in an object key or in a git tree. A unit name is safe enough, but including
 * it would store one object per unit where two units in a game legitimately
 * share a picture, which is needless storage and a needless git object for
 * bytes already held.
 *
 * The consequence is worth naming: two rows can point at one object. Deleting
 * the object for one row therefore has to consider the other, which is #113's
 * problem and not this file's. On the staging tier they no longer do, since
 * each upload gets its own suffix, so they converge only once promotion has
 * written both to the same durable path. #132 wants to spot the second upload
 * before it spends an operation, and the column that answers that is now `hash`
 * rather than `path`.
 *
 * That is only safe now the hub computes the hash (#154). Two rows sharing a
 * path used to mean either the same bytes or a client that had declared
 * somebody else's hash, and a #132 style check would have reused a stranger's
 * object on the strength of the second. With the hash taken from the bytes, a
 * shared path means shared bytes and nothing else, which is the honest case
 * #132 is about and the only one left.
 */

/**
 * What an asset answers for: a unit's picture, a map's, or a faction's logo.
 * `variant` says which picture of it.
 */
export type AssetIdentity =
  | { keyedOn: "unit"; game: string; unitName: string; variant: string }
  | { keyedOn: "map"; mapName: string; variant: string }
  | { keyedOn: "faction"; game: string; factionKey: string; variant: string };

/** Which key a row answers for, read back from its columns. `map_name` is set
 * on a map row, `faction_key` on a faction row and `unit_name` on a unit row,
 * and the hub's schema makes sure only one of them is. */
export function rowIdentity(row: {
  game: string | null;
  unit_name: string | null;
  map_name: string | null;
  faction_key: string | null;
  variant: string;
}): AssetIdentity {
  if (row.map_name !== null) {
    return { keyedOn: "map", mapName: row.map_name, variant: row.variant };
  }

  if (typeof row.faction_key === "string") {
    return {
      keyedOn: "faction",
      game: row.game ?? "",
      factionKey: row.faction_key,
      variant: row.variant,
    };
  }

  return {
    keyedOn: "unit",
    game: row.game ?? "",
    unitName: row.unit_name ?? "",
    variant: row.variant,
  };
}

/**
 * The MIME types an upload may declare, and the extension each is stored under.
 *
 * An allowlist rather than a denylist, and short. Everything the pipeline
 * produces is one of these two, so anything else is either a client bug or
 * somebody trying the hub as a file host, and both are refused before any byte
 * is written.
 *
 * PNG was here for `overlay:height`, which was 16 bit grayscale because WebP's
 * lossless mode is 8 bit. That layer is an 8 bit WebP now
 * (tomjn/coilbox#1730), so no class uses PNG today. It stays on the list
 * because the list is which types the hub can name a file after rather than
 * which ones anything currently sends, and taking it off would mean the hub
 * could never store one. Which variant may use which of the two is #105's to
 * enforce, in `./caps`, and every class there names WebP.
 */
export const ASSET_MIME_EXTENSIONS = {
  "image/webp": "webp",
  "image/png": "png",
} as const;

export type AssetMime = keyof typeof ASSET_MIME_EXTENSIONS;

export function isAssetMime(value: string): value is AssetMime {
  return Object.hasOwn(ASSET_MIME_EXTENSIONS, value);
}

/**
 * What may be one segment of a path. Deliberately narrow: alphanumerics, dots,
 * dashes and underscores, and never a leading dot, so `.`, `..` and a hidden
 * file are all unsayable and traversal cannot be spelled at all.
 */
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * A variant as path segments. `render:270` becomes `render/270` and
 * `overlay:metal` becomes `overlay/metal`, so the colon that reads well in the
 * database never reaches an object key or a filename.
 */
function variantSegments(variant: string): string[] | null {
  const parts = variant.split(":");
  return parts.every((part) => SAFE_SEGMENT.test(part)) ? parts : null;
}

/**
 * The tier relative path for one asset, or null when some part of the identity
 * cannot be a path segment.
 *
 * Null rather than a throw or a sanitised fallback. Sanitising would map two
 * different identities onto one path and quietly overwrite one picture with
 * another, and a throw would make every caller wrap this. The callers turn null
 * into a 400, which is the honest answer: the hub cannot store something it
 * cannot name.
 */
export function assetObjectPath(
  identity: AssetIdentity,
  hash: string,
  mime: string,
): string | null {
  if (!isAssetMime(mime)) return null;
  if (!SAFE_SEGMENT.test(hash)) return null;

  const variant = variantSegments(identity.variant);
  if (!variant) return null;

  const leaf = `${hash}.${ASSET_MIME_EXTENSIONS[mime]}`;

  if (identity.keyedOn === "map") {
    return ["maps", ...variant, leaf].join("/");
  }

  const game = gameSegment(identity.game);
  if (game === null) return null;

  if (identity.keyedOn === "faction") {
    return ["factions", game, ...variant, leaf].join("/");
  }

  return ["units", game, ...variant, leaf].join("/");
}

/**
 * A game's shortname is whatever its modinfo says, spaces included, so one
 * that cannot be a segment as it stands is stored as `_` and its UTF-8 bytes in
 * hex. A safe name never starts with `_`, so no two games share a folder. This
 * has to match the hub's `AssetPath::gameSegment`, which picked the staging
 * path the bytes were uploaded to.
 */
function gameSegment(game: string): string | null {
  if (game === "") return null;
  if (SAFE_SEGMENT.test(game)) return game;
  return `_${Buffer.from(game, "utf8").toString("hex")}`;
}
