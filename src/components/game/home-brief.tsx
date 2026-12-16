import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronRight, Flame, Trophy } from "lucide-react";
import { PlayerAvatar } from "./player-avatar";
import { TutorialArt } from "./tutorial";
import { useRevealOnScroll } from "@/components/motion/use-reveal";
import { careerBrief, isNewPlayer, type GameSettings, type PlayerStats } from "@/lib/game";

/**
 * The strip under the home hero. A new player sees how a round works in three
 * animated steps; a returning one sees their career at a glance, one tap from
 * the full page.
 */

const STEPS = [
  { art: 0, title: "Look around", body: "Every round drops you somewhere real." },
  { art: 1, title: "Drop your pin", body: "Tap the map where you think you are." },
  { art: 3, title: "Score up to 5,000", body: "Closer and quicker scores more." },
] as const;

/** True once `ref` has been on screen; loops and counters wait for it. */
function useSeen(ref: React.RefObject<HTMLElement | null>) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), {
      rootMargin: "0px 0px -24px 0px",
      threshold: 0.2,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, seen]);
  return seen;
}

/** Matches a media query, following changes (a phone turned sideways). */
function useMedia(query: string) {
  const [on, setOn] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const sync = () => setOn(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [query]);
  return on;
}

export function HomeBrief({
  settings,
  stats,
  onRules,
  onCareer,
}: {
  settings: GameSettings;
  stats: PlayerStats;
  onRules: () => void;
  onCareer: () => void;
}) {
  // Mounted after the stored stats are read, so it marks its own cards for
  // the scroll reveal (the page's pass ran before they existed).
  const rootRef = useRef<HTMLElement>(null);
  useRevealOnScroll(rootRef);
  return isNewPlayer(stats) ? (
    <section ref={rootRef} className="home-brief is-new" aria-labelledby="brief-title">
      <HowItWorks onRules={onRules} />
    </section>
  ) : (
    <section ref={rootRef} className="home-brief is-back" aria-label="Your career">
      <CareerStrip settings={settings} stats={stats} onCareer={onCareer} />
    </section>
  );
}

function HowItWorks({ onRules }: { onRules: () => void }) {
  const listRef = useRef<HTMLOListElement>(null);
  const seen = useSeen(listRef);
  // On phones the steps are a row you swipe: it takes keyboard focus there
  // so it can be scrolled without a pointer.
  const swipe = useMedia("(max-width: 640px)");
  return (
    <>
      <div className="section-heading brief-heading" data-reveal>
        <h2 id="brief-title">How it works.</h2>
        <button type="button" className="nav-link" onClick={onRules}>
          All the rules <ArrowRight size={15} aria-hidden />
        </button>
      </div>
      <ol
        ref={listRef}
        className="brief-steps"
        tabIndex={swipe ? 0 : undefined}
        aria-label={swipe ? "How it works, three steps. Scroll for more." : undefined}
      >
        {STEPS.map((step, i) => (
          <li key={step.title} className="brief-step" data-reveal style={{ "--i": i } as React.CSSProperties}>
            <TutorialArt step={step.art} active={seen} />
            <div className="brief-step-copy">
              <span className="brief-num" aria-hidden>
                {i + 1}
              </span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

function CareerStrip({
  settings,
  stats,
  onCareer,
}: {
  settings: GameSettings;
  stats: PlayerStats;
  onCareer: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const seen = useSeen(ref);
  const brief = careerBrief(stats);
  return (
    // Named by what it shows, so the words on it are the words that reach it.
    <button ref={ref} type="button" className="brief-career" data-reveal onClick={onCareer}>
      <span className="sr-only">Your career. </span>
      <span className="brief-avatar">
        <PlayerAvatar id={settings.avatarId} size={44} sleepy gaze={false} live={!settings.reducedMotion} />
      </span>
      <span className="brief-who">
        <strong>Welcome back, {settings.displayName}</strong>
        <small>
          {brief.title} · Level {brief.level}
        </small>
      </span>
      <span className="brief-xp">
        {/* Fills from empty once the strip is on screen. */}
        <span className="xp-bar">
          <i style={{ transform: `scaleX(${seen ? brief.progress : 0})` }} />
        </span>
        <small>{brief.toNext}</small>
      </span>
      <span className="brief-chips">
        {brief.chips.map((chip) => (
          <span key={chip.kind} className={`brief-chip is-${chip.kind}`}>
            {chip.kind === "best" && <Trophy size={13} aria-hidden />}
            {chip.kind === "streak" && <Flame size={13} aria-hidden />}
            {chip.text}
          </span>
        ))}
      </span>
      <ChevronRight className="brief-chevron" size={16} aria-hidden />
    </button>
  );
}
