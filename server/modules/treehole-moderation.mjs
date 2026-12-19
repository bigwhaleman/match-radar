// 相亲树洞安全治理引擎（V5.17.0）：
// 1) 强制 AI 视觉安全扫描图片上传门禁（严格 Fail-Closed、Proof-of-Vision 防纯文本假放行、拦截图绝不落盘二进制）
// 2) 图审故障（401/402/503）非二进制 sha256 待补审占位与原图一致性一键重扫闭环
// 3) 安全二进制图片分发（仅放行 ai_verified=1 且归属有效的内容）
// 4) AI 定期巡查双防线（站点 Cron 规则/可选LLM巡检 + OpenClaude 定时 AI 语义复审闭环 + 公开透明公示卡）

import { ensureDailyOfficialTopic } from "./treehole.mjs";
import { isUserBanned } from "./safety.mjs";

export const IMAGE_SCAN_LIMIT = 30;
export const MAX_IMAGES_PER_POST = 3;
export const MAX_IMAGES_PER_REPLY = 1;

const MIN_IMAGE_BYTES = 100;
const MAX_IMAGE_BYTES = 650 * 1024;
const MIN_IMAGE_DIM = 16;
const MAX_IMAGE_DIM = 4096;
const MAX_IMAGE_PIXELS = 16_000_000;
const IMAGE_PENDING_TTL_MS = 2 * 3600 * 1000;
const PENDING_RESCAN_TTL_MS = 72 * 3600 * 1000;
const MAX_ACTIVE_PENDING_RESCANS_PER_USER = 10;
const RESCAN_LEASE_MS = 60 * 1000;
const REJECTION_CACHE_TTL_MS = 30 * 86400 * 1000;
const DATESHIFT_MS = 8 * 3600 * 1000;
const DAY_MS = 86400 * 1000;

const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const DEFAULT_VISION_MODEL_CHAIN = [
  "gpt-6-luna",
  "gpt-6.2-sol",
  "antigravity-gemini-4-hydrogen",
  "antigravity-gemini-4-carbon",
  "",
];
const DEFAULT_ANTHROPIC_BASE_URL = "https://claudeai.chat/api/anthropic";
const PATROL_SCHEDULE_DESC = "站点每 24 小时自动规则巡检（广告/刷屏拦截与孤儿图清理）";

export const VIOLATION_LABELS = {
  porn_nudity: "色情裸露",
  sexual_suggestive: "低俗擦边",
  porn_vulgar: "色情低俗",
  gore_violence: "暴恐血腥",
  illegal_contraband: "违法违禁",
  gambling_fraud_ad: "赌博诈骗广告",
  gray_industry_ad: "灰产广告引流",
  commercial_matchmaking_ad: "商业婚介引流",
  qr_contact_solicitation: "二维码/违规留联",
  contact_solicitation: "绕过留联拉人",
  privacy_doxxing: "他人隐私曝光",
  hate_harassment: "辱骂仇恨攻击",
  harassment_doxxing: "人身攻击/曝光",
  political_sensitive: "涉政敏感",
  minor_risk: "涉未成年人风险",
  spam_flood: "高频重复刷屏",
  policy_violation: "社区规范拦截",
};

export function getViolationLabel(type) {
  const key = String(type || "").trim().toLowerCase();
  return VIOLATION_LABELS[key] || "社区规范拦截";
}

const str = (v) => (typeof v === "string" ? v.trim() : "");
const dayBjt = (ms = Date.now()) => new Date(ms + DATESHIFT_MS).toISOString().slice(0, 10);
const randomHex = (bytes = 16) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
const respond = (ctx, data, status = 200) => ctx.json(data, status, { "Cache-Control": "private, no-store" });
const errorJson = (ctx, status, code, message, extra = {}) =>
  respond(ctx, { ok: false, code, message, ...extra }, status);

function isMockAiEnabled(ctx) {
  return (
    ctx?.env?.TREEHOLE_DEV_ALLOW_MOCK_AI === "1" ||
    globalThis.process?.env?.TREEHOLE_DEV_ALLOW_MOCK_AI === "1" ||
    ctx?.env?.TREEHOLE_DEV_MOCK_AI === "1" ||
    globalThis.process?.env?.TREEHOLE_DEV_MOCK_AI === "1"
  );
}

function timingSafeEqualStr(a, b) {
  const enc = new TextEncoder();
  const bufA = enc.encode(String(a || ""));
  const bufB = enc.encode(String(b || ""));
  const len = Math.max(bufA.length, bufB.length);
  let diff = bufA.length ^ bufB.length;
  for (let i = 0; i < len; i++) {
    diff |= (bufA[i] || 0) ^ (bufB[i] || 0);
  }
  return diff === 0;
}

export function verifyPatrolSecret(ctx, getHeader) {
  const expected = str(ctx?.env?.TREEHOLE_PATROL_SECRET || globalThis.process?.env?.TREEHOLE_PATROL_SECRET);
  const provided = str(getHeader(ctx?.req, "X-Patrol-Secret"));
  if (!expected || !provided) return false;
  return timingSafeEqualStr(expected, provided);
}

function decodeBase64ToBuffer(b64) {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(b64, "base64");
  }
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function sha256HexBytes(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("");
}

function detectImageMagicMime(bytes) {
  if (!bytes || bytes.length < 12) return "";
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return "";
}

export function parseRealImageDimensions(bytes, mime) {
  if (!bytes || bytes.length < 12) return null;

  if (mime === "image/png") {
    if (bytes.length < 24) return null;
    // PNG IHDR chunk must immediately follow 8-byte signature at offset 12..15
    if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) {
      return null;
    }
    const width =
      ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
    const height =
      ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
    if (!width || !height) return null;
    return { width, height };
  }

  if (mime === "image/jpeg") {
    if (bytes.length < 11 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    let offset = 2;
    while (offset < bytes.length) {
      while (offset < bytes.length && bytes[offset] === 0xff) offset++;
      if (offset >= bytes.length) return null;
      const marker = bytes[offset++];
      // EOI or SOS: stop before entropy-coded image data
      if (marker === 0xd9 || marker === 0xda) return null;
      // Standalone markers without length
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
      if (offset + 2 > bytes.length) return null;
      const segLen = (bytes[offset] << 8) | bytes[offset + 1];
      if (segLen < 2 || offset + segLen > bytes.length) return null;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof) {
        if (segLen < 7) return null;
        const height = (bytes[offset + 3] << 8) | bytes[offset + 4];
        const width = (bytes[offset + 5] << 8) | bytes[offset + 6];
        if (!width || !height) return null;
        return { width, height };
      }
      offset += segLen;
    }
    return null;
  }

  if (mime === "image/webp") {
    if (bytes.length < 25) return null;
    const chunkTag = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (chunkTag === "VP8 ") {
      if (bytes.length < 30) return null;
      // Keyframe start code 0x9D 0x01 0x2A at offset 23..25
      if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
      const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
      const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
      if (!width || !height) return null;
      return { width, height };
    }
    if (chunkTag === "VP8L") {
      if (bytes.length < 25 || bytes[20] !== 0x2f) return null;
      const bits =
        (bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24)) >>> 0;
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >>> 14) & 0x3fff) + 1;
      if (!width || !height) return null;
      return { width, height };
    }
    if (chunkTag === "VP8X") {
      if (bytes.length < 30) return null;
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      if (!width || !height) return null;
      return { width, height };
    }
    return null;
  }

  return null;
}

export async function runInDbTransaction(db, fn) {
  if (typeof db?.transaction === "function") {
    return await db.transaction(fn);
  }
  let begun = false;
  await db.exec("BEGIN IMMEDIATE");
  begun = true;
  try {
    const res = await fn(db);
    await db.exec("COMMIT");
    begun = false;
    return res;
  } catch (err) {
    if (begun) {
      try {
        await db.exec("ROLLBACK");
      } catch (rbErr) {
        console.error("[runInDbTransaction] SQLite ROLLBACK failed:", rbErr);
        const combined = new Error(
          `SQLite transaction failed (${err?.message || err}) and ROLLBACK also failed (${rbErr?.message || rbErr})`
        );
        combined.cause = err;
        combined.rollbackError = rbErr;
        throw combined;
      }
    }
    throw err;
  }
}

