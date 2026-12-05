import { expect, test } from "bun:test";
import { isTierPath } from "./check";

test("the four published folders are writable", () => {
  expect(isTierPath("units/BYAR/buildpic/aa.webp")).toBe(true);
  expect(isTierPath("maps/minimap/aa.webp")).toBe(true);
  expect(isTierPath("factions/BYAR/logo/aa.webp")).toBe(true);
  expect(isTierPath("games/Some Game/logo.png")).toBe(true);
});

test("nothing outside them, and nothing that climbs out of them, is", () => {
  for (const path of [
    ".github/promotion/promote.ts",
    "games/../.github/promotion/promote.ts",
    "games/./logo.webp",
    "games//logo.webp",
    "/units/a/b.webp",
    "units/a.webp",
    "index.html",
    "README.md",
    "games/a\\..\\b/logo.webp",
    "",
  ]) {
    expect(isTierPath(path)).toBe(false);
  }
});
