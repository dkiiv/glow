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

/* ---------------- Markdown -> HTML (glow-styled, DOM-safe) ---------------- */

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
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
    // Code span: `...` or ``...``
    if (c === "`") {
      const run = /^`+/.exec(text.slice(i))[0];
      const close = text.indexOf(run, i + run.length);
      if (close !== -1) {
        out += "<code>" + escapeHtml(text.slice(i + run.length, close)) + "</code>";
        i = close + run.length;
        continue;
      }
    }
    // Image: ![alt](url)
    if (c === "!" && text[i + 1] === "[") {
      const m = /^!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/.exec(text.slice(i));
      if (m) {
        const url = safeUrl(m[2]);
        out += '<span class="md-image">🖼 ' + escapeHtml(m[1] || "image") +
               (url ? ' <a href="' + escapeHtml(url) + '">' + escapeHtml(m[2]) + "</a>" : "") +
               "</span>";
        i += m[0].length;
        continue;
      }
    }
    // Link: [text](url)
    if (c === "[") {
      const m = /^\[([^\]]+)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/.exec(text.slice(i));
      if (m) {
        const url = safeUrl(m[2]);
        out += url ? '<a href="' + escapeHtml(url) + '">' + parseInline(m[1]) + "</a>"
                   : parseInline(m[1]);
        i += m[0].length;
        continue;
      }
    }
    // Bold: **text** / __text__
    if ((c === "*" && text[i + 1] === "*") || (c === "_" && text[i + 1] === "_")) {
      const d = c + c;
      const close = text.indexOf(d, i + 2);
      if (close > i + 2) {
        out += "<strong>" + parseInline(text.slice(i + 2, close)) + "</strong>";
        i = close + 2;
        continue;
      }
    }
    // Strikethrough: ~~text~~
    if (c === "~" && text[i + 1] === "~") {
      const close = text.indexOf("~~", i + 2);
      if (close > i + 2) {
        out += "<del>" + parseInline(text.slice(i + 2, close)) + "</del>";
        i = close + 2;
        continue;
      }
    }
    // Italic: *text* / _text_ (underscores only at word boundaries)
    if (c === "*" || (c === "_" && (i === 0 || !/[\w]/.test(text[i - 1])))) {
      const close = text.indexOf(c, i + 1);
      if (close > i + 1 && text[close - 1] !== " " &&
          (c === "*" || !/[\w]/.test(text[close + 1] || ""))) {
        out += "<em>" + parseInline(text.slice(i + 1, close)) + "</em>";
        i = close + 1;
        continue;
      }
    }
    // Autolink: <https://...> or bare https://...
    if (c === "<") {
      const m = /^<([a-z][a-z0-9+.-]*:[^>\s]*)>/.exec(text.slice(i));
      if (m && safeUrl(m[1])) {
        out += '<a href="' + escapeHtml(m[1]) + '">' + escapeHtml(m[1]) + "</a>";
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

const ITEM_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

function splitRow(line) {
  let t = line.trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|") && !t.endsWith("\\|")) t = t.slice(0, -1);
  return t.split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, "|"));
}

function parseTable(lines, start) {
  const header = splitRow(lines[start]);
  let i = start + 2;
  const rows = [];
  while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
    rows.push(splitRow(lines[i]));
    i++;
  }
  const cols = header.length;
  const width = header.map((_, ci) =>
    Math.max(plainText(header[ci]).length,
             ...rows.map(r => plainText(r[ci] || "").length)));
  const fmt = cells => cells.map((c, ci) => plainText(c || "").padEnd(width[ci], " ")).join(" | ");
  const out = '<pre class="md-table"><span class="th">' + escapeHtml(fmt(header)) + "</span>\n" +
              escapeHtml(width.map(w => "-".repeat(w)).join("-+-")) + "\n" +
              rows.map(r => escapeHtml(fmt(r))).join("\n") + "</pre>";
  return { html: out, next: i };
}

function parseList(lines, start, indent) {
  const tag = /^\d/.test(lines[start].match(ITEM_RE)[2]) ? "ol" : "ul";
  let html = "<" + tag + (tag === "ol" && /^\d/.test(lines[start].match(ITEM_RE)[2])
              ? ' start="' + parseInt(lines[start].match(ITEM_RE)[2], 10) + '"' : "") + ">";
  let i = start;
  while (i < lines.length) {
    const m = lines[i].match(ITEM_RE);
    if (!m) break;
    const ind = m[1].length;
    if (ind < indent) break;
    if (ind > indent) {
      const sub = parseList(lines, i, ind);
      html += sub.html;
      i = sub.next;
      continue;
    }
    let text = m[3];
    const task = /^[\[ ]\[([ xX])\]\s+(.*)$/.exec(text) || /^\[([ xX])\]\s+(.*)$/.exec(text);
    let prefix = "";
    if (task) {
      prefix = task[1].toLowerCase() === "x"
        ? '<span class="task-done">☑</span> ' : '<span class="task-todo">☐</span> ';
      text = task[2];
    }
    i++;
    // Nested list under this item, or indented continuation lines.
    let subHtml = "";
    while (i < lines.length && lines[i].trim() && lines[i].match(ITEM_RE) &&
           lines[i].match(ITEM_RE)[1].length > indent) {
      const sub = parseList(lines, i, lines[i].match(ITEM_RE)[1].length);
      subHtml += sub.html;
      i = sub.next;
    }
    let body = text;
    while (i < lines.length && lines[i].trim() && !lines[i].match(ITEM_RE) &&
           lines[i].match(/^\s/)) {
      body += " " + lines[i].trim();
      i++;
    }
    html += "<li>" + prefix + parseInline(body) + subHtml + "</li>";
  }
  html += "</" + tag + ">";
  return { html, next: i };
}

function parseBlocks(lines) {
  let html = "";
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    // Fenced code
    const fence = /^(\`\`\`+|~~~+)\s*([^\s]*)\s*$/.exec(line);
    if (fence) {
      const body = [];
      i++;
      while (i < lines.length && !/^(\`\`\`+|~~~+)\s*$/.test(lines[i])) { body.push(lines[i]); i++; }
      i++; // closing fence (or EOF)
      html += "<pre><code" + (fence[2] ? ' class="language-' + escapeHtml(fence[2]) + '"' : "") +
              ">" + escapeHtml(body.join("\n")) + "</code></pre>";
      continue;
    }
    // ATX heading
    const h = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) { html += "<h" + h[1].length + ">" + parseInline(h[2]) + "</h" + h[1].length + ">"; i++; continue; }
    // Setext heading
    if (i + 1 < lines.length && /^(=+|-+)\s*$/.test(lines[i + 1])) {
      const level = lines[i + 1][0] === "=" ? 1 : 2;
      html += "<h" + level + ">" + parseInline(line.trim()) + "</h" + level + ">";
      i += 2; continue;
    }
    // Horizontal rule
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { html += "<hr>"; i++; continue; }
    // Table
    if (line.includes("|") && i + 1 < lines.length &&
        /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(lines[i + 1]) &&
        lines[i + 1].includes("-")) {
      const t = parseTable(lines, i);
      html += t.html; i = t.next; continue;
    }
    // Blockquote (recursive)
    if (/^\s*>\s?/.test(line)) {
      const inner = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        inner.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      html += "<blockquote>" + parseBlocks(inner) + "</blockquote>";
      continue;
    }
    // List
    if (ITEM_RE.test(line)) {
      const l = parseList(lines, i, line.match(ITEM_RE)[1].length);
      html += l.html; i = l.next; continue;
    }
    // Paragraph
    const parts = [];
    while (i < lines.length && lines[i].trim() &&
           !/^(#{1,6}\s|\s*>\s?|\s*(-{3,}|\*{3,}|_{3,})\s*$)/.test(lines[i]) &&
           !/^(\`\`\`+|~~~+)/.test(lines[i]) && !ITEM_RE.test(lines[i]) &&
           !(lines[i].includes("|") && i + 1 < lines.length &&
             /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(lines[i + 1]))) {
      const hard = /  $/.test(lines[i]);
      parts.push({ text: lines[i].trim(), hard });
      i++;
    }
    if (parts.length) {
      html += "<p>" + parts.map((p, pi) =>
        parseInline(p.text) + ((pi < parts.length - 1 && p.hard) ? "<br>" : "")).join(" ") + "</p>";
    }
  }
  return html;
}

function renderMarkdown(md) {
  if (!md.trim()) return "";
  return parseBlocks(md.replace(/\r\n?/g, "\n").split("\n"));
}

/* ---------------- editor <-> render wiring ---------------- */

function render() {
  const value = editor.value;
  glow.innerHTML = renderMarkdown(value);
  stage.classList.toggle("empty", !value.trim());
  glow.scrollTop = editor.scrollTop; // keep the front layer in step with the back
}

function setStatus(msg) { statusEl.textContent = msg; }

editor.addEventListener("input", render);
editor.addEventListener("scroll", () => { glow.scrollTop = editor.scrollTop; });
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
