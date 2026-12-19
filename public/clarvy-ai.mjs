// 从简Clarvy (congjianai.com / claudeai.chat) 本平台原生 OAuth SSO 与控本路由引擎 (MatchRadar V5.5)
// 严格遵循本平台透明计费原则：仅支持从本平台调用模型，且永久仅消耗访客本人从简额度（绝不使用站长服务端密钥兜底）；
// 调用优先级：① 访客本人从简账号一键授权 (oc_visitor_tok) -> ② 访客本人可选从简 API Key (oc-cc.) -> ③ 本平台网页对话协同兜底。

import { COMMON_CITIES_EXPORT, maskSensitiveText } from "./engine.mjs";

export const SITE_SLUG = "match-radar";
export const OAUTH_LOGIN_PATH = "/__oc_site_auth/login";
export const OAUTH_TOKEN_URL = `https://claudeai.chat/api/sites/oauth/token?slug=${SITE_SLUG}`;
export const PLATFORM_AI_CHAT_URL = "/__oc_site_ai/v1/chat/completions";

export const AUTO_MODEL_ID = "";
export const PLATFORM_AUTO_LABEL = "平台自动调度（推荐）";
export const LEGACY_STALE_MODELS = ["haiku-4.5", "sonnet-5", "opus-5", "fable-5.1"];

export const CLARVY_MODELS = [
  { id: AUTO_MODEL_ID, label: "平台自动调度 · 自动匹配当前最优可用模型（推荐）" },
];

export const OFFICIAL_ENDPOINTS = [
  "https://claudeai.chat/api/anthropic",
  "https://congjianai.com/api/anthropic",
];

const AI_CONF_KEY = "mr_clarvy_ai_cfg_v21";
const AI_KEY_SESSION = "mr_clarvy_api_key_sess_v21";
const AI_KEY_PERSIST = "mr_clarvy_api_key_local_v21";
const DYNAMIC_MODELS_KEY = "mr_clarvy_dynamic_models_v1";
const MODEL_CATALOG_KEY = "mr_clarvy_model_catalog_v2";
const VERIFIED_MODELS_KEY = "mr_clarvy_verified_models_v1";
const FALLBACK_ALIAS_KEY = "mr_clarvy_fallback_alias_v1";

const MODEL_CATALOG_TTL_MS = 10 * 60 * 1000;
const FALLBACK_ALIAS_TTL_MS = 3 * 60 * 1000;
const MAX_VERIFIED_MODELS = 12;
const DEFAULT_MAX_AI_EXTRACT_PAGES = 3;

let _memoryCatalogEntry = null;
let _memoryVerifiedModels = [];
let _memoryFallbackAliases = {};

const KNOWN_PROVIDER_PREFIX_RE =
  /^(?:openai|anthropic|deepseek|google|moonshot|moonshotai|zhipu|zhipuai|qwen|alibaba|meta|xai|x-ai|mistral|cohere|baidu|minimax|bytedance|doubao)\//i;
const CONTEXT_WINDOW_SUFFIX_RE = /-(?:1m|2m|1000k|512k|256k|200k|128k)$/i;
const DATE_SNAPSHOT_SUFFIX_RE = /-(?:20\d{6}|20\d{2}-\d{2}-\d{2}|latest)$/i;

function normalizeFamilyAliasBase(raw) {
  let s = String(raw ?? "").trim().toLowerCase();
  if (!s || s === "auto" || s === "default" || s === "platform-auto") return "";
  s = s.replace(KNOWN_PROVIDER_PREFIX_RE, "");
  if (s.includes("/")) {
    const parts = s.split("/").filter(Boolean);
    if (parts.length === 2 && /^[a-z0-9._-]+$/.test(parts[0])) {
      s = parts[1];
    }
  }
  s = s.replace(DATE_SNAPSHOT_SUFFIX_RE, "");
  const withoutCtx = s.replace(CONTEXT_WINDOW_SUFFIX_RE, "");
  if (withoutCtx && withoutCtx.length >= 2) {
    s = withoutCtx;
  }
  return s;
}

function parseModelVersionToken(tok) {
  const m = String(tok || "").match(/^([a-z]?)(\d+)(?:\.(\d+)(?:\.\d+)?)?$/);
  if (!m) return null;
  return { prefix: m[1] || "", major: m[2], minor: m[3] ?? "" };
}

export function isSameModelFamilyAlias(requested, returned) {
  const reqRaw = String(requested ?? "").trim().toLowerCase();
  const retRaw = String(returned ?? "").trim().toLowerCase();
  if (!reqRaw || !retRaw) return false;
  if (
    reqRaw === "auto" ||
    reqRaw === "default" ||
    reqRaw === "platform-auto" ||
    retRaw === "auto" ||
    retRaw === "default" ||
    retRaw === "platform-auto"
  ) {
    return false;
  }
  if (reqRaw === retRaw) return true;

  const a = normalizeFamilyAliasBase(reqRaw);
  const b = normalizeFamilyAliasBase(retRaw);
  if (!a || !b) return false;
  if (a === b) return true;

  const toksA = a.split("-").filter(Boolean);
  const toksB = b.split("-").filter(Boolean);
  if (toksA.length !== toksB.length) return false;

  for (let i = 0; i < toksA.length; i++) {
    const ta = toksA[i];
    const tb = toksB[i];
    if (ta === tb) continue;
    const va = parseModelVersionToken(ta);
    const vb = parseModelVersionToken(tb);
    if (!va || !vb) return false;
    if (va.prefix !== vb.prefix || va.major !== vb.major) return false;
    const ma = va.minor === "0" ? "" : va.minor;
    const mb = vb.minor === "0" ? "" : vb.minor;
    if (ma && mb && ma !== mb) return false;
  }
  return true;
}

function isModelUnavailableReason(reason) {
  const r = String(reason || "").trim().toLowerCase();
  return r === "http_400" || r === "http_404" || r === "model_not_found" || r === "invalid_model";
}

export function normalizeModelSlug(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return AUTO_MODEL_ID;
  const lower = s.toLowerCase();
  if (lower === "auto" || lower === "default" || lower === "platform-auto") {
    return AUTO_MODEL_ID;
  }
  if (!/^[A-Za-z0-9._:/-]{1,80}$/.test(s)) {
    return AUTO_MODEL_ID;
  }
  return s;
}

function sanitizeModelField(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return AUTO_MODEL_ID;
  if (LEGACY_STALE_MODELS.includes(s.toLowerCase())) {
    return AUTO_MODEL_ID;
  }
  return normalizeModelSlug(s);
}

function normalizeMaxAiExtractPages(raw, fallback = DEFAULT_MAX_AI_EXTRACT_PAGES) {
  if (raw === "" || raw === null || raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(10, Math.round(n)));
}

export function formatModelDisplayName(modelId) {
  const s = String(modelId ?? "").trim();
  const lower = s.toLowerCase();
  if (!s || lower === "auto" || lower === "default" || lower === "platform-auto") {
    return "平台自动调度";
  }
  return s;
}

const SSO_STATE_KEY = "oc_sso_state";
const SSO_VERIFIER_KEY = "oc_sso_verifier";
const SSO_RETURN_CTX_KEY = "oc_sso_return_ctx";
const VISITOR_TOK_KEY = "oc_visitor_tok";
const VISITOR_USER_KEY = "oc_visitor_user";
const VISITOR_REMEMBER_KEY = "oc_sso_remember";
const TAB_LOGGED_OUT_KEY = "oc_sso_tab_logged_out";
let _pendingRevokeToken = "";

const ALL_OAUTH_STORAGE_KEYS = [
  VISITOR_TOK_KEY,
  VISITOR_USER_KEY,
  SSO_STATE_KEY,
  SSO_VERIFIER_KEY,
  SSO_RETURN_CTX_KEY,
  VISITOR_REMEMBER_KEY,
];

function safeSessionGet(key) {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage.getItem(key) : null;
  } catch (_) {
    return null;
  }
}

function safeSessionSet(key, val) {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(key, val);
  } catch (_) {}
}

function safeSessionRemove(key) {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(key);
  } catch (_) {}
}

function safeLocalGet(key) {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  } catch (_) {
    return null;
  }
}

function safeLocalSet(key, val) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, val);
  } catch (_) {}
}

function safeLocalRemove(key) {
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(key);
  } catch (_) {}
}

export function normalizeOfficialBaseUrl(url) {
  const clean = String(url || "").trim().replace(/\/+$/, "");
  if (OFFICIAL_ENDPOINTS.includes(clean)) return clean;
  if (/^https:\/\/(?:www\.)?congjianai\.com\/api\/anthropic$/i.test(clean)) {
    return "https://congjianai.com/api/anthropic";
  }
  return "https://claudeai.chat/api/anthropic";
}

export function setServerAiReady() {
  // 永久仅消耗访客本人从简额度，禁止启用站长服务端兜底态
  return false;
}

export function isServerAiReady() {
  return false;
}

/* ==================== 从简平台原生 OAuth SSO (PKCE S256) ==================== */
function base64UrlEncode(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function generateOAuthState() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export function generateCodeVerifier() {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function computeCodeChallengeS256(verifier) {
  const data = new TextEncoder().encode(String(verifier));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return base64UrlEncode(new Uint8Array(digest));
}

export function getPlatformSsoRemember() {
  return safeLocalGet(VISITOR_REMEMBER_KEY) === "1";
}

function computeTokenFingerprint(rawToken) {
  const s = String(rawToken || "").trim();
  if (!s) return "";
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export function setPlatformSsoRemember(flag) {
  const enabled = Boolean(flag);
  const sessTok = String(safeSessionGet(VISITOR_TOK_KEY) || "").trim();
  if (enabled) {
    safeLocalSet(VISITOR_REMEMBER_KEY, "1");
    const usr = safeSessionGet(VISITOR_USER_KEY);
    if (sessTok) safeLocalSet(VISITOR_TOK_KEY, sessTok);
    if (usr) safeLocalSet(VISITOR_USER_KEY, usr);
  } else {
    const localTok = String(safeLocalGet(VISITOR_TOK_KEY) || "").trim();
    if (!localTok || !sessTok || localTok === sessTok) {
      safeLocalRemove(VISITOR_REMEMBER_KEY);
      safeLocalRemove(VISITOR_TOK_KEY);
      safeLocalRemove(VISITOR_USER_KEY);
    }
  }
}

export function getPlatformVisitorToken() {
  // R1 P2 锁优先原则：本标签已主动登出时无论是否有异常残留一律返回空，仅 savePlatformVisitorSession 显式新登录才解除
  if (safeSessionGet(TAB_LOGGED_OUT_KEY) === "1") {
    return "";
  }
  const sessTok = safeSessionGet(VISITOR_TOK_KEY);
  if (sessTok && sessTok.trim()) {
    return sessTok.trim();
  }
  const localTok = safeLocalGet(VISITOR_TOK_KEY);
  if (localTok && localTok.trim()) {
    const clean = localTok.trim();
    safeSessionSet(VISITOR_TOK_KEY, clean);
    return clean;
  }
  return "";
}

function parseUserMatchingTokenFp(raw, activeFp) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return { name: String(parsed), _unverified_legacy: true };
    }
    if (!parsed._tok_fp) {
      return { ...parsed, _unverified_legacy: true };
    }
    if (activeFp && String(parsed._tok_fp) !== activeFp) {
      return null;
    }
    return parsed;
  } catch (_) {
    return null;
  }
}

export function getPlatformVisitorUser() {
  if (safeSessionGet(TAB_LOGGED_OUT_KEY) === "1") {
    return null;
  }
  const activeTok = getPlatformVisitorToken();
  if (!activeTok) return null;
  const activeFp = computeTokenFingerprint(activeTok);

  const sessRaw = safeSessionGet(VISITOR_USER_KEY);
  if (sessRaw) {
    return parseUserMatchingTokenFp(sessRaw, activeFp);
  }

  const localTok = String(safeLocalGet(VISITOR_TOK_KEY) || "").trim();
  if (localTok && localTok === activeTok) {
    const localRaw = safeLocalGet(VISITOR_USER_KEY);
    if (localRaw) {
      return parseUserMatchingTokenFp(localRaw, activeFp);
    }
  }
  return null;
}

export const GENERIC_PLATFORM_NAMES = new Set([
  "从简用户",
  "从简账号",
  "用户",
  "游客",
  "guest",
  "user",
]);

function isGenericPlatformName(raw) {
  const s = String(raw || "").trim();
  if (!s) return true;
  return GENERIC_PLATFORM_NAMES.has(s) || GENERIC_PLATFORM_NAMES.has(s.toLowerCase());
}

export function maskSubForDisplay(rawSub) {
  const s = String(rawSub || "").trim();
  if (!s) return "";
  if (s.length > 10) {
    return `${s.slice(0, 6)}…${s.slice(-4)}`;
  }
  if (s.length >= 5) {
    return `${s.slice(0, 3)}…${s.slice(-2)}`;
  }
  if (s.length >= 2) {
    return `${s.slice(0, 1)}***`;
  }
  return s;
}

export function formatVisitorAccountId(user) {
  if (!user || typeof user !== "object") {
    return { memberCode: "", maskedSub: "" };
  }
  const memberCode = String(user.member_code || user.memberCode || "").trim();
  const maskedSub = String(
    user.masked_sub || user.maskedSub || maskSubForDisplay(user.sub || user.id || user.user_id || "")
  ).trim();
  return { memberCode, maskedSub };
}

export function formatVisitorDisplayName(user) {
  if (!user) return "从简账号";
  if (typeof user === "string") {
    const clean = user.trim();
    return clean && !isGenericPlatformName(clean) ? clean : "从简账号";
  }
  const candidates = [
    user.nickname,
    user.displayName,
    user.display_name,
    user.name,
    user.username,
  ];
  for (const cand of candidates) {
    const clean = String(cand || "").trim();
    if (clean && !isGenericPlatformName(clean)) {
      return clean;
    }
  }
  const memberCode = String(user.member_code || user.memberCode || "").trim();
  if (memberCode) return memberCode;
  const masked = String(
    user.masked_sub || user.maskedSub || maskSubForDisplay(user.sub || user.id || user.user_id || "")
  ).trim();
  if (masked) return masked;
  return "从简账号";
}

export function isPlatformSsoConnected() {
  return Boolean(getPlatformVisitorToken());
}

export function updatePlatformVisitorProfile(profile, optionsOrExpectedToken = "") {
  if (!profile || typeof profile !== "object") return null;
  const opts =
    typeof optionsOrExpectedToken === "string"
      ? { expectedToken: optionsOrExpectedToken, forceEvent: false }
      : optionsOrExpectedToken && typeof optionsOrExpectedToken === "object"
        ? optionsOrExpectedToken
        : {};
  const expectedToken = String(opts.expectedToken || "").trim();
  const forceEvent = Boolean(opts.forceEvent);

  const activeToken = getPlatformVisitorToken();
  if (!activeToken) return null;
  if (expectedToken && expectedToken !== activeToken) return null;

  const activeFp = computeTokenFingerprint(activeToken);
  const prevRaw = getPlatformVisitorUser();
  // H3: 若旧缓存未绑定当前 token 指纹（或为 _unverified_legacy），彻底丢弃旧 sub/id/email/username，仅由服务端权威 profile 重构
  const isPrevTrusted = Boolean(
    prevRaw &&
      typeof prevRaw === "object" &&
      prevRaw._unverified_legacy !== true &&
      prevRaw._tok_fp &&
      String(prevRaw._tok_fp) === activeFp
  );
  const prev = isPrevTrusted ? prevRaw : {};

  const nextAccountOwnerKey = String(
    profile.account_owner_key || (isPrevTrusted ? prev.account_owner_key : "") || ""
  ).trim();
  const nextNickname = String(profile.nickname || (isPrevTrusted ? prev.nickname : "") || "").trim();
  const nextMemberCode = String(
    profile.member_code || profile.memberCode || (isPrevTrusted ? prev.member_code : "") || ""
  ).trim();
  const nextMaskedSub = String(
    profile.masked_sub ||
      profile.maskedSub ||
      (isPrevTrusted ? prev.masked_sub || maskSubForDisplay(prev.sub || prev.id || "") : "") ||
      ""
  ).trim();
  const nextIsCustom =
    profile.is_custom_nickname !== undefined
      ? Boolean(profile.is_custom_nickname)
      : Boolean(prev.is_custom_nickname);
  const nextPlatformName =
    profile.platform_name !== undefined
      ? String(profile.platform_name || "").trim()
      : String(prev.platform_name || "").trim();
  const nextUpdatedAt = String(profile.updated_at || prev.profile_updated_at || "").trim();

  const changed =
    !isPrevTrusted ||
    nextAccountOwnerKey !== String(prev.account_owner_key || "").trim() ||
    nextNickname !== String(prev.nickname || "").trim() ||
    nextNickname !== String(prev.displayName || "").trim() ||
    nextMemberCode !== String(prev.member_code || "").trim() ||
    nextMaskedSub !== String(prev.masked_sub || "").trim() ||
    nextIsCustom !== Boolean(prev.is_custom_nickname);

  const merged = isPrevTrusted
    ? {
        ...prev,
        _tok_fp: activeFp,
        ...(nextAccountOwnerKey ? { account_owner_key: nextAccountOwnerKey } : {}),
        ...(nextNickname ? { nickname: nextNickname, displayName: nextNickname } : {}),
        ...(nextMemberCode ? { member_code: nextMemberCode } : {}),
        ...(nextMaskedSub ? { masked_sub: nextMaskedSub } : {}),
        is_custom_nickname: nextIsCustom,
        ...(nextPlatformName ? { platform_name: nextPlatformName } : {}),
        ...(nextUpdatedAt ? { profile_updated_at: nextUpdatedAt } : {}),
      }
    : {
        _tok_fp: activeFp,
        ...(nextAccountOwnerKey ? { account_owner_key: nextAccountOwnerKey } : {}),
        ...(nextNickname ? { nickname: nextNickname, displayName: nextNickname } : {}),
        ...(nextMemberCode ? { member_code: nextMemberCode } : {}),
        ...(nextMaskedSub ? { masked_sub: nextMaskedSub } : {}),
        is_custom_nickname: nextIsCustom,
        ...(nextPlatformName ? { platform_name: nextPlatformName } : {}),
        ...(nextUpdatedAt ? { profile_updated_at: nextUpdatedAt } : {}),
      };
  delete merged._unverified_legacy;

  if (changed || !safeSessionGet(VISITOR_USER_KEY)) {
    try {
      const serialized = JSON.stringify(merged);
      safeSessionSet(VISITOR_USER_KEY, serialized);
      // 仅当 localStorage 中记住的正是当前生效 token 时才同步写入，严禁覆写另一标签页已切换的账号
      const localTok = String(safeLocalGet(VISITOR_TOK_KEY) || "").trim();
      if (getPlatformSsoRemember() && localTok && localTok === activeToken) {
        safeLocalSet(VISITOR_USER_KEY, serialized);
      }
    } catch (_) {}
  }

  if ((changed || forceEvent) && typeof window !== "undefined" && typeof CustomEvent === "function") {
    try {
      window.dispatchEvent(
        new CustomEvent("mr:profile-updated", {
          detail: {
            member_code: nextMemberCode,
            masked_sub: nextMaskedSub,
            nickname: nextNickname,
            is_custom_nickname: nextIsCustom,
            platform_name: nextPlatformName,
            updated_at: nextUpdatedAt,
            user: merged,
          },
        })
      );
    } catch (_) {}
  }
  return merged;
}

