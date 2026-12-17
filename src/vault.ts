import { lookup, type Lookup, type LookupOptions } from "./lookup";
import { checkedNote, sameFile } from "./paths";
import {
  type App,
  FileSystemAdapter,
  normalizePath,
  TFile,
  MarkdownView,
} from "obsidian";
import type { Store } from "./workflow";

function localVault(app: App) {
  const vault = app.vault;
  const adapter = vault.adapter;
  if (!(adapter instanceof FileSystemAdapter))
    throw Error("Local Markdown vault required.");
  const root = adapter.getBasePath();
  async function check(path: string, allowMissing = false) {
    if (path !== normalizePath(path))
      throw Error("Select a vault Markdown note.");
    await checkedNote(root, path, allowMissing);
  }
  async function file(path: string) {
    await check(path);
    const entry = vault.getFileByPath(path);
    if (!(entry instanceof TFile) || entry.path !== path)
      throw Error("Note moved or deleted.");
    return entry;
  }
  return { vault, adapter, check, file };
}

export function vaultStore(
  app: App,
  protectedPaths: string[],
  external: string,
): Store {
  const { vault, adapter, check, file } = localVault(app);
  async function checkSource(path: string) {
    await check(path, true);
    const full = adapter.getFullPath(path);
    if (external && (await sameFile(full, external)))
      throw Error("Read-only work log.");
  }
  async function guard(path: string) {
    await checkSource(path);
    const full = adapter.getFullPath(path);
    for (const source of protectedPaths) {
      if (source && (await sameFile(full, adapter.getFullPath(source))))
        throw Error("Read-only source.");
    }
  }
  return {
    checkTarget: guard,
    checkSource,
    async checkNote(path) {
      await file(path);
    },
    async read(path) {
      await check(path, true);
      if (!vault.getAbstractFileByPath(path)) return null;
      return vault.read(await file(path));
    },
    async create(path, value) {
      await guard(path);
      const folder = path.slice(0, path.lastIndexOf("/"));
      if (path.includes("/") && !vault.getFolderByPath(folder)) {
        await vault.createFolder(folder);
        await guard(path);
      }
      await vault.create(path, value);
    },
    async replace(path, update) {
      await guard(path);
      const entry = await file(path);
      await vault.process(entry, (current) => {
        if (entry.path !== path || vault.getFileByPath(path) !== entry)
          throw Error("Note moved.");
        for (const leaf of app.workspace.getLeavesOfType("markdown")) {
          const view = leaf.view;
          if (
            view instanceof MarkdownView &&
            view.file === entry &&
            view.getViewData() !== current
          )
            throw Error(
              "Unsaved edits in " + path + ". Wait for save and retry.",
            );
        }
        return update(current);
      });
    },
    async trash(path, expected) {
      await guard(path);
      const entry = await file(path);
      if ((await vault.read(entry)) !== expected || entry.path !== path)
        throw Error("Note changed. Undo stopped.");
      await guard(path);
      if (entry !== (await file(path))) throw Error("Note moved.");
      await app.fileManager.trashFile(entry);
    },
  };
}
export function noteLookup(
  app: App,
  current: { path: string; text: string } | undefined,
  report: (label: string, warn?: boolean) => void,
  check: () => void,
  options: LookupOptions,
): Lookup {
  const { vault, file } = localVault(app);
  let run: Lookup | undefined;
  return (input) => {
    check();
    run ??= lookup(
      vault.getMarkdownFiles().map((f) => f.path),
      async (path) => {
        const entry = await file(path);
        if (current?.path === path) return current.text;
        return vault.cachedRead(entry);
      },
      report,
      check,
      async (path) => {
        try {
          await file(path);
          return true;
        } catch {
          return false;
        }
      },
      options,
    );
    return run(input);
  };
}
