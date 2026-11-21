import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// jsdom does no layout, so the layout rules of the blood are checked in the stylesheet itself.
const css = readFileSync(join(process.cwd(), "src/components/blood/blood.css"), "utf8");
const canvasSource = readFileSync(join(process.cwd(), "src/components/blood/blood-canvas.tsx"), "utf8");

/** The declarations of the first rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, "m").exec(css);
  if (match === null) throw new Error(`no rule for ${selector}`);
  return match[1] ?? "";
}

describe("blood.css", () => {
  it("sets the filter's lighting colour from the lamp token in the stylesheet, not inline", () => {
    expect(rule('[data-slot="blood-defs"] filter')).toMatch(/color:\s*var\(--nd-lamp-core\)/);
    expect(canvasSource).not.toMatch(/nd-lamp-core/);
    expect(canvasSource).not.toMatch(/style=\{\{\s*color/);
  });

  it("lets an echo shrink below its content, so a long unbroken entry cannot widen the field's grid track", () => {
    expect(rule('[data-slot="blood-echo"]')).toMatch(/min-inline-size:\s*0\b/);
  });

  it("keeps a line's echo to one line, cut where it is drawn", () => {
    const text = rule('[data-slot="blood-echo"] [data-part="text"]');
    expect(text).toMatch(/white-space:\s*nowrap/);
    expect(text).toMatch(/overflow:\s*hidden/);
  });

  it("lets a signature wrap inside the sheet instead of cutting it at one line", () => {
    const text = rule('[data-slot="blood-echo"][data-variant="signature"] [data-part="text"]');
    expect(text).toMatch(/white-space:\s*normal/);
    expect(text).toMatch(/overflow:\s*visible/);
    expect(text).toMatch(/overflow-wrap:\s*anywhere/);
  });

  it("reserves the signature's extra height only for the blood signature, never the plain Lights On one", () => {
    expect(rule('[data-slot="blood-echo"][data-variant="signature"]:not([data-presentation="plain"])')).toMatch(/min-block-size:/);
    // No other rule gives the signature a minimum height that the plain rule above would tie with.
    expect(css).not.toMatch(/\[data-variant="signature"\]\s*\{[^}]*min-block-size/);
    expect(rule('[data-slot="blood-echo"][data-presentation="plain"]')).toMatch(/min-block-size:\s*0\b/);
  });

  it("wraps the plain signature too", () => {
    expect(rule('[data-slot="blood-echo"][data-presentation="plain"]')).toMatch(/overflow-wrap:\s*anywhere/);
  });

  it("sizes the underline in the ch of the control's own mono face and size", () => {
    const underline = rule('[data-slot="blood-underline"]');
    expect(underline).toMatch(/font:[^;]*var\(--nd-font-mono\)/);
    expect(underline).toMatch(/var\(--nd-text-3\)/);
  });
});