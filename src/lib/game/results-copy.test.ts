import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createLobbyState, matchOver, reduce } from "./machine.ts";
import { bestLine, duelOutcomeLine, headToHeadShare, nextGoal, placesWon, resultFanfare, soloRating } from "./results-copy.ts";
import { START_HEALTH } from "./rules.ts";
import { shareImageModel } from "./share-card.ts";
import type { MatchState, RoundRecord, RoundScore } from "./types.ts";

const n = (v: number) => v.toLocaleString();

const record = (index: number, scores: Record<string, number>): RoundRecord => ({
  index,
  locationId: `loc-${index}`,
  isRound4: false,
  truth: { latitude: 0, longitude: 0 },
  guesses: Object.fromEntries(
    Object.entries(scores).map(([id, roundScore]) => [
      id,
      { guess: { latitude: 0, longitude: 0 }, score: { roundScore, distanceKm: 1 } as RoundScore },
    ]),
  ),
});

describe("solo rating", () => {
  it("rates by the average per place and measures against the maximum", () => {
    const r = soloRating(14_409, 5);
    assert.equal(r.max, 25_000);
    assert.equal(r.stars, 2);
    assert.equal(r.text, "Great run");
    assert.ok(Math.abs(r.share - 14_409 / 25_000) < 1e-9);
  });
  it("names every star count", () => {
    assert.equal(soloRating(0, 5).text, "In the books");
    assert.equal(soloRating(7_500, 5).text, "Solid run");
    assert.equal(soloRating(12_500, 5).text, "Great run");
    assert.equal(soloRating(18_750, 5).text, "Outstanding");
  });
  it("survives a match with no places", () => {
    const r = soloRating(0, 0);
    assert.equal(r.share, 0);
    assert.equal(r.stars, 0);
  });
});

describe("best line", () => {
  it("says how far short of the best a finish fell", () => {
    assert.equal(bestLine(14_409, 16_200, "Escape"), `${n(1791)} short of your best (${n(16_200)})`);
  });
  it("welcomes the first match of a length", () => {
    assert.equal(bestLine(9_000, null, "Escape"), "First Escape on record. This is the score to beat.");
    assert.equal(bestLine(0, null, "Escape"), null);
  });
  it("leaves a broken record to the stamp", () => {
    assert.equal(bestLine(17_000, 16_200, "Escape"), null);
  });
  it("notes a tie with the best", () => {
    assert.equal(bestLine(16_200, 16_200, "Escape"), `Level with your best (${n(16_200)})`);
  });
});

describe("next goal", () => {
  it("names a level that is near as a strong goal", () => {
    // 274 XP is level 1 with 274 / 300: 26 to go, within this match's 194.
    assert.deepEqual(nextGoal({ career: { after: 274, gained: 194 }, total: 9000, solo: true }), {
      text: "26 XP to Level 2",
      strong: true,
    });
  });
  it("counts a gap of 60 XP or less as near even after a small award", () => {
    assert.equal(nextGoal({ career: { after: 250, gained: 10 }, total: 0, solo: false })?.strong, true);
  });
  it("falls back to a solo best within 15 %", () => {
    const g = nextGoal({ career: { after: 100, gained: 50 }, best: 16_200, total: 15_000, solo: true });
    assert.deepEqual(g, { text: `${n(1200)} short of your best`, strong: true });
  });
  it("ignores the best outside solo, or when it is far off", () => {
    assert.deepEqual(nextGoal({ career: { after: 100, gained: 50 }, best: 16_200, total: 15_000, solo: false }), {
      text: "200 XP to Level 2",
      strong: false,
    });
    assert.equal(nextGoal({ career: { after: 100, gained: 50 }, best: 16_200, total: 9_000, solo: true })?.strong, false);
  });
  it("says nothing without a career (pass and play)", () => {
    assert.equal(nextGoal({ total: 15_000, best: 16_200, solo: false }), null);
  });
});

describe("places won", () => {
  it("gives each place to the higher score, level places to nobody", () => {
    const h = [record(0, { a: 100, b: 50 }), record(1, { a: 0, b: 900 }), record(2, { a: 0, b: 0 }), record(3, { a: 10, b: 10 })];
    const w = placesWon(h, "a", "b");
    assert.deepEqual(w.pips, ["a", "b", "tie", "tie"]);
    assert.equal(w.a, 1);
    assert.equal(w.b, 1);
    assert.equal(w.ties, 2);
    assert.equal(w.perRound, false);
  });
  it("tells a long match per round of ten", () => {
    const h = Array.from({ length: 30 }, (_, i) => record(i, { a: i < 10 ? 500 : 100, b: i < 10 ? 100 : 500 }));
    const w = placesWon(h, "a", "b");
    assert.equal(w.perRound, true);
    assert.deepEqual(w.pips, ["a", "b", "b"]);
  });
  it("treats a missing guess as nothing", () => {
    assert.deepEqual(placesWon([record(0, { a: 10 })], "a", "b").pips, ["a"]);
  });
});

describe("head to head share", () => {
  it("is your part of the points between you", () => {
    assert.equal(headToHeadShare(3000, 1000), 0.75);
    assert.equal(headToHeadShare(0, 0), 0.5);
    assert.equal(headToHeadShare(0, 10), 0);
  });
});

