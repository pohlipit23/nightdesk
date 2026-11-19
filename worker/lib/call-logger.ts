// The record type admits only these fields, so bodies, query strings, keys and guest data cannot be logged.
export interface CallRecord {
  route: string;
  status: number;
  durationMs: number;
  correlationId: string;
  slow?: true;
}

export interface CallLogger {
  record(entry: CallRecord): void;
}

export const SLOW_CALL_MS = 5000;

export const consoleCallLogger: CallLogger = {
  record(entry) {
    const { route, status, durationMs, correlationId, slow } = entry;
    console.log(JSON.stringify({ event: "partner_call", route, status, durationMs, correlationId, ...(slow ? { slow } : {}) }));
  },
};
