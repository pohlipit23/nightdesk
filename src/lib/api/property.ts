// Typed calls for the room door: property content, image pages and the offers of one search.
// Every body is unwrapped from `{ data }` and checked against the shared schema; a body that does not
// match throws `ApiClientError` with code `partner_contract`, so a feature never renders an unchecked shape.
import type { z } from "zod";
import { RoomsResponseSchema } from "../../../shared/schemas/offer";
import type { RoomsResponse } from "../../../shared/schemas/offer";
import { ImagesResponseSchema, PropertyContentSchema } from "../../../shared/schemas/property";
import type { ImagesResponse, PropertyContent } from "../../../shared/schemas/property";
import { ApiClientError, apiFetch as defaultApiFetch } from "./client";

type ApiFetch = <T>(path: string, init?: RequestInit) => Promise<T>;

// The status the Worker gives `partner_contract`. The response itself was a 2xx; its body was wrong.
const CONTRACT_STATUS = 502;

function invalid(code: "invalid_request" | "partner_contract", message: string, status: number): ApiClientError {
  return new ApiClientError({ code, message, correlationId: "client" }, status);
}

// One path segment, URL-encoded. "." and ".." are refused: no encoding keeps a URL parser from reading
// them (or "%2E") as a dot segment, which would change the route. A lone UTF-16 surrogate cannot be
// encoded and is refused too; it is never replaced, since that would change an opaque search id.
function segment(value: string): string {
  if (value === "" || value === "." || value === "..") throw invalid("invalid_request", "Invalid path segment.", 400);
  try {
    return encodeURIComponent(value);
  } catch {
    throw invalid("invalid_request", "Invalid path segment.", 400);
  }
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

// Query values are encoded by URLSearchParams, which would silently turn a lone surrogate into U+FFFD
// and so send a different id. Refuse it, as `segment` does.
function query(values: Record<string, string>): string {
  for (const value of Object.values(values)) {
    if (LONE_SURROGATE.test(value)) throw invalid("invalid_request", "Invalid query value.", 400);
  }
  return new URLSearchParams(values).toString();
}

// A 2xx body that is not JSON at all is a contract failure too; Worker errors and aborts pass through,
// and an aborted call always rejects with its abort reason.
async function fetchBody(apiFetch: ApiFetch, path: string, signal: AbortSignal | undefined): Promise<unknown> {
  try {
    return await apiFetch<unknown>(path, signal === undefined ? { method: "GET" } : { method: "GET", signal });
  } catch (error) {
    // Once the caller aborted, the abort is the outcome, whatever error the client made of it.
    signal?.throwIfAborted();
    if (error instanceof SyntaxError) throw invalid("partner_contract", "The response was not JSON.", CONTRACT_STATUS);
    throw error;
  }
}

function parseData<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const data = typeof body === "object" && body !== null ? (body as { data?: unknown }).data : undefined;
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw invalid("partner_contract", "The response did not match the contract.", CONTRACT_STATUS);
  return parsed.data;
}

/** The calls bound to one `apiFetch`, so tests can inject a client built with their own `fetchImpl`. */
export function createPropertyApi(apiFetch: ApiFetch) {
  return {
    /** `GET /api/properties/:id`. */
    async getProperty(id: string, signal?: AbortSignal): Promise<PropertyContent> {
      const body = await fetchBody(apiFetch, `/api/properties/${segment(id)}`, signal);
      return parseData(PropertyContentSchema, body);
    },

    /** `GET /api/properties/:id/images?page=`, with the Worker's default page size. `page` counts from 1. */
    async getPropertyImages(id: string, page: number, signal?: AbortSignal): Promise<ImagesResponse> {
      const body = await fetchBody(apiFetch, `/api/properties/${segment(id)}/images?${query({ page: String(page) })}`, signal);
      return parseData(ImagesResponseSchema, body);
    },

    /**
     * `GET /api/search/:searchId/rooms?propertyId=&currency=`. The `searchId` is sent exactly as given
     * (session bound); `currency` is the currency of the search that produced it.
     */
    async getRooms(searchId: string, propertyId: string, currency: string, signal?: AbortSignal): Promise<RoomsResponse> {
      const path = `/api/search/${segment(searchId)}/rooms?${query({ propertyId, currency })}`;
      const body = await fetchBody(apiFetch, path, signal);
      return parseData(RoomsResponseSchema, body);
    },
  };
}

const api = createPropertyApi(defaultApiFetch);

export const getProperty = api.getProperty;
export const getPropertyImages = api.getPropertyImages;
export const getRooms = api.getRooms;
