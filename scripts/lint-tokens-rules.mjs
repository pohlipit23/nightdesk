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
// background-like declaration (judged per declaration, a `background` that paints text does not count), or a use whose
// declaration carries `nd-blood-mark` in a comment. Text colour (`color:`, `text-blood-wet`),
// a custom property or any other use is reported, so `.price { color: var(--nd-blood-wet) }` fails.
const BLOOD_WET_EXEMPT_DIRS = ["src/components/blood/"];
const BLOOD_WET_MARK_DIRS = ["src/features/ledger/", "src/features/payment/", "src/features/confirmation/"];
// The opt-out note is recognised only inside a real comment (a selector, class name or string that says it is not one).
// It covers the declaration or style entry it sits on, on any of that declaration's lines.
const BLOOD_MARK_NOTE = /(?<![\w-])nd-blood-mark(?![\w-])/;
// Properties a mark may be drawn with, in CSS spelling. A style-object key or an SVG attribute is read the same way
// once camelCase is turned into kebab-case, so `stopColor` and `stop-color` are one entry.
const BLOOD_MARK_PROPERTIES = new Set([
  "fill", "stroke", "stop-color", "flood-color", "background", "background-color", "background-image", "border",
  "border-color", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "outline",
  "outline-color", "box-shadow", "text-decoration-color",
]);
const BACKGROUND_PROPERTIES = new Set(["background", "background-color", "background-image"]);
const BACKGROUND_CLIP_PROPERTIES = new Set(["background-clip", "-webkit-background-clip"]);
// Decorative SVG shapes may carry the token as a presentation attribute. SVG text and tspan paint glyphs, so they are not here.
const SVG_MARK_ATTRIBUTES = new Set(["fill", "stroke", "stop-color", "flood-color"]);
const SVG_MARK_SHAPES = new Set(["path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "g", "stop", "use", "feFlood", "feDropShadow"]);
const TEXT_WORD = /(?<![\w-])text(?![\w-])/i;
const CLIP_TEXT_UTILITY = /(?<![\w-])(?:[\w-]+:)*bg-clip-text(?![\w-])|\[(?:-webkit-)?background-clip:text\]/;
const BLOOD_MARK_UTILITY = /(?<![\w-])(?:[\w-]+:)*(?:bg|border|fill|stroke|ring|outline|shadow|from|via|to|decoration)-blood-wet(?![\w-])/g;
const BACKGROUND_UTILITY = /^(?:[\w-]+:)*(?:bg|from|via|to)-/;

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

// ---- The marks-only check (ledger, payment, confirmation) --------------------------------------------------------------
// Each occurrence of the token is classified by what it paints, not by what else is on its line:
//  - CSS (and html): the declaration that holds it, found by a small block scanner, so a declaration may span lines and
//    `background-clip: text` anywhere in the same rule turns a background into text paint.
//  - TS/TSX/JSX: a keyed style-object value (judged on its own key, never on its neighbours), an SVG presentation
//    attribute on a decorative shape, a class utility, or CSS text inside a string.
// The opt-out note counts only inside a real comment.

const BLOOD_WET_ALL = new RegExp(BLOOD_WET.source, "g");
const MARKS_ONLY_MESSAGE =
  "--nd-blood-wet is for decorative marks only here (fill, stroke, background, border, shadow); money, dates, terms and body text stay in ink. Mark a deliberate decorative use with `nd-blood-mark` in a comment on the declaration.";

const kebab = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`).toLowerCase();
const blankOut = (text) => text.replace(/[^\r\n]/g, " ");

function paintsText(value) {
  return TEXT_WORD.test(value.replace(/var\([^)]*\)|url\([^)]*\)|"[^"]*"|'[^']*'/gi, " "));
}

function skipQuoted(text, from) {
  const quote = text[from];
  let at = from + 1;
  while (at < text.length && text[at] !== quote && text[at] !== "\n") at += text[at] === "\\" ? 2 : 1;
  return at;
}

function stripComments(text, comments) {
  let out = "";
  let at = 0;
  for (const { start, end } of comments) {
    out += text.slice(at, start) + blankOut(text.slice(start, end));
    at = end;
  }
  return out + text.slice(at);
}

// Comments of a stylesheet (or html): strings are skipped, so a quoted "/*" does not open one.
function styleComments(text) {
  const comments = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"' || c === "'") {
      i = skipQuoted(text, i) + 1;
    } else if (text.startsWith("/*", i) || text.startsWith("<!--", i)) {
      const close = text.startsWith("/*", i) ? "*/" : "-->";
      const found = text.indexOf(close, i + 2);
      const end = found < 0 ? text.length : found + close.length;
      comments.push({ start: i, end });
      i = end;
    } else {
      i++;
    }
  }
  return comments;
}

// Comments, strings and bracket frames of a script. A string that holds the token keeps a snapshot of the frames around
// it (with each frame's current entry start), so its style-object key or JSX attribute can be read afterwards.
function scanScript(text) {
  const comments = [];
  const strings = [];
  const stack = [{ ch: "", open: -1, close: text.length, entry: 0 }];
  const addString = (start, end) => {
    const holds = BLOOD_WET.test(text.slice(start, end));
    strings.push({ start, end, chain: holds ? stack.map((frame) => ({ frame, entry: frame.entry })) : null });
  };
  const template = (from) => {
    let at = from;
    while (at < text.length) {
      if (text[at] === "\\") {
        at += 2;
      } else if (text[at] === "`") {
        addString(from, at);
        return at + 1;
      } else if (text[at] === "$" && text[at + 1] === "{") {
        addString(from, at);
        stack.push({ ch: "${", open: at + 1, close: text.length, entry: at + 2 });
        return at + 2;
      } else {
        at++;
      }
    }
    addString(from, text.length);
    return text.length;
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === "/" && next === "/") {
      const found = text.indexOf("\n", i);
      const end = found < 0 ? text.length : found;
      comments.push({ start: i, end });
      i = end;
    } else if (c === "/" && next === "*") {
      const found = text.indexOf("*/", i + 2);
      const end = found < 0 ? text.length : found + 2;
      comments.push({ start: i, end });
      i = end;
    } else if (c === '"' || c === "'") {
      const end = skipQuoted(text, i);
      addString(i + 1, Math.min(end, text.length));
      i = end + 1;
    } else if (c === "`") {
      i = template(i + 1);
    } else if (c === "{" || c === "(" || c === "[") {
      stack.push({ ch: c, open: i, close: text.length, entry: i + 1 });
      i++;
    } else if (c === "}" || c === ")" || c === "]") {
      const frame = stack.length > 1 ? stack.pop() : null;
      if (frame) frame.close = i;
      i = frame?.ch === "${" && c === "}" ? template(i + 1) : i + 1;
    } else {
      if (c === ",") stack[stack.length - 1].entry = i + 1;
      i++;
    }
  }
  return { comments, strings };
}

