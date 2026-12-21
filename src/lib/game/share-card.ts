import { atlasLabel } from "./atlas.ts";
import { formatDistance } from "./geo.ts";
import { ordinal, partyStandings } from "./party.ts";
import { isParty } from "./rules.ts";
import { roundStars } from "./round-summary.ts";
import { duelOutcomeLine } from "./results-copy.ts";
import { ROUND_MAX } from "./scoring.ts";
import { MATCH_LENGTH_NAME } from "./timer.ts";
import type { MatchState } from "./types.ts";
import { noContest } from "./verdict.ts";

/**
 * A spoiler-free result to paste in a chat: one square per question, coloured
 * by how close you came, then the score line and a link back to the game.
 */

const PER_LINE = 10;

export type ScoreTier = "great" | "good" | "fair" | "miss";

/** How a question went, by its share of the maximum; the share card and the results map agree. */
export function scoreTier(score: number | undefined): ScoreTier {
  if (!score || score <= 0) return "miss";
  const share = score / ROUND_MAX;
  if (share >= 0.75) return "great";
  if (share >= 0.4) return "good";
  return "fair";
}

const MARK: Record<ScoreTier, string> = { great: "🟩", good: "🟨", fair: "🟧", miss: "⬛" };

export function scoreMark(score: number | undefined): string {
  return MARK[scoreTier(score)];
}

export function shareCard(
  state: Pick<MatchState, "mode" | "atlas" | "players" | "roundHistory"> & Partial<Pick<MatchState, "party">>,
  selfId: string,
  url?: string,
): string {
  const you = state.players.find((p) => p.id === selfId);
  const other = state.players.find((p) => p.id !== selfId);
  const marks = state.roundHistory.map((r) => scoreMark(r.guesses[selfId]?.score.roundScore));
  const lines: string[] = [];
  for (let i = 0; i < marks.length; i += PER_LINE)
    lines.push(marks.slice(i, i + PER_LINE).join(""));

  const total = (you?.totalScore ?? 0).toLocaleString("en-US");
  let score: string;
  if (isParty(state)) {
    // A party is a table, not a rival: where you came, out of how many.
    const place = partyStandings(state.players, true).find((row) => row.id === selfId)?.rank;
    score = place
      ? `${ordinal(place)} of ${state.players.length} · ${total} pts`
      : `${total} pts`;
  } else if (state.mode === "duel" && other) {
    const them = other.totalScore.toLocaleString("en-US");
    score = `${you?.name ?? "Me"} ${total} · ${other.name} ${them}`;
  } else {
    const closest = Math.min(
      ...state.roundHistory
        .filter((r) => !r.cosmos)
        .map((r) => r.guesses[selfId]?.score.distanceKm ?? Infinity),
    );
    score = Number.isFinite(closest)
      ? `${total} pts · closest ${formatDistance(closest)}`
      : `${total} pts`;
  }
  return [`Atlas Duel · ${atlasLabel(state.atlas)}`, ...lines, score, url]
    .filter(Boolean)
    .join("\n");
}

/**
 * What the share picture shows, worked out apart from the drawing so it can
 * be tested: the same facts as the text card (a square per question, the
 * score line), never a place, a country or a map.
 */
export interface ShareImageModel {
  kind: "solo" | "streak" | "duel" | "party";
  /** "South Africa × Netherlands · Escape". */
  subtitle: string;
  tiers: ScoreTier[];
  /** Your points. */
  total: number;
  /** The most the match could score. */
  max: number;
  stars: number;
  /** Solo: your closest guess on Earth, in km. */
  closestKm: number | null;
  /** Country Streak: the run. */
  run?: number;
  duel?: {
    you: { name: string; total: number };
    rival: { name: string; total: number };
    winner: "you" | "rival" | null;
    /** What decided it, as the results screen words it; null for a draw. */
    line: string | null;
  };
  party?: { place: number; of: number };
}

