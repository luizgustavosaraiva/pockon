// The page of links: every one is the owner's, and only the boards Pockon runs on are shown as working.
import { expect, test } from "bun:test";
import { BOARDS } from "../boards";
import { LINKS, screenOf, shopOf } from "../links";

test("each link is one of the owner's, and none repeats", () => {
  for (const l of LINKS) expect(l.go).toMatch(/^https:\/\/s\.click\.aliexpress\.com\/e\/_c\w{7}$/);
  expect(new Set(LINKS.map((l) => l.go)).size).toBe(11);
});
test("only a board with firmware is said to work, and each has where to buy", () => {
  expect(LINKS.filter((l) => l.group === "works").map((l) => l.board)).toEqual(BOARDS.map((b) => b.id));
  expect(LINKS.filter((l) => l.group !== "works").every((l) => !l.board)).toBe(true);
  for (const b of BOARDS) expect(shopOf(b.id)).toStartWith("https://");
});
test("the screens are drawn at one scale", () => {
  const wide = (name: string) => Number(screenOf(LINKS.find((l) => l.name === name)!, "", () => "").match(/width:(\d+)px/)![1]);
  expect(wide("Touch-LCD-1.85B")).toBe(141); // 1.85 inches across, 3 px for 1 mm
  expect(wide("Touch-LCD-3.49")).toBe(257);
});
