import { lookupSpec, type Lookup } from "./lookup";
import { setTimeout, clearTimeout } from "node:timers";
import {
  abortError,
  isList,
  isRecord,
  parseObject,
  record,
} from "./validation";
import { spawn } from "node:child_process";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { boundedLines } from "./stream";
import type { Message, Model, Profile, Provider } from "./types";

const flags = [
  "shell_tool",
  "unified_exec",
  "hooks",
  "apps",
  "plugins",
  "multi_agent",
  "multi_agent_v2",
  "shell_snapshot",
  "js_repl",
  "code_mode",
];
const args = [
  "app-server",
  ...flags.flatMap((f) => ["-c", `features.${f}=false`]),
  "-c",
  'web_search="disabled"',
  "-c",
  "analytics.enabled=false",
  "-c",
  "check_for_update_on_startup=false",
];
type Turn = {
  lookup?: Lookup;
  system: string;
  messages: Message[];
  delta: (text: string) => void;
};
interface LimitWindow {
  usedPercent: number;
  windowDurationMins?: number;
  resetsAt?: number;
}
function limitWindow(value: unknown): LimitWindow | undefined {
  if (!isRecord(value) || typeof value.usedPercent !== "number") return;
  const { usedPercent, windowDurationMins, resetsAt } = value;
  return {
    usedPercent,
    windowDurationMins:
      typeof windowDurationMins === "number" ? windowDurationMins : undefined,
    resetsAt: typeof resetsAt === "number" ? resetsAt : undefined,
  };
}

export function codexModels(data: unknown): Model[] {
  if (!isList(data)) throw Error("Invalid Codex model list.");
  const models: Model[] = [];
  for (const item of data) {
    if (!isRecord(item) || item.hidden || typeof item.model !== "string")
      continue;
    const efforts: string[] = [];
    if (isList(item.supportedReasoningEfforts)) {
      for (const effort of item.supportedReasoningEfforts) {
        if (isRecord(effort) && typeof effort.reasoningEffort === "string")
          efforts.push(effort.reasoningEffort);
      }
    }
    models.push({
      id: item.model,
      efforts,
      default: item.isDefault === true,
      tools: false,
    });
  }
  return models;
}

