import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  jpegsUnder,
  readHeader,
  stripMetadata,
} from "../../../scripts/strip-photo-metadata.mjs";
import { enabledLocations } from "./locations.ts";
import { photoFit } from "./photo-review.ts";
import { sceneCandidates } from "./scene.ts";

const publicDir = fileURLToPath(new URL("../../../public/", import.meta.url));

// A camera's EXIF can hold the GPS position a photo was taken from, close to
// the round's answer. Strip with `node scripts/strip-photo-metadata.mjs`.
describe("served photos", () => {
  it("carry no EXIF, XMP or IPTC metadata", () => {
    const files = jpegsUnder(publicDir);
    assert.ok(files.length > 100, `expected the location plates, found ${files.length} files`);
    const problems: string[] = [];
    for (const file of files) {
      const bytes = readFileSync(file);
      const header = readHeader(bytes);
      if (!header.complete) problems.push(`${file}: header not readable as a JPEG`);
      else if (header.segments.length) problems.push(`${file}: metadata segment`);
      // Also anywhere else in the file: after the image, or between scans.
      for (const sig of ["Exif\0\0", "http://ns.adobe.com/xap/1.0/", "Photoshop 3.0\0"])
        if (bytes.includes(sig)) problems.push(`${file}: ${JSON.stringify(sig)}`);
    }
    assert.deepEqual(problems, []);
  });

  // Content credentials (C2PA) record how an image was made. A plate whose
  // credentials say a model generated it is not a photograph of the place.
  it("never open a photo round on an AI-generated image", () => {
    const dealt = enabledLocations().filter(
      (l) => l.sceneKind === "wikimedia" && photoFit(l.id) && l.country !== "SPACE",
    );
    assert.ok(dealt.length > 50, `expected the photo places, found ${dealt.length}`);
    const generated = dealt
      .map((l) => ({ id: l.id, first: sceneCandidates(l)[0] }))
      .filter(({ first }) => first?.startsWith("/locations/"))
      .filter(({ first }) =>
        readFileSync(`${publicDir}${first.slice(1)}`).includes("trainedAlgorithmicMedia"),
      )
      .map(({ id }) => id);
    assert.deepEqual(generated, []);
  });

  it("strips only the metadata segments", () => {
    const seg = (marker: number, body: number[]) => [0xff, marker, 0, body.length + 2, ...body];
    const scan = [0xff, 0xda, 0, 2, 7, 7, 7, 0xff, 0xd9];
    const jpeg = Buffer.from([
      0xff, 0xd8,
      ...seg(0xe0, [1, 2, 3]), // JFIF stays
      0xff, // a fill byte goes with the EXIF it precedes
      ...seg(0xe1, [9, 9, 9, 9]), // EXIF goes
      ...seg(0xe2, [4, 5]), // ICC profile stays
      ...seg(0xed, [8]), // IPTC goes
      ...scan,
    ]);
    const clean = stripMetadata(jpeg);
    assert.deepEqual(readHeader(clean), { segments: [], complete: true });
    assert.deepEqual([...clean], [0xff, 0xd8, ...seg(0xe0, [1, 2, 3]), ...seg(0xe2, [4, 5]), ...scan]);
  });

  it("does not take an unreadable file for a clean one", () => {
    assert.equal(readHeader(Buffer.from([0x89, 0x50, 0x4e, 0x47])).complete, false);
    assert.equal(readHeader(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 40])).complete, false);
  });
});
