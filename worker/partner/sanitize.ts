export const TEXT_CAP = 4000;
export const CAPTION_CAP = 200;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function removeTags(s: string): string {
  return s
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(script|style)\b[\s\S]*$/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/?[A-Za-z!][^>]*>/g, " ");
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return " ";
      return String.fromCodePoint(code);
    }
    return ENTITIES[body.toLowerCase()] ?? m;
  });
}

function tidy(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

// Plain text out: markup removed, entities decoded, then markup removed again so encoded tags cannot survive.
export function toPlainText(input: string, cap: number): string {
  // Repeat until stable so "&amp;lt;b&amp;gt;" cannot decode into a tag on a later pass. Each pass that
  // changes the text shortens it or removes a character, so the loop ends.
  let s = input;
  let stable = false;
  for (let i = 0; i < 64 && !stable; i += 1) {
    const next = tidy(removeTags(decodeEntities(removeTags(s))).replace(/</g, ""));
    stable = next === s;
    s = next;
  }
  if (!stable) s = tidy(s.replace(/[&<]/g, ""));
  const chars = Array.from(s);
  if (chars.length <= cap) return s;
  return tidy(chars.slice(0, cap).join(""));
}

// Splits on list items, paragraphs and line breaks first, then sanitizes each part on its own.
export function toPlainTextItems(input: string, cap: number): string[] {
  return input
    .split(/<\s*\/?\s*(?:li|p|br|ul|ol)\b[^>]*>|\r?\n/i)
    .map((part) => toPlainText(part, cap))
    .filter((part) => part.length > 0);
}