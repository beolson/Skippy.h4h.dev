// Tiny static file server for the dashboard mockup. No dependencies.
// Usage: node server.js            (defaults to port 8080)
//        PORT=3000 node server.js
// Live reload: HTML pages get a small script that reloads them when any file here changes.
// Only the frame showing the changed file reloads, so editing screen15.html refreshes only the screen
// inside the cabinet, not the cabinet around it.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { watch } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)));
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || "0.0.0.0";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

// ---- Live reload: server-sent events on /__reload ----
const clients = new Set();
// Only the top-level page listens (browsers allow ~6 connections per server, and the index has
// many previews). On a change it reloads just the frames showing that file; any other kind of
// file (svg, css…) reloads the whole page.
const RELOAD_JS = `<script>(() => {
  if (window !== top) return;
  const es = new EventSource('/__reload');
  es.addEventListener('change', e => {
    const file = '/' + e.data.replace(/\\\\/g, '/');
    if (!file.endsWith('.html')) return location.reload();
    const shows = w => { const p = w.location.pathname; return p === file || (p.endsWith('/') && file === p + 'index.html'); };
    if (shows(window)) return location.reload();
    (function walk(w) {
      for (const f of w.frames) {
        try { if (shows(f)) f.location.reload(); else walk(f); } catch { /* other origin */ }
      }
    })(window);
  });
})();</script>`;

let timer;
watch(ROOT, { recursive: true }, (_event, name) => {
  if (!name || name.startsWith(".") || name.includes("node_modules")) return;
  clearTimeout(timer); // editors often write a file in several steps
  timer = setTimeout(() => {
    console.log(
      `${new Date().toLocaleTimeString()}  changed  ${name}  → reloading ${clients.size} page(s)`,
    );
    for (const res of clients) res.write(`event: change\ndata: ${name}\n\n`);
  }, 80);
});

const server = createServer(async (req, res) => {
  if (req.url === "/__reload") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    });
    res.write(": connected\n\n");
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }

  let path;
  try {
    path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  } catch {
    return send(res, 400, "Bad request");
  }
  if (path.endsWith("/")) path += "index.html";

  // Resolve inside ROOT only — block ../ traversal.
  const file = join(ROOT, normalize(path));
  if (file !== ROOT && !file.startsWith(ROOT + sep)) return send(res, 403, "Forbidden");

  try {
    let body = await readFile(file);
    if (extname(file).toLowerCase() === ".html") {
      const html = body.toString("utf8");
      const at = html.lastIndexOf("</body>");
      body = at < 0 ? html + RELOAD_JS : html.slice(0, at) + RELOAD_JS + html.slice(at);
    }
    res.writeHead(200, {
      "Content-Type": TYPES[extname(file).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store", // always see your latest edits on refresh
    });
    res.end(body);
    log(req, 200);
  } catch (err) {
    send(res, err.code === "ENOENT" || err.code === "EISDIR" ? 404 : 500, "Not found");
    log(req, 404);
  }
});

function send(res, code, msg) {
  res.writeHead(code, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(msg);
}

function log(req, code) {
  console.log(`${new Date().toLocaleTimeString()}  ${code}  ${req.method} ${req.url}`);
}

server.listen(PORT, HOST, () => {
  console.log(`Serving ${ROOT}`);
  console.log(`→ http://localhost:${PORT}/`);
});
