const catalog = require("./catalog.json");
const { collectFromSources, loadCredentials, WATCH_ACCOUNTS } = require("./collect");
const { load, save, weekInfo, nextId } = require("./store");
const { persistLibrary } = require("./persist");

const HELP = [
  "可用指令：",
  "帮助",
  "收集                 一键收集热点、重点账号更新和科技资讯",
  "收集 抖音             只收指定平台",
  "一键收集             和「收集」相同，给网页按钮和其他模型用",
  "补充 新房刺鼻味从哪来   写入「我补充的」",
  "收入 知乎 | 充电到80%真的更护电池吗 | 3C数码",
  "查看                 看本周概况",
  "查看 补充 / 常备 / 来源 / 分类 / 本周做",
  "热点讨论 或 第一次筛选",
  "重点信息 或 第二次筛选",
  "信息筛选 或 第三次筛选",
  "纳入筛选 T061        把我补充的题送进三次筛选",
  "留下 T012            第一次讨论后留下",
  "入选 T012            第三次定为这周做",
  "常备 T012",
  "不做 T012 纯娱乐",
  "改写 T012 成 这件事和普通人有什么关系？",
  "补原文               给已有题目补上可跳转的原文链接",
  "入库 T012 流量型 轻量级",
  "不入库 T012",
  "推进 T012            素材库二筛后继续推进",
  "备用 T012            素材库二筛后放进备用素材库",
  "查看 素材库 / 备用",
  "导出 素材库           导出当前素材库标题",
].join("\n");

const LIBRARY_KINDS = ["流量型", "科普型", "人设型"];
const LIBRARY_WEIGHTS = ["轻量级", "中量级", "重量级"];

function now() {
  return new Date().toISOString();
}

function knowledgeScore(item) {
  const text = `${item.title} ${item.question}`;
  let score = 0;
  if (/[？?]|吗|怎么|为什么|哪|什么|是不是|如何/.test(text)) score += 3;
  if (/AI|手机|充电|电池|甲醛|空调|食品|热量|开源|辟谣|降雪|电费/.test(text)) score += 2;
  if (item.heat === "靠前") score += 1;
  if (/情怀|力量|活力|致歉|领袖|宣传/.test(text)) score -= 3;
  if (/到底是怎么回事？$/.test(item.question) && !/[？?吗怎么为什么如何]/.test(item.title)) score -= 1;
  return score;
}

function guessCategory(text) {
  const rules = [
    ["饮食与食品安全", /吃|热量|食品|菜|糖|咖啡|奶茶|隔夜/],
    ["健康与身体常识", /睡|腰|步|维生素|养生|身体/],
    ["家居装修与居住", /房|装修|租|收纳|甲醛|新房/],
    ["室内环境与空气", /甲醛|除湿|空气|返潮|噪音/],
    ["家电与用电", /空调|电费|插座|冰箱|洗衣机/],
    ["3C数码", /手机|充电|电池|耳机|电脑|芯片/],
    ["AI与数字工具", /AI|模型|ChatGPT|开源项目/],
    ["软件与效率工具", /微信|App|软件|系统|浏览器/],
    ["消费与价格", /价格|降价|促销|值得买|税/],
    ["汽车与出行", /车|续航|智驾|通勤/],
    ["辟谣与信息核实", /谣言|真的吗|辟谣|假的/],
    ["天气节气与出行", /降温|暴雨|节气|回南天|雪/],
    ["社会热点补课", /热搜|通报|演员|政策/],
  ];
  for (const [name, re] of rules) {
    if (re.test(text)) return name;
  }
  return "社会热点补课";
}

function toQuestion(title) {
  if (/[？?]$/.test(title) || /吗|怎么|为什么|哪|什么|是不是/.test(title)) {
    return /[？?]$/.test(title) ? title : `${title}？`;
  }
  return `${title}，到底是怎么回事？`;
}

function findItems(state, token) {
  const q = token.trim();
  if (!q) return [];
  const byId = state.items.filter((item) => item.id.toLowerCase() === q.toLowerCase());
  if (byId.length) return byId;
  return state.items.filter((item) => `${item.title} ${item.question}`.includes(q));
}

