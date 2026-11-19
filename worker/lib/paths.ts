export function isApiPath(pathname: string): boolean {
  return pathname.startsWith("/api/");
}

export function isSearchPath(pathname: string): boolean {
  return /^\/api\/(places|search)(\/|$)/.test(pathname);
}

export const SESSION_EXEMPT: readonly string[] = ["/api/session", "/api/health"];
