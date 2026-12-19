// 寻缘雷达 MatchRadar V5.18.0 动态权重打分、漏斗分析、AI 批量筛人 Prompt 与多格式报告导出引擎 (ES Module)
// 零外部依赖，兼容纯前端静态站与 Node.js 单元测试；严格执行 0 PII 泄露 + 0 T3 商业争议站外链红线

import {
  CURRENT_YEAR,
  FRESHNESS_REF_DATE,
  EDU_LABELS,
  DEFAULT_PROFILE,
  BLOCKED_COMMERCIAL_DOMAINS,
  isBlockedCommercialUrl,
  assessCandidateRisk,
  evaluateCandidate,
  maskSensitiveText,
} from "./engine.mjs";
import { extractJsonFromModelText, getAiEngineStatus } from "./clarvy-ai.mjs";
import {
  resolveSourceLinkPolicy,
  resolveAbsolutePolicyHref,
  renderSourceBadgesHtml,
} from "./source-link-policy.mjs?v=5.20.2";

export function getTriageAiCapability() {
  return getAiEngineStatus();
}

/* ==================== 1. 权重配置与 5 套场景预设 ==================== */
export const DEFAULT_TRIAGE_WEIGHTS = {
  w_age: 22,
  w_height: 14,
  w_edu: 16,
  w_city: 14,
  w_reverse: 16,
  w_stability: 8,
  w_freshness: 5,
  w_sincerity: 5,
  ideal_age: 27,
  blend_eye_stars: true,
};

export const TRIAGE_PRESETS = [
  {
    id: "balanced",
    name: "均衡优选",
    desc: "兼顾黄金年龄、学历同城与双向匹配，适合常规 200→15 首轮收敛",
    weights: {
      w_age: 22,
      w_height: 14,
      w_edu: 16,
      w_city: 14,
      w_reverse: 16,
      w_stability: 8,
      w_freshness: 5,
      w_sincerity: 5,
      ideal_age: 27,
      blend_eye_stars: true,
    },
  },
  {
    id: "golden_age",
    name: "年龄颜值优先",
    desc: "强放大黄金年龄曲线、身高比例与主观眼缘星级，快速聚焦高眼缘对象",
    weights: {
      w_age: 34,
      w_height: 20,
      w_edu: 10,
      w_city: 10,
      w_reverse: 12,
      w_stability: 4,
      w_freshness: 5,
      w_sincerity: 5,
      ideal_age: 26,
      blend_eye_stars: true,
    },
  },
  {
    id: "steady_tizhi",
    name: "稳健体制派",
    desc: "突出体制内/国企/教医稳健岗位、房车资产与同城扎根度，偏务实成家",
    weights: {
      w_age: 14,
      w_height: 10,
      w_edu: 14,
      w_city: 16,
      w_reverse: 14,
      w_stability: 22,
      w_freshness: 5,
      w_sincerity: 5,
      ideal_age: 28,
      blend_eye_stars: true,
    },
  },
  {
    id: "edu_growth",
    name: "高学历成长派",
    desc: "重点倾斜硕博/名校背景、职业成长性与清晰自述，偏好精神同频伴侣",
    weights: {
      w_age: 15,
      w_height: 10,
      w_edu: 30,
      w_city: 12,
      w_reverse: 15,
      w_stability: 8,
      w_freshness: 4,
      w_sincerity: 6,
      ideal_age: 28,
      blend_eye_stars: true,
    },
  },
  {
    id: "fresh_sincere",
    name: "近期真诚派",
    desc: "高权重锁定近 3 个月活跃新帖、实名认证、原生社区与高质量走心自述",
    weights: {
      w_age: 16,
      w_height: 10,
      w_edu: 12,
      w_city: 12,
      w_reverse: 14,
      w_stability: 6,
      w_freshness: 16,
      w_sincerity: 14,
      ideal_age: 27,
      blend_eye_stars: true,
    },
  },
];

/* ==================== 2. 内部工具与合规脱敏守卫 ==================== */
const WEIGHT_KEYS = [
  "w_age",
  "w_height",
  "w_edu",
  "w_city",
  "w_reverse",
  "w_stability",
  "w_freshness",
  "w_sincerity",
];

const EYE_STAR_BONUS_MAP = {
  5: 10,
  4: 5.5,
  3: 0,
  2: -6,
  1: -12,
};

const METRO_CLUSTERS = [
  ["上海", "杭州", "南京", "苏州", "宁波", "无锡", "常州", "嘉兴", "绍兴", "湖州", "金华", "南通", "台州", "温州"],
  ["深圳", "广州", "佛山", "东莞", "珠海", "中山", "惠州"],
  ["北京", "天津", "廊坊", "保定", "石家庄"],
  ["成都", "重庆", "绵阳"],
  ["武汉", "长沙", "南昌", "合肥"],
  ["厦门", "福州", "泉州"],
  ["青岛", "济南", "烟台", "威海"],
];

const ZHEJIANG_CITIES = ["杭州", "宁波", "温州", "嘉兴", "湖州", "绍兴", "金华", "衢州", "舟山", "台州", "丽水"];
const JIANGSU_CITIES = ["南京", "苏州", "无锡", "常州", "南通", "扬州", "镇江", "泰州", "徐州", "盐城", "淮安", "连云港", "宿迁"];
const GUANGDONG_CITIES = ["广州", "深圳", "佛山", "东莞", "珠海", "中山", "惠州", "江门", "湛江", "汕头"];

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

function normalizeWeights(weightsInput) {
  const src = { ...DEFAULT_TRIAGE_WEIGHTS, ...(weightsInput || {}) };
  const out = {
    ideal_age: clamp(Number.isFinite(Number(src.ideal_age)) ? Number(src.ideal_age) : 27, 18, 60),
    blend_eye_stars: src.blend_eye_stars !== false,
  };
  let sum = 0;
  for (const k of WEIGHT_KEYS) {
    const num = Number(src[k]);
    const val = Number.isFinite(num) ? clamp(num, 0, 100) : DEFAULT_TRIAGE_WEIGHTS[k];
    out[k] = val;
    sum += val;
  }
  if (sum <= 0) {
    for (const k of WEIGHT_KEYS) out[k] = DEFAULT_TRIAGE_WEIGHTS[k];
  }
  return out;
}

function sanitizeText(text) {
  if (text == null) return "";
  let s = maskSensitiveText(String(text));
  for (const dom of BLOCKED_COMMERCIAL_DOMAINS) {
    const escaped = dom.replace(/\./g, "\\.");
    s = s.replace(new RegExp(`https?:\\/\\/[^\\s"'<>]*${escaped}[^\\s"'<>]*`, "gi"), "[商业争议链接已阻断]");
    s = s.replace(new RegExp(escaped, "gi"), "[争议商业站]");
  }
  return s.trim();
}

function isCandidateLinkBlocked(cand, riskObj = null) {
  const r = riskObj || cand?.risk || assessCandidateRisk(cand);
  return resolveSourceLinkPolicy(cand, r).blocked;
}

function getSafeSourcePolicy(cand, riskObj = null) {
  const r = riskObj || cand?.risk || assessCandidateRisk(cand);
  const policy = resolveSourceLinkPolicy(cand, r);
  const absHref = resolveAbsolutePolicyHref(policy);
  return { policy, absHref };
}

function getSafeSourceUrl(cand, riskObj = null) {
  const { policy, absHref } = getSafeSourcePolicy(cand, riskObj);
  if (policy.blocked || !absHref) return null;
  return absHref;
}

