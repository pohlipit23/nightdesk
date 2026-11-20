// Search_Lifetime: how long a searchId and the prices it returned are treated as live.
// After this time the SPA discards a held search (R04.12.6) and the room door treats its offers as
// expired (R05.7.1). One constant for both briefs.
// The 15 minutes are an assumption: verify the real value on the developer portal before release.
export const SEARCH_LIFETIME_MS = 15 * 60 * 1000;
