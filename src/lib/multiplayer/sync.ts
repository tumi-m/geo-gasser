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
 * records it leaves out (it joined the page late, or missed a message, or the
 * records it holds are an older room's). The guest then asks the host for a
 * whole one.
 */
export function missesHistory(
  previous: Pick<MatchState, "roundHistory"> & Partial<Pick<MatchState, "hostId" | "epoch">>,
  slim: { historyBase?: number; historyTail?: string; state?: Pick<PublicSnapshot, "epoch"> },
): boolean {
  const base = slim.historyBase ?? 0;
  if (base <= 0) return false;
  if (slim.state && roomOrder(previous, slim.state) > 0) return true;
  if (previous.roundHistory.length < base) return true;
  return slim.historyTail !== undefined && previous.roundHistory[base - 1]?.locationId !== slim.historyTail;
}

/**
 * Which room a snapshot comes from, against the room this page holds: -1 an
 * older one, 1 a newer one, 0 the same, or a page that cannot tell (it holds
 * no room yet, or one side is from before rooms carried an epoch).
 *
 * A host who leaves and comes back to the same code opens a new room under
 * the same id, and its `seq` starts again. The relay still held a minute of
 * the old room's mail, and a guest who read that first went on to drop every
 * snapshot of the new room as old news.
 */
export function roomOrder(
  previous: Partial<Pick<MatchState, "hostId" | "epoch">>,
  incoming: Pick<PublicSnapshot, "epoch">,
): -1 | 0 | 1 {
  if (!previous.hostId || previous.epoch === undefined || incoming.epoch === undefined) return 0;
  return incoming.epoch > previous.epoch ? 1 : incoming.epoch < previous.epoch ? -1 : 0;
}

/**
 * Whether a snapshot moves this page on: anything while it holds no room, a
 * newer room whatever its `seq`, or a later `seq` of the same room.
 */
export function isNews(
  previous: Pick<MatchState, "seq"> & Partial<Pick<MatchState, "hostId" | "epoch">>,
  incoming: Pick<PublicSnapshot, "seq" | "epoch">,
): boolean {
  if (!previous.hostId) return true;
  const room = roomOrder(previous, incoming);
  return room > 0 || (room === 0 && incoming.seq > previous.seq);
}

/**
 * The snapshot a host sends one player, in answer to that player's hello:
 * the public one, with that player's own pin for the current place put back.
 * A guest who reloads after locking holds no pin, and the public snapshot
 * hides every pin until the reveal, so it saw "Locked" over an empty map.
 * Nobody else's pin is ever added.
 */
export function snapshotFor(
  snapshot: PublicSnapshot,
  state: Pick<MatchState, "players">,
  playerId: string,
): PublicSnapshot {
  if (snapshot.revealed) return snapshot;
  const own = state.players.find((p) => p.id === playerId)?.guess;
  if (!own) return snapshot;
  return {
    ...snapshot,
    players: snapshot.players.map((p) => (p.id === playerId ? { ...p, guess: own } : p)),
  };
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
  if (!isNews(previous, incoming)) return withOwnPin(previous, incoming, selfId);
  // A newer room's records are all its own: a slim one cannot be filled in
  // from this page's (missesHistory has the guest ask for a whole one).
  if (historyBase > 0 && roomOrder(previous, incoming) > 0) return previous;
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

/**
 * The host's answer to a hello can carry no news but this player's own pin
 * (snapshotFor): the page may already hold that `seq` from the room's last
 * broadcast. A page with no pin of its own on that place takes it.
 */
function withOwnPin(previous: MatchState, incoming: PublicSnapshot, selfId: string): MatchState {
  if (incoming.revealed || roomOrder(previous, incoming) !== 0) return previous;
  if (!matchesQuestion(previous, incoming)) return previous;
  const own = incoming.players.find((p) => p.id === selfId)?.guess;
  const mine = previous.players.find((p) => p.id === selfId);
  if (!own || !mine || mine.guess) return previous;
  return { ...previous, players: previous.players.map((p) => (p === mine ? { ...p, guess: own } : p)) };
}

export function matchesQuestion(state: Pick<MatchState, "roundStartedAtMs" | "questionIndex">, message: {roundStartedAtMs?: number; questionIndex: number}): boolean {
  return state.roundStartedAtMs === message.roundStartedAtMs && state.questionIndex === message.questionIndex;
}
