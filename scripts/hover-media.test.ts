import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// A touch device keeps :hover on the last tapped control. Every :hover rule is therefore inside @media (hover: hover),
// and the gallery's forced preview ([data-preview~="hover"]) stays unconditional so /gallery works on touch.
function files(dir: string, ext: RegExp, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files(path, ext, out);
    else if (ext.test(name)) out.push(path);
  }
  return out;
}

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));

/** The :hover tokens in `css` that are not inside an @media block whose condition names (hover: hover). */
export function bareHovers(css: string): number[] {
  const text = strip(css);
  const stack: boolean[] = [];
  const lines: number[] = [];
  let line = 1;
  let prelude = "";
  for (const ch of text) {
    if (ch === "\n") line++;
    if (ch === "{") {
      stack.push(/@media[^{]*\(\s*hover\s*:\s*hover\s*\)/.test(prelude));
      if (!stack.some(Boolean) && /:hover\b/.test(prelude)) lines.push(line);
      prelude = "";
    } else if (ch === "}" || ch === ";") {
      if (ch === "}") stack.pop();
      prelude = "";
    } else prelude += ch;
  }
  return lines;
}

// Allowance: none. The preview selector is not :hover, so it needs none.
const ALLOWED: string[] = [];

describe("hover media query audit", () => {
  const css = files("src", /\.css$/).filter((f) => !ALLOWED.includes(f.replace(/\\/g, "/")));

  it("finds the audit working: a bare :hover is reported and a wrapped one is not", () => {
    expect(bareHovers("a:hover { color: red }")).toEqual([1]);
    expect(bareHovers("@media (hover: hover) {\n a:hover { color: red }\n}")).toEqual([]);
    expect(bareHovers("@media (hover: hover) {\n a:hover { color: red }\n}\nb:hover { x: y }")).toEqual([4]);
    expect(bareHovers('a[data-preview~="hover"] { x: y }')).toEqual([]);
  });

  it("has no :hover rule outside @media (hover: hover) in any stylesheet under src/", () => {
    const bad = css.flatMap((f) => bareHovers(readFileSync(f, "utf8")).map((l) => `${f}:${l}`));
    expect(bad).toEqual([]);
  });

  it("keeps the gallery's hover preview selector unconditional", () => {
    const controls = readFileSync("src/components/controls.css", "utf8");
    const outside = controls.split("@media (hover: hover)")[0] ?? "";
    expect(outside).toMatch(/\[data-slot="button"\]\[data-preview~="hover"\]/);
  });

  it("uses the nd-hover variant only through its media-aware definition", () => {
    const g = readFileSync("src/theme/global.css", "utf8");
    expect(g).toMatch(/@custom-variant nd-hover \{[\s\S]*@media \(hover: hover\)[\s\S]*&:hover/);
    const classUse = files("src", /\.(tsx|ts|css)$/).filter((f) => !f.endsWith("hover-media.test.ts") && /nd-hover:/.test(readFileSync(f, "utf8")));
    expect(classUse).toEqual([]);
  });
});
