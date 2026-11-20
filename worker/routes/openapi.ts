import { z } from "zod";
import { ErrorBodySchema } from "../../shared/schemas/errors-body";
import { RoomsQuerySchema, RoomsResponseSchema } from "../../shared/schemas/offer";
import { PlacesQuerySchema, PlacesResponseSchema } from "../../shared/schemas/place";
import { ImagesQuerySchema, ImagesResponseSchema, PropertyContentSchema } from "../../shared/schemas/property";
import { SearchPageSchema, SearchRequestShape, StreamFrameSchema } from "../../shared/schemas/search";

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

function pathParameter(name: string): Json {
  return { name, in: "path", required: true, schema: { type: "string", minLength: 1, maxLength: 128 } };
}

const ref = (name: string): Json => ({ $ref: `#/components/headers/${name}` });

const headers: Record<string, Json> = {
  CacheControlNoStore: { description: "Always `no-store` on an error response.", schema: { type: "string", const: "no-store" } },
  CorrelationId: { description: "Correlation id, equal to `error.correlationId` on an error.", schema: { type: "string" } },
  RetryAfter: { description: "Whole seconds to wait, equal to `error.retryAfter`.", schema: { type: "integer", minimum: 1 } },
  NightDeskFixture: { description: "`1` when the response was served from synthetic fixtures instead of the partner API.", schema: { type: "string", const: "1" } },
  NightDeskStale: { description: "`1` when cached property content past its 24 hour freshness is served because the partner API is failing.", schema: { type: "string", const: "1" } },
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

const jsonBody = (name: string): Json => ({
  required: true,
  content: { "application/json": { schema: { $ref: `#/components/schemas/${name}` } } },
});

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
        parameters: [pathParameter("searchId"), ...queryParameters(RoomsQuerySchema)],
        responses: responses("RoomsResponse", { "410": error("search_expired") }),
      },
    },
  };
  return canonical({
    openapi: "3.1.0",
    info: { title: "Night Desk API", version: "1.0.0" },
    paths,
    components: { headers, schemas },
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
