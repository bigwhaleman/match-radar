// 寻缘雷达 MatchRadar V5.16.0：同城相亲池 MatchPool × 零联系方式报名双边独立交换 × 杭州试点异步候场 × 2v2 保底 × 双向拉黑零穿透 × Cohort 漏斗
// 零外部 npm 依赖，纯 ES Module，严格适配 oc-site Fullstack Worker (SQLite db.exec/run/get/query)
// 核心铁律：
// 1) 真实 10v10 空位体验场，严禁伪造机器人假人成员；
// 2) 报名与候场零联系方式采集；仅在互选后双方独立 decision="exchange" 提交联系方式后才对唯一对象解锁，decline/退池/流局/拉黑/24h 清理立即物理置空；
// 3) 一期三轮反海王高分限额（R1≤3、R2≤2、R3≤1），支持改分腾额、一对一专一确认与自动毕业退池；
// 4) 阅后即焚照片强制走 Proof-of-Vision AI 视觉门禁（Fail-Closed），单人单次 SQLite INSERT OR IGNORE ... RETURNING 原子抢锁防重放；
// 5) 准入门槛与邀约口令后端强校验 + 防爆破限频（10 分钟 8 次错码熔断 429），明文口令绝不泄露给非池主。

import { authenticate, cleanFields, hash } from "./treehole.mjs";
import {
  checkImmediateContentPolicy,
  scanAndVerifyImagePayload,
  runInDbTransaction,
} from "./treehole-moderation.mjs";
import {
  emitUserEvent,
  checkAndEmitRoundDeadlineSoonEvents,
} from "./me.mjs";
import {
  getBlockedSubHashSet,
  isUserBlockedBetween,
  isUserBanned,
} from "./safety.mjs";

const CAPACITY_MALE = 10;
const CAPACITY_FEMALE = 10;
const MAX_PHOTOS_PER_MEMBER = 2;
const DEFAULT_BURN_TTL_SEC = 8;
const MIN_BURN_TTL_SEC = 5;
const MAX_BURN_TTL_SEC = 12;
const CHAT_RATE_LIMIT_MS = 3000;
const CANCEL_GRACE_MS = 2 * 3600 * 1000;
const POST_END_RETENTION_MS = 24 * 3600 * 1000;
const MAX_POOL_LIFESPAN_MS = 72 * 3600 * 1000;
const WAITLIST_CONFIRM_WINDOW_MS = 30 * 60 * 1000;
const WAITLIST_ANY_SLOT_LABEL = "任意时段优先凑局";
const BJT_OFFSET_MS = 8 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

const HIGH_SCORE_LIMITS = Object.freeze({ 1: 3, 2: 2, 3: 1 });
const ACTIVE_POOL_STATUSES = new Set(["recruiting", "round_1", "round_2", "round_3"]);
const ROUND_STATUSES = new Set(["round_1", "round_2", "round_3"]);
const ALLOWED_CONTACT_TYPES = new Set(["wechat", "phone", "qq", "other"]);
const ALLOWED_MATCH_DECISIONS = new Set(["exchange", "decline"]);
const ALLOWED_MIN_EDU_LEVELS = new Set([0, 2, 3, 4, 5]);
const ALLOWED_GATE_LOGICS = new Set(["all", "any"]);
const INVITE_RATE_WINDOW_MS = 10 * 60 * 1000;
const INVITE_RATE_MAX_ATTEMPTS = 8;
const INVITE_CODE_RE = /^[\u4e00-\u9fffA-Za-z0-9_-]{4,16}$/;
const INVITE_PHONE_RE = /^1[3-9]\d{9}$/;
const INVITE_BLOCKED_RE = /(?:wxid_|zhenai|jiayuan|baihe|tantan|soul)/i;
const ALLOWED_SECURITY_EVENTS = new Set([
  "blur",
  "visibility_hidden",
  "print_screen_key",
  "shortcut_key",
  "contextmenu",
  "resize_anomaly",
]);

const NO_STORE_HEADERS = Object.freeze({
  "Cache-Control": "private, no-store",
});

const BURN_CONSUME_HEADERS = Object.freeze({
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  Expires: "0",
  "X-Content-Type-Options": "nosniff",
});

const OFFICIAL_CITY_SEEDS = [
  // V5.16.0 杭州单城试点：合并旧 hangzhou / hangzhou_95 为 1 场统一试点专场（绝不新增官方空主题场）
  {
    slug: "hangzhou",
    city: "杭州",
    hourBjt: 20,
    minuteBjt: 0,
    title: "杭州 · 20:00 10v10 统一试点专场",
    theme_tag: "杭州单城试点 · 异步候场直通",
    age_min: 22,
    age_max: 38,
    strict_age_gate: 0,
    min_edu_level: 0,
    gate_logic: "all",
    icebreaker_topic: "如果周末突然多出完整一天，你最想在杭州怎么度过？",
  },
  // 保留存量示范场与其余城市公开场（不扩增任何官方空主题场）
  {
    slug: "beijing_grad",
    city: "北京",
    hourBjt: 20,
    minuteBjt: 15,
    title: "北京 · 20:15 10v10 硕博高知示范场",
    theme_tag: "硕博科研 / 高校 / 名企",
    age_min: 24,
    age_max: 36,
    strict_age_gate: 0,
    min_edu_level: 4,
    gate_logic: "all",
    icebreaker_topic: "科研或工作之外，最近让你最有成就感或最放松的一件事是什么？",
  },
  {
    slug: "shanghai_95_grad",
    city: "上海",
    hourBjt: 20,
    minuteBjt: 45,
    title: "上海 · 20:45 10v10 95后硕博双门槛示范场",
    theme_tag: "95后硕博 · 都市同频进阶",
    age_min: 24,
    age_max: 31,
    strict_age_gate: 1,
    min_edu_level: 4,
    gate_logic: "all",
    icebreaker_topic: "如果给五年后的自己和伴侣定一个共同小目标，你会写什么？",
  },
  {
    slug: "shenzhen_95_or_grad",
    city: "深圳",
    hourBjt: 21,
    minuteBjt: 0,
    title: "深圳 · 21:00 10v10 95后或硕博弹性示范场",
    theme_tag: "95后或硕博 · 科技金融青年",
    age_min: 24,
    age_max: 31,
    strict_age_gate: 1,
    min_edu_level: 4,
    gate_logic: "any",
    icebreaker_topic: "在快节奏的城市里，哪一种相处细节最能让你卸下防备？",
  },
  {
    slug: "shanghai",
    city: "上海",
    hourBjt: 20,
    minuteBjt: 30,
    title: "上海 · 20:30 10v10 都市品质专场",
    theme_tag: "白领/科研/互联网",
    age_min: 25,
    age_max: 37,
    icebreaker_topic: "你心目中最舒服的初次见面氛围是什么样的？",
  },
  {
    slug: "beijing",
    city: "北京",
    hourBjt: 20,
    minuteBjt: 0,
    title: "北京 · 20:00 10v10 靠谱脱单专场",
    theme_tag: "真诚稳定 · 长期主义",
    age_min: 24,
    age_max: 38,
    icebreaker_topic: "在亲密关系里，你最看重对方的哪一项品质？",
  },
  {
    slug: "shenzhen",
    city: "深圳",
    hourBjt: 21,
    minuteBjt: 0,
    title: "深圳 · 21:00 10v10 青年破冰专场",
    theme_tag: "科技/金融/新青年",
    age_min: 23,
    age_max: 35,
    icebreaker_topic: "忙完一周工作后，你通常用什么方式给自己充电？",
  },
  {
    slug: "guangzhou",
    city: "广州",
    hourBjt: 20,
    minuteBjt: 30,
    title: "广州 · 20:30 10v10 烟火气交友场",
    theme_tag: "粤港澳 · 轻松相处",
    age_min: 24,
    age_max: 36,
    icebreaker_topic: "如果请心动对象吃一顿饭，你会推荐哪家宝藏小馆？",
  },
  {
    slug: "chengdu",
    city: "成都",
    hourBjt: 20,
    minuteBjt: 0,
    title: "成都 · 20:00 10v10 慢生活闪约场",
    theme_tag: "川渝 · 温柔合拍",
    age_min: 23,
    age_max: 35,
    icebreaker_topic: "你理想中两个人最舒服的相处节奏是什么样的？",
  },
  {
    slug: "wuhan",
    city: "武汉",
    hourBjt: 20,
    minuteBjt: 0,
    title: "武汉 · 20:00 10v10 江城诚意专场",
    theme_tag: "高校/企事业/新青年",
    age_min: 23,
    age_max: 36,
    icebreaker_topic: "最近一年里，哪件小事让你觉得生活很值得？",
  },
];

/* ==================== 基础工具函数 ==================== */

const str = (v) => (typeof v === "string" ? v.trim() : "");
const charLen = (s) => Array.from(str(s)).length;
const inCharRange = (v, min, max) => {
  const n = charLen(v);
  return n >= min && n <= max;
};
const randomHex = (bytes = 12) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");

const respond = (ctx, data, status = 200, extraHeaders = null) =>
  ctx.json(data, status, extraHeaders ? { ...NO_STORE_HEADERS, ...extraHeaders } : NO_STORE_HEADERS);

const errorJson = (ctx, status, code, message, extra = {}, extraHeaders = null) =>
  respond(ctx, { ok: false, code, message, ...extra }, status, extraHeaders);

function seatLabel(gender, seatNo) {
  return `${gender === "M" ? "男" : "女"} ${Number(seatNo)} 号`;
}

function compactSeatTag(gender, seatNo) {
  return `${gender === "M" ? "男" : "女"}${Number(seatNo)}号`;
}

function maskContactValue(raw) {
  const s = str(raw);
  if (!s) return "";
  const chars = Array.from(s);
  if (chars.length <= 2) return "*".repeat(chars.length);
  if (chars.length <= 5) return `${chars[0]}***${chars[chars.length - 1]}`;
  return `${chars.slice(0, 3).join("")}***${chars.slice(-2).join("")}`;
}

function formatBjtDateTime(ms = Date.now()) {
  return new Date(ms + BJT_OFFSET_MS).toISOString().replace("T", " ").slice(0, 19);
}

function parseIntInRange(val, min, max, fallback = null) {
  if (val === undefined || val === null || val === "") return fallback;
  const n = Number(val);
  if (!Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

function safeParseJsonArray(raw) {
  try {
    const arr = JSON.parse(String(raw || "[]"));
    return Array.isArray(arr) ? arr.map((x) => str(String(x || ""))).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function computeNextOfficialStartIso(nowMs, hourBjt, minuteBjt) {
  const bjtNow = new Date(nowMs + BJT_OFFSET_MS);
  const y = bjtNow.getUTCFullYear();
  const m = bjtNow.getUTCMonth();
  const d = bjtNow.getUTCDate();
  let targetUtcMs = Date.UTC(y, m, d, hourBjt, minuteBjt, 0, 0) - BJT_OFFSET_MS;
  // 若距今天定点开场不足 20 分钟或已过，则顺延至明日同点，避免预置场一建成就触发超时
  if (targetUtcMs < nowMs + 20 * 60 * 1000) {
    targetUtcMs += 24 * 3600 * 1000;
  }
  return new Date(targetUtcMs).toISOString();
}

function bjtDateCompact(isoStr) {
  const ms = Date.parse(isoStr);
  if (!Number.isFinite(ms)) return new Date(Date.now() + BJT_OFFSET_MS).toISOString().slice(0, 10).replace(/-/g, "");
  return new Date(ms + BJT_OFFSET_MS).toISOString().slice(0, 10).replace(/-/g, "");
}

function normalizeUid(raw, maxLen = 64) {
  const s = str(raw);
  if (!s || s.length > maxLen || !/^[A-Za-z0-9_-]+$/.test(s)) return "";
  return s;
}

/* ==================== V5.15.0 准入门槛与邀约口令安全工具 ==================== */

export function parseEducationLevel(raw) {
  const s = str(raw);
  if (!s) return 0;
  if (/(?:博士|ph\.?d|(?:^|[^a-z])dr\b|博后)/i.test(s)) return 5;
  if (/(?:硕士|研究生|研[一二三]|master|emba|mba|mpa)/i.test(s)) return 4;
  if (/(?:本科|学士|一本|二本|三本|985|211|双一流|bachelor)/i.test(s)) return 3;
  if (/(?:大专|专科|高职)/i.test(s)) return 2;
  if (/(?:高中|中专|职高|技校|初中|小学)/i.test(s)) return 1;
  return 0;
}

export function minEduLabel(level) {
  const n = Number(level || 0);
  if (n === 5) return "博士";
  if (n === 4) return "硕士及以上";
  if (n === 3) return "本科及以上";
  if (n === 2) return "大专及以上";
  return "";
}

export function buildAdmissionSummary(pool) {
  const hasAge = Boolean(Number(pool?.strict_age_gate || 0));
  const eduLabel = minEduLabel(pool?.min_edu_level);
  const hasEdu = Boolean(eduLabel);
  if (!hasAge && !hasEdu) return "";
  const agePart = `限 ${Number(pool.age_min)}–${Number(pool.age_max)} 岁`;
  if (hasAge && hasEdu) {
    const conj = pool?.gate_logic === "any" ? "或" : "且";
    return `${agePart} ${conj} ${eduLabel}`;
  }
  return hasAge ? agePart : eduLabel;
}

export function normalizeInviteCode(raw) {
  return str(raw).replace(/[a-z]/g, (ch) => ch.toUpperCase());
}

// 严禁对口令调用 cleanFields，以免 5–12 位数字口令被误脱敏
export function validateInviteCode(raw) {
  const norm = normalizeInviteCode(raw);
  if (!norm) {
    return { ok: false, errorCode: "INVALID_INPUT", message: "请输入邀约口令。" };
  }
  if (!INVITE_CODE_RE.test(norm)) {
    return {
      ok: false,
      errorCode: "INVALID_INPUT",
      message: "邀约口令须为 4–16 个字符，仅允许中文、字母、数字、- 和 _，不可包含空格或特殊符号。",
    };
  }
  if (INVITE_PHONE_RE.test(norm)) {
    return {
      ok: false,
      errorCode: "INVALID_INPUT",
      message: "为保护个人隐私，邀约口令不可使用 11 位手机号。",
    };
  }
  if (INVITE_BLOCKED_RE.test(norm)) {
    return {
      ok: false,
      errorCode: "INVALID_INPUT",
      message: "邀约口令不可包含微信号标识（wxid_）或商业婚恋平台名称。",
    };
  }
  const policy = checkImmediateContentPolicy({ body: norm });
  if (policy.blocked) {
    return { ok: false, errorCode: "CONTENT_POLICY_BLOCKED", message: policy.reason };
  }
  return { ok: true, code: norm };
}

export async function hashInviteCode(normCode) {
  if (!normCode) return "";
  return await hash(`mp_inv_v1:${normCode}`);
}

function extractClientIp(req, getHeader) {
  if (typeof getHeader !== "function") return "";
  for (const name of ["cf-connecting-ip", "x-forwarded-for", "x-real-ip", "true-client-ip"]) {
    const raw = getHeader(req, name);
    if (!raw) continue;
    const first = String(raw).split(",")[0].trim();
    if (first && first.length <= 64) return first;
  }
  return "";
}

async function resolveInviteActorKey(ctx, authSubHash, getHeader) {
  if (authSubHash) return `user:${authSubHash}`;
  const ip = extractClientIp(ctx.req, getHeader);
  const ua = typeof getHeader === "function" ? str(getHeader(ctx.req, "user-agent")).slice(0, 120) : "";
  return `ip:${await hash(ip || ua || "anon")}`;
}

async function isInviteRateLimited(db, actorKey, nowMs = Date.now()) {
  const sinceIso = new Date(nowMs - INVITE_RATE_WINDOW_MS).toISOString();
  const row = await db.get(
    `SELECT COUNT(*) AS cnt FROM match_pool_invite_attempts
     WHERE actor_key = ? AND attempted_at >= ?`,
    [actorKey, sinceIso]
  );
  return Number(row?.cnt || 0) >= INVITE_RATE_MAX_ATTEMPTS;
}

async function recordInviteFailedAttempt(db, actorKey, poolUid = "", nowIso = new Date().toISOString()) {
  await db.run(
    `INSERT INTO match_pool_invite_attempts(actor_key, pool_uid, attempted_at)
     VALUES(?, ?, ?)`,
    [actorKey, poolUid || "", nowIso]
  );
}

async function isInviteCodeTakenInActivePools(db, inviteCodeHash, excludePoolId = 0) {
  if (!inviteCodeHash) return false;
  const row = await db.get(
    `SELECT id FROM match_pools
     WHERE invite_code_hash = ?
       AND status IN ('recruiting', 'round_1', 'round_2', 'round_3')
       AND id <> ?
     LIMIT 1`,
    [inviteCodeHash, Number(excludePoolId || 0)]
  );
  return Boolean(row?.id);
}

function parseBoolFlag(val) {
  return val === true || val === 1 || val === "1" || val === "true";
}

/* ==================== 数据库建表与预置真实空位场 ==================== */

export async function ensureMatchPoolTables(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS match_pools (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pool_uid TEXT UNIQUE NOT NULL,
      city TEXT NOT NULL,
      title TEXT NOT NULL,
      theme_tag TEXT NOT NULL DEFAULT '',
      age_min INTEGER NOT NULL DEFAULT 22,
      age_max INTEGER NOT NULL DEFAULT 38,
      capacity_male INTEGER NOT NULL DEFAULT 10,
      capacity_female INTEGER NOT NULL DEFAULT 10,
      min_per_gender INTEGER NOT NULL DEFAULT 2,
      status TEXT NOT NULL DEFAULT 'recruiting',
      current_round INTEGER NOT NULL DEFAULT 0,
      round_duration_min INTEGER NOT NULL DEFAULT 15,
      scheduled_start_at TEXT NOT NULL,
      round_started_at TEXT NOT NULL DEFAULT '',
      round_ends_at TEXT NOT NULL DEFAULT '',
      ended_at TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL,
      is_official INTEGER NOT NULL DEFAULT 0,
      creator_sub_hash TEXT NOT NULL DEFAULT '',
      icebreaker_topic TEXT NOT NULL DEFAULT '',
      strict_age_gate INTEGER NOT NULL DEFAULT 0,
      min_edu_level INTEGER NOT NULL DEFAULT 0,
      gate_logic TEXT NOT NULL DEFAULT 'all',
      invite_code_hash TEXT NOT NULL DEFAULT '',
      invite_code_secret TEXT NOT NULL DEFAULT '',
      invite_only_hidden INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_match_pools_status_city ON match_pools(status, city, scheduled_start_at);
    CREATE INDEX IF NOT EXISTS idx_match_pools_expires ON match_pools(expires_at);

    CREATE TABLE IF NOT EXISTS match_pool_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_uid TEXT UNIQUE NOT NULL,
      pool_id INTEGER NOT NULL,
      user_sub_hash TEXT NOT NULL,
      gender TEXT NOT NULL,
      seat_no INTEGER NOT NULL,
      alias TEXT NOT NULL,
      age INTEGER NOT NULL,
      height_cm INTEGER NOT NULL,
      education TEXT NOT NULL,
      occupation TEXT NOT NULL,
      bio TEXT NOT NULL,
      expectation TEXT NOT NULL DEFAULT '',
      round2_answer TEXT NOT NULL DEFAULT '',
      contact_type TEXT NOT NULL DEFAULT '',
      contact_value TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      matched_pair_uid TEXT NOT NULL DEFAULT '',
      security_warn_count INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL,
      left_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_mpm_active_seat
      ON match_pool_members(pool_id, gender, seat_no)
      WHERE status IN ('active', 'matched_exited');
    CREATE UNIQUE INDEX IF NOT EXISTS idx_mpm_active_user_pool
      ON match_pool_members(pool_id, user_sub_hash)
      WHERE status IN ('active', 'matched_exited');
    CREATE INDEX IF NOT EXISTS idx_mpm_user_status ON match_pool_members(user_sub_hash, status);
    CREATE INDEX IF NOT EXISTS idx_mpm_pool_status_gender ON match_pool_members(pool_id, status, gender, seat_no);

    CREATE TABLE IF NOT EXISTS match_pool_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      photo_uid TEXT UNIQUE NOT NULL,
      pool_id INTEGER NOT NULL,
      member_id INTEGER NOT NULL,
      member_uid TEXT NOT NULL,
      uploader_sub_hash TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      data_base64 TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      round_uploaded INTEGER NOT NULL DEFAULT 1,
      view_ttl_sec INTEGER NOT NULL DEFAULT 8,
      ai_verified INTEGER NOT NULL DEFAULT 1,
      ai_model TEXT NOT NULL DEFAULT '',
      ai_reason TEXT NOT NULL DEFAULT '',
      ai_scene_summary TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      destroyed_at TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_mpp_pool_member ON match_pool_photos(pool_id, member_id, status);
    CREATE INDEX IF NOT EXISTS idx_mpp_pool_status ON match_pool_photos(pool_id, status);

    CREATE TABLE IF NOT EXISTS match_pool_photo_views (
      photo_uid TEXT NOT NULL,
      viewer_sub_hash TEXT NOT NULL,
      pool_id INTEGER NOT NULL,
      viewed_at TEXT NOT NULL,
      client_security_event TEXT NOT NULL DEFAULT '',
      PRIMARY KEY(photo_uid, viewer_sub_hash)
    );
    CREATE INDEX IF NOT EXISTS idx_mppv_pool_viewer ON match_pool_photo_views(pool_id, viewer_sub_hash);

    CREATE TABLE IF NOT EXISTS match_pool_ratings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pool_id INTEGER NOT NULL,
      round_no INTEGER NOT NULL,
      rater_member_id INTEGER NOT NULL,
      target_member_id INTEGER NOT NULL,
      score INTEGER NOT NULL,
      impression_tags_json TEXT NOT NULL DEFAULT '[]',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(pool_id, round_no, rater_member_id, target_member_id)
    );
    CREATE INDEX IF NOT EXISTS idx_mpr_pool_rater_round ON match_pool_ratings(pool_id, rater_member_id, round_no);
    CREATE INDEX IF NOT EXISTS idx_mpr_pool_pair ON match_pool_ratings(pool_id, rater_member_id, target_member_id, round_no DESC);

    CREATE TABLE IF NOT EXISTS match_pool_matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pair_uid TEXT UNIQUE NOT NULL,
      pool_id INTEGER NOT NULL,
      round_no INTEGER NOT NULL,
      male_member_id INTEGER NOT NULL,
      female_member_id INTEGER NOT NULL,
      male_score INTEGER NOT NULL,
      female_score INTEGER NOT NULL,
      male_confirmed INTEGER NOT NULL DEFAULT 0,
      female_confirmed INTEGER NOT NULL DEFAULT 0,
      male_decision TEXT NOT NULL DEFAULT '',
      female_decision TEXT NOT NULL DEFAULT '',
      male_contact_type TEXT NOT NULL DEFAULT '',
      male_contact_value TEXT NOT NULL DEFAULT '',
      female_contact_type TEXT NOT NULL DEFAULT '',
      female_contact_value TEXT NOT NULL DEFAULT '',
      male_decided_at TEXT NOT NULL DEFAULT '',
      female_decided_at TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending_confirm',
      exchanged_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(pool_id, male_member_id, female_member_id)
    );
    CREATE INDEX IF NOT EXISTS idx_mpmatch_pool_status ON match_pool_matches(pool_id, status);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_mpm_exchanged_male
      ON match_pool_matches(pool_id, male_member_id)
      WHERE status = 'exchanged';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_mpm_exchanged_female
      ON match_pool_matches(pool_id, female_member_id)
      WHERE status = 'exchanged';

    CREATE TABLE IF NOT EXISTS match_pool_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      msg_uid TEXT UNIQUE NOT NULL,
      pool_id INTEGER NOT NULL,
      sender_sub_hash TEXT NOT NULL DEFAULT '',
      sender_label TEXT NOT NULL,
      msg_type TEXT NOT NULL DEFAULT 'chat',
      body TEXT NOT NULL,
      pii_redacted INTEGER NOT NULL DEFAULT 0,
      synced_treehole_post_uid TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_mpmsg_pool_id ON match_pool_messages(pool_id, id ASC);
    CREATE INDEX IF NOT EXISTS idx_mpmsg_pool_sender ON match_pool_messages(pool_id, sender_sub_hash, created_at DESC);

    CREATE TABLE IF NOT EXISTS match_pool_invite_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_key TEXT NOT NULL,
      pool_uid TEXT NOT NULL DEFAULT '',
      attempted_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_mpia_actor_time ON match_pool_invite_attempts(actor_key, attempted_at DESC);

    CREATE TABLE IF NOT EXISTS match_pool_waitlist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      waitlist_uid TEXT UNIQUE NOT NULL,
      city TEXT NOT NULL,
      user_sub_hash TEXT NOT NULL,
      gender TEXT NOT NULL,
      alias TEXT NOT NULL,
      age INTEGER NOT NULL,
      height_cm INTEGER NOT NULL,
      education TEXT NOT NULL,
      occupation TEXT NOT NULL,
      bio TEXT NOT NULL,
      expectation TEXT NOT NULL DEFAULT '',
      preferred_slots_json TEXT NOT NULL DEFAULT '[]',
      subscribe_next_pool INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'waiting',
      batch_uid TEXT NOT NULL DEFAULT '',
      confirm_deadline_at TEXT NOT NULL DEFAULT '',
      confirmed_at TEXT NOT NULL DEFAULT '',
      converted_pool_uid TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_mpw_active_user_city
      ON match_pool_waitlist(city, user_sub_hash)
      WHERE status IN ('waiting', 'confirm_pending', 'confirmed');
    CREATE INDEX IF NOT EXISTS idx_mpw_city_status_gender
      ON match_pool_waitlist(city, status, gender, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_mpw_batch
      ON match_pool_waitlist(batch_uid, status);

    CREATE TABLE IF NOT EXISTS match_pool_msg_treehole_syncs (
      pool_id INTEGER NOT NULL,
      msg_uid TEXT NOT NULL,
      post_uid TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY(pool_id, msg_uid)
    );
  `);

  // M7：V5.15.0 + V5.16.0 + V5.17.0 精准幂等迁移：先查 PRAGMA table_info 仅补缺失列，非重复列错误绝不吞错
  const tableMigrations = [
    {
      table: "match_pools",
      cols: [
        ["strict_age_gate", "INTEGER NOT NULL DEFAULT 0"],
        ["min_edu_level", "INTEGER NOT NULL DEFAULT 0"],
        ["gate_logic", "TEXT NOT NULL DEFAULT 'all'"],
        ["invite_code_hash", "TEXT NOT NULL DEFAULT ''"],
        ["invite_code_secret", "TEXT NOT NULL DEFAULT ''"],
        ["invite_only_hidden", "INTEGER NOT NULL DEFAULT 0"],
      ],
    },
    {
      table: "match_pool_matches",
      cols: [
        ["male_decision", "TEXT NOT NULL DEFAULT ''"],
        ["female_decision", "TEXT NOT NULL DEFAULT ''"],
        ["male_contact_type", "TEXT NOT NULL DEFAULT ''"],
        ["male_contact_value", "TEXT NOT NULL DEFAULT ''"],
        ["female_contact_type", "TEXT NOT NULL DEFAULT ''"],
        ["female_contact_value", "TEXT NOT NULL DEFAULT ''"],
        ["male_decided_at", "TEXT NOT NULL DEFAULT ''"],
        ["female_decided_at", "TEXT NOT NULL DEFAULT ''"],
      ],
    },
    {
      table: "match_pool_messages",
      cols: [["synced_treehole_post_uid", "TEXT NOT NULL DEFAULT ''"]],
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

  await db.exec(
    "CREATE INDEX IF NOT EXISTS idx_match_pools_invite_hash ON match_pools(invite_code_hash, status);"
  );
  await db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_mpm_exchanged_male
      ON match_pool_matches(pool_id, male_member_id)
      WHERE status = 'exchanged';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_mpm_exchanged_female
      ON match_pool_matches(pool_id, female_member_id)
      WHERE status = 'exchanged';
  `);

  // V5.16.0 杭州单城试点收敛：空置的旧 mp_off_hangzhou_95_*（男女均 0 人）自动置为 cancelled
  await cancelEmptyLegacyHangzhou95Pools(db, Date.now());
  await seedOfficialPools(db, Date.now());
}

async function cancelEmptyLegacyHangzhou95Pools(db, nowMs = Date.now()) {
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + POST_END_RETENTION_MS).toISOString();
  await db.run(
    `UPDATE match_pools
     SET status = 'cancelled', ended_at = ?, expires_at = ?, updated_at = ?
     WHERE is_official = 1
       AND status = 'recruiting'
       AND pool_uid GLOB 'mp_off_hangzhou_95_*'
       AND NOT EXISTS (
         SELECT 1 FROM match_pool_members m
         WHERE m.pool_id = match_pools.id AND m.status IN ('active', 'matched_exited')
       )`,
    [nowIso, expiresAt, nowIso]
  );
  // 同步将尚无成员的旧杭州 20:00 招募池标题与标签更新为统一试点配置
  await db.run(
    `UPDATE match_pools
     SET title = '杭州 · 20:00 10v10 统一试点专场',
         theme_tag = '杭州单城试点 · 异步候场直通',
         age_min = 22,
         age_max = 38,
         strict_age_gate = 0,
         min_edu_level = 0,
         gate_logic = 'all',
         updated_at = ?
     WHERE is_official = 1
       AND status = 'recruiting'
       AND pool_uid GLOB 'mp_off_hangzhou_[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'
       AND title <> '杭州 · 20:00 10v10 统一试点专场'
       AND NOT EXISTS (
         SELECT 1 FROM match_pool_members m
         WHERE m.pool_id = match_pools.id AND m.status IN ('active', 'matched_exited')
       )`,
    [nowIso]
  );
}

async function postHostMessage(db, poolId, msgType, body, nowIso) {
  const msgUid = "msg_" + randomHex(10);
  await db.run(
    `INSERT INTO match_pool_messages(msg_uid, pool_id, sender_sub_hash, sender_label, msg_type, body, pii_redacted, created_at)
     VALUES(?, ?, '', '活动主持人', ?, ?, 0, ?)`,
    [msgUid, poolId, msgType, body, nowIso]
  );
  return msgUid;
}

async function seedOfficialPools(db, nowMs = Date.now()) {
  const nowIso = new Date(nowMs).toISOString();
  let seeded = 0;

  for (const seed of OFFICIAL_CITY_SEEDS) {
    // 按精确 slug + 8 位日期通配去重（使用 SQLite GLOB 避免 '_' 被 LIKE 当通配符误匹配同城多主题官方场）
    const uidGlob = `mp_off_${seed.slug}_[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]`;
    const existing = await db.get(
      `SELECT id FROM match_pools WHERE is_official = 1 AND status = 'recruiting' AND pool_uid GLOB ? LIMIT 1`,
      [uidGlob]
    );
    if (existing?.id) continue;

    const scheduledIso = computeNextOfficialStartIso(nowMs, seed.hourBjt, seed.minuteBjt);
    const dateTag = bjtDateCompact(scheduledIso);
    const poolUid = `mp_off_${seed.slug}_${dateTag}`;
    const expiresAt = new Date(Date.parse(scheduledIso) + MAX_POOL_LIFESPAN_MS).toISOString();
    const strictAgeGate = seed.strict_age_gate ? 1 : 0;
    const minEduLevel = Number(seed.min_edu_level || 0);
    const gateLogic = seed.gate_logic === "any" ? "any" : "all";

    const inserted = await db.get(
      `INSERT OR IGNORE INTO match_pools(
        pool_uid, city, title, theme_tag, age_min, age_max,
        capacity_male, capacity_female, min_per_gender,
        status, current_round, round_duration_min,
        scheduled_start_at, round_started_at, round_ends_at, ended_at, expires_at,
        is_official, creator_sub_hash, icebreaker_topic,
        strict_age_gate, min_edu_level, gate_logic,
        created_at, updated_at
      ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 2, 'recruiting', 0, 15, ?, '', '', '', ?, 1, '', ?, ?, ?, ?, ?, ?)
      RETURNING id`,
      [
        poolUid,
        seed.city,
        seed.title,
        seed.theme_tag,
        seed.age_min,
        seed.age_max,
        CAPACITY_MALE,
        CAPACITY_FEMALE,
        scheduledIso,
        expiresAt,
        seed.icebreaker_topic,
        strictAgeGate,
        minEduLevel,
        gateLogic,
        nowIso,
        nowIso,
      ]
    );

    if (inserted?.id) {
      seeded += 1;
      const admissionSummary = buildAdmissionSummary({
        strict_age_gate: strictAgeGate,
        min_edu_level: minEduLevel,
        gate_logic: gateLogic,
        age_min: seed.age_min,
        age_max: seed.age_max,
      });
      const gateNote = admissionSummary ? `本场为官方主题示范场（准入门槛：${admissionSummary}），` : "";
      await postHostMessage(
        db,
        inserted.id,
        "topic",
        `欢迎来到「${seed.title}」！${gateNote}本池 10 男 10 女实名空位招募（满 2v2 即可开场）。今日破冰话题：${seed.icebreaker_topic}`,
        nowIso
      );
    }
  }
  return seeded;
}

/* ==================== 池计数与生命周期惰性推进 ==================== */

async function getPoolCounts(db, poolId) {
  const memberRows = await db.query(
    `SELECT gender, status, COUNT(*) AS cnt FROM match_pool_members WHERE pool_id = ? GROUP BY gender, status`,
    [poolId]
  );
  let maleCount = 0;
  let femaleCount = 0;
  let leftCount = 0;
  for (const r of memberRows) {
    const n = Number(r.cnt || 0);
    if (r.status === "active") {
      if (r.gender === "M") maleCount += n;
      else if (r.gender === "F") femaleCount += n;
    } else if (r.status === "left") {
      leftCount += n;
    }
  }
  const pairRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM match_pool_matches WHERE pool_id = ? AND status = 'exchanged'`,
    [poolId]
  );
  return {
    maleCount,
    femaleCount,
    leftCount,
    matchedPairsCount: Number(pairRow?.cnt || 0),
  };
}

async function purgePoolSensitiveData(db, poolId, nowIso) {
  const pRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM match_pool_photos WHERE pool_id = ? AND data_base64 <> ''`,
    [poolId]
  );
  const cRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM match_pool_members WHERE pool_id = ? AND (contact_value <> '' OR contact_type <> '')`,
    [poolId]
  );
  const mcRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM match_pool_matches
     WHERE pool_id = ? AND (male_contact_value <> '' OR female_contact_value <> '' OR male_contact_type <> '' OR female_contact_type <> '')`,
    [poolId]
  );
  const purgedPhotos = Number(pRow?.cnt || 0);
  const purgedMemberContacts = Number(cRow?.cnt || 0);
  const purgedMatchContacts = Number(mcRow?.cnt || 0);
  const purgedContacts = purgedMemberContacts + purgedMatchContacts;

  if (purgedPhotos > 0) {
    await db.run(
      `UPDATE match_pool_photos SET data_base64 = '', status = 'burned_deleted', destroyed_at = CASE WHEN destroyed_at = '' THEN ? ELSE destroyed_at END
       WHERE pool_id = ? AND data_base64 <> ''`,
      [nowIso, poolId]
    );
  }
  if (purgedMemberContacts > 0) {
    await db.run(
      `UPDATE match_pool_members SET contact_type = '', contact_value = '', updated_at = ?
       WHERE pool_id = ? AND (contact_value <> '' OR contact_type <> '')`,
      [nowIso, poolId]
    );
  }
  if (purgedMatchContacts > 0) {
    await db.run(
      `UPDATE match_pool_matches
       SET male_contact_type = '', male_contact_value = '',
           female_contact_type = '', female_contact_value = '',
           updated_at = ?
       WHERE pool_id = ? AND (male_contact_value <> '' OR female_contact_value <> '' OR male_contact_type <> '' OR female_contact_type <> '')`,
      [nowIso, poolId]
    );
  }
  await db.run(
    `UPDATE match_pools SET invite_code_secret = '', updated_at = ?
     WHERE id = ? AND invite_code_secret <> ''`,
    [nowIso, poolId]
  );
  return { purgedPhotos, purgedContacts };
}

