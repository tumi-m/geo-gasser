import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createLobbyState, matchOver, reduce, toPublicSnapshot } from "./machine.ts";
import type { MatchState } from "./types.ts";
import { duelMarginLine } from "./results-copy.ts";
import { forfeitNote } from "./verdict.ts";
import { mergeHostSnapshot } from "../multiplayer/sync.ts";

const far = { latitude: 70, longitude: -150 };

function duel(duelRule: "points" | "health", t: number): MatchState {
  let s = reduce(createLobbyState(), {
    type: "CREATE_DUEL",
    playerId: "host",
    name: "Hosty",
    roomCode: "ABCDEF",
    seed: 7,
    now: t,
    matchLength: "escape",
    duelRule,
  });
  s = reduce(s, { type: "PLAYER_JOIN", playerId: "guest", name: "Guesty", now: t + 10 });
  return reduce(s, { type: "START_MATCH", now: t + 20 });
}

/** One place: the guest pins the answer, the host pins the far north. */
function play(s: MatchState, t: number): MatchState {
  s = reduce(s, { type: "INTRO_DONE", now: t });
  s = reduce(s, { type: "PLACE_PIN", playerId: "guest", guess: s.truth!, now: t + 1_000 });
  s = reduce(s, { type: "LOCK", playerId: "guest", now: t + 1_000 });
  s = reduce(s, { type: "PLACE_PIN", playerId: "host", guess: far, now: t + 2_000 });
  return reduce(s, { type: "LOCK", playerId: "host", now: t + 2_000 });
}

/** Plays until the reveal that decides the match, with the guest ahead all along. */
function decided(duelRule: "points" | "health"): { s: MatchState; t: number } {
  let t = 1_000_000;
  let s = play(duel(duelRule, t), (t += 100));
  while (!matchOver(s)) {
    s = reduce(s, { type: "CONTINUE", now: (t += 10_000) });
    s = play(s, (t += 100));
  }
  assert.equal(s.phase, "round_reveal");
  return { s, t };
}

describe("a rival leaving a duel", () => {
  for (const rule of ["points", "health"] as const) {
    it(`on the reveal that decided a ${rule} duel keeps the result it decided`, () => {
      const { s, t } = decided(rule);
      // What the results say when someone presses See results.
      const fair = reduce(s, { type: "CONTINUE", now: t + 1_000 });
      assert.deepEqual(fair.winnerIds, ["guest"]);
      // The winner closes the tab instead, and the host's page files the leave.
      const left = reduce(s, { type: "PLAYER_LEAVE", playerId: "guest", now: t + 9_000 });
      assert.deepEqual(left.winnerIds, ["guest"], "the loser was handed the match");
      assert.equal(left.phase, "final_reveal");
      assert.equal(left.players.find((p) => p.id === "guest")!.connected, false);
      // The loser leaving instead changes nothing either.
      const loserLeft = reduce(s, { type: "PLAYER_LEAVE", playerId: "host", now: t + 9_000 });
      assert.deepEqual(loserLeft.winnerIds, ["guest"]);
    });
  }

  it("before the match is decided is still a forfeit to whoever stayed", () => {
    let t = 1_000_000;
    let s = play(duel("points", t), (t += 100));
    assert.equal(matchOver(s), false);
    // The guest leads after place one, but walks out with places to play.
    const early = reduce(s, { type: "PLAYER_LEAVE", playerId: "guest", now: t + 9_000 });
    assert.equal(early.phase, "match_complete");
    assert.deepEqual(early.winnerIds, ["host"]);
    // On the last place, before its reveal, the match is not decided yet.
    while (s.questionIndex + 1 < s.totalQuestions) {
      s = reduce(s, { type: "CONTINUE", now: (t += 10_000) });
      if (s.questionIndex + 1 < s.totalQuestions) s = play(s, (t += 100));
    }
    s = reduce(s, { type: "INTRO_DONE", now: (t += 100) });
    assert.equal(s.phase, "round_active");
    const late = reduce(s, { type: "PLAYER_LEAVE", playerId: "guest", now: t + 9_000 });
    assert.equal(late.phase, "match_complete");
    assert.deepEqual(late.winnerIds, ["host"]);
  });
});

