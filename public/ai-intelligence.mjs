// 寻缘雷达 MatchRadar V5.6 前端高端 AI 检索核心引擎模块 (ES Module · 零外部依赖)
// 涵盖四大核心能力：
//   Pillar ① 前端 SSO 补位与小城档案 AI 提纯
//   Pillar ② 全站一句话语义找人与 AI 重排（两段式：规则粗筛 → 语义精排）
//   Pillar ③ 单人 AI 深度背调与高情商破冰话术
//   Pillar ④ 多人 AI 横向对比决策（2–5 人 PK）
// 严格遵守：仅通过 clarvy-ai.mjs 调用访客本人本平台额度、区分 fast/deep 双槽、零 PII 泄露、严格 HTML 转义、优雅降级。

import {
  invokeClarvyPlatformModel,
  getAiEngineStatus,
  resolveModelForTier,
  estimateAiCallCost,
  formatModelDisplayName,
  extractJsonFromModelText,
  parseNaturalLanguageSearchLocal,
  isSameModelFamilyAlias,
  callGuestAiTrial,
  getCachedGuestTrialStatus,
} from "./clarvy-ai.mjs";
import {
  CURRENT_YEAR,
  EDU_LABELS,
  maskSensitiveText,
  isBlockedCommercialUrl,
} from "./engine.mjs";

/* ==================== 常量与缓存键 ==================== */
export const REFINED_CACHE_KEY = "mr_ai_refined_v1";
export const DOSSIER_CACHE_KEY = "mr_ai_dossier_v1";
export const COMPARE_CACHE_KEY = "mr_ai_compare_v1";
export const TRIAL_DOSSIER_CACHE_KEY = "mr_ai_trial_dossier_v1";

const REFINED_CACHE_MAX = 500;
const DOSSIER_CACHE_MAX = 120;
const COMPARE_CACHE_MAX = 40;
const TRIAL_DOSSIER_CACHE_MAX = 80;

const BLOCKED_PSEUDO_DOMAINS = [
  "zhenai.com",
  "jiayuan.com",
  "baihe.com",
  "marry5.com",
  "love21cn.com",
  "7799520.com",
  "izhenxin.com",
  "hongniang.com",
];

const _memStorage = new Map();

/* ==================== 基础安全工具（转义 / PII 脱敏 / LRU 缓存） ==================== */
export function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function maskPii(text) {
  if (text === null || text === undefined) return "";
  let s = maskSensitiveText(String(text));
  // 补充兜底：过滤遗漏的微信/手机号/QQ/邮箱变体
  s = s.replace(/(?<!\d)(1[3-9]\d)[\s-]?\d{4}[\s-]?\d{4}(?!\d)/g, "$1****$2");
  s = s.replace(/((?:微信|微|wx|vx|wechat|加v|加微)\s*[:：是为号]?\s*)([A-Za-z][A-Za-z0-9_-]{4,22})/gi, "$1[已脱敏]");
  s = s.replace(/((?:qq|扣扣|企鹅)\s*[:：是为号]?\s*)(\d{5,12})/gi, "$1[已脱敏]");
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[邮箱已脱敏]");
  return s.trim();
}

function cleanStr(val, maxLen = 200) {
  const s = maskPii(String(val ?? "").replace(/\s+/g, " ").trim());
  if (!s) return "";
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

function cleanStrList(arr, { maxItems = 6, maxLen = 60 } = {}) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    const s = cleanStr(item, maxLen);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function safeStorageGet(key) {
  try {
    if (typeof localStorage !== "undefined") {
      const v = localStorage.getItem(key);
      if (v !== null) return v;
    }
  } catch (_) {}
  return _memStorage.has(key) ? _memStorage.get(key) : null;
}

function safeStorageSet(key, val) {
  _memStorage.set(key, val);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(key, val);
    }
  } catch (_) {}
}

function safeStorageRemove(key) {
  _memStorage.delete(key);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(key);
    }
  } catch (_) {}
}

function loadLruStore(storageKey) {
  const raw = safeStorageGet(storageKey);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch (_) {}
  return {};
}

function saveLruStore(storageKey, store, maxEntries) {
  const entries = Object.entries(store || {}).filter(([, v]) => v && typeof v === "object");
  entries.sort((a, b) => (Number(b[1]?._ts) || 0) - (Number(a[1]?._ts) || 0));
  const trimmed = {};
  for (const [k, v] of entries.slice(0, maxEntries)) {
    trimmed[k] = v;
  }
  try {
    safeStorageSet(storageKey, JSON.stringify(trimmed));
  } catch (_) {}
  return trimmed;
}

function getLruItem(storageKey, key, maxEntries) {
  if (!key) return null;
  const store = loadLruStore(storageKey);
  const item = store[key];
  if (!item || typeof item !== "object") return null;
  item._ts = Date.now();
  saveLruStore(storageKey, store, maxEntries);
  return item;
}

function setLruItem(storageKey, key, value, maxEntries) {
  if (!key || !value || typeof value !== "object") return;
  const store = loadLruStore(storageKey);
  store[key] = { ...value, _ts: Date.now() };
  saveLruStore(storageKey, store, maxEntries);
}

function simpleHash(str) {
  let h = 2166136261;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function calcTotalTokens(usage) {
  if (!usage || typeof usage !== "object") return 0;
  const inp = Number(usage.input_tokens ?? usage.prompt_tokens ?? 0) || 0;
  const out = Number(usage.output_tokens ?? usage.completion_tokens ?? 0) || 0;
  const tot = Number(usage.total_tokens ?? 0) || 0;
  return Math.max(0, tot > 0 ? tot : inp + out);
}

function extractInvocationMeta(res) {
  if (!res || typeof res !== "object") {
    return {
      usage: null,
      tokens: 0,
      model: "",
      resolvedModel: "",
      requestedModel: "",
      fallbackUsed: false,
      fallbackReason: "",
      strictLocked: false,
      canRetryWithAuto: false,
      sameFamilyAlias: false,
      resolvedAlias: "",
      attemptedModels: [],
      lastError: "",
      status: 0,
      taskTier: "fast",
    };
  }
  const usage = res.usage && typeof res.usage === "object" ? res.usage : null;
  const resolvedModel = String(res.resolvedModel || res.model || "").trim();
  const attemptedRaw = Array.isArray(res.attemptedModels)
    ? res.attemptedModels
    : Array.isArray(res.attempted_models)
      ? res.attempted_models
      : [];
  const attemptedModels = attemptedRaw
    .map((m) => String(m ?? "").trim())
    .filter(Boolean);
  return {
    usage,
    tokens: calcTotalTokens(usage),
    model: resolvedModel,
    resolvedModel,
    requestedModel: String(res.requestedModel || res.requested_model || "").trim(),
    fallbackUsed: Boolean(res.fallbackUsed || res.fallback_used),
    fallbackReason: String(res.fallbackReason || res.fallback_reason || "").trim(),
    strictLocked: Boolean(res.strictLocked || res.strict_locked),
    canRetryWithAuto: Boolean(res.canRetryWithAuto || res.can_retry_with_auto),
    sameFamilyAlias: Boolean(res.sameFamilyAlias || res.same_family_alias),
    resolvedAlias: String(res.resolvedAlias || res.resolved_alias || "").trim(),
    attemptedModels,
    lastError: String(res.lastError || res.error || "").trim(),
    status: Number(res.status || 0) || 0,
    taskTier: res.taskTier === "deep" ? "deep" : "fast",
  };
}

function computeCachedModelMismatch(cachedModel) {
  const currentDeep = resolveModelForTier("deep");
  const cachedClean = String(cachedModel || "").trim();
  const mismatch = Boolean(
    currentDeep &&
      (!cachedClean ||
        cachedClean.toLowerCase() === "platform-auto" ||
        !isSameModelFamilyAlias(currentDeep, cachedClean))
  );
  return {
    cachedModelMismatch: mismatch,
    currentConfiguredModel: currentDeep,
  };
}

function formatModelTraceText({ model = "", requestedModel = "", fallbackUsed = false, fallbackReason = "", sameFamilyAlias = false } = {}) {
  const hitLabel = formatModelDisplayName(model || "");
  const req = String(requestedModel || "").trim();
  if (fallbackUsed && req) {
    const reasonTag = fallbackReason ? ` (${fallbackReason})` : "";
    return `请求 ${formatModelDisplayName(req)} → 命中 ${hitLabel}${reasonTag}`;
  }
  if (sameFamilyAlias && req) {
    return `${formatModelDisplayName(req)}（同族别名：${model}）`;
  }
  return hitLabel;
}

function buildErrorEnvelope(res, extra = {}) {
  const meta = extractInvocationMeta(res);
  const errMsg = String(res?.error || res?.reason || "AI 调用暂未成功，请稍后重试。").trim();
  const lastErr = String(res?.lastError || meta.lastError || errMsg).trim();
  return {
    ok: false,
    needsCopilot: Boolean(res?.needsCopilot),
    needsAuth: Boolean(res?.needsAuth || res?.authExpired),
    authExpired: Boolean(res?.authExpired || res?.status === 401),
    ...meta,
    model: "",
    resolvedModel: "",
    status: Number(res?.status || meta.status || 0) || 0,
    error: errMsg,
    lastError: lastErr,
    reason: String(res?.reason || errMsg).trim(),
    fallbackReason: String(res?.fallbackReason || meta.fallbackReason || "").trim(),
    attemptedModels: meta.attemptedModels,
    prompt: res?.prompt || "",
    rawRes: res || null,
    ...extra,
  };
}

function isSafePublicHttpUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || "").trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (!host || host === "localhost" || /^127\.|^10\.|^192\.168\.|^0\./.test(host)) return false;
    if (isBlockedCommercialUrl(u.href, "")) return false;
    if (BLOCKED_PSEUDO_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) return false;
    return true;
  } catch (_) {
    return false;
  }
}

function normalizeEduInfo(raw) {
  const s = String(raw || "").trim();
  if (!s || s === "未注明" || s === "未知") return { education: "", edu_level: 0 };
  if (/博士|PhD/i.test(s)) return { education: "博士", edu_level: 5 };
  if (/硕士|研究生|研一|研二|研三|MBA|EMBA/i.test(s)) return { education: "硕士", edu_level: 4 };
  if (/本科|一本|二本|985|211|双一流|学士|统招本/i.test(s)) return { education: "本科", edu_level: 3 };
  if (/大专|专科/i.test(s)) return { education: "大专", edu_level: 2 };
  if (/高中|中专|职高/i.test(s)) return { education: "高中及以下", edu_level: 1 };
  return { education: "", edu_level: 0 };
}

function isMissingField(val) {
  if (val === null || val === undefined) return true;
  const s = String(val).trim();
  return !s || s === "未注明" || s === "未知" || s === "暂无" || s === "-" || s === "null" || s === "undefined";
}

export function computeProfileSignature(userProfile = {}) {
  const p = userProfile && typeof userProfile === "object" ? userProfile : {};
  const keyObj = {
    g: p.my_gender || "",
    by: p.my_birth_year || "",
    h: p.my_height_cm || "",
    e: p.my_edu_level || "",
    c: p.my_city || "",
    inc: p.my_income_wan || "",
    hs: p.my_has_house ?? "",
    cr: p.my_has_car ?? "",
    tz: p.my_is_tizhi ?? "",
    m: p.my_marital || "",
    tg: p.target_gender || "",
    amin: p.pref_age_min || "",
    amax: p.pref_age_max || "",
    hmin: p.pref_height_min || "",
    hmax: p.pref_height_max || "",
    emin: p.pref_edu_min || "",
    pc: p.pref_city || "",
    pu: p.pref_only_unmarried ?? "",
    ph: p.pref_require_house ?? "",
    kw: p.pref_keywords || "",
  };
  return simpleHash(JSON.stringify(keyObj));
}

function buildCompactUserProfile(userProfile = {}) {
  const p = userProfile && typeof userProfile === "object" ? userProfile : {};
  const eduText = EDU_LABELS[Number(p.my_edu_level || 0)] || "未注明";
  const prefEduText = EDU_LABELS[Number(p.pref_edu_min || 0)] || "不限";
  return {
    my_gender: p.my_gender === "F" ? "女" : p.my_gender === "M" ? "男" : "未注明",
    my_birth_year: p.my_birth_year || null,
    my_age: p.my_birth_year ? CURRENT_YEAR - Number(p.my_birth_year) : null,
    my_height_cm: p.my_height_cm || null,
    my_education: eduText,
    my_city: cleanStr(p.my_city || "未注明", 24),
    my_income_wan: p.my_income_wan ?? null,
    my_has_house: Number(p.my_has_house) === 1 ? "有房" : "未注/无房",
    my_has_car: Number(p.my_has_car) === 1 ? "有车" : "未注/无车",
    my_is_tizhi: Number(p.my_is_tizhi) === 1 ? "体制内" : "市场化/未注",
    my_marital: cleanStr(p.my_marital || "未婚", 12),
    target_gender: p.target_gender === "F" ? "女" : p.target_gender === "M" ? "男" : "不限",
    pref_age: `${p.pref_age_min || 22}-${p.pref_age_max || 38}岁`,
    pref_height: `${p.pref_height_min || 155}-${p.pref_height_max || 185}cm`,
    pref_edu_min: prefEduText,
    pref_city: cleanStr(p.pref_city || "不限", 30),
    pref_only_unmarried: Number(p.pref_only_unmarried) === 1,
    pref_require_house: Number(p.pref_require_house) === 1,
    pref_keywords: cleanStr(p.pref_keywords || "", 80),
  };
}

function buildDetailedSafeCandidate(c = {}) {
  const age = c.age || (c.birth_year ? CURRENT_YEAR - Number(c.birth_year) : null);
  const refined = getRefinedProfile(c.fingerprint);
  return {
    fingerprint: String(c.fingerprint || ""),
    code_name: cleanStr(c.code_name || "嘉宾", 40),
    gender: c.gender === "F" ? "女" : c.gender === "M" ? "男" : "未注明",
    birth_year: c.birth_year || null,
    age,
    height_cm: c.height_cm || refined?.height_cm || null,
    education: cleanStr(c.education || refined?.education || "未注明", 20),
    city: cleanStr(c.city || "未注明", 24),
    hometown: cleanStr(c.hometown || "未注明", 24),
    occupation: cleanStr(c.occupation || refined?.occupation || "未注明", 40),
    is_tizhi: Number(c.is_tizhi) === 1,
    income_text: cleanStr(c.income_text || refined?.income_text || "未注明", 32),
    housing_car: cleanStr(c.housing_car || refined?.housing_car || "未注明", 32),
    marital_status: cleanStr(c.marital_status || "未注明", 16),
    self_intro: cleanStr(c.self_intro || "", 360),
    req_raw: cleanStr(c.req_raw || refined?.req_raw || "", 260),
    tags: cleanStr(c.tags || "", 120),
    ai_summary: cleanStr(c.ai_summary || refined?.ai_summary || "", 50),
    source_platform: cleanStr(c.source_platform || "", 40),
    source_tier: c.source_tier || c.risk?.source_tier || "",
    published_at: cleanStr(c.published_at || "", 20),
    mutual_score: c.match?.mutual_score ?? null,
    forward_score: c.match?.forward_score ?? null,
    reverse_score: c.match?.reverse_score ?? null,
    reverse_warnings: cleanStrList(c.match?.reverse_warnings || [], { maxItems: 4, maxLen: 50 }),
    risk_level: c.risk?.level || c.risk_level || "",
  };
}

function buildCompactCandidateLine(c = {}, maxChars = 85) {
  const g = c.gender === "F" ? "女" : c.gender === "M" ? "男" : "?";
  const yr = c.birth_year ? `${String(c.birth_year).slice(-2)}年` : c.age ? `${c.age}岁` : "";
  const h = c.height_cm ? `${c.height_cm}` : "";
  const edu = !isMissingField(c.education) ? String(c.education).slice(0, 4) : "";
  const loc = !isMissingField(c.city) ? String(c.city).slice(0, 6) : "";
  const occ = !isMissingField(c.occupation) ? cleanStr(c.occupation, 10) : "";
  const inc = !isMissingField(c.income_text) ? cleanStr(c.income_text, 8) : "";
  const hc = !isMissingField(c.housing_car) ? cleanStr(c.housing_car, 8) : "";
  const mar = !isMissingField(c.marital_status) ? String(c.marital_status).slice(0, 4) : "";
  const head = [cleanStr(c.code_name || "嘉宾", 12), `${g}${yr}${h}`, edu, loc, `${occ}${inc}`, hc, mar]
    .filter(Boolean)
    .join("|");
  const extraRaw = cleanStr(
    [c.ai_summary, c.self_intro, c.req_raw ? `求:${c.req_raw}` : "", c.tags].filter(Boolean).join(" "),
    80
  );
  const combined = extraRaw ? `${head}|${extraRaw}` : head;
  return combined.length > maxChars ? combined.slice(0, maxChars) : combined;
}

/* ==================== Pillar ①：前端 SSO 补位与小城档案 AI 提纯 ==================== */

/**
 * 1.1 前端 SSO 补位：城市区县拆解 + 公开本地社区线索规划（轻量槽 fast）
 */