async function finishPoolToEnded(db, poolId, fromStatus, nowMs, reasonMessage) {
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + POST_END_RETENTION_MS).toISOString();
  const updated = await db.get(
    `UPDATE match_pools
     SET status = 'ended', round_ends_at = '', ended_at = ?, expires_at = ?, invite_code_secret = '', updated_at = ?
     WHERE id = ? AND status = ?
     RETURNING id`,
    [nowIso, expiresAt, nowIso, poolId, fromStatus]
  );
  if (!updated?.id) return false;

  await db.run(
    `UPDATE match_pool_matches
     SET status = 'cancelled',
         male_confirmed = 0,
         female_confirmed = 0,
         male_decision = '',
         female_decision = '',
         male_contact_type = '',
         male_contact_value = '',
         female_contact_type = '',
         female_contact_value = '',
         updated_at = ?
     WHERE pool_id = ? AND status = 'pending_confirm'`,
    [nowIso, poolId]
  );
  if (reasonMessage) {
    await postHostMessage(db, poolId, "system", reasonMessage, nowIso);
  }
  return true;
}

async function cancelPoolAndPurge(db, poolId, fromStatus, nowMs, reasonMessage) {
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + POST_END_RETENTION_MS).toISOString();
  const updated = await db.get(
    `UPDATE match_pools
     SET status = 'cancelled', round_ends_at = '', ended_at = ?, expires_at = ?, updated_at = ?
     WHERE id = ? AND status = ?
     RETURNING id, pool_uid`,
    [nowIso, expiresAt, nowIso, poolId, fromStatus]
  );
  if (!updated?.id) return { cancelled: false, purgedPhotos: 0, purgedContacts: 0 };

  await db.run(
    `UPDATE match_pool_matches
     SET status = 'cancelled',
         male_confirmed = 0,
         female_confirmed = 0,
         male_decision = '',
         female_decision = '',
         male_contact_type = '',
         male_contact_value = '',
         female_contact_type = '',
         female_contact_value = '',
         updated_at = ?
     WHERE pool_id = ? AND status = 'pending_confirm'`,
    [nowIso, poolId]
  );
  const purged = await purgePoolSensitiveData(db, poolId, nowIso);

  // 向池内受影响的活跃成员写入 100% 脱敏流局/取消事件提醒
  const activeMembers = await db.query(
    `SELECT DISTINCT user_sub_hash FROM match_pool_members WHERE pool_id = ? AND status = 'active'`,
    [poolId]
  );
  for (const am of activeMembers) {
    if (!am.user_sub_hash) continue;
    await emitUserEvent(db, {
      userSubHash: am.user_sub_hash,
      eventType: "pool_cancelled",
      targetType: "match_pool",
      targetUid: updated.pool_uid || String(poolId),
      dedup: true,
      nowIso,
    });
  }

  if (reasonMessage) {
    await postHostMessage(db, poolId, "system", reasonMessage, nowIso);
  }
  return { cancelled: true, ...purged };
}

function isExchangedContactExpired(exchangedAt, nowMs = Date.now()) {
  const exMs = Date.parse(str(exchangedAt));
  return Number.isFinite(exMs) && nowMs >= exMs + POST_END_RETENTION_MS;
}

async function purgeSingleExpiredMatchContact(db, matchRow, nowIso) {
  if (!matchRow?.id) return;
  await db.run(
    `UPDATE match_pool_matches
     SET male_contact_type = '',
         male_contact_value = '',
         female_contact_type = '',
         female_contact_value = '',
         updated_at = ?
     WHERE id = ?
       AND (male_contact_value <> '' OR female_contact_value <> '' OR male_contact_type <> '' OR female_contact_type <> '')`,
    [nowIso, matchRow.id]
  );
  await db.run(
    `UPDATE match_pool_members
     SET contact_type = '', contact_value = '', updated_at = ?
     WHERE id IN (?, ?) AND (contact_value <> '' OR contact_type <> '')`,
    [nowIso, matchRow.male_member_id, matchRow.female_member_id]
  );
}

async function purgeExpiredExchangedContacts(db, nowMs = Date.now(), poolId = 0) {
  const nowIso = new Date(nowMs).toISOString();
  const cutoff24h = new Date(nowMs - POST_END_RETENTION_MS).toISOString();
  const poolCond = Number(poolId) > 0 ? "AND mm.pool_id = ?" : "";
  const baseParams = Number(poolId) > 0 ? [cutoff24h, Number(poolId)] : [cutoff24h];

  // 同步覆盖配对表与旧成员表中任一残留联系方式的已满 24h exchanged 记录
  const rows = await db.query(
    `SELECT mm.id, mm.male_member_id, mm.female_member_id
     FROM match_pool_matches mm
     LEFT JOIN match_pool_members m1 ON m1.id = mm.male_member_id
     LEFT JOIN match_pool_members m2 ON m2.id = mm.female_member_id
     WHERE mm.status = 'exchanged'
       AND mm.exchanged_at <> ''
       AND mm.exchanged_at <= ?
       ${poolCond}
       AND (
         mm.male_contact_value <> '' OR mm.female_contact_value <> ''
         OR mm.male_contact_type <> '' OR mm.female_contact_type <> ''
         OR COALESCE(m1.contact_value, '') <> '' OR COALESCE(m1.contact_type, '') <> ''
         OR COALESCE(m2.contact_value, '') <> '' OR COALESCE(m2.contact_type, '') <> ''
       )`,
    baseParams
  );
  if (!rows.length) return 0;

  const matchIds = rows.map((r) => r.id).filter(Boolean);
  if (matchIds.length > 0) {
    const mPh = matchIds.map(() => "?").join(",");
    await db.run(
      `UPDATE match_pool_matches
       SET male_contact_type = '',
           male_contact_value = '',
           female_contact_type = '',
           female_contact_value = '',
           updated_at = ?
       WHERE id IN (${mPh})
         AND (male_contact_value <> '' OR female_contact_value <> '' OR male_contact_type <> '' OR female_contact_type <> '')`,
      [nowIso, ...matchIds]
    );
  }

  const memberIds = [];
  for (const r of rows) {
    if (r.male_member_id) memberIds.push(r.male_member_id);
    if (r.female_member_id) memberIds.push(r.female_member_id);
  }
  const uniqMemberIds = Array.from(new Set(memberIds));
  if (uniqMemberIds.length > 0) {
    const ph = uniqMemberIds.map(() => "?").join(",");
    await db.run(
      `UPDATE match_pool_members
       SET contact_type = '', contact_value = '', updated_at = ?
       WHERE id IN (${ph}) AND (contact_value <> '' OR contact_type <> '')`,
      [nowIso, ...uniqMemberIds]
    );
  }
  return rows.length;
}

async function transitionToRound(db, pool, nextRound, nowMs) {
  const nowIso = new Date(nowMs).toISOString();
  const nextStatus = `round_${nextRound}`;
  const durationMs = Math.max(5, Number(pool.round_duration_min || 15)) * 60 * 1000;
  const roundEndsAt = new Date(nowMs + durationMs).toISOString();
  const minNeed = Math.max(2, Number(pool.min_per_gender || 2));

  // 原子校验活跃男女均 >= minNeed（≥2），严守每轮开轮 2v2 保底红线
  const updated = await db.get(
    `UPDATE match_pools
     SET status = ?, current_round = ?, round_started_at = ?, round_ends_at = ?, updated_at = ?
     WHERE id = ? AND status = ?
       AND (SELECT COUNT(*) FROM match_pool_members WHERE pool_id = match_pools.id AND gender = 'M' AND status = 'active') >= ?
       AND (SELECT COUNT(*) FROM match_pool_members WHERE pool_id = match_pools.id AND gender = 'F' AND status = 'active') >= ?
     RETURNING id`,
    [nextStatus, nextRound, nowIso, roundEndsAt, nowIso, pool.id, pool.status, minNeed, minNeed]
  );
  if (!updated?.id) return null;

  const limit = HIGH_SCORE_LIMITS[nextRound] || 1;
  const hostTexts = {
    1: `第 1 轮「破冰初印象」正式开始！本轮每位嘉宾最多可给 ${limit} 位异性打 4–5 分心动分，欢迎公屏破冰与拆看阅后即焚照片。`,
    2: `进入第 2 轮「深度问答复选」！本轮 ≥4 分心动上限收窄为 ${limit} 人。留池嘉宾可补充「深度三观问答」，并可再上传第 2 张阅后即焚生活照。`,
    3: `进入第 3 轮「终局聚焦告白」！本轮每位嘉宾仅可给 ${limit} 位异性给出 ≥4 分心动分，抓住最后的双向牵手机会！`,
  };
  await postHostMessage(db, pool.id, "system", hostTexts[nextRound] || `已进入第 ${nextRound} 轮。`, nowIso);
  return {
    status: nextStatus,
    current_round: nextRound,
    round_started_at: nowIso,
    round_ends_at: roundEndsAt,
  };
}

async function syncPoolLifecycle(db, poolRow, nowMs = Date.now()) {
  const stats = {
    started: 0,
    advanced: 0,
    ended: 0,
    cancelled: 0,
    purgedPhotos: 0,
    purgedContacts: 0,
  };
  if (!poolRow) return { pool: null, stats };

  let pool = { ...poolRow };
  const nowIso = new Date(nowMs).toISOString();
  const createdMs = Date.parse(pool.created_at) || nowMs;

  // 超过 72 小时强制结营或流局解散
  if (ACTIVE_POOL_STATUSES.has(pool.status) && nowMs >= createdMs + MAX_POOL_LIFESPAN_MS) {
    if (pool.status === "recruiting") {
      const res = await cancelPoolAndPurge(
        db,
        pool.id,
        pool.status,
        nowMs,
        "本池已满 72 小时未开场，系统已自动解散并彻底销毁所有临时照片与私密联系方式。"
      );
      if (res.cancelled) {
        stats.cancelled += 1;
        stats.purgedPhotos += res.purgedPhotos;
        stats.purgedContacts += res.purgedContacts;
      }
    } else {
      const ok = await finishPoolToEnded(
        db,
        pool.id,
        pool.status,
        nowMs,
        "本池活动已满 72 小时自动结营，已牵手嘉宾的纪念卡将保留 24 小时供保存。"
      );
      if (ok) stats.ended += 1;
    }
    pool = (await db.get("SELECT * FROM match_pools WHERE id = ?", [pool.id])) || pool;
    return { pool, stats };
  }

  // 1) recruiting 阶段：到点保底开池 或 超时 2 小时流局取消
  if (pool.status === "recruiting") {
    const schedMs = Date.parse(pool.scheduled_start_at);
    if (Number.isFinite(schedMs) && nowMs >= schedMs) {
      const { maleCount, femaleCount } = await getPoolCounts(db, pool.id);
      const minNeed = Math.max(2, Number(pool.min_per_gender || 2));
      if (maleCount >= minNeed && femaleCount >= minNeed) {
        const res = await transitionToRound(db, pool, 1, nowMs);
        if (res) {
          stats.started += 1;
          pool = (await db.get("SELECT * FROM match_pools WHERE id = ?", [pool.id])) || pool;
        }
      } else if (nowMs >= schedMs + CANCEL_GRACE_MS) {
        const res = await cancelPoolAndPurge(
          db,
          pool.id,
          "recruiting",
          nowMs,
          `已超过计划开场时间 2 小时且未达保底开池人数（需男女各 ≥${minNeed} 人），本池已自动解散并彻底清除全部临时资料与照片。`
        );
        if (res.cancelled) {
          stats.cancelled += 1;
          stats.purgedPhotos += res.purgedPhotos;
          stats.purgedContacts += res.purgedContacts;
          pool = (await db.get("SELECT * FROM match_pools WHERE id = ?", [pool.id])) || pool;
        }
      }
    }
  }

  // 2) 活动轮次阶段：检查任一性别跌破 2v2 保底人数或倒计时到期推进（绝不 1v1 推入下一轮）
  let guard = 0;
  const minNeedRound = Math.max(2, Number(pool.min_per_gender || 2));
  while (ROUND_STATUSES.has(pool.status) && guard < 4) {
    guard += 1;
    const { maleCount, femaleCount } = await getPoolCounts(db, pool.id);
    if (maleCount < minNeedRound || femaleCount < minNeedRound) {
      const ok = await finishPoolToEnded(
        db,
        pool.id,
        pool.status,
        nowMs,
        "本池在池活跃人数已低于 2v2 互选底线，活动提前体面结营！已牵手嘉宾可在 24 小时内保存纪念卡。"
      );
      if (ok) stats.ended += 1;
      pool = (await db.get("SELECT * FROM match_pools WHERE id = ?", [pool.id])) || pool;
      break;
    }

    const endsMs = Date.parse(pool.round_ends_at);
    if (Number.isFinite(endsMs) && nowMs >= endsMs) {
      if (pool.current_round < 3) {
        const nextRound = Number(pool.current_round) + 1;
        const res = await transitionToRound(db, pool, nextRound, nowMs);
        if (res) {
          stats.advanced += 1;
          pool = (await db.get("SELECT * FROM match_pools WHERE id = ?", [pool.id])) || pool;
          continue;
        }
      } else {
        const ok = await finishPoolToEnded(
          db,
          pool.id,
          pool.status,
          nowMs,
          "三轮限时互选已全部结束，本池正式结营！已牵手嘉宾的纪念卡保留 24 小时，到期将自动物理销毁所有临时数据。"
        );
        if (ok) stats.ended += 1;
        pool = (await db.get("SELECT * FROM match_pools WHERE id = ?", [pool.id])) || pool;
      }
    }
    break;
  }

  // 2.5) 无条件擦除本池已满 24h 的 exchanged 联系方式（不依赖池是否已结营）
  stats.purgedContacts += await purgeExpiredExchangedContacts(db, nowMs, pool.id);

  // 3) 已结营/取消且已过保留期：惰性物理擦除照片与私密联系方式
  if ((pool.status === "ended" || pool.status === "cancelled") && pool.expires_at) {
    const expMs = Date.parse(pool.expires_at);
    if (Number.isFinite(expMs) && nowMs >= expMs) {
      const purged = await purgePoolSensitiveData(db, pool.id, nowIso);
      stats.purgedPhotos += purged.purgedPhotos;
      stats.purgedContacts += purged.purgedContacts;
    }
  }

  return { pool, stats };
}

async function syncAllDuePools(db, nowMs = Date.now()) {
  const nowIso = new Date(nowMs).toISOString();
  const cutoff72h = new Date(nowMs - MAX_POOL_LIFESPAN_MS).toISOString();
  const dueRows = await db.query(
    `SELECT * FROM match_pools
     WHERE (status = 'recruiting' AND (scheduled_start_at <= ? OR created_at <= ?))
        OR (status IN ('round_1', 'round_2', 'round_3') AND (round_ends_at <= ? OR created_at <= ?))`,
    [nowIso, cutoff72h, nowIso, cutoff72h]
  );
  const agg = {
    started_pools: 0,
    advanced_pools: 0,
    ended_pools: 0,
    cancelled_pools: 0,
    purged_photos: 0,
    purged_contacts: 0,
  };
  for (const row of dueRows) {
    const { stats } = await syncPoolLifecycle(db, row, nowMs);
    agg.started_pools += stats.started;
    agg.advanced_pools += stats.advanced;
    agg.ended_pools += stats.ended;
    agg.cancelled_pools += stats.cancelled;
    agg.purged_photos += stats.purgedPhotos;
    agg.purged_contacts += stats.purgedContacts;
  }
  return agg;
}

/* ==================== 业务辅助：活跃池校验 / 全员互评检测 / 牵手卡片 ==================== */

async function findUserActivePool(db, userSubHash) {
  if (!userSubHash) return null;
  return await db.get(
    `SELECT p.id AS pool_id, p.pool_uid, p.status AS pool_status, m.id AS member_id, m.member_uid, m.gender
     FROM match_pool_members m
     JOIN match_pools p ON p.id = m.pool_id
     WHERE m.user_sub_hash = ?
       AND m.status = 'active'
       AND p.status IN ('recruiting', 'round_1', 'round_2', 'round_3')
     ORDER BY m.id DESC LIMIT 1`,
    [userSubHash]
  );
}

async function countHighScoreUsed(db, poolId, roundNo, raterMemberId, excludeTargetId = 0) {
  if (!roundNo || roundNo < 1) return 0;
  const row = await db.get(
    `SELECT COUNT(*) AS cnt
     FROM match_pool_ratings r
     JOIN match_pool_members tm ON tm.id = r.target_member_id
     WHERE r.pool_id = ?
       AND r.round_no = ?
       AND r.rater_member_id = ?
       AND r.target_member_id <> ?
       AND r.score >= 4
       AND tm.status = 'active'`,
    [poolId, roundNo, raterMemberId, excludeTargetId]
  );
  return Number(row?.cnt || 0);
}

async function isAllActiveRatedInRound(db, poolId, roundNo, maleCount, femaleCount) {
  if (!roundNo || maleCount <= 0 || femaleCount <= 0) return false;
  const expectedPairs = maleCount * femaleCount * 2;
  const row = await db.get(
    `SELECT COUNT(*) AS cnt
     FROM match_pool_ratings r
     JOIN match_pool_members rm ON rm.id = r.rater_member_id AND rm.status = 'active'
     JOIN match_pool_members tm ON tm.id = r.target_member_id AND tm.status = 'active'
     WHERE r.pool_id = ? AND r.round_no = ? AND rm.gender <> tm.gender`,
    [poolId, roundNo]
  );
  return Number(row?.cnt || 0) >= expectedPairs;
}

async function buildExchangedPartnerPayload(db, poolId, myMember, matchRow, nowMs = Date.now()) {
  const callerIsMale = myMember.id === matchRow.male_member_id;
  const partnerId = callerIsMale ? matchRow.female_member_id : matchRow.male_member_id;
  const partner = await db.get(
    `SELECT id, member_uid, user_sub_hash, gender, seat_no, alias, age, height_cm, education, occupation, contact_type, contact_value
     FROM match_pool_members WHERE id = ? AND pool_id = ?`,
    [partnerId, poolId]
  );
  if (!partner) return null;

  // High #1：双方存在双向拉黑关系时，严禁返回 exchanged_partner 与任何联系方式
  if (myMember.user_sub_hash && partner.user_sub_hash) {
    if (await isUserBlockedBetween(db, myMember.user_sub_hash, partner.user_sub_hash)) {
      return null;
    }
  }

  // High #3：exchanged_at 满 24h 即拒读号码并立即惰性物理置空
  if (isExchangedContactExpired(matchRow.exchanged_at, nowMs)) {
    await purgeSingleExpiredMatchContact(db, matchRow, new Date(nowMs).toISOString());
    return null;
  }

  // V5.16.0：优先读取双方在 match_pool_matches 独立提交的联系方式；若为历史存量已交换记录则回退成员表
  const partnerContactType = str(callerIsMale ? matchRow.female_contact_type : matchRow.male_contact_type) || partner.contact_type || "";
  const partnerContactValue = str(callerIsMale ? matchRow.female_contact_value : matchRow.male_contact_value) || partner.contact_value || "";
  if (!partnerContactValue) return null;

  const noteFromPartner = await db.get(
    `SELECT note FROM match_pool_ratings
     WHERE pool_id = ? AND rater_member_id = ? AND target_member_id = ? AND note <> ''
     ORDER BY round_no DESC LIMIT 1`,
    [poolId, partner.id, myMember.id]
  );
  const noteFromMe = await db.get(
    `SELECT note FROM match_pool_ratings
     WHERE pool_id = ? AND rater_member_id = ? AND target_member_id = ? AND note <> ''
     ORDER BY round_no DESC LIMIT 1`,
    [poolId, myMember.id, partner.id]
  );

  return {
    pair_uid: matchRow.pair_uid,
    exchanged_at: matchRow.exchanged_at,
    partner_seat_label: seatLabel(partner.gender, partner.seat_no),
    partner_alias: partner.alias,
    partner_age: partner.age,
    partner_height_cm: partner.height_cm,
    partner_education: partner.education,
    partner_occupation: partner.occupation,
    contact_type: partnerContactType,
    contact_value: partnerContactValue,
    note_for_me: noteFromPartner?.note || "",
    my_note: noteFromMe?.note || "",
  };
}

function buildInviteShareText(pool, counts) {
  const minPerGender = Math.max(2, Number(pool?.min_per_gender || 2));
  const male = Number(counts?.maleCount || 0);
  const female = Number(counts?.femaleCount || 0);
  const needMale = Math.max(0, minPerGender - male);
  const needFemale = Math.max(0, minPerGender - female);
  const city = str(pool?.city) || "同城";
  const title = str(pool?.title) || `${city}专场`;

  if (needMale === 0 && needFemale === 0) {
    return `${title}当前 ${male}男${female}女，已满 ${minPerGender}v${minPerGender} 保底开场人数，欢迎加入同场互动！`;
  }
  const lacks = [];
  if (needMale > 0) lacks.push(`${needMale}位男生`);
  if (needFemale > 0) lacks.push(`${needFemale}位女生`);
  return `${title}当前 ${male}男${female}女，还差${lacks.join("、")}即可 ${minPerGender}v${minPerGender} 开场`;
}

