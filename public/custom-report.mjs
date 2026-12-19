// MatchRadar V5.9.0 — 登录专属 · 相亲报告定制工坊 × 脱敏只读分享阅读器引擎
// 职责：0 Token 本地精算报告引擎、双引擎 AI 深度定制（服务端优先 + 纯静态降级前端直调）、
// 账号隔离历史档案库（localStorage 按 sub 隔离）、7 天可撤销脱敏分享接口封装、杂志级阅读器与全格式导出。

import {
  DEFAULT_PROFILE,
  EDU_LABELS,
  computeMarketPosition,
  evaluateCandidate,
  isBlockedCommercialUrl,
  maskSensitiveText,
} from "./engine.mjs";
import {
  resolveSourceLinkPolicy,
  resolveAbsolutePolicyHref,
  renderSourceBadgesHtml,
} from "./source-link-policy.mjs?v=5.20.2";
import * as ClarvyAiMod from "./clarvy-ai.mjs";
import {
  buildPlatformRequestHeaders,
  estimateAiCallCost,
  extractJsonFromModelText,
  formatModelDisplayName,
  formatVisitorAccountId,
  formatVisitorDisplayName,
  invokeClarvyPlatformModel,
  loadAiConfig,
  normalizeOfficialBaseUrl,
  resolveModelForTier,
} from "./clarvy-ai.mjs";

function isStrictLockEnabledSafe(cfg) {
  if (typeof ClarvyAiMod.isStrictModelLockEnabled === "function") {
    return ClarvyAiMod.isStrictModelLockEnabled(cfg);
  }
  const c = cfg || loadAiConfig();
  return c?.strictModelLock !== false;
}

function isSameFamilyAliasSafe(a, b) {
  if (typeof ClarvyAiMod.isSameModelFamilyAlias === "function") {
    return ClarvyAiMod.isSameModelFamilyAlias(a, b);
  }
  const na = String(a || "").trim().toLowerCase();
  const nb = String(b || "").trim().toLowerCase();
  return Boolean(na && nb && na === nb);
}
import {
  getCityChannelGuide,
  normalizeChannelCity,
} from "./city-channel-map.mjs";

export const REPORT_VERSION = "5.9.0";
export const REPORT_VAULT_PREFIX = "mr_custom_reports_v2:";
export const MAX_VAULT_REPORTS = 20;

export const REPORT_TEMPLATES = [
  {
    id: "comprehensive",
    name: "全方位脱单诊断与策略全书",
    shortName: "全方位策略全书",
    badge: "推荐",
    desc: "市场分位 + 条件放宽模拟 + 精选候选推演 + 同城渠道 + 破冰话术 + 30天行动表",
    defaultSections: ["market_pos", "what_if", "candidates", "channels", "icebreakers", "roadmap"],
    defaultTone: "rational",
    subtitlePrefix: "全维度市场定位 · 候选推演 · 30天落地策略",
  },
  {
    id: "shortlist_deep",
    name: "同城精选候选深度推演",
    shortName: "精选候选推演",
    badge: "",
    desc: "聚焦 S/A/重点核实分层拆解、逐人核验清单与定制化破冰切入点",
    defaultSections: ["candidates", "icebreakers", "channels", "roadmap"],
    defaultTone: "rational",
    subtitlePrefix: "高匹配候选池分层推演 · 核验要点 · 破冰开场",
  },
  {
    id: "family_brief",
    name: "父母/亲友参谋脱敏简报",
    shortName: "亲友参谋简报",
    badge: "",
    desc: "语言温和得体、零隐私泄露，方便发给父母或靠谱亲友把关商议",
    defaultSections: ["market_pos", "candidates", "channels"],
    defaultTone: "family",
    subtitlePrefix: "脱敏精编 · 亲友参谋与择偶方向共识简报",
  },
  {
    id: "action_30d",
    name: "破冰沟通与 30 天行动路线",
    shortName: "30天破冰行动",
    badge: "",
    desc: "主打高频破冰开场白、首约核验清单与 4 周可执行脱单节奏",
    defaultSections: ["candidates", "icebreakers", "roadmap", "channels"],
    defaultTone: "warm",
    subtitlePrefix: "高效破冰话术库 · 首约清单 · 四周行动计划",
  },
  {
    id: "market_pivot",
    name: "择偶条件体检与换城/放宽模拟",
    shortName: "条件体检模拟",
    badge: "",
    desc: "诊断核心硬条件瓶颈，用 What-If 模拟测算放宽年龄/学历/城市的增量收益",
    defaultSections: ["market_pos", "what_if", "channels", "roadmap"],
    defaultTone: "rational",
    subtitlePrefix: "同城竞争力分位体检 · 择偶弹性增量测算",
  },
];

export const REPORT_SECTIONS = [
  { id: "market_pos", label: "市场分位诊断", short: "定位诊断" },
  { id: "what_if", label: "放宽/换城模拟", short: "弹性模拟" },
  { id: "candidates", label: "候选分层推演", short: "候选推演" },
  { id: "channels", label: "同城渠道与避坑", short: "渠道避坑" },
  { id: "icebreakers", label: "破冰话术与首约", short: "破冰首约" },
  { id: "roadmap", label: "30天行动路线", short: "行动路线" },
];

export const REPORT_TONES = [
  { id: "rational", label: "理性顾问", desc: "数据驱动、直言利弊与优先级" },
  { id: "warm", label: "温和挚友", desc: "共情鼓励、细致可执行" },
  { id: "family", label: "长辈友好", desc: "客观得体、便于父母亲友共读" },
];

export const CANDIDATE_SOURCE_OPTIONS = [
  { id: "match_pool", label: "当前优选池" },
  { id: "starred_follow", label: "我的收藏与跟进" },
  { id: "compare_tray", label: "横向对比台" },
  { id: "external_private", label: "本机私密外部简介" },
];

