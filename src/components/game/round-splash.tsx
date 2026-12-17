import { Fragment } from "react";
import { Trophy } from "lucide-react";
import {
  ACCURACY_MAX,
  audio,
  duelTone,
  formatMiss,
  roundStars,
  calloutLabel,
  roundVerdict,
  soloTone,
  toneCelebrates,
  type PlayerState,
  type RoundMoment,
  type RoundScore,
  type RoundTone,
} from "@/lib/game";
import { PlayerAvatar } from "./player-avatar";
import { useCountUp } from "./use-count-up";
import { useSplashTimeline } from "./use-splash-timeline";
import { CalloutStamps, CrownDrop, RoundTally, WinBanner, WinFx } from "./winner-moment";
import { cn } from "@/lib/utils";

/**
 * The end-of-round moment, over the photo with the map still in view below:
 * both players slide in, their round points count up, then the winner is
 * crowned — avatar grows, trophy drops, sparks — and the headline rises in.
 * Solo shows your points and a burst for a good guess. Tap or any key skips.
 *
 * A place that is a whole round (Escape, health duels) plays in two beats:
 * first the count, over the photo only, so the map below shows the answer
 * pin and the line flying to it; then the verdict covers the screen. How
 * loud the verdict is follows the round's tone (round-tone.ts).
 */

const T_IN = 150;
const T_COUNT = 900;
const T_CROWN = T_IN + T_COUNT + 100;
const T_LEAVE = T_CROWN + 1350;
/** A streak milestone gets the full winner moment, with time to read it. */
const T_LEAVE_ROUND = T_CROWN + 3200;
/** The count of a whole round runs as long as the map's line (1.1 s), so
 *  the line lands just before the verdict covers it. */
const T_COUNT_ROUND = 1150;
const T_CROWN_ROUND = T_IN + T_COUNT_ROUND + 100;
/** After the crown: a duel has the rounds won and callouts to read; solo less. */
const HOLD_DUEL = 3200;
const HOLD_SOLO = 2400;
/** Solo's points, once the distance has had its moment. */
const T_POINTS = 600;

