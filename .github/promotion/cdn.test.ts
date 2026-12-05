import { expect, test } from "bun:test";
import { ASSET_CDN_BASE, staticTierUrl } from "./cdn";

test("the base ends in exactly one slash", () => {
  expect(ASSET_CDN_BASE.endsWith("/")).toBe(true);
  expect(ASSET_CDN_BASE.endsWith("//")).toBe(false);
});

test("joining keeps the subpath every file lives under, whichever side has the slash", () => {
  expect(staticTierUrl("maps/abc.webp")).toBe("https://tomjn.github.io/coilbox-assets/maps/abc.webp");
  expect(staticTierUrl("/maps/abc.webp")).toBe("https://tomjn.github.io/coilbox-assets/maps/abc.webp");
});

test("nested tier relative paths survive intact", () => {
  expect(staticTierUrl("units/bar/render/270/0a1b2c3d.webp")).toBe(
    "https://tomjn.github.io/coilbox-assets/units/bar/render/270/0a1b2c3d.webp",
  );
});
