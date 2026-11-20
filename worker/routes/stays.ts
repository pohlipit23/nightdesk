import { Hono } from "hono";
import type { ZodType } from "zod";
import {
  AcknowledgePriceRequestSchema,
  CreateStayRequestSchema,
  FieldsResponseSchema,
  PrebookRequestSchema,
  SaveContactRequestSchema,
  SaveTravelersRequestSchema,
  StayIdParamSchema,
  StayViewSchema,
  type StayState,
} from "../../shared/schemas/stay";
import type { AppEnv } from "../index";
import { errorResponse } from "../lib/errors";
import { unbindSearchId } from "../lib/search-binding";
import { sessionDigest, type Env } from "../lib/session";
import { GUEST_MESSAGES, parseRetryAfter } from "../partner/errors";
import { registryName, type StayResult, type StaySessionApi } from "../stay/api";
import { invalidRequest, type Ctx } from "./respond";

export const STAY_NOT_FOUND_MESSAGE = "No such door on this floor.";
export const TOO_MANY_STAYS_MESSAGE = "The desk can only hold three rooms for you. Wait until a hold lapses.";

export interface StayRouteOptions {
  /** Epoch ms. */
  now?: () => number;
  uuid?: () => string;
}

// The StaySession class implements StaySessionApi (lane A). Until the namespace is typed with that class, the RPC
// stub is viewed through the interface the object promises to implement.
function staySession(env: Env, stayId: string): StaySessionApi {
  const ns = env.STAY_SESSION;
  return ns.get(ns.idFromName(stayId)) as unknown as StaySessionApi;
}

function stayRegistry(env: Env, ownerDigest: string) {
  const ns = env.STAY_REGISTRY;
  return ns.get(ns.idFromName(registryName(ownerDigest)));
}

const TERMINAL: ReadonlySet<StayState> = new Set<StayState>(["expired", "failed"]);

async function readJson(c: Ctx): Promise<unknown> {
  return c.req.json().catch(() => undefined);
}

