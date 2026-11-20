// The notices of the results page: every row of the design's Error Handling table that lands here. Each
// is a parchment notice with its costume line and plain meaning, and its way out. No message blames the
// guest, and none is raked. The page's live region announces them; these are not live regions.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { classifyApiError } from "../../app/api-error-kind";
import { ApiErrorState } from "../../app/api-error-state";
import { useCountdown } from "../../app/use-countdown";
import { Button } from "../../components/button";
import CostumeHeading from "../../components/costume-heading";
import { ApiClientError } from "../../lib/api/client";
import { errorNotice, ignoredFiltersText, notices, rateLimitedCountdown, resultsCopy } from "./copy";
import type { NoticeText } from "./copy";
import { hasCountdown } from "./search-run";
import type { SearchOutcome, SearchRun } from "./types";

export interface SearchNoticesProps {
  run: SearchRun;
  restored: "no" | "fresh" | "expired";
  /** True while the search has a filter set. */
  filtered: boolean;
  /** True after a "Show more hotels" request failed, when the list does not show the line itself. */
  moreError?: boolean;
  onKnockAgain(): Promise<SearchOutcome>;
  /** The one automatic retry at the end of a rate-limit countdown. */
  onAutoRetry(): Promise<SearchOutcome>;
  onChangeDates(): void;
  onClearFilters(): void;
  now?: () => number;
}

// "Knock again" with its plain meaning "Search again" as visible small text (R04.4.9). A costume Button is
// named by the costume word, then the plain meaning: "Knock again, search again", so the name holds the
// visible text in the order shown (WCAG 2.5.3, coordinator rule 2026-11-21).
export function costumeName(text: string, small: string): string {
  return `${text}, ${small.charAt(0).toLowerCase()}${small.slice(1)}`;
}

function KnockAgain({ onPress }: { onPress(): Promise<SearchOutcome> }) {
  const { text, small } = resultsCopy.knockAgain;
  return (
    <Button data-part="knock-again" aria-label={costumeName(text, small)} onClick={async () => void (await onPress())}>
      <span>{text}</span>{" "}
      <small>{small}</small>
    </Button>
  );
}

function Notice({ kind, text, children }: { kind: string; text: NoticeText; children?: ReactNode }) {
  return (
    <section data-slot="search-notice" data-kind={kind}>
      {text.costume !== null ? <CostumeHeading level={2} costume={text.costume} plain={text.plain} /> : <p>{text.plain}</p>}
      {children ? <div data-part="actions">{children}</div> : null}
    </section>
  );
}

const monotonicNow = () => performance.now();

function RateLimitCountdown({
  retryAfter,
  onAutoRetry,
  now,
}: {
  retryAfter: number;
  onAutoRetry(): Promise<SearchOutcome>;
  now?: () => number;
}) {
  // Elapsed time only, on a monotonic clock, so a wall-clock jump cannot cut the wait short.
  const left = useCountdown(retryAfter, now ?? monotonicNow);
  const fired = useRef(false);
  useEffect(() => {
    if (left > 0 || fired.current) return;
    fired.current = true;
    void onAutoRetry();
  }, [left, onAutoRetry]);
  return (
    <section data-slot="search-notice" data-kind="rate-limited">
      <CostumeHeading level={2} costume={notices.rateLimited.costume} plain={<span data-part="countdown">{rateLimitedCountdown(Math.max(left, 1))}</span>} />
    </section>
  );
}

export function SearchNotices({
  run,
  restored,
  filtered,
  moreError = false,
  onKnockAgain,
  onAutoRetry,
  onChangeDates,
  onClearFilters,
  now,
}: SearchNoticesProps) {
  const items: ReactNode[] = [];

  if (restored === "expired" && run.status === "searching") {
    items.push(<Notice key="expired" kind="expired" text={notices.expired} />);
  }

  if (run.status === "empty") {
    items.push(
      <Notice key="empty" kind="empty" text={filtered ? notices.emptyFiltered : notices.empty}>
        <Button data-part="change-dates" onClick={onChangeDates}>
          {resultsCopy.changeDates}
        </Button>
        {filtered ? (
          <Button data-part="clear-filters" onClick={onClearFilters}>
            {resultsCopy.clearFilters}
          </Button>
        ) : null}
      </Notice>,
    );
  }

  if (run.status === "error" && run.error !== null) {
    const error = run.error;
    const text = errorNotice(error);
    if (text === null) {
      // Session problems keep the app shell's own states (Error Handling table, last row).
      const kind = classifyApiError(new ApiClientError(error, error.code === "session_required" ? 401 : 403));
      if (kind.kind === "turnstile" || kind.kind === "cold_key") {
        items.push(
          <div key="session" data-slot="search-notice" data-kind="session">
            <ApiErrorState kind={kind} onRetry={async () => void (await onKnockAgain())} />
          </div>,
        );
      }
    } else if (hasCountdown(error) && !run.autoRetried && restored !== "fresh") {
      // A restored run never retries by itself: a restore sends no request (R04.12.4).
      items.push(<RateLimitCountdown key={`rl-${run.startedAt ?? 0}`} retryAfter={error.retryAfter} onAutoRetry={onAutoRetry} {...(now ? { now } : {})} />);
    } else {
      items.push(
        <Notice key="error" kind={error.code} text={text}>
          <KnockAgain onPress={onKnockAgain} />
        </Notice>,
      );
    }
  }

  if (run.status === "timed_out") {
    items.push(
      <Notice key="timed-out" kind="timed-out" text={notices.lineQuiet}>
        <KnockAgain onPress={onKnockAgain} />
      </Notice>,
    );
  }

  if (run.status === "stopped") {
    items.push(
      <Notice key="stopped" kind="stopped" text={notices.stopped}>
        <KnockAgain onPress={onKnockAgain} />
      </Notice>,
    );
  }

  if (run.ignoredFilters.length > 0) {
    items.push(<Notice key="ignored" kind="ignored-filters" text={{ costume: null, plain: ignoredFiltersText(run.ignoredFilters) }} />);
  }

  if (moreError) {
    items.push(<Notice key="more" kind="more-failed" text={{ costume: null, plain: resultsCopy.moreFailed }} />);
  }

  if (items.length === 0) return null;
  return <div data-slot="search-notices">{items}</div>;
}
