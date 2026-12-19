// 寻缘雷达 MatchRadar V5.9.0 — 登录专属定制相亲报告 + 脱敏只读分享页服务端模块
// 零外部依赖，兼容 Node.js 与 oc-site Fullstack Worker（纯 Web Crypto API）
// 安全红线：绝不兜底站长 AI Key · 100% PII 脱敏 · 剥离 T3 商业婚恋外链 · 128-bit vault_token 防 IDOR

const REPORT_VERSION = "5.9.0";
const MAX_SHARE_PAYLOAD_BYTES = 180 * 1024; // 180 KiB
const MAX_CANDIDATES_INPUT = 12;
const SHARE_TOKEN_RE = /^shr_[a-f0-9]{24,48}$/;
const REPORT_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;

const VALID_TEMPLATES = new Set([
  "comprehensive",
  "shortlist_deep",
  "family_brief",
  "action_30d",
  "market_pivot",
]);

const VALID_TONES = new Set(["rational", "warm", "family"]);

const ALL_SECTIONS = [
  "market_pos",
  "what_if",
  "candidates",
  "channels",
  "icebreakers",
  "roadmap",
];
const VALID_SECTIONS = new Set(ALL_SECTIONS);

const TEMPLATE_META = {
  comprehensive: {
    label: "全方位脱单诊断与策略全书",
    focus: "完整覆盖同城市场定位、条件弹性模拟、精选候选对比推演、低成本高真实度渠道组合、破冰开场与 30 天行动路线。",
  },
  shortlist_deep: {
    label: "同城精选候选深度推演",
    focus: "聚焦候选人双向契合度差异、S/A/Watch 分层排序、每位嘉宾的重点核实项与个性化高回复率开场白。",
  },
  family_brief: {
    label: "父母/亲友参谋脱敏简报",
    focus: "用通俗稳重、长辈易于理解的表达总结当前优势、现实择偶门槛与安全相亲渠道，帮助家庭达成共识。",
  },
  action_30d: {
    label: "破冰沟通与 30 天行动路线",
    focus: "侧重可落地的开场白模板、初次见面核实清单、每周联系与复盘节奏，把抽象择偶焦虑转化为可执行行动。",
  },
  market_pivot: {
    label: "择偶条件体检与换城/放宽模拟",
    focus: "深入拆解导致匹配池偏窄的瓶颈条件，结合 What-If 杠杆给出条件校准或跨城/周边拓展的可行方案。",
  },
};

const TONE_META = {
  rational: "客观、克制、数据驱动的婚恋战略顾问语气（结论先行、直击关键瓶颈、避免空泛鸡汤）",
  warm: "温和、真诚、有同理心且建设性的挚友参谋语气（先肯定亮点再温柔给建议、减轻相亲焦虑）",
  family: "稳重、清晰、方便父母与亲友共同阅读的家庭参谋语气（少用生僻英文缩写，强调务实与安全底线）",
};

const BLOCKED_DOMAINS_FALLBACK = [
  "zhenai.com",
  "jiayuan.com",
  "baihe.com",
  "marry5.com",
  "tantanapp.com",
  "soulapp.cn",
  "yike.com",
];

