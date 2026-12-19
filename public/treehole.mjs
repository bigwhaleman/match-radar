// MatchRadar V5.13.0 — 小木虫式「相亲树洞」独立前端模块 (ES Module)
// 职责：免登录清透社区浏览（板块/城市/排序/搜索/分页/盖楼详情）、从简 Clarvy OAuth SSO 鉴权复用、
// 每账号每日 30 帖 / 回帖 100 条 / 图审 30 次限额实时展示、个人图片 EXIF 剥离压缩 + 强制 AI 视觉安全扫描门禁、
// 帖子与盖楼配图及全屏灯箱预览、侧栏 AI 清朗巡查公示卡、温柔匿名随机马甲池、自动联系方式脱敏提示、
// 乐观更新点赞、Ctrl/Cmd+Enter 快捷盖楼回帖、本人内联二次确认删帖，全链路严格防范 XSS。

import * as ClarvyAi from "./clarvy-ai.mjs";
import {
  formatVisitorAccountId,
  formatVisitorDisplayName,
  startPlatformOAuthLogin,
} from "./clarvy-ai.mjs";
import { openMyHubModal, openSafetyReportModal } from "./user-hub.mjs";

const API_BASE = "/api/treehole";
const DEFAULT_PAGE_SIZE = 20;
const DAILY_POST_LIMIT = 30;
const DAILY_REPLY_LIMIT = 100;
const DAILY_IMAGE_SCAN_LIMIT = 30;
const MAX_IMAGES_PER_POST = 3;
const MAX_IMAGES_PER_REPLY = 1;
const IMAGE_MAX_EDGE_PX = 1280;
const IMAGE_TARGET_MAX_BYTES = 350 * 1024;
const IMAGE_HARD_MAX_BYTES = 600 * 1024;
const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const REJECTED_IMAGE_EXT_RE = /\.(svgz?|gif|bmp|ico|tiff?|heic|heif)$/i;
const ALLOWED_IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;
const MAX_TITLE_LEN = 60;
const MAX_CONTENT_LEN = 2000;
const MAX_REPLY_LEN = 600;
const MAX_ALIAS_LEN = 24;
const ALIAS_STORAGE_PREFIX = "th_alias_v2:";
const DRAFT_STORAGE_PREFIX = "th_draft_v2:";
const PENDING_RESCAN_HINTS_PREFIX = "th_rescan_hints_v2:";
const LEGACY_DRAFT_STORAGE_KEY = "mr_treehole_draft_v1";
const LEGACY_PENDING_RESCAN_HINTS_KEY = "mr_th_pending_rescan_hints_v1";

export const TREEHOLE_CATEGORIES = [
  { key: "all", zh: "全部", badgeCls: "", desc: "全部树洞动态" },
  { key: "rant", zh: "吐槽", badgeCls: "cat-rant", desc: "真实相亲经历与槽点吐露" },
  { key: "help", zh: "求助", badgeCls: "cat-help", desc: "择偶纠结、聊天破冰与支招" },
  { key: "pitfall", zh: "避坑", badgeCls: "cat-pitfall", desc: "婚托、杀猪盘与高价红娘排雷" },
  { key: "intro", zh: "自荐", badgeCls: "cat-intro", desc: "真诚脱敏轻量交友自荐" },
  { key: "goodnews", zh: "报喜", badgeCls: "cat-goodnews", desc: "牵手脱单与领证上岸沾喜气" },
];

const QUICK_CITIES = [
  "杭州",
  "上海",
  "北京",
  "深圳",
  "广州",
  "成都",
  "武汉",
  "南京",
  "苏州",
  "温州",
];

// 32+ 温柔克制匿名随机马甲生成池（支持结合所选城市生成地域风物马甲）
const CITY_ALIAS_MAP = {
  杭州: ["西湖晚风", "钱塘夜航", "桂雨慢行", "灵隐松风", "运河散步人", "龙井微甜"],
  上海: ["申城青柠", "梧桐街角", "苏州河畔", "静安微风", "外滩夜跑客", "延安路慢行"],
  北京: ["北漂小刺猬", "什刹海晚风", "亮马河夜跑", "胡同橘猫", "玉渊潭春风", "五道口夜读"],
  深圳: ["南山打工人", "深圳湾海风", "前海晚霞", "莲花山徒步", "蛇口慢咖啡"],
  广州: ["珠江晚茶", "东山口慢步", "羊城木棉", "天河夜归人", "二沙岛微风"],
  成都: ["蓉城慢半拍", "锦江夜雨", "玉林小酒馆", "人民公园盖碗茶", "雪山下的树懒"],
  武汉: ["江城夜读", "东湖骑行客", "凌波门看海", "汉口晚风", "樱花树下慢行"],
  南京: ["秦淮晚风", "颐和路梧桐", "玄武湖散步", "金陵桂花糖"],
  苏州: ["平江路听雨", "金鸡湖晚霞", "姑苏慢船"],
  温州: ["瓯江晚风", "江心屿散步", "雁荡山雾"],
};

const GENERIC_ALIAS_POOL = [
  "西湖晚风",
  "江城夜读",
  "申城青柠",
  "蓉城慢半拍",
  "南山打工人",
  "北漂小刺猬",
  "梧桐街角",
  "温水煮茶",
  "周末徒步人",
  "星河守望者",
  "秋日来信",
  "半糖去冰",
  "晚风投递员",
  "人间观察员",
  "山海慢行客",
  "清晨美式",
  "书店角落",
  "晴天收集者",
  "慢热星球",
  "白茶清欢",
  "耳机分你一半",
  "街角面包香",
  "月光备忘录",
  "微风不燥",
];

const CATEGORY_ALIAS_LOOKUP = {
  rant: "rant",
  tucao: "rant",
  吐槽: "rant",
  help: "help",
  ask: "help",
  advice: "help",
  求助: "help",
  pitfall: "pitfall",
  avoid: "pitfall",
  warning: "pitfall",
  避坑: "pitfall",
  intro: "intro",
  self: "intro",
  self_intro: "intro",
  自荐: "intro",
  goodnews: "goodnews",
  good_news: "goodnews",
  joy: "goodnews",
  success: "goodnews",
  报喜: "goodnews",
};

const INTRO_GENDER_LABELS = {
  M: "男生",
  F: "女生",
};

const INTRO_EDU_LABELS = {
  college: "大专",
  bachelor: "本科",
  master: "硕士",
  phd: "博士",
  other: "其他学历",
};

const INTRO_MARITAL_LABELS = {
  never_married: "未婚",
  divorced_no_child: "离异无孩",
  divorced_with_child: "离异有孩",
  widowed: "丧偶",
};

const INTRO_INCOME_LABELS = {
  lt_10w: "10W 以下",
  "10w_20w": "10W–20W",
  "20w_35w": "20W–35W",
  "35w_60w": "35W–60W",
  gt_60w: "60W+",
  confidential: "收入保密",
};

const INTRO_HOUSING_CAR_LABELS = {
  both: "有房有车",
  house_only: "已购房",
  car_only: "已购车",
  planning: "计划购置",
  renting: "租房通勤",
};

const INTRO_MIN_BIRTH_YEAR = 1965;
const INTRO_MAX_BIRTH_YEAR = Math.max(1990, new Date().getFullYear() - 18);
const INTRO_MIN_HEIGHT_CM = 140;
const INTRO_MAX_HEIGHT_CM = 220;
const INTRO_MAX_TEXT_LEN = 300;
const INTRO_MAX_OCCUPATION_LEN = 30;
const INTRO_MAX_PLACE_LEN = 24;

const state = {
  initialized: false,
  deps: {
    showToast: null,
    onOpenLoginModal: null,
    onCountChange: null,
    trackEvent: null,
    onJumpToTab: null,
  },
  filter: {
    category: "all",
    city: "",
    sort: "latest", // latest | hot | replies
    q: "",
    introGender: "",
    introEdu: "",
  },
  posts: [],
  totalCount: 0,
  hasMore: false,
  page: 1,
  loading: false,
  loadingMore: false,
  errorMsg: "",
  categoryCounts: {},
  serverCategoryWireMap: {},
  quota: {
    limit: DAILY_POST_LIMIT,
    used: 0,
    remaining: DAILY_POST_LIMIT,
    replyLimit: DAILY_REPLY_LIMIT,
    replyUsed: 0,
    replyRemaining: DAILY_REPLY_LIMIT,
    imageScanLimit: DAILY_IMAGE_SCAN_LIMIT,
    imageScanUsed: 0,
    imageScanRemaining: DAILY_IMAGE_SCAN_LIMIT,
    maxImagesPerPost: MAX_IMAGES_PER_POST,
    maxImagesPerReply: MAX_IMAGES_PER_REPLY,
    resetHint: "北京时间 0 点重置",
    loaded: false,
  },
  composer: {
    category: "rant",
    city: "",
    alias: "",
    submitting: false,
    images: [],
    scanningAll: false,
  },
  detail: {
    openPostId: null,
    openPostUid: "",
    openPostSeq: 0,
    post: null,
    replies: [],
    loading: false,
    submittingReply: false,
    confirmingDelete: false,
    deleting: false,
    renewing: false,
    replyToFloor: null,
    replyToAlias: "",
    replyImage: null,
  },
  patrol: {
    loaded: false,
    loading: false,
    enabled: true,
    schedule_desc: "站点每 24 小时自动规则巡检（广告/刷屏拦截与孤儿图清理）",
    last_run: null,
    stats: {
      total_runs: 0,
      cleaned_posts: 0,
      cleaned_replies: 0,
      blocked_images: 0,
      approved_images: 0,
      pending_ai_review: 0,
    },
    recent_actions: [],
  },
  lightbox: {
    open: false,
    images: [],
    index: 0,
  },
  authImageEpoch: 0,
  authEpoch: 0,
  lastAuthToken: "",
  lastAccountKey: "guest",
  loadedOnce: false,
  rescanUi: {},
  activeRescanTarget: null,
  inFlightFeedPromise: null,
  inFlightFeedKey: "",
  inFlightPatrolPromise: null,
  searchDebounceTimer: null,
};

// 已鉴权树洞配图 ObjectURL 缓存（登出/换号时强制 revokeObjectURL 清空）
const authImageBlobCache = new Map();
const authImageInflight = new Map();

function isServerTreeholeImageUrl(rawUrl) {
  return String(rawUrl || "").trim().startsWith("/api/treehole/images/");
}

function revokeAllAuthTreeholeImages() {
  state.authImageEpoch += 1;
  for (const entry of authImageBlobCache.values()) {
    if (entry?.blobUrl) {
      try {
        URL.revokeObjectURL(entry.blobUrl);
      } catch (_) {}
    }
  }
  authImageBlobCache.clear();
  authImageInflight.clear();
}

function revokeCachedBlobEntry(safeUrl) {
  const prev = authImageBlobCache.get(safeUrl);
  if (prev?.blobUrl && prev.blobUrl.startsWith("blob:")) {
    try {
      URL.revokeObjectURL(prev.blobUrl);
    } catch (_) {}
  }
}

async function fetchAuthenticatedImageBlobUrl(rawUrl, { fresh = false } = {}) {
  const safeUrl = sanitizeTreeholeImageUrl(rawUrl);
  if (!safeUrl) return { ok: false, status: 400, blobUrl: "" };
  if (!isServerTreeholeImageUrl(safeUrl)) {
    return { ok: true, status: 200, blobUrl: safeUrl };
  }
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    return { ok: false, status: 401, blobUrl: "" };
  }
  const reqEpoch = state.authImageEpoch;
  if (!fresh) {
    const cached = authImageBlobCache.get(safeUrl);
    if (cached && cached.epoch === reqEpoch) {
      return {
        ok: cached.status === "ready" && Boolean(cached.blobUrl),
        status: cached.httpStatus || (cached.status === "ready" ? 200 : 404),
        blobUrl: cached.blobUrl || "",
      };
    }
  }
  const inflightKey = `${reqEpoch}:${safeUrl}`;
  if (!fresh && authImageInflight.has(inflightKey)) {
    return authImageInflight.get(inflightKey);
  }
  const promise = (async () => {
    try {
      const res = await fetch(safeUrl, {
        method: "GET",
        headers: buildAuthHeaders({ Accept: "image/*" }),
        credentials: "same-origin",
        cache: "no-store",
      });
      if (state.authImageEpoch !== reqEpoch) {
        return { ok: false, status: 0, blobUrl: "" };
      }
      if (!res.ok) {
        revokeCachedBlobEntry(safeUrl);
        authImageBlobCache.set(safeUrl, {
          status: "error",
          httpStatus: res.status,
          blobUrl: "",
          epoch: reqEpoch,
        });
        return { ok: false, status: res.status, blobUrl: "" };
      }
      const blob = await res.blob();
      if (state.authImageEpoch !== reqEpoch) {
        return { ok: false, status: 0, blobUrl: "" };
      }
      if (!blob || !String(blob.type || "").startsWith("image/")) {
        revokeCachedBlobEntry(safeUrl);
        authImageBlobCache.set(safeUrl, {
          status: "error",
          httpStatus: 415,
          blobUrl: "",
          epoch: reqEpoch,
        });
        return { ok: false, status: 415, blobUrl: "" };
      }
      const blobUrl = URL.createObjectURL(blob);
      if (fresh) {
        return { ok: true, status: 200, blobUrl, transient: true };
      }
      revokeCachedBlobEntry(safeUrl);
      authImageBlobCache.set(safeUrl, {
        status: "ready",
        httpStatus: 200,
        blobUrl,
        epoch: reqEpoch,
      });
      return { ok: true, status: 200, blobUrl };
    } catch (_) {
      revokeCachedBlobEntry(safeUrl);
      authImageBlobCache.delete(safeUrl);
      return { ok: false, status: 0, blobUrl: "" };
    } finally {
      if (!fresh) authImageInflight.delete(inflightKey);
    }
  })();
  if (!fresh) authImageInflight.set(inflightKey, promise);
  return promise;
}

function hydrateAuthenticatedTreeholeImages(rootEl) {
  if (!rootEl) return;
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) return;
  const reqEpoch = state.authImageEpoch;
  const imgs = rootEl.querySelectorAll("img[data-th-auth-img]");
  if (!imgs.length) return;

  imgs.forEach((imgEl) => {
    const rawUrl = imgEl.getAttribute("data-th-auth-img") || "";
    if (!rawUrl) return;
    fetchAuthenticatedImageBlobUrl(rawUrl).then((res) => {
      if (state.authImageEpoch !== reqEpoch || !imgEl.isConnected) return;
      if (res.ok && res.blobUrl) {
        imgEl.src = res.blobUrl;
        imgEl.removeAttribute("data-th-auth-img");
        imgEl.classList.remove("is-loading");
      } else {
        const btn = imgEl.closest(".th-media-thumb-btn");
        if (btn) {
          btn.removeAttribute("data-th-lightbox-open");
          btn.classList.add("is-unavailable");
          btn.innerHTML = `<span class="th-media-unavailable">${res.status === 401 ? "登录已过期，请重登查看" : "配图暂不可见"}</span>`;
        } else {
          imgEl.remove();
        }
      }
    });
  });
}

/* ==================== 安全转义与工具函数（100% 防范 XSS） ==================== */

export function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatSafeMultilineHtml(raw) {
  return escapeHtml(raw).replace(/\r?\n/g, "<br>");
}

