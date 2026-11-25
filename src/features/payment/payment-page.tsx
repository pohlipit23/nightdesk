import { useEffect, useRef, useState } from "react";
import { BloodInk } from "../../components/blood/blood-ink";
import { coverAllowedNow, usePageTurn } from "../../components/blood/page-turn";
import ClosetBreakdown from "../../components/closet-breakdown";
import CurseClause from "../../components/curse-clause";
import { useRouteAnnouncer } from "../../app/use-route-announcer";
import { holdBadgeText, msUntil, SHORT_HOLD_MS } from "../../lib/stay/hold-clock";
import { termsClause } from "../../lib/stay/terms-clause";
import { useFrightView } from "../../theme/fright";
import { toTimeline } from "../../../shared/cancellation-timeline";
import { formatMoney } from "../../../shared/money";
import { moneyEquals } from "../../../shared/stay-money";
import type { StayView } from "../../../shared/schemas/stay";
import ChangeDetails from "./change-details";
import Countersign from "./countersign";
import { paymentCopy } from "./copy";
import { JUDGE_NOTICE } from "./judge-notice";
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
  judgeNotice?: string;
  /** Hands the guest to the provider's checkout; a test seam over followPaymentStart. */
  handoff?: (start: PaymentStart) => boolean;
  /**
   * True when following `start` changes the route inside the app, so the page and its cover survive the move. A
   * hosted checkout leaves by `window.location.assign` (a full page load), which ends the page and any in-memory turn
   * with it, so the default is false and then no cover plays (R07.9.6).
   */
  staysInApp?: (start: PaymentStart) => boolean;
}

const leavesTheApp = () => false;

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
 * The payment page body (R06.8; a leaf of the hotel's old book of accounts by candlelight, amended 2026-11-22, owner
 * feedback "a much creepier overhaul"): the sentence of contract, the guest's name as signed in the blood script, the
 * stay set down as the particulars of an account and the total as the balance owing under a double rule, the closet
 * and the curse clause, and at the foot the guest's dried thumbprint beside the desk's sealed, still-wet
 * countersignature. Faint notes come up in the margins. Money, dates and terms stay typeset in ink, never in blood. The
 * fare beside it keeps the hold, the judge notice, the inactive Pay control with its note and, while payment is closed,
 * the demo way to the confirmation. Takes the StayView as a prop, so the stay gate (or a test) decides when it shows:
 * only a stay in `ready_for_payment` reaches it.
 */
