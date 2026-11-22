import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import BrandLamp, { LAMP_NAME_LIGHTS_OFF, LAMP_NAME_LIGHTS_ON } from "../components/brand-lamp";
import { getFrightLevel, setFrightLevel } from "./fright";

const memory = new Map<string, string>();

beforeEach(() => {
  memory.clear();
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, v),
      removeItem: (k: string) => void memory.delete(k),
    },
  });
  setFrightLevel("witching-hour");
  memory.clear();
});

const lamp = () => screen.getByRole("button", { name: /^Lights o/ });

describe("BrandLamp", () => {
  it("renders the brand with a dotless i and one real button over the dot", () => {
    const { container } = render(<BrandLamp />);
    const brand = container.querySelector('[data-part="brand"]') as HTMLElement;
    expect(brand.textContent).toContain("Nıght Desk");
    expect(brand.querySelectorAll("button")).toHaveLength(1);
    // The visible letters are hidden from a reader; a plain "Night Desk" stands in for them.
    expect(screen.getByText("Night Desk")).toBeInTheDocument();
    expect(lamp().closest('[aria-hidden="true"]')).toBeNull();
  });

  it("is named for what it does and the dot is lit only while the lights are on", () => {
    render(<BrandLamp />);
    expect(screen.getByRole("button", { name: LAMP_NAME_LIGHTS_ON })).not.toHaveAttribute("data-on");
    expect(LAMP_NAME_LIGHTS_ON).toBe("Lights on, plain list, no motion");
    act(() => setFrightLevel("lights-on"));
    expect(screen.getByRole("button", { name: LAMP_NAME_LIGHTS_OFF })).toHaveAttribute("data-on");
    expect(LAMP_NAME_LIGHTS_OFF).toBe("Lights off, the hall");
  });

  // The name already says the next action, so a pressed state would make a reader say "Lights off, the hall, pressed".
  it("carries no pressed state at either level", () => {
    render(<BrandLamp />);
    expect(lamp()).not.toHaveAttribute("aria-pressed");
    act(() => setFrightLevel("lights-on"));
    expect(lamp()).not.toHaveAttribute("aria-pressed");
  });

  it("toggles the level, the root attribute and the stored level on click", async () => {
    render(<BrandLamp />);
    await userEvent.click(lamp());
    expect(getFrightLevel()).toBe("lights-on");
    expect(document.documentElement.getAttribute("data-fright")).toBe("lights-on");
    expect(memory.get("nd-fright")).toBe("lights-on");
    expect(lamp()).toHaveAttribute("data-on");
    await userEvent.click(lamp());
    expect(getFrightLevel()).toBe("witching-hour");
    expect(document.documentElement.getAttribute("data-fright")).toBe("witching-hour");
    expect(memory.get("nd-fright")).toBe("witching-hour");
    expect(lamp()).not.toHaveAttribute("data-on");
  });

  it("follows a level set elsewhere", () => {
    render(<BrandLamp />);
    act(() => setFrightLevel("lights-on"));
    expect(lamp()).toHaveAttribute("data-on");
  });

  it.each(["{Enter}", " "])("works with the keyboard (%j)", async (key) => {
    render(<BrandLamp />);
    await userEvent.tab();
    expect(lamp()).toHaveFocus();
    await userEvent.keyboard(key);
    expect(getFrightLevel()).toBe("lights-on");
    await userEvent.keyboard(key);
    expect(getFrightLevel()).toBe("witching-hour");
  });

  it("is the only tab stop and takes focus in the page order", async () => {
    render(
      <>
        <BrandLamp />
        <button type="button">After</button>
      </>,
    );
    await userEvent.tab();
    expect(lamp()).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
  });

  // jsdom applies no stylesheet, so the visual contract is read from the CSS: a visible ring on keyboard focus,
  // the 24 px hit area (the documented exception to the 44 px rule) and a brightening dot while the lights are on.
  describe("stylesheet", () => {
    const css = readFileSync(join(process.cwd(), "src/components/brand-lamp.css"), "utf8");
    const rule = (selector: string) => {
      const start = css.indexOf(`${selector} {`);
      return start < 0 ? "" : css.slice(start, css.indexOf("}", start));
    };

    it("shows the focus ring on keyboard focus", () => {
      const focus = rule('[data-slot="brand-lamp"]:focus-visible');
      expect(focus).toMatch(/outline:\s*var\(--nd-focus-width\) solid var\(--nd-ecto\)/);
      expect(focus).toMatch(/box-shadow:\s*var\(--nd-shadow-focus\)/);
    });

    it("has a 24 px hit area, the lamp's exception to the 44 px target rule", () => {
      const base = rule('[data-slot="brand-lamp"]');
      expect(base).toMatch(/inline-size:\s*var\(--nd-space-5\)/);
      expect(base).toMatch(/block-size:\s*max\(var\(--nd-space-5\), calc\(0\.38em - var\(--lamp-top\)\)\)/);
    });

    it("anchors the dot to the letter in em, not to the fixed-size hit area (it must not drift at 200% text)", () => {
      const dot = rule('[data-slot="brand-lamp"]::before');
      expect(dot).toMatch(/inset-block-start:\s*calc\(0\.27em - 0\.11em - var\(--lamp-top\)\)/);
      expect(dot).not.toMatch(/--nd-space-5\) \/ 2/);
    });

    it("brightens the dot while the lights are on", () => {
      expect(rule('[data-slot="brand-lamp"][data-on]::before')).toMatch(/background:\s*var\(--nd-lamp-core\)/);
    });
  });
});