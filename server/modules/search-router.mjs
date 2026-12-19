// MatchRadar V5.6 - L2 开放域 Search API 抽象、域名能力路由与 Snippet-First 摘要直提模块
// 纯 ESM、零外部 npm 依赖，适配 oc-site Worker (128MiB 内存 / fetch API) 与 Node.js
// 安全底线：绝不泄露 API Key 明文/前缀 · 100% PII 脱敏 · 0 T3 商业站外链 · 3年时效红线(>=2023-12-01)

export const AVAILABLE_SEARCH_PROVIDERS = ["bocha", "serper", "brave", "tavily"];

const CURRENT_YEAR = 2026;
const FRESHNESS_CUTOFF = "2023-12-01";
const MAX_FETCH_BYTES = 260 * 1024;

// Tier-C: 直接丢弃（T3 商业站 / 伪本地化黑名单 / 登录墙强验证码域名）
export const TIER_C_COMMERCIAL_DOMAINS = [
  "zhenai.com",
  "jiayuan.com",
  "baihe.com",
  "marry5.com",
  "tantanapp.com",
  "soulapp.cn",
  "yike.com",
];

export const TIER_C_PSEUDO_LOCAL_DOMAINS = ["7799520.com"];

export const TIER_C_LOGIN_WALL_DOMAINS = [
  "hongniang.com",
  "loveinhere.com",
  "wappass.baidu.com",
  "sec.douban.com",
  "xiaohongshu.com",
  "xianlv.net",
];

// V5.18.0 Tier-C 禁采/跳过域名（403 WAF 假锚点 / 宕机 / 强人机验证死源）
export const TIER_C_DISABLED_CRAWL_DOMAINS = [
  "ccoo.cn",
  "pccoo.cn",
  "junlian.me",
  "10100.com",
];

// Tier-B: JS 渲染壳或直连 403，跳过直连 fetch，直接送入 Snippet-First 批量提炼
export const TIER_B_SNIPPET_FIRST_DOMAINS = [
  "toutiao.com",
  "m.toutiao.com",
  "weibo.com",
  "m.weibo.cn",
  "zhihu.com",
  "zhuanlan.zhihu.com",
  "tieba.baidu.com",
  "douban.com",
  "mp.weixin.qq.com",
];

// V5.18.0 Tier-B 易 403/登录墙开放域源统一摘要线索标注清单
export const TIER_B_SNIPPET_CLUE_DOMAINS = [
  "zhihu.com",
  "zhuanlan.zhihu.com",
  "tieba.baidu.com",
  "douban.com",
  "weibo.com",
  "m.weibo.cn",
  "xiaohongshu.com",
  "xianlv.net",
  "toutiao.com",
  "m.toutiao.com",
  "mp.weixin.qq.com",
];

export const SNIPPET_CLUE_SOURCE_NOTE =
  "开放域摘要线索（原站可能限流/403或需登录，建议复制标题搜索）";

// Tier-A: 已知静态直读友好媒体/门户/地方相亲站
export const TIER_A_STATIC_FRIENDLY_DOMAINS = [
  "m.163.com",
  "163.com",
  "sohu.com",
  "m.sohu.com",
  "new.qq.com",
  "news.qq.com",
  "sc518.com",
  "myxq.cn",
];

const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
};

/* ==================== 基础合规与通用文本工具 ==================== */

export function isSafePublicUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || "").trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (!host || host === "localhost" || host === "0.0.0.0" || host === "::1" || host === "[::1]") {
      return false;
    }
    if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) {
      return false;
    }
    if (
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^\[?(?:fe80|fc00|fd|::ffff:127|::ffff:10|::ffff:192\.168)/i.test(host)
    ) {
      return false;
    }
    if (!host.includes(".")) return false;
    return true;
  } catch (_) {
    return false;
  }
}

export function maskSensitiveText(text) {
  if (!text) return "";
  let out = String(text);
  // 18位身份证号
  out = out.replace(
    /(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g,
    "[已脱敏]"
  );
  // 邮箱
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[已脱敏]");
  // 显式标注的手机/电话
  out = out.replace(
    /((?:手机号?|联系电话|联系方式|电话|座机|Tel)\s*[:：是为]?\s*)(?:\+?86[-\s]?)?(?:1[3-9]\d[\s.-]?\d{4}[\s.-]?\d{4}|0\d{2,3}[-\s]?\d{7,8})/gi,
    "$1[已脱敏]"
  );
  // 独立11位大陆手机号（含短横、点或空格分隔）
  out = out.replace(/(?<!\d)1[3-9]\d[\s.-]?\d{4}[\s.-]?\d{4}(?!\d)/g, "[已脱敏]");
  // 微信号 / VX / WeChat / wx / 加V / 加微
  out = out.replace(
    /((?:微信号?|微信|V信|v信|VX|vx|WeChat|wechat|wx|WX|加V|加v|加微)\s*[:：是为号\+＋]?\s*)([A-Za-z0-9][A-Za-z0-9_-]{4,22})/g,
    "$1[已脱敏]"
  );
  out = out.replace(/((?:^|[\s，。；,;])(?:v|V)\s*[:：]\s*)([A-Za-z0-9][A-Za-z0-9_-]{4,22})/g, "$1[已脱敏]");
  // QQ号 / 扣扣 / 企鹅号 / Q:
  out = out.replace(
    /((?:QQ号?|qq号?|扣扣|企鹅号?|Q|q)\s*[:：是为号]?\s*)(\d{5,12})/g,
    "$1[已脱敏]"
  );
  return out;
}

export function decodeHtmlEntities(str) {
  if (!str) return "";
  return String(str)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    });
}

function decodeBase64Utf8(b64) {
  try {
    const clean = String(b64 || "").replace(/-/g, "+").replace(/_/g, "/");
    const padded = clean + "=".repeat((4 - (clean.length % 4)) % 4);
    if (typeof Buffer !== "undefined") {
      return Buffer.from(padded, "base64").toString("utf8");
    }
    if (typeof atob === "function") {
      const bin = atob(padded);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder("utf-8").decode(bytes);
    }
  } catch (_) {}
  return "";
}

export function normalizePubDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  let m = s.match(/(20[12]\d)\s*[-/.年]\s*(0?[1-9]|1[0-2])\s*[-/.月]\s*(0?[1-9]|[12]\d|3[01])/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (y >= 2010 && y <= CURRENT_YEAR) {
      return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }
  if (/[A-Za-z]{3},?\s+\d{1,2}\s+[A-Za-z]{3}\s+20[12]\d/.test(s) || /^20[12]\d-\d{2}-\d{2}T/.test(s)) {
    const dt = new Date(s);
    if (!Number.isNaN(dt.getTime())) {
      const y = dt.getUTCFullYear();
      if (y >= 2010 && y <= CURRENT_YEAR) {
        return dt.toISOString().slice(0, 10);
      }
    }
  }
  m = s.match(/(20[12]\d)\s*[-/.年]\s*(0?[1-9]|1[0-2])(?!\d)/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    if (y >= 2010 && y <= CURRENT_YEAR) {
      return `${y}-${String(mo).padStart(2, "0")}-01`;
    }
  }
  return null;
}

export function isExpiredPubDate(pubDate) {
  const norm = normalizePubDate(pubDate);
  if (!norm) return false;
  return norm < FRESHNESS_CUTOFF;
}

export function extractJsonFromText(text) {
  if (!text) return null;
  const raw = String(text).trim();
  const tryParse = (str) => {
    if (!str) return null;
    try {
      return JSON.parse(str);
    } catch (_) {
      // 容错：清理尾随逗号与控制字符后再尝试一次
      try {
        const repaired = str.replace(/,\s*([}\]])/g, "$1");
        return JSON.parse(repaired);
      } catch (__) {
        return null;
      }
    }
  };

  const candidates = [];
  const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  let fm;
  while ((fm = fenceRe.exec(raw)) !== null) {
    if (fm[1] && fm[1].trim()) candidates.push(fm[1].trim());
  }
  candidates.push(raw);

  for (const snippet of candidates) {
    const direct = tryParse(snippet);
    if (direct !== null) return direct;
    const firstObj = snippet.indexOf("{");
    const lastObj = snippet.lastIndexOf("}");
    const firstArr = snippet.indexOf("[");
    const lastArr = snippet.lastIndexOf("]");
    if (firstArr !== -1 && lastArr > firstArr && (firstObj === -1 || firstArr < firstObj)) {
      const parsedArr = tryParse(snippet.slice(firstArr, lastArr + 1));
      if (parsedArr !== null) return parsedArr;
    }
    if (firstObj !== -1 && lastObj > firstObj) {
      const parsedObj = tryParse(snippet.slice(firstObj, lastObj + 1));
      if (parsedObj !== null) return parsedObj;
    }
    if (firstArr !== -1 && lastArr > firstArr) {
      const parsedArr = tryParse(snippet.slice(firstArr, lastArr + 1));
      if (parsedArr !== null) return parsedArr;
    }
  }
  return null;
}

function normalizeCityToken(raw) {
  return String(raw || "")
    .trim()
    .replace(/(?:市|地区|自治州|盟)$/u, "")
    .trim();
}

