# glow.4xavior.com

A single-pane, client-side Markdown viewer styled after the
[charmbracelet/glow](https://github.com/charmbracelet/glow) CLI.

- **One pane, no split view.** Paste a README and it renders in place,
  immediately. There is no input box next to an output box.
- **The editor is behind the render.** Click the pane to edit; the
  textarea sits underneath the rendered output (same box, same type).
  Typing or pasting re-renders live. `Esc` returns to view-only.
- **Copy copies the raw file.** The Copy button puts the unrendered
  Markdown on the clipboard — `#`s, `|`s, backticks and all.
- **Nothing leaves the browser.** No server, no fetch, no storage, no
  auth. Drop a `.md` file in, or paste anywhere on the page.
  Ctrl+S is a no-op here (there is nothing to save).

## Files

| File | What |
|---|---|
| `index.html` | The one pane: render layer in front, textarea editor behind |
| `styles.css` | Terminal/glow styling; editor and render share `--pad` and type so they align |
| `app.js` | Hand-written Markdown parser (headings, lists, tables as ASCII, code, quotes, links) + editor wiring. No dependencies, no network calls |
| `CNAME` | GitHub Pages custom domain |

## Hosting

GitHub Pages, public repo, served at <https://glow.4xavior.com>.
The DNS record is a DNS-only `CNAME` (`glow` → `dkiiv.github.io`) so
GitHub's Let's Encrypt certificate keeps working. Deliberately *not*
behind Cloudflare Access — anyone can open it.

## Local

```sh
python3 -m http.server 8765
# open http://127.0.0.1:8765/
```
