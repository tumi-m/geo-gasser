import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@/lib/navigation";
import { MusicHudButton } from "./music-player";
import { AvatarBuilder, PlayerAvatar } from "./player-avatar";
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  Compass,
  Flame,
  Globe2,
  MapPin,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Timer,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SettingsPanel } from "./settings-panel";
import { AtlasPicker } from "./atlas-picker";
import { ModalShell } from "./modal-shell";
import { Tutorial } from "./tutorial";
import { LevelBadge } from "./career-bits";
import { PlayDock } from "./play-dock";
import { HomeBrief } from "./home-brief";
import {
  atlasFacts,
  atlasFactsLine,
  atlasLabel,
  atlasShortLabel,
  audio,
  DEFAULT_SETTINGS,
  DIFFICULTY_SECONDS,
  EMPTY_STATS,
  HERO_SIZES,
  heroSrcSet,
  isRightPick,
  levelOf,
  isNewPlayer,
  nextUnsolved,
  offerTutorial,
  PARTY_MAX_PLAYERS,
  loadSettings,
  loadStats,
  planCounts,
  planMatch,
  playableLocations,
  rememberRecentIds,
  saveSettings,
  sanitizeAtlas,
  sanitizeAvatar,
  streetViewUsable,
  warmupAnnouncement,
  warmupRight,
  warmupSummary,
  warmupVerdict,
  WARMUP_PLACES,
  type GameSettings,
} from "@/lib/game";
import { Input } from "@/components/ui/input";
import { sanitizeName } from "@/lib/multiplayer";
import { cn, plural } from "@/lib/utils";
import { applyTheme } from "@/lib/theme";
import { BrushUnderline, FlightPath, WordRise } from "@/components/motion/motion";
import { useRevealOnScroll } from "@/components/motion/use-reveal";
import { usePointerTilt } from "@/components/motion/use-pointer-tilt";
import { DotGlobe } from "@/components/motion/dot-globe";
import { globeForAtlas } from "@/components/motion/globe-presets";
import { warmMap } from "@/lib/map/warm";

/** The party tile's crowd: six bots from the builder, one of each shape. */
const PARTY_CROWD = [
  "blob-lime",
  "square-blue",
  "cloud-pink",
  "drop-orange",
  "hexagon-purple",
  "triangle-amber",
] as const;

/** How long each featured destination holds before the hero moves on. */
const DESTINATION_MS = 7000;
/** How long a picked chip shows right or wrong before the place is named. */
const VERDICT_MS = 450;
/** A tap this soon after the tour changed the photo was aimed at the one before. */
const SWAP_GUARD_MS = 350;

