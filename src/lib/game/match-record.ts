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
