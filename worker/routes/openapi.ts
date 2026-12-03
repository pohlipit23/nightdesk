import { z } from "zod";
import { ErrorBodySchema } from "../../shared/schemas/errors-body";
import { AGENT_QUERY_MAX } from "./agent-search";
import { RoomsParamsSchema, RoomsQuerySchema, RoomsResponseSchema } from "../../shared/schemas/offer";
import { PlacesQuerySchema, PlacesResponseSchema } from "../../shared/schemas/place";
import { ImagesQuerySchema, ImagesResponseSchema, PropertyContentSchema } from "../../shared/schemas/property";
import { SearchPageSchema, SearchRequestShape, StreamFrameSchema } from "../../shared/schemas/search";
import {
  AcknowledgePriceRequestSchema,
  BeginPaymentRequestSchema,
  CheckPaymentRequestSchema,
  CreateStayRequestSchema,
  FieldsResponseSchema,
  PaymentRedirectSchema,
  PrebookRequestSchema,
  RestartPaymentRequestSchema,
  SaveContactRequestSchema,
  SaveTravelersRequestSchema,
  STAY_ID_PATTERN,
  StayViewSchema,
} from "../../shared/schemas/stay";

// Zod 4 ships z.toJSONSchema, so the document comes straight from the route schemas with no extra package.
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function canonical(value: unknown): Json {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value === "object" && value !== null) {
    const out: { [key: string]: Json } = {};
    for (const key of Object.keys(value).sort()) out[key] = canonical((value as Record<string, unknown>)[key]);
    return out;
  }
  return value as Json;
}

function schemaOf(schema: z.ZodType, io: "input" | "output"): Json {
  const json = { ...(z.toJSONSchema(schema, { io, unrepresentable: "any" }) as Record<string, unknown>) };
  delete json.$schema;
  return canonical(json);
}

function queryParameters(schema: z.ZodType): Json[] {
  const json = schemaOf(schema, "input") as { properties?: Record<string, Json>; required?: string[] };
  const required = new Set(json.required ?? []);
  return Object.keys(json.properties ?? {}).map((name) => ({
    name,
    in: "query",
    required: required.has(name),
    schema: (json.properties ?? {})[name] ?? {},
  }));
}

function pathParameter(name: string, maxLength = 128): Json {
  return { name, in: "path", required: true, schema: { type: "string", minLength: 1, maxLength } };
}

const ref = (name: string): Json => ({ $ref: `#/components/headers/${name}` });

const headers: Record<string, Json> = {
  CacheControlNoStore: { description: "Always `no-store` on an error response.", schema: { type: "string", const: "no-store" } },
  CorrelationId: { description: "Correlation id, equal to `error.correlationId` on an error.", schema: { type: "string" } },
  RetryAfter: { description: "Whole seconds to wait, equal to `error.retryAfter`.", schema: { type: "integer", minimum: 1 } },
  NightDeskFixture: { description: "`1` when the response was served from synthetic fixtures instead of the partner API.", schema: { type: "string", const: "1" } },
  NightDeskStale: { description: "`1` when cached property content past its 24 hour freshness is served because the partner API is failing.", schema: { type: "string", const: "1" } },
  StayNoStore: { description: "Always `no-store` on every stay response, success or error.", schema: { type: "string", const: "no-store" } },
};

function error(description: string, extraHeaders: Record<string, Json> = {}): Json {
  return {
    description,
    headers: { "Cache-Control": ref("CacheControlNoStore"), "X-Correlation-Id": ref("CorrelationId"), ...extraHeaders },
    content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorBody" } } },
  };
}

const errorResponses: Record<string, Json> = {
  "400": error("invalid_request"),
  "401": error("session_required"),
  "429": error("rate_limited", { "Retry-After": ref("RetryAfter") }),
  "500": error("internal"),
  "502": error("partner_unavailable or partner_contract"),
  "504": error("partner_timeout"),
};

function ok(name: string, extraHeaders: Record<string, Json> = {}): Json {
  return {
    description: "Success",
    headers: { "X-Night-Desk-Fixture": ref("NightDeskFixture"), ...extraHeaders },
    content: { "application/json": { schema: { type: "object", required: ["data"], properties: { data: { $ref: `#/components/schemas/${name}` } } } } },
  };
}

function responses(name: string, extra: Record<string, Json> = {}, okHeaders: Record<string, Json> = {}): Json {
  return { "200": ok(name, okHeaders), ...errorResponses, ...extra };
}

const jsonBody = (name: string, required = true): Json => ({
  required,
  content: { "application/json": { schema: { $ref: `#/components/schemas/${name}` } } },
});

function stayIdParameter(): Json {
  return { name: "id", in: "path", required: true, schema: { type: "string", pattern: STAY_ID_PATTERN.source } };
}

