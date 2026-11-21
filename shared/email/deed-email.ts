// The confirmation email for a Deed of stay (R07.10.5, R07.10.6): `deedEmail(props)` returns `{ subject, html, text }`.
// Pure. A 600 px table layout with inline styles only, no script, no web font, no remote image, and every colour a
// literal (email clients take no CSS variables). It lives outside src/ so lint:tokens does not scan it; the literals
// below are the --nd-* values from the steering tables. Every value from the props is escaped by `esc()`, and the plain
// text part repeats every figure. Sending the email is phase 2; this signature is the contract it connects to.
import { deedDates, deedParty, deedTotal, deedWords } from "../deed";
import type { DeedProps } from "../deed";

export type DeedEmailProps = DeedProps & {
  /** Where "Open your booking" goes. Only an https address is linked; anything else is left out. */
  bookingUrl: string;
};

export interface DeedEmail {
  subject: string;
  html: string;
  text: string;
}

// The house colours, as the steering's colour table gives them (night-desk-design.md).
const GROUND = "#050303";
const PARCHMENT = "#e6d9bc";
const INK = "#1d130b";
const BLOOD = "#7d0b10";
const BRASS_DIM = "#6a5020";

// No web fonts: the serif and mono system stacks the clients already have.
const SERIF = "Georgia, 'Times New Roman', Times, serif";
const MONO = "'Courier New', Courier, monospace";

const ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Escapes a value for HTML text and for a double- or single-quoted attribute. */
export function esc(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);
}

/** One line: a value that came with line breaks (a hostile name, a long hotel) never breaks a header or a row. */
function oneLine(value: string): string {
  return value.replace(/[\r\n\t\p{Zl}\p{Zp}]+/gu, " ").replace(/ {2,}/g, " ").trim();
}

/** The lines of a value that may keep its breaks (the cancellation terms): each line one line, empty lines left out, joined by "\n". */
function keepLines(value: string): string {
  return value.split(/\r\n|[\r\n\p{Zl}\p{Zp}]/u).map(oneLine).filter((line) => line !== "").join("\n");
}

const SUBJECT_MAX = 120;

/** The first `max` UTF-16 units, without a character cut in two: a lone high surrogate at the cut is dropped. */
function clip(value: string, max: number): string {
  const head = value.slice(0, max);
  const last = head.charCodeAt(head.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? head.slice(0, -1) : head;
}

// A long unbroken value (a name, a code) wraps inside its cell instead of widening the table past the screen.
const WRAP = "word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word;";

/** The booking link when it is an https address, else null. */
function linkOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

interface Row {
  label: string;
  value: string;
  mono?: boolean;
}

function rowHtml({ label, value, mono = false }: Row): string {
  const valueStyle = `font-family:${mono ? MONO : SERIF};font-size:${mono ? 17 : 16}px;line-height:1.4;color:${INK};text-align:right;${WRAP}${mono ? "letter-spacing:2px;" : ""}`;
  return (
    `<tr><td style="padding:8px 0;border-bottom:1px dotted ${BRASS_DIM};font-family:${SERIF};font-size:13px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${INK};vertical-align:top;" valign="top">${esc(label)}</td>` +
    // A value with lines (the terms) keeps them: each line is escaped on its own and the breaks are the builder's own.
    `<td align="right" style="padding:8px 0 8px 16px;border-bottom:1px dotted ${BRASS_DIM};${valueStyle}" valign="top">${value.split("\n").map(esc).join("<br>")}</td></tr>`
  );
}

export function deedEmail(props: DeedEmailProps): DeedEmail {
  const hotel = oneLine(props.hotelName);
  const guest = oneLine(props.leadGuest);
  const code = oneLine(props.bookingCode);
  const terms = keepLines(props.cancellation);
  const dates = deedDates(props);
  const party = deedParty(props.party);
  const total = deedTotal(props.total);
  const link = linkOf(props.bookingUrl);
  const subject = clip(oneLine(`${deedWords.heading.costume} - ${hotel}`), SUBJECT_MAX);

  const rows: Row[] = [
    { label: deedWords.hotel, value: hotel },
    { label: deedWords.guest, value: guest },
    { label: deedWords.dates, value: dates },
    ...(party !== "" ? [{ label: deedWords.party, value: party }] : []),
    { label: deedWords.total, value: total },
    { label: deedWords.code, value: code, mono: true },
    { label: deedWords.terms, value: terms },
  ];

  const html =
    `<!doctype html>` +
    `<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>` +
    `<body style="margin:0;padding:0;background-color:${GROUND};" bgcolor="${GROUND}">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${GROUND};" bgcolor="${GROUND}"><tr><td align="center" style="padding:24px 12px;">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:${PARCHMENT};color:${INK};font-family:${SERIF};" bgcolor="${PARCHMENT}">` +
    `<tr><td style="padding:28px 32px 12px;border-bottom:1px solid ${BRASS_DIM};">` +
    `<div style="font-family:${SERIF};font-size:28px;font-weight:bold;line-height:1.2;color:${INK};">${esc(deedWords.heading.costume)}</div>` +
    `<div style="font-family:${SERIF};font-size:15px;line-height:1.4;color:${INK};">${esc(deedWords.heading.plain)}</div>` +
    `</td></tr>` +
    `<tr><td style="padding:16px 32px 4px;font-family:${SERIF};font-size:16px;line-height:1.5;color:${INK};">${esc(deedWords.intro)}</td></tr>` +
    `<tr><td style="padding:8px 32px 8px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows.map(rowHtml).join("")}</table></td></tr>` +
    `<tr><td style="padding:16px 32px 8px;border-top:4px double ${BRASS_DIM};">` +
    `<div style="font-family:${SERIF};font-size:15px;font-style:italic;line-height:1.4;color:${INK};">${esc(deedWords.signedBy)}</div>` +
    // The one place blood appears: the lead guest's name, a colour on a span. No image.
    `<div style="padding:6px 0 4px;font-family:${SERIF};font-size:30px;font-style:italic;line-height:1.3;color:${BLOOD};border-bottom:1px solid ${INK};${WRAP}">${esc(guest)}</div>` +
    (props.countersigned
      ? `<div style="padding:12px 0 0;font-family:${SERIF};font-size:15px;font-style:italic;line-height:1.4;color:${INK};">${esc(deedWords.countersign)}</div>`
      : "") +
    `</td></tr>` +
    (link === null
      ? ""
      : `<tr><td style="padding:12px 32px 4px;font-family:${SERIF};font-size:16px;line-height:1.5;"><a href="${esc(link)}" style="color:${BLOOD};font-weight:bold;text-decoration:underline;">${esc(deedWords.openBooking)}</a></td></tr>`) +
    `<tr><td style="padding:0 32px 28px;font-size:1px;line-height:1px;">&nbsp;</td></tr>` +
    `</table></td></tr></table></body></html>`;

  const text = [
    `${deedWords.heading.costume} - ${deedWords.heading.plain}`,
    "",
    deedWords.intro,
    "",
    // A value with lines keeps them in the text, the later lines set in under the first.
    ...rows.map((row) => `${row.label}: ${row.value.split("\n").join("\n  ")}`),
    "",
    `${deedWords.signedBy}: ${guest}`,
    ...(props.countersigned ? [deedWords.countersign] : []),
    ...(link === null ? [] : ["", `${deedWords.openBooking}: ${link}`]),
    "",
  ].join("\n");

  return { subject, html, text };
}
