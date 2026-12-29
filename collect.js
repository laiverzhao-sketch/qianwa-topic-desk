const fs = require("fs");
const path = require("path");
const vm = require("vm");

const UA = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0 Safari/537.36",
  Accept: "application/json,text/html;q=0.9,*/*;q=0.8",
};

const CRED_FILE = path.join(process.env.DATA_DIR || path.join(__dirname, "data"), "credentials.json");

const WATCH_ACCOUNTS = [
  { name: "影视飓风", mid: "946974" },
  { name: "老师好我叫何同学", mid: "163637592" },
  { name: "亿点点不一样", mid: "407054668" },
  { name: "差评君", mid: "19319172" },
  { name: "先看评测", mid: "483311105" },
  { name: "老爸评测", mid: "347667464" },
  { name: "丁香医生", mid: "15982391" },
  { name: "毕导", mid: "254463269" },
  { name: "大狸子切切里", mid: "471303350" },
];

const ENTERTAINMENT_RE =
  /明星|艺人|演员|爱豆|偶像|男团|女团|选秀|综艺|真人秀|恋综|剧宣|恋情|离婚|出轨|塌房|应援|演唱会|红毯|八卦|绯闻|杀青|路透|追剧|春晚|春节联欢|晚会|电视剧|剧版|粉丝|新番|番剧|动画MV|票房|主演|电影|影视|剧集|观后感|短剧|网剧|妆容|转场挑战|喜羊羊|金晨|董宇辉|李乃文|C罗|凯尔特人|骑士|连胜|夺冠|Coke杯|运动会奖金|武侠片|家庭条件|本豪|尔豪/;
const KEEP_IF_TECH_RE = /手机|芯片|电池|数码|测评|科普|电脑|相机|3C|软件|系统/;
const CELEB_CORE_RE = /明星|艺人|演员|综艺|电影|电视剧|影视|金晨|董宇辉|李乃文/;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchText(url, extra = {}, tries = 3) {
  let lastError;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { ...UA, ...extra } });
      const text = await res.text();
      if (!res.ok) throw new Error(`${url} ${res.status}`);
      return text;
    } catch (err) {
      lastError = err;
      await sleep(400 * (i + 1));
    }
  }
  throw lastError;
}

async function fetchJson(url, extra = {}) {
  return JSON.parse(await fetchText(url, extra));
}

