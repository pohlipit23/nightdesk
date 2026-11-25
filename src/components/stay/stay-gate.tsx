import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import type { Money } from "../../../shared/schemas/search";
import { formatMoney, WHOLE } from "../../../shared/money";
import type { PriceChange, StayView } from "../../../shared/schemas/stay";
import { ApiErrorState } from "../../app/api-error-state";
import type { ApiErrorKind } from "../../app/api-error-kind";
import { classifyApiError, DEFAULT_RETRY_AFTER_SEC } from "../../app/api-error-kind";
import { ApiClientError } from "../../lib/api/client";
import { acknowledgePrice as defaultAcknowledgePrice } from "../../lib/api/stays";
import { hotelUrl } from "../../lib/stay/hotel-url";
import { stayConfirmationPath, stayPagePath } from "../../lib/stay/route-for-state";
import { useStay, type UseStayDeps } from "../../lib/stay/use-stay";
import { useFrightView } from "../../theme/fright";
import { Button } from "../button";
import { LapsePage } from "./lapse-page";
import type { PriceAcceptError } from "./price-actions";
import { PriceShiftBanner } from "./price-shift-banner";
import { PriceShiftDialog } from "./price-shift-dialog";
import { stayCopy } from "./stay-copy";
import "./stay.css";

export type StayPage = "ledger" | "payment";

/** What a page inside the gate gets besides the view. */
export interface StayGateApi {
  view: StayView;
  /** Takes the view a mutation returned; the gate routes by its state. */
  apply(view: StayView): void;
  /** Re-reads the stay, for example after `invalid_state`; the gate then routes by the new state. */
  refresh(): Promise<void>;
  /**
   * Runs one mutation of this stay. Only one runs at a time: while one is on its way, another is refused and
   * resolves `false` at once (R06.1.5 on the guest's side). Resolves `true` once the task has settled.
   */
  run(task: () => Promise<void>): Promise<boolean>;
  /** True while a mutation runs. */
  busy: boolean;
  /** True while a changed price waits for an answer: every forward action is aria-disabled (R06.7.2). */
  locked: boolean;
  /** The id of the note that says why, for the forward actions' aria-describedby while locked. */
  lockNoteId: string;
  now: () => number;
}

export interface StayGateDeps extends UseStayDeps {
  acknowledgePrice?: (id: string, total: Money) => Promise<StayView>;
}

export interface StayGateProps {
  stayId: string;
  expect: StayPage;
  children: (view: StayView, apply: (view: StayView) => void, gate: StayGateApi) => ReactNode;
  deps?: StayGateDeps;
}

const PAGE_TITLE: Readonly<Record<StayPage, string>> = { ledger: "Guest details", payment: "Payment" };

// created and prebooked never rest in phase 1; while one is read, the stay is read again after each pause, a
// bounded number of times, and the guest sees the loading notice meanwhile.
const SETTLE_MS = 1_500;
const SETTLE_READS = 8;
// The stay API's own limit for retryAfter (R06.10.8), kept whole instead of the shorter shell-wide cap.
const MAX_STAY_RETRY_AFTER_SEC = 3600;

/** One mutation at a time: a task started while another runs is refused at once. */
export function createRunGuard(onBusy: (busy: boolean) => void) {
  let running = false;
  return {
    async run(task: () => Promise<void>): Promise<boolean> {
      if (running) return false;
      running = true;
      onBusy(true);
      try {
        await task();
      } finally {
        running = false;
        onBusy(false);
      }
      return true;
    },
  };
}

function changeKey(change: PriceChange | null): string | null {
  return change === null ? null : `${change.previous.amount}:${change.current.amount}:${change.current.currency}:${change.resumeTo}`;
}

/** The wait a rate limit asks for, in whole seconds, from the stay API's body (up to an hour). */
export function stayRetryAfter(err: unknown, fallback: number): number {
  const raw = err instanceof ApiClientError ? err.body.retryAfter : undefined;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  return Math.min(MAX_STAY_RETRY_AFTER_SEC, Math.max(0, Math.ceil(raw)));
}

/**
 * Routes one stay by its state for the ledger and the payment page (R06.3.5): loading, not found, the lapse page,
 * a load error with ApiErrorState (the countdown for a rate limit, R06.10.12), and the page itself. A stay that
 * belongs on the other page is sent there with `replace`. While the price has shifted, the page the stay resumes
 * to is shown with every forward action held, under the Price_Shift_Dialog (R06.7.1, R06.7.2).
 */
