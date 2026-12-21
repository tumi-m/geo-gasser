import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@/lib/navigation";
import {
  Eye,
  Map,
  ScanEye,
  Maximize,
  Minimize,
  Flame,
  Pause as PauseIcon,
  Settings as SettingsIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  atlasLabel,
  activeEnvironment,
  activeLocation,
  activeScene,
  audio,
  createLobbyState,
  getLocation,
  grokGuess,
  endsRound,
  feedbackHeadline,
  finalCount,
  grokThinkMs,
  GROK_BOT_ID,
  GROK_BOT_NAME,
  isRound4,
  streetViewTarget,
  streetViewStatus,
  streetViewUsable,
  streetViewWhy,
  streetViewArrived,
  STREET_VIEW_SEARCHING,
  canSwapPlace,
  locationAt,
  locationCountryLabel,
  placeCity,
  scoreStreak,
  QUESTIONS_PER_ROUND,
  questionInRound,
  ROUND4_3D_LIVE,
  TOTAL_QUESTIONS,
  loadSettings,
  damageMultiplier,
  isHealthDuel,
  matchOver,
  MOVEMENT_NAME,
  START_HEALTH,
  levelOf,
  isParty,
  seatLimit,
  PARTY_ADVANCE_SEC,
  partyStandings,
  lockedCount,
  movementOf,
  placeByPlace,
  streakCount,
  streakTone,
  roundMoment,
  loadStats,
  isNewBest,
  previousBest,
  randomSeed,
  loadRecentIds,
  recordMatch,
  recordStreak,
  recordCareer,
  nationOf,
  ROUND_MAX,
  type CareerAward,
  type MatchSummary,
  rememberRecentIds,
  reduce,
  remainingSeconds,
  responsiveSceneSrcSet,
  ROUND_DURATION_SEC,
  SCENE_SIZES,
  saveSettings,
  sanitizeAvatar,
  toPublicSnapshot,
  type GameSettings,
  type LatLng,
  type ForfeitCause,
  type MatchEvent,
  type MatchState,
  stageCues,
  clockShare,
  introExitMs,
  KICKOFF_MS,
  canStartIntro,
  dockKey,
  ranOutOfTime,
} from "@/lib/game";
import {
  awaitsLateLock,
  type ClockReading,
  isNews,
  LATE_LOCK_GRACE_MS,
  lockTime,
  matchesQuestion,
  mergeHostSnapshot,
  missesHistory,
  readHostClock,
  scenesPending,
  slimSnapshot,
  snapshotFor,
} from "@/lib/multiplayer/sync";
import { forgetFollowedHost, loadFollowedHost, saveFollowedHost, tabStorage } from "@/lib/multiplayer/follow";
import {
  droppedEvent,
  goodbyeEvent,
  guestGraceMs,
  HOST_GONE_AFTER_MS,
  hostContact,
  hostLeftNotice,
  hostMissing,
  hostNotice,
  isHostGoodbye,
  lostTouchNotice,
  rematchSeats,
  rivalGoneNotice,
  waitsForGuest,
  yieldsRoomTo,
} from "@/lib/multiplayer/room-life";
import { anyPlacePlayed, fastestAccurate, firstRecordOf, forfeited, matchRecordKey, statsSeatOf } from "@/lib/game/match-record";
import { handOffNote } from "@/lib/game/handoff";
import {
  isWireMessage,
  sanitizeName,
  useMatchRoom,
  useP2PRoom,
  type WireMessage,
} from "@/lib/multiplayer";
import { GuessMap } from "./guess-map";
import { MusicHudButton } from "./music-player";
import { PlayerAvatar } from "./player-avatar";
import { RevealOverlay } from "./reveal-sequence";
import { RollingScore } from "./rolling-score";
import { useMusic } from "@/lib/music/use-music";
import { LockStamp } from "./lock-stamp";
import { PointsFly } from "./points-fly";
import { PointsPot } from "./points-pot";
import { PauseMenu } from "./pause-menu";
import { leavePrompt, pauseFacts } from "@/lib/game/leave";
import { HandOffOverlay } from "./hand-off-overlay";
import { VsFaceoff } from "./vs-faceoff";
import { PartyRoom, RoomRefused } from "./party-room";
import { DuelRoom } from "./duel-room";
import { forgetJoinedByCode } from "./join-by-code";
import { PartyBoard, PartyHud, PartyRollCall, PartyRoundSplash } from "./party-bits";
import { usePartyCountdown } from "./use-party-countdown";
import { RoundIntro } from "./round-intro";
import { RoundSplash } from "./round-splash";
import { RoundSummarySplash } from "./round-summary-splash";
import { SceneExplorer } from "./scene-explorer";
import { StreetViewScene } from "./street-view-scene";
import { SettingsPanel } from "./settings-panel";
import { MatchMeta, QuestionMark, RoundPips, TimerRing } from "./timer-ring";
import { ScoreTally } from "./score-tally";
import { FinalResults } from "./final-results";
import { cn } from "@/lib/utils";
import { warmMap } from "@/lib/map/warm";
import { sceneFile } from "@/lib/new-release";
import { applyTheme, useTheme } from "@/lib/theme";

// three.js and the reconstruction scene load only when a round needs them, so
// flat-photo matches (most of them) never download the 3D code.
const panoViewer = () => import("./pano-viewer");
const round4Scene = () => import("./round4-scene");
// The cosmos round (Voyage and Odyssey only) loads its painters on demand.
const cosmosScene = () => import("@/components/motion/cosmos-scene");
const cosmicRuler = () => import("./cosmic-ruler");
const PanoViewer = lazy(() => sceneFile(panoViewer).then((m) => ({ default: m.PanoViewer })));
const Round4Scene = lazy(() => sceneFile(round4Scene).then((m) => ({ default: m.Round4Scene })));
const CosmosScene = lazy(() => sceneFile(cosmosScene).then((m) => ({ default: m.CosmosScene })));
const CosmicRuler = lazy(() => sceneFile(cosmicRuler).then((m) => ({ default: m.CosmicRuler })));

function applyDocumentSettings(settings: GameSettings) {
  document.documentElement.classList.toggle("hc", settings.highContrast);
  document.documentElement.classList.toggle("reduce-motion", settings.reducedMotion);
  void applyTheme(settings.theme);
  audio.setSettings(settings);
  saveSettings(settings);
}

