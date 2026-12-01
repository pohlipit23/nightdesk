export class HeadersParseError extends Error {
  /** @param {string} message @param {number} line 1-indexed */
  constructor(message, line) {
    super(`line ${line}: ${message}`);
    this.name = "HeadersParseError";
    this.line = line;
  }
}

const HEADER = /^[ \t]+([A-Za-z][A-Za-z0-9-]*):[ \t]*(\S.*?)[ \t]*$/;
const PATH = /^(\/|https:\/\/)\S*$/;

/** Parses the text of a `_headers` file. Comments before a path attach to that path. */
export function parseHeaders(text) {
  const rules = [];
  let comments = [];
  let current = null;
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    if (raw.trim() === "") return;
    if (raw.trim().startsWith("#")) {
      comments.push(raw.trim().slice(1).trimStart());
      return;
    }
    if (/^[ \t]/.test(raw)) {
      if (!current) throw new HeadersParseError("a header line before any path", line);
      const m = HEADER.exec(raw);
      if (!m) throw new HeadersParseError("expected `Name: value`", line);
      current.headers.push({ name: m[1], value: m[2] });
      return;
    }
    const path = raw.trim();
    if (!PATH.test(path)) throw new HeadersParseError("expected a path starting with / or https://", line);
    current = { path, headers: [], comments };
    comments = [];
    rules.push(current);
  });
  return rules;
}

export function printHeaders(rules) {
  const out = [];
  for (const rule of rules) {
    for (const c of rule.comments) out.push(`# ${c}`);
    out.push(rule.path);
    for (const h of rule.headers) out.push(`  ${h.name}: ${h.value}`);
  }
  return out.join("\n") + "\n";
}
