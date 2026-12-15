import { useEffect, useRef, useState } from "react";
import { Check, Copy, Crown, PartyPopper, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MusicHudButton } from "./music-player";
import { PlayerAvatar } from "./player-avatar";
import { DotGlobe } from "@/components/motion/dot-globe";
import { globeForAtlas } from "@/components/motion/globe-presets";
import {
  atlasLabel,
  audio,
  DIFFICULTY_SECONDS,
  PARTY_MAX_PLAYERS,
  PARTY_MIN_PLAYERS,
  type MatchState,
} from "@/lib/game";
import { cn, copyText } from "@/lib/utils";
import { useMono } from "@/lib/theme";

/**
 * A party's waiting room: the code to share, everyone who has arrived, and
 * the host's Start. Guests wait for the host; nobody is kept guessing about
 * who is in.
 */
export function PartyRoom({
  state,
  selfId,
  roomCode,
  isHost,
  status,
  notice,
  reducedMotion,
  onStart,
  onHome,
}: {
  state: MatchState;
  selfId: string;
  roomCode: string;
  isHost: boolean;
  /** Connection trouble, or what the room is waiting for. */
  status: string | null;
  /** For a guest: the host ended the party (`final`), or has gone quiet. */
  notice?: { text: string; final: boolean } | null;
  reducedMotion?: boolean;
  onStart: () => void;
  onHome: () => void;
}) {
  const mono = useMono();
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(typeof navigator.share === "function"), []);
  const shareUrl = typeof window === "undefined" ? "" : `${window.location.origin}/party/${roomCode}`;
  const players = state.players;
  const host = players.find((p) => p.id === state.hostId);
  const enough = players.filter((p) => p.connected).length >= PARTY_MIN_PLAYERS;
  const again = state.phase === "rematch_pending";
  const places = state.totalQuestions;

  // A soft pop each time someone arrives (not for the first render's roster).
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (seen.current !== null && players.length > seen.current) audio.play("whoosh");
    seen.current = players.length;
  }, [players.length]);

  return (
    // `overflow-clip`, not hidden: hidden makes the page its own scroller and
    // the sticky Start bar at the foot would scroll away with the roster.
    <main className="party-room relative min-h-dvh overflow-clip bg-bg px-5 py-10 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]">
      <DotGlobe className="lobby-globe" reducedMotion={reducedMotion} {...globeForAtlas(state.atlas)} />
      <div className="relative mx-auto max-w-xl">
        <div className="flex items-center justify-between gap-3">
          <p className={mono ? "eyebrow" : "flex items-center gap-2 text-xs uppercase tracking-[0.28em] text-muted"}>
            {!mono && <PartyPopper size={14} className="text-accent" aria-hidden />}
            Party room
          </p>
          <div className="-my-2">
            <MusicHudButton />
          </div>
        </div>
        <h1
          className={
            mono
              ? "room-code mt-4 font-mono text-5xl font-semibold tracking-[0.04em]"
              : "room-code font-display mt-2 text-5xl tracking-tight"
          }
        >
          {[...roomCode].map((ch, i) => (
            <span key={i} style={{ "--i": i } as React.CSSProperties}>
              {ch}
            </span>
          ))}
        </h1>
        <p className="mt-3 text-muted">
          {again
            ? "Same room, new places. The host starts when everyone is ready."
            : `Share the code or the link. Up to ${PARTY_MAX_PLAYERS} players; the host starts the party.`}
        </p>
        <div className="mt-5 flex gap-2">
          {canShare && (
            <Button
              className="flex-1"
              onClick={async () => {
                try {
                  await navigator.share({
                    title: "Atlas Duel party",
                    text: `Join my Atlas Duel party: ${roomCode}`,
                    url: shareUrl,
                  });
                } catch {
                  // Dismissed, or the share target failed: the copy button remains.
                }
              }}
            >
              <Share2 size={16} /> Share invite
            </Button>
          )}
          <Button
            variant="secondary"
            className={cn("flex-1", copied && "is-copied")}
            onClick={async () => {
              const ok = await copyText(shareUrl || roomCode);
              setCopied(ok);
              if (ok) window.setTimeout(() => setCopied(false), 1600);
            }}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? "Copied" : "Copy invite link"}
          </Button>
        </div>
        <p className="sr-only" role="status" aria-live="polite">
          {copied ? "Invite link copied" : ""}
        </p>

        <div className="mt-8 flex items-baseline justify-between gap-3">
          <h2 className={mono ? "eyebrow" : "text-[11px] uppercase tracking-[0.2em] text-subtle"}>Players</h2>
          <p className="text-sm tabular text-muted" role="status">
            <span className="text-fg">{players.length}</span> / {PARTY_MAX_PLAYERS}
          </p>
        </div>
        <ul className="party-roster mt-3">
          {players.map((p, i) => (
            <li
              key={p.id}
              className={cn("party-seat", p.id === selfId && "is-you", !p.connected && "is-away")}
              style={{ "--i": Math.min(i, 12) } as React.CSSProperties}
            >
              <PlayerAvatar id={p.avatarId} size={36} sleepy />
              <span className="min-w-0 flex-1 truncate">
                {p.name}
                {p.id === selfId && <span className="party-seat-tag"> · you</span>}
              </span>
              {p.id === state.hostId && (
                <span className="party-seat-host">
                  <Crown size={13} aria-hidden /> Host
                </span>
              )}
            </li>
          ))}
          {players.length < PARTY_MAX_PLAYERS && (
            <li className="party-seat is-empty">
              <PlayerAvatar id="circle-grey" size={30} mood="waiting" gaze={false} className="lobby-ghost" />
              <span className="min-w-0 flex-1 truncate">{status ?? "Waiting for more players"}</span>
            </li>
          )}
        </ul>

        <div className="party-room-foot">
          {isHost ? (
            <Button className={cn("w-full", enough && "start-ready")} size="lg" disabled={!enough} onClick={onStart}>
              {enough
                ? `Start the party · ${players.length} ${players.length === 1 ? "player" : "players"}`
                : "Start when someone joins"}
            </Button>
          ) : (
            <>
              <p role="status" className={cn("text-center text-sm", notice ? "text-fg" : "text-muted")}>
                {notice?.text ?? (host ? `Waiting for ${host.name} to start the party.` : "Waiting for the host.")}
              </p>
              {notice?.final && (
                <Button className="mt-3 w-full" size="lg" onClick={onHome}>
                  Leave party
                </Button>
              )}
            </>
          )}
        </div>
        <p className="mt-4 text-center text-[11px] uppercase tracking-wider text-subtle">
          {atlasLabel(state.atlas)} · {places} {places === 1 ? "place" : "places"} ·{" "}
          {DIFFICULTY_SECONDS[state.timeDifficulty]}s each · highest total wins
        </p>
        {!notice?.final && (
          <Button variant="ghost" className="mt-3 w-full" onClick={onHome}>
            Leave
          </Button>
        )}
      </div>
    </main>
  );
}