function hashTreeholeKeyPart(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const s = String(str || "");
  for (let i = 0; i < s.length; i += 1) {
    const ch = s.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

function getTreeholeAccountKey(session = getPlatformVisitorSessionSafe()) {
  if (!session || !session.connected || !session.token) return "guest";
  const sub = String(session.user?.sub || session.user?.id || "").trim();
  const tokHash = hashTreeholeKeyPart(session.token);
  if (sub) {
    return `u_${hashTreeholeKeyPart(sub)}_${tokHash}`;
  }
  return `tok_${tokHash}`;
}

function getAliasStorageKey(accountKey = getTreeholeAccountKey()) {
  return `${ALIAS_STORAGE_PREFIX}${accountKey || "guest"}`;
}

function getDraftStorageKey(accountKey = getTreeholeAccountKey()) {
  return `${DRAFT_STORAGE_PREFIX}${accountKey || "guest"}`;
}

function getRescanHintsStorageKey(accountKey = getTreeholeAccountKey()) {
  return `${PENDING_RESCAN_HINTS_PREFIX}${accountKey || "guest"}`;
}

function clearAccountScopedTreeholeStorage(accountKey) {
  if (typeof sessionStorage === "undefined") return;
  try {
    if (accountKey && accountKey !== "guest") {
      sessionStorage.removeItem(getDraftStorageKey(accountKey));
      sessionStorage.removeItem(getRescanHintsStorageKey(accountKey));
    }
    sessionStorage.removeItem(LEGACY_DRAFT_STORAGE_KEY);
    sessionStorage.removeItem(LEGACY_PENDING_RESCAN_HINTS_KEY);
  } catch (_) {}
}

function safeGetLocalAlias() {
  try {
    const key = getAliasStorageKey();
    return (typeof localStorage !== "undefined" && localStorage.getItem(key)) || "";
  } catch (_) {
    return "";
  }
}

function safeSetLocalAlias(alias) {
  try {
    const key = getAliasStorageKey();
    if (typeof localStorage !== "undefined" && alias) {
      localStorage.setItem(key, String(alias).slice(0, MAX_ALIAS_LEN));
    }
  } catch (_) {}
}

function getPlatformVisitorSessionSafe() {
  if (typeof ClarvyAi.getPlatformVisitorSession === "function") {
    const sess = ClarvyAi.getPlatformVisitorSession();
    if (sess && typeof sess === "object") {
      const rawTok = String(sess.token || "").trim();
      const validTok = rawTok && !rawTok.startsWith("oc-cc.") ? rawTok : "";
      return {
        ...sess,
        token: validTok,
        user: validTok ? (sess.user || null) : null,
        connected: Boolean(validTok),
      };
    }
  }
  const rawTok =
    typeof ClarvyAi.getPlatformVisitorToken === "function"
      ? String(ClarvyAi.getPlatformVisitorToken() || "").trim()
      : "";
  const validTok = rawTok && !rawTok.startsWith("oc-cc.") ? rawTok : "";
  const user =
    validTok && typeof ClarvyAi.getPlatformVisitorUser === "function"
      ? ClarvyAi.getPlatformVisitorUser()
      : null;
  return {
    token: validTok,
    user,
    connected: Boolean(validTok),
  };
}

function buildAuthHeaders(extra = {}) {
  const headers = { ...extra };
  const session = getPlatformVisitorSessionSafe();
  if (session.token && !session.token.startsWith("oc-cc.")) {
    headers["X-OC-Visitor-Token"] = session.token;
    const sub = String(session.user?.sub || session.user?.id || "").trim();
    if (sub) {
      headers["X-OC-Visitor-Sub"] = sub;
    }
    const dispName = formatVisitorDisplayName(session.user);
    if (dispName && dispName !== "从简账号") {
      try {
        headers["X-OC-Visitor-Name"] = encodeURIComponent(dispName.slice(0, 48));
      } catch (_) {}
    }
  }
  return headers;
}

function buildScanRequestHeaders() {
  const headers = buildAuthHeaders({
    "Content-Type": "application/json",
    Accept: "application/json",
  });
  try {
    let apiKey = "";
    let baseUrl = "";
    if (typeof ClarvyAi.getClarvyApiKey === "function") {
      apiKey = String(ClarvyAi.getClarvyApiKey() || "").trim();
    }
    if (typeof ClarvyAi.getClarvyConfig === "function") {
      const c = ClarvyAi.getClarvyConfig();
      if (c && typeof c === "object") {
        if (!apiKey && c.apiKey) apiKey = String(c.apiKey).trim();
        if (c.baseUrl) baseUrl = String(c.baseUrl).trim();
      }
    }
    if (typeof ClarvyAi.loadAiConfig === "function") {
      const cfg = ClarvyAi.loadAiConfig();
      if (cfg && typeof cfg === "object") {
        if (!apiKey && cfg.apiKey) apiKey = String(cfg.apiKey).trim();
        if (!baseUrl && cfg.baseUrl) baseUrl = String(cfg.baseUrl).trim();
      }
    }
    if (apiKey && (apiKey.startsWith("oc-cc.") || apiKey.length >= 16)) {
      headers["X-Clarvy-Key"] = apiKey;
    }
    if (baseUrl && /^https:\/\/[^\s]+$/i.test(baseUrl)) {
      headers["X-Clarvy-Base-Url"] = baseUrl;
    }
  } catch (_) {}
  return headers;
}

/* ==================== 图片安全白名单、压缩去 EXIF 与强制 AI 视觉审核 ==================== */

const IMAGE_VIOLATION_LABELS = {
  porn_nudity: "色情裸露",
  sexual_suggestive: "性暗示低俗",
  gore_violence: "暴恐血腥",
  illegal_contraband: "违法违禁",
  gambling_fraud_ad: "赌博诈骗广告",
  qr_contact_solicitation: "二维码/引流联系方式",
  privacy_doxxing: "他人隐私曝光",
  hate_harassment: "辱骂仇恨",
  political_sensitive: "敏感内容",
  minor_risk: "未成年人风险",
  commercial_ad: "商业引流广告",
  spam_flood: "重复刷屏",
  spam_ad: "广告引流",
  explicit_content: "不良低俗内容",
  contact_solicitation: "违规留联系方式",
};

function formatViolationLabelZh(code, fallbackLabel = "") {
  if (fallbackLabel && String(fallbackLabel).trim()) {
    return String(fallbackLabel).trim();
  }
  const key = String(code || "").trim().toLowerCase();
  return IMAGE_VIOLATION_LABELS[key] || (key ? key : "违规内容");
}

export function sanitizeTreeholeImageUrl(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s || s.length > 1200000) return "";
  if (s.includes("..") || /[\s"'<>`]/.test(s)) return "";
  if (/^\/api\/treehole\/images\/[a-zA-Z0-9._-]+(?:\?[a-zA-Z0-9._=&%-]*)?$/.test(s)) {
    return s;
  }
  if (/^blob:(?:https?:\/\/|null\/)[a-zA-Z0-9\-._~:/?#[\]@!$&'()*+,;=%]+$/i.test(s)) {
    return s;
  }
  if (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(s)) {
    return s;
  }
  return "";
}

function estimateDataUrlBytes(dataUrl) {
  const s = String(dataUrl || "");
  const commaIdx = s.indexOf(",");
  if (commaIdx === -1) return 0;
  const b64 = s.slice(commaIdx + 1);
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - pad);
}

function formatByteSize(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  const kb = n / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function validateSelectedImageFile(file) {
  if (!file || typeof file !== "object") {
    return { ok: false, error: "未能读取所选图片文件，请重新选择。" };
  }
  const name = String(file.name || "").trim();
  const mime = String(file.type || "").trim().toLowerCase();
  if (mime === "image/svg+xml" || /\.svgz?$/i.test(name)) {
    return { ok: false, error: "不支持 SVG 矢量图格式，请上传 JPG、PNG 或 WebP 静态照片。" };
  }
  if (mime === "image/gif" || /\.gif$/i.test(name)) {
    return { ok: false, error: "不支持 GIF 动图格式，请上传 JPG、PNG 或 WebP 静态照片。" };
  }
  if (REJECTED_IMAGE_EXT_RE.test(name)) {
    return { ok: false, error: "仅支持 JPG、PNG、WebP 静态图片格式，当前文件格式暂不支持。" };
  }
  if (mime) {
    if (!ALLOWED_IMAGE_MIMES.has(mime)) {
      return { ok: false, error: "仅支持 JPG、PNG、WebP 静态图片（严禁 SVG/GIF 等格式）。" };
    }
  } else if (!ALLOWED_IMAGE_EXT_RE.test(name)) {
    return { ok: false, error: "仅支持 JPG、PNG、WebP 静态图片格式，请重新选择。" };
  }
  if (Number(file.size || 0) > 18 * 1024 * 1024) {
    return { ok: false, error: "单张原图过大（超过 18 MB），请选择更清晰轻量的照片。" };
  }
  return { ok: true };
}

function decodeImageElementFromFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取图片文件失败"));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("图片已损坏或浏览器无法解码，请更换 JPG/PNG/WebP 图片"));
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

async function compressAndStripExifImage(file) {
  const valid = validateSelectedImageFile(file);
  if (!valid.ok) {
    throw new Error(valid.error);
  }

  let source = null;
  let srcW = 0;
  let srcH = 0;
  let shouldCloseBitmap = false;

  if (typeof createImageBitmap === "function") {
    try {
      source = await createImageBitmap(file);
      srcW = source.width || 0;
      srcH = source.height || 0;
      shouldCloseBitmap = true;
    } catch (_) {
      source = null;
    }
  }
  if (!source || !srcW || !srcH) {
    const imgEl = await decodeImageElementFromFile(file);
    source = imgEl;
    srcW = imgEl.naturalWidth || imgEl.width || 0;
    srcH = imgEl.naturalHeight || imgEl.height || 0;
  }

  if (!srcW || !srcH) {
    if (shouldCloseBitmap && typeof source?.close === "function") source.close();
    throw new Error("无法识别图片尺寸，请更换正常的 JPG/PNG/WebP 照片。");
  }

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    if (shouldCloseBitmap && typeof source?.close === "function") source.close();
    throw new Error("当前浏览器环境不支持画布压缩，请升级浏览器后重试。");
  }

  const initialScale = Math.min(1, IMAGE_MAX_EDGE_PX / Math.max(srcW, srcH));
  let targetW = Math.max(1, Math.round(srcW * initialScale));
  let targetH = Math.max(1, Math.round(srcH * initialScale));

  const renderJpeg = (w, h, quality) => {
    canvas.width = w;
    canvas.height = h;
    // 填充纯白底色并重新栅格化绘制，自动剥离全部 GPS / EXIF / 相机隐私元数据
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, w, h);
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    return { dataUrl, byteSize: estimateDataUrlBytes(dataUrl), width: w, height: h };
  };

  try {
    let result = renderJpeg(targetW, targetH, 0.82);
    if (result.byteSize > IMAGE_TARGET_MAX_BYTES) {
      result = renderJpeg(targetW, targetH, 0.68);
    }
    let rounds = 0;
    while (result.byteSize > IMAGE_TARGET_MAX_BYTES && rounds < 3) {
      rounds += 1;
      targetW = Math.max(320, Math.round(targetW * 0.8));
      targetH = Math.max(320, Math.round(targetH * 0.8));
      const q = rounds === 1 ? 0.68 : rounds === 2 ? 0.62 : 0.56;
      result = renderJpeg(targetW, targetH, q);
    }

    const safeDataUrl = sanitizeTreeholeImageUrl(result.dataUrl);
    if (!safeDataUrl) {
      throw new Error("图片压缩输出校验未通过，请重新选择图片。");
    }
    if (result.byteSize < 100) {
      throw new Error("图片数据过小或无效，请更换图片。");
    }
    if (result.byteSize > IMAGE_HARD_MAX_BYTES) {
      throw new Error("图片内容过于复杂，压缩后仍超限，请裁剪或换一张照片。");
    }

    const baseName = String(file.name || "photo.jpg")
      .replace(/\.[^.]+$/, "")
      .slice(0, 48);
    return {
      localId: `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      filename: `${baseName || "photo"}.jpg`,
      dataUrl: safeDataUrl,
      mimeType: "image/jpeg",
      width: result.width,
      height: result.height,
      byteSize: result.byteSize,
      status: "pending", // pending | scanning | approved | blocked | error
      uid: "",
      url: "",
      aiModel: "",
      aiReason: "",
      sceneSummary: "",
      scannedAt: "",
      riskLevel: "",
      categories: [],
      errorMsg: "",
      rescanTicket: null,
      keepPendingRescan: false,
    };
  } finally {
    if (shouldCloseBitmap && typeof source?.close === "function") {
      try {
        source.close();
      } catch (_) {}
    }
  }
}

function applyScanQuotaUpdate(rawScanQuota) {
  if (!rawScanQuota || typeof rawScanQuota !== "object") return;
  const limit = Math.max(
    1,
    Number(
      rawScanQuota.image_scan_daily_limit ??
        rawScanQuota.daily_limit ??
        rawScanQuota.limit ??
        state.quota.imageScanLimit ??
        DAILY_IMAGE_SCAN_LIMIT
    ) || DAILY_IMAGE_SCAN_LIMIT
  );
  const hasRem = rawScanQuota.image_scan_remaining !== undefined || rawScanQuota.remaining !== undefined;
  const hasUsed = rawScanQuota.image_scan_used !== undefined || rawScanQuota.used !== undefined;
  let used = hasUsed ? Math.max(0, Number(rawScanQuota.image_scan_used ?? rawScanQuota.used) || 0) : state.quota.imageScanUsed;
  let remaining = hasRem
    ? Math.max(0, Number(rawScanQuota.image_scan_remaining ?? rawScanQuota.remaining) || 0)
    : Math.max(0, limit - used);
  if (!hasUsed && hasRem) used = Math.max(0, limit - remaining);
  state.quota.imageScanLimit = limit;
  state.quota.imageScanUsed = Math.min(limit, used);
  state.quota.imageScanRemaining = Math.min(limit, remaining);
  renderQuotaAndAuthStatus();
}

function savePendingRescanHint(pendingUid, meta = {}, accountKey = getTreeholeAccountKey()) {
  const uid = String(pendingUid || "").trim();
  if (!uid || !accountKey || accountKey === "guest" || typeof sessionStorage === "undefined") return;
  try {
    const storageKey = getRescanHintsStorageKey(accountKey);
    const raw = sessionStorage.getItem(storageKey);
    const map = raw ? JSON.parse(raw) : {};
    const next = map && typeof map === "object" ? map : {};
    // 严格仅暂存非敏感、非二进制的本地文件名提示，严禁存入任何 base64 或二进制数据
    next[uid] = {
      filename: String(meta.filename || "").slice(0, 64),
      width: Math.max(0, Number(meta.width || 0) || 0),
      height: Math.max(0, Number(meta.height || 0) || 0),
      byteSize: Math.max(0, Number(meta.byteSize || 0) || 0),
      savedAt: Date.now(),
    };
    const keys = Object.keys(next);
    if (keys.length > 30) {
      keys
        .sort((a, b) => (next[a]?.savedAt || 0) - (next[b]?.savedAt || 0))
        .slice(0, keys.length - 30)
        .forEach((k) => delete next[k]);
    }
    sessionStorage.setItem(storageKey, JSON.stringify(next));
  } catch (_) {}
}

function getPendingRescanHint(pendingUid, accountKey = getTreeholeAccountKey()) {
  const uid = String(pendingUid || "").trim();
  if (!uid || !accountKey || accountKey === "guest" || typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(getRescanHintsStorageKey(accountKey));
    if (!raw) return null;
    const map = JSON.parse(raw);
    return map && typeof map === "object" && map[uid] ? map[uid] : null;
  } catch (_) {
    return null;
  }
}

function extractBase64FromDataUrl(dataUrl) {
  const s = String(dataUrl || "").trim();
  const idx = s.indexOf("base64,");
  return idx >= 0 ? s.slice(idx + 7).replace(/\s+/g, "") : "";
}

function base64ToUint8Array(b64) {
  const clean = String(b64 || "").replace(/\s+/g, "");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function uint8ArrayToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, sub);
  }
  return btoa(binary);
}

async function computeBytesSha256Hex(bytes) {
  if (!bytes || !globalThis.crypto?.subtle?.digest) return "";
  try {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    const arr = new Uint8Array(digest);
    return Array.from(arr)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch (_) {
    return "";
  }
}

async function requestAiVisionScan(imageItem, purpose = "post") {
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    imageItem.status = "error";
    imageItem.errorMsg = "请先一键登录从简账号，授权使用本人 AI 额度完成图片视觉安全扫描。";
    return { ok: false, status: 401 };
  }

  const reqEpoch = state.authEpoch;
  const reqAccountKey = getTreeholeAccountKey(session);
  const rawBase64 = extractBase64FromDataUrl(imageItem.dataUrl);
  if (!rawBase64) {
    imageItem.status = "error";
    imageItem.errorMsg = "图片编码无效，请重新选择 JPG/PNG/WebP 图片。";
    return { ok: false, status: 400 };
  }

  imageItem.status = "scanning";
  imageItem.errorMsg = "";
  imageItem.aiReason = "";

  try {
    const res = await fetch(`${API_BASE}/images/scan`, {
      method: "POST",
      headers: buildScanRequestHeaders(),
      body: JSON.stringify({
        data_base64: rawBase64,
        mime_type: imageItem.mimeType,
        width: imageItem.width,
        height: imageItem.height,
        filename: imageItem.filename,
        purpose: purpose === "reply" ? "reply" : "post",
      }),
    });

    if (reqEpoch !== state.authEpoch) {
      return { ok: false, status: 0, stale: true };
    }

    let data = null;
    try {
      data = await res.json();
    } catch (_) {
      data = null;
    }

    if (reqEpoch !== state.authEpoch) {
      return { ok: false, status: 0, stale: true };
    }

    if (data?.scan_quota) {
      applyScanQuotaUpdate(data.scan_quota);
    }

    if (res.ok && data?.ok === true && data?.verdict === "safe" && data?.image?.uid && data?.image?.ai_verified !== false) {
      const serverUrl = sanitizeTreeholeImageUrl(data.image.url || `/api/treehole/images/${data.image.uid}`);
      imageItem.status = "approved";
      imageItem.uid = String(data.image.uid);
      imageItem.url = serverUrl;
      imageItem.aiModel = String(data.image.ai_model || "").trim();
      imageItem.aiReason = String(data.image.ai_reason || "已通过 AI 视觉安全扫描").trim();
      imageItem.sceneSummary = String(data.image.scene_summary || "").trim();
      imageItem.scannedAt = String(data.image.scanned_at || "");
      imageItem.riskLevel = "safe";
      imageItem.categories = [];
      imageItem.errorMsg = "";
      imageItem.rescanTicket = null;
      imageItem.keepPendingRescan = false;
      trackTreeholeEvent("treehole_image_scan_safe", { purpose, model: imageItem.aiModel });
      return { ok: true, status: 200 };
    }

    if (res.status === 422 || data?.verdict === "blocked" || data?.code === "IMAGE_MODERATION_BLOCKED") {
      const cats = Array.isArray(data?.categories) ? data.categories.filter((c) => c && c !== "none") : [];
      const catText = cats.length ? cats.map((c) => formatViolationLabelZh(c)).join(" / ") : "";
      const serverMsg = String(data?.message || data?.error || "").trim();
      imageItem.status = "blocked";
      imageItem.uid = "";
      imageItem.url = "";
      imageItem.riskLevel = String(data?.risk_level || "blocked");
      imageItem.categories = cats;
      imageItem.aiModel = String(data?.ai_model || "").trim();
      imageItem.aiReason = serverMsg || (catText ? `检测到违规内容（${catText}），已禁止上传` : "未通过 AI 视觉安全审核，禁止发布");
      imageItem.errorMsg = imageItem.aiReason;
      imageItem.rescanTicket = null;
      imageItem.keepPendingRescan = false;
      trackTreeholeEvent("treehole_image_scan_blocked", { purpose, categories: cats });
      return { ok: false, status: 422 };
    }

    const captureRescanTicket = () => {
      if (purpose !== "post") return false;
      const t = data?.rescan_ticket;
      if (t && typeof t === "object" && String(t.pending_uid || "").trim()) {
        imageItem.rescanTicket = {
          pending_uid: String(t.pending_uid).trim(),
          sha256: String(t.sha256 || "").trim(),
          sha256_short: String(t.sha256_short || String(t.sha256 || "").slice(0, 12)).trim(),
          mime_type: String(t.mime_type || imageItem.mimeType || "image/jpeg").trim(),
          byte_size: Math.max(0, Number(t.byte_size || imageItem.byteSize || 0) || 0),
          width: Math.max(0, Number(t.width || imageItem.width || 0) || 0),
          height: Math.max(0, Number(t.height || imageItem.height || 0) || 0),
          failure_code: String(t.failure_code || data?.code || "").trim(),
          expires_at: String(t.expires_at || "").trim(),
        };
        savePendingRescanHint(
          imageItem.rescanTicket.pending_uid,
          {
            filename: imageItem.filename,
            width: imageItem.width,
            height: imageItem.height,
            byteSize: imageItem.byteSize,
          },
          reqAccountKey
        );
        return true;
      }
      return false;
    };

    if (res.status === 401) {
      if (purpose === "post") saveComposerDraftToSession();
      const hasTicket = captureRescanTicket();
      imageItem.status = "error";
      imageItem.errorMsg =
        String(data?.message || data?.error || "").trim() ||
        (hasTicket
          ? "审核凭证已过期，严禁跳过审核放行未审图；可勾选「保留待补审占位」先发纯文字，稍后重登补审。"
          : "当前登录凭证已过期或未授权 AI 权限，请重新一键登录从简账号后再扫描图片。");
      return { ok: false, status: 401, hasRescanTicket: hasTicket };
    }

    if (res.status === 402) {
      const hasTicket = captureRescanTicket();
      imageItem.status = "error";
      imageItem.errorMsg =
        String(data?.message || data?.error || "").trim() ||
        (hasTicket
          ? "从简 AI 额度不足，严禁跳过审核放行未审图；可勾选「保留非二进制待补审占位」先发纯文字，或移除图片。"
          : "您的从简 AI 额度不足，无法完成图片安全扫描；可点击右上角移除图片后仅发纯文字帖。");
      return { ok: false, status: 402, hasRescanTicket: hasTicket };
    }

    if (res.status === 429) {
      imageItem.status = "error";
      imageItem.errorMsg =
        String(data?.message || data?.error || "").trim() ||
        `今日图片 AI 扫描次数已达上限（${state.quota.imageScanLimit || DAILY_IMAGE_SCAN_LIMIT} 次/日），可移除图片后仅发纯文字。`;
      return { ok: false, status: 429 };
    }

    if (res.status === 503) {
      const hasTicket = captureRescanTicket();
      imageItem.status = "error";
      imageItem.errorMsg =
        String(data?.message || data?.error || "").trim() ||
        (hasTicket
          ? "审核服务暂不可用，严禁跳过审核放行未审图；可勾选「保留非二进制待补审占位」先发纯文字，稍后原帖一键补审。"
          : "AI 视觉安全扫描服务暂不可用，严禁跳过审核上传图片；请稍后重试或移除图片仅发纯文字。");
      return { ok: false, status: 503, hasRescanTicket: hasTicket };
    }

    imageItem.status = "error";
    imageItem.errorMsg =
      String(data?.message || data?.error || "").trim() ||
      `图片 AI 视觉扫描未通过（HTTP ${res.status}），严禁跳过审核上传，请重试或移除图片。`;
    return { ok: false, status: res.status };
  } catch (_) {
    imageItem.status = "error";
    imageItem.errorMsg = "网络连接异常，未能完成 AI 视觉安全扫描（严禁跳过审核上传），请稍后重试或移除图片。";
    return { ok: false, status: 0 };
  }
}

function saveComposerDraftToSession(accountKey = getTreeholeAccountKey()) {
  try {
    if (typeof sessionStorage === "undefined") return;
    if (!accountKey || accountKey === "guest") return;
    const draft = {
      category: state.composer.category || "rant",
      city: String(document.getElementById("thComposeCityInput")?.value || "").trim(),
      title: String(document.getElementById("thComposeTitleInput")?.value || ""),
      content: String(document.getElementById("thComposeContentInput")?.value || ""),
      alias: String(document.getElementById("thComposeAliasInput")?.value || "").trim(),
      intro: {
        gender: String(document.getElementById("thIntroComposeGenderSelect")?.value || ""),
        birth_year: String(document.getElementById("thIntroComposeBirthYearInput")?.value || ""),
        height_cm: String(document.getElementById("thIntroComposeHeightInput")?.value || ""),
        education: String(document.getElementById("thIntroComposeEduSelect")?.value || ""),
        marital_status: String(document.getElementById("thIntroComposeMaritalSelect")?.value || ""),
        occupation_area: String(document.getElementById("thIntroComposeOccupationInput")?.value || ""),
        city_live: String(document.getElementById("thIntroComposeCityLiveInput")?.value || ""),
        hometown: String(document.getElementById("thIntroComposeHometownInput")?.value || ""),
        income_band: String(document.getElementById("thIntroComposeIncomeSelect")?.value || ""),
        housing_car: String(document.getElementById("thIntroComposeHousingCarSelect")?.value || ""),
        ttl_days: String(document.getElementById("thIntroComposeTtlSelect")?.value || "14"),
        about_me: String(document.getElementById("thIntroComposeAboutInput")?.value || ""),
        looking_for: String(document.getElementById("thIntroComposeLookingForInput")?.value || ""),
      },
    };
    if (draft.title.trim() || draft.content.trim() || draft.intro.about_me.trim() || draft.intro.looking_for.trim()) {
      sessionStorage.setItem(getDraftStorageKey(accountKey), JSON.stringify(draft));
    }
  } catch (_) {}
}

function consumeComposerDraftFromSession(accountKey = getTreeholeAccountKey()) {
  try {
    if (typeof sessionStorage === "undefined") return null;
    if (!accountKey || accountKey === "guest") return null;
    const key = getDraftStorageKey(accountKey);
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    sessionStorage.removeItem(key);
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (_) {
    return null;
  }
}

function notifyToast(msg) {
  if (!msg) return;
  if (typeof state.deps.showToast === "function") {
    state.deps.showToast(msg);
    return;
  }
  const existing = document.getElementById("toast");
  if (existing) {
    existing.textContent = msg;
    existing.classList.remove("hidden");
    existing.classList.add("show");
    setTimeout(() => existing.classList.remove("show"), 2800);
  }
}

function trackTreeholeEvent(eventName, meta = {}) {
  if (typeof state.deps.trackEvent === "function") {
    try {
      state.deps.trackEvent(eventName, meta);
    } catch (_) {}
  }
}

function triggerGentleLoginPrompt(reasonText = "请先登录从简账号，即可发帖、点赞与盖楼互动") {
  notifyToast(reasonText);
  trackTreeholeEvent("treehole_auth_prompt", { reason: reasonText });
  if (typeof state.deps.onOpenLoginModal === "function") {
    state.deps.onOpenLoginModal("treehole");
    return;
  }
  startPlatformOAuthLogin({
    returnTab: "treehole",
    returnCtx: { tab: "treehole", returnTab: "treehole" },
  }).catch(() => {});
}

function normalizeCategoryKey(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "rant";
  const lower = s.toLowerCase();
  return CATEGORY_ALIAS_LOOKUP[lower] || CATEGORY_ALIAS_LOOKUP[s] || "rant";
}

function getCategoryMeta(catKeyOrRaw) {
  const key = catKeyOrRaw === "all" ? "all" : normalizeCategoryKey(catKeyOrRaw);
  return TREEHOLE_CATEGORIES.find((c) => c.key === key) || TREEHOLE_CATEGORIES[1];
}

function getWireCategoryForServer(canonicalKey) {
  if (!canonicalKey || canonicalKey === "all") return "";
  return state.serverCategoryWireMap[canonicalKey] || canonicalKey;
}

function parseTimestampMs(raw) {
  if (!raw) return 0;
  if (typeof raw === "number") {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  const s = String(raw).trim();
  if (!s) return 0;
  if (/^\d{10,13}$/.test(s)) {
    const n = Number(s);
    return s.length === 10 ? n * 1000 : n;
  }
  // 兼容 SQLite CURRENT_TIMESTAMP "YYYY-MM-DD HH:MM:SS"（无时区后缀默认 UTC）
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(s)) {
    const utcMs = Date.parse(`${s.replace(" ", "T")}Z`);
    if (Number.isFinite(utcMs)) return utcMs;
  }
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatRelativeTime(raw) {
  const ms = parseTimestampMs(raw);
  if (!ms) return String(raw || "刚刚").slice(0, 16);
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 45) return "刚刚";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)} 天前`;
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const nowY = new Date().getFullYear();
  return y === nowY ? `${m}-${day}` : `${y}-${m}-${day}`;
}

export function generateRandomAlias(city = "", currentAlias = "") {
  const cleanCity = String(city || "").replace(/市$/, "").trim();
  const citySpecific = CITY_ALIAS_MAP[cleanCity] || [];
  const pool = citySpecific.length
    ? [...citySpecific, ...citySpecific, ...GENERIC_ALIAS_POOL]
    : [...GENERIC_ALIAS_POOL];
  const candidates = pool.filter((item) => item !== currentAlias);
  const list = candidates.length ? candidates : GENERIC_ALIAS_POOL;
  const pick = list[Math.floor(Math.random() * list.length)] || "晚风投递员";
  if (cleanCity && !CITY_ALIAS_MAP[cleanCity] && cleanCity !== "全国" && pick.length <= 6 && Math.random() < 0.45) {
    return `${cleanCity}·${pick}`.slice(0, MAX_ALIAS_LEN);
  }
  return pick.slice(0, MAX_ALIAS_LEN);
}

/* ==================== 数据归一化层 ==================== */

function normalizeQuota(rawQuota) {
  if (!rawQuota || typeof rawQuota !== "object") return null;
  const limit = Math.max(1, Number(rawQuota.limit ?? rawQuota.daily_limit ?? DAILY_POST_LIMIT) || DAILY_POST_LIMIT);
  const hasRemaining = rawQuota.remaining !== undefined && rawQuota.remaining !== null;
  const hasUsed = rawQuota.used !== undefined && rawQuota.used !== null;
  let used = hasUsed ? Math.max(0, Number(rawQuota.used) || 0) : 0;
  let remaining = hasRemaining
    ? Math.max(0, Number(rawQuota.remaining) || 0)
    : Math.max(0, limit - used);
  if (!hasUsed && hasRemaining) {
    used = Math.max(0, limit - remaining);
  }
  const replyLimit = Math.max(
    1,
    Number(rawQuota.replyLimit ?? rawQuota.reply_daily_limit ?? rawQuota.reply_limit ?? DAILY_REPLY_LIMIT) ||
      DAILY_REPLY_LIMIT
  );
  const hasReplyRemaining = rawQuota.reply_remaining !== undefined && rawQuota.reply_remaining !== null;
  const hasReplyUsed = rawQuota.reply_used !== undefined && rawQuota.reply_used !== null;
  let replyUsed = hasReplyUsed ? Math.max(0, Number(rawQuota.reply_used) || 0) : 0;
  let replyRemaining = hasReplyRemaining
    ? Math.max(0, Number(rawQuota.reply_remaining) || 0)
    : Math.max(0, replyLimit - replyUsed);
  if (!hasReplyUsed && hasReplyRemaining) {
    replyUsed = Math.max(0, replyLimit - replyRemaining);
  }
  const imageScanLimit = Math.max(
    1,
    Number(rawQuota.imageScanLimit ?? rawQuota.image_scan_daily_limit ?? rawQuota.image_scan_limit ?? DAILY_IMAGE_SCAN_LIMIT) ||
      DAILY_IMAGE_SCAN_LIMIT
  );
  const hasImgRem = rawQuota.image_scan_remaining !== undefined && rawQuota.image_scan_remaining !== null;
  const hasImgUsed = rawQuota.image_scan_used !== undefined && rawQuota.image_scan_used !== null;
  let imageScanUsed = hasImgUsed ? Math.max(0, Number(rawQuota.image_scan_used) || 0) : state.quota.imageScanUsed || 0;
  let imageScanRemaining = hasImgRem
    ? Math.max(0, Number(rawQuota.image_scan_remaining) || 0)
    : Math.max(0, imageScanLimit - imageScanUsed);
  if (!hasImgUsed && hasImgRem) {
    imageScanUsed = Math.max(0, imageScanLimit - imageScanRemaining);
  }
  const maxImagesPerPost = Math.max(
    1,
    Math.min(6, Number(rawQuota.maxImagesPerPost ?? rawQuota.max_images_per_post ?? MAX_IMAGES_PER_POST) || MAX_IMAGES_PER_POST)
  );
  const maxImagesPerReply = Math.max(
    1,
    Math.min(3, Number(rawQuota.maxImagesPerReply ?? rawQuota.max_images_per_reply ?? MAX_IMAGES_PER_REPLY) || MAX_IMAGES_PER_REPLY)
  );
  return {
    limit,
    used: Math.min(limit, used),
    remaining: Math.min(limit, remaining),
    replyLimit,
    replyUsed: Math.min(replyLimit, replyUsed),
    replyRemaining: Math.min(replyLimit, replyRemaining),
    imageScanLimit,
    imageScanUsed: Math.min(imageScanLimit, imageScanUsed),
    imageScanRemaining: Math.min(imageScanLimit, imageScanRemaining),
    maxImagesPerPost,
    maxImagesPerReply,
    resetHint: String(rawQuota.reset_hint || rawQuota.resetHint || "北京时间 0 点重置"),
    loaded: true,
  };
}

function normalizeImageItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const uid = String(raw.uid ?? raw.image_uid ?? "").trim();
  const rawUrl = raw.url || (uid && /^[a-zA-Z0-9._-]+$/.test(uid) ? `/api/treehole/images/${uid}` : "");
  const safeUrl = sanitizeTreeholeImageUrl(rawUrl);
  if (!safeUrl) return null;
  return {
    uid,
    url: safeUrl,
    mime_type: String(raw.mime_type || "image/jpeg"),
    width: Math.max(0, Number(raw.width) || 0),
    height: Math.max(0, Number(raw.height) || 0),
    size_bytes: Math.max(0, Number(raw.size_bytes ?? raw.byte_size) || 0),
    ai_verified: raw.ai_verified !== false,
    ai_model: String(raw.ai_model || "").trim(),
    scanned_at: String(raw.scanned_at || ""),
  };
}

function normalizeIntroCard(rawCard) {
  if (!rawCard || typeof rawCard !== "object" || Array.isArray(rawCard)) return null;
  const rawGender = String(rawCard.gender || "").trim();
  const gender =
    rawGender === "M" || rawGender === "男"
      ? "M"
      : rawGender === "F" || rawGender === "女"
        ? "F"
        : "";
  const birthYear = Number.isFinite(Number(rawCard.birth_year)) ? Math.trunc(Number(rawCard.birth_year)) : 0;
  const heightCm = Number.isFinite(Number(rawCard.height_cm)) ? Math.trunc(Number(rawCard.height_cm)) : 0;
  const education = String(rawCard.education || "").trim();
  const maritalStatus = String(rawCard.marital_status || "").trim();
  const occupationArea = String(rawCard.occupation_area || "").trim();
  const cityLive = String(rawCard.city_live || "").trim();
  const hometown = String(rawCard.hometown || "").trim();
  const incomeBand = String(rawCard.income_band || "").trim();
  const housingCar = String(rawCard.housing_car || "").trim();
  const aboutMe = String(rawCard.about_me || "").trim();
  const lookingFor = String(rawCard.looking_for || "").trim();
  if (!gender && !birthYear && !aboutMe && !lookingFor) return null;
  return {
    gender,
    birth_year: birthYear,
    height_cm: heightCm,
    education,
    marital_status: maritalStatus,
    occupation_area: occupationArea,
    city_live: cityLive,
    hometown,
    income_band: incomeBand,
    housing_car: housingCar,
    about_me: aboutMe,
    looking_for: lookingFor,
  };
}

function getIntroTtlInfo(expiresAt) {
  const ms = parseTimestampMs(expiresAt);
  if (!ms) return null;
  const diffMs = ms - Date.now();
  if (diffMs <= 0) {
    return { expired: true, daysLeft: 0, expiring: true, text: "已到期" };
  }
  if (diffMs < 86400000) {
    const hoursLeft = Math.max(1, Math.ceil(diffMs / 3600000));
    return { expired: false, daysLeft: 1, expiring: true, text: `剩余 ${hoursLeft} 小时过期` };
  }
  const daysLeft = Math.max(1, Math.ceil(diffMs / 86400000));
  return {
    expired: false,
    daysLeft,
    expiring: daysLeft <= 3,
    text: `剩余 ${daysLeft} 天过期`,
  };
}

function normalizePost(raw) {
  if (!raw || typeof raw !== "object") return null;
  const rawCat = String(raw.category ?? "rant").trim();
  const canonicalCat = normalizeCategoryKey(rawCat);
  if (rawCat) {
    state.serverCategoryWireMap[canonicalCat] = rawCat;
  }
  const session = getPlatformVisitorSessionSafe();
  const myUserId = session.user?.sub || session.user?.id || "";
  const authorSub = raw.author_sub || raw.user_id || raw.author_id || "";
  const isMineBySub = Boolean(myUserId && authorSub && String(myUserId) === String(authorSub));
  const rawImages = Array.isArray(raw.images) ? raw.images : [];
  const images = rawImages.map((img) => normalizeImageItem(img)).filter(Boolean);
  const rawPendingRescans = Array.isArray(raw.pending_rescans) ? raw.pending_rescans : [];
  const pending_rescans = rawPendingRescans
    .filter((pr) => pr && typeof pr === "object" && String(pr.pending_uid || "").trim() && (!pr.status || pr.status === "pending_rescan"))
    .map((pr) => {
      const fullSha = String(pr.sha256 || "").trim();
      return {
        pending_uid: String(pr.pending_uid).trim(),
        sha256: fullSha,
        sha256_short: String(pr.sha256_short || fullSha.slice(0, 12)).trim(),
        mime_type: String(pr.mime_type || "image/jpeg").trim(),
        byte_size: Math.max(0, Number(pr.byte_size || 0) || 0),
        width: Math.max(0, Number(pr.width || 0) || 0),
        height: Math.max(0, Number(pr.height || 0) || 0),
        failure_code: String(pr.failure_code || "").trim(),
        failure_reason: String(pr.failure_reason || "").trim(),
        expires_at: String(pr.expires_at || "").trim(),
      };
    });

  return {
    id: raw.id ?? raw.post_id ?? "",
    post_uid: String(raw.post_uid || raw.id || raw.post_id || "").trim(),
    category: canonicalCat,
    city: String(raw.city || "全国").trim() || "全国",
    title: String(raw.title || "").trim(),
    content: String(raw.content ?? raw.body ?? raw.excerpt ?? "").trim(),
    alias: String(raw.author_alias || raw.alias || raw.nickname || "匿名虫友").trim().slice(0, MAX_ALIAS_LEN),
    is_pinned: Boolean(raw.is_pinned || raw.pinned),
    pii_redacted: Boolean(raw.pii_redacted || raw.is_redacted || raw.redacted),
    likes_count: Math.max(0, Number(raw.likes_count ?? raw.like_count ?? raw.likes ?? 0) || 0),
    replies_count: Math.max(
      0,
      Number(raw.replies_count ?? raw.reply_count ?? raw.comments_count ?? raw.comment_count ?? 0) || 0
    ),
    views_count: Math.max(0, Number(raw.views_count ?? raw.view_count ?? raw.views ?? 0) || 0),
    viewer_liked: Boolean(raw.viewer_liked ?? raw.liked_by_me ?? raw.is_liked ?? raw.liked),
    is_mine: Boolean(raw.is_mine ?? raw.is_owner ?? raw.can_delete ?? isMineBySub),
    images,
    pending_rescans,
    intro_card: canonicalCat === "intro" ? normalizeIntroCard(raw.intro_card) : null,
    expires_at: String(raw.expires_at || "").trim(),
    renew_count: Math.max(0, Number(raw.renew_count || 0) || 0),
    max_renew_count: Math.max(1, Number(raw.max_renew_count || 2) || 2),
    status: String(raw.status || "published").trim() || "published",
    auto_hidden_reason: String(raw.auto_hidden_reason || "").trim(),
    auto_hidden_at: String(raw.auto_hidden_at || "").trim(),
    created_at: raw.created_at || raw.createdAt || raw.published_at || "",
  };
}

function normalizeReply(raw, idx = 0) {
  if (!raw || typeof raw !== "object") return null;
  const rawImages = Array.isArray(raw.images) ? raw.images : [];
  const images = rawImages.map((img) => normalizeImageItem(img)).filter(Boolean);
  return {
    id: raw.id ?? raw.reply_id ?? `r-${idx + 1}`,
    reply_uid: String(raw.reply_uid || raw.id || raw.reply_id || "").trim(),
    is_mine: Boolean(raw.is_mine),
    floor: Math.max(1, Number(raw.floor_no ?? raw.floor ?? raw.floor_number ?? raw.floor_num ?? idx + 1) || idx + 1),
    alias: String(raw.author_alias || raw.alias || raw.nickname || "热心树洞友").trim().slice(0, MAX_ALIAS_LEN),
    content: String(raw.content ?? raw.body ?? "").trim(),
    is_op: Boolean(raw.is_op ?? raw.is_author ?? raw.is_lz ?? raw.is_poster),
    pii_redacted: Boolean(raw.pii_redacted || raw.is_redacted || raw.redacted),
    reply_to_floor: raw.reply_to_floor ?? raw.parent_floor ?? null,
    images,
    created_at: raw.created_at || raw.createdAt || "",
  };
}

async function fetchTreeholeJson(path, options = {}) {
  const { method = "GET", body = null, headers: explicitHeaders = null } = options;
  const headers = explicitHeaders
    ? { ...explicitHeaders }
    : buildAuthHeaders(
        body !== null ? { "Content-Type": "application/json", Accept: "application/json" } : { Accept: "application/json" }
      );
  const hasExplicitToken = Boolean(headers["X-OC-Visitor-Token"]);
  const res = await fetch(path, {
    method,
    headers,
    // R1: 游客态严禁借用同浏览器其他标签的共享 mr_vtok Cookie
    credentials: hasExplicitToken ? "same-origin" : "omit",
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch (_) {
    data = null;
  }
  return { ok: res.ok && data?.ok !== false, status: res.status, data };
}

/* ==================== DOM 挂载与视图渲染 ==================== */

function ensureTreeholeDomMounted() {
  const panel = document.getElementById("panel-treehole");
  if (panel && !panel.querySelector(".th-shell")) {
    panel.innerHTML = `
      <div class="th-shell">
        <header class="th-header-bar">
          <div class="th-header-copy">
            <div class="th-title-row">
              <h2 class="th-title">相亲树洞</h2>
              <span class="th-title-chip">小木虫式清透社区 · 自动脱敏保护</span>
            </div>
            <p class="th-subtitle">真实经历吐槽 · 脱单互助 · 避坑排雷 · 每账号每日限发 ${DAILY_POST_LIMIT} 帖 / 回帖 ${DAILY_REPLY_LIMIT} 条</p>
          </div>
          <div class="th-header-actions">
            <div id="thQuotaPill" class="th-quota-pill" role="status" aria-live="polite"></div>
            <button type="button" id="thOpenComposerBtn" class="th-new-post-btn">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
              <span id="thOpenComposerBtnLabel">写一条树洞</span>
            </button>
          </div>
        </header>

        <div class="th-toolbar" role="region" aria-label="树洞板块与检索筛选">
          <div id="thCategoryPills" class="th-cat-pills" role="tablist" aria-label="树洞板块筛选"></div>
          <div class="th-filter-controls">
            <select id="thCityFilterSelect" class="th-city-select" aria-label="按城市筛选树洞">
              <option value="">全部城市</option>
              ${QUICK_CITIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("")}
              <option value="全国">全国 / 其他</option>
            </select>

            <div id="thSortSeg" class="th-sort-seg" role="group" aria-label="帖子排序方式">
              <button type="button" class="th-sort-btn active" data-th-sort="latest">最新</button>
              <button type="button" class="th-sort-btn" data-th-sort="hot">最热</button>
              <button type="button" class="th-sort-btn" data-th-sort="replies" title="按最多回复排序">热议</button>
            </div>

            <div class="th-search-wrap">
              <span class="th-search-icon" aria-hidden="true">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="11" cy="11" r="7" />
                  <line x1="20" y1="20" x2="16.4" y2="16.4" />
                </svg>
              </span>
              <input type="search" id="thKeywordInput" class="th-search-input" placeholder="搜标题 / 经历关键词…" autocomplete="off" />
            </div>
          </div>
          <div id="thIntroFiltersBar" class="th-intro-filters hidden" role="region" aria-label="自荐卡条件筛选">
            <span class="th-intro-filters-label">自荐快筛</span>
            <select id="thIntroFilterGenderSelect" class="th-city-select th-intro-filter-select" aria-label="按性别筛选自荐卡">
              <option value="">全部性别</option>
              <option value="M">男生</option>
              <option value="F">女生</option>
            </select>
            <select id="thIntroFilterEduSelect" class="th-city-select th-intro-filter-select" aria-label="按学历筛选自荐卡">
              <option value="">全部学历</option>
              <option value="bachelor_plus">本科及以上</option>
              <option value="master_plus">硕士及以上</option>
            </select>
          </div>
        </div>

        <div class="th-layout">
          <div class="th-main-col">
            <input type="file" id="thPendingRescanFileInput" class="th-hidden-file-input" accept="image/jpeg,image/png,image/webp" />
            <div id="thFeedContainer" class="th-feed" aria-live="polite"></div>
            <div id="thLoadMoreWrap" class="th-load-more-wrap hidden">
              <button type="button" id="thLoadMoreBtn" class="th-load-more-btn">加载更多树洞帖</button>
            </div>
          </div>

          <aside class="th-side-col" aria-label="树洞社区侧栏">
            <div class="th-side-card" id="thSideQuotaCard"></div>
            <div class="th-side-card th-patrol-card" id="thSidePatrolCard" aria-live="polite"></div>
            <div class="th-side-card">
              <h3 class="th-side-title">
                <span>板块速览</span>
                <span id="thTotalPostsMini" class="tabular" style="font-size:12px;color:var(--muted);font-weight:500;">0 帖</span>
              </h3>
              <div id="thSideCatStats" class="th-side-stat-list"></div>
            </div>
            <div class="th-side-card">
              <h3 class="th-side-title">树洞清朗公约</h3>
              <ul class="th-pact-list">
                <li><strong>温柔匿名</strong>：默认使用随机风物马甲展示，不公开真实账号隐私。</li>
                <li><strong>自动脱敏</strong>：正文与回帖中的手机号、微信号、QQ 与涉诉外链会自动脱敏保护。</li>
                <li><strong>AI 图审与清朗巡查</strong>：个人图片须强制经 AI 视觉扫描审核且自动抹除 EXIF，站点启用每日自动规则巡检清理违规广告、刷屏与失效图片。</li>
                <li><strong>每日额度</strong>：每账号每日限发 ${DAILY_POST_LIMIT} 帖、回帖 ${DAILY_REPLY_LIMIT} 条、图审 ${DAILY_IMAGE_SCAN_LIMIT} 次（北京时间 0 点重置），删帖不返还当日已用额度。</li>
                <li><strong>自荐卡时效与自治</strong>：自荐卡默认 7/14 天自动到期下架并物理清除、收到多位用户举报自动暂停展示、支持作者随时一键物理销毁。</li>
                <li><strong>理性排雷</strong>：鼓励分享真实防骗与相亲经验，严禁人肉挂人与人身攻击。</li>
              </ul>
            </div>
          </aside>
        </div>
      </div>
    `;
    bindPanelEvents(panel);
  }

  ensureModalsMounted();
}

function ensureModalsMounted() {
  if (!document.getElementById("treeholeComposerModal")) {
    const composerWrap = document.createElement("div");
    composerWrap.id = "treeholeComposerModal";
    composerWrap.className = "modal-backdrop hidden";
    composerWrap.setAttribute("role", "dialog");
    composerWrap.setAttribute("aria-modal", "true");
    composerWrap.setAttribute("aria-labelledby", "thComposerTitle");
    composerWrap.innerHTML = `
      <div class="modal-panel th-modal-panel">
        <div class="modal-header">
          <div>
            <h2 id="thComposerTitle" class="modal-title">写一条相亲树洞</h2>
            <p id="thComposerQuotaSub" class="modal-sub">匿名马甲发布 · 自动隐藏微信号与手机号 · 每日限发 ${DAILY_POST_LIMIT} 帖</p>
          </div>
          <button type="button" id="thCloseComposerBtn" class="icon-btn" aria-label="关闭发帖弹窗">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <form id="thComposerForm" class="modal-body" novalidate>
          <div class="th-form-group">
            <div class="th-field-head">
              <span class="th-field-label">选择板块</span>
              <span id="thComposerCatHint" class="th-char-counter">真实相亲经历与槽点吐露</span>
            </div>
            <div id="thComposerCats" class="th-compose-cats" role="radiogroup" aria-label="选择帖子板块">
              ${TREEHOLE_CATEGORIES.filter((c) => c.key !== "all")
                .map(
                  (c) =>
                    `<button type="button" class="th-compose-cat-btn ${c.key === "rant" ? "active" : ""}" data-compose-cat="${escapeHtml(c.key)}">${escapeHtml(c.zh)}</button>`
                )
                .join("")}
            </div>
          </div>

          <div class="th-two-inputs">
            <div class="th-form-group">
              <label class="th-field-label" for="thComposeCityInput">所在城市</label>
              <input type="text" id="thComposeCityInput" class="th-input" maxlength="16" placeholder="如：杭州 / 全国" value="杭州" />
              <div id="thQuickCityRow" class="th-quick-cities">
                ${["杭州", "上海", "北京", "深圳", "广州", "成都", "全国"]
                  .map((ct) => `<button type="button" class="th-quick-city-chip" data-quick-city="${escapeHtml(ct)}">${escapeHtml(ct)}</button>`)
                  .join("")}
              </div>
            </div>

            <div class="th-form-group">
              <div class="th-field-head">
                <label class="th-field-label" for="thComposeAliasInput">匿名马甲</label>
                <span id="thAliasCounter" class="th-char-counter">0 / ${MAX_ALIAS_LEN}</span>
              </div>
              <div class="th-alias-row">
                <input type="text" id="thComposeAliasInput" class="th-input" maxlength="${MAX_ALIAS_LEN}" placeholder="输入温柔匿名马甲" />
                <button type="button" id="thRandomAliasBtn" class="th-dice-btn" title="结合所选城市随机换一个温柔匿名马甲">
                  <span aria-hidden="true">🎲</span>
                  <span>换个马甲</span>
                </button>
              </div>
            </div>
          </div>

          <div class="th-form-group">
            <div class="th-field-head">
              <label class="th-field-label" for="thComposeTitleInput">帖子标题</label>
              <span id="thTitleCounter" class="th-char-counter">0 / ${MAX_TITLE_LEN}</span>
            </div>
            <input type="text" id="thComposeTitleInput" class="th-input" maxlength="${MAX_TITLE_LEN}" placeholder="一句话概括你的经历、困惑或避坑提醒（4–60 字）" required />
          </div>

          <section id="thIntroComposerBox" class="th-intro-composer-box hidden" aria-label="结构化脱敏自荐卡表单">
            <div class="th-intro-composer-head">
              <div>
                <span class="th-intro-composer-badge">结构化脱敏自荐卡</span>
                <span class="th-intro-composer-sub">严禁联系方式 / 外链 / 商业婚介引流，系统将自动脱敏</span>
              </div>
              <span class="th-intro-composer-ttl-tag">自动到期物理清除</span>
            </div>

            <div class="th-intro-guide-note" role="note">
              默认建议纯文字脱敏发布；如配图将自动抹除 EXIF 并走本人 AI 图审（禁二维码/联系方式/他人照片）。
            </div>

            <div class="th-intro-form-grid">
              <div class="th-form-group">
                <label class="th-field-label" for="thIntroComposeGenderSelect">性别 <span class="th-req-mark">*</span></label>
                <select id="thIntroComposeGenderSelect" class="th-input th-intro-select">
                  <option value="">请选择性别</option>
                  <option value="M">男生</option>
                  <option value="F">女生</option>
                </select>
              </div>

              <div class="th-form-group">
                <label class="th-field-label" for="thIntroComposeBirthYearInput">出生年份 <span class="th-req-mark">*</span></label>
                <input type="number" id="thIntroComposeBirthYearInput" class="th-input tabular" min="${INTRO_MIN_BIRTH_YEAR}" max="${INTRO_MAX_BIRTH_YEAR}" step="1" placeholder="如：1995（${INTRO_MIN_BIRTH_YEAR}–${INTRO_MAX_BIRTH_YEAR}）" />
              </div>

              <div class="th-form-group">
                <label class="th-field-label" for="thIntroComposeHeightInput">身高 (cm) <span class="th-req-mark">*</span></label>
                <input type="number" id="thIntroComposeHeightInput" class="th-input tabular" min="${INTRO_MIN_HEIGHT_CM}" max="${INTRO_MAX_HEIGHT_CM}" step="1" placeholder="如：175（${INTRO_MIN_HEIGHT_CM}–${INTRO_MAX_HEIGHT_CM}）" />
              </div>

              <div class="th-form-group">
                <label class="th-field-label" for="thIntroComposeEduSelect">最高学历 <span class="th-req-mark">*</span></label>
                <select id="thIntroComposeEduSelect" class="th-input th-intro-select">
                  <option value="">请选择学历</option>
                  <option value="college">大专</option>
                  <option value="bachelor">本科</option>
                  <option value="master">硕士</option>
                  <option value="phd">博士</option>
                  <option value="other">其他学历</option>
                </select>
              </div>

              <div class="th-form-group">
                <label class="th-field-label" for="thIntroComposeMaritalSelect">婚姻状况 <span class="th-req-mark">*</span></label>
                <select id="thIntroComposeMaritalSelect" class="th-input th-intro-select">
                  <option value="never_married">未婚</option>
                  <option value="divorced_no_child">离异无孩</option>
                  <option value="divorced_with_child">离异有孩</option>
                  <option value="widowed">丧偶</option>
                </select>
              </div>

              <div class="th-form-group">
                <label class="th-field-label" for="thIntroComposeOccupationInput">行业 / 职业方向 <span class="th-req-mark">*</span></label>
                <input type="text" id="thIntroComposeOccupationInput" class="th-input" maxlength="${INTRO_MAX_OCCUPATION_LEN}" placeholder="如：互联网研发 / 三甲医师（2–30 字）" />
              </div>

              <div class="th-form-group">
                <label class="th-field-label" for="thIntroComposeCityLiveInput">现居城市（选填）</label>
                <input type="text" id="thIntroComposeCityLiveInput" class="th-input" maxlength="${INTRO_MAX_PLACE_LEN}" placeholder="留空将沿用上方所在城市" />
              </div>

              <div class="th-form-group">
                <label class="th-field-label" for="thIntroComposeHometownInput">籍贯（选填）</label>
                <input type="text" id="thIntroComposeHometownInput" class="th-input" maxlength="${INTRO_MAX_PLACE_LEN}" placeholder="如：浙江绍兴" />
              </div>

              <div class="th-form-group">
                <label class="th-field-label" for="thIntroComposeIncomeSelect">年收入区间（选填）</label>
                <select id="thIntroComposeIncomeSelect" class="th-input th-intro-select">
                  <option value="">暂不展示</option>
                  <option value="lt_10w">10W 以下</option>
                  <option value="10w_20w">10W–20W</option>
                  <option value="20w_35w">20W–35W</option>
                  <option value="35w_60w">35W–60W</option>
                  <option value="gt_60w">60W+</option>
                  <option value="confidential">收入保密</option>
                </select>
              </div>

              <div class="th-form-group">
                <label class="th-field-label" for="thIntroComposeHousingCarSelect">房车情况（选填）</label>
                <select id="thIntroComposeHousingCarSelect" class="th-input th-intro-select">
                  <option value="">暂不展示</option>
                  <option value="both">有房有车</option>
                  <option value="house_only">已购房</option>
                  <option value="car_only">已购车</option>
                  <option value="planning">计划购置</option>
                  <option value="renting">租房通勤</option>
                </select>
              </div>

              <div class="th-form-group th-intro-grid-span">
                <label class="th-field-label" for="thIntroComposeTtlSelect">自荐卡有效期 <span class="th-req-mark">*</span></label>
                <select id="thIntroComposeTtlSelect" class="th-input th-intro-select tabular">
                  <option value="14" selected>14 天后自动下架并物理清除（推荐，可续期 2 次）</option>
                  <option value="7">7 天后自动下架并物理清除（可续期 2 次）</option>
                </select>
              </div>
            </div>

            <div class="th-form-group">
              <div class="th-field-head">
                <label class="th-field-label" for="thIntroComposeAboutInput">关于我 <span class="th-req-mark">*</span></label>
                <span id="thIntroAboutCounter" class="th-char-counter">0 / ${INTRO_MAX_TEXT_LEN}</span>
              </div>
              <textarea id="thIntroComposeAboutInput" class="th-textarea th-intro-textarea" maxlength="${INTRO_MAX_TEXT_LEN}" placeholder="介绍一下性格、生活习惯、兴趣爱好与家庭氛围（10–300 字，联系方式将自动脱敏）…"></textarea>
            </div>

            <div class="th-form-group">
              <div class="th-field-head">
                <label class="th-field-label" for="thIntroComposeLookingForInput">期待的 TA <span class="th-req-mark">*</span></label>
                <span id="thIntroLookingForCounter" class="th-char-counter">0 / ${INTRO_MAX_TEXT_LEN}</span>
              </div>
              <textarea id="thIntroComposeLookingForInput" class="th-textarea th-intro-textarea" maxlength="${INTRO_MAX_TEXT_LEN}" placeholder="写下期待的另一半画像、三观契合点与生活节奏（10–300 字，严禁外链与引流信息）…"></textarea>
            </div>

            <label class="th-intro-compliance-box" for="thIntroComplianceAck">
              <input type="checkbox" id="thIntroComplianceAck" />
              <span>我承诺本自荐卡系本人真实脱敏自述，不包含商业婚介、外部链接或他人隐私；知晓卡片按所选 7/14 天到期自动下架并物理清除详情与配图，收到多位用户反馈将自动暂停展示，且支持随时一键物理销毁。</span>
            </label>
          </section>

          <div class="th-form-group">
            <div class="th-field-head">
              <label id="thComposeContentLabel" class="th-field-label" for="thComposeContentInput">正文内容</label>
              <span id="thContentCounter" class="th-char-counter">0 / ${MAX_CONTENT_LEN}</span>
            </div>
            <textarea id="thComposeContentInput" class="th-textarea" maxlength="${MAX_CONTENT_LEN}" placeholder="写下真实经过、双方背景或想请大家支招的具体细节。请勿填写他人真实姓名与联系方式，系统将自动执行隐私脱敏…" required></textarea>
          </div>

          <div class="th-form-group th-upload-section" id="thComposeUploadSection">
            <div class="th-field-head">
              <span class="th-field-label">个人配图（可选，最多 ${MAX_IMAGES_PER_POST} 张）</span>
              <span id="thComposeImgCounter" class="th-char-counter">0 / ${MAX_IMAGES_PER_POST} 张 · 今日图审剩余 ${DAILY_IMAGE_SCAN_LIMIT}/${DAILY_IMAGE_SCAN_LIMIT}</span>
            </div>
            <div class="th-ai-scan-notice" role="note">
              <svg class="th-ai-scan-notice-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <path d="m9 12 2 2 4-4" />
              </svg>
              <div>
                <strong>强制 AI 视觉安全扫描</strong>：严禁色情低俗、暴恐、广告引流、二维码及隐私图。选图将自动剥离 GPS/EXIF 拍摄信息，<strong>上传图片前必须强制调用您本人的从简 AI 进行视觉安全扫描判定可发</strong>（纯文字发帖无需消耗 AI 额度）。
              </div>
            </div>
            <input type="file" id="thComposeImageInput" class="th-hidden-file-input" accept="image/jpeg,image/png,image/webp" multiple />
            <div id="thComposeDropzone" class="th-dropzone" role="button" tabindex="0" aria-label="点击或拖拽上传个人图片（仅支持 JPG/PNG/WebP）">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <path d="m21 15-5-5L5 21" />
              </svg>
              <span>点击选择或拖拽图片到此（仅 JPG / PNG / WebP，自动压缩并抹除 EXIF）</span>
            </div>
            <div id="thComposeImageGrid" class="th-upload-grid hidden"></div>
            <div id="thComposeScanBar" class="th-scan-action-bar hidden"></div>
          </div>

          <div id="thComposeErrorBox" class="th-form-error hidden" role="alert"></div>

          <div class="th-compose-foot">
            <span class="th-privacy-note">系统会自动将手机号、微信号、QQ 等敏感信息替换为脱敏标记，个人图片须先通过 AI 视觉扫描。</span>
            <button type="submit" id="thComposeSubmitBtn" class="th-submit-btn">发布到树洞</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(composerWrap);
    bindComposerEvents(composerWrap);
  }

  if (!document.getElementById("treeholeDetailModal")) {
    const detailWrap = document.createElement("div");
    detailWrap.id = "treeholeDetailModal";
    detailWrap.className = "modal-backdrop hidden";
    detailWrap.setAttribute("role", "dialog");
    detailWrap.setAttribute("aria-modal", "true");
    detailWrap.setAttribute("aria-labelledby", "thDetailModalHeading");
    detailWrap.innerHTML = `
      <div class="modal-panel th-detail-modal-panel">
        <div class="modal-header">
          <div style="min-width:0;">
            <h2 id="thDetailModalHeading" class="modal-title">树洞帖子详情</h2>
            <p id="thDetailModalSub" class="modal-sub">小木虫式清透盖楼 · 理性交流互助</p>
          </div>
          <button type="button" id="thCloseDetailBtn" class="icon-btn" aria-label="关闭帖子详情弹窗">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div id="thDetailScrollArea" class="th-detail-scroll"></div>
        <div id="thReplyDock" class="th-reply-dock">
          <div class="th-reply-dock-top">
            <div class="th-reply-alias-inline">
              <span>回帖马甲：</span>
              <input type="text" id="thReplyAliasInput" class="th-reply-alias-input" maxlength="${MAX_ALIAS_LEN}" placeholder="匿名树洞友" />
              <button type="button" id="thReplyDiceBtn" class="th-reply-dice-mini" title="随机换一个回帖马甲">🎲 换一个</button>
            </div>
            <div class="th-reply-dock-right">
              <div id="thReplyTargetWrap" class="hidden"></div>
              <input type="file" id="thReplyImageInput" class="th-hidden-file-input" accept="image/jpeg,image/png,image/webp" />
              <button type="button" id="thReplyImageBtn" class="th-reply-img-btn" title="回帖最多附 1 张静态图，须经 AI 视觉扫描通过后方可发送">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
                  <circle cx="12" cy="13" r="3" />
                </svg>
                <span>配图（需 AI 扫描）</span>
              </button>
            </div>
          </div>
          <div id="thReplyImagePreviewBar" class="th-reply-img-bar hidden" aria-live="polite"></div>
          <div class="th-reply-input-row">
            <textarea id="thReplyTextarea" class="th-reply-textarea" maxlength="${MAX_REPLY_LEN}" placeholder="温和盖楼支招或共情交流（Ctrl/Cmd + Enter 快捷发送）…"></textarea>
            <button type="button" id="thReplySendBtn" class="th-reply-send-btn">回帖盖楼</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(detailWrap);
    bindDetailEvents(detailWrap);
  }

  if (!document.getElementById("treeholeLightboxModal")) {
    const lbWrap = document.createElement("div");
    lbWrap.id = "treeholeLightboxModal";
    lbWrap.className = "th-lightbox-backdrop hidden";
    lbWrap.setAttribute("role", "dialog");
    lbWrap.setAttribute("aria-modal", "true");
    lbWrap.setAttribute("aria-label", "树洞配图大图预览");
    lbWrap.innerHTML = `
      <div class="th-lightbox-topbar">
        <span id="thLightboxCounter" class="th-lightbox-counter">1 / 1</span>
        <button type="button" id="thLightboxCloseBtn" class="th-lightbox-close" aria-label="关闭大图预览">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="th-lightbox-stage">
        <button type="button" id="thLightboxPrevBtn" class="th-lightbox-nav prev hidden" aria-label="上一张">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        </button>
        <img id="thLightboxImg" class="th-lightbox-img" src="" alt="树洞配图预览" />
        <button type="button" id="thLightboxNextBtn" class="th-lightbox-nav next hidden" aria-label="下一张">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
      </div>
      <div class="th-lightbox-foot">
        <span class="th-lightbox-verified-badge">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            <path d="m9 12 2 2 4-4" />
          </svg>
          <span id="thLightboxSafetyText">已通过 AI 视觉安全扫描</span>
        </span>
        <span id="thLightboxMetaText" class="th-lightbox-meta"></span>
      </div>
    `;
    document.body.appendChild(lbWrap);
    bindLightboxEvents(lbWrap);
  }
}

/* ==================== 界面局部刷新渲染 ==================== */

function renderQuotaAndAuthStatus() {
  const session = getPlatformVisitorSessionSafe();
  const pill = document.getElementById("thQuotaPill");
  const newBtn = document.getElementById("thOpenComposerBtn");
  const newBtnLbl = document.getElementById("thOpenComposerBtnLabel");
  const sideCard = document.getElementById("thSideQuotaCard");
  const composerSub = document.getElementById("thComposerQuotaSub");
  const submitBtn = document.getElementById("thComposeSubmitBtn");

  const {
    limit,
    remaining,
    used,
    replyLimit = DAILY_REPLY_LIMIT,
    replyUsed = 0,
    imageScanLimit = DAILY_IMAGE_SCAN_LIMIT,
    imageScanRemaining = DAILY_IMAGE_SCAN_LIMIT,
    resetHint,
  } = state.quota;
  const isExhausted = session.connected && remaining <= 0;
  const imgGate = getComposerImageGateState();

  if (pill) {
    pill.classList.remove("is-guest", "is-empty");
    if (!session.connected) {
      pill.classList.add("is-guest");
      pill.removeAttribute("data-th-action");
      pill.setAttribute("role", "button");
      pill.setAttribute("tabindex", "0");
      pill.title = "点击一键登录从简账号，解锁发帖、点赞与盖楼";
      pill.innerHTML = `<span class="th-quota-dot" aria-hidden="true"></span><span>免登录自由读帖 · 登录解锁发帖 (每日 ${limit} 帖)</span>`;
    } else {
      const dispName = formatVisitorDisplayName(session.user);
      const { memberCode, maskedSub } = formatVisitorAccountId(session.user);
      pill.setAttribute("role", "button");
      pill.setAttribute("tabindex", "0");
      pill.setAttribute("data-th-action", "open-my-profile");
      pill.title = `当前账号：${dispName}${memberCode ? ` · ID: ${memberCode}` : ""}${maskedSub ? ` (${maskedSub})` : ""}（点击修改昵称）`;
      if (isExhausted) pill.classList.add("is-empty");
      pill.innerHTML = `<span class="th-quota-dot" aria-hidden="true"></span><span><strong>${escapeHtml(dispName)}</strong>${memberCode ? ` · <span class="th-pill-member-code tabular">${escapeHtml(memberCode)}</span>` : ""} · 剩 <strong>${remaining}</strong>/${limit} 帖</span>`;
    }
  }

  if (newBtn && newBtnLbl) {
    if (isExhausted) {
      newBtn.classList.add("is-exhausted");
      newBtnLbl.textContent = `今日 ${limit}/${limit} 帖已用完 · 明日重置`;
    } else {
      newBtn.classList.remove("is-exhausted");
      newBtnLbl.textContent = "写一条树洞";
    }
  }

  if (composerSub) {
    composerSub.textContent = session.connected
      ? `今日发帖额度：剩余 ${remaining} / ${limit} 帖（${resetHint}）· 自动隐藏联系方式`
      : "请先登录从简账号后发布";
  }

  if (submitBtn && !state.composer.submitting) {
    if (isExhausted) {
      submitBtn.disabled = true;
      submitBtn.classList.remove("is-gated");
      submitBtn.textContent = `今日 ${limit}/${limit} 帖已用完 · 明日重置`;
    } else if (imgGate.hasUnverified) {
      submitBtn.disabled = false;
      submitBtn.classList.add("is-gated");
      submitBtn.textContent = imgGate.blocked > 0 ? "请先移除拦截图片" : "需先完成图片 AI 扫描";
    } else if (imgGate.pendingRescanKept > 0) {
      submitBtn.disabled = false;
      submitBtn.classList.remove("is-gated");
      submitBtn.textContent =
        imgGate.approved > 0 ? "发布帖子（含待补审占位）" : "先发纯文字（保留待补审占位）";
    } else {
      submitBtn.disabled = false;
      submitBtn.classList.remove("is-gated");
      submitBtn.textContent = "发布到树洞";
    }
  }

  if (sideCard) {
    if (!session.connected) {
      sideCard.innerHTML = `
        <h3 class="th-side-title">我的树洞通行证</h3>
        <div class="th-side-quota-meter">
          <div style="font-size:12.5px;color:var(--ink-2);line-height:1.55;">
            当前为<strong>访客免登录</strong>浏览模式，可自由阅读全部帖子与盖楼回复。
          </div>
          <button type="button" class="btn btn-outline btn-sm" data-th-action="login" style="width:100%;margin-top:4px;">
            一键登录从简账号 · 解锁互动
          </button>
        </div>
      `;
    } else {
      const displayName = escapeHtml(formatVisitorDisplayName(session.user));
      const { memberCode } = formatVisitorAccountId(session.user);
      const pct = limit > 0 ? Math.max(0, Math.min(100, Math.round((remaining / limit) * 100))) : 0;
      const barHtml =
        limit <= 10
          ? `<div class="th-quota-dots-track" style="grid-template-columns:repeat(${limit},1fr)" aria-hidden="true">${Array.from(
              { length: limit },
              (_, idx) => `<span class="th-quota-seg ${idx < remaining ? "is-available" : ""}"></span>`
            ).join("")}</div>`
          : `<div class="th-quota-progress-track" aria-hidden="true"><span class="th-quota-progress-fill ${remaining <= 0 ? "is-empty" : ""}" style="width:${pct}%"></span></div>`;
      sideCard.innerHTML = `
        <h3 class="th-side-title">
          <span>我的树洞通行证</span>
          <button type="button" class="th-side-edit-nick-btn" data-th-action="open-my-profile" title="打开个人中心修改站内昵称">改昵称</button>
        </h3>
        <div class="th-side-identity-row">
          <strong class="th-side-identity-name">${displayName}</strong>
          ${memberCode ? `<span class="th-side-member-code tabular">ID: ${escapeHtml(memberCode)}</span>` : ""}
        </div>
        <div class="th-side-quota-meter">
          <div class="th-quota-bar-row">
            <span>今日已发 ${used} 帖 · 剩余 <strong>${remaining}</strong> / ${limit} 帖</span>
          </div>
          ${barHtml}
          <div style="font-size:11.5px;color:var(--muted);">回帖 ${replyUsed}/${replyLimit} 条 · 图审剩余 ${imageScanRemaining}/${imageScanLimit} 次 · ${escapeHtml(resetHint)}</div>
        </div>
      `;
    }
  }

  const imgCounter = document.getElementById("thComposeImgCounter");
  if (imgCounter) {
    const maxP = state.quota.maxImagesPerPost || MAX_IMAGES_PER_POST;
    imgCounter.textContent = `${state.composer.images.length} / ${maxP} 张 · 今日图审剩余 ${imageScanRemaining}/${imageScanLimit}`;
  }
}

/* ==================== 侧栏「AI 清朗巡查公示」渲染与静默拉取 ==================== */

function renderPatrolStatusCard() {
  const card = document.getElementById("thSidePatrolCard");
  if (!card) return;
  const patrol = state.patrol;
  const stats = patrol.stats || {};
  const totalRuns = Math.max(0, Number(stats.total_runs) || 0);
  const blockedImages = Math.max(0, Number(stats.blocked_images) || 0);
  const cleanedTotal =
    Math.max(0, Number(stats.cleaned_posts) || 0) + Math.max(0, Number(stats.cleaned_replies) || 0);

  const lastRunRaw =
    patrol.last_run && typeof patrol.last_run === "object"
      ? patrol.last_run.finished_at || patrol.last_run.started_at || ""
      : patrol.last_run || "";
  const lastRunText = lastRunRaw ? formatRelativeTime(lastRunRaw) : patrol.loaded ? "即将执行首轮巡查" : "同步中…";
  const scheduleDesc = String(patrol.schedule_desc || "站点每 24 小时自动规则巡检（广告/刷屏拦截与孤儿图清理）").trim();
  const isEnabled = patrol.enabled !== false;

  const actions = Array.isArray(patrol.recent_actions) ? patrol.recent_actions.slice(0, 3) : [];
  const actionsHtml = actions.length
    ? `
      <div class="th-patrol-actions">
        <div class="th-patrol-actions-head">近期脱敏治理记录</div>
        <ul class="th-patrol-action-list">
          ${actions
            .map((act) => {
              const label = formatViolationLabelZh(act.violation_type, act.violation_label);
              const timeStr = act.created_at ? formatRelativeTime(act.created_at) : "近期";
              const reason = String(act.reason || "命中清朗规则已自动处置").trim();
              const isImgBlock = act.target_type === "image" || act.action === "blocked_upload";
              return `
                <li class="th-patrol-action-item">
                  <div class="th-patrol-action-top">
                    <span class="th-patrol-type-tag ${isImgBlock ? "is-danger" : "is-amber"}">${escapeHtml(label)}</span>
                    <time class="th-patrol-action-time">${escapeHtml(timeStr)}</time>
                  </div>
                  <p class="th-patrol-action-reason">${escapeHtml(reason)}</p>
                </li>
              `;
            })
            .join("")}
        </ul>
      </div>
    `
    : `<div class="th-patrol-clean-box">近期社区清朗，暂未发现广告与不良内容</div>`;

  card.innerHTML = `
    <h3 class="th-side-title">
      <span>社区清朗巡检公示</span>
      <span class="th-patrol-live-pill ${isEnabled ? "" : "is-paused"}">
        <span class="th-patrol-dot" aria-hidden="true"></span>
        <span>${isEnabled ? "规则巡检守护中" : "巡检待启用"}</span>
      </span>
    </h3>
    <div class="th-patrol-meta">
      <div>${escapeHtml(scheduleDesc)}</div>
      <div class="th-patrol-last-run">最近巡查：<strong>${escapeHtml(lastRunText)}</strong></div>
    </div>
    <div class="th-patrol-metrics">
      <div class="th-patrol-metric">
        <span class="th-patrol-metric-val">${totalRuns.toLocaleString("zh-CN")}</span>
        <span class="th-patrol-metric-lbl">累计巡查</span>
      </div>
      <div class="th-patrol-metric">
        <span class="th-patrol-metric-val">${blockedImages.toLocaleString("zh-CN")}</span>
        <span class="th-patrol-metric-lbl">拦截不良图</span>
      </div>
      <div class="th-patrol-metric">
        <span class="th-patrol-metric-val">${cleanedTotal.toLocaleString("zh-CN")}</span>
        <span class="th-patrol-metric-lbl">清理违规</span>
      </div>
    </div>
    ${actionsHtml}
  `;
}

async function syncPatrolStatusSilently() {
  if (state.inFlightPatrolPromise) return state.inFlightPatrolPromise;
  state.patrol.loading = true;
  const task = (async () => {
    try {
      const { ok, data } = await fetchTreeholeJson(`${API_BASE}/patrol/status`);
      if (ok && data && typeof data === "object") {
        state.patrol = {
          loaded: true,
          loading: false,
          enabled: data.enabled !== false,
          schedule_desc: String(data.schedule_desc || "站点每 24 小时自动规则巡检（广告/刷屏拦截与孤儿图清理）"),
          last_run: data.last_run ?? null,
          stats: {
            total_runs: Math.max(0, Number(data.stats?.total_runs) || 0),
            cleaned_posts: Math.max(0, Number(data.stats?.cleaned_posts) || 0),
            cleaned_replies: Math.max(0, Number(data.stats?.cleaned_replies) || 0),
            blocked_images: Math.max(0, Number(data.stats?.blocked_images) || 0),
            approved_images: Math.max(0, Number(data.stats?.approved_images) || 0),
            pending_ai_review: Math.max(0, Number(data.stats?.pending_ai_review) || 0),
          },
          recent_actions: Array.isArray(data.recent_actions) ? data.recent_actions : [],
        };
      } else {
        state.patrol.loaded = true;
        state.patrol.loading = false;
      }
    } catch (_) {
      state.patrol.loaded = true;
      state.patrol.loading = false;
    } finally {
      state.inFlightPatrolPromise = null;
      renderPatrolStatusCard();
    }
  })();
  state.inFlightPatrolPromise = task;
  return task;
}

/* ==================== 发帖/回帖图片门禁渲染与灯箱 ==================== */

function getComposerImageGateState() {
  const list = state.composer.images || [];
  let approved = 0;
  let pending = 0;
  let scanning = 0;
  let blocked = 0;
  let errored = 0;
  let pendingRescanKept = 0;
  let rescanEligible = 0;
  for (const img of list) {
    if (img.status === "approved" && img.uid) {
      approved += 1;
    } else if (img.status === "scanning") {
      scanning += 1;
    } else if (img.status === "blocked") {
      blocked += 1;
    } else if (img.status === "error") {
      if (img.rescanTicket?.pending_uid && img.keepPendingRescan) {
        pendingRescanKept += 1;
      } else {
        errored += 1;
        if (img.rescanTicket?.pending_uid) {
          rescanEligible += 1;
        }
      }
    } else {
      pending += 1;
    }
  }
  // 422 违规图与未处理的 pending/scanning/error 均严格拦截；仅已通过审核的图或用户明确勾选的「非二进制待补审占位」允许提交
  const hasUnverified = list.length > 0 && approved + pendingRescanKept < list.length;
  return {
    total: list.length,
    approved,
    pending,
    scanning,
    blocked,
    errored,
    pendingRescanKept,
    rescanEligible,
    hasUnverified,
  };
}

function renderComposerImagesSection() {
  const dropzone = document.getElementById("thComposeDropzone");
  const grid = document.getElementById("thComposeImageGrid");
  const scanBar = document.getElementById("thComposeScanBar");
  const imgCounter = document.getElementById("thComposeImgCounter");
  const maxP = state.quota.maxImagesPerPost || MAX_IMAGES_PER_POST;
  const list = state.composer.images || [];
  const gate = getComposerImageGateState();

  if (imgCounter) {
    const scanRem = state.quota.imageScanRemaining ?? DAILY_IMAGE_SCAN_LIMIT;
    const scanLim = state.quota.imageScanLimit ?? DAILY_IMAGE_SCAN_LIMIT;
    imgCounter.textContent = `${list.length} / ${maxP} 张 · 今日图审剩余 ${scanRem}/${scanLim}`;
  }

  if (dropzone) {
    dropzone.classList.toggle("hidden", list.length >= maxP);
    dropzone.classList.toggle("is-compact", list.length > 0 && list.length < maxP);
  }

  if (grid) {
    if (!list.length) {
      grid.classList.add("hidden");
      grid.innerHTML = "";
    } else {
      grid.classList.remove("hidden");
      grid.innerHTML = list
        .map((img, idx) => {
          const safeSrc = sanitizeTreeholeImageUrl(img.dataUrl || img.url);
          const metaLine = `${img.width}×${img.height} · ${formatByteSize(img.byteSize)} · 已去 EXIF`;
          let statusHtml = "";
          let cardCls = "is-pending";
          if (img.status === "scanning") {
            cardCls = "is-scanning";
            statusHtml = `<span class="th-img-status-badge is-scanning"><span class="th-mini-spinner" aria-hidden="true"></span>AI 扫描中…</span>`;
          } else if (img.status === "approved" && img.uid) {
            cardCls = "is-approved";
            const modelTag = img.aiModel
              ? `<span class="th-img-model-tag" title="视觉审核模型：${escapeHtml(img.aiModel)}">${escapeHtml(img.aiModel.slice(0, 22))}</span>`
              : "";
            statusHtml = `<span class="th-img-status-badge is-approved">AI 审核通过 ✓</span>${modelTag}`;
          } else if (img.status === "blocked") {
            cardCls = "is-blocked";
            statusHtml = `
              <span class="th-img-status-badge is-blocked">AI 拦截未通过 ✕</span>
              <p class="th-img-reason is-blocked">${escapeHtml(img.aiReason || img.errorMsg || "含违规内容，禁止发布")}</p>
            `;
          } else if (img.status === "error") {
            cardCls = img.keepPendingRescan && img.rescanTicket?.pending_uid ? "is-rescan-kept" : "is-error";
            const ticket = img.rescanTicket;
            const rescanOptHtml = ticket?.pending_uid
              ? `
                <label class="th-rescan-opt-label">
                  <input type="checkbox" data-compose-img-toggle-rescan="${escapeHtml(img.localId)}" ${img.keepPendingRescan ? "checked" : ""} />
                  <span>先发纯文字 + 保留非二进制待补审占位 <code class="tabular">${escapeHtml(ticket.sha256_short || ticket.sha256.slice(0, 12))}</code></span>
                </label>
              `
              : "";
            statusHtml = `
              <span class="th-img-status-badge ${img.keepPendingRescan && ticket?.pending_uid ? "is-pending" : "is-error"}">${img.keepPendingRescan && ticket?.pending_uid ? "待补审占位（发占位不存图）" : "扫描未完成"}</span>
              <p class="th-img-reason is-error">${escapeHtml(img.errorMsg || "暂未完成 AI 视觉扫描，请重试或移除")}</p>
              ${rescanOptHtml}
              <button type="button" class="th-img-card-scan-btn" data-compose-img-scan="${escapeHtml(img.localId)}" ${state.composer.scanningAll ? "disabled" : ""}>重试扫描</button>
            `;
          } else {
            cardCls = "is-pending";
            statusHtml = `
              <div class="th-img-status-row">
                <span class="th-img-status-badge is-pending">待 AI 扫描</span>
                <button type="button" class="th-img-card-scan-btn" data-compose-img-scan="${escapeHtml(img.localId)}" ${state.composer.scanningAll ? "disabled" : ""}>扫描</button>
              </div>
            `;
          }

          return `
            <div class="th-upload-card ${cardCls}" data-local-img-id="${escapeHtml(img.localId)}">
              <div class="th-upload-thumb-wrap">
                ${safeSrc ? `<img class="th-upload-thumb" src="${escapeHtml(safeSrc)}" alt="待上传配图 ${idx + 1}" data-th-lightbox-open="1" data-th-lightbox-group="composer" data-th-lightbox-idx="${idx}" />` : ""}
                <button type="button" class="th-upload-remove-btn" data-compose-img-remove="${escapeHtml(img.localId)}" aria-label="移除第 ${idx + 1} 张图片" title="移除此图片">×</button>
              </div>
              <div class="th-upload-card-body">
                <div class="th-upload-meta-line">${escapeHtml(metaLine)}</div>
                ${statusHtml}
              </div>
            </div>
          `;
        })
        .join("");
    }
  }

  if (scanBar) {
    if (!list.length) {
      scanBar.classList.add("hidden");
      scanBar.innerHTML = "";
    } else {
      scanBar.classList.remove("hidden");
      const needScanCount = gate.pending + gate.errored;
      if (!gate.hasUnverified) {
        if (gate.pendingRescanKept > 0) {
          scanBar.innerHTML = `
            <div class="th-scan-rescan-banner">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>
              <span>${gate.approved > 0 ? `${gate.approved} 张已审通过 · ` : ""}已勾选 ${gate.pendingRescanKept} 个待补审占位：已送交 AI 安全审图；未通过或服务故障时本站数据库不保存图片二进制，仅保留文件指纹（SHA-256）与必要元数据，发布纯文字后可在原帖选回原图一键补审。</span>
            </div>
          `;
        } else {
          scanBar.innerHTML = `
            <div class="th-scan-verified-banner">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>
              <span>全部 ${gate.approved} 张图片已通过 AI 视觉安全扫描，可放心随帖发布</span>
            </div>
          `;
        }
      } else {
        const btnDisabled = state.composer.scanningAll || gate.scanning > 0 || needScanCount === 0;
        const btnText =
          state.composer.scanningAll || gate.scanning > 0
            ? "正在调用您的从简 AI 逐张扫描…"
            : needScanCount > 0
              ? `调用 AI 扫描待审图片（${needScanCount} 张 · 消耗本人额度）`
              : "请先移除被 AI 拦截的图片";
        const hintText =
          gate.blocked > 0
            ? `有 ${gate.blocked} 张图片被 AI 拦截，请点击图片右上角 × 移除后才可发布。`
            : gate.rescanEligible > 0
              ? "图审服务/额度暂不可用，严禁跳过审核放行未审图；可勾选卡片内「保留非二进制待补审占位」先发纯文字，或移除图片。"
              : "点击后将逐张调用您本人的从简 AI 完成视觉安全审核，未全部通过前禁止发布。";
        const keepAllBtnHtml =
          gate.blocked === 0 && gate.rescanEligible > 0 && gate.scanning === 0
            ? `<button type="button" id="thKeepAllRescanBtn" class="th-rescan-quick-btn">勾选全部待补审占位 · 先发纯文字</button>`
            : "";
        scanBar.innerHTML = `
          <button type="button" id="thScanAllImagesBtn" class="th-scan-primary-btn" ${btnDisabled ? "disabled" : ""}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <circle cx="12" cy="11" r="2.5" />
            </svg>
            <span>${escapeHtml(btnText)}</span>
          </button>
          ${keepAllBtnHtml}
          <span class="th-scan-bar-hint">${escapeHtml(hintText)}</span>
        `;
      }
    }
  }

  renderQuotaAndAuthStatus();
}

async function handleComposerFilesSelected(fileList) {
  const reqEpoch = state.authEpoch;
  const reqAccountKey = getTreeholeAccountKey();
  const errBox = document.getElementById("thComposeErrorBox");
  const showErr = (msg) => {
    if (errBox) {
      errBox.textContent = msg;
      errBox.classList.remove("hidden");
    }
  };
  const files = Array.from(fileList || []);
  if (!files.length) return;

  const maxP = state.quota.maxImagesPerPost || MAX_IMAGES_PER_POST;
  const remainSlots = Math.max(0, maxP - state.composer.images.length);
  if (remainSlots <= 0) {
    showErr(`单帖最多上传 ${maxP} 张个人配图，请先移除已有图片再重新选择。`);
    return;
  }

  const picked = files.slice(0, remainSlots);
  if (files.length > remainSlots) {
    notifyToast(`单帖最多附 ${maxP} 张图片，已选取前 ${remainSlots} 张`);
  }

  let firstErr = "";
  for (const file of picked) {
    if (reqEpoch !== state.authEpoch || reqAccountKey !== getTreeholeAccountKey()) {
      return;
    }
    try {
      const processed = await compressAndStripExifImage(file);
      if (reqEpoch !== state.authEpoch || reqAccountKey !== getTreeholeAccountKey()) {
        return;
      }
      state.composer.images.push(processed);
    } catch (err) {
      if (reqEpoch !== state.authEpoch || reqAccountKey !== getTreeholeAccountKey()) {
        return;
      }
      if (!firstErr) firstErr = err?.message || "图片处理失败，请选择 JPG/PNG/WebP 静态图片";
    }
  }

  if (reqEpoch !== state.authEpoch || reqAccountKey !== getTreeholeAccountKey()) {
    return;
  }
  if (firstErr) {
    showErr(firstErr);
  } else if (errBox) {
    errBox.classList.add("hidden");
    errBox.textContent = "";
  }
  renderComposerImagesSection();
}

async function handleScanSingleComposerImage(localId) {
  const item = state.composer.images.find((i) => i.localId === localId);
  if (!item || item.status === "scanning" || item.status === "approved") return;
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    saveComposerDraftToSession();
    triggerGentleLoginPrompt("请先一键登录从简账号，授权使用本人 AI 额度扫描图片");
    return;
  }
  const errBox = document.getElementById("thComposeErrorBox");
  if (errBox) errBox.classList.add("hidden");

  const reqEpoch = state.authEpoch;
  item.status = "scanning";
  renderComposerImagesSection();

  const res = await requestAiVisionScan(item, "post");
  if (reqEpoch !== state.authEpoch || res.stale) return;
  renderComposerImagesSection();

  if (res.ok) {
    notifyToast("图片已通过 AI 视觉安全扫描");
  } else if (res.status === 422) {
    notifyToast("该图片未通过 AI 视觉安全审核，请点击右上角移除");
  } else if (res.status === 401) {
    notifyToast("请重新一键登录从简账号（需含 AI 权限）后再扫描图片");
  } else if (res.status === 402) {
    notifyToast("从简 AI 额度不足，可移除图片仅发纯文字帖");
  }
}

async function handleScanAllComposerImages() {
  if (state.composer.scanningAll) return;
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    saveComposerDraftToSession();
    triggerGentleLoginPrompt("请先一键登录从简账号，授权使用本人 AI 额度扫描图片");
    return;
  }
  const targets = state.composer.images.filter((i) => i.status === "pending" || i.status === "error");
  if (!targets.length) return;

  const errBox = document.getElementById("thComposeErrorBox");
  if (errBox) errBox.classList.add("hidden");

  const reqEpoch = state.authEpoch;
  state.composer.scanningAll = true;
  renderComposerImagesSection();

  let passedCount = 0;
  let blockedCount = 0;
  let stopEarly = false;

  try {
    for (const item of targets) {
      if (reqEpoch !== state.authEpoch) return;
      if (!state.composer.images.some((cur) => cur.localId === item.localId)) continue;
      item.status = "scanning";
      renderComposerImagesSection();

      const res = await requestAiVisionScan(item, "post");
      if (reqEpoch !== state.authEpoch || res.stale) return;
      renderComposerImagesSection();

      if (res.ok) {
        passedCount += 1;
      } else if (res.status === 422) {
        blockedCount += 1;
      } else if (res.status === 401 || res.status === 402 || res.status === 429) {
        stopEarly = true;
        break;
      }
    }
  } finally {
    if (reqEpoch === state.authEpoch) {
      state.composer.scanningAll = false;
      renderComposerImagesSection();
    }
  }

  if (stopEarly) {
    notifyToast("图片 AI 扫描已中断，请查看卡片提示或移除图片后发纯文字帖");
  } else if (blockedCount > 0) {
    notifyToast(`扫描完成：${passedCount} 张通过，${blockedCount} 张被 AI 拦截（请先移除拦截图）`);
  } else if (passedCount > 0) {
    notifyToast(`全部 ${passedCount} 张待审图片已通过 AI 视觉安全扫描`);
  }
}

function renderReplyImageBar(inlineGateWarning = "") {
  const bar = document.getElementById("thReplyImagePreviewBar");
  const imgBtn = document.getElementById("thReplyImageBtn");
  const replyBtn = document.getElementById("thReplySendBtn");
  const img = state.detail.replyImage;

  if (imgBtn) {
    imgBtn.classList.toggle("has-image", Boolean(img));
  }

  if (replyBtn && !state.detail.submittingReply) {
    const gated = Boolean(img && !(img.status === "approved" && img.uid));
    replyBtn.classList.toggle("is-gated", gated);
  }

  if (!bar) return;
  if (!img) {
    bar.classList.add("hidden");
    bar.innerHTML = "";
    return;
  }

  bar.classList.remove("hidden");
  const safeSrc = sanitizeTreeholeImageUrl(img.dataUrl || img.url);
  let badgeHtml = "";
  let descHtml = "";
  let actionBtnHtml = "";
  let barStateCls = "is-pending";

  if (img.status === "scanning") {
    barStateCls = "is-scanning";
    badgeHtml = `<span class="th-img-status-badge is-scanning"><span class="th-mini-spinner" aria-hidden="true"></span>AI 扫描中…</span>`;
    descHtml = `<span class="th-reply-img-desc">正在调用您的从简 AI 进行视觉安全审核…</span>`;
  } else if (img.status === "approved" && img.uid) {
    barStateCls = "is-approved";
    const modelChip = img.aiModel ? `<span class="th-img-model-tag">${escapeHtml(img.aiModel.slice(0, 20))}</span>` : "";
    badgeHtml = `<span class="th-img-status-badge is-approved">AI 审核通过 ✓</span>${modelChip}`;
    descHtml = `<span class="th-reply-img-desc">${escapeHtml(`${img.width}×${img.height} · ${formatByteSize(img.byteSize)} · 已去 EXIF，可随回帖发送`)}</span>`;
  } else if (img.status === "blocked") {
    barStateCls = "is-blocked";
    badgeHtml = `<span class="th-img-status-badge is-blocked">AI 拦截未通过 ✕</span>`;
    descHtml = `<span class="th-reply-img-desc is-blocked">${escapeHtml(img.aiReason || img.errorMsg || "未通过视觉安全审核，禁止随回帖发出，请移除")}</span>`;
  } else if (img.status === "error") {
    barStateCls = "is-error";
    badgeHtml = `<span class="th-img-status-badge is-error">扫描未完成</span>`;
    descHtml = `<span class="th-reply-img-desc is-error">${escapeHtml(img.errorMsg || "暂未完成 AI 扫描，请重试或移除")}</span>`;
    actionBtnHtml = `<button type="button" class="th-reply-img-scan-btn" id="thReplyScanImgBtn">重试扫描</button>`;
  } else {
    barStateCls = "is-pending";
    badgeHtml = `<span class="th-img-status-badge is-pending">待 AI 扫描</span>`;
    descHtml = `<span class="th-reply-img-desc">${escapeHtml(
      inlineGateWarning || `${img.width}×${img.height} · ${formatByteSize(img.byteSize)} · 已去 EXIF（须先通过 AI 扫描）`
    )}</span>`;
    actionBtnHtml = `<button type="button" class="th-reply-img-scan-btn" id="thReplyScanImgBtn">AI 扫描</button>`;
  }

  bar.className = `th-reply-img-bar ${barStateCls}`;
  bar.innerHTML = `
    ${safeSrc ? `<img class="th-reply-img-thumb" src="${escapeHtml(safeSrc)}" alt="回帖待发配图" />` : ""}
    <div class="th-reply-img-info">
      <div class="th-reply-img-badges">${badgeHtml}</div>
      ${descHtml}
    </div>
    <div class="th-reply-img-actions">
      ${actionBtnHtml}
      <button type="button" class="th-reply-img-remove-btn" id="thReplyRemoveImgBtn">移除</button>
    </div>
  `;
}

async function handleReplyFileSelected(fileList) {
  const file = (fileList || [])[0];
  if (!file) return;
  const reqEpoch = state.authEpoch;
  const reqAccountKey = getTreeholeAccountKey();
  const reqDetailSeq = state.detail.openPostSeq;
  const reqPostId = String(state.detail.openPostId || "");
  const reqPostUid = String(state.detail.openPostUid || "");
  try {
    const processed = await compressAndStripExifImage(file);
    if (
      reqEpoch !== state.authEpoch ||
      reqAccountKey !== getTreeholeAccountKey() ||
      state.detail.openPostSeq !== reqDetailSeq ||
      !matchesCurrentDetailPost(reqPostId, reqPostUid)
    ) {
      return;
    }
    state.detail.replyImage = processed;
    renderReplyImageBar();
  } catch (err) {
    if (reqEpoch !== state.authEpoch || reqAccountKey !== getTreeholeAccountKey()) {
      return;
    }
    notifyToast(err?.message || "仅支持 JPG/PNG/WebP 静态图片");
  }
}

async function handleScanReplyImage() {
  const img = state.detail.replyImage;
  if (!img || img.status === "scanning" || img.status === "approved") return;
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    triggerGentleLoginPrompt("请先一键登录从简账号，授权使用本人 AI 额度扫描回帖配图");
    return;
  }

  const reqEpoch = state.authEpoch;
  img.status = "scanning";
  renderReplyImageBar();

  const res = await requestAiVisionScan(img, "reply");
  if (reqEpoch !== state.authEpoch || res.stale) return;
  renderReplyImageBar();

  if (res.ok) {
    notifyToast("回帖配图已通过 AI 视觉安全扫描");
  } else if (res.status === 422) {
    notifyToast("回帖配图未通过 AI 视觉审核，请先移除");
  } else if (res.status === 402) {
    notifyToast("从简 AI 额度不足，可移除配图后发送纯文字回帖");
  }
}

function buildMediaGridHtml(images, variant = "card", groupKey = "") {
  const safeList = (Array.isArray(images) ? images : [])
    .map((img) => {
      const safeUrl = sanitizeTreeholeImageUrl(img?.url || img?.dataUrl);
      return safeUrl ? { ...img, url: safeUrl } : null;
    })
    .filter(Boolean);
  if (!safeList.length) return "";

  const maxShow = variant === "reply" ? 1 : 3;
  const shown = safeList.slice(0, maxShow);
  const count = shown.length;
  const session = getPlatformVisitorSessionSafe();
  const hasServerProtectedImgs = shown.some((img) => isServerTreeholeImageUrl(img.url));

  // 未登录游客：不发裸图 401 请求，展示轻量化登录查看占位卡
  if (!session.connected && hasServerProtectedImgs) {
    return `
      <div class="th-media-guest-wrap is-${escapeHtml(variant)}">
        <button type="button" class="th-media-login-placeholder" data-th-action="login-for-media" aria-label="登录后查看 ${count} 张配图">
          <span class="th-media-lock-icon" aria-hidden="true">🔒</span>
          <span class="th-media-lock-body">
            <span class="th-media-lock-title">登录后查看配图（${count} 张 · 已通过 AI 视觉审核）</span>
            <span class="th-media-lock-sub">为保障拉黑隔离与社区隐私，树洞配图仅对登录用户可见 · 点击一键登录</span>
          </span>
        </button>
      </div>
    `;
  }

  return `
    <div class="th-media-grid is-${escapeHtml(variant)} count-${count}">
      ${shown
        .map((img, idx) => {
          const badgeHtml =
            idx === count - 1
              ? `
                <span class="th-ai-verified-chip" title="已通过 AI 视觉安全扫描${img.ai_model ? `（${escapeHtml(img.ai_model)}）` : ""}">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>
                  <span>AI 视觉已审</span>
                </span>
              `
              : "";
          if (isServerTreeholeImageUrl(img.url)) {
            const cached = authImageBlobCache.get(img.url);
            if (cached && cached.epoch === state.authImageEpoch && cached.status === "ready" && cached.blobUrl) {
              return `
                <button type="button" class="th-media-thumb-btn" data-th-lightbox-open="1" data-th-lightbox-group="${escapeHtml(groupKey)}" data-th-lightbox-idx="${idx}" aria-label="点击放大查看第 ${idx + 1} 张配图（已通过 AI 视觉安全扫描）">
                  <img class="th-media-img" src="${escapeHtml(cached.blobUrl)}" alt="树洞配图 ${idx + 1}" decoding="async" />
                  ${badgeHtml}
                </button>
              `;
            }
            if (cached && cached.epoch === state.authImageEpoch && cached.status === "error") {
              return `
                <div class="th-media-thumb-btn is-unavailable" aria-label="配图暂不可见">
                  <span class="th-media-unavailable">${cached.httpStatus === 401 ? "登录已过期，请重登查看" : "配图暂不可见"}</span>
                </div>
              `;
            }
            return `
              <button type="button" class="th-media-thumb-btn" data-th-lightbox-open="1" data-th-lightbox-group="${escapeHtml(groupKey)}" data-th-lightbox-idx="${idx}" aria-label="点击放大查看第 ${idx + 1} 张配图（已通过 AI 视觉安全扫描）">
                <img class="th-media-img is-loading" data-th-auth-img="${escapeHtml(img.url)}" alt="树洞配图 ${idx + 1}" decoding="async" />
                ${badgeHtml}
              </button>
            `;
          }
          return `
            <button type="button" class="th-media-thumb-btn" data-th-lightbox-open="1" data-th-lightbox-group="${escapeHtml(groupKey)}" data-th-lightbox-idx="${idx}" aria-label="点击放大查看第 ${idx + 1} 张配图（已通过 AI 视觉安全扫描）">
              <img class="th-media-img" src="${escapeHtml(img.url)}" alt="树洞配图 ${idx + 1}" loading="lazy" decoding="async" />
              ${badgeHtml}
            </button>
          `;
        })
        .join("")}
    </div>
  `;
}

function resolveLightboxImagesByGroup(groupKey) {
  const key = String(groupKey || "");
  if (key === "composer") {
    return (state.composer.images || [])
      .map((img) => {
        const url = sanitizeTreeholeImageUrl(img.dataUrl || img.url);
        return url
          ? {
              url,
              ai_verified: img.status === "approved",
              ai_model: img.aiModel || "",
              width: img.width,
              height: img.height,
            }
          : null;
      })
      .filter(Boolean);
  }
  if (key.startsWith("post:")) {
    const pid = key.slice(5);
    const target =
      (state.detail.post && String(state.detail.post.id) === pid && state.detail.post) ||
      state.posts.find((p) => String(p.id) === pid);
    return target?.images || [];
  }
  if (key.startsWith("reply:")) {
    const rid = key.slice(6);
    const target = (state.detail.replies || []).find((r) => String(r.id) === rid);
    return target?.images || [];
  }
  return [];
}

function renderLightbox() {
  const modal = document.getElementById("treeholeLightboxModal");
  if (!modal) return;
  const list = state.lightbox.images || [];
  if (!state.lightbox.open || !list.length) {
    modal.classList.add("hidden");
    return;
  }

  const idx = Math.max(0, Math.min(list.length - 1, state.lightbox.index));
  state.lightbox.index = idx;
  const cur = list[idx];
  const safeUrl = sanitizeTreeholeImageUrl(cur?.url);
  if (!safeUrl) {
    closeLightbox();
    return;
  }

  const imgEl = document.getElementById("thLightboxImg");
  const counterEl = document.getElementById("thLightboxCounter");
  const prevBtn = document.getElementById("thLightboxPrevBtn");
  const nextBtn = document.getElementById("thLightboxNextBtn");
  const safetyEl = document.getElementById("thLightboxSafetyText");
  const metaEl = document.getElementById("thLightboxMetaText");

  if (imgEl) {
    if (isServerTreeholeImageUrl(safeUrl)) {
      const session = getPlatformVisitorSessionSafe();
      if (!session.connected) {
        closeLightbox();
        triggerGentleLoginPrompt("请先一键登录从简账号，即可查看树洞配图");
        return;
      }
      const reqEpoch = state.authImageEpoch;
      const reqSeq = (state.lightbox.reqSeq = (Number(state.lightbox.reqSeq) || 0) + 1);
      if (state.lightbox.activeBlobUrl && state.lightbox.activeBlobUrl.startsWith("blob:")) {
        try { URL.revokeObjectURL(state.lightbox.activeBlobUrl); } catch (_) {}
        state.lightbox.activeBlobUrl = "";
      }
      imgEl.removeAttribute("src");
      fetchAuthenticatedImageBlobUrl(safeUrl, { fresh: true }).then((res) => {
        if (
          !state.lightbox.open ||
          state.lightbox.index !== idx ||
          state.authImageEpoch !== reqEpoch ||
          state.lightbox.reqSeq !== reqSeq
        ) {
          if (res?.transient && res.blobUrl?.startsWith("blob:")) {
            try { URL.revokeObjectURL(res.blobUrl); } catch (_) {}
          }
          return;
        }
        if (res.ok && res.blobUrl) {
          state.lightbox.activeBlobUrl = res.transient ? res.blobUrl : "";
          imgEl.src = res.blobUrl;
        } else {
          notifyToast(res.status === 401 ? "登录已过期，请重新登录后查看配图" : "该配图暂不可见", true);
          closeLightbox();
        }
      });
    } else {
      imgEl.src = safeUrl;
    }
  }
  if (counterEl) counterEl.textContent = `${idx + 1} / ${list.length}`;
  if (prevBtn) prevBtn.classList.toggle("hidden", list.length <= 1);
  if (nextBtn) nextBtn.classList.toggle("hidden", list.length <= 1);
  if (safetyEl) {
    safetyEl.textContent = cur.ai_verified === false ? "待 AI 视觉安全扫描（本地预览）" : "已通过 AI 视觉安全扫描";
  }
  if (metaEl) {
    const parts = [];
    if (cur.ai_model) parts.push(`审核模型：${cur.ai_model}`);
    if (cur.width && cur.height) parts.push(`${cur.width}×${cur.height}`);
    metaEl.textContent = parts.join(" · ");
  }

  modal.classList.remove("hidden");
}

function openLightboxByGroup(groupKey, startIdx = 0) {
  const imgs = resolveLightboxImagesByGroup(groupKey);
  if (!imgs.length) return;
  if (state.lightbox?.activeBlobUrl && state.lightbox.activeBlobUrl.startsWith("blob:")) {
    try { URL.revokeObjectURL(state.lightbox.activeBlobUrl); } catch (_) {}
  }
  state.lightbox = {
    open: true,
    images: imgs,
    index: Math.max(0, Math.min(imgs.length - 1, Number(startIdx) || 0)),
    reqSeq: Number(state.lightbox?.reqSeq) || 0,
    activeBlobUrl: "",
  };
  renderLightbox();
}

function closeLightbox() {
  state.lightbox.open = false;
  state.lightbox.reqSeq = (Number(state.lightbox.reqSeq) || 0) + 1;
  if (state.lightbox.activeBlobUrl && state.lightbox.activeBlobUrl.startsWith("blob:")) {
    try { URL.revokeObjectURL(state.lightbox.activeBlobUrl); } catch (_) {}
    state.lightbox.activeBlobUrl = "";
  }
  const modal = document.getElementById("treeholeLightboxModal");
  const imgEl = document.getElementById("thLightboxImg");
  if (modal) modal.classList.add("hidden");
  if (imgEl) imgEl.removeAttribute("src");
}

function stepLightbox(delta) {
  const len = state.lightbox.images.length;
  if (!state.lightbox.open || len <= 1) return;
  state.lightbox.index = (state.lightbox.index + delta + len) % len;
  renderLightbox();
}

function bindLightboxEvents(modal) {
  modal.addEventListener("click", (e) => {
    if (e.target === modal || e.target.classList.contains("th-lightbox-stage") || e.target.closest("#thLightboxCloseBtn")) {
      closeLightbox();
      return;
    }
    if (e.target.closest("#thLightboxPrevBtn")) {
      stepLightbox(-1);
      return;
    }
    if (e.target.closest("#thLightboxNextBtn")) {
      stepLightbox(1);
    }
  });
}

function renderCategoryPillsAndStats() {
  const pillsWrap = document.getElementById("thCategoryPills");
  const sideStats = document.getElementById("thSideCatStats");
  const totalMini = document.getElementById("thTotalPostsMini");

  if (totalMini) {
    totalMini.textContent = `${state.totalCount.toLocaleString("zh-CN")} 帖`;
  }

  if (pillsWrap) {
    pillsWrap.innerHTML = TREEHOLE_CATEGORIES.map((cat) => {
      const isAct = state.filter.category === cat.key;
      const cnt =
        cat.key === "all"
          ? state.totalCount
          : state.categoryCounts[cat.key] ?? null;
      const cntHtml =
        cnt !== null && cnt !== undefined && cnt > 0
          ? `<span class="th-cat-cnt">${Number(cnt).toLocaleString("zh-CN")}</span>`
          : "";
      return `
        <button type="button" class="th-cat-btn ${isAct ? "active" : ""}" data-th-cat="${escapeHtml(cat.key)}" role="tab" aria-selected="${isAct ? "true" : "false"}">
          <span>${escapeHtml(cat.zh)}</span>${cntHtml}
        </button>
      `;
    }).join("");
  }

  if (sideStats) {
    sideStats.innerHTML = TREEHOLE_CATEGORIES.map((cat) => {
      const isAct = state.filter.category === cat.key;
      const cnt =
        cat.key === "all"
          ? state.totalCount
          : state.categoryCounts[cat.key] ?? null;
      return `
        <button type="button" class="th-side-stat-btn ${isAct ? "active" : ""}" data-th-cat="${escapeHtml(cat.key)}">
          <span>${escapeHtml(cat.zh)} · <small style="color:var(--muted);font-weight:400;">${escapeHtml(cat.desc.slice(0, 10))}</small></span>
          <span class="tabular" style="font-size:12px;color:var(--muted);">${cnt !== null && cnt !== undefined ? cnt : "—"}</span>
        </button>
      `;
    }).join("");
  }
}

function buildPendingRescansHtml(post) {
  const list = Array.isArray(post?.pending_rescans) ? post.pending_rescans : [];
  if (!list.length) return "";
  return `
    <div class="th-pending-rescan-list" aria-label="仅作者本人可见的待补审图片占位">
      ${list
        .map((pr) => {
          const ui = state.rescanUi[pr.pending_uid] || {};
          const hint = getPendingRescanHint(pr.pending_uid);
          const metaParts = [
            pr.width && pr.height ? `${pr.width}×${pr.height}` : "",
            pr.byte_size ? formatByteSize(pr.byte_size) : "",
            hint?.filename ? `原文件：${hint.filename}` : "",
          ].filter(Boolean);
          const shaShort = pr.sha256_short || String(pr.sha256 || "").slice(0, 12);
          return `
            <div class="th-pending-rescan-card" data-pending-uid="${escapeHtml(pr.pending_uid)}">
              <div class="th-pending-rescan-main">
                <div class="th-pending-rescan-head">
                  <span class="th-pending-rescan-badge">待补审图片占位 · 仅本人可见</span>
                  ${shaShort ? `<code class="th-pending-rescan-sha tabular">SHA-256: ${escapeHtml(shaShort)}…</code>` : ""}
                </div>
                <div class="th-pending-rescan-meta">
                  ${metaParts.length ? `${escapeHtml(metaParts.join(" · "))} · ` : ""}已送交 AI 安全审图；未通过或服务故障时本站数据库不保存图片二进制，仅保留文件指纹（SHA-256）与必要元数据，选回同一原图通过 AI 补审后将自动公开挂图。
                </div>
                ${ui.error ? `<div class="th-pending-rescan-err" role="alert">${escapeHtml(ui.error)}</div>` : ""}
              </div>
              <button
                type="button"
                class="th-rescan-trigger-btn"
                data-th-rescan-uid="${escapeHtml(pr.pending_uid)}"
                data-th-rescan-post-id="${escapeHtml(post.id)}"
                ${ui.busy ? "disabled" : ""}
              >${ui.busy ? "AI 补审中…" : "选回原图一键补审"}</button>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function buildIntroCardHtml(post, { isDetail = false } = {}) {
  if (!post || post.category !== "intro" || !post.intro_card) return "";
  const card = post.intro_card;
  const ttlInfo = getIntroTtlInfo(post.expires_at);
  const genderLabel = INTRO_GENDER_LABELS[card.gender] || "";
  const eduLabel = INTRO_EDU_LABELS[card.education] || "";
  const maritalLabel = INTRO_MARITAL_LABELS[card.marital_status] || "";
  const cityLabel = String(card.city_live || post.city || "").trim();
  const occupationLabel = String(card.occupation_area || "").trim();
  const hometownLabel = String(card.hometown || "").trim();
  const incomeLabel = INTRO_INCOME_LABELS[card.income_band] || "";
  const housingCarLabel = INTRO_HOUSING_CAR_LABELS[card.housing_car] || "";

  const coreChips = [];
  if (genderLabel) {
    coreChips.push(
      `<span class="th-intro-chip is-gender ${card.gender === "M" ? "is-male" : "is-female"}">${escapeHtml(genderLabel)}</span>`
    );
  }
  if (card.birth_year > 0) {
    coreChips.push(`<span class="th-intro-chip tabular">${escapeHtml(`${card.birth_year}年`)}</span>`);
  }
  if (card.height_cm > 0) {
    coreChips.push(`<span class="th-intro-chip tabular">${escapeHtml(`${card.height_cm}cm`)}</span>`);
  }
  if (eduLabel) {
    coreChips.push(`<span class="th-intro-chip">${escapeHtml(eduLabel)}</span>`);
  }
  if (maritalLabel) {
    coreChips.push(`<span class="th-intro-chip">${escapeHtml(maritalLabel)}</span>`);
  }
  if (cityLabel && cityLabel !== "全国") {
    coreChips.push(`<span class="th-intro-chip">${escapeHtml(`现居 ${cityLabel}`)}</span>`);
  }
  if (occupationLabel) {
    coreChips.push(`<span class="th-intro-chip is-occupation">${escapeHtml(occupationLabel)}</span>`);
  }

  const metaChips = [];
  if (hometownLabel) {
    metaChips.push(`<span class="th-intro-meta-chip">籍贯 ${escapeHtml(hometownLabel)}</span>`);
  }
  if (incomeLabel) {
    metaChips.push(`<span class="th-intro-meta-chip tabular">${escapeHtml(incomeLabel)}</span>`);
  }
  if (housingCarLabel) {
    metaChips.push(`<span class="th-intro-meta-chip">${escapeHtml(housingCarLabel)}</span>`);
  }

  const aboutHtml = card.about_me
    ? `
      <div class="th-intro-section">
        <span class="th-intro-section-k">关于我</span>
        <p class="th-intro-section-v">${isDetail ? formatSafeMultilineHtml(card.about_me) : escapeHtml(card.about_me)}</p>
      </div>
    `
    : "";
  const lookingForHtml = card.looking_for
    ? `
      <div class="th-intro-section">
        <span class="th-intro-section-k">期待的 TA</span>
        <p class="th-intro-section-v">${isDetail ? formatSafeMultilineHtml(card.looking_for) : escapeHtml(card.looking_for)}</p>
      </div>
    `
    : "";

  return `
    <div class="th-intro-card ${isDetail ? "is-detail" : ""}" aria-label="脱敏结构化自荐卡">
      <div class="th-intro-card-head">
        <div class="th-intro-card-head-left">
          <span class="th-intro-card-label">自荐卡</span>
          <span class="th-intro-disclaimer-tag">脱敏自述 · 未实名核验</span>
        </div>
        ${
          ttlInfo
            ? `<span class="th-intro-ttl-badge tabular ${ttlInfo.expiring ? "is-expiring" : ""}">${escapeHtml(ttlInfo.text)}</span>`
            : ""
        }
      </div>
      ${coreChips.length ? `<div class="th-intro-chips">${coreChips.join("")}</div>` : ""}
      ${metaChips.length ? `<div class="th-intro-meta-chips">${metaChips.join("")}</div>` : ""}
      ${aboutHtml || lookingForHtml ? `<div class="th-intro-sections">${aboutHtml}${lookingForHtml}</div>` : ""}
    </div>
  `;
}

function buildPostCardHtml(post) {
  const catMeta = getCategoryMeta(post.category);
  const plainPreview = post.content.replace(/\s+/g, " ").trim();
  const introCardHtml = buildIntroCardHtml(post, { isDetail: false });
  const aboutFlat = post.intro_card ? String(post.intro_card.about_me || "").replace(/\s+/g, " ").trim() : "";
  const showExcerpt = !introCardHtml || (Boolean(plainPreview) && plainPreview !== aboutFlat);
  const mediaHtml = buildMediaGridHtml(post.images, "card", `post:${post.id}`);
  const pendingRescanHtml = buildPendingRescansHtml(post);

  return `
    <article class="th-post-card ${post.is_pinned ? "is-pinned" : ""}" data-th-post-id="${escapeHtml(post.id)}" tabindex="0" role="button" aria-label="阅读帖子：${escapeHtml(post.title)}">
      <div class="th-post-meta-top">
        <div class="th-post-badges">
          ${post.is_pinned ? `<span class="th-pin-badge">置顶</span>` : ""}
          <span class="th-cat-badge ${escapeHtml(catMeta.badgeCls)}">${escapeHtml(catMeta.zh)}</span>
          ${post.city ? `<span class="th-city-pill">${escapeHtml(post.city)}</span>` : ""}
        </div>
        <div class="th-post-author-line">
          <span class="th-author-alias">${escapeHtml(post.alias)}</span>
          ${post.is_mine ? `<span class="th-mine-tag">我的</span>` : ""}
          <span aria-hidden="true">·</span>
          <time class="th-post-time">${escapeHtml(formatRelativeTime(post.created_at))}</time>
        </div>
      </div>

      <h3 class="th-post-title">${escapeHtml(post.title)}</h3>
      ${introCardHtml}
      ${showExcerpt && plainPreview ? `<p class="th-post-excerpt">${escapeHtml(plainPreview)}</p>` : ""}
      ${mediaHtml}
      ${pendingRescanHtml}

      <div class="th-post-foot">
        <div class="th-foot-left">
          <span class="th-redacted-badge" title="${post.pii_redacted ? "已自动隐藏文本中的联系方式" : "树洞全站启用隐私自动脱敏保护"}">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
            <span>${post.pii_redacted ? "已脱敏保护" : "隐私脱敏保护"}</span>
          </span>
        </div>

        <div class="th-foot-stats">
          <button type="button" class="th-like-btn ${post.viewer_liked ? "is-liked" : ""}" data-th-like-id="${escapeHtml(post.id)}" aria-pressed="${post.viewer_liked ? "true" : "false"}" title="${post.viewer_liked ? "取消点赞" : "共情点赞"}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="${post.viewer_liked ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
            </svg>
            <span>${post.likes_count}</span>
          </button>

          <span class="th-stat-item" title="盖楼回复数">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            <span>${post.replies_count}</span>
          </span>

          <span class="th-stat-item" title="浏览次数">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            <span>${post.views_count}</span>
          </span>
        </div>
      </div>
    </article>
  `;
}

function renderFeedList() {
  const container = document.getElementById("thFeedContainer");
  const loadMoreWrap = document.getElementById("thLoadMoreWrap");
  const loadMoreBtn = document.getElementById("thLoadMoreBtn");
  if (!container) return;

  if (state.loading && !state.posts.length) {
    container.innerHTML = `
      <div class="th-empty-box" role="status">
        <span class="shard-spinner" aria-hidden="true"></span>
        <h3>正在载入相亲树洞最新动态…</h3>
        <p>真实经历吐槽 · 择偶互助支招 · 杀猪盘与高价红娘避坑排雷</p>
      </div>
    `;
    if (loadMoreWrap) loadMoreWrap.classList.add("hidden");
    return;
  }

  if (state.errorMsg && !state.posts.length) {
    container.innerHTML = `
      <div class="th-empty-box">
        <h3>树洞列表暂时未能载入</h3>
        <p>${escapeHtml(state.errorMsg)}</p>
        <button type="button" class="btn btn-outline btn-sm" data-th-action="retry-feed" style="margin-top:6px;">重新加载</button>
      </div>
    `;
    if (loadMoreWrap) loadMoreWrap.classList.add("hidden");
    return;
  }

  if (!state.posts.length) {
    const hasFilter =
      state.filter.category !== "all" ||
      Boolean(state.filter.city) ||
      Boolean(state.filter.q) ||
      Boolean(state.filter.introGender) ||
      Boolean(state.filter.introEdu);
    container.innerHTML = `
      <div class="th-empty-box">
        <h3>${hasFilter ? "当前筛选条件下暂无树洞帖" : "相亲树洞等你写下第一条真实故事"}</h3>
        <p>${hasFilter ? "可以切换全部板块、清空城市或关键词筛选，看看其他虫友的分享。" : "用温柔匿名马甲吐槽奇葩相亲经历、请大家帮忙参谋择偶，或分享避坑排雷经验。"}</p>
        <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;justify-content:center;">
          ${hasFilter ? `<button type="button" class="btn btn-outline btn-sm" data-th-action="reset-filters">重置筛选条件</button>` : ""}
          <button type="button" class="btn btn-primary btn-sm" data-th-action="open-composer">写一条树洞</button>
        </div>
      </div>
    `;
    if (loadMoreWrap) loadMoreWrap.classList.add("hidden");
    return;
  }

  container.innerHTML = state.posts.map((p) => buildPostCardHtml(p)).join("");
  hydrateAuthenticatedTreeholeImages(container);

  if (loadMoreWrap && loadMoreBtn) {
    if (state.hasMore) {
      loadMoreWrap.classList.remove("hidden");
      loadMoreBtn.disabled = state.loadingMore;
      loadMoreBtn.textContent = state.loadingMore ? "正在加载…" : "加载更多树洞帖";
    } else {
      loadMoreWrap.classList.add("hidden");
    }
  }
}

function renderDetailModalContent() {
  const scrollArea = document.getElementById("thDetailScrollArea");
  const subEl = document.getElementById("thDetailModalSub");
  const targetWrap = document.getElementById("thReplyTargetWrap");
  const replyBtn = document.getElementById("thReplySendBtn");
  const replyDock = document.getElementById("thReplyDock");
  if (!scrollArea) return;

  if (state.detail.loading && !state.detail.post) {
    if (replyDock) replyDock.classList.remove("hidden");
    scrollArea.innerHTML = `
      <div class="th-empty-box" style="border:none;padding:32px 12px;">
        <span class="shard-spinner" aria-hidden="true"></span>
        <p>正在展开原帖与盖楼回复…</p>
      </div>
    `;
    return;
  }

  const post = state.detail.post;
  if (!post) {
    if (replyDock) replyDock.classList.add("hidden");
    scrollArea.innerHTML = `
      <div class="th-empty-box" style="border:none;">
        <h3>该树洞帖不存在或已被楼主删除</h3>
      </div>
    `;
    return;
  }

  const postStatus = String(post.status || "published").trim() || "published";
  const isPublished = postStatus === "published";
  if (replyDock) {
    replyDock.classList.toggle("hidden", !isPublished);
  }

  const catMeta = getCategoryMeta(post.category);
  if (subEl) {
    subEl.textContent = `${catMeta.zh}板块 · ${post.city || "全国"} · ${post.views_count} 次浏览 · ${post.replies_count} 条盖楼`;
  }

  let statusBannerHtml = "";
  if (postStatus === "auto_hidden") {
    statusBannerHtml = `
      <div class="th-intro-status-banner is-warn" role="status">
        该帖因收到多位用户反馈已被系统暂时隐藏，仅本人可见，可一键物理删除。
      </div>
    `;
  } else if (postStatus === "expired") {
    statusBannerHtml = `
      <div class="th-intro-status-banner is-muted" role="status">
        该自荐卡已到期自动下线并物理清空详情与配图。
      </div>
    `;
  }

  const replies = state.detail.replies || [];
  const repliesHtml = replies.length
    ? replies
        .map((rep, idx) => {
          const floorNum = rep.floor || idx + 1;
          const replyPrefix = rep.reply_to_floor
            ? `<span class="th-reply-to-tag">回复 ${escapeHtml(rep.reply_to_floor)}F</span>`
            : "";
          const repMediaHtml = buildMediaGridHtml(rep.images, "reply", `reply:${rep.id}`);
          const repTargetUid = rep.reply_uid || String(rep.id || "");
          return `
            <div class="th-reply-item" data-floor="${escapeHtml(floorNum)}">
              <div class="th-reply-head">
                <div class="th-reply-meta">
                  <span class="th-floor-badge">${escapeHtml(floorNum)}F</span>
                  <span class="th-reply-alias">${escapeHtml(rep.alias)}</span>
                  ${rep.is_op ? `<span class="th-op-badge">楼主</span>` : ""}
                  <span class="th-reply-time">${escapeHtml(formatRelativeTime(rep.created_at))}</span>
                  ${rep.pii_redacted ? `<span class="th-redacted-badge">已脱敏</span>` : ""}
                </div>
                <div class="th-reply-actions">
                  ${
                    !rep.is_mine && repTargetUid
                      ? `<button type="button" class="th-safety-action-btn" data-reply-safety="report" data-reply-uid="${escapeHtml(repTargetUid)}" data-reply-alias="${escapeHtml(rep.alias)}">举报</button><button type="button" class="th-safety-action-btn is-block" data-reply-safety="block" data-reply-uid="${escapeHtml(repTargetUid)}" data-reply-alias="${escapeHtml(rep.alias)}">拉黑</button>`
                      : ""
                  }
                  <button type="button" class="th-reply-floor-btn" data-reply-floor="${escapeHtml(floorNum)}" data-reply-alias="${escapeHtml(rep.alias)}">
                    回复此层
                  </button>
                </div>
              </div>
              <div class="th-reply-body">${replyPrefix}${formatSafeMultilineHtml(rep.content)}</div>
              ${repMediaHtml}
            </div>
          `;
        })
        .join("")
    : `<div style="padding:20px 12px;text-align:center;color:var(--muted);font-size:13px;background:#F8FAFC;border-radius:10px;">沙发虚位以待，快来盖 1F 支一招吧～</div>`;

  const isIntroPost = post.category === "intro";
  const introCardHtml = buildIntroCardHtml(post, { isDetail: true });
  const ttlInfo = isIntroPost ? getIntroTtlInfo(post.expires_at) : null;
  const maxRenewCount = Math.max(1, Number(post.max_renew_count || 2) || 2);
  const remainingRenews = Math.max(0, maxRenewCount - Number(post.renew_count || 0));
  const canRenewIntro =
    Boolean(post.is_mine && isIntroPost && isPublished && remainingRenews > 0 && (!ttlInfo || !ttlInfo.expired));
  const showPoolCta = Boolean(!post.is_mine && isIntroPost && isPublished);

  const aboutTrim = post.intro_card ? String(post.intro_card.about_me || "").trim() : "";
  const contentTrim = String(post.content || "").trim();
  const detailBodyHtml =
    postStatus === "expired" && !contentTrim
      ? ""
      : introCardHtml
        ? contentTrim && contentTrim !== aboutTrim
          ? `<div class="th-detail-body th-intro-extra-body"><div class="th-intro-extra-label">补充说明</div>${formatSafeMultilineHtml(contentTrim)}</div>`
          : ""
        : `<div class="th-detail-body">${formatSafeMultilineHtml(post.content)}</div>`;

  const deleteConfirmPrompt = isIntroPost
    ? "确认一键物理销毁此自荐卡？销毁后正文、自荐详情与配图将立即彻底清空且不可恢复，且<strong>不返还今日已用发帖额度</strong>。"
    : "确认删除此帖？删除后不可恢复，且<strong>不返还今日已用发帖额度</strong>。";

  const deleteControlHtml = post.is_mine
    ? state.detail.confirmingDelete
      ? `
        <div class="th-delete-confirm-bar" role="alert">
          <span>${deleteConfirmPrompt}</span>
          <div class="th-delete-confirm-btns">
            <button type="button" class="th-btn-confirm-del" data-detail-action="confirm-delete" ${state.detail.deleting ? "disabled" : ""}>
              ${state.detail.deleting ? "销毁中…" : isIntroPost ? "确认物理销毁" : "确认删除"}
            </button>
            <button type="button" class="th-btn-cancel-del" data-detail-action="cancel-delete" ${state.detail.deleting ? "disabled" : ""}>取消</button>
          </div>
        </div>
      `
      : `<button type="button" class="th-delete-trigger-btn" data-detail-action="ask-delete">${isIntroPost ? "一键物理销毁" : "删除此帖"}</button>`
    : "";

  const renewControlHtml = canRenewIntro
    ? `<button type="button" class="th-intro-renew-btn tabular" data-detail-action="renew-intro" ${state.detail.renewing ? "disabled" : ""}>${state.detail.renewing ? "续期中…" : `续期 14 天（剩余 ${remainingRenews} 次）`}</button>`
    : "";

  const poolCtaHtml = showPoolCta
    ? `<button type="button" class="th-intro-pool-cta" data-detail-action="jump-pool">邀约去同城相亲池</button>`
    : "";

  scrollArea.innerHTML = `
    <article class="th-detail-op">
      ${statusBannerHtml}
      <div class="th-post-badges">
        ${post.is_pinned ? `<span class="th-pin-badge">置顶</span>` : ""}
        <span class="th-cat-badge ${escapeHtml(catMeta.badgeCls)}">${escapeHtml(catMeta.zh)}</span>
        <span class="th-city-pill">${escapeHtml(post.city)}</span>
        ${post.pii_redacted ? `<span class="th-redacted-badge">已脱敏保护</span>` : ""}
      </div>

      <h3 class="th-detail-title">${escapeHtml(post.title)}</h3>

      <div class="th-detail-author-bar">
        <div class="th-detail-author-left">
          <strong style="color:var(--ink);font-weight:600;">${escapeHtml(post.alias)}</strong>
          <span class="th-op-badge">楼主</span>
          ${post.is_mine ? `<span class="th-mine-tag">本人发布</span>` : ""}
          <span>·</span>
          <time>${escapeHtml(formatRelativeTime(post.created_at))}</time>
        </div>
        <span class="tabular">${post.views_count} 浏览</span>
      </div>

      ${introCardHtml}
      ${detailBodyHtml}
      ${buildMediaGridHtml(post.images, "detail", `post:${post.id}`)}
      ${buildPendingRescansHtml(post)}

      <div class="th-detail-actions-row">
        ${
          isPublished
            ? `
          <button type="button" class="th-detail-like-btn ${post.viewer_liked ? "is-liked" : ""}" data-detail-action="toggle-like" aria-pressed="${post.viewer_liked ? "true" : "false"}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="${post.viewer_liked ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
            </svg>
            <span>${post.viewer_liked ? "已赞同" : "赞同共情"} · ${post.likes_count}</span>
          </button>
        `
            : ""
        }
        ${poolCtaHtml}
        ${
          !post.is_mine && isPublished
            ? `
          <div class="th-detail-safety-actions">
            <button type="button" class="th-safety-action-btn" data-detail-action="report-post">举报</button>
            <button type="button" class="th-safety-action-btn is-block" data-detail-action="block-post">拉黑</button>
          </div>
        `
            : ""
        }
        ${
          post.is_mine
            ? `
          <div class="th-detail-owner-actions">
            ${renewControlHtml}
            ${!state.detail.confirmingDelete ? deleteControlHtml : ""}
          </div>
        `
            : ""
        }
      </div>
      ${post.is_mine && state.detail.confirmingDelete ? deleteControlHtml : ""}
    </article>

    ${
      isPublished
        ? `
      <section class="th-replies-section" aria-label="盖楼回复区">
        <div class="th-replies-head">
          <span>全部盖楼回复（${replies.length}）</span>
          <span style="font-size:11.5px;color:var(--muted);font-weight:400;">按楼层顺序排列 · 自动脱敏 · 每日限回 ${state.quota.replyLimit || DAILY_REPLY_LIMIT} 条</span>
        </div>
        <div id="thReplyListContainer" class="th-reply-list">
          ${repliesHtml}
        </div>
      </section>
    `
        : ""
    }
  `;
  hydrateAuthenticatedTreeholeImages(scrollArea);

  if (targetWrap) {
    if (state.detail.replyToFloor) {
      targetWrap.classList.remove("hidden");
      targetWrap.innerHTML = `
        <span class="th-reply-target-chip">
          <span>回复 ${escapeHtml(state.detail.replyToFloor)}F ${escapeHtml(state.detail.replyToAlias)}</span>
          <button type="button" class="th-reply-target-clear" id="thClearReplyTargetBtn" aria-label="取消指定楼层">×</button>
        </span>
      `;
    } else {
      targetWrap.classList.add("hidden");
      targetWrap.innerHTML = "";
    }
  }

  if (replyBtn) {
    replyBtn.disabled = state.detail.submittingReply;
    replyBtn.textContent = state.detail.submittingReply ? "发送中…" : "回帖盖楼";
  }
  renderReplyImageBar();
}

/* ==================== API 业务动作 ==================== */

async function syncQuotaSilently() {
  const reqEpoch = state.authEpoch;
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    state.quota = {
      limit: DAILY_POST_LIMIT,
      used: 0,
      remaining: DAILY_POST_LIMIT,
      replyLimit: DAILY_REPLY_LIMIT,
      replyUsed: 0,
      replyRemaining: DAILY_REPLY_LIMIT,
      imageScanLimit: DAILY_IMAGE_SCAN_LIMIT,
      imageScanUsed: 0,
      imageScanRemaining: DAILY_IMAGE_SCAN_LIMIT,
      maxImagesPerPost: MAX_IMAGES_PER_POST,
      maxImagesPerReply: MAX_IMAGES_PER_REPLY,
      resetHint: "北京时间 0 点重置",
      loaded: false,
    };
    renderQuotaAndAuthStatus();
    return;
  }
  try {
    const { ok, data } = await fetchTreeholeJson(`${API_BASE}/quota`);
    if (reqEpoch !== state.authEpoch) return;
    if (ok && data) {
      const q = normalizeQuota(data.quota || data.daily_quota || data);
      if (q) {
        state.quota = q;
        renderQuotaAndAuthStatus();
      }
    }
  } catch (_) {}
}

export async function loadTreeholeFeed(opts = {}) {
  ensureTreeholeDomMounted();

  if (opts.category !== undefined) {
    const nextCat = opts.category || "all";
    if (nextCat !== "intro" && state.filter.category === "intro") {
      state.filter.introGender = "";
      state.filter.introEdu = "";
    }
    state.filter.category = nextCat;
  }
  if (opts.city !== undefined) {
    state.filter.city = String(opts.city || "").trim();
  }
  if (opts.sort !== undefined) {
    state.filter.sort = opts.sort || "latest";
  }
  if (opts.q !== undefined || opts.keyword !== undefined) {
    state.filter.q = String(opts.q ?? opts.keyword ?? "").trim();
  }
  if (opts.introGender !== undefined) {
    state.filter.introGender = String(opts.introGender || "").trim();
  }
  if (opts.introEdu !== undefined) {
    state.filter.introEdu = String(opts.introEdu || "").trim();
  }

  const isAppend = Boolean(opts.append);
  const limit = Number(opts.limit) || DEFAULT_PAGE_SIZE;
  const page = isAppend ? state.page + 1 : 1;
  const offset = (page - 1) * limit;

  const params = new URLSearchParams();
  if (state.filter.category && state.filter.category !== "all") {
    params.set("category", getWireCategoryForServer(state.filter.category));
  }
  if (state.filter.city) {
    params.set("city", state.filter.city);
  }
  if (state.filter.sort) {
    params.set("sort", state.filter.sort);
  }
  if (state.filter.q) {
    params.set("q", state.filter.q);
    params.set("keyword", state.filter.q);
  }
  if (state.filter.category === "intro") {
    if (state.filter.introGender) {
      params.set("intro_gender", state.filter.introGender);
    }
    if (state.filter.introEdu) {
      params.set("intro_edu", state.filter.introEdu);
    }
  }
  params.set("page", String(page));
  params.set("limit", String(limit));
  params.set("offset", String(offset));

  const reqEpoch = state.authEpoch;
  const queryKey = `${reqEpoch}|${isAppend ? "1" : "0"}|${params.toString()}`;
  // M9: 同世代同查询的在途列表请求做 Promise 合并，严禁跨账号复用
  if (state.inFlightFeedPromise && state.inFlightFeedKey === queryKey) {
    return state.inFlightFeedPromise;
  }

  if (!isAppend) {
    state.page = 1;
    state.loading = true;
    state.errorMsg = "";
    renderFeedList();
    // 并行静默拉取 AI 清朗巡查公示数据，绝不阻塞主信息流
    syncPatrolStatusSilently();
  } else {
    state.loadingMore = true;
    renderFeedList();
  }

  renderCategoryPillsAndStats();
  syncToolbarInputsFromState();

  const runFetch = async () => {
    try {
      let resp = await fetchTreeholeJson(`${API_BASE}/posts?${params.toString()}`);
      if (reqEpoch !== state.authEpoch) {
        return { ok: false, stale: true, posts: state.posts, total: state.totalCount };
      }
      if (resp.status === 404) {
        resp = await fetchTreeholeJson(`${API_BASE}/feed?${params.toString()}`);
      }

      // 若后端 category 使用中文枚举且首次按英文 slug 过滤返回 400 或空，自动尝试中文板块名对齐
      if (
        reqEpoch === state.authEpoch &&
        state.filter.category !== "all" &&
        !state.serverCategoryWireMap[state.filter.category] &&
        resp.status === 400
      ) {
        const zhName = getCategoryMeta(state.filter.category).zh;
        params.set("category", zhName);
        const retryResp = await fetchTreeholeJson(`${API_BASE}/posts?${params.toString()}`);
        if (reqEpoch !== state.authEpoch) {
          return { ok: false, stale: true, posts: state.posts, total: state.totalCount };
        }
        if (retryResp.ok) {
          state.serverCategoryWireMap[state.filter.category] = zhName;
          resp = retryResp;
        }
      }

      if (reqEpoch !== state.authEpoch) {
        return { ok: false, stale: true, posts: state.posts, total: state.totalCount };
      }

      if (!resp.ok || !resp.data) {
        throw new Error(resp.data?.error || resp.data?.message || `加载树洞失败 (HTTP ${resp.status})`);
      }

      const data = resp.data;
      const rawList = Array.isArray(data.posts)
        ? data.posts
        : Array.isArray(data.items)
          ? data.items
          : Array.isArray(data.list)
            ? data.list
            : [];
      const normalized = rawList.map((item) => normalizePost(item)).filter(Boolean);

      if (isAppend) {
        const existingIds = new Set(state.posts.map((p) => String(p.id)));
        for (const p of normalized) {
          if (!existingIds.has(String(p.id))) {
            state.posts.push(p);
          }
        }
        state.page = page;
      } else {
        state.posts = normalized;
        state.page = 1;
      }

      const rawTotal = data.total ?? data.total_count ?? data.count;
      const computedTotal =
        rawTotal !== undefined && rawTotal !== null
          ? Math.max(Number(rawTotal) || 0, state.posts.length)
          : state.posts.length;

      // 当处于「全部」无筛选视图时，更新全局总帖数角标
      const isUnfiltered =
        state.filter.category === "all" && !state.filter.city && !state.filter.q;
      if (isUnfiltered || state.totalCount === 0) {
        state.totalCount = computedTotal;
        if (typeof state.deps.onCountChange === "function") {
          state.deps.onCountChange(state.totalCount);
        }
      }

      const rawCatCounts = data.category_counts || data.categoryCounts || data.stats?.categories;
      if (rawCatCounts && typeof rawCatCounts === "object") {
        const nextCounts = {};
        for (const [k, v] of Object.entries(rawCatCounts)) {
          if (String(k).trim().toLowerCase() === "all") continue;
          const ck = normalizeCategoryKey(k);
          nextCounts[ck] = (nextCounts[ck] || 0) + (Number(v) || 0);
        }
        state.categoryCounts = nextCounts;
      } else if (isUnfiltered && !Object.keys(state.categoryCounts).length) {
        const localCounts = {};
        for (const p of state.posts) {
          localCounts[p.category] = (localCounts[p.category] || 0) + 1;
        }
        state.categoryCounts = localCounts;
      }

      const incomingQuota = normalizeQuota(data.my_quota || data.quota || data.daily_quota || data.user_quota);
      if (incomingQuota) {
        state.quota = incomingQuota;
      } else if (getPlatformVisitorSessionSafe().connected && !state.quota.loaded) {
        syncQuotaSilently();
      }

      state.hasMore =
        data.has_more !== undefined
          ? Boolean(data.has_more)
          : normalized.length >= limit && state.posts.length < computedTotal;

      state.errorMsg = "";
      if (state.hasMore === undefined) {
        state.hasMore = false;
      }
      state.loadedOnce = true;
      return { ok: true, posts: state.posts, total: state.totalCount, quota: state.quota };
    } catch (err) {
      if (reqEpoch !== state.authEpoch) {
        return { ok: false, stale: true, posts: state.posts, total: state.totalCount };
      }
      state.errorMsg = err?.message || "网络繁忙，请稍后重试";
      if (!opts.silent) {
        notifyToast(state.errorMsg);
      }
      return { ok: false, error: state.errorMsg, posts: state.posts, total: state.totalCount };
    } finally {
      if (state.inFlightFeedKey === queryKey) {
        state.inFlightFeedPromise = null;
        state.inFlightFeedKey = "";
      }
      if (reqEpoch === state.authEpoch) {
        state.loading = false;
        state.loadingMore = false;
        renderQuotaAndAuthStatus();
        renderCategoryPillsAndStats();
        renderFeedList();
      }
    }
  };

  state.inFlightFeedKey = queryKey;
  state.inFlightFeedPromise = runFetch();
  return state.inFlightFeedPromise;
}

function syncToolbarInputsFromState() {
  const citySel = document.getElementById("thCityFilterSelect");
  if (citySel && citySel.value !== state.filter.city) {
    citySel.value = state.filter.city;
  }
  const kwInput = document.getElementById("thKeywordInput");
  if (kwInput && document.activeElement !== kwInput && kwInput.value !== state.filter.q) {
    kwInput.value = state.filter.q;
  }
  const sortBtns = document.querySelectorAll("#thSortSeg .th-sort-btn");
  sortBtns.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.thSort === state.filter.sort);
  });
  const introBar = document.getElementById("thIntroFiltersBar");
  if (introBar) {
    introBar.classList.toggle("hidden", state.filter.category !== "intro");
  }
  const introGenderSel = document.getElementById("thIntroFilterGenderSelect");
  if (introGenderSel && introGenderSel.value !== state.filter.introGender) {
    introGenderSel.value = state.filter.introGender;
  }
  const introEduSel = document.getElementById("thIntroFilterEduSelect");
  if (introEduSel && introEduSel.value !== state.filter.introEdu) {
    introEduSel.value = state.filter.introEdu;
  }
}