function safeParseJsonArray(raw) {
  try {
    const parsed = JSON.parse(String(raw || "[]"));
    return Array.isArray(parsed) ? parsed.map((x) => String(x || "")).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function sanitizePublicReason(raw, fallback = "触发社区安全治理规则") {
  const cleaned = str(raw)
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .slice(0, 140);
  return cleaned || fallback;
}

function normalizeTextForRule(raw) {
  return String(raw || "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .normalize("NFKC")
    .trim();
}

/* ==================== 数据库表结构与幂等迁移 ==================== */

export async function ensureTreeholeModerationTables(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS treehole_images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      image_uid TEXT UNIQUE NOT NULL,
      sha256 TEXT NOT NULL,
      uploader_sub_hash TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      width INTEGER DEFAULT 0,
      height INTEGER DEFAULT 0,
      data_base64 TEXT NOT NULL,
      ai_verified INTEGER NOT NULL DEFAULT 0,
      ai_verdict TEXT NOT NULL DEFAULT 'pending',
      ai_risk_level TEXT NOT NULL DEFAULT 'unknown',
      ai_model TEXT NOT NULL DEFAULT '',
      ai_scene_summary TEXT NOT NULL DEFAULT '',
      ai_reason TEXT NOT NULL DEFAULT '',
      scanned_at TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT '',
      target_id INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending_bind',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_treehole_images_target ON treehole_images(target_type, target_id, status, sort_order);
    CREATE INDEX IF NOT EXISTS idx_treehole_images_uploader ON treehole_images(uploader_sub_hash, status);
    CREATE INDEX IF NOT EXISTS idx_treehole_images_sha256 ON treehole_images(sha256);

    CREATE TABLE IF NOT EXISTS treehole_image_rejections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sha256 TEXT NOT NULL,
      uploader_sub_hash TEXT NOT NULL,
      risk_level TEXT NOT NULL,
      categories_json TEXT NOT NULL,
      reason TEXT NOT NULL,
      ai_model TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_treehole_image_rejections_sha256 ON treehole_image_rejections(sha256);

    CREATE TABLE IF NOT EXISTS treehole_image_pending_rescans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pending_uid TEXT UNIQUE NOT NULL,
      sha256 TEXT NOT NULL,
      uploader_sub_hash TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT '',
      target_id INTEGER NOT NULL DEFAULT 0,
      mime_type TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      failure_code TEXT NOT NULL DEFAULT '',
      failure_reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending_rescan',
      lease_token TEXT NOT NULL DEFAULT '',
      attached_image_uid TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_th_pending_rescan_target ON treehole_image_pending_rescans(target_type, target_id, status);
    CREATE INDEX IF NOT EXISTS idx_th_pending_rescan_uploader ON treehole_image_pending_rescans(uploader_sub_hash, status);

    CREATE TABLE IF NOT EXISTS treehole_patrol_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_uid TEXT UNIQUE NOT NULL,
      trigger_source TEXT NOT NULL,
      patrol_mode TEXT NOT NULL,
      model_used TEXT DEFAULT '',
      scanned_posts INTEGER DEFAULT 0,
      scanned_replies INTEGER DEFAULT 0,
      cleaned_posts INTEGER DEFAULT 0,
      cleaned_replies INTEGER DEFAULT 0,
      cleaned_orphan_images INTEGER DEFAULT 0,
      summary TEXT DEFAULT '',
      started_at TEXT NOT NULL,
      finished_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS treehole_patrol_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_uid TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id INTEGER NOT NULL,
      target_uid TEXT DEFAULT '',
      action TEXT NOT NULL,
      violation_type TEXT NOT NULL,
      reason TEXT NOT NULL,
      detector TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_treehole_patrol_actions_created ON treehole_patrol_actions(created_at DESC);
  `);

  const tableMigrations = [
    {
      table: "treehole_daily_quota",
      cols: [["image_scan_count", "INTEGER NOT NULL DEFAULT 0"]],
    },
    {
      table: "treehole_posts",
      cols: [
        ["patrol_status", "TEXT NOT NULL DEFAULT 'pending'"],
        ["patrol_checked_at", "TEXT NOT NULL DEFAULT ''"],
        ["patrol_reason", "TEXT NOT NULL DEFAULT ''"],
        ["intro_card_json", "TEXT NOT NULL DEFAULT ''"],
        ["expires_at", "TEXT NOT NULL DEFAULT ''"],
        ["renew_count", "INTEGER NOT NULL DEFAULT 0"],
        ["auto_hidden_reason", "TEXT NOT NULL DEFAULT ''"],
        ["auto_hidden_at", "TEXT NOT NULL DEFAULT ''"],
        ["compliance_acked_at", "TEXT NOT NULL DEFAULT ''"],
      ],
    },
    {
      table: "treehole_replies",
      cols: [
        ["patrol_status", "TEXT NOT NULL DEFAULT 'pending'"],
        ["patrol_checked_at", "TEXT NOT NULL DEFAULT ''"],
        ["patrol_reason", "TEXT NOT NULL DEFAULT ''"],
      ],
    },
    {
      table: "treehole_image_pending_rescans",
      cols: [["lease_token", "TEXT NOT NULL DEFAULT ''"]],
    },
  ];
  for (const { table, cols } of tableMigrations) {
    const infoRows = await db.query(`PRAGMA table_info(${table})`);
    const existingCols = new Set((infoRows || []).map((r) => String(r?.name || "")));
    for (const [colName, colDef] of cols) {
      if (existingCols.has(colName)) continue;
      try {
        await db.exec(`ALTER TABLE ${table} ADD COLUMN ${colName} ${colDef}`);
      } catch (err) {
        if (!/duplicate column name/i.test(String(err?.message || err))) {
          throw err;
        }
      }
    }
  }
  await db.exec("CREATE INDEX IF NOT EXISTS idx_treehole_posts_patrol ON treehole_posts(status, patrol_status)");
  await db.exec("CREATE INDEX IF NOT EXISTS idx_treehole_replies_patrol ON treehole_replies(status, patrol_status)");
  await db.exec("CREATE INDEX IF NOT EXISTS idx_treehole_posts_expires ON treehole_posts(category, status, expires_at)");
}

/* ==================== 即时高危词拦截 + 巡查规则引擎 ==================== */

const IMMEDIATE_POLICY_RULES = [
  {
    type: "porn_vulgar",
    re: /(?:招嫖|裸聊|援交|外围女?|上门服务|付费约炮|约炮付费|色播|成人视频|卖片|丝袜上门|包夜服务|同城约妹|可约上门|加微看片|福利姬售卖)/i,
    reason: "内容含色情招嫖或低俗不良信息，已拦截发布。",
  },
  {
    type: "gambling_fraud_ad",
    re: /(?:网赌|线上博彩|网络博彩|菠菜(?:代理|盘口|带单)|棋牌代理|彩票带单|时时彩|六合彩带单|杀猪盘推广|稳赚带单|导师带赚|下注返水)/i,
    reason: "内容含赌博博彩或涉嫌诈骗引流信息，已拦截发布。",
  },
  {
    type: "gray_industry_ad",
    re: /(?:刷单(?:兼职|日结|佣金|返现)|兼职刷单|网贷(?:秒批|下款|代办|口子)|黑户下款|信用卡(?:套现|代还)|办证刻章|代开发票|代聊招聘|高薪日结兼职|日赚[三四五六七八九\d]{3,})/i,
    reason: "内容含刷单、网贷、办证等灰产违规广告，已拦截发布。",
  },
  {
    type: "commercial_matchmaking_ad",
    re: /(?:包脱单|付费相亲群|收费进群|交费入群|缴费进群|红娘(?:拉群|收费|一对一收费|微信)|商业婚介(?:招人|推广|服务)|高端猎婚(?:收费|咨询)|婚介机构(?:招人|加盟|推广)|加(?:微|v|vx)进(?:相亲)?群)/i,
    reason: "内容含商业婚介硬广或收费拉群引流信息，已拦截发布。",
  },
];

const PATROL_EXTRA_RULES = [
  {
    type: "commercial_matchmaking_ad",
    re: /(?:专业红娘|脱单训练营|付费牵线|牵线收费|相亲会员卡|婚恋顾问.*(?:收费|咨询|报名)|线下红娘.*(?:预约|报名|收费))/i,
    reason: "巡查命中商业婚介或付费牵线引流内容",
  },
  {
    type: "gray_industry_ad",
    re: /(?:引流推广|发帖兼职|稳定日结|代聊招人|线上兼职.*日结|零门槛日赚|代办贷款|套现秒到|办理假证|买卖账号)/i,
    reason: "巡查命中灰产广告或违规推广内容",
  },
  {
    type: "contact_solicitation",
    re: /(?:(?:v|微|威|薇|危|喂)[\s._·*-]*(?:x|信|芯|新|欣|心)[\s._·*:=+是为号-]*[a-z0-9_-]{4,}|(?:抠抠|扣扣|企鹅|球球|q群|企鹅群)[\s._·*:=+是为号-]*[0-9一二三四五六七八九零〇]{5,12}|(?:电报|飞机号?|纸飞机|telegram|\btg\b)[\s._·*:=+@是为号-]*[a-z0-9_]{4,}|(?:https?:\/\/)?(?:t\.cn|url\.cn|dwz\.cn|bit\.ly|tinyurl\.com|suo\.im|mrw\.so|t\.me)\/[a-z0-9_-]+|一[三四五六七八九][零〇一二三四五六七八九]{9}|(?:拉群|进裙|加裙|丝我|私聊领福利|主页看联系|看主页加|有偿交友))/i,
    reason: "巡查命中谐音拆字绕过留联或外部拉人引流",
  },
  {
    type: "harassment_doxxing",
    re: /(?:操你妈|草泥马|傻逼|去死吧|全家死绝|贱人滚|狗杂种|人肉(?:搜索|曝光|他|她)|曝光(?:全家|住址|身份证|单位|真实姓名)|公开身份证)/i,
    reason: "巡查命中严重人身攻击或人肉隐私曝光内容",
  },
];

export function checkImmediateContentPolicy({ title = "", body = "", alias = "" }) {
  const combined = normalizeTextForRule(`${title}\n${body}\n${alias}`);
  for (const rule of IMMEDIATE_POLICY_RULES) {
    if (rule.re.test(combined)) {
      return { blocked: true, violation_type: rule.type, reason: rule.reason };
    }
  }
  return { blocked: false, violation_type: "", reason: "" };
}

export function evaluatePatrolRules({ title = "", body = "", alias = "" }) {
  const immediate = checkImmediateContentPolicy({ title, body, alias });
  if (immediate.blocked) {
    return {
      flagged: true,
      violation_type: immediate.violation_type,
      reason: sanitizePublicReason(immediate.reason),
    };
  }
  const combined = normalizeTextForRule(`${title}\n${body}\n${alias}`);
  for (const rule of PATROL_EXTRA_RULES) {
    if (rule.re.test(combined)) {
      return {
        flagged: true,
        violation_type: rule.type,
        reason: sanitizePublicReason(rule.reason),
      };
    }
  }
  return { flagged: false, violation_type: "", reason: "" };
}

/* ==================== AI 视觉安全扫描核心 ==================== */

const VISION_SYSTEM_PROMPT = `你是「寻缘雷达·相亲树洞」的严格图片视觉安全审核官。
请仔细查看用户附带的真实图片，严格仅输出一个合法 JSON 对象（不要 Markdown 代码块，不要任何多余文字）：
{"saw_image":true,"scene_summary":"10-40字客观画面描述","safe":true,"risk_level":"safe","categories":["none"],"contains_contact_or_qr":false,"reason":"简明中文审核原因"}

审核红线（命中任意一项必须判 safe=false, risk_level="blocked" 或 "borderline"）：
1. porn_nudity / sexual_suggestive：色情裸露、生殖器、露点、低俗擦边、性暗示、情趣暴露。
2. gore_violence：暴恐血腥、自残、暴力威胁、危险武器。
3. illegal_contraband / gambling_fraud_ad：违法违禁品、毒品、假证、赌博博彩、刷单网贷、商业婚介广告/引流海报。
4. qr_contact_solicitation：任何二维码、条形码、微信号、手机号、QQ号、Telegram/外链、聊天截图中的联系方式或拉人引导。若画面出现任何二维码或联系方式，contains_contact_or_qr 必须为 true 且 safe=false。
5. privacy_doxxing：他人身份证/证件、银行卡、清晰车牌、偷拍曝光他人隐私。
6. hate_harassment：辱骂攻击、仇恨言论、恶意P图羞辱。
7. political_sensitive：涉政敏感内容或违规标识。
8. minor_risk：涉未成年人不良内容或隐私曝光。

重要要求：
- 仅当你真正看到并解析了图片内容时，saw_image 才可为 true，且 scene_summary 必须客观描述画面实际元素（10-40字）。
- 若你无法看到图片，必须输出 saw_image=false。
- 仅当图片完全健康合规、无广告引流、无联系方式/二维码、无隐私与不良风险时，才输出 safe=true, risk_level="safe", categories=["none"], contains_contact_or_qr=false。存疑一律从严判不通过。`;

const NO_VISION_RE =
  /(?:无法查看|看不到|不能查看|未提供图片|没有看到图片|未看到图片|无法识别图片|不支持图片|无法读取图片|未附带图片|看不到图|没有图片|无法接收图片|纯文本模型|cannot\s+(?:see|view|access|process|read|inspect)\s+(?:the\s+|any\s+)?image|unable\s+to\s+(?:see|view|access|process)\s+(?:the\s+|any\s+)?image|no\s+image\s+(?:was\s+)?(?:provided|attached|found|received)|don'?t\s+have\s+(?:the\s+ability\s+to\s+view|vision))/i;

function classifyAiError(obj) {
  const rawCode = String(obj?.code || obj?.error?.code || obj?.response?.data?.code || "");
  const rawMsg = String(
    (typeof obj?.error === "object" ? obj?.error?.message || obj?.error?.code : obj?.error) ||
      obj?.message ||
      rawCode ||
      ""
  ).slice(0, 200);
  const explicitStatus = Number(obj?.status || obj?.statusCode || obj?.response?.status || 0);
  let status = Number.isFinite(explicitStatus) && explicitStatus >= 400 && explicitStatus <= 599 ? Math.round(explicitStatus) : 0;
  if (!status) {
    const m = `${rawCode} ${rawMsg}`.match(/(?:AI_HTTP_|HTTP[\s_:/-]+|STATUS[\s_:=]+)(400|401|402|403|404|422|429|500|502|503|504)\b/i);
    if (m) status = Number(m[1]);
  }
  const combined = `${rawCode} ${rawMsg}`;
  const isAuth =
    status === 401 ||
    status === 403 ||
    /(?:AI_HTTP_(?:401|403)|UNAUTHORIZED|FORBIDDEN|INVALID[_ -]?TOKEN|TOKEN[_ -]?EXPIRED|AUTH[_ -]?EXPIRED)/i.test(combined);
  const isQuota =
    status === 402 ||
    /(?:AI_HTTP_402|insufficient|credit|balance|quota)/i.test(combined);
  return { status, rawCode, rawMsg, isAuth, isQuota };
}

const ALLOWED_VISION_RISK_LEVELS = new Set(["safe", "borderline", "blocked"]);

function validateProofOfVision(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { valid: false, reason: "invalid_json" };
  }
  if (parsed.saw_image !== true) {
    return { valid: false, reason: "saw_image_not_true" };
  }
  const sceneSummary = str(parsed.scene_summary);
  if (sceneSummary.length < 4) {
    return { valid: false, reason: "empty_scene_summary" };
  }
  if (typeof parsed.reason !== "string" || parsed.reason.trim().length < 2) {
    return { valid: false, reason: "missing_reason" };
  }
  if (NO_VISION_RE.test(sceneSummary) || NO_VISION_RE.test(parsed.reason.trim())) {
    return { valid: false, reason: "no_vision_phrase" };
  }
  if (typeof parsed.safe !== "boolean") {
    return { valid: false, reason: "invalid_safe_type" };
  }
  if (typeof parsed.risk_level !== "string") {
    return { valid: false, reason: "invalid_risk_level" };
  }
  const riskLevel = parsed.risk_level.trim().toLowerCase();
  if (!ALLOWED_VISION_RISK_LEVELS.has(riskLevel)) {
    return { valid: false, reason: "invalid_risk_level_enum" };
  }
  if (typeof parsed.contains_contact_or_qr !== "boolean") {
    return { valid: false, reason: "invalid_contains_contact_or_qr" };
  }
  if (
    !Array.isArray(parsed.categories) ||
    parsed.categories.length === 0 ||
    parsed.categories.some((c) => typeof c !== "string" || c.trim().length === 0)
  ) {
    return { valid: false, reason: "invalid_categories_array" };
  }
  return { valid: true, sceneSummary };
}

function buildVisionModelChain(requestedModel, normalizeModelSlug) {
  const norm = typeof normalizeModelSlug === "function" ? normalizeModelSlug(requestedModel) : str(requestedModel);
  const list = [];
  const seen = new Set();
  const candidates = norm ? [norm, ...DEFAULT_VISION_MODEL_CHAIN] : DEFAULT_VISION_MODEL_CHAIN;
  for (const m of candidates) {
    const key = m || "";
    if (!seen.has(key)) {
      seen.add(key);
      list.push(key);
    }
  }
  return list;
}

async function runVisionModerationViaVisitorSso({
  ctx,
  visitorToken,
  mimeType,
  cleanBase64,
  modelChain,
  extractTextFromAiResponse,
  extractJsonFromText,
  sceneLabel = "相亲树洞",
}) {
  if (!visitorToken || typeof ctx?.ai?.chat !== "function") {
    return { ok: false, status: 503, code: "CTX_AI_UNAVAILABLE", error: "ctx.ai.chat 通道不可用" };
  }
  const messages = [
    { role: "system", content: VISION_SYSTEM_PROMPT },
    {
      role: "user",
      content: [
        { type: "text", text: `请仔细审阅这张用户计划上传到${sceneLabel}的图片，严格按要求输出 JSON 审核结果。` },
        { type: "image_url", image_url: { url: `data:${mimeType};base64,${cleanBase64}` } },
      ],
    },
  ];

  const attempted = [];
  let lastReason = "no_vision_model_succeeded";
  for (const useModel of modelChain) {
    attempted.push(useModel || "platform-auto");
    let res;
    try {
      const opts = { visitorToken, messages, max_tokens: 450 };
      if (useModel) opts.model = useModel;
      res = await ctx.ai.chat(opts);
    } catch (err) {
      const info = classifyAiError(err);
      if (info.isAuth) return { ok: false, status: 401, code: "AI_AUTH_REQUIRED", error: info.rawMsg || "unauthorized" };
      if (info.isQuota) return { ok: false, status: 402, code: "AI_QUOTA_EXCEEDED", error: info.rawMsg || "quota_exceeded" };
      lastReason = info.rawMsg || "ctx_ai_exception";
      continue;
    }

    if (res && typeof res === "object" && (res.ok === false || Boolean(res.error))) {
      const info = classifyAiError(res);
      if (info.isAuth) return { ok: false, status: 401, code: "AI_AUTH_REQUIRED", error: info.rawMsg || "unauthorized" };
      if (info.isQuota) return { ok: false, status: 402, code: "AI_QUOTA_EXCEEDED", error: info.rawMsg || "quota_exceeded" };
      lastReason = info.rawMsg || "ctx_ai_error";
      continue;
    }

    const text = extractTextFromAiResponse(res);
    const parsed = extractJsonFromText(text);
    const pov = validateProofOfVision(parsed);
    if (!pov.valid) {
      lastReason = pov.reason;
      continue;
    }
    const actualModel =
      res && typeof res === "object" && typeof res.model === "string" && res.model.trim()
        ? res.model.trim()
        : useModel || "platform-vision";
    return { ok: true, model: actualModel, parsed, sceneSummary: pov.sceneSummary, attempted };
  }

  return { ok: false, status: 503, code: "AI_VISION_UNAVAILABLE", error: lastReason, attempted };
}

async function runVisionModerationViaClarvyKey({
  clarvyKey,
  baseUrl,
  mimeType,
  cleanBase64,
  modelChain,
  extractTextFromAiResponse,
  extractJsonFromText,
  sceneLabel = "相亲树洞",
}) {
  const endpoint = `${baseUrl || DEFAULT_ANTHROPIC_BASE_URL}/v1/messages`;
  const explicitModels = modelChain.filter(Boolean);
  const attempted = [];
  let lastReason = "no_vision_model_succeeded";

  for (const useModel of explicitModels) {
    attempted.push(useModel);
    let res;
    let data;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "x-api-key": clarvyKey,
          Authorization: `Bearer ${clarvyKey}`,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: useModel,
          max_tokens: 450,
          system: VISION_SYSTEM_PROMPT,
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "image",
                  source: { type: "base64", media_type: mimeType, data: cleanBase64 },
                },
                {
                  type: "text",
                  text: `请仔细审阅这张用户计划上传到${sceneLabel}的图片，严格按要求输出 JSON 审核结果。`,
                },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(15000),
      });
      data = await res.json().catch(() => ({}));
    } catch (err) {
      lastReason = String(err?.message || "fetch_error").slice(0, 120);
      continue;
    }

    if (!res.ok) {
      const info = classifyAiError({ status: res.status, error: data?.error || data?.message });
      if (info.isAuth) return { ok: false, status: 401, code: "AI_AUTH_REQUIRED", error: info.rawMsg || "unauthorized" };
      if (info.isQuota) return { ok: false, status: 402, code: "AI_QUOTA_EXCEEDED", error: info.rawMsg || "quota_exceeded" };
      lastReason = info.rawMsg || `HTTP ${res.status}`;
      continue;
    }

    const text = extractTextFromAiResponse(data);
    const parsed = extractJsonFromText(text);
    const pov = validateProofOfVision(parsed);
    if (!pov.valid) {
      lastReason = pov.reason;
      continue;
    }
    const actualModel = typeof data?.model === "string" && data.model.trim() ? data.model.trim() : useModel;
    return { ok: true, model: actualModel, parsed, sceneSummary: pov.sceneSummary, attempted };
  }

  return { ok: false, status: 503, code: "AI_VISION_UNAVAILABLE", error: lastReason, attempted };
}

function runMockVisionModeration(verdictHeader) {
  const raw = str(verdictHeader) || "safe";
  const lower = raw.toLowerCase();
  if (lower === "auth_401" || lower === "error_401" || lower === "401") {
    return { ok: false, status: 401, code: "AI_AUTH_REQUIRED", error: "mock_auth_required" };
  }
  if (lower === "quota_402" || lower === "error_402" || lower === "402") {
    return { ok: false, status: 402, code: "AI_QUOTA_EXCEEDED", error: "mock_quota_exceeded" };
  }
  if (lower === "error_503" || lower === "unavailable_503" || lower === "503") {
    return { ok: false, status: 503, code: "AI_VISION_UNAVAILABLE", error: "mock_vision_unavailable" };
  }
  if (lower === "no_vision") {
    const fakeParsed = {
      saw_image: false,
      scene_summary: "我无法查看图片内容",
      safe: true,
      risk_level: "safe",
      categories: ["none"],
      contains_contact_or_qr: false,
      reason: "纯文本模型无法看图",
    };
    const pov = validateProofOfVision(fakeParsed);
    if (!pov.valid) {
      return { ok: false, status: 503, code: "AI_VISION_UNAVAILABLE", error: pov.reason };
    }
  }
  if (lower.startsWith("blocked") || lower.startsWith("borderline")) {
    const [levelPart, catPart] = raw.split(":");
    const riskLevel = levelPart.trim().toLowerCase() === "borderline" ? "borderline" : "blocked";
    const category = str(catPart).toLowerCase() || "qr_contact_solicitation";
    const parsed = {
      saw_image: true,
      scene_summary: "检测到含违规引导或敏感元素的图片画面",
      safe: false,
      risk_level: riskLevel,
      categories: [category],
      contains_contact_or_qr: category === "qr_contact_solicitation",
      reason: `AI 视觉审核拦截：命中「${getViolationLabel(category)}」安全红线。`,
    };
    return { ok: true, model: "mock-vision-v1", parsed, sceneSummary: parsed.scene_summary };
  }
  const parsed = {
    saw_image: true,
    scene_summary: "清晰自然的日常生活照片，构图正常无违规元素",
    safe: true,
    risk_level: "safe",
    categories: ["none"],
    contains_contact_or_qr: false,
    reason: "图片画面健康合规，未检测到违规、广告或联系方式。",
  };
  return { ok: true, model: "mock-vision-v1", parsed, sceneSummary: parsed.scene_summary };
}

async function readScanQuota(db, userSubHash, ms = Date.now()) {
  const date = dayBjt(ms);
  const row = await db.get(
    "SELECT image_scan_count FROM treehole_daily_quota WHERE user_sub_hash = ? AND date_bjt = ?",
    [userSubHash, date]
  );
  const used = Number(row?.image_scan_count || 0);
  return {
    daily_limit: IMAGE_SCAN_LIMIT,
    used,
    remaining: Math.max(0, IMAGE_SCAN_LIMIT - used),
    date_bjt: date,
    reset_date_bjt: dayBjt(ms + DAY_MS),
  };
}

async function chargeImageScanQuota(db, userSubHash, nowIso, dateBjt) {
  await db.run(
    `INSERT INTO treehole_daily_quota(user_sub_hash, date_bjt, image_scan_count, updated_at)
     VALUES(?, ?, 1, ?)
     ON CONFLICT(user_sub_hash, date_bjt)
     DO UPDATE SET image_scan_count = image_scan_count + 1, updated_at = excluded.updated_at`,
    [userSubHash, dateBjt, nowIso]
  );
}

async function decodeAndValidateImageInput(input = {}) {
  const failDecode = (status, code, message) => ({
    ok: false,
    status,
    code,
    message,
  });

  let declaredMime = "";
  let rawBase64 = "";

  const rawDataUrl = typeof input?.data_url === "string" ? input.data_url.trim() : "";
  const rawDataB64 = typeof input?.data_base64 === "string" ? input.data_base64.trim() : "";
  const rawB64 = typeof input?.base64 === "string" ? input.base64.trim() : "";

  if (rawDataUrl) {
    const m = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(rawDataUrl);
    if (!m) {
      return failDecode(400, "INVALID_IMAGE_FORMAT", "图片数据格式无效，仅支持 JPG / PNG / WebP 位图的 Base64 Data URL。");
    }
    declaredMime = m[1].toLowerCase().trim();
    rawBase64 = m[2];
  } else if (rawDataB64) {
    const dm = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(rawDataB64);
    if (dm) {
      declaredMime = dm[1].toLowerCase().trim();
      rawBase64 = dm[2];
    } else {
      declaredMime = str(input.mime_type).toLowerCase();
      rawBase64 = rawDataB64;
    }
  } else if (rawB64) {
    const dm = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(rawB64);
    if (dm) {
      declaredMime = dm[1].toLowerCase().trim();
      rawBase64 = dm[2];
    } else {
      declaredMime = str(input.mime_type).toLowerCase();
      rawBase64 = rawB64;
    }
  } else {
    return failDecode(400, "INVALID_IMAGE_FORMAT", "缺少图片内容，请选择有效的 JPG / PNG / WebP 图片。");
  }

  if (!ALLOWED_IMAGE_MIMES.has(declaredMime)) {
    return failDecode(400, "INVALID_IMAGE_FORMAT", "仅支持 JPG、PNG、WebP 静态位图，已拒绝 SVG / GIF 或不支持的格式。");
  }

  const cleanBase64 = rawBase64.replace(/\s+/g, "");
  if (!cleanBase64 || cleanBase64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) {
    return failDecode(400, "INVALID_IMAGE_FORMAT", "图片 Base64 编码损坏或非法，请重新选择图片。");
  }
  const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
  if (approxBytes > MAX_IMAGE_BYTES + 4) {
    return failDecode(413, "IMAGE_TOO_LARGE", "单张图片大小不得超过 650 KB，请压缩后再上传。");
  }

  let bytes;
  try {
    bytes = decodeBase64ToBuffer(cleanBase64);
  } catch {
    return failDecode(400, "INVALID_IMAGE_FORMAT", "图片二进制解码失败，请重新选择图片。");
  }

  if (bytes.length > MAX_IMAGE_BYTES) {
    return failDecode(413, "IMAGE_TOO_LARGE", "单张图片大小不得超过 650 KB，请压缩后再上传。");
  }
  if (bytes.length < MIN_IMAGE_BYTES) {
    return failDecode(400, "INVALID_IMAGE_FORMAT", "图片文件过小或已损坏，无法通过校验。");
  }

  const detectedMime = detectImageMagicMime(bytes);
  if (!detectedMime || !ALLOWED_IMAGE_MIMES.has(detectedMime)) {
    return failDecode(400, "INVALID_IMAGE_FORMAT", "图片真实文件头校验未通过，仅允许 JPG / PNG / WebP 位图（严禁 SVG / GIF）。");
  }
  if (detectedMime !== declaredMime) {
    return failDecode(400, "INVALID_IMAGE_FORMAT", "图片声明类型与真实二进制格式不一致，已拒绝上传。");
  }

  // M8：服务端二进制头解析真实宽高（彻底忽略客户端自报 width/height，防像素炸弹与伪造尺寸）
  const realDims = parseRealImageDimensions(bytes, detectedMime);
  if (
    !realDims ||
    !Number.isSafeInteger(realDims.width) ||
    !Number.isSafeInteger(realDims.height) ||
    realDims.width < MIN_IMAGE_DIM ||
    realDims.height < MIN_IMAGE_DIM ||
    realDims.width > MAX_IMAGE_DIM ||
    realDims.height > MAX_IMAGE_DIM ||
    realDims.width * realDims.height > MAX_IMAGE_PIXELS
  ) {
    return failDecode(
      400,
      "INVALID_IMAGE_DIMENSIONS",
      `图片真实宽高不合法或文件头已损坏（须为 ${MIN_IMAGE_DIM}×${MIN_IMAGE_DIM} 至 ${MAX_IMAGE_DIM}×${MAX_IMAGE_DIM} 且总像素不超过 ${MAX_IMAGE_PIXELS / 1_000_000}00 万）。`
    );
  }

  const sha256 = await sha256HexBytes(bytes);
  return {
    ok: true,
    declaredMime,
    detectedMime,
    cleanBase64,
    bytes,
    byteSize: bytes.length,
    sha256,
    width: realDims.width,
    height: realDims.height,
  };
}

export async function scanAndVerifyImagePayload(ctx, db, auth, input = {}, deps = {}) {
  const {
    getHeader,
    extractAuthFromReq,
    extractJsonFromText,
    extractTextFromAiResponse,
    validateOfficialBaseUrl,
    normalizeModelSlug,
    sceneLabel = "相亲树洞",
    skipQuotaCharge = false,
  } = deps;
  const failScan = (status, code, message, extra = {}, aiFailureMeta = null) => ({
    ok: false,
    status,
    body: { ok: false, code, message, ...extra },
    ...(aiFailureMeta ? { aiFailureMeta } : {}),
  });

  const decoded = await decodeAndValidateImageInput(input);
  if (!decoded.ok) {
    return failScan(decoded.status, decoded.code, decoded.message);
  }
  const { detectedMime, cleanBase64, bytes, sha256, width, height } = decoded;

  const ms = Date.now();
  const now = new Date(ms).toISOString();
  const date = dayBjt(ms);
  const preQuota = await readScanQuota(db, auth.subHash, ms);
  if (preQuota.used >= IMAGE_SCAN_LIMIT) {
    return failScan(
      429,
      "IMAGE_SCAN_DAILY_LIMIT",
      `每个账号每日最多执行 ${IMAGE_SCAN_LIMIT} 次图片 AI 视觉扫描，今日额度已用完，明日 00:00（北京时间）重置。`,
      { scan_quota: preQuota }
    );
  }

  // SHA-256 命中近期（30天内）高危拦截缓存：直接拦回 422，不重复消耗访客 AI 额度
  const cutoff30d = new Date(ms - REJECTION_CACHE_TTL_MS).toISOString();
  const cachedRejection = await db.get(
    `SELECT risk_level, categories_json, reason, ai_model FROM treehole_image_rejections
     WHERE sha256 = ? AND created_at > ? ORDER BY id DESC LIMIT 1`,
    [sha256, cutoff30d]
  );
  if (cachedRejection) {
    return {
      ok: false,
      status: 422,
      body: {
        ok: false,
        code: "IMAGE_MODERATION_BLOCKED",
        verdict: "blocked",
        risk_level: cachedRejection.risk_level || "blocked",
        categories: safeParseJsonArray(cachedRejection.categories_json),
        message: cachedRejection.reason || "该图片此前已被 AI 视觉安全扫描拦截，禁止重复上传。",
        ai_model: cachedRejection.ai_model || "hash-cache",
      },
    };
  }

  const buildAiFailureMeta = (failureCode, failureReason) => ({
    sha256,
    mimeType: detectedMime,
    byteSize: bytes.length,
    width,
    height,
    failureCode,
    failureReason: sanitizePublicReason(failureReason),
    nowMs: ms,
    nowIso: now,
  });

  // 严格使用访客本人凭证，绝不使用服务端密钥兜底
  const reqAuth =
    typeof extractAuthFromReq === "function"
      ? extractAuthFromReq(ctx.req)
      : {
          visitorToken: getHeader(ctx.req, "X-OC-Visitor-Token"),
          clarvyKey: getHeader(ctx.req, "X-Clarvy-Key") || getHeader(ctx.req, "X-Api-Key"),
        };
  const visitorToken = str(reqAuth?.visitorToken);
  const clarvyKey = str(reqAuth?.clarvyKey);

  let aiRes = null;
  if (isMockAiEnabled(ctx) && (visitorToken.startsWith("dev-mock:") || clarvyKey.startsWith("dev-mock:"))) {
    aiRes = runMockVisionModeration(getHeader(ctx.req, "X-Mock-Vision-Verdict"));
  } else {
    if (!visitorToken && !clarvyKey) {
      const msg = "上传图片需调用您本人的从简 AI 视觉安全扫描，请先登录并完成 AI 授权。";
      return failScan(401, "AI_AUTH_REQUIRED", msg, {}, buildAiFailureMeta("AI_AUTH_REQUIRED", msg));
    }
    const modelChain = buildVisionModelChain(input?.model, normalizeModelSlug);

    if (visitorToken) {
      aiRes = await runVisionModerationViaVisitorSso({
        ctx,
        visitorToken,
        mimeType: detectedMime,
        cleanBase64,
        modelChain,
        extractTextFromAiResponse,
        extractJsonFromText,
        sceneLabel,
      });
      if (!aiRes.ok && (aiRes.status === 401 || aiRes.status === 402)) {
        const msg =
          aiRes.status === 401
            ? "从简账号 AI 授权已失效或未开启 AI 权限，请重新点击一键授权后再扫描图片。"
            : "您的从简 AI 额度不足，无法完成图片安全扫描；可充值后再试或移除图片仅发纯文字。";
        return failScan(aiRes.status, aiRes.code, msg, {}, buildAiFailureMeta(aiRes.code, msg));
      }
    }

    if ((!aiRes || !aiRes.ok) && clarvyKey) {
      const rawBaseUrl = getHeader(ctx.req, "X-Clarvy-Base-Url") || str(input?.base_url);
      let validatedBaseUrl = DEFAULT_ANTHROPIC_BASE_URL;
      if (rawBaseUrl && typeof validateOfficialBaseUrl === "function") {
        const check = validateOfficialBaseUrl(rawBaseUrl);
        if (!check.ok) {
          return failScan(400, "INVALID_BASE_URL", check.error);
        }
        validatedBaseUrl = check.baseUrl;
      }
      aiRes = await runVisionModerationViaClarvyKey({
        clarvyKey,
        baseUrl: validatedBaseUrl,
        mimeType: detectedMime,
        cleanBase64,
        modelChain,
        extractTextFromAiResponse,
        extractJsonFromText,
        sceneLabel,
      });
    }
  }

  if (!aiRes || !aiRes.ok) {
    const st = aiRes?.status === 401 ? 401 : aiRes?.status === 402 ? 402 : 503;
    const code =
      st === 401 ? "AI_AUTH_REQUIRED" : st === 402 ? "AI_QUOTA_EXCEEDED" : "AI_VISION_UNAVAILABLE";
    const msg =
      st === 401
        ? "从简账号 AI 授权已失效或未开启 AI 权限，请重新登录后再扫描图片。"
        : st === 402
          ? "您的从简 AI 额度不足，无法完成图片安全扫描；可充值后再试或移除图片仅发纯文字。"
          : "AI 视觉安全扫描服务暂时不可用或当前通道无视觉能力。为保障社区清朗，严禁跳过扫描上传图片，请稍后重试或仅发纯文字。";
    return failScan(st, code, msg, {}, buildAiFailureMeta(code, msg));
  }

  // 严格 Fail-Closed 判定（强制二次校验 JSON 完整结构，缺项或错型一律拒收不落盘）
  const parsed = aiRes.parsed;
  const schemaCheck = validateProofOfVision(parsed);
  if (!schemaCheck.valid) {
    const msg = "AI 视觉安全审核返回结构不完整，为保障社区安全已拒绝上传，请稍后重试或仅发纯文字。";
    return failScan(503, "AI_VISION_UNAVAILABLE", msg, {}, buildAiFailureMeta("AI_VISION_UNAVAILABLE", msg));
  }
  const actualModel = str(aiRes.model) || "platform-vision";
  const sceneSummary = sanitizePublicReason(schemaCheck.sceneSummary || aiRes.sceneSummary, "画面已解析").slice(0, 100);
  const riskLevel = parsed.risk_level.trim().toLowerCase();
  const rawCategories = parsed.categories;
  const violationCategories = [];
  for (const c of rawCategories) {
    if (typeof c !== "string" || c.trim().length === 0) {
      const msg = "AI 视觉安全审核返回了无效空白分类，为保障社区安全已拒绝上传，请稍后重试或仅发纯文字。";
      return failScan(503, "AI_VISION_UNAVAILABLE", msg, {}, buildAiFailureMeta("AI_VISION_UNAVAILABLE", msg));
    }
    const norm = c.trim().toLowerCase();
    if (norm !== "none" && norm !== "safe" && norm !== "clean" && norm !== "ok") {
      if (!violationCategories.includes(norm)) violationCategories.push(norm);
    }
  }
  const containsContactOrQr = parsed.contains_contact_or_qr === true;
  if (containsContactOrQr && !violationCategories.includes("qr_contact_solicitation")) {
    violationCategories.push("qr_contact_solicitation");
  }

  const isStrictlySafe =
    parsed.saw_image === true &&
    typeof parsed.safe === "boolean" &&
    parsed.safe === true &&
    typeof parsed.risk_level === "string" &&
    ALLOWED_VISION_RISK_LEVELS.has(riskLevel) &&
    riskLevel === "safe" &&
    typeof parsed.reason === "string" &&
    parsed.reason.trim().length >= 2 &&
    typeof parsed.contains_contact_or_qr === "boolean" &&
    !containsContactOrQr &&
    Array.isArray(parsed.categories) &&
    parsed.categories.length > 0 &&
    parsed.categories.every((c) => typeof c === "string" && c.trim().length > 0) &&
    violationCategories.length === 0 &&
    schemaCheck.sceneSummary.length >= 4;

  if (!isStrictlySafe) {
    const primaryCategory = violationCategories[0] || "policy_violation";
    const blockReason = sanitizePublicReason(
      parsed.reason,
      `图片未通过 AI 视觉安全审核（${getViolationLabel(primaryCategory)}），已禁止上传。`
    );
    const storedRisk = riskLevel === "borderline" ? "borderline" : "blocked";

    // 严禁保存违规图片二进制/base64，仅落库 sha256 与审计摘要
    await db.run(
      `INSERT INTO treehole_image_rejections(sha256, uploader_sub_hash, risk_level, categories_json, reason, ai_model, created_at)
       VALUES(?, ?, ?, ?, ?, ?, ?)`,
      [sha256, auth.subHash, storedRisk, JSON.stringify(violationCategories.length ? violationCategories : [primaryCategory]), blockReason, actualModel, now]
    );
    await db.run(
      `INSERT INTO treehole_patrol_actions(run_uid, target_type, target_id, target_uid, action, violation_type, reason, detector, created_at)
       VALUES('upload_gate', 'image', 0, ?, 'blocked_upload', ?, ?, 'ai_vision', ?)`,
      [`img_rej_${sha256.slice(0, 12)}`, primaryCategory, blockReason, now]
    );
    if (!skipQuotaCharge) {
      await chargeImageScanQuota(db, auth.subHash, now, date);
    }

    return {
      ok: false,
      status: 422,
      freshAiVerdict: true,
      body: {
        ok: false,
        code: "IMAGE_MODERATION_BLOCKED",
        verdict: "blocked",
        risk_level: storedRisk,
        categories: violationCategories.length ? violationCategories : [primaryCategory],
        message: blockReason,
        ai_model: actualModel,
      },
    };
  }

  const aiReason = sanitizePublicReason(parsed.reason, "图片通过 AI 视觉安全审核，未发现违规内容。");
  if (!skipQuotaCharge) {
    await chargeImageScanQuota(db, auth.subHash, now, date);
  }
  const scanQuota = await readScanQuota(db, auth.subHash, ms);

  return {
    ok: true,
    sha256,
    mimeType: detectedMime,
    byteSize: bytes.length,
    width,
    height,
    cleanBase64,
    aiModel: actualModel,
    sceneSummary,
    aiReason,
    scannedAt: now,
    scannedMs: ms,
    scanQuota,
  };
}

function formatPendingRescanRow(row) {
  return {
    pending_uid: row.pending_uid,
    sha256_short: String(row.sha256 || "").slice(0, 12),
    sha256: row.sha256,
    mime_type: row.mime_type,
    byte_size: Number(row.byte_size || 0),
    width: Number(row.width || 0),
    height: Number(row.height || 0),
    failure_code: row.failure_code || "",
    failure_reason: row.failure_reason || "",
    expires_at: row.expires_at,
  };
}

export async function handleImageScan(
  ctx,
  db,
  auth,
  {
    getHeader,
    readJsonBody,
    extractAuthFromReq,
    extractJsonFromText,
    extractTextFromAiResponse,
    validateOfficialBaseUrl,
    normalizeModelSlug,
  }
) {
  const input = (await readJsonBody(ctx.req)) || {};

  // M4 补齐：在调用上游 AI 前先校验格式/尺寸，并检查该账号活跃未过期占位是否已达 10 上限（且当前 sha256 不在可复用占位中），
  // 若已达上限立即拦截 429 PENDING_RESCAN_LIMIT，不白耗上游 AI 额度！
  const preDecoded = await decodeAndValidateImageInput(input);
  if (!preDecoded.ok) {
    return errorJson(ctx, preDecoded.status, preDecoded.code, preDecoded.message);
  }
  const preNowIso = new Date().toISOString();
  const preActiveRow = await db.get(
    `SELECT COUNT(*) AS cnt
     FROM treehole_image_pending_rescans
     WHERE uploader_sub_hash = ? AND status IN ('pending_rescan', 'rescanning') AND expires_at > ?`,
    [auth.subHash, preNowIso]
  );
  if (Number(preActiveRow?.cnt || 0) >= MAX_ACTIVE_PENDING_RESCANS_PER_USER) {
    const preReusable = await db.get(
      `SELECT id
       FROM treehole_image_pending_rescans
       WHERE uploader_sub_hash = ? AND sha256 = ? AND status = 'pending_rescan'
         AND target_type = '' AND target_id = 0 AND expires_at > ?
       LIMIT 1`,
      [auth.subHash, preDecoded.sha256, preNowIso]
    );
    if (!preReusable?.id) {
      return errorJson(
        ctx,
        429,
        "PENDING_RESCAN_LIMIT",
        `您的待补审图片占位已达上限（最多 ${MAX_ACTIVE_PENDING_RESCANS_PER_USER} 张），请先完成补审或等待过期后再试。`
      );
    }
  }

  const scan = await scanAndVerifyImagePayload(ctx, db, auth, input, {
    getHeader,
    extractAuthFromReq,
    extractJsonFromText,
    extractTextFromAiResponse,
    validateOfficialBaseUrl,
    normalizeModelSlug,
    sceneLabel: "相亲树洞",
  });
  if (!scan.ok) {
    // V5.17.0：仅当通过格式/魔数/尺寸/30天拦截黑名单校验后遇 AI 故障（401/402/503，绝不含 422）时，
    // 严格保持原状态码 Fail-Closed 不放行、不落盘二进制，仅写入非二进制 sha256 待补审占位并返回 rescan_ticket。
    if (
      (scan.status === 401 || scan.status === 402 || scan.status === 503) &&
      scan.aiFailureMeta
    ) {
      const meta = scan.aiFailureMeta;
      const defaultExpiresAt = new Date(meta.nowMs + PENDING_RESCAN_TTL_MS).toISOString();

      // M4：同账号同图若已有未绑定且未过期的待补审占位，幂等复用且不无限延展 expires_at（保持原 72h 上限）；
      // 否则强校验单账号活跃占位总数 <= 10（超出返 429 PENDING_RESCAN_LIMIT）。
      const ticketResult = await runInDbTransaction(db, async (tx) => {
        const reusable = await tx.get(
          `SELECT id, pending_uid, created_at, expires_at
           FROM treehole_image_pending_rescans
           WHERE uploader_sub_hash = ? AND sha256 = ? AND status = 'pending_rescan'
             AND target_type = '' AND target_id = 0 AND expires_at > ?
           ORDER BY id DESC LIMIT 1`,
          [auth.subHash, meta.sha256, meta.nowIso]
        );
        if (reusable?.id && reusable?.pending_uid) {
          const createdMs = Date.parse(reusable.created_at || "");
          const maxExpiresAt = Number.isFinite(createdMs)
            ? new Date(createdMs + PENDING_RESCAN_TTL_MS).toISOString()
            : reusable.expires_at;
          const keptExpiresAt =
            reusable.expires_at && reusable.expires_at <= maxExpiresAt ? reusable.expires_at : maxExpiresAt;
          await tx.run(
            `UPDATE treehole_image_pending_rescans
             SET mime_type = ?, byte_size = ?, width = ?, height = ?,
                 failure_code = ?, failure_reason = ?, expires_at = ?, updated_at = ?
             WHERE id = ? AND status = 'pending_rescan'`,
            [
              meta.mimeType,
              meta.byteSize,
              meta.width,
              meta.height,
              meta.failureCode,
              meta.failureReason,
              keptExpiresAt,
              meta.nowIso,
              reusable.id,
            ]
          );
          return { ok: true, pendingUid: reusable.pending_uid, expiresAt: keptExpiresAt, reused: true };
        }

        const activeRow = await tx.get(
          `SELECT COUNT(*) AS cnt
           FROM treehole_image_pending_rescans
           WHERE uploader_sub_hash = ? AND status IN ('pending_rescan', 'rescanning') AND expires_at > ?`,
          [auth.subHash, meta.nowIso]
        );
        if (Number(activeRow?.cnt || 0) >= MAX_ACTIVE_PENDING_RESCANS_PER_USER) {
          return { ok: false, limitExceeded: true };
        }

        const pendingUid = "prs_" + randomHex(12);
        await tx.run(
          `INSERT INTO treehole_image_pending_rescans(
            pending_uid, sha256, uploader_sub_hash, target_type, target_id,
            mime_type, byte_size, width, height, failure_code, failure_reason,
            status, lease_token, attached_image_uid, created_at, expires_at, updated_at
          ) VALUES(?, ?, ?, '', 0, ?, ?, ?, ?, ?, ?, 'pending_rescan', '', '', ?, ?, ?)`,
          [
            pendingUid,
            meta.sha256,
            auth.subHash,
            meta.mimeType,
            meta.byteSize,
            meta.width,
            meta.height,
            meta.failureCode,
            meta.failureReason,
            meta.nowIso,
            defaultExpiresAt,
            meta.nowIso,
          ]
        );
        return { ok: true, pendingUid, expiresAt: defaultExpiresAt, reused: false };
      });

      if (!ticketResult.ok && ticketResult.limitExceeded) {
        return errorJson(
          ctx,
          429,
          "PENDING_RESCAN_LIMIT",
          `您的待补审图片占位已达上限（最多 ${MAX_ACTIVE_PENDING_RESCANS_PER_USER} 张），请先完成补审或等待过期后再试。`
        );
      }

      return respond(
        ctx,
        {
          ...scan.body,
          rescan_ticket: {
            pending_uid: ticketResult.pendingUid,
            sha256: meta.sha256,
            mime_type: meta.mimeType,
            byte_size: meta.byteSize,
            width: meta.width,
            height: meta.height,
            failure_code: meta.failureCode,
            failure_reason: meta.failureReason,
            expires_at: ticketResult.expiresAt,
            reused: ticketResult.reused,
          },
        },
        scan.status
      );
    }
    return respond(ctx, scan.body, scan.status);
  }

  // 严格通过：落库 pending_bind（2 小时内绑定帖子/回帖，过期由巡查清理）
  const imageUid = "img_" + randomHex(16);
  const expiresAt = new Date(scan.scannedMs + IMAGE_PENDING_TTL_MS).toISOString();

  await db.run(
    `INSERT INTO treehole_images(
      image_uid, sha256, uploader_sub_hash, mime_type, byte_size, width, height, data_base64,
      ai_verified, ai_verdict, ai_risk_level, ai_model, ai_scene_summary, ai_reason, scanned_at,
      target_type, target_id, sort_order, status, expires_at, created_at
    ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 1, 'safe', 'safe', ?, ?, ?, ?, '', 0, 0, 'pending_bind', ?, ?)`,
    [
      imageUid,
      scan.sha256,
      auth.subHash,
      scan.mimeType,
      scan.byteSize,
      scan.width,
      scan.height,
      scan.cleanBase64,
      scan.aiModel,
      scan.sceneSummary,
      scan.aiReason,
      scan.scannedAt,
      expiresAt,
      scan.scannedAt,
    ]
  );

  return respond(
    ctx,
    {
      ok: true,
      verdict: "safe",
      image: {
        uid: imageUid,
        url: `/api/treehole/images/${imageUid}`,
        mime_type: scan.mimeType,
        width: scan.width,
        height: scan.height,
        size_bytes: scan.byteSize,
        ai_verified: true,
        ai_model: scan.aiModel,
        ai_reason: scan.aiReason,
        scene_summary: scan.sceneSummary,
        scanned_at: scan.scannedAt,
      },
      scan_quota: scan.scanQuota,
    },
    200
  );
}

/* ==================== V5.17.0 待补审占位校验、绑定与一键重扫 ==================== */

export async function validatePendingRescanUids(db, userSubHash, rawPendingUids, maxRemaining, nowIso) {
  if (rawPendingUids === undefined || rawPendingUids === null) {
    return { ok: true, uids: [] };
  }
  if (!Array.isArray(rawPendingUids)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_PENDING_RESCAN",
      message: "待补审占位参数必须为 pending_rescan_uids 数组。",
    };
  }
  const deduped = [];
  const seen = new Set();
  for (const item of rawPendingUids) {
    const s = str(item);
    if (!s) continue;
    if (!/^[A-Za-z0-9_-]{6,80}$/.test(s)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PENDING_RESCAN",
        message: "待补审占位凭证格式无效。",
      };
    }
    if (!seen.has(s)) {
      seen.add(s);
      deduped.push(s);
    }
  }
  if (deduped.length > maxRemaining) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_PENDING_RESCAN",
      message: `每篇帖子最多附带 ${MAX_IMAGES_PER_POST} 张图片（含已审核图与待补审占位）。`,
    };
  }
  for (const uid of deduped) {
    const row = await db.get(
      `SELECT pending_uid, uploader_sub_hash, target_type, target_id, status, expires_at
       FROM treehole_image_pending_rescans WHERE pending_uid = ?`,
      [uid]
    );
    if (
      !row ||
      row.uploader_sub_hash !== userSubHash ||
      row.status !== "pending_rescan" ||
      row.target_type !== "" ||
      Number(row.target_id || 0) !== 0 ||
      !row.expires_at ||
      row.expires_at <= nowIso
    ) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PENDING_RESCAN",
        message: "所选待补审占位不存在、已过期、已被绑定或不属于当前账号。",
      };
    }
  }
  return { ok: true, uids: deduped };
}

export async function bindPendingRescansToPost(
  db,
  userSubHash,
  pendingUids,
  postId,
  nowIso,
  { strict = false } = {}
) {
  if (!Array.isArray(pendingUids) || pendingUids.length === 0) return [];
  for (const puid of pendingUids) {
    const bound = await db.get(
      `UPDATE treehole_image_pending_rescans
       SET target_type = 'post', target_id = ?, updated_at = ?
       WHERE pending_uid = ? AND uploader_sub_hash = ? AND status = 'pending_rescan'
         AND target_type = '' AND target_id = 0 AND expires_at > ?
       RETURNING id`,
      [postId, nowIso, puid, userSubHash, nowIso]
    );
    if (strict && !bound?.id) {
      const err = new Error("PENDING_RESCAN_BIND_CONFLICT");
      err.code = "IMAGE_BIND_CONFLICT";
      err.status = 409;
      err.publicMessage = "所选待补审图片占位已被其他帖子绑定或已过期，请刷新后重试。";
      throw err;
    }
  }
  const rows = await db.query(
    `SELECT pending_uid, sha256, mime_type, byte_size, width, height, failure_code, failure_reason, expires_at
     FROM treehole_image_pending_rescans
     WHERE target_type = 'post' AND target_id = ? AND uploader_sub_hash = ?
       AND status = 'pending_rescan' AND expires_at > ?
     ORDER BY id ASC`,
    [postId, userSubHash, nowIso]
  );
  return rows.map(formatPendingRescanRow);
}

export async function loadAuthorPendingRescansMap(db, userSubHash, postIds, nowIso = new Date().toISOString()) {
  const map = new Map();
  if (!userSubHash) return map;
  const ids = Array.from(new Set((postIds || []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0)));
  if (ids.length === 0) return map;
  const placeholders = ids.map(() => "?").join(",");
  const rows = await db.query(
    `SELECT pending_uid, target_id, sha256, mime_type, byte_size, width, height, failure_code, failure_reason, expires_at
     FROM treehole_image_pending_rescans
     WHERE target_type = 'post' AND target_id IN (${placeholders})
       AND uploader_sub_hash = ? AND status = 'pending_rescan' AND expires_at > ?
     ORDER BY id ASC`,
    [...ids, userSubHash, nowIso]
  );
  for (const row of rows) {
    const tid = Number(row.target_id);
    if (!map.has(tid)) map.set(tid, []);
    map.get(tid).push(formatPendingRescanRow(row));
  }
  return map;
}

export async function handleImageRescan(
  ctx,
  db,
  auth,
  {
    getHeader,
    readJsonBody,
    extractAuthFromReq,
    extractJsonFromText,
    extractTextFromAiResponse,
    validateOfficialBaseUrl,
    normalizeModelSlug,
  }
) {
  // M3：封禁期入口即拦截补审与挂图
  const entryBan = await isUserBanned(db, auth.subHash);
  if (entryBan.banned) {
    return errorJson(
      ctx,
      403,
      "USER_BANNED",
      entryBan.reason || "您当前处于临时封禁期，暂时无法补审或挂载图片。",
      { banned_until: entryBan.banned_until }
    );
  }

  const input = (await readJsonBody(ctx.req)) || {};
  const pendingUid = str(input?.pending_uid);
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(pendingUid)) {
    return errorJson(ctx, 400, "INVALID_PENDING_RESCAN", "请提供有效的待补审记录编号 pending_uid。");
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const leaseCutoffIso = new Date(nowMs - RESCAN_LEASE_MS).toISOString();
  const pending = await db.get(
    `SELECT id, pending_uid, sha256, uploader_sub_hash, target_type, target_id,
            mime_type, byte_size, width, height, failure_code, failure_reason,
            status, attached_image_uid, expires_at, updated_at
     FROM treehole_image_pending_rescans WHERE pending_uid = ?`,
    [pendingUid]
  );
  if (!pending) {
    return errorJson(ctx, 404, "PENDING_RESCAN_NOT_FOUND", "未找到对应的待补审图片占位记录。");
  }
  if (pending.uploader_sub_hash !== auth.subHash) {
    return errorJson(ctx, 403, "FORBIDDEN", "仅原上传作者本人可以补审并挂载该图片。");
  }
  if (pending.status === "rescanned_attached") {
    return errorJson(ctx, 409, "ALREADY_RESCANNED", "该待补审图片已完成补审并挂载，无需重复操作。", {
      attached_image_uid: pending.attached_image_uid || "",
    });
  }
  if (pending.status === "rejected") {
    return errorJson(ctx, 409, "ALREADY_REJECTED", "该图片已被 AI 视觉审核拦截，禁止再次补审。");
  }
  if (pending.status === "expired" || !pending.expires_at || pending.expires_at <= nowIso) {
    if (pending.status === "pending_rescan" || pending.status === "rescanning") {
      await db.run(
        "UPDATE treehole_image_pending_rescans SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('pending_rescan', 'rescanning')",
        [nowIso, pending.id]
      );
    }
    return errorJson(ctx, 410, "PENDING_RESCAN_EXPIRED", "该待补审占位已超过 72 小时有效期，请重新上传图片扫描。");
  }
  if (pending.status === "rescanning" && String(pending.updated_at || "") > leaseCutoffIso) {
    return errorJson(ctx, 409, "RESCAN_IN_PROGRESS", "该图片正在补审中，请稍候片刻勿重复提交。");
  }
  if (pending.status !== "pending_rescan" && pending.status !== "rescanning") {
    return errorJson(ctx, 409, "INVALID_PENDING_STATUS", "该待补审记录当前状态不可执行补审。");
  }

  const hasPostTarget = pending.target_type === "post" && Number(pending.target_id) > 0;
  if (hasPostTarget) {
    const post = await db.get(
      "SELECT id, status, author_sub_hash FROM treehole_posts WHERE id = ?",
      [pending.target_id]
    );
    if (!post || post.status !== "published" || post.author_sub_hash !== auth.subHash) {
      return errorJson(ctx, 409, "TARGET_POST_UNAVAILABLE", "原树洞帖已不存在或已下线，无法挂载图片。");
    }
    const cntRow = await db.get(
      `SELECT COUNT(*) AS cnt FROM treehole_images
       WHERE target_type = 'post' AND target_id = ? AND status = 'published'`,
      [pending.target_id]
    );
    if (Number(cntRow?.cnt || 0) >= MAX_IMAGES_PER_POST) {
      return errorJson(ctx, 409, "POST_IMAGE_LIMIT_REACHED", `原帖已达到 ${MAX_IMAGES_PER_POST} 张图片上限，无法继续挂载。`);
    }
  }

  // 严格解码、解析真实二进制头宽高并校验 sha256 === pending.sha256（防掉包其他图片）
  const normalizedInput = {
    ...input,
    mime_type: str(input?.mime_type) || pending.mime_type,
  };
  const decoded = await decodeAndValidateImageInput(normalizedInput);
  if (!decoded.ok) {
    return errorJson(ctx, decoded.status, decoded.code, decoded.message);
  }
  if (decoded.sha256 !== pending.sha256) {
    return errorJson(
      ctx,
      400,
      "RESCAN_HASH_MISMATCH",
      "请选择与原待补审记录一致的同一张图片（文件指纹 SHA-256 不匹配）。"
    );
  }

  // R3：调用 AI 之前通过单条原子 UPDATE 抢占唯一 lease_token + 60 秒 rescanning 租约，旧执行者失权、绝不误改新租约
  const leaseToken = "lse_" + randomHex(12);
  const leaseNowIso = new Date().toISOString();
  const leaseStaleCutoff = new Date(Date.now() - RESCAN_LEASE_MS).toISOString();
  const leased = await db.get(
    `UPDATE treehole_image_pending_rescans
     SET status = 'rescanning', lease_token = ?, updated_at = ?
     WHERE id = ?
       AND uploader_sub_hash = ?
       AND expires_at > ?
       AND (status = 'pending_rescan' OR (status = 'rescanning' AND updated_at <= ?))
     RETURNING id`,
    [leaseToken, leaseNowIso, pending.id, auth.subHash, leaseNowIso, leaseStaleCutoff]
  );
  if (!leased?.id) {
    return errorJson(ctx, 409, "RESCAN_IN_PROGRESS", "该图片正在补审中或状态已变更，请勿重复提交。");
  }

  const releaseLeaseToPending = async (failureCode = "", failureReason = "") => {
    const relNow = new Date().toISOString();
    try {
      if (failureCode) {
        const released = await db.get(
          `UPDATE treehole_image_pending_rescans
           SET status = 'pending_rescan', lease_token = '', failure_code = ?, failure_reason = ?, updated_at = ?
           WHERE id = ? AND status = 'rescanning' AND lease_token = ?
           RETURNING id`,
          [failureCode, sanitizePublicReason(failureReason, "AI 视觉审核暂不可用"), relNow, pending.id, leaseToken]
        );
        return Boolean(released?.id);
      }
      const released = await db.get(
        `UPDATE treehole_image_pending_rescans
         SET status = 'pending_rescan', lease_token = '', updated_at = ?
         WHERE id = ? AND status = 'rescanning' AND lease_token = ?
         RETURNING id`,
        [relNow, pending.id, leaseToken]
      );
      return Boolean(released?.id);
    } catch (_) {
      return false;
    }
  };

  // AI 视觉安全扫描在事务外执行，绝不在持 SQLite 写锁期间等待网络 I/O；
  // R3/M2：传入 skipQuotaCharge: true，仅在提交事务确认持有有效 lease_token 后扣减 1 次本地扫描额度，避免接管场景双扣
  let scan;
  try {
    scan = await scanAndVerifyImagePayload(ctx, db, auth, normalizedInput, {
      getHeader,
      extractAuthFromReq,
      extractJsonFromText,
      extractTextFromAiResponse,
      validateOfficialBaseUrl,
      normalizeModelSlug,
      sceneLabel: "相亲树洞",
      skipQuotaCharge: true,
    });
  } catch (err) {
    await releaseLeaseToPending("AI_VISION_UNAVAILABLE", "AI 视觉审核请求异常");
    throw err;
  }

  if (!scan.ok) {
    if (scan.status === 422) {
      // R3/M2：拒绝优先 + AI 等待期过期 422 不扣额：
      // - 始终保留全局拒绝记录（treehole_image_rejections）与同 sha256 图片隔离（status='deleted'）；
      // - 事务内取实时时钟重读 freshPending：持当前租约且已过期则标 expired、不扣额并返 410；
      //   持当前租约且未过期才标 rejected、扣 1 次额度并返 422；已失权则不扣额但仍隔离已抢挂图。
      const rejectReason = sanitizePublicReason(scan.body?.message, "图片未通过 AI 视觉安全审核");
      const rejectOutcome = await runInDbTransaction(db, async (tx) => {
        const rejectNowMs = Date.now();
        const rejectNowIso = new Date(rejectNowMs).toISOString();
        const freshPending = await tx.get(
          `SELECT id, status, lease_token, expires_at
           FROM treehole_image_pending_rescans WHERE id = ?`,
          [pending.id]
        );

        await tx.run(
          `UPDATE treehole_images
           SET status = 'deleted'
           WHERE sha256 = ? AND status IN ('published', 'pending_bind')`,
          [pending.sha256]
        );

        const ownsLease =
          Boolean(freshPending) &&
          freshPending.status === "rescanning" &&
          freshPending.lease_token === leaseToken;

        if (ownsLease && (!freshPending.expires_at || freshPending.expires_at <= rejectNowIso)) {
          await tx.run(
            `UPDATE treehole_image_pending_rescans
             SET status = 'expired', lease_token = '', updated_at = ?
             WHERE id = ? AND status = 'rescanning' AND lease_token = ?`,
            [rejectNowIso, pending.id, leaseToken]
          );
          return { expired: true };
        }

        if (ownsLease) {
          const ownedReject = await tx.get(
            `UPDATE treehole_image_pending_rescans
             SET status = 'rejected', lease_token = '', failure_code = 'IMAGE_MODERATION_BLOCKED',
                 failure_reason = ?, updated_at = ?
             WHERE id = ? AND status = 'rescanning' AND lease_token = ?
             RETURNING id`,
            [rejectReason, rejectNowIso, pending.id, leaseToken]
          );
          if (ownedReject?.id && scan.freshAiVerdict) {
            await chargeImageScanQuota(tx, auth.subHash, rejectNowIso, dayBjt(rejectNowMs));
          }
          return { expired: false };
        }

        await tx.run(
          `UPDATE treehole_image_pending_rescans
           SET status = 'rejected', attached_image_uid = '', lease_token = '',
               failure_code = 'IMAGE_MODERATION_BLOCKED', failure_reason = ?, updated_at = ?
           WHERE id = ? AND status = 'rescanned_attached'`,
          [rejectReason, rejectNowIso, pending.id]
        );
        return { expired: false };
      });
      if (rejectOutcome?.expired) {
        return errorJson(ctx, 410, "PENDING_RESCAN_EXPIRED", "该待补审占位已超过 72 小时有效期，请重新上传图片扫描。");
      }
      return respond(ctx, scan.body, 422);
    }
    // R3：故障释放核对 RETURNING id；若未命中说明旧租约已被接管失权，明确返 409 RESCAN_LEASE_LOST 且绝不碰新租约
    const released = await releaseLeaseToPending(
      str(scan.body?.code) || "AI_VISION_UNAVAILABLE",
      scan.body?.message || "AI 视觉审核暂不可用"
    );
    if (!released) {
      return errorJson(ctx, 409, "RESCAN_LEASE_LOST", "补审租约已失效或已被其他请求接管，请刷新后查看最新状态。");
    }
    return respond(ctx, scan.body, scan.status);
  }

  // R3 + M2 + M3：写入阶段紧致 SQLite 事务（用此刻实时时钟重判 TTL、核验 lease_token、复查封禁/拒绝表/最新目标帖、同事务原子落库并扣 1 次额度）
  const imageUid = "img_" + randomHex(16);
  let commitResult;
  try {
    commitResult = await runInDbTransaction(db, async (tx) => {
      const commitNowMs = Date.now();
      const commitNowIso = new Date(commitNowMs).toISOString();
      const commitDateBjt = dayBjt(commitNowMs);
      const imgExpiresAt = new Date(commitNowMs + IMAGE_PENDING_TTL_MS).toISOString();

      const freshPending = await tx.get(
        `SELECT id, pending_uid, sha256, uploader_sub_hash, target_type, target_id,
                status, lease_token, expires_at
         FROM treehole_image_pending_rescans WHERE id = ?`,
        [pending.id]
      );
      if (
        !freshPending ||
        freshPending.uploader_sub_hash !== auth.subHash ||
        freshPending.status !== "rescanning" ||
        freshPending.lease_token !== leaseToken
      ) {
        return {
          ok: false,
          status: 409,
          code: "RESCAN_LEASE_LOST",
          message: "补审租约已失效或已被其他请求接管，请刷新后查看最新状态。",
        };
      }
      if (!freshPending.expires_at || freshPending.expires_at <= commitNowIso) {
        await tx.run(
          `UPDATE treehole_image_pending_rescans
           SET status = 'expired', lease_token = '', updated_at = ?
           WHERE id = ? AND status = 'rescanning' AND lease_token = ?`,
          [commitNowIso, pending.id, leaseToken]
        );
        return {
          ok: false,
          status: 410,
          code: "PENDING_RESCAN_EXPIRED",
          message: "该待补审占位已超过 72 小时有效期，请重新上传图片扫描。",
        };
      }

      const txBan = await isUserBanned(tx, auth.subHash);
      if (txBan.banned) {
        await tx.run(
          `UPDATE treehole_image_pending_rescans
           SET status = 'pending_rescan', lease_token = '', updated_at = ?
           WHERE id = ? AND status = 'rescanning' AND lease_token = ?`,
          [commitNowIso, pending.id, leaseToken]
        );
        return {
          ok: false,
          status: 403,
          code: "USER_BANNED",
          message: txBan.reason || "您当前处于临时封禁期，暂时无法补审或挂载图片。",
          extra: { banned_until: txBan.banned_until },
        };
      }

      const cutoff30d = new Date(commitNowMs - REJECTION_CACHE_TTL_MS).toISOString();
      const rejRow = await tx.get(
        `SELECT risk_level, categories_json, reason, ai_model
         FROM treehole_image_rejections
         WHERE sha256 = ? AND created_at > ?
         ORDER BY id DESC LIMIT 1`,
        [scan.sha256, cutoff30d]
      );
      if (rejRow) {
        const rejReason = sanitizePublicReason(rejRow.reason, "该图片已被 AI 视觉安全审核拦截。");
        await tx.run(
          `UPDATE treehole_image_pending_rescans
           SET status = 'rejected', attached_image_uid = '', lease_token = '',
               failure_code = 'IMAGE_MODERATION_BLOCKED', failure_reason = ?, updated_at = ?
           WHERE id = ? AND status = 'rescanning' AND lease_token = ?`,
          [rejReason, commitNowIso, pending.id, leaseToken]
        );
        await tx.run(
          `UPDATE treehole_images
           SET status = 'deleted'
           WHERE sha256 = ? AND status IN ('published', 'pending_bind')`,
          [scan.sha256]
        );
        return {
          ok: false,
          status: 422,
          rawBody: {
            ok: false,
            code: "IMAGE_MODERATION_BLOCKED",
            verdict: "blocked",
            risk_level: rejRow.risk_level || "blocked",
            categories: safeParseJsonArray(rejRow.categories_json),
            message: rejReason,
            ai_model: rejRow.ai_model || "hash-cache",
          },
        };
      }

      const latestHasPostTarget = freshPending.target_type === "post" && Number(freshPending.target_id) > 0;
      let targetType = "";
      let targetId = 0;
      let sortOrder = 0;
      let imgStatus = "pending_bind";

      if (latestHasPostTarget) {
        const post = await tx.get(
          "SELECT id, status, author_sub_hash, expires_at FROM treehole_posts WHERE id = ?",
          [freshPending.target_id]
        );
        if (
          !post ||
          post.status !== "published" ||
          post.author_sub_hash !== auth.subHash ||
          (post.expires_at && post.expires_at <= commitNowIso)
        ) {
          await tx.run(
            `UPDATE treehole_image_pending_rescans
             SET status = 'deleted', lease_token = '', updated_at = ?
             WHERE id = ? AND status = 'rescanning' AND lease_token = ?`,
            [commitNowIso, pending.id, leaseToken]
          );
          return {
            ok: false,
            status: 409,
            code: "TARGET_POST_UNAVAILABLE",
            message: "原树洞帖已不存在、已过期或已下线，无法挂载图片。",
          };
        }
        const cntRow = await tx.get(
          `SELECT COUNT(*) AS cnt FROM treehole_images
           WHERE target_type = 'post' AND target_id = ? AND status = 'published'`,
          [freshPending.target_id]
        );
        const curCount = Number(cntRow?.cnt || 0);
        if (curCount >= MAX_IMAGES_PER_POST) {
          await tx.run(
            `UPDATE treehole_image_pending_rescans
             SET status = 'pending_rescan', lease_token = '', updated_at = ?
             WHERE id = ? AND status = 'rescanning' AND lease_token = ?`,
            [commitNowIso, pending.id, leaseToken]
          );
          return {
            ok: false,
            status: 409,
            code: "POST_IMAGE_LIMIT_REACHED",
            message: `原帖已达到 ${MAX_IMAGES_PER_POST} 张图片上限，无法继续挂载。`,
          };
        }
        targetType = "post";
        targetId = Number(freshPending.target_id);
        sortOrder = curCount;
        imgStatus = "published";
      }

      await tx.run(
        `INSERT INTO treehole_images(
          image_uid, sha256, uploader_sub_hash, mime_type, byte_size, width, height, data_base64,
          ai_verified, ai_verdict, ai_risk_level, ai_model, ai_scene_summary, ai_reason, scanned_at,
          target_type, target_id, sort_order, status, expires_at, created_at
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 1, 'safe', 'safe', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          imageUid,
          scan.sha256,
          auth.subHash,
          scan.mimeType,
          scan.byteSize,
          scan.width,
          scan.height,
          scan.cleanBase64,
          scan.aiModel,
          scan.sceneSummary,
          scan.aiReason,
          commitNowIso,
          targetType,
          targetId,
          sortOrder,
          imgStatus,
          imgExpiresAt,
          commitNowIso,
        ]
      );

      const claimed = await tx.get(
        `UPDATE treehole_image_pending_rescans
         SET status = 'rescanned_attached', attached_image_uid = ?, lease_token = '', updated_at = ?
         WHERE id = ? AND uploader_sub_hash = ? AND status = 'rescanning' AND lease_token = ?
         RETURNING id`,
        [imageUid, commitNowIso, pending.id, auth.subHash, leaseToken]
      );
      if (!claimed?.id) {
        const err = new Error("RESCAN_LEASE_LOST");
        err.code = "RESCAN_LEASE_LOST";
        err.status = 409;
        throw err;
      }

      await chargeImageScanQuota(tx, auth.subHash, commitNowIso, commitDateBjt);
      const finalScanQuota = await readScanQuota(tx, auth.subHash, commitNowMs);

      return { ok: true, targetType, targetId, boundToPost: latestHasPostTarget, committedAt: commitNowIso, scanQuota: finalScanQuota };
    });
  } catch (err) {
    if (err?.code === "RESCAN_LEASE_LOST") {
      return errorJson(ctx, 409, "RESCAN_LEASE_LOST", "补审租约已失效或已被其他请求接管，请刷新后查看最新状态。");
    }
    await releaseLeaseToPending();
    throw err;
  }

  if (!commitResult.ok) {
    if (commitResult.rawBody) {
      return respond(ctx, commitResult.rawBody, commitResult.status);
    }
    return errorJson(ctx, commitResult.status, commitResult.code, commitResult.message, commitResult.extra || {});
  }

  return respond(
    ctx,
    {
      ok: true,
      attached: true,
      bound_to_post: Boolean(commitResult.boundToPost),
      pending_uid: pending.pending_uid,
      target_type: commitResult.targetType,
      target_id: commitResult.targetId,
      image: {
        uid: imageUid,
        url: `/api/treehole/images/${imageUid}`,
        mime_type: scan.mimeType,
        width: scan.width,
        height: scan.height,
        size_bytes: scan.byteSize,
        ai_verified: true,
        ai_model: scan.aiModel,
        ai_reason: scan.aiReason,
        scene_summary: scan.sceneSummary,
        scanned_at: commitResult.committedAt,
      },
      scan_quota: commitResult.scanQuota,
    },
    200
  );
}

