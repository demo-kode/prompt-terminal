import { Buffer } from "node:buffer";
import { setTimeout, clearTimeout } from "node:timers";
import type { Readable } from "node:stream";

export const idleMs = 45_000;

// Count bytes before buffering a line, including headers, comments and metadata.
export async function* boundedLines(
  source: Readable,
  { lineBytes = 1_048_576, totalBytes = 16_777_216, timeout = idleMs } = {},
) {
  let total = 0,
    used = 0;
  const line = Buffer.allocUnsafe(lineBytes);
  const timer = setTimeout(
    () => source.destroy(Error("Provider response stalled.")),
    timeout,
  );
  try {
    for await (const chunk of source) {
      timer.refresh();
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > totalBytes) throw Error("Provider response too large.");
      let start = 0;
      while (start < buf.length) {
        const lf = buf.indexOf(10, start);
        const end = lf === -1 ? buf.length : lf;
        if (used + end - start > lineBytes)
          throw Error("Provider event too large.");
        used += buf.copy(line, used, start, end);
        if (lf !== -1) {
          yield line.toString("utf8", 0, used).replace(/\r$/, "");
          used = 0;
        }
        start = end + 1;
      }
    }
    if (used) yield line.toString("utf8", 0, used);
  } finally {
    clearTimeout(timer);
    source.destroy();
  }
}