function serializePoolSummary(
  p,
  counts,
  userSubHash,
  myMembership,
  { includeCreatorInvite = false, waitlistInfo = null } = {}
) {
  const isMine = Boolean(userSubHash && p.creator_sub_hash === userSubHash);
  const strictAgeGate = Boolean(Number(p.strict_age_gate || 0));
  const minEduLevel = Number(p.min_edu_level || 0);
  const gateLogic = p.gate_logic === "any" ? "any" : "all";
  const requiresInvite = Boolean(p.invite_code_hash);
  const inviteOnlyHidden = Boolean(Number(p.invite_only_hidden || 0) && p.invite_code_hash);
  const minPerGender = Math.max(2, Number(p.min_per_gender || 2));
  const neededMale = Math.max(0, minPerGender - Number(counts.maleCount || 0));
  const neededFemale = Math.max(0, minPerGender - Number(counts.femaleCount || 0));
  const neededToStart = neededMale + neededFemale;
  const readyToStart = neededToStart === 0;
  const wlMale = Number(waitlistInfo?.waitingMale || 0);
  const wlFemale = Number(waitlistInfo?.waitingFemale || 0);
  const confirmDeadlineAt = p.status === "recruiting" ? str(waitlistInfo?.confirmDeadlineAt) : "";

  const summary = {
    pool_uid: p.pool_uid,
    city: p.city,
    title: p.title,
    theme_tag: p.theme_tag,
    age_min: Number(p.age_min),
    age_max: Number(p.age_max),
    strict_age_gate: strictAgeGate,
    min_edu_level: minEduLevel,
    min_edu_label: minEduLabel(minEduLevel),
    gate_logic: gateLogic,
    admission_summary: buildAdmissionSummary(p),
    requires_invite: requiresInvite,
    invite_only_hidden: inviteOnlyHidden,
    capacity_male: Number(p.capacity_male),
    capacity_female: Number(p.capacity_female),
    min_per_gender: minPerGender,
    male_count: counts.maleCount,
    female_count: counts.femaleCount,
    matched_pairs_count: counts.matchedPairsCount,
    needed_male: neededMale,
    needed_female: neededFemale,
    needed_to_start: neededToStart,
    ready_to_start: readyToStart,
    confirm_deadline_at: confirmDeadlineAt,
    waitlist_male_count: wlMale,
    waitlist_female_count: wlFemale,
    invite_share_text: buildInviteShareText(p, counts),
    status: p.status,
    current_round: Number(p.current_round || 0),
    round_duration_min: Number(p.round_duration_min || 15),
    scheduled_start_at: p.scheduled_start_at,
    round_ends_at: p.round_ends_at || "",
    is_official: Boolean(p.is_official),
    is_mine: isMine,
    my_status: myMembership?.status || "",
    my_gender: myMembership?.gender || "",
    icebreaker_topic: p.icebreaker_topic || "",
    created_at: p.created_at,
  };

  if (includeCreatorInvite && isMine) {
    summary.creator_invite_code = p.invite_code_secret || "";
  }
  return summary;
}

/* ==================== 2.1 GET /api/pool/list ==================== */

async function loadWaitlistCityStatsMap(db) {
  const map = new Map();
  const countRows = await db.query(
    `SELECT city, gender, COUNT(*) AS cnt
     FROM match_pool_waitlist
     WHERE status = 'waiting'
     GROUP BY city, gender`
  );
  for (const r of countRows) {
    if (!map.has(r.city)) map.set(r.city, { waitingMale: 0, waitingFemale: 0, confirmDeadlineAt: "" });
    const entry = map.get(r.city);
    if (r.gender === "M") entry.waitingMale = Number(r.cnt || 0);
    else if (r.gender === "F") entry.waitingFemale = Number(r.cnt || 0);
  }
  const dlRows = await db.query(
    `SELECT city, MIN(confirm_deadline_at) AS min_dl
     FROM match_pool_waitlist
     WHERE status = 'confirm_pending' AND confirm_deadline_at <> ''
     GROUP BY city`
  );
  for (const r of dlRows) {
    if (!map.has(r.city)) map.set(r.city, { waitingMale: 0, waitingFemale: 0, confirmDeadlineAt: "" });
    map.get(r.city).confirmDeadlineAt = str(r.min_dl);
  }
  return map;
}

function poolStatusSortTier(status) {
  if (ROUND_STATUSES.has(status)) return 0;
  if (status === "recruiting") return 1;
  if (status === "ended") return 2;
  return 3;
}

async function handlePoolList(ctx, db, user, query) {
  const nowMs = Date.now();
  await releaseExpiredWaitlistBatches(db, nowMs);
  await syncAllDuePools(db, nowMs);
  await cancelEmptyLegacyHangzhou95Pools(db, nowMs);
  await seedOfficialPools(db, nowMs);

  const cityFilter = str(query?.city);
  const statusFilter = str(query?.status).toLowerCase() || "all";
  const gateFilter = str(query?.gate).toLowerCase() || "all";
  if (!["all", "open", "active", "ended"].includes(statusFilter)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "无效的池状态筛选参数。");
  }
  if (!["all", "open", "edu", "age", "invite"].includes(gateFilter)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "无效的门槛筛选参数。");
  }

  const visibilitySql = user
    ? `(NOT (p.invite_only_hidden = 1 AND p.invite_code_hash <> '') OR p.creator_sub_hash = ? OR EXISTS (SELECT 1 FROM match_pool_members m WHERE m.pool_id = p.id AND m.user_sub_hash = ? AND m.status IN ('active', 'matched_exited')))`
    : `NOT (p.invite_only_hidden = 1 AND p.invite_code_hash <> '')`;
  const visibilityParams = user ? [user, user] : [];

  const where = [visibilitySql];
  const params = [...visibilityParams];
  if (cityFilter && cityFilter !== "全部" && cityFilter !== "all") {
    where.push("p.city = ?");
    params.push(cityFilter);
  }
  if (statusFilter === "open") {
    where.push("p.status = 'recruiting'");
  } else if (statusFilter === "active") {
    where.push("p.status IN ('round_1', 'round_2', 'round_3')");
  } else if (statusFilter === "ended") {
    where.push("p.status IN ('ended', 'cancelled')");
  }

  if (gateFilter === "open") {
    where.push("p.strict_age_gate = 0 AND p.min_edu_level = 0 AND p.invite_code_hash = ''");
  } else if (gateFilter === "edu") {
    where.push("p.min_edu_level > 0");
  } else if (gateFilter === "age") {
    where.push("p.strict_age_gate = 1");
  } else if (gateFilter === "invite") {
    where.push("p.invite_code_hash <> ''");
  }

  const sqlWhere = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const poolRows = await db.query(
    `SELECT p.* FROM match_pools p ${sqlWhere}
     ORDER BY p.scheduled_start_at ASC, p.id DESC
     LIMIT 120`,
    params
  );

  // 聚合当前对访问者可见的站内概览统计（不暴露隐藏私密口令池数量）
  const openRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM match_pools p WHERE p.status = 'recruiting' AND ${visibilitySql}`,
    visibilityParams
  );
  const activeRoundRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM match_pools p WHERE p.status IN ('round_1', 'round_2', 'round_3') AND ${visibilitySql}`,
    visibilityParams
  );
  const activeMembersRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM match_pool_members m
     JOIN match_pools p ON p.id = m.pool_id
     WHERE m.status = 'active' AND p.status IN ('recruiting', 'round_1', 'round_2', 'round_3') AND ${visibilitySql}`,
    visibilityParams
  );
  const exchangedRow = await db.get(
    "SELECT COUNT(*) AS cnt FROM match_pool_matches WHERE status = 'exchanged'"
  );

  const myActive = user ? await findUserActivePool(db, user) : null;
  const waitlistCityMap = await loadWaitlistCityStatsMap(db);

  // 批量读取每个池的计数与本人状态（列表接口永不返回 creator_invite_code）
  const pools = [];
  for (const p of poolRows) {
    const counts = await getPoolCounts(db, p.id);
    let myMembership = null;
    if (user) {
      myMembership = await db.get(
        `SELECT status, gender FROM match_pool_members WHERE pool_id = ? AND user_sub_hash = ? ORDER BY id DESC LIMIT 1`,
        [p.id, user]
      );
    }
    pools.push(
      serializePoolSummary(p, counts, user, myMembership, {
        includeCreatorInvite: false,
        waitlistInfo: waitlistCityMap.get(p.city) || null,
      })
    );
  }

  // V5.16.0 严格按「活跃/招募在前 → needed_to_start 升序 → 总人数降序 → 杭州试点优先 → scheduled_start_at 升序」排序
  pools.sort((a, b) => {
    const tierDiff = poolStatusSortTier(a.status) - poolStatusSortTier(b.status);
    if (tierDiff !== 0) return tierDiff;
    if (a.status === "recruiting" && b.status === "recruiting") {
      if (a.needed_to_start !== b.needed_to_start) {
        return a.needed_to_start - b.needed_to_start;
      }
    }
    const totalA = a.male_count + a.female_count;
    const totalB = b.male_count + b.female_count;
    if (totalA !== totalB) return totalB - totalA;
    const hzA = a.city === "杭州" ? 0 : 1;
    const hzB = b.city === "杭州" ? 0 : 1;
    if (hzA !== hzB) return hzA - hzB;
    const startA = Date.parse(a.scheduled_start_at) || 0;
    const startB = Date.parse(b.scheduled_start_at) || 0;
    if (startA !== startB) return startA - startB;
    return String(a.pool_uid).localeCompare(String(b.pool_uid));
  });

  return respond(ctx, {
    ok: true,
    logged_in: Boolean(user),
    my_active_pool_uid: myActive?.pool_uid || "",
    stats: {
      open_pools: Number(openRow?.cnt || 0),
      active_rounds: Number(activeRoundRow?.cnt || 0),
      total_active_members: Number(activeMembersRow?.cnt || 0),
      total_exchanged_pairs: Number(exchangedRow?.cnt || 0),
    },
    pools: pools.slice(0, 80),
  });
}

/* ==================== 2.2 POST /api/pool/create ==================== */

async function handlePoolCreate(ctx, db, auth, input) {
  const nowMs = Date.now();
  await syncAllDuePools(db, nowMs);

  const existingActive = await findUserActivePool(db, auth.subHash);
  if (existingActive) {
    return errorJson(
      ctx,
      409,
      "ALREADY_IN_ACTIVE_POOL",
      "您当前已在另一个活跃相亲池中，每人同一时间仅可参与 1 个相亲池；如需新建请先退出当前池。",
      { active_pool_uid: existingActive.pool_uid }
    );
  }

  const rawCity = str(input?.city);
  const rawTitle = str(input?.title);
  const rawTheme = str(input?.theme_tag) || "真诚交友 · 同城闪约";
  const rawTopic = str(input?.icebreaker_topic) || "如果周末突然多出一天，你最想怎么度过？";

  if (!inCharRange(rawCity, 1, 20) || !inCharRange(rawTitle, 3, 48)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "城市需为 1–20 字，专场名称需为 3–48 字。");
  }
  if (!inCharRange(rawTheme, 0, 36) || !inCharRange(rawTopic, 0, 120)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "主题标签不超过 36 字，破冰话题不超过 120 字。");
  }

  const ageMin = parseIntInRange(input?.age_min, 20, 55, 22);
  const ageMax = parseIntInRange(input?.age_max, 20, 55, 38);
  const roundDurationMin = parseIntInRange(input?.round_duration_min, 5, 45, 15);
  const minPerGender = parseIntInRange(input?.min_per_gender, 2, 10, 2);

  if (ageMin === null || ageMax === null || ageMax < ageMin) {
    return errorJson(ctx, 400, "INVALID_INPUT", "建议年龄段须在 20–55 岁之间，且上限不小于下限。");
  }
  if (roundDurationMin === null) {
    return errorJson(ctx, 400, "INVALID_INPUT", "每轮时长须为 5–45 分钟的整数。");
  }
  if (minPerGender === null) {
    return errorJson(ctx, 400, "INVALID_INPUT", "保底开池人数须为每性别 2–10 人的整数。");
  }

  // V5.15.0 准入门槛与邀约口令校验
  const strictAgeGate = parseBoolFlag(input?.strict_age_gate) ? 1 : 0;
  let minEduLevel = 0;
  if (input?.min_edu_level !== undefined && input?.min_edu_level !== null && input?.min_edu_level !== "") {
    const parsedEdu = Number(input.min_edu_level);
    if (!Number.isInteger(parsedEdu) || !ALLOWED_MIN_EDU_LEVELS.has(parsedEdu)) {
      return errorJson(
        ctx,
        400,
        "INVALID_INPUT",
        "最低学历准入门槛仅支持 0（不限）、2（大专及以上）、3（本科及以上）、4（硕士及以上）、5（博士）。"
      );
    }
    minEduLevel = parsedEdu;
  }

  let gateLogic = "all";
  if (input?.gate_logic !== undefined && input?.gate_logic !== null && str(input.gate_logic) !== "") {
    const gl = str(input.gate_logic).toLowerCase();
    if (!ALLOWED_GATE_LOGICS.has(gl)) {
      return errorJson(ctx, 400, "INVALID_INPUT", "组合门槛逻辑仅支持 all（同时满足）或 any（满足其一）。");
    }
    gateLogic = gl;
  }

  const rawInviteCode = str(input?.invite_code);
  let inviteCodeNorm = "";
  let inviteCodeHash = "";
  if (rawInviteCode) {
    const invCheck = validateInviteCode(rawInviteCode);
    if (!invCheck.ok) {
      return errorJson(ctx, 400, invCheck.errorCode, invCheck.message);
    }
    inviteCodeNorm = invCheck.code;
    inviteCodeHash = await hashInviteCode(inviteCodeNorm);
    if (await isInviteCodeTakenInActivePools(db, inviteCodeHash, 0)) {
      return errorJson(
        ctx,
        409,
        "INVITE_CODE_TAKEN",
        "该邀约口令已被另一场活跃专场占用，请换一个或点击随机生成。"
      );
    }
  }
  const inviteOnlyHidden = inviteCodeHash && parseBoolFlag(input?.invite_only_hidden) ? 1 : 0;

  let scheduledMs = nowMs + 30 * 60 * 1000;
  if (input?.scheduled_start_at !== undefined && str(input.scheduled_start_at) !== "") {
    const parsedMs = Date.parse(str(input.scheduled_start_at));
    if (!Number.isFinite(parsedMs)) {
      return errorJson(ctx, 400, "INVALID_INPUT", "计划开场时间格式无效，请传入合法 ISO 时间。");
    }
    if (parsedMs < nowMs - 10 * 60 * 1000 || parsedMs > nowMs + MAX_POOL_LIFESPAN_MS) {
      return errorJson(ctx, 400, "INVALID_INPUT", "计划开场时间须在未来 72 小时以内。");
    }
    scheduledMs = parsedMs;
  }

  const policy = checkImmediateContentPolicy({
    title: rawTitle,
    body: `${rawTheme}\n${rawTopic}`,
    alias: rawCity,
  });
  if (policy.blocked) {
    return errorJson(ctx, 400, "CONTENT_POLICY_BLOCKED", policy.reason);
  }

  const cleaned = cleanFields({
    city: rawCity,
    title: rawTitle,
    theme_tag: rawTheme,
    icebreaker_topic: rawTopic,
  });
  if (!cleaned) {
    return errorJson(ctx, 400, "BLOCKED_DOMAIN", "内容含禁止引流的商业婚恋域名，已拦截创建。");
  }

  const nowIso = new Date(nowMs).toISOString();
  const scheduledIso = new Date(scheduledMs).toISOString();
  const expiresAt = new Date(nowMs + MAX_POOL_LIFESPAN_MS).toISOString();
  const poolUid = "mp_" + randomHex(10);

  const inserted = await db.get(
    `INSERT INTO match_pools(
      pool_uid, city, title, theme_tag, age_min, age_max,
      capacity_male, capacity_female, min_per_gender,
      status, current_round, round_duration_min,
      scheduled_start_at, round_started_at, round_ends_at, ended_at, expires_at,
      is_official, creator_sub_hash, icebreaker_topic,
      strict_age_gate, min_edu_level, gate_logic,
      invite_code_hash, invite_code_secret, invite_only_hidden,
      created_at, updated_at
    ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'recruiting', 0, ?, ?, '', '', '', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING *`,
    [
      poolUid,
      cleaned.city,
      cleaned.title,
      cleaned.theme_tag,
      ageMin,
      ageMax,
      CAPACITY_MALE,
      CAPACITY_FEMALE,
      minPerGender,
      roundDurationMin,
      scheduledIso,
      expiresAt,
      auth.subHash,
      cleaned.icebreaker_topic,
      strictAgeGate,
      minEduLevel,
      gateLogic,
      inviteCodeHash,
      inviteCodeNorm,
      inviteOnlyHidden,
      nowIso,
      nowIso,
    ]
  );

  // 公屏开场白附带门槛提示，严禁输出明文邀约口令
  const admissionSummary = buildAdmissionSummary(inserted);
  const gateNotes = [];
  if (admissionSummary) gateNotes.push(`准入门槛：${admissionSummary}`);
  if (inviteCodeHash) {
    gateNotes.push(inviteOnlyHidden ? "私密口令场（需凭邀约口令入池）" : "需凭邀约口令入池");
  }
  const gateSegment = gateNotes.length ? ` 本场${gateNotes.join(" · ")}。` : "";

  await postHostMessage(
    db,
    inserted.id,
    "topic",
    `新池「${cleaned.title}」已创建（10 男 10 女，满 ${minPerGender}v${minPerGender} 保底开场）。${gateSegment}本场破冰话题：${cleaned.icebreaker_topic}`,
    nowIso
  );

  return respond(
    ctx,
    {
      ok: true,
      pool: serializePoolSummary(
        inserted,
        { maleCount: 0, femaleCount: 0, leftCount: 0, matchedPairsCount: 0 },
        auth.subHash,
        null,
        { includeCreatorInvite: true }
      ),
    },
    201
  );
}

/* ==================== 2.2b POST /api/pool/resolve-invite ==================== */

async function handlePoolResolveInvite(ctx, db, user, input, getHeader) {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  await syncAllDuePools(db, nowMs);

  const normCode = normalizeInviteCode(input?.invite_code);
  if (!normCode || !INVITE_CODE_RE.test(normCode)) {
    return errorJson(
      ctx,
      400,
      "INVALID_INPUT",
      "请输入有效的邀约口令（4–16 个中文、字母、数字、- 或 _ 字符）。"
    );
  }

  const actorKey = await resolveInviteActorKey(ctx, user, getHeader);
  if (await isInviteRateLimited(db, actorKey, nowMs)) {
    return errorJson(
      ctx,
      429,
      "INVITE_RATE_LIMITED",
      "尝试邀约口令错误次数过多，请 10 分钟后再试。"
    );
  }

  const codeHash = await hashInviteCode(normCode);
  const matchedPool = await db.get(
    `SELECT * FROM match_pools
     WHERE invite_code_hash = ?
       AND status IN ('recruiting', 'round_1', 'round_2', 'round_3')
     ORDER BY
       CASE status WHEN 'recruiting' THEN 1 ELSE 2 END ASC,
       id DESC
     LIMIT 1`,
    [codeHash]
  );

  if (!matchedPool) {
    await recordInviteFailedAttempt(db, actorKey, "", nowIso);
    return errorJson(
      ctx,
      404,
      "INVITE_NOT_FOUND",
      "未找到该邀约口令对应的进行中专场，请核对口令是否输入正确或活动已结营。"
    );
  }

  const counts = await getPoolCounts(db, matchedPool.id);
  let myMembership = null;
  if (user) {
    myMembership = await db.get(
      `SELECT status, gender FROM match_pool_members WHERE pool_id = ? AND user_sub_hash = ? ORDER BY id DESC LIMIT 1`,
      [matchedPool.id, user]
    );
  }

  return respond(ctx, {
    ok: true,
    pool_uid: matchedPool.pool_uid,
    pool: serializePoolSummary(matchedPool, counts, user, myMembership, { includeCreatorInvite: false }),
    invite_verified: true,
  });
}

/* ==================== 2.2c POST /api/pool/:pool_uid/invite ==================== */

async function handlePoolInviteManage(ctx, db, auth, poolUid, input) {
  const uid = normalizeUid(poolUid);
  if (!uid) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const rawPool = await db.get("SELECT * FROM match_pools WHERE pool_uid = ?", [uid]);
  if (!rawPool) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const { pool } = await syncPoolLifecycle(db, rawPool, nowMs);

  if (!pool.creator_sub_hash || pool.creator_sub_hash !== auth.subHash) {
    return errorJson(ctx, 403, "FORBIDDEN", "仅池子发起人可管理本场邀约口令。");
  }
  if (pool.status !== "recruiting") {
    return errorJson(ctx, 409, "POOL_ALREADY_STARTED", "该相亲池已开场或已结束，无法再修改邀约口令。");
  }

  const body = input && typeof input === "object" ? input : {};
  const hasCodeField = Object.prototype.hasOwnProperty.call(body, "invite_code");
  const hasHiddenField = Object.prototype.hasOwnProperty.call(body, "invite_only_hidden");

  let nextHash = pool.invite_code_hash || "";
  let nextSecret = pool.invite_code_secret || "";
  let nextHidden = Number(pool.invite_only_hidden || 0) ? 1 : 0;

  if (hasHiddenField) {
    nextHidden = parseBoolFlag(body.invite_only_hidden) ? 1 : 0;
  }

  if (hasCodeField) {
    const rawCode = str(body.invite_code);
    if (!rawCode) {
      nextHash = "";
      nextSecret = "";
      nextHidden = 0;
    } else {
      const invCheck = validateInviteCode(rawCode);
      if (!invCheck.ok) {
        return errorJson(ctx, 400, invCheck.errorCode, invCheck.message);
      }
      const candidateHash = await hashInviteCode(invCheck.code);
      await syncAllDuePools(db, nowMs);
      if (await isInviteCodeTakenInActivePools(db, candidateHash, pool.id)) {
        return errorJson(
          ctx,
          409,
          "INVITE_CODE_TAKEN",
          "该邀约口令已被另一场活跃专场占用，请换一个或点击随机生成。"
        );
      }
      nextHash = candidateHash;
      nextSecret = invCheck.code;
    }
  }

  if (!nextHash) {
    nextHidden = 0;
  }

  const updated = await db.get(
    `UPDATE match_pools
     SET invite_code_hash = ?, invite_code_secret = ?, invite_only_hidden = ?, updated_at = ?
     WHERE id = ? AND status = 'recruiting'
     RETURNING id`,
    [nextHash, nextSecret, nextHidden, nowIso, pool.id]
  );
  if (!updated?.id) {
    return errorJson(ctx, 409, "POOL_ALREADY_STARTED", "该相亲池已开场或状态已变更，无法修改邀约口令。");
  }

  return respond(ctx, {
    ok: true,
    requires_invite: Boolean(nextHash),
    invite_only_hidden: Boolean(nextHash && nextHidden),
    creator_invite_code: nextSecret,
  });
}

/* ==================== 2.3 GET /api/pool/:pool_uid ==================== */

async function handlePoolDetail(ctx, db, user, poolUid) {
  const uid = normalizeUid(poolUid);
  if (!uid) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const rawPool = await db.get("SELECT * FROM match_pools WHERE pool_uid = ?", [uid]);
  if (!rawPool) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const nowMs = Date.now();
  const { pool } = await syncPoolLifecycle(db, rawPool, nowMs);
  await checkAndEmitRoundDeadlineSoonEvents(db, { poolId: pool.id, nowMs });
  const counts = await getPoolCounts(db, pool.id);
  const blockedSet = user ? await getBlockedSubHashSet(db, user) : new Set();

  let myMember = null;
  if (user) {
    myMember = await db.get(
      `SELECT * FROM match_pool_members WHERE pool_id = ? AND user_sub_hash = ? ORDER BY id DESC LIMIT 1`,
      [pool.id, user]
    );
  }

  const isCreator = Boolean(user && pool.creator_sub_hash === user);
  const meActive = Boolean(myMember && myMember.status === "active");
  const meMatched = Boolean(myMember && myMember.status === "matched_exited");
  const roundRemainingSec =
    ROUND_STATUSES.has(pool.status) && pool.round_ends_at
      ? Math.max(0, Math.floor((Date.parse(pool.round_ends_at) - nowMs) / 1000))
      : 0;

  const currentRound = Number(pool.current_round || 0);
  const highScoreLimit = HIGH_SCORE_LIMITS[currentRound] || 3;

  const canStart =
    Boolean(user) &&
    pool.status === "recruiting" &&
    counts.maleCount >= Number(pool.min_per_gender) &&
    counts.femaleCount >= Number(pool.min_per_gender) &&
    (isCreator ||
      (Boolean(pool.is_official) && meActive) ||
      (counts.maleCount >= Number(pool.capacity_male) && counts.femaleCount >= Number(pool.capacity_female) && meActive) ||
      (nowMs >= Date.parse(pool.scheduled_start_at) && meActive));

  let allRatedThisRound = false;
  if (ROUND_STATUSES.has(pool.status) && meActive) {
    allRatedThisRound = await isAllActiveRatedInRound(db, pool.id, currentRound, counts.maleCount, counts.femaleCount);
  }
  const canAdvance =
    Boolean(user) &&
    ROUND_STATUSES.has(pool.status) &&
    (isCreator ||
      (Boolean(pool.is_official) && meActive) ||
      (meActive && (roundRemainingSec === 0 || allRatedThisRound)));

  // 组装 me 对象（严禁暴露他人 contact_value；本人仅返回脱敏 contact_masked）
  let meObj = {
    in_pool: false,
    status: myMember?.status || "",
    my_photos: [],
    mutual_matches: [],
    exchanged_partner: null,
  };

  let candidates = [];

  if (myMember && (meActive || meMatched)) {
    const myPhotosRows = await db.query(
      `SELECT p.photo_uid, p.round_uploaded, p.caption, p.view_ttl_sec, p.ai_model, p.status, p.created_at,
              (SELECT COUNT(*) FROM match_pool_photo_views v WHERE v.photo_uid = p.photo_uid) AS viewed_count
       FROM match_pool_photos p
       WHERE p.pool_id = ? AND p.member_id = ? AND p.status = 'active'
       ORDER BY p.id ASC`,
      [pool.id, myMember.id]
    );
    const myPhotos = myPhotosRows.map((ph) => ({
      photo_uid: ph.photo_uid,
      round_uploaded: Number(ph.round_uploaded || 1),
      caption: ph.caption || "",
      view_ttl_sec: Number(ph.view_ttl_sec || DEFAULT_BURN_TTL_SEC),
      ai_model: ph.ai_model || "",
      viewed_count: Number(ph.viewed_count || 0),
      status: ph.status,
      created_at: ph.created_at,
    }));

    const highScoreUsed =
      meActive && currentRound >= 1
        ? await countHighScoreUsed(db, pool.id, currentRound, myMember.id, 0)
        : 0;

    let ratedCountThisRound = 0;
    if (meActive && currentRound >= 1) {
      const rcRow = await db.get(
        `SELECT COUNT(*) AS cnt
         FROM match_pool_ratings r
         JOIN match_pool_members tm ON tm.id = r.target_member_id
         WHERE r.pool_id = ? AND r.round_no = ? AND r.rater_member_id = ? AND tm.status = 'active'`,
        [pool.id, currentRound, myMember.id]
      );
      ratedCountThisRound = Number(rcRow?.cnt || 0);
    }

    // 双向心动待确认列表（仅 active 成员）
    const mutualMatches = [];
    const mutualByPartnerId = new Map();
    if (meActive) {
      const mRows = await db.query(
        `SELECT * FROM match_pool_matches
         WHERE pool_id = ? AND status = 'pending_confirm'
           AND (male_member_id = ? OR female_member_id = ?)
         ORDER BY (male_score + female_score) DESC, updated_at DESC`,
        [pool.id, myMember.id, myMember.id]
      );
      for (const mr of mRows) {
        const isMale = myMember.id === mr.male_member_id;
        const partnerId = isMale ? mr.female_member_id : mr.male_member_id;
        const partner = await db.get(
          `SELECT id, member_uid, user_sub_hash, gender, seat_no, alias, age, occupation, status
           FROM match_pool_members WHERE id = ? AND status = 'active'`,
          [partnerId]
        );
        if (!partner) continue;
        if (blockedSet.has(partner.user_sub_hash)) continue;
        const myScore = Number(isMale ? mr.male_score : mr.female_score);
        const partnerScore = Number(isMale ? mr.female_score : mr.male_score);
        const myDecision =
          str(isMale ? mr.male_decision : mr.female_decision) ||
          (Number(isMale ? mr.male_confirmed : mr.female_confirmed) === 1 ? "exchange" : "");
        const partnerDecision =
          str(isMale ? mr.female_decision : mr.male_decision) ||
          (Number(isMale ? mr.female_confirmed : mr.male_confirmed) === 1 ? "exchange" : "");
        const myContactRaw = isMale ? mr.male_contact_value : mr.female_contact_value;
        const item = {
          pair_uid: mr.pair_uid,
          round_no: Number(mr.round_no),
          status: mr.status,
          partner_member_uid: partner.member_uid,
          partner_seat_label: seatLabel(partner.gender, partner.seat_no),
          partner_alias: partner.alias,
          partner_age: Number(partner.age),
          partner_occupation: partner.occupation,
          my_score: myScore,
          partner_score: partnerScore,
          combined_score: myScore + partnerScore,
          i_decided: Boolean(myDecision),
          partner_decided: Boolean(partnerDecision),
          my_decision: myDecision,
          my_contact_masked: maskContactValue(myContactRaw),
          i_confirmed: myDecision === "exchange",
          partner_confirmed: partnerDecision === "exchange",
        };
        mutualMatches.push(item);
        mutualByPartnerId.set(partner.id, { pair_uid: mr.pair_uid, status: mr.status });
      }
    }

    // 已双向确认牵手退出：返回唯一匹配对象的联系方式与悄悄话
    let exchangedPartner = null;
    if (meMatched && myMember.matched_pair_uid) {
      const exMatch = await db.get(
        `SELECT * FROM match_pool_matches WHERE pool_id = ? AND pair_uid = ? AND status = 'exchanged'`,
        [pool.id, myMember.matched_pair_uid]
      );
      if (exMatch) {
        exchangedPartner = await buildExchangedPartnerPayload(db, pool.id, myMember, exMatch, nowMs);
      }
    }

    meObj = {
      in_pool: true,
      member_uid: myMember.member_uid,
      gender: myMember.gender,
      seat_no: Number(myMember.seat_no),
      seat_label: seatLabel(myMember.gender, myMember.seat_no),
      alias: myMember.alias,
      age: Number(myMember.age),
      height_cm: Number(myMember.height_cm),
      education: myMember.education,
      occupation: myMember.occupation,
      bio: myMember.bio,
      expectation: myMember.expectation || "",
      round2_answer: myMember.round2_answer || "",
      contact_type: myMember.contact_type,
      contact_masked: maskContactValue(myMember.contact_value),
      status: myMember.status,
      high_score_used: highScoreUsed,
      high_score_limit: highScoreLimit,
      rated_count_this_round: ratedCountThisRound,
      security_warn_count: Number(myMember.security_warn_count || 0),
      my_photos: myPhotos,
      mutual_matches: mutualMatches,
      exchanged_partner: exchangedPartner,
    };

    // 仅在池 active 且池未解散/结营时展示异性候选人；绝不查询或返回 contact_value / contact_type / data_base64 / user_sub_hash
    if (meActive && ACTIVE_POOL_STATUSES.has(pool.status)) {
      const oppGender = myMember.gender === "M" ? "F" : "M";
      const oppRowsRaw = await db.query(
        `SELECT id, member_uid, user_sub_hash, gender, seat_no, alias, age, height_cm, education, occupation, bio, expectation, round2_answer
         FROM match_pool_members
         WHERE pool_id = ? AND gender = ? AND status = 'active'
         ORDER BY seat_no ASC`,
        [pool.id, oppGender]
      );
      const oppRows = oppRowsRaw.filter((c) => !blockedSet.has(c.user_sub_hash));

      // 批量加载本池有效照片与本人查看记录
      const photoRows = await db.query(
        `SELECT p.photo_uid, p.member_id, p.round_uploaded, p.caption, p.view_ttl_sec, p.ai_model,
                v.viewed_at
         FROM match_pool_photos p
         LEFT JOIN match_pool_photo_views v ON v.photo_uid = p.photo_uid AND v.viewer_sub_hash = ?
         WHERE p.pool_id = ? AND p.status = 'active'
         ORDER BY p.id ASC`,
        [user, pool.id]
      );
      const photosByMemberId = new Map();
      for (const ph of photoRows) {
        if (!photosByMemberId.has(ph.member_id)) photosByMemberId.set(ph.member_id, []);
        photosByMemberId.get(ph.member_id).push({
          photo_uid: ph.photo_uid,
          round_uploaded: Number(ph.round_uploaded || 1),
          caption: ph.caption || "",
          view_ttl_sec: Number(ph.view_ttl_sec || DEFAULT_BURN_TTL_SEC),
          ai_model: ph.ai_model || "",
          already_viewed_by_me: Boolean(ph.viewed_at),
          viewed_at: ph.viewed_at || "",
        });
      }

      // 批量加载本人对各位异性的最新评分
      const myRatingRows = await db.query(
        `SELECT target_member_id, round_no, score, impression_tags_json, note
         FROM match_pool_ratings
         WHERE pool_id = ? AND rater_member_id = ?
         ORDER BY round_no DESC`,
        [pool.id, myMember.id]
      );
      const latestRatingByTarget = new Map();
      for (const rr of myRatingRows) {
        if (!latestRatingByTarget.has(rr.target_member_id)) {
          latestRatingByTarget.set(rr.target_member_id, {
            round_no: Number(rr.round_no),
            score: Number(rr.score),
            impression_tags: safeParseJsonArray(rr.impression_tags_json),
            note: rr.note || "",
          });
        }
      }

      candidates = oppRows.map((c) => {
        const mutualInfo = mutualByPartnerId.get(c.id);
        return {
          member_uid: c.member_uid,
          gender: c.gender,
          seat_no: Number(c.seat_no),
          seat_label: seatLabel(c.gender, c.seat_no),
          alias: c.alias,
          age: Number(c.age),
          height_cm: Number(c.height_cm),
          education: c.education,
          occupation: c.occupation,
          bio: c.bio,
          expectation: c.expectation || "",
          round2_answer: c.round2_answer || "",
          photos: photosByMemberId.get(c.id) || [],
          my_rating: latestRatingByTarget.get(c.id) || null,
          mutual_pair_uid: mutualInfo?.pair_uid || "",
          mutual_status: mutualInfo?.status || "",
        };
      });
    }
  }

  // 公屏消息：私密口令池对池外非池主访客隐藏全部消息；公开池在池/毕业成员看近期 100 条，池外仅看主持人公告
  const isHiddenInvitePool = Boolean(Number(pool.invite_only_hidden || 0) && pool.invite_code_hash);
  const hideMessagesFromOutsider = isHiddenInvitePool && !isCreator && !meActive && !meMatched;
  const msgRows = hideMessagesFromOutsider
    ? []
    : meActive || meMatched
      ? await db.query(
          `SELECT msg_uid, sender_sub_hash, sender_label, msg_type, body, synced_treehole_post_uid, created_at
           FROM (SELECT * FROM match_pool_messages WHERE pool_id = ? ORDER BY id DESC LIMIT 100)
           ORDER BY id ASC`,
          [pool.id]
        )
      : await db.query(
          `SELECT msg_uid, sender_sub_hash, sender_label, msg_type, body, synced_treehole_post_uid, created_at
           FROM (SELECT * FROM match_pool_messages WHERE pool_id = ? AND msg_type IN ('topic', 'system', 'match_announce') ORDER BY id DESC LIMIT 30)
           ORDER BY id ASC`,
          [pool.id]
        );

  const messages = msgRows
    .filter((m) => !(m.sender_sub_hash && blockedSet.has(m.sender_sub_hash)))
    .map((m) => {
      const isMine = Boolean(user && m.sender_sub_hash && m.sender_sub_hash === user);
      const item = {
        msg_uid: m.msg_uid,
        sender_label: m.sender_label,
        msg_type: m.msg_type,
        body: m.body,
        is_mine: isMine,
        created_at: m.created_at,
      };
      if (isMine && m.msg_type === "chat") {
        item.synced_treehole_post_uid = String(m.synced_treehole_post_uid || "");
      }
      return item;
    });

  const minEduLevel = Number(pool.min_edu_level || 0);
  const minPerGender = Math.max(2, Number(pool.min_per_gender || 2));
  const neededMale = Math.max(0, minPerGender - counts.maleCount);
  const neededFemale = Math.max(0, minPerGender - counts.femaleCount);
  const neededToStart = neededMale + neededFemale;
  const poolPayload = {
    pool_uid: pool.pool_uid,
    city: pool.city,
    title: pool.title,
    theme_tag: pool.theme_tag,
    age_min: Number(pool.age_min),
    age_max: Number(pool.age_max),
    strict_age_gate: Boolean(Number(pool.strict_age_gate || 0)),
    min_edu_level: minEduLevel,
    min_edu_label: minEduLabel(minEduLevel),
    gate_logic: pool.gate_logic === "any" ? "any" : "all",
    admission_summary: buildAdmissionSummary(pool),
    requires_invite: Boolean(pool.invite_code_hash),
    invite_only_hidden: isHiddenInvitePool,
    capacity_male: Number(pool.capacity_male),
    capacity_female: Number(pool.capacity_female),
    min_per_gender: minPerGender,
    male_count: counts.maleCount,
    female_count: counts.femaleCount,
    needed_male: neededMale,
    needed_female: neededFemale,
    needed_to_start: neededToStart,
    ready_to_start: neededToStart === 0,
    invite_share_text: buildInviteShareText(pool, counts),
    matched_pairs_count: counts.matchedPairsCount,
    left_count: counts.leftCount,
    status: pool.status,
    current_round: currentRound,
    round_duration_min: Number(pool.round_duration_min || 15),
    scheduled_start_at: pool.scheduled_start_at,
    round_started_at: pool.round_started_at || "",
    round_ends_at: pool.round_ends_at || "",
    round_remaining_sec: roundRemainingSec,
    high_score_limit: highScoreLimit,
    is_official: Boolean(pool.is_official),
    is_creator: isCreator,
    can_start: canStart,
    can_advance: canAdvance,
    icebreaker_topic: pool.icebreaker_topic || "",
    expires_at: pool.expires_at,
  };
  if (isCreator) {
    poolPayload.creator_invite_code = pool.invite_code_secret || "";
  }

  return respond(ctx, {
    ok: true,
    logged_in: Boolean(user),
    pool: poolPayload,
    me: meObj,
    candidates,
    messages,
    rules: {
      high_score_limits: { "1": 3, "2": 2, "3": 1 },
      max_photos_per_member: MAX_PHOTOS_PER_MEMBER,
      default_burn_ttl_sec: DEFAULT_BURN_TTL_SEC,
    },
  });
}

/* ==================== 2.4 POST /api/pool/:pool_uid/join ==================== */

async function handlePoolJoin(ctx, db, auth, poolUid, input, getHeader) {
  const ban = await isUserBanned(db, auth.subHash);
  if (ban.banned) {
    return errorJson(ctx, 403, "USER_BANNED", ban.reason || "您当前处于临时封禁期，暂时无法报名入池。", {
      banned_until: ban.banned_until,
    });
  }

  const uid = normalizeUid(poolUid);
  if (!uid) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const rawPool = await db.get("SELECT * FROM match_pools WHERE pool_uid = ?", [uid]);
  if (!rawPool) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const nowMs = Date.now();
  const { pool } = await syncPoolLifecycle(db, rawPool, nowMs);

  // 检查是否已在任意活跃池中（含本池）
  const activePool = await findUserActivePool(db, auth.subHash);
  if (activePool) {
    return errorJson(
      ctx,
      409,
      "ALREADY_IN_ACTIVE_POOL",
      activePool.pool_uid === pool.pool_uid
        ? "您已在本相亲池中就座，无需重复报名。"
        : "您当前已在另一个活跃相亲池中，每人同时仅可加入 1 个相亲池。",
      { active_pool_uid: activePool.pool_uid }
    );
  }

  if (pool.status !== "recruiting") {
    return errorJson(ctx, 409, "POOL_ALREADY_STARTED", "该相亲池已开场或已结束，当前无法新入池。");
  }

  const gender = str(input?.gender).toUpperCase();
  if (gender !== "M" && gender !== "F") {
    return errorJson(ctx, 400, "INVALID_INPUT", "请选择有效性别（M 男 / F 女）。");
  }

  const rawAlias = str(input?.alias);
  const age = parseIntInRange(input?.age, 20, 55, null);
  const heightCm = parseIntInRange(input?.height_cm, 140, 220, null);
  const rawEducation = str(input?.education);
  const rawOccupation = str(input?.occupation);
  const rawBio = str(input?.bio);
  const rawExpectation = str(input?.expectation);
  // V5.16.0 零联系方式报名：彻底忽略任何传入的 contact_type/contact_value，强制写入空字符串

  if (!inCharRange(rawAlias, 2, 20)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "入池昵称须为 2–20 字。");
  }
  if (age === null) {
    return errorJson(ctx, 400, "INVALID_INPUT", "年龄须为 20–55 之间的整数。");
  }
  if (heightCm === null) {
    return errorJson(ctx, 400, "INVALID_INPUT", "身高须为 140–220 cm 之间的整数。");
  }
  if (!inCharRange(rawEducation, 1, 20)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "请填写有效学历（1–20 字）。");
  }
  if (!inCharRange(rawOccupation, 1, 30)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "请填写职业/行业（1–30 字）。");
  }
  if (!inCharRange(rawBio, 10, 240)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "自我介绍须为 10–240 字。");
  }
  if (!inCharRange(rawExpectation, 0, 160)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "择偶期待不得超过 160 字。");
  }

  // 公开资料字段强制内容合规与 PII 脱敏（防未匹配前在简介中偷留微信/手机或商业婚介引流）
  const policy = checkImmediateContentPolicy({
    title: rawAlias,
    body: `${rawOccupation}\n${rawBio}\n${rawExpectation}`,
    alias: rawAlias,
  });
  if (policy.blocked) {
    return errorJson(ctx, 400, "CONTENT_POLICY_BLOCKED", policy.reason);
  }
  const cleaned = cleanFields({
    alias: rawAlias,
    education: rawEducation,
    occupation: rawOccupation,
    bio: rawBio,
    expectation: rawExpectation,
  });
  if (!cleaned) {
    return errorJson(ctx, 400, "BLOCKED_DOMAIN", "入池资料含禁止引流的商业婚恋域名，已拒绝入池。");
  }

  const nowIso = new Date(nowMs).toISOString();
  const isCreator = Boolean(pool.creator_sub_hash && auth.subHash === pool.creator_sub_hash);

  // V5.15.0 步 1：邀约口令校验（仅当池设口令且非池主本人时必填 + 10 分钟 8 次防爆破熔断）
  if (pool.invite_code_hash && !isCreator) {
    const actorKey = await resolveInviteActorKey(ctx, auth.subHash, getHeader);
    if (await isInviteRateLimited(db, actorKey, nowMs)) {
      return errorJson(
        ctx,
        429,
        "INVITE_RATE_LIMITED",
        "尝试邀约口令错误次数过多，请 10 分钟后再试。"
      );
    }
    const normInviteCode = normalizeInviteCode(input?.invite_code);
    if (!normInviteCode) {
      return errorJson(
        ctx,
        403,
        "INVITE_CODE_REQUIRED",
        "本专场需凭邀约口令报名入池，请先输入邀约口令。"
      );
    }
    const submittedHash = await hashInviteCode(normInviteCode);
    if (submittedHash !== pool.invite_code_hash) {
      await recordInviteFailedAttempt(db, actorKey, pool.pool_uid, nowIso);
      return errorJson(
        ctx,
        403,
        "INVALID_INVITE_CODE",
        "邀约口令不正确，请向发起人核对后重试。"
      );
    }
  }

  // V5.15.0 步 2：学历 / 年龄准入门槛校验（对所有入池者统一生效，保证池内成员 100% 符合公示门槛）
  const hasAgeGate = Boolean(Number(pool.strict_age_gate || 0));
  const minEduLevel = Number(pool.min_edu_level || 0);
  const hasEduGate = minEduLevel > 0;
  if (hasAgeGate || hasEduGate) {
    const ageMin = Number(pool.age_min);
    const ageMax = Number(pool.age_max);
    const ageOk = !hasAgeGate || (age >= ageMin && age <= ageMax);
    const memberEduLevel = parseEducationLevel(cleaned.education);
    const eduOk = !hasEduGate || memberEduLevel >= minEduLevel;
    const logic = pool.gate_logic === "any" && hasAgeGate && hasEduGate ? "any" : "all";
    const eduLabel = minEduLabel(minEduLevel);
    const eduDisplay = cleaned.education || rawEducation;
    const unrecognizedHint =
      memberEduLevel === 0 ? "（无法识别您填写的学历，请选择标准学历如大专/本科/硕士/博士）" : "";

    if (logic === "any") {
      if (!ageOk && !eduOk) {
        return errorJson(
          ctx,
          403,
          "ADMISSION_GATE_FAILED",
          `本池准入门槛为「限 ${ageMin}–${ageMax} 岁」或「${eduLabel}」满足其一，您当前资料（${age}岁 · ${eduDisplay}）暂不符合要求。${unrecognizedHint}`,
          { gate_failures: ["age", "education"] }
        );
      }
    } else {
      if (!ageOk && !eduOk) {
        return errorJson(
          ctx,
          403,
          "ADMISSION_GATE_FAILED",
          `本池准入门槛为「限 ${ageMin}–${ageMax} 岁」且「${eduLabel}」，您当前资料（${age}岁 · ${eduDisplay}）均暂不符合要求。${unrecognizedHint}`,
          { gate_failures: ["age", "education"] }
        );
      }
      if (!ageOk) {
        return errorJson(
          ctx,
          403,
          "AGE_GATE_FAILED",
          `本池设有年龄准入门槛（限 ${ageMin}–${ageMax} 岁），您填写的年龄（${age} 岁）暂不符合要求。`,
          { gate_failures: ["age"] }
        );
      }
      if (!eduOk) {
        return errorJson(
          ctx,
          403,
          "EDUCATION_GATE_FAILED",
          memberEduLevel === 0
            ? `本池设有学历准入门槛（限${eduLabel}），您填写的学历（${eduDisplay}）无法识别，请选择标准学历（大专/本科/硕士/博士）后重试。`
            : `本池设有学历准入门槛（限${eduLabel}），您填写的学历（${eduDisplay}）暂不符合要求。`,
          { gate_failures: ["education"] }
        );
      }
    }
  }

  const cap = gender === "M" ? Number(pool.capacity_male) : Number(pool.capacity_female);
  const memberUid = "mpm_" + randomHex(10);

  let assignedSeat = 0;
  for (let attempt = 0; attempt < 5; attempt++) {
    const occupiedRows = await db.query(
      `SELECT seat_no FROM match_pool_members
       WHERE pool_id = ? AND gender = ? AND status IN ('active', 'matched_exited')`,
      [pool.id, gender]
    );
    const occupiedSet = new Set(occupiedRows.map((r) => Number(r.seat_no)));
    let freeSeat = 0;
    for (let s = 1; s <= cap; s++) {
      if (!occupiedSet.has(s)) {
        freeSeat = s;
        break;
      }
    }
    if (!freeSeat) {
      return errorJson(
        ctx,
        409,
        "GENDER_SLOT_FULL",
        `本池${gender === "M" ? "男生" : "女生"}席位（${cap} 位）已满，请选择其他同城专场或发起新池。`
      );
    }

    try {
      await db.run(
        `INSERT INTO match_pool_members(
          member_uid, pool_id, user_sub_hash, gender, seat_no,
          alias, age, height_cm, education, occupation, bio, expectation, round2_answer,
          contact_type, contact_value, status, matched_pair_uid, security_warn_count,
          joined_at, left_at, updated_at
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, 'active', '', 0, ?, '', ?)`,
        [
          memberUid,
          pool.id,
          auth.subHash,
          gender,
          freeSeat,
          cleaned.alias,
          age,
          heightCm,
          cleaned.education,
          cleaned.occupation,
          cleaned.bio,
          cleaned.expectation,
          "",
          "",
          nowIso,
          nowIso,
        ]
      );
      assignedSeat = freeSeat;
      break;
    } catch (err) {
      const msg = String(err?.message || "");
      if (/UNIQUE|constraint/i.test(msg)) {
        // 检查是否是同一账号并发重复入池
        const dup = await findUserActivePool(db, auth.subHash);
        if (dup) {
          return errorJson(ctx, 409, "ALREADY_IN_ACTIVE_POOL", "您已在本相亲池中就座。", {
            active_pool_uid: dup.pool_uid,
          });
        }
        continue;
      }
      throw err;
    }
  }

  if (!assignedSeat) {
    return errorJson(ctx, 409, "GENDER_SLOT_FULL", "该性别席位刚刚被抢满，请选择其他专场。");
  }

  const counts = await getPoolCounts(db, pool.id);
  const label = seatLabel(gender, assignedSeat);
  await postHostMessage(
    db,
    pool.id,
    "system",
    `${label} 已入席就座（当前男 ${counts.maleCount}/${pool.capacity_male} · 女 ${counts.femaleCount}/${pool.capacity_female}）。`,
    nowIso
  );

  return respond(
    ctx,
    {
      ok: true,
      member_uid: memberUid,
      seat_no: assignedSeat,
      seat_label: label,
      member: {
        member_uid: memberUid,
        gender,
        seat_no: assignedSeat,
        seat_label: label,
        alias: cleaned.alias,
        status: "active",
      },
      male_count: counts.maleCount,
      female_count: counts.femaleCount,
    },
    201
  );
}

/* ==================== 2.5 POST /api/pool/:pool_uid/leave ==================== */

async function handlePoolLeave(ctx, db, auth, poolUid) {
  const uid = normalizeUid(poolUid);
  if (!uid) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const rawPool = await db.get("SELECT * FROM match_pools WHERE pool_uid = ?", [uid]);
  if (!rawPool) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const { pool } = await syncPoolLifecycle(db, rawPool, nowMs);

  const member = await db.get(
    `SELECT * FROM match_pool_members WHERE pool_id = ? AND user_sub_hash = ? AND status = 'active' LIMIT 1`,
    [pool.id, auth.subHash]
  );
  if (!member) {
    return errorJson(ctx, 404, "NOT_IN_POOL", "您当前不在该池活跃席位中或已退出。");
  }

  // 1) 统计并立即物理清空本人所有阅后即焚照片二进制
  const activePhotoRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM match_pool_photos WHERE pool_id = ? AND member_id = ? AND (status = 'active' OR data_base64 <> '')`,
    [pool.id, member.id]
  );
  const destroyedPhotosCount = Number(activePhotoRow?.cnt || 0);
  await db.run(
    `UPDATE match_pool_photos
     SET data_base64 = '', status = 'burned_deleted', destroyed_at = ?
     WHERE pool_id = ? AND member_id = ?`,
    [nowIso, pool.id, member.id]
  );

  // 2) 物理清空本人私密联系方式并标记 left（释放席位，绝不公屏点名羞辱）
  await db.run(
    `UPDATE match_pool_members
     SET status = 'left', contact_type = '', contact_value = '', left_at = ?, updated_at = ?
     WHERE id = ? AND status = 'active'`,
    [nowIso, nowIso, member.id]
  );

  // 3) 取消本人所有未完成的双向心动邀请，并物理置空双方临时联系方式
  await db.run(
    `UPDATE match_pool_matches
     SET status = 'cancelled',
         male_confirmed = 0,
         female_confirmed = 0,
         male_decision = '',
         female_decision = '',
         male_contact_type = '',
         male_contact_value = '',
         female_contact_type = '',
         female_contact_value = '',
         updated_at = ?
     WHERE pool_id = ? AND status = 'pending_confirm'
       AND (male_member_id = ? OR female_member_id = ?)`,
    [nowIso, pool.id, member.id, member.id]
  );

  // 4) 若处于活动轮次且人数跌破 2v2 保底要求，则自动体面结营（绝不 1v1 继续推进）
  if (ROUND_STATUSES.has(pool.status)) {
    const counts = await getPoolCounts(db, pool.id);
    const minNeed = Math.max(2, Number(pool.min_per_gender || 2));
    if (counts.maleCount < minNeed || counts.femaleCount < minNeed) {
      await finishPoolToEnded(
        db,
        pool.id,
        pool.status,
        nowMs,
        "本池在池活跃人数已低于 2v2 互选底线，池子正式结营。感谢每一位真诚参与的嘉宾！"
      );
    }
  }

  return respond(ctx, {
    ok: true,
    left: true,
    destroyed_photos_count: destroyedPhotosCount,
  });
}

