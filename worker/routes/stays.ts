import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ZodError } from "zod";
import { API_ERROR_CODES, FIELD_ERROR_KEY_PATTERN } from "../../shared/errors";
import {
  AcknowledgePriceRequestSchema,
  BeginPaymentRequestSchema,
  CheckPaymentRequestSchema,
  CreateStayRequestSchema,
  FieldsResponseSchema,
  MAX_TRAVELERS,
  MAX_VALUE_KEYS,
  MAX_VALUE_LENGTH,
  PaymentRedirectSchema,
  PrebookRequestSchema,
  RestartPaymentRequestSchema,
  SaveContactRequestSchema,
  SaveTravelersRequestSchema,
  StayIdParamSchema,
  StayViewSchema,
  type StayState,
  type StayView,
} from "../../shared/schemas/stay";
import type { AppEnv } from "../index";
import { errorResponse } from "../lib/errors";
import { unbindSearchId, unbindSearchIdFor } from "../lib/search-binding";
import { sessionDigest, type Env } from "../lib/session";
import { GUEST_MESSAGES, parseRetryAfter } from "../partner/errors";
import { registryName, type StayResult, type StaySessionApi } from "../stay/api";
import type { Ctx } from "./respond";

export const STAY_NOT_FOUND_MESSAGE = "No such door on this floor.";
export const TOO_MANY_STAYS_MESSAGE = "The desk can only hold three rooms for you. Wait until a hold lapses.";
export const FIELD_TOO_LONG_MESSAGE = `Use at most ${MAX_VALUE_LENGTH} characters.`;
export const FIELD_UNREADABLE_MESSAGE = "This detail cannot be read. Enter it again.";
export const CHECK_FIELDS_MESSAGE = "Check the marked details.";

// The largest schema-valid bodies, encoded at worst: every key and value character escaped by JSON (6 bytes per
// UTF-16 unit), plus punctuation. Anything bigger is refused before it is buffered.
const VALUE_MAP_BYTES = MAX_VALUE_KEYS * (64 * 6 + MAX_VALUE_LENGTH * 6 + 8) + 64;
export const TRAVELERS_BODY_BYTES = MAX_TRAVELERS * (VALUE_MAP_BYTES + 64) + 1024;
// Contact, create, prebook and acknowledge carry at most one value map or a few short strings.
export const SMALL_BODY_BYTES = VALUE_MAP_BYTES + 8 * 1024;
/** The largest body any stay route accepts. */
export const MAX_STAY_BODY_BYTES = TRAVELERS_BODY_BYTES;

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

const ERROR_STATUSES: ReadonlySet<number> = new Set([400, 404, 409, 410, 429, 500, 502, 504]);
const ERROR_CODES: ReadonlySet<string> = new Set(API_ERROR_CODES);

// Only a well-formed failure is a confirmed failure. Anything else from the object is a contract break whose outcome
// (a hold or not) is unknown.
function isFailure(result: unknown): result is Extract<StayResult<unknown>, { ok: false }> {
  if (typeof result !== "object" || result === null) return false;
  const r = result as Record<string, unknown>;
  if (r.ok !== false || typeof r.status !== "number" || !ERROR_STATUSES.has(r.status)) return false;
  const e = r.error as Record<string, unknown> | null | undefined;
  return typeof e === "object" && e !== null && typeof e.code === "string" && ERROR_CODES.has(e.code) && typeof e.message === "string";
}

