import type { ApiError, ApiErrorBody } from "../../../shared/errors";
import { ErrorBodySchema } from "../../../shared/schemas/errors-body";
import { SESSION_HINT_COOKIE } from "../../../shared/turnstile";
import { getTurnstileToken } from "./turnstile";

export class ApiClientError extends Error {
  constructor(
    public readonly body: ApiError,
    public readonly status: number,
  ) {
    super(body.code);
    this.name = "ApiClientError";
  }
}

/**
 * A raw response could not be used and carried no ApiError body (a proxy error page, a gateway HTML body).
 * For the search stream this means "fall back to polling" (R04.6.2). Re-exported from `search.ts`.
 */
export class StreamUnavailableError extends Error {
  constructor(message = "stream_unavailable") {
    super(message);
    this.name = "StreamUnavailableError";
  }
}

export interface ApiDeps {
  fetchImpl: typeof fetch;
  getToken: (siteKey: string) => Promise<string>;
  siteKey: string;
  /**
   * Whether the browser already holds a session. The session cookie is HttpOnly, so the page reads the
   * Worker's hint cookie instead; without it a cold first request is sent bare, answered 401 and logged by
   * the browser as a console error.
   * Absent in tests: no session call is made ahead of the first request.
   */
  sessionHint?: { known(): boolean; remember(): void };
}

const defaultDeps = (): ApiDeps => ({
  fetchImpl: (input, init) => fetch(input, init),
  getToken: getTurnstileToken,
  siteKey: __TURNSTILE_SITE_KEY__,
});

/** The Worker's readable hint cookie (SESSION_HINT_COOKIE), shared by every tab and expiring with the session. */
function browserSessionHint(): NonNullable<ApiDeps["sessionHint"]> {
  return {
    known: () => document.cookie.split(";").some((part) => part.trim() === `${SESSION_HINT_COOKIE}=1`),
    // The Worker sets the hint with the session cookie.
    remember: () => undefined,
  };
}
function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== "object" || value === null) return false;
  const err = (value as { error?: unknown }).error;
  if (typeof err !== "object" || err === null) return false;
  const e = err as Record<string, unknown>;
  return typeof e.code === "string" && typeof e.message === "string" && typeof e.correlationId === "string";
}

async function readErrorBody(res: Response): Promise<ApiError | null> {
  try {
    const data: unknown = await res.clone().json();
    return isApiErrorBody(data) ? data.error : null;
  } catch {
    return null;
  }
}

async function readCheckedErrorBody(res: Response): Promise<ApiError | null> {
  try {
    const raw: unknown = await res.clone().json();
    const parsed = ErrorBodySchema.safeParse(raw);
    if (parsed.success) return parsed.data.error;
    // A rate limit with an unusable retryAfter (0, 2.5) is still a rate limit: it shows Search again with
    // no countdown (R04.9.2) rather than falling back to polling.
    if (isApiErrorBody(raw) && raw.error.code === "rate_limited" && raw.error.retryAfter !== undefined) {
      const rest: Partial<ApiError> = { ...raw.error };
      delete rest.retryAfter;
      const again = ErrorBodySchema.safeParse({ error: rest });
      if (again.success) return { ...again.data.error, retryAfter: raw.error.retryAfter };
    }
    return null;
  } catch {
    return null;
  }
}

async function parseError(res: Response): Promise<ApiError> {
  return (
    (await readErrorBody(res)) ?? {
      code: "internal",
      message: "Unexpected response.",
      correlationId: res.headers.get("X-Correlation-Id") ?? "unknown",
    }
  );
}

export function createApiClient(overrides: Partial<ApiDeps> = {}) {
  const deps = { ...defaultDeps(), ...overrides };
  let inflight: Promise<void> | null = null;

  async function ensureSession(): Promise<void> {
    inflight ??= (async () => {
      try {
        const token = await deps.getToken(deps.siteKey);
        const res = await deps.fetchImpl("/api/session", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token }),
        });
        if (!res.ok) throw new ApiClientError(await parseError(res), res.status);
        deps.sessionHint?.remember();
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  // One request with the session retry: 401 session_required -> ensureSession -> resend once.
  async function sendWithSession(path: string, init?: RequestInit): Promise<Response> {
    const send = () => deps.fetchImpl(path, { ...init, credentials: "same-origin" });
    if (deps.sessionHint && !deps.sessionHint.known()) {
      await ensureSession();
      if (init?.signal?.aborted) throw init.signal.reason ?? new DOMException("Aborted", "AbortError");
    }
    const res = await send();
    if (res.status === 401 && (await readErrorBody(res))?.code === "session_required") {
      await ensureSession();
      // A caller that gave up while the session was being made sends nothing more.
      if (init?.signal?.aborted) throw init.signal.reason ?? new DOMException("Aborted", "AbortError");
      return send();
    }
    return res;
  }

  async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await sendWithSession(path, init);
    if (!res.ok) throw new ApiClientError(await parseError(res), res.status);
    return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
  }

  /**
   * The raw Response, for a body read as a stream (the search stream). Same session retry as apiFetch.
   * A non-ok response throws ApiClientError when it carries an ApiError body, else StreamUnavailableError.
   * Network errors from fetch propagate unchanged.
   */
  async function apiFetchResponse(path: string, init?: RequestInit): Promise<Response> {
    const res = await sendWithSession(path, init);
    if (res.ok) return res;
    // Only a well-formed ApiError body (known code) counts; a gateway's own JSON error does not.
    const body = await readCheckedErrorBody(res);
    if (body) throw new ApiClientError(body, res.status);
    throw new StreamUnavailableError(`http_${res.status}`);
  }

  return { apiFetch, apiFetchResponse, ensureSession };
}

export type ApiClient = ReturnType<typeof createApiClient>;

const client = createApiClient({ sessionHint: browserSessionHint() });
export const apiFetch = client.apiFetch;
export const apiFetchResponse = client.apiFetchResponse;
export const ensureSession = client.ensureSession;
