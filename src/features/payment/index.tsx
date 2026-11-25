// The /payment/:stayId route (task 8.4): the payment page inside the stay gate. The gate brings the loading and not
// found notices, the price shift dialog and banner, the lapse page at `expiresAt` on the guest's clock, the error
// notices with their countdown, and the redirect with `replace` for a stay that belongs in the ledger (R06.3.5).
// Nothing about the stay is kept outside React state.
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { classifyApiError, type ApiErrorKind } from "../../app/api-error-kind";
import { Button } from "../../components/button";
import { LoadFailed, StayGate, stayRetryAfter, type StayGateApi, type StayGateDeps } from "../../components/stay/stay-gate";
import { stayCopy } from "../../components/stay/stay-copy";
import { restartPayment as restartPaymentApi } from "../../lib/api/stays";
import { useFrightView } from "../../theme/fright";
import type { StayView } from "../../../shared/schemas/stay";
import PaymentFailed from "./payment-failed";
import PaymentPage from "./payment-page";
import type { PaymentPageProps } from "./payment-page";

export interface PaymentRouteProps {
  stayId: string;
  /** Test seams for the stay gate (the stay hook and the price answer) and the page. */
  deps?: StayGateDeps;
  page?: Omit<PaymentPageProps, "view" | "blocked">;
  /** Test seam over `POST /api/stays/:id/payment/restart`, which a return from the hosted page without paying and Pay again use. */
  restart?: (stayId: string) => Promise<StayView>;
}

/**
 * The gate sends every payment-side state here: a stay waiting for payment (or one whose changed price resumes to it,
 * under the dialog), and one whose payment did not go through, which gets its own notice (R08.6.3). A stay that is
 * paying, being booked, booked or refused by the hotel goes to the confirmation page instead. Any other state gets the
 * plain failure with a fresh read, never a Pay control.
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

type Return =
  | { phase: "restarting" }
  | { phase: "failed"; error: Exclude<ApiErrorKind, { kind: "other" }>; n: number }
  | { phase: "done" };

/**
 * A return from the hosted page without paying lands on `/payment/:stayId?payment=cancelled` (R08.6.5). The stay is
 * still `paying` on the Worker, which the gate would send to the confirmation page, so the Worker is asked first to
 * restart payment: it reads the provider's session (a paid one is never discarded; an open one is closed) and, while
 * the hold is alive, opens payment again. The query is removed at once (`replace`) and nothing in it is read as proof
 * of anything. A restart the Worker refuses (409, 404) is not an error here: the gate then shows whatever the stay is.
 * Only a rate limit or a lost session stops the page, with the shared notice and a retry.
 */
function useCancelledReturn(stayId: string, restart: (stayId: string) => Promise<StayView>) {
  const [search, setSearch] = useSearchParams();
  const [cancelled] = useState(() => search.get("payment") === "cancelled");
  const [state, setState] = useState<Return>(() => (cancelled ? { phase: "restarting" } : { phase: "done" }));
  const started = useRef(false);
  const failures = useRef(0);
  const run = useCallback(async () => {
    setState({ phase: "restarting" });
    try {
      await restart(stayId);
      setState({ phase: "done" });
    } catch (err) {
      const kind = classifyApiError(err);
      if (kind.kind === "other") {
        setState({ phase: "done" });
        return;
      }
      failures.current += 1;
      setState({ phase: "failed", error: kind.kind === "rate_limited" ? { kind: "rate_limited", retryAfter: stayRetryAfter(err, kind.retryAfter) } : kind, n: failures.current });
    }
  }, [restart, stayId]);
  useEffect(() => {
    if (!cancelled || started.current) return;
    started.current = true;
    setSearch(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("payment");
        return next;
      },
      { replace: true },
    );
    void run();
  }, [cancelled, run, setSearch]);
  return { cancelled, state, run };
}

export function PaymentRoute({ stayId, deps, page, restart = restartPaymentApi }: PaymentRouteProps) {
  const { cancelled, state, run } = useCancelledReturn(stayId, restart);
  const { presentation } = useFrightView();
  const [now] = useState(() => deps?.now ?? (() => Date.now()));
  if (state.phase !== "done") {
    return (
      <div data-slot="stay-scene" data-presentation={presentation}>
        {state.phase === "restarting" ? (
          <div data-slot="stay-notice" data-kind="loading">
            <p role="status">{stayCopy.loading}</p>
          </div>
        ) : (
          <LoadFailed key={`${state.error.kind}-${state.n}`} kind={state.error} onRetry={run} now={now} />
        )}
      </div>
    );
  }
  return (
    <StayGate key={stayId} stayId={stayId} expect="payment" deps={deps}>
      {(view, apply, gate) =>
        payable(view) ? (
          <PaymentPage
            {...page}
            now={page?.now ?? gate.now}
            refresh={page?.refresh ?? gate.refresh}
            view={view}
            blocked={gate.locked}
            lockNoteId={gate.lockNoteId}
            returnNotice={cancelled ? stayCopy.paymentFailed.cancelled : undefined}
          />
        ) : view.state === "payment_failed" ? (
          <PaymentFailed view={view} apply={apply} refresh={gate.refresh} now={gate.now} restart={restart} />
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
