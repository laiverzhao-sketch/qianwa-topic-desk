const replyEl = document.getElementById("reply");
const cmdEl = document.getElementById("cmd");

const KINDS = ["流量型", "科普型", "人设型"];
const WEIGHTS = ["轻量级", "中量级", "重量级"];
const PLATFORMS = ["抖音", "哔哩哔哩", "小红书", "GitHub", "微博", "知乎", "百度"];
const WATCH_ACCOUNTS = ["影视飓风", "老师好我叫何同学", "亿点点不一样", "差评君", "先看评测", "老爸评测", "丁香医生", "毕导", "大狸子切切里"];
const STAGE_LABEL = {
  signal: "待讨论",
  pass1: "第一次留下",
  pass2: "第二次信息卡",
  selected: "本周做",
  standby: "常备",
  library: "已入素材库",
  advance: "继续推进",
  backup: "备用素材库",
  rejected: "不入库",
  self: "我补充的",
};

let currentState = null;
let libraryKindFilter = "全部";
let libraryWeightFilter = "全部";
let platformFilter = "全部";

function $(id) {
  return document.getElementById(id);
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function api(path, options) {
  const res = await fetch(path, options);
  if (res.status === 401) {
    location.href = "/login";
    throw new Error("需要登录");
  }
  return res.json();
}

async function run(text) {
  replyEl.textContent = `正在执行：${text}`;
  const result = await api("/api/command", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, from: "网页" }),
  });
  replyEl.textContent = result.reply || result.error || "没有返回结果";
  render(result.state);
}

async function review(id, action, extra = {}) {
  const result = await api("/api/review", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, action, from: "网页", ...extra }),
  });
  replyEl.textContent = result.reply || result.error || "筛选已更新";
  render(result.state);
}

function inferPlatform(item) {
  if (item.platform) return item.platform;
  const source = `${item.source || ""}`;
  if (source.includes("抖音")) return "抖音";
  if (source.includes("哔哩") || source.includes("B站")) return "哔哩哔哩";
  if (source.includes("小红书")) return "小红书";
  if (source.includes("GitHub")) return "GitHub";
  if (source.includes("重点账号") || WATCH_ACCOUNTS.includes(source)) return "重点账号";
  if (source.includes("科技资讯") || /IT之家|爱范儿|少数派|B站科技|B站知识/.test(source)) return "科技资讯";
  if (source.includes("微博")) return "微博";
  if (source.includes("知乎")) return "知乎";
  if (source.includes("百度")) return "百度";
  return "其他";
}

function renderWeek(state) {
  const week = state.week;
  $("weekbox").innerHTML = `
    <div><dt>本周</dt><dd>${week.weekId}</dd></div>
    <div><dt>日期</dt><dd>${week.monday} 至 ${week.sunday}</dd></div>
    <div><dt>今天</dt><dd>${week.weekday}</dd></div>
    <div><dt>当前节点</dt><dd>${week.due}</dd></div>
  `;
  const dueMap = { 1: week.weekday === "周一", 2: week.weekday === "周三", 3: week.weekday === "周五" };
  $("passes").innerHTML = `
    <div class="pass ${dueMap[1] ? "due" : ""}" data-pass="1"><strong>周一 · 热点讨论</strong><span>先看原文，再把热点收成问题。</span></div>
    <div class="pass ${dueMap[2] ? "due" : ""}" data-pass="2"><strong>周三 · 重点信息</strong><span>核对事实、依据和还缺的证据。</span></div>
    <div class="pass ${dueMap[3] ? "due" : ""}" data-pass="3"><strong>周五 · 信息筛选</strong><span>决定是否入库，并标类型和体量。</span></div>
  `;
}

