import type { MatchState, PlayerState, PublicSnapshot } from "../game/types.ts";

/**
 * A party's snapshot with only its newest round record. Twenty players'
 * guesses for every round so far would otherwise ride on every message; a
 * guest already holds the earlier records and keeps them (mergeHostSnapshot).
 * `historyTail` names the last record left out, so a guest can tell its
 * earlier records belong to this match.
 */
export function slimSnapshot(snapshot: PublicSnapshot): {
  state: PublicSnapshot;
  historyBase: number;
  historyTail?: string;
} {
  const base = Math.max(0, snapshot.roundHistory.length - 1);
  return {
    state: base > 0 ? { ...snapshot, roundHistory: snapshot.roundHistory.slice(base) } : snapshot,
    historyBase: base,
    historyTail: base > 0 ? snapshot.roundHistory[base - 1].locationId : undefined,
  };
}

/**
 * True when a slim snapshot cannot be applied: this guest does not hold the
 * records it leaves out (it joined the page late, or missed a message). The
 * guest then asks the host for a whole one.
 */
export function missesHistory(
  previous: Pick<MatchState, "roundHistory">,
  slim: { historyBase?: number; historyTail?: string },
): boolean {
  const base = slim.historyBase ?? 0;
  if (base <= 0) return false;
  if (previous.roundHistory.length < base) return true;
  return slim.historyTail !== undefined && previous.roundHistory[base - 1]?.locationId !== slim.historyTail;
}

/**
 * Only host revisions order the game. Local pins never advance this counter.
 * `historyBase` is set for a slim snapshot: its records start at that index,
 * and the guest's own earlier ones are kept.
 */
export function mergeHostSnapshot(
  previous: MatchState,
  incoming: PublicSnapshot,
  selfId: string,
  historyBase = 0,
): MatchState {
  // A room keeps its host, except a party on the match server, whose host
  // hands the room on when they leave (machine.ts PLAYER_LEAVE). The P2P
  // handler has already checked who sent this before it gets here.
  if (previous.hostId && incoming.hostId !== previous.hostId && !incoming.party) return previous;
  if (previous.hostId && incoming.seq <= previous.seq) return previous;
  const sameQuestion = previous.roundStartedAtMs === incoming.roundStartedAtMs && previous.questionIndex === incoming.questionIndex;
  const mine = sameQuestion ? previous.players.find(p => p.id === selfId) : undefined;
  return {
    ...incoming,
    roundHistory:
      historyBase > 0
        ? [...previous.roundHistory.slice(0, historyBase), ...incoming.roundHistory]
        : incoming.roundHistory,
    seed: incoming.seed ?? 0,
    lastEventAt: 0,
    duelKind: "online",
    players: incoming.players.map(p => p.id === selfId && mine && !incoming.revealed
      ? { ...p, guess: mine.guess ?? p.guess }
      : p),
  };
}

export function matchesQuestion(state: Pick<MatchState, "roundStartedAtMs" | "questionIndex">, message: {roundStartedAtMs?: number; questionIndex: number}): boolean {
  return state.roundStartedAtMs === message.roundStartedAtMs && state.questionIndex === message.questionIndex;
}

/**
 * When a guest's lock counts, in the host's clock. The guest says when its
 * player pressed Lock (`lockedAt`, its own clock plus its offset to the
 * host's). Stamped on arrival, a lock that waited out the relay's poll or a
 * host whose phone had frozen was charged that wait: a lock pressed 7 s into
 * a round once scored as 22 s, or was thrown away as too late. Peer-to-peer
 * rooms trust their players (the host runs the match), so the guest's time
 * is taken, kept within the round so far: never before the clock started,
 * never later than the host heard it. A lock that says nothing is timed by
 * its arrival, as before.
 */
export function lockTime(roundStartedAtMs: number | undefined, lockedAt: unknown, receivedAt: number): number {
  if (roundStartedAtMs == null || typeof lockedAt !== "number" || !Number.isFinite(lockedAt)) return receivedAt;
  return Math.min(Math.max(lockedAt, roundStartedAtMs), receivedAt);
}

/** How long a guest keeps a reading of its host's clock (readHostClock). */
export const CLOCK_WINDOW_MS = 20_000;

export type ClockReading = { offset: number; at: number };

/**
 * A guest's best reading of how far its host's clock is ahead of its own.
 * Every message from the host says when it was sent and arrives after its
 * trip, so each one reads the host's clock as behind by that trip. Relay
 * mail can take two seconds, and locks timed by the latest reading were
 * credited with up to 1.3 s the player never had. The quickest recent trip
 * is the truest: the largest reading of the last 20 s is kept, and older
 * ones go, so a host whose clock is set right is followed.
 */
export function readHostClock(
  readings: readonly ClockReading[],
  sentAt: number,
  now: number,
): { readings: ClockReading[]; offset: number } {
  const kept = [...readings.filter((r) => now - r.at < CLOCK_WINDOW_MS), { offset: sentAt - now, at: now }];
  return { readings: kept, offset: Math.max(...kept.map((r) => r.offset)) };
}

/**
 * How long a peer-to-peer host holds a round at zero while a lock may still
 * be on its way. Relay mail waits for the host's next poll (up to 2 s), so a
 * lock pressed in the last second could land after the host had already
 * called time.
 */
export const LATE_LOCK_GRACE_MS = 1500;

/**
 * Whether the host should wait before calling time: someone else who is
 * still in the room has not locked, so their lock could be in flight. With
 * every rival locked (or gone) the round ends on the second, as it always did.
 */
export function awaitsLateLock(
  state: { players: readonly Pick<PlayerState, "id" | "kind" | "connected" | "locked">[] },
  selfId: string,
): boolean {
  return state.players.some((p) => p.id !== selfId && p.kind === "human" && p.connected && !p.locked);
}

/**
 * The players a host's title card still waits for: everyone else in the room
 * whose page has not said this place's scene is on screen. A phone on a slow
 * link took 7 to 19 s to show a photo, and the clock had long started for it.
 * The card waits at most its usual 8 s, so a page that never says costs no
 * more than that.
 */
export function scenesPending(
  players: readonly Pick<PlayerState, "id" | "kind" | "connected">[],
  selfId: string,
  ready: readonly string[],
): string[] {
  return players
    .filter((p) => p.id !== selfId && p.kind === "human" && p.connected && !ready.includes(p.id))
    .map((p) => p.id);
}
