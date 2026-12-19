// 寻缘雷达 MatchRadar V5.20.2 — 统一外链策略、速配网补链中转、萧内网智能分流、来源轻提示与检索兜底模块 (ES Module)
// 零外部依赖，兼容浏览器与 Node.js 单元测试；严格防止 XSS 与商业争议/停服源外链泄露

import {
  BLOCKED_COMMERCIAL_DOMAINS,
  BLOCKED_COMMERCIAL_NAMES,
  isBlockedCommercialUrl,
  maskSensitiveText,
} from "./engine.mjs";

export const SITE_CANONICAL_ORIGIN = "https://match-radar.congjianai.com";

const OFFLINE_403_DOMAINS = ["ccoo.cn", "junlian.me"];
const LIST_PAGE_DOMAINS = ["love.19lou.com", "tianlonghui.club"];
const RATE_LIMIT_DOMAINS = ["zaixs.com"];
const CAPTCHA_DOMAINS = ["10100.com"];
const LOGIN_WALL_DOMAINS = ["xianlv.net"];
const HTTP_ONLY_LEGACY_DOMAINS = ["mfxqw.com", "yuelaowu.com", "w915.com", "pyxq.cn"];
const SNIPPET_CLUE_DOMAINS = [
  "zhihu.com",
  "tieba.baidu.com",
  "douban.com",
  "weibo.com",
  "xiaohongshu.com",
];

const SUPEI_RELAY_PATH_RE = /^\/api\/out\/supei\?uid=(\d+)(?:&.*)?$/i;
const SAFE_BADGE_KIND_RE = /^[a-z0-9-]+$/;
const ZAIXS_TID_RE = /^\d{1,12}$/;
const ZAIXS_THREAD_PATH_RE = /(?:^|\/)thread-(\d{1,12})-\d+-\d+\.html$/i;
const ZAIXS_MOBILE_OR_APP_UA_RE =
  /(?:MicroMessenger|WeCom|wxwork|Mobile|Android|iPhone|iPod|HarmonyOS|OpenHarmony|HuaweiBrowser|MQQBrowser|UCBrowser|Quark|MiuiBrowser|baiduboxapp|DingTalk|Lark|Feishu|AliApp|Weibo|QQ\/)/i;
const ZAIXS_CHROMIUM_MAJOR_RE = /\b(?:Chrome|CriOS|Edg|EdgA)\/(\d+)\./gi;
const NON_BROWSER_RUNTIME_UA_RE = /^(?:Node\.js|Cloudflare-Workers|Deno|Bun)\b/i;

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function hostMatches(hostname, domain) {
  const h = String(hostname || "").trim().toLowerCase();
  const d = String(domain || "").trim().toLowerCase();
  if (!h || !d) return false;
  return h === d || h.endsWith(`.${d}`);
}

function hostMatchesAny(hostname, domains) {
  return domains.some((d) => hostMatches(hostname, d));
}

function parseSafeHttpUrl(rawInput) {
  const raw = String(rawInput || "").trim();
  if (!raw) return null;
  // 拒绝含控制字符或明显注入字符的 URL
  if (/[\u0000-\u001f\u007f<>"]/.test(raw)) return null;

  // 允许已是站内速配网补链相对路径
  const relayMatch = raw.match(SUPEI_RELAY_PATH_RE);
  if (relayMatch) {
    return {
      isRelayPath: true,
      uid: relayMatch[1],
      rawUrl: `http://www.supei.com/www/viewuser.jsp?uid=${relayMatch[1]}`,
      hostname: "www.supei.com",
      protocol: "http:",
      pathname: "/www/viewuser.jsp",
      search: `?uid=${relayMatch[1]}`,
    };
  }

  if (!/^https?:\/\/\S+$/i.test(raw)) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname) return null;
    const absRelayMatch = `${u.pathname}${u.search}`.match(SUPEI_RELAY_PATH_RE);
    if (absRelayMatch) {
      return {
        isRelayPath: true,
        uid: absRelayMatch[1],
        rawUrl: `http://www.supei.com/www/viewuser.jsp?uid=${absRelayMatch[1]}`,
        hostname: "www.supei.com",
        protocol: "http:",
        pathname: "/www/viewuser.jsp",
        search: `?uid=${absRelayMatch[1]}`,
      };
    }
    return {
      isRelayPath: false,
      uid: "",
      rawUrl: raw,
      hostname: u.hostname.toLowerCase(),
      protocol: u.protocol.toLowerCase(),
      pathname: u.pathname || "/",
      search: u.search || "",
    };
  } catch (_) {
    return null;
  }
}

