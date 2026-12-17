import {
  ACCURACY_MAX,
  BADGE_COPY,
  chipTone,
  formatMiss,
  revealHeadline,
  verdictFirstId,
  type PlayerState,
  type RoundScore,
} from "@/lib/game";
import { Check, Flame, Heart, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RoundVerdictCard } from "./round-verdict";
import { useCountUp } from "./use-count-up";
import { useMoreBelow } from "./use-more-below";
import { useSaidLater } from "./use-said-later";
import { cn } from "@/lib/utils";
import { useMono } from "@/lib/theme";

export function RevealOverlay({
  score,
  you,
  opponent,
  locationTitle,
  city,
  country,
  onContinue,
  roundLabel,
  lastRound,
  expanded,
  timedOut,
  reducedMotion,
  markSelf,
  whose,
  streak = 0,
  ruleNote,
  board,
  countdown,
  waitNote,
  trail,
}: {
  /**
   * Solo: your points for every place revealed so far and the match's
   * length, drawn as a trail in place of a lone score row.
   */
  trail?: { scores: (number | undefined)[]; places: number };
  /**
   * Pass and play: the name of the player whose result the card shows. The
   * headline names them, and each row below gives its own distance.
   */
  whose?: string;
  /** Party rooms: the standings, in place of the head-to-head verdict. */
  board?: React.ReactNode;
  /** Party rooms: seconds until the room moves on by itself. */
  countdown?: number | null;
  /** Party guests cannot move the room on: this line takes the button's place. */
  waitNote?: string;
  /**
   * A line from the match's rule: a health duel's damage, or a streak's
   * verdict. "hit" and "miss" are bad news, "keep" good news.
   */
  ruleNote?: { text: string; tone: "hit" | "keep" | "miss" | "even" };
  score: RoundScore;
  you: PlayerState;
  opponent?: PlayerState;
  locationTitle: string;
  city?: string;
  country: string;
  onContinue: () => void;
  roundLabel: string;
  lastRound?: boolean;
  expanded?: boolean;
  timedOut?: boolean;
  reducedMotion?: boolean;
  markSelf?: boolean;
  /** Good guesses in a row, this one included; a flame shows from two. */
  streak?: number;
}) {
  const mono = useMono();
  // The wait note's sentence goes into its live region once the region is there.
  const said = useSaidLater();
  const hasPin = Number.isFinite(score.distanceKm);
  const headline = revealHeadline(score, { timedOut, name: whose });
  const shownKm = useCountUp(hasPin ? score.distanceKm : 0, 900, Boolean(reducedMotion));
  const shownRound = useCountUp(score.roundScore, 900, Boolean(reducedMotion));
  // Scores from before the clock tiers carry no factor: read it off the totals.
  const clock =
    score.clockFactor ?? (score.accuracyPoints > 0 ? score.roundScore / score.accuracyPoints : 1);
  const tierPot = Math.round(ACCURACY_MAX * clock);
  // How the round went, in one colour: the chip and the round's total wear it.
  const tone = chipTone(score);
  // Short phones scroll the card: a fade at its foot says there is more.
  const cardRef = useMoreBelow<HTMLDivElement>();
  return (
    <div
      className={cn(
        "reveal-dock pointer-events-none absolute inset-x-0 z-40 flex flex-col items-center px-3",
        expanded
          ? "top-[max(4.75rem,env(safe-area-inset-top))]"
          : "bottom-[calc(var(--atlas-map-reveal-h)+1.5rem)]",
      )}
    >
      {/* The card can scroll on a short screen, and a guest in a party has no
          button in it: it takes focus itself so the keyboard can scroll it.
          Its height stops under the HUD: a tall card (a party board adds rows)
          used to climb over Settings, the only way out of a party mid-match. */}
      <div
        ref={cardRef}
        role="region"
        aria-label={`${roundLabel} result`}
        tabIndex={0}
        // Opaque: at 92% the scene's own loading text read through the distance.
        className="reveal-card atlas-rise focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent pointer-events-auto max-h-[calc(100dvh-var(--atlas-map-reveal-h)-var(--atlas-hud-h,4.5rem)-2rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-[var(--radius-lg)] border border-border bg-bg p-3 shadow-[var(--shadow-panel)] sm:p-4">
        {/* Very short screens (iPhone SE): Continue sits beside the title, not under it. */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between [@media(max-height:700px)]:flex-row [@media(max-height:700px)]:items-start [@media(max-height:700px)]:justify-between">
          <div className="min-w-0 text-left">
            {/* The splash has just said the verdict: here it is a chip, and the
                place it was about takes the headline. */}
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-[10px] uppercase tracking-[0.2em] text-muted">{roundLabel}</span>
              <span className={cn("verdict-chip reveal-pop", `is-${tone}`)}>{headline}</span>
              {streak >= 2 && (
                <span className="streak-badge">
                  <Flame aria-hidden className="size-3.5" />
                  {streak} in a row
                </span>
              )}
            </p>
            <p className="reveal-place font-display mt-1 line-clamp-2 text-xl leading-tight tracking-tight sm:text-2xl">
              {locationTitle}
            </p>
            {/* The country is the answer: it never truncates; the city gives way first. */}
            <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
              {city ? (
                <>
                  <span className="truncate">{city}</span>
                  <span aria-hidden>·</span>
                </>
              ) : null}
              <span className="shrink-0 font-medium text-fg">{country}</span>
            </p>
          </div>
          {waitNote ? (
            <>
              {/* The seconds tick on screen; read aloud once, not every second. */}
              <p className="reveal-wait" aria-hidden>
                {waitNote}
              </p>
              <p className="sr-only" role="status">
                {said ? (lastRound ? "The results come up by themselves." : "The next place starts by itself.") : ""}
              </p>
            </>
          ) : (
            <Button
              className="w-full sm:w-auto sm:shrink-0 [@media(max-height:700px)]:w-auto [@media(max-height:700px)]:shrink-0"
              onClick={onContinue}
            >
              {lastRound ? "See results" : "Continue"}
              {/* The host can go sooner; the room goes by itself at zero. */}
              {countdown != null && <span className="reveal-countdown tabular">{countdown}</span>}
            </Button>
          )}
        </div>
        {/* The ledger drops under the distance when a phone has no room for both. */}
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <p className="font-display whitespace-nowrap text-3xl tabular tracking-tight max-[380px]:text-[26px] sm:text-4xl">
            {hasPin ? formatMiss(score, shownKm) : "No pin"}
          </p>
          {/* A ledger: distance score × the clock's tier = the round. */}
          <div className={cn("ledger", `is-${tone}`)}>
            <Stat label="Distance" value={score.accuracyPoints.toLocaleString("en-US")} />
            <Stat label="Clock" value={`×${clock.toFixed(1)}`} />
            <Stat label="Round" value={Math.round(shownRound).toLocaleString("en-US")} highlight points />
          </div>
        </div>
        {hasPin && clock < 1 ? (
          // In a duel or a party on a phone the rows below say enough; room goes to them.
          <p className={cn("ledger-note", (opponent || board) && "max-sm:hidden")}>
            Locked in the {tierPot.toLocaleString("en-US")}{" "}
            tier: the clock kept{" "}
            {Math.round(clock * 100)}% of your {score.accuracyPoints.toLocaleString("en-US")}.
          </p>
        ) : null}
        {ruleNote && (
          <p className={cn("reveal-rule", `is-${ruleNote.tone}`)} role="status">
            {ruleNote.tone === "keep" ? (
              <Check className="size-4" aria-hidden />
            ) : ruleNote.tone === "miss" ? (
              <X className="size-4" aria-hidden />
            ) : (
              <Heart className="size-4" aria-hidden />
            )}
            {ruleNote.text}
          </p>
        )}
        {score.multiplier > 1 && (
          <p className="mt-2 text-left text-xs text-muted">
            Includes {score.multiplier}× reconstruction multiplier
          </p>
        )}
        {score.badges.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {score.badges.map((b, i) => (
              <span
                key={b}
                className={cn(
                  "reveal-badge border border-border px-2 py-0.5 text-[10px] uppercase tracking-wider",
                  !mono && "rounded-full",
                  b === "bullseye" && "is-bullseye",
                )}
                style={{ "--i": i } as React.CSSProperties}
              >
                {BADGE_COPY[b]}
              </span>
            ))}
          </div>
        )}
        <div className="mt-3">
          {board ?? (
            <RoundVerdictCard
              players={opponent ? [you, opponent] : [you]}
              selfId={verdictFirstId(you.id, opponent?.id, Boolean(whose))}
              accentId={you.id}
              markSelf={markSelf}
              showMiss={Boolean(whose)}
              reducedMotion={reducedMotion}
              trail={opponent ? undefined : trail}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  highlight,
  points,
}: {
  label: string;
  value: string;
  highlight?: boolean;
  /** Where the round's points fly up to the header score from. */
  points?: boolean;
}) {
  return (
    <div className={cn("ledger-cell", highlight && "is-total")} data-round-points={points || undefined}>
      <div className="ledger-label">{label}</div>
      <div className="ledger-value">{value}</div>
    </div>
  );
}
