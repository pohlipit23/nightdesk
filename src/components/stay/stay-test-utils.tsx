// Test helpers for the stay pages (imported by tests only): axe in jsdom and a fixed clock.
import { render, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { expect } from "vitest";
import type { FieldDef } from "../../../shared/schemas/stay";
import { KNOWN_FIELDS } from "../../../shared/stay-rules";
import { FRIGHT_LEVELS } from "../../theme/tokens";
import type { FrightLevel } from "../../theme/tokens";
import { getFrightView } from "../../theme/fright";
import BrandLamp from "../brand-lamp";

export const FRIGHT: readonly FrightLevel[] = FRIGHT_LEVELS;

/** Moves the fright level the way a guest does, with the brand lamp (the level API itself stays with the lamp and the sound bridge). */
export async function lampTo(level: FrightLevel): Promise<void> {
  const { container, unmount } = render(<BrandLamp />);
  try {
    const lamp = () => within(container).getByRole("button", { name: /^Lights o/ });
    const lightsOn = getFrightView().presentation === "plain";
    if (lightsOn !== (level === "lights-on")) await userEvent.click(lamp());
    // The lamp says what the level is: stop here if the click did not land the guest where the test claims.
    expect(getFrightView().presentation).toBe(level === "lights-on" ? "plain" : "full");
  } finally {
    unmount();
  }
}
/** A clock fixed half an hour before the sample stay's hold lapses (shared/testing/stay-view.ts). */
export const SAMPLE_NOW = Date.parse("2026-11-20T12:00:00.000Z");

/**
 * Serious and critical axe violations in `root`. jsdom has no layout, so colour contrast is left to the browser
 * checks (Playwright with axe), as is every rule that needs rendering.
 */
export async function seriousViolations(root: Element = document.body): Promise<string[]> {
  const result = await axe.run(root, { rules: { "color-contrast": { enabled: false } }, resultTypes: ["violations"] });
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
}

function knownField(key: string, scope: FieldDef["scope"], required = true): FieldDef {
  const k = KNOWN_FIELDS[key];
  return {
    key,
    scope,
    required,
    label: k?.label ?? key,
    type: k?.type ?? "text",
    ...(k?.options ? { options: [...k.options] } : {}),
    ...(k?.maxLength ? { maxLength: k.maxLength } : {}),
    ...(k?.autocomplete ? { autocomplete: k.autocomplete } : {}),
  };
}

/** A field list like the Worker publishes for a hotel: title and names per guest; names, email, phone for the contact. */
export function ledgerTestFields(): FieldDef[] {
  return [
    knownField("title", "traveler"),
    knownField("first_name", "traveler"),
    knownField("last_name", "traveler"),
    knownField("first_name", "contact"),
    knownField("last_name", "contact"),
    knownField("email", "contact"),
    knownField("phone", "contact", false),
  ];
}