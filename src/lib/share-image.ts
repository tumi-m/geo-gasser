import { formatDistance, ordinal, shareImageModel, type MatchState, type ScoreTier, type ThemeId } from "@/lib/game";

/**
 * The result as a picture to share: 1080 × 1350 (a 4:5 post), drawn on a
 * canvas with no libraries. It says what the text card says (a square per
 * question, the score line) in the game's own look, and nothing that names
 * a place: no titles, no countries, no map.
 */

const W = 1080;
const H = 1350;
const M = 64;

interface Look {
  bg: (ctx: CanvasRenderingContext2D) => void;
  ink: string;
  muted: string;
  subtle: string;
  accent: string;
  rival: string;
  display: string;
  sans: string;
  star: { on: string; off: string };
  tier: Record<ScoreTier, { fill: string; line?: string }>;
  radius: number;
  frame?: string;
}

const CLASSIC: Look = {
  bg: (ctx) => {
    const g = ctx.createRadialGradient(W * 0.5, H * 0.3, 0, W * 0.5, H * 0.3, H * 0.8);
    g.addColorStop(0, "#14424e");
    g.addColorStop(1, "#061d24");
    ctx.fillStyle = "#08262e";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  },
  ink: "#fbf3df",
  muted: "#c3d0cc",
  subtle: "#9db3b4",
  accent: "#ff5500",
  rival: "#5aa9ff",
  display: '"Overpass", system-ui, sans-serif',
  sans: '"Figtree", system-ui, sans-serif',
  star: { on: "#ffd166", off: "#ffffff40" },
  tier: {
    great: { fill: "#ffd166" },
    good: { fill: "#ff5500" },
    fair: { fill: "#c9c5bb" },
    miss: { fill: "#265864" },
  },
  radius: 18,
};

const HELVETICA = '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif';
const MONO: Look = {
  bg: (ctx) => {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
  },
  ink: "#000000",
  muted: "#4a4a4a",
  subtle: "#666666",
  accent: "#ff5500",
  rival: "#000000",
  display: HELVETICA,
  sans: HELVETICA,
  star: { on: "#000000", off: "#d4d4d4" },
  tier: {
    great: { fill: "#ff5500" },
    good: { fill: "#000000" },
    fair: { fill: "#ffffff", line: "#000000" },
    miss: { fill: "#d4d4d4" },
  },
  radius: 0,
  frame: "#000000",
};

const STAR = new Path2D("M12 2.6l2.9 6 6.5.8-4.8 4.5 1.2 6.5L12 17.3l-5.8 3.1 1.2-6.5L2.6 9.4l6.5-.8z");

/** Web fonts must be in before canvas text uses them; system type if they never come. */
async function fontsReady(look: Look) {
  if (look !== CLASSIC || typeof document === "undefined" || !document.fonts) return;
  await Promise.all([
    document.fonts.load("800 44px Overpass"),
    document.fonts.load("700 220px Overpass"),
    document.fonts.load("500 30px Figtree"),
  ]).catch(() => {});
}

function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  font: string,
  colour: string,
  align: CanvasTextAlign = "left",
  tracking = 0,
) {
  ctx.font = font;
  ctx.fillStyle = colour;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  // Letter spacing where the canvas has it; plain type elsewhere.
  if ("letterSpacing" in ctx) (ctx as { letterSpacing: string }).letterSpacing = `${tracking}px`;
  ctx.fillText(value, x, y);
  if ("letterSpacing" in ctx) (ctx as { letterSpacing: string }).letterSpacing = "0px";
}

/** The largest size up to `size` at which `value` fits `width`. */
function fitSize(ctx: CanvasRenderingContext2D, value: string, weight: number, size: number, family: string, width: number) {
  let s = size;
  ctx.font = `${weight} ${s}px ${family}`;
  while (s > 24 && ctx.measureText(value).width > width) {
    s -= 4;
    ctx.font = `${weight} ${s}px ${family}`;
  }
  return s;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (r > 0 && typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, colour: string) {
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.fillStyle = colour;
  ctx.fill(STAR);
  ctx.restore();
}

function crown(ctx: CanvasRenderingContext2D, cx: number, top: number, colour: string) {
  ctx.save();
  ctx.translate(cx - 32, top);
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(4, 34);
  ctx.lineTo(8, 10);
  ctx.lineTo(22, 22);
  ctx.lineTo(32, 4);
  ctx.lineTo(42, 22);
  ctx.lineTo(56, 10);
  ctx.lineTo(60, 34);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(4, 33, 56, 5);
  ctx.restore();
}

/** One square per question, ten to a row, shrunk to fit a long match. */
function squares(ctx: CanvasRenderingContext2D, look: Look, tiers: ScoreTier[], top: number, bottom: number) {
  if (!tiers.length) return;
  const perRow = Math.min(10, tiers.length);
  const rows = Math.ceil(tiers.length / 10);
  const gapFor = (size: number) => Math.round(size * 0.19);
  let size = 84;
  while (size > 16 && (rows * size + (rows - 1) * gapFor(size) > bottom - top || perRow * size + (perRow - 1) * gapFor(size) > W - 2 * M))
    size -= 2;
  const gap = gapFor(size);
  const radius = look.radius ? Math.round(size * 0.21) : 0;
  tiers.forEach((tier, i) => {
    const row = Math.floor(i / 10);
    const inRow = Math.min(10, tiers.length - row * 10);
    const rowW = inRow * size + (inRow - 1) * gap;
    const x = (W - rowW) / 2 + (i % 10) * (size + gap);
    const y = top + row * (size + gap);
    const t = look.tier[tier];
    roundRect(ctx, x, y, size, size, radius);
    ctx.fillStyle = t.fill;
    ctx.fill();
    if (t.line) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = t.line;
      roundRect(ctx, x + 1, y + 1, size - 2, size - 2, radius);
      ctx.stroke();
    }
  });
}