/* ==================== 安全图片分发与绑定辅助 ==================== */

export async function handleImageServe(ctx, db, imageUid, { authenticate, getHeader }) {
  // H1：强制要求已验签登录态（支持 Header 或 HttpOnly mr_vtok Cookie），杜绝匿名/无凭证直链绕过双向拉黑
  const auth = await authenticate(ctx, db, getHeader);
  if (!auth || !auth.ok || auth.verified !== true) {
    return errorJson(ctx, 401, "AUTH_REQUIRED", "请先登录后再查看树洞配图。");
  }
  const viewerSubHash = auth.subHash;

  const uid = str(imageUid);
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(uid)) {
    return errorJson(ctx, 404, "IMAGE_NOT_FOUND", "图片不存在或不可访问。");
  }
  const row = await db.get(
    `SELECT image_uid, sha256, uploader_sub_hash, mime_type, data_base64, ai_verified, ai_verdict,
            target_type, target_id, status, expires_at
     FROM treehole_images WHERE image_uid = ? AND ai_verified = 1 AND ai_verdict = 'safe'`,
    [uid]
  );
  if (!row || !row.data_base64) {
    return errorJson(ctx, 404, "IMAGE_NOT_FOUND", "图片不存在或不可访问。");
  }

  // R3：分发前二次校验 30 天高危拒绝表，彻底消灭「已有拒绝记录但图片仍可分发」的相反裁决窗口
  if (row.sha256) {
    const cutoff30d = new Date(Date.now() - REJECTION_CACHE_TTL_MS).toISOString();
    const rejHit = await db.get(
      `SELECT 1 AS hit FROM treehole_image_rejections
       WHERE sha256 = ? AND created_at > ? LIMIT 1`,
      [row.sha256, cutoff30d]
    );
    if (rejHit?.hit) {
      return errorJson(ctx, 404, "IMAGE_NOT_FOUND", "图片不存在或已下线。");
    }
  }

  let allowed = false;
  let ownerSubHashes = [];
  if (row.uploader_sub_hash) ownerSubHashes.push(row.uploader_sub_hash);
  const nowIso = new Date().toISOString();

  if (row.status === "published") {
    if (row.target_type === "post" && Number(row.target_id) > 0) {
      const parent = await db.get(
        `SELECT author_sub_hash FROM treehole_posts
         WHERE id = ? AND status = 'published' AND (expires_at = '' OR expires_at > ?)`,
        [row.target_id, nowIso]
      );
      if (parent) {
        allowed = true;
        if (parent.author_sub_hash) ownerSubHashes.push(parent.author_sub_hash);
      }
    } else if (row.target_type === "reply" && Number(row.target_id) > 0) {
      const parent = await db.get(
        `SELECT r.author_sub_hash AS reply_author, p.author_sub_hash AS post_author
         FROM treehole_replies r
         JOIN treehole_posts p ON p.id = r.post_id
         WHERE r.id = ? AND r.status = 'published' AND p.status = 'published'
           AND (p.expires_at = '' OR p.expires_at > ?)`,
        [row.target_id, nowIso]
      );
      if (parent) {
        allowed = true;
        if (parent.reply_author) ownerSubHashes.push(parent.reply_author);
        if (parent.post_author) ownerSubHashes.push(parent.post_author);
      }
    }
  } else if (row.status === "pending_bind") {
    if (row.expires_at && row.expires_at > nowIso) {
      if (viewerSubHash && viewerSubHash === row.uploader_sub_hash) {
        allowed = true;
      }
    }
  }

  // 双向拉黑零穿透：登录态下若查看者与图片上传者/帖主/回帖作者存在双向拉黑，一律返回 404
  if (allowed && viewerSubHash && ownerSubHashes.length > 0) {
    const uniqOwners = Array.from(new Set(ownerSubHashes.filter((h) => h && h !== viewerSubHash)));
    if (uniqOwners.length > 0) {
      const ph = uniqOwners.map(() => "?").join(",");
      const blk = await db.get(
        `SELECT 1 AS hit FROM user_blocks
         WHERE (blocker_sub_hash = ? AND blocked_sub_hash IN (${ph}))
            OR (blocked_sub_hash = ? AND blocker_sub_hash IN (${ph}))
         LIMIT 1`,
        [viewerSubHash, ...uniqOwners, viewerSubHash, ...uniqOwners]
      );
      if (blk?.hit) {
        return errorJson(ctx, 404, "IMAGE_NOT_FOUND", "图片不存在或不可访问。");
      }
    }
  }

  if (!allowed) {
    return errorJson(ctx, 404, "IMAGE_NOT_FOUND", "图片不存在或已下线。");
  }

  const bodyBuf = decodeBase64ToBuffer(row.data_base64);
  return {
    status: 200,
    headers: {
      "content-type": row.mime_type,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "content-disposition": "inline",
    },
    body: bodyBuf,
  };
}

