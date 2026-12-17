import { addIcon, removeIcon, FileSystemAdapter, Plugin } from "obsidian";
import { createHash } from "node:crypto";
import { appearance, loadLocal, saveLocal } from "./local";
import { Preferences } from "./settings";
import { Terminal, viewType } from "./terminal";
import { provider } from "./providers";
import { recipient, type Local, type Profile } from "./types";

export default class TerminalPlugin extends Plugin {
  local!: Local;
  look = appearance(null);
  async onload() {
    const adapter = this.app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter))
      throw Error("Desktop filesystem required.");
    this.local = await loadLocal(this.app, adapter.getBasePath());
    this.look = appearance(await this.loadData());
    addIcon(
      viewType,
      `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100" fill="currentColor">
      <path fill-rule="evenodd" d="M22 10H65L78 23L72 49L57 61H27L21 89H5ZM34 25L30 46H52L59 40L61 30L56 25Z"/>
      <path d="M45 75H96L93 89H42Z"/>
    </svg>`,
    );
    this.register(() => removeIcon(viewType));
    this.registerView(viewType, (leaf) => new Terminal(leaf, this));
    this.addSettingTab(new Preferences(this));
    this.addCommand({
      id: "open",
      icon: viewType,
      name: "Open terminal",
      callback: () => this.open(),
    });
    this.addRibbonIcon(viewType, "Open Prompt Terminal", () => this.open());
  }
  async open() {
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(viewType)[0];
    if (!leaf) {
      const sidebar = ws.getRightLeaf(false);
      if (!sidebar) return;
      leaf = sidebar;
      await leaf.setViewState({ type: viewType, active: true });
    }
    await ws.revealLeaf(leaf);
    if (leaf.view instanceof Terminal) leaf.view.input.focus();
  }
  views() {
    return this.app.workspace
      .getLeavesOfType(viewType)
      .map((l) => l.view)
      .filter((v) => v instanceof Terminal);
  }
  resetViews() {
    for (const view of this.views()) view.start();
  }
  save() {
    saveLocal(this.app, this.local);
    for (const view of this.views()) view.header();
  }
  style() {
    void this.saveData(appearance(this.look));
    for (const view of this.views()) view.decorate();
  }
  profile(id: string) {
    const p = this.local.profiles.find((p) => p.id === id);
    if (!p) throw Error("Missing profile. Choose a provider in settings.");
    return p;
  }
  chat() {
    return this.profile(this.local.chat);
  }
  secretId(p: Profile) {
    return (
      "prompt-terminal-" +
      createHash("sha256").update(recipient(p)).digest("hex").slice(0, 32)
    );
  }
  connect(p: Profile) {
    return provider(
      p,
      p.service === "Codex"
        ? ""
        : (this.app.secretStorage.getSecret(this.secretId(p)) ?? ""),
    );
  }
}
