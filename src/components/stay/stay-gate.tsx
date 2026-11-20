import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import type { Money } from "../../../shared/schemas/search";
import type { PriceChange, StayView } from "../../../shared/schemas/stay";
import { ApiErrorState } from "../../app/api-error-state";
import type { ApiErrorKind } from "../../app/api-error-kind";
import { classifyApiError } from "../../app/api-error-kind";
import { ApiClientError } from "../../lib/api/client";
import { acknowledgePrice as defaultAcknowledgePrice } from "../../lib/api/stays";
import { hotelUrl } from "../../lib/stay/hotel-url";
import { stayPagePath } from "../../lib/stay/route-for-state";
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

// created and prebooked never rest in phase 1; if one is read, the stay is read again after this pause.
const SETTLE_MS = 1_500;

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

function isInvalidState(err: unknown): boolean {
  return err instanceof ApiClientError && (err.status === 409 || err.body.code === "invalid_state");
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
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [acceptError, setAcceptError] = useState<PriceAcceptError | null>(null);
  const failures = useRef(0);

  const [{ run }] = useState(() => createRunGuard(setBusy));

  const target: StayPage | null =
    view === null
      ? null
      : status === "price"
        ? view.priceChange?.resumeTo === "ready_for_payment"
          ? "payment"
          : "ledger"
        : status === "ledger" || status === "payment"
          ? status
          : null;

  useEffect(() => {
    if (status === "not_found") document.title = `${stayCopy.notFound.plain} - Night Desk`;
    else if (status === "lapse") document.title = "Hold lapsed - Night Desk";
    else document.title = `${PAGE_TITLE[expect]} - Night Desk`;
  }, [status, expect]);

  const resting = view?.state === "created" || view?.state === "prebooked";
  useEffect(() => {
    if (!resting) return;
    const id = setTimeout(() => void refresh(), SETTLE_MS);
    return () => clearTimeout(id);
  }, [resting, refresh]);

  const notFoundHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (status === "not_found") notFoundHeading.current?.focus();
  }, [status]);

  if (status === "loading") {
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

  if (status === "error" || view === null || target === null) {
    return (
      <Scene presentation={presentation}>
        <LoadFailed kind={error ?? { kind: "other" }} onRetry={refresh} now={d.now} />
      </Scene>
    );
  }

  if (target !== expect) return <Navigate to={stayPagePath(target, view.stayId)} replace />;

  const change = status === "price" ? view.priceChange : null;
  const key = changeKey(change);
  const locked = change !== null;
  const dialogOpen = locked && dismissed !== key;

  const accept = async () => {
    await run(async () => {
      if (change === null) return;
      try {
        const next = await d.acknowledgePrice(view.stayId, change.current);
        setAcceptError(null);
        apply(next);
      } catch (err) {
        // A newer price was recorded meanwhile (R06.7.4): read it, and the dialog shows it.
        if (isInvalidState(err)) {
          setAcceptError(null);
          await refresh();
          return;
        }
        const kind = classifyApiError(err);
        failures.current += 1;
        setAcceptError(
          kind.kind === "rate_limited"
            ? { id: failures.current, kind: "rate_limited", retryAfter: kind.retryAfter }
            : { id: failures.current, kind: "quiet" },
        );
      }
    });
  };
  // Another room: back to this hotel's page with the same search; no call, the stay is left to lapse (R06.7.5).
  const choose = () => navigate(hotelUrl(view));

  const gate: StayGateApi = { view, apply, refresh, run, busy, locked, lockNoteId, now: d.now };

  return (
    <Scene presentation={presentation}>
      {change !== null ? (
        <PriceShiftBanner
          change={change}
          onAccept={accept}
          onChoose={choose}
          error={dialogOpen ? null : acceptError}
          noteId={lockNoteId}
          acceptRef={bannerAccept}
          now={d.now}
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
          error={dialogOpen ? acceptError : null}
          pending={busy}
          finalFocus={() => bannerAccept.current}
          now={d.now}
        />
      ) : null}
    </Scene>
  );
}

function Scene({ presentation, children }: { presentation: string; children: ReactNode }) {
  return (
    <div data-slot="stay-scene" data-presentation={presentation}>
      {children}
    </div>
  );
}

/** A stay that could not be read: ApiErrorState for its three guest-facing kinds, else the plain failure. */
function LoadFailed({ kind, onRetry, now }: { kind: ApiErrorKind; onRetry: () => Promise<void>; now: () => number }) {
  const headingId = useId();
  if (kind.kind !== "other") {
    return (
      <div data-slot="stay-notice" data-kind="error">
        <ApiErrorState kind={kind} onRetry={onRetry} now={now} />
      </div>
    );
  }
  return (
    <section data-slot="stay-notice" data-kind="error" aria-labelledby={headingId}>
      <h2 id={headingId} data-slot="costume-heading">
        <span data-slot="costume-name">{stayCopy.failed.costume}</span>{" "}
        <span data-slot="costume-plain">{stayCopy.failed.plain}</span>
      </h2>
      <Button variant="primary" onClick={() => onRetry()}>
        {stayCopy.failed.action}
      </Button>
    </section>
  );
}

export default StayGate;
