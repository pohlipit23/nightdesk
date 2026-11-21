// The blood material (R07.6): the engine, the canvas that draws it and the page turn built on it. Features import
// from here and never draw their own blood. The heavy parts load on demand; this file is only the front door.
export { default as BloodCanvas } from "./blood-canvas";
export type { BloodCanvasProps } from "./blood-canvas";
export { createBlood, mulberry32, settle } from "./blood-engine";
export type { Blood, BloodConfig, BloodFrame, Source } from "./blood-engine";
export { usePageTurn, PageTurnLayer } from "./page-turn";