export async function runFrontendColdStartAiPlan({ city, province = "", forceAuto = false } = {}) {
  const cleanCity = cleanStr(city, 24).replace(/市$/, "");
  const cleanProv = cleanStr(province, 24);
  if (!cleanCity) {
    return {
      ok: false,
      error: "请先提供需要冷启动探索的城市名。",
      counties: [],
      seed_urls: [],
      local_hints: [],
      tokens: 0,
      model: "",
      resolvedModel: "",
      fallbackUsed: false,
      usage: null,
      rawRes: null,
    };
  }

  const locLabel = cleanProv ? `${cleanProv}${cleanCity}市` : `${cleanCity}市`;
  const prompt = [
    `请为「寻缘雷达 MatchRadar」小城本地公开相亲源冷启动任务拆解「${locLabel}」的行政区县与真实公开社区线索。`,
    "严格要求：",
    "1. counties 列出该市下属的真实区、县、县级市（3~14个），每项含 name（全称如“平湖市”）、stem（简称如“平湖”）、pinyin（小写全拼无空格）、initials（拼音首字母）。",
    "2. seed_urls 仅列你确认真实存在且免登录可公开浏览的本地门户/地方社区/19楼分站/贴吧相亲版 URL（必须 https:// 或 http://），不确定则留空数组，严禁编造假网址！",
    "3. 严禁包含珍爱网(zhenai.com)、世纪佳缘(jiayuan.com)、百合网(baihe.com)等商业婚恋争议站。",
    "4. local_hints 给出 2~5 条适合检索当地真实公开相亲帖的本地社区名或搜索提示。",
    "",
    "严格只输出一个 JSON 对象（```json ... ```）：",
    '{"city":"' + cleanCity + '","counties":[{"name":"","stem":"","pinyin":"","initials":""}],"seed_urls":[],"local_hints":[]}',
  ].join("\n");

  const res = await invokeClarvyPlatformModel({
    prompt,
    system: "你是中国地市行政区划与公开本地生活社区规划专家，严格输出合法JSON，绝不编造不存在的URL。",
    expectedAction: "cold_start_plan",
    taskTier: "fast",
    maxTokens: 1200,
    forceAuto: Boolean(forceAuto),
  });

  if (!res || !res.ok) {
    return buildErrorEnvelope(res, {
      city: cleanCity,
      counties: [],
      seed_urls: [],
      local_hints: [],
    });
  }

  const parsed = res.parsed || extractJsonFromModelText(res.text);
  const rawCounties = Array.isArray(parsed?.counties) ? parsed.counties : Array.isArray(parsed) ? parsed : [];
  const counties = [];
  const seenCounty = new Set();
  for (const item of rawCounties) {
    let name = "";
    let stem = "";
    let pinyin = "";
    let initials = "";
    if (typeof item === "string") {
      name = cleanStr(item, 18);
    } else if (item && typeof item === "object") {
      name = cleanStr(item.name || item.county || item.label || "", 18);
      stem = cleanStr(item.stem || "", 14);
      pinyin = String(item.pinyin || item.py || "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
      initials = String(item.initials || item.abbr || "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
    }
    if (!name) continue;
    if (!stem) {
      const s = name.replace(/(?:自治县|市|区|县|旗)$/u, "").trim();
      stem = s.length >= 2 ? s : name;
    }
    if (seenCounty.has(stem)) continue;
    seenCounty.add(stem);
    counties.push({ name, stem, pinyin, initials });
    if (counties.length >= 16) break;
  }

  const rawUrls = Array.isArray(parsed?.seed_urls) ? parsed.seed_urls : [];
  const seed_urls = [];
  const seenUrl = new Set();
  for (const u of rawUrls) {
    const str = String(u || "").trim();
    if (!str || seenUrl.has(str) || !isSafePublicHttpUrl(str)) continue;
    seenUrl.add(str);
    seed_urls.push(str);
    if (seed_urls.length >= 10) break;
  }

  const local_hints = cleanStrList(parsed?.local_hints || parsed?.hints || [], {
    maxItems: 8,
    maxLen: 80,
  });

  const meta = extractInvocationMeta(res);
  return {
    ok: true,
    city: cleanCity,
    counties,
    seed_urls,
    local_hints,
    ...meta,
    rawRes: res,
  };
}

/**
 * 1.2 前端 SSO 补位：开放域 Tier-B 原始摘要批量 AI 提炼（轻量槽 fast，最多 10 条）
 */
export async function runFrontendSnippetAiExtract({ snippets = [], city = "", counties = [], forceAuto = false } = {}) {
  const cleanCity = cleanStr(city, 24).replace(/市$/, "");
  const batch = [];
  for (const raw of Array.isArray(snippets) ? snippets : []) {
    if (!raw || typeof raw !== "object") continue;
    const url = String(raw.url || raw.source_url || "").trim();
    if (url && !isSafePublicHttpUrl(url)) continue;
    const title = cleanStr(raw.title || "", 100);
    const snippet = cleanStr(raw.snippet || raw.summary || raw.text || "", 280);
    if (!title && !snippet) continue;
    batch.push({
      title,
      snippet,
      url,
      domain: cleanStr(raw.domain || "", 60),
      published_at: cleanStr(raw.published_at || "", 20),
    });
    if (batch.length >= 10) break;
  }

  if (!batch.length) {
    return {
      ok: true,
      candidates: [],
      tokens: 0,
      model: "",
      resolvedModel: "",
      fallbackUsed: false,
      usage: null,
      rawRes: null,
    };
  }

  const countyNames = (Array.isArray(counties) ? counties : [])
    .map((c) => (typeof c === "string" ? c : c?.name || c?.stem || ""))
    .filter(Boolean)
    .slice(0, 12);

  const itemsText = batch
    .map(
      (it, idx) =>
        `[${idx}] 标题：${it.title}\n摘要：${it.snippet}${it.published_at ? `\n日期：${it.published_at}` : ""}`
    )
    .join("\n---\n");

  const prompt = [
    `以下是「${cleanCity || "目标城市"}」${countyNames.length ? `（含下属区县：${countyNames.join("、")}）` : ""}公开搜索结果中的 ${batch.length} 条相亲/征婚摘要（已脱敏）。`,
    "请仅提取其中【真实个人征婚/相亲嘉宾】，直接跳过婚介广告、新闻资讯或无关帖子。",
    "严格红线：",
    "1. 严禁编造摘要中未出现的任何字段（未提及填 null 或 \"\"）。",
    "2. 严禁输出任何手机号、微信号、QQ号、邮箱或身份证号。",
    "3. 若一条摘要不含明确个人相亲信息请直接忽略。",
    "",
    "严格只输出 JSON 数组（```json [ ... ] ```），每项格式：",
    '[{"idx":0,"code_name":"嘉宾简称","gender":"F或M或U","birth_year":1995,"age":31,"height_cm":165,"education":"本科","district":"区县名","occupation":"","income_text":"","housing_car":"","marital_status":"未婚","self_intro":"脱敏精简自述","req_raw":"择偶要求摘要","tags":["标签1","标签2"]}]',
    "",
    "摘要列表：",
    itemsText,
  ].join("\n");

  const res = await invokeClarvyPlatformModel({
    prompt,
    system: "你是寻缘雷达批量摘要结构化提炼引擎，严格输出合法JSON数组，绝不编造字段，绝不输出任何联系方式。",
    expectedAction: "snippet_extract",
    taskTier: "fast",
    maxTokens: 1800,
    forceAuto: Boolean(forceAuto),
  });

  if (!res || !res.ok) {
    return buildErrorEnvelope(res, { candidates: [] });
  }

  const parsed = res.parsed || extractJsonFromModelText(res.text);
  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.candidates)
      ? parsed.candidates
      : Array.isArray(parsed?.items)
        ? parsed.items
        : [];

  const candidates = [];
  const seenFp = new Set();
  const nowStr = new Date().toISOString().slice(0, 16).replace("T", " ");

  for (let i = 0; i < rawList.length; i++) {
    const row = rawList[i];
    if (!row || typeof row !== "object") continue;
    const idx = Number(row.idx);
    const src = Number.isInteger(idx) && idx >= 0 && idx < batch.length ? batch[idx] : batch[Math.min(i, batch.length - 1)];
    if (src?.url && !isSafePublicHttpUrl(src.url)) continue;

    const gRaw = String(row.gender || "U").trim().toUpperCase();
    const gender = gRaw === "F" || gRaw === "女" ? "F" : gRaw === "M" || gRaw === "男" ? "M" : "U";

    let birthYear = Number(row.birth_year);
    if (!Number.isFinite(birthYear) || birthYear < 1960 || birthYear > 2008) birthYear = null;
    else birthYear = Math.round(birthYear);

    let age = Number(row.age);
    if (!Number.isFinite(age) || age < 18 || age > 65) {
      age = birthYear ? CURRENT_YEAR - birthYear : null;
    } else {
      age = Math.round(age);
      if (!birthYear) birthYear = CURRENT_YEAR - age;
    }

    let heightCm = Number(row.height_cm);
    if (!Number.isFinite(heightCm) || heightCm < 140 || heightCm > 215) heightCm = null;
    else heightCm = Math.round(heightCm);

    const eduInfo = normalizeEduInfo(row.education || row.edu_label || "");
    const occ = cleanStr(row.occupation || "", 40);
    const incText = cleanStr(row.income_text || row.income_label || "", 32);
    const hc = cleanStr(row.housing_car || "", 32);
    const marital = cleanStr(row.marital_status || "", 16) || "未注明";
    const district = cleanStr(row.district || row.hometown || "", 20);
    const selfIntro = cleanStr(row.self_intro || src?.snippet || "", 320);
    const reqRaw = cleanStr(row.req_raw || row.mate_req || "", 200);

    // 过滤全空低质量项
    const signalCount = [gender !== "U", Boolean(birthYear), Boolean(heightCm), Boolean(eduInfo.education), Boolean(occ), Boolean(selfIntro.length >= 12)].filter(Boolean).length;
    if (signalCount < 2) continue;

    const baseCode = cleanStr(row.code_name || row.nickname || "", 24) || `${cleanCity || "本地"}${birthYear ? String(birthYear).slice(-2) : ""}${gender === "F" ? "女" : gender === "M" ? "男" : "嘉宾"}`;
    const codeName = cleanCity && !baseCode.includes(cleanCity) ? `${cleanCity}·${baseCode}` : baseCode;
    const fp = `fe_ai_${simpleHash(`${src?.url || ""}|${codeName}|${gender}|${birthYear || ""}|${heightCm || ""}|${selfIntro.slice(0, 28)}`)}`;
    if (seenFp.has(fp)) continue;
    seenFp.add(fp);

    const tagsArr = cleanStrList(Array.isArray(row.tags) ? row.tags : [], { maxItems: 5, maxLen: 16 });
    if (district && !tagsArr.includes(district)) tagsArr.unshift(district);
    if (!tagsArr.includes("AI摘要提纯")) tagsArr.push("AI摘要提纯");

    candidates.push({
      fingerprint: fp,
      code_name: codeName,
      gender,
      birth_year: birthYear,
      age,
      height_cm: heightCm,
      education: eduInfo.education || "未注明",
      edu_level: eduInfo.edu_level,
      city: cleanCity || district || "未注明",
      hometown: district || cleanCity || "未注明",
      occupation: occ || "未注明",
      is_tizhi: /公务员|事业编|在编|国企|央企|公办|三甲|高校|教师|医生/.test(occ) ? 1 : 0,
      income_text: incText || "未注明",
      housing_car: hc || "未注明",
      has_house: /有房|购房|自建房|全款房/.test(hc) && !/无房|没房/.test(hc) ? 1 : null,
      has_car: /有车|购车|代步车/.test(hc) && !/无车|没车/.test(hc) ? 1 : null,
      marital_status: marital,
      self_intro: selfIntro,
      req_raw: reqRaw,
      tags: tagsArr.join(","),
      source_platform: src?.domain ? `公开摘要·${src.domain}` : "前端AI摘要提炼",
      source_title: src?.title || `${cleanCity}公开相亲线索`,
      source_url: src?.url || "",
      source_tier: "tier_2",
      published_at: src?.published_at || "",
      fetched_at: nowStr,
      ai_extracted: true,
    });
  }

  const meta = extractInvocationMeta(res);
  return {
    ok: true,
    candidates,
    ...meta,
    rawRes: res,
  };
}

/**
 * 1.3 档案 AI 提纯缓存读写与叠加
 */
export function loadRefinedProfilesMap() {
  return loadLruStore(REFINED_CACHE_KEY);
}

export function getRefinedProfile(fp) {
  if (!fp) return null;
  return getLruItem(REFINED_CACHE_KEY, String(fp), REFINED_CACHE_MAX);
}

export function clearRefinedCache() {
  safeStorageRemove(REFINED_CACHE_KEY);
}

export function applyRefinedOverlay(candidate) {
  if (!candidate || typeof candidate !== "object") return candidate;
  const fp = String(candidate.fingerprint || "").trim();
  if (!fp) return candidate;
  const store = loadLruStore(REFINED_CACHE_KEY);
  const refined = store[fp];
  if (!refined || typeof refined !== "object") return candidate;

  const out = { ...candidate };
  out.ai_refined = true;
  if (refined.ai_summary) out.ai_summary = refined.ai_summary;
  if (Array.isArray(refined.ai_tags) && refined.ai_tags.length) {
    out.ai_tags = [...refined.ai_tags];
    const existingTags = String(out.tags || "")
      .split(/[,，、\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const mergedTags = [...existingTags];
    for (const t of refined.ai_tags) {
      if (!mergedTags.includes(t)) mergedTags.push(t);
    }
    out.tags = mergedTags.slice(0, 12).join(",");
  }
  if (Array.isArray(refined.ai_highlights)) out.ai_highlights = [...refined.ai_highlights];
  if (Array.isArray(refined.ai_red_flags)) out.ai_red_flags = [...refined.ai_red_flags];
  if (refined.model) out.ai_refined_model = refined.model;
  if (refined.refined_at) out.ai_refined_at = refined.refined_at;

  // 仅安全补缺，绝不覆盖已有有效结构化字段
  if (!out.height_cm && refined.height_cm) out.height_cm = Number(refined.height_cm);
  if (isMissingField(out.education) && refined.education) {
    const info = normalizeEduInfo(refined.education);
    if (info.education) {
      out.education = info.education;
      out.edu_level = Math.max(Number(out.edu_level || 0), info.edu_level);
    }
  }
  if (isMissingField(out.occupation) && refined.occupation) {
    out.occupation = refined.occupation;
    if (/公务员|事业编|在编|国企|央企|公办|三甲|高校|教师|医生/.test(refined.occupation)) {
      out.is_tizhi = 1;
    }
  }
  if (isMissingField(out.income_text) && refined.income_text) {
    out.income_text = refined.income_text;
  }
  if (isMissingField(out.housing_car) && refined.housing_car) {
    out.housing_car = refined.housing_car;
    if (/有房|购房/.test(refined.housing_car) && !/无房|没房/.test(refined.housing_car)) out.has_house = 1;
    if (/有车|购车/.test(refined.housing_car) && !/无车|没车/.test(refined.housing_car)) out.has_car = 1;
  }
  if (isMissingField(out.req_raw) && refined.req_raw) {
    out.req_raw = refined.req_raw;
  }

  return out;
}

export function estimateRefineProfilesCost(count = 12) {
  const n = Math.max(1, Math.min(12, Math.round(Number(count) || 12)));
  return {
    count: n,
    ...estimateAiCallCost({
      promptChars: 520 + n * 240,
      maxOutputTokens: Math.min(2200, 260 + n * 145),
      taskTier: "fast",
    }),
  };
}

function scoreRefineNeed(c) {
  let score = 0;
  if (!c.height_cm) score += 2;
  if (isMissingField(c.education)) score += 2;
  if (isMissingField(c.occupation)) score += 2;
  if (isMissingField(c.income_text)) score += 1.5;
  if (isMissingField(c.housing_car)) score += 1.5;
  const introLen = String(c.self_intro || c.raw_masked || "").length;
  if (introLen >= 80) score += 2.5;
  else if (introLen >= 30) score += 1.2;
  if (!c.ai_summary) score += 1;
  return score;
}

/**
 * 1.4 批量 AI 提纯小城/杂乱候选人档案（轻量槽 fast，持久化到 mr_ai_refined_v1）
 */
export async function refineCandidatesWithAi(candidates = [], { city = "", maxBatch = 12, force = false, forceAuto = false } = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  const limit = Math.max(1, Math.min(12, Number(maxBatch) || 12));
  const cachedMap = loadLruStore(REFINED_CACHE_KEY);

  const eligible = list
    .filter((c) => c && typeof c === "object" && String(c.fingerprint || "").trim())
    .filter((c) => force || !cachedMap[String(c.fingerprint)])
    .sort((a, b) => scoreRefineNeed(b) - scoreRefineNeed(a))
    .slice(0, limit);

  if (!eligible.length) {
    return {
      ok: true,
      items: [],
      alreadyRefined: true,
      tokens: 0,
      model: "",
      resolvedModel: "",
      fallbackUsed: false,
      usage: null,
      rawRes: null,
    };
  }

  const packed = eligible.map((c, idx) => ({
    idx,
    fp: String(c.fingerprint),
    code: cleanStr(c.code_name || "嘉宾", 28),
    g: c.gender || "U",
    by: c.birth_year || null,
    h: c.height_cm || null,
    edu: isMissingField(c.education) ? "" : cleanStr(c.education, 16),
    city: cleanStr(c.city || city || "", 18),
    occ: isMissingField(c.occupation) ? "" : cleanStr(c.occupation, 28),
    inc: isMissingField(c.income_text) ? "" : cleanStr(c.income_text, 22),
    hc: isMissingField(c.housing_car) ? "" : cleanStr(c.housing_car, 22),
    mar: cleanStr(c.marital_status || "", 12),
    intro: cleanStr(c.self_intro || c.raw_masked || "", 240),
    req: cleanStr(c.req_raw || "", 140),
  }));

  const prompt = [
    `你是「寻缘雷达 MatchRadar V5.6」档案精炼引擎。请批量提纯以下 ${packed.length} 位公开相亲候选人档案（已脱敏）。`,
    "严格要求：",
    "1. 严禁编造原文中不存在的事实！仅当 intro/req 明确提到身高/学历/职业/收入/房车时才填入对应补缺字段，否则填 null 或 \"\"。",
    "2. 严禁输出任何手机号、微信号、QQ号、邮箱或真实姓名。",
    "3. 每人输出：",
    "   - idx：原序号（必须准确对应）",
    "   - ai_summary：≤36字核心亮点总结（客观精炼，读完即懂此人最大特点）",
    "   - ai_tags：2~4个提纯标签数组（如 情绪稳定 / 体制内 / 爱运动 / 重三观 / 有房有车 / 家庭和睦）",
    "   - ai_highlights：2条核心亮点短句数组",
    "   - ai_red_flags：0~2条需核实点或隐性门槛数组（如“未提工作性质”“明确要求同城有房”，无则空数组）",
    "   - 可安全补缺字段：height_cm(数字或null), education, occupation, income_text, housing_car, req_raw",
    "",
    "严格只输出 JSON 数组（```json [ ... ] ```）：",
    JSON.stringify(packed),
  ].join("\n");

  const res = await invokeClarvyPlatformModel({
    prompt,
    system: "你是严谨客观的相亲档案结构化提纯引擎，严格输出合法JSON数组，绝不编造信息，绝不输出任何PII。",
    expectedAction: "refine_profiles",
    taskTier: "fast",
    maxTokens: 2200,
    forceAuto: Boolean(forceAuto),
  });

  if (!res || !res.ok) {
    return buildErrorEnvelope(res, { items: [] });
  }

  const parsed = res.parsed || extractJsonFromModelText(res.text);
  if (!parsed) {
    return buildErrorEnvelope(
      {
        ...res,
        fallbackReason: res.fallbackReason || "invalid_json",
        error: "AI 档案提纯返回内容未能解析为合法 JSON，请重试或切换平台自动调度。",
      },
      { items: [] }
    );
  }
  const rawArr = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.items)
      ? parsed.items
      : Array.isArray(parsed?.refined_items)
        ? parsed.refined_items
        : [];

  const meta = extractInvocationMeta(res);
  const refinedAt = new Date().toISOString();
  const byFp = new Map(eligible.map((c) => [String(c.fingerprint), c]));
  const items = [];
  const store = loadLruStore(REFINED_CACHE_KEY);

  for (const row of rawArr) {
    if (!row || typeof row !== "object") continue;
    const idx = Number(row.idx);
    let targetCand = null;
    if (Number.isInteger(idx) && idx >= 0 && idx < eligible.length) {
      targetCand = eligible[idx];
    } else if (row.fingerprint && byFp.has(String(row.fingerprint))) {
      targetCand = byFp.get(String(row.fingerprint));
    } else if (row.fp && byFp.has(String(row.fp))) {
      targetCand = byFp.get(String(row.fp));
    }
    if (!targetCand) continue;

    const fp = String(targetCand.fingerprint);
    const ai_summary = cleanStr(row.ai_summary || row.summary || "", 40);
    const ai_tags = cleanStrList(row.ai_tags || row.tags || [], { maxItems: 4, maxLen: 14 });
    const ai_highlights = cleanStrList(row.ai_highlights || row.highlights || [], { maxItems: 2, maxLen: 48 });
    const ai_red_flags = cleanStrList(row.ai_red_flags || row.red_flags || [], { maxItems: 2, maxLen: 48 });

    let height_cm = Number(row.height_cm);
    if (!Number.isFinite(height_cm) || height_cm < 140 || height_cm > 215) height_cm = null;
    else height_cm = Math.round(height_cm);

    const eduNorm = normalizeEduInfo(row.education || "");
    const education = eduNorm.education || "";
    const occupation = isMissingField(row.occupation) ? "" : cleanStr(row.occupation, 36);
    const income_text = isMissingField(row.income_text) ? "" : cleanStr(row.income_text, 28);
    const housing_car = isMissingField(row.housing_car) ? "" : cleanStr(row.housing_car, 28);
    const req_raw = isMissingField(row.req_raw) ? "" : cleanStr(row.req_raw, 180);

    if (!ai_summary && !ai_tags.length && !ai_highlights.length) continue;

    const item = {
      fingerprint: fp,
      ai_summary,
      ai_tags,
      ai_highlights,
      ai_red_flags,
      height_cm: targetCand.height_cm ? null : height_cm,
      education: isMissingField(targetCand.education) ? education : "",
      occupation: isMissingField(targetCand.occupation) ? occupation : "",
      income_text: isMissingField(targetCand.income_text) ? income_text : "",
      housing_car: isMissingField(targetCand.housing_car) ? housing_car : "",
      req_raw: isMissingField(targetCand.req_raw) ? req_raw : "",
    };

    items.push(item);
    store[fp] = {
      ...item,
      model: meta.resolvedModel || "platform-auto",
      refined_at: refinedAt,
      _ts: Date.now(),
    };
  }

  saveLruStore(REFINED_CACHE_KEY, store, REFINED_CACHE_MAX);

  return {
    ok: true,
    items,
    ...meta,
    rawRes: res,
  };
}

/* ==================== Pillar ②：全站一句话语义找人与 AI 重排 ==================== */

const LOCAL_SOFT_PREF_LEXICON = [
  {
    label: "体制内/工作稳定",
    queryRe: /体制内|公务员|事业编|教师|医生|高校|国企|央企|在编|工作稳定|稳定优先|铁饭碗/,
    matchRe: /体制内|公务员|事业编|在编|国企|央企|公办|教师|老师|医生|医院|三甲|高校|研究所|银行|电网|烟草|稳定/,
    checkFn: (c) => Number(c.is_tizhi) === 1,
  },
  {
    label: "情绪稳定/性格温和",
    queryRe: /情绪稳定|性格温和|温和|温柔|脾气好|不冷战|好沟通|体贴|善解人意|儒雅|随和|温柔体贴|温柔贤惠/,
    matchRe: /情绪稳定|温和|温柔|脾气好|随和|善良|开朗|好沟通|体贴|耐心|细腻|善解人意|平和|温暖|乐观|真诚/,
  },
  {
    label: "不抽烟/自律健康",
    queryRe: /不抽烟|不吸烟|禁烟|无烟|少酒|不酗酒|作息规律|自律|健康生活/,
    matchRe: /不抽烟|不吸烟|无不良嗜好|不烟不酒|自律|作息规律|健康|早睡|健身/,
  },
  {
    label: "热爱运动/户外",
    queryRe: /运动|健身|跑步|羽毛球|网球|登山|徒步|户外|骑行|游泳|滑雪|瑜伽|打球|爬山/,
    matchRe: /运动|健身|跑步|马拉松|羽毛球|网球|篮球|乒乓|登山|徒步|户外|露营|骑行|游泳|滑雪|瑜伽|普拉提|爬山/,
  },
  {
    label: "爱旅行/懂生活",
    queryRe: /旅游|旅行|自驾|探店|摄影|美食|做饭|厨艺|咖啡|懂生活|生活情调/,
    matchRe: /旅游|旅行|自驾|探店|摄影|美食|做饭|厨艺|烘焙|咖啡|看展|生活气息|小确幸/,
  },
  {
    label: "爱阅读/重精神共鸣",
    queryRe: /读书|阅读|看书|电影|音乐|艺术|三观|聊得来|精神共鸣|有共同语言|文艺|知性/,
    matchRe: /读书|阅读|看书|电影|音乐|乐器|绘画|书法|三观|精神|共鸣|知性|文艺|思考|学习/,
  },
  {
    label: "爱宠物/有爱心",
    queryRe: /猫|狗|宠物|小动物|有爱心/,
    matchRe: /养猫|养狗|撸猫|宠物|小猫|小狗|猫咪|狗狗|爱心/,
  },
  {
    label: "家庭和睦/负担轻",
    queryRe: /独生|家庭和睦|原生家庭|开明|负担轻|无负担|父母退休|有退休金|家庭简单/,
    matchRe: /独生|家庭和睦|父母开明|退休金|医保|无负担|家庭简单|氛围好|幸福家庭/,
  },
  {
    label: "顾家真诚/奔着结婚",
    queryRe: /顾家|奔着结婚|认真|踏实|真诚|靠谱|上进|责任心|长久|过日子/,
    matchRe: /顾家|结婚|认真|踏实|真诚|靠谱|上进|责任心|专一|孝顺|过日子/,
  },
  {
    label: "名校高学历/优质职业",
    queryRe: /985|211|海归|名校|硕博|科研|互联网|金融|大厂|高薪|上进/,
    matchRe: /985|211|双一流|海归|留学|硕士|博士|算法|研发|大厂|互联网|金融|投行|律师|科研|高薪/,
    checkFn: (c) => Number(c.edu_level || 0) >= 4,
  },
  {
    label: "同城定居/长期发展",
    queryRe: /同城|定居|扎根|本地|长期发展|安家|就近/,
    matchRe: /定居|扎根|安家|本地|土著|已购房|有房|常驻/,
  },
  {
    label: "注重形象/爱干净",
    queryRe: /颜值|气质|清秀|爱干净|身材管理|显年轻|匀称|顺眼|阳光/,
    matchRe: /气质|清秀|爱干净|清爽|阳光|身材|匀称|显年轻|仪态|大方/,
  },
];

const LOCAL_DEALBREAKER_LEXICON = [
  {
    label: "抽烟/不良嗜好",
    queryRe: /不抽烟|拒绝抽烟|不吸烟|禁烟|讨厌抽烟|不能抽烟|无烟|不酗酒/,
    hitRe: /抽烟|吸烟|烟瘾|老烟民|爱喝酒|酗酒/,
  },
  {
    label: "异地恋",
    queryRe: /不异地|拒绝异地|不能异地|不要异地|不接受异地|最好同城|仅限同城/,
    hitRe: /常驻国外|长期出差|异地|海外工作/,
  },
  {
    label: "离异有孩/婚史",
    queryRe: /不接受离异|拒绝离异|不要离异|无婚史|仅未婚|不带娃|不要有孩/,
    hitRe: /离异|带娃|有孩|短婚|丧偶/,
    checkFn: (c) => /离异|丧偶/.test(String(c.marital_status || "")),
  },
  {
    label: "大男子主义/情绪化",
    queryRe: /大男子主义|妈宝|控制欲|冷暴力|情绪化|脾气差|暴躁|大女子主义/,
    hitRe: /脾气急|比较强势|大男子|颜控严重/,
  },
  {
    label: "丁克/不婚倾向",
    queryRe: /不要丁克|不接受丁克|非诚勿扰|不接受不婚|要孩子/,
    hitRe: /丁克|不婚|不打算要孩子|只谈恋爱/,
  },
  {
    label: "高额彩礼/经济负担重",
    queryRe: /高额彩礼|扶弟魔|负债|网贷|啃老/,
    hitRe: /负债|高彩礼|帮衬弟弟/,
  },
];

function extractLocalSemanticSignals(queryText) {
  const q = String(queryText || "").trim();
  const soft_preferences = [];
  const dealbreakers = [];

  for (const entry of LOCAL_SOFT_PREF_LEXICON) {
    if (entry.queryRe.test(q) && !soft_preferences.includes(entry.label)) {
      soft_preferences.push(entry.label);
      if (soft_preferences.length >= 6) break;
    }
  }
  for (const entry of LOCAL_DEALBREAKER_LEXICON) {
    if (entry.queryRe.test(q) && !dealbreakers.includes(entry.label)) {
      dealbreakers.push(entry.label);
      if (dealbreakers.length >= 4) break;
    }
  }
  return { soft_preferences, dealbreakers };
}

function buildHardFiltersView(profilePatch = {}, retrieveFilters = {}) {
  const citiesArr = String(retrieveFilters.r_cities || "")
    .split(/[\s,，、]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    city: citiesArr[0] || profilePatch.my_city || "",
    cities: citiesArr,
    gender: retrieveFilters.r_gender || profilePatch.target_gender || "",
    age_min: retrieveFilters.r_age_min ?? null,
    age_max: retrieveFilters.r_age_max ?? null,
    height_min: retrieveFilters.r_h_min ?? null,
    height_max: retrieveFilters.r_h_max ?? null,
    edu_min: retrieveFilters.r_edu_min ?? null,
    marital: retrieveFilters.r_marital || "",
    housing: retrieveFilters.r_house || "",
    tizhi: retrieveFilters.r_tizhi || "",
    mutual_only: Boolean(retrieveFilters.r_zero_warn),
    profile: { ...profilePatch },
    filter: { ...retrieveFilters },
  };
}

function buildIntentSummaryLocal(hardFilters, softPrefs, dealbreakers) {
  const parts = [];
  if (hardFilters.cities?.length) parts.push(`地区「${hardFilters.cities.slice(0, 3).join("/")}」`);
  if (hardFilters.gender === "F") parts.push("女嘉宾");
  else if (hardFilters.gender === "M") parts.push("男嘉宾");
  if (hardFilters.age_min || hardFilters.age_max) {
    parts.push(`${hardFilters.age_min || 20}-${hardFilters.age_max || 40}岁`);
  }
  if (hardFilters.edu_min) parts.push(`${EDU_LABELS[Number(hardFilters.edu_min)] || ""}及以上`);
  if (hardFilters.height_min) parts.push(`${hardFilters.height_min}cm+`);
  if (hardFilters.housing === "1") parts.push("有房");
  if (hardFilters.marital) parts.push(hardFilters.marital);
  if (hardFilters.mutual_only) parts.push("零反向预警");

  const softText = softPrefs.length ? `，重点偏好：${softPrefs.slice(0, 4).join("、")}` : "";
  const dbText = dealbreakers.length ? `，避雷：${dealbreakers.slice(0, 3).join("、")}` : "";
  if (!parts.length && !softPrefs.length && !dealbreakers.length) {
    return "已解析您的找人描述，将综合全库资料为您排序推荐";
  }
  return `为您锁定${parts.length ? parts.join(" · ") : "全库候选人"}${softText}${dbText}`;
}

/**
 * 2.1 全站一句话语义意图拆解（支持 AI 槽 + 本地高精度婚恋词典降级）
 */
export async function parseSemanticSearchIntent(queryText, userProfile = {}, { useAi = true, forceAuto = false } = {}) {
  const q = maskPii(String(queryText || "").trim());
  if (!q) {
    return {
      ok: false,
      mode: "local",
      error: "请输入您想寻找的对象描述。",
      hard_filters: buildHardFiltersView({}, {}),
      profile_patch: {},
      retrieve_filters: {},
      soft_preferences: [],
      dealbreakers: [],
      intent_summary: "",
      summary: "",
      tokens: 0,
      model: "",
      resolvedModel: "",
      fallbackUsed: false,
      usage: null,
      rawRes: null,
    };
  }

  const localBase = parseNaturalLanguageSearchLocal(q, userProfile) || {
    action: "apply_search",
    profile_patch: {},
    retrieve_filters: {},
    summary: "",
  };
  const localSignals = extractLocalSemanticSignals(q);

  // 软性词汇不强塞进 r_inc，避免第一步硬筛把优秀候选人过滤掉，改由第二步语义精排打分
  const localRetrieve = { ...(localBase.retrieve_filters || {}) };
  if (localRetrieve.r_inc && localSignals.soft_preferences.length > 0) {
    const softTokens = new Set(["温柔", "温和", "情绪稳定", "运动", "羽毛球", "旅游", "猫", "读书"]);
    const kept = String(localRetrieve.r_inc)
      .split(/\s+/)
      .filter((w) => w && !softTokens.has(w));
    if (kept.length) localRetrieve.r_inc = kept.join(" ");
    else delete localRetrieve.r_inc;
  }
  // “体制内优先”是软偏好，不要一刀切硬过滤掉非体制内
  if (/优先|更好|最好/.test(q) && /体制内|公务员|事业编|教师|医生/.test(q) && localRetrieve.r_tizhi === "1") {
    delete localRetrieve.r_tizhi;
  }

  const localProfilePatch = { ...(localBase.profile_patch || {}) };
  const localHard = buildHardFiltersView(localProfilePatch, localRetrieve);
  const localSummary = buildIntentSummaryLocal(localHard, localSignals.soft_preferences, localSignals.dealbreakers);

  const aiReady = Boolean(useAi && getAiEngineStatus().ready);
  if (!aiReady) {
    return {
      ok: true,
      mode: "local",
      action: "apply_search",
      query: q,
      hard_filters: localHard,
      profile_patch: localProfilePatch,
      retrieve_filters: localRetrieve,
      soft_preferences: localSignals.soft_preferences,
      dealbreakers: localSignals.dealbreakers,
      intent_summary: localSummary,
      summary: localSummary,
      tokens: 0,
      model: "",
      resolvedModel: "",
      fallbackUsed: false,
      usage: null,
      rawRes: null,
    };
  }

  const prompt = [
    "你是「寻缘雷达 MatchRadar V5.6」两段式语义找人意图解析器。",
    `当前年份：${CURRENT_YEAR}年。用户画像参考：${JSON.stringify(buildCompactUserProfile(userProfile))}`,
    `用户输入：${q}`,
    "",
    "请将用户的一句话拆解为：",
    "1. profile_patch：若用户提到了自身条件则提取（my_gender, my_birth_year, my_height_cm, my_edu_level, my_city, my_has_house, my_is_tizhi, target_gender），未提及省略。",
    "2. retrieve_filters：第一步【硬条件粗筛】，仅放明确的硬门槛（r_gender, r_age_min, r_age_max, r_h_min, r_h_max, r_edu_min, r_cities(空格分隔), r_tizhi(仅明确要求必须体制内才填\"1\"，若说“优先”则放进 soft_preferences), r_house(仅明确要求必须有房才填\"1\"), r_marital, r_zero_warn）。切忌把性格/爱好等软需求塞进 r_inc 导致 0 命中！",
    "3. soft_preferences：最多6个软性语义偏好短标签（如“性格温和/情绪稳定”、“体制内优先”、“热爱户外运动”、“不抽烟自律”、“同城长期定居”）。",
    "4. dealbreakers：最多4个明确排雷条件（如“抽烟”、“异地恋”、“离异有孩”、“大男子主义”）。",
    "5. intent_summary：一句自然温暖的确认语（≤48字），告诉用户 AI 听懂了什么。",
    "",
    "严格只输出一个合法 JSON 对象（```json ... ```）：",
    '{"action":"apply_search","intent_summary":"","profile_patch":{},"retrieve_filters":{},"soft_preferences":[],"dealbreakers":[]}',
  ].join("\n");

  const res = await invokeClarvyPlatformModel({
    prompt,
    system: "你是寻缘雷达婚恋语义理解引擎，严格区分硬门槛与软偏好，只输出合法JSON。",
    expectedAction: "semantic_search_intent",
    taskTier: "fast",
    maxTokens: 900,
    forceAuto: Boolean(forceAuto),
  });

  if (!res || !res.ok) {
    if (res?.authExpired || res?.status === 401) {
      return buildErrorEnvelope(res, {
        mode: "local",
        action: "apply_search",
        query: q,
        hard_filters: localHard,
        profile_patch: localProfilePatch,
        retrieve_filters: localRetrieve,
        soft_preferences: localSignals.soft_preferences,
        dealbreakers: localSignals.dealbreakers,
        intent_summary: localSummary,
        summary: localSummary,
      });
    }
    // 非鉴权失败时优雅降级为本地解析，不阻断用户找人
    const errMeta = extractInvocationMeta(res);
    return {
      ...errMeta,
      ok: true,
      mode: "local",
      degradedFromAi: true,
      model: "",
      resolvedModel: "",
      fallbackReason: res?.error || res?.fallbackReason || res?.reason || "AI 暂未响应，已使用本地高精度词典解析",
      lastError: res?.lastError || res?.error || "",
      action: "apply_search",
      query: q,
      hard_filters: localHard,
      profile_patch: localProfilePatch,
      retrieve_filters: localRetrieve,
      soft_preferences: localSignals.soft_preferences,
      dealbreakers: localSignals.dealbreakers,
      intent_summary: localSummary,
      summary: localSummary,
      rawRes: res || null,
    };
  }

  const parsed = res.parsed || extractJsonFromModelText(res.text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    const parseMeta = extractInvocationMeta(res);
    return {
      ...parseMeta,
      ok: true,
      mode: "local",
      degradedFromAi: true,
      fallbackReason: "AI 返回格式异常，已使用本地语义解析",
      lastError: "AI 返回格式异常，未能解析为合法 JSON",
      action: "apply_search",
      query: q,
      hard_filters: localHard,
      profile_patch: localProfilePatch,
      retrieve_filters: localRetrieve,
      soft_preferences: localSignals.soft_preferences,
      dealbreakers: localSignals.dealbreakers,
      intent_summary: localSummary,
      summary: localSummary,
      rawRes: res,
    };
  }

  const mergedProfile = { ...localProfilePatch, ...(parsed.profile_patch || {}) };
  const mergedRetrieve = { ...localRetrieve, ...(parsed.retrieve_filters || {}) };
  // 清理空值字段
  for (const k of Object.keys(mergedRetrieve)) {
    if (mergedRetrieve[k] === "" || mergedRetrieve[k] === null || mergedRetrieve[k] === undefined) {
      delete mergedRetrieve[k];
    }
  }
  const soft_preferences = cleanStrList(
    [...(Array.isArray(parsed.soft_preferences) ? parsed.soft_preferences : []), ...localSignals.soft_preferences],
    { maxItems: 6, maxLen: 24 }
  );
  const dealbreakers = cleanStrList(
    [...(Array.isArray(parsed.dealbreakers) ? parsed.dealbreakers : []), ...localSignals.dealbreakers],
    { maxItems: 4, maxLen: 24 }
  );
  const hard_filters = buildHardFiltersView(mergedProfile, mergedRetrieve);
  const intent_summary = cleanStr(parsed.intent_summary || parsed.summary || localSummary, 70) || localSummary;

  const meta = extractInvocationMeta(res);
  return {
    ok: true,
    mode: "ai",
    action: "apply_search",
    query: q,
    hard_filters,
    profile_patch: mergedProfile,
    retrieve_filters: mergedRetrieve,
    soft_preferences,
    dealbreakers,
    intent_summary,
    summary: intent_summary,
    ...meta,
    rawRes: res,
  };
}

/**
 * 2.2 估算语义重排消耗
 */
export function estimateSemanticRerankCost(count = 35, tier = "fast") {
  const n = Math.max(1, Math.min(50, Math.round(Number(count) || 35)));
  const normalizedTier = tier === "deep" ? "deep" : "fast";
  return {
    count: n,
    tier: normalizedTier,
    ...estimateAiCallCost({
      promptChars: 520 + n * 95,
      maxOutputTokens: Math.min(2600, 340 + n * 62),
      taskTier: normalizedTier,
    }),
  };
}

function scoreCandidatesLocally(pool, intent = {}, userProfile = {}) {
  const softPrefs = Array.isArray(intent?.soft_preferences) ? intent.soft_preferences : [];
  const dealbreakers = Array.isArray(intent?.dealbreakers) ? intent.dealbreakers : [];
  const myCity = String(userProfile?.my_city || intent?.hard_filters?.city || "").trim();

  const rankedByFp = {};
  const entries = [];

  for (const rawCand of pool) {
    const c = applyRefinedOverlay(rawCand);
    const fp = String(c.fingerprint || "");
    if (!fp) continue;

    const blob = [
      c.code_name,
      c.city,
      c.hometown,
      c.occupation,
      c.income_text,
      c.housing_car,
      c.marital_status,
      c.self_intro,
      c.req_raw,
      c.tags,
      c.ai_summary,
      ...(Array.isArray(c.ai_tags) ? c.ai_tags : []),
    ]
      .filter(Boolean)
      .join(" ");

    const baseMutual = Number(c.match?.mutual_score);
    let score = Number.isFinite(baseMutual) && baseMutual > 0 ? Math.round(baseMutual * 0.62 + 18) : 64;
    const highlights = [];
    const risks = [];

    // 匹配软偏好（词典同义展开 + 原词切分）
    for (const pref of softPrefs) {
      let hit = false;
      const lex = LOCAL_SOFT_PREF_LEXICON.find(
        (x) => x.label === pref || pref.split(/[\/、\s]+/).some((tok) => tok.length >= 2 && x.label.includes(tok))
      );
      if (lex) {
        if ((lex.checkFn && lex.checkFn(c)) || lex.matchRe.test(blob)) hit = true;
      }
      if (!hit) {
        const toks = String(pref)
          .split(/[\/、，,\s]+/)
          .map((t) => t.trim())
          .filter((t) => t.length >= 2);
        if (toks.some((t) => blob.includes(t))) hit = true;
      }
      if (hit) {
        score += 7;
        if (highlights.length < 3) highlights.push(cleanStr(pref, 18));
      }
    }

    // 同城加分
    if (myCity && String(c.city || "").includes(myCity)) {
      score += 4;
      if (highlights.length < 3 && !highlights.some((h) => h.includes("同城"))) {
        highlights.push(`同城${myCity}`);
      }
    }
    if (Number(c.is_tizhi) === 1 && highlights.length < 3 && !highlights.some((h) => h.includes("体制"))) {
      highlights.push("体制内稳定");
    }

    // 命中排雷降权
    for (const db of dealbreakers) {
      let hitDb = false;
      const lex = LOCAL_DEALBREAKER_LEXICON.find(
        (x) => x.label === db || db.split(/[\/、\s]+/).some((tok) => tok.length >= 2 && x.label.includes(tok))
      );
      if (lex) {
        if ((lex.checkFn && lex.checkFn(c)) || lex.hitRe.test(blob)) hitDb = true;
      }
      if (!hitDb && db.includes("异地") && myCity && c.city && !String(c.city).includes(myCity)) {
        hitDb = true;
      }
      if (!hitDb) {
        const toks = String(db)
          .replace(/^(?:不接受|拒绝|不要|不能|不)/, "")
          .split(/[\/、，,\s]+/)
          .filter((t) => t.length >= 2);
        if (toks.some((t) => blob.includes(t))) hitDb = true;
      }
      if (hitDb) {
        score -= 16;
        risks.push(`疑似触发排雷「${cleanStr(db, 14)}」`);
      }
    }

    // 反向预警轻量修正
    const revWarns = Array.isArray(c.match?.reverse_warnings) ? c.match.reverse_warnings : [];
    if (revWarns.length > 0) {
      score -= Math.min(10, revWarns.length * 4);
      if (!risks.length) risks.push(cleanStr(revWarns[0], 32));
    }

    // 资料完整度微调
    if (String(c.self_intro || "").length >= 40) score += 2;
    if (c.source_tier === "tier_1" || c.risk?.source_tier === "tier_1") score += 2;

    const clamped = Math.max(25, Math.min(98, Math.round(score)));
    const risk_watch = risks[0] || "";
    const one_line_reason =
      highlights.length > 0
        ? `契合「${highlights.slice(0, 2).join(" · ")}」${risk_watch ? `，建议留意：${risk_watch}` : "，整体条件均衡值得深入了解"}`
        : risk_watch
          ? `基础条件入围，需优先核实：${risk_watch}`
          : "硬条件与画像基本契合，可点开档案进一步核实生活细节";

    rankedByFp[fp] = {
      semantic_score: clamped,
      match_highlights: highlights.slice(0, 3),
      risk_watch,
      one_line_reason: cleanStr(one_line_reason, 56),
    };
    entries.push({ fp, score: clamped });
  }

  entries.sort((a, b) => b.score - a.score);
  const orderedFps = entries.map((e) => e.fp);
  const topScore = entries[0]?.score || 0;
  const overview = softPrefs.length
    ? `已按「${softPrefs.slice(0, 3).join(" / ")}」本地语义评分重排 ${orderedFps.length} 位候选人（最高 ${topScore} 分）；连接本平台 AI 可解锁更细腻的语境精排。`
    : `已完成 ${orderedFps.length} 位候选人本地综合重排（最高 ${topScore} 分）。`;

  return { rankedByFp, orderedFps, overview };
}

/**
 * 2.3 候选池 AI 语义精排（支持 fast/deep 槽 + 本地确定性语义打分降级）
 */
export async function semanticRerankCandidates(
  candidates = [],
  intent = {},
  userProfile = {},
  { useAi = true, tier = "fast", maxCandidates = 35, forceAuto = false } = {}
) {
  const limit = Math.max(1, Math.min(50, Number(maxCandidates) || 35));
  const pool = (Array.isArray(candidates) ? candidates : [])
    .filter((c) => c && typeof c === "object" && String(c.fingerprint || "").trim())
    .slice(0, limit);

  if (!pool.length) {
    return {
      ok: true,
      mode: "local",
      overview: "当前筛选池暂无可重排的候选嘉宾。",
      model: "",
      resolvedModel: "",
      fallbackUsed: false,
      usage: null,
      tokens: 0,
      rankedByFp: {},
      orderedFps: [],
      rawRes: null,
    };
  }

  const localResult = scoreCandidatesLocally(pool, intent, userProfile);
  const normalizedTier = tier === "deep" ? "deep" : "fast";
  const aiReady = Boolean(useAi && getAiEngineStatus().ready);

  if (!aiReady) {
    return {
      ok: true,
      mode: "local",
      overview: localResult.overview,
      model: "",
      resolvedModel: "",
      fallbackUsed: false,
      usage: null,
      tokens: 0,
      rankedByFp: localResult.rankedByFp,
      orderedFps: localResult.orderedFps,
      rawRes: null,
    };
  }

  const compactLines = pool.map((c, idx) => `[${idx}] ${buildCompactCandidateLine(applyRefinedOverlay(c), 85)}`);
  const softPrefs = cleanStrList(intent?.soft_preferences || [], { maxItems: 6, maxLen: 24 });
  const dealbreakers = cleanStrList(intent?.dealbreakers || [], { maxItems: 4, maxLen: 24 });
  const queryLine = cleanStr(intent?.query || intent?.intent_summary || "", 120);

  const prompt = [
    "你是「寻缘雷达 MatchRadar V5.6」AI 婚恋语义精排引擎。请结合用户诉求、软性偏好、排雷条件与用户画像，对以下候选人做精准语义排序与点评。",
    `用户找人诉求：${queryLine || "综合匹配最契合的伴侣"}`,
    `软性偏好：${softPrefs.length ? softPrefs.join("、") : "性格温和、三观合拍、生活稳定"}`,
    `排雷条件：${dealbreakers.length ? dealbreakers.join("、") : "无特殊排雷"}`,
    `用户简明画像：${JSON.stringify(buildCompactUserProfile(userProfile))}`,
    "",
    "候选人紧凑摘要（每人 ≤85 字，已脱敏）：",
    compactLines.join("\n"),
    "",
    "评分准则：仅基于给定公开资料客观打分（0-99），命中软偏好加分，触发排雷或信息严重缺失适当扣分，绝不编造未提及细节。",
    "请严格只输出一个 JSON 对象（```json ... ```），为每位候选人返回结果并按 semantic_score 从高到低排列：",
    '{"overview":"一句话总结本批候选人整体匹配度与亮点（≤45字）","ranked":[{"idx":0,"semantic_score":91,"match_highlights":["命中亮点1","命中亮点2"],"risk_watch":"需留意点(无则空串)","one_line_reason":"一句话推荐理由(≤36字)"}]}',
  ].join("\n");

  const res = await invokeClarvyPlatformModel({
    prompt,
    system: "你是客观精准的婚恋语义重排引擎，严格输出合法JSON，绝不编造档案外信息，绝不输出任何联系方式。",
    expectedAction: "semantic_rerank",
    taskTier: normalizedTier,
    maxTokens: Math.min(2800, 400 + pool.length * 68),
    forceAuto: Boolean(forceAuto),
  });

  if (!res || !res.ok) {
    if (res?.authExpired || res?.status === 401) {
      return buildErrorEnvelope(res, {
        mode: "local",
        overview: localResult.overview,
        rankedByFp: localResult.rankedByFp,
        orderedFps: localResult.orderedFps,
      });
    }
    const errMeta = extractInvocationMeta(res);
    return {
      ...errMeta,
      ok: true,
      mode: "local",
      degradedFromAi: true,
      model: "",
      resolvedModel: "",
      fallbackReason: res?.error || res?.fallbackReason || res?.reason || "AI 语义重排暂未响应，已切换为本地语义重排",
      lastError: res?.lastError || res?.error || "",
      overview: localResult.overview,
      rankedByFp: localResult.rankedByFp,
      orderedFps: localResult.orderedFps,
      rawRes: res || null,
    };
  }

  const parsed = res.parsed || extractJsonFromModelText(res.text);
  const rawRanked = Array.isArray(parsed?.ranked)
    ? parsed.ranked
    : Array.isArray(parsed?.items)
      ? parsed.items
      : Array.isArray(parsed)
        ? parsed
        : null;

  if (!Array.isArray(rawRanked) || !rawRanked.length) {
    const parseMeta = extractInvocationMeta(res);
    return {
      ...parseMeta,
      ok: true,
      mode: "local",
      degradedFromAi: true,
      fallbackReason: "AI 精排输出未能解析，已自动回退为本地语义重排",
      lastError: "AI 精排输出未能解析为有效列表",
      overview: localResult.overview,
      rankedByFp: localResult.rankedByFp,
      orderedFps: localResult.orderedFps,
      rawRes: res,
    };
  }

  const rankedByFp = { ...localResult.rankedByFp };
  const fpSet = new Set(pool.map((c) => String(c.fingerprint)));
  const seenRanked = new Set();

  for (const row of rawRanked) {
    if (!row || typeof row !== "object") continue;
    let fp = "";
    const idx = Number(row.idx);
    if (Number.isInteger(idx) && idx >= 0 && idx < pool.length) {
      fp = String(pool[idx].fingerprint);
    } else if (row.fp && fpSet.has(String(row.fp))) {
      fp = String(row.fp);
    } else if (row.fingerprint && fpSet.has(String(row.fingerprint))) {
      fp = String(row.fingerprint);
    }
    if (!fp || seenRanked.has(fp)) continue;
    seenRanked.add(fp);

    const rawScore = Number(row.semantic_score ?? row.score);
    const semantic_score = Number.isFinite(rawScore)
      ? Math.max(10, Math.min(99, Math.round(rawScore)))
      : localResult.rankedByFp[fp]?.semantic_score ?? 65;

    rankedByFp[fp] = {
      semantic_score,
      match_highlights: cleanStrList(row.match_highlights || row.highlights || [], { maxItems: 3, maxLen: 20 }),
      risk_watch: cleanStr(row.risk_watch || row.risk || "", 40),
      one_line_reason: cleanStr(row.one_line_reason || row.reason || "", 52) || localResult.rankedByFp[fp]?.one_line_reason || "",
    };
  }

  const orderedFps = pool
    .map((c) => String(c.fingerprint))
    .sort((a, b) => (rankedByFp[b]?.semantic_score ?? 0) - (rankedByFp[a]?.semantic_score ?? 0));

  const meta = extractInvocationMeta(res);
  const overview =
    cleanStr(parsed?.overview || "", 70) ||
    `AI 语义精排已完成（${orderedFps.length} 人 · 最高 ${rankedByFp[orderedFps[0]]?.semantic_score || 0} 分）`;

  return {
    ok: true,
    mode: "ai",
    overview,
    ...meta,
    rankedByFp,
    orderedFps,
    rawRes: res,
  };
}

/* ==================== Pillar ③：单人 AI 深度背调与高情商破冰话术 ==================== */

function buildDossierCacheKey(fp, userProfile = {}) {
  return `${String(fp || "").trim()}::${computeProfileSignature(userProfile)}`;
}

export function getCachedDossier(fp, userProfile = {}) {
  if (!fp) return null;
  const key = buildDossierCacheKey(fp, userProfile);
  const item = getLruItem(DOSSIER_CACHE_KEY, key, DOSSIER_CACHE_MAX);
  if (!item) return null;
  return {
    ...item,
    ...computeCachedModelMismatch(item.model),
  };
}

export function clearDossierCache() {
  safeStorageRemove(DOSSIER_CACHE_KEY);
}

export function estimateCandidateDossierCost() {
  return estimateAiCallCost({
    promptChars: 1650,
    maxOutputTokens: 1850,
    taskTier: "deep",
  });
}

function normalizeDossierPayload(parsed, candidate, modelName, meta = null) {
  const v = parsed?.verdict && typeof parsed.verdict === "object" ? parsed.verdict : {};
  const rawLevel = String(v.level || "").trim().toLowerCase();
  const level =
    rawLevel === "strongly_recommend" || rawLevel === "worth_chatting" || rawLevel === "cautious"
      ? rawLevel
      : Number(v.overall_score) >= 82
        ? "strongly_recommend"
        : Number(v.overall_score) >= 65
          ? "worth_chatting"
          : "cautious";

  const defaultLabels = {
    strongly_recommend: "强烈推荐建联",
    worth_chatting: "值得破冰了解",
    cautious: "建议谨慎核实",
  };
  const dimsRaw = v.dimensions && typeof v.dimensions === "object" ? v.dimensions : {};
  const clampDim = (x, fb = 70) => {
    const n = Number(x);
    return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : fb;
  };
  const overall = clampDim(v.overall_score, candidate?.match?.mutual_score || 74);

  const dd = parsed?.due_diligence && typeof parsed.due_diligence === "object" ? parsed.due_diligence : {};
  const verifyRaw = Array.isArray(dd.verify_questions) ? dd.verify_questions : [];
  const verify_questions = [];
  for (const item of verifyRaw) {
    if (!item || typeof item !== "object") continue;
    const topic = cleanStr(item.topic || "核实点", 24);
    const polite_question = cleanStr(item.polite_question || item.question || "", 110);
    const why_ask = cleanStr(item.why_ask || item.reason || "", 80);
    if (!polite_question) continue;
    verify_questions.push({ topic, polite_question, why_ask });
    if (verify_questions.length >= 4) break;
  }

  const defaultStyles = ["稳重真诚", "轻松共鸣", "高效直球"];
  const rawIces = Array.isArray(parsed?.icebreakers) ? parsed.icebreakers : [];
  const icebreakers = [];
  for (let i = 0; i < rawIces.length && icebreakers.length < 3; i++) {
    const it = rawIces[i];
    if (typeof it === "string") {
      const msg = cleanStr(it, 180);
      if (msg) {
        icebreakers.push({
          style: defaultStyles[icebreakers.length] || "稳重真诚",
          tag: "量身定制",
          message: msg,
          tip: "发送前可结合对方最近回复微调语气",
        });
      }
      continue;
    }
    if (!it || typeof it !== "object") continue;
    const rawStyle = cleanStr(it.style || "", 12);
    const style = defaultStyles.includes(rawStyle) ? rawStyle : defaultStyles[icebreakers.length] || "稳重真诚";
    const message = cleanStr(it.message || it.text || it.content || "", 200);
    if (!message) continue;
    icebreakers.push({
      style,
      tag: cleanStr(it.tag || "场景切入", 18),
      message,
      tip: cleanStr(it.tip || "自然真诚，避免查户口式连问", 60),
    });
  }

  const fdp = parsed?.first_date_playbook && typeof parsed.first_date_playbook === "object" ? parsed.first_date_playbook : {};

  return {
    fp: String(candidate?.fingerprint || ""),
    code_name: cleanStr(candidate?.code_name || "嘉宾", 40),
    model: modelName || "platform-auto",
    requestedModel: String(meta?.requestedModel || "").trim(),
    fallbackUsed: Boolean(meta?.fallbackUsed),
    fallbackReason: String(meta?.fallbackReason || "").trim(),
    strictLocked: Boolean(meta?.strictLocked),
    sameFamilyAlias: Boolean(meta?.sameFamilyAlias),
    resolvedAlias: String(meta?.resolvedAlias || "").trim(),
    generated_at: new Date().toISOString(),
    verdict: {
      level,
      label: cleanStr(v.label || defaultLabels[level], 18) || defaultLabels[level],
      headline: cleanStr(v.headline || "综合硬条件与软需求评估完成，请参考下方核实要点与破冰策略", 80),
      overall_score: overall,
      dimensions: {
        hard_fit: clampDim(dimsRaw.hard_fit, overall),
        lifestyle_fit: clampDim(dimsRaw.lifestyle_fit, overall),
        practical_friction: clampDim(dimsRaw.practical_friction, Math.max(20, 100 - overall)),
        long_term_potential: clampDim(dimsRaw.long_term_potential, overall),
      },
    },
    due_diligence: {
      subtext_signals: cleanStrList(dd.subtext_signals, { maxItems: 4, maxLen: 85 }),
      hidden_risks: cleanStrList(dd.hidden_risks, { maxItems: 4, maxLen: 85 }),
      info_gaps: cleanStrList(dd.info_gaps, { maxItems: 4, maxLen: 70 }),
      verify_questions,
    },
    icebreakers,
    first_date_playbook: {
      safe_topics: cleanStrList(fdp.safe_topics, { maxItems: 5, maxLen: 36 }),
      avoid_topics: cleanStrList(fdp.avoid_topics, { maxItems: 4, maxLen: 36 }),
      pacing_advice: cleanStr(
        fdp.pacing_advice || "建议先以 3–5 轮轻松文字交流确认同频，再约白天人多的咖啡馆短见面（60–90 分钟）。",
        160
      ),
    },
  };
}

/**
 * 3.1 生成单人 AI 深度背调与 3 套高情商破冰话术（深度槽 deep，缓存 mr_ai_dossier_v1）
 */
export async function generateCandidateDossier(
  candidate,
  userProfile = {},
  { forceRefresh = false, forceAuto = false } = {}
) {
  if (!candidate || typeof candidate !== "object" || !String(candidate.fingerprint || "").trim()) {
    return {
      ok: false,
      error: "缺少有效候选嘉宾信息。",
      dossier: null,
      usage: null,
      tokens: 0,
      model: "",
      resolvedModel: "",
      fallbackUsed: false,
      rawRes: null,
    };
  }

  const fp = String(candidate.fingerprint).trim();
  if (!forceRefresh && !forceAuto) {
    const cached = getCachedDossier(fp, userProfile);
    if (cached && cached.verdict) {
      return {
        ok: true,
        fromCache: true,
        dossier: cached,
        model: cached.model || "",
        resolvedModel: cached.model || "",
        requestedModel: cached.requestedModel || "",
        fallbackUsed: Boolean(cached.fallbackUsed),
        fallbackReason: cached.fallbackReason || "",
        strictLocked: Boolean(cached.strictLocked),
        sameFamilyAlias: Boolean(cached.sameFamilyAlias),
        resolvedAlias: cached.resolvedAlias || "",
        cachedModelMismatch: Boolean(cached.cachedModelMismatch),
        currentConfiguredModel: cached.currentConfiguredModel || "",
        usage: null,
        tokens: 0,
        rawRes: null,
      };
    }
  }

  const safeProfile = buildCompactUserProfile(userProfile);
  const safeCand = buildDetailedSafeCandidate(candidate);

  const prompt = [
    "你是「寻缘雷达 MatchRadar V5.6」首席理性婚恋背调顾问与高情商沟通专家。",
    "请严格依据【我的画像】与【嘉宾公开档案】，生成一份客观、克制、零编造、高可执行度的四模块深度背调与破冰指南。",
    `我的画像：${JSON.stringify(safeProfile)}`,
    `嘉宾公开档案：${JSON.stringify(safeCand)}`,
    "",
    "绝对准则：",
    "1. 严禁编造档案中未提及的事实；若某维度资料空白，必须如实放进 info_gaps 并给出礼貌核实问法。",
    "2. 严禁出现任何手机号/微信号/QQ号或油腻土味情话；破冰话术必须自然得体、紧扣该嘉宾具体资料细节、可直接发送（每条 65–110 字）。",
    "3. practical_friction（现实摩擦度）为 0–100 分，数值越低代表现实落地阻力越小；其余三维（hard_fit / lifestyle_fit / long_term_potential）数值越高越好。",
    "",
    "请严格只输出一个合法 JSON 对象（```json ... ```）：",
    "{",
    '  "verdict": {',
    '    "level": "strongly_recommend 或 worth_chatting 或 cautious",',
    '    "label": "强烈推荐建联 / 值得破冰了解 / 建议谨慎核实",',
    '    "headline": "一句话客观核心判断（≤45字）",',
    '    "overall_score": 85,',
    '    "dimensions": { "hard_fit": 86, "lifestyle_fit": 82, "practical_friction": 24, "long_term_potential": 84 }',
    "  },",
    '  "due_diligence": {',
    '    "subtext_signals": ["从字里行间读出的隐性信号1", "隐性信号2"],',
    '    "hidden_risks": ["需要留意的现实摩擦或隐性门槛1"],',
    '    "info_gaps": ["公开资料未披露的关键项1", "关键项2"],',
    '    "verify_questions": [',
    '      { "topic": "核实主题", "polite_question": "不冒犯的高情商自然问法", "why_ask": "为什么需要确认这一点" }',
    "    ]",
    "  },",
    '  "icebreakers": [',
    '    { "style": "稳重真诚", "tag": "适合正式开场", "message": "可直接发送的破冰话术1", "tip": "发送建议" },',
    '    { "style": "轻松共鸣", "tag": "爱好/生活切入", "message": "可直接发送的破冰话术2", "tip": "发送建议" },',
    '    { "style": "高效直球", "tag": "清晰交代+礼貌探意", "message": "可直接发送的破冰话术3", "tip": "发送建议" }',
    "  ],",
    '  "first_date_playbook": {',
    '    "safe_topics": ["容易升温的话题1", "话题2", "话题3"],',
    '    "avoid_topics": ["初期建议避开的敏感话题1", "话题2"],',
    '    "pacing_advice": "从线上建联到首次线下见面的具体节奏与安全建议（≤90字）"',
    "  }",
    "}",
  ].join("\n");

  const res = await invokeClarvyPlatformModel({
    prompt,
    system: "你是寻缘雷达首席理性婚恋背调与沟通顾问，严格忠于公开资料、绝不编造、绝不输出任何PII，只输出合法JSON。",
    expectedAction: "candidate_dossier",
    taskTier: "deep",
    maxTokens: 2048,
    forceAuto: Boolean(forceAuto),
  });

  if (!res || !res.ok) {
    return buildErrorEnvelope(res, { dossier: null, fromCache: false });
  }

  const parsed = res.parsed || extractJsonFromModelText(res.text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return buildErrorEnvelope(
      { ...res, error: "AI 深度背调返回内容未能解析为结构化报告，请点击重试。" },
      { dossier: null, fromCache: false }
    );
  }

  const meta = extractInvocationMeta(res);
  const dossier = normalizeDossierPayload(parsed, candidate, meta.resolvedModel || "platform-auto", meta);
  setLruItem(DOSSIER_CACHE_KEY, buildDossierCacheKey(fp, userProfile), dossier, DOSSIER_CACHE_MAX);

  return {
    ok: true,
    fromCache: false,
    cachedModelMismatch: false,
    currentConfiguredModel: resolveModelForTier("deep"),
    dossier,
    ...meta,
    rawRes: res,
  };
}

/**
 * 3.2 渲染单人 AI 深度背调与破冰话术 HTML（严格防 XSS · 零内联 onclick）
 */
export function renderCandidateDossierHtml(
  dossier,
  candidate = {},
  { isAiConnected = false, loading = false, errorMsg = "", strictLocked = false, canRetryWithAuto = false } = {}
) {
  const est = estimateCandidateDossierCost();
  const fp = escHtml(candidate?.fingerprint || dossier?.fp || "");

  if (loading) {
    return `
      <div class="ai-dossier-card is-loading" data-dossier-fp="${fp}">
        <div class="ai-dossier-head">
          <div class="ai-dossier-title-group">
            <span class="ai-dossier-badge is-deep">AI 深度背调 · 深度槽分析中</span>
            <span class="ai-dossier-sub">正在逐项核验公开资料、隐性门槛并定制 3 套破冰话术…</span>
          </div>
        </div>
        <div class="ai-dossier-skeleton">
          <div class="ai-skel-line w-85"></div>
          <div class="ai-skel-line w-65"></div>
          <div class="ai-skel-grid">
            <div class="ai-skel-box"></div>
            <div class="ai-skel-box"></div>
          </div>
        </div>
      </div>
    `.trim();
  }

  if (errorMsg && !dossier) {
    const autoRetryBtn =
      strictLocked || canRetryWithAuto
        ? `<button type="button" class="btn btn-secondary btn-sm" data-action="run-dossier-auto" data-fp="${fp}">⚡ 临时切自动调度重试</button>`
        : "";
    return `
      <div class="ai-dossier-card is-error" data-dossier-fp="${fp}">
        <div class="ai-dossier-head">
          <div class="ai-dossier-title-group">
            <span class="ai-dossier-badge is-warn">深度背调暂未完成</span>
            <p class="ai-dossier-error-msg">${escHtml(errorMsg)}</p>
          </div>
          <div class="ai-dossier-actions">
            ${autoRetryBtn}
            <button type="button" class="btn btn-primary btn-sm" data-action="run-dossier" data-fp="${fp}">重新生成背调</button>
          </div>
        </div>
      </div>
    `.trim();
  }

  if (!dossier || !dossier.verdict) {
    const authHint = isAiConnected
      ? `深度槽预计消耗 ${est.summaryText}（生成后自动缓存，再次打开 0 Token 秒显）`
      : "当前尚未连接本人从简 AI：点击下方按钮即可一键授权并生成深度背调（仅消耗访客本人额度）";
    return `
      <div class="ai-dossier-card is-empty" data-dossier-fp="${fp}">
        <div class="ai-dossier-empty-top">
          <div>
            <div class="ai-dossier-kicker">AI 深度背调与破冰顾问</div>
            <h4 class="ai-dossier-empty-title">一键看透字面背后的匹配真相 & 获取 3 套高情商开场白</h4>
            <p class="ai-dossier-empty-desc">严格忠于该嘉宾公开档案，拆解四维契合度、弦外之音与信息空白、礼貌核实问法，以及可直接发送的定制破冰话术。</p>
          </div>
        </div>
        <div class="ai-dossier-empty-foot">
          <span class="ai-cost-hint tabular">${escHtml(authHint)}</span>
          <button type="button" class="btn btn-primary btn-sm" data-action="run-dossier" data-fp="${fp}">
            生成深度背调 &amp; 3套破冰话术
          </button>
        </div>
      </div>
    `.trim();
  }

  const v = dossier.verdict || {};
  const dims = v.dimensions || {};
  const dd = dossier.due_diligence || {};
  const ices = Array.isArray(dossier.icebreakers) ? dossier.icebreakers : [];
  const fdp = dossier.first_date_playbook || {};

  const levelClass =
    v.level === "strongly_recommend"
      ? "is-strong"
      : v.level === "cautious"
        ? "is-cautious"
        : "is-worth";

  const dimRows = [
    { key: "hard_fit", label: "硬条件契合", val: Number(dims.hard_fit ?? 70), inverse: false },
    { key: "lifestyle_fit", label: "生活方式契合", val: Number(dims.lifestyle_fit ?? 70), inverse: false },
    { key: "practical_friction", label: "现实摩擦度（越低越顺）", val: Number(dims.practical_friction ?? 30), inverse: true },
    { key: "long_term_potential", label: "长期磨合潜力", val: Number(dims.long_term_potential ?? 70), inverse: false },
  ];

  const dimsHtml = dimRows
    .map((d) => {
      const pct = Math.max(0, Math.min(100, Math.round(d.val || 0)));
      const tone = d.inverse
        ? pct <= 35 ? "is-good" : pct >= 65 ? "is-warn" : "is-mid"
        : pct >= 78 ? "is-good" : pct < 55 ? "is-warn" : "is-mid";
      return `
        <div class="ai-dim-item">
          <div class="ai-dim-row">
            <span class="ai-dim-label">${escHtml(d.label)}</span>
            <span class="ai-dim-val tabular">${pct}</span>
          </div>
          <div class="ai-dim-track"><div class="ai-dim-fill ${tone}" style="width:${pct}%"></div></div>
        </div>
      `;
    })
    .join("");

  const renderBulletList = (arr, emptyText, cls = "") => {
    if (!Array.isArray(arr) || !arr.length) {
      return `<p class="ai-dossier-muted">${escHtml(emptyText)}</p>`;
    }
    return `<ul class="ai-dossier-list ${cls}">${arr.map((x) => `<li>${escHtml(x)}</li>`).join("")}</ul>`;
  };

  const verifyHtml =
    Array.isArray(dd.verify_questions) && dd.verify_questions.length
      ? `<div class="ai-verify-list">${dd.verify_questions
          .map(
            (q) => `
          <div class="ai-verify-item">
            <div class="ai-verify-topic">${escHtml(q.topic)}</div>
            <div class="ai-verify-q">“${escHtml(q.polite_question)}”</div>
            ${q.why_ask ? `<div class="ai-verify-why">核实目的：${escHtml(q.why_ask)}</div>` : ""}
          </div>
        `
          )
          .join("")}</div>`
      : `<p class="ai-dossier-muted">公开资料已相对清晰，建联初期可自然交流工作节奏与未来定居规划。</p>`;

  const icebreakersHtml = ices.length
    ? `<div class="ai-icebreaker-grid">${ices
        .map(
          (ice, idx) => `
        <div class="ai-icebreaker-card">
          <div class="ai-icebreaker-head">
            <div class="ai-icebreaker-tags">
              <span class="ai-ice-style">${escHtml(ice.style || `方案 ${idx + 1}`)}</span>
              ${ice.tag ? `<span class="ai-ice-tag">${escHtml(ice.tag)}</span>` : ""}
            </div>
            <button type="button" class="btn btn-ghost btn-xs ai-copy-ice-btn" data-copy-icebreaker-idx="${idx}" data-fp="${fp}">复制话术</button>
          </div>
          <p class="ai-icebreaker-msg">${escHtml(ice.message)}</p>
          ${ice.tip ? `<div class="ai-icebreaker-tip">建议：${escHtml(ice.tip)}</div>` : ""}
        </div>
      `
        )
        .join("")}</div>`
    : `<p class="ai-dossier-muted">暂未生成破冰话术，请点击右上角重新深度分析。</p>`;

  const safeTopicsHtml = (Array.isArray(fdp.safe_topics) ? fdp.safe_topics : [])
    .map((t) => `<span class="ai-topic-pill is-safe">${escHtml(t)}</span>`)
    .join("");
  const avoidTopicsHtml = (Array.isArray(fdp.avoid_topics) ? fdp.avoid_topics : [])
    .map((t) => `<span class="ai-topic-pill is-avoid">${escHtml(t)}</span>`)
    .join("");

  const modelLabel = formatModelTraceText(dossier);
  const genTime = dossier.generated_at ? String(dossier.generated_at).slice(0, 16).replace("T", " ") : "";
  const errAutoRetry =
    errorMsg && (strictLocked || canRetryWithAuto)
      ? ` <button type="button" class="btn btn-secondary btn-xs" data-action="run-dossier-auto" data-fp="${fp}">⚡ 临时切自动调度重试</button>`
      : "";
  const errBanner = errorMsg ? `<div class="ai-dossier-inline-err">${escHtml(errorMsg)}${errAutoRetry}</div>` : "";
  const mismatchInfo =
    dossier.cachedModelMismatch !== undefined
      ? {
          cachedModelMismatch: Boolean(dossier.cachedModelMismatch),
          currentConfiguredModel: dossier.currentConfiguredModel || resolveModelForTier("deep"),
        }
      : computeCachedModelMismatch(dossier.model);
  const mismatchBanner = mismatchInfo.cachedModelMismatch
    ? `<div class="ai-dossier-inline-err" style="background:rgba(245,158,11,0.12);border-color:rgba(245,158,11,0.35);color:var(--text-primary);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;"><span>此结果为历史缓存（旧模型 ${escHtml(formatModelDisplayName(dossier.model || ""))}），当前深度槽已切换为 ${escHtml(formatModelDisplayName(mismatchInfo.currentConfiguredModel))}</span><button type="button" class="btn btn-primary btn-xs" data-action="refresh-dossier" data-fp="${fp}">用当前模型重算</button></div>`
    : "";

  return `
    <div class="ai-dossier-card is-ready" data-dossier-fp="${fp}">
      ${errBanner}
      ${mismatchBanner}
      <div class="ai-dossier-head">
        <div class="ai-dossier-verdict-wrap">
          <div class="ai-dossier-score-pill ${levelClass} tabular">${Math.round(Number(v.overall_score || 0))}分</div>
          <div class="ai-dossier-title-group">
            <div class="ai-dossier-verdict-row">
              <span class="ai-dossier-badge ${levelClass}">${escHtml(v.label || "深度背调结论")}</span>
              <span class="ai-dossier-meta">${escHtml(modelLabel)}${genTime ? ` · ${escHtml(genTime)}` : ""}</span>
            </div>
            <p class="ai-dossier-headline">${escHtml(v.headline || "")}</p>
          </div>
        </div>
        <div class="ai-dossier-actions">
          <button type="button" class="btn btn-ghost btn-xs" data-action="refresh-dossier" data-fp="${fp}" title="消耗深度槽重新分析">重新深度分析</button>
        </div>
      </div>

      <div class="ai-dossier-dims">${dimsHtml}</div>

      <div class="ai-dossier-section">
        <h5 class="ai-dossier-sec-title">深度背调 · 隐性信号与核实清单</h5>
        <div class="ai-dd-grid">
          <div class="ai-dd-box">
            <div class="ai-dd-label">弦外之音 / 积极信号</div>
            ${renderBulletList(dd.subtext_signals, "暂未检出明显隐性信号", "is-signal")}
          </div>
          <div class="ai-dd-box">
            <div class="ai-dd-label">隐性门槛 / 关注点</div>
            ${renderBulletList(dd.hidden_risks, "暂未发现明显硬性冲突", "is-risk")}
          </div>
        </div>
        ${
          Array.isArray(dd.info_gaps) && dd.info_gaps.length
            ? `<div class="ai-dd-gaps"><span class="ai-dd-gaps-label">待补全空白：</span>${dd.info_gaps
                .map((g) => `<span class="ai-gap-pill">${escHtml(g)}</span>`)
                .join("")}</div>`
            : ""
        }
        <div class="ai-dd-verify">
          <div class="ai-dd-label">礼貌核实问法（不查户口）</div>
          ${verifyHtml}
        </div>
      </div>

      <div class="ai-dossier-section">
        <h5 class="ai-dossier-sec-title">3 套量身定制破冰话术</h5>
        ${icebreakersHtml}
      </div>

      <div class="ai-dossier-section ai-playbook-box">
        <h5 class="ai-dossier-sec-title">初次互动与约见节奏建议</h5>
        ${safeTopicsHtml ? `<div class="ai-topic-row"><span class="ai-topic-k">易共鸣话题</span><div class="ai-topic-pills">${safeTopicsHtml}</div></div>` : ""}
        ${avoidTopicsHtml ? `<div class="ai-topic-row"><span class="ai-topic-k">初期避雷区</span><div class="ai-topic-pills">${avoidTopicsHtml}</div></div>` : ""}
        ${fdp.pacing_advice ? `<p class="ai-pacing-text">${escHtml(fdp.pacing_advice)}</p>` : ""}
      </div>
    </div>
  `.trim();
}

/* ==================== Pillar ④：多人 AI 横向对比决策（2–5 人 PK） ==================== */

function buildCompareCacheKey(candidates = [], userProfile = {}) {
  const fps = (Array.isArray(candidates) ? candidates : [])
    .map((c) => String(c?.fingerprint || "").trim())
    .filter(Boolean)
    .sort();
  return `${fps.join("|")}::${computeProfileSignature(userProfile)}`;
}

export function getCachedCompareDecision(candidates = [], userProfile = {}) {
  if (!Array.isArray(candidates) || candidates.length < 2) return null;
  const key = buildCompareCacheKey(candidates.slice(0, 5), userProfile);
  const item = getLruItem(COMPARE_CACHE_KEY, key, COMPARE_CACHE_MAX);
  if (!item) return null;
  return {
    ...item,
    ...computeCachedModelMismatch(item.model),
  };
}

export function clearCompareCache() {
  safeStorageRemove(COMPARE_CACHE_KEY);
}

export function estimateCompareDecisionCost(count = 3) {
  const n = Math.max(2, Math.min(5, Math.round(Number(count) || 3)));
  return {
    count: n,
    ...estimateAiCallCost({
      promptChars: 900 + n * 440,
      maxOutputTokens: 2048,
      taskTier: "deep",
    }),
  };
}

function normalizeCompareDecisionPayload(parsed, candidates, modelName, meta = null) {
  const byFp = new Map(candidates.map((c) => [String(c.fingerprint), c]));
  const byCode = new Map(candidates.map((c) => [String(c.code_name || "").trim(), c]));

  const resolveCand = (rawFp, rawCode, fallbackIdx = 0) => {
    const fpStr = String(rawFp || "").trim();
    if (fpStr && byFp.has(fpStr)) return byFp.get(fpStr);
    const codeStr = String(rawCode || "").trim();
    if (codeStr && byCode.has(codeStr)) return byCode.get(codeStr);
    if (codeStr) {
      const partial = candidates.find((c) => String(c.code_name || "").includes(codeStr) || codeStr.includes(String(c.code_name || "")));
      if (partial) return partial;
    }
    return candidates[Math.min(fallbackIdx, candidates.length - 1)] || candidates[0];
  };

  const rawRanking = Array.isArray(parsed?.ranking) ? parsed.ranking : [];
  const ranking = [];
  const usedFps = new Set();

  for (let i = 0; i < rawRanking.length; i++) {
    const r = rawRanking[i];
    if (!r || typeof r !== "object") continue;
    const matched = resolveCand(r.fp || r.fingerprint, r.code_name, i);
    if (!matched) continue;
    const fp = String(matched.fingerprint);
    if (usedFps.has(fp)) continue;
    usedFps.add(fp);

    const scoreRaw = Number(r.fit_score ?? r.score);
    const fit_score = Number.isFinite(scoreRaw)
      ? Math.max(10, Math.min(99, Math.round(scoreRaw)))
      : Math.round(Number(matched.match?.mutual_score || 75));

    ranking.push({
      rank: ranking.length + 1,
      fp,
      code_name: cleanStr(matched.code_name || r.code_name || "嘉宾", 40),
      fit_score,
      positioning_tag: cleanStr(r.positioning_tag || r.tag || "均衡型候选", 24),
      pros: cleanStrList(r.pros || [], { maxItems: 3, maxLen: 55 }),
      cons: cleanStrList(r.cons || [], { maxItems: 3, maxLen: 55 }),
      key_differentiator: cleanStr(r.key_differentiator || r.differentiator || "", 70),
    });
  }

  // 补齐未被模型显式列出的候选人
  for (const c of candidates) {
    const fp = String(c.fingerprint);
    if (usedFps.has(fp)) continue;
    usedFps.add(fp);
    ranking.push({
      rank: ranking.length + 1,
      fp,
      code_name: cleanStr(c.code_name || "嘉宾", 40),
      fit_score: Math.round(Number(c.match?.mutual_score || 70)),
      positioning_tag: "待进一步核实",
      pros: ["基础条件入围本轮对比"],
      cons: ["公开细节较少，建议建联补充了解"],
      key_differentiator: "需结合线下交流体感判断",
    });
  }

  ranking.sort((a, b) => b.fit_score - a.fit_score);
  ranking.forEach((item, idx) => {
    item.rank = idx + 1;
  });

  const tpRaw = parsed?.top_pick && typeof parsed.top_pick === "object" ? parsed.top_pick : {};
  const topCand = resolveCand(tpRaw.fp || tpRaw.fingerprint, tpRaw.code_name, 0);
  const topFromRank = ranking[0];
  const top_pick = {
    fp: topCand ? String(topCand.fingerprint) : topFromRank?.fp || "",
    code_name: cleanStr(topCand?.code_name || topFromRank?.code_name || "", 40),
    why_wins: cleanStr(
      tpRaw.why_wins || tpRaw.reason || "综合硬条件契合度、现实落地阻力与长期生活匹配度最优。",
      160
    ),
  };

  const head_to_head_insights = cleanStrList(parsed?.head_to_head_insights || parsed?.insights || [], {
    maxItems: 4,
    maxLen: 100,
  });

  const act = parsed?.action_strategy && typeof parsed.action_strategy === "object" ? parsed.action_strategy : {};
  const first_contact_order = cleanStrList(
    Array.isArray(act.first_contact_order) && act.first_contact_order.length
      ? act.first_contact_order
      : ranking.map((r) => r.code_name),
    { maxItems: 5, maxLen: 40 }
  );

  return {
    fps: candidates.map((c) => String(c.fingerprint)),
    model: modelName || "platform-auto",
    requestedModel: String(meta?.requestedModel || "").trim(),
    fallbackUsed: Boolean(meta?.fallbackUsed),
    fallbackReason: String(meta?.fallbackReason || "").trim(),
    strictLocked: Boolean(meta?.strictLocked),
    sameFamilyAlias: Boolean(meta?.sameFamilyAlias),
    resolvedAlias: String(meta?.resolvedAlias || "").trim(),
    generated_at: new Date().toISOString(),
    top_pick,
    ranking,
    head_to_head_insights,
    action_strategy: {
      first_contact_order,
      parallel_pacing: cleanStr(
        act.parallel_pacing || "建议先向综合排名第 1–2 位发起轻量破冰，同步保持礼貌交流 3–5 天，优先约见回应积极且节奏同频的对象。",
        160
      ),
      key_decision_question: cleanStr(
        act.key_decision_question || "在「硬条件稳妥」与「情绪价值/生活方式同频」之间，你当下最不愿妥协的底线是哪一项？",
        100
      ),
    },
  };
}

/**
 * 4.1 生成多人 AI 横向 PK 决策（2–5 人，深度槽 deep，缓存 mr_ai_compare_v1）
 */
export async function generateCompareDecision(
  candidates = [],
  userProfile = {},
  { forceRefresh = false, forceAuto = false } = {}
) {
  const list = (Array.isArray(candidates) ? candidates : [])
    .filter((c) => c && typeof c === "object" && String(c.fingerprint || "").trim())
    .slice(0, 5);

  if (list.length < 2) {
    return {
      ok: false,
      error: "请至少选择 2 位候选嘉宾后再发起 AI 横向 PK 决策（最多支持 5 位）。",
      decision: null,
      usage: null,
      tokens: 0,
      model: "",
      resolvedModel: "",
      fallbackUsed: false,
      rawRes: null,
    };
  }

  if (!forceRefresh && !forceAuto) {
    const cached = getCachedCompareDecision(list, userProfile);
    if (cached && cached.top_pick && Array.isArray(cached.ranking)) {
      return {
        ok: true,
        fromCache: true,
        decision: cached,
        model: cached.model || "",
        resolvedModel: cached.model || "",
        requestedModel: cached.requestedModel || "",
        fallbackUsed: Boolean(cached.fallbackUsed),
        fallbackReason: cached.fallbackReason || "",
        strictLocked: Boolean(cached.strictLocked),
        sameFamilyAlias: Boolean(cached.sameFamilyAlias),
        resolvedAlias: cached.resolvedAlias || "",
        cachedModelMismatch: Boolean(cached.cachedModelMismatch),
        currentConfiguredModel: cached.currentConfiguredModel || "",
        usage: null,
        tokens: 0,
        rawRes: null,
      };
    }
  }

  const safeProfile = buildCompactUserProfile(userProfile);
  const safeCands = list.map((c) => buildDetailedSafeCandidate(c));

  const prompt = [
    `你是「寻缘雷达 MatchRadar V5.6」多人择偶横向 PK 决策参谋。请结合我的个人画像，对以下 ${safeCands.length} 位候选嘉宾做客观、犀利但温和的横向对比，帮助我理清核心取舍与优先建联顺序。`,
    `我的画像：${JSON.stringify(safeProfile)}`,
    `候选嘉宾列表（已脱敏）：${JSON.stringify(safeCands)}`,
    "",
    "绝对准则：",
    "1. 严格忠于公开资料，绝不编造任何不存在的信息或联系方式。",
    "2. 必须精准保留每位嘉宾的 fingerprint(fp) 与 code_name，不要混淆。",
    "3. head_to_head_insights 给出 3~4 条真正有含金量的「人与人之间核心取舍」洞察（例如 A 胜在同城稳妥但资料偏少 vs B 胜在精神同频但存在异地/年龄差）。",
    "",
    "请严格只输出一个合法 JSON 对象（```json ... ```）：",
    "{",
    '  "top_pick": { "fp": "胜出者fingerprint", "code_name": "胜出者代号", "why_wins": "为何综合排名第一（≤90字）" },',
    '  "ranking": [',
    '    { "rank": 1, "fp": "fingerprint", "code_name": "代号", "fit_score": 89, "positioning_tag": "一句话定位标签(≤12字)", "pros": ["核心优势1", "核心优势2"], "cons": ["短板或待核实点1"], "key_differentiator": "相对其他候选人的最大差异化亮点" }',
    "  ],",
    '  "head_to_head_insights": ["横向对比取舍洞察1", "横向对比取舍洞察2", "横向对比取舍洞察3"],',
    '  "action_strategy": {',
    '    "first_contact_order": ["第1优先代号", "第2优先代号"],',
    '    "parallel_pacing": "多人并行接触与筛选的合理节奏建议（≤100字）",',
    '    "key_decision_question": "帮助用户在这些人中做最终决断的一个核心灵魂拷问"',
    "  }",
    "}",
  ].join("\n");

  const res = await invokeClarvyPlatformModel({
    prompt,
    system: "你是寻缘雷达理性择偶横向对比决策顾问，严格忠于公开资料、绝不编造、绝不输出PII，只输出合法JSON。",
    expectedAction: "compare_decision",
    taskTier: "deep",
    maxTokens: 2200,
    forceAuto: Boolean(forceAuto),
  });

  if (!res || !res.ok) {
    return buildErrorEnvelope(res, { decision: null, fromCache: false });
  }

  const parsed = res.parsed || extractJsonFromModelText(res.text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return buildErrorEnvelope(
      { ...res, error: "AI 横向对比输出未能解析，请点击重试。" },
      { decision: null, fromCache: false }
    );
  }

  const meta = extractInvocationMeta(res);
  const decision = normalizeCompareDecisionPayload(parsed, list, meta.resolvedModel || "platform-auto", meta);
  setLruItem(COMPARE_CACHE_KEY, buildCompareCacheKey(list, userProfile), decision, COMPARE_CACHE_MAX);

  return {
    ok: true,
    fromCache: false,
    cachedModelMismatch: false,
    currentConfiguredModel: resolveModelForTier("deep"),
    decision,
    ...meta,
    rawRes: res,
  };
}

function getCompareMatrixRows(candidates, userProfile = {}) {
  const myCity = String(userProfile?.my_city || "").trim();
  const cands = candidates.map((c) => applyRefinedOverlay(c));

  const maxMutual = Math.max(...cands.map((c) => Number(c.match?.mutual_score || 0)));
  const maxEdu = Math.max(...cands.map((c) => Number(c.edu_level || 0)));
  const maxIncome = Math.max(...cands.map((c) => Number(c.income_annual_wan || 0)));

  const buildRow = (label, extractor) => {
    const cells = cands.map((c) => extractor(c));
    const distinct = new Set(cells.map((x) => x.text)).size;
    return { label, isDiff: distinct > 1, cells };
  };

  return [
    buildRow("综合双向匹配", (c) => {
      const sc = Number(c.match?.mutual_score || 0);
      return {
        text: sc > 0 ? `${sc} 分 · ${c.match?.match_tier || ""}`.trim() : "待评估",
        cls: sc > 0 && sc === maxMutual && cands.length > 1 ? "is-best tabular" : "tabular",
      };
    }),
    buildRow("年龄 / 出生年", (c) => {
      const age = c.age || (c.birth_year ? CURRENT_YEAR - Number(c.birth_year) : null);
      const txt = age ? `${age}岁${c.birth_year ? ` (${c.birth_year}年)` : ""}` : c.birth_year ? `${c.birth_year}年` : "未注明";
      return { text: txt, cls: "tabular" };
    }),
    buildRow("身高", (c) => ({
      text: c.height_cm ? `${c.height_cm} cm` : "未注明",
      cls: "tabular",
    })),
    buildRow("学历", (c) => {
      const lvl = Number(c.edu_level || 0);
      return {
        text: !isMissingField(c.education) ? c.education : "未注明",
        cls: lvl > 0 && lvl === maxEdu && cands.length > 1 ? "is-best" : "",
      };
    }),
    buildRow("城市 / 籍贯", (c) => {
      const city = !isMissingField(c.city) ? c.city : "未注明";
      const home = !isMissingField(c.hometown) && c.hometown !== city ? ` · 籍贯${c.hometown}` : "";
      const sameCity = Boolean(myCity && city.includes(myCity));
      return {
        text: `${city}${home}`,
        cls: sameCity ? "is-best" : "",
      };
    }),
    buildRow("职业 / 体制", (c) => {
      const occ = !isMissingField(c.occupation) ? c.occupation : "未注明";
      const tz = Number(c.is_tizhi) === 1 ? "（体制内）" : "";
      return {
        text: `${occ}${tz}`,
        cls: Number(c.is_tizhi) === 1 ? "is-best" : "",
      };
    }),
    buildRow("年收入", (c) => {
      const num = Number(c.income_annual_wan || 0);
      return {
        text: !isMissingField(c.income_text) ? c.income_text : num > 0 ? `约${num}万` : "未注明",
        cls: num > 0 && num === maxIncome && cands.length > 1 ? "is-best tabular" : "tabular",
      };
    }),
    buildRow("房车情况", (c) => {
      const txt = !isMissingField(c.housing_car) ? c.housing_car : "未注明";
      const good = Number(c.has_house) === 1 || /有房/.test(txt);
      return { text: txt, cls: good ? "is-best" : "" };
    }),
    buildRow("婚姻状况", (c) => ({
      text: !isMissingField(c.marital_status) ? c.marital_status : "未注明",
      cls: "",
    })),
    buildRow("反向预警", (c) => {
      const warns = Array.isArray(c.match?.reverse_warnings) ? c.match.reverse_warnings : [];
      if (!warns.length) return { text: "零反向预警 ✓", cls: "is-best" };
      return { text: warns.slice(0, 2).join("；"), cls: "is-warn" };
    }),
    buildRow("来源 / 风险评级", (c) => {
      const tier = c.risk?.source_tier_code || (c.source_tier === "tier_1" ? "T1" : c.source_tier === "tier_2" ? "T2" : "公开");
      const riskLbl = c.risk?.short_label || (c.risk_level === "low" ? "低风险" : c.risk_level === "high" ? "高风险" : "需核实");
      return {
        text: `${tier} · ${riskLbl}${c.source_platform ? ` (${cleanStr(c.source_platform, 12)})` : ""}`,
        cls: c.risk?.level === "low" || c.risk_level === "low" ? "is-best" : "",
      };
    }),
    buildRow("亮点摘要", (c) => ({
      text: cleanStr(c.ai_summary || c.self_intro || "原帖未附带长段自述", 72),
      cls: "is-multiline",
    })),
    buildRow("择偶要求", (c) => ({
      text: cleanStr(c.req_raw || "未单列明确硬性要求", 72),
      cls: "is-multiline",
    })),
  ];
}

/**
 * 4.2 渲染零 Token 横向对比矩阵 + 下方 AI 深度 PK 决策区（严格防 XSS · 零内联 onclick）
 */
export function renderCompareMatrixAndDecisionHtml(
  candidates = [],
  decision = null,
  userProfile = {},
  { isAiConnected = false, loading = false, errorMsg = "", strictLocked = false, canRetryWithAuto = false } = {}
) {
  const list = (Array.isArray(candidates) ? candidates : [])
    .filter((c) => c && typeof c === "object" && String(c.fingerprint || "").trim())
    .slice(0, 5);

  if (!list.length) {
    return `
      <div class="compare-empty-state">
        <p>当前对比栏尚未选择候选嘉宾。请在卡片或嘉宾详情抽屉中点击「对比」添加 2–5 位嘉宾即可开始横向对比。</p>
      </div>
    `.trim();
  }

  const rows = getCompareMatrixRows(list, userProfile);
  const topFp = decision?.top_pick?.fp || "";

  const colHeadsHtml = list
    .map((c) => {
      const fp = escHtml(c.fingerprint);
      const isTop = Boolean(topFp && topFp === String(c.fingerprint));
      const gText = c.gender === "F" ? "女" : c.gender === "M" ? "男" : "";
      const sc = Number(c.match?.mutual_score || 0);
      const cleanName = String(c.code_name || "嘉宾").replace(/\s*[·\-—|｜]?\s*#\w+\s*$/, "").replace(/\s*·\s*/g, " · ").trim() || "嘉宾";
      return `
        <th class="compare-col-head ${isTop ? "is-top-pick" : ""}">
          <div class="compare-col-head-top">
            <button type="button" class="compare-open-link" data-compare-open-fp="${fp}" title="查看嘉宾完整档案">
              ${isTop ? `<span class="compare-crown">首选</span>` : ""}
              <span>${escHtml(cleanStr(cleanName, 22))}</span>
            </button>
            <button type="button" class="compare-remove-btn" data-compare-remove-fp="${fp}" aria-label="移出对比" title="移出对比">×</button>
          </div>
          <div class="compare-col-sub tabular">
            ${gText ? `<span>${escHtml(gText)}</span>` : ""}
            ${c.age ? `<span>${escHtml(c.age)}岁</span>` : ""}
            ${sc > 0 ? `<span class="compare-score-chip">${sc}分</span>` : ""}
          </div>
        </th>
      `;
    })
    .join("");

  const tbodyHtml = rows
    .map(
      (row) => `
      <tr class="${row.isDiff ? "has-diff" : ""}">
        <th class="compare-row-label">
          <span>${escHtml(row.label)}</span>
          ${row.isDiff ? `<span class="compare-diff-dot" title="此项存在差异"></span>` : ""}
        </th>
        ${row.cells
          .map((cell) => `<td class="compare-cell ${escHtml(cell.cls)}">${escHtml(cell.text)}</td>`)
          .join("")}
      </tr>
    `
    )
    .join("");

  const est = estimateCompareDecisionCost(list.length);
  const canRunAi = list.length >= 2;

  let aiSectionBody = "";
  if (!canRunAi) {
    aiSectionBody = `
      <div class="compare-ai-empty">
        <p>再添加至少 <strong>1</strong> 位候选嘉宾（共 2–5 位），即可解锁 AI 深度横向 PK 决策与优先建联顺序建议。</p>
      </div>
    `;
  } else if (loading) {
    aiSectionBody = `
      <div class="compare-ai-loading">
        <div class="ai-dossier-badge is-deep">AI 深度横向 PK · 深度槽推演中</div>
        <p class="ai-dossier-sub">正在对比 ${list.length} 位嘉宾的硬条件契合、现实阻力与长期取舍…</p>
        <div class="ai-dossier-skeleton">
          <div class="ai-skel-line w-85"></div>
          <div class="ai-skel-line w-65"></div>
        </div>
      </div>
    `;
  } else if (decision && decision.top_pick && Array.isArray(decision.ranking)) {
    const tp = decision.top_pick;
    const rankCardsHtml = decision.ranking
      .map(
        (r) => `
        <div class="compare-rank-card ${r.rank === 1 ? "is-rank-1" : ""}">
          <div class="compare-rank-head">
            <div class="compare-rank-left">
              <span class="compare-rank-num tabular">#${r.rank}</span>
              <button type="button" class="compare-open-link" data-compare-open-fp="${escHtml(r.fp)}">${escHtml(r.code_name)}</button>
              <span class="compare-pos-tag">${escHtml(r.positioning_tag)}</span>
            </div>
            <span class="compare-fit-score tabular">${r.fit_score}分</span>
          </div>
          <div class="compare-rank-body">
            ${
              r.pros?.length
                ? `<div class="compare-procon"><span class="cp-k is-pro">优势</span><ul>${r.pros
                    .map((p) => `<li>${escHtml(p)}</li>`)
                    .join("")}</ul></div>`
                : ""
            }
            ${
              r.cons?.length
                ? `<div class="compare-procon"><span class="cp-k is-con">留意</span><ul>${r.cons
                    .map((c) => `<li>${escHtml(c)}</li>`)
                    .join("")}</ul></div>`
                : ""
            }
          </div>
          ${r.key_differentiator ? `<div class="compare-diff-note">核心差异化：${escHtml(r.key_differentiator)}</div>` : ""}
        </div>
      `
      )
      .join("");

    const insightsHtml = (decision.head_to_head_insights || [])
      .map((ins) => `<li>${escHtml(ins)}</li>`)
      .join("");

    const orderHtml = (decision.action_strategy?.first_contact_order || [])
      .map((name, idx) => `<span class="compare-order-step">${idx + 1}. ${escHtml(name)}</span>`)
      .join(`<span class="compare-order-arrow">→</span>`);

    const compareModelTrace = formatModelTraceText(decision);
    const compareErrAutoBtn =
      errorMsg && (strictLocked || canRetryWithAuto)
        ? ` <button type="button" class="btn btn-secondary btn-xs" data-action="run-compare-ai-auto">⚡ 临时切自动调度重试</button>`
        : "";
    const compareMismatch =
      decision.cachedModelMismatch !== undefined
        ? {
            cachedModelMismatch: Boolean(decision.cachedModelMismatch),
            currentConfiguredModel: decision.currentConfiguredModel || resolveModelForTier("deep"),
          }
        : computeCachedModelMismatch(decision.model);
    const compareMismatchBanner = compareMismatch.cachedModelMismatch
      ? `<div class="ai-dossier-inline-err" style="background:rgba(245,158,11,0.12);border-color:rgba(245,158,11,0.35);color:var(--text-primary);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;"><span>此结果为历史缓存（旧模型 ${escHtml(formatModelDisplayName(decision.model || ""))}），当前深度槽已切换为 ${escHtml(formatModelDisplayName(compareMismatch.currentConfiguredModel))}</span><button type="button" class="btn btn-primary btn-xs" data-action="refresh-compare-ai">用当前模型重算</button></div>`
      : "";

    aiSectionBody = `
      ${errorMsg ? `<div class="ai-dossier-inline-err">${escHtml(errorMsg)}${compareErrAutoBtn}</div>` : ""}
      ${compareMismatchBanner}
      <div class="compare-top-pick-banner">
        <div class="compare-top-kicker">本轮综合首选 · ${escHtml(compareModelTrace)}</div>
        <div class="compare-top-main">
          <button type="button" class="compare-open-link is-lg" data-compare-open-fp="${escHtml(tp.fp)}">${escHtml(tp.code_name)}</button>
          <p class="compare-top-why">${escHtml(tp.why_wins)}</p>
        </div>
      </div>

      <div class="compare-rank-grid">${rankCardsHtml}</div>

      ${
        insightsHtml
          ? `<div class="compare-insights-box">
              <h5>横向取舍洞察</h5>
              <ul class="ai-dossier-list">${insightsHtml}</ul>
            </div>`
          : ""
      }

      <div class="compare-strategy-box">
        <h5>行动推进策略</h5>
        ${orderHtml ? `<div class="compare-order-bar"><span class="compare-order-label">建议建联顺序：</span>${orderHtml}</div>` : ""}
        ${decision.action_strategy?.parallel_pacing ? `<p class="compare-pacing">${escHtml(decision.action_strategy.parallel_pacing)}</p>` : ""}
        ${
          decision.action_strategy?.key_decision_question
            ? `<div class="compare-key-q"><strong>终极取舍一问：</strong>${escHtml(decision.action_strategy.key_decision_question)}</div>`
            : ""
        }
      </div>
    `;
  } else {
    const authHint = isAiConnected
      ? `深度槽预计消耗 ${est.summaryText}（相同组合自动缓存，不重复扣费）`
      : "连接本人从简 AI 后即可生成深度 PK 排名与核心取舍建议（上方横向矩阵永久免费看）";
    const emptyErrAutoBtn =
      errorMsg && (strictLocked || canRetryWithAuto)
        ? ` <button type="button" class="btn btn-secondary btn-xs" data-action="run-compare-ai-auto">⚡ 临时切自动调度重试</button>`
        : "";
    aiSectionBody = `
      ${errorMsg ? `<div class="ai-dossier-inline-err">${escHtml(errorMsg)}${emptyErrAutoBtn}</div>` : ""}
      <div class="compare-ai-empty">
        <div>
          <h4>AI 深度横向决策（${list.length} 人对比）</h4>
          <p>${escHtml(authHint)}</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" data-action="run-compare-ai">启动 AI 深度对比</button>
      </div>
    `;
  }

  return `
    <div class="compare-workspace">
      <div class="compare-matrix-head">
        <div class="compare-matrix-title">
          <strong>结构化横向对比矩阵（${list.length}/5 位 · 0 Token）</strong>
          <span class="compare-legend"><i class="legend-best"></i>绿色为本行较优项 · <i class="legend-diff"></i>圆点为存在差异项</span>
        </div>
        <div class="compare-matrix-tools">
          <button type="button" class="btn btn-ghost btn-xs" data-action="copy-compare-md">复制 Markdown</button>
          <button type="button" class="btn btn-ghost btn-xs" data-action="export-compare-md">导出 .md</button>
          ${
            decision && canRunAi
              ? `<button type="button" class="btn btn-ghost btn-xs" data-action="refresh-compare-ai">重新 AI PK</button>`
              : ""
          }
        </div>
      </div>

      <div class="compare-matrix-scroll">
        <table class="compare-matrix-table">
          <thead>
            <tr>
              <th class="compare-corner">对比维度</th>
              ${colHeadsHtml}
            </tr>
          </thead>
          <tbody>
            ${tbodyHtml}
          </tbody>
        </table>
      </div>

      <div class="compare-ai-panel">
        ${aiSectionBody}
      </div>
    </div>
  `.trim();
}

/**
 * 4.3 导出多人横向对比与 AI PK 决策 Markdown 报告
 */
export function formatCompareDecisionMarkdown(candidates = [], decision = null, userProfile = {}) {
  const list = (Array.isArray(candidates) ? candidates : [])
    .filter((c) => c && typeof c === "object")
    .slice(0, 5);
  const nowStr = new Date().toISOString().slice(0, 16).replace("T", " ");
  const prof = buildCompactUserProfile(userProfile);

  const lines = [
    "# 寻缘雷达 MatchRadar V5.6 · 多人横向对比决策报告",
    "",
    `- 生成时间：${nowStr}`,
    `- 对比人数：${list.length} 位`,
    `- 参考画像：${prof.my_gender} · ${prof.my_birth_year || "未注"}年 · ${prof.my_height_cm || "未注"}cm · ${prof.my_education} · ${prof.my_city}`,
    "",
    "## 一、结构化横向对比矩阵",
    "",
  ];

  if (list.length) {
    const rows = getCompareMatrixRows(list, userProfile);
    const mdCell = (s) => String(s || "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
    lines.push(`| 对比维度 | ${list.map((c) => mdCell(cleanStr(c.code_name || "嘉宾", 22))).join(" | ")} |`);
    lines.push(`| --- | ${list.map(() => "---").join(" | ")} |`);
    for (const r of rows) {
      lines.push(`| ${mdCell(r.label)} | ${r.cells.map((c) => mdCell(c.text)).join(" | ")} |`);
    }
    lines.push("");
  }

  if (decision && decision.top_pick) {
    lines.push("## 二、AI 深度横向 PK 决策");
    lines.push("");
    lines.push(`> **综合首选：${decision.top_pick.code_name}**`);
    lines.push(`> ${decision.top_pick.why_wins}`);
    lines.push("");

    if (Array.isArray(decision.ranking) && decision.ranking.length) {
      lines.push("### 综合排名拆解");
      lines.push("");
      for (const r of decision.ranking) {
        lines.push(`#### #${r.rank} ${r.code_name}（${r.fit_score}分 · ${r.positioning_tag}）`);
        if (r.pros?.length) lines.push(`- 优势：${r.pros.join("；")}`);
        if (r.cons?.length) lines.push(`- 留意：${r.cons.join("；")}`);
        if (r.key_differentiator) lines.push(`- 差异化亮点：${r.key_differentiator}`);
        lines.push("");
      }
    }

    if (Array.isArray(decision.head_to_head_insights) && decision.head_to_head_insights.length) {
      lines.push("### 横向取舍洞察");
      lines.push("");
      for (const ins of decision.head_to_head_insights) {
        lines.push(`- ${ins}`);
      }
      lines.push("");
    }

    if (decision.action_strategy) {
      lines.push("### 行动推进策略");
      lines.push("");
      if (decision.action_strategy.first_contact_order?.length) {
        lines.push(`- 建议建联顺序：${decision.action_strategy.first_contact_order.join(" → ")}`);
      }
      if (decision.action_strategy.parallel_pacing) {
        lines.push(`- 并行节奏建议：${decision.action_strategy.parallel_pacing}`);
      }
      if (decision.action_strategy.key_decision_question) {
        lines.push(`- 终极取舍一问：${decision.action_strategy.key_decision_question}`);
      }
      lines.push("");
    }
  }

  lines.push("---");
  lines.push("*注：本报告基于已脱敏公开资料生成，仅作理性择偶辅助参考；线下初见请务必选择公共场所并注意防范各类婚恋诈骗。*");
  return lines.join("\n");
}

/* ==================== Pillar ⑤：V5.11.0 免登录 AI 免费体验（每日 2 次）& 本地规则速评降级 ==================== */

export const TRIAL_BIO_DEMO_TEXT =
  "94年男生，身高175，本科学历，在杭州做软件开发，年薪25万左右，有代步车，老家县城父母有退休金。平时比较宅，喜欢打游戏、偶尔爬山。性格慢热直男，不太会说话，但人靠谱老实。要求女生95-00年，160以上，本科以上，工作稳定，性格好不要太作，不接受异地，有眼缘就行，非诚勿扰。";

export const TRIAL_REDFLAG_DEMO_TEXT =
  "自称93年海归金融高管，香港某私募基金副总，身高182，已全款购置市中心大平层与保时捷，但资料未写具体毕业院校和任职公司。刚加微信第二天就频繁嘘寒问暖叫「亲爱的」，拒绝实时视频说「公司涉密不方便」。聊天第三天开始有意无意展示外汇/黄金量化收益截图，说「内部有稳赚窗口，先带你小额投5000试试，攒点未来结婚基金」。";

export function getCachedGuestTrialDossier(fp, userProfile = {}) {
  if (!fp) return null;
  const key = buildDossierCacheKey(fp, userProfile);
  return getLruItem(TRIAL_DOSSIER_CACHE_KEY, key, TRIAL_DOSSIER_CACHE_MAX);
}

export function clearGuestTrialDossierCache() {
  safeStorageRemove(TRIAL_DOSSIER_CACHE_KEY);
}

function buildTrialCandidatePayload(c = {}) {
  const age = c.age || (c.birth_year ? CURRENT_YEAR - Number(c.birth_year) : null);
  const refined = getRefinedProfile(c.fingerprint);
  return {
    id: String(c.fingerprint || "").slice(0, 64),
    nickname: cleanStr(c.code_name || "嘉宾", 40),
    gender: c.gender === "F" ? "女" : c.gender === "M" ? "男" : "未注明",
    age: Number.isFinite(Number(age)) ? Number(age) : null,
    city: cleanStr(c.city || "未注明", 24),
    height_cm: c.height_cm || refined?.height_cm || null,
    weight_kg: c.weight_kg || null,
    degree: cleanStr(c.education || refined?.education || "未注明", 20),
    occupation: cleanStr(c.occupation || refined?.occupation || "未注明", 40),
    income: cleanStr(c.income_text || refined?.income_text || "未注明", 32),
    house_car: cleanStr(c.housing_car || refined?.housing_car || "未注明", 32),
    source: cleanStr(c.source_platform || "", 40),
    bio: cleanStr(c.self_intro || "", 480),
    partner_req: cleanStr(c.req_raw || refined?.req_raw || "", 280),
  };
}

function normalizeGuestProfileAuditResult(raw, candidate, { model = "", cached = false } = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const highlights = cleanStrList(src.highlights || src.pros || src.subtext_signals || [], { maxItems: 5, maxLen: 95 });
  const watchouts = cleanStrList(src.watchouts || src.risks || src.hidden_risks || [], { maxItems: 5, maxLen: 95 });
  const defaultStyles = ["稳重真诚", "轻松共鸣", "高效直球"];
  const rawIces = Array.isArray(src.icebreakers) ? src.icebreakers : [];
  const icebreakers = [];
  for (let i = 0; i < rawIces.length && icebreakers.length < 3; i++) {
    const it = rawIces[i];
    if (typeof it === "string") {
      const msg = cleanStr(it, 200);
      if (msg) icebreakers.push({ style: defaultStyles[icebreakers.length] || `方案 ${icebreakers.length + 1}`, message: msg });
    } else if (it && typeof it === "object") {
      const msg = cleanStr(it.message || it.content || it.text || "", 200);
      if (msg) {
        icebreakers.push({
          style: cleanStr(it.style || it.title || defaultStyles[icebreakers.length] || "稳重真诚", 16),
          message: msg,
        });
      }
    }
  }
  return {
    fp: String(candidate?.fingerprint || ""),
    code_name: cleanStr(candidate?.code_name || "嘉宾", 40),
    summary: cleanStr(src.summary || src.headline || "已完成公开档案背调与破冰建议生成。", 180),
    verdict: cleanStr(src.verdict || "值得进一步了解", 40),
    highlights,
    watchouts,
    icebreakers,
    model: cleanStr(model || "deepseek-v4-flash", 48),
    cached: Boolean(cached),
    isTrial: true,
    isLocalRule: false,
    generated_at: new Date().toISOString(),
  };
}

/**
 * 5.1 免登录免费体验：单人背调与 3 套破冰话术 (POST /api/ai/trial action=profile_audit)
 */
export async function runGuestProfileAuditTrial(candidate, userProfile = {}, { forceRefresh = false } = {}) {
  if (!candidate || typeof candidate !== "object" || !String(candidate.fingerprint || "").trim()) {
    return { ok: false, code: "INVALID_CANDIDATE", message: "缺少有效候选嘉宾信息。", quota: getCachedGuestTrialStatus() };
  }
  const fp = String(candidate.fingerprint).trim();
  if (!forceRefresh) {
    const localCached = getCachedGuestTrialDossier(fp, userProfile);
    if (localCached && localCached.summary) {
      return {
        ok: true,
        fromCache: true,
        cached: true,
        model: localCached.model || "deepseek-v4-flash",
        trialDossier: localCached,
        quota: getCachedGuestTrialStatus(),
      };
    }
  }

  const res = await callGuestAiTrial("profile_audit", {
    candidate: buildTrialCandidatePayload(candidate),
    my_profile: buildCompactUserProfile(userProfile),
  });

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      code: res.code,
      keyNotConfigured: Boolean(res.keyNotConfigured),
      rateLimited: Boolean(res.rateLimited),
      fallbackNeeded: Boolean(res.fallbackNeeded),
      message: res.message,
      detail: res.detail || "",
      quota: res.quota || getCachedGuestTrialStatus(),
    };
  }

  const normalized = normalizeGuestProfileAuditResult(res.result, candidate, {
    model: res.model,
    cached: res.cached,
  });
  setLruItem(TRIAL_DOSSIER_CACHE_KEY, buildDossierCacheKey(fp, userProfile), normalized, TRIAL_DOSSIER_CACHE_MAX);

  return {
    ok: true,
    fromCache: false,
    cached: Boolean(res.cached),
    model: normalized.model,
    trialDossier: normalized,
    quota: res.quota || getCachedGuestTrialStatus(),
  };
}

/**
 * 5.2 本地规则速评（0 门槛 · 非 AI）：当免登录额度用完或通道暂忙时提供诚实透明的规则化速评与模板话术
 */
export function buildLocalRuleProfileAudit(candidate = {}, userProfile = {}) {
  const m = candidate?.match || {};
  const r = candidate?.risk || {};
  const city = cleanStr(candidate.city || "同城", 18);
  const edu = !isMissingField(candidate.education) ? cleanStr(candidate.education, 16) : "";
  const occ = !isMissingField(candidate.occupation) ? cleanStr(candidate.occupation, 24) : "";
  const hc = !isMissingField(candidate.housing_car) ? cleanStr(candidate.housing_car, 24) : "";
  const bio = cleanStr(candidate.self_intro || "", 260);
  const req = cleanStr(candidate.req_raw || "", 180);

  const highlights = [];
  if (m.gender_compatible && Number.isFinite(Number(m.mutual_score))) {
    highlights.push(`双向匹配综合分 ${Math.round(m.mutual_score)} 分（正向合意 ${Math.round(m.forward_score || 0)} · 反向达标 ${Math.round(m.reverse_score || 0)}）。`);
  }
  for (const note of (m.forward_notes || []).slice(0, 2)) {
    if (/符合|达标|同城|命中/.test(note)) highlights.push(cleanStr(note, 80));
  }
  if (Number(candidate.is_tizhi) === 1) highlights.push("岗位属体制内/国企/高校医疗等相对稳定序列，工作节奏通常更规律。");
  if (hc && /有房|购房/.test(hc)) highlights.push(`已披露房车信息（${hc}），现实落地基础较清晰。`);
  if (!highlights.length) highlights.push("公开档案基础维度完整，可作为同城优先了解候选人。");

  const watchouts = [];
  for (const warn of (m.reverse_warnings || []).slice(0, 3)) {
    watchouts.push(`反向门槛提醒：${cleanStr(warn, 75)}`);
  }
  const missing = [];
  if (isMissingField(candidate.height_cm)) missing.push("身高");
  if (isMissingField(candidate.income_text)) missing.push("收入");
  if (isMissingField(candidate.housing_car)) missing.push("房车");
  if (missing.length) watchouts.push(`公开帖未写明「${missing.join("、")}」，初聊熟悉后可结合生活规划自然核实。`);
  if (r.level === "high" || r.level === "medium") {
    watchouts.push(`风险扫描标记为「${r.level === "high" ? "高风险" : "需核验"}」，严禁任何转账投资或线下高价红娘付费。`);
  }
  if (!watchouts.length) watchouts.push("未检出明显硬性门槛冲突，仍建议线上交流后优先约白天公共场所短见面核实。");

  const hobbyMatch = bio.match(/(爬山|徒步|羽毛球|跑步|健身|阅读|读书|摄影|旅行|美食|做饭|咖啡|电影|猫|狗|露营|滑雪|音乐)/);
  const hobbyWord = hobbyMatch ? hobbyMatch[1] : "";
  const myCity = cleanStr(userProfile?.my_city || city, 14);
  const myAge = userProfile?.my_birth_year ? `${String(userProfile.my_birth_year).slice(-2)}年` : "";
  const myEdu = EDU_LABELS[Number(userProfile?.my_edu_level || 0)] || "";
  const myIntroBrief = [myAge, myEdu, myCity ? `在${myCity}工作` : ""].filter(Boolean).join("、") || "目前也在认真脱单";

  const icebreakers = [
    {
      style: "稳重真诚",
      message: `你好呀，看到你在${city}的征婚帖感觉很真诚。我这边${myIntroBrief}，平时生活节奏比较规律，想问下方便互相简单认识了解一下吗？`,
    },
    {
      style: "轻松共鸣",
      message: hobbyWord
        ? `你好！刷到你的介绍发现你也喜欢${hobbyWord}，挺难得遇到同频的。我平时在${myCity}也常关注这方面，方便交个朋友聊聊吗？`
        : `你好！看你的自我介绍写得挺踏实${occ ? `，对${occ}的日常也挺好奇的` : ""}。我${myIntroBrief}，不知道平时周末你一般怎么放松？`,
    },
    {
      style: "高效直球",
      message: `你好，我是认真奔着长期稳定关系来的，${myIntroBrief}${edu ? `，看你在${city}且条件挺契合` : ""}${req ? "，也仔细看过你的期待" : ""}。如果不介意，我们可以先交换一下近期生活状态看看合不合拍？`,
    },
  ];

  const score = Number(m.mutual_score || 0);
  const verdict = r.level === "high"
    ? "本地规则速评：需重点核验风险"
    : score >= 80
      ? "本地规则速评：硬条件契合度高，建议优先建联"
      : score >= 65
        ? "本地规则速评：具备基础匹配度，可破冰了解"
        : "本地规则速评：存在部分条件差异，按需交流";

  return {
    fp: String(candidate?.fingerprint || ""),
    code_name: cleanStr(candidate?.code_name || "嘉宾", 40),
    summary: `基于你当前的本地择偶画像与该嘉宾公开档案完成 0 门槛规则速评（非 AI 生成）。${m.gender_compatible ? `当前双向综合分 ${Math.round(score)} 分。` : ""}`,
    verdict,
    highlights: highlights.slice(0, 4),
    watchouts: watchouts.slice(0, 4),
    icebreakers,
    model: "本地规则引擎（0门槛）",
    cached: false,
    isTrial: false,
    isLocalRule: true,
    generated_at: new Date().toISOString(),
  };
}

/**
 * 5.3 渲染抽屉内「免登录免费 AI 体验」背调卡片（含 429/503 降级与本地规则速评）
 */
export function renderGuestTrialDossierHtml(
  trialDossier,
  candidate = {},
  {
    quota = null,
    loading = false,
    errorInfo = null,
    localAudit = null,
    isAiConnected = false,
  } = {}
) {
  const fp = escHtml(candidate?.fingerprint || trialDossier?.fp || "");
  const q = quota || getCachedGuestTrialStatus();
  const cloudReady = Boolean(q?.runtime_ready);
  const limit = Number.isFinite(Number(q?.daily_visitor_limit)) ? Number(q.daily_visitor_limit) : 2;
  const remaining = Number.isFinite(Number(q?.visitor_remaining)) ? Number(q.visitor_remaining) : limit;

  if (loading) {
    return `
      <div class="ai-dossier-card is-loading is-guest-trial" data-dossier-fp="${fp}">
        <div class="ai-dossier-head">
          <div class="ai-dossier-title-group">
            <span class="ai-dossier-badge is-trial">${cloudReady ? "✨ 免登录免费体验 · AI 背调分析中" : "⚡ 免登录极速诊断 · 分析中"}</span>
            <span class="ai-dossier-sub">正在脱敏分析该嘉宾公开资料亮点、避坑核验点与 3 套可复制破冰话术…</span>
          </div>
        </div>
        <div class="ai-dossier-skeleton">
          <div class="ai-skel-line w-85"></div>
          <div class="ai-skel-line w-65"></div>
          <div class="ai-skel-grid">
            <div class="ai-skel-box"></div>
            <div class="ai-skel-box"></div>
          </div>
        </div>
      </div>
    `.trim();
  }

  // 渲染 429 / 503 的温和降级提示卡；若为 TRIAL_KEY_NOT_CONFIGURED 则零报错直出本地极速诊断
  const showFallbackAlert = Boolean(errorInfo && !errorInfo.keyNotConfigured);
  const fallbackAlertHtml = showFallbackAlert
    ? `
      <div class="ai-trial-fallback-box" role="alert">
        <div class="ai-trial-fallback-head">
          <span class="ai-dossier-badge is-warn">${errorInfo.rateLimited ? "今日免费体验额度已用完" : "免费体验通道暂忙"}</span>
          <p class="ai-trial-fallback-msg">${escHtml(errorInfo.message || "当前暂无法调用免登录 AI 体验，可先查看本地规则速评或登录从简账号继续。")}</p>
        </div>
        <div class="ai-trial-fallback-actions">
          ${!localAudit ? `<button type="button" class="btn btn-outline btn-xs" data-action="run-local-audit" data-fp="${fp}">📋 本地规则速评（0门槛立看）</button>` : ""}
          <button type="button" class="btn btn-primary btn-xs" data-action="trigger-sso-login" data-fp="${fp}">一键授权从简账号继续</button>
        </div>
      </div>
    `.trim()
    : "";

  const activeData = trialDossier || localAudit;

  if (!activeData) {
    if (!cloudReady) {
      return `
        <div class="ai-dossier-card is-empty is-guest-trial" data-dossier-fp="${fp}">
          <div class="ai-dossier-empty-top">
            <div>
              <div class="ai-dossier-kicker">⚡ 免登录 · 本地极速诊断（登录从简解锁云端大模型）</div>
              <h4 class="ai-dossier-empty-title">无需登录，秒出结构化匹配速评、避坑提醒 &amp; 3 套破冰话术</h4>
              <p class="ai-dossier-empty-desc">结合你的择偶画像与该嘉宾公开资料，即时拆解匹配亮点、待核实空白与可直接复制的破冰开场白；登录从简账号可升级云端深度大模型。</p>
            </div>
          </div>
          <div class="ai-dossier-empty-foot">
            <span class="ai-cost-hint">本地规则引擎 · 免登录即用</span>
            <div class="ai-trial-empty-btns">
              <button type="button" class="btn btn-outline btn-sm" data-action="open-ai-auth" data-fp="${fp}">登录升级云端 AI</button>
              <button type="button" class="btn btn-primary btn-sm" data-action="run-dossier" data-fp="${fp}">
                ⚡ 免登录极速背调 &amp; 破冰
              </button>
            </div>
          </div>
        </div>
      `.trim();
    }

    const quotaText = remaining > 0
      ? `✨ 免登录 AI 免费体验 · 今日剩余 ${remaining}/${limit} 次（同嘉宾 24h 命中缓存不扣次）`
      : `今日 ${limit}/${limit} 次免登录体验已用完 · 可用本地规则速评或登录从简继续`;
    return `
      <div class="ai-dossier-card is-empty is-guest-trial" data-dossier-fp="${fp}">
        ${fallbackAlertHtml}
        <div class="ai-dossier-empty-top">
          <div>
            <div class="ai-dossier-kicker">✨ 免登录 AI 免费体验 · 深度背调与破冰</div>
            <h4 class="ai-dossier-empty-title">无需登录，一键看透资料亮点、避坑提示 &amp; 3 套高情商开场白</h4>
            <p class="ai-dossier-empty-desc">自动脱敏手机号与微信号，结合你的择偶画像拆解匹配亮点、潜在门槛与可直接复制发送的破冰话术。</p>
          </div>
        </div>
        <div class="ai-dossier-empty-foot">
          <span class="ai-cost-hint tabular">${escHtml(quotaText)}</span>
          <div class="ai-trial-empty-btns">
            ${remaining <= 0 ? `<button type="button" class="btn btn-outline btn-sm" data-action="run-local-audit" data-fp="${fp}">本地规则速评</button>` : ""}
            <button type="button" class="btn btn-primary btn-sm" data-action="run-dossier" data-fp="${fp}">
              ${remaining > 0 ? "✨ 免登录 AI 背调 & 破冰" : "登录从简解锁深度槽"}
            </button>
          </div>
        </div>
      </div>
    `.trim();
  }

  const isLocal = Boolean(activeData.isLocalRule);
  const highlights = Array.isArray(activeData.highlights) ? activeData.highlights : [];
  const watchouts = Array.isArray(activeData.watchouts) ? activeData.watchouts : [];
  const ices = Array.isArray(activeData.icebreakers) ? activeData.icebreakers : [];

  const renderBullets = (arr, emptyTxt, cls) =>
    arr.length
      ? `<ul class="ai-dossier-list ${cls}">${arr.map((x) => `<li>${escHtml(x)}</li>`).join("")}</ul>`
      : `<p class="ai-dossier-muted">${escHtml(emptyTxt)}</p>`;

  const iceHtml = ices.length
    ? `<div class="ai-icebreaker-grid">${ices
        .map(
          (ice, idx) => `
        <div class="ai-icebreaker-card">
          <div class="ai-icebreaker-head">
            <div class="ai-icebreaker-tags">
              <span class="ai-ice-style">${escHtml(ice.style || `方案 ${idx + 1}`)}</span>
              ${isLocal ? `<span class="ai-ice-tag">规则模板</span>` : `<span class="ai-ice-tag">AI 定制</span>`}
            </div>
            <button type="button" class="btn btn-ghost btn-xs ai-copy-ice-btn" data-copy-trial-ice-idx="${idx}" data-trial-ice-source="${isLocal ? "local" : "trial"}" data-fp="${fp}">复制话术</button>
          </div>
          <p class="ai-icebreaker-msg">${escHtml(ice.message || "")}</p>
        </div>
      `
        )
        .join("")}</div>`
    : `<p class="ai-dossier-muted">暂无破冰话术。</p>`;

  const topRibbonHtml = isLocal
    ? `
      <div class="ai-trial-top-ribbon is-local">
        <span class="ai-trial-ribbon-text">⚡ 本地规则引擎 · 免登录即用</span>
        <button type="button" class="btn-link-subtle" data-action="open-ai-auth" data-fp="${fp}">登录从简账号升级云端深度 AI →</button>
      </div>
    `
    : `
      <div class="ai-trial-top-ribbon">
        <span class="ai-trial-ribbon-text tabular">✨ 免登录 AI 免费体验 · 今日剩余 <strong>${remaining}/${limit}</strong> 次${activeData.cached ? " · 命中缓存不扣次" : ""}</span>
        ${!isAiConnected ? `<button type="button" class="btn-link-subtle" data-action="open-ai-auth" data-fp="${fp}">登录从简解锁不限量与深度模型 →</button>` : ""}
      </div>
    `;

  return `
    <div class="ai-dossier-card is-ready is-guest-trial${isLocal ? " is-local-fallback" : ""}" data-dossier-fp="${fp}">
      ${fallbackAlertHtml}
      ${topRibbonHtml}
      <div class="ai-dossier-head">
        <div class="ai-dossier-title-group">
          <div class="ai-dossier-verdict-row">
            <span class="ai-dossier-badge ${isLocal ? "is-worth" : "is-trial"}">${escHtml(activeData.verdict || "AI 体验背调结论")}</span>
            <span class="ai-dossier-meta">${escHtml(activeData.model || "deepseek-v4-flash")}</span>
          </div>
          <p class="ai-dossier-headline">${escHtml(activeData.summary || "")}</p>
        </div>
      </div>

      <div class="ai-dossier-section">
        <div class="ai-dd-grid">
          <div class="ai-dd-box">
            <div class="ai-dd-label">背调亮点与契合信号</div>
            ${renderBullets(highlights, "可重点关注档案中的同城与生活节奏信息", "is-signal")}
          </div>
          <div class="ai-dd-box">
            <div class="ai-dd-label">避坑提醒与核实要点</div>
            ${renderBullets(watchouts, "暂未检出明显高危风险，保持正常交流节奏即可", "is-risk")}
          </div>
        </div>
      </div>

      <div class="ai-dossier-section">
        <h5 class="ai-dossier-sec-title">3 套一键可复制破冰话术</h5>
        ${iceHtml}
      </div>

      <div class="ai-trial-drawer-foot">
        <span class="muted-small">还想改写自己的相亲介绍，或体检聊天记录是否疑似婚托/杀猪盘？</span>
        <button type="button" class="btn btn-outline btn-xs" data-open-trial-studio="redflag_check">✨ 打开免费 AI 诊断/避坑工坊</button>
      </div>
    </div>
  `.trim();
}

/* ---------- 5.4 弹窗工坊 Tab 1：相亲介绍改写 (bio_polish) ---------- */
function normalizeBioPolishResult(raw, { model = "", cached = false } = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const scoreNum = Number(src.score);
  const score = Number.isFinite(scoreNum) ? Math.max(0, Math.min(100, Math.round(scoreNum))) : 72;

  const rawIssues = Array.isArray(src.issues) ? src.issues : [];
  const issues = [];
  for (const it of rawIssues) {
    if (typeof it === "string") {
      const s = cleanStr(it, 120);
      if (s) issues.push({ title: `失分点 ${issues.length + 1}`, reason: s });
    } else if (it && typeof it === "object") {
      const title = cleanStr(it.title || it.point || `失分点 ${issues.length + 1}`, 36);
      const reason = cleanStr(it.reason || it.detail || it.desc || "", 150);
      if (title || reason) issues.push({ title, reason });
    }
    if (issues.length >= 4) break;
  }

  const defaultStyles = ["真诚稳重版", "轻松亲和版"];
  const rawRewrites = Array.isArray(src.rewrites) ? src.rewrites : [];
  const rewrites = [];
  for (let i = 0; i < rawRewrites.length && rewrites.length < 3; i++) {
    const rw = rawRewrites[i];
    if (typeof rw === "string") {
      const content = cleanStr(rw, 500);
      if (content) rewrites.push({ style: defaultStyles[rewrites.length] || `改写版 ${rewrites.length + 1}`, title: "可直接发帖", content });
    } else if (rw && typeof rw === "object") {
      const content = cleanStr(rw.content || rw.text || rw.bio || "", 550);
      if (content) {
        rewrites.push({
          style: cleanStr(rw.style || defaultStyles[rewrites.length] || `版本 ${rewrites.length + 1}`, 24),
          title: cleanStr(rw.title || "可直接发帖使用", 40),
          content,
        });
      }
    }
  }

  const tips = cleanStrList(src.tips || src.suggestions || [], { maxItems: 5, maxLen: 100 });
  return {
    score,
    issues,
    rewrites,
    tips,
    model: cleanStr(model || "deepseek-v4-flash", 48),
    cached: Boolean(cached),
    isLocalRule: false,
  };
}

export async function runGuestBioPolishTrial({ rawBio = "", gender = "", city = "", targetStyle = "" } = {}) {
  const cleaned = maskPii(String(rawBio || "").trim());
  if (cleaned.length < 15) {
    return {
      ok: false,
      status: 400,
      code: "BIO_TOO_SHORT",
      message: "请至少粘贴 15 字以上的自我介绍，方便给出精准诊断与改写。",
      quota: getCachedGuestTrialStatus(),
    };
  }
  if (cleaned.length > 2900) {
    return {
      ok: false,
      status: 400,
      code: "INPUT_TOO_LONG",
      message: "单次输入请控制在 2900 字以内。",
      quota: getCachedGuestTrialStatus(),
    };
  }

  const res = await callGuestAiTrial("bio_polish", {
    raw_bio: cleaned,
    gender: cleanStr(gender, 12),
    city: cleanStr(city, 24),
    target_style: cleanStr(targetStyle, 24),
  });

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      code: res.code,
      keyNotConfigured: Boolean(res.keyNotConfigured),
      rateLimited: Boolean(res.rateLimited),
      fallbackNeeded: Boolean(res.fallbackNeeded),
      message: res.message,
      detail: res.detail || "",
      quota: res.quota || getCachedGuestTrialStatus(),
    };
  }

  return {
    ok: true,
    cached: Boolean(res.cached),
    model: res.model,
    result: normalizeBioPolishResult(res.result, { model: res.model, cached: res.cached }),
    quota: res.quota || getCachedGuestTrialStatus(),
  };
}

