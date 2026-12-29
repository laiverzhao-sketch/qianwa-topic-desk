const http = require("http");
const fs = require("fs");
const path = require("path");
const { runCommand, getState, reviewItem } = require("./commands");
const { loadCredentials, saveCredentials } = require("./collect");

const PORT = Number(process.env.PORT || process.env.TOPIC_PORT || 3780);
const HOST = process.env.TOPIC_HOST || "0.0.0.0";
const PUBLIC = path.join(__dirname, "public");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function send(res, status, body, type) {
  const data = Buffer.isBuffer(body) || typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": type || "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") return send(res, 204, "");

    const url = new URL(req.url, `http://${req.headers.host || `127.0.0.1:${PORT}`}`);

    if (url.pathname === "/api/state" && req.method === "GET") {
      return send(res, 200, getState());
    }

    if (url.pathname === "/api/help" && req.method === "GET") {
      return send(res, 200, { help: getState().help });
    }

    if (url.pathname === "/api/credentials" && req.method === "POST") {
      const raw = await readBody(req);
      let payload = {};
      try {
        payload = raw ? JSON.parse(raw) : {};
      } catch {
        payload = {};
      }
      const current = loadCredentials();
      if (typeof payload.xiaohongshuCookie === "string") {
        current.xiaohongshuCookie = payload.xiaohongshuCookie.trim();
      }
      saveCredentials(current);
      return send(res, 200, { ok: true, xiaohongshuReady: Boolean(current.xiaohongshuCookie) });
    }

    if (url.pathname === "/api/review" && req.method === "POST") {
      const raw = await readBody(req);
      let payload = {};
      try {
        payload = raw ? JSON.parse(raw) : {};
      } catch {
        payload = {};
      }
      const result = await reviewItem(payload);
      return send(res, 200, result);
    }

    if (url.pathname === "/api/collect" && (req.method === "GET" || req.method === "POST")) {
      const raw = req.method === "POST" ? await readBody(req) : "";
      let payload = {};
      try {
        payload = raw ? JSON.parse(raw) : {};
      } catch {
        payload = {};
      }
      const which = payload.which || url.searchParams.get("which") || "";
      const from = payload.from || req.headers["x-topic-from"] || "api";
      const result = await runCommand(which ? `收集 ${which}` : "收集", from);
      return send(res, 200, result);
    }

    if (url.pathname === "/api/command" && req.method === "POST") {
      const raw = await readBody(req);
      let payload = {};
      try {
        payload = raw ? JSON.parse(raw) : {};
      } catch {
        payload = { text: raw };
      }
      const text = payload.text || payload.command || payload.q || "";
      const from = payload.from || req.headers["x-topic-from"] || "api";
      const result = await runCommand(text, from);
      return send(res, 200, result);
    }

    let filePath = url.pathname === "/" ? "/index.html" : url.pathname;
    filePath = path.normalize(filePath).replace(/^(\.\.[/\\])+/, "");
    const abs = path.join(PUBLIC, filePath);
    if (!abs.startsWith(PUBLIC)) return send(res, 403, { error: "forbidden" });
    if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
      return send(res, 404, "没有这个页面", "text/plain; charset=utf-8");
    }
    const ext = path.extname(abs);
    send(res, 200, fs.readFileSync(abs), MIME[ext] || "application/octet-stream");
  } catch (err) {
    send(res, 500, { ok: false, error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`千瓦不省电选题库 http://127.0.0.1:${PORT}`);
});