export function StayGate({ stayId, expect, children, deps = {} }: StayGateProps) {
  const [d] = useState(() => ({ now: deps.now ?? (() => Date.now()), acknowledgePrice: deps.acknowledgePrice ?? defaultAcknowledgePrice }));
  const stay = useStay(stayId, deps);
  const { status, view, error, apply, refresh } = stay;
  const { presentation } = useFrightView();
  const navigate = useNavigate();
  const lockNoteId = useId();
  const bannerAccept = useRef<HTMLButtonElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  // The last failed answer, with the quote it answered: it is shown only while that quote still waits.
  const [acceptError, setAcceptError] = useState<{ key: string | null; error: PriceAcceptError } | null>(null);
  // After a refused accept and a fresh read: which quote was refused, and a counter so each read is announced.
  const [refused, setRefused] = useState<{ key: string | null; n: number }>({ key: null, n: 0 });
  const [afterAccept, setAfterAccept] = useState(0);
  const failures = useRef(0);
  const [settleReads, setSettleReads] = useState(0);
  // Each failed read gets its own number, so a second rate limit starts a fresh countdown.
  const [seen, setSeen] = useState<{ error: ApiErrorKind | null; n: number }>({ error, n: 0 });
  if (seen.error !== error) setSeen({ error, n: seen.n + 1 });

  const [{ run }] = useState(() => createRunGuard(setBusy));

  const target = pageFor(status, view);

  useEffect(() => {
    if (status === "not_found") document.title = `${stayCopy.notFound.plain} - Night Desk`;
    else if (status === "lapse") document.title = `${lapseTitle(view)} - Night Desk`;
    else document.title = `${PAGE_TITLE[expect]} - Night Desk`;
  }, [status, expect, view]);

  // One read at a time: a read is counted once it has finished, and only then is the next one armed, up to
  // SETTLE_READS times. The loading notice stays while the last read is on its way.
  // Only on the page the stay belongs to: the payment route sends such a stay to the ledger at once, which settles it.
  const settling = target === expect && status !== "error" && view !== null && (view.state === "created" || view.state === "prebooked");
  const settleRead = useRef<{ inFlight: boolean; mounted: boolean }>({ inFlight: false, mounted: true });
  useEffect(() => {
    const s = settleRead.current;
    s.mounted = true;
    return () => {
      s.mounted = false;
    };
  }, []);
  useEffect(() => {
    const s = settleRead.current;
    if (!settling || settleReads >= SETTLE_READS || s.inFlight) return;
    const id = setTimeout(() => {
      s.inFlight = true;
      void refresh().then(() => {
        s.inFlight = false;
        if (s.mounted) setSettleReads((n) => n + 1);
      });
    }, SETTLE_MS);
    return () => clearTimeout(id);
  }, [settling, settleReads, refresh]);

  const notFoundHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (status === "not_found") notFoundHeading.current?.focus();
  }, [status]);

  // An accepted price that keeps the guest on this page removes the focused answer; focus goes to the page heading.
  useEffect(() => {
    if (afterAccept === 0) return;
    const active = document.activeElement;
    if (active === null || active === document.body || !active.isConnected) scene.current?.querySelector<HTMLElement>("h1")?.focus();
  }, [afterAccept]);

  const unsettled = settling && settleReads < SETTLE_READS;
  if (status === "loading" || unsettled) {
    return (
      <Scene presentation={presentation}>
        <div data-slot="stay-notice" data-kind="loading">
          <p role="status">{stayCopy.loading}</p>
        </div>
      </Scene>
    );
  }

  if (status === "not_found") {
    return (
      <Scene presentation={presentation}>
        <section data-slot="stay-notice" data-kind="not-found">
          <h1 ref={notFoundHeading} tabIndex={-1} data-slot="costume-heading">
            <span data-slot="costume-name">{stayCopy.notFound.costume}</span>{" "}
            <span data-slot="costume-plain">{stayCopy.notFound.plain}</span>
          </h1>
          <Link to="/" data-part="action">
            {stayCopy.notFound.action}
          </Link>
        </section>
      </Scene>
    );
  }

  if (status === "lapse" && view !== null) {
    return (
      <Scene presentation={presentation}>
        <LapsePage view={view} />
      </Scene>
    );
  }

  // A stay that is paying, being booked, booked or refused by the hotel is read on the confirmation page (R08.6.3).
  if (status === "confirmation" && view !== null) return <Navigate to={stayConfirmationPath(view.stayId)} replace />;

  if (status === "error" || view === null || target === null) {
    return (
      <Scene presentation={presentation}>
        <LoadFailed
          // A rate limit needs a fresh notice per failure (its countdown); another kind of failure gets a fresh notice
          // too, so focus moves to it and it is announced. A repeat of the same kind keeps its notice and its count.
          key={error?.kind === "rate_limited" ? `rate_limited-${seen.n}` : (error?.kind ?? "other")}
          kind={error ?? { kind: "other" }}
          onRetry={() => {
            setSettleReads(0);
            return refresh();
          }}
          now={d.now}
        />
      </Scene>
    );
  }

  if (target !== expect) return <Navigate to={stayPagePath(target, view.stayId)} replace />;

  const change = status === "price" ? view.priceChange : null;
  // Whole-unit prices on every page but payment, which keeps exact cents (amended 2026-11-22).
  const whole = expect !== "payment";
  const key = changeKey(change);
  const locked = change !== null;
  const dialogOpen = locked && dismissed !== key;

  const accept = async () => {
    await run(async () => {
      if (change === null) return;
      try {
        const next = await d.acknowledgePrice(view.stayId, change.current);
        setAcceptError(null);
        setRefused({ key: null, n: 0 });
        apply(next);
        setAfterAccept((n) => n + 1);
      } catch (err) {
        // A rate limit keeps the answer on screen with its countdown.
        if (classifyApiError(err).kind === "rate_limited") {
          failures.current += 1;
          const id = failures.current;
          const seconds = stayRetryAfter(err, DEFAULT_RETRY_AFTER_SEC);
          setAcceptError({ key, error: { id, kind: "rate_limited", until: d.now() + seconds * 1000, seconds } });
          return;
        }
        // Any other failure: a newer price was recorded meanwhile (R06.7.4), the stay moved on, or the answer was
        // saved before its reply was lost. Read it
        // again through the stay hook (in sequence with its other reads, so a 404 is not found and a 429 its
        // countdown) and route by what the desk holds. Only a read that still shows the same quote says the answer
        // did not go through; a newer quote is announced. A price prompt the read removes takes the focus with it,
        // so focus goes to the page heading.
        setAcceptError(null);
        await refresh();
        setRefused((r) => ({ key, n: r.n + 1 }));
        setAfterAccept((n) => n + 1);
      }
    });
  };
  // Another room: back to this hotel's page with the same search; no call, the stay is left to lapse (R06.7.5).
  const choose = () => navigate(hotelUrl(view));

  // An answer refused because the stay moved on, read again and still asking the same quote: the answer did not go
  // through. Said visibly on whichever surface is in front (dialog or banner), so the guest can answer again.
  const staleRefusal: PriceAcceptError | null = refused.n > 0 && refused.key === key ? { id: -refused.n, kind: "quiet" } : null;
  const shownError = (acceptError !== null && acceptError.key === key ? acceptError.error : null) ?? staleRefusal;

  const gate: StayGateApi = { view, apply, refresh, run, busy, locked, lockNoteId, now: d.now };

  return (
    <Scene presentation={presentation} sceneRef={scene}>
      {change !== null ? (
        <PriceShiftBanner
          change={change}
          onAccept={accept}
          onChoose={choose}
          error={dialogOpen ? null : shownError}
          noteId={lockNoteId}
          acceptRef={bannerAccept}
          busy={busy}
          now={d.now}
          whole={whole}
        />
      ) : null}
      {children(view, apply, gate)}
      {change !== null ? (
        <PriceShiftDialog
          change={change}
          open={dialogOpen}
          onDismiss={() => setDismissed(key)}
          onAccept={accept}
          onChoose={choose}
          error={dialogOpen ? shownError : null}
          pending={busy}
          announce={refusedAnnouncement(refused, key, change, whole)}
          announceKey={refused.n}
          finalFocus={() => bannerAccept.current}
          now={d.now}
          whole={whole}
        />
      ) : null}
    </Scene>
  );
}

