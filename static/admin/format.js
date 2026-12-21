import {
  Schema, EditorState, EditorView, Fragment, Slice, baseKeymap, keymap, history,
  splitBlockKeepMarks, toggleMark, undo, redo,
} from "./writer.js?v=20261221-admin-2";

const sizes = [14, 16, 18, 20, 24, 28, 32];
const colors = { red: "红色", orange: "橙色", green: "绿色", blue: "蓝色", purple: "紫色", gray: "灰色" };
const styles = { bold: ["加粗", "B"], italic: ["斜体", "I"], underline: ["下划线", "U"], strike: ["删除线", "S"] };
const tokens = new Set([...Object.keys(styles), ...sizes.map(n => "s" + n), ...Object.keys(colors)]);
const inline = /\{\{< fmt ([a-z0-9 ]+) >\}\}(.+?)\{\{< fmt end >\}\}/g;
const aligned = /^\{\{< align (left|center|right) >\}\}(.*)\{\{< align end >\}\}$/;

function alignmentButton(key, label, x) {
  return `<button type="button" data-align="${key}" title="${label}" aria-label="${label}">
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <path d="M1 3h16M${x} 7h10M1 11h16M${x} 15h10"/>
    </svg></button>`;
}

export const formattingToolbar = `
  <div class="format-tools" role="group" aria-label="文字排版">
    <select aria-label="字号" title="字号" data-mark="size">
      <option value="">默认字号</option>
      ${sizes.map(n => `<option value="s${n}">${n} px</option>`).join("")}
    </select>
    <select aria-label="字体颜色" title="字体颜色" data-mark="color">
      <option value="">字体颜色</option>
      ${Object.entries(colors).map(([key, label]) => `<option value="${key}" class="fmt-${key}">${label}</option>`).join("")}
    </select>
    ${Object.entries(styles).map(([key, [label, text]]) => `
      <button type="button" class="fmt-${key}" data-mark="${key}" aria-label="${label}" title="${label}">${text}</button>`).join("")}
    ${alignmentButton("left", "左对齐", 1)}
    ${alignmentButton("center", "居中对齐", 4)}
    ${alignmentButton("right", "右对齐", 7)}
    <button type="button" data-painter aria-pressed="false" title="格式刷" aria-label="格式刷">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
        <rect x="2" y="3" width="16" height="7" rx="2"/><path d="M18 6.5h3v6L11 15v2"/><rect x="9" y="17" width="4" height="5" rx="1"/>
      </svg>
    </button>
    <button type="button" data-clear-format title="清除格式" aria-label="清除格式">Tₓ</button>
    <span class="painter-hint" role="status" hidden>选中目标文字套用格式，按 Esc 或再点格式刷取消</span>
  </div>`;

// Keep Markdown as plain text and model only the additional formatting.
// Each paragraph corresponds to one source line, including blank lines.
const marks = {};
for (const key of Object.keys(styles)) {
  marks[key] = {
    parseDOM: [{ tag: "span.fmt-" + key }],
    toDOM: () => ["span", { class: "fmt-" + key }, 0],
  };
}
for (const key of ["size", "color"]) {
  const names = key === "size" ? sizes.map(n => "s" + n) : Object.keys(colors);
  marks[key] = {
    attrs: { value: {} },
    parseDOM: names.map(value => ({ tag: "span.fmt-" + value, attrs: { value } })),
    toDOM: mark => ["span", { class: "fmt-" + mark.attrs.value }, 0],
  };
}
const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: {
      attrs: { align: { default: "left" } },
      content: "text*",
      parseDOM: ["left", "center", "right"].map(align => ({ tag: "p.fmt-" + align, attrs: { align } })),
      toDOM: node => ["p", { class: "fmt-" + node.attrs.align }, 0],
    },
    text: {},
  },
  marks,
});