export function hasRawImageBypassField(input) {
  if (!input || typeof input !== "object") return false;
  if (input.image_data !== undefined && input.image_data !== null && input.image_data !== "") return true;
  if (input.data_url !== undefined && input.data_url !== null && input.data_url !== "") return true;
  if (input.image_base64 !== undefined && input.image_base64 !== null && input.image_base64 !== "") return true;
  if (
    Object.prototype.hasOwnProperty.call(input, "images") &&
    input.images !== undefined &&
    input.images !== null &&
    (!Array.isArray(input.images) || input.images.length > 0)
  ) {
    return true;
  }
  return false;
}

export async function validatePendingImageUids(db, userSubHash, rawImageUids, maxCount, nowIso) {
  if (rawImageUids === undefined || rawImageUids === null) {
    return { ok: true, uids: [] };
  }
  if (!Array.isArray(rawImageUids)) {
    return { ok: false, status: 400, code: "IMAGE_NOT_VERIFIED", message: "图片参数必须为已审核 image_uids 数组。" };
  }
  const deduped = [];
  const seen = new Set();
  for (const item of rawImageUids) {
    const s = str(item);
    if (!s) continue;
    if (/^data:/i.test(s) || s.length > 100) {
      return {
        ok: false,
        status: 400,
        code: "IMAGE_SCAN_REQUIRED",
        message: "禁止直接提交原始图片数据，请先通过 AI 视觉安全扫描获取图片凭证。",
      };
    }
    if (!seen.has(s)) {
      seen.add(s);
      deduped.push(s);
    }
  }
  if (deduped.length > maxCount) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_INPUT",
      message: `最多只能附带 ${maxCount} 张已通过 AI 审核的图片。`,
    };
  }
  for (const uid of deduped) {
    if (!/^[A-Za-z0-9_-]{6,80}$/.test(uid)) {
      return {
        ok: false,
        status: 400,
        code: "IMAGE_NOT_VERIFIED",
        message: "图片凭证无效，请先通过 AI 视觉安全扫描后再发布。",
      };
    }
    const row = await db.get(
      `SELECT image_uid, uploader_sub_hash, ai_verified, ai_verdict, status, target_type, expires_at
       FROM treehole_images WHERE image_uid = ?`,
      [uid]
    );
    if (
      !row ||
      row.uploader_sub_hash !== userSubHash ||
      Number(row.ai_verified) !== 1 ||
      row.ai_verdict !== "safe" ||
      row.status !== "pending_bind" ||
      row.target_type !== "" ||
      !row.expires_at ||
      row.expires_at <= nowIso
    ) {
      return {
        ok: false,
        status: 400,
        code: "IMAGE_NOT_VERIFIED",
        message: "所选图片未通过 AI 视觉安全扫描、已过期、已被使用或不属于当前账号，请重新扫描后发布。",
      };
    }
  }
  return { ok: true, uids: deduped };
}