export function HomeScreen() {
  const navigate = useNavigate();
  // Stored settings and stats are read after mount: the server renders the
  // defaults, and the first client render has to match it or React throws the
  // page away and rebuilds it.
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [stats, setStats] = useState(EMPTY_STATS);
  const [loaded, setLoaded] = useState(false);
  // The map's files arrive while the player is still here, so the first
  // round's map is ready when it opens.
  useEffect(() => warmMap(), []);
  useEffect(() => {
    setSettings(loadSettings());
    setStats(loadStats());
    setLoaded(true);
  }, []);
  const [panel, setPanel] = useState<"settings" | "atlas" | "help" | "first-run" | "name" | null>(null);
  const [destination, setDestination] = useState(0);
  const destinations = WARMUP_PLACES;
  const featured = destinations[destination];
  // Each featured photo is a warm-up guess: three countries, one tap. The
  // place is only named once the player has answered.
  const [picks, setPicks] = useState<Record<number, string>>({});
  // The chip just picked, shown right or wrong for a moment before the reveal.
  const [pending, setPending] = useState<{ index: number; choice: string } | null>(null);
  const [burst, setBurst] = useState(0);
  const [said, setSaid] = useState("");
  const solved = picks[destination] !== undefined;
  const allSolved = destinations.every((_, i) => picks[i] !== undefined);
  const upNext = nextUnsolved(picks, destination, destinations.length);
  // Photos fade in once they have arrived; until then the hero shows their colours.
  const [arrived, setArrived] = useState<Record<number, true>>({});
  const markArrived = useCallback(
    (i: number) => setArrived((m) => (m[i] ? m : { ...m, [i]: true })),
    [],
  );
  // The hero tours its destinations on its own until the player answers or
  // picks one; it waits while they hover or tab through it, while a dialog
  // covers it, and until this photo and the next have loaded, and stays put
  // with reduced motion. The active thumbnail shows how long until the next.
  const [touring, setTouring] = useState(true);
  const [held, setHeld] = useState(false);
  const autoplay =
    touring &&
    !held &&
    loaded &&
    !settings.reducedMotion &&
    panel === null &&
    !!arrived[destination] &&
    !!arrived[(destination + 1) % destinations.length];
  // When the tour last changed the photo on its own: a tap that lands just
  // after was aimed at the photo before. Photos the player picks are not held.
  const swappedAt = useRef(0);
  useEffect(() => {
    if (!autoplay) return;
    const id = window.setTimeout(() => {
      swappedAt.current = performance.now();
      setDestination((d) => (d + 1) % destinations.length);
    }, DESTINATION_MS);
    return () => window.clearTimeout(id);
  }, [autoplay, destination, destinations.length]);
  const verdictTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(verdictTimer.current), []);
  // Where focus goes once the hero's content has swapped under it.
  const focusAfter = useRef<"next" | "quiz" | "cta" | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const quizRef = useRef<HTMLDivElement>(null);
  const ctaRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const want = focusAfter.current;
    if (!want) return;
    focusAfter.current = null;
    if (want === "next") nextRef.current?.focus();
    else if (want === "cta") ctaRef.current?.focus();
    else quizRef.current?.querySelector("button")?.focus();
  }, [picks, destination]);
  const answer = (choice: string) => {
    if (picks[destination] !== undefined || pending) return;
    if (performance.now() - swappedAt.current < SWAP_GUARD_MS) return;
    const index = destination;
    const place = destinations[index];
    const right = isRightPick(place, choice);
    setTouring(false);
    audio.unlock();
    audio.play("pin");
    if (right) {
      audio.play("bullseye");
      setBurst((b) => b + 1);
    }
    const reveal = () => {
      const next = { ...picks, [index]: choice };
      setPending(null);
      setPicks(next);
      setSaid(warmupAnnouncement(place, choice));
      // Seen here, so the dealer serves it last rather than in the first match.
      rememberRecentIds([place.id]);
      focusAfter.current = nextUnsolved(next, index, destinations.length) === null ? "cta" : "next";
    };
    if (settings.reducedMotion) {
      reveal();
      return;
    }
    setPending({ index, choice });
    verdictTimer.current = window.setTimeout(reveal, VERDICT_MS);
  };
  const showNext = () => {
    if (upNext === null) return;
    focusAfter.current = "quiz";
    setDestination(upNext);
  };
  const heroActionsRef = useRef<HTMLDivElement>(null);
  const [docked, setDocked] = useState(false);
  // The Play dock shows whenever the hero's own buttons are out of sight.
  useEffect(() => {
    const el = heroActionsRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setDocked(!entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const homeRef = useRef<HTMLElement>(null);
  const nameBotRef = useRef<HTMLSpanElement>(null);
  const [nameDraft, setNameDraft] = useState("");
  useRevealOnScroll(homeRef);
  // Depth under the mouse: the hero photo and the map cards shift against it.
  usePointerTilt(homeRef, ".journey-hero, .pack-card");
  const streetView = streetViewUsable();
  const counts = planCounts(
    planMatch(1, settings.matchLength, settings.atlas, [], { streetView }),
    streetView,
  );
  useEffect(() => {
    if (!loaded) return; // never write the defaults over what is stored
    document.documentElement.classList.toggle("hc", settings.highContrast);
    document.documentElement.classList.toggle("reduce-motion", settings.reducedMotion);
    void applyTheme(settings.theme);
    audio.setSettings(settings);
    saveSettings(settings);
  }, [settings, loaded]);
  // Where the name prompt leads once answered: a solo game or a streak.
  const afterName = useRef<"/play" | "/streak">("/play");
  const play = (to: "/play" | "/duel" | "/streak" | "/party") => {
    audio.unlock();
    audio.play("click");
    // First solo game: ask what to call the player, so rounds and results say
    // their name rather than "Traveler". Asked once; skipping is fine.
    if ((to === "/play" || to === "/streak") && !settings.namePrompted) {
      afterName.current = to;
      setPanel("name");
      return;
    }
    // A new player's first solo game opens with How to play (once, skippable).
    if (to === "/play" && offerTutorial(settings, stats)) {
      setPanel("first-run");
      return;
    }
    navigate(to);
  };
  const startWithName = (name: string | null) => {
    const next = {
      ...settings,
      namePrompted: true,
      ...(name?.trim() ? { displayName: sanitizeName(name) } : {}),
    };
    // Saved now, not in the effect: the match route reads settings on mount.
    saveSettings(next);
    setSettings(next);
    if (afterName.current === "/play" && offerTutorial(next, stats)) {
      setPanel("first-run");
      return;
    }
    setPanel(null);
    navigate(afterName.current);
  };
  // How to play counts as seen however it was left: finished, skipped or closed.
  const closeTutorial = (then?: "/play") => {
    const next = { ...settings, tutorialSeen: true };
    saveSettings(next);
    setSettings(next);
    setPanel(null);
    if (then) navigate(then);
  };
  const choose = (preset: "sa-nl" | "world" | "custom") => {
    if (preset === "custom") {
      setPanel("atlas");
      return;
    }
    setSettings((s) => ({ ...s, atlas: sanitizeAtlas({ preset }) }));
  };
  // What each map holds, from the same pool the dealer uses.
  const packFacts = useMemo(
    () => ({
      "sa-nl": atlasFactsLine(atlasFacts(sanitizeAtlas({ preset: "sa-nl" }), streetView)),
      world: atlasFactsLine(atlasFacts(sanitizeAtlas({ preset: "world" }), streetView)),
    }),
    [streetView],
  );
  const ownFacts = useMemo(
    () => atlasFactsLine(atlasFacts(settings.atlas, streetView)),
    [settings.atlas, streetView],
  );
  const cards = [
    {
      id: "sa-nl",
      name: "South Africa × Netherlands",
      subtitle: "THE ORIGINAL",
      // Both countries, split on a diagonal. Neither is a warm-up photo:
      // under this name one would answer the question above it.
      srcs: ["/generated/card-cape.jpg", "/generated/card-amsterdam.jpg"],
      ph: "linear-gradient(100deg,#262b44 0%,#6a5058 38%,#9a6a42 50%,#3a2c22 62%,#17171c 100%)",
      meta: packFacts["sa-nl"],
      icon: Compass,
    },
    {
      id: "world",
      name: "World tour",
      subtitle: "BEYOND THE FAMILIAR",
      srcs: ["/locations/loc_118-960.jpg"],
      ph: WARMUP_PLACES[1].ph,
      meta: packFacts.world,
      icon: Globe2,
    },
    {
      id: "custom",
      name: "Your own adventure",
      subtitle: "COUNTRIES & CITIES",
      srcs: ["/locations/loc_105-960.jpg"],
      ph: WARMUP_PLACES[2].ph,
      meta: "Pick countries and cities",
      icon: SlidersHorizontal,
    },
  ] as const;
  const mapName = atlasLabel(settings.atlas);
  const mapShort = atlasShortLabel(settings.atlas);
  const placesLabel = `${plural(counts.earth, "place")}${counts.space ? ` + ${counts.space} in space` : ""}`;
  const seconds = DIFFICULTY_SECONDS[settings.difficulty];
  return (
    <main ref={homeRef} className={cn("expedition-home", docked && "has-dock")}>
      <header className="expedition-nav">
        <a href="/" className="brand-lockup" aria-label="Atlas Duel home">
          <Compass size={32} strokeWidth={1.5} />
          <span>
            ATLAS<span className="text-accent">DUEL</span>
          </span>
        </a>
        <nav className="flex items-center gap-3 sm:gap-7" aria-label="Main navigation">
          {/* On phones the header is icons only, so it fits beside the wordmark. */}
          <button className="nav-link nav-help" aria-label="How to play" onClick={() => setPanel("help")}>
            <CircleHelp className="nav-help-icon" size={20} aria-hidden />
            <span className="nav-help-label">How to play</span>
          </button>
          {/* Your career, with your level on its badge. */}
          <button
            className="nav-link nav-career"
            aria-label={`Career, level ${levelOf(stats.xp ?? 0).level}`}
            onClick={() => navigate("/career")}
          >
            <LevelBadge level={levelOf(stats.xp ?? 0).level} />
            <span className="nav-career-label">Career</span>
          </button>
          <MusicHudButton />
          {/* Your bot is your settings: it watches you, and dozes if you wander off. */}
          <button
            type="button"
            className="nav-bot"
            aria-label="Settings"
            title="Settings and your bot"
            onClick={() => setPanel("settings")}
          >
            <PlayerAvatar id={settings.avatarId} size={36} sleepy track />
            <span className="nav-bot-gear" aria-hidden>
              <SettingsIcon size={11} />
            </span>
          </button>
        </nav>
      </header>
      <section
        className={cn("journey-hero", autoplay && "is-touring", panel !== null && "is-paused")}
        aria-label="Your next adventure"
        onPointerEnter={() => setHeld(true)}
        onPointerLeave={() => setHeld(false)}
        onFocus={() => setHeld(true)}
        onBlur={() => setHeld(false)}
      >
        {/* The photo's colours stand in until it arrives. */}
        <i className="journey-ph" style={{ background: featured.ph }} aria-hidden />
        {/* All three stay mounted so the change is a crossfade, not a cut.
            Phones get a slice cut to their frame, laptops a 1280px copy;
            the queries match the preloads in index.html, so the first photo
            is fetched once. */}
        {destinations.map((place, index) => (
          <picture key={place.src}>
            <source media="(max-width: 640px)" srcSet={place.phoneSrc} />
            <img
              ref={(el) => {
                // Already in the cache: onLoad may have fired before React listened.
                if (el?.complete && el.naturalWidth > 0) markArrived(index);
              }}
              className={cn(
                "journey-image",
                index === destination && "is-active",
                arrived[index] && "is-loaded",
              )}
              src={place.src}
              srcSet={heroSrcSet(place)}
              sizes={HERO_SIZES}
              // Never named before it is answered: the photo is the question.
              alt={
                index !== destination
                  ? ""
                  : picks[index] !== undefined
                    ? `${place.name}, ${place.country}`
                    : "Featured photo"
              }
              aria-hidden={index !== destination}
              fetchPriority={index === 0 ? "high" : "low"}
              onLoad={() => markArrived(index)}
              // A photo that never comes must not hold the tour for good.
              onError={() => markArrived(index)}
            />
          </picture>
        ))}
        <div className="journey-shade" />
        <FlightPath still={settings.reducedMotion} burst={burst} paused={panel !== null} />
        <div className="journey-copy">
          <p className="eyebrow">
            <span className="status-dot" /> THE WORLD IS YOUR PLAYGROUND
          </p>
          <h1>
            <WordRise text="Go somewhere" delay={120} />
            <br />
            <span className="serif-word">
              <WordRise text="unexpected." delay={300} />
              <BrushUnderline delay={750} />
            </span>
          </h1>
          <p>
            A little instinct. A few clues.
            <br />A whole world to discover.
          </p>
          <div ref={heroActionsRef} className="hero-actions">
            {/* Once the warm-up is done, the light sweeps across it straight away. */}
            <Button
              ref={ctaRef}
              size="lg"
              className={cn("cta-shine", allSolved && "is-cue")}
              onClick={() => play("/play")}
            >
              Let’s explore <ArrowRight size={19} />
            </Button>
            <Button size="lg" variant="secondary" onClick={() => play("/duel")}>
              <Users size={17} /> Duel a friend
            </Button>
          </div>
          {/* What a solo game will be, each part one tap from where it is changed. */}
          <div className="hero-setup" role="group" aria-label="Game setup">
            <button type="button" className="setup-chip" onClick={() => setPanel("atlas")}>
              <Globe2 size={14} aria-hidden />
              <span className="sr-only">Map: </span>
              <span key={mapShort} className="setup-chip-value journey-swap">
                {mapShort}
              </span>
              <span className="sr-only">
                {mapShort !== mapName ? ` (${mapName})` : ""}. Change map
              </span>
              <ChevronDown size={12} aria-hidden />
            </button>
            <button type="button" className="setup-chip" onClick={() => setPanel("settings")}>
              <MapPin size={14} aria-hidden />
              <span key={placesLabel} className="setup-chip-value journey-swap">
                {placesLabel}
              </span>
              <span className="sr-only"> per match. Change</span>
              <ChevronDown size={12} aria-hidden />
            </button>
            <button type="button" className="setup-chip" onClick={() => setPanel("settings")}>
              <Timer size={14} aria-hidden />
              <span key={seconds} className="setup-chip-value journey-swap">
                {seconds}s
              </span>
              <span className="sr-only"> per guess. Change</span>
              <ChevronDown size={12} aria-hidden />
            </button>
          </div>
        </div>
        <div className={cn("journey-destination", solved ? "is-solved" : "is-asking")}>
          <p key={`${destination}-${solved}`} className="journey-label journey-swap">
            <MapPin size={14} aria-hidden />
            {solved ? featured.country : "Where is this?"}
          </p>
          {solved ? (
            <div key={`answer-${destination}`} className="hero-answer">
              <h2 className="journey-swap">{featured.name}</h2>
              <p className="hero-answer-note journey-swap is-late">
                <b
                  className={cn(
                    "hero-quiz-verdict",
                    !isRightPick(featured, picks[destination]) && "is-miss",
                  )}
                >
                  {warmupVerdict(featured, picks[destination])}
                </b>{" "}
                <span className="hero-answer-line">{featured.note}</span>
              </p>
              {upNext !== null ? (
                <button
                  ref={nextRef}
                  type="button"
                  className="nav-link hero-next journey-swap is-late"
                  onClick={showNext}
                >
                  Next photo <ArrowRight size={15} aria-hidden />
                </button>
              ) : (
                <p className="hero-quiz-done journey-swap is-late">
                  {warmupSummary(warmupRight(destinations, picks), destinations.length)}
                </p>
              )}
            </div>
          ) : (
            <div key={`quiz-${destination}`} className="hero-ask">
              <div
                ref={quizRef}
                className="hero-quiz"
                role="group"
                aria-label="Guess the country in this photo"
              >
                {featured.options.map((option, i) => {
                  const shown = pending?.index === destination ? pending : null;
                  const right = option === featured.country;
                  return (
                    <button
                      key={option}
                      type="button"
                      className={cn(
                        "hero-quiz-chip",
                        shown?.choice === option && (right ? "is-right" : "is-wrong"),
                        shown && shown.choice !== option && right && "is-answer",
                      )}
                      style={{ "--i": i } as React.CSSProperties}
                      onClick={() => answer(option)}
                    >
                      {option}
                      {/* On the chip's corner, so marking it right never widens it and
                          pushes the last answer onto a second row. */}
                      {shown?.choice === option && right && (
                        <span className="hero-quiz-tick" aria-hidden>
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <p className="hero-ask-hint">A warm-up. No clock, no score.</p>
            </div>
          )}
          <div className="destination-switcher" role="group" aria-label="Featured photos">
            {destinations.map((place, index) => {
              const pick = picks[index];
              return (
                <button
                  key={place.id}
                  type="button"
                  aria-label={
                    pick === undefined
                      ? `Photo ${index + 1}`
                      : `Photo ${index + 1}: ${place.name}, ${place.country}`
                  }
                  aria-pressed={index === destination}
                  onClick={() => {
                    setTouring(false);
                    setDestination(index);
                  }}
                >
                  <img src={place.thumbSrc} alt="" style={{ background: place.ph }} />
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  {pick !== undefined && (
                    <b
                      className={cn("dest-badge", isRightPick(place, pick) ? "is-right" : "is-wrong")}
                      aria-hidden
                    >
                      {isRightPick(place, pick) ? <Check size={9} /> : <X size={9} />}
                    </b>
                  )}
                  {index === destination && autoplay && (
                    <i
                      key={destination}
                      className="destination-progress"
                      style={{ animationDuration: `${DESTINATION_MS}ms` }}
                    />
                  )}
                </button>
              );
            })}
          </div>
          {/* The link's address names the place, so it waits for the answer too. */}
          {solved ? (
            <a href={featured.source} target="_blank" rel="noreferrer" className="journey-credit">
              Photo: Wikimedia contributors ↗
            </a>
          ) : (
            <span className="journey-credit">Photo: Wikimedia contributors</span>
          )}
        </div>
        <p className="sr-only" aria-live="polite">
          {said}
        </p>
      </section>
      {/* How it works for a new player, their career for everyone else. Read
          from storage after mount; the slot keeps some height meanwhile. */}
      <div className="home-brief-slot">
        {loaded && (
          <HomeBrief
            key={isNewPlayer(stats) ? "new" : "back"}
            settings={settings}
            stats={stats}
            onRules={() => setPanel("help")}
            onCareer={() => navigate("/career")}
          />
        )}
      </div>
      <section className="expedition-packs" aria-labelledby="atlas-title">
        <div className="section-heading" data-reveal>
          <h2 id="atlas-title" className="packs-title">
            {/* Turns to face whichever map you pick. */}
            <DotGlobe
              className="packs-globe"
              reducedMotion={settings.reducedMotion}
              paused={panel !== null}
              {...globeForAtlas(settings.atlas)}
            />
            Choose your playground.
          </h2>
          <button className="nav-link" onClick={() => setPanel("atlas")}>
            Explore maps <ArrowRight size={15} />
          </button>
        </div>
        <div className="pack-grid">
          {cards.map((card, cardIndex) => {
            const selected =
              card.id === "custom"
                ? !["sa-nl", "world"].includes(settings.atlas.preset)
                : settings.atlas.preset === card.id;
            return (
              <button
                className={cn("pack-card", selected && "is-selected", card.srcs.length > 1 && "is-split")}
                key={card.id}
                data-reveal
                // The photo's colours hold its place until it arrives.
                style={{ "--i": cardIndex, background: card.ph } as React.CSSProperties}
                aria-pressed={selected}
                onClick={() => choose(card.id)}
              >
                {card.srcs.map((src, i) => (
                  <img
                    key={src}
                    src={src}
                    alt=""
                    loading="lazy"
                    className={card.srcs.length > 1 ? (i ? "pack-split-b" : "pack-split-a") : undefined}
                  />
                ))}
                {/* The seam is drawn, not left to the two clipped edges, so it
                    stays one clean line at any card size. */}
                {card.srcs.length > 1 && (
                  <svg className="pack-seam" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
                    <line x1="60" y1="0" x2="40" y2="100" vectorEffect="non-scaling-stroke" />
                  </svg>
                )}
                <div className="pack-shade" />
                <div className="pack-top">
                  <span className="pack-label">{card.subtitle}</span>
                  <span className="pack-check">
                    {selected ? <Check size={16} /> : <card.icon size={16} />}
                  </span>
                </div>
                <div className="pack-copy">
                  <h3>{card.name}</h3>
                  <span className="pack-meta">
                    {card.id === "custom" && selected ? ownFacts : card.meta}
                    {selected && <b> · Selected</b>}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>
      {/* Every other way in, each tile one control with a picture of what it is. */}
      <section className="mode-section" aria-labelledby="modes-title">
        <div className="section-heading mode-heading" data-reveal>
          <h2 id="modes-title">More ways to play.</h2>
        </div>
        <div className="mode-grid">
          <button
            type="button"
            className="mode-tile is-duel"
            data-reveal
            style={{ "--i": 0 } as React.CSSProperties}
            onClick={() => play("/duel")}
          >
            <span className="mode-copy">
              <strong>Duel</strong>
              <small>Same places, head to head.</small>
              <em>Online · vs Grok the bot · pass and play</em>
              <span className="mode-go">
                <span className="mode-go-label">Find a rival</span> <ArrowRight size={15} aria-hidden />
              </span>
            </span>
            {/* You against Grok; they lean in when the tile is pointed at. */}
            <span className="mode-art" aria-hidden>
              <span className="mode-duo">
                <PlayerAvatar id={settings.avatarId} size={44} gaze={false} live={!settings.reducedMotion} />
                <b className="mode-vs">VS</b>
                <PlayerAvatar id="grok" size={44} gaze={false} live={!settings.reducedMotion} />
              </span>
            </span>
          </button>
          <button
            type="button"
            className="mode-tile is-streak"
            data-reveal
            style={{ "--i": 1 } as React.CSSProperties}
            onClick={() => play("/streak")}
          >
            <span className="mode-copy">
              <strong>Country Streak</strong>
              <small>Name the country. One miss ends the run.</small>
              <em>
                {stats.bestCountryStreak
                  ? `Your best: ${stats.bestCountryStreak} in a row`
                  : "How far can you get?"}
              </em>
              <span className="mode-go">
                <span className="mode-go-label">Start a streak</span> <ArrowRight size={15} aria-hidden />
              </span>
            </span>
            {/* A chain of countries lighting up one by one, the flame at its end. */}
            <span className="mode-art" aria-hidden>
              <span className="mode-chain-wrap">
                <ol className="mode-chain">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <li key={i} style={{ "--i": i } as React.CSSProperties} />
                  ))}
                </ol>
                <span className="mode-flame">
                  <Flame size={22} />
                </span>
              </span>
              <span className="mode-count">×{stats.bestCountryStreak || 5}</span>
            </span>
          </button>
          <button
            type="button"
            className="mode-tile is-party"
            data-reveal
            style={{ "--i": 2 } as React.CSSProperties}
            onClick={() => play("/party")}
          >
            <span className="mode-copy">
              <strong>Party</strong>
              <small>One room, the same places, one table to climb.</small>
              <em>2–{PARTY_MAX_PLAYERS} players · share a code</em>
              <span className="mode-go">
                <span className="mode-go-label">Start a party</span> <ArrowRight size={15} aria-hidden />
              </span>
            </span>
            {/* A room filling up: still bots, bobbing on their own beat. */}
            <span className="mode-art" aria-hidden>
              <span className="mode-crowd">
                {PARTY_CROWD.map((id, i) => (
                  <span key={id} style={{ "--i": i } as React.CSSProperties}>
                    <PlayerAvatar id={id} size={30} live={false} gaze={false} />
                  </span>
                ))}
              </span>
            </span>
          </button>
        </div>
      </section>
      <footer className="expedition-footer">
        <span>
          <Compass size={16} />
          {playableLocations(streetView).length} places. Endless perspective.
        </span>
        {stats.personalBest > 0 ? (
          <span>
            <Trophy size={15} className="text-accent" /> Personal best{" "}
            {stats.personalBest.toLocaleString()}
          </span>
        ) : (
          <span>No account. Just curiosity.</span>
        )}
      </footer>
      <PlayDock
        docked={docked}
        mapLabel={mapName}
        mapShort={mapShort}
        places={placesLabel}
        seconds={seconds}
        onChangeMap={() => setPanel("atlas")}
        onPlay={() => play("/play")}
      />
      {panel === "atlas" && (
        <ModalShell titleId="atlas-title-modal" onClose={() => setPanel(null)} wide>
          <div className="flex justify-between items-center mb-6">
            <h2 id="atlas-title-modal" className="font-display text-2xl">
              Where to?
            </h2>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close maps"
              onClick={() => setPanel(null)}
            >
              <X size={20} />
            </Button>
          </div>
          <AtlasPicker
            value={settings.atlas}
            reducedMotion={settings.reducedMotion}
            onChange={(atlas) => setSettings({ ...settings, atlas })}
          />
          <Button className="w-full mt-6" onClick={() => setPanel(null)}>
            Save map <Check size={18} />
          </Button>
        </ModalShell>
      )}
      {panel === "settings" && (
        <SettingsPanel settings={settings} onChange={setSettings} onClose={() => setPanel(null)} />
      )}
      {panel === "help" && <Tutorial onClose={() => closeTutorial()} />}
      {panel === "first-run" && (
        <Tutorial onClose={() => closeTutorial()} onPlay={() => closeTutorial("/play")} />
      )}
      {panel === "name" && (
        <ModalShell titleId="name-prompt-title" onClose={() => setPanel(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              startWithName(new FormData(e.currentTarget).get("name") as string);
            }}
          >
            <h2 id="name-prompt-title" className="font-display text-2xl">
              What should we call you?
            </h2>
            <p className="mt-2 text-sm text-muted">
              Build your bot and name it. It goes on your pin, every round and the scoreboard.
            </p>
            {/* Name first (it is the one thing asked); the bot builder is optional. */}
            <div className="mt-5 flex items-center gap-3">
              {/* The bot perks up once it has a name, and bobs as you type it. */}
              <span ref={nameBotRef} className="inline-flex">
                <PlayerAvatar
                  id={settings.avatarId}
                  size={56}
                  track
                  mood={nameDraft.trim() ? "happy" : "neutral"}
                />
              </span>
              <Input
                name="name"
                aria-label="Your name"
                placeholder="Name your bot"
                maxLength={24}
                autoComplete="nickname"
                data-autofocus
                onChange={(e) => {
                  setNameDraft(e.target.value);
                  if (!settings.reducedMotion)
                    nameBotRef.current?.animate(
                      [
                        { transform: "none" },
                        { transform: "translateY(-5px) rotate(-4deg)" },
                        { transform: "none" },
                      ],
                      { duration: 260, easing: "ease-out" },
                    );
                }}
              />
            </div>
            <AvatarBuilder
              className="mt-5"
              value={sanitizeAvatar(settings.avatarId)}
              onChange={(avatarId) => setSettings((s) => ({ ...s, avatarId }))}
            />
            <div className="mt-5 flex gap-3">
              <Button type="submit" className="flex-1">
                Let’s go <ArrowRight size={17} />
              </Button>
              <Button type="button" variant="ghost" onClick={() => startWithName(null)}>
                Skip
              </Button>
            </div>
          </form>
        </ModalShell>
      )}
    </main>
  );
}
