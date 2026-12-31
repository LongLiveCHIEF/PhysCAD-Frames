// A list that is filtered by typing, with a picture for each choice if it has them. It stands in for a <select>, which is hidden but
// still holds the choices and the value: choosing here sets that and fires its "change". Loaded by the panel, before panel.js.

/** What is compared when filtering: "2 x 1" is found by "2x1", and "W8X31" by "w8x31". */
const plainText = (text) => text.toLowerCase().replaceAll("\u00d7", "x").replace(/[^a-z0-9./-]/g, "");
/** Those of the texts that have what was typed in them, as their places in the list: first those that start with it, or whose size does. */
function matching(texts, typed) {
  const wanted = plainText(typed);
  const rank = (text) => (text.startsWith(wanted) ? 0 : text.replace(/^[a-z]+/, "").startsWith(wanted) ? 1 : text.includes(wanted) ? 2 : 3);
  return texts.map((text, i) => [i, rank(plainText(text))]).filter(([, r]) => r < 3).sort((a, b) => a[1] - b[1] || a[0] - b[0]).map(([i]) => i);
}

/**
 * input: the box to type in  list: the <ul> that shows under its row  select: the <select> it stands in for
 * picture: optional, (value) -> a promise of the svg markup that shows what it is, or ""
 * Gives { refresh }: to be called when the select's choices or value were changed.
 */
function filterPicker({ input, list, select, picture }) {
  let shown = [], active = -1; // shown: the choices listed now, as { value, item }
  const isOpen = () => !list.hidden;
  const choices = () => [...select.options].filter((o) => !o.disabled);
  const current = () => choices().find((o) => o.value === select.value);
  function highlight(i) {
    active = i;
    shown.forEach(({ item }, k) => item.setAttribute("aria-selected", String(k === i)));
    if (shown[i]) {
      input.setAttribute("aria-activedescendant", shown[i].item.id);
      shown[i].item.scrollIntoView?.({ block: "nearest" });
    } else input.removeAttribute?.("aria-activedescendant");
  }
  function show(typed = "") {
    const all = choices(), found = typed ? matching(all.map((o) => o.text), typed) : all.map((_, i) => i);
    shown = found.map((n) => {
      const { value, text } = all[n], item = document.createElement("li"), label = document.createElement("span");
      item.id = `${list.id}-${n}`;
      item.setAttribute("role", "option");
      label.textContent = text;
      if (picture) {
        const frame = document.createElement("span");
        frame.className = "picture";
        picture(value).then((svg) => { frame.innerHTML = svg; }, () => {});
        item.append(frame);
      }
      item.append(label);
      item.addEventListener("pointerdown", (e) => e.preventDefault()); // the box keeps the focus
      item.addEventListener("click", () => pick(value));
      return { value, item };
    });
    if (shown.length) list.replaceChildren(...shown.map((s) => s.item));
    else {
      const none = document.createElement("li");
      none.className = "none";
      none.textContent = "Nothing matches";
      list.replaceChildren(none);
    }
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    highlight(typed ? (shown.length ? 0 : -1) : shown.findIndex((s) => s.value === current()?.value));
  }
  function close() {
    list.hidden = true;
    list.replaceChildren();
    shown = [];
    input.setAttribute("aria-expanded", "false");
    highlight(-1);
    input.value = current()?.text ?? "";
  }
  function pick(value) {
    const changed = value !== current()?.value;
    if (changed) select.value = value;
    close();
    if (changed) select.dispatchEvent(new Event("change"));
  }
  function open() { if (!isOpen()) { show(); input.select?.(); } }
  input.addEventListener("click", open);
  input.addEventListener("input", () => show(input.value));
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) {
      if (!isOpen()) open(); else if (shown.length) highlight(active < 0 ? (step > 0 ? 0 : shown.length - 1) : (active + step + shown.length) % shown.length);
    } else if (e.key === "Enter" && isOpen()) { if (shown[active]) pick(shown[active].value); }
    else if (e.key === "Escape" && isOpen()) { close(); e.stopPropagation(); }
    else return;
    e.preventDefault();
  });
  return {
    refresh() {
      const ask = [...select.options].find((o) => o.disabled);
      input.placeholder = ask?.text ?? "";
      close();
    },
  };
}
