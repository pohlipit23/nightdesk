import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ZodError } from "zod";
import { FIELD_ERROR_KEY_PATTERN } from "../../shared/errors";
import {
  AcknowledgePriceRequestSchema,
  CreateStayRequestSchema,
  FieldsResponseSchema,
  MAX_TRAVELERS,
  MAX_VALUE_KEYS,
  MAX_VALUE_LENGTH,
  PrebookRequestSchema,
  SaveContactRequestSchema,
  SaveTravelersRequestSchema,
  StayIdParamSchema,
  StayViewSchema,
  type StayState,
  type StayView,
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
export const FIELD_TOO_LONG_MESSAGE = `Use at most ${MAX_VALUE_LENGTH} characters.`;
export const FIELD_UNREADABLE_MESSAGE = "This detail cannot be read. Enter it again.";
export const CHECK_FIELDS_MESSAGE = "Check the marked details.";

// The largest schema-valid body, encoded at worst: a full travelers list where every value character is escaped by
// JSON (6 bytes per UTF-16 unit), plus keys and punctuation. Anything bigger is refused before it is buffered.
export const MAX_STAY_BODY_BYTES = MAX_TRAVELERS * (MAX_VALUE_KEYS * (64 + 8 + MAX_VALUE_LENGTH * 6) + 64) + 1024;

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

// A fresh stub each call: after an RPC exception a stub may be broken, so a retry must not reuse it.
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

// Schema keys a message or a log line may name. Anything else in a path (a value map key, an unknown key) is
// caller-controlled and is replaced, so rejected input is never echoed or logged.
const SAFE_PATH_KEYS: ReadonlySet<string> = new Set([
  "propertyId", "searchId", "offerId", "search", "checkIn", "checkOut", "rooms", "adults", "children", "currency",
  "travelers", "room", "type", "age", "values", "total", "amount",
]);

function safePath(path: readonly PropertyKey[]): string {
  return path.map((p) => (typeof p === "number" || (typeof p === "string" && SAFE_PATH_KEYS.has(p)) ? String(p) : "*")).join(".");
}

function safeMessage(error: ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "The request is not valid.";
  if (issue.code === "unrecognized_keys") return issue.path.length === 0 ? "Unknown field." : `Unknown field in ${safePath(issue.path)}.`;
  return issue.path.length === 0 ? "The request is not valid." : `Invalid field: ${safePath(issue.path)}`;
}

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

function stayInvalidRequest(c: Ctx, error: ZodError, scope?: "travelers" | "contact"): Response {
  const fields = scope === undefined ? {} : fieldIssues(error, scope);
  if (Object.keys(fields).length > 0) return errorResponse(c, 400, "invalid_request", CHECK_FIELDS_MESSAGE, undefined, fields);
  return errorResponse(c, 400, "invalid_request", safeMessage(error));
}

// The :id must be a lower-case UUID v4; anything else is an unknown stay and no Durable Object is touched.
function stayIdOf(c: Ctx): string | undefined {
  const parsed = StayIdParamSchema.safeParse({ id: c.req.param("id") });
  return parsed.success ? parsed.data.id : undefined;
}

const requireStayId: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (stayIdOf(c) === undefined) return notFound(c);
  await next();
};

function logEvent(c: Ctx, event: string, extra: Record<string, string> = {}): void {
  console.error(JSON.stringify({ event, ...extra, correlationId: c.get("correlationId") }));
}

function contractFailure(c: Ctx, fieldPath: string): Response {
  logEvent(c, "stay_contract_failure", { fieldPath });
  return errorResponse(c, 500, "internal", GUEST_MESSAGES.internal);
}

function fixtureHeaders(result: StayResult<unknown>): Record<string, string> {
  return result.fixture ? { "X-Night-Desk-Fixture": "1" } : {};
}

function errorFrom(c: Ctx, result: Extract<StayResult<unknown>, { ok: false }>): Response {
  const retryAfter =
    result.status === 429 ? parseRetryAfter(String(result.retryAfter ?? result.error.retryAfter ?? "")) : undefined;
  const res = errorResponse(c, result.status, result.error.code, result.error.message, retryAfter, result.error.fields);
  for (const [k, v] of Object.entries(fixtureHeaders(result))) res.headers.set(k, v);
  return res;
}

function dataFrom(c: Ctx, result: StayResult<unknown>, status: number, data: unknown): Response {
  return Response.json(
    { data },
    { status, headers: { "Cache-Control": "no-store", "X-Correlation-Id": c.get("correlationId"), ...fixtureHeaders(result) } },
  );
}

// A successful view is re-parsed with the shared strict schema, so nothing the object keeps to itself (shopping id,
// owner digest, partner search id) can reach the browser, and it must be the stay that was asked for, carrying a
// search id this session can use.
async function checkView(c: Ctx, data: unknown, stayId: string): Promise<{ view: StayView } | { failure: string }> {
  const parsed = StayViewSchema.safeParse(data);
  if (!parsed.success) return { failure: safePath(parsed.error.issues[0]?.path ?? []) };
  if (parsed.data.stayId !== stayId) return { failure: "stayId" };
  const usable = await unbindSearchId(parsed.data.search.searchId, c.get("sid"), c.env.SESSION_SECRET);
  if (usable === undefined) return { failure: "search.searchId" };
  return { view: parsed.data };
}

