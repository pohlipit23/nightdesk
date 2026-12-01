import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, Navigate, useLocation, useParams, useSearchParams } from "react-router";
import { classifyApiError, type ApiErrorKind } from "../../app/api-error-kind";
import DeedOfStay from "../../components/deed/deed-of-stay";
import { LapsePage } from "../../components/stay/lapse-page";
import { LoadFailed, stayRetryAfter } from "../../components/stay/stay-gate";
import { stayCopy } from "../../components/stay/stay-copy";
import { ApiClientError } from "../../lib/api/client";
import { checkPayment as checkPaymentApi } from "../../lib/api/stays";
import { deedFromStay } from "../../lib/stay/deed-from-stay";
import { forgetPayPress, payPressedThisVisit } from "../../lib/stay/pay-press";
import { hotelUrl } from "../../lib/stay/hotel-url";
import { stayPagePath } from "../../lib/stay/route-for-state";
import { useStay, type StayTimers, type UseStayDeps } from "../../lib/stay/use-stay";
import { useSound } from "../../sound/use-sound";
import { useFrightView } from "../../theme/fright";
import { deedWords } from "../../../shared/deed";
import type { DeedProps } from "../../../shared/deed";
import { StayIdSchema, type StayView } from "../../../shared/schemas/stay";
import { bookingFailedNote, confirmationCopy } from "./copy";
import { DEMO_CONFIRMATION_PATH, demoDeedOf } from "./demo-state";
import { scareLatchStart, SCRAPE_EVERY_MS, SCRAPE_FIRST_MS, SCRAPE_MAX, stepScareLatch } from "./booking-wait";
import BookingWaitScene from "./booking-wait-scene";
import ConfirmedScare from "./confirmed-scare";
import "../../components/stay/stay.css";
import "./confirmation.css";
import "./lift.css";

/**
 * `/confirmation/:stayId`: where a stay that is being booked, booked or refused by the hotel is read (R08.6.3).
 *
 * - A stay id the Worker could have issued reads the live stay (`useStay`, which keeps reading while it is paying or
 *   being booked): a plain waiting state, the Deed of stay with the partner's booking code once it is confirmed, and a
 *   message with its next step when the hotel refuses. A stay in any other state is sent to the page it belongs on.
 * - Anything else shows only the not-found notice, the same one the stay gate shows, and makes no request.
 *
 * (amended 2026-11-22, owner feedback) The reserved demo address is the one exception: "Skip payment (demo)" on the
 * payment page comes here with a deed built from that stay in the location's state (demo-state.ts). It is shown with a
 * note and a stamp that say it is a demonstration, and nothing here makes a request.
 */
export default function ConfirmationRoute() {
  const location = useLocation();
  const { stayId = "" } = useParams();
  if (location.pathname === DEMO_CONFIRMATION_PATH) {
    // Only the reserved demo address reads a demo deed: a real stay id never shows one, whatever its history entry holds.
    const demo = demoDeedOf(location.state);
    return demo === null ? <NotConfirmed /> : <DemoConfirmation deed={demo} />;
  }
  return StayIdSchema.safeParse(stayId).success ? <ConfirmationStay key={stayId} stayId={stayId} /> : <NotConfirmed />;
}

function Scene({ children }: { children: ReactNode }) {
  const { presentation } = useFrightView();
  return (
    <div data-slot="stay-scene" data-presentation={presentation}>
      {children}
    </div>
  );
}

