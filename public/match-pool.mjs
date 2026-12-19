// MatchRadar V5.17.0 — 同城相亲池（登录身份名片条 · 站内昵称联动 · 原作者脱敏同步树洞 · 毕业无隐私邀请 · 阅后即焚防截屏）独立前端模块
// 严格遵循 scratch/v5170-contract.md 与 site/DESIGN.md 方案 A（极简澄白 × 静谧靛蓝）
// 100% escapeHtml 防 XSS；零图像标签 / 零 blob: URL 阅后即焚受保护 <canvas> + 动态像素水印 + 800ms 失焦宽限期调优。

import * as ClarvyAi from "./clarvy-ai.mjs";
import {
  openSafetyReportModal,
  requestDesensitizedNotificationPermission,
  getNotifyPermissionState,
  refreshMyHubSummary,
} from "./user-hub.mjs";

const API_BASE = "/api/pool";
const BURN_BLUR_GRACE_MS = 800;
const WAITLIST_SLOT_OPTIONS = [
  "今晚 20:00",
  "明晚 20:00",
  "周末下午 14:00",
  "周末晚上 20:00",
  "任意时段优先凑局",
];
const QUICK_CITIES = ["杭州", "上海", "北京", "深圳", "广州", "成都", "武汉", "南京", "苏州", "温州"];
const IMPRESSION_TAG_OPTIONS = [
  "真诚踏实",
  "生活合拍",
  "三观契合",
  "聊得来",
  "气质舒服",
  "条件匹配",
  "幽默有趣",
  "情绪稳定",
];
const EDUCATION_OPTIONS = ["本科", "硕士", "博士", "大专", "高中及以下"];
const EDU_LEVEL_MAP = { 1: "高中及以下", 2: "大专", 3: "本科", 4: "硕士", 5: "博士" };
const MIN_EDU_GATE_OPTIONS = [
  { value: 0, label: "不限学历", short: "" },
  { value: 2, label: "大专及以上", short: "大专及以上" },
  { value: 3, label: "本科及以上", short: "本科及以上" },
  { value: 4, label: "硕士及以上", short: "硕士及以上" },
  { value: 5, label: "博士", short: "博士" },
];
const GATE_FILTER_OPTIONS = [
  { key: "all", label: "全部门槛" },
  { key: "open", label: "公开免门槛" },
  { key: "edu", label: "学历门槛" },
  { key: "age", label: "年龄门槛" },
  { key: "invite", label: "需邀约口令" },
];
const AGE_ERA_PRESETS = [
  { label: "95后 24–31", min: 24, max: 31 },
  { label: "90后 28–36", min: 28, max: 36 },
  { label: "轻熟 25–35", min: 25, max: 35 },
];
const INVITE_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const INVITE_CODE_RE = /^[\u4e00-\u9fffA-Za-z0-9_-]{4,16}$/;
const PENDING_INVITE_SS_KEY = "mr_pool_pending_invite";
const CONTACT_TYPE_LABELS = {
  wechat: "微信号",
  phone: "手机号",
  qq: "QQ 号",
  other: "其他联系",
};

const ALIAS_POOL = [
  "西湖晚风", "梧桐细雨", "钱塘慢行", "申城青柠", "亮马河夜跑", "南山微风",
  "珠江晚茶", "蓉城慢半拍", "东湖骑行客", "秦淮晚风", "平江听雨", "山海慢行客",
  "清晨美式", "秋日来信", "半糖去冰", "星河守望", "白茶清欢", "周末徒步人",
];

const GENERIC_PLATFORM_NAMES_FALLBACK = new Set([
  "从简用户",
  "从简账号",
  "用户",
  "游客",
  "guest",
  "user",
]);

const SYNC_TREEHOLE_CATEGORIES = [
  { value: "rant", label: "吐槽 · 真实经历与观点吐露" },
  { value: "help", label: "求助 · 择偶困惑与聊天支招" },
  { value: "avoid", label: "避坑 · 相亲防坑与排雷提醒" },
  { value: "goodnews", label: "报喜 · 暖心互动与正向分享" },
];

const IMAGE_MAX_EDGE_PX = 1280;
const IMAGE_TARGET_MAX_BYTES = 350 * 1024;
const IMAGE_HARD_MAX_BYTES = 600 * 1024;
const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const REJECTED_IMAGE_EXT_RE = /\.(svgz?|gif|bmp|ico|tiff?|heic|heif)$/i;
const ALLOWED_IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;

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
  explicit_content: "不良低俗内容",
  contact_solicitation: "违规留联系方式",
};

