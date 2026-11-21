// Words the shell itself shows: the route loading notice, the 404 page and the error page. Each costume line
// keeps its plain meaning beside it (copy-voice.md, rule 1); the way out has the same wording as the stay
// pages' notices ("Back to the front desk").

const LOADING_BY_ROUTE: readonly (readonly [RegExp, string])[] = [
  [/^\/?$/, "Loading the search"],
  [/^\/results\/?$/i, "Loading the results"],
  [/^\/hotel\/[^/]+\/?$/i, "Loading the hotel"],
  [/^\/ledger\/[^/]+\/?$/i, "Loading the guest details"],
  [/^\/payment\/[^/]+\/?$/i, "Loading the payment page"],
  [/^\/gallery\/?$/i, "Loading the gallery"],
];

export const shellCopy = {
  home: "Back to the front desk",
  loading: {
    costume: "One moment.",
    /**
     * What is loading, by route (copy-voice.md, rule 3: loading text states what is loading). The patterns are
     * routes.tsx's paths, matched as the router matches them: case-insensitive, an optional trailing slash.
     */
    plain: (pathname: string): string => {
      for (const [pattern, text] of LOADING_BY_ROUTE) if (pattern.test(pathname)) return text;
      return "Loading the page";
    },
  },
  notFound: {
    costume: "This corridor leads nowhere",
    plain: "Page not found",
    note: "No page has this address. Start again from the front desk.",
  },
  error: {
    costume: "Something stirred behind the desk",
    plain: "Page error",
    note: "This page could not be shown.",
    next: "Reload the page, or start again from the front desk.",
  },
} as const;