describe("resultFanfare", () => {
  const base = { crowned: true, youWin: true, hotseat: false, beatBest: null, reducedMotion: false };
  it("cheers a duel you won", () => {
    assert.equal(resultFanfare(base), true);
  });
  it("throws no confetti over a duel or party you lost, even with a new best", () => {
    assert.equal(resultFanfare({ ...base, youWin: false }), false);
    assert.equal(resultFanfare({ ...base, youWin: false, beatBest: 40 }), false);
  });
  it("cheers either winner in pass and play", () => {
    assert.equal(resultFanfare({ ...base, youWin: false, hotseat: true }), true);
  });
  it("cheers a new best in solo and nothing else there", () => {
    const solo = { ...base, crowned: false, youWin: true };
    assert.equal(resultFanfare({ ...solo, beatBest: 12000 }), true);
    assert.equal(resultFanfare(solo), false);
  });
  it("stays still with reduced motion", () => {
    assert.equal(resultFanfare({ ...base, reducedMotion: true }), false);
  });
});

describe("duel outcome line, a health duel level on health", () => {
  const base = { roundHistory: [], winnerIds: ["a"], forfeitBy: undefined, duelRule: "health" as const, mode: "duel" as const };
  const p = (id: string, name: string, health: number, points: number, km: number) => ({
    id,
    name,
    health,
    totalScore: points,
    totalDistanceKm: km,
    totalResponseMs: 50_000,
  });
  const line = (a: ReturnType<typeof p>, b: ReturnType<typeof p>, winnerIds = ["a"]) =>
    duelOutcomeLine({ ...base, winnerIds, players: [a, b] } as unknown as MatchState);

  it("names the points when the points split them", () => {
    assert.equal(line(p("a", "Ann", 6_000, 9_000, 900), p("b", "Bob", 6_000, 8_000, 100)), `Level on health · Ann won by ${n(1_000)} points`);
    assert.equal(line(p("a", "Ann", 4_200, 9_001, 900), p("b", "Bob", 4_200, 9_000, 100)), "Level on health · Ann won by 1 point");
  });

  it("then the closer guesses, then the quicker ones", () => {
    assert.equal(line(p("a", "Ann", 6_000, 0, 120), p("b", "Bob", 6_000, 0, 480)), "Level on health and points · Ann’s guesses were closer");
    assert.equal(line(p("a", "Ann", 6_000, 0, 120), p("b", "Bob", 6_000, 0, 120)), "Level on health and points · Ann was quicker");
  });

  it("says nothing for a full draw, and still credits health when health decided it", () => {
    assert.equal(line(p("a", "Ann", 6_000, 0, 120), p("b", "Bob", 6_000, 0, 120), ["a", "b"]), null);
    assert.equal(
      line(p("a", "Ann", 4_200, 8_000, 900), p("b", "Bob", 3_100, 9_000, 100)),
      `Ann won on health: ${n(4_200)} left when the places ran out`,
    );
    assert.match(line(p("a", "Ann", 1_500, 8_000, 900), p("b", "Bob", 0, 9_000, 100)) ?? "", /^Ann won with 1,500 health left/);
  });

  it("agrees with the winner the match crowned, on the results and the share picture", () => {
    // Both players lock the same pin every place, so no place does damage;
    // the guest is a second quicker each time.
    let t = 1_000_000;
    let s = reduce(createLobbyState(), {
      type: "CREATE_DUEL",
      playerId: "host",
      name: "Hosty",
      roomCode: "ABCDEF",
      seed: 7,
      now: t,
      matchLength: "quick",
      duelRule: "health",
    });
    s = reduce(s, { type: "PLAYER_JOIN", playerId: "guest", name: "Guesty", now: (t += 10) });
    s = reduce(s, { type: "START_MATCH", now: (t += 10) });
    const pin = { latitude: 70, longitude: -150 };
    for (;;) {
      s = reduce(s, { type: "INTRO_DONE", now: (t += 100) });
      const start = s.roundStartedAtMs!;
      s = reduce(s, { type: "PLACE_PIN", playerId: "guest", guess: pin, now: start + 1_000 });
      s = reduce(s, { type: "LOCK", playerId: "guest", now: start + 1_000 });
      s = reduce(s, { type: "PLACE_PIN", playerId: "host", guess: pin, now: start + 2_000 });
      s = reduce(s, { type: "LOCK", playerId: "host", now: start + 2_000 });
      if (matchOver(s)) break;
      s = reduce(s, { type: "CONTINUE", now: (t = start + 10_000) });
    }
    s = reduce(s, { type: "CONTINUE", now: (t += 10_000) });
    assert.equal(s.phase, "final_reveal");
    const [host, guest] = ["host", "guest"].map((id) => s.players.find((p) => p.id === id)!);
    assert.equal(host.health, START_HEALTH);
    assert.equal(guest.health, START_HEALTH);
    assert.equal(host.totalScore, guest.totalScore);
    assert.deepEqual(s.winnerIds, ["guest"]);
    assert.equal(duelOutcomeLine(s), "Level on health and points · Guesty was quicker");
    assert.equal(shareImageModel(s, "host").duel?.line, duelOutcomeLine(s));
  });
});
