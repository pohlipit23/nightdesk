import { DeskMark } from "../../components/blood/blood-marks";
import { Thumbprint } from "../../components/blood/thumbprint";
import { useFrightView } from "../../theme/fright";
import { paymentCopy } from "./copy";
import "./payment.css";

/**
 * The contract's foot (R07.9.1, amended 2026-11-22, ledger and payment layout): the guest's thumbprint, dried, with the
 * words that say it is the lead guest's, and beside it the night desk's countersignature, a line and the desk's own
 * mark. Decoration over a sheet whose figures stay in ink: nothing here carries money, a date or a term (R07.9.3). The
 * print and the mark are drawn once and still at reduced motion; at Lights On the same two lines of words stand with
 * neither drawn (R07.9.5). Nothing here is interactive and nothing says the stay is booked.
 */
export default function Countersign() {
  const { presentation, motion } = useFrightView();
  const drawn = presentation !== "plain";
  return (
    <section data-part="countersign" aria-label={paymentCopy.countersign.line}>
      <div data-part="signed">
        {drawn ? <Thumbprint part="signed-thumb" /> : null}
        <p data-part="signed-line">{paymentCopy.countersign.signed}</p>
      </div>
      <div data-part="desk">
        <p data-part="countersign-line">{paymentCopy.countersign.line}</p>
        {drawn ? <DeskMark motion={motion} /> : null}
      </div>
    </section>
  );
}
