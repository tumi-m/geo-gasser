# Checks: the UI wave (eight packages)

A design review named eight packages: four for the match (A1 reveal, A2 live
round, A3 opening and phone layout, A4 results) and four for home and menus
(B1 home hero, B2 home sections and loading, B3 rooms and menus, B4 settings,
pause, map picker and career). Each was built on its own branch, checked by
its builder in a browser in both looks, then the two branches were merged
onto `main`.

| requirement | verdict | evidence |
| --- | --- | --- |
| baseline: verify and smoke | pass | 358 tests pass; typecheck, lint and build clean; smoke 9/9 at `b18319a` |
| each package: typecheck, lint, tests, build | pass | every package's builder ran the full set before committing; the last of each lane ended at 407 tests (A) and 401 tests (B), all passing |
| each package: browser in both looks | pass | screenshots at 320x568, 390x844, 844x390 and 1280x800 in Classic and Mono, plus reduced motion; no horizontal overflow (measured against `visualViewport.width`) and no page errors |
| each package: accessibility | pass | axe (wcag2a, wcag2aa, wcag21aa) on each new screen and state: 0 violations after fixes (roll call contrast in Mono, the title route scroller, Leave hover contrast) |
| merge of the two lanes | pass | two conflicts, both mechanical: `src/lib/game/index.ts` (both lanes added exports, kept all) and the end of `classic.css` (lane B removed the old Party strip rules that lane A's appended block followed; the strip is gone from the markup, so the rules went too) |
| merged tree: verify and smoke | pass | 462 tests pass; typecheck, typecheck:worker, lint and build clean; smoke 9/9 |
| merged tree: the whole journey | pass | the picture tour (home, settings, career, duel and party lobbies, a solo match and a bot duel to the results, Country Streak) at 390x844 and 1280x800 in Classic and Mono: no page errors, no horizontal overflow, every screen looked at |
| a lost duel reads as a loss | fail, fixed | the tour lost a bot duel with a new best total and the results threw confetti and rays in the rival's colour over "Defeat". `resultFanfare` now gives none to a lost duel or party; five new tests |
| QR codes scan | pass, partly | decoded by an outside decoder (zxing-cpp) from the module grids and from browser screenshots at every size; not scanned with a real phone camera |
| native share of the picture card | not run | headless Chromium reports no file sharing; Save image, Copy text, the focus trap and Esc were tested |
| Explore swipe gestures | not built | optional in the brief and risky next to a live map; the Map button, the photo toggle, Esc and M cover the same moves |
| pass and play, by eye | not run | the capture scripts do not drive two players on one screen; its celebration rule has a unit test and it shares the bot duel's splash |
