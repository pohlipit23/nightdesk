---
inclusion: auto
name: copy-voice
description: Voice and wording rules for all user-facing text in Night Desk - labels, buttons, headings, empty states, errors, loading text, accessible names and sound cue names. Use when writing or editing any string a guest will read or hear.
---

# Night Desk - copy voice

Imagery is governed by `night-desk-design.md` and words by this file. The house may now show blood and damage, but the words do not change register, and the bans here apply to words at every fright level. (amended 2026-11-21, UI redesign): words may now name blood and make the morgue-adjacent dry joke about the house or the paperwork. The register is unchanged: dry, exact, unbothered, never shouted. The gore ban is narrowed to "no wounds on people, no faces, no threats to the guest" (see "Banned").

(amended 2026-12-01, owner: the words may get scarier.) There are now two voices. The night staff below remain the voice of every label, button, heading, error, loading line, accessible name, and of all money, dates and terms. The house may also speak, in scares and scenery text at Witching Hour only: shouted horror text ("RUN", "HELP US", "DON'T LOOK"), capitals, exclamation marks, threats to the guest, and faces and wounds described. House text is part of a scare, so it never replaces a label or a plain meaning, never says the booking failed or was faked, and is absent at Lights On.

## Who is speaking

The night staff of a grand old hotel. They have worked this desk for a very long time. They are dry, courteous, exact, and slightly ominous. They never raise their voice, never joke at the guest's expense, and never get in the guest's way.

- Short sentences. Formal but warm: "Good evening.", "Very good.", "One moment."
- Understatement over drama. "The lift is a little slow tonight." not "THE SPIRITS ARE ANGRY!!!"
- No exclamation marks. No capitals for emphasis. No emoji.
- British hotel register is fine ("lift", "enquiry"), but amounts, dates and policies are stated plainly.
- (amended 2026-11-21, UI redesign) Blood and the morgue-adjacent dry joke are allowed, as an observation about the house, the glass or the paperwork, in the staff's own deadpan. Good: "Please sign in the usual way. It will dry." "Mind the glass. It was cleaned this evening." "The ledger is kept in a deep red. The desk finds it practical." The joke is never at the guest's expense, never about a person's body, wound or fate, and never carries money, dates or terms.

## Rule 1: plain meaning is always present

Every themed label keeps its plain meaning right beside it or in its accessible name. A guest who ignores the theme, or uses a screen reader, loses nothing.

