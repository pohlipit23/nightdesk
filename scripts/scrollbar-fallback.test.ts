import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const AREAS = {
  "src/features/property/house.css": '[data-slot="house-panel"] [data-part="notice"]',
  "src/features/property/photos.css": '[data-slot="photo-viewer"] [data-part="thumbs"]',
  "src/features/property/room-plates.css": '[data-slot="room-plates"] [data-slot="tabs-list"]',
} as const;

describe("scrollbar fallback for Safari before 18.2", () => {
  for (const [file, selector] of Object.entries(AREAS)) {
    const css = readFileSync(file, "utf8");
    const at = css.indexOf("@supports not (scrollbar-width: thin)");

    it(`${file} keeps its standard declaration and adds a token-built ::-webkit-scrollbar fallback`, () => {
      expect(css).toMatch(/scrollbar-width:\s*thin/);
      expect(at).toBeGreaterThan(-1);
      const block = css.slice(at);
      for (const part of ["", "-track", "-thumb"]) expect(block).toContain(`${selector}::-webkit-scrollbar${part} {`);
      expect(block).toMatch(/var\(--nd-/);
      expect(block).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|\d+px/i);
    });

    it(`${file} applies the ::-webkit-scrollbar rules only inside the @supports not block`, () => {
      expect(css.slice(0, at)).not.toContain("::-webkit-scrollbar");
    });
  }
});