function originalLink(item) {
  if (item.url) {
    const label = item.urlNote ? "搜原文" : "看原文";
    return `<a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  }
  const q = encodeURIComponent(item.title || item.question || "");
  return `<a href="https://www.baidu.com/s?wd=${q}" target="_blank" rel="noopener noreferrer">搜原文</a>`;
}

function actionButtons(item) {
  const kindButtons = KINDS.map(
    (kind) =>
      `<button type="button" class="chip kind-${kind} ${item.libraryKind === kind ? "on" : ""}" data-review="library" data-id="${item.id}" data-kind="${kind}" data-weight="${item.libraryWeight || "中量级"}">${kind}</button>`
  ).join("");
  const weightButtons = WEIGHTS.map(
    (weight) =>
      `<button type="button" class="chip ${item.libraryWeight === weight ? "on" : ""}" data-review="weight" data-id="${item.id}" data-kind="${item.libraryKind || "科普型"}" data-weight="${weight}">${weight}</button>`
  ).join("");
  const secondRound =
    item.stage === "library" || item.stage === "advance" || item.stage === "backup" || item.libraryKind
      ? `
    <button type="button" class="chip advance ${item.stage === "advance" ? "on" : ""}" data-review="advance" data-id="${item.id}">继续推进</button>
    <button type="button" class="chip backup ${item.stage === "backup" ? "on" : ""}" data-review="backup" data-id="${item.id}">放入备用</button>
  `
      : "";
  return `
    <button type="button" class="chip reject ${item.stage === "rejected" ? "on" : ""}" data-review="reject" data-id="${item.id}">不入库</button>
    ${kindButtons}
    ${weightButtons}
    ${secondRound}
  `;
}

function isLibraryItem(item) {
  return item.stage === "library" || item.stage === "advance" || (item.libraryKind && item.stage !== "backup" && item.stage !== "rejected");
}

function libraryTitle(item) {
  return item.question || item.title || "";
}

function row(item) {
  return `<article class="row">
    <div class="rank">${item.rank || ""}</div>
    <div>
      <b>${escapeHtml(item.title || item.question)}</b>
      ${item.excerpt ? `<p class="desc">${escapeHtml(item.excerpt)}</p>` : ""}
      <div class="meta">${escapeHtml(item.id)} · ${STAGE_LABEL[item.stage] || item.stage} · ${escapeHtml(item.source)}${item.libraryKind ? ` · ${escapeHtml(item.libraryKind)}/${escapeHtml(item.libraryWeight)}` : ""}</div>
      <div class="row-actions">${actionButtons(item)}</div>
    </div>
    <div class="row-side">${originalLink(item)}</div>
  </article>`;
}

function card(item) {
  return `<article class="card">
    <div><span class="stage-tag">${STAGE_LABEL[item.stage] || item.stage}</span><b>${escapeHtml(item.id)} ${escapeHtml(item.question || item.title)}</b></div>
    <div class="origin-title">原文标题：${escapeHtml(item.title || "无")}</div>
    <div class="card-meta"><small>${escapeHtml(inferPlatform(item))} · ${escapeHtml(item.category)} · ${escapeHtml(item.source)}${item.libraryKind ? ` · ${escapeHtml(item.libraryKind)} · ${escapeHtml(item.libraryWeight)}` : ""}</small></div>
    ${item.excerpt ? `<p class="excerpt">${escapeHtml(item.excerpt)}</p>` : ""}
    <div class="card-actions">
      ${originalLink(item)}
      ${actionButtons(item)}
    </div>
  </article>`;
}

function renderLibraryFilters() {
  const chips = ["全部", ...KINDS, ...WEIGHTS]
    .map((name) => {
      const on =
        name === "全部"
          ? libraryKindFilter === "全部" && libraryWeightFilter === "全部"
          : KINDS.includes(name)
            ? libraryKindFilter === name
            : libraryWeightFilter === name;
      return `<button type="button" class="chip ${on ? "on" : ""}" data-lib-filter="${name}">${name}</button>`;
    })
    .join("");
  $("lib-filters").innerHTML = chips;
}

function renderXhsLogin(state) {
  const ready = state.platforms && state.platforms.xiaohongshuReady;
  $("xhs-login").innerHTML = `
    <h3>接入小红书</h3>
    <p>${ready ? "小红书 Cookie 已保存。重新收集后，这一栏会换成热搜。" : "小红书热榜必须登录后才能取。抖音、B站、GitHub 不用你额外操作。"}</p>
    <ol>
      <li>用电脑打开 <a href="https://www.xiaohongshu.com/explore" target="_blank" rel="noopener noreferrer">xiaohongshu.com</a>，扫码登录。</li>
      <li>按 F12，打开 Console，输入 <code>copy(document.cookie)</code> 后回车。</li>
      <li>把复制到的内容贴到下面，点保存，再点「收集 小红书」。</li>
    </ol>
    <textarea id="xhs-cookie" placeholder="把小红书 Cookie 贴在这里"></textarea>
    <div class="collect-row" style="margin-top:8px">
      <button type="button" id="save-xhs">保存并收集小红书</button>
    </div>
  `;
}

function renderBoard(title, items, emptyText) {
  return `<section class="board">
    <div class="board-head"><strong>${title}</strong><span>${items.length} 条</span></div>
    ${items.length ? items.map(row).join("") : `<p class="empty">${emptyText}</p>`}
  </section>`;
}

function renderItems(state) {
  const weekId = state.week.weekId;
  const weekItems = state.items.filter((item) => item.weekId === weekId && item.origin !== "self" && !isLibraryItem(item) && item.stage !== "backup");
  const creatorItems = weekItems.filter((item) => inferPlatform(item) === "重点账号");
  const techItems = weekItems.filter((item) => inferPlatform(item) === "科技资讯");
  const hotItems = weekItems.filter((item) => !["重点账号", "科技资讯"].includes(inferPlatform(item)));
  const accounts = state.watchAccounts || WATCH_ACCOUNTS;
  $("creator-lanes").innerHTML = accounts
    .map((name) =>
      renderBoard(
        name,
        creatorItems.filter((item) => item.account === name || item.source === name).sort((a, b) => (a.rank || 99) - (b.rank || 99)),
        "这个账号这轮还没有取到更新。点「一键收集选题」。"
      )
    )
    .join("");
  const techSources = [...new Set(techItems.map((item) => item.source))];
  $("tech-lanes").innerHTML = techSources.length
    ? techSources
        .map((source) =>
          renderBoard(
            source,
            techItems.filter((item) => item.source === source).sort((a, b) => (a.rank || 99) - (b.rank || 99)),
            "这一栏还没有资讯。"
          )
        )
        .join("")
    : renderBoard("科技资讯", [], "还没有科技资讯。点「一键收集选题」。");

  const counts = Object.fromEntries(PLATFORMS.map((name) => [name, hotItems.filter((item) => inferPlatform(item) === name).length]));
  $("screen-count").textContent = `筛选池 ${hotItems.length} 条，已去掉文娱热点`;
  $("platform-tabs").innerHTML = ["全部", ...PLATFORMS]
    .map((name) => {
      const count = name === "全部" ? weekItems.length : counts[name] || 0;
      return `<button type="button" class="chip ${platformFilter === name ? "on" : ""}" data-platform-filter="${name}">${name} ${count}</button>`;
    })
    .join("");

  const visible = PLATFORMS.filter((name) => platformFilter === "全部" || platformFilter === name);
  $("screen-lanes").innerHTML = visible
    .map((name) => {
      const items = hotItems
        .filter((item) => inferPlatform(item) === name)
        .sort((a, b) => (a.rank || 99) - (b.rank || 99));
      const empty =
        name === "小红书" && !(state.platforms && state.platforms.xiaohongshuReady)
          ? `<p class="empty">小红书还没接入。按上面三步登录后保存 Cookie。</p>`
          : `<p class="empty">这一栏还没有热点。发送「收集 ${name === "哔哩哔哩" ? "B站" : name}」。</p>`;
      return `<section class="board">
        <div class="board-head"><strong>${name}</strong><span>${items.length} 条</span></div>
        ${items.length ? items.map(row).join("") : empty}
      </section>`;
    })
    .join("");

  renderXhsLogin(state);

  const libraryItems = state.items.filter(isLibraryItem);
  const filtered = libraryItems.filter((item) => {
    const kindOk = libraryKindFilter === "全部" || item.libraryKind === libraryKindFilter;
    const weightOk = libraryWeightFilter === "全部" || item.libraryWeight === libraryWeightFilter;
    return kindOk && weightOk;
  });
  renderLibraryFilters();
  $("library-list").innerHTML = filtered.length
    ? filtered.map(card).join("")
    : `<p class="empty">素材库还是空的。看完原文后，点流量型、科普型或人设型即可入库。</p>`;

  const backupItems = state.items.filter((item) => item.stage === "backup");
  $("backup-list").innerHTML = backupItems.length
    ? backupItems.map(card).join("")
    : `<p class="empty">备用素材库还是空的。素材库里点「放入备用」，这轮先不推进的题会到这里。</p>`;

  const selfItems = state.items.filter((item) => item.origin === "self" && item.stage === "self");
  $("self-list").innerHTML = selfItems.length
    ? selfItems.map(card).join("")
    : `<p class="empty">还没有自己补充的题。上面可以直接写一条。</p>`;
}

function renderCatalog(state, query = "") {
  const q = query.trim().toLowerCase();
  const match = (text) => !q || text.toLowerCase().includes(q);
  $("categories").innerHTML = state.catalog.categories
    .filter((c) => match(`${c.name} ${c.group} ${c.question} ${c.examples}`))
    .map((c) => `<li><b>${c.name}</b> · ${c.group}<small>${c.question}</small></li>`)
    .join("");
  $("sources").innerHTML = state.catalog.sources
    .filter((s) => match(`${s.name} ${s.kind} ${s.collect}`))
    .map((s) => `<li><b>${s.name}</b> · ${s.kind}<small>${s.collect}</small></li>`)
    .join("");
}

function render(state) {
  currentState = state;
  renderWeek(state);
  renderItems(state);
  renderCatalog(state, $("search").value);
}

function jumpToSection(id) {
  const target = $(id);
  if (!target) return;
  target.scrollIntoView({ behavior: "smooth", block: "start" });
}

function currentLibraryExportItems() {
  if (!currentState) return [];
  return currentState.items.filter(isLibraryItem).filter((item) => {
    const kindOk = libraryKindFilter === "全部" || item.libraryKind === libraryKindFilter;
    const weightOk = libraryWeightFilter === "全部" || item.libraryWeight === libraryWeightFilter;
    return kindOk && weightOk;
  });
}

async function exportLibraryTitles() {
  const title = $("export-title").value.trim() || `${(currentState && currentState.week.weekId) || ""} 素材库`.trim();
  const items = currentLibraryExportItems();
  const text = [title, "", ...(items.length ? items.map((item, index) => `${index + 1}. ${libraryTitle(item)}`) : ["（素材库还是空的）"])].join("\n");
  $("export-text").hidden = false;
  $("export-text").textContent = text;
  try {
    await navigator.clipboard.writeText(text);
    replyEl.textContent = `已导出 ${items.length} 条标题，并复制到剪贴板。`;
  } catch {
    replyEl.textContent = `已导出 ${items.length} 条标题。浏览器没允许自动复制，可直接从下面文本框复制。`;
  }
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${title.replace(/[\\/:*?"<>|]/g, "_")}.txt`;
  link.click();
  URL.revokeObjectURL(link.href);
}

$("run").addEventListener("click", () => run(cmdEl.value));
document.querySelectorAll("[data-collect]").forEach((btn) => {
  btn.addEventListener("click", () => run(btn.dataset.collect));
});
document.querySelectorAll("[data-jump]").forEach((btn) => {
  btn.addEventListener("click", () => jumpToSection(btn.dataset.jump));
});
$("export-library").addEventListener("click", exportLibraryTitles);
cmdEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter") run(cmdEl.value);
});
$("self-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const text = $("self-input").value.trim();
  const url = $("self-url").value.trim();
  if (!text) return;
  $("self-input").value = "";
  $("self-url").value = "";
  run(url ? `补充 ${text} | ${url}` : `补充 ${text}`);
});
$("search").addEventListener("input", async () => {
  const state = await api("/api/state");
  renderCatalog(state, $("search").value);
});

