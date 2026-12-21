import { PARTY_MAX_PLAYERS } from "../game/rules.ts";
import type { MatchState, PublicSnapshot } from "../game/types.ts";

type Question = { roundStartedAtMs?: number; questionIndex: number };
export type WireMessage =
  | { t: "hello"; peerId: string; name: string; avatarId?: string }
  | {
      t: "snapshot";
      state: PublicSnapshot;
      sentAt: number;
      /** A slim snapshot (sync.ts): its round records start at this index… */
      historyBase?: number;
      /** …and this is the place of the last record it leaves out. */
      historyTail?: string;
    }
  /** The host is alive and its last snapshot was number `seq` (party rooms). */
  | { t: "beat"; seq: number; sentAt: number }
  /** A party player leaving on purpose (a guest), or its host closing the room. */
  | { t: "bye" }
  | ({ t: "pin"; lat: number; lng: number } & Question)
  /**
   * A guest's lock. `lockedAt` is when Lock was pressed, in the host's clock
   * (the guest's own clock plus its offset): the host times the lock by it,
   * not by when the message happened to arrive (sync.ts lockTime).
   */
  | ({ t: "lock"; lat: number; lng: number; lockedAt?: number } & Question)
  /** A guest has this place's scene on screen; the host's title card waits for it. */
  | ({ t: "scene-ready"; src: string } & Question)
  | ({ t: "continue" | "intro-done" | "reveal-done" | "start" | "handoff" } & Question)
  | ({ t: "rematch"; nextSeed: number } & Question);

const phases = new Set(["lobby", "waiting_for_players", "match_starting", "round_intro", "round_active", "player_locked", "waiting_for_opponent", "round_expired", "round_reveal", "round_results", "next_round", "final_reveal", "match_complete", "rematch_pending"]);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
export function isWireMessage(value: unknown): value is WireMessage {
  if (!record(value)) return false;
  if (value.t === "hello") return typeof value.peerId === "string" && typeof value.name === "string" && value.name.length <= 64 && (value.avatarId === undefined || typeof value.avatarId === "string");
  if (value.t === "bye") return true;
  if (value.t === "beat") return finite(value.sentAt) && finite(value.seq) && Number.isInteger(value.seq) && value.seq >= 0;
  if (value.t === "snapshot") {
    const s = value.state;
    if (value.historyBase !== undefined && !(finite(value.historyBase) && Number.isInteger(value.historyBase) && value.historyBase >= 0)) return false;
    if (value.historyTail !== undefined && typeof value.historyTail !== "string") return false;
    return finite(value.sentAt) && record(s) && finite(s.seq) && Number.isInteger(s.seq) && s.seq >= 0 && (s.epoch === undefined || finite(s.epoch)) &&
      typeof s.hostId === "string" && (s.seed === undefined || finite(s.seed)) && finite(s.questionIndex) && finite(s.roundIndex) &&
      typeof s.phase === "string" && phases.has(s.phase) && finite(s.durationSec) && s.durationSec > 0 &&
      finite(s.totalQuestions) && Array.isArray(s.locationIds) && s.locationIds.length <= 100 && s.locationIds.every(id => typeof id === "string") &&
      Array.isArray(s.players) && s.players.length <= PARTY_MAX_PLAYERS && s.players.every(p => record(p) && typeof p.id === "string" && typeof p.name === "string" && finite(p.totalScore) && typeof p.locked === "boolean") &&
      Array.isArray(s.roundHistory) && s.roundHistory.length <= 100 && Array.isArray(s.envIds) && Array.isArray(s.winnerIds) && record(s.atlas) && Array.isArray(s.atlas.nations);
  }
  if ((value.roundStartedAtMs !== undefined && !finite(value.roundStartedAtMs)) || !finite(value.questionIndex) || !Number.isInteger(value.questionIndex) || value.questionIndex < 0) return false;
  if (value.t === "lock" && value.lockedAt !== undefined && !finite(value.lockedAt)) return false;
  if (value.t === "pin" || value.t === "lock") return finite(value.lat) && Math.abs(value.lat) <= 90 && finite(value.lng) && Math.abs(value.lng) <= 180;
  if (value.t === "scene-ready") return typeof value.src === "string" && value.src.length <= 2048;
  if (value.t === "rematch") return finite(value.nextSeed) && Number.isInteger(value.nextSeed);
  return ["continue", "intro-done", "reveal-done", "start", "handoff"].includes(String(value.t));
}
export function sanitizeName(raw: string): string {
  return raw.replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 24) || "Traveler";
}
export function makeRoomCode(): string {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const random = crypto.getRandomValues(new Uint8Array(6));
  return [...random].map(n => alphabet[n % alphabet.length]).join("");
}
/** A room link anywhere in pasted text: /duel/CODE or /party/CODE at the end of a URL. */
const ROOM_LINK = /\/(DUEL|PARTY)\/([A-Z0-9]{6})(?:[/?#].*)?$/;
/**
 * The room code in whatever was typed or pasted: a whole invite link, a code
 * with stray spaces or a dash from a chat message, or lower case. Cleaned
 * before it is cut to six, so a paste never loses its last character.
 */
export function roomCodeFrom(text: string): string {
  const clean = text.trim().toUpperCase();
  const link = ROOM_LINK.exec(clean);
  if (link) return link[2];
  const chars = clean.replace(/[^A-Z0-9]/g, "");
  if (chars.length <= 6) return chars;
  // A sentence from a share sheet ("Join my Atlas Duel party: K7QW3N"): the
  // code is the six-character word, the last one with a digit if several.
  const words = clean.match(/(?<![A-Z0-9])[A-Z0-9]{6}(?![A-Z0-9])/g) ?? [];
  return [...words].reverse().find((w) => /\d/.test(w)) ?? words.at(-1) ?? chars.slice(0, 6);
}
/** Which kind of room a pasted link is for, or null for a bare code. */
export function roomKindFrom(text: string): "duel" | "party" | null {
  const link = ROOM_LINK.exec(text.trim().toUpperCase());
  return link ? (link[1] === "DUEL" ? "duel" : "party") : null;
}
/** Set by a lobby when someone joins with a typed code, so the room can say when nobody is there. */
export const JOINED_BY_CODE_KEY = "atlas-joined-by-code";
export function isHost(selfId: string, state: MatchState | PublicSnapshot): boolean { return state.hostId === selfId; }
