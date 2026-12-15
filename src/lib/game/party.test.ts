import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createLobbyState, reduce, toPublicSnapshot } from "./machine.ts";
import { lockedCount, ordinal, partyStandings, roundPlaceNote } from "./party.ts";
import { isParty, PARTY_ADVANCE_SEC, PARTY_INTRO_MAX_SEC, PARTY_MAX_PLAYERS, partyLength, placeByPlace, seatLimit } from "./rules.ts";
import { applyRoomCommand, partyAdvanceMs } from "../multiplayer/room.ts";
import { mergeHostSnapshot, slimSnapshot } from "../multiplayer/sync.ts";
import { isWireMessage } from "../multiplayer/protocol.ts";
import type { MatchState } from "./types.ts";

const now = 3_000_000;

/** A party room with `n` players seated (p1 is the host), not yet started. */
function partyRoom(n: number, extra: Record<string, unknown> = {}): MatchState {
  let s = reduce(createLobbyState(), {
    type: "CREATE_DUEL",
    playerId: "p1",
    name: "Host",
    roomCode: "PARTY1",
    seed: 7,
    now,
    matchLength: "escape",
    party: true,
    ...extra,
  });
  for (let i = 2; i <= n; i++) s = reduce(s, { type: "PLAYER_JOIN", playerId: `p${i}`, name: `Player ${i}`, now: now + i });
  return s;
}

/** Start the match and open the first place. */
function started(n: number): MatchState {
  let s = reduce(partyRoom(n), { type: "START_MATCH", now: now + 100 });
  s = reduce(s, { type: "INTRO_DONE", now: now + 200 });
  return s;
}

/** Player `id` pins `offset` degrees north of the answer and locks. */
function lock(s: MatchState, id: string, offset: number, at: number): MatchState {
  const next = reduce(s, {
    type: "PLACE_PIN",
    playerId: id,
    guess: { latitude: Math.max(-89, Math.min(89, s.truth!.latitude + offset)), longitude: s.truth!.longitude },
    now: at,
  });
  return reduce(next, { type: "LOCK", playerId: id, now: at });
}