function normalizeCountyNames(counties = []) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(counties) ? counties : []) {
    const rawName = typeof item === "string" ? item : item?.name || item?.county || "";
    const clean = String(rawName || "").trim();
    if (!clean) continue;
    const stem = clean.replace(/(?:市|区|县|自治县|旗)$/u, "").trim();
    const key = stem || clean;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ full: clean, stem: stem.length >= 2 ? stem : clean });
    }
  }
  return out;
}

function hostMatchesDomain(host, domain) {
  const h = String(host || "").toLowerCase();
  const d = String(domain || "").toLowerCase();
  return h === d || h.endsWith(`.${d}`);
}

function canonicalizeUrlKey(rawUrl) {
  try {
    const u = new URL(String(rawUrl || "").trim());
    u.hash = "";
    const dropParams = [];
    for (const k of u.searchParams.keys()) {
      if (/^(?:utm_|spm|from|source|ref|fbclid|gclid|bd_vid)/i.test(k)) {
        dropParams.push(k);
      }
    }
    for (const k of dropParams) u.searchParams.delete(k);
    const path = u.pathname.replace(/\/+$/, "") || "/";
    return `${u.hostname.toLowerCase()}${path}${u.search}`.toLowerCase();
  } catch (_) {
    return String(rawUrl || "").trim().toLowerCase();
  }
}

export function isSnippetClueDomain(rawUrl) {
  const host = extractDomain(rawUrl);
  if (!host) return false;
  return TIER_B_SNIPPET_CLUE_DOMAINS.some((dom) => hostMatchesDomain(host, dom));
}

export function resolveSnippetSourceMeta(rawUrl) {
  if (isSnippetClueDomain(rawUrl)) {
    return {
      source_kind: "snippet_clue",
      source_note: SNIPPET_CLUE_SOURCE_NOTE,
    };
  }
  return {
    source_kind: "snippet_lead",
    source_note: "公开摘要线索·点击原帖核实",
  };
}

function extractDomain(rawUrl) {
  try {
    return new URL(String(rawUrl || "").trim()).hostname.toLowerCase();
  } catch (_) {
    return "";
  }
}

function extractAiTextAndTokens(aiResult) {
  if (!aiResult) {
    return {
      ok: false,
      text: "",
      tokens: 0,
      model: "",
      requested_model: "",
      attempted_models: [],
      fallback_used: false,
      fallback_reason: "",
      strict_locked: false,
      error: "empty_ai_response",
    };
  }
  if (typeof aiResult === "string") {
    const ok = Boolean(aiResult.trim());
    return {
      ok,
      text: aiResult,
      tokens: 0,
      model: "",
      requested_model: "",
      attempted_models: [],
      fallback_used: false,
      fallback_reason: "",
      strict_locked: false,
      error: ok ? "" : "empty_ai_text",
    };
  }
  const rawModel = String(aiResult.model || "").trim();
  const requestedModel = String(aiResult.requested_model || "").trim();
  const attemptedModels = Array.isArray(aiResult.attempted_models)
    ? aiResult.attempted_models.map((m) => String(m || "").trim()).filter(Boolean)
    : [];
  const fallbackUsed = Boolean(aiResult.fallback_used);
  const fallbackReason = String(aiResult.fallback_reason || "").trim();
  const strictLocked = Boolean(aiResult.strict_locked);
  const errText = String(aiResult.error || "").trim();
  if (aiResult.ok === false) {
    return {
      ok: false,
      text: "",
      tokens: 0,
      model: "",
      requested_model: requestedModel || rawModel,
      attempted_models: attemptedModels,
      fallback_used: fallbackUsed,
      fallback_reason: fallbackReason,
      strict_locked: strictLocked,
      error: errText || "ai_call_failed",
    };
  }
  const text =
    typeof aiResult.text === "string"
      ? aiResult.text
      : typeof aiResult.content === "string"
        ? aiResult.content
        : typeof aiResult.output_text === "string"
          ? aiResult.output_text
          : "";
  const usage = aiResult.usage || {};
  const tokens =
    Number(aiResult.ai_tokens || 0) ||
    Number(aiResult.tokens || 0) ||
    Number(usage.total_tokens || 0) ||
    (Number(usage.input_tokens ?? usage.prompt_tokens ?? 0) +
      Number(usage.output_tokens ?? usage.completion_tokens ?? 0));
  const ok = Boolean(text.trim());
  return {
    ok,
    text,
    tokens: Number.isFinite(tokens) ? tokens : 0,
    model: ok ? rawModel : "",
    requested_model: requestedModel || (!ok ? rawModel : ""),
    attempted_models: attemptedModels,
    fallback_used: fallbackUsed,
    fallback_reason: fallbackReason,
    strict_locked: strictLocked,
    error: ok ? "" : errText || "empty_ai_text",
  };
}

/* ==================== 1. 统一 Search API 凭证解析与状态查询 ==================== */

function normalizeProvider(raw) {
  const p = String(raw || "").trim().toLowerCase();
  return AVAILABLE_SEARCH_PROVIDERS.includes(p) ? p : "";
}

export function resolveSearchCredentials(env = {}, requestSearchConfig = null) {
  // 1) 优先访客 BYOK（严格白名单）
  if (requestSearchConfig && typeof requestSearchConfig === "object") {
    const reqProvider = normalizeProvider(
      requestSearchConfig.provider ??
        requestSearchConfig.searchProvider ??
        requestSearchConfig.search_provider ??
        requestSearchConfig["x-search-provider"]
    );
    const reqKey = String(
      requestSearchConfig.apiKey ??
        requestSearchConfig.api_key ??
        requestSearchConfig.searchApiKey ??
        requestSearchConfig.search_api_key ??
        requestSearchConfig.key ??
        requestSearchConfig["x-search-api-key"] ??
        ""
    ).trim();
    if (reqProvider && reqKey.length >= 4) {
      return {
        configured: true,
        source: "visitor_byok",
        provider: reqProvider,
        apiKey: reqKey,
      };
    }
  }

  // 2) 其次读取服务端环境变量
  const e = env && typeof env === "object" ? env : {};
  const envProvider = normalizeProvider(e.SEARCH_API_PROVIDER);
  const envGenericKey = String(e.SEARCH_API_KEY || "").trim();
  if (envProvider && envGenericKey.length >= 4) {
    return {
      configured: true,
      source: "server_env",
      provider: envProvider,
      apiKey: envGenericKey,
    };
  }

  const dedicatedMap = [
    ["bocha", e.BOCHA_API_KEY],
    ["serper", e.SERPER_API_KEY],
    ["brave", e.BRAVE_API_KEY],
    ["tavily", e.TAVILY_API_KEY],
  ];
  for (const [prov, rawVal] of dedicatedMap) {
    const val = String(rawVal || "").trim();
    if (val.length >= 4) {
      return {
        configured: true,
        source: "server_env",
        provider: prov,
        apiKey: val,
      };
    }
  }

  // 3) 零 Key 公开兜底
  return {
    configured: false,
    source: "zero_key_fallback",
    provider: "fallback",
    apiKey: "",
  };
}

export function getSearchProviderStatus(env = {}, requestSearchConfig = null) {
  const creds = resolveSearchCredentials(env, requestSearchConfig);
  // 严禁返回任何 apiKey 明文、前缀或长度！
  return {
    configured: Boolean(creds.configured),
    source: creds.source,
    provider: creds.provider,
    available_providers: [...AVAILABLE_SEARCH_PROVIDERS],
  };
}

/* ==================== 2. 域名能力画像路由 ==================== */

export function classifySearchResultDomain(url, title = "", snippet = "") {
  const rawUrl = String(url || "").trim();
  if (!rawUrl || !isSafePublicUrl(rawUrl)) {
    return { tier: "C", action: "drop", reason: "invalid_or_unsafe_url", domain: "" };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch (_) {
    return { tier: "C", action: "drop", reason: "invalid_url", domain: "" };
  }

  const host = parsed.hostname.toLowerCase();
  const uddg = (parsed.searchParams.get("uddg") || "").toLowerCase();
  const pathLower = parsed.pathname.toLowerCase();

  // Tier-C 1: T3 商业站域名（严禁放行）
  for (const dom of TIER_C_COMMERCIAL_DOMAINS) {
    if (hostMatchesDomain(host, dom) || (uddg && uddg.includes(dom))) {
      return { tier: "C", action: "drop", reason: "t3_commercial", domain: host };
    }
    if (!/duckduckgo\.com|bing\.com/.test(host) && pathLower.includes(dom)) {
      return { tier: "C", action: "drop", reason: "t3_commercial_path", domain: host };
    }
  }

  // Tier-C 2: 伪本地化黑名单
  for (const dom of TIER_C_PSEUDO_LOCAL_DOMAINS) {
    if (hostMatchesDomain(host, dom) || (uddg && uddg.includes(dom))) {
      return { tier: "C", action: "drop", reason: "pseudo_local_blocked", domain: host };
    }
  }

  // Tier-C 3: 登录墙 / 强验证码域名（注意 sec.douban.com 优先于 douban.com 命中）
  for (const dom of TIER_C_LOGIN_WALL_DOMAINS) {
    if (hostMatchesDomain(host, dom) || (uddg && uddg.includes(dom))) {
      return { tier: "C", action: "drop", reason: "login_wall_or_captcha", domain: host };
    }
  }

  // Tier-C 4: V5.18.0 停采 403 WAF 假锚点 / 人机验证死源域名
  for (const dom of TIER_C_DISABLED_CRAWL_DOMAINS) {
    if (hostMatchesDomain(host, dom) || (uddg && uddg.includes(dom))) {
      return { tier: "C", action: "drop", reason: "disabled_403_or_captcha_source", domain: host };
    }
  }

  // Tier-B: JS 渲染壳 / 直连 403，跳过 HTTP 直连，走 Snippet-First 摘要直提
  for (const dom of TIER_B_SNIPPET_FIRST_DOMAINS) {
    if (hostMatchesDomain(host, dom)) {
      return { tier: "B", action: "snippet_first", reason: "js_shell_or_403_snippet_first", domain: host };
    }
  }

  // Tier-A: 静态直读媒体/门户/地方相亲站及其他公开可访问页
  for (const dom of TIER_A_STATIC_FRIENDLY_DOMAINS) {
    if (hostMatchesDomain(host, dom)) {
      return { tier: "A", action: "static_fetch", reason: "static_friendly", domain: host };
    }
  }

  return { tier: "A", action: "static_fetch", reason: "public_default", domain: host };
}

/* ==================== 3. 统一开放域搜索执行（外部 API + 修复版零 Key 兜底链） ==================== */

async function readTextLimited(res, maxBytes = MAX_FETCH_BYTES) {
  try {
    const reader = res.body?.getReader?.();
    if (!reader) {
      const txt = await res.text();
      return txt.slice(0, maxBytes);
    }
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const remain = maxBytes - total;
        if (remain <= 0) {
          try {
            await reader.cancel();
          } catch (_) {}
          break;
        }
        chunks.push(value.byteLength > remain ? value.subarray(0, remain) : value);
        total += Math.min(value.byteLength, remain);
      }
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return new TextDecoder("utf-8", { fatal: false }).decode(merged);
  } catch (_) {
    try {
      return (await res.text()).slice(0, maxBytes);
    } catch (__) {
      return "";
    }
  }
}

