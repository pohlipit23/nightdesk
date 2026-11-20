// The typed client for /api/stays. Brief 05's room door calls createStay; the ledger and payment page call the rest.
// Every function unwraps {data}, parses it with the shared schema and rejects with ApiClientError on failure:
// err.body.fields carries the field map, err.body.retryAfter the countdown.
import type { ZodType } from "zod";
import type { Money } from "../../../shared/schemas/search";
import {
  FieldsResponseSchema,
  StayIdSchema,
  StayViewSchema,
  type Contact,
  type CreateStayRequest,
  type FieldDef,
  type StayView,
  type Traveler,
} from "../../../shared/schemas/stay";
import { ApiClientError, apiFetch as defaultApiFetch } from "./client";

/** Brief 05's CreateStayInput: exactly the POST /api/stays body. */
export type CreateStayInput = CreateStayRequest;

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
  const send = async <T>(schema: ZodType<T>, path: () => string, init?: RequestInit): Promise<T> => {
    const url = path();
    let body: unknown;
    try {
      body = await apiFetch<unknown>(url, init);
    } catch (err) {
      // A cancelled request keeps its own reason, whatever its type.
      if (init?.signal?.aborted) throw err;
      throw normalizeFailure(err);
    }
    return unwrap(schema, body);
  };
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
