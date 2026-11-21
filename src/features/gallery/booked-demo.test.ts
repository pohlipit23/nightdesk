import { describe, expect, it } from "vitest";
import { deedTotal } from "../../../shared/deed";
import { deedEmail } from "../../../shared/email/deed-email";
import { BOOKED_DEMO, BOOKED_DEMO_URL } from "./booked-demo";

describe("the booked demo (R07.10.8)", () => {
  it("is invented data in the Deed's own props, with no stay or API shape", () => {
    expect(Object.keys(BOOKED_DEMO).sort()).toEqual(
      ["bookingCode", "cancellation", "checkIn", "checkOut", "countersigned", "hotelName", "leadGuest", "nights", "party", "total"].sort(),
    );
  });

  it("names no real hotel brand and points at a reserved example address", () => {
    const brands = /hilton|marriott|hyatt|accor|ibis|sheraton|ritz|four seasons|holiday inn|best western|radisson|wyndham|booking\.com|expedia/i;
    expect(JSON.stringify(BOOKED_DEMO)).not.toMatch(brands);
    expect(new URL(BOOKED_DEMO_URL).hostname.endsWith(".example")).toBe(true);
  });

  it("builds an email without any request, whose figures match the page's", () => {
    const mail = deedEmail({ ...BOOKED_DEMO, bookingUrl: BOOKED_DEMO_URL });
    expect(mail.subject).toBe("Deed of stay - The Hollow Lantern");
    expect(mail.text).toContain(deedTotal(BOOKED_DEMO.total));
    expect(deedTotal(BOOKED_DEMO.total)).toMatch(/^USD.486$/);
    expect(mail.text).toContain("14 Jan 2027 to 16 Jan 2027, 2 nights");
    expect(mail.text).toContain("ND-DEMO-0001");
  });
});