export function buildLocalBioPolishFallback(rawBio = "", { city = "" } = {}) {
  const text = maskPii(String(rawBio || "").trim());
  const issues = [];
  let score = 74;

  if (/直男|不太会说话|比较宅|无趣|内向|社恐|老实/.test(text)) {
    score -= 10;
    issues.push({
      title: "自我矮化标签拉低第一印象",
      reason: "出现「直男 / 比较宅 / 不太会说话」等负向标签，容易让对方预判沟通成本高；建议改为具体生活场景（如「节奏规律、偏好一对一深度交流」）。",
    });
  }
  if (/不要太作|非诚勿扰|别来|不接受.*不接受|眼缘就行/.test(text)) {
    score -= 9;
    issues.push({
      title: "防御式否定句式显得生硬",
      reason: "「不要太作 / 非诚勿扰」会带来审视感，且「有眼缘就行」缺乏可匹配锚点；建议改为正向期待（如「希望彼此遇事有商有量、能一起经营小家」）。",
    });
  }
  if (text.length < 90) {
    score -= 8;
    issues.push({
      title: "生活画面感偏少，难以引发开场话题",
      reason: "目前字数偏短，缺少周末安排、饮食/运动习惯或未来 2–3 年定居规划，对方刷到后不知如何破冰。",
    });
  }
  if (!/(周末|平时|喜欢|爱好|运动|做饭|旅行|电影|阅读|猫|狗)/.test(text)) {
    score -= 6;
    issues.push({
      title: "缺少破冰钩子（共同爱好/日常细节）",
      reason: "补上 1–2 个具体且轻松的日常爱好，能让合拍的人立刻找到自然切入的话题。",
    });
  }
  if (issues.length < 3) {
    issues.push({
      title: "择偶期待建议区分「底线」与「加分项」",
      reason: "把硬性底线控制在 2–3 条以内（如城市定居、婚育节奏），其余写成加分偏好，双向匹配率通常会显著提高。",
    });
  }

  const cityHint = cleanStr(city, 16) || (text.match(/(北京|上海|杭州|广州|深圳|成都|武汉|南京|苏州|西安|重庆|温州)/)?.[1] || "本城");
  const coreSnippet = text.replace(/非诚勿扰|不要太作/g, "").slice(0, 120);

  return {
    score: Math.max(42, Math.min(88, score)),
    issues: issues.slice(0, 3),
    rewrites: [
      {
        style: "本地规则模板 · 真诚稳重版",
        title: "去防御词 + 增加生活温度（可直接微调发帖）",
        content: `你好，目前在${cityHint}稳定工作生活，真诚寻找可以步入婚姻的长期伴侣。\n【关于我】${coreSnippet}${coreSnippet.length >= 120 ? "…" : ""}。平时生活规律，情绪稳定，遇事习惯沟通解决，重视家庭责任感。\n【关于你】希望我们在${cityHint}同城发展，三观合拍、真诚坦率、愿意彼此双向奔赴；如果你也期待一段踏实温暖的长期关系，欢迎私信交换基础信息认识一下。`,
      },
      {
        style: "本地规则模板 · 轻松破冰版",
        title: "留出聊天钩子 + 降低陌生感",
        content: `坐标${cityHint}，想认真认识一位能聊到一起、也能一起吃很多顿饭的队友。\n我的情况：${coreSnippet.slice(0, 95)}${coreSnippet.length > 95 ? "…" : ""}。工作时专注靠谱，下班后喜欢把日常过得舒服自在。\n期待的你：性格温和好沟通、对未来有清晰规划，不画大饼也不敷衍。如果觉得眼缘和节奏合拍，欢迎带着简单自我介绍来打个招呼～`,
      },
    ],
    tips: [
      "当前为 0 门槛本地规则诊断模板（非 AI 生成），登录从简账号即可解锁 AI 按你原文逐句深度润色。",
      "发帖时建议附 1–2 张自然光半身生活照，并隐去公司工牌与住址门牌等隐私细节。",
    ],
    model: "本地规则诊断（0门槛）",
    cached: false,
    isLocalRule: true,
  };
}

