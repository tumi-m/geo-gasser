# Working on Atlas Duel

How a change is planned, checked and handed over in this repo, whoever (or
whatever) makes it. The ideas are adapted from Andrej Karpathy's autoresearch
loop (github.com/karpathy/autoresearch) and a graph-workflow prompt by
@hanakoxbt: establish a baseline, change one thing, measure it against a fixed
check, keep what helps. The wording and the repo rules here are this
project's own.

## Done means

- `npm run verify -- --build` passes (tests, both type checks, lint, build).
- `npm run smoke` passes: the production build plays a whole match in a real
  browser.
- UI changes are looked at in a browser at phone (390 px) and desktop
  (1280 px) width.
- The task's `checks.md` has a row for every requirement, each with evidence.
- User-visible changes get a release note in `docs/release-YYYY-MM-DD.md`.
- Committed, pushed to `main`, and the Vercel deploy for that commit is green.

## 1. Baseline first

Run `npm run verify` before editing and record the result as the first rows of
the task's `checks.md`. A failure that was already there is recorded as
already there: not silently fixed inside an unrelated change, and not blamed
on it.

## 2. Split the work into nodes

Anything bigger than one sitting gets a folder `work/YYYY-MM-DD-slug/` with
`graph.md` (template: `docs/workflow/graph.md`). Write the graph and agree on
it before building.

- A node is one bounded job: one input, one output, one check.
- Split by what a node must read, not by folder.
- Draw an edge only where a node consumes another node's output. Nodes with
  no edge between them may run in parallel.
- Two nodes never edit the same file.
- Prefer fewer nodes when the results are comparable.

A small fix skips the graph and keeps only `checks.md`.

## 3. Code nodes

If a step has exactly one correct answer (counting places, deduping a deck,
sorting, comparing, checking quotas) it is code with a test, not judgment.
Examples already in the repo: `playableLocations()`, `planMatch()`,
`npm run locations:validate`, `scripts/verify.mjs`, `scripts/smoke.mjs`.
Judgment is for what code cannot decide: whether a photo shows the place, or
whether a screen reads well.

## 4. Gates

Every node's output passes a gate before it is merged. Evidence comes in
this order:

1. Deterministic checks: `npm run verify`, the node's own tests,
   `npm run smoke`.
2. The node's report: screenshots, measurements, axe results, file paths.
3. Judgment, last.

Verdicts are `pass`, `fail` or `unresolved`; unresolved stays visible in
`checks.md`. Never weaken a test, skip a check or loosen a threshold to get a
pass.

## 5. Return paths

- **Correction:** a failed gate sends the work back to the node that made
  it, with the reason, the evidence, and the scope "fix this node only". At
  most three attempts; after that, stop and report the blocker.
- **Learning:** when a result proves a rule, add it to *Lessons* below so the
  next change starts from it.

## 6. Boundaries

- Ask before bulk deletions, publishing somewhere new, or anything that
  spends money or uses a paid key.
- Work within the environment's network policy. Photo hosts may be
  unreachable from a cloud session; fetch scripts (`scripts/fetch-new-photos.mjs`)
  run where they are reachable.
- Keep a recoverable version (a commit) before a risky merge.
- Commits are authored as `Tumi <Tumeloxmalebo@gmail.com>`, with no
  co-author, generator or tool attribution lines. No assistant or tool names
  in code, docs or commit messages.
- Push to `main`.

## 7. Handoff

After each stage, update `progress.md` in the task folder (template:
`docs/workflow/progress.md`):

- **Graph:** nodes done, running and blocked.
- **Outputs:** exact paths to the current saved files.
- **Decisions:** what changed in `graph.md`, and why.
- **Open issues:** failures, uncertainties and blockers.
- **Next action:** the next ready node.

A new session reads `graph.md` and `progress.md` first and continues from the
recorded next action. Cloud sessions are thrown away, so commit the task
folder.

## Lessons

Rules this repo has already paid for:

- **Gates chain with `&&`, or run as `npm run verify`.** A gate chained with
  `;` once pushed failing tests.
- **Browser tests seed settings with `addInitScript`.** The home page saves
  default settings on load and overwrites a write made after navigation.
- **Failure state belongs to what failed.** Street View failure is keyed to
  the scene. A plain boolean outlived its place and swapped the next one
  before it had even tried to load.
- **Menus and the dealer read one pool** (`playableLocations`). Counting from
  a different list made the UI promise places a match could never deal.
- **Scroll reveals use a small fixed inset.** A percentage inset hid the last
  card on a short page for good.