describe("party rooms", () => {
  it("seat twenty and refuse the twenty-first; a duel still seats two", () => {
    const party = partyRoom(25);
    assert.ok(isParty(party));
    assert.equal(seatLimit(party), PARTY_MAX_PLAYERS);
    assert.equal(party.players.length, 20);
    assert.equal(party.phase, "waiting_for_players");
    let duel = reduce(createLobbyState(), { type: "CREATE_DUEL", playerId: "a", name: "A", roomCode: "DUEL01", seed: 1, now });
    duel = reduce(duel, { type: "PLAYER_JOIN", playerId: "b", name: "B", now });
    duel = reduce(duel, { type: "PLAYER_JOIN", playerId: "c", name: "C", now });
    assert.equal(duel.players.length, 2);
    assert.equal(duel.party, undefined);
  });

  it("are a points race, one place to a round, whatever the creator's duel rule", () => {
    const s = partyRoom(3, { duelRule: "health", matchLength: "quick" });
    assert.equal(s.duelRule, undefined);
    assert.ok(s.players.every((p) => p.health === undefined));
    assert.ok(placeByPlace(s));
    assert.equal(toPublicSnapshot(s).party, true);
  });

  it("reveal once everyone still here has locked, and rank the room", () => {
    let s = started(5);
    assert.equal(s.phase, "round_active");
    const offsets = [3, 0.01, 8, 1, 0.3]; // p2 is closest, p3 furthest
    offsets.slice(0, 4).forEach((o, i) => (s = lock(s, `p${i + 1}`, o, now + 5_000 + i)));
    assert.equal(s.phase, "waiting_for_opponent");
    assert.deepEqual(lockedCount(s.players), { locked: 4, of: 5 });
    assert.equal(s.revealed, false);
    s = lock(s, "p5", offsets[4], now + 6_000);
    assert.equal(s.revealed, true);
    assert.equal(s.revealedAtMs, now + 6_000);
    const table = partyStandings(s.players, true);
    assert.deepEqual(table.map((r) => r.id), ["p2", "p5", "p4", "p1", "p3"]);
    assert.deepEqual(table.map((r) => r.rank), [1, 2, 3, 4, 5]);
    assert.equal(table[0].roundRank, 1);
    assert.ok(table.every((r) => r.round === r.total));
  });

  it("show who moved up after a round", () => {
    let s = started(3);
    s = lock(s, "p1", 0.01, now + 5_000);
    s = lock(s, "p2", 0.05, now + 5_001);
    s = lock(s, "p3", 9, now + 5_002);
    s = reduce(s, { type: "CONTINUE", now: now + 20_000 });
    s = reduce(s, { type: "INTRO_DONE", now: now + 21_000 });
    // Round two: last place nails it, the leader misses badly.
    s = lock(s, "p3", 0.01, now + 25_000);
    s = lock(s, "p2", 0.02, now + 25_001);
    s = lock(s, "p1", 60, now + 25_002);
    const table = partyStandings(s.players, true);
    const row = (id: string) => table.find((r) => r.id === id)!;
    assert.equal(row("p2").rank, 1);
    assert.equal(row("p2").moved, 1);
    assert.equal(row("p1").moved < 0, true);
    assert.equal(row("p3").roundRank, 1);
    // Before the reveal there is nothing to show yet.
    assert.ok(partyStandings(started(3).players, false).every((r) => r.moved === 0 && r.roundRank === 0));
  });

  it("share a round's place between players level on its points", () => {
    let s = started(5);
    // p1 and p2 drop the pin on the spot early on: the full points each.
    for (const [id, at] of [["p1", now + 1_000], ["p2", now + 2_000]] as const) {
      s = reduce(s, { type: "PLACE_PIN", playerId: id, guess: s.truth!, now: at });
      s = reduce(s, { type: "LOCK", playerId: id, now: at });
    }
    // p3, p4 and p5 never answer.
    s = reduce(s, { type: "TIMEOUT", now: s.roundStartedAtMs! + s.durationSec * 1000 });
    const table = partyStandings(s.players, true);
    const row = (id: string) => table.find((r) => r.id === id)!;
    assert.equal(row("p1").round, row("p2").round);
    assert.deepEqual(["p1", "p2", "p3", "p4", "p5"].map((id) => row(id).roundRank), [1, 1, 3, 3, 3]);
  });

  it("place a player on the round only when they scored on it", () => {
    const p = (id: string, total: number, round: number) => ({
      id, name: id, avatarId: "atlas", connected: true, locked: true,
      totalScore: total, totalDistanceKm: 100, totalResponseMs: 1000,
      roundScore: { roundScore: round, distanceKm: Infinity, responseMs: 0 } as never,
    });
    // Nobody scored: the splash says "No points", and no one "came first".
    const blank = partyStandings([p("a", 900, 0), p("b", 700, 0), p("c", 500, 0), p("d", 100, 0)], true);
    assert.deepEqual(blank.map((r) => roundPlaceNote(r, blank.length)), ["", "", "", ""]);
    const one = partyStandings([p("a", 5000, 5000), p("b", 0, 0), p("c", 0, 0), p("d", 0, 0)], true);
    assert.deepEqual(one.map((r) => roundPlaceNote(r, one.length)), ["1st this round", "", "", ""]);
    // Three players read the podium instead.
    assert.equal(roundPlaceNote(one[0], 3), "");
  });

  it("show no moves on the first place, and none for a departure", () => {
    let s = started(4);
    s = lock(s, "p1", 0.01, now + 5_000);
    s = lock(s, "p2", 0.05, now + 5_001);
    s = lock(s, "p3", 1, now + 5_002);
    s = lock(s, "p4", 3, now + 5_003);
    assert.ok(partyStandings(s.players, true).every((r) => r.moved === 0), "everyone was level before place one");
    // The leader leaves during the next title card; the rest keep their order.
    for (const place of [2, 3]) {
      const t = now + place * 20_000;
      s = reduce(s, { type: "CONTINUE", now: t });
      if (place === 2) s = reduce(s, { type: "PLAYER_LEAVE", playerId: "p1", now: t + 500 });
      s = reduce(s, { type: "INTRO_DONE", now: t + 1_000 });
      s = lock(s, "p2", 0.05, t + 5_000);
      s = lock(s, "p3", 1, t + 5_001);
      s = lock(s, "p4", 3, t + 5_002);
      assert.equal(s.revealed, true);
      const table = partyStandings(s.players, true);
      assert.deepEqual(table.map((r) => r.id), ["p2", "p3", "p4", "p1"]);
      assert.deepEqual(
        table.map((r) => r.moved),
        [0, 0, 0, 0],
        `place ${place}: nobody passed anybody, so nobody shows an arrow`,
      );
    }
  });

  it("play on when someone leaves, and stop waiting for them", () => {
    let s = started(4);
    s = lock(s, "p1", 1, now + 5_000);
    s = lock(s, "p2", 2, now + 5_001);
    s = lock(s, "p3", 3, now + 5_002);
    assert.equal(s.revealed, false);
    s = reduce(s, { type: "PLAYER_LEAVE", playerId: "p4", now: now + 6_000 });
    assert.equal(s.revealed, true, "the three still here had all locked");
    assert.equal(s.players.find((p) => p.id === "p4")!.connected, false);
    assert.notEqual(s.phase, "match_complete");
  });

  it("hand the room on when the host leaves, and end when one player is left", () => {
    let s = partyRoom(3);
    s = reduce(s, { type: "PLAYER_LEAVE", playerId: "p1", now: now + 50 });
    assert.equal(s.hostId, "p2");
    assert.deepEqual(s.players.map((p) => p.id), ["p2", "p3"]);
    let live = started(3);
    live = reduce(live, { type: "PLAYER_LEAVE", playerId: "p1", now: now + 5_000 });
    assert.equal(live.hostId, "p2");
    assert.equal(live.phase, "round_active");
    live = reduce(live, { type: "PLAYER_LEAVE", playerId: "p2", now: now + 5_001 });
    assert.equal(live.phase, "match_complete");
    assert.deepEqual(live.winnerIds, ["p3"]);
  });

  it("take no new players once started, but let a seated one back in", () => {
    let s = started(3);
    s = reduce(s, { type: "PLAYER_JOIN", playerId: "late", name: "Late", now: now + 5_000 });
    assert.equal(s.players.length, 3);
    s = reduce(s, { type: "PLAYER_LEAVE", playerId: "p3", now: now + 5_001 });
    s = reduce(s, { type: "PLAYER_JOIN", playerId: "p3", name: "Player 3", now: now + 5_002 });
    assert.equal(s.players.find((p) => p.id === "p3")!.connected, true);
  });

  it("crown the top of the table, and keep the party for a rematch without ghosts", () => {
    let s = started(3);
    for (let q = 0; q < s.totalQuestions; q++) {
      const t = now + 10_000 + q * 60_000;
      if (q > 0) s = reduce(s, { type: "INTRO_DONE", now: t });
      s = lock(s, "p1", 5, t + 1_000);
      s = lock(s, "p2", 0.01, t + 1_001);
      s = lock(s, "p3", 1, t + 1_002);
      s = reduce(s, { type: "CONTINUE", now: t + 20_000 });
    }
    assert.equal(s.phase, "final_reveal");
    assert.deepEqual(s.winnerIds, ["p2"]);
    s = reduce(s, { type: "PLAYER_LEAVE", playerId: "p3", now: now + 900_000 });
    s = reduce(s, { type: "REMATCH", seed: 99, now: now + 900_001 });
    assert.equal(s.phase, "rematch_pending");
    assert.equal(s.party, true);
    assert.deepEqual(s.players.map((p) => p.id), ["p1", "p2"]);
    assert.ok(s.players.every((p) => p.totalScore === 0));
  });
});

