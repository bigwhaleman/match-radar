// MatchRadar V5.19.0 - 全站唯一原帖可达性验活核心引擎与 SSRF 防护模块
// 纯 ESM、零外部/Node 内置依赖，适配 oc-site Worker (128MiB / SQLite / 8次fetch配额) 与 Node.js
// 核心职责：强化 SSRF 校验 · 0ms 静态规则门禁 · 手动逐跳安全重定向(32KB截断+GBK/UTF-8解码) · Host 熔断与 SQLite 缓存 · 批处理去重验活

const MAX_PROBE_READ_BYTES = 32 * 1024;
const MAX_REDIRECT_HOPS = 4;

const CACHE_TTL_OK_MS = 7 * 24 * 60 * 60 * 1000;        // 7 天
const CACHE_TTL_DEAD_MS = 72 * 60 * 60 * 1000;          // 72 小时
const CACHE_TTL_TRANSIENT_MS = 10 * 60 * 1000;          // 10 分钟
const HOST_CIRCUIT_TTL_MS = 24 * 60 * 60 * 1000;        // 24 小时
const HOST_CIRCUIT_THRESHOLD = 3;                       // 单 Host 连续 3 次触发熔断

const DEFAULT_PROBE_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
  "Cache-Control": "no-cache",
};

// 内置 T3 商业婚恋站与伪本地化黑名单（防循环依赖 api.mjs，同时支持调用方传入 extraMeta.isBlockedCommercial）
const BUILTIN_COMMERCIAL_DOMAINS = [
  "zhenai.com",
  "jiayuan.com",
  "baihe.com",
  "marry5.com",
  "marry52.com",
  "tantanapp.com",
  "soulapp.cn",
  "yike.com",
  "youyuan.com",
  "zhiji.com",
  "izhenxin.com",
  "51taonan.com",
  "qingxun.com",
  "7799520.com",
  "hongniang.com",
  "loveinhere.com",
];

// 永久禁用 / 403 WAF / 登录墙 / 强验证码源
const DISABLED_SOURCE_RULES = [
  { domains: ["ccoo.cn", "pccoo.cn"], reason: "ccoo_waf_403_disabled" },
  { domains: ["junlian.me"], reason: "junlian_waf_403_disabled" },
  { domains: ["xianlv.net"], reason: "xianlv_login_wall_disabled" },
  { domains: ["10100.com"], reason: "disabled_source_10100" },
  { domains: ["wappass.baidu.com", "sec.douban.com"], reason: "disabled_captcha_host" },
];

// 触发 Host 级 24h 熔断的原因集合
const HOST_CIRCUIT_REASONS = new Set([
  "http_403_or_blocked",
  "login_wall_redirect",
  "waf_captcha_or_login_wall",
  "conn_refused",
]);

// 200 页面软 404 / 删帖 / 会员注销关键词（检测前 32KB 正文）
const SOFT_404_PATTERNS = [
  "该会员的资料目前不能查看",
  "目前不能查看",
  "该会员不存在",
  "会员不存在",
  "用户不存在",
  "档案已关闭",
  "档案已隐藏",
  "已注销",
  "信息已删除",
  "帖子不存在",
  "该帖已被删除",
  "该帖已过期",
  "帖子已过期",
  "内容不存在或已被删除",
  "暂不支持查看",
  "指定的主题不存在",
  "抱歉，指定的主题不存在",
  "您访问的页面不存在",
  "页面未找到",
];

// <title> 或短页面（< 8000 字符）WAF / 人机验证 / 登录墙特征
const WAF_CAPTCHA_LOGIN_RE =
  /(?:403\s*Forbidden|Access\s*Denied|Just\s*a\s*moment|Attention\s*Required|请确认您是人类|网络安全验证|人机验证|安全验证|访问验证|请先登录|登录后查看|无权访问|您需要登录|cf-challenge|geetest|g-recaptcha)/i;

/* ==================== 基础工具与 SQLite 适配 ==================== */

function nowIso() {
  return new Date().toISOString();
}

function addMsIso(ms) {
  return new Date(Date.now() + ms).toISOString();
}

function adaptDb(db) {
  if (!db || db.ready === false) {
    return {
      ready: false,
      exec: async () => {},
      run: async () => ({ changes: 0 }),
      get: async () => null,
      query: async () => [],
    };
  }
  if (typeof db.query === "function" && typeof db.run === "function") {
    return {
      ready: true,
      exec: async (sql) => (typeof db.exec === "function" ? db.exec(sql) : db.run(sql, [])),
      run: async (sql, params = []) => db.run(sql, params),
      get: async (sql, params = []) =>
        typeof db.get === "function" ? db.get(sql, params) : ((await db.query(sql, params))?.[0] ?? null),
      query: async (sql, params = []) => (await db.query(sql, params)) || [],
    };
  }
  if (typeof db.prepare === "function") {
    return {
      ready: true,
      exec: async (sql) => db.exec(sql),
      run: async (sql, params = []) => db.prepare(sql).run(...params),
      get: async (sql, params = []) => db.prepare(sql).get(...params) ?? null,
      query: async (sql, params = []) => db.prepare(sql).all(...params) || [],
    };
  }
  return {
    ready: false,
    exec: async () => {},
    run: async () => ({ changes: 0 }),
    get: async () => null,
    query: async () => [],
  };
}