function weekItems(state, weekId) {
  return state.items.filter((item) => item.weekId === weekId);
}

function addLog(state, from, text, reply) {
  state.logs.unshift({ at: now(), from: from || "网页", text, reply: reply.slice(0, 400) });
  state.logs = state.logs.slice(0, 80);
}

function summarize(state) {
  const week = weekInfo();
  const items = weekItems(state, week.weekId);
  const self = state.items.filter((item) => item.origin === "self" && item.weekId === week.weekId);
  const selected = items.filter((item) => item.stage === "selected");
  return [
    `${week.weekId} ${week.monday} 至 ${week.sunday}，今天${week.weekday}，当前节点：${week.due}`,
    `本周信号 ${items.filter((i) => i.origin === "collect").length} 条，我补充 ${self.length} 条，本周做 ${selected.length} 条。`,
  ].join("\n");
}

function formatItem(item) {
  const link = item.url ? ` · ${item.url}` : "";
  const lib = item.libraryKind ? ` · ${item.libraryKind}/${item.libraryWeight || "中量级"}` : "";
  return `${item.id} [${item.stage}] ${item.question || item.title} · ${item.category} · ${item.source}${lib}${link}`;
}

function applyLibrary(item, kind, weight) {
  item.stage = "library";
  item.libraryKind = LIBRARY_KINDS.includes(kind) ? kind : item.libraryKind || "科普型";
  item.libraryWeight = LIBRARY_WEIGHTS.includes(weight) ? weight : item.libraryWeight || "中量级";
  item.notes = `已入素材库：${item.libraryKind} · ${item.libraryWeight}`;
}

function applyAdvance(item) {
  if (!item.libraryKind) applyLibrary(item, "科普型", item.libraryWeight || "中量级");
  item.stage = "advance";
  item.notes = `继续推进：${item.libraryKind} · ${item.libraryWeight || "中量级"}`;
}

function applyBackup(item) {
  if (!item.libraryKind) applyLibrary(item, "科普型", item.libraryWeight || "中量级");
  item.stage = "backup";
  item.notes = `已入备用素材库：${item.libraryKind} · ${item.libraryWeight || "中量级"}`;
}

function libraryItemsOf(state) {
  return state.items.filter((item) => item.stage === "library" || item.stage === "advance" || (item.libraryKind && item.stage !== "backup" && item.stage !== "rejected"));
}

function backupItemsOf(state) {
  return state.items.filter((item) => item.stage === "backup");
}

function exportLibraryText(state, title) {
  const heading = String(title || "").trim() || `${weekInfo().weekId} 素材库`;
  const lines = libraryItemsOf(state).map((item, index) => `${index + 1}. ${item.question || item.title}`);
  return [heading, "", ...(lines.length ? lines : ["（素材库还是空的）"])].join("\n");
}

function fallbackOriginalUrl(item) {
  const q = encodeURIComponent(item.title || item.question || "");
  if (!q) return "";
  const source = `${item.platform || ""} ${item.source || ""}`;
  if (source.includes("抖音")) return `https://www.douyin.com/search/${q}`;
  if (source.includes("哔哩") || source.includes("B站")) return `https://search.bilibili.com/all?keyword=${q}`;
  if (source.includes("小红书")) return `https://www.xiaohongshu.com/search_result?keyword=${q}`;
  if (source.includes("GitHub")) return `https://github.com/search?q=${q}`;
  if (source.includes("微博")) return `https://s.weibo.com/weibo?q=${q}`;
  if (source.includes("知乎")) return `https://www.zhihu.com/search?type=content&q=${q}`;
  if (source.includes("百度")) return `https://www.baidu.com/s?wd=${q}`;
  return `https://www.baidu.com/s?wd=${q}`;
}

function isGenericUrl(url) {
  return !url || url === "https://tophub.today/" || url.includes("top.baidu.com/board");
}