export function renderBioPolishResultHtml(result, { quota = null, cached = false, isLocalRule = false } = {}) {
  if (!result) return "";
  const q = quota || getCachedGuestTrialStatus();
  const limit = Number.isFinite(Number(q?.daily_visitor_limit)) ? Number(q.daily_visitor_limit) : 2;
  const remaining = Number.isFinite(Number(q?.visitor_remaining)) ? Number(q.visitor_remaining) : limit;
  const score = Math.max(0, Math.min(100, Math.round(Number(result.score || 70))));
  const scoreTone = score >= 80 ? "is-good" : score >= 62 ? "is-mid" : "is-warn";

  const issuesHtml = (result.issues || [])
    .map(
      (it, idx) => `
      <div class="trial-issue-item">
        <div class="trial-issue-title"><span class="trial-issue-idx">${idx + 1}</span>${escHtml(it.title)}</div>
        ${it.reason ? `<p class="trial-issue-reason">${escHtml(it.reason)}</p>` : ""}
      </div>
    `
    )
    .join("");

  const rewritesHtml = (result.rewrites || [])
    .map(
      (rw, idx) => `
      <div class="trial-rewrite-card">
        <div class="trial-rewrite-head">
          <div class="trial-rewrite-meta">
            <span class="ai-ice-style">${escHtml(rw.style || `改写版 ${idx + 1}`)}</span>
            ${rw.title ? `<span class="ai-ice-tag">${escHtml(rw.title)}</span>` : ""}
          </div>
          <button type="button" class="btn btn-outline btn-xs" data-copy-trial-text="${escHtml(rw.content)}">一键复制发帖</button>
        </div>
        <div class="trial-rewrite-body">${escHtml(rw.content)}</div>
      </div>
    `
    )
    .join("");

  const tipsHtml = (result.tips || []).length
    ? `<div class="trial-tips-box"><div class="trial-sec-label">实操加分建议</div><ul class="ai-dossier-list is-signal">${result.tips.map((t) => `<li>${escHtml(t)}</li>`).join("")}</ul></div>`
    : "";

  return `
    <div class="trial-result-shell">
      <div class="trial-result-top">
        <div class="trial-score-block ${scoreTone}">
          <span class="trial-score-num tabular">${score}</span>
          <span class="trial-score-unit">/100 吸引力评分</span>
        </div>
        <div class="trial-result-meta-col">
          <span class="ai-dossier-badge ${isLocalRule ? "is-worth" : "is-trial"}">
            ${isLocalRule ? "⚡ 本地规则引擎 · 免登录即用" : `✨ 免登录 AI 免费体验 · 今日剩余 ${remaining}/${limit} 次${cached ? " · 命中缓存" : ""}`}
          </span>
          ${isLocalRule
            ? `<button type="button" class="btn-link-subtle" data-trial-open-auth="1">登录从简账号升级云端深度 AI →</button>`
            : `<span class="muted-small">模型：${escHtml(result.model || "deepseek-v4-flash")}</span>`}
        </div>
      </div>

      <div class="trial-sec-block">
        <div class="trial-sec-label">核心失分诊断（${(result.issues || []).length} 处）</div>
        <div class="trial-issues-list">${issuesHtml || `<p class="ai-dossier-muted">原文结构较完整，可参考下方改写进一步提升亲和力。</p>`}</div>
      </div>

      <div class="trial-sec-block">
        <div class="trial-sec-label">可直接发帖的改写版本（${(result.rewrites || []).length} 套）</div>
        <div class="trial-rewrites-list">${rewritesHtml}</div>
      </div>

      ${tipsHtml}
    </div>
  `.trim();
}