function decodeEntities(text) {
  return String(text || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

function decode(text) {
  let value = String(text || "").replace(/<!\[CDATA\[|\]\]>/g, "");
  value = decodeEntities(value).replace(/<[^>]+>/g, " ");
  value = decodeEntities(value).replace(/<[^>]+>/g, " ");
  return value.replace(/\\u002F/g, "/").replace(/\s+/g, " ").trim();
}

async function translateToZh(text) {
  const raw = String(text || "").trim();
  if (!raw) return "";
  if (!/[A-Za-z]{3,}/.test(raw)) return raw;
  for (let i = 0; i < 3; i++) {
    try {
      const url =
        "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=" +
        encodeURIComponent(raw);
      const data = await fetchJson(url);
      const translated = ((data && data[0]) || []).map((part) => part && part[0]).filter(Boolean).join("");
      if (translated && translated !== raw) return decode(translated);
    } catch {
      await sleep(400 * (i + 1));
    }
  }
  try {
    const data = await fetchJson(
      "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(raw) + "&langpair=en|zh-CN"
    );
    const translated = data && data.responseData && data.responseData.translatedText;
    if (translated && translated !== raw && !/MYMEMORY WARNING/i.test(translated)) return decode(translated);
  } catch {
    // keep the original text if both translators fail
  }
  return raw;
}

function loadCredentials() {
  if (!fs.existsSync(CRED_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(CRED_FILE, "utf8"));
  } catch {
    return {};
  }
}

function saveCredentials(next) {
  fs.mkdirSync(path.dirname(CRED_FILE), { recursive: true });
  fs.writeFileSync(CRED_FILE, JSON.stringify(next, null, 2), "utf8");
}

function heatText(value) {
  const n = Number(value);
  if (!n) return "";
  if (n >= 10000) return `${(n / 10000).toFixed(n >= 1000000 ? 0 : 1)}万`;
  return String(n);
}

function isEntertainment(item) {
  if (["GitHub", "重点账号", "科技资讯"].includes(item.platform)) return false;
  const text = `${item.title || ""} ${item.excerpt || ""}`;
  if (!ENTERTAINMENT_RE.test(text)) return false;
  if (CELEB_CORE_RE.test(text)) return true;
  return !KEEP_IF_TECH_RE.test(text);
}

async function collectDouyin() {
  const data = await fetchJson("https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/");
  return (data.word_list || []).slice(0, 20).map((row, index) => ({
    platform: "抖音",
    title: decode(row.word),
    source: "抖音热点榜",
    rank: index + 1,
    url: `https://www.douyin.com/search/${encodeURIComponent(row.word)}`,
    excerpt: row.hot_value ? `热度 ${heatText(row.hot_value)}` : "",
    heatValue: row.hot_value || 0,
  }));
}

async function collectBilibili() {
  const hot = await fetchJson("https://s.search.bilibili.com/main/hotword");
  const popular = await fetchJson("https://api.bilibili.com/x/web-interface/popular?ps=12&pn=1");
  const items = (hot.list || []).slice(0, 15).map((row, index) => ({
    platform: "哔哩哔哩",
    title: decode(row.show_name || row.keyword),
    source: "B站热搜",
    rank: index + 1,
    url: `https://search.bilibili.com/all?keyword=${encodeURIComponent(row.keyword || row.show_name)}`,
    excerpt: row.heat_score ? `热度 ${heatText(row.heat_score)}` : "",
    heatValue: row.heat_score || 0,
  }));
  for (const video of (popular.data && popular.data.list) || []) {
    items.push({
      platform: "哔哩哔哩",
      title: decode(video.title),
      source: "B站热门",
      rank: items.length + 1,
      url: `https://www.bilibili.com/video/${video.bvid}`,
      excerpt: video.desc
        ? decode(video.desc).slice(0, 120)
        : video.stat
          ? `播放 ${heatText(video.stat.view)} · ${video.owner ? video.owner.name : ""}`
          : "",
      heatValue: video.stat ? video.stat.view : 0,
    });
  }
  return items;
}

async function enrichGithubRepo(repo) {
  try {
    const data = await fetchJson(`https://api.github.com/repos/${repo}`, {
      Accept: "application/vnd.github+json",
    });
    return {
      description: decode(data.description || ""),
      language: data.language || "",
      stars: data.stargazers_count || 0,
      homepage: data.homepage || "",
      topics: (data.topics || []).slice(0, 6).join(" / "),
    };
  } catch {
    return null;
  }
}

async function collectGithub() {
  const html = await fetchText("https://github.com/trending");
  const articles = html.split('<article class="Box-row">').slice(1);
  const items = [];
  for (const [index, block] of articles.slice(0, 15).entries()) {
    const repo = ((block.match(/<h2[\s\S]*?href="\/([^"]+)"/) || [])[1] || "").trim();
    if (!repo || repo.startsWith("login")) continue;
    const desc = decode((block.match(/<p class="col-9[^"]*"[^>]*>([\s\S]*?)<\/p>/) || [])[1] || "");
    const lang = decode((block.match(/itemprop="programmingLanguage">([^<]+)/) || [])[1] || "");
    const starsToday = decode((block.match(/([\d,]+)\s*stars today/) || [])[1] || "");
    const extra = await enrichGithubRepo(repo);
    const description = (extra && extra.description) || desc;
    const language = (extra && extra.language) || lang;
    const descriptionZh = await translateToZh(description);
    await sleep(250);
    const bits = [
      descriptionZh || "这个仓库暂时没有公开简介",
      language ? `语言 ${language}` : "",
      starsToday ? `今日 +${starsToday} star` : "",
      extra && extra.stars ? `总 star ${heatText(extra.stars)}` : "",
      extra && extra.topics ? extra.topics : "",
    ].filter(Boolean);
    items.push({
      platform: "GitHub",
      title: repo,
      question: descriptionZh ? `${repo}：${descriptionZh}` : `${repo} 这个开源项目是做什么的？`,
      source: "GitHub Trending",
      rank: items.length + 1,
      url: `https://github.com/${repo}`,
      excerpt: bits.join(" · "),
      heatValue: 16 - index,
    });
  }
  return items;
}

async function collectWeibo() {
  const html = await fetchText("https://tophub.today/");
  return parseTophubBoard(html, "微博", "微博热搜");
}

async function collectZhihu() {
  const html = await fetchText("https://tophub.today/");
  return parseTophubBoard(html, "知乎", "知乎热榜");
}

function parseTophubBoard(html, boardKey, sourceName) {
  const cards = html.split('class="cc-cd"').slice(1);
  const items = [];
  for (const card of cards) {
    const nameMatch = card.match(/cc-cd-lb[\s\S]*?<span>([\s\S]*?)<\/span>/);
    const board = decode(nameMatch ? nameMatch[1] : "");
    if (!board.includes(boardKey)) continue;
    const rows = [
      ...card.matchAll(
        /<a href="(https?:\/\/[^"]+)"[^>]*>[\s\S]*?<span class="t">([\s\S]*?)<\/span>(?:[\s\S]*?<span class="e">([\s\S]*?)<\/span>)?/g
      ),
    ];
    rows.slice(0, 15).forEach((row, index) => {
      items.push({
        platform: boardKey === "哔哩哔哩" ? "哔哩哔哩" : boardKey,
        title: decode(row[2]),
        source: sourceName,
        rank: index + 1,
        url: decode(row[1]),
        excerpt: decode(row[3] || ""),
        heatValue: 16 - index,
      });
    });
  }
  return items;
}

async function collectBaidu() {
  const html = await fetchText("https://top.baidu.com/board?tab=realtime");
  const seen = new Set();
  const items = [];
  for (const match of html.matchAll(/\{[^{}]*"word":"([^"]+)"[^{}]*\}/g)) {
    const title = decode(match[1]);
    if (!title || seen.has(title)) continue;
    seen.add(title);
    const block = match[0];
    const rawUrl = (block.match(/"rawUrl":"([^"]+)"/) || [])[1] || "";
    const desc = decode((block.match(/"desc":"([^"]*)"/) || [])[1] || "");
    const hot = (block.match(/"hotScore":"([^"]+)"/) || [])[1] || "";
    items.push({
      platform: "百度",
      title,
      source: "百度热搜",
      rank: items.length + 1,
      url: decode(rawUrl) || `https://www.baidu.com/s?wd=${encodeURIComponent(title)}`,
      excerpt: desc || (hot ? `热度 ${heatText(hot)}` : ""),
      heatValue: Number(hot) || 0,
    });
    if (items.length >= 15) break;
  }
  return items;
}

async function collectXiaohongshu() {
  const cookie = (loadCredentials().xiaohongshuCookie || "").replace(/^Cookie:\s*/i, "").trim();
  if (!cookie) {
    const err = new Error("需要登录小红书后提供 Cookie");
    err.needsLogin = true;
    throw err;
  }
  const headers = {
    Cookie: cookie,
    Referer: "https://www.xiaohongshu.com/",
    Origin: "https://www.xiaohongshu.com",
  };
  const urls = [
    "https://edith.xiaohongshu.com/api/sns/web/v1/search/hotlist",
    "https://edith.xiaohongshu.com/api/sns/web/v1/search/trending/query?source=Explore",
    "https://edith.xiaohongshu.com/api/sns/v1/search/hot_list",
  ];
  let lastError;
  for (const url of urls) {
    try {
      const data = await fetchJson(url, headers);
      const list =
        (data.data && (data.data.items || data.data.hot_list || data.data.queries)) ||
        data.items ||
        [];
      const items = list
        .slice(0, 20)
        .map((row, index) => {
          const title = decode(row.title || row.keyword || row.name || row.query || row.word);
          return {
            platform: "小红书",
            title,
            source: "小红书热搜",
            rank: index + 1,
            url: row.url || `https://www.xiaohongshu.com/search_result?keyword=${encodeURIComponent(title)}`,
            excerpt: row.hot_value || row.score || row.view_count ? `热度 ${row.hot_value || row.score || row.view_count}` : "",
            heatValue: Number(row.hot_value || row.score || 0),
          };
        })
        .filter((item) => item.title);
      if (items.length) return items;
      lastError = new Error("小红书热榜返回为空，Cookie 可能已失效");
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error("小红书热榜未取到");
}

function readPinia(html) {
  const start = html.indexOf("window.__pinia=");
  if (start < 0) return null;
  const end = html.indexOf("</script>", start);
  const sandbox = { window: {} };
  vm.runInNewContext(html.slice(start, end), sandbox, { timeout: 1500 });
  return sandbox.window.__pinia;
}

function videosFromSearchHtml(html, account) {
  const pinia = readPinia(html);
  const blocks = (((pinia || {}).searchResponse || {}).searchAllResponse || {}).result || [];
  const userBlock = blocks.find((block) => block.result_type === "bili_user");
  const user = ((userBlock && userBlock.data) || []).find(
    (row) => String(row.mid) === String(account.mid) || row.uname === account.name
  );
  const fromUser = ((user && user.res) || []).map((video) => ({
    bvid: video.bvid,
    title: decode(video.title),
    play: video.play,
    desc: decode(video.desc || ""),
  }));
  if (fromUser.length) return fromUser;
  const videoBlock = blocks.find((block) => block.result_type === "video");
  return ((videoBlock && videoBlock.data) || [])
    .filter((video) => video.author === account.name)
    .map((video) => ({
      bvid: video.bvid,
      title: decode(String(video.title || "").replace(/<[^>]+>/g, "")),
      play: video.play,
      desc: decode(video.description || video.desc || ""),
    }));
}

async function collectCreators() {
  const items = [];
  for (const account of WATCH_ACCOUNTS) {
    await sleep(700);
    const html = await fetchText(
      `https://search.bilibili.com/video?keyword=${encodeURIComponent(account.name)}&order=pubdate`,
      { Referer: "https://search.bilibili.com/" }
    );
    const parsed = videosFromSearchHtml(html, account).filter((video) => video.title && video.bvid);
    const regular = parsed.filter((video) => !/^动态视频/.test(video.title));
    const videos = (regular.length ? regular : parsed).slice(0, 4);
    videos.forEach((video, index) => {
      items.push({
        platform: "重点账号",
        account: account.name,
        title: video.title,
        question: `${account.name} 更新了：${video.title}`,
        source: account.name,
        rank: index + 1,
        url: `https://www.bilibili.com/video/${video.bvid}`,
        excerpt: [String(video.desc || "").slice(0, 140), video.play ? `播放 ${heatText(video.play)}` : ""]
          .filter(Boolean)
          .join(" · "),
        heatValue: Number(video.play) || 0,
      });
    });
  }
  if (!items.length) throw new Error("重点账号更新未取到");
  return items;
}

function parseRss(xml, source) {
  const chunks = xml.split(/<item[\s>]/i).slice(1);
  return chunks.slice(0, 8).map((chunk, index) => {
    const title = decode((chunk.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || "");
    const link = decode((chunk.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || "");
    const desc = decode((chunk.match(/<description>([\s\S]*?)<\/description>/i) || [])[1] || "").slice(0, 160);
    return {
      platform: "科技资讯",
      title,
      source,
      rank: index + 1,
      url: link,
      excerpt: desc,
      heatValue: 9 - index,
    };
  }).filter((item) => item.title);
}

async function collectTechNews() {
  const items = [];
  const feeds = [
    ["IT之家", "https://www.ithome.com/rss/"],
    ["爱范儿", "https://www.ifanr.com/feed"],
    ["少数派", "https://sspai.com/feed"],
  ];
  for (const [source, url] of feeds) {
    try {
      items.push(...parseRss(await fetchText(url), source));
    } catch {
      // keep going if one feed fails
    }
  }

  const ranks = [
    ["B站科技榜", "https://api.bilibili.com/x/web-interface/ranking/v2?rid=188&type=all"],
    ["B站知识榜", "https://api.bilibili.com/x/web-interface/ranking/v2?rid=36&type=all"],
  ];
  for (const [source, url] of ranks) {
    try {
      const data = await fetchJson(url, { "User-Agent": "Mozilla/5.0", Accept: "application/json" });
      if (data.code !== 0) throw new Error(`${source} ${data.code}`);
      await sleep(600);
      ((data.data && data.data.list) || []).slice(0, 8).forEach((video, index) => {
        items.push({
          platform: "科技资讯",
          title: decode(video.title),
          source,
          rank: index + 1,
          url: `https://www.bilibili.com/video/${video.bvid}`,
          excerpt: decode(video.desc || "").slice(0, 140) || (video.owner ? video.owner.name : ""),
          heatValue: video.stat ? video.stat.view : 0,
        });
      });
    } catch {
      // ranking can be rate-limited
    }
  }

  if (!items.length) throw new Error("科技资讯未取到");
  return items;
}

const COLLECTORS = [
  { name: "抖音", key: "抖音", run: collectDouyin },
  { name: "哔哩哔哩", key: "B站", run: collectBilibili },
  { name: "小红书", key: "小红书", run: collectXiaohongshu },
  { name: "GitHub", key: "GitHub", run: collectGithub },
  { name: "微博", key: "微博", run: collectWeibo },
  { name: "知乎", key: "知乎", run: collectZhihu },
  { name: "百度", key: "百度", run: collectBaidu },
  { name: "重点账号", key: "账号", run: collectCreators },
  { name: "科技资讯", key: "科技", run: collectTechNews },
];

async function collectFromSources(which) {
  const wantAll = !which || which === "全部";
  const selected = COLLECTORS.filter((item) => wantAll || which.includes(item.key) || which.includes(item.name));
  const results = [];
  for (const item of selected) {
    try {
      const items = await item.run();
      results.push({ ok: true, name: item.name, items });
    } catch (err) {
      results.push({ ok: false, name: item.name, error: err.message, needsLogin: !!err.needsLogin, items: [] });
    }
  }
  const items = [];
  const seen = new Set();
  let dropped = 0;
  for (const result of results) {
    const kept = [];
    for (const item of result.items) {
      if (isEntertainment(item)) {
        dropped += 1;
        continue;
      }
      const key = `${item.platform}|${item.account || ""}|${item.title.replace(/\s+/g, "")}`;
      if (seen.has(key)) continue;
      seen.add(key);
      kept.push(item);
      items.push(item);
    }
    result.items = kept;
  }
  return { results, items, dropped };
}

module.exports = {
  collectFromSources,
  loadCredentials,
  saveCredentials,
  COLLECTORS,
  WATCH_ACCOUNTS,
  isEntertainment,
};
