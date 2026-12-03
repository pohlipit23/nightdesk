import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import * as tk from "./tokens";

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

const SUPPLIED = new Set(["src/theme/tokens.css", "src/theme/fonts.css"]);

function cssFiles(): string[] {
  return walk(join(ROOT, "src"))
    .map((full) => relative(ROOT, full).split(sep).join("/"))
    .filter((path) => path.endsWith(".css") && !SUPPLIED.has(path));
}

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
/** The page touches of Witching Hour (D11): held to the same motion and token rules as component CSS. */
const WITCHING_HOUR_CSS = "src/app/witching-hour.css";
const globalCss = read("src/theme/global.css");

const MAPPED_GROUPS = {
  color: tk.color,
  space: tk.space,
  radius: tk.radius,
  font: tk.font,
  fontWeight: tk.fontWeight,
  text: tk.text,
  leading: tk.leading,
  tracking: tk.tracking,
  shadow: tk.shadow,
  ease: tk.ease,
} as const;

describe("global.css mapping", () => {
  for (const [group, tokens] of Object.entries(MAPPED_GROUPS)) {
    it(`maps every ${group} token with var(--nd-...)`, () => {
      for (const name of Object.keys(tokens)) {
        if (name === "--nd-blood-wet") continue;
        expect(globalCss, name).toMatch(new RegExp(`:\\s*var\\(${name}\\)\\s*;`));
      }
    });
  }

  it("does not double the namespace prefix in theme names", () => {
    const theme = globalCss.slice(globalCss.indexOf("@theme"), globalCss.indexOf("@custom-variant"));
    const doubled = [...theme.matchAll(/--(?:(?:radius|font|leading|tracking|shadow|ease)-(?:radius|font|leading|tracking|shadow|ease)|font-weight-weight)-[a-z-]+\s*:/g)];
    expect(doubled.map((m) => m[0])).toEqual([]);
    expect(theme).toContain("--radius-1:");
    expect(theme).toContain("--font-ui:");
  });
  it("scopes shell layout selectors to the shell, not bare header and main", () => {
    const base = globalCss.slice(globalCss.indexOf("@layer base"));
    expect(base).not.toMatch(/^\s*(header|main)\b/m);
  });
  it.each(["tabs-tab", "toast-action", "carousel-indicator"])("gives %s a target-size width and height", (slot) => {
    const css = stripComments(read("src/components/surfaces.css"));
    const rule = css.match(new RegExp(`\\[data-slot="${slot}"\\]\\s*\\{([^}]*)\\}`));
    expect(rule, slot).not.toBeNull();
    expect(rule?.[1]).toMatch(/min-width:\s*var\(--nd-target-min\)/);
    expect(rule?.[1]).toMatch(/min-height:\s*var\(--nd-target-min\)/);
  });
  it("does not map --nd-blood-wet and never names --nd-neon", () => {
    expect(globalCss).not.toContain("--nd-blood-wet");
    expect(globalCss).not.toContain("--nd-neon");
  });

  it("leaves the unmapped groups out of the theme block", () => {
    const theme = globalCss.slice(globalCss.indexOf("@theme"), globalCss.indexOf("@custom-variant"));
    const unmapped = { ...tk.surface, ...tk.mark, ...tk.size, ...tk.z, ...tk.opacity, ...tk.duration, ...tk.motion, ...tk.filter };
    for (const name of Object.keys(unmapped)) expect(theme, name).not.toContain(`var(${name})`);
  });

  it("references only names that exist in tokens.ts", () => {
    const known = new Set(Object.keys(tk.tokens));
    for (const path of ["src/theme/global.css", "src/theme/motion.css", WITCHING_HOUR_CSS, ...cssFiles().filter((p) => p.startsWith("src/components/"))]) {
      const names = stripComments(read(path)).match(/--nd-[a-z0-9-]+/g) ?? [];
      for (const name of names) expect(known.has(name), `${path}: ${name}`).toBe(true);
    }
  });
});

