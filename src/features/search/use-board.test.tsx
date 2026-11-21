// A failed chunk fetch leaves the door the plain form until the page is reloaded: nothing asks the same URL again.
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";

const attempts = vi.hoisted(() => ({ made: 0 }));
const view = vi.hoisted(() => ({ current: { presentation: "full", scenery: "changing", motion: "full" } as FrightView }));

vi.mock("../../theme/fright", () => ({ useFrightView: () => view.current }));
// Every request for the costume chunk fails, and is counted.
vi.mock("./board", () => {
  attempts.made += 1;
  throw new Error("Failed to fetch dynamically imported module");
});

import { loadBoard, useBoard, useBoardPending } from "./use-board";

describe("a failed costume load", () => {
  it("resolves null, and stays failed: later loads and later mounts make no second request", async () => {
    expect(await loadBoard()).toBeNull();
    expect(attempts.made).toBe(1);
    expect(await loadBoard()).toBeNull();
    expect(await loadBoard()).toBeNull();
    expect(attempts.made).toBe(1);

    // A door that mounts afterwards stays plain, is not waiting for the costume, and does not ask again.
    const first = renderHook(() => ({ board: useBoard(), pending: useBoardPending() }));
    await waitFor(() => expect(first.result.current.pending).toBe(false));
    expect(first.result.current.board).toBeNull();
    first.unmount();
    const second = renderHook(() => ({ board: useBoard(), pending: useBoardPending() }));
    await new Promise((r) => setTimeout(r, 30));
    expect(second.result.current).toEqual({ board: null, pending: false });
    expect(attempts.made).toBe(1);
  });

  it("is never pending at Lights On, failed or not", () => {
    view.current = { presentation: "plain", scenery: "none", motion: "reduced" };
    const { result } = renderHook(() => ({ board: useBoard(), pending: useBoardPending() }));
    expect(result.current).toEqual({ board: null, pending: false });
  });
});