describe("a duel won by forfeit", () => {
  it("says who left, on the host's results and the guest's", () => {
    let t = 1_000_000;
    // The guest leads after place one, then quits.
    const s = play(duel("points", t), (t += 100));
    const host = s.players.find((p) => p.id === "host")!;
    const guest = s.players.find((p) => p.id === "guest")!;
    assert.ok(guest.totalScore > host.totalScore, "the leaver is ahead on points");
    const left = reduce(s, { type: "PLAYER_LEAVE", playerId: "guest", now: t + 9_000 });
    assert.deepEqual(left.winnerIds, ["host"]);
    assert.equal(left.forfeitBy, "guest");
    assert.equal(forfeitNote(left), "Guesty left the match · Hosty wins by forfeit");
    // A guest whose host left files the same leave on its own page.
    const guestPage = mergeHostSnapshot(createLobbyState(), toPublicSnapshot(s), "guest");
    const hostLeft = reduce(guestPage, { type: "PLAYER_LEAVE", playerId: "host", now: t + 9_000 });
    assert.equal(forfeitNote(hostLeft), "Hosty left the match · Guesty wins by forfeit");
    // Snapshots carry it, for the match server's rooms and a guest's reload.
    assert.equal(toPublicSnapshot(left).forfeitBy, "guest");
  });

  it("puts the forfeit under the points duel's face-off, not a points margin", () => {
    let t = 1_000_000;
    const s = play(duel("points", t), (t += 100));
    const left = reduce(s, { type: "PLAYER_LEAVE", playerId: "guest", now: t + 9_000 });
    const host = left.players.find((p) => p.id === "host")!;
    const guest = left.players.find((p) => p.id === "guest")!;
    const delta = Math.abs(host.totalScore - guest.totalScore);
    assert.ok(delta > 0, "the points alone would name a margin");
    assert.equal(
      duelMarginLine({ forfeit: forfeitNote(left), winnerName: "Hosty", delta, shared: false }),
      "Guesty left the match · Hosty wins by forfeit",
    );
    // With nobody gone it is the margin, and nothing for a shared win.
    assert.equal(duelMarginLine({ forfeit: null, winnerName: "Hosty", delta: 1, shared: false }), "Hosty won by 1 point");
    assert.equal(
      duelMarginLine({ forfeit: null, winnerName: "Hosty", delta: 1406, shared: false }),
      "Hosty won by 1,406 points",
    );
    assert.equal(duelMarginLine({ forfeit: null, winnerName: "Hosty", delta: 0, shared: true }), null);
  });

  it("is not a forfeit once a reveal decided the match, and a rematch forgets it", () => {
    const { s, t } = decided("points");
    const left = reduce(s, { type: "PLAYER_LEAVE", playerId: "guest", now: t + 9_000 });
    assert.equal(left.forfeitBy, undefined);
    assert.equal(forfeitNote(left), null);
    // Leaving the results changes nothing either.
    const done = reduce(s, { type: "CONTINUE", now: t + 1_000 });
    assert.equal(forfeitNote(reduce(done, { type: "PLAYER_LEAVE", playerId: "guest", now: t + 2_000 })), null);
    let early = play(duel("points", 1_000_000), 1_000_100);
    early = reduce(early, { type: "PLAYER_LEAVE", playerId: "guest", now: 1_010_000 });
    early = reduce(early, { type: "PLAYER_JOIN", playerId: "guest", name: "Guesty", now: 1_020_000 });
    const again = reduce(early, { type: "REMATCH", seed: 8, now: 1_030_000 });
    assert.equal(again.forfeitBy, undefined);
  });

  it("names nobody in a party, which ranks a table instead", () => {
    let t = 1_000_000;
    let s = reduce(createLobbyState(), {
      type: "CREATE_DUEL",
      playerId: "host",
      name: "Hosty",
      roomCode: "PARTY1",
      seed: 7,
      now: t,
      matchLength: "escape",
      party: true,
    });
    s = reduce(s, { type: "PLAYER_JOIN", playerId: "guest", name: "Guesty", now: (t += 10) });
    s = reduce(s, { type: "PLAYER_JOIN", playerId: "third", name: "Thirdy", now: (t += 10) });
    s = reduce(s, { type: "START_MATCH", now: (t += 10) });
    s = reduce(s, { type: "PLAYER_LEAVE", playerId: "guest", now: (t += 10) });
    s = reduce(s, { type: "PLAYER_LEAVE", playerId: "third", now: (t += 10) });
    assert.equal(s.phase, "match_complete");
    assert.equal(forfeitNote(s), null);
  });
});
