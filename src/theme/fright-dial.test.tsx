import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import FrightDial from "../components/fright-dial";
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
  setFrightLevel("dusk");
  memory.clear();
});

describe("FrightDial", () => {
  it("is named and shows the three levels with the current one checked", () => {
    render(<FrightDial />);
    expect(screen.getByRole("radiogroup", { name: "Fright level" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Lights On" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "Dusk" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Witching Hour" })).not.toBeChecked();
  });

  it("writes the root attribute and the stored level on change", async () => {
    render(<FrightDial />);
    await userEvent.click(screen.getByRole("radio", { name: "Witching Hour" }));
    expect(document.documentElement.getAttribute("data-fright")).toBe("witching-hour");
    expect(memory.get("nd-fright")).toBe("witching-hour");
    expect(getFrightLevel()).toBe("witching-hour");
    expect(screen.getByRole("radio", { name: "Witching Hour" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "Lights On" }));
    expect(document.documentElement.getAttribute("data-fright")).toBe("lights-on");
    expect(memory.get("nd-fright")).toBe("lights-on");
  });

  it("follows a level set elsewhere", () => {
    render(<FrightDial />);
    act(() => setFrightLevel("lights-on"));
    expect(screen.getByRole("radio", { name: "Lights On" })).toBeChecked();
  });

  it("works with the keyboard", async () => {
    render(<FrightDial />);
    screen.getByRole("radio", { name: "Dusk" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.documentElement.getAttribute("data-fright")).toBe("witching-hour");
  });
});