/** Draws the card and returns it as a PNG. */
export async function renderShareCard(state: MatchState, selfId: string, theme: ThemeId): Promise<Blob> {
  const look = theme === "mono" ? MONO : CLASSIC;
  await fontsReady(look);
  const m = shareImageModel(state, selfId);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");

  look.bg(ctx);
  if (look.frame) {
    ctx.lineWidth = 2;
    ctx.strokeStyle = look.frame;
    ctx.strokeRect(32, 32, W - 64, H - 64);
  }

  // Head: the name, the date, the map and the length.
  text(ctx, "ATLAS DUEL", M, M + 60, `800 44px ${look.display}`, look.ink, "left", 3.5);
  const date = new Date().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  text(ctx, date, W - M, M + 56, `500 28px ${look.sans}`, look.subtle, "right");
  text(ctx, m.subtitle, M, M + 120, `500 30px ${look.sans}`, look.muted);

  const middle = W - 2 * M - 64;
  if (m.kind === "duel" && m.duel) {
    const cols = [
      { x: W * 0.27, p: m.duel.you, colour: look.accent, won: m.duel.winner === "you" },
      { x: W * 0.73, p: m.duel.rival, colour: look.rival, won: m.duel.winner === "rival" },
    ];
    for (const c of cols) {
      const name = c.p.name.length > 16 ? `${c.p.name.slice(0, 15)}…` : c.p.name;
      text(ctx, name, c.x, 530, `500 34px ${look.sans}`, look.muted, "center");
      const value = c.p.total.toLocaleString();
      const size = fitSize(ctx, value, 700, 120, look.display, W / 2 - 80);
      text(ctx, value, c.x, 660, `700 ${size}px ${look.display}`, c.won ? c.colour : look.ink, "center");
      if (c.won) crown(ctx, c.x, 430, theme === "mono" ? look.accent : "#ffd166");
    }
    text(ctx, "vs", W / 2, 620, `600 30px ${look.sans}`, look.subtle, "center", 4);
    // The same words as the results screen: a forfeit, a health win or a
    // tie-break is never told as a points margin.
    const line = m.duel.line ?? (m.duel.winner === null ? "A draw" : `${m.duel.winner === "you" ? m.duel.you.name : m.duel.rival.name} won`);
    const lineSize = fitSize(ctx, line, 500, 34, look.sans, W - 2 * M);
    text(ctx, line, W / 2, 770, `500 ${lineSize}px ${look.sans}`, look.ink, "center");
  } else if (m.kind === "party" && m.party) {
    const value = `${ordinal(m.party.place)} of ${m.party.of}`;
    const size = fitSize(ctx, value, 700, 160, look.display, middle);
    text(ctx, value, W / 2, 640, `700 ${size}px ${look.display}`, look.accent, "center", -2);
    text(ctx, `${m.total.toLocaleString()} points`, W / 2, 730, `500 40px ${look.sans}`, look.ink, "center");
  } else if (m.kind === "streak") {
    const value = (m.run ?? 0).toLocaleString();
    const size = fitSize(ctx, value, 700, 220, look.display, middle);
    text(ctx, value, W / 2, 640, `700 ${size}px ${look.display}`, look.accent, "center", -4);
    text(ctx, m.run === 1 ? "country in a row" : "countries in a row", W / 2, 730, `500 34px ${look.sans}`, look.muted, "center");
  } else {
    const value = m.total.toLocaleString();
    const size = fitSize(ctx, value, 700, 220, look.display, W - 2 * M);
    text(ctx, value, W / 2, 620, `700 ${size}px ${look.display}`, theme === "mono" ? look.ink : look.accent, "center", -4);
    text(ctx, `of ${m.max.toLocaleString()}`, W / 2, 700, `500 34px ${look.sans}`, look.muted, "center");
    for (let i = 0; i < 3; i++) star(ctx, W / 2 + (i - 1) * 96, 795, 72, i < m.stars ? look.star.on : look.star.off);
  }

  squares(ctx, look, m.tiers, 900, 1190);

  // Foot: the closest guess (solo), and where to play.
  if (m.kind === "solo" && m.closestKm != null)
    text(ctx, `Closest guess ${formatDistance(m.closestKm)}`, M, 1270, `500 32px ${look.sans}`, look.muted);
  text(ctx, typeof location === "undefined" ? "" : location.host, W - M, 1270, `600 32px ${look.sans}`, look.ink, "right");

  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no image"))), "image/png"),
  );
}
