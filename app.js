/* glow.4xavior.com — WYSIWYG version, client-side only.
   Paste Markdown and it renders in place as one editable document:
   real headings, lists, tables, code blocks. The caret lives in
   the rendered DOM itself, so it can never drift from what it
   edits. Copy serializes the document back to raw Markdown
   (with all the # and | characters). No fetch, no storage, no server. */

"use strict";

const doc = document.getElementById("doc");
const stage = document.getElementById("stage");
const statusEl = document.getElementById("status");
const copyBtn = document.getElementById("copyBtn");
const clearBtn = document.getElementById("clearBtn");

/* ---------------- Markdown -> editable HTML ---------------- */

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
    if (c === "`") {
      const run = /^`+/.exec(text.slice(i))[0];
      const close = text.indexOf(run, i + run.length);
      if (close !== -1) {
        out += "<code>" + escapeHtml(text.slice(i + run.length, close)) + "</code>";
        i = close + run.length;
        continue;
      }
    }
    if (c === "!" && text[i + 1] === "[") {
      const m = /^!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/.exec(text.slice(i));
      if (m) {
        const url = safeUrl(m[2]);
        out += url ? '<img src="' + escapeHtml(url) + '" alt="' + escapeHtml(m[1]) +
                     '" contenteditable="false">'
                   : escapeHtml(m[1]);
        i += m[0].length;
        continue;
      }
    }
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
    if ((c === "*" && text[i + 1] === "*") || (c === "_" && text[i + 1] === "_")) {
      const d = c + c;
      const close = text.indexOf(d, i + 2);
      if (close > i + 2) {
        out += "<strong>" + parseInline(text.slice(i + 2, close)) + "</strong>";
        i = close + 2;
        continue;
      }
    }
    if (c === "~" && text[i + 1] === "~") {
      const close = text.indexOf("~~", i + 2);
      if (close > i + 2) {
        out += "<del>" + parseInline(text.slice(i + 2, close)) + "</del>";
        i = close + 2;
        continue;
      }
    }
    if (c === "*" || (c === "_" && (i === 0 || !/[\w]/.test(text[i - 1])))) {
      const close = text.indexOf(c, i + 1);
      if (close > i + 1 && text[close - 1] !== " " &&
          (c === "*" || !/[\w]/.test(text[close + 1] || ""))) {
        out += "<em>" + parseInline(text.slice(i + 1, close)) + "</em>";
        i = close + 1;
        continue;
      }
    }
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

const ITEM_RE = /^(\s*)([-*+]|\d+[.)])(\s+)(.*)$/;
const FENCE_RE = /^(\`\`\`+|~~~+)\s*([^\s]*)\s*$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

function splitRow(line) {
  let t = line.trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|") && !t.endsWith("\\|")) t = t.slice(0, -1);
  return t.split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, "|"));
}

function isTableStart(lines, i) {
  return lines[i].includes("|") && i + 1 < lines.length &&
         TABLE_SEP_RE.test(lines[i + 1]) && lines[i + 1].includes("-");
}

function parseTable(lines, start) {
  const header = splitRow(lines[start]);
  let i = start + 2;
  const rows = [];
  while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
    rows.push(splitRow(lines[i]));
    i++;
  }
  let html = "<table><colgroup>" +
    header.map((_, ci) => ci === 0 ? '<col style="width:8%">' :
                            ci === 1 ? '<col style="width:22%">' :
                            ci === header.length - 1
                              ? '<col style="width:auto">'
                              : '<col style="width:18%">').join("") +
    "</colgroup><thead><tr>" +
    header.map(c => "<th>" + parseInline(c) + "</th>").join("") + "</tr></thead><tbody>";
  for (const r of rows) {
    html += "<tr>" + header.map((_, ci) => "<td>" + parseInline(r[ci] || "") + "</td>").join("") + "</tr>";
  }
  return { html: html + "</tbody></table>", next: i };
}

function parseList(lines, start, indent) {
  const ordered = /^\d/.test(lines[start].match(ITEM_RE)[2]);
  const tag = ordered ? "ol" : "ul";
  let html = "<" + tag + ">";
  let i = start;
  while (i < lines.length) {
    const m = ITEM_RE.exec(lines[i]);
    if (!m) break;
    const ind = m[1].length;
    if (ind < indent) break;
    if (ind > indent) {
      const sub = parseList(lines, i, ind);
      html += sub.html;
      i = sub.next;
      continue;
    }
    let text = m[4];
    let prefix = "";
    let taskAttr = "";
    const task = /^\[([ xX])\](\s+)(.*)$/.exec(text);
    if (task) {
      const done = task[1].toLowerCase() === "x";
      taskAttr = ' data-task="' + (done ? "done" : "todo") + '"';
      prefix = '<span class="task" contenteditable="false">' + (done ? "☑" : "☐") + "</span> ";
      text = task[3];
    }
    i++;
    let subHtml = "";
    while (i < lines.length && ITEM_RE.test(lines[i]) &&
           ITEM_RE.exec(lines[i])[1].length > indent) {
      const sub = parseList(lines, i, ITEM_RE.exec(lines[i])[1].length);
      subHtml += sub.html;
      i = sub.next;
    }
    let body = text;
    while (i < lines.length && lines[i].trim() && !ITEM_RE.test(lines[i]) && /^\s/.test(lines[i])) {
      body += " " + lines[i].trim();
      i++;
    }
    html += "<li" + taskAttr + ">" + prefix + parseInline(body) + subHtml + "</li>";
  }
  return { html: html + "</" + tag + ">", next: i };
}

function parseBlocks(lines) {
  let html = "";
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    const fence = FENCE_RE.exec(line);
    if (fence) {
      const body = [];
      i++;
      while (i < lines.length && !FENCE_RE.test(lines[i])) { body.push(lines[i]); i++; }
      i++; // closing fence (or EOF)
      html += "<pre><code" + (fence[2] ? ' class="language-' + escapeHtml(fence[2]) + '"' : "") +
              ">" + escapeHtml(body.join("\n")) + "</code></pre>";
      continue;
    }
    const h = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) { html += "<h" + h[1].length + ">" + parseInline(h[2]) + "</h" + h[1].length + ">"; i++; continue; }
    if (line.trim() && i + 1 < lines.length && /^(=+|-+)\s*$/.test(lines[i + 1])) {
      const level = lines[i + 1][0] === "=" ? 1 : 2;
      html += "<h" + level + ">" + parseInline(line.trim()) + "</h" + level + ">";
      i += 2; continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { html += "<hr>"; i++; continue; }
    if (isTableStart(lines, i)) {
      const t = parseTable(lines, i);
      html += t.html; i = t.next; continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const inner = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        inner.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      html += "<blockquote>" + parseBlocks(inner) + "</blockquote>";
      continue;
    }
    if (ITEM_RE.test(line)) {
      const l = parseList(lines, i, ITEM_RE.exec(line)[1].length);
      html += l.html; i = l.next; continue;
    }
    // Paragraph: join soft breaks, hard break (two trailing spaces) -> <br>.
    const parts = [];
    while (i < lines.length && lines[i].trim() &&
           !/^(#{1,6}\s|\s*>\s?|\s*(-{3,}|\*{3,}|_{3,})\s*$)/.test(lines[i]) &&
           !FENCE_RE.test(lines[i]) && !ITEM_RE.test(lines[i]) && !isTableStart(lines, i)) {
      parts.push({ text: lines[i].trim(), hard: /  $/.test(lines[i]) });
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

/* ---------------- HTML -> Markdown (for Copy) ---------------- */

function inlineMd(node, inTable) {
  let out = "";
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      out += inTable ? child.textContent.replace(/\|/g, "\\|") : child.textContent;
    } else if (child.nodeType !== Node.ELEMENT_NODE) {
      continue;
    } else {
      const tag = child.tagName.toLowerCase();
      if (tag === "strong" || tag === "b") out += "**" + inlineMd(child, inTable) + "**";
      else if (tag === "em" || tag === "i") out += "*" + inlineMd(child, inTable) + "*";
      else if (tag === "code") out += "`" + child.textContent + "`";
      else if (tag === "del") out += "~~" + inlineMd(child, inTable) + "~~";
      else if (tag === "a") out += "[" + inlineMd(child, inTable) + "](" + (child.getAttribute("href") || "") + ")";
      else if (tag === "img") out += "![" + (child.getAttribute("alt") || "") + "](" + (child.getAttribute("src") || "") + ")";
      else if (tag === "br") out += "  \n";
      else if (child.classList && child.classList.contains("task")) { /* handled by li */ }
      else out += inlineMd(child, inTable);
    }
  }
  return out;
}

function blockMd(el, depth) {
  const tag = el.tagName.toLowerCase();
  const pad = "  ".repeat(depth || 0);
  if (/^h[1-6]$/.test(tag)) return "#".repeat(Number(tag[1])) + " " + inlineMd(el);
  if (tag === "p" || tag === "div") return inlineMd(el);
  if (tag === "hr") return "---";
  if (tag === "pre") {
    const code = el.querySelector("code");
    const lang = code ? (code.className.match(/language-(\S+)/) || [])[1] || "" : "";
    return "```" + lang + "\n" + (code ? code.textContent : el.textContent) + "\n```";
  }
  if (tag === "blockquote") {
    return [...el.children].map(c => blockMd(c, depth))
      .flatMap(s => s.split("\n")).map(l => "> " + l).join("\n");
  }
  if (tag === "ul" || tag === "ol") {
    return [...el.children].filter(c => c.tagName === "LI").map((li, idx) => {
      const nested = [...li.children].filter(c => c.tagName === "UL" || c.tagName === "OL");
      const task = li.dataset.task;
      const marker = task ? "- [" + (task === "done" ? "x" : " ") + "] "
                          : (tag === "ol" ? (idx + 1) + ". " : "- ");
      const head = pad + marker + inlineMd(li, false).replace(/^\s+/, "");
      const subs = nested.map(n => blockMd(n, (depth || 0) + 1)).join("\n");
      return subs ? head + "\n" + subs : head;
    }).join("\n");
  }
  if (tag === "table") {
    const headRow = el.querySelector("thead tr");
    if (!headRow) return "";
    const head = [...headRow.children].map(c => inlineMd(c, true));
    const rows = [...el.querySelectorAll("tbody tr")].map(tr =>
      [...tr.children].map(c => inlineMd(c, true)));
    return "|" + head.map(h => " " + h + " |").join("") + "\n" +
           "|" + head.map(() => "---|").join("") + "\n" +
           rows.map(r => "|" + r.map(c => " " + c + " |").join("")).join("\n");
  }
  return inlineMd(el);
}

function serializeDoc() {
  return [...doc.children]
    .map(el => blockMd(el, 0))
    .filter(s => s !== "")
    .join("\n\n");
}

/* ---------------- editing helpers ---------------- */

const BLOCK_TAGS = ["P", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "TD", "TH", "BLOCKQUOTE", "PRE", "DIV"];

function caretBlock() {
  const sel = getSelection();
  if (!sel.rangeCount) return null;
  let node = sel.getRangeAt(0).startContainer;
  if (node.nodeType === Node.TEXT_NODE) node = node.parentElement;
  while (node && node !== doc) {
    if (node.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.includes(node.tagName)) return node;
    node = node.parentElement;
  }
  return null;
}

function placeCaretAtEnd(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

function placeCaretBefore(node) {
  const range = document.createRange();
  range.setStartBefore(node);
  range.collapse(true);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

function replaceBlockTag(block, newTag) {
  const el = document.createElement(newTag);
  while (block.firstChild) el.appendChild(block.firstChild);
  block.replaceWith(el);
  return el;
}

function setStatus(msg) { statusEl.textContent = msg; }

function syncEmptyState() {
  if (doc.textContent.trim() === "") doc.innerHTML = "";
}

/* ---------------- paste: render Markdown at the caret ---------------- */

function insertParsedAtCaret(html) {
  if (!html) return;
  const sel = getSelection();
  const inDoc = sel.rangeCount && doc.contains(sel.getRangeAt(0).startContainer);
  if (!inDoc) {
    doc.innerHTML = html;
    placeCaretAtEnd(doc);
    return;
  }
  const range = sel.getRangeAt(0);
  if (!range.collapsed) range.deleteContents();
  const block = caretBlock();
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const fragment = tpl.content;
  if (!block) {
    // Caret sits directly in the document (empty doc): replace it.
    doc.innerHTML = html;
    placeCaretAtEnd(doc);
    return;
  }
  if (block.tagName === "TD" || block.tagName === "TH" || block.tagName === "PRE") {
    // Inside a cell / code block: paste as plain text only.
    const text = fragment.textContent.replace(/\n{3,}/g, "\n\n");
    const node = document.createTextNode(text);
    range.insertNode(node);
    const after = document.createRange();
    after.setStartAfter(node);
    after.collapse(true);
    sel.removeAllRanges();
    sel.addRange(after);
    return;
  }
  // Split the current block at the caret, insert the parsed blocks between.
  const after = block.cloneNode(false);
  const tail = range.extractContents();
  while (tail.firstChild) after.appendChild(tail.firstChild);
  block.parentNode.insertBefore(after, block.nextSibling);
  const last = fragment.lastElementChild;
  block.parentNode.insertBefore(fragment, after);
  if (last) placeCaretAtEnd(last);
  else placeCaretBefore(after);
}

doc.addEventListener("paste", (e) => {
  const text = (e.clipboardData || window.clipboardData).getData("text");
  if (!text) return;
  e.preventDefault();
  insertParsedAtCaret(renderMarkdown(text));
});

document.addEventListener("paste", (e) => {
  if (e.target === doc || doc.contains(e.target)) return;
  const text = (e.clipboardData || window.clipboardData).getData("text");
  if (!text) return;
  e.preventDefault();
  doc.focus();
  insertParsedAtCaret(renderMarkdown(text));
});

window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", async (e) => {
  e.preventDefault();
  const file = e.dataTransfer && [...e.dataTransfer.files].find(f =>
    /\.md(own)?$/i.test(f.name) || f.type === "text/markdown" || f.type === "text/plain");
  if (!file) return;
  doc.innerHTML = renderMarkdown(await file.text());
  doc.focus();
  setStatus("loaded " + file.name + " — client-side only");
});

/* ---------------- typing shortcuts ---------------- */

doc.addEventListener("keydown", (e) => {
  const block = caretBlock();
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); return; }
  if (e.key === "Escape") { e.preventDefault(); doc.blur(); return; }

  if (e.key === "Tab" && block) {
    e.preventDefault();
    if (block.tagName === "TD" || block.tagName === "TH") {
      const cells = [...doc.querySelectorAll("td, th")];
      const next = cells[cells.indexOf(block) + 1];
      if (next) { placeCaretAtEnd(next); }
      return;
    }
    document.execCommand("insertText", false, "  ");
    return;
  }

  // Enter on an empty list item exits the list.
  if (e.key === "Enter" && block && block.tagName === "LI" &&
      block.textContent.trim() === "" && !block.querySelector("ul, ol")) {
    e.preventDefault();
    const p = document.createElement("p");
    block.replaceWith(p);
    placeCaretBefore(p);
    return;
  }

  // Enter on a ``` paragraph starts a code block.
  if (e.key === "Enter" && block && block.tagName === "P" && block.textContent.trim() === "```") {
    e.preventDefault();
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    pre.appendChild(code);
    block.replaceWith(pre);
    placeCaretBefore(code);
  }
});