function stripCommercialMentions(text) {
  let s = String(text || "");
  for (const dom of BLOCKED_COMMERCIAL_DOMAINS) {
    const escDom = dom.replace(/\./g, "\\.");
    s = s.replace(new RegExp(`https?:\\/\\/[^\\s"'<>]*${escDom}[^\\s"'<>]*`, "gi"), "");
    s = s.replace(new RegExp(escDom, "gi"), "");
  }
  for (const name of BLOCKED_COMMERCIAL_NAMES) {
    s = s.replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "");
  }
  return s;
}

/**
 * 从萧内网 (zaixs.com) URL 提取纯数字 tid（1-12 位数字）；非 zaixs.com 或无合法 tid 返回 ""
 */
export function extractZaixsThreadId(rawInput) {
  const parsed = parseSafeHttpUrl(rawInput);
  if (!parsed || !hostMatches(parsed.hostname, "zaixs.com")) return "";

  const threadMatch = parsed.pathname.match(ZAIXS_THREAD_PATH_RE);
  if (threadMatch && ZAIXS_TID_RE.test(threadMatch[1])) {
    return threadMatch[1];
  }

  const isForumPhp = /(?:^|\/)forum\.php$/i.test(parsed.pathname);
  const isShareView =
    hostMatches(parsed.hostname, "share.zaixs.com") &&
    /^\/wap\/thread\/view-thread\/?$/i.test(parsed.pathname);
  if (isForumPhp || isShareView) {
    try {
      const u = new URL(parsed.rawUrl);
      const tid = String(u.searchParams.get("tid") || "").trim();
      if (ZAIXS_TID_RE.test(tid)) {
        return tid;
      }
    } catch (_) {
      return "";
    }
  }

  return "";
}

/**
 * 构造萧内网官方 HTTPS 分享页直达链接（绕开微信/手机/旧内核云盾 403）
 */
export function buildZaixsShareUrl(tid) {
  if (typeof tid !== "string" && typeof tid !== "number") return "";
  const clean = String(tid).trim();
  if (!ZAIXS_TID_RE.test(clean)) return "";
  return `https://share.zaixs.com/wap/thread/view-thread?tid=${clean}`;
}

/**
 * 构造萧内网官方 HTTPS 桌面原帖链接
 */
export function buildZaixsPcUrl(tid) {
  if (typeof tid !== "string" && typeof tid !== "number") return "";
  const clean = String(tid).trim();
  if (!ZAIXS_TID_RE.test(clean)) return "";
  return `https://www.zaixs.com/thread-${clean}-1-1.html`;
}

/**
 * 判断当前 UA 是否应优先分流至萧内网官方分享页 (share.zaixs.com)
 * - 空 UA / 非浏览器运行环境（如 Node/离线导出）-> true
 * - 移动端 / 微信 / 企微 / 鸿蒙 / 国内内置浏览器 -> true
 * - Chromium 主版本 <= 110 -> true
 * - 其余现代桌面浏览器（Chrome>=111 / Edge>=111 / Safari / Firefox）-> false
 */