function parseLine(line) {
  const match = line.match(aligned);
  const value = match ? match[2] : line;
  const nodes = [];
  let offset = 0;
  for (const segment of value.matchAll(inline)) {
    const names = segment[1].split(" ");
    if (!names.every(name => tokens.has(name))) continue;
    if (segment.index > offset) nodes.push(schema.text(value.slice(offset, segment.index)));
    nodes.push(schema.text(segment[2], names.map(name => schema.marks[name]
      ? schema.mark(name)
      : schema.mark(colors[name] ? "color" : "size", { value: name }))));
    offset = segment.index + segment[0].length;
  }
  if (offset < value.length) nodes.push(schema.text(value.slice(offset)));
  return schema.node("paragraph", { align: match?.[1] || "left" }, nodes);
}

function serialize(doc) {
  const lines = [];
  doc.forEach(line => {
    let text = "";
    line.forEach(node => {
      const names = node.marks.map(mark => mark.attrs.value || mark.type.name);
      text += names.length ? `{{< fmt ${names.join(" ")} >}}${node.text}{{< fmt end >}}` : node.text;
    });
    lines.push(text && line.attrs.align !== "left"
      ? `{{< align ${line.attrs.align} >}}${text}{{< align end >}}` : text);
  });
  return lines.join("\n");
}

export function renderFormatted(value, renderText) {
  let html = "";
  let offset = 0;
  for (const segment of value.matchAll(inline)) {
    const names = segment[1].split(" ");
    if (!names.every(name => tokens.has(name))) continue;
    html += renderText(value.slice(offset, segment.index));
    html += `<span class="${names.map(name => "fmt-" + name).join(" ")}">${renderText(segment[2])}</span>`;
    offset = segment.index + segment[0].length;
  }
  return html + renderText(value.slice(offset));
}

export function alignedLine(line) {
  return line.match(aligned);
}

