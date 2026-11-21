import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import EmailPreview from "./email-preview";

describe("EmailPreview (R07.10.7)", () => {
  it("is a sandboxed srcdoc frame with no permissions and a name", () => {
    render(<EmailPreview html="<p>Deed of stay</p>" />);
    const frame = screen.getByTitle("Confirmation email preview");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame).toHaveAttribute("sandbox", "");
    expect(frame).toHaveAttribute("srcdoc", "<p>Deed of stay</p>");
  });

  it("is reachable by keyboard: it is a tab stop, not taken out of the Tab order", async () => {
    render(
      <>
        <button type="button">Before</button>
        <EmailPreview html="<p>x</p>" />
        <button type="button">After</button>
      </>,
    );
    const frame = screen.getByTitle("Confirmation email preview");
    expect(frame).not.toHaveAttribute("tabindex", "-1");
    // A frame is a tab stop when its tabindex is not negative; userEvent does not walk into frames, so this is read.
    expect((frame as HTMLIFrameElement).tabIndex).toBeGreaterThanOrEqual(0);
    frame.focus();
    expect(frame).toHaveFocus();
  });

  it("marks itself focused while the window blurs into it, and clears it when focus leaves (Chromium gives no :focus)", () => {
    render(
      <>
        <EmailPreview html="<p>x</p>" />
        <button type="button">After</button>
      </>,
    );
    const frame = screen.getByTitle("Confirmation email preview");
    expect(frame).not.toHaveAttribute("data-focused");
    frame.focus();
    act(() => void window.dispatchEvent(new Event("blur")));
    expect(frame).toHaveAttribute("data-focused");
    screen.getByRole("button", { name: "After" }).focus();
    act(() => void window.dispatchEvent(new Event("focus")));
    expect(frame).not.toHaveAttribute("data-focused");
  });

  it("draws a focus ring on the frame, in tokens (checked in the stylesheet: jsdom draws nothing)", () => {
    const css = readFileSync(join(process.cwd(), "src/features/gallery/gallery.css"), "utf8");
    const ring = /\[data-slot="gallery-email"\] iframe\[data-focused\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(ring).toMatch(/outline:[^;]*var\(--nd-focus-width\)[^;]*var\(--nd-ecto\)/);
    expect(ring).toMatch(/outline-offset:\s*var\(--nd-focus-offset\)/);
    expect(ring).not.toMatch(/outline:\s*(none|0)\b/);
  });
});