/**
 * A small QR code encoder for invite links, so a party on a laptop or a TV
 * can be joined by pointing a phone at it. Byte mode, error correction level
 * L, versions 1 to 5 (up to 106 bytes, which covers every room link): one
 * Reed-Solomon block each, so no interleaving. Written from the public
 * standard (ISO/IEC 18004) to avoid a dependency for one picture.
 */

/** Data and error-correction codewords per version at level L (index = version). */
const DATA_CODEWORDS = [0, 19, 34, 55, 80, 108];
const EC_CODEWORDS = [0, 7, 10, 15, 20, 26];
export const QR_MAX_BYTES = 106;

/** Bytes that fit a version: 4 bits of mode and 8 of length come first. */
export function qrCapacity(version: number): number {
  return Math.floor((DATA_CODEWORDS[version] * 8 - 12) / 8);
}

// GF(256) with the QR polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D).
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
export function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
}
export function gfExp(n: number): number {
  return EXP[((n % 255) + 255) % 255];
}

/** The error-correction codewords for `data`: the remainder of data·x^n over the generator. */
export function reedSolomon(data: ArrayLike<number>, n: number): number[] {
  // Generator: (x - α^0)(x - α^1)…(x - α^(n-1)), highest power first, leading 1 dropped.
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array<number>(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], gfExp(i));
    }
    gen = next;
  }
  const rem = new Array<number>(n).fill(0);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.shift();
    rem.push(0);
    for (let j = 0; j < n; j++) rem[j] ^= gfMul(gen[j + 1], factor);
  }
  return rem;
}

/** The 15 format bits for level L and a mask: BCH(15,5), then the fixed XOR pattern. */
export function formatBits(mask: number): number {
  const data = (0b01 << 3) | mask; // Level L is 01.
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | (rem & 0x3ff)) ^ 0x5412;
}

/** The mask conditions, row `r` and column `c`: a module flips where it holds. */
export const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

type Grid = boolean[][];

/** Where the function patterns sit for a version; everything else carries data. */
export function functionArea(version: number): Grid {
  const size = 17 + 4 * version;
  const used: Grid = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const box = (r0: number, c0: number, h: number, w: number) => {
    for (let r = Math.max(0, r0); r < Math.min(size, r0 + h); r++)
      for (let c = Math.max(0, c0); c < Math.min(size, c0 + w); c++) used[r][c] = true;
  };
  // Finders with their separators, and the format strips beside them.
  box(0, 0, 9, 9);
  box(0, size - 8, 9, 8);
  box(size - 8, 0, 8, 9);
  // Timing lines.
  box(6, 0, 1, size);
  box(0, 6, size, 1);
  if (version >= 2) box(size - 9, size - 9, 5, 5);
  return used;
}

/** Light and dark function patterns for a version (data modules false). */
function drawFunctions(version: number, modules: Grid) {
  const size = modules.length;
  const finder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++)
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        modules[rr][cc] = ring !== 2 && ring !== 4;
      }
  };
  finder(0, 0);
  finder(0, size - 7);
  finder(size - 7, 0);
  for (let i = 8; i < size - 8; i++) {
    modules[6][i] = i % 2 === 0;
    modules[i][6] = i % 2 === 0;
  }
  if (version >= 2) {
    const a = size - 7;
    for (let r = -2; r <= 2; r++)
      for (let c = -2; c <= 2; c++)
        modules[a + r][a + c] = Math.max(Math.abs(r), Math.abs(c)) !== 1;
  }
}

/** Writes both copies of the format bits beside the finders, bit 0 first. */
function drawFormat(modules: Grid, mask: number) {
  const size = modules.length;
  const bits = formatBits(mask);
  const bit = (i: number) => ((bits >>> i) & 1) === 1;
  // Copy one, around the top-left finder: down column 8, then along row 8.
  for (let i = 0; i <= 5; i++) modules[i][8] = bit(i);
  modules[7][8] = bit(6);
  modules[8][8] = bit(7);
  modules[8][7] = bit(8);
  for (let i = 9; i < 15; i++) modules[8][14 - i] = bit(i);
  // Copy two: along row 8 at the right, then up column 8 at the bottom.
  for (let i = 0; i < 8; i++) modules[8][size - 1 - i] = bit(i);
  for (let i = 8; i < 15; i++) modules[size - 15 + i][8] = bit(i);
  // The dark module beside the bottom-left finder is always dark.
  modules[size - 8][8] = true;
}

