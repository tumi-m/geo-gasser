import { useEffect, useRef, useState } from "react";
import { LogOut, Play, Settings as SettingsIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { clockSeconds, clockShare, leavePrompt, type PauseFacts } from "@/lib/game/leave";
import { ModalShell } from "./modal-shell";
import { LeaveConfirm } from "./leave-confirm";
import { PlayerAvatar } from "./player-avatar";
import { useMono } from "@/lib/theme";

/**
 * Solo pause: the clock stands still and the scene is covered, so a pause is
 * a break, not extra time to study the photo. Esc or Resume picks up where
 * the round stopped. The top of the panel is the game, frozen: the clock
 * ring where it stopped and your bot asleep. Leaving asks first.
 */
export function PauseMenu({
  remaining,
  duration,
  avatarId,
  facts,
  away,
  onResume,
  onSettings,
  onQuit,
}: {
  /** Seconds left on the clock when it stopped. */
  remaining: number;
  /** The round's full length in seconds, for the ring. */
  duration: number;
  /** The player's own bot. */
  avatarId?: string;
  /** Where you are, your score and the clock, as chips. */
  facts: PauseFacts;
  /** Paused because the tab or app was left, not by the player. */
  away?: boolean;
  onResume: () => void;
  onSettings: () => void;
  onQuit: () => void;
}) {
  const mono = useMono();
  const [confirming, setConfirming] = useState(false);
  const leaveRef = useRef<HTMLButtonElement>(null);
  const cameBack = useRef(false);
  // Back from the question: focus returns to the button that asked it.
  useEffect(() => {
    if (confirming || !cameBack.current) return;
    cameBack.current = false;
    leaveRef.current?.focus();
  }, [confirming]);
  const stay = () => {
    cameBack.current = true;
    setConfirming(false);
  };
  const seconds = clockSeconds(remaining);
  return (
    // Esc while asking goes back to the pause buttons; a second Esc resumes.
    <ModalShell
      titleId="pause-title"
      onClose={confirming ? stay : onResume}
      className="pause-panel"
    >
      <div className="pause-hero" aria-hidden="true">
        <FrozenClock seconds={seconds} share={clockShare(remaining, duration)} />
        {/* Welcome back is awake and pleased; a pause by choice dozes. */}
        <PlayerAvatar
          id={avatarId}
          size={64}
          gaze={false}
          mood={away ? "happy" : "neutral"}
          className={away ? undefined : "is-sleepy"}
        />
      </div>
      <p className={mono ? "eyebrow" : "text-xs uppercase tracking-[0.28em] text-accent"}>Paused</p>
      <h2 id="pause-title" className="mt-2 font-display text-3xl leading-tight">
        {away ? "Welcome back" : "Take a breather"}
      </h2>
      <ul className="pause-facts" aria-label="Where you are">
        <li>{facts.place}</li>
        <li>{facts.score}</li>
        <li>{facts.clock}</li>
      </ul>
      <p className="pause-note">The place stays hidden until you carry on.</p>
      {confirming ? (
        <div className="mt-5">
          <LeaveConfirm prompt={leavePrompt()} onStay={stay} onLeave={onQuit} />
        </div>
      ) : (
        <div className="mt-5 grid gap-2">
          <Button size="lg" data-autofocus onClick={onResume}>
            <Play className="size-4" aria-hidden />
            Resume
          </Button>
          <Button variant="secondary" onClick={onSettings}>
            <SettingsIcon className="size-4" aria-hidden />
            Settings
          </Button>
          <Button ref={leaveRef} variant="ghost" onClick={() => setConfirming(true)}>
            <LogOut className="size-4" aria-hidden />
            Leave match
          </Button>
        </div>
      )}
      <p className="pause-esc mt-4 text-center text-xs text-subtle">
        {confirming ? "Esc to go back" : "Esc to resume"}
      </p>
    </ModalShell>
  );
}

/** The round clock where it stopped: a ring of the time left, standing still. */
function FrozenClock({ seconds, share }: { seconds: number; share: number }) {
  return (
    <span className="pause-clock">
      <svg width="88" height="88" viewBox="0 0 88 88">
        <circle className="pause-clock-track" cx="44" cy="44" r="38" />
        <circle
          className="pause-clock-arc"
          cx="44"
          cy="44"
          r="38"
          pathLength={100}
          strokeDasharray={`${share * 100} 100`}
          transform="rotate(-90 44 44)"
        />
      </svg>
      <span className="pause-clock-num">
        {seconds}
        <small>sec</small>
      </span>
    </span>
  );
}
