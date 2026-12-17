import { button } from "./render";

// Keep editing focus in the textarea. Only options participate in navigation.
export class Suggestions {
  private items: HTMLButtonElement[] = [];
  private index = 0;
  constructor(
    private el: HTMLElement,
    private input: HTMLTextAreaElement,
  ) {
    el.id = "pt-suggestions-" + crypto.randomUUID();
    el.setAttribute("role", "listbox");
    el.setAttribute("aria-label", "Suggestions");
    input.setAttribute("aria-controls", el.id);
    input.setAttribute("aria-autocomplete", "list");
  }
  get open() {
    return this.items.length > 0;
  }
  clear() {
    this.el.empty();
    this.input.removeAttribute("aria-activedescendant");
    this.items = [];
    this.index = 0;
    this.el.scrollTop = 0;
  }
  group(label: string) {
    const group = this.el.createDiv({
      cls: "pt-group",
      attr: { role: "group", "aria-label": label },
    });
    group.createDiv({
      cls: "pt-group-label",
      text: label,
      attr: { "aria-hidden": "true" },
    });
    return group;
  }
  add(label: string, choose: () => void, group = this.el) {
    const item = button(group, label, choose);
    item.id = this.el.id + "-" + this.items.length;
    item.tabIndex = -1;
    item.setAttribute("role", "option");
    item.setAttribute("aria-selected", "false");
    item.onmousedown = (e) => e.preventDefault();
    this.items.push(item);
    if (this.items.length === 1) this.select(0);
    return item;
  }
  private select(index: number) {
    this.items[this.index].setAttribute("aria-selected", "false");
    this.index = (index + this.items.length) % this.items.length;
    const item = this.items[this.index];
    item.setAttribute("aria-selected", "true");
    this.input.setAttribute("aria-activedescendant", item.id);
    const box = this.el.getBoundingClientRect(),
      row = item.getBoundingClientRect();
    if (this.index === 0) this.el.scrollTop = 0;
    else if (row.bottom > box.bottom)
      this.el.scrollTop += row.bottom - box.bottom;
    else if (row.top < box.top) this.el.scrollTop += row.top - box.top;
  }
  handle(e: KeyboardEvent) {
    const item = this.items[this.index];
    if (!item || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return false;
    const key = e.key;
    if (!["ArrowDown", "ArrowUp", "Tab", "Enter"].includes(key)) return false;
    if (key === "Enter" && item.dataset.command === this.input.value)
      return false;
    e.preventDefault();
    e.stopPropagation();
    if (key === "ArrowDown" || key === "ArrowUp")
      this.select(this.index + (key === "ArrowDown" ? 1 : -1));
    else item.click();
    return true;
  }
}
