import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Heart,
  Link2,
  Pencil,
  SlidersHorizontal,
  Trophy,
} from "lucide-react";
import { useNavigate } from "@/lib/navigation";
import { Button } from "@/components/ui/button";
import { CodeField, type RoomKind } from "@/components/ui/code-field";
import { Input } from "@/components/ui/input";
import { MenuTopBar } from "@/components/game/menu-top-bar";
import { useJoinFocus } from "@/components/game/join-by-code";
import { AvatarBuilder, PlayerAvatar } from "@/components/game/player-avatar";
import { SettingsPanel } from "@/components/game/settings-panel";

import {
  atlasLabel,
  DEFAULT_AVATAR,
  DEFAULT_SETTINGS,
  DIFFICULTY_SECONDS,
  duelRuleLine,
  loadSettings,
  MATCH_LENGTH,
  saveSettings,
  sanitizeAvatar,
  START_HEALTH,
  type AvatarId,
  type DuelRule,
  type GameSettings,
} from "@/lib/game";
import { JOINED_BY_CODE_KEY, makeRoomCode, sanitizeName } from "@/lib/multiplayer";
import { applyTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useMono } from "@/lib/theme";

const HOTSEAT_KEY = "atlas-hotseat-v1";

export function DuelLobby() {
  const mono = useMono();
  const navigate = useNavigate();
  // Read stored settings after mount so the first render matches the server's.
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const [name, setName] = useState(DEFAULT_SETTINGS.displayName);
  const [avatarId, setAvatarId] = useState<AvatarId>(sanitizeAvatar(DEFAULT_SETTINGS.avatarId));
  useEffect(() => {
    const stored = loadSettings();
    setSettings(stored);
    setName(stored.displayName);
    setAvatarId(sanitizeAvatar(stored.avatarId));
    setLoaded(true);
  }, []);
  // A lobby opened from a link still honours Reduce motion.
  useEffect(() => {
    if (loaded) document.documentElement.classList.toggle("reduce-motion", settings.reducedMotion);
  }, [loaded, settings.reducedMotion]);
  const [guestName, setGuestName] = useState("Rival");
  const [guestAvatar, setGuestAvatar] = useState<AvatarId>("square-blue");
  const [code, setCode] = useState("");
  // A pasted /party/ link is followed to the party, not opened as a duel.
  const [codeKind, setCodeKind] = useState<RoomKind>(null);
  const joinRef = useJoinFocus();
  const [passPlay, setPassPlay] = useState(false);
  const [editMe, setEditMe] = useState(false);
  const [editGuest, setEditGuest] = useState(false);
  // How the duel is won; saved at once, so every rival below plays it.
  const [duelRule, setDuelRule] = useState<DuelRule>(DEFAULT_SETTINGS.duelRule);
  useEffect(() => setDuelRule(loadSettings().duelRule), []);
  const pickRule = (rule: DuelRule) => {
    setDuelRule(rule);
    saveSettings({ ...loadSettings(), duelRule: rule });
  };

  const persistMe = () => {
    saveSettings({
      ...loadSettings(),
      displayName: sanitizeName(name),
      avatarId,
      namePrompted: true,
    });
  };

  const goOnline = (next: string) => {
    persistMe();
    navigate(`/duel/${encodeURIComponent(next)}`);
  };
  const createRoom = () => {
    try {
      sessionStorage.removeItem(JOINED_BY_CODE_KEY);
    } catch {
      /* Nothing to forget. */
    }
    goOnline(makeRoomCode());
  };
  const joinRoom = () => {
    if (code.length !== 6) return;
    try {
      // The room can then say so if nobody turns out to be there.
      sessionStorage.setItem(JOINED_BY_CODE_KEY, code);
    } catch {
      /* The empty-room notice is a nicety. */
    }
    if (codeKind === "party") {
      persistMe();
      navigate(`/party/${encodeURIComponent(code)}`);
    } else goOnline(code);
  };
  const ready = code.length === 6;
  const length = MATCH_LENGTH[settings.matchLength];

  return (
    <main className="duel-lobby relative min-h-dvh overflow-hidden">
      <div className="duel-orbit" aria-hidden />
      <div className="duel-orbit is-b" aria-hidden />
      <div className="lobby-frame relative z-10 mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-8 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
        <MenuTopBar label="Home" onBack={() => navigate("/")} className="atlas-rise" />
        <div className="lobby-grid">
          <div className="lobby-col">
            {mono ? (
              <p className="atlas-rise eyebrow mt-4">
                <span className="index-no" aria-hidden>
                  01
                </span>{" "}
                Two player
              </p>
            ) : (
              <p className="atlas-rise mt-4 text-xs uppercase tracking-[0.28em] text-muted">
                Two player
              </p>
            )}
            <h1
              className={cn(
                "lobby-title atlas-rise font-display tracking-tight",
                mono ? "mt-4 text-6xl leading-none" : "mt-1 text-5xl",
              )}
            >
              Duel
            </h1>
            <p className="atlas-rise atlas-rise-1 mt-2 text-muted">Good friends. Better rivals.</p>

            {/* You: name and bot in one row; the builder waits behind "Edit". */}
            <section className="duel-card atlas-rise atlas-rise-1 mt-6" aria-label="You">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  className="duel-avatar-button"
                  aria-label="Edit your bot"
                  aria-expanded={editMe}
                  onClick={() => setEditMe((v) => !v)}
                >
                  <PlayerAvatar id={avatarId} size={52} title={sanitizeName(name)} track sleepy />
                </button>
                <Input
                  value={name}
                  maxLength={24}
                  autoComplete="nickname"
                  aria-label="Your name"
                  onChange={(e) => setName(e.target.value)}
                />
                <button
                  type="button"
                  className={cn("duel-edit", editMe && "is-on")}
                  aria-expanded={editMe}
                  onClick={() => setEditMe((v) => !v)}
                >
                  {editMe ? <Check className="size-4" /> : <Pencil className="size-4" />}
                  <span>{editMe ? "Done" : "Edit"}</span>
                </button>
              </div>
              <Collapse open={editMe}>
                <AvatarBuilder className="pt-4" value={avatarId} onChange={setAvatarId} />
              </Collapse>
            </section>

            {/* The game every rival below plays: a tap opens Settings. */}
            <button
              type="button"
              className="party-setup atlas-rise atlas-rise-2 mt-3"
              onClick={() => setShowSettings(true)}
            >
              <SlidersHorizontal size={14} aria-hidden />
              <span className="sr-only">Change the game setup: </span>
              <span>
                {atlasLabel(settings.atlas)} · {DIFFICULTY_SECONDS[settings.difficulty]}s ·{" "}
                {duelRuleLine(duelRule, length.totalRounds, length.totalQuestions)}
              </span>
            </button>
          </div>

          <div className="lobby-col">
            {mono ? (
              <p className="atlas-rise atlas-rise-2 eyebrow mt-8">
                <span className="index-no" aria-hidden>
                  02
                </span>{" "}
                Choose your rival
              </p>
            ) : (
              <p className="atlas-rise atlas-rise-2 mt-6 text-xs uppercase tracking-[0.2em] text-subtle">
                Choose your rival
              </p>
            )}

            {/* How the duel is won: a race to the highest total, or GeoGuessr-style health. */}
            <div
              className="duel-rules atlas-rise atlas-rise-2 mt-2"
              role="group"
              aria-label="How the duel is won"
            >
              <button
                type="button"
                aria-pressed={duelRule === "points"}
                onClick={() => pickRule("points")}
              >
                <Trophy className="size-4" aria-hidden />
                <span>
                  <strong>Points race</strong>
                  <small>Highest total wins</small>
                </span>
              </button>
              <button
                type="button"
                aria-pressed={duelRule === "health"}
                onClick={() => pickRule("health")}
              >
                <Heart className="size-4" aria-hidden />
                <span>
                  <strong>Health</strong>
                  <small>{START_HEALTH.toLocaleString()} each · lose the gap</small>
                </span>
              </button>
            </div>

            <button
              type="button"
              className="duel-mode is-primary atlas-rise atlas-rise-2 mt-2"
              onClick={() => {
                persistMe();
                navigate("/duel/bot");
              }}
            >
              <span className="duel-mode-art">
                <PlayerAvatar id="grok" size={40} live />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">Duel Grok</span>
                <span className="block text-xs text-muted">A bot rival, ready now</span>
              </span>
              <ArrowRight className="duel-mode-go size-5" aria-hidden />
            </button>

            <section
              className={cn("duel-mode atlas-rise atlas-rise-3 mt-2", passPlay && "is-open")}
            >
              <button
                type="button"
                className="duel-mode-head"
                aria-expanded={passPlay}
                onClick={() => setPassPlay((v) => !v)}
              >
                <span className="duel-mode-art is-pair">
                  <PlayerAvatar id={avatarId} size={30} />
                  <PlayerAvatar id={guestAvatar} size={30} />
                </span>
                <span className="min-w-0 flex-1 text-left">
                  <span className="block font-medium">Pass and play</span>
                  <span className="block text-xs text-muted">One screen, taking turns</span>
                </span>
                <ChevronDown className="duel-mode-go size-5" aria-hidden />
              </button>
              <Collapse open={passPlay}>
                <div className="pt-3">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      className="duel-avatar-button"
                      aria-label="Edit player two's bot"
                      aria-expanded={editGuest}
                      onClick={() => setEditGuest((v) => !v)}
                    >
                      <PlayerAvatar id={guestAvatar} size={44} live />
                    </button>
                    <Input
                      value={guestName}
                      maxLength={24}
                      aria-label="Player two name"
                      onChange={(e) => setGuestName(e.target.value)}
                    />
                    <button
                      type="button"
                      className={cn("duel-edit", editGuest && "is-on")}
                      aria-expanded={editGuest}
                      onClick={() => setEditGuest((v) => !v)}
                    >
                      {editGuest ? <Check className="size-4" /> : <Pencil className="size-4" />}
                      <span>{editGuest ? "Done" : "Edit"}</span>
                    </button>
                  </div>
                  <Collapse open={editGuest}>
                    <AvatarBuilder className="pt-4" value={guestAvatar} onChange={setGuestAvatar} />
                  </Collapse>
                  <Button
                    className="mt-3 w-full"
                    onClick={() => {
                      persistMe();
                      try {
                        sessionStorage.setItem(
                          HOTSEAT_KEY,
                          JSON.stringify({
                            name: sanitizeName(guestName),
                            avatarId: guestAvatar || DEFAULT_AVATAR,
                          }),
                        );
                      } catch {
                        /* Guest defaults remain available. */
                      }
                      navigate("/duel/hotseat");
                    }}
                  >
                    Start pass and play
                  </Button>
                </div>
              </Collapse>
            </section>

            <section className="duel-mode atlas-rise atlas-rise-4 mt-2" aria-label="Play online">
              <div className="duel-mode-head is-static">
                <span className="duel-mode-art">
                  <Link2 className={cn("size-5", !mono && "text-accent")} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">Play online</span>
                  <span className="block text-xs text-muted">Invite a friend with a room code</span>
                </span>
              </div>
              <Button
                variant="secondary"
                className="lobby-create mt-3 h-11 w-full"
                onClick={createRoom}
              >
                <span className="flex-1 text-left">Create a room</span>
                <ArrowRight className="size-4" aria-hidden />
              </Button>
              <p className="lobby-divider">or join with a code</p>
              <div className="code-join">
                <CodeField
                  value={code}
                  label="Room code"
                  inputRef={joinRef}
                  reducedMotion={settings.reducedMotion}
                  onChange={(next, kind) => {
                    setCode(next);
                    setCodeKind(kind);
                  }}
                  onSubmit={joinRoom}
                />
                <Button
                  className="code-join-go"
                  variant={ready ? "primary" : "secondary"}
                  disabled={!ready}
                  onClick={joinRoom}
                >
                  Join
                  <ArrowRight
                    key={ready ? "ready" : "not"}
                    className={cn("size-4", ready && "join-pop")}
                    aria-hidden
                  />
                </Button>
              </div>
            </section>
          </div>
        </div>
      </div>
      {showSettings && loaded && (
        <SettingsPanel
          // The lobby's own name, bot and rule and the panel edit the same
          // things: each shows the other's latest.
          settings={{ ...settings, displayName: name, avatarId, duelRule }}
          onChange={(next) => {
            setSettings(next);
            setName(next.displayName);
            setAvatarId(sanitizeAvatar(next.avatarId));
            setDuelRule(next.duelRule);
            saveSettings(next);
            void applyTheme(next.theme);
          }}
          onClose={() => setShowSettings(false)}
        />
      )}
    </main>
  );
}

/** Height-animated disclosure: grid rows 0fr → 1fr, content stays mounted. */
function Collapse({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("duel-collapse", open && "is-open")} inert={!open}>
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}
