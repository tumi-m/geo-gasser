import type { MatchState } from "./types.ts";

/**
 * A finished online match comes back after a reload: the host restores its
 * saved room and a guest gets the host's snapshot (or the server's welcome).
 * Its result was recorded again on every reload, so one win could earn a
 * hat-trick. The tab remembers which matches it has counted.
 */
export type RecordStorage = Pick<Storage, "getItem" | "setItem">;

const KEY = "atlas-recorded-matches";
/** Enough for a long evening of rematches in one tab. */
const KEEP = 20;

/**
 * Names one match. Guests never learn the seed, but every match deals its own
 * places, so the room, its host and the places played tell matches apart,
 * rematches in the same room included.
 */
export function matchRecordKey(state: Pick<MatchState, "roomCode" | "hostId" | "roundHistory">): string {
  return [state.roomCode ?? "", state.hostId, ...state.roundHistory.map((r) => r.locationId)].join(":");
}

/**
 * True the first time a match is offered, and remembers it; false after.
 * Without storage every offer is the first (there is nothing to remember with).
 */
export function firstRecordOf(storage: RecordStorage | undefined, key: string): boolean {
  let seen: string[] = [];
  try {
    const raw = storage?.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) seen = parsed.filter((k): k is string => typeof k === "string");
  } catch {
    /* A corrupt list is an empty one. */
  }
  if (seen.includes(key)) return false;
  try {
    storage?.setItem(KEY, JSON.stringify([...seen, key].slice(-KEEP)));
  } catch {
    /* Storage is optional. */
  }
  return true;
}

/**
 * A match that ended before any place was played (a rival gone before the
 * first reveal) has no result to record: no game, no win, no XP.
 */
export function anyPlacePlayed(state: Pick<MatchState, "roundHistory">): boolean {
  return state.roundHistory.length > 0;
}

/**
 * The player who forfeited a duel keeps no record of it. The leave prompt
 * tells a leaver the match will not count, yet one who came back by the room
 * link was shown the forfeit and given the defeat, its XP and medals. A
 * player whose connection dropped for good did not choose to go, and is not
 * handed a defeat for it either. Whoever stayed keeps their result.
 */
export function forfeited(state: Pick<MatchState, "forfeitBy">, seatId: string): boolean {
  return Boolean(state.forfeitBy) && state.forfeitBy === seatId;
}

/**
 * Whose result this device's stats keep, or null for none. Pass and play
 * shares one device between two people and sets no records. The seat on
 * screen at its end is always player two's, so recording that seat gave the
 * owner player two's win, best and closest guess.
 */
export function statsSeatOf(state: Pick<MatchState, "duelKind" | "players">, selfId: string): string | null {
  if (state.duelKind === "hotseat") return null;
  return (state.players.find((p) => p.id === selfId) ?? state.players[0])?.id ?? selfId;
}

/**
 * The fastest guess within 5 km, in milliseconds, or null for none. A round
 * missed on the clock has no distance: Infinity on the host, but null once it
 * has crossed the wire as JSON, and null is "less than" 5.
 */
export function fastestAccurate(
  scores: readonly ({ distanceKm: number | null; responseMs: number } | undefined)[],
): number | null {
  const times = scores.flatMap((s) =>
    s && typeof s.distanceKm === "number" && s.distanceKm <= 5 ? [s.responseMs] : [],
  );
  return times.length ? Math.min(...times) : null;
}
