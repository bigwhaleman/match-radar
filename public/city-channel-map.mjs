// 寻缘雷达 MatchRadar V5.10.0 — 任意小城定制渠道地图与避坑指南 (ES Module)
// 原则：克制中立、零商业婚介返佣外链、8 城手工精编 + 0 Token 动态实测基础版 + 30 天全站共享 AI 定制图谱

export const CHANNEL_MAP_VERIFIED_DATE = "2026-12-07";
export const CUSTOM_CHANNEL_MAPS_LS_KEY = "mr_custom_channel_maps_v1";
const MAX_LOCAL_CUSTOM_MAPS = 30;
const DEFAULT_TTL_DAYS = 30;

export const COVERED_CHANNEL_CITIES = [
  "武汉",
  "杭州",
  "北京",
  "上海",
  "广州",
  "深圳",
  "成都",
  "温州",
];

const BLOCKED_LINK_RE = /https?:\/\/[^\s"'<>）)】\]，。,；;]+/gi;
const BLOCKED_BRAND_DOMAIN_RE = /\b(?:zhenai|jiayuan|baihe)\.(?:com|cn)\b/gi;
const PHONE_PII_RE = /(?<!\d)1[3-9]\d{9}(?!\d)/g;
const WECHAT_PII_RE = /(?:微信|vx|v信|wxid)[：:\s_-]*[a-zA-Z0-9_-]{5,24}/gi;
const EMAIL_PII_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

const runtimeChannelMapCache = new Map();
let cachedSharedChannelCities = [];

function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function cleanChannelText(str, maxLen = 240) {
  let s = String(str ?? "").trim();
  if (!s) return "";
  s = s.replace(BLOCKED_LINK_RE, "").replace(BLOCKED_BRAND_DOMAIN_RE, "某商业婚恋平台");
  s = s.replace(PHONE_PII_RE, "[已脱敏]").replace(WECHAT_PII_RE, "[联系方式已脱敏]").replace(EMAIL_PII_RE, "[邮箱已脱敏]");
  s = s.replace(/\s{2,}/g, " ").trim();
  if (maxLen > 0 && s.length > maxLen) {
    s = `${s.slice(0, maxLen - 1)}…`;
  }
  return s;
}

export function normalizeChannelCity(cityName) {
  const raw = String(cityName || "")
    .trim()
    .replace(/市$/, "");
  if (!raw) return "";
  for (const c of COVERED_CHANNEL_CITIES) {
    if (raw === c || raw.includes(c)) return c;
  }
  return raw;
}

export function isBuiltinChannelCity(cityName) {
  const norm = normalizeChannelCity(cityName);
  return Boolean(norm && Object.prototype.hasOwnProperty.call(CITY_CHANNEL_GUIDES, norm));
}

function safeReadLocalMaps() {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(CUSTOM_CHANNEL_MAPS_LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function safeWriteLocalMaps(obj) {
  if (typeof localStorage === "undefined") return;
  try {
    const entries = Object.entries(obj || {})
      .filter(([k, v]) => k && v && typeof v === "object")
      .sort((a, b) => Date.parse(b[1]?.updated_at || b[1]?.saved_at || 0) - Date.parse(a[1]?.updated_at || a[1]?.saved_at || 0))
      .slice(0, MAX_LOCAL_CUSTOM_MAPS);
    localStorage.setItem(CUSTOM_CHANNEL_MAPS_LS_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch (_) {}
}

export function loadLocalCustomChannelMaps() {
  return safeReadLocalMaps();
}

export function saveLocalCustomChannelMap(city, payload) {
  const norm = normalizeChannelCity(city || payload?.city || payload?.guide?.city);
  if (!norm || !payload || typeof payload !== "object") return null;
  const all = safeReadLocalMaps();
  const nowIso = new Date().toISOString();
  const expiresAt = payload.expires_at || new Date(Date.now() + DEFAULT_TTL_DAYS * 86400_000).toISOString();
  const record = {
    ...payload,
    city: norm,
    local_only: payload.local_only !== false,
    expires_at: expiresAt,
    updated_at: payload.updated_at || nowIso,
    saved_at: nowIso,
  };
  all[norm] = record;
  safeWriteLocalMaps(all);
  return record;
}

function isRuntimePayloadExpired(entry) {
  if (!entry || typeof entry !== "object") return false;
  if (entry.cache_status === "expired") return true;
  if (entry.expires_at) {
    const ts = Date.parse(entry.expires_at);
    if (Number.isFinite(ts) && Date.now() > ts) return true;
  }
  return false;
}

function computeRemainingDays(expiresAt) {
  if (!expiresAt) return null;
  const ts = Date.parse(expiresAt);
  if (!Number.isFinite(ts)) return null;
  const diffMs = ts - Date.now();
  if (diffMs <= 0) return 0;
  return Math.max(1, Math.ceil(diffMs / 86400_000));
}

function formatShortDate(dateStr) {
  const s = String(dateStr || "").trim();
  if (!s) return "";
  const m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[2]}-${m[3]}`;
  return s.slice(0, 10);
}

function normalizeRuntimePayload(city, payload) {
  if (!payload || typeof payload !== "object") return null;
  const norm = normalizeChannelCity(city || payload.city || payload.guide?.city);
  if (!norm) return null;
  const guide = payload.guide && typeof payload.guide === "object" ? payload.guide : null;
  return {
    ok: payload.ok !== false,
    city: norm,
    province: String(payload.province || guide?.province || "").trim(),
    cache_status: String(payload.cache_status || (payload.local_only ? "hit" : "dynamic_base")).trim(),
    generation_mode: String(payload.generation_mode || guide?.generationMode || "dynamic_rule").trim(),
    verified_sources_count: Number(payload.verified_sources_count ?? guide?.verifiedSourcesCount ?? 0) || 0,
    candidates_in_pool: Number(payload.candidates_in_pool ?? guide?.candidatesInPool ?? 0) || 0,
    counties: Array.isArray(payload.counties) ? payload.counties.filter(Boolean).slice(0, 16) : (Array.isArray(guide?.counties) ? guide.counties.filter(Boolean).slice(0, 16) : []),
    evidence_count: Number(payload.evidence_count ?? guide?.evidenceCount ?? 0) || 0,
    model_used: String(payload.model_used || payload.model || guide?.modelUsed || "").trim(),
    requested_model: String(payload.requested_model || guide?.requestedModel || "").trim(),
    fallback_used: Boolean(payload.fallback_used ?? guide?.fallbackUsed ?? false),
    fallback_reason: String(payload.fallback_reason || guide?.fallbackReason || "").trim(),
    same_family_alias: Boolean(payload.same_family_alias ?? guide?.sameFamilyAlias ?? false),
    verified_date: String(payload.verified_date || guide?.verifiedDate || CHANNEL_MAP_VERIFIED_DATE).trim(),
    expires_at: String(payload.expires_at || guide?.expiresAt || "").trim(),
    feedback_flags: Number(payload.feedback_flags ?? guide?.feedbackFlags ?? 0) || 0,
    view_count: Number(payload.view_count ?? guide?.viewCount ?? 0) || 0,
    can_refresh: payload.can_refresh !== false,
    local_only: Boolean(payload.local_only),
    explicit_custom_refresh: Boolean(payload.explicit_custom_refresh),
    updated_at: String(payload.updated_at || new Date().toISOString()),
    guide,
  };
}

export function setRuntimeCityChannelGuide(city, payload, { persistLocal = false } = {}) {
  const normalized = normalizeRuntimePayload(city, payload);
  if (!normalized) return null;
  runtimeChannelMapCache.set(normalized.city, normalized);
  if (persistLocal) {
    saveLocalCustomChannelMap(normalized.city, normalized);
  }
  return normalized;
}

export function getRuntimeCityChannelGuide(city) {
  const norm = normalizeChannelCity(city);
  if (!norm) return null;
  if (runtimeChannelMapCache.has(norm)) {
    return runtimeChannelMapCache.get(norm);
  }
  const localMaps = safeReadLocalMaps();
  const localRec = localMaps[norm];
  if (localRec && typeof localRec === "object") {
    const normalized = normalizeRuntimePayload(norm, localRec);
    if (normalized) {
      runtimeChannelMapCache.set(norm, normalized);
      return normalized;
    }
  }
  return null;
}

export function setCachedSharedChannelCities(items) {
  const arr = Array.isArray(items) ? items : [];
  const seen = new Map();
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const norm = normalizeChannelCity(item.city);
    if (!norm) continue;
    seen.set(norm, {
      city: norm,
      province: String(item.province || "").trim(),
      generation_mode: String(item.generation_mode || "web_ai_custom").trim(),
      evidence_count: Number(item.evidence_count || 0) || 0,
      verified_date: String(item.verified_date || "").trim(),
      expires_at: String(item.expires_at || "").trim(),
      view_count: Number(item.view_count || 0) || 0,
      feedback_flags: Number(item.feedback_flags || 0) || 0,
      updated_at: String(item.updated_at || "").trim(),
      local_only: false,
    });
  }
  cachedSharedChannelCities = [...seen.values()];
  return cachedSharedChannelCities;
}

export function upsertCachedSharedChannelCity(item) {
  if (!item || typeof item !== "object") return cachedSharedChannelCities;
  const norm = normalizeChannelCity(item.city);
  if (!norm) return cachedSharedChannelCities;
  const entry = {
    city: norm,
    province: String(item.province || "").trim(),
    generation_mode: String(item.generation_mode || "web_ai_custom").trim(),
    evidence_count: Number(item.evidence_count || 0) || 0,
    verified_date: String(item.verified_date || CHANNEL_MAP_VERIFIED_DATE).trim(),
    expires_at: String(item.expires_at || "").trim(),
    view_count: Number(item.view_count || 1) || 1,
    feedback_flags: Number(item.feedback_flags || 0) || 0,
    updated_at: String(item.updated_at || new Date().toISOString()).trim(),
    local_only: Boolean(item.local_only),
  };
  cachedSharedChannelCities = [
    entry,
    ...cachedSharedChannelCities.filter((x) => normalizeChannelCity(x.city) !== norm),
  ].slice(0, 60);
  return cachedSharedChannelCities;
}

export function getCachedSharedChannelCities() {
  const byCity = new Map();
  for (const item of cachedSharedChannelCities) {
    const norm = normalizeChannelCity(item.city);
    if (!norm) continue;
    if (item.expires_at && Date.parse(item.expires_at) < Date.now()) continue;
    byCity.set(norm, item);
  }
  const localMaps = safeReadLocalMaps();
  for (const [key, rec] of Object.entries(localMaps)) {
    const norm = normalizeChannelCity(rec?.city || key);
    if (!norm || byCity.has(norm)) continue;
    if (isRuntimePayloadExpired(rec)) continue;
    byCity.set(norm, {
      city: norm,
      province: String(rec.province || "").trim(),
      generation_mode: String(rec.generation_mode || "frontend_ai_custom").trim(),
      evidence_count: Number(rec.evidence_count || 0) || 0,
      verified_date: String(rec.verified_date || CHANNEL_MAP_VERIFIED_DATE).trim(),
      expires_at: String(rec.expires_at || "").trim(),
      view_count: Number(rec.view_count || 1) || 1,
      feedback_flags: Number(rec.feedback_flags || 0) || 0,
      updated_at: String(rec.updated_at || rec.saved_at || "").trim(),
      local_only: true,
    });
  }
  return [...byCity.values()];
}

export const CITY_CHANNEL_GUIDES = {
  武汉: {
    city: "武汉",
    badge: "实测完整图谱",
    subtitle: "光谷高校与体制内密度高，公开社区 + 实名封闭圈分层互补",
    verifiedDate: CHANNEL_MAP_VERIFIED_DATE,
    sections: [
      {
        key: "public_crawlable",
        title: "可低频补采的公开本地源",
        tone: "public",
        items: [
          {
            name: "得意生活 · 相亲交友",
            category: "公开本地论坛",
            audience: "偏 80 后及武汉本地定居群体",
            verification: "免登录静态公开页，无强身份实名门槛",
            caution: "注意甄别并过滤官方红娘活动置顶帖与门店引流帖，核实发帖日期与本人单身状态。",
          },
        ],
      },
      {
        key: "manual_community",
        title: "高质本地社区（禁爬 · 宜人工浏览）",
        tone: "manual",
        items: [
          {
            name: "过早客 / 光谷社区（非诚勿扰节点）",
            category: "本土高质量社区",
            audience: "大量光谷 IT、互联网研发、高校硕博与东湖高新青年",
            verification: "社区活跃度与发帖语境较真实，部署防护仅宜人工浏览器访问",
            caution: "合规边界下本工具不抓爬；建议人工浏览时将心仪帖子文字粘贴进下方工具做背调与横向 PK。",
          },
        ],
      },
      {
        key: "high_density_closed",
        title: "武汉高密度封闭 / 官方渠道（必看）",
        tone: "priority",
        items: [
          {
            name: "青藤之恋",
            category: "实名学历圈 App",
            audience: "武汉高校毕业生、白领与体制内青年（总部在武汉光谷，起源武大/华科圈，本地密度极高）",
            verification: "身份 + 学信网学历双重实名认证",
            caution: "高频互动、看谁喜欢我需购青藤币，存在匹配后被动不回现象，建议控制充值节奏。",
          },
          {
            name: "二狗",
            category: "三重认证慢社交",
            audience: "光谷大厂、互联网、国企与专业岗位青年高频使用，慢社交氛围相对克制",
            verification: "身份 + 学历 + 工作单位三重认证",
            caution: "总基数略小于青藤之恋，建议与青藤或校友渠道搭配浏览，避免单一池子局限。",
          },
          {
            name: "武汉工会 / 武汉共青团 & 高校校友会联谊",
            category: "官方 / 公益实名",
            audience: "武大/华科校友会、光谷团工委、三甲医院与国企工会官方活动青年",
            verification: "单位/学籍/工会实名门槛最高，近乎零商业套路",
            caution: "入口偏分散且多为定时线下场次，建议留意单位内部通知或校友会官方号排期。",
          },
        ],
      },
      {
        key: "secondary_risk",
        title: "次选渠道与风险提示",
        tone: "caution",
        items: [
          {
            name: "牵手 / 一伴",
            category: "次选补充 App",
            audience: "常规同城上班族补充池",
            verification: "基础实名认证",
            caution: "仅作补充渠道，严防话术刺激下冲动开通高价年卡或自动续费。",
          },
          {
            name: "豆瓣武汉脱单组 / 小红书",
            category: "开放社交小组",
            audience: "泛同城年轻群体，内容风格多元",
            verification: "免实名发帖，鱼龙混杂",
            caution: "婚介号、引流号与代发帖占比较高；私聊前务必交叉核验工作单位与单身状态，绝不涉资金往来。",
          },
        ],
      },
    ],
    redlines: [
      "高度警惕「恒隆高干专场」「百万年薪 0 元报名」等社交媒体引流局，切勿轻信电话邀约到店。",
      "凡遇门店红娘要求查看微信余额、个税 App、支付宝额度或现场施压诱导分期签约 1–5 万元套餐，立即离场并留存录音/合同证据。",
    ],
    rightsAnchor: "12315 / 12345 / 武汉城市留言板",
  },

  杭州: {
    city: "杭州",
    badge: "主城渠道概览",
    subtitle: "本土老牌论坛 + 未来科技城/滨江实名圈 + 亲青恋公益渠道并行",
    verifiedDate: CHANNEL_MAP_VERIFIED_DATE,
    sections: [
      {
        key: "public_crawlable",
        title: "公开本地源（已纳入本站常规池）",
        tone: "public",
        items: [
          {
            name: "19楼杭州相亲版 / 萧内网相亲角",
            category: "本土公开论坛",
            audience: "杭州主城与萧山/余杭定居青年及本地家庭",
            verification: "公开帖子为主，部分置顶含机构/红娘活动",
            caution: "优先筛选本人发帖与近期活跃帖，注意过滤商业婚介引流。",
          },
        ],
      },
      {
        key: "high_density_closed",
        title: "高密度封闭 / 官方渠道",
        tone: "priority",
        items: [
          {
            name: "二狗 / 青藤之恋",
            category: "实名认证 App",
            audience: "未来科技城、滨江互联网大厂、国企与高校毕业生密度高",
            verification: "身份 + 学历（二狗叠加工作单位）实名核验",
            caution: "理性控制付费道具与会员开支，聊熟后优先线下公共场所见面。",
          },
          {
            name: "杭州共青团「亲青恋」/ 工会 & 高校校友会",
            category: "官方 / 公益实名",
            audience: "浙大等高校校友、机关事业单位与三甲医院/国企青年",
            verification: "单位或团组织实名认证，几乎无商业套路",
            caution: "线上线下活动按期开放，热门场次需提前报名。",
          },
        ],
      },
      {
        key: "secondary_risk",
        title: "次选渠道与风险提示",
        tone: "caution",
        items: [
          {
            name: "小红书 / 豆瓣杭州脱单组",
            category: "开放社交",
            audience: "泛年轻群体与旅居新杭州人",
            verification: "免实名，真实度分化大",
            caution: "机构搬运号与“高颜值人设”引流较多，务必核验工作与发帖时效。",
          },
        ],
      },
    ],
    redlines: [
      "警惕「钱江新城高净值专场」「免费定制优质对象」引流到写字楼门店施压签约高额红娘合同。",
      "切勿向未线下核实身份的网聊对象转账或参与所谓内部副业/投资项目。",
    ],
    rightsAnchor: "12315 / 12345 / 浙里办消费投诉",
  },

  北京: {
    city: "北京",
    badge: "主城渠道概览",
    subtitle: "高学历社区底蕴深厚，大厂/高校校友与团市委公益活动互补",
    verifiedDate: CHANNEL_MAP_VERIFIED_DATE,
    sections: [
      {
        key: "public_crawlable",
        title: "高质本地社区（部分公开可查）",
        tone: "manual",
        items: [
          {
            name: "水木社区 · 鹊桥版",
            category: "高学历传统社区",
            audience: "海淀/朝阳科研院所、互联网、金融与高校硕博群体",
            verification: "社区老号发帖语境完整，但无强制单位实名",
            caution: "需留意代发帖、旧帖重发与个人隐私保护，建议通过公司邮箱或工牌交叉确认。",
          },
        ],
      },
      {
        key: "high_density_closed",
        title: "高密度封闭 / 官方渠道",
        tone: "priority",
        items: [
          {
            name: "二狗 / 青藤之恋",
            category: "实名认证 App",
            audience: "西二旗/望京/金融街大厂与国企白领高频集中",
            verification: "身份 + 学历 + 工作三重或双重认证",
            caution: "避免在情绪驱动下高额充值；匹配后建议一周内验证沟通诚意。",
          },
          {
            name: "北京工会 / 团市委「青春有约」& 高校校友会",
            category: "官方 / 公益实名",
            audience: "央国企、高校科研单位及清北人大等在京校友",
            verification: "组织或校友实名背书，商业套路极少",
            caution: "名额通常按单位或校友圈分发，需关注内部公告。",
          },
        ],
      },
      {
        key: "secondary_risk",
        title: "次选渠道与风险提示",
        tone: "caution",
        items: [
          {
            name: "豆瓣北京脱单组 / 小红书",
            category: "开放社交",
            audience: "跨行业在京青年",
            verification: "免实名，信息真伪需自查",
            caution: "警惕伪装“体制内/金融高管”的婚介引流号及资金盘杀猪盘。",
          },
        ],
      },
    ],
    redlines: [
      "警惕国贸、中关村写字楼「免费情感测评/优质资源匹配」邀约到店，拒绝查征信、查余额与分期签单。",
    ],
    rightsAnchor: "12315 / 北京 12345 市民服务热线",
  },

  上海: {
    city: "上海",
    badge: "主城渠道概览",
    subtitle: "张江/陆家嘴实名职场圈 + 工会四季恋歌 + 本土老牌社区",
    verifiedDate: CHANNEL_MAP_VERIFIED_DATE,
    sections: [
      {
        key: "public_crawlable",
        title: "本土社区与公开源",
        tone: "public",
        items: [
          {
            name: "篱笆网相亲版 / 本土公开专栏",
            category: "本土社区",
            audience: "上海本地土著与长期定居职场群体",
            verification: "免强实名，社区讨论真实但夹杂机构帖",
            caution: "留意区分个人真实征婚帖与红娘机构置顶推文。",
          },
        ],
      },
      {
        key: "high_density_closed",
        title: "高密度封闭 / 官方渠道",
        tone: "priority",
        items: [
          {
            name: "二狗 / 青藤之恋",
            category: "实名认证 App",
            audience: "张江、漕河泾、陆家嘴互联网/外企/金融与复交同济校友",
            verification: "身份 + 学历 / 工作认证，资料结构完整",
            caution: "勿冲动购买高额年卡或囤币，保持理性筛选节奏。",
          },
          {
            name: "上海总工会「四季恋歌」/ 团市委 & 高校校友会",
            category: "官方 / 公益实名",
            audience: "企事业单位工会成员、三甲医疗及在沪高校校友",
            verification: "官方工会或校友实名审核，公益属性强",
            caution: "线下专场报名热度高，建议提前留意报名窗口。",
          },
        ],
      },
      {
        key: "secondary_risk",
        title: "次选渠道与风险提示",
        tone: "caution",
        items: [
          {
            name: "牵手 / 一伴 / 小红书",
            category: "补充渠道",
            audience: "泛同城年轻上班族",
            verification: "认证强度不一，小红书免实名",
            caution: "防范自动续费陷阱，对所谓“海外精英/高端圈层局”保持高度警惕。",
          },
        ],
      },
    ],
    redlines: [
      "警惕静安、陆家嘴、人民广场周边写字楼以「海归精英专场」「免费牵线」名义诱导签约数万元婚介套餐。",
    ],
    rightsAnchor: "12315 / 上海 12345 市民服务热线",
  },

  广州: {
    city: "广州",
    badge: "主城渠道概览",
    subtitle: "本土社区实惠务实，天河/琶洲实名职场圈与工会活动可信度高",
    verifiedDate: CHANNEL_MAP_VERIFIED_DATE,
    sections: [
      {
        key: "public_crawlable",
        title: "公开本地源",
        tone: "public",
        items: [
          {
            name: "番禺相亲社区 / 本土公开征婚专栏",
            category: "本土公开源",
            audience: "珠三角本地定居青年与广佛通勤群体",
            verification: "公开信息为主，需自行核验近况",
            caution: "核实发帖时间，过滤过旧信息与商业红娘搬运帖。",
          },
        ],
      },
      {
        key: "high_density_closed",
        title: "高密度封闭 / 官方渠道",
        tone: "priority",
        items: [
          {
            name: "青藤之恋 / 二狗",
            category: "实名认证 App",
            audience: "天河/琶洲互联网大厂、国企及中大/华工等高校校友",
            verification: "身份 + 学历（及工作）认证",
            caution: "注意道具付费节奏与单向匹配冷却期，勿盲目开长期套餐。",
          },
          {
            name: "广州工会「缘聚羊城」/ 共青团 & 高校校友会",
            category: "官方 / 公益实名",
            audience: "机关企事业单位、医院教师与校友青年",
            verification: "单位实名背书，基本零商业诱导",
            caution: "按季度或节日举办专场，入口偏分散需留意单位通知。",
          },
        ],
      },
      {
        key: "secondary_risk",
        title: "次选渠道与风险提示",
        tone: "caution",
        items: [
          {
            name: "牵手 / 一伴 / 豆瓣广州组 / 小红书",
            category: "补充与开放渠道",
            audience: "泛同城单身群体",
            verification: "豆瓣/小红书免实名，信息真假混杂",
            caution: "严防婚介引流号与借“交友”推销理财/加密货币的杀猪盘。",
          },
        ],
      },
    ],
    redlines: [
      "警惕珠江新城写字楼电话邀约「0 元精准匹配」，拒绝到店查流水、查存款或现场办理消费贷签约。",
    ],
    rightsAnchor: "12315 / 广州 12345 政务服务便民热线",
  },

  深圳: {
    city: "深圳",
    badge: "主城渠道概览",
    subtitle: "南山/福田大厂实名圈密度全国前列，房网本土社区与公益联谊互补",
    verifiedDate: CHANNEL_MAP_VERIFIED_DATE,
    sections: [
      {
        key: "public_crawlable",
        title: "公开本地源",
        tone: "public",
        items: [
          {
            name: "家在深圳（房网论坛）相亲交友版",
            category: "本土公开论坛",
            audience: "南山/福田/宝安长期定居及在深置业青年",
            verification: "老牌本土社区，发帖真实度高于泛社交平台",
            caution: "注意甄别房产中介或红娘机构穿插的引流贴。",
          },
        ],
      },
      {
        key: "high_density_closed",
        title: "高密度封闭 / 官方渠道",
        tone: "priority",
        items: [
          {
            name: "二狗 / 青藤之恋",
            category: "实名认证 App",
            audience: "南山科技园、福田金融与深圳大厂研发/产品青年高度聚集",
            verification: "身份 + 学历 + 工作三重认证氛围较克制",
            caution: "避免过度追求“简历完美”陷入无限刷人，善用横向 PK 聚焦 3–5 位重点聊。",
          },
          {
            name: "深圳工会 / 团市委「深爱有你」& 高校深圳校友会",
            category: "官方 / 公益实名",
            audience: "企事业单位、高校深圳研究院及各地名校在深校友",
            verification: "实名审核严格，近乎零商业套路",
            caution: "线上报名需提前抢位，线下活动重互动体验。",
          },
        ],
      },
      {
        key: "secondary_risk",
        title: "次选渠道与风险提示",
        tone: "caution",
        items: [
          {
            name: "牵手 / 豆瓣深圳脱单组 / 小红书",
            category: "补充与开放渠道",
            audience: "泛在深青年",
            verification: "开放平台免实名，需重点核实企微/工作真伪",
            caution: "深圳高收入标签易被诈骗团伙盯上，坚决不碰任何投资内幕与转账请求。",
          },
        ],
      },
    ],
    redlines: [
      "警惕福田/南山「科技新贵免费联谊」「优质女生 0 元入库」引流，拒绝密闭小房间高压推销 2–5 万元婚介合约。",
    ],
    rightsAnchor: "12315 / 深圳 12345 / 深圳民意速办",
  },

  成都: {
    city: "成都",
    badge: "主城渠道概览",
    subtitle: "高新/天府新区青年集中，实名 App 与蓉城官方联谊性价比高",
    verifiedDate: CHANNEL_MAP_VERIFIED_DATE,
    sections: [
      {
        key: "public_crawlable",
        title: "公开本地源",
        tone: "public",
        items: [
          {
            name: "成都本地公开相亲专栏与社区",
            category: "公开信息源",
            audience: "高新、武侯、天府新区及成渝周边定居青年",
            verification: "公开帖子为主，信息完整度参差不齐",
            caution: "注意发帖时效，优先筛选近期活跃且信息具体的档案。",
          },
        ],
      },
      {
        key: "high_density_closed",
        title: "高密度封闭 / 官方渠道",
        tone: "priority",
        items: [
          {
            name: "青藤之恋 / 二狗",
            category: "实名认证 App",
            audience: "高新南区软件园 IT、国企及川大/电子科大等高校青年",
            verification: "身份 + 学历（及工作）认证",
            caution: "合理控制互动消费，优先筛选同城且近期活跃对象。",
          },
          {
            name: "成都共青团「蓉城之恋」/ 总工会 & 单位联谊",
            category: "官方 / 公益实名",
            audience: "国企、科研院所、三甲医院与机关事业单位青年",
            verification: "组织实名审核，基本无商业套路",
            caution: "多为定期线下主题联谊，建议提前关注单位或官方号排期。",
          },
        ],
      },
      {
        key: "secondary_risk",
        title: "次选渠道与风险提示",
        tone: "caution",
        items: [
          {
            name: "一伴 / 牵手 / 豆瓣成都组 / 小红书",
            category: "补充与开放渠道",
            audience: "泛年轻群体",
            verification: "豆瓣/小红书免实名，引流贴偏多",
            caution: "谨防酒托、饭托及包装成“高端相亲会”的收费推销。",
          },
        ],
      },
    ],
    redlines: [
      "警惕春熙路、金融城周边「免费高端相亲局」电话邀约，拒绝到店扣留证件或诱导网贷分期签单。",
    ],
    rightsAnchor: "12315 / 成都 12345",
  },

  温州: {
    city: "温州",
    badge: "主城渠道概览",
    subtitle: "本土老牌论坛 + 亲友熟人圈占比高，善用外部粘贴做客观背调 PK",
    verifiedDate: CHANNEL_MAP_VERIFIED_DATE,
    sections: [
      {
        key: "public_crawlable",
        title: "公开本地源（已纳入本站常规池）",
        tone: "public",
        items: [
          {
            name: "703804 温州网相亲版 / 19楼温州站",
            category: "本土公开论坛",
            audience: "鹿城、龙湾、瓯海及乐清/瑞安本地与返乡青年",
            verification: "本土原生度高，家长代发与本人发帖并存",
            caution: "沟通前确认是否本人发帖，留意过滤红娘置顶广告。",
          },
        ],
      },
      {
        key: "high_density_closed",
        title: "高密度封闭 / 官方渠道",
        tone: "priority",
        items: [
          {
            name: "温州工会公益红娘 / 共青团「亲青恋」& 单位联谊",
            category: "官方 / 公益实名",
            audience: "在温体制内、教师、医疗与国企/民企青年",
            verification: "官方组织实名登记，零商业套路",
            caution: "偏重定期线下联谊，建议与熟人圈同步推进。",
          },
          {
            name: "青藤之恋 & 亲友熟人 / 校友介绍圈",
            category: "实名圈 / 熟人介绍",
            audience: "返温高校毕业生及本地家族熟人推荐",
            verification: "学信网认证或熟人背书",
            caution: "熟人介绍常只有一段微信文字，建议直接粘贴进本站「外部简介入口」做隐性缺口核查与多对象对比。",
          },
        ],
      },
      {
        key: "secondary_risk",
        title: "次选渠道与风险提示",
        tone: "caution",
        items: [
          {
            name: "小红书 / 本地商业公众号",
            category: "开放社交",
            audience: "泛本地青年",
            verification: "免实名，婚介号占比较高",
            caution: "警惕夸大家境人设的高价一对一红娘推销。",
          },
        ],
      },
    ],
    redlines: [
      "警惕以「高端家族/资产专场」「包脱单」为噱头收取数万元入会费的商业红娘合同。",
    ],
    rightsAnchor: "12315 / 12345 / 浙里办消费投诉",
  },
};

const VALID_SECTION_TONES = new Set(["public", "manual", "priority", "caution"]);
const VALID_SOURCE_TAGS = new Set(["verified_crawl", "web_evidence", "ai_reference"]);

export function sanitizeClientChannelGuide(rawGuide, cityName, evidenceBundle = null) {
  const norm = normalizeChannelCity(cityName || rawGuide?.city) || "当前城市";
  const src = rawGuide && typeof rawGuide === "object" ? rawGuide : {};
  const rawSections = Array.isArray(src.sections) ? src.sections : [];

  const sections = [];
  for (let idx = 0; idx < rawSections.length && sections.length < 5; idx++) {
    const sec = rawSections[idx];
    if (!sec || typeof sec !== "object") continue;
    const rawItems = Array.isArray(sec.items) ? sec.items : [];
    const items = [];
    for (const it of rawItems) {
      if (!it || typeof it !== "object") continue;
      const name = cleanChannelText(it.name, 72);
      if (!name) continue;
      const rawTag = String(it.source_tag || "").trim();
      const source_tag = VALID_SOURCE_TAGS.has(rawTag) ? rawTag : "ai_reference";
      items.push({
        name,
        category: cleanChannelText(it.category || "本地渠道", 32) || "本地渠道",
        audience: cleanChannelText(it.audience || `${norm}同城单身与定居青年`, 160),
        verification: cleanChannelText(it.verification || "建议按平台规则与线下公共场所交叉核验", 160),
        caution: cleanChannelText(it.caution || "严防诱导高额消费与资金往来，核实单身与工作真实性。", 200),
        source_tag,
        evidence_note: cleanChannelText(it.evidence_note || "", 120),
      });
      if (items.length >= 6) break;
    }
    if (!items.length) continue;
    const tone = VALID_SECTION_TONES.has(String(sec.tone || "").trim()) ? String(sec.tone).trim() : (idx === 0 ? "public" : idx === 1 ? "priority" : "caution");
    sections.push({
      key: cleanChannelText(sec.key || `sec_${idx + 1}`, 32) || `sec_${idx + 1}`,
      title: cleanChannelText(sec.title || `${norm}渠道参考`, 48),
      tone,
      items,
    });
  }

  // 若携带后端实测真源且 AI 未自动注入，强制前置本站实测真源块
  const verifiedSources = Array.isArray(evidenceBundle?.verified_sources) ? evidenceBundle.verified_sources : [];
  if (verifiedSources.length > 0) {
    const hasVerified = sections.some((sec) =>
      sec.items.some((it) => it.source_tag === "verified_crawl")
    );
    if (!hasVerified) {
      const verifiedItems = verifiedSources.slice(0, 4).map((vs) => ({
        name: cleanChannelText(vs.name || vs.site_name || vs.domain || `${norm}公开本地源`, 64),
        category: cleanChannelText(vs.category || "本站实测公开源", 28),
        audience: cleanChannelText(vs.audience || `${norm}本地常住及周边区县公开征婚帖`, 140),
        verification: "免登录公开页，经本站自动化探测激活并过滤争议商业站",
        caution: "公开帖子信息完整度参差不齐，建议结合发帖时间与本人近况交叉核验。",
        source_tag: "verified_crawl",
        evidence_note: cleanChannelText(
          vs.evidence_note || (vs.count ? `本站实测收录 ${vs.count} 条公开记录` : "本站已实测可用公开本地源"),
          100
        ),
      }));
      sections.unshift({
        key: "public_crawlable",
        title: `${norm}已实测公开本地源`,
        tone: "public",
        items: verifiedItems,
      });
    }
  }

  if (sections.length === 0) return null;

  const redlinesRaw = Array.isArray(src.redlines) ? src.redlines : [];
  const redlines = redlinesRaw
    .map((x) => cleanChannelText(x, 220))
    .filter(Boolean)
    .slice(0, 5);
  if (!redlines.length) {
    redlines.push(
      `严防以「${norm}高端专场」「0元精准匹配」等名义电话邀约到写字楼门店查流水、施压办理数万元分期婚介合约。`,
      "凡网聊涉及理财投资、刷单、加密货币或任何理由转账借款，一律视为诈骗立即止损。"
    );
  }

  const rightsAnchor = cleanChannelText(
    evidenceBundle?.rights_anchor || src.rightsAnchor || src.rights_anchor || "12315 / 12345 / 公安反诈专线 96110",
    80
  );

  return {
    city: norm,
    province: cleanChannelText(src.province || evidenceBundle?.province || "", 24),
    badge: cleanChannelText(src.badge || "全站定制实测图谱", 24) || "全站定制实测图谱",
    subtitle: cleanChannelText(src.subtitle || `${norm}公开本地渠道、实名封闭圈与避坑维权指南`, 140),
    verifiedDate: CHANNEL_MAP_VERIFIED_DATE,
    isGeneric: false,
    isCustomShared: true,
    sections,
    redlines,
    rightsAnchor,
  };
}

export function buildFrontendChannelMapPrompts(cityName, province = "", evidenceBundle = null) {
  const norm = normalizeChannelCity(cityName) || "当前城市";
  if (evidenceBundle?.system_prompt && evidenceBundle?.user_prompt) {
    return {
      system: String(evidenceBundle.system_prompt),
      prompt: String(evidenceBundle.user_prompt),
    };
  }
  const provHint = province ? `（${province}）` : "";
  const verifiedList = Array.isArray(evidenceBundle?.verified_sources) ? evidenceBundle.verified_sources.slice(0, 6) : [];
  const counties = Array.isArray(evidenceBundle?.counties) ? evidenceBundle.counties.slice(0, 10) : [];
  const snippets = Array.isArray(evidenceBundle?.web_snippets) ? evidenceBundle.web_snippets.slice(0, 12) : [];
  const rightsAnchor = evidenceBundle?.rights_anchor || "12315 / 12345 / 公安反诈专线 96110";

  const system = `你是寻缘雷达 MatchRadar V5.10.0 的城市相亲渠道与反诈避坑研究顾问。
【绝对红线】
1. 严格只输出一个合法 JSON 对象（不要输出 Markdown 围栏以外的任何多余文字）。
2. 严禁编造不存在的本地网站/App；没有确切公开佐证的条目必须诚实标注 source_tag="ai_reference" 并在 caution 提示“需自行核实本地活跃度”。
3. 严禁点名指控任何具体民营婚介门店或个人，仅描述普遍套路模式与维权方式。
4. 严禁在任何字段输出 http:// 或 https:// 网址、手机号、微信号或商业婚介返佣导流。`;

  const prompt = `请为「${norm}${provHint}」整理一份克制、中立、实用的《${norm}渠道地图与避坑指南》。
${counties.length ? `已知当地主要区县：${counties.join("、")}\n` : ""}${verifiedList.length ? `本站已实测公开源：${JSON.stringify(verifiedList)}\n` : ""}${snippets.length ? `公开检索佐证摘要：${JSON.stringify(snippets)}\n` : ""}本地维权锚点参考：${rightsAnchor}

请严格按以下 JSON Schema 输出（建议 3–4 个 section：public_crawlable / local_community / official_closed / secondary_risk）：
{
  "city": "${norm}",
  "province": "${province || ""}",
  "badge": "全站定制实测图谱",
  "subtitle": "一句话概括${norm}相亲渠道结构与人群特征（≤48字）",
  "sections": [
    {
      "key": "public_crawlable | local_community | official_closed | secondary_risk",
      "title": "分组标题",
      "tone": "public | manual | priority | caution",
      "items": [
        {
          "name": "渠道名称（不含网址）",
          "category": "渠道类别（如 官方/公益实名、本土社区、实名认证 App、次选风险提示）",
          "audience": "适用人群与当地生活圈特征",
          "verification": "认证门槛与真实度说明",
          "caution": "付费提醒与避坑建议",
          "source_tag": "verified_crawl | web_evidence | ai_reference",
          "evidence_note": "简短依据说明（如：本站实测/公开联谊公告/通用实名圈参考）"
        }
      ]
    }
  ],
  "redlines": [
    "本地避坑红线1（不点名具体门店）",
    "本地避坑红线2"
  ],
  "rightsAnchor": "${rightsAnchor}"
}`;
  return { system, prompt };
}

function mergeRuntimeStatsIntoGuide(baseGuide, runtime, extra = {}) {
  const expired = isRuntimePayloadExpired(runtime);
  const mode = String(runtime?.generation_mode || extra.generationMode || baseGuide.generationMode || "curated_builtin");
  const isCustomShared = Boolean(
    extra.isCustomShared ??
      (mode === "web_ai_custom" || mode === "frontend_ai_custom" || runtime?.cache_status === "hit" || runtime?.local_only)
  );
  const isDynamicBase = Boolean(
    extra.isDynamicBase ??
      (!isCustomShared && (runtime?.cache_status === "dynamic_base" || mode === "dynamic_rule"))
  );
  return {
    ...baseGuide,
    city: baseGuide.city || runtime?.city || "当前城市",
    province: runtime?.province || baseGuide.province || "",
    verifiedDate: runtime?.verified_date || baseGuide.verifiedDate || CHANNEL_MAP_VERIFIED_DATE,
    expiresAt: runtime?.expires_at || baseGuide.expiresAt || "",
    isExpired: expired,
    cacheStatus: runtime?.cache_status || extra.cacheStatus || "builtin",
    generationMode: mode,
    verifiedSourcesCount: Number(runtime?.verified_sources_count ?? baseGuide.verifiedSourcesCount ?? 0) || 0,
    candidatesInPool: Number(runtime?.candidates_in_pool ?? baseGuide.candidatesInPool ?? 0) || 0,
    counties: Array.isArray(runtime?.counties) && runtime.counties.length ? runtime.counties : (baseGuide.counties || []),
    evidenceCount: Number(runtime?.evidence_count ?? baseGuide.evidenceCount ?? 0) || 0,
    modelUsed: String(runtime?.model_used || baseGuide.modelUsed || "").trim(),
    requestedModel: String(runtime?.requested_model || baseGuide.requestedModel || "").trim(),
    fallbackUsed: Boolean(runtime?.fallback_used ?? baseGuide.fallbackUsed ?? false),
    fallbackReason: String(runtime?.fallback_reason || baseGuide.fallbackReason || "").trim(),
    sameFamilyAlias: Boolean(runtime?.same_family_alias ?? baseGuide.sameFamilyAlias ?? false),
    feedbackFlags: Number(runtime?.feedback_flags ?? baseGuide.feedbackFlags ?? 0) || 0,
    viewCount: Number(runtime?.view_count ?? baseGuide.viewCount ?? 0) || 0,
    canRefresh: runtime?.can_refresh !== false,
    localOnly: Boolean(runtime?.local_only),
    isCustomShared,
    isDynamicBase,
    isBuiltin8: Boolean(extra.isBuiltin8),
    isRefreshedBuiltin: Boolean(extra.isRefreshedBuiltin),
    isGeneric: Boolean(extra.isGeneric),
  };
}

export function getCityChannelGuide(cityName) {
  const norm = normalizeChannelCity(cityName);
  const runtime = norm ? getRuntimeCityChannelGuide(norm) : null;
  const builtin = norm && CITY_CHANNEL_GUIDES[norm] ? CITY_CHANNEL_GUIDES[norm] : null;
  const runtimeHasGuide = Boolean(runtime?.guide && Array.isArray(runtime.guide.sections) && runtime.guide.sections.length > 0);
  const runtimeExpired = isRuntimePayloadExpired(runtime);
  const runtimeIsCustom = Boolean(
    runtimeHasGuide &&
      (runtime.generation_mode === "web_ai_custom" ||
        runtime.generation_mode === "frontend_ai_custom" ||
        runtime.cache_status === "hit" ||
        runtime.local_only ||
        runtime.guide?.isCustomShared)
  );

  // ① 若有未过期的「全站定制共享 / 动态实测」数据（非内置 8 城，或用户对 8 城显式刷新了最新定制版）→ 返回该增强数据
  if (runtimeHasGuide && !builtin) {
    return mergeRuntimeStatsIntoGuide(runtime.guide, runtime, {
      isBuiltin8: false,
      isGeneric: false,
      isCustomShared: runtimeIsCustom,
      isDynamicBase: !runtimeIsCustom,
    });
  }
  if (runtimeHasGuide && builtin && runtimeIsCustom && !runtimeExpired && (runtime.explicit_custom_refresh || runtime.cache_status === "hit" || runtime.local_only)) {
    return mergeRuntimeStatsIntoGuide(runtime.guide, runtime, {
      isBuiltin8: true,
      isRefreshedBuiltin: true,
      isGeneric: false,
      isCustomShared: true,
      isDynamicBase: false,
    });
  }

  // ② 内置 8 城手工精编（同时附带后端实测源数/本地人数等实时角标）
  if (builtin) {
    return mergeRuntimeStatsIntoGuide(builtin, runtime, {
      isBuiltin8: true,
      isRefreshedBuiltin: false,
      isGeneric: false,
      isCustomShared: false,
      isDynamicBase: false,
      cacheStatus: "builtin",
      generationMode: "curated_builtin",
    });
  }

  // ③ 通用兜底
  const displayCity = norm || "当前城市";
  return {
    city: displayCity,
    province: runtime?.province || "",
    badge: "通用合规与渠道边界",
    subtitle: `${displayCity}暂未收录专项实测图谱，可下方一键联网定制或先查看通用合规边界参考`,
    verifiedDate: CHANNEL_MAP_VERIFIED_DATE,
    expiresAt: "",
    isExpired: false,
    cacheStatus: "generic",
    generationMode: "generic_fallback",
    verifiedSourcesCount: Number(runtime?.verified_sources_count || 0) || 0,
    candidatesInPool: Number(runtime?.candidates_in_pool || 0) || 0,
    counties: Array.isArray(runtime?.counties) ? runtime.counties : [],
    evidenceCount: 0,
    modelUsed: "",
    requestedModel: "",
    fallbackUsed: false,
    fallbackReason: "",
    sameFamilyAlias: false,
    feedbackFlags: 0,
    viewCount: 0,
    canRefresh: true,
    localOnly: false,
    isCustomShared: false,
    isDynamicBase: false,
    isBuiltin8: false,
    isRefreshedBuiltin: false,
    isGeneric: true,
    sections: [
      {
        key: "boundary",
        title: "本工具公开采集边界说明",
        tone: "public",
        items: [
          {
            name: "仅采集公开免登录信息源",
            category: "合规底线",
            audience: "全国公开名录 + 当地免登录公开论坛/门户",
            verification: "自动过滤商业争议婚恋站，遇登录墙或验证码合规跳过",
            caution: "封闭实名 App、微信群接龙、亲友介绍因隐私与协议限制不可直爬，可通过下方「外部简介粘贴」纳入本机私密背调与 PK。",
            source_tag: "ai_reference",
            evidence_note: "通用合规采集边界",
          },
        ],
      },
      {
        key: "generic_channels",
        title: `${displayCity}高可信渠道通用建议`,
        tone: "priority",
        items: [
          {
            name: `${displayCity}工会 / 共青团青年联谊 & 高校校友会`,
            category: "官方 / 公益实名",
            audience: "当地机关、国企、医院、学校与返乡青年",
            verification: "组织或单位实名背书，商业套路最少",
            caution: "关注当地团委、总工会官方发布或单位内部通知，多为定时线下活动。",
            source_tag: "ai_reference",
            evidence_note: "通用公益实名渠道参考 · 需自核本地排期",
          },
          {
            name: "青藤之恋 / 二狗（按当地活跃度选择）",
            category: "实名认证 App",
            audience: "高校本科及以上白领与职场青年",
            verification: "身份 + 学历 / 工作实名认证",
            caution: "三四线城市基数因城而异，建议先免费体验本地人数规模再决定是否小额消费。",
            source_tag: "ai_reference",
            evidence_note: "通用实名圈参考 · 需自核本地人数",
          },
          {
            name: "本地生活论坛 / 贴吧 / 亲友介绍",
            category: "本土补充",
            audience: "本地常住与周边区县群体",
            verification: "信息零散，需人工交叉核验",
            caution: "把收到的文字简介直接粘贴到本站「外部简介入口」，0 Token 自动结构化并支持 AI 背调和横向对比。",
            source_tag: "ai_reference",
            evidence_note: "本土通用补充渠道",
          },
        ],
      },
    ],
    redlines: [
      "严防「0 元高端专场」电话邀约到店查微信余额/个税并施压办理 1–5 万元分期婚介合同。",
      "凡网聊涉及投资理财、加密货币、代刷单或任何理由转账借款，一律视为诈骗立即止损。",
    ],
    rightsAnchor: "12315 / 12345 / 公安反诈专线 96110",
  };
}

function renderSourceTagBadge(sourceTag) {
  if (sourceTag === "verified_crawl") {
    return `<span class="ccm-source-badge tag-verified" title="经本站爬虫自动化探测与清洗核验的当地公开源">本站实测</span>`;
  }
  if (sourceTag === "web_evidence") {
    return `<span class="ccm-source-badge tag-web" title="基于联网公开检索摘要交叉佐证整理">公开检索佐证</span>`;
  }
  if (sourceTag === "ai_reference") {
    return `<span class="ccm-source-badge tag-ai" title="通用规律或经验参考，使用前请结合当地近况自行核验">经验参考 · 需自核</span>`;
  }
  return "";
}

function formatModelPairText(requestedModel, modelUsed, { fallbackUsed = false, sameFamilyAlias = false } = {}) {
  const req = String(requestedModel || "").trim();
  const hit = String(modelUsed || "").trim();
  if (!req && !hit) return "";
  if (!req) return `自动调度 → ${hit}`;
  if (!hit) return `请求 ${req}`;
  if (req.toLowerCase() === hit.toLowerCase()) return `请求 ${req} → 命中 ${hit}`;
  if (sameFamilyAlias) return `请求 ${req} → 命中 ${hit}`;
  if (fallbackUsed) return `请求 ${req} → 回落 ${hit}`;
  return `请求 ${req} → 命中 ${hit}`;
}

export function renderCityChannelMapHtml(
  cityName,
  {
    mountId = "cityChannelMapDetails",
    defaultOpen = false,
    showCitySwitcher = true,
    compact = false,
    scope = "cc",
    loadingCity = "",
    generatingCity = "",
    generatingText = "",
    strictLockError = null,
    errorMessage = "",
    aiReady = false,
    fastModelLabel = "平台自动调度",
    feedbackSent = false,
    sharedCities = null,
  } = {}
) {
  const guide = getCityChannelGuide(cityName);
  const activeNorm = normalizeChannelCity(cityName) || guide.city;
  const ctaCity = activeNorm && activeNorm !== "当前城市" ? activeNorm : "";
  const isThisLoading = Boolean(loadingCity && normalizeChannelCity(loadingCity) === activeNorm);
  const isThisGenerating = Boolean(generatingCity && normalizeChannelCity(generatingCity) === activeNorm);
  const isAnyGenerating = Boolean(generatingCity);
  const hasStrictErr = Boolean(strictLockError && normalizeChannelCity(strictLockError.city) === activeNorm);

  // 顶部折叠态 summary 徽标（保持精简不增高折叠态！）
  let summaryBadge = guide.badge || "渠道参考";
  if (guide.isCustomShared) {
    summaryBadge = guide.localOnly
      ? "本机定制图谱"
      : guide.isExpired
        ? "共享图谱 · 待刷新"
        : "全站定制共享";
  } else if (guide.isDynamicBase) {
    summaryBadge = "动态实测基础版";
  } else if (guide.isBuiltin8) {
    summaryBadge = guide.badge || "人工实测精编";
  }

  // 状态条徽标
  let statusPillLabel = "通用参考 · 可联网定制";
  let statusPillTone = "is-generic";
  if (guide.isCustomShared) {
    if (guide.localOnly) {
      statusPillLabel = "本机定制图谱 · 30天有效";
      statusPillTone = "is-shared";
    } else if (guide.isExpired) {
      statusPillLabel = "全站定制共享 · 已过期可刷新";
      statusPillTone = "is-expired";
    } else {
      statusPillLabel = "全站定制共享 · 30天有效";
      statusPillTone = "is-shared";
    }
  } else if (guide.isBuiltin8) {
    statusPillLabel = "人工实测精编";
    statusPillTone = "is-curated";
  } else if (guide.isDynamicBase) {
    statusPillLabel = "动态实测基础版 · 0 Token";
    statusPillTone = "is-dynamic";
  }

  // 双组城市快选胶囊
  const sharedList = Array.isArray(sharedCities) ? sharedCities : getCachedSharedChannelCities();
  const sharedSwitcherHtml =
    showCitySwitcher && sharedList.length > 0
      ? `
      <div class="ccm-switcher ccm-shared-switcher" role="group" aria-label="全站已定制小城快捷切换">
        <span class="ccm-switcher-lbl">全站已定制小城 <em class="ccm-shared-count tabular">${sharedList.length}</em></span>
        <div class="ccm-switcher-chips">
          ${sharedList
            .slice(0, 24)
            .map((item) => {
              const ct = normalizeChannelCity(item.city);
              const isAct = activeNorm === ct;
              const subHint = item.local_only
                ? "本机"
                : item.evidence_count > 0
                  ? `${item.evidence_count}证`
                  : formatShortDate(item.verified_date);
              const tip = `${ct}${item.province ? `（${item.province}）` : ""} · ${item.local_only ? "本机保存" : `全站共享 · 浏览 ${item.view_count || 1}`}${item.verified_date ? ` · 核验 ${item.verified_date}` : ""} · 0 Token 秒开`;
              return `<button type="button" class="ccm-city-chip ccm-shared-chip${isAct ? " active" : ""}" data-ccm-city="${escHtml(ct)}" title="${escHtml(tip)}">${escHtml(ct)}${subHint ? `<span class="ccm-shared-meta tabular">${escHtml(subHint)}</span>` : ""}</button>`;
            })
            .join("")}
        </div>
      </div>
    `
      : "";

  const switcherHtml = showCitySwitcher
    ? `
      <div class="ccm-switchers-wrap">
        <div class="ccm-switcher" role="group" aria-label="人工精编 8 城渠道地图">
          <span class="ccm-switcher-lbl">人工精编 8 城</span>
          <div class="ccm-switcher-chips">
            ${COVERED_CHANNEL_CITIES.map((ct) => {
              const isAct = activeNorm === ct;
              return `<button type="button" class="ccm-city-chip${isAct ? " active" : ""}" data-ccm-city="${escHtml(ct)}">${escHtml(ct)}</button>`;
            }).join("")}
          </div>
        </div>
        ${sharedSwitcherHtml}
      </div>
    `
    : "";

  // 实测与状态条指标胶囊
  const statusChips = [];
  if (guide.verifiedSourcesCount > 0) {
    statusChips.push(`<span class="ccm-stat-pill is-verified tabular">本站实测真源 ${guide.verifiedSourcesCount} 个</span>`);
  }
  if (guide.candidatesInPool > 0) {
    statusChips.push(`<span class="ccm-stat-pill tabular">已入库本地 ${guide.candidatesInPool} 人</span>`);
  }
  if (guide.evidenceCount > 0) {
    statusChips.push(`<span class="ccm-stat-pill tabular">公开佐证 ${guide.evidenceCount} 条</span>`);
  }
  if (guide.isCustomShared && (guide.modelUsed || guide.requestedModel)) {
    const routeTxt = formatModelPairText(guide.requestedModel, guide.modelUsed, {
      fallbackUsed: guide.fallbackUsed,
      sameFamilyAlias: guide.sameFamilyAlias,
    });
    if (routeTxt) {
      statusChips.push(`<span class="ccm-stat-pill is-model tabular" title="本次定制实际使用的 AI 模型路由">${escHtml(routeTxt)}</span>`);
    }
  }
  if (guide.isCustomShared && guide.expiresAt) {
    const remDays = computeRemainingDays(guide.expiresAt);
    if (remDays !== null) {
      statusChips.push(
        remDays > 0
          ? `<span class="ccm-stat-pill tabular">剩余有效 ${remDays} 天</span>`
          : `<span class="ccm-stat-pill is-warn tabular">共享缓存已过期</span>`
      );
    }
  }
  if (guide.feedbackFlags > 0) {
    statusChips.push(`<span class="ccm-stat-pill is-warn tabular">待核验反馈 ${guide.feedbackFlags}</span>`);
  }

  const statusStripHtml = `
    <div class="ccm-status-strip">
      <span class="ccm-status-badge ${statusPillTone}">${escHtml(statusPillLabel)}</span>
      ${statusChips.join("")}
    </div>
  `;

  // 定制检索行动条（CTA 区） / 生成中 / 严格锁模诊断条
  let actionAreaHtml = "";
  if (isThisGenerating) {
    actionAreaHtml = `
      <div class="ccm-progress-bar" role="status" aria-live="polite">
        <span class="ccm-spinner" aria-hidden="true"></span>
        <span>${escHtml(generatingText || `正在检索「${guide.city}」当地公开渠道与避坑信息并提炼…`)}</span>
      </div>
    `;
  } else {
    const diagParts = [];
    if (hasStrictErr) {
      const reqDisp = strictLockError.requestedModel || fastModelLabel || "所选模型";
      diagParts.push(`
        <div class="ccm-diag-alert is-strict-lock" role="alert">
          <div class="ccm-diag-copy">
            <strong>严格锁模拦截 · ${escHtml(reqDisp)} 暂不可用</strong>
            <span>${escHtml(strictLockError.error || "严格锁模已阻止静默替换模型，可一键临时切自动调度重试或更换轻量槽模型。")}</span>
          </div>
          <div class="ccm-diag-actions">
            <button type="button" class="btn btn-primary btn-xs" data-ccm-retry-auto="${escHtml(guide.city)}"${isAnyGenerating ? " disabled" : ""}>⚡ 临时切平台自动调度重试</button>
            <button type="button" class="btn btn-outline btn-xs" data-ccm-open-model="fast">切换模型</button>
          </div>
        </div>
      `);
    } else if (errorMessage) {
      diagParts.push(`
        <div class="ccm-diag-alert is-error" role="alert">
          <div class="ccm-diag-copy">
            <strong>定制未完成</strong>
            <span>${escHtml(errorMessage)}</span>
          </div>
          <div class="ccm-diag-actions">
            <button type="button" class="btn btn-outline btn-xs" data-ccm-open-model="fast">查看 AI 引擎配置</button>
          </div>
        </div>
      `);
    }

    const shouldShowProminentCta =
      Boolean(ctaCity) &&
      (!guide.isBuiltin8 && (!guide.isCustomShared || guide.isExpired || guide.feedbackFlags > 0));

    if (shouldShowProminentCta) {
      const ctaTitle = guide.isExpired
        ? `「${guide.city}」定制图谱已过 30 天有效期，可一键联网重新核验`
        : guide.feedbackFlags > 0
          ? `「${guide.city}」收到待核验纠错反馈，可联网重新检索更新`
          : `联网定制「${guide.city}」专属渠道地图与本地避坑指南`;
      const btnText = aiReady
        ? `✨ 联网 AI 定制「${guide.city}」渠道地图与避坑指南`
        : `登录从简账号 · 定制本城深度图谱`;
      const forceRefreshAttr = guide.isExpired || guide.feedbackFlags > 0 ? "1" : "0";
      diagParts.push(`
        <div class="ccm-custom-cta-bar">
          <div class="ccm-cta-copy">
            <div class="ccm-cta-title">${escHtml(ctaTitle)}</div>
            <div class="ccm-cta-meta">
              <span>轻量槽：<strong>${escHtml(fastModelLabel || "平台自动调度")}</strong></span>
              <button type="button" class="ccm-inline-link-btn" data-ccm-open-model="fast">切换模型</button>
              <span class="ccm-cta-dot" aria-hidden="true">·</span>
              <span>消耗本人从简额度，生成后全城共享 30 天</span>
            </div>
          </div>
          <button type="button" class="btn btn-primary btn-xs ccm-cta-btn" data-ccm-generate="${escHtml(guide.city)}" data-ccm-force-refresh="${forceRefreshAttr}"${isAnyGenerating ? " disabled" : ""}>
            ${escHtml(btnText)}
          </button>
        </div>
      `);
    }

    actionAreaHtml = diagParts.join("");
  }

  // 渠道卡片列表（带 source_tag 可信度微标与 evidence_note）
  const sectionsHtml = (guide.sections || [])
    .map((sec) => {
      const cardsHtml = (sec.items || [])
        .map((item) => {
          const sourceBadgeHtml = renderSourceTagBadge(item.source_tag);
          const evidenceNoteHtml = item.evidence_note
            ? `<div class="ccm-evidence-note">${escHtml(item.evidence_note)}</div>`
            : "";
          return `
          <article class="ccm-item-card tone-${escHtml(sec.tone || "public")}">
            <div class="ccm-item-head">
              <strong class="ccm-item-name">${escHtml(item.name)}</strong>
              <div class="ccm-item-badges">
                ${sourceBadgeHtml}
                <span class="ccm-cat-pill tone-${escHtml(sec.tone || "public")}">${escHtml(item.category)}</span>
              </div>
            </div>
            ${evidenceNoteHtml}
            <dl class="ccm-item-meta">
              <div class="ccm-meta-row">
                <dt>适用人群</dt>
                <dd>${escHtml(item.audience)}</dd>
              </div>
              <div class="ccm-meta-row">
                <dt>认证门槛</dt>
                <dd>${escHtml(item.verification)}</dd>
              </div>
              <div class="ccm-meta-row is-caution">
                <dt>付费 / 避坑</dt>
                <dd>${escHtml(item.caution)}</dd>
              </div>
            </dl>
          </article>
        `;
        })
        .join("");

      return `
        <div class="ccm-section">
          <div class="ccm-sec-head">
            <span class="ccm-sec-dot tone-${escHtml(sec.tone || "public")}" aria-hidden="true"></span>
            <h4 class="ccm-sec-title">${escHtml(sec.title)}</h4>
          </div>
          <div class="ccm-items-grid">${cardsHtml}</div>
        </div>
      `;
    })
    .join("");

  const redlinesHtml = (guide.redlines || [])
    .map((line) => `<li>${escHtml(line)}</li>`)
    .join("");

  const countySnippet =
    Array.isArray(guide.counties) && guide.counties.length > 0
      ? ` · 覆盖 ${guide.counties.slice(0, 4).join("、")}${guide.counties.length > 4 ? " 等" : ""}`
      : "";
  const geoSuffix = guide.province ? `${guide.province}${countySnippet}` : countySnippet.replace(/^ · /, "");

  const showFooterSubActions = Boolean(ctaCity) && (guide.isCustomShared || guide.isBuiltin8);
  const footerSubActionsHtml = showFooterSubActions
    ? `
      <div class="ccm-footer-sub-actions">
        <button type="button" class="ccm-subtle-btn" data-ccm-generate="${escHtml(guide.city)}" data-ccm-force-refresh="1"${isAnyGenerating ? " disabled" : ""} title="使用本人轻量槽模型联网重新核验并刷新本城图谱">
          重新核验刷新
        </button>
        ${
          guide.isCustomShared && !guide.localOnly
            ? `<button type="button" class="ccm-subtle-btn${feedbackSent ? " is-done" : ""}" data-ccm-feedback="${escHtml(guide.city)}"${feedbackSent ? " disabled" : ""}>${feedbackSent ? "✓ 已标记待核验" : "反馈内容有误"}</button>`
            : ""
        }
      </div>
    `
    : "";

  return `
    <details id="${escHtml(mountId)}" class="ccm-details${compact ? " is-compact" : ""}" data-ccm-active-city="${escHtml(guide.city)}" data-ccm-scope="${escHtml(scope)}"${defaultOpen ? " open" : ""}>
      <summary class="ccm-summary">
        <div class="ccm-summary-left">
          <span class="ccm-map-icon" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" />
              <line x1="8" y1="2" x2="8" y2="18" />
              <line x1="16" y1="6" x2="16" y2="22" />
            </svg>
          </span>
          <span class="ccm-summary-title">${escHtml(guide.city)}渠道地图与避坑指南</span>
          <span class="ccm-summary-badge">${escHtml(summaryBadge)}</span>
        </div>
        <div class="ccm-summary-right">
          <span class="ccm-summary-meta tabular hide-xs">核验 ${escHtml(guide.verifiedDate)} · 零商业返佣外链</span>
          <span class="ccm-summary-chevron" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
          </span>
        </div>
      </summary>

      <div class="ccm-body">
        <div class="ccm-search-bar">
          <form class="ccm-search-form" data-ccm-search-form="${escHtml(scope)}">
            <input
              type="text"
              class="ccm-search-input"
              name="ccm_city_query"
              placeholder="输入任意地级市/县级市，如 绵阳、宜昌、苏州、泉州…"
              autocomplete="off"
              aria-label="输入任意城市查询渠道地图"
            />
            <button type="submit" class="btn btn-primary btn-xs ccm-search-btn"${isThisLoading ? " disabled" : ""}>
              ${isThisLoading ? "查询中…" : "查询渠道地图"}
            </button>
          </form>
          ${isThisLoading ? `<span class="ccm-loading-hint" role="status">正在读取「${escHtml(guide.city)}」本地实测数据与共享图谱…</span>` : ""}
        </div>

        ${switcherHtml}

        ${statusStripHtml}

        <div class="ccm-intro-row">
          <p class="ccm-subtitle">${escHtml(guide.subtitle)}${geoSuffix ? ` <span class="ccm-geo-note">（${escHtml(geoSuffix)}）</span>` : ""}</p>
          <span class="ccm-neutral-tag">纯信息参考 · 零外链返佣</span>
        </div>

        ${actionAreaHtml}

        <div class="ccm-sections-stack">
          ${sectionsHtml}
        </div>

        <div class="ccm-redline-box" role="note" aria-label="${escHtml(guide.city)}避坑红线与维权锚点">
          <div class="ccm-redline-head">
            <strong>${escHtml(guide.city)}避坑红线与本地维权锚点</strong>
            <span class="ccm-rights-pill tabular">维权通道：${escHtml(guide.rightsAnchor)}</span>
          </div>
          <ul class="ccm-redline-list">${redlinesHtml}</ul>
        </div>

        <div class="ccm-footer-cta">
          <div class="ccm-footer-left">
            <div class="ccm-footer-note tabular">
              核验日期：${escHtml(guide.verifiedDate)} · 仅基于公开信息与实测边界整理，若某渠道门槛或规则变动欢迎反馈纠错。
            </div>
            ${footerSubActionsHtml}
          </div>
          <button type="button" class="btn btn-primary btn-xs ccm-import-cta-btn" data-open-external-import="${escHtml(ctaCity)}">
            外部看到心仪对象？粘贴简介 → AI 背调 / 横向 PK
          </button>
        </div>
      </div>
    </details>
  `;
}
