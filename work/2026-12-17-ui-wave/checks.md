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
| pass and play, by eye | pass | after the merge with bug hunt round 2: the hand-off probe drove Alice and Bob on one phone (390x844). Tab stays in the "Pass the phone" dialog, the stage behind it is inert, one held Enter does not skip it, and the reveal lists Alice's row above Bob's ("BOB · TOUGH ONE") |
| merge with main (bug hunt round 2 and the photos) | pass | seven conflicts resolved by hand: both lesson lists and both release sections kept; `leave.test.ts` was added on both sides, so the round-2 forfeit tests moved to `forfeit.test.ts`; the new duel room card took round 2's host notice and leaves through `leaveTo`; the map keeps the hand-off guard (`inert` while the phone is passed) inside a `contents` wrapper so its frame is unchanged |
| merged tree: online room in the browser | pass | two players on the dev relay: the guest reads "Both players are here. Waiting for the host to start."; when the guest leaves, the host's seat frees at once and the lone host's "Play vs Grok instead" leaves the room for the bot |
| forfeit line under the duel face-off | fail, fixed | the new points-duel face-off printed "won by N points" and dropped round 2's forfeit note, so a guest whose host quit read a plain points win. `duelMarginLine` puts the forfeit first; forfeit.test covers it, and the probe now shows "Hosty left the match · Guesty wins by forfeit" at 390 |
| merged tree with main: verify, smoke, tour | pass | 517 tests pass; typecheck, typecheck:worker, lint and build clean; smoke 9/9; the picture tour at 390 and 1280 in both looks: 40 screens each, no overflow, no page errors |
| review: share picture says "won by" a points gap | fail, fixed | a forfeit, a health duel or a tie on points still printed "<winner> won by <gap>", once naming the player with 0 points the winner of a 5,000 margin. `duelOutcomeLine` words every duel result for the results screen and the picture; forfeit.test plays each case through the reducer |
| review: Explore button live behind the pass-the-phone cover | fail, fixed | on portrait phones the photo's Explore toggle sat outside the hand-off guard: Shift+Tab reached it and Space turned on Explore underneath. It is inert during the hand-off; handoff-leaks.mjs lists no live control outside the dialog at 390x844, 844x390 and 1280x800 in both looks (before: the Explore button at 390x844 in both) |
| merged tree: accessibility | pass | axe (wcag2a, wcag2aa, wcag21aa) at every tour stop, 390x844 and 1280x800, both looks: no violations on settled screens. Contrast hits only on frames caught mid-entrance (the home screen fading in, the scene switch under the title card), which the next frame of the same screen clears |
