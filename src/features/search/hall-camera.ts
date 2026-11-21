// The camera walk-in's direction (R07.5.3, R07.5.5). Only the Hall_Stage's frozen copy of the hall provides
// it: a hall with no provider (the live one on /results) plays no move, and its door simply freezes. With a
// provider the hall plays the move when a door is open: `in` walks to the door, turns, swings the leaf and
// pushes through into lamplight; `out` is the same move in reverse (Back to the hall). hall.css holds the
// keyframes; this only says which way they run.
import { createContext } from "react";

export type CameraDirection = "in" | "out";

export const HallCameraContext = createContext<CameraDirection | null>(null);

/**
 * The corridor the live hall had when the door was opened, for the Hall_Stage's copy on the way in. Without it
 * the copy would lay the hall out again with a stopped search and a fresh creep: the waiting slots would go and
 * the figure and fog would move before the first camera frame. `waiting` is whether the live hall showed the
 * waiting slots; `creep` is the count its layout used.
 */
export interface FrozenLayout {
  waiting: boolean;
  creep: number;
}

export const HallFrozenLayoutContext = createContext<FrozenLayout | null>(null);
