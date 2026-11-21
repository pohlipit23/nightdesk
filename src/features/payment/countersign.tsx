import BloodEcho from "../../components/blood/blood-echo";
import { useFrightView } from "../../theme/fright";
import { paymentCopy } from "./copy";
import "./payment.css";

export interface CountersignProps {
  /** The lead guest's name as the ledger holds it, or null when it holds none. */
  leadName: string | null;
}

/**
 * The contract's foot (R07.9.1): the lead guest's name as signed in the ledger, a rule, and the night desk's own mark
 * beside the line that says so. Decoration over a sheet whose figures stay in ink: nothing here carries money, a date
 * or a term (R07.9.3). Drawn once and still at reduced motion, absent at Lights On (R07.9.5). Nothing here is
 * interactive and nothing says the stay is booked.
 */
export default function Countersign({ leadName }: CountersignProps) {
  const { presentation, motion } = useFrightView();
  if (presentation === "plain") return null;
  return (
    <section data-part="countersign">
      <div data-part="signed" aria-hidden="true">
        {leadName !== null ? <BloodEcho value={leadName} variant="signature" casing="none" seed={11} /> : null}
        <span data-part="signing-rule" />
      </div>
      <p data-part="countersign-line">{paymentCopy.countersign.line}</p>
      <svg data-part="desk-mark" data-wet={motion === "full" ? "" : undefined} aria-hidden="true" focusable="false" viewBox="0 0 120 40" preserveAspectRatio="xMinYMid meet">
        <path d="M6 28C14 8 22 8 24 22S34 36 40 18 52 6 58 22s10 12 18-6 18-4 22 6" />
        <path d="M10 34c22-4 60-3 98-8" />
      </svg>
    </section>
  );
}
