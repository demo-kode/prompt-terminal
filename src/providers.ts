import { Buffer } from "node:buffer";
import { validBase } from "./endpoints";
import { withLookup } from "./lookup";
import { request as http, type IncomingMessage } from "node:http";
import { request as https } from "node:https";
import { boundedLines, idleMs } from "./stream";
import type { Model, Profile, Provider } from "./types";
import { codex } from "./codex";

export function endpoint(p: Profile) {
  const base =
    p.service === "OpenAI"
      ? "https://api.openai.com/v1"
      : p.service === "Anthropic"
        ? "https://api.anthropic.com/v1"
        : p.endpoint;
  if (!validBase(base))
    throw Error(
      "Use HTTPS or loopback HTTP without credentials or query parameters.",
    );
  return new URL(base).href.replace(/\/$/, "");
}

export function provider(p: Profile, key: string): Provider {
  if (p.service === "Codex") return codex(p);
  const base = endpoint(p);
  const anthropic = p.service === "Anthropic",
    ollama = p.service === "Ollama";
  if (!key && (anthropic || p.service === "OpenAI"))
    throw Error("Add API key in settings.");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (anthropic)
    Object.assign(headers, {
      "anthropic-version": "2023-06-01",
      "x-api-key": key,
    });
  else if (key) headers.Authorization = "Bearer " + key;
  function open(path: string, signal: AbortSignal, body?: unknown) {
    return new Promise<IncomingMessage>((resolve, reject) => {
      const request = base.startsWith("https:") ? https : http;
      const req = request(
        base + path,
        { headers, signal, method: body ? "POST" : "GET" },
        (res) => {
          const code = res.statusCode || 0;
          if (code >= 200 && code < 300) return resolve(res);
          res.destroy();
          reject(
            Error(
              [401, 403].includes(code)
                ? "Authentication failed. Check API key and access."
                : "Provider returned HTTP " + code,
            ),
          );
        },
      );
      req.setTimeout(idleMs, () => {
        const error = Error("Provider timed out.");
        reject(error);
        req.destroy(error);
      });
      req.on("error", () =>
        reject(
          signal.aborted
            ? signal.reason
            : Error("Provider unavailable. Check endpoint and connection."),
        ),
      );
      req.end(body ? JSON.stringify(body) : undefined);
    });
  }
  async function catalog(path: string, signal: AbortSignal, body?: unknown) {
    const res = await open(path, signal, body);
    const buffers: Buffer[] = [];
    let size = 0;
    for await (const chunk of res) {
      size += chunk.length;
      if (size > 8_000_000) throw Error("Model catalog too large.");
      buffers.push(chunk);
    }
    try {
      return JSON.parse(Buffer.concat(buffers, size).toString("utf8"));
    } catch {
      throw Error("Invalid model catalog.");
    }
  }
  return {
    inspect: ollama
      ? async (signal) => {
          if (!p.model) throw Error("Choose a model first.");
          const info = await catalog("/api/show", signal, { model: p.model });
          return [
            p.model,
            info.details?.family,
            info.details?.parameter_size,
            info.details?.quantization_level,
            info.capabilities?.join(", "),
          ]
            .filter(Boolean)
            .join(" · ");
        }
      : undefined,
    async models(signal) {
      const list: Model[] = [];
      let next = ollama
        ? "/api/tags"
        : anthropic
          ? "/models?limit=100"
          : "/models";
      do {
        const reply = await catalog(next, signal);
        for (const item of ollama ? reply.models : reply.data) {
          const id = ollama ? item.name : item.id;
          if (typeof id !== "string") continue;
          const cap = item.capabilities;
          const efforts = cap?.effort;
          const levels =
            item.supported_reasoning_efforts ?? item.reasoning_efforts;
          list.push({
            id,
            efforts: Array.isArray(levels)
              ? levels.filter((l) => typeof l === "string")
              : efforts?.supported
                ? ["low", "medium", "high", "xhigh", "max"].filter(
                    (l) => efforts[l]?.supported,
                  )
                : [],
            tools: cap?.tools?.supported ?? null,
          });
        }
        next =
          anthropic && reply.has_more && reply.last_id
            ? "/models?limit=100&after_id=" + encodeURIComponent(reply.last_id)
            : "";
      } while (next && list.length < 2000);
      if (ollama && p.model && list.some((m) => m.id === p.model)) {
        const caps = (await catalog("/api/show", signal, { model: p.model }))
          .capabilities;
        const selected = list.find((m) => m.id === p.model)!;
        selected.tools = caps?.includes("tools") ?? null;
        if (caps?.includes("thinking"))
          selected.efforts = p.model.startsWith("gpt-oss")
            ? ["low", "medium", "high"]
            : ["on", "off"];
      }
      return list;
    },
    async stream(system, messages, delta, signal, lookup) {
      if (lookup)
        return withLookup(
          this.stream.bind(this),
          system,
          messages,
          delta,
          signal,
          lookup,
        );
      if (!p.model) throw Error("Choose a model first.");
      const options = { model: p.model, stream: true };
      const chat = [{ role: "system", content: system }, ...messages];
      const body = anthropic
        ? {
            ...options,
            system,
            messages,
            max_tokens: 8192,
            output_config: p.effort ? { effort: p.effort } : undefined,
          }
        : ollama
          ? {
              ...options,
              messages: chat,
              think:
                p.effort === "on"
                  ? true
                  : p.effort === "off"
                    ? false
                    : p.effort || undefined,
            }
          : {
              ...options,
              messages: chat,
              reasoning_effort: p.effort || undefined,
            };
      const res = await open(
        anthropic ? "/messages" : ollama ? "/api/chat" : "/chat/completions",
        signal,
        body,
      );
      await readStream(
        res,
        ollama ? "ollama" : anthropic ? "anthropic" : "openai",
        delta,
        signal,
      );
    },
  };
}

export async function readStream(
  res: IncomingMessage,
  kind: "ollama" | "anthropic" | "openai",
  delta: (s: string) => void,
  signal: AbortSignal,
) {
  let done = false,
    seen = false,
    size = 0;
  try {
    for await (const line of boundedLines(res)) {
      signal.throwIfAborted();
      if (!line.trim() || (kind !== "ollama" && !line.startsWith("data:")))
        continue;
      const data = kind === "ollama" ? line : line.slice(5).trim();
      if (kind === "openai" && data === "[DONE]") {
        done = true;
        break;
      }
      let event;
      try {
        event = JSON.parse(data);
      } catch {
        throw Error("Invalid stream data.");
      }
      if (event.error || event.type === "error")
        throw Error("Provider reported a stream error.");
      const stop =
        event.choices?.[0]?.finish_reason ??
        event.delta?.stop_reason ??
        event.done_reason;
      if (stop && !["stop", "end_turn", "stop_sequence"].includes(stop))
        throw Error("Incomplete response or unsupported tool request.");
      const chunk =
        kind === "anthropic"
          ? event.delta?.text
          : kind === "ollama"
            ? event.message?.content
            : event.choices?.[0]?.delta?.content;
      if (typeof chunk === "string" && chunk) {
        if ((size += chunk.length) > 2000000)
          throw Error("Response too large.");
        seen ||= !!chunk.trim();
        delta(chunk);
      }
      if (
        (kind === "ollama" && event.done === true) ||
        (kind === "anthropic" && event.type === "message_stop")
      ) {
        done = true;
        break;
      }
    }
    signal.throwIfAborted();
    if (!done || !seen)
      throw Error("Empty or interrupted response. No changes applied.");
  } finally {
    res.destroy();
  }
}
