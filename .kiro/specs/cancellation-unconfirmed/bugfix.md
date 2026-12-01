# Bugfix Requirements Document
## Introduction
On the live site every rate on the room door says "The free cancellation deadline could not be confirmed" (seen 30 Nov 2026 on a London search). That is `blockedReasonText("deadline_passed", null)` in `src/features/property/copy.ts`, reached when `freeWindowStatus` in `shared/cancellation-timeline.ts` returns `unconfirmed`. A guest cannot tell a rate with a real free window from one without. Under property-and-key-rack requirements R05.3.2, R05.3.14 and R05.5.2.

## Evidence
Captured from the staging API on 2026-12-01 (03:06 UTC) with `node --env-file=.dev.vars` and a throwaway script outside the repo: places "london", a search 30 days out, one night, two adults, then the rooms of four hotels (16 rates). Only timestamps, fee amounts and flags were printed. No key, id or booking code was printed or saved. All 16 rates have `non_refundable` false and `free_cancellation` true, and all share one shape. Four examples:

| Rate | `free_cancellation_deadline` | `cancellations[0]` (`from_date` to `to_date`, amount) | `cancellations[1]` |
|---|---|---|---|
| 1 | `2026-12-30 17:59:59` | `2026-12-01T03:06:17.295945+00:00` to `2026-12-30T05:59:59+00:00`, 0 | `2026-12-30T05:59:59+00:00` to `2026-12-31T23:59:59+00:00`, 17926.4 |
| 5 | `2026-12-30 13:59:59` | `2026-12-01T03:06:31.746278+00:00` to `2026-12-30T01:59:59+00:00`, 0 | `2026-12-30T01:59:59+00:00` to `2026-12-31T23:59:59+00:00`, 19195.28 |
| 9 | `2026-12-30 13:59:59` | `2026-12-01T03:06:46.312691+00:00` to `2026-12-30T01:59:59+00:00`, 0 | `2026-12-30T01:59:59+00:00` to `2026-12-31T23:59:59+00:00`, 20443.69 |
| 13 | `2026-12-31 14:59:59` | `2026-12-01T03:07:00.749275+00:00` to `2026-12-31T02:59:59+00:00`, 0 | `2026-12-31T02:59:59+00:00` to `2026-12-31T23:59:59+00:00`, 30296.79 |

Shape: the deadline has a space between date and time and no offset. Every cancellation entry has `T`, microsecond fractions on the first start, and `+00:00`. The deadline is the free entry's `to` plus exactly 12 hours in all 16 rates, so it names the same instant as the paid entry's start when read at UTC+12. The partner does not say which zone the deadline is in.

## Cause
It is the second unconfirmed case: the terms are judged contradicted, and the comparison is too strict for a mix of zoned and unzoned times.
- `freeWindowEnd` returns the deadline (`2026-12-30 17:59:59`, unzoned) because it is not null.
- `confirmedWindowEnd` asks `certainlyNotBefore(paid.from, deadline)` for the paid entry (`2026-12-30T05:59:59+00:00`, zoned). For a mix, that is true only if the paid start is at or after the deadline's latest reading, UTC-12, which is 2026-12-31 05:59:59Z. The paid start is 24 hours earlier, so the answer is false and the window is `unconfirmed`, before the clock is looked at.
- The deadline's readings run from 2026-12-30 03:59:59Z (UTC+14) to 2026-12-31 05:59:59Z (UTC-12). The paid start lies inside that span. It is possibly before the deadline and possibly after it, which is not a contradiction.
- Any zoned paid entry that starts inside a 26-hour span around an unzoned deadline fails the check, and a free window that ends where the paid window begins always does. So every rate from this partner is unconfirmed.

The other two cases do not apply. The deadline is readable (`partnerInstantRange` is non-null). It does not straddle now: the earliest reading, 2026-12-30 03:59:59Z, is a month after the search time, so `certainlyAfter` holds.

## Bug Analysis
### Current Behavior (Defect)
1.1 WHEN a rate has an unzoned `freeCancellationDeadline` and a zoned paid entry that starts inside the deadline's readings, THEN `freeWindowStatus` returns `unconfirmed`, where the deadline is certainly in the future.
1.2 WHEN a key is unconfirmed, THEN its fob, label and the curse clause give one sentence, "could not be confirmed", for three different causes (unreadable, contradicted, straddles now), so the guest cannot tell what is wrong or what to do.
1.3 WHEN the free window is contradicted or unreadable, THEN the curse clause drops or shows the free step with no word about why.

### Expected Behavior (Correct)
2.1 WHEN the deadline is readable and no paid entry certainly starts before every reading of it, THEN `freeWindowStatus` SHALL compare the deadline with the clock: `open` when certainly after now, `ended` when certainly past, and `unconfirmed` with `why: "straddles"` only when its readings include now (R05.3.2, R05.5.2).
2.2 WHEN a paid entry certainly starts before every reading of the deadline, THEN the status SHALL be `unconfirmed` with `why: "contradicted"`, on both sides of the deadline. An unreadable fee start counts as contradicted.
2.3 WHEN the deadline cannot be read (blank included), THEN the status SHALL be `unconfirmed` with `why: "unreadable"`.
2.4 THE key's fob, the key's accessible label and the curse clause SHALL each give the reason in plain words that name what is wrong, never themed (copy-voice Rule 1, money, dates and terms stay plain) (R05.3.2, R05.3.14, R05.5.2).
2.5 Zoned against zoned and unzoned against unzoned SHALL compare exactly as before. Only a mix changes.

### Unchanged Behavior (Regression Prevention)
3.1 WHEN the deadline and the paid entry have the same kind of time and the paid entry starts before the deadline, THEN the status SHALL CONTINUE TO be `unconfirmed` (contradicted).
3.2 WHEN a deadline without an offset has readings that include now, THEN the key SHALL CONTINUE TO read as neither open nor ended.
3.3 Only an expired offer SHALL CONTINUE TO block a key (owner, 2026-11-21). Unconfirmed terms are information, never a block.
3.4 `toTimeline` SHALL CONTINUE TO give the same steps, so the Deed and its email carry the same terms text, and a deadline is still shown as sent with "(time zone not given)".
3.5 Dates, times and money in every line SHALL CONTINUE TO be typeset as the partner sent them (R05.5.5).