/* ---------- 5.5 弹窗工坊 Tab 2：资料/聊天避坑体检 (redflag_check) ---------- */
function normalizeRedflagResult(raw, { model = "", cached = false } = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const rawLevel = String(src.risk_level || "中").trim();
  const risk_level = rawLevel.includes("高") ? "高" : rawLevel.includes("低") ? "低" : "中";
  const rawSignals = Array.isArray(src.signals) ? src.signals : [];
  const signals = [];
  for (const s of rawSignals) {
    if (typeof s === "string") {
      const txt = cleanStr(s, 140);
      if (txt) signals.push({ type: "核验疑点", evidence: txt, advice: "建议结合线下实名与客观背景交叉核实。" });
    } else if (s && typeof s === "object") {
      const type = cleanStr(s.type || s.category || "风险信号", 28);
      const evidence = cleanStr(s.evidence || s.detail || s.desc || "", 150);
      const advice = cleanStr(s.advice || s.suggestion || "", 120);
      if (type || evidence) signals.push({ type, evidence, advice });
    }
    if (signals.length >= 6) break;
  }
  const verify_questions = cleanStrList(src.verify_questions || src.questions || [], { maxItems: 4, maxLen: 120 });
  return {
    risk_level,
    risk_summary: cleanStr(src.risk_summary || src.summary || "已完成资料/聊天避坑体检，请重点关注以下核验项。", 180),
    signals,
    verify_questions,
    bottom_line: cleanStr(
      src.bottom_line || "任何阶段只要涉及理财/虚拟币/博彩/借钱转账、拒绝视频却急于确立关系、或引导高价付费红娘，请立即拉黑止损。",
      160
    ),
    model: cleanStr(model || "deepseek-v4-flash", 48),
    cached: Boolean(cached),
    isLocalRule: false,
  };
}

