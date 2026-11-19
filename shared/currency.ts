export const DEFAULT_CURRENCY = "USD";

// Not yet confirmed on https://developers.altovo.io; verify before release.
export const SUPPORTED_CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "SGD"] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export function resolveCurrency(input: unknown): string {
  if (typeof input !== "string") return DEFAULT_CURRENCY;
  const found = SUPPORTED_CURRENCIES.find((c) => c === input);
  return found ?? DEFAULT_CURRENCY;
}