- **A Mercator fit's centre is not its latitude midpoint.** Check map framing
  at the minimum zoom on the smallest panel.
- **Online, a guest's action that changes the host's screen is a request.**
  The host accepts it.
- **Photos are judged by eye before they are dealt.** File titles mislead:
  birds, plaques, guards and AI renders have all been filed as landmarks.
- **The clock waits for the scene.** The intro holds until the photo,
  panorama or Street View is on screen (8 s at most). Test slow loads by
  delaying `/locations/**`: a stub that answers at once hides the dark,
  empty scene a slow connection shows.
- **Report why Street View gave up.** A silent fallback looked like a broken
  game. The console now names the cause, and Google's own error names a
  refused key.
- **Test clicks where a person clicks, in the tallest layout.** A
  transparent header strip covered the Street View / Photo switch only in a
  duel, whose two-row score card makes the header taller. A solo test and a
  role-based click both missed it; `elementFromPoint` at the button's centre
  catches it.
- **A control that switches the scene never disappears; its unready side
  says why.** The Street View / Photo switch once cancelled the panorama
  search, so it was held back until a panorama was found. That left whole
  rounds without it: during the search, where there was no panorama, and on
  places with no photo. The search now runs once per place behind the
  photo, so the switch shows from the first second, Photo first, with
  Street View greyed and explained until it exists. A place with no photo
  shows its starting Street View frame, frozen, as its photo.
- **Temporary test hooks never reach a commit.** Remove them, and grep the
  diff before committing.
- **State set outside React goes in an attribute, not a class.** The scroll
  reveal added `is-in` with `classList`; React rewrote `className` when a
  map card was picked and the card faded out for good. React leaves
  attributes it does not render alone (`data-shown`).
- **When a role or element changes, grep the CSS for the old selector.**
  The phone tally's tighter rows targeted `[role=row]` long after the rows
  became `listitem`, and nothing failed.
- **Test landscape as a phone.** A desktop browser at 844×390 hovers and
  expands the map; a phone does not. Emulate touch (`isMobile`,
  `hasTouch`), and measure what sits over what. The final-seconds number
  and the duel card's second row were both hidden behind the map.
- **A celebration can depend on data that arrives one render late.** The
  results mount before the match's stats are recorded, so the confetti
  starts when its condition turns true, not from the first render's state.
- **Thresholds are shares of the maximum, and saved records carry a
  version.** Moving from 20,000 to 5,000 a round touched stars, streaks,
  share squares, map colours, moods and a solo win test, each written as a
  raw number. They now read `ROUND_MAX`. Saved bests from the old scale are
  set aside by `SCORING_VERSION`, not compared.