// Declarations of a CSS text (a stylesheet, one line, or the inside of a string). Braces and semicolons inside
// parentheses or quotes do not split; a declaration runs to its `;` or to the closing brace, however many lines it takes.
function cssDeclarations(src) {
  const decls = [];
  const blocks = [{ decls: [], clip: undefined }];
  let start = 0;
  let depth = 0;
  const flush = (end) => {
    const head = /^(\s*)([\w-]+)\s*:/.exec(src.slice(start, end));
    if (!head) return;
    const decl = { prop: head[2].toLowerCase(), start: start + head[1].length, end, value: src.slice(start + head[0].length, end) };
    decls.push(decl);
    blocks[blocks.length - 1].decls.push(decl);
    decl.block = blocks[blocks.length - 1];
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"' || c === "'") {
      i = skipQuoted(src, i);
    } else if (c === "(") {
      depth++;
    } else if (c === ")") {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0 && c === ";") {
      flush(i);
      start = i + 1;
    } else if (depth === 0 && c === "{") {
      blocks.push({ decls: [], clip: undefined });
      start = i + 1;
    } else if (depth === 0 && c === "}") {
      flush(i);
      if (blocks.length > 1) blocks.pop();
      start = i + 1;
    }
  }
  flush(src.length);
  return decls;
}