async function sha256Hex(input) {
  const text = String(input ?? "");
  try {
    if (globalThis.crypto?.subtle?.digest) {
      const data = new TextEncoder().encode(text);
      const buf = await globalThis.crypto.subtle.digest("SHA-256", data);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
  } catch (_) {}
  let h1 = 0xdeadbeef ^ text.length;
  let h2 = 0x41c6ce57 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

function hostMatchesDomain(host, domain) {
  const h = String(host || "").toLowerCase();
  const d = String(domain || "").toLowerCase();
  return Boolean(h && d && (h === d || h.endsWith(`.${d}`)));
}

function isFetchQuotaError(err) {
  const code = String(err?.code || "").toUpperCase();
  const msg = String(err?.message || err || "");
  return (
    code === "FETCH_QUOTA_EXCEEDED" ||
    /FETCH_QUOTA_EXCEEDED|too many subrequests|subrequest limit|fetch quota/i.test(msg)
  );
}

export function canonicalizeKnownWafUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || "").trim());
    const host = u.hostname.toLowerCase();
    // 搜狐 www.sohu.com/a/... 在海外边缘节点(OverSea_E0)对 macOS Chrome 返回 403 Forbidden，
    // 统一规范化为全平台 200 OK 的 https://m.sohu.com/a/...
    if (
      (u.protocol === "http:" || u.protocol === "https:") &&
      host === "www.sohu.com" &&
      /^\/a\/[A-Za-z0-9_]+/i.test(u.pathname)
    ) {
      u.protocol = "https:";
      u.hostname = "m.sohu.com";
      return u.href;
    }
    // 萧内网桌面帖规范化：http(s)://(www.)?zaixs.com/thread-<tid>-<p>-<x>.html -> https://www.zaixs.com/thread-<tid>-1-1.html
    if (
      (u.protocol === "http:" || u.protocol === "https:") &&
      (host === "zaixs.com" || host === "www.zaixs.com")
    ) {
      const m = u.pathname.match(/^\/thread-(\d{1,12})-\d+-\d+\.html$/i);
      if (m) {
        return `https://www.zaixs.com/thread-${m[1]}-1-1.html`;
      }
    }
    // 萧内网官方分享页规范化：统一升级 HTTPS 并保留纯数字 tid
    if (
      (u.protocol === "http:" || u.protocol === "https:") &&
      host === "share.zaixs.com" &&
      /^\/wap\/thread\/view-thread\/?$/i.test(u.pathname)
    ) {
      const tid = String(u.searchParams.get("tid") || "").trim();
      if (/^\d{1,12}$/.test(tid)) {
        return `https://share.zaixs.com/wap/thread/view-thread?tid=${tid}`;
      }
    }
    return u.href;
  } catch (_) {
    return String(rawUrl || "").trim();
  }
}

export function normalizeReachabilityUrl(rawUrl, { stripHash = false } = {}) {
  try {
    const u = new URL(canonicalizeKnownWafUrl(rawUrl));
    if (stripHash) u.hash = "";
    return u.href;
  } catch (_) {
    return String(rawUrl || "").trim();
  }
}

/* ==================== 1. SQLite 幂等建表与过期清理 ==================== */

export async function ensureLinkHealthSchema(db) {
  const conn = adaptDb(db);
  if (!conn.ready) return false;
  await conn.exec(`
    CREATE TABLE IF NOT EXISTS link_health_cache (
      url_hash TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      host TEXT NOT NULL,
      status TEXT NOT NULL,
      http_status INTEGER DEFAULT 0,
      final_url TEXT DEFAULT '',
      reason TEXT DEFAULT '',
      checked_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_link_health_cache_expires
      ON link_health_cache(expires_at);
    CREATE INDEX IF NOT EXISTS idx_link_health_cache_host
      ON link_health_cache(host);

    CREATE TABLE IF NOT EXISTS link_host_health (
      host TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      consecutive_block_count INTEGER DEFAULT 0,
      last_reason TEXT DEFAULT '',
      updated_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_link_host_health_expires
      ON link_host_health(expires_at);
  `);
  return true;
}

export async function cleanupExpiredLinkHealth(db) {
  const conn = adaptDb(db);
  if (!conn.ready) return { cache_deleted: 0, host_deleted: 0 };
  const now = nowIso();
  try {
    const r1 = await conn.run(`DELETE FROM link_health_cache WHERE expires_at <= ?`, [now]);
    const r2 = await conn.run(`DELETE FROM link_host_health WHERE expires_at <= ?`, [now]);
    return {
      cache_deleted: Number(r1?.changes || 0),
      host_deleted: Number(r2?.changes || 0),
    };
  } catch (_) {
    return { cache_deleted: 0, host_deleted: 0 };
  }
}

/* ==================== 2. 强化版 SSRF 防护 ==================== */

