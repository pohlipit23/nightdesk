// What the Hall_Stage (features/search/hall-stage.tsx) and the room page say to each other beyond the shared
// `HallStageApi` (app/hall-stage-context.ts). The room tells the stage when it is READY (committed, so the move
// can start over it), and a move back carries two signals of the room's: that it takes the step back now
// (`handoff`) and that there is no move to play because the hall's place is stale (`cut`). Both are optional
// for the room, so a stage that does not send them (a unit test's stand-in) behaves as it always did.
import { createContext, useContext } from "react";
import type { HallReverse } from "../../app/hall-stage-context";

/** The signals a move back carries beyond `HallReverse`. */
export interface ReverseSignals {
  /**
   * The room takes the step back now (it calls this just before it navigates, also when its cap forces the step).
   * Without it a route change is the guest leaving by browser history, and the stage drops the copy at once.
   */
  handoff(): void;
  /** There is a held hall but its remembered place is stale: no move, no copy, and the room goes back at once. */
  cut: boolean;
}

/** A `HallReverse` as the stage sends it. */
export type StageReverse = HallReverse & Partial<ReverseSignals>;

const noop = () => undefined;

/** Called by the room page once it has committed; the stage starts its move's deadline and shows its copy then. */
export const RoomReadyContext = createContext<() => void>(noop);

export function useRoomReady(): () => void {
  return useContext(RoomReadyContext);
}