export function MatchApp({
  mode,
  roomCode,
  duelKind = "online",
  streak = false,
  party = false,
}: {
  mode: "solo" | "duel";
  roomCode?: string;
  duelKind?: "online" | "bot" | "hotseat";
  /** A party room: up to twenty players in one online room, run by its host. */
  party?: boolean;
  /** Country Streak: a solo run that ends on the first wrong country. */
  streak?: boolean;
}) {
  const navigate = useNavigate();
  const theme = useTheme();
  const mono = theme === "mono";
  // The small status chips under the clock: solid squares in Mono.
  const hudChip = mono ? "bg-bg" : "rounded-full bg-bg/75";
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [showSettings, setShowSettings] = useState(false);
  // A room link skips the home page: the map's files arrive in the room.
  useEffect(() => warmMap(), []);
  const [state, setState] = useState<MatchState>(() => createLobbyState());
  // The cosmos rounds' files are fetched as the match starts: a Voyage or an
  // Odyssey (MATCH_LENGTH) meets them long after, and a release in between
  // would have taken them away.
  const cosmosAhead =
    state.roundStartedAtMs != null &&
    !state.streak &&
    (state.matchLength === "extended" || state.matchLength === "full");
  useEffect(() => {
    if (!cosmosAhead) return;
    for (const load of [cosmosScene, cosmicRuler]) void load().catch(() => {});
  }, [cosmosAhead]);
  const [remaining, setRemaining] = useState(ROUND_DURATION_SEC);
  const [expanded, setExpanded] = useState(false);
  const [exploring, setExploring] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);
  const gameRoot = useRef<HTMLElement>(null);
  // Phones place the photo below the HUD instead of under it (styles.css),
  // so nothing in the frame hides behind the timer and score.
  const measureHud = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const root = el.parentElement;
    const set = () =>
      root?.style.setProperty("--atlas-hud-h", `${Math.round(el.offsetTop + el.offsetHeight)}px`);
    set();
    const observer = new ResizeObserver(set);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Reading `document` during render made the server emit nothing where the
  // client emitted a button, and React threw out the whole match tree on
  // hydration. Decide after mount, when both sides already agree.
  const [canFullscreen, setCanFullscreen] = useState(false);
  useEffect(() => {
    setCanFullscreen(document.fullscreenEnabled);
    const changed = () => setFullScreen(document.fullscreenElement === gameRoot.current);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await gameRoot.current?.requestFullscreen();
    } catch {
      /* Unsupported browsers keep the normal viewport. */
    }
  };
  const [shutter, setShutter] = useState(0);
  const [shake, setShake] = useState(false);
  const [panoFailed, setPanoFailed] = useState(false);
  // Street View where it is configured and covers the place; the photo is one
  // tap away, and takes over if there is no panorama nearby.
  // The scene whose Street View failed. Keyed to the scene, not a flag, so a
  // failure on one place never carries over to the next before it has tried.
  const [streetFailedSrc, setStreetFailedSrc] = useState<string | null>(null);
  // Every place opens on its photo; Street View is one press away.
  const [viewSource, setViewSource] = useState<"street" | "photo">("photo");
  const [scene3dFailed, setScene3dFailed] = useState(false);
  const [pendingLock, setPendingLock] = useState<{
    roundStartedAtMs?: number;
    questionIndex: number;
    lat: number;
    lng: number;
    /** When Lock was pressed, in the host's clock: said again with every resend. */
    lockedAt?: number;
  } | null>(null);
  const clockOffset = useRef(0);
  // A peer-to-peer guest's recent readings of its host's clock, and whose.
  const hostClock = useRef<{ from: string; readings: ClockReading[] }>({ from: "", readings: [] });
  const statsRecorded = useRef(false);
  // A record beaten by the match that just ended, keyed by its seed so a
  // rematch's results never show the last match's news.
  const [beatBest, setBeatBest] = useState<{ seed: number; previous: number } | null>(null);
  // The record for this length from before the match was recorded (null when
  // there was none): the results measure the new score against it.
  const [priorBest, setPriorBest] = useState<{ seed: number; best: number | null } | null>(null);
  // What the match added to the career (XP, levels, medals), keyed the same way.
  const [careerAward, setCareerAward] = useState<{ seed: number; award: CareerAward } | null>(null);
  const lastUrgentRef = useRef<number | null>(null);
  const name = sanitizeName(settings.displayName);
  const avatarId = sanitizeAvatar(settings.avatarId);
  const selfIdRef = useRef(`solo-${Math.random().toString(36).slice(2, 8)}`);
  const matchServerUrl =
    (import.meta.env.VITE_MATCH_SERVER_URL as string | undefined)?.trim() || "";
  const serverMode = mode === "duel" && duelKind === "online" && Boolean(matchServerUrl);
  // This browser's secret for the match server, which hashes it into the
  // player id everyone sees. It is a credential: never shown, never sent to
  // another player, and not an id (the server's welcome gives that).
  const playerKeyRef = useRef<string>("");
  if (!playerKeyRef.current && typeof window !== "undefined") {
    const key = "atlas-player-key";
    try {
      playerKeyRef.current = sessionStorage.getItem(key) ?? "";
    } catch {
      /* Storage may be unavailable. */
    }
    if (!playerKeyRef.current) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      playerKeyRef.current = `k-${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
      try {
        sessionStorage.setItem(key, playerKeyRef.current);
      } catch {
        /* Keep the in-memory identity. */
      }
    }
  }

  // Party rooms are their own namespace: a duel link with the same code is
  // a different room, on both transports.
  const p2pRoom = roomCode ? `atlas-${party ? "party-" : ""}${roomCode}` : "atlas-idle";
  const p2pOn = mode === "duel" && duelKind === "online" && Boolean(roomCode) && !serverMode;
  // The host this tab followed before a reload (follow.ts). Until that host's
  // next snapshot names it again, the page is its guest: it never asks the
  // relay for the room, so a sleeping host cannot lose it to a reload.
  const [followed, setFollowed] = useState<string | null>(() =>
    p2pOn ? loadFollowedHost(tabStorage(), p2pRoom, Date.now()) : null,
  );
  const p2p = useP2PRoom({
    room: p2pRoom,
    name,
    enabled: p2pOn,
    // A party's guests connect to the host only: 19 links, not 190.
    star: party,
    // Once the room exists, its host is whoever the game says, not whoever
    // holds the relay's lease: the lease only decides who opens a room.
    hub: state.hostId || followed || null,
  });
  const socket = useMatchRoom({
    url: matchServerUrl || undefined,
    room: roomCode && party ? `PARTY${roomCode}` : roomCode,
    name,
    avatarId,
    playerKey: playerKeyRef.current,
    difficulty: settings.difficulty,
    matchLength: settings.matchLength,
    atlas: settings.atlas,
    streetView: streetViewUsable(),
    movement: settings.movement,
    duelRule: settings.duelRule,
    party,
    enabled: serverMode,
  });
  const {
    selfId: p2pSelfId,
    hostId: p2pHostId,
    peers: p2pPeers,
    joined: p2pJoined,
    error: p2pError,
    send: p2pSend,
    leaveForGood: p2pLeaveForGood,
    onMessage: p2pOnMessage,
  } = p2p;
  const {
    selfId: socketSelfId,
    joined: socketJoined,
    connected: socketConnected,
    send: socketSend,
    onMessage: socketOnMessage,
  } = socket;
  const selfId =
    mode === "duel" && duelKind === "online"
      ? serverMode
        ? // Until the server's welcome names this player, nobody is "me".
          socketSelfId || "p-unseated"
        : p2pSelfId
      : selfIdRef.current;
  // Whom this page follows before its state names a host (after a reload).
  const following = !serverMode && followed && followed !== selfId ? followed : null;
  const hostRef = useRef(false);
  // The relay assigns one owner even when both players open an invite directly.
  // Router history is only a navigation hint, never room ownership.
  hostRef.current =
    mode === "solo" ||
    duelKind !== "online" ||
    (!serverMode &&
      (state.hostId === selfId || (state.phase === "lobby" && p2pHostId === selfId && !following)));
  const stateRef = useRef(state);
  stateRef.current = state;

  const dispatch = useCallback((event: MatchEvent) => {
    setState((s) => reduce(s, event));
  }, []);

  useEffect(() => {
    applyDocumentSettings(settings);
  }, [settings]);

  const adoptSnapshot = useCallback(
    (incoming: MatchState, as = selfId) => {
      setState((prev) => mergeHostSnapshot(prev, incoming, as));
    },
    [selfId],
  );

  const bootRef = useRef(false);

  useEffect(() => {
    if (mode !== "solo" || bootRef.current) return;
    bootRef.current = true;
    dispatch({
      type: "CREATE_SOLO",
      playerId: selfId,
      name,
      avatarId,
      seed: randomSeed(),
      now: performance.now(),
      difficulty: settings.difficulty,
      matchLength: settings.matchLength,
      atlas: settings.atlas,
      avoidLocationIds: loadRecentIds(),
      streetView: streetViewUsable(),
      movement: settings.movement,
      streak,
    });
  }, [
    settings.movement,
    streak,
    mode,
    selfId,
    name,
    avatarId,
    dispatch,
    settings.difficulty,
    settings.matchLength,
    settings.atlas,
  ]);

  useEffect(() => {
    if (mode !== "duel" || bootRef.current) return;
    if (duelKind === "bot") {
      bootRef.current = true;
      hostRef.current = true;
      dispatch({
        type: "CREATE_LOCAL_DUEL",
        seed: randomSeed(),
        now: Date.now(),
        difficulty: settings.difficulty,
        matchLength: settings.matchLength,
        atlas: settings.atlas,
        avoidLocationIds: loadRecentIds(),
        streetView: streetViewUsable(),
        movement: settings.movement,
        duelRule: settings.duelRule,
        seats: [
          { id: selfId, name, avatarId },
          { id: GROK_BOT_ID, name: GROK_BOT_NAME, avatarId: "grok", kind: "bot" },
        ],
      });
      return;
    }
    if (duelKind === "hotseat") {
      bootRef.current = true;
      hostRef.current = true;
      let guest = { name: "Rival", avatarId: "canal" };
      try {
        const raw = sessionStorage.getItem("atlas-hotseat-v1");
        if (raw) guest = { ...guest, ...JSON.parse(raw) };
      } catch {
        /* ignore */
      }
      dispatch({
        type: "CREATE_LOCAL_DUEL",
        hotseat: true,
        seed: randomSeed(),
        now: Date.now(),
        difficulty: settings.difficulty,
        matchLength: settings.matchLength,
        atlas: settings.atlas,
        avoidLocationIds: loadRecentIds(),
        streetView: streetViewUsable(),
        movement: settings.movement,
        duelRule: settings.duelRule,
        seats: [
          { id: selfId, name, avatarId },
          { id: "seat-2", name: guest.name, avatarId: sanitizeAvatar(guest.avatarId) },
        ],
      });
    }
  }, [
    settings.movement,
    settings.duelRule,
    mode,
    duelKind,
    selfId,
    name,
    avatarId,
    dispatch,
    settings.difficulty,
    settings.matchLength,
    settings.atlas,
  ]);

  useEffect(() => {
    if (mode !== "duel" || duelKind !== "online" || serverMode) return;
    // A page that follows another host never opens (or resumes) a room here.
    if (p2pHostId === selfId && state.phase === "lobby" && !following) {
      hostRef.current = true;
      try {
        const raw = sessionStorage.getItem(`atlas-host:${party ? "party:" : ""}${roomCode}`);
        if (raw) {
          const saved = JSON.parse(raw, (_key, value) =>
            value === "__Infinity" ? Infinity : value,
          ) as MatchState;
          if (
            saved.hostId === selfId &&
            saved.roomCode === roomCode &&
            Date.now() - saved.lastEventAt < 2 * 60 * 60 * 1000
          ) {
            dispatch({ type: "HYDRATE", state: saved });
            return;
          }
        }
      } catch {
        /* A corrupt cache starts a fresh room. */
      }

      dispatch({
        type: "CREATE_DUEL",
        playerId: selfId,
        name,
        avatarId,
        roomCode: roomCode ?? "ROOM",
        seed: randomSeed(),
        now: Date.now(),
        difficulty: settings.difficulty,
        matchLength: settings.matchLength,
        atlas: settings.atlas,
        avoidLocationIds: loadRecentIds(),
        streetView: streetViewUsable(),
        movement: settings.movement,
        duelRule: settings.duelRule,
        party,
      });
    }
  }, [
    party,
    settings.movement,
    settings.duelRule,
    mode,
    duelKind,
    serverMode,
    p2pHostId,
    following,
    selfId,
    name,
    avatarId,
    roomCode,
    dispatch,
    state.phase,
    settings.difficulty,
    settings.matchLength,
    settings.atlas,
  ]);

  // Your rival locking in while you still think is news: a short pop says so.
  const opponentLocked = Boolean(
    state.players.find((p) => p.id !== selfId)?.locked,
  );
  const [rivalLockedAt, setRivalLockedAt] = useState(0);
  const sawRivalLock = useRef(false);
  useEffect(() => {
    // When the rival locks first the phase is "waiting_for_opponent": you.
    const live =
      state.phase === "round_active" ||
      state.phase === "player_locked" ||
      state.phase === "waiting_for_opponent";
    const mine = state.players.find((p) => p.id === selfId);
    if (opponentLocked && !sawRivalLock.current && live && !mine?.locked && duelKind !== "hotseat") {
      setRivalLockedAt(Date.now());
    }
    sawRivalLock.current = opponentLocked;
  }, [opponentLocked, state.phase, state.players, selfId, duelKind]);
  useEffect(() => {
    if (!rivalLockedAt) return;
    const id = window.setTimeout(() => setRivalLockedAt(0), 2400);
    return () => window.clearTimeout(id);
  }, [rivalLockedAt]);

  // Rematch handshake: the guest asks, the host accepts.
  const [rematchAsk, setRematchAsk] = useState<string | null>(null);
  const [rematchSent, setRematchSent] = useState(false);
  const rematchWord = useRef<WireMessage | null>(null);
  // Guests this host heard say goodbye, until they say hello again. A rival
  // missing from the results either left or only lost connection, and the
  // results say which (room-life.ts rivalGoneNotice).
  const [saidBye, setSaidBye] = useState<string[]>([]);
  // When the rival's rematch request was last heard (it is said again every
  // 2.5 s): a request that stopped is not a rival who is still there.
  const rematchAskAt = useRef(0);
  const finished = state.phase === "final_reveal" || state.phase === "match_complete";
  useEffect(() => {
    if (finished) return;
    setRematchAsk(null);
    setRematchSent(false);
    rematchWord.current = null;
  }, [finished]);

  // The host speaks every 2.5 s (the snapshot heartbeat below). A guest who
  // hears nothing for longer has lost the host: say so, instead of leaving a
  // round on screen that will never resolve.
  const lastHostWord = useRef(0);
  const [hostSilent, setHostSilent] = useState(false);
  // The host said goodbye (or vanished mid-duel): on this transport the room
  // goes with them. Read as a ref too: a late snapshot from that host is
  // dropped even before the next render.
  const [hostGone, setHostGone] = useState(false);
  const hostGoneRef = useRef(false);
  // A duel host off the relay for as long as it keeps a room: shown as gone,
  // but nothing is settled (the hostAway timer below says why).
  const [hostOverdue, setHostOverdue] = useState(false);
  const hostLeft = useCallback(() => {
    hostGoneRef.current = true;
    setHostGone(true);
    setFollowed(null);
    forgetFollowedHost(tabStorage(), p2pRoom);
  }, [p2pRoom]);
  // This player pressed Leave and the page is about to go. Until it does,
  // nothing may announce the player again: the room's answer to the goodbye
  // (the seat removed) would otherwise read as "not seated yet" and the
  // hello that follows would sit them straight back down.
  const leaving = useRef(false);
  // Remember whose game this is, so a reload keeps following that host
  // (and when it was last heard from: every snapshot moves `seq` on).
  const followHostId = p2pOn && state.hostId && state.hostId !== selfId ? state.hostId : "";
  useEffect(() => {
    if (!followHostId || hostGone || leaving.current) return;
    saveFollowedHost(tabStorage(), p2pRoom, followHostId, Date.now());
  }, [followHostId, hostGone, p2pRoom, state.seq]);
  // A reloaded guest waiting for its host is told if that host stays quiet,
  // as it would have been before the reload.
  useEffect(() => {
    if (following && lastHostWord.current === 0) lastHostWord.current = Date.now();
  }, [following]);
  // A rematch request is said again until the host acts on it or the results
  // are left. Said once, it was lost for good when the host's page happened
  // to be reloading (a page reads no mail until its room is back), and the
  // guest's button stayed on "Waiting…". The host ties the request to the
  // match it was made in, so a repeat can never ask for the wrong one.
  useEffect(() => {
    if (!rematchSent || serverMode || hostGone) return;
    const id = window.setInterval(() => {
      if (rematchWord.current && !leaving.current) p2pSend(rematchWord.current);
    }, 2500);
    return () => window.clearInterval(id);
  }, [rematchSent, serverMode, hostGone, p2pSend]);
  useEffect(() => {
    if (mode !== "duel" || duelKind !== "online" || serverMode) return;
    const id = window.setInterval(() => {
      setHostSilent(
        !hostRef.current && lastHostWord.current > 0 && Date.now() - lastHostWord.current > 10_000,
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, [mode, duelKind, serverMode]);
  // This page heard nobody while its own relay was failing. Once it is back,
  // the host has the usual 10 s to be heard: otherwise the card blamed the
  // host for the guest's own outage just as it ended.
  useEffect(() => {
    if (p2pError || lastHostWord.current === 0) return;
    lastHostWord.current = Date.now();
    setHostSilent(false);
  }, [p2pError]);

  // A guest who is behind asks the host for a whole snapshot (the host answers
  // every hello with one). At most once a second.
  const askedAt = useRef(0);
  const askForSnapshot = useCallback(() => {
    if (leaving.current || Date.now() - askedAt.current < 1000) return;
    askedAt.current = Date.now();
    p2pSend({ t: "hello", peerId: selfId, name, avatarId }, stateRef.current.hostId || undefined);
  }, [p2pSend, selfId, name, avatarId]);

  // The guest's clock follows the host's from the times its messages carry,
  // the quickest recent trip counting most (sync.ts readHostClock).
  const readClock = useCallback((from: string, sentAt: number) => {
    const known = hostClock.current.from === from ? hostClock.current.readings : [];
    const read = readHostClock(known, sentAt, Date.now());
    hostClock.current = { from, readings: read.readings };
    clockOffset.current = read.offset;
  }, []);

  // The host's record of whose scene is on screen for the place on its title
  // card (`key` is the question and the scene's file): the card waits for them.
  const [sceneAcks, setSceneAcks] = useState<{ key: string; ids: string[] }>({ key: "", ids: [] });

  useEffect(() => {
    if (mode !== "duel" || serverMode) return;
    return p2pOnMessage((_from, data) => {
      if (leaving.current || !isWireMessage(data)) return;
      const msg = data as WireMessage;
      if (msg.t === "snapshot") {
        if (hostRef.current || hostGoneRef.current || msg.state.hostId !== _from) return;
        // A room this page already follows is its host's, whatever the relay
        // says now: the relay's lease lapses when a host's phone sleeps for
        // two minutes, and guests who then stopped listening to that host
        // never heard it again. Before any room is known, the relay's host
        // is the one to listen to.
        const follows = stateRef.current.hostId || following;
        if (follows ? follows !== _from : p2pHostId && p2pHostId !== _from) return;
        readClock(_from, msg.sentAt);
        lastHostWord.current = Date.now();
        // A slim snapshot leaves out round records this guest should already
        // hold. If it does not, ask for a whole one instead of applying it.
        if (isNews(stateRef.current, msg.state) && missesHistory(stateRef.current, msg)) {
          askForSnapshot();
          return;
        }
        setState((prev) => mergeHostSnapshot(prev, msg.state, selfId, msg.historyBase));
        return;
      }
      if (msg.t === "beat") {
        if (hostRef.current || hostGoneRef.current) return;
        if (stateRef.current.hostId !== _from) return;
        readClock(_from, msg.sentAt);
        lastHostWord.current = Date.now();
        // The host has moved on past what this guest has seen: catch up.
        if (msg.seq > stateRef.current.seq) askForSnapshot();
        return;
      }
      if (msg.t === "bye") {
        // The host leaving, party or duel: nothing more will come. A guest
        // leaving gives up the seat at once, so nobody starts a match against
        // an empty chair or waits out the clock for one (room-life.ts).
        const current = stateRef.current;
        const host = hostRef.current;
        if (isHostGoodbye({ hostId: current.hostId || following || "" }, _from, host)) hostLeft();
        const event = goodbyeEvent(current, _from, host, Date.now());
        if (event) {
          if (host) setSaidBye((prev) => (prev.includes(_from) ? prev : [...prev, _from]));
          dispatch(event);
        }
        return;
      }
      // Mail read before this page has its room is not kept for later: the
      // relay holds a minute of it, and to a host opening a fresh room that
      // minute is the last room's (a broadcast hello would seat a guest who
      // was told the party ended). Whoever still wants something says it
      // again: hellos, locks and rematch requests all repeat until answered.
      if (!hostRef.current) return;
      const now = Date.now();
      if (msg.t === "hello") {
        if (msg.peerId !== _from) return;
        setSaidBye((prev) => (prev.includes(_from) ? prev.filter((id) => id !== _from) : prev));
        dispatch({
          type: "PLAYER_JOIN",
          playerId: _from,
          name: sanitizeName(msg.name),
          avatarId: sanitizeAvatar(msg.avatarId),
          now,
        });
        // A guest who reloads after locking gets its own pin back.
        const reply = snapshotFor(toPublicSnapshot(stateRef.current), stateRef.current, _from);
        p2pSend({ t: "snapshot", state: reply, sentAt: now }, _from);
        return;
      }
      const current = stateRef.current;
      if (!current.players.some((p) => p.id === _from) || !matchesQuestion(current, msg)) return;
      if (msg.t === "lock") {
        // Timed by when the guest pressed Lock, not by when its message got
        // here: relay mail and a frozen host tab were charged to the guest.
        const at = lockTime(current.roundStartedAtMs, msg.lockedAt, now);
        dispatch({
          type: "PLACE_PIN",
          playerId: _from,
          guess: { latitude: msg.lat, longitude: msg.lng },
          now: at,
        });
        dispatch({ type: "LOCK", playerId: _from, now, lockedAt: at });
      }
      // A guest's scene is on screen: the title card stops waiting for it,
      // if it is the scene this place shows now (a swapped place starts over).
      if (msg.t === "scene-ready") {
        if (current.phase !== "round_intro" || msg.src !== (activeScene(current)?.src ?? "")) return;
        const key = `${current.questionIndex}:${msg.src}`;
        setSceneAcks((prev) =>
          prev.key !== key ? { key, ids: [_from] } : prev.ids.includes(_from) ? prev : { key, ids: [...prev.ids, _from] },
        );
        return;
      }
      // In a party only the host moves the room on and calls a rematch.
      if (isParty(current)) return;
      if (msg.t === "continue") dispatch({ type: "CONTINUE", now });
      // A guest's rematch is a request: the host may still be reading the
      // results. It shows on the host's screen until they accept.
      if (msg.t === "rematch" && ["final_reveal", "match_complete"].includes(current.phase)) {
        rematchAskAt.current = now;
        setRematchAsk(_from);
      }
    });
  }, [mode, serverMode, p2pOnMessage, p2pSend, dispatch, selfId, p2pHostId, following, hostLeft, askForSnapshot, readClock]);

  useEffect(() => {
    if (!serverMode) return;
    return socketOnMessage({
      onWelcome: (id, snapshot, sentAt) => {
        if (sentAt) clockOffset.current = sentAt - Date.now();
        // The welcome is what names this player: the first one arrives
        // before this screen has rendered with the id it carries.
        adoptSnapshot(snapshot as MatchState, id);
      },
      onSnapshot: (snapshot, sentAt) => {
        if (leaving.current) return;
        if (sentAt) clockOffset.current = sentAt - Date.now();
        adoptSnapshot(snapshot as MatchState);
      },
    });
  }, [serverMode, socketOnMessage, adoptSnapshot]);

  // What the host last told the room, so a party is not sent the same thing
  // twice (the host's own unrevealed pin changes nothing a guest can see).
  const lastSaid = useRef({ signature: "", seq: 0 });
  useEffect(() => {
    if (mode !== "duel" || !hostRef.current || serverMode) return;
    if (state.seq === 0) return;
    const snapshot = toPublicSnapshot(state);
    if (!isParty(state)) {
      p2pSend({ t: "snapshot", state: snapshot, sentAt: Date.now() });
      return;
    }
    const signature = JSON.stringify({ ...snapshot, seq: 0 });
    if (signature === lastSaid.current.signature) return;
    lastSaid.current = { signature, seq: snapshot.seq };
    // Twenty players' guesses for every round so far would ride on every
    // message: a party's snapshot carries only the newest round's record.
    p2pSend({ t: "snapshot", sentAt: Date.now(), ...slimSnapshot(snapshot) });
  }, [mode, serverMode, p2pSend, state]);

  // While the room is filling there is no other state change to trigger a
  // resend, yet the data channel often opens AFTER CREATE_DUEL was
  // broadcast. Re-announce on a timer so a late joiner can never miss the
  // only snapshot that ever carried the room.
  useEffect(() => {
    if (mode !== "duel" || duelKind !== "online" || !hostRef.current || serverMode) return;
    const send = () => {
      const current = stateRef.current;
      const filling = current.phase === "waiting_for_players" || current.phase === "rematch_pending";
      // A party's match is too much to repeat to nineteen guests every 2.5 s:
      // once it is under way the host only says it is alive and how far it
      // has got; a guest who is behind asks for the snapshot (askForSnapshot).
      if (isParty(current) && !filling)
        p2pSend({ t: "beat", seq: lastSaid.current.seq, sentAt: Date.now() });
      else p2pSend({ t: "snapshot", state: toPublicSnapshot(current), sentAt: Date.now() });
    };
    send();
    const id = window.setInterval(send, 2500);
    return () => window.clearInterval(id);
  }, [mode, duelKind, serverMode, p2pSend, state.phase, p2pHostId]);

  // Whether the host's state actually has a seat for us yet.
  const seated = Boolean(state.hostId) && state.players.some((p) => p.id === selfId);
  // Why this player was not given a seat, once the room has answered: it is
  // full, or its match has begun. Without this a third visitor to a duel, or
  // a late one to a party, sat on a screen that never started.
  const refusal: "full" | "started" | null =
    mode !== "duel" || duelKind !== "online" || !state.hostId || seated
      ? null
      : state.phase !== "waiting_for_players" && state.phase !== "rematch_pending" && state.phase !== "lobby"
        ? "started"
        : state.players.length >= seatLimit(state)
          ? "full"
          : null;

  // A guest the host marked as gone (the connection dropped long enough for
  // the relay to forget it) who is back: still on the table, but every place
  // would reveal without them and the final table would rank them as a
  // leaver. Saying hello again marks the seat present. A duel's too: a guest
  // whose phone slept on the results woke to a host that still read it as
  // gone, and neither side could call a rematch.
  const away = state.players.some((p) => p.id === selfId && !p.connected);

  // What a guest is told when the host has gone: on every screen of the
  // room, the waiting room and the results included, not only mid-round.
  // While this page's own relay is failing, its connection notice speaks
  // instead (room-life.ts hostContact).
  const ownTrouble = !serverMode && Boolean(p2pError);
  const hostName = state.players.find((p) => p.id === state.hostId)?.name;
  const hostWord = hostNotice(
    hostContact({ gone: hostGone, overdue: hostOverdue, silent: hostSilent, ownTrouble }),
    hostName,
    party || isParty(state),
  );

  useEffect(() => {
    if (mode !== "duel" || duelKind !== "online" || serverMode) return;
    // Keep announcing until this player is IN the host's game — not merely
    // until a peer is visible. A host that received our hello may have had
    // its reply lost; a resend costs nothing and unsticks the room.
    if (hostRef.current) return;
    // Once seated, stop: the host answers every hello with a full snapshot to
    // the whole room, so announcing for the rest of the match floods the wire
    // and re-renders both clients twice a second for nothing.
    if (seated && !away) return;
    // Turned away (the room is full, or the match began without us): asking
    // again every second and a half would only make the host answer for nothing.
    if (refusal) return;
    // The host ended the party: a hello now would wait at the relay and seat
    // this player in whatever room that host opens next.
    if (hostGone) return;
    // A page that knows its host says hello to that host only: a stranger
    // holding the relay's lease must not seat it in a room of its own.
    const to = state.hostId || following || undefined;
    const ping = () => {
      if (!leaving.current) p2pSend({ t: "hello", peerId: selfId, name, avatarId }, to);
    };
    ping();
    const id = window.setInterval(ping, 1500);
    return () => window.clearInterval(id);
  }, [mode, duelKind, serverMode, p2pSend, selfId, name, avatarId, seated, away, p2pHostId, refusal, hostGone, state.hostId, following]);

  // On the match server a seat is given when the socket connects. A visitor
  // the room turned away (full, or already playing) who is still watching
  // asks again once a seat frees up or the room is called back for another
  // match: a duel as much as a party.
  const onlooker =
    serverMode &&
    Boolean(state.hostId) &&
    !seated &&
    !refusal &&
    (state.phase === "waiting_for_players" || state.phase === "rematch_pending");
  useEffect(() => {
    if (!onlooker) return;
    const ping = () => {
      if (!leaving.current) socketSend({ t: "hello", name, avatarId });
    };
    ping();
    const id = window.setInterval(ping, 1500);
    return () => window.clearInterval(id);
  }, [onlooker, socketSend, name, avatarId]);

  useEffect(() => {
    if (
      mode !== "duel" ||
      duelKind !== "online" ||
      !hostRef.current ||
      serverMode ||
      !roomCode ||
      !state.hostId ||
      leaving.current
    )
      return;
    try {
      sessionStorage.setItem(
        `atlas-host:${party ? "party:" : ""}${roomCode}`,
        JSON.stringify(state, (_key, value) => (value === Infinity ? "__Infinity" : value)),
      );
    } catch {
      /* Refresh recovery is optional. */
    }
  }, [state, mode, duelKind, serverMode, roomCode, party]);

  // Two rooms under one code: this host's tab was frozen past the relay's
  // lease and a visitor opened a room of its own. A room nobody has played
  // in, with nobody else in it, closes and joins the lease holder's, whose
  // hello-answering host seats this player there (room-life.ts).
  useEffect(() => {
    if (mode !== "duel" || duelKind !== "online" || serverMode || !roomCode) return;
    if (!yieldsRoomTo(state, selfId, p2pHostId)) return;
    try {
      sessionStorage.removeItem(`atlas-host:${party ? "party:" : ""}${roomCode}`);
    } catch {
      /* Nothing saved, nothing to resume. */
    }
    setState(createLobbyState());
  }, [state, mode, duelKind, serverMode, roomCode, party, selfId, p2pHostId]);

  // The P2P transport drops a peer from the roster once its signaling lease
  // expires (~30s). A guest missing that long gives up its seat once its
  // grace is over (room-life.ts guestGraceMs): in a duel under way, as long
  // as a guest waits for a vanished host, and then the duel is the host's by
  // forfeit, so it is not played out against a ghost to the last place. The
  // countdown keys on the missing set, not on every state update.
  const ghostKey = useMemo(() => {
    if (mode !== "duel" || duelKind !== "online" || serverMode || !hostRef.current) return "";
    if (!state.hostId || state.hostId !== selfId) return "";
    const roster = new Set(p2pPeers.map((peer) => peer.id));
    return state.players
      .filter((p) => p.kind === "human" && p.id !== selfId && p.connected && !roster.has(p.id))
      .map((p) => p.id)
      .join(",");
  }, [mode, duelKind, serverMode, p2pPeers, state.hostId, state.players, selfId]);

  // When each missing guest dropped off the roster: the grace is counted from
  // then, not from the last change of phase.
  const ghostSince = useRef<Record<string, number>>({});
  const ghostGrace = guestGraceMs(state);
  useEffect(() => {
    const ids = ghostKey ? ghostKey.split(",") : [];
    const now = Date.now();
    // A guest back on the roster starts afresh if it drops off again.
    ghostSince.current = Object.fromEntries(ids.map((ghostId) => [ghostId, ghostSince.current[ghostId] ?? now]));
    const timers = ids.map((ghostId) =>
      window.setTimeout(
        () => dispatch(droppedEvent(ghostId, Date.now())),
        Math.max(0, ghostSince.current[ghostId] + ghostGrace - now),
      ),
    );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [ghostKey, ghostGrace, dispatch]);
  // Meanwhile the duel host is told, as a guest is told about its host, but
  // in a status line rather than the guest's card: the host plays on, and the
  // card sat over the reveal's Continue for the whole wait. A party plays on
  // without the missing guest and says nothing.
  const lostGuest =
    ghostKey && waitsForGuest(state) && !ownTrouble
      ? state.players.find((p) => p.id === ghostKey.split(",")[0])
      : undefined;

  // The guest's side of the same wait: a host gone from the roster and silent
  // mid-match (a closed tab says no goodbye), in a duel or a party, is waited
  // for as long as the relay keeps its room, then shown as gone, with the way
  // out. Until then "Lost touch…" shows. A guest never settles the match: a
  // duel host whose phone slept longer than that comes back and plays on,
  // and a forfeit recorded here gave one duel two winners. Its next snapshot
  // is taken as usual and the match carries on.
  const hostAway =
    mode === "duel" &&
    duelKind === "online" &&
    !serverMode &&
    !hostRef.current &&
    !hostGone &&
    hostSilent &&
    hostMissing(state, selfId, p2pPeers.map((peer) => peer.id));
  useEffect(() => {
    if (!hostAway) return;
    const id = window.setTimeout(() => setHostOverdue(true), HOST_GONE_AFTER_MS);
    return () => {
      window.clearTimeout(id);
      setHostOverdue(false);
    };
  }, [hostAway]);

  const grokTimer = useRef(0);
  /** How long Grok meant to think this question (it is scored on this). */
  const grokPlan = useRef(0);
  const grokAnswer = useCallback(() => {
    const s = stateRef.current;
    const b = s.players.find((p) => p.kind === "bot");
    if (!b || b.locked) return;
    const loc = activeLocation(s);
    if (!loc) return;
    const now = Date.now();
    dispatch({
      type: "PLACE_PIN",
      playerId: b.id,
      guess: grokGuess(loc, s.seed, s.questionIndex),
      now,
    });
    dispatch({ type: "LOCK", playerId: b.id, now: now + 1, responseMs: grokPlan.current });
  }, [dispatch]);
  const grokQ = useRef(-1);
  const grokSeed = useRef(-1);

  useEffect(() => {
    if (mode !== "duel" || duelKind !== "bot") return;
    if (state.phase !== "round_active" && state.phase !== "waiting_for_opponent") return;
    if (grokQ.current === state.questionIndex && grokSeed.current === state.seed) return;
    grokQ.current = state.questionIndex;
    grokSeed.current = state.seed;
    const place = activeLocation(state);
    const bot = state.players.find((p) => p.kind === "bot");
    if (!place || !bot || bot.locked) return;
    const cap = Math.max(1400, (state.durationSec || ROUND_DURATION_SEC) * 1000 - 2000);
    const wait = Math.min(grokThinkMs(place.difficulty, state.seed, state.questionIndex), cap);
    grokPlan.current = wait;
    window.clearTimeout(grokTimer.current);
    grokTimer.current = window.setTimeout(grokAnswer, wait);
    // The bot reads the live state through stateRef; re-running on every pin
    // would keep resetting its think timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, duelKind, state.phase, state.questionIndex, state.seed, state.durationSec, dispatch]);

  // Once you lock, Grok stops dawdling: it answers within a beat (scored on
  // the time it planned, so a fast player does not make it stronger). It used
  // to leave you watching "Grok is guessing…" for up to twenty seconds.
  const youLockedNow = Boolean(
    state.players.find((p) => p.kind !== "bot" && p.id === selfId)?.locked,
  );
  useEffect(() => {
    if (mode !== "duel" || duelKind !== "bot" || !youLockedNow) return;
    const bot = stateRef.current.players.find((p) => p.kind === "bot");
    if (!bot || bot.locked) return;
    window.clearTimeout(grokTimer.current);
    grokTimer.current = window.setTimeout(grokAnswer, 900 + Math.random() * 900);
  }, [mode, duelKind, youLockedNow, grokAnswer]);

  useEffect(() => () => window.clearTimeout(grokTimer.current), []);

  const loc = activeLocation(state);
  // Mark each site seen as soon as it is on screen (a guest learns it at the
  // reveal), so a match left halfway still keeps the next one from repeating it.
  const shownId =
    loc &&
    !["lobby", "waiting_for_players", "match_starting", "rematch_pending"].includes(state.phase)
      ? loc.id
      : undefined;
  useEffect(() => {
    if (shownId) rememberRecentIds([shownId]);
  }, [shownId]);
  const scene = activeScene(state);
  const env = activeEnvironment(state);
  // If the 360 plate cannot render, fall back to the first flat candidate
  // instead of feeding the equirectangular image to the still viewer.
  const flatScene = useMemo(() => {
    if (!scene) return undefined;
    if (!panoFailed || !scene.isPano) return scene;
    const [first, ...rest] = scene.fallbacks;
    return { ...scene, src: first ?? scene.src, fallbacks: rest, isPano: false };
  }, [scene, panoFailed]);
  useEffect(() => {
    setPanoFailed(false);
    setScene3dFailed(false);
  }, [scene?.src, env?.id]);
  const streetTarget = useMemo(
    // Once Google has refused the key, photo places stop trying Street View.
    () => (streetViewUsable() ? streetViewTarget(scene, loc ?? undefined) : null),
    // The target only changes with the place on screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scene?.src, loc?.id],
  );
  // A place with no usable photo of its own is Street View only: its Photo
  // side is the panorama's starting view, frozen.
  const streetOnly = scene?.kind === "street";
  const streetFailed = streetFailedSrc !== null && streetFailedSrc === scene?.src;
  // The scene whose panorama has been found. The Street View / Photo switch
  // waits for it: shown while the search was still running, the switch let a
  // player cancel it, and the retry could then find nothing and take the
  // switch away mid-round.
  const [streetReadySrc, setStreetReadySrc] = useState<string | null>(null);
  const streetReady = streetReadySrc !== null && streetReadySrc === scene?.src;
  const streetAvailable = Boolean(streetTarget) && !streetFailed;
  const showStreet = streetAvailable && (streetOnly || viewSource === "street");
  const streetStill = streetOnly && viewSource === "photo";
  // Pass and play shows one photo, panorama, Street View and cosmos ruler to
  // two seats. Keyed per seat, player two's opens fresh, on the photo side,
  // not where player one zoomed or walked to.
  const seatKey = duelKind === "hotseat" ? `:${state.activeSeatId ?? ""}` : "";
  useEffect(() => {
    setViewSource("photo");
  }, [scene?.src, seatKey]);
  // Why the Street View side can't be pressed yet, if it can't.
  const streetWhy = streetViewWhy({
    ready: streetReady,
    hasTarget: Boolean(streetTarget),
    on: streetViewStatus().state === "on",
    failed: streetFailed,
  });
  // A tap on the greyed side says why, under the switch, for a beat. A new
  // tap starts the beat again; a new place starts quiet.
  const [whyShownAt, setWhyShownAt] = useState(0);
  useEffect(() => {
    if (!whyShownAt) return;
    const id = window.setTimeout(() => setWhyShownAt(0), 2600);
    return () => window.clearTimeout(id);
  }, [whyShownAt]);
  useEffect(() => {
    setWhyShownAt(0);
  }, [scene?.src]);
  // Street View found mid-round: the side pings once and it is said aloud.
  const [streetArrivedAt, setStreetArrivedAt] = useState(0);
  const lastWhy = useRef<{ src?: string; why: string | null }>({ why: null });
  const phaseRef = useRef(state.phase);
  phaseRef.current = state.phase;
  useEffect(() => {
    const before = lastWhy.current;
    const after = { src: scene?.src, why: streetWhy };
    lastWhy.current = after;
    const live = ["round_active", "waiting_for_opponent", "player_locked"].includes(phaseRef.current);
    if (live && streetViewArrived(before, after)) setStreetArrivedAt(Date.now());
  }, [streetWhy, scene?.src]);
  useEffect(() => {
    if (!streetArrivedAt) return;
    const id = window.setTimeout(() => setStreetArrivedAt(0), 4000);
    return () => window.clearTimeout(id);
  }, [streetArrivedAt]);

  // A Street View-only place that cannot load would be a blind round. Where
  // this screen runs the match, a photo place from the same country takes its
  // place before anyone answers, and the clock starts again. (An online guest
  // sees the swap arrive with the host's next snapshot.)
  const [swapped, setSwapped] = useState<"intro" | "live" | null>(null);
  const swapTried = useRef("");
  const streetDead =
    streetOnly &&
    !streetAvailable &&
    (state.phase === "round_intro" || state.phase === "round_active") &&
    !state.players.some((p) => p.locked);
  useEffect(() => {
    const runsMatch =
      !serverMode && !(mode === "duel" && duelKind === "online" && !hostRef.current);
    if (!streetDead || !runsMatch) return;
    const key = `${state.seed}:${state.questionIndex}`;
    if (swapTried.current === key) return;
    swapTried.current = key;
    if (!canSwapPlace(stateRef.current)) return;
    const live = stateRef.current.phase === "round_active";
    dispatch({ type: "SWAP_PLACE", now: mode === "solo" ? performance.now() : Date.now() });
    setSwapped(live ? "live" : "intro");
  }, [streetDead, serverMode, duelKind, state.seed, state.questionIndex, mode, dispatch]);
  useEffect(() => {
    if (!swapped) return;
    const id = window.setTimeout(() => setSwapped(null), 5000);
    return () => window.clearTimeout(id);
  }, [swapped]);

  // Warm the next plate while the player studies the current one. Only the
  // host/solo knows the deck, so guests simply skip this.
  useEffect(() => {
    if (!loc) return;
    if (state.questionIndex + 1 >= (state.totalQuestions || TOTAL_QUESTIONS)) return;
    const next = locationAt(state, state.questionIndex + 1);
    if (!next) return;
    const src = next.panoUrl ?? next.sceneUrl;
    if (!src || !src.startsWith("/")) return;
    // The same sizes as the photo viewer, so the file warmed is the one it
    // will pick (a phone's small copy, not the full plate).
    const img = new Image();
    img.decoding = "async";
    img.sizes = SCENE_SIZES;
    img.srcset = responsiveSceneSrcSet(src) ?? "";
    img.src = src;
    // `state` is read for the deck lookup; questionIndex/totalQuestions are
    // the only values that should re-run this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc, state.questionIndex, state.totalQuestions]);
  const reconstructionRound = isRound4(state);
  const cosmic = scene?.kind === "cosmos";
  // How much the player may move in the scene (Settings → Game, fixed per match).
  const movement = movementOf(state);
  // Solo rounds can pause: the clock stands still and the scene is covered.
  const paused = state.pausedAtMs != null;
  const canPause = mode === "solo" && state.phase === "round_active" && !paused;
  // Who paused: the player, or leaving the tab (the menu says "Welcome back").
  const pausedBy = useRef<"menu" | "away">("menu");
  const pause = useCallback(
    (by: "menu" | "away") => {
      if (!canPause) return;
      pausedBy.current = by;
      dispatch({ type: "PAUSE", now: performance.now() });
    },
    [canPause, dispatch],
  );
  const resume = useCallback(() => dispatch({ type: "RESUME", now: performance.now() }), [dispatch]);
  const pauseRef = useRef(pause);
  pauseRef.current = pause;
  useEffect(() => {
    if (mode !== "solo") return;
    const onHide = () => {
      if (document.visibilityState === "hidden") pauseRef.current("away");
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [mode]);
  // A round that goes live while the player is away waits for them. The
  // title card ends on a timer, which keeps running in a hidden tab and
  // behind Settings (the header's button until the round starts).
  useEffect(() => {
    if (!canPause) return;
    if (document.visibilityState === "hidden") pause("away");
    else if (showSettings) pause("menu");
  }, [canPause, showSettings, pause]);
  const live3d = ROUND4_3D_LIVE && reconstructionRound && Boolean(env);

  // The clock waits for the scene: the intro holds until the photo, panorama
  // or Street View is on screen. On a slow connection the round used to start
  // over a dark, empty scene, and after a Street View swap the stand-in photo
  // (never warmed) took seconds to arrive.
  const sceneKey = `${state.seed}:${state.questionIndex}:${scene?.src ?? ""}`;
  const sceneKeyRef = useRef(sceneKey);
  sceneKeyRef.current = sceneKey;
  const [readyKey, setReadyKey] = useState("");
  const markSceneReady = useCallback(() => setReadyKey(sceneKeyRef.current), []);
  const sceneReady =
    readyKey === sceneKey || !scene || cosmic || (streetOnly && !streetAvailable) || (live3d && !scene3dFailed);
  // Online, only the host's title card starts the clock, so it also waits for
  // every guest's scene: a phone on a slow link was still loading the photo
  // with most of the round gone. A guest says when its scene is on screen,
  // and says it again each second of the card, as a message can be lost.
  const p2pHost = mode === "duel" && duelKind === "online" && !serverMode && hostRef.current;
  const ackKey = `${state.questionIndex}:${scene?.src ?? ""}`;
  const guestsReady =
    !p2pHost || scenesPending(state.players, selfId, sceneAcks.key === ackKey ? sceneAcks.ids : []).length === 0;
  const tellsSceneReady =
    mode === "duel" &&
    duelKind === "online" &&
    !serverMode &&
    !hostRef.current &&
    seated &&
    state.phase === "round_intro" &&
    sceneReady;
  useEffect(() => {
    if (!tellsSceneReady) return;
    const word: WireMessage = {
      t: "scene-ready",
      questionIndex: state.questionIndex,
      roundStartedAtMs: state.roundStartedAtMs,
      src: scene?.src ?? "",
    };
    const say = () => {
      if (!leaving.current) p2pSend(word, state.hostId || undefined);
    };
    say();
    const id = window.setInterval(say, 1000);
    return () => window.clearInterval(id);
  }, [tellsSceneReady, state.questionIndex, state.roundStartedAtMs, scene?.src, state.hostId, p2pSend]);
  const you =
    duelKind === "hotseat"
      ? (state.players.find((p) => p.id === state.activeSeatId) ?? state.players[0])
      : (state.players.find((p) => p.id === selfId) ?? state.players[0]);
  // A party is many players in one room: screens show a table, not a rival.
  const partyOn = isParty(state);
  const opponent = partyOn ? undefined : state.players.find((p) => p.id !== you?.id);
  const standings = useMemo(
    () => (partyOn ? partyStandings(state.players, state.revealed) : []),
    [partyOn, state.players, state.revealed],
  );
  const partyLocks = lockedCount(state.players);
  const partyHost = partyOn && Boolean(state.hostId) && state.hostId === selfId;
  // Whether this player's tap or Enter on the title card starts the round
  // (finishIntro does nothing for a peer-to-peer guest).
  const introStartable = canStartIntro({
    online: mode === "duel" && duelKind === "online",
    server: serverMode,
    hosting: hostRef.current,
    party: partyOn,
    partyHost,
  });
  // A duel opens with the two players facing off, once per match, over the
  // first round's title card (whose clock waits for it).
  const [faceoffDone, setFaceoffDone] = useState<number | null>(null);
  const showFaceoff =
    mode === "duel" &&
    state.players.length > 1 &&
    state.phase === "round_intro" &&
    state.questionIndex === 0 &&
    faceoffDone !== state.seed;
  // The opening plays as one movement (stage-cues.ts): the title card stays
  // a moment to leave, and the live screen's chrome arrives under it. Worked
  // out while rendering, not in an effect: a card unmounted for even one
  // frame would come back and replay its whole entrance.
  const introKey = `${state.questionIndex}:${state.roundIndex}`;
  const [cuePhase, setCuePhase] = useState(state.phase);
  const [introExit, setIntroExit] = useState<string | null>(null);
  const [kickoff, setKickoff] = useState(0);
  if (cuePhase !== state.phase) {
    setCuePhase(state.phase);
    const cue = stageCues(cuePhase, state.phase);
    setIntroExit(cue.introExit ? introKey : null);
    if (cue.kickoff && !settings.reducedMotion) setKickoff((n) => n + 1);
  }
  useEffect(() => {
    if (!introExit) return;
    const id = window.setTimeout(() => setIntroExit(null), introExitMs(settings.reducedMotion));
    return () => window.clearTimeout(id);
  }, [introExit, settings.reducedMotion]);
  useEffect(() => {
    if (!kickoff) return;
    const id = window.setTimeout(() => setKickoff(0), KICKOFF_MS);
    return () => window.clearTimeout(id);
  }, [kickoff]);
  // A guest never learns the seed (every match it sees reads 0), so the
  // per-match flags are also cleared as a match ends and the next begins: a
  // rematch gets its face-off, and last match's record stamp stays with it.
  const inResults = state.phase === "final_reveal" || state.phase === "match_complete";
  useEffect(() => {
    if (inResults) setFaceoffDone(null);
    else {
      setBeatBest(null);
      setPriorBest(null);
      setCareerAward(null);
    }
  }, [inResults]);
  const showingReveal =
    state.phase === "round_reveal" ||
    state.phase === "round_expired" ||
    state.phase === "round_results";
  // A party moves itself on: the host's screen sends everyone to the next
  // place once the reveal has had its time (the match server does it itself).
  const partyCountdown = usePartyCountdown(
    partyOn && showingReveal ? state.revealedAtMs : undefined,
    () => Date.now() + (hostRef.current && !serverMode ? 0 : clockOffset.current),
  );
  useEffect(() => {
    if (!partyOn || serverMode || !hostRef.current) return;
    if (!showingReveal || state.revealedAtMs == null) return;
    const wait = Math.max(0, state.revealedAtMs + PARTY_ADVANCE_SEC * 1000 - Date.now());
    const id = window.setTimeout(() => dispatch({ type: "CONTINUE", now: Date.now() }), wait);
    return () => window.clearTimeout(id);
  }, [partyOn, serverMode, showingReveal, state.revealedAtMs, state.questionIndex, dispatch]);
  // Everyone else's pin at a party's reveal: the three closest are named and
  // kept in the frame, the rest are plain pins.
  const partyPins = useMemo(() => {
    if (!partyOn || !state.revealed) return [];
    const mine = you?.id ?? selfId;
    return state.players
      .filter((p) => p.id !== mine && p.guess)
      .sort(
        (a, b) =>
          (a.roundScore?.distanceKm ?? Number.POSITIVE_INFINITY) -
          (b.roundScore?.distanceKm ?? Number.POSITIVE_INFINITY),
      )
      .map((p, i) => ({ id: p.id, guess: p.guess!, name: p.name, label: i < 3, frame: i < 3 }));
  }, [partyOn, state.revealed, state.players, you?.id, selfId]);
  // The last place: the deck is spent, a health duel has a player on zero, or
  // a streak has just been broken. Continue then leads to the results.
  const lastRound = state.questionIndex >= (state.totalQuestions || TOTAL_QUESTIONS) - 1 || matchOver(state);
  // The end-of-round splash plays once per reveal; the result card follows it,
  // so the card's own animation runs while the player is looking at it.
  const revealKey = showingReveal ? `${state.questionIndex}:${state.roundStartedAtMs ?? 0}` : null;
  const [splashSeen, setSplashSeen] = useState<string | null>(null);
  const [summarySeen, setSummarySeen] = useState<string | null>(null);
  const questionSplash = revealKey !== null && splashSeen !== revealKey && Boolean(you?.roundScore);
  // When the question closes a multi-question round (Quick is one round of
  // ten), the round summary follows the question's own splash.
  // Solo: the header holds the old total until the round's points have flown
  // up from the reveal card, then rolls over as they land.
  const [flownFor, setFlownFor] = useState<string | null>(null);
  const pointsInFlight =
    mode === "solo" && !state.streak && revealKey !== null && flownFor !== revealKey
      ? (you?.roundScore?.roundScore ?? 0)
      : 0;
  const summarySplash =
    revealKey !== null && !questionSplash && summarySeen !== revealKey && endsRound(state);
  const splashing = questionSplash || summarySplash;
  // Online, the round's clock has run out on this screen: nothing more can be
  // pinned or locked while the host calls time (it may wait a moment for a
  // rival's lock in flight). Keyed to the round, so the next one starts open.
  const [clockOutFor, setClockOutFor] = useState<number | null>(null);
  const clockOut = duelKind === "online" && state.roundStartedAtMs != null && clockOutFor === state.roundStartedAtMs;
  // A host that has gone takes the round with it: a pin or a lock now would
  // reach nobody.
  const canGuess =
    Boolean(you) &&
    !hostGone &&
    !hostOverdue &&
    !you?.locked &&
    !clockOut &&
    !(pendingLock && matchesQuestion(state, pendingLock)) &&
    (state.phase === "round_active" ||
      state.phase === "waiting_for_opponent" ||
      state.phase === "player_locked") &&
    (duelKind !== "hotseat" || you?.id === state.activeSeatId) &&
    !(duelKind === "hotseat" && state.phase === "waiting_for_opponent");

  const finishIntro = useCallback(() => {
    if (stateRef.current.phase !== "round_intro") return;
    const now = mode === "solo" ? performance.now() : Date.now();
    if (serverMode) {
      socketSend({ t: "intro", questionIndex: stateRef.current.questionIndex });
      return;
    }
    if (mode === "duel" && duelKind === "online" && !hostRef.current) {
      return;
    }
    dispatch({ type: "INTRO_DONE", now });
  }, [mode, duelKind, serverMode, dispatch, socketSend]);

  const continueRound = useCallback(() => {
    // In a party only the host moves the room on (and it moves itself too).
    if (isParty(stateRef.current) && stateRef.current.hostId !== selfId) return;
    const now = mode === "solo" ? performance.now() : Date.now();
    if (serverMode) {
      socketSend({ t: "continue", questionIndex: stateRef.current.questionIndex });
      return;
    }
    if (mode === "duel" && duelKind === "online" && !hostRef.current)
      p2pSend({
        t: "continue",
        roundStartedAtMs: stateRef.current.roundStartedAtMs,
        questionIndex: stateRef.current.questionIndex,
      });
    else dispatch({ type: "CONTINUE", now });
  }, [mode, duelKind, serverMode, dispatch, p2pSend, socketSend, selfId]);

  // The Atmosphere bed plays while a round is live (the clock running) and
  // fades out for intros, reveals and results. The player's own Spotify or
  // Apple Music takes precedence: no bed underneath it.
  const ownMusic = useMusic().active;
  const roundLive =
    state.phase === "round_active" ||
    state.phase === "player_locked" ||
    state.phase === "waiting_for_opponent";
  useEffect(() => {
    if (roundLive && !ownMusic) audio.startAmbience();
    else audio.stopAmbience();
  }, [roundLive, ownMusic]);
  useEffect(() => () => audio.stopAmbience(), []);

  // Long enough for the intro's title sequence (round-intro.tsx), whose ring
  // shows this hold; with reduced motion the card is still, so it is shorter.
  const introHoldMs = settings.reducedMotion ? 1200 : 2200;
  // The usual hold, or longer while the scene loads, but never past 8 s: a
  // stalled photo or panorama must not stop the match.
  const introStartedAt = useRef(0);
  useEffect(() => {
    if (state.phase === "round_intro") introStartedAt.current = performance.now();
  }, [state.phase, state.questionIndex]);
  useEffect(() => {
    if (state.phase !== "round_intro" || showFaceoff) return;
    const elapsed = performance.now() - introStartedAt.current;
    const wait = Math.max(0, (sceneReady && guestsReady ? introHoldMs : 8000) - elapsed);
    const id = setTimeout(finishIntro, wait);
    return () => clearTimeout(id);
  }, [state.phase, introHoldMs, finishIntro, sceneReady, guestsReady, showFaceoff]);
  const endFaceoff = useCallback(() => {
    // The title card's hold starts once the face-off has gone.
    introStartedAt.current = performance.now();
    setFaceoffDone(state.seed);
  }, [state.seed]);

  useEffect(() => {
    const ticking =
      state.roundStartedAtMs != null &&
      state.pausedAtMs == null &&
      (state.phase === "round_active" ||
        ((state.phase === "waiting_for_opponent" || state.phase === "player_locked") &&
          duelKind !== "hotseat"));
    if (!ticking) return;
    const clock = () =>
      mode === "solo"
        ? performance.now()
        : Date.now() + (serverMode || !hostRef.current ? clockOffset.current : 0);
    const duration = state.durationSec || ROUND_DURATION_SEC;
    const online = mode === "duel" && duelKind === "online";
    const startedAt = state.roundStartedAtMs!;
    // A peer-to-peer host holds the round at zero for a moment while a rival
    // has not locked: a lock pressed in time counts by when it was pressed,
    // but only if it lands before time is called (relay mail waits for the
    // next poll). The hold runs from when this page saw zero, so a host
    // whose phone froze reads the mail that queued up meanwhile first.
    const holds = online && !serverMode && hostRef.current;
    let zeroSeenAt = 0;
    let graceDue = 0;
    let graceId = 0;
    let rewound = false;
    const fire = () => {
      const now = clock();
      const rem = remainingSeconds(startedAt, now, duration);
      // Whole seconds, not every frame: the whole match screen re-rendered 60
      // times a second for a clock that shows whole seconds. Equal values skip
      // the render; the ring glides on to the next second in CSS.
      setRemaining(Math.ceil(rem));
      if (rem > 0) return false;
      if (online) setClockOutFor(startedAt);
      if (serverMode || (online && !hostRef.current)) return true;
      if (holds && awaitsLateLock(stateRef.current, selfId)) {
        const wall = Date.now();
        // A grace timer that fires a second late slept through a freeze: the
        // hold starts again from now, once (a throttled background timer
        // must not hold the round for ever).
        if (!zeroSeenAt) zeroSeenAt = wall;
        else if (!rewound && wall - graceDue > 1000) {
          rewound = true;
          zeroSeenAt = wall;
        }
        if (wall - zeroSeenAt < LATE_LOCK_GRACE_MS) {
          graceDue = zeroSeenAt + LATE_LOCK_GRACE_MS;
          window.clearTimeout(graceId);
          graceId = window.setTimeout(fire, graceDue - wall);
          return true;
        }
      }
      dispatch({ type: "TIMEOUT", now });
      return true;
    };
    let raf = 0;
    const loop = () => {
      if (fire()) return;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    // rAF stops in hidden tabs. A wall-clock timer plus a visibility catch-up
    // keeps the host's authoritative timeout firing while backgrounded.
    const rem0 = remainingSeconds(startedAt, clock(), duration);
    const timeoutId = window.setTimeout(fire, Math.max(0, rem0 * 1000) + 150);
    const onVisible = () => {
      if (document.visibilityState === "visible") fire();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timeoutId);
      window.clearTimeout(graceId);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [
    state.phase,
    state.roundStartedAtMs,
    state.pausedAtMs,
    state.durationSec,
    mode,
    duelKind,
    serverMode,
    dispatch,
    selfId,
  ]);

  useEffect(() => {
    if (state.phase !== "round_active") {
      lastUrgentRef.current = null;
      return;
    }
    const sec = Math.ceil(remaining);
    if (sec <= 5 && sec > 0 && lastUrgentRef.current !== sec) {
      lastUrgentRef.current = sec;
      audio.play("urgent");
    }
  }, [remaining, state.phase]);

  // The title card's clock shows this round's length from its first paint:
  // set after the paint, the default 45 flashed before a 30 s round.
  useLayoutEffect(() => {
    if (state.phase === "round_intro") setRemaining(state.durationSec || ROUND_DURATION_SEC);
  }, [state.phase, state.durationSec]);

  useEffect(() => {
    if (state.phase === "round_active") {
      setRemaining(state.durationSec || ROUND_DURATION_SEC);
      // Phones use the split layout; collapsing there would shrink the map.
      if (!window.matchMedia("(max-width: 640px)").matches) setExpanded(false);
      audio.play("start");
    }
    if (state.phase === "round_reveal" || state.phase === "round_expired") {
      setExpanded(false);
      audio.play("whoosh");
      const score = you?.roundScore;
      if (score?.badges.includes("bullseye")) audio.play("bullseye");
      if (settings.cameraShake && !settings.reducedMotion) {
        setShake(true);
        window.setTimeout(() => setShake(false), 420);
      }
    }
    if (state.phase === "final_reveal") {
      // A party has a podium: third of twenty is not a defeat.
      const podium = partyOn && (standings.find((row) => row.id === selfId)?.rank ?? 99) <= 3;
      audio.play(state.winnerIds.includes(selfId) || podium ? "win" : "lose");
    }
  }, [state.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setPendingLock(null);
    setExploring(false);
  }, [state.questionIndex, state.roundStartedAtMs]);
  // A new place, the next seat in pass and play, or a new match opens with
  // the map docked, on phones too: a map expanded on the reveal covered the
  // next photo while its clock ran. A solo resume keeps the map as it was.
  const mapDock = dockKey(state);
  useEffect(() => {
    setExpanded(false);
  }, [mapDock]);
  // Entering or leaving Explore view can remove the very button that was
  // pressed (the photo's toggle, the bar's Map button). Focus that fell to
  // the page goes to the counterpart instead: the bar's Map button, or the map.
  const refocusAfterExplore = useCallback((entering: boolean) => {
    requestAnimationFrame(() => {
      // A hidden button can still hold focus until the browser tidies up.
      const at = document.activeElement;
      if (at && at !== document.body && at.getClientRects().length > 0) return;
      document
        .querySelector<HTMLElement>(entering ? ".dock-peek-map" : '[aria-label="Guessing map"]')
        ?.focus({ preventScroll: true });
    });
  }, []);
  // Explore view is the photo alone: an expanded map would sit over it.
  const toggleExplore = useCallback(() => {
    if (!exploring) setExpanded(false);
    setExploring(!exploring);
    refocusAfterExplore(!exploring);
  }, [exploring, refocusAfterExplore]);
  const leaveExplore = useCallback(() => {
    setExploring(false);
    refocusAfterExplore(false);
  }, [refocusAfterExplore]);

  // An opponent sitting down in the room is an event: a whoosh as their row
  // slides in (the motion is in styles.css).
  const lobbyCount = useRef(state.players.length);
  useEffect(() => {
    const before = lobbyCount.current;
    lobbyCount.current = state.players.length;
    // The party room plays its own arrivals.
    if (mode !== "duel" || duelKind !== "online" || party) return;
    if (state.phase !== "lobby" && state.phase !== "waiting_for_players") return;
    if (before === 1 && state.players.length === 2) audio.play("whoosh");
  }, [state.players.length, state.phase, mode, duelKind, party]);

  useEffect(() => {
    if (state.phase !== "match_complete" && state.phase !== "final_reveal") {
      // Any way out of the results re-arms the record: an online guest's
      // rematch is started by the host, never by this screen's button.
      statsRecorded.current = false;
      return;
    }
    if (statsRecorded.current) return;
    // Someone turned away from a full or started room watches without a
    // seat: the result on screen is not theirs to record.
    if (mode === "duel" && duelKind === "online" && !state.players.some((p) => p.id === selfId)) return;
    statsRecorded.current = true;
    // A rival gone before the first place was played leaves no result: a
    // forfeit of a match nobody played is not a win (match-record.ts).
    if (!anyPlacePlayed({ roundHistory: state.roundHistory })) return;
    // A reload brings a finished online match back (the host's saved room, a
    // guest's snapshot): it was counted the first time.
    const recordKey = matchRecordKey({
      roomCode: state.roomCode,
      hostId: state.hostId,
      roundHistory: state.roundHistory,
    });
    if (mode === "duel" && duelKind === "online" && !firstRecordOf(tabStorage(), recordKey)) return;
    // Pass and play keeps nothing: the seat on screen at the end is player
    // two's, and neither player's result is the owner's record.
    const statsId = statsSeatOf({ duelKind: state.duelKind, players: state.players }, selfId);
    if (statsId == null) return;
    // A forfeit is not the forfeiting player's result (match-record.ts).
    if (forfeited({ forfeitBy: state.forfeitBy }, statsId)) return;
    const player = state.players.find((p) => p.id === statsId);
    // Cosmos questions are measured in AU, not km: map stats skip them.
    const earthRounds = state.roundHistory.filter((r) => !r.cosmos);
    const distances = earthRounds
      .map((r) => r.guesses[statsId]?.score.distanceKm)
      .filter((d) => d != null) as number[];
    const za = { n: 0, hits: 0 };
    const nl = { n: 0, hits: 0 };
    const world = { n: 0, hits: 0 };
    for (const r of earthRounds) {
      const g = r.guesses[statsId];
      if (!g) continue;
      const country = getLocation(r.locationId)?.country;
      const bucket = country === "NL" ? nl : country === "WORLD" ? world : za;
      bucket.n += 1;
      if (g.score.countryCorrect) bucket.hits += 1;
    }
    const fastest = fastestAccurate(earthRounds.map((r) => r.guesses[statsId]?.score));
    const before = loadStats();
    const healthDuelMatch = isHealthDuel({ mode: state.mode, duelRule: state.duelRule });
    const run = state.streak ? streakCount({ roundHistory: state.roundHistory }) : 0;
    // The career's view of the match: XP and medals are worked out from this.
    const summary: MatchSummary = {
      kind: state.streak ? "streak" : state.mode,
      opponent: duelKind === "bot" ? "bot" : duelKind === "online" ? "online" : undefined,
      health: healthDuelMatch,
      score: player?.totalScore ?? 0,
      won: state.mode === "duel" && state.winnerIds.includes(statsId) && state.winnerIds.length === 1,
      places: earthRounds.filter((r) => r.guesses[statsId]).length,
      rightCountries: state.streak
        ? run
        : earthRounds.filter((r) => r.guesses[statsId]?.score.countryCorrect).length,
      perfect: earthRounds.filter((r) => (r.guesses[statsId]?.score.accuracyPoints ?? 0) >= ROUND_MAX).length,
      closestKm: distances.filter((d) => Number.isFinite(d)).length
        ? Math.min(...distances.filter((d) => Number.isFinite(d)))
        : null,
      fastestAccurateMs: fastest,
      run: state.streak ? run : undefined,
      healthLeft: healthDuelMatch ? player?.health : undefined,
      party: isParty({ mode: state.mode, party: state.party })
        ? (() => {
            const table = partyStandings(state.players, true);
            const place = table.find((row) => row.id === statsId)?.rank ?? state.players.length;
            return { place, of: state.players.length, beaten: table.filter((row) => row.rank > place).length };
          })()
        : undefined,
      movement: movementOf({ movement: state.movement }),
      nations: earthRounds.flatMap((r) => {
        const loc = getLocation(r.locationId);
        return loc ? [nationOf(loc)] : [];
      }),
    };
    const award = (recorded: ReturnType<typeof loadStats>) => {
      setCareerAward({ seed: state.seed, award: recordCareer(recorded, summary).award });
    };
    // A Country Streak's record is its run, not its points.
    if (state.streak) {
      const prev = before.bestCountryStreak ?? 0;
      if (prev > 0 && run > prev) setBeatBest({ seed: state.seed, previous: prev });
      award(recordStreak(before, run));
      return;
    }
    const score = player?.totalScore ?? 0;
    // A health duel ends when someone is out, so its points total is no record.
    const noRecord = healthDuelMatch;
    if (!noRecord) setPriorBest({ seed: state.seed, best: previousBest(before, state.matchLength) });
    if (!noRecord && isNewBest(before, state.matchLength, score))
      setBeatBest({ seed: state.seed, previous: previousBest(before, state.matchLength)! });
    const recorded = recordMatch(before, {
      score,
      length: noRecord ? undefined : state.matchLength,
      // "Duels won": not a draw, and not a party (the career counts those apart).
      won: summary.won && !summary.party,
      distances,
      countryHits: { ZA: za, NL: nl, WORLD: world },
      fastestAccurateMs: fastest,
    });
    award(recorded);
  }, [
    state.phase,
    state.locationIds,
    state.roundHistory,
    state.roomCode,
    state.hostId,
    state.winnerIds,
    state.forfeitBy,
    state.mode,
    state.matchLength,
    state.seed,
    state.streak,
    state.duelRule,
    state.movement,
    state.party,
    state.players,
    state.duelKind,
    mode,
    duelKind,
    selfId,
  ]);

  const onGuess = (p: LatLng) => {
    if (!canGuess) return;
    audio.play("pin");
    const now = mode === "solo" ? performance.now() : Date.now();
    const actor = you?.id ?? selfId;
    if (mode === "duel" && duelKind === "online") {
      if (serverMode || !hostRef.current)
        setState((current) => ({
          ...current,
          players: current.players.map((player) =>
            player.id === selfId ? { ...player, guess: p } : player,
          ),
        }));
      else dispatch({ type: "PLACE_PIN", playerId: actor, guess: p, now });
      // A party's pins stay on the player's own screen until locked (the lock
      // carries the pin): twenty players dragging pins would have the server
      // re-send the room to everyone on every move.
      if (serverMode && !party)
        socketSend({
          t: "pin",
          lat: p.latitude,
          lng: p.longitude,
          questionIndex: state.questionIndex,
        });
    } else dispatch({ type: "PLACE_PIN", playerId: actor, guess: p, now });
  };

  const lock = useCallback(() => {
    const current = stateRef.current;
    const me =
      duelKind === "hotseat"
        ? current.players.find((p) => p.id === current.activeSeatId)
        : current.players.find((p) => p.id === selfId);
    if (
      !me?.guess ||
      me.locked ||
      !["round_active", "waiting_for_opponent", "player_locked"].includes(current.phase)
    )
      return;
    if (duelKind === "hotseat" && current.phase === "waiting_for_opponent") return;
    audio.play("lock");
    setShutter((n) => n + 1);
    const pending = {
      roundStartedAtMs: current.roundStartedAtMs,
      questionIndex: current.questionIndex,
      lat: me.guess.latitude,
      lng: me.guess.longitude,
      // The host times the lock by this, so a slow link or a sleeping host
      // phone does not cost this player the time it took to get there.
      lockedAt: Date.now() + clockOffset.current,
    };
    if (serverMode) {
      // Hold it pending here too: the lock is only real once the server says
      // so, and until then the button must not fire a second one.
      setPendingLock(pending);
      socketSend({
        t: "lock",
        lat: pending.lat,
        lng: pending.lng,
        questionIndex: pending.questionIndex,
      });
      return;
    }
    if (mode === "duel" && duelKind === "online" && !hostRef.current) {
      setPendingLock(pending);
      p2pSend({ t: "lock", ...pending });
    } else
      dispatch({
        type: "LOCK",
        playerId: me.id,
        now: mode === "solo" ? performance.now() : Date.now(),
      });
  }, [mode, duelKind, serverMode, socketSend, dispatch, p2pSend, selfId]);

  // Neither transport guarantees delivery, so an unacknowledged lock is said
  // again until the room shows it. The socket's outbox only holds what was
  // issued while the socket was down: a lock written to a socket whose link
  // then died under it was lost, and the player sat on "Sending your guess"
  // with no button until the round expired and scored nothing. Saying it
  // twice is safe: a locked seat ignores a second lock, and a lock for a
  // place the room has left is dropped.
  // A host that has gone stops it: the lock was posted to a departed host
  // every 0.9 s for as long as the tab stayed open. A host that is only
  // silent is still asked: the lock arrives when it is back.
  useEffect(() => {
    if (!pendingLock || you?.locked || state.revealed || hostGone || hostOverdue) return;
    if (
      !matchesQuestion(
        { roundStartedAtMs: state.roundStartedAtMs, questionIndex: state.questionIndex },
        pendingLock,
      )
    )
      return;
    const again = serverMode
      ? () => socketSend({ t: "lock", lat: pendingLock.lat, lng: pendingLock.lng, questionIndex: pendingLock.questionIndex })
      : () => p2pSend({ t: "lock", ...pendingLock });
    const id = window.setInterval(again, serverMode ? 2000 : 900);
    return () => window.clearInterval(id);
  }, [
    serverMode,
    pendingLock,
    state.roundStartedAtMs,
    state.questionIndex,
    state.revealed,
    you?.locked,
    hostGone,
    hostOverdue,
    p2pSend,
    socketSend,
  ]);

  /** Leave the match for `to`: Home, Quit match, New opponent, Play vs Grok. */
  const leaveTo = (to: string) => {
    audio.stopAmbience();
    // Leaving an online room says so, in a duel as in a party. On the match
    // server the seat goes at once (no reconnect grace); peer to peer, the
    // host frees a guest's seat, or the guests learn the host has gone. A
    // duel without a goodbye left the guest on a round that never ended, and
    // gave the host a free win for pressing Start before the empty seat was
    // noticed. The message needs a moment on the wire before the page lets
    // go of the connection.
    // Said whether or not this page has seen its own seat yet: the host may
    // have given it one a moment ago (a guest who leaves straight away would
    // otherwise sit on the table until the relay forgets them). A goodbye
    // from someone without a seat changes nothing.
    const online = mode === "duel" && duelKind === "online";
    // Leaving is for good: a later visit to this room starts fresh.
    if (online && !serverMode) forgetFollowedHost(tabStorage(), p2pRoom);
    if (online && !hostGone) {
      leaving.current = true;
      // A host who leaves a room closes it: coming back by Back must open a
      // fresh one, not quietly resume a match the guests were told is over
      // (and win it by forfeit once the empty seat is noticed).
      if (!serverMode && hostRef.current && roomCode) {
        try {
          sessionStorage.removeItem(`atlas-host:${party ? "party:" : ""}${roomCode}`);
        } catch {
          /* Nothing saved, nothing to resume. */
        }
      }
      if (serverMode) socketSend({ t: "leave" });
      // A guest's goodbye is addressed to its host: the relay drops what a
      // leaver said to the room at large (its hellos, a host's heartbeat).
      else p2pSend({ t: "bye" }, hostRef.current ? undefined : state.hostId || following || p2pHostId || undefined);
      window.setTimeout(() => {
        // Anything that reached the relay for this page meanwhile (a guest's
        // hello sent before it heard the goodbye) goes with it, and so does a
        // host's room. The room stops polling first, so it cannot take back
        // the room it just gave up.
        if (!serverMode) p2pLeaveForGood();
        navigate(to);
      }, 150);
      return;
    }
    navigate(to);
  };
  const quit = () => leaveTo("/");

  const keyboardStart = useRef(false);
  // Pass and play: the phone changes hands. Taken from the keyboard, the map
  // takes focus when the turn's clock starts, as after a title card.
  const handingOff = duelKind === "hotseat" && state.phase === "waiting_for_opponent";
  const handOff = useCallback(
    (byKeyboard: boolean) => {
      if (byKeyboard) keyboardStart.current = true;
      dispatch({ type: "HANDOFF_DONE", now: Date.now() });
    },
    [dispatch],
  );
  useEffect(() => {
    if (state.phase !== "round_active" || !keyboardStart.current) return;
    keyboardStart.current = false;
    const id = requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('[aria-label="Guessing map"]')?.focus({ preventScroll: true }),
    );
    return () => cancelAnimationFrame(id);
  }, [state.phase, state.questionIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The pause menu is a dialog: it answers its own keys (Esc resumes).
      // Its Esc can also reach this listener after the resume has rendered,
      // so a key a dialog already handled is left alone.
      if (paused || e.defaultPrevented) return;
      if (showFaceoff && (e.key === "Enter" || e.key === " " || e.key === "Escape")) {
        e.preventDefault();
        endFaceoff();
        return;
      }
      const el = e.target as HTMLElement | null;
      const typing = el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.isContentEditable;
      if (e.key === "Escape") {
        if (exploring) leaveExplore();
        if (showSettings) {
          setShowSettings(false);
          return;
        }
        // Esc pauses a solo round (after leaving the explore view first).
        if (!typing && !exploring && canPause) {
          e.preventDefault();
          pause("menu");
          return;
        }
      }
      if (typing || showSettings) return;
      if ((e.key === "Enter" || e.key === " ") && state.phase === "round_intro") {
        // Started from the keyboard: the map takes focus when the round
        // opens, instead of fifteen Tabs away behind the header buttons. A
        // guest's key starts nothing, but says as much about how they play.
        keyboardStart.current = true;
        if (e.key === "Enter" && introStartable) finishIntro();
        return;
      }
      // Enter hands the phone on wherever focus is, once: a held Enter from
      // the lock that opened the hand-off must not pass it straight on. Its
      // default goes too, or a focused button would take it a second time.
      if (e.key === "Enter" && handingOff) {
        e.preventDefault();
        if (!e.repeat) handOff(true);
        return;
      }
      if (
        e.key === "Enter" &&
        (state.phase === "round_active" ||
          (state.phase === "waiting_for_opponent" && duelKind === "online"))
      ) {
        // A focused button's Enter is that button's: Enter on the greyed
        // Street View side showed why and locked the guess as well.
        if (el?.closest("button, a[href], [role=button]")) return;
        lock();
        return;
      }
      // Not a held key: an Enter still down from dismissing the round's
      // splash would carry on straight past the reveal it just uncovered.
      if (e.key === "Enter" && showingReveal && !e.repeat) {
        continueRound();
        return;
      }
      if ((e.key === "m" || e.key === "M") && (state.phase === "round_active" || showingReveal)) {
        // In Explore view the map is folded away: M brings it back first.
        if (exploring && !showingReveal) leaveExplore();
        else setExpanded((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    state.phase,
    showSettings,
    lock,
    finishIntro,
    continueRound,
    showingReveal,
    duelKind,
    paused,
    exploring,
    canPause,
    pause,
    showFaceoff,
    endFaceoff,
    leaveExplore,
    handingOff,
    handOff,
    introStartable,
  ]);

  // Both transports report trouble the same way: the P2P room through its
  // error channel, the socket by not being open. Without this, a dropped
  // match-server connection was invisible mid-round.
  const connectionNotice =
    mode === "duel" && duelKind === "online"
      ? serverMode
        ? socketConnected
          ? null
          : "Connection lost. Reconnecting…"
        : p2pError
      : null;

  const shareUrl = useMemo(() => {
    if (typeof window === "undefined" || !roomCode) return "";
    return `${window.location.origin}/duel/${roomCode}`;
  }, [roomCode]);

  // No seat for this visitor: say why, instead of a room that never starts.
  if (refusal && roomCode) {
    return (
      <RoomRefused
        reason={refusal}
        party={isParty(state)}
        roomCode={roomCode}
        onHome={quit}
        onOwn={() => leaveTo(isParty(state) ? "/party" : "/duel")}
        notice={hostWord}
      />
    );
  }

  // Solo, bot and pass-and-play matches are dealt by this screen's first
  // effect. Until then the state is the empty lobby, which painted a HUD of
  // placeholder numbers (or a private room) for a moment: show the bare stage.
  if (state.phase === "lobby" && (mode === "solo" || duelKind !== "online")) {
    return <main className="match-stage relative min-h-dvh overflow-hidden bg-bg" aria-busy="true" />;
  }

  if (
    mode === "duel" &&
    party &&
    roomCode &&
    (state.phase === "lobby" ||
      state.phase === "waiting_for_players" ||
      state.phase === "rematch_pending")
  ) {
    const online = serverMode ? socketJoined && socketConnected : p2pJoined;
    return (
      <PartyRoom
        state={state}
        selfId={selfId}
        roomCode={roomCode}
        isHost={Boolean(state.hostId) && state.hostId === selfId}
        status={(serverMode ? null : p2pError) ?? (online ? (state.players.length ? null : "Joining the room…") : "Connecting…")}
        notice={hostWord}
        reducedMotion={settings.reducedMotion}
        onStart={() => {
          audio.unlock();
          if (serverMode) socketSend({ t: "start" });
          else dispatch({ type: "START_MATCH", now: Date.now() });
        }}
        onHome={quit}
        onRetry={() => leaveTo("/party#join")}
      />
    );
  }

  if (
    mode === "duel" &&
    (state.phase === "lobby" ||
      state.phase === "waiting_for_players" ||
      state.phase === "rematch_pending")
  ) {
    const failed = p2pPeers.some((peer) => peer.connectionState === "failed");
    const lobbyRival =
      state.players.length === 2 ? state.players.find((p) => p.id !== selfId) : undefined;
    // A match starts with two players who are here: a seat whose player has
    // dropped away is not one, and Start did nothing when pressed.
    const lobbyReady = state.players.filter((p) => p.connected).length >= 2;
    const seatText =
      (serverMode ? null : p2pError) ??
      (failed
        ? "Using the room relay to connect"
        : (serverMode ? socketJoined && socketConnected : p2pJoined)
          ? state.players.length === 0
            ? "Joining room…"
            : "Waiting for opponent"
          : "Connecting…");
    return (
      <DuelRoom
        state={state}
        selfId={selfId}
        roomCode={roomCode ?? ""}
        shareUrl={shareUrl}
        hosting={hostRef.current}
        serverMode={serverMode}
        ready={lobbyReady}
        rival={lobbyRival}
        seatText={seatText}
        hostNotice={hostWord?.text ?? null}
        hostLeft={Boolean(hostWord?.final)}
        reducedMotion={settings.reducedMotion}
        onStart={() => dispatch({ type: "START_MATCH", now: Date.now() })}
        onBot={() => {
          forgetJoinedByCode();
          leaveTo("/duel/bot");
        }}
        onLeave={() => {
          forgetJoinedByCode();
          quit();
        }}
        onRetry={() => {
          forgetJoinedByCode();
          leaveTo("/duel#join");
        }}
      />
    );
  }

  if (state.phase === "final_reveal" || state.phase === "match_complete") {
    // An online rival who is not on the results (a goodbye, or its seat given
    // up after the wait): a Rematch would only open an empty room, so it
    // rests with the reason, and New opponent is the way on. A rival who
    // comes back (by the room link, or a phone waking) says hello, is seated
    // again and the button comes back.
    const rival =
      mode === "duel" && duelKind === "online" && !partyOn
        ? state.players.find((p) => p.id !== selfId)
        : undefined;
    const rivalGone: ForfeitCause | null =
      rival && !rival.connected
        ? saidBye.includes(rival.id) || (state.forfeitBy === rival.id && state.forfeitCause !== "dropped")
          ? "left"
          : "dropped"
        : null;
    return (
      <FinalResults
        state={state}
        selfId={selfId}
        reducedMotion={settings.reducedMotion}
        beatBest={beatBest?.seed === state.seed ? beatBest.previous : undefined}
        best={priorBest?.seed === state.seed ? priorBest.best : undefined}
        career={careerAward?.seed === state.seed ? careerAward.award : undefined}
        onRematch={() => {
          // A party plays again when its host says so; everyone returns to the room.
          if (partyOn && !partyHost) return;
          statsRecorded.current = false;
          const seed = randomSeed();
          if (serverMode) {
            socketSend({ t: "rematch" });
            return;
          }
          if (mode === "duel" && duelKind === "online" && !hostRef.current) {
            rematchWord.current = {
              t: "rematch",
              nextSeed: seed,
              roundStartedAtMs: state.roundStartedAtMs,
              questionIndex: state.questionIndex,
            };
            p2pSend(rematchWord.current);
            setRematchSent(true);
            return;
          }
          const now = mode === "solo" ? performance.now() : Date.now();
          // A duel host on the relay keeps only the seats that have just
          // answered; its rival sits down again when the room reaches it.
          const relayDuel = mode === "duel" && duelKind === "online" && !partyOn && !serverMode;
          const kept = relayDuel
            ? rematchSeats(state, selfId, rematchAsk ? { from: rematchAsk, at: rematchAskAt.current } : null, now)
            : undefined;
          dispatch({
            type: "REMATCH",
            seed,
            now,
            keep: kept,
            difficulty: settings.difficulty,
            matchLength: settings.matchLength,
            atlas: settings.atlas,
            avoidLocationIds: loadRecentIds(),
            streetView: streetViewUsable(),
            movement: settings.movement,
            duelRule: settings.duelRule,
          });
          // Both have asked for it: no lobby stop on the way back in.
          if (rematchAsk && kept?.includes(rematchAsk)) dispatch({ type: "START_MATCH", now });
        }}
        rematchNote={
          hostGone
            ? hostLeftNotice(hostName, partyOn)
            : hostSilent
            ? `Lost touch with ${hostName ?? "the host"}`
            : rivalGone
            ? rivalGoneNotice(rival?.name, rivalGone)
            : partyOn
              ? partyHost
                ? "Play again brings everyone back to the room."
                : `${state.players.find((p) => p.id === state.hostId)?.name ?? "The host"} decides whether the party plays again.`
              : rematchAsk && hostRef.current
              ? `${state.players.find((p) => p.id === rematchAsk)?.name ?? "Your rival"} wants a rematch`
              : rematchSent
                ? `Asked ${state.players.find((p) => p.id === state.hostId)?.name ?? "the host"} for a rematch`
                : undefined
        }
        rematchLabel={
          partyOn
            ? partyHost
              ? "Play again"
              : hostGone
                ? "Party over"
                : "Waiting for the host"
            : rematchAsk && hostRef.current
              ? "Accept rematch"
              : rematchSent
                ? "Waiting…"
                : undefined
        }
        rematchPending={rematchSent || hostSilent || hostGone || Boolean(rivalGone) || (partyOn && !partyHost)}
        onHome={quit}
        onNewOpponent={() => leaveTo("/duel")}
      />
    );
  }

  // Escape, health duels and Country Streak: every place is its own round.
  const byPlace = placeByPlace(state);
  const healthDuel = isHealthDuel(state);
  const runSoFar = state.streak ? streakCount(state) : 0;
  // A streak or a health duel runs until it ends: there are no rounds to count off.
  const fixedLength = !state.streak && !healthDuel;
  const hitMultiplier = damageMultiplier(state.questionIndex + 1);
  const qNum = byPlace ? 1 : questionInRound(state.questionIndex) + 1;
  const rounds = state.totalRounds || 4;
  // The last round of a multi-round match: real places, like every other.
  const finalRound =
    !byPlace && rounds > 1 && state.roundIndex === rounds - 1 && !cosmic;
  const roundLabel = state.streak
    ? `Country Streak · place ${state.questionIndex + 1}`
    : partyOn
      ? `Round ${state.roundIndex + 1} of ${rounds}`
    : healthDuel
      ? `Round ${state.roundIndex + 1} · ×${hitMultiplier} damage`
      : state.matchLength === "escape"
        ? `Round ${state.roundIndex + 1} of ${rounds}${state.questionIndex === 4 && state.atlas.preset === "sa-nl" && !state.atlas.cities?.length ? " · World wildcard" : ""}`
        : `Round ${state.roundIndex + 1} of ${rounds} · Q${qNum}/${Math.min(QUESTIONS_PER_ROUND, state.totalQuestions - state.roundIndex * QUESTIONS_PER_ROUND)}`;
  // What this place did under the match's rule: a health duel's damage, or a
  // streak's verdict. Read from the record of the place just revealed.
  const revealedRecord = state.revealed ? state.roundHistory.at(-1) : undefined;
  // The celebration after a round: rounds won so far and the moments worth
  // calling out (round-moment.ts). Place-by-place matches count each place;
  // longer ones count rounds of ten.
  const momentIds = state.players.map((p) => p.id);
  const momentFor = (groupOf: (r: { index: number }) => number) =>
    revealedRecord
      ? roundMoment(state.roundHistory, momentIds.length === 2 ? momentIds : [you?.id ?? selfId], groupOf, {
          leadBy: healthDuel ? "health" : "points",
          selfId: you?.id ?? selfId,
        })
      : undefined;
  const placeMoment = byPlace && !state.streak ? momentFor((r) => r.index) : undefined;
  const tenMoment = !byPlace ? momentFor((r) => Math.floor(r.index / QUESTIONS_PER_ROUND)) : undefined;
  // Country Streak: every fifth country in a row gets the full celebration.
  const streakMilestone = Boolean(
    state.streak && revealedRecord?.streak?.correct && streakCount(state) >= 5 && streakCount(state) % 5 === 0,
  );
  const hit = healthDuel ? revealedRecord?.damage : undefined;
  const hitPlayer = hit ? state.players.find((p) => p.id === hit.playerId) : undefined;
  const ruleNote: { text: string; tone: "hit" | "keep" | "miss" | "even" } | undefined = healthDuel
    ? hit && hitPlayer
      ? {
          tone: "hit",
          text: `${hitPlayer.id === selfId && duelKind !== "hotseat" ? "You lose" : `${hitPlayer.name} loses`} ${hit.amount.toLocaleString()} health${
            hit.multiplier > 1 ? ` (gap ×${hit.multiplier})` : ""
          } · ${(hitPlayer.health ?? 0) > 0 ? `${(hitPlayer.health ?? 0).toLocaleString()} left` : "knocked out"}`,
        }
      : revealedRecord
        ? { tone: "even", text: "Dead level: no damage this round" }
        : undefined
    : state.streak && revealedRecord?.streak
      ? revealedRecord.streak.correct
        ? { tone: "keep", text: `Right country · ${streakCount(state)} in a row` }
        : {
            tone: "miss",
            text: `${
              revealedRecord.streak.guessed
                ? `Your pin was in ${revealedRecord.streak.guessed}.`
                : you?.guess
                  ? "Your pin was at sea."
                  : "Time ran out."
            } The streak ends at ${streakCount(state)}.`,
          }
      : undefined;
  // Rule chips on the round's title card.
  const introRules: Array<{ kind: "movement" | "health" | "streak"; label: string; accent?: boolean }> = [
    ...(movement !== "moving" && !cosmic
      ? [
          {
            kind: "movement" as const,
            label: movement === "no-move" ? "No move · look and zoom only" : "NMPZ · no move, no pan, no zoom",
          },
        ]
      : []),
    ...(healthDuel
      ? [{ kind: "health" as const, label: `×${hitMultiplier} damage this round`, accent: hitMultiplier > 1 }]
      : []),
    ...(state.streak ? [{ kind: "streak" as const, label: "One wrong country ends the run" }] : []),
  ];
  // Same test as the clock itself: your time is still running after the other
  // player locks (the duel is then "waiting_for_opponent"), so the last ten
  // seconds must still read as urgent — they are the tensest of the round.
  const clockRunning =
    !paused &&
    (state.phase === "round_active" ||
      ((state.phase === "waiting_for_opponent" || state.phase === "player_locked") &&
        duelKind !== "hotseat"));
  const urgent = remaining <= 10 && clockRunning && !you?.locked;
  const lastFive = showingReveal ? undefined : finalCount(remaining, clockRunning, Boolean(you?.locked));
  // Locked (or sending the lock) while the round waits on others: what for.
  const waitingOn =
    (you?.locked || (pendingLock && matchesQuestion(state, pendingLock))) && !showingReveal
      ? (!you?.locked
          ? "Sending your guess…"
          : partyOn
            ? `${partyLocks.locked} of ${partyLocks.of} locked`
            : opponent?.kind === "bot"
              ? `${opponent.name} is guessing…`
              : "Guess locked")
      : null;
  // Online rounds also say how long is left. Kept apart from the note: the
  // bar announces the note, and a number that changes every second must not.
  const waitingLeft =
    waitingOn && mode === "duel" && duelKind === "online" ? `${Math.ceil(remaining)}s left` : undefined;

  return (
    <main
      ref={gameRoot}
      className={cn(
        "match-stage relative min-h-dvh overflow-hidden bg-bg",
        exploring && !showingReveal && "is-exploring",
        cosmic && "is-cosmos",
        showingReveal && "is-revealing",
        shake && "atlas-shake",
        kickoff > 0 && "is-kickoff",
      )}
    >
      <h1 className="sr-only">Atlas Duel · {roundLabel}</h1>
      {/* Locking in: a camera shutter over everything, even the splash. */}
      {shutter > 0 && <i key={shutter} className="scene-flash" aria-hidden />}

      {showFaceoff && partyOn && you && (
        <PartyRollCall
          players={state.players}
          selfId={you.id}
          hostId={state.hostId}
          rule={`${state.totalQuestions} places · ${state.durationSec}s each · highest total wins`}
          reducedMotion={settings.reducedMotion}
          onDone={endFaceoff}
        />
      )}
      {showFaceoff && !partyOn && you && opponent && (
        <VsFaceoff
          left={{
            name: you.name,
            avatarId: you.avatarId,
            tag:
              duelKind === "hotseat"
                ? "Player one"
                : `You · level ${levelOf(loadStats().xp ?? 0).level} ${levelOf(loadStats().xp ?? 0).title}`,
          }}
          right={{
            name: opponent.name,
            avatarId: opponent.avatarId,
            tag: opponent.kind === "bot" ? "Bot rival" : duelKind === "hotseat" ? "Player two" : "Online rival",
          }}
          rule={[
            healthDuel
              ? `Health duel · ${START_HEALTH.toLocaleString()} each`
              : `Points race · ${rounds} ${rounds === 1 ? "round" : "rounds"}`,
            movement !== "moving" ? MOVEMENT_NAME[movement] : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          reducedMotion={settings.reducedMotion}
          onDone={endFaceoff}
        />
      )}
      {(state.phase === "round_intro" || introExit === introKey) && (
        <RoundIntro
          key={introKey}
          held={showFaceoff}
          leaving={state.phase !== "round_intro"}
          round={state.roundIndex + 1}
          totalRounds={rounds}
          question={byPlace ? undefined : qNum}
          questionsInRound={Math.min(
            QUESTIONS_PER_ROUND,
            state.totalQuestions - state.roundIndex * QUESTIONS_PER_ROUND,
          )}
          atlasLabel={atlasLabel(state.atlas)}
          seconds={state.durationSec || 45}
          wildcard={
            state.matchLength === "escape" &&
            state.questionIndex === 4 &&
            state.atlas.preset === "sa-nl" &&
            !state.atlas.cities?.length
          }
          cosmos={cosmic}
          note={
            reconstructionRound
              ? ROUND4_3D_LIVE
                ? "3D reconstruction"
                : "Reconstruction"
              : finalRound
                ? `Final round · ${state.durationSec || 45}s on the clock`
                : undefined
          }
          holdMs={introHoldMs}
          waiting={!sceneReady}
          reducedMotion={settings.reducedMotion}
          onStart={finishIntro}
          canStart={introStartable}
          atlas={state.atlas}
          kicker={
            state.streak
              ? runSoFar
                ? `Country Streak · ${runSoFar} in a row`
                : "Country Streak"
              : healthDuel
                ? `Round ${state.roundIndex + 1} · health duel`
                : undefined
          }
          title={state.streak ? "Which country?" : undefined}
          rules={introRules}
        />
      )}

      {/* While the phone changes hands the match behind the cover is inert:
          out of the tab order and hidden from screen readers. */}
      <div className="scene-viewport" inert={handingOff}>
        <Suspense fallback={<div className="absolute inset-0 bg-bg-subtle" />}>
          {/* Street View is searched once per place and stays loaded while the
              photo is on screen, so switching back is instant and keeps where
              the player walked to. */}
          {!cosmic && streetAvailable && streetTarget && (
            <StreetViewScene
              key={`${streetTarget.latitude},${streetTarget.longitude}${seatKey}`}
              target={streetTarget}
              wide={streetOnly}
              hidden={!showStreet}
              still={streetStill}
              movement={movement}
              interactive={
                canGuess && !showSettings && !showingReveal && showStreet && !streetStill && movement !== "nmpz"
              }
              showHints={settings.showHints}
              onReady={() => {
                setStreetReadySrc(scene?.src ?? null);
                if (showStreet) markSceneReady();
              }}
              onUnavailable={() => setStreetFailedSrc(scene?.src ?? null)}
            />
          )}
          {cosmic && scene?.cosmos ? (
            <CosmosScene
              key={`${state.questionIndex}:${scene.cosmos.seed}`}
              look={scene.cosmos}
              clue={showingReveal ? undefined : scene.clue}
              reducedMotion={settings.reducedMotion}
              interactive={!showSettings}
            />
          ) : showStreet ? null : streetOnly ? (
            <div className="street-view-missing" role="status">
              <p>Street View could not load this place.</p>
              <p>Make your best guess, or wait out the clock.</p>
            </div>
          ) : live3d && env && !scene3dFailed ? (
            <Round4Scene
              key={env.id}
              env={env}
              reducedMotion={settings.reducedMotion}
              onUnavailable={() => setScene3dFailed(true)}
              movement={movement}
            />
          ) : scene?.isPano && !panoFailed ? (
            <PanoViewer
              key={`${scene.src}${seatKey}`}
              src={scene.src}
              imageId={scene.imageId}
              provider={scene.provider}
              heading={scene.heading}
              pitch={scene.pitch}
              alt="Location to identify"
              reducedMotion={settings.reducedMotion}
              interactive={canGuess && !showSettings && !showingReveal && movement !== "nmpz"}
              onReady={markSceneReady}
              onError={() => setPanoFailed(true)}
            />
          ) : flatScene ? (
            <SceneExplorer
              key={`${flatScene.src}${seatKey}`}
              src={flatScene.src}
              fit={settings.photoFit}
              onToggleFit={() =>
                setSettings((current) => ({
                  ...current,
                  photoFit: current.photoFit === "contain" ? "cover" : "contain",
                  photoFitChosen: true,
                }))
              }
              showHints={settings.showHints}
              fallbacks={flatScene.fallbacks}
              views={flatScene.views}
              movement={movement}
              sourceUrl={loc?.sourceUrl}
              title={loc?.title}
              alt="Location to identify"
              reducedMotion={settings.reducedMotion}
              interactive={canGuess && !showSettings && !showingReveal}
              onReady={markSceneReady}
            />
          ) : (
            <div className="absolute inset-0 bg-bg-subtle" />
          )}
        </Suspense>
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(9,9,11,0.22)_0%,transparent_18%,transparent_78%,rgba(9,9,11,0.28)_100%)]" />
        {swapped && !showingReveal && (
          <p className="scene-swap-notice" role="status">
            Street View could not load that place, so here is another.
            {swapped === "live" ? " The clock has restarted." : ""}
          </p>
        )}
        {/* A lens over the photo: vignette and grain, and in the last ten
            seconds a red edge that closes in on every heartbeat. */}
        <div
          className={cn("scene-atmos", urgent && "is-urgent", showingReveal && "is-calm")}
          style={
            {
              "--tension": urgent ? Math.min(1, Math.max(0, (10 - remaining) / 10)) : 0,
            } as React.CSSProperties
          }
          aria-hidden
        >
          <i className="scene-grain" />
          <i className="scene-tension" />
        </div>
        {/* The last five seconds thump over the scene, one number a beat. */}
        {lastFive != null && (
          <span key={lastFive} className="final-count" aria-hidden>
            {lastFive}
          </span>
        )}
      </div>

      {/* The switch is on every photo and Street View round, from the
          first second: Photo first, Street View once a panorama is found.
          It used to appear only after the search, and never on places with
          no photo of their own, so whole rounds went by without it. */}
      {!cosmic && scene && (
        <div className={cn("view-source", showingReveal && "is-reveal")} role="group" aria-label="Scene" inert={handingOff}>
          <button
            type="button"
            aria-pressed={viewSource === "photo"}
            onClick={() => setViewSource("photo")}
          >
            Photo
          </button>
          <button
            type="button"
            aria-pressed={viewSource === "street"}
            aria-disabled={streetWhy ? true : undefined}
            aria-describedby={streetWhy ? "street-why" : undefined}
            title={streetWhy ?? undefined}
            className={cn(
              streetWhy && "is-waiting",
              streetWhy === STREET_VIEW_SEARCHING && "is-searching",
              streetArrivedAt > 0 && !streetWhy && "is-arrived",
            )}
            onClick={(e) => {
              if (!streetWhy) {
                setViewSource("street");
                return;
              }
              // Not a dead tap: the side shakes its head and says why.
              setWhyShownAt(Date.now());
              setRivalLockedAt(0);
              if (!settings.reducedMotion && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
                e.currentTarget.animate(
                  [
                    { transform: "translateX(0)" },
                    { transform: "translateX(-4px)" },
                    { transform: "translateX(4px)" },
                    { transform: "translateX(0)" },
                  ],
                  { duration: 180, easing: "ease-out" },
                );
              }
            }}
          >
            Street View
            {streetWhy === STREET_VIEW_SEARCHING && (
              <span className="sv-dots" aria-hidden>
                <i />
                <i />
                <i />
              </span>
            )}
          </button>
          {streetWhy && (
            <span id="street-why" className="sr-only">
              {streetWhy}
            </span>
          )}
          {whyShownAt > 0 && streetWhy && !showingReveal && (
            <p key={whyShownAt} className="view-source-why" role="status">
              {streetWhy}
            </p>
          )}
          <span className="sr-only" role="status">
            {streetArrivedAt > 0 && !streetWhy ? "Street View is available" : ""}
          </span>
        </div>
      )}
      {/* Portrait phones: the Explore toggle sits on the photo, in thumb
          reach, instead of at the very top of the screen (classic.css). */}
      {!showingReveal && (
        <button
          type="button"
          className="scene-expand"
          // Behind the pass-the-phone cover it must not take focus or a tap.
          inert={handingOff}
          aria-pressed={exploring}
          aria-label={exploring ? "Show map" : "Explore view"}
          title={exploring ? "Show map" : "Explore view: the photo, full screen"}
          onClick={toggleExplore}
        >
          {/* Shown while exploring only in a cosmos round, whose ruler has
              no thumb bar: then it is the way back to the ruler. */}
          {exploring ? <Map size={18} aria-hidden /> : <ScanEye size={18} aria-hidden />}
        </button>
      )}

      <header
        ref={measureHud}
        inert={handingOff}
        className="match-hud relative z-20 flex items-start justify-between gap-3 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]"
      >
        <div className="flex min-w-0 flex-col gap-2">
          {/* Portrait phones lay this out as one row: the clock, and beside
              it the pot over where the match stands. Elsewhere both wrappers
              are display: contents and the column reads as it always has. */}
          <div className="hud-clock">
            {!showingReveal && (
              <TimerRing
                remaining={remaining}
                running={clockRunning && state.phase !== "round_intro"}
                duration={state.durationSec || 45}
                urgent={urgent}
                locked={Boolean(you?.locked && !showingReveal)}
              />
            )}
            <div className="hud-pot-stack">
              {/* What a perfect guess still earns: steps down with the clock. */}
              {!showingReveal && (
                <PointsPot
                  remaining={remaining}
                  duration={state.durationSec || ROUND_DURATION_SEC}
                  running={clockRunning && state.phase !== "round_intro"}
                  lockedAt={
                    you?.locked && you.responseMs != null
                      ? Math.max(0, (state.durationSec || ROUND_DURATION_SEC) - you.responseMs / 1000)
                      : undefined
                  }
                />
              )}
              {/* The rounds, the current one draining with the clock. On
                  portrait phones a bar along the top edge; a streak or a
                  health duel (no fixed length) and Mono (which says it in
                  words) draw it there only, as a pure time cue. */}
              <RoundPips
                index={fixedLength ? state.roundIndex : 0}
                total={fixedLength ? state.totalRounds || 4 : 1}
                phoneOnly={mono || !fixedLength}
                left={
                  showingReveal
                    ? undefined
                    : clockShare(
                        remaining,
                        state.durationSec || ROUND_DURATION_SEC,
                        clockRunning && state.phase !== "round_intro" && !you?.locked,
                      )
                }
                urgent={urgent && !you?.locked && !showingReveal}
              />
              <div className="hud-sub">
                {mono ? (
                  <MatchMeta
                    round={state.roundIndex + 1}
                    rounds={state.totalRounds || 4}
                    question={qNum}
                    escape={byPlace}
                    // Shorthand like the count it replaces ("R 2/4"): the
                    // phone HUD gives this line a narrow column.
                    label={
                      state.streak
                        ? `STREAK ${runSoFar}`
                        : healthDuel
                          ? `R ${state.roundIndex + 1} · ×${hitMultiplier}`
                          : undefined
                    }
                    spoken={healthDuel ? `Round ${state.roundIndex + 1}, damage times ${hitMultiplier}` : undefined}
                  />
                ) : (
                  !byPlace && <QuestionMark current={qNum} />
                )}
                {reconstructionRound ? (
                  <div className={cn("hud-chip w-fit border border-border px-2.5 py-1 text-xs label-case text-muted", hudChip)}>
                    {ROUND4_3D_LIVE ? "3D reconstruction" : "Reconstruction plates"}
                  </div>
                ) : cosmic ? (
                  <div className={cn("hud-chip is-accent w-fit border border-accent/40 px-2.5 py-1 text-xs label-case text-accent", hudChip)}>
                    Cosmos round
                  </div>
                ) : finalRound ? (
                  <div className={cn("hud-chip is-accent w-fit border border-accent/40 px-2.5 py-1 text-xs label-case text-accent", hudChip)}>
                    Final round
                  </div>
                ) : null}
                {movement !== "moving" && !cosmic && !showingReveal && (
                  <div
                    className={cn("hud-chip hud-rule w-fit border border-border px-2.5 py-1 text-xs label-case text-muted", hudChip)}
                    title={movement === "no-move" ? "No move: look and zoom only" : "No move, no pan, no zoom"}
                  >
                    {MOVEMENT_NAME[movement]}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
        <div className="hud-actions flex shrink-0 items-start gap-2">
          {!showingReveal && (
            <button
              type="button"
              className="view-mode-button shrink-0"
              aria-pressed={exploring}
              aria-label={exploring ? "Show map" : "Explore view"}
              title={exploring ? "Show map" : "Explore view: the photo, full screen"}
              onClick={toggleExplore}
            >
              {exploring ? <Map size={17} /> : <Eye size={17} />}
              <span className="view-mode-label">{exploring ? "Show map" : "Explore view"}</span>
            </button>
          )}
          {canFullscreen && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={fullScreen ? "Exit fullscreen" : "Enter fullscreen"}
              onClick={toggleFullscreen}
            >
              {fullScreen ? <Minimize size={18} /> : <Maximize size={18} />}
            </Button>
          )}
          {partyOn ? (
            showingReveal ? null : (
              <PartyHud
                standings={standings}
                selfId={you?.id ?? selfId}
                locked={partyLocks.locked}
                of={partyLocks.of}
                live={clockRunning}
              />
            )
          ) : mode === "duel" && state.players.length > 1 && !showingReveal ? (
            <ScoreTally
              players={state.players}
              selfId={you?.id}
              roundLive={clockRunning || state.phase === "player_locked"}
              urgent={urgent}
              health={healthDuel}
              lastHit={(() => {
                const last = state.roundHistory.at(-1);
                return healthDuel && last?.damage
                  ? { playerId: last.damage.playerId, amount: last.damage.amount, key: last.index }
                  : undefined;
              })()}
            />
          ) : mode === "duel" && showingReveal ? null : (
            <div className={cn("hud-score flex items-center gap-2 rounded-[var(--radius-md)] border border-border py-1.5 pl-1.5 pr-3", mono ? "bg-bg" : "bg-bg/70")}>
              <PlayerAvatar
                id={you?.avatarId}
                size={32}
                live
                mood={
                  you?.locked ? "happy" : urgent ? "surprised" : you?.guess ? "focus" : "neutral"
                }
              />
              <div className="text-right">
                <div className="hud-score-label text-xs label-case text-subtle">
                  {state.streak ? "Streak" : "Score"}
                </div>
                {state.streak && runSoFar > 0 && (
                  // The flame grows hotter as the run goes on, and jumps on each country.
                  <span
                    key={runSoFar}
                    className="hud-streak-flame"
                    style={{ "--heat": Math.min(1, runSoFar / 10) } as React.CSSProperties}
                    aria-hidden
                  >
                    <Flame size={14} />
                  </span>
                )}
                <div className="font-display tabular text-lg leading-none" data-score-target>
                  {/* Country Streak counts countries in a row, not points. */}
                  <RollingScore
                    value={state.streak ? runSoFar : (you?.totalScore ?? 0) - pointsInFlight}
                    reducedMotion={settings.reducedMotion}
                  />
                </div>
              </div>
            </div>
          )}
          <span className="music-hud flex">
            <MusicHudButton />
          </span>
          {/* Solo, mid-round: the menu button pauses (Settings is inside). */}
          {canPause ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Pause"
              title="Pause (Esc)"
              className="shrink-0"
              onClick={() => pause("menu")}
            >
              <PauseIcon className="size-5" />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Settings"
              className="shrink-0"
              onClick={() => setShowSettings(true)}
            >
              <SettingsIcon className="size-5" />
            </Button>
          )}
        </div>
      </header>

      {/* The toast and the Street View reason share the strip under the
          switch on phones: whichever came last is shown. */}
      {rivalLockedAt > 0 && !whyShownAt && !partyOn && !you?.locked && !showingReveal && opponent && (
        <p key={rivalLockedAt} className="rival-locked" role="status">
          <span aria-hidden className="flex">
            <PlayerAvatar id={opponent.avatarId} size={26} mood="happy" gaze={false} />
          </span>
          <span>
            <strong>{opponent.name}</strong> locked in!
          </span>
        </p>
      )}

      {you?.locked && !showingReveal && (
        <LockStamp key={`lock:${state.questionIndex}:${state.roundStartedAtMs ?? 0}`} />
      )}

      {/* The map's action bar says this on every other round; the cosmos
          ruler has no bar. */}
      {cosmic && waitingOn && (
        <p className={cn("waiting-chip relative z-20 mx-4 mt-1 flex w-fit items-center gap-2 border border-border py-1 pl-1 pr-3 text-xs label-case", mono ? "bg-bg" : "rounded-full bg-bg/80")}>
          {/* Whoever we wait on types three dots with their eyes. */}
          <PlayerAvatar
            id={(you?.locked && !partyOn ? opponent : you)?.avatarId}
            size={24}
            mood="waiting"
            gaze={false}
          />
          {waitingOn}
          {waitingLeft ? ` · ${waitingLeft}` : ""}
        </p>
      )}

      {handingOff && (
        <HandOffOverlay name={you?.name ?? ""} avatarId={you?.avatarId} note={handOffNote(state)} onDone={handOff} />
      )}

      {cosmic && (
        <div hidden={exploring && !showingReveal} inert={handingOff}>
          <Suspense fallback={null}>
            <CosmicRuler
              key={seatKey}
              guess={you?.guess}
              onGuess={onGuess}
              disabled={!canGuess}
              truth={showingReveal ? state.truth : undefined}
              truthLabel={showingReveal ? loc?.title : undefined}
              opponent={
                showingReveal && opponent?.guess
                  ? { guess: opponent.guess, name: opponent.name }
                  : null
              }
              reveal={showingReveal}
              selfName={you?.name}
              reducedMotion={settings.reducedMotion}
              urgent={urgent}
              onLock={canGuess ? lock : undefined}
              canLock={Boolean(you?.guess)}
            />
          </Suspense>
        </div>
      )}

      {(loc || scene) && !cosmic && (
        // Not while the phone is being passed: the next player has not taken it yet.
        <div className="contents" inert={handingOff}>
          <GuessMap
            // The map paints its palette once; a new look draws a new map.
            key={theme}
            // Explore view keeps the dock's action bar in thumb reach.
            peek={exploring && !showingReveal}
            onShowMap={leaveExplore}
            guess={you?.guess}
            onGuess={onGuess}
            disabled={!canGuess}
            expanded={expanded}
            onToggleExpand={() => setExpanded((v) => !v)}
            truth={showingReveal ? state.truth : undefined}
            opponent={
              showingReveal && !partyOn && opponent?.guess
                ? { guess: opponent.guess, name: opponent.name }
                : null
            }
            others={partyOn && showingReveal ? partyPins : undefined}
            reveal={showingReveal}
            selfName={you?.name}
            reducedMotion={settings.reducedMotion}
            urgent={urgent}
            onLock={canGuess ? lock : undefined}
            canLock={Boolean(you?.guess)}
            clock={{
              remaining,
              duration: state.durationSec || ROUND_DURATION_SEC,
              running: clockRunning && state.phase !== "round_intro",
              locked: Boolean(you?.locked),
            }}
            countdown={lastFive}
            lockedNote={
              waitingOn
                ? {
                    text: waitingOn,
                    left: waitingLeft,
                    avatarId: (you?.locked && !partyOn ? opponent : you)?.avatarId,
                    sending: !you?.locked,
                  }
                : undefined
            }
            atlas={
              state.matchLength === "escape" &&
              state.questionIndex === 4 &&
              state.atlas.preset === "sa-nl" &&
              !state.atlas.cities?.length
                ? { preset: "mix", nations: [] }
                : state.atlas
            }
          />
        </div>
      )}

      {summarySplash && you && (
        <RoundSummarySplash
          key={`${revealKey}:summary`}
          history={state.roundHistory}
          players={opponent ? [you, opponent] : [you]}
          selfId={you.id}
          roundIndex={state.roundIndex}
          totalRounds={state.totalRounds || 1}
          moment={tenMoment}
          markSelf={duelKind !== "hotseat"}
          reducedMotion={settings.reducedMotion}
          onDone={() => setSummarySeen(revealKey)}
        />
      )}

      {questionSplash && you?.roundScore && partyOn && (
        <PartyRoundSplash
          key={revealKey}
          standings={standings}
          selfId={you.id}
          roundNumber={state.roundIndex + 1}
          totalRounds={state.totalQuestions}
          reducedMotion={settings.reducedMotion}
          onDone={() => setSplashSeen(revealKey)}
        />
      )}
      {questionSplash && you?.roundScore && !partyOn && (
        <RoundSplash
          key={revealKey}
          players={opponent ? [you, opponent] : [you]}
          selfId={you.id}
          score={you.roundScore}
          headline={
            state.streak && revealedRecord?.streak
              ? revealedRecord.streak.correct
                ? "RIGHT COUNTRY"
                : "STREAK OVER"
              : Number.isFinite(you.roundScore.distanceKm)
                ? feedbackHeadline(you.roundScore)
                : "TIME’S UP"
          }
          roundLabel={roundLabel}
          winUnit={
            byPlace
              ? "the round"
              : `question ${questionInRound(state.questionIndex) + 1}`
          }
          roundNumber={
            byPlace && !state.streak ? state.roundIndex + 1 : streakMilestone ? streakCount(state) : undefined
          }
          moment={byPlace && !state.streak ? placeMoment : undefined}
          bannerBig={streakMilestone ? `${streakCount(state)} in a row` : undefined}
          bannerLabel={streakMilestone ? "streak milestone" : undefined}
          fanfare={streakMilestone}
          tone={state.streak && revealedRecord?.streak ? streakTone(revealedRecord.streak.correct, streakMilestone) : undefined}
          note={
            // The headline already says "Right country": the note keeps the count.
            streakMilestone
              ? "Keep it going"
              : state.streak && revealedRecord?.streak?.correct
                ? `${streakCount(state)} in a row`
                : ruleNote?.text
          }
          soloFigure={
            state.streak && revealedRecord?.streak
              ? revealedRecord.streak.correct
                ? `${streakCount(state)}`
                : "×"
              : undefined
          }
          markSelf={duelKind !== "hotseat"}
          reducedMotion={settings.reducedMotion}
          onDone={() => setSplashSeen(revealKey)}
        />
      )}

      {showingReveal && !splashing && you?.roundScore && loc && (
        <RevealOverlay
          score={you.roundScore}
          you={you}
          opponent={opponent}
          locationTitle={loc.title}
          city={placeCity(loc)}
          country={loc ? locationCountryLabel(loc) : ""}
          roundLabel={roundLabel}
          lastRound={lastRound}
          expanded={expanded}
          timedOut={ranOutOfTime(state, you)}
          reducedMotion={settings.reducedMotion}
          markSelf={duelKind !== "hotseat"}
          whose={duelKind === "hotseat" ? you.name : undefined}
          streak={you && !state.streak ? scoreStreak(state.roundHistory, you.id) : 0}
          ruleNote={ruleNote}
          // Solo's match so far; Country Streak counts its run in the rule line.
          trail={
            !opponent && !partyOn && !state.streak
              ? {
                  scores: state.roundHistory.map((r) => r.guesses[you.id]?.score.roundScore),
                  places: state.totalQuestions,
                }
              : undefined
          }
          onContinue={continueRound}
          board={partyOn ? <PartyBoard standings={standings} selfId={you.id} limit={5} /> : undefined}
          countdown={partyOn ? partyCountdown : undefined}
          waitNote={
            partyOn && !partyHost
              ? partyCountdown != null && partyCountdown > 0
                ? `${lastRound ? "Results" : "Next place"} in ${partyCountdown}s`
                : lastRound
                  ? "Results coming up"
                  : "Next place coming up"
              : undefined
          }
        />
      )}

      {pointsInFlight > 0 && showingReveal && !splashing && revealKey && (
        <PointsFly
          key={revealKey}
          points={pointsInFlight}
          reduced={settings.reducedMotion}
          onDone={() => setFlownFor(revealKey)}
        />
      )}

      {scene?.kind === "generated" && !showingReveal && (
        <p className="pointer-events-none absolute left-3 bottom-[calc(var(--atlas-map-h)+0.75rem)] z-10 max-w-[52%] text-[10px] leading-snug text-subtle max-sm:max-w-[70%]">
          Reconstruction · not a live street photo
        </p>
      )}

      {/* One notice at a time: the host's card stands aside while this page's
          own connection is failing (hostContact), and once the room has
          ended, reconnecting is no longer news. */}
      {connectionNotice && !hostWord?.final && (
        <p
          role="status"
          className={cn("absolute top-32 left-4 z-30 border border-border px-4 py-2 text-xs", mono ? "bg-bg" : "rounded-xl bg-bg/95")}
        >
          {connectionNotice}
        </p>
      )}
      {/* The host waiting for a lost guest: play goes on under it, so it takes
          no clicks, offers no one-tap Leave (Settings has Leave, with its
          prompt), and steps aside for the reveal and its splash, which it
          covered on a phone. */}
      {lostGuest && (
        <p
          role="status"
          className="rival-lost"
          hidden={showingReveal || splashing || paused || whyShownAt > 0}
        >
          {lostTouchNotice(lostGuest.name)}
        </p>
      )}
      {hostWord && (
        <div role="status" className={cn("host-silent", hostWord.final && "is-final")}>
          <p>{hostWord.text}</p>
          <button type="button" onClick={quit}>
            {partyOn ? "Leave party" : "Leave match"}
          </button>
        </div>
      )}
      {/* The scene stays covered for the whole pause, Settings included. */}
      {paused && <div className="pause-cover" aria-hidden />}
      {paused && !showSettings && (
        <PauseMenu
          remaining={remaining}
          duration={state.durationSec || ROUND_DURATION_SEC}
          avatarId={settings.avatarId}
          facts={pauseFacts({
            index: state.questionIndex,
            total: state.totalQuestions || TOTAL_QUESTIONS,
            streak: state.streak,
            score: state.streak ? runSoFar : (you?.totalScore ?? 0),
            remaining,
          })}
          away={pausedBy.current === "away"}
          onResume={resume}
          onSettings={() => {
            pausedBy.current = "menu";
            setShowSettings(true);
          }}
          onQuit={quit}
        />
      )}
      {showSettings && (
        <SettingsPanel
          settings={settings}
          onChange={setSettings}
          onClose={() => setShowSettings(false)}
          onQuit={quit}
          leave={leavePrompt({ party: partyOn, host: partyHost })}
        />
      )}
    </main>
  );
}