export function usageText(limits: {
  primary?: LimitWindow;
  secondary?: LimitWindow;
}) {
  const rows = [limits.primary, limits.secondary].flatMap((w) => {
    if (!w || !Number.isFinite(w.usedPercent)) return [];
    const minutes = w.windowDurationMins;
    const label = !minutes
      ? "Window"
      : minutes % 60
        ? minutes + " min"
        : minutes / 60 + " h";
    return [
      label +
        " · " +
        w.usedPercent +
        "% used" +
        (w.resetsAt
          ? " · resets " + new Date(w.resetsAt * 1000).toLocaleString()
          : ""),
    ];
  });
  return rows.join("\n") || "Usage limits unavailable for this login.";
}
export function codex(p: Profile): Provider {
  return {
    async inspect(signal) {
      let output = "";
      await session(p, signal, undefined, (text) => (output = text));
      return output;
    },
    models: (signal) => session(p, signal),
    async stream(system, messages, delta, signal, lookup) {
      await session(p, signal, { system, messages, delta, lookup });
    },
  };
}
async function session(
  p: Profile,
  signal: AbortSignal,
  turn?: Turn,
  inspect?: (text: string) => void,
): Promise<Model[]> {
  signal.throwIfAborted();
  const home = await mkdtemp(join(tmpdir(), "prompt-terminal-"));
  try {
    // Share login only. Never inherit project instructions, tools or hooks.
    const source = process.env.CODEX_HOME || join(homedir(), ".codex");
    await symlink(
      join(source, "auth.json"),
      join(home, "auth.json"),
      "file",
    ).catch(() => {
      throw Error(
        "Cannot link Codex login. Check CLI login and symlink permissions.",
      );
    });
    const env = { ...process.env, CODEX_HOME: home };
    delete (env as NodeJS.ProcessEnv).OPENAI_API_KEY;
    delete (env as NodeJS.ProcessEnv).OPENAI_BASE_URL;
    const child = spawn("codex", args, {
      cwd: home,
      env,
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
    });
    const closed = new Promise<void>((r) => child.once("close", () => r()));
    try {
      return await new Promise<Model[]>((resolve, reject) => {
        const models: Model[] = [];
        let thread = "",
          id = "",
          text = "",
          finished = false;
        const fail = (reason: string) => reject(Error(reason));
        const send = (method: string, params: unknown, request?: number) =>
          child.stdin.write(
            JSON.stringify({ id: request, method, params }) + "\n",
          );
        const cancel = () => {
          if (thread && id)
            send("turn/interrupt", { threadId: thread, turnId: id });
          reject(abortError(signal));
        };
        signal.addEventListener("abort", cancel, { once: true });
        child.once("close", () => {
          signal.removeEventListener("abort", cancel);
          fail("Codex disconnected before completion.");
        });
        child.on("error", () =>
          fail("Cannot launch Codex. Check CLI installation and PATH."),
        );
        child.stdin.on("error", () => fail("Codex connection lost."));
        if (signal.aborted) return cancel();
        const handleLine = (line: string) => {
          try {
            const message = parseObject(line);
            const { method, error, id: rid } = message;
            if (
              rid != null &&
              typeof rid !== "number" &&
              typeof rid !== "string"
            )
              return fail("Invalid Codex request ID.");
            const q = record(message.params);
            const result = record(message.result);
            if (
              method === "item/tool/call" &&
              rid != null &&
              turn?.lookup &&
              thread &&
              q?.threadId === thread &&
              q.tool === lookupSpec.name &&
              !q.namespace
            ) {
              void turn
                .lookup(q.arguments)
                .then((text) => {
                  if (signal.aborted || finished || !child.stdin.writable)
                    return;
                  const result = {
                    success: true,
                    contentItems: [{ type: "inputText", text }],
                  };
                  child.stdin.write(JSON.stringify({ id: rid, result }) + "\n");
                })
                .catch(reject);
              return;
            }
            if (method && rid != null) {
              child.stdin.write(
                JSON.stringify({
                  id: rid,
                  error: { code: -32601, message: "Access denied" },
                }) + "\n",
              );
              return;
            }
            if (error)
              return fail(
                "Codex rejected request. Check login, model and reasoning settings.",
              );
            if (rid === 1) {
              send("initialized", {});
              send("account/read", { refreshToken: false }, 2);
            } else if (rid === 2) {
              if (!isRecord(result?.account))
                return fail(
                  "Run codex login with file-based credential storage.",
                );
              if (inspect) send("account/rateLimits/read", {}, 6);
              else if (!turn) send("model/list", { limit: 100 }, 3);
              else
                send(
                  "thread/start",
                  {
                    model: p.model || undefined,
                    modelProvider: "openai",
                    cwd: home,
                    sandbox: "read-only",
                    approvalPolicy: "never",
                    ephemeral: true,
                    dynamicTools: turn.lookup ? [lookupSpec] : undefined,
                    baseInstructions: turn.system,
                  },
                  4,
                );
            } else if (rid === 6 && inspect) {
              const limits = record(result?.rateLimits);
              inspect(
                usageText({
                  primary: limitWindow(limits?.primary),
                  secondary: limitWindow(limits?.secondary),
                }),
              );
              resolve([]);
            } else if (rid === 3) {
              for (const model of codexModels(result?.data)) models.push(model);
              if (typeof result?.nextCursor === "string" && result.nextCursor)
                send(
                  "model/list",
                  { cursor: result.nextCursor, limit: 100 },
                  3,
                );
              else resolve(models);
            } else if (rid === 4 && turn) {
              if (
                result?.modelProvider !== "openai" ||
                record(result.sandbox)?.type !== "readOnly"
              )
                return fail("Unexpected Codex provider or permissions.");
              const threadId = record(result.thread)?.id;
              if (typeof threadId !== "string" || !threadId)
                return fail("Invalid Codex thread ID.");
              thread = threadId;
              send(
                "turn/start",
                {
                  threadId: thread,
                  effort: p.effort || undefined,
                  input: [
                    {
                      type: "text",
                      text: JSON.stringify(turn.messages),
                      text_elements: [],
                    },
                  ],
                },
                5,
              );
            } else if (rid === 5) {
              const turnId = record(result?.turn)?.id;
              if (typeof turnId !== "string" || !turnId)
                return fail("Invalid Codex turn ID.");
              id = turnId;
            } else if (q?.threadId === thread && turn && thread) {
              if (method === "item/agentMessage/delta") {
                if (typeof q.delta !== "string")
                  return fail("Invalid Codex message.");
                if (text.length + q.delta.length > 2_000_000)
                  return fail("Response too large.");
                text += q.delta;
                turn.delta(q.delta);
              }
              const item = record(q.item);
              if (
                method === "item/completed" &&
                item?.type === "agentMessage" &&
                !text
              ) {
                if (typeof item.text !== "string")
                  return fail("Invalid Codex message.");
                if (item.text.length > 2_000_000)
                  return fail("Response too large.");
                text = item.text;
                turn.delta(text);
              }
              if (method === "error" && !q.willRetry)
                fail("Codex request failed. Check account and model access.");
              if (method === "turn/completed" && !finished) {
                finished = true;
                if (record(q.turn)?.status !== "completed" || !text.trim())
                  fail("Codex turn incomplete.");
                else resolve([]);
              }
            }
          } catch {
            fail("Invalid Codex app server response.");
          }
        };
        void (async () => {
          for await (const line of boundedLines(child.stdout, {
            lineBytes: 4_194_304,
            timeout: 120_000,
          })) {
            if (signal.aborted || finished) break;
            handleLine(line);
          }
        })().catch(reject);
        send(
          "initialize",
          {
            capabilities: turn?.lookup ? { experimentalApi: true } : undefined,
            clientInfo: {
              name: "prompt_terminal",
              title: "Prompt Terminal",
              version: "0.1.0",
            },
          },
          1,
        );
      });
    } finally {
      child.stdin.end();
      child.kill();
      const kill = setTimeout(() => child.kill("SIGKILL"), 1500);
      await closed;
      clearTimeout(kill);
    }
  } finally {
    await rm(home, { recursive: true, force: true, maxRetries: 2 });
  }
}
