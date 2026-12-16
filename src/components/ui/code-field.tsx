import { useEffect, useRef, useState } from "react";
import { roomCodeFrom, roomKindFrom } from "@/lib/multiplayer";
import { cn } from "@/lib/utils";

export type RoomKind = "duel" | "party" | null;

/**
 * A six-character room code drawn as six cells, like the room's own tiles.
 * Underneath is one ordinary text field (one name for screen readers, the
 * usual paste, selection and on-screen keyboard), its own text and caret
 * hidden. Whatever lands in it, a whole invite link or a code with stray
 * spaces, is cleaned before it is cut to six.
 */
export function CodeField({
  value,
  onChange,
  onSubmit,
  label,
  reducedMotion,
  inputRef,
}: {
  value: string;
  /** The cleaned code, and the kind of room when a link was pasted. */
  onChange: (code: string, kind: RoomKind) => void;
  /** Enter with a whole code. */
  onSubmit: () => void;
  label: string;
  reducedMotion?: boolean;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const [focused, setFocused] = useState(false);
  // Enter with a short code: the cells shake (or flash, with Reduce motion)
  // and a status says why. The count makes a repeat announce again.
  const [short, setShort] = useState(0);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const full = value.length === 6;
  const nudge = () => {
    window.clearTimeout(timer.current);
    setShort((n) => Math.abs(n) + 1);
    timer.current = window.setTimeout(() => setShort((n) => -Math.abs(n)), 600);
  };

  return (
    <div
      className={cn(
        "code-field",
        full && "is-full",
        short > 0 && "is-short",
        reducedMotion && "is-still",
      )}
    >
      {/* Keyed by the count, so a second Enter shakes again. */}
      <div className="code-cells" aria-hidden key={Math.abs(short)}>
        {Array.from({ length: 6 }, (_, i) => (
          <span
            key={i}
            className={cn(
              "code-cell",
              value[i] && "is-filled",
              focused && !full && i === value.length && "is-next",
            )}
          >
            {value[i] ?? ""}
          </span>
        ))}
      </div>
      <input
        ref={inputRef}
        className="code-input"
        value={value}
        aria-label={label}
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
        translate="no"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => onChange(roomCodeFrom(e.target.value), roomKindFrom(e.target.value))}
        onPaste={(e) => {
          // A paste replaces the code: a link pasted after two typed
          // characters would otherwise be read as one long jumble.
          const text = e.clipboardData.getData("text");
          if (!text) return;
          e.preventDefault();
          onChange(roomCodeFrom(text), roomKindFrom(text));
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          if (full) onSubmit();
          else nudge();
        }}
      />
      <p className="sr-only" role="status" aria-live="polite">
        {short !== 0 ? `A code has six characters${Math.abs(short) % 2 ? "" : "\u00a0"}` : ""}
      </p>
    </div>
  );
}
