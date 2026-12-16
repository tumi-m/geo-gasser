import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { distanceLabelSpot, type Rect } from "./label-spot.ts";

const bounds = { w: 390, h: 400 };
const size = { w: 70, h: 24 };
// The answer's tag sits to the right of its pin (classic.css .atlas-pin-kind-truth).
const answerTag = (x: number, y: number): Rect => ({ left: x + 12, right: x + 72, top: y - 9, bottom: y + 9 });
const dot = (x: number, y: number): Rect => ({ left: x - 8, right: x + 8, top: y - 8, bottom: y + 8 });

describe("distance label spot", () => {
  it("keeps the middle of the line when nothing is there", () => {
    const a = { x: 40, y: 200 };
    const b = { x: 340, y: 200 };
    const spot = distanceLabelSpot({ mid: { x: 190, y: 200 }, a, b, size, avoid: [dot(40, 200), dot(340, 200)], bounds });
    assert.deepEqual(spot, { dx: 0, dy: 0 });
  });

  it("steps above the line when the answer's tag covers the middle", () => {
    // Answer on the left, your pin 150 px to its right: the tag reaches the middle.
    const truth = { x: 120, y: 200 };
    const you = { x: 270, y: 200 };
    const avoid = [dot(truth.x, truth.y), answerTag(truth.x, truth.y), dot(you.x, you.y)];
    const spot = distanceLabelSpot({ mid: { x: 195, y: 200 }, a: you, b: truth, size, avoid, bounds });
    assert.ok(spot);
    assert.equal(spot.dx, 0);
    assert.ok(spot.dy < 0, "above the line");
    const box = { left: 195 - 35, right: 195 + 35, top: 200 + spot.dy - 12, bottom: 200 + spot.dy + 12 };
    for (const r of avoid) assert.ok(box.bottom <= r.top || box.top >= r.bottom || box.right <= r.left || box.left >= r.right);
  });

  it("steps across a slanted line, not along it", () => {
    const a = { x: 100, y: 300 };
    const b = { x: 300, y: 100 };
    const mid = { x: 200, y: 200 };
    const spot = distanceLabelSpot({ mid, a, b, size, avoid: [{ left: 180, right: 220, top: 190, bottom: 210 }], bounds });
    assert.ok(spot);
    // Perpendicular to a line running up at 45 degrees: up and to the left.
    assert.equal(spot.dx, spot.dy);
    assert.ok(spot.dy < 0);
  });

  it("goes below when above is off the map", () => {
    const a = { x: 40, y: 14 };
    const b = { x: 340, y: 14 };
    const spot = distanceLabelSpot({ mid: { x: 190, y: 14 }, a, b, size, avoid: [], bounds });
    assert.ok(spot);
    assert.ok(spot.dy > 0);
  });

  it("gives up when every spot is taken", () => {
    const wall: Rect = { left: 0, right: 390, top: 0, bottom: 400 };
    assert.equal(
      distanceLabelSpot({ mid: { x: 190, y: 200 }, a: { x: 100, y: 200 }, b: { x: 280, y: 200 }, size, avoid: [wall], bounds }),
      null,
    );
  });

  it("copes with both ends on the same point", () => {
    const p = { x: 190, y: 200 };
    const spot = distanceLabelSpot({ mid: p, a: p, b: p, size, avoid: [dot(190, 200)], bounds });
    assert.ok(spot);
    assert.ok(spot.dy < 0);
  });
});
