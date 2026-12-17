import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@/lib/navigation";
import { Button } from "@/components/ui/button";
import { House, RotateCcw, Target, Trophy } from "lucide-react";
import {
  bestLine,
  forfeitNote,
  formatDistance,
  formatMiss,
  getLocation,
  isHealthDuel,
  isParty,
  loadStats,
  localScenePath,
  nextGoal,
  ordinal,
  partyStandings,
  locationCountryLabel,
  MATCH_LENGTH_NAME,
  ROUND_MAX,
  scoreTier,
  soloRating,
  START_HEALTH,
  streakCount,
  placeCity,
  resultFanfare,
  type CareerAward,
  type GeoLocation,
  type MatchState,
} from "@/lib/game";
import { CareerResult, MedalsUnlocked } from "./career-bits";
import { DuelFinal } from "./duel-final";
import { PartyBoard, PartyPodium } from "./party-bits";
import { MusicHudButton } from "./music-player";
import { Sparks } from "./round-splash";
import { useCountUp } from "./use-count-up";
import { WordRise } from "@/components/motion/motion";
import { useRevealOnScroll } from "@/components/motion/use-reveal";
import { ExpeditionRoute } from "./expedition-route";
import { PassportStamps } from "./passport-stamps";
import { PlayerAvatar } from "./player-avatar";
import { ScoreDial } from "./score-dial";
import { ScoreTally } from "./score-tally";
import { ShareResult } from "./share-result";
import { CrownDrop, WinFx } from "./winner-moment";
import { cn } from "@/lib/utils";
import { useMono } from "@/lib/theme";

