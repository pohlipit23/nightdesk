---
inclusion: always
---

# Night Desk - product

The full plan is in `docs/handoff/00-plan.md`. That file wins over this one if they disagree.

## What it is

Night Desk is a real, working hotel booking web app dressed as the front desk of a grand old hotel at night. A guest searches live hotel inventory, picks a room, fills in guest details, pays by card and receives a real booking.

- Hackathon: Kiroween 2026, Costume Contest category ("spooky design elements that enhance your app's function").
- Public URL: `https://nightdesk.06-06-06.com`.
- Submission deadline: Dec 4, 2026, 2:00 pm Pacific Time. The app must stay live and free to use until Jan 29, 2027.

## Audience

- Travellers who want to book a hotel and see the full price and cancellation terms before paying.
- Hackathon judges, who will try the live flow, read the repo and watch a video under 3 minutes.

## The one principle: the costume carries real data

Every spooky element is driven by a real field from the booking flow. If removing the theme would not lose information, the element does not belong.

- The VACANCY sign is the search progress indicator.
- The key rack is the list of room offers.
- The skeletons in the closet are the taxes and on-site fees.
- The curse clause is the cancellation timeline.
- The guest ledger is the guest details form, with columns required by the API.
- The fright dial is the motion and sound preference.

The haunting never blocks, delays or fakes the booking. A guest in a hurry can complete the flow at least as fast as on a plain booking site.

## Must avoid

These would read as a copy of a prior winning entry, or break the tone:

- BnB-style parody names.
- A light-mode/dark-mode reveal as the concept.
- A flashlight cursor.
- Escape-room puzzles or any mini-game beside the booking.
- Jump scares, strobes, a red "RUN" flash, a skull favicon swap.
- Any gag where the UI blocks, traps or fakes the booking.
- "You can never check out" jokes, guests called "souls", prices shown as "your soul".
- Claiming a real named hotel is haunted. Any invented text about a place is labelled as fiction.

## Scope

- Hotels only. One flow: search, results, property, rooms, guest details, payment, confirmation.
- English only. No user accounts.
- Refundable offers only.

## Phases

| Phase | Dates | Contents |
|---|---|---|
| 1 | Nov 19 to Nov 26 | Everything up to and including the payment page. The Pay control is present but inactive. |
| 2 | Nov 27 to Dec 1 | Card payment, booking saga, confirmation, Night Audit job, cancel, partner API MCP server, night porter if time allows. |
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
