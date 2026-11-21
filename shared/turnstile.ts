export const SESSION_ACTION = "session";
/**
 * A readable companion to the HttpOnly session cookie, set and expired with it. It carries no id, only
 * "1", so the SPA can tell a cold browser from a warm one and make the session before its first request
 * instead of taking a 401 (which the browser logs as a console error). Any tab sees it.
 */
export const SESSION_HINT_COOKIE = "nd_session_hint";
