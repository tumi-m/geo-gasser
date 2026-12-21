import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collectPairs } from "../../../scripts/build-hires-manifest.mjs";
import { collectPlates, PHONE_WIDTH } from "../../../scripts/build-phone-plates.mjs";
import { HIRES_PLATES } from "./hires-plates.ts";
import { PHONE_PLATES } from "./phone-plates.ts";
import { responsiveSceneSrcSet, SCENE_SIZES, sceneCandidates, wikiTitleFrom } from "./scene.ts";

describe("scene", () => {
  it("prefers the local plate then the stored remote url", () => {
    assert.deepEqual(sceneCandidates({ id: "loc_71", sceneUrl: "https://example.com/a.jpg" }), [
      "/locations/loc_71.jpg",
      "https://example.com/a.jpg",
    ]);
  });
  it("keeps generated reconstructions on the generated path", () => {
    assert.deepEqual(sceneCandidates({ id: "loc_31", sceneUrl: "/generated/round4-cape.jpg" }), [
      "/generated/round4-cape.jpg",
    ]);
  });
  it("reads a Wikipedia title from the source url", () => {
    assert.equal(wikiTitleFrom("https://en.wikipedia.org/wiki/Bo-Kaap"), "Bo-Kaap");
    assert.equal(wikiTitleFrom("https://en.wikipedia.org/wiki/V%26A_Waterfront"), "V&A Waterfront");
  });
});

describe("hires plates", () => {
  it("offers every width for a plate that ships a hires companion", () => {
    assert.equal(
      responsiveSceneSrcSet("/locations/loc_02.jpg"),
      "/locations/loc_02-1080.jpg 1080w, /locations/loc_02.jpg 1280w, /locations/hires/loc_02.jpg 5844w",
    );
  });

  it("offers the phone copy and the plate for a plate without one", () => {
    assert.equal(
      responsiveSceneSrcSet("/locations/loc_01.jpg"),
      "/locations/loc_01-1080.jpg 1080w, /locations/loc_01.jpg 2048w",
    );
  });

  it("offers nothing for a remote url, a generated scene or an unknown plate", () => {
    assert.equal(responsiveSceneSrcSet("https://example.com/locations/loc_02.jpg"), undefined);
    assert.equal(responsiveSceneSrcSet("/generated/round4-cape.jpg"), undefined);
    assert.equal(responsiveSceneSrcSet("/locations/loc_999999.jpg"), undefined);
  });

  it("stays in sync with public/locations/hires", () => {
    // Regenerate with `node scripts/build-hires-manifest.mjs` when this fails.
    const onDisk = Object.fromEntries(
      collectPairs().map((p) => [p.id, { base: p.base, hires: p.wide }]),
    );
    assert.deepEqual(HIRES_PLATES, onDisk);
  });
});

/**
 * Which candidate a browser takes from a srcset for a `sizes` slot drawn
 * `slot` px wide on a screen of `dpr`: the smallest that is dense enough (as
 * Safari picks; Chrome is at least as frugal).
 */
function pick(srcset: string, slot: number, dpr: number): string {
  const all = srcset.split(", ").map((c) => {
    const [url, w] = c.split(" ");
    return { url, density: Number.parseInt(w, 10) / slot };
  });
  return (all.find((c) => c.density >= dpr) ?? all[all.length - 1]).url;
}

describe("phone plates", () => {
  it("stays in sync with public/locations", () => {
    // Regenerate with `node scripts/build-phone-plates.mjs` when this fails.
    const onDisk = Object.fromEntries(
      collectPlates()
        .filter((p) => p.phone)
        .map((p) => [p.id, { base: p.base, phone: p.phone }]),
    );
    assert.deepEqual(PHONE_PLATES, onDisk);
  });

  it("has a phone copy for every plate wider than one", () => {
    // Make the missing copies with `node scripts/build-phone-plates.mjs`.
    const missing = collectPlates()
      .filter((p) => !p.phone)
      .map((p) => p.id);
    assert.deepEqual(missing, []);
    assert.ok(Object.keys(PHONE_PLATES).length > 100);
  });

  it("never offers the home page's portrait crops as a whole photo", () => {
    for (const id of ["loc_78", "loc_105", "loc_118"]) {
      const set = responsiveSceneSrcSet(`/locations/${id}.jpg`) ?? "";
      assert.ok(!set.includes("-phone"), set);
      assert.ok(set.startsWith(`/locations/${id}-1280.jpg 1280w`), set);
    }
  });

  it("is what a phone takes, and a desktop still gets the plate", () => {
    const set = responsiveSceneSrcSet("/locations/loc_42.jpg")!;
    const phoneSlot = Number(/\(max-width: 640px\) (\d+)px/.exec(SCENE_SIZES)?.[1]);
    assert.equal(phoneSlot * 3, PHONE_WIDTH);
    for (const dpr of [1, 2, 2.625, 3]) assert.equal(pick(set, phoneSlot, dpr), "/locations/loc_42-1080.jpg");
    assert.equal(pick(set, 1280, 1), "/locations/loc_42.jpg");
    assert.equal(pick(set, 1440, 2), "/locations/hires/loc_42.jpg");
  });
});
