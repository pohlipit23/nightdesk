// What the Hall_Stage (features/search/hall-stage.tsx) tells the room page under it (R07.5.1). The stage keeps a
// frozen copy of the hall for the length of the camera move; the page reads here whether that move is playing
// (so it renders from its first frame but stays inert and rises out of the light), and asks the stage to play
// the move backwards when the guest presses Back to the hall (R07.5.5). A page with no stage above it, as in
// a unit test, gets the quiet default: no move, and nothing to reverse.
import { createContext, useContext } from "react";

/** A move played backwards: settles when it has ended or was cancelled. */
export interface HallReverse {
  done: Promise<void>;
  /** Removes the frozen hall at once (the step back did not happen). */
  cancel(): void;
}

export interface HallStageApi {
  /** True while the stage plays the move into this room. */
  moving: boolean;
  /** Starts the move in reverse over the held hall; null when there is no held hall to play it on. */
  reverse(): HallReverse | null;
}

const QUIET: HallStageApi = { moving: false, reverse: () => null };

export const HallStageContext = createContext<HallStageApi>(QUIET);

export function useHallStage(): HallStageApi {
  return useContext(HallStageContext);
}
