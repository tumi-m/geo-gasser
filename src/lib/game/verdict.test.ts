import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MatchState, PlayerState, RoundScore } from "./types.ts";
import { createLobbyState, reduce } from "./machine.ts";
import { ranOutOfTime, revealHeadline, roundVerdict, verdictFirstId } from "./verdict.ts";

const score = (roundScore: number) => ({ roundScore }) as RoundScore;
const player = (id: string, name: string, total: number, round?: number): PlayerState => ({
  id,
  name,
  avatarId: "canal",
  kind: "human",
  connected: true,
  totalScore: total,
  totalDistanceKm: 0,
  totalResponseMs: 0,
  locked: true,
  roundScore: round === undefined ? undefined : score(round),
});

describe("round verdict", () => {
  it("names the round winner and the match leader", () => {
    const v = roundVerdict(
      [player("a", "Tumi", 15000, 9000), player("b", "Grok", 18000, 6000)],
      "a",
    );
    assert.equal(v.winnerId, "a");
    assert.equal(v.tie, false);
    assert.equal(v.leaderId, "b");
    assert.equal(v.lead, 3000);
  });

  it("puts the viewer's own row first, with totals before and after", () => {
    const v = roundVerdict(
      [player("b", "Grok", 18000, 6000), player("a", "Tumi", 15000, 9000)],
      "a",
    );
    assert.deepEqual(
      v.rows.map((r) => [r.name, r.before, r.total]),
      [
        ["Tumi", 6000, 15000],
        ["Grok", 12000, 18000],
      ],
    );
    assert.equal(v.rows[0].share, 1);
    assert.ok(Math.abs(v.rows[1].share - 6000 / 9000) < 1e-9);
  });

  it("calls a dead heat and a level match", () => {
    const v = roundVerdict([player("a", "A", 10000, 5000), player("b", "B", 10000, 5000)]);
    assert.equal(v.winnerId, null);
    assert.equal(v.tie, true);
    assert.equal(v.leaderId, null);
  });

  it("handles a round nobody scored and a solo round", () => {
    const zero = roundVerdict([player("a", "A", 0, 0), player("b", "B", 0)]);
    assert.equal(zero.tie, true);
    assert.ok(zero.rows.every((r) => r.share === 0));
    const solo = roundVerdict([player("a", "A", 7000, 7000)], "a");
    assert.equal(solo.winnerId, null);
    assert.equal(solo.rows.length, 1);
  });

  it("fills a solo bar by the round's share of the maximum", () => {
    assert.equal(roundVerdict([player("a", "A", 301, 301)], "a").rows[0].share, 301 / 5000);
    assert.equal(roundVerdict([player("a", "A", 5000, 5000)], "a").rows[0].share, 1);
  });
});

