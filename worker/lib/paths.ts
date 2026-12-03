export function isApiPath(pathname: string): boolean {
  return pathname.startsWith("/api/");
}

export function isSearchPath(pathname: string): boolean {
  return /^\/api\/(places|search)(\/|$)/.test(pathname);
}

// Autocomplete fires while the guest types, so it has its own bucket and cannot starve a search.
export function isPlacesPath(pathname: string): boolean {
  return /^\/api\/places(\/|$)/.test(pathname);
}
export const SESSION_EXEMPT: readonly string[] = ["/api/session", "/api/health", "/api/openapi.json"];

// The agent search needs no session (amended 2026-12-02, destination-pages-seo). It sits outside /api/*, where the
// session guard and the session rate limit are mounted, so it needs no entry in SESSION_EXEMPT.
export const AGENT_SEARCH_PATH = "/.well-known/search";

/** Paths the Worker answers itself; everything else goes to Static Assets (`run_worker_first` in wrangler.jsonc). */
export function isWorkerPath(pathname: string): boolean {
  return isApiPath(pathname) || pathname === AGENT_SEARCH_PATH;
}