function matchesCurrentDetailPost(idOrUid, altUid = "") {
  const keys = [idOrUid, altUid]
    .map((v) => String(v ?? "").trim())
    .filter(Boolean);
  if (!keys.length) return false;
  const curKeys = [
    state.detail.openPostId,
    state.detail.openPostUid,
    state.detail.post?.id,
    state.detail.post?.post_uid,
  ]
    .map((v) => String(v ?? "").trim())
    .filter(Boolean);
  return keys.some((k) => curKeys.includes(k));
}

async function openPostDetailModal(postId) {
  ensureTreeholeDomMounted();
  const modal = document.getElementById("treeholeDetailModal");
  if (!modal || !postId) return;

  const targetKey = String(postId).trim();
  const cached =
    state.posts.find(
      (p) => String(p.id) === targetKey || (p.post_uid && String(p.post_uid) === targetKey)
    ) || null;
  const reqSeq = (state.detail.openPostSeq = (Number(state.detail.openPostSeq) || 0) + 1);
  state.detail.openPostId = cached ? cached.id : targetKey;
  state.detail.openPostUid = cached?.post_uid || (/^thp_/i.test(targetKey) ? targetKey : "");
  state.detail.post = cached ? { ...cached } : null;
  state.detail.replies = [];
  state.detail.loading = true;
  state.detail.submittingReply = false;
  state.detail.confirmingDelete = false;
  state.detail.deleting = false;
  state.detail.renewing = false;
  state.detail.replyToFloor = null;
  state.detail.replyToAlias = "";
  state.detail.replyImage = null;
  const replyFileEl = document.getElementById("thReplyImageInput");
  if (replyFileEl) replyFileEl.value = "";

  const replyAliasInput = document.getElementById("thReplyAliasInput");
  if (replyAliasInput && !replyAliasInput.value.trim()) {
    const saved = safeGetLocalAlias() || generateRandomAlias(cached?.city || "");
    replyAliasInput.value = saved;
  }

  modal.classList.remove("hidden");
  renderDetailModalContent();
  trackTreeholeEvent("treehole_view_post", { post_id: targetKey });

  const reqEpoch = state.authEpoch;

  try {
    const { ok, status, data } = await fetchTreeholeJson(`${API_BASE}/posts/${encodeURIComponent(targetKey)}`);
    if (reqEpoch !== state.authEpoch || state.detail.openPostSeq !== reqSeq) {
      return;
    }
    if (!ok || !data) {
      if (status === 404) {
        state.detail.post = null;
      }
      return;
    }
    const rawPost = data.post || data.item || data;
    const normPost = normalizePost(rawPost);
    if (normPost && normPost.id !== "") {
      state.detail.openPostId = normPost.id;
      state.detail.openPostUid = normPost.post_uid || state.detail.openPostUid || "";
      state.detail.post = normPost;
      // 同步回写列表中的浏览数、点赞数、回复数
      const idx = state.posts.findIndex(
        (p) => String(p.id) === String(normPost.id) || (normPost.post_uid && p.post_uid === normPost.post_uid)
      );
      if (idx !== -1) {
        if (normPost.status !== "published") {
          state.posts.splice(idx, 1);
        } else {
          state.posts[idx] = { ...state.posts[idx], ...normPost };
        }
        renderFeedList();
      }
    }
    const rawReplies = Array.isArray(data.replies)
      ? data.replies
      : Array.isArray(rawPost?.replies)
        ? rawPost.replies
        : Array.isArray(data.comments)
          ? data.comments
          : [];
    state.detail.replies = rawReplies.map((r, i) => normalizeReply(r, i)).filter(Boolean);
  } catch (_) {
  } finally {
    if (reqEpoch === state.authEpoch && state.detail.openPostSeq === reqSeq) {
      state.detail.loading = false;
      renderDetailModalContent();
    }
  }
}

