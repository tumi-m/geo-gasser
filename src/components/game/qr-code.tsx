import { useMemo } from "react";
import { qrModules, qrPath } from "@/lib/multiplayer/qr";
import { cn } from "@/lib/utils";

/**
 * A QR code for a link, drawn as one SVG path. Always black on white with a
 * four-module quiet zone, whatever the look: cameras read dark on light,
 * and an inverted or tinted code fails on some of them.
 */
export function QrCode({
  text,
  size,
  className,
}: {
  text: string;
  size: number;
  className?: string;
}) {
  const drawing = useMemo(() => {
    const modules = text ? qrModules(text) : null;
    return modules ? { width: modules.length + 8, d: qrPath(modules) } : null;
  }, [text]);
  if (!drawing) return null;
  return (
    <svg
      className={cn("qr-code", className)}
      width={size}
      height={size}
      viewBox={`0 0 ${drawing.width} ${drawing.width}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="QR code for the invite link"
    >
      <rect width={drawing.width} height={drawing.width} fill="#ffffff" />
      <path d={drawing.d} fill="#000000" />
    </svg>
  );
}
