import { destination, type Profile, type Conversation } from "./types";

const terminal = {
  "/today": "Build daily note",
  "/edit": "Propose active note edit",
  "/new": "New conversation",
  "/history": "Resume conversation",
  "/clear": "Clear display",
  "/settings": "Preferences",
  "/commands": "Manage this model’s prompt shortcuts",
  "/help": "Show commands",
};
const model = {
  "/model": "Choose profile or switch by model ID",
  "/models": "List this provider’s models",
  "/effort": "Choose reasoning effort or set by name",
  "/status": "Show current model and conversation",
  "/plan": "Ask the model for a plan",
  "/review": "Review supplied text or mentioned notes",
  "/compact": "Summarize into a new chat, keeping the original",
  "/send": "Send literal text, including a slash command",
};
const specific: Partial<Record<Profile["service"], Record<string, string>>> = {
  Codex: {
    "/usage": "Read account limits from Codex",
    "/resume": "Resume local conversation",
    "/fork": "Branch this conversation",
  },
  Anthropic: {
    "/context": "Show local conversation size",
    "/resume": "Resume local conversation",
    "/fork": "Branch this conversation",
  },
  Ollama: {
    "/show": "Show model information from Ollama",
    "/list": "List installed models",
  },
};
export interface Shortcut {
  name: string;
  template: string;
  model: string;
  endpoint: string;
}
export function shortcuts(p: Profile) {
  return (p.shortcuts ?? []).filter(
    (s) => s.model === p.model && s.endpoint === p.endpoint,
  );
}
export function commandGroups(p: Profile, prefix = "/") {
  const commands: Record<string, string> = { ...model, ...specific[p.service] };
  for (const shortcut of shortcuts(p)) {
    if (
      !Object.hasOwn(terminal, shortcut.name) &&
      !Object.hasOwn(commands, shortcut.name)
    )
      commands[shortcut.name] = "Saved prompt · " + (p.model || "default");
  }
  const matches = ([name]: [string, string]) => name.startsWith(prefix);
  return [
    {
      label: "Prompt Terminal",
      items: Object.entries(terminal).filter(matches),
    },
    {
      label: "Model commands",
      items: Object.entries(commands).filter(matches),
    },
  ].filter((group) => group.items.length);
}
export function commandList(p: Profile): Record<string, string> {
  return Object.fromEntries(commandGroups(p).flatMap((group) => group.items));
}
export function addShortcut(p: Profile, name: string, template: string) {
  name = "/" + name.trim().replace(/^\//, "").toLowerCase();
  template = template.trim();
  if (!/^\/[a-z][a-z0-9_-]{0,39}$/.test(name))
    throw Error(
      "Use a letter first, then letters, numbers, hyphens or underscores.",
    );
  if (
    Object.hasOwn(commandList(p), name) ||
    Object.values(specific).some((set) => Object.hasOwn(set, name))
  )
    throw Error("Command already exists or is reserved.");
  if (!template) throw Error("Enter a prompt.");
  (p.shortcuts ??= []).push({
    name,
    template,
    model: p.model,
    endpoint: p.endpoint,
  });
}
export function modelPrompt(
  p: Profile,
  cmd: string,
  args: string,
  raw: string,
) {
  if (cmd === "/plan")
    return (
      "Give a step-by-step plan only. Do not perform the work.\n" +
      (args || "Plan the task discussed above.")
    );
  if (cmd === "/review")
    return (
      "Review the supplied material for issues. Prioritize findings, explain impact and suggest fixes.\n" +
      (args || "Review the preceding discussion.")
    );
  if (cmd === "/compact")
    return (
      "Summarize the preceding conversation for continuation in a new chat. Keep goals, decisions, constraints and open questions. Be concise.\n" +
      args
    );
  if (cmd === "/send") {
    if (!args) throw Error("Supply text after /send.");
    return args;
  }
  const item = shortcuts(p).find((s) => s.name === cmd);
  if (!item) return raw;
  return item.template.includes("{{args}}")
    ? item.template.replaceAll("{{args}}", () => args)
    : [item.template, args].filter(Boolean).join("\n");
}
export function chatStatus(p: Profile, c: Conversation) {
  return [
    destination(p),
    "Reasoning · " + (p.effort || "default"),
    c.messages.length +
      " messages · " +
      c.messages.reduce((n, m) => n + m.content.length, 0) +
      " characters",
  ].join("\n");
}
export function branch(
  c: Conversation,
  summary?: string,
  recipient = c.recipient,
): Conversation {
  return {
    id: crypto.randomUUID(),
    recipient,
    updated: Date.now(),
    messages: summary
      ? [
          { role: "user", content: "Continue from this conversation summary." },
          { role: "assistant", content: summary },
        ]
      : structuredClone(c.messages),
  };
}