describe("pass and play reveal", () => {
  /** One place: Alice pins the answer, Bob pins the far north. Bob holds the phone at the reveal. */
  function revealed() {
    let t = 1_000;
    let s = reduce(createLobbyState(), {
      type: "CREATE_LOCAL_DUEL",
      hotseat: true,
      seed: 3,
      now: t,
      matchLength: "escape",
      seats: [
        { id: "alice", name: "Alice" },
        { id: "seat-2", name: "Bob" },
      ],
    });
    s = reduce(s, { type: "INTRO_DONE", now: (t += 100) });
    s = reduce(s, { type: "PLACE_PIN", playerId: "alice", guess: s.truth!, now: (t += 500) });
    s = reduce(s, { type: "LOCK", playerId: "alice", now: (t += 10) });
    s = reduce(s, { type: "HANDOFF_DONE", now: (t += 100) });
    s = reduce(s, { type: "PLACE_PIN", playerId: "seat-2", guess: { latitude: 85, longitude: 0 }, now: (t += 500) });
    s = reduce(s, { type: "LOCK", playerId: "seat-2", now: (t += 10) });
    assert.equal(s.phase, "round_reveal");
    return s;
  }

  it("gives each player's row their own distance", () => {
    const s = revealed();
    // The card's big numbers belong to the seat holding the phone: Bob.
    assert.equal(s.activeSeatId, "seat-2");
    const v = roundVerdict(s.players, s.activeSeatId);
    const alice = v.rows.find((r) => r.id === "alice")!;
    const bob = v.rows.find((r) => r.id === "seat-2")!;
    assert.equal(alice.miss, "0 m");
    assert.match(bob.miss!, /^[\d,]+ km$/);
    assert.notEqual(bob.miss, alice.miss);
  });

  it("lists player one's row first: the card's large figures are already player two's", () => {
    const s = revealed();
    const v = roundVerdict(s.players, verdictFirstId(s.activeSeatId!, "alice", true));
    assert.deepEqual(
      v.rows.map((r) => r.name),
      ["Alice", "Bob"],
    );
    assert.equal(v.rows[0].miss, "0 m");
    // Online each player reads their own row on top, and a solo card has one row.
    assert.equal(verdictFirstId("a", "b", false), "a");
    assert.equal(verdictFirstId("a", undefined, true), "a");
  });

  it("names whose result the card shows", () => {
    const s = revealed();
    const bob = s.players.find((p) => p.id === "seat-2")!.roundScore!;
    assert.match(revealHeadline(bob, { name: "Bob" }), /^BOB · [A-Z’ ]+$/);
    assert.equal(revealHeadline(bob, { name: "Bob", timedOut: true }).endsWith("· TIMED OUT"), true);
    // Everyone else's card reads as before.
    assert.doesNotMatch(revealHeadline(bob), /BOB/);
    assert.equal(revealHeadline({ ...bob, distanceKm: Number.POSITIVE_INFINITY }), "TIME’S UP");
  });
});

describe("ran out of time", () => {
  /** An online duel's first place: the host locks in time, the guest only pins. */
  function oneLocked(): MatchState {
    const t = 1_000;
    let s = reduce(createLobbyState(), { type: "CREATE_DUEL", playerId: "h", name: "Host", roomCode: "ABC123", seed: 3, now: t });
    s = reduce(s, { type: "PLAYER_JOIN", playerId: "g", name: "Guest", now: t + 1 });
    s = reduce(s, { type: "START_MATCH", now: t + 2 });
    s = reduce(s, { type: "INTRO_DONE", now: t + 3 });
    s = reduce(s, { type: "PLACE_PIN", playerId: "h", guess: { latitude: 85, longitude: 0 }, now: t + 1_000 });
    s = reduce(s, { type: "LOCK", playerId: "h", now: t + 1_000 });
    s = reduce(s, { type: "PLACE_PIN", playerId: "g", guess: { latitude: 85, longitude: 0 }, now: t + 2_000 });
    return reduce(s, { type: "TIMEOUT", now: s.roundStartedAtMs! + s.durationSec * 1000 });
  }

  it("is said only to the player who never locked, not to the rival who did", () => {
    const s = oneLocked();
    assert.equal(s.phase, "round_expired");
    const host = s.players.find((p) => p.id === "h")!;
    const guest = s.players.find((p) => p.id === "g")!;
    assert.equal(ranOutOfTime(s, host), false);
    assert.equal(ranOutOfTime(s, guest), true);
    // The host's card reads its own verdict; the guest's says time ran out.
    assert.doesNotMatch(revealHeadline(host.roundScore!, { timedOut: ranOutOfTime(s, host) }), /TIMED OUT/);
    assert.equal(revealHeadline(guest.roundScore!, { timedOut: ranOutOfTime(s, guest) }), "TIME’S UP");
  });

  it("is never said when every player locked before the bell", () => {
    const s = { phase: "round_reveal" as const };
    assert.equal(ranOutOfTime(s, { locked: true }), false);
    assert.equal(ranOutOfTime({ phase: "round_results" }, { locked: false }), false);
  });
});
