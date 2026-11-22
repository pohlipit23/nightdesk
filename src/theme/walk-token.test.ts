import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { motionByLevel } from "./tokens";

// The walk duration token drives the hall's walk (features/search/hall.css). It must be one second at the default level
// and 0s only for Lights On; a 0s at the default would make every walk a cut. See also
// features/search/hall-motion.test.ts (the track's rules) and e2e/performance.spec.ts ("the hall's motion").

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

interface Rule {
  selector: string;
  body: string;
}

function rules(source: string): Rule[] {
  return [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] ?? "").replace(/\s+/g, " ").trim(), body: m[2] ?? "" }));
}

const declared = (rule: Rule, property: string) => new RegExp(`(?:^|[;\\s])${property}\\s*:\\s*([^;]+)`).exec(rule.body)?.[1]?.trim();

describe("the walk duration token", () => {
  const tokensCss = read("./tokens.css");
  const tokenRules = rules(tokensCss).filter((r) => declared(r, "--nd-dur-walk") !== undefined);

  it("is one second at the default level, the :root values", () => {
    const root = tokenRules.filter((r) => r.selector === ":root");
    expect(root).toHaveLength(1);
    expect(declared(root[0] as Rule, "--nd-dur-walk")).toBe("1s");
    expect(motionByLevel["witching-hour"].durMs.walk).toBe(1000);
  });

  it("is 0s only where the hall must cut: Lights On and its data-motion profile", () => {
    const zero = tokenRules.filter((r) => r.selector !== ":root");
    expect(zero.length).toBeGreaterThan(0);
    for (const rule of zero) {
      expect(declared(rule, "--nd-dur-walk"), rule.selector).toBe("0s");
      expect(/lights-on|data-motion="reduced"/.test(rule.selector), `${rule.selector}: a level with a walk must not set the token to 0s`).toBe(true);
    }
    expect(motionByLevel["lights-on"].durMs.walk).toBe(0);
  });

  // Amended 2026-11-22 (owner ruling): the operating system's reduced-motion setting is ignored. Witching Hour always
  // walks; Lights On is the documented way to stop the motion.
  it("never reads the operating system's reduced-motion setting", () => {
    expect(tokensCss).not.toMatch(/@media[^{]*prefers-reduced-motion/);
  });
});