// Live inline formatting: **bold**, *italic*, `code`, [text](url).
// Block markers (#, -, >, ```) convert on the input event, after the
// browser has committed the keystroke, so DOM surgery sticks.
doc.addEventListener("input", (e) => {
  syncEmptyState();
  const sel = getSelection();
  if (!sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  const node = range.startContainer;
  if (node.nodeType !== Node.TEXT_NODE || !range.collapsed) return;

  const block = caretBlock();

  // Block marker: "# " / "- " / "1. " / "> " / "```" at block start.
  // (Only runs when Chrome has wrapped the line in a block element;
  // bare text nodes are left alone rather than fighting the editor.)

  // Block marker: "# " / "- " / "1. " / "> " / "```" at block start.
  if (block && (block.tagName === "P" || block.tagName === "DIV") &&
      node.parentElement === block && range.startOffset === node.length &&
      block.textContent === node.data) {
    const text = block.textContent;
    const m = /^(#{1,6})\s$/.exec(text) || /^[-*+]\s$/.exec(text) ||
              /^\d+[.)]\s$/.exec(text) || /^>\s$/.exec(text) || /^```\s?$/.exec(text);
    if (m) {
      if (/^#{1,6}$/.test(m[1] || m[0].slice(0, -1))) {
        document.execCommand("formatBlock", false, "h" + m[1].length);
      } else if (/^[-*+]$/.test(m[0].slice(0, -1))) {
        document.execCommand("insertUnorderedList");
        const ul = doc.querySelector("p > ul, div > ul");
        if (ul && ul.parentElement !== doc) {
          // Unwrap a list Chrome nested inside a paragraph.
          const parent = ul.parentElement;
          parent.replaceWith(ul);
        }
      } else if (/^\d+[.)]$/.test(m[0].slice(0, -1))) {
        document.execCommand("insertOrderedList");
        const ol = doc.querySelector("p > ol, div > ol");
        if (ol && ol.parentElement !== doc) {
          const parent = ol.parentElement;
          parent.replaceWith(ol);
        }
      } else if (m[0].startsWith(">")) {
        document.execCommand("formatBlock", false, "blockquote");
      } else {
        const pre = document.createElement("pre");
        const code = document.createElement("code");
        pre.appendChild(code);
        block.replaceWith(pre);
        const r = document.createRange();
        r.setStart(code, 0);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
        return;
      }
      // Delete the marker (and its trailing space) at the block start.
      const target = caretBlock();
      if (target && target.firstChild) {
        const r = document.createRange();
        r.setStart(target, 0);
        r.setEnd(target.firstChild, m[0].length);
        r.deleteContents();
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      }
      return;
    }
  }

  if (node.parentElement && (node.parentElement.closest("pre") || node.parentElement.closest("code"))) return;
  const before = node.data.slice(0, range.startOffset);
  const patterns = [
    { re: /(\*\*|__)(.+?)\1$/, tag: "STRONG" },
    { re: /`(.+?)`$/, tag: "CODE" },
    { re: /\*(.+?)\*$/, tag: "EM" },
    { re: /\[(.+?)\]\((https?:\/\/[^\s)]+)\)$/, tag: "A" },
  ];
  for (const p of patterns) {
    const m = p.re.exec(before);
    if (!m || m[2].startsWith(" ") || m[2].endsWith(" ")) continue;
    const el = document.createElement(p.tag.toLowerCase());
    if (p.tag === "A") el.setAttribute("href", m[2]);
    el.textContent = p.tag === "A" ? m[1] : m[2];
    const r = document.createRange();
    r.setStart(node, range.startOffset - m[0].length);
    r.setEnd(node, range.startOffset);
    r.deleteContents();
    r.insertNode(el);
    const after = document.createRange();
    after.setStartAfter(el);
    after.collapse(true);
    sel.removeAllRanges();
    sel.addRange(after);
    break;
  }
});

// Click a task checkbox to toggle it.
doc.addEventListener("click", (e) => {
  const task = e.target.closest && e.target.closest(".task");
  if (!task) return;
  const li = task.closest("li");
  if (!li) return;
  const done = li.dataset.task !== "done";
  li.dataset.task = done ? "done" : "todo";
  task.textContent = done ? "☑" : "☐";
});

/* ---------------- copy / clear / focus ---------------- */

async function copyRaw() {
  const text = serializeDoc();
  if (!text) { setStatus("nothing to copy — paste a README first"); return; }
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch (_) {
    const sel = getSelection();
    const range = document.createRange();
    range.selectNodeContents(doc);
    sel.removeAllRanges();
    sel.addRange(range);
    try { ok = document.execCommand("copy"); } catch (_) { ok = false; }
    doc.focus();
    placeCaretAtEnd(doc);
  }
  copyBtn.textContent = ok ? "Copied ✓" : "Copy failed";
  copyBtn.classList.toggle("copied", ok);
  setStatus(ok ? "copied raw Markdown (" + text.length + " chars) — #'s and |'s intact"
               : "copy failed — select the text manually");
  setTimeout(() => { copyBtn.textContent = "Copy"; copyBtn.classList.remove("copied"); }, 1600);
  doc.focus();
}

copyBtn.addEventListener("click", copyRaw);
clearBtn.addEventListener("click", () => {
  doc.innerHTML = "";
  doc.focus();
  setStatus("ready — paste a README");
});

doc.addEventListener("focus", () => {
  stage.classList.add("editing");
  setStatus(doc.textContent.trim() ? "editing — click anywhere, Esc to view"
                                   : "editing — paste, or just start typing");
});
doc.addEventListener("blur", () => {
  stage.classList.remove("editing");
  setStatus(doc.textContent.trim() ? "click to edit · Copy copies the raw Markdown"
                                   : "ready — paste a README");
});

stage.addEventListener("mousedown", () => {
  if (document.activeElement !== doc) doc.focus();
});

doc.focus();