// True when the rule of this declaration paints its background through the glyphs.
function clipsToText(block) {
  block.clip ??= block.decls.some(
    (d) => (BACKGROUND_CLIP_PROPERTIES.has(d.prop) || BACKGROUND_PROPERTIES.has(d.prop)) && paintsText(d.value),
  );
  return block.clip;
}

function cssVerdict(decls, index, shift = 0) {
  const decl = decls.find((d) => d.start <= index && index < d.end);
  if (!decl) return { ok: false };
  const ok = BLOOD_MARK_PROPERTIES.has(decl.prop) && !(BACKGROUND_PROPERTIES.has(decl.prop) && clipsToText(decl.block));
  return { ok, from: decl.start + shift, to: decl.end + shift };
}

function lineBounds(text, index) {
  const from = text.lastIndexOf("\n", index - 1) + 1;
  const found = text.indexOf("\n", index);
  return { from, to: found < 0 ? text.length : found };
}

// The nearest opening tag before `at`, unless a `>` (other than an arrow) has closed it.
function enclosingTag(masked, at) {
  for (let p = masked.lastIndexOf("<", at); p >= 0; p = p === 0 ? -1 : masked.lastIndexOf("<", p - 1)) {
    const tag = /^<([A-Za-z][\w.:-]*)(?=[\s/>])/.exec(masked.slice(p, p + 64));
    if (tag) return /(?<!=)>/.test(masked.slice(p, at)) ? null : tag[1];
  }
  return null;
}

function attributeVerdict(ctx, name, nameIndex, to) {
  const tag = enclosingTag(ctx.masked, nameIndex);
  const ok = tag !== null && SVG_MARK_SHAPES.has(tag) && SVG_MARK_ATTRIBUTES.has(kebab(name));
  return { ok, from: nameIndex, to };
}