export async function runGuestRedflagCheckTrial({ rawText = "", contextType = "资料或聊天片段" } = {}) {
  const cleaned = maskPii(String(rawText || "").trim());
  if (cleaned.length < 15) {
    return {
      ok: false,
      status: 400,
      code: "TEXT_TOO_SHORT",
      message: "请至少粘贴 15 字以上的对方资料或聊天片段，方便识别具体疑点。",
      quota: getCachedGuestTrialStatus(),
    };
  }
  if (cleaned.length > 2900) {
    return {
      ok: false,
      status: 400,
      code: "INPUT_TOO_LONG",
      message: "单次输入请控制在 2900 字以内。",
      quota: getCachedGuestTrialStatus(),
    };
  }

  const res = await callGuestAiTrial("redflag_check", {
    raw_text: cleaned,
    context_type: cleanStr(contextType, 28),
  });

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      code: res.code,
      keyNotConfigured: Boolean(res.keyNotConfigured),
      rateLimited: Boolean(res.rateLimited),
      fallbackNeeded: Boolean(res.fallbackNeeded),
      message: res.message,
      detail: res.detail || "",
      quota: res.quota || getCachedGuestTrialStatus(),
    };
  }

  return {
    ok: true,
    cached: Boolean(res.cached),
    model: res.model,
    result: normalizeRedflagResult(res.result, { model: res.model, cached: res.cached }),
    quota: res.quota || getCachedGuestTrialStatus(),
  };
}

