// Pure rules for the token lint: one line in, violations out. No file system.

const SCANNED_EXTENSIONS = /\.(ts|tsx|jsx|css|html)$/;
// Tests and fixtures name the restricted tokens and the UI SDK on purpose, to check for them.
// They are still scanned for raw colours.
const TEST_OR_FIXTURE = /(?:\.test\.[a-z]+$|(?:^|\/)fixtures\/)/;
const RETIRED_EXEMPT = new Set(["src/theme/tokens.css", "src/theme/tokens.ts"]);
const BLOOD_WET_EXEMPT = new Set([
  ...RETIRED_EXEMPT,
  "src/components/raked-text.tsx",
  "src/components/tally.tsx",
  "src/components/raked-text.css",
]);
// UI redesign (amended 2026-11-21): blood drawn as a mark (a running line, a print, a drip) may also use it. The blood
// engine's folder draws marks and nothing else, so it is exempt. The ledger, payment and confirmation features also
// carry money, dates and terms (R07.8.10), so there the token is allowed for decorative marks only: a fill, stroke or
// background-like declaration, or a line that says `nd-blood-mark` in a comment. Text colour (`color:`, `text-blood-wet`),
// a custom property or any other use is reported, so `.price { color: var(--nd-blood-wet) }` fails.
const BLOOD_WET_EXEMPT_DIRS = ["src/components/blood/"];
const BLOOD_WET_MARK_DIRS = ["src/features/ledger/", "src/features/payment/", "src/features/confirmation/"];
const BLOOD_MARK_NOTE = /nd-blood-mark/;
const BLOOD_MARK_PROPERTIES =
  "fill|stroke|stop-color|flood-color|background|background-color|background-image|border|border-color|border-top-color|" +
  "border-right-color|border-bottom-color|border-left-color|outline|outline-color|box-shadow|text-decoration-color";
const BLOOD_MARK_DECLARATION = new RegExp(`(?:^|[\\s;{])(?:${BLOOD_MARK_PROPERTIES})\\s*:\\s*[^;}]*`, "gi");
const BLOOD_MARK_UTILITY = /(?<![\w-])(?:[\w-]+:)*(?:bg|border|fill|stroke|ring|outline|shadow|from|via|to|decoration)-blood-wet(?![\w-])/g;

const NAMED_COLOURS = [
  "aliceblue", "antiquewhite", "aqua", "aquamarine", "azure", "beige", "bisque", "black", "blanchedalmond", "blue",
  "blueviolet", "brown", "burlywood", "cadetblue", "chartreuse", "chocolate", "coral", "cornflowerblue", "cornsilk",
  "crimson", "cyan", "darkblue", "darkcyan", "darkgoldenrod", "darkgray", "darkgreen", "darkgrey", "darkkhaki",
  "darkmagenta", "darkolivegreen", "darkorange", "darkorchid", "darkred", "darksalmon", "darkseagreen", "darkslateblue",
  "darkslategray", "darkslategrey", "darkturquoise", "darkviolet", "deeppink", "deepskyblue", "dimgray", "dimgrey",
  "dodgerblue", "firebrick", "floralwhite", "forestgreen", "fuchsia", "gainsboro", "ghostwhite", "gold", "goldenrod",
  "gray", "green", "greenyellow", "grey", "honeydew", "hotpink", "indianred", "indigo", "ivory", "khaki", "lavender",
  "lavenderblush", "lawngreen", "lemonchiffon", "lightblue", "lightcoral", "lightcyan", "lightgoldenrodyellow",
  "lightgray", "lightgreen", "lightgrey", "lightpink", "lightsalmon", "lightseagreen", "lightskyblue", "lightslategray",
  "lightslategrey", "lightsteelblue", "lightyellow", "lime", "limegreen", "linen", "magenta", "maroon",
  "mediumaquamarine", "mediumblue", "mediumorchid", "mediumpurple", "mediumseagreen", "mediumslateblue",
  "mediumspringgreen", "mediumturquoise", "mediumvioletred", "midnightblue", "mintcream", "mistyrose", "moccasin",
  "navajowhite", "navy", "oldlace", "olive", "olivedrab", "orange", "orangered", "orchid", "palegoldenrod", "palegreen",
  "paleturquoise", "palevioletred", "papayawhip", "peachpuff", "peru", "pink", "plum", "powderblue", "purple",
  "rebeccapurple", "red", "rosybrown", "royalblue", "saddlebrown", "salmon", "sandybrown", "seagreen", "seashell",
  "sienna", "silver", "skyblue", "slateblue", "slategray", "slategrey", "snow", "springgreen", "steelblue", "tan",
  "teal", "thistle", "tomato", "turquoise", "violet", "wheat", "white", "whitesmoke", "yellow", "yellowgreen",
];

