# Checks: retiring the old September branch

A leftover development branch on GitHub held 44 commits from September 2026
(newest 22 September). It shares no history with `main`, whose history was
rewritten and starts on 4 October with a first commit that already holds the
September work. Before deleting it, every commit was checked against `main`.

| requirement | verdict | evidence |
| --- | --- | --- |
| baseline: verify and smoke | pass | 357 tests pass; typecheck, typecheck:worker, lint, build clean; smoke 9/9, at 224fa8b before any change |
| every branch commit is in `main` or was replaced on purpose | pass | four readers took eleven commits each and judged each one against `main` with file and line evidence; a second reader tried to refute every verdict. All 44 upheld: 40 present, 4 replaced on purpose (the Esri tile proxy by bundled map data, the hand-made city list by the GeoNames town list, the first look-around viewer by the scene explorer, the first calm home screen by later home work) |
| files only on the branch | pass | `scene-viewer.tsx` (replaced by `scene-explorer.tsx`, imported by nothing on the branch tip), `gazetteer.ts` and its test (replaced by `src/lib/map/places.ts`, whose test repeats the old alias checks) |
| the replacement city search lost nothing a player needs | fail, fixed | nine real towns were missing: the town list drops a town whose centre lies outside the simplified province outlines, which loses harbour and border towns. A town within 3 km of its country's outline now joins the nearest province: Richards Bay, Mossel Bay, Hermanus, Plettenberg Bay, Saldanha, Ballito, Vlissingen, Borssele and Vaals are back, and the aliases "plet" and "flushing" work again. `places.test.ts` fails on the old list and passes on the new one |
| towns deliberately not added | pass | Giethoorn and Marken are below the Dutch size floor and Sandton and Franschhoek are not in the GeoNames town data; all four are answer places, and adding them by hand would single them out on the map |
