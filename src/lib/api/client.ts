import type { ApiError, ApiErrorBody } from "../../../shared/errors";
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

export interface ApiDeps {
  fetchImpl: typeof fetch;
  getToken: (siteKey: string) => Promise<string>;
  siteKey: string;
}

const defaultDeps = (): ApiDeps => ({
  fetchImpl: (input, init) => fetch(input, init),
  getToken: getTurnstileToken,
  siteKey: __TURNSTILE_SITE_KEY__,
});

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
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
    const send = () => deps.fetchImpl(path, { ...init, credentials: "same-origin" });
    let res = await send();
    if (res.status === 401 && (await readErrorBody(res))?.code === "session_required") {
      await ensureSession();
      res = await send();
    }
    if (!res.ok) throw new ApiClientError(await parseError(res), res.status);
    return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
  }

  return { apiFetch, ensureSession };
}

const client = createApiClient();
export const apiFetch = client.apiFetch;
export const ensureSession = client.ensureSession;
