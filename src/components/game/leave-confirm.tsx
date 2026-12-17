import { useEffect, useId, useRef } from "react";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LeavePrompt } from "@/lib/game/leave";
import { cn } from "@/lib/utils";

/**
 * The step between Leave and leaving. Staying is the safe answer, so it is
 * the primary button and takes focus; leaving is an outline in the danger
 * colour. Used inside the pause panel and in the in-match Settings footer
 * (`bar`), never as a second dialog.
 */
export function LeaveConfirm({
  prompt,
  stayLabel = "Keep playing",
  onStay,
  onLeave,
  bar,
}: {
  prompt: LeavePrompt;
  stayLabel?: string;
  onStay: () => void;
  onLeave: () => void;
  /** The slim version for a footer: question beside the two buttons. */
  bar?: boolean;
}) {
  const stayRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  // The buttons that were focused are gone; focus the safe answer.
  useEffect(() => {
    stayRef.current?.focus();
  }, []);
  return (
    // Focus lands inside the group, so its question and note are read out.
    <div
      className={cn("leave-confirm", bar && "is-bar")}
      role="group"
      aria-labelledby={`${id}-q`}
      aria-describedby={`${id}-n`}
    >
      <p className="leave-confirm-text">
        <strong id={`${id}-q`}>{prompt.question}</strong> <span id={`${id}-n`}>{prompt.note}</span>
      </p>
      <div className="leave-confirm-actions">
        <Button ref={stayRef} size={bar ? "md" : "lg"} onClick={onStay}>
          {stayLabel}
        </Button>
        <Button
          variant="ghost"
          size={bar ? "md" : "lg"}
          className="leave-confirm-go"
          onClick={onLeave}
        >
          <LogOut className="size-4" aria-hidden />
          {prompt.leave}
        </Button>
      </div>
    </div>
  );
}