export function savePlatformVisitorSession({ token, user = null, remember = null } = {}) {
  const cleanTok = String(token || "").trim();
  if (!cleanTok) return;
  // 仅当本标签显式完成新登录时才解除标签级登出锁
  safeSessionRemove(TAB_LOGGED_OUT_KEY);
  const shouldRemember = remember === null ? getPlatformSsoRemember() : Boolean(remember);
  const tokFp = computeTokenFingerprint(cleanTok);
  let boundUser = null;
  if (user && typeof user === "object") {
    boundUser = { ...user, _tok_fp: tokFp };
    delete boundUser._unverified_legacy;
  } else if (user) {
    boundUser = { name: String(user), _tok_fp: tokFp };
  }
  safeSessionSet(VISITOR_TOK_KEY, cleanTok);
  const serializedUser = boundUser ? JSON.stringify(boundUser) : "";
  if (serializedUser) safeSessionSet(VISITOR_USER_KEY, serializedUser);
  else safeSessionRemove(VISITOR_USER_KEY);

  if (shouldRemember) {
    safeLocalSet(VISITOR_REMEMBER_KEY, "1");
    safeLocalSet(VISITOR_TOK_KEY, cleanTok);
    if (serializedUser) safeLocalSet(VISITOR_USER_KEY, serializedUser);
    else safeLocalRemove(VISITOR_USER_KEY);
  } else {
    const localTok = String(safeLocalGet(VISITOR_TOK_KEY) || "").trim();
    if (!localTok || localTok === cleanTok) {
      safeLocalRemove(VISITOR_REMEMBER_KEY);
      safeLocalRemove(VISITOR_TOK_KEY);
      safeLocalRemove(VISITOR_USER_KEY);
    }
  }
}

export function clearPlatformVisitorSession({ tokenToMatch = null } = {}) {
  const hasMatchConstraint = tokenToMatch !== null && tokenToMatch !== undefined && String(tokenToMatch).trim() !== "";
  const targetTok = hasMatchConstraint
    ? String(tokenToMatch).trim()
    : String(safeSessionGet(VISITOR_TOK_KEY) || "").trim();
  const activeSessTok = String(safeSessionGet(VISITOR_TOK_KEY) || "").trim();
  const localTok = String(safeLocalGet(VISITOR_TOK_KEY) || "").trim();

  // H3/R1: 传入 tokenToMatch 时，若当前活跃 token 已切至另一账号，静默忽略防旧异步 401 误登出新账号
  if (hasMatchConstraint) {
    const activeEffectiveTok = activeSessTok || (safeSessionGet(TAB_LOGGED_OUT_KEY) === "1" ? "" : localTok);
    if (activeEffectiveTok && activeEffectiveTok !== targetTok) {
      return false;
    }
  }

  for (const key of ALL_OAUTH_STORAGE_KEYS) {
    safeSessionRemove(key);
  }
  // R1: 写入标签级主动登出锁，彻底阻断本标签后续从 localStorage 自动提升另一标签的共享账号
  safeSessionSet(TAB_LOGGED_OUT_KEY, "1");

  // 仅当 localStorage 没有他号 token 或与当前退出账号 token 一致时才清理 localStorage，防止误删多标签页他号会话
  const shouldClearLocal = !localTok || (targetTok && localTok === targetTok);
  if (shouldClearLocal) {
    for (const key of ALL_OAUTH_STORAGE_KEYS) {
      safeLocalRemove(key);
    }
  }
  return true;
}

export async function logoutPlatformVisitorSession() {
  const currentToken = getPlatformVisitorToken() || _pendingRevokeToken;
  clearPlatformVisitorSession({ tokenToMatch: currentToken });

  if (!currentToken) {
    return { localCleared: true, serverRevoked: false, retryable: false, error: "missing_token" };
  }

  try {
    if (typeof fetch !== "function") {
      _pendingRevokeToken = currentToken;
      return { localCleared: true, serverRevoked: false, retryable: true, error: "fetch_unavailable" };
    }
    const res = await fetch("/api/treehole/logout", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "X-OC-Visitor-Token": currentToken,
      },
      credentials: "same-origin",
      cache: "no-store",
    });
    const data = await res.json().catch(() => null);
    // R1: 严格肯定断言 ok === true && logged_out === true
    const serverRevoked = Boolean(res.ok && data && data.ok === true && data.logged_out === true);
    if (serverRevoked) {
      if (_pendingRevokeToken === currentToken) _pendingRevokeToken = "";
      return { localCleared: true, serverRevoked: true, retryable: false };
    }
    _pendingRevokeToken = currentToken;
    return {
      localCleared: true,
      serverRevoked: false,
      retryable: true,
      error: data?.message || `服务端吊销失败（HTTP ${res.status}）`,
    };
  } catch (err) {
    _pendingRevokeToken = currentToken;
    return {
      localCleared: true,
      serverRevoked: false,
      retryable: true,
      error: err?.message || "network_error",
    };
  }
}

function getCleanRedirectTarget(redirectPath) {
  if (redirectPath) return String(redirectPath);
  if (typeof window === "undefined") return "/";
  const params = new URLSearchParams(window.location.search);
  params.delete("code");
  params.delete("state");
  params.delete("error");
  params.delete("error_description");
  const qs = params.toString();
  return `${window.location.pathname}${qs ? `?${qs}` : ""}`;
}

export async function buildPlatformOAuthLoginUrl({ redirectPath = "", returnCtx = null } = {}) {
  const state = generateOAuthState();
  const verifier = generateCodeVerifier();
  const challenge = await computeCodeChallengeS256(verifier);

  safeSessionSet(SSO_STATE_KEY, state);
  safeSessionSet(SSO_VERIFIER_KEY, verifier);
  if (returnCtx && typeof returnCtx === "object") {
    try {
      safeSessionSet(SSO_RETURN_CTX_KEY, JSON.stringify(returnCtx));
    } catch (_) {}
  }

  const redirect = getCleanRedirectTarget(redirectPath);
  const url = `${OAUTH_LOGIN_PATH}?redirect=${encodeURIComponent(redirect)}&state=${encodeURIComponent(state)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256&scope=profile%20ai`;
  return { url, state, challenge, redirect };
}

export async function startPlatformOAuthLogin(options = {}) {
  const built = await buildPlatformOAuthLoginUrl(options);
  if (typeof window !== "undefined") {
    window.location.assign(built.url);
  }
  return built;
}

function stripOAuthParamsFromUrl() {
  if (typeof window === "undefined" || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("code");
    url.searchParams.delete("state");
    url.searchParams.delete("error");
    url.searchParams.delete("error_description");
    const clean = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(null, "", clean);
  } catch (_) {}
}

export async function handlePlatformOAuthCallback() {
  if (typeof window === "undefined") return { handled: false };
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const returnedState = params.get("state");
  const oauthError = params.get("error");
  const oauthErrorDesc = params.get("error_description");

  if (!code && !oauthError) {
    return { handled: false };
  }

  const savedState = safeSessionGet(SSO_STATE_KEY);
  const codeVerifier = safeSessionGet(SSO_VERIFIER_KEY);
  const rawReturnCtx = safeSessionGet(SSO_RETURN_CTX_KEY);

  // 一次性消费 state 与 verifier，防范重放
  safeSessionRemove(SSO_STATE_KEY);
  safeSessionRemove(SSO_VERIFIER_KEY);
  safeSessionRemove(SSO_RETURN_CTX_KEY);

  let returnCtx = null;
  if (rawReturnCtx) {
    try {
      returnCtx = JSON.parse(rawReturnCtx);
    } catch (_) {}
  }

  if (oauthError) {
    stripOAuthParamsFromUrl();
    return {
      handled: true,
      ok: false,
      error: oauthErrorDesc || `授权未完成（${oauthError}），您可以随时重新点击一键授权。`,
      returnCtx,
    };
  }

  if (!returnedState || !savedState || returnedState !== savedState || !codeVerifier) {
    stripOAuthParamsFromUrl();
    return {
      handled: true,
      ok: false,
      error: "从简账号授权状态校验失败（state 不匹配或会话已失效），请重新点击一键授权。",
      returnCtx,
    };
  }

  try {
    // 优先通过同源后端换票，便于服务端持久化校验后的真实账号 sub（树洞每日 3 帖精准归户）；纯静态或不可用时自动无缝回落直连官方端点
    let res = null;
    try {
      const proxyRes = await fetch("/api/treehole/oauth-exchange", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          code,
          code_verifier: codeVerifier,
        }),
      });
      if (proxyRes.status !== 404 && proxyRes.status !== 405 && proxyRes.status < 500) {
        res = proxyRes;
      }
    } catch (_) {}

    if (!res) {
      res = await fetch(OAUTH_TOKEN_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          code,
          code_verifier: codeVerifier,
        }),
      });
    }
    const data = await res.json().catch(() => ({}));
    stripOAuthParamsFromUrl();

    const token = String(data?.token || data?.access_token || "").trim();
    const rawUser = data?.user && typeof data.user === "object" ? data.user : null;
    const rawProfile = data?.profile && typeof data.profile === "object" ? data.profile : null;
    const user =
      rawUser || rawProfile
        ? {
            ...(rawUser || {}),
            ...(rawProfile?.account_owner_key ? { account_owner_key: rawProfile.account_owner_key } : {}),
            ...(rawProfile?.nickname ? { nickname: rawProfile.nickname, displayName: rawProfile.nickname } : {}),
            ...(rawProfile?.member_code ? { member_code: rawProfile.member_code } : {}),
            ...(rawProfile?.masked_sub ? { masked_sub: rawProfile.masked_sub } : {}),
            ...(rawProfile?.is_custom_nickname !== undefined
              ? { is_custom_nickname: Boolean(rawProfile.is_custom_nickname) }
              : {}),
            ...(rawProfile?.platform_name !== undefined ? { platform_name: rawProfile.platform_name } : {}),
            ...(rawProfile?.updated_at ? { profile_updated_at: rawProfile.updated_at } : {}),
          }
        : null;

    if (!res.ok || !token) {
      return {
        handled: true,
        ok: false,
        error: data?.error_description || data?.error || data?.message || `授权换票失败（HTTP ${res.status}）`,
        returnCtx,
      };
    }

    savePlatformVisitorSession({ token, user });
    return {
      handled: true,
      ok: true,
      token,
      user,
      profile: rawProfile,
      displayName: formatVisitorDisplayName(user),
      accountId: formatVisitorAccountId(user),
      returnCtx,
    };
  } catch (err) {
    stripOAuthParamsFromUrl();
    return {
      handled: true,
      ok: false,
      error: `授权换票网络异常（${err?.message || "network_error"}），请稍后重试。`,
      returnCtx,
    };
  }
}

/* ==================== 动态可用模型列表缓存（供 API Key 模式动态填充） ==================== */
export function loadDynamicModels() {
  try {
    const raw = safeLocalGet(DYNAMIC_MODELS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const out = [];
    for (const item of parsed) {
      const id = normalizeModelSlug(typeof item === "string" ? item : item?.id);
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
        if (out.length >= 50) break;
      }
    }
    return out;
  } catch (_) {
    return [];
  }
}

export function saveDynamicModels(models) {
  const arr = Array.isArray(models) ? models : [];
  const seen = new Set();
  const clean = [];
  for (const item of arr) {
    const id = normalizeModelSlug(typeof item === "string" ? item : item?.id);
    if (id && !seen.has(id)) {
      seen.add(id);
      clean.push(id);
      if (clean.length >= 50) break;
    }
  }
  try {
    if (clean.length > 0) {
      safeLocalSet(DYNAMIC_MODELS_KEY, JSON.stringify(clean));
    } else {
      safeLocalRemove(DYNAMIC_MODELS_KEY);
    }
  } catch (_) {}
  return clean;
}

export function clearDynamicModels() {
  safeLocalRemove(DYNAMIC_MODELS_KEY);
}

/* ==================== 双槽位控本配置与本地高级 Key（仅限本平台官方端点） ==================== */
export function loadAiConfig() {
  let rawParsed = null;
  let hadStored = false;
  try {
    const raw = safeLocalGet(AI_CONF_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        rawParsed = parsed;
        hadStored = true;
      }
    }
  } catch (_) {}

  const base = {
    model: AUTO_MODEL_ID,
    fastModel: AUTO_MODEL_ID,
    deepModel: AUTO_MODEL_ID,
    strictModelLock: true,
    maxAiExtractPages: DEFAULT_MAX_AI_EXTRACT_PAGES,
    useAiPlan: false,
    baseUrl: "https://claudeai.chat/api/anthropic",
    rememberKey: false,
  };
  const cfg = rawParsed ? { ...base, ...rawParsed } : { ...base };

  const rawModel = String(rawParsed?.model ?? "").trim();
  const rawFast = String(rawParsed?.fastModel ?? "").trim();
  const rawDeep = String(rawParsed?.deepModel ?? "").trim();
  const hasFastDefined = Boolean(
    rawParsed && Object.prototype.hasOwnProperty.call(rawParsed, "fastModel") && rawParsed.fastModel !== undefined
  );
  const hasDeepDefined = Boolean(
    rawParsed && Object.prototype.hasOwnProperty.call(rawParsed, "deepModel") && rawParsed.deepModel !== undefined
  );

  const isLegacyModel = Boolean(rawModel) && LEGACY_STALE_MODELS.includes(rawModel.toLowerCase());
  const isLegacyFast = Boolean(rawFast) && LEGACY_STALE_MODELS.includes(rawFast.toLowerCase());
  const isLegacyDeep = Boolean(rawDeep) && LEGACY_STALE_MODELS.includes(rawDeep.toLowerCase());
  const hasLegacyStale = isLegacyModel || isLegacyFast || isLegacyDeep;

  const cleanLegacyModel = sanitizeModelField(rawModel);
  let cleanFastModel = sanitizeModelField(rawFast);
  const cleanDeepModel = sanitizeModelField(rawDeep);
  let needsMigrationSave = false;

  // 一次性旧数据迁移：仅当 fastModel 与 deepModel 均未定义且旧 model 非空时迁入 fastModel，并清除旧 model
  if (hadStored && !hasFastDefined && !hasDeepDefined && cleanLegacyModel) {
    cleanFastModel = cleanLegacyModel;
    needsMigrationSave = true;
  } else if (hadStored && rawModel) {
    // 已有双槽配置时清除残留的旧 cfg.model，彻底解耦双槽
    needsMigrationSave = true;
  }

  const cleanStrictModelLock =
    rawParsed && rawParsed.strictModelLock !== undefined ? Boolean(rawParsed.strictModelLock) : true;
  const cleanMaxAiExtractPages = normalizeMaxAiExtractPages(cfg.maxAiExtractPages, DEFAULT_MAX_AI_EXTRACT_PAGES);
  const cleanUseAiPlan = Boolean(cfg.useAiPlan);
  const cleanBaseUrl = normalizeOfficialBaseUrl(cfg.baseUrl);
  const cleanRememberKey = Boolean(cfg.rememberKey);

  if (hadStored && (hasLegacyStale || needsMigrationSave)) {
    try {
      safeLocalSet(
        AI_CONF_KEY,
        JSON.stringify({
          model: AUTO_MODEL_ID,
          fastModel: cleanFastModel,
          deepModel: cleanDeepModel,
          strictModelLock: cleanStrictModelLock,
          maxAiExtractPages: cleanMaxAiExtractPages,
          useAiPlan: cleanUseAiPlan,
          baseUrl: cleanBaseUrl,
          rememberKey: cleanRememberKey,
        })
      );
    } catch (_) {}
  }

  const apiKey = (safeSessionGet(AI_KEY_SESSION) || safeLocalGet(AI_KEY_PERSIST) || "").trim();
  return {
    ...cfg,
    model: AUTO_MODEL_ID,
    fastModel: cleanFastModel,
    deepModel: cleanDeepModel,
    strictModelLock: cleanStrictModelLock,
    maxAiExtractPages: cleanMaxAiExtractPages,
    useAiPlan: cleanUseAiPlan,
    baseUrl: cleanBaseUrl,
    rememberKey: cleanRememberKey,
    apiKey,
  };
}

export function isStrictModelLockEnabled(cfg = null) {
  const conf = cfg && typeof cfg === "object" ? cfg : loadAiConfig();
  return conf.strictModelLock !== false;
}