// Stay routes: every response is no-store, success bodies are {data}, and the error set is per route.
function stayResponses(name: string, okStatus: "200" | "201", errors: Record<string, string>, extraProperties: Record<string, Json> = {}): Json {
  const out: Record<string, Json> = {
    [okStatus]: {
      description: "Success",
      headers: { "Cache-Control": ref("StayNoStore"), "X-Correlation-Id": ref("CorrelationId"), "X-Night-Desk-Fixture": ref("NightDeskFixture") },
      content: {
        "application/json": {
          schema: { type: "object", required: ["data"], properties: { data: { $ref: `#/components/schemas/${name}` }, ...extraProperties } },
        },
      },
    },
    "401": error("session_required"),
    // A fixture-mode stay object can answer 500 itself, so the fixture mark may appear here too.
    "500": error("internal", { "X-Night-Desk-Fixture": ref("NightDeskFixture") }),
  };
  for (const [status, codes] of Object.entries(errors)) {
    // An error answered by the stay object carries the fixture mark too when it was served in fixture mode.
    out[status] = error(codes, {
      "X-Night-Desk-Fixture": ref("NightDeskFixture"),
      ...(status === "429" ? { "Retry-After": ref("RetryAfter") } : {}),
    });
  }
  return out;
}

const SESSION: Json = [{ SessionCookie: [] }];

const STAY_CALL_ERRORS = {
  "404": "not_found",
  "409": "invalid_state",
  "429": "rate_limited",
  "502": "partner_unavailable or partner_contract",
  "504": "partner_timeout",
};

function stayPaths(): Record<string, Json> {
  const id = [stayIdParameter()];
  return {
    "/api/stays": {
      post: {
        operationId: "createStay",
        security: SESSION,
        requestBody: jsonBody("CreateStayRequest"),
        responses: stayResponses("StayView", "201", {
          "400": "invalid_request",
          "409": "offer_unavailable",
          "410": "search_expired",
          "429": "too_many_stays or rate_limited",
          "502": "partner_unavailable or partner_contract",
          "504": "partner_timeout",
        }),
      },
    },
    "/api/stays/{id}": {
      get: { operationId: "getStay", security: SESSION, parameters: id, responses: stayResponses("StayView", "200", { "404": "not_found", "429": "rate_limited" }) },
    },
    "/api/stays/{id}/fields": {
      get: { operationId: "getStayFields", security: SESSION, parameters: id, responses: stayResponses("FieldsResponse", "200", STAY_CALL_ERRORS) },
    },
    "/api/stays/{id}/travelers": {
      put: {
        operationId: "saveTravelers", security: SESSION,
        parameters: id,
        requestBody: jsonBody("SaveTravelersRequest"),
        responses: stayResponses("StayView", "200", { "400": "invalid_request; error.fields is present when the failure belongs to inputs", ...STAY_CALL_ERRORS }),
      },
    },
    "/api/stays/{id}/contact": {
      put: {
        operationId: "saveContact", security: SESSION,
        parameters: id,
        requestBody: jsonBody("SaveContactRequest"),
        responses: stayResponses("StayView", "200", { "400": "invalid_request; error.fields is present when the failure belongs to inputs", ...STAY_CALL_ERRORS }),
      },
    },
    "/api/stays/{id}/prebook": {
      post: {
        operationId: "prebook", security: SESSION,
        parameters: id,
        requestBody: jsonBody("PrebookRequest", false),
        responses: stayResponses("StayView", "200", { "400": "invalid_request", ...STAY_CALL_ERRORS }),
      },
    },
    "/api/stays/{id}/acknowledge-price": {
      post: {
        operationId: "acknowledgePrice", security: SESSION,
        parameters: id,
        requestBody: jsonBody("AcknowledgePriceRequest"),
        responses: stayResponses("StayView", "200", {
          "400": "invalid_request",
          "404": "not_found",
          "409": "invalid_state",
          "429": "rate_limited",
        }),
      },
    },
    "/api/stays/{id}/payment": {
      post: {
        operationId: "beginPayment", security: SESSION,
        parameters: id,
        requestBody: jsonBody("BeginPaymentRequest"),
        // `redirect` is present only when the guest pays on a hosted page (stripe-test).
        responses: stayResponses("StayView", "200", { "400": "invalid_request", ...STAY_CALL_ERRORS }, { redirect: { $ref: "#/components/schemas/PaymentRedirect" } }),
      },
    },
    "/api/stays/{id}/payment/check": {
      post: {
        operationId: "checkPayment", security: SESSION,
        parameters: id,
        requestBody: jsonBody("CheckPaymentRequest", false),
        responses: stayResponses("StayView", "200", { "400": "invalid_request", ...STAY_CALL_ERRORS }),
      },
    },
    "/api/stays/{id}/payment/restart": {
      post: {
        operationId: "restartPayment", security: SESSION,
        parameters: id,
        requestBody: jsonBody("RestartPaymentRequest", false),
        responses: stayResponses("StayView", "200", { "400": "invalid_request", ...STAY_CALL_ERRORS }),
      },
    },
  };
}

