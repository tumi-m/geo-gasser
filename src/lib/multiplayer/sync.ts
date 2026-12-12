import type { MatchState, PublicSnapshot } from "../game/types.ts";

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
