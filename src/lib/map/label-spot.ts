/**
 * Where the reveal's distance label can sit. It belongs at the middle of the
 * line from your pin to the answer, but there it can land on the "Answer"
 * tag (pins 100-200 px apart read "ANSWER o km"). Try the middle, then
 * steps away from the line, above first; if every spot covers a pin or a
 * tag, or leaves the map, the label is better left out: the reveal card
 * says the distance too.
 */

export interface Pt {
  x: number;
  y: number;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface LabelSpot {
  /** Offset from the line's midpoint, in screen pixels. */
  dx: number;
  dy: number;
}

const overlaps = (a: Rect, b: Rect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

export function distanceLabelSpot(opts: {
  /** The line's midpoint, and its two ends (your pin, the answer). */
  mid: Pt;
  a: Pt;
  b: Pt;
  /** The label's size. */
  size: { w: number; h: number };
  /** Pins and their tags to keep clear of. */
  avoid: readonly Rect[];
  /** The map's size: the label stays wholly inside it. */
  bounds: { w: number; h: number };
  /** Clear space kept around the label. */
  gap?: number;
}): LabelSpot | null {
  const { mid, a, b, size, avoid, bounds } = opts;
  const gap = opts.gap ?? 4;
  // A unit step across the line, pointing up the screen (a label above a
  // line reads as its caption).
  let nx = a.y - b.y;
  let ny = b.x - a.x;
  const len = Math.hypot(nx, ny);
  if (len < 1) {
    nx = 0;
    ny = -1;
  } else {
    nx /= len;
    ny /= len;
  }
  if (ny > 0 || (ny === 0 && nx > 0)) {
    nx = -nx;
    ny = -ny;
  }
  const step = size.h + gap * 2;
  for (const k of [0, step, -step, step * 2, -step * 2]) {
    const cx = mid.x + nx * k;
    const cy = mid.y + ny * k;
    const box: Rect = {
      left: cx - size.w / 2 - gap,
      right: cx + size.w / 2 + gap,
      top: cy - size.h / 2 - gap,
      bottom: cy + size.h / 2 + gap,
    };
    if (box.left < 0 || box.top < 0 || box.right > bounds.w || box.bottom > bounds.h) continue;
    if (avoid.some((r) => overlaps(box, r))) continue;
    // `|| 0` turns -0 into 0.
    return { dx: Math.round(nx * k) || 0, dy: Math.round(ny * k) || 0 };
  }
  return null;
}
