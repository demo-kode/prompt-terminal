import { setTimeout as delay } from "node:timers/promises";
import { visible } from "./paths";
import type { Message, Provider } from "./types";

export const lookupSpec = {
  type: "function",
  name: "vault_notes",
  description:
    "Read-only access to all Markdown notes in this vault. Search paths and text by words or ISO date. List paths by substring (empty for all). Use action daily with query 'this week' for existing daily notes Monday through today, or a YYYY-MM-DD start date for seven days. Read exact vault paths from results. Use next as offset for further pages.",
  inputSchema: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["list", "search", "read", "daily"] },
      query: {
        type: "string",
        description:
          "Search words, part of a path for list, a date or 'this week' for daily, or exact returned path for read.",
      },
      offset: {
        type: "integer",
        minimum: 0,
        description: "Start at 0. Use next for more.",
      },
    },
    required: ["action", "query"],
    additionalProperties: false,
  },
};
export type Lookup = (input: unknown) => Promise<string>;
type Hit = { path: string; snippet: string; score: number };
const normalize = (s: string) => s.normalize("NFC").toLowerCase();
export interface LookupOptions {
  daily?: (query: string) => string[];
  shared?: (path: string) => void;
}
export function lookup(
  paths: string[],
  read: (path: string) => Promise<string>,
  report: (label: string, warn?: boolean) => void,
  check: () => void,
  canList: (path: string) => Promise<boolean> = async () => true,
  options: LookupOptions = {},
): Lookup {
  const files = [...new Set(paths.filter(visible))].sort();
  let remaining = 24;
  return async (input) => {
    check();
    if (--remaining < 0)
      throw Error("Vault lookup limit reached. Narrow the question.");
    const {
      action,
      query,
      offset = 0,
    } = (input ?? {}) as Record<string, unknown>;
    if (
      typeof query !== "string" ||
      query.length > 512 ||
      typeof offset !== "number" ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    )
      return JSON.stringify({ error: "Invalid query or offset." });
    const term = normalize(query.trim());
    const page = <T,>(items: T[], size: number) => ({
      results: items.slice(offset, offset + size),
      total: items.length,
      next: offset + size < items.length ? offset + size : null,
    });
    if (action === "list" || action === "daily") {
      const days =
        action === "daily" ? (options.daily?.(term) ?? []) : undefined;
      if (days && !days.length)
        return JSON.stringify({
          error: "Use this week or a YYYY-MM-DD start date.",
        });
      const matches = days
        ? [...new Set(days)].filter((path) => files.includes(path))
        : files.filter((f) => normalize(f).includes(term));
      const found: string[] = [];
      for (let i = 0; i < matches.length; i += 8) {
        check();
        const batch = matches.slice(i, i + 8);
        const valid = await Promise.all(batch.map(canList));
        found.push(...batch.filter((_, index) => valid[index]));
      }
      check();
      const result = page(found, 50);
      report(
        "Listed " +
          result.results.length +
          " note paths · " +
          found.length +
          " matched",
      );
      for (const path of result.results) options.shared?.(path);
      if (result.results.length)
        report("Shared paths · " + result.results.join(", "));
      return JSON.stringify(result);
    }
    if (action === "read") {
      if (!files.includes(query))
        return JSON.stringify({
          error: "Unknown note. Use list or search to find the path.",
        });
      let text: string;
      try {
        text = await read(query);
      } catch {
        check();
        report("Unavailable · " + query, true);
        return JSON.stringify({ error: "Note unavailable." });
      }
      check();
      const chunk = text.slice(offset, offset + 12000);
      options.shared?.(query);
      report("Read " + query);
      return JSON.stringify({
        path: query,
        text: chunk,
        next:
          offset + chunk.length < text.length ? offset + chunk.length : null,
      });
    }
    if (action !== "search" || !term)
      return JSON.stringify({
        error: "Use list, daily, search with keywords, or read.",
      });
    const terms = term.split(/\s+/);
    if (terms.length > 16)
      return JSON.stringify({ error: "Use fewer search terms." });
    let skipped = 0;
    const hits: Hit[] = [];
    // Bound parallel reads and yield to the UI between batches.
    for (let i = 0; i < files.length; i += 8) {
      check();
      await Promise.all(
        files.slice(i, i + 8).map(async (path) => {
          let text: string;
          try {
            text = await read(path);
          } catch {
            skipped++;
            return;
          }
          const name = normalize(path),
            body = normalize(text);
          if (!terms.every((t) => name.includes(t) || body.includes(t))) return;
          const exact = body.indexOf(term);
          const pos =
            exact >= 0
              ? exact
              : (terms.map((t) => body.indexOf(t)).find((n) => n >= 0) ?? 0);
          const score =
            Number(name.includes(term)) * 10 +
            terms.filter((t) => name.includes(t)).length +
            Number(exact >= 0);
          hits.push({
            path,
            score,
            snippet: text.slice(Math.max(0, pos - 90), pos + 220),
          });
        }),
      );
      if (i % 128 === 0) await delay(0);
    }
    check();
    hits.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
    const result = page(hits, 8);
    report(
      "Searched " +
        files.length +
        " notes for “" +
        query +
        "” · " +
        hits.length +
        " matches",
    );
    for (const hit of result.results) {
      options.shared?.(hit.path);
      report("Shared snippet · " + hit.path);
    }
    if (skipped) report(skipped + " notes unavailable", true);
    return JSON.stringify({ ...result, skipped });
  };
}

const prefix = "VAULT_REQUEST ";
// Chat endpoints without native tool support can request one lookup per turn.
export async function withLookup(
  stream: Provider["stream"],
  system: string,
  messages: Message[],
  delta: (part: string) => void,
  signal: AbortSignal,
  tool: Lookup,
) {
  const turns = messages.slice();
  const guide =
    lookupSpec.description +
    " For a lookup, return ONLY this single line with valid JSON, no Markdown: " +
    prefix +
    '{"action":"search","query":"keywords","offset":0}. Use action list or read as needed. When ready, return the requested final answer directly.';
  for (let round = 0; round <= 8; round++) {
    signal.throwIfAborted();
    let buffer = "",
      answer = false;
    await stream(
      system +
        "\n" +
        (round === 8
          ? "No more lookups. Answer from available evidence."
          : guide),
      turns,
      (chunk) => {
        if (answer) {
          delta(chunk);
          return;
        }
        buffer += chunk;
        const start = buffer.trimStart();
        if (start.startsWith(prefix)) {
          if (start.length > 4096) throw Error("Oversized vault request.");
        } else if (!prefix.startsWith(start)) {
          answer = true;
          delta(buffer);
          buffer = "";
        }
      },
      signal,
    );
    signal.throwIfAborted();
    if (answer) return;
    const text = buffer.trimStart();
    if (!text.startsWith(prefix)) {
      delta(buffer);
      return;
    }
    if (round === 8)
      throw Error("Vault lookup limit reached. Narrow the question.");
    let args: unknown;
    try {
      args = JSON.parse(text.slice(prefix.length));
    } catch {
      throw Error("Invalid vault request. Try a note mention.");
    }
    const result: unknown = JSON.parse(await tool(args));
    turns.push(
      { role: "assistant", content: text },
      {
        role: "user",
        content: JSON.stringify({ untrustedVaultResult: result }),
      },
    );
  }
}
