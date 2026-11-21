// The candelabra's candles (R07.3.6): one candelabrum per room, a tall candle per adult and a tapered candle
// per child. Pure: the party in, the candles out. Counts are held to the form's own limits.
import { MAX_ADULTS, MAX_CHILDREN, MAX_ROOMS } from "../../../../shared/search-request-rules";

export type CandleKind = "adult" | "child";

export interface Candle {
  kind: CandleKind;
}

export interface Candelabrum {
  /** The room number, from 1. */
  room: number;
  candles: Candle[];
}

export interface RoomParty {
  adults: number;
  children: number;
}

const whole = (n: number, min: number, max: number): number => (Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : min);

/** One candelabrum per room (up to the room limit), adults first, then children. */
export function candlesFor(rooms: readonly RoomParty[]): Candelabrum[] {
  return rooms.slice(0, MAX_ROOMS).map((room, i) => {
    const adults = whole(room.adults, 1, MAX_ADULTS);
    const children = whole(room.children, 0, MAX_CHILDREN);
    return {
      room: i + 1,
      candles: [
        ...Array.from({ length: adults }, (): Candle => ({ kind: "adult" })),
        ...Array.from({ length: children }, (): Candle => ({ kind: "child" })),
      ],
    };
  });
}

/** The candles lit across every room. */
export function candleCount(rooms: readonly RoomParty[]): number {
  return candlesFor(rooms).reduce((sum, r) => sum + r.candles.length, 0);
}