/** Shown to someone the room could not seat: it is full, or already playing. */
export function RoomRefused({
  reason,
  party,
  roomCode,
  onHome,
  onOwn,
  notice,
}: {
  reason: "full" | "started";
  party: boolean;
  roomCode: string;
  onHome: () => void;
  /** Start a room of their own instead. */
  onOwn: () => void;
  /** The host has gone quiet, or ended the party: there is no "next one" to wait for. */
  notice?: { text: string; final: boolean } | null;
}) {
  const mono = useMono();
  const what = party ? "party" : "duel";
  return (
    <main className="relative grid min-h-dvh place-items-center bg-bg px-5 py-10">
      <div className="atlas-rise max-w-sm text-center">
        <p className={mono ? "eyebrow" : "text-xs uppercase tracking-[0.28em] text-muted"}>Room {roomCode}</p>
        <h1 className="mt-3 font-display text-4xl leading-tight tracking-tight">
          {reason === "full" ? `This ${what} is full` : `This ${what} has already started`}
        </h1>
        <p className="mt-3 text-muted">
          {reason === "full"
            ? party
              ? `A party seats ${PARTY_MAX_PLAYERS} players and every seat is taken.`
              : "A duel is for two players, and both seats are taken."
            : party
              ? `Players cannot join a party once its first place is on screen.${notice?.final ? "" : " Ask the host for the next one."}`
              : "Two players are already in this match."}
        </p>
        {notice && (
          <p role="status" className="mt-3 text-sm text-fg">
            {notice.text}
          </p>
        )}
        <div className="mt-6 grid gap-2">
          <Button onClick={onOwn}>{party ? "Start your own party" : "Start your own duel"}</Button>
          <Button variant="ghost" onClick={onHome}>
            Home
          </Button>
        </div>
      </div>
    </main>
  );
}
