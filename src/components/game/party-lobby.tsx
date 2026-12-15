import { useEffect, useState } from "react";
import { ArrowRight, Check, PartyPopper, Pencil, SlidersHorizontal, Users } from "lucide-react";
import { useNavigate } from "@/lib/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MusicHudButton } from "@/components/game/music-player";
import { AvatarBuilder, PlayerAvatar } from "@/components/game/player-avatar";
import { SettingsPanel } from "@/components/game/settings-panel";
import {
  atlasLabel,
  DEFAULT_SETTINGS,
  DIFFICULTY_SECONDS,
  loadSettings,
  MATCH_LENGTH,
  PARTY_MAX_PLAYERS,
  partyLength,
  saveSettings,
  sanitizeAvatar,
  type AvatarId,
  type GameSettings,
} from "@/lib/game";
import { makeRoomCode, sanitizeName } from "@/lib/multiplayer";
import { applyTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useMono } from "@/lib/theme";

/**
 * Party: start a room for up to twenty players, or join one with its code.
 * With `invite` (someone opened a party link before ever picking a name) it
 * is the doorstep of that one room: name, bot, Join.
 */
export function PartyLobby({ invite, onJoin }: { invite?: string; onJoin?: () => void } = {}) {
  const mono = useMono();
  const navigate = useNavigate();
  // Stored settings are read after mount, like the other menus.
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState(DEFAULT_SETTINGS.displayName);
  const [avatarId, setAvatarId] = useState<AvatarId>(sanitizeAvatar(DEFAULT_SETTINGS.avatarId));
  useEffect(() => {
    const stored = loadSettings();
    setSettings(stored);
    setName(stored.displayName);
    setAvatarId(sanitizeAvatar(stored.avatarId));
    setLoaded(true);
  }, []);
  const [code, setCode] = useState("");
  const [editMe, setEditMe] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const ready = code.trim().length === 6;

  const go = (room: string) => {
    saveSettings({ ...loadSettings(), displayName: sanitizeName(name), avatarId, namePrompted: true });
    // Already at the room's address: the route swaps this doorstep for the room.
    if (invite && onJoin) onJoin();
    else navigate(`/party/${encodeURIComponent(room)}`);
  };
  // A party is always five places or ten, whatever length the settings hold.
  const places = MATCH_LENGTH[partyLength(settings.matchLength)].totalQuestions;

  return (
    <main className="duel-lobby party-lobby relative min-h-dvh overflow-hidden">
      <div className="duel-orbit" aria-hidden />
      <div className="duel-orbit is-b" aria-hidden />
      <div className="relative z-10 mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-8 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
        <div className="atlas-rise flex items-center justify-between gap-3">
          <p className={mono ? "eyebrow" : "flex items-center gap-2 text-xs uppercase tracking-[0.28em] text-muted"}>
            {!mono && <PartyPopper size={14} className="text-accent" aria-hidden />}
            {invite ? `Party ${invite}` : `Up to ${PARTY_MAX_PLAYERS} players`}
          </p>
          <div className="-my-2">
            <MusicHudButton />
          </div>
        </div>
        <h1 className={cn("atlas-rise font-display tracking-tight", mono ? "mt-4 text-6xl leading-none" : "mt-1 text-5xl")}>
          {invite ? "You’re invited" : "Party"}
        </h1>
        <p className="atlas-rise atlas-rise-1 mt-2 text-muted">
          {invite
            ? "Pick the name and bot the table will see, then take your seat."
            : "One room, the same places for everyone. Closest pins climb the table."}
        </p>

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
              onKeyDown={(e) => {
                if (e.key === "Enter" && invite) go(invite);
              }}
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
          <div className={cn("duel-collapse", editMe && "is-open")} inert={!editMe}>
            <div className="min-h-0 overflow-hidden">
              <AvatarBuilder className="pt-4" value={avatarId} onChange={setAvatarId} />
            </div>
          </div>
        </section>

        {invite ? (
          <button
            type="button"
            className="duel-mode is-primary atlas-rise atlas-rise-2 mt-6"
            onClick={() => go(invite)}
          >
            <span className="duel-mode-art">
              <Users className={cn("size-5", !mono && "text-accent")} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">Join the party</span>
              <span className="block text-xs text-muted">Room {invite} · the host starts when everyone is in</span>
            </span>
            <ArrowRight className="duel-mode-go size-5" aria-hidden />
          </button>
        ) : (
          <>
            <button
              type="button"
              className="duel-mode is-primary atlas-rise atlas-rise-2 mt-6"
              onClick={() => go(makeRoomCode())}
            >
              <span className="duel-mode-art">
                <Users className={cn("size-5", !mono && "text-accent")} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">Start a party</span>
                <span className="block text-xs text-muted">You host: share the code, then start</span>
              </span>
              <ArrowRight className="duel-mode-go size-5" aria-hidden />
            </button>

            <section className="duel-mode atlas-rise atlas-rise-3 mt-2" aria-label="Join a party">
              <div className="duel-mode-head is-static">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">Join a party</span>
                  <span className="block text-xs text-muted">Enter the six-character code</span>
                </span>
              </div>
              <div className="mt-3 flex gap-2">
                <Input
                  className="h-10 min-w-0 flex-1 text-center font-mono tracking-[0.3em] uppercase"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && ready) go(code.trim().toUpperCase());
                  }}
                  maxLength={6}
                  placeholder="CODE"
                  aria-label="Party code"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                />
                <Button
                  size="sm"
                  className="shrink-0"
                  variant={ready ? "primary" : "secondary"}
                  disabled={!ready}
                  onClick={() => go(code.trim().toUpperCase())}
                >
                  Join
                </Button>
              </div>
            </section>

            <button
              type="button"
              className="party-setup atlas-rise atlas-rise-4 mt-5"
              onClick={() => setShowSettings(true)}
            >
              <SlidersHorizontal size={14} aria-hidden />
              {/* The name a screen reader hears holds the setup it shows. */}
              <span className="sr-only">Change the game setup: </span>
              <span>
                {atlasLabel(settings.atlas)} · {places} places · {DIFFICULTY_SECONDS[settings.difficulty]}s each
              </span>
            </button>
            <p className="atlas-rise atlas-rise-4 mt-1 text-center text-[11px] text-subtle">
              The host's setup is the one the party plays.
            </p>
          </>
        )}
        <Button variant="ghost" className="mt-2 w-full" onClick={() => navigate("/")}>
          Home
        </Button>
      </div>
      {showSettings && loaded && (
        <SettingsPanel
          // The lobby's own name and bot fields and the panel's You tab edit
          // the same two things: each shows the other's latest, or Start
          // would save whichever was typed first.
          settings={{ ...settings, displayName: name, avatarId }}
          onChange={(next) => {
            setSettings(next);
            setName(next.displayName);
            setAvatarId(sanitizeAvatar(next.avatarId));
            saveSettings(next);
            void applyTheme(next.theme);
          }}
          onClose={() => setShowSettings(false)}
        />
      )}
    </main>
  );
}
