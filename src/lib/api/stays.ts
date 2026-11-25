// The typed client for /api/stays. Brief 05's room door calls createStay; the ledger and payment page call the rest.
// Every function unwraps {data}, parses it with the shared schema and rejects with ApiClientError on failure:
// err.body.fields carries the field map, err.body.retryAfter the countdown.
import type { ZodType } from "zod";
import type { Money } from "../../../shared/schemas/search";
import {
  FieldsResponseSchema,
  PaymentRedirectSchema,
  StayIdSchema,
  StayViewSchema,
  type BeginPaymentRequest,
  type Contact,
  type CreateStayRequest,
  type FieldDef,
  type PaymentRedirect,
  type StayView,
  type Traveler,
} from "../../../shared/schemas/stay";
import { ApiClientError, apiFetch as defaultApiFetch } from "./client";

/** Brief 05's CreateStayInput: exactly the POST /api/stays body. */
export type CreateStayInput = CreateStayRequest;

/** What pressing Pay answers: the stay, and where to pay when the provider has a hosted page (stripe-test only). */
export interface PaymentStarted {
  view: StayView;
  redirect: PaymentRedirect | null;
}

type ApiFetch = <T>(path: string, init?: RequestInit) => Promise<T>;

const JSON_HEADERS = { "content-type": "application/json" };

function unwrap<T>(schema: ZodType<T>, body: unknown): T {
  const data = typeof body === "object" && body !== null ? (body as { data?: unknown }).data : undefined;
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new ApiClientError({ code: "internal", message: "Unexpected response.", correlationId: "unknown" }, 500);
  }
  return parsed.data;
}

// Only a stay id the Worker could have issued goes into the path, so ".." or a slash can never re-aim the request.
function stayPath(id: string, rest = ""): string {
  if (!StayIdSchema.safeParse(id).success) {
    throw new ApiClientError({ code: "not_found", message: "No such door on this floor.", correlationId: "unknown" }, 404);
  }
  return `/api/stays/${id}${rest}`;
}

// A success body that is not JSON (SyntaxError) or a request that never got an answer (TypeError from fetch) still
// surfaces as ApiClientError. Aborts and every other error (Turnstile failures, ApiClientError) pass through.
function normalizeFailure(err: unknown): unknown {
  if (err instanceof SyntaxError || err instanceof TypeError) {
    return new ApiClientError({ code: "internal", message: "The request did not complete.", correlationId: "unknown" }, 0);
  }
  return err;
}

// The rules trim before they check, so the request carries the trimmed value: what the Ledger accepted is what the
// Worker's length limits see.
function trimmed(values: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]));
}

// A view for another stay than the one asked for is never shown under this stay's page.
function sameStay(id: string, view: StayView): StayView {
  if (view.stayId !== id) throw new ApiClientError({ code: "internal", message: "Unexpected response.", correlationId: "unknown" }, 500);
  return view;
}

export function createStaysApi(apiFetch: ApiFetch = defaultApiFetch) {
  // The path is built inside, so an invalid id rejects the returned promise instead of throwing at the call.
  const sendRaw = async (path: () => string, init?: RequestInit): Promise<unknown> => {
    const url = path();
    try {
      return await apiFetch<unknown>(url, init);
    } catch (err) {
      // A cancelled request keeps its own reason, whatever its type.
      if (init?.signal?.aborted) throw err;
      throw normalizeFailure(err);
    }
  };
  const send = async <T>(schema: ZodType<T>, path: () => string, init?: RequestInit): Promise<T> => unwrap(schema, await sendRaw(path, init));
  const view = async (id: string, rest: string, init?: RequestInit): Promise<StayView> =>
    sameStay(id, await send(StayViewSchema, () => stayPath(id, rest), init));
  const write = (method: string, body: unknown): RequestInit => ({ method, headers: JSON_HEADERS, body: JSON.stringify(body) });

  return {
    /** POST /api/stays. Places the supplier hold, so call it only from an explicit guest action. */
    createStay: (input: CreateStayInput): Promise<StayView> => send(StayViewSchema, () => "/api/stays", write("POST", input)),

    getStay: (id: string, signal?: AbortSignal): Promise<StayView> => view(id, "", signal === undefined ? undefined : { signal }),

    getStayFields: async (id: string): Promise<FieldDef[]> => (await send(FieldsResponseSchema, () => stayPath(id, "/fields"))).fields,

    saveTravelers: (id: string, travelers: Traveler[]): Promise<StayView> =>
      view(id, "/travelers", write("PUT", { travelers: travelers.map((t) => ({ ...t, values: trimmed(t.values) })) })),

    saveContact: (id: string, contact: Contact): Promise<StayView> =>
      view(id, "/contact", write("PUT", { values: trimmed(contact.values) })),

    prebook: (id: string): Promise<StayView> => view(id, "/prebook", write("POST", {})),

    acknowledgePrice: (id: string, total: Money): Promise<StayView> => view(id, "/acknowledge-price", write("POST", { total })),

    /**
     * POST /api/stays/:id/payment. Pressing Pay is the guest's acceptance of the terms, so the body is always
     * `{acceptTerms: true}`; call it only from that press. Starts the booking, so it is never retried automatically.
     */
    startPayment: (id: string): Promise<StayView> => {
      const body: BeginPaymentRequest = { acceptTerms: true };
      return view(id, "/payment", write("POST", body));
    },

    /**
     * The same press, for a provider that may answer with a hosted page: `redirect` is set only for stripe-test and
     * only when it is the one checkout origin (the shared schema); anything else beside the view is an unexpected
     * response. Never retried automatically.
     */
    beginPayment: async (id: string): Promise<PaymentStarted> => {
      const body: BeginPaymentRequest = { acceptTerms: true };
      const raw = await sendRaw(() => stayPath(id, "/payment"), write("POST", body));
      const data = unwrap(StayViewSchema, raw);
      const beside = (raw as { redirect?: unknown }).redirect;
      const redirect = beside === undefined ? { success: true as const, data: null } : PaymentRedirectSchema.safeParse(beside);
      if (!redirect.success) throw new ApiClientError({ code: "internal", message: "Unexpected response.", correlationId: "unknown" }, 500);
      return { view: sameStay(id, data), redirect: redirect.data };
    },

    /**
     * POST /api/stays/:id/payment/check: asks the Worker to read the hosted payment. The request says nothing about
     * what was paid; the Worker reads its own record of the provider's session.
     */
    checkPayment: (id: string): Promise<StayView> => view(id, "/payment/check", write("POST", {})),

    /** POST /api/stays/:id/payment/restart: opens payment again after it failed or was cancelled. */
    restartPayment: (id: string): Promise<StayView> => view(id, "/payment/restart", write("POST", {})),
  };
}

export type StaysApi = ReturnType<typeof createStaysApi>;

const api = createStaysApi();
export const createStay = api.createStay;
export const getStay = api.getStay;
export const getStayFields = api.getStayFields;
export const saveTravelers = api.saveTravelers;
export const saveContact = api.saveContact;
export const prebook = api.prebook;
export const acknowledgePrice = api.acknowledgePrice;
export const startPayment = api.startPayment;
export const beginPayment = api.beginPayment;
export const checkPayment = api.checkPayment;
export const restartPayment = api.restartPayment;