function getSafeSourcePlatform(cand, riskObj = null) {
  const r = riskObj || cand?.risk || assessCandidateRisk(cand);
  const policy = resolveSourceLinkPolicy(cand, r);
  if (policy.blocked) {
    return policy.blockedType === "offline_403" ? "原站已停服(403)" : "商业争议源·已阻断";
  }
  return sanitizeText(cand?.source_platform || "公开社区");
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseDateMs(dateStr) {
  if (!dateStr) return null;
  const m = String(dateStr).trim().match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = clamp(Number(m[2]), 1, 12);
  const d = m[3] ? clamp(Number(m[3]), 1, 31) : 15;
  const ms = Date.UTC(y, mo - 1, d);
  return Number.isFinite(ms) ? ms : null;
}

const REF_DATE_MS = parseDateMs(FRESHNESS_REF_DATE) || Date.UTC(2026, 11, 1);

function computeFreshnessDim(publishedAt) {
  const pubMs = parseDateMs(publishedAt);
  if (pubMs == null) {
    return { score: 52, ageMonths: null, label: "日期未标" };
  }
  const ageDays = Math.max(0, (REF_DATE_MS - pubMs) / 86400000);
  const ageMonths = ageDays / 30.4375;

  let score;
  if (ageMonths <= 3) {
    // 近3月基准 100（0-30天 100，1-3月微梯度 99..96）
    score = ageDays <= 14 ? 100 : Math.round(100 - ((ageMonths / 3) * 4));
  } else if (ageMonths <= 6) {
    // 近6月基准 90（94 -> 87）
    score = Math.round(94 - ((ageMonths - 3) / 3) * 7);
  } else if (ageMonths <= 12) {
    // 近1年基准 78（84 -> 73）
    score = Math.round(84 - ((ageMonths - 6) / 6) * 11);
  } else if (ageMonths <= 24) {
    // 1-2年基准 62（68 -> 56）
    score = Math.round(68 - ((ageMonths - 12) / 12) * 12);
  } else if (ageMonths <= 36) {
    // 2-3年基准 45（50 -> 40）
    score = Math.round(50 - ((ageMonths - 24) / 12) * 10);
  } else {
    score = Math.max(18, Math.round(40 - (ageMonths - 36) * 0.8));
  }

  const label = String(publishedAt).trim().slice(0, 10);
  return { score: clamp(score, 0, 100), ageMonths: round1(ageMonths), label };
}

function isSameMetro(c1, c2) {
  if (!c1 || !c2) return false;
  for (const cluster of METRO_CLUSTERS) {
    const has1 = cluster.some((x) => c1.includes(x) || x.includes(c1));
    const has2 = cluster.some((x) => c2.includes(x) || x.includes(c2));
    if (has1 && has2) return true;
  }
  return false;
}

function isSameProvinceHint(city, hometown) {
  if (!city || !hometown) return false;
  if (hometown.includes(city)) return "exact";
  if (ZHEJIANG_CITIES.some((c) => city.includes(c)) && (/浙江/.test(hometown) || ZHEJIANG_CITIES.some((c) => hometown.includes(c)))) {
    return "province";
  }
  if (JIANGSU_CITIES.some((c) => city.includes(c)) && (/江苏/.test(hometown) || JIANGSU_CITIES.some((c) => hometown.includes(c)))) {
    return "province";
  }
  if (GUANGDONG_CITIES.some((c) => city.includes(c)) && (/广东/.test(hometown) || GUANGDONG_CITIES.some((c) => hometown.includes(c)))) {
    return "province";
  }
  return false;
}

function resolveCandidateAge(candidate) {
  if (candidate?.age != null && Number.isFinite(Number(candidate.age))) {
    return Number(candidate.age);
  }
  if (candidate?.birth_year != null && Number.isFinite(Number(candidate.birth_year))) {
    return CURRENT_YEAR - Number(candidate.birth_year);
  }
  return null;
}

/* ==================== 3. 动态多维平滑打分核心 ==================== */
export function scoreCandidateCustom(candidate, userProfile, weights, triageRecord = null) {
  const c = candidate || {};
  const p = { ...DEFAULT_PROFILE, ...(userProfile || {}) };
  const w = normalizeWeights(weights);
  const risk = c.risk || assessCandidateRisk(c);
  const evalRes = evaluateCandidate(c, p);
  const linkBlocked = isCandidateLinkBlocked(c, risk);

  const highlights = [];
  const cautions = [];

  // 1) 年龄维（黄金年龄高斯/分段平滑曲线，打破区间内同分扎堆）
  const age = resolveCandidateAge(c);
  const amin = Number(p.pref_age_min || 18);
  const amax = Number(p.pref_age_max || 60);
  const idealAge = w.ideal_age;
  let ageDim = 56;
  if (age != null) {
    const absDiff = Math.abs(age - idealAge);
    const sigma = Math.max(4.4, (amax - amin) * 0.62);
    let rawAge = 100 * Math.exp(-Math.pow(absDiff, 1.75) / (2 * Math.pow(sigma, 1.75))) - absDiff * 1.15;
    if (age < amin || age > amax) {
      const outDiff = age < amin ? amin - age : age - amax;
      rawAge -= outDiff * 4.5;
      cautions.push(`年龄 ${age}岁 偏离期望区间(${amin}-${amax}岁) ${outDiff}岁`);
    } else if (absDiff <= 2) {
      highlights.push(`黄金年龄 ${age}岁（贴近理想 ${idealAge}岁）`);
    }
    ageDim = clamp(Math.round(rawAge), 0, 100);
  } else {
    cautions.push("未注明年龄/出生年");
  }

  // 2) 身高维（区间内平滑钟形梯度，区间外线性衰减）
  const h = c.height_cm != null && Number.isFinite(Number(c.height_cm)) ? Number(c.height_cm) : null;
  const hmin = Number(p.pref_height_min || 145);
  const hmax = Number(p.pref_height_max || 205);
  const candGender = String(c.gender || p.target_gender || "F").toUpperCase();
  const idealH = candGender === "M"
    ? hmin + (hmax - hmin) * 0.62
    : hmin + (hmax - hmin) * 0.44;
  let heightDim = 55;
  if (h != null) {
    if (h >= hmin && h <= hmax) {
      const dist = Math.abs(h - idealH);
      heightDim = clamp(Math.round(100 - Math.min(22, dist * 2.15)), 76, 100);
      if (dist <= 3) highlights.push(`身高 ${h}cm（理想区间）`);
    } else {
      const outH = h < hmin ? hmin - h : h - hmax;
      heightDim = clamp(Math.round(75 - outH * 5.2), 0, 75);
      cautions.push(`身高 ${h}cm 偏离期望 ${outH}cm`);
    }
  } else {
    cautions.push("未注明身高");
  }

  // 3) 学历维（连续阶梯 + 期望底线 + 名校/海归信号）
  const eduLvl = Number(c.edu_level || 0);
  const prefEdu = Number(p.pref_edu_min || 0);
  const eduTextBlob = `${c.education || ""} ${c.self_intro || ""} ${c.occupation || ""} ${c.tags || ""} ${c.raw_masked || ""}`;
  const EDU_BASE = { 0: 50, 1: 32, 2: 58, 3: 80, 4: 93, 5: 98 };
  let eduDim = EDU_BASE[eduLvl] ?? 50;
  if (eduLvl > 0 && prefEdu > 0) {
    if (eduLvl < prefEdu) {
      eduDim -= (prefEdu - eduLvl) * 22;
      cautions.push(`学历${c.education || EDU_LABELS[eduLvl] || ""}低于设定门槛(${EDU_LABELS[prefEdu] || ""})`);
    } else {
      eduDim += Math.min(5, (eduLvl - prefEdu) * 2.5);
    }
  }
  if (/985|211|双一流|C9|浙大|清华|北大|复旦|交大|海归|留学|QS|常春藤|博士后/i.test(eduTextBlob)) {
    eduDim += 4;
    highlights.push("名校/海归背景");
  }
  eduDim = clamp(Math.round(eduDim), 0, 100);
  if (eduLvl >= 4) highlights.push(`${c.education || EDU_LABELS[eduLvl]}学历`);

  // 4) 城市维（同城 + 省内/本地扎根 + 明确区县）
  const prefCity = String(p.pref_city || "").trim();
  const myCity = String(p.my_city || "").trim();
  const targetCity = prefCity || myCity;
  const candCity = String(c.city || "").trim();
  const hometown = String(c.hometown || "").trim();
  const introStr = String(c.self_intro || "");
  let cityDim = 65;
  if (!targetCity) {
    cityDim = candCity && candCity !== "未注明" ? 84 : 58;
  } else if (candCity && candCity !== "未注明" && (targetCity.includes(candCity) || candCity.includes(targetCity))) {
    cityDim = 90;
    const provHint = isSameProvinceHint(candCity, hometown);
    if (provHint === "exact") cityDim += 5;
    else if (provHint === "province") cityDim += 3;
    if (/区|县|新城|西湖|滨江|余杭|拱墅|上城|萧山|钱塘|浦东|徐汇|静安|朝阳|海淀|南山|福田/.test(introStr)) {
      cityDim += 3;
    }
    if (c.has_house === 1) cityDim += 2;
    cityDim = clamp(cityDim, 0, 100);
    highlights.push(`同城 ${candCity}${provHint === "exact" ? "本地" : ""}`);
  } else if (!candCity || candCity === "未注明") {
    cityDim = 50;
  } else if (isSameMetro(targetCity, candCity)) {
    cityDim = prefCity ? 54 : 72;
    if (prefCity) cautions.push(`周边城市：${candCity}（非 ${prefCity} 同城）`);
  } else {
    cityDim = prefCity ? 26 : 54;
    if (prefCity) cautions.push(`异地：${candCity}（期望 ${prefCity}）`);
  }

  // 5) 反向匹配维（我是否符合对方择偶硬条件）
  let reverseDim = evalRes.gender_compatible ? Math.round(evalRes.reverse_score) : 0;
  const reqRawTrim = String(c.req_raw || "").trim();
  if (evalRes.gender_compatible) {
    if (reqRawTrim.length >= 6 && evalRes.reverse_warnings.length === 0) {
      reverseDim = clamp(reverseDim, 0, 100);
      highlights.push("满足对方全部硬条件");
    } else if (evalRes.reverse_warnings.length > 0) {
      for (const rw of evalRes.reverse_warnings.slice(0, 2)) {
        cautions.push(rw);
      }
    }
  } else {
    cautions.push("性别与当前筛选方向不一致");
  }
  reverseDim = clamp(reverseDim, 0, 100);

  // 6) 稳定资产维（is_tizhi + 房车 + 年薪 + 稳健/成长职业关键词）
  let stabilityDim = 48;
  const occStr = String(c.occupation || "");
  const houseStr = String(c.housing_car || "");
  const isTizhi = Number(c.is_tizhi || 0) === 1;
  const hasHouse = Number(c.has_house || 0) === 1 || /有房|有住房|已购房/.test(houseStr);
  const hasCar = Number(c.has_car || 0) === 1 || /已买车|有车/.test(houseStr);

  if (isTizhi) {
    stabilityDim += 18;
    highlights.push("体制内/稳定岗");
  }
  if (/公务员|事业编|事业单位|教师|老师|讲师|教授|高校|医生|三甲|国企|国有企业|央企|银行|电网|烟草|研究院|研究所|科研|政府机构|法院|检察院/.test(occStr)) {
    stabilityDim += isTizhi ? 5 : 14;
  } else if (/上市公司|大厂|互联网大厂|外企|外资|500强|注册会计师|CPA|律师|算法|架构师|产品经理|工程师|研发|临床|医疗|证券|金融/.test(occStr)) {
    stabilityDim += 7;
  } else if (/自由职业|其他行业|待业|无业/.test(occStr)) {
    stabilityDim -= 5;
  }

  if (hasHouse) {
    stabilityDim += 12;
  } else if (/有能力购房/.test(houseStr)) {
    stabilityDim += 5;
  }
  if (hasCar) {
    stabilityDim += 6;
  }
  if (hasHouse && hasCar) highlights.push("有房有车");
  else if (hasHouse) highlights.push("已购房");

  const inc = c.income_annual_wan != null && Number.isFinite(Number(c.income_annual_wan)) ? Number(c.income_annual_wan) : null;
  if (inc != null && inc > 0) {
    if (inc >= 40) stabilityDim += 14;
    else if (inc >= 25) stabilityDim += 11;
    else if (inc >= 18) stabilityDim += 8;
    else if (inc >= 12) stabilityDim += 5;
    else if (inc >= 8) stabilityDim += 2;
    else stabilityDim -= 2;
    if (inc >= 25) highlights.push(`年薪约 ${inc}万`);
  }
  stabilityDim = clamp(Math.round(stabilityDim), 0, 100);

  // 7) 时效新鲜度维（基于 FRESHNESS_REF_DATE = 2026-12-01）
  const freshObj = computeFreshnessDim(c.published_at || risk.published_at);
  const freshnessDim = freshObj.score;
  if (freshObj.ageMonths != null) {
    if (freshObj.ageMonths <= 3) highlights.push("近3月新帖");
    else if (freshObj.ageMonths > 18) cautions.push(`发帖距今 ${Math.round(freshObj.ageMonths)} 个月，联系前建议确认单身状态`);
  } else {
    cautions.push("未标注发帖日期");
  }

  // 8) 真诚完整度维（有效自述长度、择偶清晰度、实名、T1、低风险、剔除空话模板）
  let sincerityDim = 42;
  const realVerified = Number(risk.real_verified ?? c.real_verified ?? 0) === 1;
  if (realVerified) {
    sincerityDim += 16;
    highlights.push("平台实名核验");
  } else {
    cautions.push("未见实名认证标");
  }

  if (risk.source_tier === "tier_1") {
    sincerityDim += 12;
  } else if (risk.source_tier === "tier_2") {
    sincerityDim += 3;
    cautions.push("T2 公开专栏整理源，需核实本人发帖");
  } else {
    sincerityDim -= 22;
    cautions.push("T3 商业争议源 · 已阻断外链防引流");
  }

  if (risk.level === "low") {
    sincerityDim += 10;
  } else if (risk.level === "medium") {
    sincerityDim -= 4;
  } else {
    sincerityDim -= 22;
    cautions.push("高风险预警，谨慎核验");
  }

  // 剔除常见模板空话，评估真实有效自述字数
  const cleanedIntro = introStr
    .replace(/现居[^，,。；;\n]+/g, "")
    .replace(/(?:白羊|金牛|双子|巨蟹|狮子|处女|天秤|天蝎|射手|魔羯|摩羯|水瓶|双鱼)座/g, "")
    .replace(/未注明|暂无|略|私聊|有意私信|非诚勿扰|看缘分|随缘|交个朋友/g, "")
    .replace(/[\s，,。；;、：:！!？?·\-~]+/g, "");
  const effIntroLen = cleanedIntro.length;

  if (/期望.{0,4}结婚|计划.{0,4}结婚|一年内结婚|两年内结婚|半年内结婚|奔着结婚|以结婚为目的|真诚找/.test(introStr)) {
    sincerityDim += 5;
  }
  if (effIntroLen >= 80) sincerityDim += 12;
  else if (effIntroLen >= 40) sincerityDim += 9;
  else if (effIntroLen >= 18) sincerityDim += 6;
  else if (effIntroLen >= 6) sincerityDim += 3;
  else sincerityDim -= 4;

  const cleanedReq = reqRawTrim.replace(/合眼缘|看感觉|随缘|聊得来|未注明|无特殊要求|[\s，,。；;、]+/g, "");
  if (cleanedReq.length >= 18) sincerityDim += 9;
  else if (cleanedReq.length >= 6) sincerityDim += 5;
  else if (reqRawTrim.length >= 2) sincerityDim += 1;

  // 核心资料完整度（最多 +5）
  let filledCore = 0;
  if (occStr && occStr !== "未注明" && occStr !== "其他行业") filledCore++;
  if (inc != null && inc > 0) filledCore++;
  if (houseStr && houseStr !== "未注明") filledCore++;
  if (hometown && hometown !== "未注明") filledCore++;
  sincerityDim += Math.round(filledCore * 1.25);

  const spamBlob = `${introStr} ${reqRawTrim} ${occStr}`;
  if (/加红娘|红娘牵线|门店核验|会员费|脱单套餐|杀猪盘|虚拟币|加密币|带单|稳赚不赔/i.test(spamBlob)) {
    sincerityDim -= 26;
    cautions.push("文本含引流/营销或高危话术，请高度警惕");
  }
  sincerityDim = clamp(Math.round(sincerityDim), 0, 100);

  const dims = {
    age: ageDim,
    height: heightDim,
    edu: eduDim,
    city: cityDim,
    reverse: reverseDim,
    stability: stabilityDim,
    freshness: freshnessDim,
    sincerity: sincerityDim,
  };

  // 归一化加权合成 base_score
  const weightSum = WEIGHT_KEYS.reduce((acc, k) => acc + w[k], 0);
  let rawBase =
    (w.w_age * dims.age +
      w.w_height * dims.height +
      w.w_edu * dims.edu +
      w.w_city * dims.city +
      w.w_reverse * dims.reverse +
      w.w_stability * dims.stability +
      w.w_freshness * dims.freshness +
      w.w_sincerity * dims.sincerity) /
    weightSum;

  // 婚况 / 有房偏好 / 关键词软修正
  const marital = String(c.marital_status || "未注明").trim();
  if (Number(p.pref_only_unmarried || 0) === 1 && marital && marital !== "未婚" && marital !== "未注明") {
    rawBase -= 10;
    cautions.push(`婚况为${marital}（您偏好未婚）`);
  }
  if (Number(p.pref_require_house || 0) === 1 && !hasHouse) {
    rawBase -= 6;
    cautions.push("未明确标注自有住房");
  }

  const prefKws = String(p.pref_keywords || "")
    .replace(/[，、\s]+/g, ",")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (prefKws.length > 0) {
    const kwBlob = `${occStr} ${introStr} ${c.tags || ""}`;
    const hits = prefKws.filter((k) => kwBlob.includes(k));
    if (hits.length > 0) {
      rawBase += Math.min(2.8, hits.length * 1.1);
      highlights.push(`命中偏好：${hits.slice(0, 2).join("/")}`);
    }
  }

  if (!evalRes.gender_compatible) {
    rawBase = Math.min(25, rawBase * 0.25);
  }
  if (linkBlocked) {
    rawBase = Math.min(48, rawBase - 20);
  }

  const base_score = round1(clamp(rawBase, 0, 100));

  // 眼缘星级与闪筛状态加权
  const rec = triageRecord || {};
  const eyeStarsRaw = Number(rec.eye_stars || 0);
  const hasValidEye = Number.isFinite(eyeStarsRaw) && eyeStarsRaw >= 1 && eyeStarsRaw <= 5;
  let eye_bonus = 0;
  if (w.blend_eye_stars && hasValidEye) {
    eye_bonus = EYE_STAR_BONUS_MAP[Math.round(eyeStarsRaw)] ?? 0;
    if (Math.round(eyeStarsRaw) >= 4) {
      highlights.unshift(`眼缘 ${Math.round(eyeStarsRaw)}★`);
    } else if (Math.round(eyeStarsRaw) <= 2) {
      cautions.unshift(`眼缘评分偏低(${Math.round(eyeStarsRaw)}★)`);
    }
  }

  const decision = String(rec.decision || "");
  const keepBonus = decision === "keep" ? 2 : 0;
  const custom_score = round1(clamp(base_score + eye_bonus + keepBonus, 0, 100));

  let auto_tier = "C";
  if (custom_score >= 86) auto_tier = "S";
  else if (custom_score >= 76) auto_tier = "A";
  else if (custom_score >= 64) auto_tier = "B";

  // 去重并限制亮点/留意条数
  const uniq = (arr, maxLen) => [...new Set(arr.filter(Boolean))].slice(0, maxLen);

  return {
    custom_score,
    base_score,
    eye_bonus,
    dims,
    highlights: uniq(highlights, 5),
    cautions: uniq(cautions, 4),
    auto_tier,
  };
}

/* ==================== 4. 批量权重重排 ==================== */
export function rankCandidatesWithCustomWeights(candidates, userProfile, weights, triageMap = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  const tMap = triageMap || {};

  const enriched = list.map((cand) => {
    const rec = tMap[cand?.fingerprint] || null;
    const _triageScore = scoreCandidateCustom(cand, userProfile, weights, rec);
    return { ...cand, _triageScore };
  });

  enriched.sort((a, b) => {
    const recA = tMap[a.fingerprint] || {};
    const recB = tMap[b.fingerprint] || {};
    const skipA = recA.decision === "skip" ? 1 : 0;
    const skipB = recB.decision === "skip" ? 1 : 0;
    if (skipA !== skipB) return skipA - skipB;

    const csDiff = b._triageScore.custom_score - a._triageScore.custom_score;
    if (Math.abs(csDiff) > 1e-6) return csDiff;

    const sinDiff = b._triageScore.dims.sincerity - a._triageScore.dims.sincerity;
    if (sinDiff !== 0) return sinDiff;

    const freshDiff = b._triageScore.dims.freshness - a._triageScore.dims.freshness;
    if (freshDiff !== 0) return freshDiff;

    const mutDiff = Number(b.match?.mutual_score || 0) - Number(a.match?.mutual_score || 0);
    if (Math.abs(mutDiff) > 1e-6) return mutDiff;

    const baseDiff = b._triageScore.base_score - a._triageScore.base_score;
    if (Math.abs(baseDiff) > 1e-6) return baseDiff;

    return String(a.fingerprint || "").localeCompare(String(b.fingerprint || ""));
  });

  return enriched;
}

/* ==================== 5. 漏斗转化统计 ==================== */
export function computeTriageFunnelStats(rankedCandidates, triageMap = {}) {
  const list = Array.isArray(rankedCandidates) ? rankedCandidates : [];
  const tMap = triageMap || {};
  const total = list.length;

  let keptCount = 0;
  let maybeCount = 0;
  let skippedCount = 0;
  let eyeRatedCount = 0;
  let eyeHighCount = 0;
  const activeScores = [];

  for (const c of list) {
    const rec = tMap[c?.fingerprint] || {};
    const dec = rec.decision;
    if (dec === "keep") keptCount++;
    else if (dec === "maybe") maybeCount++;
    else if (dec === "skip") skippedCount++;

    const stars = Number(rec.eye_stars || 0);
    if (Number.isFinite(stars) && stars >= 1 && stars <= 5) {
      eyeRatedCount++;
      if (stars >= 4) eyeHighCount++;
    }

    if (dec !== "skip") {
      const sc = Number(c?._triageScore?.custom_score);
      if (Number.isFinite(sc)) activeScores.push(sc);
    }
  }

  const triagedCount = keptCount + maybeCount + skippedCount;
  const pendingCount = Math.max(0, total - triagedCount);
  const top30 = Math.min(30, activeScores.length > 0 ? activeScores.length : total - skippedCount);

  const scoreSource = activeScores.length > 0
    ? activeScores
    : list.map((c) => Number(c?._triageScore?.custom_score)).filter(Number.isFinite);

  const avgScore = scoreSource.length > 0
    ? round1(scoreSource.reduce((acc, v) => acc + v, 0) / scoreSource.length)
    : 0;

  let scoreSpread = 0;
  if (scoreSource.length >= 2) {
    const top1 = scoreSource[0];
    const tailIdx = Math.min(29, scoreSource.length - 1);
    const top30Tail = scoreSource[tailIdx];
    scoreSpread = round1(Math.max(0, top1 - top30Tail));
  }

  return {
    total,
    top30,
    triagedCount,
    keptCount,
    maybeCount,
    skippedCount,
    pendingCount,
    eyeRatedCount,
    eyeHighCount,
    avgScore,
    scoreSpread,
  };
}

/* ==================== 6. AI 批量语义精筛 Prompt 构造器 ==================== */
function compressCandidateForPrompt(cand, rank, triageRec) {
  const ts = cand._triageScore || {};
  const risk = cand.risk || assessCandidateRisk(cand);
  const blocked = isCandidateLinkBlocked(cand, risk);
  const age = resolveCandidateAge(cand);
  const edu = sanitizeText(cand.education || EDU_LABELS[cand.edu_level] || "未注");
  const occ = sanitizeText(cand.occupation || "未注").slice(0, 18);
  const house = sanitizeText(cand.housing_car || "").replace(/未注明/, "").slice(0, 12);
  const inc = cand.income_annual_wan ? `${cand.income_annual_wan}w` : "";
  const intro = sanitizeText(cand.self_intro || "").slice(0, 38);
  const req = sanitizeText(cand.req_raw || "").slice(0, 28);
  const eyeStars = Number(triageRec?.eye_stars || 0);
  const eyeNote = sanitizeText(triageRec?.eye_note || "").slice(0, 20);
  const decisionLabel = triageRec?.decision === "keep" ? "心动" : triageRec?.decision === "maybe" ? "待定" : "待筛";

  const parts = [
    `#${rank}`,
    `fp=${cand.fingerprint}`,
    sanitizeText(cand.code_name || "嘉宾"),
    `${age != null ? age + "岁" : "龄未注"}/${cand.height_cm ? cand.height_cm + "cm" : "高未注"}/${edu}`,
    `${sanitizeText(cand.city || "未注")}`,
    occ,
    cand.is_tizhi === 1 ? "体制" : "",
    inc,
    house,
    sanitizeText(cand.marital_status || ""),
    `分${ts.custom_score ?? "-"}`,
    `[${decisionLabel}${eyeStars >= 1 ? `/眼缘${eyeStars}★` : ""}]`,
    eyeNote ? `眼缘注:${eyeNote}` : "",
    intro ? `述:${intro}` : "",
    req ? `求:${req}` : "",
    blocked ? "[T3商业源·已隔离]" : `${risk.source_tier === "tier_1" ? "T1" : "T2"}${risk.real_verified ? "实名" : ""}`,
  ].filter(Boolean);

  return {
    rank,
    fingerprint: String(cand.fingerprint || ""),
    code_name: sanitizeText(cand.code_name || ""),
    custom_score: ts.custom_score ?? null,
    auto_tier: ts.auto_tier || "B",
    decision: triageRec?.decision || "",
    eye_stars: eyeStars >= 1 && eyeStars <= 5 ? eyeStars : null,
    summary_line: parts.join(" | "),
  };
}

export function buildBatchShortlistPrompt(candidates, userProfile, weights, triageMap = {}, options = {}) {
  const maxCount = clamp(Number(options.maxCount || 30), 1, 80);
  const scopeLabel = sanitizeText(options.scopeLabel || "当前筛选池");
  const p = { ...DEFAULT_PROFILE, ...(userProfile || {}) };
  const w = normalizeWeights(weights);
  const tMap = triageMap || {};

  const list = Array.isArray(candidates) ? candidates : [];
  const scored = list.length > 0 && list[0]?._triageScore
    ? list
    : rankCandidatesWithCustomWeights(list, p, w, tMap);

  // 优先纳入心动对象，再按自定义权重补足，排除已跳过与 T3 商业站 URL
  const kept = scored.filter((c) => tMap[c.fingerprint]?.decision === "keep");
  const rest = scored.filter((c) => {
    const dec = tMap[c.fingerprint]?.decision;
    return dec !== "keep" && dec !== "skip";
  });
  const selected = [...kept, ...rest].slice(0, maxCount);

  const candidatesPayload = selected.map((c, idx) =>
    compressCandidateForPrompt(c, idx + 1, tMap[c.fingerprint] || null)
  );

  const myAge = CURRENT_YEAR - Number(p.my_birth_year || 1995);
  const userSummary = sanitizeText(
    `${p.my_gender === "F" ? "女" : "男"} / ${p.my_birth_year}年(${myAge}岁) / ${p.my_height_cm}cm / ${EDU_LABELS[p.my_edu_level] || "本科"} / 现居${p.my_city || "未注"} / 年薪${p.my_income_wan || "未注"}万 / ${p.my_has_house ? "有房" : "暂未购房"} / ${p.my_is_tizhi ? "体制内" : "市场化"} / ${p.my_marital || "未婚"}`
  );
  const prefSummary = sanitizeText(
    `寻${p.target_gender === "M" ? "男" : "女"}嘉宾，期望${p.pref_age_min}-${p.pref_age_max}岁(理想${w.ideal_age}岁)、${p.pref_height_min}-${p.pref_height_max}cm、${EDU_LABELS[p.pref_edu_min] || "不限"}及以上${p.pref_city ? `、同城${p.pref_city}` : ""}，偏好关键词：${p.pref_keywords || "无"}`
  );

  const weightSummary = `年龄${w.w_age} / 身高${w.w_height} / 学历${w.w_edu} / 城市${w.w_city} / 反向${w.w_reverse} / 稳定${w.w_stability} / 时效${w.w_freshness} / 真诚${w.w_sincerity}（融合眼缘星级:${w.blend_eye_stars ? "开" : "关"}）`;

  const lines = [
    `你是「寻缘雷达 MatchRadar V5.3」理性婚恋决策参谋，擅长在 200→15 极速筛人漏斗中，结合用户权重偏好与眼缘星级，从「${scopeLabel}」（共 ${candidatesPayload.length} 位精选候选）中提炼高信噪比的短名单决策报告。`,
    "",
    "【我的画像与权重偏好】",
    `- 我的基本盘：${userSummary}`,
    `- 择偶期望：${prefSummary}`,
    `- 当前动态权重：${weightSummary}`,
    "",
    "【脱敏候选精简摘要（严禁编造字段、严禁还原隐私联系方式或推荐商业婚恋站外链）】",
    ...candidatesPayload.map((item) => item.summary_line),
    "",
    "【输出要求】",
    "1. 请从上述候选中挑选：S 级强推（3–5 位）、A 级备选（4–8 位）、隐性避雷/需核实提醒（2–4 位）。",
    "2. 务必原样保留 `fingerprint` 与 `code_name`，尊重用户已打出的「心动/眼缘4–5★」信号，同时客观指出信息缺口、发帖时效、未实名或反向门槛风险。",
    "3. 破冰开场白须自然真诚、不油腻、贴合对方具体亮点，长度 50–90 字。",
    "4. 请严格只输出一个合法的 JSON 代码块（```json ... ```），不要输出多余解释文字：",
    "```json",
    "{",
    '  "action": "shortlist_report",',
    '  "executive_summary": "120-180字池子整体质量洞察与收敛建议",',
    '  "tiers": {',
    '    "s_tier": [',
    "      {",
    '        "fingerprint": "原样照抄输入中的fp",',
    '        "code_name": "原样照抄代号",',
    '        "rank": 1,',
    '        "ai_score": 92.5,',
    '        "persona_tag": "6-10字精准人设标签",',
    '        "why_top": "一句话强推理由（30-55字）",',
    '        "hidden_risk": "需核实点或潜在留意项（20-40字）",',
    '        "icebreaker": "得体不油腻的定制破冰开场白（50-90字）"',
    "      }",
    "    ],",
    '    "a_tier": [],',
    '    "watch_out": []',
    "  },",
    '  "contact_strategy": "分批建联顺序、首次语音/见面核验与反诈底线建议（3点以内）"',
    "}",
    "```",
  ];

  const prompt = lines.join("\n");
  const estimatedTokens = Math.ceil(prompt.length * 0.65);

  return {
    prompt,
    includedCount: candidatesPayload.length,
    estimatedTokens,
    candidatesPayload,
  };
}

/* ==================== 7. AI 短名单报告 JSON 健壮解析 ==================== */
function normalizeReportTierItem(raw, fallbackRank) {
  if (!raw || typeof raw !== "object") return null;
  const fp = String(raw.fingerprint || raw.fp || "").trim();
  const codeName = sanitizeText(raw.code_name || raw.name || fp || `候选#${fallbackRank}`);
  if (!fp && !codeName) return null;

  const scoreNum = Number(raw.ai_score ?? raw.score ?? raw.custom_score);
  const rankNum = Number(raw.rank);

  return {
    fingerprint: fp,
    code_name: codeName,
    rank: Number.isFinite(rankNum) && rankNum > 0 ? Math.round(rankNum) : fallbackRank,
    ai_score: Number.isFinite(scoreNum) ? round1(clamp(scoreNum, 0, 100)) : null,
    persona_tag: sanitizeText(raw.persona_tag || raw.tag || "潜力匹配"),
    why_top: sanitizeText(raw.why_top || raw.reason || raw.summary || ""),
    hidden_risk: sanitizeText(raw.hidden_risk || raw.risk || raw.caution || "建议先核实对方近期单身状态与真实工作背景"),
    icebreaker: sanitizeText(raw.icebreaker || raw.opening || ""),
  };
}

export function parseAiShortlistReport(rawText) {
  if (!rawText) return null;
  const parsed = typeof rawText === "object" ? rawText : extractJsonFromModelText(String(rawText));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;

  const tiersRaw = parsed.tiers && typeof parsed.tiers === "object" ? parsed.tiers : parsed;
  const rawS = Array.isArray(tiersRaw.s_tier) ? tiersRaw.s_tier : [];
  const rawA = Array.isArray(tiersRaw.a_tier) ? tiersRaw.a_tier : [];
  const rawW = Array.isArray(tiersRaw.watch_out) ? tiersRaw.watch_out : [];

  const hasValidAction = parsed.action === "shortlist_report";
  const hasAnyTier = rawS.length > 0 || rawA.length > 0 || rawW.length > 0;
  const hasSummary = typeof parsed.executive_summary === "string" && parsed.executive_summary.trim().length > 0;
  if (!hasValidAction && !hasAnyTier && !hasSummary) return null;

  const s_tier = rawS.map((item, i) => normalizeReportTierItem(item, i + 1)).filter(Boolean);
  const a_tier = rawA.map((item, i) => normalizeReportTierItem(item, s_tier.length + i + 1)).filter(Boolean);
  const watch_out = rawW.map((item, i) => normalizeReportTierItem(item, i + 1)).filter(Boolean);

  let contactStrategy = "";
  if (Array.isArray(parsed.contact_strategy)) {
    contactStrategy = parsed.contact_strategy.map((x) => sanitizeText(x)).filter(Boolean).join("\n");
  } else {
    contactStrategy = sanitizeText(parsed.contact_strategy || "");
  }

  return {
    action: "shortlist_report",
    source: "ai",
    generated_at: new Date().toISOString(),
    executive_summary: sanitizeText(parsed.executive_summary || "已基于从简Clarvy 模型完成短名单语义分诊。"),
    tiers: {
      s_tier,
      a_tier,
      watch_out,
    },
    contact_strategy:
      contactStrategy ||
      "1. 先按 S 级顺序核验原帖并完成眼缘打星；2. 优先对眼缘≥4★且近3月发帖对象发出破冰；3. 首次线下见面选择白天公共场所，切勿涉及转账或投资。",
  };
}

/* ==================== 8. 0 Token 本地智能短名单决策报告 ==================== */
function buildPersonaTag(cand, ts, triageRec) {
  const tags = [];
  const edu = cand.education || EDU_LABELS[cand.edu_level] || "";
  if (Number(triageRec?.eye_stars || 0) >= 4) tags.push("高眼缘");
  if (cand.edu_level >= 4) tags.push(edu);
  if (cand.is_tizhi === 1) tags.push("体制稳健");
  else if (/大厂|互联网|上市|外企|金融|研发|产品|律师|会计/.test(cand.occupation || "")) tags.push("职场成长");
  if (cand.has_house === 1 && cand.has_car === 1) tags.push("有房有车");
  else if (cand.has_house === 1) tags.push("本地有房");
  if (ts.dims?.age >= 90) tags.push("黄金适龄");
  if (ts.dims?.freshness >= 95 && tags.length < 3) tags.push("近期活跃");
  if (tags.length === 0) tags.push(cand.city ? `${cand.city}适龄` : "均衡候选");
  return sanitizeText(tags.slice(0, 3).join("·"));
}

function buildLocalIcebreaker(cand, userProfile) {
  const p = { ...DEFAULT_PROFILE, ...(userProfile || {}) };
  const myAge = CURRENT_YEAR - Number(p.my_birth_year || 1995);
  const myCity = sanitizeText(p.my_city || cand.city || "同城");
  const myEdu = EDU_LABELS[p.my_edu_level] || "本科";
  const occ = sanitizeText(cand.occupation || "").replace(/私营企业·|其他行业/g, "").trim();
  const intro = sanitizeText(cand.self_intro || "");
  const distMatch = intro.match(/现居([^，,。；;]+)/);
  const distHint = distMatch ? distMatch[1] : sanitizeText(cand.city || myCity);

  let hook = `看到你也在${distHint}发展`;
  if (occ && occ !== "未注明") {
    hook = `看到你在${distHint}从事${occ.slice(0, 12)}方向`;
  }
  if (/旅游|爬山|羽毛球|跑步|健身|猫|狗|读书|摄影|美食|电影/.test(intro)) {
    const hobby = intro.match(/旅游|爬山|羽毛球|跑步|健身|猫|狗|读书|摄影|美食|电影/)[0];
    hook += `，也挺喜欢${hobby}`;
  } else if (/一年内结婚|两年内结婚|半年内结婚/.test(intro)) {
    hook += "，择偶节奏清晰务实";
  }

  return sanitizeText(
    `你好呀，我是${myCity}的${p.my_birth_year || 1995}年${p.my_gender === "F" ? "女生" : "男生"}（${myAge}岁/${p.my_height_cm || 176}cm/${myEdu}），${hook}，觉得彼此条件和生活圈挺契合。方便的话可以简单聊聊近况，看有没有眼缘认识一下？`
  );
}

function buildLocalTierEntry(cand, rank, userProfile, triageRec, mode = "s") {
  const ts = cand._triageScore || scoreCandidateCustom(cand, userProfile, DEFAULT_TRIAGE_WEIGHTS, triageRec);
  const risk = cand.risk || assessCandidateRisk(cand);
  const blocked = isCandidateLinkBlocked(cand, risk);
  const eyeStars = Number(triageRec?.eye_stars || 0);
  const eyeNote = sanitizeText(triageRec?.eye_note || "");

  const topReasons = [];
  if (triageRec?.decision === "keep") topReasons.push("已入围你的闪筛心动清单");
  if (eyeStars >= 4) topReasons.push(`眼缘评价 ${eyeStars}★${eyeNote ? `（${eyeNote}）` : ""}`);
  if (ts.highlights.length > 0) topReasons.push(ts.highlights.slice(0, 3).join("、"));
  topReasons.push(`自定义综合分 ${ts.custom_score}（基础 ${ts.base_score}）`);

  let hiddenRisk = ts.cautions.length > 0
    ? ts.cautions.slice(0, 2).join("；")
    : "";
  if (blocked) {
    hiddenRisk = "商业争议源（T3）已阻断外链，谨防红娘高价推销或虚构资料";
  } else if (!hiddenRisk) {
    hiddenRisk = String(cand.req_raw || "").trim().length < 4
      ? "原帖未写明详细择偶要求，建联初期建议自然确认双方核心底线"
      : "基础资料较完整，首次接触仍建议交叉核验工作与当前单身状态";
  }

  const whyTop = mode === "watch"
    ? sanitizeText(`基础分 ${ts.base_score}，但存在需提前核实项：${hiddenRisk}`)
    : sanitizeText(topReasons.join("；"));

  return {
    fingerprint: String(cand.fingerprint || ""),
    code_name: sanitizeText(cand.code_name || `候选#${rank}`),
    rank,
    ai_score: ts.custom_score,
    persona_tag: buildPersonaTag(cand, ts, triageRec),
    why_top: whyTop,
    hidden_risk: sanitizeText(hiddenRisk),
    icebreaker: blocked
      ? "【安全提醒】商业争议源已阻断跳转与建联建议，优先选择 T1 本土社区实名对象。"
      : buildLocalIcebreaker(cand, userProfile),
  };
}

export function buildLocalShortlistReport(rankedCandidates, userProfile, weights, triageMap = {}, options = {}) {
  const p = { ...DEFAULT_PROFILE, ...(userProfile || {}) };
  const w = normalizeWeights(weights);
  const tMap = triageMap || {};
  const scopeLabel = sanitizeText(options.scopeLabel || "当前筛选池");

  const list = Array.isArray(rankedCandidates) ? rankedCandidates : [];
  const scored = list.length > 0 && list[0]?._triageScore
    ? list
    : rankCandidatesWithCustomWeights(list, p, w, tMap);

  const funnel = computeTriageFunnelStats(scored, tMap);

  const nonSkipped = scored.filter((c) => tMap[c.fingerprint]?.decision !== "skip");
  const kept = nonSkipped.filter((c) => tMap[c.fingerprint]?.decision === "keep");
  const safePool = nonSkipped.filter((c) => {
    const r = c.risk || assessCandidateRisk(c);
    return !isCandidateLinkBlocked(c, r) && r.level !== "high";
  });

  // 选出 S 级强推（优先心动 + 高分安全对象，3-5 人）
  const sCandidates = [];
  const seen = new Set();
  for (const c of kept) {
    const r = c.risk || assessCandidateRisk(c);
    if (isCandidateLinkBlocked(c, r) || r.level === "high") continue;
    if (sCandidates.length < 5) {
      sCandidates.push(c);
      seen.add(c.fingerprint);
    }
  }
  for (const c of safePool) {
    if (sCandidates.length >= 5) break;
    if (seen.has(c.fingerprint)) continue;
    const rec = tMap[c.fingerprint] || {};
    if (c._triageScore.custom_score >= 82 || Number(rec.eye_stars || 0) >= 4 || sCandidates.length < 3) {
      sCandidates.push(c);
      seen.add(c.fingerprint);
    }
  }

  // 选出 A 级备选（接下来 5-8 位稳健安全对象）
  const aCandidates = [];
  for (const c of safePool) {
    if (aCandidates.length >= 7) break;
    if (seen.has(c.fingerprint)) continue;
    aCandidates.push(c);
    seen.add(c.fingerprint);
  }

  // 选出隐性避雷 / 需重点核实对象（从前 50 名内捞出高风险、低眼缘、反向冲突、陈旧帖或未实名缺项者）
  const watchCandidates = [];
  const watchSeen = new Set();
  for (const c of nonSkipped.slice(0, 60)) {
    if (watchCandidates.length >= 5) break;
    if (watchSeen.has(c.fingerprint)) continue;
    const r = c.risk || assessCandidateRisk(c);
    const rec = tMap[c.fingerprint] || {};
    const blocked = isCandidateLinkBlocked(c, r);
    const lowEye = Number(rec.eye_stars || 0) >= 1 && Number(rec.eye_stars || 0) <= 2;
    const hasWarn = c._triageScore.cautions.length >= 2 || r.level === "high" || blocked || lowEye || c._triageScore.dims.freshness <= 55;
    if (hasWarn && !sCandidates.some((s) => s.fingerprint === c.fingerprint)) {
      watchCandidates.push(c);
      watchSeen.add(c.fingerprint);
    }
  }

  const s_tier = sCandidates.map((c, i) => buildLocalTierEntry(c, i + 1, p, tMap[c.fingerprint], "s"));
  const a_tier = aCandidates.map((c, i) => buildLocalTierEntry(c, s_tier.length + i + 1, p, tMap[c.fingerprint], "a"));
  const watch_out = watchCandidates.map((c, i) => buildLocalTierEntry(c, i + 1, p, tMap[c.fingerprint], "watch"));

  // Top 20 完整脱敏摘要（优先心动，其次高分非跳过）
  const topOrder = [
    ...kept,
    ...nonSkipped.filter((c) => !kept.some((k) => k.fingerprint === c.fingerprint)),
  ].slice(0, 20);

  const topList = topOrder.map((c, idx) => {
    const ts = c._triageScore;
    const risk = c.risk || assessCandidateRisk(c);
    const rec = tMap[c.fingerprint] || {};
    const blocked = isCandidateLinkBlocked(c, risk);
    return {
      rank: idx + 1,
      fingerprint: String(c.fingerprint || ""),
      code_name: sanitizeText(c.code_name || `候选#${idx + 1}`),
      age: resolveCandidateAge(c),
      birth_year: c.birth_year ?? null,
      height_cm: c.height_cm ?? null,
      education: sanitizeText(c.education || EDU_LABELS[c.edu_level] || "未注明"),
      city: sanitizeText(c.city || "未注明"),
      occupation: sanitizeText(c.occupation || "未注明"),
      income_text: sanitizeText(c.income_text || "未注明"),
      housing_car: sanitizeText(c.housing_car || "未注明"),
      marital_status: sanitizeText(c.marital_status || "未注明"),
      custom_score: ts.custom_score,
      base_score: ts.base_score,
      eye_bonus: ts.eye_bonus,
      auto_tier: ts.auto_tier,
      dims: ts.dims,
      highlights: ts.highlights,
      cautions: ts.cautions,
      decision: rec.decision || "",
      eye_stars: Number(rec.eye_stars || 0) >= 1 ? Math.round(Number(rec.eye_stars)) : null,
      eye_note: sanitizeText(rec.eye_note || ""),
      checked_source_at: rec.checked_source_at || null,
      source_tier: risk.source_tier,
      source_platform: getSafeSourcePlatform(c, risk),
      source_url: getSafeSourceUrl(c, risk),
      link_blocked: blocked,
      risk_level: risk.level,
      real_verified: risk.real_verified,
      published_at: risk.published_at || c.published_at || null,
    };
  });

  // 宏观洞察 executive_summary
  const top30Slice = nonSkipped.slice(0, 30);
  const t1Count = top30Slice.filter((c) => (c.risk?.source_tier || c.source_tier) === "tier_1").length;
  const verCount = top30Slice.filter((c) => Number(c.risk?.real_verified ?? c.real_verified ?? 0) === 1).length;
  const masterPlus = top30Slice.filter((c) => Number(c.edu_level || 0) >= 4).length;
  const dimLabelMap = {
    w_age: "黄金年龄",
    w_height: "身高比例",
    w_edu: "学历背景",
    w_city: "同城扎根",
    w_reverse: "反向匹配",
    w_stability: "体制稳健",
    w_freshness: "近期活跃",
    w_sincerity: "真诚实名",
  };
  const topWeightDims = [...WEIGHT_KEYS]
    .sort((a, b) => w[b] - w[a])
    .slice(0, 2)
    .map((k) => dimLabelMap[k]);

  const executive_summary = sanitizeText(
    `在「${scopeLabel}」共 ${funnel.total} 位候选中，当前权重侧重「${topWeightDims.join(" + ")}」（理想年龄 ${w.ideal_age}岁），Top 1–30 有效拉开 ${funnel.scoreSpread} 分梯度（均值 ${funnel.avgScore} 分）。Top ${top30Slice.length} 池中 T1 原生社区占 ${top30Slice.length ? Math.round((t1Count / top30Slice.length) * 100) : 0}%、平台实名 ${top30Slice.length ? Math.round((verCount / top30Slice.length) * 100) : 0}%、硕博 ${masterPlus} 位；已完成闪筛 ${funnel.triagedCount} 人（心动 ${funnel.keptCount} 人、眼缘≥4★ ${funnel.eyeHighCount} 人），为你锁定 ${s_tier.length} 位 S 级首选与 ${a_tier.length} 位 A 级稳健备选。`
  );

  const contact_strategy = [
    `1. 分批推进：优先对 S 级 ${s_tier.length} 位依次点开合规原帖核验眼缘并打星，每批同步接触 2–3 位，避免精力分散。`,
    `2. 核验重点：对未写择偶门槛或未实名对象，前两轮聊天自然确认单身状态、所在区县与婚恋时间表；对发帖超 1 年对象先礼貌询问近期是否仍在择偶。`,
    `3. 反诈底线：本站已自动阻断 T3 商业争议婚恋站外链；凡引导下载小众理财/投资/虚拟币 App 或涉及借款转账均属诈骗，首次线下见面务必选择白天人多的公共场所。`,
  ].join("\n");

  return {
    action: "shortlist_report",
    source: "local",
    generated_at: new Date().toISOString(),
    scope_label: scopeLabel,
    executive_summary,
    funnel,
    tiers: {
      s_tier,
      a_tier,
      watch_out,
    },
    contact_strategy,
    topList,
  };
}

/* ==================== 9. Markdown 决策报告导出 ==================== */
function renderStarsText(stars) {
  const n = Number(stars || 0);
  if (!Number.isFinite(n) || n < 1 || n > 5) return "未评";
  const k = Math.round(n);
  return `${"★".repeat(k)}${"☆".repeat(5 - k)} (${k}★)`;
}

function decisionCn(dec) {
  if (dec === "keep") return "♥ 心动";
  if (dec === "maybe") return "⏳ 待定";
  if (dec === "skip") return "跳过";
  return "待筛";
}

function buildLookupAndTopList(reportData, rankedCandidates, triageMap) {
  const list = Array.isArray(rankedCandidates) ? rankedCandidates : [];
  const tMap = triageMap || {};
  const byFp = new Map();
  for (const c of list) {
    if (c?.fingerprint) byFp.set(c.fingerprint, c);
  }

  let topList = Array.isArray(reportData?.topList) && reportData.topList.length > 0
    ? reportData.topList
    : list
        .filter((c) => tMap[c.fingerprint]?.decision !== "skip")
        .slice(0, 15)
        .map((c, idx) => {
          const ts = c._triageScore || {};
          const risk = c.risk || assessCandidateRisk(c);
          const rec = tMap[c.fingerprint] || {};
          const blocked = isCandidateLinkBlocked(c, risk);
          return {
            rank: idx + 1,
            fingerprint: String(c.fingerprint || ""),
            code_name: sanitizeText(c.code_name || `候选#${idx + 1}`),
            age: resolveCandidateAge(c),
            height_cm: c.height_cm ?? null,
            education: sanitizeText(c.education || EDU_LABELS[c.edu_level] || "未注明"),
            city: sanitizeText(c.city || "未注明"),
            occupation: sanitizeText(c.occupation || "未注明"),
            custom_score: ts.custom_score ?? null,
            base_score: ts.base_score ?? null,
            auto_tier: ts.auto_tier || "B",
            dims: ts.dims || null,
            decision: rec.decision || "",
            eye_stars: Number(rec.eye_stars || 0) >= 1 ? Math.round(Number(rec.eye_stars)) : null,
            eye_note: sanitizeText(rec.eye_note || ""),
            source_tier: risk.source_tier,
            source_platform: getSafeSourcePlatform(c, risk),
            source_url: getSafeSourceUrl(c, risk),
            link_blocked: blocked,
            real_verified: risk.real_verified,
            published_at: risk.published_at || c.published_at || null,
          };
        });

  return { byFp, topList };
}

export function renderShortlistMarkdown(reportData, rankedCandidates, triageMap = {}, options = {}) {
  const report = reportData && typeof reportData === "object"
    ? reportData
    : buildLocalShortlistReport(rankedCandidates, options.userProfile, options.weights, triageMap, options);
  const tMap = triageMap || {};
  const funnel = report.funnel || computeTriageFunnelStats(rankedCandidates || [], tMap);
  const { byFp, topList } = buildLookupAndTopList(report, rankedCandidates, tMap);

  const dateStr = String(options.dateStr || FRESHNESS_REF_DATE);
  const scopeLabel = sanitizeText(options.scopeLabel || report.scope_label || "当前筛选池");
  const sourceLabel = report.source === "ai" ? "从简Clarvy 模型深度语义报告" : "本地 0 Token 智能决策报告";

  const lines = [
    `# 寻缘雷达 200→15 筛人决策报告`,
    "",
    `> 生成日期：${dateStr} ｜ 范围：${scopeLabel} ｜ 引擎：${sourceLabel}`,
    "",
    "## 一、筛人漏斗概览",
    "",
    `- **原始检索池**：${funnel.total} 人 → **高分段 Top 30**：${funnel.top30} 人（Top 1–30 分差 **${funnel.scoreSpread} 分**，均分 ${funnel.avgScore}）`,
    `- **闪筛进度**：已处理 ${funnel.triagedCount} 人（♥ 心动 ${funnel.keptCount} ｜ ⏳ 待定 ${funnel.maybeCount} ｜ 跳过 ${funnel.skippedCount} ｜ 待筛 ${funnel.pendingCount}）`,
    `- **眼缘核验**：已打星 ${funnel.eyeRatedCount} 人，其中 4–5★ 高眼缘 **${funnel.eyeHighCount} 人**`,
    "",
    "## 二、池子核心洞察",
    "",
    sanitizeText(report.executive_summary || ""),
    "",
  ];

  const renderTierSection = (title, items) => {
    lines.push(`## ${title}`, "");
    if (!items || items.length === 0) {
      lines.push("（当前分档暂无对象）", "");
      return;
    }
    for (const item of items) {
      const cand = byFp.get(item.fingerprint);
      const rec = tMap[item.fingerprint] || {};
      const risk = cand ? (cand.risk || assessCandidateRisk(cand)) : null;
      const { policy, absHref } = cand ? getSafeSourcePolicy(cand, risk) : { policy: null, absHref: "" };
      const badgeText = policy?.badges?.length ? `（${policy.badges.map((b) => b.label).join(" · ")}）` : "";
      const ctaLabel = policy?.customCta ? policy.ctaText.replace(/\s*↗$/, "") : "查看原帖核验眼缘";
      const linkMd = policy?.blocked
        ? (policy.blockedType === "offline_403" ? "原站已屏蔽/停服（403）" : "商业争议源·已阻断外链")
        : absHref
          ? `[${ctaLabel}](${absHref})${badgeText}`
          : "无外链";

      lines.push(`### ${item.rank}. ${sanitizeText(item.code_name)} · \`${sanitizeText(item.persona_tag)}\`（${item.ai_score ?? "-"} 分）`);
      lines.push(`- **状态 / 眼缘**：${decisionCn(rec.decision)} ｜ ${renderStarsText(rec.eye_stars)}${rec.eye_note ? ` · 备注：${sanitizeText(rec.eye_note)}` : ""}`);
      lines.push(`- **原帖直达**：${linkMd}`);
      if (item.why_top) lines.push(`- **核心理由**：${sanitizeText(item.why_top)}`);
      if (item.hidden_risk) lines.push(`- **留意 / 核实**：${sanitizeText(item.hidden_risk)}`);
      if (item.icebreaker) lines.push(`- **破冰开场白**：> ${sanitizeText(item.icebreaker)}`);
      lines.push("");
    }
  };

  renderTierSection("三、S 级强推短名单", report.tiers?.s_tier || []);
  renderTierSection("四、A 级稳健备选", report.tiers?.a_tier || []);
  renderTierSection("五、隐性避雷与重点核实", report.tiers?.watch_out || []);

  // Top 15/20 速览表
  lines.push("## 六、Top 精英短名单速览表", "");
  lines.push("| 排名 | 代号 | 综合分 | 基本画像 | 眼缘星级 | 闪筛 | 原帖核验 |");
  lines.push("| :---: | :--- | :---: | :--- | :---: | :---: | :--- |");
  for (const row of topList.slice(0, 20)) {
    const profileBrief = sanitizeText(
      `${row.age != null ? row.age + "岁" : "龄未注"} / ${row.height_cm ? row.height_cm + "cm" : "高未注"} / ${row.education} / ${row.city} / ${String(row.occupation || "").slice(0, 14)}`
    ).replace(/\|/g, "／");
    const cand = byFp.get(row.fingerprint) || row;
    const risk = cand.risk || assessCandidateRisk(cand);
    const { policy, absHref } = getSafeSourcePolicy(cand, risk);
    const badgeText = policy.badges?.length ? `（${policy.badges[0].label}）` : "";
    const linkCell = policy.blocked
      ? (policy.blockedType === "offline_403" ? "原站已停服(403)" : "商业争议源·已阻断外链")
      : absHref
        ? `[查看原帖](${absHref})${badgeText}`
        : "暂无外链";
    lines.push(
      `| #${row.rank} | ${sanitizeText(row.code_name).replace(/\|/g, "／")} | **${row.custom_score ?? "-"}** (${row.auto_tier}) | ${profileBrief} | ${renderStarsText(row.eye_stars)} | ${decisionCn(row.decision)} | ${linkCell} |`
    );
  }
  lines.push("");

  lines.push("## 七、建联节奏与反诈安全底线", "");
  lines.push(sanitizeText(report.contact_strategy || ""), "");
  lines.push("> **合规与反诈声明**：本报告已执行 100% 隐私联系方式脱敏，并彻底阻断珍爱网/世纪佳缘/百合网等商业争议源外链。切勿轻信任何投资、理财、加密币或借款请求，首次线下见面请选择白天人多的公共场所。");

  return lines.join("\n");
}

/* ==================== 10. 独立单页暖调编辑感 HTML 报告导出 ==================== */
function renderDimsBarsHtml(dims) {
  if (!dims) return "";
  const items = [
    ["年龄", dims.age, "#C85A32"],
    ["身高", dims.height, "#D97706"],
    ["学历", dims.edu, "#2B7A5B"],
    ["城市", dims.city, "#0F766E"],
    ["反向", dims.reverse, "#3B82F6"],
    ["真诚", dims.sincerity, "#7C3AED"],
  ];
  return `<div class="dims-grid">${items
    .map(
      ([label, val, color]) => `<div class="dim-item">
        <div class="dim-head"><span>${escapeHtml(label)}</span><b>${Number.isFinite(val) ? val : "-"}</b></div>
        <div class="dim-track"><div class="dim-fill" style="width:${clamp(Number(val) || 0, 0, 100)}%;background:${color};"></div></div>
      </div>`
    )
    .join("")}</div>`;
}

function renderStarsHtml(stars) {
  const n = Number(stars || 0);
  if (!Number.isFinite(n) || n < 1 || n > 5) {
    return `<span class="stars-muted">未评眼缘</span>`;
  }
  const k = Math.round(n);
  return `<span class="stars-on" aria-label="眼缘 ${k} 星">${"★".repeat(k)}</span><span class="stars-off">${"★".repeat(5 - k)}</span> <small>${k}★</small>`;
}

export function renderShortlistStandaloneHtml(reportData, rankedCandidates, triageMap = {}, options = {}) {
  const report = reportData && typeof reportData === "object"
    ? reportData
    : buildLocalShortlistReport(rankedCandidates, options.userProfile, options.weights, triageMap, options);
  const tMap = triageMap || {};
  const funnel = report.funnel || computeTriageFunnelStats(rankedCandidates || [], tMap);
  const { byFp, topList } = buildLookupAndTopList(report, rankedCandidates, tMap);

  const dateStr = sanitizeText(options.dateStr || FRESHNESS_REF_DATE);
  const scopeLabel = sanitizeText(options.scopeLabel || report.scope_label || "当前筛选池");
  const sourceLabel = report.source === "ai" ? "从简Clarvy 模型深度语义报告" : "本地 0 Token 智能决策报告";

  const renderTierCardsHtml = (items, tone) => {
    if (!items || items.length === 0) {
      return `<p class="empty-note">当前分档暂无对象。</p>`;
    }
    return items
      .map((item) => {
        const cand = byFp.get(item.fingerprint);
        const rec = tMap[item.fingerprint] || {};
        const risk = cand ? (cand.risk || assessCandidateRisk(cand)) : null;
        const { policy, absHref } = cand ? getSafeSourcePolicy(cand, risk) : { policy: null, absHref: "" };
        const dims = cand?._triageScore?.dims || null;
        const age = cand ? resolveCandidateAge(cand) : null;
        const metaLine = cand
          ? `${age != null ? age + "岁" : "龄未注"} · ${cand.height_cm ? cand.height_cm + "cm" : "高未注"} · ${sanitizeText(cand.education || EDU_LABELS[cand.edu_level] || "未注")} · ${sanitizeText(cand.city || "未注")} · ${sanitizeText(cand.occupation || "未注")}`
          : "";

        const ctaText = policy?.customCta ? policy.ctaText : "查看原帖核验眼缘 ↗";
        const badgesHtml = policy && !policy.blocked ? renderSourceBadgesHtml(policy, { compact: false }) : "";
        const actionLinkHtml = policy?.blocked
          ? `<span class="badge-blocked">${policy.blockedType === "offline_403" ? "原站已停服(403)" : "商业争议源·已阻断外链"}</span>`
          : absHref
            ? `<a class="btn-source" href="${escapeHtml(absHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(ctaText)}</a>${badgesHtml ? ` ${badgesHtml}` : ""}`
            : `<span class="badge-muted">暂无外链</span>`;

        return `<article class="tier-card tone-${tone}">
          <div class="card-top">
            <div>
              <span class="rank-pill">#${escapeHtml(item.rank)}</span>
              <strong class="cand-name">${escapeHtml(sanitizeText(item.code_name))}</strong>
              <span class="persona-pill">${escapeHtml(sanitizeText(item.persona_tag))}</span>
            </div>
            <div class="score-pill">${escapeHtml(item.ai_score ?? "-")} <small>分</small></div>
          </div>
          ${metaLine ? `<div class="cand-meta">${escapeHtml(metaLine)}</div>` : ""}
          <div class="card-subbar">
            <span>状态：<b>${escapeHtml(decisionCn(rec.decision))}</b></span>
            <span>眼缘：${renderStarsHtml(rec.eye_stars)}${rec.eye_note ? ` <em>「${escapeHtml(sanitizeText(rec.eye_note))}」</em>` : ""}</span>
            <span>${actionLinkHtml}</span>
          </div>
          ${dims ? renderDimsBarsHtml(dims) : ""}
          ${item.why_top ? `<p class="card-line"><b>核心理由：</b>${escapeHtml(sanitizeText(item.why_top))}</p>` : ""}
          ${item.hidden_risk ? `<p class="card-line risk-line"><b>留意核实：</b>${escapeHtml(sanitizeText(item.hidden_risk))}</p>` : ""}
          ${item.icebreaker ? `<blockquote class="icebreaker"><span>破冰参考：</span>${escapeHtml(sanitizeText(item.icebreaker))}</blockquote>` : ""}
        </article>`;
      })
      .join("\n");
  };

  const tableRowsHtml = topList
    .slice(0, 20)
    .map((row) => {
      const cand = byFp.get(row.fingerprint) || row;
      const risk = cand.risk || assessCandidateRisk(cand);
      const { policy, absHref } = getSafeSourcePolicy(cand, risk);
      const compactBadge = !policy.blocked ? renderSourceBadgesHtml(policy, { compact: true }) : "";
      const linkHtml = policy.blocked
        ? `<span class="badge-blocked">${policy.blockedType === "offline_403" ? "原站停服(403)" : "商业争议源·已阻断外链"}</span>`
        : absHref
          ? `<a class="tbl-link" href="${escapeHtml(absHref)}" target="_blank" rel="noopener noreferrer">原帖 ↗</a>${compactBadge ? ` ${compactBadge}` : ""}`
          : `<span class="badge-muted">—</span>`;
      const profileBrief = `${row.age != null ? row.age + "岁" : "龄未注"} · ${row.height_cm ? row.height_cm + "cm" : "高未注"} · ${sanitizeText(row.education)} · ${sanitizeText(row.city)} · ${sanitizeText(row.occupation)}`;
      return `<tr>
        <td class="num">#${escapeHtml(row.rank)}</td>
        <td><b>${escapeHtml(sanitizeText(row.code_name))}</b></td>
        <td class="num"><span class="tier-dot tier-${escapeHtml(String(row.auto_tier || "B").toLowerCase())}">${escapeHtml(row.auto_tier)}</span> <b>${escapeHtml(row.custom_score ?? "-")}</b></td>
        <td>${escapeHtml(profileBrief)}</td>
        <td class="nowrap">${renderStarsHtml(row.eye_stars)}</td>
        <td class="nowrap">${escapeHtml(decisionCn(row.decision))}</td>
        <td class="nowrap">${linkHtml}</td>
      </tr>`;
    })
    .join("\n");

  const strategyHtml = sanitizeText(report.contact_strategy || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("\n");

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>寻缘雷达 200→15 筛人决策报告 · ${escapeHtml(dateStr)}</title>
  <style>
    :root {
      --bg: #FAF6F0;
      --paper: #FFFFFF;
      --ink: #1F1D1A;
      --muted: #6B655D;
      --line: #E7DFD3;
      --accent: #C85A32;
      --jade: #2B7A5B;
      --amber: #B45309;
      --crimson: #B91C1C;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--ink);
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }
    .wrap {
      max-width: 980px;
      margin: 0 auto;
      padding: 28px 20px 56px;
    }
    .hero {
      background: linear-gradient(135deg, #FFFDF9 0%, #F5ECE0 100%);
      border: 1px solid var(--line);
      border-radius: 18px;
      padding: 24px 26px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      flex-wrap: wrap;
    }
    .eyebrow {
      font-size: 12px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--accent);
      font-weight: 700;
      margin-bottom: 6px;
    }
    h1 {
      margin: 0 0 8px;
      font-family: "Songti SC", "Noto Serif SC", Georgia, serif;
      font-size: 26px;
      line-height: 1.25;
      color: var(--ink);
    }
    .meta {
      font-size: 13px;
      color: var(--muted);
    }
    .btn-print {
      border: 1px solid var(--accent);
      background: var(--accent);
      color: #fff;
      border-radius: 999px;
      padding: 9px 18px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-print:hover { opacity: 0.92; }
    .funnel-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 12px;
      margin: 20px 0;
    }
    .kpi {
      background: var(--paper);
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 14px 16px;
    }
    .kpi-label { font-size: 12px; color: var(--muted); }
    .kpi-val { font-size: 24px; font-weight: 800; color: var(--ink); margin: 2px 0; }
    .kpi-sub { font-size: 12px; color: var(--accent); }
    .summary-box {
      background: var(--paper);
      border-left: 4px solid var(--accent);
      border-top: 1px solid var(--line);
      border-right: 1px solid var(--line);
      border-bottom: 1px solid var(--line);
      border-radius: 12px;
      padding: 16px 20px;
      margin-bottom: 24px;
      font-size: 15px;
    }
    h2 {
      font-family: "Songti SC", "Noto Serif SC", Georgia, serif;
      font-size: 20px;
      margin: 28px 0 12px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--line);
    }
    .tier-card {
      background: var(--paper);
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 16px 18px;
      margin-bottom: 14px;
      break-inside: avoid;
    }
    .tier-card.tone-s { border-left: 4px solid var(--jade); }
    .tier-card.tone-a { border-left: 4px solid var(--amber); }
    .tier-card.tone-w { border-left: 4px solid var(--crimson); }
    .card-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .rank-pill {
      display: inline-block;
      background: #F3ECE1;
      color: var(--ink);
      font-weight: 700;
      font-size: 12px;
      padding: 2px 8px;
      border-radius: 999px;
      margin-right: 6px;
    }
    .cand-name { font-size: 16px; margin-right: 8px; }
    .persona-pill {
      display: inline-block;
      font-size: 12px;
      padding: 2px 9px;
      border-radius: 999px;
      background: #F6EFE6;
      color: var(--accent);
      font-weight: 600;
    }
    .score-pill {
      font-size: 20px;
      font-weight: 800;
      color: var(--accent);
    }
    .score-pill small { font-size: 12px; font-weight: 500; color: var(--muted); }
    .cand-meta {
      font-size: 13px;
      color: var(--muted);
      margin-top: 4px;
    }
    .card-subbar {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      align-items: center;
      margin: 10px 0;
      font-size: 13px;
    }
    .dims-grid {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 8px;
      margin: 10px 0 12px;
    }
    .dim-head {
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      color: var(--muted);
      margin-bottom: 3px;
    }
    .dim-track {
      height: 6px;
      background: #EFE8DD;
      border-radius: 999px;
      overflow: hidden;
    }
    .dim-fill { height: 100%; border-radius: 999px; }
    .card-line { margin: 6px 0; font-size: 14px; }
    .risk-line { color: #8A3B12; }
    .icebreaker {
      margin: 10px 0 0;
      padding: 10px 14px;
      background: #FAF5EE;
      border-radius: 10px;
      font-size: 13.5px;
      color: #362F28;
    }
    .icebreaker span { font-weight: 700; color: var(--accent); }
    .stars-on { color: #D97706; letter-spacing: 1px; }
    .stars-off { color: #DDD4C8; letter-spacing: 1px; }
    .stars-muted { color: var(--muted); font-size: 12px; }
    .btn-source, .tbl-link {
      color: var(--jade);
      text-decoration: none;
      font-weight: 600;
      font-size: 13px;
    }
    .btn-source:hover, .tbl-link:hover { text-decoration: underline; }
    .badge-blocked {
      display: inline-block;
      background: #FEE2E2;
      color: var(--crimson);
      font-size: 12px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 6px;
    }
    .badge-muted { color: var(--muted); font-size: 12px; }
    .src-hint-pill {
      display: inline-block;
      font-size: 11px;
      font-weight: 600;
      padding: 1px 6px;
      border-radius: 999px;
      border: 1px solid #CBD5E1;
      background: #F1F5F9;
      color: #475569;
      vertical-align: middle;
      margin-left: 4px;
    }
    .src-hint-pill.src-hint-supei-relay,
    .src-hint-pill.src-hint-share-route { background: #ECFDF5; border-color: #A7F3D0; color: #1F6E58; }
    .src-hint-pill.src-hint-list-page { background: #EFF6FF; border-color: #BFDBFE; color: #2B4C7E; }
    .src-hint-pill.src-hint-http-only,
    .src-hint-pill.src-hint-rate-limit,
    .src-hint-pill.src-hint-captcha,
    .src-hint-pill.src-hint-login-wall { background: #FEF8EC; border-color: #FDE68A; color: #B45309; }
    .src-hint-pill.src-hint-blocked { background: #FEE2E2; border-color: #FECACA; color: #B91C1C; }
    .table-wrap {
      overflow-x: auto;
      background: var(--paper);
      border: 1px solid var(--line);
      border-radius: 14px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    th, td {
      padding: 10px 12px;
      border-bottom: 1px solid #F0E9DF;
      text-align: left;
      vertical-align: middle;
    }
    th { background: #FBF7F1; color: var(--muted); font-weight: 700; }
    tr:last-child td { border-bottom: none; }
    .num { text-align: center; white-space: nowrap; }
    .nowrap { white-space: nowrap; }
    .tier-dot {
      display: inline-block;
      width: 20px;
      height: 20px;
      line-height: 20px;
      text-align: center;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 800;
      color: #fff;
      margin-right: 4px;
    }
    .tier-s { background: var(--jade); }
    .tier-a { background: var(--amber); }
    .tier-b { background: #64748B; }
    .tier-c { background: #94A3B8; }
    .strategy-box {
      background: var(--paper);
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 16px 20px;
      font-size: 14px;
    }
    .strategy-box p { margin: 6px 0; }
    .safety-footer {
      margin-top: 22px;
      background: #FEF2F2;
      border: 1px solid #FECACA;
      color: #7F1D1D;
      border-radius: 12px;
      padding: 14px 18px;
      font-size: 13px;
      break-inside: avoid;
    }
    .empty-note { color: var(--muted); font-size: 14px; }
    @media (max-width: 720px) {
      .funnel-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .dims-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      h1 { font-size: 22px; }
    }
    @media print {
      @page { margin: 12mm; }
      body { background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .wrap { padding: 0; max-width: 100%; }
      .btn-print { display: none !important; }
      .tier-card, .kpi, .summary-box, .strategy-box, .table-wrap { box-shadow: none; }
    }
  </style>
</head>
<body>
  <main class="wrap">
    <header class="hero">
      <div>
        <div class="eyebrow">MatchRadar V5.18.0 · 200→15 极速筛人决策报告</div>
        <h1>寻缘雷达 · 短名单研判与眼缘台</h1>
        <div class="meta">生成日期：${escapeHtml(dateStr)} ｜ 范围：${escapeHtml(scopeLabel)} ｜ 引擎：${escapeHtml(sourceLabel)}</div>
      </div>
      <button class="btn-print" type="button" onclick="window.print()">打印 / 存为 PDF</button>
    </header>

    <section class="funnel-grid" aria-label="筛人漏斗统计">
      <div class="kpi">
        <div class="kpi-label">原始检索池</div>
        <div class="kpi-val">${escapeHtml(funnel.total)}</div>
        <div class="kpi-sub">待筛 ${escapeHtml(funnel.pendingCount)} 人</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">权重高分段 Top 30</div>
        <div class="kpi-val">${escapeHtml(funnel.top30)}</div>
        <div class="kpi-sub">Top 1–30 分差 ${escapeHtml(funnel.scoreSpread)} 分</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">闪筛心动入围</div>
        <div class="kpi-val">${escapeHtml(funnel.keptCount)}</div>
        <div class="kpi-sub">待定 ${escapeHtml(funnel.maybeCount)} ｜ 跳过 ${escapeHtml(funnel.skippedCount)}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">高眼缘（4–5★）</div>
        <div class="kpi-val">${escapeHtml(funnel.eyeHighCount)}</div>
        <div class="kpi-sub">已评眼缘 ${escapeHtml(funnel.eyeRatedCount)} 人</div>
      </div>
    </section>

    <section class="summary-box">
      <strong>池子宏观洞察：</strong>${escapeHtml(sanitizeText(report.executive_summary || ""))}
    </section>

    <section>
      <h2>一、S 级强推短名单</h2>
      ${renderTierCardsHtml(report.tiers?.s_tier || [], "s")}
    </section>

    <section>
      <h2>二、A 级稳健备选</h2>
      ${renderTierCardsHtml(report.tiers?.a_tier || [], "a")}
    </section>

    <section>
      <h2>三、隐性避雷与重点核实</h2>
      ${renderTierCardsHtml(report.tiers?.watch_out || [], "w")}
    </section>

    <section>
      <h2>四、Top 精英短名单速览表</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th class="num">排名</th>
              <th>代号</th>
              <th class="num">综合分</th>
              <th>核心画像</th>
              <th>眼缘</th>
              <th>闪筛</th>
              <th>合规原帖</th>
            </tr>
          </thead>
          <tbody>
            ${tableRowsHtml}
          </tbody>
        </table>
      </div>
    </section>

    <section>
      <h2>五、建联节奏与沟通建议</h2>
      <div class="strategy-box">
        ${strategyHtml || "<p>建议分批联系 S 级对象，优先核验单身状态与基础工作信息。</p>"}
      </div>
    </section>

    <footer class="safety-footer">
      <strong>合规与反诈底线声明：</strong>本报告已自动执行 100% 隐私脱敏（手机号/微信号/QQ/邮箱/身份证均不留存明文），并严格隔离及阻断涉诉商业婚恋站外链。任何引导下载小众理财、虚拟币、博彩 App 或索要转账/借款的行为均属诈骗；首次线下见面请务必选择白天、人多的公共场所。
    </footer>
  </main>
</body>
</html>`;
}
