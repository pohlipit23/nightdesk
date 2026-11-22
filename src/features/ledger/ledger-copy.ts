// The ledger's words (design "Copy"), in the night staff's voice. None is built from a guest value.

export const ledgerCopy = {
  plate: { costume: "Sign the ledger", plain: "Guest details" },
  // The sheet's own heading (R07.8.1): the plain meaning stays beside it.
  sheet: { costume: "Terms of residence", plain: "Guest details" },
  intro: "Only the lead guest signs. Write the name as on the passport. The desk keeps these lines only for this booking.",
  loadingFields: "Fetching the ledger's lines",
  room: (n: number, name: string) => `Room ${n} - ${name}`,
  leadGuest: "Lead guest",
  leadPlain: "Also the booking contact",
  adult: (n: number) => `Adult ${n}`,
  child: (n: number, age: number) => `Child ${n}, age ${age}`,
  party: "Your party",
  /**
   * The words in an entry row's left column (amended 2026-11-22, ledger and payment layout): the name is the title, given
   * name and family name together, "Letters to" is the email the booking confirmation goes to, and each other guest the
   * lead guest signs for is a "With" line (R07.8.3): "With Adult 2".
   */
  rows: { name: "Name", email: "Letters to", with: "With" },
  partyNote: "The other guests need not write their names.",
  required: "required",
  choose: "Choose one",
  notGiven: "Not given",
  datePattern: "1990-04-21",
  /** Followed by datePattern, set apart so the example is never split. */
  dateHint: "Year, month and day, like",
  emailNotice: "Your booking confirmation will be sent to this address by the booking provider",
  continue: "Continue to payment",
  // The hold-to-sign control (R07.8.4 to R07.8.6): the visible word first, then the plain meaning (WCAG 2.5.3).
  sign: "Sign",
  signName: "Sign, continue to payment",
  // What stands beside the thumbprint; the hint under it stays the control's description (aria-describedby).
  signPrompt: "Press and hold your thumb here to sign and go to payment",
  signPromptTap: "Press your thumb here to sign and go to payment",
  signHint: "Hold to sign, or press Enter or Space",
  signHintTap: "Press to sign",
  pending: "Checking the price and the room",
  rejected: "The booking system did not accept these details. Check them and try again.",
  unasked: "The booking system did not accept this booking's details. Try again, or choose another room.",
  anotherRoom: "Choose another room",
  quietPrice: "The line went quiet. The price check did not finish - try again.",
  quietSave: "The line went quiet. The desk could not confirm the save - try again.",
  quietFields: "The line went quiet. The ledger's lines did not arrive - try again.",
  failed: "Something at the desk went wrong. That step did not finish - try again.",
  resave: "The booking system asked for these details again. Press Continue to payment to send them once more.",
  tryAgain: "Try again",
  mismatch: "The guests do not match this booking. Reload the page.",
} as const;
