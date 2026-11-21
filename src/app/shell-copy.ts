// Words the shell itself shows: the route loading notice, the 404 page and the error page. Each costume line
// keeps its plain meaning beside it (copy-voice.md, rule 1); the way out has the same wording as the stay
// pages' notices ("Back to the front desk").

export const shellCopy = {
  home: "Back to the front desk",
  loading: {
    costume: "One moment.",
    /** What is loading, by route (copy-voice.md, rule 3: loading text states what is loading). */
    plain: (pathname: string): string => {
      if (pathname === "/") return "Loading the search";
      if (pathname.startsWith("/results")) return "Loading the results";
      if (pathname.startsWith("/hotel/")) return "Loading the hotel";
      if (pathname.startsWith("/ledger/")) return "Loading the guest details";
      if (pathname.startsWith("/payment/")) return "Loading the payment page";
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
