// Pure rules for the token lint: one line in, violations out. No file system.

const SCANNED_EXTENSIONS = /\.(ts|tsx|css|html)$/;
const RETIRED_EXEMPT = new Set(["src/theme/tokens.css", "src/theme/tokens.ts"]);
const BLOOD_WET_EXEMPT = new Set([
  ...RETIRED_EXEMPT,
  "src/components/raked-text.tsx",
  "src/components/tally.tsx",
  "src/components/raked-text.css",
]);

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
  return {
    colours: inSrc && !p.startsWith("src/theme/"),
    sdkImport: inSrc && !p.startsWith("src/components/"),
    retired: inSrc && !RETIRED_EXEMPT.has(p),
    bloodWet: inSrc && !BLOOD_WET_EXEMPT.has(p),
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

export function checkLine(line, ctx) {
  const scope = scopeOf(ctx.path);
  const messages = [];
  if (scope.colours) messages.push(...colourViolations(line));
  if (scope.sdkImport && SDK_IMPORT.test(line)) messages.push("UI SDK imports belong in src/components/. Use a themed wrapper.");
  if (scope.retired && RETIRED.test(line)) messages.push("--nd-neon is retired and not defined. Do not use it.");
  if (scope.bloodWet && BLOOD_WET.test(line)) {
    messages.push("--nd-blood-wet is for raked marks only. Use RakedText or Tally.");
  }
  return messages.map((message) => ({ line: ctx.lineNo, message }));
}