export function buildLocalRedflagFallback(rawText = "") {
  const text = maskPii(String(rawText || "").trim());
  const signals = [];
  let riskScore = 0;

  const rules = [
    {
      re: /(外汇|黄金|量化|虚拟币|USDT|比特币|期货|私募|内幕|漏洞|稳赚|收益率|带你投|小额试|结婚基金|充值|理财平台|博彩|竞猜)/i,
      score: 60,
      type: "高危·杀猪盘金融诱导",
      advice: "高度符合「情感铺垫 + 投资带单」杀猪盘剧本，严禁下载任何对方发来的 App 或转账充值，建议立即止损拉黑。",
    },
    {
      re: /(拒绝视频|不方便视频|涉密|军官|部队|保密单位|摄像头坏|在国外出差|香港.*金融|新加坡.*高管)/i,
      score: 30,
      type: "身份核验回避信号",
      advice: "以「涉密 / 不方便视频」回避实时核验是网恋诈骗高频借口；未完成真实视频与线下公共场所核验前切勿投入感情或金钱。",
    },
    {
      re: /(亲爱的|宝贝|老婆|老公|结婚基金|注定|灵魂伴侣|刚加.*就|第[二三]天.*暧昧)/i,
      score: 20,
      type: "异常加速情感操控（Love Bombing）",
      advice: "刚认识极短时间即高频亲密称呼并画未来大饼，属于典型降低防备话术，务必放慢节奏冷静观察。",
    },
    {
      re: /(红娘|门店|线下老师|VIP会员|签约|服务费|包成功|先交定金|珍爱|佳缘|百合)/i,
      score: 35,
      type: "高价商业婚介引流疑点",
      advice: "警惕免费引流转线下封闭推销高价套餐（常伴随情绪施压或托儿）；任何到店前不透明收费一律婉拒。",
    },
    {
      re: /(保时捷|法拉利|大平层|全款.*套|千万|海归高管|副总|董事长)/i,
      score: 18,
      type: "高配人设与细节缺口",
      advice: "超高配光环若伴随「无具体院校/无明确公司/社交轨迹空白」，需防盗图包装人设，切忌被光环滤镜影响判断。",
    },
  ];

  for (const rule of rules) {
    const m = text.match(rule.re);
    if (m) {
      riskScore += rule.score;
      signals.push({
        type: rule.type,
        evidence: `文本检出关键词「${m[0]}」及相关语境`,
        advice: rule.advice,
      });
    }
  }

  const risk_level = riskScore >= 50 ? "高" : riskScore >= 20 ? "中" : "低";
  const risk_summary =
    risk_level === "高"
      ? "本地反诈规则检出明显高危信号（疑似杀猪盘投资诱导或商业婚托套路），强烈建议提高警惕并立即停止资金/隐私交互。"
      : risk_level === "中"
        ? "本地反诈规则检出部分需重点核验的异常特征，建议先放慢节奏、完成实时视频与工作生活轨迹交叉验证。"
        : "本地反诈规则未检出典型高危诈骗关键词（非 AI 语义深审），常规交友仍请守住不转账、白天公共场所见面的底线。";

  return {
    risk_level,
    risk_summary,
    signals: signals.length
      ? signals
      : [{ type: "常规核验提醒", evidence: "未命中高频金融诈骗与婚托关键词", advice: "仍建议核实单身状态、工作真实性及线下日常一致性。" }],
    verify_questions: [
      "平时下班方便打个 3 分钟实时视频聊两句吗？声音和面对面感觉比打字更真实。",
      "看你提到在某行业/某城市发展，平时通勤一般在哪一片区？周末常去哪些熟悉的店？",
      "我交友有个原则是感情和金钱完全分开，不聊任何投资理财副业，你也认同这种纯粹一点的相处方式吧？",
    ],
    bottom_line:
      "反诈铁律：凡是网恋阶段提到投资/虚拟币/博彩/借钱周转、或以涉密为由长期拒绝实时视频与公共场所见面的，100% 立即止损！",
    model: "本地反诈规则速检（0门槛）",
    cached: false,
    isLocalRule: true,
  };
}

