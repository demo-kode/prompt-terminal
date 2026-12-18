import { cleanBase, validBase, validRecipient } from "./endpoints";
import { homedir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { App } from "obsidian";
import {
  defaults,
  services,
  type Local,
  type Conversation,
  type Profile,
} from "./types";
import { isRecord, isList, parseObject } from "./validation";

export const localKey = "prompt-terminal-config-v1";
const historyKey = "prompt-terminal-history-v1";
function readProfile(value: unknown): Profile {
  if (!isRecord(value) || typeof value.id !== "string")
    throw Error("Invalid local profile.");
  const service = services.find((name) => name === value.service);
  if (!service) throw Error("Invalid local provider.");
  // Preserve the ID used for credentials and grants, even on older profiles.
  const { id, name, model, effort, endpoint, shortcuts } = value;
  if (endpoint != null && typeof endpoint !== "string")
    throw Error("Invalid local endpoint.");
  return {
    id,
    service,
    name: typeof name === "string" ? name : service,
    model: typeof model === "string" ? model : "",
    effort: typeof effort === "string" ? effort : "",
    endpoint: endpoint ?? "",
    shortcuts: isList(shortcuts)
      ? shortcuts.map((shortcut) => {
          if (
            !isRecord(shortcut) ||
            typeof shortcut.name !== "string" ||
            typeof shortcut.template !== "string" ||
            typeof shortcut.model !== "string" ||
            (shortcut.endpoint != null && typeof shortcut.endpoint !== "string")
          )
            throw Error("Invalid local shortcut.");
          return {
            name: shortcut.name,
            template: shortcut.template,
            model: shortcut.model,
            endpoint: shortcut.endpoint ?? "",
          };
        })
      : undefined,
  };
}

// Older vaults can omit options. Invalid settings must never grant access.
function options(value: unknown): Partial<Local> {
  if (!isRecord(value)) throw Error("Invalid local configuration.");
  const result: Partial<Local> = {};
  for (const key of [
    "chat",
    "daily",
    "dailyRecipient",
    "folder",
    "format",
    "zone",
    "template",
    "workflow",
    "log",
    "external",
    "logFormat",
  ] as const) {
    const item = value[key];
    if (typeof item === "string") result[key] = item;
  }
  for (const key of [
    "active",
    "search",
    "sources",
    "enabled",
    "auto",
    "show",
  ] as const) {
    const item = value[key];
    if (typeof item === "boolean") result[key] = item;
  }
  for (const key of ["extra", "vaultReaders", "fullNoteReaders"] as const) {
    const items = value[key];
    if (items !== undefined)
      result[key] = isList(items)
        ? items.filter((item) => typeof item === "string")
        : [];
  }
  const profiles = value.profiles;
  if (profiles !== undefined) {
    if (!isList(profiles) || !profiles.length)
      throw Error("Invalid local profiles.");
    result.profiles = profiles.map(readProfile);
  }
  return result;
}

export async function loadLocal(app: App, root: string) {
  const id = createHash("sha256").update(root).digest("hex");
  const path = join(homedir(), ".prompt-terminal", id + ".json");
  let bootstrap: Partial<Local> = {};
  try {
    const config = parseObject(await readFile(path, "utf8"));
    bootstrap = options(config);
    const helper = config.helper;
    if (helper != null) {
      if (
        !isRecord(helper) ||
        typeof helper.path !== "string" ||
        typeof helper.sha256 !== "string"
      )
        throw Error("Invalid local helper.");
      bootstrap.helper = { path: helper.path, sha256: helper.sha256 };
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT")
      throw Error("Invalid local configuration.");
  }
  const raw: unknown = app.loadLocalStorage(localKey);
  const stored = raw == null ? undefined : options(raw);
  const settings: Local = {
    ...defaults(),
    ...(stored ?? bootstrap),
    vaultReaders: stored?.vaultReaders ?? bootstrap.vaultReaders ?? [],
    helper: bootstrap.helper,
  };
  const clean = sanitized(settings);
  if (stored && JSON.stringify(clean) !== JSON.stringify(settings))
    saveLocal(app, clean);
  return clean;
}
// Legacy profiles may contain URLs that were only validated at connection time.
function sanitized(settings: Local): Local {
  return {
    ...settings,
    profiles: settings.profiles.map((p) => ({
      ...p,
      endpoint: cleanBase(p.endpoint),
      shortcuts: p.shortcuts?.filter(
        (c) => !c.endpoint || validBase(c.endpoint),
      ),
    })),
    dailyRecipient: validRecipient(settings.dailyRecipient)
      ? settings.dailyRecipient
      : "",
    vaultReaders: settings.vaultReaders.filter(validRecipient),
    fullNoteReaders: settings.fullNoteReaders.filter(validRecipient),
  };
}
export function saveLocal(app: App, s: Local) {
  const { helper, ...options } = sanitized(s);
  app.saveLocalStorage(localKey, options);
}
export function appearance(value: unknown) {
  const v = value as Record<string, unknown> | null;
  return {
    size: Math.min(24, Math.max(10, Number(v?.size) || 13)),
    compact: v?.compact === true,
    welcome: v?.welcome !== false,
    accent:
      typeof v?.accent === "string" && /^#[0-9a-f]{6}$/i.test(v.accent)
        ? v.accent
        : "",
  };
}
function storedHistory(app: App): unknown[] {
  const value: unknown = app.loadLocalStorage(historyKey);
  return isList(value) ? value : [];
}

function isConversation(item: unknown): item is Conversation {
  return (
    isRecord(item) &&
    typeof item.id === "string" &&
    typeof item.recipient === "string" &&
    typeof item.updated === "number" &&
    isList(item.messages) &&
    item.messages.length > 0 &&
    item.messages.every(
      (m) =>
        isRecord(m) &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string",
    )
  );
}

export function history(app: App): Conversation[] {
  return storedHistory(app).filter(isConversation);
}
export function remember(app: App, c: Conversation) {
  // Preserve unrecognized entries when saving a different conversation.
  const items = storedHistory(app).filter(
    (item) => !isRecord(item) || item.id !== c.id,
  );
  app.saveLocalStorage(historyKey, c.messages.length ? [c, ...items] : items);
}
export function clearHistory(app: App) {
  app.saveLocalStorage(historyKey, null);
}
