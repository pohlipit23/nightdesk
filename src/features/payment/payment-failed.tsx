import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ApiErrorState } from "../../app/api-error-state";
import { classifyApiError, type ApiErrorKind } from "../../app/api-error-kind";
import { Button } from "../../components/button";
import { stayRetryAfter } from "../../components/stay/stay-gate";
import { stayCopy } from "../../components/stay/stay-copy";
import { restartPayment as restartPaymentApi } from "../../lib/api/stays";
import { hotelUrl } from "../../lib/stay/hotel-url";
import type { PaymentView, StayView } from "../../../shared/schemas/stay";

const copy = stayCopy.paymentFailed;

/** What the stay says about the money, only as far as it knows it. */
export function paymentFailedNote(payment: Pick<PaymentView, "mode" | "status">): string {
  if (payment.status === "refunded") return copy.noteRefunded;
  // Only a card payment is money that may need returning; `paid` on a mode with no card is the partner balance.
  if (payment.status === "paid" && payment.mode === "stripe-test") return copy.notePaid;
  return copy.note;
}

export interface PaymentFailedProps {
  view: StayView;
  /** Takes the view the restart returned; the gate then shows the payment page (or the lapse page). */
  apply: (view: StayView) => void;
  /** Reads the stay again after a restart that failed in a way that may mean the stay moved on. */
  refresh: () => Promise<void>;
  now: () => number;
  /** Test seam over `POST /api/stays/:id/payment/restart`. */
  restart?: (stayId: string) => Promise<StayView>;
}

type Problem = { id: number; kind: Exclude<ApiErrorKind, { kind: "other" }> };

/**
 * A stay whose payment did not go through (R08.6.3, R08.6.5): the payment page says so and says what to do next. With
 * Stripe the guest can pay again (`RESTART_PAYMENT` on the Worker, while the hold is alive); otherwise, and as a second
 * way, search again for this hotel. A payment the stay shows as paid with no refund recorded has no Pay again: the
 * Worker holds a restart back until the refund is recorded. The page's heading takes focus, as the other stay notices do.
 */
export default function PaymentFailed({ view, apply, refresh, now, restart = restartPaymentApi }: PaymentFailedProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const inFlight = useRef(false);
  const problems = useRef(0);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [failed, setFailed] = useState(false);
  const mayRestart = view.payment.mode === "stripe-test" && view.payment.status !== "paid";

  const again = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setFailed(false);
    setProblem(null);
    try {
      apply(await restart(view.stayId));
    } catch (err) {
      const kind = classifyApiError(err);
      if (kind.kind === "rate_limited") {
        problems.current += 1;
        setProblem({ id: problems.current, kind: { kind: "rate_limited", retryAfter: stayRetryAfter(err, kind.retryAfter) } });
      } else if (kind.kind !== "other") {
        problems.current += 1;
        setProblem({ id: problems.current, kind });
      } else {
        // The stay may have moved on (paid after all, lapsed): read it, and say so only if this page is still here.
        await refresh();
        setFailed(true);
      }
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <section data-slot="stay-notice" data-kind="payment-failed">
      <h1 ref={heading} tabIndex={-1} data-slot="costume-heading">
        <span data-slot="costume-name">{copy.costume}</span> <span data-slot="costume-plain">{copy.plain}</span>
      </h1>
      <p data-part="note">{paymentFailedNote(view.payment)}</p>
      {mayRestart ? (
        <Button variant="primary" onClick={() => void again()}>
          {copy.again}
        </Button>
      ) : null}
      {failed ? (
        <p data-part="note" role="alert">
          {copy.againFailed}
        </p>
      ) : null}
      {problem !== null ? <ApiErrorState key={problem.id} kind={problem.kind} onRetry={again} now={now} /> : null}
      <Link to={hotelUrl(view)} data-part="action">
        {copy.action}
      </Link>
    </section>
  );
}
