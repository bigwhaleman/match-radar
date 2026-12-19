// MatchRadar V5.16.0 — 顶栏「我的」聚合中心、全站共用举报/拉黑安全闭环、100% 脱敏浏览器通知与跟进同步模块
// 严格遵循 scratch/p0-contract.md 与 site/DESIGN.md 方案 A（雪雾澄白 #F6F8FB × 纯白发丝卡 #FFFFFF × 静谧靛蓝 #2B4C7E）

import * as ClarvyAi from "./clarvy-ai.mjs";
import {
  formatVisitorAccountId,
  formatVisitorDisplayName,
  logoutPlatformVisitorSession,
  startPlatformOAuthLogin,
  updatePlatformVisitorProfile,
} from "./clarvy-ai.mjs";

const PUSHED_EVENTS_SS_KEY = "mr_desensitized_pushed_events_v1";
const PUSHABLE_EVENT_TYPES = new Set([
  "pool_ready_confirm",
  "round_deadline_soon",
  "mutual_match_pending",
  "pool_cancelled",
]);

// 客户端二次敏感词断言拦截：推送文案绝不允许出现相亲/寻缘/城市/场次/座号/昵称等敏感字样
const FORBIDDEN_PUSH_TERM_RE =
  /相亲|寻缘|杭州|上海|北京|深圳|广州|成都|武汉|南京|苏州|温州|专场|试点|男\s*\d+\s*号|女\s*\d+\s*号|微信号|手机号|QQ号/i;

const REPORT_REASON_OPTIONS = [
  { code: "harassment", label: "骚扰 / 辱骂 / 人身攻击" },
  { code: "commercial_spam", label: "商业引流 / 广告 / 婚介推销" },
  { code: "fake_info", label: "虚假资料 / 冒充 / 疑似杀猪盘" },
  { code: "impersonation", label: "冒用他人信息 / 照片" },
  { code: "inappropriate_photo", label: "不当或违规照片内容" },
  { code: "privacy_leak", label: "泄露隐私 / 违规留联系方式" },
  { code: "other", label: "其他违规或不友善行为" },
];

const TARGET_TYPE_LABELS = {
  pool_member: "相亲池嘉宾",
  pool_photo: "阅后即焚照片",
  pool_message: "池内公屏消息",
  treehole_post: "树洞帖子",
  treehole_reply: "树洞回帖",
};

const REPORT_STATUS_LABELS = {
  pending: { label: "待审核", cls: "is-amber" },
  reviewing: { label: "核查中", cls: "is-indigo" },
  resolved: { label: "已核实处置", cls: "is-sage" },
  dismissed: { label: "核查未违规", cls: "is-muted" },
};

const RESOLUTION_ACTION_LABELS = {
  warn: "已警告提醒",
  remove_from_pool: "已移出活动池",
  hide_content: "已隐藏违规内容",
  restore_content: "已复核恢复内容",
  ban_user_24h: "已限制互动 24 小时",
  no_violation: "未发现违规",
};

const FOLLOW_STATUS_LABELS = {
  new: "待筛选",
  interested: "重点关注",
  contacted: "已联系",
  archived: "暂不合适",
};

const WAITLIST_STATUS_LABELS = {
  waiting: { label: "候场排队中", cls: "is-indigo" },
  confirm_pending: { label: "已凑齐 · 待确认出席", cls: "is-amber" },
  confirmed: { label: "已确认 · 等同批确认", cls: "is-sage" },
  converted: { label: "已成团入池", cls: "is-sage" },
};

const hubState = {
  initialized: false,
  deps: {
    showToast: null,
    trackEvent: null,
    onJumpToTab: null,
    onOpenPoolUid: null,
    getLocalFollows: null,
    onApplyRemoteFollows: null,
    onAccountChanged: null,
    onLoggedOut: null,
  },
  pollTimer: null,
  syncFollowsTimer: null,
  accountEpoch: 0,
  lastAccountKey: "guest",
  hubOpen: false,
  loading: false,
  errorMsg: "",
  summary: null,
  profile: null,
  profileEditOpen: false,
  profileDraft: "",
  profileSaving: false,
  profileError: "",
  pendingFocusProfileEdit: false,
  events: [],
  reports: [],
  blocks: [],
  follows: [],
  actionBusy: false,
  safetyModal: {
    open: false,
    mode: "report", // "report" | "block"
    targetType: "pool_member",
    targetUid: "",
    poolUid: "",
    targetLabel: "",
    reasonCode: "harassment",
    detail: "",
    alsoBlock: true,
    blockReason: "",
    submitting: false,
    errorMsg: "",
    onDone: null,
  },
};

/* ==================== 基础安全与工具 ==================== */

function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showHubToast(msg, isErr = false) {
  if (!msg) return;
  if (typeof hubState.deps.showToast === "function") {
    hubState.deps.showToast(msg, isErr);
    return;
  }
  const el = document.getElementById("globalToast") || document.getElementById("toast");
  if (el) {
    el.textContent = msg;
    el.classList.remove("hidden");
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 2800);
  }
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
        user: validTok ? sess.user || null : null,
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

function buildAuthHeaders(extra = {}) {
  const headers = { ...extra };
  const session = getPlatformVisitorSessionSafe();
  if (session.token && !session.token.startsWith("oc-cc.")) {
    headers["X-OC-Visitor-Token"] = session.token;
    const sub = String(session.user?.sub || session.user?.id || "").trim();
    if (sub) headers["X-OC-Visitor-Sub"] = sub;
    const dispName = formatVisitorDisplayName(session.user);
    if (dispName && dispName !== "从简账号") {
      try {
        headers["X-OC-Visitor-Name"] = encodeURIComponent(dispName.slice(0, 48));
      } catch (_) {}
    }
  }
  return headers;
}

async function fetchAuthJson(url, options = {}) {
  const method = options.method || "GET";
  const headers = buildAuthHeaders({
    Accept: "application/json",
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.headers || {}),
  });
  const hasExplicitToken = Boolean(headers["X-OC-Visitor-Token"]);
  const res = await fetch(url, {
    method,
    headers,
    credentials: hasExplicitToken ? "same-origin" : "omit",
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

function parseTsMs(raw) {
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
  const ms = parseTsMs(raw);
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
  const ms = parseTsMs(raw);
  if (!ms) return "刚刚";
  const diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diff < 45) return "刚刚";
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  return formatShortTime(raw);
}

function triggerLoginPrompt(reason = "请先一键登录从简账号以查看「我的」互动记录与安全设置") {
  showHubToast(reason);
  startPlatformOAuthLogin({
    returnTab: "pool",
    returnCtx: { tab: "pool", returnTab: "pool" },
  }).catch(() => {});
}

/* ==================== 100% 脱敏浏览器通知管理器 ==================== */

export function getNotifyPermissionState() {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return "unsupported";
  }
  return String(Notification.permission || "default");
}

// 严格仅由用户点击 #mpEnableNotifyBtn 触发，绝不在页面加载时自动调用
export async function requestDesensitizedNotificationPermission() {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    showHubToast("当前浏览器不支持系统通知，您可随时点顶栏「我的」查看提醒");
    return "unsupported";
  }
  if (Notification.permission === "granted") {
    showHubToast("脱敏通知已开启（锁屏仅显示「新提醒」，零敏感字样）");
    return "granted";
  }
  if (Notification.permission === "denied") {
    showHubToast("浏览器已拦截通知权限，请在地址栏设置中允许，或在顶栏「我的」查看", true);
    return "denied";
  }
  try {
    const perm = await Notification.requestPermission();
    if (perm === "granted") {
      showHubToast("已开启脱敏提醒！锁屏仅显示「新提醒」，绝不泄露相亲/城市/昵称");
      checkAndDispatchDesensitizedNotifications().catch(() => {});
    } else if (perm === "denied") {
      showHubToast("未开启系统通知，您仍可在顶栏「我的」红点中查看所有站内提醒");
    }
    return perm;
  } catch (_) {
    return "default";
  }
}

function sanitizePushPayload(ev) {
  let title = String(ev?.push_title || "").trim();
  let body = String(ev?.push_body || "").trim();
  if (!title || FORBIDDEN_PUSH_TERM_RE.test(title)) {
    title = "新提醒";
  }
  if (!body || FORBIDDEN_PUSH_TERM_RE.test(body)) {
    body = "你有一项新的站内互动状态更新，请打开页面查看";
  }
  return { title, body };
}

function getPushedEventSet() {
  try {
    const raw = sessionStorage.getItem(PUSHED_EVENTS_SS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.slice(-80) : []);
  } catch (_) {
    return new Set();
  }
}

