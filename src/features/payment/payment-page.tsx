import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { ApiErrorState } from "../../app/api-error-state";
import { classifyApiError } from "../../app/api-error-kind";
import { BloodInk } from "../../components/blood/blood-ink";
import { coverAllowedNow, usePageTurn } from "../../components/blood/page-turn";
import ClosetBreakdown from "../../components/closet-breakdown";
import CurseClause from "../../components/curse-clause";
import { stayRetryAfter } from "../../components/stay/stay-gate";
import { useRouteAnnouncer } from "../../app/use-route-announcer";
import { holdBadgeText, msUntil, SHORT_HOLD_MS } from "../../lib/stay/hold-clock";
import { recordPayPress } from "../../lib/stay/pay-press";
import { termsClause } from "../../lib/stay/terms-clause";
import { useFrightView } from "../../theme/fright";
import { toTimeline, windowFaultNote } from "../../../shared/cancellation-timeline";
import { formatMoney } from "../../../shared/money";
import { moneyEquals } from "../../../shared/stay-money";
import type { StayView } from "../../../shared/schemas/stay";
import ChangeDetails from "./change-details";
import Countersign from "./countersign";
import { paymentCopy } from "./copy";
import { judgeNoticeFor } from "./judge-notice";
import PayButton from "./pay-button";
import { followPaymentStart, getPaymentProvider } from "./payment-provider";
import type { PaymentProvider, PaymentStart } from "./payment-provider";
import { leadGuestName, stayBreakdown, stayLines } from "./payment-summary";
import SkipPayment from "./skip-payment";
import "./payment.css";

const copy = paymentCopy;

export interface PaymentPageProps {
  view: StayView;
  /** True while a price change waits for the guest's answer: the Pay control says so and does nothing (R06.7.2). */
  blocked?: boolean;
  /** The id of the gate's note saying why, for the held restart control's aria-describedby. */
  lockNoteId?: string;
  /** Test seams. The page reads the provider once; the clock only moves the hold badge's "minutes left". */
  provider?: PaymentProvider;
  now?: () => number;
  /** Defaults to the notice for the stay's payment mode (judge-notice.ts). */
  judgeNotice?: string;
  /** Hands the guest to the provider's next step; a test seam over followPaymentStart (which gets the router's navigate). */
  handoff?: (start: PaymentStart) => boolean;
  /**
   * True when following `start` changes the route inside the app, so the page and its cover survive the move. A
   * hosted checkout leaves by `window.location.assign` (a full page load), which ends the page and any in-memory turn
   * with it, so only a route start counts by default and then no cover plays for a redirect (R07.9.6).
   */
  staysInApp?: (start: PaymentStart) => boolean;
  /**
   * Reads the stay again (the gate's refresh), after a press that failed in a way that may mean the stay moved on:
   * already paying, lapsed, or an answer lost on its way. The gate then routes by what the desk holds.
   */
  refresh?: () => Promise<void>;
  /** Said above Pay after a return from the hosted page without paying (R08.6.5): "Payment was cancelled. Nothing was charged." */
  returnNotice?: string;
}

const staysInAppByDefault = (start: PaymentStart) => start.kind === "route";

/** Why the last press did not start payment, when the guest has something to wait for or do about it. */
type Problem =
  | { kind: "rate_limited"; retryAfter: number; id: number }
  | { kind: "session"; session: { kind: "turnstile" } | { kind: "cold_key" }; id: number };

const MINUTE_MS = 60_000;

// Milliseconds until the badge's words next change: just inside the 5-minute window ("5 minutes left"), then each time
// the rounded-up minute count drops. At most a minute at a time, so a moved clock is caught.
function nextBadgeChange(left: number): number {
  const wait = left >= SHORT_HOLD_MS ? left - SHORT_HOLD_MS + 1 : ((left - 1) % MINUTE_MS) + 1;
  return Math.min(wait, MINUTE_MS);
}