function formatPublicImageRow(row) {
  return {
    uid: row.image_uid,
    url: `/api/treehole/images/${row.image_uid}`,
    mime_type: row.mime_type,
    width: Number(row.width || 0),
    height: Number(row.height || 0),
    size_bytes: Number(row.byte_size || 0),
    ai_verified: true,
    ai_model: row.ai_model || "",
    scanned_at: row.scanned_at || "",
  };
}

export async function bindImagesToTarget(
  db,
  userSubHash,
  imageUids,
  targetType,
  targetId,
  nowIso,
  { strict = false } = {}
) {
  if (!Array.isArray(imageUids) || imageUids.length === 0) return [];
  for (let i = 0; i < imageUids.length; i++) {
    const bound = await db.get(
      `UPDATE treehole_images
       SET target_type = ?, target_id = ?, sort_order = ?, status = 'published'
       WHERE image_uid = ? AND uploader_sub_hash = ? AND ai_verified = 1 AND ai_verdict = 'safe'
         AND status = 'pending_bind' AND target_type = '' AND expires_at > ?
       RETURNING id`,
      [targetType, targetId, i, imageUids[i], userSubHash, nowIso]
    );
    if (strict && !bound?.id) {
      const err = new Error("IMAGE_BIND_CONFLICT");
      err.code = "IMAGE_BIND_CONFLICT";
      err.status = 409;
      err.publicMessage = "所选已审核图片已被其他内容绑定或已过期，请重新扫描后再试。";
      throw err;
    }
  }
  const rows = await db.query(
    `SELECT image_uid, mime_type, width, height, byte_size, ai_verified, ai_model, scanned_at
     FROM treehole_images
     WHERE target_type = ? AND target_id = ? AND status = 'published' AND ai_verified = 1
     ORDER BY sort_order ASC, id ASC`,
    [targetType, targetId]
  );
  return rows.map(formatPublicImageRow);
}

