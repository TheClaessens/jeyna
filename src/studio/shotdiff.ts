// Where two screenshots differ (D44): the fixed finding's Then and Now, read from canvases in the browser, compared
// here as plain RGBA buffers so node can test it. A pixel differs when any colour channel moves by more than TOLERANCE,
// which lets anti-aliasing and compression noise through. No box when the sizes differ, nothing differs, or the box
// would cover nearly the whole screenshot (an outline round the frame says nothing).
// ponytail: one bounding box, so separate changes collapse into the one box that holds them all. The upgrade is
// connected regions: label the differing pixels, then one box per cluster.
export type Pixels = { width: number; height: number; data: ArrayLike<number> };
export type DiffBox = { x: number; y: number; w: number; h: number } | { none: "size" | "same" | "everywhere" };

const TOLERANCE = 24; // of 255, per channel
const NEARLY_ALL = 0.9; // of the screenshot's area

export function diffBox(a: Pixels, b: Pixels): DiffBox {
  if (a.width !== b.width || a.height !== b.height) return { none: "size" };
  const { width: w, height: h } = a;
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (Math.abs(a.data[i] - b.data[i]) <= TOLERANCE && Math.abs(a.data[i + 1] - b.data[i + 1]) <= TOLERANCE && Math.abs(a.data[i + 2] - b.data[i + 2]) <= TOLERANCE) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  if (x1 < 0) return { none: "same" };
  const box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  return box.w * box.h >= NEARLY_ALL * w * h ? { none: "everywhere" } : box;
}

// The sentence beside the Then and Now switch: what the outline means, so it does not rest on colour or sight, or
// why there is none. "error": the browser could not read the screenshots.
const WHY = { same: "Then and Now look the same", size: "Then and Now are different sizes", everywhere: "The differences cover nearly the whole screenshot" };
export const diffNote = (d: DiffBox | "error") =>
  d === "error" ? "Then and Now could not be compared, so nothing is outlined." : "none" in d ? `${WHY[d.none]}, so nothing is outlined.` : "The outline marks where Then and Now differ.";