export function saveAiConfig(patch = {}) {
  const prev = loadAiConfig();
  const opts = patch && typeof patch === "object" ? patch : {};

  const cleanUrl = opts.baseUrl !== undefined ? normalizeOfficialBaseUrl(opts.baseUrl) : prev.baseUrl;
  const cleanFastModel = opts.fastModel !== undefined ? sanitizeModelField(opts.fastModel) : prev.fastModel;
  const cleanDeepModel = opts.deepModel !== undefined ? sanitizeModelField(opts.deepModel) : prev.deepModel;
  const cleanStrictModelLock =
    opts.strictModelLock !== undefined ? Boolean(opts.strictModelLock) : prev.strictModelLock;
  const cleanMaxAiExtractPages =
    opts.maxAiExtractPages !== undefined
      ? normalizeMaxAiExtractPages(opts.maxAiExtractPages, DEFAULT_MAX_AI_EXTRACT_PAGES)
      : prev.maxAiExtractPages;
  const cleanUseAiPlan = opts.useAiPlan !== undefined ? Boolean(opts.useAiPlan) : prev.useAiPlan;
  const cleanRememberKey = opts.rememberKey !== undefined ? Boolean(opts.rememberKey) : prev.rememberKey;

  // 不再把 fastModel 同步写入 cfg.model；永久清零 cfg.model 防止双槽互相污染
  try {
    safeLocalSet(
      AI_CONF_KEY,
      JSON.stringify({
        model: AUTO_MODEL_ID,
        fastModel: cleanFastModel,
        deepModel: cleanDeepModel,
        strictModelLock: cleanStrictModelLock,
        maxAiExtractPages: cleanMaxAiExtractPages,
        useAiPlan: cleanUseAiPlan,
        baseUrl: cleanUrl,
        rememberKey: cleanRememberKey,
      })
    );

    if (opts.apiKey !== undefined) {
      const cleanKey = String(opts.apiKey || "").trim();
      if (cleanKey) {
        safeSessionSet(AI_KEY_SESSION, cleanKey);
        if (cleanRememberKey) safeLocalSet(AI_KEY_PERSIST, cleanKey);
        else safeLocalRemove(AI_KEY_PERSIST);
      } else {
        safeSessionRemove(AI_KEY_SESSION);
        safeLocalRemove(AI_KEY_PERSIST);
      }
    } else if (opts.rememberKey !== undefined) {
      const currentKey = (safeSessionGet(AI_KEY_SESSION) || safeLocalGet(AI_KEY_PERSIST) || "").trim();
      if (currentKey && cleanRememberKey) safeLocalSet(AI_KEY_PERSIST, currentKey);
      else if (!cleanRememberKey) safeLocalRemove(AI_KEY_PERSIST);
    }
  } catch (_) {}

  return loadAiConfig();
}

export function clearAiKey() {
  safeSessionRemove(AI_KEY_SESSION);
  safeLocalRemove(AI_KEY_PERSIST);
  clearDynamicModels();
}

/* ==================== 实时模型价格目录与本地缓存 (/api/ai/catalog) ==================== */
export function getPreferredCatalogRegion(cfg = null) {
  const conf = cfg && typeof cfg === "object" ? cfg : loadAiConfig();
  const ssoConnected = isPlatformSsoConnected();
  const hasKey = Boolean(String(conf.apiKey || "").trim());
  if (!ssoConnected && hasKey && /congjianai\.com/i.test(String(conf.baseUrl || ""))) {
    return "cn";
  }
  return "main";
}

function createEmptyCatalog({ stale = true } = {}) {
  return {
    ok: false,
    models: [],
    tiers: { economy: [], balanced: [], flagship: [] },
    source: "",
    source_host: "",
    fetched_at: "",
    stale: Boolean(stale),
  };
}

function formatCatalogModelDisplayName(rawName, id, contextWindow = null) {
  let name = String(rawName || id || "").trim() || String(id || "");
  name = name.replace(/\s*\(Antigravity\)\s*$/i, "").trim() || name;
  const is1mId = /-1m$/i.test(String(id || ""));
  if ((is1mId || contextWindow === 1000000) && !/\b1m\b|\(1m\)/i.test(name)) {
    name = `${name} (1M)`;
  }
  return name;
}

function resolveTierFromCostX(costX, rawTier = "") {
  const t = String(rawTier || "").trim().toLowerCase();
  if (t === "economy" || t === "balanced" || t === "flagship") return t;
  if (costX !== null && Number.isFinite(costX)) {
    if (costX <= 0.5) return "economy";
    if (costX <= 2.0) return "balanced";
    return "flagship";
  }
  return "balanced";
}

function normalizeCatalogModelItem(item) {
  if (!item || typeof item !== "object") return null;
  const id = normalizeModelSlug(item.id ?? item.model ?? "");
  if (!id) return null;
  if (/(?:^|-)orchestrator(?:-|$)/i.test(id)) return null;
  const rawCost = item.cost_x ?? item.costX;
  const cost_x = rawCost !== null && rawCost !== undefined && rawCost !== "" && Number.isFinite(Number(rawCost))
    ? Number(rawCost)
    : null;
  const tier = resolveTierFromCostX(cost_x, item.tier);
  const rawIn = item.input_per_ktok_credits;
  const rawOut = item.output_per_ktok_credits;
  const rawCtx = item.context_window;
  const context_window =
    rawCtx !== null && rawCtx !== undefined && rawCtx !== "" && Number.isFinite(Number(rawCtx)) ? Number(rawCtx) : null;
  return {
    id,
    display_name: formatCatalogModelDisplayName(item.display_name || item.name || id, id, context_window),
    cost_x,
    tier,
    engine: item.engine ? String(item.engine) : null,
    input_per_ktok_credits:
      rawIn !== null && rawIn !== undefined && rawIn !== "" && Number.isFinite(Number(rawIn)) ? Number(rawIn) : null,
    output_per_ktok_credits:
      rawOut !== null && rawOut !== undefined && rawOut !== "" && Number.isFinite(Number(rawOut)) ? Number(rawOut) : null,
    context_window,
  };
}

function sortCatalogModels(models) {
  return [...models].sort((a, b) => {
    const ca = a.cost_x === null ? Number.POSITIVE_INFINITY : a.cost_x;
    const cb = b.cost_x === null ? Number.POSITIVE_INFINITY : b.cost_x;
    if (ca !== cb) return ca - cb;
    return a.id.localeCompare(b.id);
  });
}

function buildCatalogTiers(models) {
  const tiers = { economy: [], balanced: [], flagship: [] };
  for (const m of models) {
    if (m.tier === "economy") tiers.economy.push(m);
    else if (m.tier === "flagship") tiers.flagship.push(m);
    else tiers.balanced.push(m);
  }
  return tiers;
}

function normalizeCatalogPayload(data, { stale = false } = {}) {
  const rawList = Array.isArray(data?.models) ? data.models : [];
  const seen = new Set();
  const deduped = [];
  for (const item of rawList) {
    const norm = normalizeCatalogModelItem(item);
    if (norm && !seen.has(norm.id)) {
      seen.add(norm.id);
      deduped.push(norm);
    }
  }
  const models = sortCatalogModels(deduped);
  const tiers = buildCatalogTiers(models);
  const source = String(data?.source || "");
  let sourceHost = String(data?.source_host || "");
  if (!sourceHost && source) {
    try {
      sourceHost = new URL(source).hostname;
    } catch (_) {}
  }
  return {
    ok: models.length > 0 && data?.ok !== false,
    models,
    tiers,
    source,
    source_host: sourceHost,
    fetched_at: String(data?.fetched_at || ""),
    stale: Boolean(stale),
  };
}

export function loadCachedModelCatalog() {
  const now = Date.now();
  const hasLocal = typeof localStorage !== "undefined";
  if (_memoryCatalogEntry && (!hasLocal || safeLocalGet(MODEL_CATALOG_KEY))) {
    const stale = now - _memoryCatalogEntry.cachedAt > MODEL_CATALOG_TTL_MS;
    return { ..._memoryCatalogEntry.catalog, stale };
  }
  try {
    const raw = safeLocalGet(MODEL_CATALOG_KEY);
    if (!raw) return createEmptyCatalog({ stale: true });
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.models)) {
      return createEmptyCatalog({ stale: true });
    }
    const cachedAt = Number(parsed.cachedAt) || 0;
    const stale = !cachedAt || now - cachedAt > MODEL_CATALOG_TTL_MS;
    const catalog = normalizeCatalogPayload(parsed, { stale });
    _memoryCatalogEntry = { catalog, cachedAt, region: String(parsed.region || "") };
    return catalog;
  } catch (_) {
    return createEmptyCatalog({ stale: true });
  }
}

export async function fetchPlatformModelCatalog({ force = false, region = "" } = {}) {
  const cleanRegion = String(region || "").trim();
  const cached = loadCachedModelCatalog();
  const cachedRegion = _memoryCatalogEntry?.region || "";
  if (!force && cached.ok && !cached.stale && cached.models.length > 0 && cachedRegion === cleanRegion) {
    return cached;
  }

  try {
    const qs = cleanRegion ? `?region=${encodeURIComponent(cleanRegion)}` : "";
    const res = await fetch(`./api/ai/catalog${qs}`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    const ct = res.headers.get("content-type") || "";
    if (!res.ok || !ct.includes("application/json")) {
      if (cached.models.length > 0) return { ...cached, stale: true };
      return createEmptyCatalog({ stale: true });
    }
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== "object" || !Array.isArray(data.models)) {
      if (cached.models.length > 0) return { ...cached, stale: true };
      return createEmptyCatalog({ stale: true });
    }
    const catalog = normalizeCatalogPayload(data, { stale: false });
    if (catalog.models.length > 0) {
      const cachedAt = Date.now();
      _memoryCatalogEntry = { catalog, cachedAt, region: cleanRegion };
      safeLocalSet(
        MODEL_CATALOG_KEY,
        JSON.stringify({
          ok: catalog.ok,
          models: catalog.models,
          source: catalog.source,
          source_host: catalog.source_host,
          fetched_at: catalog.fetched_at || new Date(cachedAt).toISOString(),
          region: cleanRegion,
          cachedAt,
        })
      );
      return catalog;
    }
    if (cached.models.length > 0) return { ...cached, stale: true };
    return catalog;
  } catch (_) {
    if (cached.models.length > 0) return { ...cached, stale: true };
    return createEmptyCatalog({ stale: true });
  }
}

export function getCatalogModelMeta(modelId, catalog = null) {
  const id = normalizeModelSlug(modelId);
  if (!id) return null;
  const list = Array.isArray(catalog)
    ? catalog
    : Array.isArray(catalog?.models)
      ? catalog.models
      : loadCachedModelCatalog().models;
  if (!Array.isArray(list) || !list.length) return null;

  const exact = list.find((m) => m && m.id === id);
  if (exact) return normalizeCatalogModelItem(exact);
  const lower = id.toLowerCase();
  const ci = list.find((m) => m && String(m.id || "").toLowerCase() === lower);
  if (ci) return normalizeCatalogModelItem(ci);
  const aliasHit = list.find((m) => m && m.id && isSameModelFamilyAlias(m.id, id));
  return aliasHit ? normalizeCatalogModelItem(aliasHit) : null;
}

export function formatModelCostBadge(meta) {
  if (!meta || typeof meta !== "object") return "自动调度";
  const tierNames = { economy: "省钱", balanced: "均衡", flagship: "旗舰" };
  const costX =
    meta.cost_x !== null && meta.cost_x !== undefined && meta.cost_x !== "" && Number.isFinite(Number(meta.cost_x))
      ? Number(meta.cost_x)
      : null;
  const tier = resolveTierFromCostX(costX, meta.tier);
  const tierText = tierNames[tier] || "均衡";
  if (costX !== null) {
    const costStr = String(Number(costX.toFixed(2)));
    return `${costStr}x ${tierText}`;
  }
  return meta.tier ? tierText : "按量计费";
}

/* ==================== 运行时实测模型自学习 & 会话级别名漂移记忆 ==================== */
export function loadVerifiedModels() {
  const sanitizeList = (arr) => {
    if (!Array.isArray(arr)) return [];
    const seen = new Set();
    const out = [];
    for (const item of arr) {
      const id = sanitizeModelField(typeof item === "string" ? item : item?.id);
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
        if (out.length >= MAX_VERIFIED_MODELS) break;
      }
    }
    return out;
  };

  if (typeof localStorage === "undefined") {
    return sanitizeList(_memoryVerifiedModels);
  }
  try {
    const raw = safeLocalGet(VERIFIED_MODELS_KEY);
    if (!raw) return [];
    return sanitizeList(JSON.parse(raw));
  } catch (_) {
    return [];
  }
}

export function recordVerifiedModel(modelId) {
  const id = sanitizeModelField(modelId);
  if (!id) return loadVerifiedModels();
  const current = loadVerifiedModels().filter((m) => m !== id);
  const next = [id, ...current].slice(0, MAX_VERIFIED_MODELS);
  _memoryVerifiedModels = next;
  safeLocalSet(VERIFIED_MODELS_KEY, JSON.stringify(next));
  return next;
}

function normalizeFallbackAliasEntry(raw) {
  if (!raw) return null;
  if (typeof raw === "string") {
    const model = sanitizeModelField(raw);
    return model ? { model, ts: 0, reason: "" } : null;
  }
  if (typeof raw === "object" && !Array.isArray(raw)) {
    const model = sanitizeModelField(raw.model);
    if (!model) return null;
    const ts = Number(raw.ts || 0) || 0;
    const reason = String(raw.reason || "").trim().slice(0, 120);
    return { model, ts, reason };
  }
  return null;
}

function saveFallbackAliasMap(map) {
  const clean = {};
  const entries = Object.entries(map || {})
    .map(([k, v]) => [normalizeModelSlug(k), normalizeFallbackAliasEntry(v)])
    .filter(([k, v]) => Boolean(k && v && v.model && k !== v.model));
  const now = Date.now();
  const fresh = entries.filter(([, v]) => !v.ts || now - v.ts <= FALLBACK_ALIAS_TTL_MS);
  const trimmed = fresh.length > 30 ? fresh.slice(fresh.length - 30) : fresh;
  for (const [k, v] of trimmed) {
    clean[k] = v;
  }
  _memoryFallbackAliases = { ...clean };
  safeSessionSet(FALLBACK_ALIAS_KEY, JSON.stringify(clean));
  return clean;
}

function loadFallbackAliasMap() {
  let rawMap = null;
  if (typeof sessionStorage === "undefined") {
    rawMap = _memoryFallbackAliases;
  } else {
    try {
      const raw = safeSessionGet(FALLBACK_ALIAS_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      rawMap = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      return {};
    }
  }
  const now = Date.now();
  const out = {};
  let dirty = false;
  for (const [k, v] of Object.entries(rawMap || {})) {
    const req = normalizeModelSlug(k);
    const entry = normalizeFallbackAliasEntry(v);
    if (!req || !entry || entry.model === req) {
      dirty = true;
      continue;
    }
    if (entry.ts > 0 && now - entry.ts > FALLBACK_ALIAS_TTL_MS) {
      dirty = true;
      continue;
    }
    out[req] = entry;
  }
  if (dirty) {
    saveFallbackAliasMap(out);
  }
  return out;
}

export function getFallbackAliasEntry(requestedModel) {
  const req = normalizeModelSlug(requestedModel);
  if (!req) return null;
  const map = loadFallbackAliasMap();
  const entry = map[req];
  if (!entry || !entry.model) return null;
  if (entry.ts > 0 && Date.now() - entry.ts > FALLBACK_ALIAS_TTL_MS) {
    delete map[req];
    saveFallbackAliasMap(map);
    return null;
  }
  return entry;
}

export function getFallbackAlias(requestedModel) {
  const entry = getFallbackAliasEntry(requestedModel);
  return entry ? normalizeModelSlug(entry.model) : "";
}

export function recordFallbackAlias(requestedModel, resolvedModel, reason = "") {
  const req = normalizeModelSlug(requestedModel);
  const res = sanitizeModelField(resolvedModel);
  if (!req || !res || req === res) return "";
  if (isSameModelFamilyAlias(req, res)) return "";
  if (isStrictModelLockEnabled()) return "";
  const cleanReason = String(reason || "").trim().slice(0, 120);
  if (cleanReason && !isModelUnavailableReason(cleanReason)) return "";
  const map = loadFallbackAliasMap();
  map[req] = {
    model: res,
    ts: Date.now(),
    reason: cleanReason,
  };
  saveFallbackAliasMap(map);
  return res;
}

export function clearFallbackAlias(requestedModel) {
  if (requestedModel === undefined || requestedModel === null || requestedModel === "*") {
    _memoryFallbackAliases = {};
    safeSessionRemove(FALLBACK_ALIAS_KEY);
    return true;
  }
  const req = normalizeModelSlug(requestedModel);
  if (!req) return false;
  const map = loadFallbackAliasMap();
  let changed = false;
  if (Object.prototype.hasOwnProperty.call(map, req)) {
    delete map[req];
    changed = true;
  }
  // 同时清理任何指向该失效目标模型的映射，防止死循环
  for (const [k, entry] of Object.entries(map)) {
    if (entry?.model === req) {
      delete map[k];
      changed = true;
    }
  }
  if (changed) {
    saveFallbackAliasMap(map);
  }
  return changed;
}

const KNOWN_MODEL_COST_HINTS = {
  "gpt-6-luna": 0.2,
  "gpt-6-luna-1m": 0.2,
  "deepseek-v4-flash": 0.5,
  "gpt-6.2-sol": 0.5,
  "gpt-6.2-sol-1m": 0.8,
  "antigravity-gemini-4-hydrogen": 1.4,
  "antigravity-gemini-4-carbon": 1.8,
  "antigravity-gemini-4-neon": 2.7,
  "gpt-6.2-astra": 4.1,
  "k3-256k": 4.1,
  "k3.1-pro": 4.1,
  "gpt-6.2-astra-1m": 6.1,
  "kimi-k3": 6.1,
};

function resolveKnownModelCostX(modelId, catalog = null) {
  const meta = getCatalogModelMeta(modelId, catalog);
  if (meta && meta.cost_x !== null && Number.isFinite(meta.cost_x)) return meta.cost_x;
  const lower = String(modelId || "").trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(KNOWN_MODEL_COST_HINTS, lower)) {
    return KNOWN_MODEL_COST_HINTS[lower];
  }
  return null;
}

