import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/features/ledger/ledger.css", "utf8");
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] ?? "").replace(/\/\*[\s\S]*?\*\//g, "").trim(), body: m[2] ?? "" }));
const autofill = rules.filter((r) => /:(-webkit-)?autofill/.test(r.selector));

describe("ledger autofill", () => {
  it("has a :autofill rule and a :-webkit-autofill rule, each on its own", () => {
    expect(autofill.map((r) => r.selector.includes(":-webkit-autofill"))).toEqual([false, true]);
    for (const r of autofill) {
      expect(r.selector).not.toMatch(/,/);
      expect(r.selector).not.toMatch(/:is\(/);
      expect(r.body).toMatch(/-webkit-text-fill-color:\s*transparent/);
      expect(r.body).toMatch(/box-shadow:\s*inset 0 0 0 999px var\(--nd-parchment\)/);
    }
  });
  it("applies at Witching Hour only, never to Lights On or forced colours", () => {
    for (const r of autofill) {
      expect(r.selector).toContain('[data-presentation="full"]');
      expect(r.selector).not.toContain('[data-presentation="plain"]');
    }
    expect(css).not.toMatch(/forced-colors[^{]*\{[^}]*autofill/);
  });
  it("takes every colour from tokens", () => {
    for (const r of autofill) expect(r.body).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i);
  });
});
