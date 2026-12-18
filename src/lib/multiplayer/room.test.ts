import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyRoomCommand, partyAdvanceMs, roomSnapshot, roundDeadlineMs, type RoomCommand } from "./room.ts";
import { createLobbyState, reduce } from "../game/machine.ts";

const now = 5_000_000;

function hostRoom() {
  return reduce(createLobbyState(), {
    type: "CREATE_DUEL",
    playerId: "host",
    name: "Host",
    roomCode: "ABC123",
    seed: 77,
    now,
  });
}

function cmd(partial: Partial<RoomCommand> & Pick<RoomCommand, "t">): RoomCommand {
  return { playerId: "p", now, ...partial } as RoomCommand;
}

describe("server-authoritative room", () => {
  it("bootstraps a fresh room from the first join", () => {
    let s = createLobbyState();
    s = applyRoomCommand(s, {
      t: "join",
      playerId: "creator",
      name: "Creator",
      roomCode: "ZZZ999",
      seed: 5,
      difficulty: "hard",
      matchLength: "standard",
      atlas: { preset: "za", nations: ["ZA"] },
      now,
    });
    assert.equal(s.phase, "waiting_for_players");
    assert.equal(s.mode, "duel");
    assert.equal(s.roomCode, "ZZZ999");
    assert.equal(s.hostId, "creator");
    assert.equal(s.durationSec, 30);
    assert.equal(s.players.length, 1);
  });

  it("starts the match as soon as the second player joins", () => {
    let s = hostRoom();
    assert.equal(s.phase, "waiting_for_players");
    s = applyRoomCommand(s, cmd({ t: "join", playerId: "guest", name: "Guest" }));
    assert.equal(s.phase, "round_intro");
    assert.equal(s.players.length, 2);
  });

  it("reveals only after both players lock, scoring from server time", () => {
    let s = hostRoom();
    s = applyRoomCommand(s, cmd({ t: "join", playerId: "guest", name: "Guest" }));
    s = applyRoomCommand(s, cmd({ t: "intro", playerId: "host" }));
    assert.equal(s.phase, "round_active");
    const truth = s.truth!;
    s = applyRoomCommand(s, cmd({ t: "lock", playerId: "host", guess: truth, now: now + 1_000 }));
    assert.equal(s.phase, "waiting_for_opponent");
    s = applyRoomCommand(s, cmd({ t: "lock", playerId: "guest", guess: truth, now: now + 2_000 }));
    assert.equal(s.phase, "round_reveal");
    // A perfect pin in the first clock tier: GeoGuessr's full 5,000.
    assert.equal(s.players.find((p) => p.id === "host")?.roundScore?.roundScore, 5_000);
  });

  it("force-reveals on the alarm deadline and clears it afterwards", () => {
    let s = hostRoom();
    s = applyRoomCommand(s, cmd({ t: "join", playerId: "guest", name: "Guest" }));
    s = applyRoomCommand(s, cmd({ t: "intro", playerId: "host" }));
    const deadline = roundDeadlineMs(s);
    assert.equal(deadline, s.roundStartedAtMs! + s.durationSec * 1000);
    s = applyRoomCommand(s, cmd({ t: "timeout", now: deadline! }));
    assert.equal(s.phase, "round_expired");
    assert.equal(roundDeadlineMs(s), null);
    assert.equal(s.players.find((p) => p.id === "host")?.roundScore?.roundScore, 0);
  });

  it("shows nobody a live pin that was never locked when the clock runs out", () => {
    let s = hostRoom();
    s = applyRoomCommand(s, cmd({ t: "join", playerId: "guest", name: "Guest" }));
    s = applyRoomCommand(s, cmd({ t: "intro", playerId: "host" }));
    const truth = s.truth!;
    // The guest's live pin reaches the server, but no lock follows it.
    s = applyRoomCommand(s, cmd({ t: "pin", playerId: "guest", guess: truth, now: now + 1_000 }));
    s = applyRoomCommand(s, cmd({ t: "lock", playerId: "host", guess: truth, now: now + 2_000 }));
    s = applyRoomCommand(s, cmd({ t: "timeout", now: roundDeadlineMs(s)! }));
    assert.equal(s.phase, "round_expired");
    const snap = roomSnapshot(s);
    assert.equal(snap.players.find((p) => p.id === "guest")?.guess, undefined);
    assert.equal(snap.players.find((p) => p.id === "guest")?.roundScore?.roundScore, 0);
    assert.deepEqual(snap.players.find((p) => p.id === "host")?.guess, truth);
  });

  it("ends the match when a player leaves mid-round", () => {
    let s = hostRoom();
    s = applyRoomCommand(s, cmd({ t: "join", playerId: "guest", name: "Guest" }));
    s = applyRoomCommand(s, cmd({ t: "intro", playerId: "host" }));
    s = applyRoomCommand(s, cmd({ t: "leave", playerId: "guest", now: now + 500 }));
    assert.equal(s.phase, "match_complete");
    assert.deepEqual(s.winnerIds, ["host"]);
    // The results say it was a forfeit, on the server's rooms too.
    assert.equal(roomSnapshot(s).forfeitBy, "guest");
  });

  it("rematch auto-starts when both players are still connected", () => {
    let s = hostRoom();
    s = applyRoomCommand(s, cmd({ t: "join", playerId: "guest", name: "Guest" }));
    s = applyRoomCommand(s, cmd({ t: "intro", playerId: "host" }));
    s = applyRoomCommand(s, cmd({ t: "timeout", now: now + 45_000 }));
    const live = s;
    assert.equal(applyRoomCommand(s, cmd({ t: "rematch", playerId: "host", seed: 99 })), live);
    while (s.phase !== "final_reveal") {
      s = applyRoomCommand(s, cmd({ t: "continue", playerId: "host", now: now + 50_000 }));
      if (s.phase === "final_reveal") break;
      s = applyRoomCommand(s, cmd({ t: "intro", playerId: "host", now: now + 50_000 }));
      s = applyRoomCommand(s, cmd({ t: "timeout", now: roundDeadlineMs(s)! }));
    }
    s = applyRoomCommand(s, cmd({ t: "rematch", playerId: "host", seed: 99, now: now + 100_000 }));
    assert.equal(s.phase, "round_intro");
    assert.equal(s.seed, 99);
    assert.equal(s.roundHistory.length, 0);
  });

  it("drops a command scoped to a question the round has moved past", () => {
    let s = hostRoom();
    s = applyRoomCommand(s, cmd({ t: "join", playerId: "guest", name: "Guest" }));
    s = applyRoomCommand(s, cmd({ t: "intro", playerId: "host" }));
    assert.equal(s.questionIndex, 0);
    const truth = s.truth!;

    // A lock replayed from the first question must not score the second one.
    const stale = applyRoomCommand(
      s,
      cmd({ t: "lock", playerId: "guest", guess: truth, questionIndex: 7 }),
    );
    assert.equal(stale, s);

    // The same command, correctly scoped, still applies.
    const live = applyRoomCommand(
      s,
      cmd({ t: "lock", playerId: "guest", guess: truth, questionIndex: 0, now: now + 1_000 }),
    );
    assert.equal(live.players.find((p) => p.id === "guest")?.locked, true);
  });

  it("still accepts an unscoped command from a client that sends no question", () => {
    let s = hostRoom();
    s = applyRoomCommand(s, cmd({ t: "join", playerId: "guest", name: "Guest" }));
    s = applyRoomCommand(s, cmd({ t: "intro", playerId: "host" }));
    const locked = applyRoomCommand(
      s,
      cmd({ t: "lock", playerId: "guest", guess: s.truth!, now: now + 1_000 }),
    );
    assert.equal(locked.players.find((p) => p.id === "guest")?.locked, true);
  });

  it("ignores commands from players who are not in the room", () => {
    let s = hostRoom();
    s = applyRoomCommand(s, cmd({ t: "join", playerId: "guest", name: "Guest" }));
    const before = s;
    s = applyRoomCommand(s, cmd({ t: "lock", playerId: "stranger", guess: { latitude: 0, longitude: 0 } }));
    assert.equal(s.seq, before.seq);
  });
});

