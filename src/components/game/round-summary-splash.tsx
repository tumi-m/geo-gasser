import {
  audio,
  calloutLabel,
  duelTone,
  getLocation,
  roundStars,
  roundSummary,
  starTone,
  toneCelebrates,
  type PlayerState,
  type RoundMoment,
  type RoundRecord,
  type RoundTone,
  ROUND_MAX,
} from "@/lib/game";
import { PlayerAvatar } from "./player-avatar";
import { Sparks } from "./round-splash";
import { useSplashTimeline } from "./use-splash-timeline";
import { useCountUp } from "./use-count-up";
import { CalloutStamps, CrownDrop, RoundTally, WinBanner, WinFx } from "./winner-moment";
import { cn } from "@/lib/utils";

/**
 * The end of a multi-question round (Quick is one round of ten). Every
 * question lights up in turn — who took it, or how you scored — while the
 * round totals roll up; then the winner moment: their name slams in, a crown
 * drops onto their avatar and confetti fires (winner-moment.tsx). Solo
 * rounds earn up to three stars.
 */

const T_PIPS = 300;
const PIP_STEP = 110;
const HOLD = 3200;

export function RoundSummarySplash({
  history,
  players,
  selfId,
  roundIndex,
  totalRounds,
  markSelf = true,
  reducedMotion,
  onDone,
  moment,
}: {
  /** Rounds won so far, and the round's moments to call out. */
  moment?: RoundMoment;
  history: RoundRecord[];
  players: PlayerState[];
  selfId: string;
  roundIndex: number;
  totalRounds: number;
  markSelf?: boolean;
  reducedMotion?: boolean;
  onDone: () => void;
}) {
  const reduced = Boolean(reducedMotion);
  const s = roundSummary(history, players, roundIndex, selfId);
  const duel = s.rows.length > 1;
  const count = s.pips.length;
  const countMs = Math.max(600, count * PIP_STEP);
  const crownAt = T_PIPS + countMs + 150;
  const youWon = duel ? s.winnerId === selfId : true;
  const stage = useSplashTimeline(
    crownAt,
    crownAt + HOLD,
    () => {
      if (duel && !s.winnerId) return;
      audio.play(youWon ? "roundWin" : "roundLose");
    },
    onDone,
  );
  const crowned = stage === "crown" || stage === "leave";
  const which = totalRounds > 1 ? `round ${roundIndex + 1}` : "the round";
  const kicker = totalRounds > 1 ? `Round ${roundIndex + 1} complete` : "Round complete";

  const winner = s.rows.find((r) => r.id === s.winnerId);
  const loser = s.rows.find((r) => r.id !== s.winnerId);
  const best = s.best;
  const bestPlace = best ? getLocation(best.locationId)?.title : undefined;
  const winnerIndex = s.rows.findIndex((r) => r.id === s.winnerId);
  const winColour = winnerIndex === 1 ? "var(--color-rival)" : "var(--color-accent)";
  const youWin = duel && markSelf && s.winnerId === selfId;
  const stars = duel ? undefined : roundStars((s.rows[0]?.total ?? 0) / Math.max(1, count));
  // Graded as the place-by-place splash is (round-tone.ts): a round the
  // rival took from you gets their colour and no party, and a solo round
  // only gets the confetti and the rays for three stars.
  const tone: RoundTone = duel ? duelTone({ winnerId: s.winnerId, selfId, markSelf }) : starTone(stars ?? 0);
  const confetti = toneCelebrates(tone);
  const rays = confetti || tone === "even";
  const soloColour = SOLO_TONE_COLOUR[tone] ?? winColour;
  const title = duel
    ? winner
      ? `${winner.name} wins ${which}`
      : `${cap(which)} is a draw`
    : soloRating(s.rows[0]?.total ?? 0, count);
  const sub = duel
    ? winner && loser
      ? `${winner.wins} of ${count} questions · by ${(winner.total - loser.total).toLocaleString()}`
      : `${s.rows[0].wins} questions each`
    : best
      ? `Best: ${bestPlace ?? `Q${best.question}`} · ${best.score.toLocaleString()}`
      : "";

  return (
    <div
      className={cn(
        "round-splash is-summary",
        `is-${stage}`,
        `is-tone-${tone}`,
        reduced && "is-reduced",
        crowned && confetti && "has-win",
        moment && "has-moment",
      )}
      role="status"
      aria-live="polite"
      aria-label={[kicker, title, sub, ...(moment?.callouts.map(calloutLabel) ?? [])].filter(Boolean).join(". ") + "."}
      onClick={onDone}
    >
      {crowned && !reduced && rays && (
        <WinFx color={duel && !s.winnerId ? "var(--color-muted)" : winColour} confetti={confetti} flash={tone !== "even"} />
      )}
      <div className="splash-inner">
        <p className="splash-kicker">{kicker}</p>
        {duel ? (
          <div className="splash-duel">
            {s.rows.map((row, i) => {
              const isWinner = crowned && row.id === s.winnerId;
              return (
                <div
                  key={row.id}
                  className={cn(
                    "splash-player",
                    i === 0 ? "is-left" : "is-right",
                    isWinner && "is-winner",
                    crowned && s.winnerId && !isWinner && "is-loser",
                  )}
                >
                  <div className="splash-avatar">
                    <PlayerAvatar
                      id={row.avatarId}
                      size={64}
                      live
                      mood={isWinner ? "happy" : crowned && s.winnerId ? "sad" : "focus"}
                    />
                    {isWinner && <CrownDrop />}
                    {isWinner && !reduced && tone !== "loss" && <Sparks count={20} spread={130} />}
                  </div>
                  <p className="splash-name">
                    {row.name}
                    {markSelf && row.id === selfId && <span> · you</span>}
                  </p>
                  <Total value={row.total} ms={countMs} className="splash-points" />
                </div>
              );
            })}
            <span className="splash-vs" aria-hidden>
              vs
            </span>
          </div>
        ) : (
          <div className="splash-solo">
            <Total value={s.rows[0]?.total ?? 0} ms={countMs} className="splash-big" />
            {crowned && !reduced && (tone === "great" || tone === "good") && <Sparks count={24} spread={160} />}
          </div>
        )}

        {duel ? (
          <ol className="summary-pips" aria-hidden>
            {s.pips.map((who, i) => (
              <li
                key={i}
                className={cn(
                  who === null ? "is-tie" : who === s.rows[0].id ? "is-first" : "is-second",
                )}
                style={{ "--at": `${T_PIPS + i * PIP_STEP}ms` } as React.CSSProperties}
              />
            ))}
          </ol>
        ) : (
          <ol className="summary-bars" aria-hidden>
            {(s.rows[0]?.perQuestion ?? []).map((score, i) => (
              <li
                key={i}
                className={cn(best && best.question === i + 1 && "is-best")}
                style={
                  {
                    "--h": Math.max(0.06, Math.min(1, score / ROUND_MAX)),
                    "--at": `${T_PIPS + i * PIP_STEP}ms`,
                  } as React.CSSProperties
                }
              />
            ))}
          </ol>
        )}

        <div className="splash-headline" aria-hidden>
          {!crowned ? (
            " "
          ) : duel && winner ? (
            <WinBanner
              big={youWin ? "You" : winner.name}
              label={`${youWin ? "win" : "wins"} ${which}`}
              color={tone === "loss" ? "var(--tone-loss)" : winColour}
            />
          ) : duel ? (
            <WinBanner big="Dead heat" label={which} color="var(--color-fg)" draw phrase />
          ) : (
            <WinBanner
              big={STAR_WORD[stars ?? 0]}
              label={which}
              color={soloColour}
              // No stars earned: no row of empty ones either.
              stars={stars ? stars : undefined}
              phrase
            />
          )}
          {crowned && duel && moment && totalRounds > 1 && (
            <RoundTally
              rows={s.rows.map((r) => ({ id: r.id, name: r.name, wins: moment.wins[r.id] ?? 0 }))}
              winnerId={moment.winnerId}
            />
          )}
          {crowned && moment && <CalloutStamps callouts={moment.callouts} />}
        </div>
        <p className="splash-sub" aria-hidden>
          {crowned ? sub : " "}
        </p>
        <p className="splash-hint" aria-hidden>
          Tap to continue
        </p>
      </div>
    </div>
  );
}

function Total({ value, ms, className }: { value: number; ms: number; className: string }) {
  // Numbers roll even with reduced motion: counting is not movement.
  const shown = useCountUp(value, ms, false, 0, T_PIPS);
  return <p className={cn(className, "tabular")}>{Math.round(shown).toLocaleString()}</p>;
}

/** A word for a solo round, from the average per question (max 5,000). */
function soloRating(total: number, questions: number): string {
  const avg = total / Math.max(1, questions);
  if (avg >= ROUND_MAX * 0.75) return "Outstanding round";
  if (avg >= ROUND_MAX * 0.55) return "Great round";
  if (avg >= ROUND_MAX * 0.4) return "Solid round";
  return "Round in the books";
}

/** The solo banner's colour for each tone; the tokens differ per look (classic.css). */
const SOLO_TONE_COLOUR: Partial<Record<RoundTone, string>> = {
  fair: "var(--tone-fair)",
  miss: "var(--tone-miss)",
};

/** One word for a solo round's banner, by stars earned (the kicker says "complete"). */
const STAR_WORD = ["Done", "Solid", "Great", "Outstanding"];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
