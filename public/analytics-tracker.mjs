// 寻缘雷达 MatchRadar V5.11.0 真实人类交互埋点模块 (ES Module · 零外部依赖)
// 接入平台原生 POST /__oc_event ({ name, slot, target })，自动过滤机器人/webdriver 与站长自测 (?notrack=1)。

export const NOTRACK_LS_KEY = "mr_notrack_v1";
const ENGAGED_SESSION_KEY = "mr_human_engaged_v1";
const EVENT_ENDPOINT = "/__oc_event";
const ENGAGE_MIN_STAY_MS = 3000;

const _recentEventMap = new Map();
let _initialized = false;
let _engagedSent = false;
let _hasInteracted = false;
let _mountTs = Date.now();
let _engageTimer = null;
let _getInitialTab = () => "match";

function safeLocalGet(key) {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  } catch (_) {
    return null;
  }
}

function safeLocalSet(key, val) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, String(val));
  } catch (_) {}
}

function safeLocalRemove(key) {
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(key);
  } catch (_) {}
}

function safeSessionGet(key) {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage.getItem(key) : null;
  } catch (_) {
    return null;
  }
}

function safeSessionSet(key, val) {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(key, String(val));
  } catch (_) {}
}

function cleanField(raw, maxLen = 64) {
  const s = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

export function isWebdriverBot() {
  try {
    return typeof navigator !== "undefined" && navigator.webdriver === true;
  } catch (_) {
    return false;
  }
}

export function isNoTrackEnabled() {
  return safeLocalGet(NOTRACK_LS_KEY) === "1";
}

export function setNoTrackEnabled(enabled) {
  if (enabled) {
    safeLocalSet(NOTRACK_LS_KEY, "1");
  } else {
    safeLocalRemove(NOTRACK_LS_KEY);
  }
}

export function isTrackingSuppressed() {
  return isWebdriverBot() || isNoTrackEnabled();
}

/**
 * 解析 URL 中的 ?notrack=1 / ?notrack=0 并立即通过 history.replaceState 清理参数
 */
export function processNoTrackUrlParam() {
  if (typeof window === "undefined") return { changed: false, enabled: isNoTrackEnabled() };
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("notrack")) {
      return { changed: false, enabled: isNoTrackEnabled() };
    }
    const raw = String(url.searchParams.get("notrack") ?? "").trim().toLowerCase();
    let changed = false;
    if (raw === "1" || raw === "true" || raw === "on") {
      setNoTrackEnabled(true);
      changed = true;
    } else if (raw === "0" || raw === "false" || raw === "off") {
      setNoTrackEnabled(false);
      changed = true;
    }
    url.searchParams.delete("notrack");
    if (window.history?.replaceState) {
      const cleanUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, "", cleanUrl);
    }
    return { changed, enabled: isNoTrackEnabled() };
  } catch (_) {
    return { changed: false, enabled: isNoTrackEnabled() };
  }
}

/**
 * 同步页脚/状态区「本机免统计 · 点击恢复」微标
 */
export function syncNoTrackBadge(badgeEl, { onRestored } = {}) {
  const el = typeof badgeEl === "string" ? document.getElementById(badgeEl) : badgeEl;
  if (!el) return;
  const active = isNoTrackEnabled();
  el.classList.toggle("hidden", !active);
  el.setAttribute("aria-hidden", active ? "false" : "true");

  if (!el.dataset.notrackBound) {
    el.dataset.notrackBound = "1";
    el.addEventListener("click", () => {
      setNoTrackEnabled(false);
      syncNoTrackBadge(el, { onRestored });
      if (typeof onRestored === "function") {
        onRestored();
      }
      // 恢复追踪后，若本会话已经满足停留+交互条件则补发一次 human_engaged
      maybeFireHumanEngaged();
    });
  }
}

/**
 * 底层事件上报：POST /__oc_event ({ name, slot, target })，keepalive，静默容错，自带去重
 */
export function trackEvent(name, { slot = "", target = "", dedupeMs = 1200 } = {}) {
  if (isTrackingSuppressed()) return false;
  if (typeof fetch !== "function") return false;

  const cleanName = cleanField(name, 48);
  if (!cleanName) return false;
  const cleanSlot = cleanField(slot, 64);
  const cleanTarget = cleanField(target, 80);

  const now = Date.now();
  const dedupeKey = `${cleanName}|${cleanSlot}|${cleanTarget}`;
  if (dedupeMs > 0) {
    const prevTs = _recentEventMap.get(dedupeKey) || 0;
    if (now - prevTs < dedupeMs) return false;
    _recentEventMap.set(dedupeKey, now);
    if (_recentEventMap.size > 160) {
      for (const [k, ts] of _recentEventMap.entries()) {
        if (now - ts > 60000) _recentEventMap.delete(k);
      }
    }
  }

  try {
    fetch(EVENT_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: cleanName,
        slot: cleanSlot,
        target: cleanTarget,
      }),
      keepalive: true,
    }).catch(() => {});
    return true;
  } catch (_) {
    return false;
  }
}

function getViewportBucket() {
  if (typeof window === "undefined") return "unknown";
  return window.innerWidth <= 640 ? "mobile" : window.innerWidth <= 1024 ? "tablet" : "desktop";
}