describe("rules in a room", () => {
  it("a creator's health duel and movement rule set up the room for both", () => {
    let s = applyRoomCommand(createLobbyState(), {
      t: "join",
      playerId: "creator",
      name: "Creator",
      roomCode: "RULES1",
      seed: 5,
      duelRule: "health",
      movement: "no-move",
      now,
    });
    assert.equal(s.duelRule, "health");
    assert.equal(s.movement, "no-move");
    s = applyRoomCommand(s, { t: "join", playerId: "guest", name: "Guest", now: now + 1 });
    assert.equal(s.phase, "round_intro");
    assert.deepEqual(
      s.players.map((p) => p.health),
      [6000, 6000],
    );
  });
});


describe("a rematch on the match server", () => {
  /** A two-player Escape party on the server, played to its results. */
  function playedParty(seed: number) {
    let t = 1_000_000;
    let s = applyRoomCommand(createLobbyState(), { t: "join", playerId: "host", name: "Host", roomCode: "P", seed, party: true, matchLength: "escape", now: t });
    s = applyRoomCommand(s, { t: "join", playerId: "g1", name: "G1", now: t });
    s = applyRoomCommand(s, { t: "start", playerId: "host", now: (t += 10) });
    while (s.phase !== "final_reveal") {
      if (s.phase === "round_intro") s = applyRoomCommand(s, { t: "intro", playerId: "host", now: (t += 10) });
      else if (roundDeadlineMs(s) != null) s = applyRoomCommand(s, { t: "timeout", now: (t = roundDeadlineMs(s)!) });
      else s = applyRoomCommand(s, { t: "advance", now: (t = partyAdvanceMs(s)!) });
    }
    return s;
  }

  it("never deals a place the room has just played (the server knows no one's recent list)", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const done = playedParty(seed);
      const played = done.roundHistory.map((r) => r.locationId);
      const again = applyRoomCommand(done, { t: "rematch", playerId: "host", seed: seed * 7919 + 13, now: 9_000_000 });
      assert.ok(again.locationIds.length > 0);
      assert.deepEqual(again.locationIds.filter((id) => played.includes(id)), [], `seed ${seed}`);
    }
  });
});