function decodeDdgUrl(rawHref) {
  const href = decodeHtmlEntities(String(rawHref || "").trim());
  try {
    const abs = href.startsWith("//")
      ? `https:${href}`
      : href.startsWith("/")
        ? `https://html.duckduckgo.com${href}`
        : href;
    const u = new URL(abs);
    const uddg = u.searchParams.get("uddg");
    if (uddg && /^https?:\/\//i.test(uddg)) return uddg;
    if (/^https?:\/\//i.test(abs) && !u.hostname.endsWith("duckduckgo.com")) return abs;
  } catch (_) {}
  return "";
}

function decodeBingUrl(rawLink) {
  const link = decodeHtmlEntities(String(rawLink || "").trim());
  try {
    const u = new URL(link);
    if (u.hostname.endsWith("bing.com") && u.pathname.startsWith("/ck/a")) {
      const uParam = u.searchParams.get("u");
      if (uParam && uParam.startsWith("a1")) {
        const decoded = decodeBase64Utf8(uParam.slice(2));
        if (decoded.startsWith("http://") || decoded.startsWith("https://")) {
          return decoded;
        }
      }
    }
  } catch (_) {}
  return link;
}

function parseDdgHtmlItems(html, query) {
  const items = [];
  const parts = String(html || "").split(/<div[^>]+class="[^"]*result\s+results_links[^"]*"[^>]*>/i);
  for (let i = 1; i < parts.length; i++) {
    const block = parts[i].slice(0, 4200);
    const aM =
      block.match(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i) ||
      block.match(/<a[^>]+href="([^"]+)"[^>]*class="result__a"[^>]*>([\s\S]*?)<\/a>/i);
    if (!aM) continue;
    const url = decodeDdgUrl(aM[1]);
    if (!url || !isSafePublicUrl(url)) continue;
    const title = decodeHtmlEntities(aM[2].replace(/<[^>]+>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
    const snM = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i);
    const snippet = snM
      ? decodeHtmlEntities(snM[1].replace(/<[^>]+>/g, ""))
          .replace(/\s+/g, " ")
          .trim()
      : "";
    items.push({ title, url, snippet, query, engine: "ddg_html", published_at: "" });
  }
  return items;
}

function parseDdgLiteItems(html, query) {
  const items = [];
  const text = String(html || "");
  const linkRe = /<a[^>]+class=['"]result-link['"][^>]*href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi;
  const matches = [];
  let m;
  while ((m = linkRe.exec(text)) !== null) {
    matches.push({ index: m.index, end: linkRe.lastIndex, href: m[1], titleHtml: m[2] });
  }
  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].index : Math.min(text.length, cur.end + 1800);
    const tail = text.slice(cur.end, nextStart);
    const url = decodeDdgUrl(cur.href);
    if (!url || !isSafePublicUrl(url)) continue;
    const title = decodeHtmlEntities(cur.titleHtml.replace(/<[^>]+>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
    const snM = tail.match(/class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/i);
    const snippet = snM
      ? decodeHtmlEntities(snM[1].replace(/<[^>]+>/g, ""))
          .replace(/\s+/g, " ")
          .trim()
      : "";
    items.push({ title, url, snippet, query, engine: "ddg_lite", published_at: "" });
  }
  return items;
}

function parseBingRssItems(xml, query) {
  const items = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = itemRe.exec(String(xml || ""))) !== null) {
    const block = m[1];
    const getTag = (tag) => {
      const tm = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
      return tm ? decodeHtmlEntities(tm[1]).trim() : "";
    };
    const title = getTag("title").replace(/\s+/g, " ").trim();
    const url = decodeBingUrl(getTag("link"));
    if (!url || !isSafePublicUrl(url)) continue;
    const snippet = getTag("description")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const pubDate = normalizePubDate(getTag("pubDate")) || "";
    items.push({ title, url, snippet, query, engine: "bing_rss", published_at: pubDate });
  }
  return items;
}

async function callExternalSearchProvider({ provider, apiKey, query, maxPerQuery, timeoutMs, fetchFn }) {
  const ms = Math.max(1200, Math.min(10000, Math.round(timeoutMs)));
  const count = Math.max(1, Math.min(20, Number(maxPerQuery) || 10));

  try {
    if (provider === "bocha") {
      const res = await fetchFn("https://api.bochaai.com/v1/web-search", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          query,
          count,
          summary: true,
          freshness: "oneYear",
        }),
        signal: AbortSignal.timeout(ms),
      });
      if (!res.ok) return { ok: false, status: res.status, items: [], error: `bocha_http_${res.status}` };
      const data = await res.json().catch(() => null);
      const list = data?.data?.webPages?.value || data?.webPages?.value || data?.results || [];
      const items = (Array.isArray(list) ? list : []).map((it) => ({
        title: String(it?.name || it?.title || "").trim(),
        url: String(it?.url || it?.link || "").trim(),
        snippet: String(it?.summary || it?.snippet || "").trim(),
        query,
        engine: "bocha",
        published_at: normalizePubDate(it?.datePublished || it?.dateLastCrawled || "") || "",
      }));
      return { ok: true, status: res.status, items };
    }

    if (provider === "serper") {
      const res = await fetchFn("https://google.serper.dev/search", {
        method: "POST",
        headers: {
          "X-API-KEY": apiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          q: query,
          gl: "cn",
          hl: "zh-cn",
          num: count,
        }),
        signal: AbortSignal.timeout(ms),
      });
      if (!res.ok) return { ok: false, status: res.status, items: [], error: `serper_http_${res.status}` };
      const data = await res.json().catch(() => null);
      const list = data?.organic || [];
      const items = (Array.isArray(list) ? list : []).map((it) => ({
        title: String(it?.title || "").trim(),
        url: String(it?.link || it?.url || "").trim(),
        snippet: String(it?.snippet || "").trim(),
        query,
        engine: "serper",
        published_at: normalizePubDate(it?.date || "") || "",
      }));
      return { ok: true, status: res.status, items };
    }

    if (provider === "brave") {
      const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${count}`;
      const res = await fetchFn(url, {
        method: "GET",
        headers: {
          "X-Subscription-Token": apiKey,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(ms),
      });
      if (!res.ok) return { ok: false, status: res.status, items: [], error: `brave_http_${res.status}` };
      const data = await res.json().catch(() => null);
      const list = data?.web?.results || [];
      const items = (Array.isArray(list) ? list : []).map((it) => ({
        title: String(it?.title || "").trim(),
        url: String(it?.url || "").trim(),
        snippet: [it?.description || "", ...(Array.isArray(it?.extra_snippets) ? it.extra_snippets.slice(0, 2) : [])]
          .filter(Boolean)
          .join(" ")
          .trim(),
        query,
        engine: "brave",
        published_at: normalizePubDate(it?.page_age || it?.age || "") || "",
      }));
      return { ok: true, status: res.status, items };
    }

    if (provider === "tavily") {
      const res = await fetchFn("https://api.tavily.com/search", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          api_key: apiKey,
          query,
          max_results: count,
          search_depth: "basic",
        }),
        signal: AbortSignal.timeout(ms),
      });
      if (!res.ok) return { ok: false, status: res.status, items: [], error: `tavily_http_${res.status}` };
      const data = await res.json().catch(() => null);
      const list = data?.results || [];
      const items = (Array.isArray(list) ? list : []).map((it) => ({
        title: String(it?.title || "").trim(),
        url: String(it?.url || "").trim(),
        snippet: String(it?.content || it?.snippet || "").trim(),
        query,
        engine: "tavily",
        published_at: normalizePubDate(it?.published_date || "") || "",
      }));
      return { ok: true, status: res.status, items };
    }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      items: [],
      error: `${provider}_error:${String(err?.message || err).slice(0, 80)}`,
    };
  }

  return { ok: false, status: 400, items: [], error: "unsupported_provider" };
}

function normalizeSearchItem(raw) {
  const url = String(raw?.url || "").trim();
  if (!url || !isSafePublicUrl(url)) return null;
  const title = maskSensitiveText(String(raw?.title || "").replace(/\s+/g, " ").trim()).slice(0, 200);
  const snippet = maskSensitiveText(String(raw?.snippet || "").replace(/\s+/g, " ").trim()).slice(0, 480);
  const domain = extractDomain(url);
  let pubDate = normalizePubDate(raw?.published_at || "");
  if (!pubDate) {
    const dm = `${title} ${snippet}`.match(/(202[0-6])[-/.年](0?[1-9]|1[0-2])[-/.月](0?[1-9]|[12]\d|3[01])/);
    if (dm) pubDate = normalizePubDate(dm[0]);
  }
  const classification = classifySearchResultDomain(url, title, snippet);
  return {
    title,
    url,
    snippet,
    domain,
    query: String(raw?.query || ""),
    engine: String(raw?.engine || "unknown"),
    published_at: pubDate || "",
    tier: classification.tier,
    action: classification.action,
    tier_reason: classification.reason,
  };
}

async function runZeroKeyFallbackForQuery({ query, maxPerQuery, timeoutMs, deadlineMs, fetchFn }) {
  const cleanQ = /-(?:site):zhenai\.com/i.test(query)
    ? query
    : `${query} -site:zhenai.com -site:jiayuan.com -site:baihe.com`;
  const diag = [];
  const collected = [];

  const budgetLeft = () => (deadlineMs ? deadlineMs - Date.now() : timeoutMs * 3);
  const getStepTimeout = (cap) => {
    const left = budgetLeft();
    if (left < 1100) return 0;
    return Math.max(1000, Math.min(cap, timeoutMs, left - 250));
  };

  // 引擎 1：DuckDuckGo HTML
  let ddgHtmlValidCount = 0;
  const t1 = getStepTimeout(3600);
  if (t1 > 0) {
    const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQ)}`;
    const s0 = Date.now();
    try {
      const res = await fetchFn(ddgUrl, {
        method: "GET",
        headers: { ...DEFAULT_HEADERS, Referer: "https://html.duckduckgo.com/", Accept: "text/html,*/*;q=0.8" },
        signal: AbortSignal.timeout(t1),
      });
      const text = res.status === 200 ? await readTextLimited(res) : "";
      const parsed = res.status === 200 && /result__a/i.test(text) ? parseDdgHtmlItems(text, query) : [];
      const valid = parsed
        .map(normalizeSearchItem)
        .filter((it) => it && it.tier !== "C" && !isExpiredPubDate(it.published_at));
      ddgHtmlValidCount = valid.length;
      collected.push(...parsed);
      diag.push({
        engine: "ddg_html",
        query,
        http_status: res.status,
        raw_count: parsed.length,
        valid_count: valid.length,
        duration_ms: Date.now() - s0,
        note: res.status === 202 ? "rate_limited_202_continue_fallback" : valid.length === 0 ? "zero_valid_continue_fallback" : "ok",
      });
    } catch (err) {
      diag.push({
        engine: "ddg_html",
        query,
        http_status: 0,
        raw_count: 0,
        valid_count: 0,
        duration_ms: Date.now() - s0,
        note: String(err?.message || err).slice(0, 80),
      });
    }
  }

  // 修复原 V5.4.1 DDG-vs-Bing-RSS 互斥 Bug：
  // 无论 DDG 返回 202 限流、失败、还是 200 但过滤后有效项不足，必须继续尝试 DDG Lite 与 Bing RSS！
  if (ddgHtmlValidCount < Math.min(3, maxPerQuery)) {
    // 引擎 2：DuckDuckGo Lite
    let ddgLiteValidCount = 0;
    const t2 = getStepTimeout(3200);
    if (t2 > 0) {
      const liteUrl = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(cleanQ)}`;
      const s0 = Date.now();
      try {
        const res = await fetchFn(liteUrl, {
          method: "GET",
          headers: { ...DEFAULT_HEADERS, Referer: "https://lite.duckduckgo.com/", Accept: "text/html,*/*;q=0.8" },
          signal: AbortSignal.timeout(t2),
        });
        const text = res.status === 200 ? await readTextLimited(res) : "";
        const parsed = res.status === 200 && /result-link/i.test(text) ? parseDdgLiteItems(text, query) : [];
        const valid = parsed
          .map(normalizeSearchItem)
          .filter((it) => it && it.tier !== "C" && !isExpiredPubDate(it.published_at));
        ddgLiteValidCount = valid.length;
        collected.push(...parsed);
        diag.push({
          engine: "ddg_lite",
          query,
          http_status: res.status,
          raw_count: parsed.length,
          valid_count: valid.length,
          duration_ms: Date.now() - s0,
          note: res.status === 202 ? "rate_limited_202" : valid.length === 0 ? "zero_valid" : "ok",
        });
      } catch (err) {
        diag.push({
          engine: "ddg_lite",
          query,
          http_status: 0,
          raw_count: 0,
          valid_count: 0,
          duration_ms: Date.now() - s0,
          note: String(err?.message || err).slice(0, 80),
        });
      }
    }

    // 引擎 3：Bing RSS（当 DDG HTML + Lite 有效结果仍不足时继续补齐）
    if (ddgHtmlValidCount + ddgLiteValidCount < Math.min(4, maxPerQuery)) {
      const t3 = getStepTimeout(3200);
      if (t3 > 0) {
        const rssUrl = `https://www.bing.com/search?format=rss&q=${encodeURIComponent(cleanQ)}&count=${Math.min(15, Math.max(10, maxPerQuery))}`;
        const s0 = Date.now();
        try {
          const res = await fetchFn(rssUrl, {
            method: "GET",
            headers: {
              ...DEFAULT_HEADERS,
              Accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
            },
            signal: AbortSignal.timeout(t3),
          });
          const text = res.ok ? await readTextLimited(res) : "";
          const parsed = res.ok && /<item>/i.test(text) ? parseBingRssItems(text, query) : [];
          const valid = parsed
            .map(normalizeSearchItem)
            .filter((it) => it && it.tier !== "C" && !isExpiredPubDate(it.published_at));
          collected.push(...parsed);
          diag.push({
            engine: "bing_rss",
            query,
            http_status: res.status,
            raw_count: parsed.length,
            valid_count: valid.length,
            duration_ms: Date.now() - s0,
            note: valid.length > 0 ? "ok" : "zero_valid",
          });
        } catch (err) {
          diag.push({
            engine: "bing_rss",
            query,
            http_status: 0,
            raw_count: 0,
            valid_count: 0,
            duration_ms: Date.now() - s0,
            note: String(err?.message || err).slice(0, 80),
          });
        }
      }
    }
  }

  return { rawItems: collected, diagnostics: diag };
}

