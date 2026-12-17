import assert from "node:assert/strict";
import { test } from "node:test";
import { qrFits, qrModules, qrPath, QR_MAX_BYTES } from "./qr.ts";

// The reader below is written again from the standard rather than reusing
// the encoder's helpers, so a mistake in one shows up as a failed read.

const text = (n: number) => "x".repeat(n);

test("the smallest version that fits is chosen, up to 106 bytes", () => {
  const cases: [number, number | null][] = [
    [1, 21],
    [17, 21],
    [18, 25],
    [32, 25],
    [33, 29],
    [53, 29],
    [54, 33],
    [78, 33],
    [79, 37],
    [106, 37],
    [107, null],
  ];
  for (const [length, size] of cases) {
    const grid = qrModules(text(length));
    assert.equal(grid ? grid.length : null, size, `${length} bytes`);
    if (grid) assert.ok(grid.every((row) => row.length === size));
  }
  assert.equal(QR_MAX_BYTES, 106);
  // The screen asks first, so a link too long for a code shows no QR control.
  assert.equal(qrFits(text(106)), true);
  assert.equal(qrFits(text(107)), false);
  assert.equal(qrFits(""), false);
  // Multi-byte characters count as their UTF-8 bytes.
  assert.equal(qrModules("é".repeat(53))?.length, 37);
  assert.equal(qrModules("é".repeat(54)), null);
});

test("finder patterns sit in three corners and the fourth is data", () => {
  const grid = qrModules("https://atlas.example/party/K7QW3N")!;
  const size = grid.length;
  const finderAt = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++)
      for (let c = 0; c < 7; c++) {
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        if (grid[r0 + r][c0 + c] !== (ring !== 2)) return false;
      }
    return true;
  };
  assert.ok(finderAt(0, 0));
  assert.ok(finderAt(0, size - 7));
  assert.ok(finderAt(size - 7, 0));
  assert.ok(!finderAt(size - 7, size - 7));
  // The dark module beside the bottom-left finder.
  assert.equal(grid[size - 8][8], true);
});

// ── An independent reader ──────────────────────────────────────────────

const exp: number[] = [];
const log: number[] = new Array(256).fill(0);
for (let i = 0, x = 1; i < 255; i++) {
  exp[i] = x;
  log[x] = i;
  x = x & 0x80 ? ((x << 1) ^ 0x11d) & 0xff : x << 1;
}
const mul = (a: number, b: number) => (a && b ? exp[(log[a] + log[b]) % 255] : 0);

/** The 15-bit format word is valid when its BCH remainder is zero. */
function bchValid(word: number): boolean {
  let rem = word;
  for (let bit = 14; bit >= 10; bit--) if (rem & (1 << bit)) rem ^= 0x537 << (bit - 10);
  return rem === 0;
}