describe("party tables", () => {
  it("count every place of a ten-place party as a round", () => {
    const ten = partyRoom(2, { matchLength: "standard" });
    assert.equal(ten.totalQuestions, 10);
    assert.equal(ten.totalRounds, 10);
    assert.equal(partyRoom(2).totalRounds, 5);
    // A rematch keeps counting that way.
    let s = started(2);
    for (let q = 0; q < s.totalQuestions; q++) {
      const t = now + 10_000 + q * 60_000;
      if (q > 0) s = reduce(s, { type: "INTRO_DONE", now: t });
      s = lock(s, "p1", 1, t + 1_000);
      s = lock(s, "p2", 2, t + 1_001);
      s = reduce(s, { type: "CONTINUE", now: t + 20_000 });
    }
    s = reduce(s, { type: "REMATCH", seed: 5, now: now + 900_000, matchLength: "full" });
    assert.equal(s.totalRounds, 10);
    assert.equal(s.revealedAtMs, undefined);
  });

  it("put a player who left below everyone still here, and never crown them", () => {
    let s = started(3);
    for (let q = 0; q < s.totalQuestions; q++) {
      const t = now + 10_000 + q * 60_000;
      if (q > 0) s = reduce(s, { type: "INTRO_DONE", now: t });
      s = lock(s, "p1", 0.01, t + 1_000); // p1 runs away with it
      s = lock(s, "p2", 1, t + 1_001);
      s = lock(s, "p3", 4, t + 1_002);
      // The leader walks out on the last reveal.
      if (q === s.totalQuestions - 1) s = reduce(s, { type: "PLAYER_LEAVE", playerId: "p1", now: t + 5_000 });
      s = reduce(s, { type: "CONTINUE", now: t + 20_000 });
    }
    assert.equal(s.phase, "final_reveal");
    assert.deepEqual(s.winnerIds, ["p2"]);
    const table = partyStandings(s.players, true);
    assert.deepEqual(table.map((r) => r.id), ["p2", "p3", "p1"]);
    assert.equal(table[2].connected, false);
    assert.ok(table[2].total > table[0].total);
    // The champion leaving the results screen changes nothing on the table.
    s = reduce(s, { type: "PLAYER_LEAVE", playerId: "p2", now: now + 990_000 });
    const after = partyStandings(s.players, true);
    assert.deepEqual(after.map((r) => r.id), ["p2", "p3", "p1"]);
    assert.equal(after[0].connected, true);
    assert.deepEqual(s.winnerIds, ["p2"]);
    // ...and the next match starts without anyone marked as gone.
    s = reduce(s, { type: "PLAYER_JOIN", playerId: "p2", name: "Player 2", now: now + 991_000 });
    s = reduce(s, { type: "REMATCH", seed: 11, now: now + 992_000 });
    assert.ok(s.players.every((p) => p.out === undefined));
  });

  it("share a place between players level on everything", () => {
    let s = started(4);
    s = lock(s, "p1", 0.01, now + 5_000);
    s = lock(s, "p2", 1, now + 5_001);
    // p3 and p4 never answer: the clock runs out on both.
    s = reduce(s, { type: "TIMEOUT", now: now + 200 + s.durationSec * 1000 });
    assert.equal(s.revealed, true);
    const table = partyStandings(s.players, true);
    assert.deepEqual(table.map((r) => r.rank), [1, 2, 3, 3]);
  });

  it("tell players with the same name apart", () => {
    let s = partyRoom(1);
    for (const id of ["a", "b", "c"]) s = reduce(s, { type: "PLAYER_JOIN", playerId: id, name: "Traveler", now });
    assert.deepEqual(s.players.map((p) => p.name), ["Host", "Traveler", "Traveler 2", "Traveler 3"]);
    // Coming back keeps the name the table knows, and a long name still fits.
    s = reduce(s, { type: "PLAYER_JOIN", playerId: "b", name: "Traveler", now });
    assert.equal(s.players.find((p) => p.id === "b")!.name, "Traveler 2");
    const long = "Bartholomew Longname XXL";
    s = reduce(s, { type: "PLAYER_JOIN", playerId: "d", name: long, now });
    s = reduce(s, { type: "PLAYER_JOIN", playerId: "e", name: long, now });
    assert.ok(s.players.find((p) => p.id === "e")!.name.length <= 24);
    assert.notEqual(s.players.find((p) => p.id === "e")!.name, long);
    // A duel leaves names alone.
    let duel = reduce(createLobbyState(), { type: "CREATE_DUEL", playerId: "x", name: "Sam", roomCode: "DUEL09", seed: 1, now });
    duel = reduce(duel, { type: "PLAYER_JOIN", playerId: "y", name: "Sam", now });
    assert.deepEqual(duel.players.map((p) => p.name), ["Sam", "Sam"]);
  });

  it("never make a bot or pass-and-play duel a party", () => {
    const local = reduce(createLobbyState(), {
      type: "CREATE_LOCAL_DUEL",
      seats: [
        { id: "a", name: "A" },
        { id: "b", name: "B", kind: "bot" },
      ],
      seed: 3,
      now,
      party: true,
      duelRule: "health",
    });
    assert.equal(local.players.length, 2);
    assert.equal(local.party, undefined);
    assert.equal(isParty(local), false);
    assert.equal(local.duelRule, "health");
  });
});