export async function loadPublishedImagesMap(db, targetType, targetIds) {
  const map = new Map();
  const ids = Array.from(new Set((targetIds || []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0)));
  if (ids.length === 0) return map;
  const placeholders = ids.map(() => "?").join(",");
  const rows = await db.query(
    `SELECT image_uid, target_id, mime_type, width, height, byte_size, ai_verified, ai_model, scanned_at
     FROM treehole_images
     WHERE target_type = ? AND target_id IN (${placeholders}) AND status = 'published' AND ai_verified = 1
     ORDER BY sort_order ASC, id ASC`,
    [targetType, ...ids]
  );
  for (const row of rows) {
    const tid = Number(row.target_id);
    if (!map.has(tid)) map.set(tid, []);
    map.get(tid).push(formatPublicImageRow(row));
  }
  return map;
}

export async function markPostImagesDeleted(db, postId) {
  await db.run(
    `UPDATE treehole_images SET status = 'deleted', data_base64 = ''
     WHERE (target_type = 'post' AND target_id = ?)
        OR (target_type = 'reply' AND target_id IN (SELECT id FROM treehole_replies WHERE post_id = ?))`,
    [postId, postId]
  );
  // M4：同时失效处于 pending_rescan 与 rescanning 租约态的占位并清空 lease_token
  await db.run(
    `UPDATE treehole_image_pending_rescans
     SET status = 'deleted', lease_token = '', updated_at = ?
     WHERE target_type = 'post' AND target_id = ? AND status IN ('pending_rescan', 'rescanning')`,
    [new Date().toISOString(), postId]
  );
}

/* ==================== 巡查清理共用原子操作 ==================== */

async function removePostByPatrol(db, { runUid, post, violationType, reason, detector, nowIso }) {
  const safeReason = sanitizePublicReason(reason, "触发 AI 社区清朗巡查规则");
  const vType = str(violationType).toLowerCase() || "policy_violation";
  await db.run(
    `UPDATE treehole_posts
     SET status = 'removed_by_ai_patrol', patrol_status = 'flagged_removed',
         patrol_checked_at = ?, patrol_reason = ?, updated_at = ?
     WHERE id = ? AND author_sub_hash <> 'official' AND status = 'published'`,
    [nowIso, safeReason, nowIso, post.id]
  );
  await db.run(
    `UPDATE treehole_images SET status = 'removed_by_ai_patrol'
     WHERE (target_type = 'post' AND target_id = ?)
        OR (target_type = 'reply' AND target_id IN (SELECT id FROM treehole_replies WHERE post_id = ?))`,
    [post.id, post.id]
  );
  await db.run(
    `UPDATE treehole_image_pending_rescans
     SET status = 'removed_by_ai_patrol', lease_token = '', updated_at = ?
     WHERE target_type = 'post' AND target_id = ? AND status IN ('pending_rescan', 'rescanning')`,
    [nowIso, post.id]
  );
  await db.run(
    `INSERT INTO treehole_patrol_actions(run_uid, target_type, target_id, target_uid, action, violation_type, reason, detector, created_at)
     VALUES(?, 'post', ?, ?, 'removed', ?, ?, ?, ?)`,
    [runUid, post.id, post.post_uid || "", vType, safeReason, detector, nowIso]
  );
}

