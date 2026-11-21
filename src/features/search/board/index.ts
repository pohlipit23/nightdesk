// The talking board costume, as one chunk (R07.3.10). The search door loads this module after first paint through
// `use-board.ts`; the fields work before it arrives, and at Lights On it is never loaded. Plain SVG and CSS, no
// library.
import "./board.css";

export { Candelabra } from "./candelabra";
export { CornerWords } from "./corner-words";
export { MoonCalendar } from "./moon-calendar";
export { Stars } from "./stars";
export { TalkingBoard } from "./talking-board";
