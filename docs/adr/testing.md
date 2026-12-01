# Regression coverage and test isolation

Status: accepted. These decisions were recovered from the working tree during the comment audit. The file headings identify the affected components.

## tests/audit-regressions.test.cjs

- Same 5ms polling cadence as before, with a deadline so a stalled bridge fails instead of hanging.

## tests/browser-extension.cjs

- Only this isolated test copy receives fixture-host access. The shipped manifest uses activeTab.
- A stand-in for yt-dlp: platform posts are served by the fixture video instead of downloading from the real site.
- A new CDP target can be inspected before its document exists.
- Observe a real MIME-only video request after arming this tab; no filename extension. A storage write alone does not arm the webRequest listener; the worker learns about armed tabs through rehydrateWatchedTabs (or the watch-media message). Exercise that path so the fixture matches real usage.
- This test host has no yt-dlp binary. Simulate the extractor finding no direct file for Reddit so those posts use the ordinary capture path.
- Fulfil only test documents at platform origins. No real social account/profile is opened.
- Alt + Right-click saves straight away, with no menu and no download. A real browser input event is used, so the page sees a trusted gesture.
- Drag and drop saves the dropped picture through the extension. Real drag events are used, so the page sees the gesture a person makes.

## tests/canvas-electron.cjs

- Disposable libraries and fixture server only. Clipboard calls are stubbed; the user's clipboard is untouched.
- Each gesture starts on empty board. The old offsets stepped only 55px, so the list gesture began inside the sticky note drawn just before it and the pointer landed on that note's text editor instead of the canvas. A 2x2 grid keeps every gesture clear of the items already placed.
- Large board: one tiny original referenced 10000 times. No duplicate file imports or autoplay.

## tests/capture-canvas-view-electron.cjs

- The library view is a paged catalogue. Reach that state the way the app does it: the smart view fills the catalogue, and returning to the library switches back to the paged catalogue.

## tests/capture-network-electron.cjs

- Exercise the production bridge with Electron net.fetch, not Node's different fetch implementation.
- A foreign HTTPS source reproduces the exact invalid-referrer failure from Twitter.

## tests/capture.test.cjs

- Keep the 5ms polling cadence, but never let a stalled job hang node:test.

## tests/extension-media.test.cjs

- Twitter always names a size in the address, so the upgrade must replace that name rather than look for a missing one.

## tests/infinite-canvas-electron.cjs

- With the side islands over the wall, the viewer backdrop must cover the whole window; otherwise the island margins expose moving wall items.

## tests/infinite-perf-electron.cjs

- Performance regression coverage for the virtualised infinite wall. The wall used to materialise every item nine times (45,000 DOM nodes for a 5,000-item library), which made wheel frames take ~100 ms and selection ~18 ms. These thresholds are deliberately generous enough for CI jitter but still fail hard if the wall stops virtualising or selection rescans the DOM.

## tests/invariants.test.cjs

- The band index is what keeps duplicate review fast. If this invariant breaks, real duplicates stop being found and nothing reports an error.

## tests/native-macos-electron.cjs

- 2. No accelerator is bound twice, or one of the two silently never fires.
- 6. A canvas board can still move its window: the toolbar is hidden in that view, so the board has to carry its own drag region, clear of the actions.
- With the sidebar visible it carries the window's drag band, so the board stays fully interactive.
- With the sidebar hidden the board is the only place left to grab.

## tests/navigation-canvas-electron.cjs

- The same patience as the canvas suite: a busy machine needs more than five seconds to open the editor.
- Switching views restores the saved scroll position asynchronously, so the value read straight after `loaded` can still be the pre-restore one. Wait for the position to stop moving before asserting on it.
- Re-entering edit mode by double-click puts the caret where the click landed, so collapse it to the end before typing. Otherwise the text is inserted at the click point and the "ends with" assertion is a coin flip.

## tests/perceptual-hash.test.cjs

- Every single-bit neighbour must share a band, and so must every pair that differs in six bits: eight bands of eight bits means seven differing bits are needed to empty the intersection.

## tests/preferences-electron.cjs

- The gallery pages its catalog, so the library total is tracked separately from the rendered page.

## tests/reliability-electron.cjs

- The library is snapshotted here, once the app has finished starting: the originals watcher moves a deleted file to Trash when it boots, and that is the app working as designed. The health check below must change nothing.

## tests/smoke-electron.cjs

- Synthetic metadata reuses one tiny managed image; only this isolated database is populated.
- Artwork-specific hover checks require an M4A fixture; the WAV fallback is covered below.

## tests/symbol-render.test.cjs

- The fallback must not be cached as a native render, or a later helper build would never be used.

## tests/traffic-light-electron.cjs

- trafficLightPosition is y=22 with a ~12px button, so its centre is y=28.
- Wide window: the sidebar occupies the traffic-light band, so the toolbar can keep its normal inset.
- Hiding the sidebar at any width hands the top-left corner to the toolbar; it has to start after the traffic lights.
- Narrow window: the sidebar is a drawer, so the same safe area applies.

## tests/ui-audit-electron.cjs

- One rule between the two stat groups; the Nearby colours section paints its own, so adding another divider here double-ruled the panel.
- Menu rows are contiguous within and between groups, so the pointer never travels over pixels that belong to no row. The highlight itself is inset.

## tests/update-signing.test.cjs

- The helper pins its own public key. Point its key loader at a temporary public key so the real verify function is exercised end to end without ever using the release private key.

## tests/updater.test.cjs

- The detached helper calls quit asynchronously; wait for the event instead of guessing a fixed delay (flaky under load).

## tests/workbench.test.cjs

- The .txt files are outside the fingerprint formats, so only real pictures are ever queued; a NULL fingerprint is pending work.

