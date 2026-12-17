import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handOffNote } from "./handoff.ts";
import { createLobbyState, reduce } from "./machine.ts";
import type { MatchState } from "./types.ts";

function hotseat(matchLength: "escape" | "quick", t: number): MatchState {
  return reduce(createLobbyState(), {
    type: "CREATE_LOCAL_DUEL",
    hotseat: true,
    seed: 7,
    now: t,
    matchLength,
    seats: [
      { id: "alice", name: "Alice" },
      { id: "bob", name: "Bob" },
    ],
  });
}

/** Alice plays, hands the phone to Bob, Bob plays: the place is revealed in Bob's hands. */
function playPlace(s: MatchState, t: number): MatchState {
  assert.equal(s.phase, "round_active");
  assert.equal(s.activeSeatId, "alice");
  s = reduce(s, { type: "PLACE_PIN", playerId: "alice", guess: { latitude: 10, longitude: 10 }, now: t + 500 });
  s = reduce(s, { type: "LOCK", playerId: "alice", now: t + 510 });
  assert.equal(s.phase, "waiting_for_opponent");
  assert.equal(s.activeSeatId, "bob");
  assert.match(handOffNote(s), /^Same location/);
  s = reduce(s, { type: "HANDOFF_DONE", now: t + 3_000 });
  assert.equal(s.roundStartedAtMs, t + 3_000, "Bob's clock starts when he takes the phone");
  s = reduce(s, { type: "PLACE_PIN", playerId: "bob", guess: { latitude: 20, longitude: 20 }, now: t + 3_500 });
  s = reduce(s, { type: "LOCK", playerId: "bob", now: t + 3_510 });
  assert.equal(s.phase, "round_reveal");
  return s;
}

/** After Bob's Continue: the phone goes back to Alice before her clock runs. */
function assertHandBack(s: MatchState, questionIndex: number) {
  assert.equal(s.questionIndex, questionIndex);
  assert.equal(s.phase, "waiting_for_opponent", "the next place asks for the phone back");
  assert.equal(s.activeSeatId, "alice");
  assert.equal(s.roundStartedAtMs, undefined, "Alice's clock waits for her");
  assert.ok(s.players.every((p) => !p.locked && !p.guess));
  assert.equal(handOffNote(s), `New place. You go first, with ${s.durationSec} seconds.`);
  // Whoever holds the phone cannot play Alice's turn, and no clock can run out.
  const pinned = reduce(s, { type: "PLACE_PIN", playerId: "alice", guess: { latitude: 1, longitude: 1 }, now: s.lastEventAt + 1 });
  assert.equal(pinned, s);
  assert.equal(reduce(s, { type: "TIMEOUT", now: s.lastEventAt + 600_000 }), s);
}

describe("pass and play", () => {
  it("opens the first place on player one's clock, with the phone already in her hands", () => {
    let t = 5_000_000;
    let s = hotseat("escape", t);
    assert.equal(s.phase, "round_intro");
    s = reduce(s, { type: "INTRO_DONE", now: (t += 2_200) });
    assert.equal(s.phase, "round_active");
    assert.equal(s.roundStartedAtMs, t);
    assert.equal(s.activeSeatId, "alice");
  });

  it("hands the phone back to player one at every new place, title card after", () => {
    let t = 5_000_000;
    let s = reduce(hotseat("escape", t), { type: "INTRO_DONE", now: (t += 2_200) });
    for (let q = 1; q < s.totalQuestions; q++) {
      s = playPlace(s, t);
      s = reduce(s, { type: "CONTINUE", now: (t += 10_000) });
      assertHandBack(s, q);
      s = reduce(s, { type: "HANDOFF_DONE", now: (t += 4_000) });
      // Escape plays place by place: Alice gets the place's title card.
      assert.equal(s.phase, "round_intro");
      assert.equal(s.roundStartedAtMs, undefined);
      s = reduce(s, { type: "INTRO_DONE", now: (t += 2_200) });
      assert.equal(s.roundStartedAtMs, t, "Alice's clock starts after her title card");
    }
    s = playPlace(s, t);
    s = reduce(s, { type: "CONTINUE", now: (t += 10_000) });
    assert.equal(s.phase, "final_reveal");
  });

  it("hands the phone back within a round too, and starts the clock as she takes it", () => {
    let t = 5_000_000;
    let s = hotseat("quick", t);
    if (s.phase === "round_intro") s = reduce(s, { type: "INTRO_DONE", now: (t += 2_200) });
    s = playPlace(s, t);
    s = reduce(s, { type: "CONTINUE", now: (t += 10_000) });
    assertHandBack(s, 1);
    s = reduce(s, { type: "HANDOFF_DONE", now: (t += 4_000) });
    assert.equal(s.phase, "round_active");
    assert.equal(s.roundStartedAtMs, t);
    s = playPlace(s, t);
  });

  it("hands the phone back for a rematch's first place", () => {
    let t = 5_000_000;
    let s = reduce(hotseat("escape", t), { type: "INTRO_DONE", now: (t += 2_200) });
    for (let guard = 0; guard < 20 && s.phase !== "final_reveal"; guard++) {
      if (s.phase === "waiting_for_opponent") s = reduce(s, { type: "HANDOFF_DONE", now: (t += 1_000) });
      if (s.phase === "round_intro") s = reduce(s, { type: "INTRO_DONE", now: (t += 1_000) });
      s = playPlace(s, t);
      s = reduce(s, { type: "CONTINUE", now: (t += 10_000) });
    }
    assert.equal(s.phase, "final_reveal");
    s = reduce(s, { type: "REMATCH", seed: 8, now: (t += 5_000) });
    assertHandBack(s, 0);
    s = reduce(s, { type: "HANDOFF_DONE", now: (t += 4_000) });
    assert.equal(s.phase, "round_intro");
    s = reduce(s, { type: "INTRO_DONE", now: (t += 2_200) });
    assert.equal(s.roundStartedAtMs, t);
    playPlace(s, t);
  });

  it("keeps a timed-out turn moving the same way", () => {
    let t = 5_000_000;
    let s = reduce(hotseat("escape", t), { type: "INTRO_DONE", now: (t += 2_200) });
    // Alice lets her clock run out; Bob plays; the next place still goes back to Alice.
    s = reduce(s, { type: "TIMEOUT", now: t + s.durationSec * 1000 + 1 });
    assert.equal(s.phase, "waiting_for_opponent");
    assert.equal(s.activeSeatId, "bob");
    t += s.durationSec * 1000 + 1;
    s = reduce(s, { type: "HANDOFF_DONE", now: (t += 1_000) });
    s = reduce(s, { type: "PLACE_PIN", playerId: "bob", guess: { latitude: 5, longitude: 5 }, now: (t += 500) });
    s = reduce(s, { type: "LOCK", playerId: "bob", now: (t += 10) });
    assert.equal(s.phase, "round_reveal");
    s = reduce(s, { type: "CONTINUE", now: (t += 10_000) });
    assertHandBack(s, 1);
  });
});
