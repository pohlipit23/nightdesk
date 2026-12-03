import { feeClockCopy as copy } from "../../../shared/last-free-minute/copy";

export interface LedgerRow {
  when: string;
  fee: string;
}

export interface FeeLedgerProps {
  rows: readonly LedgerRow[];
  /** Changes with every "Take this key" press; 0 while the key has not been taken, so nothing is stamped. */
  stamped: number;
}

/**
 * The clerk's ledger at Witching Hour: ruled paper with the terms written in, and "Accepted" stamped over
 * them in ink and brass, never in blood, when the guest takes the key. Scenery: the terms beside it say the
 * same in type.
 */
export default function FeeLedger({ rows, stamped }: FeeLedgerProps) {
  return (
    <svg data-slot="fee-ledger" viewBox="0 0 400 104" aria-hidden="true" focusable="false">
      <rect data-part="paper" x="0" y="0" width="400" height="104" />
      {[30, 54, 78].map((y) => (
        <line key={y} data-part="rule" x1="0" y1={y} x2="400" y2={y} />
      ))}
      <line data-part="margin" x1="240" y1="0" x2="240" y2="104" />
      {rows.slice(0, 2).map((row, i) => (
        <g key={row.when}>
          <text data-part="entry" x="8" y={24 + i * 24}>
            {row.when}
          </text>
          <text data-part="entry" x="248" y={24 + i * 24}>
            {row.fee}
          </text>
        </g>
      ))}
      {stamped > 0 && (
        <g key={stamped} data-part="ink" data-mode="stamp">
          <g transform="translate(300 80) rotate(-5)">
            <rect data-part="stamp-edge" x="-80" y="-20" width="160" height="40" rx="3" />
            <rect data-part="stamp-rule" x="-74" y="-14" width="148" height="28" rx="2" />
            <text data-part="stamp-fee" x="0" y="7" textAnchor="middle">
              {copy.stamp}
            </text>
          </g>
        </g>
      )}
    </svg>
  );
}