export async function executeOpenSearch({
  queries = [],
  env = {},
  requestSearchConfig = null,
  maxPerQuery = 10,
  deadlineMs = null,
  timeoutMs = 5500,
  fetchFn = null,
} = {}) {
  const startedAt = Date.now();
  const doFetch = typeof fetchFn === "function" ? fetchFn : globalThis.fetch;
  const creds = resolveSearchCredentials(env, requestSearchConfig);
  const providerStatus = getSearchProviderStatus(env, requestSearchConfig);

  const cleanQueries = [];
  const seenQ = new Set();
  for (const q of Array.isArray(queries) ? queries : [queries]) {
    const s = String(typeof q === "string" ? q : q?.query || "").trim();
    if (s && !seenQ.has(s)) {
      seenQ.add(s);
      cleanQueries.push(s);
      if (cleanQueries.length >= 8) break;
    }
  }

  const diagnostics = [];
  const rawCollected = [];
  let usedFallback = !creds.configured;

  for (const query of cleanQueries) {
    if (deadlineMs && deadlineMs - Date.now() < 1200) {
      diagnostics.push({ engine: "budget_guard", query, note: "deadline_reached_stop" });
      break;
    }

    const qTimeout = deadlineMs
      ? Math.max(1200, Math.min(timeoutMs, deadlineMs - Date.now() - 300))
      : timeoutMs;

    let apiSucceededWithItems = false;
    if (creds.configured) {
      const s0 = Date.now();
      const apiRes = await callExternalSearchProvider({
        provider: creds.provider,
        apiKey: creds.apiKey,
        query,
        maxPerQuery,
        timeoutMs: qTimeout,
        fetchFn: doFetch,
      });
      diagnostics.push({
        engine: creds.provider,
        query,
        http_status: apiRes.status || 0,
        raw_count: apiRes.items.length,
        duration_ms: Date.now() - s0,
        note: apiRes.ok ? "ok" : apiRes.error || "api_failed_fallback",
      });
      if (apiRes.ok && apiRes.items.length > 0) {
        rawCollected.push(...apiRes.items.slice(0, maxPerQuery));
        apiSucceededWithItems = true;
      } else {
        usedFallback = true;
      }
    }

    if (!apiSucceededWithItems) {
      const fb = await runZeroKeyFallbackForQuery({
        query,
        maxPerQuery,
        timeoutMs: Math.min(timeoutMs, 4200),
        deadlineMs,
        fetchFn: doFetch,
      });
      rawCollected.push(...fb.rawItems);
      diagnostics.push(...fb.diagnostics);
    }
  }

  // 统一规范、去重与 Tier 分类
  const seenUrl = new Set();
  const tierA = [];
  const tierB = [];
  const tierC = [];
  let expiredSkipped = 0;
  let blockedCommercialCount = 0;

  for (const raw of rawCollected) {
    const item = normalizeSearchItem(raw);
    if (!item) continue;
    const key = canonicalizeUrlKey(item.url);
    if (seenUrl.has(key)) continue;
    seenUrl.add(key);

    if (item.tier === "C") {
      tierC.push(item);
      if (item.tier_reason === "t3_commercial" || item.tier_reason === "t3_commercial_path") {
        blockedCommercialCount++;
      }
      continue;
    }

    if (item.published_at && isExpiredPubDate(item.published_at)) {
      expiredSkipped++;
      continue;
    }

    if (item.tier === "B") tierB.push(item);
    else tierA.push(item);
  }

  const results = [...tierA, ...tierB];

  return {
    ok: true,
    provider_status: providerStatus,
    used_fallback: usedFallback,
    results,
    by_tier: {
      A: tierA,
      B: tierB,
      C: tierC,
    },
    blocked_commercial_count: blockedCommercialCount,
    dropped_tier_c_count: tierC.length,
    expired_skipped: expiredSkipped,
    diagnostics,
    elapsed_ms: Date.now() - startedAt,
  };
}

