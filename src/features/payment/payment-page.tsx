import { useEffect, useRef, useState } from "react";
import ClosetBreakdown from "../../components/closet-breakdown";
import CurseClause from "../../components/curse-clause";
import { useRouteAnnouncer } from "../../app/use-route-announcer";
import { holdBadgeText, msUntil, SHORT_HOLD_MS } from "../../lib/stay/hold-clock";
import { useFrightView } from "../../theme/fright";
import { toTimeline } from "../../../shared/cancellation-timeline";
import { formatMoney } from "../../../shared/money";
import type { StayView } from "../../../shared/schemas/stay";
import ChangeDetails from "./change-details";
import { paymentCopy } from "./copy";
import { JUDGE_NOTICE } from "./judge-notice";
import PayButton from "./pay-button";
import { followPaymentStart, getPaymentProvider } from "./payment-provider";
import type { PaymentProvider, PaymentStart } from "./payment-provider";
import { contactEmail, leadGuestName, stayBreakdown, stayLines } from "./payment-summary";
import "./payment.css";

const copy = paymentCopy;

export interface PaymentPageProps {
  view: StayView;
  /** True while a price change waits for the guest's answer: the Pay control says so and does nothing (R06.7.2). */
  blocked?: boolean;
  /** Test seams. The page reads the provider once; the clock only moves the hold badge's "minutes left". */
  provider?: PaymentProvider;
  now?: () => number;
  judgeNotice?: string;
  /** Hands the guest to the provider's checkout; a test seam over followPaymentStart. */
  handoff?: (start: PaymentStart) => boolean;
}

// The badge only changes in its last 5 minutes ("4 minutes left"); outside them it never needs a re-render.
const TICK_MS = 15_000;

function useHoldBadge(expiresAt: string, now: () => number): string {
  const [at, setAt] = useState(() => now());
  useEffect(() => {
    let handle: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      const left = msUntil(expiresAt, now());
      // Past the deadline the stay hook lapses the page; nothing more to count.
      if (left <= 0) return;
      // Sleep until the short window opens (at most a minute at a time, so a moved clock is caught), then tick.
      const wait = left > SHORT_HOLD_MS ? Math.min(left - SHORT_HOLD_MS, 60_000) : Math.min(TICK_MS, left);
      handle = setTimeout(() => {
        const t = now();
        // Re-render only when the words change.
        setAt((prev) => (holdBadgeText(expiresAt, prev) === holdBadgeText(expiresAt, t) ? prev : t));
        arm();
      }, wait);
    };
    arm();
    return () => clearTimeout(handle);
  }, [expiresAt, now]);
  return holdBadgeText(expiresAt, at);
}

const systemNow = () => Date.now();

/**
 * The payment page body (R06.8): the stay as a bill on parchment, and the fare beside it with the hold, the judge
 * notice and the inactive Pay control. Takes the StayView as a prop, so the stay gate (or a test) decides when it
 * shows: only a stay in `ready_for_payment` reaches it.
 */
export default function PaymentPage({ view, blocked = false, provider: given, now = systemNow, judgeNotice = JUDGE_NOTICE, handoff = followPaymentStart }: PaymentPageProps) {
  useRouteAnnouncer(copy.pageName);
  const { presentation } = useFrightView();
  // Read once: phase 2 swaps the provider in the factory, never here.
  const [provider] = useState(() => given ?? getPaymentProvider());
  // The page is the last look before paying, so the bill starts open; the guest can still close it.
  const [closetOpen, setClosetOpen] = useState(true);
  const badge = useHoldBadge(view.expiresAt, now);
  const [payFailed, setPayFailed] = useState(false);
  // A start that resolves after the guest left the page, or after the hold lapsed, is never followed.
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  // Phase 2 path: the noop provider is never available, so phase 1 never calls this.
  const pay = async () => {
    setPayFailed(false);
    try {
      const start = await provider.begin(view);
      if (!live.current || msUntil(view.expiresAt, now()) <= 0) return;
      if (!handoff(start)) setPayFailed(true);
    } catch {
      if (live.current) setPayFailed(true);
    }
  };

  const lines = stayLines(view);
  const breakdown = stayBreakdown(view);
  const lead = leadGuestName(view);
  const email = contactEmail(view);
  const total = formatMoney(view.total);
  const notice = judgeNotice.trim();

  return (
    <div data-slot="payment-page" data-presentation={presentation}>
      <div data-part="page">
      <h1 tabIndex={-1} data-slot="costume-heading" data-part="plate">
        <span data-slot="costume-name">{copy.plate.costume}</span> <span data-slot="costume-plain">{copy.plate.plain}</span>
      </h1>

      <div data-part="layout">
        <div data-part="sheet">
          <section data-part="stay">
            <h2 data-part="k">
              {copy.stay.heading} <small>{copy.stay.sub}</small>
            </h2>
            <p data-part="hotel" data-unavailable={lines.hotel === null ? "" : undefined}>
              {lines.hotel ?? copy.stay.nameUnavailable}
            </p>
            <dl data-part="facts">
              <div>
                <dt>{copy.stay.datesLabel}</dt>
                <dd>{lines.dates}</dd>
              </div>
              <div>
                <dt>{copy.stay.partyLabel}</dt>
                <dd>{lines.party}</dd>
              </div>
              {lines.rooms.map((room) => (
                <div key={room.label}>
                  <dt>{room.label}</dt>
                  <dd>{room.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section data-part="total">
            <p data-part="tot">
              <span data-part="k">{copy.total.label}</span>
              <b>{total}</b>
            </p>
            <p data-part="for">{copy.total.perNight(formatMoney(breakdown.perNightAverage), breakdown.nights)}</p>
          </section>

          <section data-part="terms">
            <ClosetBreakdown breakdown={breakdown} open={closetOpen} onOpenChange={setClosetOpen} />
          </section>

          <section data-part="terms">
            <CurseClause steps={toTimeline(view.offer)} headingLevel={2} />
          </section>

          <section data-part="guests">
            <h2 data-part="k">
              {copy.guests.heading} <small>{copy.guests.sub}</small>
            </h2>
            <dl data-part="facts" data-entries="">
              <div>
                <dt>{copy.guests.lead}</dt>
                <dd>{lead ?? copy.guests.missing}</dd>
              </div>
              <div>
                <dt>{copy.guests.email}</dt>
                <dd>{email ?? copy.guests.missing}</dd>
              </div>
            </dl>
            <ChangeDetails view={view} />
          </section>
        </div>

        <div data-part="fare">
          {/* On a narrow screen the fare's foot is a bar pinned to the bottom edge; its heading is then for screen readers. */}
          <h2 data-part="k" className="max-md:sr-only">
            {copy.pay.heading} <small>{copy.pay.sub}</small>
          </h2>
          <div data-part="foot">
            <p data-part="fob">{badge}</p>
            <p data-part="tot">
              <span>{copy.pay.totalLabel}</span>
              <b>{total}</b>
            </p>
            {notice !== "" && <p data-part="judge-notice">{notice}</p>}
            <PayButton
              total={view.total}
              available={provider.isAvailable()}
              blocked={blocked}
              failed={payFailed}
              onPay={pay}
            />
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
