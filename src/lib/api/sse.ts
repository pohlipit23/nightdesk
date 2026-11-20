// Server-sent events parser for the search stream (R04.6.1, Requirements 6.10 and 6.11). Bytes in, checked
// frames out. One TextDecoder in stream mode, so a multi-byte character split across reads decodes once.
// Lines end at \r\n, \n or \r, including a \r at the end of one read and the \n at the start of the next.
// Comment lines (leading ":") are ignored; `data` lines are joined with "\n", parsed as JSON and checked with
// StreamFrameSchema. A frame that fails is skipped and parsing goes on. An unfinished event at the end of
// the body is dropped, as the SSE standard says.
import { StreamFrameSchema } from "../../../shared/schemas/search";
import type { StreamFrame } from "../../../shared/schemas/search";

export interface SseParser {
  /** Feeds one read of the body; returns the frames it completed, in order. */
  push(chunk: Uint8Array): StreamFrame[];
  /** The body ended; returns any frame completed by the decoder's last characters. */
  end(): StreamFrame[];
}

/**
 * Longest event the parser keeps, in characters (data lines together, or one line). A larger event is
 * dropped as a whole, so a body that never ends a line or an event cannot grow memory without limit.
 */
export const MAX_EVENT_CHARS = 1_048_576;

export function createSseParser(): SseParser {
  const decoder = new TextDecoder("utf-8");
  let line = "";
  let data: string[] = [];
  let size = 0;
  // Set when the current event grew past the limit: its lines are skipped up to the blank line.
  let dropping = false;
  // Set when the current line grew past the limit: the rest of it is skipped up to its line end.
  let skipLine = false;
  // The previous read ended in \r: a \n at the start of the next read belongs to that line end.
  let afterCr = false;

  function drop(): void {
    dropping = true;
    data = [];
    size = 0;
  }

  function append(part: string): void {
    if (skipLine || part === "") return;
    line += part;
    if (line.length > MAX_EVENT_CHARS) {
      // An oversized comment is skipped on its own; an oversized field line drops its event.
      const comment = line.startsWith(":");
      line = "";
      skipLine = true;
      if (!comment) drop();
    }
  }

  function dispatch(out: StreamFrame[]): void {
    if (data.length === 0) return;
    const text = data.join("\n");
    data = [];
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return;
    }
    const frame = StreamFrameSchema.safeParse(json);
    if (frame.success) out.push(frame.data);
  }

  function endLine(out: StreamFrame[]): void {
    const current = line;
    line = "";
    if (skipLine) {
      skipLine = false;
      return;
    }
    if (current === "") {
      if (dropping) {
        dropping = false;
        return;
      }
      dispatch(out);
      size = 0;
      return;
    }
    if (dropping || current.startsWith(":")) return;
    const colon = current.indexOf(":");
    const field = colon === -1 ? current : current.slice(0, colon);
    let value = colon === -1 ? "" : current.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    // `event`, `id` and `retry` carry nothing the client needs: the frame's own `type` names it.
    if (field !== "data") return;
    size += value.length + 1;
    if (size > MAX_EVENT_CHARS) drop();
    else data.push(value);
  }

  function feed(text: string): StreamFrame[] {
    const out: StreamFrame[] = [];
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      if (ch === 10 /* \n */) {
        if (afterCr && i === start && line === "") {
          // The \n of a \r\n split across reads (or right after a \r line end).
          afterCr = false;
          start = i + 1;
          continue;
        }
        append(text.slice(start, i));
        start = i + 1;
        afterCr = false;
        endLine(out);
      } else if (ch === 13 /* \r */) {
        append(text.slice(start, i));
        start = i + 1;
        endLine(out);
        if (text.charCodeAt(i + 1) === 10) {
          i += 1;
          start = i + 1;
          afterCr = false;
        } else {
          afterCr = true;
        }
      } else if (afterCr) {
        afterCr = false;
      }
    }
    append(text.slice(start));
    return out;
  }

  return {
    push(chunk) {
      return feed(decoder.decode(chunk, { stream: true }));
    },
    end() {
      const out = feed(decoder.decode());
      line = "";
      data = [];
      size = 0;
      dropping = false;
      skipLine = false;
      afterCr = false;
      return out;
    },
  };
}