/* ==================== 4. 开放域多维切片查询规划 ==================== */

export async function buildOpenDomainQueries({
  city = "",
  province = "",
  counties = [],
  aiChatFn = null,
  useAi = false,
  deadlineMs = null,
} = {}) {
  const normCity = normalizeCityToken(city);
  const countyList = normalizeCountyNames(counties).filter((c) => c.stem && c.stem !== normCity);

  const ruleQueries = [];
  const pushCleanQuery = (targetArr, q) => {
    const clean = String(q || "").replace(/\s+/g, " ").trim();
    if (!clean) return;
    // 绝不混入 T3 商业站名或默认个人画像词
    if (/zhenai|jiayuan|baihe|7799520|珍爱网|世纪佳缘|百合网/i.test(clean)) return;
    if (!targetArr.includes(clean)) targetArr.push(clean);
  };

  if (normCity) {
    // 1) 素人相亲角摘要向
    pushCleanQuery(ruleQueries, `${normCity} 相亲角 性别 出生 身高`);
    // 2) 近两年征婚向
    pushCleanQuery(ruleQueries, `${normCity} 征婚 1990 OR 1995 OR 1998 2025 OR 2026`);
    // 3) 本地婚恋站/论坛寻源向
    pushCleanQuery(ruleQueries, `${normCity} 相亲网 marryList OR 交友征婚`);
    // 4) 高信号素人社区向
    pushCleanQuery(ruleQueries, `${normCity} 找对象 单身 本科 OR 国企 OR 教师 2025 OR 2026`);
  }

  // 5) 县域扩圈向（若有 counties）
  if (countyList.length >= 2) {
    pushCleanQuery(ruleQueries, `${countyList[0].stem} ${countyList[1].stem} 相亲 征婚 找对象`);
  } else if (countyList.length === 1) {
    pushCleanQuery(ruleQueries, `${countyList[0].stem} ${normCity} 相亲 征婚 找对象`);
  }

  const aiQueries = [];
  const seedUrls = [];
  const localHints = [];
  let aiUsed = false;
  let aiTokens = 0;
  let aiModel = "";
  let aiRequestedModel = "";
  let aiAttemptedModels = [];
  let aiFallbackUsed = false;
  let strictLocked = false;
  let aiError = "";
  let aiFallbackReason = "";

  if (useAi && normCity) {
    if (typeof aiChatFn !== "function") {
      aiFallbackReason = "no_ai_channel";
      aiError = "未提供可用的 AI 调用通道";
    } else {
      const remainForAi = deadlineMs ? Number(deadlineMs) - Date.now() - 1200 : 10000;
      if (deadlineMs && remainForAi < 1500) {
        aiFallbackReason = "deadline_budget_tight";
        aiError = "剩余执行时间不足，已跳过 AI 搜索词规划";
      } else {
        const aiTimeoutMs = Math.max(2000, Math.min(10000, Math.round(remainForAi)));
        try {
          const prompt = [
            `你正在为中国城市「${province ? `${province}·` : ""}${normCity}」规划公开相亲征婚信息源搜索切片。`,
            countyList.length ? `已知下属区县：${countyList.slice(0, 8).map((c) => c.full).join("、")}。` : "",
            `请只输出严格 JSON 对象，不要解释文字：`,
            `{"queries":["最多3条针对${normCity}本土高校/国企/社区论坛/相亲角的干净搜索词，必须包含城市或区县名，不带个人偏好词，不含珍爱/佳缘/百合"],"seed_urls":["最多4个${normCity}本地真实公开社区/地方相亲站URL，不确定则留空数组"],"local_hints":["最多3个本地典型单位/高校/论坛名"]}`,
          ]
            .filter(Boolean)
            .join("\n");

          const aiRes = await aiChatFn({
            system: "你是寻缘雷达查询规划器，严格输出合法紧凑JSON，绝不编造不存在的URL或个人联系方式。",
            prompt,
            maxTokens: 1200,
            timeoutMs: aiTimeoutMs,
            fast: true,
          });
          const parsedAi = extractAiTextAndTokens(aiRes);
          aiTokens += parsedAi.tokens;
          aiRequestedModel = parsedAi.requested_model || "";
          aiAttemptedModels = parsedAi.attempted_models || [];
          aiFallbackUsed = Boolean(parsedAi.fallback_used);
          strictLocked = Boolean(parsedAi.strict_locked);
          if (parsedAi.ok) {
            aiModel = parsedAi.model || "";
            if (parsedAi.fallback_reason) aiFallbackReason = parsedAi.fallback_reason;
            const obj = extractJsonFromText(parsedAi.text);
            const rawQueries = Array.isArray(obj)
              ? obj
              : Array.isArray(obj?.queries)
                ? obj.queries
                : [];
            if (obj && (typeof obj === "object")) {
              aiUsed = true;
              for (const q of rawQueries.slice(0, 4)) {
                let qs = String(q || "").replace(/\s+/g, " ").trim();
                if (!qs) continue;
                if (!qs.includes(normCity) && !countyList.some((c) => qs.includes(c.stem))) {
                  qs = `${normCity} ${qs}`;
                }
                pushCleanQuery(aiQueries, qs);
              }
              // 保留 seed_urls 不丢弃（仅做安全与 Tier-C 过滤）
              const rawSeeds = Array.isArray(obj.seed_urls)
                ? obj.seed_urls
                : Array.isArray(obj.seedUrls)
                  ? obj.seedUrls
                  : [];
              for (const u of rawSeeds.slice(0, 6)) {
                const su = String(u || "").trim();
                if (isSafePublicUrl(su) && classifySearchResultDomain(su).tier !== "C" && !seedUrls.includes(su)) {
                  seedUrls.push(su);
                }
              }
              if (Array.isArray(obj.local_hints)) {
                for (const h of obj.local_hints.slice(0, 4)) {
                  const hs = String(h || "").trim();
                  if (hs && !localHints.includes(hs)) localHints.push(hs);
                }
              }
            } else {
              aiFallbackReason = "invalid_json";
              aiError = "AI 搜索词规划返回非合法 JSON";
            }
          } else {
            aiModel = "";
            aiFallbackReason = parsedAi.fallback_reason || "ai_call_failed";
            aiError = parsedAi.error || "AI 搜索词规划调用失败";
          }
        } catch (err) {
          const msg = String(err?.message || err || "ai_exception").slice(0, 120);
          aiModel = "";
          aiFallbackReason = /timeout|abort/i.test(msg) ? "ai_timeout" : "ai_exception";
          aiError = msg;
        }
      }
    }
  }

  // V5.6 核心修复：当 useAi && aiUsed 时，把 AI 生成的本土搜索词置顶，紧跟其后才是硬编码规则词，
  // 确保下游无 Search API Key 只取前 2 条时优先执行 AI 规划的搜索词！
  const mergedQueries = [];
  if (useAi && aiUsed && aiQueries.length > 0) {
    for (const q of aiQueries) pushCleanQuery(mergedQueries, q);
  }
  for (const q of ruleQueries) pushCleanQuery(mergedQueries, q);

  return {
    queries: mergedQueries.slice(0, 8),
    ai_queries: aiQueries,
    seed_urls: seedUrls,
    local_hints: localHints,
    ai_used: aiUsed,
    ai_tokens: aiTokens,
    ai_model: aiModel,
    ai_requested_model: aiRequestedModel,
    ai_attempted_models: aiAttemptedModels,
    ai_fallback_used: aiFallbackUsed,
    strict_locked: strictLocked,
    ai_error: aiError,
    ai_fallback_reason: aiFallbackReason,
  };
}

/* ==================== 5. Snippet-First 批量摘要提炼 ==================== */

