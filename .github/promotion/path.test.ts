import { expect, test } from "bun:test";
import { ASSET_MIME_EXTENSIONS, type AssetIdentity, assetObjectPath, isAssetMime, rowIdentity } from "./path";

const UNIT: AssetIdentity = {
  keyedOn: "unit",
  game: "BYAR",
  unitName: "armsolar",
  variant: "buildpic",
};

const MAP: AssetIdentity = {
  keyedOn: "map",
  mapName: 'Comet, Catcher (Remake) 1.8 "beta"',
  variant: "minimap",
};

test("a unit path names the game and the variant, and the hash is the leaf", () => {
  expect(assetObjectPath(UNIT, "0a1b2c3d", "image/webp")).toBe(
    "units/BYAR/buildpic/0a1b2c3d.webp",
  );
});

test("a render's angle becomes a path segment rather than a colon in a filename", () => {
  expect(assetObjectPath({ ...UNIT, variant: "render:270" }, "0a1b2c3d", "image/webp")).toBe(
    "units/BYAR/render/270/0a1b2c3d.webp",
  );
});

/**
 * A map name is the full canonical name the engine reports, and mappers put
 * commas, brackets and quotes in them. None of that can go in an object key or
 * a git tree, and the row already carries the name.
 */
test("a map path carries no map name at all", () => {
  const path = assetObjectPath(MAP, "0a1b2c3d", "image/webp");

  expect(path).toBe("maps/minimap/0a1b2c3d.webp");
  expect(path).not.toContain("Comet");
});

test("an overlay layer splits the same way a render does", () => {
  expect(assetObjectPath({ ...MAP, variant: "overlay:height" }, "0a1b", "image/webp")).toBe(
    "maps/overlay/height/0a1b.webp",
  );
});

test("the extension follows the declared type, not the caller", () => {
  expect(assetObjectPath(UNIT, "abc", "image/png")).toBe("units/BYAR/buildpic/abc.png");
});

test("two units in one game sharing a picture share one object", () => {
  const other: AssetIdentity = { ...UNIT, unitName: "cormoon" };

  // Deliberate. The unit name is not in the path, so identical encoded bytes
  // are stored once and cost one advanced operation rather than two.
  expect(assetObjectPath(other, "abc", "image/webp")).toBe(
    assetObjectPath(UNIT, "abc", "image/webp"),
  );
});

test("a type outside the allowlist has no path", () => {
  expect(assetObjectPath(UNIT, "abc", "image/gif")).toBeNull();
  expect(assetObjectPath(UNIT, "abc", "application/zip")).toBeNull();
  expect(isAssetMime("image/gif")).toBe(false);
});

test("only the listed types are types, including the ones every object inherits", () => {
  expect(Object.keys(ASSET_MIME_EXTENSIONS)).toEqual(["image/webp", "image/png"]);
  expect(isAssetMime("toString")).toBe(false);
  expect(isAssetMime("constructor")).toBe(false);
});

/**
 * The path is written into a public git repository by promotion, so traversal
 * here is not a bucket key problem, it is a commit.
 */
test("nothing that could climb out of the tree can be spelled", () => {
  expect(assetObjectPath({ ...UNIT, game: ".." }, "abc", "image/webp")).toBe("units/_2e2e/buildpic/abc.webp");
  expect(assetObjectPath({ ...UNIT, game: "a/b" }, "abc", "image/webp")).toBe("units/_612f62/buildpic/abc.webp");
  expect(assetObjectPath({ ...UNIT, variant: "render:../../x" }, "abc", "image/webp")).toBeNull();
  expect(assetObjectPath(UNIT, "../secret", "image/webp")).toBeNull();
  expect(assetObjectPath(UNIT, ".hidden", "image/webp")).toBeNull();
  expect(assetObjectPath({ ...MAP, variant: "mini map" }, "abc", "image/webp")).toBeNull();
});

const FACTION: AssetIdentity = {
  keyedOn: "faction",
  game: "BYAR",
  factionKey: "armada",
  variant: "logo",
};

test("a faction logo path names the game and the variant, and the hash is the leaf", () => {
  expect(assetObjectPath(FACTION, "0a1b2c3d", "image/webp")).toBe(
    "factions/BYAR/logo/0a1b2c3d.webp",
  );
});

/**
 * A faction key is whatever the archive's side name normalises to, so it is not
 * promised to be a safe path segment. Like a unit name, it stays on the row and
 * out of the object key.
 */
test("a faction logo path carries no faction key", () => {
  const odd: AssetIdentity = { ...FACTION, factionKey: "../a b/c" };

  expect(assetObjectPath(odd, "abc", "image/webp")).toBe(assetObjectPath(FACTION, "abc", "image/webp"));
});

test("a faction logo cannot climb out of the tree through its game", () => {
  expect(assetObjectPath({ ...FACTION, game: ".." }, "abc", "image/webp")).toBe("factions/_2e2e/logo/abc.webp");
  expect(assetObjectPath({ ...FACTION, game: "a/b" }, "abc", "image/webp")).toBe("factions/_612f62/logo/abc.webp");
});

/**
 * A game's shortname is whatever its modinfo says, spaces included. The hub
 * stores those under `_` and the name's bytes in hex (`AssetPath::gameSegment`),
 * and promotion has to land the bytes at the same path.
 */
test("a game whose shortname has a space is stored in hex, as the hub stores it", () => {
  expect(assetObjectPath({ ...UNIT, game: "Parts Needed", variant: "render:top" }, "abc", "image/webp")).toBe(
    "units/_5061727473204e6565646564/render/top/abc.webp",
  );
  expect(assetObjectPath({ ...FACTION, game: "Parts Needed" }, "abc", "image/webp")).toBe(
    "factions/_5061727473204e6565646564/logo/abc.webp",
  );
  expect(assetObjectPath({ ...UNIT, game: "THIS (SRE)" }, "abc", "image/webp")).toBe(
    "units/_54484953202853524529/buildpic/abc.webp",
  );
});

test("a hex folder never collides with a safe name", () => {
  expect(assetObjectPath({ ...UNIT, game: "a b" }, "abc", "image/webp")).toBe("units/_612062/buildpic/abc.webp");
  // A safe name cannot start with an underscore, so it cannot spell that folder.
  expect(assetObjectPath({ ...UNIT, game: "_612062" }, "abc", "image/webp")).toBe(
    "units/_5f363132303632/buildpic/abc.webp",
  );
  expect(assetObjectPath({ ...UNIT, game: "" }, "abc", "image/webp")).toBeNull();
});

test("a name outside ASCII is hexed from its UTF-8 bytes, as PHP's bin2hex does", () => {
  expect(assetObjectPath({ ...UNIT, game: "é" }, "abc", "image/webp")).toBe("units/_c3a9/buildpic/abc.webp");
});

test("a row reads back as the identity its columns name", () => {
  expect(
    rowIdentity({ game: "bar", unit_name: null, map_name: null, faction_key: "armada", variant: "logo" }),
  ).toEqual({ keyedOn: "faction", game: "bar", factionKey: "armada", variant: "logo" });
  expect(
    rowIdentity({ game: "bar", unit_name: "armsolar", map_name: null, faction_key: null, variant: "buildpic" }),
  ).toEqual({ keyedOn: "unit", game: "bar", unitName: "armsolar", variant: "buildpic" });
  expect(
    rowIdentity({
      game: null,
      unit_name: null,
      map_name: "Comet Catcher Remake 1.8",
      faction_key: null,
      variant: "minimap",
    }),
  ).toEqual({ keyedOn: "map", mapName: "Comet Catcher Remake 1.8", variant: "minimap" });
});
