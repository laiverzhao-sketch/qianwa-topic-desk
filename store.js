const fs = require("fs");
const path = require("path");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "library.json");

function emptyState() {
  return {
    items: [],
    logs: [],
    updatedAt: null,
  };
}

function load() {
  if (!fs.existsSync(DATA_FILE)) return emptyState();
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  } catch {
    return emptyState();
  }
}

function save(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  state.updatedAt = new Date().toISOString();
  fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2), "utf8");
  return state;
}

function ymd(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function weekInfo(date = new Date()) {
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = local.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const monday = new Date(local);
  monday.setDate(local.getDate() + mondayOffset);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const thursday = new Date(monday);
  thursday.setDate(monday.getDate() + 3);
  const yearStart = new Date(thursday.getFullYear(), 0, 1);
  const week = Math.ceil(((thursday - yearStart) / 86400000 + 1) / 7);
  const weekId = `${thursday.getFullYear()}-W${String(week).padStart(2, "0")}`;
  const weekday = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][local.getDay()];
  let due = "随手补记";
  if (local.getDay() === 1) due = "第一次：热点讨论";
  if (local.getDay() === 3) due = "第二次：重点信息讨论";
  if (local.getDay() === 5) due = "第三次：信息筛选";
  return {
    weekId,
    weekday,
    due,
    monday: ymd(monday),
    sunday: ymd(sunday),
  };
}

function nextId(state) {
  const n = state.items.reduce((max, item) => Math.max(max, Number(String(item.id).replace(/\D/g, "")) || 0), 0);
  return `T${String(n + 1).padStart(3, "0")}`;
}

module.exports = { load, save, weekInfo, nextId, DATA_DIR, DATA_FILE };
