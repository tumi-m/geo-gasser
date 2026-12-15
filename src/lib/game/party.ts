import { rankPlayers, tieBreakKm } from "./scoring.ts";
import type { PlayerState } from "./types.ts";

/**
 * Party rooms: where everyone stands. One row per player, ranked the way the
 * match is decided (points, then the shorter total distance, then the faster
 * total time; players who left rank below those still here), with this
 * round's points and how far each player moved.
 */

export interface Standing {
  id: string;
  name: string;
  avatarId: string;
  /** Still at the party (once it is over: was there when it ended). */
  connected: boolean;
  locked: boolean;
  /** Match total, this round included once it is revealed. */
  total: number;
  /** Points scored on the place just revealed (0 before a reveal). */
  round: number;
  /** 1-based place in the match; players level on everything share one. */
  rank: number;
  /** 1-based place on the round just revealed; 0 before a reveal. */
  roundRank: number;
  /** Places gained since before this round (positive = moved up). */
  moved: number;
}

type Rankable = Pick<
  PlayerState,
  "id" | "name" | "avatarId" | "connected" | "locked" | "totalScore" | "totalDistanceKm" | "totalResponseMs"
> & { roundScore?: PlayerState["roundScore"]; out?: boolean };

/** Gone from the party: as recorded when the match ended, else as things stand. */
const gone = (p: Rankable) => p.out ?? !p.connected;

/**
 * The table after the place on screen. `revealed` says whether the players'
 * round scores are final (they are hidden, and zero here, until then).
 */
export function partyStandings(players: readonly Rankable[], revealed: boolean): Standing[] {
  // Players still at the party rank ahead of those who left: a place on the
  // table is for someone who is there to take it.
  const now = [
    ...rankPlayers(players.filter((p) => !gone(p)).map((p) => ({ ...p }))).ranking,
    ...rankPlayers(players.filter(gone).map((p) => ({ ...p }))).ranking,
  ].map((p) => p.id);
  const order = now.map((id) => players.find((p) => p.id === id)!);
  // Level on points, distance and time (two players who never answered, say)
  // is a shared place, as it is a shared win.
  const level = (a: Rankable, b: Rankable) =>
    gone(a) === gone(b) &&
    a.totalScore === b.totalScore &&
    a.totalDistanceKm === b.totalDistanceKm &&
    a.totalResponseMs === b.totalResponseMs;
  const ranks: number[] = [];
  order.forEach((p, i) => {
    ranks.push(i > 0 && level(order[i - 1], p) ? ranks[i - 1] : i + 1);
  });
  const roundOf = (p: Rankable) => (revealed ? Math.max(0, p.roundScore?.roundScore ?? 0) : 0);
  // Before this round: the same table on the totals without it (points,
  // distance and time, each less this round's share), present players
  // first. Ranking leavers last on both sides keeps a departure from moving
  // anyone: the arrows are for play, and they stay level once it is over.
  const prior = (p: Rankable) => {
    const r = revealed ? p.roundScore : undefined;
    return r
      ? {
          ...p,
          totalScore: p.totalScore - r.roundScore,
          totalDistanceKm: p.totalDistanceKm - tieBreakKm(r),
          totalResponseMs: p.totalResponseMs - r.responseMs,
        }
      : { ...p };
  };
  // Players level before the round keep the order they have now, so they
  // show no move (on the first place, everyone was level on nothing).
  // Distances come back by subtraction, so rounding noise is not a lead.
  const apart = (x: number) => (Math.abs(x) < 1e-6 ? 0 : x);
  const before = players
    .map(prior)
    .sort(
      (a, b) =>
        Number(gone(a)) - Number(gone(b)) ||
        b.totalScore - a.totalScore ||
        apart(a.totalDistanceKm - b.totalDistanceKm) ||
        a.totalResponseMs - b.totalResponseMs ||
        now.indexOf(a.id) - now.indexOf(b.id),
    )
    .map((p) => p.id);
  const byRound = [...players]
    .sort((a, b) => {
      const diff = roundOf(b) - roundOf(a);
      return diff !== 0 ? diff : now.indexOf(a.id) - now.indexOf(b.id);
    })
    .map((p) => p.id);
  // Level on the round's points is a shared place on the round: a dead heat
  // has no second, and everyone on +0 is in the same spot.
  const roundRanks = new Map<string, number>();
  byRound.forEach((id, i) => {
    const prev = i > 0 ? byRound[i - 1] : undefined;
    const p = players.find((x) => x.id === id)!;
    const q = prev ? players.find((x) => x.id === prev)! : undefined;
    roundRanks.set(id, q && roundOf(q) === roundOf(p) ? roundRanks.get(prev!)! : i + 1);
  });
  return order.map((p, i) => {
    const id = p.id;
    return {
      id,
      name: p.name,
      avatarId: p.avatarId,
      connected: !gone(p),
      locked: p.locked,
      total: p.totalScore,
      round: roundOf(p),
      rank: ranks[i],
      roundRank: revealed ? roundRanks.get(id)! : 0,
      moved: revealed ? before.indexOf(id) - i : 0,
    };
  });
}

/** "1st", "2nd", "3rd", "4th" … "11th", "21st". */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  const last = n % 10;
  return `${n}${last === 1 ? "st" : last === 2 ? "nd" : last === 3 ? "rd" : "th"}`;
}

/**
 * "2nd this round", said under a player's round points. Only to someone who
 * scored on the round (a room where nobody scored would tell everyone they
 * came first), and only in a room big enough for a place to say something.
 */
export function roundPlaceNote(row: Pick<Standing, "round" | "roundRank">, players: number): string {
  return row.round > 0 && row.roundRank > 0 && players > 3 ? `${ordinal(row.roundRank)} this round` : "";
}

/** How many of the players still here have locked in, for "7 of 12 locked". */
export function lockedCount(players: readonly Pick<PlayerState, "connected" | "locked">[]): {
  locked: number;
  of: number;
} {
  const here = players.filter((p) => p.connected);
  return { locked: here.filter((p) => p.locked).length, of: here.length };
}