const CLIENT_SENDER_ID = `mp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

function createFreshRoomState() {
  return {
    loading: false,
    errorMsg: "",
    loggedIn: false,
    pool: null,
    me: null,
    candidates: [],
    messages: [],
    rules: {
      high_score_limits: { "1": 3, "2": 2, "3": 1 },
      max_photos_per_member: 2,
      default_burn_ttl_sec: 8,
    },
    countdownSec: 0,
    mobilePane: "stage", // stage | chat | me
    confirmingLeave: false,
    leaving: false,
    advancing: false,
    chatDraft: "",
    sendingChat: false,
    round2Draft: "",
    round2LoadedFromServer: false,
    savingRound2: false,
    upload: {
      status: "idle", // idle | scanning | approved | blocked | error
      message: "",
      aiModel: "",
      caption: "",
      ttlSec: 8,
      lastFile: null,
    },
    ratingDrafts: {}, // member_uid -> { score, tags, note, saving }
    confirmingPairUid: "",
    lastSyncedTreeholePostUid: "",
    inviteManage: {
      open: false,
      codeDraft: "",
      hiddenDraft: false,
      saving: false,
      errorMsg: "",
    },
  };
}

const state = {
  initialized: false,
  tabActive: false,
  authEpoch: 1,
  lastAccountKey: "guest",
  inFlightLobbyReq: null,
  deps: {
    showToast: null,
    onCountChange: null,
    trackEvent: null,
    getUserProfile: null,
  },
  view: "lobby", // "lobby" | "room"
  rulesExpanded: false,
  filter: {
    city: "",
    status: "all", // all | open | active | ended
    gate: "all", // all | open | edu | age | invite
  },
  inviteLookup: {
    code: "",
    loading: false,
    errorMsg: "",
  },
  // 仅存当前会话内存（换号/登出即刻 clear，绝不写入 localStorage）：Map<pool_uid, invite_code>
  verifiedInviteCodes: new Map(),
  // V5.17.0 监听 mr:profile-updated 缓存的最新站内身份，严格绑定 accountKey：{ accountKey, profile } | null
  cachedProfile: null,
  lobby: {
    loading: false,
    loaded: false,
    errorMsg: "",
    loggedIn: false,
    myActivePoolUid: "",
    stats: {
      open_pools: 0,
      active_rounds: 0,
      total_active_members: 0,
      total_exchanged_pairs: 0,
    },
    pools: [],
  },
  waitlist: {
    city: "杭州",
    loading: false,
    loaded: false,
    errorMsg: "",
    data: null,
    selectedSlots: ["今晚 20:00", "明晚 20:00"],
    subscribeNext: true,
    confirming: false,
    leaving: false,
  },
  funnel: {
    city: "杭州",
    weeks: 8,
    loading: false,
    loaded: false,
    expanded: true,
    errorMsg: "",
    cohorts: [],
  },
  notifyPrompt: {
    show: false,
    text: "",
  },
  activePoolUid: "",
  room: createFreshRoomState(),
  realtime: {
    es: null,
    poolUid: "",
    connected: false,
    pollTimer: null,
    countdownTimer: null,
    debounceTimer: null,
    countdownRefreshFired: false,
  },
  burn: {
    open: false,
    stage: "confirm", // confirm | loading | viewing | burned | fused | error
    poolUid: "",
    photoUid: "",
    ownerMemberUid: "",
    ownerLabel: "",
    caption: "",
    ttlSec: 8,
    remainingMs: 0,
    startedAt: 0,
    watermarkText: "",
    aiModel: "",
    message: "",
    // 纯内存像素缓冲（绝不创建图像标签或 blob: URL），销毁时立即 fill(0) 并置 null
    cleanImageData: null,
    imgW: 0,
    imgH: 0,
    frameTick: 0,
    tickTimer: null,
    watermarkTimer: null,
    blurGraceTimer: null,
    openWinW: 0,
    openWinH: 0,
    guardsAttached: false,
  },
};

/* ==================== 安全转义与工具函数 ==================== */

export function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function notifyToast(msg, isErr = false) {
  if (!msg) return;
  if (typeof state.deps.showToast === "function") {
    state.deps.showToast(msg, isErr);
    return;
  }
  const el = document.getElementById("toast");
  if (el) {
    el.textContent = msg;
    el.classList.remove("hidden");
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 2800);
  }
}

function trackPoolEvent(name, meta = {}) {
  if (typeof state.deps.trackEvent === "function") {
    try {
      state.deps.trackEvent(name, meta);
    } catch (_) {}
  }
}

function getPlatformVisitorSessionSafe() {
  try {
    if (
      typeof sessionStorage !== "undefined" &&
      sessionStorage.getItem("oc_sso_tab_logged_out") === "1" &&
      !sessionStorage.getItem("oc_visitor_tok")
    ) {
      return { token: "", user: null, connected: false };
    }
  } catch (_) {}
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
  return { token: validTok, user, connected: Boolean(validTok) };
}

function fnv1a32(str, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

function deriveCurrentAccountKey(session = getPlatformVisitorSessionSafe()) {
  if (!session || !session.connected || !session.token) {
    return "guest";
  }
  const tok = String(session.token || "").trim();
  const rawSub = String(session.user?.sub || session.user?.id || "").trim();
  const effectiveSub =
    rawSub || (tok.startsWith("dev-mock:") ? tok.slice(9).trim() : "");
  const raw = `${tok}\u0000${effectiveSub}\u0000${tok.length}:${effectiveSub.length}`;
  return `acct_${fnv1a32(raw, 0x811c9dc5)}_${fnv1a32(raw, 0x9e3779b9)}`;
}

function closeAllPoolModalsAndWipeDom() {
  if (typeof document === "undefined") return;
  try {
    if (state.burn.open || state.burn.cleanImageData) {
      closeBurnModal();
    }
  } catch (_) {}
  const modalIds = [
    "mpCreatePoolModal",
    "mpJoinPoolModal",
    "mpMatchConfirmModal",
    "mpWaitlistJoinModal",
    "mpSyncTreeholeModal",
    "mpBurnPhotoModal",
  ];
  for (const id of modalIds) {
    const el = document.getElementById(id);
    if (el) {
      el.classList.add("hidden");
      el.innerHTML = "";
      delete el.dataset.pairUid;
      delete el.dataset.msgUid;
    }
  }
}

function purgeAccountBoundPoolState(
  nextAccountKey,
  { renderNow = true, keepActiveRoomTarget = false } = {}
) {
  const prevAccountKey = state.lastAccountKey;
  state.authEpoch += 1;
  state.lastAccountKey = nextAccountKey;
  state.inFlightLobbyReq = null;
  state.cachedProfile = null;
  state.verifiedInviteCodes.clear();
  if (prevAccountKey && prevAccountKey !== "guest") {
    try {
      sessionStorage.removeItem(PENDING_INVITE_SS_KEY);
    } catch (_) {}
  }
  state.inviteLookup = { code: "", loading: false, errorMsg: "" };
  state.notifyPrompt = { show: false, text: "" };
  disconnectRoomRealtime();
  closeAllPoolModalsAndWipeDom();
  state.room = createFreshRoomState();
  if (!keepActiveRoomTarget) {
    state.activePoolUid = "";
    state.view = "lobby";
  }
  state.waitlist.data = null;
  state.waitlist.loaded = false;
  state.waitlist.loading = false;
  state.waitlist.errorMsg = "";
  state.waitlist.confirming = false;
  state.waitlist.leaving = false;

  state.lobby.loggedIn = nextAccountKey !== "guest";
  state.lobby.myActivePoolUid = "";
  state.lobby.pools = [];
  state.lobby.loaded = false;
  state.lobby.loading = false;
  state.lobby.errorMsg = "";

  if (renderNow && typeof document !== "undefined") {
    renderPanel();
  }
}

function ensureAccountBoundarySync({ renderOnPurge = true } = {}) {
  const curKey = deriveCurrentAccountKey();
  if (state.initialized && curKey !== state.lastAccountKey) {
    const keepRoom = Boolean(state.tabActive && state.view === "room" && state.activePoolUid);
    purgeAccountBoundPoolState(curKey, {
      renderNow: renderOnPurge,
      keepActiveRoomTarget: keepRoom,
    });
  }
  return { epoch: state.authEpoch, accountKey: curKey };
}

function isEpochCurrent(reqEpoch) {
  ensureAccountBoundarySync({ renderOnPurge: true });
  return reqEpoch === state.authEpoch;
}

function isRoomEpochCurrent(reqEpoch, reqPoolUid) {
  if (!isEpochCurrent(reqEpoch)) return false;
  return Boolean(reqPoolUid && state.activePoolUid === reqPoolUid && state.view === "room");
}

function maskSubClientFallback(rawSub) {
  const s = String(rawSub || "").trim();
  if (!s) return "";
  if (s.startsWith("dev_mock_") && s.length > 9) {
    return `dev_***${s.slice(-4)}`;
  }
  if (s.length > 10) {
    return `${s.slice(0, 6)}…${s.slice(-4)}`;
  }
  if (s.length >= 5) {
    return `${s.slice(0, 3)}…${s.slice(-2)}`;
  }
  return s;
}

function isGenericOrAccountPlaceholderName(rawName) {
  const s = String(rawName || "").trim();
  if (!s) return true;
  const genericSet =
    ClarvyAi.GENERIC_PLATFORM_NAMES instanceof Set
      ? ClarvyAi.GENERIC_PLATFORM_NAMES
      : GENERIC_PLATFORM_NAMES_FALLBACK;
  if (genericSet.has(s) || genericSet.has(s.toLowerCase())) return true;
  if (/^MR-[A-Z0-9]{6}$/i.test(s)) return true;
  if (s.includes("…") || s.startsWith("dev_***") || s.startsWith("clv_")) return true;
  return false;
}

function getVisitorIdentityMeta() {
  ensureAccountBoundarySync({ renderOnPurge: false });
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    state.cachedProfile = null;
    return {
      connected: false,
      nickname: "",
      memberCode: "",
      maskedSub: "",
      idText: "",
      validAliasPrefill: "",
    };
  }
  const curKey = deriveCurrentAccountKey(session);
  const baseUser = session.user && typeof session.user === "object" ? session.user : {};
  let validCachedProf = null;
  if (
    state.cachedProfile &&
    state.cachedProfile.accountKey === curKey &&
    state.cachedProfile.profile &&
    typeof state.cachedProfile.profile === "object"
  ) {
    const cp = state.cachedProfile.profile;
    const memberConflict =
      baseUser.member_code && cp.member_code && String(baseUser.member_code) !== String(cp.member_code);
    if (!memberConflict) {
      validCachedProf = cp;
    } else {
      state.cachedProfile = null;
    }
  } else if (state.cachedProfile && state.cachedProfile.accountKey !== curKey) {
    state.cachedProfile = null;
  }

  const mergedUser = validCachedProf ? { ...baseUser, ...validCachedProf } : baseUser;

  const dispFromClarvy = String(ClarvyAi.formatVisitorDisplayName?.(mergedUser) || "").trim();
  const acctFromClarvy = ClarvyAi.formatVisitorAccountId?.(mergedUser) || {};
  const memberCode = String(acctFromClarvy.memberCode || mergedUser.member_code || "").trim();
  const fallbackSub =
    mergedUser.sub ||
    mergedUser.id ||
    (session.token.startsWith("dev-mock:") ? `dev_mock_${session.token.slice(9)}` : "");
  const maskedSub = String(
    acctFromClarvy.maskedSub ||
      mergedUser.masked_sub ||
      ClarvyAi.maskSubForDisplay?.(fallbackSub) ||
      maskSubClientFallback(fallbackSub)
  ).trim();

  const rawNick = String(
    mergedUser.nickname ||
      (!isGenericOrAccountPlaceholderName(dispFromClarvy) ? dispFromClarvy : "") ||
      mergedUser.displayName ||
      mergedUser.display_name ||
      mergedUser.name ||
      dispFromClarvy ||
      ""
  ).trim();

  const nickname =
    (!GENERIC_PLATFORM_NAMES_FALLBACK.has(rawNick) && rawNick) ||
    dispFromClarvy ||
    memberCode ||
    maskedSub ||
    "从简账号";
  const idText = memberCode || maskedSub || "";

  // 检查是否拥有有效站内昵称（2–16 字、非「从简用户/从简账号」等泛称或 ID 占位）
  const aliasCandidates = [
    mergedUser.nickname,
    dispFromClarvy,
    mergedUser.displayName,
    mergedUser.display_name,
    mergedUser.name,
  ];
  let validAliasPrefill = "";
  for (const cand of aliasCandidates) {
    const clean = String(cand || "").trim();
    if (!clean || isGenericOrAccountPlaceholderName(clean)) continue;
    const len = Array.from(clean).length;
    if (len >= 2 && len <= 16) {
      validAliasPrefill = clean;
      break;
    }
  }

  return {
    connected: true,
    nickname,
    memberCode,
    maskedSub,
    idText,
    validAliasPrefill,
  };
}

function resolvePreferredPoolAlias() {
  const idMeta = getVisitorIdentityMeta();
  if (idMeta.connected && idMeta.validAliasPrefill) {
    return idMeta.validAliasPrefill;
  }
  return pickRandomAlias();
}

function buildAuthHeaders(extra = {}, sessionSnapshot = null) {
  const headers = { ...extra };
  const session = sessionSnapshot || getPlatformVisitorSessionSafe();
  if (session.connected && session.token && !session.token.startsWith("oc-cc.")) {
    headers["X-OC-Visitor-Token"] = session.token;
    if (!session.user?._unverified_legacy) {
      const sub = String(session.user?.sub || session.user?.id || "").trim();
      if (sub) headers["X-OC-Visitor-Sub"] = sub;
      const dispName = String(ClarvyAi.formatVisitorDisplayName?.(session.user) || "").trim();
      if (dispName && dispName !== "从简账号" && dispName !== "从简用户") {
        try {
          headers["X-OC-Visitor-Name"] = encodeURIComponent(dispName.slice(0, 48));
        } catch (_) {}
      }
    }
  }
  return headers;
}

function buildScanRequestHeaders(sessionSnapshot = null) {
  const headers = buildAuthHeaders(
    {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    sessionSnapshot
  );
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

function parseEducationLevelClient(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return 0;
  if (/博士|phd|dr\b|博后/.test(s)) return 5;
  if (/硕士|研究生|研[一二三]|master|mba|mpa|emba/.test(s)) return 4;
  if (/本科|学士|一本|二本|三本|985|211|双一流|bachelor/.test(s)) return 3;
  if (/大专|专科|高职/.test(s)) return 2;
  if (/高中|中专|职高|技校|初中|小学/.test(s)) return 1;
  return 0;
}

function getMinEduLabel(level) {
  const lv = Number(level || 0);
  const found = MIN_EDU_GATE_OPTIONS.find((o) => o.value === lv);
  return found ? found.short : "";
}

function normalizeInviteCodeClient(raw) {
  return String(raw || "")
    .trim()
    .replace(/[a-z]/g, (c) => c.toUpperCase());
}

function generateRandomInviteCode(len = 6) {
  const chars = INVITE_CODE_ALPHABET;
  let out = "";
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(len);
    crypto.getRandomValues(buf);
    for (let i = 0; i < len; i += 1) {
      out += chars[buf[i] % chars.length];
    }
    return out;
  }
  for (let i = 0; i < len; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function copyTextWithFeedback(text, successMsg, fallbackPrefix = "请手动复制：") {
  const val = String(text || "");
  if (!val) return;
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(val).then(
      () => notifyToast(successMsg),
      () => fallbackCopyText(val, successMsg, fallbackPrefix)
    );
    return;
  }
  fallbackCopyText(val, successMsg, fallbackPrefix);
}

function fallbackCopyText(val, successMsg, fallbackPrefix) {
  try {
    const ta = document.createElement("textarea");
    ta.value = val;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.pointerEvents = "none";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    if (ok) {
      notifyToast(successMsg);
      return;
    }
  } catch (_) {}
  notifyToast(`${fallbackPrefix}${val}`);
}

function buildPoolInviteShareLink(poolUid, inviteCode = "") {
  try {
    const u = new URL(window.location.href);
    u.search = "";
    u.hash = "";
    u.searchParams.set("tab", "pool");
    if (poolUid) u.searchParams.set("pool_uid", poolUid);
    const norm = normalizeInviteCodeClient(inviteCode);
    if (norm) u.searchParams.set("invite", norm);
    return u.toString();
  } catch (_) {
    const base = `?tab=pool&pool_uid=${encodeURIComponent(poolUid || "")}`;
    const norm = normalizeInviteCodeClient(inviteCode);
    return norm ? `${base}&invite=${encodeURIComponent(norm)}` : base;
  }
}

function stripInviteParamsFromAddressBar() {
  try {
    const u = new URL(window.location.href);
    let changed = false;
    if (u.searchParams.has("invite")) {
      u.searchParams.delete("invite");
      changed = true;
    }
    if (u.searchParams.has("pool_invite")) {
      u.searchParams.delete("pool_invite");
      changed = true;
    }
    if (changed && window.history?.replaceState) {
      const next = `${u.pathname}${u.search}${u.hash}`;
      window.history.replaceState(null, "", next);
    }
  } catch (_) {}
}

function savePendingInviteForOAuth(poolUid, inviteCode) {
  const norm = normalizeInviteCodeClient(inviteCode);
  if (!norm) return;
  try {
    sessionStorage.setItem(
      PENDING_INVITE_SS_KEY,
      JSON.stringify({
        pool_uid: String(poolUid || "").trim(),
        invite_code: norm,
        saved_at: Date.now(),
      })
    );
  } catch (_) {}
}

function consumePendingInviteAfterOAuth(targetPoolUid = "") {
  try {
    const raw = sessionStorage.getItem(PENDING_INVITE_SS_KEY);
    if (!raw) return "";
    sessionStorage.removeItem(PENDING_INVITE_SS_KEY);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return "";
    const code = normalizeInviteCodeClient(parsed.invite_code);
    const savedUid = String(parsed.pool_uid || "").trim();
    if (!code) return "";
    if (targetPoolUid && savedUid && savedUid !== targetPoolUid) {
      return "";
    }
    const storeUid = targetPoolUid || savedUid;
    if (storeUid) {
      state.verifiedInviteCodes.set(storeUid, code);
    }
    return code;
  } catch (_) {
    try {
      sessionStorage.removeItem(PENDING_INVITE_SS_KEY);
    } catch (_) {}
    return "";
  }
}

function hasStrictAgeGate(pool) {
  return Boolean(pool?.strict_age_gate);
}

function getPoolMinEduLevel(pool) {
  const lv = Number(pool?.min_edu_level || 0);
  return [2, 3, 4, 5].includes(lv) ? lv : 0;
}

function hasPoolAdmissionGate(pool) {
  return hasStrictAgeGate(pool) || getPoolMinEduLevel(pool) > 0;
}

function getPoolGateLogic(pool) {
  return pool?.gate_logic === "any" && hasStrictAgeGate(pool) && getPoolMinEduLevel(pool) > 0
    ? "any"
    : "all";
}

function evaluateClientAdmissionGate(pool, { age, education }) {
  const hasAgeGate = hasStrictAgeGate(pool);
  const minEdu = getPoolMinEduLevel(pool);
  const hasEduGate = minEdu > 0;
  const ageMin = Number(pool?.age_min || 22);
  const ageMax = Number(pool?.age_max || 38);
  const numAge = Number(age);
  const ageValid = Number.isFinite(numAge) && numAge >= 18 && numAge <= 80;
  const ageOk = !hasAgeGate || (ageValid && numAge >= ageMin && numAge <= ageMax);
  const eduLv = parseEducationLevelClient(education);
  const eduOk = !hasEduGate || eduLv >= minEdu;
  const logic = getPoolGateLogic(pool);
  const eduLabel = pool?.min_edu_label || getMinEduLabel(minEdu);

  const passed = logic === "any" ? ageOk || eduOk : ageOk && eduOk;
  const failReasons = [];
  if (hasAgeGate && !ageOk) {
    failReasons.push(`年龄须在 ${ageMin}–${ageMax} 岁之间（当前 ${ageValid ? `${numAge} 岁` : "未填"}）`);
  }
  if (hasEduGate && !eduOk) {
    failReasons.push(`学历须「${eduLabel}」（当前「${education || "未选择"}」）`);
  }

  const reqParts = [];
  if (hasAgeGate) reqParts.push(`限 ${ageMin}–${ageMax} 岁`);
  if (hasEduGate) reqParts.push(eduLabel);
  const reqText = reqParts.join(logic === "any" ? " 或 " : " 且 ");

  return {
    hasGate: hasAgeGate || hasEduGate,
    hasAgeGate,
    hasEduGate,
    ageOk,
    eduOk,
    logic,
    passed,
    reqText,
    failReasons,
  };
}

function triggerLogin(reason = "请先一键登录从简账号，即可报名入池、发起同城专场与安全互动") {
  notifyToast(reason);
  trackPoolEvent("pool_auth_prompt", { reason });
  const poolUid = state.activePoolUid || "";
  const modalInvite = document.getElementById("mpJoinInviteCode")?.value || "";
  const verifiedInvite = (poolUid && state.verifiedInviteCodes.get(poolUid)) || "";
  const pendingCode = normalizeInviteCodeClient(modalInvite || verifiedInvite || state.inviteLookup.code);
  if (pendingCode) {
    savePendingInviteForOAuth(poolUid, pendingCode);
  }
  ClarvyAi.startPlatformOAuthLogin?.({
    returnTab: "pool",
    returnCtx: { tab: "pool", returnTab: "pool", pool_uid: poolUid },
  })?.catch?.(() => {});
}

async function apiJson(path, options = {}) {
  const method = options.method || "GET";
  let headers;
  let credentials;
  if (options.frozenAuth && typeof options.frozenAuth === "object") {
    headers = { ...options.frozenAuth.headers, ...(options.headers || {}) };
    credentials = options.frozenAuth.credentials || "omit";
  } else {
    const session = options.session || getPlatformVisitorSessionSafe();
    const isAuthenticated = Boolean(
      session.connected && session.token && !session.token.startsWith("oc-cc.")
    );
    // R1：游客态显式 credentials: "omit"，绝不借用同浏览器另一标签 B 的共享 mr_vtok Cookie
    credentials = isAuthenticated ? "same-origin" : "omit";
    headers = options.useScanHeaders
      ? buildScanRequestHeaders(session)
      : buildAuthHeaders(
          {
            Accept: "application/json",
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...(options.headers || {}),
          },
          session
        );
  }
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    credentials,
    cache: "no-store",
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch (_) {
    data = null;
  }
  return { ok: res.ok && data?.ok !== false, status: res.status, data };
}

function parseTimestampMs(raw) {
  if (!raw) return 0;
  if (typeof raw === "number") return raw < 1e12 ? raw * 1000 : raw;
  const s = String(raw).trim();
  if (!s) return 0;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) {
    const ms = Date.parse(`${s.replace(" ", "T")}Z`);
    if (Number.isFinite(ms)) return ms;
  }
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : 0;
}

function formatShortTime(raw) {
  const ms = parseTimestampMs(raw);
  if (!ms) return "";
  const d = new Date(ms);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  return isToday ? `今日 ${hh}:${mi}` : `${mm}-${dd} ${hh}:${mi}`;
}

function formatRelativeTime(raw) {
  const ms = parseTimestampMs(raw);
  if (!ms) return "刚刚";
  const diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diff < 45) return "刚刚";
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  return formatShortTime(raw);
}

function formatClockSec(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function formatBeijingNowClock() {
  try {
    const fmt = new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    return fmt.format(new Date()).replace(/\//g, "-");
  } catch (_) {
    return new Date().toISOString().slice(0, 19).replace("T", " ");
  }
}

function getPoolStatusMeta(status, currentRound) {
  if (status === "recruiting") return { label: "报名候场中", cls: "mp-badge-recruiting" };
  if (status === "round_1") return { label: "第 1 轮 · 破冰初印象", cls: "mp-badge-live" };
  if (status === "round_2") return { label: "第 2 轮 · 深度问答", cls: "mp-badge-live" };
  if (status === "round_3") return { label: "第 3 轮 · 终局告白", cls: "mp-badge-live" };
  if (status === "ended") return { label: "已结营", cls: "mp-badge-ended" };
  if (status === "cancelled") return { label: "已流局解散", cls: "mp-badge-ended" };
  if (currentRound > 0) return { label: `第 ${currentRound} 轮进行中`, cls: "mp-badge-live" };
  return { label: String(status || "开放中"), cls: "mp-badge-recruiting" };
}

function pickRandomAlias(current = "") {
  const candidates = ALIAS_POOL.filter((a) => a !== current);
  return candidates[Math.floor(Math.random() * candidates.length)] || "西湖晚风";
}

function defaultScheduledDatetimeLocal() {
  const d = new Date(Date.now() + 30 * 60 * 1000);
  d.setSeconds(0, 0);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/* ==================== 图片离线 <canvas> 压缩去 EXIF ==================== */

function estimateDataUrlBytes(dataUrl) {
  const s = String(dataUrl || "");
  const idx = s.indexOf(",");
  if (idx === -1) return 0;
  const b64 = s.slice(idx + 1);
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - pad);
}

function validateSelectedImageFile(file) {
  if (!file || typeof file !== "object") {
    return { ok: false, error: "未能读取所选图片文件，请重新选择。" };
  }
  const name = String(file.name || "").trim();
  const mime = String(file.type || "").trim().toLowerCase();
  if (mime === "image/svg+xml" || /\.svgz?$/i.test(name)) {
    return { ok: false, error: "严禁上传 SVG 矢量图，请选择 JPG、PNG 或 WebP 静态照片。" };
  }
  if (mime === "image/gif" || /\.gif$/i.test(name)) {
    return { ok: false, error: "不支持 GIF 动图，请选择 JPG、PNG 或 WebP 静态照片。" };
  }
  if (REJECTED_IMAGE_EXT_RE.test(name)) {
    return { ok: false, error: "仅支持 JPG、PNG、WebP 静态图片格式。" };
  }
  if (mime && !ALLOWED_IMAGE_MIMES.has(mime)) {
    return { ok: false, error: "仅支持 JPG、PNG、WebP 静态图片格式。" };
  }
  if (!mime && !ALLOWED_IMAGE_EXT_RE.test(name)) {
    return { ok: false, error: "仅支持 JPG、PNG、WebP 静态图片格式。" };
  }
  if (Number(file.size || 0) > 18 * 1024 * 1024) {
    return { ok: false, error: "原图超过 18 MB，请选择更轻量的生活照。" };
  }
  return { ok: true };
}

function decodeFileToImageEl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取本地图片失败"));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("图片已损坏或无法解码，请更换 JPG/PNG/WebP 图片"));
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

async function compressAndStripExifForPool(file) {
  const valid = validateSelectedImageFile(file);
  if (!valid.ok) throw new Error(valid.error);

  let source = null;
  let srcW = 0;
  let srcH = 0;
  let closeBitmap = false;

  if (typeof createImageBitmap === "function") {
    try {
      source = await createImageBitmap(file);
      srcW = source.width || 0;
      srcH = source.height || 0;
      closeBitmap = true;
    } catch (_) {
      source = null;
    }
  }
  if (!source || !srcW || !srcH) {
    const imgEl = await decodeFileToImageEl(file);
    source = imgEl;
    srcW = imgEl.naturalWidth || imgEl.width || 0;
    srcH = imgEl.naturalHeight || imgEl.height || 0;
  }
  if (!srcW || !srcH) {
    if (closeBitmap && typeof source?.close === "function") source.close();
    throw new Error("无法识别图片尺寸，请更换正常的 JPG/PNG/WebP 照片。");
  }

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    if (closeBitmap && typeof source?.close === "function") source.close();
    throw new Error("当前浏览器不支持画布压缩，请升级浏览器后重试。");
  }

  const scale = Math.min(1, IMAGE_MAX_EDGE_PX / Math.max(srcW, srcH));
  let targetW = Math.max(1, Math.round(srcW * scale));
  let targetH = Math.max(1, Math.round(srcH * scale));

  const renderJpeg = (w, h, quality) => {
    canvas.width = w;
    canvas.height = h;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, w, h);
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    return { dataUrl, byteSize: estimateDataUrlBytes(dataUrl), width: w, height: h };
  };

  try {
    let res = renderJpeg(targetW, targetH, 0.82);
    if (res.byteSize > IMAGE_TARGET_MAX_BYTES) {
      res = renderJpeg(targetW, targetH, 0.68);
    }
    let rounds = 0;
    while (res.byteSize > IMAGE_TARGET_MAX_BYTES && rounds < 3) {
      rounds += 1;
      targetW = Math.max(320, Math.round(targetW * 0.8));
      targetH = Math.max(320, Math.round(targetH * 0.8));
      const q = rounds === 1 ? 0.68 : rounds === 2 ? 0.62 : 0.56;
      res = renderJpeg(targetW, targetH, q);
    }
    if (res.byteSize < 100) {
      throw new Error("图片数据过小或无效，请更换图片。");
    }
    if (res.byteSize > IMAGE_HARD_MAX_BYTES) {
      throw new Error("图片压缩后仍超出体积限制，请裁剪后重试。");
    }
    return res;
  } finally {
    if (closeBitmap && typeof source?.close === "function") {
      try {
        source.close();
      } catch (_) {}
    }
    canvas.width = 1;
    canvas.height = 1;
  }
}

/* ==================== 实时通道 SSE & 保底轮询 ==================== */

function getRealtimeRoomUrl(poolUid) {
  return `/__oc_realtime/${encodeURIComponent(`match-pool-${poolUid}`)}`;
}

async function broadcastPoolSync(poolUid, type) {
  if (!poolUid) return;
  try {
    await fetch(getRealtimeRoomUrl(poolUid), {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "pool_sync",
        data: { type, ts: Date.now() },
        sender: CLIENT_SENDER_ID,
      }),
    });
  } catch (_) {}
}

function disconnectRoomRealtime() {
  const rt = state.realtime;
  if (rt.es) {
    try {
      rt.es.close();
    } catch (_) {}
    rt.es = null;
  }
  if (rt.pollTimer) {
    clearInterval(rt.pollTimer);
    rt.pollTimer = null;
  }
  if (rt.countdownTimer) {
    clearInterval(rt.countdownTimer);
    rt.countdownTimer = null;
  }
  if (rt.debounceTimer) {
    clearTimeout(rt.debounceTimer);
    rt.debounceTimer = null;
  }
  rt.connected = false;
  rt.poolUid = "";
  rt.countdownRefreshFired = false;
}

function scheduleDebouncedRoomRefresh(poolUid) {
  if (!poolUid || state.view !== "room" || state.activePoolUid !== poolUid) return;
  if (state.burn.open) return;
  if (state.realtime.debounceTimer) {
    clearTimeout(state.realtime.debounceTimer);
  }
  state.realtime.debounceTimer = setTimeout(() => {
    state.realtime.debounceTimer = null;
    if (state.tabActive && state.view === "room" && state.activePoolUid === poolUid && !state.burn.open) {
      loadPoolRoom(poolUid, { silent: true });
    }
  }, 350);
}

function connectRoomRealtime(poolUid) {
  if (!poolUid) return;
  if (state.realtime.poolUid === poolUid && state.realtime.es) {
    return;
  }
  disconnectRoomRealtime();
  state.realtime.poolUid = poolUid;

  if (typeof EventSource !== "undefined") {
    try {
      const es = new EventSource(getRealtimeRoomUrl(poolUid));
      state.realtime.es = es;
      es.onopen = () => {
        state.realtime.connected = true;
        updateLiveDotUi();
      };
      const handleEvent = (ev) => {
        try {
          const parsed = ev?.data ? JSON.parse(ev.data) : null;
          if (parsed?.sender && parsed.sender === CLIENT_SENDER_ID) return;
        } catch (_) {}
        scheduleDebouncedRoomRefresh(poolUid);
      };
      es.addEventListener("pool_sync", handleEvent);
      es.onmessage = handleEvent;
      es.onerror = () => {
        state.realtime.connected = false;
        updateLiveDotUi();
      };
    } catch (_) {
      state.realtime.connected = false;
    }
  }

  // 保底 15 秒轻量静默刷新（仅在页面可见且未打开阅后即焚弹窗时执行）
  state.realtime.pollTimer = setInterval(() => {
    if (
      state.tabActive &&
      state.view === "room" &&
      state.activePoolUid === poolUid &&
      !document.hidden &&
      !state.burn.open
    ) {
      loadPoolRoom(poolUid, { silent: true });
    }
  }, 15000);

  // 本地 1 秒平滑倒计时（不打接口）
  state.realtime.countdownTimer = setInterval(() => {
    if (state.view !== "room" || !state.room.pool) return;
    const st = state.room.pool.status;
    if (st === "round_1" || st === "round_2" || st === "round_3") {
      if (state.room.countdownSec > 0) {
        state.room.countdownSec -= 1;
        state.realtime.countdownRefreshFired = false;
        const el = document.getElementById("mpRoundCountdownText");
        if (el) {
          el.textContent = formatClockSec(state.room.countdownSec);
        }
      } else if (!state.realtime.countdownRefreshFired && !state.burn.open) {
        state.realtime.countdownRefreshFired = true;
        scheduleDebouncedRoomRefresh(poolUid);
      }
    }
  }, 1000);
}

function updateLiveDotUi() {
  const el = document.getElementById("mpRealtimeBadgeText");
  if (el) {
    el.textContent = state.realtime.connected ? "实时同步中" : "自动同步中";
  }
}

/* ==================== 数据拉取（大厅 & 池内活动室） ==================== */

function resetRoomTransientState() {
  state.room.mobilePane = "stage";
  state.room.confirmingLeave = false;
  state.room.round2LoadedFromServer = false;
  state.room.round2Draft = "";
  state.room.lastSyncedTreeholePostUid = "";
  state.room.upload = { status: "idle", message: "", aiModel: "", caption: "", ttlSec: 8, lastFile: null };
  state.room.ratingDrafts = {};
  state.room.inviteManage = { open: false, codeDraft: "", hiddenDraft: false, saving: false, errorMsg: "" };
}

async function loadWaitlistStatus(city = state.waitlist.city, { silent = true } = {}) {
  const { epoch: reqEpoch } = ensureAccountBoundarySync();
  const cleanCity = String(city || "杭州").trim() || "杭州";
  state.waitlist.city = cleanCity;
  if (!silent) {
    state.waitlist.loading = true;
    state.waitlist.errorMsg = "";
    if (state.tabActive && state.view === "lobby") renderPanelPreservingFocus();
  }
  try {
    const res = await apiJson(`/waitlist/status?city=${encodeURIComponent(cleanCity)}`);
    if (!isEpochCurrent(reqEpoch)) return;
    if (res.ok && res.data) {
      state.waitlist.data = res.data;
      state.waitlist.loaded = true;
      state.waitlist.errorMsg = "";
    } else if (!silent) {
      state.waitlist.errorMsg = res.data?.message || "暂时无法读取异步候场队列状态。";
    }
  } catch (_) {
    if (!isEpochCurrent(reqEpoch)) return;
    if (!silent) {
      state.waitlist.errorMsg = "网络连接异常，读取候场状态失败。";
    }
  } finally {
    if (isEpochCurrent(reqEpoch)) {
      state.waitlist.loading = false;
      if (state.tabActive && state.view === "lobby") {
        renderPanelPreservingFocus();
      }
    }
  }
}

async function loadFunnelMetrics(city = state.funnel.city, { silent = true } = {}) {
  const { epoch: reqEpoch } = ensureAccountBoundarySync();
  const cleanCity = String(city || "杭州").trim() || "杭州";
  state.funnel.city = cleanCity;
  if (!silent) {
    state.funnel.loading = true;
    state.funnel.errorMsg = "";
  }
  try {
    const res = await apiJson(
      `/funnel-metrics?weeks=${encodeURIComponent(state.funnel.weeks)}&city=${encodeURIComponent(cleanCity)}`
    );
    if (!isEpochCurrent(reqEpoch)) return;
    if (res.ok && res.data) {
      state.funnel.cohorts = Array.isArray(res.data.cohorts) ? res.data.cohorts : [];
      state.funnel.loaded = true;
      state.funnel.errorMsg = "";
    } else if (!silent) {
      state.funnel.errorMsg = res.data?.message || "暂未获取到漏斗统计数据。";
    }
  } catch (_) {
    if (!isEpochCurrent(reqEpoch)) return;
    if (!silent) {
      state.funnel.errorMsg = "网络异常，漏斗看板加载失败。";
    }
  } finally {
    if (isEpochCurrent(reqEpoch)) {
      state.funnel.loading = false;
      if (state.tabActive && state.view === "lobby") {
        renderPanelPreservingFocus();
      }
    }
  }
}

export async function loadMatchPoolLobby({ silent = false } = {}) {
  const { epoch: reqEpoch } = ensureAccountBoundarySync();
  if (!silent) {
    state.tabActive = true;
    state.lobby.loading = true;
    state.lobby.errorMsg = "";
    if (state.view === "lobby") {
      renderPanel();
    }
  }

  const qs = new URLSearchParams();
  if (state.filter.city) qs.set("city", state.filter.city);
  if (state.filter.status && state.filter.status !== "all") qs.set("status", state.filter.status);
  if (state.filter.gate && state.filter.gate !== "all") qs.set("gate", state.filter.gate);
  const queryStr = qs.toString() ? `?${qs.toString()}` : "";
  const inFlightKey = `${reqEpoch}:${queryStr}`;

  if (state.inFlightLobbyReq && state.inFlightLobbyReq.key === inFlightKey) {
    return state.inFlightLobbyReq.promise;
  }

  const targetPilotCity = state.filter.city || state.waitlist.city || "杭州";
  // 并行静默拉取异步候场状态与周度漏斗看板，不阻塞池列表首屏
  loadWaitlistStatus(targetPilotCity, { silent: true });
  loadFunnelMetrics(targetPilotCity, { silent: true });

  const runPromise = (async () => {
    try {
      const res = await apiJson(`/list${queryStr}`);
      if (!isEpochCurrent(reqEpoch)) return;
      if (res.ok && res.data) {
        state.lobby.loggedIn = Boolean(res.data.logged_in);
        state.lobby.myActivePoolUid = String(res.data.my_active_pool_uid || "");
        state.lobby.stats = {
          open_pools: Number(res.data.stats?.open_pools || 0),
          active_rounds: Number(res.data.stats?.active_rounds || 0),
          total_active_members: Number(res.data.stats?.total_active_members || 0),
          total_exchanged_pairs: Number(res.data.stats?.total_exchanged_pairs || 0),
        };
        state.lobby.pools = Array.isArray(res.data.pools) ? res.data.pools : [];
        state.lobby.loaded = true;
        state.lobby.errorMsg = "";
        const activeTotal = state.lobby.stats.open_pools + state.lobby.stats.active_rounds;
        if (typeof state.deps.onCountChange === "function") {
          state.deps.onCountChange(activeTotal);
        }
      } else if (!silent) {
        state.lobby.errorMsg = res.data?.message || "加载同城相亲池列表失败，请稍后重试。";
      }
    } catch (_) {
      if (!isEpochCurrent(reqEpoch)) return;
      if (!silent) {
        state.lobby.errorMsg = "网络连接异常，暂时无法获取同城相亲池列表。";
      }
    } finally {
      if (state.inFlightLobbyReq && state.inFlightLobbyReq.key === inFlightKey) {
        state.inFlightLobbyReq = null;
      }
      if (isEpochCurrent(reqEpoch)) {
        state.lobby.loading = false;
        if (state.tabActive && state.view === "lobby") {
          renderPanel();
        }
      }
    }
  })();

  state.inFlightLobbyReq = { key: inFlightKey, promise: runPromise };
  return runPromise;
}

async function loadPoolRoom(poolUid, { silent = false } = {}) {
  const reqPoolUid = String(poolUid || "").trim();
  if (!reqPoolUid) return;
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: false });
  if (state.activePoolUid !== reqPoolUid) {
    state.room = createFreshRoomState();
  }
  state.activePoolUid = reqPoolUid;
  state.view = "room";
  if (!silent) {
    state.tabActive = true;
    state.room.loading = true;
    state.room.errorMsg = "";
    renderPanel();
  }

  try {
    const res = await apiJson(`/${encodeURIComponent(reqPoolUid)}`);
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    if (!res.ok || !res.data?.pool) {
      state.room.pool = null;
      state.room.me = null;
      state.room.candidates = [];
      state.room.messages = [];
      if (!silent) {
        state.room.errorMsg = res.data?.message || "无法加载该相亲池详情，可能已解散或不存在。";
      }
      return;
    }
    const data = res.data;
    state.room.loggedIn = Boolean(data.logged_in);
    state.room.pool = data.pool;
    state.room.me = data.me || null;
    state.room.candidates = Array.isArray(data.candidates) ? data.candidates : [];
    state.room.messages = Array.isArray(data.messages) ? data.messages : [];
    if (data.rules) state.room.rules = data.rules;
    state.room.countdownSec = Math.max(0, Number(data.pool.round_remaining_sec || 0));
    state.room.errorMsg = "";

    // 同步我的第 2 轮问答（不覆盖用户正在编辑的草稿）
    if (state.room.me?.round2_answer && !state.room.round2LoadedFromServer) {
      state.room.round2Draft = state.room.me.round2_answer;
      state.room.round2LoadedFromServer = true;
    }

    // 初始化/合并候选人打分草稿（保留未提交的编辑）
    for (const c of state.room.candidates) {
      const prev = state.room.ratingDrafts[c.member_uid];
      if (!prev || !prev.dirty) {
        state.room.ratingDrafts[c.member_uid] = {
          score: Number(c.my_rating?.score || 0),
          tags: Array.isArray(c.my_rating?.impression_tags) ? [...c.my_rating.impression_tags] : [],
          note: String(c.my_rating?.note || ""),
          dirty: false,
          saving: false,
        };
      }
    }

    if (state.tabActive && state.view === "room" && state.activePoolUid === reqPoolUid) {
      connectRoomRealtime(reqPoolUid);
    }
  } catch (_) {
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    if (!silent) {
      state.room.errorMsg = "网络连接异常，加载池内活动室失败。";
    }
  } finally {
    if (isRoomEpochCurrent(reqEpoch, reqPoolUid)) {
      state.room.loading = false;
      if (state.tabActive && state.view === "room") {
        renderPanelPreservingFocus();
      }
    }
  }
}

export async function openPoolByDeepLink({ poolUid = "", inviteCode = "" } = {}) {
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: false });
  state.tabActive = true;
  // 立即剥离地址栏中的 invite / pool_invite 参数，防止邀约口令滞留浏览器历史记录
  stripInviteParamsFromAddressBar();

  const cleanUid = String(poolUid || "").trim();
  let cleanInvite = normalizeInviteCodeClient(inviteCode);
  const restoredInvite = consumePendingInviteAfterOAuth(cleanUid);
  if (!cleanInvite && restoredInvite) {
    cleanInvite = restoredInvite;
  }

  if (cleanUid) {
    if (cleanInvite) {
      state.verifiedInviteCodes.set(cleanUid, cleanInvite);
    }
    state.room = createFreshRoomState();
    await loadPoolRoom(cleanUid, { silent: false });
    if (isEpochCurrent(reqEpoch)) {
      loadMatchPoolLobby({ silent: true });
    }
    return { ok: true, pool_uid: cleanUid };
  }

  if (cleanInvite) {
    state.view = "lobby";
    state.inviteLookup.code = cleanInvite;
    state.inviteLookup.loading = true;
    state.inviteLookup.errorMsg = "";
    renderPanel();
    try {
      const res = await apiJson("/resolve-invite", {
        method: "POST",
        body: { invite_code: cleanInvite },
      });
      if (!isEpochCurrent(reqEpoch)) return { ok: false, error: "account_changed" };
      if (res.ok && res.data?.pool_uid) {
        const targetUid = String(res.data.pool_uid);
        state.verifiedInviteCodes.set(targetUid, cleanInvite);
        state.inviteLookup.code = "";
        state.inviteLookup.errorMsg = "";
        state.inviteLookup.loading = false;
        state.room = createFreshRoomState();
        notifyToast("已通过邀约口令直达专场，报名时将自动预填口令！");
        await loadPoolRoom(targetUid, { silent: false });
        if (isEpochCurrent(reqEpoch)) {
          loadMatchPoolLobby({ silent: true });
        }
        return { ok: true, pool_uid: targetUid };
      }
      const errMsg = res.data?.message || "未找到该邀约口令对应的进行中专场，请核对口令。";
      state.inviteLookup.errorMsg = errMsg;
      state.inviteLookup.loading = false;
      notifyToast(errMsg, true);
      await loadMatchPoolLobby({ silent: false });
      return { ok: false, error: errMsg };
    } catch (_) {
      if (!isEpochCurrent(reqEpoch)) return { ok: false, error: "account_changed" };
      const errMsg = "网络连接异常，口令解析失败，请稍后重试。";
      state.inviteLookup.errorMsg = errMsg;
      state.inviteLookup.loading = false;
      notifyToast(errMsg, true);
      await loadMatchPoolLobby({ silent: false });
      return { ok: false, error: errMsg };
    }
  }

  state.view = "lobby";
  await loadMatchPoolLobby({ silent: false });
  return { ok: true, pool_uid: "" };
}

export function leaveMatchPoolTab() {
  state.tabActive = false;
  disconnectRoomRealtime();
  if (state.burn.open) {
    closeBurnModal();
  }
}

export function onMatchPoolAuthChanged() {
  const curKey = deriveCurrentAccountKey();
  if (!state.initialized) {
    state.lastAccountKey = curKey;
    if (curKey === "guest") {
      state.cachedProfile = null;
      state.verifiedInviteCodes.clear();
    }
    return;
  }
  const prevPoolUid = state.view === "room" ? state.activePoolUid : "";
  const keepRoom = Boolean(state.tabActive && state.view === "room" && prevPoolUid);
  // 换号/登出/登录：立即递增 authEpoch，同步彻底清零房间、联系方式、口令、候场、弹窗与缓存，并重绘干净空壳
  purgeAccountBoundPoolState(curKey, {
    renderNow: true,
    keepActiveRoomTarget: keepRoom,
  });
  if (state.tabActive) {
    if (keepRoom && prevPoolUid) {
      loadPoolRoom(prevPoolUid, { silent: false });
    } else {
      loadMatchPoolLobby({ silent: false });
    }
  } else {
    loadMatchPoolLobby({ silent: true });
  }
}

/* ==================== 保留焦点的重绘助手 ==================== */

function renderPanelPreservingFocus() {
  const panel = document.getElementById("panel-pool");
  if (!panel) return;
  const active = document.activeElement;
  let focusKey = "";
  let selStart = null;
  let selEnd = null;
  if (active && panel.contains(active) && active.dataset?.focusKey) {
    focusKey = active.dataset.focusKey;
    try {
      selStart = active.selectionStart;
      selEnd = active.selectionEnd;
    } catch (_) {}
  }

  const chatFeedBefore = document.getElementById("mpChatFeed");
  const wasNearBottom = chatFeedBefore
    ? chatFeedBefore.scrollHeight - chatFeedBefore.scrollTop - chatFeedBefore.clientHeight < 60
    : true;

  renderPanel();

  const chatFeedAfter = document.getElementById("mpChatFeed");
  if (chatFeedAfter && wasNearBottom) {
    chatFeedAfter.scrollTop = chatFeedAfter.scrollHeight;
  }

  if (focusKey) {
    const target = panel.querySelector(`[data-focus-key="${CSS.escape(focusKey)}"]`);
    if (target) {
      target.focus({ preventScroll: true });
      if (selStart !== null && typeof target.setSelectionRange === "function") {
        try {
          target.setSelectionRange(selStart, selEnd ?? selStart);
        } catch (_) {}
      }
    }
  }
}

/* ==================== 主视图渲染（大厅 vs 活动室） ==================== */

function renderPanel() {
  const panel = document.getElementById("panel-pool");
  if (!panel) return;
  if (state.view === "room" && state.activePoolUid) {
    panel.innerHTML = renderRoomHtml();
  } else {
    panel.innerHTML = renderLobbyHtml();
  }
}

function renderIdentityBarHtml() {
  const idMeta = getVisitorIdentityMeta();
  if (!idMeta.connected) return "";
  return `
    <section class="mp-identity-bar" id="mpIdentityBar" aria-label="同城相亲池当前登录身份">
      <div class="mp-identity-main">
        <span class="mp-live-dot" aria-hidden="true"></span>
        <span class="mp-identity-label">当前身份：<strong class="mp-identity-nick">${escapeHtml(idMeta.nickname)}</strong></span>
        ${
          idMeta.idText
            ? `<span class="mp-identity-sep" aria-hidden="true">·</span><span class="mp-identity-id mp-tabular">ID: ${escapeHtml(idMeta.idText)}</span>`
            : ""
        }
      </div>
      <button
        type="button"
        class="mp-identity-edit-btn"
        data-mp-action="open-profile-hub"
      >修改昵称 / 个人中心</button>
    </section>
  `;
}

function renderNotifyOptinBannerHtml() {
  if (!state.notifyPrompt.show) return "";
  if (getNotifyPermissionState() !== "default") return "";
  return `
    <section class="mp-notify-optin-bar" role="status" aria-live="polite">
      <div class="mp-notify-optin-text">
        <strong>🔔 ${escapeHtml(state.notifyPrompt.text || "报名成功！是否开启脱敏提醒？")}</strong>
        <span>锁屏仅显示「新提醒」及无敏感词提示，绝不出现相亲、城市、场次或对象昵称。</span>
      </div>
      <div class="mp-notify-optin-actions">
        <button type="button" id="mpEnableNotifyBtn" class="mp-btn mp-btn-primary mp-btn-sm" data-mp-action="enable-notify">开启脱敏提醒</button>
        <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-action="dismiss-notify-prompt">暂不需要</button>
      </div>
    </section>
  `;
}

function renderWaitlistPanelHtml() {
  const wl = state.waitlist;
  const data = wl.data || {};
  const city = wl.city || "杭州";
  const isPilot = city === "杭州";
  const wMale = Math.max(0, Number(data.waiting_male_count || 0));
  const wFemale = Math.max(0, Number(data.waiting_female_count || 0));
  const needM = data.needed_male !== undefined ? Math.max(0, Number(data.needed_male)) : Math.max(0, 2 - wMale);
  const needF = data.needed_female !== undefined ? Math.max(0, Number(data.needed_female)) : Math.max(0, 2 - wFemale);
  const ready = Boolean(data.ready_to_start || (needM === 0 && needF === 0 && (wMale > 0 || wFemale > 0)));
  const rawMe = data.me && typeof data.me === "object" ? data.me : null;
  const meStatus = String(rawMe?.status || "").trim();
  const me =
    rawMe &&
    (meStatus === "waiting" ||
      meStatus === "confirm_pending" ||
      meStatus === "confirmed" ||
      (meStatus === "converted" && Boolean(rawMe.converted_pool_uid)))
      ? rawMe
      : null;

  let gapDesc = "";
  if (ready) {
    gapDesc = "已满足 2v2 保底成团条件，系统正在通知首批候场嘉宾确认出席";
  } else if (wMale === 0 && wFemale === 0) {
    gapDesc = "当前 0 人候场 · 零假人真实计数，首位入列可抢先锁定开场提醒";
  } else {
    const parts = [];
    if (needM > 0) parts.push(`男 ${needM} 人`);
    if (needF > 0) parts.push(`女 ${needF} 人`);
    gapDesc = `距 2v2 保底成团还差 ${parts.join(" · ")}`;
  }

  let confirmAlertHtml = "";
  if (me && me.status === "confirm_pending") {
    const deadlineMs = parseTimestampMs(me.confirm_deadline_at);
    const remainMin = deadlineMs ? Math.max(0, Math.ceil((deadlineMs - Date.now()) / 60000)) : 0;
    confirmAlertHtml = `
      <div class="mp-waitlist-confirm-alert" role="alert">
        <div class="mp-waitlist-confirm-info">
          <strong class="mp-waitlist-confirm-title">🎉 已凑满 2v2！请在截止前确认出席即可直达活动室</strong>
          <span class="mp-waitlist-confirm-sub mp-tabular">
            确认截止：${escapeHtml(formatShortTime(me.confirm_deadline_at) || "30 分钟内")}${remainMin > 0 ? `（剩余约 ${remainMin} 分钟）` : ""}
          </span>
        </div>
        <div class="mp-waitlist-confirm-actions">
          <button type="button" class="mp-btn mp-btn-sage mp-btn-sm" data-mp-action="waitlist-confirm" ${wl.confirming ? "disabled" : ""}>${wl.confirming ? "确认中…" : "立即确认出席"}</button>
          <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-action="waitlist-leave" ${wl.leaving ? "disabled" : ""}>暂不参加</button>
        </div>
      </div>
    `;
  }

  let bodyBlockHtml = "";
  if (me) {
    const mySlots = Array.isArray(me.preferred_slots) ? me.preferred_slots : [];
    const statusLabelMap = {
      waiting: "您已在异步候场队列中 · 凑齐 2v2 后站内通知您确认出席",
      confirm_pending: "您已入选本批 2v2 成团，请点击上方「立即确认出席」锁定席位",
      confirmed: "您已确认出席！正在等待同批其余嘉宾确认凑齐 2v2 自动开场",
      converted: "候场已成功成团转化！可立即进入活动室开始三轮互动",
    };
    bodyBlockHtml = `
      <div class="mp-waitlist-me-box">
        <div class="mp-waitlist-me-main">
          <span class="mp-badge ${me.status === "confirm_pending" ? "mp-badge-amber" : "mp-badge-live"}">${escapeHtml(
            me.status === "confirm_pending"
              ? "待确认出席"
              : me.status === "confirmed"
                ? "已确认出席"
                : me.status === "converted"
                  ? "已成团入池"
                  : "候场中"
          )}</span>
          <span class="mp-waitlist-me-text">${escapeHtml(statusLabelMap[me.status] || "候场状态同步中")}</span>
        </div>
        ${
          mySlots.length
            ? `<div class="mp-waitlist-me-slots">意向时段：${mySlots
                .map((sl) => `<span class="mp-slot-pill-static">${escapeHtml(sl)}</span>`)
                .join("")}${me.subscribe_next_pool ? `<span class="mp-slot-pill-static is-sage">✓ 已订阅空池开场提醒</span>` : ""}</div>`
            : ""
        }
        <div class="mp-waitlist-me-actions">
          ${
            me.status === "converted" && me.converted_pool_uid
              ? `<button type="button" class="mp-btn mp-btn-sage mp-btn-sm" data-mp-action="enter-pool" data-pool-uid="${escapeHtml(me.converted_pool_uid)}">立即进入活动室 →</button>`
              : me.converted_pool_uid
                ? `<button type="button" class="mp-btn mp-btn-primary mp-btn-sm" data-mp-action="enter-pool" data-pool-uid="${escapeHtml(me.converted_pool_uid)}">立即进入活动室 →</button>`
                : ""
          }
          ${
            me.status !== "converted"
              ? `<button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-action="waitlist-leave" ${wl.leaving ? "disabled" : ""}>${wl.leaving ? "退出中…" : "退出异步候场"}</button>`
              : ""
          }
        </div>
      </div>
    `;
  } else {
    bodyBlockHtml = `
      <div class="mp-waitlist-composer">
        <div class="mp-slot-picker-wrap">
          <span class="mp-slot-picker-label">勾选 1–5 个可参与时段：</span>
          <div class="mp-slot-picker" role="group" aria-label="可参与时段选择">
            ${WAITLIST_SLOT_OPTIONS.map((slot) => {
              const on = wl.selectedSlots.includes(slot);
              return `<button type="button" class="mp-slot-chip ${on ? "is-selected" : ""}" data-mp-action="toggle-wl-slot" data-slot="${escapeHtml(slot)}" aria-pressed="${on ? "true" : "false"}">${on ? "✓ " : ""}${escapeHtml(slot)}</button>`;
            }).join("")}
          </div>
        </div>
        <div class="mp-waitlist-cta-row">
          <label class="mp-checkbox-row mp-waitlist-sub-chk">
            <input type="checkbox" id="mpWaitlistSubscribeChk" ${wl.subscribeNext ? "checked" : ""} />
            <span>空池开场时提醒我（订阅下一场 · 免填联系方式）</span>
          </label>
          <button type="button" class="mp-btn mp-btn-primary mp-btn-sm" data-mp-action="open-waitlist-modal">免留联系方式 · 一键入列候场</button>
        </div>
      </div>
    `;
  }

  return `
    <section class="mp-waitlist-card" id="mpWaitlistPanel" aria-label="异步候场队列">
      ${confirmAlertHtml}
      <div class="mp-waitlist-head">
        <div class="mp-waitlist-title-wrap">
          <div class="mp-waitlist-title-row">
            <span class="mp-badge ${isPilot ? "mp-badge-live" : "mp-badge-city"}">${isPilot ? "杭州单城试点" : `${escapeHtml(city)} 候场`}</span>
            <h2 class="mp-waitlist-title">${isPilot ? "杭州单城试点 · 异步候场队列" : `${escapeHtml(city)} · 异步候场队列`}</h2>
          </div>
          <p class="mp-waitlist-sub">无需苦等凑人：勾选可参与时段免留联系方式入列，同城凑满 ≥2男 ≥2女 自动发起 30 分钟出席确认并直通开场。</p>
        </div>
        <div class="mp-waitlist-controls">
          <select id="mpWaitlistCitySelect" class="mp-select mp-waitlist-city-select" aria-label="切换候场城市">
            ${QUICK_CITIES.map(
              (c) => `<option value="${escapeHtml(c)}" ${city === c ? "selected" : ""}>${escapeHtml(c)}${c === "杭州" ? "（主试点）" : ""}</option>`
            ).join("")}
          </select>
          <button type="button" class="mp-btn mp-btn-outline mp-btn-xs" data-mp-action="refresh-waitlist" ${wl.loading ? "disabled" : ""}>${wl.loading ? "刷新中…" : "刷新队列"}</button>
        </div>
      </div>

      <div class="mp-waitlist-metrics mp-tabular">
        <span class="mp-wl-metric">当前候场男嘉宾 <strong>${wMale}</strong> 人</span>
        <span class="mp-wl-metric">当前候场女嘉宾 <strong>${wFemale}</strong> 人</span>
        <span class="mp-wl-metric ${ready ? "is-sage" : "is-amber"}">${escapeHtml(gapDesc)}</span>
      </div>

      ${wl.errorMsg ? `<div class="mp-form-error" role="alert">${escapeHtml(wl.errorMsg)}</div>` : ""}
      ${bodyBlockHtml}
    </section>
  `;
}

function renderFunnelDashboardHtml() {
  const fn = state.funnel;
  const cohorts = Array.isArray(fn.cohorts) ? fn.cohorts : [];
  const city = fn.city || "杭州";

  const formatCell = (count, base, rate) => {
    const c = Math.max(0, Number(count || 0));
    const b = Math.max(0, Number(base || 0));
    if (b === 0 || rate === "无样本") {
      return `<span class="mp-funnel-num">${c} 人</span> <span class="mp-funnel-rate is-empty">无样本</span>`;
    }
    return `<span class="mp-funnel-num">${c} / ${b}</span> <span class="mp-funnel-rate">${escapeHtml(rate)}</span>`;
  };

  return `
    <section class="mp-funnel-card" id="mpFunnelDashboard" aria-label="单城周度漏斗看板">
      <div class="mp-funnel-head">
        <div>
          <h3 class="mp-funnel-title">📊 单城周度漏斗看板（${escapeHtml(city)} · 真实样本公开）</h3>
          <div class="mp-card-sub">按北京时间自然周聚合（首次报名去重人数 + 原始整数与比率，0 样本诚实标「无样本」）</div>
        </div>
        <button type="button" class="mp-btn mp-btn-outline mp-btn-xs" data-mp-action="toggle-funnel" aria-expanded="${fn.expanded ? "true" : "false"}">
          ${fn.expanded ? "收起看板 ▴" : "展开看板 ▾"}
        </button>
      </div>
      ${
        fn.expanded
          ? fn.loading && !fn.loaded
            ? `<div class="mp-card-sub" style="padding:10px 0;">正在加载周度漏斗指标…</div>`
            : fn.errorMsg
              ? `<div class="mp-card-sub" style="padding:8px 0;">${escapeHtml(fn.errorMsg)}</div>`
              : cohorts.length
                ? `
              <div class="mp-funnel-table-wrap">
                <table class="mp-funnel-table mp-tabular">
                  <thead>
                    <tr>
                      <th>自然周 (BJT)</th>
                      <th>首次报名</th>
                      <th>48h 实际开场</th>
                      <th>7 日双向心动</th>
                      <th>未牵手 7 日复参</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${cohorts
                      .map(
                        (row) => `
                      <tr>
                        <td>
                          <strong>${escapeHtml(row.cohort_week)}</strong>
                          <span class="mp-funnel-dates">${escapeHtml(row.week_start_bjt)} ~ ${escapeHtml(row.week_end_bjt)}</span>
                        </td>
                        <td><strong>${Math.max(0, Number(row.signups || 0))}</strong> 人</td>
                        <td>${formatCell(row.started_48h_count, row.signups, row.started_48h_rate)}</td>
                        <td>${formatCell(row.mutual_7d_count, row.signups, row.mutual_7d_rate)}</td>
                        <td>${formatCell(row.rejoin_7d_count, row.unmatched_base, row.rejoin_7d_rate)}</td>
                      </tr>
                    `
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>
            `
                : `<div class="mp-card-sub" style="padding:10px 0;">暂无周度样本记录（当前 0 报名 · 无样本）。</div>`
          : ""
      }
    </section>
  `;
}

function renderLobbyHtml() {
  const s = state.lobby.stats;
  const session = getPlatformVisitorSessionSafe();
  const myPool = state.lobby.myActivePoolUid
    ? state.lobby.pools.find((p) => p.pool_uid === state.lobby.myActivePoolUid) || {
        pool_uid: state.lobby.myActivePoolUid,
        title: "我当前参与的同城相亲池",
        status: "recruiting",
      }
    : null;

  const statusTabs = [
    { key: "all", label: "全部" },
    { key: "open", label: "报名中" },
    { key: "active", label: "进行中" },
    { key: "ended", label: "已结营" },
  ];

  let cardsHtml = "";
  if (state.lobby.loading && !state.lobby.loaded) {
    cardsHtml = `<div class="mp-empty"><span class="mp-spinner"></span><span>正在加载同城相亲池…</span></div>`;
  } else if (state.lobby.errorMsg) {
    cardsHtml = `
      <div class="mp-empty">
        <div>${escapeHtml(state.lobby.errorMsg)}</div>
        <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-action="refresh-lobby">重新加载</button>
      </div>
    `;
  } else if (!state.lobby.pools.length) {
    cardsHtml = `
      <div class="mp-empty">
        <div>当前筛选条件下暂无同城相亲池（当前 0 场开放）。您可以先加入上方异步候场或发起专场。</div>
        <button type="button" class="mp-btn mp-btn-primary mp-btn-sm" data-mp-action="open-create-modal">发起本城 10v10 相亲池</button>
      </div>
    `;
  } else {
    cardsHtml = `<div class="mp-pool-grid">${state.lobby.pools.map(renderPoolCardHtml).join("")}</div>`;
  }

  return `
    <div class="mp-shell">
      <section class="mp-hero" aria-label="同城临时相亲池概览">
        <div class="mp-hero-top">
          <div class="mp-hero-title-group">
            <span class="mp-hero-kicker">
              <span class="mp-live-dot" aria-hidden="true"></span>
              <span>MatchPool · 站内真实同城互动 · 杭州单城试点</span>
            </span>
            <h1 class="mp-hero-title">同城相亲池 · 2v2保底开场 × 零前置留联</h1>
            <p class="mp-hero-sub">报名无需填写手机号或微信号，仅双方互选成功后各自独立授权交换；按距开场差额优先排序，真实计数零假人。</p>
          </div>
          <div class="mp-hero-actions">
            ${
              session.connected
                ? ""
                : `<button type="button" class="mp-btn mp-btn-outline" data-mp-action="login">一键登录参与</button>`
            }
            <button type="button" class="mp-btn mp-btn-primary" data-mp-action="open-create-modal">＋ 发起同城相亲池</button>
          </div>
        </div>

        <div class="mp-hero-meta-row">
          <div class="mp-stat-pills mp-tabular">
            <span class="mp-stat-pill">报名中 <strong>${escapeHtml(s.open_pools)}</strong> 场</span>
            <span class="mp-stat-pill is-sage">进行中 <strong>${escapeHtml(s.active_rounds)}</strong> 场</span>
            <span class="mp-stat-pill">在池活跃 <strong>${escapeHtml(s.total_active_members)}</strong> 人</span>
            <span class="mp-stat-pill is-sage">累计牵手 <strong>${escapeHtml(s.total_exchanged_pairs)}</strong> 对</span>
          </div>
          <button type="button" class="mp-rules-toggle" data-mp-action="toggle-rules" aria-expanded="${state.rulesExpanded ? "true" : "false"}">
            <span>规则速览</span>
            <span>${state.rulesExpanded ? "▴" : "▾"}</span>
          </button>
        </div>

        ${
          state.rulesExpanded
            ? `
          <div class="mp-rules-drawer">
            <div class="mp-rule-item">
              <span class="mp-rule-step">01 · 异步候场 + 2v2 保底</span>
              <span class="mp-rule-title">真实人数零假人</span>
              <span class="mp-rule-desc">男女各 10 席严格分槽，先候场凑齐 ≥2男 ≥2女 自动发起出席确认，0 人报名坦白显示 0 人。</span>
            </div>
            <div class="mp-rule-item">
              <span class="mp-rule-step">02 · 反海王三轮递进</span>
              <span class="mp-rule-title">心动名额 3 → 2 → 1</span>
              <span class="mp-rule-desc">1-5 分评阅，1-3 分体面保密绝不展示低分；每轮 ≥4 分心动上限严格递减（第1轮≤3、第2轮≤2、第3轮≤1）。</span>
            </div>
            <div class="mp-rule-item">
              <span class="mp-rule-step">03 · 零前置留联</span>
              <span class="mp-rule-title">互选后双边独立交换</span>
              <span class="mp-rule-desc">报名阶段绝不收集微信号或手机号；仅双向 ≥4 分后各自独立决定是否填报交换，任一方婉拒即刻清空。</span>
            </div>
            <div class="mp-rule-item">
              <span class="mp-rule-step">04 · 阅后即焚与安全闭环</span>
              <span class="mp-rule-title">像素水印 · 随时举报拉黑</span>
              <span class="mp-rule-desc">生活照须经 AI 视觉审核，单次限时即焚并叠加追踪水印；全链路支持一键举报与双向零穿透拉黑。</span>
            </div>
          </div>
        `
            : ""
        }
      </section>

      ${renderIdentityBarHtml()}

      ${renderNotifyOptinBannerHtml()}

      ${
        myPool
          ? `
        <section class="mp-my-pool-banner" aria-label="回到我的相亲池">
          <div class="mp-my-pool-info">
            <span class="mp-my-pool-kicker"><span class="mp-live-dot" aria-hidden="true"></span>您当前正在参与该相亲池</span>
            <span class="mp-my-pool-title">${escapeHtml(myPool.title)}</span>
          </div>
          <button type="button" class="mp-btn mp-btn-primary" data-mp-action="enter-pool" data-pool-uid="${escapeHtml(myPool.pool_uid)}">回到我的相亲池 →</button>
        </section>
      `
          : ""
      }

      ${renderWaitlistPanelHtml()}

      <section class="mp-invite-resolve-bar" aria-label="邀约口令直达专场">
        <div class="mp-invite-resolve-head">
          <span class="mp-invite-resolve-title">🔑 邀约口令直达专场</span>
          <span class="mp-invite-resolve-sub">输入发起人分享的 4–16 位口令，直达私密或限定场次并免重复输入</span>
        </div>
        <div class="mp-invite-resolve-form">
          <input
            type="text"
            id="mpInviteResolveInput"
            class="mp-input mp-invite-input"
            data-focus-key="invite-resolve"
            maxlength="16"
            value="${escapeHtml(state.inviteLookup.code)}"
            placeholder="输入邀约口令（如 K7M9P4）"
            aria-label="邀约口令输入框"
          />
          <button
            type="button"
            class="mp-btn mp-btn-primary mp-btn-sm"
            data-mp-action="resolve-invite"
            ${state.inviteLookup.loading ? "disabled" : ""}
          >${state.inviteLookup.loading ? "验证中…" : "口令进入"}</button>
        </div>
        ${
          state.inviteLookup.errorMsg
            ? `<div class="mp-invite-error" role="alert">${escapeHtml(state.inviteLookup.errorMsg)}</div>`
            : ""
        }
      </section>

      <div class="mp-filter-stack">
        <div class="mp-filter-bar">
          <div class="mp-city-pills" role="group" aria-label="按城市筛选">
            <button type="button" class="mp-pill ${state.filter.city === "" ? "active" : ""}" data-mp-action="filter-city" data-city="">全部城市</button>
            ${QUICK_CITIES.map(
              (c) =>
                `<button type="button" class="mp-pill ${state.filter.city === c ? "active" : ""}" data-mp-action="filter-city" data-city="${escapeHtml(c)}">${escapeHtml(c)}</button>`
            ).join("")}
          </div>
          <div class="mp-status-tabs" role="tablist" aria-label="按状态筛选">
            ${statusTabs
              .map(
                (t) =>
                  `<button type="button" class="mp-status-tab ${state.filter.status === t.key ? "active" : ""}" data-mp-action="filter-status" data-status="${escapeHtml(t.key)}" role="tab" aria-selected="${state.filter.status === t.key ? "true" : "false"}">${escapeHtml(t.label)}</button>`
              )
              .join("")}
          </div>
        </div>
        <div class="mp-gate-filter-bar" role="group" aria-label="按准入门槛筛选">
          <span class="mp-gate-filter-label">准入筛选</span>
          <div class="mp-gate-filter-pills">
            ${GATE_FILTER_OPTIONS.map(
              (g) =>
                `<button type="button" class="mp-pill mp-gate-filter-pill ${state.filter.gate === g.key ? "active" : ""}" data-mp-action="filter-gate" data-gate="${escapeHtml(g.key)}">${escapeHtml(g.label)}</button>`
            ).join("")}
          </div>
        </div>
      </div>

      ${cardsHtml}

      ${renderFunnelDashboardHtml()}
    </div>
  `;
}

function renderPoolGatePillsHtml(p) {
  const strictAge = hasStrictAgeGate(p);
  const minEdu = getPoolMinEduLevel(p);
  if (!strictAge && minEdu <= 0) return "";
  const eduLabel = p.min_edu_label || getMinEduLabel(minEdu);
  const both = strictAge && minEdu > 0;
  const logicText = getPoolGateLogic(p) === "any" ? "满足其一" : "须同时满足";

  return `
    <div class="mp-pool-gate-row mp-tabular" aria-label="硬性准入门槛">
      ${minEdu > 0 ? `<span class="mp-gate-pill is-hard">🎓 ${escapeHtml(eduLabel)}</span>` : ""}
      ${strictAge ? `<span class="mp-gate-pill is-hard">🎂 限 ${escapeHtml(p.age_min || 22)}–${escapeHtml(p.age_max || 38)} 岁</span>` : ""}
      ${both ? `<span class="mp-gate-pill is-logic">${escapeHtml(logicText)}</span>` : ""}
    </div>
  `;
}

function renderPoolCardHtml(p) {
  const meta = getPoolStatusMeta(p.status, p.current_round);
  const capM = Math.max(1, Number(p.capacity_male || 10));
  const capF = Math.max(1, Number(p.capacity_female || 10));
  const cntM = Math.min(capM, Math.max(0, Number(p.male_count || 0)));
  const cntF = Math.min(capF, Math.max(0, Number(p.female_count || 0)));
  const minG = Math.max(2, Number(p.min_per_gender || 2));
  const neededM = p.needed_male !== undefined ? Math.max(0, Number(p.needed_male)) : Math.max(0, minG - cntM);
  const neededF = p.needed_female !== undefined ? Math.max(0, Number(p.needed_female)) : Math.max(0, minG - cntF);
  const neededTotal = p.needed_to_start !== undefined ? Math.max(0, Number(p.needed_to_start)) : neededM + neededF;
  const readyToStart = Boolean(p.ready_to_start || neededTotal === 0);
  const wlM = Math.max(0, Number(p.waitlist_male_count || 0));
  const wlF = Math.max(0, Number(p.waitlist_female_count || 0));
  const pctM = Math.round((cntM / capM) * 100);
  const pctF = Math.round((cntF / capF) * 100);
  const isEnded = p.status === "ended" || p.status === "cancelled";
  const isRecruiting = p.status === "recruiting";
  const strictAge = hasStrictAgeGate(p);

  let ctaLabel = "查看活动室";
  let ctaCls = "mp-btn-outline";
  if (p.is_mine) {
    ctaLabel = "进入我的池 →";
    ctaCls = "mp-btn-primary";
  } else if (isRecruiting) {
    ctaLabel = p.requires_invite ? "口令报名 / 进入" : "零留联报名 / 进入";
    ctaCls = "mp-btn-primary";
  } else if (isEnded) {
    ctaLabel = "查看回顾";
    ctaCls = "mp-btn-outline";
  } else {
    ctaLabel = "查看实况";
    ctaCls = "mp-btn-soft";
  }

  let progressNoteHtml = "";
  if (isRecruiting) {
    if (cntM === 0 && cntF === 0) {
      progressNoteHtml = `
        <div class="mp-card-progress-note is-empty mp-tabular">
          <span>当前 0 人报名 · 可先入异步候场/订阅下一场</span>
          ${wlM > 0 || wlF > 0 ? `<span class="mp-card-wl-chip">同城候场 男${wlM} · 女${wlF}</span>` : ""}
        </div>
      `;
    } else if (readyToStart) {
      progressNoteHtml = `
        <div class="mp-card-progress-note is-ready mp-tabular">
          <span>✓ 已达 ${minG}v${minG} 保底开场人数（男 ${cntM}/${capM} · 女 ${cntF}/${capF}）</span>
        </div>
      `;
    } else {
      const gapParts = [];
      if (neededM > 0) gapParts.push(`男 ${neededM} 人`);
      if (neededF > 0) gapParts.push(`女 ${neededF} 人`);
      progressNoteHtml = `
        <div class="mp-card-progress-note is-gap mp-tabular">
          <span>距 ${minG}v${minG} 保底开场还差 <strong>${neededTotal}</strong> 人（${gapParts.join(" · ")}）</span>
          ${wlM > 0 || wlF > 0 ? `<span class="mp-card-wl-chip">同城候场 男${wlM} · 女${wlF}</span>` : ""}
        </div>
      `;
    }
  }

  const deadlineText = isRecruiting
    ? `最晚确认：${formatShortTime(p.confirm_deadline_at || p.scheduled_start_at) || "达标后 30 分钟"}`
    : isEnded
      ? `已牵手 ${p.matched_pairs_count || 0} 对`
      : `本轮截止：${formatShortTime(p.round_ends_at) || "进行中"}`;

  return `
    <article class="mp-pool-card ${p.is_mine ? "is-mine" : ""}">
      <div class="mp-pool-card-head">
        <div class="mp-card-badges">
          <span class="mp-badge mp-badge-city">${escapeHtml(p.city)}</span>
          ${p.is_official ? `<span class="mp-badge mp-badge-official">官方试点</span>` : ""}
          ${
            p.requires_invite
              ? p.invite_only_hidden
                ? `<span class="mp-badge mp-badge-private">🔒 私密口令池</span>`
                : `<span class="mp-badge mp-badge-amber">🔐 邀约口令</span>`
              : ""
          }
          ${p.is_mine ? `<span class="mp-badge mp-badge-live">我已入池</span>` : ""}
        </div>
        <span class="mp-badge ${escapeHtml(meta.cls)}">${escapeHtml(meta.label)}</span>
      </div>

      <h3 class="mp-pool-title">${escapeHtml(p.title)}</h3>

      ${renderPoolGatePillsHtml(p)}

      <div class="mp-pool-meta mp-tabular">
        ${p.theme_tag ? `<span>主题：${escapeHtml(p.theme_tag)}</span>` : ""}
        ${strictAge ? "" : `<span>建议 ${escapeHtml(p.age_min || 22)}–${escapeHtml(p.age_max || 38)} 岁</span>`}
        <span>每轮 ${escapeHtml(p.round_duration_min || 15)} 分钟</span>
        <span>${minG}v${minG} 保底开场</span>
      </div>

      ${progressNoteHtml}

      ${
        p.icebreaker_topic
          ? `<div class="mp-pool-topic">💬 破冰话题：${escapeHtml(p.icebreaker_topic)}</div>`
          : ""
      }

      <div class="mp-capacity-bars mp-tabular">
        <div class="mp-cap-item">
          <div class="mp-cap-row">
            <span>男嘉宾</span>
            <strong>${cntM} / ${capM}</strong>
          </div>
          <div class="mp-cap-track">
            <div class="mp-cap-fill is-male ${cntM >= capM ? "is-full" : ""}" style="width: ${pctM}%"></div>
          </div>
        </div>
        <div class="mp-cap-item">
          <div class="mp-cap-row">
            <span>女嘉宾</span>
            <strong>${cntF} / ${capF}</strong>
          </div>
          <div class="mp-cap-track">
            <div class="mp-cap-fill is-female ${cntF >= capF ? "is-full" : ""}" style="width: ${pctF}%"></div>
          </div>
        </div>
      </div>

      <div class="mp-pool-card-foot">
        <span class="mp-pool-time mp-tabular">${escapeHtml(deadlineText)}</span>
        <div class="mp-card-foot-actions">
          ${
            !isEnded
              ? `<button type="button" class="mp-btn mp-btn-outline mp-btn-xs" data-mp-action="copy-card-invite" data-pool-uid="${escapeHtml(p.pool_uid)}" title="复制含当前2v2进度的脱敏邀约文案">复制进度邀约</button>`
              : ""
          }
          <button type="button" class="mp-btn ${ctaCls} mp-btn-sm" data-mp-action="enter-pool" data-pool-uid="${escapeHtml(p.pool_uid)}">${escapeHtml(ctaLabel)}</button>
        </div>
      </div>
    </article>
  `;
}

/* ==================== 池内活动室视图渲染 ==================== */

function renderRoomHtml() {
  if (state.room.loading && !state.room.pool) {
    return `
      <div class="mp-shell">
        <div class="mp-empty">
          <span class="mp-spinner"></span>
          <span>正在进入同城相亲池活动室…</span>
        </div>
      </div>
    `;
  }
  if (state.room.errorMsg || !state.room.pool) {
    return `
      <div class="mp-shell">
        <div class="mp-empty">
          <div>${escapeHtml(state.room.errorMsg || "未找到该相亲池")}</div>
          <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-action="back-to-lobby">返回同城池大厅</button>
        </div>
      </div>
    `;
  }

  const pool = state.room.pool;
  const me = state.room.me || { in_pool: false };
  const statusMeta = getPoolStatusMeta(pool.status, pool.current_round);
  const isActiveMember = Boolean(me.in_pool && me.status === "active");
  const isGraduated = Boolean(me.in_pool && me.status === "matched_exited" && me.exchanged_partner);
  const pendingMatches = Array.isArray(me.mutual_matches)
    ? me.mutual_matches.filter((m) => m.status === "pending_confirm")
    : [];

  return `
    <div class="mp-shell">
      <div class="mp-room-topbar">
        <div class="mp-room-head-left">
          <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-action="back-to-lobby">← 大厅</button>
          <div class="mp-room-title-wrap">
            <h2 class="mp-room-title">${escapeHtml(pool.title)}</h2>
            <div class="mp-room-sub mp-tabular">
              <span class="mp-badge mp-badge-city">${escapeHtml(pool.city)}</span>
              <span class="mp-badge ${escapeHtml(statusMeta.cls)}">${escapeHtml(statusMeta.label)}</span>
              ${
                pool.requires_invite
                  ? pool.invite_only_hidden
                    ? `<span class="mp-badge mp-badge-private">🔒 私密口令池</span>`
                    : `<span class="mp-badge mp-badge-amber">🔐 邀约口令</span>`
                  : ""
              }
              <span>男 ${escapeHtml(pool.male_count)}/${escapeHtml(pool.capacity_male)} · 女 ${escapeHtml(pool.female_count)}/${escapeHtml(pool.capacity_female)}</span>
              <span>已牵手 ${escapeHtml(pool.matched_pairs_count || 0)} 对</span>
              <span><span class="mp-live-dot" aria-hidden="true"></span> <span id="mpRealtimeBadgeText">${state.realtime.connected ? "实时同步中" : "自动同步中"}</span></span>
            </div>
          </div>
        </div>

        <div class="mp-room-head-actions">
          <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-action="refresh-room">刷新</button>
          ${
            isActiveMember
              ? `<button type="button" class="mp-btn mp-btn-danger-outline mp-btn-sm" data-mp-action="toggle-leave-confirm">随时退出本池</button>`
              : ""
          }
        </div>
      </div>

      ${renderNotifyOptinBannerHtml()}

      ${
        isActiveMember && state.room.confirmingLeave
          ? `
        <div class="mp-leave-confirm-bar" role="alert">
          <div class="mp-leave-confirm-text">
            <strong>确认退出本相亲池？</strong>退出后将立即释放席位，并<strong>物理销毁您已上传的阅后即焚照片，同时自动取消未完成的双向互选并置空任何临时联系方式</strong>，全程体面无点名提示。
          </div>
          <div class="mp-leave-confirm-actions">
            <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-action="cancel-leave" ${state.room.leaving ? "disabled" : ""}>再留一会儿</button>
            <button type="button" class="mp-btn mp-btn-danger mp-btn-sm" data-mp-action="confirm-leave" ${state.room.leaving ? "disabled" : ""}>${state.room.leaving ? "退出并清理中…" : "确认退池并销毁隐私"}</button>
          </div>
        </div>
      `
          : ""
      }

      ${renderStepperHtml(pool, me)}

      ${isGraduated ? renderGraduationCardHtml(me.exchanged_partner) : ""}

      ${
        isActiveMember && pendingMatches.length
          ? renderMutualMatchesBannerHtml(pendingMatches)
          : ""
      }

      <div class="mp-mobile-subtabs" role="tablist" aria-label="活动室移动端切换">
        <button type="button" class="mp-mobile-subtab ${state.room.mobilePane === "stage" ? "active" : ""}" data-mp-action="mobile-pane" data-pane="stage">异性评阅</button>
        <button type="button" class="mp-mobile-subtab ${state.room.mobilePane === "chat" ? "active" : ""}" data-mp-action="mobile-pane" data-pane="chat">破冰公屏 (${state.room.messages.length})</button>
        <button type="button" class="mp-mobile-subtab ${state.room.mobilePane === "me" ? "active" : ""}" data-mp-action="mobile-pane" data-pane="me">我的与焚图</button>
      </div>

      <div class="mp-room-grid" data-mobile-pane="${escapeHtml(state.room.mobilePane)}">
        <div class="mp-room-main">
          ${pool.is_creator && pool.status === "recruiting" ? renderCreatorInviteCardHtml(pool) : ""}
          ${renderRoomMainStageHtml(pool, me)}
        </div>

        <aside class="mp-room-side" aria-label="公屏聊天与我的档案">
          <div class="mp-side-chat-wrap">
            ${renderChatCardHtml(pool, me)}
          </div>
          <div class="mp-side-profile-wrap">
            ${renderMyProfileCardHtml(pool, me)}
          </div>
        </aside>
      </div>
    </div>
  `;
}

function renderStepperHtml(pool, me) {
  const steps = [
    { key: "recruiting", label: "候场报名", hint: `${pool.min_per_gender || 2}v${pool.min_per_gender || 2} 保底开场` },
    { key: "round_1", label: "第 1 轮 · 破冰", hint: "≥4分心动 ≤3 人" },
    { key: "round_2", label: "第 2 轮 · 问答", hint: "≥4分心动 ≤2 人" },
    { key: "round_3", label: "第 3 轮 · 告白", hint: "≥4分心动 ≤1 人" },
    { key: "ended", label: "结营毕业", hint: "24h 自动销毁" },
  ];
  const order = { recruiting: 0, round_1: 1, round_2: 2, round_3: 3, ended: 4, cancelled: 4 };
  const curIdx = order[pool.status] ?? 0;
  const inRound = pool.status === "round_1" || pool.status === "round_2" || pool.status === "round_3";
  const highUsed = Number(me?.high_score_used || 0);
  const highLimit = Number(me?.high_score_limit || pool.high_score_limit || 3);
  const highLeft = Math.max(0, highLimit - highUsed);

  return `
    <section class="mp-stepper-card" aria-label="三轮流程进度">
      <div class="mp-stepper-row">
        ${steps
          .map((st, idx) => {
            const cls = idx === curIdx ? "is-active" : idx < curIdx ? "is-done" : "";
            return `
              <div class="mp-step ${cls}">
                <span class="mp-step-label">${escapeHtml(st.label)}</span>
                <span class="mp-step-hint">${escapeHtml(st.hint)}</span>
              </div>
            `;
          })
          .join("")}
      </div>
      <div class="mp-stepper-foot mp-tabular">
        <div class="mp-card-badges">
          ${
            inRound
              ? `<span class="mp-countdown-chip ${state.room.countdownSec <= 120 ? "is-amber" : ""}">本轮剩余 <strong id="mpRoundCountdownText">${escapeHtml(formatClockSec(state.room.countdownSec))}</strong></span>`
              : pool.status === "recruiting"
                ? `<span class="mp-countdown-chip">计划开场：${escapeHtml(formatShortTime(pool.scheduled_start_at) || "达标即可开场")}</span>`
                : `<span class="mp-badge mp-badge-ended">${pool.status === "cancelled" ? "本池人数不足已解散" : "三轮闪约已结营"}</span>`
          }
          ${
            inRound && me?.in_pool && me?.status === "active"
              ? `<span class="mp-quota-chip ${highLeft === 0 ? "is-full" : ""}">本轮 ≥4 分心动名额：已用 <strong>${highUsed}/${highLimit}</strong>（余 ${highLeft}）</span>`
              : ""
          }
        </div>
        <div class="mp-room-head-actions">
          ${
            pool.status === "recruiting" && pool.can_start
              ? `<button type="button" class="mp-btn mp-btn-sage mp-btn-sm" data-mp-action="start-pool" ${state.room.advancing ? "disabled" : ""}>${state.room.advancing ? "开场中…" : "立即开场进入第 1 轮"}</button>`
              : ""
          }
          ${
            inRound && pool.can_advance
              ? `<button type="button" class="mp-btn mp-btn-soft mp-btn-sm" data-mp-action="advance-pool" ${state.room.advancing ? "disabled" : ""}>${state.room.advancing ? "切换中…" : pool.status === "round_3" ? "结束本池并结营" : "进入下一轮 →"}</button>`
              : ""
          }
        </div>
      </div>
    </section>
  `;
}

function renderGradPlainShareRowHtml() {
  return `
    <div class="mp-grad-share-row">
      <span class="mp-grad-share-hint">觉得零前置留联的同城互动体验不错？可分享纯净链接（不含任何场次、城市或配对信息）</span>
      <button
        type="button"
        class="mp-btn mp-btn-outline mp-btn-sm mp-grad-share-btn"
        data-mp-action="copy-plain-invite"
      >把寻缘雷达分享给单身朋友（无配对隐私链接）</button>
    </div>
  `;
}

function renderGraduationCardHtml(partner) {
  const cTypeLabel = CONTACT_TYPE_LABELS[partner.contact_type] || "联系方式";
  return `
    <section class="mp-graduation-card" aria-label="牵手成功纪念卡">
      <div class="mp-grad-head">
        <div>
          <span class="mp-badge mp-badge-live">🎉 牵手成功 · 已毕业退池</span>
          <h3 class="mp-grad-title">你与 ${escapeHtml(partner.partner_seat_label)} · ${escapeHtml(partner.partner_alias)} 已双向确认牵手</h3>
        </div>
        <span class="mp-card-sub mp-tabular">配对时间：${escapeHtml(formatShortTime(partner.exchanged_at))}</span>
      </div>

      <div class="mp-cand-facts mp-tabular">
        <span>${escapeHtml(partner.partner_age)} 岁</span>
        <span class="mp-fact-dot">·</span>
        <span>${escapeHtml(partner.partner_height_cm)} cm</span>
        <span class="mp-fact-dot">·</span>
        <span>${escapeHtml(partner.partner_education)}</span>
        <span class="mp-fact-dot">·</span>
        <span>${escapeHtml(partner.partner_occupation)}</span>
      </div>

      <div class="mp-grad-contact-box">
        <div>
          <div class="mp-grad-contact-label">已解锁对方${escapeHtml(cTypeLabel)}（请及时保存，结营 24 小时后自动销毁）</div>
          <div class="mp-grad-contact-val">${escapeHtml(partner.contact_value)}</div>
        </div>
        <button type="button" class="mp-btn mp-btn-sage" data-mp-action="copy-contact" data-contact="${escapeHtml(partner.contact_value)}">一键复制联系方式</button>
      </div>

      ${
        partner.note_for_me
          ? `<div class="mp-grad-note"><strong>对方留给你的悄悄话：</strong>${escapeHtml(partner.note_for_me)}</div>`
          : ""
      }
      ${
        partner.my_note
          ? `<div class="mp-grad-note"><strong>你留给对方的悄悄话：</strong>${escapeHtml(partner.my_note)}</div>`
          : ""
      }
      <div class="mp-card-sub">你们双方在池内的阅后即焚照片已即时物理销毁，祝线下交流愉快、注意反诈核验！</div>
      ${renderGradPlainShareRowHtml()}
    </section>
  `;
}

function renderMutualMatchesBannerHtml(matches) {
  return `
    <section class="mp-mutual-stack" aria-label="双向心动确认通道">
      ${matches
        .map((m) => {
          const busy = state.room.confirmingPairUid === m.pair_uid;
          const iAgreed = Boolean(m.my_decision === "exchange" || m.i_decided || m.i_confirmed);
          const partnerAgreed = Boolean(m.partner_decided || m.partner_confirmed);
          const partnerLabel = `${m.partner_seat_label || ""} · ${m.partner_alias || ""}`.trim();
          const statusHint = iAgreed
            ? `你已授权交换联系方式${m.my_contact_masked ? `（已提交：${m.my_contact_masked}）` : ""}，待对方确认并填写联系方式后将立即双向解锁…`
            : partnerAgreed
              ? "对方已确认并提交联系方式！你点击下方填写自己的联系方式并授权后，将立即双向解锁并毕业退池。"
              : "双方互打 ≥4 分触发双向心动！报名阶段零留联，现在请各自独立决定是否填写联系方式交换。";
          return `
            <div class="mp-mutual-card">
              <div class="mp-mutual-info">
                <span class="mp-mutual-kicker">✨ 双向心动达成 · 综合 ${escapeHtml(m.combined_score)} 分（你 ${escapeHtml(m.my_score)} 分 / 对方 ${escapeHtml(m.partner_score)} 分）</span>
                <span class="mp-mutual-title">${escapeHtml(m.partner_seat_label)} · ${escapeHtml(m.partner_alias)}（${escapeHtml(m.partner_age)} 岁 · ${escapeHtml(m.partner_occupation)}）</span>
                <span class="mp-mutual-sub">${escapeHtml(statusHint)}</span>
              </div>
              <div class="mp-mutual-actions">
                ${
                  iAgreed
                    ? `<span class="mp-badge mp-badge-live">已授权交换 · 等待对方</span>`
                    : `<button type="button" class="mp-btn mp-btn-sage mp-btn-sm" data-mp-action="confirm-match" data-pair-uid="${escapeHtml(m.pair_uid)}" data-partner-label="${escapeHtml(partnerLabel)}" ${busy ? "disabled" : ""}>${busy ? "处理中…" : "确认牵手并填写交换联系"}</button>`
                }
                <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-action="decline-match" data-pair-uid="${escapeHtml(m.pair_uid)}" ${busy ? "disabled" : ""}>暂不交换</button>
              </div>
            </div>
          `;
        })
        .join("")}
    </section>
  `;
}

function renderCreatorInviteCardHtml(pool) {
  const mgr = state.room.inviteManage;
  const hasInvite = Boolean(pool.requires_invite && pool.creator_invite_code);
  const currentCode = String(pool.creator_invite_code || "");
  const isHidden = Boolean(pool.invite_only_hidden && hasInvite);
  const draftCodeClean = normalizeInviteCodeClient(mgr.codeDraft);

  return `
    <section class="mp-creator-invite-card" aria-label="池主邀约口令与分享管理">
      <div class="mp-card-head" style="flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <h3 class="mp-card-title">🔑 邀约口令与分享管理</h3>
          <span class="mp-badge mp-badge-city">池主专属</span>
        </div>
        <span class="mp-badge ${hasInvite ? (isHidden ? "mp-badge-private" : "mp-badge-amber") : "mp-badge-live"}">
          ${hasInvite ? (isHidden ? "🔒 大厅隐藏 · 私密口令池" : "🔐 公开可见 · 需邀约口令") : "🌐 公开招募 · 未设口令"}
        </span>
      </div>

      ${
        hasInvite
          ? `
        <div class="mp-creator-invite-row">
          <div class="mp-creator-invite-code-wrap">
            <span class="mp-card-sub">当前邀约口令（仅池主本人可见）</span>
            <code class="mp-invite-code-pill">${escapeHtml(currentCode)}</code>
          </div>
          <div class="mp-creator-invite-actions">
            <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-action="copy-invite-code" data-invite-code="${escapeHtml(currentCode)}">复制口令</button>
            <button type="button" class="mp-btn mp-btn-primary mp-btn-sm" data-mp-action="copy-invite-share">复制邀约文案（含直达链接）</button>
            <button type="button" class="mp-btn mp-btn-soft mp-btn-sm" data-mp-action="toggle-invite-manage">${mgr.open ? "收起设置" : "更改 / 管理口令"}</button>
          </div>
        </div>
      `
          : `
        <div class="mp-creator-invite-row">
          <span class="mp-card-sub">当前为公开招募专场，任何人均可直接报名。可随时设置邀约口令限定熟人或定向社群参与。</span>
          <div class="mp-creator-invite-actions">
            <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-action="copy-invite-share">复制专场分享文案</button>
            <button type="button" class="mp-btn mp-btn-soft mp-btn-sm" data-mp-action="toggle-invite-manage">${mgr.open ? "收起设置" : "＋ 设置邀约口令"}</button>
          </div>
        </div>
      `
      }

      ${
        mgr.open
          ? `
        <div class="mp-creator-invite-editor">
          ${mgr.errorMsg ? `<div class="mp-form-error" role="alert">${escapeHtml(mgr.errorMsg)}</div>` : ""}
          <div class="mp-field">
            <label class="mp-label" for="mpManageInviteInput">
              <span>邀约口令（4–16 位中文/字母/数字，留空则转为公开池）</span>
            </label>
            <div class="mp-invite-input-row">
              <input
                type="text"
                id="mpManageInviteInput"
                class="mp-input"
                data-focus-key="manage-invite-code"
                maxlength="16"
                value="${escapeHtml(mgr.codeDraft)}"
                placeholder="如：K7M9P4 或 杭城硕博"
              />
              <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-action="manage-roll-invite">🎲 随机生成</button>
              <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-action="manage-clear-invite">清空</button>
            </div>
          </div>
          <label class="mp-checkbox-row ${draftCodeClean ? "" : "is-disabled"}">
            <input
              type="checkbox"
              id="mpManageInviteHidden"
              ${mgr.hiddenDraft && draftCodeClean ? "checked" : ""}
              ${draftCodeClean ? "" : "disabled"}
            />
            <span>隐藏于公共大厅，仅凭口令或直达链接可见</span>
          </label>
          <div class="mp-creator-invite-editor-foot">
            <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-action="toggle-invite-manage" ${mgr.saving ? "disabled" : ""}>取消</button>
            ${
              hasInvite
                ? `<button type="button" class="mp-btn mp-btn-amber-soft mp-btn-sm" data-mp-action="disable-invite-code" ${mgr.saving ? "disabled" : ""}>关闭口令转公开</button>`
                : ""
            }
            <button type="button" class="mp-btn mp-btn-primary mp-btn-sm" data-mp-action="save-invite-manage" ${mgr.saving ? "disabled" : ""}>${mgr.saving ? "保存中…" : "保存口令设置"}</button>
          </div>
        </div>
      `
          : ""
      }
    </section>
  `;
}

function renderRoomAdmissionBoxHtml(pool) {
  const strictAge = hasStrictAgeGate(pool);
  const minEdu = getPoolMinEduLevel(pool);
  const eduLabel = pool.min_edu_label || getMinEduLabel(minEdu);
  const bothHard = strictAge && minEdu > 0;
  const logic = getPoolGateLogic(pool);
  const verifiedCode = state.verifiedInviteCodes.get(pool.pool_uid) || "";

  return `
    <div class="mp-room-gate-box" aria-label="本场准入门槛清单">
      <div class="mp-room-gate-head">
        <strong>📋 本场准入门槛清单</strong>
        ${
          hasPoolAdmissionGate(pool)
            ? `<span class="mp-badge mp-badge-city">${escapeHtml(pool.admission_summary || (bothHard ? (logic === "any" ? "双门槛·满足其一" : "双门槛·同时满足") : "硬性准入"))}</span>`
            : `<span class="mp-badge mp-badge-live">公开免硬门槛</span>`
        }
      </div>
      <ul class="mp-room-gate-list mp-tabular">
        <li>
          <span class="mp-gate-bullet ${strictAge ? "is-hard" : ""}">🎂</span>
          <span>${
            strictAge
              ? `<strong>硬性年龄准入：</strong>严格限 ${escapeHtml(pool.age_min)}–${escapeHtml(pool.age_max)} 岁（区间外禁止报名）`
              : `<strong>参考年龄建议：</strong>建议 ${escapeHtml(pool.age_min)}–${escapeHtml(pool.age_max)} 岁（非硬性拦截）`
          }</span>
        </li>
        <li>
          <span class="mp-gate-bullet ${minEdu > 0 ? "is-hard" : ""}">🎓</span>
          <span>${
            minEdu > 0
              ? `<strong>硬性学历准入：</strong>限 ${escapeHtml(eduLabel)}`
              : `<strong>学历要求：</strong>不限学历`
          }</span>
        </li>
        ${
          bothHard
            ? `
          <li>
            <span class="mp-gate-bullet is-hard">🔗</span>
            <span><strong>双门槛组合规则：</strong>${
              logic === "any"
                ? "满足「年龄」或「学历」任一条件即可报名（或）"
                : "须同时满足「年龄」与「学历」两项条件（且）"
            }</span>
          </li>
        `
            : ""
        }
        ${
          pool.requires_invite
            ? `
          <li>
            <span class="mp-gate-bullet is-amber">🔑</span>
            <span><strong>邀约口令准入：</strong>${
              pool.is_creator
                ? "本场已开启邀约口令（您是发起人，报名免填口令）"
                : verifiedCode
                  ? "需凭邀约口令入池 · <strong style=\"color:#1F6E58;\">✅ 已验证口令，报名时将自动预填</strong>"
                  : `本场需凭发起人分享的邀约口令报名入池${pool.invite_only_hidden ? "（私密口令池 · 大厅隐藏）" : ""}`
            }</span>
          </li>
        `
            : ""
        }
      </ul>
      <div class="mp-gate-honest-note">
        ℹ️ 准入门槛按嘉宾入池申报资料实时校验，线下请仍以实名核验为准。
      </div>
    </div>
  `;
}

function renderRoomMainStageHtml(pool, me) {
  const session = getPlatformVisitorSessionSafe();

  if (me?.status === "matched_exited") {
    return `
      <div class="mp-card">
        <h3 class="mp-card-title">您已成功牵手毕业</h3>
        <p class="mp-cand-bio">您与心仪对象已完成联系方式互换并自动退出打分池，上方纪念卡在结营后 24 小时内均可查看与复制。</p>
        <div>
          <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-action="back-to-lobby">返回同城池大厅</button>
        </div>
        ${!me.exchanged_partner ? renderGradPlainShareRowHtml() : ""}
      </div>
    `;
  }

  if (!me?.in_pool) {
    const canJoin = pool.status === "recruiting";
    return `
      <div class="mp-card">
        <div class="mp-card-head">
          <h3 class="mp-card-title">加入本同城相亲池</h3>
          <span class="mp-badge ${canJoin ? "mp-badge-recruiting" : "mp-badge-ended"}">${canJoin ? "席位开放中" : "已开场/结束"}</span>
        </div>
        <p class="mp-cand-bio">本场为 <strong>${escapeHtml(pool.city)}</strong> 同城 10v10 限时闪约专场（每轮 ${escapeHtml(pool.round_duration_min)} 分钟）。入池后可在破冰公屏交流、查看异性阅后即焚生活照并进行三轮匿名递进打分。</p>
        ${renderRoomAdmissionBoxHtml(pool)}
        <div class="mp-zero-contact-notice">
          🔒 <strong>零前置留联承诺：</strong>报名无需填写手机号或微信号，仅双方互选成功后才各自决定是否交换；任何时候点击「随时退出本池」均立即物理销毁照片并取消待确认互选。
        </div>
        <div>
          ${
            !canJoin
              ? `<span class="mp-card-sub">本池已开场或已结营，不再接受新报名，可返回大厅加入其他报名中专场。</span>`
              : !session.connected
                ? `<button type="button" class="mp-btn mp-btn-primary" data-mp-action="login">一键登录从简账号后报名入池</button>`
                : `<button type="button" class="mp-btn mp-btn-primary" data-mp-action="open-join-modal">${pool.requires_invite && !pool.is_creator ? "凭口令填写资料报名入池" : "立即填写资料报名入池（支持从我的画像一键预填）"}</button>`
          }
        </div>
      </div>
    `;
  }

  if (me.status === "left") {
    return `
      <div class="mp-card">
        <h3 class="mp-card-title">您已退出本相亲池</h3>
        <p class="mp-cand-bio">您的私密联系方式与阅后即焚照片已即时物理清空，可返回大厅选择其他同城专场参与。</p>
        <div>
          <button type="button" class="mp-btn mp-btn-primary mp-btn-sm" data-mp-action="back-to-lobby">返回同城池大厅</button>
        </div>
      </div>
    `;
  }

  if (pool.status === "recruiting") {
    const needM = Math.max(0, Number(pool.min_per_gender || 2) - Number(pool.male_count || 0));
    const needF = Math.max(0, Number(pool.min_per_gender || 2) - Number(pool.female_count || 0));
    return `
      <div class="mp-card">
        <div class="mp-card-head">
          <h3 class="mp-card-title">候场准备中 · 您是「${escapeHtml(me.seat_label)} · ${escapeHtml(me.alias)}」</h3>
          <span class="mp-badge mp-badge-recruiting mp-tabular">男 ${escapeHtml(pool.male_count)}/${escapeHtml(pool.capacity_male)} · 女 ${escapeHtml(pool.female_count)}/${escapeHtml(pool.capacity_female)}</span>
        </div>
        <p class="mp-cand-bio">${pool.can_start ? "当前人数已达开场条件！您可以点击上方「立即开场进入第 1 轮」开启破冰评阅，或在右侧公屏先打个招呼。" : `满 10v10 或到点达到 ${escapeHtml(pool.min_per_gender || 2)}v${escapeHtml(pool.min_per_gender || 2)} 保底即可开场（目前还差 ${needM > 0 ? `男 ${needM} 位` : ""}${needM > 0 && needF > 0 ? "、" : ""}${needF > 0 ? `女 ${needF} 位` : ""}）。`}</p>
        <div class="mp-privacy-vault">
          💡 候场小贴士：您可以在右侧「破冰公屏」聊聊今日话题，或提前上传 1–2 张通过 AI 视觉审核的「阅后即焚生活照」，开场后异性即可拆开限时查看 1 次。
        </div>
      </div>
    `;
  }

  if (pool.status === "ended" || pool.status === "cancelled") {
    return `
      <div class="mp-card">
        <h3 class="mp-card-title">${pool.status === "cancelled" ? "本池未达保底人数已自动解散" : "本场三轮闪约已圆满结营"}</h3>
        <p class="mp-cand-bio">本场累计促成 <strong>${escapeHtml(pool.matched_pairs_count || 0)}</strong> 对双向牵手。未牵手成员的私密联系方式与照片将随本池自动物理清理，感谢真诚参与！</p>
        <div>
          <button type="button" class="mp-btn mp-btn-primary mp-btn-sm" data-mp-action="back-to-lobby">返回大厅浏览其他场次</button>
        </div>
      </div>
    `;
  }

  // 活动轮次 round_1 / round_2 / round_3
  const r2Card =
    pool.current_round >= 2
      ? `
      <section class="mp-r2-card" aria-label="第 2 轮深度三观问答">
        <div class="mp-card-head">
          <strong style="font-size:13.5px;color:#1E3A63;">📝 第 2 轮深度三观补充回答（留池异性可见）</strong>
          <span class="mp-card-sub">≤200字 · 自动脱敏联系方式</span>
        </div>
        <textarea
          id="mpRound2Input"
          class="mp-textarea"
          data-focus-key="round2-answer"
          maxlength="200"
          rows="2"
          placeholder="例如：我对婚后消费观/居住城市/周末节奏的真实想法是…"
        >${escapeHtml(state.room.round2Draft)}</textarea>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span class="mp-card-sub mp-tabular">${state.room.round2Draft.length} / 200</span>
          <button type="button" class="mp-btn mp-btn-primary mp-btn-xs" data-mp-action="save-round2" ${state.room.savingRound2 ? "disabled" : ""}>${state.room.savingRound2 ? "保存中…" : "保存补充回答"}</button>
        </div>
      </section>
    `
      : "";

  const cands = state.room.candidates;
  const candListHtml = cands.length
    ? `<div class="mp-cand-list">${cands.map((c) => renderCandidateCardHtml(c, pool, me)).join("")}</div>`
    : `<div class="mp-empty">当前池内暂无可评阅的在池异性（可能均已牵手毕业或退出）。</div>`;

  return `${r2Card}${candListHtml}`;
}

function renderCandidateCardHtml(c, pool, me) {
  const draft = state.room.ratingDrafts[c.member_uid] || {
    score: Number(c.my_rating?.score || 0),
    tags: Array.isArray(c.my_rating?.impression_tags) ? c.my_rating.impression_tags : [],
    note: String(c.my_rating?.note || ""),
    saving: false,
  };
  const isMutual = c.mutual_status === "pending_confirm" || c.mutual_status === "exchanged";
  const photos = Array.isArray(c.photos) ? c.photos : [];

  const photosHtml = photos.length
    ? `
      <div class="mp-burn-photo-strip" aria-label="对方阅后即焚生活照">
        ${photos
          .map((ph, i) => {
            const cap = ph.caption ? `「${escapeHtml(ph.caption)}」` : `生活照 #${i + 1}`;
            if (ph.already_viewed_by_me) {
              return `
                <button type="button" class="mp-burn-photo-btn is-burned" disabled title="该照片已阅后即焚，无法二次查看">
                  <span>🔥 已阅后即焚 · 不可二次查看</span>
                  <span class="mp-burn-photo-meta">${cap}</span>
                </button>
              `;
            }
            return `
              <button
                type="button"
                class="mp-burn-photo-btn"
                data-mp-action="open-burn-photo"
                data-photo-uid="${escapeHtml(ph.photo_uid)}"
                data-owner-member-uid="${escapeHtml(c.member_uid)}"
                data-owner-label="${escapeHtml(`${c.seat_label} · ${c.alias}`)}"
                data-caption="${escapeHtml(ph.caption || "")}"
                data-ttl="${escapeHtml(ph.view_ttl_sec || 8)}"
                data-ai-model="${escapeHtml(ph.ai_model || "")}"
              >
                <span>🔥 拆开看 1 次 · 限时 ${escapeHtml(ph.view_ttl_sec || 8)} 秒</span>
                <span class="mp-burn-photo-meta">${cap} · AI已审</span>
              </button>
            `;
          })
          .join("")}
      </div>
    `
    : `<div class="mp-card-sub">对方暂未上传阅后即焚生活照</div>`;

  const candLabel = `${c.seat_label} · ${c.alias}`;

  return `
    <article class="mp-cand-card ${isMutual ? "is-mutual" : ""}" data-cand-uid="${escapeHtml(c.member_uid)}">
      <div class="mp-cand-head">
        <div class="mp-cand-id">
          <span class="mp-seat-chip">${escapeHtml(c.seat_label)}</span>
          <span class="mp-cand-alias">${escapeHtml(c.alias)}</span>
          ${isMutual ? `<span class="mp-badge mp-badge-live">✨ 已触发双向心动</span>` : ""}
          ${c.my_rating?.score ? `<span class="mp-badge mp-badge-city mp-tabular">已评 ${escapeHtml(c.my_rating.score)} 分</span>` : ""}
        </div>
        <div class="mp-cand-head-right">
          <div class="mp-cand-facts mp-tabular">
            <span>${escapeHtml(c.age)} 岁</span>
            <span class="mp-fact-dot">·</span>
            <span>${escapeHtml(c.height_cm)} cm</span>
            <span class="mp-fact-dot">·</span>
            <span>${escapeHtml(c.education)}</span>
            <span class="mp-fact-dot">·</span>
            <span>${escapeHtml(c.occupation)}</span>
          </div>
          <div class="mp-cand-safety-actions">
            <button type="button" class="mp-safety-micro-btn" data-mp-action="report-member" data-target-uid="${escapeHtml(c.member_uid)}" data-target-label="${escapeHtml(candLabel)}">举报</button>
            <button type="button" class="mp-safety-micro-btn is-block" data-mp-action="block-member" data-target-uid="${escapeHtml(c.member_uid)}" data-target-label="${escapeHtml(candLabel)}">拉黑</button>
          </div>
        </div>
      </div>

      <p class="mp-cand-bio">${escapeHtml(c.bio)}</p>
      ${c.expectation ? `<div class="mp-cand-expect"><strong>期待对方：</strong>${escapeHtml(c.expectation)}</div>` : ""}
      ${c.round2_answer ? `<div class="mp-cand-r2"><strong>第 2 轮深度问答：</strong>${escapeHtml(c.round2_answer)}</div>` : ""}

      ${photosHtml}

      <div class="mp-rate-panel">
        <div class="mp-score-row">
          <div class="mp-score-stars" role="group" aria-label="给 ${escapeHtml(c.alias)} 打分">
            ${[1, 2, 3, 4, 5]
              .map((sc) => {
                const selected = draft.score === sc;
                const heartCls = sc >= 4 ? "is-heart" : "";
                return `<button type="button" class="mp-star-btn ${heartCls} ${selected ? "is-selected" : ""}" data-mp-action="pick-score" data-target-uid="${escapeHtml(c.member_uid)}" data-score="${sc}" aria-pressed="${selected ? "true" : "false"}">${sc >= 4 ? `★${sc}` : sc}</button>`;
              })
              .join("")}
          </div>
          <span class="mp-score-legend">
            ${
              draft.score >= 4
                ? `已选 ${draft.score} 分（心动档 · 双向 ≥4 分立即匹配）`
                : draft.score > 0
                  ? `已选 ${draft.score} 分（体面保密 · 对方不可见）`
                  : "1–3 分保密，4–5 分消耗本轮心动名额"
            }
          </span>
        </div>

        <div class="mp-tag-picker" aria-label="正向印象标签（最多选 3 枚）">
          ${IMPRESSION_TAG_OPTIONS.map((tag) => {
            const on = draft.tags.includes(tag);
            return `<button type="button" class="mp-imp-tag ${on ? "is-on" : ""}" data-mp-action="toggle-imp-tag" data-target-uid="${escapeHtml(c.member_uid)}" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`;
          }).join("")}
        </div>

        <div class="mp-rate-submit-row">
          <input
            type="text"
            class="mp-input mp-rate-note-input"
            maxlength="60"
            data-target-uid="${escapeHtml(c.member_uid)}"
            data-focus-key="rate-note-${escapeHtml(c.member_uid)}"
            value="${escapeHtml(draft.note)}"
            placeholder="可选悄悄话（≤60字，仅双方牵手后对方可见）"
          />
          <button
            type="button"
            class="mp-btn ${draft.score >= 4 ? "mp-btn-sage" : "mp-btn-primary"} mp-btn-sm"
            data-mp-action="submit-rating"
            data-target-uid="${escapeHtml(c.member_uid)}"
            ${draft.saving ? "disabled" : ""}
          >${draft.saving ? "保存中…" : c.my_rating ? "更新评分" : "提交评分"}</button>
        </div>
      </div>
    </article>
  `;
}

function renderChatCardHtml(pool, me) {
  const canChat = Boolean(me?.in_pool && me?.status === "active" && pool.status !== "ended" && pool.status !== "cancelled");
  return `
    <section class="mp-card" aria-label="同城破冰公屏聊天">
      <div class="mp-card-head">
        <h3 class="mp-card-title">同城破冰公屏</h3>
        <span class="mp-card-sub mp-tabular">${state.room.messages.length} 条动态</span>
      </div>

      ${
        state.room.lastSyncedTreeholePostUid
          ? `
        <div class="mp-sync-toast-bar" role="status" aria-live="polite">
          <span>✓ 已按脱敏规则同步至相亲树洞</span>
          <div class="mp-sync-toast-actions">
            <button type="button" class="mp-btn mp-btn-soft mp-btn-xs" data-mp-action="jump-treehole">一键跳树洞查看 →</button>
            <button type="button" class="mp-safety-micro-btn" data-mp-action="dismiss-sync-bar" aria-label="关闭提示">✕</button>
          </div>
        </div>
      `
          : ""
      }

      ${
        pool.icebreaker_topic
          ? `<div class="mp-chat-topic"><strong>本场破冰话题：</strong>${escapeHtml(pool.icebreaker_topic)}</div>`
          : ""
      }

      <div id="mpChatFeed" class="mp-chat-feed" aria-live="polite">
        ${
          state.room.messages.length
            ? state.room.messages
                .map((m) => {
                  const cls =
                    m.msg_type === "match_announce" || m.msg_type === "celebration"
                      ? "is-celebration"
                      : m.msg_type === "system" || m.msg_type === "topic"
                        ? "is-system"
                        : m.is_mine
                          ? "is-mine"
                          : "";
                  const isSystemMsg =
                    m.msg_type === "match_announce" ||
                    m.msg_type === "celebration" ||
                    m.msg_type === "system" ||
                    m.msg_type === "topic";
                  const canReportMsg = Boolean(!m.is_mine && !isSystemMsg && m.msg_uid);
                  const isMineChat = Boolean(m.is_mine && m.msg_type === "chat" && m.msg_uid);
                  const syncedPostUid = isMineChat ? String(m.synced_treehole_post_uid || "").trim() : "";
                  return `
                    <div class="mp-msg ${cls}">
                      <div class="mp-msg-meta">
                        <span class="mp-msg-sender">${escapeHtml(m.sender_label)}</span>
                        <div class="mp-msg-meta-right">
                          <span class="mp-tabular">${escapeHtml(formatRelativeTime(m.created_at))}</span>
                          ${
                            isMineChat
                              ? syncedPostUid
                                ? `<span class="mp-msg-synced-tag" title="该发言已脱敏同步至相亲树洞">已同步树洞 ✓</span>`
                                : `<button type="button" class="mp-msg-sync-btn" data-mp-action="open-sync-treehole" data-msg-uid="${escapeHtml(m.msg_uid)}">脱敏同步到树洞</button>`
                              : ""
                          }
                          ${
                            canReportMsg
                              ? `<button type="button" class="mp-safety-micro-btn" data-mp-action="report-msg" data-target-uid="${escapeHtml(m.msg_uid)}" data-target-label="${escapeHtml(m.sender_label || "池内消息")}">举报</button><button type="button" class="mp-safety-micro-btn is-block" data-mp-action="block-msg" data-target-uid="${escapeHtml(m.msg_uid)}" data-target-label="${escapeHtml(m.sender_label || "池内成员")}">拉黑</button>`
                              : ""
                          }
                        </div>
                      </div>
                      <div>${escapeHtml(m.body)}</div>
                    </div>
                  `;
                })
                .join("")
            : `<div class="mp-card-sub" style="text-align:center;padding:24px 0;">公屏静候第一句破冰问候…</div>`
        }
      </div>

      <div class="mp-chat-compose">
        <div class="mp-chat-input-row">
          <input
            type="text"
            id="mpChatInput"
            class="mp-input"
            data-focus-key="chat-input"
            maxlength="240"
            value="${escapeHtml(state.room.chatDraft)}"
            placeholder="${canChat ? "发一句破冰互动（严禁留微信/手机号，自动脱敏）" : "仅本池在池活跃成员可发言"}"
            ${canChat ? "" : "disabled"}
          />
          <button type="button" class="mp-btn mp-btn-primary mp-btn-sm" data-mp-action="send-chat" ${!canChat || state.room.sendingChat ? "disabled" : ""}>${state.room.sendingChat ? "…" : "发送"}</button>
        </div>
        <span class="mp-card-sub">按 Enter 发送 · 自动屏蔽联系方式与违规引流</span>
      </div>
    </section>
  `;
}

function renderMyProfileCardHtml(pool, me) {
  if (!me?.in_pool) {
    return `
      <section class="mp-card">
        <h3 class="mp-card-title">我的池内档案与阅后即焚照</h3>
        <p class="mp-card-sub" style="line-height:1.6;">报名入池后，可在此管理您的池内档案、上传经 AI 视觉审核的阅后即焚生活照（最多 2 张），并查看每张照已被几位异性焚毁。</p>
      </section>
    `;
  }

  const isActive = me.status === "active" && pool.status !== "ended" && pool.status !== "cancelled";
  const myPhotos = Array.isArray(me.my_photos) ? me.my_photos : [];
  const activePhotosCount = myPhotos.filter((p) => p.status === "active").length;
  const maxPhotos = Number(state.room.rules?.max_photos_per_member || 2);
  const up = state.room.upload;

  return `
    <section class="mp-card" aria-label="我的池内档案与阅后即焚照">
      <div class="mp-card-head">
        <h3 class="mp-card-title">我的档案 · ${escapeHtml(me.seat_label)}</h3>
        <span class="mp-badge ${me.status === "active" ? "mp-badge-live" : "mp-badge-ended"}">${me.status === "active" ? "在池活跃" : me.status === "matched_exited" ? "已牵手毕业" : "已退池"}</span>
      </div>

      <div class="mp-cand-facts mp-tabular">
        <strong>${escapeHtml(me.alias)}</strong>
        <span class="mp-fact-dot">·</span>
        <span>${escapeHtml(me.age)}岁</span>
        <span class="mp-fact-dot">·</span>
        <span>${escapeHtml(me.height_cm)}cm</span>
        <span class="mp-fact-dot">·</span>
        <span>${escapeHtml(me.education)}</span>
      </div>
      <div class="mp-card-sub">
        🔒 零前置留联：报名阶段未收集手机号或微信号，仅双方互选成功后才各自独立决定是否交换。
      </div>

      ${
        isActive
          ? `
        <div class="mp-ai-scan-notice">
          <strong>🔥 上传阅后即焚生活照（${activePhotosCount}/${maxPhotos} 张）</strong><br/>
          严禁不良/低俗/二维码/广告图 · 客户端先离线去 EXIF 压缩，再强制调用您本人的从简 AI 视觉审核通过后方可入池；异性每人仅可看 1 次即焚。
        </div>

        ${
          activePhotosCount < maxPhotos
            ? `
          <div class="mp-field">
            <input
              type="text"
              id="mpUploadCaptionInput"
              class="mp-input"
              data-focus-key="upload-caption"
              maxlength="30"
              value="${escapeHtml(up.caption)}"
              placeholder="可选照片说明（如：周末徒步抓拍，≤30字）"
            />
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <select id="mpUploadTtlSelect" class="mp-select" style="width:118px;flex-shrink:0;" aria-label="阅后即焚限时">
              ${[5, 8, 10, 12]
                .map((sec) => `<option value="${sec}" ${up.ttlSec === sec ? "selected" : ""}>限时 ${sec} 秒</option>`)
                .join("")}
            </select>
            <label class="mp-btn mp-btn-soft mp-btn-sm" style="flex:1;cursor:pointer;">
              <span>${up.status === "scanning" ? "AI 视觉审核中…" : "选择生活照并 AI 审核上传"}</span>
              <input type="file" id="mpPhotoFileInput" accept="image/jpeg,image/png,image/webp" style="display:none;" ${up.status === "scanning" ? "disabled" : ""} />
            </label>
          </div>
        `
            : `<div class="mp-card-sub">您在本池已上传满 ${maxPhotos} 张阅后即焚照片。</div>`
        }

        ${
          up.status !== "idle"
            ? `
          <div class="mp-upload-status is-${escapeHtml(up.status)}">
            <div>
              ${up.status === "scanning" ? `<span class="mp-spinner" style="vertical-align:-2px;margin-right:5px;"></span>` : ""}
              <strong>${
                up.status === "scanning"
                  ? "正在压缩去 EXIF 并执行 AI 视觉安全扫描…"
                  : up.status === "approved"
                    ? `AI 视觉审核通过 ✓${up.aiModel ? `（${escapeHtml(up.aiModel)}）` : ""}`
                    : up.status === "blocked"
                      ? "AI 拦截未通过 ✕（严禁上传）"
                      : "扫描未完成（严禁跳过审核）"
              }</strong>
            </div>
            ${up.message ? `<div>${escapeHtml(up.message)}</div>` : ""}
            ${
              up.status === "error" && up.lastFile
                ? `<div><button type="button" class="mp-btn mp-btn-amber-soft mp-btn-xs" data-mp-action="retry-photo-upload">重试 AI 扫描上传</button></div>`
                : ""
            }
          </div>
        `
            : ""
        }
      `
          : ""
      }

      ${
        myPhotos.length
          ? `
        <div class="mp-my-photo-list">
          ${myPhotos
            .map(
              (ph, idx) => `
            <div class="mp-my-photo-item">
              <div class="mp-my-photo-info">
                <span class="mp-my-photo-cap">${escapeHtml(ph.caption || `我的阅后即焚照 #${idx + 1}`)}</span>
                <span class="mp-my-photo-meta mp-tabular">限时 ${escapeHtml(ph.view_ttl_sec)}秒 · AI已审${ph.ai_model ? `(${escapeHtml(ph.ai_model)})` : ""} · 已被 <strong>${escapeHtml(ph.viewed_count || 0)}</strong> 位异性阅后即焚</span>
              </div>
              <span class="mp-badge ${ph.status === "active" ? "mp-badge-live" : "mp-badge-ended"}">${ph.status === "active" ? "守护中" : "已销毁"}</span>
            </div>
          `
            )
            .join("")}
        </div>
      `
          : ""
      }
    </section>
  `;
}

/* ==================== 模态框：发起新池 / 报名入池 ==================== */

function ensureModalContainers() {
  if (!document.getElementById("mpCreatePoolModal")) {
    const el = document.createElement("div");
    el.id = "mpCreatePoolModal";
    el.className = "mp-modal-backdrop hidden";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "发起同城相亲池");
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
      if (e.target === el) closeCreatePoolModal();
    });
  }
  if (!document.getElementById("mpJoinPoolModal")) {
    const el = document.createElement("div");
    el.id = "mpJoinPoolModal";
    el.className = "mp-modal-backdrop hidden";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "报名加入同城相亲池");
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
      if (e.target === el) closeJoinPoolModal();
    });
  }
  if (!document.getElementById("mpMatchConfirmModal")) {
    const el = document.createElement("div");
    el.id = "mpMatchConfirmModal";
    el.className = "mp-modal-backdrop hidden";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "互选确认并授权交换联系方式");
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
      if (e.target === el) closeMatchConfirmModal();
    });
  }
  if (!document.getElementById("mpWaitlistJoinModal")) {
    const el = document.createElement("div");
    el.id = "mpWaitlistJoinModal";
    el.className = "mp-modal-backdrop hidden";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "加入异步候场队列");
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
      if (e.target === el) closeWaitlistJoinModal();
    });
  }
  if (!document.getElementById("mpSyncTreeholeModal")) {
    const el = document.createElement("div");
    el.id = "mpSyncTreeholeModal";
    el.className = "mp-modal-backdrop hidden";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "脱敏同步到相亲树洞");
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
      if (e.target === el) closeSyncTreeholeModal();
    });
  }
  if (!document.getElementById("mpBurnPhotoModal")) {
    const el = document.createElement("div");
    el.id = "mpBurnPhotoModal";
    el.className = "mp-burn-modal hidden";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "阅后即焚防截屏查看器");
    document.body.appendChild(el);
    el.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      if (state.burn.open && state.burn.stage === "viewing") {
        triggerBurnSecurityFuse("contextmenu", "检测到右键保存尝试 · 照片已即时熔断焚毁");
      }
    });
    el.addEventListener("dragstart", (e) => e.preventDefault());
    el.addEventListener("selectstart", (e) => e.preventDefault());
    el.addEventListener("copy", (e) => e.preventDefault());
  }
}

function openCreatePoolModal() {
  ensureAccountBoundarySync({ renderOnPurge: true });
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    triggerLogin("请先一键登录从简账号，再发起新的同城相亲池");
    return;
  }
  ensureModalContainers();
  const modal = document.getElementById("mpCreatePoolModal");
  const defaultCity = state.filter.city || "杭州";
  modal.innerHTML = `
    <div class="mp-modal-dialog">
      <div class="mp-modal-head">
        <div>
          <h3 class="mp-modal-title">发起新的同城 10v10 相亲池</h3>
          <div class="mp-card-sub">10男10女标准池 · 支持硬性准入门槛与邀约口令 · 全程零假人</div>
        </div>
        <button type="button" class="mp-modal-close" data-mp-modal-close="create" aria-label="关闭">✕</button>
      </div>
      <div id="mpCreateErr" class="mp-form-error hidden"></div>
      <form id="mpCreatePoolForm" class="mp-shell" style="gap:11px;">
        <div class="mp-form-grid-2">
          <div class="mp-field">
            <label class="mp-label" for="mpCreateCity">同城城市 *</label>
            <input id="mpCreateCity" name="city" class="mp-input" required maxlength="20" value="${escapeHtml(defaultCity)}" placeholder="如：杭州" />
          </div>
          <div class="mp-field">
            <label class="mp-label" for="mpCreateTheme">主题标签</label>
            <input id="mpCreateTheme" name="theme_tag" class="mp-input" maxlength="24" value="90后/95后 · 真诚交友" placeholder="如：互联网/体制内" />
          </div>
        </div>
        <div class="mp-field">
          <label class="mp-label" for="mpCreateTitle">专场标题 *</label>
          <input id="mpCreateTitle" name="title" class="mp-input" required minlength="3" maxlength="48" value="${escapeHtml(`${defaultCity} · 10v10 同城轻熟闪约专场`)}" placeholder="3–48字，如：杭州城西周末 10v10 专场" />
        </div>

        <section class="mp-form-section" aria-label="准入门槛设置">
          <div class="mp-form-section-head">
            <strong class="mp-form-section-title">🎯 准入门槛设置</strong>
            <div class="mp-era-presets" role="group" aria-label="快捷年代范围">
              ${AGE_ERA_PRESETS.map(
                (pr) =>
                  `<button type="button" class="mp-era-chip" data-era-min="${pr.min}" data-era-max="${pr.max}">${escapeHtml(pr.label)}</button>`
              ).join("")}
            </div>
          </div>

          <div class="mp-form-grid-3">
            <div class="mp-field">
              <label class="mp-label" for="mpCreateAgeMin">最小年龄</label>
              <input id="mpCreateAgeMin" name="age_min" type="number" class="mp-input mp-tabular" min="20" max="55" value="24" />
            </div>
            <div class="mp-field">
              <label class="mp-label" for="mpCreateAgeMax">最大年龄</label>
              <input id="mpCreateAgeMax" name="age_max" type="number" class="mp-input mp-tabular" min="20" max="55" value="36" />
            </div>
            <div class="mp-field">
              <label class="mp-label" for="mpCreateMinEdu">最低学历门槛</label>
              <select id="mpCreateMinEdu" name="min_edu_level" class="mp-select">
                ${MIN_EDU_GATE_OPTIONS.map(
                  (opt) => `<option value="${opt.value}">${escapeHtml(opt.label)}</option>`
                ).join("")}
              </select>
            </div>
          </div>

          <label class="mp-checkbox-row">
            <input type="checkbox" id="mpCreateStrictAge" name="strict_age_gate" value="1" />
            <span>设为硬性年龄门槛（超出年龄区间将禁止报名）</span>
          </label>

          <div id="mpCreateGateLogicWrap" class="mp-gate-logic-box hidden">
            <span class="mp-label">双门槛组合关系</span>
            <div class="mp-radio-pills">
              <label class="mp-radio-pill">
                <input type="radio" name="gate_logic" value="all" checked />
                <span>同时满足（且）</span>
              </label>
              <label class="mp-radio-pill">
                <input type="radio" name="gate_logic" value="any" />
                <span>满足任一（或）</span>
              </label>
            </div>
          </div>
        </section>

        <section class="mp-form-section" aria-label="邀约口令设置">
          <div class="mp-form-section-head">
            <strong class="mp-form-section-title">🔑 邀约口令设置（可选）</strong>
            <span class="mp-card-sub">留空则为公开招募池</span>
          </div>
          <div class="mp-field">
            <div class="mp-invite-input-row">
              <input
                id="mpCreateInviteCode"
                name="invite_code"
                class="mp-input"
                maxlength="16"
                placeholder="4–16 位中文/字母/数字（如 K7M9P4）"
                aria-label="邀约口令"
              />
              <button type="button" id="mpCreateRollInviteBtn" class="mp-btn mp-btn-outline mp-btn-sm">🎲 随机生成</button>
              <button type="button" id="mpCreateClearInviteBtn" class="mp-btn mp-btn-outline mp-btn-sm">清空</button>
            </div>
          </div>
          <label id="mpCreateInviteHiddenRow" class="mp-checkbox-row is-disabled">
            <input type="checkbox" id="mpCreateInviteHidden" name="invite_only_hidden" value="1" disabled />
            <span>隐藏于公共大厅，仅凭口令或直达链接可见</span>
          </label>
        </section>

        <div class="mp-form-grid-timing">
          <div class="mp-field">
            <label class="mp-label" for="mpCreateMinGender">保底开池(各性别)</label>
            <input id="mpCreateMinGender" name="min_per_gender" type="number" class="mp-input mp-tabular" min="2" max="10" value="2" />
          </div>
          <div class="mp-field">
            <label class="mp-label" for="mpCreateDur">每轮时长（分钟）</label>
            <input id="mpCreateDur" name="round_duration_min" type="number" class="mp-input mp-tabular" min="5" max="45" value="15" />
          </div>
          <div class="mp-field">
            <label class="mp-label" for="mpCreateStart">计划开场时间</label>
            <input id="mpCreateStart" name="scheduled_start_at" type="datetime-local" class="mp-input mp-tabular" value="${escapeHtml(defaultScheduledDatetimeLocal())}" />
          </div>
        </div>
        <div class="mp-field">
          <label class="mp-label" for="mpCreateTopic">公屏破冰话题</label>
          <input id="mpCreateTopic" name="icebreaker_topic" class="mp-input" maxlength="80" value="如果周末突然多出一天完全属于自己，你最想怎么度过？" />
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px;">
          <button type="button" class="mp-btn mp-btn-outline" data-mp-modal-close="create">取消</button>
          <button type="submit" id="mpCreateSubmitBtn" class="mp-btn mp-btn-primary">立即创建同城池</button>
        </div>
      </form>
    </div>
  `;
  modal.classList.remove("hidden");

  modal.querySelectorAll("[data-mp-modal-close='create']").forEach((b) => {
    b.addEventListener("click", closeCreatePoolModal);
  });

  const strictAgeEl = document.getElementById("mpCreateStrictAge");
  const minEduEl = document.getElementById("mpCreateMinEdu");
  const gateLogicWrap = document.getElementById("mpCreateGateLogicWrap");
  const inviteInputEl = document.getElementById("mpCreateInviteCode");
  const inviteHiddenEl = document.getElementById("mpCreateInviteHidden");
  const inviteHiddenRow = document.getElementById("mpCreateInviteHiddenRow");

  const syncGateLogicVisibility = () => {
    const show = Boolean(strictAgeEl?.checked && Number(minEduEl?.value || 0) > 0);
    gateLogicWrap?.classList.toggle("hidden", !show);
  };

  const syncInviteHiddenState = () => {
    const hasCode = Boolean(normalizeInviteCodeClient(inviteInputEl?.value || ""));
    if (inviteHiddenEl) {
      inviteHiddenEl.disabled = !hasCode;
      if (!hasCode) inviteHiddenEl.checked = false;
    }
    inviteHiddenRow?.classList.toggle("is-disabled", !hasCode);
  };

  strictAgeEl?.addEventListener("change", syncGateLogicVisibility);
  minEduEl?.addEventListener("change", syncGateLogicVisibility);
  inviteInputEl?.addEventListener("input", syncInviteHiddenState);

  modal.querySelectorAll("[data-era-min]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const minEl = document.getElementById("mpCreateAgeMin");
      const maxEl = document.getElementById("mpCreateAgeMax");
      if (minEl) minEl.value = btn.dataset.eraMin || "24";
      if (maxEl) maxEl.value = btn.dataset.eraMax || "36";
    });
  });

  document.getElementById("mpCreateRollInviteBtn")?.addEventListener("click", () => {
    if (inviteInputEl) {
      inviteInputEl.value = generateRandomInviteCode(6);
      syncInviteHiddenState();
    }
  });

  document.getElementById("mpCreateClearInviteBtn")?.addEventListener("click", () => {
    if (inviteInputEl) {
      inviteInputEl.value = "";
      syncInviteHiddenState();
    }
  });

  const form = document.getElementById("mpCreatePoolForm");
  form?.addEventListener("submit", handleCreatePoolSubmit);
}

function closeCreatePoolModal() {
  document.getElementById("mpCreatePoolModal")?.classList.add("hidden");
}

async function handleCreatePoolSubmit(e) {
  e.preventDefault();
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  const form = e.currentTarget;
  const errEl = document.getElementById("mpCreateErr");
  const btn = document.getElementById("mpCreateSubmitBtn");
  const showErr = (msg) => {
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.remove("hidden");
    }
  };
  if (errEl) {
    errEl.classList.add("hidden");
    errEl.textContent = "";
  }

  const fd = new FormData(form);
  const startRaw = String(fd.get("scheduled_start_at") || "").trim();
  const startIso = startRaw ? new Date(startRaw).toISOString() : new Date(Date.now() + 30 * 60000).toISOString();
  const ageMin = Number(fd.get("age_min") || 24);
  const ageMax = Number(fd.get("age_max") || 36);
  if (ageMin > ageMax) {
    showErr("最小年龄不能大于最大年龄，请调整年龄区间。");
    return;
  }

  const strictAgeGate = Boolean(document.getElementById("mpCreateStrictAge")?.checked);
  const minEduLevel = Number(fd.get("min_edu_level") || 0);
  const gateLogic = strictAgeGate && minEduLevel > 0 ? String(fd.get("gate_logic") || "all") : "all";
  const inviteCode = normalizeInviteCodeClient(fd.get("invite_code") || "");
  if (inviteCode && !INVITE_CODE_RE.test(inviteCode)) {
    showErr("邀约口令须为 4–16 位中文、字母、数字、下划线或连字符（不含空格与特殊符号）。");
    return;
  }
  const inviteOnlyHidden = Boolean(inviteCode && document.getElementById("mpCreateInviteHidden")?.checked);

  const payload = {
    city: String(fd.get("city") || "").trim(),
    title: String(fd.get("title") || "").trim(),
    theme_tag: String(fd.get("theme_tag") || "").trim(),
    age_min: ageMin,
    age_max: ageMax,
    strict_age_gate: strictAgeGate,
    min_edu_level: minEduLevel,
    gate_logic: gateLogic,
    invite_code: inviteCode,
    invite_only_hidden: inviteOnlyHidden,
    min_per_gender: Number(fd.get("min_per_gender") || 2),
    round_duration_min: Number(fd.get("round_duration_min") || 15),
    scheduled_start_at: startIso,
    icebreaker_topic: String(fd.get("icebreaker_topic") || "").trim(),
  };

  if (btn) {
    btn.disabled = true;
    btn.textContent = "创建中…";
  }
  try {
    const res = await apiJson("/create", { method: "POST", body: payload });
    if (!isEpochCurrent(reqEpoch)) return;
    if (res.ok && res.data?.pool?.pool_uid) {
      const newUid = res.data.pool.pool_uid;
      if (res.data.pool.creator_invite_code) {
        state.verifiedInviteCodes.set(newUid, normalizeInviteCodeClient(res.data.pool.creator_invite_code));
      }
      closeCreatePoolModal();
      notifyToast(
        inviteCode
          ? "同城相亲池已创建！可在房间顶部「邀约口令管理卡片」一键复制口令与直达链接。"
          : "同城相亲池已创建，快填写资料占个好席位吧！"
      );
      trackPoolEvent("pool_created", {
        city: payload.city,
        strict_age_gate: strictAgeGate,
        min_edu_level: minEduLevel,
        requires_invite: Boolean(inviteCode),
      });
      state.room = createFreshRoomState();
      await loadPoolRoom(newUid, { silent: false });
      if (isEpochCurrent(reqEpoch)) {
        loadMatchPoolLobby({ silent: true });
      }
      return;
    }
    if (res.status === 401) {
      triggerLogin("登录凭证已过期，请重新一键登录后创建相亲池");
      return;
    }
    showErr(res.data?.message || "创建失败，请检查填写内容。");
  } catch (_) {
    if (!isEpochCurrent(reqEpoch)) return;
    showErr("网络连接异常，创建失败请稍后重试。");
  } finally {
    if (isEpochCurrent(reqEpoch) && btn) {
      btn.disabled = false;
      btn.textContent = "立即创建同城池";
    }
  }
}

function updateJoinModalGateCheck(pool) {
  const box = document.getElementById("mpJoinGateCheckBox");
  if (!box || !pool || !hasPoolAdmissionGate(pool)) return;
  const ageVal = document.getElementById("mpJoinAge")?.value;
  const eduVal = document.getElementById("mpJoinEdu")?.value;
  const result = evaluateClientAdmissionGate(pool, { age: ageVal, education: eduVal });

  box.className = `mp-join-gate-check ${result.passed ? "is-pass" : "is-fail"}`;
  if (result.passed) {
    box.innerHTML = `
      <div class="mp-join-gate-title">✓ 当前资料符合本场准入门槛（${escapeHtml(result.reqText)}）</div>
      <div class="mp-join-gate-sub">预检通过 · 最终以服务端实时校验为准</div>
    `;
  } else {
    const logicHint =
      result.logic === "any" && result.hasAgeGate && result.hasEduGate
        ? "本场需满足以下任一条件，当前两项均暂不符："
        : "暂不满足以下准入条件：";
    box.innerHTML = `
      <div class="mp-join-gate-title">✕ 当前资料暂不符合本场准入门槛（${escapeHtml(result.reqText)}）</div>
      <div class="mp-join-gate-sub">${escapeHtml(logicHint)}${escapeHtml(result.failReasons.join("；"))} · 最终以服务端校验为准</div>
    `;
  }
}

function openJoinPoolModal() {
  ensureAccountBoundarySync({ renderOnPurge: true });
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    triggerLogin("请先一键登录从简账号，再报名加入同城相亲池");
    return;
  }
  const pool = state.room.pool;
  if (!pool) return;
  ensureModalContainers();
  const modal = document.getElementById("mpJoinPoolModal");
  const initAlias = resolvePreferredPoolAlias();
  const needsInviteInput = Boolean(pool.requires_invite && !pool.is_creator);
  const prefilledInvite = needsInviteInput
    ? normalizeInviteCodeClient(state.verifiedInviteCodes.get(pool.pool_uid) || "")
    : "";
  const hasGate = hasPoolAdmissionGate(pool);

  modal.innerHTML = `
    <div class="mp-modal-dialog">
      <div class="mp-modal-head">
        <div>
          <h3 class="mp-modal-title">报名入池 · ${escapeHtml(pool.city)}</h3>
          <div class="mp-card-sub">填写真诚简介即可占座（男 ${escapeHtml(pool.male_count)}/${escapeHtml(pool.capacity_male)} · 女 ${escapeHtml(pool.female_count)}/${escapeHtml(pool.capacity_female)}）</div>
        </div>
        <button type="button" class="mp-modal-close" data-mp-modal-close="join" aria-label="关闭">✕</button>
      </div>

      ${hasGate ? `<div id="mpJoinGateCheckBox" class="mp-join-gate-check" role="status" aria-live="polite"></div>` : ""}

      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;background:#F6F8FB;border:1px solid rgba(15,23,42,0.06);border-radius:10px;padding:9px 12px;">
        <span class="mp-card-sub">已配置寻缘雷达「我的画像」？可一键带入性别、年龄、身高与学历</span>
        <button type="button" id="mpPrefillFromProfileBtn" class="mp-btn mp-btn-soft mp-btn-xs">✨ 从「我的画像」一键预填</button>
      </div>

      <div id="mpJoinErr" class="mp-form-error hidden"></div>

      <form id="mpJoinPoolForm" class="mp-shell" style="gap:10px;">
        ${
          needsInviteInput
            ? `
          <div class="mp-join-invite-box">
            <div class="mp-field">
              <label class="mp-label" for="mpJoinInviteCode">
                <span>🔑 邀约口令 *</span>
                ${
                  prefilledInvite
                    ? `<span class="mp-badge mp-badge-live">✅ 已通过口令验证</span>`
                    : `<span class="mp-badge mp-badge-amber">本场必填</span>`
                }
              </label>
              <input
                id="mpJoinInviteCode"
                name="invite_code"
                class="mp-input"
                required
                maxlength="16"
                value="${escapeHtml(prefilledInvite)}"
                placeholder="请输入发起人分享的 4–16 位邀约口令"
              />
            </div>
          </div>
        `
            : ""
        }

        <div class="mp-form-grid-2">
          <div class="mp-field">
            <label class="mp-label" for="mpJoinGender">我的性别 *</label>
            <select id="mpJoinGender" name="gender" class="mp-select" required>
              <option value="M">男嘉宾</option>
              <option value="F">女嘉宾</option>
            </select>
          </div>
          <div class="mp-field">
            <label class="mp-label" for="mpJoinAlias">
              <span>池内昵称 *</span>
              <button type="button" id="mpRollAliasBtn" class="mp-btn mp-btn-outline mp-btn-xs" style="padding:2px 7px;">🎲 换个昵称</button>
            </label>
            <input id="mpJoinAlias" name="alias" class="mp-input" required minlength="2" maxlength="20" value="${escapeHtml(initAlias)}" />
          </div>
        </div>

        <div class="mp-form-grid-3">
          <div class="mp-field">
            <label class="mp-label" for="mpJoinAge">年龄 *</label>
            <input id="mpJoinAge" name="age" type="number" class="mp-input mp-tabular" required min="20" max="55" value="28" />
          </div>
          <div class="mp-field">
            <label class="mp-label" for="mpJoinHeight">身高 (cm) *</label>
            <input id="mpJoinHeight" name="height_cm" type="number" class="mp-input mp-tabular" required min="140" max="220" value="174" />
          </div>
          <div class="mp-field">
            <label class="mp-label" for="mpJoinEdu">最高学历 *</label>
            <select id="mpJoinEdu" name="education" class="mp-select" required>
              ${EDUCATION_OPTIONS.map((ed) => `<option value="${escapeHtml(ed)}">${escapeHtml(ed)}</option>`).join("")}
            </select>
          </div>
        </div>

        <div class="mp-field">
          <label class="mp-label" for="mpJoinOcc">职业 / 行业 *</label>
          <input id="mpJoinOcc" name="occupation" class="mp-input" required maxlength="30" placeholder="如：算法工程师 / 公立教师 / UI 设计师" />
        </div>

        <div class="mp-field">
          <label class="mp-label" for="mpJoinBio">个人简介（10–240字，禁止留微信/手机号） *</label>
          <textarea id="mpJoinBio" name="bio" class="mp-textarea" required minlength="10" maxlength="240" placeholder="介绍下你的性格、工作生活节奏、兴趣爱好或未来定居规划…"></textarea>
        </div>

        <div class="mp-field">
          <label class="mp-label" for="mpJoinExpect">期待的另一半（≤160字）</label>
          <input id="mpJoinExpect" name="expectation" class="mp-input" maxlength="160" placeholder="如：情绪稳定、三观合拍、同城发展" />
        </div>

        <div class="mp-zero-contact-notice">
          🔒 报名无需填写手机号或微信号，仅双方互选成功后才各自决定是否交换。
        </div>

        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px;">
          <button type="button" class="mp-btn mp-btn-outline" data-mp-modal-close="join">取消</button>
          <button type="submit" id="mpJoinSubmitBtn" class="mp-btn mp-btn-primary">确认报名占座</button>
        </div>
      </form>
    </div>
  `;
  modal.classList.remove("hidden");

  modal.querySelectorAll("[data-mp-modal-close='join']").forEach((b) => {
    b.addEventListener("click", closeJoinPoolModal);
  });
  document.getElementById("mpRollAliasBtn")?.addEventListener("click", () => {
    const inp = document.getElementById("mpJoinAlias");
    if (inp) inp.value = pickRandomAlias(inp.value);
  });
  document.getElementById("mpPrefillFromProfileBtn")?.addEventListener("click", applyUserProfilePrefill);
  document.getElementById("mpJoinAge")?.addEventListener("input", () => updateJoinModalGateCheck(pool));
  document.getElementById("mpJoinAge")?.addEventListener("change", () => updateJoinModalGateCheck(pool));
  document.getElementById("mpJoinEdu")?.addEventListener("change", () => updateJoinModalGateCheck(pool));
  document.getElementById("mpJoinPoolForm")?.addEventListener("submit", handleJoinPoolSubmit);

  if (hasGate) {
    updateJoinModalGateCheck(pool);
  }
}

function closeJoinPoolModal() {
  document.getElementById("mpJoinPoolModal")?.classList.add("hidden");
}

function applyUserProfilePrefill() {
  const p = typeof state.deps.getUserProfile === "function" ? state.deps.getUserProfile() : null;
  if (!p || typeof p !== "object") {
    notifyToast("暂未读取到本地画像，请直接填写基础资料");
    return;
  }
  const genderEl = document.getElementById("mpJoinGender");
  const ageEl = document.getElementById("mpJoinAge");
  const heightEl = document.getElementById("mpJoinHeight");
  const eduEl = document.getElementById("mpJoinEdu");
  const expectEl = document.getElementById("mpJoinExpect");

  if (genderEl && (p.my_gender === "M" || p.my_gender === "F")) {
    genderEl.value = p.my_gender;
  }
  if (ageEl && Number(p.my_birth_year) >= 1970 && Number(p.my_birth_year) <= 2006) {
    const calcAge = Math.max(20, Math.min(55, new Date().getFullYear() - Number(p.my_birth_year)));
    ageEl.value = String(calcAge);
  }
  if (heightEl && Number(p.my_height_cm) >= 140 && Number(p.my_height_cm) <= 220) {
    heightEl.value = String(Math.round(Number(p.my_height_cm)));
  }
  if (eduEl && EDU_LEVEL_MAP[Number(p.my_edu_level)]) {
    eduEl.value = EDU_LEVEL_MAP[Number(p.my_edu_level)];
  }
  if (expectEl && !expectEl.value.trim() && p.pref_keywords) {
    expectEl.value = `期待关键词：${String(p.pref_keywords).slice(0, 120)}`;
  }
  if (state.room.pool && hasPoolAdmissionGate(state.room.pool)) {
    updateJoinModalGateCheck(state.room.pool);
  }
  notifyToast("已从「我的画像」一键预填性别、年龄、身高与学历");
}

async function handleJoinPoolSubmit(e) {
  e.preventDefault();
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  const reqPoolUid = state.activePoolUid;
  if (!reqPoolUid) return;
  const form = e.currentTarget;
  const errEl = document.getElementById("mpJoinErr");
  const btn = document.getElementById("mpJoinSubmitBtn");
  const pool = state.room.pool;
  if (errEl) {
    errEl.classList.add("hidden");
    errEl.textContent = "";
  }
  const fd = new FormData(form);
  const payload = {
    gender: String(fd.get("gender") || "M"),
    alias: String(fd.get("alias") || "").trim(),
    age: Number(fd.get("age") || 28),
    height_cm: Number(fd.get("height_cm") || 174),
    education: String(fd.get("education") || "本科"),
    occupation: String(fd.get("occupation") || "").trim(),
    bio: String(fd.get("bio") || "").trim(),
    expectation: String(fd.get("expectation") || "").trim(),
  };

  if (pool?.requires_invite && !pool.is_creator) {
    const inviteCode = normalizeInviteCodeClient(fd.get("invite_code") || "");
    if (!inviteCode) {
      if (errEl) {
        errEl.textContent = "本专场需凭邀约口令报名入池，请先输入邀约口令。";
        errEl.classList.remove("hidden");
      }
      return;
    }
    payload.invite_code = inviteCode;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = "报名占座中…";
  }
  try {
    const res = await apiJson(`/${encodeURIComponent(reqPoolUid)}/join`, {
      method: "POST",
      body: payload,
    });
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    if (res.ok && (res.data?.member || res.data?.member_uid)) {
      if (payload.invite_code && reqPoolUid) {
        state.verifiedInviteCodes.set(reqPoolUid, payload.invite_code);
      }
      closeJoinPoolModal();
      const seatLbl = res.data?.member?.seat_label || res.data?.seat_label || "已入座";
      notifyToast(`报名成功！您已入座「${seatLbl}」（全程零前置留联）`);
      state.notifyPrompt = {
        show: true,
        text: "报名占座成功！开启脱敏提醒，开场或收到双向心动时第一时间通知您。",
      };
      trackPoolEvent("pool_joined", { pool_uid: reqPoolUid, gender: payload.gender });
      broadcastPoolSync(reqPoolUid, "join");
      refreshMyHubSummary({ silent: true });
      await loadPoolRoom(reqPoolUid, { silent: false });
      if (isEpochCurrent(reqEpoch)) {
        loadMatchPoolLobby({ silent: true });
      }
      return;
    }
    if (res.status === 401) {
      triggerLogin("登录凭证已过期，请重新一键登录后报名");
      return;
    }
    if (res.data?.code === "INVALID_INVITE_CODE" && reqPoolUid) {
      state.verifiedInviteCodes.delete(reqPoolUid);
    }
    if (errEl) {
      errEl.textContent = res.data?.message || "报名失败，请检查填写信息。";
      errEl.classList.remove("hidden");
    }
  } catch (_) {
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    if (errEl) {
      errEl.textContent = "网络连接异常，报名失败请重试。";
      errEl.classList.remove("hidden");
    }
  } finally {
    if (isRoomEpochCurrent(reqEpoch, reqPoolUid) && btn) {
      btn.disabled = false;
      btn.textContent = "确认报名占座";
    }
  }
}

/* ==================== 互选确认独立交换联系方式弹窗 (#mpMatchConfirmModal) ==================== */

function openMatchConfirmModal(pairUid, partnerLabel = "") {
  ensureAccountBoundarySync({ renderOnPurge: true });
  if (!pairUid || !state.activePoolUid) return;
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    triggerLogin("请先一键登录从简账号后再确认交换联系方式");
    return;
  }
  ensureModalContainers();
  const modal = document.getElementById("mpMatchConfirmModal");
  modal.dataset.pairUid = pairUid;
  modal.innerHTML = `
    <div class="mp-modal-dialog">
      <div class="mp-modal-head">
        <div>
          <h3 class="mp-modal-title">✨ 互选确认 · 独立授权交换联系方式</h3>
          <div class="mp-card-sub">心动对象：<strong>${escapeHtml(partnerLabel || "池内互选嘉宾")}</strong></div>
        </div>
        <button type="button" class="mp-modal-close" data-mp-modal-close="match-confirm" aria-label="关闭">✕</button>
      </div>

      <div class="mp-zero-contact-notice">
        🔒 <strong>双边独立授权规则：</strong>您填写的联系方式仅在双方均选择「授权交换」后才解锁展示给对方；若任一方选择暂不交换、退池或结营满 24 小时，临时联系方式将立即物理置空。
      </div>

      <div id="mpMatchConfirmErr" class="mp-form-error hidden" role="alert"></div>

      <form id="mpMatchConfirmForm" class="mp-shell" style="gap:11px;">
        <div class="mp-form-grid-2">
          <div class="mp-field">
            <label class="mp-label" for="mpConfirmContactType">联系方式类型 *</label>
            <select id="mpConfirmContactType" name="contact_type" class="mp-select" required>
              <option value="wechat">微信号</option>
              <option value="phone">手机号</option>
              <option value="qq">QQ 号</option>
              <option value="other">其他联系</option>
            </select>
          </div>
          <div class="mp-field">
            <label class="mp-label" for="mpConfirmContactVal">联系账号（3–64 位） *</label>
            <input
              id="mpConfirmContactVal"
              name="contact_value"
              class="mp-input"
              required
              minlength="3"
              maxlength="64"
              autocomplete="off"
              placeholder="仅双方确认后解锁展示给对方"
            />
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;">
          <button type="button" id="mpConfirmDeclineBtn" class="mp-btn mp-btn-outline mp-btn-sm">暂不交换</button>
          <div style="display:flex;gap:8px;">
            <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-modal-close="match-confirm">先想想</button>
            <button type="submit" id="mpConfirmExchangeBtn" class="mp-btn mp-btn-sage mp-btn-sm">授权交换并等待对方确认</button>
          </div>
        </div>
      </form>
    </div>
  `;
  modal.classList.remove("hidden");

  modal.querySelectorAll("[data-mp-modal-close='match-confirm']").forEach((b) => {
    b.addEventListener("click", closeMatchConfirmModal);
  });
  document.getElementById("mpConfirmDeclineBtn")?.addEventListener("click", async () => {
    closeMatchConfirmModal();
    await handleMatchConfirmAction(pairUid, "decline");
  });
  document.getElementById("mpMatchConfirmForm")?.addEventListener("submit", (e) => {
    handleMatchConfirmModalSubmit(e, pairUid);
  });
}

function closeMatchConfirmModal() {
  document.getElementById("mpMatchConfirmModal")?.classList.add("hidden");
}

async function handleMatchConfirmModalSubmit(e, pairUid) {
  e.preventDefault();
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  const reqPoolUid = state.activePoolUid;
  if (!reqPoolUid || !pairUid) return;
  const form = e.currentTarget;
  const errEl = document.getElementById("mpMatchConfirmErr");
  const btn = document.getElementById("mpConfirmExchangeBtn");
  const showErr = (msg) => {
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.remove("hidden");
    }
  };
  if (errEl) {
    errEl.classList.add("hidden");
    errEl.textContent = "";
  }

  const fd = new FormData(form);
  const contactType = String(fd.get("contact_type") || "wechat").trim();
  const contactVal = String(fd.get("contact_value") || "")
    .replace(/[\r\n\t]/g, "")
    .trim();

  if (contactVal.length < 3 || contactVal.length > 64) {
    showErr("联系账号长度须为 3–64 个字符。");
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = "提交授权中…";
  }
  try {
    const res = await apiJson(
      `/${encodeURIComponent(reqPoolUid)}/matches/${encodeURIComponent(pairUid)}/confirm`,
      {
        method: "POST",
        body: {
          decision: "exchange",
          contact_type: contactType,
          contact_value: contactVal,
        },
      }
    );
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    if (res.ok) {
      closeMatchConfirmModal();
      if (res.data?.status === "exchanged") {
        notifyToast("🎉 恭喜双向牵手成功！已为您解锁对方联系方式并生成纪念卡！");
      } else if (res.data?.status === "waiting_partner") {
        const masked = res.data?.my_contact_masked ? `（已暂存：${res.data.my_contact_masked}）` : "";
        notifyToast(res.data?.message || `您已授权交换联系方式${masked}，待对方确认后立即双向解锁！`);
      } else {
        notifyToast("已更新互选确认状态");
      }
      broadcastPoolSync(reqPoolUid, "match_confirm");
      refreshMyHubSummary({ silent: true });
      await loadPoolRoom(reqPoolUid, { silent: false });
      if (isEpochCurrent(reqEpoch)) {
        loadMatchPoolLobby({ silent: true });
      }
      return;
    }
    if (res.status === 401) {
      closeMatchConfirmModal();
      triggerLogin("登录凭证已过期，请重新一键登录后确认交换");
      return;
    }
    if (res.status === 403 && res.data?.code === "USER_BLOCKED") {
      closeMatchConfirmModal();
      notifyToast(res.data?.message || "双方存在拉黑屏蔽关系，本次互选已自动取消", true);
      await loadPoolRoom(reqPoolUid, { silent: false });
      return;
    }
    showErr(res.data?.message || "提交失败，对方可能已牵手或退池。");
  } catch (_) {
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    showErr("网络连接异常，提交失败请重试。");
  } finally {
    if (isRoomEpochCurrent(reqEpoch, reqPoolUid) && btn) {
      btn.disabled = false;
      btn.textContent = "授权交换并等待对方确认";
    }
  }
}

/* ==================== 杭州单城试点 · 异步候场报名弹窗 (#mpWaitlistJoinModal) ==================== */

function openWaitlistJoinModal() {
  ensureAccountBoundarySync({ renderOnPurge: true });
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    triggerLogin("请先一键登录从简账号，再加入同城异步候场队列");
    return;
  }
  ensureModalContainers();
  const modal = document.getElementById("mpWaitlistJoinModal");
  const city = state.waitlist.city || "杭州";
  const initAlias = resolvePreferredPoolAlias();
  const chosenSlots = state.waitlist.selectedSlots.length
    ? state.waitlist.selectedSlots
    : ["今晚 20:00", "明晚 20:00"];

  modal.innerHTML = `
    <div class="mp-modal-dialog">
      <div class="mp-modal-head">
        <div>
          <h3 class="mp-modal-title">加入异步候场队列 · ${escapeHtml(city)}</h3>
          <div class="mp-card-sub">免留联系方式入列 · 凑满 ≥2男 ≥2女 自动发起 30 分钟出席确认</div>
        </div>
        <button type="button" class="mp-modal-close" data-mp-modal-close="waitlist" aria-label="关闭">✕</button>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;background:#F6F8FB;border:1px solid rgba(15,23,42,0.06);border-radius:10px;padding:9px 12px;">
        <span class="mp-card-sub">已配置「我的画像」？一键带入性别、年龄、身高与学历</span>
        <button type="button" id="mpWlPrefillBtn" class="mp-btn mp-btn-soft mp-btn-xs">✨ 从「我的画像」一键预填</button>
      </div>

      <div id="mpWaitlistErr" class="mp-form-error hidden" role="alert"></div>

      <form id="mpWaitlistJoinForm" class="mp-shell" style="gap:10px;">
        <div class="mp-field">
          <span class="mp-label">已选可参与时段（1–5 个） *</span>
          <div class="mp-slot-picker" id="mpWlModalSlotPicker">
            ${WAITLIST_SLOT_OPTIONS.map((slot) => {
              const on = chosenSlots.includes(slot);
              return `<label class="mp-slot-check-pill ${on ? "is-selected" : ""}"><input type="checkbox" name="preferred_slots" value="${escapeHtml(slot)}" ${on ? "checked" : ""} /><span>${escapeHtml(slot)}</span></label>`;
            }).join("")}
          </div>
        </div>

        <div class="mp-form-grid-2">
          <div class="mp-field">
            <label class="mp-label" for="mpWlGender">我的性别 *</label>
            <select id="mpWlGender" name="gender" class="mp-select" required>
              <option value="M">男嘉宾</option>
              <option value="F">女嘉宾</option>
            </select>
          </div>
          <div class="mp-field">
            <label class="mp-label" for="mpWlAlias">
              <span>池内昵称 *</span>
              <button type="button" id="mpWlRollAliasBtn" class="mp-btn mp-btn-outline mp-btn-xs" style="padding:2px 7px;">🎲 换个昵称</button>
            </label>
            <input id="mpWlAlias" name="alias" class="mp-input" required minlength="2" maxlength="20" value="${escapeHtml(initAlias)}" />
          </div>
        </div>

        <div class="mp-form-grid-3">
          <div class="mp-field">
            <label class="mp-label" for="mpWlAge">年龄 *</label>
            <input id="mpWlAge" name="age" type="number" class="mp-input mp-tabular" required min="20" max="55" value="28" />
          </div>
          <div class="mp-field">
            <label class="mp-label" for="mpWlHeight">身高 (cm) *</label>
            <input id="mpWlHeight" name="height_cm" type="number" class="mp-input mp-tabular" required min="140" max="220" value="174" />
          </div>
          <div class="mp-field">
            <label class="mp-label" for="mpWlEdu">最高学历 *</label>
            <select id="mpWlEdu" name="education" class="mp-select" required>
              ${EDUCATION_OPTIONS.map((ed) => `<option value="${escapeHtml(ed)}">${escapeHtml(ed)}</option>`).join("")}
            </select>
          </div>
        </div>

        <div class="mp-field">
          <label class="mp-label" for="mpWlOcc">职业 / 行业 *</label>
          <input id="mpWlOcc" name="occupation" class="mp-input" required maxlength="30" placeholder="如：算法工程师 / 公立教师 / UI 设计师" />
        </div>

        <div class="mp-field">
          <label class="mp-label" for="mpWlBio">个人简介（10–240字，禁止留微信/手机号） *</label>
          <textarea id="mpWlBio" name="bio" class="mp-textarea" required minlength="10" maxlength="240" placeholder="介绍下你的性格、工作生活节奏、兴趣爱好或定居规划…"></textarea>
        </div>

        <div class="mp-field">
          <label class="mp-label" for="mpWlExpect">期待的另一半（≤160字）</label>
          <input id="mpWlExpect" name="expectation" class="mp-input" maxlength="160" placeholder="如：情绪稳定、三观合拍、同城发展" />
        </div>

        <label class="mp-checkbox-row">
          <input type="checkbox" id="mpWlModalSubscribe" name="subscribe_next_pool" ${state.waitlist.subscribeNext ? "checked" : ""} />
          <span>空池开场时提醒我（自动订阅下一场脱敏通知）</span>
        </label>

        <div class="mp-zero-contact-notice">
          🔒 候场与报名全程无需填写手机号或微信号，仅在入池后双方互选成功时才各自决定是否交换。
        </div>

        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px;">
          <button type="button" class="mp-btn mp-btn-outline" data-mp-modal-close="waitlist">取消</button>
          <button type="submit" id="mpWlSubmitBtn" class="mp-btn mp-btn-primary">确认入列异步候场</button>
        </div>
      </form>
    </div>
  `;
  modal.classList.remove("hidden");

  modal.querySelectorAll("[data-mp-modal-close='waitlist']").forEach((b) => {
    b.addEventListener("click", closeWaitlistJoinModal);
  });
  document.getElementById("mpWlRollAliasBtn")?.addEventListener("click", () => {
    const inp = document.getElementById("mpWlAlias");
    if (inp) inp.value = pickRandomAlias(inp.value);
  });
  document.getElementById("mpWlPrefillBtn")?.addEventListener("click", () => {
    const p = typeof state.deps.getUserProfile === "function" ? state.deps.getUserProfile() : null;
    if (!p || typeof p !== "object") {
      notifyToast("暂未读取到本地画像，请直接填写基础资料");
      return;
    }
    const gEl = document.getElementById("mpWlGender");
    const aEl = document.getElementById("mpWlAge");
    const hEl = document.getElementById("mpWlHeight");
    const eEl = document.getElementById("mpWlEdu");
    const exEl = document.getElementById("mpWlExpect");
    if (gEl && (p.my_gender === "M" || p.my_gender === "F")) gEl.value = p.my_gender;
    if (aEl && Number(p.my_birth_year) >= 1970 && Number(p.my_birth_year) <= 2006) {
      aEl.value = String(Math.max(20, Math.min(55, new Date().getFullYear() - Number(p.my_birth_year))));
    }
    if (hEl && Number(p.my_height_cm) >= 140 && Number(p.my_height_cm) <= 220) {
      hEl.value = String(Math.round(Number(p.my_height_cm)));
    }
    if (eEl && EDU_LEVEL_MAP[Number(p.my_edu_level)]) {
      eEl.value = EDU_LEVEL_MAP[Number(p.my_edu_level)];
    }
    if (exEl && !exEl.value.trim() && p.pref_keywords) {
      exEl.value = `期待关键词：${String(p.pref_keywords).slice(0, 120)}`;
    }
    notifyToast("已从「我的画像」一键预填候场基础资料");
  });
  document.getElementById("mpWlModalSlotPicker")?.addEventListener("change", (e) => {
    const lbl = e.target.closest(".mp-slot-check-pill");
    if (lbl) lbl.classList.toggle("is-selected", Boolean(e.target.checked));
  });
  document.getElementById("mpWaitlistJoinForm")?.addEventListener("submit", handleWaitlistJoinSubmit);
}

function closeWaitlistJoinModal() {
  document.getElementById("mpWaitlistJoinModal")?.classList.add("hidden");
}

async function handleWaitlistJoinSubmit(e) {
  e.preventDefault();
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  const form = e.currentTarget;
  const errEl = document.getElementById("mpWaitlistErr");
  const btn = document.getElementById("mpWlSubmitBtn");
  const showErr = (msg) => {
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.remove("hidden");
    }
  };
  if (errEl) {
    errEl.classList.add("hidden");
    errEl.textContent = "";
  }

  const fd = new FormData(form);
  const slots = fd
    .getAll("preferred_slots")
    .map((s) => String(s || "").trim())
    .filter(Boolean)
    .slice(0, 5);
  if (!slots.length) {
    showErr("请至少勾选 1 个可参与时段（最多 5 个）。");
    return;
  }

  const city = state.waitlist.city || "杭州";
  const subscribeNext = Boolean(document.getElementById("mpWlModalSubscribe")?.checked);
  const payload = {
    city,
    gender: String(fd.get("gender") || "M"),
    alias: String(fd.get("alias") || "").trim(),
    age: Number(fd.get("age") || 28),
    height_cm: Number(fd.get("height_cm") || 174),
    education: String(fd.get("education") || "本科"),
    occupation: String(fd.get("occupation") || "").trim(),
    bio: String(fd.get("bio") || "").trim(),
    expectation: String(fd.get("expectation") || "").trim(),
    preferred_slots: slots,
    subscribe_next_pool: subscribeNext,
  };

  if (btn) {
    btn.disabled = true;
    btn.textContent = "入列候场中…";
  }
  try {
    const res = await apiJson("/waitlist/join", {
      method: "POST",
      body: payload,
    });
    if (!isEpochCurrent(reqEpoch)) return;
    if (res.ok) {
      state.waitlist.selectedSlots = slots;
      state.waitlist.subscribeNext = subscribeNext;
      closeWaitlistJoinModal();
      const isPendingConfirm = res.data?.status === "confirm_pending";
      notifyToast(
        isPendingConfirm
          ? "🎉 同城已凑满 2v2！请立即点击候场面板顶部的「立即确认出席」锁定席位！"
          : `已加入 ${city} 异步候场队列（零留联）！凑满 2v2 后将第一时间提醒您确认出席。`
      );
      state.notifyPrompt = {
        show: true,
        text: isPendingConfirm
          ? "已触发 2v2 出席确认！可开启脱敏提醒以免错过后续动态。"
          : "已入列异步候场！开启脱敏提醒，凑满 2v2 开场时第一时间通知您。",
      };
      trackPoolEvent("pool_waitlist_joined", { city, slots_count: slots.length });
      refreshMyHubSummary({ silent: true });
      await loadWaitlistStatus(city, { silent: false });
      if (isEpochCurrent(reqEpoch)) {
        loadMatchPoolLobby({ silent: true });
      }
      return;
    }
    if (res.status === 401) {
      closeWaitlistJoinModal();
      triggerLogin("登录凭证已过期，请重新一键登录后加入候场");
      return;
    }
    showErr(res.data?.message || "加入候场失败，请检查填写内容。");
  } catch (_) {
    if (!isEpochCurrent(reqEpoch)) return;
    showErr("网络连接异常，入列候场失败请稍后重试。");
  } finally {
    if (isEpochCurrent(reqEpoch) && btn) {
      btn.disabled = false;
      btn.textContent = "确认入列异步候场";
    }
  }
}

async function handleWaitlistConfirm() {
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  if (state.waitlist.confirming) return;
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    triggerLogin("请先登录后确认出席");
    return;
  }
  state.waitlist.confirming = true;
  renderPanelPreservingFocus();
  try {
    const res = await apiJson("/waitlist/confirm", { method: "POST" });
    if (!isEpochCurrent(reqEpoch)) return;
    if (res.ok) {
      refreshMyHubSummary({ silent: true });
      if (res.data?.status === "converted" && res.data?.pool_uid) {
        notifyToast("🎉 2v2 出席确认达成！已自动并入活动室，正在进入…");
        state.room = createFreshRoomState();
        await loadPoolRoom(res.data.pool_uid, { silent: false });
        if (isEpochCurrent(reqEpoch)) {
          loadMatchPoolLobby({ silent: true });
        }
        return;
      }
      notifyToast("已确认出席！等待同批其余嘉宾确认凑齐 2v2 后自动入池。");
      await loadWaitlistStatus(state.waitlist.city, { silent: false });
      return;
    }
    notifyToast(res.data?.message || "确认出席失败，可能已超时或状态已变化", true);
    await loadWaitlistStatus(state.waitlist.city, { silent: false });
  } catch (_) {
    if (!isEpochCurrent(reqEpoch)) return;
    notifyToast("网络连接异常，确认出席失败请重试", true);
  } finally {
    if (isEpochCurrent(reqEpoch)) {
      state.waitlist.confirming = false;
      if (state.tabActive && state.view === "lobby") {
        renderPanelPreservingFocus();
      }
    }
  }
}

async function handleWaitlistLeave() {
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  if (state.waitlist.leaving) return;
  state.waitlist.leaving = true;
  renderPanelPreservingFocus();
  try {
    const res = await apiJson("/waitlist/leave", { method: "POST" });
    if (!isEpochCurrent(reqEpoch)) return;
    if (res.ok) {
      notifyToast("已退出异步候场队列");
      refreshMyHubSummary({ silent: true });
      await loadWaitlistStatus(state.waitlist.city, { silent: false });
      if (isEpochCurrent(reqEpoch)) {
        loadMatchPoolLobby({ silent: true });
      }
    } else {
      notifyToast(res.data?.message || "退出候场失败", true);
    }
  } catch (_) {
    if (!isEpochCurrent(reqEpoch)) return;
    notifyToast("网络异常，退出候场失败", true);
  } finally {
    if (isEpochCurrent(reqEpoch)) {
      state.waitlist.leaving = false;
      if (state.tabActive && state.view === "lobby") {
        renderPanelPreservingFocus();
      }
    }
  }
}

/* ==================== 7 层阅后即焚防保存/防下载/防截屏渲染器 ==================== */

function markCandidatePhotoBurnedLocally(photoUid) {
  if (!photoUid || !Array.isArray(state.room.candidates)) return;
  let changed = false;
  for (const c of state.room.candidates) {
    if (!Array.isArray(c.photos)) continue;
    for (const ph of c.photos) {
      if (ph.photo_uid === photoUid && !ph.already_viewed_by_me) {
        ph.already_viewed_by_me = true;
        ph.viewed_at = new Date().toISOString();
        changed = true;
      }
    }
  }
  if (changed && state.tabActive && state.view === "room") {
    renderPanelPreservingFocus();
  }
}

function clearBurnGraceTimer() {
  if (state.burn.blurGraceTimer) {
    clearTimeout(state.burn.blurGraceTimer);
    state.burn.blurGraceTimer = null;
  }
}

function wipeBurnPixelBuffers(paintFuseStamp = false, stampText = "已阅后即焚") {
  const b = state.burn;
  clearBurnGraceTimer();
  if (b.tickTimer) {
    clearInterval(b.tickTimer);
    b.tickTimer = null;
  }
  if (b.watermarkTimer) {
    clearInterval(b.watermarkTimer);
    b.watermarkTimer = null;
  }
  if (b.cleanImageData && b.cleanImageData.data) {
    try {
      b.cleanImageData.data.fill(0);
    } catch (_) {}
  }
  b.cleanImageData = null;

  const canvas = document.getElementById("mpBurnCanvas");
  if (canvas) {
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const w = canvas.width || 440;
      const h = canvas.height || 300;
      // 0ms 涂黑并叠加静态保护噪点
      ctx.fillStyle = "#0B1120";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "rgba(148, 163, 184, 0.14)";
      for (let i = 0; i < 420; i += 1) {
        const nx = Math.random() * w;
        const ny = Math.random() * h;
        ctx.fillRect(nx, ny, 2, 2);
      }
      if (paintFuseStamp) {
        ctx.fillStyle = "rgba(180, 35, 24, 0.92)";
        ctx.font = "bold 20px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(stampText, w / 2, h / 2);
      }
    }
  }
}

function renderBurnFrameWithWatermark() {
  const b = state.burn;
  if (!b.open || b.stage !== "viewing" || !b.cleanImageData) return;
  const canvas = document.getElementById("mpBurnCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  canvas.width = b.imgW;
  canvas.height = b.imgH;
  ctx.putImageData(b.cleanImageData, 0, 0);

  // 直接在 <canvas> 像素层绘制斜向网格动态防盗摄追踪水印（每秒漂移 + 精确到秒时间）
  b.frameTick += 1;
  const liveStamp = `${b.watermarkText} · ${formatBeijingNowClock().slice(11)}`;
  const driftX = (b.frameTick * 17) % 120;
  const driftY = (b.frameTick * 11) % 90;

  ctx.save();
  ctx.translate(b.imgW / 2, b.imgH / 2);
  ctx.rotate(-0.42);
  const fontSize = Math.max(12, Math.min(18, Math.round(b.imgW / 32)));
  ctx.font = `600 ${fontSize}px -apple-system, "PingFang SC", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const spanX = Math.max(b.imgW, b.imgH) * 1.4;
  const spanY = Math.max(b.imgW, b.imgH) * 1.4;
  const stepX = Math.max(240, fontSize * 18);
  const stepY = Math.max(92, fontSize * 6.5);

  for (let y = -spanY + driftY; y <= spanY; y += stepY) {
    for (let x = -spanX + driftX; x <= spanX; x += stepX) {
      ctx.fillStyle = "rgba(15, 23, 42, 0.24)";
      ctx.fillText(liveStamp, x + 1, y + 1);
      ctx.fillStyle = "rgba(255, 255, 255, 0.34)";
      ctx.fillText(liveStamp, x, y);
    }
  }
  ctx.restore();
}