function useHoldBadge(expiresAt: string, now: () => number): string {
  const [at, setAt] = useState(() => now());
  useEffect(() => {
    let handle: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      const left = msUntil(expiresAt, now());
      // Past the deadline the stay hook lapses the page; nothing more to count.
      if (left <= 0) return;
      handle = setTimeout(() => {
        const t = now();
        // Re-render only when the words change.
        setAt((prev) => (holdBadgeText(expiresAt, prev) === holdBadgeText(expiresAt, t) ? prev : t));
        arm();
      }, nextBadgeChange(left));
    };
    arm();
    return () => clearTimeout(handle);
  }, [expiresAt, now]);
  return holdBadgeText(expiresAt, at);
}

const systemNow = () => Date.now();

/**
 * The payment page body (R06.8, redesigned Alt A: open leather-bound double-spread Book of Accounts by candlelight):
 * the leather binding with brass corner protectors, the double-spread foxed ledger with spine gutter and dried thumb
 * edge smudge, the contract clause naming the undersigned guest, the guest's blood-script name and email, particulars
 * of the stay, Balance owing over a double rule, the closet and curse clause, and at the foot the lead guest's
 * thumbprint & undersigned name followed by the animated night-desk countersignature and wax seal. Money, dates and
 * terms stay typeset in ink, never in blood. The dark mahogany settlement tray beside/below holds the rate fob, judge
 * notice, inactive Pay control, and perforated demo way to the Deed of stay.
 */
