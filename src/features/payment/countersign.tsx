import { DeskSeal } from "../../components/blood/desk-seal";
import { GUEST_THUMB } from "../../components/blood/thumb-ridges";
import { Thumbprint } from "../../components/blood/thumbprint";
import { useFrightView } from "../../theme/fright";
import { paymentCopy } from "./copy";
import "./payment.css";

/**
 * The contract's foot (R07.9.1, amended 2026-11-22, ledger and payment layout; sealed, amended 2026-11-22, owner
 * feedback): the guest's thumbprint as the ledger left it (the same thumb, dried, with the smudge where it rolled as it
 * lifted), with the words that say it is the lead guest's, and beside it the night desk's countersignature: a line, the
 * desk's scrawl with blood running slowly from it, and a wax seal. Decoration over a sheet whose figures stay in ink:
 * nothing here carries money, a date or a term (R07.9.3). Drawn once and still at reduced motion; at Lights On the same
 * two lines of words stand with nothing drawn (R07.9.5). Nothing here is interactive and nothing says the stay is booked.
 */
export default function Countersign() {
  const { presentation } = useFrightView();
  const drawn = presentation !== "plain";
  return (
    <section data-part="countersign" aria-label={paymentCopy.countersign.line}>
      <div data-part="signed">
        {drawn ? (
          <span data-part="signed-print" aria-hidden="true">
            <Thumbprint part="signed-smudge" seed={GUEST_THUMB} />
            <Thumbprint part="signed-thumb" seed={GUEST_THUMB} />
          </span>
        ) : null}
        <p data-part="signed-line">{paymentCopy.countersign.signed}</p>
      </div>
      <div data-part="desk">
        <p data-part="countersign-line">{paymentCopy.countersign.line}</p>
        {drawn ? <DeskSeal /> : null}
      </div>
    </section>
  );
}