const NAMED_COLOUR = new RegExp(`(?<![\\w-])(?:${NAMED_COLOURS.join("|")})(?![\\w-])`, "i");
const COLOUR_FUNCTION = /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i;
const HEX_COLOUR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![\w-])/gi;
const ANCHOR_CONTEXT = /(?:href|to|id|for|src|name|aria-[a-z]+|data-[a-z-]+)\s*=\s*["']?$/i;

const CSS_COLOUR_PROPERTIES =
  "color|background|background-color|border|border-color|border-top|border-right|border-bottom|border-left|" +
  "border-top-color|border-right-color|border-bottom-color|border-left-color|outline|outline-color|fill|stroke|" +
  "box-shadow|text-shadow|caret-color|accent-color|text-decoration-color|stop-color|flood-color";
const CSS_DECLARATION = new RegExp(`(?:^|[\\s;{])(?:${CSS_COLOUR_PROPERTIES})\\s*:\\s*([^;}]*)`, "gi");
const STYLE_OBJECT = new RegExp(
  "(?:^|[\\s,{])(?:color|background|backgroundColor|borderColor|outlineColor|fill|stroke|boxShadow|caretColor|accentColor|textDecorationColor)\\s*:\\s*([\"'`])([^\"'`]*)\\1",
  "g",
);
const SVG_ATTRIBUTE = /(?<![\w-])(?:fill|stroke|color|stop-color|flood-color)\s*=\s*(["'])([^"']*)\1/g;
const TAILWIND_ARBITRARY = /(?<![\w-])(?:bg|text|border|fill|stroke|ring|outline|shadow|from|via|to|decoration|caret|accent|divide|placeholder)-\[([^\]]+)\]/g;

const SDK_IMPORT = /(?:from\s*|import\s*\(?\s*|require\s*\(\s*)["']@ui-sdk\//;
const RETIRED = /--nd-neon(?![\w-])|(?<![\w-])(?:bg|text|border|fill|stroke|ring|outline|shadow|from|via|to|decoration|caret|accent|divide|placeholder)-neon(?![\w-])/;
const BLOOD_WET = /--nd-blood-wet(?![\w-])|(?<![\w-])(?:bg|text|border|fill|stroke|ring|outline|shadow|from|via|to|decoration|caret|accent|divide|placeholder)-blood-wet(?![\w-])/;

export function scopeOf(path) {
  const p = path.replaceAll("\\", "/");
  const inSrc = p.startsWith("src/") && SCANNED_EXTENSIONS.test(p);
  const named = !TEST_OR_FIXTURE.test(p);
  return {
    colours: inSrc && !p.startsWith("src/theme/"),
    sdkImport: inSrc && named && !p.startsWith("src/components/"),
    retired: inSrc && named && !RETIRED_EXEMPT.has(p),
    bloodWet:
      inSrc &&
      named &&
      !BLOOD_WET_EXEMPT.has(p) &&
      !BLOOD_WET_EXEMPT_DIRS.some((dir) => p.startsWith(dir)) &&
      !BLOOD_WET_MARK_DIRS.some((dir) => p.startsWith(dir)),
    bloodWetMarksOnly: inSrc && named && BLOOD_WET_MARK_DIRS.some((dir) => p.startsWith(dir)),
  };
}

function stripReferences(value) {
  return value
    .replace(/var\([^)]*\)/gi, " ")
    .replace(/url\([^)]*\)/gi, " ")
    .replace(/currentcolor|transparent|inherit|initial|unset/gi, " ");
}

function hasNamedColour(value) {
  return NAMED_COLOUR.test(stripReferences(value));
}

function hasLiteralColour(value) {
  const stripped = stripReferences(value);
  return NAMED_COLOUR.test(stripped) || COLOUR_FUNCTION.test(stripped) || /#[0-9a-f]{3,8}(?![\w-])/i.test(stripped);
}

function colourViolations(line) {
  const found = [];
  for (const match of line.matchAll(HEX_COLOUR)) {
    if (ANCHOR_CONTEXT.test(line.slice(0, match.index))) continue;
    if (line[match.index - 1] === "&") continue; // HTML numeric entity such as &#169;
    found.push(`raw colour ${match[0]}`);
  }
  const fn = line.match(COLOUR_FUNCTION);
  if (fn) found.push(`raw colour ${fn[0]}...)`);
  for (const match of line.matchAll(CSS_DECLARATION)) {
    if (hasNamedColour(match[1])) found.push(`named colour in "${match[0].trim()}"`);
  }
  for (const match of line.matchAll(STYLE_OBJECT)) {
    if (hasNamedColour(match[2])) found.push(`named colour in style value "${match[2]}"`);
  }
  for (const match of line.matchAll(SVG_ATTRIBUTE)) {
    if (hasNamedColour(match[2])) found.push(`named colour "${match[2]}"`);
  }
  for (const match of line.matchAll(TAILWIND_ARBITRARY)) {
    if (hasLiteralColour(match[1])) found.push(`raw colour in utility "${match[0]}"`);
  }
  return found.map((what) => `${what}. Use a token: var(--nd-...) or a themed utility.`);
}

// In the marks-only features: what is left of the line once the decorative uses are taken out.
function isBloodWetMarkOnly(line) {
  if (BLOOD_MARK_NOTE.test(line)) return true;
  const rest = line.replace(BLOOD_MARK_DECLARATION, " ").replace(BLOOD_MARK_UTILITY, " ");
  return !BLOOD_WET.test(rest);
}

export function checkLine(line, ctx) {
  const scope = scopeOf(ctx.path);
  const messages = [];
  if (scope.colours) messages.push(...colourViolations(line));
  if (scope.sdkImport && SDK_IMPORT.test(line)) messages.push("UI SDK imports belong in src/components/. Use a themed wrapper.");
  if (scope.retired && RETIRED.test(line)) messages.push("--nd-neon is retired and not defined. Do not use it.");
  if (scope.bloodWet && BLOOD_WET.test(line)) {
    messages.push("--nd-blood-wet is for raked marks and blood marks only (RakedText, Tally, src/components/blood/, the ledger, payment and confirmation features).");
  }
  if (scope.bloodWetMarksOnly && BLOOD_WET.test(line) && !isBloodWetMarkOnly(line)) {
    messages.push(
      "--nd-blood-wet is for decorative marks only here (fill, stroke, background, border, shadow); money, dates, terms and body text stay in ink. Mark a deliberate decorative use with `nd-blood-mark` in a comment on the line.",
    );
  }
  return messages.map((message) => ({ line: ctx.lineNo, message }));
}

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

// Declarations and style values that continue onto a second line are invisible to checkLine.
function multiLineColourViolations(text, path) {
  const found = [];
  if (path.endsWith(".css")) {
    for (const match of text.matchAll(CSS_DECLARATION)) {
      if (!match[0].includes("\n")) continue;
      if (hasNamedColour(match[1])) found.push({ index: match.index, what: `named colour in "${match[0].trim().replace(/\s+/g, " ")}"` });
    }
  }
  for (const match of text.matchAll(STYLE_OBJECT)) {
    if (!match[0].includes("\n")) continue;
    if (hasNamedColour(match[2])) found.push({ index: match.index, what: `named colour in style value "${match[2].trim().replace(/\s+/g, " ")}"` });
  }
  return found;
}

export function checkText(text, path) {
  const scope = scopeOf(path);
  const violations = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const v of checkLine(line, { path, lineNo: i + 1 })) violations.push(v);
  });
  if (scope.colours) {
    for (const { index, what } of multiLineColourViolations(text, path)) {
      violations.push({ line: lineOf(text, index), message: `${what}. Use a token: var(--nd-...) or a themed utility.` });
    }
  }
  return violations.sort((a, b) => a.line - b.line);
}