document.body.addEventListener("click", async (event) => {
  const reviewBtn = event.target.closest("[data-review]");
  if (reviewBtn) {
    review(reviewBtn.dataset.id, reviewBtn.dataset.review, {
      kind: reviewBtn.dataset.kind,
      weight: reviewBtn.dataset.weight,
    });
    return;
  }
  const platformBtn = event.target.closest("[data-platform-filter]");
  if (platformBtn && currentState) {
    platformFilter = platformBtn.dataset.platformFilter;
    renderItems(currentState);
    return;
  }
  const filterBtn = event.target.closest("[data-lib-filter]");
  if (filterBtn && currentState) {
    const name = filterBtn.dataset.libFilter;
    if (name === "全部") {
      libraryKindFilter = "全部";
      libraryWeightFilter = "全部";
    } else if (KINDS.includes(name)) {
      libraryKindFilter = libraryKindFilter === name ? "全部" : name;
    } else {
      libraryWeightFilter = libraryWeightFilter === name ? "全部" : name;
    }
    renderItems(currentState);
    return;
  }
  if (event.target.id === "save-xhs") {
    const cookie = $("xhs-cookie").value.trim();
    if (!cookie) {
      replyEl.textContent = "先把小红书 Cookie 贴进来。";
      return;
    }
    const saved = await api("/api/credentials", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ xiaohongshuCookie: cookie }),
    });
    if (!saved.ok) {
      replyEl.textContent = saved.error || "Cookie 没保存上。";
      return;
    }
    await run("收集 小红书");
  }
});

api("/api/state").then((state) => {
  render(state);
});
