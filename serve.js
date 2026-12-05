"use strict";
// Local static server for this folder, so testing needs nothing but Node:
//
//     node example/serve.js            # http://localhost:8080/?t=<link token>
//     PORT=9000 node example/serve.js  # another port
//
// It exists because the page is an ES module and must be served over HTTP, not
// opened as a file. Nothing here is used in production — any static host works.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

// An empty PORT (common in shells that export it as "") must fall back too,
// otherwise Number("") listens on a random port.
const PORT = Number(process.env.PORT) || 8080;
const ROOT = __dirname;
const TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".json": "application/json; charset=utf-8",
};

const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    // Anything unknown falls back to the page, so "/?t=..." and any pretty path
    // both work without a rewrite rule.
    const requested = url.pathname === "/" ? "/index.html" : url.pathname;
    const file = path.join(ROOT, path.normalize(requested));
    if (!file.startsWith(ROOT)) {
        res.writeHead(403);
        res.end("forbidden");
        return;
    }
    fs.readFile(file, (err, contents) => {
        if (err) {
            fs.readFile(path.join(ROOT, "index.html"), (fallbackErr, page) => {
                if (fallbackErr) {
                    res.writeHead(404);
                    res.end("not found");
                    return;
                }
                res.writeHead(200, { "Content-Type": TYPES[".html"], "Cache-Control": "no-store" });
                res.end(page);
            });
            return;
        }
        res.writeHead(200, {
            "Content-Type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
            "Cache-Control": "no-store",
        });
        res.end(contents);
    });
});

server.listen(PORT, () => {
    console.log(`Example verification site: http://localhost:${PORT}/?t=<link token>`);
});
