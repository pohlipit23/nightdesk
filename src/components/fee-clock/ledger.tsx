import { feeClockCopy as copy } from "../../../shared/last-free-minute/copy";

export interface Ink {
  /** The fee as the readout shows it. */
  text: string;
  /** The preview time the fee was stamped at. */
  when: string;
  mode: "stamp" | "lift";
  /** Changes with every stamp or lift, so the animation runs again. */
  n: number;
}

export interface FeeLedgerProps {
  opening: string;
  openingFee: string;
  ink: Ink | null;
}

/**
 * The clerk's ledger at Witching Hour: ruled paper with the opening entry written in, and the last fee rise
 * stamped over it in ink and brass, never in blood, because the stamped value is money. Scenery: the
 * readout says the same in type.
 */
export default function FeeLedger({ opening, openingFee, ink }: FeeLedgerProps) {
  return (
    <svg data-slot="fee-ledger" viewBox="0 0 400 80" aria-hidden="true" focusable="false">
      <rect data-part="paper" x="0" y="0" width="400" height="80" />
      {[30, 48, 66].map((y) => (
        <line key={y} data-part="rule" x1="0" y1={y} x2="400" y2={y} />
      ))}
      <line data-part="margin" x1="200" y1="0" x2="200" y2="80" />
      <text data-part="column" x="8" y="20">
        {copy.ledgerTime}
      </text>
      <text data-part="column" x="208" y="20">
        {copy.ledgerFee}
      </text>
      <text data-part="entry" x="8" y="44">
        {opening}
      </text>
      <text data-part="entry" x="208" y="44">
        {openingFee}
      </text>
      {ink !== null && (
        <g key={ink.n} data-part="ink" data-mode={ink.mode}>
          <g transform="translate(305 50) rotate(-7)">
            <rect data-part="stamp-edge" x="-90" y="-24" width="180" height="48" rx="3" />
            <rect data-part="stamp-rule" x="-84" y="-18" width="168" height="36" rx="2" />
            <text data-part="stamp-when" x="0" y="-5" textAnchor="middle">
              {ink.when}
            </text>
            <text data-part="stamp-fee" x="0" y="14" textAnchor="middle">
              {ink.text}
            </text>
          </g>
        </g>
      )}
    </svg>
  );
}