function refusedAnnouncement(refused: { key: string | null; n: number }, key: string | null, change: PriceChange, whole: boolean): string {
  // The same quote still waiting is said by the price actions' own note and alert; only a newer quote is said here.
  if (refused.n === 0 || refused.key === key) return "";
  return `${stayCopy.price.changedAgain} ${whole ? formatMoney(change.current, WHOLE) : formatMoney(change.current)}.`;
}

/** The document title for the lapse page, from the same variant as its heading: no hold lapsed when none was placed. */
function lapseTitle(view: StayView | null): string {
  if (view?.state !== "failed") return "Hold lapsed";
  return view.failure === "hold_failed" ? stayCopy.lapse.holdFailed.plain : stayCopy.lapse.unavailable.plain;
}

/** The page a readable stay belongs on, or null when it is not one of the two pages. */
function pageFor(status: string, view: StayView | null): StayPage | null {
  if (view === null) return null;
  if (status === "price") return view.priceChange?.resumeTo === "ready_for_payment" ? "payment" : "ledger";
  if (status === "ledger" || status === "payment") return status;
  return null;
}

function Scene({ presentation, children, sceneRef }: { presentation: string; children: ReactNode; sceneRef?: Ref<HTMLDivElement> }) {
  return (
    <div ref={sceneRef} data-slot="stay-scene" data-presentation={presentation}>
      {children}
    </div>
  );
}

/**
 * A stay that could not be read: ApiErrorState for its three guest-facing kinds, else the plain failure. The
 * notice takes focus when it appears, so the change of page is announced with its way out.
 */
export function LoadFailed({ kind, onRetry, now }: { kind: ApiErrorKind; onRetry: () => Promise<void>; now: () => number }) {
  const headingId = useId();
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, []);
  return (
    <section ref={box} tabIndex={-1} data-slot="stay-notice" data-kind="error" aria-label={stayCopy.failed.region}>
      {kind.kind !== "other" ? (
        <ApiErrorState kind={kind} onRetry={onRetry} now={now} />
      ) : (
        <>
          <h2 id={headingId} data-slot="costume-heading">
            <span data-slot="costume-name">{stayCopy.failed.costume}</span>{" "}
            <span data-slot="costume-plain">{stayCopy.failed.plain}</span>
          </h2>
          <Button variant="primary" onClick={() => onRetry()}>
            {stayCopy.failed.action}
          </Button>
        </>
      )}
    </section>
  );
}

export default StayGate;