function closeDetailModal() {
  const modal = document.getElementById("treeholeDetailModal");
  if (modal) modal.classList.add("hidden");
  state.detail.openPostSeq = (Number(state.detail.openPostSeq) || 0) + 1;
  state.detail.openPostId = null;
  state.detail.openPostUid = "";
  state.detail.submittingReply = false;
  state.detail.confirmingDelete = false;
  state.detail.deleting = false;
  state.detail.renewing = false;
  state.detail.replyToFloor = null;
  state.detail.replyToAlias = "";
  state.detail.replyImage = null;
  const replyFileEl = document.getElementById("thReplyImageInput");
  if (replyFileEl) replyFileEl.value = "";
  const replyBtn = document.getElementById("thReplySendBtn");
  if (replyBtn) {
    replyBtn.disabled = false;
    replyBtn.textContent = "回帖盖楼";
  }
  renderReplyImageBar();
}

function closeComposerModal() {
  const modal = document.getElementById("treeholeComposerModal");
  if (modal) modal.classList.add("hidden");
}

export function openTreeholeComposer(options = {}) {
  ensureTreeholeDomMounted();
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    triggerGentleLoginPrompt(`请先一键登录从简账号，即可匿名发布相亲树洞（每日限 ${DAILY_POST_LIMIT} 帖）`);
    return;
  }

  const modal = document.getElementById("treeholeComposerModal");
  if (!modal) return;

  if (options.category && options.category !== "all") {
    state.composer.category = normalizeCategoryKey(options.category);
  } else if (state.filter.category && state.filter.category !== "all") {
    state.composer.category = state.filter.category;
  }

  const restoredDraft = consumeComposerDraftFromSession();
  if (restoredDraft) {
    if (restoredDraft.category) state.composer.category = normalizeCategoryKey(restoredDraft.category);
    const titleEl = document.getElementById("thComposeTitleInput");
    const contentEl = document.getElementById("thComposeContentInput");
    if (titleEl && restoredDraft.title && !titleEl.value.trim()) titleEl.value = restoredDraft.title;
    if (contentEl && restoredDraft.content && !contentEl.value.trim()) contentEl.value = restoredDraft.content;
    if (restoredDraft.intro && typeof restoredDraft.intro === "object") {
      const setIfEmpty = (id, val) => {
        const el = document.getElementById(id);
        if (el && val && !String(el.value || "").trim()) el.value = String(val);
      };
      setIfEmpty("thIntroComposeGenderSelect", restoredDraft.intro.gender);
      setIfEmpty("thIntroComposeBirthYearInput", restoredDraft.intro.birth_year);
      setIfEmpty("thIntroComposeHeightInput", restoredDraft.intro.height_cm);
      setIfEmpty("thIntroComposeEduSelect", restoredDraft.intro.education);
      setIfEmpty("thIntroComposeMaritalSelect", restoredDraft.intro.marital_status);
      setIfEmpty("thIntroComposeOccupationInput", restoredDraft.intro.occupation_area);
      setIfEmpty("thIntroComposeCityLiveInput", restoredDraft.intro.city_live);
      setIfEmpty("thIntroComposeHometownInput", restoredDraft.intro.hometown);
      setIfEmpty("thIntroComposeIncomeSelect", restoredDraft.intro.income_band);
      setIfEmpty("thIntroComposeHousingCarSelect", restoredDraft.intro.housing_car);
      if (restoredDraft.intro.ttl_days === "7" || restoredDraft.intro.ttl_days === "14") {
        const ttlEl = document.getElementById("thIntroComposeTtlSelect");
        if (ttlEl) ttlEl.value = restoredDraft.intro.ttl_days;
      }
      setIfEmpty("thIntroComposeAboutInput", restoredDraft.intro.about_me);
      setIfEmpty("thIntroComposeLookingForInput", restoredDraft.intro.looking_for);
    }
  }

  const cityInput = document.getElementById("thComposeCityInput");
  if (cityInput) {
    const targetCity = restoredDraft?.city || options.city || state.filter.city || cityInput.value || "杭州";
    cityInput.value = targetCity;
    syncQuickCityHighlight(targetCity);
  }

  const aliasInput = document.getElementById("thComposeAliasInput");
  if (aliasInput) {
    if (restoredDraft?.alias) {
      aliasInput.value = restoredDraft.alias;
    } else if (!aliasInput.value.trim()) {
      const saved = safeGetLocalAlias() || generateRandomAlias(cityInput?.value || "杭州");
      aliasInput.value = saved;
    }
    updateComposerCounters();
  }

  syncComposerCategoryUI();
  const errBox = document.getElementById("thComposeErrorBox");
  if (errBox) {
    errBox.classList.add("hidden");
    errBox.textContent = "";
  }

  renderComposerImagesSection();
  renderQuotaAndAuthStatus();
  modal.classList.remove("hidden");
  trackTreeholeEvent("treehole_open_composer", { remaining: state.quota.remaining });

  setTimeout(() => {
    document.getElementById("thComposeTitleInput")?.focus();
  }, 40);
}