export function renderRedflagResultHtml(result, { quota = null, cached = false, isLocalRule = false } = {}) {
  if (!result) return "";
  const q = quota || getCachedGuestTrialStatus();
  const limit = Number.isFinite(Number(q?.daily_visitor_limit)) ? Number(q.daily_visitor_limit) : 2;
  const remaining = Number.isFinite(Number(q?.visitor_remaining)) ? Number(q.visitor_remaining) : limit;

  const level = result.risk_level || "中";
  const levelCls = level === "高" ? "is-high" : level === "低" ? "is-low" : "is-med";
  const levelLabel = level === "高" ? "高风险预警" : level === "低" ? "低风险 · 常规核验" : "中风险 · 建议核实";

  const signalsHtml = (result.signals || [])
    .map(
      (s) => `
      <div class="trial-signal-item">
        <div class="trial-signal-type">${escHtml(s.type || "核验疑点")}</div>
        ${s.evidence ? `<div class="trial-signal-ev">依据：${escHtml(s.evidence)}</div>` : ""}
        ${s.advice ? `<div class="trial-signal-adv">建议：${escHtml(s.advice)}</div>` : ""}
      </div>
    `
    )
    .join("");

  const questionsHtml = (result.verify_questions || [])
    .map(
      (qText, idx) => `
      <div class="trial-vq-row">
        <div class="trial-vq-copy">
          <span class="trial-vq-idx">Q${idx + 1}</span>
          <span class="trial-vq-text">${escHtml(qText)}</span>
        </div>
        <button type="button" class="btn btn-ghost btn-xs" data-copy-trial-text="${escHtml(qText)}">复制</button>
      </div>
    `
    )
    .join("");

  return `
    <div class="trial-result-shell">
      <div class="trial-risk-banner ${levelCls}">
        <div class="trial-risk-head">
          <span class="trial-risk-pill ${levelCls}">${escHtml(levelLabel)}</span>
          <span class="trial-risk-quota tabular">
            ${isLocalRule ? "⚡ 本地规则引擎 · 免登录即用" : `✨ 免登录 AI 体检 · 今日剩余 ${remaining}/${limit} 次${cached ? " · 命中缓存" : ""}`}
          </span>
        </div>
        <p class="trial-risk-summary">${escHtml(result.risk_summary || "")}</p>
        ${isLocalRule ? `<div style="margin-top:6px;"><button type="button" class="btn-link-subtle" data-trial-open-auth="1">登录从简账号升级云端深度 AI 语义体检 →</button></div>` : ""}
      </div>

      <div class="trial-sec-block">
        <div class="trial-sec-label">检出的疑点与矛盾分析</div>
        <div class="trial-signals-list">${signalsHtml || `<p class="ai-dossier-muted">未检出明显欺诈特征，常规核验身份与单身状态即可。</p>`}</div>
      </div>

      <div class="trial-sec-block">
        <div class="trial-sec-label">3 个高情商安全核验提问（一键复制）</div>
        <div class="trial-vq-list">${questionsHtml}</div>
      </div>

      ${result.bottom_line ? `<div class="trial-bottom-line"><strong>安全底线：</strong>${escHtml(result.bottom_line)}</div>` : ""}
    </div>
  `.trim();
}