function reportBurnSecurityEventSilently(poolUid, photoUid, eventType) {
  if (!poolUid || !photoUid) return;
  apiJson(`/${encodeURIComponent(poolUid)}/photos/${encodeURIComponent(photoUid)}/security-event`, {
    method: "POST",
    body: { event_type: eventType },
  }).catch(() => {});
}

function triggerBurnSecurityFuse(eventType, msgText = "检测到失焦/截屏尝试 · 照片已即时熔断焚毁") {
  const b = state.burn;
  if (!b.open || b.stage !== "viewing") return;
  // 0ms 同步熔断清空画布与像素缓存
  b.stage = "fused";
  b.message = msgText;
  wipeBurnPixelBuffers(true, "已即时熔断焚毁");
  detachBurnSecurityGuards();
  markCandidatePhotoBurnedLocally(b.photoUid);
  reportBurnSecurityEventSilently(b.poolUid, b.photoUid, eventType);
  renderBurnModalContent();
}

function scheduleBurnBlurGraceFuse(eventType, msgText) {
  const b = state.burn;
  if (!b.open || b.stage !== "viewing") return;
  if (b.blurGraceTimer) return;
  // 800ms 失焦宽限期：避免移动端下拉通知栏/输入法/系统权限弹窗误伤；超时仍 document.hidden === true 再执行熔断
  b.blurGraceTimer = setTimeout(() => {
    b.blurGraceTimer = null;
    if (state.burn.open && state.burn.stage === "viewing" && document.hidden === true) {
      triggerBurnSecurityFuse(eventType, msgText);
    }
  }, BURN_BLUR_GRACE_MS);
}