export function buildFrontendModelFallbackChain(requestedModel, taskTier = "fast", options = {}) {
  const req = sanitizeModelField(requestedModel);
  const tier = taskTier === "deep" ? "deep" : "fast";
  const strict =
    typeof options === "boolean"
      ? options
      : options && typeof options === "object" && options.strict !== undefined
        ? Boolean(options.strict)
        : false;
  const catalog = options && typeof options === "object" ? options.catalog || null : null;

  // 严格锁模：显式指定模型时绝不追加任何替身模型
  if (strict && req) {
    return [req];
  }

  let rawChain;
  if (!req) {
    // 平台自动调度：同档/经济兜底，绝不把轻量槽自动升至高价位
    rawChain =
      tier === "deep"
        ? [AUTO_MODEL_ID, "antigravity-gemini-4-hydrogen", "deepseek-v4-flash"]
        : [AUTO_MODEL_ID, "deepseek-v4-flash", "gpt-6-luna"];
  } else {
    const reqCost = resolveKnownModelCostX(req, catalog);
    if (tier === "deep") {
      if (reqCost !== null && reqCost <= 0.25) {
        // 0.2x 经济模型：绝不静默升级至 0.5x / 1.4x
        rawChain = [req, AUTO_MODEL_ID];
      } else if (reqCost !== null && reqCost <= 0.6) {
        rawChain =
          req.toLowerCase() === "deepseek-v4-flash"
            ? [req, "gpt-6-luna", AUTO_MODEL_ID]
            : [req, "deepseek-v4-flash", AUTO_MODEL_ID];
      } else if (reqCost !== null && reqCost <= 1.5) {
        rawChain = [req, "deepseek-v4-flash", AUTO_MODEL_ID];
      } else {
        // 旗舰/高价位深度槽：优先同档/均衡能力回落，最后自动调度
        rawChain = [req, "antigravity-gemini-4-hydrogen", AUTO_MODEL_ID];
      }
    } else {
      // fast 轻量槽：仅允许同档或更低价位回落，严禁从 0.2x 静默升到 1.4x
      if (reqCost !== null && reqCost <= 0.25) {
        rawChain = [req, AUTO_MODEL_ID];
      } else if (req.toLowerCase() === "deepseek-v4-flash") {
        rawChain = [req, "gpt-6-luna", AUTO_MODEL_ID];
      } else {
        rawChain = [req, "deepseek-v4-flash", AUTO_MODEL_ID];
      }
    }
  }
  const deduped = [];
  for (const m of rawChain) {
    const clean = sanitizeModelField(m);
    if (!deduped.includes(clean)) {
      deduped.push(clean);
      if (deduped.length >= 3) break;
    }
  }
  return deduped;
}

/* ==================== 按任务分层路由 & 调用前透明估费器 ==================== */
export function resolveModelForTier(taskTier = "fast", modelOverride = "") {
  const override = sanitizeModelField(modelOverride);
  if (override) return override;
  const cfg = loadAiConfig();
  if (taskTier === "deep") {
    return sanitizeModelField(cfg.deepModel) || AUTO_MODEL_ID;
  }
  return sanitizeModelField(cfg.fastModel) || AUTO_MODEL_ID;
}

function formatTokenCountShort(tokens) {
  const n = Math.max(0, Math.round(Number(tokens) || 0));
  if (n >= 1000) {
    return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(n);
}

export function estimateAiCallCost({
  promptChars = 0,
  estimatedInputTokens = 0,
  maxOutputTokens = 1200,
  taskTier = "fast",
  modelId = null,
  catalog = null,
} = {}) {
  const normalizedTier = taskTier === "deep" ? "deep" : "fast";
  const resolvedId =
    modelId !== null && modelId !== undefined
      ? sanitizeModelField(modelId)
      : resolveModelForTier(normalizedTier);

  const explicitIn = Number(estimatedInputTokens) || 0;
  const chars = Math.max(0, Number(promptChars) || 0);
  const estInputTokens =
    explicitIn > 0
      ? Math.max(1, Math.round(explicitIn))
      : chars > 0
        ? Math.max(1, Math.round(chars / 1.5))
        : 0;
  const estOutputTokens = Math.max(0, Math.round(Number(maxOutputTokens) || 0));
  const estTotalTokens = estInputTokens + estOutputTokens;

  const meta = resolvedId ? getCatalogModelMeta(resolvedId, catalog) : null;
  const costX = meta && meta.cost_x !== null && Number.isFinite(meta.cost_x) ? meta.cost_x : null;
  const tier = resolvedId ? (meta?.tier || resolveTierFromCostX(costX)) : "auto";
  const tierLabel = resolvedId ? (meta ? formatModelCostBadge(meta) : "按量计费") : "自动调度";
  const modelDisplayName = resolvedId
    ? meta?.display_name || formatModelDisplayName(resolvedId)
    : "平台自动调度";

  const summaryText = `约 ${formatTokenCountShort(estTotalTokens)} tok · ${tierLabel}`;

  return {
    taskTier: normalizedTier,
    modelId: resolvedId,
    modelDisplayName,
    estInputTokens,
    estOutputTokens,
    estTotalTokens,
    costX,
    tier,
    tierLabel,
    summaryText,
  };
}

/* ==================== 统一 AI 引擎状态查询与请求头构造 ==================== */
export function getAiEngineStatus() {
  const cfg = loadAiConfig();
  const visitorToken = getPlatformVisitorToken();
  const visitorUser = getPlatformVisitorUser();
  const ssoConnected = Boolean(visitorToken);
  const hasApiKey = Boolean(cfg.apiKey);

  let mode = "none";
  if (ssoConnected) mode = "sso";
  else if (hasApiKey) mode = "key";

  return {
    mode,
    ready: mode !== "none",
    ssoConnected,
    visitorToken,
    visitorUser,
    userDisplayName: ssoConnected ? formatVisitorDisplayName(visitorUser) : "",
    userAccountId: ssoConnected ? formatVisitorAccountId(visitorUser) : { memberCode: "", maskedSub: "" },
    hasApiKey,
    serverReady: false,
    visitorOnlyQuota: true,
    model: cfg.model,
    fastModel: cfg.fastModel,
    deepModel: cfg.deepModel,
    strictModelLock: isStrictModelLockEnabled(cfg),
    maxAiExtractPages: cfg.maxAiExtractPages,
    useAiPlan: cfg.useAiPlan,
    baseUrl: cfg.baseUrl,
  };
}

export function buildPlatformRequestHeaders(extra = {}) {
  const cfg = loadAiConfig();
  const visitorToken = getPlatformVisitorToken();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    ...extra,
  };
  if (visitorToken) headers["X-OC-Visitor-Token"] = visitorToken;
  if (cfg.apiKey) headers["X-Clarvy-Key"] = cfg.apiKey;
  return headers;
}

/* ==================== JSON 提取工具 ==================== */
export function extractJsonFromModelText(text) {
  if (!text) return null;
  const raw = String(text).trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw;

  for (const snippet of [candidate, raw]) {
    try {
      return JSON.parse(snippet);
    } catch (_) {}
    const firstObj = snippet.indexOf("{");
    const lastObj = snippet.lastIndexOf("}");
    const firstArr = snippet.indexOf("[");
    const lastArr = snippet.lastIndexOf("]");
    if (firstArr !== -1 && lastArr > firstArr && (firstObj === -1 || firstArr < firstObj)) {
      try {
        return JSON.parse(snippet.slice(firstArr, lastArr + 1));
      } catch (_) {}
    }
    if (firstObj !== -1 && lastObj > firstObj) {
      try {
        return JSON.parse(snippet.slice(firstObj, lastObj + 1));
      } catch (_) {}
    }
  }
  return null;
}

function normalizeUsage(u) {
  if (!u || typeof u !== "object") return null;
  const input_tokens = Number(u.input_tokens ?? u.prompt_tokens ?? 0) || 0;
  const output_tokens = Number(u.output_tokens ?? u.completion_tokens ?? 0) || 0;
  const total_tokens = Math.max(Number(u.total_tokens ?? 0) || 0, input_tokens + output_tokens);
  return { input_tokens, output_tokens, total_tokens };
}

function joinContentParts(parts) {
  if (!Array.isArray(parts)) return "";
  return parts
    .map((b) => {
      if (typeof b === "string") return b;
      if (b && typeof b === "object") {
        if (typeof b.text === "string") return b.text;
        if (typeof b.content === "string") return b.content;
      }
      return "";
    })
    .filter(Boolean)
    .join("\n")
    .trim();
}

export function extractTextFromCompletionData(data) {
  if (!data || typeof data !== "object") return "";
  if (typeof data.text === "string" && data.text.trim()) return data.text;
  if (typeof data.output_text === "string" && data.output_text.trim()) return data.output_text;
  if (Array.isArray(data.content)) {
    const joined = joinContentParts(data.content);
    if (joined) return joined;
  }
  const choice = data?.choices?.[0];
  const msg = choice?.message;
  if (msg) {
    if (typeof msg.content === "string" && msg.content.trim()) return msg.content;
    if (Array.isArray(msg.content)) {
      const joined = joinContentParts(msg.content);
      if (joined) return joined;
    }
    if (Array.isArray(msg.parts)) {
      const joined = joinContentParts(msg.parts);
      if (joined) return joined;
    }
  }
  if (typeof choice?.text === "string" && choice.text.trim()) return choice.text;

  // 主文本为空时，仅当 reasoning_content / thought 中含合法 JSON 时做最后兜底
  const reasoningCandidates = [
    msg?.reasoning_content,
    msg?.thought,
    data?.reasoning_content,
    data?.thought,
  ];
  for (const r of reasoningCandidates) {
    if (typeof r !== "string" || !r.trim()) continue;
    const parsed = extractJsonFromModelText(r);
    if (parsed !== null) {
      return JSON.stringify(parsed);
    }
  }
  return "";
}

/* ==================== 本地零延迟语义预解析（无授权时即时兜底 + 模型精修） ==================== */
export function parseNaturalLanguageSearchLocal(queryText, baseProfile = {}) {
  const q = String(queryText || "").trim();
  if (!q) return null;

  const profile_patch = {};
  const retrieve_filters = {};
  const notes = [];

  const splitMatch = q.match(/^(.*?)(?:帮我(?:找|筛|选|看)|想找|寻找|筛选|匹配|要求对方|女生|男生)(.*)$/);
  const selfPart = splitMatch && /我/.test(splitMatch[1]) ? splitMatch[1] : (/^我是/.test(q) ? q.split(/[，,。；;]/)[0] : "");
  const targetPart = selfPart ? q.slice(selfPart.length) : q;

  if (selfPart) {
    if (/男|小哥|先生/.test(selfPart) && !/女/.test(selfPart)) profile_patch.my_gender = "M";
    else if (/女|小姐姐|姑娘/.test(selfPart) && !/男/.test(selfPart)) profile_patch.my_gender = "F";

    const byM = selfPart.match(/(?:19|20)?([89]\d|0[0-5])\s*年/);
    if (byM) {
      const y2 = Number(byM[1]);
      profile_patch.my_birth_year = y2 >= 50 ? 1900 + y2 : 2000 + y2;
    }
    const hM = selfPart.match(/(1[5-9]\d)\s*(?:cm|厘米)?/i);
    if (hM) profile_patch.my_height_cm = Number(hM[1]);

    if (/博士/.test(selfPart)) profile_patch.my_edu_level = 5;
    else if (/硕士|研究生/.test(selfPart)) profile_patch.my_edu_level = 4;
    else if (/本科|学士/.test(selfPart)) profile_patch.my_edu_level = 3;
    else if (/大专|专科/.test(selfPart)) profile_patch.my_edu_level = 2;

    if (/有房|已买房|已购房/.test(selfPart) && !/无房|没房/.test(selfPart)) profile_patch.my_has_house = 1;
    if (/体制内|公务员|事业编|国企|央企|高校|三甲/.test(selfPart)) profile_patch.my_is_tizhi = 1;

    for (const c of COMMON_CITIES_EXPORT) {
      if (selfPart.includes(c)) {
        profile_patch.my_city = c;
        break;
      }
    }
  }

  if (/女嘉宾|女生|女孩|姑娘|女士|女性/.test(targetPart) && !/男嘉宾|男生/.test(targetPart)) {
    retrieve_filters.r_gender = "F";
    profile_patch.target_gender = "F";
  } else if (/男嘉宾|男生|男士|小哥|男性/.test(targetPart) && !/女嘉宾|女生/.test(targetPart)) {
    retrieve_filters.r_gender = "M";
    profile_patch.target_gender = "M";
  } else if (profile_patch.my_gender === "M") {
    retrieve_filters.r_gender = "F";
    profile_patch.target_gender = "F";
  } else if (profile_patch.my_gender === "F") {
    retrieve_filters.r_gender = "M";
    profile_patch.target_gender = "M";
  }

  const ageRange = targetPart.match(/(\d{2})\s*(?:[-~至到]|到)\s*(\d{2})\s*岁/);
  if (ageRange) {
    retrieve_filters.r_age_min = Number(ageRange[1]);
    retrieve_filters.r_age_max = Number(ageRange[2]);
  } else {
    const yrRange = targetPart.match(/([89]\d|0[0-5])\s*[-~至到]\s*([89]\d|0[0-5])\s*年/);
    if (yrRange) {
      const y1 = Number(yrRange[1]) >= 50 ? 1900 + Number(yrRange[1]) : 2000 + Number(yrRange[1]);
      const y2 = Number(yrRange[2]) >= 50 ? 1900 + Number(yrRange[2]) : 2000 + Number(yrRange[2]);
      const hi = Math.max(y1, y2);
      const lo = Math.min(y1, y2);
      retrieve_filters.r_age_min = 2026 - hi;
      retrieve_filters.r_age_max = 2026 - lo;
    } else if (/95后/.test(targetPart)) {
      retrieve_filters.r_age_max = 31;
    } else if (/90后/.test(targetPart)) {
      retrieve_filters.r_age_min = 27;
      retrieve_filters.r_age_max = 36;
    } else if (/00后/.test(targetPart)) {
      retrieve_filters.r_age_max = 26;
    }
  }

  const hRange = targetPart.match(/(1[4-9]\d)\s*[-~至到]\s*(1[5-9]\d|20\d)\s*(?:cm)?/i);
  if (hRange) {
    retrieve_filters.r_h_min = Number(hRange[1]);
    retrieve_filters.r_h_max = Number(hRange[2]);
  } else {
    const hMinM = targetPart.match(/(1[5-9]\d)\s*(?:cm|厘米)?\s*(?:以上|\+|及以上)/i);
    if (hMinM) retrieve_filters.r_h_min = Number(hMinM[1]);
  }

  if (/仅博士|博士专场/.test(targetPart)) retrieve_filters.r_edu_min = 5;
  else if (/硕博|硕士|研究生/.test(targetPart)) retrieve_filters.r_edu_min = 4;
  else if (/本科/.test(targetPart)) retrieve_filters.r_edu_min = 3;
  else if (/大专/.test(targetPart)) retrieve_filters.r_edu_min = 2;

  const cities = [];
  if (/江浙沪|长三角/.test(targetPart)) {
    cities.push("上海", "杭州", "南京", "苏州", "宁波", "无锡", "常州", "嘉兴", "绍兴");
  }
  if (/珠三角|大湾区/.test(targetPart)) {
    cities.push("深圳", "广州", "佛山", "东莞", "珠海", "惠州");
  }
  for (const c of COMMON_CITIES_EXPORT) {
    if (targetPart.includes(c) && !cities.includes(c)) cities.push(c);
  }
  if (cities.length) retrieve_filters.r_cities = cities.join(" ");

  if (/体制内|公务员|事业编|教师|医生|高校|国企|央企/.test(targetPart)) {
    if (/体制内|公务员|事业编|国企|央企/.test(targetPart)) retrieve_filters.r_tizhi = "1";
  }
  if (/有房|已购房/.test(targetPart) && !/不要求房/.test(targetPart)) retrieve_filters.r_house = "1";
  if (/未婚/.test(targetPart)) retrieve_filters.r_marital = "未婚";
  if (/零反向|无反向|满足(?:对方|她|他|TA)(?:硬)?(?:门槛|要求)|不冲突/.test(q)) {
    retrieve_filters.r_zero_warn = true;
  }

  const incWords = [];
  for (const kw of ["教师", "医生", "互联网", "金融", "科研", "温柔", "温和", "运动", "羽毛球", "旅游", "猫", "读书", "不抽烟", "情绪稳定"]) {
    if (targetPart.includes(kw) && kw !== "不抽烟") incWords.push(kw);
  }
  const excWords = [];
  if (/不抽烟|禁烟|无烟/.test(targetPart)) excWords.push("抽烟");
  if (/不异地|拒绝异地/.test(targetPart)) excWords.push("异地");

  if (incWords.length) retrieve_filters.r_inc = incWords.join(" ");
  if (excWords.length) retrieve_filters.r_exc = excWords.join(" ");

  if (Object.keys(profile_patch).length) notes.push("已提取个人画像参数");
  if (Object.keys(retrieve_filters).length) notes.push("已映射多维再检索过滤条件");

  return {
    action: "apply_search",
    profile_patch,
    retrieve_filters,
    summary: notes.length ? notes.join(" + ") : "已按语义初始化筛选条件",
  };
}

