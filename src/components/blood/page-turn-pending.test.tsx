import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FrightView } from "../../theme/fright";
import { createPageTurnStore, PageTurnLayer } from "./page-turn";

// The stage chunk is held back until `release`, as a slow network holds it: nothing in the stage can observe a change.
const chunk = vi.hoisted(() => {
  let release: () => void = () => undefined;
  const loaded = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { loaded, release: () => release() };
});
vi.mock("./page-turn-stage", async () => {
  await chunk.loaded;
  return { default: () => <div data-slot="page-turn" data-testid="stage" aria-hidden="true" /> };
});

const FULL: FrightView = { presentation: "full", scenery: "changing", motion: "full" };
const REDUCED: FrightView = { presentation: "full", scenery: "changing", motion: "reduced" };
const PLAIN: FrightView = { presentation: "plain", scenery: "none", motion: "reduced" };
const state = { view: FULL };
vi.mock("../../theme/fright", () => ({ useFrightView: () => state.view }));

afterEach(() => {
  state.view = FULL;
});

describe("PageTurnLayer while the stage chunk is still loading (R07.7.5)", () => {
  it.each([
    ["reduced motion", REDUCED],
    ["Lights On", PLAIN],
  ])("ends the stored turn at %s itself, so it cannot play after switching back before the chunk arrives", async (_name, cut) => {
    const store = createPageTurnStore();
    const { rerender, container } = render(<PageTurnLayer store={store} preload={false} />);
    act(() => void store.start());
    expect(store.getSnapshot()).not.toBeNull();
    // The chunk has not arrived: no stage exists to see the preference change.
    state.view = cut;
    rerender(<PageTurnLayer store={store} preload={false} />);
    expect(store.getSnapshot()).toBeNull();
    state.view = FULL;
    rerender(<PageTurnLayer store={store} preload={false} />);
    expect(store.getSnapshot()).toBeNull();
    await act(async () => {
      chunk.release();
      await chunk.loaded;
    });
    expect(store.getSnapshot()).toBeNull();
    expect(container.querySelector('[data-slot="page-turn"]')).toBeNull();
  });
});