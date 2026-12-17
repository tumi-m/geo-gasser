import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import { useNavigate } from "@/lib/navigation";
import { Button } from "@/components/ui/button";
import { MenuTopBar } from "@/components/game/menu-top-bar";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { LevelBadge, MedalDisc } from "@/components/game/career-bits";
import { stampStyle } from "@/components/game/passport-ink";
import { useCountUp } from "@/components/game/use-count-up";
import {
  DEFAULT_SETTINGS,
  EMPTY_STATS,
  formatDistance,
  levelOf,
  loadSettings,
  loadStats,
  MATCH_LENGTH_NAME,
  medalDue,
  medalProgress,
  medalShelf,
  MEDALS,
  nationLabel,
  sanitizeAvatar,
  TITLE_STEPS,
  titleRouteLine,
  xpForLevel,
  type MatchLengthId,
  type Medal,
  type PlayerStats,
} from "@/lib/game";
import { sanitizeName } from "@/lib/multiplayer";
import { cn } from "@/lib/utils";
import { useMono } from "@/lib/theme";

const LENGTHS: MatchLengthId[] = ["escape", "quick", "standard", "extended", "full"];

/** A record: a number that counts up, how it is written, or nothing yet. */
interface CareerRecord {
  label: string;
  value: number | null;
  format: (n: number) => string;
}

const whole = (n: number) => Math.round(n).toLocaleString();

/**
 * Your career, as progress: the level as a ring round your bot, the eight
 * titles as a route, records that count up, medals ordered by how close they
 * are, and a passport stamp for every country you have seen.
 */
