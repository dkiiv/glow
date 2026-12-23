/* glow.4xavior.com — client-side only.
   Paste Markdown into the pane: it renders in place, glow-style.
   The textarea sits behind the render (same box, same type); the
   Copy button copies the raw Markdown, exactly as pasted/edited.
   No fetch, no storage, no server. */

"use strict";

const editor = document.getElementById("editor");
const glow = document.getElementById("glow");
const stage = document.getElementById("stage");
const statusEl = document.getElementById("status");
const copyBtn = document.getElementById("copyBtn");
const clearBtn = document.getElementById("clearBtn");

/* ---------------- Markdown -> HTML (glow-styled, DOM-safe) ----------------
   LINE-FAITHFUL by design: the render is one .rl div per source line,
   zero margins, pre-wrap, same font/padding as the textarea behind it.
   Block elements with margins, joined paragraphs, or dropped fence
   lines shift every following line off the caret — so there are none.

   Markup characters (** ` # []() > -) are kept, dimmed, rather than
   removed. Removing them shortens the rendered line vs the source,
   so the render wraps on different lines than the editor does and
   the caret drifts by a growing, non-static amount. Keeping every
   character makes both layers wrap identically. */

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function dim(s) {
  return '<span class="mark">' + escapeHtml(s) + "</span>";
}

function safeUrl(url) {
  const u = (url || "").trim();
  if (!u) return null;
  if (/^(https?:\/\/|mailto:|#|\/|\.\.?\/)/i.test(u)) return u;
  if (/^www\./i.test(u)) return "https://" + u;
  return null; // javascript:, data:, vbscript:, ... -> plain text
}

function parseInline(text) {
  let out = "";
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    // Code span: backticks kept (dimmed), content styled.
    if (c === "`") {
      const run = /^`+/.exec(text.slice(i))[0];
      const close = text.indexOf(run, i + run.length);
      if (close !== -1) {
        out += dim(run) + "<code>" + escapeHtml(text.slice(i + run.length, close)) + "</code>" + dim(run);
        i = close + run.length;
        continue;
      }
    }
    // Image: ![alt](url) — every character kept; alt and URL styled.
    if (c === "!" && text[i + 1] === "[") {
      const m = /^!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/.exec(text.slice(i));
      if (m) {
        const url = safeUrl(m[2]);
        out += dim("![") + '<span class="md-image">' + escapeHtml(m[1] || "image") + "</span>" +
               dim("](") + (url ? '<a href="' + escapeHtml(url) + '">' + escapeHtml(m[2]) + "</a>"
                                : escapeHtml(m[2])) + dim(")");
        i += m[0].length;
        continue;
      }
    }
    // Link: [text](url) — brackets/parens kept (dimmed).
    if (c === "[") {
      const m = /^\[([^\]]+)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/.exec(text.slice(i));
      if (m) {
        const url = safeUrl(m[2]);
        out += dim("[") + parseInline(m[1]) + dim("](") +
               (url ? '<a href="' + escapeHtml(url) + '">' + escapeHtml(m[2]) + "</a>"
                    : escapeHtml(m[2])) + dim(")");
        i += m[0].length;
        continue;
      }
    }
    // Bold: **text** / __text__ — delimiters kept (dimmed).
    if ((c === "*" && text[i + 1] === "*") || (c === "_" && text[i + 1] === "_")) {
      const d = c + c;
      const close = text.indexOf(d, i + 2);
      if (close > i + 2) {
        out += dim(d) + "<strong>" + parseInline(text.slice(i + 2, close)) + "</strong>" + dim(d);
        i = close + 2;
        continue;
      }
    }
    // Strikethrough: ~~text~~
    if (c === "~" && text[i + 1] === "~") {
      const close = text.indexOf("~~", i + 2);
      if (close > i + 2) {
        out += dim("~~") + "<del>" + parseInline(text.slice(i + 2, close)) + "</del>" + dim("~~");
        i = close + 2;
        continue;
      }
    }
    // Italic: *text* / _text_ (underscores only at word boundaries)
    if (c === "*" || (c === "_" && (i === 0 || !/[\w]/.test(text[i - 1])))) {
      const close = text.indexOf(c, i + 1);
      if (close > i + 1 && text[close - 1] !== " " &&
          (c === "*" || !/[\w]/.test(text[close + 1] || ""))) {
        out += dim(c) + "<em>" + parseInline(text.slice(i + 1, close)) + "</em>" + dim(c);
        i = close + 1;
        continue;
      }
    }
    // Autolink: <https://...> — angle brackets kept (dimmed).
    if (c === "<") {
      const m = /^<([a-z][a-z0-9+.-]*:[^>\s]*)>/.exec(text.slice(i));
      if (m && safeUrl(m[1])) {
        out += dim("<") + '<a href="' + escapeHtml(m[1]) + '">' + escapeHtml(m[1]) + "</a>" + dim(">");
        i += m[0].length;
        continue;
      }
    }
    if (/^https?:\/\//.test(text.slice(i)) || /^www\./.test(text.slice(i))) {
      const m = /^(https?:\/\/\S+|www\.\S+)/.exec(text.slice(i));
      if (m) {
        let url = m[0];
        const trail = /[.,;:!?)\]}"'’”]+$/.exec(url);
        let suffix = "";
        if (trail) { suffix = trail[0]; url = url.slice(0, -suffix.length); }
        const href = safeUrl(url);
        out += href ? '<a href="' + escapeHtml(href) + '">' + escapeHtml(url) + "</a>" : escapeHtml(url);
        out += escapeHtml(suffix);
        i += m[0].length;
        continue;
      }
    }
    out += escapeHtml(c);
    i++;
  }
  return out;
}

function plainText(s) {
  return s.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
          .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
          .replace(/[*_`~]+/g, "").replace(/<[^>]+>/g, "").trim();
}

function splitRow(line) {
  let t = line.trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|") && !t.endsWith("\\|")) t = t.slice(0, -1);
  return t.split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, "|"));
}

