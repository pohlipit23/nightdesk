import { formatMoney } from "../../../shared/money";
import type { PriceChange } from "../../../shared/schemas/stay";
import { differenceText, stayCopy } from "./stay-copy";
import "./stay.css";

const copy = stayCopy.price;

/**
 * Was, now and the difference with its direction (R06.7.1, R06.7.6), the mock's `.d-bill` rows. The old total is
 * struck through in type only; the word "Was" carries the meaning for screen readers.
 */
export function PriceFigures({
  change,
  compact = false,
  nowId,
}: {
  change: Pick<PriceChange, "previous" | "current">;
  compact?: boolean;
  /** Id for the new total, so "Accept new price" can be described by it. */
  nowId?: string;
}) {
  return (
    <dl data-slot="price-figures" data-compact={compact ? "" : undefined}>
      <div data-part="was">
        <dt>{copy.was}</dt>
        <dd>
          <s>{formatMoney(change.previous)}</s>
        </dd>
      </div>
      <div data-part="now" id={nowId}>
        <dt>{copy.now}</dt>
        <dd>{formatMoney(change.current)}</dd>
      </div>
      <div data-part="difference">
        <dt>{copy.difference}</dt>
        <dd>{differenceText(change.current, change.previous)}</dd>
      </div>
    </dl>
  );
}

export default PriceFigures;
