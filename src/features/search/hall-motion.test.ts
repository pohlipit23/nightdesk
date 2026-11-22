import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The hall's walk is the track's `transform` transition over `--nd-dur-walk`. It is a cut only where the token is 0s
// or where the hall marks a cut (`data-cut`). The owner's report that the hall "jumps" is the failure this pins down
// at the source: a rule that leaves the track with no transition. The token is pinned in src/theme/walk-token.test.ts
// and the browser-level check is e2e/performance.spec.ts ("the hall's motion").

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

interface Rule {
  selector: string;
  body: string;
}

/** Every `selector { declarations }` block; keyframe steps come out as their own rules, which these tests skip. */
function rules(source: string): Rule[] {
  return [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] ?? "").replace(/\s+/g, " ").trim(), body: m[2] ?? "" }));
}

const declared = (rule: Rule, property: string) => new RegExp(`(?:^|[;\\s])${property}\\s*:\\s*([^;]+)`).exec(rule.body)?.[1]?.trim();

describe("the hall's track (hall.css)", () => {
  const hall = rules(read("./hall.css"));
  const onTrack = hall.filter((r) => r.selector.includes('[data-part="track"]'));

  it("transitions its transform over the walk duration", () => {
    const base = onTrack.find((r) => r.selector === '[data-slot="hall"] [data-part="track"]');
    expect(base, "the track's own rule").toBeDefined();
    expect(declared(base as Rule, "transition")).toBe("transform var(--nd-dur-walk) var(--nd-ease-walk)");
    expect(declared(base as Rule, "transform")).toContain("var(--current)");
  });

  it("is given no other transition, and is cut only under data-cut", () => {
    for (const rule of onTrack) {
      const transition = declared(rule, "transition");
      if (transition === undefined || rule.selector === '[data-slot="hall"] [data-part="track"]') continue;
      expect(transition, rule.selector).toBe("none");
      expect(rule.selector, "only the hall's own cut may remove the walk").toContain("[data-cut]");
    }
    // No later rule redefines the transition with !important or the longhands, which would win over the base rule.
    for (const rule of onTrack) {
      expect(rule.body, rule.selector).not.toMatch(/transition-(?:duration|property|delay)\s*:/);
      expect(rule.body, rule.selector).not.toMatch(/transition[^;]*!important/);
    }
  });
});