- **A design brief given "as a recommendation" is a cosmetic pass, not a
  redesign.** A supplied manifesto was applied as a whole-app restructure
  (new layouts, animations re-cut, the map's country colours removed); the
  user wanted the existing app with its colours and details refreshed. It
  was reverted. Keep layouts, motion and the map as they are unless a
  redesign is asked for, and show one screen before changing all of them.
- **When the accent changes hue, check every colour that doubles as an
  identity.** Player two used the Netherlands orange; an orange accent
  would have made both players orange. Player two got its own token.
- **A reduced-motion rule that swaps animation names must also set the
  iteration count.** Turning every animation into a fade kept infinite
  loops infinite, so idle avatars blinked forever.
- **There are two looks, and Mono is a skin.**
  - Classic (the default) is `src/themes/classic.css`.
  - Mono is `src/themes/mono.css`, loaded on top of Classic by
    `src/lib/theme.ts`. It changes how things look (tokens, square corners,
    the paper map, the black HUD) and never the layout or the motion.
  - Shared tokens and utilities live in `src/styles.css`. A new token needs
    a Classic value there and, if it differs, a Mono value on `:root` in
    `mono.css`.
  - Only cosmetic markup branches on `useMono()`: button style and
    labels. There are no quote marks in either look.
  - The map's colours are `MAP_PALETTES` in `src/lib/map/layers.ts`.
  - Check new screens in both looks.
- **A theme changes the look, never the journey.** The first Mono rebuilt
  the landing page and swapped the motion graphics (confetti, sparks, the
  compass intro) for austere stand-ins. The user wanted their app in other
  clothes.
- **Rebuild a competitor's feature from how it publicly plays, never from
  their code.** Asked to decompile a rival game's client, we declined and
  rebuilt health duels, movement rules and Country Streak from their public
  rules. Where public sources disagree on numbers, choose your own and
  write them down (`src/lib/game/rules.ts`, the work folder's graph).
- **Coarse country shapes need tolerance.** At 110 m a border town or a
  harbour can sit outside its own outline (Victoria Falls lands in
  Zimbabwe, Manhattan in the sea). Country Streak counts a pin within 25 km
  of the answer, and a pin at sea inside the country's box.
- **A rule that limits the player must reach every scene that takes input.**
  The movement rules first covered photos and Street View; the parked 3D
  scene could still orbit and walk until it was checked too.
- **Anything drawn on the guessing map reads as a hint.** Town dots were
  hidden while guessing but covered every reveal, so players learned where
  places sit, and the canvas stretched them into white blocks during the
  fly-to. The map draws no town markers; names show at the reveal only.
- **A dialog's key can reach the screen behind it after it closes.** The
  pause menu's Esc resumed the round, the resume rendered between
  listeners, and the match screen's own handler saw the same Esc and
  paused again. Screen-level key handlers skip `e.defaultPrevented`.
- **A pause hides the scene for its whole length.** The cover first
  belonged to the pause menu, so opening Settings from it showed the
  photo with the clock stopped. The cover now follows the paused state.
- **A gate piped through a filter passes whatever happens.** `npm run
  smoke | grep` reports grep's exit code, so a failing smoke was committed
  and pushed. Run the gates into a log, check their exit codes, then print
  the table.
- **A broad descendant selector reaches components added later.**
  `.splash-headline span` made every span in the splash inline-block: it
  stacked the stars once and bent the new scoreboard and stamps. Scope
  word rules to direct children (`> span`).
- **An overlay that takes time must hold the clock under it.** The duel
  face-off sits over the first round's title card, whose hold starts the
  round; the hold now waits for the face-off and restarts after it.
- **A celebration that grows is checked on the shortest screens.** The
  round-end moment fitted 390×844 but ran past the foot at 844×390 and
  320×568 once the scoreboard and stamps were added.
- **A message that every client repeats grows with the room.** Duels sent
  the whole match, round history included, on every change and every 2.5 s.
  At 20 players × 40 places that is past the relay's 256,000-character
  mail. Parties send the newest record and a heartbeat, a guest that is
  missing a record asks for the whole match, and party length is capped at
  ten places.
- **Code that assumes two players hides in helpers, not just in the seat
  cap.** "The opponent" (the first other seat), "both have asked", win
  flags, share text, round labels, the end sound and a whoosh "when the
  second player arrives" all needed a party answer. Make a duel-only value
  `undefined` in a party at its source, then follow every consumer.
- **A rule enforced in one transport must hold in the other.** Host-only
  start and continue lived in the match server's room rules while the
  peer-to-peer host dispatched straight to the reducer. Check both paths for
  every party rule (start, intro, continue, rematch, pins, leaving).
- **Anything that waits for "the host" needs a deadline.** A server room's
  title card waited for the host's intro; a host dropping during it froze
  the room for good. Parties now start the clock after 10 s on their own.
- **Who left must be fixed when the match ends.** Ranking leavers last by
  live connection state reshuffled the final table each time someone left
  the results. The result now writes an `out` flag per seat.
- **`overflow: hidden` on a page turns off sticky children.** The party
  room's sticky Start bar scrolled away with the roster until the page used
  `overflow: clip`.
- **A splash that takes keys must take them first.** The round splash's
  Enter also reached the match screen's Enter (continue) and skipped the
  host's reveal. The splash listens in the capture phase and marks every
  key it sees handled, the ones it ignores too (a held Enter, a double tap).
- **Test the screens with real names.** "Guest1" fitted everywhere;
  "Wilhelmina van der Merwe" widened the results page, cut the splash
  headline and covered pins on the map.
- **A goodbye has to silence the sender too.** Leaving sent `bye` and kept
  the page for 150 ms. The host's answer (seat removed) read on the leaver
  as "not seated yet", and its own hello sat it straight back down. Once a
  player has said goodbye, nothing from that page may announce them again.
- **"Seated" is not "present".** A party guest the host had marked gone
  came back, kept playing and was never waited for, because the client only
  re-announced when it had no seat at all. Check the seat's `connected` too.
- **A notice belongs on every screen of the flow.** "The host ended the
  party" showed only mid-round; guests in the waiting room or on the
  results waited forever. When a state can arise anywhere, show it
  anywhere.
- **A relay's mailbox outlives the page.** Mail waits up to a minute for
  its peer id, and the same id coming back reads it all again. A host who
  ended a party and pressed Back was handed the old guests' hellos. A
  deliberate goodbye now drops the leaver's mail; a refresh keeps it.
- **Both transports need the same way back in.** P2P re-announces a
  turned-away visitor when a seat frees; the match server seated people only
  when the socket opened. The server now seats such a visitor on `hello`.
- **A public id is not a credential.** The match server took a socket's
  identity from a `playerId` every snapshot lists: anyone with the room code
  could connect as a rival and lock or leave for them. The browser now keeps
  a secret key, and the id everyone sees is the server's hash of it.
- **A lease opens a room; it does not run one.** The relay's host lease
  lapses after two quiet minutes, and the first guest to poll inherited a
  room it could not run while everyone stopped listening to the host who
  could. Once a game knows its host it follows that host, and a peer that
  follows someone polls as a guest and is never given the room.
- **An outbox for a closed socket does not cover an open one that died.**
  A lock written to a socket whose link then dropped was lost, and the
  player sat on "Sending your guess" until the round scored nothing. An
  unconfirmed lock is now said again until the room shows it, and a ping the
  server never answers reconnects the socket.
- **Every client needs the key a screen is keyed on.** Guests never learn
  the seed, so anything keyed by it (the face-off, the record stamp) saw
  every match in a room as the same match. Clear per-match state on the
  match's own start and end.
- **A place is for someone who earned one.** Ties share a round's place, and
  a player who scored nothing on a round is not placed on it: "No points"
  above "1st this round" reads as a bug because it is one.
- **Say it again, do not save it up.** A one-off request (a rematch) was
  lost when the host's page was reloading. Keeping early mail for later
  looked like the fix and was a regression: the relay holds a minute of
  mail, so a host opening a fresh room read the last room's hellos and
  seated guests who had been told the party was over. Anything that matters
  is repeated until the room answers; mail read before the room exists is
  dropped.
- **Run every scenario before the push, not the ones near the change.** That
  regression passed the unit tests, the gates and the probe written for the
  fix. Only the full scenario run (a host pressing Back) caught it.
- **Test the words through the code that writes them.** A probe that copied
  the screen's sentence kept failing after the screen was fixed. Wording
  with a rule in it lives in a function the screen and the test both call.
- **A photo file can carry the answer.** EXIF holds the GPS position a photo
  was taken from, and Table Mountain's plate shipped with it. Every served
  JPEG has its EXIF, XMP and IPTC stripped (`scripts/strip-photo-metadata.mjs`,
  lossless; the fetch scripts strip on download), and
  `plate-metadata.test.ts` fails on one that still has them.
- **Read what an image says about itself.** Seven plates had passed a review
  by eye, but their content credentials (C2PA) named the model that
  generated them, and six were being dealt as photographs. The test now reads
  the credentials of every plate a photo round can open on. Strip camera
  data, never the credentials.
- **Test the rule, not the list behind it.** Four tests read the unfit-photo
  list directly, while the game asks `photoFit`, which lets a replacement
  photo lift a place off that list. They passed until the first replacement
  shipped, then failed on a place that was right to play. A test of a rule
  calls the function the game calls.
- **A reloaded page knows nothing until something tells it.** Who the host
  is, and whether this match was already recorded, live in sessionStorage
  too; otherwise the first request after a reload behaves like a stranger's.
- **Stop the loop before saying goodbye.** A goodbye sent while a poll timer
  is armed, or a poll is on the wire, can be undone by that poll.
- **On a guest's page, only a goodbye ends a match.** A guest that settled a
  duel by forfeit when its host went quiet gave one duel two winners once the
  host's phone woke. Silence earns a guest a notice and a way out, never a
  result. The host alone settles a duel, after the same wait (about two and a
  half minutes) that a guest gives its host.
- **Time a lock by when it was pressed.** Stamped on arrival, a guest's lock
  paid for the relay's poll and a frozen host tab. The guest says when, in the
  host's clock; the host keeps it inside the round (`lockTime` in sync.ts).
- **A first poll is not news.** Mail kept for a page that has gone can describe
  a match that has ended. A fresh page skips snapshots a few seconds old and
  asks the host for the room as it is now.
- **The first download is the home page alone.** Other screens are `lazyPage`s
  in app.tsx, and a route that has one names its `load`, so `navigate` can wait
  for it. A static import of a match file from the home page undoes that.
- **index.html draws the hero before the app does.** Move or reword the hero in
  home-screen.tsx or classic.css and `#home-shell` must follow, or it jumps.
  home-shell.test.ts checks the words and the photo, not the positions.
- **`null <= 5` is true.** A missed round's distance is Infinity on the host and
  null once it has crossed the wire as JSON. Check it is a number before
  comparing it.
- **A lazy file can be gone.** A release replaces the names an open tab knows.
  Load scenes through `sceneFile` (new-release.ts), never a bare `lazy(import)`.
- **Classic's colours reach Mono unless Mono says otherwise.** Mono is loaded
  over Classic, so a tint written into a Classic rule shows up on Mono's white
  page. Use a token, or scope the rule with `html:not(.theme-mono)`.
- **A peer id is not a credential.** Ids are listed in every poll, so the
  relay ties each id to the first secret it hears, for as long as anyone may
  still follow it.
- **Who holds the phone is not who owns the device.** In pass and play the
  active seat changes; anything per-device (stats, records, career) asks the
  owner's seat or records nothing.
- **One component shared by two seats is reset or keyed per seat.** The map,
  photo, panorama, Street View and cosmos ruler each carried player one's
  view to player two.
- **A key that opens a dialog is still being handled when it appears.**
  Focus the dialog, not its button, or the same Enter presses it.
- **A result stores its cause.** A forfeit looked like a player who left the
  results screen until `forfeitBy` was recorded where it happens.
- **Reduce motion removes a delayed entrance, it does not shorten it.** The
  global rule cuts durations to almost nothing but keeps delays, so a
  staggered item with backwards fill stays invisible through its delay.
  Staggered entrances get `animation: none` under reduced motion.
- **Mono loads after Classic with the same specificity.** A Classic media
  query that adjusts a shared component is silently undone by Mono's base
  rule. Use a stronger selector so the override holds in both looks.
- **Measure overflow against `visualViewport.width` on phones.** An
  overflowing child widens the layout viewport, so `scrollWidth -
  innerWidth` reads 0 while the page is visibly zoomed out.
- **A ticking number stays out of `aria-live`.** Keep the announced status
  and the seconds in separate spans, with the seconds `aria-hidden`.
- **A screen-wide key shortcut skips focused buttons.** Enter on any button
  also locked the guess until the shortcut checked the focus.
- **Hover tints need `@media (hover: hover)`.** Touch screens keep hover
  after a tap, and the tint sticks.
- **Hiding a control on one layout needs a way back on every variant.**
  Moving the Explore toggle onto the photo left cosmos rounds, which have no
  thumb bar, with no way back on phones until it was caught.
- **A celebration follows who won, not only what was beaten.** A personal
  best set while losing a duel threw the winner's confetti over "Defeat".
  The rule lives in `resultFanfare`, which the screen and its test share.
- **Read the previous best before the match is recorded,** or the results
  screen compares the run with itself.
- **A new layout for one case carries every line the old one could show.**
  The points duel's new face-off printed the margin and dropped the forfeit
  note that the shared branch still had, so a quitter's rival read a points
  win. Lines with a rule live in a function both branches call.
- **Check layout in the production build, not only on the dev server.** The
  minifier folds an individual `translate` into a `transform` in the same
  rule, and the later `transform` wins. The Play pill ran off screen only in
  the build. To centre a fixed box, use `left:0;right:0;margin-inline:auto`,
  or put the shift inside the `transform`.
- **A state class is global unless its rule names the screen.** A bare
  `.is-waiting` written for the rooms' Start button also restyled the map
  bar and the Street View button, which use the same class name. Scope a
  look rule to its screen (`.room-page .is-waiting`).
- **Leaflet never fires a marker's dragend when dragging is disabled
  mid-drag:** it unhooks the handler first. Undo whatever dragstart set on
  the pin in the same place that disables the drag.
- **A hidden map has no frame to keep.** Re-measuring a 0x0 Leaflet map
  moves its centre, so the view came back panned after Explore. Skip resize
  work while the box is folded away.
- **When rows can change order, colour them by player, not by index.** Pass
  and play put the rival's row first, and the winner wore the other player's
  colour.
- **A screen that can fail to load heals itself; it does not hand the player
  a Retry button.** A player saw a blank map with Retry map mid-round. The
  map now retries quietly on a fresh element, and reloads the page once
  only if the site answers and its files still fail. A `catch` that
  swallows the error also hides the cause, so log it.
- **Big type that must fit is measured, not estimated.** The round banner
  sized its words from a letter count. Wide letters and long names beat
  that estimate, and the old one-line banner showed "TOU…" on a laptop.
  `useFitLines` measures layout widths (the slam-in scale does not change
  them), refits when fonts arrive or the window resizes, and wraps instead
  of using an ellipsis.
