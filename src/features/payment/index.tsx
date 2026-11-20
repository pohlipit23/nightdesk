// The /payment/:stayId route. TODO(06 lane B, task 8.4): replace the private gate below with
// `<StayGate stayId={id} expect="payment">` from src/components/stay/stay-gate.tsx once lane B merges; the gate then
// adds the price shift dialog and the lapse page. Until then this keeps the same rules with what is on main: the
// page shows only for a stay in `ready_for_payment`, a ledger state is sent to /ledger/:id with replace, the hold
// lapses at `expiresAt` on the guest's clock (useStay), and nothing about the stay is kept outside React state.
import type { ReactNode } from "react";
import { Link, Navigate, useParams } from "react-router";
import { ApiErrorState } from "../../app/api-error-state";
import { useRouteAnnouncer } from "../../app/use-route-announcer";
import { Button } from "../../components/button";
import { hotelUrl } from "../../lib/stay/hotel-url";
import { stayPagePath } from "../../lib/stay/route-for-state";
import { useStay } from "../../lib/stay/use-stay";
import type { UseStayDeps } from "../../lib/stay/use-stay";
import type { StayView } from "../../../shared/schemas/stay";
import { paymentCopy } from "./copy";
import PaymentPage from "./payment-page";
import type { PaymentPageProps } from "./payment-page";
import "./payment.css";

const copy = paymentCopy.gate;

export interface PaymentRouteProps {
  stayId: string;
  /** Test seams for the stay hook and the page. */
  deps?: UseStayDeps;
  page?: Omit<PaymentPageProps, "view" | "blocked">;
}

/** A parchment notice under a plate heading, for every state that is not the payment page itself. */
function GateNotice({ costume, plain, children }: { costume: string; plain: string; children?: ReactNode }) {
  useRouteAnnouncer(plain);
  return (
    <div data-slot="payment-page" data-part="gate">
      <section data-part="notice" aria-labelledby="payment-gate-h">
        <h1 id="payment-gate-h" tabIndex={-1} data-slot="costume-heading">
          <span data-slot="costume-name">{costume}</span> <span data-slot="costume-plain">{plain}</span>
        </h1>
        {children}
      </section>
    </div>
  );
}

function Lapsed({ view }: { view: StayView | null }) {
  const words =
    view?.state === "failed" ? (view.failure === "hold_failed" ? copy.holdFailed : copy.roomUnavailable) : copy.expired;
  // No guest details here. Without a view there is no hotel to go back to: the front desk instead.
  return (
    <GateNotice costume={words.costume} plain={words.plain}>
      <p>
        <Link to={view ? hotelUrl(view) : "/"} data-part="action">
          {copy.searchAgain}
        </Link>
      </p>
    </GateNotice>
  );
}

function Failed({ onRetry }: { onRetry: () => Promise<void> }) {
  return (
    <GateNotice costume={copy.failed.costume} plain={copy.failed.plain}>
      <Button variant="primary" onClick={() => onRetry()}>
        {copy.failed.retry}
      </Button>
    </GateNotice>
  );
}

export function PaymentRoute({ stayId, deps, page }: PaymentRouteProps) {
  const { status, view, error, refresh } = useStay(stayId, deps);

  switch (status) {
    case "loading":
      return (
        <div data-slot="payment-page" data-part="gate">
          <p data-part="notice" role="status">
            {copy.loading}
          </p>
        </div>
      );
    case "not_found":
      return (
        <GateNotice costume={copy.notFound.costume} plain={copy.notFound.plain}>
          <p>
            <Link to="/" data-part="action">
              {copy.notFound.back}
            </Link>
          </p>
        </GateNotice>
      );
    case "lapse":
      return <Lapsed view={view} />;
    case "ledger":
      return <Navigate replace to={stayPagePath("ledger", stayId)} />;
    case "price":
      // A price change found by the prebook resumes to payment: the page shows with Pay held until the guest
      // answers. TODO(06 lane B): StayGate opens the price shift dialog here. A change before prebook is the ledger's.
      if (view?.priceChange?.resumeTo === "ready_for_payment") return <PaymentPage {...page} view={view} blocked />;
      return <Navigate replace to={stayPagePath("ledger", stayId)} />;
    case "payment":
      // Only a stay waiting for payment is shown; phase 2 states get their own pages.
      if (view?.state === "ready_for_payment") return <PaymentPage {...page} view={view} />;
      return <Failed onRetry={refresh} />;
    case "error":
      if (error !== null && error.kind !== "other") {
        return (
          <div data-slot="payment-page" data-part="gate">
            <div data-part="notice">
              <ApiErrorState kind={error} onRetry={refresh} />
            </div>
          </div>
        );
      }
      return <Failed onRetry={refresh} />;
  }
}

export default function PaymentRouteFromUrl() {
  const { stayId = "" } = useParams();
  return <PaymentRoute stayId={stayId} />;
}