function parseIpv6Hextets(rawV6) {
  const s = String(rawV6 || "").trim().toLowerCase();
  if (!s || s.includes("%")) return null;

  // 若含混合 IPv4 尾段（如 ::ffff:127.0.0.1），先转为两个 16 位十六进制段
  let work = s;
  const lastColon = work.lastIndexOf(":");
  if (lastColon !== -1 && work.slice(lastColon + 1).includes(".")) {
    const ipv4Part = work.slice(lastColon + 1);
    const octets = ipv4Part.split(".");
    if (octets.length !== 4) return null;
    const nums = octets.map((o) => (/^\d{1,3}$/.test(o) ? Number(o) : -1));
    if (nums.some((n) => n < 0 || n > 255)) return null;
    const hi = ((nums[0] << 8) | nums[1]).toString(16);
    const lo = ((nums[2] << 8) | nums[3]).toString(16);
    work = `${work.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const dblParts = work.split("::");
  if (dblParts.length > 2) return null;

  const parseSide = (part) => {
    if (!part) return [];
    const segs = part.split(":");
    const vals = [];
    for (const seg of segs) {
      if (!/^[0-9a-f]{1,4}$/.test(seg)) return null;
      vals.push(parseInt(seg, 16));
    }
    return vals;
  };

  if (dblParts.length === 1) {
    const vals = parseSide(dblParts[0]);
    return vals && vals.length === 8 ? vals : null;
  }

  const left = parseSide(dblParts[0]);
  const right = parseSide(dblParts[1]);
  if (!left || !right) return null;
  const fill = 8 - (left.length + right.length);
  if (fill < 1) return null;
  return [...left, ...new Array(fill).fill(0), ...right];
}

function isPrivateOrForbiddenIpv6(v6Str) {
  const s = String(v6Str || "").replace(/^\[|\]$/g, "").toLowerCase();
  if (!s) return true;
  if (s === "::1" || s === "::" || s.includes("%")) return true;
  if (/^(?:fe[89ab][0-9a-f]?|fc|fd|::ffff:)/i.test(s) || s.includes("ffff:")) return true;

  const h = parseIpv6Hextets(s);
  if (!h) return true;

  // 未指定 :: 与回环 ::1
  const allZeroPrefix7 =
    h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0 && h[6] === 0;
  if (allZeroPrefix7 && (h[7] === 0 || h[7] === 1)) return true;

  // 链路本地 fe80::/10
  if ((h[0] & 0xffc0) === 0xfe80) return true;
  // 私有唯一本地 fc00::/7 (fc00..fdff)
  if ((h[0] & 0xfe00) === 0xfc00) return true;
  // 组播 ff00::/8
  if ((h[0] & 0xff00) === 0xff00) return true;
  // IPv4 映射 ::ffff:0:0/96 与 IPv4 兼容 ::/96
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && (h[5] === 0 || h[5] === 0xffff)) {
    return true;
  }
  // IPv4 翻译 ::ffff:0:0:0/96 或 NAT64 64:ff9b::/96
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0) return true;
  if (h[0] === 0x0064 && h[1] === 0xff9b) return true;
  // 废弃站点本地 fec0::/10 与文档地址 2001:db8::/32
  if ((h[0] & 0xffc0) === 0xfec0) return true;
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true;
  return false;
}

function isPrivateOrForbiddenIpv4(octets) {
  if (!Array.isArray(octets) || octets.length !== 4) return true;
  const [a, b, c, d] = octets;
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  if (a === 0) return true;                              // 0.0.0.0/8
  if (a === 10) return true;                             // 10.0.0.0/8
  if (a === 127) return true;                            // 127.0.0.0/8
  if (a === 169 && b === 254) return true;               // 169.254.0.0/16 链路本地/云元数据
  if (a === 172 && b >= 16 && b <= 31) return true;      // 172.16.0.0/12
  if (a === 192 && b === 168) return true;               // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true;     // 100.64.0.0/10 CGNAT
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true;  // 基准测试保留网段
  if (a === 198 && b === 51 && c === 100) return true;   // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true;    // TEST-NET-3
  if (a >= 224) return true;                             // 组播与保留/广播
  return false;
}

function hasObfuscatedRawIpHost(raw) {
  const m = String(raw || "").match(/^https?:\/\/([^/?#\\]+)/i);
  if (!m) return true;
  const authority = m[1];
  // 禁止 URL 内嵌认证信息
  if (authority.includes("@")) return true;

  // 提取原始主机段（跳过 [ipv6]）
  let rawHost = authority;
  if (rawHost.startsWith("[")) {
    const closeIdx = rawHost.indexOf("]");
    if (closeIdx === -1) return true;
    rawHost = rawHost.slice(0, closeIdx + 1);
    return false;
  }
  const colonIdx = rawHost.lastIndexOf(":");
  if (colonIdx !== -1) {
    rawHost = rawHost.slice(0, colonIdx);
  }
  rawHost = rawHost.trim().toLowerCase().replace(/\.+$/, "");
  if (!rawHost) return true;

  // 禁止纯整数 IP（如 2130706433 / 134744072）与纯十六进制 IP（如 0x7f000001）
  if (/^\d+$/.test(rawHost) || /^0x[0-9a-f]+$/i.test(rawHost)) return true;

  // 若所有点分段均为数字/八进制/十六进制格式，则仅允许规范十进制 4 段 IPv4（拒绝八进制 0177、十六进制 0x7f、缩写 127.1）
  const segs = rawHost.split(".");
  if (segs.every((seg) => /^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(seg))) {
    if (segs.length !== 4) return true;
    for (const seg of segs) {
      if (/^0x/i.test(seg)) return true;
      if (seg.length > 1 && seg.startsWith("0")) return true;
    }
  }
  return false;
}

export function isHardenedPublicUrl(rawUrl) {
  if (typeof rawUrl !== "string") return false;
  const raw = rawUrl.trim();
  if (!raw || raw.length > 2048) return false;
  if (/[\x00-\x1f\x7f\s]/.test(raw)) return false;

  // 先在 WHATWG URL 自动规整前拦截纯整数/八进制/十六进制/缩写 IP 与内嵌凭证
  if (hasObfuscatedRawIpHost(raw)) return false;

  let u;
  try {
    u = new URL(raw);
  } catch (_) {
    return false;
  }

  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  if (u.username || u.password) return false;
  if (u.port && u.port !== "80" && u.port !== "443") return false;

  const rawHostname = String(u.hostname || "").toLowerCase();
  if (!rawHostname) return false;

  // IPv6 字面量检查
  if (rawHostname.startsWith("[") || rawHostname.includes(":")) {
    return !isPrivateOrForbiddenIpv6(rawHostname);
  }

  const host = rawHostname.replace(/\.+$/, "");
  if (!host) return false;
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "[::1]" ||
    host === "ip6-localhost" ||
    host === "ip6-loopback" ||
    host === "metadata.google.internal"
  ) {
    return false;
  }
  if (
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost") ||
    host.endsWith(".localdomain") ||
    host.endsWith(".home.arpa")
  ) {
    return false;
  }

  // 标准点分十进制 IPv4
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    const octets = host.split(".").map((n) => Number(n));
    return !isPrivateOrForbiddenIpv4(octets);
  }

  // 域名必须含有效 TLD（非纯数字后缀）且字符合法
  if (!host.includes(".")) return false;
  if (!/^[a-z0-9.-]+$/.test(host) || host.includes("..")) return false;
  const tld = host.slice(host.lastIndexOf(".") + 1);
  if (!/^(?:[a-z]{2,}|xn--[a-z0-9-]+)$/.test(tld)) return false;

  return true;
}

/* ==================== 3. 0ms 静态规则校验 ==================== */

function isBuiltinCommercialUrl(u) {
  const host = String(u?.hostname || "").toLowerCase();
  for (const dom of BUILTIN_COMMERCIAL_DOMAINS) {
    if (hostMatchesDomain(host, dom)) return true;
    for (const pKey of ["uddg", "url", "target"]) {
      const pVal = u.searchParams.get(pKey);
      if (pVal && pVal.toLowerCase().includes(dom)) return true;
    }
  }
  return false;
}

function getDisabledSourceReasonForHost(host) {
  for (const rule of DISABLED_SOURCE_RULES) {
    for (const dom of rule.domains) {
      if (hostMatchesDomain(host, dom)) return rule.reason;
    }
  }
  return "";
}

function isFakeAnchorListUrl(rawUrl, u) {
  const raw = String(rawUrl || "");
  const hash = String(u?.hash || "");
  if (/\/xqjy\/#uid=/i.test(raw)) return true;
  if (/^#(?:uid|member|userid|user)=\d+/i.test(hash)) return true;
  if (/^#(?:uid|member)=[a-z0-9_-]+/i.test(hash)) return true;
  return false;
}

export function staticCheckSourceUrl(url, extraMeta = {}) {
  const raw = String(url || "").trim();
  if (!raw) {
    return {
      ok: false,
      status: "dead",
      reason: "empty_url",
      host: "",
      normalizedUrl: "",
    };
  }

  if (!isHardenedPublicUrl(raw)) {
    let host = "";
    try {
      host = new URL(raw).hostname.toLowerCase();
    } catch (_) {}
    return {
      ok: false,
      status: "dead",
      reason: "invalid_or_private_url",
      host,
      normalizedUrl: "",
    };
  }

  const u = new URL(canonicalizeKnownWafUrl(raw));
  const host = u.hostname.toLowerCase();
  const normalizedUrl = u.href;

  // 1) T3 商业争议源与伪本地化黑名单（同时兼容调用方回调 isBlockedCommercial）
  const externalCommercialCheck =
    typeof extraMeta === "function"
      ? extraMeta
      : typeof extraMeta?.isBlockedCommercial === "function"
        ? extraMeta.isBlockedCommercial
        : null;
  const extraText = typeof extraMeta?.extraText === "string" ? extraMeta.extraText : "";

  if (
    isBuiltinCommercialUrl(u) ||
    (externalCommercialCheck && Boolean(externalCommercialCheck(raw, extraText)))
  ) {
    return {
      ok: false,
      status: "dead",
      reason: "blocked_commercial",
      host,
      normalizedUrl,
    };
  }

  // 2) 永久禁用 / 403 / 登录墙 / 验证码源
  const disabledReason = getDisabledSourceReasonForHost(host);
  if (disabledReason) {
    return {
      ok: false,
      status: "dead",
      reason: disabledReason,
      host,
      normalizedUrl,
    };
  }

  // 3) 假锚点列表链接（如 /xqjy/#uid=123、#uid=456、#member=abc）
  if (isFakeAnchorListUrl(raw, u)) {
    return {
      ok: false,
      status: "dead",
      reason: "fake_anchor_list_url",
      host,
      normalizedUrl,
    };
  }

  // 4) 速配网缺参检测：supei.com/www/viewuser.jsp?uid=<digits> 且不含有效 nickname=
  if (hostMatchesDomain(host, "supei.com") && /\/viewuser\.jsp$/i.test(u.pathname)) {
    const uid = String(u.searchParams.get("uid") || "").trim();
    const hasNickname = /[?&]nickname=[^&#]+/i.test(u.search);
    if (/^\d+$/.test(uid) && !hasNickname) {
      return {
        ok: false,
        status: "dead",
        reason: "supei_missing_nickname",
        host,
        normalizedUrl,
        needsSupeiRepair: true,
        supeiUid: uid,
      };
    }
  }

  return {
    ok: true,
    status: "pass",
    reason: "static_pass",
    host,
    normalizedUrl,
  };
}

/* ==================== 4. HTTP 响应与正文可达性精准分类 ==================== */

function isLoginWallUrl(urlStr) {
  const raw = String(urlStr || "").trim();
  if (!raw) return false;
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    const path = u.pathname.toLowerCase();
    const full = `${path}${u.search.toLowerCase()}`;

    if (
      host.startsWith("passport.") ||
      hostMatchesDomain(host, "wappass.baidu.com") ||
      hostMatchesDomain(host, "sec.douban.com")
    ) {
      return true;
    }
    if (
      /(?:^|\/)(?:u\/login|login|signin|sign-in|account\/login|user\/login|passport\/login|auth\/login)(?:[/?#.]|$)/i.test(
        path
      )
    ) {
      return true;
    }
    if (/saferedirect\.htm/i.test(path)) return true;
    if (/member\.php\?[^#]*mod=logging/i.test(full)) return true;
    return false;
  } catch (_) {
    return /(?:\/u\/login|\/login|passport\.|signin|member\.php\?[^#]*mod=logging|wappass\.baidu\.com|sec\.douban\.com|saferedirect\.htm)/i.test(
      raw
    );
  }
}

function isHomepageUrl(u) {
  if (!u) return false;
  if (u.search && u.search !== "?") return false;
  const p = String(u.pathname || "/").toLowerCase();
  return p === "" || p === "/" || /^\/(?:index|default)(?:\.[a-z0-9]{1,6})?$/i.test(p);
}

function isConcreteDetailUrl(u) {
  if (!u) return false;
  if (isHomepageUrl(u)) return false;
  const p = String(u.pathname || "");
  const segments = p.split("/").filter(Boolean);
  if (segments.length < 1) return false;
  if (/\d/.test(p)) return true;
  if (/\.(?:html?|jsp|php|aspx?|shtml)$/i.test(p)) return true;
  if (u.search && /[?&](?:id|uid|tid|mid|userid|memberid|aid)=\d+/i.test(u.search)) return true;
  return false;
}

function extractTitleText(html) {
  const m = String(html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!m) return "";
  return m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function classifyHtmlReachability(httpStatus, finalUrl, htmlText, originalUrl = "") {
  const code = Number(httpStatus || 0);

  if (code === 401 || code === 403 || code === 451) {
    return { ok: false, status: "dead", reason: "http_403_or_blocked", deterministic: true };
  }
  if (code === 404 || code === 410) {
    return { ok: false, status: "dead", reason: "http_404_gone", deterministic: true };
  }
  if (code === 500) {
    return { ok: false, status: "dead", reason: "http_500_server_error", deterministic: true };
  }
  if (code === 502 || code === 503 || code === 504) {
    return { ok: false, status: "transient", reason: "http_5xx_transient", deterministic: false };
  }
  if (code === 429) {
    return { ok: false, status: "transient", reason: "http_429_rate_limit", deterministic: false };
  }
  if (code === 408) {
    return { ok: false, status: "transient", reason: "http_408_timeout", deterministic: false };
  }
  if (code >= 400 && code < 500) {
    return { ok: false, status: "dead", reason: `http_${code}_client_error`, deterministic: true };
  }
  if (code > 500) {
    return { ok: false, status: "transient", reason: "http_5xx_transient", deterministic: false };
  }
  if (code < 200 || code >= 300) {
    return { ok: false, status: "transient", reason: `http_${code}_unexpected`, deterministic: false };
  }

  // 200..299 内容与落地页核验
  const finalStr = String(finalUrl || originalUrl || "").trim();
  const origStr = String(originalUrl || "").trim();

  // A) 跳转至登录/验证页
  if (isLoginWallUrl(finalStr)) {
    return { ok: false, status: "dead", reason: "login_wall_redirect", deterministic: true };
  }

  // B) 具体详情页被静默 302 踢回站点首页
  if (origStr && finalStr) {
    try {
      const origU = new URL(origStr);
      const finalU = new URL(finalStr);
      if (isConcreteDetailUrl(origU) && isHomepageUrl(finalU)) {
        return { ok: false, status: "dead", reason: "redirect_to_homepage", deterministic: true };
      }
    } catch (_) {}
  }

  const fullText = String(htmlText || "");
  const sample = fullText.slice(0, MAX_PROBE_READ_BYTES);

  // C) 前 32KB 正文含明确删帖/注销/不可看字样
  for (const kw of SOFT_404_PATTERNS) {
    if (sample.includes(kw)) {
      return { ok: false, status: "dead", reason: "soft_404_or_deleted", deterministic: true };
    }
  }

  // D) <title> 或短页面（< 8000 字符）含 WAF / 人机验证 / 登录墙特征
  const titleText = extractTitleText(sample);
  if (titleText && WAF_CAPTCHA_LOGIN_RE.test(titleText)) {
    return { ok: false, status: "dead", reason: "waf_captcha_or_login_wall", deterministic: true };
  }
  if (fullText.length < 8000) {
    if (WAF_CAPTCHA_LOGIN_RE.test(sample)) {
      return { ok: false, status: "dead", reason: "waf_captcha_or_login_wall", deterministic: true };
    }
    // 短页 meta refresh 跳转登录页
    const metaRefresh = sample.match(
      /<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]+content\s*=\s*["'][^"']*url\s*=\s*([^"'>\s]+)/i
    );
    if (metaRefresh && isLoginWallUrl(metaRefresh[1])) {
      return { ok: false, status: "dead", reason: "login_wall_redirect", deterministic: true };
    }
  }

  return { ok: true, status: "ok", reason: "verified_200", deterministic: true };
}

/* ==================== 5. 响应流截断读取与自动编码解码 ==================== */

async function readLimitedResponseBytes(res, maxBytes = MAX_PROBE_READ_BYTES) {
  if (res?.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (total < maxBytes) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        const left = maxBytes - total;
        if (value.byteLength > left) {
          chunks.push(value.subarray(0, left));
          total += left;
          break;
        }
        chunks.push(value);
        total += value.byteLength;
      }
    } finally {
      try {
        await reader.cancel();
      } catch (_) {}
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged;
  }

  if (typeof res?.arrayBuffer === "function") {
    const ab = await res.arrayBuffer();
    const u8 = new Uint8Array(ab);
    return u8.byteLength > maxBytes ? u8.subarray(0, maxBytes) : u8;
  }

  if (typeof res?.text === "function") {
    const txt = String(await res.text());
    return new TextEncoder().encode(txt.slice(0, maxBytes));
  }

  return new Uint8Array(0);
}

function decodeWithCharset(bytes, charset) {
  try {
    return new TextDecoder(charset, { fatal: false }).decode(bytes);
  } catch (_) {
    return null;
  }
}

function decodeHtmlBytes(bytes, contentType = "") {
  if (!bytes || bytes.byteLength === 0) return "";
  const ct = String(contentType || "").toLowerCase();
  if (/gb18030|gbk|gb2312/i.test(ct)) {
    return (
      decodeWithCharset(bytes, "gb18030") ??
      decodeWithCharset(bytes, "gbk") ??
      decodeWithCharset(bytes, "utf-8") ??
      ""
    );
  }

  const utf8Text = decodeWithCharset(bytes, "utf-8") ?? "";
  const headProbe = utf8Text.slice(0, 2500);
  if (
    /<meta[^>]+charset\s*=\s*["']?\s*(?:gb18030|gbk|gb2312)/i.test(headProbe) ||
    /charset\s*=\s*["']?\s*(?:gb18030|gbk|gb2312)/i.test(headProbe)
  ) {
    return decodeWithCharset(bytes, "gb18030") ?? decodeWithCharset(bytes, "gbk") ?? utf8Text;
  }

  // 兜底：若 UTF-8 产生明显乱码（大量 \uFFFD），尝试 GB18030 解码验证是否更干净
  const replacementCount = (utf8Text.match(/\uFFFD/g) || []).length;
  if (replacementCount >= 3) {
    const gbkText = decodeWithCharset(bytes, "gb18030") ?? decodeWithCharset(bytes, "gbk");
    if (gbkText) {
      const gbkReplacementCount = (gbkText.match(/\uFFFD/g) || []).length;
      if (gbkReplacementCount < replacementCount && /[\u4e00-\u9fff]/.test(gbkText)) {
        return gbkText;
      }
    }
  }

  return utf8Text;
}

/* ==================== 6. Host 熔断器与缓存读写 ==================== */

async function readHostCircuit(conn, host) {
  if (!conn.ready || !host) return null;
  try {
    const row = await conn.get(
      `SELECT host, status, consecutive_block_count, last_reason, updated_at, expires_at
       FROM link_host_health WHERE host = ?`,
      [host]
    );
    if (!row) return null;
    if (row.expires_at && row.expires_at <= nowIso()) return null;
    return row;
  } catch (_) {
    return null;
  }
}

async function updateHostHealth(conn, host, { ok = false, reason = "" } = {}) {
  if (!conn.ready || !host) return;
  const now = nowIso();
  const expiresAt = addMsIso(HOST_CIRCUIT_TTL_MS);
  try {
    if (ok) {
      await conn.run(
        `INSERT INTO link_host_health (host, status, consecutive_block_count, last_reason, updated_at, expires_at)
         VALUES (?, 'healthy', 0, ?, ?, ?)
         ON CONFLICT(host) DO UPDATE SET
           status = 'healthy',
           consecutive_block_count = 0,
           last_reason = excluded.last_reason,
           updated_at = excluded.updated_at,
           expires_at = excluded.expires_at`,
        [host, reason || "verified_200", now, expiresAt]
      );
      return;
    }

    if (!HOST_CIRCUIT_REASONS.has(reason)) return;

    const existing = await readHostCircuit(conn, host);
    const prevCount = existing ? Number(existing.consecutive_block_count || 0) : 0;
    const nextCount = prevCount + 1;
    const nextStatus = nextCount >= HOST_CIRCUIT_THRESHOLD ? "blocked" : "degraded";

    await conn.run(
      `INSERT INTO link_host_health (host, status, consecutive_block_count, last_reason, updated_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(host) DO UPDATE SET
         status = excluded.status,
         consecutive_block_count = excluded.consecutive_block_count,
         last_reason = excluded.last_reason,
         updated_at = excluded.updated_at,
         expires_at = excluded.expires_at`,
      [host, nextStatus, nextCount, reason, now, expiresAt]
    );
  } catch (_) {}
}

async function readUrlCache(conn, urlHash) {
  if (!conn.ready || !urlHash) return null;
  try {
    const row = await conn.get(
      `SELECT url_hash, url, host, status, http_status, final_url, reason, checked_at, expires_at
       FROM link_health_cache WHERE url_hash = ?`,
      [urlHash]
    );
    if (!row) return null;
    if (row.expires_at && row.expires_at <= nowIso()) return null;
    return row;
  } catch (_) {
    return null;
  }
}

async function writeUrlCache(conn, { urlHash, url, host, status, httpStatus, finalUrl, reason }) {
  if (!conn.ready || !urlHash) return;
  const ttlMs =
    status === "ok"
      ? CACHE_TTL_OK_MS
      : status === "dead"
        ? CACHE_TTL_DEAD_MS
        : CACHE_TTL_TRANSIENT_MS;
  const now = nowIso();
  const expiresAt = addMsIso(ttlMs);
  try {
    await conn.run(
      `INSERT INTO link_health_cache (
        url_hash, url, host, status, http_status, final_url, reason, checked_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(url_hash) DO UPDATE SET
        url = excluded.url,
        host = excluded.host,
        status = excluded.status,
        http_status = excluded.http_status,
        final_url = excluded.final_url,
        reason = excluded.reason,
        checked_at = excluded.checked_at,
        expires_at = excluded.expires_at`,
      [
        urlHash,
        String(url || ""),
        String(host || ""),
        String(status || "transient"),
        Number(httpStatus || 0),
        String(finalUrl || ""),
        String(reason || ""),
        now,
        expiresAt,
      ]
    );
  } catch (_) {}
}

/* ==================== 7. 单 URL 实测探测（逐跳安全重定向 + 缓存 + 熔断） ==================== */

function classifyNetworkException(err) {
  if (isFetchQuotaError(err)) {
    return {
      status: "transient",
      reason: "fetch_quota_exceeded",
      quotaHit: true,
    };
  }
  const name = String(err?.name || "");
  const code = String(err?.code || err?.cause?.code || "").toUpperCase();
  const msg = String(err?.message || err || "");

  if (name === "TimeoutError" || name === "AbortError" || /timeout|timed out|aborted/i.test(msg)) {
    return {
      status: "transient",
      reason: "fetch_timeout",
      quotaHit: false,
    };
  }
  if (
    code === "ECONNREFUSED" ||
    code === "ENOTFOUND" ||
    code === "EAI_NONAME" ||
    code === "EHOSTUNREACH" ||
    /ECONNREFUSED|ENOTFOUND|EAI_NONAME|ERR_NAME_NOT_RESOLVED|connection refused|dns/i.test(msg)
  ) {
    return {
      status: "transient",
      reason: "conn_refused",
      quotaHit: false,
    };
  }
  return {
    status: "transient",
    reason: "network_or_tls_error",
    quotaHit: false,
  };
}

export async function probeUrlReachability(
  url,
  {
    db = null,
    fetchFn = null,
    timeoutMs = 4500,
    skipCache = false,
    isBlockedCommercial = null,
    maxFetches = MAX_REDIRECT_HOPS + 1,
  } = {}
) {
  const startedAt = Date.now();
  const rawUrl = String(url || "").trim();

  // Step 1: 0ms 静态门禁
  const staticRes = staticCheckSourceUrl(rawUrl, { isBlockedCommercial });
  if (!staticRes.ok) {
    return {
      ok: false,
      status: "dead",
      http_status: 0,
      final_url: rawUrl,
      reason: staticRes.reason,
      cached: false,
      fetched: false,
      fetches_used: 0,
      quota_hit: false,
      deterministic: true,
      host: staticRes.host || "",
      ...(staticRes.needsSupeiRepair
        ? { needsSupeiRepair: true, supeiUid: staticRes.supeiUid }
        : {}),
      duration_ms: 0,
    };
  }

  const conn = adaptDb(db);
  const host = staticRes.host;
  const cacheKeyUrl = normalizeReachabilityUrl(staticRes.normalizedUrl, { stripHash: true });
  const urlHash = await sha256Hex(cacheKeyUrl);

  // Step 2: Host 熔断检查
  if (conn.ready && !skipCache) {
    const hostRec = await readHostCircuit(conn, host);
    if (hostRec && hostRec.status === "blocked") {
      return {
        ok: false,
        status: "dead",
        http_status: 0,
        final_url: staticRes.normalizedUrl,
        reason: "host_circuit_open",
        cached: true,
        fetched: false,
        fetches_used: 0,
        quota_hit: false,
        deterministic: true,
        host,
        duration_ms: Date.now() - startedAt,
      };
    }

    // Step 3: SQLite URL 缓存检查
    const cachedRec = await readUrlCache(conn, urlHash);
    if (cachedRec) {
      const isOk = cachedRec.status === "ok";
      return {
        ok: isOk,
        status: cachedRec.status,
        http_status: Number(cachedRec.http_status || 0),
        final_url: cachedRec.final_url || staticRes.normalizedUrl,
        reason: cachedRec.reason || (isOk ? "verified_200" : "cached_dead"),
        cached: true,
        fetched: false,
        fetches_used: 0,
        quota_hit: false,
        deterministic: cachedRec.status !== "transient",
        host,
        duration_ms: Date.now() - startedAt,
      };
    }
  }

  // Step 4: 手动逐跳安全重定向 GET 探测（最多 4 跳，32KB 截断，GBK/UTF-8 解码）
  const doFetch = typeof fetchFn === "function" ? fetchFn : globalThis.fetch;
  const totalBudgetMs = Math.max(800, Math.min(12000, Number(timeoutMs) || 4500));
  const deadline = startedAt + totalBudgetMs;
  const fetchCap = Math.max(1, Math.min(MAX_REDIRECT_HOPS + 1, Math.floor(Number(maxFetches) || (MAX_REDIRECT_HOPS + 1))));

  let currentUrl = staticRes.normalizedUrl;
  let hops = 0;
  let fetchesUsed = 0;
  let finalHttpStatus = 0;
  let verdict = null;
  let quotaHit = false;

  while (hops <= MAX_REDIRECT_HOPS) {
    if (fetchesUsed >= fetchCap) {
      verdict = {
        ok: false,
        status: "transient",
        reason: "redirect_budget_exhausted",
        deterministic: false,
      };
      break;
    }

    const timeLeft = Math.max(400, deadline - Date.now());
    let res;
    try {
      fetchesUsed++;
      res = await doFetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        headers: DEFAULT_PROBE_HEADERS,
        signal: typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(timeLeft) : undefined,
      });
    } catch (err) {
      const net = classifyNetworkException(err);
      quotaHit = net.quotaHit;
      verdict = {
        ok: false,
        status: net.status,
        reason: net.reason,
        deterministic: false,
      };
      break;
    }

    finalHttpStatus = Number(res?.status || 0);

    // 处理 3xx 手动跳转
    if (
      finalHttpStatus === 301 ||
      finalHttpStatus === 302 ||
      finalHttpStatus === 303 ||
      finalHttpStatus === 307 ||
      finalHttpStatus === 308
    ) {
      const loc = String(res?.headers?.get?.("location") || "").trim();
      try {
        await res?.body?.cancel?.();
      } catch (_) {}

      if (!loc) {
        verdict = {
          ok: false,
          status: "transient",
          reason: `http_${finalHttpStatus}_no_location`,
          deterministic: false,
        };
        break;
      }

      let nextUrl = "";
      try {
        nextUrl = new URL(loc, currentUrl).href;
      } catch (_) {
        verdict = {
          ok: false,
          status: "dead",
          reason: "invalid_redirect_url",
          deterministic: true,
        };
        break;
      }

      // 每一跳先做强化 SSRF 校验，绝不跟随重定向到内网 / 元数据 / 非公网地址！
      if (!isHardenedPublicUrl(nextUrl)) {
        currentUrl = nextUrl;
        verdict = {
          ok: false,
          status: "dead",
          reason: "ssrf_redirect_blocked",
          deterministic: true,
        };
        break;
      }

      // 每一跳再做商业站 / 禁用域静态检查
      const nextU = new URL(nextUrl);
      const nextHost = nextU.hostname.toLowerCase();
      if (
        isBuiltinCommercialUrl(nextU) ||
        (typeof isBlockedCommercial === "function" && Boolean(isBlockedCommercial(nextUrl, "")))
      ) {
        currentUrl = nextUrl;
        verdict = {
          ok: false,
          status: "dead",
          reason: "blocked_commercial_redirect",
          deterministic: true,
        };
        break;
      }
      const nextDisabled = getDisabledSourceReasonForHost(nextHost);
      if (nextDisabled) {
        currentUrl = nextUrl;
        verdict = {
          ok: false,
          status: "dead",
          reason: nextDisabled,
          deterministic: true,
        };
        break;
      }

      // 若直接跳转至登录墙 / 验证码页，直接短判（节省 1 次宝贵的出站 fetch 配额！）
      if (isLoginWallUrl(nextUrl)) {
        currentUrl = nextUrl;
        verdict = {
          ok: false,
          status: "dead",
          reason: "login_wall_redirect",
          deterministic: true,
        };
        break;
      }

      if (hops >= MAX_REDIRECT_HOPS) {
        currentUrl = nextUrl;
        verdict = {
          ok: false,
          status: "dead",
          reason: "too_many_redirects",
          deterministic: true,
        };
        break;
      }

      currentUrl = nextUrl;
      hops++;
      continue;
    }

    // 非重定向终态响应：仅读前 32KB 立即 cancel 流
    let htmlText = "";
    if (finalHttpStatus >= 200 && finalHttpStatus < 300) {
      try {
        const bytes = await readLimitedResponseBytes(res, MAX_PROBE_READ_BYTES);
        const contentType = res?.headers?.get?.("content-type") || "";
        htmlText = decodeHtmlBytes(bytes, contentType);
      } catch (err) {
        if (isFetchQuotaError(err)) {
          quotaHit = true;
          verdict = {
            ok: false,
            status: "transient",
            reason: "fetch_quota_exceeded",
            deterministic: false,
          };
          break;
        }
        // 流读取异常按网络抖动处理
        verdict = {
          ok: false,
          status: "transient",
          reason: "body_read_error",
          deterministic: false,
        };
        break;
      }
    } else {
      try {
        await res?.body?.cancel?.();
      } catch (_) {}
    }

    const effectiveFinalUrl =
      res?.url && isHardenedPublicUrl(res.url) ? res.url : currentUrl;
    currentUrl = effectiveFinalUrl;

    // Step 5: 响应与正文分类
    verdict = classifyHtmlReachability(
      finalHttpStatus,
      effectiveFinalUrl,
      htmlText,
      staticRes.normalizedUrl
    );
    break;
  }

  if (!verdict) {
    verdict = {
      ok: false,
      status: "transient",
      reason: "probe_incomplete",
      deterministic: false,
    };
  }

  // Step 6: 写回缓存与 Host 熔断（遇 quota_hit 绝不写缓存、绝不计入熔断！）
  if (conn.ready && !quotaHit) {
    await writeUrlCache(conn, {
      urlHash,
      url: cacheKeyUrl,
      host,
      status: verdict.status,
      httpStatus: finalHttpStatus,
      finalUrl: currentUrl,
      reason: verdict.reason,
    });
    await updateHostHealth(conn, host, {
      ok: verdict.ok,
      reason: verdict.reason,
    });
  }

  return {
    ok: Boolean(verdict.ok),
    status: verdict.status,
    http_status: finalHttpStatus,
    final_url: currentUrl,
    reason: verdict.reason,
    cached: false,
    fetched: fetchesUsed > 0,
    fetches_used: fetchesUsed,
    quota_hit: quotaHit,
    deterministic: Boolean(verdict.deterministic),
    host,
    duration_ms: Date.now() - startedAt,
  };
}

/* ==================== 8. 批量入库前置验活分类（URL 去重 + 配额严控） ==================== */

function buildAlreadyVerifiedSet(alreadyVerifiedUrls) {
  const out = new Set();
  if (!alreadyVerifiedUrls) return out;
  const iterable =
    alreadyVerifiedUrls instanceof Set || Array.isArray(alreadyVerifiedUrls)
      ? alreadyVerifiedUrls
      : [];
  for (const item of iterable) {
    const raw = String(item || "").trim();
    if (!raw) continue;
    out.add(raw);
    const norm = normalizeReachabilityUrl(raw, { stripHash: true });
    if (norm) out.add(norm);
    out.add(norm.replace(/\/+$/, ""));
  }
  return out;
}

export async function classifyBatchForIngestion(
  db,
  candidates,
  {
    alreadyVerifiedUrls = new Set(),
    maxInlineProbes = 0,
    fetchFn = null,
    timeoutMs = 4200,
    isBlockedCommercial = null,
  } = {}
) {
  const list = Array.isArray(candidates) ? candidates : [];
  const conn = adaptDb(db);
  const verifiedUrlSet = buildAlreadyVerifiedSet(alreadyVerifiedUrls);
  const maxBudget = Math.max(0, Math.floor(Number(maxInlineProbes) || 0));

  const verified = [];
  const pending = [];
  const rejected = [];
  const byReason = {};

  let probesUsed = 0;
  let fetchesUsed = 0;
  let cacheHits = 0;
  let quotaHit = false;

  // 按去重 URL 缓存单次批次内决策，避免同帖 10 人重复探测 10 次
  const decisionByKey = new Map();
  const checkedAtIso = nowIso();

  const tallyReason = (reason) => {
    const r = String(reason || "unknown");
    byReason[r] = (byReason[r] || 0) + 1;
  };

  for (const cand of list) {
    if (!cand || typeof cand !== "object") continue;
    const rawUrl = String(cand.source_url || cand.detail_href || "").trim();
    const staticPre = staticCheckSourceUrl(rawUrl, { isBlockedCommercial });

    // 静态直接拦截（0 成本，不占用配额）
    if (!staticPre.ok) {
      tallyReason(staticPre.reason);
      rejected.push({
        ...cand,
        link_status: "dead",
        link_http_status: 0,
        link_verified_at: checkedAtIso,
        link_check_reason: staticPre.reason,
        reason: staticPre.reason,
        ...(staticPre.needsSupeiRepair
          ? { needsSupeiRepair: true, supeiUid: staticPre.supeiUid }
          : {}),
      });
      continue;
    }

    const dedupKey = normalizeReachabilityUrl(staticPre.normalizedUrl, { stripHash: true });
    let decision = decisionByKey.get(dedupKey);

    if (!decision) {
      // 1) 本次请求已实测 200 的页面（如列表页 URL）直接免探测放行
      const strippedKey = dedupKey.replace(/\/+$/, "");
      if (
        verifiedUrlSet.has(rawUrl) ||
        verifiedUrlSet.has(dedupKey) ||
        verifiedUrlSet.has(strippedKey)
      ) {
        cacheHits++;
        decision = {
          bucket: "verified",
          http_status: 200,
          reason: "already_verified_in_request",
          verified_at: checkedAtIso,
        };
      } else {
        // 2) 检查 Host 熔断与 SQLite URL 缓存
        let resolvedFromDb = false;
        if (conn.ready) {
          const hostRec = await readHostCircuit(conn, staticPre.host);
          if (hostRec && hostRec.status === "blocked") {
            cacheHits++;
            decision = {
              bucket: "rejected",
              http_status: 0,
              reason: "host_circuit_open",
              verified_at: checkedAtIso,
            };
            resolvedFromDb = true;
          } else {
            const urlHash = await sha256Hex(dedupKey);
            const cachedRec = await readUrlCache(conn, urlHash);
            if (cachedRec) {
              cacheHits++;
              if (cachedRec.status === "ok") {
                decision = {
                  bucket: "verified",
                  http_status: Number(cachedRec.http_status || 200),
                  reason: cachedRec.reason || "verified_200",
                  verified_at: cachedRec.checked_at || checkedAtIso,
                };
              } else if (cachedRec.status === "dead") {
                decision = {
                  bucket: "rejected",
                  http_status: Number(cachedRec.http_status || 0),
                  reason: cachedRec.reason || "cached_dead",
                  verified_at: cachedRec.checked_at || checkedAtIso,
                };
              } else {
                decision = {
                  bucket: "pending",
                  http_status: Number(cachedRec.http_status || 0),
                  reason: cachedRec.reason || "cached_transient",
                  verified_at: "",
                };
              }
              resolvedFromDb = true;
            }
          }
        }

        // 3) 未命中缓存：在 maxInlineProbes 预算内执行实测探测
        if (!resolvedFromDb) {
          const remainingBudget = maxBudget - fetchesUsed;
          if (!quotaHit && remainingBudget > 0) {
            const probeRes = await probeUrlReachability(rawUrl, {
              db,
              fetchFn,
              timeoutMs,
              skipCache: false,
              isBlockedCommercial,
              maxFetches: remainingBudget,
            });
            const used = Number(probeRes.fetches_used || (probeRes.fetched ? 1 : 0));
            fetchesUsed += used;
            if (probeRes.fetched) probesUsed++;
            if (probeRes.cached) cacheHits++;

            if (probeRes.quota_hit) {
              quotaHit = true;
              decision = {
                bucket: "pending",
                http_status: 0,
                reason: "fetch_quota_exceeded",
                verified_at: "",
              };
            } else if (probeRes.ok || probeRes.status === "ok") {
              decision = {
                bucket: "verified",
                http_status: Number(probeRes.http_status || 200),
                reason: probeRes.reason || "verified_200",
                verified_at: nowIso(),
              };
            } else if (probeRes.status === "dead") {
              decision = {
                bucket: "rejected",
                http_status: Number(probeRes.http_status || 0),
                reason: probeRes.reason || "probe_dead",
                verified_at: nowIso(),
              };
            } else {
              decision = {
                bucket: "pending",
                http_status: Number(probeRes.http_status || 0),
                reason: probeRes.reason || "probe_transient",
                verified_at: "",
              };
            }
          } else {
            decision = {
              bucket: "pending",
              http_status: 0,
              reason: quotaHit ? "fetch_quota_exceeded" : "budget_deferred_pending",
              verified_at: "",
            };
          }
        }
      }

      decisionByKey.set(dedupKey, decision);
    }

    tallyReason(decision.reason);
    if (decision.bucket === "verified") {
      verified.push({
        ...cand,
        link_status: "verified",
        link_http_status: decision.http_status || 200,
        link_verified_at: decision.verified_at || checkedAtIso,
        link_check_reason: decision.reason || "verified_200",
      });
    } else if (decision.bucket === "rejected") {
      rejected.push({
        ...cand,
        link_status: "dead",
        link_http_status: decision.http_status || 0,
        link_verified_at: decision.verified_at || checkedAtIso,
        link_check_reason: decision.reason || "rejected",
        reason: decision.reason || "rejected",
      });
    } else {
      pending.push({
        ...cand,
        link_status: "pending",
        link_http_status: decision.http_status || 0,
        link_verified_at: "",
        link_check_reason: decision.reason || "pending_verify",
      });
    }
  }

  return {
    verified,
    pending,
    rejected,
    probes_used: probesUsed,
    fetches_used: fetchesUsed,
    quota_hit: quotaHit,
    stats: {
      total: list.length,
      verified_count: verified.length,
      pending_count: pending.length,
      rejected_count: rejected.length,
      cache_hits: cacheHits,
      probes_used: probesUsed,
      fetches_used: fetchesUsed,
      by_reason: byReason,
    },
  };
}