const BLOCKED_DOMAIN_URL_RE =
  /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:zhenai\.com|jiayuan\.com|baihe\.com|marry5\.com|tantanapp\.com|soulapp\.cn|yike\.com)(?:\/[^\s<>"'`，。；！？、）】\]]*)?/gi;

const GENERIC_URL_RE = /https?:\/\/[^\s<>"'`，。；！？、）】\]]+/gi;

const URL_FIELD_KEYS = new Set([
  "source_url",
  "url",
  "href",
  "link",
  "detail_url",
  "detail_href",
  "origin_url",
]);

const PRIVATE_SHARE_STRIP_KEYS = new Set([
  "user_notes",
  "private_notes",
  "raw_notes",
  "owner_sub",
  "owner_sub_hash",
  "owner_name",
  "vault_token",
  "vault_token_hash",
]);

/* ==================== Web Crypto 工具（无 node:crypto 依赖） ==================== */
export function generateRandomHex(byteLen = 16) {
  const bytes = new Uint8Array(Math.max(8, Math.min(64, Number(byteLen) || 16)));
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export async function sha256Hex(input) {
  const text = String(input ?? "");
  const data = new TextEncoder().encode(text);
  const hashBuf = await globalThis.crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(hashBuf);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function timingSafeEqualHex(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  if (!sa || !sb || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

/* ==================== PII 脱敏与 T3 商业婚恋外链剥离 ==================== */
function fallbackMaskSensitiveText(text) {
  if (!text) return "";
  let out = String(text);
  out = out.replace(
    /(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g,
    "[已脱敏]"
  );
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[已脱敏]");
  out = out.replace(
    /((?:手机号?|联系电话|联系方式|电话|座机|Tel)\s*[:：是为]?\s*)(?:\+?86[-\s]?)?(?:1[3-9]\d[\s-]?\d{4}[\s-]?\d{4}|0\d{2,3}[-\s]?\d{7,8})/gi,
    "$1[已脱敏]"
  );
  out = out.replace(/(?<!\d)1[3-9]\d[\s.-]?\d{4}[\s.-]?\d{4}(?!\d)/g, "[已脱敏]");
  out = out.replace(
    /((?:微信号?|微信|V信|v信|VX|vx|WeChat|wechat|wx|WX|加V|加v|加微)\s*[:：是为号\+＋]?\s*)([A-Za-z0-9_][A-Za-z0-9_-]{3,23})/g,
    "$1[已脱敏]"
  );
  out = out.replace(/((?:^|[\s，。；,;])(?:v|V)\s*[:：]\s*)([A-Za-z0-9_][A-Za-z0-9_-]{3,23})/g, "$1[已脱敏]");
  out = out.replace(/((?:QQ号?|qq号?|扣扣|企鹅号?|Q|q)\s*[:：是为号]?\s*)(\d{5,12})/g, "$1[已脱敏]");
  return out;
}

function fallbackIsBlockedCommercial(url = "", extraText = "") {
  const combined = `${String(url || "")} ${String(extraText || "")}`.toLowerCase();
  for (const dom of BLOCKED_DOMAINS_FALLBACK) {
    if (combined.includes(dom)) return true;
  }
  return false;
}

export function sanitizeReportText(
  raw,
  { maskSensitiveText = fallbackMaskSensitiveText, isBlockedCommercial = fallbackIsBlockedCommercial, maxLen = 2000 } = {}
) {
  if (raw === null || raw === undefined) return "";
  let s = String(raw);
  if (!s) return "";

  // 1) 复用 api.mjs 核心 PII 脱敏
  s = maskSensitiveText(s);

  // 2) 补强独立微信号/VX 变体（如裸写 wx_secret99 / wxid_xxx / vx_xxx）
  s = s.replace(/(?<![A-Za-z0-9])(?:wxid_|wx_|vx_)[A-Za-z0-9_-]{3,24}\b/gi, "[已脱敏]");
  s = s.replace(
    /((?:微信号?|微信|V信|v信|VX|vx|WeChat|wechat|wx|WX|加V|加v|加微)\s*[:：是为号\+＋]?\s*)([A-Za-z0-9_][A-Za-z0-9_-]{3,23})/g,
    "$1[已脱敏]"
  );

  // 3) 剥离所有命中 T3 商业婚恋站的完整 URL（优先调用 api.mjs isBlockedCommercial）
  s = s.replace(GENERIC_URL_RE, (matchedUrl) => {
    if (isBlockedCommercial(matchedUrl, "")) {
      return "[已拦截商业外链]";
    }
    return matchedUrl;
  });

  // 4) 剥离裸域名或带路径的 T3 商业站引用
  s = s.replace(BLOCKED_DOMAIN_URL_RE, "[已拦截商业外链]");

  // 5) 非避雷/免责上下文中的商业婚恋品牌推广词脱敏
  if (isBlockedCommercial("", s)) {
    s = s.replace(/(?:珍爱网|世纪佳缘|百合网)/g, "商业婚恋平台");
  }

  if (s.trim() === "[已拦截商业外链]") {
    return "";
  }
  if (maxLen > 0 && s.length > maxLen) {
    s = s.slice(0, maxLen);
  }
  return s;
}

export function sanitizeReportUrl(rawUrl, isBlockedCommercial = fallbackIsBlockedCommercial) {
  const s = String(rawUrl || "").trim();
  if (!s) return "";
  if (isBlockedCommercial(s, "")) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.toString().slice(0, 500);
  } catch (_) {
    return "";
  }
}

export function sanitizeReportDeep(
  value,
  {
    maskSensitiveText = fallbackMaskSensitiveText,
    isBlockedCommercial = fallbackIsBlockedCommercial,
    stripPrivateKeys = false,
    depth = 0,
  } = {}
) {
  if (depth > 12) return null;
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return sanitizeReportText(value, { maskSensitiveText, isBlockedCommercial, maxLen: 4000 });
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 80).map((item) =>
      sanitizeReportDeep(item, {
        maskSensitiveText,
        isBlockedCommercial,
        stripPrivateKeys,
        depth: depth + 1,
      })
    );
  }
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      if (stripPrivateKeys && PRIVATE_SHARE_STRIP_KEYS.has(k)) continue;
      if (URL_FIELD_KEYS.has(k.toLowerCase()) && typeof v === "string") {
        out[k] = sanitizeReportUrl(v, isBlockedCommercial);
        continue;
      }
      out[k] = sanitizeReportDeep(v, {
        maskSensitiveText,
        isBlockedCommercial,
        stripPrivateKeys,
        depth: depth + 1,
      });
    }
    return out;
  }
  return null;
}

/* ==================== SQLite 建表（幂等） ==================== */
export async function ensureCustomReportTables(db) {
  if (!db?.ready) return;
  const ddl = `
    CREATE TABLE IF NOT EXISTS user_custom_reports (
      report_id TEXT PRIMARY KEY,
      vault_token_hash TEXT NOT NULL,
      owner_sub_hash TEXT NOT NULL,
      owner_label TEXT DEFAULT '',
      title TEXT NOT NULL,
      template_id TEXT NOT NULL,
      city TEXT NOT NULL,
      engine_mode TEXT NOT NULL,
      model_used TEXT DEFAULT '',
      tokens_used INTEGER DEFAULT 0,
      report_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_user_custom_reports_owner ON user_custom_reports(owner_sub_hash);
    CREATE INDEX IF NOT EXISTS idx_user_custom_reports_created ON user_custom_reports(created_at);

    CREATE TABLE IF NOT EXISTS shared_custom_reports (
      share_token TEXT PRIMARY KEY,
      report_id TEXT NOT NULL,
      vault_token_hash TEXT NOT NULL,
      title TEXT NOT NULL,
      city TEXT NOT NULL,
      template_id TEXT NOT NULL,
      report_json TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked INTEGER DEFAULT 0,
      view_count INTEGER DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_shared_custom_reports_expires ON shared_custom_reports(expires_at);
    CREATE INDEX IF NOT EXISTS idx_shared_custom_reports_report_id ON shared_custom_reports(report_id);
  `;
  await db.exec(ddl);
}

/* ==================== 输入清洗与 Prompt 构建 ==================== */
function clampNum(v, min, max, fallback = null) {
  if (v === null || v === undefined || v === "") return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function cleanStrList(arr, maxItems, maxLen, helpers) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const item of arr) {
    if (out.length >= maxItems) break;
    const s = sanitizeReportText(
      typeof item === "string" ? item : item && typeof item === "object" ? JSON.stringify(item) : "",
      { ...helpers, maxLen }
    ).trim();
    if (s) out.push(s);
  }
  return out;
}

function sanitizeGenerateInput(body, helpers) {
  const templateId = VALID_TEMPLATES.has(String(body?.template_id || "").trim())
    ? String(body.template_id).trim()
    : "comprehensive";
  const tone = VALID_TONES.has(String(body?.tone || "").trim())
    ? String(body.tone).trim()
    : "rational";

  const rawSections = Array.isArray(body?.sections) ? body.sections : [];
  const sections = rawSections
    .map((s) => String(s || "").trim())
    .filter((s) => VALID_SECTIONS.has(s));
  const finalSections = sections.length > 0 ? Array.from(new Set(sections)) : [...ALL_SECTIONS];

  const rawProfile = body?.profile_summary && typeof body.profile_summary === "object" ? body.profile_summary : {};
  const rawMarket = body?.market_position && typeof body.market_position === "object" ? body.market_position : {};
  const rawChannel = body?.channel_summary && typeof body.channel_summary === "object" ? body.channel_summary : {};

  const city =
    sanitizeReportText(body?.city || rawProfile.city || rawMarket.city || rawChannel.city || "全国", {
      ...helpers,
      maxLen: 24,
    }).trim() || "全国";

  const defaultTitle = `${city}·${TEMPLATE_META[templateId]?.label || "专属定制相亲报告"}`;
  const title =
    sanitizeReportText(body?.title || defaultTitle, { ...helpers, maxLen: 80 }).trim() || defaultTitle;

  const userNotes = sanitizeReportText(body?.user_notes || "", { ...helpers, maxLen: 800 }).trim();
  const ownerSub = String(body?.owner_sub || "").trim().slice(0, 128);
  const ownerName = sanitizeReportText(body?.owner_name || "", { ...helpers, maxLen: 40 }).trim();

  const profileSummary = {
    gender: ["M", "F"].includes(String(rawProfile.gender || "").toUpperCase())
      ? String(rawProfile.gender).toUpperCase()
      : "U",
    age: clampNum(rawProfile.age, 18, 80, null),
    city: sanitizeReportText(rawProfile.city || city, { ...helpers, maxLen: 24 }).trim() || city,
    height_cm: clampNum(rawProfile.height_cm, 130, 220, null),
    education: sanitizeReportText(rawProfile.education || "", { ...helpers, maxLen: 24 }).trim(),
    income_label: sanitizeReportText(rawProfile.income_label || "", { ...helpers, maxLen: 36 }).trim(),
    target_summary: sanitizeReportText(rawProfile.target_summary || "", { ...helpers, maxLen: 240 }).trim(),
  };

  const marketPosition = {
    city: sanitizeReportText(rawMarket.city || city, { ...helpers, maxLen: 24 }).trim() || city,
    peer_count: clampNum(rawMarket.peer_count, 0, 1000000, 0),
    overall_percentile: clampNum(rawMarket.overall_percentile, 0, 100, null),
    dimensions: Array.isArray(rawMarket.dimensions)
      ? rawMarket.dimensions.slice(0, 10).map((d) => sanitizeReportDeep(d, helpers))
      : [],
    what_if: Array.isArray(rawMarket.what_if)
      ? rawMarket.what_if.slice(0, 10).map((w) => sanitizeReportDeep(w, helpers))
      : [],
  };

  const rawCandidates = Array.isArray(body?.candidates) ? body.candidates.slice(0, MAX_CANDIDATES_INPUT) : [];
  const candidates = rawCandidates
    .filter((c) => c && typeof c === "object")
    .map((c, idx) => {
      const fp = sanitizeReportText(c.fp || c.fingerprint || `cand_${idx + 1}`, { ...helpers, maxLen: 64 }).trim();
      const nick = sanitizeReportText(c.nick || c.code_name || `候选${idx + 1}`, { ...helpers, maxLen: 32 }).trim();
      const cleanUrl = sanitizeReportUrl(c.source_url, helpers.isBlockedCommercial);
      return {
        fp: fp || `cand_${idx + 1}`,
        nick: nick || `候选${idx + 1}`,
        age: clampNum(c.age, 18, 80, null),
        height_cm: clampNum(c.height_cm, 130, 220, null),
        weight_kg: clampNum(c.weight_kg, 30, 180, null),
        edu: sanitizeReportText(c.edu || c.education || "", { ...helpers, maxLen: 24 }).trim(),
        job: sanitizeReportText(c.job || c.occupation || "", { ...helpers, maxLen: 40 }).trim(),
        city: sanitizeReportText(c.city || city, { ...helpers, maxLen: 24 }).trim(),
        district: sanitizeReportText(c.district || "", { ...helpers, maxLen: 24 }).trim(),
        mutual_score: clampNum(c.mutual_score, 0, 100, null),
        forward_score: clampNum(c.forward_score, 0, 100, null),
        reverse_score: clampNum(c.reverse_score, 0, 100, null),
        source: sanitizeReportText(c.source || c.source_platform || "", { ...helpers, maxLen: 40 }).trim(),
        source_url: cleanUrl,
        risk_level: sanitizeReportText(c.risk_level || "low", { ...helpers, maxLen: 16 }).trim() || "low",
        is_external: Boolean(c.is_external),
        intro: sanitizeReportText(c.intro || c.self_intro || "", { ...helpers, maxLen: 220 }).trim(),
      };
    });

  const channelSummary = {
    city: sanitizeReportText(rawChannel.city || city, { ...helpers, maxLen: 24 }).trim() || city,
    top_channels: Array.isArray(rawChannel.top_channels)
      ? rawChannel.top_channels.slice(0, 8).map((ch) => sanitizeReportDeep(ch, helpers))
      : [],
    pitfalls: cleanStrList(rawChannel.pitfalls, 8, 160, helpers),
  };

  return {
    template_id: templateId,
    tone,
    title,
    city,
    sections: finalSections,
    user_notes: userNotes,
    owner_sub: ownerSub,
    owner_name: ownerName,
    profile_summary: profileSummary,
    market_position: marketPosition,
    candidates,
    channel_summary: channelSummary,
  };
}

function buildCustomReportPrompts(input) {
  const tpl = TEMPLATE_META[input.template_id] || TEMPLATE_META.comprehensive;
  const toneDesc = TONE_META[input.tone] || TONE_META.rational;

  const system = [
    "你是寻缘雷达 MatchRadar V5.9.0 首席婚恋数据分析师与个人脱单战略顾问。",
    "你必须严格输出单个合法 JSON 对象，不得包含任何 Markdown 代码块以外的闲聊文字。",
    "安全与隐私红线（绝对遵守）：",
    "1. 严禁输出任何手机号、微信号、QQ号、邮箱、身份证号或真实姓名。",
    "2. 严禁推荐或输出高诉商业婚恋外链、付费红娘推广链接或任何涉诉商业站域名。",
    "3. 严禁编造输入中不存在的候选人 fp 或虚假事实；如某部分样本不足，请坦诚说明并给出可执行补充策略。",
  ].join("\n");

  const payloadContext = {
    template_id: input.template_id,
    template_label: tpl.label,
    template_focus: tpl.focus,
    tone: input.tone,
    tone_style: toneDesc,
    title: input.title,
    city: input.city,
    enabled_sections: input.sections,
    user_notes: input.user_notes || "无额外补充",
    profile_summary: input.profile_summary,
    market_position: input.market_position,
    candidates: input.candidates.map(({ source_url, ...rest }) => rest),
    channel_summary: input.channel_summary,
  };

  const schemaExample = {
    title: input.title,
    subtitle: "一句话精准副标题（点出核心策略方向）",
    executive_summary: "120-220字核心诊断总览，先给结论再给行动抓手",
    core_diagnosis: {
      positioning_verdict: "基于城市同龄池分位与条件的定位判词（60-120字）",
      strengths: ["核心优势1（结合真实数据）", "核心优势2", "核心优势3"],
      bottlenecks: ["关键瓶颈或隐性阻力1", "关键瓶颈2"],
      calibration_advice: ["可执行条件校准建议1", "可执行建议2", "可执行建议3"],
    },
    what_if_insights: [
      { lever: "条件调整杠杆", impact: "预计对同城匹配池与互选率的影响", recommendation: "是否建议采纳及理由" },
    ],
    candidate_picks: [
      {
        fp: "严格沿用输入候选人的 fp",
        nick: "严格沿用输入候选人的 nick",
        tier: "S 或 A 或 Watch",
        match_reason: "双向契合点分析（40-80字）",
        verify_points: ["初次接触/见面需重点核实的事实点1", "核实点2"],
        icebreaker: "结合对方资料定制的高回复率开场白（30-70字）",
      },
    ],
    channel_strategy: {
      primary_combo: ["优先主力渠道1（含实操打法）", "主力渠道2", "补充渠道3"],
      weekly_rhythm: "每周投入时间与筛选/约见节奏建议（50-100字）",
      avoid_rules: ["避坑红线1", "避坑红线2", "避坑红线3"],
    },
    icebreaker_playbook: {
      opening_templates: [
        { style: "轻松自然型", script: "可直接复制使用的开场白模板" },
        { style: "真诚直球型", script: "可直接复制使用的开场白模板" },
        { style: "细节共鸣型", script: "可直接复制使用的开场白模板" },
      ],
      first_date_checklist: ["初次见面选址/时长/预算与安全核实要点1", "要点2", "要点3", "要点4"],
    },
    roadmap_30d: [
      { week: "第1周", focus: "本周核心目标", actions: ["具体动作1", "具体动作2", "具体动作3"] },
      { week: "第2周", focus: "本周核心目标", actions: ["具体动作1", "具体动作2", "具体动作3"] },
      { week: "第3周", focus: "本周核心目标", actions: ["具体动作1", "具体动作2", "具体动作3"] },
      { week: "第4周", focus: "本周核心目标", actions: ["具体动作1", "具体动作2", "具体动作3"] },
    ],
    safety_note: "反诈防杀猪盘、隐私保护与理性见面安全提示",
  };

  const prompt = [
    `请根据以下脱敏结构化输入数据，为用户定制一份高质量、杂志级可读的中文相亲分析报告。`,
    `报告模板：「${tpl.label}」（${tpl.focus}）`,
    `行文语气：${toneDesc}`,
    `重点开启章节：${input.sections.join(", ")}（所有 JSON 字段均需完整返回；对重点章节给出更充分、具体的个性化分析，对候选人列表至少推演其中最值得关注的 3-6 位，若候选人为空则 candidate_picks 返回空数组 []）。`,
    `\n【输入数据（已脱敏）】\n${JSON.stringify(payloadContext)}`,
    `\n【严格输出 JSON 结构示例】\n${JSON.stringify(schemaExample)}`,
  ].join("\n");

  return { system, prompt };
}

/* ==================== 输出 JSON 严格规范化 ==================== */
export function normalizeCustomReportPayload(
  raw,
  context,
  {
    maskSensitiveText = fallbackMaskSensitiveText,
    isBlockedCommercial = fallbackIsBlockedCommercial,
    engineMode = "platform_sso_ai",
  } = {}
) {
  const helpers = { maskSensitiveText, isBlockedCommercial };
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const tpl = TEMPLATE_META[context.template_id] || TEMPLATE_META.comprehensive;

  const str = (v, fallback = "", maxLen = 600) => {
    const cleaned = sanitizeReportText(v ?? "", { ...helpers, maxLen }).trim();
    return cleaned || sanitizeReportText(fallback, { ...helpers, maxLen }).trim();
  };

  const strArr = (arr, maxItems = 6, maxLen = 220) => cleanStrList(arr, maxItems, maxLen, helpers);

  const rawDiag = obj.core_diagnosis && typeof obj.core_diagnosis === "object" ? obj.core_diagnosis : {};
  const coreDiagnosis = {
    positioning_verdict: str(
      rawDiag.positioning_verdict,
      `基于${context.city}同城样本池画像，建议先聚焦核心硬指标并保持务实沟通节奏。`,
      400
    ),
    strengths: strArr(rawDiag.strengths, 6, 180),
    bottlenecks: strArr(rawDiag.bottlenecks, 6, 180),
    calibration_advice: strArr(rawDiag.calibration_advice, 6, 200),
  };

  const rawWhatIf = Array.isArray(obj.what_if_insights) ? obj.what_if_insights : [];
  const whatIfInsights = rawWhatIf
    .filter((w) => w && typeof w === "object")
    .slice(0, 8)
    .map((w) => ({
      lever: str(w.lever, "条件杠杆", 80),
      impact: str(w.impact, "", 200),
      recommendation: str(w.recommendation, "", 240),
    }))
    .filter((w) => w.lever && (w.impact || w.recommendation));

  const validCandMap = new Map();
  for (const c of context.candidates || []) {
    if (c?.fp) validCandMap.set(c.fp, c);
  }
  const rawPicks = Array.isArray(obj.candidate_picks) ? obj.candidate_picks : [];
  const candidatePicks = rawPicks
    .filter((p) => p && typeof p === "object")
    .slice(0, MAX_CANDIDATES_INPUT)
    .map((p) => {
      const fpRaw = str(p.fp || p.fingerprint, "", 64);
      const matched = validCandMap.get(fpRaw);
      const rawTier = String(p.tier || "A").trim().toUpperCase();
      const tier = rawTier === "S" ? "S" : rawTier === "WATCH" || rawTier === "W" ? "Watch" : "A";
      return {
        fp: matched ? matched.fp : fpRaw,
        nick: matched ? matched.nick : str(p.nick || p.code_name, "候选嘉宾", 32),
        tier,
        match_reason: str(p.match_reason, "", 260),
        verify_points: strArr(p.verify_points, 5, 160),
        icebreaker: str(p.icebreaker, "", 220),
      };
    })
    .filter((p) => p.nick && (p.match_reason || p.icebreaker));

  const rawChan = obj.channel_strategy && typeof obj.channel_strategy === "object" ? obj.channel_strategy : {};
  const channelStrategy = {
    primary_combo: strArr(rawChan.primary_combo, 6, 180),
    weekly_rhythm: str(rawChan.weekly_rhythm, "每周固定 2–3 次高质量筛选与温和破冰，避免高频疲惫社交。", 300),
    avoid_rules: strArr(rawChan.avoid_rules, 6, 180),
  };

  const rawIce = obj.icebreaker_playbook && typeof obj.icebreaker_playbook === "object" ? obj.icebreaker_playbook : {};
  const openingTemplates = (Array.isArray(rawIce.opening_templates) ? rawIce.opening_templates : [])
    .filter((t) => t && typeof t === "object")
    .slice(0, 6)
    .map((t) => ({
      style: str(t.style, "自然破冰", 40),
      script: str(t.script, "", 260),
    }))
    .filter((t) => t.script);

  const icebreakerPlaybook = {
    opening_templates: openingTemplates,
    first_date_checklist: strArr(rawIce.first_date_checklist, 8, 180),
  };

  const rawRoad = Array.isArray(obj.roadmap_30d) ? obj.roadmap_30d : [];
  const roadmap30d = rawRoad
    .filter((r) => r && typeof r === "object")
    .slice(0, 6)
    .map((r, idx) => ({
      week: str(r.week, `第${idx + 1}周`, 24),
      focus: str(r.focus, "", 120),
      actions: strArr(r.actions, 6, 180),
    }))
    .filter((r) => r.focus || r.actions.length > 0);

  const normalized = {
    version: REPORT_VERSION,
    title: str(obj.title, context.title, 80),
    subtitle: str(obj.subtitle, `${context.city} · ${tpl.label}`, 120),
    template_id: context.template_id,
    tone: context.tone,
    city: context.city,
    generated_at: new Date().toISOString(),
    engine_mode: engineMode,
    executive_summary: str(
      obj.executive_summary,
      `本报告结合${context.city}样本池定位与您的择偶偏好，提供聚焦可落地的脱单诊断与 30 天行动方案。`,
      700
    ),
    core_diagnosis: coreDiagnosis,
    what_if_insights: whatIfInsights,
    candidate_picks: candidatePicks,
    channel_strategy: channelStrategy,
    icebreaker_playbook: icebreakerPlaybook,
    roadmap_30d: roadmap30d,
    safety_note: str(
      obj.safety_note,
      "隐私与反诈提示：本报告已自动剥离联系方式与高诉商业婚恋外链；初次见面请选择白天公共场所，警惕引导投资理财、刷单、高额红娘签单等风险。",
      400
    ),
  };

  // 终态深度脱敏兜底
  return sanitizeReportDeep(normalized, { ...helpers, stripPrivateKeys: true });
}

/* ==================== HTTP 路由处理函数 ==================== */

// 1) POST /api/reports/generate
export async function handleReportsGenerate(ctx, db, startedAt, deps) {
  const {
    extractAuthFromReq,
    readJsonBody,
    validateOfficialBaseUrl,
    normalizeModelSlug,
    invokeUnifiedPlatformAi,
    extractJsonFromText,
    maskSensitiveText,
    isBlockedCommercial,
  } = deps;

  const remainingMs = (cap = 50000) => Math.max(0, cap - (Date.now() - startedAt));

  // 严格鉴权：无访客凭证立即返回 401 LOGIN_REQUIRED（绝不使用站长 env Key）
  const auth = extractAuthFromReq(ctx.req);
  if (!auth.hasAny) {
    return ctx.json(
      {
        ok: false,
        status: 401,
        code: "LOGIN_REQUIRED",
        error: "请先登录从简账号解锁定制相亲报告生成服务",
      },
      401
    );
  }

  // 若仅传了 API Key（无 SSO token），必须符合官方 oc-cc. 前缀格式
  if (!auth.visitorToken && auth.clarvyKey && !/^oc-cc\./i.test(auth.clarvyKey)) {
    return ctx.json(
      {
        ok: false,
        status: 401,
        code: "AUTH_EXPIRED",
        auth_expired: true,
        error: "仅支持从简账号 SSO 令牌或官方 oc-cc. 密钥，请重新登录从简账号",
      },
      401
    );
  }

  const body = await readJsonBody(ctx.req);
  const baseCheck = validateOfficialBaseUrl(body.base_url);
  if (!baseCheck.ok) {
    return ctx.json({ ok: false, status: 400, error: baseCheck.error }, 400);
  }

  const helpers = { maskSensitiveText, isBlockedCommercial };
  const input = sanitizeGenerateInput(body, helpers);
  const { system, prompt } = buildCustomReportPrompts(input);
  const requestedModel = normalizeModelSlug(body.model);
  const strictModel = body.strict_model;

  const aiRes = await invokeUnifiedPlatformAi({
    ctx,
    auth,
    baseUrl: baseCheck.baseUrl,
    model: requestedModel,
    system,
    prompt,
    maxTokens: 3200,
    timeoutMs: Math.min(48000, Math.max(4000, remainingMs(50000))),
    taskTier: "deep",
    strictModel,
  });

  if (!aiRes || !aiRes.ok) {
    const isAuthErr =
      Boolean(aiRes?.authExpired) || aiRes?.status === 401 || aiRes?.status === 403;
    const passStatus = isAuthErr
      ? 401
      : [400, 402, 404, 422, 429, 500, 502, 503, 504].includes(Number(aiRes?.status))
        ? Number(aiRes.status)
        : 502;
    const errPayload = {
      ok: false,
      status: passStatus,
      code: isAuthErr
        ? "AUTH_EXPIRED"
        : aiRes?.status === 402
          ? "QUOTA_EXCEEDED"
          : aiRes?.runtimeUnavailable
            ? "RUNTIME_UNAVAILABLE"
            : "AI_GENERATE_FAILED",
      channel: aiRes?.channel || (auth.visitorToken ? "platform_sso" : "clarvy_key"),
      requested_model: aiRes?.requested_model ?? requestedModel,
      attempted_models: Array.isArray(aiRes?.attempted_models) ? aiRes.attempted_models : [],
      fallback_used: Boolean(aiRes?.fallback_used),
      fallback_reason: String(aiRes?.fallback_reason || ""),
      strict_locked: Boolean(aiRes?.strict_locked),
      can_retry_with_auto: Boolean(aiRes?.can_retry_with_auto),
      error: String(aiRes?.error || "AI 定制报告生成失败，请稍后重试"),
    };
    if (isAuthErr) {
      errPayload.auth_expired = true;
    }
    if (aiRes?.runtimeUnavailable) {
      errPayload.needs_frontend_ai_fallback = true;
    }
    return ctx.json(errPayload, passStatus);
  }

  const parsed = extractJsonFromText(aiRes.text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return ctx.json(
      {
        ok: false,
        status: 502,
        code: "INVALID_AI_JSON",
        model: String(aiRes.model || ""),
        requested_model: aiRes.requested_model ?? requestedModel,
        fallback_used: Boolean(aiRes.fallback_used),
        fallback_reason: "invalid_json",
        strict_locked: Boolean(aiRes.strict_locked),
        attempted_models: Array.isArray(aiRes.attempted_models) ? aiRes.attempted_models : [],
        error: "AI 返回的报告结构不是合法 JSON，请重试或切换模型",
      },
      502
    );
  }

  const engineMode = auth.visitorToken ? "platform_sso_ai" : "clarvy_key_ai";
  const report = normalizeCustomReportPayload(parsed, input, {
    ...helpers,
    engineMode,
  });

  const promptTokens = Number(aiRes.usage?.prompt_tokens ?? aiRes.usage?.input_tokens ?? 0) || 0;
  const completionTokens = Number(aiRes.usage?.completion_tokens ?? aiRes.usage?.output_tokens ?? 0) || 0;
  const totalTokens =
    Number(aiRes.usage?.total_tokens ?? promptTokens + completionTokens) || promptTokens + completionTokens;
  const usage = {
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    total_tokens: totalTokens,
  };

  const reportId = `rpt_${generateRandomHex(12)}`;
  const vaultToken = `vlt_${generateRandomHex(16)}`;
  const vaultTokenHash = await sha256Hex(vaultToken);
  const ownerSubHash = await sha256Hex(input.owner_sub || auth.visitorToken || auth.clarvyKey || "member");
  const nowStr = new Date().toISOString();
  const actualModel = String(aiRes.model || "platform-auto");

  if (db?.ready) {
    try {
      await db.run(
        `INSERT INTO user_custom_reports (
          report_id, vault_token_hash, owner_sub_hash, owner_label,
          title, template_id, city, engine_mode, model_used, tokens_used,
          report_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          reportId,
          vaultTokenHash,
          ownerSubHash,
          input.owner_name,
          report.title,
          report.template_id,
          report.city,
          engineMode,
          actualModel,
          totalTokens,
          JSON.stringify(report),
          nowStr,
          nowStr,
        ]
      );
    } catch (_) {
      // 落盘异常不阻断已扣费生成的 AI 报告返回给用户
    }
  }

  return ctx.json({
    ok: true,
    report_id: reportId,
    vault_token: vaultToken,
    model: actualModel,
    requested_model: aiRes.requested_model ?? requestedModel,
    fallback_used: Boolean(aiRes.fallback_used),
    fallback_reason: String(aiRes.fallback_reason || ""),
    strict_locked: Boolean(aiRes.strict_locked),
    same_family_alias: Boolean(aiRes.same_family_alias),
    attempted_models: Array.isArray(aiRes.attempted_models) ? aiRes.attempted_models : [],
    usage,
    report,
  });
}

// 2) POST /api/reports/share
export async function handleReportsShare(ctx, db, deps) {
  const { extractAuthFromReq, readJsonBody, maskSensitiveText, isBlockedCommercial } = deps;

  const auth = extractAuthFromReq(ctx.req);
  if (!auth.hasAny) {
    return ctx.json(
      {
        ok: false,
        status: 401,
        code: "LOGIN_REQUIRED",
        error: "请先登录从简账号后再生成脱敏分享链接",
      },
      401
    );
  }

  if (!db?.ready) {
    return ctx.json(
      {
        ok: false,
        status: 503,
        code: "STORAGE_UNAVAILABLE",
        error: "当前运行环境未启用 SQLite 存储，暂无法创建在线只读分享链接",
      },
      503
    );
  }

  const body = await readJsonBody(ctx.req);
  const rawReport = body?.report;
  if (!rawReport || typeof rawReport !== "object" || Array.isArray(rawReport)) {
    return ctx.json(
      {
        ok: false,
        status: 400,
        code: "INVALID_REPORT",
        error: "缺少有效的报告内容（report 对象）",
      },
      400
    );
  }

  // 先检查原始序列化大小，防止恶意超大 payload 撑爆内存
  let rawBytes = 0;
  try {
    rawBytes = new TextEncoder().encode(JSON.stringify(rawReport)).byteLength;
  } catch (_) {
    return ctx.json({ ok: false, status: 400, error: "报告内容无法序列化为 JSON" }, 400);
  }
  if (rawBytes > MAX_SHARE_PAYLOAD_BYTES) {
    return ctx.json(
      {
        ok: false,
        status: 413,
        code: "PAYLOAD_TOO_LARGE",
        error: `分享报告体积超限（上限 ${Math.round(MAX_SHARE_PAYLOAD_BYTES / 1024)} KiB）`,
      },
      413
    );
  }

  const helpers = { maskSensitiveText, isBlockedCommercial };
  const hidePrivateNotes = body?.hide_private_notes !== false;
  const sanitizedReport = sanitizeReportDeep(rawReport, {
    ...helpers,
    stripPrivateKeys: hidePrivateNotes,
  });

  const reportJson = JSON.stringify(sanitizedReport);
  const finalBytes = new TextEncoder().encode(reportJson).byteLength;
  if (finalBytes > MAX_SHARE_PAYLOAD_BYTES) {
    return ctx.json(
      {
        ok: false,
        status: 413,
        code: "PAYLOAD_TOO_LARGE",
        error: `脱敏后报告体积超限（上限 ${Math.round(MAX_SHARE_PAYLOAD_BYTES / 1024)} KiB）`,
      },
      413
    );
  }

  const rawExpireDays = Number(body?.expire_days);
  const expireDays = Number.isFinite(rawExpireDays)
    ? Math.max(1, Math.min(30, Math.round(rawExpireDays)))
    : 7;

  const now = new Date();
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + expireDays * 24 * 60 * 60 * 1000).toISOString();

  const shareToken = `shr_${generateRandomHex(16)}`;
  const vaultToken = `vlt_${generateRandomHex(16)}`;
  const vaultTokenHash = await sha256Hex(vaultToken);

  const rawReportId = String(body?.report_id || "").trim();
  const reportId = REPORT_ID_RE.test(rawReportId) ? rawReportId : `rpt_${generateRandomHex(12)}`;

  const title =
    sanitizeReportText(body?.title || sanitizedReport?.title || "定制相亲分析报告", {
      ...helpers,
      maxLen: 100,
    }).trim() || "定制相亲分析报告";
  const city =
    sanitizeReportText(body?.city || sanitizedReport?.city || "全国", {
      ...helpers,
      maxLen: 24,
    }).trim() || "全国";
  const rawTpl = String(body?.template_id || sanitizedReport?.template_id || "comprehensive").trim();
  const templateId = VALID_TEMPLATES.has(rawTpl) ? rawTpl : "comprehensive";

  // 自动清理已过期记录
  try {
    await db.run("DELETE FROM shared_custom_reports WHERE expires_at <= ?", [createdAt]);
  } catch (_) {}

  await db.run(
    `INSERT INTO shared_custom_reports (
      share_token, report_id, vault_token_hash, title, city, template_id,
      report_json, expires_at, revoked, view_count, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
    [
      shareToken,
      reportId,
      vaultTokenHash,
      title,
      city,
      templateId,
      reportJson,
      expiresAt,
      createdAt,
    ]
  );

  return ctx.json({
    ok: true,
    share_token: shareToken,
    vault_token: vaultToken,
    report_id: reportId,
    expires_at: expiresAt,
    share_path: `/?report_share=${shareToken}`,
  });
}

// 3) GET /api/reports/shared & GET /api/reports/shared/:token
export async function handleReportsSharedGet(ctx, db, tokenFromPath, deps) {
  const { getQueryParams, maskSensitiveText, isBlockedCommercial } = deps;
  const query = getQueryParams(ctx.req);
  const shareToken = String(tokenFromPath || query.token || "").trim();

  if (!SHARE_TOKEN_RE.test(shareToken)) {
    return ctx.json(
      {
        ok: false,
        status: 404,
        code: "SHARE_NOT_FOUND",
        error: "分享链接格式无效或不存在",
      },
      404
    );
  }

  if (!db?.ready) {
    return ctx.json(
      {
        ok: false,
        status: 503,
        code: "STORAGE_UNAVAILABLE",
        error: "当前运行环境未启用分享读取存储",
      },
      503
    );
  }

  const row = await db.get(
    `SELECT share_token, report_id, title, city, template_id, report_json,
            expires_at, revoked, view_count, created_at
     FROM shared_custom_reports
     WHERE share_token = ?`,
    [shareToken]
  );

  if (!row) {
    return ctx.json(
      {
        ok: false,
        status: 404,
        code: "SHARE_NOT_FOUND",
        error: "该分享报告不存在或已过期清理",
      },
      404
    );
  }

  const expMs = Date.parse(String(row.expires_at || ""));
  const isExpired = !Number.isFinite(expMs) || expMs <= Date.now();
  const isRevoked = Number(row.revoked || 0) !== 0;

  if (isRevoked || isExpired) {
    return ctx.json(
      {
        ok: false,
        status: 410,
        code: "SHARE_EXPIRED_OR_REVOKED",
        error: "该分享报告已过期或已被作者撤销",
      },
      410
    );
  }

  let parsedReport = null;
  try {
    parsedReport = JSON.parse(String(row.report_json || "{}"));
  } catch (_) {
    return ctx.json(
      {
        ok: false,
        status: 500,
        code: "CORRUPTED_SHARE",
        error: "分享报告数据损坏，无法读取",
      },
      500
    );
  }

  // 防御性再脱敏一次，确保只读分享绝不泄漏 PII / T3 外链
  const safeReport = sanitizeReportDeep(parsedReport, {
    maskSensitiveText,
    isBlockedCommercial,
    stripPrivateKeys: true,
  });

  const nextViewCount = (Number(row.view_count) || 0) + 1;
  try {
    await db.run(
      "UPDATE shared_custom_reports SET view_count = view_count + 1 WHERE share_token = ?",
      [shareToken]
    );
  } catch (_) {}

  return ctx.json(
    {
      ok: true,
      report: safeReport,
      meta: {
        share_token: row.share_token,
        report_id: row.report_id,
        title: row.title,
        city: row.city,
        template_id: row.template_id,
        created_at: row.created_at,
        expires_at: row.expires_at,
        view_count: nextViewCount,
      },
    },
    200,
    { "Cache-Control": "no-store" }
  );
}

// 4) POST /api/reports/revoke
export async function handleReportsRevoke(ctx, db, deps) {
  const { readJsonBody } = deps;

  if (!db?.ready) {
    return ctx.json(
      {
        ok: false,
        status: 503,
        code: "STORAGE_UNAVAILABLE",
        error: "当前运行环境未启用存储服务",
      },
      503
    );
  }

  const body = await readJsonBody(ctx.req);
  const shareToken = String(body?.share_token || "").trim();
  const vaultToken = String(body?.vault_token || "").trim();

  if (!SHARE_TOKEN_RE.test(shareToken)) {
    return ctx.json(
      {
        ok: false,
        status: 404,
        code: "SHARE_NOT_FOUND",
        error: "该分享链接不存在",
      },
      404
    );
  }

  const row = await db.get(
    "SELECT share_token, vault_token_hash, revoked FROM shared_custom_reports WHERE share_token = ?",
    [shareToken]
  );

  if (!row) {
    return ctx.json(
      {
        ok: false,
        status: 404,
        code: "SHARE_NOT_FOUND",
        error: "该分享链接不存在或已被清理",
      },
      404
    );
  }

  if (!vaultToken) {
    return ctx.json(
      {
        ok: false,
        status: 403,
        code: "FORBIDDEN_VAULT_TOKEN",
        error: "缺少管理凭证 vault_token，无权撤销该分享",
      },
      403
    );
  }

  const providedHash = await sha256Hex(vaultToken);
  if (!timingSafeEqualHex(providedHash, row.vault_token_hash)) {
    return ctx.json(
      {
        ok: false,
        status: 403,
        code: "FORBIDDEN_VAULT_TOKEN",
        error: "管理凭证校验失败，无权撤销该分享链接",
      },
      403
    );
  }

  await db.run("UPDATE shared_custom_reports SET revoked = 1 WHERE share_token = ?", [shareToken]);

  return ctx.json({
    ok: true,
    revoked: true,
    share_token: shareToken,
  });
}