async function refreshOriginals(state) {
  const collected = await collectFromSources("全部");
  let updated = 0;
  for (const item of state.items) {
    const hit = collected.items.find((row) => row.title === item.title);
    const nextUrl = (hit && hit.url) || "";
    if (nextUrl && (isGenericUrl(item.url) || item.url !== nextUrl)) {
      item.url = nextUrl;
      updated++;
    }
    if (hit && hit.excerpt && item.excerpt !== hit.excerpt) item.excerpt = hit.excerpt;
    if (isGenericUrl(item.url)) {
      item.url = fallbackOriginalUrl(item);
      item.urlNote = "原帖已不在当前榜上，先跳到对应平台的原文搜索页";
      updated++;
    }
  }
  return { updated, results: collected.results };
}

async function runCommand(text, from) {
  const raw = String(text || "").trim();
  const state = load();
  const week = weekInfo();
  if (!raw) return { ok: false, reply: "先输入一条指令。发送「帮助」可看全部指令。", state: publicState(state) };

  let reply = "";

  if (/^(帮助|help|\?)$/i.test(raw)) {
    reply = HELP;
  } else if (/^(收集|一键收集)/.test(raw)) {
    const which = raw.replace(/^(收集|一键收集)/, "").trim() || "全部";
    const collected = await collectFromSources(which);
    const replacing = new Set(collected.results.map((result) => result.name));
    const fullRefresh = which === "全部";
    state.items = state.items.filter((item) => {
      const keep = item.libraryKind || ["library", "backup", "advance"].includes(item.stage);
      if (!(item.weekId === week.weekId && item.origin === "collect" && !keep)) return true;
      if (fullRefresh) return false;
      return !replacing.has(item.platform);
    });
    let added = 0;
    for (const row of collected.items) {
      state.items.push({
        id: nextId(state),
        weekId: week.weekId,
        origin: "collect",
        stage: "signal",
        platform: row.platform,
        account: row.account || "",
        title: row.title,
        question: row.question || toQuestion(row.title),
        category: guessCategory(`${row.title} ${row.excerpt || ""}`),
        source: row.source,
        url: row.url || "",
        excerpt: row.excerpt || "",
        heat: row.rank <= 5 ? "靠前" : "在榜",
        heatValue: row.heatValue || 0,
        rank: row.rank,
        notes: "",
        libraryKind: "",
        libraryWeight: "",
        createdAt: now(),
        from: from || "网页",
      });
      added++;
    }
    const failed = collected.results
      .filter((r) => !r.ok)
      .map((r) => `${r.name}：${r.needsLogin ? "需要登录后接入" : "未取到"}（${r.error}）`);
    reply = [
      `已重新收集 ${added} 条。文娱热点已筛掉 ${collected.dropped || 0} 条。`,
      ...collected.results.map((r) => `${r.name}：${r.ok ? r.items.length + " 条" : "未取到"}`),
      ...failed,
      summarize(state),
    ].join("\n");
  } else if (/^补原文/.test(raw)) {
    const refreshed = await refreshOriginals(state);
    reply = `已补原文链接 ${refreshed.updated} 条。点题目上的「看原文」就能跳转。`;
  } else if (/^补充/.test(raw)) {
    const body = raw.replace(/^补充/, "").trim();
    const parts = body.split("|").map((p) => p.trim());
    const title = parts[0];
    if (!title) {
      reply = "补充后面要写题目，例如：补充 新房刺鼻味从哪来 | https://原文链接";
    } else {
      const item = {
        id: nextId(state),
        weekId: week.weekId,
        origin: "self",
        stage: "self",
        title,
        question: toQuestion(title),
        category: guessCategory(title),
        source: "我补充的",
        url: parts[1] || "",
        excerpt: "",
        heat: "自补",
        notes: "",
        libraryKind: "",
        libraryWeight: "",
        createdAt: now(),
        from: from || "网页",
      };
      state.items.push(item);
      reply = `已写入我补充的：${formatItem(item)}`;
    }
  } else if (/^收入/.test(raw)) {
    const body = raw.replace(/^收入/, "").trim();
    const parts = body.split("|").map((p) => p.trim());
    if (parts.length < 2) {
      reply = "收入格式：收入 来源 | 问题 | 分类 | 原文链接";
    } else {
      const item = {
        id: nextId(state),
        weekId: week.weekId,
        origin: from && from !== "网页" ? "bot" : "collect",
        stage: "signal",
        title: parts[1],
        question: toQuestion(parts[1]),
        category: parts[2] && !/^https?:/i.test(parts[2]) ? parts[2] : guessCategory(parts[1]),
        source: parts[0],
        url: parts.find((part) => /^https?:/i.test(part)) || "",
        excerpt: "",
        heat: "指令收入",
        notes: "",
        libraryKind: "",
        libraryWeight: "",
        createdAt: now(),
        from: from || "网页",
      };
      state.items.push(item);
      reply = `已收入：${formatItem(item)}`;
    }
  } else if (/^查看/.test(raw) || raw === "状态") {
    const what = raw.replace(/^查看/, "").trim();
    const items = weekItems(state, week.weekId);
    if (!what) reply = summarize(state);
    else if (what.includes("补充")) {
      const list = items.filter((i) => i.origin === "self");
      reply = list.length ? list.map(formatItem).join("\n") : "这周还没有自己补充的题。发送：补充 题目";
    } else if (what.includes("常备")) {
      const list = state.items.filter((i) => i.stage === "standby");
      reply = list.length ? list.map(formatItem).join("\n") : "常备库还是空的。";
    } else if (what.includes("备用")) {
      const list = backupItemsOf(state);
      reply = list.length ? list.map(formatItem).join("\n") : "备用素材库还是空的。素材库里点「放入备用」。";
    } else if (what.includes("素材库")) {
      const list = libraryItemsOf(state);
      reply = list.length ? list.map(formatItem).join("\n") : "素材库还是空的。先看原文，再点流量型、科普型或人设型。";
    } else if (what.includes("本周做") || what.includes("入选")) {
      const list = items.filter((i) => i.stage === "selected");
      reply = list.length ? list.map(formatItem).join("\n") : "这周还没有定下要做的题。";
    } else if (what.includes("来源")) {
      reply = catalog.sources.map((s) => `${s.name} · ${s.kind} · ${s.cadence}`).join("\n");
    } else if (what.includes("分类")) {
      reply = catalog.categories.map((c) => `${c.group} / ${c.name}：${c.question}`).join("\n");
    } else {
      reply = items.length ? items.map(formatItem).join("\n") : "本周还没有题目。先发送「收集」或「补充」。";
    }
  } else if (/热点讨论|第一次筛选/.test(raw)) {
    const signals = weekItems(state, week.weekId).filter((i) => i.origin !== "self" && (i.stage === "signal" || i.stage === "pass1"));
    const ranked = [...signals].sort((a, b) => knowledgeScore(b) - knowledgeScore(a));
    ranked.forEach((item, index) => {
      const keep = index < 20 && knowledgeScore(item) >= 1;
      item.stage = keep ? "pass1" : "signal";
      item.pass1 = keep ? "建议留下" : "先看着";
    });
    const keep = ranked.filter((i) => i.stage === "pass1");
    reply = [
      "第一次：热点讨论。只把热点收成问题，不定最终题。",
      `本周信号 ${signals.length} 条，按相对规则先建议留下 ${keep.length} 条。`,
      ...keep.map(formatItem),
      "要改结果，发送：留下 T012  或  不做 T012 原因",
    ].join("\n");
  } else if (/重点信息|第二次筛选/.test(raw)) {
    const pool = weekItems(state, week.weekId).filter((i) => i.stage === "pass1" || i.stage === "pass2");
    pool.forEach((item) => {
      item.stage = "pass2";
      item.notes = item.notes || `待核对：${item.question} 的依据、争议点和还缺的证据。`;
    });
    reply = [
      "第二次：重点信息讨论。判断值不值得讲，不因为热度高就直接保留。",
      `进入信息卡 ${pool.length} 条。我补充的题仍留在单独一栏，需要时发送「纳入筛选」加上题号。`,
      ...pool.slice(0, 20).map(formatItem),
    ].join("\n");
  } else if (/信息筛选|第三次筛选/.test(raw)) {
    const pool = weekItems(state, week.weekId).filter((i) => i.stage === "pass2");
    const ranked = [...pool].sort((a, b) => knowledgeScore(b) - knowledgeScore(a));
    const picked = [];
    const used = new Set();
    for (const item of ranked) {
      if (picked.length >= 5) break;
      if (knowledgeScore(item) < 2) continue;
      if (used.has(item.category) && picked.length >= 3) continue;
      picked.push(item);
      used.add(item.category);
    }
    pool.forEach((item) => {
      if (picked.includes(item)) {
        item.stage = "selected";
        item.notes = `先说结论，再讲最多 3 个重点。制作方式：图示 / 录屏 / 数据图。`;
      } else if (item.stage !== "rejected") {
        item.stage = "standby";
      }
    });
    reply = [
      "第三次：信息筛选。按频道条件收成这周要做的题。",
      `本周做 ${picked.length} 条，其余适合的放进常备库。`,
      ...picked.map(formatItem),
      "要改结果，发送：入选 T012 / 常备 T012 / 不做 T012 原因",
    ].join("\n");
  } else if (/^纳入筛选/.test(raw)) {
    const token = raw.replace(/^纳入筛选/, "").trim();
    const found = findItems(state, token).filter((item) => item.origin === "self");
    if (!found.length) reply = `没有找到可纳入筛选的自补题「${token}」。`;
    else {
      found.forEach((item) => {
        item.stage = "pass1";
      });
      reply = found.map((item) => `已纳入筛选 ${formatItem(item)}`).join("\n");
    }
  } else if (/^留下/.test(raw)) {
    const token = raw.replace(/^留下/, "").trim();
    const found = findItems(state, token);
    if (!found.length) reply = `没有找到「${token}」。`;
    else {
      found.forEach((item) => {
        item.stage = "pass1";
      });
      reply = found.map((item) => `已留下 ${formatItem(item)}`).join("\n");
    }
  } else if (/^入库/.test(raw)) {
    const parts = raw.replace(/^入库/, "").trim().split(/\s+/);
    const found = findItems(state, parts[0] || "");
    if (!found.length) reply = `没有找到「${parts[0] || ""}」。`;
    else {
      found.forEach((item) => applyLibrary(item, parts[1], parts[2]));
      reply = found.map((item) => `已入素材库 ${formatItem(item)}`).join("\n");
    }
  } else if (/^推进/.test(raw)) {
    const token = raw.replace(/^推进/, "").trim();
    const found = findItems(state, token);
    if (!found.length) reply = `没有找到「${token}」。`;
    else {
      found.forEach((item) => applyAdvance(item));
      reply = found.map((item) => `已继续推进 ${formatItem(item)}`).join("\n");
    }
  } else if (/^备用/.test(raw)) {
    const token = raw.replace(/^备用/, "").trim();
    const found = findItems(state, token);
    if (!found.length) reply = `没有找到「${token}」。`;
    else {
      found.forEach((item) => applyBackup(item));
      reply = found.map((item) => `已放入备用素材库 ${formatItem(item)}`).join("\n");
    }
  } else if (/^导出/.test(raw)) {
    const title = raw.replace(/^导出/, "").replace(/^素材库/, "").trim();
    reply = exportLibraryText(state, title);
  } else if (/^不入库/.test(raw)) {
    const token = raw.replace(/^不入库/, "").trim();
    const found = findItems(state, token);
    if (!found.length) reply = `没有找到「${token}」。`;
    else {
      found.forEach((item) => {
        item.stage = "rejected";
        item.libraryKind = "";
        item.libraryWeight = "";
        item.notes = "不入库";
      });
      reply = found.map((item) => `已标为不入库 ${formatItem(item)}`).join("\n");
    }
  } else if (/^入选/.test(raw)) {
    const token = raw.replace(/^入选/, "").trim();
    const found = findItems(state, token);
    if (!found.length) reply = `没有找到「${token}」。`;
    else {
      found.forEach((item) => {
        item.stage = "selected";
      });
      reply = found.map((item) => `已定为本周做 ${formatItem(item)}`).join("\n");
    }
  } else if (/^常备/.test(raw)) {
    const token = raw.replace(/^常备/, "").trim();
    const found = findItems(state, token);
    if (!found.length) reply = `没有找到「${token}」。`;
    else {
      found.forEach((item) => {
        item.stage = "standby";
      });
      reply = found.map((item) => `已放进常备库 ${formatItem(item)}`).join("\n");
    }
  } else if (/^不做/.test(raw)) {
    const body = raw.replace(/^不做/, "").trim();
    const [token, ...reasonParts] = body.split(/\s+/);
    const found = findItems(state, token);
    if (!found.length) reply = `没有找到「${token}」。`;
    else {
      const reason = reasonParts.join(" ") || "未写原因";
      found.forEach((item) => {
        item.stage = "rejected";
        item.notes = `不做：${reason}`;
      });
      reply = found.map((item) => `已记下不做 ${formatItem(item)}`).join("\n");
    }
  } else if (/^改写/.test(raw)) {
    const match = raw.match(/^改写\s+(\S+)\s+成\s+(.+)$/);
    if (!match) reply = "改写格式：改写 T012 成 这件事到底怎么回事？";
    else {
      const found = findItems(state, match[1]);
      if (!found.length) reply = `没有找到「${match[1]}」。`;
      else {
        found[0].question = match[2].trim();
        found[0].category = guessCategory(found[0].question);
        reply = `已改写 ${formatItem(found[0])}`;
      }
    }
  } else {
    reply = `听不懂「${raw}」。发送「帮助」查看指令。也可以直接「补充 题目」。`;
  }

  addLog(state, from, raw, reply);
  save(state);
  try {
    await persistLibrary();
  } catch (err) {
    reply = `${reply}\n这次改动已写在当前页面，但长期保存失败：${err.message}`;
  }
  return { ok: true, reply, state: publicState(state) };
}

