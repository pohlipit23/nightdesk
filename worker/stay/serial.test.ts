import { describe, expect, it } from "vitest";
import { createSerial } from "./serial";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("createSerial", () => {
  it("starts each run only after the previous one settled", async () => {
    const serial = createSerial();
    const events: string[] = [];
    let releaseFirst: () => void = () => undefined;
    const first = serial.run(
      () =>
        new Promise<string>((resolve) => {
          events.push("first:start");
          releaseFirst = () => {
            events.push("first:end");
            resolve("one");
          };
        }),
    );
    const second = serial.run(async () => {
      events.push("second:start");
      return "two";
    });
    await tick();
    expect(events).toEqual(["first:start"]);
    releaseFirst();
    await expect(first).resolves.toBe("one");
    await expect(second).resolves.toBe("two");
    expect(events).toEqual(["first:start", "first:end", "second:start"]);
  });

  it("keeps going after a failure, and the failure reaches only its own caller", async () => {
    const serial = createSerial();
    const failed = serial.run(async () => {
      throw new Error("boom");
    });
    const thrown = serial.run(() => {
      throw new Error("sync boom");
    });
    const after = serial.run(() => 3);
    await expect(failed).rejects.toThrow("boom");
    await expect(thrown).rejects.toThrow("sync boom");
    await expect(after).resolves.toBe(3);
  });
});
