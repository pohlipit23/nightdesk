// The hotel overview's art direction (owner review 2026-11-22, three looks to choose from). The three looks share
// every piece of data and logic on the page; they differ only in composition and styling (overview.css), so the
// page reads one value and sets it on the door as `data-look`. Chosen with `?look=a|b|c` (or the look's name);
// anything else is the default. Read once per visit, so the page's own searches, which rewrite the URL, keep it.

export const LOOKS = ["door", "wall", "register"] as const;
export type Look = (typeof LOOKS)[number];

/** The owner's pick until they choose otherwise: the claw-marked door (see the report of 2026-11-22). */
export const DEFAULT_LOOK: Look = "door";

const BY_LETTER: Readonly<Record<string, Look>> = { a: "door", b: "wall", c: "register" };

/** The letter each look is chosen by in the query, for links (the gallery). */
export const LOOK_LETTER: Readonly<Record<Look, string>> = { door: "a", wall: "b", register: "c" };

/** The look a query string asks for (`look=a|b|c` or a look's name, case-insensitive), or null when it names none. */
export function askedLook(search: string | URLSearchParams): Look | null {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  const raw = (params.get("look") ?? "").trim().toLowerCase();
  if (Object.hasOwn(BY_LETTER, raw)) return BY_LETTER[raw]!;
  return (LOOKS as readonly string[]).includes(raw) ? (raw as Look) : null;
}

/** The look a query string asks for; the default when it names none. */
export function lookOf(search: string | URLSearchParams): Look {
  return askedLook(search) ?? DEFAULT_LOOK;
}

export const LOOK_STORAGE_KEY = "nd-hotel-look";

/** Where a chosen look is kept for the rest of the browser session; null when storage is unavailable. */
export interface LookStore {
  get(): string | null;
  set(value: string): void;
}

function sessionStore(): LookStore | null {
  try {
    const storage = globalThis.sessionStorage;
    if (storage === undefined) return null;
    return { get: () => storage.getItem(LOOK_STORAGE_KEY), set: (value) => storage.setItem(LOOK_STORAGE_KEY, value) };
  } catch {
    return null;
  }
}

/**
 * The look for this visit: the one the query asks for, else the one kept earlier in the session, else the default.
 * Read only: the page keeps an asked look for the session (so the owner can walk the hall and open other doors in
 * it) with `rememberLook` once the visit has committed, since a state initializer can run twice or be thrown away.
 * Storage that throws or is missing only loses the memory, never the page.
 */
export function resolveLook(search: string | URLSearchParams, store: LookStore | null = sessionStore()): Look {
  const asked = askedLook(search);
  if (asked !== null) return asked;
  try {
    const kept = store?.get() ?? null;
    return kept !== null && (LOOKS as readonly string[]).includes(kept) ? (kept as Look) : DEFAULT_LOOK;
  } catch {
    return DEFAULT_LOOK;
  }
}

/** Keeps a look for the rest of the browser session (the gallery's links into the hall), when storage allows. */
export function rememberLook(look: Look, store: LookStore | null = sessionStore()): void {
  try {
    store?.set(look);
  } catch {
    // Without storage the look is still in the hotel page's own link.
  }
}