// Agent search (amended 2026-12-02, destination-pages-seo). OpenAPI 3.1 has no QUERY operation, so QUERY is stated in
// the description; it takes the same `q` as a text/plain body or a JSON body {"q": "..."} and answers the same bytes.
function agentSearchPaths(): Record<string, Json> {
  return {
    "/.well-known/search": {
      get: {
        operationId: "agentSearch",
        description:
          "Search this site's own pages. Needs no session. Also answers QUERY with the search as a text/plain body or a JSON body {\"q\": \"<text>\"}; GET and QUERY with the same q give the same body. Limited per client IP.",
        parameters: [{ name: "q", in: "query", required: true, schema: { type: "string", minLength: 1, maxLength: AGENT_QUERY_MAX } }],
        responses: {
          "200": {
            description: "Markdown: a heading for the query, then each result's page URL, score and text.",
            headers: {
              "X-Night-Desk-Fixture": ref("NightDeskFixture"),
              "Content-Signal": { description: "Always `search=yes, ai-input=yes, ai-train=no`.", schema: { type: "string" } },
            },
            content: { "text/markdown": { schema: { type: "string" } } },
          },
          "400": error("invalid_request"),
          "405": error("invalid_request; the method is not GET or QUERY", { Allow: { description: "`GET, QUERY`", schema: { type: "string" } } }),
          "429": error("rate_limited", { "Retry-After": ref("RetryAfter") }),
          "500": error("internal"),
          "503": error("partner_unavailable; the site search did not answer"),
        },
      },
    },
  };
}

// Built in a fixed order from constants only, so two builds are byte-identical.
export function buildOpenApiDocument(): Json {
  const schemas: Record<string, Json> = {
    ErrorBody: schemaOf(ErrorBodySchema, "output"),
    ImagesResponse: schemaOf(ImagesResponseSchema, "output"),
    PlacesResponse: schemaOf(PlacesResponseSchema, "output"),
    PropertyContent: schemaOf(PropertyContentSchema, "output"),
    RoomsResponse: schemaOf(RoomsResponseSchema, "output"),
    SearchPage: schemaOf(SearchPageSchema, "output"),
    SearchRequest: schemaOf(SearchRequestShape, "input"),
    StreamFrame: schemaOf(StreamFrameSchema, "output"),
    AcknowledgePriceRequest: schemaOf(AcknowledgePriceRequestSchema, "input"),
    BeginPaymentRequest: schemaOf(BeginPaymentRequestSchema, "input"),
    CheckPaymentRequest: schemaOf(CheckPaymentRequestSchema, "input"),
    PaymentRedirect: schemaOf(PaymentRedirectSchema, "output"),
    RestartPaymentRequest: schemaOf(RestartPaymentRequestSchema, "input"),
    CreateStayRequest: schemaOf(CreateStayRequestSchema, "input"),
    FieldsResponse: schemaOf(FieldsResponseSchema, "output"),
    PrebookRequest: schemaOf(PrebookRequestSchema, "input"),
    SaveContactRequest: schemaOf(SaveContactRequestSchema, "input"),
    SaveTravelersRequest: schemaOf(SaveTravelersRequestSchema, "input"),
    StayView: schemaOf(StayViewSchema, "output"),
  };
  const paths: Record<string, Json> = {
    "/api/places": {
      get: { operationId: "getPlaces", parameters: queryParameters(PlacesQuerySchema), responses: responses("PlacesResponse") },
    },
    "/api/search": {
      post: { operationId: "postSearch", requestBody: jsonBody("SearchRequest"), responses: responses("SearchPage") },
    },
    "/api/search/stream": {
      post: {
        operationId: "postSearchStream",
        requestBody: jsonBody("SearchRequest"),
        responses: {
          "200": {
            description: "Server-Sent Events. Each event carries one StreamFrame.",
            headers: { "X-Night-Desk-Fixture": ref("NightDeskFixture") },
            content: { "text/event-stream": { schema: { $ref: "#/components/schemas/StreamFrame" } } },
          },
          ...errorResponses,
        },
      },
    },
    "/api/properties/{id}": {
      get: {
        operationId: "getProperty",
        parameters: [pathParameter("id")],
        responses: responses("PropertyContent", { "404": error("not_found") }, { "X-Night-Desk-Stale": ref("NightDeskStale") }),
      },
    },
    "/api/properties/{id}/images": {
      get: {
        operationId: "getPropertyImages",
        parameters: [pathParameter("id"), ...queryParameters(ImagesQuerySchema)],
        responses: responses("ImagesResponse", { "404": error("not_found") }),
      },
    },
    "/api/search/{searchId}/rooms": {
      get: {
        operationId: "getRooms",
        parameters: [pathParameter("searchId", RoomsParamsSchema.shape.searchId.maxLength ?? 512), ...queryParameters(RoomsQuerySchema)],
        responses: responses("RoomsResponse", { "410": error("search_expired") }),
      },
    },
    ...stayPaths(),
    ...agentSearchPaths(),
  };
  return canonical({
    openapi: "3.1.0",
    info: { title: "Night Desk API", version: "1.0.0" },
    paths,
    components: {
      headers,
      schemas,
      securitySchemes: { SessionCookie: { type: "apiKey", in: "cookie", name: "nd_session" } },
    },
  });
}

// The document depends on constants only, so one serialization serves the life of the Worker instance.
let serialized: string | undefined;


export function getOpenApi(): Response {
  serialized ??= JSON.stringify(buildOpenApiDocument());

  return new Response(serialized, {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" },
  });
}