/* ==================== 三大 AI 操作提示词构造器 ==================== */
export function buildNlSearchModelPrompt(nlQuery, currentProfile) {
  return [
    "你是「寻缘雷达 MatchRadar V5.3」的智能择偶检索助手。请将用户的自然语言找人需求拆解为个人画像补丁（profile_patch）与 12 维再检索条件（retrieve_filters）。",
    `当前年份：2026年。用户当前画像参考：${JSON.stringify(currentProfile)}`,
    `用户输入的自然语言指令：${maskSensitiveText(nlQuery)}`,
    "",
    "请严格只输出一个合法的 JSON 代码块（```json ... ```），格式如下（未提及的字段省略或留空）：",
    "{",
    '  "action": "apply_search",',
    '  "summary": "一句话总结你为用户设置的画像与筛选策略",',
    '  "profile_patch": {',
    '    "my_gender": "M 或 F",',
    '    "my_birth_year": 1994,',
    '    "my_height_cm": 177,',
    '    "my_edu_level": 4,',
    '    "my_city": "上海",',
    '    "my_has_house": 1,',
    '    "my_is_tizhi": 0,',
    '    "target_gender": "F 或 M"',
    "  },",
    '  "retrieve_filters": {',
    '    "r_gender": "F 或 M 或 空字符串",',
    '    "r_age_min": 25,',
    '    "r_age_max": 32,',
    '    "r_h_min": 160,',
    '    "r_h_max": 178,',
    '    "r_edu_min": 3,',
    '    "r_cities": "空格分隔的具体城市名（如遇江浙沪请展开为 上海 杭州 南京 苏州 宁波 无锡）",',
    '    "r_tizhi": "1(仅体制内) 或 0(市场化) 或 空字符串",',
    '    "r_house": "1(有房) 或 空字符串",',
    '    "r_marital": "未婚 或 离异 或 空字符串",',
    '    "r_inc": "必须同时包含的关键词，空格分隔（精炼1-2个核心词，勿填过多导致0命中）",',
    '    "r_exc": "排除词，空格分隔",',
    '    "r_zero_warn": true',
    "  }",
    "}",
  ].join("\n");
}

export function buildMatchAdviceModelPrompt(candidate, userProfile) {
  const safeCand = {
    fingerprint: candidate.fingerprint,
    code_name: candidate.code_name,
    gender: candidate.gender,
    birth_year: candidate.birth_year,
    age: candidate.age,
    height_cm: candidate.height_cm,
    education: candidate.education,
    city: candidate.city,
    hometown: candidate.hometown,
    occupation: candidate.occupation,
    income_text: candidate.income_text,
    housing_car: candidate.housing_car,
    marital_status: candidate.marital_status,
    self_intro: candidate.self_intro,
    req_raw: candidate.req_raw,
    match: candidate.match,
  };
  return [
    "你是理性、温和、尊重双方边界的婚恋匹配参谋。请根据「我的个人画像」与「候选嘉宾公开档案及系统双向评分」，给出客观匹配诊断与 2 条得体不油腻的破冰自我介绍。",
    `我的画像：${JSON.stringify(userProfile)}`,
    `候选嘉宾档案：${JSON.stringify(safeCand)}`,
    "",
    "请严格只输出一个 JSON 代码块（```json ... ```），结构如下：",
    "{",
    '  "action": "match_advice",',
    `  "fingerprint": "${candidate.fingerprint}",`,
    `  "code_name": "${candidate.code_name}",`,
    '  "verdict": "一句话总体匹配结论（40字以内，客观指出契合度与核心关注点）",',
    '  "strengths": ["契合亮点1", "契合亮点2"],',
    '  "risks": ["需提前确认或留意的分歧点1（若无明显硬伤可写沟通建议）"],',
    '  "icebreakers": [',
    '    "破冰草稿A（简洁礼貌版：自然交代自身基本情况并呼应对方1个具体爱好或经历，80字左右）",',
    '    "破冰草稿B（共同话题切入版：围绕城市生活/职业/兴趣展开轻松提问，80字左右）"',
    "  ]",
    "}",
  ].join("\n");
}

export function buildSmallCityCopilotPrompt(params = {}) {
  const city = String(params.city || "").trim() || "目标小城";
  const county = String(params.county || "").trim();
  const locText = county ? `${city}（重点关注：${county}）` : city;
  const genderMap = { F: "仅限女嘉宾", M: "仅限男嘉宾", "": "男女不限" };
  const genderText = genderMap[String(params.gender || "").toUpperCase()] || "男女不限";
  const ageMin = params.age_min ? Number(params.age_min) : null;
  const ageMax = params.age_max ? Number(params.age_max) : null;
  const ageText = ageMin || ageMax ? `${ageMin || 20}–${ageMax || 42}岁` : "22–40岁";
  const eduMap = { 0: "学历不限", 2: "大专及以上", 3: "本科及以上", 4: "硕士及以上", 5: "博士" };
  const eduText = eduMap[Number(params.edu_min || 0)] || "学历不限";
  const keywords = String(params.keywords || "").trim();
  const customUrls = Array.isArray(params.custom_urls)
    ? params.custom_urls.filter(Boolean).slice(0, 5)
    : [];

  return [
    "你是「寻缘雷达 MatchRadar V5.3」的小城公开相亲信息采集与结构化提取专家。",
    `请帮我检索并整理「${locText}」近期真实、公开的个人征婚/相亲帖（严格遵守合规与反诈红线），提取为标准 JSON 数组。`,
    "",
    "【定制检索条件】",
    `- 目标城市：${locText}`,
    `- 寻找性别：${genderText} · 年龄范围：${ageText} · 最低学历：${eduText}`,
    keywords ? `- 重点关注关键词：${keywords}` : "- 重点关注：优先本地定居、信息完整、带清晰择偶要求的真实发帖",
    customUrls.length ? `- 优先解析以下指定公开链接：\n${customUrls.map((u) => `  * ${u}`).join("\n")}` : "- 推荐公开渠道：本地社区论坛（如19楼地市站/地方门户相亲版）、公开婚恋黄页/社区相亲角、百度贴吧相亲吧、公开相亲合集。",
    "",
    "【合规与反诈铁律（必须严格遵守）】",
    "1. 严禁抓取或引用珍爱网（zhenai.com）、世纪佳缘（jiayuan.com）、百合网（baihe.com）等商业婚恋争议站信息。",
    "2. 严格执行 3 年时效红线：仅保留 2023-12-01 及之后发布/更新的帖子，过期旧帖一律剔除。",
    "3. 100% 隐私脱敏：所有手机号、微信号、QQ号、邮箱、身份证号必须替换为 `[已脱敏]`。",
    "4. 仅限公开免登录网页内容，遇验证码或登录墙直接跳过，绝不编造虚构任何嘉宾资料。",
    "",
    "请严格只输出一个合法的 JSON 数组代码块（```json [ ... ] ```），每条记录包含以下字段（未注明可留空或 null）：",
    "```json",
    "[",
    "  {",
    `    "code_name": "${city}95女·小学教师",`,
    '    "gender": "F 或 M",',
    '    "birth_year": 1995,',
    '    "height_cm": 164,',
    '    "education": "本科 / 硕士 / 大专 / 博士",',
    `    "city": "${city}",`,
    `    "hometown": "${county || city}",`,
    '    "occupation": "职业或单位性质（如 体制内小学教师 / 国企财务）",',
    '    "income_text": "年薪约12万 或 未注明",',
    '    "housing_car": "有房有车 / 市区有房 / 未注明",',
    '    "marital_status": "未婚 / 离异未育 / 离异",',
    '    "self_intro": "客观精炼的个人简介（已脱敏联系方式）",',
    '    "req_raw": "对方择偶要求原文摘要",',
    '    "source_platform": "来源社区或专栏名（如 19楼嘉兴站 / 公开社区 / 公开专栏）",',
    '    "source_title": "原帖标题",',
    '    "source_url": "原帖公开 URL（严禁 T3 商业站链接）",',
    '    "source_tier": "tier_1（本地社区原生）或 tier_2（公开专栏整理）",',
    '    "published_at": "YYYY-MM-DD"',
    "  }",
    "]",
    "```",
  ].join("\n");
}

/* ==================== 内部通道调用函数（严格仅限本平台！） ==================== */
const RETRYABLE_AI_HTTP_STATUSES = new Set([400, 404, 405, 408, 422, 429, 500, 502, 503, 504]);

function getHeaderCI(headers, name) {
  if (!headers) return "";
  if (typeof headers.get === "function") return String(headers.get(name) || "");
  const target = String(name || "").toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (String(k).toLowerCase() === target) return String(v || "");
  }
  return "";
}

function mergeAttemptedModels(baseList = [], extraList = []) {
  const out = [];
  const seen = new Set();
  for (const src of [baseList, extraList]) {
    if (!Array.isArray(src)) continue;
    for (const item of src) {
      const raw = String(item ?? "").trim();
      const normalized = raw ? (raw === "auto" || raw === "default" ? "platform-auto" : raw) : "platform-auto";
      if (!seen.has(normalized)) {
        seen.add(normalized);
        out.push(normalized);
      }
    }
  }
  return out;
}

function pickHigherPriorityStatus(currentStatus, candidateStatus) {
  const cur = Number(currentStatus || 0) || 0;
  const cand = Number(candidateStatus || 0) || 0;
  if (!cand) return cur;
  if (!cur) return cand;
  const score = (s) => {
    if (s === 401 || s === 403 || s === 402) return 100;
    if (s === 503 || s === 504 || s === 429) return 90;
    if (s === 500 || s === 502) return 70;
    if (s === 400 || s === 422) return 60;
    if (s === 404 || s === 405) return 30;
    return 40;
  };
  return score(cand) >= score(cur) ? cand : cur;
}

function finalizeModelSuccess(
  res,
  {
    requestedModel = "",
    aliasedModel = "",
    aliasReason = "",
    taskTier = "fast",
    strictLocked = false,
    prompt,
    expectedAction,
  } = {}
) {
  const resolvedModel = String(res?.resolvedModel || res?.model || "").trim() || "platform-auto";
  const cleanResolved = sanitizeModelField(resolvedModel);
  const cleanRequested = sanitizeModelField(requestedModel);
  const cleanAliased = sanitizeModelField(aliasedModel);

  const sameFamilyMatch = Boolean(
    cleanRequested && cleanResolved && isSameModelFamilyAlias(cleanRequested, cleanResolved)
  );
  const sameFamilyAlias = Boolean(
    sameFamilyMatch && cleanResolved.toLowerCase() !== cleanRequested.toLowerCase()
  );
  const resolvedAlias = sameFamilyAlias ? resolvedModel : "";

  const aliasedDifferent = Boolean(
    cleanRequested && cleanAliased && !isSameModelFamilyAlias(cleanRequested, cleanAliased)
  );
  const resolvedDifferent = Boolean(
    cleanRequested && cleanResolved && !sameFamilyMatch
  );
  const fallbackUsed = sameFamilyMatch
    ? Boolean(res?.fellBack)
    : Boolean(res?.fallbackUsed || aliasedDifferent || resolvedDifferent);

  const fallbackReason = fallbackUsed
    ? String(
        res?.fallbackReason ||
          (aliasedDifferent ? aliasReason || "alias_cache" : "") ||
          "model_fallback"
      ).trim()
    : "";

  // 近期实测命中优先保存目录规范 ID（避免 deepseek-v4.1-flash 反向污染）
  if (sameFamilyMatch && cleanRequested) {
    recordVerifiedModel(cleanRequested);
  } else if (cleanResolved) {
    recordVerifiedModel(cleanResolved);
  }

  // 仅在非严格锁模、非同族别名、且明确因 400/404 不可用回落时才写 3 分钟短提示缓存
  if (
    !strictLocked &&
    cleanRequested &&
    fallbackUsed &&
    cleanResolved &&
    !sameFamilyMatch &&
    isModelUnavailableReason(fallbackReason)
  ) {
    recordFallbackAlias(cleanRequested, cleanResolved, fallbackReason);
  }

  const out = {
    ...res,
    model: resolvedModel,
    resolvedModel,
    requestedModel: cleanRequested,
    sameFamilyAlias,
    resolvedAlias,
    strictLocked: Boolean(strictLocked),
    fallbackUsed,
    fallbackReason,
    attemptedModels: mergeAttemptedModels(res?.attemptedModels || [], [resolvedModel]),
    taskTier: taskTier === "deep" ? "deep" : "fast",
    usage: res?.usage ?? null,
  };
  if (prompt !== undefined) out.prompt = prompt;
  if (expectedAction !== undefined) out.expectedAction = expectedAction;
  return out;
}

