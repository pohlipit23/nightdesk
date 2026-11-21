import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { deedDate, deedDates, deedParty, deedTotal } from "../deed";
import type { DeedProps } from "../deed";
import { deedEmail, esc } from "./deed-email";
import type { DeedEmailProps } from "./deed-email";

const BASE: DeedEmailProps = {
  hotelName: "The Lantern Rooms",
  checkIn: "2026-12-10",
  checkOut: "2026-12-12",
  nights: 2,
  party: { adults: 2, children: 1, rooms: 1 },
  leadGuest: "Ada Thornfield",
  total: { amount: 48600, currency: "USD" },
  bookingCode: "ND-4F7K2Q",
  cancellation: "Free to cancel until 8 Dec 2026, 18:00 UTC",
  countersigned: true,
  bookingUrl: "https://nightdesk.example/confirmation/stay-1",
};

const HOSTILE = [
  "<script>alert(1)</script>",
  '"><img src="https://evil.example/x.png" onerror="alert(1)">',
  "' onmouseover='alert(1)",
  "Tom & Jerry <b>Hotel</b>",
  "line one\r\nBcc: attacker@example.test",
  "javascript:alert(1)",
  "{{ var(--nd-blood) }} url(https://evil.example/a.css)",
];

describe("deedEmail", () => {
  it("returns a subject, an html part and a text part", () => {
    const mail = deedEmail(BASE);
    expect(mail.subject).toBe("Deed of stay - The Lantern Rooms");
    expect(mail.html.startsWith("<!doctype html>")).toBe(true);
    expect(mail.text).toContain("Deed of stay - Booking confirmation");
  });

  it("sets the text heading in sentence case, never in capitals for emphasis (copy-voice)", () => {
    const first = deedEmail(BASE).text.split("\n")[0] ?? "";
    expect(first).toBe("Deed of stay - Booking confirmation");
    expect(first).not.toBe(first.toUpperCase());
  });

  it("is a 600 px table layout with inline styles and literal colours", () => {
    const { html } = deedEmail(BASE);
    expect(html).toMatch(/<table[^>]+width="600"/);
    expect(html).toMatch(/max-width:600px/);
    expect(html).not.toMatch(/<style[\s>]/i);
    expect(html).not.toMatch(/<link[\s>]/i);
    expect(html).not.toContain("var(--");
    expect(html).not.toMatch(/@import|@font-face|font-face/i);
    for (const colour of ["#050303", "#e6d9bc", "#1d130b", "#7d0b10"]) expect(html).toContain(colour);
  });

  it("holds no script, no image and no remote address other than the booking link", () => {
    const { html } = deedEmail(BASE);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<img|<svg|<iframe|<object|<embed|<video|<audio|<form|<input/i);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toMatch(/url\(/i);
    const addresses = html.match(/https?:\/\/[^\s"'<>)]+/g) ?? [];
    expect(addresses).toEqual([BASE.bookingUrl]);
  });

  it("says every figure in the text part too", () => {
    const { text } = deedEmail(BASE);
    for (const figure of [deedTotal(BASE.total), deedDates(BASE), deedParty(BASE.party), BASE.bookingCode, BASE.cancellation, BASE.hotelName, BASE.leadGuest]) {
      expect(text).toContain(figure);
    }
    expect(text).toContain(BASE.bookingUrl);
  });

  it("signs the lead guest's name in blood, as a colour on text, and the desk's countersignature only when it is given", () => {
    const signed = deedEmail(BASE).html;
    expect(signed).toMatch(/color:#7d0b10;[^>]*>Ada Thornfield</);
    expect(signed).toContain("Countersigned by the night desk");
    const open = deedEmail({ ...BASE, countersigned: false });
    expect(open.html).not.toContain("Countersigned");
    expect(open.text).not.toContain("Countersigned");
  });

  it("never sets money, dates or terms in blood", () => {
    const { html } = deedEmail(BASE);
    const bloodSpans = html.match(/color:#7d0b10[^>]*>[^<]*</g) ?? [];
    for (const span of bloodSpans) {
      for (const plain of ["USD", "Dec 2026", "Free to cancel", "ND-4F7K2Q"]) expect(span).not.toContain(plain);
    }
  });

  it("leaves out a count the data lacks", () => {
    const { text } = deedEmail({ ...BASE, party: { adults: 2, children: 0, rooms: 1 } });
    expect(text).toContain("Guests: 1 room, 2 adults");
    expect(text).not.toContain("child");
  });

  it("links only an https address", () => {
    for (const bad of ["javascript:alert(1)", "http://insecure.example/x", "not a url", ""]) {
      const mail = deedEmail({ ...BASE, bookingUrl: bad });
      expect(mail.html).not.toContain("<a ");
      expect(mail.text).not.toContain("Open your booking");
    }
    expect(deedEmail(BASE).html).toContain('<a href="https://nightdesk.example/confirmation/stay-1"');
  });

  it("keeps the subject on one line, whatever the hotel's name holds", () => {
    const { subject } = deedEmail({ ...BASE, hotelName: "Grand\r\nBcc: attacker@example.test" });
    expect(subject).not.toMatch(/[\r\n]/);
    expect(subject.length).toBeLessThanOrEqual(120);
  });

  it("escapes hostile text in every prop", () => {
    for (const hostile of HOSTILE) {
      const { html } = deedEmail({ ...BASE, hotelName: hostile, leadGuest: hostile, cancellation: hostile, bookingCode: hostile });
      expect(html).not.toMatch(/<script/i);
      expect(html).not.toMatch(/<img/i);
      expect(html).not.toContain("<b>");
      expect(html).not.toMatch(/\son[a-z]+\s*=\s*["']?alert/i);
      expect(html).toContain(esc(hostile.replace(/[\r\n]+/g, " ")));
      // The terms keep their lines: each is escaped on its own and the breaks between them are the builder's.
      expect(html).toContain(termsHtml(hostile));
    }
  });

  it("keeps the line breaks of the cancellation terms: in the text part as lines, in the html as escaped lines with breaks", () => {
    const cancellation = "Free to cancel until 8 Dec 2026, 18:00 UTC\r\nAfter that, one night is kept\n\n<b>Nothing</b> after arrival";
    const { html, text } = deedEmail({ ...BASE, cancellation });
    expect(text).toContain("Cancellation: Free to cancel until 8 Dec 2026, 18:00 UTC\n  After that, one night is kept\n  <b>Nothing</b> after arrival");
    expect(html).toContain("Free to cancel until 8 Dec 2026, 18:00 UTC<br>After that, one night is kept<br>&lt;b&gt;Nothing&lt;/b&gt; after arrival");
    expect(html).not.toContain("<b>");
  });

  it("clips a long subject at a character, never between the halves of a surrogate pair", () => {
    // The pair straddles the 120-unit cut: "Deed of stay - " is 15 units, so the emoji starts at unit 119.
    const hotel = `${"x".repeat(104)}\u{1F600}tail`;
    const { subject } = deedEmail({ ...BASE, hotelName: hotel });
    expect(subject.length).toBeLessThanOrEqual(120);
    expect(subject).not.toMatch(/[\ud800-\udbff]$/);
    expect(subject).not.toMatch(/(?<![\ud800-\udbff])[\udc00-\udfff]/);
    expect(subject.endsWith("x")).toBe(true);
    const whole = deedEmail({ ...BASE, hotelName: `${"x".repeat(100)}\u{1F600}` }).subject;
    expect(whole.endsWith("\u{1F600}")).toBe(true);
  });

  it("lets a long unbroken value wrap inside its cell instead of widening the table", () => {
    const long = "W".repeat(120);
    const { html } = deedEmail({ ...BASE, leadGuest: long, bookingCode: long, hotelName: long });
    const cells = html.match(/<td align="right"[^>]*>/g) ?? [];
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) expect(cell).toMatch(/overflow-wrap:anywhere/);
    expect(html).toMatch(/overflow-wrap:anywhere[^>]*>W{120}<\/div>/);
  });
});

describe("deedDate", () => {
  it("formats a real calendar date, leap day included", () => {
    expect(deedDate("2026-12-10")).toBe("10 Dec 2026");
    expect(deedDate("2028-02-29")).toBe("29 Feb 2028");
  });

  it("keeps the year of a date below 0100, which Date.UTC would read as 19xx", () => {
    expect(deedDate("0099-12-10")).toBe("10 Dec 99");
    expect(deedDate("0100-01-01")).toBe("1 Jan 100");
    expect(deedDate("0004-02-29")).toBe("29 Feb 4");
    expect(deedDate("0001-01-01")).toBe("1 Jan 1");
    // Year 0 is not a calendar year: given back as it came, and 0100 is not a leap year.
    expect(deedDate("0000-06-01")).toBe("0000-06-01");
    expect(deedDate("0100-02-29")).toBe("0100-02-29");
  });

  it("gives back a date that does not exist as it came, never another day", () => {
    for (const impossible of ["2027-02-29", "2026-04-31", "2026-13-01", "2026-00-10", "not a date", "2026-12-10T00:00:00Z"]) {
      expect(deedDate(impossible)).toBe(impossible);
    }
  });
});

describe("esc", () => {
  it("escapes the five characters that matter in text and in attributes", () => {
    expect(esc(`<a href="x" title='y'>&</a>`)).toBe("&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;");
  });
});

/** What the html cell for the terms holds for a value: its lines, each escaped, joined by breaks. */
const oneLineOf = (s: string) => s.replace(/[\r\n\t\p{Zl}\p{Zp}]+/gu, " ").replace(/ {2,}/g, " ").trim();
const termsHtml = (s: string) =>
  s
    .split(/\r\n|[\r\n\p{Zl}\p{Zp}]/u)
    .map(oneLineOf)
    .filter((line) => line !== "")
    .map(esc)
    .join("<br>");

describe("properties", () => {
  const word = fc.string({ minLength: 1, maxLength: 24 });
  const hostile = fc.oneof(word, fc.constantFrom(...HOSTILE), fc.string({ unit: fc.constantFrom("<", ">", "&", '"', "'", " ", "a", "b", "\n") }));
  const props = fc.record({
    hotelName: hostile,
    checkIn: fc.constantFrom("2026-12-01", "2027-01-15", "2026-02-28"),
    checkOut: fc.constantFrom("2026-12-04", "2027-01-17", "2026-03-02"),
    nights: fc.integer({ min: 1, max: 30 }),
    party: fc.record({ adults: fc.integer({ min: 1, max: 6 }), children: fc.integer({ min: 0, max: 4 }), rooms: fc.integer({ min: 1, max: 4 }) }),
    leadGuest: hostile,
    total: fc.record({ amount: fc.integer({ min: 0, max: 100_000_000 }), currency: fc.constantFrom("USD", "EUR", "JPY", "GBP") }),
    bookingCode: fc.stringMatching(/^[A-Z0-9-]{4,12}$/),
    cancellation: hostile,
    countersigned: fc.boolean(),
    bookingUrl: fc.constantFrom("https://nightdesk.example/confirmation/a", "https://nightdesk.example/c?x=1&y=2", "javascript:alert(1)", ""),
  }) satisfies fc.Arbitrary<DeedEmailProps>;

  // Feature: ui-redesign, Property 9: The email is script-free, image-free and complete in text
  it("P07.9 has no script, no remote image and no CSS variable for any props", () => {
    fc.assert(
      fc.property(props, (p) => {
        const { html } = deedEmail(p);
        expect(html).not.toMatch(/<script/i);
        expect(html).not.toMatch(/<img|<svg|<iframe/i);
        // Every "<" in the html opens a tag the builder wrote (props are escaped), so the tags are what the client loads.
        // A prop may say "var(--x)" or a web address as plain text; no tag, and so no inline style, may use one.
        const tags = html.match(/<[^>]*>/g) ?? [];
        for (const tag of tags) {
          expect(tag).not.toMatch(/var\(--|\ssrc\s*=|\sbackground\s*=\s*["']?https?:|url\(|@import/i);
          const hrefs = [...tag.matchAll(/\shref="([^"]*)"/g)].map((m) => (m[1] ?? "").replaceAll("&amp;", "&"));
          // The one link is the booking address, and only when it is https.
          for (const href of hrefs) expect(href).toBe(new URL(p.bookingUrl).href);
        }
        const links = tags.filter((tag) => /^<a\s/.test(tag));
        expect(links.length).toBe(p.bookingUrl.startsWith("https://") ? 1 : 0);
      }),
      { numRuns: 200, examples: HOSTILE.map((h) => [{ ...BASE, hotelName: h, leadGuest: h, cancellation: h }] as [DeedEmailProps]) },
    );
  });

  // Feature: ui-redesign, Property 9: The email is script-free, image-free and complete in text
  it("P07.9 escapes every text prop: its escaped form is in the html and no raw markup from it is", () => {
    fc.assert(
      fc.property(props, (p) => {
        const { html } = deedEmail(p);
        for (const value of [p.hotelName, p.leadGuest]) expect(html).toContain(esc(oneLineOf(value)));
        expect(html).toContain(termsHtml(p.cancellation));
        // Any "<" in the html opens a tag the builder wrote: the raw characters of a prop never appear as markup.
        const stripped = html.replace(/<\/?(?:html|head|meta|title|body|table|tr|td|div|a|br)\b[^>]*>/g, "").replace(/<!doctype html>/g, "");
        expect(stripped).not.toContain("<");
      }),
      { numRuns: 200 },
    );
  });

  // Feature: ui-redesign, Property 9: The email is script-free, image-free and complete in text
  it("P07.9 repeats every figure of the html in the text part", () => {
    fc.assert(
      fc.property(props, (p: DeedProps & { bookingUrl: string }) => {
        const { text, html } = deedEmail(p);
        const figures = [deedTotal(p.total), deedDates(p), deedParty(p.party), p.bookingCode];
        for (const figure of figures) {
          expect(html).toContain(esc(figure));
          expect(text).toContain(figure);
        }
        expect(text).toContain(`${p.nights} night`);
        if (p.countersigned) expect(text).toContain("Countersigned by the night desk");
      }),
      { numRuns: 200 },
    );
  });
});
