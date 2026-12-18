import { button } from "./render";

// Keep native selection, IME, undo and paste. The block follows the same
// wrapped text without taking space in the editable control.
export function composer(el: HTMLElement, send: () => void) {
  const line = el.createDiv("pt-line");
  line.createSpan({
    cls: "pt-sigil",
    text: "❯",
    attr: { "aria-hidden": "true" },
  });
  const field = line.createDiv("pt-field");
  const input = field.createEl("textarea", {
    attr: {
      rows: "1",
      "aria-label": "Prompt",
      "aria-description":
        "Enter sends. Shift+Enter inserts a line. Type slash for commands.",
      spellcheck: "false",
      autocapitalize: "off",
      autocorrect: "off",
    },
  });
  const mirror = field.createDiv({
    cls: "pt-mirror",
    attr: { "aria-hidden": "true" },
  });
  const doc = mirror.ownerDocument;
  const before = mirror.appendChild(doc.createTextNode(""));
  mirror.createSpan("pt-cursor");
  const after = mirror.appendChild(doc.createTextNode(""));
  let composing = false;
  const sync = () => {
    const pos = input.selectionStart;
    before.data = input.value.slice(0, pos);
    after.data = input.value.slice(pos);
    mirror.style.transform = "translateY(" + -input.scrollTop + "px)";
    field.toggleClass("pt-block", !composing && pos === input.selectionEnd);
  };
  input.addEventListener("compositionstart", () => {
    composing = true;
    sync();
  });
  input.addEventListener("compositionend", () => {
    composing = false;
    sync();
  });
  for (const event of [
    "input",
    "selectionchange",
    "scroll",
    "focus",
    "keyup",
    "click",
  ])
    input.addEventListener(event, sync);
  line.onclick = (e) => {
    if (e.target === line || e.target === line.firstChild) input.focus();
  };
  button(line, "↵", send, "Send (Enter)").addClass("pt-send");
  sync();
  return { input, sync };
}