function parseEduFromText(text) {
  const s = String(text || "");
  if (/博士|PhD/i.test(s)) return { edu_level: 5, edu_label: "博士" };
  if (/硕士|研究生|研[一二三]/.test(s)) return { edu_level: 4, edu_label: "硕士" };
  if (/本科|一本|二本|985|211|双一流|统招本|全日制本/.test(s)) return { edu_level: 3, edu_label: "本科" };
  if (/大专|专科/.test(s)) return { edu_level: 2, edu_label: "大专" };
  if (/高中|中专|职高/.test(s)) return { edu_level: 1, edu_label: "高中/中专" };
  return { edu_level: 0, edu_label: "未注明" };
}

function normTwoDigitYear(yy) {
  const n = Number(yy);
  if (!Number.isFinite(n)) return null;
  if (n >= 60 && n <= 99) return 1900 + n;
  if (n >= 0 && n <= 9) return 2000 + n;
  return null;
}

function detectPlatformLabel(url, domain = "") {
  const d = (domain || extractDomain(url)).toLowerCase();
  if (d.includes("toutiao.com")) return "今日头条·公开摘要";
  if (d.includes("zhihu.com")) return "知乎·公开摘要";
  if (d.includes("weibo.com") || d.includes("weibo.cn")) return "微博·公开摘要";
  if (d.includes("tieba.baidu.com")) return "百度贴吧·公开摘要";
  if (d.includes("douban.com")) return "豆瓣·公开摘要";
  if (d.includes("mp.weixin.qq.com")) return "公众号·公开摘要";
  if (d.includes("163.com")) return "网易·公开摘要";
  if (d.includes("sohu.com")) return "搜狐·公开摘要";
  if (d.includes("qq.com")) return "腾讯·公开摘要";
  return d ? `${d}·公开摘要` : "开放域·公开摘要";
}

function isPureAdOrSpamSnippet(text) {
  const s = String(text || "");
  return /(?:红娘牵线套餐|婚介加盟|相亲平台代理|婚恋机构招商|小程序源码|开发一套相亲|珍爱网VIP|百合网收费|婚恋网站搭建|定制相亲系统|刷单|兼职日结|正规贷款|房产中介推荐|代办证件)/i.test(
    s
  );
}

function hasMatchmakingOrProfileSignal(text) {
  const s = String(text || "");
  return /(?:相亲|征婚|找对象|脱单|交友|男嘉宾|女嘉宾|择偶|单身|寻缘|寻男友|寻女友|出生|身高|学历|本科|硕士|未婚|离异|19[789]\d年?|200[0-5]年?|[89]\d年|[89]0后|95后|00后|\d{2}岁|1[5-9]\d\s*(?:cm|厘米))/i.test(
    s
  );
}

function extractRuleCandidateFromSnippet(item, normCity, countyList) {
  const rawTitle = maskSensitiveText(String(item.title || "").trim());
  const rawSnippet = maskSensitiveText(String(item.snippet || "").trim());
  const combined = `${rawTitle}\n${rawSnippet}`.trim();
  const introPart = combined.split(/择偶(?:要求|标准|条件)|希望另一半|对另一半|理想对象|希望你/)[0] || combined;
  const reqMatch = combined.match(/(?:择偶(?:要求|标准|条件)|希望另一半|对另一半|理想对象|希望你)\s*[:：]?\s*([^\n]{4,180})/);
  const mateReq = reqMatch ? maskSensitiveText(reqMatch[1].trim()) : "";

  // 1) 性别推断（避开“找女生/征男友”中的对象性别词）
  let gender = "U";
  const introForSelf = introPart.replace(
    /(?:找|寻|征|希望|求|想找|诚找)[^，。；\n]{0,12}(?:女生|女孩|男生|男士|女士|小姐姐|小哥哥|小伙|姑娘|男友|女友|老公|老婆)/g,
    ""
  );
  const hasFemaleSelf =
    /(?:性别\s*[:：]?\s*女|本人女|我是女|独生女|女嘉宾|女生|姑娘|小姐姐|女士|(?:\d{2}|19\d{2}|200\d)\s*年\s*女|女\s*[，,\/|\s]\s*(?:19\d{2}|200\d|\d{2}年|\d{2}岁|1[5-7]\d))/.test(
      introForSelf
    );
  const hasMaleSelf =
    /(?:性别\s*[:：]?\s*男|本人男|我是男|独生子|男嘉宾|男生|小哥|小哥哥|男士|小伙|(?:\d{2}|19\d{2}|200\d)\s*年\s*男|男\s*[，,\/|\s]\s*(?:19\d{2}|200\d|\d{2}年|\d{2}岁|1[6-9]\d))/.test(
      introForSelf
    );

  if (hasFemaleSelf && !hasMaleSelf) gender = "F";
  else if (hasMaleSelf && !hasFemaleSelf) gender = "M";
  else if (/寻男友|征男友|找老公|寻夫|找男生|找男士/.test(combined) && !/寻女友|征女友|找老婆|找女生/.test(combined)) {
    gender = "F";
  } else if (/寻女友|征女友|找老婆|寻妻|找女生|找女士|找姑娘/.test(combined) && !/寻男友|征男友|找老公/.test(combined)) {
    gender = "M";
  }

  // 2) 出生年 / 年龄
  let birthYear = null;
  let age = null;
  const m4 = introPart.match(/(?:出生(?:年(?:份|月)?)?\s*[:：]?\s*|(?<!\d))(19[6-9]\d|200[0-8])\s*年?/);
  if (m4) {
    birthYear = Number(m4[1]);
    age = CURRENT_YEAR - birthYear;
  } else {
    const m2 = introPart.match(/(?<!\d)([789]\d|0[0-6])\s*(?:年|[男女](?:生|士|孩|嘉宾)?)/);
    if (m2) {
      birthYear = normTwoDigitYear(m2[1]);
      if (birthYear) age = CURRENT_YEAR - birthYear;
    }
  }
  const mAge = introPart.match(/(?:年龄\s*[:：]?\s*|今年\s*|现年\s*|(?<!\d))([2-5]\d)\s*岁/);
  if (mAge) {
    const a = Number(mAge[1]);
    if (a >= 19 && a <= 58) {
      if (!age) age = a;
      if (!birthYear) birthYear = CURRENT_YEAR - a;
    }
  }

  // 3) 身高
  let heightCm = null;
  const mh = introPart.match(/(?:身高\s*[:：]?\s*)(1[4-9]\d|20\d)|(?<!\d)(1[4-9]\d|20\d)\s*(?:cm|厘米)/i);
  if (mh) {
    heightCm = Number(mh[1] || mh[2]);
  } else {
    const mhMeter = introPart.match(/(?:身高\s*[:：]?\s*|^|[\s，,\/])1\.([4-9]\d)\s*米?/);
    if (mhMeter) heightCm = 100 + Number(mhMeter[1]);
  }

  // 4) 学历
  const { edu_level: eduLevel, edu_label: eduLabel } = parseEduFromText(introPart);

  // 5) 职业
  let occupation = "未注明";
  const occExplicit = introPart.match(/(?:职业|工作|单位|行业)\s*[:：]\s*([^，。；\n|\/]{2,18})/);
  if (occExplicit) {
    occupation = occExplicit[1].trim();
  } else {
    const occKw = introPart.match(
      /(?:公立|小学|中学|高中|高校|大学)?(?:教师|老师|医生|护士|公务员|事业编|事业单位|国企|央企|银行|工程师|程序员|软件开发|研发|会计|财务|律师|法务|设计师|运营|行政|科研|研究所|军工|个体|创业|自由职业|企业管理|文职|药师|幼师)/
    );
    if (occKw) occupation = occKw[0].trim();
  }

  // 6) 收入
  let incomeLabel = "未注明";
  const incM = introPart.match(/(?:年薪|年入|年收入|月薪|月入|月收入)\s*[:：]?\s*[\d.~-]+\s*(?:万|w|W|千|k|K|元|\+)?/);
  if (incM) incomeLabel = incM[0].trim();

  // 7) 房车
  const hcParts = [];
  if (/有房|已购房|全款房|按揭房|有婚房|有车有房|有房有车/.test(introPart) && !/无房|没房/.test(introPart)) {
    hcParts.push("有房");
  } else if (/无房|没房/.test(introPart)) {
    hcParts.push("无房");
  }
  if (/有车|已买车|有代步车|有车有房|有房有车/.test(introPart) && !/无车|没车/.test(introPart)) {
    hcParts.push("有车");
  } else if (/无车|没车/.test(introPart)) {
    hcParts.push("无车");
  }
  const housingCar = hcParts.length ? hcParts.join("，") : "未注明";

  // 8) 婚况（绝不编造未出现字段）
  let maritalStatus = "未注明";
  if (/离异带娃|离异有孩/.test(introPart)) maritalStatus = "离异带娃";
  else if (/离异无孩|离异未育|短婚未育/.test(introPart)) maritalStatus = "离异无孩";
  else if (/离异/.test(introPart)) maritalStatus = "离异";
  else if (/丧偶/.test(introPart)) maritalStatus = "丧偶";
  else if (/未婚|头婚|母胎单身/.test(introPart)) maritalStatus = "未婚";

  // 9) 区县
  let district = "";
  for (const c of countyList) {
    if (combined.includes(c.full) || combined.includes(c.stem)) {
      district = c.full;
      break;
    }
  }

  // 信号计数：确保至少有 2 个具体人像信号（避免把普通新闻误提取为候选人）
  let signalCount = 0;
  if (gender !== "U") signalCount++;
  if (birthYear || age) signalCount++;
  if (heightCm) signalCount++;
  if (eduLevel > 0) signalCount++;
  if (occupation !== "未注明") signalCount++;
  if (housingCar !== "未注明") signalCount++;
  if (maritalStatus !== "未注明") signalCount++;
  if (incomeLabel !== "未注明") signalCount++;

  if (signalCount < 2) return null;

  const yearTag = birthYear ? `${String(birthYear).slice(2)}年` : age ? `${age}岁` : "";
  const genderTag = gender === "F" ? "女" : gender === "M" ? "男" : "";
  const occTag = occupation !== "未注明" ? occupation.slice(0, 8) : "";
  const nickname =
    [yearTag, normCity || district, genderTag ? `${genderTag}嘉宾` : "线索", occTag]
      .filter(Boolean)
      .join("·")
      .slice(0, 26) || rawTitle.slice(0, 22);

  let postDate = normalizePubDate(item.published_at || "");
  if (!postDate) {
    const dm = combined.match(/(202[0-6])[-/.年](0?[1-9]|1[0-2])[-/.月](0?[1-9]|[12]\d|3[01])/);
    if (dm) postDate = normalizePubDate(dm[0]);
  }
  if (postDate && isExpiredPubDate(postDate)) return null;

  const sourcePlatform = detectPlatformLabel(item.url, item.domain);
  const selfIntro = rawSnippet ? rawSnippet.slice(0, 260) : rawTitle.slice(0, 180);
  const snippetMeta = resolveSnippetSourceMeta(item.url);

  return {
    nickname,
    code_name: nickname,
    gender,
    birth_year: birthYear,
    age,
    height_cm: heightCm,
    edu_level: eduLevel,
    edu_label: eduLabel,
    education: eduLabel,
    occupation,
    income_label: incomeLabel,
    income_text: incomeLabel,
    marital_status: maritalStatus,
    housing_car: housingCar,
    city: normCity || "未注明",
    district,
    self_intro: selfIntro,
    mate_req: mateReq,
    req_raw: mateReq,
    source_platform: sourcePlatform,
    source_title: rawTitle.slice(0, 120),
    source_url: item.url,
    source_tier: "T2",
    source_kind: snippetMeta.source_kind,
    snippet_verified_note: snippetMeta.source_note,
    source_note: snippetMeta.source_note,
    post_date: postDate || null,
    published_at: postDate || null,
    raw_text: combined.slice(0, 600),
    raw_masked: combined.slice(0, 600),
  };
}