export function createWriter(host, toolbar, input) {
  const brush = toolbar.querySelector("[data-painter]");
  const hint = toolbar.querySelector(".painter-hint");
  let paint = null;
  function setPaint(value) {
    paint = value;
    brush.setAttribute("aria-pressed", String(!!value));
    host.classList.toggle("painting", !!value);
    hint.hidden = !value;
  }
  const plugins = [history(), keymap({
    "Mod-b": toggleMark(schema.marks.bold),
    "Mod-i": toggleMark(schema.marks.italic),
    "Mod-u": toggleMark(schema.marks.underline),
    "Mod-z": undo, "Mod-y": redo, "Shift-Mod-z": redo,
    Enter: splitBlockKeepMarks,
    "Shift-Enter": splitBlockKeepMarks,
  }), keymap(baseKeymap)];
  function stateFrom(text) {
    return EditorState.create({ plugins, doc: schema.node("doc", null, text.split(/\r?\n/).map(parseLine)) });
  }
  const view = new EditorView(host, {
    state: stateFrom(input.value),
    attributes: { role: "textbox", "aria-label": "Markdown 正文", "aria-multiline": "true", spellcheck: "false" },
    handlePaste(_view, event) {
      const text = event.clipboardData?.getData("text/plain");
      if (!text) return false;
      insertText(text);
      return true;
    },
    dispatchTransaction(tr) {
      if (paint && tr.docChanged) setPaint(null);
      view.updateState(view.state.apply(tr));
      syncToolbar();
      if (tr.docChanged) {
        input.value = serialize(view.state.doc);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    },
  });

  // Wait for the editor to receive the final DOM selection after dragging.
  function finishPaint() {
    const source = paint;
    if (!source) return;
    window.requestAnimationFrame(() => {
      if (source !== paint || view.isDestroyed) return;
      const { selection, tr, doc } = view.state;
      if (selection.empty || selection.eq(source.selection)) return;
      const { from, to } = selection;
      tr.removeMark(from, to);
      for (const mark of source.marks) tr.addMark(from, to, mark);
      doc.nodesBetween(from, to, (node, pos) => {
        if (node.isTextblock && node.attrs.align !== source.align) {
          tr.setNodeMarkup(pos, null, { align: source.align });
        }
      });
      setPaint(null);
      view.dispatch(tr);
    });
  }
  host.addEventListener("pointerup", finishPaint);
  host.addEventListener("keyup", finishPaint);
  host.addEventListener("keydown", event => {
    if (paint && event.key === "Escape") {
      event.preventDefault();
      setPaint(null);
    }
  });

  function insertText(text) {
    const lines = text.split(/\r?\n/).map(parseLine);
    view.dispatch(view.state.tr.replaceSelection(new Slice(Fragment.fromArray(lines), 1, 1)).scrollIntoView());
  }

  function syncToolbar() {
    const { selection, storedMarks, doc } = view.state;
    const start = selection.$from.depth ? selection.$from : doc.resolve(1);
    const active = storedMarks || start.marks();
    host.classList.toggle("empty", doc.childCount === 1 && !doc.textContent);
    for (const button of toolbar.querySelectorAll("button[data-mark]")) {
      const mark = schema.marks[button.dataset.mark];
      button.setAttribute("aria-pressed", String(selection.empty
        ? !!mark.isInSet(active) : doc.rangeHasMark(selection.from, selection.to, mark)));
    }
    for (const select of toolbar.querySelectorAll("select")) {
      const mark = schema.marks[select.dataset.mark];
      const current = selection.empty ? active : start.nodeAfter?.marks || [];
      select.value = mark.isInSet(current)?.attrs.value || "";
      if (select.dataset.mark === "color") select.className = select.value ? "fmt-" + select.value : "";
    }
    for (const button of toolbar.querySelectorAll("[data-align]")) {
      button.setAttribute("aria-pressed", String(button.dataset.align === start.parent.attrs.align));
    }
  }

  toolbar.addEventListener("mousedown", event => {
    if (event.target.closest("button")) event.preventDefault();
  });
  toolbar.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    const { state, dispatch } = view;
    const { from, to, empty } = state.selection;
    if (button === brush) {
      const { selection, doc, storedMarks } = state;
      const start = selection.$from.depth ? selection.$from : doc.resolve(1);
      setPaint(paint ? null : {
        marks: empty ? storedMarks || start.marks() : start.nodeAfter?.marks || [],
        align: start.parent.attrs.align,
        selection,
      });
      view.focus();
      return;
    }
    setPaint(null);
    if (button.dataset.mark) {
      toggleMark(schema.marks[button.dataset.mark])(state, dispatch);
    } else {
      const tr = state.tr;
      const clear = button.hasAttribute("data-clear-format");
      if (clear && !empty) tr.removeMark(from, to);
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isTextblock) return;
        if (clear && empty) tr.removeMark(pos + 1, pos + node.nodeSize - 1);
        tr.setNodeMarkup(pos, null, { align: button.dataset.align || "left" });
      });
      if (clear) tr.setStoredMarks([]);
      else if (empty && state.storedMarks) tr.setStoredMarks(state.storedMarks);
      dispatch(tr);
    }
    view.focus();
  });
  toolbar.addEventListener("change", event => {
    setPaint(null);
    const select = event.target;
    const { tr, selection } = view.state;
    const type = schema.marks[select.dataset.mark];
    const mark = select.value ? type.create({ value: select.value }) : null;
    if (selection.empty) {
      tr.removeStoredMark(type);
      if (mark) tr.addStoredMark(mark);
    } else {
      tr.removeMark(selection.from, selection.to, type);
      if (mark) tr.addMark(selection.from, selection.to, mark);
    }
    view.dispatch(tr);
    view.focus();
  });
  syncToolbar();
  return {
    focus: () => view.focus(),
    count: () => view.state.doc.textContent.replace(/\s/g, "").length,
    destroy: () => view.destroy(),
    cancelPaint() { setPaint(null); },
    reset() { setPaint(null); view.updateState(stateFrom(input.value)); syncToolbar(); },
    insertImage(markdown) {
      const { $from, $to } = view.state.selection;
      insertText(($from.parentOffset ? "\n\n" : "") + markdown + ($to.parentOffset < $to.parent.content.size ? "\n\n" : ""));
    },
  };
}
