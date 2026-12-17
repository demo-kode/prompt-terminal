import { cleanBase, validBase, validRecipient } from "./endpoints";
import { homedir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { App } from "obsidian";
import { defaults, type Local, type Conversation } from "./types";

export const localKey = "prompt-terminal-config-v1";
const historyKey = "prompt-terminal-history-v1";
export async function loadLocal(app: App, root: string) {
  const id = createHash("sha256").update(root).digest("hex");
  const path = join(homedir(), ".prompt-terminal", id + ".json");
  let bootstrap: Partial<Local> = {};
  try {
    bootstrap = JSON.parse(await readFile(path, "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT")
      throw Error("Invalid local configuration.");
  }
  const stored = app.loadLocalStorage(localKey);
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
export function history(app: App): Conversation[] {
  return app.loadLocalStorage(historyKey) ?? [];
}
export function remember(app: App, c: Conversation) {
  const items = history(app).filter((item) => item.id !== c.id);
  app.saveLocalStorage(historyKey, c.messages.length ? [c, ...items] : items);
}
export function clearHistory(app: App) {
  app.saveLocalStorage(historyKey, null);
}
