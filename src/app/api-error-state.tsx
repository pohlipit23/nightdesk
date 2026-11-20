import { useId, useState } from "react";
import { Button } from "../components/button";
import "./api-error-state.css";
import type { ApiErrorKind } from "./api-error-kind";
import { useCountdown } from "./use-countdown";

export const TURNSTILE_HELP_AFTER = 3;

interface Props {
  kind: Exclude<ApiErrorKind, { kind: "other" }>;
  onRetry: () => void | Promise<void>;
  onReload?: () => void;
  now?: () => number;
}

const plural = (n: number) => `${n} ${n === 1 ? "second" : "seconds"}`;

export function ApiErrorState({ kind, onRetry, onReload = () => window.location.reload(), now }: Props) {
  switch (kind.kind) {
    case "turnstile":
      return <TurnstileFailed onRetry={onRetry} />;
    case "cold_key":
      return <ColdKey onReload={onReload} />;
    case "rate_limited":
      return <RateLimited retryAfter={kind.retryAfter} onRetry={onRetry} {...(now ? { now } : {})} />;
  }
}

function TurnstileFailed({ onRetry }: { onRetry: Props["onRetry"] }) {
  const titleId = useId();
  // The first failure is the one that brought the guest here, so each press adds one more.
  const [failures, setFailures] = useState(1);
  return (
    <section data-slot="api-error" data-kind="turnstile" aria-labelledby={titleId}>
      <h2 id={titleId}>The night clerk needs to see your face</h2>
      <p>We could not verify you are human.</p>
      {failures >= TURNSTILE_HELP_AFTER ? (
        <p data-slot="api-error-help">
          Still not working. Turn off any ad or script blocker for this site, check your connection, then reload the page.
        </p>
      ) : null}
      <Button
        variant="primary"
        onClick={async () => {
          setFailures((n) => n + 1);
          await onRetry();
        }}
      >
        Try again
      </Button>
    </section>
  );
}

function ColdKey({ onReload }: { onReload: () => void }) {
  const titleId = useId();
  return (
    <section data-slot="api-error" data-kind="cold-key" aria-labelledby={titleId}>
      <h2 id={titleId}>Your room key has gone cold</h2>
      <p>A session could not be created. Reload the page to get a new one.</p>
      <Button variant="primary" onClick={onReload}>
        Reload
      </Button>
    </section>
  );
}

function RateLimited({ retryAfter, onRetry, now }: { retryAfter: number; onRetry: Props["onRetry"]; now?: () => number }) {
  const titleId = useId();
  const left = useCountdown(retryAfter, now);
  return (
    <section data-slot="api-error" data-kind="rate-limited" aria-labelledby={titleId}>
      <h2 id={titleId}>The spirits are restless</h2>
      <p data-slot="api-error-countdown">
        {left > 0 ? `Too many requests. Try again in ${plural(left)}.` : "Too many requests. You can try again now."}
      </p>
      {/* The visible number ticks; screen readers hear the start and the end only. */}
      <p role="status" className="sr-only">
        {left > 0 ? `Too many requests. Try again in ${plural(retryAfter)}.` : "You can try again now."}
      </p>
      <Button variant="primary" disabled={left > 0} focusableWhenDisabled onClick={onRetry}>
        Try again
      </Button>
    </section>
  );
}