describe("tokens.css and tokens.ts agree", () => {
  it("has the same names and values", () => {
    const css = stripComments(read("src/theme/tokens.css"));
    const start = css.indexOf(":root {") + 7;
    const body = css.slice(start, css.indexOf("\n}", start));
    const fromCss = new Map<string, string>();
    for (const m of body.matchAll(/(--nd-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
      fromCss.set(m[1] as string, (m[2] as string).replace(/\s+/g, ""));
    }
    const fromTs = new Map(Object.entries(tk.tokens).map(([k, v]) => [k, v.replace(/\s+/g, "")]));
    const mismatches: string[] = [];
    for (const [name, value] of fromTs) {
      if (fromCss.get(name) !== value) mismatches.push(`${name}: css=${fromCss.get(name) ?? "missing"} ts=${value}`);
    }
    for (const name of fromCss.keys()) if (!fromTs.has(name)) mismatches.push(`${name}: only in tokens.css`);
    expect(mismatches, "tokens.css and tokens.ts differ. Report to the owner; edit neither file.").toEqual([]);
  });

  it("does not define --nd-neon", () => {
    expect(read("src/theme/tokens.css")).not.toContain("--nd-neon");
    expect(Object.keys(tk.tokens)).not.toContain("--nd-neon");
  });
});

describe("motion audit", () => {
  const files = ["src/theme/motion.css", WITCHING_HOUR_CSS, ...cssFiles().filter((p) => p.startsWith("src/components/") || p.startsWith("src/features/"))];
  const FORBIDDEN_ASSIGN = /--nd-(?:dur-[0-9a-z]+|ambient-state|motion-travel|photo-grade)\s*:/;
  const FORBIDDEN_WORDS = ["data-fright", "data-motion", "prefers-reduced-motion"];
  // The one exception (owner ruling, 2026-12-02, .kiro/specs/destination-pages-seo Requirement 9.7: "no lights on mode
  // for the landing pages"): the destination pages show the same scenery and motion at both levels, so their
  // stylesheet is exempt from the Lights On pause and the travel scaling only. Every other rule still holds for it.
  const ONE_THEME = new Set(["src/features/search/destination-page.css"]);

  it("exempts only destination-page.css, and only from the pause and travel rules", () => {
    expect([...ONE_THEME]).toEqual(["src/features/search/destination-page.css"]);
    expect(files).toContain("src/features/search/destination-page.css");
  });

  function blocks(css: string): Array<{ selector: string; body: string }> {
    const out: Array<{ selector: string; body: string }> = [];
    const re = /([^{}]+)\{([^{}]*)\}/g;
    for (const m of css.matchAll(re)) out.push({ selector: (m[1] as string).trim(), body: m[2] as string });
    return out;
  }

  for (const path of files) {
    const css = stripComments(read(path));

    it(`${path} assigns no per-level motion token and names no level or media query`, () => {
      expect(css).not.toMatch(FORBIDDEN_ASSIGN);
      for (const word of FORBIDDEN_WORDS) expect(css).not.toContain(word);
    });

    it(`${path} pauses every ambient animation through --nd-ambient-state`, () => {
      if (ONE_THEME.has(path)) return;
      for (const { selector, body } of blocks(css)) {
        if (selector.includes("data-doc")) continue;
        const ambient = /animation[^;]*(infinite|--nd-dur-ambient)/.test(body);
        if (ambient) expect(body, selector).toMatch(/animation-play-state:\s*var\(--nd-ambient-state\)/);
      }
    });

    it(`${path} animates only transform and opacity, and scales movement by travel`, () => {
      for (const m of css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)) {
        const frames = m[2] as string;
        for (const decl of frames.matchAll(/([a-z-]+)\s*:\s*([^;}]+)[;}]?/g)) {
          const prop = decl[1] as string;
          const value = decl[2] as string;
          if (!/^[a-z-]+$/.test(prop)) continue;
          expect(["transform", "translate", "scale", "rotate", "opacity"], `${m[1]}: ${prop}`).toContain(prop);
          const moves = prop === "transform" ? /translate|scale/.test(value) : prop === "translate" || prop === "scale";
          const atRest = /^\s*(?:(?:translateY\(0\)|scaleY\(1\)|scale\(1\))\s*)+$|^\s*(?:0 0|1)\s*$/.test(value);
          if (moves && !atRest && !ONE_THEME.has(path)) {
            expect(value, `${m[1]} movement`).toContain("var(--nd-motion-travel)");
          }
        }
      }
    });

    it(`${path} takes every duration from a token`, () => {
      for (const decl of css.matchAll(/(animation-duration|transition-duration|animation-delay|transition-delay)\s*:\s*([^;]+);/g)) {
        expect(decl[2], decl[0]).toMatch(/var\(--nd-dur-/);
      }
      expect(css.replace(/var\([^)]*\)/g, "")).not.toMatch(/(?:animation|transition)[^;{}]*\b\d+(?:\.\d+)?m?s\b/);
    });
  }
});