export function shareImageModel(
  state: Pick<MatchState, "mode" | "atlas" | "players" | "roundHistory" | "winnerIds"> &
    Partial<Pick<MatchState, "party" | "streak" | "matchLength" | "forfeitBy" | "forfeitCause" | "duelRule">>,
  selfId: string,
): ShareImageModel {
  const you = state.players.find((p) => p.id === selfId);
  const other = state.players.find((p) => p.id !== selfId);
  const places = state.roundHistory.length;
  const total = you?.totalScore ?? 0;
  const max = places * ROUND_MAX;
  const tiers = state.roundHistory.map((r) => scoreTier(r.guesses[selfId]?.score.roundScore));
  const earth = state.roundHistory
    .filter((r) => !r.cosmos)
    .map((r) => r.guesses[selfId]?.score.distanceKm ?? Infinity);
  const closest = earth.length ? Math.min(...earth) : Infinity;
  const length = state.matchLength && !state.streak ? MATCH_LENGTH_NAME[state.matchLength] : state.streak ? "Country Streak" : "";
  const base = {
    subtitle: [atlasLabel(state.atlas), length].filter(Boolean).join(" · "),
    tiers,
    total,
    max,
    stars: places ? roundStars(total / places) : 0,
    closestKm: Number.isFinite(closest) ? closest : null,
  };
  if (isParty(state)) {
    const place = partyStandings(state.players, true).find((row) => row.id === selfId)?.rank ?? state.players.length;
    return { ...base, kind: "party", party: { place, of: state.players.length } };
  }
  if (state.mode === "duel" && other) {
    // A rival gone before the first place leaves nobody a winner.
    const shared = state.winnerIds.length !== 1 || noContest(state);
    return {
      ...base,
      kind: "duel",
      duel: {
        you: { name: you?.name ?? "You", total },
        rival: { name: other.name, total: other.totalScore },
        winner: shared ? null : state.winnerIds[0] === selfId ? "you" : "rival",
        line: duelOutcomeLine(state),
      },
    };
  }
  if (state.streak) {
    let run = 0;
    for (const r of state.roundHistory) {
      if (!r.streak) continue;
      if (r.streak.correct) run += 1;
      else break;
    }
    return { ...base, kind: "streak", run };
  }
  return { ...base, kind: "solo" };
}

/** The share picture in words, for its alt text and for anyone who cannot see it. */
export function shareImageAlt(m: ShareImageModel): string {
  const parts: string[] = [`Atlas Duel result card. ${m.subtitle}.`];
  if (m.kind === "duel" && m.duel) {
    parts.push(
      `${m.duel.you.name} ${m.duel.you.total.toLocaleString()}, ${m.duel.rival.name} ${m.duel.rival.total.toLocaleString()}.`,
    );
    if (m.duel.line) parts.push(`${m.duel.line}.`);
    else if (m.duel.winner) parts.push(`${m.duel.winner === "you" ? m.duel.you.name : m.duel.rival.name} won.`);
    else parts.push("A draw.");
  } else if (m.kind === "party" && m.party) {
    parts.push(`${ordinal(m.party.place)} of ${m.party.of}, ${m.total.toLocaleString()} points.`);
  } else if (m.kind === "streak") {
    parts.push(`${m.run ?? 0} ${m.run === 1 ? "country" : "countries"} in a row.`);
  } else {
    parts.push(`${m.total.toLocaleString()} of ${m.max.toLocaleString()} points, ${m.stars} of 3 stars.`);
  }
  const count = (t: ScoreTier) => m.tiers.filter((x) => x === t).length;
  const said = [
    count("great") && `${count("great")} great`,
    count("good") && `${count("good")} good`,
    count("fair") && `${count("fair")} fair`,
    count("miss") && `${count("miss")} missed`,
  ].filter(Boolean);
  if (m.tiers.length) parts.push(`${m.tiers.length} ${m.tiers.length === 1 ? "place" : "places"}: ${said.join(", ")}.`);
  return parts.join(" ");
}