describe("party rooms on the server", () => {
  const join = (s: MatchState, id: string, extra: Record<string, unknown> = {}) =>
    applyRoomCommand(s, { t: "join", playerId: id, name: id, now, ...extra });

  it("wait for the host to start; a duel starts at two", () => {
    let party = join(createLobbyState(), "host", { roomCode: "PARTY2", seed: 3, party: true, matchLength: "escape" });
    party = join(party, "g1");
    party = join(party, "g2");
    assert.equal(party.phase, "waiting_for_players");
    assert.equal(applyRoomCommand(party, { t: "start", playerId: "g1", now }).phase, "waiting_for_players");
    assert.equal(applyRoomCommand(party, { t: "start", playerId: "host", now }).phase, "round_intro");
    let duel = join(createLobbyState(), "a", { roomCode: "DUEL02", seed: 3 });
    duel = join(duel, "b");
    assert.equal(duel.phase, "round_intro");
  });

  it("let only the host move the party on", () => {
    let s = join(createLobbyState(), "host", { roomCode: "PARTY3", seed: 4, party: true, matchLength: "escape" });
    s = join(s, "g1");
    s = applyRoomCommand(s, { t: "start", playerId: "host", now: now + 1 });
    s = applyRoomCommand(s, { t: "intro", playerId: "host", now: now + 2 });
    const pin = { latitude: 0, longitude: 0 };
    s = applyRoomCommand(s, { t: "lock", playerId: "host", guess: pin, now: now + 3_000 });
    s = applyRoomCommand(s, { t: "lock", playerId: "g1", guess: pin, now: now + 3_001 });
    assert.equal(s.revealed, true);
    assert.equal(applyRoomCommand(s, { t: "continue", playerId: "g1", now: now + 9_000 }).questionIndex, 0);
    assert.equal(applyRoomCommand(s, { t: "continue", playerId: "host", now: now + 9_000 }).questionIndex, 1);
  });
});

