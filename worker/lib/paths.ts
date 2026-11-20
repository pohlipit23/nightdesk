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
