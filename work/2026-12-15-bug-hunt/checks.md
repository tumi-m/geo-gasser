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
