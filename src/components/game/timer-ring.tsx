import { clockShare, formatClock } from "@/lib/game";
import { cn } from "@/lib/utils";

export function TimerRing({
  remaining,
  duration = 45,
  urgent = false,
  locked = false,
  running = false,
}: {
  remaining: number;
  duration?: number;
  urgent?: boolean;
  locked?: boolean;
  /** The clock is ticking: the ring leads toward the next second. */
  running?: boolean;
}) {
  // Aims one second ahead and lets a 1 s transition sweep there (clockShare).
  const t = clockShare(remaining, duration, running && !locked);
  const r = 18;
  const c = 2 * Math.PI * r;
  const label = locked ? "Guess locked" : `${Math.ceil(remaining)} seconds remaining`;
  // The clock itself stays quiet for screen readers; two warnings are spoken.
  const left = Math.ceil(remaining);
  const warning =
    running && !locked && left > 0 && left <= 10 ? (left <= 5 ? "5 seconds left" : "10 seconds left") : "";
  return (
    <div className="flex items-center gap-3" role="timer" aria-live="off" aria-label={label}>
      <span className="sr-only" aria-live="assertive">
        {warning}
      </span>
      <svg
        viewBox="0 0 44 44"
        className={cn("size-11 -rotate-90", urgent && !locked && "timer-urgent")}
        aria-hidden="true"
      >
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          stroke="currentColor"
          className="text-border"
          strokeWidth="3"
        />
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          stroke="currentColor"
          className={cn("timer-progress", urgent && !locked ? "text-danger" : "text-accent")}
          strokeWidth="3"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - t)}
          strokeLinecap="round"
        />
      </svg>
      <span
        // Re-keyed each second while urgent, so the heartbeat replays per tick.
        key={urgent && !locked ? Math.ceil(remaining) : "calm"}
        className={cn(
          "timer-digits font-display tabular text-3xl leading-none tracking-tight",
          // Phones set the seconds inside the ring, where three digits need a smaller size.
          formatClock(remaining).length > 2 && "is-long",
          urgent && !locked && "text-danger timer-beat",
          locked && "text-muted",
        )}
      >
        {formatClock(remaining)}
      </span>
    </div>
  );
}

export function RoundPips({
  index,
  total = 4,
  left,
  urgent = false,
  phoneOnly = false,
}: {
  index: number;
  total?: number;
  /**
   * The share of the clock left (clockShare: it leads by a second, like the
   * ring). Given while a round is live, the current pip drains with it.
   */
  left?: number;
  urgent?: boolean;
  /**
   * Drawn on portrait phones only, as a time cue along the top edge: where
   * the round count is said elsewhere (Mono's line) or there is none (a
   * streak, a health duel). Silent then; the timer is the clock people hear.
   */
  phoneOnly?: boolean;
}) {
  return (
    // Pips share a capped width: ten rounds no longer push the HUD buttons
    // off a phone screen.
    <div
      className={cn("round-pips flex gap-1", phoneOnly && "is-phone-only", urgent && "is-urgent")}
      style={{ width: `min(${total * 1.5}rem, 9rem)` }}
      {...(phoneOnly
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": `Round ${index + 1} of ${total}` })}
    >
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-1.5 min-w-1 flex-1 rounded-full",
            i < index ? "bg-accent" : i === index ? (left == null ? "bg-fg" : "is-now") : "bg-border",
          )}
        >
          {i === index && left != null && <i style={{ transform: `scaleX(${left})` }} />}
        </span>
      ))}
    </div>
  );
}

export function QuestionMark({ current, total = 10 }: { current: number; total?: number }) {
  return (
    // aria-label is not read on a paragraph; the spoken form sits beside the
    // visible shorthand instead.
    <p className="text-[10px] uppercase tracking-[0.18em] text-muted">
      <span aria-hidden>
        Q {current} / {total}
      </span>
      <span className="sr-only">
        Question {current} of {total}
      </span>
    </p>
  );
}

/**
 * Mono's version of the pips and the question line: where the match stands,
 * as one line of caps metadata: "R 2/4 · Q 3/10", or "STOP 2/5" in an Escape.
 */
export function MatchMeta({
  round,
  rounds,
  question,
  questions = 10,
  escape = false,
  label,
  spoken: spokenLabel,
}: {
  round: number;
  rounds: number;
  question: number;
  questions?: number;
  escape?: boolean;
  /** Replaces the count, for runs with no fixed length (a streak, a health duel). */
  label?: string;
  /** How the label is read out, where its shorthand would not be. */
  spoken?: string;
}) {
  const shown = label ?? (escape ? `STOP ${round}/${rounds}` : `R ${round}/${rounds} · Q ${question}/${questions}`);
  const spoken = label
    ? (spokenLabel ?? label.toLowerCase())
    : escape
    ? `Stop ${round} of ${rounds}`
    : `Round ${round} of ${rounds}, question ${question} of ${questions}`;
  return (
    // aria-label is not read on a paragraph; the spoken form sits beside the
    // visible shorthand instead.
    <p className="hud-meta">
      <span aria-hidden>{shown}</span>
      <span className="sr-only">{spoken}</span>
    </p>
  );
}
