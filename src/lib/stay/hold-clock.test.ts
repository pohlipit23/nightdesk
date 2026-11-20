import { describe, expect, it } from "vitest";
import { clockTime, heldUntil, holdBadgeText, minutesLeft, msUntil } from "./hold-clock";

const AT = "2026-11-20T21:40:00.000Z";
const T = Date.parse(AT);

describe("hold clock", () => {
  it("measures the time left, negative once passed, 0 when unreadable", () => {
    expect(msUntil(AT, T - 90_000)).toBe(90_000);
    expect(msUntil(AT, T + 1)).toBe(-1);
    expect(msUntil("not a date", T)).toBe(0);
  });

  it("formats the local clock time on a 24-hour clock", () => {
    expect(heldUntil(AT, "en-GB", "UTC")).toBe("Held until 21:40");
    expect(heldUntil(AT, "en-GB", "Asia/Singapore")).toBe("Held until 05:40");
    expect(clockTime("2026-11-20T00:05:00Z", "en-US", "UTC")).toBe("00:05");
    expect(clockTime("garbage", "en-GB", "UTC")).toBe("--:--");
  });

  it("adds the minutes left only under 5 minutes", () => {
    expect(holdBadgeText(AT, T - 5 * 60_000, "en-GB", "UTC")).toBe("Held until 21:40");
    expect(holdBadgeText(AT, T - 4 * 60_000 - 1, "en-GB", "UTC")).toBe("Held until 21:40, 5 minutes left");
    expect(holdBadgeText(AT, T - 3 * 60_000, "en-GB", "UTC")).toBe("Held until 21:40, 3 minutes left");
    expect(holdBadgeText(AT, T - 30_000, "en-GB", "UTC")).toBe("Held until 21:40, 1 minute left");
    expect(holdBadgeText(AT, T, "en-GB", "UTC")).toBe("Held until 21:40");
    expect(minutesLeft(AT, T + 60_000)).toBe(0);
  });
});
