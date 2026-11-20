// The /payment/:stayId route (task 8.4): the payment page inside the stay gate. The gate brings the loading and not
// found notices, the price shift dialog and banner, the lapse page at `expiresAt` on the guest's clock, the error
// notices with their countdown, and the redirect with `replace` for a stay that belongs in the ledger (R06.3.5).
// Nothing about the stay is kept outside React state.
import { useEffect, useRef } from "react";
import { useParams } from "react-router";
import { Button } from "../../components/button";
import { StayGate, type StayGateApi, type StayGateDeps } from "../../components/stay/stay-gate";
import { stayCopy } from "../../components/stay/stay-copy";
import type { StayView } from "../../../shared/schemas/stay";
import PaymentPage from "./payment-page";
import type { PaymentPageProps } from "./payment-page";

export interface PaymentRouteProps {
  stayId: string;
  /** Test seams for the stay gate (the stay hook and the price answer) and the page. */
  deps?: StayGateDeps;
  page?: Omit<PaymentPageProps, "view" | "blocked">;
}

/**
 * The gate sends every payment-side state here. Phase 1 only shows a stay waiting for payment (or one whose changed
 * price resumes to it, under the dialog); the phase 2 states get their own pages then. Until those exist, such a
 * stay gets the plain failure with a fresh read, never a Pay control.
 */
function payable(view: StayView): boolean {
  return view.state === "ready_for_payment" || (view.state === "price_changed" && view.priceChange?.resumeTo === "ready_for_payment");
}

function NotPayable({ gate }: { gate: StayGateApi }) {
  // The whole page in this case, so its heading is the page's h1 and takes focus.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section data-slot="stay-notice" data-kind="error" aria-labelledby="payment-not-payable">
      <h1 ref={heading} id="payment-not-payable" tabIndex={-1} data-slot="costume-heading">
        <span data-slot="costume-name">{stayCopy.failed.costume}</span>{" "}
        <span data-slot="costume-plain">{stayCopy.failed.plain}</span>
      </h1>
      <Button variant="primary" onClick={() => gate.refresh()}>
        {stayCopy.failed.action}
      </Button>
    </section>
  );
}

export function PaymentRoute({ stayId, deps, page }: PaymentRouteProps) {
  return (
    <StayGate key={stayId} stayId={stayId} expect="payment" deps={deps}>
      {(view, _apply, gate) =>
        payable(view) ? (
          <PaymentPage {...page} now={page?.now ?? gate.now} view={view} blocked={gate.locked} lockNoteId={gate.lockNoteId} />
        ) : (
          <NotPayable gate={gate} />
        )
      }
    </StayGate>
  );
}

export default function PaymentRouteFromUrl() {
  const { stayId = "" } = useParams();
  return <PaymentRoute stayId={stayId} />;
}
