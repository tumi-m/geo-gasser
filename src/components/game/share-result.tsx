import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Download, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { shareCard, shareImageAlt, shareImageModel, type MatchState } from "@/lib/game";
import { renderShareCard } from "@/lib/share-image";
import { useMono, useTheme } from "@/lib/theme";
import { copyText } from "@/lib/utils";
import { ModalShell } from "./modal-shell";

/**
 * Share opens a dialog with the result as a picture: shared as a file where
 * the system can take one, saved where it cannot, with the old text card a
 * tap away. The picture is drawn as the dialog opens, so sharing it is the
 * second tap (some phones only share from inside a tap).
 */
export function ShareResult({ state, selfId }: { state: MatchState; selfId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" className="sm:flex-1" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <Share2 size={16} aria-hidden />
        Share
      </Button>
      {open && <ShareDialog state={state} selfId={selfId} onClose={() => setOpen(false)} />}
    </>
  );
}

interface Picture {
  url: string;
  file: File;
}

function ShareDialog({ state: live, selfId, onClose }: { state: MatchState; selfId: string; onClose: () => void }) {
  // The match as it was when Share was pressed: an online room keeps sending
  // updates, and each would redraw the picture under the player's thumb.
  const [state] = useState(live);
  const theme = useTheme();
  const mono = useMono();
  const text = useMemo(() => shareCard(state, selfId, `${window.location.origin}/`), [state, selfId]);
  const alt = useMemo(() => shareImageAlt(shareImageModel(state, selfId)), [state, selfId]);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [failed, setFailed] = useState(false);
  const [said, setSaid] = useState("");
  const sayTimer = useRef(0);
  const say = (words: string) => {
    setSaid(words);
    window.clearTimeout(sayTimer.current);
    sayTimer.current = window.setTimeout(() => setSaid(""), 2400);
  };
  useEffect(() => () => window.clearTimeout(sayTimer.current), []);

  useEffect(() => {
    let alive = true;
    let url = "";
    const score = state.players.find((p) => p.id === selfId)?.totalScore ?? 0;
    renderShareCard(state, selfId, theme)
      .then((blob) => {
        if (!alive) return;
        url = URL.createObjectURL(blob);
        setPicture({ url, file: new File([blob], `atlas-duel-${score}.png`, { type: "image/png" }) });
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    // The picture lives as long as the dialog.
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [state, selfId, theme]);

  const canShareFile =
    picture !== null &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [picture.file] });

  const shareImage = async () => {
    if (!picture) return;
    if (canShareFile) {
      try {
        await navigator.share({ files: [picture.file], text });
        say("Shared");
      } catch (e) {
        if ((e as Error)?.name !== "AbortError") say("Could not share. Try Save instead.");
      }
      return;
    }
    const a = document.createElement("a");
    a.href = picture.url;
    a.download = picture.file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    say("Image saved");
  };
  const copy = async () => {
    say((await copyText(text)) ? "Text copied" : "Could not copy");
  };

  return (
    <ModalShell titleId="share-title" onClose={onClose} wide className="share-modal">
      <h2 id="share-title" className="font-display text-2xl leading-tight">
        Share your result
      </h2>
      <div className="share-body">
        <div className="share-preview">
          {picture ? (
            <img src={picture.url} alt={alt} />
          ) : (
            <span className="share-wait">{failed ? "The picture could not be drawn here." : "Drawing your card…"}</span>
          )}
        </div>
        <div className="share-actions">
          {/* Focusable while the picture is drawn, so the dialog opens on it. */}
          <Button onClick={() => void shareImage()} aria-disabled={!picture} className={picture ? undefined : "opacity-60"}>
            {canShareFile ? <Share2 size={16} aria-hidden /> : <Download size={16} aria-hidden />}
            {canShareFile ? "Share image" : "Save image"}
          </Button>
          <Button variant="secondary" onClick={() => void copy()}>
            {said === "Text copied" ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
            Copy text
          </Button>
          <Button variant={mono ? "secondary" : "ghost"} onClick={onClose}>
            Close
          </Button>
          <p className="share-said" aria-live="polite">
            {said}
          </p>
        </div>
      </div>
    </ModalShell>
  );
}
