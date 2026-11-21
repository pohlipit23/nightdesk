import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkLine, checkText, scopeOf } from "./lint-tokens-rules.mjs";

const hexDigit = fc.constantFrom(..."0123456789abcdefABCDEF".split(""));
const hexColour = fc
  .constantFrom(3, 4, 6, 8)
  .chain((n) => fc.array(hexDigit, { minLength: n, maxLength: n }))
  .map((d) => `#${d.join("")}`);
const channel = fc.integer({ min: 0, max: 255 });
const functionColour = fc.oneof(
  fc.tuple(channel, channel, channel).map(([r, g, b]) => `rgb(${r} ${g} ${b})`),
  fc.tuple(channel, channel, channel).map(([r, g, b]) => `rgba(${r}, ${g}, ${b}, 0.5)`),
  fc.integer({ min: 0, max: 360 }).map((h) => `hsl(${h} 50% 40%)`),
  fc.integer({ min: 0, max: 360 }).map((h) => `oklch(0.5 0.1 ${h})`),
);
const namedColour = fc.constantFrom("red", "blue", "gold", "white", "black", "tan", "teal", "silver", "crimson");
const literal = fc.oneof(hexColour, functionColour);

const outsideTheme = fc.constantFrom(
  "src/components/button.css",
  "src/components/raked-text.tsx",
  "src/features/gallery/gallery.tsx",
  "src/app/Shell.tsx",
  "src/components/popups.css",
);

const literalLine = (value: string, name: string) =>
  fc.constantFrom(
    `  color: ${value};`,
    `  background: ${value} url(x.png);`,
    `<path fill="${value}" />`,
    `<div style={{ color: "${value}" }} />`,
    `<div className="bg-[${value}] p-3" />`,
    `  border: 2px solid ${value};`,
    `  box-shadow: 0 0 0 2px ${value}; /* ${name} */`,
  );

const namedLine = (value: string) =>
  fc.constantFrom(
    `  color: ${value};`,
    `  background-color: ${value};`,
    `  border: 1px solid ${value};`,
    `<circle fill="${value}" />`,
    `<div style={{ backgroundColor: "${value}" }} />`,
    `<div className="text-[${value}]" />`,
    `  outline: 2px solid ${value};`,
  );

const tokenLines = [
  "  color: var(--nd-bone);",
  "  background: var(--nd-brass-plate);",
  "  border: none;",
  "  color: transparent;",
  "  fill: currentColor;",
  "  background: color-mix(in srgb, var(--nd-lamp) 16%, transparent);",
  '<div className="bg-ground text-bone p-3 rounded-1" />',
  "  box-shadow: var(--nd-shadow-focus), var(--nd-shadow-bevel);",
  '<a href="#main">Skip</a>',
  '<a href="#add">Anchor</a>',
  '<Link to="#fade">Anchor</Link>',
  "#root { margin: 0; }",
  '<main id="main" tabIndex={-1}>',
  "  background: url(\"data:image/svg+xml,%3Csvg%3E\");",
  "  font-family: var(--nd-font-ui);",
  '<div className="text-[length:var(--nd-text-2)]" />',
];

