import { Modal, type App } from "obsidian";
import MarkdownIt from "markdown-it";
import { changes, type Change } from "./workflow";
const markdown = new MarkdownIt({ html: false, breaks: true }).disable("image");
export function render(app: App, el: HTMLElement, text: string) {
  // Parse inert Markdown. No HTML, images, embed loaders or plugin processors.
  const html = markdown.render(
    text.replace(
      /!?\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g,
      (_: string, path: string, label?: string) =>
        "[" + (label || path) + "](note:" + encodeURIComponent(path) + ")",
    ),
  );
  const body = new DOMParser().parseFromString(html, "text/html").body;
  for (const a of Array.from(body.querySelectorAll("a"))) {
    const url = a.getAttribute("href") || "";
    if (/^https?:\/\//i.test(url)) {
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      continue;
    }
    a.removeAttribute("href");
    if (/^[a-z]+:/i.test(url) && !url.startsWith("note:")) continue;
    a.tabIndex = 0;
    a.addClass("internal-link");
    const click = async () => {
      try {
        await app.workspace.openLinkText(
          decodeURIComponent(url.replace(/^note:/, "")),
          "",
        );
      } catch {
        // Leave malformed or unavailable note links inert.
        return;
      }
    };
    a.onclick = () => void click();
    a.onkeydown = (e) => {
      if (e.key === "Enter") void click();
    };
  }
  el.replaceChildren(...Array.from(body.childNodes));
}
export function button(
  el: HTMLElement,
  label: string,
  action: () => void,
  title = label,
) {
  const b = el.createEl("button", {
    text: label,
    attr: { title, "aria-label": title },
  });
  b.onclick = action;
  return b;
}
export function confirmAction(app: App, message: string, action: string) {
  return new Promise<boolean>((resolve) => {
    const modal = new Modal(app);
    modal.setTitle("Prompt Terminal");
    modal.contentEl.createEl("p", { text: message });
    button(modal.contentEl, "Cancel", () => modal.close());
    button(modal.contentEl, action, () => {
      resolve(true);
      modal.close();
    }).addClass("mod-cta");
    modal.onClose = () => resolve(false);
    modal.open();
  });
}
export function review(app: App, group: Change[], apply?: () => void) {
  const modal = new Modal(app);
  modal.setTitle(
    group.length === 1
      ? group[0].path
      : "Review edits to " + group.length + " notes",
  );
  for (const change of group) {
    if (group.length > 1) modal.contentEl.createEl("h4", { text: change.path });
    const pre = modal.contentEl.createEl("pre", { cls: "pt-diff" });
    const parts = changes(change);
    for (const [index, part] of parts.entries()) {
      let text = part.value;
      if (group.length > 1 && !part.added && !part.removed) {
        const lines = text.split("\n");
        if (lines.length > 6) {
          const head = index > 0 ? lines.slice(0, 2) : [];
          const tail = index < parts.length - 1 ? lines.slice(-3) : [];
          text = [...head, "…", ...tail].join("\n");
        }
      }
      if (index < parts.length - 1 && !text.endsWith("\n")) text += "\n";
      pre.createSpan({
        cls: part.added ? "pt-add" : part.removed ? "pt-del" : "",
        text: text.replace(
          /^.+/gm,
          (line) => (part.added ? "+ " : part.removed ? "- " : "  ") + line,
        ),
      });
    }
  }
  button(modal.contentEl, "Close", () => modal.close());
  if (apply)
    button(
      modal.contentEl,
      group.length === 1
        ? "Apply changes"
        : "Apply all " + group.length + " changes",
      () => {
        modal.close();
        apply();
      },
    ).addClass("mod-cta");
  modal.open();
}
