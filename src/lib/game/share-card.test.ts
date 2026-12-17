import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sanitizeAtlas } from "./atlas.ts";
import { scoreMark, shareCard, shareImageAlt, shareImageModel } from "./share-card.ts";
import type { PlayerState, RoundRecord, RoundScore } from "./types.ts";

const player = (id: string, name: string, total: number): PlayerState => ({
  id,
  name,
  avatarId: "blob-lime",
  kind: "human",
  connected: true,
  totalScore: total,
  totalDistanceKm: 0,
  totalResponseMs: 0,
  locked: true,
});
const record = (index: number, scores: Record<string, [number, number]>): RoundRecord => ({
  index,
  locationId: `loc-${index}`,
  isRound4: false,
  truth: { latitude: 0, longitude: 0 },
  guesses: Object.fromEntries(
    Object.entries(scores).map(([id, [roundScore, distanceKm]]) => [
      id,
      { guess: { latitude: 0, longitude: 0 }, score: { roundScore, distanceKm } as RoundScore },
    ]),
  ),
});

describe("share card", () => {
  it("grades each question by its share of the maximum", () => {
    assert.equal(scoreMark(4750), "🟩");
    assert.equal(scoreMark(2250), "🟨");
    assert.equal(scoreMark(300), "🟧");
    assert.equal(scoreMark(0), "⬛");
    assert.equal(scoreMark(undefined), "⬛");
  });

  it("wraps marks ten to a line and ends with the link", () => {
    const history = Array.from({ length: 12 }, (_, i) => record(i, { a: [4000, 3.2 + i] }));
    const text = shareCard(
      {
        mode: "solo",
        atlas: sanitizeAtlas({ preset: "sa-nl" }),
        players: [player("a", "Tumi", 48000)],
        roundHistory: history,
      },
      "a",
      "https://example.test/",
    );
    const lines = text.split("\n");
    assert.equal(lines[0], "Atlas Duel · South Africa × Netherlands");
    assert.equal([...lines[1]].length, 10);
    assert.equal([...lines[2]].length, 2);
    assert.equal(lines[3], "48,000 pts · closest 3.2 km");
    assert.equal(lines[4], "https://example.test/");
  });

  it("names both players in a duel and never leaks places", () => {
    const text = shareCard(
      {
        mode: "duel",
        atlas: sanitizeAtlas({ preset: "za" }),
        players: [player("a", "Tumi", 7500), player("b", "Grok", 5250)],
        roundHistory: [
          record(0, { a: [4500, 1], b: [3000, 40] }),
          record(1, { a: [3000, 80], b: [2250, 90] }),
        ],
      },
      "a",
    );
    assert.match(text, /Tumi 7,500 · Grok 5,250/);
    assert.doesNotMatch(text, /loc-/);
  });

  it("gives a party player their place on the table, not one rival", () => {
    const text = shareCard(
      {
        mode: "duel",
        party: true,
        atlas: sanitizeAtlas({ preset: "za" }),
        players: [player("a", "Tumi", 7500), player("b", "Sam", 9000), player("c", "Lerato", 5000), player("d", "Jo", 100)],
        roundHistory: [record(0, { a: [4500, 1], b: [4800, 2], c: [3000, 40], d: [100, 900] })],
      },
      "a",
    );
    assert.match(text, /2nd of 4 · 7,500 pts/);
    assert.doesNotMatch(text, /Sam|Lerato/);
  });
});

describe("share picture", () => {
  it("shows a solo score out of its maximum, with stars and a square per place", () => {
    const m = shareImageModel(
      {
        mode: "solo",
        atlas: sanitizeAtlas({ preset: "sa-nl" }),
        matchLength: "escape",
        players: [player("a", "Tumi", 14_409)],
        winnerIds: ["a"],
        roundHistory: [
          record(0, { a: [5000, 0.01] }),
          record(1, { a: [3812, 90] }),
          record(2, { a: [1290, 900] }),
          record(3, { a: [4307, 20] }),
          record(4, { a: [0, 9000] }),
        ],
      },
      "a",
    );
    assert.equal(m.kind, "solo");
    assert.equal(m.max, 25_000);
    assert.equal(m.stars, 2);
    assert.equal(m.subtitle, "South Africa × Netherlands · Escape");
    assert.deepEqual(m.tiers, ["great", "great", "fair", "great", "miss"]);
    assert.equal(m.closestKm, 0.01);
    assert.equal(
      shareImageAlt(m),
      "Atlas Duel result card. South Africa × Netherlands · Escape. 14,409 of 25,000 points, 2 of 3 stars. 5 places: 3 great, 1 fair, 1 missed.",
    );
  });

  it("names the winner of a duel, or nobody on a draw", () => {
    const duel = (a: number, b: number, winnerIds: string[]) =>
      shareImageModel(
        {
          mode: "duel",
          atlas: sanitizeAtlas({ preset: "za" }),
          players: [player("a", "Tumi", a), player("b", "Grok", b)],
          winnerIds,
          roundHistory: [record(0, { a: [a, 1], b: [b, 2] })],
        },
        "a",
      );
    assert.equal(duel(4000, 3000, ["a"]).duel?.winner, "you");
    assert.equal(duel(1000, 3000, ["b"]).duel?.winner, "rival");
    assert.equal(duel(3000, 3000, ["a", "b"]).duel?.winner, null);
  });

  it("gives a party its place on the table", () => {
    const m = shareImageModel(
      {
        mode: "duel",
        party: true,
        atlas: sanitizeAtlas({ preset: "za" }),
        players: [player("a", "Tumi", 3000), player("b", "Grok", 4000), player("c", "Pip", 1000)],
        winnerIds: ["b"],
        roundHistory: [record(0, { a: [3000, 1], b: [4000, 2], c: [1000, 3] })],
      },
      "a",
    );
    assert.deepEqual(m.party, { place: 2, of: 3 });
  });

  it("carries no place ids or names", () => {
    const m = shareImageModel(
      {
        mode: "solo",
        atlas: sanitizeAtlas({ preset: "za" }),
        players: [player("a", "Tumi", 100)],
        winnerIds: ["a"],
        roundHistory: [record(0, { a: [100, 3000] })],
      },
      "a",
    );
    assert.doesNotMatch(JSON.stringify(m), /loc-/);
  });
});
