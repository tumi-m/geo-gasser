import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { PlayerAvatar } from "./player-avatar";
import { cn } from "@/lib/utils";
import { useMono } from "@/lib/theme";

/**
 * Pass and play: the screen between two turns. It is a dialog that takes
 * focus, so a keyboard or a screen reader lands on it when the turn passes;
 * the match behind it is made inert by the match screen. Enter is the match
 * screen's (it hands the phone on), Tab reaches the button.
 */
export function HandOffOverlay({
  name,
  avatarId,
  note,
  onDone,
}: {
  name: string;
  avatarId?: string;
  /** What the next player needs to know (handOffNote). */
  note: string;
  /** `byKeyboard`: taken with a key or a screen reader, not a tap. */
  onDone: (byKeyboard: boolean) => void;
}) {
  const mono = useMono();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  // Focus stayed on the guessing map behind the cover, nine hidden stops
  // away from the only button that does anything. It goes to the dialog,
  // not the button: the Enter that locked the last turn is still going, and
  // it would press a button that takes focus under it.
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      ref={box}
      role="dialog"
      aria-modal="true"
      aria-labelledby={`${id}-kicker ${id}-name`}
      aria-describedby={`${id}-note`}
      tabIndex={-1}
      className={cn(
        "absolute inset-0 z-40 flex flex-col items-center justify-center px-6 text-center outline-none",
        mono ? "bg-bg" : "bg-bg/92",
      )}
    >
      <PlayerAvatar id={avatarId} size={72} live track />
      <p id={`${id}-kicker`} className="mt-5 text-xs uppercase tracking-[0.28em] text-muted">
        Pass the phone
      </p>
      <h2 id={`${id}-name`} className="font-display mt-2 max-w-full text-4xl [overflow-wrap:anywhere]">
        {name}
      </h2>
      <p id={`${id}-note`} className="mt-3 max-w-sm text-muted">
        {note}
      </p>
      {/* A click from a key or a screen reader has no pointer detail. */}
      <Button
        className="mt-8 h-auto min-h-14 max-w-full whitespace-normal py-3"
        size="lg"
        onClick={(e) => onDone(e.detail === 0)}
      >
        I’m {name}
      </Button>
    </div>
  );
}