describe("properties", () => {
  // Feature: design-system, Property 4: Colour literals are reported and token-only lines are not
  it("P02.4 reports every colour literal form outside src/theme", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          literal.chain((v) => literalLine(v, "x")),
          namedColour.chain((v) => namedLine(v)),
        ),
        outsideTheme,
        fc.integer({ min: 1, max: 500 }),
        (line, path, lineNo) => {
          const violations = checkLine(line, { path, lineNo });
          expect(violations.length).toBeGreaterThan(0);
          expect(violations.every((v) => v.line === lineNo)).toBe(true);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("P02.4 does not report lines that use tokens only", () => {
    fc.assert(
      fc.property(fc.constantFrom(...tokenLines), outsideTheme, (line, path) => {
        expect(checkLine(line, { path, lineNo: 1 })).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });

  it("P02.4 does not apply the colour rules inside src/theme or outside src", () => {
    fc.assert(
      fc.property(literal.chain((v) => literalLine(v, "x")), (line) => {
        expect(checkLine(line, { path: "src/theme/tokens.css", lineNo: 1 })).toEqual([]);
        expect(checkLine(line, { path: "worker/index.ts", lineNo: 1 })).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: design-system, Property 13: Retired and restricted tokens are reported
  const tokenContexts = (token: string, utility: string) =>
    fc.constantFrom(
      `  color: var(${token});`,
      `  --x: var(${token});`,
      `const name = "${token}";`,
      `<div className="${utility}" />`,
      `<div className="hover:${utility} p-3" />`,
    );

  const anyUnderSrc = fc.constantFrom(
    "src/theme/global.css",
    "src/theme/motion.css",
    "src/theme/fright.ts",
    "src/components/button.tsx",
    "src/features/gallery/gallery.tsx",
    "src/app/Shell.tsx",
  );

  it("P02.13 reports --nd-neon everywhere under src except the two token files", () => {
    fc.assert(
      fc.property(tokenContexts("--nd-neon", "bg-neon"), anyUnderSrc, (line, path) => {
        expect(checkLine(line, { path, lineNo: 3 }).length).toBeGreaterThan(0);
      }),
      { numRuns: 100 },
    );
    for (const path of ["src/theme/tokens.css", "src/theme/tokens.ts"]) {
      expect(checkLine("  --nd-neon: red;", { path, lineNo: 1 }).filter((v) => /neon/.test(v.message))).toEqual([]);
    }
  });

  it("P02.13 reports --nd-blood-wet outside the allowed files", () => {
    fc.assert(
      fc.property(tokenContexts("--nd-blood-wet", "text-blood-wet"), anyUnderSrc, (line, path) => {
        expect(checkLine(line, { path, lineNo: 3 }).length).toBeGreaterThan(0);
      }),
      { numRuns: 100 },
    );
    const allowed = [
      "src/theme/tokens.css",
      "src/theme/tokens.ts",
      "src/components/raked-text.tsx",
      "src/components/tally.tsx",
      "src/components/raked-text.css",
      // UI redesign: the blood engine's folder draws marks and nothing else.
      "src/components/blood/blood-draw.ts",
      "src/components/blood/page-turn.css",
    ];
    fc.assert(
      fc.property(tokenContexts("--nd-blood-wet", "text-blood-wet"), fc.constantFrom(...allowed), (line, path) => {
        expect(checkLine(line, { path, lineNo: 3 }).filter((v) => /blood-wet/.test(v.message))).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });
});

describe("--nd-blood-wet in the ledger, payment and confirmation features (R07.8.10, R07.9.3)", () => {
  const marksDirs = ["src/features/ledger/sign.css", "src/features/payment/payment.css", "src/features/confirmation/confirmation.css", "src/features/payment/countersign.tsx"];
  const at = (path: string, line: string) => checkLine(line, { path, lineNo: 1 }).filter((v) => /blood-wet/.test(v.message));

  it("rejects price, money and body text in an allowed directory", () => {
    for (const path of marksDirs) {
      expect(at(path, ".price { color: var(--nd-blood-wet); }").length).toBe(1);
      expect(at(path, "  color: var(--nd-blood-wet);").length).toBe(1);
      expect(at(path, '<span className="text-blood-wet">Total</span>').length).toBe(1);
      expect(at(path, "  --price-colour: var(--nd-blood-wet);").length).toBe(1);
      expect(at(path, '<p style={{ color: "var(--nd-blood-wet)" }}>Total</p>').length).toBe(1);
    }
  });

  it("rejects price text on the real payment stylesheet path, multi-line text colour included", () => {
    const css = ".price {\n  font-weight: bold;\n  color: var(--nd-blood-wet);\n}\n";
    const found = checkText(css, "src/features/payment/payment.css");
    expect(found).toHaveLength(1);
    expect(found[0]?.line).toBe(3);
  });

  it("allows a decorative mark: fill, stroke, background, border, shadow", () => {
    for (const path of marksDirs) {
      for (const line of [
        "  fill: var(--nd-blood-wet);",
        "  stroke: var(--nd-blood-wet);",
        "  background: color-mix(in srgb, var(--nd-blood-wet) 70%, var(--nd-ground));",
        "  border-bottom-color: var(--nd-blood-wet);",
        "  box-shadow: 0 0 0 1px var(--nd-blood-wet);",
        '<path className="stroke-blood-wet" />',
        '<i className="hover:bg-blood-wet" />',
      ]) {
        expect(at(path, line)).toEqual([]);
      }
    }
  });

  it("allows a deliberate decorative text mark with a nd-blood-mark note on the line", () => {
    expect(at("src/features/ledger/ledger.css", "  color: var(--nd-blood-wet); /* nd-blood-mark: the aria-hidden echo */")).toEqual([]);
  });

  it("still allows every use in the blood engine's folder and rejects every use elsewhere", () => {
    expect(at("src/components/blood/blood.css", "  color: var(--nd-blood-wet);")).toEqual([]);
    expect(at("src/features/search/hall.css", "  fill: var(--nd-blood-wet);").length).toBe(1);
  });
});

describe("scopeOf", () => {
  it("scopes each rule by path", () => {
    expect(scopeOf("src/components/button.css")).toEqual({ colours: true, sdkImport: false, retired: true, bloodWet: true, bloodWetMarksOnly: false });
    expect(scopeOf("src/theme/global.css")).toEqual({ colours: false, sdkImport: true, retired: true, bloodWet: true, bloodWetMarksOnly: false });
    expect(scopeOf("src/theme/tokens.ts")).toEqual({ colours: false, sdkImport: true, retired: false, bloodWet: false, bloodWetMarksOnly: false });
    expect(scopeOf("src/components/tally.tsx").bloodWet).toBe(false);
    expect(scopeOf("src/components/blood/blood-canvas.tsx").bloodWet).toBe(false);
    expect(scopeOf("src/features/ledger/ledger.css").bloodWet).toBe(false);
    expect(scopeOf("src/features/payment/payment.css").bloodWet).toBe(false);
    expect(scopeOf("src/features/confirmation/index.tsx").bloodWet).toBe(false);
    // Everything else under src stays restricted: the deed component, the gallery and the search features.
    expect(scopeOf("src/components/deed/deed-of-stay.css").bloodWet).toBe(true);
    expect(scopeOf("src/features/gallery/gallery.css").bloodWet).toBe(true);
    expect(scopeOf("src/features/search/hall.css").bloodWet).toBe(true);
    expect(scopeOf("src\\components\\raked-text.css").bloodWet).toBe(false);
    expect(scopeOf("worker/index.ts")).toEqual({ colours: false, sdkImport: false, retired: false, bloodWet: false, bloodWetMarksOnly: false });
    expect(scopeOf("src/logo.png")).toEqual({ colours: false, sdkImport: false, retired: false, bloodWet: false, bloodWetMarksOnly: false });
  });
});

describe("examples", () => {
  const at = (path: string, line: string) => checkLine(line, { path, lineNo: 1 });

  it("keeps the false positives out", () => {
    expect(at("src/app/Shell.tsx", '<a className="skip-link" href="#main">')).toEqual([]);
    expect(at("src/app/App.css", "#root { margin: 0 }")).toEqual([]);
    expect(at("src/app/Shell.tsx", '<main id="main">')).toEqual([]);
    expect(at("src/components/x.css", "  border: 1px solid var(--nd-line);")).toEqual([]);
  });

  it("reports an SDK import outside src/components", () => {
    expect(at("src/features/gallery/gallery.tsx", 'import { Button } from "@ui-sdk/react/button";').length).toBe(1);
    expect(at("src/theme/fright.ts", 'import "@ui-sdk/react/preferences";').length).toBe(1);
    expect(at("src/components/button.tsx", 'import { Button } from "@ui-sdk/react/button";')).toEqual([]);
  });

  it("names the rule in the message", () => {
    expect(at("src/components/x.css", "color: #fff;")[0]?.message).toMatch(/raw colour #fff/);
  });
});

describe("checkText gaps closed by F8", () => {
  it("catches a named colour on the continuation line of a CSS declaration", () => {
    const css = ".x {\n  box-shadow: var(--nd-shadow-1),\n    0 0 0 2px red;\n}\n";
    const found = checkText(css, "src/components/x.css");
    expect(found).toHaveLength(1);
    expect(found[0]?.line).toBe(2);
  });
  it("does not flag a multi-line declaration made of tokens", () => {
    const css = ".x {\n  box-shadow: var(--nd-shadow-1),\n    var(--nd-shadow-focus);\n}\n";
    expect(checkText(css, "src/components/x.css")).toEqual([]);
  });
  it("scans .jsx files", () => {
    expect(checkText('<div style={{ color: "red" }} />', "src/features/a.jsx").length).toBeGreaterThan(0);
  });
  it("scans test files and fixtures for raw colours but lets them name restricted tokens", () => {
    expect(scopeOf("src/components/x.test.tsx")).toMatchObject({ colours: true, retired: false, bloodWet: false, sdkImport: false });
    expect(scopeOf("src/features/fixtures/a.ts")).toMatchObject({ colours: true, retired: false });
    expect(checkText('expect(x).toBe("#fff");', "src/components/x.test.tsx")).toHaveLength(1);
    expect(checkText('expect(css).not.toContain("--nd-neon");', "src/components/x.test.tsx")).toEqual([]);
  });
  it("does not read an HTML numeric entity as a hex colour", () => {
    fc.assert(
      fc.property(fc.integer({ min: 100, max: 999 }), (n) => {
        expect(checkLine(`<p>Tom &#${n}; Jerry</p>`, { path: "src/features/a.tsx", lineNo: 1 })).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });
  it("still flags a real hex colour next to an entity", () => {
    expect(checkLine("<p style={{ color: '#fff' }}>&#169;</p>", { path: "src/features/a.tsx", lineNo: 1 }).length).toBeGreaterThan(0);
  });
});

describe("the marks-only rule judges each use on its own (ocr round 2)", () => {
  const CSS = "src/features/payment/payment.css";
  const TSX = "src/features/ledger/ledger-page.tsx";
  const lines = (text: string, path: string) => checkText(text, path).filter((v) => /blood-wet/.test(v.message)).map((v) => v.line);

  it("recognises the opt-out note only inside a real comment", () => {
    expect(lines(".nd-blood-mark .price { color: var(--nd-blood-wet); }", CSS)).toEqual([1]);
    expect(lines('.price[data-x="nd-blood-mark"] { color: var(--nd-blood-wet); }', CSS)).toEqual([1]);
    expect(lines('<p className="nd-blood-mark" style={{ color: "var(--nd-blood-wet)" }}>Total</p>', TSX)).toEqual([1]);
    expect(lines('const note = "nd-blood-mark";\nconst style = { color: "var(--nd-blood-wet)" };', TSX)).toEqual([2]);
    expect(lines("/* nd-blood-mark: the aria-hidden echo */ .echo { color: var(--nd-blood-wet); }", CSS)).toEqual([]);
    expect(lines("/* nd-blood-mark */\n.echo { color: var(--nd-blood-wet); }", CSS)).toEqual([2]);
    expect(lines(".echo { color: var(--nd-blood-wet); } /* nd-blood-mark */", CSS)).toEqual([]);
    expect(lines('const s = { color: "var(--nd-blood-wet)" }; // nd-blood-mark: the echo', TSX)).toEqual([]);
    expect(lines('<i style={{ color: "var(--nd-blood-wet)" }} />{/* nd-blood-mark */}', TSX)).toEqual([]);
  });

  it("lets an allowed style property never hide a text colour beside it", () => {
    expect(lines('<span style={{ background: "var(--nd-ground)", color: "var(--nd-blood-wet)" }}>Total</span>', TSX)).toEqual([1]);
    expect(lines('<span style={{ background: "var(--nd-blood-wet)", color: "var(--nd-bone)" }}>Total</span>', TSX)).toEqual([]);
    expect(lines('<span style={{ background: "var(--nd-blood-wet)", color: "var(--nd-blood-wet)" }}>Total</span>', TSX)).toEqual([1]);
    expect(lines('const a = {\n  background: "var(--nd-blood-wet)",\n  color:\n    "var(--nd-blood-wet)",\n};', TSX)).toEqual([4]);
    expect(lines('<i style={{ boxShadow: `0 0 0 1px ${x}, 0 0 4px var(--nd-blood-wet)` }} />', TSX)).toEqual([]);
    expect(lines('<i style={{ ["--price"]: "var(--nd-blood-wet)", "--other": "var(--nd-blood-wet)" }} />', TSX)).toEqual([1]);
  });

  it("matches CSS declarations in CSS only, so an allowed declaration does not swallow the next one", () => {
    expect(lines(".x { background: var(--nd-ground); color: var(--nd-blood-wet); }", CSS)).toEqual([1]);
    expect(lines(".x { color: var(--nd-bone); background: var(--nd-blood-wet) }", CSS)).toEqual([]);
    expect(lines(".x {\n  background: url(a;b.png) var(--nd-blood-wet);\n  color: var(--nd-blood-wet);\n}", CSS)).toEqual([3]);
  });

  it("accounts for a declaration that spans lines and reports the line with the token", () => {
    expect(lines(".x {\n  background:\n    var(--nd-blood-wet);\n}", CSS)).toEqual([]);
    expect(lines(".x {\n  background: linear-gradient(\n    90deg,\n    var(--nd-blood-wet),\n    transparent\n  );\n}", CSS)).toEqual([]);
    expect(lines(".x {\n  box-shadow:\n    0 0 0 1px var(--nd-ground),\n    0 0 4px var(--nd-blood-wet);\n}", CSS)).toEqual([]);
    expect(lines(".x {\n  color:\n    var(--nd-blood-wet);\n}", CSS)).toEqual([3]);
    expect(lines(".x {\n  color:\n    var(--nd-blood-wet); /* nd-blood-mark */\n}", CSS)).toEqual([]);
    expect(lines(".x {\n  color: /* nd-blood-mark */\n    var(--nd-blood-wet);\n}", CSS)).toEqual([]);
  });

  it("rejects a background that paints text, however the rule is laid out", () => {
    const rule = (extra: string) => `.price {\n  background: var(--nd-blood-wet);\n${extra}\n  color: transparent;\n}`;
    expect(lines(rule("  background-clip: text;"), CSS)).toEqual([2]);
    expect(lines(rule("  -webkit-background-clip: text;"), CSS)).toEqual([2]);
    expect(lines(".price {\n  color: transparent;\n  -webkit-background-clip: text;\n  background-image: linear-gradient(var(--nd-blood-wet), var(--nd-ground));\n}", CSS)).toEqual([4]);
    expect(lines(".price { background: var(--nd-blood-wet) text; color: transparent; }", CSS)).toEqual([1]);
    expect(lines(rule("  background-clip: border-box;"), CSS)).toEqual([]);
    expect(lines(".a { background-clip: text; }\n.b { background: var(--nd-blood-wet); }", CSS)).toEqual([]);
    expect(lines('<p style={{ background: "var(--nd-blood-wet)", WebkitBackgroundClip: "text", color: "transparent" }}>1</p>', TSX)).toEqual([1]);
    expect(lines('<p className="bg-blood-wet bg-clip-text text-transparent">1</p>', TSX)).toEqual([1]);
    expect(lines('<p className="bg-blood-wet rounded-1">1</p>', TSX)).toEqual([]);
  });

  it("allows fill and stroke attributes on decorative SVG shapes only", () => {
    expect(lines('<path stroke="var(--nd-blood-wet)" d="M0 0" />', TSX)).toEqual([]);
    expect(lines('<circle fill="var(--nd-blood-wet)" />', TSX)).toEqual([]);
    expect(lines('<path\n  d="M0 0 L1 1"\n  strokeWidth={2}\n  stroke="var(--nd-blood-wet)"\n/>', TSX)).toEqual([]);
    expect(lines('<path fill={active ? "var(--nd-blood-wet)" : "none"} />', TSX)).toEqual([]);
    expect(lines('<text fill="var(--nd-blood-wet)">$120</text>', TSX)).toEqual([1]);
    expect(lines('<path color="var(--nd-blood-wet)" />', TSX)).toEqual([1]);
    expect(lines('<path id="var(--nd-blood-wet)" />', TSX)).toEqual([1]);
    expect(lines('const fill = "var(--nd-blood-wet)";', TSX)).toEqual([1]);
    expect(lines('<svg><path d="x" /></svg>;\nconst fill = "var(--nd-blood-wet)";', TSX)).toEqual([2]);
  });
});