/* ==================== 2.6 POST /api/pool/:pool_uid/start ==================== */

async function handlePoolStart(ctx, db, auth, poolUid) {
  const uid = normalizeUid(poolUid);
  if (!uid) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const rawPool = await db.get("SELECT * FROM match_pools WHERE pool_uid = ?", [uid]);
  if (!rawPool) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const nowMs = Date.now();
  const { pool } = await syncPoolLifecycle(db, rawPool, nowMs);

  if (pool.status !== "recruiting") {
    if (ROUND_STATUSES.has(pool.status)) {
      return errorJson(ctx, 409, "POOL_ALREADY_STARTED", "该相亲池已开场进入互选轮次。");
    }
    return errorJson(ctx, 409, "POOL_CLOSED", "该相亲池已结营或已解散，无法开场。");
  }

  const counts = await getPoolCounts(db, pool.id);
  const minNeed = Math.max(2, Number(pool.min_per_gender || 2));
  if (counts.maleCount < minNeed || counts.femaleCount < minNeed) {
    return errorJson(
      ctx,
      409,
      "NOT_ENOUGH_PARTICIPANTS",
      `当前人数不足保底开池要求（需男 ≥${minNeed}、女 ≥${minNeed}，当前男 ${counts.maleCount} · 女 ${counts.femaleCount}）。`
    );
  }

  const isCreator = pool.creator_sub_hash === auth.subHash;
  const member = await db.get(
    `SELECT id FROM match_pool_members WHERE pool_id = ? AND user_sub_hash = ? AND status = 'active' LIMIT 1`,
    [pool.id, auth.subHash]
  );
  const isActiveMember = Boolean(member?.id);
  const isFull = counts.maleCount >= Number(pool.capacity_male) && counts.femaleCount >= Number(pool.capacity_female);
  const isPastScheduled = nowMs >= Date.parse(pool.scheduled_start_at);

  const allowed =
    isCreator ||
    (Boolean(pool.is_official) && isActiveMember) ||
    (isActiveMember && (isFull || isPastScheduled));

  if (!allowed) {
    return errorJson(ctx, 403, "FORBIDDEN", "仅池子发起人（或官方池在池成员 / 满员 / 到点后在池成员）可手动开场。");
  }

  const res = await transitionToRound(db, pool, 1, nowMs);
  if (!res) {
    return errorJson(ctx, 409, "POOL_ALREADY_STARTED", "该相亲池刚刚已开场。");
  }

  return respond(ctx, {
    ok: true,
    status: res.status,
    current_round: res.current_round,
    round_started_at: res.round_started_at,
    round_ends_at: res.round_ends_at,
  });
}

/* ==================== 2.7 POST /api/pool/:pool_uid/advance ==================== */

async function handlePoolAdvance(ctx, db, auth, poolUid) {
  const uid = normalizeUid(poolUid);
  if (!uid) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const rawPool = await db.get("SELECT * FROM match_pools WHERE pool_uid = ?", [uid]);
  if (!rawPool) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const nowMs = Date.now();
  const { pool } = await syncPoolLifecycle(db, rawPool, nowMs);

  if (!ROUND_STATUSES.has(pool.status)) {
    return errorJson(ctx, 409, "POOL_NOT_IN_ROUND", "该相亲池当前不在活动互选轮次中，无法推进下一轮。");
  }

  const isCreator = pool.creator_sub_hash === auth.subHash;
  const member = await db.get(
    `SELECT id FROM match_pool_members WHERE pool_id = ? AND user_sub_hash = ? AND status = 'active' LIMIT 1`,
    [pool.id, auth.subHash]
  );
  const isActiveMember = Boolean(member?.id);
  const counts = await getPoolCounts(db, pool.id);
  const roundEnded = Boolean(pool.round_ends_at && nowMs >= Date.parse(pool.round_ends_at));
  const allRated = await isAllActiveRatedInRound(
    db,
    pool.id,
    Number(pool.current_round),
    counts.maleCount,
    counts.femaleCount
  );

  const allowed =
    isCreator ||
    (Boolean(pool.is_official) && isActiveMember) ||
    (isActiveMember && (roundEnded || allRated));

  if (!allowed) {
    return errorJson(
      ctx,
      403,
      "FORBIDDEN",
      "仅发起人、官方池在池成员，或当轮倒计时到期 / 全员完成互评后可推进下一轮。"
    );
  }

  const currentRound = Number(pool.current_round);
  const minNeed = Math.max(2, Number(pool.min_per_gender || 2));
  if (counts.maleCount < minNeed || counts.femaleCount < minNeed) {
    await finishPoolToEnded(
      db,
      pool.id,
      pool.status,
      nowMs,
      "本池在池活跃人数已低于 2v2 互选底线，活动提前体面结营！已牵手嘉宾的纪念卡将保留 24 小时供保存。"
    );
    return respond(ctx, {
      ok: true,
      status: "ended",
      current_round: currentRound,
      round_ends_at: "",
    });
  }
  if (currentRound < 3) {
    const res = await transitionToRound(db, pool, currentRound + 1, nowMs);
    if (!res) {
      return errorJson(ctx, 409, "POOL_STATE_CHANGED", "轮次状态已变更或池内人数已不足 2v2 底线，请刷新查看最新状态。");
    }
    return respond(ctx, {
      ok: true,
      status: res.status,
      current_round: res.current_round,
      round_ends_at: res.round_ends_at,
    });
  }

  const ok = await finishPoolToEnded(
    db,
    pool.id,
    pool.status,
    nowMs,
    "第 3 轮终局互选已结束，本池正式结营！已牵手嘉宾的纪念卡将保留 24 小时供保存。"
  );
  if (!ok) {
    return errorJson(ctx, 409, "POOL_STATE_CHANGED", "池子状态已变更，请刷新查看。");
  }
  return respond(ctx, {
    ok: true,
    status: "ended",
    current_round: 3,
    round_ends_at: "",
  });
}

