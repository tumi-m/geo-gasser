import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { MenuTopBar } from "./menu-top-bar";
import { EmptySeat, RoomInvite, RoomNotice, RoomSeat, WaitDots } from "./room-invite";
import { forgetJoinedByCode, useLoneByCode } from "./join-by-code";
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
import { cn } from "@/lib/utils";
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
  onRetry,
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
  /** Leave for the party lobby, to type the code again. */
  onRetry: () => void;
}) {
  const mono = useMono();
  const shareUrl =
    typeof window === "undefined" ? "" : `${window.location.origin}/party/${roomCode}`;
  const players = state.players;
  const host = players.find((p) => p.id === state.hostId);
  const enough = players.filter((p) => p.connected).length >= PARTY_MIN_PLAYERS;
  const again = state.phase === "rematch_pending";
  const places = state.totalQuestions;
  const lone = useLoneByCode(roomCode, isHost && players.length === 1, players.length > 1);
  const leave = () => {
    forgetJoinedByCode();
    onHome();
  };

  // A soft pop each time someone arrives (not for the first render's roster).
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (seen.current !== null && players.length > seen.current) audio.play("whoosh");
    seen.current = players.length;
  }, [players.length]);

  return (
    // `overflow-clip`, not hidden: hidden makes the page its own scroller and
    // the sticky Start bar at the foot would scroll away with the roster.
    <main className="party-room room-page relative min-h-dvh overflow-clip bg-bg px-5 py-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]">
      <DotGlobe
        className="lobby-globe"
        reducedMotion={reducedMotion}
        {...globeForAtlas(state.atlas)}
      />
      <div className="room-column relative mx-auto max-w-xl">
        <MenuTopBar label="Leave" onBack={leave} />
        <p
          className={cn(
            "room-eyebrow",
            mono ? "eyebrow" : "text-xs uppercase tracking-[0.28em] text-muted",
          )}
        >
          Party room
        </p>
        {/* One column; on a phone held sideways, the invite beside the seats. */}
        <div className="room-body">
          <div className="room-invite-col">
            <RoomInvite
              code={roomCode}
              url={shareUrl}
              helper={
                again
                  ? "Same room, new places. The host starts when everyone is ready."
                  : `Share the code or the link. Up to ${PARTY_MAX_PLAYERS} players; the host starts the party.`
              }
              share={{ title: "Atlas Duel party", text: `Join my Atlas Duel party: ${roomCode}` }}
            />
            {lone && (
              <RoomNotice
                code={roomCode}
                onRetry={() => {
                  forgetJoinedByCode();
                  onRetry();
                }}
              />
            )}
          </div>
          <div className="room-seats-col">
            <div className="room-players-head flex items-baseline justify-between gap-3">
              <h2
                className={mono ? "eyebrow" : "text-[11px] uppercase tracking-[0.2em] text-subtle"}
              >
                Players
              </h2>
              <p className="text-sm tabular text-muted" role="status">
                <span className="text-fg">{players.length}</span> / {PARTY_MAX_PLAYERS}
              </p>
            </div>
            <ul className="party-roster mt-3">
              {players.map((p, i) => (
                <RoomSeat
                  key={p.id}
                  player={p}
                  index={i}
                  you={p.id === selfId}
                  host={p.id === state.hostId}
                />
              ))}
              {players.length < PARTY_MAX_PLAYERS && (
                <EmptySeat text={status ?? "Waiting for more players"} />
              )}
            </ul>
            <p className="room-setup">
              {atlasLabel(state.atlas)} · {places} {places === 1 ? "place" : "places"} ·{" "}
              {DIFFICULTY_SECONDS[state.timeDifficulty]}s each · highest total wins
            </p>

            <div className="party-room-foot">
              {isHost ? (
                <Button
                  className={cn("w-full", enough ? "start-ready" : "is-waiting")}
                  size="lg"
                  disabled={!enough}
                  onClick={onStart}
                >
                  {enough ? (
                    `Start the party · ${players.length} ${players.length === 1 ? "player" : "players"}`
                  ) : (
                    <>
                      Start when someone joins
                      <WaitDots />
                    </>
                  )}
                </Button>
              ) : (
                <>
                  <p
                    role="status"
                    className={cn("text-center text-sm", notice ? "text-fg" : "text-muted")}
                  >
                    {notice?.text ??
                      (host
                        ? `Waiting for ${host.name} to start the party.`
                        : "Waiting for the host.")}
                  </p>
                  {notice?.final && (
                    <Button className="mt-3 w-full" size="lg" onClick={leave}>
                      Leave party
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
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
    <main className="relative min-h-dvh bg-bg px-5 py-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]">
      <MenuTopBar label="Home" onBack={onHome} className="mx-auto max-w-xl" />
      <div className="atlas-rise mx-auto mt-[12vh] max-w-sm text-center">
        <p className={mono ? "eyebrow" : "text-xs uppercase tracking-[0.28em] text-muted"}>
          Room {roomCode}
        </p>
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
        </div>
      </div>
    </main>
  );
}
