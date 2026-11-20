import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ZodError, ZodType } from "zod";
import { FIELD_ERROR_KEY_PATTERN } from "../../shared/errors";
import { formatFirstIssue } from "../../shared/schemas/validation";
import {
  AcknowledgePriceRequestSchema,
  CreateStayRequestSchema,
  FieldsResponseSchema,
  MAX_VALUE_LENGTH,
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
import type { Ctx } from "./respond";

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

// "Empty object or no body": a zero-byte body reads as {}, anything else must be JSON.
async function readOptionalJson(c: Ctx): Promise<unknown> {
  const text = await c.req.text().catch(() => undefined);
  if (text === undefined) return undefined;
  if (text === "") return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function notFound(c: Ctx): Response {
  return errorResponse(c, 404, "not_found", STAY_NOT_FOUND_MESSAGE);
}

// The largest valid body is a full travelers list: MAX_TRAVELERS travelers of MAX_VALUE_KEYS keys of 64 characters
// and values of MAX_VALUE_LENGTH, about 520 KB of JSON. Anything bigger is refused before it is buffered.
export const MAX_STAY_BODY_BYTES = 640 * 1024;

export const FIELD_TOO_LONG_MESSAGE = `Use at most ${MAX_VALUE_LENGTH} characters.`;
export const FIELD_UNREADABLE_MESSAGE = "This detail cannot be read. Enter it again.";
export const CHECK_FIELDS_MESSAGE = "Check the marked details.";

// Schema failures on the two ledger writes, mapped onto the inputs they belong to (R06.5.4), with fixed messages
// only. Issues that do not name a value fall back to the request-level message.
function fieldIssues(error: ZodError, scope: "travelers" | "contact"): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const p = issue.path;
    let key: string | undefined;
    if (scope === "travelers" && p[0] === "travelers" && typeof p[1] === "number" && p[2] === "values" && typeof p[3] === "string") {
      key = `t${p[1]}.${p[3]}`;
    } else if (scope === "contact" && p[0] === "values" && typeof p[1] === "string") {
      key = `c.${p[1]}`;
    }
    if (key === undefined || !FIELD_ERROR_KEY_PATTERN.test(key) || key in out) continue;
    out[key] = issue.code === "too_big" ? FIELD_TOO_LONG_MESSAGE : FIELD_UNREADABLE_MESSAGE;
  }
  return out;
}

// The shared message names the failing path; an unknown key of any length could make it exceed the ApiError limit.
function stayInvalidRequest(c: Ctx, error: ZodError, scope?: "travelers" | "contact"): Response {
  const fields = scope === undefined ? {} : fieldIssues(error, scope);
  if (Object.keys(fields).length > 0) return errorResponse(c, 400, "invalid_request", CHECK_FIELDS_MESSAGE, undefined, fields);
  const message = formatFirstIssue(error);
  return errorResponse(c, 400, "invalid_request", message.length <= 200 ? message : "The request is not valid.");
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
  if (!parsed.success) return stayInvalidRequest(c, parsed.error);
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

  // When the object throws, the hold may or may not exist: the slot stays counted until its provisional expiry
  // rather than being released on a guess.
  const result = await staySession(c.env, stayId).create({
    stayId,
    ownerDigest: owner,
    partnerSearchId,
    request,
    correlationId: c.get("correlationId"),
  });

  // Only a confirmed failure releases the slot. A registry hiccup after the hold is placed must not turn a created
  // stay into an error the guest would retry; the slot then keeps its provisional expiry, which outlasts the create.
  if (result.ok && !TERMINAL.has(result.data.state)) {
    const expiresAt = Date.parse(result.data.expiresAt);
    let recorded = false;
    for (let attempt = 0; attempt < 2 && !recorded; attempt += 1) {
      recorded = await registry.setExpiry(stayId, expiresAt, now()).catch(() => false);
    }
    if (!recorded) logRegistryFailure(c, "setExpiry");
  } else {
    await registry.close(stayId, now()).catch(() => logRegistryFailure(c, "close"));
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
  app.use(
    "*",
    bodyLimit({
      maxSize: MAX_STAY_BODY_BYTES,
      onError: (c) => errorResponse(c as Ctx, 400, "invalid_request", "The request is too large."),
    }),
  );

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
    if (!body.success) return stayInvalidRequest(c, body.error, "travelers");
    const owner = await sessionDigest(c.get("sid"));
    return respond(c, await staySession(c.env, id).saveTravelers(owner, body.data, c.get("correlationId")), StayViewSchema);
  });

  app.put("/:id/contact", async (c) => {
    const id = stayIdOf(c);
    if (id === undefined) return notFound(c);
    const body = SaveContactRequestSchema.safeParse(await readJson(c));
    if (!body.success) return stayInvalidRequest(c, body.error, "contact");
    const owner = await sessionDigest(c.get("sid"));
    return respond(c, await staySession(c.env, id).saveContact(owner, body.data, c.get("correlationId")), StayViewSchema);
  });

  app.post("/:id/prebook", async (c) => {
    const id = stayIdOf(c);
    if (id === undefined) return notFound(c);
    const body = PrebookRequestSchema.safeParse(await readOptionalJson(c));
    if (!body.success) return stayInvalidRequest(c, body.error);
    const owner = await sessionDigest(c.get("sid"));
    return respond(c, await staySession(c.env, id).prebook(owner, c.get("correlationId")), StayViewSchema);
  });

  app.post("/:id/acknowledge-price", async (c) => {
    const id = stayIdOf(c);
    if (id === undefined) return notFound(c);
    const body = AcknowledgePriceRequestSchema.safeParse(await readJson(c));
    if (!body.success) return stayInvalidRequest(c, body.error);
    const owner = await sessionDigest(c.get("sid"));
    return respond(c, await staySession(c.env, id).acknowledge(owner, body.data, c.get("correlationId")), StayViewSchema);
  });

  return app;
}
