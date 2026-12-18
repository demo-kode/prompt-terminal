import { webUtils } from "electron";
import { validBase } from "./endpoints";
import { addShortcut, shortcuts } from "./commands";
import { confirmAction } from "./render";
import {
  App,
  Modal,
  Notice,
  PluginSettingTab,
  Setting,
  requireApiVersion,
  SuggestModal,
  TFile,
  TFolder,
} from "obsidian";
import type TerminalPlugin from "./main";
import {
  profile,
  services,
  type Service,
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
  getSettingDefinitions() {
    return sections(this.terminal, () => {
      if (requireApiVersion("1.13.0")) this.update();
      else this.display();
    });
  }
  // Obsidian 1.11 and 1.12 still call display().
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
type Row = {
  id?: string;
  name: string;
  desc: string;
  render: (setting: Setting) => void;
};
type Section = { type: "group"; heading: string; items: Row[] };

// Reuse the same controls and persistence callbacks in /settings and older hosts.
function settings(plugin: TerminalPlugin, el: HTMLElement) {
  el.empty();
  for (const group of sections(plugin, () => settings(plugin, el))) {
    new Setting(el).setName(group.heading).setHeading();
    for (const item of group.items)
      item.render(new Setting(el).setName(item.name).setDesc(item.desc));
  }
}

function sections(plugin: TerminalPlugin, redraw: () => void): Section[] {
  const groups: Section[] = [];
  const heading = (name: string) => {
    groups.push({ type: "group", heading: name, items: [] });
  };
  const row = (name: string, render: Row["render"], desc = "", id?: string) => {
    groups[groups.length - 1].items.push({ name, desc, render, id });
  };
  const s = plugin.local,
    app = plugin.app;
  const refresh = () => {
    plugin.save();
    redraw();
  };
  const text = (
    name: string,
    value: string,
    save: (v: string) => void,
    desc = "",
  ) =>
    row(
      name,
      (r) => {
        r.addText((t) =>
          t.setValue(value).onChange((v) => {
            save(v.trim());
            plugin.save();
          }),
        );
      },
      desc,
    );
  const toggle = (
    name: string,
    value: boolean,
    save: (v: boolean) => void,
    desc = "",
  ) =>
    row(
      name,
      (r) => {
        r.addToggle((t) =>
          t.setValue(value).onChange((v) => {
            save(v);
            plugin.save();
          }),
        );
      },
      desc,
    );
  function pick(
    name: string,
    value: string,
    save: (v: string) => void,
    folder = false,
    extra?: Row["render"],
    id?: string,
  ) {
    row(
      name,
      (r) => {
        r.setDesc(value || "None");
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
        extra?.(r);
      },
      "",
      id,
    );
  }
  heading("Models");
  function select(
    name: string,
    current: string,
    save: (id: string) => void,
    optional = false,
  ) {
    row(name, (r) => {
      r.addDropdown((d) => {
        if (optional) d.addOption("", "Use chat model");
        for (const p of s.profiles) d.addOption(p.id, destination(p));
        d.setValue(current).onChange((id) => {
          save(id);
          refresh();
        });
      });
    });
  }
  select("Chat profile", s.chat, (id) => (s.chat = id));
  select("Daily profile", s.daily, (id) => (s.daily = id), true);
  let service: Service = "Codex";
  row("New profile", (r) => {
    r.addDropdown((d) => {
      for (const name of services) d.addOption(name, name);
      d.onChange((v) => (service = v as Service));
    }).addButton((b) =>
      b.setButtonText("Add").onClick(() => {
        const p = profile(service);
        s.profiles.push(p);
        s.chat = p.id;
        refresh();
      }),
    );
  });
  const current = plugin.chat();
  text("Profile name", current.name, (v) => (current.name = v));
  let draft = current.endpoint;
  const custom = ["Ollama", "OpenAI-compatible"].includes(current.service);
  if (custom) {
    row(
      "Base URL",
      (r) => {
        r.addText((t) =>
          t.setValue(current.endpoint).onChange((v) => {
            draft = v.trim();
          }),
        ).addButton((b) =>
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
      },
      "Use HTTPS or loopback HTTP. Save the URL before the key. Changing it disconnects the saved key.",
    );
  }
  if (current.service === "Codex")
    row("Existing CLI login", (r) => {
      r.setDesc(
        "Run codex login. Requires file-based credentials and codex on PATH.",
      );
    });
  else {
    let secret = "";
    row(
      "API key",
      (r) => {
        r.addText((t) => {
          t.inputEl.type = "password";
          t.inputEl.autocomplete = "off";
          t.onChange((v) => (secret = v.trim()));
        }).addButton((b) =>
          b.setButtonText("Save key").onClick(() => {
            if (custom && (draft !== current.endpoint || !validBase(draft))) {
              new Notice("Save the base URL first.");
              return;
            }
            app.secretStorage.setSecret(plugin.secretId(current), secret);
            refresh();
          }),
        );
      },
      "Stored in SecretStorage. Save empty to clear.",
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
    (r) => {
      r.addButton((b) =>
        b
          .setButtonText("Manage")
          .onClick(() => new ModelCommands(plugin).open()),
      );
    },
    "Save slash prompts for the selected profile and model.",
  );
  if (s.profiles.length > 1)
    row("Remove selected profile", (r) => {
      r.addButton((b) =>
        b.setButtonText("Remove").onClick(() => {
          removeProfile(s, current);
          refresh();
        }),
      );
    });
  heading("Permissions for this vault");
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
  heading("Daily workflow");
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
  pick(
    "Work log",
    s.external || s.log,
    (v) => {
      s.log = v;
      s.external = "";
    },
    false,
    (r) => {
      r.addButton((b) =>
        b.setButtonText("External file").onClick(() => {
          const input = createEl("input");
          input.type = "file";
          input.accept = ".md";
          input.onchange = () => {
            const file = input.files?.[0];
            if (!file) return;
            const path =
              webUtils?.getPathForFile(file) ??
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
    },
  );
  text("Log heading format", s.logFormat, (v) => (s.logFormat = v));
  pick("Workflow instructions", s.workflow, (v) => (s.workflow = v));
  for (const [index, file] of s.extra.entries())
    pick(
      "Additional context",
      file,
      (v) =>
        (s.extra = [
          ...new Set(s.extra.map((f) => (f === file ? v : f)).filter(Boolean)),
        ]),
      false,
      undefined,
      "context-" + index,
    );
  pick("Add source", "", (v) => {
    if (v && !s.extra.includes(v)) s.extra.push(v);
  });
  if (s.helper)
    row("Trusted local context", (r) => {
      if (s.helper)
        r.setDesc(s.helper.path + " · SHA-256 " + s.helper.sha256.slice(0, 12));
    });
  toggle(
    "Apply safe additions automatically",
    s.auto,
    (v) => (s.auto = v),
    "Only /today. Replacements and deletions require review.",
  );
  toggle("Show diff after automatic updates", s.show, (v) => (s.show = v));
  heading("Appearance");
  const a = plugin.look;
  row(
    "ASCII welcome",
    (r) => {
      r.addToggle((c) =>
        c.setValue(a.welcome).onChange((value) => {
          a.welcome = value;
          plugin.style();
        }),
      );
    },
    "Show PROMPT and command shortcuts in new chats.",
  );
  row("Font size", (r) => {
    r.addSlider((c) => {
      const legacy = !requireApiVersion("1.13.0");
      if (legacy) c.sliderEl.title = String(a.size);
      c.setLimits(10, 24, 1)
        .setValue(a.size)
        .onChange((v) => {
          if (legacy) c.sliderEl.title = String(v);
          a.size = v;
          plugin.style();
        });
    });
  });
  row("Compact", (r) => {
    r.addToggle((c) =>
      c.setValue(a.compact).onChange((v) => {
        a.compact = v;
        plugin.style();
      }),
    );
  });
  row("Accent", (r) => {
    r.addColorPicker((c) =>
      c
        .setValue(a.accent || (app.isDarkMode() ? "#77baff" : "#1461b8"))
        .onChange((v) => {
          a.accent = v;
          plugin.style();
        }),
    ).addButton((b) =>
      b.setButtonText("Default blue").onClick(() => {
        a.accent = "";
        plugin.style();
        refresh();
      }),
    );
  });
  row(
    "Local conversations",
    (r) => {
      r.addButton((b) => {
        if (requireApiVersion("1.13.0")) b.setDestructive();
        else b.buttonEl.addClass("mod-warning");
        b.setButtonText("Delete all").onClick(() => {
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
        });
      });
    },
    "Delete stored transcripts on this device.",
  );
  return groups;
}
