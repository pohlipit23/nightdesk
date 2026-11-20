// The /payment/:stayId route. TODO(06 lane B, task 8.4): replace the private gate below with
// `<StayGate stayId={id} expect="payment">` from src/components/stay/stay-gate.tsx once lane B merges; the gate then
// brings the price shift dialog and banner and the lapse page. Until then this keeps the same rules with what is on
// main: the page shows only for a stay in `ready_for_payment`, a ledger state is sent to /ledger/:id with replace, a
// price change is answered before anything else, the hold lapses at `expiresAt` on the guest's clock (useStay), and
// nothing about the stay is kept outside React state.
import type { ReactNode } from "react";
import { Link, Navigate, useParams } from "react-router";
import { ApiErrorState } from "../../app/api-error-state";
import type { ApiErrorKind } from "../../app/api-error-kind";
import { useRouteAnnouncer } from "../../app/use-route-announcer";
import { Button } from "../../components/button";
import { acknowledgePrice as defaultAcknowledge } from "../../lib/api/stays";
import { hotelUrl } from "../../lib/stay/hotel-url";
import { stayPagePath } from "../../lib/stay/route-for-state";
import { useStay } from "../../lib/stay/use-stay";
import type { UseStayDeps } from "../../lib/stay/use-stay";
import { formatMoney } from "../../../shared/money";
import type { Money } from "../../../shared/money";
import type { StayView } from "../../../shared/schemas/stay";
import { paymentCopy } from "./copy";
import PaymentPage from "./payment-page";
import type { PaymentPageProps } from "./payment-page";
import "./payment.css";

const copy = paymentCopy.gate;

export interface PaymentRouteProps {
  stayId: string;
  /** Test seams for the stay hook, the price answer and the page. */
  deps?: UseStayDeps;
  acknowledgePrice?: (id: string, total: Money) => Promise<StayView>;
  page?: Omit<PaymentPageProps, "view" | "blocked">;
}

/** A parchment notice under a focusable heading, for every state that is not the payment page itself. */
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

function lapseWords(view: StayView | null) {
  if (view?.state !== "failed") return copy.expired;
  return view.failure === "hold_failed" ? copy.holdFailed : copy.roomUnavailable;
}

function Lapsed({ view }: { view: StayView | null }) {
  const words = lapseWords(view);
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

/**
 * Interim answer to a price change (R06.7.2 to R06.7.5) until lane B's dialog lands: the change and exactly two
 * actions. Accepting sends the shown total; the gate then routes by the new state. A refusal (the price moved
 * again) re-reads the stay, which shows the newer price.
 */
function PriceShift({ view, onAccept, onRefresh }: { view: StayView; onAccept: () => Promise<void>; onRefresh: () => Promise<void> }) {
  const change = view.priceChange;
  return (
    <GateNotice costume={copy.price.costume} plain={copy.price.plain}>
      {change && <p>{copy.price.line(formatMoney(change.previous), formatMoney(change.current))}</p>}
      <Button variant="primary" onClick={() => onAccept().catch(onRefresh)}>
        {copy.price.accept}
      </Button>
      <p>
        <Link to={hotelUrl(view)} data-part="action">
          {copy.price.another}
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

// Each failure is a new object from the stay hook, so a second 429 after "Try again" restarts its countdown.
const failureIds = new WeakMap<object, number>();
let nextFailureId = 0;
function failureId(error: object): number {
  let id = failureIds.get(error);
  if (id === undefined) {
    id = ++nextFailureId;
    failureIds.set(error, id);
  }
  return id;
}

function Unavailable({ error, onRetry }: { error: Exclude<ApiErrorKind, { kind: "other" }>; onRetry: () => Promise<void> }) {
  useRouteAnnouncer(paymentCopy.pageName);
  return (
    <div data-slot="payment-page" data-part="gate">
      <div data-part="notice">
        <ApiErrorState key={failureId(error)} kind={error} onRetry={onRetry} />
      </div>
    </div>
  );
}

export function PaymentRoute({ stayId, deps, acknowledgePrice = defaultAcknowledge, page }: PaymentRouteProps) {
  const { status, view, error, refresh, apply } = useStay(stayId, deps);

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
      if (view?.priceChange) {
        const current = view.priceChange.current;
        return <PriceShift view={view} onAccept={async () => apply(await acknowledgePrice(stayId, current))} onRefresh={refresh} />;
      }
      return <Failed onRetry={refresh} />;
    case "payment":
      // Only a stay waiting for payment is shown; phase 2 states get their own pages.
      if (view?.state === "ready_for_payment") return <PaymentPage {...page} view={view} />;
      return <Failed onRetry={refresh} />;
    case "error":
      if (error !== null && error.kind !== "other") return <Unavailable error={error} onRetry={refresh} />;
      return <Failed onRetry={refresh} />;
  }
}

export default function PaymentRouteFromUrl() {
  const { stayId = "" } = useParams();
  return <PaymentRoute stayId={stayId} />;
}
