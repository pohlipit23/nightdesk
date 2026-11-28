---
inclusion: always
---

# Night Desk - product

The full plan is in `docs/handoff/00-plan.md`. That file wins over this one if they disagree.

## What it is

Night Desk is a real, working hotel booking web app dressed as one corridor on the residential floor of a grand old hotel, at night, long after something went wrong on it. There are three scenes: the search door, the hall with one door per hotel, and the room door that is the hotel page. The night staff still do the talking. A guest searches live hotel inventory, picks a room, fills in guest details, pays by card and receives a real booking. (Amended 2026-11-25, payment spec: payment is in test mode. Stripe test mode replaces WowPay, and WowPay is dropped. The `PAYMENT_PROVIDER` var picks `none`, `test-balance` (no card, books at once from the partner's staging balance) or `stripe-test` (Stripe hosted Checkout in test mode, live when the owner supplies a test key). No real card is charged.)

- Hackathon: Kiroween 2026, Costume Contest category ("spooky design elements that enhance your app's function").
- Public URL: `https://nightdesk.09-09-09.com`.
- Submission deadline: Dec 4, 2026, 2:00 pm Pacific Time. The app must stay live and free to use until Jan 29, 2027.

## Audience

- Travellers who want to book a hotel and see the full price and cancellation terms before paying.
- Hackathon judges, who will try the live flow, read the repo and watch a video under 3 minutes.

## The one principle: the costume carries real data

Every costume mechanic is driven by a real field from the booking flow. If removing a mechanic would not lose information, it is not a mechanic.

- The marks raked into the search door are what the guest searched for: place, dates, guests and filters.
- The lamps down the hall are the search progress indicator, one lamp per door found.
- Each door in the hall is one hotel. Walking the hall is browsing the results. Filters are applied by the partner API, so a filtered search simply has fewer doors.
- The keys on the room door are the room offers. Each key is exactly one offer, beside its total raked into the wood. A total raked through is an offer that cannot be booked.
- The gashes in the room door are the photo viewport.
- The skeletons in the closet are the taxes and on-site fees.
- The curse clause is the cancellation timeline.
- The guest ledger is the guest details form, with columns required by the API.
- The brand lamp (a button on the dot of the i in "Night Desk") is the motion, sound and presentation preference (amended 2026-11-21, UI redesign): there are two levels, Lights On and Witching Hour, which is the default. Lights On is a plain presentation: a flat results list, typeset prices, whole ungraded photographs, no scenery, no blood. The control is hidden in plain sight and always reachable.

Every raked value also exists as plain text. (amended 2026-11-21, UI redesign) The costume of the redesigned scenes is data too: the light under the doors while the hall searches is the number of hotels that have answered, the planchette, moons and candles on the search door are the typed destination, the stay dates and the guests, and the blood in the ledger is what the guest typed. Money, dates and terms are never blood. The hall is one view of the results list; the flat list is the same data and is what keyboard and screen reader users operate.

Anything that carries no data is scenery (the figure at the end of the hall, stains, handprints, torn wallpaper). Scenery is set dressing for the house only. It is never interactive, never covers content, and is absent at Lights On. See `night-desk-design.md`.

The haunting never blocks, delays or fakes the booking. A guest in a hurry can complete the flow at least as fast as on a plain booking site.

## Must avoid

These would read as a copy of a prior winning entry, or break the tone:

- BnB-style parody names.
- A light-mode/dark-mode reveal as the concept.
- A flashlight cursor.
- Escape-room puzzles or any mini-game beside the booking.
- Jump scares, strobes, a red "RUN" flash, a skull favicon swap.
- (amended 2026-11-21, UI redesign) A signature, print or page-turn flourish that blocks, delays or fakes a step. The hold-to-sign thumb must sign at once from the keyboard, and every page turn is a cut at Lights On (amended 2026-11-22: the OS reduced-motion setting is ignored; Lights On is the way to stop the motion).
- Any gag where the UI blocks, traps or fakes the booking.
- "You can never check out" jokes, guests called "souls", prices shown as "your soul".
- Claiming a real named hotel is haunted. Any invented text about a place is labelled as fiction.
- Anything drawn into or over a hotel's own photograph, or anything invented added to a hotel's text.
- A count the data does not contain (rooms left, sold-out rooms).

Imagery and words follow different rules:

- Imagery may show blood, damage and a presence in the house: silhouettes, hands, marks and stains. It must avoid faces, wounds and detailed bodies. (amended 2026-11-21, UI redesign): blood may also be written, run and smeared as an interface material (the ledger entries, prints on the glass, a signed deed). It is never on a person, never a face, never over a hotel's photograph or text, and never the money, dates or terms.
- Words do not change register. The night staff voice stays dry and deadpan. Copy must avoid wounds on people, faces, threats to the guest, shouted horror text and anything about guests not leaving. See `copy-voice.md`. (amended 2026-11-21, UI redesign): copy may now name blood and make morgue-adjacent dry jokes about the house or the paperwork; "gore" is no longer a blanket ban.

## Scope

- Hotels only. One flow: search, results, property, rooms, guest details, payment, confirmation.
- English only. No user accounts.
- Any rate the partner returns can be booked, refundable or not (owner, 2026-11-21: staging books any rate). Only an expired offer is blocked; every key still shows its cancellation terms.

## Phases

| Phase | Dates | Contents |
|---|---|---|
| 1 | Nov 19 to Nov 26 | Everything up to and including the payment page. The Pay control is present but inactive. |
| 2 | Nov 27 to Dec 1 | Test payment (amended 2026-11-25, payment spec: Stripe test mode and the test-balance provider, not WowPay), booking saga, confirmation, night porter if time allows. (Amended 2026-11-26, owner: the Night Audit job, cancel and the partner API MCP server are dropped; staging bookings are not cancelled automatically.) The Deed of stay page and the confirmation email are designed and built beforehand (UI redesign, `.kiro/specs/ui-redesign/`) and only connected here (amended 2026-11-21, UI redesign). |
| Freeze | Dec 2 | No dependency upgrades. Record the demo video. |

Do not build phase 2 features during phase 1, but do not design phase 1 in a way that blocks them. The stay state machine must leave room for payment and booking states.

## Judging criteria (20% each)

1. Potential Impact - a real problem for a real audience. Ours: hidden fees and unreadable cancellation terms.
2. Technological Implementation - how thoroughly and skilfully Kiro is used (specs, steering, hooks, MCP, property-based tests).
3. Design - a complete, coherent product, not a proof of concept.
4. Innovation - how it differs from existing concepts.
5. Presentation - the video shows the flow working end to end.

## Evidence

Append one line to `docs/kiro-log.md` for every meaningful Kiro session. The write-up is built from that log.
