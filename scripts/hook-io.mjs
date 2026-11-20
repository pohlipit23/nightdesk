// Shared helpers for the Kiro hook scripts. Node only, so they run on Windows and in CI.
import { readFileSync } from "node:fs";

export function readStdin() {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

export function parseInput(raw) {
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

/** The tool arguments of a hook event, whichever key the host uses for them. */
export function toolInputOf(event) {
  return event.tool_input ?? event.toolInput ?? event.arguments ?? event.input ?? {};
}

export function toolNameOf(event) {
  return String(event.tool_name ?? event.toolName ?? event.tool ?? "");
}
