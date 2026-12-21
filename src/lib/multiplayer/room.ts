import { createLobbyState, reduce, toPublicSnapshot } from "../game/machine.ts";
import { isParty, PARTY_ADVANCE_SEC, PARTY_INTRO_MAX_SEC } from "../game/rules.ts";
import { ROUND_DURATION_SEC } from "../game/timer.ts";
import type { AtlasSpec } from "../game/atlas.ts";
import type { MatchLengthId, TimeDifficulty } from "../game/timer.ts";
import type { DuelRule, ForfeitCause, LatLng, MatchState, MovementRule, PublicSnapshot } from "../game/types.ts";

/**
 * Server-authoritative room commands. The Durable Object (or a local test)
 * applies these through the same reducer the client uses, so ranked play and
 * solo can never disagree about scoring.
 */
export type RoomCommand =
  | {
      t: "join";
      playerId: string;
      name: string;
      avatarId?: string;
      /** Creator settings; ignored for every later joiner. */
      roomCode?: string;
      seed?: number;
      difficulty?: TimeDifficulty;
      matchLength?: MatchLengthId;
      atlas?: AtlasSpec;
      /** The creator's build can show Street View-only places. */
      streetView?: boolean;
      /** The creator's movement rule and how the duel is won. */
      movement?: MovementRule;
      duelRule?: DuelRule;
      /** The creator opens a party room (up to 20 players, started by its host). */
      party?: boolean;
      now: number;
    }
  | { t: "start"; playerId: string; now: number }
  | { t: "intro"; playerId: string; now: number; questionIndex?: number }
  | { t: "pin"; playerId: string; guess: LatLng; now: number; questionIndex?: number }
  | { t: "lock"; playerId: string; guess: LatLng; now: number; questionIndex?: number }
  | { t: "continue"; playerId: string; now: number; questionIndex?: number }
  | { t: "rematch"; playerId: string; seed: number; now: number }
  /** A goodbye, or ("dropped") a seat whose socket did not come back in time. */
  | { t: "leave"; playerId: string; now: number; cause?: ForfeitCause }
  | { t: "timeout"; now: number }
  /** The server's own clock moving a party on once its reveal has had its time. */
  | { t: "advance"; now: number };