function onBurnVisibilityChange() {
  if (!state.burn.open || state.burn.stage !== "viewing") return;
  if (!document.hidden) {
    clearBurnGraceTimer();
    return;
  }
  scheduleBurnBlurGraceFuse("visibility_hidden", "检测到切屏或隐藏窗口超过 800ms · 照片已熔断焚毁");
}

function onBurnWindowBlur() {
  if (!state.burn.open || state.burn.stage !== "viewing") return;
  // 移动端触屏与普通 blur 均采用 800ms 宽限期，不再 0ms 瞬时误伤
  const isCoarse = Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
  scheduleBurnBlurGraceFuse(
    isCoarse ? "coarse_blur" : "blur",
    "检测到失焦并切离页面 · 照片已熔断焚毁"
  );
}

function onBurnWindowFocus() {
  if (!document.hidden) {
    clearBurnGraceTimer();
  }
}

function onBurnWindowResize() {
  const b = state.burn;
  if (!b.open || b.stage !== "viewing") return;
  const dw = Math.abs(window.innerWidth - b.openWinW);
  const dh = Math.abs(window.innerHeight - b.openWinH);
  if (dw > 120 || dh > 120) {
    triggerBurnSecurityFuse("resize_anomaly", "检测到窗口尺寸突变（疑似开发者工具/分屏录屏）· 照片已即时熔断焚毁");
  }
}

