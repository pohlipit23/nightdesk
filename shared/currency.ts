export const DEFAULT_CURRENCY = "USD";

// Not yet confirmed on https://developers.altovo.io; verify before release.
export const SUPPORTED_CURRENCIES = ["USD", "EUR", "GBP", "CAD", "AUD", "SGD"] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

const ZERO_EXPONENT = new Set(["BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "UYI", "VND", "VUV", "XAF", "XOF", "XPF"]);
const THREE_EXPONENT = new Set(["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"]);

// Digits after the decimal point of a currency's minor unit. The Worker converts partner amounts to minor
// units with it and the SPA converts them back for display with it, so both always agree.
export function currencyExponent(currency: string): number {
  const c = currency.toUpperCase();
  if (ZERO_EXPONENT.has(c)) return 0;
  if (THREE_EXPONENT.has(c)) return 3;
  return 2;
}

export function resolveCurrency(input: unknown): string {
  if (typeof input !== "string") return DEFAULT_CURRENCY;
  const found = SUPPORTED_CURRENCIES.find((c) => c === input);
  return found ?? DEFAULT_CURRENCY;
}
