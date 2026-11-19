import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CAPTION_CAP, TEXT_CAP, toPlainText } from "./sanitize";

const fragment = fc.oneof(
  fc.string(),
  fc.constantFrom(
    "<b>",
    "</b>",
    "<script>alert(1)</script>",
    "<script",
    "<style>x{}</style>",
    "&lt;b&gt;",
    "&amp;lt;i&amp;gt;",
    "&#60;a&#62;",
    "&#x3c;i&#x3e;",
    "<!-- c -->",
    "<",
    "<<a>>",
    "&",
    "  \n ",
  ),
  fc.string({ unit: "binary" }),
);
const text = fc.array(fragment, { maxLength: 12 }).map((p) => p.join(""));

describe("toPlainText", () => {
  it("strips markup and decodes entities", () => {
    expect(toPlainText("<p>Pool &amp; spa<br/>open</p>", TEXT_CAP)).toBe("Pool & spa open");
    expect(toPlainText("a<script>x()</script>b", TEXT_CAP)).toBe("a b");
    expect(toPlainText("&lt;b&gt;bold&lt;/b&gt;", TEXT_CAP)).toBe("bold");
  });

  it("truncates on a code point boundary", () => {
    expect(toPlainText("😀😀😀", 2)).toBe("😀😀");
  });
});

describe("properties", () => {
  // Feature: partner-proxy, Property 5: Sanitized text has no markup and respects its cap
  it("P03.5 output has no markup, respects the cap and is idempotent", () => {
    fc.assert(
      fc.property(text, fc.constantFrom(CAPTION_CAP, TEXT_CAP), (input, cap) => {
        const out = toPlainText(input, cap);
        expect(out).not.toMatch(/<[A-Za-z/!]/);
        expect(out).not.toContain("<");
        expect(Array.from(out).length).toBeLessThanOrEqual(cap);
        expect(toPlainText(out, cap)).toBe(out);
      }),
      { numRuns: 300 },
    );
  });
});