function onBurnKeyDown(e) {
  const b = state.burn;
  if (!b.open) return;
  if (e.key === "Escape") {
    e.preventDefault();
    closeBurnModal();
    return;
  }
  if (b.stage !== "viewing") return;

  const key = String(e.key || "");
  const lower = key.toLowerCase();
  const hasMod = e.metaKey || e.ctrlKey;

  if (key === "PrintScreen") {
    e.preventDefault();
    triggerBurnSecurityFuse("print_screen_key", "检测到 PrintScreen 截屏键 · 照片已即时熔断焚毁");
    return;
  }
  if (key === "F12") {
    e.preventDefault();
    triggerBurnSecurityFuse("shortcut_key", "检测到 F12 调试快捷键 · 照片已即时熔断焚毁");
    return;
  }
  if (hasMod && e.shiftKey && ["3", "4", "5", "s", "i", "j", "c"].includes(lower)) {
    e.preventDefault();
    triggerBurnSecurityFuse("shortcut_key", "检测到系统截屏/检查组合键 · 照片已即时熔断焚毁");
    return;
  }
  if (hasMod && ["s", "p", "u"].includes(lower)) {
    e.preventDefault();
    triggerBurnSecurityFuse("shortcut_key", "检测到保存/打印/源码快捷键 · 照片已即时熔断焚毁");
  }
}