function read(grid: boolean[][]): { bytes: number[]; syndromesZero: boolean } {
  const size = grid.length;
  const version = (size - 17) / 4;
  const m = (r: number, c: number) => (grid[r][c] ? 1 : 0);

  // Format copy one is read bit 14 first: row 8 left to right (skipping the
  // timing column), then column 8 bottom to top (skipping the timing row).
  const one: number[] = [];
  for (const c of [0, 1, 2, 3, 4, 5, 7, 8]) one.push(m(8, c));
  for (const r of [7, 5, 4, 3, 2, 1, 0]) one.push(m(r, 8));
  // Copy two: column 8 bottom to top, then row 8 from size-8 to the right edge.
  const two: number[] = [];
  for (let r = size - 1; r >= size - 7; r--) two.push(m(r, 8));
  for (let c = size - 8; c < size; c++) two.push(m(8, c));
  const word = (bits: number[]) => bits.reduce((a, b) => (a << 1) | b, 0) ^ 0x5412;
  const f1 = word(one);
  const f2 = word(two);
  assert.equal(f1, f2, "both format copies agree");
  assert.ok(bchValid(f1), "format bits are BCH-valid");
  assert.equal(f1 >> 13, 0b01, "error correction level L");
  const mask = (f1 >> 10) & 7;

  // Which modules are function patterns.
  const fn = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const mark = (r0: number, c0: number, h: number, w: number) => {
    for (let r = r0; r < r0 + h; r++) for (let c = c0; c < c0 + w; c++) fn[r][c] = true;
  };
  mark(0, 0, 9, 9);
  mark(0, size - 8, 9, 8);
  mark(size - 8, 0, 8, 9);
  mark(6, 0, 1, size);
  mark(0, 6, size, 1);
  if (version >= 2) mark(size - 9, size - 9, 5, 5);

  const flip = [
    (r: number, c: number) => (r + c) % 2 === 0,
    (r: number) => r % 2 === 0,
    (_: number, c: number) => c % 3 === 0,
    (r: number, c: number) => (r + c) % 3 === 0,
    (r: number, c: number) => (((r / 2) | 0) + ((c / 3) | 0)) % 2 === 0,
    (r: number, c: number) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r: number, c: number) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r: number, c: number) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ][mask];

  // Zig-zag: column pairs from the right, alternating up and down.
  const bits: number[] = [];
  let up = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let i = 0; i < size; i++) {
      const r = up ? size - 1 - i : i;
      for (const c of [right, right - 1]) if (!fn[r][c]) bits.push(m(r, c) ^ (flip(r, c) ? 1 : 0));
    }
    up = !up;
  }
  const total = [0, 26, 44, 70, 100, 134][version];
  const ec = [0, 7, 10, 15, 20, 26][version];
  const words: number[] = [];
  for (let i = 0; i < total; i++)
    words.push(bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | b, 0));
  // Leftover modules (remainder bits) must be light once unmasked.
  assert.ok(
    bits.slice(total * 8).every((b) => b === 0),
    "remainder bits are zero",
  );

  // A codeword block is valid when it evaluates to zero at α^0..α^(ec-1).
  let syndromesZero = true;
  for (let i = 0; i < ec; i++) {
    let s = 0;
    for (const w of words) s = mul(s, exp[i]) ^ w;
    if (s !== 0) syndromesZero = false;
  }

  // Byte mode: 0100, an 8-bit length, then the bytes.
  const data = words.slice(0, total - ec);
  const stream = data.flatMap((w) => [7, 6, 5, 4, 3, 2, 1, 0].map((b) => (w >> b) & 1));
  const take = (from: number, n: number) =>
    stream.slice(from, from + n).reduce((a, b) => (a << 1) | b, 0);
  assert.equal(take(0, 4), 0b0100, "byte mode");
  const length = take(4, 8);
  const bytes: number[] = [];
  for (let i = 0; i < length; i++) bytes.push(take(12 + i * 8, 8));
  return { bytes, syndromesZero };
}

test("every version reads back: format, mask, Reed-Solomon and bytes", () => {
  const samples = [
    "K7QW3N",
    "https://atlas.example/party/K7QW3N",
    "https://atlas-duel.example.com/duel/ZZ9K27",
    "https://a-much-longer-preview-deployment-name.example.app/party/K7QW3N",
    "https://a-very-long-preview-deployment-name-for-the-game.example.vercel.app/party/K7QW3N?x=1",
    "Ünïcödé room · 🌍",
    text(17),
    text(32),
    text(53),
    text(78),
    text(106),
  ];
  for (const sample of samples) {
    const grid = qrModules(sample);
    assert.ok(grid, sample);
    const { bytes, syndromesZero } = read(grid);
    assert.ok(syndromesZero, `Reed-Solomon syndromes are zero for ${sample}`);
    assert.deepEqual(new Uint8Array(bytes), new TextEncoder().encode(sample), sample);
  }
});

test("every mask reads back, not only the one the penalty picks", () => {
  for (let mask = 0; mask < 8; mask++) {
    const grid = qrModules("https://atlas.example/duel/K7QW3N", mask)!;
    const { bytes, syndromesZero } = read(grid);
    assert.ok(syndromesZero, `mask ${mask}`);
    assert.equal(
      new TextDecoder().decode(new Uint8Array(bytes)),
      "https://atlas.example/duel/K7QW3N",
    );
  }
});

test("the drawing covers exactly the dark modules, inside a quiet zone", () => {
  const grid = qrModules("K7QW3N")!;
  const path = qrPath(grid);
  const painted = new Set<string>();
  for (const [, x, y, w] of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g))
    for (let i = 0; i < Number(w); i++) painted.add(`${Number(y) - 4},${Number(x) - 4 + i}`);
  const dark = new Set<string>();
  grid.forEach((row, r) => row.forEach((on, c) => on && dark.add(`${r},${c}`)));
  assert.deepEqual([...painted].sort(), [...dark].sort());
  assert.ok(path.startsWith("M4 4"), "the first finder starts after four light modules");
});
