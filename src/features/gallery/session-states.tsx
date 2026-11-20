import { useState } from "react";
import { classifyApiError } from "../../app/api-error-kind";
import { ApiErrorState } from "../../app/api-error-state";
import { Button } from "../../components/button";
import { apiFetch } from "../../lib/api/client";

type Status = { phase: "idle" } | { phase: "ready" } | { phase: "failed"; error: unknown };

// Exercises the real client path (401, Turnstile, POST /api/session, one retry) so the e2e suite can drive it.
export default function SessionStates() {
  const [status, setStatus] = useState<Status>({ phase: "idle" });
  const check = async () => {
    try {
      await apiFetch("/api/places?q=lis");
      setStatus({ phase: "ready" });
    } catch (error) {
      setStatus({ phase: "failed", error });
    }
  };
  const kind = status.phase === "failed" ? classifyApiError(status.error) : null;
  return (
    <div data-slot="gallery-session">
      <Button onClick={check}>Check session</Button>
      {status.phase === "ready" ? <p role="status">Session ready.</p> : null}
      {kind && kind.kind !== "other" ? <ApiErrorState kind={kind} onRetry={check} /> : null}
      {kind?.kind === "other" ? <p role="alert">The request failed. Try again.</p> : null}
    </div>
  );
}