const BLOCKED_DOMAIN_RE = /https?:\/\/[^\s"'<>]*(?:zhenai\.com|jiayuan\.com|baihe\.com)[^\s"'<>]*/gi;

export function getTemplateMeta(templateId) {
  return REPORT_TEMPLATES.find((t) => t.id === templateId) || REPORT_TEMPLATES[0];
}

export function getToneMeta(toneId) {
  return REPORT_TONES.find((t) => t.id === toneId) || REPORT_TONES[0];
}

export function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizeReportText(text, maxLen = 1200) {
  if (text === null || text === undefined) return "";
  let s = String(text).trim();
  if (!s) return "";
  s = maskSensitiveText(s);
  s = s.replace(/\b(?:wx|wxid)_[A-Za-z0-9_-]{3,24}\b/gi, "[微信号已脱敏]");
  s = s.replace(BLOCKED_DOMAIN_RE, "[已隔离商业婚恋外链]");
  if (maxLen > 0 && s.length > maxLen) {
    s = `${s.slice(0, maxLen - 1)}…`;
  }
  return s;
}

function sanitizeStringArray(arr, maxItems = 12, maxItemLen = 280) {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((x) => sanitizeReportText(x, maxItemLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

/* ==================== 账号隔离历史档案库（按 sub 隔离） ==================== */
export function formatReportUserLabel(visitorUser) {
  const disp = formatVisitorDisplayName(visitorUser);
  const { memberCode } = formatVisitorAccountId(visitorUser);
  return memberCode ? `${disp} (${memberCode})` : disp;
}

function hashDual32Hex(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return [
    (h1 >>> 0).toString(16).padStart(8, "0"),
    (h2 >>> 0).toString(16).padStart(8, "0"),
  ];
}

export function getReportOwnerKey(visitorUser) {
  if (!visitorUser || typeof visitorUser !== "object") return "";
  if (visitorUser._unverified_legacy === true) return "";
  // M6/H3: 优先采用服务端权威单向所有者键 account_owner_key（绝不认领或删除任何旧 5.16 碰撞桶）
  const ownerKeyRaw = String(visitorUser.account_owner_key || "").trim().toLowerCase();
  if (/^[0-9a-f]{32,64}$/.test(ownerKeyRaw)) {
    return `ok_${ownerKeyRaw.slice(0, 32)}`;
  }
  const rawSub = String(visitorUser.sub ?? visitorUser.id ?? "").trim();
  if (!rawSub) return "";
  const [h1, h2] = hashDual32Hex(rawSub);
  return `sub_${h1}_${h2}_${rawSub.length}`;
}

export function getReportVaultStorageKey(visitorUser) {
  const ownerKey = getReportOwnerKey(visitorUser);
  return ownerKey ? `${REPORT_VAULT_PREFIX}${ownerKey}` : "";
}

export function loadUserReportArchive(visitorUser) {
  if (typeof localStorage === "undefined") return [];
  const storageKey = getReportVaultStorageKey(visitorUser);
  if (!storageKey) return [];
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item === "object" && item.id && item.report);
  } catch (_) {
    return [];
  }
}

export function saveUserReportArchive(visitorUser, list) {
  if (typeof localStorage === "undefined") return [];
  const storageKey = getReportVaultStorageKey(visitorUser);
  if (!storageKey) return [];
  const trimmed = (Array.isArray(list) ? list : []).slice(0, MAX_VAULT_REPORTS);
  try {
    localStorage.setItem(storageKey, JSON.stringify(trimmed));
  } catch (_) {
    // 若配额接近上限，自动裁剪更早的历史记录重试
    try {
      localStorage.setItem(storageKey, JSON.stringify(trimmed.slice(0, 10)));
    } catch (__) {}
  }
  return trimmed;
}

export function upsertUserReportRecord(visitorUser, record) {
  const list = loadUserReportArchive(visitorUser);
  const idx = list.findIndex((item) => item.id === record.id);
  const next = idx >= 0
    ? [record, ...list.filter((item) => item.id !== record.id)]
    : [record, ...list];
  return saveUserReportArchive(visitorUser, next);
}

export function deleteUserReportRecord(visitorUser, recordId) {
  const list = loadUserReportArchive(visitorUser);
  const next = list.filter((item) => item.id !== recordId);
  return saveUserReportArchive(visitorUser, next);
}

export function updateUserReportShareInfo(visitorUser, recordId, sharePatch) {
  const list = loadUserReportArchive(visitorUser);
  const next = list.map((item) => {
    if (item.id !== recordId) return item;
    return {
      ...item,
      updated_at: new Date().toISOString(),
      share: sharePatch === null ? null : { ...(item.share || {}), ...sharePatch },
    };
  });
  return saveUserReportArchive(visitorUser, next);
}

/* ==================== 候选人与画像打包（精确对齐后端契约） ==================== */
function computeAgeFromProfile(p) {
  const by = Number(p?.my_birth_year || 0);
  if (by >= 1950 && by <= 2008) return Math.max(18, 2026 - by);
  return 30;
}

export function buildProfileSummaryPayload(userProfile) {
  const p = { ...DEFAULT_PROFILE, ...(userProfile || {}) };
  const myGender = String(p.my_gender || "M").toUpperCase() === "F" ? "F" : "M";
  const tgGender = String(p.target_gender || (myGender === "M" ? "F" : "M")).toUpperCase();
  const edu = EDU_LABELS[Number(p.my_edu_level || 3)] || "本科";
  const inc = Number(p.my_income_wan || 0);
  const incomeLabel = inc > 0 ? `${inc}万/年` : "未填";
  const prefEdu = Number(p.pref_edu_min || 0) > 0 ? `${EDU_LABELS[Number(p.pref_edu_min)]}及以上` : "学历不限";
  const targetSummary = [
    tgGender === "F" ? "女嘉宾" : tgGender === "M" ? "男嘉宾" : "不限性别",
    `${p.pref_age_min || 22}-${p.pref_age_max || 35}岁`,
    p.pref_height_min ? `${p.pref_height_min}cm+` : "",
    prefEdu,
    p.pref_city ? `${p.pref_city}优先` : "城市不限",
    Number(p.pref_only_unmarried) === 1 ? "未婚优先" : "",
  ].filter(Boolean).join(" · ");

  return {
    gender: myGender,
    age: computeAgeFromProfile(p),
    city: String(p.my_city || p.pref_city || "杭州").trim() || "杭州",
    height_cm: Number(p.my_height_cm || 0) || null,
    education: edu,
    income_label: incomeLabel,
    has_house: Number(p.my_has_house) === 1,
    target_summary: sanitizeReportText(targetSummary, 160),
  };
}

export function buildMarketPositionPayload(marketPos, cityLabel) {
  if (!marketPos || typeof marketPos !== "object") {
    return {
      city: cityLabel || "当前城市",
      peer_count: 0,
      overall_percentile: 0,
      dimensions: [],
      what_if: [],
    };
  }
  const dims = [];
  if (marketPos.height && marketPos.height.sample > 0) {
    dims.push({
      key: "height",
      label: "身高",
      value: marketPos.height.label,
      percentile: Number(marketPos.height.percentile || 0),
      median: marketPos.height.median ? `${marketPos.height.median}cm` : "",
    });
  }
  if (marketPos.education && marketPos.education.sample > 0) {
    dims.push({
      key: "education",
      label: "学历",
      value: marketPos.education.label,
      percentile: Number(marketPos.education.percentile || 0),
      median: marketPos.education.median ? (EDU_LABELS[Math.round(marketPos.education.median)] || "") : "",
    });
  }
  if (marketPos.income && marketPos.income.sample > 0 && marketPos.income.value > 0) {
    dims.push({
      key: "income",
      label: "年收入",
      value: marketPos.income.label,
      percentile: Number(marketPos.income.percentile || 0),
      median: marketPos.income.median ? `${marketPos.income.median}万` : "",
    });
  }
  const whatIf = (Array.isArray(marketPos.whatIfs) ? marketPos.whatIfs : []).map((w) => ({
    id: String(w.id || ""),
    title: sanitizeReportText(w.title || w.shortLabel || "", 100),
    delta: Number(w.delta || 0),
    next_count: Number(w.nextCount || 0),
  }));

  return {
    city: String(marketPos.scopeLabel || cityLabel || "当前城市"),
    scope: String(marketPos.scope || "city"),
    peer_count: Number(marketPos.sampleSize || 0),
    overall_percentile: Number(marketPos.overallPercentile || 0),
    baseline_mutual_high: Number(marketPos.baselineMutualHigh || 0),
    opposite_city_count: Number(marketPos.oppositeCityCount || 0),
    dimensions: dims,
    what_if: whatIf,
  };
}

export function buildSanitizedCandidatePayload(cand, userProfile, nameResolver) {
  if (!cand || typeof cand !== "object") return null;
  const m = cand.match || evaluateCandidate(cand, userProfile || DEFAULT_PROFILE);
  const linkPolicy = resolveSourceLinkPolicy(cand, cand.risk || null);
  const absSourceUrl = linkPolicy.blocked || cand.is_external || cand.external_import || cand.is_external_import
    ? ""
    : resolveAbsolutePolicyHref(linkPolicy).slice(0, 260);

  const rawNick = typeof nameResolver === "function"
    ? nameResolver(cand)
    : (cand.code_name || cand.nickname || cand.title || "匿名嘉宾");

  const age = Number(cand.age) || (cand.birth_year ? Math.max(18, 2026 - Number(cand.birth_year)) : null);
  const eduLabel = cand.education || EDU_LABELS[Number(cand.edu_level || 0)] || "未注明";
  const introRaw = [
    cand.self_intro || cand.summary || cand.raw_excerpt || "",
    cand.req_raw ? `择偶期待：${cand.req_raw}` : "",
  ].filter(Boolean).join(" / ");

  return {
    fp: String(cand.fingerprint || cand.fp || ""),
    nick: sanitizeReportText(rawNick, 48) || "嘉宾",
    age: age && Number.isFinite(age) ? age : null,
    height_cm: Number(cand.height_cm) || null,
    weight_kg: Number(cand.weight_kg) || null,
    edu: sanitizeReportText(eduLabel, 24),
    job: sanitizeReportText(cand.occupation || cand.industry || "", 48),
    city: sanitizeReportText(cand.city || "", 24),
    district: sanitizeReportText(cand.district || "", 24),
    mutual_score: Math.round(Number(m?.mutual_score || 0)),
    forward_score: Math.round(Number(m?.forward_score || 0)),
    reverse_score: Math.round(Number(m?.reverse_score || 0)),
    source: sanitizeReportText(cand.external_source_key || cand.source_platform || cand.source_name || "公开社区", 36),
    source_url: absSourceUrl,
    source_kind: String(cand.source_kind || ""),
    risk_level: String(cand.risk?.level || cand.risk_level || "low"),
    risk_flags: Array.isArray(cand.risk?.flags) ? cand.risk.flags.slice(0, 3).map((f) => sanitizeReportText(f, 40)) : [],
    is_external: Boolean(cand.is_external || cand.is_external_private || cand.is_external_import || cand.external_import),
    marital_status: sanitizeReportText(cand.marital_status || "未婚", 24),
    income_text: sanitizeReportText(cand.income_text || (cand.income_annual_wan ? `${cand.income_annual_wan}万/年` : ""), 32),
    housing_car: sanitizeReportText(cand.housing_car || "", 40),
    intro: sanitizeReportText(introRaw, 220),
  };
}

export function buildChannelSummaryPayload(cityName) {
  const guide = getCityChannelGuide(cityName);
  const topChannels = [];
  for (const sec of guide.sections || []) {
    for (const item of sec.items || []) {
      if (item && item.name) {
        topChannels.push({
          name: sanitizeReportText(item.name, 60),
          category: sanitizeReportText(item.category || sec.title || "", 32),
          verification: sanitizeReportText(item.verification || "", 80),
          caution: sanitizeReportText(item.caution || "", 110),
          source_tag: String(item.source_tag || "").trim(),
          evidence_note: sanitizeReportText(item.evidence_note || "", 90),
        });
      }
    }
  }
  return {
    city: guide.city || cityName || "当前城市",
    province: sanitizeReportText(guide.province || "", 24),
    badge: sanitizeReportText(guide.badge || "", 32),
    is_generic: Boolean(guide.isGeneric),
    is_custom_shared: Boolean(guide.isCustomShared),
    is_dynamic_base: Boolean(guide.isDynamicBase),
    generation_mode: String(guide.generationMode || ""),
    verified_sources_count: Number(guide.verifiedSourcesCount || 0) || 0,
    candidates_in_pool: Number(guide.candidatesInPool || 0) || 0,
    evidence_count: Number(guide.evidenceCount || 0) || 0,
    verified_date: String(guide.verifiedDate || ""),
    top_channels: topChannels.slice(0, 6),
    pitfalls: sanitizeStringArray(guide.redlines || [], 5, 160),
    rights_anchor: sanitizeReportText(guide.rightsAnchor || "12315 / 96110", 60),
  };
}

export function buildCustomReportRequestPayload({
  config,
  userProfile,
  allCleanCandidates,
  selectedCandidates,
  visitorUser,
  nameResolver,
}) {
  const tpl = getTemplateMeta(config?.template_id);
  const tone = getToneMeta(config?.tone || tpl.defaultTone);
  const city = String(config?.city || userProfile?.my_city || userProfile?.pref_city || "杭州").trim() || "杭州";
  const topN = Math.max(3, Math.min(12, Number(config?.top_n || 8)));
  const sections = Array.isArray(config?.sections) && config.sections.length
    ? config.sections.filter((s) => REPORT_SECTIONS.some((def) => def.id === s))
    : [...tpl.defaultSections];

  // 计算目标城市语境下的市场分位
  const scopedProfile = { ...DEFAULT_PROFILE, ...(userProfile || {}), my_city: city };
  const marketPos = computeMarketPosition(allCleanCandidates || [], scopedProfile);
  const channelSummary = buildChannelSummaryPayload(city);
  const candidatesPayload = (selectedCandidates || [])
    .slice(0, topN)
    .map((c) => buildSanitizedCandidatePayload(c, scopedProfile, nameResolver))
    .filter(Boolean);

  const aiCfg = loadAiConfig();
  const forceAuto = Boolean(config?.force_auto);
  const deepModel = forceAuto ? "" : resolveModelForTier("deep");
  const strictModel = forceAuto ? false : isStrictLockEnabledSafe(aiCfg);
  const title = sanitizeReportText(
    config?.title || `${city}·${tpl.shortName}`,
    80
  );

  return {
    payload: {
      template_id: tpl.id,
      tone: tone.id,
      title,
      city,
      sections,
      user_notes: sanitizeReportText(config?.user_notes || "", 500),
      owner_sub: getReportOwnerKey(visitorUser),
      owner_name: sanitizeReportText(formatVisitorDisplayName(visitorUser), 40),
      owner_member_code: String(formatVisitorAccountId(visitorUser)?.memberCode || "").slice(0, 24),
      model: deepModel,
      strict_model: strictModel,
      force_auto: forceAuto,
      base_url: normalizeOfficialBaseUrl(aiCfg.baseUrl),
      profile_summary: buildProfileSummaryPayload(scopedProfile),
      market_position: buildMarketPositionPayload(marketPos, city),
      candidates: candidatesPayload,
      channel_summary: channelSummary,
    },
    marketPos,
    channelGuide: getCityChannelGuide(city),
    candidatesPayload,
  };
}

/* ==================== 统一结构化报告 Schema 规范化 ==================== */
export function normalizeCustomReport(raw, fallbackMeta = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const tpl = getTemplateMeta(src.template_id || fallbackMeta.template_id);
  const tone = getToneMeta(src.tone || fallbackMeta.tone || tpl.defaultTone);
  const city = sanitizeReportText(src.city || fallbackMeta.city || "杭州", 32) || "杭州";
  const sections = Array.isArray(src.sections) && src.sections.length
    ? src.sections
    : (Array.isArray(fallbackMeta.sections) && fallbackMeta.sections.length ? fallbackMeta.sections : [...tpl.defaultSections]);

  const cd = src.core_diagnosis && typeof src.core_diagnosis === "object" ? src.core_diagnosis : {};
  const cs = src.channel_strategy && typeof src.channel_strategy === "object" ? src.channel_strategy : {};
  const ip = src.icebreaker_playbook && typeof src.icebreaker_playbook === "object" ? src.icebreaker_playbook : {};

  const whatIfRaw = Array.isArray(src.what_if_insights) ? src.what_if_insights : [];
  const picksRaw = Array.isArray(src.candidate_picks) ? src.candidate_picks : [];
  const openingsRaw = Array.isArray(ip.opening_templates) ? ip.opening_templates : [];
  const roadmapRaw = Array.isArray(src.roadmap_30d) ? src.roadmap_30d : [];

  const candidatePicks = picksRaw.slice(0, 12).map((p, idx) => {
    const rawTier = String(p?.tier || "").trim();
    const tier = rawTier === "S" || rawTier === "A" || rawTier === "Watch"
      ? rawTier
      : (/^s/i.test(rawTier) ? "S" : /^a/i.test(rawTier) ? "A" : "Watch");
    const pickPolicy = resolveSourceLinkPolicy({
      source_url: p?.source_url || "",
      source_platform: p?.source_platform || p?.source || "",
      source_kind: p?.source_kind || "",
      link_blocked: p?.link_blocked,
      source_tier: p?.source_tier,
    });
    const safePickUrl = pickPolicy.blocked ? "" : resolveAbsolutePolicyHref(pickPolicy).slice(0, 260);
    return {
      fp: String(p?.fp || `cand_${idx + 1}`),
      nick: sanitizeReportText(p?.nick || `候选人 ${idx + 1}`, 48),
      tier,
      match_reason: sanitizeReportText(p?.match_reason || "硬条件与生活节奏匹配度较高，建议优先建立轻松互动。", 260),
      verify_points: sanitizeStringArray(p?.verify_points || [], 5, 120),
      icebreaker: sanitizeReportText(p?.icebreaker || "你好，看到你的主页挺真诚的，想先轻松聊聊近况与平时生活节奏～", 220),
      meta_line: sanitizeReportText(p?.meta_line || "", 120),
      mutual_score: Number.isFinite(Number(p?.mutual_score)) ? Math.round(Number(p.mutual_score)) : null,
      source_url: safePickUrl,
      source_platform: sanitizeReportText(p?.source_platform || p?.source || "", 36),
      source_kind: String(p?.source_kind || ""),
    };
  });

  const metrics = src.metrics_snapshot && typeof src.metrics_snapshot === "object"
    ? src.metrics_snapshot
    : (fallbackMeta.metrics_snapshot || null);

  return {
    version: String(src.version || REPORT_VERSION),
    title: sanitizeReportText(src.title || fallbackMeta.title || `${city} · ${tpl.shortName}`, 90),
    subtitle: sanitizeReportText(src.subtitle || fallbackMeta.subtitle || `${city} · ${tpl.subtitlePrefix}`, 120),
    template_id: tpl.id,
    tone: tone.id,
    city,
    sections,
    generated_at: String(src.generated_at || fallbackMeta.generated_at || new Date().toISOString()),
    engine_mode: String(src.engine_mode || fallbackMeta.engine_mode || "local_zero_token"),
    model_used: sanitizeReportText(src.model_used || fallbackMeta.model_used || "", 64),
    requested_model: sanitizeReportText(src.requested_model || fallbackMeta.requested_model || "", 64),
    fallback_used: Boolean(src.fallback_used ?? fallbackMeta.fallback_used ?? false),
    fallback_reason: sanitizeReportText(src.fallback_reason || fallbackMeta.fallback_reason || "", 160),
    tokens_used: Number(src.tokens_used ?? fallbackMeta.tokens_used ?? 0) || 0,
    executive_summary: sanitizeReportText(
      src.executive_summary || "本报告基于你的个人画像、目标城市真实样本分布与精选候选池综合生成，供择偶定位与行动决策参考。",
      600
    ),
    core_diagnosis: {
      positioning_verdict: sanitizeReportText(cd.positioning_verdict || "你在目标城市同龄样本中具备稳定竞争力，建议兼顾核心硬指标与生活节奏契合度。", 360),
      strengths: sanitizeStringArray(cd.strengths || [], 6, 160),
      bottlenecks: sanitizeStringArray(cd.bottlenecks || [], 6, 160),
      calibration_advice: sanitizeStringArray(cd.calibration_advice || [], 6, 180),
    },
    what_if_insights: whatIfRaw.slice(0, 6).map((w) => ({
      lever: sanitizeReportText(w?.lever || "条件微调", 80),
      impact: sanitizeReportText(w?.impact || "可扩大有效双向匹配池", 140),
      recommendation: sanitizeReportText(w?.recommendation || "建议按自身底线优先级小步试点验证。", 200),
    })),
    candidate_picks: candidatePicks,
    channel_strategy: {
      primary_combo: sanitizeStringArray(cs.primary_combo || [], 6, 150),
      weekly_rhythm: sanitizeReportText(cs.weekly_rhythm || "每周固定 2 次精选浏览 + 2–3 条真诚破冰 + 1 次线下短咖啡核验，避免无效内耗。", 240),
      avoid_rules: sanitizeStringArray(cs.avoid_rules || [], 6, 180),
    },
    icebreaker_playbook: {
      opening_templates: openingsRaw.slice(0, 5).map((o, idx) => ({
        style: sanitizeReportText(o?.style || `开场风格 ${idx + 1}`, 40),
        script: sanitizeReportText(o?.script || "", 260),
      })).filter((o) => o.script),
      first_date_checklist: sanitizeStringArray(ip.first_date_checklist || [], 6, 140),
    },
    roadmap_30d: roadmapRaw.slice(0, 6).map((r, idx) => ({
      week: sanitizeReportText(r?.week || `第${idx + 1}周`, 24),
      focus: sanitizeReportText(r?.focus || "稳步推进", 80),
      actions: sanitizeStringArray(r?.actions || [], 5, 160),
    })),
    safety_note: sanitizeReportText(
      src.safety_note || "合规与防骗声明：本报告所有文本均已自动脱敏手机号、微信号、邮箱等隐私信息，并彻底隔离涉诉商业婚恋外链。交友核验请优先选择公共场所短会面，严防任何形式的投资理财诱导、高价分期婚介或转账借款。",
      360
    ),
    metrics_snapshot: metrics,
  };
}

/* ==================== 0 Token 本地精算定制报告引擎 ==================== */
export function buildLocalCustomReport({
  config,
  userProfile,
  allCleanCandidates,
  selectedCandidates,
  visitorUser,
  nameResolver,
}) {
  const { payload, marketPos, channelGuide, candidatesPayload } = buildCustomReportRequestPayload({
    config,
    userProfile,
    allCleanCandidates,
    selectedCandidates,
    visitorUser,
    nameResolver,
  });

  const tpl = getTemplateMeta(payload.template_id);
  const tone = payload.tone;
  const city = payload.city;
  const prof = payload.profile_summary;
  const mp = payload.market_position;
  const userNotes = payload.user_notes;

  // 按分数与风险对精选候选人做 S / A / Watch 分层
  const sortedCands = [...candidatesPayload].sort((a, b) => {
    const riskPenaltyA = a.risk_level === "high" ? 28 : a.risk_level === "medium" ? 10 : 0;
    const riskPenaltyB = b.risk_level === "high" ? 28 : b.risk_level === "medium" ? 10 : 0;
    return (b.mutual_score - riskPenaltyB) - (a.mutual_score - riskPenaltyA);
  });

  const picks = sortedCands.map((c, idx) => {
    let tier = "A";
    if (c.risk_level === "high" || c.mutual_score < 65) {
      tier = "Watch";
    } else if ((c.mutual_score >= 80 && c.risk_level === "low" && idx < 4) || (idx < 2 && c.mutual_score >= 74 && c.risk_level === "low")) {
      tier = "S";
    } else if (c.risk_level === "medium" && c.mutual_score < 76) {
      tier = "Watch";
    }

    const metaBits = [
      c.age ? `${c.age}岁` : "",
      c.height_cm ? `${c.height_cm}cm` : "",
      c.weight_kg ? `${c.weight_kg}kg` : "",
      c.edu && c.edu !== "未注明" ? c.edu : "",
      c.job || "",
      c.district ? `${c.city}·${c.district}` : c.city,
      c.is_external ? `外部·${c.source}` : c.source,
    ].filter(Boolean);

    const reasonParts = [];
    if (c.mutual_score >= 82) {
      reasonParts.push(`双向匹配 ${c.mutual_score} 分（正向 ${c.forward_score} / 反向 ${c.reverse_score}），硬条件与对方期待高度对齐`);
    } else if (c.mutual_score >= 70) {
      reasonParts.push(`双向匹配 ${c.mutual_score} 分（正向 ${c.forward_score} / 反向 ${c.reverse_score}），综合契合度稳健`);
    } else {
      reasonParts.push(`双向匹配 ${c.mutual_score} 分，存在部分条件差或信息缺口，建议核实后再决定投入节奏`);
    }
    if (c.district && c.city === city) {
      reasonParts.push(`同在${city}${c.district}生活圈，线下见面摩擦成本低`);
    } else if (c.city === city) {
      reasonParts.push(`同城${city}常住，便于安排周末咖啡初见`);
    }
    if (c.is_external) {
      reasonParts.push(`来自本机私密导入（${c.source}），可与公开池嘉宾横向比较`);
    }

    const verifyPoints = [];
    if (c.risk_level !== "low") {
      verifyPoints.push(c.risk_flags?.length ? `风险标记提示：${c.risk_flags.join("、")}，首次沟通需重点核实真实性` : "资料存在中/高风险提示，建议核实工作与单身状态后再深入");
    }
    if (!c.income_text) verifyPoints.push("简介未明确收入与职业稳定度，可在熟络后结合行业节奏自然了解");
    if (!c.housing_car) verifyPoints.push("未写明定居与置业规划，建议核实未来 3 年是否稳定留在" + (c.city || city));
    if (c.reverse_score < 75) verifyPoints.push("对方择偶门槛与你的画像存在轻度偏差，破冰时宜先展示真诚加分项");
    if (verifyPoints.length < 2) {
      verifyPoints.push("核实日常作息、婚恋时间表及对原生家庭边界的真实看法");
      verifyPoints.push("优先安排工作日晚间或周末下午 60 分钟公共场所咖啡短聊，确认眼缘与谈吐");
    }

    const topicAnchor = c.job
      ? `看到你在${c.city || city}从事${c.job}相关工作`
      : (c.district ? `看到你也在${c.city || city}${c.district}附近生活` : `看到你在${c.city || city}的资料写得挺真诚`);
    const icebreaker = tone === "family"
      ? `您好，我是${prof.city}这边${prof.age}岁、${prof.education}学历，${topicAnchor}，觉得双方条件与生活规划比较合拍，方便先简单交流认识一下吗？`
      : tone === "warm"
        ? `你好呀，${topicAnchor}，感觉你的生活状态很踏实。平时我也常在${city}活动，如果最近节奏不忙，我们可以先从平时的兴趣或周末日常聊起～`
        : `你好，${topicAnchor}，看了你的介绍觉得我们年龄与生活规划比较同频。我是${prof.age}岁${prof.education}在${prof.city}工作，方便先互相交换个近况了解下吗？`;

    return {
      fp: c.fp,
      nick: c.nick,
      tier,
      match_reason: reasonParts.join("；") + "。",
      verify_points: verifyPoints.slice(0, 3),
      icebreaker,
      meta_line: metaBits.join(" · "),
      mutual_score: c.mutual_score,
      source_url: c.source_url || "",
      source_platform: c.source || "",
      source_kind: c.source_kind || "",
    };
  });

  const sCount = picks.filter((p) => p.tier === "S").length;
  const aCount = picks.filter((p) => p.tier === "A").length;
  const wCount = picks.filter((p) => p.tier === "Watch").length;

  // 核心定位诊断
  const pct = mp.overall_percentile || 0;
  const peerCount = mp.peer_count || 0;
  const baselineHigh = mp.baseline_mutual_high || 0;
  const strengths = [];
  const bottlenecks = [];
  const calibrationAdvice = [];

  for (const d of mp.dimensions || []) {
    if (d.percentile >= 65) {
      strengths.push(`${d.label}（${d.value}）位于${mp.city}同性别前 ${Math.max(1, 100 - d.percentile)}%（超过 ${d.percentile}% 样本），具备清晰识别度。`);
    } else if (d.percentile > 0 && d.percentile < 45) {
      bottlenecks.push(`${d.label}（${d.value}）在${mp.city}样本中处于第 ${d.percentile} 分位，若单靠硬条件海选容易被机械过滤。`);
    } else if (d.percentile >= 45) {
      strengths.push(`${d.label}（${d.value}）处于${mp.city}主流稳健区间（超过 ${d.percentile}% 同性别样本），不构成明显短板。`);
    }
  }
  if (prof.has_house) {
    strengths.push(`已在${prof.city}具备购房基础，在以结婚为导向的务实相亲市场中能显著提升信任度与推进效率。`);
  }
  if (strengths.length === 0) {
    strengths.push(`目标明确（${prof.target_summary}），在${city}具备清晰的同城筛选边界。`);
  }
  if (baselineHigh < 15) {
    bottlenecks.push(`当前严格条件下的「双向高匹配」基数为 ${baselineHigh} 人，若同时叠加多个硬门槛，短期可见面人数会偏紧。`);
  }
  if (userNotes) {
    bottlenecks.push(`个人重点顾虑已纳入校准：「${userNotes.slice(0, 80)}${userNotes.length > 80 ? "…" : ""}」。`);
  }
  if (bottlenecks.length === 0) {
    bottlenecks.push(`当前筛选池基数充足，核心瓶颈不在“找不到人”，而在“如何减少低效寒暄、快速识别真诚同频对象”。`);
  }

  calibrationAdvice.push(
    tone === "family"
      ? `建议先锁定 2–3 项“不可妥协的底线”（如人品稳定、同城定居、婚恋观一致），其余非核心指标保留弹性，避免错过综合优质的潜力对象。`
      : `将择偶标准拆分为「红线底线（≤3 项）」与「加分项（可互补）」，优先把精力投向 S/A 级高响应对象，而非追求纸面全满分的极小交集。`
  );
  calibrationAdvice.push(
    `个人展示侧建议强化「职业稳定感 + 具体生活方式 + 情绪价值」，用具体细节替代空泛形容词，回复率通常可提升 30% 以上。`
  );
  if (tpl.id === "market_pivot") {
    calibrationAdvice.push(`若${city}单城池短期见顶，建议优先测试放宽年龄上限 +2 岁或联动周边 1 小时高铁圈城市，以低成本扩大有效交集。`);
  }

  const positioningVerdict = peerCount > 0
    ? (pct >= 70
      ? `在${mp.city} ${peerCount} 位同性别脱敏样本中，你的综合条件分位约 ${pct}%（前 ${Math.max(1, 100 - pct)}%），处于优势梯队；当前核心策略是「精准筛选 + 高质量破冰」，把时间留给 S 级高契合对象。`
      : pct >= 45
        ? `在${mp.city} ${peerCount} 位同性别样本中，你的综合条件分位约 ${pct}%，处于中坚主流区间；若配合清晰的软性差异化表达与 1 项条件微调，能迅速放大双向高匹配池。`
        : `在${mp.city} ${peerCount} 位同性别样本中，你的量化硬条件分位约 ${pct}%；建议避开纯参数内卷渠道，优先通过实名校友会、亲友引荐与生活兴趣场景放大性格与相处优势。`)
    : `已完成${city}画像基线梳理（当前双向高匹配 ${baselineHigh} 人），建议结合下方候选池与同城实名渠道双线推进。`;

  // What-If 弹性模拟
  const whatIfInsights = (mp.what_if || []).map((w) => {
    const delta = Number(w.delta || 0);
    const impact = delta > 0
      ? `双向高匹配池预计净增 +${delta} 人（总计达 ${w.next_count} 人）`
      : `当前样本池下增量变化较小（维持约 ${w.next_count} 人）`;
    const recommendation = delta >= 8
      ? "高杠杆调整项：建议优先试点 2 周，在不突破核心价值观前提下显著扩大选择面。"
      : delta > 0
        ? "温和增益项：可作为第二阶段补充策略，与优质渠道拓展并行。"
        : "该项并非当前核心瓶颈，无需为此妥协你的核心底线。";
    return {
      lever: w.title || "条件微调",
      impact,
      recommendation,
    };
  });
  if (whatIfInsights.length === 0) {
    whatIfInsights.push({
      lever: "年龄上限适度放宽 +2 岁",
      impact: "通常可扩大同城有效匹配池 15%–25%",
      recommendation: "建议优先验证同频生活状态而非严格卡出生年份。",
    });
  }

  // 城市渠道与避坑（自动联动 8 城精编 / 动态实测基础版 / 全站定制共享图谱）
  const tagLabelMap = {
    verified_crawl: "本站实测",
    web_evidence: "公开检索佐证",
    ai_reference: "经验参考",
  };
  const primaryCombo = (payload.channel_summary.top_channels || [])
    .slice(0, 5)
    .map((ch) => {
      const tagTxt = tagLabelMap[ch.source_tag] ? `[${tagLabelMap[ch.source_tag]}] ` : "";
      const noteTxt = ch.evidence_note ? `（${ch.evidence_note}）` : "";
      return `${tagTxt}${ch.name}（${ch.category}）：${ch.verification || ch.caution}${noteTxt}`;
    });
  const avoidRules = [
    ...(payload.channel_summary.pitfalls || []),
    `维权与核验通道：如遇诱导消费或异常转账，立即保留证据并联系 ${payload.channel_summary.rights_anchor}。`,
  ].slice(0, 4);

  // 破冰话术与首约清单
  const openingTemplates = tone === "family"
    ? [
        {
          style: "稳重介绍型（亲友/实名渠道适用）",
          script: `您好，我这边在${city}稳定工作，${prof.age}岁、${prof.education}学历，平时作息规律、性格比较随和。看了您的基本情况觉得双方条件与对家庭的期待都很合拍，方便先简单聊聊认识一下吗？`,
        },
        {
          style: "生活细节切入型",
          script: `您好，看到您的介绍里提到了平时在${city}的工作和生活状态，觉得您是个踏实认真的人。方便的话我们可以先聊聊日常习惯，合得来的话再约周末喝杯茶认识一下。`,
        },
        {
          style: "高效约见过渡型",
          script: `前两天聊下来觉得挺投缘的，文字沟通总归有限，不知道这周末下午您方便在${city}市区找家安静的咖啡馆/茶室简单坐半小时认识一下吗？`,
        },
      ]
    : tone === "warm"
      ? [
          {
            style: "真诚共鸣型（推荐首选）",
            script: `你好呀～认真看了你的主页，感觉你的表达很坦诚也很有生活气息。我也在${city}工作生活，平时比较看重相处舒服和情绪稳定，如果不介意的话，我们可以先从最近的小确幸或周末爱好聊起？`,
          },
          {
            style: "同城地标破冰型",
            script: `嗨！看到你也在${city}，挺有缘分的～平时周末你更偏爱找家舒服的咖啡馆放空，还是去户外走走？我最近刚好也在发掘${city}适合慢慢聊天的宝藏小店。`,
          },
          {
            style: "轻松转线下初见型",
            script: `和你聊天感觉节奏挺舒服的，其实我觉得见一面聊 40 分钟比打字一周更能感受到合不合拍～这周六或周日下午有空一起喝杯咖啡吗，我来选一家离你交通方便的店。`,
          },
        ]
      : [
          {
            style: "精准同频型（高回复率）",
            script: `你好，认真看了你的介绍，觉得我们在${city}定居规划和生活节奏上很同频。简单自报家门：${prof.age}岁${prof.education}，工作稳定，看重沟通坦诚。方便先从你资料里的兴趣点聊起吗？`,
          },
          {
            style: "低压力开放提问型",
            script: `你好，看到你的背景和表达很清晰。想轻松请教个小问题：对你来说，一段舒服的长期关系里，最看重的 1–2 个日常相处细节是什么？`,
          },
          {
            style: "高效 60 分钟首约邀约型",
            script: `聊下来感觉三观和沟通效率都很不错。这周末下午如果你方便，不如在${city}选个双方通勤折中的安静咖啡馆坐 1 小时认识一下，轻松聊聊天，没有压力。`,
          },
        ];

  const firstDateChecklist = [
    "地点与时长：首选商圈/地铁口明亮公共咖啡馆或轻食店，首次见面控制在 60–90 分钟，留有余味且零安全风险。",
    "三大核验维度：沟通是否尊重边界、现实工作与定居规划是否一致、对未来 1–2 年婚恋节奏是否坦诚。",
    "节奏纪律：首次见面不急于确认关系、不互借财物、不涉足任何理财副业话题；结束后 24 小时内给到明确正向反馈或体面告别。",
    "资料复盘：见面后在 MatchRadar 标记跟进状态，避免同时铺开过多模糊对象导致精力分散。",
  ];

  // 30天行动路线图
  const roadmap30d = tpl.id === "market_pivot"
    ? [
        { week: "第1周 · 画像体检", focus: "重排底线与加分项，精修个人主页", actions: ["保留 ≤3 项核心红线，按 What-If 模拟试点放宽 1 项低敏感门槛", "补全身高/学历/生活节奏等真实细节，准备 3 张自然清晰近照"] },
        { week: "第2周 · 渠道扩容", focus: "切入高可信实名与本地优质源", actions: [`聚焦${city}官方/校友会/实名渠道，每周稳定筛出 5–8 位优质新样本`, "把外部 App 或亲友介绍对象统一导入本机私密档案做横向 PK"] },
        { week: "第3周 · 破冰与首约", focus: "小步快跑验证真实反馈", actions: ["按 S→A 级顺序分批发出 4–6 条定制开场白，观察回复质量", "推进 1–2 场 60 分钟同城咖啡初见，记录真实相处体感"] },
        { week: "第4周 · 复盘校准", focus: "数据化复盘与聚焦推进", actions: ["复盘前 3 周回复率与见面体验，收敛至 1–2 位高意向对象深化了解", "若单城转化仍偏低，启动邻近城市或换渠道二次模拟"] },
      ]
    : [
        { week: "第1周 · 精准建池", focus: "锁定首批 S/A 级高契合对象", actions: [`优先复核本次报告中的 ${sCount} 位 S 级与 ${aCount} 位 A 级候选，核对原帖与关键信息`, `完善个人脱敏展示资料，同步开启${city} 1–2 个高可信实名渠道补充新血`] },
        { week: "第2周 · 分批破冰", focus: "控制节奏发出高质量定制开场白", actions: ["首批仅向 3–4 位 S 级对象发送定制破冰消息，避免同时群发导致回复敷衍", "24–48 小时内根据互动诚意与回应速度做自然分层"] },
        { week: "第3周 · 线下短会面", focus: "用 60 分钟公共场所咖啡确认眼缘", actions: ["对文字顺畅的 1–2 位对象发起周末白天咖啡短约，核实谈吐与现实契合度", "对 Watch 级或信息存疑对象坚持核验后再决定是否见面"] },
        { week: "第4周 · 聚焦与复盘", focus: "收敛精力、明确推进或体面止损", actions: ["将精力聚焦到互动最自然、价值观同频的 1 位核心对象，规划第二次主题约会", "回到「定制报告」更新跟进结果，生成新一轮复盘迭代报告"] },
      ];

  const execMap = {
    comprehensive: `面向「${city}」市场为你完成全方位脱单诊断：你在${mp.city}同性别样本中综合分位约 ${pct || "稳健"}%，本次共纳入 ${picks.length} 位精选候选（S 级优先 ${sCount} 位、A 级备选 ${aCount} 位、重点核实 ${wCount} 位）。建议采取“底线清晰 + 实名渠道双线 + 分批定制破冰”策略，在 30 天内高效完成从筛选到高质量线下初见的闭环。`,
    shortlist_deep: `本次聚焦「${city}」${picks.length} 位精选候选深度推演：共筛选出 S 级强推 ${sCount} 位、A 级优质备选 ${aCount} 位、需重点核实 ${wCount} 位。报告已为每位对象拆解匹配亮点、核验重点与专属破冰开场白，建议严格按 S→A 梯队分批推进，把时间集中在高回应、低风险的真诚对象身上。`,
    family_brief: `本简报面向父母与亲友参谋场景，已对所有联系方式及敏感隐私做自动脱敏。当前聚焦「${city}」择偶方向，共梳理 ${picks.length} 位代表性候选（其中 ${sCount + aCount} 位综合条件稳健），并附上本地靠谱渠道清单与反诈红线，便于家人基于客观数据达成温和共识。`,
    action_30d: `为你定制「${city}」30 天破冰与约见落地路线：结合本次 ${picks.length} 位候选池（S 级 ${sCount} 位）与${getToneMeta(tone).label}表达风格，直接提供可直接复制的高回复开场白、首约 60 分钟核验清单与四周执行节奏，帮你告别尬聊与拖延。`,
    market_pivot: `基于「${city}」真实样本完成择偶条件体检：你在${mp.city}同性别样本综合分位约 ${pct || "稳健"}%，当前严格条件双向高匹配 ${baselineHigh} 人。下方 What-If 模拟量化了放宽年龄/学历/城市带来的匹配增量，帮助你用最小底线妥协换取最大选择空间。`,
  };

  const report = normalizeCustomReport(
    {
      version: REPORT_VERSION,
      title: payload.title,
      subtitle: `${city} · ${tpl.subtitlePrefix}`,
      template_id: tpl.id,
      tone,
      city,
      sections: payload.sections,
      generated_at: new Date().toISOString(),
      engine_mode: "local_zero_token",
      model_used: "本地精算引擎 (0 Token)",
      tokens_used: 0,
      executive_summary: execMap[tpl.id] || execMap.comprehensive,
      core_diagnosis: {
        positioning_verdict: positioningVerdict,
        strengths,
        bottlenecks,
        calibration_advice: calibrationAdvice,
      },
      what_if_insights: whatIfInsights,
      candidate_picks: picks,
      channel_strategy: {
        primary_combo: primaryCombo,
        weekly_rhythm: `建议采用「2+3+1」轻节奏：每周浏览精选池 2 次、只对 S/A 级发出 2–3 条真诚定制破冰、每两周安排 1–2 次 60 分钟公共场所咖啡短聊，保持松弛感与边界感。`,
        avoid_rules: avoidRules,
      },
      icebreaker_playbook: {
        opening_templates: openingTemplates,
        first_date_checklist: firstDateChecklist,
      },
      roadmap_30d: roadmap30d,
      safety_note: `合规与反诈提示：本报告由本地 0 Token 引擎生成，所有隐私字段（手机号/微信号/QQ/邮箱）均已脱敏并屏蔽争议商业婚恋外链。${
        channelGuide.isGeneric
          ? ""
          : `${city}${channelGuide.isCustomShared ? "全站定制共享" : channelGuide.isDynamicBase ? "动态实测基础版" : "专项"}渠道图谱核验日期：${channelGuide.verifiedDate}。`
      }线下核验务必选在公共场所，严防杀猪盘理财与高价分期婚介。`,
      metrics_snapshot: {
        peer_count: peerCount,
        overall_percentile: pct,
        baseline_mutual_high: baselineHigh,
        candidate_count: picks.length,
        s_count: sCount,
        a_count: aCount,
        watch_count: wCount,
      },
    },
    {
      template_id: tpl.id,
      tone,
      city,
      sections: payload.sections,
    }
  );

  return {
    ok: true,
    engine_mode: "local_zero_token",
    report,
    payload,
    marketPos,
  };
}

/* ==================== AI 深度定制生成（后端优先 + 纯静态前端兜底） ==================== */
export function estimateCustomReportAiCost(candidateCount = 8) {
  const estPromptChars = 1500 + Math.min(12, Math.max(0, Number(candidateCount) || 0)) * 260;
  return estimateAiCallCost({
    promptChars: estPromptChars,
    maxOutputTokens: 3200,
    taskTier: "deep",
  });
}

function buildFrontendFallbackReportPrompt(payload) {
  const tpl = getTemplateMeta(payload.template_id);
  const tone = getToneMeta(payload.tone);
  return {
    system: `你是寻缘雷达 MatchRadar V5.9.0 的高级婚恋策略顾问。请严格只输出一个合法 JSON 对象（不要任何多余说明或 Markdown 围栏以外文本），所有内容使用中文，必须尊重脱敏与反诈原则，严禁编造联系方式或推荐珍爱网/世纪佳缘/百合网。`,
    prompt: `请基于以下脱敏数据，为用户生成一份定制相亲策略报告（模板：${tpl.name}；语气：${tone.label} - ${tone.desc}；目标城市：${payload.city}；勾选章节：${payload.sections.join(", ")}）。

【输入数据 JSON】
${JSON.stringify({
  title: payload.title,
  city: payload.city,
  user_notes: payload.user_notes,
  profile_summary: payload.profile_summary,
  market_position: payload.market_position,
  candidates: payload.candidates,
  channel_summary: payload.channel_summary,
})}

【严格输出 JSON Schema】
{
  "version": "5.9.0",
  "title": "${payload.title}",
  "subtitle": "副标题",
  "template_id": "${payload.template_id}",
  "tone": "${payload.tone}",
  "city": "${payload.city}",
  "executive_summary": "120-220字核心总评",
  "core_diagnosis": {
    "positioning_verdict": "定位结论",
    "strengths": ["优势1", "优势2"],
    "bottlenecks": ["瓶颈1", "瓶颈2"],
    "calibration_advice": ["校准建议1", "校准建议2"]
  },
  "what_if_insights": [
    { "lever": "调整杠杆", "impact": "预期变化", "recommendation": "执行建议" }
  ],
  "candidate_picks": [
    { "fp": "候选fp", "nick": "昵称", "tier": "S|A|Watch", "match_reason": "推荐/核实理由", "verify_points": ["核验点1", "核验点2"], "icebreaker": "定制开场白" }
  ],
  "channel_strategy": {
    "primary_combo": ["渠道建议1", "渠道建议2"],
    "weekly_rhythm": "每周推进节奏",
    "avoid_rules": ["避坑红线1", "避坑红线2"]
  },
  "icebreaker_playbook": {
    "opening_templates": [
      { "style": "风格名", "script": "可直接复制的开场白" }
    ],
    "first_date_checklist": ["首约核验1", "首约核验2", "首约核验3"]
  },
  "roadmap_30d": [
    { "week": "第1周", "focus": "重点", "actions": ["动作1", "动作2"] }
  ],
  "safety_note": "脱敏与反诈提醒"
}`,
  };
}

export async function generateCustomReportWithAi({
  config,
  userProfile,
  allCleanCandidates,
  selectedCandidates,
  visitorUser,
  nameResolver,
}) {
  const { payload, marketPos } = buildCustomReportRequestPayload({
    config,
    userProfile,
    allCleanCandidates,
    selectedCandidates,
    visitorUser,
    nameResolver,
  });

  const headers = buildPlatformRequestHeaders();
  const metricsSnapshot = {
    peer_count: Number(marketPos?.sampleSize || 0),
    overall_percentile: Number(marketPos?.overallPercentile || 0),
    baseline_mutual_high: Number(marketPos?.baselineMutualHigh || 0),
    candidate_count: payload.candidates.length,
  };

  let shouldFallbackToFrontend = false;
  try {
    const res = await fetch("/api/reports/generate", {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    const ct = res.headers.get("content-type") || "";
    if (res.status === 404 || (!ct.includes("application/json") && res.status >= 400)) {
      shouldFallbackToFrontend = true;
    } else {
      const data = await res.json().catch(() => ({}));
      if (data?.needs_frontend_ai_fallback === true) {
        shouldFallbackToFrontend = true;
      } else if (res.status === 401 || data?.auth_expired || data?.code === "LOGIN_REQUIRED") {
        return {
          ok: false,
          status: 401,
          authExpired: true,
          code: data?.code || "AUTH_EXPIRED",
          error: data?.error || "从简账号登录态已失效，请重新一键登录后再生成 AI 深度报告。",
        };
      } else if (!res.ok || !data?.ok || !data?.report) {
        const isStrictLocked = Boolean(data?.strict_locked || data?.strictLocked);
        return {
          ok: false,
          status: res.status || 500,
          error: data?.error || `AI 定制报告生成失败（HTTP ${res.status}）`,
          strictLocked: isStrictLocked,
          canRetryWithAuto: Boolean(data?.can_retry_with_auto || data?.canRetryWithAuto || isStrictLocked),
          requestedModel: String(data?.requested_model || payload.model || ""),
          requested_model: String(data?.requested_model || payload.model || ""),
          fallback_reason: data?.fallback_reason || "",
          fallbackReason: data?.fallback_reason || "",
          attempted_models: data?.attempted_models || [],
        };
      } else {
        const usage = data.usage || {};
        const totalTokens = Number(usage.total_tokens || (Number(usage.prompt_tokens || 0) + Number(usage.completion_tokens || 0)) || 0);
        const modelUsed = String(data.model || data.resolved_model || payload.model || "平台自动调度");
        const reqModel = String(data.requested_model || payload.model || "");
        const fbUsed = Boolean(data.fallback_used) && !isSameFamilyAliasSafe(reqModel, modelUsed);
        const fbReason = String(data.fallback_reason || "");
        const candByFp = new Map((payload.candidates || []).map((c) => [c.fp, c]));
        const hydratedPicks = Array.isArray(data.report?.candidate_picks)
          ? data.report.candidate_picks.map((p) => {
              const matched = p?.fp ? candByFp.get(String(p.fp)) : null;
              if (!matched) return p;
              return {
                ...p,
                source_url: p.source_url || matched.source_url || "",
                source_platform: p.source_platform || matched.source || "",
                source_kind: p.source_kind || matched.source_kind || "",
              };
            })
          : [];
        const normalized = normalizeCustomReport(
          {
            ...data.report,
            candidate_picks: hydratedPicks,
            sections: payload.sections,
            engine_mode: "platform_sso_ai",
            model_used: modelUsed,
            requested_model: reqModel,
            fallback_used: fbUsed,
            fallback_reason: fbReason,
            tokens_used: totalTokens,
          },
          {
            template_id: payload.template_id,
            tone: payload.tone,
            city: payload.city,
            title: payload.title,
            sections: payload.sections,
            engine_mode: "platform_sso_ai",
            model_used: modelUsed,
            requested_model: reqModel,
            fallback_used: fbUsed,
            fallback_reason: fbReason,
            tokens_used: totalTokens,
            metrics_snapshot: {
              ...metricsSnapshot,
              s_count: (data.report.candidate_picks || []).filter((p) => p?.tier === "S").length,
              a_count: (data.report.candidate_picks || []).filter((p) => p?.tier === "A").length,
              watch_count: (data.report.candidate_picks || []).filter((p) => p?.tier === "Watch").length,
            },
          }
        );

        return {
          ok: true,
          source: "backend_api",
          report_id: String(data.report_id || ""),
          vault_token: String(data.vault_token || ""),
          model: modelUsed,
          resolvedModel: modelUsed,
          requested_model: reqModel,
          requestedModel: reqModel,
          fallback_used: fbUsed,
          fallbackUsed: fbUsed,
          fallback_reason: fbReason,
          fallbackReason: fbReason,
          attempted_models: Array.isArray(data.attempted_models) ? data.attempted_models : [],
          usage,
          tokens: totalTokens,
          report: normalized,
        };
      }
    }
  } catch (_) {
    // 纯静态环境或网络不可达时无缝回退前端直调
    shouldFallbackToFrontend = true;
  }

  if (!shouldFallbackToFrontend) {
    return { ok: false, error: "AI 报告请求未完成，请重试。" };
  }

  // 纯静态模式或后端返回 needs_frontend_ai_fallback 兜底：直接走前端 invokeClarvyPlatformModel（深度槽）
  const { system, prompt } = buildFrontendFallbackReportPrompt(payload);
  const aiRes = await invokeClarvyPlatformModel({
    system,
    prompt,
    expectedAction: "custom_report",
    taskTier: "deep",
    maxTokens: 3200,
    forceAuto: Boolean(payload.force_auto),
    strictModelLock: Boolean(payload.strict_model),
  });

  if (aiRes.authExpired || aiRes.status === 401 || aiRes.needsAuth) {
    return {
      ok: false,
      status: 401,
      authExpired: true,
      error: aiRes.error || "从简账号授权已过期或未登录，请重新登录。",
    };
  }
  if (!aiRes.ok) {
    const isStrictLocked = Boolean(aiRes.strictLocked);
    return {
      ok: false,
      status: aiRes.status || 500,
      error: aiRes.error || "前端直调深度模型未能完成报告生成，请稍后重试或使用 0 Token 极速版。",
      strictLocked: isStrictLocked,
      canRetryWithAuto: Boolean(aiRes.canRetryWithAuto || isStrictLocked),
      requestedModel: String(aiRes.requestedModel || payload.model || ""),
      requested_model: String(aiRes.requestedModel || payload.model || ""),
      fallbackReason: String(aiRes.fallbackReason || ""),
      fallback_reason: String(aiRes.fallbackReason || ""),
      attempted_models: Array.isArray(aiRes.attemptedModels) ? aiRes.attemptedModels : [],
    };
  }

  const parsed = aiRes.json || extractJsonFromModelText(aiRes.text || "");
  if (!parsed || typeof parsed !== "object") {
    return {
      ok: false,
      status: 502,
      error: "模型返回内容未能解析为结构化报告 JSON，建议重试或先用 0 Token 极速版。",
    };
  }

  const modelUsed = String(aiRes.resolvedModel || aiRes.model || payload.model || "平台自动调度");
  const reqModel = String(aiRes.requestedModel || payload.model || "");
  const fbUsed = Boolean(aiRes.fallbackUsed) && !isSameFamilyAliasSafe(reqModel, modelUsed);
  const fbReason = String(aiRes.fallbackReason || "");
  const totalTokens = Number(aiRes.tokens || aiRes.usage?.total_tokens || 0);
  const candByFpDirect = new Map((payload.candidates || []).map((c) => [c.fp, c]));
  const hydratedDirectPicks = Array.isArray(parsed?.candidate_picks)
    ? parsed.candidate_picks.map((p) => {
        const matched = p?.fp ? candByFpDirect.get(String(p.fp)) : null;
        if (!matched) return p;
        return {
          ...p,
          source_url: p.source_url || matched.source_url || "",
          source_platform: p.source_platform || matched.source || "",
          source_kind: p.source_kind || matched.source_kind || "",
        };
      })
    : [];
  const normalized = normalizeCustomReport(
    {
      ...parsed,
      candidate_picks: hydratedDirectPicks,
      sections: payload.sections,
      engine_mode: "platform_sso_ai",
      model_used: modelUsed,
      requested_model: reqModel,
      fallback_used: fbUsed,
      fallback_reason: fbReason,
      tokens_used: totalTokens,
    },
    {
      template_id: payload.template_id,
      tone: payload.tone,
      city: payload.city,
      title: payload.title,
      sections: payload.sections,
      engine_mode: "platform_sso_ai",
      model_used: modelUsed,
      requested_model: reqModel,
      fallback_used: fbUsed,
      fallback_reason: fbReason,
      tokens_used: totalTokens,
      metrics_snapshot: {
        ...metricsSnapshot,
        s_count: (parsed.candidate_picks || []).filter((p) => p?.tier === "S").length,
        a_count: (parsed.candidate_picks || []).filter((p) => p?.tier === "A").length,
        watch_count: (parsed.candidate_picks || []).filter((p) => p?.tier === "Watch").length,
      },
    }
  );

  return {
    ok: true,
    source: "frontend_direct",
    report_id: "",
    vault_token: "",
    model: modelUsed,
    resolvedModel: modelUsed,
    requested_model: reqModel,
    requestedModel: reqModel,
    fallback_used: fbUsed,
    fallbackUsed: fbUsed,
    fallback_reason: fbReason,
    fallbackReason: fbReason,
    attempted_models: Array.isArray(aiRes.attemptedModels) ? aiRes.attemptedModels : [],
    usage: aiRes.usage || { total_tokens: totalTokens },
    tokens: totalTokens,
    report: normalized,
  };
}

/* ==================== 7 天可撤销脱敏分享 API ==================== */
export async function createShareLinkForReport({
  report,
  title,
  city,
  template_id,
  expire_days = 7,
  report_id = "",
}) {
  try {
    const res = await fetch("/api/reports/share", {
      method: "POST",
      headers: buildPlatformRequestHeaders(),
      body: JSON.stringify({
        report,
        title: sanitizeReportText(title || report?.title || "定制相亲报告", 90),
        city: sanitizeReportText(city || report?.city || "杭州", 32),
        template_id: String(template_id || report?.template_id || "comprehensive"),
        expire_days,
        report_id: report_id || undefined,
        hide_private_notes: true,
      }),
    });
    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("application/json")) {
      return { ok: false, status: res.status, error: "当前站点运行在纯静态模式，脱敏分享短链需全栈服务支持（可直接导出 HTML 文件发送给亲友）。" };
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || data?.code === "LOGIN_REQUIRED" || data?.auth_expired) {
      return {
        ok: false,
        status: 401,
        authExpired: true,
        error: data?.error || "请先登录从简账号后再生成脱敏分享链接。",
      };
    }
    if (!res.ok || !data?.ok || !data?.share_token) {
      return { ok: false, status: res.status, error: data?.error || `生成分享链接失败（HTTP ${res.status}）` };
    }
    return {
      ok: true,
      share_token: data.share_token,
      vault_token: data.vault_token,
      report_id: data.report_id || report_id || "",
      expires_at: data.expires_at || "",
      share_path: data.share_path || `/?report_share=${encodeURIComponent(data.share_token)}`,
    };
  } catch (err) {
    return { ok: false, error: `生成分享链接网络异常：${err?.message || "请改用导出精美 HTML"}` };
  }
}

export async function fetchSharedCustomReport(shareToken) {
  const tok = String(shareToken || "").trim();
  if (!tok) return { ok: false, status: 400, error: "分享链接参数无效。" };
  try {
    const res = await fetch(`/api/reports/shared/${encodeURIComponent(tok)}`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("application/json")) {
      return { ok: false, status: res.status, error: "未检测到分享服务接口，请确认访问的是完整站点地址。" };
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok || !data?.report) {
      return {
        ok: false,
        status: res.status,
        code: data?.code || (res.status === 410 ? "SHARE_EXPIRED_OR_REVOKED" : "NOT_FOUND"),
        error: data?.error || (res.status === 410 ? "该分享报告已过期或已被作者撤销。" : "未找到该分享报告，可能已失效或链接有误。"),
      };
    }
    return {
      ok: true,
      report: normalizeCustomReport(data.report, data.meta || {}),
      meta: data.meta || {},
    };
  } catch (err) {
    return { ok: false, status: 0, error: `读取分享报告失败：${err?.message || "网络异常"}` };
  }
}

export async function revokeSharedCustomReport({ share_token, vault_token }) {
  if (!share_token || !vault_token) {
    return { ok: false, status: 400, error: "缺少撤销凭证，无法撤销该分享链接。" };
  }
  try {
    const res = await fetch("/api/reports/revoke", {
      method: "POST",
      headers: buildPlatformRequestHeaders(),
      body: JSON.stringify({ share_token, vault_token }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return { ok: false, status: res.status, error: data?.error || `撤销失败（HTTP ${res.status}）` };
    }
    return { ok: true, revoked: true, share_token: data.share_token || share_token };
  } catch (err) {
    return { ok: false, error: `撤销请求异常：${err?.message || "network error"}` };
  }
}

/* ==================== 杂志级阅读器 HTML 渲染 ==================== */
function formatIsoDateShort(iso) {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
    return d.toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch (_) {
    return String(iso).slice(0, 16);
  }
}

export function renderCustomReportHtml(rawReport, {
  readOnly = false,
  telemetry = null,
  shareMeta = null,
} = {}) {
  const report = normalizeCustomReport(rawReport);
  const tpl = getTemplateMeta(report.template_id);
  const tone = getToneMeta(report.tone);
  const visibleSections = new Set(report.sections && report.sections.length ? report.sections : tpl.defaultSections);

  const isAi = report.engine_mode === "platform_sso_ai";
  const reqModelRaw = String(telemetry?.requestedModel || report.requested_model || "").trim();
  const hitModelRaw = String(telemetry?.model || report.model_used || "").trim();
  const modelLabel = isAi
    ? (reqModelRaw && hitModelRaw
      ? `请求 ${formatModelDisplayName(reqModelRaw)} → 命中 ${formatModelDisplayName(hitModelRaw)}`
      : (hitModelRaw ? formatModelDisplayName(hitModelRaw) : "AI 深度精编"))
    : "本地精算 · 0 Token";
  const tokensUsed = Number(telemetry?.tokens || report.tokens_used || 0);

  const picks = report.candidate_picks || [];
  const sCount = picks.filter((p) => p.tier === "S").length;
  const aCount = picks.filter((p) => p.tier === "A").length;
  const wCount = picks.filter((p) => p.tier === "Watch").length;
  const ms = report.metrics_snapshot || {};

  const kpiCards = [
    {
      label: "目标城市",
      val: report.city,
      sub: tpl.shortName,
    },
    {
      label: ms.overall_percentile ? "同城综合分位" : "诊断模式",
      val: ms.overall_percentile ? `${ms.overall_percentile}%` : (isAi ? "AI 精编" : "精算直出"),
      sub: ms.peer_count ? `${ms.peer_count} 位同性参照` : tone.label,
    },
    {
      label: "精选推演梯队",
      val: `${picks.length} 人`,
      sub: `S级 ${sCount} · A级 ${aCount}${wCount ? ` · 核实 ${wCount}` : ""}`,
    },
    {
      label: shareMeta?.view_count ? "脱敏阅览次数" : "执行周期",
      val: shareMeta?.view_count ? `${shareMeta.view_count} 次` : `${Math.max(1, (report.roadmap_30d || []).length)} 周计划`,
      sub: shareMeta?.expires_at ? `有效期至 ${formatIsoDateShort(shareMeta.expires_at).slice(0, 10)}` : (tokensUsed > 0 ? `${tokensUsed.toLocaleString("zh-CN")} tok` : "0 Token 免费"),
    },
  ];

  const fallbackBanner = telemetry?.fallbackUsed
    ? `<div class="cr-telemetry-note">模型路由诊断：所选模型（${escHtml(telemetry.requestedModel || "默认")}）暂不可用，已自动平滑切换至 <strong>${escHtml(telemetry.model || modelLabel)}</strong>${telemetry.fallbackReason ? `（${escHtml(telemetry.fallbackReason)}）` : ""}。</div>`
    : "";

  const sectionHtmlParts = [];
  let secNo = 0;
  const nextSecIdx = () => String(++secNo).padStart(2, "0");

  // Section 1: 核心定位诊断
  if (visibleSections.has("market_pos") && report.core_diagnosis) {
    const cd = report.core_diagnosis;
    sectionHtmlParts.push(`
      <section class="cr-section cr-break-avoid">
        <div class="cr-sec-head">
          <span class="cr-sec-num tabular">${nextSecIdx()}</span>
          <div>
            <h3 class="cr-sec-title">核心市场定位与竞争力诊断</h3>
            <p class="cr-sec-sub">基于真实同城/全国同性别纯净样本的客观站位与校准建议</p>
          </div>
        </div>
        <div class="cr-verdict-box">${escHtml(cd.positioning_verdict)}</div>
        <div class="cr-diag-grid">
          <div class="cr-diag-col is-strength">
            <div class="cr-diag-lbl">核心优势</div>
            <ul>${(cd.strengths.length ? cd.strengths : ["硬条件结构清晰，具备稳定择偶竞争力。"]).map((s) => `<li>${escHtml(s)}</li>`).join("")}</ul>
          </div>
          <div class="cr-diag-col is-bottleneck">
            <div class="cr-diag-lbl">潜在瓶颈</div>
            <ul>${(cd.bottlenecks.length ? cd.bottlenecks : ["暂未发现显著硬条件阻塞。"]).map((s) => `<li>${escHtml(s)}</li>`).join("")}</ul>
          </div>
        </div>
        ${cd.calibration_advice.length ? `
          <div class="cr-advice-box">
            <div class="cr-advice-lbl">策略校准建议</div>
            <ol>${cd.calibration_advice.map((s) => `<li>${escHtml(s)}</li>`).join("")}</ol>
          </div>
        ` : ""}
      </section>
    `);
  }

  // Section 2: What-If 弹性模拟
  if (visibleSections.has("what_if") && report.what_if_insights.length) {
    sectionHtmlParts.push(`
      <section class="cr-section cr-break-avoid">
        <div class="cr-sec-head">
          <span class="cr-sec-num tabular">${nextSecIdx()}</span>
          <div>
            <h3 class="cr-sec-title">择偶条件弹性与 What-If 放宽模拟</h3>
            <p class="cr-sec-sub">量化单点条件微调对双向高匹配池的实际放大杠杆</p>
          </div>
        </div>
        <div class="cr-whatif-list">
          ${report.what_if_insights.map((w) => `
            <div class="cr-whatif-item">
              <div class="cr-whatif-top">
                <strong class="cr-whatif-lever">${escHtml(w.lever)}</strong>
                <span class="cr-whatif-impact tabular">${escHtml(w.impact)}</span>
              </div>
              <p class="cr-whatif-rec">${escHtml(w.recommendation)}</p>
            </div>
          `).join("")}
        </div>
      </section>
    `);
  }

  // Section 3: 候选分层推演
  if (visibleSections.has("candidates")) {
    const tierMeta = {
      S: { label: "S 级强推", cls: "tier-s" },
      A: { label: "A 级优质备选", cls: "tier-a" },
      Watch: { label: "重点核实", cls: "tier-watch" },
    };
    sectionHtmlParts.push(`
      <section class="cr-section">
        <div class="cr-sec-head">
          <span class="cr-sec-num tabular">${nextSecIdx()}</span>
          <div>
            <h3 class="cr-sec-title">精选候选分层推演与核验清单</h3>
            <p class="cr-sec-sub">按综合契合度与风控等级分为 S / A / 重点核实三档，附专属破冰切入句</p>
          </div>
        </div>
        ${picks.length ? `
          <div class="cr-picks-list">
            ${picks.map((p) => {
              const tm = tierMeta[p.tier] || tierMeta.A;
              const pickPolicy = p.source_url
                ? resolveSourceLinkPolicy({
                    source_url: p.source_url,
                    source_platform: p.source_platform || "",
                    source_kind: p.source_kind || "",
                  })
                : null;
              const pickAbsHref = pickPolicy && !pickPolicy.blocked ? resolveAbsolutePolicyHref(pickPolicy) : "";
              const pickCta = pickPolicy?.customCta ? pickPolicy.ctaText : "查看原帖来源 ↗";
              const pickBadges = pickPolicy && !pickPolicy.blocked ? renderSourceBadgesHtml(pickPolicy, { compact: false }) : "";
              return `
                <article class="cr-pick-card ${tm.cls} cr-break-avoid">
                  <div class="cr-pick-head">
                    <div class="cr-pick-title-row">
                      <span class="cr-tier-pill ${tm.cls}">${tm.label}</span>
                      <strong class="cr-pick-nick">${escHtml(p.nick)}</strong>
                      ${p.mutual_score !== null ? `<span class="cr-pick-score tabular">匹配 ${p.mutual_score}分</span>` : ""}
                    </div>
                    ${p.meta_line ? `<div class="cr-pick-meta">${escHtml(p.meta_line)}</div>` : ""}
                    ${pickAbsHref ? `<div class="cr-pick-source-row"><a class="cr-pick-source-link" href="${escHtml(pickAbsHref)}" target="_blank" rel="noopener noreferrer" title="${escHtml(pickPolicy.notice || "新标签打开合规来源页")}">${escHtml(pickCta)}</a>${pickBadges}</div>` : ""}
                  </div>
                  <p class="cr-pick-reason">${escHtml(p.match_reason)}</p>
                  ${p.verify_points.length ? `
                    <div class="cr-pick-verify">
                      <span class="cr-mini-tag">核验重点</span>
                      <ul>${p.verify_points.map((v) => `<li>${escHtml(v)}</li>`).join("")}</ul>
                    </div>
                  ` : ""}
                  ${p.icebreaker ? `
                    <div class="cr-pick-ice">
                      <div class="cr-pick-ice-head">
                        <span class="cr-mini-tag">定制破冰句</span>
                        <button type="button" class="cr-copy-chip" data-copy-text="${escHtml(p.icebreaker)}">复制话术</button>
                      </div>
                      <p class="cr-pick-ice-text">“${escHtml(p.icebreaker)}”</p>
                    </div>
                  ` : ""}
                </article>
              `;
            }).join("")}
          </div>
        ` : `<div class="cr-empty-inline">当前所选来源下暂无匹配候选，可在「双向匹配」或「外部简介粘贴」收藏/导入候选人后重新生成。</div>`}
      </section>
    `);
  }

  // Section 4: 同城渠道组合与避坑红线
  if (visibleSections.has("channels") && report.channel_strategy) {
    const cs = report.channel_strategy;
    sectionHtmlParts.push(`
      <section class="cr-section cr-break-avoid">
        <div class="cr-sec-head">
          <span class="cr-sec-num tabular">${nextSecIdx()}</span>
          <div>
            <h3 class="cr-sec-title">${escHtml(report.city)} 高可信渠道组合与避坑红线</h3>
            <p class="cr-sec-sub">优先实名/公益/口碑渠道，严防高价分期婚介与黑产套路</p>
          </div>
        </div>
        ${cs.primary_combo.length ? `
          <div class="cr-channel-list">
            ${cs.primary_combo.map((line, i) => `
              <div class="cr-channel-item">
                <span class="cr-channel-idx tabular">${i + 1}</span>
                <span>${escHtml(line)}</span>
              </div>
            `).join("")}
          </div>
        ` : ""}
        <div class="cr-rhythm-bar">
          <strong>推荐每周推进节奏：</strong>${escHtml(cs.weekly_rhythm)}
        </div>
        ${cs.avoid_rules.length ? `
          <div class="cr-avoid-box">
            <div class="cr-avoid-title">避坑与反诈红线</div>
            <ul>${cs.avoid_rules.map((r) => `<li>${escHtml(r)}</li>`).join("")}</ul>
          </div>
        ` : ""}
      </section>
    `);
  }

  // Section 5: 破冰话术库与首约清单
  if (visibleSections.has("icebreakers") && report.icebreaker_playbook) {
    const ip = report.icebreaker_playbook;
    sectionHtmlParts.push(`
      <section class="cr-section cr-break-avoid">
        <div class="cr-sec-head">
          <span class="cr-sec-num tabular">${nextSecIdx()}</span>
          <div>
            <h3 class="cr-sec-title">破冰开场白模板与首约核验清单</h3>
            <p class="cr-sec-sub">按「${escHtml(tone.label)}」语气定制，支持一键复制并按对方细节微调</p>
          </div>
        </div>
        ${ip.opening_templates.length ? `
          <div class="cr-openings-grid">
            ${ip.opening_templates.map((o) => `
              <div class="cr-opening-card">
                <div class="cr-opening-head">
                  <strong>${escHtml(o.style)}</strong>
                  <button type="button" class="cr-copy-chip" data-copy-text="${escHtml(o.script)}">一键复制</button>
                </div>
                <p class="cr-opening-script">${escHtml(o.script)}</p>
              </div>
            `).join("")}
          </div>
        ` : ""}
        ${ip.first_date_checklist.length ? `
          <div class="cr-checklist-box">
            <div class="cr-checklist-title">首次线下见面核验清单</div>
            <ul>${ip.first_date_checklist.map((item) => `<li>${escHtml(item)}</li>`).join("")}</ul>
          </div>
        ` : ""}
      </section>
    `);
  }

  // Section 6: 30天行动路线图
  if (visibleSections.has("roadmap") && report.roadmap_30d.length) {
    sectionHtmlParts.push(`
      <section class="cr-section cr-break-avoid">
        <div class="cr-sec-head">
          <span class="cr-sec-num tabular">${nextSecIdx()}</span>
          <div>
            <h3 class="cr-sec-title">30 天分周行动路线图</h3>
            <p class="cr-sec-sub">拆解为四周可执行动作，低内耗稳步推进</p>
          </div>
        </div>
        <div class="cr-roadmap-grid">
          ${report.roadmap_30d.map((step) => `
            <div class="cr-week-card">
              <div class="cr-week-head">
                <span class="cr-week-pill">${escHtml(step.week)}</span>
                <strong class="cr-week-focus">${escHtml(step.focus)}</strong>
              </div>
              <ul>${(step.actions || []).map((a) => `<li>${escHtml(a)}</li>`).join("")}</ul>
            </div>
          `).join("")}
        </div>
      </section>
    `);
  }

  return `
    <article class="cr-editorial-doc${readOnly ? " is-readonly" : ""}">
      <header class="cr-doc-masthead">
        <div class="cr-doc-eyebrow-row">
          <span class="cr-engine-badge ${isAi ? "is-ai" : "is-local"}">${isAi ? "✨ AI 深度精编" : "⚡ 0 Token 本地精算"}</span>
          <span class="cr-meta-chip">${escHtml(tpl.shortName)}</span>
          <span class="cr-meta-chip">${escHtml(tone.label)}</span>
          ${readOnly ? `<span class="cr-meta-chip is-shared">脱敏只读分享版</span>` : ""}
        </div>
        <h2 class="cr-doc-title">${escHtml(report.title)}</h2>
        <p class="cr-doc-subtitle">${escHtml(report.subtitle)}</p>
        <div class="cr-doc-meta-line tabular">
          <span>生成时间：${escHtml(formatIsoDateShort(report.generated_at))}</span>
          <span>·</span>
          <span>引擎：${escHtml(modelLabel)}${tokensUsed > 0 ? `（${tokensUsed.toLocaleString("zh-CN")} Token）` : ""}</span>
          <span>·</span>
          <span>MatchRadar V${escHtml(report.version)}</span>
        </div>
        ${fallbackBanner}
      </header>

      <div class="cr-kpi-bar">
        ${kpiCards.map((k) => `
          <div class="cr-kpi-cell">
            <span class="cr-kpi-lbl">${escHtml(k.label)}</span>
            <strong class="cr-kpi-val tabular">${escHtml(k.val)}</strong>
            <span class="cr-kpi-sub">${escHtml(k.sub)}</span>
          </div>
        `).join("")}
      </div>

      <div class="cr-exec-quote">
        <div class="cr-exec-lbl">核心策略摘要 · Executive Summary</div>
        <p>${escHtml(report.executive_summary)}</p>
      </div>

      <div class="cr-sections-stack">
        ${sectionHtmlParts.join("")}
      </div>

      <footer class="cr-safety-footer">
        <strong>合规与反诈脱敏声明：</strong>${escHtml(report.safety_note)}
      </footer>
    </article>
  `;
}

/* ==================== Markdown 导出 ==================== */
export function renderCustomReportMarkdown(rawReport) {
  const report = normalizeCustomReport(rawReport);
  const tpl = getTemplateMeta(report.template_id);
  const tone = getToneMeta(report.tone);
  const visible = new Set(report.sections && report.sections.length ? report.sections : tpl.defaultSections);
  const lines = [];

  lines.push(`# ${report.title}`);
  lines.push(`> ${report.subtitle}`);
  lines.push(`> 模板：${tpl.name} | 语气：${tone.label} | 城市：${report.city} | 生成时间：${formatIsoDateShort(report.generated_at)} | 引擎：${report.model_used || (report.engine_mode === "platform_sso_ai" ? "AI 深度精编" : "0 Token 本地精算")}`);
  lines.push("");
  lines.push("## 核心策略摘要");
  lines.push(report.executive_summary);
  lines.push("");

  if (visible.has("market_pos") && report.core_diagnosis) {
    const cd = report.core_diagnosis;
    lines.push("## 1. 核心市场定位与竞争力诊断");
    lines.push(cd.positioning_verdict);
    if (cd.strengths.length) {
      lines.push("\n### 核心优势");
      cd.strengths.forEach((s) => lines.push(`- ${s}`));
    }
    if (cd.bottlenecks.length) {
      lines.push("\n### 潜在瓶颈");
      cd.bottlenecks.forEach((s) => lines.push(`- ${s}`));
    }
    if (cd.calibration_advice.length) {
      lines.push("\n### 策略校准建议");
      cd.calibration_advice.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
    }
    lines.push("");
  }

  if (visible.has("what_if") && report.what_if_insights.length) {
    lines.push("## 2. 择偶条件弹性与 What-If 模拟");
    report.what_if_insights.forEach((w) => {
      lines.push(`- **${w.lever}**（${w.impact}）：${w.recommendation}`);
    });
    lines.push("");
  }

  if (visible.has("candidates") && report.candidate_picks.length) {
    lines.push("## 3. 精选候选分层推演");
    report.candidate_picks.forEach((p, idx) => {
      const scoreTxt = p.mutual_score !== null ? ` · 匹配 ${p.mutual_score}分` : "";
      lines.push(`### ${idx + 1}. [${p.tier}级] ${p.nick}${scoreTxt}`);
      if (p.meta_line) lines.push(`- 档案摘要：${p.meta_line}`);
      if (p.source_url) {
        const pickPolicy = resolveSourceLinkPolicy({
          source_url: p.source_url,
          source_platform: p.source_platform || "",
          source_kind: p.source_kind || "",
        });
        const pickAbsHref = !pickPolicy.blocked ? resolveAbsolutePolicyHref(pickPolicy) : "";
        if (pickAbsHref) {
          const badgeTxt = pickPolicy.badges?.length ? `（${pickPolicy.badges.map((b) => b.label).join(" · ")}）` : "";
          const ctaLabel = pickPolicy.customCta ? pickPolicy.ctaText.replace(/\s*↗$/, "") : "查看原帖来源";
          lines.push(`- 来源链接：[${ctaLabel}](${pickAbsHref})${badgeTxt}`);
        }
      }
      lines.push(`- 推荐/推演理由：${p.match_reason}`);
      if (p.verify_points.length) {
        lines.push(`- 核验要点：${p.verify_points.join("；")}`);
      }
      if (p.icebreaker) {
        lines.push(`- 定制破冰句：「${p.icebreaker}」`);
      }
      lines.push("");
    });
  }

  if (visible.has("channels") && report.channel_strategy) {
    const cs = report.channel_strategy;
    lines.push(`## 4. ${report.city} 高可信渠道与避坑红线`);
    cs.primary_combo.forEach((c, i) => lines.push(`${i + 1}. ${c}`));
    lines.push(`\n**每周推进节奏**：${cs.weekly_rhythm}`);
    if (cs.avoid_rules.length) {
      lines.push("\n### 避坑与反诈红线");
      cs.avoid_rules.forEach((r) => lines.push(`- ${r}`));
    }
    lines.push("");
  }

  if (visible.has("icebreakers") && report.icebreaker_playbook) {
    const ip = report.icebreaker_playbook;
    lines.push("## 5. 破冰开场白与首约核验清单");
    ip.opening_templates.forEach((o) => {
      lines.push(`- **${o.style}**：${o.script}`);
    });
    if (ip.first_date_checklist.length) {
      lines.push("\n### 首约核验清单");
      ip.first_date_checklist.forEach((item) => lines.push(`- [ ] ${item}`));
    }
    lines.push("");
  }

  if (visible.has("roadmap") && report.roadmap_30d.length) {
    lines.push("## 6. 30 天分周行动路线图");
    report.roadmap_30d.forEach((step) => {
      lines.push(`### ${step.week} · ${step.focus}`);
      (step.actions || []).forEach((a) => lines.push(`- ${a}`));
    });
    lines.push("");
  }

  lines.push("---");
  lines.push(`**合规与反诈脱敏声明**：${report.safety_note}`);
  return lines.join("\n");
}

/* ==================== 精美独立 HTML 导出与打印视图 ==================== */
export function renderCustomReportStandaloneHtml(rawReport, options = {}) {
  const report = normalizeCustomReport(rawReport);
  const bodyHtml = renderCustomReportHtml(report, { readOnly: true, shareMeta: options.shareMeta || null })
    .replace(/<button[^>]*class="cr-copy-chip"[^>]*>.*?<\/button>/g, "");

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escHtml(report.title)} · 寻缘雷达 MatchRadar</title>
  <style>
    :root {
      --bg: #FAF8F5; --surface: #FFFFFF; --warm: #F8F5F0; --soft: #F2EEE8;
      --ink: #1C1917; --ink2: #57534E; --muted: #8C857B;
      --accent: #9F3A46; --accent-soft: rgba(159,58,70,0.08);
      --emerald: #2E6F56; --emerald-soft: #F1F7F4;
      --amber: #A16207; --amber-soft: #FBF7EE;
      --border: rgba(28,25,23,0.10);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 32px 18px 48px; background: var(--bg); color: var(--ink);
      font-family: "PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",-apple-system,sans-serif;
      font-size: 14px; line-height: 1.68; -webkit-font-smoothing: antialiased;
    }
    .page-shell {
      max-width: 860px; margin: 0 auto; background: var(--surface);
      border: 1px solid var(--border); border-radius: 18px; padding: 36px 40px;
      box-shadow: 0 10px 36px rgba(28,25,23,0.06);
    }
    .tabular { font-variant-numeric: tabular-nums; }
    .cr-doc-masthead { padding-bottom: 20px; border-bottom: 1px solid var(--border); margin-bottom: 20px; }
    .cr-doc-eyebrow-row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
    .cr-engine-badge, .cr-meta-chip {
      display: inline-flex; align-items: center; padding: 3px 9px; border-radius: 999px;
      font-size: 11.5px; font-weight: 600;
    }
    .cr-engine-badge.is-ai { background: var(--accent-soft); color: var(--accent); }
    .cr-engine-badge.is-local { background: var(--emerald-soft); color: var(--emerald); }
    .cr-meta-chip { background: var(--soft); color: var(--ink2); font-weight: 500; }
    .cr-doc-title { margin: 0 0 6px; font-size: 24px; line-height: 1.3; letter-spacing: -0.02em; }
    .cr-doc-subtitle { margin: 0 0 10px; color: var(--ink2); font-size: 14px; }
    .cr-doc-meta-line { font-size: 12px; color: var(--muted); display: flex; flex-wrap: wrap; gap: 6px; }
    .cr-kpi-bar { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 10px; margin-bottom: 20px; }
    .cr-kpi-cell { background: var(--warm); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; display: flex; flex-direction: column; gap: 2px; }
    .cr-kpi-lbl { font-size: 11.5px; color: var(--muted); }
    .cr-kpi-val { font-size: 17px; color: var(--ink); font-weight: 700; }
    .cr-kpi-sub { font-size: 11.5px; color: var(--ink2); }
    .cr-exec-quote { background: var(--warm); border-left: 3px solid var(--accent); border-radius: 0 12px 12px 0; padding: 14px 18px; margin-bottom: 24px; }
    .cr-exec-lbl { font-size: 11.5px; font-weight: 600; color: var(--accent); margin-bottom: 5px; letter-spacing: 0.03em; }
    .cr-exec-quote p { margin: 0; color: var(--ink); }
    .cr-sections-stack { display: flex; flex-direction: column; gap: 24px; }
    .cr-sec-head { display: flex; align-items: flex-start; gap: 10px; margin-bottom: 12px; }
    .cr-sec-num { font-size: 12px; font-weight: 700; color: var(--accent); background: var(--accent-soft); padding: 2px 8px; border-radius: 999px; margin-top: 2px; }
    .cr-sec-title { margin: 0; font-size: 17px; color: var(--ink); }
    .cr-sec-sub { margin: 2px 0 0; font-size: 12.5px; color: var(--muted); }
    .cr-verdict-box { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; margin-bottom: 12px; font-weight: 500; }
    .cr-diag-grid { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 12px; margin-bottom: 12px; }
    .cr-diag-col { border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; }
    .cr-diag-col.is-strength { background: var(--emerald-soft); border-color: rgba(46,111,86,0.18); }
    .cr-diag-col.is-bottleneck { background: var(--amber-soft); border-color: rgba(161,98,7,0.18); }
    .cr-diag-lbl, .cr-advice-lbl, .cr-avoid-title, .cr-checklist-title { font-size: 12.5px; font-weight: 700; margin-bottom: 6px; }
    .cr-diag-col ul, .cr-advice-box ol, .cr-pick-verify ul, .cr-avoid-box ul, .cr-checklist-box ul, .cr-week-card ul { margin: 0; padding-left: 18px; }
    .cr-diag-col li, .cr-advice-box li, .cr-avoid-box li, .cr-checklist-box li, .cr-week-card li { margin-bottom: 4px; }
    .cr-advice-box { background: var(--warm); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; }
    .cr-whatif-list { display: flex; flex-direction: column; gap: 10px; }
    .cr-whatif-item { border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; background: var(--surface); }
    .cr-whatif-top { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
    .cr-whatif-impact { font-size: 12.5px; font-weight: 600; color: var(--emerald); }
    .cr-whatif-rec { margin: 0; font-size: 13px; color: var(--ink2); }
    .cr-picks-list { display: flex; flex-direction: column; gap: 12px; }
    .cr-pick-card { border: 1px solid var(--border); border-radius: 14px; padding: 14px 16px; background: var(--surface); }
    .cr-pick-card.tier-s { border-left: 3px solid var(--accent); }
    .cr-pick-card.tier-a { border-left: 3px solid var(--emerald); }
    .cr-pick-card.tier-watch { border-left: 3px solid var(--amber); }
    .cr-pick-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .cr-tier-pill { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; }
    .cr-tier-pill.tier-s { background: var(--accent-soft); color: var(--accent); }
    .cr-tier-pill.tier-a { background: var(--emerald-soft); color: var(--emerald); }
    .cr-tier-pill.tier-watch { background: var(--amber-soft); color: var(--amber); }
    .cr-pick-score { font-size: 12px; color: var(--accent); font-weight: 600; margin-left: auto; }
    .cr-pick-meta { font-size: 12px; color: var(--muted); margin-top: 3px; }
    .cr-pick-source-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 5px; }
    .cr-pick-source-link { font-size: 12px; font-weight: 600; color: #2B4C7E; text-decoration: none; }
    .cr-pick-source-link:hover { text-decoration: underline; }
    .src-hint-pill { display: inline-flex; align-items: center; font-size: 10.5px; font-weight: 600; padding: 1px 6px; border-radius: 999px; border: 1px solid #CBD5E1; background: #F1F5F9; color: #475569; line-height: 1.4; }
    .src-hint-pill.src-hint-supei-relay, .src-hint-pill.src-hint-share-route { background: #ECFDF5; border-color: #A7F3D0; color: #1F6E58; }
    .src-hint-pill.src-hint-list-page { background: #EFF6FF; border-color: #BFDBFE; color: #2B4C7E; }
    .src-hint-pill.src-hint-http-only, .src-hint-pill.src-hint-rate-limit, .src-hint-pill.src-hint-captcha, .src-hint-pill.src-hint-login-wall { background: #FEF8EC; border-color: #FDE68A; color: #B45309; }
    .src-hint-pill.src-hint-blocked { background: #FEE2E2; border-color: #FECACA; color: #B91C1C; }
    .cr-pick-reason { margin: 8px 0; color: var(--ink); }
    .cr-pick-verify, .cr-pick-ice { background: var(--warm); border-radius: 10px; padding: 9px 12px; margin-top: 8px; font-size: 13px; }
    .cr-mini-tag { display: inline-block; font-size: 11px; font-weight: 700; color: var(--ink2); margin-bottom: 4px; }
    .cr-pick-ice-text { margin: 0; color: var(--ink); }
    .cr-channel-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; }
    .cr-channel-item { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; }
    .cr-channel-idx { width: 20px; height: 20px; border-radius: 999px; background: var(--soft); color: var(--ink); font-size: 11.5px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .cr-rhythm-bar { background: var(--warm); border-radius: 10px; padding: 10px 12px; margin-bottom: 10px; font-size: 13px; }
    .cr-avoid-box { background: var(--amber-soft); border: 1px solid rgba(161,98,7,0.2); border-radius: 12px; padding: 12px 14px; color: var(--ink); }
    .cr-openings-grid { display: grid; grid-template-columns: 1fr; gap: 10px; margin-bottom: 12px; }
    .cr-opening-card { border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; background: var(--warm); }
    .cr-opening-script { margin: 6px 0 0; }
    .cr-checklist-box { border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; }
    .cr-roadmap-grid { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 12px; }
    .cr-week-card { border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; background: var(--warm); }
    .cr-week-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; flex-wrap: wrap; }
    .cr-week-pill { background: var(--ink); color: #fff; font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; }
    .cr-safety-footer { margin-top: 26px; padding-top: 14px; border-top: 1px solid var(--border); font-size: 12px; color: var(--muted); }
    .cr-break-avoid { break-inside: avoid; page-break-inside: avoid; }
    @media (max-width: 680px) {
      .page-shell { padding: 20px 16px; }
      .cr-kpi-bar, .cr-diag-grid, .cr-roadmap-grid { grid-template-columns: 1fr; }
    }
    @media print {
      @page { margin: 14mm 12mm; }
      body { background: #fff; padding: 0; font-size: 12.5px; }
      .page-shell { max-width: 100%; border: none; box-shadow: none; padding: 0; border-radius: 0; }
      .cr-kpi-bar { grid-template-columns: repeat(4, minmax(0,1fr)); }
      .cr-diag-grid, .cr-roadmap-grid { grid-template-columns: repeat(2, minmax(0,1fr)); }
      .cr-section, .cr-pick-card, .cr-week-card, .cr-whatif-item { break-inside: avoid; page-break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="page-shell">
    ${bodyHtml}
  </div>
</body>
</html>`;
}

export function openCustomReportPrintWindow(rawReport, options = {}) {
  const html = renderCustomReportStandaloneHtml(rawReport, options);
  const w = window.open("", "_blank", "noopener,noreferrer");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  setTimeout(() => {
    try {
      w.focus();
      w.print();
    } catch (_) {}
  }, 260);
  return true;
}
