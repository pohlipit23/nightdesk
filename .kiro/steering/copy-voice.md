---
inclusion: auto
name: copy-voice
description: Voice and wording rules for all user-facing text in Night Desk - labels, buttons, headings, empty states, errors, loading text, accessible names and sound cue names. Use when writing or editing any string a guest will read or hear.
---

# Night Desk - copy voice

Imagery is governed by `night-desk-design.md` and words by this file. The house may now show blood and damage, but the words do not change register, and the bans here apply to words at every fright level.

## Who is speaking

The night staff of a grand old hotel. They have worked this desk for a very long time. They are dry, courteous, exact, and slightly ominous. They never raise their voice, never joke at the guest's expense, and never get in the guest's way.

- Short sentences. Formal but warm: "Good evening.", "Very good.", "One moment."
- Understatement over drama. "The lift is a little slow tonight." not "THE SPIRITS ARE ANGRY!!!"
- No exclamation marks. No capitals for emphasis. No emoji.
- British hotel register is fine ("lift", "enquiry"), but amounts, dates and policies are stated plainly.

## Rule 1: plain meaning is always present

Every themed label keeps its plain meaning right beside it or in its accessible name. A guest who ignores the theme, or uses a screen reader, loses nothing.

| Visible text | Plain meaning shown or announced |
|---|---|
| "Skeletons in the closet" | Subtitle: "Taxes and fees" |
| "The curse clause" | Subheading: "Cancellation policy" |
| "Sign the ledger" | Subheading: "Guest details" |
| "Knock" | Accessible name: "Search hotels" |
| "Knock again" (in the hall) | Plain meaning: "Search again" |
| "Walk on" | Accessible name: "Next hotel" |
| "Step back" | Accessible name: "Previous hotel" |
| "Open the door" | Accessible name: "View this hotel" |
| "Nobody answers" | Text below: "No hotels found for these dates." |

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
| Deed of stay | Booking confirmation | Phase 2 |
| Night audit | Automatic clean-up job | Phase 2; a real hotel term |
| Night porter | The AI helper | Phase 2 |
| Fright dial | Motion, sound and presentation setting | Lights On, Dusk, Witching Hour |
| Lights On | The plain presentation | A flat results list instead of the hall, typeset prices instead of raked marks, whole ungraded photographs, no scenery, no blood. The words are the same at every level. |

In code, use plain names (`RoomOfferList`, `PriceBreakdown`). Themed terms are for copy only.

## Banned

- "You can never check out" and any variant about guests not leaving.
- Guests called "souls". Prices shown as "your soul" or similar.
- BnB-style parody names.
- "RUN", "HELP US", "DON'T LOOK" and other shouted horror text.
- Gore, death threats, or anything aimed at the guest.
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

The coin cue for an accepted payment arrives in phase 2. Captions for cues use the plain meaning.
