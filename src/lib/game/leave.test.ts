import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createLobbyState, matchOver, reduce } from "./machine.ts";
import type { MatchState } from "./types.ts";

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