export default function PaymentPage({ view, blocked = false, lockNoteId, provider: given, now = systemNow, judgeNotice, handoff, staysInApp = staysInAppByDefault, refresh, returnNotice }: PaymentPageProps) {
  useRouteAnnouncer(copy.pageName);
  const navigate = useNavigate();
  const follow = handoff ?? ((start: PaymentStart) => followPaymentStart(start, { assign: (url) => window.location.assign(url), navigate: (path) => void navigate(path) }));
  const { presentation } = useFrightView();
  const { turn } = usePageTurn();
  const latestTurn = useRef(turn);
  useEffect(() => {
    latestTurn.current = turn;
  }, [turn]);
  // Read once: phase 2 swaps the provider in the factory, never here.
  const [provider] = useState(() => given ?? getPaymentProvider(view));
  const [closetOpen, setClosetOpen] = useState(true);
  const badge = useHoldBadge(view.expiresAt, now);
  const [payFailed, setPayFailed] = useState(false);
  const shown = useRef<{ view: StayView; blocked: boolean } | null>(null);
  useEffect(() => {
    shown.current = { view, blocked };
    return () => {
      shown.current = null;
    };
  }, [view, blocked]);
  const mayPay = (pressed: StayView) => {
    const s = shown.current;
    return (
      s !== null &&
      !s.blocked &&
      s.view.stayId === pressed.stayId &&
      moneyEquals(s.view.total, pressed.total) &&
      msUntil(s.view.expiresAt, now()) > 0
    );
  };

  const [problem, setProblem] = useState<Problem | null>(null);
  const problems = useRef(0);
  const inFlight = useRef(false);
  const foot = useRef<HTMLDivElement>(null);

  // A press that did not start payment. A rate limit and a lost session say what to wait for or do (the shared
  // notices). Anything else, a 409 `invalid_state` included, may mean the stay moved on (already paying, lapsed) or that
  // the Worker took the press and its answer was lost: the stay is read again and the gate routes by what the desk
  // holds. Only a page that is still here says that payment could not start.
  const fail = async (err: unknown) => {
    const kind = classifyApiError(err);
    problems.current += 1;
    const id = problems.current;
    if (kind.kind === "rate_limited") {
      setProblem({ kind: "rate_limited", retryAfter: stayRetryAfter(err, kind.retryAfter), id });
      return;
    }
    if (kind.kind === "turnstile" || kind.kind === "cold_key") {
      setProblem({ kind: "session", session: kind, id });
      return;
    }
    await refresh?.();
    if (shown.current !== null) setPayFailed(true);
  };

  // Pay books, so one press at a time: a second press waits for the first one's answer.
  const pay = async () => {
    const pressed = view;
    // A click after the deadline (a resumed tab whose lapse timer has not fired yet) starts nothing.
    if (!mayPay(pressed) || inFlight.current) return;
    inFlight.current = true;
    setPayFailed(false);
    setProblem(null);
    try {
      const start = await provider.begin(pressed);
      if (!mayPay(pressed)) return;
      // This visit pressed Pay: the confirmation page ends the lift's ride even if the booking lands before it reads.
      recordPayPress(pressed.stayId);
      const covered = staysInApp(start) && coverAllowedNow();
      const followed = covered ? latestTurn.current(() => follow(start), (done) => done) : follow(start);
      if (!followed) setPayFailed(true);
    } catch (err) {
      if (shown.current !== null) await fail(err);
    } finally {
      inFlight.current = false;
    }
  };

  // Try again sits in the note that is about to go; focus moves to the control it repeats first.
  const retry = () => {
    foot.current?.querySelector<HTMLElement>('[data-part="pay"]')?.focus();
    return pay();
  };

  const lines = stayLines(view);
  const breakdown = stayBreakdown(view);
  const lead = leadGuestName(view);
  // Resolved by the Worker from the contact field typed (or keyed) as email; the page never guesses.
  const email = view.contactEmail;
  const total = formatMoney(view.total);
  const notice = (judgeNotice ?? judgeNoticeFor(view.payment.mode)).trim();
  const available = provider.isAvailable();
  const drawn = presentation === "full";

  return (
    <div data-slot="payment-page" data-presentation={presentation}>
      {/* Candlelight: the room goes dark at its edges and a flame's warmth wavers over the open book. */}
      {drawn ? <div data-part="candlelight" aria-hidden="true" /> : null}
      <h1 tabIndex={-1} data-slot="costume-heading" data-part="plate">
        <span data-slot="costume-name">{copy.plate.costume}</span> <span data-slot="costume-plain">{copy.plate.plain}</span>
      </h1>

      {/* Leather-bound folio cover wrapping the double-spread Book of Accounts and its inlaid settlement tray. */}
      <div data-part="layout">
        {drawn ? (
          <>
            <span data-part="corner" data-at="tl" aria-hidden="true" />
            <span data-part="corner" data-at="tr" aria-hidden="true" />
            <span data-part="corner" data-at="bl" aria-hidden="true" />
            <span data-part="corner" data-at="br" aria-hidden="true" />
          </>
        ) : null}

        <div data-part="sheet">
          {drawn ? (
            <div data-part="marginalia" aria-hidden="true">
              {copy.marginalia.map((note, i) => (
                <span key={note} data-part="margin-note" data-at={i}>
                  {note}
                </span>
              ))}
            </div>
          ) : null}
          {drawn ? (
            <svg data-part="edge-smudge" viewBox="0 0 80 100" aria-hidden="true" focusable="false">
              <ellipse cx="26" cy="50" rx="22" ry="30" transform="rotate(-12 26 50)" />
              <path d="M12 40c10-6 22-4 28 4M10 48c12-6 26-4 32 6M12 56c10-5 24-2 28 6" />
            </svg>
          ) : null}

          <h2 data-part="sheet-title" data-slot="costume-heading">
            <span data-slot="costume-name">{copy.sheet.costume}</span> <span data-slot="costume-plain">{copy.sheet.plain}</span>
            {drawn ? (
              <span data-part="folio-ref" aria-hidden="true">
                {copy.sheet.folio}
              </span>
            ) : null}
          </h2>
          {/* The contract sentence names the lead guest as the undersigned. */}
          <p data-part="terms-clause">{termsClause(view, lead)}</p>

          <section data-part="guests">
            <h2 data-part="k" className="sr-only">
              {copy.guests.heading} <small>{copy.guests.sub}</small>
            </h2>
            <dl data-part="entries">
              <div data-part="entry" data-entry="name">
                <dt data-part="entry-label">
                  {copy.guests.lead}
                  <span className="sr-only">, {copy.guests.leadPlain.toLowerCase()}</span>
                </dt>
                <dd data-part="entry-value" data-missing={lead === null ? "" : undefined}>
                  {lead === null ? copy.guests.missing : <BloodInk>{lead}</BloodInk>}
                </dd>
              </div>
              <div data-part="entry" data-entry="email">
                <dt data-part="entry-label">
                  {copy.guests.email}
                  <span className="sr-only">, {copy.guests.emailPlain.toLowerCase()}</span>
                </dt>
                <dd data-part="entry-value" data-missing={email === null ? "" : undefined}>
                  {email ?? copy.guests.missing}
                </dd>
              </div>
            </dl>
            <ChangeDetails view={view} locked={blocked} lockNoteId={lockNoteId} />
          </section>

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

          {/* The total as the book's engraved balance owing, bounded by double blood rules: typeset ink, exact decimals. */}
          <section data-part="total">
            <p data-part="tot">
              <span data-part="k">
                <span data-part="debt-name">{copy.total.costume}</span> <small>{copy.total.label}</small>
              </span>
              <b>{total}</b>
            </p>
            <p data-part="for">{copy.total.perNight(formatMoney(breakdown.perNightAverage), breakdown.nights)}</p>
          </section>

          <section data-part="terms" data-term="closet">
            <ClosetBreakdown breakdown={breakdown} open={closetOpen} onOpenChange={setClosetOpen} />
          </section>

          <section data-part="terms" data-term="curse">
            <CurseClause steps={toTimeline(view.offer)} note={windowFaultNote(view.offer)} headingLevel={2} />
          </section>

          {/* The foot: lead guest's thumbprint + undersigned name, followed by the animated night desk countersignature. */}
          <Countersign leadGuest={lead} />
        </div>

        <div data-part="fare">
          <h2 data-part="k" className="max-[48rem]:sr-only">
            {copy.pay.heading} <small>{copy.pay.sub}</small>
          </h2>
          <div data-part="foot" ref={foot}>
            <p data-part="fob">{badge}</p>
            <p data-part="tot">
              <span>{copy.pay.totalLabel}</span>
              <b>{total}</b>
            </p>
            {returnNotice !== undefined && returnNotice !== "" && (
              <p data-part="judge-notice" data-kind="returned" role="status">
                {returnNotice}
              </p>
            )}
            {notice !== "" && <p data-part="judge-notice">{notice}</p>}
            <PayButton
              total={view.total}
              available={available}
              blocked={blocked}
              failed={payFailed}
              onPay={pay}
            />
            {problem !== null ? <PayProblem key={problem.id} problem={problem} onRetry={retry} now={now} /> : null}
          </div>
          {/* Only while no provider can take payment: the demo way to the confirmation, booking and charging nothing. */}
          {available ? null : <SkipPayment view={view} blocked={blocked} lockNoteId={lockNoteId} />}
        </div>
      </div>
    </div>
  );
}

/** The shared rate limit and session notices, under the Pay control; Try again presses Pay once more. */
function PayProblem({ problem, onRetry, now }: { problem: Problem; onRetry: () => Promise<void>; now: () => number }) {
  const box = useRef<HTMLDivElement>(null);
  // The note appears under the control; bring it into view without moving focus from the button pressed.
  useEffect(() => {
    box.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  const kind = problem.kind === "rate_limited" ? { kind: "rate_limited" as const, retryAfter: problem.retryAfter } : problem.session;
  return (
    <div data-part="problem" ref={box}>
      <ApiErrorState kind={kind} onRetry={onRetry} now={now} />
    </div>
  );
}