async function handleToggleLike(postId) {
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    triggerGentleLoginPrompt("请先登录从简账号，即可为树洞帖点赞共情");
    return;
  }

  const listIdx = state.posts.findIndex((p) => String(p.id) === String(postId));
  const detailMatch = state.detail.post && String(state.detail.post.id) === String(postId);
  const target = detailMatch ? state.detail.post : listIdx !== -1 ? state.posts[listIdx] : null;
  if (!target) return;

  const prevLiked = Boolean(target.viewer_liked);
  const prevCount = Number(target.likes_count) || 0;
  const nextLiked = !prevLiked;
  const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));

  // 乐观更新 UI
  if (listIdx !== -1) {
    state.posts[listIdx].viewer_liked = nextLiked;
    state.posts[listIdx].likes_count = nextCount;
    renderFeedList();
  }
  if (detailMatch) {
    state.detail.post.viewer_liked = nextLiked;
    state.detail.post.likes_count = nextCount;
    renderDetailModalContent();
  }

  const reqEpoch = state.authEpoch;
  const reqAccountKey = getTreeholeAccountKey();
  const isSameAuth = () => reqEpoch === state.authEpoch && reqAccountKey === getTreeholeAccountKey();
  const reqHeaders = Object.freeze(
    buildAuthHeaders({ "Content-Type": "application/json", Accept: "application/json" })
  );

  try {
    let resp = await fetchTreeholeJson(`${API_BASE}/posts/${encodeURIComponent(postId)}/like`, {
      method: "POST",
      body: {},
      headers: reqHeaders,
    });
    if (!isSameAuth()) return;
    if (resp.status === 404) {
      resp = await fetchTreeholeJson(`${API_BASE}/like`, {
        method: "POST",
        body: { post_id: postId },
        headers: reqHeaders,
      });
      if (!isSameAuth()) return;
    }
    if (!resp.ok) {
      if (resp.status === 401) {
        throw new Error("登录凭证已过期，请重新登录从简账号");
      }
      throw new Error(resp.data?.error || resp.data?.message || "点赞操作未成功");
    }

    const serverLiked =
      resp.data?.liked ?? resp.data?.viewer_liked ?? resp.data?.post?.viewer_liked ?? nextLiked;
    const serverCount =
      resp.data?.likes_count ?? resp.data?.like_count ?? resp.data?.post?.likes_count ?? nextCount;

    if (listIdx !== -1 && state.posts[listIdx] && String(state.posts[listIdx].id) === String(postId)) {
      state.posts[listIdx].viewer_liked = Boolean(serverLiked);
      state.posts[listIdx].likes_count = Math.max(0, Number(serverCount) || 0);
      renderFeedList();
    }
    if (detailMatch && state.detail.post && String(state.detail.post.id) === String(postId)) {
      state.detail.post.viewer_liked = Boolean(serverLiked);
      state.detail.post.likes_count = Math.max(0, Number(serverCount) || 0);
      renderDetailModalContent();
    }
  } catch (err) {
    if (!isSameAuth()) return;
    // 失败回滚乐观更新
    if (listIdx !== -1 && state.posts[listIdx] && String(state.posts[listIdx].id) === String(postId)) {
      state.posts[listIdx].viewer_liked = prevLiked;
      state.posts[listIdx].likes_count = prevCount;
      renderFeedList();
    }
    if (detailMatch && state.detail.post && String(state.detail.post.id) === String(postId)) {
      state.detail.post.viewer_liked = prevLiked;
      state.detail.post.likes_count = prevCount;
      renderDetailModalContent();
    }
    notifyToast(err?.message || "点赞同步失败，请稍后重试");
  }
}

