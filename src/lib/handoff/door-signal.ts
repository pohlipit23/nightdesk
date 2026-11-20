// The Door_Signal: emitted when a guest opens a door in the hall or the list, before navigation starts,
// so brief 05 can preload rooms and start its walk-in (R04.12.2, R05.9.1).
import type { SupportedCurrency } from "../../../shared/currency";

export interface DoorOpened {
  /** HotelSummary.id of the opened hotel, as received. */
  propertyId: string;
  /** The search id, exactly as received from the stream or the page (session bound). */
  searchId: string;
  hotelName: string;
  /** 0-based door index, the same as HotelNavState.doorIndex. The guest sees index + 1. */
  doorIndex: number;
  /** The search currency: `state.currency ?? DEFAULT_CURRENCY`. */
  currency: SupportedCurrency;
}

type Listener = (signal: Readonly<DoorOpened>) => void;

// One entry per subscription, so the same function subscribed twice is called twice and unsubscribed once.
const subscriptions: { listener: Listener }[] = [];

/**
 * Calls every listener synchronously, in subscription order. A listener that throws does not stop the
 * others; its error is reported to the console. An async listener is not awaited; its rejection is
 * reported the same way. Listeners added or removed during an emit take effect from the next emit.
 * Every listener gets the same frozen copy, so one listener cannot change what the next one sees.
 */
export function emitDoorOpened(signal: DoorOpened): void {
  const frozen: Readonly<DoorOpened> = Object.freeze({ ...signal });
  for (const { listener } of [...subscriptions]) {
    try {
      const result: unknown = listener(frozen);
      // Promise.resolve inspects the result once and assimilates any thenable; nothing is awaited.
      Promise.resolve(result).catch((error: unknown) => console.error(error));
    } catch (error) {
      console.error(error);
    }
  }
}

/** Subscribes to the Door_Signal. Returns the unsubscribe function; calling it again does nothing. */
export function onDoorOpened(listener: Listener): () => void {
  const entry = { listener };
  subscriptions.push(entry);
  return () => {
    const at = subscriptions.indexOf(entry);
    if (at !== -1) subscriptions.splice(at, 1);
  };
}

/** Which wall a door is on: even indexes on the left, so the first door is on the left (R04.11.1). */
export function doorSideOf(doorIndex: number): "left" | "right" {
  return doorIndex % 2 === 0 ? "left" : "right";
}
