// The camera walk-in's direction (R07.5.3, R07.5.5). Only the Hall_Stage's frozen copy of the hall provides
// it: a hall with no provider (the live one on /results) plays no move, and its door simply freezes. With a
// provider the hall plays the move when a door is open: `in` walks to the door, turns, swings the leaf and
// pushes through into lamplight; `out` is the same move in reverse (Back to the hall). hall.css holds the
// keyframes; this only says which way they run.
import { createContext } from "react";

export type CameraDirection = "in" | "out";

export const HallCameraContext = createContext<CameraDirection | null>(null);