/* ==================== 2.8 POST /api/pool/:pool_uid/profile-update ==================== */

async function handlePoolProfileUpdate(ctx, db, auth, poolUid, input) {
  const uid = normalizeUid(poolUid);
  if (!uid) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const rawPool = await db.get("SELECT * FROM match_pools WHERE pool_uid = ?", [uid]);
  if (!rawPool) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const nowMs = Date.now();
  const { pool } = await syncPoolLifecycle(db, rawPool, nowMs);
  if (!ACTIVE_POOL_STATUSES.has(pool.status)) {
    return errorJson(ctx, 409, "POOL_CLOSED", "该相亲池已结营或已解散，无法更新资料。");
  }

  const member = await db.get(
    `SELECT id FROM match_pool_members WHERE pool_id = ? AND user_sub_hash = ? AND status = 'active' LIMIT 1`,
    [pool.id, auth.subHash]
  );
  if (!member) return errorJson(ctx, 403, "FORBIDDEN", "仅本池活跃嘉宾可补充深度问答。");

  const rawAnswer = str(input?.round2_answer);
  if (!inCharRange(rawAnswer, 2, 200)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "深度三观问答须为 2–200 字。");
  }

  const policy = checkImmediateContentPolicy({ body: rawAnswer });
  if (policy.blocked) return errorJson(ctx, 400, "CONTENT_POLICY_BLOCKED", policy.reason);

  const cleaned = cleanFields({ round2_answer: rawAnswer });
  if (!cleaned) return errorJson(ctx, 400, "BLOCKED_DOMAIN", "内容含禁止引流的商业婚恋域名，已拦截保存。");

  await db.run(
    `UPDATE match_pool_members SET round2_answer = ?, updated_at = ? WHERE id = ? AND status = 'active'`,
    [cleaned.round2_answer, new Date(nowMs).toISOString(), member.id]
  );

  return respond(ctx, {
    ok: true,
    round2_answer: cleaned.round2_answer,
    pii_redacted: cleaned.redacted,
  });
}

/* ==================== 2.9 POST /api/pool/:pool_uid/photos/upload ==================== */

async function handlePoolPhotoUpload(ctx, db, auth, poolUid, input, deps) {
  const uid = normalizeUid(poolUid);
  if (!uid) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const rawPool = await db.get("SELECT * FROM match_pools WHERE pool_uid = ?", [uid]);
  if (!rawPool) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const nowMs = Date.now();
  const { pool } = await syncPoolLifecycle(db, rawPool, nowMs);
  if (!ACTIVE_POOL_STATUSES.has(pool.status)) {
    return errorJson(ctx, 409, "POOL_CLOSED", "该相亲池已结营或已解散，无法上传照片。");
  }

  const member = await db.get(
    `SELECT id, member_uid FROM match_pool_members WHERE pool_id = ? AND user_sub_hash = ? AND status = 'active' LIMIT 1`,
    [pool.id, auth.subHash]
  );
  if (!member) {
    return errorJson(ctx, 403, "FORBIDDEN", "仅本池活跃嘉宾可上传阅后即焚生活照。");
  }

  // 先检查每人每池 2 张上限，避免超限仍浪费访客 AI 视觉审核额度
  const cntRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM match_pool_photos WHERE pool_id = ? AND member_id = ? AND status = 'active'`,
    [pool.id, member.id]
  );
  if (Number(cntRow?.cnt || 0) >= MAX_PHOTOS_PER_MEMBER) {
    return errorJson(
      ctx,
      400,
      "MAX_POOL_PHOTOS_REACHED",
      `每位嘉宾在单个相亲池最多可上传 ${MAX_PHOTOS_PER_MEMBER} 张阅后即焚照片，已达上限。`
    );
  }

  const rawCaption = str(input?.caption);
  if (!inCharRange(rawCaption, 0, 40)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "照片配文不得超过 40 字。");
  }
  let cleanCaption = "";
  if (rawCaption) {
    const policy = checkImmediateContentPolicy({ body: rawCaption });
    if (policy.blocked) return errorJson(ctx, 400, "CONTENT_POLICY_BLOCKED", policy.reason);
    const cleaned = cleanFields({ caption: rawCaption });
    if (!cleaned) return errorJson(ctx, 400, "BLOCKED_DOMAIN", "照片配文含禁止引流的商业婚恋域名。");
    cleanCaption = cleaned.caption;
  }

  const rawTtl = Number(input?.view_ttl_sec);
  const viewTtlSec = Number.isFinite(rawTtl)
    ? Math.max(MIN_BURN_TTL_SEC, Math.min(MAX_BURN_TTL_SEC, Math.round(rawTtl)))
    : DEFAULT_BURN_TTL_SEC;

  // 强制走 Proof-of-Vision AI 视觉安全扫描（严禁任何绕过通道，Fail-Closed）
  const scan = await scanAndVerifyImagePayload(ctx, db, auth, input, {
    ...deps,
    sceneLabel: "同城相亲池",
  });
  if (!scan.ok) {
    return respond(ctx, scan.body, scan.status);
  }

  // 落库前再核验一次上限与成员仍处于 active，防并发双传或扫描期间退池
  const stillActive = await db.get(
    `SELECT status FROM match_pool_members WHERE id = ?`,
    [member.id]
  );
  if (stillActive?.status !== "active") {
    return errorJson(ctx, 403, "FORBIDDEN", "您已离开本池，照片已取消入池。");
  }
  const recheckRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM match_pool_photos WHERE pool_id = ? AND member_id = ? AND status = 'active'`,
    [pool.id, member.id]
  );
  if (Number(recheckRow?.cnt || 0) >= MAX_PHOTOS_PER_MEMBER) {
    return errorJson(
      ctx,
      400,
      "MAX_POOL_PHOTOS_REACHED",
      `每位嘉宾在单个相亲池最多可上传 ${MAX_PHOTOS_PER_MEMBER} 张阅后即焚照片，已达上限。`
    );
  }

  const photoUid = "mpp_" + randomHex(12);
  const roundUploaded = Math.max(1, Number(pool.current_round || 0));

  await db.run(
    `INSERT INTO match_pool_photos(
      photo_uid, pool_id, member_id, member_uid, uploader_sub_hash,
      sha256, mime_type, byte_size, width, height, data_base64,
      caption, round_uploaded, view_ttl_sec,
      ai_verified, ai_model, ai_reason, ai_scene_summary,
      status, created_at, destroyed_at
    ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'active', ?, '')`,
    [
      photoUid,
      pool.id,
      member.id,
      member.member_uid,
      auth.subHash,
      scan.sha256,
      scan.mimeType,
      scan.byteSize,
      scan.width,
      scan.height,
      scan.cleanBase64,
      cleanCaption,
      roundUploaded,
      viewTtlSec,
      scan.aiModel,
      scan.aiReason,
      scan.sceneSummary,
      scan.scannedAt,
    ]
  );

  return respond(
    ctx,
    {
      ok: true,
      photo: {
        photo_uid: photoUid,
        round_uploaded: roundUploaded,
        caption: cleanCaption,
        view_ttl_sec: viewTtlSec,
        ai_model: scan.aiModel,
        ai_reason: scan.aiReason,
        scene_summary: scan.sceneSummary,
        viewed_count: 0,
        status: "active",
        created_at: scan.scannedAt,
      },
      scan_quota: scan.scanQuota,
    },
    201
  );
}

/* ==================== 2.10 POST /api/pool/:pool_uid/photos/:photo_uid/consume ==================== */

async function handlePoolPhotoConsume(ctx, db, auth, poolUid, photoUid) {
  const pUid = normalizeUid(poolUid);
  const phUid = normalizeUid(photoUid);
  if (!pUid) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。", {}, BURN_CONSUME_HEADERS);
  if (!phUid) return errorJson(ctx, 404, "PHOTO_NOT_FOUND", "未找到该阅后即焚照片。", {}, BURN_CONSUME_HEADERS);

  const rawPool = await db.get("SELECT * FROM match_pools WHERE pool_uid = ?", [pUid]);
  if (!rawPool) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。", {}, BURN_CONSUME_HEADERS);

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const { pool } = await syncPoolLifecycle(db, rawPool, nowMs);

  if (!ACTIVE_POOL_STATUSES.has(pool.status)) {
    return errorJson(ctx, 403, "FORBIDDEN", "该相亲池已结营或解散，池内照片不可再查看。", {}, BURN_CONSUME_HEADERS);
  }

  const viewer = await db.get(
    `SELECT id, gender, seat_no, status FROM match_pool_members
     WHERE pool_id = ? AND user_sub_hash = ? AND status = 'active' LIMIT 1`,
    [pool.id, auth.subHash]
  );
  if (!viewer) {
    return errorJson(ctx, 403, "FORBIDDEN", "仅同池在池活跃成员可拆看阅后即焚照片。", {}, BURN_CONSUME_HEADERS);
  }

  const photo = await db.get(
    `SELECT photo_uid, member_id, uploader_sub_hash, mime_type, data_base64, width, height,
            caption, view_ttl_sec, ai_model, ai_verified, status
     FROM match_pool_photos
     WHERE pool_id = ? AND photo_uid = ?`,
    [pool.id, phUid]
  );
  if (!photo) {
    return errorJson(ctx, 404, "PHOTO_NOT_FOUND", "未找到该阅后即焚照片。", {}, BURN_CONSUME_HEADERS);
  }
  if (photo.ai_verified !== 1 || photo.status !== "active" || !photo.data_base64) {
    return errorJson(
      ctx,
      410,
      "PHOTO_ALREADY_BURNED",
      "该照片已销毁或随成员离池自动清除，无法查看。",
      {},
      BURN_CONSUME_HEADERS
    );
  }

  const owner = await db.get(
    `SELECT id, gender, status, user_sub_hash FROM match_pool_members WHERE id = ? AND pool_id = ?`,
    [photo.member_id, pool.id]
  );
  if (!owner || owner.status !== "active") {
    return errorJson(ctx, 403, "FORBIDDEN", "照片所属嘉宾已离池，无法继续查看。", {}, BURN_CONSUME_HEADERS);
  }
  if (owner.id === viewer.id || owner.user_sub_hash === auth.subHash) {
    return errorJson(ctx, 403, "FORBIDDEN", "不可通过阅后即焚消费接口查看本人照片。", {}, BURN_CONSUME_HEADERS);
  }
  if (owner.gender === viewer.gender) {
    return errorJson(ctx, 403, "FORBIDDEN", "阅后即焚照片仅限同池异性活跃嘉宾拆看。", {}, BURN_CONSUME_HEADERS);
  }
  // 双向拉黑拦截：必须在原子抢锁前校验，绝不消耗查看次数
  if (await isUserBlockedBetween(db, auth.subHash, owner.user_sub_hash)) {
    return errorJson(ctx, 403, "USER_BLOCKED", "双方存在屏蔽关系，无法查看对方照片。", {}, BURN_CONSUME_HEADERS);
  }

  // 单语句原子抢锁：INSERT OR IGNORE ... RETURNING photo_uid 彻底杜绝并发双开/刷新重放竞态
  const claimed = await db.get(
    `INSERT OR IGNORE INTO match_pool_photo_views(photo_uid, viewer_sub_hash, pool_id, viewed_at, client_security_event)
     VALUES(?, ?, ?, ?, '')
     RETURNING photo_uid`,
    [photo.photo_uid, auth.subHash, pool.id, nowIso]
  );
  if (!claimed?.photo_uid) {
    return errorJson(
      ctx,
      410,
      "PHOTO_ALREADY_BURNED",
      "该照片已阅后即焚，您已查看过 1 次，无法再次查看。",
      {},
      BURN_CONSUME_HEADERS
    );
  }

  const watermarkText = `寻缘雷达 · ${compactSeatTag(viewer.gender, viewer.seat_no)} · 池#${pool.pool_uid.slice(0, 10)} · ${formatBjtDateTime(nowMs)} · 阅后即焚禁止传播`;

  return respond(
    ctx,
    {
      ok: true,
      photo_uid: photo.photo_uid,
      mime_type: photo.mime_type,
      payload_b64: photo.data_base64,
      width: Number(photo.width || 0),
      height: Number(photo.height || 0),
      view_ttl_sec: Number(photo.view_ttl_sec || DEFAULT_BURN_TTL_SEC),
      caption: photo.caption || "",
      ai_model: photo.ai_model || "",
      watermark_text: watermarkText,
      burned_for_me: true,
    },
    200,
    BURN_CONSUME_HEADERS
  );
}

/* ==================== 2.11 POST /api/pool/:pool_uid/photos/:photo_uid/security-event ==================== */

async function handlePoolPhotoSecurityEvent(ctx, db, auth, poolUid, photoUid, input) {
  const pUid = normalizeUid(poolUid);
  const phUid = normalizeUid(photoUid);
  if (!pUid) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");
  if (!phUid) return errorJson(ctx, 404, "PHOTO_NOT_FOUND", "未找到该阅后即焚照片。");

  const pool = await db.get("SELECT id FROM match_pools WHERE pool_uid = ?", [pUid]);
  if (!pool) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const member = await db.get(
    `SELECT id, security_warn_count FROM match_pool_members
     WHERE pool_id = ? AND user_sub_hash = ? AND status IN ('active', 'matched_exited')
     ORDER BY id DESC LIMIT 1`,
    [pool.id, auth.subHash]
  );
  if (!member) return errorJson(ctx, 403, "FORBIDDEN", "仅本池成员可上报安全事件。");

  const eventType = str(input?.event_type).toLowerCase();
  if (!ALLOWED_SECURITY_EVENTS.has(eventType)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "无效的安全事件类型。");
  }

  const nowIso = new Date().toISOString();
  await db.run(
    `UPDATE match_pool_photo_views
     SET client_security_event = CASE
       WHEN client_security_event = '' THEN ?
       ELSE substr(client_security_event || ',' || ?, 1, 200)
     END
     WHERE photo_uid = ? AND viewer_sub_hash = ? AND pool_id = ?`,
    [eventType, eventType, phUid, auth.subHash, pool.id]
  );

  const updated = await db.get(
    `UPDATE match_pool_members
     SET security_warn_count = security_warn_count + 1, updated_at = ?
     WHERE id = ?
     RETURNING security_warn_count`,
    [nowIso, member.id]
  );

  const warnCount = Number(updated?.security_warn_count || Number(member.security_warn_count || 0) + 1);
  return respond(ctx, {
    ok: true,
    security_warn_count: warnCount,
    warning_message: "系统已检测到疑似切屏/截屏/保存行为，画布已立即熔断焚毁并计入安全审计记录，请尊重对方隐私。",
  });
}

/* ==================== 2.12 POST /api/pool/:pool_uid/rate ==================== */

async function handlePoolRate(ctx, db, auth, poolUid, input) {
  const uid = normalizeUid(poolUid);
  if (!uid) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const rawPool = await db.get("SELECT * FROM match_pools WHERE pool_uid = ?", [uid]);
  if (!rawPool) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const { pool } = await syncPoolLifecycle(db, rawPool, nowMs);

  if (!ROUND_STATUSES.has(pool.status)) {
    return errorJson(ctx, 409, "POOL_NOT_IN_ROUND", "仅在活动互选轮次（第 1–3 轮）内可进行打分。");
  }

  const rater = await db.get(
    `SELECT * FROM match_pool_members WHERE pool_id = ? AND user_sub_hash = ? AND status = 'active' LIMIT 1`,
    [pool.id, auth.subHash]
  );
  if (!rater) {
    return errorJson(ctx, 403, "FORBIDDEN", "您当前不在本池活跃席位中，无法打分。");
  }

  const targetUid = normalizeUid(input?.target_member_uid);
  if (!targetUid) return errorJson(ctx, 400, "INVALID_INPUT", "请指定有效的评分对象。");

  const target = await db.get(
    `SELECT * FROM match_pool_members WHERE pool_id = ? AND member_uid = ? LIMIT 1`,
    [pool.id, targetUid]
  );
  if (!target) return errorJson(ctx, 404, "TARGET_NOT_FOUND", "未找到该嘉宾。");
  if (target.status !== "active") {
    return errorJson(ctx, 409, "TARGET_UNAVAILABLE", "该嘉宾已牵手退池或已离开本池，无法继续打分。");
  }
  if (target.id === rater.id || target.gender === rater.gender) {
    return errorJson(ctx, 400, "INVALID_TARGET", "仅可对同池在池异性嘉宾打分。");
  }
  if (await isUserBlockedBetween(db, rater.user_sub_hash, target.user_sub_hash)) {
    return errorJson(ctx, 403, "USER_BLOCKED", "双方存在屏蔽关系，无法对对方评分。");
  }

  const score = parseIntInRange(input?.score, 1, 5, null);
  if (score === null) {
    return errorJson(ctx, 400, "INVALID_SCORE", "评分须为 1–5 之间的整数。");
  }

  // 校验正向印象标签（最多 3 枚）
  const rawTags = Array.isArray(input?.impression_tags) ? input.impression_tags : [];
  if (rawTags.length > 3) {
    return errorJson(ctx, 400, "INVALID_INPUT", "正向印象标签最多选择 3 枚。");
  }
  const cleanTags = [];
  for (const t of rawTags) {
    const s = str(String(t || ""));
    if (!s) continue;
    if (!inCharRange(s, 1, 16)) {
      return errorJson(ctx, 400, "INVALID_INPUT", "单枚印象标签不得超过 16 字。");
    }
    const p = checkImmediateContentPolicy({ body: s });
    if (p.blocked) return errorJson(ctx, 400, "CONTENT_POLICY_BLOCKED", p.reason);
    const cf = cleanFields({ tag: s });
    if (!cf) return errorJson(ctx, 400, "BLOCKED_DOMAIN", "标签含禁止引流的商业婚恋域名。");
    if (!cleanTags.includes(cf.tag)) cleanTags.push(cf.tag);
  }

  // 校验悄悄话（<=60字，仅双向牵手后对方可见）
  const rawNote = str(input?.note);
  if (!inCharRange(rawNote, 0, 60)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "悄悄话不得超过 60 字。");
  }
  let cleanNote = "";
  if (rawNote) {
    const p = checkImmediateContentPolicy({ body: rawNote });
    if (p.blocked) return errorJson(ctx, 400, "CONTENT_POLICY_BLOCKED", p.reason);
    const cf = cleanFields({ note: rawNote });
    if (!cf) return errorJson(ctx, 400, "BLOCKED_DOMAIN", "悄悄话含禁止引流的商业婚恋域名。");
    cleanNote = cf.note;
  }

  const currentRound = Number(pool.current_round);
  const highLimit = HIGH_SCORE_LIMITS[currentRound] || 1;

  // 反海王硬限制：本轮对除当前目标外的在池异性已给 >=4 分的数量
  if (score >= 4) {
    const usedOther = await countHighScoreUsed(db, pool.id, currentRound, rater.id, target.id);
    if (usedOther >= highLimit) {
      return errorJson(
        ctx,
        400,
        "HIGH_SCORE_LIMIT_REACHED",
        `第 ${currentRound} 轮最多只能给 ${highLimit} 位异性打 4–5 分心动分；您可将之前某位调低至 3 分及以下来腾出名额。`,
        { high_score_used: usedOther, high_score_limit: highLimit }
      );
    }
  }

  await db.run(
    `INSERT INTO match_pool_ratings(
      pool_id, round_no, rater_member_id, target_member_id,
      score, impression_tags_json, note, created_at, updated_at
    ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(pool_id, round_no, rater_member_id, target_member_id)
    DO UPDATE SET
      score = excluded.score,
      impression_tags_json = excluded.impression_tags_json,
      note = excluded.note,
      updated_at = excluded.updated_at`,
    [
      pool.id,
      currentRound,
      rater.id,
      target.id,
      score,
      JSON.stringify(cleanTags),
      cleanNote,
      nowIso,
      nowIso,
    ]
  );

  // 检查对方最新一轮有效评分是否 >= 4，同步维护 match_pool_matches
  const partnerLatest = await db.get(
    `SELECT score, round_no FROM match_pool_ratings
     WHERE pool_id = ? AND rater_member_id = ? AND target_member_id = ?
     ORDER BY round_no DESC LIMIT 1`,
    [pool.id, target.id, rater.id]
  );
  const partnerScore = Number(partnerLatest?.score || 0);
  const maleId = rater.gender === "M" ? rater.id : target.id;
  const femaleId = rater.gender === "F" ? rater.id : target.id;
  const existingMatch = await db.get(
    `SELECT * FROM match_pool_matches WHERE pool_id = ? AND male_member_id = ? AND female_member_id = ?`,
    [pool.id, maleId, femaleId]
  );

  let mutualTriggered = false;
  let newlyPendingPair = false;
  let pairUid = "";

  if (score >= 4 && partnerScore >= 4) {
    const maleScore = rater.gender === "M" ? score : partnerScore;
    const femaleScore = rater.gender === "F" ? score : partnerScore;

    if (!existingMatch) {
      pairUid = "mpx_" + randomHex(12);
      const inserted = await db.get(
        `INSERT OR IGNORE INTO match_pool_matches(
          pair_uid, pool_id, round_no, male_member_id, female_member_id,
          male_score, female_score, male_confirmed, female_confirmed,
          male_decision, female_decision,
          male_contact_type, male_contact_value, female_contact_type, female_contact_value,
          male_decided_at, female_decided_at,
          status, exchanged_at, created_at, updated_at
        ) VALUES(?, ?, ?, ?, ?, ?, ?, 0, 0, '', '', '', '', '', '', '', '', 'pending_confirm', '', ?, ?)
        RETURNING pair_uid`,
        [pairUid, pool.id, currentRound, maleId, femaleId, maleScore, femaleScore, nowIso, nowIso]
      );
      if (inserted?.pair_uid) {
        pairUid = inserted.pair_uid;
        mutualTriggered = true;
        newlyPendingPair = true;
      } else {
        const refetched = await db.get(
          `SELECT pair_uid, status FROM match_pool_matches WHERE pool_id = ? AND male_member_id = ? AND female_member_id = ?`,
          [pool.id, maleId, femaleId]
        );
        if (refetched?.status === "pending_confirm") {
          pairUid = refetched.pair_uid;
          mutualTriggered = true;
        }
      }
    } else if (existingMatch.status === "pending_confirm") {
      await db.run(
        `UPDATE match_pool_matches
         SET round_no = ?, male_score = ?, female_score = ?, updated_at = ?
         WHERE id = ? AND status = 'pending_confirm'`,
        [currentRound, maleScore, femaleScore, nowIso, existingMatch.id]
      );
      pairUid = existingMatch.pair_uid;
      mutualTriggered = true;
    } else if (existingMatch.status === "cancelled") {
      await db.run(
        `UPDATE match_pool_matches
         SET status = 'pending_confirm', round_no = ?, male_score = ?, female_score = ?,
             male_confirmed = 0, female_confirmed = 0,
             male_decision = '', female_decision = '',
             male_contact_type = '', male_contact_value = '',
             female_contact_type = '', female_contact_value = '',
             male_decided_at = '', female_decided_at = '',
             updated_at = ?
         WHERE id = ? AND status = 'cancelled'`,
        [currentRound, maleScore, femaleScore, nowIso, existingMatch.id]
      );
      pairUid = existingMatch.pair_uid;
      mutualTriggered = true;
      newlyPendingPair = true;
    }
  } else if (score < 4 && existingMatch && existingMatch.status === "pending_confirm") {
    // 改低至 <4 分时撤销尚未交换的双向待确认邀请并物理置空临时联系方式
    await db.run(
      `UPDATE match_pool_matches
       SET status = 'cancelled',
           male_confirmed = 0,
           female_confirmed = 0,
           male_decision = '',
           female_decision = '',
           male_contact_type = '',
           male_contact_value = '',
           female_contact_type = '',
           female_contact_value = '',
           updated_at = ?
       WHERE id = ? AND status = 'pending_confirm'`,
      [nowIso, existingMatch.id]
    );
  }

  // 双向心动生成 pending_confirm 时同步写入 100% 脱敏站内/推送事件
  if (newlyPendingPair && pairUid) {
    await emitUserEvent(db, {
      userSubHash: rater.user_sub_hash,
      eventType: "mutual_match_pending",
      targetType: "match_pair",
      targetUid: pairUid,
      dedup: true,
      nowIso,
    });
    await emitUserEvent(db, {
      userSubHash: target.user_sub_hash,
      eventType: "mutual_match_pending",
      targetType: "match_pair",
      targetUid: pairUid,
      dedup: true,
      nowIso,
    });
  }

  const highScoreUsed = await countHighScoreUsed(db, pool.id, currentRound, rater.id, 0);

  return respond(ctx, {
    ok: true,
    rating: {
      round_no: currentRound,
      target_member_uid: target.member_uid,
      score,
      impression_tags: cleanTags,
      note: cleanNote,
    },
    high_score_used: highScoreUsed,
    high_score_limit: highLimit,
    mutual_triggered: mutualTriggered,
    pair_uid: pairUid,
  });
}

/* ==================== 2.13 POST /api/pool/:pool_uid/matches/:pair_uid/confirm ==================== */

