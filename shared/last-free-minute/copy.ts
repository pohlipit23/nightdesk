// The words of the fee clock (`src/components/fee-clock/`). They live in `shared/` because the readout
// text is built by the pure clock model, and both the room door and the gallery show the one component.
// Voice: .kiro/steering/copy-voice.md. Money, dates and terms are never themed.
export const feeClockCopy = {
  /** The section heading, with its plain meaning beside it. */
  heading: "The last free minute",
  subheading: "What cancelling would cost at a chosen time",
  previewTime: "Preview time",
  cancellationFee: "Cancellation fee",
  beforeDeadline: "Before deadline",
  atDeadline: "At deadline",
  previousDeadline: "Previous deadline",
  nextDeadline: "Next deadline",
  /** Shown beside the deadline controls when the fee never changes. */
  noDeadline: "The fee does not change before check-in. There is no deadline to show.",
  firstDeadline: "This is the first fee change.",
  lastDeadline: "This is the last fee change.",
  /** Which deadline the two buttons point at, when there is more than one. */
  deadlineOf: (n: number, count: number, when: string): string => `Deadline ${n} of ${count}: ${when}`,
  deadline: (when: string): string => `Deadline: ${when}`,
  unconfirmed: "The cancellation fee could not be confirmed for this time.",
  lessThan: (oneUnit: string): string => `Less than ${oneUnit}`,
  /** The polite announcement after a control settles the preview. */
  announce: (when: string, fee: string): string => `Preview time ${when}. Cancellation fee ${fee}`,
  /** A short note that the preview books, holds and changes nothing. */
  /** The ledger's column heads (scenery, hidden from assistive technology). */
  ledgerTime: "Time",
  ledgerFee: "Fee to cancel",
  readOnly: "A preview only. Nothing is booked, held or changed.",
} as const;