function savePushedEventSet(set) {
  try {
    sessionStorage.setItem(PUSHED_EVENTS_SS_KEY, JSON.stringify([...set].slice(-80)));
  } catch (_) {}
}

function isRequestStillCurrent(reqEpoch, reqAccountKey) {
  return hubState.accountEpoch === reqEpoch && getCurrentFollowsAccountKey() === reqAccountKey;
}

async function checkAndDispatchDesensitizedNotifications() {
  if (getNotifyPermissionState() !== "granted") return;
  const session = getPlatformVisitorSessionSafe();
  const reqAccountKey = getCurrentFollowsAccountKey();
  if (!session.connected || reqAccountKey === "guest") return;
  const reqEpoch = hubState.accountEpoch;

  try {
    const res = await fetchAuthJson("/api/me/events?unread_only=1&limit=10");
    if (!isRequestStillCurrent(reqEpoch, reqAccountKey)) return;
    if (!res.ok || !Array.isArray(res.data?.events)) return;
    const pushed = getPushedEventSet();
    let changed = false;

    for (const ev of res.data.events) {
      const uid = String(ev?.event_uid || "").trim();
      const evType = String(ev?.event_type || "").trim();
      if (!uid || pushed.has(uid)) continue;
      if (!PUSHABLE_EVENT_TYPES.has(evType)) continue;

      const { title, body } = sanitizePushPayload(ev);
      try {
        const n = new Notification(title, {
          body,
          tag: uid,
          silent: false,
        });
        n.onclick = () => {
          try {
            window.focus();
            openMyHubModal();
          } catch (_) {}
        };
      } catch (_) {}
      pushed.add(uid);
      changed = true;
    }

    if (changed) {
      savePushedEventSet(pushed);
    }
  } catch (_) {}
}

/* ==================== 顶栏身份、红点与服务端聚合拉取 ==================== */

function getEffectiveIdentity(session = getPlatformVisitorSessionSafe()) {
  const srvProfile = hubState.summary?.profile || hubState.profile || null;
  const mergedUser =
    session.user || srvProfile
      ? {
          ...(session.user || {}),
          ...(srvProfile || {}),
        }
      : null;
  const nickname = formatVisitorDisplayName(mergedUser);
  const { memberCode, maskedSub } = formatVisitorAccountId(mergedUser);
  const isCustomNickname = Boolean(
    srvProfile?.is_custom_nickname ?? session.user?.is_custom_nickname ?? false
  );
  return { mergedUser, nickname, memberCode, maskedSub, isCustomNickname };
}

function applyServerProfile(profile, { forceEvent = false, expectedToken = "" } = {}) {
  if (!profile || typeof profile !== "object") return;
  const activeTok = getPlatformVisitorSessionSafe().token;
  if (expectedToken && activeTok !== expectedToken) return;
  hubState.profile = profile;
  if (hubState.summary && typeof hubState.summary === "object") {
    hubState.summary.profile = profile;
  }
  if (typeof updatePlatformVisitorProfile === "function") {
    updatePlatformVisitorProfile(profile, { expectedToken: expectedToken || activeTok, forceEvent });
  }
  refreshTopbarIdentityUi();
}

export function refreshTopbarIdentityUi() {
  const btn = document.getElementById("openMyHubTopBtn");
  const dot = document.getElementById("myHubOnlineDot");
  const label = document.getElementById("myHubLabelText");
  const session = getPlatformVisitorSessionSafe();

  if (!btn) return;
  if (session.connected) {
    const { nickname, memberCode, maskedSub } = getEffectiveIdentity(session);
    btn.classList.add("is-logged-in");
    if (dot) dot.classList.remove("hidden");
    if (label) label.textContent = nickname || "我的";
    const idLabel = memberCode
      ? `ID: ${memberCode}${maskedSub ? ` (${maskedSub})` : ""}`
      : maskedSub || "";
    btn.title = `当前登录：${nickname}${idLabel ? ` · ${idLabel}` : ""}`;
  } else {
    btn.classList.remove("is-logged-in");
    if (dot) dot.classList.add("hidden");
    if (label) label.textContent = "我的";
    btn.title = "我的候场、心动待确认与安全设置";
  }
}

function copyTextSafe(text) {
  const clean = String(text || "").trim();
  if (!clean) return Promise.resolve(false);
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(clean)
      .then(() => true)
      .catch(() => fallbackCopyText(clean));
  }
  return Promise.resolve(fallbackCopyText(clean));
}

function fallbackCopyText(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "readonly");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return Boolean(ok);
  } catch (_) {
    return false;
  }
}

function updateTopbarUnreadBadge(summary) {
  const badge = document.getElementById("myHubUnreadBadge");
  if (!badge) return;
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected || !summary) {
    badge.classList.add("hidden");
    badge.textContent = "0";
    return;
  }
  const unread = Math.max(0, Number(summary.unread_event_count || 0));
  const pendingMatches = Array.isArray(summary.pending_mutual_matches) ? summary.pending_mutual_matches.length : 0;
  const confirmPending = summary.my_waitlist?.status === "confirm_pending" ? 1 : 0;
  const badgeCount = Math.max(unread, pendingMatches + confirmPending);
  if (badgeCount > 0) {
    badge.textContent = badgeCount > 99 ? "99+" : String(badgeCount);
    badge.classList.remove("hidden");
  } else {
    badge.textContent = "0";
    badge.classList.add("hidden");
  }
}

export async function refreshMyHubSummary({ silent = true } = {}) {
  const session = getPlatformVisitorSessionSafe();
  const reqAccountKey = getCurrentFollowsAccountKey();
  const reqToken = session.token;
  if (!session.connected || !reqToken || reqAccountKey === "guest") {
    hubState.summary = null;
    hubState.profile = null;
    updateTopbarUnreadBadge(null);
    refreshTopbarIdentityUi();
    return null;
  }
  const reqEpoch = hubState.accountEpoch;
  try {
    const res = await fetchAuthJson("/api/me/summary");
    if (!isRequestStillCurrent(reqEpoch, reqAccountKey) || getPlatformVisitorSessionSafe().token !== reqToken) {
      return null;
    }
    if (res.ok && res.data) {
      hubState.summary = res.data;
      if (res.data.profile && typeof res.data.profile === "object") {
        applyServerProfile(res.data.profile, { expectedToken: reqToken });
      } else {
        refreshTopbarIdentityUi();
      }
      updateTopbarUnreadBadge(res.data);
      if (Number(res.data.unread_event_count || 0) > 0 && getNotifyPermissionState() === "granted") {
        checkAndDispatchDesensitizedNotifications().catch(() => {});
      }
      return res.data;
    }
  } catch (_) {
    if (!isRequestStillCurrent(reqEpoch, reqAccountKey) || getPlatformVisitorSessionSafe().token !== reqToken) {
      return null;
    }
    if (!silent) {
      hubState.errorMsg = "网络连接异常，无法获取「我的」聚合状态。";
    }
  }
  return null;
}

async function loadMyHubFullData() {
  const session = getPlatformVisitorSessionSafe();
  const reqAccountKey = getCurrentFollowsAccountKey();
  const reqToken = session.token;
  if (!session.connected || !reqToken || reqAccountKey === "guest") {
    hubState.loading = false;
    hubState.summary = null;
    hubState.profile = null;
    hubState.events = [];
    hubState.reports = [];
    hubState.blocks = [];
    hubState.follows = [];
    refreshTopbarIdentityUi();
    renderMyHubModalContent();
    return;
  }
  const reqEpoch = hubState.accountEpoch;

  hubState.loading = true;
  hubState.errorMsg = "";
  renderMyHubModalContent();

  try {
    const [sumRes, evRes, repRes, blkRes, folRes] = await Promise.all([
      fetchAuthJson("/api/me/summary"),
      fetchAuthJson("/api/me/events?limit=30"),
      fetchAuthJson("/api/safety/reports/mine"),
      fetchAuthJson("/api/safety/blocks"),
      fetchAuthJson("/api/me/follows"),
    ]);

    // 严格校验乱序回包账号归属：若中途换号或登出，立即丢弃迟到响应
    if (!isRequestStillCurrent(reqEpoch, reqAccountKey) || getPlatformVisitorSessionSafe().token !== reqToken) {
      return;
    }

    if (sumRes.ok && sumRes.data) {
      hubState.summary = sumRes.data;
      if (sumRes.data.profile && typeof sumRes.data.profile === "object") {
        applyServerProfile(sumRes.data.profile, { expectedToken: reqToken });
      } else {
        refreshTopbarIdentityUi();
      }
      updateTopbarUnreadBadge(sumRes.data);
    } else if (sumRes.status === 401) {
      hubState.errorMsg = "登录状态已失效，请重新一键登录从简账号。";
    } else {
      hubState.errorMsg = sumRes.data?.message || "加载「我的」信息失败，请稍后重试。";
    }

    hubState.events = evRes.ok && Array.isArray(evRes.data?.events) ? evRes.data.events : [];
    hubState.reports = repRes.ok && Array.isArray(repRes.data?.reports) ? repRes.data.reports : [];
    hubState.blocks = blkRes.ok && Array.isArray(blkRes.data?.blocks) ? blkRes.data.blocks : [];
    hubState.follows = folRes.ok && Array.isArray(folRes.data?.follows) ? folRes.data.follows : [];
  } catch (_) {
    if (!isRequestStillCurrent(reqEpoch, reqAccountKey)) return;
    hubState.errorMsg = "网络连接异常，请稍后点击刷新重试。";
  } finally {
    if (!isRequestStillCurrent(reqEpoch, reqAccountKey)) return;
    hubState.loading = false;
    renderMyHubModalContent();
  }
}