async function handlePoolMatchConfirm(ctx, db, auth, poolUid, pairUid, input) {
  const pUid = normalizeUid(poolUid);
  const mUid = normalizeUid(pairUid);
  if (!pUid) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");
  if (!mUid) return errorJson(ctx, 404, "MATCH_NOT_FOUND", "未找到该双向心动记录。");

  const rawPool = await db.get("SELECT * FROM match_pools WHERE pool_uid = ?", [pUid]);
  if (!rawPool) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const { pool } = await syncPoolLifecycle(db, rawPool, nowMs);

  const matchRow = await db.get(
    `SELECT * FROM match_pool_matches WHERE pool_id = ? AND pair_uid = ?`,
    [pool.id, mUid]
  );
  if (!matchRow) return errorJson(ctx, 404, "MATCH_NOT_FOUND", "未找到该双向心动记录。");

  const callerMember = await db.get(
    `SELECT * FROM match_pool_members
     WHERE pool_id = ? AND user_sub_hash = ? AND id IN (?, ?)
     LIMIT 1`,
    [pool.id, auth.subHash, matchRow.male_member_id, matchRow.female_member_id]
  );
  if (!callerMember) {
    return errorJson(ctx, 403, "FORBIDDEN", "您不是该双向心动通道的当事方。");
  }

  const maleMember = await db.get(
    `SELECT id, user_sub_hash, status FROM match_pool_members WHERE id = ?`,
    [matchRow.male_member_id]
  );
  const femaleMember = await db.get(
    `SELECT id, user_sub_hash, status FROM match_pool_members WHERE id = ?`,
    [matchRow.female_member_id]
  );

  // 1) 双向拉黑拦截：存在 user_blocks 记录时立即取消未交换匹配并物理置空双方临时联系方式
  if (
    maleMember?.user_sub_hash &&
    femaleMember?.user_sub_hash &&
    (await isUserBlockedBetween(db, maleMember.user_sub_hash, femaleMember.user_sub_hash))
  ) {
    if (matchRow.status === "pending_confirm") {
      await db.run(
        `UPDATE match_pool_matches
         SET status = 'cancelled',
             male_confirmed = 0,
             female_confirmed = 0,
             male_decision = '',
             female_decision = '',
             male_contact_type = '',
             male_contact_value = '',
             female_contact_type = '',
             female_contact_value = '',
             updated_at = ?
         WHERE id = ? AND status = 'pending_confirm'`,
        [nowIso, matchRow.id]
      );
    }
    return errorJson(ctx, 403, "USER_BLOCKED", "双方存在屏蔽关系，无法继续交换联系方式。");
  }

  // 解析 decision（兼容旧字段 action: confirm -> exchange, decline -> decline）
  const rawDecision = str(input?.decision).toLowerCase();
  const rawAction = str(input?.action).toLowerCase();
  let decision = "";
  if (rawDecision) {
    decision = rawDecision;
  } else if (rawAction === "confirm" || rawAction === "exchange") {
    decision = "exchange";
  } else if (rawAction === "decline") {
    decision = "decline";
  }
  if (!ALLOWED_MATCH_DECISIONS.has(decision)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "无效决策，decision 仅支持 exchange 或 decline。");
  }

  // 若该对已达成 exchanged：先校验 24h 过期与拉黑/已擦除，仅在有效期内幂等返回对方联系方式纪念卡
  if (matchRow.status === "exchanged") {
    if (isExchangedContactExpired(matchRow.exchanged_at, nowMs)) {
      await purgeSingleExpiredMatchContact(db, matchRow, nowIso);
      return errorJson(ctx, 410, "CONTACT_EXPIRED", "该联系方式纪念卡已满 24 小时并已自动物理销毁。");
    }
    const partner = await buildExchangedPartnerPayload(db, pool.id, callerMember, matchRow, nowMs);
    if (!partner) {
      return errorJson(ctx, 410, "CONTACT_EXPIRED", "该联系方式已过期或因安全屏蔽不可查看。");
    }
    return respond(ctx, { ok: true, status: "exchanged", partner });
  }

  if (matchRow.status !== "pending_confirm") {
    return errorJson(ctx, 409, "PARTNER_UNAVAILABLE", "该双向心动邀请已失效或已被其他牵手替代。");
  }

  if (maleMember?.status !== "active" || femaleMember?.status !== "active") {
    await db.run(
      `UPDATE match_pool_matches
       SET status = 'cancelled',
           male_confirmed = 0,
           female_confirmed = 0,
           male_decision = '',
           female_decision = '',
           male_contact_type = '',
           male_contact_value = '',
           female_contact_type = '',
           female_contact_value = '',
           updated_at = ?
       WHERE id = ? AND status = 'pending_confirm'`,
      [nowIso, matchRow.id]
    );
    return errorJson(ctx, 409, "PARTNER_UNAVAILABLE", "对方已牵手退池或已离开本池，无法继续确认。");
  }

  const isMale = callerMember.id === matchRow.male_member_id ? 1 : 0;

  // 2) 任一方选择 decline：原子取消并立即物理置空双方临时联系方式
  if (decision === "decline") {
    await db.run(
      `UPDATE match_pool_matches
       SET status = 'cancelled',
           male_confirmed = 0,
           female_confirmed = 0,
           male_decision = CASE WHEN ? = 1 THEN 'decline' ELSE male_decision END,
           female_decision = CASE WHEN ? = 0 THEN 'decline' ELSE female_decision END,
           male_decided_at = CASE WHEN ? = 1 THEN ? ELSE male_decided_at END,
           female_decided_at = CASE WHEN ? = 0 THEN ? ELSE female_decided_at END,
           male_contact_type = '',
           male_contact_value = '',
           female_contact_type = '',
           female_contact_value = '',
           updated_at = ?
       WHERE id = ? AND status = 'pending_confirm'`,
      [isMale, isMale, isMale, nowIso, isMale, nowIso, nowIso, matchRow.id]
    );
    return respond(ctx, { ok: true, status: "cancelled" });
  }

  // 3) decision === "exchange"：强校验本次独立提交的联系方式，严禁透出对方未完成交换的联系方式
  const contactType = str(input?.contact_type).toLowerCase();
  const contactValue = str(input?.contact_value).replace(/[\r\n\t]/g, "");
  if (!ALLOWED_CONTACT_TYPES.has(contactType)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "联系方式类型须为 wechat / phone / qq / other。");
  }
  if (!inCharRange(contactValue, 3, 64)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "联系方式须为 3–64 个字符，仅双方均同意交换后才互相解锁。");
  }

  const confirmedRow = await db.get(
    `UPDATE match_pool_matches
     SET male_confirmed = CASE WHEN ? = 1 THEN 1 ELSE male_confirmed END,
         female_confirmed = CASE WHEN ? = 0 THEN 1 ELSE female_confirmed END,
         male_decision = CASE WHEN ? = 1 THEN 'exchange' ELSE male_decision END,
         female_decision = CASE WHEN ? = 0 THEN 'exchange' ELSE female_decision END,
         male_contact_type = CASE WHEN ? = 1 THEN ? ELSE male_contact_type END,
         male_contact_value = CASE WHEN ? = 1 THEN ? ELSE male_contact_value END,
         female_contact_type = CASE WHEN ? = 0 THEN ? ELSE female_contact_type END,
         female_contact_value = CASE WHEN ? = 0 THEN ? ELSE female_contact_value END,
         male_decided_at = CASE WHEN ? = 1 THEN ? ELSE male_decided_at END,
         female_decided_at = CASE WHEN ? = 0 THEN ? ELSE female_decided_at END,
         updated_at = ?
     WHERE id = ? AND status = 'pending_confirm'
     RETURNING male_confirmed, female_confirmed, male_decision, female_decision,
               male_contact_type, male_contact_value, female_contact_type, female_contact_value, status`,
    [
      isMale,
      isMale,
      isMale,
      isMale,
      isMale,
      contactType,
      isMale,
      contactValue,
      isMale,
      contactType,
      isMale,
      contactValue,
      isMale,
      nowIso,
      isMale,
      nowIso,
      nowIso,
      matchRow.id,
    ]
  );
  if (!confirmedRow) {
    return errorJson(ctx, 409, "PARTNER_UNAVAILABLE", "该双向心动邀请状态已变化，请刷新查看。");
  }

  const bothExchanged =
    confirmedRow.male_decision === "exchange" &&
    confirmedRow.female_decision === "exchange" &&
    Boolean(str(confirmedRow.male_contact_value)) &&
    Boolean(str(confirmedRow.female_contact_value));

  if (!bothExchanged) {
    return respond(ctx, {
      ok: true,
      status: "waiting_partner",
      my_decision: "exchange",
      my_contact_masked: maskContactValue(contactValue),
      message: "您已授权交换联系方式，待对方确认并填写联系方式后将立即双向解锁。",
    });
  }

  // 4) 双方均已授权交换：结合部分唯一索引 + NOT EXISTS + 成员 active 校验，单语句原子锁定 exchanged，彻底杜绝并发一人多配
  let locked = null;
  try {
    locked = await db.get(
      `UPDATE match_pool_matches
       SET status = 'exchanged', exchanged_at = ?, updated_at = ?
       WHERE id = ? AND status = 'pending_confirm'
         AND male_decision = 'exchange' AND female_decision = 'exchange'
         AND male_contact_value <> '' AND female_contact_value <> ''
         AND (SELECT status FROM match_pool_members WHERE id = ?) = 'active'
         AND (SELECT status FROM match_pool_members WHERE id = ?) = 'active'
         AND NOT EXISTS (
           SELECT 1 FROM match_pool_matches ex
           WHERE ex.pool_id = match_pool_matches.pool_id
             AND ex.status = 'exchanged'
             AND ex.id <> match_pool_matches.id
             AND (ex.male_member_id = match_pool_matches.male_member_id OR ex.female_member_id = match_pool_matches.female_member_id)
         )
       RETURNING *`,
      [nowIso, nowIso, matchRow.id, matchRow.male_member_id, matchRow.female_member_id]
    );
  } catch (err) {
    if (/UNIQUE|constraint/i.test(String(err?.message || ""))) {
      await db.run(
        `UPDATE match_pool_matches
         SET status = 'superseded',
             male_confirmed = 0,
             female_confirmed = 0,
             male_decision = '',
             female_decision = '',
             male_contact_type = '',
             male_contact_value = '',
             female_contact_type = '',
             female_contact_value = '',
             updated_at = ?
         WHERE id = ? AND status = 'pending_confirm'`,
        [nowIso, matchRow.id]
      );
      return errorJson(ctx, 409, "PARTNER_UNAVAILABLE", "对方刚刚已与其他有缘人牵手退池或离开本池。");
    }
    throw err;
  }

  if (!locked?.id) {
    const reread = await db.get("SELECT * FROM match_pool_matches WHERE id = ?", [matchRow.id]);
    if (reread?.status === "exchanged") {
      if (isExchangedContactExpired(reread.exchanged_at, nowMs)) {
        await purgeSingleExpiredMatchContact(db, reread, nowIso);
        return errorJson(ctx, 410, "CONTACT_EXPIRED", "该联系方式纪念卡已满 24 小时并已自动物理销毁。");
      }
      const partner = await buildExchangedPartnerPayload(db, pool.id, callerMember, reread, nowMs);
      if (!partner) {
        return errorJson(ctx, 403, "USER_BLOCKED", "双方存在屏蔽关系或联系方式已销毁，无法查看。");
      }
      return respond(ctx, { ok: true, status: "exchanged", partner });
    }
    await db.run(
      `UPDATE match_pool_matches
       SET status = 'superseded',
           male_confirmed = 0,
           female_confirmed = 0,
           male_decision = '',
           female_decision = '',
           male_contact_type = '',
           male_contact_value = '',
           female_contact_type = '',
           female_contact_value = '',
           updated_at = ?
       WHERE id = ? AND status = 'pending_confirm'`,
      [nowIso, matchRow.id]
    );
    return errorJson(ctx, 409, "PARTNER_UNAVAILABLE", "对方刚刚已与其他有缘人牵手退池或离开本池。");
  }

  // 1) 双方状态立即置为 matched_exited（毕业退池）
  await db.run(
    `UPDATE match_pool_members
     SET status = 'matched_exited', matched_pair_uid = ?, left_at = ?, updated_at = ?
     WHERE id IN (?, ?) AND status = 'active'`,
    [locked.pair_uid, nowIso, nowIso, locked.male_member_id, locked.female_member_id]
  );

  // 2) 作废两人其余未确认的 pending_confirm 为 superseded，并物理清空其临时联系方式
  await db.run(
    `UPDATE match_pool_matches
     SET status = 'superseded',
         male_confirmed = 0,
         female_confirmed = 0,
         male_decision = '',
         female_decision = '',
         male_contact_type = '',
         male_contact_value = '',
         female_contact_type = '',
         female_contact_value = '',
         updated_at = ?
     WHERE pool_id = ? AND id <> ? AND status = 'pending_confirm'
       AND (male_member_id IN (?, ?) OR female_member_id IN (?, ?))`,
    [
      nowIso,
      pool.id,
      locked.id,
      locked.male_member_id,
      locked.female_member_id,
      locked.male_member_id,
      locked.female_member_id,
    ]
  );

  // 3) 立即物理销毁两人在本池的阅后即焚照片二进制
  await db.run(
    `UPDATE match_pool_photos
     SET data_base64 = '', status = 'burned_deleted', destroyed_at = ?
     WHERE pool_id = ? AND member_id IN (?, ?)`,
    [nowIso, pool.id, locked.male_member_id, locked.female_member_id]
  );

  // 4) 公屏发脱敏贺报（严禁泄露昵称、座号、微信号）
  await postHostMessage(
    db,
    pool.id,
    "match_announce",
    "喜报！本池刚刚有一对有缘人双向心动并成功互换联系方式，已甜蜜退池毕业～祝在池各位也能遇见合拍的 TA！",
    nowIso
  );

  // 5) 若池内剩余人数跌破 2v2 底线且在活动轮次，自动置池为 ended（绝不 1v1 推进下一轮）
  if (ROUND_STATUSES.has(pool.status)) {
    const counts = await getPoolCounts(db, pool.id);
    const minNeed = Math.max(2, Number(pool.min_per_gender || 2));
    if (counts.maleCount < minNeed || counts.femaleCount < minNeed) {
      await finishPoolToEnded(
        db,
        pool.id,
        pool.status,
        nowMs,
        "本池在池活跃人数已低于 2v2 互选底线，活动提前圆满结营！已牵手嘉宾的纪念卡保留 24 小时供保存。"
      );
    }
  }

  const partner = await buildExchangedPartnerPayload(db, pool.id, callerMember, locked, nowMs);
  return respond(ctx, {
    ok: true,
    status: "exchanged",
    partner,
  });
}

/* ==================== 2.14 POST /api/pool/:pool_uid/messages ==================== */

async function handlePoolMessagePost(ctx, db, auth, poolUid, input) {
  const uid = normalizeUid(poolUid);
  if (!uid) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const rawPool = await db.get("SELECT * FROM match_pools WHERE pool_uid = ?", [uid]);
  if (!rawPool) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const { pool } = await syncPoolLifecycle(db, rawPool, nowMs);

  if (!ACTIVE_POOL_STATUSES.has(pool.status)) {
    return errorJson(ctx, 409, "POOL_CLOSED", "该相亲池已结营或已解散，无法再发送公屏消息。");
  }

  const member = await db.get(
    `SELECT id, gender, seat_no, alias FROM match_pool_members
     WHERE pool_id = ? AND user_sub_hash = ? AND status = 'active' LIMIT 1`,
    [pool.id, auth.subHash]
  );
  if (!member) {
    return errorJson(ctx, 403, "FORBIDDEN", "仅本池活跃嘉宾可在公屏发言。");
  }

  // 同用户 3 秒频控
  const lastMsg = await db.get(
    `SELECT created_at FROM match_pool_messages
     WHERE pool_id = ? AND sender_sub_hash = ?
     ORDER BY id DESC LIMIT 1`,
    [pool.id, auth.subHash]
  );
  if (lastMsg?.created_at) {
    const delta = nowMs - Date.parse(lastMsg.created_at);
    if (Number.isFinite(delta) && delta < CHAT_RATE_LIMIT_MS) {
      return errorJson(ctx, 429, "RATE_LIMITED", "发言太快啦，请间隔 3 秒后再发送公屏消息。");
    }
  }

  const rawBody = str(input?.body);
  if (!inCharRange(rawBody, 2, 240)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "公屏消息须为 2–240 字。");
  }

  const policy = checkImmediateContentPolicy({ body: rawBody });
  if (policy.blocked) return errorJson(ctx, 400, "CONTENT_POLICY_BLOCKED", policy.reason);

  const cleaned = cleanFields({ body: rawBody });
  if (!cleaned) {
    return errorJson(ctx, 400, "BLOCKED_DOMAIN", "消息含禁止引流的商业婚恋域名，已拦截发送。");
  }

  const msgUid = "msg_" + randomHex(10);
  const senderLabel = `${seatLabel(member.gender, member.seat_no)} · ${member.alias}`;

  await db.run(
    `INSERT INTO match_pool_messages(
      msg_uid, pool_id, sender_sub_hash, sender_label, msg_type, body, pii_redacted, created_at
    ) VALUES(?, ?, ?, ?, 'chat', ?, ?, ?)`,
    [msgUid, pool.id, auth.subHash, senderLabel, cleaned.body, cleaned.redacted, nowIso]
  );

  return respond(
    ctx,
    {
      ok: true,
      message: {
        msg_uid: msgUid,
        sender_label: senderLabel,
        msg_type: "chat",
        body: cleaned.body,
        is_mine: true,
        synced_treehole_post_uid: "",
        created_at: nowIso,
      },
      pii_redacted: cleaned.redacted,
    },
    201
  );
}

/* ==================== 2.14b POST /api/pool/:pool_uid/messages/:msg_uid/sync-treehole ==================== */

const TREEHOLE_SYNC_CATEGORIES = new Set(["rant", "help", "avoid", "goodnews"]);
const TREEHOLE_DAILY_POST_LIMIT = 30;

function normalizeSyncCategory(raw) {
  const s = str(raw).toLowerCase();
  if (!s) return "rant";
  if (s === "pitfall" || s === "avoid" || s === "避坑") return "avoid";
  if (s === "吐槽") return "rant";
  if (s === "求助") return "help";
  if (s === "自荐") return "intro";
  if (s === "报喜") return "goodnews";
  return s;
}

