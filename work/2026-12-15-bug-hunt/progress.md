# Progress: bug hunt

- Baseline at ca473f2: `npm run verify -- --build` 337 pass, smoke 9/9 (run
  for the party-mode push, unchanged since).

## Round 1 (party engine, peer-to-peer flow, match server, party screens)

Nineteen reports, eighteen confirmed, one a duplicate. Each fix was checked
by re-running the reviewer's own probe, and by a test where one fits.

- **Lease takeover** (`lease-takeover-e2e.mjs`, host's relay quiet for
  125 s, then Start): host left the waiting room true, guest left the
  waiting room true, guest's notice empty. Before the fix the guest stayed
  in the lobby for good.
- **Rematch during the host's reload** (`rematch-during-reload.mjs`): "host
  sees the request: true". Two attempts were wrong before this held:
  1. Keeping early mail only once the page knew it was host: still false,
     because a render made this page the host while its room was still the
     empty lobby, and the message fell through to the seat check.
  2. Keeping all mail until the room was in place: fixed the probe and
     broke `party2.mjs hostback` ("host's room after Back is a fresh one
     (seated 3)", which passes on ca473f2). `hostback-trace.mjs` shows why:
     a guest's first hello goes to `*`, the relay keeps it for a minute, a
     Leave only drops mail addressed to the leaver, so the fresh room read
     the old hellos and seated both guests.
  The fix that held: no queue; the guest repeats the request every 2.5 s
  until the results are left. `hostback` passes again (seated 1).
- **Lost lock on the match server** (`ms/e2e-lost-lock.mts`, the first lock
  dropped on the wire): three seconds later the server shows Ann locked
  true; the reveal draws her guess. (Her +0 is the guess itself: the middle
  of the map, far from the answer on Hard.)
- **Half-open socket** (`ms/e2e-halfopen.mts`, 50 s of silence): the page
  gave up on the dead socket and no longer offers a Lock guess that would
  go nowhere.
- **Turned-away duel visitor** (`ms/e2e-duel-onlooker.mts`): after the
  rematch the server seats Cat and both screens are on round 1.
- Gates on the final code: `npm run verify -- --build` (352 tests, type
  checks, lint, build) and the smoke run (9 of 9) pass.
- Scenario run on the final code, peer to peer: rematch, late, lobbyleave,
  resultsgone, onlooker, hostback, away, duel3, invite: no failures. On the
  match server: onlooker, lobbyleave, rematch, duel3, late: no failures.
  A 4-player 5-round party reaches the results with no page errors.
- Two server-mode failures in that run were the test script, not the game,
  and the script now knows the transport: a server duel starts on its own
  (there is no Start button to press), and a party on the server outlives
  its host (with the host the second of three to leave, the one player left
  is shown the results as the winner and holds the room).
- Layout and accessibility (`party3.mjs`, 6 players, 320×568, 844×390,
  390 with reduced motion, 1280, axe on every screen) on ca473f2 and on the
  final code, both looks: the same two contrast warnings on both builds
  (the lock stamp's caption over a bright photo in Classic, a roll-call
  name at 320 in Mono). They depend on the photo and the moment sampled,
  so they are not from this round; they go to the UI work.

## Round 2 (online rooms, the relay, pass and play, solo)

Fifteen reports confirmed and fixed, then four more from the review of
those fixes. Each was checked by the reviewer's probe, and by a test where
one fits.

- **Frozen host in a duel** (`host-frozen-verify.mjs`, host page frozen
  160 s mid-match, then thawed): before the repair the guest's give-up
  timer ended the duel on its own, so the guest's screen said "Hosty left
  the match · Guesty wins by forfeit" while the host's said "Hosty won by
  2 points", and both stores counted a win. After it, the guest is told the
  host is away and keeps waiting; when the host comes back the match goes
  on, and both screens show the same result (host 2–0; host 1 played, 1
  won, 150 XP; guest 1 played, 0 won, 50 XP). Only a goodbye from the host
  ends a match now.
- One early run of that probe showed the guest's round counter go back to
  round 1 for a moment. It came while files in that tree were being edited
  under the dev server, and a second full run on the same code stayed on
  round 2 the whole time, so it is not counted as a fault of the fix.
- **Lone host's goodbye**: the leave sweep kept the host's own room-wide
  goodbye in memory and in SQL (signaling.test covers both).
- **Pass and play**: Street View is reset when the seat changes, and the
  reveal lists the other player's row first, so on a phone player one's
  distance is no longer under the card's fold.
- Gates on the final code: 407 tests pass; typecheck, worker typecheck,
  lint and build clean; smoke 9 of 9.