describe("party lengths", () => {
  it("are five places or ten, whatever the creator usually plays", () => {
    assert.equal(partyLength("escape"), "escape");
    assert.equal(partyLength("quick"), "quick");
    assert.equal(partyLength("full"), "quick");
    assert.equal(partyRoom(2, { matchLength: "full" }).totalQuestions, 10);
    assert.equal(partyRoom(2, { matchLength: "escape" }).totalQuestions, 5);
  });
});

describe("a party's rounds on the server", () => {
  const join = (s: MatchState, id: string, extra: Record<string, unknown> = {}) =>
    applyRoomCommand(s, { t: "join", playerId: id, name: id, now, ...extra });
  const live = () => {
    let s = join(createLobbyState(), "host", { roomCode: "PARTY4", seed: 5, party: true, matchLength: "escape" });
    s = join(s, "g1");
    s = join(s, "g2");
    return applyRoomCommand(s, { t: "start", playerId: "host", now: now + 1 });
  };

  it("start on the host's title card, not the first of twenty", () => {
    const s = live();
    assert.equal(applyRoomCommand(s, { t: "intro", playerId: "g1", now: now + 2 }).phase, "round_intro");
    assert.equal(applyRoomCommand(s, { t: "intro", playerId: "host", now: now + 2 }).phase, "round_active");
  });

  it("move on by themselves once the reveal has had its time", () => {
    let s = applyRoomCommand(live(), { t: "intro", playerId: "host", now: now + 2 });
    assert.equal(partyAdvanceMs(s), null);
    const pin = { latitude: 1, longitude: 1 };
    for (const id of ["host", "g1", "g2"]) s = applyRoomCommand(s, { t: "lock", playerId: id, guess: pin, now: now + 4_000 });
    const due = partyAdvanceMs(s)!;
    assert.equal(due, now + 4_000 + PARTY_ADVANCE_SEC * 1000);
    assert.equal(applyRoomCommand(s, { t: "advance", now: due - 1 }), s, "not before its time");
    const next = applyRoomCommand(s, { t: "advance", now: due });
    assert.equal(next.questionIndex, 1);
    assert.equal(next.phase, "round_intro");
    // A duel never moves on by itself.
    let duel = join(createLobbyState(), "a", { roomCode: "DUEL03", seed: 5, matchLength: "escape" });
    duel = join(duel, "b");
    assert.equal(partyAdvanceMs(duel), null);
  });

  it("never sit on a title card for good when the host drops during it", () => {
    let s = join(createLobbyState(), "host", { roomCode: "PARTY6", seed: 5, party: true, matchLength: "escape" });
    for (const id of ["g1", "g2", "g3"]) s = join(s, id);
    s = applyRoomCommand(s, { t: "start", playerId: "host", now: now + 1 });
    assert.equal(s.phase, "round_intro");
    const cardUp = s.lastEventAt;
    s = applyRoomCommand(s, { t: "leave", playerId: "host", now: now + 500 });
    assert.equal(s.hostId, "g1");
    assert.equal(s.phase, "round_intro", "the new host's card was already sent and dropped");
    // A phone dropping and coming back during the card does not restart its clock.
    for (let i = 1; i <= 5; i++) {
      s = applyRoomCommand(s, { t: "leave", playerId: "g2", now: now + i * 1_500 });
      s = applyRoomCommand(s, { t: "join", playerId: "g2", name: "g2", now: now + i * 1_500 + 700 });
    }
    assert.equal(s.players.find((p) => p.id === "g2")!.connected, true);
    const due = partyAdvanceMs(s)!;
    assert.equal(due, cardUp + PARTY_INTRO_MAX_SEC * 1000);
    assert.equal(applyRoomCommand(s, { t: "advance", now: due - 1 }), s);
    const going = applyRoomCommand(s, { t: "advance", now: due });
    assert.equal(going.phase, "round_active");
    assert.equal(going.roundStartedAtMs, due);
    assert.equal(partyAdvanceMs(going), null);
  });

  it("carry no live pins: the lock brings the guess", () => {
    const s = applyRoomCommand(live(), { t: "intro", playerId: "host", now: now + 2 });
    const pin = { latitude: 2, longitude: 2 };
    assert.equal(applyRoomCommand(s, { t: "pin", playerId: "g1", guess: pin, now: now + 3_000 }), s);
    const locked = applyRoomCommand(s, { t: "lock", playerId: "g1", guess: pin, now: now + 3_000 });
    assert.deepEqual(locked.players.find((p) => p.id === "g1")!.guess, pin);
  });

  it("give a room everyone has left to the next visitor", () => {
    let s = applyRoomCommand(live(), { t: "intro", playerId: "host", now: now + 2 });
    for (const id of ["host", "g1", "g2"]) s = applyRoomCommand(s, { t: "leave", playerId: id, now: now + 9_000 });
    assert.equal(s.phase, "match_complete");
    assert.ok(s.players.every((p) => !p.connected));
    // A player from that match coming back still finds it.
    assert.equal(join(s, "g2").phase, "match_complete");
    const fresh = join(s, "newcomer", { roomCode: "PARTY4", seed: 9, party: true });
    assert.equal(fresh.phase, "waiting_for_players");
    assert.equal(fresh.hostId, "newcomer");
    assert.deepEqual(fresh.players.map((p) => p.id), ["newcomer"]);
    assert.ok(fresh.seq > s.seq, "seq keeps rising so the new room is never taken for stale news");
    assert.equal(fresh.roundHistory.length, 0);
  });

  it("leave a duel everyone has left as it was", () => {
    let duel = join(createLobbyState(), "a", { roomCode: "DUEL04", seed: 4 });
    duel = join(duel, "b");
    duel = applyRoomCommand(duel, { t: "intro", playerId: "a", now: now + 2 });
    duel = applyRoomCommand(duel, { t: "leave", playerId: "a", now: now + 9_000 });
    duel = applyRoomCommand(duel, { t: "leave", playerId: "b", now: now + 9_500 });
    assert.equal(duel.phase, "match_complete");
    // A stranger is not seated in it, and a player coming back finds their own match.
    const stranger = join(duel, "n");
    assert.equal(stranger.hostId, "a");
    assert.ok(!stranger.players.some((p) => p.id === "n"));
    assert.equal(join(duel, "a").phase, "match_complete");
  });

  it("make the next arrival host when a lobby's host walked out alone", () => {
    let s = join(createLobbyState(), "host", { roomCode: "PARTY5", seed: 5, party: true });
    s = applyRoomCommand(s, { t: "leave", playerId: "host", now: now + 10 });
    assert.equal(s.players.length, 0);
    s = join(s, "g1");
    s = join(s, "g2");
    assert.equal(s.hostId, "g1");
    assert.equal(applyRoomCommand(s, { t: "start", playerId: "g1", now: now + 20 }).phase, "round_intro");
  });

  it("follow a new host when the old one leaves", () => {
    let s = applyRoomCommand(live(), { t: "intro", playerId: "host", now: now + 2 });
    let guest = mergeHostSnapshot(createLobbyState(), toPublicSnapshot(s), "g1");
    s = applyRoomCommand(s, { t: "leave", playerId: "host", now: now + 3_000 });
    assert.equal(s.hostId, "g1");
    guest = mergeHostSnapshot(guest, toPublicSnapshot(s), "g1");
    assert.equal(guest.hostId, "g1", "the guest's copy follows the handoff");
    assert.equal(applyRoomCommand(s, { t: "leave", playerId: "nobody", now }), s);
  });
});

