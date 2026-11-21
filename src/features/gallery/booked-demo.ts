// The booked demo (R07.10.8): invented data for the Deed of stay and its email, shown only in /gallery and in tests.
// It builds no stay, makes no request and holds no real hotel, brand, guest or address (security.md). Phase 2 replaces
// it with a confirmed stay mapped to the same DeedProps.
import type { DeedProps } from "../../../shared/deed";

export const BOOKED_DEMO: DeedProps = {
  hotelName: "The Hollow Lantern",
  checkIn: "2027-01-14",
  checkOut: "2027-01-16",
  nights: 2,
  party: { adults: 2, children: 1, rooms: 1 },
  leadGuest: "Edmund Wren",
  total: { amount: 48600, currency: "USD" },
  bookingCode: "ND-DEMO-0001",
  cancellation: "Free to cancel until 12 Jan 2027, 18:00 UTC",
  countersigned: true,
};

/** A placeholder address on a reserved domain; nothing is served there. */
export const BOOKED_DEMO_URL = "https://nightdesk.example/confirmation/demo";