function attachBurnSecurityGuards() {
  const b = state.burn;
  if (b.guardsAttached) return;
  b.guardsAttached = true;
  b.openWinW = window.innerWidth;
  b.openWinH = window.innerHeight;
  document.addEventListener("visibilitychange", onBurnVisibilityChange);
  window.addEventListener("blur", onBurnWindowBlur);
  window.addEventListener("focus", onBurnWindowFocus);
  window.addEventListener("resize", onBurnWindowResize);
  window.addEventListener("keydown", onBurnKeyDown, true);
}

function detachBurnSecurityGuards() {
  const b = state.burn;
  clearBurnGraceTimer();
  if (!b.guardsAttached) return;
  b.guardsAttached = false;
  document.removeEventListener("visibilitychange", onBurnVisibilityChange);
  window.removeEventListener("blur", onBurnWindowBlur);
  window.removeEventListener("focus", onBurnWindowFocus);
  window.removeEventListener("resize", onBurnWindowResize);
  window.removeEventListener("keydown", onBurnKeyDown, true);
}

function openBurnPhotoConfirmModal({ photoUid, ownerMemberUid = "", ownerLabel, caption, ttlSec, aiModel }) {
  ensureAccountBoundarySync({ renderOnPurge: true });
  if (!state.activePoolUid) return;
  ensureModalContainers();
  wipeBurnPixelBuffers(false);
  detachBurnSecurityGuards();

  Object.assign(state.burn, {
    open: true,
    stage: "confirm",
    poolUid: state.activePoolUid,
    photoUid,
    ownerMemberUid: String(ownerMemberUid || ""),
    ownerLabel: ownerLabel || "池内异性",
    caption: caption || "",
    ttlSec: Math.max(5, Math.min(12, Number(ttlSec) || 8)),
    remainingMs: (Number(ttlSec) || 8) * 1000,
    startedAt: 0,
    watermarkText: "",
    aiModel: aiModel || "",
    message: "",
    cleanImageData: null,
    imgW: 0,
    imgH: 0,
    frameTick: 0,
  });

  const modal = document.getElementById("mpBurnPhotoModal");
  modal.classList.remove("hidden");
  renderBurnModalContent();
}

function closeBurnModal() {
  const b = state.burn;
  const wasViewing = b.stage === "viewing";
  wipeBurnPixelBuffers(false);
  detachBurnSecurityGuards();
  if (wasViewing && b.photoUid) {
    markCandidatePhotoBurnedLocally(b.photoUid);
  }
  b.open = false;
  b.stage = "confirm";
  document.getElementById("mpBurnPhotoModal")?.classList.add("hidden");
}