export function CareerPage() {
  const mono = useMono();
  const navigate = useNavigate();
  // Stored stats and settings are read after mount, like the home page.
  const [stats, setStats] = useState(EMPTY_STATS);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setStats(loadStats());
    setSettings(loadSettings());
    setLoaded(true);
  }, []);
  const reduced = settings.reducedMotion;
  // A career opened from a link still honours Reduce motion.
  useEffect(() => {
    if (loaded) document.documentElement.classList.toggle("reduce-motion", reduced);
  }, [loaded, reduced]);
  // Bars and the ring start empty and fill once the stats are in, so the
  // fill is seen (CSS drops the sweep with Reduce motion).
  const [swept, setSwept] = useState(false);
  useEffect(() => {
    if (!loaded) return;
    const id = requestAnimationFrame(() => setSwept(true));
    return () => cancelAnimationFrame(id);
  }, [loaded]);
  const fill = swept || reduced;

  const xp = stats.xp ?? 0;
  const level = levelOf(xp);
  const nations = stats.nations ?? [];
  const guesses = stats.zaGuesses + stats.nlGuesses + (stats.worldGuesses ?? 0);
  const hits = stats.zaCountryHits + stats.nlCountryHits + (stats.worldCountryHits ?? 0);
  const records: CareerRecord[] = [
    { label: "Matches", value: stats.matchesPlayed + (stats.streakRuns ?? 0), format: whole },
    { label: "Duels won", value: stats.matchesWon, format: whole },
    ...LENGTHS.filter((id) => (stats.bests?.[id] ?? 0) > 0).map((id) => ({
      label: `Best ${MATCH_LENGTH_NAME[id]}`,
      value: stats.bests?.[id] ?? 0,
      format: whole,
    })),
    {
      label: "Best streak",
      value: stats.bestCountryStreak || null,
      format: (n: number) => `${Math.round(n)} in a row`,
    },
    { label: "Closest guess", value: stats.closestKm, format: (n: number) => formatDistance(n) },
    {
      label: "Fastest within 5 km",
      value: stats.fastestAccurateMs,
      format: (n: number) => `${(n / 1000).toFixed(1)}s`,
    },
    {
      label: "Right country",
      value: guesses ? (hits / guesses) * 100 : null,
      format: (n: number) => `${Math.round(n)}%`,
    },
    { label: "Countries seen", value: nations.length, format: whole },
  ];
  const played = stats.matchesPlayed + (stats.streakRuns ?? 0) > 0 || xp > 0;
  const name = sanitizeName(settings.displayName);
  const percent = Math.round(level.progress * 100);

  return (
    <main className="career-page relative min-h-dvh overflow-hidden">
      <div className="relative z-10 mx-auto max-w-2xl px-5 py-8 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]">
        <MenuTopBar label="Home" onBack={() => navigate("/")} className="atlas-rise" />

        <section className="career-hero atlas-rise atlas-rise-1 mt-4" aria-labelledby="career-name">
          <div className="career-hero-avatar">
            {/* The level as a ring round your bot: it sweeps to where you are. */}
            <div
              className="career-ring"
              role="progressbar"
              aria-label={`Experience toward level ${level.level + 1}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              aria-valuetext={`${percent}%, ${level.into.toLocaleString()} of ${level.need.toLocaleString()} XP`}
            >
              <svg className="career-ring-svg" viewBox="0 0 104 104" aria-hidden="true">
                <circle className="career-ring-track" cx="52" cy="52" r="48" />
                <circle
                  className="career-ring-arc"
                  cx="52"
                  cy="52"
                  r="48"
                  pathLength={100}
                  strokeDasharray="100 100"
                  strokeDashoffset={fill ? 100 * (1 - level.progress) : 100}
                  // A round cap would draw a dot for no progress at all.
                  opacity={level.progress > 0 ? 1 : 0}
                  transform="rotate(-90 52 52)"
                />
              </svg>
              <PlayerAvatar id={sanitizeAvatar(settings.avatarId)} size={88} live track />
            </div>
            <LevelBadge level={level.level} className="career-hero-badge" />
          </div>
          <div className="min-w-0 flex-1">
            <p className={mono ? "eyebrow" : "text-xs uppercase tracking-[0.28em] text-muted"}>Career</p>
            <h1 id="career-name" className="mt-1 truncate font-display text-4xl leading-none tracking-tight sm:text-5xl">
              {name}
            </h1>
            <p className="career-hero-title">
              {level.title} · Level {level.level}
            </p>
          </div>
        </section>

        <div className="atlas-rise atlas-rise-2 mt-5">
          <p className="flex justify-between gap-3 text-xs text-muted tabular">
            <span>
              {level.into.toLocaleString()} / {level.need.toLocaleString()} XP to level {level.level + 1}
            </span>
            <span>{xp.toLocaleString()} XP in all</span>
          </p>
          <TitleRoute level={level.level} />
          <p className="career-route-line">{titleRouteLine(level.level)}</p>
          {xp === 0 && (
            <p className="mt-3 text-sm text-muted">
              Every match earns experience: places played, points scored, duels won. Level 2 takes{" "}
              {xpForLevel(2).toLocaleString()} XP.
            </p>
          )}
        </div>

        <section className="mt-8 atlas-rise atlas-rise-3" aria-labelledby="career-records">
          <h2 id="career-records" className="career-heading">
            Records
          </h2>
          {played ? (
            <dl className="career-records">
              {records.map((r) => (
                <div key={r.label}>
                  <dt>{r.label}</dt>
                  <dd className="tabular">
                    <RecordValue record={r} reduced={reduced || !loaded} />
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            // Seven cards of noughts and dashes said nothing; one line does.
            <p className="mt-2 text-sm text-muted">
              Your records start with your first match: best scores, closest guess, fastest pin.
            </p>
          )}
        </section>

        <CareerMedals stats={stats} fill={fill} onPlay={() => navigate("/play")} />

        <section className="mt-8 atlas-rise atlas-rise-4" aria-labelledby="career-countries">
          <h2 id="career-countries" className="career-heading">
            Countries seen <span className="career-count tabular">{nations.length}</span>
          </h2>
          {nations.length ? (
            <ul className="passport-stamps career-stamps">
              {nations.map((code, i) => (
                <li key={code} className="passport-stamp" style={stampStyle(code, mono, i)}>
                  <span className="passport-code">{code}</span>
                  <span className="passport-name">{nationLabel(code)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <>
              {/* Three blank stamps, waiting for ink. */}
              <ul className="passport-stamps career-stamps is-empty" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <li key={i} className="passport-stamp" style={{ "--tilt": `${(i - 1) * 4}deg` } as React.CSSProperties}>
                    <span className="passport-code">?</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-muted">Every place you play stamps its country here.</p>
            </>
          )}
        </section>

        <Button className="mt-10 w-full sm:w-auto" onClick={() => navigate("/play")}>
          Play a match <ArrowRight className="size-4" aria-hidden />
        </Button>
      </div>
    </main>
  );
}

/** A record's number, counting up from zero once (at once with Reduce motion). */
function RecordValue({ record, reduced }: { record: CareerRecord; reduced: boolean }) {
  const target = record.value ?? 0;
  const shown = useCountUp(target, 700, reduced);
  if (record.value == null) return <>—</>;
  return <>{record.format(shown)}</>;
}

/**
 * The eight titles as a route: dots on a line, filled up to where you are.
 * On a phone it scrolls sideways and opens on your current title.
 */
function TitleRoute({ level }: { level: number }) {
  const listRef = useRef<HTMLOListElement>(null);
  const current = [...TITLE_STEPS].reverse().find((s) => level >= s.level) ?? TITLE_STEPS[0];
  // Centre the current stop by moving the list itself, never the page.
  useLayoutEffect(() => {
    const list = listRef.current;
    const stop = list?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!list || !stop) return;
    const offset = stop.getBoundingClientRect().left - list.getBoundingClientRect().left + list.scrollLeft;
    list.scrollLeft = offset - (list.clientWidth - stop.offsetWidth) / 2;
  }, [level]);
  // Where the route scrolls (a phone), the keyboard can reach and scroll it.
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const check = () => setScrolls(list.scrollWidth > list.clientWidth + 1);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);
  return (
    <ol ref={listRef} className="career-ranks" aria-label="Titles" tabIndex={scrolls ? 0 : undefined}>
      {TITLE_STEPS.map((step) => {
        const reached = level >= step.level;
        const isCurrent = step === current;
        return (
          <li
            key={step.title}
            className={cn(reached && "is-reached", isCurrent && "is-current")}
            aria-current={isCurrent ? "step" : undefined}
          >
            <span className="career-rank-dot" aria-hidden="true" />
            <span className="career-rank-name">{step.title}</span>
            <span className="career-rank-level" aria-hidden="true">
              Lv {step.level}
            </span>
            <span className="sr-only">
              , level {step.level}
              {reached && !isCurrent ? ", reached" : ""}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Medals as a cabinet: a shelf of all of them at a glance, then the ones
 * earned, the three closest to being earned, and the rest (folded away on a
 * phone behind a real button).
 */
function CareerMedals({ stats, fill, onPlay }: { stats: PlayerStats; fill: boolean; onPlay: () => void }) {
  const owned = stats.medals ?? {};
  const shelf = medalShelf(stats);
  const [showRest, setShowRest] = useState(false);
  const restId = useId();
  return (
    <section className="mt-8 atlas-rise atlas-rise-4" aria-labelledby="career-medals">
      <h2 id="career-medals" className="career-heading">
        Medals{" "}
        <span className="career-count tabular">
          {shelf.earned.length} / {MEDALS.length}
        </span>
      </h2>
      <ul className="career-shelf" aria-hidden="true">
        {MEDALS.map((medal) => (
          <li key={medal.id}>
            {owned[medal.id] ? <MedalDisc medal={medal} size={24} /> : <span className="career-shelf-empty" />}
          </li>
        ))}
      </ul>
      {shelf.earned.length > 0 && (
        <MedalGroup title="Earned" medals={shelf.earned} stats={stats} fill={fill} />
      )}
      <MedalGroup title="Next up" medals={shelf.next} stats={stats} fill={fill} />
      <Button className="career-next-play mt-4 w-full sm:w-auto" onClick={onPlay}>
        Play a match <ArrowRight className="size-4" aria-hidden />
      </Button>
      {shelf.rest.length > 0 && (
        <>
          <button
            type="button"
            className="career-more"
            aria-expanded={showRest}
            aria-controls={restId}
            onClick={() => setShowRest((v) => !v)}
          >
            {showRest ? "Show fewer" : `Show all ${shelf.rest.length}`}
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          <div id={restId} className={cn("career-rest", showRest && "is-open")}>
            <MedalGroup title="Still to earn" medals={shelf.rest} stats={stats} fill={fill} />
          </div>
        </>
      )}
    </section>
  );
}

function MedalGroup({
  title,
  medals,
  stats,
  fill,
}: {
  title: string;
  medals: Medal[];
  stats: PlayerStats;
  fill: boolean;
}) {
  const owned = stats.medals ?? {};
  return (
    <>
      <h3 className="career-heading career-subheading">{title}</h3>
      <ul className="career-medals">
        {medals.map((medal, i) => {
          const when = owned[medal.id];
          const p = when ? null : medalProgress(medal, stats);
          return (
            <li
              key={medal.id}
              className={cn(!when && "is-locked")}
              style={{ "--i": Math.min(i, 12) } as React.CSSProperties}
            >
              <MedalDisc medal={medal} locked={!when} size={40} />
              <span className="min-w-0 flex-1">
                <strong>{medal.name}</strong>
                <small>{medal.hint}</small>
                {when ? (
                  <small className="career-medal-when">
                    Earned{" "}
                    {new Date(when).toLocaleDateString(undefined, {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </small>
                ) : p && p.have >= p.need && medalDue(medal, stats) ? (
                  <small className="career-medal-when">Yours at the end of your next match</small>
                ) : (
                  <span className="sr-only">Not earned yet</span>
                )}
                {p && (
                  <span className="medal-progress" aria-hidden="true">
                    <i style={{ transform: `scaleX(${fill ? p.have / p.need : 0})` }} />
                  </span>
                )}
              </span>
              {p && (
                <span className="medal-count tabular">
                  <span aria-hidden="true">
                    {p.have.toLocaleString()} / {p.need.toLocaleString()}
                  </span>
                  <span className="sr-only">
                    {p.have.toLocaleString()} of {p.need.toLocaleString()}
                  </span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