export function FinalResults({
  state,
  selfId,
  onRematch,
  onHome,
  onNewOpponent,
  reducedMotion,
  rematchNote,
  rematchLabel,
  rematchPending,
  beatBest,
  best,
  career,
}: {
  state: MatchState;
  selfId: string;
  onRematch: () => void;
  onHome: () => void;
  /** Leaves for the duel menu; an online room says goodbye on the way out. */
  onNewOpponent?: () => void;
  reducedMotion?: boolean;
  /** Online: "Guesty wants a rematch", or that this player has asked. */
  rematchNote?: string;
  rematchLabel?: string;
  /** Asked and waiting on the host: the button rests. */
  rematchPending?: boolean;
  /** The record this match beat for its length, when it set a new one. */
  beatBest?: number;
  /**
   * The record for this match length from before this match was recorded
   * (null when there was none), so it never equals the score just made.
   */
  best?: number | null;
  /** What the match added to the career (absent in pass and play). */
  career?: CareerAward;
}) {
  const mono = useMono();
  const navigate = useNavigate();
  const you = state.players.find((p) => p.id === selfId);
  const other = state.players.find((p) => p.id !== selfId);
  // A party is ranked on a table; a duel is one player against another.
  const party = isParty(state);
  const standings = party ? partyStandings(state.players, true) : [];
  const myPlace = standings.find((s) => s.id === selfId);
  const duel = state.mode === "duel" && Boolean(other) && !party;
  // Every place its own row: an Escape, or a party (5 or 10 places).
  const escape = state.matchLength === "escape" || party;
  const health = isHealthDuel(state);
  const streak = Boolean(state.streak);
  const run = streak ? streakCount(state) : 0;
  // Where a streak ended: the place it missed (absent when the deck ran out).
  const ended = streak ? state.roundHistory.find((r) => r.streak && !r.streak.correct) : undefined;
  const endedAt = ended ? getLocation(ended.locationId) : undefined;
  const [bestRun, setBestRun] = useState(0);
  useEffect(() => {
    if (streak) setBestRun(loadStats().bestCountryStreak ?? 0);
  }, [streak]);
  const shared = state.winnerIds.length > 1;
  const youWin = state.winnerIds.includes(selfId);
  const delta = you && other ? Math.abs(you.totalScore - other.totalScore) : 0;
  const closest = state.roundHistory
    .filter((r) => !r.cosmos)
    .map((r) => r.guesses[selfId]?.score.distanceKm)
    .filter((d) => Number.isFinite(d)) as number[];
  const scores = state.roundHistory
    .map((r) => r.guesses[selfId]?.score.roundScore)
    .filter((n): n is number => Number.isFinite(n));
  const avgResponse =
    you && state.roundHistory.length ? you.totalResponseMs / state.roundHistory.length / 1000 : 0;
  // A streak reads like a solo game: your name, then the run as the big figure.
  const partyWinner = party ? state.players.find((p) => p.id === state.winnerIds[0]) : undefined;
  // Solo leads with how the match went, not your own name; the dial says how much.
  const soloDial = state.mode === "solo" && !streak;
  const rating = soloRating(you?.totalScore ?? 0, state.roundHistory.length);
  // A points duel ends on a face-off. Against a bot or someone online the
  // headline is your result; pass and play names the winner, as it always has.
  const pointsDuel = duel && !health && Boolean(you) && Boolean(other);
  const hotseat = state.duelKind === "hotseat";
  const faceoffHead = pointsDuel && !hotseat;
  const headline = soloDial
    ? rating.text
    : faceoffHead
      ? shared
        ? "Draw"
        : youWin
          ? "Victory"
          : "Defeat"
      : streak
        ? you?.name
        : shared
          ? "Draw"
          : party
            ? partyWinner?.name
            : state.mode === "solo" || youWin
              ? you?.name
              : other?.name;
  // The kicker names what the headline is: the headline shows the winner, so
  // it reads "Champion" either way (it used to say "Runner up" above the
  // winner's name when you lost, as if they had come second).
  const kicker = faceoffHead
    ? `Duel vs ${other?.name ?? "your rival"}`
    : streak
      ? "Country Streak"
      : shared
        ? "Shared victory"
        : party
          ? "Party champion"
          : state.mode === "solo"
            ? "Match complete"
            : "Champion";
  const winnerName = youWin ? you?.name : other?.name;
  // A rival who left hands over the match whatever the points say.
  const forfeit = forfeitNote(state);
  // A duel's winner wears the crown, whoever it is.
  const crowned = (duel || party) && !shared;
  // Confetti for a win or a new best, never over a lost duel or party.
  const fanfare = resultFanfare({
    crowned,
    youWin,
    hotseat: state.duelKind === "hotseat",
    beatBest,
    reducedMotion: Boolean(reducedMotion),
  });
  const winColour =
    crowned && state.winnerIds[0] === state.players[1]?.id
      ? "var(--color-rival)"
      : "var(--color-accent)";
  // A new best is known a moment after this screen mounts (the stats are
  // recorded then), so the burst starts whenever `fanfare` turns true.
  const [fxSpent, setFxSpent] = useState(false);
  const showFx = fanfare && !fxSpent;
  useEffect(() => {
    if (!fanfare) return;
    // The burst is spent by then; the spinning rays should not run forever.
    const t = window.setTimeout(() => setFxSpent(true), 4200);
    return () => window.clearTimeout(t);
  }, [fanfare]);

  // One fact to play for, above Rematch and inside the floating bar.
  const goal = nextGoal({ career, best, total: you?.totalScore ?? 0, solo: soloDial });
  // `best` is undefined until the match's stats are recorded (a render after
  // this screen mounts); until then nothing is said rather than "first".
  const bestNote =
    soloDial && beatBest == null && best !== undefined
      ? bestLine(you?.totalScore ?? 0, best, MATCH_LENGTH_NAME[state.matchLength])
      : null;

  // Cards and stat tiles come in as they scroll into view (styles.css).
  const shellRef = useRef<HTMLElement>(null);
  useRevealOnScroll(shellRef);
  // The match screen gives way to this one in place: bring focus along, or it
  // is left on the map that just disappeared.
  useEffect(() => {
    shellRef.current?.focus({ preventScroll: true });
  }, []);
  let cardIndex = 0;
  // The list numbers its stops as the route map does: places on Earth, in order.
  const stopNumber = new Map(
    state.roundHistory.filter((r) => !r.cosmos).map((r, i) => [r.index, i + 1] as const),
  );
  // The actions sit below the XP, medals and route: until they scroll into
  // view, a small bar floats at the foot with Rematch and Home.
  const actionsRef = useRef<HTMLDivElement>(null);
  const [actionsInView, setActionsInView] = useState(true);
  useEffect(() => {
    const el = actionsRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    // A fast scroll can queue an "in" and an "out" together: the last one is now.
    const io = new IntersectionObserver((entries) =>
      setActionsInView(Boolean(entries[entries.length - 1]?.isIntersecting)),
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  // The bar waits for the first scroll: on the opening screen it sat across
  // the XP card. Once the person scrolls, content passing under it is expected.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (scrolled) return;
    const onScroll = () => {
      if (window.scrollY > 24) setScrolled(true);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [scrolled]);
  const fabOn = !actionsInView && scrolled;
  // A waiting guest's bar says so on its own; the goal rides only on a live button.
  const fabGoal = Boolean(goal?.strong) && !rematchPending;

  return (
    <main
      ref={shellRef}
      tabIndex={-1}
      className="result-shell min-h-dvh px-5 py-10 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]"
    >
      {showFx && (
        <div className="result-fx">
          <WinFx color={winColour} confetti />
        </div>
      )}
      <div className="relative mx-auto flex min-h-[calc(100dvh-5rem)] max-w-lg flex-col justify-center">
        <div className="atlas-rise flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
            {mono ? (
              <p className="eyebrow">
                <span className="index-no" aria-hidden>
                  FIN
                </span>{" "}
                {kicker}
              </p>
            ) : (
              <p className="text-xs uppercase tracking-[0.28em] text-muted">{kicker}</p>
            )}
            {/* Solo's headline is the rating now, so whose result it is moves up here. */}
            {soloDial && you && (
              <span className="result-who">
                <PlayerAvatar id={you.avatarId} size={24} />
                <span>{you.name}</span>
              </span>
            )}
          </div>
          <div className="-my-2">
            <MusicHudButton />
          </div>
        </div>
        {soloDial || pointsDuel ? (
          <h1
            className={cn(
              "atlas-rise atlas-rise-1 mt-3 min-w-0 font-display leading-none tracking-tight [overflow-wrap:anywhere]",
              soloDial ? "text-4xl sm:text-5xl" : (headline?.length ?? 0) > 12 ? "text-4xl sm:text-5xl" : "text-5xl sm:text-6xl",
            )}
          >
            <WordRise text={headline ?? ""} delay={180} />
          </h1>
        ) : (
          <div
            className={cn(
              "atlas-rise atlas-rise-1 mt-3 flex items-center gap-3",
              crowned && "result-crowned",
            )}
          >
            <span className="result-burst result-avatar-pop">
              <PlayerAvatar
                id={(party ? (partyWinner ?? you) : youWin || state.mode === "solo" ? you : other)?.avatarId}
                size={56}
                live
                mood={shared ? "neutral" : "happy"}
              />
              {!reducedMotion && !shared && <Sparks count={20} spread={130} />}
              {crowned && <CrownDrop />}
            </span>
            {/* A champion's name can be 24 letters: it steps down and wraps rather than widen the page. */}
            <h1
              className={cn(
                "min-w-0 font-display leading-none tracking-tight [overflow-wrap:anywhere]",
                party && (headline?.length ?? 0) > 16
                  ? "text-3xl sm:text-5xl"
                  : party && (headline?.length ?? 0) > 9
                    ? "text-4xl sm:text-6xl"
                    : "text-5xl sm:text-6xl",
              )}
            >
              <WordRise text={headline ?? ""} delay={180} />
            </h1>
          </div>
        )}
        {party ? (
          <div className="atlas-rise atlas-rise-2 mt-6">
            <PartyPodium standings={standings} selfId={selfId} />
            {myPlace && (
              <p className="mt-4 text-sm text-muted" role="status">
                You finished{" "}
                <strong className="text-fg">
                  {ordinal(myPlace.rank)} of {standings.length}
                </strong>{" "}
                with {myPlace.total.toLocaleString()} points.
              </p>
            )}
            {standings.length > 3 && (
              <PartyBoard standings={standings} selfId={selfId} showRound={false} className="mt-4" />
            )}
          </div>
        ) : pointsDuel && you && other ? (
          <>
            <DuelFinal
              you={you}
              rival={other}
              history={state.roundHistory}
              winnerIds={state.winnerIds}
              markSelf={!hotseat}
              reduced={Boolean(reducedMotion)}
            />
            {delta > 0 && !shared ? (
              <p className="mt-3 text-center text-sm text-muted">
                {winnerName} won by {delta.toLocaleString()} {delta === 1 ? "point" : "points"}
              </p>
            ) : null}
          </>
        ) : duel ? (
          <div className="atlas-rise atlas-rise-2 mt-6">
            <ScoreTally players={state.players} selfId={selfId} winnerIds={state.winnerIds} health={health} />
            {forfeit ? (
              <p className="mt-2 text-sm text-muted">{forfeit}</p>
            ) : health && !shared ? (
              <p className="mt-2 text-sm text-muted">
                {(() => {
                  const winner = state.players.find((p) => p.id === state.winnerIds[0]);
                  const left = (winner?.health ?? START_HEALTH).toLocaleString();
                  const knockedOut = state.players.some((p) => (p.health ?? START_HEALTH) <= 0);
                  return knockedOut
                    ? `${winnerName} won with ${left} health left, in ${state.roundHistory.length} rounds`
                    : `${winnerName} won on health: ${left} left when the places ran out`;
                })()}
              </p>
            ) : delta > 0 && !shared ? (
              <p className="mt-2 text-sm text-muted">
                {winnerName} won by {delta.toLocaleString()} {delta === 1 ? "point" : "points"}
              </p>
            ) : null}
          </div>
        ) : streak ? (
          <div className="atlas-rise atlas-rise-2 mt-6">
            <p className="result-score tabular">
              <FinalScore value={run} reduced={Boolean(reducedMotion)} />
            </p>
            <p className="mt-1 text-sm text-muted">
              {run === 1 ? "country" : "countries"} in a row
              {bestRun > 0 ? ` · best ${Math.max(bestRun, run).toLocaleString()}` : ""}
            </p>
            {endedAt ? (
              <p className="mt-3 text-sm text-fg">
                Ended at {endedAt.title}, {locationCountryLabel(endedAt)}
                {ended?.streak?.guessed ? `. Your pin was in ${ended.streak.guessed}.` : "."}
              </p>
            ) : (
              <p className="mt-3 text-sm text-fg">Every place, every country. Nothing left to miss.</p>
            )}
          </div>
        ) : (
          <>
            <ScoreDial
              total={you?.totalScore ?? 0}
              max={rating.max}
              stars={rating.stars}
              best={best}
              reduced={Boolean(reducedMotion)}
            />
            {bestNote && <p className="result-best-line atlas-rise atlas-rise-2">{bestNote}</p>}
          </>
        )}
        {beatBest != null && (
          <p className="best-stamp" role="status">
            <Trophy size={16} aria-hidden />
            <span>
              <strong>{streak ? "New best streak" : "New personal best"}</strong>
              <span className="best-stamp-was">
                {streak ? "Streak" : MATCH_LENGTH_NAME[state.matchLength]} record was {beatBest.toLocaleString()}
              </span>
            </span>
          </p>
        )}
        {career && (
          <>
            <CareerResult award={career} reducedMotion={reducedMotion} />
            <MedalsUnlocked medals={career.medals} />
          </>
        )}
        <ExpeditionRoute
          className="mt-7"
          stops={state.roundHistory
            .filter((r) => !r.cosmos)
            .map((r) => ({
              latitude: r.truth.latitude,
              longitude: r.truth.longitude,
              score: r.guesses[selfId]?.score.roundScore,
            }))}
        />
        <PassportStamps history={state.roundHistory} />
        <dl className="mt-8 grid grid-cols-2 gap-3 text-sm">
          <Stat
            i={0}
            label="Closest guess"
            reduced={Boolean(reducedMotion)}
            value={closest.length ? Math.min(...closest) : null}
            format={formatDistance}
          />
          <Stat
            i={1}
            label="Avg. response"
            reduced={Boolean(reducedMotion)}
            value={avgResponse}
            format={(v) => `${v.toFixed(1)}s`}
          />
          <Stat
            i={2}
            label="Total miss"
            reduced={Boolean(reducedMotion)}
            value={closest.reduce((sum, km) => sum + km, 0)}
            format={formatDistance}
          />
          <Stat
            i={3}
            label="Best question"
            reduced={Boolean(reducedMotion)}
            value={scores.length && Math.max(...scores) > 0 ? Math.max(...scores) : null}
            format={(v) => Math.round(v).toLocaleString()}
          />
        </dl>
        {/* Always on the page, so the goal is read once when it arrives (a
            render after this screen mounts, with the career). */}
        <p className={cn("next-goal", goal?.strong && "is-strong")} role="status">
          {goal && (
            <>
              <Target size={16} aria-hidden />
              <span>{goal.text}</span>
            </>
          )}
        </p>
        {rematchNote ? (
          <p className="rematch-note" role="status">
            {rematchNote}
          </p>
        ) : null}
        <div ref={actionsRef} className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Button className="rematch-nudge sm:flex-1" onClick={onRematch} disabled={rematchPending}>
            {rematchLabel ?? "Rematch"}
          </Button>
          {state.mode === "duel" && !party && (
            <Button variant="secondary" className="sm:flex-1" onClick={onNewOpponent ?? (() => navigate("/duel"))}>
              New opponent
            </Button>
          )}
          <ShareResult state={state} selfId={selfId} />
          <Button variant="secondary" className="sm:flex-1" onClick={onHome}>
            Home
          </Button>
        </div>
        {fabOn && (
          <div className="result-fab" role="group" aria-label="Next">
            <button type="button" className="result-fab-home" aria-label="Home" onClick={onHome}>
              <House size={18} aria-hidden />
            </button>
            <button
              type="button"
              className={cn("result-fab-main", fabGoal && "has-goal")}
              onClick={onRematch}
              disabled={rematchPending}
            >
              <RotateCcw size={16} aria-hidden />
              <span className="result-fab-text">
                <span>{rematchLabel ?? "Rematch"}</span>
                {/* Already read out by the goal line above the buttons. */}
                {fabGoal && <small aria-hidden>{goal?.text}</small>}
              </span>
            </button>
          </div>
        )}
        {/* The breakdown comes after the actions: after a 40-question match
            Rematch used to sit under forty rows. Long matches fold each round
            into one line that opens on demand. */}
        <section className="mt-10" aria-labelledby="result-breakdown">
          <h2
            id="result-breakdown"
            className={mono ? "eyebrow" : "text-[11px] uppercase tracking-[0.2em] text-subtle"}
          >
            {escape ? "Your stops" : "Round by round"}
          </h2>
          {/* A duel's two columns are named once, above the list. */}
          {duel && other ? (
            <div className="stop-heads" aria-hidden>
              <span>{hotseat ? (you?.name ?? "You") : "You"}</span>
              <span>{other.name}</span>
            </div>
          ) : null}
          <ol className="mt-3 space-y-2">
            {/* An Escape is five single stops: one list, not five one-row rounds. */}
            {Array.from({ length: escape ? 1 : state.totalRounds || 4 }, (_, round) => {
              const rows = escape
                ? state.roundHistory
                : state.roundHistory.filter((r) => Math.floor(r.index / 10) === round);
              if (!rows.length) return null;
              const roundYou = rows.reduce(
                (n, r) => n + (r.guesses[selfId]?.score.roundScore ?? 0),
                0,
              );
              const roundOther = other
                ? rows.reduce((n, r) => n + (r.guesses[other.id]?.score.roundScore ?? 0), 0)
                : 0;
              const list = (
                <ol className="space-y-1.5">
                  {rows.map((r) => {
                    const g = r.guesses[selfId];
                    const og = other ? r.guesses[other.id] : undefined;
                    const loc = getLocation(r.locationId);
                    const mineScore = g?.score.roundScore ?? 0;
                    const theirs = og?.score.roundScore ?? 0;
                    const no = stopNumber.get(r.index);
                    return (
                      <li
                        key={r.index}
                        data-reveal={escape ? "" : undefined}
                        style={
                          {
                            "--i": Math.min(6, cardIndex++ % 7),
                            "--s": Math.min(1, Math.max(0, mineScore / ROUND_MAX)),
                          } as React.CSSProperties
                        }
                        className={cn("stop-row", `is-${scoreTier(g?.score.roundScore)}`)}
                      >
                        <span className="stop-thumb" aria-hidden>
                          <StopThumb loc={loc} cosmos={Boolean(r.cosmos)} />
                          {no != null && <span className="stop-n">{no}</span>}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-fg">
                            {no != null && <span className="sr-only">Stop {no}: </span>}
                            {loc?.title ?? `Q${r.index + 1}`}
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-muted">
                            {loc
                              ? [placeCity(loc), locationCountryLabel(loc)]
                                  .filter(Boolean)
                                  .join(" · ")
                              : ""}
                          </span>
                        </span>
                        {duel && other ? (
                          <span className="stop-duel tabular">
                            <span className={cn("stop-cell is-left", g && mineScore > theirs && "is-took")}>
                              <span className="sr-only">{hotseat ? you?.name : "You"} </span>
                              {g ? mineScore.toLocaleString() : "—"}
                            </span>
                            <span className={cn("stop-cell is-right", og && theirs > mineScore && "is-took")}>
                              <span className="sr-only">{other.name} </span>
                              {og ? theirs.toLocaleString() : "—"}
                            </span>
                          </span>
                        ) : (
                          <span className="stop-score">
                            <span className="stop-pts tabular">
                              {g ? mineScore.toLocaleString() : "—"}
                              {g && <span className="sr-only"> points</span>}
                            </span>
                            <span className="stop-miss tabular">{g ? formatMiss(g.score) : "No pin"}</span>
                            <span className="stop-meter" aria-hidden>
                              <i />
                            </span>
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ol>
              );
              if (escape) return <li key={round}>{list}</li>;
              return (
                <li key={round}>
                  <details className="result-round" data-reveal>
                    <summary>
                      <span className="result-round-name">
                        {state.roundHistory.some(
                          (r) => r.cosmos && Math.floor(r.index / 10) === round,
                        )
                          ? `Round ${round + 1} · cosmos`
                          : `Round ${round + 1}`}
                      </span>
                      <span className="text-xs text-muted">{rows.length} places</span>
                      <span className="ml-auto text-sm tabular">
                        {roundYou.toLocaleString()}
                        {duel && other ? (
                          <span className="text-muted"> · {roundOther.toLocaleString()}</span>
                        ) : null}
                      </span>
                    </summary>
                    <div className="pt-2">{list}</div>
                  </details>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </main>
  );
}

/**
 * A stop's photo, small. Only this app's own files: a place with no still of
 * its own (Street View, the cosmos) or one that fails to load gets a tile in
 * its tier colour instead.
 */
function StopThumb({ loc, cosmos }: { loc?: GeoLocation; cosmos: boolean }) {
  const [failed, setFailed] = useState(false);
  const src =
    !loc || cosmos || loc.sceneKind === "street" || loc.sceneKind === "cosmos"
      ? null
      : loc.sceneUrl.startsWith("/") && !loc.sceneUrl.startsWith("//")
        ? loc.sceneUrl
        : localScenePath(loc.id);
  if (!src || failed) return <span className="stop-tile" />;
  return (
    <img
      src={src}
      alt=""
      width={56}
      height={56}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}

/** The final score rolls up from zero as the screen settles in. */
function FinalScore({ value, reduced }: { value: number; reduced: boolean }) {
  const shown = useCountUp(value, 1400, reduced, 0, 250);
  return <>{Math.round(shown).toLocaleString()}</>;
}

/** A stat tile whose number counts up the first time it scrolls into view. */
function Stat({
  i,
  label,
  value,
  format,
  reduced,
}: {
  i: number;
  label: string;
  value: number | null;
  format: (v: number) => string;
  reduced: boolean;
}) {
  const mono = useMono();
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) {
        setSeen(true);
        io.disconnect();
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const shown = useCountUp(seen ? (value ?? 0) : 0, 900, reduced, 0, 120 + i * 90);
  return (
    <div
      ref={ref}
      data-reveal
      style={{ "--i": i } as React.CSSProperties}
      className={cn("border border-border p-3", !mono && "rounded-[var(--radius-md)]")}
    >
      <dt className={mono ? "font-mono text-[10px] uppercase tracking-[0.12em] text-subtle" : "text-subtle"}>
        {label}
      </dt>
      <dd className="mt-1 font-display text-xl tabular">{value === null ? "—" : format(shown)}</dd>
    </div>
  );
}