function decodeBase64ToUint8Array(b64) {
  const binStr = atob(b64);
  const len = binStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

async function consumeAndRenderBurnPhoto() {
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  const b = state.burn;
  if (!b.open || !b.poolUid || !b.photoUid) return;
  const reqPoolUid = b.poolUid;
  const reqPhotoUid = b.photoUid;
  b.stage = "loading";
  b.message = "";
  renderBurnModalContent();

  try {
    const res = await apiJson(
      `/${encodeURIComponent(reqPoolUid)}/photos/${encodeURIComponent(reqPhotoUid)}/consume`,
      { method: "POST" }
    );
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid) || !b.open || b.photoUid !== reqPhotoUid) {
      if (res?.data && res.data.payload_b64) res.data.payload_b64 = "";
      return;
    }

    if (res.status === 410 || res.data?.code === "PHOTO_ALREADY_BURNED") {
      b.stage = "burned";
      b.message = res.data?.message || "该照片已阅后即焚，您已查看过 1 次，无法再次查看。";
      markCandidatePhotoBurnedLocally(b.photoUid);
      renderBurnModalContent();
      return;
    }

    if (!res.ok || !res.data?.payload_b64) {
      b.stage = "error";
      b.message = res.data?.message || "无法拆开该阅后即焚照片，请确认当前在池状态。";
      renderBurnModalContent();
      return;
    }

    const mime = String(res.data.mime_type || "image/jpeg");
    const ttl = Math.max(5, Math.min(12, Number(res.data.view_ttl_sec) || b.ttlSec || 8));
    b.ttlSec = ttl;
    b.watermarkText = String(res.data.watermark_text || "寻缘雷达 · 阅后即焚禁止传播");
    b.aiModel = String(res.data.ai_model || b.aiModel || "");

    // 严禁创建图像标签或 blob: URL：仅在内存解码为 ImageBitmap -> 离屏画布提取像素 -> 立即销毁位图与原字符串
    let bytes = decodeBase64ToUint8Array(String(res.data.payload_b64));
    res.data.payload_b64 = "";

    let bitmap = null;
    try {
      const memBlob = new Blob([bytes], { type: mime });
      if (typeof createImageBitmap === "function") {
        bitmap = await createImageBitmap(memBlob);
      } else {
        throw new Error("当前浏览器不支持安全位图解码器");
      }
      if (!isRoomEpochCurrent(reqEpoch, reqPoolUid) || !b.open || b.photoUid !== reqPhotoUid) {
        return;
      }
      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width || 1, bitmap.height || 1));
      const w = Math.max(1, Math.round((bitmap.width || 600) * scale));
      const h = Math.max(1, Math.round((bitmap.height || 600) * scale));

      const off = document.createElement("canvas");
      off.width = w;
      off.height = h;
      const offCtx = off.getContext("2d", { willReadFrequently: true });
      offCtx.drawImage(bitmap, 0, 0, w, h);
      b.cleanImageData = offCtx.getImageData(0, 0, w, h);
      b.imgW = w;
      b.imgH = h;
      off.width = 1;
      off.height = 1;
    } finally {
      try {
        bytes.fill(0);
      } catch (_) {}
      bytes = null;
      if (bitmap && typeof bitmap.close === "function") {
        try {
          bitmap.close();
        } catch (_) {}
      }
      bitmap = null;
    }

    // 服务端已原子消费：本地卡片立即标记永久已焚
    markCandidatePhotoBurnedLocally(b.photoUid);

    b.stage = "viewing";
    b.startedAt = Date.now();
    b.remainingMs = ttl * 1000;
    b.frameTick = 0;

    renderBurnModalContent();
    renderBurnFrameWithWatermark();
    attachBurnSecurityGuards();

    // 每 1 秒重绘一次像素级漂移水印
    b.watermarkTimer = setInterval(() => {
      if (b.open && b.stage === "viewing") {
        renderBurnFrameWithWatermark();
      }
    }, 1000);

    // 平滑倒计时（归零瞬间彻底清空画布并不可再看）
    const totalMs = ttl * 1000;
    b.tickTimer = setInterval(() => {
      if (!b.open || b.stage !== "viewing") return;
      const elapsed = Date.now() - b.startedAt;
      const rem = Math.max(0, totalMs - elapsed);
      b.remainingMs = rem;
      const secEl = document.getElementById("mpBurnSecLeft");
      const barEl = document.getElementById("mpBurnTimerFill");
      if (secEl) secEl.textContent = `${Math.ceil(rem / 1000)} 秒`;
      if (barEl) barEl.style.width = `${Math.max(0, (rem / totalMs) * 100)}%`;
      if (rem <= 0) {
        b.stage = "burned";
        b.message = "限时倒计时结束，照片已自动焚毁并从内存彻底抹除，无法二次查看。";
        wipeBurnPixelBuffers(true, "已自动阅后即焚");
        detachBurnSecurityGuards();
        renderBurnModalContent();
      }
    }, 120);
  } catch (err) {
    b.stage = "error";
    b.message = err?.message || "安全渲染照片失败，请重试。";
    wipeBurnPixelBuffers(false);
    detachBurnSecurityGuards();
    renderBurnModalContent();
  }
}

function renderBurnModalContent() {
  const modal = document.getElementById("mpBurnPhotoModal");
  if (!modal) return;
  const b = state.burn;

  let bodyHtml = "";
  if (b.stage === "confirm") {
    bodyHtml = `
      <div class="mp-burn-confirm-box">
        <strong>🔥 即将拆开一次性阅后即焚照片</strong>
        <div>来自：<strong>${escapeHtml(b.ownerLabel)}</strong>${b.caption ? ` · 「${escapeHtml(b.caption)}」` : ""}</div>
        <div>• 服务端原子单次消费，<strong>每人仅可查看 1 次</strong>，刷新或重开均无法再看；</div>
        <div>• 限时 <strong>${escapeHtml(b.ttlSec)} 秒</strong>自动焚毁，并叠加您的匿名编号动态像素追踪水印；</div>
        <div>• 禁止右键保存或按截屏/调试快捷键；切屏隐藏超过 800ms 自动熔断清空画布，但仍无法绝对阻止另一台设备物理拍屏。</div>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;">
        <button type="button" class="mp-btn mp-btn-outline" data-mp-burn-action="close">先不看了</button>
        <button type="button" class="mp-btn mp-btn-primary" data-mp-burn-action="confirm-consume">🔥 立即拆开查看（仅 1 次）</button>
      </div>
    `;
  } else if (b.stage === "loading") {
    bodyHtml = `
      <div class="mp-burn-stage" style="color:#E2E8F0;gap:10px;font-size:13px;">
        <span class="mp-spinner" style="border-color:rgba(255,255,255,0.2);border-top-color:#FFFFFF;"></span>
        <span>正在安全解码至受保护画布…</span>
      </div>
    `;
  } else if (b.stage === "viewing") {
    bodyHtml = `
      <div class="mp-burn-timer-row mp-tabular">
        <span>🔥 阅后即焚倒计时 · 禁止切屏与截屏</span>
        <span id="mpBurnSecLeft">${escapeHtml(Math.ceil(b.remainingMs / 1000))} 秒</span>
      </div>
      <div class="mp-burn-timer-bar">
        <div id="mpBurnTimerFill" class="mp-burn-timer-fill" style="width:100%"></div>
      </div>
      <div class="mp-burn-stage">
        <canvas id="mpBurnCanvas" class="mp-burn-canvas" aria-label="受保护阅后即焚照片画布"></canvas>
        <div class="mp-burn-shield" aria-hidden="true"></div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <span class="mp-card-sub">${b.caption ? `说明：${escapeHtml(b.caption)}` : "已叠加动态像素追踪水印"}${b.aiModel ? ` · AI已审(${escapeHtml(b.aiModel)})` : ""}</span>
        <button type="button" class="mp-btn mp-btn-danger-outline mp-btn-sm" data-mp-burn-action="close">立即关闭并焚毁</button>
      </div>
    `;
  } else if (b.stage === "fused") {
    bodyHtml = `
      <div class="mp-burn-fused-box" role="alert">
        🛡️ ${escapeHtml(b.message || "检测到失焦/截屏尝试 · 照片已即时熔断焚毁")}
      </div>
      <div class="mp-burn-stage" style="min-height:150px;">
        <canvas id="mpBurnCanvas" class="mp-burn-canvas" width="440" height="150"></canvas>
        <div class="mp-burn-shield" aria-hidden="true"></div>
      </div>
      <div style="display:flex;justify-content:flex-end;">
        <button type="button" class="mp-btn mp-btn-primary mp-btn-sm" data-mp-burn-action="close">我知道了</button>
      </div>
    `;
  } else if (b.stage === "burned") {
    bodyHtml = `
      <div class="mp-burn-confirm-box" style="background:#F6F8FB;border-color:rgba(15,23,42,0.1);color:#334155;">
        <strong>🔥 照片已阅后即焚</strong>
        <div>${escapeHtml(b.message || "该照片已销毁，不可二次查看。")}</div>
      </div>
      <div style="display:flex;justify-content:flex-end;">
        <button type="button" class="mp-btn mp-btn-primary mp-btn-sm" data-mp-burn-action="close">关闭</button>
      </div>
    `;
  } else {
    bodyHtml = `
      <div class="mp-form-error">${escapeHtml(b.message || "无法查看照片")}</div>
      <div style="display:flex;justify-content:flex-end;">
        <button type="button" class="mp-btn mp-btn-outline mp-btn-sm" data-mp-burn-action="close">关闭</button>
      </div>
    `;
  }

  const showSafetyBar = Boolean(b.photoUid && (b.stage === "confirm" || b.stage === "viewing" || b.stage === "burned" || b.stage === "fused"));

  modal.innerHTML = `
    <div class="mp-burn-dialog">
      <div class="mp-modal-head">
        <div>
          <h3 class="mp-modal-title">阅后即焚 · ${escapeHtml(b.ownerLabel)}</h3>
          <div class="mp-card-sub">无下载链接 · 受控 Canvas 渲染 · 7 层隐私防护</div>
        </div>
        <button type="button" class="mp-modal-close" data-mp-burn-action="close" aria-label="关闭">✕</button>
      </div>
      ${bodyHtml}
      ${
        showSafetyBar
          ? `
        <div class="mp-burn-safety-row">
          <button type="button" class="mp-btn mp-btn-outline mp-btn-xs" data-mp-burn-action="report-photo">🚩 举报照片</button>
          <button type="button" class="mp-btn mp-btn-danger-outline mp-btn-xs" data-mp-burn-action="block-owner">🚫 拉黑对方</button>
        </div>
      `
          : ""
      }
      <div class="mp-burn-honest-note">
        限时查看无法绝对防止物理翻拍，已叠加动态像素追踪水印；如遇恶意骚扰或违规内容，可立即举报或拉黑对方。
      </div>
    </div>
  `;

  modal.querySelectorAll("[data-mp-burn-action='close']").forEach((btn) => {
    btn.addEventListener("click", closeBurnModal);
  });
  modal.querySelector("[data-mp-burn-action='confirm-consume']")?.addEventListener("click", consumeAndRenderBurnPhoto);
  modal.querySelector("[data-mp-burn-action='report-photo']")?.addEventListener("click", () => {
    const snap = {
      poolUid: b.poolUid,
      photoUid: b.photoUid,
      ownerLabel: b.ownerLabel,
    };
    closeBurnModal();
    openSafetyReportModal({
      targetType: "pool_photo",
      targetUid: snap.photoUid,
      poolUid: snap.poolUid,
      targetLabel: `${snap.ownerLabel} 的生活照`,
      defaultAction: "report",
      onDone: () => {
        if (state.activePoolUid) loadPoolRoom(state.activePoolUid, { silent: false });
      },
    });
  });
  modal.querySelector("[data-mp-burn-action='block-owner']")?.addEventListener("click", () => {
    const snap = {
      poolUid: b.poolUid,
      photoUid: b.photoUid,
      ownerMemberUid: b.ownerMemberUid,
      ownerLabel: b.ownerLabel,
    };
    closeBurnModal();
    openSafetyReportModal({
      targetType: snap.ownerMemberUid ? "pool_member" : "pool_photo",
      targetUid: snap.ownerMemberUid || snap.photoUid,
      poolUid: snap.poolUid,
      targetLabel: snap.ownerLabel,
      defaultAction: "block",
      onDone: () => {
        if (state.activePoolUid) loadPoolRoom(state.activePoolUid, { silent: false });
      },
    });
  });

  if (b.stage === "fused") {
    wipeBurnPixelBuffers(true, "已即时熔断焚毁");
  }
}

/* ==================== 池内交互业务动作 ==================== */

async function handleLeavePoolConfirmed() {
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  const reqPoolUid = state.activePoolUid;
  if (!reqPoolUid || state.room.leaving) return;
  state.room.leaving = true;
  renderPanel();
  try {
    const res = await apiJson(`/${encodeURIComponent(reqPoolUid)}/leave`, { method: "POST" });
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    if (res.ok) {
      const destroyed = Number(res.data?.destroyed_photos_count || 0);
      notifyToast(`已退出本相亲池，隐私联系方式与 ${destroyed} 张照片已物理销毁`);
      broadcastPoolSync(reqPoolUid, "leave");
      state.room = createFreshRoomState();
      disconnectRoomRealtime();
      state.view = "lobby";
      state.activePoolUid = "";
      await loadMatchPoolLobby({ silent: false });
    } else {
      notifyToast(res.data?.message || "退出失败，请稍后重试", true);
    }
  } catch (_) {
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    notifyToast("网络异常，退池失败请重试", true);
  } finally {
    if (isEpochCurrent(reqEpoch)) {
      state.room.leaving = false;
      renderPanel();
    }
  }
}

async function handleStartOrAdvancePool(action) {
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  const reqPoolUid = state.activePoolUid;
  if (!reqPoolUid || state.room.advancing) return;
  state.room.advancing = true;
  renderPanel();
  try {
    const res = await apiJson(`/${encodeURIComponent(reqPoolUid)}/${action}`, { method: "POST" });
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    if (res.ok) {
      notifyToast(action === "start" ? "已开场进入第 1 轮破冰初印象！" : "已切换至下一阶段！");
      broadcastPoolSync(reqPoolUid, action);
      await loadPoolRoom(reqPoolUid, { silent: false });
      if (isEpochCurrent(reqEpoch)) {
        loadMatchPoolLobby({ silent: true });
      }
    } else {
      notifyToast(res.data?.message || "操作失败，请确认当前池状态与人数条件", true);
    }
  } catch (_) {
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    notifyToast("网络连接异常，操作失败", true);
  } finally {
    if (isRoomEpochCurrent(reqEpoch, reqPoolUid)) {
      state.room.advancing = false;
      renderPanel();
    }
  }
}

async function handleSaveRound2Answer() {
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  const reqPoolUid = state.activePoolUid;
  if (!reqPoolUid) return;
  const answer = String(state.room.round2Draft || "").trim();
  if (answer.length < 2) {
    notifyToast("请至少填写 2 个字的深度三观补充回答", true);
    return;
  }
  state.room.savingRound2 = true;
  renderPanelPreservingFocus();
  try {
    const res = await apiJson(`/${encodeURIComponent(reqPoolUid)}/profile-update`, {
      method: "POST",
      body: { round2_answer: answer },
    });
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    if (res.ok) {
      state.room.round2Draft = String(res.data?.round2_answer || answer);
      notifyToast(res.data?.pii_redacted ? "补充回答已保存（已自动脱敏敏感联系方式）" : "第 2 轮深度问答已保存");
      broadcastPoolSync(reqPoolUid, "profile_update");
      await loadPoolRoom(reqPoolUid, { silent: true });
    } else {
      notifyToast(res.data?.message || "保存失败", true);
    }
  } catch (_) {
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    notifyToast("网络异常，保存失败", true);
  } finally {
    if (isRoomEpochCurrent(reqEpoch, reqPoolUid)) {
      state.room.savingRound2 = false;
      renderPanelPreservingFocus();
    }
  }
}

async function handleSubmitRating(targetUid) {
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  const reqPoolUid = state.activePoolUid;
  if (!reqPoolUid) return;
  const draft = state.room.ratingDrafts[targetUid];
  if (!draft || !draft.score || draft.score < 1 || draft.score > 5) {
    notifyToast("请先点击 1–5 分选择评分", true);
    return;
  }
  draft.saving = true;
  renderPanelPreservingFocus();
  try {
    const res = await apiJson(`/${encodeURIComponent(reqPoolUid)}/rate`, {
      method: "POST",
      body: {
        target_member_uid: targetUid,
        score: draft.score,
        impression_tags: draft.tags.slice(0, 3),
        note: String(draft.note || "").trim().slice(0, 60),
      },
    });
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    if (res.ok) {
      draft.dirty = false;
      if (res.data?.mutual_triggered) {
        notifyToast("✨ 双向心动达成！快在顶部确认是否牵手交换联系方式！");
      } else {
        notifyToast(`评分已保存（本轮 ≥4 分心动已用 ${res.data?.high_score_used ?? 0}/${res.data?.high_score_limit ?? 3}）`);
      }
      broadcastPoolSync(reqPoolUid, "rate");
      await loadPoolRoom(reqPoolUid, { silent: true });
    } else {
      notifyToast(res.data?.message || "提交评分失败", true);
    }
  } catch (_) {
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    notifyToast("网络异常，评分保存失败", true);
  } finally {
    if (isRoomEpochCurrent(reqEpoch, reqPoolUid)) {
      if (state.room.ratingDrafts[targetUid]) {
        state.room.ratingDrafts[targetUid].saving = false;
      }
      renderPanelPreservingFocus();
    }
  }
}

async function handleMatchConfirmAction(pairUid, decision) {
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  const reqPoolUid = state.activePoolUid;
  if (!reqPoolUid || !pairUid || state.room.confirmingPairUid) return;
  state.room.confirmingPairUid = pairUid;
  renderPanel();
  try {
    const res = await apiJson(
      `/${encodeURIComponent(reqPoolUid)}/matches/${encodeURIComponent(pairUid)}/confirm`,
      { method: "POST", body: { decision: decision === "exchange" ? "exchange" : "decline" } }
    );
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    if (res.ok) {
      if (res.data?.status === "exchanged") {
        notifyToast("🎉 恭喜双向牵手成功！已为您解锁对方联系方式并生成纪念卡！");
      } else if (res.data?.status === "waiting_partner") {
        notifyToast(res.data?.message || "您已确认牵手，等待对方点头确认后即互换联系方式！");
      } else {
        notifyToast("已礼貌婉拒本次交换，临时联系方式已物理清空");
      }
      broadcastPoolSync(reqPoolUid, "match_confirm");
      refreshMyHubSummary({ silent: true });
      await loadPoolRoom(reqPoolUid, { silent: false });
      if (isEpochCurrent(reqEpoch)) {
        loadMatchPoolLobby({ silent: true });
      }
    } else {
      notifyToast(res.data?.message || "操作失败，对方可能已牵手或离池", true);
    }
  } catch (_) {
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    notifyToast("网络异常，操作失败", true);
  } finally {
    if (isRoomEpochCurrent(reqEpoch, reqPoolUid)) {
      state.room.confirmingPairUid = "";
      renderPanel();
    }
  }
}

async function handleSendChat() {
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  const reqPoolUid = state.activePoolUid;
  if (!reqPoolUid) return;
  const body = String(state.room.chatDraft || "").trim();
  if (body.length < 2) {
    notifyToast("破冰发言至少 2 个字", true);
    return;
  }
  if (state.room.sendingChat) return;
  state.room.sendingChat = true;
  renderPanelPreservingFocus();
  try {
    const res = await apiJson(`/${encodeURIComponent(reqPoolUid)}/messages`, {
      method: "POST",
      body: { body },
    });
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    if (res.ok) {
      state.room.chatDraft = "";
      if (res.data?.message) {
        state.room.messages.push(res.data.message);
      }
      if (res.data?.pii_redacted) {
        notifyToast("发言已发送（检测到疑似微信号/手机号，已自动隐私脱敏）");
      }
      broadcastPoolSync(reqPoolUid, "chat");
      await loadPoolRoom(reqPoolUid, { silent: true });
    } else {
      notifyToast(res.data?.message || "发送失败", true);
    }
  } catch (_) {
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    notifyToast("网络异常，发送失败", true);
  } finally {
    if (isRoomEpochCurrent(reqEpoch, reqPoolUid)) {
      state.room.sendingChat = false;
      renderPanelPreservingFocus();
    }
  }
}

async function handleUploadPoolPhoto(file) {
  const { epoch: reqEpoch, accountKey: reqAccountKey } = ensureAccountBoundarySync({ renderOnPurge: true });
  const reqPoolUid = state.activePoolUid;
  if (!file || !reqPoolUid) return;
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    state.room.upload.status = "error";
    state.room.upload.message = "请先一键登录从简账号，授权使用本人 AI 额度完成照片视觉安全扫描。";
    renderPanelPreservingFocus();
    return;
  }
  const frozenAuth = Object.freeze({
    headers: Object.freeze(buildScanRequestHeaders(session)),
    credentials: "same-origin",
  });

  state.room.upload.lastFile = file;
  state.room.upload.status = "scanning";
  state.room.upload.message = "正在剥离 EXIF 隐私信息并提交本人 AI 视觉安全扫描…";
  state.room.upload.aiModel = "";
  renderPanelPreservingFocus();

  try {
    const compressed = await compressAndStripExifForPool(file);
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid) || deriveCurrentAccountKey() !== reqAccountKey) return;
    const res = await apiJson(`/${encodeURIComponent(reqPoolUid)}/photos/upload`, {
      method: "POST",
      frozenAuth,
      body: {
        data_url: compressed.dataUrl,
        width: compressed.width,
        height: compressed.height,
        caption: String(state.room.upload.caption || "").trim().slice(0, 30),
        view_ttl_sec: Number(state.room.upload.ttlSec || 8),
      },
    });
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid) || deriveCurrentAccountKey() !== reqAccountKey) return;

    if (res.ok && res.data?.photo) {
      state.room.upload.status = "approved";
      state.room.upload.aiModel = String(res.data.photo.ai_model || "");
      state.room.upload.message = `已通过 AI 视觉安全审核并入池（限时 ${res.data.photo.view_ttl_sec} 秒阅后即焚）`;
      state.room.upload.caption = "";
      state.room.upload.lastFile = null;
      notifyToast("阅后即焚生活照已通过 AI 视觉审核并成功上传！");
      broadcastPoolSync(reqPoolUid, "photo_upload");
      await loadPoolRoom(reqPoolUid, { silent: true });
      return;
    }

    if (res.status === 422 || res.data?.code === "IMAGE_MODERATION_BLOCKED") {
      const cats = Array.isArray(res.data?.categories) ? res.data.categories.filter((c) => c && c !== "none") : [];
      const catText = cats.map((c) => IMAGE_VIOLATION_LABELS[c] || c).join(" / ");
      state.room.upload.status = "blocked";
      state.room.upload.message =
        res.data?.message || (catText ? `检测到违规内容（${catText}），已拦截严禁上传` : "未通过 AI 视觉安全审核，禁止上传");
      state.room.upload.lastFile = null;
      renderPanelPreservingFocus();
      return;
    }

    if (res.status === 401) {
      state.room.upload.status = "error";
      state.room.upload.message = res.data?.message || "登录凭证过期或未授权 AI 权限，请重新一键登录从简账号后重试。";
    } else if (res.status === 402) {
      state.room.upload.status = "error";
      state.room.upload.message = res.data?.message || "您的从简 AI 额度不足，无法完成图片安全扫描（严禁跳过审核上传）。";
    } else if (res.status === 429) {
      state.room.upload.status = "error";
      state.room.upload.message = res.data?.message || "今日图片 AI 扫描次数已达上限，请明日再试。";
    } else if (res.status === 503) {
      state.room.upload.status = "error";
      state.room.upload.message = res.data?.message || "AI 视觉安全通道暂不可用，严禁跳过审核上传，请稍后重试。";
    } else {
      state.room.upload.status = "error";
      state.room.upload.message = res.data?.message || `图片 AI 审核未通过（HTTP ${res.status}），请重试。`;
    }
    renderPanelPreservingFocus();
  } catch (err) {
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    state.room.upload.status = "error";
    state.room.upload.message = err?.message || "图片处理或 AI 审核失败，请更换 JPG/PNG/WebP 照片重试。";
    renderPanelPreservingFocus();
  }
}

async function handleResolveInviteSubmit() {
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  if (state.inviteLookup.loading) return;
  const raw = String(state.inviteLookup.code || "").trim();
  const code = normalizeInviteCodeClient(raw);
  if (!code) {
    state.inviteLookup.errorMsg = "请先输入 4–16 位邀约口令。";
    renderPanelPreservingFocus();
    return;
  }
  if (!INVITE_CODE_RE.test(code)) {
    state.inviteLookup.errorMsg = "口令格式不正确：仅支持 4–16 位中文、字母、数字、下划线或连字符。";
    renderPanelPreservingFocus();
    return;
  }

  state.inviteLookup.loading = true;
  state.inviteLookup.errorMsg = "";
  renderPanelPreservingFocus();

  try {
    const res = await apiJson("/resolve-invite", {
      method: "POST",
      body: { invite_code: code },
    });
    if (!isEpochCurrent(reqEpoch)) return;
    if (res.ok && res.data?.pool_uid) {
      const targetUid = String(res.data.pool_uid);
      state.verifiedInviteCodes.set(targetUid, code);
      state.inviteLookup.code = "";
      state.inviteLookup.errorMsg = "";
      state.inviteLookup.loading = false;
      state.room = createFreshRoomState();
      notifyToast("口令验证成功！已直达专场，报名时将自动预填口令。");
      trackPoolEvent("pool_invite_resolved", { pool_uid: targetUid });
      await loadPoolRoom(targetUid, { silent: false });
      return;
    }
    state.inviteLookup.errorMsg = res.data?.message || "未找到该邀约口令对应的进行中专场，请核对后重试。";
  } catch (_) {
    if (!isEpochCurrent(reqEpoch)) return;
    state.inviteLookup.errorMsg = "网络连接异常，暂时无法验证邀约口令，请稍后重试。";
  } finally {
    if (isEpochCurrent(reqEpoch)) {
      state.inviteLookup.loading = false;
      if (state.tabActive && state.view === "lobby") {
        renderPanelPreservingFocus();
      }
    }
  }
}

function handleCopyInviteShare(pool) {
  if (!pool) return;
  const code = pool.requires_invite ? String(pool.creator_invite_code || "") : "";
  const link = buildPoolInviteShareLink(pool.pool_uid, code);
  const gateLine = pool.admission_summary ? `\n准入门槛：${pool.admission_summary}` : "";
  const codeLine = code ? `\n🔑 邀约口令：${code}` : "";
  const text = `【寻缘雷达 · 同城相亲池邀约】\n专场：${pool.title}（${pool.city}）${gateLine}${codeLine}\n👉 直达链接：${link}`;
  copyTextWithFeedback(text, code ? "已复制邀约文案（含口令与直达链接）！" : "已复制专场分享文案（含直达链接）！");
}

function handleCopyCardInviteShare(poolUid) {
  const pool = state.lobby.pools.find((p) => p.pool_uid === poolUid);
  if (!pool) return;
  const link = buildPoolInviteShareLink(pool.pool_uid, "");
  const progressText = String(pool.invite_share_text || "").trim();
  const cntM = Number(pool.male_count || 0);
  const cntF = Number(pool.female_count || 0);
  const minG = Number(pool.min_per_gender || 2);
  const needM = Math.max(0, minG - cntM);
  const needF = Math.max(0, minG - cntF);
  const fallbackLine =
    needM === 0 && needF === 0
      ? `${pool.title}当前 ${cntM}男${cntF}女，已达 ${minG}v${minG} 保底开场人数`
      : `${pool.title}当前 ${cntM}男${cntF}女，还差${needM > 0 ? ` ${needM}位男生` : ""}${needF > 0 ? ` ${needF}位女生` : ""}即可 ${minG}v${minG} 开场`;
  const text = `${progressText || fallbackLine}\n报名零留联，互选后独立交换联系方式。\n👉 直达链接：${link}`;
  copyTextWithFeedback(text, "已复制含当前 2v2 进度的脱敏邀约文案！");
}

/* ==================== V5.17.0 原作者主动脱敏同步树洞 & 毕业无隐私邀请 ==================== */

function handleCopyPlainGradInvite() {
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "";
  const pureLink = `${origin}/?tab=pool&from=grad_share`;
  const shareText = `推荐一个真诚克制的相亲交友工具「寻缘雷达 MatchRadar」：报名零前置留联，双向心动后才独立决定是否交换联系方式。\n${pureLink}`;
  trackPoolEvent("pool_grad_plain_share_copied");
  copyTextWithFeedback(shareText, "已复制无隐私普通邀请链接（不含任何场次或配对信息）！");
}

function jumpToTreeholeTab() {
  const tabBtn = document.querySelector('[data-tab="treehole"]');
  if (tabBtn && typeof tabBtn.click === "function") {
    tabBtn.click();
    return;
  }
  window.dispatchEvent(new CustomEvent("mr:switch-tab", { detail: { tab: "treehole" } }));
}