/* ==================== user_follows 账号隔离与服务端同步 ==================== */

function hashStringFnv1a(str) {
  let h = 0x811c9dc5;
  const s = String(str || "");
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function getCurrentFollowsAccountKey() {
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) return "guest";
  const sub = String(session.user?.sub || session.user?.id || "").trim();
  if (sub) {
    const safeSub = sub.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 64);
    return `u_${safeSub}_${hashStringFnv1a(sub)}`;
  }
  return `tok_${hashStringFnv1a(session.token)}`;
}

export function getScopedFollowsStorageKey(accountKey = getCurrentFollowsAccountKey()) {
  const cleanKey = String(accountKey || "guest").trim() || "guest";
  return `mr_follows_v2:${cleanKey}`;
}

export function cancelPendingFollowsSync() {
  if (hubState.syncFollowsTimer) {
    clearTimeout(hubState.syncFollowsTimer);
    hubState.syncFollowsTimer = null;
  }
  hubState.accountEpoch += 1;
}

export function syncUserFollowsToServer(items = null, { immediate = false } = {}) {
  const session = getPlatformVisitorSessionSafe();
  const expectedAccountKey = getCurrentFollowsAccountKey();
  if (!session.connected || expectedAccountKey === "guest") {
    return Promise.resolve({ ok: false, skipped: true });
  }
  const expectedEpoch = hubState.accountEpoch;

  const run = async () => {
    // 严格防同机换号/登出竞态串传：若账号或世代已变化，立即中止
    if (hubState.accountEpoch !== expectedEpoch || getCurrentFollowsAccountKey() !== expectedAccountKey) {
      return { ok: false, cancelled: true };
    }
    const rawList = Array.isArray(items)
      ? items
      : typeof hubState.deps.getLocalFollows === "function"
        ? hubState.deps.getLocalFollows(expectedAccountKey)
        : [];
    const normalized = rawList
      .filter((it) => it && String(it.candidate_fp || "").trim())
      .slice(0, 200)
      .map((it) => ({
        candidate_fp: String(it.candidate_fp).trim().slice(0, 120),
        follow_status: ["new", "interested", "contacted", "archived"].includes(it.follow_status)
          ? it.follow_status
          : "interested",
        note: String(it.note || "").slice(0, 200),
      }));
    if (!normalized.length) return { ok: true, synced_count: 0 };
    if (hubState.accountEpoch !== expectedEpoch || getCurrentFollowsAccountKey() !== expectedAccountKey) {
      return { ok: false, cancelled: true };
    }
    try {
      const res = await fetchAuthJson("/api/me/follows", {
        method: "POST",
        body: { items: normalized },
      });
      if (res.ok) {
        return { ok: true, synced_count: Number(res.data?.synced_count || normalized.length) };
      }
    } catch (_) {}
    return { ok: false };
  };

  if (immediate) return run();
  if (hubState.syncFollowsTimer) clearTimeout(hubState.syncFollowsTimer);
  return new Promise((resolve) => {
    hubState.syncFollowsTimer = setTimeout(async () => {
      hubState.syncFollowsTimer = null;
      resolve(await run());
    }, 900);
  });
}

export async function pullUserFollowsFromServer() {
  const session = getPlatformVisitorSessionSafe();
  const expectedAccountKey = getCurrentFollowsAccountKey();
  if (!session.connected || expectedAccountKey === "guest") return [];
  const expectedEpoch = hubState.accountEpoch;
  try {
    const res = await fetchAuthJson("/api/me/follows");
    if (hubState.accountEpoch !== expectedEpoch || getCurrentFollowsAccountKey() !== expectedAccountKey) {
      return [];
    }
    if (res.ok && Array.isArray(res.data?.follows)) {
      hubState.follows = res.data.follows;
      if (typeof hubState.deps.onApplyRemoteFollows === "function") {
        hubState.deps.onApplyRemoteFollows(res.data.follows, expectedAccountKey);
      }
      return res.data.follows;
    }
  } catch (_) {}
  return [];
}

/* ==================== 「我的」聚合抽屉/弹窗 (#myHubModal) ==================== */

function ensureHubModalsMounted() {
  if (!document.getElementById("myHubModal")) {
    const el = document.createElement("div");
    el.id = "myHubModal";
    el.className = "uh-modal-backdrop hidden";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "我的互动与安全中心");
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
      if (e.target === el) closeMyHubModal();
    });
  }

  if (!document.getElementById("mrSafetyReportModal")) {
    const el = document.createElement("div");
    el.id = "mrSafetyReportModal";
    el.className = "uh-modal-backdrop hidden";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "安全举报与拉黑管理");
    document.body.appendChild(el);
    el.addEventListener("click", (e) => {
      if (e.target === el) closeSafetyReportModal();
    });
  }
}

export function openMyHubModal({ focusProfileEdit = false } = {}) {
  ensureHubModalsMounted();
  hubState.hubOpen = true;
  const session = getPlatformVisitorSessionSafe();
  if (focusProfileEdit && session.connected) {
    hubState.profileEditOpen = true;
    hubState.profileError = "";
    hubState.profileDraft = "";
    hubState.pendingFocusProfileEdit = true;
  } else {
    hubState.pendingFocusProfileEdit = false;
  }
  const modal = document.getElementById("myHubModal");
  modal.classList.remove("hidden");
  loadMyHubFullData();
}

export function closeMyHubModal() {
  hubState.hubOpen = false;
  hubState.pendingFocusProfileEdit = false;
  document.getElementById("myHubModal")?.classList.add("hidden");
}

function buildAccountCardHtml(session) {
  const { nickname, memberCode, maskedSub, isCustomNickname } = getEffectiveIdentity(session);
  const avatarChar = Array.from(String(nickname || "寻").trim())[0] || "寻";
  const draftVal = hubState.profileDraft || nickname || "";

  return `
    <section class="uh-account-card" aria-label="我的站内账号名片">
      <div class="uh-account-top">
        <div class="uh-account-main">
          <div class="uh-avatar-seal" aria-hidden="true">${escapeHtml(avatarChar)}</div>
          <div class="uh-account-identity">
            <div class="uh-account-name-row">
              <strong id="uhProfileNicknameText" class="uh-profile-nickname">${escapeHtml(nickname)}</strong>
              ${
                !isCustomNickname
                  ? `<span class="uh-badge is-indigo uh-default-nick-badge">默认昵称 · 可修改</span>`
                  : `<span class="uh-badge is-sage">已自定义昵称</span>`
              }
            </div>
            <div class="uh-account-id-row">
              ${
                memberCode
                  ? `<span class="uh-id-pill mp-tabular" id="uhMemberCodeText">ID: ${escapeHtml(memberCode)}</span>
                     <button type="button" class="uh-copy-id-btn" data-uh-action="copy-member-code" data-member-code="${escapeHtml(memberCode)}" title="复制站内 ID">复制 ID</button>`
                  : `<span class="uh-id-pill mp-tabular">ID 生成中…</span>`
              }
              ${
                maskedSub
                  ? `<span class="uh-masked-sub mp-tabular" title="已脱敏的从简账号标识">从简 ${escapeHtml(maskedSub)}</span>`
                  : ""
              }
            </div>
          </div>
        </div>
        <div class="uh-account-actions">
          <button type="button" class="mp-btn mp-btn-soft mp-btn-xs" data-uh-action="toggle-edit-nickname" ${hubState.profileSaving ? "disabled" : ""}>
            ${hubState.profileEditOpen ? "收起编辑" : "修改昵称"}
          </button>
          <button type="button" class="mp-btn mp-btn-outline mp-btn-xs uh-logout-btn" data-uh-action="logout" ${hubState.profileSaving ? "disabled" : ""}>
            退出登录
          </button>
        </div>
      </div>
      ${
        hubState.profileEditOpen
          ? `
        <form id="uhNicknameForm" class="uh-nickname-form" novalidate>
          <div class="uh-nickname-input-row">
            <input
              type="text"
              id="uhNicknameInput"
              name="nickname"
              class="mp-input uh-nickname-input"
              maxlength="16"
              value="${escapeHtml(draftVal)}"
              placeholder="输入 2–16 字站内昵称（如：西湖散步）"
              autocomplete="off"
              ${hubState.profileSaving ? "disabled" : ""}
            />
            <button type="submit" id="uhSaveNicknameBtn" class="mp-btn mp-btn-primary mp-btn-xs" ${hubState.profileSaving ? "disabled" : ""}>
              ${hubState.profileSaving ? "保存中…" : "保存昵称"}
            </button>
            <button type="button" class="mp-btn mp-btn-outline mp-btn-xs" data-uh-action="cancel-edit-nickname" ${hubState.profileSaving ? "disabled" : ""}>
              取消
            </button>
          </div>
          <div class="uh-nickname-hint">2–16 字，支持中英文与数字；请勿含手机号/微信号/邮箱、商业外链或官方/版主等冒充词。</div>
          ${hubState.profileError ? `<div class="mp-form-error" role="alert">${escapeHtml(hubState.profileError)}</div>` : ""}
        </form>
      `
          : ""
      }
    </section>
  `;
}

