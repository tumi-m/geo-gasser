import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MusicHudButton } from "./music-player";
import { cn } from "@/lib/utils";

/**
 * The row every menu screen starts with: the way back at the top left (Home
 * from a lobby, Leave from a room), the music at the right. It replaces the
 * text buttons that used to wait at the very bottom, off screen once a
 * section was open.
 */
export function MenuTopBar({
  label,
  onBack,
  className,
}: {
  label: string;
  onBack: () => void;
  className?: string;
}) {
  return (
    <div className={cn("menu-top-bar flex items-center justify-between gap-3", className)}>
      <Button variant="ghost" size="sm" className="hit-44 -ml-2" onClick={onBack}>
        <ArrowLeft className="size-4" aria-hidden />
        {label}
      </Button>
      <div className="-my-2">
        <MusicHudButton />
      </div>
    </div>
  );
}
