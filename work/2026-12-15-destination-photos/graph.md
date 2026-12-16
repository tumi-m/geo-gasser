# Graph: destination photos

## Goal

The places a match deals look like good photographs: sharp, in natural
colour, showing the place, with nothing in the picture or the file that
gives the answer away. Places benched because their photo was unfit
(an animal, a plaque, an AI render) come back with a real photograph.
Limit: one pass over the weakest 45 plates; the deploy grows by less than
about 60 MB.

## Inputs

- **Task:** replace weak or unfit destination plates with better
  free-licensed Wikimedia Commons photographs, add zoomable hires copies
  where the original is large enough, and remove metadata that carries the
  answer.
- **Output:** `public/locations/<id>.jpg`, `public/locations/hires/<id>.jpg`,
  `src/lib/game/photo-manifest.ts` (credits and source),
  `src/lib/game/hires-plates.ts` (regenerated).
- **Acceptance checks:** every replaced plate was chosen by eye and checked
  again before and after; no plate carries EXIF/GPS; credits name the
  photographer and licence; `npm run verify -- --build`, `npm run smoke`;
  rounds looked at in a browser at 390 px and 1280 px.
- **Sources:** the plates, `photo-review.ts` (unfit list), the locations,
  Commons (category, search and geosearch around each place).
- **Allowed changes:** the paths under Output, any .jpg under public/
  (metadata only), `scripts/strip-photo-metadata.mjs`, the fetch scripts'
  download step, `src/lib/game/photo-review.ts` (bench a plate that is not a
  photograph), `src/lib/game/plate-metadata.test.ts`, this folder, the
  release note, AGENTS.md lessons, and the tests that read the plate lists.
- **Limit:** three attempts per node.

## Nodes

| node | reads | writes | check | kind |
| --- | --- | --- | --- | --- |
| measure | every plate | metrics.tsv (width, sharpness, brightness, saturation) | numbers match the files | code |
| strip | every jpg under public/ | the same files without APP1/APP13 | every file decodes, none has EXIF/XMP/IPTC | code |
| credentials | every plate's C2PA manifest | AI plates benched in photo-review.ts | no photo round opens on an AI image (test) | code |
| gather | locations, Commons API | candidate lists and 500 px previews per place | each place has a list or says why not | code |
| review | contact sheets, previews | one pick per place (keep, candidate, or none) | reasons name what the photo shows | judgment |
| final look | before/after grid | accepted picks | no name visible, right place, better than before | judgment |
| fetch | accepted picks | 3840/1920 px renders | file sizes and widths | code |
| encode | renders | plates 1920 px, hires 2880 px, no metadata | widths, bytes, no EXIF | code |
| credit | picks | photo-manifest.ts, hires-plates.ts | scene.test, verify | code |
| look | the build | screenshots at 390 and 1280 | judged by eye | judgment |

## Edges

- measure → gather (which places) → review → final look → fetch → encode → credit → look
- strip → encode: encode overwrites plates strip has cleaned, and writes no
  metadata itself (PIL saves none unless asked).
- credentials → gather: the AI plates it finds join the places to replace.

## Rules learned while running it

- Commons rate-limits this machine's shared address. Original files are
  refused for ten minutes at a time; standard thumbnail widths (500, 1920,
  3840) come through when asked one at a time with Retry-After honoured.
  The API hands out `thumb.wikimedia.org` links; the same path is served by
  `upload.wikimedia.org`.
- A plate's EXIF can hold the GPS position of the place. Strip metadata
  from every image the game serves.
