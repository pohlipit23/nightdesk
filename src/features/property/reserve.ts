// "Take this key": builds the Create_Stay_Port input from the route, the Search_Context and the selected
// offer (R05.6.2), and turns the result into one ReserveOutcome for the page (R05.6.3 to R05.6.5,
// Requirement 6.10). The port is injected; the page binds it to `createStay` from `src/lib/api/stays.ts`.
import { normalizeRetryAfter } from "../../app/api-error-kind";
import { ApiClientError } from "../../lib/api/client";
import type { CreateStay, CreateStayInput, OfferView, ReserveOutcome, SearchContext } from "./types";

/** `too_many_stays` carries the whole seconds until the earliest hold lapses, 1 to 3600 (R06.10.8). */
export const MAX_HOLD_WAIT_SEC = 3600;

/** The exact request body: `currency` is always present and the `searchId` passes byte for byte. */
export function createStayInput(view: OfferView, ctx: SearchContext, propertyId: string): CreateStayInput {
  return {
    propertyId,
    searchId: ctx.searchId,
    offerId: view.offer.id,
    search: {
      checkIn: ctx.state.checkIn,
      checkOut: ctx.state.checkOut,
      rooms: ctx.state.rooms.map((room) => ({ adults: room.adults, children: [...room.children] })),
      currency: ctx.currency,
    },
  };
}

/**
 * Seconds until a hold lapses, exactly as the Worker sent them; 0 when the body carried no whole number
 * from 1 to 3600, so the page shows the plain line without a time rather than one it made up.
 */
function holdWait(value: number | undefined): number {
  if (value === undefined || !Number.isInteger(value) || value < 1 || value > MAX_HOLD_WAIT_SEC) return 0;
  return value;
}

export function outcomeOf(error: unknown): ReserveOutcome {
  if (!(error instanceof ApiClientError)) return { kind: "failed" };
  switch (error.body.code) {
    case "offer_unavailable":
      return { kind: "taken" };
    case "search_expired":
      return { kind: "expired" };
    case "rate_limited":
      return { kind: "limited", retryAfter: normalizeRetryAfter(error.body.retryAfter) };
    case "too_many_stays":
      return { kind: "too_many", retryAfter: holdWait(error.body.retryAfter) };
    default:
      return { kind: "failed" };
  }
}

/**
 * Reserves the selected offer. A view that is not Selectable is refused without calling the port: an
 * expired one as `expired`, any other as `failed`. Never rejects.
 */
export async function reserve(view: OfferView, ctx: SearchContext, propertyId: string, port: CreateStay): Promise<ReserveOutcome> {
  if (!view.selectable) return view.blockedReason === "expired" ? { kind: "expired" } : { kind: "failed" };
  try {
    const stay = await port(createStayInput(view, ctx, propertyId));
    return { kind: "created", stayId: stay.stayId };
  } catch (error) {
    return outcomeOf(error);
  }
}