export default function PaymentPage({ view, blocked = false, lockNoteId, provider: given, now = systemNow, judgeNotice = JUDGE_NOTICE, handoff = followPaymentStart, staysInApp = leavesTheApp }: PaymentPageProps) {
  useRouteAnnouncer(copy.pageName);
  const { presentation } = useFrightView();
  const { turn } = usePageTurn();
  // `pay` awaits the provider, so the `turn` it closed over can be stale by then: the guest may have chosen reduced
  // motion or Lights On while the start was on its way. The latest `turn` is read when the start arrives, and the fright
  // store itself is asked then too (coverAllowedNow), because the latest render may not have seen a change made in the
  // same tick as the resolution.
  const latestTurn = useRef(turn);
  useEffect(() => {
    latestTurn.current = turn;
  }, [turn]);
  // Read once: phase 2 swaps the provider in the factory, never here.
  const [provider] = useState(() => given ?? getPaymentProvider());
  // Owner decision (over design.md's "closed by default"): the page is the last look before paying, so the full
  // breakdown is on the page from the start; the guest can still close it.
  const [closetOpen, setClosetOpen] = useState(true);
  const badge = useHoldBadge(view.expiresAt, now);
  const [payFailed, setPayFailed] = useState(false);
  // What the page shows now, read when a start resolves: a start is followed only while the page is still up, the
  // hold has not lapsed, no price change waits, and the stay and its total are the ones the guest pressed Pay for.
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

  // Phase 2 path: the noop provider is never available, so phase 1 never calls this.
  const pay = async () => {
    const pressed = view;
    // A click after the deadline (a resumed tab whose lapse timer has not fired yet) starts nothing.
    if (!mayPay(pressed)) return;
    setPayFailed(false);
    try {
      const start = await provider.begin(pressed);
      if (!mayPay(pressed)) return;
      // Hands on the glass at the hand-off (R07.9.6): a hand-off that stays in the app (a client-side route change) plays
      // them, under the motion preference as it is now. A hosted checkout leaves by a full page load, which no in-memory
      // turn survives, so that hand-off is only followed: in phase 1 the step to the confirmation is a cut, and in phase 2
      // the confirmation route plays the turn itself on a verified return. Nothing followed shows the note.
      const covered = staysInApp(start) && coverAllowedNow();
      const followed = covered ? latestTurn.current(() => handoff(start), (done) => done) : handoff(start);
      if (!followed) setPayFailed(true);
    } catch {
      if (shown.current !== null) setPayFailed(true);
    }
  };

  const lines = stayLines(view);
  const breakdown = stayBreakdown(view);
  const lead = leadGuestName(view);
  // Resolved by the Worker from the contact field typed (or keyed) as email; the page never guesses.
  const email = view.contactEmail;
  const total = formatMoney(view.total);
  const notice = judgeNotice.trim();
  const available = provider.isAvailable();
  const drawn = presentation === "full";

  return (
    <div data-slot="payment-page" data-presentation={presentation}>
      {/* Candlelight: the room goes dark at its edges and a flame's warmth wavers over the book (scenery, under content). */}
      {drawn ? <div data-part="candlelight" aria-hidden="true" /> : null}
      <h1 tabIndex={-1} data-slot="costume-heading" data-part="plate">
        <span data-slot="costume-name">{copy.plate.costume}</span> <span data-slot="costume-plain">{copy.plate.plain}</span>
      </h1>

      <div data-part="layout">
        <div data-part="sheet">
          {/* A leaf of the book of accounts (amended 2026-11-22, owner feedback): the heading, the sentence of contract, the
              guest's entries as signed (the name in the blood script, dried), the particulars and the balance owing in plain
              type, the closet, the curse clause and the sealed countersignature at the foot. */}
          {drawn ? (
            <div data-part="marginalia" aria-hidden="true">
              {copy.marginalia.map((note, i) => (
                <span key={note} data-part="margin-note" data-at={i}>
                  {note}
                </span>
              ))}
            </div>
          ) : null}
          <h2 data-part="sheet-title" data-slot="costume-heading">
            <span data-slot="costume-name">{copy.sheet.costume}</span> <span data-slot="costume-plain">{copy.sheet.plain}</span>
          </h2>
          <p data-part="terms-clause">{termsClause(view)}</p>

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
                  {/* The name as the guest signed it: the blood script, dried (amended 2026-11-22). Real text: it reads, selects and scales. */}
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

          {/* The total as the book's balance owing, over a double rule (amended 2026-11-22): typeset ink, exact decimals. */}
          <section data-part="total">
            <p data-part="tot">
              <span data-part="k">
                <span data-part="debt-name">{copy.total.costume}</span> <small>{copy.total.label}</small>
              </span>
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

          {/* The terms are signed by the lead guest's thumb and countersigned by the desk (R07.9.1); costume only, figures stay ink. */}
          <Countersign />
        </div>

        <div data-part="fare">
          {/* Below 48rem (the layout's breakpoint) the fare's foot is a bar pinned to the bottom edge; its heading is then for screen readers. */}
          <h2 data-part="k" className="max-[48rem]:sr-only">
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
              available={available}
              blocked={blocked}
              failed={payFailed}
              onPay={pay}
            />
          </div>
          {/* Only while card payment is closed: the demo way to the confirmation, booking and charging nothing. Outside the
              foot, so on a phone it is not part of the bar pinned to the bottom edge but follows the page. Held, as Pay
              is, while a price change waits: no deed is made from a total the guest has not accepted. */}
          {available ? null : <SkipPayment view={view} blocked={blocked} lockNoteId={lockNoteId} />}
        </div>
      </div>
    </div>
  );
}
