#!/usr/bin/env node
/**
 * Removes EXIF/XMP (APP1) and IPTC (APP13) segments from the JPEGs the game
 * serves, without re-encoding them: every other byte, the colour profile
 * included, stays as it was. Content credentials (C2PA, APP11) are kept: they
 * say how an image was made, and plate-metadata.test.ts reads them to keep
 * AI images out of the photo rounds.
 *
 * A camera's EXIF can hold the GPS position a photo was taken from, close to
 * the answer to the round it is dealt in. `src/lib/game/plate-metadata.test.ts`
 * fails while any served JPEG still carries such a segment.
 *
 *   node scripts/strip-photo-metadata.mjs            (everything under public/)
 *   node scripts/strip-photo-metadata.mjs a.jpg b.jpg
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** APP1 holds EXIF and XMP; APP13 holds IPTC. */
export const METADATA_MARKERS = new Set([0xe1, 0xed]);

/**
 * Walks a JPEG's header up to the first scan. `segments` lists the metadata
 * segments as [marker, offset, length] (fill bytes before a marker belong to
 * its segment); `complete` is false when the walk did not reach a scan, so a
 * file it could not read is never taken for a clean one.
 * @param {Uint8Array} bytes
 * @returns {{ segments: Array<[number, number, number]>, complete: boolean }}
 */
export function readHeader(bytes) {
  /** @type {Array<[number, number, number]>} */
  const segments = [];
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return { segments, complete: false };
  let i = 2;
  while (i + 1 < bytes.length && bytes[i] === 0xff) {
    const start = i;
    // Any number of 0xFF fill bytes may come before a marker.
    while (bytes[i + 1] === 0xff) i += 1;
    const marker = bytes[i + 1];
    if (marker === 0xda || marker === 0xd9) return { segments, complete: true };
    // TEM and the restart markers stand alone, with no length.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    if (i + 3 >= bytes.length) break;
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    if (METADATA_MARKERS.has(marker)) segments.push([marker, start, i - start + 2 + length]);
    i += 2 + length;
  }
  return { segments, complete: false };
}

/**
 * The metadata segments in a JPEG's header, as [marker, offset, length].
 * @param {Uint8Array} bytes
 */
export function metadataSegments(bytes) {
  return readHeader(bytes).segments;
}

/**
 * The same JPEG without its metadata segments.
 * @param {Buffer} bytes
 * @returns {Buffer}
 */
export function stripMetadata(bytes) {
  const drop = metadataSegments(bytes);
  if (!drop.length) return bytes;
  /** @type {Buffer[]} */
  const parts = [];
  let at = 0;
  for (const [, offset, length] of drop) {
    parts.push(bytes.subarray(at, offset));
    at = offset + length;
  }
  parts.push(bytes.subarray(at));
  return Buffer.concat(parts);
}

/**
 * Every .jpg/.jpeg under a directory (by default the site's public/).
 * @param {string} [dir]
 * @returns {string[]}
 */
export function jpegsUnder(dir = join(root, "public")) {
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...jpegsUnder(path));
    else if (/\.jpe?g$/i.test(entry.name)) out.push(path);
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = process.argv.length > 2 ? process.argv.slice(2) : jpegsUnder();
  let changed = 0;
  for (const file of files) {
    const bytes = readFileSync(file);
    if (!readHeader(bytes).complete) {
      console.error(`could not read the header of ${file}; left as it is`);
      process.exitCode = 1;
      continue;
    }
    const clean = stripMetadata(bytes);
    if (clean.length !== bytes.length) {
      writeFileSync(file, clean);
      changed += 1;
      console.log(`stripped ${file} (${bytes.length - clean.length} bytes)`);
    }
  }
  console.log(`${changed} of ${files.length} files changed`);
}
