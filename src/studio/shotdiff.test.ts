import { expect, test } from "vitest";
import { diffBox, diffNote } from "./shotdiff.js";

// A w×h RGBA buffer of one grey, with `paint` rectangles of another colour.
const img = (w: number, h: number, paint: [number, number, number, number, number][] = []) => {
  const data = new Uint8ClampedArray(w * h * 4).fill(200);
  for (const [x0, y0, pw, ph, v] of paint)
    for (let y = y0; y < y0 + ph; y++)
      for (let x = x0; x < x0 + pw; x++) data.fill(v, (y * w + x) * 4, (y * w + x) * 4 + 3);
  return { width: w, height: h, data };
};

test("one changed rectangle comes back as its bounding box", () => {
  expect(diffBox(img(100, 80), img(100, 80, [[10, 20, 30, 5, 40]]))).toEqual({ x: 10, y: 20, w: 30, h: 5 });
});

test("two separate changes collapse into the one box that holds both", () => {
  expect(diffBox(img(100, 80), img(100, 80, [[10, 10, 5, 5, 40], [60, 50, 10, 10, 40]]))).toEqual({ x: 10, y: 10, w: 60, h: 50 });
});

test("identical screenshots, and differences within the anti-aliasing tolerance, are the same", () => {
  expect(diffBox(img(50, 50), img(50, 50))).toEqual({ none: "same" });
  expect(diffBox(img(50, 50), img(50, 50, [[0, 0, 50, 50, 215]]))).toEqual({ none: "same" });
});

test("screenshots of different sizes are not compared", () => {
  expect(diffBox(img(50, 50), img(50, 60))).toEqual({ none: "size" });
});

test("the sentence beside the Then and Now switch says what the outline means, or why there is none", () => {
  expect(diffNote({ x: 1, y: 2, w: 3, h: 4 })).toBe("The outline marks where Then and Now differ.");
  expect(diffNote({ none: "same" })).toBe("Then and Now look the same, so nothing is outlined.");
  expect(diffNote({ none: "size" })).toBe("Then and Now are different sizes, so nothing is outlined.");
  expect(diffNote({ none: "everywhere" })).toBe("The differences cover nearly the whole screenshot, so nothing is outlined.");
  expect(diffNote("error")).toBe("Then and Now could not be compared, so nothing is outlined.");
});

test("a change that covers nearly the whole screenshot is not outlined", () => {
  expect(diffBox(img(100, 100), img(100, 100, [[2, 2, 96, 96, 40]]))).toEqual({ none: "everywhere" });
  expect(diffBox(img(100, 100), img(100, 100, [[0, 0, 3, 3, 40], [97, 97, 3, 3, 40]]))).toEqual({ none: "everywhere" });
});