async function handleSubmitNewPost(e) {
  e.preventDefault();
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    triggerGentleLoginPrompt("请先登录从简账号后再发布树洞");
    return;
  }

  const errBox = document.getElementById("thComposeErrorBox");
  const showFormError = (msg) => {
    if (errBox) {
      errBox.textContent = msg;
      errBox.classList.remove("hidden");
    }
  };

  if (state.quota.remaining <= 0) {
    showFormError(`今日 ${state.quota.limit}/${state.quota.limit} 帖额度已用完，北京时间 0 点重置。`);
    return;
  }

  const cityVal = String(document.getElementById("thComposeCityInput")?.value || "全国").trim() || "全国";
  const aliasInput = document.getElementById("thComposeAliasInput");
  const aliasVal = (String(aliasInput?.value || "").trim() || generateRandomAlias(cityVal)).slice(0, MAX_ALIAS_LEN);
  const titleVal = String(document.getElementById("thComposeTitleInput")?.value || "").trim();
  const contentVal = String(document.getElementById("thComposeContentInput")?.value || "").trim();
  const isIntroCategory = state.composer.category === "intro";

  if (titleVal.length < 4) {
    showFormError("标题请至少填写 4 个字，方便其他虫友看懂主题。");
    document.getElementById("thComposeTitleInput")?.focus();
    return;
  }

  let introCardPayload = null;
  let introTtlDays = 14;
  let effectiveContentVal = contentVal;

  if (isIntroCategory) {
    const genderVal = String(document.getElementById("thIntroComposeGenderSelect")?.value || "").trim();
    const birthYearRaw = String(document.getElementById("thIntroComposeBirthYearInput")?.value || "").trim();
    const birthYearNum = Number(birthYearRaw);
    const heightRaw = String(document.getElementById("thIntroComposeHeightInput")?.value || "").trim();
    const heightNum = Number(heightRaw);
    const eduVal = String(document.getElementById("thIntroComposeEduSelect")?.value || "").trim();
    const maritalVal = String(document.getElementById("thIntroComposeMaritalSelect")?.value || "").trim();
    const occupationVal = String(document.getElementById("thIntroComposeOccupationInput")?.value || "").trim();
    const cityLiveVal = String(document.getElementById("thIntroComposeCityLiveInput")?.value || "").trim();
    const hometownVal = String(document.getElementById("thIntroComposeHometownInput")?.value || "").trim();
    const incomeVal = String(document.getElementById("thIntroComposeIncomeSelect")?.value || "").trim();
    const housingCarVal = String(document.getElementById("thIntroComposeHousingCarSelect")?.value || "").trim();
    const ttlNum = Number(document.getElementById("thIntroComposeTtlSelect")?.value || "14");
    const aboutVal = String(document.getElementById("thIntroComposeAboutInput")?.value || "").trim();
    const lookingForVal = String(document.getElementById("thIntroComposeLookingForInput")?.value || "").trim();
    const complianceAckEl = document.getElementById("thIntroComplianceAck");

    if (!["M", "F"].includes(genderVal)) {
      showFormError("请选择自荐卡性别（男生 / 女生）。");
      document.getElementById("thIntroComposeGenderSelect")?.focus();
      return;
    }
    if (!Number.isInteger(birthYearNum) || birthYearNum < INTRO_MIN_BIRTH_YEAR || birthYearNum > INTRO_MAX_BIRTH_YEAR) {
      showFormError(`出生年份请填写 ${INTRO_MIN_BIRTH_YEAR}–${INTRO_MAX_BIRTH_YEAR} 之间的整数。`);
      document.getElementById("thIntroComposeBirthYearInput")?.focus();
      return;
    }
    if (!Number.isInteger(heightNum) || heightNum < INTRO_MIN_HEIGHT_CM || heightNum > INTRO_MAX_HEIGHT_CM) {
      showFormError(`身高请填写 ${INTRO_MIN_HEIGHT_CM}–${INTRO_MAX_HEIGHT_CM} cm 之间的整数。`);
      document.getElementById("thIntroComposeHeightInput")?.focus();
      return;
    }
    if (!Object.prototype.hasOwnProperty.call(INTRO_EDU_LABELS, eduVal)) {
      showFormError("请选择最高学历。");
      document.getElementById("thIntroComposeEduSelect")?.focus();
      return;
    }
    if (!Object.prototype.hasOwnProperty.call(INTRO_MARITAL_LABELS, maritalVal)) {
      showFormError("请选择婚姻状况。");
      document.getElementById("thIntroComposeMaritalSelect")?.focus();
      return;
    }
    if (occupationVal.length < 2 || occupationVal.length > INTRO_MAX_OCCUPATION_LEN) {
      showFormError(`行业 / 职业方向请填写 2–${INTRO_MAX_OCCUPATION_LEN} 个字。`);
      document.getElementById("thIntroComposeOccupationInput")?.focus();
      return;
    }
    if (aboutVal.length < 10 || aboutVal.length > INTRO_MAX_TEXT_LEN) {
      showFormError(`「关于我」请填写 10–${INTRO_MAX_TEXT_LEN} 个字，介绍你的性格与生活节奏。`);
      document.getElementById("thIntroComposeAboutInput")?.focus();
      return;
    }
    if (lookingForVal.length < 10 || lookingForVal.length > INTRO_MAX_TEXT_LEN) {
      showFormError(`「期待的 TA」请填写 10–${INTRO_MAX_TEXT_LEN} 个字，描述你期待的另一半画像。`);
      document.getElementById("thIntroComposeLookingForInput")?.focus();
      return;
    }
    if (ttlNum !== 7 && ttlNum !== 14) {
      showFormError("自荐卡有效期仅支持 7 天或 14 天。");
      document.getElementById("thIntroComposeTtlSelect")?.focus();
      return;
    }
    if (!complianceAckEl?.checked) {
      showFormError("发布自荐卡前须阅读并勾选真实性与隐私合规声明。");
      complianceAckEl?.focus();
      errBox?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
      return;
    }

    introTtlDays = ttlNum;
    introCardPayload = {
      gender: genderVal,
      birth_year: birthYearNum,
      height_cm: heightNum,
      education: eduVal,
      marital_status: maritalVal,
      occupation_area: occupationVal.slice(0, INTRO_MAX_OCCUPATION_LEN),
      city_live: (cityLiveVal || cityVal).slice(0, INTRO_MAX_PLACE_LEN),
      hometown: hometownVal.slice(0, INTRO_MAX_PLACE_LEN),
      income_band: incomeVal,
      housing_car: housingCarVal,
      about_me: aboutVal.slice(0, INTRO_MAX_TEXT_LEN),
      looking_for: lookingForVal.slice(0, INTRO_MAX_TEXT_LEN),
    };

    // H3: 补充说明留空时直接传 body: ""，由服务端统一对已清洗的 intro_card.about_me 派生正文，严禁前端复制未洗文本
    if (!effectiveContentVal) {
      effectiveContentVal = "";
    } else if (effectiveContentVal.length < 8) {
      showFormError("补充说明如填写请至少输入 8 个字，或留空自动沿用「关于我」摘要。");
      document.getElementById("thComposeContentInput")?.focus();
      return;
    }
  } else if (contentVal.length < 10) {
    showFormError("正文请至少填写 10 个字，描述清楚具体情况吧。");
    document.getElementById("thComposeContentInput")?.focus();
    return;
  }

  // 前端硬门禁：存在任何未通过 AI 视觉扫描的图片时严禁发布
  const imgGate = getComposerImageGateState();
  if (imgGate.hasUnverified) {
    const gateMsg =
      imgGate.blocked > 0
        ? "存在未通过 AI 视觉安全审核的拦截图片，请先点击图片右上角移除；所有个人图片必须先完成 AI 视觉安全扫描且判定通过后才可发布（如不想调用 AI，请移除全部图片后再发纯文字帖）。"
        : imgGate.scanning > 0
          ? "图片正在进行 AI 视觉安全扫描中，请稍候判定通过后再发布；如不想等待，可点击图片右上角移除后再发纯文字帖。"
          : "所有个人图片必须先完成 AI 视觉安全扫描且判定通过后才可发布；如不想调用 AI，请点击图片右上角移除后再发纯文字帖。";
    showFormError(gateMsg);
    errBox?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
    return;
  }

  const maxImgs = state.quota.maxImagesPerPost || MAX_IMAGES_PER_POST;
  const verifiedImageUids = (state.composer.images || [])
    .filter((img) => img.status === "approved" && img.uid)
    .slice(0, maxImgs)
    .map((img) => img.uid);
  const remainingSlotsForRescan = Math.max(0, maxImgs - verifiedImageUids.length);
  const keptPendingTickets = (state.composer.images || [])
    .filter((img) => img.status === "error" && img.rescanTicket?.pending_uid && img.keepPendingRescan)
    .slice(0, remainingSlotsForRescan)
    .map((img) => img.rescanTicket);
  const pendingRescanUids = keptPendingTickets.map((t) => t.pending_uid);

  const reqEpoch = state.authEpoch;
  const reqAccountKey = getTreeholeAccountKey(session);
  const reqToken = session.token;
  const reqHeaders = Object.freeze(
    buildAuthHeaders({ "Content-Type": "application/json", Accept: "application/json" })
  );
  const isSameAuth = () => reqEpoch === state.authEpoch && reqAccountKey === getTreeholeAccountKey();
  const capturedCategory = state.composer.category;
  const capturedApprovedImages = (state.composer.images || [])
    .filter((img) => img.status === "approved" && img.uid)
    .map((img) => ({ ...img }));

  state.composer.submitting = true;
  if (errBox) errBox.classList.add("hidden");
  const submitBtn = document.getElementById("thComposeSubmitBtn");
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.classList.remove("is-gated");
    submitBtn.textContent = "正在脱敏并发布…";
  }

  try {
    const rawCatForWire = getWireCategoryForServer(capturedCategory);
    const payload = {
      category: rawCatForWire === "pitfall" ? "avoid" : rawCatForWire,
      city: cityVal.slice(0, 16),
      title: titleVal.slice(0, MAX_TITLE_LEN),
      body: effectiveContentVal.slice(0, MAX_CONTENT_LEN),
      content: effectiveContentVal.slice(0, MAX_CONTENT_LEN),
      author_alias: aliasVal,
      alias: aliasVal,
    };
    if (isIntroCategory && introCardPayload) {
      payload.intro_card = introCardPayload;
      payload.ttl_days = introTtlDays;
      payload.compliance_ack = true;
    }
    if (verifiedImageUids.length) {
      payload.image_uids = verifiedImageUids;
    }
    if (pendingRescanUids.length) {
      payload.pending_rescan_uids = pendingRescanUids;
    }

    let resp = await fetchTreeholeJson(`${API_BASE}/posts`, {
      method: "POST",
      body: payload,
      headers: reqHeaders,
    });
    if (!isSameAuth()) return;

    // 兼容后端若对板块枚举使用中文名（跳过明确的策略/图片/自荐卡校验错误）；严格复用冻结 reqHeaders
    if (
      resp.status === 400 &&
      ![
        "CONTENT_POLICY_BLOCKED",
        "IMAGE_NOT_VERIFIED",
        "IMAGE_SCAN_REQUIRED",
        "COMPLIANCE_ACK_REQUIRED",
        "BLOCKED_DOMAIN",
        "INVALID_INPUT",
      ].includes(String(resp.data?.code || "")) &&
      !state.serverCategoryWireMap[capturedCategory]
    ) {
      if (!isSameAuth()) return;
      const zhCat = getCategoryMeta(capturedCategory).zh;
      const retryResp = await fetchTreeholeJson(`${API_BASE}/posts`, {
        method: "POST",
        body: { ...payload, category: zhCat },
        headers: reqHeaders,
      });
      if (!isSameAuth()) return;
      if (retryResp.ok || retryResp.status === 429) {
        state.serverCategoryWireMap[capturedCategory] = zhCat;
        resp = retryResp;
      }
    }

    if (!isSameAuth()) return;

    if (resp.status === 429) {
      const serverQuota = normalizeQuota(resp.data?.quota || resp.data?.daily_quota);
      state.quota = serverQuota || {
        ...state.quota,
        used: state.quota.limit,
        remaining: 0,
        loaded: true,
      };
      renderQuotaAndAuthStatus();
      const msg429 =
        resp.data?.error ||
        resp.data?.message ||
        `今日 ${state.quota.limit}/${state.quota.limit} 帖发帖额度已用完，北京时间 0 点自动重置。`;
      showFormError(msg429);
      notifyToast(msg429);
      return;
    }

    if (resp.status === 401) {
      saveComposerDraftToSession(reqAccountKey);
      if (typeof ClarvyAi.clearPlatformVisitorSession === "function") {
        ClarvyAi.clearPlatformVisitorSession({ tokenToMatch: reqToken });
      }
      revokeAllAuthTreeholeImages();
      renderQuotaAndAuthStatus();
      const errMsg401 =
        resp.data?.error ||
        resp.data?.message ||
        "登录凭证已过期，请先重新点击登录从简账号（刚写的内容已自动暂存草稿，不会丢失）。";
      showFormError(errMsg401);
      notifyToast("登录凭证已过期，草稿已自动保存，请重新点击登录");
      return;
    }

    if (!resp.ok || !resp.data) {
      throw new Error(resp.data?.error || resp.data?.message || `发布失败 (HTTP ${resp.status})`);
    }

    safeSetLocalAlias(aliasVal);

    const fallbackImgs = capturedApprovedImages.map((img) => ({
      uid: img.uid,
      url: img.url || `/api/treehole/images/${img.uid}`,
      mime_type: img.mimeType,
      width: img.width,
      height: img.height,
      size_bytes: img.byteSize,
      ai_verified: true,
      ai_model: img.aiModel,
      scanned_at: img.scannedAt,
    }));
    const rawCreated = resp.data.post || resp.data.item || {
      id: resp.data.id || Date.now(),
      ...payload,
      images: fallbackImgs,
      pending_rescans: keptPendingTickets,
      is_mine: true,
      pii_redacted: Boolean(resp.data.pii_redacted),
      created_at: new Date().toISOString(),
    };
    if (!Array.isArray(rawCreated.pending_rescans) && keptPendingTickets.length) {
      rawCreated.pending_rescans = keptPendingTickets;
    }
    const createdPost = normalizePost({ ...rawCreated, is_mine: true });

    // 立即插入当前列表顶部（置顶帖之后或首位，确保用户第一时间看到自己的新帖）
    if (createdPost) {
      if (state.filter.category !== "all" && state.filter.category !== createdPost.category) {
        state.filter.category = "all";
      }
      state.posts = state.posts.filter((p) => String(p.id) !== String(createdPost.id));
      const firstUnpinnedIdx = state.posts.findIndex((p) => !p.is_pinned);
      if (firstUnpinnedIdx === -1) {
        state.posts.unshift(createdPost);
      } else {
        state.posts.splice(firstUnpinnedIdx, 0, createdPost);
      }
      state.categoryCounts[createdPost.category] =
        (state.categoryCounts[createdPost.category] || 0) + 1;
    }

    state.totalCount = Math.max(state.totalCount + 1, state.posts.length);
    if (typeof state.deps.onCountChange === "function") {
      state.deps.onCountChange(state.totalCount);
    }

    const updatedQuota = normalizeQuota(resp.data.quota || resp.data.daily_quota);
    if (updatedQuota) {
      state.quota = updatedQuota;
    } else {
      const nextUsed = Math.min(state.quota.limit, state.quota.used + 1);
      state.quota = {
        ...state.quota,
        used: nextUsed,
        remaining: Math.max(0, state.quota.limit - nextUsed),
        loaded: true,
      };
    }

    // 清空标题、正文、图片队列与草稿
    const titleEl = document.getElementById("thComposeTitleInput");
    const contentEl = document.getElementById("thComposeContentInput");
    const fileEl = document.getElementById("thComposeImageInput");
    if (titleEl) titleEl.value = "";
    if (contentEl) contentEl.value = "";
    if (fileEl) fileEl.value = "";
    resetIntroComposerFields();
    state.composer.images = [];
    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.removeItem(getDraftStorageKey());
        sessionStorage.removeItem(LEGACY_DRAFT_STORAGE_KEY);
      }
    } catch (_) {}
    updateComposerCounters();
    renderComposerImagesSection();

    closeComposerModal();
    renderQuotaAndAuthStatus();
    renderCategoryPillsAndStats();
    renderFeedList();

    const wasRedacted = Boolean(resp.data.pii_redacted || createdPost?.pii_redacted);
    if (wasRedacted) {
      notifyToast("发布成功 · 已自动脱敏文本中的联系方式，保护隐私");
    } else {
      notifyToast(`树洞发布成功（今日剩余 ${state.quota.remaining}/${state.quota.limit} 帖）`);
    }

    trackTreeholeEvent("treehole_create_post", {
      category: createdPost?.category,
      city: createdPost?.city,
      pii_redacted: wasRedacted,
    });
  } catch (err) {
    if (!isSameAuth()) return;
    showFormError(err?.message || "发布失败，请检查网络后重试");
  } finally {
    if (isSameAuth()) {
      state.composer.submitting = false;
      renderQuotaAndAuthStatus();
    }
  }
}

