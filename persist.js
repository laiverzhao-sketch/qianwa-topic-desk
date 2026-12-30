const fs = require("fs");
const path = require("path");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const TOKEN = String(process.env.TOPIC_GITHUB_TOKEN || process.env.GITHUB_TOKEN || "").trim();
const REPO = String(process.env.TOPIC_DATA_REPO || "").trim();
const FILES = ["library.json", "credentials.json"];

const shaByFile = {};
let queue = Promise.resolve();

function enabled() {
  return Boolean(TOKEN && REPO);
}

function localPath(name) {
  return path.join(DATA_DIR, name);
}

async function github(method, apiPath, body) {
  const res = await fetch(`https://api.github.com${apiPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "qianwa-topic-desk",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }
  if (!res.ok) {
    const err = new Error((data && data.message) || `GitHub ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function readRemote(name) {
  try {
    const meta = await github("GET", `/repos/${REPO}/contents/${name}`);
    shaByFile[name] = meta.sha;
    const raw = Buffer.from(String(meta.content || "").replace(/\n/g, ""), "base64").toString("utf8");
    return raw;
  } catch (err) {
    if (err.status === 404) {
      shaByFile[name] = "";
      return null;
    }
    throw err;
  }
}

async function writeRemote(name, content) {
  const payload = {
    message: `Save ${name} from topic desk`,
    content: Buffer.from(content, "utf8").toString("base64"),
  };
  if (shaByFile[name]) payload.sha = shaByFile[name];
  try {
    const result = await github("PUT", `/repos/${REPO}/contents/${name}`, payload);
    shaByFile[name] = result.content && result.content.sha;
  } catch (err) {
    if (err.status !== 409 && err.status !== 422) throw err;
    await readRemote(name);
    if (shaByFile[name]) payload.sha = shaByFile[name];
    else delete payload.sha;
    const result = await github("PUT", `/repos/${REPO}/contents/${name}`, payload);
    shaByFile[name] = result.content && result.content.sha;
  }
}

function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

async function restoreAll() {
  if (!enabled()) return { ok: true, restored: false };
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const restored = [];
  for (const name of FILES) {
    const remote = await readRemote(name);
    if (remote == null) continue;
    fs.writeFileSync(localPath(name), remote, "utf8");
    restored.push(name);
  }
  if (!restored.includes("library.json") && fs.existsSync(localPath("library.json"))) {
    await persistFile("library.json");
  }
  return { ok: true, restored: true, files: restored };
}

async function persistFile(name) {
  if (!enabled()) return { ok: true, skipped: true };
  const file = localPath(name);
  if (!fs.existsSync(file)) return { ok: true, skipped: true };
  const content = fs.readFileSync(file, "utf8");
  await enqueue(() => writeRemote(name, content));
  return { ok: true };
}

async function persistLibrary() {
  return persistFile("library.json");
}

async function persistCredentials() {
  return persistFile("credentials.json");
}

module.exports = {
  enabled,
  restoreAll,
  persistLibrary,
  persistCredentials,
};
