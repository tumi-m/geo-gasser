import { useEffect, useId, useRef, useState } from "react";
import { Check, Copy, Crown, QrCode as QrIcon, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PlayerAvatar } from "./player-avatar";
import { QrCode } from "./qr-code";
import { qrFits } from "@/lib/multiplayer/qr";
import type { PlayerState } from "@/lib/game";
import { cn, copyText } from "@/lib/utils";

/**
 * The invite for a duel or party room: the code on six board tiles (tap to
 * copy), the share or copy action, the bare link, and a QR code for friends
 * holding phones. Both rooms use it, so the two read and work the same.
 */
export function RoomInvite({
  code,
  url,
  helper,
  share,
}: {
  code: string;
  /** The link the Copy button, the share sheet and the QR code all carry. */
  url: string;
  helper: string;
  share: { title: string; text: string };
}) {
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [canShare, setCanShare] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const timer = useRef(0);
  const qrId = useId();
  useEffect(() => setCanShare(typeof navigator.share === "function"), []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async (what: "code" | "link") => {
    const ok = await copyText(what === "code" ? code : url || code);
    if (!ok) return;
    window.clearTimeout(timer.current);
    // Cleared first, so a second tap within the window replays the tick.
    setCopied(null);
    requestAnimationFrame(() => setCopied(what));
    timer.current = window.setTimeout(() => setCopied(null), 1600);
  };
  const shareInvite = async () => {
    try {
      await navigator.share({ title: share.title, text: share.text, url });
    } catch {
      // Dismissed, or the share target failed: Copy link remains.
    }
  };
  const bare = url.replace(/^https?:\/\//, "");
  const hasQr = qrFits(url);

  return (
    <section className={cn("invite-card", hasQr && "has-qr")} aria-label="Invite">
      <div className="invite-main">
        <div className="invite-head">
          <span className="invite-label">Room code</span>
          <button
            type="button"
            className={cn("invite-copy-code", copied === "code" && "is-copied")}
            onClick={() => copy("code")}
          >
            {copied === "code" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
            {copied === "code" ? "Copied" : "Copy code"}
          </button>
        </div>
        {/* The code flips in a tile at a time, like a departures board. A
            tap copies it; the button above does the same for keyboards. */}
        <h1
          className={cn("room-code", copied === "code" && "is-copied")}
          aria-label={`Room code ${[...code].join(" ")}`}
          translate="no"
          onClick={() => copy("code")}
        >
          {[...code].map((ch, i) => (
            <span key={i} style={{ "--i": i } as React.CSSProperties} aria-hidden>
              <b>{ch}</b>
            </span>
          ))}
        </h1>
        <p className="invite-helper">{helper}</p>
        <div className={cn("invite-actions", !canShare && "is-single")}>
          {canShare ? (
            <>
              <Button onClick={shareInvite}>
                <Share2 size={16} aria-hidden /> Share invite
              </Button>
              <Button
                variant="secondary"
                className={cn(copied === "link" && "is-copied")}
                onClick={() => copy("link")}
              >
                {copied === "link" ? (
                  <Check size={16} aria-hidden />
                ) : (
                  <Copy size={16} aria-hidden />
                )}
                {copied === "link" ? "Copied" : "Copy link"}
              </Button>
            </>
          ) : (
            <Button className={cn(copied === "link" && "is-copied")} onClick={() => copy("link")}>
              {copied === "link" ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
              {copied === "link" ? "Copied" : "Copy invite link"}
            </Button>
          )}
        </div>
        {bare && (
          <p className="invite-url" translate="no">
            {bare}
          </p>
        )}
        <p className="sr-only" role="status" aria-live="polite">
          {copied === "code" ? "Room code copied" : copied === "link" ? "Invite link copied" : ""}
        </p>
        {hasQr && (
          // Phones: the code waits behind a button, so it never pushes the
          // seats down unasked.
          <div className="invite-qr-fold">
            <Button
              variant="ghost"
              size="sm"
              className="invite-qr-toggle hit-44"
              aria-expanded={qrOpen}
              aria-controls={qrId}
              onClick={() => setQrOpen((v) => !v)}
            >
              <QrIcon size={16} aria-hidden />
              {qrOpen ? "Hide QR" : "Show QR"}
            </Button>
            <div id={qrId} className={cn("duel-collapse", qrOpen && "is-open")} inert={!qrOpen}>
              <div className="min-h-0 overflow-hidden">
                <figure className="invite-qr-big">
                  <QrCode text={url} size={200} />
                  <figcaption>Point a camera here to join</figcaption>
                </figure>
              </div>
            </div>
          </div>
        )}
      </div>
      {hasQr && (
        // Wide screens: a party on a laptop or a TV, friends holding phones.
        <figure className="invite-qr-side">
          <QrCode text={url} size={132} />
          <figcaption>Scan to join</figcaption>
        </figure>
      )}
    </section>
  );
}

/** One seat in a waiting room: avatar, name, who you are, who hosts. */
export function RoomSeat({
  player,
  you,
  host,
  index = 0,
}: {
  player: Pick<PlayerState, "name" | "avatarId" | "connected">;
  you: boolean;
  host: boolean;
  index?: number;
}) {
  return (
    <li
      className={cn("party-seat", you && "is-you", !player.connected && "is-away")}
      style={{ "--i": Math.min(index, 12) } as React.CSSProperties}
    >
      <span className="party-seat-avatar">
        <PlayerAvatar id={player.avatarId} size={36} sleepy />
      </span>
      <span className="min-w-0 flex-1 truncate">
        {player.name}
        {you && <span className="party-seat-tag"> · you</span>}
      </span>
      {host && (
        <span className="party-seat-host">
          <Crown size={13} aria-hidden /> Host
        </span>
      )}
    </li>
  );
}

/** The free seat: a ghost bot in a dashed ring that pings until someone sits. */
export function EmptySeat({ text }: { text: string }) {
  return (
    <li className="party-seat is-empty">
      <span className="lobby-seat" aria-hidden>
        <PlayerAvatar
          id="circle-grey"
          size={30}
          mood="waiting"
          gaze={false}
          className="lobby-ghost"
        />
      </span>
      <span className="min-w-0 flex-1 truncate">{text}</span>
    </li>
  );
}

/** Said to a lone host who came in with a code: it may be the wrong one. */
export function RoomNotice({ code, onRetry }: { code: string; onRetry: () => void }) {
  return (
    <div className="room-notice">
      <p role="status">
        Nobody else is in {code} yet. If you were joining a friend, check the code with them, or
        stay here and they can join you.
      </p>
      <Button variant="ghost" size="sm" className="room-notice-retry hit-44" onClick={onRetry}>
        Try another code
      </Button>
    </div>
  );
}

/** The host's Start while the room is not ready: a readable label and three pulsing dots. */
export function WaitDots() {
  return (
    <span className="wait-dots" aria-hidden>
      <i />
      <i />
      <i />
    </span>
  );
}
