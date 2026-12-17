# Checks: bug hunt

| round | bug | verdict | evidence |
| --- | --- | --- | --- |
| 1 | server rematch repeats places | CONFIRMED (probe 50/200 seeds) | room.test "never deals a place the room has just played": fails before, passes after (60 seeds) |
| 1 | guest seed 0: no roll call on rematch, stale best stamp | CONFIRMED | party2.mjs rematch: "roll call on the rematch: host true guest false" before, both true after |
| 1 | round places differ for players level on the round | CONFIRMED | party.test "share a round's place": [1,2,3,4,5] before, [1,1,3,3,3] after |
| 1 | host's relay lease taken by a guest after 2 min (room unrecoverable) | CONFIRMED | p2p.test + signaling.test + room-host.test: fail before, pass after; lease-takeover-e2e.mjs (see progress) |
| 1 | duel rematch_pending ghost: seat kept, Start dead | CONFIRMED | regressions.test "gives the seat back"; rematch-deadlock.mjs: "host left the lobby after Start: true, guest left the lobby: true" |
| 1 | mail in a reloading host's first poll dropped (guest's rematch lost) | CONFIRMED | rematch-during-reload.mjs: "host sees the request: true"; party2.mjs hostback still seats 1 (see progress for the two wrong fixes) |
| 1 | duel lobby never shows the host-gone notice | CONFIRMED | duel-lobby-host-gone.mjs: "told the host is gone: true" (was false) |
| 1 | ended party keeps the relay lease | CONFIRMED | signaling.test "gives the room up at once; a refresh keeps it" |
| 1 | match server: any socket can claim a rival's id | CONFIRMED | workers/match/test "cannot be claimed by naming a rival's public id": fails before, passes after |
| 1 | match server: lock lost on a dying socket never resent | CONFIRMED | ms/e2e-lost-lock.mts (see progress) |
| 1 | match server: no pong watchdog, dead link reads OPEN | CONFIRMED | ms/e2e-halfopen.mts (see progress) |
| 1 | match server: turned-away duel visitor never seated | CONFIRMED | workers/match/test "is seated in a duel once a seat is free": fails before, passes after |
| 1 | match server: names not sanitised | CONFIRMED | workers/match/test "are cleaned the way the peer-to-peer host cleans them" |
| 1 | party reveal card covers the HUD (Settings unreachable) | CONFIRMED | reveal-cover2.mjs 390x844 N=6: settingsReachable true for 6/6 (was 3/6), cardTop 84 |
| 1 | turned-away visitor never told the party ended | CONFIRMED | onlooker-hostgone.mjs: "onlooker told", text shows "Host ended the party." |
| 1 | party lobby: name changed in Settings discarded on Start | CONFIRMED | lobby-settings-name.mjs: stored after Start "NewName" (was "OldName") |
| 1 | splash: "+0 · 1st this round" | CONFIRMED | party.test "place a player on the round only when they scored on it" |
| 1 | party setup button's label hides the setup | CONFIRMED | setup-label.mjs: button "Change the game setup: South Africa × Netherlands · 5 places · 30s each" |
| 1 | guest stale best stamp (second report) | REFUTED (already fixed above) | verifier |
| 2 | leave on the deciding reveal crowns the loser | CONFIRMED, fixed | forfeit.test "keeps the result it decided" (points and health): fails before, passes after |
| 2 | pass and play never hands the phone back | CONFIRMED, fixed | hotseat.test (4 tests) fail before, pass after; probe reads "Pass the phone · Alice · New place. You go first" |
| 2 | Street View swap drops the pause | CONFIRMED, fixed | pause.test "keeps the pause when a Street View place is swapped": fails before, passes after |
| 2 | guest's photo goes black at the reveal | CONFIRMED, fixed | scene-check.mjs (two-browser duel): guest loading at reveal true before, false after; fit toggle and reduce-motion probes likewise |
| 2 | pass and play: cosmos ruler, photo and panorama open on player one's zoom | CONFIRMED, fixed | hs-cosmos.mjs, hs-photozoom.mjs: Bob opens whole / scale(1) after |
| 2 | two rooms under one code when the creator's phone sleeps | CONFIRMED, fixed | room-life.test (3 tests, real relay, mocked clock); creator-asleep.mjs: both pages show one host after, at +10 s and +30 s |
| 2 | reloading guest takes the room (duel and party, two reports) | CONFIRMED, fixed | p2p.test with a 130 s host nap; follow.test (3); guest-reload-notice-e2e.mjs and party-regress.mjs |
| 2 | a released room is reclaimed by the host who left | CONFIRMED, fixed | p2p.test "leaving for good stops the room's polling first"; signaling.test on the leaver's room-wide mail |
| 2 | duel guest stuck when the host leaves | CONFIRMED, fixed | room-life.test (4 tests); host-quits-mid-duel.mjs |
| 2 | free forfeit wins (guest leaves the lobby; Back after quitting) | CONFIRMED, fixed | room-life.test and match-record.test; guest-leaves-lobby.mjs and duel-back-free-win.mjs: no result recorded after |
| 2 | reload records the same match again | CONFIRMED, fixed | match-record.test (3 tests); host 1/1/400 stays 1/1/400 across 3 reloads |
| 2 | relay mail can be sent in another player's name | CONFIRMED, fixed | signaling.test: forged mail, broadcast, offer, goodbye, refresh and poll with another key or none all get 403; the SQL path checked with PGlite |
| 2 | pass and play credits player two's results to the owner | CONFIRMED, fixed | stats.test and match-record.test fail before, pass after |
| 2 | pass and play reveal shows only player two | CONFIRMED, fixed | verdict.test "pass and play reveal" (2); headline "BOB · TOUGH ONE" |
| 2 | pass the phone screen: keyboard and screen reader | CONFIRMED, fixed | handoff-keys-after.mjs: modal, focus on the dialog, the stage inert, one Enter does not skip it |
| 2 | solo title card ends while the player is away | CONFIRMED, fixed | hidden-intro.test.mjs and settings-intro.test.mjs fail before, pass after |
| 2 | forfeit results claim a points win | CONFIRMED, fixed | forfeit.test "a duel won by forfeit" (3); room.test forfeitBy |
| 2 (review) | guest's give-up timer split one duel into two results | CONFIRMED, fixed | host-frozen-verify.mjs (host frozen 160 s): before, the guest won by forfeit while the host won on points; after, one result on both screens (host 2–0, guest a loss) |
| 2 (review) | a lone host's goodbye erased by its own leave | CONFIRMED, fixed | signaling.test: a room-wide goodbye survives the drop (memory and SQL) |
| 2 (review) | pass and play: Street View not reset per seat | CONFIRMED, fixed | StreetViewScene keyed per seat; the Photo/Street View side resets on the seat change |
| 2 (review) | pass and play: player one's row under the fold on phones | CONFIRMED, fixed | verdict.test verdictFirstId; the other player's row leads in pass and play |
| 2 | gates | pass | 407 tests pass; typecheck, typecheck:worker, lint and build clean; smoke 9/9 |