async function respondView(c: Ctx, result: StayResult, stayId: string): Promise<Response> {
  if (!result.ok) return errorFrom(c, result);
  const checked = await checkView(c, result.data, stayId);
  if ("failure" in checked) return contractFailure(c, checked.failure);
  return dataFrom(c, result, result.status, checked.view);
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
  const stayId = uuid();
  const reserved = await stayRegistry(c.env, owner).reserve(stayId, now());
  if (!reserved.ok) return errorResponse(c, 429, "too_many_stays", TOO_MANY_STAYS_MESSAGE, reserved.retryAfter);

  // When the object throws, or answers something malformed, the hold may or may not exist: the slot stays counted
  // until its provisional expiry rather than being released or shortened on a guess.
  const result = await staySession(c.env, stayId).create({
    stayId,
    ownerDigest: owner,
    partnerSearchId,
    request,
    correlationId: c.get("correlationId"),
  });

  if (!result.ok) {
    // A confirmed failure: no hold is held for this stay, so the slot is released.
    await stayRegistry(c.env, owner)
      .close(stayId, now())
      .catch(() => logEvent(c, "stay_registry_failure", { op: "close" }));
    return errorFrom(c, result);
  }

  const checked = await checkView(c, result.data, stayId);
  if ("failure" in checked) return contractFailure(c, checked.failure);
  const view = checked.view;
  if (view.search.searchId !== request.searchId) return contractFailure(c, "search.searchId");

  if (TERMINAL.has(view.state)) {
    await stayRegistry(c.env, owner)
      .close(stayId, now())
      .catch(() => logEvent(c, "stay_registry_failure", { op: "close" }));
  } else {
    // A registry hiccup after the hold is placed must not turn a created stay into an error the guest would retry.
    let recorded = false;
    for (let attempt = 0; attempt < 2 && !recorded; attempt += 1) {
      recorded = await stayRegistry(c.env, owner)
        .setExpiry(stayId, Date.parse(view.expiresAt), now())
        .catch(() => false);
    }
    if (!recorded) logEvent(c, "stay_registry_failure", { op: "setExpiry" });
  }
  return dataFrom(c, result, result.status, view);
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
  // A malformed id is an unknown stay whatever the body, so it is answered before the body is looked at.
  app.use("/:id", requireStayId);
  app.use("/:id/*", requireStayId);
  app.use(
    "*",
    bodyLimit({
      maxSize: MAX_STAY_BODY_BYTES,
      onError: (c) => errorResponse(c as Ctx, 400, "invalid_request", "The request is too large."),
    }),
  );

  app.post("/", (c) => postStay(c, now, uuid));

  app.get("/:id", async (c) => {
    const id = stayIdOf(c) ?? "";
    const owner = await sessionDigest(c.get("sid"));
    return respondView(c, await staySession(c.env, id).get(owner), id);
  });

  app.get("/:id/fields", async (c) => {
    const id = stayIdOf(c) ?? "";
    const owner = await sessionDigest(c.get("sid"));
    const result = await staySession(c.env, id).fields(owner, c.get("correlationId"));
    if (!result.ok) return errorFrom(c, result);
    const parsed = FieldsResponseSchema.safeParse({ fields: result.data });
    if (!parsed.success) return contractFailure(c, safePath(parsed.error.issues[0]?.path ?? []));
    return dataFrom(c, result, result.status, parsed.data);
  });

  app.put("/:id/travelers", async (c) => {
    const id = stayIdOf(c) ?? "";
    const body = SaveTravelersRequestSchema.safeParse(await readJson(c));
    if (!body.success) return stayInvalidRequest(c, body.error, "travelers");
    const owner = await sessionDigest(c.get("sid"));
    return respondView(c, await staySession(c.env, id).saveTravelers(owner, body.data, c.get("correlationId")), id);
  });

  app.put("/:id/contact", async (c) => {
    const id = stayIdOf(c) ?? "";
    const body = SaveContactRequestSchema.safeParse(await readJson(c));
    if (!body.success) return stayInvalidRequest(c, body.error, "contact");
    const owner = await sessionDigest(c.get("sid"));
    return respondView(c, await staySession(c.env, id).saveContact(owner, body.data, c.get("correlationId")), id);
  });

  app.post("/:id/prebook", async (c) => {
    const id = stayIdOf(c) ?? "";
    const body = PrebookRequestSchema.safeParse(await readOptionalJson(c));
    if (!body.success) return stayInvalidRequest(c, body.error);
    const owner = await sessionDigest(c.get("sid"));
    return respondView(c, await staySession(c.env, id).prebook(owner, c.get("correlationId")), id);
  });

  app.post("/:id/acknowledge-price", async (c) => {
    const id = stayIdOf(c) ?? "";
    const body = AcknowledgePriceRequestSchema.safeParse(await readJson(c));
    if (!body.success) return stayInvalidRequest(c, body.error);
    const owner = await sessionDigest(c.get("sid"));
    return respondView(c, await staySession(c.env, id).acknowledge(owner, body.data, c.get("correlationId")), id);
  });

  return app;
}
