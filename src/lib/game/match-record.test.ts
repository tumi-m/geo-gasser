import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import { createLobbyState, reduce, toPublicSnapshot } from "./machine.ts";
import { anyPlacePlayed, firstRecordOf, forfeited, matchRecordKey, statsSeatOf, fastestAccurate } from "./match-record.ts";
import type { MatchState } from "./types.ts";
import { mergeHostSnapshot } from "../multiplayer/sync.ts";

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
  };
}

/** A duel played to its results by the game's own reducer. */
function finished(seed: number, avoid: string[] = []): MatchState {
  let t = 1_000;
  let s = reduce(createLobbyState(), {
    type: "CREATE_DUEL",
    playerId: "p-host",
    name: "Hosty",
    roomCode: "ROOM01",
    seed,
    now: t,
    matchLength: "escape",
    avoidLocationIds: avoid,
  });
  s = reduce(s, { type: "PLAYER_JOIN", playerId: "p-guest", name: "Guesty", now: ++t });
  s = reduce(s, { type: "START_MATCH", now: ++t });
  for (let q = 0; q < 40 && s.phase !== "final_reveal" && s.phase !== "match_complete"; q++) {
    if (s.phase === "round_intro") s = reduce(s, { type: "INTRO_DONE", now: (t += 100) });
    for (const id of ["p-host", "p-guest"]) {
      s = reduce(s, { type: "PLACE_PIN", playerId: id, guess: s.truth!, now: (t += 500) });
      s = reduce(s, { type: "LOCK", playerId: id, now: (t += 10) });
    }
    s = reduce(s, { type: "CONTINUE", now: (t += 500) });
  }
  return s;
}

test("a finished match is recorded once however often the page reloads, by host and guest alike", () => {
  const match = finished(11);
  assert.ok(match.phase === "final_reveal" || match.phase === "match_complete");
  // The host's reload restores the saved room; the guest's gets the host's snapshot.
  const guestCopy = mergeHostSnapshot(createLobbyState(), toPublicSnapshot(match), "p-guest");
  assert.equal(matchRecordKey(guestCopy), matchRecordKey(match), "host and guest name the match alike");
  const hostTab = memoryStorage();
  const guestTab = memoryStorage();
  assert.equal(firstRecordOf(hostTab, matchRecordKey(match)), true);
  assert.equal(firstRecordOf(hostTab, matchRecordKey(match)), false);
  assert.equal(firstRecordOf(hostTab, matchRecordKey(match)), false);
  assert.equal(firstRecordOf(guestTab, matchRecordKey(guestCopy)), true);
  assert.equal(firstRecordOf(guestTab, matchRecordKey(guestCopy)), false);
});

test("a rematch in the same room is a new match", () => {
  const first = finished(11);
  const second = finished(12, first.locationIds);
  assert.notEqual(matchRecordKey(first), matchRecordKey(second));
  const tab = memoryStorage();
  assert.equal(firstRecordOf(tab, matchRecordKey(first)), true);
  assert.equal(firstRecordOf(tab, matchRecordKey(second)), true);
});

