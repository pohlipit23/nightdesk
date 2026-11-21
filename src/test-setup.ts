import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}

vi.stubGlobal("__TURNSTILE_SITE_KEY__", "1x00000000000000000000AA");
vi.stubGlobal("__APP_VERSION__", "test");

// jsdom lacks these browser APIs; the UI SDK needs them before any popup opens.
globalThis.__UI_SDK_STRICT__ = true;
HTMLElement.prototype.showPopover = function () {};
HTMLElement.prototype.hidePopover = function () {};
Element.prototype.getAnimations = () => [];
Element.prototype.scrollIntoView = function () {};
Element.prototype.checkVisibility = () => true;
Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
// jsdom has no canvas: the blood canvas draws nothing here, and its tests give it a recording context of their own.
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
document.elementFromPoint = () => null;
document.elementsFromPoint = () => [];
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
document.head.append(
  Object.assign(document.createElement("style"), {
    textContent: "[popover] { display: block !important }",
  }),
);

// jsdom has no canvas (its getContext logs "not implemented" and returns undefined): for each test the blood canvas gets
// a context of null and draws nothing. A spy, not a replaced prototype method, so each test restores it; the blood
// tests give the canvas a recording context of their own on top of it.
let noCanvas: { mockRestore(): void } | null = null;
beforeEach(() => {
  noCanvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  noCanvas?.mockRestore();
  noCanvas = null;
});