function sanitizeAiSnippetCandidate(aiItem, origItem, normCity, countyList) {
  if (!aiItem || typeof aiItem !== "object" || !origItem) return null;
  const gRaw = String(aiItem.gender || "U").trim().toUpperCase();
  const gender = gRaw === "F" || gRaw === "女" ? "F" : gRaw === "M" || gRaw === "男" ? "M" : "U";

  let birthYear = Number(aiItem.birth_year);
  birthYear = Number.isFinite(birthYear) && birthYear >= 1965 && birthYear <= 2008 ? Math.round(birthYear) : null;
  let age = Number(aiItem.age);
  age = Number.isFinite(age) && age >= 19 && age <= 58 ? Math.round(age) : null;
  if (!age && birthYear) age = CURRENT_YEAR - birthYear;
  if (!birthYear && age) birthYear = CURRENT_YEAR - age;

  let heightCm = Number(aiItem.height_cm);
  heightCm = Number.isFinite(heightCm) && heightCm >= 140 && heightCm <= 210 ? Math.round(heightCm) : null;

  const rawEdu = String(aiItem.edu_label || aiItem.education || "").trim();
  const parsedEdu = parseEduFromText(rawEdu);
  const eduLevel = parsedEdu.edu_level;
  const eduLabel = parsedEdu.edu_label;

  const occupation = maskSensitiveText(String(aiItem.occupation || "").trim()).slice(0, 24) || "未注明";
  const incomeLabel = maskSensitiveText(String(aiItem.income_label || aiItem.income_text || "").trim()).slice(0, 24) || "未注明";
  const housingCar = maskSensitiveText(String(aiItem.housing_car || "").trim()).slice(0, 24) || "未注明";
  const maritalStatus = maskSensitiveText(String(aiItem.marital_status || "").trim()).slice(0, 16) || "未注明";
  const mateReq = maskSensitiveText(String(aiItem.mate_req || aiItem.req_raw || "").trim()).slice(0, 200);

  let district = maskSensitiveText(String(aiItem.district || "").trim()).slice(0, 16);
  if (!district) {
    const blob = `${origItem.title || ""} ${origItem.snippet || ""}`;
    for (const c of countyList) {
      if (blob.includes(c.full) || blob.includes(c.stem)) {
        district = c.full;
        break;
      }
    }
  }

  let signals = 0;
  if (gender !== "U") signals++;
  if (birthYear || age) signals++;
  if (heightCm) signals++;
  if (eduLevel > 0) signals++;
  if (occupation !== "未注明") signals++;
  if (housingCar !== "未注明") signals++;
  if (maritalStatus !== "未注明") signals++;
  if (incomeLabel !== "未注明") signals++;
  if (signals < 2) return null;

  const rawTitle = maskSensitiveText(String(origItem.title || "").trim());
  const rawSnippet = maskSensitiveText(String(origItem.snippet || "").trim());
  const selfIntro =
    maskSensitiveText(String(aiItem.self_intro || "").trim()).slice(0, 260) || rawSnippet.slice(0, 260);
  const nickClean = maskSensitiveText(String(aiItem.nickname || "").trim()).slice(0, 24);
  const yearTag = birthYear ? `${String(birthYear).slice(2)}年` : age ? `${age}岁` : "";
  const genderTag = gender === "F" ? "女" : gender === "M" ? "男" : "";
  const nickname =
    nickClean ||
    [yearTag, normCity || district, genderTag ? `${genderTag}嘉宾` : "线索", occupation !== "未注明" ? occupation.slice(0, 8) : ""]
      .filter(Boolean)
      .join("·")
      .slice(0, 26);

  const postDate = normalizePubDate(aiItem.post_date || origItem.published_at || "");
  if (postDate && isExpiredPubDate(postDate)) return null;

  const combined = `${rawTitle}\n${rawSnippet}`.trim();
  const sourcePlatform = detectPlatformLabel(origItem.url, origItem.domain);
  const snippetMeta = resolveSnippetSourceMeta(origItem.url);

  return {
    nickname,
    code_name: nickname,
    gender,
    birth_year: birthYear,
    age,
    height_cm: heightCm,
    edu_level: eduLevel,
    edu_label: eduLabel,
    education: eduLabel,
    occupation,
    income_label: incomeLabel,
    income_text: incomeLabel,
    marital_status: maritalStatus,
    housing_car: housingCar,
    city: normCity || "未注明",
    district,
    self_intro: selfIntro,
    mate_req: mateReq,
    req_raw: mateReq,
    source_platform: sourcePlatform,
    source_title: rawTitle.slice(0, 120),
    source_url: origItem.url,
    source_tier: "T2",
    source_kind: snippetMeta.source_kind,
    snippet_verified_note: snippetMeta.source_note,
    source_note: snippetMeta.source_note,
    post_date: postDate || null,
    published_at: postDate || null,
    raw_text: combined.slice(0, 600),
    raw_masked: combined.slice(0, 600),
  };
}

function mergeSnippetCandidate(ruleC, aiC) {
  if (!ruleC) return aiC;
  if (!aiC) return ruleC;
  const snippetMeta = resolveSnippetSourceMeta(ruleC.source_url || aiC.source_url || "");
  return {
    ...ruleC,
    gender: aiC.gender !== "U" ? aiC.gender : ruleC.gender,
    birth_year: aiC.birth_year ?? ruleC.birth_year,
    age: aiC.age ?? ruleC.age,
    height_cm: aiC.height_cm ?? ruleC.height_cm,
    edu_level: Math.max(aiC.edu_level || 0, ruleC.edu_level || 0),
    edu_label: (aiC.edu_level || 0) >= (ruleC.edu_level || 0) && aiC.edu_label !== "未注明" ? aiC.edu_label : ruleC.edu_label,
    education: (aiC.edu_level || 0) >= (ruleC.edu_level || 0) && aiC.edu_label !== "未注明" ? aiC.edu_label : ruleC.education,
    occupation: aiC.occupation !== "未注明" ? aiC.occupation : ruleC.occupation,
    income_label: aiC.income_label !== "未注明" ? aiC.income_label : ruleC.income_label,
    income_text: aiC.income_label !== "未注明" ? aiC.income_label : ruleC.income_text,
    housing_car: aiC.housing_car !== "未注明" ? aiC.housing_car : ruleC.housing_car,
    marital_status: aiC.marital_status !== "未注明" ? aiC.marital_status : ruleC.marital_status,
    district: aiC.district || ruleC.district,
    mate_req: aiC.mate_req || ruleC.mate_req,
    req_raw: aiC.mate_req || ruleC.req_raw,
    self_intro: aiC.self_intro && aiC.self_intro.length >= (ruleC.self_intro || "").length ? aiC.self_intro : ruleC.self_intro,
    source_kind: snippetMeta.source_kind,
    source_tier: "T2",
    snippet_verified_note: snippetMeta.source_note,
    source_note: snippetMeta.source_note,
  };
}

