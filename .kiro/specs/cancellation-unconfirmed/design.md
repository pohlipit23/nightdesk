# Bugfix Design
## Root cause
`confirmedWindowEnd` in `shared/cancellation-timeline.ts` required `certainlyNotBefore(paid.from, end)` for every paid entry, and called the window contradicted when that failed. For two times of the same kind that is exact. For a mix (a zoned fee start against a deadline without an offset) `certainlyNotBefore` is true only when the start is at or after the deadline's latest reading (UTC-12). Staging sends an unzoned deadline equal to the zoned free entry's `to` at UTC+12, so the paid start always falls inside the deadline's 26-hour span of readings and the check always fails. "Not certainly after" was treated as "contradicted". See `bugfix.md` for the captured shapes.

## Fix
`shared/partner-time.ts` gains `certainlyBefore(a, b)`: every reading of `a` is before every reading of `b`. Same kind of time compares exactly (instants, or wall times with the fraction digits); a mix compares `a`'s latest reading with `b`'s earliest and is false on a tie. It is false when either cannot be read.

`shared/cancellation-timeline.ts`:
- `confirmedWindowEnd` is replaced by `windowFault(offer, end)`, which returns `"unreadable"` when the end cannot be read, `"contradicted"` when a paid entry has an unreadable start or `certainlyBefore(paid.from, end)`, else null.
- `freeWindowStatus` returns `{ kind: "unconfirmed", end, why }` with `why` one of `unreadable | contradicted | straddles` (`UnconfirmedWhy`). `straddles` is the old last line: readings that are neither certainly after nor certainly past now.
- `freeWindowEnd` uses the same `startsBefore` test for the paid-entry exclusion on the entry-derived path, so one rule decides both.
- `windowFaultNote(offer)` returns the plain line for the curse clause for `unreadable` and `contradicted`, from `offerTermsCopy.curseClause.unconfirmed`. It needs no clock. `straddles` needs one, and toTimeline has none, so that case has no line there; its free step already reads "(time zone not given)".
- `toTimeline` keeps the same steps. The Deed and its email still carry the same terms.

Copy, plain and unthemed (`.kiro/steering/copy-voice.md`; `KIRO-WORK-PACK.md` item 1 was not in the repo, so the wording is new and short):

| `why` | Key fob | Label | Curse clause line |
|---|---|---|---|
| unreadable | The free cancellation deadline could not be read | free cancellation deadline could not be read | The free cancellation deadline could not be read. Ask the hotel before you rely on it. |
| contradicted | The cancellation terms disagree about when free cancellation ends | cancellation terms disagree about when free cancellation ends | These terms disagree: a fee starts before the free cancellation deadline. Ask the hotel which applies. |
| straddles | The free cancellation deadline has no time zone, so it may have passed | free cancellation deadline has no time zone, so it may have passed | none (needs a clock) |

The fob and label live in `src/features/property/copy.ts` (`unconfirmedReason`, `labelPhrases.deadlineUnconfirmed(why)`, `blockedReasonText(reason, deadline, why)`). `OfferView` gains optional `unconfirmedWhy`, set by `toOfferView`. `CurseClause` takes an optional `note` and shows it as `<p data-part="unconfirmed">` above the steps; the room door and the payment page pass `windowFaultNote(offer)`.

## Behaviour change to confirm (owner)
On 2026-11-21 the rule was "a paid entry that may start before the deadline makes the window unconfirmed". For two zoned or two unzoned times "may" and "certainly" are the same thing, so nothing changes there. For a mix, "may" is true for almost every real offer, which is why the live site was all unconfirmed. After this fix a mix is a contradiction only when it is certain. The guest then sees "Free to cancel until 30 Dec 2026, 17:59 (time zone not given)" next to a fee step "From 30 Dec 2026, 05:59 UTC+00:00", which is honest about the missing zone but reads as 12 hours of overlap. A stronger fix would adopt the zoned free entry's `to` as the deadline when it falls inside the deadline's readings. That replaces a time the partner sent, against R05.5.5 and the `freeWindowEnd` rule, so it is left to the owner.

Also open: the partner's zone for unzoned times (OQ2). The data suggests UTC+12 for this staging inventory, which is not London's zone, so it may be a staging artefact.

## Tests
- Examples from the captured shape (`shared/cancellation-timeline.test.ts`): open shortly after the search, `straddles` with now inside the readings, `ended` after the latest reading, `contradicted` for a fee that starts a day earlier, and the two timeline lines.
- Reason examples for `unreadable`, `contradicted` (zoned pair and an unreadable fee start) and `straddles`.
- Property P05.19: for a generated deadline (unreadable, zoned or unzoned, `T` or space), up to three paid starts (zoned or unzoned, any offset from UTC-12 to UTC+14 in quarter hours) and a clock within four days either side, the status and `why` equal an independent oracle (same kind compares as written, a mix by interval). One example is the captured shape.
- `certainlyBefore` examples in `shared/partner-time.test.ts`.
- Copy and view: `offer-view.test.ts` (label per reason; P05.6 now says no paid entry certainly starts before the end), `rate-option.test.tsx` (fob per reason), `curse-clause.test.tsx` (note), `windowFaultNote` examples.
- The tests were written first. Against the old code, 10 tests in `shared/cancellation-timeline.test.ts` failed: the captured-shape examples for open, ended, straddles and contradicted, the reason examples, and P05.19 with the captured example.