describe("party snapshots on the wire", () => {
  it("stay small: twenty players after ten places fit the relay many times over", () => {
    let s = reduce(partyRoom(20, { matchLength: "quick" }), { type: "START_MATCH", now: now + 100 });
    for (let q = 0; q < 10; q++) {
      const t = now + 1_000 + q * 100_000;
      s = reduce(s, { type: "INTRO_DONE", now: t });
      for (const p of s.players) s = lock(s, p.id, (Number(p.id.slice(1)) % 7) * 0.4, t + 2_000);
      if (q < 9) s = reduce(s, { type: "CONTINUE", now: t + 20_000 });
    }
    assert.equal(s.roundHistory.length, 10);
    const whole = JSON.stringify({ t: "snapshot", sentAt: 1, state: toPublicSnapshot(s) }).length;
    const slim = JSON.stringify({ t: "snapshot", sentAt: 1, ...slimSnapshot(toPublicSnapshot(s)) }).length;
    assert.ok(whole < 128_000, `whole snapshot is ${whole} chars`);
    assert.ok(slim < 24_000, `slim snapshot is ${slim} chars`);
  });


  it("carry twenty players and no more", () => {
    const snap = (n: number) => ({ t: "snapshot", sentAt: 1, state: toPublicSnapshot(partyRoom(n)) });
    assert.ok(isWireMessage(snap(20)));
    const tooMany = snap(20);
    tooMany.state.players = [...tooMany.state.players, { ...tooMany.state.players[0], id: "p21" }];
    assert.ok(!isWireMessage(tooMany));
  });
});

describe("ordinals", () => {
  it("read as places", () => {
    assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 20, 21].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "20th", "21st"]);
  });
});
