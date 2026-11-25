// The RPC contracts between the stay routes and the two Durable Objects. Plain serializable values only: the routes
// turn results into HTTP responses, the objects never see a Request.
import type { ApiError } from "../../shared/errors";
import type {
  AcknowledgePriceRequest,
  BeginPaymentRequest,
  CreateStayRequest,
  FieldDef,
  SaveContactRequest,
  PaymentRedirect,
  SaveTravelersRequest,
  StayView,
} from "../../shared/schemas/stay";

export interface CreateStayCommand {
  /** Fresh crypto.randomUUID(); the StaySession object is addressed by idFromName(stayId). */
  stayId: string;
  /** SHA-256 hex of the session id (sessionDigest). The raw sid never reaches the object. */
  ownerDigest: string;
  /** The partner's search id, unbound from request.searchId by the route. */
  partnerSearchId: string;
  /** The validated request as the browser sent it, including the session-bound searchId. */
  request: CreateStayRequest;
  correlationId: string;
}

/** Informational only: the route sets the HTTP status itself (201 for create, 200 for everything else). */
export type StayOkStatus = 200 | 201;
export type StayErrorStatus = 400 | 404 | 409 | 410 | 429 | 500 | 502 | 504;

export type StayResult<T = StayView> =
  | {
      ok: true;
      status: StayOkStatus;
      data: T;
      fixture: boolean;
      /** Payment start only: where the guest pays on a hosted page. The route sends it beside the view, never in it. */
      redirect?: PaymentRedirect;
    }
  | {
      ok: false;
      status: StayErrorStatus;
      /** code, message, optional fields and retryAfter; the route re-stamps the correlation id of the request. */
      error: ApiError;
      retryAfter?: number;
      fixture?: boolean;
      /**
       * Create only: the cart call ended without a definite answer (timeout, network, unreadable reply), so a supplier
       * hold may exist. The route then keeps the registry slot counted instead of freeing it.
       */
      holdUnknown?: boolean;
    };

/**
 * One StaySession object per stay. `owner` is always the caller's session digest; a mismatch answers 404
 * `not_found` exactly as an unknown stay does (R06.1.3). `correlationId` ties partner call logs and transition logs
 * to the request.
 */
export interface StaySessionApi {
  create(cmd: CreateStayCommand): Promise<StayResult>;
  get(owner: string): Promise<StayResult>;
  fields(owner: string, correlationId: string): Promise<StayResult<FieldDef[]>>;
  saveTravelers(owner: string, body: SaveTravelersRequest, correlationId: string): Promise<StayResult>;
  saveContact(owner: string, body: SaveContactRequest, correlationId: string): Promise<StayResult>;
  prebook(owner: string, correlationId: string): Promise<StayResult>;
  acknowledge(owner: string, body: AcknowledgePriceRequest, correlationId: string): Promise<StayResult>;
  /**
   * Spec 08. test-balance moves the stay to `booking` in one call; the object's alarm then books it. stripe-test creates
   * a hosted checkout session and answers with its URL in `redirect`; `returnOrigin` is the origin the session's
   * success and cancel URLs point back to (the request's own).
   */
  beginPayment(owner: string, body: BeginPaymentRequest, correlationId: string, returnOrigin?: string): Promise<StayResult>;
  /**
   * stripe-test: reads the checkout session and moves a stay in `paying` to `booking` (paid, amount and currency match)
   * or `payment_failed`. Any other state answers with the stay as it is. Repeating it settles once.
   */
  checkPayment(owner: string, correlationId: string): Promise<StayResult>;
  /** The one explicit restart: `payment_failed` back to `ready_for_payment` while the hold is alive, else `expired`. */
  restartPayment(owner: string, correlationId: string): Promise<StayResult>;
}

export type ReserveResult = { ok: true } | { ok: false; retryAfter: number };

/**
 * One StayRegistry object per browser session, addressed by idFromName(registryName(ownerDigest)). It counts open
 * stays for R06.2.6 and holds no guest data. Times are epoch ms from the caller's clock.
 */
export interface StayRegistryApi {
  reserve(stayId: string, now: number): ReserveResult;
  /**
   * Answers whether the stay is now counted with its real expiry. StaySession.create MUST call it on its own registry
   * entry (registryName(ownerDigest)) after the hold is placed and before it answers success, retrying while it
   * answers; this is the durable reconciliation of the slot. The route repeats the call as a second write; repeating it
   * with the same expiry is harmless.
   */
  setExpiry(stayId: string, expiresAt: number, now: number): boolean;
  /** The stay failed or expired: it no longer counts as open. */
  close(stayId: string, now: number): void;
}

/** The registry object name for a session. Built from the digest so a StaySession can close its own entry. */
export function registryName(ownerDigest: string): string {
  return `session:${ownerDigest}`;
}
