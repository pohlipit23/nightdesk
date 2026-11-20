// The words of the payment page. Voice: .kiro/steering/copy-voice.md (the night staff: dry, exact, unbothered).
// Money, dates and terms are never themed; the closet and the curse clause bring their own words from
// shared/offer-terms.ts.

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const paymentCopy = {
  /** The page heading: the costume line on the plate, then its plain meaning (copy-voice Rule 1). */
  plate: { costume: "Pay the ferryman", plain: "Payment" },
  pageName: "Payment",
  stay: {
    heading: "Your stay",
    sub: "Hotel, dates and rooms",
    /** Shown in place of the name when the hotel's content could not be read at create (R06.10.6). */
    nameUnavailable: "Hotel name could not be loaded",
    datesLabel: "Dates",
    /** "12 Dec 2026 to 14 Dec 2026, 2 nights" */
    dates: (checkIn: string, checkOut: string, nights: number): string =>
      `${checkIn} to ${checkOut}, ${plural(nights, "night", "nights")}`,
    partyLabel: "Guests",
    /** "1 room, 2 adults", "2 rooms, 3 adults, 1 child" */
    party: (rooms: number, adults: number, children: number): string =>
      [plural(rooms, "room", "rooms"), plural(adults, "adult", "adults"), ...(children > 0 ? [plural(children, "child", "children")] : [])].join(", "),
    /** "Room 1" */
    roomLabel: (n: number): string => `Room ${n}`,
    /** "Garden Twin, Room only" */
    room: (name: string, board: string | null): string => (board ? `${name}, ${board}` : name),
    /** A room the provider sent without a name. */
    unnamedRoom: "Room",
  },
  total: {
    label: "Total charged now",
    /** "USD 243 average per night, 2 nights" */
    perNight: (amount: string, nights: number): string => `${amount} average per night, ${plural(nights, "night", "nights")}`,
  },
  guests: {
    heading: "Guests",
    sub: "As entered in the ledger",
    lead: "Lead guest",
    email: "Contact email",
    /** A value the ledger did not hold. Phase 1 reaches payment only with both saved, so this is a safeguard. */
    missing: "Not recorded",
  },
  change: {
    toggle: "Change guest details",
    locked: "Guest details are locked once the price has been checked.",
    how: "To change them, start again with this hotel; this hold will lapse on its own.",
    restart: "Start again with this hotel",
  },
  pay: {
    heading: "The fare",
    sub: "What this stay costs",
    totalLabel: "Total",
    text: "Pay the ferryman",
    /**
     * The accessible name: the visible costume words first, then the plain meaning, so a speech user can say what
     * they see (WCAG 2.5.3, the coordinator rule for costume controls): "Pay the ferryman, pay USD 486 and book".
     */
    name: (total: string): string => `Pay the ferryman, pay ${total} and book`,
    /** For the agent bridge: what pressing it would do once payment opens. */
    agentConfirm: "Charges the card and books the room",
    /** Under the inactive control (R06.8.4): what is true, then why. */
    unavailable: "The ferryman takes no fares yet. Card payment opens in the next release. Nothing is charged and nothing is booked.",
    /** While a price change waits for an answer (R06.7.2). */
    blocked: "Accept the new price or choose another room first",
    /** Phase 2: the provider could not start checkout. */
    failed: "Payment could not start. Nothing was charged. Try again.",
  },
  gate: {
    loading: "Finding your stay",
    notFound: { costume: "No such door on this floor", plain: "Not found", back: "Back to the front desk" },
    expired: { costume: "The hold has lapsed", plain: "Your room is no longer held" },
    roomUnavailable: { costume: "This room slipped away", plain: "The room is no longer available" },
    holdFailed: { costume: "This room slipped away", plain: "The room could not be held" },
    searchAgain: "Search again",
    price: {
      costume: "The price has shifted",
      plain: "The price changed since you chose this room",
      /** "Was USD 486, now USD 510." */
      line: (was: string, now: string): string => `Was ${was}, now ${now}.`,
      accept: "Accept new price",
      failed: "The answer did not reach the desk. Nothing has changed. Try again.",
      another: "Choose another room",
    },
    failed: { costume: "Something at the desk went wrong", plain: "The stay could not be read. Try again.", retry: "Try again" },
  },
} as const;