export function shouldPreferZaixsShareUrl(uaInput) {
  const ua =
    uaInput === undefined
      ? (typeof globalThis !== "undefined" &&
        globalThis.navigator &&
        typeof globalThis.navigator.userAgent === "string"
          ? globalThis.navigator.userAgent
          : "")
      : String(uaInput ?? "");
  const trimmed = ua.trim();
  if (!trimmed || NON_BROWSER_RUNTIME_UA_RE.test(trimmed)) return true;
  if (ZAIXS_MOBILE_OR_APP_UA_RE.test(trimmed)) return true;

  for (const m of trimmed.matchAll(ZAIXS_CHROMIUM_MAJOR_RE)) {
    const major = Number(m[1]);
    if (Number.isFinite(major) && major <= 110) {
      return true;
    }
  }
  return false;
}

/**
 * 解析单条候选档案的外链跳转策略、标签徽标与兜底提示
 * @param {object} candidate 候选人对象
 * @param {object|null} riskObj 可选的风险评估对象
 * @param {object|null} options 可选运行环境覆盖（如 { userAgent }）
 */
export function resolveSourceLinkPolicy(candidate, riskObj = null, options = null) {
  const c = candidate && typeof candidate === "object" ? candidate : {};
  const r = riskObj && typeof riskObj === "object" ? riskObj : (c.risk && typeof c.risk === "object" ? c.risk : {});
  const rawInput = String(c.source_url || "").trim();
  const sourcePlatform = String(c.source_platform || "").trim();
  const sourceKind = String(c.source_kind || "").trim().toLowerCase();

  // 1) 商业争议源阻断（兼容既有 tier_3 / link_blocked / isBlockedCommercialUrl）
  const isCommercialBlocked = Boolean(
    r.link_blocked === true ||
    r.source_tier === "tier_3" ||
    c.link_blocked === true ||
    c.source_tier === "tier_3" ||
    isBlockedCommercialUrl(rawInput, sourcePlatform)
  );
  if (isCommercialBlocked) {
    const reason = String(r.link_blocked_reason || c.link_blocked_reason || "商业争议源 · 已阻断外链防引流").trim();
    return {
      blocked: true,
      blockedType: "commercial",
      blockedReason: reason,
      href: "",
      rawUrl: "",
      ctaText: "已阻断外链",
      customCta: true,
      isHttpOnly: false,
      isRelayed: false,
      domainKind: "blocked_commercial",
      badges: [
        { kind: "blocked", label: "已断链", tip: reason },
      ],
      notice: "",
    };
  }

  const parsed = parseSafeHttpUrl(rawInput);

  // 2) 历史/外部导入残留的已停服 403 源（ccoo.cn / junlian.me）
  const isOffline403 = Boolean(
    (parsed && hostMatchesAny(parsed.hostname, OFFLINE_403_DOMAINS)) ||
    (!parsed && /(?:^|\/\/|\.)(?:ccoo\.cn|junlian\.me)(?:[\/:?#]|$)/i.test(rawInput))
  );
  if (isOffline403) {
    const offlineNotice = "原站已屏蔽/停服（403），建议使用下方复制标题检索";
    return {
      blocked: true,
      blockedType: "offline_403",
      blockedReason: offlineNotice,
      href: "",
      rawUrl: "",
      ctaText: "原站已停服",
      customCta: true,
      isHttpOnly: false,
      isRelayed: false,
      domainKind: "blocked_offline",
      badges: [
        { kind: "blocked", label: "原站停服", tip: offlineNotice },
      ],
      notice: offlineNotice,
    };
  }

  // 3) 无有效 HTTP(S) 外链
  if (!parsed) {
    const isSnippet = sourceKind === "snippet_clue";
    return {
      blocked: false,
      blockedType: "",
      blockedReason: "",
      href: "",
      rawUrl: "",
      ctaText: isSnippet ? "查看检索来源 ↗" : "",
      customCta: isSnippet,
      isHttpOnly: false,
      isRelayed: false,
      domainKind: isSnippet ? "snippet_clue" : "none",
      badges: isSnippet
        ? [{ kind: "snippet", label: "摘要线索", tip: "开放域检索摘要，原站可能限流(403)或需登录，推荐直接点「复制标题搜索」核验" }]
        : [],
      notice: isSnippet
        ? "开放域检索摘要，原站可能限流(403)或需登录，推荐直接点「复制标题搜索」核验"
        : "",
    };
  }

  const { hostname, protocol, rawUrl, pathname, search } = parsed;

  // 4) 速配网（supei.com）：缺 nickname= 自动改写走站内中转 /api/out/supei?uid=...
  if (hostMatches(hostname, "supei.com")) {
    const isViewUser = parsed.isRelayPath || /viewuser\.jsp$/i.test(pathname);
    const uidMatch = parsed.isRelayPath
      ? [null, parsed.uid]
      : `${search}`.match(/(?:^\?|&)uid=(\d+)(?:&|$)/i);
    const hasNickname = !parsed.isRelayPath && /(?:^\?|&)nickname=[^&#\s]+/i.test(search);

    if (isViewUser && uidMatch && uidMatch[1] && !hasNickname) {
      const uid = uidMatch[1];
      return {
        blocked: false,
        blockedType: "",
        blockedReason: "",
        href: `/api/out/supei?uid=${uid}`,
        rawUrl,
        ctaText: "去原帖看本人照 ↗",
        customCta: false,
        isHttpOnly: true,
        isRelayed: true,
        domainKind: "supei_relay",
        badges: [
          {
            kind: "supei-relay",
            label: "直达补链",
            tip: "已自动通过站内中转补全速配网昵称参数，点开直达本人档案",
          },
          {
            kind: "http-only",
            label: "纯HTTP站",
            tip: "原站仅支持 HTTP，如遇浏览器强制 HTTPS 打不开可点复制链接",
          },
        ],
        notice: "已自动通过站内中转补全速配网昵称参数并直达原档案；若浏览器强制 HTTPS 拦截目标页，可复制补链直达链接或复制标题检索",
      };
    }

    // 速配网已带 nickname=（或其他速配网直达页）
    return {
      blocked: false,
      blockedType: "",
      blockedReason: "",
      href: rawUrl,
      rawUrl,
      ctaText: "去原帖看本人照 ↗",
      customCta: false,
      isHttpOnly: true,
      isRelayed: false,
      domainKind: "supei_direct",
      badges: [
        {
          kind: "http-only",
          label: "纯HTTP站",
          tip: "原站仅支持 HTTP，如遇浏览器强制 HTTPS 打不开可点复制链接",
        },
      ],
      notice: "原站仅支持 http://；若浏览器开启“始终使用 HTTPS”导致打不开，请点「复制HTTP链接」在新标签粘贴访问",
    };
  }

  // 4.5) 搜狐专栏防 403 规范化：www.sohu.com/a/... 在海外边缘节点(OverSea_E0)对 macOS Chrome 100% 返回 403 Forbidden，
  // 统一改写为搜狐官方 m.sohu.com/a/...（全平台/全浏览器 200 OK 且不回跳 www，正文与原图完整）
  if (hostname === "www.sohu.com" && /^\/a\/[A-Za-z0-9_]+/i.test(pathname)) {
    const safeSohuHref = `https://m.sohu.com${pathname}${search}`;
    return {
      blocked: false,
      blockedType: "",
      blockedReason: "",
      href: safeSohuHref,
      rawUrl: safeSohuHref,
      ctaText: "去原帖看本人照 ↗",
      customCta: false,
      isHttpOnly: false,
      isRelayed: false,
      domainKind: "direct_https",
      badges: [],
      notice: "",
    };
  }

  // 5) 列表页型来源（love.19lou.com / tianlonghui.club）
  if (hostMatchesAny(hostname, LIST_PAGE_DOMAINS)) {
    const notice = "该链接打开原站嘉宾列表页，可配合编号或复制标题快速查找该嘉宾";
    return {
      blocked: false,
      blockedType: "",
      blockedReason: "",
      href: rawUrl,
      rawUrl,
      ctaText: "打开来源列表页 ↗",
      customCta: true,
      isHttpOnly: protocol === "http:",
      isRelayed: false,
      domainKind: "list_page",
      badges: [
        { kind: "list-page", label: "来源列表页", tip: notice },
      ],
      notice,
    };
  }

  // 6) 易限流来源（zaixs.com 萧内网：按 UA 智能分流至官方 HTTPS 分享页或桌面原帖，并提供双向备用直达）
  if (hostMatchesAny(hostname, RATE_LIMIT_DOMAINS)) {
    const zaixsTid = hostMatches(hostname, "zaixs.com") ? extractZaixsThreadId(rawUrl) : "";
    if (zaixsTid) {
      const uaOpt =
        options && typeof options === "object" && "userAgent" in options
          ? options.userAgent
          : undefined;
      const preferShare = shouldPreferZaixsShareUrl(uaOpt);
      const shareUrl = buildZaixsShareUrl(zaixsTid);
      const pcUrl = buildZaixsPcUrl(zaixsTid);
      const href = preferShare ? shareUrl : pcUrl;
      const altHref = preferShare ? pcUrl : shareUrl;
      const altLabel = preferShare ? "原站桌面页 ↗" : "备用分享页 ↗";
      const altTip = preferShare
        ? "切换萧内网电脑版原帖（需桌面 Chrome 111+ / Safari / Firefox）"
        : "切换萧内网官方 HTTPS 分享页（绕开云盾 403，适合微信/手机/旧内核访问）";
      const badges = preferShare
        ? [
            {
              kind: "share-route",
              label: "分享页防403",
              tip: "已自动分流至萧内网官方 HTTPS 分享页(share.zaixs.com)，绕开微信/手机/旧内核 403 拦截",
            },
            {
              kind: "rate-limit",
              label: "勿连续快开",
              tip: "萧内网对高频访问会触发 429 限流，请勿同时连点多个原帖",
            },
          ]
        : [
            {
              kind: "rate-limit",
              label: "勿连续快开",
              tip: "萧内网对高频访问会触发 429 限流，请勿同时连点多个原帖；若遇 403 可点备用分享页",
            },
          ];
      const notice = preferShare
        ? "已自动分流至萧内网官方 HTTPS 分享页（绕开微信/手机/旧内核 403 拦截）；请勿同时连点多个原帖以防 429 限流"
        : "萧内网对高频访问会触发 429 限流，请勿同时连点多个原帖；若遇 403 拦截可点下方「备用分享页」直达";
      return {
        blocked: false,
        blockedType: "",
        blockedReason: "",
        href,
        rawUrl,
        altHref,
        altLabel,
        altTip,
        ctaText: "去原帖看本人照 ↗",
        customCta: false,
        isHttpOnly: false,
        isRelayed: false,
        domainKind: preferShare ? "zaixs_share" : "rate_limit",
        badges,
        notice,
      };
    }

    const notice = "萧内网对高频访问会触发 429 限流，请勿同时连点多个原帖";
    return {
      blocked: false,
      blockedType: "",
      blockedReason: "",
      href: rawUrl,
      rawUrl,
      ctaText: "去原帖看本人照 ↗",
      customCta: false,
      isHttpOnly: protocol === "http:",
      isRelayed: false,
      domainKind: "rate_limit",
      badges: [
        { kind: "rate-limit", label: "勿连续快开", tip: notice },
      ],
      notice,
    };
  }

  // 7) 人机验证来源（10100.com）
  if (hostMatchesAny(hostname, CAPTCHA_DOMAINS)) {
    const notice = "原站会弹出「请确认您是人类」验证页，通过后可查看";
    return {
      blocked: false,
      blockedType: "",
      blockedReason: "",
      href: rawUrl,
      rawUrl,
      ctaText: "去原帖看本人照 ↗",
      customCta: false,
      isHttpOnly: protocol === "http:",
      isRelayed: false,
      domainKind: "captcha",
      badges: [
        { kind: "captcha", label: "需人机验证", tip: notice },
      ],
      notice,
    };
  }

  // 8) 强制登录墙来源（xianlv.net 仙侣网）
  if (hostMatchesAny(hostname, LOGIN_WALL_DOMAINS)) {
    const notice = "仙侣网需登录原站账号后方可查看完整个人主页";
    return {
      blocked: false,
      blockedType: "",
      blockedReason: "",
      href: rawUrl,
      rawUrl,
      ctaText: "前往原站（需登录） ↗",
      customCta: true,
      isHttpOnly: protocol === "http:",
      isRelayed: false,
      domainKind: "login_wall",
      badges: [
        { kind: "login-wall", label: "需原站登录", tip: notice },
      ],
      notice,
    };
  }

  // 9) 开放域摘要线索 / Tier-B 易 403 源（知乎/贴吧/豆瓣/微博/小红书 或 source_kind === "snippet_clue"）
  if (hostMatchesAny(hostname, SNIPPET_CLUE_DOMAINS) || sourceKind === "snippet_clue") {
    const notice = "开放域检索摘要，原站可能限流(403)或需登录，推荐直接点「复制标题搜索」核验";
    return {
      blocked: false,
      blockedType: "",
      blockedReason: "",
      href: rawUrl,
      rawUrl,
      ctaText: "查看检索来源 ↗",
      customCta: true,
      isHttpOnly: protocol === "http:",
      isRelayed: false,
      domainKind: "snippet_clue",
      badges: [
        { kind: "snippet", label: "摘要线索", tip: notice },
      ],
      notice,
    };
  }

  // 10) 纯 HTTP 协议老站（mfxqw.com / yuelaowu.com / w915.com / pyxq.cn 或其他纯 http:// 站点）
  if (hostMatchesAny(hostname, HTTP_ONLY_LEGACY_DOMAINS) || protocol === "http:") {
    const notice = "原站仅支持 http://；若浏览器开启“始终使用 HTTPS”导致打不开，请点「复制HTTP链接」在新标签粘贴访问";
    return {
      blocked: false,
      blockedType: "",
      blockedReason: "",
      href: rawUrl,
      rawUrl,
      ctaText: "去原帖看本人照 ↗",
      customCta: false,
      isHttpOnly: true,
      isRelayed: false,
      domainKind: "http_only",
      badges: [
        { kind: "http-only", label: "纯HTTP站", tip: "原站仅支持 HTTP，如遇浏览器强制 HTTPS 打不开可点复制链接" },
      ],
      notice,
    };
  }

  // 11) 正常直达 HTTPS 源（干净克制，不强加冗余警告条）
  return {
    blocked: false,
    blockedType: "",
    blockedReason: "",
    href: rawUrl,
    rawUrl,
    ctaText: "去原帖看本人照 ↗",
    customCta: false,
    isHttpOnly: false,
    isRelayed: false,
    domainKind: "direct_https",
    badges: [],
    notice: "",
  };
}

/**
 * 将相对中转链接（如 /api/out/supei?uid=37336）解析为绝对 URL，供 CSV/Markdown/独立 HTML 导出使用
 */
export function resolveAbsolutePolicyHref(policy, originOverride = "") {
  if (!policy || policy.blocked || !policy.href) return "";
  const href = String(policy.href).trim();
  if (/^https?:\/\//i.test(href)) return href;
  if (href.startsWith("/")) {
    let base = String(originOverride || "").trim();
    if (!base && typeof globalThis !== "undefined" && globalThis.location && /^https?:$/i.test(globalThis.location.protocol)) {
      const host = String(globalThis.location.hostname || "").toLowerCase();
      // 若在生产域名下优先当前 origin；本地开发/file:// 回退 canonical 线上域名
      if (host && host !== "localhost" && host !== "127.0.0.1") {
        base = globalThis.location.origin;
      } else if (globalThis.location.origin && /^https?:\/\//i.test(globalThis.location.origin)) {
        base = globalThis.location.origin;
      }
    }
    if (!base) base = SITE_CANONICAL_ORIGIN;
    return `${base.replace(/\/+$/, "")}${href}`;
  }
  return "";
}

/**
 * 构造脱敏后的「复制标题搜索」关键词（优先原帖标题；若为泛目录标题或缺失则拼「城市 + 编号 + 平台」）
 */
export function buildCopySearchText(candidate) {
  const c = candidate && typeof candidate === "object" ? candidate : {};
  const cleanField = (v) =>
    stripCommercialMentions(maskSensitiveText(String(v ?? "")))
      .replace(/[\u0000-\u001f\u007f]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const city = cleanField(c.city || "").replace(/^未注明$/, "");
  const platform = cleanField(c.source_platform || "").replace(/^外部导入\s*·\s*/, "");
  const codeName = cleanField(c.code_name || "");
  const rawTitle = cleanField(c.source_title || "")
    .replace(/(?:_网易订阅|_搜狐网|_情况_身高_性格|_未婚_工作_身高)$/g, "")
    .trim();

  // 提取明确编号（如 #758284 / #SP37336 / 01号）
  const idMatch = codeName.match(/(#[A-Za-z0-9_-]{2,20}|\b\d{2,10}号)/);
  const archiveId = idMatch ? idMatch[1] : "";

  const isGenericCatalogTitle =
    !rawTitle ||
    rawTitle.length < 4 ||
    /^(?:未注明|公开档案|相亲资料)$/.test(rawTitle) ||
    /(?:嘉宾库|公开档案|公开征婚档案|同城交友\(全市\))$/.test(rawTitle);

  let text = "";
  if (!isGenericCatalogTitle) {
    const shortPlat = platform.split(/[·\-（(]/)[0].trim();
    const parts = [rawTitle];
    if (city && !rawTitle.includes(city) && rawTitle.length < 28) {
      parts.unshift(city);
    }
    if (shortPlat && !rawTitle.includes(shortPlat) && rawTitle.length < 36) {
      parts.push(shortPlat);
    }
    text = parts.join(" ");
  } else {
    const parts = [];
    if (city) parts.push(city);
    if (archiveId) {
      parts.push(archiveId);
    } else if (codeName) {
      parts.push(codeName);
    }
    if (platform && (!parts.join(" ").includes(platform))) {
      parts.push(platform);
    }
    text = parts.join(" ").trim();
  }

  if (!text) {
    text = [city, codeName, platform].filter(Boolean).join(" ").trim() || "公开相亲档案";
  }

  // 二次脱敏与长度上限保护
  text = maskSensitiveText(text)
    .replace(/\b(?:wx|wxid)_[A-Za-z0-9_-]{3,24}\b/gi, "[已脱敏]")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > 100 ? text.slice(0, 100).trim() : text;
}

/**
 * 渲染克制的来源轻提示徽标 HTML（统一转义防 XSS）
 * @param {object} policy resolveSourceLinkPolicy 的返回值
 * @param {{ compact?: boolean }} options compact=true 仅输出最多 1 个关键紧凑徽标（卡片底栏用）
 */
export function renderSourceBadgesHtml(policy, { compact = false } = {}) {
  if (!policy || !Array.isArray(policy.badges) || policy.badges.length === 0) {
    return "";
  }
  const list = compact ? policy.badges.slice(0, 1) : policy.badges;
  return list
    .filter((b) => b && b.label)
    .map((b) => {
      const rawKind = String(b.kind || "info").toLowerCase();
      const safeKind = SAFE_BADGE_KIND_RE.test(rawKind) ? rawKind : "info";
      const safeLabel = escapeHtml(String(b.label));
      const safeTip = escapeHtml(String(b.tip || b.label));
      return `<span class="src-hint-pill src-hint-${safeKind}${compact ? " is-compact" : ""}" title="${safeTip}">${safeLabel}</span>`;
    })
    .join("");
}
