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

const errorResponses: Json = {
  "400": { description: "invalid_request", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorBody" } } } },
  "401": { description: "session_required", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorBody" } } } },
  "429": { description: "rate_limited", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorBody" } } } },
  "502": { description: "partner_unavailable or partner_contract", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorBody" } } } },
  "504": { description: "partner_timeout", content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorBody" } } } },
};

function ok(name: string): Json {
  return {
    description: "Success",
    content: { "application/json": { schema: { type: "object", required: ["data"], properties: { data: { $ref: `#/components/schemas/${name}` } } } } },
  };
}

function responses(name: string, extra: Record<string, Json> = {}): Json {
  return { "200": ok(name), ...(errorResponses as Record<string, Json>), ...extra };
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
      post: { operationId: "postSearch", requestBody: jsonBody("SearchRequest"), responses: responses("SearchPage", { "410": { description: "search_expired" } }) },
    },
    "/api/search/stream": {
      post: {
        operationId: "postSearchStream",
        requestBody: jsonBody("SearchRequest"),
        responses: {
          "200": {
            description: "Server-Sent Events. Each event carries one StreamFrame.",
            content: { "text/event-stream": { schema: { $ref: "#/components/schemas/StreamFrame" } } },
          },
          ...(errorResponses as Record<string, Json>),
        },
      },
    },
    "/api/properties/{id}": {
      get: { operationId: "getProperty", parameters: [pathParameter("id")], responses: responses("PropertyContent", { "404": { description: "not_found" } }) },
    },
    "/api/properties/{id}/images": {
      get: {
        operationId: "getPropertyImages",
        parameters: [pathParameter("id"), ...queryParameters(ImagesQuerySchema)],
        responses: responses("ImagesResponse", { "404": { description: "not_found" } }),
      },
    },
    "/api/search/{searchId}/rooms": {
      get: {
        operationId: "getRooms",
        parameters: [pathParameter("searchId"), ...queryParameters(RoomsQuerySchema)],
        responses: responses("RoomsResponse", { "410": { description: "search_expired" } }),
      },
    },
  };
  return canonical({
    openapi: "3.1.0",
    info: { title: "Night Desk API", version: "1.0.0" },
    paths,
    components: { schemas },
  });
}

export function getOpenApi(): Response {
  return new Response(JSON.stringify(buildOpenApiDocument()), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
