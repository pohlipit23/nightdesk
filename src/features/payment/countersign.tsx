import { useEffect, useState, useSyncExternalStore } from "react";
import { BloodInk } from "../../components/blood/blood-ink";
import { DeskSeal } from "../../components/blood/desk-seal";
import { pageTurns } from "../../components/blood/page-turn";
import type { PageTurnStore } from "../../components/blood/page-turn";
import { GUEST_THUMB } from "../../components/blood/thumb-ridges";
import { Thumbprint } from "../../components/blood/thumbprint";
import { useFrightView } from "../../theme/fright";
import { paymentCopy } from "./copy";
import "./payment.css";

/** How long the lead guest's thumbprint imprints on the book before the night desk countersigns (ms). */
export const THUMB_IMPRINT_MS = 750;

export type CountersignStage = "waiting" | "thumb" | "countersigned";

export interface CountersignProps {
  /** The lead guest's name as entered in the ledger: shown with their thumbprint as the undersigned. */
  leadGuest?: string | null;
  /** Test seam over the shared page-turn store so the reveal waits until any 2.7 s interstitial clears. */
  turnStore?: PageTurnStore;
}

/**
 * The contract's foot (R07.9.1, redesigned Alt A): the lead guest's thumbprint paired with the guest's own name as the
 * undersigned, followed by an animated reveal of the night desk's countersignature ("Countersigned by the night desk",
 * scrawl, stamping wax seal, and slow blood drips) once the lead guest's thumbprint has finished pressing in. Waits for
 * any active page-turn cover to clear so the guest sees the sequence play out. Drawn still and immediate at Lights On
 * and reduced motion. Nothing here carries money, a date or a term (R07.9.3), and nothing says the stay is booked.
 */
export default function Countersign({ leadGuest = null, turnStore = pageTurns }: CountersignProps) {
  const { presentation, motion } = useFrightView();
  const drawn = presentation !== "plain";
  const animated = drawn && motion === "full";
  const activeTurn = useSyncExternalStore(turnStore.subscribe, turnStore.getSnapshot, turnStore.getSnapshot);
  const [phase, setPhase] = useState<"thumb" | "countersigned">(() => (animated ? "thumb" : "countersigned"));

  useEffect(() => {
    if (!animated) return;
    // Wait until any 2.7 s page-turn glass cover has lifted before starting the thumbprint → countersign sequence.
    if (activeTurn !== null) return;
    const handle = window.setTimeout(() => setPhase("countersigned"), THUMB_IMPRINT_MS);
    return () => window.clearTimeout(handle);
  }, [animated, activeTurn]);

  const stage: CountersignStage = !animated ? "countersigned" : activeTurn !== null ? "waiting" : phase;
  const guest = leadGuest?.trim() || null;

  return (
    <section data-part="countersign" data-stage={stage} aria-label={paymentCopy.countersign.line}>
      <div data-part="signed">
        {drawn ? (
          <span data-part="signed-print" aria-hidden="true">
            <Thumbprint part="signed-smudge" seed={GUEST_THUMB} />
            <Thumbprint part="signed-thumb" seed={GUEST_THUMB} />
          </span>
        ) : null}
        {guest !== null ? (
          <p data-part="signed-line">
            <span data-part="signed-role">{paymentCopy.countersign.undersigned}</span>
            <span className="sr-only">, {paymentCopy.countersign.signed.toLowerCase()}: </span>
            <span data-part="signed-name">{drawn ? <BloodInk>{guest}</BloodInk> : guest}</span>
          </p>
        ) : (
          <p data-part="signed-line">{paymentCopy.countersign.signed}</p>
        )}
      </div>
      <div data-part="desk" data-revealed={stage === "countersigned" ? "" : undefined}>
        <p data-part="countersign-line">{paymentCopy.countersign.line}</p>
        {drawn ? <DeskSeal stamp={animated} active={stage === "countersigned"} /> : null}
      </div>
    </section>
  );
}
