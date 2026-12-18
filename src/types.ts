import { cleanBase, recipientId } from "./endpoints";
export const services = [
  "Codex",
  "OpenAI",
  "Anthropic",
  "Ollama",
  "OpenAI-compatible",
] as const;
export type Service = (typeof services)[number];
export interface Profile {
  shortcuts?: import("./commands").Shortcut[];
  id: string;
  name: string;
  service: Service;
  endpoint: string;
  model: string;
  effort: string;
}
export interface Model {
  id: string;
  efforts: string[];
  default?: boolean;
  tools: boolean | null;
}
export interface Message {
  role: "user" | "assistant";
  content: string;
}
export interface Conversation {
  id: string;
  messages: Message[];
  recipient: string;
  updated: number;
}
export interface Provider {
  inspect?(signal: AbortSignal): Promise<string>;
  models(signal: AbortSignal): Promise<Model[]>;
  stream(
    system: string,
    messages: Message[],
    delta: (part: string) => void,
    signal: AbortSignal,
    lookup?: import("./lookup").Lookup,
  ): Promise<void>;
}
export interface Local {
  profiles: Profile[];
  chat: string;
  daily: string;
  active: boolean;
  search: boolean;
  vaultReaders: string[];
  fullNoteReaders: string[];
  dailyRecipient: string;
  sources: boolean;
  folder: string;
  format: string;
  zone: string;
  template: string;
  workflow: string;
  log: string;
  external: string;
  logFormat: string;
  extra: string[];
  enabled: boolean;
  auto: boolean;
  show: boolean;
  helper?: { path: string; sha256: string };
}
export function profile(service: Service): Profile {
  return {
    id: crypto.randomUUID(),
    service,
    name: service,
    endpoint: service === "Ollama" ? "http://localhost:11434" : "",
    model: "",
    effort: "",
  };
}
export function defaults(): Local {
  const first = profile("Codex");
  return {
    profiles: [first],
    chat: first.id,
    daily: "",
    active: false,
    search: false,
    vaultReaders: [],
    fullNoteReaders: [],
    dailyRecipient: "",
    sources: false,
    folder: "Daily",
    format: "YYYY-MM-DD",
    zone: "",
    template: "",
    workflow: "",
    log: "",
    external: "",
    logFormat: "YYYY-MM-DD",
    extra: [],
    enabled: true,
    auto: false,
    show: true,
  };
}
export function recipient(p: Profile) {
  return JSON.stringify([p.id, p.service, cleanBase(p.endpoint)]);
}
export function destination(p: Profile) {
  return [p.name, p.service, cleanBase(p.endpoint), p.model || "default"]
    .filter((s, i, a) => s && a.indexOf(s) === i)
    .join(" · ");
}
export function removeProfile(s: Local, p: Profile) {
  if (s.profiles.length < 2) return;
  const keep = (grant: string) => {
    const id = recipientId(grant);
    return id !== undefined && id !== p.id;
  };
  s.profiles = s.profiles.filter((item) => item.id !== p.id);
  s.vaultReaders = s.vaultReaders.filter(keep);
  s.fullNoteReaders = s.fullNoteReaders.filter(keep);
  if ((s.daily || s.chat) === p.id) s.dailyRecipient = "";
  if (s.daily === p.id) s.daily = "";
  if (s.chat === p.id) s.chat = s.profiles[0].id;
}
export function needsConsent(c: Conversation, p: Profile) {
  return c.messages.length > 0 && c.recipient !== recipient(p);
}
export const example = `Refresh goals, completed tasks, personal notes and a short summary.
Use only evidence for this date. Keep personal notes verbatim. Preserve manual entries and avoid duplicate tasks. Leave unknowns blank.`;
