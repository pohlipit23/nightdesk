// Starts the room door's requests the moment a door opens in the hall (R05.1.1, R05.9.1). The property
// route is lazy-loaded, so the subscription lives here, in the composition root, from app start: the hall
// emits before navigation begins and the page claims the promises when it mounts.
import { preloadProperty } from "../features/property/preload";
import { onDoorOpened } from "../lib/handoff/door-signal";

/** The unsubscribe function, for tests; the app never stops listening. */
export const stopDoorPreload = onDoorOpened(({ propertyId, searchId, currency }) => {
  preloadProperty({ propertyId, searchId, currency });
});