// "Empty object or no body": an empty body reads as {}, anything else must be JSON.
async function readOptionalJson(c: Ctx): Promise<unknown> {
  const text = await c.req.text().catch(() => undefined);
  if (text === undefined) return undefined;
  if (text.trim() === "") return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function notFound(c: Ctx): Response {
  return errorResponse(c, 404, "not_found", STAY_NOT_FOUND_MESSAGE);
}

// The :id must be a lower-case UUID; anything else is an unknown stay and no Durable Object is touched.
function stayIdOf(c: Ctx): string | undefined {
  const parsed = StayIdParamSchema.safeParse({ id: c.req.param("id") });
  return parsed.success ? parsed.data.id : undefined;
}

function logRegistryFailure(c: Ctx, op: string): void {
  console.error(JSON.stringify({ event: "stay_registry_failure", op, correlationId: c.get("correlationId") }));
}

// Turns an RPC result into the HTTP response. Success bodies are re-parsed with the shared strict schema, so nothing
// the object keeps to itself (shopping id, owner digest, partner search id) can ever reach the browser.
function respond<T>(c: Ctx, result: StayResult<T>, schema: ZodType, wrap: (data: T) => unknown = (d) => d): Response {
  const fixture: Record<string, string> = result.fixture ? { "X-Night-Desk-Fixture": "1" } : {};
  if (result.ok) {
    const parsed = schema.safeParse(wrap(result.data));
    if (!parsed.success) {
      const path = parsed.error.issues[0]?.path.join(".") ?? "";
      console.error(JSON.stringify({ event: "stay_contract_failure", fieldPath: path, correlationId: c.get("correlationId") }));
      return errorResponse(c, 500, "internal", GUEST_MESSAGES.internal);
    }
    return Response.json(
      { data: parsed.data },
      { status: result.status, headers: { "Cache-Control": "no-store", "X-Correlation-Id": c.get("correlationId"), ...fixture } },
    );
  }
  const retryAfter =
    result.status === 429 ? parseRetryAfter(String(result.retryAfter ?? result.error.retryAfter ?? "")) : undefined;
  const res = errorResponse(c, result.status, result.error.code, result.error.message, retryAfter, result.error.fields);
  for (const [k, v] of Object.entries(fixture)) res.headers.set(k, v);
  return res;
}

async function postStay(c: Ctx, now: () => number, uuid: () => string): Promise<Response> {
  const parsed = CreateStayRequestSchema.safeParse(await readJson(c));
  if (!parsed.success) return invalidRequest(c, parsed.error);
  const request = parsed.data;
  const sid = c.get("sid");
  // A search id this session was not given looks the same as an expired one.
  const partnerSearchId = await unbindSearchId(request.searchId, sid, c.env.SESSION_SECRET);
  if (partnerSearchId === undefined) return errorResponse(c, 410, "search_expired", GUEST_MESSAGES.search_expired);

  const owner = await sessionDigest(sid);
  const registry = stayRegistry(c.env, owner);
  const stayId = uuid();
  const reserved = await registry.reserve(stayId, now());
  if (!reserved.ok) return errorResponse(c, 429, "too_many_stays", TOO_MANY_STAYS_MESSAGE, reserved.retryAfter);

  let result: StayResult;
  try {
    result = await staySession(c.env, stayId).create({
      stayId,
      ownerDigest: owner,
      partnerSearchId,
      request,
      correlationId: c.get("correlationId"),
    });
  } catch (err) {
    await registry.close(stayId, now()).catch(() => logRegistryFailure(c, "close"));
    throw err;
  }

  // A registry hiccup after the hold is placed must not turn a created stay into an error the guest would retry.
  try {
    if (result.ok && !TERMINAL.has(result.data.state)) {
      await registry.setExpiry(stayId, Date.parse(result.data.expiresAt), now());
    } else {
      await registry.close(stayId, now());
    }
  } catch {
    logRegistryFailure(c, result.ok ? "setExpiry" : "close");
  }
  return respond(c, result, StayViewSchema);
}

/** The seven stay routes, mounted at /api/stays behind the session guard and RL_GENERAL. */
export function createStayRoutes(options: StayRouteOptions = {}): Hono<AppEnv> {
  const now = options.now ?? (() => Date.now());
  const uuid = options.uuid ?? (() => crypto.randomUUID());
  const app = new Hono<AppEnv>();

  // Every stay response, success or error, carries guest-bound data or state: never cache it (R06.10.11).
  app.use("*", async (c, next) => {
    await next();
    c.res.headers.set("Cache-Control", "no-store");
  });

  app.post("/", (c) => postStay(c, now, uuid));

  app.get("/:id", async (c) => {
    const id = stayIdOf(c);
    if (id === undefined) return notFound(c);
    const owner = await sessionDigest(c.get("sid"));
    return respond(c, await staySession(c.env, id).get(owner), StayViewSchema);
  });

  app.get("/:id/fields", async (c) => {
    const id = stayIdOf(c);
    if (id === undefined) return notFound(c);
    const owner = await sessionDigest(c.get("sid"));
    const result = await staySession(c.env, id).fields(owner, c.get("correlationId"));
    return respond(c, result, FieldsResponseSchema, (fields) => ({ fields }));
  });

  app.put("/:id/travelers", async (c) => {
    const id = stayIdOf(c);
    if (id === undefined) return notFound(c);
    const body = SaveTravelersRequestSchema.safeParse(await readJson(c));
    if (!body.success) return invalidRequest(c, body.error);
    const owner = await sessionDigest(c.get("sid"));
    return respond(c, await staySession(c.env, id).saveTravelers(owner, body.data, c.get("correlationId")), StayViewSchema);
  });

  app.put("/:id/contact", async (c) => {
    const id = stayIdOf(c);
    if (id === undefined) return notFound(c);
    const body = SaveContactRequestSchema.safeParse(await readJson(c));
    if (!body.success) return invalidRequest(c, body.error);
    const owner = await sessionDigest(c.get("sid"));
    return respond(c, await staySession(c.env, id).saveContact(owner, body.data, c.get("correlationId")), StayViewSchema);
  });

  app.post("/:id/prebook", async (c) => {
    const id = stayIdOf(c);
    if (id === undefined) return notFound(c);
    const body = PrebookRequestSchema.safeParse(await readOptionalJson(c));
    if (!body.success) return invalidRequest(c, body.error);
    const owner = await sessionDigest(c.get("sid"));
    return respond(c, await staySession(c.env, id).prebook(owner, c.get("correlationId")), StayViewSchema);
  });

  app.post("/:id/acknowledge-price", async (c) => {
    const id = stayIdOf(c);
    if (id === undefined) return notFound(c);
    const body = AcknowledgePriceRequestSchema.safeParse(await readJson(c));
    if (!body.success) return invalidRequest(c, body.error);
    const owner = await sessionDigest(c.get("sid"));
    return respond(c, await staySession(c.env, id).acknowledge(owner, body.data, c.get("correlationId")), StayViewSchema);
  });

  return app;
}
