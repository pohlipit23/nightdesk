import { describe, expect, it } from "vitest";
import { deedEmail } from "../../../shared/email/deed-email";
import { BOOKED_DEMO, BOOKED_DEMO_URL } from "./booked-demo";
import { inertLinks } from "./preview-html";

describe("inertLinks (the gallery's email preview)", () => {
  it("turns an anchor into a span with the same look and nothing to follow", () => {
    expect(inertLinks(`<a href="https://x.example/y" style="color:red;">Open</a>`)).toBe(`<span style="color:red;">Open</span>`);
    expect(inertLinks(`<A HREF='https://x.example' target="_top">Go</A >`)).toBe(`<span target="_top">Go</span>`);
  });

  it("leaves a document with no anchor as it was", () => {
    expect(inertLinks(`<p>Deed of stay <b>ND-1</b></p>`)).toBe(`<p>Deed of stay <b>ND-1</b></p>`);
  });

  it("leaves the booked demo's preview with no link and no address to navigate to, and its text intact", () => {
    const mail = deedEmail({ ...BOOKED_DEMO, bookingUrl: BOOKED_DEMO_URL });
    // The email the app sends keeps its real link.
    expect(mail.html).toMatch(/<a href="https:\/\/nightdesk\.example\/confirmation\/demo"/);
    const preview = inertLinks(mail.html);
    expect(preview).not.toMatch(/<a[\s>]/i);
    expect(preview).not.toMatch(/href=/i);
    expect(preview).toContain("Open your booking");
  });
});