function detachEngageListeners() {
  if (typeof window === "undefined") return;
  window.removeEventListener("scroll", onHumanActivity, { passive: true });
  window.removeEventListener("wheel", onHumanActivity, { passive: true });
  window.removeEventListener("pointerdown", onHumanActivity, { passive: true });
  window.removeEventListener("click", onHumanActivity, { passive: true });
  window.removeEventListener("keydown", onHumanActivity, { passive: true });
}

function maybeFireHumanEngaged() {
  if (_engagedSent || safeSessionGet(ENGAGED_SESSION_KEY) === "1") {
    _engagedSent = true;
    detachEngageListeners();
    return;
  }
  if (!_hasInteracted || isTrackingSuppressed()) return;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;

  const elapsed = Date.now() - _mountTs;
  if (elapsed >= ENGAGE_MIN_STAY_MS) {
    _engagedSent = true;
    safeSessionSet(ENGAGED_SESSION_KEY, "1");
    detachEngageListeners();
    if (_engageTimer) {
      clearTimeout(_engageTimer);
      _engageTimer = null;
    }
    let tabSlot = "match";
    try {
      tabSlot = String(_getInitialTab?.() || "match");
    } catch (_) {}
    trackEvent("human_engaged", {
      slot: tabSlot,
      target: getViewportBucket(),
      dedupeMs: 60000,
    });
  } else if (!_engageTimer) {
    _engageTimer = setTimeout(() => {
      _engageTimer = null;
      maybeFireHumanEngaged();
    }, Math.max(80, ENGAGE_MIN_STAY_MS - elapsed + 20));
  }
}

function onHumanActivity() {
  _hasInteracted = true;
  maybeFireHumanEngaged();
}

/**
 * 初始化真实人类行为追踪器（仅执行一次）
 */
export function initAnalyticsTracker({ getInitialTab = null, notrackBadgeEl = null, onNoTrackRestored = null } = {}) {
  const urlRes = processNoTrackUrlParam();
  if (typeof getInitialTab === "function") {
    _getInitialTab = getInitialTab;
  }
  if (notrackBadgeEl) {
    syncNoTrackBadge(notrackBadgeEl, { onRestored: onNoTrackRestored });
  }

  if (_initialized) return urlRes;
  _initialized = true;
  _mountTs = Date.now();
  _engagedSent = safeSessionGet(ENGAGED_SESSION_KEY) === "1";

  if (!_engagedSent && typeof window !== "undefined") {
    window.addEventListener("scroll", onHumanActivity, { passive: true });
    window.addEventListener("wheel", onHumanActivity, { passive: true });
    window.addEventListener("pointerdown", onHumanActivity, { passive: true });
    window.addEventListener("click", onHumanActivity, { passive: true });
    window.addEventListener("keydown", onHumanActivity, { passive: true });
  }
  return urlRes;
}

/* ==================== 语义化业务埋点快捷函数 ==================== */

export function trackCitySelect(cityKey, source = "") {
  const cleanCity = cleanField(cityKey || "all", 40);
  if (!cleanCity) return false;
  return trackEvent("city_select", { slot: cleanCity, target: cleanField(source, 32), dedupeMs: 1200 });
}

export function trackTabSwitch(tabName) {
  const cleanTab = cleanField(tabName, 32);
  if (!cleanTab) return false;
  return trackEvent("tab_switch", { slot: cleanTab, target: "", dedupeMs: 800 });
}

export function trackCardOpen(cityKey, sourceName) {
  return trackEvent("card_open", {
    slot: cleanField(cityKey || "unknown", 32),
    target: cleanField(sourceName || "public", 60),
    dedupeMs: 1000,
  });
}

export function trackFilterApply(filterType, value = "") {
  const cleanType = cleanField(filterType, 40);
  if (!cleanType) return false;
  return trackEvent("filter_apply", {
    slot: cleanType,
    target: cleanField(value, 48),
    dedupeMs: 1200,
  });
}

export function trackChannelMapOpen(city) {
  return trackEvent("channel_map_open", {
    slot: cleanField(city || "unknown", 32),
    target: "",
    dedupeMs: 1800,
  });
}

export function trackOutboundClick(sourceName, cityKey = "") {
  return trackEvent("outbound_click", {
    slot: cleanField(sourceName || "external", 60),
    target: cleanField(cityKey || "", 32),
    dedupeMs: 1000,
  });
}

export function trackAiTrialClick(action) {
  return trackEvent("ai_trial_click", {
    slot: cleanField(action || "unknown", 32),
    target: "",
    dedupeMs: 600,
  });
}

export function trackAiTrialSuccess(action, cached = false) {
  return trackEvent("ai_trial_success", {
    slot: cleanField(action || "unknown", 32),
    target: cached ? "cached" : "fresh",
    dedupeMs: 600,
  });
}

export function trackAiTrialLimit(action, code = "") {
  return trackEvent("ai_trial_limit", {
    slot: cleanField(action || "unknown", 32),
    target: cleanField(code || "limit", 48),
    dedupeMs: 1000,
  });
}
