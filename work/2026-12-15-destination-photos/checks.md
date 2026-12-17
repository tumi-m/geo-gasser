# Checks: destination photos

| requirement | verdict | evidence |
| --- | --- | --- |
| baseline: tests | pass | 352 pass, 0 fail, at 825ce5f before any change |
| baseline: typecheck, typecheck:worker, lint | pass | clean, at 825ce5f |
| no served image carries EXIF, XMP or IPTC | pass | APP1/APP13 removed losslessly from 8 files: 7 plates and the globe texture (a Photoshop IPTC block). loc_01 held the camera position, 33°48′37″S 18°28′06″E at Bloubergstrand, 17.7 km from the answer. Every jpg under public/ still decodes |
| a test guards it | pass | plate-metadata.test.ts fails on the untouched tree listing the 8 files and passes after `node scripts/strip-photo-metadata.mjs`. It also checks every file's header reads as a JPEG to its first scan, and searches whole files for the EXIF, XMP and Photoshop signatures |
| stripping does not turn any photo | pass | the 8 files' EXIF Orientation was 1 or absent before stripping |
| content credentials (C2PA, APP11) are kept | pass | the script strips APP1 and APP13 only; the 29 files with credentials keep them (COM blocks in 4 files hold only encoder names) |
| no photo round opens on an AI-generated image | pass | 23 plates' credentials name xAI Grok Imagine as the maker (digitalSourceType trainedAlgorithmicMedia). 16 were already benched; the test failed listing loc_03, 05, 15, 17, 20 and 21, which were dealt as photos, and passes once they are benched. loc_56 opens on its real 360° panorama; its AI still is a fallback and is queued for replacement |
| downloads arrive clean | pass | fetch-new-photos.mjs and fetch-scenes.mjs pass every download through stripMetadata |
| independent review | pass | two reviewers, each finding challenged by a third. Fixed: over-broad wording, a percent-encoded test path, fetch scripts re-adding metadata, header walk hardened for fill bytes and standalone markers (refuted as unreachable today, fixed anyway), checks wording. Found the AI plates above |
| 11 benched places return as real photos | pass | Addo, Hluhluwe, Uluru, Boulders Beach, Chapman's Peak, Assen, Prague Castle, Edinburgh Castle, Magere Brug, Grote Kerk Breda and the John Frost Bridge: each pick chosen by a review, challenged by a second reader and looked at by me in before/after sheets. Plates 1920 px; hires companions 2880 px for all 11 |
| each has a credit | pass | photo-manifest.ts PHOTO_EXTRAS: author, licence (CC BY or CC BY-SA) and Commons page for all 11 |
| a replaced plate lifts the place off the unfit list | pass | photoFit reads the new source. Four tests read the raw unfit list and failed on loc_47 and Assen; they now read the places still unfit, and a new test checks the 11 are dealt as photos. 357 pass |
| the new files carry no camera data | pass | `node scripts/strip-photo-metadata.mjs` changes 0 of 163 files; plate-metadata.test.ts passes |
| they frame well in a round | pass | cover crops of all 11 at 390x844 and 1280x800; Edinburgh Castle and Chapman's Peak opened in real rounds at both sizes. No photo shows the place's name |
| 24 more places get real photographs (17 December) | pass | 29 newly searched places and the 11 from the deeper search were reviewed in batches; a second reader challenged every pick and upheld 39 of 40. The one dispute (Cape Point) went to the challenger: the old plate is a 1167 px scan of a printed postcard. I compared all 24 picks with the current plates by eye before encoding |
| the 24 replace weak or unfit plates | pass | 14 were benched: 7 from the new search (Sandton City, the Donkin Reserve, the Erasmusbrug, the Grote Markt in Groningen, the Koppelpoort, Muiderslot, the Oldehove) and 7 from the deeper one (the Serengeti, Moses Mabhida Stadium, Pietermaritzburg City Hall, Hillbrow Tower, the Voortrekker Monument, the Alkmaar Waag, Volendam harbour). The other 10 were night shots, aerials, low-resolution scans or a station board reading "UPINGTON" |
| none of the new originals is AI-generated | pass | no original carries C2PA credentials or `trainedAlgorithmicMedia`; re-encoding drops any credentials, so this is checked before encoding |
| each has a credit | pass | PHOTO_EXTRAS: author, licence and Commons page for all 24 |
| a test that counted the benched list | fail, fixed | "deals them in Street View" expected at least 15 benched places; 6 remain. It now checks that every benched place is dealt in Street View |
| gates | pass | 358 tests pass; typecheck, typecheck:worker, lint and build clean; smoke 9/9; `strip-photo-metadata.mjs` changes 0 of 186 files |
| they frame well in a round | pass | Cape Point, the Statue of Liberty, Moses Mabhida Stadium and the Alkmaar Waag opened in real rounds at 390x844 and 1280x800 |
| still benched | open | North Beach, the Lichttoren, God's Window, Mahikeng, Vilakazi Street and the Gouda Markt (nothing usable in two searches; a third, targeted search is running). They still play in Street View |