function escapeRegExpLiteral(s) {
  return String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildFlexibleLiteralRe(term) {
  const norm = str(term).replace(/\p{Cf}+/gu, "").normalize("NFKC");
  if (!norm) return null;
  const parts = Array.from(norm).map((ch) => escapeRegExpLiteral(ch));
  return new RegExp(parts.join("[\\p{Cf}\\s]*"), "giu");
}

function desensitizePoolTextForTreehole(rawText, pool, memberAliases = []) {
  let text = str(rawText).replace(/\p{Cf}+/gu, "").normalize("NFKC");
  if (!text) return "";

  // 1) H5：剥离全角/半角/阿拉伯数字/中文数字座号变体（含前后倒序，如 男1号 / 1号男 / 女二号 / 三号女）
  const seatNumPart = "(?:\\d{1,3}|[零〇一二三四五六七八九十两壹贰叁肆伍陆柒捌玖拾]{1,3})";
  const seatGenderPart = "(?:男嘉宾|女嘉宾|男生|女生|男|女)";
  text = text.replace(
    new RegExp(`${seatGenderPart}\\s*(?:第\\s*)?${seatNumPart}\\s*号(?:嘉宾)?`, "g"),
    "一位嘉宾"
  );
  text = text.replace(
    new RegExp(`(?:第\\s*)?${seatNumPart}\\s*号\\s*${seatGenderPart}`, "g"),
    "一位嘉宾"
  );

  // 2) 剥离池号、场次标题与私密口令（含可能被聊天脱敏拆分过的 mp_xxx 池编号）
  const poolUid = str(pool?.pool_uid);
  if (poolUid) {
    text = text.replace(new RegExp(escapeRegExpLiteral(poolUid), "gi"), "某次同城交流");
  }
  text = text.replace(/\bmp_(?:[A-Za-z0-9_-]|\[已脱敏\]){4,48}/gi, "某次同城交流");
  const poolTitle = str(pool?.title);
  if (poolTitle && charLen(poolTitle) >= 2) {
    const titleRe = buildFlexibleLiteralRe(poolTitle);
    if (titleRe) text = text.replace(titleRe, "某次同城交流");
  }
  const inviteSecret = str(pool?.invite_code_secret);
  if (inviteSecret && charLen(inviteSecret) >= 4) {
    const secretRe = buildFlexibleLiteralRe(inviteSecret);
    if (secretRe) text = text.replace(secretRe, "[已脱敏]");
  }
  text = text.replace(/(?:池号|场次编号|相亲池编号)\s*[:：#]?\s*[A-Za-z0-9_-]{4,40}/gi, "某次同城交流");

  // 3) H5：剥离本池城市（含 city 与 city+"市"，以及带"市"后缀时的词干）→ "某城"
  const rawCity = str(pool?.city).replace(/\p{Cf}+/gu, "").normalize("NFKC");
  if (rawCity && charLen(rawCity) >= 2) {
    const cityVariants = new Set([rawCity]);
    if (rawCity.endsWith("市") && charLen(rawCity) >= 3) {
      cityVariants.add(rawCity.slice(0, -1));
    } else if (!rawCity.endsWith("市")) {
      cityVariants.add(rawCity + "市");
    }
    const sortedCityTerms = Array.from(cityVariants).sort((a, b) => charLen(b) - charLen(a));
    for (const term of sortedCityTerms) {
      const cityRe = buildFlexibleLiteralRe(term);
      if (cityRe) text = text.replace(cityRe, "某城");
    }
  }

  // 4) H5：剥离本池全部长度 >= 2 的成员马甲（NFKC 匹配，按长度降序优先替换长马甲）→ "某位嘉宾"
  const aliasSet = new Set();
  for (const rawAlias of memberAliases || []) {
    const normAlias = str(rawAlias).replace(/\p{Cf}+/gu, "").normalize("NFKC");
    if (normAlias && Array.from(normAlias).length >= 2) {
      aliasSet.add(normAlias);
    }
  }
  const sortedAliases = Array.from(aliasSet).sort((a, b) => Array.from(b).length - Array.from(a).length);
  for (const alias of sortedAliases) {
    const aliasRe = buildFlexibleLiteralRe(alias);
    if (aliasRe) text = text.replace(aliasRe, "某位嘉宾");
  }

  return text.replace(/\s{2,}/g, " ").trim();
}

function buildAutoTreeholeTitleFromBody(cleanBody) {
  const compact = str(cleanBody).replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ");
  const arr = Array.from(compact);
  if (arr.length <= 28) return arr.join("");
  return arr.slice(0, 27).join("") + "…";
}

async function handlePoolMessageSyncTreehole(ctx, db, auth, poolUid, msgUid, input) {
  // H1：严禁通过相亲池公屏绕过结构化脱敏表单与合规声明同步生成自荐帖（不扣额、不标已同步）
  const category = normalizeSyncCategory(input?.category);
  if (!TREEHOLE_SYNC_CATEGORIES.has(category)) {
    return errorJson(
      ctx,
      400,
      "INVALID_CATEGORY",
      category === "intro"
        ? "自荐卡须在相亲树洞内填写结构化脱敏表单并勾选合规声明，不支持从相亲池公屏直接同步。"
        : "请选择有效的树洞板块（rant / help / avoid / goodnews）。"
    );
  }

  if (input?.confirm_desensitized !== true) {
    return errorJson(
      ctx,
      400,
      "CONFIRM_REQUIRED",
      "必须由原作者本人勾选确认「不含他人信息并同意剥离场次与座号后匿名同步」才可同步至相亲树洞。"
    );
  }

  const uid = normalizeUid(poolUid);
  const mUid = normalizeUid(msgUid);
  if (!uid) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");
  if (!mUid) return errorJson(ctx, 404, "MESSAGE_NOT_FOUND", "未找到对应的公屏发言。");

  const pool = await db.get("SELECT * FROM match_pools WHERE pool_uid = ?", [uid]);
  if (!pool) return errorJson(ctx, 404, "POOL_NOT_FOUND", "未找到该同城相亲池。");

  const msg = await db.get(
    `SELECT id, msg_uid, pool_id, sender_sub_hash, msg_type, body, synced_treehole_post_uid
     FROM match_pool_messages WHERE msg_uid = ? AND pool_id = ?`,
    [mUid, pool.id]
  );
  if (!msg) return errorJson(ctx, 404, "MESSAGE_NOT_FOUND", "未找到对应的公屏发言。");

  // 严守原作者唯一归属与 chat 类型校验
  if (msg.msg_type !== "chat" || msg.sender_sub_hash !== auth.subHash) {
    return errorJson(ctx, 403, "NOT_MESSAGE_AUTHOR", "仅允许原作者本人手动同步自己发送的公屏聊天气泡。");
  }

  // 防重复同步
  if (str(msg.synced_treehole_post_uid)) {
    return errorJson(
      ctx,
      409,
      "ALREADY_SYNCED",
      "该条公屏发言已同步至相亲树洞，请勿重复同步。",
      { post_uid: msg.synced_treehole_post_uid }
    );
  }

  // 封禁检查
  const ban = await isUserBanned(db, auth.subHash);
  if (ban.banned) {
    return errorJson(
      ctx,
      403,
      "USER_BANNED",
      ban.reason || "您当前处于临时封禁期，暂时无法同步内容至树洞。",
      { banned_until: ban.banned_until }
    );
  }

  // H5：查询本池全部成员马甲，对标题与正文同时执行跨池防隐私外溢强制清洗
  const memberRows = await db.query(
    "SELECT DISTINCT alias FROM match_pool_members WHERE pool_id = ? AND alias <> ''",
    [pool.id]
  );
  const memberAliases = (memberRows || []).map((r) => str(r?.alias)).filter(Boolean);

  const rawBodySource = str(input?.custom_body) || str(msg.body);
  const desensitizedBody = desensitizePoolTextForTreehole(rawBodySource, pool, memberAliases);
  const rawTitleInput = str(input?.title);
  const desensitizedTitle = rawTitleInput
    ? desensitizePoolTextForTreehole(rawTitleInput, pool, memberAliases)
    : buildAutoTreeholeTitleFromBody(desensitizedBody);

  if (!inCharRange(desensitizedBody, 8, 500)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "同步至树洞的正文须为 8–500 字（如原发言较短可在确认框内补充）。");
  }
  if (!inCharRange(desensitizedTitle, 2, 80)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "同步至树洞的标题须为 2–80 字。");
  }

  const policy = checkImmediateContentPolicy({ title: desensitizedTitle, body: desensitizedBody });
  if (policy.blocked) {
    return errorJson(ctx, 400, "CONTENT_POLICY_BLOCKED", policy.reason);
  }

  const cleaned = cleanFields({ title: desensitizedTitle, body: desensitizedBody });
  if (!cleaned) {
    return errorJson(ctx, 400, "BLOCKED_DOMAIN", "内容含禁止引流的商业婚恋域名，已拦截同步。");
  }
  if (!inCharRange(cleaned.body, 8, 500) || !inCharRange(cleaned.title, 2, 80)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "脱敏处理后标题须为 2–80 字、正文须为 8–500 字。");
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const dateBjt = new Date(nowMs + BJT_OFFSET_MS).toISOString().slice(0, 10);

  // R5 + M1 + R4：公开 post_uid 改为纯随机 th_<32hex>（零关联性），内部用 match_pool_msg_treehole_syncs(pool_id, msg_uid) 唯一表在事务内原子去重
  const postUid = "th_" + randomHex(16);
  let txErr = null;
  try {
    await runInDbTransaction(db, async (tx) => {
      try {
        await tx.run(
          `INSERT INTO match_pool_msg_treehole_syncs(pool_id, msg_uid, post_uid, created_at)
           VALUES(?, ?, ?, ?)`,
          [pool.id, msg.msg_uid, postUid, nowIso]
        );
      } catch (syncErr) {
        const errMsg = String(syncErr?.message || syncErr || "");
        const isSyncUniqueConflict =
          /UNIQUE constraint failed:\s*match_pool_msg_treehole_syncs|PRIMARY KEY constraint failed|SQLITE_CONSTRAINT_PRIMARYKEY|SQLITE_CONSTRAINT_UNIQUE/i.test(
            errMsg
          );
        if (isSyncUniqueConflict) {
          const existingSync = await tx.get(
            "SELECT post_uid FROM match_pool_msg_treehole_syncs WHERE pool_id = ? AND msg_uid = ?",
            [pool.id, msg.msg_uid]
          );
          const err = new Error("ALREADY_SYNCED");
          err.code = "ALREADY_SYNCED";
          err.postUid = str(existingSync?.post_uid);
          throw err;
        }
        // 非唯一约束错误如实抛出（由外层返 500，绝不笼统伪装为 409）
        throw syncErr;
      }

      const freshMsg = await tx.get(
        "SELECT synced_treehole_post_uid FROM match_pool_messages WHERE id = ?",
        [msg.id]
      );
      if (str(freshMsg?.synced_treehole_post_uid)) {
        const err = new Error("ALREADY_SYNCED");
        err.code = "ALREADY_SYNCED";
        err.postUid = freshMsg.synced_treehole_post_uid;
        throw err;
      }

      const txBan = await isUserBanned(tx, auth.subHash);
      if (txBan.banned) {
        const err = new Error("USER_BANNED");
        err.code = "USER_BANNED";
        err.reason = txBan.reason;
        err.bannedUntil = txBan.banned_until;
        throw err;
      }

      const qRow = await tx.get(
        "SELECT COALESCE(post_count, 0) AS cnt FROM treehole_daily_quota WHERE user_sub_hash = ? AND date_bjt = ?",
        [auth.subHash, dateBjt]
      );
      if (Number(qRow?.cnt || 0) >= TREEHOLE_DAILY_POST_LIMIT) {
        const err = new Error("TREEHOLE_DAILY_LIMIT");
        err.code = "TREEHOLE_DAILY_LIMIT";
        throw err;
      }

      await tx.run(
        `INSERT INTO treehole_posts(
          post_uid, author_sub_hash, author_alias, category, city, title, body,
          is_anonymous, pii_redacted, created_at, updated_at, created_date_bjt
        ) VALUES(?, ?, '匿名树友', ?, '', ?, ?, 1, ?, ?, ?, ?)`,
        [
          postUid,
          auth.subHash,
          category,
          cleaned.title,
          cleaned.body,
          cleaned.redacted,
          nowIso,
          nowIso,
          dateBjt,
        ]
      );

      const updated = await tx.get(
        `UPDATE match_pool_messages
         SET synced_treehole_post_uid = ?
         WHERE id = ? AND synced_treehole_post_uid = ''
         RETURNING id`,
        [postUid, msg.id]
      );
      if (!updated?.id) {
        const cur = await tx.get(
          "SELECT synced_treehole_post_uid FROM match_pool_messages WHERE id = ?",
          [msg.id]
        );
        const err = new Error("ALREADY_SYNCED");
        err.code = "ALREADY_SYNCED";
        err.postUid = str(cur?.synced_treehole_post_uid);
        throw err;
      }
    });
  } catch (err) {
    txErr = err;
  }

  if (txErr) {
    if (txErr?.code === "ALREADY_SYNCED") {
      const cur = await db.get(
        "SELECT synced_treehole_post_uid FROM match_pool_messages WHERE id = ?",
        [msg.id]
      );
      const syncRec = await db.get(
        "SELECT post_uid FROM match_pool_msg_treehole_syncs WHERE pool_id = ? AND msg_uid = ?",
        [pool.id, msg.msg_uid]
      );
      return errorJson(
        ctx,
        409,
        "ALREADY_SYNCED",
        "该条公屏发言已同步至相亲树洞，请勿重复同步。",
        { post_uid: str(txErr?.postUid || cur?.synced_treehole_post_uid || syncRec?.post_uid) }
      );
    }
    if (txErr?.code === "USER_BANNED") {
      return errorJson(
        ctx,
        403,
        "USER_BANNED",
        txErr.reason || "您当前处于临时封禁期，暂时无法同步内容至树洞。",
        { banned_until: txErr.bannedUntil }
      );
    }
    if (txErr?.code === "TREEHOLE_DAILY_LIMIT") {
      return errorJson(
        ctx,
        429,
        "TREEHOLE_DAILY_LIMIT",
        `每个账号每日最多发布 ${TREEHOLE_DAILY_POST_LIMIT} 篇树洞帖，您今日额度已用完，明日 00:00（北京时间）重置。`
      );
    }
    throw txErr;
  }

  return respond(
    ctx,
    {
      ok: true,
      post_uid: postUid,
      category,
      title: cleaned.title,
      body: cleaned.body,
      city: "",
      is_anonymous: 1,
      pii_redacted: cleaned.redacted,
      message: "已脱敏同步至相亲树洞（已剥离场次、城市、座号及池内马甲隐私）",
    },
    201
  );
}

/* ==================== 2.15 异步候场队列（2v2 保底 + 无拉黑冲突配组 + 自动成池） ==================== */

function blockPairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

async function loadBlockedPairSetForUsers(db, subHashes) {
  const pairSet = new Set();
  const unique = Array.from(new Set(subHashes.filter(Boolean)));
  if (!unique.length) return pairSet;
  const ph = unique.map(() => "?").join(",");
  const rows = await db.query(
    `SELECT blocker_sub_hash, blocked_sub_hash
     FROM user_blocks
     WHERE blocker_sub_hash IN (${ph}) AND blocked_sub_hash IN (${ph})`,
    [...unique, ...unique]
  );
  for (const r of rows) {
    if (r.blocker_sub_hash && r.blocked_sub_hash) {
      pairSet.add(blockPairKey(r.blocker_sub_hash, r.blocked_sub_hash));
    }
  }
  return pairSet;
}

function isConflictFreeWithSelected(candidate, selectedList, blockedPairSet) {
  for (const existing of selectedList) {
    if (existing.user_sub_hash === candidate.user_sub_hash) return false;
    if (blockedPairSet.has(blockPairKey(existing.user_sub_hash, candidate.user_sub_hash))) {
      return false;
    }
  }
  return true;
}

function findConflictFree2v2AndExpand(males, females, blockedPairSet) {
  if (males.length < 2 || females.length < 2) return null;

  // 先精确查找是否存在无双向拉黑冲突的 2v2 核心组合（避免纯贪心错过合法组合）
  const maxScanM = Math.min(males.length, 30);
  const maxScanF = Math.min(females.length, 30);
  let coreMales = null;
  let coreFemales = null;

  outer: for (let i = 0; i < maxScanM; i++) {
    for (let j = i + 1; j < maxScanM; j++) {
      if (blockedPairSet.has(blockPairKey(males[i].user_sub_hash, males[j].user_sub_hash))) continue;
      const mPair = [males[i], males[j]];
      const compatFemales = [];
      for (let k = 0; k < maxScanF; k++) {
        const f = females[k];
        if (!isConflictFreeWithSelected(f, mPair, blockedPairSet)) continue;
        // 检查是否与已找到的兼容女生互不拉黑
        for (const prevF of compatFemales) {
          if (!blockedPairSet.has(blockPairKey(prevF.user_sub_hash, f.user_sub_hash))) {
            coreMales = mPair;
            coreFemales = [prevF, f];
            break outer;
          }
        }
        compatFemales.push(f);
      }
    }
  }

  if (!coreMales || !coreFemales) return null;

  const selectedMales = [...coreMales];
  const selectedFemales = [...coreFemales];
  const pickedIds = new Set([...selectedMales, ...selectedFemales].map((x) => x.id));

  // 在保持全员无双向拉黑冲突前提下，按先来后到最多扩充至 10v10
  for (const m of males) {
    if (selectedMales.length >= CAPACITY_MALE) break;
    if (pickedIds.has(m.id)) continue;
    if (isConflictFreeWithSelected(m, [...selectedMales, ...selectedFemales], blockedPairSet)) {
      selectedMales.push(m);
      pickedIds.add(m.id);
    }
  }
  for (const f of females) {
    if (selectedFemales.length >= CAPACITY_FEMALE) break;
    if (pickedIds.has(f.id)) continue;
    if (isConflictFreeWithSelected(f, [...selectedMales, ...selectedFemales], blockedPairSet)) {
      selectedFemales.push(f);
      pickedIds.add(f.id);
    }
  }

  return { males: selectedMales, females: selectedFemales };
}

function selectWaitlistBatchMembers(waitingRows, blockedPairSet) {
  const enriched = waitingRows.map((r) => ({
    ...r,
    slots: safeParseJsonArray(r.preferred_slots_json),
  }));
  const allMales = enriched.filter((r) => r.gender === "M");
  const allFemales = enriched.filter((r) => r.gender === "F");
  if (allMales.length < 2 || allFemales.length < 2) return null;

  // 1) 优先按重叠具体 preferred_slots 凑组（含「任意时段优先凑局」者可兼容所有具体时段）
  const concreteSlots = new Set();
  for (const r of enriched) {
    for (const s of r.slots) {
      if (s && s !== WAITLIST_ANY_SLOT_LABEL) concreteSlots.add(s);
    }
  }

  let bestGroup = null;
  let bestSize = 0;
  for (const slot of concreteSlots) {
    const slotMales = allMales.filter((r) => r.slots.includes(slot) || r.slots.includes(WAITLIST_ANY_SLOT_LABEL));
    const slotFemales = allFemales.filter((r) => r.slots.includes(slot) || r.slots.includes(WAITLIST_ANY_SLOT_LABEL));
    const group = findConflictFree2v2AndExpand(slotMales, slotFemales, blockedPairSet);
    if (group) {
      const size = group.males.length + group.females.length;
      if (size > bestSize) {
        bestGroup = group;
        bestSize = size;
      }
    }
  }
  if (bestGroup) return bestGroup;

  // 2) 无单一具体重叠时段时，若同城候场能凑满无拉黑冲突的 2v2 则组成候场待确认批次
  return findConflictFree2v2AndExpand(allMales, allFemales, blockedPairSet);
}

async function releaseExpiredWaitlistBatches(db, nowMs = Date.now()) {
  const nowIso = new Date(nowMs).toISOString();
  const expiredRows = await db.query(
    `SELECT id, city, batch_uid
     FROM match_pool_waitlist
     WHERE status = 'confirm_pending'
       AND confirm_deadline_at <> ''
       AND confirm_deadline_at <= ?`,
    [nowIso]
  );
  if (!expiredRows.length) return { expiredCount: 0, affectedCities: [] };

  const batchCityMap = new Map();
  for (const r of expiredRows) {
    if (r.batch_uid) batchCityMap.set(r.batch_uid, r.city);
  }

  // 将已超时的 confirm_pending 置为 expired
  await db.run(
    `UPDATE match_pool_waitlist
     SET status = 'expired', batch_uid = '', confirm_deadline_at = '', updated_at = ?
     WHERE status = 'confirm_pending'
       AND confirm_deadline_at <> ''
       AND confirm_deadline_at <= ?`,
    [nowIso, nowIso]
  );

  // 同批次中已按时 confirmed 但尚未转化成池的守约成员自动释放回 waiting，以便参与下一轮凑组
  const affectedCities = new Set();
  for (const [batchUid, city] of batchCityMap.entries()) {
    affectedCities.add(city);
    await db.run(
      `UPDATE match_pool_waitlist
       SET status = 'waiting', batch_uid = '', confirm_deadline_at = '', confirmed_at = '', updated_at = ?
       WHERE batch_uid = ? AND status = 'confirmed'`,
      [nowIso, batchUid]
    );
  }

  return { expiredCount: expiredRows.length, affectedCities: Array.from(affectedCities) };
}

async function tryFormWaitlistBatch(db, city, nowMs = Date.now()) {
  const targetCity = str(city);
  if (!targetCity) return null;
  const nowIso = new Date(nowMs).toISOString();

  await releaseExpiredWaitlistBatches(db, nowMs);

  const rawWaiting = await db.query(
    `SELECT * FROM match_pool_waitlist
     WHERE city = ? AND status = 'waiting'
     ORDER BY created_at ASC, id ASC`,
    [targetCity]
  );
  if (rawWaiting.length < 4) return null;

  // 剔除当前已在活跃池或被封禁的用户
  const eligible = [];
  for (const row of rawWaiting) {
    const activePool = await findUserActivePool(db, row.user_sub_hash);
    if (activePool) continue;
    const ban = await isUserBanned(db, row.user_sub_hash, nowMs);
    if (ban.banned) continue;
    eligible.push(row);
  }
  if (eligible.length < 4) return null;

  const blockedPairSet = await loadBlockedPairSetForUsers(
    db,
    eligible.map((r) => r.user_sub_hash)
  );
  const group = selectWaitlistBatchMembers(eligible, blockedPairSet);
  if (!group) return null;

  const selected = [...group.males, ...group.females];
  const batchUid = "mpwb_" + randomHex(8);
  const confirmDeadlineAt = new Date(nowMs + WAITLIST_CONFIRM_WINDOW_MS).toISOString();

  const updatedRows = [];
  for (const m of selected) {
    const upd = await db.get(
      `UPDATE match_pool_waitlist
       SET status = 'confirm_pending', batch_uid = ?, confirm_deadline_at = ?, updated_at = ?
       WHERE id = ? AND status = 'waiting'
       RETURNING id, gender, user_sub_hash`,
      [batchUid, confirmDeadlineAt, nowIso, m.id]
    );
    if (upd?.id) updatedRows.push(upd);
  }

  const mCnt = updatedRows.filter((x) => x.gender === "M").length;
  const fCnt = updatedRows.filter((x) => x.gender === "F").length;
  if (mCnt < 2 || fCnt < 2) {
    // 并发抢占导致不足 2v2：回滚回 waiting，严守 2v2 保底红线
    await db.run(
      `UPDATE match_pool_waitlist
       SET status = 'waiting', batch_uid = '', confirm_deadline_at = '', updated_at = ?
       WHERE batch_uid = ? AND status = 'confirm_pending'`,
      [nowIso, batchUid]
    );
    return null;
  }

  for (const member of updatedRows) {
    await emitUserEvent(db, {
      userSubHash: member.user_sub_hash,
      eventType: "pool_ready_confirm",
      targetType: "waitlist_batch",
      targetUid: batchUid,
      dedup: true,
      nowIso,
    });
  }

  return { batchUid, confirmDeadlineAt, count: updatedRows.length };
}

async function convertConfirmedWaitlistBatchToPool(db, batchUid, city, nowMs = Date.now()) {
  const nowIso = new Date(nowMs).toISOString();
  const confirmedRows = await db.query(
    `SELECT * FROM match_pool_waitlist
     WHERE batch_uid = ? AND status = 'confirmed'
     ORDER BY confirmed_at ASC, id ASC`,
    [batchUid]
  );

  // 过滤掉期间已自行入池或被封禁的用户
  const ready = [];
  for (const r of confirmedRows) {
    const inPool = await findUserActivePool(db, r.user_sub_hash);
    if (inPool) continue;
    const ban = await isUserBanned(db, r.user_sub_hash, nowMs);
    if (ban.banned) continue;
    ready.push(r);
  }

  const blockedPairSet = await loadBlockedPairSetForUsers(
    db,
    ready.map((r) => r.user_sub_hash)
  );
  const males = ready.filter((r) => r.gender === "M");
  const females = ready.filter((r) => r.gender === "F");
  const validGroup = findConflictFree2v2AndExpand(males, females, blockedPairSet);
  if (!validGroup) return null;

  const toConvert = [...validGroup.males, ...validGroup.females];
  const needMale = validGroup.males.length;
  const needFemale = validGroup.females.length;

  // 1) 优先复用同城当前 recruiting 且无口令、无门槛（或全员满足门槛）、剩余男女席位足够的官方招募池
  const officialCandidates = await db.query(
    `SELECT * FROM match_pools
     WHERE city = ? AND is_official = 1 AND status = 'recruiting'
       AND invite_code_hash = '' AND strict_age_gate = 0 AND min_edu_level = 0
     ORDER BY scheduled_start_at ASC, id ASC`,
    [city]
  );

  let targetPool = null;
  for (const cand of officialCandidates) {
    const counts = await getPoolCounts(db, cand.id);
    const freeM = Number(cand.capacity_male) - counts.maleCount;
    const freeF = Number(cand.capacity_female) - counts.femaleCount;
    if (freeM >= needMale && freeF >= needFemale) {
      // 检查池内现有活跃成员与待转入成员之间无双向拉黑冲突
      const existingMembers = await db.query(
        `SELECT user_sub_hash FROM match_pool_members WHERE pool_id = ? AND status = 'active'`,
        [cand.id]
      );
      if (existingMembers.length > 0) {
        const poolBlocked = await loadBlockedPairSetForUsers(db, [
          ...existingMembers.map((x) => x.user_sub_hash),
          ...toConvert.map((x) => x.user_sub_hash),
        ]);
        let hasConflict = false;
        for (const em of existingMembers) {
          for (const cm of toConvert) {
            if (poolBlocked.has(blockPairKey(em.user_sub_hash, cm.user_sub_hash))) {
              hasConflict = true;
              break;
            }
          }
          if (hasConflict) break;
        }
        if (hasConflict) continue;
      }
      targetPool = cand;
      break;
    }
  }

  // 2) 若无可用官方招募池，则自动新建同城候场直通招募池
  if (!targetPool) {
    const poolUid = "mp_" + randomHex(10);
    const scheduledIso = new Date(nowMs + 5 * 60 * 1000).toISOString();
    const expiresAt = new Date(nowMs + MAX_POOL_LIFESPAN_MS).toISOString();
    const title = `${city} · 候场成团直通专场`;
    const themeTag = "异步候场 2v2 直通 · 零假人";
    const topic = `欢迎通过异步候场成团！如果周末突然多出完整一天，你最想在${city}怎么度过？`;

    targetPool = await db.get(
      `INSERT INTO match_pools(
        pool_uid, city, title, theme_tag, age_min, age_max,
        capacity_male, capacity_female, min_per_gender,
        status, current_round, round_duration_min,
        scheduled_start_at, round_started_at, round_ends_at, ended_at, expires_at,
        is_official, creator_sub_hash, icebreaker_topic,
        strict_age_gate, min_edu_level, gate_logic,
        invite_code_hash, invite_code_secret, invite_only_hidden,
        created_at, updated_at
      ) VALUES(?, ?, ?, ?, 22, 38, ?, ?, 2, 'recruiting', 0, 15, ?, '', '', '', ?, 0, ?, ?, 0, 0, 'all', '', '', 0, ?, ?)
      RETURNING *`,
      [
        poolUid,
        city,
        title,
        themeTag,
        CAPACITY_MALE,
        CAPACITY_FEMALE,
        scheduledIso,
        expiresAt,
        toConvert[0].user_sub_hash,
        topic,
        nowIso,
        nowIso,
      ]
    );
    await postHostMessage(
      db,
      targetPool.id,
      "topic",
      `候场队列已满 ${needMale}v${needFemale} 确认出席，自动开启「${title}」！今日破冰话题：${topic}`,
      nowIso
    );
  }

  // 3) 批量分配空闲席位写入 match_pool_members（严格零联系方式：contact_type='' contact_value=''）
  let insertedCount = 0;
  for (const w of toConvert) {
    const cap = w.gender === "M" ? Number(targetPool.capacity_male) : Number(targetPool.capacity_female);
    const occRows = await db.query(
      `SELECT seat_no FROM match_pool_members
       WHERE pool_id = ? AND gender = ? AND status IN ('active', 'matched_exited')`,
      [targetPool.id, w.gender]
    );
    const occSet = new Set(occRows.map((x) => Number(x.seat_no)));
    let freeSeat = 0;
    for (let s = 1; s <= cap; s++) {
      if (!occSet.has(s)) {
        freeSeat = s;
        break;
      }
    }
    if (!freeSeat) continue;

    const memberUid = "mpm_" + randomHex(10);
    try {
      await db.run(
        `INSERT INTO match_pool_members(
          member_uid, pool_id, user_sub_hash, gender, seat_no,
          alias, age, height_cm, education, occupation, bio, expectation, round2_answer,
          contact_type, contact_value, status, matched_pair_uid, security_warn_count,
          joined_at, left_at, updated_at
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '', 'active', '', 0, ?, '', ?)`,
        [
          memberUid,
          targetPool.id,
          w.user_sub_hash,
          w.gender,
          freeSeat,
          w.alias,
          Number(w.age),
          Number(w.height_cm),
          w.education,
          w.occupation,
          w.bio,
          w.expectation || "",
          nowIso,
          nowIso,
        ]
      );
      await db.run(
        `UPDATE match_pool_waitlist
         SET status = 'converted', converted_pool_uid = ?, updated_at = ?
         WHERE id = ? AND status = 'confirmed'`,
        [targetPool.pool_uid, nowIso, w.id]
      );
      insertedCount += 1;
    } catch (_) {}
  }

  if (insertedCount > 0) {
    const counts = await getPoolCounts(db, targetPool.id);
    await postHostMessage(
      db,
      targetPool.id,
      "system",
      `来自异步候场队列的 ${insertedCount} 位嘉宾已同步入席（当前男 ${counts.maleCount}/${targetPool.capacity_male} · 女 ${counts.femaleCount}/${targetPool.capacity_female}）。`,
      nowIso
    );
    // 若已到计划开场时间或满员，按现有生命周期规则推进开场
    await syncPoolLifecycle(db, targetPool, nowMs);
  }

  return targetPool.pool_uid;
}

async function handleWaitlistStatus(ctx, db, user, query) {
  const nowMs = Date.now();
  await releaseExpiredWaitlistBatches(db, nowMs);

  const city = str(query?.city) || "杭州";
  const countRows = await db.query(
    `SELECT gender, status, COUNT(*) AS cnt
     FROM match_pool_waitlist
     WHERE city = ? AND status IN ('waiting', 'confirm_pending', 'confirmed')
     GROUP BY gender, status`,
    [city]
  );

  let waitingMale = 0;
  let waitingFemale = 0;
  let confirmPendingCount = 0;
  for (const r of countRows) {
    const n = Number(r.cnt || 0);
    if (r.status === "waiting") {
      if (r.gender === "M") waitingMale += n;
      else if (r.gender === "F") waitingFemale += n;
    } else if (r.status === "confirm_pending" || r.status === "confirmed") {
      confirmPendingCount += n;
    }
  }

  const dlRow = await db.get(
    `SELECT MIN(confirm_deadline_at) AS min_dl
     FROM match_pool_waitlist
     WHERE city = ? AND status = 'confirm_pending' AND confirm_deadline_at <> ''`,
    [city]
  );

  const neededMale = Math.max(0, 2 - waitingMale);
  const neededFemale = Math.max(0, 2 - waitingFemale);
  const readyToStart = (waitingMale >= 2 && waitingFemale >= 2) || confirmPendingCount > 0;

  let mePayload = {
    in_waitlist: false,
    waitlist_uid: "",
    status: "",
    preferred_slots: [],
    subscribe_next_pool: false,
    batch_uid: "",
    confirm_deadline_at: "",
    converted_pool_uid: "",
  };

  if (user) {
    const lookback24h = new Date(nowMs - POST_END_RETENTION_MS).toISOString();
    let myRow = await db.get(
      `SELECT * FROM match_pool_waitlist
       WHERE city = ? AND user_sub_hash = ? AND status IN ('waiting', 'confirm_pending', 'confirmed')
       ORDER BY id DESC LIMIT 1`,
      [city, user]
    );
    if (!myRow) {
      myRow = await db.get(
        `SELECT * FROM match_pool_waitlist
         WHERE city = ? AND user_sub_hash = ? AND status = 'converted' AND updated_at >= ?
         ORDER BY id DESC LIMIT 1`,
        [city, user, lookback24h]
      );
    }
    if (myRow) {
      let inWaitlist = ["waiting", "confirm_pending", "confirmed"].includes(myRow.status);
      if (myRow.status === "converted" && myRow.converted_pool_uid) {
        const convPool = await db.get(
          `SELECT status FROM match_pools WHERE pool_uid = ? LIMIT 1`,
          [myRow.converted_pool_uid]
        );
        if (convPool && ACTIVE_POOL_STATUSES.has(convPool.status)) {
          inWaitlist = true;
        }
      }
      mePayload = {
        in_waitlist: inWaitlist,
        waitlist_uid: myRow.waitlist_uid,
        status: myRow.status,
        preferred_slots: safeParseJsonArray(myRow.preferred_slots_json),
        subscribe_next_pool: Boolean(Number(myRow.subscribe_next_pool || 0)),
        batch_uid: myRow.batch_uid || "",
        confirm_deadline_at: myRow.confirm_deadline_at || "",
        converted_pool_uid: myRow.converted_pool_uid || "",
      };
    }
  }

  return respond(ctx, {
    ok: true,
    city,
    waiting_male_count: waitingMale,
    waiting_female_count: waitingFemale,
    confirm_pending_count: confirmPendingCount,
    needed_male: neededMale,
    needed_female: neededFemale,
    ready_to_start: readyToStart,
    confirm_deadline_at: mePayload.confirm_deadline_at || str(dlRow?.min_dl),
    me: mePayload,
  });
}

async function handleWaitlistJoin(ctx, db, auth, input) {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const ban = await isUserBanned(db, auth.subHash, nowMs);
  if (ban.banned) {
    return errorJson(ctx, 403, "USER_BANNED", ban.reason || "您当前处于临时封禁期，暂时无法加入候场队列。", {
      banned_until: ban.banned_until,
    });
  }

  await releaseExpiredWaitlistBatches(db, nowMs);

  const activePool = await findUserActivePool(db, auth.subHash);
  if (activePool) {
    return errorJson(
      ctx,
      409,
      "ALREADY_IN_ACTIVE_POOL",
      "您当前已在活跃相亲池中，无需重复候场。",
      { active_pool_uid: activePool.pool_uid }
    );
  }

  const rawCity = str(input?.city) || "杭州";
  const gender = str(input?.gender).toUpperCase();
  const rawAlias = str(input?.alias);
  const age = parseIntInRange(input?.age, 20, 55, null);
  const heightCm = parseIntInRange(input?.height_cm, 140, 220, null);
  const rawEducation = str(input?.education);
  const rawOccupation = str(input?.occupation);
  const rawBio = str(input?.bio);
  const rawExpectation = str(input?.expectation);
  const subscribeNextPool =
    input?.subscribe_next_pool === undefined ? 1 : parseBoolFlag(input.subscribe_next_pool) ? 1 : 0;

  if (!inCharRange(rawCity, 1, 20)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "城市需为 1–20 字。");
  }
  if (gender !== "M" && gender !== "F") {
    return errorJson(ctx, 400, "INVALID_INPUT", "请选择有效性别（M 男 / F 女）。");
  }
  if (!inCharRange(rawAlias, 2, 20)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "候场昵称须为 2–20 字。");
  }
  if (age === null) {
    return errorJson(ctx, 400, "INVALID_INPUT", "年龄须为 20–55 之间的整数。");
  }
  if (heightCm === null) {
    return errorJson(ctx, 400, "INVALID_INPUT", "身高须为 140–220 cm 之间的整数。");
  }
  if (!inCharRange(rawEducation, 1, 20)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "请填写有效学历（1–20 字）。");
  }
  if (!inCharRange(rawOccupation, 1, 30)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "请填写职业/行业（1–30 字）。");
  }
  if (!inCharRange(rawBio, 10, 240)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "自我介绍须为 10–240 字。");
  }
  if (!inCharRange(rawExpectation, 0, 160)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "择偶期待不得超过 160 字。");
  }

  const rawSlots = Array.isArray(input?.preferred_slots) ? input.preferred_slots : null;
  if (!rawSlots || rawSlots.length < 1 || rawSlots.length > 5) {
    return errorJson(ctx, 400, "INVALID_INPUT", "请选择 1–5 个可参与时段（preferred_slots）。");
  }
  const cleanSlots = [];
  for (const s of rawSlots) {
    const slotText = str(String(s || ""));
    if (!inCharRange(slotText, 1, 30)) {
      return errorJson(ctx, 400, "INVALID_INPUT", "每个偏好时段须为 1–30 字的非空字符串。");
    }
    const p = checkImmediateContentPolicy({ body: slotText });
    if (p.blocked) return errorJson(ctx, 400, "CONTENT_POLICY_BLOCKED", p.reason);
    const cf = cleanFields({ slot: slotText });
    if (!cf) return errorJson(ctx, 400, "BLOCKED_DOMAIN", "时段文本含禁止引流的商业婚恋域名。");
    if (!cleanSlots.includes(cf.slot)) cleanSlots.push(cf.slot);
  }
  if (cleanSlots.length < 1) {
    return errorJson(ctx, 400, "INVALID_INPUT", "请至少选择 1 个有效偏好时段。");
  }

  const policy = checkImmediateContentPolicy({
    title: rawAlias,
    body: `${rawOccupation}\n${rawBio}\n${rawExpectation}`,
    alias: rawAlias,
  });
  if (policy.blocked) {
    return errorJson(ctx, 400, "CONTENT_POLICY_BLOCKED", policy.reason);
  }

  const cleaned = cleanFields({
    city: rawCity,
    alias: rawAlias,
    education: rawEducation,
    occupation: rawOccupation,
    bio: rawBio,
    expectation: rawExpectation,
  });
  if (!cleaned) {
    return errorJson(ctx, 400, "BLOCKED_DOMAIN", "候场资料含禁止引流的商业婚恋域名，已拦截。");
  }

  const existing = await db.get(
    `SELECT waitlist_uid, status FROM match_pool_waitlist
     WHERE city = ? AND user_sub_hash = ? AND status IN ('waiting', 'confirm_pending', 'confirmed')
     LIMIT 1`,
    [cleaned.city, auth.subHash]
  );
  if (existing?.waitlist_uid) {
    return errorJson(
      ctx,
      409,
      "ALREADY_IN_WAITLIST",
      "您已在当前城市的候场队列中，无需重复报名。",
      { waitlist_uid: existing.waitlist_uid, status: existing.status }
    );
  }

  const waitlistUid = "mpw_" + randomHex(10);
  try {
    await db.run(
      `INSERT INTO match_pool_waitlist(
        waitlist_uid, city, user_sub_hash, gender, alias, age, height_cm,
        education, occupation, bio, expectation, preferred_slots_json,
        subscribe_next_pool, status, batch_uid, confirm_deadline_at,
        confirmed_at, converted_pool_uid, created_at, updated_at
      ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting', '', '', '', '', ?, ?)`,
      [
        waitlistUid,
        cleaned.city,
        auth.subHash,
        gender,
        cleaned.alias,
        age,
        heightCm,
        cleaned.education,
        cleaned.occupation,
        cleaned.bio,
        cleaned.expectation,
        JSON.stringify(cleanSlots),
        subscribeNextPool,
        nowIso,
        nowIso,
      ]
    );
  } catch (err) {
    if (/UNIQUE|constraint/i.test(String(err?.message || ""))) {
      return errorJson(ctx, 409, "ALREADY_IN_WAITLIST", "您已在当前城市的候场队列中，无需重复报名。");
    }
    throw err;
  }

  // 触发 2v2 保底且无双向拉黑冲突的成团检测
  await tryFormWaitlistBatch(db, cleaned.city, nowMs);

  const current = await db.get(
    `SELECT waitlist_uid, status, batch_uid, confirm_deadline_at
     FROM match_pool_waitlist WHERE waitlist_uid = ? LIMIT 1`,
    [waitlistUid]
  );

  return respond(
    ctx,
    {
      ok: true,
      waitlist_uid: current?.waitlist_uid || waitlistUid,
      status: current?.status || "waiting",
      batch_uid: current?.batch_uid || "",
      confirm_deadline_at: current?.confirm_deadline_at || "",
    },
    201
  );
}