| Visible text | Plain meaning shown or announced |
|---|---|
| "Skeletons in the closet" | Subtitle: "Taxes and fees" |
| "The curse clause" | Subheading: "Cancellation policy" |
| "Sign the ledger" | Subheading: "Guest details" |
| "Knock" | Accessible name: "Search hotels". The search door's one Button at `/` and in place over the hall alike (owner ruling 2026-11-22: one button in place, same as the search door; there is no "Walk the hall" Button) |
| "Knock again" (a notice in the hall, after a failed or stopped search) | Plain meaning: "Search again" |
| "Walk on" | Accessible name: "Next hotel" |
| "Step back" | Accessible name: "Previous hotel" |
| "Open the door" | Accessible name: "View this hotel" |
| "Nobody answers" | Text below: "No hotels found for these dates." |
| "Sign" (the ledger's Continue) (amended 2026-11-21, UI redesign) | Accessible name: "Sign, continue to payment" |
| "Terms of residence" (amended 2026-11-21, UI redesign) | Subheading: "Guest details" (on the payment page, amended 2026-11-22: "Your stay and its terms"; superseded there the same day, see the next row) |
| "The book of accounts" (the payment page's sheet, amended 2026-11-22, owner feedback) | Subheading: "Your stay and its price" |
| "Balance owing" (the payment page's total, amended 2026-11-22) | Beside it: "Total charged now"; the amount itself is plain |
| "Skip payment (demo)" (amended 2026-11-22, owner feedback) | Accessible name: "Skip payment (demo), show a demonstration confirmation"; its note says nothing is booked and nothing is charged. The Deed it shows is headed "Deed of stay" with "Booking confirmation, demonstration" and stamped "Demonstration - not a booking". |
| "Name", "Letters to", "With" (the contract sheet's rows, amended 2026-11-22) | Accessible names: "Name: Given name", "Letters to: Email address" (the row's words first, WCAG 2.5.3); "With Adult 2" reads as it shows. On the payment page the plain meanings "lead guest" and "contact email" follow in text for assistive technology. |
| "Lights on" and "Lights off" (the brand lamp) (amended 2026-11-21, UI redesign) | Accessible names: "Lights on, plain list, no motion" (amended 2026-11-22: Lights On is the documented way to stop the motion) and "Lights off, the hall" |

Money, dates, deadlines and policy terms are never themed. "Free cancellation until 28 Nov, 6:00 pm" stays exactly that.

## Rule 2: errors say what happened and what to do

Every error message has two parts: the fact, then the next step. The themed line is optional and comes first.

- Good: "The spirits are restless. Too many searches at once - try again in 8 seconds."
- Good: "That room has just been taken. Choose another key."
- Bad: "Something stirs in the dark." (no fact, no action)
- Bad: "You should not have done that." (blames the guest)

Validation messages name the field and the fix: "Email address - enter an address like name@example.com."

## Rule 3: never block, never fake

- No copy that pretends the booking failed, the page is trapped, or the guest cannot leave.
- No fake urgency. A countdown or "2 left" appears only when the data says so.
- Loading text states what is loading: "Checking the rooms" not "Summoning".

## Terms

| Term | Plain meaning | Notes |
|---|---|---|
| Night Desk | The app | Always two words, capitalised |
| The hall | The search results | A corridor with one door per hotel. Walking is browsing. The flat results list is the same data. |
| Door | One hotel in the results | The search door is the search form. The room door is the hotel page. |
| Lamps | Search progress | One lamp per door found. The progress bar is named "Search progress". |
| Keys | Room offers | Each key is exactly one offer. Keys hang on the room door beside their raked totals, grouped by room. There are no empty hooks. |
| Raked marks | Values drawn as claw marks: what the guest searched for, and each offer's total | Every raked value also exists as plain text. A total raked through is an offer that cannot be booked. Labels, errors and terms are never raked. |
| Closet, skeletons in the closet | Taxes and on-site fees | Total price is visible before opening |
| Curse clause | Cancellation policy | "Lifting the curse" means cancelling for free |
| Ledger | Guest details form | "Sign the ledger" |
| Ferryman | Payment and the wait for confirmation | Phase 2 |
| The lift (amended 2026-12-01, lift scare) | The wait for confirmation, Witching Hour only | Replaces the ferry crossing on the confirmation page. Its floor needle is the stay's state (Paying, Booking, G for confirmed, between floors when refused). Wordless apart from the dial; the notice says the state in words. The ride ends in a scare when the booking is confirmed. (amended 2026-12-01, owner): the lift fills the screen at Witching Hour and a small plate low on the car says the plain status ("Booking your room. This can take a few minutes. Nothing more to do."); a Pay press in this visit counts as the ride. |
| Deed of stay | Booking confirmation | Designed in the UI redesign (page and email, shown in `/gallery`); wired in phase 2 (amended 2026-11-21, UI redesign) |
| Night audit | Automatic clean-up job | Phase 2; a real hotel term |
| Night porter | The AI helper | Phase 2 |
| Brand lamp (amended 2026-11-21, UI redesign) | The Lights On or Witching Hour setting, a button on the dot of the i in "Night Desk" | Replaces the fright dial. Two levels: Lights On, Witching Hour. Dusk is removed. |
| Lights On | The plain presentation | A flat results list instead of the hall, typeset prices instead of raked marks, whole ungraded photographs, no scenery, no blood. The words are the same at every level. |

In code, use plain names (`RoomOfferList`, `PriceBreakdown`). Themed terms are for copy only.

## Banned

- "You can never check out" and any variant about guests not leaving.
- Guests called "souls". Prices shown as "your soul" or similar.
- BnB-style parody names.
- In the night staff voice: "RUN", "HELP US", "DON'T LOOK" and other shouted horror text. (amended 2026-12-01, owner): allowed in the house's voice at Witching Hour, see the top of this file.
- In the night staff voice: wounds on people, faces described, threats of any kind to the guest, and anything aimed at the guest. (amended 2026-11-21, UI redesign): replaces "Gore, death threats, or anything aimed at the guest". Blood as a thing in the house, and a dry joke about it, are allowed. (amended 2026-12-01, owner): allowed in the house's voice at Witching Hour.
- Any claim that a real named hotel is haunted. Invented text about a place is labelled "A tale from the night staff - fiction".
- References to existing films, books, games or characters.

## Sound cue names

Cues are named for their function. Each cue id stands for one function, and the guest is told the function, not the sound:

| Cue id | Function |
|---|---|
| `door-knock` | Search complete |
| `key-jingle` | Room selected |
| `pen-scratch` | Ledger field valid |
| `ambient-hall` | The ambient bed for the hall |
| `hand-slap` (amended 2026-11-21, UI redesign) | A print on the glass: a page turn |
| `thumb-press` (amended 2026-11-21, UI redesign) | The ledger is signed |
| `door-tap` (amended 2026-11-21, UI redesign) | A hotel has answered (one soft knock) |
| `roof-scrape` (amended 2026-12-01, lift scare) | Still waiting for the hotel (something scrapes across the lift's roof; first after 2 s (amended 2026-12-01, owner: was 8 s), then every 30 s, six times at most) |
| `lift-jolt` (amended 2026-12-01, lift scare) | Booking confirmed: the lift stops |
| `scream` (amended 2026-12-01, lift scare) | Booking confirmed: the scare at the gate (Witching Hour only) |
| `gate-rattle` (amended 2026-12-01, lift scare) | The Deed of stay is shown: the gate opens |

The coin cue for an accepted payment arrives in phase 2. Captions for cues use the plain meaning.