function publicState(state) {
  const week = weekInfo();
  return {
    week,
    catalog: {
      sourceCount: catalog.sources.length,
      categoryCount: catalog.categories.length,
      sources: catalog.sources,
      categories: catalog.categories,
    },
    items: state.items,
    logs: state.logs.slice(0, 12),
    updatedAt: state.updatedAt,
    help: HELP,
    platforms: {
      xiaohongshuReady: Boolean((loadCredentials().xiaohongshuCookie || "").trim()),
    },
    watchAccounts: WATCH_ACCOUNTS.map((item) => item.name),
  };
}

function getState() {
  return publicState(load());
}

async function reviewItem(payload) {
  const state = load();
  const item = state.items.find((row) => row.id === payload.id);
  if (!item) return { ok: false, reply: "没有这条题目。", state: publicState(state) };
  if (payload.action === "reject") {
    item.stage = "rejected";
    item.libraryKind = "";
    item.libraryWeight = "";
    item.notes = "不入库";
  } else if (payload.action === "library") {
    applyLibrary(item, payload.kind, payload.weight);
  } else if (payload.action === "weight") {
    applyLibrary(item, item.libraryKind || payload.kind, payload.weight);
  } else if (payload.action === "advance") {
    applyAdvance(item);
  } else if (payload.action === "backup") {
    applyBackup(item);
  } else {
    return { ok: false, reply: "未知筛选动作。", state: publicState(state) };
  }
  const reply = formatItem(item);
  addLog(state, payload.from || "网页", `筛选 ${item.id}`, reply);
  save(state);
  try {
    await persistLibrary();
  } catch (err) {
    return { ok: true, reply: `${reply}\n这次筛选已写在当前页面，但长期保存失败：${err.message}`, state: publicState(state) };
  }
  return { ok: true, reply, state: publicState(state) };
}

module.exports = { runCommand, getState, reviewItem, HELP, refreshOriginals, exportLibraryText };