function rl(cls, inner) {
  // One rendered line. Empty lines still need a line box: &nbsp;.
  return '<div class="rl' + (cls ? " " + cls : "") + '">' +
         (inner === "" ? "&nbsp;" : inner) + "</div>";
}

const ITEM_RE = /^(\s*)([-*+]|\d+[.)])(\s+)(.*)$/;
const FENCE_RE = /^(\`\`\`+|~~~+)\s*([^\s]*)\s*$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

function isTableStart(lines, i) {
  return lines[i].includes("|") && i + 1 < lines.length &&
         TABLE_SEP_RE.test(lines[i + 1]) && lines[i + 1].includes("-");
}

// Table: ASCII columns, one .rl per source line. The first two
// columns are aligned to a CAPPED width (24 chars): padding every
// row to the longest cell would stretch short rows by ~50 chars
// and drag the caret off. Prose columns stay unpadded, markup is
// stripped (absorbed by the padding). Header bold/green, separator
// dimmed, rows tinted.
function renderTable(lines, start) {
  const header = splitRow(lines[start]);
  let i = start + 2;
  const rows = [];
  while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
    rows.push(splitRow(lines[i]));
    i++;
  }
  const width = header.slice(0, 2).map((_, ci) =>
    Math.min(24, Math.max(plainText(header[ci]).length,
                          ...rows.map(r => plainText(r[ci] || "").length))));
  const fmt = cells => "| " +
    cells.slice(0, 2).map((c, ci) => plainText(c || "").padEnd(width[ci], " ")).join(" | ") +
    cells.slice(2).reduce((acc, c) => acc + " | " + plainText(c || ""), "") + " |";
  let html = rl("th", escapeHtml(fmt(header)));
  html += rl("sep", escapeHtml("| " +
    width.map(w => "-".repeat(w)).join(" | ") +
    " | " + header.slice(2).map(() => "---").join(" | ") + " |"));
  for (const r of rows) html += rl("trow", escapeHtml(fmt(r)));
  return { html, next: i };
}

function renderLines(lines) {
  let html = "";
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Fenced code: fence lines kept (dimmed), body lines code-styled.
    if (FENCE_RE.test(line)) {
      html += rl("fence", escapeHtml(line));
      i++;
      while (i < lines.length && !FENCE_RE.test(lines[i])) {
        html += rl("code", escapeHtml(lines[i]));
        i++;
      }
      if (i < lines.length) { html += rl("fence", escapeHtml(lines[i])); i++; }
      continue;
    }

    // Table.
    if (isTableStart(lines, i)) {
      const t = renderTable(lines, i);
      html += t.html;
      i = t.next;
      continue;
    }

    // ATX heading: colour/weight only, same font size. The #'s and
    // their spacing are kept (dimmed) so the line wraps identically.
    const h = /^(\s*)(#{1,6})(\s+)(.*)$/.exec(line);
    if (h) { html += rl("h" + h[2].length, escapeHtml(h[1]) + dim(h[2] + h[3]) + parseInline(h[4])); i++; continue; }

    // List item: marker kept (dimmed), indent and separator preserved.
    const item = ITEM_RE.exec(line);
    if (item) {
      const [, indent, marker, sep, rest] = item;
      let body = rest;
      let prefix = "";
      const task = /^\[([ xX])\](\s+)(.*)$/.exec(rest);
      if (task) {
        const done = task[1].toLowerCase() === "x";
        prefix = '<span class="' + (done ? "task-done" : "task-todo") + '">' +
                 (done ? "[x]" : "[ ]") + "</span>" + escapeHtml(task[2]);
        body = task[3];
      }
      html += rl("", escapeHtml(indent) + dim(marker) + escapeHtml(sep) + prefix + parseInline(body));
      i++;
      continue;
    }

    // Blockquote: the leading >'s kept (dimmed), line muted.
    const quote = /^(\s*)((?:>\s?)+)(.*)$/.exec(line);
    if (quote) {
      html += rl("quote", escapeHtml(quote[1]) + dim(quote[2]) + parseInline(quote[3]));
      i++;
      continue;
    }

    // Horizontal rule: keep the literal, dimmed.
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      html += rl("hr", escapeHtml(line));
      i++;
      continue;
    }

    // Setext heading: text line styled, underline kept (dimmed).
    if (line.trim() && i + 1 < lines.length && /^(=+|-+)\s*$/.test(lines[i + 1])) {
      html += rl(lines[i + 1][0] === "=" ? "h1" : "h2", parseInline(line.trim()));
      html += rl("sep", escapeHtml(lines[i + 1]));
      i += 2;
      continue;
    }

    // Any other line — blank or paragraph text — verbatim, one .rl.
    html += rl("", line.trim() ? parseInline(line) : "");
    i++;
  }
  return html;
}

function renderMarkdown(md) {
  if (!md.trim()) return "";
  return renderLines(md.replace(/\r\n?/g, "\n").split("\n"));
}

/* ---------------- editor <-> render wiring ---------------- */

function render() {
  const value = editor.value;
  glow.innerHTML = renderMarkdown(value);
  stage.classList.toggle("empty", !value.trim());
  // The render can still be taller than the source (e.g. a very long
  // unbreakable word). Pad the editor's bottom so its scroll range
  // reaches the bottom of the render without moving a source line.
  editor.style.paddingBottom = "";
  if (glow.scrollHeight > editor.scrollHeight) {
    const basePad = parseFloat(getComputedStyle(editor).paddingBottom) || 0;
    editor.style.paddingBottom = (glow.scrollHeight - editor.scrollHeight + basePad) + "px";
  }
  glow.scrollTop = editor.scrollTop;
}

function setStatus(msg) { statusEl.textContent = msg; }

editor.addEventListener("input", render);
editor.addEventListener("scroll", () => { glow.scrollTop = editor.scrollTop; });
window.addEventListener("resize", render); // re-wrap, keep the layers in step
// Keep the front layer glued to the back layer every frame, however
// the editor was scrolled (wheel, keys, scrollbar, programmatic).
(function syncScroll() {
  if (glow.scrollTop !== editor.scrollTop) glow.scrollTop = editor.scrollTop;
  requestAnimationFrame(syncScroll);
})();
editor.addEventListener("focus", () => {
  stage.classList.add("editing");
  setStatus(editor.value.trim() ? "editing — raw text is behind this render · Esc to view"
                                : "editing — paste, or just start typing");
});
editor.addEventListener("blur", () => {
  stage.classList.remove("editing");
  setStatus(editor.value.trim() ? "click to edit · Copy copies the raw Markdown"
                                : "ready — paste a README");
});

editor.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.preventDefault(); editor.blur(); return; }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); return; }
  if (e.key === "Tab") { // Tab edits instead of stealing focus
    e.preventDefault();
    editor.setRangeText("  ", editor.selectionStart, editor.selectionEnd, "end");
    render();
  }
});

stage.addEventListener("mousedown", () => {
  if (document.activeElement !== editor) editor.focus();
});

// Paste anywhere: if the editor isn't focused, route the clipboard into it.
document.addEventListener("paste", (e) => {
  if (e.target === editor) return; // normal path -> 'input' event
  const text = (e.clipboardData || window.clipboardData).getData("text");
  if (!text) return;
  e.preventDefault();
  editor.focus();
  editor.setRangeText(text, editor.selectionStart, editor.selectionEnd, "end");
  render();
});

// Drop a .md file: read it in the browser only, never upload it.
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", async (e) => {
  e.preventDefault();
  const file = e.dataTransfer && [...e.dataTransfer.files].find(f =>
    /\.md(own)?$/i.test(f.name) || f.type === "text/markdown" || f.type === "text/plain");
  if (!file) return;
  editor.value = await file.text();
  render();
  editor.focus();
  setStatus("loaded " + file.name + " — client-side only");
});

async function copyRaw() {
  const text = editor.value;
  if (!text) { setStatus("nothing to copy — paste a README first"); return; }
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch (_) {
    editor.focus();
    editor.select();
    try { ok = document.execCommand("copy"); } catch (_) { ok = false; }
    editor.setSelectionRange(text.length, text.length);
  }
  copyBtn.textContent = ok ? "Copied ✓" : "Copy failed";
  copyBtn.classList.toggle("copied", ok);
  setStatus(ok ? "copied raw Markdown (" + text.length + " chars) — #'s and |'s intact"
               : "copy failed — select the text manually");
  setTimeout(() => { copyBtn.textContent = "Copy"; copyBtn.classList.remove("copied"); }, 1600);
  editor.focus();
}

copyBtn.addEventListener("click", copyRaw);
clearBtn.addEventListener("click", () => {
  editor.value = "";
  render();
  editor.focus();
});

render();
editor.focus();