export async function extractCandidatesFromSnippets({
  snippets = [],
  city = "",
  cityCounties = [],
  aiChatFn = null,
  useAi = false,
  deadlineMs = null,
} = {}) {
  const normCity = normalizeCityToken(city);
  const countyList = normalizeCountyNames(cityCounties);

  // Step 1: 高信号预筛
  const highSignal = [];
  let expiredSkipped = 0;
  let droppedAdOrLowSignal = 0;

  for (const raw of Array.isArray(snippets) ? snippets : []) {
    if (!raw || !raw.url || !isSafePublicUrl(raw.url)) {
      droppedAdOrLowSignal++;
      continue;
    }
    const cls = classifySearchResultDomain(raw.url, raw.title, raw.snippet);
    if (cls.tier === "C") {
      droppedAdOrLowSignal++;
      continue;
    }

    const title = maskSensitiveText(String(raw.title || "").trim());
    const snippet = maskSensitiveText(String(raw.snippet || "").trim());
    const blob = `${title} ${snippet}`;

    // 时效红线（<2023-12-01 直接剔除）
    let pubDate = normalizePubDate(raw.published_at || "");
    if (!pubDate) {
      const dm = blob.match(/(202[0-6])[-/.年](0?[1-9]|1[0-2])[-/.月](0?[1-9]|[12]\d|3[01])/);
      if (dm) pubDate = normalizePubDate(dm[0]);
    }
    if (pubDate && isExpiredPubDate(pubDate)) {
      expiredSkipped++;
      continue;
    }

    if (isPureAdOrSpamSnippet(blob)) {
      droppedAdOrLowSignal++;
      continue;
    }

    const matchesGeo =
      !normCity ||
      blob.includes(normCity) ||
      countyList.some((c) => blob.includes(c.full) || blob.includes(c.stem));
    if (!matchesGeo || !hasMatchmakingOrProfileSignal(blob)) {
      droppedAdOrLowSignal++;
      continue;
    }

    highSignal.push({
      ...raw,
      title,
      snippet,
      domain: raw.domain || extractDomain(raw.url),
      published_at: pubDate || "",
    });
  }

  // 供前端在后端 ctx.ai.chat 失败/返回 0 Token 时用浏览器 SSO 通道无缝接力提炼
  const rawSnippets = highSignal.slice(0, 12).map((it) => ({
    title: String(it.title || "").slice(0, 140),
    snippet: String(it.snippet || "").slice(0, 320),
    url: it.url,
    domain: it.domain || extractDomain(it.url),
    published_at: it.published_at || "",
  }));

  // Step 2: 0-Token 规则摘要直提
  const ruleMap = new Map();
  for (let i = 0; i < highSignal.length; i++) {
    const c = extractRuleCandidateFromSnippet(highSignal[i], normCity, countyList);
    if (c) ruleMap.set(i, c);
  }

  // Step 3: AI 批量打包摘要直提（1 次调用处理最多 10 条摘要，省 ~70% Token）
  let aiUsed = false;
  let aiTokens = 0;
  let aiModel = "";
  let aiRequestedModel = "";
  let aiAttemptedModels = [];
  let aiFallbackUsed = false;
  let strictLocked = false;
  let aiError = "";
  let aiFallbackReason = "";
  const aiMap = new Map();

  if (useAi && highSignal.length > 0) {
    if (typeof aiChatFn !== "function") {
      aiFallbackReason = "no_ai_channel";
      aiError = "未提供可用的 AI 调用通道";
    } else {
      const remainForAi = deadlineMs ? Number(deadlineMs) - Date.now() - 800 : 10000;
      if (deadlineMs && remainForAi < 1500) {
        aiFallbackReason = "deadline_budget_tight";
        aiError = "剩余执行时间不足，已回退规则摘要直提";
      } else {
        const aiTimeoutMs = Math.max(2000, Math.min(10000, Math.round(remainForAi)));
        const batch = highSignal.slice(0, 10);
        const itemsText = batch
          .map(
            (it, idx) =>
              `[${idx}] 来源：${it.domain || "公开网页"}${it.published_at ? ` (${it.published_at})` : ""}\n标题：${it.title.slice(0, 90)}\n摘要：${it.snippet.slice(0, 280)}`
          )
          .join("\n---\n");

        const prompt = [
          `以下是「${normCity || "目标城市"}」公开搜索结果中的 ${batch.length} 条相亲/征婚摘要（已脱敏）。`,
          `任务：逐条识别其中的【真实个人征婚/相亲嘉宾】信息，跳过婚介广告、加盟招商、新闻评论或非个人帖；若单条摘要含多位嘉宾可输出多条相同 idx 的对象。`,
          `硬性红线：`,
          `1. 严禁编造摘要中未出现的任何数值/职业/学历/房车/婚况（未提及一律填 null 或 ""）。`,
          `2. 严禁输出任何手机号、微信号、QQ号、邮箱或身份证号。`,
          `3. 严格输出 JSON（支持裸数组或 {"candidates":[...]}），不要输出额外解释文字：`,
          `{"candidates":[{"idx":0,"nickname":"简洁代号(如95年女教师)","gender":"F|M|U","birth_year":1995,"age":31,"height_cm":165,"edu_label":"本科","occupation":"","income_label":"","housing_car":"","marital_status":"","district":"","self_intro":"客观简述","mate_req":"择偶要求"}]}`,
          `\n摘要列表：\n${itemsText}`,
        ].join("\n");

        try {
          const aiRes = await aiChatFn({
            system: "你是寻缘雷达批量摘要结构化提炼引擎，严格输出合法JSON，绝不编造未出现字段，绝不输出任何联系方式。",
            prompt,
            maxTokens: 1800,
            timeoutMs: aiTimeoutMs,
            fast: true,
          });
          const parsedAi = extractAiTextAndTokens(aiRes);
          aiTokens += parsedAi.tokens;
          aiRequestedModel = parsedAi.requested_model || "";
          aiAttemptedModels = parsedAi.attempted_models || [];
          aiFallbackUsed = Boolean(parsedAi.fallback_used);
          strictLocked = Boolean(parsedAi.strict_locked);
          if (parsedAi.ok) {
            aiModel = parsedAi.model || "";
            if (parsedAi.fallback_reason) aiFallbackReason = parsedAi.fallback_reason;
            const parsedJson = extractJsonFromText(parsedAi.text);
            const list = Array.isArray(parsedJson)
              ? parsedJson
              : Array.isArray(parsedJson?.candidates)
                ? parsedJson.candidates
                : Array.isArray(parsedJson?.items)
                  ? parsedJson.items
                  : Array.isArray(parsedJson?.results)
                    ? parsedJson.results
                    : Array.isArray(parsedJson?.data)
                      ? parsedJson.data
                      : parsedJson && typeof parsedJson === "object" && Number.isInteger(Number(parsedJson.idx))
                        ? [parsedJson]
                        : null;
            if (Array.isArray(list)) {
              aiUsed = true;
              for (const row of list) {
                const idx = Number(row?.idx);
                if (!Number.isInteger(idx) || idx < 0 || idx >= batch.length) continue;
                const cleanC = sanitizeAiSnippetCandidate(row, batch[idx], normCity, countyList);
                if (cleanC) {
                  if (!aiMap.has(idx)) aiMap.set(idx, []);
                  aiMap.get(idx).push(cleanC);
                }
              }
            } else {
              aiFallbackReason = "invalid_json";
              aiError = "AI 摘要批提返回非合法 JSON";
            }
          } else {
            aiModel = "";
            aiFallbackReason = parsedAi.fallback_reason || "ai_call_failed";
            aiError = parsedAi.error || "AI 摘要批提调用失败";
          }
        } catch (err) {
          const msg = String(err?.message || err || "ai_exception").slice(0, 120);
          aiModel = "";
          aiFallbackReason = /timeout|abort/i.test(msg) ? "ai_timeout" : "ai_exception";
          aiError = msg;
        }
      }
    }
  }

  // Step 4: 合并去重（保留原有规则抽取作为合并补全）
  const merged = [];
  const seenKey = new Set();
  const pushDedup = (c) => {
    if (!c) return;
    const dedupKey = `${canonicalizeUrlKey(c.source_url)}|${c.gender}|${c.birth_year || ""}|${c.height_cm || ""}`;
    if (seenKey.has(dedupKey)) return;
    seenKey.add(dedupKey);
    merged.push(c);
  };

  for (let i = 0; i < highSignal.length; i++) {
    const ruleC = ruleMap.get(i) || null;
    const aiList = aiMap.get(i) || [];
    if (aiList.length === 1) {
      pushDedup(mergeSnippetCandidate(ruleC, aiList[0]));
    } else if (aiList.length > 1) {
      for (const ac of aiList) pushDedup(ac);
    } else if (ruleC) {
      pushDedup(ruleC);
    }
  }

  return {
    candidates: merged,
    pre_filtered_count: highSignal.length,
    expired_skipped: expiredSkipped,
    dropped_ad_or_low_signal: droppedAdOrLowSignal,
    ai_used: aiUsed,
    ai_tokens: aiTokens,
    ai_model: aiModel,
    ai_requested_model: aiRequestedModel,
    ai_attempted_models: aiAttemptedModels,
    ai_fallback_used: aiFallbackUsed,
    strict_locked: strictLocked,
    ai_error: aiError,
    ai_fallback_reason: aiFallbackReason,
    raw_snippets: rawSnippets,
  };
}