/** The banner's colour for each tone; the tokens differ per look (classic.css). */
const TONE_COLOUR: Partial<Record<RoundTone, string>> = {
  perfect: "var(--tone-perfect)",
  good: "var(--tone-good)",
  fair: "var(--tone-fair)",
  miss: "var(--tone-miss)",
  loss: "var(--tone-loss)",
  even: "var(--color-fg)",
};
export function RoundSplash({
  players,
  selfId,
  score,
  headline,
  roundLabel,
  winUnit = "the round",
  roundNumber,
  markSelf = true,
  reducedMotion,
  onDone,
  note,
  soloFigure,
  moment,
  bannerBig,
  bannerLabel,
  fanfare,
  tone: toneOverride,
}: {
  /** Set by modes that grade a round their own way (Country Streak). */
  tone?: RoundTone;
  /** The round's place in the match: rounds won, and moments to call out. */
  moment?: RoundMoment;
  /** Solo: what the banner says instead of the headline (a streak milestone). */
  bannerBig?: string;
  bannerLabel?: string;
  /** Fire the confetti whatever the stars say (a streak milestone). */
  fanfare?: boolean;
  /** Replaces the line under the headline (a health duel's damage, a streak's country). */
  note?: string;
  /** Solo: shown instead of the round's points (a streak's count). */
  soloFigure?: string;
  players: PlayerState[];
  selfId: string;
  score: RoundScore;
  /** Solo headline, e.g. "SO CLOSE". Duels name the winner instead. */
  headline: string;
  roundLabel: string;
  /** What the winner takes: "the round" when a round is one question. */
  winUnit?: string;
  /** Set when this question ends a round: it gets the full winner moment. */
  roundNumber?: number;
  markSelf?: boolean;
  reducedMotion?: boolean;
  onDone: () => void;
}) {
  const reduced = Boolean(reducedMotion);
  const verdict = roundVerdict(players, selfId);
  const duel = verdict.rows.length > 1;
  const winner = verdict.rows.find((r) => r.id === verdict.winnerId);
  const youWon = duel ? verdict.winnerId === selfId : score.accuracyPoints >= ACCURACY_MAX * 0.7;
  const roundEnd = roundNumber !== undefined;
  // The two-beat round: the count leaves the map in view (classic.css).
  const twoPhase = roundEnd && Boolean(moment);
  const crownAt = twoPhase ? T_CROWN_ROUND : T_CROWN;
  const stage = useSplashTimeline(
    crownAt,
    twoPhase ? crownAt + (duel ? HOLD_DUEL : HOLD_SOLO) : roundEnd ? T_LEAVE_ROUND : T_LEAVE,
    () => {
      if (duel && !verdict.winnerId) return;
      audio.play(youWon ? "roundWin" : "roundLose");
    },
    onDone,
  );
  const skip = () => onDone();

  const crowned = stage === "crown" || stage === "leave";
  const winnerIndex = verdict.rows.findIndex((r) => r.id === verdict.winnerId);
  const winColour = winnerIndex === 1 ? "var(--color-rival)" : "var(--color-accent)";
  const youWin = duel && markSelf && verdict.winnerId === selfId;
  const stars = duel ? undefined : roundStars(score.roundScore);
  const celebrate = roundEnd && crowned;
  const tone: RoundTone =
    toneOverride ??
    (duel
      ? duelTone({
          winnerId: verdict.winnerId,
          selfId,
          markSelf,
          winnerScore: players.find((p) => p.id === verdict.winnerId)?.roundScore,
        })
      : soloTone(score));
  // Only a round worth cheering fires the confetti and shakes the screen: a
  // round the rival took from you does not.
  const confetti = toneCelebrates(tone) || Boolean(fanfare);
  // Rays turn for the big rounds and a draw; the flash is for a win.
  const rays = tone === "perfect" || tone === "great" || tone === "even" || Boolean(fanfare);
  const flash = rays && tone !== "even";
  const bannerColour = TONE_COLOUR[tone] ?? winColour;
  const title = duel
    ? winner
      ? `${winner.name} takes ${winUnit}`
      : "Dead heat"
    : headline.charAt(0) + headline.slice(1).toLowerCase();
  const leader = verdict.rows.find((r) => r.id === verdict.leaderId);
  const sub = note
    ? note
    : duel
    ? leader
      ? `${leader.name} leads by ${verdict.lead.toLocaleString()}`
      : "Level on points"
    : Number.isFinite(score.distanceKm)
      ? `${formatMiss(score)} away`
      : "No pin this time";

  return (
    <div
      className={cn(
        "round-splash",
        `is-${stage}`,
        `is-tone-${tone}`,
        reduced && "is-reduced",
        celebrate && confetti && "has-win",
        // The round-end moment carries more (rounds won, callouts): it packs tighter.
        twoPhase && "has-moment",
        !duel && "is-solo",
      )}
      role="status"
      aria-live="polite"
      aria-label={[roundLabel, title, sub, ...(moment?.callouts.map(calloutLabel) ?? [])].join(". ") + "."}
      onClick={skip}
    >
      {celebrate && !reduced && (rays || confetti) && (
        <WinFx
          color={tone === "even" ? "var(--color-muted)" : bannerColour}
          confetti={confetti}
          rays={rays}
          flash={flash}
        />
      )}
      <div className="splash-inner">
        <p className="splash-kicker">{roundLabel}</p>
        {duel ? (
          <div className="splash-duel">
            {verdict.rows.map((row, i) => {
              const isWinner = crowned && row.id === verdict.winnerId;
              const isLoser = crowned && Boolean(verdict.winnerId) && !isWinner;
              return (
                <SplashPlayer
                  key={row.id}
                  side={i === 0 ? "left" : "right"}
                  name={row.name}
                  avatarId={row.avatarId}
                  points={row.round}
                  you={markSelf && row.id === selfId}
                  winner={isWinner}
                  loser={isLoser}
                  crown={roundEnd}
                  reduced={reduced}
                  sparks={tone !== "loss"}
                  countMs={twoPhase ? T_COUNT_ROUND : T_COUNT}
                  compact={twoPhase}
                />
              );
            })}
            <span className="splash-vs" aria-hidden>
              vs
            </span>
          </div>
        ) : (
          <SoloPoints
            score={score}
            figure={soloFigure}
            // A count that waits for the line shows the distance first.
            twoPhase={twoPhase}
            crowned={crowned}
            countMs={twoPhase ? T_COUNT_ROUND : T_COUNT}
            rings={crowned && tone === "perfect" && !reduced}
            reduced={reduced}
            burst={crowned && !reduced && (tone === "perfect" || tone === "great" || tone === "good")}
          />
        )}
        {celebrate ? (
          <div className="splash-headline" aria-hidden>
            {duel && winner ? (
              <WinBanner
                big={youWin ? "You" : winner.name}
                label={`${youWin ? "win" : "wins"} round ${roundNumber}`}
                color={bannerColour}
              />
            ) : duel ? (
              <WinBanner
                big="Dead heat"
                label={`round ${roundNumber}`}
                color="var(--color-fg)"
                draw
                phrase
              />
            ) : (
              <WinBanner
                big={bannerBig ?? title}
                label={bannerLabel ?? `round ${roundNumber} complete`}
                color={bannerColour}
                // A miss earns no stars: no row of empty ones either.
                stars={bannerBig || (tone === "miss" && !stars) ? undefined : stars}
                phrase={!bannerBig}
              />
            )}
            {duel && moment && (
              <RoundTally
                rows={verdict.rows.map((r) => ({ id: r.id, name: r.name, wins: moment.wins[r.id] ?? 0 }))}
                winnerId={moment.winnerId}
              />
            )}
            {moment && <CalloutStamps callouts={moment.callouts} />}
          </div>
        ) : (
          <h2 className="splash-headline" aria-hidden>
            {crowned
              ? title.split(" ").map((word, i) => (
                  <Fragment key={`${word}-${i}`}>
                    {i > 0 && " "}
                    <span style={{ "--i": i } as React.CSSProperties}>{word}</span>
                  </Fragment>
                ))
              : " "}
          </h2>
        )}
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

function SplashPlayer({
  side,
  name,
  avatarId,
  points,
  you,
  winner,
  loser,
  crown,
  reduced,
  compact,
  sparks = true,
  countMs = T_COUNT,
}: {
  /** Smaller avatar, so the round-end moment fits above the map. */
  compact?: boolean;
  /** Off when the winner is the rival who beat you: their crown says enough. */
  sparks?: boolean;
  countMs?: number;
  side: "left" | "right";
  name: string;
  avatarId: string;
  points: number;
  you: boolean;
  winner: boolean;
  loser: boolean;
  /** This question ends a round: the winner gets a crown, not a trophy. */
  crown: boolean;
  reduced: boolean;
}) {
  const shown = useCountUp(points, countMs, false, 0, T_IN);
  return (
    <div className={cn("splash-player", `is-${side}`, winner && "is-winner", loser && "is-loser")}>
      <div className="splash-avatar">
        <PlayerAvatar
          id={avatarId}
          size={compact ? 58 : 76}
          live
          mood={winner ? "happy" : loser ? "sad" : "focus"}
        />
        {winner && crown && <CrownDrop />}
        {winner && !crown && (
          <span className="splash-trophy" aria-hidden>
            <Trophy size={22} />
          </span>
        )}
        {winner && !reduced && sparks && <Sparks />}
      </div>
      <p className="splash-name">
        {name}
        {you && <span> · you</span>}
      </p>
      <p className="splash-points tabular">+{Math.round(shown).toLocaleString()}</p>
    </div>
  );
}

function SoloPoints({
  score,
  burst,
  figure,
  twoPhase,
  crowned,
  countMs,
  rings,
  reduced,
}: {
  score: RoundScore;
  burst: boolean;
  figure?: string;
  /** A whole round: the miss grows with the map's line, then the points come. */
  twoPhase: boolean;
  crowned: boolean;
  countMs: number;
  /** A perfect round: gold rings close in on the points. */
  rings: boolean;
  reduced: boolean;
}) {
  const hasPin = Number.isFinite(score.distanceKm);
  // The distance arrives with the line; with reduced motion it is simply there.
  const shownKm = useCountUp(hasPin ? score.distanceKm : 0, 1100, reduced, 0, T_IN);
  // Numbers still roll with reduced motion: counting is not movement. After a
  // distance-first count the points start from nothing at the crown.
  const distanceFirst = twoPhase && !crowned && !figure;
  const afterDistance = twoPhase && crowned && !figure;
  const shown = useCountUp(
    score.roundScore,
    afterDistance ? T_POINTS : countMs,
    false,
    0,
    afterDistance ? 0 : T_IN,
  );
  if (distanceFirst) {
    return (
      <div className="splash-solo is-distance">
        <p className="splash-big-label">Distance</p>
        <p className="splash-big tabular is-distance">{hasPin ? formatMiss(score, shownKm) : "No pin"}</p>
      </div>
    );
  }
  return (
    <div className="splash-solo">
      {rings && (
        <span className="bullseye-rings" aria-hidden>
          <i />
          <i />
          <i />
        </span>
      )}
      <p className={cn("splash-big tabular", afterDistance && "reveal-pop")}>
        {figure ?? `+${Math.round(shown).toLocaleString()}`}
      </p>
      {burst && <Sparks count={22} spread={150} />}
    </div>
  );
}

const SPARK_COLOURS = [
  "var(--color-accent)",
  "var(--color-fg)",
  "var(--color-nl)",
  "var(--color-za)",
];

/** A one-shot burst: small chips fly out from the centre and fade. */
export function Sparks({ count = 16, spread = 110 }: { count?: number; spread?: number }) {
  return (
    <span className="sparks" aria-hidden>
      {Array.from({ length: count }, (_, i) => {
        const angle = (i / count) * Math.PI * 2 + (i % 3) * 0.21;
        const dist = spread * (0.55 + ((i * 37) % 45) / 100);
        return (
          <i
            key={i}
            style={
              {
                "--dx": `${Math.round(Math.cos(angle) * dist)}px`,
                "--dy": `${Math.round(Math.sin(angle) * dist)}px`,
                "--r": `${(i * 47) % 360}deg`,
                "--delay": `${(i % 4) * 30}ms`,
                background: SPARK_COLOURS[i % SPARK_COLOURS.length],
              } as React.CSSProperties
            }
          />
        );
      })}
    </span>
  );
}
