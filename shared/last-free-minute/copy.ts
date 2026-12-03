// The words of the fee clock (`src/components/fee-clock/`). They live in `shared/` because the readout
// text is built by the pure clock model, and both the room door and the gallery show the one component.
// Voice: .kiro/steering/copy-voice.md. Money, dates and terms are never themed.
// (amended 2026-12-03, owner) The clock is read-only: no preview controls. It shows the last minute before
// the next fee change and strikes when the guest takes the key, which accepts the terms.
export const feeClockCopy = {
  /** The section heading, with its plain meaning beside it. */
  heading: "The last free minute",
  subheading: "When cancelling starts to cost",
  /** The label of the last minute when cancelling in it is free. */
  lastFree: "Last free minute",
  /** The label of the last minute when cancelling in it already costs something. */
  lastAtFee: "Last minute before the fee rises",
  /** The label of the fee from the change on. */
  feeFrom: (when: string): string => `Fee to cancel from ${when}`,
  /** The label of the fee when it does not change before check-in. */
  feeNow: "Fee to cancel",
  /** Shown when the fee never changes after now. */
  noChange: "The fee does not change before check-in.",
  unconfirmed: "The cancellation fee could not be confirmed for this time.",
  lessThan: (oneUnit: string): string => `Less than ${oneUnit}`,
  /** The ledger's rows (scenery, hidden from assistive technology). */
  ledgerUntil: (when: string): string => `Until ${when}`,
  ledgerFrom: (when: string): string => `From ${when}`,
  /** The stamp the clerk sets on the ledger when the key is taken (scenery). */
  stamp: "Accepted",
  /** A fee the terms do not confirm, short enough for a ledger row (scenery). */
  ledgerUnconfirmed: "Not confirmed",
} as const;