export async function callPlatformSsoDirect({
  visitorToken,
  model,
  taskTier = "fast",
  system,
  prompt,
  maxTokens,
  strictModelLock,
}) {
  const messages = [];
  if (system) messages.push({ role: "system", content: system });
  messages.push({ role: "user", content: prompt });

  const normalizedTier = taskTier === "deep" ? "deep" : "fast";
  const requestedModel = sanitizeModelField(model);
  const strictEnabled =
    strictModelLock === undefined ? isStrictModelLockEnabled() : Boolean(strictModelLock);
  const strictLocked = Boolean(strictEnabled && requestedModel);
  const chain = buildFrontendModelFallbackChain(requestedModel, normalizedTier, {
    strict: strictLocked,
  });

  const attemptedModels = [];
  let lastStatus = 0;
  let lastError = "";
  let firstFallbackReason = "";
  let lastFallbackReason = "";
  let sawNetworkOrDevGatewayMiss = false;

  const sendSsoReq = async (useModel, reqMaxTokens) => {
    const body = { stream: false, messages };
    if (useModel) body.model = useModel;
    if (reqMaxTokens) body.max_tokens = reqMaxTokens;
    return fetch(PLATFORM_AI_CHAT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${visitorToken}`,
      },
      body: JSON.stringify(body),
    });
  };

  for (let i = 0; i < chain.length; i++) {
    const useModel = chain[i];
    const attemptLabel = useModel || "platform-auto";
    if (!attemptedModels.includes(attemptLabel)) {
      attemptedModels.push(attemptLabel);
    }

    let curMaxTokens = Number(maxTokens) || 0;
    let lengthRetried = false;

    while (true) {
      let res;
      try {
        res = await sendSsoReq(useModel, curMaxTokens || undefined);
      } catch (netErr) {
        sawNetworkOrDevGatewayMiss = true;
        lastError = netErr?.message || "网络请求异常";
        lastFallbackReason = "network_error";
        if (!firstFallbackReason) firstFallbackReason = lastFallbackReason;
        break;
      }

      const status = Number(res?.status || 0) || 0;
      if (status === 401 || status === 403) {
        const clearedCurrent = clearPlatformVisitorSession({ tokenToMatch: visitorToken });
        return {
          ok: false,
          authExpired: clearedCurrent,
          staleAuth: !clearedCurrent,
          fallbackAllowed: false,
          status: status === 403 ? 403 : 401,
          error: "从简账号授权已过期或失效，请点击「重新一键授权」刷新登录态。",
          requestedModel,
          strictLocked,
          canRetryWithAuto: false,
          attemptedModels,
          fallbackReason: "auth_expired",
        };
      }

      const ct = getHeaderCI(res?.headers, "content-type").toLowerCase();
      const expectsJson = !ct || ct.includes("json");
      let data = null;
      let rawTextSnippet = "";

      if (expectsJson && typeof res?.json === "function") {
        data = await res.json().catch(() => null);
      }
      if (!data && typeof res?.text === "function") {
        rawTextSnippet = String(await res.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 180);
      }

      if (status === 402 || data?.error?.code === "insufficient_quota") {
        const quotaMsg =
          data?.error?.message ||
          (typeof data?.error === "string" ? data.error : "") ||
          data?.message ||
          "从简账号积分/额度不足，请前往从简平台查看额度后重试。";
        return {
          ok: false,
          fallbackAllowed: false,
          status: 402,
          error: quotaMsg,
          requestedModel,
          strictLocked,
          canRetryWithAuto: false,
          attemptedModels,
          fallbackReason: "quota_exhausted",
        };
      }

      if (data?.auth_expired) {
        const clearedCurrent = clearPlatformVisitorSession({ tokenToMatch: visitorToken });
        return {
          ok: false,
          authExpired: clearedCurrent,
          staleAuth: !clearedCurrent,
          fallbackAllowed: false,
          status: 401,
          error: data?.error || "从简账号授权已过期或失效，请点击「重新一键授权」刷新登录态。",
          requestedModel,
          strictLocked,
          canRetryWithAuto: false,
          attemptedModels,
          fallbackReason: "auth_expired",
        };
      }

      if (!data) {
        if (status === 404 || status === 405 || status === 0) {
          sawNetworkOrDevGatewayMiss = true;
        }
        lastStatus = pickHigherPriorityStatus(lastStatus, status);
        lastError = rawTextSnippet
          ? `HTTP ${status || "err"} 非 JSON 响应：${rawTextSnippet}`
          : `HTTP ${status || "err"} 非 JSON 响应`;
        lastFallbackReason = status ? `http_${status}` : "non_json_response";
        if (!firstFallbackReason) firstFallbackReason = lastFallbackReason;
        break;
      }

      if (!res.ok) {
        const msg =
          data?.error?.message ||
          (typeof data?.error === "string" ? data.error : "") ||
          data?.message ||
          `HTTP ${status}`;
        lastStatus = pickHigherPriorityStatus(lastStatus, status);
        lastError = String(msg).trim();
        lastFallbackReason = status ? `http_${status}` : "upstream_error";
        if (!firstFallbackReason) firstFallbackReason = lastFallbackReason;

        if (strictLocked) {
          return {
            ok: false,
            fallbackAllowed: false,
            status: status || 400,
            error: `已开启严格锁模：所选模型「${formatModelDisplayName(requestedModel)}」不可用（HTTP ${status}）：${lastError}`,
            requestedModel,
            strictLocked: true,
            canRetryWithAuto: true,
            attemptedModels,
            fallbackReason: lastFallbackReason,
          };
        }

        if (RETRYABLE_AI_HTTP_STATUSES.has(status) || status >= 500) {
          break;
        }
        return {
          ok: false,
          fallbackAllowed: false,
          status: status || 400,
          error: `本平台模型返回错误（HTTP ${status}）：${lastError}`,
          requestedModel,
          strictLocked: false,
          canRetryWithAuto: false,
          attemptedModels,
          fallbackReason: lastFallbackReason,
        };
      }

      const text = extractTextFromCompletionData(data);
      const finishReason = String(data?.choices?.[0]?.finish_reason || data?.stop_reason || "").toLowerCase();

      if (!text) {
        if ((finishReason === "length" || finishReason === "max_tokens") && !lengthRetried) {
          lengthRetried = true;
          curMaxTokens = Math.min(4096, Math.max(2400, (curMaxTokens || 1200) * 2));
          continue;
        }
        lastStatus = pickHigherPriorityStatus(lastStatus, 502);
        lastError =
          finishReason === "length" || finishReason === "max_tokens"
            ? "模型输出因 max_tokens 上限截断且正文为空"
            : "本平台模型返回内容为空";
        lastFallbackReason =
          finishReason === "length" || finishReason === "max_tokens"
            ? "empty_length_truncated"
            : "empty_content";
        if (!firstFallbackReason) firstFallbackReason = lastFallbackReason;
        if (strictLocked) {
          return {
            ok: false,
            fallbackAllowed: false,
            status: 502,
            error: `已开启严格锁模：所选模型「${formatModelDisplayName(requestedModel)}」${lastError}`,
            requestedModel,
            strictLocked: true,
            canRetryWithAuto: true,
            attemptedModels,
            fallbackReason: lastFallbackReason,
          };
        }
        break;
      }

      const resolvedModel = String(data?.model || useModel || "platform-auto").trim() || "platform-auto";
      const fellBack = i > 0;
      const sameFamilyMatch = Boolean(
        requestedModel &&
          resolvedModel &&
          resolvedModel !== "platform-auto" &&
          isSameModelFamilyAlias(requestedModel, resolvedModel)
      );
      const sameFamilyAlias = Boolean(
        sameFamilyMatch && resolvedModel.toLowerCase() !== requestedModel.toLowerCase()
      );
      const fallbackUsed =
        fellBack ||
        Boolean(requestedModel && resolvedModel && resolvedModel !== "platform-auto" && !sameFamilyMatch);
      const fallbackReason = fellBack
        ? firstFallbackReason || lastFallbackReason || "model_fallback"
        : fallbackUsed
          ? "platform_rerouted"
          : "";

      return {
        ok: true,
        channel: "platform_sso_direct",
        model: resolvedModel,
        resolvedModel,
        requestedModel,
        sameFamilyAlias,
        resolvedAlias: sameFamilyAlias ? resolvedModel : "",
        strictLocked,
        fellBack,
        fallbackUsed,
        fallbackReason,
        attemptedModels,
        autoRouted: !requestedModel || fellBack,
        text,
        parsed: extractJsonFromModelText(text),
        usage: normalizeUsage(data?.usage),
      };
    }
  }

  const allowBackendFallback = strictLocked
    ? sawNetworkOrDevGatewayMiss
    : lastStatus !== 401 && lastStatus !== 402 && lastStatus !== 403;

  return {
    ok: false,
    status: lastStatus || 503,
    fallbackAllowed: allowBackendFallback,
    error: strictLocked
      ? `已开启严格锁模：所选模型「${formatModelDisplayName(requestedModel)}」当前不可用（${lastError || `HTTP ${lastStatus || 503}`}）`
      : lastError || `HTTP ${lastStatus || 503}`,
    requestedModel,
    strictLocked,
    canRetryWithAuto: Boolean(strictLocked && lastStatus !== 401 && lastStatus !== 402 && lastStatus !== 403),
    attemptedModels,
    fallbackReason: lastFallbackReason || firstFallbackReason || (lastStatus ? `http_${lastStatus}` : "all_models_failed"),
  };
}

async function callSameOriginOperate({
  visitorToken,
  apiKey,
  model,
  taskTier = "fast",
  system,
  prompt,
  urlsToFetch,
  baseUrl,
  maxTokens,
  strictModelLock,
}) {
  const requestedModel = sanitizeModelField(model);
  const strictEnabled =
    strictModelLock === undefined ? isStrictModelLockEnabled() : Boolean(strictModelLock);
  const strictLocked = Boolean(strictEnabled && requestedModel);
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (visitorToken) headers["X-OC-Visitor-Token"] = visitorToken;
  if (apiKey) headers["X-Clarvy-Key"] = apiKey;

  const res = await fetch("./api/ai/operate", {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: requestedModel,
      strict_model: strictEnabled,
      task_tier: taskTier === "deep" ? "deep" : "fast",
      system,
      prompt,
      urls_to_fetch: urlsToFetch,
      base_url: normalizeOfficialBaseUrl(baseUrl),
      max_tokens: maxTokens,
    }),
  });

  const status = Number(res?.status || 0) || 0;
  const ct = getHeaderCI(res?.headers, "content-type").toLowerCase();
  const expectsJson = !ct || ct.includes("json");
  const data = expectsJson && typeof res?.json === "function" ? await res.json().catch(() => null) : null;

  if (!data) {
    const snippet = typeof res?.text === "function"
      ? String(await res.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 160)
      : "";
    return {
      ok: false,
      fallbackAllowed: !strictLocked,
      status,
      error: snippet ? `同源 AI 接口返回 HTTP ${status || "err"}：${snippet}` : `同源 AI 接口返回 HTTP ${status || "err"}（非 JSON 响应）`,
      requestedModel,
      strictLocked,
      canRetryWithAuto: Boolean(strictLocked),
      attemptedModels: requestedModel ? [requestedModel] : ["platform-auto"],
      fallbackReason: status ? `http_${status}` : "non_json_response",
    };
  }

  const backendAttempted = Array.isArray(data.attempted_models)
    ? data.attempted_models
    : Array.isArray(data.attemptedModels)
      ? data.attemptedModels
      : [];

  if (res.ok && data && data.ok) {
    const text = extractTextFromCompletionData(data);
    const resolvedModel = data.model || requestedModel || "platform-auto";
    const backendRequested = sanitizeModelField(data.requested_model ?? requestedModel);
    const sameFamilyMatch = Boolean(
      backendRequested &&
        resolvedModel &&
        resolvedModel !== "platform-auto" &&
        isSameModelFamilyAlias(backendRequested, resolvedModel)
    );
    const sameFamilyAlias = Boolean(
      sameFamilyMatch && resolvedModel.toLowerCase() !== backendRequested.toLowerCase()
    );
    const fallbackUsed = sameFamilyMatch
      ? false
      : Boolean(data.fallback_used) ||
        Boolean(backendRequested && resolvedModel && resolvedModel !== "platform-auto" && !sameFamilyMatch);
    return {
      ok: true,
      channel: data.channel || (visitorToken ? "platform_sso_backend" : "same_origin_proxy"),
      model: resolvedModel,
      resolvedModel,
      requestedModel: backendRequested,
      sameFamilyAlias,
      resolvedAlias: sameFamilyAlias ? resolvedModel : "",
      strictLocked: Boolean(data.strict_locked ?? strictLocked),
      fallbackUsed,
      fallbackReason: fallbackUsed ? String(data.fallback_reason || "backend_fallback").trim() : "",
      attemptedModels: mergeAttemptedModels(backendAttempted, [resolvedModel]),
      autoRouted: Boolean(data.auto_routed) || !requestedModel || fallbackUsed,
      text,
      parsed: extractJsonFromModelText(text),
      usage: normalizeUsage(data.usage),
    };
  }

  if (status === 401 || status === 403 || data?.auth_expired) {
    const isSsoExpired = Boolean(visitorToken && !apiKey) || data?.channel === "platform_sso" || (!apiKey && Boolean(data?.auth_expired));
    if (isSsoExpired) {
      const clearedCurrent = visitorToken ? clearPlatformVisitorSession({ tokenToMatch: visitorToken }) : false;
      return {
        ok: false,
        authExpired: clearedCurrent,
        staleAuth: !clearedCurrent,
        fallbackAllowed: false,
        status: 401,
        error: data?.error || "从简账号授权已过期或失效，请重新点击「一键授权本平台 AI」。",
        requestedModel,
        strictLocked,
        canRetryWithAuto: false,
        attemptedModels: backendAttempted,
        fallbackReason: "auth_expired",
      };
    }
    return {
      ok: false,
      fallbackAllowed: false,
      status: status === 403 ? 403 : 401,
      error: data?.error || `本平台模型鉴权未通过（HTTP ${status || 401}），请检查授权状态或 oc-cc. Key。`,
      requestedModel,
      strictLocked,
      canRetryWithAuto: false,
      attemptedModels: backendAttempted,
      fallbackReason: "auth_failed",
    };
  }

  if (status === 402) {
    return {
      ok: false,
      fallbackAllowed: false,
      status: 402,
      error: data?.error || "从简账号积分/额度不足，请前往从简平台查看额度后重试。",
      requestedModel,
      strictLocked,
      canRetryWithAuto: false,
      attemptedModels: backendAttempted,
      fallbackReason: "quota_exhausted",
    };
  }

  const errMsg =
    data?.error?.message ||
    (typeof data?.error === "string" ? data.error : "") ||
    data?.message ||
    `同源 AI 接口返回 HTTP ${status}`;
  const respStrict = Boolean(data?.strict_locked ?? strictLocked);
  return {
    ok: false,
    fallbackAllowed: respStrict ? false : status === 404 || status === 429 || status >= 500,
    status,
    error: String(errMsg).trim(),
    requestedModel,
    strictLocked: respStrict,
    canRetryWithAuto: Boolean(data?.can_retry_with_auto ?? respStrict),
    attemptedModels: backendAttempted,
    fallbackReason: String(data?.fallback_reason || (status ? `http_${status}` : "backend_error")).trim(),
  };
}

/* ==================== 多通道统一调用执行器（严格按本平台优先级 + 任务分层路由） ==================== */
export async function invokeClarvyPlatformModel({
  prompt,
  system = "你是从简Clarvy驱动的寻缘雷达结构化JSON智能引擎，严格输出合法JSON。",
  urlsToFetch = [],
  expectedAction = "generic",
  taskTier = "fast",
  modelOverride = "",
  maxTokens = 2048,
  strictModelLock,
  forceAuto = false,
}) {
  const cfg = loadAiConfig();
  const visitorToken = getPlatformVisitorToken();
  const apiKey = (cfg.apiKey || "").trim();
  const normalizedTier = taskTier === "deep" ? "deep" : "fast";
  const requestedModel = forceAuto ? AUTO_MODEL_ID : resolveModelForTier(normalizedTier, modelOverride);
  const strictEnabled = forceAuto
    ? false
    : strictModelLock === undefined
      ? isStrictModelLockEnabled(cfg)
      : Boolean(strictModelLock);
  const strictLocked = Boolean(strictEnabled && requestedModel);

  // 严格锁模时绝不用别名缓存跳过用户所选模型；仅在用户主动关闭严格锁模时读取 3 分钟短提示缓存
  const aliasEntry = !strictLocked && requestedModel ? getFallbackAliasEntry(requestedModel) : null;
  const aliasedModel = aliasEntry?.model || "";
  const aliasReason = aliasEntry?.reason || "";
  let effectiveModel = strictLocked ? requestedModel : aliasedModel || requestedModel;
  const baseUrl = normalizeOfficialBaseUrl(cfg.baseUrl);

  // ③ 若访客本人未授权也未配置个人 Key，引导一键授权或对话协同兜底（绝不走服务端站长兜底）
  if (!visitorToken && !apiKey) {
    return {
      ok: false,
      needsCopilot: true,
      needsAuth: true,
      status: 401,
      error: "尚未连接本人从简 AI（本站 AI 仅消耗访客本人从简额度）：请先点一下「一键授权本平台 AI」即可免填 Key 直调。",
      reason: "尚未连接本人从简 AI（本站 AI 仅消耗访客本人从简额度）：点一下「一键授权本平台 AI」即可免填 Key 直调，或展开下方「本平台网页对话协同」复制指令执行并回填。",
      prompt,
      expectedAction,
      taskTier: normalizedTier,
      requestedModel,
      strictLocked,
      canRetryWithAuto: false,
      attemptedModels: [],
      fallbackReason: "needs_auth",
    };
  }

  let lastStatus = 0;
  let lastError = "";
  let lastFallbackReason = "";
  let attemptedModels = [];

  const recordChannelFailure = (res) => {
    if (!res || typeof res !== "object") return;
    if (Array.isArray(res.attemptedModels) && res.attemptedModels.length) {
      attemptedModels = mergeAttemptedModels(attemptedModels, res.attemptedModels);
    }
    const prevStatus = lastStatus;
    lastStatus = pickHigherPriorityStatus(lastStatus, res.status);
    const errText = String(res.error || res.reason || "").trim();
    if (errText && (!lastError || lastStatus !== prevStatus || res.status === 503 || res.status === 504 || res.status === 429)) {
      lastError = errText;
    }
    if (res.fallbackReason && (!lastFallbackReason || lastStatus !== prevStatus)) {
      lastFallbackReason = String(res.fallbackReason).trim();
    }
  };

  const invalidateAliasIfUsed = () => {
    if (requestedModel && aliasedModel && aliasedModel !== requestedModel) {
      clearFallbackAlias(requestedModel);
      effectiveModel = requestedModel;
    }
  };

  // ① 优先通道：从简账号一键授权 (oc_visitor_tok)
  if (visitorToken) {
    const needServerFetch = Array.isArray(urlsToFetch) && urlsToFetch.length > 0;

    if (needServerFetch) {
      try {
        const backendRes = await callSameOriginOperate({
          visitorToken,
          apiKey: "",
          model: effectiveModel,
          taskTier: normalizedTier,
          system,
          prompt,
          urlsToFetch,
          baseUrl,
          maxTokens,
          strictModelLock: strictEnabled,
        });
        if (backendRes.ok) {
          return finalizeModelSuccess(backendRes, {
            requestedModel,
            aliasedModel,
            aliasReason,
            taskTier: normalizedTier,
            strictLocked,
            prompt,
            expectedAction,
          });
        }
        recordChannelFailure(backendRes);
        if (backendRes.authExpired) {
          return {
            ok: false,
            authExpired: true,
            needsAuth: true,
            needsCopilot: false,
            status: backendRes.status || 401,
            error: backendRes.error,
            reason: backendRes.error,
            lastError: backendRes.error,
            attemptedModels,
            fallbackReason: "auth_expired",
            requestedModel,
            strictLocked,
            canRetryWithAuto: false,
            taskTier: normalizedTier,
            prompt,
            expectedAction,
          };
        }
        if (backendRes.status === 402) {
          return {
            ...backendRes,
            needsCopilot: false,
            reason: backendRes.error,
            lastError: backendRes.error,
            attemptedModels,
            requestedModel,
            strictLocked,
            canRetryWithAuto: false,
            taskTier: normalizedTier,
            prompt,
            expectedAction,
          };
        }
        if (strictLocked && !backendRes.fallbackAllowed) {
          return {
            ok: false,
            needsCopilot: false,
            status: backendRes.status || lastStatus || 400,
            error: backendRes.error,
            reason: backendRes.error,
            lastError: backendRes.error,
            attemptedModels,
            fallbackReason: backendRes.fallbackReason || lastFallbackReason,
            requestedModel,
            strictLocked: true,
            canRetryWithAuto: true,
            taskTier: normalizedTier,
            prompt,
            expectedAction,
          };
        }
        invalidateAliasIfUsed();
      } catch (err) {
        recordChannelFailure({ error: err?.message || "同源后端调用异常", fallbackReason: "network_error" });
      }
    }

    try {
      const directSsoRes = await callPlatformSsoDirect({
        visitorToken,
        model: effectiveModel,
        taskTier: normalizedTier,
        system,
        prompt,
        maxTokens,
        strictModelLock: strictEnabled,
      });
      if (directSsoRes.ok) {
        return finalizeModelSuccess(directSsoRes, {
          requestedModel,
          aliasedModel,
          aliasReason,
          taskTier: normalizedTier,
          strictLocked,
          prompt,
          expectedAction,
        });
      }
      recordChannelFailure(directSsoRes);
      if (directSsoRes.authExpired) {
        return {
          ok: false,
          authExpired: true,
          needsAuth: true,
          needsCopilot: false,
          status: directSsoRes.status || 401,
          error: directSsoRes.error,
          reason: directSsoRes.error,
          lastError: directSsoRes.error,
          attemptedModels,
          fallbackReason: "auth_expired",
          requestedModel,
          strictLocked,
          canRetryWithAuto: false,
          taskTier: normalizedTier,
          prompt,
          expectedAction,
        };
      }
      if (directSsoRes.status === 402) {
        return {
          ok: false,
          needsCopilot: false,
          needsAuth: false,
          status: 402,
          error: directSsoRes.error,
          reason: directSsoRes.error,
          lastError: directSsoRes.error,
          attemptedModels,
          fallbackReason: "quota_exhausted",
          requestedModel,
          strictLocked,
          canRetryWithAuto: false,
          taskTier: normalizedTier,
          prompt,
          expectedAction,
        };
      }
      invalidateAliasIfUsed();
      // 严格锁模时网关明确返回模型错误，绝不落入 callSameOriginOperate 二次偷换
      if (!directSsoRes.fallbackAllowed && directSsoRes.error) {
        return {
          ok: false,
          needsCopilot: false,
          status: directSsoRes.status || lastStatus || 400,
          error: directSsoRes.error,
          reason: directSsoRes.error,
          lastError: directSsoRes.error,
          attemptedModels,
          fallbackReason: directSsoRes.fallbackReason || lastFallbackReason,
          requestedModel,
          strictLocked: Boolean(directSsoRes.strictLocked ?? strictLocked),
          canRetryWithAuto: Boolean(directSsoRes.canRetryWithAuto ?? strictLocked),
          taskTier: normalizedTier,
          prompt,
          expectedAction,
        };
      }
    } catch (err) {
      // /__oc_site_ai 网关不可达时（如本地开发），继续尝试同源后端 /api/ai/operate 附加 X-OC-Visitor-Token
      recordChannelFailure({ error: err?.message || "前端直连 AI 网关不可达", fallbackReason: "network_error" });
    }

    if (!needServerFetch) {
      try {
        const backendRes = await callSameOriginOperate({
          visitorToken,
          apiKey: "",
          model: effectiveModel,
          taskTier: normalizedTier,
          system,
          prompt,
          urlsToFetch,
          baseUrl,
          maxTokens,
          strictModelLock: strictEnabled,
        });
        if (backendRes.ok) {
          return finalizeModelSuccess(backendRes, {
            requestedModel,
            aliasedModel,
            aliasReason,
            taskTier: normalizedTier,
            strictLocked,
            prompt,
            expectedAction,
          });
        }
        recordChannelFailure(backendRes);
        if (backendRes.authExpired) {
          return {
            ok: false,
            authExpired: true,
            needsAuth: true,
            needsCopilot: false,
            status: backendRes.status || 401,
            error: backendRes.error,
            reason: backendRes.error,
            lastError: backendRes.error,
            attemptedModels,
            fallbackReason: "auth_expired",
            requestedModel,
            strictLocked,
            canRetryWithAuto: false,
            taskTier: normalizedTier,
            prompt,
            expectedAction,
          };
        }
        if (backendRes.status === 402) {
          return {
            ok: false,
            needsCopilot: false,
            status: 402,
            error: backendRes.error,
            reason: backendRes.error,
            lastError: backendRes.error,
            attemptedModels,
            fallbackReason: "quota_exhausted",
            requestedModel,
            strictLocked,
            canRetryWithAuto: false,
            taskTier: normalizedTier,
            prompt,
            expectedAction,
          };
        }
        invalidateAliasIfUsed();
        if (!backendRes.fallbackAllowed && backendRes.error) {
          return {
            ok: false,
            needsCopilot: false,
            status: backendRes.status || lastStatus || 400,
            error: backendRes.error,
            reason: backendRes.error,
            lastError: backendRes.error,
            attemptedModels,
            fallbackReason: backendRes.fallbackReason || lastFallbackReason,
            requestedModel,
            strictLocked: Boolean(backendRes.strictLocked ?? strictLocked),
            canRetryWithAuto: Boolean(backendRes.canRetryWithAuto ?? strictLocked),
            taskTier: normalizedTier,
            prompt,
            expectedAction,
          };
        }
      } catch (err) {
        recordChannelFailure({ error: err?.message || "同源后端 AI 通道不可达", fallbackReason: "network_error" });
      }
    }
  }

  // ② 其次通道：访客本人从简 API Key (oc-cc.)（永久禁止无凭证走服务端兜底）
  if (apiKey) {
    try {
      const proxyRes = await callSameOriginOperate({
        visitorToken: "",
        apiKey,
        model: effectiveModel,
        taskTier: normalizedTier,
        system,
        prompt,
        urlsToFetch,
        baseUrl,
        maxTokens,
        strictModelLock: strictEnabled,
      });
      if (proxyRes.ok) {
        return finalizeModelSuccess(proxyRes, {
          requestedModel,
          aliasedModel,
          aliasReason,
          taskTier: normalizedTier,
          strictLocked,
          prompt,
          expectedAction,
        });
      }
      recordChannelFailure(proxyRes);
      if (proxyRes.status === 401 || proxyRes.status === 402 || proxyRes.status === 403) {
        return {
          ok: false,
          needsCopilot: false,
          status: proxyRes.status,
          error: proxyRes.error,
          reason: proxyRes.error,
          lastError: proxyRes.error,
          attemptedModels,
          fallbackReason: proxyRes.fallbackReason || (proxyRes.status === 402 ? "quota_exhausted" : "auth_failed"),
          requestedModel,
          strictLocked,
          canRetryWithAuto: false,
          taskTier: normalizedTier,
          prompt,
          expectedAction,
        };
      }
      if (strictLocked && !proxyRes.fallbackAllowed) {
        return {
          ok: false,
          needsCopilot: false,
          status: proxyRes.status || lastStatus || 400,
          error: proxyRes.error,
          reason: proxyRes.error,
          lastError: proxyRes.error,
          attemptedModels,
          fallbackReason: proxyRes.fallbackReason || lastFallbackReason,
          requestedModel,
          strictLocked: true,
          canRetryWithAuto: true,
          taskTier: normalizedTier,
          prompt,
          expectedAction,
        };
      }
      invalidateAliasIfUsed();
    } catch (err) {
      recordChannelFailure({ error: err?.message || "同源 Key 代理不可达", fallbackReason: "network_error" });
    }
  }

  // 仅允许向本平台官方 Anthropic 端点直连尝试（绝不发往任何外部第三方模型 URL）
  if (apiKey) {
    try {
      const directModel = strictLocked ? requestedModel : effectiveModel || loadDynamicModels()[0] || "";
      if (!directModel) {
        return {
          ok: false,
          needsCopilot: false,
          status: lastStatus || 503,
          error: lastError || "未检测到同源 AI 代理且尚未选定具体模型 ID：请点击「检测连通性」拉取可用列表，或使用「从简账号一键授权」由平台自动调度。",
          reason: lastError || "未检测到同源 AI 代理且尚未选定具体模型 ID：请点击「检测连通性」拉取可用列表，或使用「从简账号一键授权」由平台自动调度。",
          lastError: lastError || "",
          attemptedModels,
          fallbackReason: lastFallbackReason || "no_direct_model",
          requestedModel,
          strictLocked,
          canRetryWithAuto: Boolean(strictLocked),
          taskTier: normalizedTier,
          prompt,
          expectedAction,
        };
      }
      attemptedModels = mergeAttemptedModels(attemptedModels, [directModel]);
      const endpoint = `${baseUrl}/v1/messages`;
      const directRes = await fetch(endpoint, {
        method: "POST",
        mode: "cors",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          Authorization: `Bearer ${apiKey}`,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: directModel,
          max_tokens: maxTokens || 2048,
          system,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      const data = await directRes.json().catch(() => ({}));
      if (!directRes.ok) {
        const msg = data?.error?.message || data?.error || `HTTP ${directRes.status}`;
        recordChannelFailure({
          status: directRes.status,
          error: String(msg),
          fallbackReason: `http_${directRes.status}`,
        });
        return {
          ok: false,
          needsCopilot: false,
          status: directRes.status,
          error: strictLocked
            ? `已开启严格锁模：所选模型「${formatModelDisplayName(requestedModel)}」返回错误（HTTP ${directRes.status}）：${msg}`
            : `本平台模型返回错误（HTTP ${directRes.status}）：${msg}`,
          reason: strictLocked
            ? `已开启严格锁模：所选模型「${formatModelDisplayName(requestedModel)}」返回错误（HTTP ${directRes.status}）：${msg}`
            : `本平台模型返回错误（HTTP ${directRes.status}）：${msg}`,
          lastError: String(msg),
          attemptedModels,
          fallbackReason: `http_${directRes.status}`,
          requestedModel,
          strictLocked,
          canRetryWithAuto: Boolean(strictLocked && directRes.status !== 401 && directRes.status !== 402 && directRes.status !== 403),
          taskTier: normalizedTier,
          prompt,
          expectedAction,
        };
      }
      const text = extractTextFromCompletionData(data);
      const resolvedModel = data?.model || directModel;
      return finalizeModelSuccess(
        {
          ok: true,
          channel: "official_key_direct",
          model: resolvedModel,
          resolvedModel,
          autoRouted: !requestedModel,
          text,
          parsed: extractJsonFromModelText(text),
          usage: normalizeUsage(data?.usage),
        },
        {
          requestedModel,
          aliasedModel,
          aliasReason,
          taskTier: normalizedTier,
          strictLocked,
          prompt,
          expectedAction,
        }
      );
    } catch (err) {
      recordChannelFailure({ error: err?.message || "直连官方端点失败（CORS 或网络异常）", fallbackReason: "network_error" });
    }
  }

  // 所有已授权通道均失败：严禁吞错，返回诚实具体的 HTTP 状态、已尝试模型与上游报错
  const chainList = attemptedModels.length
    ? attemptedModels
    : [effectiveModel || requestedModel || "platform-auto"];
  const chainDisplay = chainList.map((m) => formatModelDisplayName(m)).join(" → ");
  const statusTag = lastStatus ? `HTTP ${lastStatus}` : "网络/上游异常";
  const detailText = lastError ? `：${lastError}` : "";
  const honestError = strictLocked
    ? `已开启严格锁模：所选模型「${formatModelDisplayName(requestedModel)}」当前不可用（${statusTag}）${detailText}。未静默切换替身，可点击「临时切自动调度重试」或更换模型。`
    : `本平台 AI 接口暂不可用（${statusTag} · 已自动尝试 ${chainDisplay}）${detailText}`;

  return {
    ok: false,
    needsCopilot: false,
    needsAuth: false,
    status: lastStatus || 503,
    error: honestError,
    reason: honestError,
    lastError: lastError || honestError,
    attemptedModels: chainList,
    fallbackReason: lastFallbackReason || (lastStatus ? `http_${lastStatus}` : "all_channels_failed"),
    requestedModel,
    strictLocked,
    canRetryWithAuto: Boolean(strictLocked && lastStatus !== 401 && lastStatus !== 402 && lastStatus !== 403),
    taskTier: normalizedTier,
    prompt,
    expectedAction,
  };
}

/* ==================== 连通性检测（支持 SSO 一键授权 与 高级 Key 两种方式，支持双槽精准探测） ==================== */
function parseConnectivitySlotOpts(slotOrOpts) {
  let slot = "fast";
  let explicitModel = null;
  let bypassAlias = true;
  if (typeof slotOrOpts === "string") {
    slot = slotOrOpts === "deep" ? "deep" : "fast";
  } else if (slotOrOpts && typeof slotOrOpts === "object") {
    slot = slotOrOpts.slot === "deep" ? "deep" : "fast";
    if (slotOrOpts.model !== undefined && slotOrOpts.model !== null) {
      explicitModel = sanitizeModelField(slotOrOpts.model);
    }
    if (slotOrOpts.bypassAlias !== undefined) {
      bypassAlias = Boolean(slotOrOpts.bypassAlias);
    }
  }
  return { slot, explicitModel, bypassAlias };
}

export async function checkPlatformSsoConnectivity(slotOrOpts = "fast") {
  const { slot, explicitModel, bypassAlias } = parseConnectivitySlotOpts(slotOrOpts);
  const visitorToken = getPlatformVisitorToken();
  if (!visitorToken) {
    return {
      ok: false,
      slot,
      needsAuth: true,
      requestedModel: "",
      model: "",
      fallbackUsed: false,
      fallbackReason: "needs_auth",
      strictLocked: false,
      sameFamilyAlias: false,
      status: 401,
      error: "当前尚未连接从简账号，请先点击「一键授权本平台 AI」。",
    };
  }
  const cfg = loadAiConfig();
  const requestedModel = explicitModel !== null ? explicitModel : resolveModelForTier(slot);
  const strictEnabled = isStrictModelLockEnabled(cfg);
  const strictLocked = Boolean(strictEnabled && requestedModel);

  // 连通性测试强制绕过别名缓存并先清除旧别名，实打实测试指定槽位所选模型
  if (requestedModel && bypassAlias !== false) {
    clearFallbackAlias(requestedModel);
  }

  let lastStatus = 0;
  let lastError = "";
  let lastFallbackReason = "";
  let attemptedModels = [];

  // 先尝试前端直调同源 /__oc_site_ai/v1/chat/completions
  try {
    const directRes = await callPlatformSsoDirect({
      visitorToken,
      model: requestedModel,
      taskTier: slot,
      prompt: "请只回复 OK",
      maxTokens: 32,
      strictModelLock: strictEnabled,
    });
    if (directRes.ok) {
      const actualModel = directRes.resolvedModel || directRes.model || "platform-auto";
      const cleanActual = sanitizeModelField(actualModel);
      const sameFamilyMatch = Boolean(
        requestedModel && cleanActual && isSameModelFamilyAlias(requestedModel, cleanActual)
      );
      const sameFamilyAlias = Boolean(
        sameFamilyMatch && cleanActual.toLowerCase() !== requestedModel.toLowerCase()
      );
      const resolvedAlias = sameFamilyAlias ? actualModel : "";
      const fallbackUsed = sameFamilyMatch
        ? Boolean(directRes.fellBack)
        : Boolean(
            directRes.fallbackUsed ||
              (requestedModel && actualModel && actualModel !== "platform-auto" && !sameFamilyMatch)
          );
      const fallbackReason = fallbackUsed ? String(directRes.fallbackReason || "model_fallback").trim() : "";
      const autoRouted = !requestedModel || fallbackUsed;

      if (sameFamilyMatch && requestedModel) {
        recordVerifiedModel(requestedModel);
      } else if (cleanActual) {
        recordVerifiedModel(cleanActual);
      }
      if (
        !strictLocked &&
        requestedModel &&
        fallbackUsed &&
        cleanActual &&
        !sameFamilyMatch &&
        isModelUnavailableReason(fallbackReason)
      ) {
        recordFallbackAlias(requestedModel, cleanActual, fallbackReason);
      }

      const slotLabel = slot === "deep" ? "深度槽" : "轻量槽";
      return {
        ok: true,
        slot,
        status: 200,
        error: "",
        channel: "platform_sso_direct",
        model: actualModel,
        resolvedModel: actualModel,
        requestedModel,
        sameFamilyAlias,
        resolvedAlias,
        strictLocked,
        fallbackUsed,
        fallbackReason,
        attemptedModels: directRes.attemptedModels || [actualModel],
        autoRouted,
        message: sameFamilyAlias
          ? `${slotLabel}连通正常（精确命中：${formatModelDisplayName(requestedModel)} → 上游别名 ${actualModel}）`
          : autoRouted
            ? `${slotLabel}连通正常（${fallbackUsed ? `已回落：${formatModelDisplayName(requestedModel)} → ` : "平台自动调度，本次命中："}${formatModelDisplayName(actualModel)}）`
            : `${slotLabel}连通正常（精确命中：${formatModelDisplayName(actualModel)}）`,
      };
    }
    if (directRes.authExpired) {
      return {
        ok: false,
        slot,
        authExpired: true,
        status: directRes.status || 401,
        requestedModel,
        model: "",
        fallbackUsed: false,
        fallbackReason: "auth_expired",
        strictLocked,
        sameFamilyAlias: false,
        error: directRes.error || "从简账号授权已过期或失效，请重新点击「一键授权本平台 AI」。",
        attemptedModels: directRes.attemptedModels || [],
      };
    }
    if (directRes.status === 402) {
      return {
        ok: false,
        slot,
        status: 402,
        requestedModel,
        model: "",
        fallbackUsed: false,
        fallbackReason: "quota_exhausted",
        strictLocked,
        sameFamilyAlias: false,
        error: directRes.error || "从简账号积分/额度不足，请前往从简平台查看额度后重试。",
        attemptedModels: directRes.attemptedModels || [],
      };
    }
    if (strictLocked && !directRes.fallbackAllowed) {
      return {
        ok: false,
        slot,
        status: directRes.status || 400,
        requestedModel,
        model: "",
        fallbackUsed: false,
        fallbackReason: directRes.fallbackReason || "",
        strictLocked: true,
        canRetryWithAuto: true,
        sameFamilyAlias: false,
        attemptedModels: directRes.attemptedModels || [requestedModel],
        error: directRes.error || `所选模型「${formatModelDisplayName(requestedModel)}」测试未通过`,
      };
    }
    lastStatus = pickHigherPriorityStatus(lastStatus, directRes.status);
    lastError = directRes.error || "";
    lastFallbackReason = directRes.fallbackReason || "";
    attemptedModels = mergeAttemptedModels(attemptedModels, directRes.attemptedModels || []);
  } catch (err) {
    lastError = err?.message || "";
  }

  // 兜底尝试同源后端 /api/ai/usage 附带 X-OC-Visitor-Token（同样透传 slot 与 strict_model）
  try {
    const r = await fetch("./api/ai/usage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-OC-Visitor-Token": visitorToken,
      },
      body: JSON.stringify({
        base_url: cfg.baseUrl,
        model: requestedModel,
        task_tier: slot,
        strict_model: strictEnabled,
      }),
    });
    const ct = getHeaderCI(r?.headers, "content-type").toLowerCase();
    if (!ct || ct.includes("json")) {
      const d = await r.json().catch(() => ({}));
      if (r.status === 401 || r.status === 403 || d?.auth_expired) {
        const clearedCurrent = clearPlatformVisitorSession({ tokenToMatch: visitorToken });
        return {
          ok: false,
          slot,
          authExpired: clearedCurrent,
          staleAuth: !clearedCurrent,
          status: 401,
          requestedModel,
          model: "",
          fallbackUsed: false,
          fallbackReason: "auth_expired",
          strictLocked,
          sameFamilyAlias: false,
          error: d?.error || "从简账号授权已过期，请重新一键授权。",
        };
      }
      if (r.status === 402) {
        return {
          ok: false,
          slot,
          status: 402,
          requestedModel,
          model: "",
          fallbackUsed: false,
          fallbackReason: "quota_exhausted",
          strictLocked,
          sameFamilyAlias: false,
          error: d?.error || "从简账号积分/额度不足。",
        };
      }
      if (r.ok && d?.ok) {
        const actualModel = d.model || "platform-auto";
        const cleanActual = sanitizeModelField(actualModel);
        const sameFamilyMatch = Boolean(
          requestedModel && cleanActual && isSameModelFamilyAlias(requestedModel, cleanActual)
        );
        const sameFamilyAlias = Boolean(
          sameFamilyMatch && cleanActual.toLowerCase() !== requestedModel.toLowerCase()
        );
        const resolvedAlias = sameFamilyAlias ? actualModel : "";
        const fallbackUsed = sameFamilyMatch
          ? false
          : Boolean(d.fallback_used) ||
            Boolean(requestedModel && actualModel && actualModel !== "platform-auto" && !sameFamilyMatch);
        const fallbackReason = fallbackUsed ? String(d.fallback_reason || "backend_fallback").trim() : "";
        const autoRouted = Boolean(d.auto_routed) || !requestedModel || fallbackUsed;

        if (sameFamilyMatch && requestedModel) {
          recordVerifiedModel(requestedModel);
        } else if (cleanActual) {
          recordVerifiedModel(cleanActual);
        }
        if (
          !strictLocked &&
          requestedModel &&
          fallbackUsed &&
          cleanActual &&
          !sameFamilyMatch &&
          isModelUnavailableReason(fallbackReason)
        ) {
          recordFallbackAlias(requestedModel, cleanActual, fallbackReason);
        }
        const slotLabel = slot === "deep" ? "深度槽" : "轻量槽";
        return {
          ok: true,
          slot,
          status: 200,
          error: "",
          channel: d.channel || "platform_sso_backend",
          model: actualModel,
          resolvedModel: actualModel,
          requestedModel,
          sameFamilyAlias,
          resolvedAlias,
          strictLocked: Boolean(d.strict_locked ?? strictLocked),
          fallbackUsed,
          fallbackReason,
          attemptedModels: mergeAttemptedModels(attemptedModels, d.attempted_models || [actualModel]),
          autoRouted,
          models: Array.isArray(d.models) ? d.models : [],
          message: sameFamilyAlias
            ? `${slotLabel}同源后端连通正常（精确命中：${formatModelDisplayName(requestedModel)} → 上游别名 ${actualModel}）`
            : autoRouted
              ? `${slotLabel}同源后端连通正常（${fallbackUsed ? `已回落：${formatModelDisplayName(requestedModel)} → ` : "平台自动调度，本次命中："}${formatModelDisplayName(actualModel)}）`
              : `${slotLabel}同源后端连通正常（精确命中：${formatModelDisplayName(actualModel)}）`,
        };
      }
      lastStatus = pickHigherPriorityStatus(lastStatus, r.status);
      if (d?.error) lastError = d.error;
      if (d?.fallback_reason) lastFallbackReason = d.fallback_reason;
      if (Array.isArray(d?.attempted_models)) {
        attemptedModels = mergeAttemptedModels(attemptedModels, d.attempted_models);
      }
    }
  } catch (_) {}

  const chainDisplay = attemptedModels.length
    ? attemptedModels.map((m) => formatModelDisplayName(m)).join(" → ")
    : formatModelDisplayName(requestedModel);
  return {
    ok: false,
    slot,
    status: lastStatus || 503,
    requestedModel,
    model: "",
    resolvedModel: "",
    fallbackUsed: false,
    fallbackReason: lastFallbackReason || (lastStatus ? `http_${lastStatus}` : "connectivity_failed"),
    strictLocked,
    canRetryWithAuto: Boolean(strictLocked),
    sameFamilyAlias: false,
    attemptedModels,
    error: lastError
      ? `本平台 AI 连通检测未通过（HTTP ${lastStatus || "err"} · 已尝试 ${chainDisplay}）：${lastError}`
      : "未能连通本平台 AI 代理（请确认已在已发布站点或全栈预览环境下访问）。",
  };
}

export async function checkClarvyKeyConnectivity(slotOrOpts = "fast") {
  const { slot, explicitModel } = parseConnectivitySlotOpts(slotOrOpts);
  const cfg = loadAiConfig();
  const apiKey = (cfg.apiKey || "").trim();
  const baseUrl = normalizeOfficialBaseUrl(cfg.baseUrl);
  const visitorToken = getPlatformVisitorToken();

  if (!apiKey && visitorToken) {
    return checkPlatformSsoConnectivity(slotOrOpts);
  }
  if (!apiKey) {
    return {
      ok: false,
      slot,
      error: "请先使用上方「一键授权本平台 AI」，或在此输入本人从简 API Key（格式如 oc-cc.xxx）；本站 AI 仅消耗访客本人从简额度。",
    };
  }

  const requestedModel = explicitModel !== null ? explicitModel : resolveModelForTier(slot);
  const strictEnabled = isStrictModelLockEnabled(cfg);
  if (requestedModel) {
    clearFallbackAlias(requestedModel);
  }

  const reqVisitorTok = getPlatformVisitorToken();
  try {
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-Clarvy-Key": apiKey,
    };
    const r = await fetch("./api/ai/usage", {
      method: "POST",
      headers,
      body: JSON.stringify({
        base_url: baseUrl,
        model: requestedModel,
        task_tier: slot,
        strict_model: strictEnabled,
      }),
    });
    const ct = r.headers.get("content-type") || "";
    if (ct.includes("application/json")) {
      const d = await r.json().catch(() => ({}));
      if ((r.status === 401 || d?.auth_expired) && d?.channel === "platform_sso") {
        const clearedCurrent = reqVisitorTok ? clearPlatformVisitorSession({ tokenToMatch: reqVisitorTok }) : false;
        return { ...d, ok: false, slot, authExpired: clearedCurrent, staleAuth: !clearedCurrent, status: 401 };
      }
      if (d?.ok) {
        const hitModel = sanitizeModelField(d.model || d.resolved_model || "");
        if (hitModel) {
          recordVerifiedModel(
            requestedModel && isSameModelFamilyAlias(requestedModel, hitModel) ? requestedModel : hitModel
          );
        }
        if (Array.isArray(d.models)) {
          const cleaned = saveDynamicModels(d.models);
          return { ...d, slot, requestedModel, models: cleaned, modelDetails: d.models };
        }
      }
      return { ...d, slot, requestedModel };
    }
  } catch (_) {}

  try {
    const endpoint = `${baseUrl}/v1/models`;
    const r = await fetch(endpoint, {
      method: "GET",
      mode: "cors",
      headers: {
        "x-api-key": apiKey,
        Authorization: `Bearer ${apiKey}`,
      },
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      return { ok: false, slot, requestedModel, error: d?.error?.message || d?.error || `HTTP ${r.status}` };
    }
    const rawList = Array.isArray(d?.data) ? d.data : Array.isArray(d?.models) ? d.models : [];
    const cleaned = saveDynamicModels(rawList);
    const hitModel = sanitizeModelField(d?.model || "");
    if (hitModel) recordVerifiedModel(hitModel);
    return { ok: true, slot, requestedModel, channel: "clarvy_key", models: cleaned };
  } catch (_) {
    return {
      ok: false,
      slot,
      requestedModel,
      corsBlocked: true,
      error: "密钥已保存在本机！注：跨源直调受浏览器 CORS 限制，推荐优先使用上方「从简账号一键授权」免配直调。",
    };
  }
}

/* ==================== V5.5 可选开放域 Search API 配置持久化（BYOK · 不强求） ==================== */
const SEARCH_API_CONF_KEY = "mr_search_api_config_v1";

export const SEARCH_API_PROVIDERS = [
  { id: "bocha", label: "Bocha 博查（中文搜索推荐）", placeholder: "sk-xxxxxxxx..." },
  { id: "serper", label: "Serper（Google 搜索）", placeholder: "输入 Serper API Key" },
  { id: "brave", label: "Brave Search", placeholder: "BSAxxxxxxxx..." },
  { id: "tavily", label: "Tavily AI Search", placeholder: "tvly-xxxxxxxx..." },
];

const SEARCH_API_PROVIDER_IDS = new Set(SEARCH_API_PROVIDERS.map((p) => p.id));

export function normalizeSearchProvider(raw) {
  const s = String(raw || "").trim().toLowerCase();
  return SEARCH_API_PROVIDER_IDS.has(s) ? s : "bocha";
}

export function loadSearchApiConfig() {
  const raw = safeLocalGet(SEARCH_API_CONF_KEY);
  if (!raw) {
    return { provider: "bocha", apiKey: "" };
  }
  try {
    const parsed = JSON.parse(raw);
    return {
      provider: normalizeSearchProvider(parsed?.provider),
      apiKey: String(parsed?.apiKey || "").trim(),
    };
  } catch (_) {
    return { provider: "bocha", apiKey: "" };
  }
}

export function saveSearchApiConfig({ provider, apiKey } = {}) {
  const prev = loadSearchApiConfig();
  const next = {
    provider: provider !== undefined ? normalizeSearchProvider(provider) : prev.provider,
    apiKey: apiKey !== undefined ? String(apiKey || "").trim() : prev.apiKey,
  };
  try {
    safeLocalSet(SEARCH_API_CONF_KEY, JSON.stringify(next));
  } catch (_) {}
  return next;
}

export function clearSearchApiConfig() {
  safeLocalRemove(SEARCH_API_CONF_KEY);
  return { provider: "bocha", apiKey: "" };
}

export function getSearchApiHeaders() {
  const cfg = loadSearchApiConfig();
  if (!cfg.apiKey) return {};
  return {
    "X-Search-Provider": cfg.provider,
    "X-Search-Api-Key": cfg.apiKey,
  };
}

/* ==================== V5.11.0 匿名设备 ID 与免登录 AI 体验通道 (/api/ai/trial) ==================== */
export const GUEST_DEVICE_LS_KEY = "mr_guest_device_v1";
const GUEST_TRIAL_STATUS_URL = "/api/ai/trial/status";
const GUEST_TRIAL_CALL_URL = "/api/ai/trial";
const GUEST_TRIAL_STATUS_TTL_MS = 20 * 1000;

let _memoryGuestDeviceId = "";
let _guestTrialStatusCache = {
  ts: 0,
  status: {
    ok: false,
    enabled: true,
    runtime_ready: false,
    key_configured: false,
    model: "deepseek-v4-flash",
    daily_visitor_limit: 2,
    daily_global_limit: 40,
    visitor_used: 0,
    visitor_remaining: 2,
    global_used: 0,
    global_remaining: 40,
    reset_date_bjt: "",
  },
};

function generateGuestDeviceId() {
  try {
    if (typeof globalThis.crypto?.randomUUID === "function") {
      return `mr_${globalThis.crypto.randomUUID().replace(/-/g, "")}`;
    }
    if (typeof globalThis.crypto?.getRandomValues === "function") {
      const bytes = new Uint8Array(16);
      globalThis.crypto.getRandomValues(bytes);
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      return `mr_${hex}`;
    }
  } catch (_) {}
  return `mr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function getGuestDeviceId() {
  const stored = String(safeLocalGet(GUEST_DEVICE_LS_KEY) || "").trim();
  if (stored && /^[A-Za-z0-9._-]{8,80}$/.test(stored)) {
    _memoryGuestDeviceId = stored;
    return stored;
  }
  if (_memoryGuestDeviceId) return _memoryGuestDeviceId;
  const fresh = generateGuestDeviceId();
  _memoryGuestDeviceId = fresh;
  safeLocalSet(GUEST_DEVICE_LS_KEY, fresh);
  return fresh;
}

function normalizeGuestTrialStatus(raw, fallback = null) {
  const prev = fallback || _guestTrialStatusCache.status;
  const src = raw && typeof raw === "object" ? raw : {};
  const q = src.quota && typeof src.quota === "object" ? src.quota : src;
  const numOr = (v, fb) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fb;
  };
  const dailyVisitorLimit = numOr(q.daily_visitor_limit ?? src.daily_visitor_limit, prev.daily_visitor_limit ?? 2);
  const dailyGlobalLimit = numOr(q.daily_global_limit ?? src.daily_global_limit, prev.daily_global_limit ?? 40);
  const visitorUsed = numOr(q.visitor_used ?? src.visitor_used, prev.visitor_used ?? 0);
  const visitorRemaining = numOr(
    q.visitor_remaining ?? src.visitor_remaining,
    Math.max(0, dailyVisitorLimit - visitorUsed)
  );
  const globalUsed = numOr(q.global_used ?? src.global_used, prev.global_used ?? 0);
  const globalRemaining = numOr(
    q.global_remaining ?? src.global_remaining,
    Math.max(0, dailyGlobalLimit - globalUsed)
  );
  const runtimeReady =
    src.runtime_ready !== undefined
      ? Boolean(src.runtime_ready)
      : src.key_configured !== undefined
        ? Boolean(src.key_configured)
        : Boolean(prev.runtime_ready);
  const keyConfigured =
    src.key_configured !== undefined
      ? Boolean(src.key_configured)
      : src.runtime_ready !== undefined
        ? Boolean(src.runtime_ready)
        : Boolean(prev.key_configured);
  return {
    ok: src.ok !== undefined ? Boolean(src.ok) : true,
    enabled: src.enabled !== undefined ? Boolean(src.enabled) : true,
    runtime_ready: runtimeReady,
    key_configured: keyConfigured,
    model: String(src.model || prev.model || "deepseek-v4-flash").trim(),
    daily_visitor_limit: dailyVisitorLimit,
    daily_global_limit: dailyGlobalLimit,
    visitor_used: visitorUsed,
    visitor_remaining: visitorRemaining,
    global_used: globalUsed,
    global_remaining: globalRemaining,
    reset_date_bjt: String(q.reset_date_bjt || src.reset_date_bjt || prev.reset_date_bjt || "").trim(),
  };
}

export function getCachedGuestTrialStatus() {
  return { ..._guestTrialStatusCache.status };
}

function syncTrialStatusCacheFromPayload(data) {
  if (!data || typeof data !== "object") return getCachedGuestTrialStatus();
  const hasQuotaFields =
    data.visitor_remaining !== undefined ||
    data.visitor_used !== undefined ||
    data.daily_visitor_limit !== undefined ||
    data.runtime_ready !== undefined ||
    data.key_configured !== undefined ||
    (data.quota && typeof data.quota === "object");
  if (!hasQuotaFields) return getCachedGuestTrialStatus();
  const next = normalizeGuestTrialStatus(data, _guestTrialStatusCache.status);
  _guestTrialStatusCache = { ts: Date.now(), status: next };
  return { ...next };
}

export async function fetchGuestAiTrialStatus({ force = false } = {}) {
  const now = Date.now();
  if (!force && _guestTrialStatusCache.ts > 0 && now - _guestTrialStatusCache.ts < GUEST_TRIAL_STATUS_TTL_MS) {
    return getCachedGuestTrialStatus();
  }
  const deviceId = getGuestDeviceId();
  try {
    const url = `${GUEST_TRIAL_STATUS_URL}?device_id=${encodeURIComponent(deviceId)}`;
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "X-Trial-Device-Id": deviceId,
      },
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data && typeof data === "object") {
      const normalized = normalizeGuestTrialStatus(data, _guestTrialStatusCache.status);
      _guestTrialStatusCache = { ts: Date.now(), status: normalized };
      return { ...normalized };
    }
    return { ...getCachedGuestTrialStatus(), ok: false };
  } catch (_) {
    return { ...getCachedGuestTrialStatus(), ok: false };
  }
}