function escapeRegExpClient(raw) {
  return String(raw || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function collectKnownPoolMemberAliases() {
  const seen = new Set();
  const addAlias = (raw) => {
    const clean = String(raw || "").trim();
    if (!clean || Array.from(clean).length < 2) return;
    if (/^(?:系统|官方|场控|播报|寻缘雷达)/.test(clean)) return;
    seen.add(clean);
    try {
      const nfkc = clean.normalize("NFKC").trim();
      if (nfkc && Array.from(nfkc).length >= 2) seen.add(nfkc);
    } catch (_) {}
  };

  addAlias(state.room.me?.alias);
  addAlias(state.room.me?.exchanged_partner?.partner_alias);
  if (Array.isArray(state.room.me?.mutual_matches)) {
    for (const mm of state.room.me.mutual_matches) {
      addAlias(mm?.partner_alias);
    }
  }
  if (Array.isArray(state.room.candidates)) {
    for (const c of state.room.candidates) {
      addAlias(c?.alias);
    }
  }
  if (Array.isArray(state.room.messages)) {
    for (const m of state.room.messages) {
      if (m?.msg_type && m.msg_type !== "chat") continue;
      const lbl = String(m?.sender_label || "").trim();
      if (lbl.includes("·")) {
        const parts = lbl.split("·");
        addAlias(parts.slice(1).join("·"));
      }
    }
  }

  return Array.from(seen).sort((a, b) => Array.from(b).length - Array.from(a).length);
}

function desensitizePoolMsgClient(rawText, pool = state.room.pool) {
  let text = String(rawText || "").trim();
  if (!text) return "";
  try {
    text = text.normalize("NFKC");
  } catch (_) {}

  // 1. 剥离全角/半角/中文数字座号变体（如 男 1 号、男1号、1号男、女三号、三号女、女二号）
  text = text.replace(
    /(?:男|女)(?:嘉宾|生)?\s*[0-9０-９一二三四五六七八九十零〇两]{1,3}\s*号/g,
    "一位嘉宾"
  );
  text = text.replace(
    /[0-9０-９一二三四五六七八九十零〇两]{1,3}\s*号\s*(?:男|女)(?:嘉宾|生)?/g,
    "一位嘉宾"
  );

  // 2. 剥离场次编号、已知邀约口令与专场标题
  const poolUid = String(pool?.pool_uid || "").trim();
  if (poolUid) {
    text = text.replace(new RegExp(escapeRegExpClient(poolUid), "gi"), "");
  }
  const creatorCode = String(pool?.creator_invite_code || "").trim();
  if (creatorCode && creatorCode.length >= 4) {
    text = text.replace(new RegExp(escapeRegExpClient(creatorCode), "gi"), "");
  }
  const verifiedCode = poolUid ? String(state.verifiedInviteCodes.get(poolUid) || "").trim() : "";
  if (verifiedCode && verifiedCode.length >= 4) {
    text = text.replace(new RegExp(escapeRegExpClient(verifiedCode), "gi"), "");
  }
  const poolTitle = String(pool?.title || "").trim();
  if (poolTitle && Array.from(poolTitle).length >= 2) {
    let normTitle = poolTitle;
    try {
      normTitle = poolTitle.normalize("NFKC").trim();
    } catch (_) {}
    text = text.replace(new RegExp(escapeRegExpClient(poolTitle), "gi"), "同城活动");
    if (normTitle && normTitle !== poolTitle) {
      text = text.replace(new RegExp(escapeRegExpClient(normTitle), "gi"), "同城活动");
    }
  }

  // 3. 剥离本场城市（含 city 与 city + "市"）→ "某城"
  const rawCity = String(pool?.city || "").trim();
  const baseCity = rawCity.replace(/市$/, "").trim();
  if (baseCity && Array.from(baseCity).length >= 2) {
    text = text.replace(new RegExp(`${escapeRegExpClient(baseCity)}市?`, "g"), "某城");
  }

  // 4. 剥离本池已知成员马甲（长度 >= 2）→ "某位嘉宾"
  const knownAliases = collectKnownPoolMemberAliases();
  for (const alias of knownAliases) {
    if (alias === "某位嘉宾" || alias === "一位嘉宾" || alias === "某城" || alias === "同城活动") {
      continue;
    }
    text = text.replace(new RegExp(escapeRegExpClient(alias), "gi"), "某位嘉宾");
  }

  return text.replace(/\s{2,}/g, " ").trim();
}

function deriveDefaultTreeholeTitle(desensitizedBody) {
  const clean = String(desensitizedBody || "")
    .replace(/^[\s，。！？、；：,.!?;:·—-]+/, "")
    .trim();
  if (!clean) return "相亲池破冰随想";
  const firstClause = clean.split(/[。！？!?\n]/)[0].trim() || clean;
  const chars = Array.from(firstClause);
  if (chars.length < 2) return "相亲池破冰随想";
  if (chars.length <= 28) return firstClause;
  return `${chars.slice(0, 26).join("")}…`;
}

function openSyncTreeholeModal(msgUid) {
  ensureAccountBoundarySync({ renderOnPurge: true });
  const cleanMsgUid = String(msgUid || "").trim();
  const pool = state.room.pool;
  if (!cleanMsgUid || !pool || !state.activePoolUid) return;

  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    triggerLogin("请先一键登录从简账号，再将本人发言脱敏同步至树洞");
    return;
  }

  const msg = state.room.messages.find((m) => m.msg_uid === cleanMsgUid);
  if (!msg || !msg.is_mine || msg.msg_type !== "chat") {
    notifyToast("仅支持将您本人在池内发送的普通破冰发言同步至树洞", true);
    return;
  }
  if (msg.synced_treehole_post_uid) {
    notifyToast("该条发言已同步至相亲树洞，无需重复同步");
    return;
  }

  ensureModalContainers();
  const modal = document.getElementById("mpSyncTreeholeModal");
  const desensitizedInit = desensitizePoolMsgClient(msg.body || "", pool);
  const initTitle = desensitizePoolMsgClient(deriveDefaultTreeholeTitle(desensitizedInit), pool);
  const defaultCategory = /[?？]|怎么|如何|请教|建议/.test(desensitizedInit) ? "help" : "rant";
  const initBodyLen = Array.from(desensitizedInit).length;

  modal.dataset.msgUid = cleanMsgUid;
  modal.innerHTML = `
    <div class="mp-modal-dialog">
      <div class="mp-modal-head">
        <div>
          <h3 class="mp-modal-title">脱敏同步到相亲树洞</h3>
          <div class="mp-card-sub">仅本人发言可操作 · 以树洞随机马甲发布 · 请提交前自行核对脱敏预览</div>
        </div>
        <button type="button" class="mp-modal-close" data-mp-modal-close="sync-treehole" aria-label="关闭">✕</button>
      </div>

      <div class="mp-sync-honest-note" role="note">
        ℹ️ 服务端将自动剥离场次编号、本场城市、已知座号及池内其他嘉宾马甲；请您提交前仍自行核对标题与正文，避免包含可识别他人身份的细节。
      </div>

      <div class="mp-sync-preview-box">
        <div class="mp-sync-preview-label">🛡️ 实时脱敏预览（已替换已知座号变体、本场城市与池内已知成员马甲；服务端入库前还将按全池名单二次核验）</div>
        <div id="mpSyncPreviewTitle" class="mp-sync-preview-title">标题：${escapeHtml(initTitle || "（请输入 2–80 字标题）")}</div>
        <div id="mpSyncPreviewText" class="mp-sync-preview-text">${escapeHtml(desensitizedInit || "（请在下方补充至少 8 字本人观点）")}</div>
      </div>

      <div id="mpSyncTreeholeErr" class="mp-form-error hidden" role="alert"></div>

      <form id="mpSyncTreeholeForm" class="mp-shell" style="gap:11px;">
        <div class="mp-form-grid-2">
          <div class="mp-field">
            <label class="mp-label" for="mpSyncCategorySelect">发布板块 *</label>
            <select id="mpSyncCategorySelect" name="category" class="mp-select" required>
              ${SYNC_TREEHOLE_CATEGORIES.map(
                (cat) =>
                  `<option value="${escapeHtml(cat.value)}" ${cat.value === defaultCategory ? "selected" : ""}>${escapeHtml(cat.label)}</option>`
              ).join("")}
            </select>
          </div>
          <div class="mp-field">
            <label class="mp-label" for="mpSyncTitleInput">
              <span>帖子标题（2–80字） *</span>
            </label>
            <input
              id="mpSyncTitleInput"
              name="title"
              class="mp-input"
              required
              minlength="2"
              maxlength="80"
              value="${escapeHtml(initTitle)}"
              placeholder="输入简洁讨论标题（2–80字）"
            />
          </div>
        </div>

        <div class="mp-field">
          <label class="mp-label" for="mpSyncBodyInput">
            <span>脱敏正文（8–500字，可自由补充或删改） *</span>
            <span id="mpSyncBodyCount" class="mp-card-sub mp-tabular ${initBodyLen < 8 ? "is-warn" : ""}">${initBodyLen} / 500</span>
          </label>
          <textarea
            id="mpSyncBodyInput"
            name="custom_body"
            class="mp-textarea"
            rows="4"
            required
            minlength="8"
            maxlength="500"
            placeholder="请确认或补充您的观点（8–500字，避免包含可识别他人身份的细节或联系方式）…"
          >${escapeHtml(desensitizedInit)}</textarea>
          ${
            initBodyLen < 8
              ? `<span id="mpSyncShortHint" class="mp-sync-short-hint">原发言不足 8 字，请在此补充几句完整观点（8–500 字）后再同步。</span>`
              : `<span id="mpSyncShortHint" class="mp-sync-short-hint hidden"></span>`
          }
        </div>

        <label class="mp-checkbox-row mp-sync-confirm-chk-row" for="mpSyncConfirmChk">
          <input type="checkbox" id="mpSyncConfirmChk" name="confirm_desensitized" />
          <span>我确认已自行核对标题与正文，仅表达本人观点且不含可识别他人身份或隐私的细节，同意脱敏后以随机马甲发布到相亲树洞</span>
        </label>

        <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:4px;">
          <button type="button" class="mp-btn mp-btn-outline" data-mp-modal-close="sync-treehole">取消</button>
          <button type="submit" id="mpSyncSubmitBtn" class="mp-btn mp-btn-primary" disabled>确认脱敏同步</button>
        </div>
      </form>
    </div>
  `;
  modal.classList.remove("hidden");

  modal.querySelectorAll("[data-mp-modal-close='sync-treehole']").forEach((b) => {
    b.addEventListener("click", closeSyncTreeholeModal);
  });

  const titleEl = document.getElementById("mpSyncTitleInput");
  const bodyEl = document.getElementById("mpSyncBodyInput");
  const countEl = document.getElementById("mpSyncBodyCount");
  const hintEl = document.getElementById("mpSyncShortHint");
  const previewTitleEl = document.getElementById("mpSyncPreviewTitle");
  const previewEl = document.getElementById("mpSyncPreviewText");
  const chkEl = document.getElementById("mpSyncConfirmChk");
  const submitBtn = document.getElementById("mpSyncSubmitBtn");

  const syncFormUiState = () => {
    const cleanedTitle = desensitizePoolMsgClient(titleEl?.value || "", pool);
    const cleanedPreview = desensitizePoolMsgClient(bodyEl?.value || "", pool);
    const len = Array.from(cleanedPreview).length;
    if (previewTitleEl) {
      previewTitleEl.textContent = `标题：${cleanedTitle || "（请输入 2–80 字标题）"}`;
    }
    if (previewEl) {
      previewEl.textContent = cleanedPreview || "（请在下方补充至少 8 字本人观点）";
    }
    if (countEl) {
      countEl.textContent = `${len} / 500`;
      countEl.classList.toggle("is-warn", len < 8 || len > 500);
    }
    if (hintEl) {
      if (len < 8) {
        hintEl.textContent = "当前脱敏后正文不足 8 字，请补充完整观点（8–500 字）后再同步。";
        hintEl.classList.remove("hidden");
      } else {
        hintEl.classList.add("hidden");
      }
    }
    if (submitBtn) {
      submitBtn.disabled = !chkEl?.checked;
    }
  };

  titleEl?.addEventListener("input", syncFormUiState);
  bodyEl?.addEventListener("input", syncFormUiState);
  chkEl?.addEventListener("change", syncFormUiState);
  document.getElementById("mpSyncTreeholeForm")?.addEventListener("submit", (e) => {
    handleSyncTreeholeSubmit(e, cleanMsgUid);
  });
}

function closeSyncTreeholeModal() {
  document.getElementById("mpSyncTreeholeModal")?.classList.add("hidden");
}

async function handleSyncTreeholeSubmit(e, msgUid) {
  e.preventDefault();
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  const pool = state.room.pool;
  const reqPoolUid = state.activePoolUid;
  if (!reqPoolUid || !msgUid) return;

  const errEl = document.getElementById("mpSyncTreeholeErr");
  const submitBtn = document.getElementById("mpSyncSubmitBtn");
  const chkEl = document.getElementById("mpSyncConfirmChk");
  const showErr = (msg) => {
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.remove("hidden");
    }
  };
  if (errEl) {
    errEl.classList.add("hidden");
    errEl.textContent = "";
  }

  if (!chkEl?.checked) {
    showErr("请先手动勾选隐私合规与脱敏确认复选框后再提交。");
    return;
  }

  const category = String(document.getElementById("mpSyncCategorySelect")?.value || "rant").trim();
  const rawTitle = String(document.getElementById("mpSyncTitleInput")?.value || "").trim();
  const rawBody = String(document.getElementById("mpSyncBodyInput")?.value || "").trim();

  const cleanTitle = desensitizePoolMsgClient(rawTitle, pool);
  const cleanBody = desensitizePoolMsgClient(rawBody, pool);
  const titleLen = Array.from(cleanTitle).length;
  const bodyLen = Array.from(cleanBody).length;

  if (titleLen < 2 || titleLen > 80) {
    showErr("脱敏后帖子标题长度须为 2–80 个字。");
    return;
  }
  if (bodyLen < 8 || bodyLen > 500) {
    showErr("脱敏后正文长度须为 8–500 个字（若原发言较短，请适当补充观点）。");
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "脱敏同步中…";
  }
  try {
    const res = await apiJson(
      `/${encodeURIComponent(reqPoolUid)}/messages/${encodeURIComponent(msgUid)}/sync-treehole`,
      {
        method: "POST",
        body: {
          confirm_desensitized: true,
          category,
          title: cleanTitle,
          custom_body: cleanBody,
        },
      }
    );
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;

    if (res.ok) {
      const syncedPostUid = String(res.data?.post_uid || "synced").trim() || "synced";
      const targetMsg = state.room.messages.find((m) => m.msg_uid === msgUid);
      if (targetMsg) {
        targetMsg.synced_treehole_post_uid = syncedPostUid;
      }
      state.room.lastSyncedTreeholePostUid = syncedPostUid;
      closeSyncTreeholeModal();
      renderPanelPreservingFocus();
      trackPoolEvent("pool_msg_synced_treehole", { category });
      notifyToast(
        res.data?.message || "已按脱敏规则同步至相亲树洞！可点击公屏顶部「一键跳树洞查看」直达"
      );
      return;
    }

    if (res.status === 409 || res.data?.code === "ALREADY_SYNCED") {
      const existingUid = String(res.data?.post_uid || "synced").trim() || "synced";
      const targetMsg = state.room.messages.find((m) => m.msg_uid === msgUid);
      if (targetMsg) {
        targetMsg.synced_treehole_post_uid = existingUid;
      }
      state.room.lastSyncedTreeholePostUid = existingUid;
      closeSyncTreeholeModal();
      renderPanelPreservingFocus();
      notifyToast("该条发言此前已同步至相亲树洞，无需重复同步");
      return;
    }

    if (res.status === 401) {
      closeSyncTreeholeModal();
      triggerLogin("登录凭证已过期，请重新一键登录后同步至树洞");
      return;
    }

    showErr(res.data?.message || "同步失败，请检查内容是否符合社区规范后重试。");
  } catch (_) {
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    showErr("网络连接异常，同步至相亲树洞失败，请稍后重试。");
  } finally {
    if (isRoomEpochCurrent(reqEpoch, reqPoolUid) && submitBtn) {
      submitBtn.disabled = !chkEl?.checked;
      submitBtn.textContent = "确认脱敏同步";
    }
  }
}

async function handleSaveInviteManage({ disable = false } = {}) {
  const { epoch: reqEpoch } = ensureAccountBoundarySync({ renderOnPurge: true });
  const pool = state.room.pool;
  const reqPoolUid = pool?.pool_uid || "";
  if (!pool || !reqPoolUid || !pool.is_creator || state.room.inviteManage.saving) return;

  const code = disable ? "" : normalizeInviteCodeClient(state.room.inviteManage.codeDraft);
  if (code && !INVITE_CODE_RE.test(code)) {
    state.room.inviteManage.errorMsg = "邀约口令须为 4–16 位中文、字母、数字、下划线或连字符。";
    renderPanelPreservingFocus();
    return;
  }
  const hidden = Boolean(code && state.room.inviteManage.hiddenDraft);

  state.room.inviteManage.saving = true;
  state.room.inviteManage.errorMsg = "";
  renderPanelPreservingFocus();

  try {
    const res = await apiJson(`/${encodeURIComponent(reqPoolUid)}/invite`, {
      method: "POST",
      body: { invite_code: code, invite_only_hidden: hidden },
    });
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    if (res.ok && res.data) {
      pool.requires_invite = Boolean(res.data.requires_invite);
      pool.invite_only_hidden = Boolean(res.data.invite_only_hidden);
      pool.creator_invite_code = String(res.data.creator_invite_code || "");
      if (pool.creator_invite_code) {
        state.verifiedInviteCodes.set(reqPoolUid, normalizeInviteCodeClient(pool.creator_invite_code));
      } else {
        state.verifiedInviteCodes.delete(reqPoolUid);
      }
      state.room.inviteManage.open = false;
      state.room.inviteManage.errorMsg = "";
      notifyToast(
        pool.requires_invite
          ? `邀约口令已更新为「${pool.creator_invite_code}」${pool.invite_only_hidden ? "（大厅已隐藏）" : ""}`
          : "已关闭邀约口令，本场已转为公开招募池"
      );
      broadcastPoolSync(reqPoolUid, "invite_update");
      await loadPoolRoom(reqPoolUid, { silent: true });
      if (isEpochCurrent(reqEpoch)) {
        loadMatchPoolLobby({ silent: true });
      }
      return;
    }
    if (res.status === 401) {
      triggerLogin("登录凭证已过期，请重新登录后管理邀约口令");
      return;
    }
    state.room.inviteManage.errorMsg = res.data?.message || "保存邀约口令失败，请重试。";
  } catch (_) {
    if (!isRoomEpochCurrent(reqEpoch, reqPoolUid)) return;
    state.room.inviteManage.errorMsg = "网络连接异常，保存口令设置失败。";
  } finally {
    if (isRoomEpochCurrent(reqEpoch, reqPoolUid)) {
      state.room.inviteManage.saving = false;
      if (state.tabActive && state.view === "room") {
        renderPanelPreservingFocus();
      }
    }
  }
}

/* ==================== 事件委托绑定 ==================== */

function bindPanelEvents() {
  const panel = document.getElementById("panel-pool");
  if (!panel || panel.dataset.mpBound === "1") return;
  panel.dataset.mpBound = "1";

  panel.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-mp-action]");
    if (!btn) return;
    const action = btn.dataset.mpAction;

    if (action === "login") {
      triggerLogin();
    } else if (action === "open-profile-hub") {
      window.dispatchEvent(
        new CustomEvent("mr:open-my-hub", { detail: { focusProfileEdit: true } })
      );
    } else if (action === "open-sync-treehole") {
      openSyncTreeholeModal(btn.dataset.msgUid || "");
    } else if (action === "jump-treehole") {
      jumpToTreeholeTab();
    } else if (action === "dismiss-sync-bar") {
      state.room.lastSyncedTreeholePostUid = "";
      renderPanelPreservingFocus();
    } else if (action === "copy-plain-invite") {
      handleCopyPlainGradInvite();
    } else if (action === "enable-notify") {
      requestDesensitizedNotificationPermission().then(() => {
        state.notifyPrompt.show = false;
        renderPanelPreservingFocus();
      });
    } else if (action === "dismiss-notify-prompt") {
      state.notifyPrompt.show = false;
      renderPanelPreservingFocus();
    } else if (action === "toggle-rules") {
      state.rulesExpanded = !state.rulesExpanded;
      renderPanel();
    } else if (action === "toggle-funnel") {
      state.funnel.expanded = !state.funnel.expanded;
      renderPanelPreservingFocus();
    } else if (action === "refresh-waitlist") {
      loadWaitlistStatus(state.waitlist.city, { silent: false });
    } else if (action === "toggle-wl-slot") {
      const slot = btn.dataset.slot || "";
      if (!slot) return;
      const cur = state.waitlist.selectedSlots;
      if (cur.includes(slot)) {
        if (cur.length <= 1) {
          notifyToast("至少保留 1 个可参与时段");
          return;
        }
        state.waitlist.selectedSlots = cur.filter((x) => x !== slot);
      } else if (cur.length >= 5) {
        notifyToast("最多勾选 5 个可参与时段");
        return;
      } else {
        state.waitlist.selectedSlots = [...cur, slot];
      }
      renderPanelPreservingFocus();
    } else if (action === "open-waitlist-modal") {
      openWaitlistJoinModal();
    } else if (action === "waitlist-confirm") {
      handleWaitlistConfirm();
    } else if (action === "waitlist-leave") {
      handleWaitlistLeave();
    } else if (action === "copy-card-invite") {
      handleCopyCardInviteShare(btn.dataset.poolUid);
    } else if (action === "refresh-lobby") {
      loadMatchPoolLobby({ silent: false });
    } else if (action === "open-create-modal") {
      openCreatePoolModal();
    } else if (action === "resolve-invite") {
      handleResolveInviteSubmit();
    } else if (action === "filter-city") {
      state.filter.city = btn.dataset.city || "";
      const syncCity = state.filter.city || "杭州";
      state.waitlist.city = syncCity;
      state.funnel.city = syncCity;
      loadMatchPoolLobby({ silent: false });
    } else if (action === "filter-status") {
      state.filter.status = btn.dataset.status || "all";
      loadMatchPoolLobby({ silent: false });
    } else if (action === "filter-gate") {
      state.filter.gate = btn.dataset.gate || "all";
      loadMatchPoolLobby({ silent: false });
    } else if (action === "enter-pool") {
      const uid = btn.dataset.poolUid;
      if (uid) {
        resetRoomTransientState();
        loadPoolRoom(uid, { silent: false });
      }
    } else if (action === "back-to-lobby") {
      disconnectRoomRealtime();
      state.view = "lobby";
      state.activePoolUid = "";
      state.room.confirmingLeave = false;
      state.room.inviteManage.open = false;
      loadMatchPoolLobby({ silent: false });
    } else if (action === "refresh-room") {
      loadPoolRoom(state.activePoolUid, { silent: false });
    } else if (action === "open-join-modal") {
      openJoinPoolModal();
    } else if (action === "copy-invite-code") {
      const code = btn.dataset.inviteCode || state.room.pool?.creator_invite_code || "";
      copyTextWithFeedback(code, `已复制邀约口令：${code}`);
    } else if (action === "copy-invite-share") {
      handleCopyInviteShare(state.room.pool);
    } else if (action === "toggle-invite-manage") {
      const pool = state.room.pool;
      state.room.inviteManage.open = !state.room.inviteManage.open;
      state.room.inviteManage.errorMsg = "";
      if (state.room.inviteManage.open && pool) {
        state.room.inviteManage.codeDraft = String(pool.creator_invite_code || "");
        state.room.inviteManage.hiddenDraft = Boolean(pool.invite_only_hidden && pool.creator_invite_code);
      }
      renderPanel();
    } else if (action === "manage-roll-invite") {
      state.room.inviteManage.codeDraft = generateRandomInviteCode(6);
      state.room.inviteManage.errorMsg = "";
      renderPanelPreservingFocus();
    } else if (action === "manage-clear-invite") {
      state.room.inviteManage.codeDraft = "";
      state.room.inviteManage.hiddenDraft = false;
      state.room.inviteManage.errorMsg = "";
      renderPanelPreservingFocus();
    } else if (action === "save-invite-manage") {
      handleSaveInviteManage({ disable: false });
    } else if (action === "disable-invite-code") {
      handleSaveInviteManage({ disable: true });
    } else if (action === "toggle-leave-confirm") {
      state.room.confirmingLeave = !state.room.confirmingLeave;
      renderPanel();
    } else if (action === "cancel-leave") {
      state.room.confirmingLeave = false;
      renderPanel();
    } else if (action === "confirm-leave") {
      handleLeavePoolConfirmed();
    } else if (action === "start-pool") {
      handleStartOrAdvancePool("start");
    } else if (action === "advance-pool") {
      handleStartOrAdvancePool("advance");
    } else if (action === "mobile-pane") {
      state.room.mobilePane = btn.dataset.pane || "stage";
      renderPanel();
    } else if (action === "save-round2") {
      handleSaveRound2Answer();
    } else if (action === "pick-score") {
      const targetUid = btn.dataset.targetUid;
      const score = Number(btn.dataset.score || 0);
      if (!targetUid || !score) return;
      if (!state.room.ratingDrafts[targetUid]) {
        state.room.ratingDrafts[targetUid] = { score: 0, tags: [], note: "", dirty: true, saving: false };
      }
      state.room.ratingDrafts[targetUid].score = score;
      state.room.ratingDrafts[targetUid].dirty = true;
      renderPanelPreservingFocus();
    } else if (action === "toggle-imp-tag") {
      const targetUid = btn.dataset.targetUid;
      const tag = btn.dataset.tag;
      if (!targetUid || !tag) return;
      if (!state.room.ratingDrafts[targetUid]) {
        state.room.ratingDrafts[targetUid] = { score: 0, tags: [], note: "", dirty: true, saving: false };
      }
      const d = state.room.ratingDrafts[targetUid];
      if (d.tags.includes(tag)) {
        d.tags = d.tags.filter((t) => t !== tag);
      } else if (d.tags.length >= 3) {
        notifyToast("每位异性最多选择 3 枚正向印象标签");
        return;
      } else {
        d.tags = [...d.tags, tag];
      }
      d.dirty = true;
      renderPanelPreservingFocus();
    } else if (action === "submit-rating") {
      handleSubmitRating(btn.dataset.targetUid);
    } else if (action === "confirm-match") {
      openMatchConfirmModal(btn.dataset.pairUid, btn.dataset.partnerLabel || "");
    } else if (action === "decline-match") {
      handleMatchConfirmAction(btn.dataset.pairUid, "decline");
    } else if (action === "copy-contact") {
      const val = btn.dataset.contact || "";
      copyTextWithFeedback(val, "已复制对方联系方式到剪贴板！");
    } else if (action === "send-chat") {
      handleSendChat();
    } else if (action === "report-member" || action === "block-member") {
      openSafetyReportModal({
        targetType: "pool_member",
        targetUid: btn.dataset.targetUid || "",
        poolUid: state.activePoolUid,
        targetLabel: btn.dataset.targetLabel || "池内嘉宾",
        defaultAction: action === "block-member" ? "block" : "report",
        onDone: () => {
          if (state.activePoolUid) loadPoolRoom(state.activePoolUid, { silent: false });
        },
      });
    } else if (action === "report-msg" || action === "block-msg") {
      openSafetyReportModal({
        targetType: "pool_message",
        targetUid: btn.dataset.targetUid || "",
        poolUid: state.activePoolUid,
        targetLabel: btn.dataset.targetLabel || "池内公屏消息",
        defaultAction: action === "block-msg" ? "block" : "report",
        onDone: () => {
          if (state.activePoolUid) loadPoolRoom(state.activePoolUid, { silent: false });
        },
      });
    } else if (action === "open-burn-photo") {
      openBurnPhotoConfirmModal({
        photoUid: btn.dataset.photoUid,
        ownerMemberUid: btn.dataset.ownerMemberUid || "",
        ownerLabel: btn.dataset.ownerLabel,
        caption: btn.dataset.caption,
        ttlSec: Number(btn.dataset.ttl || 8),
        aiModel: btn.dataset.aiModel,
      });
    } else if (action === "retry-photo-upload") {
      if (state.room.upload.lastFile) {
        handleUploadPoolPhoto(state.room.upload.lastFile);
      }
    }
  });

  panel.addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "mpInviteResolveInput") {
      state.inviteLookup.code = t.value;
      if (state.inviteLookup.errorMsg) {
        state.inviteLookup.errorMsg = "";
      }
    } else if (t.id === "mpManageInviteInput") {
      state.room.inviteManage.codeDraft = t.value;
      const hasCode = Boolean(normalizeInviteCodeClient(t.value));
      const hiddenChk = document.getElementById("mpManageInviteHidden");
      if (hiddenChk) {
        hiddenChk.disabled = !hasCode;
        if (!hasCode) {
          hiddenChk.checked = false;
          state.room.inviteManage.hiddenDraft = false;
        }
        hiddenChk.closest(".mp-checkbox-row")?.classList.toggle("is-disabled", !hasCode);
      }
    } else if (t.id === "mpChatInput") {
      state.room.chatDraft = t.value;
    } else if (t.id === "mpRound2Input") {
      state.room.round2Draft = t.value;
    } else if (t.id === "mpUploadCaptionInput") {
      state.room.upload.caption = t.value;
    } else if (t.classList.contains("mp-rate-note-input")) {
      const uid = t.dataset.targetUid;
      if (uid) {
        if (!state.room.ratingDrafts[uid]) {
          state.room.ratingDrafts[uid] = { score: 0, tags: [], note: "", dirty: true, saving: false };
        }
        state.room.ratingDrafts[uid].note = t.value;
        state.room.ratingDrafts[uid].dirty = true;
      }
    }
  });

  panel.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "mpWaitlistCitySelect") {
      const nextCity = String(t.value || "杭州").trim() || "杭州";
      state.waitlist.city = nextCity;
      state.funnel.city = nextCity;
      loadWaitlistStatus(nextCity, { silent: false });
      loadFunnelMetrics(nextCity, { silent: false });
    } else if (t.id === "mpWaitlistSubscribeChk") {
      state.waitlist.subscribeNext = Boolean(t.checked);
    } else if (t.id === "mpManageInviteHidden") {
      state.room.inviteManage.hiddenDraft = Boolean(t.checked);
    } else if (t.id === "mpUploadTtlSelect") {
      state.room.upload.ttlSec = Number(t.value || 8);
    } else if (t.id === "mpPhotoFileInput" && t.files?.[0]) {
      const file = t.files[0];
      t.value = "";
      handleUploadPoolPhoto(file);
    }
  });

  panel.addEventListener("keydown", (e) => {
    if (e.target.id === "mpChatInput" && e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendChat();
    } else if (e.target.id === "mpInviteResolveInput" && e.key === "Enter") {
      e.preventDefault();
      handleResolveInviteSubmit();
    } else if (e.target.id === "mpManageInviteInput" && e.key === "Enter") {
      e.preventDefault();
      handleSaveInviteManage({ disable: false });
    }
  });
}

/* ==================== 模块初始化 ==================== */

export function initMatchPoolModule(deps = {}) {
  const firstInit = !state.initialized;
  state.deps = {
    showToast: deps.showToast || null,
    onCountChange: deps.onCountChange || null,
    trackEvent: deps.trackEvent || null,
    getUserProfile: deps.getUserProfile || null,
  };
  if (firstInit) {
    state.lastAccountKey = deriveCurrentAccountKey();
  } else {
    ensureAccountBoundarySync({ renderOnPurge: false });
  }
  state.initialized = true;
  ensureModalContainers();
  bindPanelEvents();
  if (firstInit) {
    window.addEventListener("mr:profile-updated", (ev) => {
      ensureAccountBoundarySync({ renderOnPurge: true });
      const sess = getPlatformVisitorSessionSafe();
      const curKey = deriveCurrentAccountKey(sess);
      if (sess.connected && curKey !== "guest" && ev?.detail && typeof ev.detail === "object") {
        const baseUser = sess.user && typeof sess.user === "object" ? sess.user : null;
        const memberConflict =
          baseUser &&
          baseUser.member_code &&
          ev.detail.member_code &&
          String(baseUser.member_code) !== String(ev.detail.member_code);
        if (!memberConflict) {
          const prevProf =
            state.cachedProfile && state.cachedProfile.accountKey === curKey
              ? state.cachedProfile.profile
              : {};
          state.cachedProfile = {
            accountKey: curKey,
            profile: { ...prevProf, ...ev.detail },
          };
        }
      } else {
        state.cachedProfile = null;
      }
      if (!state.initialized) return;
      const panel = document.getElementById("panel-pool");
      if (!panel) return;
      if (state.view === "lobby") {
        const existingBar = document.getElementById("mpIdentityBar");
        if (existingBar && !state.tabActive) {
          const tmp = document.createElement("div");
          tmp.innerHTML = renderIdentityBarHtml().trim();
          if (tmp.firstElementChild) {
            existingBar.replaceWith(tmp.firstElementChild);
          } else {
            existingBar.remove();
          }
        } else if (state.tabActive || state.lobby.loaded) {
          renderPanelPreservingFocus();
        }
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const stModal = document.getElementById("mpSyncTreeholeModal");
      if (stModal && !stModal.classList.contains("hidden")) {
        closeSyncTreeholeModal();
        return;
      }
      const mc = document.getElementById("mpMatchConfirmModal");
      if (mc && !mc.classList.contains("hidden")) {
        closeMatchConfirmModal();
        return;
      }
      const wl = document.getElementById("mpWaitlistJoinModal");
      if (wl && !wl.classList.contains("hidden")) {
        closeWaitlistJoinModal();
        return;
      }
      const jm = document.getElementById("mpJoinPoolModal");
      if (jm && !jm.classList.contains("hidden")) {
        closeJoinPoolModal();
        return;
      }
      const cm = document.getElementById("mpCreatePoolModal");
      if (cm && !cm.classList.contains("hidden")) {
        closeCreatePoolModal();
      }
    });
  }
}