## Browser-executed test scripts

- Stub the Reddit extractor result so the post-discovery scenario can run without downloading video.
- Poll for selection after Show in Library loads the paged catalog.
- Measure the preview footer after its reveal settles. Image load alone can precede the final layout.

## Invariants and their domains

### Vertical gallery navigation

In masonry and waterfall layouts, `byId` holds the last placement for each ID. For every placement, `columnIndex` is the first offset of that ID in the placement's column. Induct on the number of placements. Appending to a column preserves the first offset of every ID already present. If the new ID is present, the builder retains its first offset. Otherwise the new placement is the first occurrence and its offset equals the previous column length. The last placement for an ID therefore provides the same offset as the old linear search, even for repeated IDs. Adding a navigation step to either offset gives the same destination or boundary fallback. Lookup takes constant time given constant-time map access. Justified layout still uses the nearest card center in the adjacent row.

The Node benchmark built both versions of each layout at 1,440 px using 10,000 unique IDs and cycling aspect ratios from 0.25 to 4.25. Each sample performed 20,000 downward lookups over the last 2,000 IDs and checked the sum of returned indices across versions. After two warm-up samples, the median of seven samples dropped from 535 to 0.34 ms in list mode, 149 to 0.36 ms in masonry, and 148 to 0.36 ms in waterfall. The timings cover neighbor lookup on a prebuilt layout.

### Gallery virtualization

For finite card geometry and nonnegative gaps, every column is ordered by both top and bottom edge. Each placement starts at or after the previous placement's bottom. This also holds for justified layouts because each column has at most one card per row and the next row starts after the previous row's tallest card. Binary search therefore locates the first eligible bottom edge. The subsequent walk stops just before the first ineligible top edge. Inclusive edge comparisons yield exactly the same indices as a linear scan of all placements, including cards touching either viewport boundary. Sorting by source index restores catalog order.

The former ratio guard accepted every positive finite ratio. At 900 px wide, two items with ratios `Number.MIN_VALUE` and `99999` gave masonry and waterfall an infinite total height and justified mode a zero-width first tile. The library accepts both ratios. The layout now falls back to a square whenever the reference width divided by the ratio exceeds `Number.MAX_SAFE_INTEGER`. The regression property also covers finite quotients above that limit.

### Spatial index membership

For finite canvas rectangles with nonnegative dimensions, bounded coordinates, and positive cell size, two closed rectangles that intersect share a grid cell. Take any shared point and floor its coordinates after division by the cell size. Monotonicity of floor places those cell coordinates within the inclusive range of both rectangles. The query visits that cell or includes the item through the large-item set. Candidate IDs are deduplicated and `intersects` removes false positives. Queries above the cell-count threshold use the same predicate on every item. Updating an ID removes its previous memberships before inserting its new ones, so the argument also holds after moves and removals.

### Duplicate fingerprint bands

The eight indexed bands partition a 64-bit fingerprint into disjoint bytes. If the Hamming distance is `d`, each changed band requires a differing bit of its own, so there are at most `d` changed bands and at least `8 − d` equal bands. At the default threshold of six, at least two bands match. The bound is tight whenever all changed bits are in distinct bands. The regression test enumerates all 256 subsets of the bands and checks a single-bit change at every offset.

The previous Workbench index missed both of these pairs. Both counterexamples were reproduced through `Workbench.duplicates` with SQLite fixtures and distinct file hashes.

- At threshold eight, `0000000000000000` and `0101010101010101` differ by eight bits and share zero exact bands.
- At threshold six, `0000000000000000` and `0100000000000000` differ by one bit and share seven bands. Inserting 400 decoys per shared band between the endpoints evicted the first asset from every shared bucket. Each decoy had `00` in its shared band and `ff` in all other bands, placing it outside the distance threshold of both endpoints.

Workbench now keeps one representative for each valid fingerprint and retains every representative in its exact byte buckets. For thresholds one through seven, two fingerprints within the threshold share at least one exact byte. For thresholds eight through twelve, at least one byte differs by at most one bit, since eight bytes with two or more differences each would imply a distance of at least sixteen. Looking up the exact byte and its eight one-bit variants therefore finds at least one shared bucket. The full Hamming-distance check removes false positives. Identical fingerprints have distance zero and the same distance to every third fingerprint, so connecting copies to their representative preserves connected components. Consequently the Workbench partition matches a brute-force partition of the eligible assets before dismissal, ranking, and display limits. Tests check all twelve thresholds and exercise saturated buckets containing distinct fingerprints.

The review query reads the member metadata it needs directly from `assets`. A regression test returns a single group of 33,000 members, beyond the limit of the former per-ID parameter list. In an isolated SQLite benchmark, the median of three complete calls on 2,000 rows went from 2,035 to 7 ms for identical fingerprints and from 67 to 53 ms for seeded varied fingerprints. Before and after results matched on both fixtures.

### Historical fixes exercised by properties

| Commit | Property |
| --- | --- |
| `70398ac` | The Twitter image upgrade preserves the path and other query parameters across file types and source sizes, and a second upgrade returns the same URL. |
| `fe86d1a` | Playlist, segment, and blob metadata cannot displace a downloadable video across structured-data and Open Graph inputs. |
| `a48534f` | Equivalent nested recipe section and line encodings preserve the order of the instruction leaves. |
| `b662c01` | Ordinary reads of cached bookmark previews make no requests across legacy extractor versions. A forced refresh upgrades the preview, and subsequent ordinary reads reuse it. |

These checks cover selected current behaviors. Release commits can combine several changes, and older commits include features later removed from the app, such as Notes. A complete historical bug-to-test inventory remains open.