async function handleSubmitReply() {
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    triggerGentleLoginPrompt("请先登录从简账号，即可参与盖楼回帖");
    return;
  }

  const post = state.detail.post;
  if (!post || state.detail.submittingReply) return;

  const textarea = document.getElementById("thReplyTextarea");
  const aliasInput = document.getElementById("thReplyAliasInput");
  const rawText = String(textarea?.value || "").trim();
  if (!rawText) {
    notifyToast("请先输入回帖内容");
    textarea?.focus();
    return;
  }
  if (rawText.length < 2) {
    notifyToast("回帖内容至少 2 个字哦");
    textarea?.focus();
    return;
  }

  // 回帖图片硬门禁：若选了配图但未通过 AI 视觉扫描，严禁发送
  const replyImg = state.detail.replyImage;
  if (replyImg && !(replyImg.status === "approved" && replyImg.uid)) {
    const msg =
      replyImg.status === "blocked"
        ? "回帖配图被 AI 视觉审核拦截，禁止发送；请先点击「移除」后再发纯文字回帖。"
        : replyImg.status === "scanning"
          ? "回帖配图正在进行 AI 视觉安全扫描，请稍候判定通过后再发送。"
          : "回帖配图必须先点击「AI 扫描」并通过视觉安全审核后才可发送；如不发图请先移除。";
    notifyToast(msg);
    renderReplyImageBar(msg);
    return;
  }

  const replyAlias = (
    String(aliasInput?.value || "").trim() ||
    (post.is_mine ? post.alias : safeGetLocalAlias() || generateRandomAlias(post.city))
  ).slice(0, MAX_ALIAS_LEN);

  const reqEpoch = state.authEpoch;
  const reqAccountKey = getTreeholeAccountKey(session);
  const reqToken = session.token;
  const reqPostId = String(post.id);
  const reqPostUid = String(post.post_uid || "");
  const reqDetailSeq = state.detail.openPostSeq;
  const reqHeaders = Object.freeze(
    buildAuthHeaders({ "Content-Type": "application/json", Accept: "application/json" })
  );
  const isSameAuth = () => reqEpoch === state.authEpoch && reqAccountKey === getTreeholeAccountKey();
  const isSameDetail = () =>
    isSameAuth() &&
    state.detail.openPostSeq === reqDetailSeq &&
    Boolean(state.detail.post) &&
    matchesCurrentDetailPost(reqPostId, reqPostUid);

  state.detail.submittingReply = true;
  renderDetailModalContent();
  let replySucceeded = false;

  try {
    const payload = {
      body: rawText.slice(0, MAX_REPLY_LEN),
      content: rawText.slice(0, MAX_REPLY_LEN),
      author_alias: replyAlias,
      alias: replyAlias,
      reply_to_floor: state.detail.replyToFloor || undefined,
    };
    if (replyImg && replyImg.status === "approved" && replyImg.uid) {
      payload.image_uids = [replyImg.uid];
    }

    let resp = await fetchTreeholeJson(
      `${API_BASE}/posts/${encodeURIComponent(post.id)}/replies`,
      { method: "POST", body: payload, headers: reqHeaders }
    );
    if (!isSameAuth()) return;
    if (resp.status === 404) {
      resp = await fetchTreeholeJson(
        `${API_BASE}/posts/${encodeURIComponent(post.id)}/comments`,
        { method: "POST", body: payload, headers: reqHeaders }
      );
      if (!isSameAuth()) return;
    }

    if (resp.status === 401) {
      if (typeof ClarvyAi.clearPlatformVisitorSession === "function") {
        ClarvyAi.clearPlatformVisitorSession({ tokenToMatch: reqToken });
      }
      revokeAllAuthTreeholeImages();
      renderQuotaAndAuthStatus();
      notifyToast("登录状态已过期，请点击右上角或侧栏「一键登录从简账号」后再回帖");
      return;
    }

    if (!resp.ok || !resp.data) {
      const errQuota = normalizeQuota(resp.data?.quota || resp.data?.daily_quota);
      if (errQuota) {
        state.quota = errQuota;
        renderQuotaAndAuthStatus();
      }
      throw new Error(resp.data?.error || resp.data?.message || "回帖发送失败");
    }

    const serverQuota = normalizeQuota(resp.data.quota || resp.data.daily_quota);
    if (serverQuota) {
      state.quota = serverQuota;
      renderQuotaAndAuthStatus();
    }

    safeSetLocalAlias(replyAlias);
    if (!isSameDetail()) return;

    const nextFloor =
      state.detail.replies.length > 0
        ? Math.max(...state.detail.replies.map((r) => r.floor || 0)) + 1
        : 1;
    const fallbackReplyImgs =
      replyImg && replyImg.status === "approved" && replyImg.uid
        ? [
            {
              uid: replyImg.uid,
              url: replyImg.url || `/api/treehole/images/${replyImg.uid}`,
              mime_type: replyImg.mimeType,
              width: replyImg.width,
              height: replyImg.height,
              size_bytes: replyImg.byteSize,
              ai_verified: true,
              ai_model: replyImg.aiModel,
              scanned_at: replyImg.scannedAt,
            },
          ]
        : [];
    const rawReply = resp.data.reply || resp.data.comment || resp.data.item || {
      id: resp.data.id || `r-${Date.now()}`,
      floor: nextFloor,
      author_alias: replyAlias,
      content: payload.content,
      images: fallbackReplyImgs,
      is_op: Boolean(post.is_mine),
      reply_to_floor: state.detail.replyToFloor,
      pii_redacted: Boolean(resp.data.pii_redacted),
      created_at: new Date().toISOString(),
    };

    const createdReply = normalizeReply(rawReply, state.detail.replies.length);
    if (createdReply) {
      state.detail.replies.push(createdReply);
    }

    const updatedCount =
      resp.data.replies_count ??
      resp.data.reply_count ??
      Math.max((post.replies_count || 0) + 1, state.detail.replies.length);

    state.detail.post.replies_count = updatedCount;
    const listIdx = state.posts.findIndex(
      (p) => String(p.id) === String(post.id) || (post.post_uid && p.post_uid === post.post_uid)
    );
    if (listIdx !== -1) {
      state.posts[listIdx].replies_count = updatedCount;
      renderFeedList();
    }

    if (textarea) textarea.value = "";
    state.detail.replyToFloor = null;
    state.detail.replyToAlias = "";
    state.detail.replyImage = null;
    const replyFileEl = document.getElementById("thReplyImageInput");
    if (replyFileEl) replyFileEl.value = "";
    renderReplyImageBar();

    const wasRedacted = Boolean(resp.data.pii_redacted || createdReply?.pii_redacted);
    notifyToast(
      wasRedacted
        ? `已盖上 ${createdReply?.floor || nextFloor}F · 已自动脱敏联系方式，保护隐私`
        : `已成功盖上 ${createdReply?.floor || nextFloor}F`
    );

    trackTreeholeEvent("treehole_create_reply", {
      post_id: post.id,
      floor: createdReply?.floor || nextFloor,
    });
    replySucceeded = true;
  } catch (err) {
    if (!isSameAuth()) return;
    notifyToast(err?.message || "回帖失败，请稍后重试");
  } finally {
    if (isSameDetail()) {
      state.detail.submittingReply = false;
      renderDetailModalContent();
      if (replySucceeded) {
        const scrollArea = document.getElementById("thDetailScrollArea");
        if (scrollArea) {
          scrollArea.scrollTop = scrollArea.scrollHeight;
        }
      }
    } else if (isSameAuth()) {
      state.detail.submittingReply = false;
      const replyBtn = document.getElementById("thReplySendBtn");
      if (replyBtn) {
        replyBtn.disabled = false;
        replyBtn.textContent = "回帖盖楼";
      }
    }
  }
}

async function handleConfirmDeletePost() {
  const post = state.detail.post;
  if (!post || state.detail.deleting) return;

  const reqEpoch = state.authEpoch;
  const reqAccountKey = getTreeholeAccountKey();
  const isSameAuth = () => reqEpoch === state.authEpoch && reqAccountKey === getTreeholeAccountKey();
  const reqHeaders = Object.freeze(
    buildAuthHeaders({ "Content-Type": "application/json", Accept: "application/json" })
  );

  state.detail.deleting = true;
  renderDetailModalContent();

  try {
    let resp = await fetchTreeholeJson(`${API_BASE}/posts/${encodeURIComponent(post.id)}`, {
      method: "DELETE",
      headers: reqHeaders,
    });
    if (!isSameAuth()) return;
    if (resp.status === 404 || resp.status === 405) {
      resp = await fetchTreeholeJson(`${API_BASE}/posts/${encodeURIComponent(post.id)}/delete`, {
        method: "POST",
        body: {},
        headers: reqHeaders,
      });
      if (!isSameAuth()) return;
    }

    if (!resp.ok) {
      throw new Error(resp.data?.error || resp.data?.message || "删除失败，请稍后再试");
    }

    // 主动回收客户端已缓存的该帖配图 Blob URL
    for (const img of post.images || []) {
      const u = sanitizeTreeholeImageUrl(img?.url);
      if (u && isServerTreeholeImageUrl(u)) {
        revokeCachedBlobEntry(u);
        authImageBlobCache.delete(u);
      }
    }

    // 从列表立即移除，且不恢复当日已用发帖额度
    const prevLen = state.posts.length;
    state.posts = state.posts.filter(
      (p) => String(p.id) !== String(post.id) && (!post.post_uid || p.post_uid !== post.post_uid)
    );
    const removedFromFeed = state.posts.length < prevLen;
    if (removedFromFeed || post.status === "published") {
      state.totalCount = Math.max(0, state.totalCount - 1);
      if (state.categoryCounts[post.category] > 0) {
        state.categoryCounts[post.category] -= 1;
      }
      if (typeof state.deps.onCountChange === "function") {
        state.deps.onCountChange(state.totalCount);
      }
    }

    const serverQuota = normalizeQuota(resp.data?.quota || resp.data?.daily_quota);
    if (serverQuota) {
      state.quota = serverQuota;
    }

    closeDetailModal();
    renderQuotaAndAuthStatus();
    renderCategoryPillsAndStats();
    renderFeedList();
    notifyToast(post.category === "intro" ? "已一键物理销毁该自荐卡（当日已用发帖额度不返还）" : "已删除该树洞帖（当日已用发帖额度不返还）");
    trackTreeholeEvent("treehole_delete_post", { post_id: post.id, category: post.category });
  } catch (err) {
    if (!isSameAuth()) return;
    state.detail.deleting = false;
    renderDetailModalContent();
    notifyToast(err?.message || "删除失败");
  }
}

async function handleRenewIntroPost() {
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    triggerGentleLoginPrompt("请先登录从简账号后再续期自荐卡");
    return;
  }
  const post = state.detail.post;
  if (!post || state.detail.renewing) return;

  const reqEpoch = state.authEpoch;
  const reqAccountKey = getTreeholeAccountKey(session);
  const reqPostId = String(post.id);
  const reqPostUid = String(post.post_uid || "");
  const reqDetailSeq = state.detail.openPostSeq;
  const isSameAuth = () => reqEpoch === state.authEpoch && reqAccountKey === getTreeholeAccountKey();
  const isSameDetail = () =>
    isSameAuth() &&
    state.detail.openPostSeq === reqDetailSeq &&
    Boolean(state.detail.post) &&
    matchesCurrentDetailPost(reqPostId, reqPostUid);
  const reqHeaders = Object.freeze(
    buildAuthHeaders({ "Content-Type": "application/json", Accept: "application/json" })
  );

  state.detail.renewing = true;
  renderDetailModalContent();

  try {
    const resp = await fetchTreeholeJson(`${API_BASE}/posts/${encodeURIComponent(post.post_uid || post.id)}/renew`, {
      method: "POST",
      body: {},
      headers: reqHeaders,
    });
    if (!isSameDetail()) return;

    if (!resp.ok || !resp.data) {
      const errMsg = resp.data?.message || resp.data?.error || "续期失败，请稍后重试";
      if (resp.status === 409 || resp.status === 404) {
        state.detail.renewing = false;
        notifyToast(errMsg);
        openPostDetailModal(reqPostUid || reqPostId);
        loadTreeholeFeed({ silent: true });
        return;
      }
      throw new Error(errMsg);
    }

    const nextExpiresAt = String(resp.data.expires_at || "").trim();
    const nextRenewCount = Math.max(0, Number(resp.data.renew_count ?? Number(post.renew_count || 0) + 1) || 0);
    const remainingRenews = Math.max(
      0,
      Number(resp.data.remaining_renews ?? Math.max(0, (post.max_renew_count || 2) - nextRenewCount)) || 0
    );

    if (nextExpiresAt) {
      state.detail.post.expires_at = nextExpiresAt;
    }
    state.detail.post.renew_count = nextRenewCount;

    const listIdx = state.posts.findIndex(
      (p) => String(p.id) === reqPostId || (reqPostUid && p.post_uid === reqPostUid)
    );
    if (listIdx !== -1) {
      if (nextExpiresAt) state.posts[listIdx].expires_at = nextExpiresAt;
      state.posts[listIdx].renew_count = nextRenewCount;
      renderFeedList();
    }

    notifyToast(`已成功续期 14 天（剩余 ${remainingRenews} 次续期机会）`);
    trackTreeholeEvent("treehole_renew_intro", { post_id: post.id, renew_count: nextRenewCount });
  } catch (err) {
    if (!isSameDetail()) return;
    notifyToast(err?.message || "续期失败，请稍后重试");
  } finally {
    if (isSameDetail()) {
      state.detail.renewing = false;
      renderDetailModalContent();
    } else if (isSameAuth()) {
      state.detail.renewing = false;
    }
  }
}

/* ==================== 待补审占位原图重扫 (V5.17.0) ==================== */

function findPendingRescanRecord(postId, pendingUid) {
  const pid = String(postId || "");
  const uid = String(pendingUid || "");
  if (!uid) return null;
  const candidates = [];
  if (state.detail.post && (!pid || String(state.detail.post.id) === pid)) {
    candidates.push(state.detail.post);
  }
  for (const p of state.posts || []) {
    if (!pid || String(p.id) === pid) {
      candidates.push(p);
    }
  }
  for (const post of candidates) {
    const found = (post.pending_rescans || []).find((pr) => pr.pending_uid === uid);
    if (found) return { post, pending: found };
  }
  return null;
}

function updatePostPendingRescanState(postId, pendingUid, { attachedImage = null, removePending = false } = {}) {
  const pid = String(postId || "");
  const uid = String(pendingUid || "");
  const applyToPost = (post) => {
    if (!post) return;
    if (pid && String(post.id) !== pid && !(post.pending_rescans || []).some((pr) => pr.pending_uid === uid)) {
      return;
    }
    if (removePending) {
      post.pending_rescans = (post.pending_rescans || []).filter((pr) => pr.pending_uid !== uid);
    }
    if (attachedImage) {
      const norm = normalizeImageItem(attachedImage);
      if (norm && !(post.images || []).some((img) => img.uid === norm.uid)) {
        post.images = [...(post.images || []), norm];
      }
    }
  };

  for (const p of state.posts || []) {
    applyToPost(p);
  }
  if (state.detail.post) {
    applyToPost(state.detail.post);
  }
}

function rerenderRescanViews() {
  renderFeedList();
  if (state.detail.openPostId) {
    const detailModal = document.getElementById("treeholeDetailModal");
    if (detailModal && !detailModal.classList.contains("hidden")) {
      renderDetailModalContent();
    }
  }
}

function startPendingRescanPicker(pendingUid, postId) {
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    triggerGentleLoginPrompt("请先一键登录从简账号，再选回原图完成 AI 补审");
    return;
  }
  if (!pendingUid || state.rescanUi[pendingUid]?.busy) return;
  state.activeRescanTarget = { pendingUid: String(pendingUid), postId: String(postId || "") };
  const inp = document.getElementById("thPendingRescanFileInput");
  if (inp) {
    inp.value = "";
    inp.click();
  }
}