const ATTRIBUTE_BEFORE = /([A-Za-z_:][\w:.-]*)\s*=\s*$/;
const ENTRY_KEY = /^\s*(?:([A-Za-z_$][\w$]*)|"([^"]*)"|'([^']*)')\s*:/;
const CLIP_ENTRY = /background-?clip["']?\s*:\s*["'`]\s*text\b/i;

// A string that holds the token: an attribute value, a keyed value of a style object, or CSS text.
function stringVerdict(ctx, string, index) {
  const open = string.start - 1;
  const lead = Math.max(0, open - 160);
  const attribute = ATTRIBUTE_BEFORE.exec(ctx.code.slice(lead, open));
  if (attribute) return attributeVerdict(ctx, attribute[1], lead + attribute.index, string.end);
  for (let k = string.chain.length - 1; k >= 0; k--) {
    const { frame, entry } = string.chain[k];
    if (frame.ch === "${") break;
    if (frame.ch !== "{") continue;
    // `fill={...}` (the brace right after the equals sign) is a JSX attribute; `const a = {...}` is an object.
    if (ctx.code[frame.open - 1] === "=") {
      const pre = ctx.code.slice(Math.max(0, frame.open - 160), frame.open);
      const container = ATTRIBUTE_BEFORE.exec(pre);
      return container
        ? attributeVerdict(ctx, container[1], Math.max(0, frame.open - 160) + container.index, string.end)
        : { ok: false };
    }
    const key = ENTRY_KEY.exec(ctx.code.slice(entry, open));
    if (!key) break;
    const prop = kebab(key[1] ?? key[2] ?? key[3]);
    const value = ctx.code.slice(string.start, string.end);
    const clipped = CLIP_ENTRY.test(ctx.code.slice(frame.open, frame.close)) || paintsText(value);
    const ok = BLOOD_MARK_PROPERTIES.has(prop) && !(BACKGROUND_PROPERTIES.has(prop) && clipped);
    return { ok, from: entry + key[0].length - key[0].trimStart().length, to: string.end };
  }
  const inner = ctx.code.slice(string.start, string.end);
  return cssVerdict(cssDeclarations(inner), index - string.start, string.start);
}

function scriptVerdict(ctx, index) {
  const string = ctx.strings.find((s) => s.start <= index && index < s.end);
  if (string?.chain) return stringVerdict(ctx, string, index);
  // Outside any string (a line pasted from a stylesheet, say): read the line as CSS.
  const { from, to } = lineBounds(ctx.code, index);
  return cssVerdict(cssDeclarations(ctx.code.slice(from, to)), index - from, from);
}

function bloodWetMarkViolations(text, path) {
  const script = /\.(?:ts|tsx|jsx)$/.test(path);
  const scan = script ? scanScript(text) : { comments: styleComments(text), strings: [] };
  const code = stripComments(text, scan.comments);
  let masked = code;
  if (script) {
    masked = "";
    let at = 0;
    for (const { start, end } of scan.strings) {
      masked += code.slice(at, start) + blankOut(code.slice(start, end));
      at = end;
    }
    masked += code.slice(at);
  }
  const ctx = { code, masked, strings: scan.strings };
  const decls = script ? null : cssDeclarations(code);
  const utilities = [...code.matchAll(BLOOD_MARK_UTILITY)];
  const noted = new Set();
  for (const comment of scan.comments) {
    if (!BLOOD_MARK_NOTE.test(text.slice(comment.start, comment.end))) continue;
    for (let line = lineOf(text, comment.start); line <= lineOf(text, comment.end); line++) noted.add(line);
  }
  const hasNote = (from, to) => {
    for (let line = lineOf(text, from); line <= lineOf(text, to); line++) if (noted.has(line)) return true;
    return false;
  };
  const found = [];
  for (const match of code.matchAll(BLOOD_WET_ALL)) {
    const index = match.index;
    const utility = utilities.find((u) => u.index <= index && index < u.index + u[0].length);
    let verdict;
    if (utility) {
      const { from, to } = lineBounds(code, index);
      const string = script ? scan.strings.find((s) => s.start <= index && index < s.end) : null;
      const unit = string ? code.slice(string.start, string.end) : code.slice(from, to);
      verdict = { ok: !(BACKGROUND_UTILITY.test(utility[0]) && CLIP_TEXT_UTILITY.test(unit)), from, to };
    } else {
      verdict = script ? scriptVerdict(ctx, index) : cssVerdict(decls, index);
    }
    if (verdict.ok || hasNote(verdict.from ?? index, verdict.to ?? index)) continue;
    found.push(index);
  }
  return found;
}

function lineViolations(line, ctx, marksOnly) {
  const scope = scopeOf(ctx.path);
  const messages = [];
  if (scope.colours) messages.push(...colourViolations(line));
  if (scope.sdkImport && SDK_IMPORT.test(line)) messages.push("UI SDK imports belong in src/components/. Use a themed wrapper.");
  if (scope.retired && RETIRED.test(line)) messages.push("--nd-neon is retired and not defined. Do not use it.");
  if (scope.bloodWet && BLOOD_WET.test(line)) {
    messages.push("--nd-blood-wet is for raked marks and blood marks only (RakedText, Tally, src/components/blood/, the ledger, payment and confirmation features).");
  }
  if (marksOnly && scope.bloodWetMarksOnly && BLOOD_WET.test(line) && bloodWetMarkViolations(line, ctx.path).length > 0) {
    messages.push(MARKS_ONLY_MESSAGE);
  }
  return messages.map((message) => ({ line: ctx.lineNo, message }));
}

// One line in, violations out. checkText is the whole-file form: it also sees a declaration that spans lines.
export function checkLine(line, ctx) {
  return lineViolations(line, ctx, true);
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
    for (const v of lineViolations(line, { path, lineNo: i + 1 }, false)) violations.push(v);
  });
  if (scope.colours) {
    for (const { index, what } of multiLineColourViolations(text, path)) {
      violations.push({ line: lineOf(text, index), message: `${what}. Use a token: var(--nd-...) or a themed utility.` });
    }
  }
  if (scope.bloodWetMarksOnly) {
    const lines = new Set();
    for (const index of bloodWetMarkViolations(text, path)) lines.add(lineOf(text, index));
    for (const line of lines) violations.push({ line, message: MARKS_ONLY_MESSAGE });
  }
  return violations.sort((a, b) => a.line - b.line);
}