function renderMyHubModalContent() {
  const modal = document.getElementById("myHubModal");
  if (!modal) return;
  const session = getPlatformVisitorSessionSafe();
  const s = hubState.summary;

  let bodyHtml = "";
  if (!session.connected) {
    const localFollows =
      typeof hubState.deps.getLocalFollows === "function" ? hubState.deps.getLocalFollows() : [];
    bodyHtml = `
      <div class="uh-empty-card">
        <div class="uh-empty-title">登录后同步「我的」全站互动与安全记录</div>
        <p class="uh-empty-desc">支持一站查看：异步候场进度与 2v2 出席确认、参与中的相亲池、双向心动待确认、脱敏站内提醒、云端收藏跟进、举报处置反馈及拉黑名单管理。</p>
        <div class="uh-empty-meta">当前本机浏览器已记录 ${localFollows.length} 条收藏/跟进线索（登录后可同步至账号）</div>
        <button type="button" class="mp-btn mp-btn-primary" data-uh-action="login">一键登录从简账号</button>
      </div>
    `;
  } else if (hubState.loading && !s) {
    bodyHtml = `
      ${buildAccountCardHtml(session)}
      <div class="uh-empty-card">
        <span class="mp-spinner"></span>
        <div class="uh-empty-desc">正在拉取您的候场、提醒与安全中心数据…</div>
      </div>
    `;
  } else {
    const wl = s?.my_waitlist || null;
    const activePool = s?.my_active_pool || null;
    const pendingMatches = Array.isArray(s?.pending_mutual_matches) ? s.pending_mutual_matches : [];
    const unreadCount = Number(s?.unread_event_count || 0);
    const localFollows =
      typeof hubState.deps.getLocalFollows === "function" ? hubState.deps.getLocalFollows() : [];
    const perm = getNotifyPermissionState();

    // 1. 候场状态卡
    let waitlistHtml = `<div class="uh-muted-row">当前未在任何城市异步候场队列中。<button type="button" class="mp-btn mp-btn-soft mp-btn-xs" data-uh-action="jump-pool">去杭州试点候场 →</button></div>`;
    if (wl && wl.status) {
      const wlMeta = WAITLIST_STATUS_LABELS[wl.status] || { label: wl.status, cls: "is-indigo" };
      const slots = Array.isArray(wl.preferred_slots) ? wl.preferred_slots : [];
      waitlistHtml = `
        <div class="uh-item-card ${wl.status === "confirm_pending" ? "is-highlight-amber" : ""}">
          <div class="uh-item-head">
            <div class="uh-item-title-row">
              <strong>${escapeHtml(wl.city || "杭州")} · 异步候场</strong>
              <span class="uh-badge ${escapeHtml(wlMeta.cls)}">${escapeHtml(wlMeta.label)}</span>
            </div>
            ${
              wl.confirm_deadline_at
                ? `<span class="uh-meta-text mp-tabular">截止：${escapeHtml(formatShortTime(wl.confirm_deadline_at))}</span>`
                : ""
            }
          </div>
          ${
            slots.length
              ? `<div class="uh-chip-row">${slots.map((sl) => `<span class="uh-slot-tag">${escapeHtml(sl)}</span>`).join("")}</div>`
              : ""
          }
          <div class="uh-item-actions">
            ${
              wl.status === "confirm_pending"
                ? `<button type="button" class="mp-btn mp-btn-sage mp-btn-xs" data-uh-action="waitlist-confirm" ${hubState.actionBusy ? "disabled" : ""}>立即确认出席（2v2 成团）</button>`
                : ""
            }
            ${
              wl.converted_pool_uid
                ? `<button type="button" class="mp-btn mp-btn-primary mp-btn-xs" data-uh-action="open-pool" data-pool-uid="${escapeHtml(wl.converted_pool_uid)}">进入成团活动室 →</button>`
                : ""
            }
            ${
              ["waiting", "confirm_pending", "confirmed"].includes(wl.status)
                ? `<button type="button" class="mp-btn mp-btn-outline mp-btn-xs" data-uh-action="waitlist-leave" ${hubState.actionBusy ? "disabled" : ""}>退出候场</button>`
                : ""
            }
          </div>
        </div>
      `;
    }

    // 2. 参与中的相亲池
    const activePoolHtml = activePool?.pool_uid
      ? `
        <div class="uh-item-card">
          <div class="uh-item-head">
            <div class="uh-item-title-row">
              <strong>${escapeHtml(activePool.title || "进行中的同城相亲池")}</strong>
              <span class="uh-badge is-sage">${escapeHtml(activePool.city || "")}</span>
            </div>
            ${activePool.seat_label ? `<span class="uh-meta-text">${escapeHtml(activePool.seat_label)}</span>` : ""}
          </div>
          <div class="uh-item-actions">
            <button type="button" class="mp-btn mp-btn-primary mp-btn-xs" data-uh-action="open-pool" data-pool-uid="${escapeHtml(activePool.pool_uid)}">回到我的相亲池 →</button>
          </div>
        </div>
      `
      : `<div class="uh-muted-row">当前未参与进行中的相亲池。</div>`;

    // 3. 双向心动待确认
    const pendingMatchesHtml = pendingMatches.length
      ? pendingMatches
          .map(
            (m) => `
          <div class="uh-item-card is-highlight-sage">
            <div class="uh-item-head">
              <div class="uh-item-title-row">
                <strong>✨ ${escapeHtml(m.partner_seat_label || "心动对象")} · ${escapeHtml(m.partner_alias || "")}</strong>
                <span class="uh-badge is-amber">${m.i_decided || m.my_decision === "exchange" ? "已提交·等对方" : "待你确认交换"}</span>
              </div>
            </div>
            <div class="uh-meta-text">双向心动达成，请进入活动室独立填写联系方式完成授权交换或礼貌婉拒。</div>
            <div class="uh-item-actions">
              <button type="button" class="mp-btn mp-btn-sage mp-btn-xs" data-uh-action="open-pool" data-pool-uid="${escapeHtml(m.pool_uid || activePool?.pool_uid || "")}">去活动室处理确认 →</button>
            </div>
          </div>
        `
          )
          .join("")
      : `<div class="uh-muted-row">暂无待处理的双向心动确认。</div>`;

    // 4. 脱敏提醒事件列表
    const eventsHtml = hubState.events.length
      ? hubState.events
          .map(
            (ev) => `
          <div class="uh-event-item ${ev.is_read ? "is-read" : "is-unread"}">
            <div class="uh-event-main">
              <div class="uh-event-head">
                <span class="uh-event-dot ${ev.is_read ? "" : "is-active"}" aria-hidden="true"></span>
                <strong class="uh-event-title">${escapeHtml(ev.push_title || "新提醒")}</strong>
                <span class="uh-meta-text mp-tabular">${escapeHtml(formatRelativeTime(ev.created_at))}</span>
              </div>
              <div class="uh-event-body">${escapeHtml(ev.push_body || "")}</div>
            </div>
            <div class="uh-event-actions">
              ${
                ev.target_type === "pool" && ev.target_uid
                  ? `<button type="button" class="mp-btn mp-btn-soft mp-btn-xs" data-uh-action="open-event-pool" data-pool-uid="${escapeHtml(ev.target_uid)}" data-event-uid="${escapeHtml(ev.event_uid)}">查看</button>`
                  : ev.target_type === "treehole_post" && ev.target_uid
                    ? `<button type="button" class="mp-btn mp-btn-soft mp-btn-xs" data-uh-action="open-event-treehole" data-post-uid="${escapeHtml(ev.target_uid)}" data-event-uid="${escapeHtml(ev.event_uid)}">查看详情 / 销毁</button>`
                    : ""
              }
              ${
                !ev.is_read
                  ? `<button type="button" class="mp-btn mp-btn-outline mp-btn-xs" data-uh-action="mark-read-one" data-event-uid="${escapeHtml(ev.event_uid)}">标为已读</button>`
                  : `<span class="uh-meta-text">已读</span>`
              }
            </div>
          </div>
        `
          )
          .join("")
      : `<div class="uh-muted-row">暂无提醒动态。仅推送 4 类关键行动通知，锁屏 100% 脱敏。</div>`;

    // 5. 跟进候选同步
    const followsHtml = `
      <div class="uh-sync-bar">
        <span class="uh-meta-text mp-tabular">云端已同步 <strong>${hubState.follows.length}</strong> 条 · 本机记录 <strong>${localFollows.length}</strong> 条</span>
        <button type="button" class="mp-btn mp-btn-soft mp-btn-xs" data-uh-action="sync-follows" ${hubState.actionBusy ? "disabled" : ""}>立即双向同步</button>
      </div>
      ${
        hubState.follows.length
          ? `<div class="uh-compact-list">${hubState.follows
              .slice(0, 8)
              .map(
                (f) => `
              <div class="uh-compact-row">
                <span class="uh-badge is-indigo">${escapeHtml(FOLLOW_STATUS_LABELS[f.follow_status] || f.follow_status)}</span>
                <span class="uh-compact-text">${escapeHtml(f.note || `线索 #${String(f.candidate_fp || "").slice(0, 10)}`)}</span>
                <span class="uh-meta-text mp-tabular">${escapeHtml(formatShortTime(f.updated_at))}</span>
              </div>
            `
              )
              .join("")}</div>`
          : `<div class="uh-muted-row">在「双向匹配 / 多维检索」中收藏或标记跟进后，点击同步即可跨设备留存。</div>`
      }
    `;

    // 6. 我的举报进度与处置反馈
    const reportsHtml = hubState.reports.length
      ? hubState.reports
          .map((r) => {
            const st = REPORT_STATUS_LABELS[r.status] || { label: r.status || "处理中", cls: "is-muted" };
            const reasonObj = REPORT_REASON_OPTIONS.find((o) => o.code === r.reason_code);
            const actLabel = RESOLUTION_ACTION_LABELS[r.resolution_action] || r.resolution_action || "";
            return `
              <div class="uh-item-card">
                <div class="uh-item-head">
                  <div class="uh-item-title-row">
                    <strong>${escapeHtml(TARGET_TYPE_LABELS[r.target_type] || r.target_type)} · ${escapeHtml(reasonObj ? reasonObj.label : r.reason_code)}</strong>
                    <span class="uh-badge ${escapeHtml(st.cls)}">${escapeHtml(st.label)}</span>
                  </div>
                  <span class="uh-meta-text mp-tabular">${escapeHtml(formatShortTime(r.created_at))}</span>
                </div>
                ${actLabel ? `<div class="uh-meta-text">处置动作：<strong>${escapeHtml(actLabel)}</strong></div>` : ""}
                ${
                  r.reporter_feedback
                    ? `<div class="uh-feedback-box">站长反馈：${escapeHtml(r.reporter_feedback)}</div>`
                    : `<div class="uh-meta-text">工单号：${escapeHtml(r.report_uid)} · 核查处理完成后将在此反馈结果</div>`
                }
              </div>
            `;
          })
          .join("")
      : `<div class="uh-muted-row">暂无举报记录。相亲池卡片、照片弹窗、公屏消息及树洞均可一键举报。</div>`;

    // 7. 我的拉黑名单
    const blocksHtml = hubState.blocks.length
      ? hubState.blocks
          .map(
            (b) => `
          <div class="uh-compact-row">
            <div class="uh-block-info">
              <strong>${escapeHtml(TARGET_TYPE_LABELS[b.source_type] || "已屏蔽用户")}</strong>
              <span class="uh-meta-text">${b.reason ? `原因：${escapeHtml(b.reason)} · ` : ""}${escapeHtml(formatShortTime(b.created_at))}</span>
            </div>
            <button type="button" class="mp-btn mp-btn-outline mp-btn-xs" data-uh-action="unblock" data-block-uid="${escapeHtml(b.block_uid)}" ${hubState.actionBusy ? "disabled" : ""}>解除拉黑</button>
          </div>
        `
          )
          .join("")
      : `<div class="uh-muted-row">当前拉黑名单为空。拉黑后双方在相亲池、候场配组与树洞双向彻底不可见。</div>`;

    const notifyStatusText =
      perm === "granted"
        ? "浏览器脱敏提醒：已开启 ✓"
        : perm === "denied"
          ? "浏览器通知已被拦截（可在浏览器地址栏重开）"
          : perm === "unsupported"
            ? "当前浏览器不支持桌面通知（站内红点正常生效）"
            : "浏览器通知：未开启（报名候场或入池后可按需开启）";

    bodyHtml = `
      ${buildAccountCardHtml(session)}
      ${hubState.errorMsg ? `<div class="mp-form-error" role="alert">${escapeHtml(hubState.errorMsg)}</div>` : ""}

      <div class="uh-kpi-grid mp-tabular">
        <div class="uh-kpi-item">
          <span class="uh-kpi-val">${wl && ["waiting", "confirm_pending", "confirmed"].includes(wl.status) ? "在列" : "0"}</span>
          <span class="uh-kpi-lbl">异步候场</span>
        </div>
        <div class="uh-kpi-item">
          <span class="uh-kpi-val">${pendingMatches.length}</span>
          <span class="uh-kpi-lbl">心动待确认</span>
        </div>
        <div class="uh-kpi-item">
          <span class="uh-kpi-val">${unreadCount}</span>
          <span class="uh-kpi-lbl">未读提醒</span>
        </div>
        <div class="uh-kpi-item">
          <span class="uh-kpi-val">${hubState.reports.length} / ${hubState.blocks.length}</span>
          <span class="uh-kpi-lbl">举报 / 拉黑</span>
        </div>
      </div>

      <section class="uh-section" aria-label="我的候场与相亲池">
        <div class="uh-section-head">
          <h4 class="uh-section-title">我的候场与相亲池</h4>
        </div>
        <div class="uh-section-stack">
          ${waitlistHtml}
          ${activePoolHtml}
        </div>
      </section>

      <section class="uh-section" aria-label="双向心动待确认">
        <div class="uh-section-head">
          <h4 class="uh-section-title">双向心动待确认 (${pendingMatches.length})</h4>
        </div>
        <div class="uh-section-stack">${pendingMatchesHtml}</div>
      </section>

      <section class="uh-section" aria-label="未读脱敏提醒">
        <div class="uh-section-head">
          <h4 class="uh-section-title">站内脱敏提醒 (${unreadCount} 未读)</h4>
          ${
            unreadCount > 0
              ? `<button type="button" class="mp-btn mp-btn-soft mp-btn-xs" data-uh-action="mark-read-all" ${hubState.actionBusy ? "disabled" : ""}>全部标为已读</button>`
              : ""
          }
        </div>
        <div class="uh-meta-text" style="margin-bottom:6px;">${escapeHtml(notifyStatusText)}</div>
        <div class="uh-section-stack">${eventsHtml}</div>
      </section>

      <section class="uh-section" aria-label="我的跟进候选同步">
        <div class="uh-section-head">
          <h4 class="uh-section-title">我的跟进候选同步</h4>
        </div>
        <div class="uh-section-stack">${followsHtml}</div>
      </section>

      <section class="uh-section" aria-label="我的举报进度与处置反馈">
        <div class="uh-section-head">
          <h4 class="uh-section-title">我的举报进度与处置反馈 (${hubState.reports.length})</h4>
        </div>
        <div class="uh-section-stack">${reportsHtml}</div>
      </section>

      <section class="uh-section" aria-label="我的拉黑名单">
        <div class="uh-section-head">
          <h4 class="uh-section-title">我的拉黑名单 (${hubState.blocks.length})</h4>
        </div>
        <div class="uh-section-stack">${blocksHtml}</div>
      </section>
    `;
  }

  modal.innerHTML = `
    <div class="uh-modal-dialog">
      <div class="uh-modal-head">
        <div>
          <h3 class="mp-modal-title">我的 · 互动与安全中心</h3>
          <div class="mp-card-sub">候场确认 · 双向心动 · 脱敏提醒 · 举报反馈与双向拉黑</div>
        </div>
        <div class="uh-modal-head-actions">
          ${
            session.connected
              ? `<button type="button" class="mp-btn mp-btn-outline mp-btn-xs" data-uh-action="refresh" ${hubState.loading ? "disabled" : ""}>刷新</button>`
              : ""
          }
          <button type="button" class="mp-modal-close" data-uh-action="close" aria-label="关闭">✕</button>
        </div>
      </div>
      <div class="uh-modal-body">
        ${bodyHtml}
      </div>
    </div>
  `;

  bindMyHubModalActions(modal);

  if (hubState.pendingFocusProfileEdit && hubState.profileEditOpen && session.connected) {
    hubState.pendingFocusProfileEdit = false;
    setTimeout(() => {
      const inp = document.getElementById("uhNicknameInput");
      if (inp) {
        inp.focus();
        inp.select?.();
      }
    }, 30);
  }
}

async function handleSaveNicknameSubmit(e) {
  e.preventDefault();
  if (hubState.profileSaving) return;
  const session = getPlatformVisitorSessionSafe();
  const reqAccountKey = getCurrentFollowsAccountKey();
  const reqToken = session.token;
  if (!session.connected || !reqToken || reqAccountKey === "guest") {
    closeMyHubModal();
    triggerLoginPrompt("请先一键登录从简账号后再修改站内昵称");
    return;
  }

  const inp = document.getElementById("uhNicknameInput");
  const rawNick = String(inp?.value ?? hubState.profileDraft ?? "").trim();
  hubState.profileDraft = rawNick;

  const charLen = Array.from(rawNick).length;
  if (charLen < 2 || charLen > 16) {
    hubState.profileError = "站内昵称长度须为 2–16 个字符，请调整后再保存。";
    renderMyHubModalContent();
    document.getElementById("uhNicknameInput")?.focus();
    return;
  }

  const reqEpoch = hubState.accountEpoch;
  hubState.profileSaving = true;
  hubState.profileError = "";
  renderMyHubModalContent();

  try {
    const res = await fetchAuthJson("/api/me/profile", {
      method: "POST",
      body: { nickname: rawNick },
    });
    // 严格世代与 token 校验：中途换号或登出立即丢弃迟到改名回包
    if (!isRequestStillCurrent(reqEpoch, reqAccountKey) || getPlatformVisitorSessionSafe().token !== reqToken) {
      return;
    }
    if (res.ok && res.data?.profile) {
      hubState.profileSaving = false;
      hubState.profileEditOpen = false;
      hubState.profileDraft = "";
      hubState.profileError = "";
      applyServerProfile(res.data.profile, { forceEvent: true, expectedToken: reqToken });
      showHubToast(res.data.message || "站内昵称已更新");
      renderMyHubModalContent();
      return;
    }
    if (res.status === 401) {
      hubState.profileSaving = false;
      closeMyHubModal();
      triggerLoginPrompt("登录凭证已失效，请重新一键登录后修改昵称");
      return;
    }
    hubState.profileSaving = false;
    hubState.profileError = res.data?.message || "昵称不符合规范，请修改后重试。";
    renderMyHubModalContent();
    document.getElementById("uhNicknameInput")?.focus();
  } catch (_) {
    if (!isRequestStillCurrent(reqEpoch, reqAccountKey) || getPlatformVisitorSessionSafe().token !== reqToken) {
      return;
    }
    hubState.profileSaving = false;
    hubState.profileError = "网络连接异常，未能保存站内昵称，请稍后重试。";
    renderMyHubModalContent();
  }
}

function bindMyHubModalActions(modal) {
  const nickInput = modal.querySelector("#uhNicknameInput");
  if (nickInput) {
    nickInput.addEventListener("input", (e) => {
      hubState.profileDraft = e.target.value;
    });
  }
  const nickForm = modal.querySelector("#uhNicknameForm");
  if (nickForm) {
    nickForm.addEventListener("submit", handleSaveNicknameSubmit);
  }

  modal.querySelectorAll("[data-uh-action]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const act = btn.dataset.uhAction;
      if (act === "close") {
        closeMyHubModal();
      } else if (act === "login") {
        closeMyHubModal();
        triggerLoginPrompt();
      } else if (act === "copy-member-code") {
        const code = String(btn.dataset.memberCode || "").trim();
        if (!code) return;
        const ok = await copyTextSafe(code);
        showHubToast(ok ? `已复制站内 ID：${code}` : `站内 ID：${code}`, !ok);
      } else if (act === "toggle-edit-nickname") {
        hubState.profileEditOpen = !hubState.profileEditOpen;
        hubState.profileError = "";
        if (hubState.profileEditOpen) {
          const { nickname } = getEffectiveIdentity();
          hubState.profileDraft = nickname || "";
          hubState.pendingFocusProfileEdit = true;
        } else {
          hubState.profileDraft = "";
        }
        renderMyHubModalContent();
      } else if (act === "cancel-edit-nickname") {
        hubState.profileEditOpen = false;
        hubState.profileError = "";
        hubState.profileDraft = "";
        renderMyHubModalContent();
      } else if (act === "logout") {
        const reqLogoutTok = getPlatformVisitorSessionSafe().token;
        cancelPendingFollowsSync();
        let logoutRes = { localCleared: true, serverRevoked: false };
        if (typeof logoutPlatformVisitorSession === "function") {
          logoutRes = await logoutPlatformVisitorSession();
        } else {
          ClarvyAi.clearPlatformVisitorSession?.({ tokenToMatch: reqLogoutTok });
        }
        hubState.lastAccountKey = "guest";
        hubState.summary = null;
        hubState.profile = null;
        hubState.profileEditOpen = false;
        hubState.profileDraft = "";
        hubState.profileSaving = false;
        hubState.profileError = "";
        hubState.events = [];
        hubState.reports = [];
        hubState.blocks = [];
        hubState.follows = [];
        if (hubState.pollTimer) {
          clearInterval(hubState.pollTimer);
          hubState.pollTimer = null;
        }
        updateTopbarUnreadBadge(null);
        refreshTopbarIdentityUi();
        closeMyHubModal();
        if (typeof hubState.deps.onAccountChanged === "function") {
          hubState.deps.onAccountChanged("guest");
        }
        if (typeof hubState.deps.onLoggedOut === "function") {
          hubState.deps.onLoggedOut();
        }
        if (logoutRes?.serverRevoked) {
          showHubToast("已安全退出登录");
        } else {
          showHubToast("本机已退出，但服务端吊销暂未确认，请稍后重试", true);
        }
      } else if (act === "refresh") {
        loadMyHubFullData();
      } else if (act === "jump-pool") {
        closeMyHubModal();
        hubState.deps.onJumpToTab?.("pool");
      } else if (act === "open-pool") {
        const uid = btn.dataset.poolUid;
        closeMyHubModal();
        if (uid) {
          hubState.deps.onOpenPoolUid?.(uid);
        } else {
          hubState.deps.onJumpToTab?.("pool");
        }
      } else if (act === "open-event-pool") {
        const uid = btn.dataset.poolUid;
        const evUid = btn.dataset.eventUid;
        if (evUid) {
          fetchAuthJson("/api/me/events/read", {
            method: "POST",
            body: { event_uids: [evUid] },
          })
            .then(() => refreshMyHubSummary({ silent: true }))
            .catch(() => {});
        }
        closeMyHubModal();
        if (uid) hubState.deps.onOpenPoolUid?.(uid);
      } else if (act === "open-event-treehole") {
        const postUid = String(btn.dataset.postUid || "").trim();
        const evUid = String(btn.dataset.eventUid || "").trim();
        if (evUid) {
          const evObj = hubState.events.find((x) => x.event_uid === evUid);
          if (evObj) evObj.is_read = 1;
          fetchAuthJson("/api/me/events/read", {
            method: "POST",
            body: { event_uids: [evUid] },
          })
            .then(() => refreshMyHubSummary({ silent: true }))
            .catch(() => {});
        }
        closeMyHubModal();
        if (postUid && typeof window !== "undefined") {
          window.__mrPendingTreeholePostUid = postUid;
        }
        if (typeof hubState.deps.onJumpToTab === "function") {
          hubState.deps.onJumpToTab("treehole");
        } else {
          const thTabBtn =
            document.querySelector('.tab-btn[data-tab="treehole"]') ||
            document.querySelector('.nav-tab[data-tab="treehole"]') ||
            document.querySelector('[data-tab="treehole"]');
          thTabBtn?.click();
        }
        if (postUid && typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("mr:open-treehole-post", { detail: { postUid } }));
        }
      } else if (act === "mark-read-one") {
        const evUid = btn.dataset.eventUid;
        if (!evUid) return;
        hubState.actionBusy = true;
        const res = await fetchAuthJson("/api/me/events/read", {
          method: "POST",
          body: { event_uids: [evUid] },
        });
        hubState.actionBusy = false;
        if (res.ok) {
          await loadMyHubFullData();
        }
      } else if (act === "mark-read-all") {
        hubState.actionBusy = true;
        renderMyHubModalContent();
        const res = await fetchAuthJson("/api/me/events/read", {
          method: "POST",
          body: { all: true },
        });
        hubState.actionBusy = false;
        if (res.ok) {
          showHubToast("已将全部未读提醒标为已读");
          await loadMyHubFullData();
        } else {
          showHubToast(res.data?.message || "操作失败", true);
          renderMyHubModalContent();
        }
      } else if (act === "waitlist-confirm") {
        hubState.actionBusy = true;
        renderMyHubModalContent();
        const res = await fetchAuthJson("/api/pool/waitlist/confirm", { method: "POST" });
        hubState.actionBusy = false;
        if (res.ok) {
          if (res.data?.status === "converted" && res.data?.pool_uid) {
            showHubToast("2v2 出席确认达成！正在进入活动室…");
            closeMyHubModal();
            hubState.deps.onOpenPoolUid?.(res.data.pool_uid);
            refreshMyHubSummary({ silent: true });
            return;
          }
          showHubToast("已确认出席！等待同批嘉宾确认凑齐 2v2 后自动入池");
          await loadMyHubFullData();
        } else {
          showHubToast(res.data?.message || "确认出席失败，请刷新确认是否超时", true);
          await loadMyHubFullData();
        }
      } else if (act === "waitlist-leave") {
        hubState.actionBusy = true;
        renderMyHubModalContent();
        const res = await fetchAuthJson("/api/pool/waitlist/leave", { method: "POST" });
        hubState.actionBusy = false;
        if (res.ok) {
          showHubToast("已退出异步候场队列");
          await loadMyHubFullData();
        } else {
          showHubToast(res.data?.message || "退出候场失败", true);
          renderMyHubModalContent();
        }
      } else if (act === "sync-follows") {
        hubState.actionBusy = true;
        renderMyHubModalContent();
        await syncUserFollowsToServer(null, { immediate: true });
        await pullUserFollowsFromServer();
        hubState.actionBusy = false;
        showHubToast("跟进候选与备注已完成云端双向同步");
        await loadMyHubFullData();
      } else if (act === "unblock") {
        const blockUid = btn.dataset.blockUid;
        if (!blockUid) return;
        hubState.actionBusy = true;
        renderMyHubModalContent();
        const res = await fetchAuthJson("/api/safety/unblock", {
          method: "POST",
          body: { block_uid: blockUid },
        });
        hubState.actionBusy = false;
        if (res.ok) {
          showHubToast("已解除拉黑");
          await loadMyHubFullData();
        } else {
          showHubToast(res.data?.message || "解除拉黑失败", true);
          renderMyHubModalContent();
        }
      }
    });
  });
}

/* ==================== 全局共用举报/拉黑弹窗 (#mrSafetyReportModal) ==================== */

export function openSafetyReportModal({
  targetType = "pool_member",
  targetUid = "",
  poolUid = "",
  targetLabel = "",
  defaultAction = "report",
  onDone = null,
} = {}) {
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) {
    triggerLoginPrompt("请先一键登录从简账号，再提交举报或拉黑操作");
    return;
  }
  if (!targetUid) {
    showHubToast("未识别到目标对象，请刷新页面后重试", true);
    return;
  }
  ensureHubModalsMounted();
  hubState.safetyModal = {
    open: true,
    mode: defaultAction === "block" ? "block" : "report",
    targetType,
    targetUid: String(targetUid),
    poolUid: String(poolUid || ""),
    targetLabel: String(targetLabel || TARGET_TYPE_LABELS[targetType] || "目标用户"),
    reasonCode: targetType === "pool_photo" ? "inappropriate_photo" : "harassment",
    detail: "",
    alsoBlock: true,
    blockReason: "",
    submitting: false,
    errorMsg: "",
    onDone: typeof onDone === "function" ? onDone : null,
  };
  const modal = document.getElementById("mrSafetyReportModal");
  modal.classList.remove("hidden");
  renderSafetyReportModalContent();
}

export function closeSafetyReportModal() {
  hubState.safetyModal.open = false;
  document.getElementById("mrSafetyReportModal")?.classList.add("hidden");
}

function renderSafetyReportModalContent() {
  const modal = document.getElementById("mrSafetyReportModal");
  if (!modal) return;
  const sm = hubState.safetyModal;
  const typeLabel = TARGET_TYPE_LABELS[sm.targetType] || "互动对象";

  const formBody =
    sm.mode === "report"
      ? `
      <form id="mrSafetyReportForm" class="mp-shell" style="gap:11px;">
        <div class="mp-field">
          <label class="mp-label" for="mrSafetyReasonSelect">举报原因 *</label>
          <select id="mrSafetyReasonSelect" name="reason_code" class="mp-select" required>
            ${REPORT_REASON_OPTIONS.map(
              (opt) =>
                `<option value="${escapeHtml(opt.code)}" ${sm.reasonCode === opt.code ? "selected" : ""}>${escapeHtml(opt.label)}</option>`
            ).join("")}
          </select>
        </div>

        <div class="mp-field">
          <label class="mp-label" for="mrSafetyDetailInput">补充说明（选填，≤300字）</label>
          <textarea
            id="mrSafetyDetailInput"
            name="detail"
            class="mp-textarea"
            maxlength="300"
            rows="3"
            placeholder="请简要说明对方的违规言行或骚扰情况，站长核查后会向您反馈处置结果…"
          >${escapeHtml(sm.detail)}</textarea>
        </div>

        <label class="mp-checkbox-row">
          <input type="checkbox" id="mrSafetyAlsoBlock" name="also_block" ${sm.alsoBlock ? "checked" : ""} />
          <span><strong>同时拉黑对方</strong>（立即双向屏蔽，不再在相亲池、候场配组或树洞中看到彼此）</span>
        </label>

        <div class="uh-modal-foot">
          <button type="button" class="mp-btn mp-btn-outline" data-safety-close="1" ${sm.submitting ? "disabled" : ""}>取消</button>
          <button type="submit" id="mrSafetySubmitBtn" class="mp-btn mp-btn-danger" ${sm.submitting ? "disabled" : ""}>${sm.submitting ? "提交中…" : "提交举报"}</button>
        </div>
      </form>
    `
      : `
      <form id="mrSafetyBlockForm" class="mp-shell" style="gap:11px;">
        <div class="uh-block-warn-box">
          <strong>确认拉黑「${escapeHtml(sm.targetLabel)}」？</strong>
          <div>• 拉黑即刻生效且双向彻底隔离：双方在相亲池卡片、公屏、候场配组及树洞中将互不可见；</div>
          <div>• 若存在未完成的双向心动待确认，将立即取消并物理置空临时联系方式；</div>
          <div>• 可随时在顶栏「我的 → 我的拉黑名单」中解除拉黑。</div>
        </div>

        <div class="mp-field">
          <label class="mp-label" for="mrSafetyBlockReasonInput">拉黑备注（选填，仅自己可见，≤120字）</label>
          <input
            id="mrSafetyBlockReasonInput"
            name="reason"
            class="mp-input"
            maxlength="120"
            value="${escapeHtml(sm.blockReason)}"
            placeholder="如：不合适 / 言语不适"
          />
        </div>

        <div class="uh-modal-foot">
          <button type="button" class="mp-btn mp-btn-outline" data-safety-close="1" ${sm.submitting ? "disabled" : ""}>取消</button>
          <button type="submit" id="mrSafetyBlockSubmitBtn" class="mp-btn mp-btn-danger" ${sm.submitting ? "disabled" : ""}>${sm.submitting ? "拉黑处理中…" : "确认拉黑对方"}</button>
        </div>
      </form>
    `;

  modal.innerHTML = `
    <div class="mp-modal-dialog">
      <div class="mp-modal-head">
        <div>
          <h3 class="mp-modal-title">安全处理 · ${escapeHtml(sm.targetLabel)}</h3>
          <div class="mp-card-sub">对象类型：${escapeHtml(typeLabel)} · 站内真实举报与双向拉黑闭环</div>
        </div>
        <button type="button" class="mp-modal-close" data-safety-close="1" aria-label="关闭">✕</button>
      </div>

      <div class="uh-safety-tabs" role="tablist" aria-label="处理方式">
        <button type="button" class="uh-safety-tab ${sm.mode === "report" ? "active" : ""}" data-safety-mode="report" role="tab" aria-selected="${sm.mode === "report" ? "true" : "false"}">举报违规</button>
        <button type="button" class="uh-safety-tab ${sm.mode === "block" ? "active" : ""}" data-safety-mode="block" role="tab" aria-selected="${sm.mode === "block" ? "true" : "false"}">直接拉黑</button>
      </div>

      ${sm.errorMsg ? `<div class="mp-form-error" role="alert">${escapeHtml(sm.errorMsg)}</div>` : ""}

      ${formBody}
    </div>
  `;

  modal.querySelectorAll("[data-safety-close]").forEach((b) => {
    b.addEventListener("click", closeSafetyReportModal);
  });
  modal.querySelectorAll("[data-safety-mode]").forEach((b) => {
    b.addEventListener("click", () => {
      if (hubState.safetyModal.submitting) return;
      hubState.safetyModal.mode = b.dataset.safetyMode === "block" ? "block" : "report";
      hubState.safetyModal.errorMsg = "";
      renderSafetyReportModalContent();
    });
  });

  const reportForm = document.getElementById("mrSafetyReportForm");
  if (reportForm) {
    document.getElementById("mrSafetyReasonSelect")?.addEventListener("change", (e) => {
      hubState.safetyModal.reasonCode = e.target.value;
    });
    document.getElementById("mrSafetyDetailInput")?.addEventListener("input", (e) => {
      hubState.safetyModal.detail = e.target.value;
    });
    document.getElementById("mrSafetyAlsoBlock")?.addEventListener("change", (e) => {
      hubState.safetyModal.alsoBlock = Boolean(e.target.checked);
    });
    reportForm.addEventListener("submit", handleSubmitSafetyReport);
  }

  const blockForm = document.getElementById("mrSafetyBlockForm");
  if (blockForm) {
    document.getElementById("mrSafetyBlockReasonInput")?.addEventListener("input", (e) => {
      hubState.safetyModal.blockReason = e.target.value;
    });
    blockForm.addEventListener("submit", handleSubmitSafetyBlock);
  }
}

async function handleSubmitSafetyReport(e) {
  e.preventDefault();
  const sm = hubState.safetyModal;
  if (sm.submitting) return;
  sm.submitting = true;
  sm.errorMsg = "";
  renderSafetyReportModalContent();

  try {
    const res = await fetchAuthJson("/api/safety/report", {
      method: "POST",
      body: {
        target_type: sm.targetType,
        target_uid: sm.targetUid,
        pool_uid: sm.poolUid || undefined,
        reason_code: sm.reasonCode || "other",
        detail: String(sm.detail || "").trim().slice(0, 300),
        also_block: Boolean(sm.alsoBlock),
      },
    });
    if (res.ok) {
      const alsoBlocked = Boolean(res.data?.also_blocked);
      const autoHidden = Boolean(res.data?.auto_hidden);
      const cb = sm.onDone;
      closeSafetyReportModal();
      showHubToast(
        autoHidden
          ? alsoBlocked
            ? "举报已提交并已同时拉黑对方，该内容因收到多位用户反馈已自动暂停展示"
            : "举报已提交，该内容因收到多位用户反馈已自动暂停展示"
          : alsoBlocked
            ? "举报已提交并已同时拉黑对方，可在顶栏「我的」查看处置进度"
            : "举报已提交，站长核查后将在顶栏「我的」反馈处置结果"
      );
      refreshMyHubSummary({ silent: true });
      if (cb) {
        try {
          cb({ action: "report", reported: true, blocked: alsoBlocked, autoHidden });
        } catch (_) {}
      }
      return;
    }
    if (res.status === 401) {
      closeSafetyReportModal();
      triggerLoginPrompt("登录凭证已失效，请重新一键登录后提交举报");
      return;
    }
    sm.errorMsg = res.data?.message || "提交举报失败，请稍后重试。";
  } catch (_) {
    sm.errorMsg = "网络连接异常，提交举报失败，请重试。";
  } finally {
    sm.submitting = false;
    if (hubState.safetyModal.open) {
      renderSafetyReportModalContent();
    }
  }
}

async function handleSubmitSafetyBlock(e) {
  e.preventDefault();
  const sm = hubState.safetyModal;
  if (sm.submitting) return;
  sm.submitting = true;
  sm.errorMsg = "";
  renderSafetyReportModalContent();

  try {
    const res = await fetchAuthJson("/api/safety/block", {
      method: "POST",
      body: {
        target_type: sm.targetType,
        target_uid: sm.targetUid,
        reason: String(sm.blockReason || "").trim().slice(0, 120),
      },
    });
    if (res.ok) {
      const cb = sm.onDone;
      closeSafetyReportModal();
      showHubToast("已拉黑对方，双方在相亲池与树洞已双向屏蔽");
      refreshMyHubSummary({ silent: true });
      if (cb) {
        try {
          cb({ action: "block", reported: false, blocked: true });
        } catch (_) {}
      }
      return;
    }
    if (res.status === 401) {
      closeSafetyReportModal();
      triggerLoginPrompt("登录凭证已失效，请重新一键登录后执行拉黑");
      return;
    }
    sm.errorMsg = res.data?.message || "拉黑失败，可能无法拉黑自己或目标不存在。";
  } catch (_) {
    sm.errorMsg = "网络连接异常，拉黑失败，请重试。";
  } finally {
    sm.submitting = false;
    if (hubState.safetyModal.open) {
      renderSafetyReportModalContent();
    }
  }
}

/* ==================== 轮询与生命周期 ==================== */

function startHubPolling() {
  if (hubState.pollTimer) {
    clearInterval(hubState.pollTimer);
    hubState.pollTimer = null;
  }
  const session = getPlatformVisitorSessionSafe();
  if (!session.connected) return;

  hubState.pollTimer = setInterval(() => {
    if (!document.hidden) {
      refreshMyHubSummary({ silent: true });
    }
  }, 30000);
}

export function onUserHubAuthChanged() {
  if (!hubState.initialized) return;
  const session = getPlatformVisitorSessionSafe();
  const nextAccountKey = getCurrentFollowsAccountKey();
  const accountChanged = nextAccountKey !== hubState.lastAccountKey;

  if (accountChanged) {
    // 登出或切换账号：立即取消待发 syncFollowsTimer 并递增 epoch，杜绝旧账号备注串传（观察者绝不私发 logout）
    cancelPendingFollowsSync();
    hubState.lastAccountKey = nextAccountKey;
    hubState.summary = null;
    hubState.profile = null;
    hubState.profileEditOpen = false;
    hubState.profileDraft = "";
    hubState.profileSaving = false;
    hubState.profileError = "";
    hubState.events = [];
    hubState.reports = [];
    hubState.blocks = [];
    hubState.follows = [];
    hubState.errorMsg = "";
    updateTopbarUnreadBadge(null);
    if (typeof hubState.deps.onAccountChanged === "function") {
      hubState.deps.onAccountChanged(nextAccountKey);
    }
  }

  refreshTopbarIdentityUi();

  if (session.connected) {
    if (accountChanged || !hubState.summary) {
      refreshMyHubSummary({ silent: true });
    }
    if (accountChanged) {
      pullUserFollowsFromServer().catch(() => {});
    }
    startHubPolling();
  } else {
    if (hubState.pollTimer) {
      clearInterval(hubState.pollTimer);
      hubState.pollTimer = null;
    }
    hubState.summary = null;
    hubState.profile = null;
    updateTopbarUnreadBadge(null);
  }
  if (hubState.hubOpen && accountChanged) {
    loadMyHubFullData();
  }
}

export function initUserHubModule(deps = {}) {
  hubState.deps = {
    ...hubState.deps,
    ...deps,
  };
  ensureHubModalsMounted();
  refreshTopbarIdentityUi();

  if (!hubState.initialized) {
    hubState.initialized = true;
    hubState.lastAccountKey = getCurrentFollowsAccountKey();
    document.getElementById("openMyHubTopBtn")?.addEventListener("click", () => {
      openMyHubModal();
    });

    window.addEventListener("mr:open-my-hub", (e) => {
      openMyHubModal({ focusProfileEdit: Boolean(e?.detail?.focusProfileEdit) });
    });

    window.addEventListener("mr:profile-updated", () => {
      refreshTopbarIdentityUi();
      if (hubState.hubOpen) {
        renderMyHubModalContent();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (hubState.safetyModal.open) {
        closeSafetyReportModal();
        return;
      }
      if (hubState.hubOpen) {
        closeMyHubModal();
      }
    });

    const session = getPlatformVisitorSessionSafe();
    if (session.connected) {
      refreshMyHubSummary({ silent: true });
      pullUserFollowsFromServer().catch(() => {});
      startHubPolling();
    }
  }
}
