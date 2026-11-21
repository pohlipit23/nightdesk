import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { viewOf } from "../../theme/fright";
import type { FrightView } from "../../theme/fright";
import Countersign from "./countersign";

const fright = vi.hoisted(() => ({ view: null as FrightView | null }));
vi.mock("../../theme/fright", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../theme/fright")>();
  return { ...actual, useFrightView: () => fright.view ?? actual.viewOf("witching-hour", false) };
});

// 58 characters: a name the ledger accepts (60 per name field), well past the 32 letters the drips are limited to.
const LONG_NAME = "Maximiliana Alexandrina Featherstonehaugh-Cholmondeley Jr";

afterEach(() => {
  fright.view = null;
});

describe("Countersign with a long lead guest name (R07.9.1)", () => {
  it("signs the whole name at full motion, as it would at a narrow width", () => {
    const { container } = render(<Countersign leadName={LONG_NAME} />);
    expect(container.querySelector('[data-part="signed"] [data-slot="blood-echo"]')?.textContent).toBe(LONG_NAME);
  });

  it("signs the whole name at reduced motion", () => {
    fright.view = viewOf("witching-hour", true);
    const { container } = render(<Countersign leadName={LONG_NAME} />);
    const echo = container.querySelector('[data-part="signed"] [data-slot="blood-echo"]') as HTMLElement;
    expect(echo.textContent).toBe(LONG_NAME);
    expect(echo).toHaveAttribute("data-dry");
  });

  it("is absent at Lights On, where the guest summary above carries the name", () => {
    fright.view = viewOf("lights-on", false);
    const { container } = render(<Countersign leadName={LONG_NAME} />);
    expect(container.firstChild).toBeNull();
  });

  it("wraps the signature inside the sheet and keeps its layers inside the signature (stylesheets)", () => {
    const blood = readFileSync(join(process.cwd(), "src/components/blood/blood.css"), "utf8");
    expect(blood).toMatch(/\[data-variant="signature"\] \[data-part="text"\]\s*\{[^}]*white-space:\s*normal/);
    const payment = readFileSync(join(process.cwd(), "src/features/payment/payment.css"), "utf8");
    const signed = /\[data-slot="payment-page"\] \[data-part="signed"\]\s*\{([^}]*)\}/.exec(payment)?.[1] ?? "";
    // The echo's text and canvas carry positive z-indexes: isolation keeps them from painting over the sticky fare bar.
    expect(signed).toMatch(/isolation:\s*isolate/);
    expect(signed).toMatch(/min-inline-size:\s*0\b/);
  });
});