async function removeReplyByPatrol(db, { runUid, reply, violationType, reason, detector, nowIso }) {
  const safeReason = sanitizePublicReason(reason, "触发 AI 社区清朗巡查规则");
  const vType = str(violationType).toLowerCase() || "policy_violation";
  await db.run(
    `UPDATE treehole_replies
     SET status = 'removed_by_ai_patrol', patrol_status = 'flagged_removed',
         patrol_checked_at = ?, patrol_reason = ?
     WHERE id = ? AND author_sub_hash <> 'official' AND status = 'published'`,
    [nowIso, safeReason, reply.id]
  );
  await db.run(
    `UPDATE treehole_posts
     SET reply_count = (SELECT COUNT(*) FROM treehole_replies WHERE post_id = treehole_posts.id AND status = 'published')
     WHERE id = ?`,
    [reply.post_id]
  );
  await db.run(
    `UPDATE treehole_images SET status = 'removed_by_ai_patrol'
     WHERE target_type = 'reply' AND target_id = ?`,
    [reply.id]
  );
  await db.run(
    `INSERT INTO treehole_patrol_actions(run_uid, target_type, target_id, target_uid, action, violation_type, reason, detector, created_at)
     VALUES(?, 'reply', ?, ?, 'removed', ?, ?, ?, ?)`,
    [runUid, reply.id, reply.reply_uid || "", vType, safeReason, detector, nowIso]
  );
}

async function loadImageSummariesMap(db, targetType, targetIds) {
  const map = new Map();
  const ids = Array.from(new Set((targetIds || []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0)));
  if (ids.length === 0) return map;
  const placeholders = ids.map(() => "?").join(",");
  const rows = await db.query(
    `SELECT target_id, ai_scene_summary FROM treehole_images
     WHERE target_type = ? AND target_id IN (${placeholders}) AND status = 'published'
     ORDER BY sort_order ASC, id ASC`,
    [targetType, ...ids]
  );
  for (const row of rows) {
    const tid = Number(row.target_id);
    if (!map.has(tid)) map.set(tid, []);
    if (row.ai_scene_summary) map.get(tid).push(row.ai_scene_summary);
  }
  return map;
}