test("the tab keeps the last twenty matches, and storage trouble never blocks a record", () => {
  const tab = memoryStorage();
  for (let i = 0; i < 25; i++) assert.equal(firstRecordOf(tab, `m${i}`), true);
  assert.equal(firstRecordOf(tab, "m24"), false);
  assert.equal(firstRecordOf(tab, "m0"), true, "long gone from the list");
  assert.equal(firstRecordOf(undefined, "m1"), true);
  tab.setItem("atlas-recorded-matches", "{oops");
  assert.equal(firstRecordOf(tab, "m2"), true);
  const full = {
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  assert.equal(firstRecordOf(full, "m3"), true);
});

test("a duel forfeited before the first place was played has no result to record", () => {
  let s = reduce(createLobbyState(), {
    type: "CREATE_DUEL",
    playerId: "p-host",
    name: "Hosty",
    roomCode: "ROOM01",
    seed: 4,
    now: 1,
  });
  s = reduce(s, { type: "PLAYER_JOIN", playerId: "p-guest", name: "Guesty", now: 2 });
  s = reduce(s, { type: "START_MATCH", now: 3 });
  s = reduce(s, { type: "PLAYER_LEAVE", playerId: "p-guest", now: 4 });
  assert.equal(s.phase, "match_complete");
  assert.deepEqual(s.winnerIds, ["p-host"], "the reducer still names a winner");
  assert.equal(anyPlacePlayed(s), false);
  assert.equal(anyPlacePlayed(finished(11)), true);
});

test("the player who forfeited a duel keeps no record of it; whoever stayed keeps theirs", () => {
  let s = reduce(createLobbyState(), {
    type: "CREATE_DUEL",
    playerId: "p-host",
    name: "Hosty",
    roomCode: "ROOM01",
    seed: 4,
    now: 1,
  });
  s = reduce(s, { type: "PLAYER_JOIN", playerId: "p-guest", name: "Guesty", now: 2 });
  s = reduce(s, { type: "START_MATCH", now: 3 });
  // The leave prompt promised the leaver this match would not count.
  const left = reduce(s, { type: "PLAYER_LEAVE", playerId: "p-guest", now: 4 });
  assert.equal(forfeited(left, "p-guest"), true);
  assert.equal(forfeited(left, "p-host"), false);
  // Nor is a dropped connection held against the player who lost it.
  const dropped = reduce(s, { type: "PLAYER_LEAVE", playerId: "p-guest", now: 4, cause: "dropped" });
  assert.equal(forfeited(dropped, "p-guest"), true);
  assert.equal(forfeited(finished(11), "p-guest"), false, "a match played out is everyone's");
});

/** A local duel played to its results: Alice pins the far north, the rival pins the answer. */
function localDuel(hotseat: boolean): MatchState {
  const rival = hotseat ? "seat-2" : "grok";
  let t = 1_000;
  let s = reduce(createLobbyState(), {
    type: "CREATE_LOCAL_DUEL",
    hotseat,
    seed: 5,
    now: t,
    matchLength: "escape",
    seats: [
      { id: "alice", name: "Alice" },
      { id: rival, name: "Bob", kind: hotseat ? "human" : "bot" },
    ],
  });
  for (let q = 0; q < 40 && s.phase !== "final_reveal" && s.phase !== "match_complete"; q++) {
    if (s.phase === "waiting_for_opponent") s = reduce(s, { type: "HANDOFF_DONE", now: (t += 100) });
    if (s.phase === "round_intro") s = reduce(s, { type: "INTRO_DONE", now: (t += 100) });
    s = reduce(s, { type: "PLACE_PIN", playerId: "alice", guess: { latitude: 80, longitude: 0 }, now: (t += 500) });
    s = reduce(s, { type: "LOCK", playerId: "alice", now: (t += 10) });
    if (s.phase === "waiting_for_opponent") s = reduce(s, { type: "HANDOFF_DONE", now: (t += 100) });
    s = reduce(s, { type: "PLACE_PIN", playerId: rival, guess: s.truth!, now: (t += 500) });
    s = reduce(s, { type: "LOCK", playerId: rival, now: (t += 10) });
    s = reduce(s, { type: "CONTINUE", now: (t += 500) });
  }
  return s;
}

test("pass and play keeps no stats on the device, whoever finished last", () => {
  const s = localDuel(true);
  assert.equal(s.phase, "final_reveal");
  assert.deepEqual(s.winnerIds, ["seat-2"]);
  // The screen shows the seat that played last, which is always player two.
  assert.equal(s.activeSeatId, "seat-2");
  assert.equal(statsSeatOf(s, "alice"), null);
});

test("every other duel keeps the device owner's own result", () => {
  const bot = localDuel(false);
  assert.equal(bot.phase, "final_reveal");
  assert.equal(statsSeatOf(bot, "alice"), "alice");
  const match = finished(11);
  assert.equal(statsSeatOf(match, "p-host"), "p-host");
  const guestCopy = mergeHostSnapshot(createLobbyState(), toPublicSnapshot(match), "p-guest");
  assert.equal(statsSeatOf(guestCopy, "p-guest"), "p-guest");
});

describe("fastestAccurate", () => {
  it("takes the quickest guess within 5 km", () => {
    assert.equal(
      fastestAccurate([
        { distanceKm: 3, responseMs: 9_000 },
        { distanceKm: 4.9, responseMs: 7_000 },
        { distanceKm: 800, responseMs: 1_000 },
        undefined,
      ]),
      7_000,
    );
  });
  it("never counts a missed round, on the host or after the wire", () => {
    const missed = { distanceKm: Infinity, responseMs: 45_000 };
    assert.equal(fastestAccurate([missed]), null);
    assert.equal(fastestAccurate([JSON.parse(JSON.stringify(missed))]), null);
  });
});
