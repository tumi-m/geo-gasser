import { formatMiss } from "./cosmos.ts";
import { feedbackHeadline, ROUND_MAX } from "./scoring.ts";
import type { MatchState, PlayerState, RoundScore } from "./types.ts";

export interface VerdictRow {
  id: string;
  name: string;
  avatarId: string;
  /** Points scored this round. */
  round: number;
  /** Match total before this round, and after it. */
  before: number;
  total: number;
  /**
   * This round's points as a share of the best round score shown (0–1); a
   * solo round has no one to race, so its share is of the round's maximum.
   */
  share: number;
  /** How far off this player was, as the reveal writes it; absent before a score. */
  miss?: string;
}

export interface RoundVerdict {
  rows: VerdictRow[];
  /** Who took this round; null for a solo round or a dead heat. */
  winnerId: string | null;
  tie: boolean;
  /** Who leads the match after this round; null when level. */
  leaderId: string | null;
  lead: number;
}

/**
 * Who won the round and how the match stands, for the reveal. `selfId` goes
 * first so each player reads their own row on top.
 */
export function roundVerdict(players: readonly PlayerState[], selfId?: string): RoundVerdict {
  const ordered = [...players].sort((a, b) => Number(b.id === selfId) - Number(a.id === selfId));
  // Against the best row shown, a lone row was always a full bar: +301 drew
  // the same bar as +5,000.
  const best =
    ordered.length < 2 ? ROUND_MAX : Math.max(1, ...ordered.map((p) => p.roundScore?.roundScore ?? 0));
  const rows = ordered.map((p) => {
    const round = Math.max(0, p.roundScore?.roundScore ?? 0);
    return {
      id: p.id,
      name: p.name,
      avatarId: p.avatarId,
      round,
      before: Math.max(0, p.totalScore - round),
      total: p.totalScore,
      share: Math.min(1, round / best),
      miss: p.roundScore ? missLabel(p.roundScore) : undefined,
    };
  });
  if (rows.length < 2) return { rows, winnerId: null, tie: false, leaderId: null, lead: 0 };

  const byRound = [...rows].sort((a, b) => b.round - a.round);
  const tie = byRound[0].round === byRound[1].round;
  const byTotal = [...rows].sort((a, b) => b.total - a.total);
  const lead = byTotal[0].total - byTotal[1].total;
  return {
    rows,
    winnerId: tie ? null : byRound[0].id,
    tie,
    leaderId: lead > 0 ? byTotal[0].id : null,
    lead,
  };
}

/**
 * Whose row the round's verdict lists first. Online each player reads their
 * own on top. In pass and play the card's large figures already belong to
 * the player holding the phone, so the other player's row leads: on a phone
 * it sat under the card's fold, and player one's distance showed nowhere
 * without a scroll.
 */
export function verdictFirstId(youId: string, otherId: string | undefined, passAndPlay: boolean): string {
  return passAndPlay && otherId ? otherId : youId;
}

/** A round's distance as the reveal writes it, or "No pin". */
export function missLabel(score: Pick<RoundScore, "distanceKm" | "decades">): string {
  return Number.isFinite(score.distanceKm) ? formatMiss(score) : "No pin";
}

/**
 * The reveal card's headline. In pass and play the card shows one player's
 * result on a screen both are looking at, so it names whose it is.
 */
export function revealHeadline(
  score: Pick<RoundScore, "distanceKm" | "feedback" | "decades">,
  opts: { timedOut?: boolean; name?: string } = {},
): string {
  const verdict = !Number.isFinite(score.distanceKm)
    ? "TIME’S UP"
    : opts.timedOut
      ? `${feedbackHeadline(score)} · TIMED OUT`
      : feedbackHeadline(score);
  return opts.name ? `${opts.name.toLocaleUpperCase()} · ${verdict}` : verdict;
}

/**
 * Whether a reveal card tells its player they ran out of time: only a player
 * who never locked. A round the clock ended is not enough on its own, or the
 * player who locked in time read "TIMED OUT" because their rival had not.
 */
export function ranOutOfTime(
  state: Pick<MatchState, "phase">,
  player: Pick<PlayerState, "locked"> | undefined,
): boolean {
  return state.phase === "round_expired" && !player?.locked;
}

/**
 * A duel forfeited before its first place was played. Nobody won it: the
 * results show no winner, and nothing is recorded (match-record.ts).
 */
export function noContest(state: Pick<MatchState, "forfeitBy"> & Partial<Pick<MatchState, "roundHistory">>): boolean {
  return Boolean(state.forfeitBy) && (state.roundHistory?.length ?? 0) === 0;
}

/**
 * The results line for a duel won by forfeit, or null when nobody left. The
 * usual line ("won by 406 points") read as a points win even when the winner
 * trailed by 406. A rival whose connection dropped and never came back is
 * not said to have left: they did not choose to.
 */
export function forfeitNote(
  state: Pick<MatchState, "forfeitBy" | "players" | "winnerIds"> &
    Partial<Pick<MatchState, "forfeitCause" | "roundHistory">>,
): string | null {
  if (!state.forfeitBy) return null;
  const leaver = state.players.find((p) => p.id === state.forfeitBy)?.name ?? "Your rival";
  const went = state.forfeitCause === "dropped" ? `${leaver} lost connection` : `${leaver} left`;
  if (state.roundHistory && noContest(state)) return `${went} before the first place was played`;
  const winner = state.players.find((p) => p.id === state.winnerIds[0])?.name;
  if (state.forfeitCause === "dropped") return winner ? `${went} · ${winner} wins by forfeit` : went;
  return winner ? `${went} the match · ${winner} wins by forfeit` : `${went} the match`;
}
