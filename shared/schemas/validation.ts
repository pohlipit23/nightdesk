import type { ZodError } from "zod";

// Names fields only. Rejected values never enter the message.
export function formatFirstIssue(error: ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "The request is not valid.";
  const path = issue.path.map((p) => String(p));
  if (issue.code === "unrecognized_keys") {
    const key = issue.keys[0];
    const full = key === undefined ? path : [...path, key];
    return `Unknown field: ${full.join(".")}`;
  }
  if (path.length === 0) return "The request is not valid.";
  return `Invalid field: ${path.join(".")}`;
}
