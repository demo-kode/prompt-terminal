import { validBase } from "./endpoints";
import { addShortcut, shortcuts } from "./commands";
import { confirmAction } from "./render";
import {
  App,
  Modal,
  Notice,
  PluginSettingTab,
  Setting,
  SuggestModal,
  TFile,
  TFolder,
} from "obsidian";
import type TerminalPlugin from "./main";
import {
  profile,
  services,
  type Service,
  type Profile,
  destination,
  recipient,
  removeProfile,
} from "./types";
import { clearHistory } from "./local";

export class Picker<T> extends SuggestModal<T> {
  constructor(
    app: App,
    private items: T[],
    private label: (item: T) => string,
    private choose: (item: T) => void,
    query = "",
  ) {
    super(app);
    this.setPlaceholder("Search…");
    this.inputEl.value = query;
  }
  getSuggestions(q: string) {
    return this.items.filter((item) =>
      this.label(item).toLowerCase().includes(q.toLowerCase()),
    );
  }
  renderSuggestion(item: T, el: HTMLElement) {
    el.setText(this.label(item));
  }
  onChooseSuggestion(item: T) {
    this.choose(item);
  }
}
export class ModelCommands extends Modal {
  constructor(private plugin: TerminalPlugin) {
    super(plugin.app);
  }
  onOpen() {
    const el = this.contentEl;
    el.empty();
    const p = this.plugin.chat();
    this.setTitle("Model commands");
    el.createEl("p", { text: destination(p) });
    for (const shortcut of shortcuts(p)) {
      new Setting(el)
        .setName(shortcut.name)
        .setDesc(shortcut.template)
        .addExtraButton((b) =>
          b
            .setIcon("trash")
            .setTooltip("Remove command")
            .onClick(() => {
              p.shortcuts = p.shortcuts?.filter((s) => s !== shortcut);
              this.plugin.save();
              this.onOpen();
            }),
        );
    }
    let name = "",
      template = "";
    new Setting(el)
      .setName("Command")
      .addText((t) => t.setPlaceholder("/explain").onChange((v) => (name = v)));
    new Setting(el)
      .setName("Prompt")
      .setDesc(
        "Use {{args}} for the text after the command. Otherwise it is appended. Saved on this device only.",
      )
      .addTextArea((t) =>
        t
          .setPlaceholder("Explain {{args}} in plain language.")
          .onChange((v) => (template = v)),
      );
    const error = el.createDiv("pt-error");
    new Setting(el).addButton((b) =>
      b
        .setButtonText("Save command")
        .setCta()
        .onClick(() => {
          try {
            addShortcut(p, name, template);
          } catch (e) {
            error.setText(e instanceof Error ? e.message : "Invalid command.");
            return;
          }
          this.plugin.save();
          this.onOpen();
        }),
    );
  }
}
export class Preferences extends PluginSettingTab {
  constructor(readonly terminal: TerminalPlugin) {
    super(terminal.app, terminal);
  }
  display() {
    settings(this.terminal, this.containerEl);
  }
}
export class Options extends Modal {
  constructor(private terminal: TerminalPlugin) {
    super(terminal.app);
  }
  onOpen() {
    this.setTitle("Prompt Terminal");
    settings(this.terminal, this.contentEl);
  }
}
function settings(plugin: TerminalPlugin, el: HTMLElement) {
  el.empty();
  const s = plugin.local,
    app = plugin.app;
  const refresh = () => {
    plugin.save();
    settings(plugin, el);
  };
  const row = (name: string, desc = "") =>
    new Setting(el).setName(name).setDesc(desc);
  const text = (
    name: string,
    value: string,
    save: (v: string) => void,
    desc = "",
  ) =>
    row(name, desc).addText((t) =>
      t.setValue(value).onChange((v) => {
        save(v.trim());
        plugin.save();
      }),
    );
  const toggle = (
    name: string,
    value: boolean,
    save: (v: boolean) => void,
    desc = "",
  ) =>
    row(name, desc).addToggle((t) =>
      t.setValue(value).onChange((v) => {
        save(v);
        plugin.save();
      }),
    );
  function pick(
    name: string,
    value: string,
    save: (v: string) => void,
    folder = false,
  ) {
    const r = row(name, value || "None");
    r.addButton((b) =>
      b.setButtonText("Browse").onClick(() => {
        const files = folder
          ? app.vault.getAllFolders(true).map((f: TFolder) => f.path)
          : app.vault.getMarkdownFiles().map((f: TFile) => f.path);
        new Picker(
          app,
          files,
          (item) => item,
          (item) => {
            save(item === "/" ? "" : item);
            refresh();
          },
        ).open();
      }),
    );
    if (value)
      r.addExtraButton((b) =>
        b
          .setIcon("x")
          .setTooltip("Clear")
          .onClick(() => {
            save("");
            refresh();
          }),
      );
    return r;
  }
  row("Models").setHeading();
  function select(
    name: string,
    current: string,
    save: (id: string) => void,
    optional = false,
  ) {
    row(name).addDropdown((d) => {
      if (optional) d.addOption("", "Use chat model");
      for (const p of s.profiles) d.addOption(p.id, destination(p));
      d.setValue(current).onChange((id) => {
        save(id);
        refresh();
      });
    });
  }
  select("Chat profile", s.chat, (id) => (s.chat = id));
  select("Daily profile", s.daily, (id) => (s.daily = id), true);
  let service: Service = "Codex";
  row("New profile")
    .addDropdown((d) => {
      for (const name of services) d.addOption(name, name);
      d.onChange((v) => (service = v as Service));
    })
    .addButton((b) =>
      b.setButtonText("Add").onClick(() => {
        const p = profile(service);
        s.profiles.push(p);
        s.chat = p.id;
        refresh();
      }),
    );
  const current = plugin.chat();
  text("Profile name", current.name, (v) => (current.name = v));
  let draft = current.endpoint;
  const custom = ["Ollama", "OpenAI-compatible"].includes(current.service);
  if (custom) {
    row(
      "Base URL",
      "Use HTTPS or loopback HTTP. Save the URL before the key. Changing it disconnects the saved key.",
    )
      .addText((t) =>
        t.setValue(current.endpoint).onChange((v) => {
          draft = v.trim();
        }),
      )
      .addButton((b) =>
        b.setButtonText("Save URL").onClick(() => {
          if (!validBase(draft)) {
            new Notice(
              "Invalid base URL. Remove credentials, query parameters and fragments.",
            );
            return;
          }
          if (current.endpoint !== draft) {
            current.endpoint = draft;
            current.effort = "";
          }
          refresh();
        }),
      );
  }
  if (current.service === "Codex")
    row(
      "Existing CLI login",
      "Run codex login. Requires file-based credentials and codex on PATH.",
    );
  else {
    let secret = "";
    row("API key", "Stored in SecretStorage. Save empty to clear.")
      .addText((t) => {
        t.inputEl.type = "password";
        t.inputEl.autocomplete = "off";
        t.onChange((v) => (secret = v.trim()));
      })
      .addButton((b) =>
        b.setButtonText("Save key").onClick(() => {
          if (custom && (draft !== current.endpoint || !validBase(draft))) {
            new Notice("Save the base URL first.");
            return;
          }
          app.secretStorage.setSecret(plugin.secretId(current), secret);
          refresh();
        }),
      );
  }
  text(
    "Model ID",
    current.model,
    (v) => {
      current.model = v;
      current.effort = "";
    },
    "Choose from catalog in terminal or enter manually.",
  );
  row(
    "Model commands",
    "Save slash prompts for the selected profile and model.",
  ).addButton((b) =>
    b.setButtonText("Manage").onClick(() => new ModelCommands(plugin).open()),
  );
  if (s.profiles.length > 1)
    row("Remove selected profile").addButton((b) =>
      b.setButtonText("Remove").onClick(() => {
        removeProfile(s, current);
        refresh();
      }),
    );
  row("Permissions for this vault").setHeading();
  toggle(
    "Active note",
    s.active,
    (v) => (s.active = v),
    "Share the current note path with chat. Full text requires separate permission, a mention or /edit.",
  );
  toggle(
    "Vault search and mentions",
    s.search,
    (v) => (s.search = v),
    "Search filenames locally. Send mentioned notes with the prompt.",
  );
  const id = recipient(current);
  function grant(
    key: "vaultReaders" | "fullNoteReaders",
    name: string,
    desc: string,
  ) {
    toggle(
      name,
      s[key].includes(id),
      (enabled) => {
        s[key] = s[key].filter((r) => r !== id);
        if (enabled) s[key].push(id);
      },
      desc,
    );
  }
  grant(
    "fullNoteReaders",
    "Attach full active note",
    "When Active note is enabled, automatically include its full text and unsaved edits for this profile and endpoint.",
  );
  grant(
    "vaultReaders",
    "On-demand vault search",
    "Allow this profile to search and read Markdown notes in this vault, including earlier dates. Only requested results are shared. Applies to chat and /today.",
  );
  toggle(
    "Workflow sources",
    s.sources,
    (v) => {
      s.sources = v;
      s.dailyRecipient = "";
    },
    "Send daily note and configured sources on /today.",
  );
  row("Daily workflow").setHeading();
  toggle("Enable /today", s.enabled, (v) => (s.enabled = v));
  pick("Daily notes folder", s.folder, (v) => (s.folder = v), true);
  pick("Template", s.template, (v) => (s.template = v));
  text("Date format", s.format, (v) => (s.format = v));
  text(
    "Time zone",
    s.zone,
    (v) => (s.zone = v),
    "IANA name or blank for system zone.",
  );
  pick("Work log", s.external || s.log, (v) => {
    s.log = v;
    s.external = "";
  }).addButton((b) =>
    b.setButtonText("External file").onClick(() => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".md";
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) return;
        const path =
          require("electron").webUtils?.getPathForFile(file) ??
          (file as File & { path?: string }).path;
        if (path && /\.md$/i.test(path)) {
          s.external = path;
          s.log = "";
          refresh();
        }
      };
      input.click();
    }),
  );
  text("Log heading format", s.logFormat, (v) => (s.logFormat = v));
  pick("Workflow instructions", s.workflow, (v) => (s.workflow = v));
  for (const file of s.extra)
    pick(
      "Additional context",
      file,
      (v) =>
        (s.extra = [
          ...new Set(s.extra.map((f) => (f === file ? v : f)).filter(Boolean)),
        ]),
    );
  pick("Add source", "", (v) => {
    if (v && !s.extra.includes(v)) s.extra.push(v);
  });
  if (s.helper)
    row(
      "Trusted local context",
      s.helper.path + " · SHA-256 " + s.helper.sha256.slice(0, 12),
    );
  toggle(
    "Apply safe additions automatically",
    s.auto,
    (v) => (s.auto = v),
    "Only /today. Replacements and deletions require review.",
  );
  toggle("Show diff after automatic updates", s.show, (v) => (s.show = v));
  row("Appearance").setHeading();
  const a = plugin.look;
  row(
    "ASCII welcome",
    "Show PROMPT and command shortcuts in new chats.",
  ).addToggle((c) =>
    c.setValue(a.welcome).onChange((value) => {
      a.welcome = value;
      plugin.style();
    }),
  );
  row("Font size").addSlider((c) =>
    c
      .setLimits(10, 24, 1)
      .setValue(a.size)
      .setDynamicTooltip()
      .onChange((v) => {
        a.size = v;
        plugin.style();
      }),
  );
  row("Compact").addToggle((c) =>
    c.setValue(a.compact).onChange((v) => {
      a.compact = v;
      plugin.style();
    }),
  );
  row("Accent")
    .addColorPicker((c) =>
      c
        .setValue(a.accent || (app.isDarkMode() ? "#77baff" : "#1461b8"))
        .onChange((v) => {
          a.accent = v;
          plugin.style();
        }),
    )
    .addButton((b) =>
      b.setButtonText("Default blue").onClick(() => {
        a.accent = "";
        plugin.style();
        refresh();
      }),
    );
  row(
    "Local conversations",
    "Delete stored transcripts on this device.",
  ).addButton((b) =>
    b
      .setWarning()
      .setButtonText("Delete all")
      .onClick(() => {
        void confirmAction(
          app,
          "Permanently delete all local conversations for this vault?",
          "Delete",
        ).then((ok) => {
          if (ok) {
            clearHistory(app);
            plugin.resetViews();
          }
        });
      }),
  );
}
