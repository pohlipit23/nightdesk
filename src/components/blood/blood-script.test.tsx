import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { font } from "../../theme/tokens";
import { viewOf } from "../../theme/fright";
import type { FrightView } from "../../theme/fright";
import BloodEcho from "./blood-echo";
import { BloodInk } from "./blood-ink";

const fright = vi.hoisted(() => ({ view: null as FrightView | null }));
vi.mock("../../theme/fright", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../theme/fright")>();
  return { ...actual, useFrightView: () => fright.view ?? actual.viewOf("witching-hour") };
});

afterEach(() => {
  fright.view = null;
});

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("the blood script (amended 2026-11-22, owner feedback: the guest's name written in blood)", () => {
  it("writes an echo in the script hand through the blood ink filter, wet with its sheen until it dries", () => {
    const { container } = render(<BloodEcho value="Ada" casing="none" hand="script" />);
    const echo = container.querySelector('[data-slot="blood-echo"]') as HTMLElement;
    expect(echo).toHaveAttribute("data-hand", "script");
    expect(echo).toHaveAttribute("aria-hidden", "true");
    const text = echo.querySelector('[data-part="text"]') as HTMLElement;
    const filter = echo.querySelector("filter") as SVGFilterElement;
    expect(text.style.filter).toContain(`#${filter.id}`);
    // Wet: the lamp's sheen is on it.
    expect(filter.querySelector("feSpecularLighting")).not.toBeNull();
    expect(text).toHaveTextContent("Ada");
  });

  it("lays the glyphs back over the pooled ink, wet and dry, so the threshold never takes a stroke or a diacritic away", () => {
    for (const wet of [true, false]) {
      const { container, unmount } = render(<BloodInk wet={wet}>Zoë Ångström</BloodInk>);
      const nodes = [...container.querySelectorAll("filter > feMerge > feMergeNode")].map((n) => n.getAttribute("in"));
      // The pooled ink first, the glyphs over it, and the sheen (wet only) on top.
      expect(nodes).toEqual(wet ? ["goo", "SourceGraphic", "shineOn"] : ["goo", "SourceGraphic"]);
      unmount();
    }
  });

  // Amended 2026-11-22 (owner ruling): the OS reduced-motion setting is ignored; Lights On is what stops the motion.
  it("is not drawn at Lights On: no filter, no sheen, no canvas", () => {
    fright.view = viewOf("lights-on");
    const { container } = render(<BloodEcho value="Ada" casing="none" hand="script" />);
    expect(container.querySelector("filter")).toBeNull();
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("keeps the display hand, with no filter, unless the script is asked for", () => {
    const { container } = render(<BloodEcho value="ada@example.test" casing="none" />);
    expect(container.querySelector('[data-slot="blood-echo"]')).toHaveAttribute("data-hand", "display");
    expect((container.querySelector('[data-part="text"]') as HTMLElement).style.filter).toBe("");
    expect(container.querySelector('[data-slot="blood-echo"] > [data-slot="blood-defs"] filter[id^="nd-echo-ink"]')).toBeNull();
  });

  it("omits specular lighting on narrow mobile viewports while preserving pooled ink and legible glyphs", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(width < 48rem)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    try {
      const { container } = render(<BloodInk wet>Ada Lantern</BloodInk>);
      expect(container.querySelector("filter feSpecularLighting")).toBeNull();
      const nodes = [...container.querySelectorAll("filter > feMerge > feMergeNode")].map((n) => n.getAttribute("in"));
      expect(nodes).toEqual(["goo", "SourceGraphic"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("writes real text in blood that stays real text (BloodInk), and is plain text at Lights On", () => {
    const { container, rerender } = render(<BloodInk>Ada Lantern</BloodInk>);
    const ink = container.querySelector('[data-slot="blood-ink"]') as HTMLElement;
    expect(ink.closest('[aria-hidden="true"]')).toBeNull();
    expect(screen.getByText("Ada Lantern")).toHaveAttribute("data-part", "ink-text");
    expect(container.querySelector("filter feSpecularLighting")).toBeNull();
    fright.view = viewOf("lights-on");
    rerender(<BloodInk>Ada Lantern</BloodInk>);
    expect(container.querySelector('[data-slot="blood-ink"], filter')).toBeNull();
    expect(container.textContent).toBe("Ada Lantern");
  });

  it("is a self-hosted, openly licensed face with one weight, declared lazily with the blood and never synthesised", () => {
    expect(font["--nd-font-script"]).toMatch(/^"Night Desk Blood Script", .*cursive$/);
    const css = read("src/components/blood/blood-script.css");
    const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1] ?? "");
    expect(faces).toHaveLength(2);
    for (const face of faces) {
      expect(face).toMatch(/font-family: "Night Desk Blood Script"/);
      expect(face).toMatch(/font-weight: 400/);
      expect(face).toMatch(/src: url\("\.\.\/\.\.\/theme\/fonts\/nd-blood-script-[a-z-]+-400-normal\.woff2"\) format\("woff2"\)/);
      expect(face).not.toMatch(/https?:/);
    }
    expect(css).toMatch(/font-synthesis: none/);
    // Not in the theme's always-loaded fonts.css: only the pages that sign a name declare it.
    expect(read("src/theme/fonts.css")).not.toMatch(/font-family: "Night Desk Blood Script"/);
    const licence = read("src/theme/fonts/OFL-meddon.txt");
    expect(licence).toMatch(/SIL OPEN FONT LICENSE Version 1\.1/);
    expect(licence).toMatch(/Reserved Font Name 'Meddon'/);
    expect(licence).toMatch(/does not use it/);
  });
});