export async function callGuestAiTrial(action, payload = {}) {
  const cleanAction = String(action || "").trim();
  const deviceId = getGuestDeviceId();
  if (!cleanAction) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_ACTION",
      message: "缺少 AI 试用操作类型。",
      quota: getCachedGuestTrialStatus(),
    };
  }

  try {
    const body = {
      ...(payload && typeof payload === "object" ? payload : {}),
      action: cleanAction,
      device_id: deviceId,
    };
    const res = await fetch(GUEST_TRIAL_CALL_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Trial-Device-Id": deviceId,
      },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    const quota = syncTrialStatusCacheFromPayload(data);

    if (res.ok && data?.ok !== false) {
      const result = data.data ?? data.result ?? data;
      return {
        ok: true,
        status: res.status,
        cached: Boolean(data.cached),
        piiRedacted: Boolean(data.pii_redacted),
        model: String(data.model || quota.model || "deepseek-v4-flash").trim(),
        result,
        raw: data,
        quota,
      };
    }

    const code = String(data?.code || (res.status === 429 ? "TRIAL_VISITOR_LIMIT" : res.status === 503 ? "TRIAL_AI_UNAVAILABLE" : "TRIAL_REQUEST_FAILED")).trim();
    const keyNotConfigured = code === "TRIAL_KEY_NOT_CONFIGURED" || data?.runtime_ready === false;
    if (keyNotConfigured) {
      _guestTrialStatusCache = {
        ts: Date.now(),
        status: {
          ..._guestTrialStatusCache.status,
          ok: true,
          runtime_ready: false,
          key_configured: false,
        },
      };
    }
    const rateLimited = !keyNotConfigured && (res.status === 429 || code === "TRIAL_VISITOR_LIMIT" || code === "TRIAL_GLOBAL_LIMIT");
    const fallbackNeeded = keyNotConfigured || Boolean(data?.fallback_needed) || res.status === 503 || code === "TRIAL_AI_UNAVAILABLE";
    const defaultMsg = keyNotConfigured
      ? "当前已自动切换免登录本地极速诊断，登录从简账号即可直用云端大模型。"
      : rateLimited
        ? code === "TRIAL_GLOBAL_LIMIT"
          ? "今日全站免登录体验额度已用完，可使用本地规则速评或登录从简账号继续。"
          : "今日 2 次免登录免费 AI 体验已用完，可使用本地规则速评或登录从简账号解锁不限量。"
        : fallbackNeeded
          ? "免登录 AI 通道当前较忙，暂未消耗你的体验次数，可先看本地规则速评或登录从简账号继续。"
          : data?.message || data?.error || `免登录 AI 体验请求未成功（HTTP ${res.status}）`;

    return {
      ok: false,
      status: res.status,
      code,
      keyNotConfigured,
      runtimeReady: !keyNotConfigured && Boolean(quota.runtime_ready),
      rateLimited,
      fallbackNeeded,
      message: String(data?.message || data?.error || defaultMsg).trim(),
      detail: String(data?.detail || "").trim(),
      quota: keyNotConfigured ? getCachedGuestTrialStatus() : quota,
      raw: data,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      code: "TRIAL_NETWORK_ERROR",
      rateLimited: false,
      fallbackNeeded: true,
      message: `网络连接异常（${err?.message || "network_error"}），暂未消耗体验次数，可先查看本地规则速评。`,
      detail: String(err?.message || ""),
      quota: getCachedGuestTrialStatus(),
      raw: null,
    };
  }
}
