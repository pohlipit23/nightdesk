// The Deed of stay for a confirmed stay (R08.6.3): the stay's own facts and the partner's booking code, mapped to the
// props the deed component, the gallery and the confirmation email share. Pure: no request, no clock. The demo
// confirmation has its own mapper (features/payment/demo-deed.ts) and keeps the demo's code; this one never does.
import { toTimeline } from "../../../shared/cancellation-timeline";
import type { DeedProps } from "../../../shared/deed";
import { offerTermsCopy } from "../../../shared/offer-terms";
import type { StayView } from "../../../shared/schemas/stay";

/** Shown in place of a name or hotel the stay does not hold; the deed never invents one. */
export const DEED_MISSING = { hotel: "Hotel name could not be loaded", guest: "Not recorded" } as const;

const GIVEN_KEYS = ["first_name", "given_name"];
const FAMILY_KEYS = ["last_name", "family_name"];

function firstValue(values: Record<string, string>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = values[key]?.trim();
    if (value) return value;
  }
  return "";
}

// The lead guest is the first adult of the offer's first room, as the ledger numbers them. The payment page reads the
// same rule (features/payment/payment-summary.ts); features do not import each other, so the rule is written here too.
function leadGuest(view: Pick<StayView, "travelers" | "offer">): string | null {
  const first = view.offer.rooms[0]?.idx;
  const adults = view.travelers?.filter((t) => t.type === "adult") ?? [];
  const lead = adults.find((t) => t.room === first) ?? adults[0];
  if (!lead) return null;
  const name = [firstValue(lead.values, GIVEN_KEYS), firstValue(lead.values, FAMILY_KEYS)].filter(Boolean).join(" ");
  return name || null;
}

/** The deed of a confirmed stay, or null for any stay that is not confirmed or has no booking code to put on it. */
export function deedFromStay(view: StayView): DeedProps | null {
  if (view.state !== "confirmed" || view.booking === null || view.booking.status !== "confirmed") return null;
  const terms = toTimeline(view.offer).map((step) => step.text);
  const { search } = view;
  return {
    hotelName: view.hotel.name?.trim() || DEED_MISSING.hotel,
    checkIn: search.checkIn,
    checkOut: search.checkOut,
    nights: search.nights,
    party: {
      rooms: search.rooms.length,
      adults: search.rooms.reduce((n, r) => n + r.adults, 0),
      children: search.rooms.reduce((n, r) => n + r.children.length, 0),
    },
    leadGuest: leadGuest(view) ?? DEED_MISSING.guest,
    total: view.total,
    bookingCode: view.booking.code,
    cancellation: terms.length > 0 ? terms.join("; ") : offerTermsCopy.curseClause.noTerms,
    countersigned: true,
  };
}