function isSuccess(result: unknown): result is Extract<StayResult<unknown>, { ok: true }> {
  return typeof result === "object" && result !== null && (result as { ok?: unknown }).ok === true;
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

// The route owns the success status: 200 for every call but create.
async function respondView(c: Ctx, result: StayResult, stayId: string): Promise<Response> {
  if (isFailure(result)) return errorFrom(c, result);
  if (!isSuccess(result)) return contractFailure(c, "result");
  const checked = await checkView(c, result.data, stayId);
  if ("failure" in checked) return contractFailure(c, checked.failure);
  return dataFrom(c, result, 200, checked.view);
}

// The payment start answers `{data: StayView}` and, when the guest has to pay on a hosted page, `redirect` beside it. The
// redirect is checked against the one allowed checkout origin before it leaves; the view never carries it.
async function respondStart(c: Ctx, result: StayResult, stayId: string): Promise<Response> {
  if (isFailure(result)) return errorFrom(c, result);
  if (!isSuccess(result)) return contractFailure(c, "result");
  const checked = await checkView(c, result.data, stayId);
  if ("failure" in checked) return contractFailure(c, checked.failure);
  if (result.redirect === undefined) return dataFrom(c, result, 200, checked.view);
  const redirect = PaymentRedirectSchema.safeParse(result.redirect);
  if (!redirect.success) return contractFailure(c, "redirect");
  return Response.json(
    { data: checked.view, redirect: redirect.data },
    { status: 200, headers: { "Cache-Control": "no-store", "X-Correlation-Id": c.get("correlationId"), ...fixtureHeaders(result) } },
  );
}

// A body that fails the schema on a valid id: a stay of another session still answers 404 (R06.1.3), so the owner
// is checked before the 400 is given. If the object cannot be asked, the 400 stands.
async function rejectBody(c: Ctx, id: string, error: ZodError, scope?: "travelers" | "contact"): Promise<Response> {
  try {
    const owned = await staySession(c.env, id).get(await sessionDigest(c.get("sid")));
    if (isFailure(owned) && owned.status === 404) return notFound(c);
  } catch {
    // Fall through to the validation answer.
  }
  return stayInvalidRequest(c, error, scope);
}

async function postStay(c: Ctx, now: () => number, uuid: () => string): Promise<Response> {
  const parsed = CreateStayRequestSchema.safeParse(await readJson(c));
  if (!parsed.success) return stayInvalidRequest(c, parsed.error);
  const request = parsed.data;
  const sid = c.get("sid");
  // A search id this session was not given looks the same as an expired one. So does one issued for other dates, another
  // party or another currency: the hold and the ledger must follow the search the offers came from, so the guest is
  // sent back to search again (410) rather than holding one party and naming another.
  const partnerSearchId = await unbindSearchIdFor(request.searchId, sid, c.env.SESSION_SECRET, request.search);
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

  if (isFailure(result)) {
    // A confirmed failure frees the slot. When the cart call ended without a definite answer a supplier hold may exist,
    // so the slot stays counted until its reservation lapses.
    // Anything but a clear boolean is a broken reply whose hold may exist: the slot stays counted.
    if (result.holdUnknown !== undefined && typeof result.holdUnknown !== "boolean") return contractFailure(c, "holdUnknown");
    if (result.holdUnknown !== true) {
      await stayRegistry(c.env, owner)
        .close(stayId, now())
        .catch(() => logEvent(c, "stay_registry_failure", { op: "close" }));
    }
    return errorFrom(c, result);
  }
  if (!isSuccess(result)) return contractFailure(c, "result");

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
  return dataFrom(c, result, 201, view);
}

/** The stay routes, mounted at /api/stays behind the session guard and RL_GENERAL. */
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
  const limit = (maxSize: number) =>
    bodyLimit({ maxSize, onError: (c) => errorResponse(c as Ctx, 400, "invalid_request", "The request is too large.") });

  app.post("/", limit(SMALL_BODY_BYTES), (c) => postStay(c, now, uuid));

  app.get("/:id", async (c) => {
    const id = stayIdOf(c) ?? "";
    const owner = await sessionDigest(c.get("sid"));
    return respondView(c, await staySession(c.env, id).get(owner), id);
  });

  app.get("/:id/fields", async (c) => {
    const id = stayIdOf(c) ?? "";
    const owner = await sessionDigest(c.get("sid"));
    const result = await staySession(c.env, id).fields(owner, c.get("correlationId"));
    if (isFailure(result)) return errorFrom(c, result);
    if (!isSuccess(result)) return contractFailure(c, "result");
    const parsed = FieldsResponseSchema.safeParse({ fields: result.data });
    if (!parsed.success) return contractFailure(c, safePath(parsed.error.issues[0]?.path ?? []));
    return dataFrom(c, result, 200, parsed.data);
  });

  app.put("/:id/travelers", limit(TRAVELERS_BODY_BYTES), async (c) => {
    const id = stayIdOf(c) ?? "";
    const raw = await readJson(c);
    // Counted before the schema runs, so an oversized list costs one check, not one issue per element.
    const list = typeof raw === "object" && raw !== null ? (raw as { travelers?: unknown }).travelers : undefined;
    if (Array.isArray(list) && list.length > MAX_TRAVELERS) return errorResponse(c, 400, "invalid_request", "Invalid field: travelers");
    const body = SaveTravelersRequestSchema.safeParse(raw);
    if (!body.success) return rejectBody(c, id, body.error, "travelers");
    const owner = await sessionDigest(c.get("sid"));
    return respondView(c, await staySession(c.env, id).saveTravelers(owner, body.data, c.get("correlationId")), id);
  });

  app.put("/:id/contact", limit(SMALL_BODY_BYTES), async (c) => {
    const id = stayIdOf(c) ?? "";
    const raw = await readJson(c);
    const values = typeof raw === "object" && raw !== null ? (raw as { values?: unknown }).values : undefined;
    if (typeof values === "object" && values !== null && Object.keys(values).length > MAX_VALUE_KEYS) {
      return errorResponse(c, 400, "invalid_request", "Invalid field: values");
    }
    const body = SaveContactRequestSchema.safeParse(raw);
    if (!body.success) return rejectBody(c, id, body.error, "contact");
    const owner = await sessionDigest(c.get("sid"));
    return respondView(c, await staySession(c.env, id).saveContact(owner, body.data, c.get("correlationId")), id);
  });

  app.post("/:id/prebook", limit(SMALL_BODY_BYTES), async (c) => {
    const id = stayIdOf(c) ?? "";
    const body = PrebookRequestSchema.safeParse(await readOptionalJson(c));
    if (!body.success) return rejectBody(c, id, body.error);
    const owner = await sessionDigest(c.get("sid"));
    return respondView(c, await staySession(c.env, id).prebook(owner, c.get("correlationId")), id);
  });

  app.post("/:id/acknowledge-price", limit(SMALL_BODY_BYTES), async (c) => {
    const id = stayIdOf(c) ?? "";
    const body = AcknowledgePriceRequestSchema.safeParse(await readJson(c));
    if (!body.success) return rejectBody(c, id, body.error);
    const owner = await sessionDigest(c.get("sid"));
    return respondView(c, await staySession(c.env, id).acknowledge(owner, body.data, c.get("correlationId")), id);
  });

  // Pressing Pay is the guest's acceptance of the terms, so the body is exactly {acceptTerms: true}.
  app.post("/:id/payment", limit(SMALL_BODY_BYTES), async (c) => {
    const id = stayIdOf(c) ?? "";
    const body = BeginPaymentRequestSchema.safeParse(await readJson(c));
    if (!body.success) return rejectBody(c, id, body.error);
    const owner = await sessionDigest(c.get("sid"));
    // The hosted page returns the guest to the origin they are on now.
    const origin = new URL(c.req.url).origin;
    return respondStart(c, await staySession(c.env, id).beginPayment(owner, body.data, c.get("correlationId"), origin), id);
  });

  // A return from the hosted page only asks the Worker to read the provider's session. The body is empty: nothing the
  // browser says (or the return URL carries) is read as proof of payment.
  app.post("/:id/payment/check", limit(SMALL_BODY_BYTES), async (c) => {
    const id = stayIdOf(c) ?? "";
    const body = CheckPaymentRequestSchema.safeParse(await readOptionalJson(c));
    if (!body.success) return rejectBody(c, id, body.error);
    const owner = await sessionDigest(c.get("sid"));
    return respondView(c, await staySession(c.env, id).checkPayment(owner, c.get("correlationId")), id);
  });

  // The one explicit restart of a payment that failed or was cancelled.
  app.post("/:id/payment/restart", limit(SMALL_BODY_BYTES), async (c) => {
    const id = stayIdOf(c) ?? "";
    const body = RestartPaymentRequestSchema.safeParse(await readOptionalJson(c));
    if (!body.success) return rejectBody(c, id, body.error);
    const owner = await sessionDigest(c.get("sid"));
    return respondView(c, await staySession(c.env, id).restartPayment(owner, c.get("correlationId")), id);
  });

  return app;
}