function NotConfirmed() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${stayCopy.notFound.plain} - Night Desk`;
    heading.current?.focus();
  }, []);
  return (
    <Scene>
      <section data-slot="stay-notice" data-kind="not-found">
        <h1 ref={heading} tabIndex={-1} data-slot="costume-heading">
          <span data-slot="costume-name">{stayCopy.notFound.costume}</span> <span data-slot="costume-plain">{stayCopy.notFound.plain}</span>
        </h1>
        <Link to="/" data-part="action">
          {stayCopy.notFound.action}
        </Link>
      </section>
    </Scene>
  );
}

/** What the polite live region says for the stay in front of the guest; empty while it loads or moves to another page. */
function announcementFor(view: StayView | null, onThisPage: boolean): string {
  if (view === null || !onThisPage) return "";
  switch (view.state) {
    case "paying":
      return confirmationCopy.paying.note;
    case "booking":
      return confirmationCopy.waiting.note;
    case "confirmed":
      return confirmationCopy.confirmed.announcement;
    case "booking_failed":
      return confirmationCopy.failed.announcement;
    default:
      return "";
  }
}

export interface ConfirmationDeps extends UseStayDeps {
  /** Test seam over `POST /api/stays/:id/payment/check`. */
  checkPayment?: (stayId: string) => Promise<StayView>;
  /** Test seam for the lift's own timers (the roof scrape and the scare), apart from the stay's reads. */
  sceneTimers?: StayTimers;
}

const browserSceneTimers: StayTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export interface ConfirmationStayProps {
  stayId: string;
  /** Test seams for the stay hook (its reads, clock and timers) and the payment check. */
  deps?: ConfirmationDeps;
}

type CheckProblem = { error: ApiErrorKind; n: number };

/**
 * A return from the hosted page (`?payment=return`, R08.6.4) asks the Worker to read the payment, once. The Worker
 * reads its own record of the provider's session and answers with the stay, so nothing in the address is proof of
 * payment; an address anyone types gets a 409 or the stay as it is. The query is removed at once (`replace`), and a ref
 * keeps a second effect run (React StrictMode) from asking twice; the Worker also settles a repeated check once.
 * Without the flag a stay that is `paying` is only read again: no check is made on a guess.
 * A check that fails for a reason the guest can act on (a rate limit, a lost session, an unreadable answer) shows the
 * shared notice with a retry, because nothing else would move a paying stay on (there is no webhook).
 */
function useReturnCheck(stayId: string, check: (stayId: string) => Promise<StayView>, apply: (view: StayView) => void, refresh: () => Promise<void>) {
  const [search, setSearch] = useSearchParams();
  const [returned] = useState(() => search.get("payment") === "return");
  const [problem, setProblem] = useState<CheckProblem | null>(null);
  const started = useRef(false);
  const failures = useRef(0);
  const run = useCallback(async () => {
    setProblem(null);
    try {
      apply(await check(stayId));
    } catch (err) {
      // The stay is not one this check applies to (404, 409): read it and let the page route by what it is.
      if (err instanceof ApiClientError && (err.status === 404 || err.status === 409)) {
        await refresh();
        return;
      }
      failures.current += 1;
      const kind = classifyApiError(err);
      setProblem({ error: kind.kind === "rate_limited" ? { kind: "rate_limited", retryAfter: stayRetryAfter(err, kind.retryAfter) } : kind, n: failures.current });
    }
  }, [apply, check, refresh, stayId]);
  useEffect(() => {
    if (!returned || started.current) return;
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
  }, [returned, run, setSearch]);
  return { problem, retry: run };
}

/** The live confirmation of one stay. Exported with its seams for tests; the route builds it from the URL. */
export function ConfirmationStay({ stayId, deps }: ConfirmationStayProps) {
  const [now] = useState(() => deps?.now ?? (() => Date.now()));
  const [check] = useState(() => deps?.checkPayment ?? checkPaymentApi);
  const { status, view, error, refresh, apply } = useStay(stayId, deps);
  const returnCheck = useReturnCheck(stayId, check, apply, refresh);
  // Each failed read gets its own number, so a second rate limit starts a fresh countdown.
  const [seen, setSeen] = useState<{ error: typeof error; n: number }>({ error, n: 0 });
  if (seen.error !== error) setSeen({ error, n: seen.n + 1 });

  const onThisPage = status === "confirmation";
  const { presentation } = useFrightView();
  const scare = useScare(stayId, onThisPage ? (view?.state ?? null) : null, view, presentation === "full", deps?.sceneTimers);
  // One live region for the whole page, so a change of state is announced although the notice that said the old one
  // is replaced by another element. Each state's heading also takes focus when it appears.
  const live = (
    <p role="status" aria-live="polite" className="sr-only" data-part="live">
      {announcementFor(view, onThisPage)}
    </p>
  );

  let body: ReactNode;
  if (status === "not_found") {
    body = <NotConfirmed />;
  } else if (returnCheck.problem !== null && status !== "lapse" && (view === null || view.state === "paying")) {
    const { error: problem, n } = returnCheck.problem;
    body = (
      <Scene>
        <LoadFailed key={`${problem.kind}-${n}`} kind={problem} onRetry={returnCheck.retry} now={now} />
      </Scene>
    );
  } else if (status === "lapse" && view !== null) {
    body = (
      <Scene>
        <LapsePage view={view} />
      </Scene>
    );
  } else if (status === "ledger" && view !== null) {
    body = <Navigate to={stayPagePath("ledger", view.stayId)} replace />;
  } else if (status === "payment" && view !== null) {
    body = <Navigate to={stayPagePath("payment", view.stayId)} replace />;
  } else if (status === "price" && view !== null) {
    body = <Navigate to={stayPagePath(view.priceChange?.resumeTo === "ready_for_payment" ? "payment" : "ledger", view.stayId)} replace />;
  } else if (status === "error" || (status === "confirmation" && view === null)) {
    body = (
      <Scene>
        <LoadFailed key={error?.kind === "rate_limited" ? `rate_limited-${seen.n}` : (error?.kind ?? "other")} kind={error ?? { kind: "other" }} onRetry={refresh} now={now} />
      </Scene>
    );
  } else if (status === "confirmation" && view !== null) {
    body = <ConfirmationOf view={view} />;
  } else {
    body = (
      <Scene>
        <div data-slot="stay-notice" data-kind="loading">
          <p>{stayCopy.loading}</p>
        </div>
      </Scene>
    );
  }

  return (
    <>
      {live}
      {body}
      {scare.playing ? <ConfirmedScare timers={scare.timers} onEnd={scare.end} /> : null}
    </>
  );
}

/**
 * The lift's clock on this page (Witching Hour only). Every state the page shows is fed to the latch, so the scare
 * plays once, when this visit saw the stay waiting and then confirmed, or when the guest pressed Pay for this stay in
 * this browser visit (the booking may be confirmed before the first read; amended 2026-12-01, owner). The press is read
 * once at mount and forgotten once the stay shows a final state and the scare is no longer owed, so a reload after
 * that does not scare. (amended 2026-12-01, owner: the scare is always shown, however fast or slow the booking was.)
 * A fired latch arms the scare, and it plays as soon as the Deed is there to show and the document is visible: a
 * booking confirmed while the tab was hidden scares when the guest comes back, and the press is kept until then, so a
 * reload in between still scares. At Lights On an armed scare is dropped and the press forgotten; Lights On also ends
 * a scare that is playing. While the stay waits, something scrapes across the roof now and then; a move from paying
 * to booking does not restart that schedule.
 */
function useScare(stayId: string, shown: StayView["state"] | null, view: StayView | null, full: boolean, seam: StayTimers | undefined) {
  const [timers] = useState(() => seam ?? browserSceneTimers);
  const [latch, setLatch] = useState(() => scareLatchStart(payPressedThisVisit(stayId)));
  const [armed, setArmed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(() => document.visibilityState !== "hidden");
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  const final = shown === "confirmed" || shown === "booking_failed";
  if (shown !== null && shown !== latch.previous) {
    const step = stepScareLatch(latch, shown);
    setLatch(step.latch);
    if (step.fire) setArmed(full);
  }
  if (armed && !full) setArmed(false);
  if (armed && full && visible && view !== null && deedFromStay(view) !== null) {
    setArmed(false);
    setPlaying(true);
  }
  useEffect(() => {
    if (final && !armed) forgetPayPress(stayId);
  }, [final, armed, stayId]);
  if (playing && !full) setPlaying(false);
  const end = useCallback(() => setPlaying(false), []);

  const { play } = useSound();
  const playRef = useRef(play);
  useEffect(() => {
    playRef.current = play;
  }, [play]);
  const scrapes = useRef(0);
  const scraping = full && (shown === "paying" || shown === "booking");
  useEffect(() => {
    if (!scraping) return;
    let handle: unknown = null;
    const next = (ms: number) => {
      if (scrapes.current >= SCRAPE_MAX) return;
      handle = timers.set(() => {
        handle = null;
        scrapes.current += 1;
        playRef.current("roof-scrape");
        next(SCRAPE_EVERY_MS);
      }, ms);
    };
    next(scrapes.current === 0 ? SCRAPE_FIRST_MS : SCRAPE_EVERY_MS);
    return () => {
      if (handle !== null) timers.clear(handle);
    };
  }, [scraping, timers]);

  return { playing: playing && full, end, timers };
}

/** A stay that belongs on this page: waiting, booked or refused. */
function ConfirmationOf({ view }: { view: StayView }) {
  switch (view.state) {
    case "paying":
      return <Waiting words={confirmationCopy.paying} stage="paying" />;
    case "booking":
      return <Waiting words={confirmationCopy.waiting} stage="booking" />;
    case "confirmed":
      return <Confirmed view={view} />;
    case "booking_failed":
      return <BookingFailed view={view} />;
    default:
      // routeForState sends every other state to its own page before it gets here.
      return null;
  }
}

/**
 * The waiting state: nothing to press, and the page reads the stay again by itself. At Witching Hour the lift rides
 * down with its floor needle at the stay's state (paying, then booking), and one coin cue plays when the page first
 * shows payment taken. It never holds the Deed back: the next read replaces this notice whatever the lift is doing.
 */
function Waiting({ words, stage }: { words: { costume: string; plain: string; note: string; hint: string }; stage: "paying" | "booking" }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { presentation } = useFrightView();
  const { play } = useSound();
  const coined = useRef(false);
  useEffect(() => {
    document.title = `${words.plain} - Night Desk`;
    heading.current?.focus();
  }, [words.plain]);
  useEffect(() => {
    if (coined.current) return;
    coined.current = true;
    play("coin-drop");
  }, [play]);
  // At Witching Hour the lift fills the screen and its plate says the status; the notice's words stay in the DOM,
  // visually hidden, so focus and what is read out do not change (lift.css, `data-lift`).
  const drawn = presentation === "full";
  return (
    <Scene>
      {drawn ? <BookingWaitScene stage={stage} /> : null}
      <section data-slot="stay-notice" data-kind="waiting" data-lift={drawn ? "" : undefined} aria-busy="true">
        <h1 ref={heading} tabIndex={-1} data-slot="costume-heading">
          <span data-slot="costume-name">{words.costume}</span> <span data-slot="costume-plain">{words.plain}</span>
        </h1>
        <p data-part="note">{words.note}</p>
        <p data-part="note">{words.hint}</p>
      </section>
    </Scene>
  );
}

/**
 * The hotel refused the booking: what happened, what it cost the guest as far as the stay knows, and the next step.
 * At Witching Hour the lift hangs between floors, dark and still.
 */
function BookingFailed({ view }: { view: StayView }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { presentation } = useFrightView();
  useEffect(() => {
    document.title = `${confirmationCopy.failed.plain} - Night Desk`;
    heading.current?.focus();
  }, []);
  const drawn = presentation === "full";
  return (
    <Scene>
      {drawn ? <BookingWaitScene stage="stopped" /> : null}
      <section data-slot="stay-notice" data-kind="booking-failed" data-lift={drawn ? "" : undefined}>
        <h1 ref={heading} tabIndex={-1} data-slot="costume-heading">
          <span data-slot="costume-name">{confirmationCopy.failed.costume}</span> <span data-slot="costume-plain">{confirmationCopy.failed.plain}</span>
        </h1>
        <p data-part="note">{bookingFailedNote(view.payment)}</p>
        <Link to={hotelUrl(view)} data-part="action">
          {confirmationCopy.failed.action}
        </Link>
      </section>
    </Scene>
  );
}

/** The booked stay: the Deed of stay with the partner's booking code, and the way to a new search. */
function Confirmed({ view }: { view: StayView }) {
  const deed = deedFromStay(view);
  // The shared schema gives a confirmed stay its booking, so there is always a deed. Without a code there is nothing
  // to sign, and the desk is still confirming.
  if (deed === null) return <Waiting words={confirmationCopy.waiting} stage="booking" />;
  return <DeedScene deed={deed} />;
}

/** The confirmation scene: candlelight over the desk, the deed, and the way back (redesigned Alt A). */
function DeedScene({ deed, demo = false }: { deed: DeedProps; demo?: boolean }) {
  const { presentation } = useFrightView();
  const drawn = presentation === "full";
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    document.title = demo
      ? `${deedWords.heading.costume}, ${deedWords.demo.plain.toLowerCase()} - Night Desk`
      : `${deedWords.heading.costume}, ${deedWords.heading.plain.toLowerCase()} - Night Desk`;
    root.current?.querySelector<HTMLElement>('[data-slot="deed"] h1')?.focus();
  }, [demo]);
  return (
    <div data-slot="stay-scene" data-presentation={presentation}>
      <div ref={root} data-slot="confirmation" data-demo={demo ? "" : undefined} data-presentation={presentation}>
        {drawn ? <div data-part="candlelight" aria-hidden="true" /> : null}
        {demo ? <p data-part="demo-note">{deedWords.demo.note}</p> : null}
        <DeedOfStay {...deed} demo={demo} />
        <div data-part="foot-bar">
          {/* The demo replaces its entry, so Back after starting again does not reopen the deed with the guest's name in it. */}
          <Link to="/" replace={demo} data-part="again">
            {demo ? deedWords.demo.again : confirmationCopy.confirmed.again}
          </Link>
          {drawn ? (
            <span data-part="filed-note" aria-hidden="true">
              Filed at the Night Desk · Copy retained
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** The demo confirmation: the deed made from the payment page's stay, marked as a demonstration. */
function DemoConfirmation({ deed }: { deed: DeedProps }) {
  return <DeedScene deed={deed} demo />;
}
