# Progress: destination photos

## Graph

- **Done:** measure, strip, credentials (pushed together, with
  plate-metadata.test.ts); gather for 22 of 45 places; review and final look
  for those 22 (12 accepted, 10 sent to a deeper search); fetch, encode and
  credit for 11 of the accepted picks (Gouda's waits on pass 2).
- **Running:** gather pass 2 (deeper search for the 10, plus Gouda), then
  gather for the remaining 23 places.
- **Blocked:** nothing.

## Outputs

Working files live in a `commons/` folder in the working session's scratch
space, outside the repo, and are lost with the session:

- `metrics.tsv`: width, height, size, brightness, contrast, saturation and
  sharpness of every plate (`measure`).
- `cands/<id>.json`, `cands2/<id>.json`: candidates per place with title,
  author, licence and size; `thumbs/`: 500 px previews; `sheets/`: contact
  sheets; `decisions-1.json`: picks with reasons and challenges.
- `gather.mjs`, `sheets.py`, `review-wf.js`, `fetch_finals.mjs`,
  `encode.py`, `credit.py`: the steps.

The picks and their credits are committed with the photos
(photo-manifest.ts holds author, licence and source page for each).

## Decisions

- 45 places, not 63: the 25 benched plates, the 14 narrowest, and the
  softest and darkest. Portrait plates read well on phones and are left.
- Finals come from Commons' standard 3840 or 1920 px renders, not
  originals: originals are refused for ten minutes at a time.
- Plates 1920 px q82, hires 2880 px q78, only where the source is at least
  3300 px wide.
- Six more plates (loc_03, 05, 15, 17, 20, 21) are AI images by their own
  content credentials: benched now, queued for real photos. loc_56's AI
  still is only a fallback behind a real panorama: queued, not benched.

## Open issues

- Wildlife parks (Serengeti) have mostly animal close-ups on Commons.
- Pass 1 found nothing usable for God's Window, Mahikeng, Moses Mabhida
  Stadium, Pietermaritzburg City Hall, Hillbrow Tower, the Voortrekker
  Monument, Vilakazi Street, the Alkmaar Waag and Volendam harbour.
- Photo credits are stored per place but not shown in the game (only a
  general Wikimedia credit on the home page).

## 17 December

- 24 more places got real photographs (see checks.md). Six remain benched.
- Two problems seen in play and not yet on any list: FNB Stadium is shown
  from an aircraft, and the Sultan Ahmed Mosque is a 19th-century sepia
  print (its first search gave up on rate limits).
- The Lichttoren's pin sits in Strijp-S, about 1.4 km from the tower named
  in its title, which stands near the city centre. Settle the pin and the
  title together when its photo is replaced.

- The third search gave seven more real photographs (see checks.md). The
  Lichttoren's pin and title were settled with its photo. God's Window and
  Vilakazi Street remain benched.

## Next action

None open for the photos. God's Window and Vilakazi Street could return if
a good photograph of either appears on Commons.
