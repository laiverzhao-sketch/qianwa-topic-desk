const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { runCommand, getState, reviewItem } = require("./commands");
const { loadCredentials, saveCredentials } = require("./collect");
const { restoreAll, persistCredentials } = require("./persist");

const PORT = Number(process.env.PORT || process.env.TOPIC_PORT || 3780);
const HOST = process.env.TOPIC_HOST || "0.0.0.0";
const PUBLIC = path.join(__dirname, "public");
const PASSWORD = String(process.env.TOPIC_PASSWORD || "").trim();
const AUTH_COOKIE = "qianwa_topic_auth";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function send(res, status, body, type, extraHeaders = {}) {
  const data = Buffer.isBuffer(body) || typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": type || "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Topic-Token",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    ...extraHeaders,
  });
  res.end(data);
}

function authToken() {
  return crypto.createHash("sha256").update(`qianwa:${PASSWORD}`).digest("hex");
}

function readCookie(req, name) {
  const raw = req.headers.cookie || "";
  for (const part of raw.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return "";
}

function requestPassword(req, url) {
  const header = String(req.headers["x-topic-token"] || "").trim();
  const bearer = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
  const query = String(url.searchParams.get("token") || "").trim();
  return header || bearer || query;
}

function isAuthed(req, url) {
  if (!PASSWORD) return true;
  if (readCookie(req, AUTH_COOKIE) === authToken()) return true;
  return requestPassword(req, url) === PASSWORD;
}

function cookieHeader(req, value, maxAge) {
  const proto = String(req.headers["x-forwarded-proto"] || "");
  const secure = proto.includes("https") ? "; Secure" : "";
  return `${AUTH_COOKIE}=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function wantsHtml(req, url) {
  if (url.pathname.startsWith("/api/")) return false;
  const accept = String(req.headers.accept || "");
  return req.method === "GET" && (accept.includes("text/html") || url.pathname === "/" || !path.extname(url.pathname));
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

    if (url.pathname === "/login" && req.method === "GET") {
      if (isAuthed(req, url)) {
        return send(res, 302, "", "text/plain; charset=utf-8", { Location: "/" });
      }
      return send(res, 200, fs.readFileSync(path.join(PUBLIC, "login.html")), "text/html; charset=utf-8");
    }

    if (url.pathname === "/api/login" && req.method === "POST") {
      const raw = await readBody(req);
      let payload = {};
      try {
        payload = raw ? JSON.parse(raw) : {};
      } catch {
        payload = {};
      }
      if (!PASSWORD || String(payload.password || "") === PASSWORD) {
        return send(res, 200, { ok: true }, "application/json; charset=utf-8", {
          "Set-Cookie": cookieHeader(req, authToken(), 60 * 60 * 24 * 30),
        });
      }
      return send(res, 401, { ok: false, error: "口令不对" });
    }

    if (url.pathname === "/api/logout" && req.method === "POST") {
      return send(res, 200, { ok: true }, "application/json; charset=utf-8", {
        "Set-Cookie": cookieHeader(req, "", 0),
      });
    }

    const publicAsset = url.pathname === "/style.css" || url.pathname === "/login.html";
    if (!publicAsset && !isAuthed(req, url)) {
      if (wantsHtml(req, url)) {
        return send(res, 302, "", "text/plain; charset=utf-8", { Location: "/login" });
      }
      return send(res, 401, { ok: false, error: "需要口令才能使用这个选题台" });
    }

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
      try {
        await persistCredentials();
      } catch (err) {
        return send(res, 500, { ok: false, error: `登录信息已写下，但长期保存失败：${err.message}` });
      }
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

restoreAll()
  .catch((err) => {
    console.error(`长期数据恢复失败：${err.message}`);
  })
  .finally(() => {
    server.listen(PORT, HOST, () => {
      console.log(`千瓦不省电选题库 http://127.0.0.1:${PORT}`);
    });
  });