async function handlePendingRescanFileSelected(file) {
  const target = state.activeRescanTarget;
  state.activeRescanTarget = null;
  if (!target?.pendingUid || !file) return;

  const { pendingUid, postId } = target;
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    triggerGentleLoginPrompt("请先一键登录从简账号，再执行原图补审");
    return;
  }

  const valid = validateSelectedImageFile(file);
  if (!valid.ok) {
    state.rescanUi[pendingUid] = { busy: false, error: valid.error };
    rerenderRescanViews();
    notifyToast(valid.error);
    return;
  }

  const reqEpoch = state.authEpoch;
  const record = findPendingRescanRecord(postId, pendingUid);
  const expectedSha = String(record?.pending?.sha256 || "").trim().toLowerCase();

  state.rescanUi[pendingUid] = { busy: true, error: "" };
  rerenderRescanViews();

  try {
    // 1. 优先走与发帖完全一致的确定性 canvas 压缩与去 EXIF 管线
    const processed = await compressAndStripExifImage(file);
    if (reqEpoch !== state.authEpoch) return;
    let sendBase64 = extractBase64FromDataUrl(processed.dataUrl);
    let sendMime = processed.mimeType || "image/jpeg";
    let sendWidth = processed.width;
    let sendHeight = processed.height;

    // 2. 校验确定性压缩结果是否命中 expectedSha；若未命中再检查原文件直传字节（兼容 <=650KB 原图直传场景）
    if (expectedSha && sendBase64) {
      const compressedHash = await computeBytesSha256Hex(base64ToUint8Array(sendBase64));
      if (reqEpoch !== state.authEpoch) return;
      if (compressedHash && compressedHash !== expectedSha) {
        try {
          const rawBuf = await file.arrayBuffer();
          if (reqEpoch !== state.authEpoch) return;
          if (rawBuf.byteLength > 0 && rawBuf.byteLength <= 650 * 1024) {
            const rawBytes = new Uint8Array(rawBuf);
            const rawHash = await computeBytesSha256Hex(rawBytes);
            if (reqEpoch !== state.authEpoch) return;
            if (rawHash && rawHash === expectedSha) {
              sendBase64 = uint8ArrayToBase64(rawBytes);
              sendMime = String(file.type || record?.pending?.mime_type || "image/jpeg").toLowerCase();
              sendWidth = record?.pending?.width || processed.width;
              sendHeight = record?.pending?.height || processed.height;
            }
          }
        } catch (_) {}
      }
    }

    const res = await fetch(`${API_BASE}/images/rescan`, {
      method: "POST",
      headers: buildScanRequestHeaders(),
      body: JSON.stringify({
        pending_uid: pendingUid,
        data_base64: sendBase64,
        mime_type: sendMime,
        width: sendWidth,
        height: sendHeight,
      }),
    });

    if (reqEpoch !== state.authEpoch) return;

    let data = null;
    try {
      data = await res.json();
    } catch (_) {
      data = null;
    }

    if (reqEpoch !== state.authEpoch) return;

    if (data?.scan_quota) {
      applyScanQuotaUpdate(data.scan_quota);
    }

    if (res.ok && data?.ok === true && data?.image?.uid) {
      delete state.rescanUi[pendingUid];
      updatePostPendingRescanState(postId, pendingUid, {
        attachedImage: data.image,
        removePending: true,
      });
      rerenderRescanViews();
      notifyToast("原图 AI 补审通过！图片已自动公开挂载到原帖");
      trackTreeholeEvent("treehole_image_rescan_ok", { pending_uid: pendingUid });
      return;
    }

    if (res.status === 422 || data?.verdict === "blocked" || data?.code === "IMAGE_MODERATION_BLOCKED") {
      delete state.rescanUi[pendingUid];
      updatePostPendingRescanState(postId, pendingUid, { removePending: true });
      rerenderRescanViews();
      notifyToast(data?.message || "补审检测到违规内容（已拦截且绝不落盘），该待补审占位已作废");
      return;
    }

    if (res.status === 409 || res.status === 410) {
      delete state.rescanUi[pendingUid];
      updatePostPendingRescanState(postId, pendingUid, { removePending: true });
      rerenderRescanViews();
      notifyToast(data?.message || "该待补审记录已过期或已处理");
      return;
    }

    if (res.status === 400 && data?.code === "RESCAN_HASH_MISMATCH") {
      const msg =
        data?.message ||
        "所选图片与待补审记录的 SHA-256 指纹不一致，请重新选择最初对应的同一张原图文件。";
      state.rescanUi[pendingUid] = { busy: false, error: msg };
      rerenderRescanViews();
      notifyToast(msg);
      return;
    }

    const errMsg =
      String(data?.message || data?.error || "").trim() ||
      (res.status === 401
        ? "登录或 AI 授权已失效，请重新登录后再补审。"
        : res.status === 402
          ? "从简 AI 额度不足，严禁跳过审核；请充值额度后再一键补审。"
          : res.status === 503
            ? "AI 图审服务仍暂不可用，待补审占位已保留，请稍后重试。"
            : `原图补审未通过（HTTP ${res.status}），请稍后重试。`);
    state.rescanUi[pendingUid] = { busy: false, error: errMsg };
    rerenderRescanViews();
    notifyToast(errMsg);
  } catch (err) {
    if (reqEpoch !== state.authEpoch) return;
    const errMsg = err?.message || "读取或补审图片失败，请重新选择原图重试。";
    state.rescanUi[pendingUid] = { busy: false, error: errMsg };
    rerenderRescanViews();
    notifyToast(errMsg);
  }
}

/* ==================== 事件绑定 ==================== */

function bindPanelEvents(panel) {
  const rescanFileInput = panel.querySelector("#thPendingRescanFileInput");
  if (rescanFileInput) {
    rescanFileInput.addEventListener("change", () => {
      if (rescanFileInput.files?.[0]) {
        handlePendingRescanFileSelected(rescanFileInput.files[0]);
      }
      rescanFileInput.value = "";
    });
  }

  panel.addEventListener("click", (e) => {
    const openProfileBtn = e.target.closest("[data-th-action='open-my-profile']");
    if (openProfileBtn) {
      e.preventDefault();
      e.stopPropagation();
      openMyHubModal({ focusProfileEdit: true });
      return;
    }

    const rescanBtn = e.target.closest("[data-th-rescan-uid]");
    if (rescanBtn) {
      e.preventDefault();
      e.stopPropagation();
      startPendingRescanPicker(rescanBtn.dataset.thRescanUid, rescanBtn.dataset.thRescanPostId);
      return;
    }

    const openBtn = e.target.closest("#thOpenComposerBtn, [data-th-action='open-composer']");
    if (openBtn) {
      e.preventDefault();
      openTreeholeComposer();
      return;
    }

    const guestQuotaPill = e.target.closest("#thQuotaPill.is-guest, [data-th-action='login']");
    if (guestQuotaPill) {
      e.preventDefault();
      triggerGentleLoginPrompt("正在前往从简账号一键授权…");
      return;
    }

    const catBtn = e.target.closest("[data-th-cat]");
    if (catBtn) {
      const nextCat = catBtn.dataset.thCat || "all";
      if (nextCat !== state.filter.category) {
        loadTreeholeFeed({ category: nextCat });
      }
      return;
    }

    const sortBtn = e.target.closest("[data-th-sort]");
    if (sortBtn) {
      const nextSort = sortBtn.dataset.thSort || "latest";
      if (nextSort !== state.filter.sort) {
        loadTreeholeFeed({ sort: nextSort });
      }
      return;
    }

    const resetBtn = e.target.closest("[data-th-action='reset-filters']");
    if (resetBtn) {
      loadTreeholeFeed({ category: "all", city: "", q: "", sort: "latest", introGender: "", introEdu: "" });
      return;
    }

    const retryBtn = e.target.closest("[data-th-action='retry-feed']");
    if (retryBtn) {
      loadTreeholeFeed();
      return;
    }

    const loadMoreBtn = e.target.closest("#thLoadMoreBtn");
    if (loadMoreBtn && !state.loadingMore) {
      loadTreeholeFeed({ append: true });
      return;
    }

    const likeBtn = e.target.closest("[data-th-like-id]");
    if (likeBtn) {
      e.stopPropagation();
      handleToggleLike(likeBtn.dataset.thLikeId);
      return;
    }

    const loginMediaBtn = e.target.closest("[data-th-action='login-for-media']");
    if (loginMediaBtn) {
      e.stopPropagation();
      triggerGentleLoginPrompt("请先一键登录从简账号，即可安全查看树洞配图");
      return;
    }

    const lbTrigger = e.target.closest("[data-th-lightbox-open]");
    if (lbTrigger) {
      e.stopPropagation();
      openLightboxByGroup(lbTrigger.dataset.thLightboxGroup, Number(lbTrigger.dataset.thLightboxIdx) || 0);
      return;
    }

    const card = e.target.closest(".th-post-card[data-th-post-id]");
    if (card) {
      openPostDetailModal(card.dataset.thPostId);
    }
  });

  panel.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      const card = e.target.closest(".th-post-card[data-th-post-id]");
      if (card && e.target === card) {
        e.preventDefault();
        openPostDetailModal(card.dataset.thPostId);
      }
    }
  });

  const citySel = panel.querySelector("#thCityFilterSelect");
  if (citySel) {
    citySel.addEventListener("change", () => {
      loadTreeholeFeed({ city: citySel.value });
    });
  }

  const introGenderSel = panel.querySelector("#thIntroFilterGenderSelect");
  if (introGenderSel) {
    introGenderSel.addEventListener("change", () => {
      loadTreeholeFeed({ introGender: introGenderSel.value });
    });
  }

  const introEduSel = panel.querySelector("#thIntroFilterEduSelect");
  if (introEduSel) {
    introEduSel.addEventListener("change", () => {
      loadTreeholeFeed({ introEdu: introEduSel.value });
    });
  }

  const kwInput = panel.querySelector("#thKeywordInput");
  if (kwInput) {
    kwInput.addEventListener("input", () => {
      clearTimeout(state.searchDebounceTimer);
      state.searchDebounceTimer = setTimeout(() => {
        loadTreeholeFeed({ q: kwInput.value.trim() });
      }, 300);
    });
    kwInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        clearTimeout(state.searchDebounceTimer);
        loadTreeholeFeed({ q: kwInput.value.trim() });
      }
    });
  }
}

function resetIntroComposerFields() {
  const clearIds = [
    "thIntroComposeGenderSelect",
    "thIntroComposeBirthYearInput",
    "thIntroComposeHeightInput",
    "thIntroComposeEduSelect",
    "thIntroComposeOccupationInput",
    "thIntroComposeCityLiveInput",
    "thIntroComposeHometownInput",
    "thIntroComposeIncomeSelect",
    "thIntroComposeHousingCarSelect",
    "thIntroComposeAboutInput",
    "thIntroComposeLookingForInput",
  ];
  clearIds.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const maritalEl = document.getElementById("thIntroComposeMaritalSelect");
  if (maritalEl) maritalEl.value = "never_married";
  const ttlEl = document.getElementById("thIntroComposeTtlSelect");
  if (ttlEl) ttlEl.value = "14";
  const ackEl = document.getElementById("thIntroComplianceAck");
  if (ackEl) ackEl.checked = false;
}

function syncComposerCategoryUI() {
  const isIntro = state.composer.category === "intro";
  const btns = document.querySelectorAll("#thComposerCats .th-compose-cat-btn");
  btns.forEach((b) => {
    b.classList.toggle("active", b.dataset.composeCat === state.composer.category);
  });
  const hint = document.getElementById("thComposerCatHint");
  if (hint) {
    hint.textContent = getCategoryMeta(state.composer.category).desc;
  }
  const introBox = document.getElementById("thIntroComposerBox");
  if (introBox) {
    introBox.classList.toggle("hidden", !isIntro);
  }
  const titleInput = document.getElementById("thComposeTitleInput");
  if (titleInput) {
    titleInput.placeholder = isIntro
      ? "一句话概括自荐亮点，如：95年杭州研发男生真诚找伴侣（4–60 字）"
      : "一句话概括你的经历、困惑或避坑提醒（4–60 字）";
  }
  const contentLabel = document.getElementById("thComposeContentLabel");
  if (contentLabel) {
    contentLabel.textContent = isIntro ? "补充说明（选填，不填将自动沿用「关于我」摘要）" : "正文内容";
  }
  const contentInput = document.getElementById("thComposeContentInput");
  if (contentInput) {
    if (isIntro) {
      contentInput.removeAttribute("required");
      contentInput.placeholder =
        "补充说明（选填，不填将自动沿用「关于我」摘要；请勿填写真实姓名与联系方式，系统将自动脱敏）…";
    } else {
      contentInput.setAttribute("required", "required");
      contentInput.placeholder =
        "写下真实经过、双方背景或想请大家支招的具体细节。请勿填写他人真实姓名与联系方式，系统将自动执行隐私脱敏…";
    }
  }
  updateComposerCounters();
}

function syncQuickCityHighlight(cityVal) {
  const clean = String(cityVal || "").trim();
  document.querySelectorAll("#thQuickCityRow .th-quick-city-chip").forEach((chip) => {
    chip.classList.toggle("active", chip.dataset.quickCity === clean);
  });
}

function updateComposerCounters() {
  const aliasLen = (document.getElementById("thComposeAliasInput")?.value || "").length;
  const titleLen = (document.getElementById("thComposeTitleInput")?.value || "").length;
  const contentLen = (document.getElementById("thComposeContentInput")?.value || "").length;
  const aboutLen = (document.getElementById("thIntroComposeAboutInput")?.value || "").length;
  const lookingLen = (document.getElementById("thIntroComposeLookingForInput")?.value || "").length;

  const aEl = document.getElementById("thAliasCounter");
  const tEl = document.getElementById("thTitleCounter");
  const cEl = document.getElementById("thContentCounter");
  const abEl = document.getElementById("thIntroAboutCounter");
  const lkEl = document.getElementById("thIntroLookingForCounter");

  if (aEl) aEl.textContent = `${aliasLen} / ${MAX_ALIAS_LEN}`;
  if (tEl) {
    tEl.textContent = `${titleLen} / ${MAX_TITLE_LEN}`;
    tEl.classList.toggle("is-near", titleLen >= MAX_TITLE_LEN - 6);
  }
  if (cEl) {
    cEl.textContent = `${contentLen} / ${MAX_CONTENT_LEN}`;
    cEl.classList.toggle("is-near", contentLen >= MAX_CONTENT_LEN - 100);
  }
  if (abEl) {
    abEl.textContent = `${aboutLen} / ${INTRO_MAX_TEXT_LEN}`;
    abEl.classList.toggle("is-near", aboutLen >= INTRO_MAX_TEXT_LEN - 30);
  }
  if (lkEl) {
    lkEl.textContent = `${lookingLen} / ${INTRO_MAX_TEXT_LEN}`;
    lkEl.classList.toggle("is-near", lookingLen >= INTRO_MAX_TEXT_LEN - 30);
  }
}

function bindComposerEvents(modal) {
  modal.addEventListener("click", (e) => {
    if (e.target === modal || e.target.closest("#thCloseComposerBtn")) {
      closeComposerModal();
      return;
    }

    const catBtn = e.target.closest("[data-compose-cat]");
    if (catBtn) {
      state.composer.category = catBtn.dataset.composeCat || "rant";
      syncComposerCategoryUI();
      return;
    }

    const cityChip = e.target.closest("[data-quick-city]");
    if (cityChip) {
      const ct = cityChip.dataset.quickCity || "杭州";
      const cityInput = document.getElementById("thComposeCityInput");
      if (cityInput) cityInput.value = ct;
      syncQuickCityHighlight(ct);
      return;
    }

    const diceBtn = e.target.closest("#thRandomAliasBtn");
    if (diceBtn) {
      const cityVal = document.getElementById("thComposeCityInput")?.value || "";
      const aliasInput = document.getElementById("thComposeAliasInput");
      if (aliasInput) {
        aliasInput.value = generateRandomAlias(cityVal, aliasInput.value.trim());
        updateComposerCounters();
      }
      return;
    }

    if (e.target.closest("#thComposeDropzone")) {
      document.getElementById("thComposeImageInput")?.click();
      return;
    }

    const removeImgBtn = e.target.closest("[data-compose-img-remove]");
    if (removeImgBtn) {
      const targetId = removeImgBtn.dataset.composeImgRemove;
      state.composer.images = state.composer.images.filter((img) => img.localId !== targetId);
      const errBox = document.getElementById("thComposeErrorBox");
      if (errBox && !getComposerImageGateState().hasUnverified) {
        errBox.classList.add("hidden");
        errBox.textContent = "";
      }
      renderComposerImagesSection();
      return;
    }

    const scanSingleBtn = e.target.closest("[data-compose-img-scan]");
    if (scanSingleBtn) {
      handleScanSingleComposerImage(scanSingleBtn.dataset.composeImgScan);
      return;
    }

    if (e.target.closest("#thScanAllImagesBtn")) {
      handleScanAllComposerImages();
      return;
    }

    if (e.target.closest("#thKeepAllRescanBtn")) {
      for (const img of state.composer.images || []) {
        if (img.status === "error" && img.rescanTicket?.pending_uid) {
          img.keepPendingRescan = true;
        }
      }
      const errBox = document.getElementById("thComposeErrorBox");
      if (errBox && !getComposerImageGateState().hasUnverified) {
        errBox.classList.add("hidden");
        errBox.textContent = "";
      }
      renderComposerImagesSection();
      return;
    }

    const lbThumb = e.target.closest("[data-th-lightbox-open]");
    if (lbThumb) {
      openLightboxByGroup(lbThumb.dataset.thLightboxGroup, Number(lbThumb.dataset.thLightboxIdx) || 0);
    }
  });

  modal.addEventListener("change", (e) => {
    const rescanChk = e.target.closest("[data-compose-img-toggle-rescan]");
    if (rescanChk) {
      const targetId = rescanChk.dataset.composeImgToggleRescan;
      const item = (state.composer.images || []).find((img) => img.localId === targetId);
      if (item && item.status === "error" && item.rescanTicket?.pending_uid) {
        item.keepPendingRescan = Boolean(rescanChk.checked);
        const errBox = document.getElementById("thComposeErrorBox");
        if (errBox && !getComposerImageGateState().hasUnverified) {
          errBox.classList.add("hidden");
          errBox.textContent = "";
        }
        renderComposerImagesSection();
      }
    }
  });

  const dropzone = modal.querySelector("#thComposeDropzone");
  if (dropzone) {
    dropzone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        document.getElementById("thComposeImageInput")?.click();
      }
    });
    const setDragState = (active) => dropzone.classList.toggle("is-dragover", active);
    dropzone.addEventListener("dragenter", (e) => {
      e.preventDefault();
      setDragState(true);
    });
    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      setDragState(true);
    });
    dropzone.addEventListener("dragleave", (e) => {
      if (!dropzone.contains(e.relatedTarget)) setDragState(false);
    });
    dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      setDragState(false);
      if (e.dataTransfer?.files?.length) {
        handleComposerFilesSelected(e.dataTransfer.files);
      }
    });
  }

  const composeFileInput = modal.querySelector("#thComposeImageInput");
  if (composeFileInput) {
    composeFileInput.addEventListener("change", () => {
      if (composeFileInput.files?.length) {
        handleComposerFilesSelected(composeFileInput.files);
      }
      composeFileInput.value = "";
    });
  }

  modal.querySelector("#thComposeCityInput")?.addEventListener("input", (e) => {
    syncQuickCityHighlight(e.target.value);
  });

  [
    "thComposeAliasInput",
    "thComposeTitleInput",
    "thComposeContentInput",
    "thIntroComposeAboutInput",
    "thIntroComposeLookingForInput",
  ].forEach((id) => {
    modal.querySelector(`#${id}`)?.addEventListener("input", updateComposerCounters);
  });

  modal.querySelector("#thIntroComplianceAck")?.addEventListener("change", (e) => {
    if (e.target.checked) {
      const errBox = document.getElementById("thComposeErrorBox");
      if (errBox && !getComposerImageGateState().hasUnverified) {
        errBox.classList.add("hidden");
        errBox.textContent = "";
      }
    }
  });

  modal.querySelector("#thComposerForm")?.addEventListener("submit", handleSubmitNewPost);
}

function bindDetailEvents(modal) {
  modal.addEventListener("click", (e) => {
    if (e.target === modal || e.target.closest("#thCloseDetailBtn")) {
      closeDetailModal();
      return;
    }

    const actBtn = e.target.closest("[data-detail-action]");
    if (actBtn) {
      const act = actBtn.dataset.detailAction;
      if (act === "toggle-like" && state.detail.post) {
        handleToggleLike(state.detail.post.id);
      } else if (act === "jump-pool") {
        closeDetailModal();
        if (typeof state.deps.onJumpToTab === "function") {
          state.deps.onJumpToTab("pool");
        } else {
          const poolTabBtn =
            document.querySelector('.tab-btn[data-tab="pool"]') ||
            document.querySelector('.nav-tab[data-tab="pool"]') ||
            document.querySelector('[data-tab="pool"]');
          poolTabBtn?.click();
        }
        trackTreeholeEvent("treehole_intro_jump_pool", { post_id: state.detail.post?.id || "" });
      } else if (act === "renew-intro" && state.detail.post) {
        handleRenewIntroPost();
      } else if ((act === "report-post" || act === "block-post") && state.detail.post) {
        const p = state.detail.post;
        openSafetyReportModal({
          targetType: "treehole_post",
          targetUid: p.post_uid || String(p.id || ""),
          targetLabel: `${p.alias || "楼主"} 的树洞帖`,
          defaultAction: act === "block-post" ? "block" : "report",
          onDone: ({ blocked, autoHidden } = {}) => {
            if (blocked || autoHidden) closeDetailModal();
            loadTreeholeFeed({ silent: false });
          },
        });
      } else if (act === "ask-delete") {
        state.detail.confirmingDelete = true;
        renderDetailModalContent();
      } else if (act === "cancel-delete") {
        state.detail.confirmingDelete = false;
        renderDetailModalContent();
      } else if (act === "confirm-delete") {
        handleConfirmDeletePost();
      }
      return;
    }

    const replySafetyBtn = e.target.closest("[data-reply-safety]");
    if (replySafetyBtn) {
      const mode = replySafetyBtn.dataset.replySafety === "block" ? "block" : "report";
      const rUid = replySafetyBtn.dataset.replyUid || "";
      const rAlias = replySafetyBtn.dataset.replyAlias || "回帖用户";
      openSafetyReportModal({
        targetType: "treehole_reply",
        targetUid: rUid,
        targetLabel: `${rAlias} 的回帖`,
        defaultAction: mode,
        onDone: () => {
          if (state.detail.openPostId) openPostDetailModal(state.detail.openPostId);
          loadTreeholeFeed({ silent: true });
        },
      });
      return;
    }

    const replyFloorBtn = e.target.closest("[data-reply-floor]");
    if (replyFloorBtn) {
      state.detail.replyToFloor = Number(replyFloorBtn.dataset.replyFloor) || null;
      state.detail.replyToAlias = replyFloorBtn.dataset.replyAlias || "";
      renderDetailModalContent();
      document.getElementById("thReplyTextarea")?.focus();
      return;
    }

    if (e.target.closest("#thClearReplyTargetBtn")) {
      state.detail.replyToFloor = null;
      state.detail.replyToAlias = "";
      renderDetailModalContent();
      return;
    }

    if (e.target.closest("#thReplyDiceBtn")) {
      const aliasInput = document.getElementById("thReplyAliasInput");
      if (aliasInput) {
        aliasInput.value = generateRandomAlias(state.detail.post?.city || "", aliasInput.value.trim());
      }
      return;
    }

    if (e.target.closest("#thReplyImageBtn")) {
      document.getElementById("thReplyImageInput")?.click();
      return;
    }

    if (e.target.closest("#thReplyScanImgBtn")) {
      handleScanReplyImage();
      return;
    }

    if (e.target.closest("#thReplyRemoveImgBtn")) {
      state.detail.replyImage = null;
      const inputEl = document.getElementById("thReplyImageInput");
      if (inputEl) inputEl.value = "";
      renderReplyImageBar();
      return;
    }

    const loginMediaBtn = e.target.closest("[data-th-action='login-for-media']");
    if (loginMediaBtn) {
      e.stopPropagation();
      triggerGentleLoginPrompt("请先一键登录从简账号，即可安全查看树洞配图");
      return;
    }

    const rescanBtn = e.target.closest("[data-th-rescan-uid]");
    if (rescanBtn) {
      e.preventDefault();
      e.stopPropagation();
      startPendingRescanPicker(rescanBtn.dataset.thRescanUid, rescanBtn.dataset.thRescanPostId);
      return;
    }

    const lbTrigger = e.target.closest("[data-th-lightbox-open]");
    if (lbTrigger) {
      openLightboxByGroup(lbTrigger.dataset.thLightboxGroup, Number(lbTrigger.dataset.thLightboxIdx) || 0);
      return;
    }

    if (e.target.closest("#thReplySendBtn")) {
      handleSubmitReply();
    }
  });

  const replyFileInput = modal.querySelector("#thReplyImageInput");
  if (replyFileInput) {
    replyFileInput.addEventListener("change", () => {
      if (replyFileInput.files?.length) {
        handleReplyFileSelected(replyFileInput.files);
      }
      replyFileInput.value = "";
    });
  }

  const replyBox = modal.querySelector("#thReplyTextarea");
  if (replyBox) {
    replyBox.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        handleSubmitReply();
      }
    });
  }
}

/* ==================== 模块公共导出 API ==================== */

function consumePendingTreeholePostUid(explicitUid = "") {
  const fromPending =
    typeof window !== "undefined" ? String(window.__mrPendingTreeholePostUid || "").trim() : "";
  const targetUid = String(explicitUid || fromPending || "").trim();
  if (!targetUid) return;
  if (typeof window !== "undefined" && window.__mrPendingTreeholePostUid) {
    try {
      delete window.__mrPendingTreeholePostUid;
    } catch (_) {
      window.__mrPendingTreeholePostUid = "";
    }
  }
  openPostDetailModal(targetUid);
}

export function openTreeholePostDetail(postUid) {
  openPostDetailModal(postUid);
}

export function initTreeholeModule(deps = {}) {
  state.deps = {
    ...state.deps,
    ...deps,
  };

  ensureTreeholeDomMounted();
  renderQuotaAndAuthStatus();
  renderPatrolStatusCard();
  renderCategoryPillsAndStats();

  if (!state.initialized) {
    state.initialized = true;
    const initSess = getPlatformVisitorSessionSafe();
    state.lastAuthToken = initSess.connected ? initSess.token : "";
    state.lastAccountKey = getTreeholeAccountKey(initSess);

    window.addEventListener("mr:profile-updated", () => {
      renderQuotaAndAuthStatus();
    });

    window.addEventListener("mr:open-treehole-post", (e) => {
      consumePendingTreeholePostUid(e?.detail?.postUid || "");
    });

    document.addEventListener("keydown", (e) => {
      if (state.lightbox.open) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeLightbox();
          return;
        }
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          stepLightbox(-1);
          return;
        }
        if (e.key === "ArrowRight") {
          e.preventDefault();
          stepLightbox(1);
          return;
        }
      }
      if (e.key !== "Escape") return;
      const detailModal = document.getElementById("treeholeDetailModal");
      if (detailModal && !detailModal.classList.contains("hidden")) {
        closeDetailModal();
        return;
      }
      const composerModal = document.getElementById("treeholeComposerModal");
      if (composerModal && !composerModal.classList.contains("hidden")) {
        closeComposerModal();
      }
    });

    // 首次静默预热列表与顶栏计数角标
    loadTreeholeFeed({ silent: true });
  }

  if (typeof window !== "undefined" && window.__mrPendingTreeholePostUid) {
    consumePendingTreeholePostUid();
  }
}

function resetTreeholeUiForAccountSwitch() {
  state.posts = [];
  state.totalCount = 0;
  state.hasMore = false;
  state.page = 1;
  state.loading = false;
  state.loadingMore = false;
  state.errorMsg = "";
  state.rescanUi = {};
  state.activeRescanTarget = null;
  state.inFlightFeedPromise = null;
  state.inFlightFeedKey = "";

  state.composer.images = [];
  state.composer.submitting = false;
  state.composer.scanningAll = false;
  const titleEl = document.getElementById("thComposeTitleInput");
  const contentEl = document.getElementById("thComposeContentInput");
  const aliasEl = document.getElementById("thComposeAliasInput");
  const composeFileEl = document.getElementById("thComposeImageInput");
  const composeErrEl = document.getElementById("thComposeErrorBox");
  if (titleEl) titleEl.value = "";
  if (contentEl) contentEl.value = "";
  if (aliasEl) aliasEl.value = "";
  if (composeFileEl) composeFileEl.value = "";
  resetIntroComposerFields();
  if (composeErrEl) {
    composeErrEl.textContent = "";
    composeErrEl.classList.add("hidden");
  }
  closeComposerModal();

  closeDetailModal();
  state.detail.post = null;
  state.detail.replies = [];
  state.detail.loading = false;
  state.detail.submittingReply = false;
  state.detail.renewing = false;
  const replyTextarea = document.getElementById("thReplyTextarea");
  const replyAlias = document.getElementById("thReplyAliasInput");
  if (replyTextarea) replyTextarea.value = "";
  if (replyAlias) replyAlias.value = "";

  state.quota = {
    limit: DAILY_POST_LIMIT,
    used: 0,
    remaining: DAILY_POST_LIMIT,
    replyLimit: DAILY_REPLY_LIMIT,
    replyUsed: 0,
    replyRemaining: DAILY_REPLY_LIMIT,
    imageScanLimit: DAILY_IMAGE_SCAN_LIMIT,
    imageScanUsed: 0,
    imageScanRemaining: DAILY_IMAGE_SCAN_LIMIT,
    maxImagesPerPost: MAX_IMAGES_PER_POST,
    maxImagesPerReply: MAX_IMAGES_PER_REPLY,
    resetHint: "北京时间 0 点重置",
    loaded: false,
  };

  renderQuotaAndAuthStatus();
  renderComposerImagesSection();
  renderReplyImageBar();
  renderFeedList();
  renderDetailModalContent();
}

export async function onTreeholeAuthChanged() {
  ensureTreeholeDomMounted();
  const session = getPlatformVisitorSessionSafe();
  const nextTok = session.connected ? session.token : "";
  const nextAccountKey = getTreeholeAccountKey(session);
  const subjectChanged = nextTok !== state.lastAuthToken || nextAccountKey !== state.lastAccountKey;

  if (subjectChanged) {
    const prevAccountKey = state.lastAccountKey;
    const hadSession = Boolean(state.lastAuthToken);
    state.authEpoch += 1;
    state.lastAuthToken = nextTok;
    state.lastAccountKey = nextAccountKey;
    revokeAllAuthTreeholeImages();
    if (state.lightbox.open) {
      closeLightbox();
    }
    if (hadSession && !nextTok) {
      clearAccountScopedTreeholeStorage(prevAccountKey);
    }
    // H4: 主体变更立即同步清零所有内存态、待补审占位与表单并立刻重绘空壳，杜绝旧号画面残留
    resetTreeholeUiForAccountSwitch();
  } else {
    renderQuotaAndAuthStatus();
    if (state.loadedOnce) {
      return;
    }
  }

  state.quota.loaded = false;
  await syncQuotaSilently();
  await loadTreeholeFeed({ silent: true });
}

export function getTreeholePostCount() {
  return Number(state.totalCount) || 0;
}
