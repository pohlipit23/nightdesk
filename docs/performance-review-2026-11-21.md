# Night Desk code review

Reviewed commit `65c3d8c4492429c3d8c51f42a27b3bb397fb48a5` on 21 November 2026. The review focused on search responsiveness, property navigation, and booking latency.

## Findings

### P2 · Reserving a room waits for optional hotel details

Stay creation revalidates the rate, waits for the property lookup, then requests the supplier hold. On a cache miss, a stalled property lookup can add 10 seconds before the hold request starts. The stay already supports missing hotel details. Give the property lookup a shorter deadline and keep the required offer revalidation in place.

[Stay creation](../worker/stay/stay-service.ts#L439) · [Partner timeout](../worker/partner/partner-client.ts#L322)

### P2 · A completed search can appear to fail

When the partner reports 100% progress and closes cleanly without a `done` frame, the Worker sends `partner_unavailable`. A local reproduction confirmed that the browser ends in an error state at 100% progress. This disables network pagination and can lead to an unnecessary repeat search. Let the browser complete the run on a clean close at full progress.

[Stream proxy](../worker/partner/stream.ts#L316) · [Browser completion logic](../src/features/search/use-hotel-search.ts#L281)

### P2 · Newly paged hotels inherit the original search's expiry

“Show more” records the new page's search ID, but opening a hotel pairs that ID with the original run's start time. After 15 minutes in the hall, a hotel fetched moments ago can immediately show expired offers. Carry each search ID and its start time together through pagination and navigation.

[Page IDs](../src/features/search/use-hotel-search.ts#L157) · [Hotel navigation](../src/features/search/use-open-door.ts#L47) · [Offer expiry](../src/features/property/use-offers.ts#L194)

### P3 · Moving through the hall reformats every revealed result

A change to the highlighted hotel rerenders the assistive list and rebuilds every option label and row. The price is formatted three times per hotel in that pass, and the work grows with every revealed page. Memoize each hotel option and reuse its formatted text while preserving keyboard navigation.

[Hotel list](../src/features/search/hotel-list.tsx#L76) · [Row formatting](../src/features/search/hotel-row.tsx#L42)

### P3 · A transient image request failure can strand the gallery

The viewer marks the current photo count as already paged before the request succeeds. After a timeout or network error, the count stays the same and the guest has no retry control for that error. Later photos stay inaccessible. Give a failed page an explicit retry while keeping the loaded photos visible.

[Photo pagination](../src/features/property/photo-viewer.tsx#L117) · [Gallery error handling](../src/features/property/index.tsx#L506)

### P3 · Muting the hall leaves four audio sources running

Once ambient sound starts, muting it or switching to Lights On lowers the gain while the sources keep running. A local mock confirmed all four stop when leaving the hall turns ambient playback off. Stop the sources after the mute fade and recreate them when sound resumes.

[Audio engine](../src/sound/engine.ts#L122)

## Verification and limits

- Read-only TypeScript checks passed for the app, Worker, and tooling.
- The existing build measured 182.6 KiB gzip for initial JavaScript and 8.6 KiB gzip for initial CSS, within the respective 200 KiB and 20 KiB budgets. The review used the existing build on disk.
- Browser timings, audio CPU usage, and live partner latency remain unverified. The current performance tests stub images and Turnstile and use the fastest walk and restore samples, so they can pass even when some interactions exceed budget. [Performance tests](../e2e/performance.spec.ts#L105)
- The review used a fixed commit and read-only checks in the shared checkout. HEAD stayed fixed, and the tracked-change inventory matched on repeated checks.