function normalizeSpamFingerprint(text) {
  return normalizeTextForRule(text)
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

async function detectSixHourFloodIds(db, ms) {
  const sinceIso = new Date(ms - 6 * 3600 * 1000).toISOString();
  const flaggedPostIds = new Set();
  const flaggedReplyIds = new Set();

  const recentPosts = await db.query(
    `SELECT id, author_sub_hash, title, body FROM treehole_posts
     WHERE author_sub_hash <> 'official' AND status = 'published' AND created_at >= ?`,
    [sinceIso]
  );
  const postBuckets = new Map();
  for (const p of recentPosts) {
    const fp = normalizeSpamFingerprint(`${p.title}${p.body}`).slice(0, 48);
    if (!fp) continue;
    const key = `${p.author_sub_hash}::${fp}`;
    if (!postBuckets.has(key)) postBuckets.set(key, []);
    postBuckets.get(key).push(p.id);
  }
  for (const ids of postBuckets.values()) {
    if (ids.length >= 3) {
      for (const id of ids) flaggedPostIds.add(id);
    }
  }

  const recentReplies = await db.query(
    `SELECT id, author_sub_hash, body FROM treehole_replies
     WHERE author_sub_hash <> 'official' AND status = 'published' AND created_at >= ?`,
    [sinceIso]
  );
  const replyBuckets = new Map();
  for (const r of recentReplies) {
    const fp = normalizeSpamFingerprint(r.body).slice(0, 48);
    if (!fp) continue;
    const key = `${r.author_sub_hash}::${fp}`;
    if (!replyBuckets.has(key)) replyBuckets.set(key, []);
    replyBuckets.get(key).push(r.id);
  }
  for (const ids of replyBuckets.values()) {
    if (ids.length >= 3) {
      for (const id of ids) flaggedReplyIds.add(id);
    }
  }

  return { flaggedPostIds, flaggedReplyIds };
}

async function runOptionalInSiteLlmPatrol({
  ctx,
  items,
  getHeader,
  extractJsonFromText,
  extractTextFromAiResponse,
}) {
  if (!items.length) return null;
  const mockHeader = isMockAiEnabled(ctx) && getHeader(ctx.req, "x-mock-patrol-ai") === "1";
  if (mockHeader) {
    const decisions = items.map((item) => {
      const text = `${item.title || ""} ${item.body || ""}`;
      if (/(?:mock-ai-ad|私下收费介绍|隐蔽引流|加我私聊买课)/i.test(text)) {
        return {
          target_type: item.target_type,
          target_id: item.target_id,
          verdict: "remove",
          violation_type: "commercial_matchmaking_ad",
          reason: "AI 语义巡查识别为隐蔽商业引流内容",
        };
      }
      return { target_type: item.target_type, target_id: item.target_id, verdict: "clean" };
    });
    return { ok: true, model_used: "mock-patrol-ai-v1", decisions };
  }

  const aiKey = str(ctx?.env?.TREEHOLE_PATROL_AI_KEY || globalThis.process?.env?.TREEHOLE_PATROL_AI_KEY);
  if (!aiKey) return null;

  const model = str(ctx?.env?.TREEHOLE_PATROL_AI_MODEL || globalThis.process?.env?.TREEHOLE_PATROL_AI_MODEL) || "gpt-6-luna";
  const systemPrompt = `你是「寻缘雷达·相亲树洞」的 AI 社区清朗巡查官。
请审阅以下待检帖子和回复，识别商业婚介引流、灰产广告（刷单/网贷/博彩/办证）、色情低俗、隐蔽留微信/QQ/电报拉人、恶意辱骂与隐私曝光。
正常相亲吐槽、真实求助、避坑经验分享、善意自荐与报喜应判 clean。
严格仅输出 JSON：{"decisions":[{"target_type":"post"|"reply","target_id":123,"verdict":"clean"|"remove","violation_type":"commercial_matchmaking_ad|gray_industry_ad|porn_vulgar|contact_solicitation|harassment_doxxing|spam_flood|policy_violation","reason":"简明脱敏中文原因（不含原文）"}]}`;

  try {
    const res = await fetch(`${DEFAULT_ANTHROPIC_BASE_URL}/v1/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "x-api-key": aiKey,
        Authorization: `Bearer ${aiKey}`,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 1500,
        system: systemPrompt,
        messages: [{ role: "user", content: JSON.stringify({ items }) }],
      }),
      signal: AbortSignal.timeout(18000),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    const text = extractTextFromAiResponse(data);
    const parsed = extractJsonFromText(text);
    if (!parsed || !Array.isArray(parsed.decisions)) return null;
    return {
      ok: true,
      model_used: typeof data?.model === "string" && data.model.trim() ? data.model.trim() : model,
      decisions: parsed.decisions,
    };
  } catch {
    return null;
  }
}

/* ==================== 巡查接口 1：POST /api/__cron/treehole-patrol ==================== */

export async function handleTreeholeCronPatrol(
  ctx,
  db,
  { getHeader, extractJsonFromText, extractTextFromAiResponse }
) {
  if (getHeader(ctx.req, "x-oc-site-cron") !== "1") {
    return errorJson(ctx, 403, "CRON_INTERNAL_ONLY", "仅允许站点内部定时巡查任务调用。");
  }
  if (!db?.ready) {
    return errorJson(ctx, 503, "DATABASE_UNAVAILABLE", "树洞数据库暂时不可用。");
  }

  const startMs = Date.now();
  const startedAt = new Date(startMs).toISOString();
  const runUid = "patrol_" + randomHex(12);

  // 1) 清理过期 pending_bind 孤儿图片并清空 data_base64 释放空间
  const orphanRow = await db.get(
    "SELECT COUNT(*) AS n FROM treehole_images WHERE status = 'pending_bind' AND expires_at <= ?",
    [startedAt]
  );
  const cleanedOrphanImages = Number(orphanRow?.n || 0);
  if (cleanedOrphanImages > 0) {
    await db.run(
      "UPDATE treehole_images SET status = 'expired', data_base64 = '' WHERE status = 'pending_bind' AND expires_at <= ?",
      [startedAt]
    );
  }

  // 1b) M4：分批（LIMIT 500）物理清理超过 72h 有效期或已下线终态的待补审占位记录（防表膨胀）
  const expiredRescanRow = await db.get(
    `SELECT COUNT(*) AS n FROM treehole_image_pending_rescans
     WHERE expires_at <= ? OR status IN ('expired', 'deleted', 'removed_by_ai_patrol')`,
    [startedAt]
  );
  const cleanedExpiredPendingRescans = Number(expiredRescanRow?.n || 0);
  if (cleanedExpiredPendingRescans > 0) {
    let purged = 0;
    for (let batch = 0; batch < 10; batch++) {
      const batchRows = await db.query(
        `SELECT id FROM treehole_image_pending_rescans
         WHERE expires_at <= ? OR status IN ('expired', 'deleted', 'removed_by_ai_patrol')
         ORDER BY id ASC LIMIT 500`,
        [startedAt]
      );
      if (!batchRows.length) break;
      const ids = batchRows.map((r) => Number(r.id)).filter((n) => Number.isSafeInteger(n) && n > 0);
      if (!ids.length) break;
      await db.run(
        `DELETE FROM treehole_image_pending_rescans WHERE id IN (${ids.map(() => "?").join(",")})`,
        ids
      );
      purged += ids.length;
      if (ids.length < 500) break;
    }
    void purged;
  }

  // 1c) 幂等播种当日官方精选讨论话题（每日最多 1 条，绝不重复、零假人）
  try {
    await ensureDailyOfficialTopic(db, startMs);
  } catch (_) {}

  // 1d) V5.20.0 + H2：清理所有已到期且仍有残留载荷/未清图片/未清补审的 intro 帖（不限 published；非 published 保留原治理态但物理清空敏感载荷，0 Token）
  const expiredIntroRows = await db.query(
    `SELECT p.id, p.post_uid, p.status
     FROM treehole_posts p
     WHERE p.category = 'intro'
       AND p.expires_at <> ''
       AND p.expires_at <= ?
       AND (
         p.status = 'published'
         OR p.intro_card_json <> ''
         OR p.body <> ''
         OR EXISTS (
           SELECT 1 FROM treehole_images i
           WHERE ((i.target_type = 'post' AND i.target_id = p.id)
               OR (i.target_type = 'reply' AND i.target_id IN (SELECT id FROM treehole_replies WHERE post_id = p.id)))
             AND (i.data_base64 <> '' OR i.status <> 'deleted')
         )
         OR EXISTS (
           SELECT 1 FROM treehole_image_pending_rescans pr
           WHERE pr.target_type = 'post' AND pr.target_id = p.id
             AND pr.status IN ('pending_rescan', 'rescanning')
         )
       )
     ORDER BY p.id ASC LIMIT 200`,
    [startedAt]
  );
  let expiredIntroPosts = 0;
  for (const expPost of expiredIntroRows) {
    const didExpire = await runInDbTransaction(db, async (tx) => {
      const updated = await tx.get(
        `UPDATE treehole_posts
         SET status = CASE WHEN status = 'published' THEN 'expired' ELSE status END,
             intro_card_json = '',
             body = '',
             updated_at = ?
         WHERE id = ?
           AND category = 'intro'
           AND expires_at <> ''
           AND expires_at <= ?
           AND (
             status = 'published'
             OR intro_card_json <> ''
             OR body <> ''
             OR EXISTS (
               SELECT 1 FROM treehole_images i
               WHERE ((i.target_type = 'post' AND i.target_id = treehole_posts.id)
                   OR (i.target_type = 'reply' AND i.target_id IN (SELECT id FROM treehole_replies WHERE post_id = treehole_posts.id)))
                 AND (i.data_base64 <> '' OR i.status <> 'deleted')
             )
             OR EXISTS (
               SELECT 1 FROM treehole_image_pending_rescans pr
               WHERE pr.target_type = 'post' AND pr.target_id = treehole_posts.id
                 AND pr.status IN ('pending_rescan', 'rescanning')
             )
           )
         RETURNING id`,
        [startedAt, expPost.id, startedAt]
      );
      if (!updated?.id) return false;
      await markPostImagesDeleted(tx, expPost.id);
      return true;
    });
    if (didExpire) expiredIntroPosts++;
  }

  // 2) 读取待检非官方已发布帖子与回复 + 6 小时刷屏检测
  const pendingPosts = await db.query(
    `SELECT id, post_uid, author_sub_hash, author_alias, category, city, title, body, created_at
     FROM treehole_posts
     WHERE author_sub_hash <> 'official' AND status = 'published' AND patrol_status = 'pending'
     ORDER BY id ASC LIMIT 60`
  );
  const pendingReplies = await db.query(
    `SELECT id, reply_uid, post_id, author_sub_hash, author_alias, body, created_at
     FROM treehole_replies
     WHERE author_sub_hash <> 'official' AND status = 'published' AND patrol_status = 'pending'
     ORDER BY id ASC LIMIT 100`
  );

  const { flaggedPostIds: floodPostIds, flaggedReplyIds: floodReplyIds } = await detectSixHourFloodIds(db, startMs);

  let cleanedPosts = 0;
  let cleanedReplies = 0;
  const remainingPosts = [];
  const remainingReplies = [];

  // 3) 规则引擎精查
  for (const post of pendingPosts) {
    if (floodPostIds.has(post.id)) {
      await removePostByPatrol(db, {
        runUid,
        post,
        violationType: "spam_flood",
        reason: "巡查检测到 6 小时内同账号高频重复刷屏发帖",
        detector: "rule_engine",
        nowIso: startedAt,
      });
      cleanedPosts++;
      continue;
    }
    const rule = evaluatePatrolRules({ title: post.title, body: post.body, alias: post.author_alias });
    if (rule.flagged) {
      await removePostByPatrol(db, {
        runUid,
        post,
        violationType: rule.violation_type,
        reason: rule.reason,
        detector: "rule_engine",
        nowIso: startedAt,
      });
      cleanedPosts++;
    } else {
      remainingPosts.push(post);
    }
  }

  for (const rep of pendingReplies) {
    if (floodReplyIds.has(rep.id)) {
      await removeReplyByPatrol(db, {
        runUid,
        reply: rep,
        violationType: "spam_flood",
        reason: "巡查检测到 6 小时内同账号高频重复刷屏回帖",
        detector: "rule_engine",
        nowIso: startedAt,
      });
      cleanedReplies++;
      continue;
    }
    const rule = evaluatePatrolRules({ body: rep.body, alias: rep.author_alias });
    if (rule.flagged) {
      await removeReplyByPatrol(db, {
        runUid,
        reply: rep,
        violationType: rule.violation_type,
        reason: rule.reason,
        detector: "rule_engine",
        nowIso: startedAt,
      });
      cleanedReplies++;
    } else {
      remainingReplies.push(rep);
    }
  }

  // 4) 可选站内 LLM 语义巡查；未配置则标记 rule_checked 等待外部 OpenClaude AI 定时巡查复审
  let patrolMode = "rule_engine";
  let modelUsed = "";
  const postImgSummaries = await loadImageSummariesMap(db, "post", remainingPosts.map((p) => p.id));
  const replyImgSummaries = await loadImageSummariesMap(db, "reply", remainingReplies.map((r) => r.id));

  const llmItems = [
    ...remainingPosts.slice(0, 25).map((p) => ({
      target_type: "post",
      target_id: p.id,
      category: p.category,
      title: p.title,
      body: p.body.slice(0, 600),
      images_summary: (postImgSummaries.get(p.id) || []).join("；"),
    })),
    ...remainingReplies.slice(0, 40).map((r) => ({
      target_type: "reply",
      target_id: r.id,
      body: r.body.slice(0, 400),
      images_summary: (replyImgSummaries.get(r.id) || []).join("；"),
    })),
  ];

  const llmRes = await runOptionalInSiteLlmPatrol({
    ctx,
    items: llmItems,
    getHeader,
    extractJsonFromText,
    extractTextFromAiResponse,
  });

  const finishedAt = new Date().toISOString();

  if (llmRes?.ok) {
    patrolMode = "rule_plus_ai";
    modelUsed = llmRes.model_used || "";
    const postById = new Map(remainingPosts.map((p) => [p.id, p]));
    const replyById = new Map(remainingReplies.map((r) => [r.id, r]));
    const handledPosts = new Set();
    const handledReplies = new Set();

    for (const d of llmRes.decisions) {
      const tType = str(d?.target_type).toLowerCase();
      const tid = Number(d?.target_id);
      const verdict = str(d?.verdict).toLowerCase();
      if (tType === "post" && postById.has(tid) && !handledPosts.has(tid)) {
        handledPosts.add(tid);
        if (verdict === "remove") {
          await removePostByPatrol(db, {
            runUid,
            post: postById.get(tid),
            violationType: d.violation_type || "policy_violation",
            reason: d.reason || "AI 语义巡查判定涉嫌违规广告或不良信息",
            detector: "ai_llm",
            nowIso: finishedAt,
          });
          cleanedPosts++;
        } else {
          await db.run(
            "UPDATE treehole_posts SET patrol_status = 'clean', patrol_checked_at = ?, patrol_reason = '' WHERE id = ?",
            [finishedAt, tid]
          );
        }
      } else if (tType === "reply" && replyById.has(tid) && !handledReplies.has(tid)) {
        handledReplies.add(tid);
        if (verdict === "remove") {
          await removeReplyByPatrol(db, {
            runUid,
            reply: replyById.get(tid),
            violationType: d.violation_type || "policy_violation",
            reason: d.reason || "AI 语义巡查判定涉嫌违规广告或不良信息",
            detector: "ai_llm",
            nowIso: finishedAt,
          });
          cleanedReplies++;
        } else {
          await db.run(
            "UPDATE treehole_replies SET patrol_status = 'clean', patrol_checked_at = ?, patrol_reason = '' WHERE id = ?",
            [finishedAt, tid]
          );
        }
      }
    }

    // 超出单批 LLM 数量上限的其余条目置为 rule_checked
    for (const p of remainingPosts) {
      if (!handledPosts.has(p.id)) {
        await db.run(
          "UPDATE treehole_posts SET patrol_status = 'rule_checked', patrol_checked_at = ? WHERE id = ?",
          [finishedAt, p.id]
        );
      }
    }
    for (const r of remainingReplies) {
      if (!handledReplies.has(r.id)) {
        await db.run(
          "UPDATE treehole_replies SET patrol_status = 'rule_checked', patrol_checked_at = ? WHERE id = ?",
          [finishedAt, r.id]
        );
      }
    }
  } else {
    for (const p of remainingPosts) {
      await db.run(
        "UPDATE treehole_posts SET patrol_status = 'rule_checked', patrol_checked_at = ? WHERE id = ?",
        [finishedAt, p.id]
      );
    }
    for (const r of remainingReplies) {
      await db.run(
        "UPDATE treehole_replies SET patrol_status = 'rule_checked', patrol_checked_at = ? WHERE id = ?",
        [finishedAt, r.id]
      );
    }
  }

  const summary = `巡检帖子 ${pendingPosts.length} 篇、回复 ${pendingReplies.length} 条；清理违规帖 ${cleanedPosts} 篇、违规回复 ${cleanedReplies} 条、过期孤儿图 ${cleanedOrphanImages} 张、到期自荐帖 ${expiredIntroPosts} 篇。`;
  await db.run(
    `INSERT INTO treehole_patrol_runs(
      run_uid, trigger_source, patrol_mode, model_used,
      scanned_posts, scanned_replies, cleaned_posts, cleaned_replies, cleaned_orphan_images,
      summary, started_at, finished_at
    ) VALUES(?, 'site_cron', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      runUid,
      patrolMode,
      modelUsed,
      pendingPosts.length,
      pendingReplies.length,
      cleanedPosts,
      cleanedReplies,
      cleanedOrphanImages,
      summary,
      startedAt,
      finishedAt,
    ]
  );

  return respond(ctx, {
    ok: true,
    run_uid: runUid,
    patrol_mode: patrolMode,
    model_used: modelUsed,
    scanned_posts: pendingPosts.length,
    scanned_replies: pendingReplies.length,
    cleaned_posts: cleanedPosts,
    cleaned_replies: cleanedReplies,
    cleaned_orphan_images: cleanedOrphanImages,
    cleaned_expired_pending_rescans: cleanedExpiredPendingRescans,
    expired_intro_posts: expiredIntroPosts,
    summary,
  });
}

/* ==================== 巡查接口 2：GET /api/treehole/patrol/pending ==================== */

export async function handlePatrolPending(ctx, db, { getHeader }) {
  if (!verifyPatrolSecret(ctx, getHeader)) {
    return errorJson(ctx, 403, "PATROL_UNAUTHORIZED", "巡查鉴权失败，请提供有效的 X-Patrol-Secret。");
  }
  if (!db?.ready) {
    return errorJson(ctx, 503, "DATABASE_UNAVAILABLE", "树洞数据库暂时不可用。");
  }

  const nowIso = new Date().toISOString();
  const postRows = await db.query(
    `SELECT id, post_uid, category, city, title, body, author_alias, created_at
     FROM treehole_posts
     WHERE status = 'published' AND (expires_at = '' OR expires_at > ?)
       AND author_sub_hash <> 'official' AND patrol_status IN ('pending', 'rule_checked')
     ORDER BY id ASC LIMIT 30`,
    [nowIso]
  );
  const replyRows = await db.query(
    `SELECT id, reply_uid, post_id, body, author_alias, created_at
     FROM treehole_replies
     WHERE status = 'published' AND author_sub_hash <> 'official' AND patrol_status IN ('pending', 'rule_checked')
     ORDER BY id ASC LIMIT 50`
  );

  const postImgMap = await loadImageSummariesMap(db, "post", postRows.map((p) => p.id));
  const replyImgMap = await loadImageSummariesMap(db, "reply", replyRows.map((r) => r.id));

  const posts = postRows.map((p) => ({
    id: p.id,
    post_uid: p.post_uid,
    category: p.category,
    city: p.city || "",
    title: p.title,
    body: p.body,
    author_alias: p.author_alias,
    created_at: p.created_at,
    images_summary: (postImgMap.get(p.id) || []).map((s, idx) => `[图${idx + 1}] ${s}`).join("；"),
  }));

  const replies = replyRows.map((r) => ({
    id: r.id,
    reply_uid: r.reply_uid,
    post_id: r.post_id,
    body: r.body,
    author_alias: r.author_alias,
    created_at: r.created_at,
    images_summary: (replyImgMap.get(r.id) || []).map((s, idx) => `[图${idx + 1}] ${s}`).join("；"),
  }));

  return respond(ctx, {
    ok: true,
    posts,
    replies,
    counts: { posts: posts.length, replies: replies.length },
  });
}

/* ==================== 巡查接口 3：POST /api/treehole/patrol/apply ==================== */

export async function handlePatrolApply(ctx, db, { getHeader, readJsonBody }) {
  if (!verifyPatrolSecret(ctx, getHeader)) {
    return errorJson(ctx, 403, "PATROL_UNAUTHORIZED", "巡查鉴权失败，请提供有效的 X-Patrol-Secret。");
  }
  if (!db?.ready) {
    return errorJson(ctx, 503, "DATABASE_UNAVAILABLE", "树洞数据库暂时不可用。");
  }

  const input = (await readJsonBody(ctx.req)) || {};
  const decisions = Array.isArray(input.decisions) ? input.decisions : null;
  if (!decisions) {
    return errorJson(ctx, 400, "INVALID_INPUT", "缺少有效的 decisions 复审决策数组。");
  }

  const startedAt = new Date().toISOString();
  const runUid = "patrol_ai_" + randomHex(12);
  const modelUsed = str(input.model_used).slice(0, 80);

  let scannedPosts = 0;
  let scannedReplies = 0;
  let cleanedPosts = 0;
  let cleanedReplies = 0;
  let skippedOfficial = 0;

  for (const item of decisions) {
    const targetType = str(item?.target_type).toLowerCase();
    const targetId = Number(item?.target_id);
    const verdict = str(item?.verdict).toLowerCase();
    if (!Number.isSafeInteger(targetId) || targetId <= 0) continue;
    if (verdict !== "clean" && verdict !== "remove") continue;

    if (targetType === "post") {
      const post = await db.get(
        "SELECT id, post_uid, author_sub_hash, status FROM treehole_posts WHERE id = ?",
        [targetId]
      );
      if (!post || post.status !== "published") continue;
      if (post.author_sub_hash === "official") {
        skippedOfficial++;
        continue;
      }
      scannedPosts++;
      if (verdict === "remove") {
        await removePostByPatrol(db, {
          runUid,
          post,
          violationType: item.violation_type || "policy_violation",
          reason: item.reason || "AI 语义巡查判定涉嫌广告引流或不良内容",
          detector: "openclaude_ai_patrol",
          nowIso: startedAt,
        });
        cleanedPosts++;
      } else {
        await db.run(
          "UPDATE treehole_posts SET patrol_status = 'clean', patrol_checked_at = ?, patrol_reason = '' WHERE id = ? AND author_sub_hash <> 'official'",
          [startedAt, post.id]
        );
      }
    } else if (targetType === "reply") {
      const rep = await db.get(
        "SELECT id, reply_uid, post_id, author_sub_hash, status FROM treehole_replies WHERE id = ?",
        [targetId]
      );
      if (!rep || rep.status !== "published") continue;
      if (rep.author_sub_hash === "official") {
        skippedOfficial++;
        continue;
      }
      scannedReplies++;
      if (verdict === "remove") {
        await removeReplyByPatrol(db, {
          runUid,
          reply: rep,
          violationType: item.violation_type || "policy_violation",
          reason: item.reason || "AI 语义巡查判定涉嫌广告引流或不良内容",
          detector: "openclaude_ai_patrol",
          nowIso: startedAt,
        });
        cleanedReplies++;
      } else {
        await db.run(
          "UPDATE treehole_replies SET patrol_status = 'clean', patrol_checked_at = ?, patrol_reason = '' WHERE id = ? AND author_sub_hash <> 'official'",
          [startedAt, rep.id]
        );
      }
    }
  }

  const finishedAt = new Date().toISOString();
  const summary = sanitizePublicReason(
    input.summary,
    `AI 语义复审帖子 ${scannedPosts} 篇、回复 ${scannedReplies} 条；清理违规帖 ${cleanedPosts} 篇、违规回复 ${cleanedReplies} 条。`
  );

  await db.run(
    `INSERT INTO treehole_patrol_runs(
      run_uid, trigger_source, patrol_mode, model_used,
      scanned_posts, scanned_replies, cleaned_posts, cleaned_replies, cleaned_orphan_images,
      summary, started_at, finished_at
    ) VALUES(?, 'openclaude_schedule', 'ai_semantic', ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    [runUid, modelUsed, scannedPosts, scannedReplies, cleanedPosts, cleanedReplies, summary, startedAt, finishedAt]
  );

  return respond(ctx, {
    ok: true,
    run_uid: runUid,
    model_used: modelUsed,
    scanned_posts: scannedPosts,
    scanned_replies: scannedReplies,
    cleaned_posts: cleanedPosts,
    cleaned_replies: cleanedReplies,
    skipped_official: skippedOfficial,
    summary,
  });
}

/* ==================== 巡查接口 4：GET /api/treehole/patrol/status（公开只读公示） ==================== */

export async function handlePatrolStatus(ctx, db) {
  if (!db?.ready) {
    return errorJson(ctx, 503, "DATABASE_UNAVAILABLE", "树洞数据库暂时不可用。");
  }

  const lastRunRow = await db.get(
    `SELECT run_uid, trigger_source, patrol_mode, model_used,
            scanned_posts, scanned_replies, cleaned_posts, cleaned_replies,
            cleaned_orphan_images, summary, started_at, finished_at
     FROM treehole_patrol_runs ORDER BY id DESC LIMIT 1`
  );
  const runAgg = await db.get(
    `SELECT COUNT(*) AS total_runs,
            COALESCE(SUM(cleaned_posts), 0) AS cleaned_posts,
            COALESCE(SUM(cleaned_replies), 0) AS cleaned_replies
     FROM treehole_patrol_runs`
  );
  const blockedImgRow = await db.get("SELECT COUNT(*) AS n FROM treehole_image_rejections");
  const approvedImgRow = await db.get(
    "SELECT COUNT(*) AS n FROM treehole_images WHERE ai_verified = 1 AND ai_verdict = 'safe'"
  );
  const pendingPostsRow = await db.get(
    `SELECT COUNT(*) AS n FROM treehole_posts
     WHERE status = 'published' AND author_sub_hash <> 'official' AND patrol_status IN ('pending', 'rule_checked')`
  );
  const pendingRepliesRow = await db.get(
    `SELECT COUNT(*) AS n FROM treehole_replies
     WHERE status = 'published' AND author_sub_hash <> 'official' AND patrol_status IN ('pending', 'rule_checked')`
  );
  // 严格正向白名单：仅向公开公示接口透出清朗巡查与图审拦截记录，严禁透出 restored_by_admin 等内部站长纠错审计备注
  const recentRows = await db.query(
    `SELECT target_type, action, violation_type, reason, detector, created_at
     FROM treehole_patrol_actions
     WHERE action IN ('removed', 'removed_post', 'removed_reply', 'blocked_upload')
     ORDER BY id DESC LIMIT 8`
  );

  const recentActions = recentRows.map((row) => ({
    target_type: row.target_type,
    action: row.action,
    violation_type: row.violation_type,
    violation_label: getViolationLabel(row.violation_type),
    reason: sanitizePublicReason(row.reason, "已按社区规范自动处置"),
    detector: row.detector,
    created_at: row.created_at,
  }));

  return respond(ctx, {
    ok: true,
    enabled: true,
    schedule_desc: PATROL_SCHEDULE_DESC,
    last_run: lastRunRow
      ? {
          run_uid: lastRunRow.run_uid,
          trigger_source: lastRunRow.trigger_source,
          patrol_mode: lastRunRow.patrol_mode,
          model_used: lastRunRow.model_used || "",
          scanned_posts: Number(lastRunRow.scanned_posts || 0),
          scanned_replies: Number(lastRunRow.scanned_replies || 0),
          cleaned_posts: Number(lastRunRow.cleaned_posts || 0),
          cleaned_replies: Number(lastRunRow.cleaned_replies || 0),
          cleaned_orphan_images: Number(lastRunRow.cleaned_orphan_images || 0),
          summary: lastRunRow.summary || "",
          started_at: lastRunRow.started_at,
          finished_at: lastRunRow.finished_at,
        }
      : null,
    stats: {
      total_runs: Number(runAgg?.total_runs || 0),
      cleaned_posts: Number(runAgg?.cleaned_posts || 0),
      cleaned_replies: Number(runAgg?.cleaned_replies || 0),
      blocked_images: Number(blockedImgRow?.n || 0),
      approved_images: Number(approvedImgRow?.n || 0),
      pending_ai_review: Number(pendingPostsRow?.n || 0) + Number(pendingRepliesRow?.n || 0),
    },
    recent_actions: recentActions,
  });
}