async function handleWaitlistConfirm(ctx, db, auth, input) {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  await releaseExpiredWaitlistBatches(db, nowMs);

  const reqUid = normalizeUid(input?.waitlist_uid);
  const reqCity = str(input?.city);

  let row = null;
  if (reqUid) {
    row = await db.get(
      `SELECT * FROM match_pool_waitlist WHERE waitlist_uid = ? AND user_sub_hash = ? LIMIT 1`,
      [reqUid, auth.subHash]
    );
  } else if (reqCity) {
    row = await db.get(
      `SELECT * FROM match_pool_waitlist
       WHERE city = ? AND user_sub_hash = ?
         AND status IN ('confirm_pending', 'confirmed', 'converted', 'expired')
       ORDER BY id DESC LIMIT 1`,
      [reqCity, auth.subHash]
    );
  } else {
    row = await db.get(
      `SELECT * FROM match_pool_waitlist
       WHERE user_sub_hash = ?
         AND status IN ('confirm_pending', 'confirmed', 'converted', 'expired')
       ORDER BY
         CASE status WHEN 'confirm_pending' THEN 1 WHEN 'confirmed' THEN 2 WHEN 'converted' THEN 3 ELSE 4 END ASC,
         id DESC
       LIMIT 1`,
      [auth.subHash]
    );
  }

  if (!row) {
    return errorJson(ctx, 404, "WAITLIST_NOT_FOUND", "未找到您的待确认候场记录。");
  }

  if (row.status === "converted") {
    return respond(ctx, {
      ok: true,
      status: "converted",
      pool_uid: row.converted_pool_uid || "",
    });
  }
  if (row.status === "confirmed") {
    return respond(ctx, {
      ok: true,
      status: "confirmed",
      pool_uid: "",
    });
  }
  if (row.status === "expired") {
    return errorJson(ctx, 409, "CONFIRM_EXPIRED", "本批次成团确认已超时，请重新加入候场队列。");
  }
  if (row.status !== "confirm_pending") {
    return errorJson(ctx, 409, "NOT_READY_TO_CONFIRM", "当前候场人数尚未凑齐 2v2，暂无需确认出席。");
  }

  if (row.confirm_deadline_at && nowIso > row.confirm_deadline_at) {
    await releaseExpiredWaitlistBatches(db, nowMs);
    return errorJson(ctx, 409, "CONFIRM_EXPIRED", "本批次成团确认已超时，请重新加入候场队列。");
  }

  const updated = await db.get(
    `UPDATE match_pool_waitlist
     SET status = 'confirmed', confirmed_at = ?, updated_at = ?
     WHERE id = ? AND status = 'confirm_pending'
     RETURNING id, batch_uid, city`,
    [nowIso, nowIso, row.id]
  );
  if (!updated?.id) {
    return errorJson(ctx, 409, "WAITLIST_STATE_CHANGED", "候场状态刚刚发生变化，请刷新查看。");
  }

  const poolUid = await convertConfirmedWaitlistBatchToPool(db, updated.batch_uid, updated.city, nowMs);
  if (poolUid) {
    const reread = await db.get(
      `SELECT status, converted_pool_uid FROM match_pool_waitlist WHERE id = ?`,
      [row.id]
    );
    if (reread?.status === "converted") {
      return respond(ctx, {
        ok: true,
        status: "converted",
        pool_uid: reread.converted_pool_uid || poolUid,
      });
    }
  }

  return respond(ctx, {
    ok: true,
    status: "confirmed",
    pool_uid: "",
  });
}

async function handleWaitlistLeave(ctx, db, auth, input) {
  const nowIso = new Date().toISOString();
  const reqUid = normalizeUid(input?.waitlist_uid);
  const reqCity = str(input?.city);

  if (reqUid) {
    await db.run(
      `UPDATE match_pool_waitlist
       SET status = 'cancelled', batch_uid = '', confirm_deadline_at = '', updated_at = ?
       WHERE waitlist_uid = ? AND user_sub_hash = ? AND status IN ('waiting', 'confirm_pending', 'confirmed')`,
      [nowIso, reqUid, auth.subHash]
    );
  } else if (reqCity) {
    await db.run(
      `UPDATE match_pool_waitlist
       SET status = 'cancelled', batch_uid = '', confirm_deadline_at = '', updated_at = ?
       WHERE city = ? AND user_sub_hash = ? AND status IN ('waiting', 'confirm_pending', 'confirmed')`,
      [nowIso, reqCity, auth.subHash]
    );
  } else {
    await db.run(
      `UPDATE match_pool_waitlist
       SET status = 'cancelled', batch_uid = '', confirm_deadline_at = '', updated_at = ?
       WHERE user_sub_hash = ? AND status IN ('waiting', 'confirm_pending', 'confirmed')`,
      [nowIso, auth.subHash]
    );
  }

  return respond(ctx, { ok: true, left: true });
}

/* ==================== 2.16 GET /api/pool/funnel-metrics (Cohort 周度漏斗) ==================== */

function getBjtMondayUtcMs(ms) {
  const bjt = new Date(ms + BJT_OFFSET_MS);
  const y = bjt.getUTCFullYear();
  const m = bjt.getUTCMonth();
  const d = bjt.getUTCDate();
  const dow = bjt.getUTCDay(); // 0=Sun, 1=Mon...6=Sat
  const diffToMon = dow === 0 ? 6 : dow - 1;
  return Date.UTC(y, m, d - diffToMon, 0, 0, 0, 0) - BJT_OFFSET_MS;
}

function formatBjtDate(utcMs) {
  return new Date(utcMs + BJT_OFFSET_MS).toISOString().slice(0, 10);
}

function formatIsoWeekFromBjtMonday(mondayUtcMs) {
  // 以周四所属 ISO 年份计算标准 ISO-8601 周号（BJT 时区）
  const thuBjt = new Date(mondayUtcMs + 3 * DAY_MS + BJT_OFFSET_MS);
  const isoYear = thuBjt.getUTCFullYear();
  const jan4Bjt = Date.UTC(isoYear, 0, 4);
  const jan4Dow = new Date(jan4Bjt).getUTCDay() || 7;
  const week1MonBjt = jan4Bjt - (jan4Dow - 1) * DAY_MS;
  const thisMonBjt = mondayUtcMs + BJT_OFFSET_MS;
  const weekNo = Math.floor((thisMonBjt - week1MonBjt) / (7 * DAY_MS)) + 1;
  return `${isoYear}-W${String(weekNo).padStart(2, "0")}`;
}

function formatCohortRate(numerator, denominator) {
  if (!denominator || denominator <= 0) return "无样本";
  return `${((numerator / denominator) * 100).toFixed(1)}%`;
}

async function handlePoolFunnelMetrics(ctx, db, query) {
  const rawWeeks = Number(query?.weeks);
  const weeks = Number.isInteger(rawWeeks) && rawWeeks >= 1 ? Math.min(rawWeeks, 24) : 8;
  const rawCity = str(query?.city);
  const filterCity = rawCity && rawCity !== "全部" && rawCity !== "all" ? rawCity : "";

  const nowMs = Date.now();
  const currentMondayUtcMs = getBjtMondayUtcMs(nowMs);
  const windowStartUtcMs = currentMondayUtcMs - (weeks - 1) * 7 * DAY_MS;

  // 构建最近 weeks 个 BJT 自然周桶（从旧到新）
  const cohortBuckets = [];
  const bucketByWeekKey = new Map();
  for (let i = 0; i < weeks; i++) {
    const monMs = windowStartUtcMs + i * 7 * DAY_MS;
    const sunMs = monMs + 6 * DAY_MS;
    const weekKey = formatIsoWeekFromBjtMonday(monMs);
    const bucket = {
      cohort_week: weekKey,
      week_start_bjt: formatBjtDate(monMs),
      week_end_bjt: formatBjtDate(sunMs),
      signups: 0,
      started_48h_count: 0,
      started_48h_rate: "无样本",
      mutual_7d_count: 0,
      mutual_7d_rate: "无样本",
      unmatched_base: 0,
      rejoin_7d_count: 0,
      rejoin_7d_rate: "无样本",
    };
    cohortBuckets.push(bucket);
    bucketByWeekKey.set(weekKey, bucket);
  }

  // 加载报名记录（match_pool_members + match_pool_waitlist）
  const memberSql = filterCity
    ? `SELECT m.id AS member_id, m.user_sub_hash, m.joined_at, p.pool_uid, p.current_round, p.round_started_at, p.status AS pool_status, p.updated_at AS pool_updated_at
       FROM match_pool_members m
       JOIN match_pools p ON p.id = m.pool_id
       WHERE p.city = ?`
    : `SELECT m.id AS member_id, m.user_sub_hash, m.joined_at, p.pool_uid, p.current_round, p.round_started_at, p.status AS pool_status, p.updated_at AS pool_updated_at
       FROM match_pool_members m
       JOIN match_pools p ON p.id = m.pool_id`;
  const memberRows = await db.query(memberSql, filterCity ? [filterCity] : []);

  const waitlistSql = filterCity
    ? `SELECT user_sub_hash, created_at, status, converted_pool_uid
       FROM match_pool_waitlist WHERE city = ?`
    : `SELECT user_sub_hash, created_at, status, converted_pool_uid
       FROM match_pool_waitlist`;
  const waitlistRows = await db.query(waitlistSql, filterCity ? [filterCity] : []);

  const matchSql = filterCity
    ? `SELECT mm.created_at, mm.status, mm.exchanged_at,
              m1.user_sub_hash AS male_sub, m2.user_sub_hash AS female_sub
       FROM match_pool_matches mm
       JOIN match_pools p ON p.id = mm.pool_id
       JOIN match_pool_members m1 ON m1.id = mm.male_member_id
       JOIN match_pool_members m2 ON m2.id = mm.female_member_id
       WHERE p.city = ?`
    : `SELECT mm.created_at, mm.status, mm.exchanged_at,
              m1.user_sub_hash AS male_sub, m2.user_sub_hash AS female_sub
       FROM match_pool_matches mm
       JOIN match_pool_members m1 ON m1.id = mm.male_member_id
       JOIN match_pool_members m2 ON m2.id = mm.female_member_id`;
  const matchRows = await db.query(matchSql, filterCity ? [filterCity] : []);

  // 按 user_sub_hash 聚合报名与活动轨迹
  const usersMap = new Map();
  const ensureUser = (sub) => {
    if (!usersMap.has(sub)) {
      usersMap.set(sub, {
        firstSignupMs: Infinity,
        signupEvents: [], // { tsMs, poolUid, fromWaitlistConvertedPool }
        convertedPoolUids: new Set(),
        startedAtList: [],
        mutualAtList: [],
        hasExchanged: false,
      });
    }
    return usersMap.get(sub);
  };

  for (const w of waitlistRows) {
    const tsMs = Date.parse(w.created_at);
    if (!Number.isFinite(tsMs) || !w.user_sub_hash) continue;
    const u = ensureUser(w.user_sub_hash);
    if (tsMs < u.firstSignupMs) u.firstSignupMs = tsMs;
    u.signupEvents.push({ tsMs, kind: "waitlist", poolUid: "" });
    if (w.status === "converted" && w.converted_pool_uid) {
      u.convertedPoolUids.add(w.converted_pool_uid);
    }
  }

  for (const m of memberRows) {
    const tsMs = Date.parse(m.joined_at);
    if (!Number.isFinite(tsMs) || !m.user_sub_hash) continue;
    const u = ensureUser(m.user_sub_hash);
    if (tsMs < u.firstSignupMs) u.firstSignupMs = tsMs;
    u.signupEvents.push({ tsMs, kind: "member", poolUid: m.pool_uid || "" });
    if (Number(m.current_round || 0) >= 1) {
      const startMs = Date.parse(m.round_started_at) || Date.parse(m.pool_updated_at) || tsMs;
      if (Number.isFinite(startMs)) {
        u.startedAtList.push({ joinedMs: tsMs, startMs });
      }
    }
  }

  for (const mm of matchRows) {
    const tsMs = Date.parse(mm.created_at);
    if (!Number.isFinite(tsMs)) continue;
    for (const sub of [mm.male_sub, mm.female_sub]) {
      if (!sub || !usersMap.has(sub)) continue;
      const u = usersMap.get(sub);
      u.mutualAtList.push(tsMs);
      if (mm.status === "exchanged") {
        u.hasExchanged = true;
      }
    }
  }

  const H48_MS = 48 * 3600 * 1000;
  const D7_MS = 7 * DAY_MS;

  for (const u of usersMap.values()) {
    if (!Number.isFinite(u.firstSignupMs) || u.firstSignupMs < windowStartUtcMs) continue;
    const cohortMonMs = getBjtMondayUtcMs(u.firstSignupMs);
    const weekKey = formatIsoWeekFromBjtMonday(cohortMonMs);
    const bucket = bucketByWeekKey.get(weekKey);
    if (!bucket) continue;

    bucket.signups += 1;

    // 48h 内进入 round_1 开场
    const started48h = u.startedAtList.some(
      (s) => s.startMs >= u.firstSignupMs && s.startMs <= u.firstSignupMs + H48_MS
    );
    if (started48h) bucket.started_48h_count += 1;

    // 7d 内产生双向心动
    const mutual7d = u.mutualAtList.some(
      (ts) => ts >= u.firstSignupMs && ts <= u.firstSignupMs + D7_MS
    );
    if (mutual7d) bucket.mutual_7d_count += 1;

    // 未达成 exchanged 用户的 7d 内再次报名复购
    if (!u.hasExchanged) {
      bucket.unmatched_base += 1;
      // 排除候场自动转正入池的那次 member 写入，其余均计为独立报名事件
      const independentSignups = u.signupEvents
        .filter((ev) => !(ev.kind === "member" && ev.poolUid && u.convertedPoolUids.has(ev.poolUid)))
        .sort((a, b) => a.tsMs - b.tsMs);
      const hasRejoin7d = independentSignups.some(
        (ev, idx) => idx > 0 && ev.tsMs > u.firstSignupMs && ev.tsMs <= u.firstSignupMs + D7_MS
      );
      if (hasRejoin7d) bucket.rejoin_7d_count += 1;
    }
  }

  for (const b of cohortBuckets) {
    b.started_48h_rate = formatCohortRate(b.started_48h_count, b.signups);
    b.mutual_7d_rate = formatCohortRate(b.mutual_7d_count, b.signups);
    b.rejoin_7d_rate = formatCohortRate(b.rejoin_7d_count, b.unmatched_base);
  }

  return respond(ctx, {
    ok: true,
    city: filterCity || "全部",
    weeks,
    cohorts: cohortBuckets,
  });
}

/* ==================== 2.17 POST /api/__cron/pool-cleanup ==================== */

export async function handlePoolCronCleanup(ctx, db, { getHeader } = {}) {
  if (getHeader(ctx.req, "x-oc-site-cron") !== "1") {
    return errorJson(ctx, 403, "CRON_INTERNAL_ONLY", "仅允许站点内部定时任务调用池生命周期清理。");
  }
  if (!db?.ready) {
    return errorJson(ctx, 503, "DATABASE_UNAVAILABLE", "数据库暂时不可用。");
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cutoff24h = new Date(nowMs - POST_END_RETENTION_MS).toISOString();
  const cutoff72h = new Date(nowMs - MAX_POOL_LIFESPAN_MS).toISOString();

  // 0) 释放超时未确认的候场批，并尝试对受影响城市重新撮合 2v2
  const wlRelease = await releaseExpiredWaitlistBatches(db, nowMs);
  for (const city of wlRelease.affectedCities) {
    await tryFormWaitlistBatch(db, city, nowMs);
  }

  // 0.5) 清理空置的旧 mp_off_hangzhou_95_* 招募池
  await cancelEmptyLegacyHangzhou95Pools(db, nowMs);

  // 1) 巡检所有活跃/招募池（开场、换轮、结营、超时流局）
  const activeRows = await db.query(
    `SELECT * FROM match_pools WHERE status IN ('recruiting', 'round_1', 'round_2', 'round_3')`
  );
  let startedPools = 0;
  let advancedPools = 0;
  let endedPools = 0;
  let cancelledPools = 0;
  let purgedPhotos = 0;
  let purgedContacts = 0;

  for (const row of activeRows) {
    const { stats } = await syncPoolLifecycle(db, row, nowMs);
    startedPools += stats.started;
    advancedPools += stats.advanced;
    endedPools += stats.ended;
    cancelledPools += stats.cancelled;
    purgedPhotos += stats.purgedPhotos;
    purgedContacts += stats.purgedContacts;
  }

  // 1.5) 巡检活跃轮次距截止 <=3 分钟且未完成本轮评分的成员，幂等写入脱敏 round_deadline_soon 提醒
  const deadlineEventsEmitted = await checkAndEmitRoundDeadlineSoonEvents(db, { nowMs });

  // 2) 物理擦除结营/取消超 24h 或已过 expires_at 或创建超 72h 的照片与联系方式
  const expiredPools = await db.query(
    `SELECT id FROM match_pools
     WHERE (status IN ('ended', 'cancelled') AND (expires_at <= ? OR (ended_at <> '' AND ended_at <= ?)))
        OR created_at <= ?`,
    [nowIso, cutoff24h, cutoff72h]
  );
  for (const ep of expiredPools) {
    const purged = await purgePoolSensitiveData(db, ep.id, nowIso);
    purgedPhotos += purged.purgedPhotos;
    purgedContacts += purged.purgedContacts;
  }

  // 2.5) 无条件物理擦除所有按 exchanged_at 满 24h 的联系方式（不依赖池是否结营）
  purgedContacts += await purgeExpiredExchangedContacts(db, nowMs, 0);

  // 3) 纵深防御：清理任何残留的 left 成员照片/联系方式，以及 cancelled/superseded 匹配的临时联系方式
  const strayPhotoRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM match_pool_photos p
     JOIN match_pool_members m ON m.id = p.member_id
     WHERE m.status = 'left' AND p.data_base64 <> ''`
  );
  if (Number(strayPhotoRow?.cnt || 0) > 0) {
    purgedPhotos += Number(strayPhotoRow.cnt);
    await db.run(
      `UPDATE match_pool_photos
       SET data_base64 = '', status = 'burned_deleted', destroyed_at = CASE WHEN destroyed_at = '' THEN ? ELSE destroyed_at END
       WHERE member_id IN (SELECT id FROM match_pool_members WHERE status = 'left') AND data_base64 <> ''`,
      [nowIso]
    );
  }
  const strayContactRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM match_pool_members WHERE status = 'left' AND (contact_value <> '' OR contact_type <> '')`
  );
  if (Number(strayContactRow?.cnt || 0) > 0) {
    purgedContacts += Number(strayContactRow.cnt);
    await db.run(
      `UPDATE match_pool_members SET contact_type = '', contact_value = '', updated_at = ?
       WHERE status = 'left' AND (contact_value <> '' OR contact_type <> '')`,
      [nowIso]
    );
  }
  const strayMatchContactRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM match_pool_matches
     WHERE status IN ('cancelled', 'superseded')
       AND (male_contact_value <> '' OR female_contact_value <> '' OR male_contact_type <> '' OR female_contact_type <> '')`
  );
  if (Number(strayMatchContactRow?.cnt || 0) > 0) {
    purgedContacts += Number(strayMatchContactRow.cnt);
    await db.run(
      `UPDATE match_pool_matches
       SET male_contact_type = '', male_contact_value = '',
           female_contact_type = '', female_contact_value = '',
           updated_at = ?
       WHERE status IN ('cancelled', 'superseded')
         AND (male_contact_value <> '' OR female_contact_value <> '' OR male_contact_type <> '' OR female_contact_type <> '')`,
      [nowIso]
    );
  }

  // 3.5) 清理 24 小时前的邀约口令防爆破审计记录
  const expiredAttemptsRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM match_pool_invite_attempts WHERE attempted_at <= ?`,
    [cutoff24h]
  );
  const purgedInviteAttempts = Number(expiredAttemptsRow?.cnt || 0);
  if (purgedInviteAttempts > 0) {
    await db.run(`DELETE FROM match_pool_invite_attempts WHERE attempted_at <= ?`, [cutoff24h]);
  }

  // 4) 补齐官方热门城池（杭州单城统一试点，绝不新增空主题场，零机器人假人）
  const seededPools = await seedOfficialPools(db, nowMs);

  return respond(ctx, {
    ok: true,
    started_pools: startedPools,
    advanced_pools: advancedPools,
    ended_pools: endedPools,
    cancelled_pools: cancelledPools,
    purged_photos: purgedPhotos,
    purged_contacts: purgedContacts,
    purged_invite_attempts: purgedInviteAttempts,
    expired_waitlists: wlRelease.expiredCount,
    deadline_events_emitted: deadlineEventsEmitted,
    seeded_pools: seededPools,
  });
}

/* ==================== 主路由器：handleMatchPool ==================== */

async function requireAuth(ctx, db, getHeader, extraHeaders = null) {
  const auth = await authenticate(ctx, db, getHeader);
  if (!auth) {
    return {
      ok: false,
      response: errorJson(ctx, 401, "LOGIN_REQUIRED", "请先登录从简账号后再参与同城相亲池。", {}, extraHeaders),
    };
  }
  if (!auth.ok || auth.verified !== true) {
    return {
      ok: false,
      response: errorJson(
        ctx,
        auth.status || 401,
        auth.code || "AUTH_EXPIRED",
        auth.message || "登录状态已失效，请重新登录从简账号。",
        {},
        extraHeaders
      ),
    };
  }
  return { ok: true, auth };
}

function verifiedSubHash(auth) {
  return auth?.ok && auth.verified === true ? auth.subHash : "";
}

export async function handleMatchPool(ctx, db, method, path, deps = {}) {
  const {
    getQueryParams,
    getHeader,
    readJsonBody,
    extractAuthFromReq,
    extractJsonFromText,
    extractTextFromAiResponse,
    validateOfficialBaseUrl,
    normalizeModelSlug,
  } = deps;

  if (!db?.ready) {
    return errorJson(ctx, 503, "DATABASE_UNAVAILABLE", "相亲池数据库暂时不可用。");
  }

  // 2.1 GET /api/pool/list
  if (path === "/api/pool/list") {
    if (method !== "GET") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "该接口仅支持 GET 请求。");
    }
    const auth = await authenticate(ctx, db, getHeader);
    const user = verifiedSubHash(auth);
    return handlePoolList(ctx, db, user, getQueryParams(ctx.req));
  }

  // 2.16 GET /api/pool/funnel-metrics （免登录公开脱敏聚合，必须置于 /:pool_uid 之前）
  if (path === "/api/pool/funnel-metrics") {
    if (method !== "GET") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "漏斗统计仅支持 GET 请求。");
    }
    return handlePoolFunnelMetrics(ctx, db, getQueryParams(ctx.req));
  }

  // 2.15 异步候场队列路由（必须置于 /:pool_uid 之前）
  if (path === "/api/pool/waitlist/status") {
    if (method !== "GET") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "候场状态仅支持 GET 请求。");
    }
    const auth = await authenticate(ctx, db, getHeader);
    const user = verifiedSubHash(auth);
    return handleWaitlistStatus(ctx, db, user, getQueryParams(ctx.req));
  }
  if (path === "/api/pool/waitlist/join") {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "加入候场仅支持 POST 请求。");
    }
    const check = await requireAuth(ctx, db, getHeader);
    if (!check.ok) return check.response;
    const input = (await readJsonBody(ctx.req)) || {};
    return handleWaitlistJoin(ctx, db, check.auth, input);
  }
  if (path === "/api/pool/waitlist/confirm") {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "确认出席仅支持 POST 请求。");
    }
    const check = await requireAuth(ctx, db, getHeader);
    if (!check.ok) return check.response;
    const input = (await readJsonBody(ctx.req)) || {};
    return handleWaitlistConfirm(ctx, db, check.auth, input);
  }
  if (path === "/api/pool/waitlist/leave") {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "退出候场仅支持 POST 请求。");
    }
    const check = await requireAuth(ctx, db, getHeader);
    if (!check.ok) return check.response;
    const input = (await readJsonBody(ctx.req)) || {};
    return handleWaitlistLeave(ctx, db, check.auth, input);
  }

  // 2.2 POST /api/pool/create
  if (path === "/api/pool/create") {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "创建相亲池仅支持 POST 请求。");
    }
    const check = await requireAuth(ctx, db, getHeader);
    if (!check.ok) return check.response;
    const input = (await readJsonBody(ctx.req)) || {};
    return handlePoolCreate(ctx, db, check.auth, input);
  }

  // 2.2b POST /api/pool/resolve-invite （免登录可用，路由必须置于 /:pool_uid 之前）
  if (path === "/api/pool/resolve-invite") {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "口令直达仅支持 POST 请求。");
    }
    const auth = await authenticate(ctx, db, getHeader);
    const user = verifiedSubHash(auth);
    const input = (await readJsonBody(ctx.req)) || {};
    return handlePoolResolveInvite(ctx, db, user, input, getHeader);
  }

  // 2.10 POST /api/pool/:pool_uid/photos/:photo_uid/consume （严禁 GET，返回 405）
  const consumeMatch = /^\/api\/pool\/([^/]+)\/photos\/([^/]+)\/consume$/.exec(path);
  if (consumeMatch) {
    if (method !== "POST") {
      return errorJson(
        ctx,
        405,
        "METHOD_NOT_ALLOWED",
        "阅后即焚照片严禁 GET 直链访问，仅允许通过受控 POST 原子消费。",
        {},
        BURN_CONSUME_HEADERS
      );
    }
    const check = await requireAuth(ctx, db, getHeader, BURN_CONSUME_HEADERS);
    if (!check.ok) return check.response;
    return handlePoolPhotoConsume(ctx, db, check.auth, consumeMatch[1], consumeMatch[2]);
  }

  // 2.11 POST /api/pool/:pool_uid/photos/:photo_uid/security-event
  const secEventMatch = /^\/api\/pool\/([^/]+)\/photos\/([^/]+)\/security-event$/.exec(path);
  if (secEventMatch) {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "安全事件上报仅支持 POST 请求。");
    }
    const check = await requireAuth(ctx, db, getHeader);
    if (!check.ok) return check.response;
    const input = (await readJsonBody(ctx.req)) || {};
    return handlePoolPhotoSecurityEvent(ctx, db, check.auth, secEventMatch[1], secEventMatch[2], input);
  }

  // 2.9 POST /api/pool/:pool_uid/photos/upload
  const photoUploadMatch = /^\/api\/pool\/([^/]+)\/photos\/upload$/.exec(path);
  if (photoUploadMatch) {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "上传照片仅支持 POST 请求。");
    }
    const check = await requireAuth(ctx, db, getHeader);
    if (!check.ok) return check.response;
    const input = (await readJsonBody(ctx.req)) || {};
    return handlePoolPhotoUpload(ctx, db, check.auth, photoUploadMatch[1], input, {
      getHeader,
      extractAuthFromReq,
      extractJsonFromText,
      extractTextFromAiResponse,
      validateOfficialBaseUrl,
      normalizeModelSlug,
    });
  }

  // 2.13 POST /api/pool/:pool_uid/matches/:pair_uid/confirm
  const confirmMatch = /^\/api\/pool\/([^/]+)\/matches\/([^/]+)\/confirm$/.exec(path);
  if (confirmMatch) {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "确认牵手仅支持 POST 请求。");
    }
    const check = await requireAuth(ctx, db, getHeader);
    if (!check.ok) return check.response;
    const input = (await readJsonBody(ctx.req)) || {};
    return handlePoolMatchConfirm(ctx, db, check.auth, confirmMatch[1], confirmMatch[2], input);
  }

  // 2.14b POST /api/pool/:pool_uid/messages/:msg_uid/sync-treehole
  const syncTreeholeMatch = /^\/api\/pool\/([^/]+)\/messages\/([^/]+)\/sync-treehole$/.exec(path);
  if (syncTreeholeMatch) {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "脱敏同步至树洞仅支持 POST 请求。");
    }
    const check = await requireAuth(ctx, db, getHeader);
    if (!check.ok) return check.response;
    const input = (await readJsonBody(ctx.req)) || {};
    return handlePoolMessageSyncTreehole(ctx, db, check.auth, syncTreeholeMatch[1], syncTreeholeMatch[2], input);
  }

  // 2.2c, 2.4–2.8, 2.12, 2.14 POST /api/pool/:pool_uid/:action （置于 /:pool_uid 之前）
  const actionMatch = /^\/api\/pool\/([^/]+)\/(join|leave|start|advance|profile-update|rate|messages|invite)$/.exec(path);
  if (actionMatch) {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "该操作仅支持 POST 请求。");
    }
    const check = await requireAuth(ctx, db, getHeader);
    if (!check.ok) return check.response;
    const [, poolUid, action] = actionMatch;
    if (action === "leave") return handlePoolLeave(ctx, db, check.auth, poolUid);
    if (action === "start") return handlePoolStart(ctx, db, check.auth, poolUid);
    if (action === "advance") return handlePoolAdvance(ctx, db, check.auth, poolUid);
    const input = (await readJsonBody(ctx.req)) || {};
    if (action === "join") return handlePoolJoin(ctx, db, check.auth, poolUid, input, getHeader);
    if (action === "invite") return handlePoolInviteManage(ctx, db, check.auth, poolUid, input);
    if (action === "profile-update") return handlePoolProfileUpdate(ctx, db, check.auth, poolUid, input);
    if (action === "rate") return handlePoolRate(ctx, db, check.auth, poolUid, input);
    if (action === "messages") return handlePoolMessagePost(ctx, db, check.auth, poolUid, input);
  }

  // 2.3 GET /api/pool/:pool_uid
  const detailMatch = /^\/api\/pool\/([^/]+)$/.exec(path);
  if (detailMatch) {
    if (method !== "GET") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "获取相亲池详情仅支持 GET 请求。");
    }
    const auth = await authenticate(ctx, db, getHeader);
    const user = verifiedSubHash(auth);
    return handlePoolDetail(ctx, db, user, detailMatch[1]);
  }

  return errorJson(ctx, 404, "NOT_FOUND", "未找到对应的同城相亲池路由。");
}
