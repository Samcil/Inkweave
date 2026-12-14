// The caret selects the preceding printed character. Keep this mapping only
// while the string and glyph boundaries still agree. Free typing invalidates it.
export function alternatives(
  parent: HTMLElement,
  field: HTMLTextAreaElement,
  edit: () => void,
) {
  const row = parent.createDiv("iw-alternatives");
  let choices: string[][] = [];
  function display() {
    row.replaceChildren();
    if (!choices.length || field.selectionEnd - field.selectionStart > 1)
      return;
    const at = Math.max(0, field.selectionEnd - 1);
    const current = field.value[at];
    if (!current || /\s/.test(current)) return;
    const index = field.value.slice(0, at).replace(/\s/g, "").length;
    const options = choices[index];
    if (!options?.length) return;
    row.append("Replace “" + current + "” with");
    for (const c of options.filter((c) => c !== current).slice(0, 3)) {
      const b = row.createEl("button", {
        text: c,
        attr: { type: "button", "aria-label": "Use " + c },
      });
      b.onpointerdown = (e) => e.preventDefault();
      b.onclick = () => {
        field.setRangeText(c, at, at + 1, "end");
        edit();
        display();
      };
    }
  }
  field.addEventListener("click", display);
  field.addEventListener("keyup", display);
  field.addEventListener("select", display);
  return (options: string[][] = []) => {
    choices = options;
    row.replaceChildren();
  };
}
