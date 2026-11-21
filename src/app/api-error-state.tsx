import { useId, useState } from "react";
import { Button } from "../components/button";
import "./api-error-state.css";
import type { ApiErrorKind } from "./api-error-kind";
import { useCountdown } from "./use-countdown";

export const TURNSTILE_HELP_AFTER = 3;

type Kind = Exclude<ApiErrorKind, { kind: "other" }>;

interface Props {
  kind: Kind;
  onRetry: () => void | Promise<void>;
  onReload?: () => void;
  now?: () => number;
  /** 1 when the state is the whole page (the shell's error boundary), which then takes focus and the title. */
  headingLevel?: 1 | 2;
}

/** Each state's heading. */
export const API_ERROR_HEADINGS: Readonly<Record<Kind["kind"], string>> = {
  turnstile: "The night clerk needs to see your face",
  cold_key: "Your room key has gone cold",
  rate_limited: "The spirits are restless",
};

/** Each state's plain meaning: the page title when the state is the whole page (copy-voice.md, rule 1). */
export const API_ERROR_TITLES: Readonly<Record<Kind["kind"], string>> = {
  turnstile: "Verification failed",
  cold_key: "Session expired",
  rate_limited: "Too many requests",
};

function Heading({ level, id, kind }: { level: 1 | 2; id: string; kind: Kind["kind"] }) {
  return level === 1 ? (
    <h1 id={id} tabIndex={-1}>
      {API_ERROR_HEADINGS[kind]}
    </h1>
  ) : (
    <h2 id={id}>{API_ERROR_HEADINGS[kind]}</h2>
  );
}

const plural = (n: number) => `${n} ${n === 1 ? "second" : "seconds"}`;

export function ApiErrorState({ kind, onRetry, onReload = () => window.location.reload(), now, headingLevel = 2 }: Props) {
  switch (kind.kind) {
    case "turnstile":
      return <TurnstileFailed onRetry={onRetry} level={headingLevel} />;
    case "cold_key":
      return <ColdKey onReload={onReload} level={headingLevel} />;
    case "rate_limited":
      return <RateLimited retryAfter={kind.retryAfter} onRetry={onRetry} level={headingLevel} {...(now ? { now } : {})} />;
  }
}

function TurnstileFailed({ onRetry, level }: { onRetry: Props["onRetry"]; level: 1 | 2 }) {
  const titleId = useId();
  // The first failure is the one that brought the guest here, so each press adds one more.
  const [failures, setFailures] = useState(1);
  return (
    <section data-slot="api-error" data-kind="turnstile" aria-labelledby={titleId}>
      <Heading level={level} id={titleId} kind="turnstile" />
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

function ColdKey({ onReload, level }: { onReload: () => void; level: 1 | 2 }) {
  const titleId = useId();
  return (
    <section data-slot="api-error" data-kind="cold-key" aria-labelledby={titleId}>
      <Heading level={level} id={titleId} kind="cold_key" />
      <p>A session could not be created. Reload the page to get a new one.</p>
      <Button variant="primary" onClick={onReload}>
        Reload
      </Button>
    </section>
  );
}

function RateLimited({ retryAfter, onRetry, now, level }: { retryAfter: number; onRetry: Props["onRetry"]; now?: () => number; level: 1 | 2 }) {
  const titleId = useId();
  const left = useCountdown(retryAfter, now);
  return (
    <section data-slot="api-error" data-kind="rate-limited" aria-labelledby={titleId}>
      <Heading level={level} id={titleId} kind="rate_limited" />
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