export function applyRoomCommand(state: MatchState, cmd: RoomCommand): MatchState {
  if (cmd.t === "advance") {
    const due = partyAdvanceMs(state);
    if (due === null || cmd.now < due) return state;
    // A title card that outstayed its time starts the clock; a reveal moves on.
    return reduce(state, { type: state.phase === "round_intro" ? "INTRO_DONE" : "CONTINUE", now: cmd.now });
  }
  if (cmd.t !== "join" && cmd.t !== "timeout" && !state.players.some(p => p.id === cmd.playerId && p.connected)) return state;
  // A command names the question it was made for. One delayed on the wire, or
  // replayed after a reconnect, must not land on the round that followed.
  if ("questionIndex" in cmd && cmd.questionIndex !== undefined && cmd.questionIndex !== state.questionIndex) return state;
  switch (cmd.t) {
    case "join": {
      // First socket in a fresh room bootstraps the duel; later ones take a seat.
      // So does the first visitor to a party everyone has left once its match
      // was under way: the code is free again, and `seq` keeps rising so no
      // client holding the old room mistakes the new one for stale news. A
      // duel is not reused: its clients only follow the host they started
      // with, so a stale tab coming back would be seated, unseen, in a
      // stranger's match.
      const seated = state.players.some((p) => p.id === cmd.playerId);
      const abandoned =
        isParty(state) &&
        !seated &&
        state.phase !== "waiting_for_players" &&
        state.phase !== "rematch_pending" &&
        !state.players.some((p) => p.connected);
      if (state.phase === "lobby" || !state.hostId || abandoned) {
        const fresh = abandoned ? { ...createLobbyState(), seq: state.seq } : state;
        const made = reduce(fresh, {
          type: "CREATE_DUEL",
          playerId: cmd.playerId,
          name: cmd.name,
          avatarId: cmd.avatarId,
          roomCode: cmd.roomCode ?? "ROOM",
          seed: cmd.seed ?? 1,
          now: cmd.now,
          difficulty: cmd.difficulty,
          matchLength: cmd.matchLength,
          atlas: cmd.atlas,
          streetView: cmd.streetView,
          movement: cmd.movement,
          duelRule: cmd.duelRule,
          party: cmd.party,
        });
        return abandoned ? { ...made, seq: state.seq + 1 } : made;
      }
      return autoStart(
        reduce(state, {
          type: "PLAYER_JOIN",
          playerId: cmd.playerId,
          name: cmd.name,
          avatarId: cmd.avatarId,
          now: cmd.now,
        }),
        cmd.now,
      );
    }
    case "start":
      if (!mayRun(state, cmd.playerId)) return state;
      return reduce(state, { type: "START_MATCH", now: cmd.now });
    case "intro":
      // Every client reports its title card done. In a party the host's is
      // the one that starts the clock, not whichever of twenty came first.
      if (!mayRun(state, cmd.playerId)) return state;
      return reduce(state, { type: "INTRO_DONE", now: cmd.now });
    case "pin":
      // A party shows no live pins (the lock carries the guess), and twenty
      // players dragging pins would be twenty rooms' worth of traffic.
      if (isParty(state)) return state;
      return reduce(state, {
        type: "PLACE_PIN",
        playerId: cmd.playerId,
        guess: cmd.guess,
        now: cmd.now,
      });
    case "lock": {
      const placed = reduce(state, {
        type: "PLACE_PIN",
        playerId: cmd.playerId,
        guess: cmd.guess,
        now: cmd.now,
      });
      return reduce(placed, { type: "LOCK", playerId: cmd.playerId, now: cmd.now });
    }
    case "continue":
      if (!mayRun(state, cmd.playerId)) return state;
      return reduce(state, { type: "CONTINUE", now: cmd.now });
    case "rematch":
      if (!mayRun(state, cmd.playerId)) return state;
      return autoStart(reduce(state, { type: "REMATCH", seed: cmd.seed, now: cmd.now }), cmd.now);
    case "leave":
      return reduce(state, { type: "PLAYER_LEAVE", playerId: cmd.playerId, now: cmd.now, cause: cmd.cause });
    case "timeout":
      return reduce(state, { type: "TIMEOUT", now: cmd.now });
  }
}

/**
 * Who may start a room, move it to the next place and call a rematch: in a
 * duel either player; in a party only the host, or twenty people would race
 * for the button.
 */
function mayRun(state: MatchState, playerId: string): boolean {
  return !isParty(state) || state.hostId === playerId;
}

/** A duel starts as soon as two players are present. A party waits for its host. */
function autoStart(state: MatchState, now: number): MatchState {
  if (isParty(state)) return state;
  if (state.phase !== "waiting_for_players" && state.phase !== "rematch_pending") return state;
  const connected = state.players.filter((p) => p.connected).length;
  if (connected < 2) return state;
  return reduce(state, { type: "START_MATCH", now });
}

/** What every socket in the room is allowed to see right now. */
export function roomSnapshot(state: MatchState): PublicSnapshot {
  return toPublicSnapshot(state);
}

/**
 * Epoch ms at which a party moves itself on, or null when nothing is waiting:
 * a reveal that has had its time gives way to the next place (or the results),
 * and a title card nobody ended starts the clock. The host can still do
 * either sooner.
 */
export function partyAdvanceMs(state: MatchState): number | null {
  if (!isParty(state)) return null;
  // The host's title card normally starts the clock. If the host drops
  // while it is up, the room must not sit on it for good.
  if (state.phase === "round_intro") return state.lastEventAt + PARTY_INTRO_MAX_SEC * 1000;
  if (!state.revealed || state.revealedAtMs == null) return null;
  const showing =
    state.phase === "round_reveal" || state.phase === "round_expired" || state.phase === "round_results";
  return showing ? state.revealedAtMs + PARTY_ADVANCE_SEC * 1000 : null;
}

/**
 * Epoch ms at which the active round must be force-revealed, or null when no
 * timer is running. The Durable Object arms its alarm from this.
 */
export function roundDeadlineMs(state: MatchState): number | null {
  if (state.roundStartedAtMs == null) return null;
  const ticking =
    state.phase === "round_active" ||
    state.phase === "waiting_for_opponent" ||
    state.phase === "player_locked";
  if (!ticking) return null;
  return state.roundStartedAtMs + (state.durationSec || ROUND_DURATION_SEC) * 1000;
}