/** Data modules in placement order: two-column strips, zig-zagging up and down from the right. */
export function dataOrder(version: number): [number, number][] {
  const size = 17 + 4 * version;
  const used = functionArea(version);
  const order: [number, number][] = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // Skip the vertical timing line.
    const upward = ((right + 1) & 2) === 0;
    for (let v = 0; v < size; v++) {
      const r = upward ? size - 1 - v : v;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (!used[r][c]) order.push([r, c]);
      }
    }
  }
  return order;
}

/** The standard mask penalty: runs, blocks, finder look-alikes and dark balance. */
export function penalty(modules: Grid): number {
  const size = modules.length;
  let score = 0;
  const line = (get: (i: number) => boolean) => {
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && get(i) === get(i - 1)) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    // 1:1:3:1:1 with four light modules on either side.
    const pattern = [true, false, true, true, true, false, true];
    for (let i = 0; i + 7 <= size; i++) {
      if (!pattern.every((p, k) => get(i + k) === p)) continue;
      const lightBefore = [1, 2, 3, 4].every((k) => i - k < 0 || !get(i - k));
      const lightAfter = [0, 1, 2, 3].every((k) => i + 7 + k >= size || !get(i + 7 + k));
      if (lightBefore) score += 40;
      if (lightAfter) score += 40;
    }
  };
  for (let r = 0; r < size; r++) line((c) => modules[r][c]);
  for (let c = 0; c < size; c++) line((r) => modules[r][c]);
  for (let r = 0; r + 1 < size; r++)
    for (let c = 0; c + 1 < size; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1])
        score += 3;
    }
  let dark = 0;
  for (const row of modules) for (const m of row) if (m) dark++;
  const total = size * size;
  score += Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10;
  return score;
}

/** The data codewords for some bytes at a version: mode, length, bytes, terminator, padding. */
export function dataCodewords(bytes: Uint8Array, version: number): number[] {
  const capacityBits = DATA_CODEWORDS[version] * 8;
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4); // Byte mode.
  push(bytes.length, 8);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, capacityBits - bits.length));
  while (bits.length % 8) bits.push(0);
  const words: number[] = [];
  for (let i = 0; i < bits.length; i += 8)
    words.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0xec; words.length < DATA_CODEWORDS[version]; pad ^= 0xec ^ 0x11) words.push(pad);
  return words;
}

/** Whether a text fits a code at all: screens hide the QR control when not. */
export function qrFits(text: string): boolean {
  return text.length > 0 && new TextEncoder().encode(text).length <= QR_MAX_BYTES;
}

/** The smallest version that holds `length` bytes, or null past version 5. */
export function qrVersionFor(length: number): number | null {
  for (let v = 1; v <= 5; v++) if (length <= qrCapacity(v)) return v;
  return null;
}

/**
 * The modules of a QR code for `text`, `true` for dark, without the quiet
 * zone; null when the text is too long for version 5. `forceMask` uses that
 * mask instead of the lowest-penalty one, so every mask can be checked.
 */
export function qrModules(text: string, forceMask?: number): boolean[][] | null {
  const bytes = new TextEncoder().encode(text);
  const version = qrVersionFor(bytes.length);
  if (version === null) return null;
  const size = 17 + 4 * version;
  const data = dataCodewords(bytes, version);
  const codewords = [...data, ...reedSolomon(data, EC_CODEWORDS[version])];

  const base: Grid = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  drawFunctions(version, base);
  const order = dataOrder(version);
  // Remainder modules past the last codeword stay light before masking.
  order.forEach(([r, c], i) => {
    if (i < codewords.length * 8) base[r][c] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
  });

  let best: Grid | null = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    if (forceMask !== undefined && mask !== forceMask) continue;
    const grid = base.map((row) => row.slice());
    for (const [r, c] of order) if (MASKS[mask](r, c)) grid[r][c] = !grid[r][c];
    drawFormat(grid, mask);
    const score = penalty(grid);
    if (score < bestScore) {
      best = grid;
      bestScore = score;
    }
  }
  return best;
}

/** One SVG path for the dark modules, offset by a quiet zone: one rectangle per horizontal run. */
export function qrPath(modules: boolean[][], quiet = 4): string {
  let d = "";
  modules.forEach((row, r) => {
    let c = 0;
    while (c < row.length) {
      if (!row[c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < row.length && row[c]) c++;
      d += `M${start + quiet} ${r + quiet}h${c - start}v1h${start - c}z`;
    }
  });
  return d;
}
