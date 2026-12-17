import { button } from "./render";

const wordmark = String.raw`    ____  ____  ____  __  ______  ______
   / __ \/ __ \/ __ \/  |/  / __ \/_  __/
  / /_/ / /_/ / / / / /|_/ / /_/ / / /
 / ____/ _, _/ /_/ / /  / / ____/ / /
/_/   /_/ |_|\____/_/  /_/_/     /_/`;

export function welcome(feed: HTMLElement, insert: (cmd: string) => void) {
  const el = feed.createDiv("pt-welcome");
  const logo = el.createDiv({
    cls: "pt-logo",
    attr: { role: "img", "aria-label": "Prompt Terminal" },
  });
  logo.createEl("pre", {
    cls: "pt-art",
    text: wordmark,
    attr: { "aria-hidden": "true" },
  });
  logo.createDiv({
    cls: "pt-caption",
    text: "Terminal",
    attr: { "aria-hidden": "true" },
  });
  const actions = el.createDiv("pt-shortcuts");
  for (const [cmd, description] of [
    ["/today", "Daily note"],
    ["/commands", "Model commands"],
    ["/help", "All commands"],
  ]) {
    const action = button(
      actions,
      "",
      () => insert(cmd),
      cmd + " · " + description,
    );
    action.createSpan({ cls: "pt-command", text: cmd });
    action.createSpan({ text: description });
  }
}
