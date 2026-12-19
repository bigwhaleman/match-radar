// 寻缘雷达 MatchRadar V5.17.0：「我的」个人中心聚合、站内账号档案（user_profiles）、100% 脱敏站内/推送事件（user_events）与跟进同步（user_follows）
// 零外部 npm 依赖，纯 ES Module，严格适配 oc-site Fullstack Worker (SQLite db.exec/run/get/query)
// 核心红线：
// 1) 4 类可行动推送事件 push_title / push_body 严格由服务端硬编码模板生成，绝不含「相亲、寻缘、场次名、城市、昵称、座号、微信」；
// 2) 未双方确认 exchanged 前，/api/me/summary 严禁透出任何对方联系方式；
// 3) 所有接口均强制登录态与 Cache-Control: private, no-store；masked_sub 仅对本人返回。

import {
  authenticate,
  cleanFields,
  hash,
  hasReservedNickname,
  hasObfuscatedContactPii,
} from "./treehole.mjs";
import {
  checkImmediateContentPolicy,
  runInDbTransaction,
} from "./treehole-moderation.mjs";

const NO_STORE_HEADERS = Object.freeze({
  "Cache-Control": "private, no-store",
});

const GENERIC_PLATFORM_NAMES = new Set([
  "从简用户",
  "从简账号",
  "用户",
  "游客",
  "guest",
  "user",
]);

const MEMBER_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

const DEFAULT_NICKNAME_WORDS = Object.freeze([
  "清风来信",
  "星河漫步",
  "秋日晴空",
  "晚风微甜",
  "浅夏听雨",
  "素笺留白",
  "山海赴约",
  "半夏微凉",
  "云端拾光",
  "微风拂柳",
  "沐光而行",
  "松间明月",
  "竹影清茶",
  "朝露青禾",
  "归舟听浪",
  "花开半夏",
  "月色入怀",
  "南风知意",
  "晴川微雨",
  "浮云小筑",
  "静水深流",
  "暖阳如初",
  "青空纸鸢",
  "长风万里",
  "暮色星辰",
  "初见未晚",
  "微光同行",
  "疏影横斜",
]);

const ROUND_DEADLINE_SOON_MS = 3 * 60 * 1000;
const CONVERTED_WAITLIST_LOOKBACK_MS = 24 * 3600 * 1000;
const ALLOWED_FOLLOW_STATUSES = new Set([
  "interested",
  "contacted",
  "met",
  "paused",
  "skipped",
  "archived",
  "removed",
]);

// 严格硬编码脱敏模板：严禁拼接动态城市、场次名、昵称、座号或「相亲」「寻缘」字样
export const ACTIONABLE_EVENT_TEMPLATES = Object.freeze({
  pool_ready_confirm: Object.freeze({
    push_title: "新提醒",
    push_body: "你有一项待确认，请在截止前查看",
  }),
  round_deadline_soon: Object.freeze({
    push_title: "新提醒",
    push_body: "当前有一项进行中的互动即将截止，请及时处理",
  }),
  mutual_match_pending: Object.freeze({
    push_title: "新提醒",
    push_body: "你收到一条新的双向确认提醒，请查看处理",
  }),
  pool_cancelled: Object.freeze({
    push_title: "新提醒",
    push_body: "你关注的一项活动状态已更新，可查看后续安排",
  }),
  report_resolved: Object.freeze({
    push_title: "新提醒",
    push_body: "你的反馈已有处理结果，请在站内查看",
  }),
});

const str = (v) => (typeof v === "string" ? v.trim() : "");
const charLen = (s) => Array.from(str(s)).length;
const randomHex = (bytes = 12) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");

const respond = (ctx, data, status = 200) => ctx.json(data, status, NO_STORE_HEADERS);
const errorJson = (ctx, status, code, message, extra = {}) =>
  respond(ctx, { ok: false, code, message, ...extra }, status);

function maskContactValue(raw) {
  const s = str(raw);
  if (!s) return "";
  const chars = Array.from(s);
  if (chars.length <= 2) return "*".repeat(chars.length);
  if (chars.length <= 5) return `${chars[0]}***${chars[chars.length - 1]}`;
  return `${chars.slice(0, 3).join("")}***${chars.slice(-2).join("")}`;
}

function seatLabel(gender, seatNo) {
  return `${gender === "M" ? "男" : "女"} ${Number(seatNo)} 号`;
}

function safeParseJsonArray(raw) {
  try {
    const arr = JSON.parse(String(raw || "[]"));
    return Array.isArray(arr) ? arr.map((x) => str(String(x || ""))).filter(Boolean) : [];
  } catch {
    return [];
  }
}

/* ==================== 站内账号 ID 与自定义昵称体系（V5.17.0） ==================== */

export function maskAccountSub(rawSub) {
  const s = str(rawSub);
  if (!s) return "";
  const chars = Array.from(s);
  if (chars.length > 10) {
    return `${chars.slice(0, 6).join("")}…${chars.slice(-4).join("")}`;
  }
  if (chars.length >= 5) {
    return `${chars.slice(0, 3).join("")}…${chars.slice(-2).join("")}`;
  }
  if (chars.length >= 2) {
    return `${chars[0]}…${chars[chars.length - 1]}`;
  }
  return "*";
}

function normalizeNicknameRaw(raw) {
  return str(raw)
    .replace(/[\u200B-\u200D\uFEFF\p{Cf}]/gu, "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function isGenericPlatformName(name) {
  const s = normalizeNicknameRaw(name).toLowerCase();
  if (!s) return true;
  return GENERIC_PLATFORM_NAMES.has(s);
}

function validateCustomNickname(raw) {
  const cleanedRaw = normalizeNicknameRaw(raw);
  const len = Array.from(cleanedRaw).length;
  if (len < 2 || len > 16) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_NICKNAME",
      message: "站内昵称须为 2–16 个字符。",
    };
  }
  // M5：统一保留名检查（先 NFKC + 去格式/零宽/标点分隔符，覆盖「每日话题」等官方称谓）
  if (hasReservedNickname(raw) || hasReservedNickname(cleanedRaw)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_NICKNAME",
      message: "昵称不可包含官方、版主、每日话题、站长、管理员、客服或平台名称等保留称谓。",
    };
  }
  // M5：拦截分隔符拆分手机号/QQ/微信号及中文数字连写号码
  if (hasObfuscatedContactPii(raw) || hasObfuscatedContactPii(cleanedRaw)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_NICKNAME",
      message: "昵称不可包含手机号、微信号、QQ 或邮箱。",
    };
  }
  const policy = checkImmediateContentPolicy({ alias: cleanedRaw });
  if (policy.blocked) {
    return {
      ok: false,
      status: 400,
      code: "CONTENT_POLICY_BLOCKED",
      message: policy.reason,
    };
  }
  const cleaned = cleanFields({ alias: cleanedRaw });
  if (!cleaned) {
    return {
      ok: false,
      status: 400,
      code: "BLOCKED_DOMAIN",
      message: "昵称含禁止引流的商业婚恋域名。",
    };
  }
  if (cleaned.redacted || cleaned.alias.includes("[已脱敏]")) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_NICKNAME",
      message: "昵称不可包含手机号、微信号、QQ 或邮箱。",
    };
  }
  const finalName = normalizeNicknameRaw(cleaned.alias);
  const finalLen = Array.from(finalName).length;
  if (finalLen < 2 || finalLen > 16) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_NICKNAME",
      message: "站内昵称须为 2–16 个字符。",
    };
  }
  return { ok: true, nickname: finalName };
}

function deriveMemberCodeFromHex(hexHash) {
  const h = str(hexHash).toLowerCase();
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    const pair = h.slice(i * 2, i * 2 + 2);
    const val = parseInt(pair || "0", 16) || 0;
    suffix += MEMBER_CODE_ALPHABET[val % MEMBER_CODE_ALPHABET.length];
  }
  return `MR-${suffix}`;
}

function deriveDefaultNicknameFromHash(userSubHash) {
  const h = str(userSubHash).toLowerCase();
  const wordSeed = parseInt(h.slice(12, 16) || "0", 16) || 0;
  const word = DEFAULT_NICKNAME_WORDS[wordSeed % DEFAULT_NICKNAME_WORDS.length];
  let suffix = "";
  for (let i = 0; i < 4; i++) {
    const pair = h.slice(16 + i * 2, 18 + i * 2);
    const val = parseInt(pair || "0", 16) || 0;
    suffix += MEMBER_CODE_ALPHABET[val % MEMBER_CODE_ALPHABET.length];
  }
  return `${word}·${suffix}`;
}

async function pickInitialNickname(db, userSubHash, authDisplayName) {
  // 1) 非泛称平台展示名优先
  if (!isGenericPlatformName(authDisplayName)) {
    const check = validateCustomNickname(authDisplayName);
    if (check.ok) return check.nickname;
  }

  // 2) 其次沿用近期在 match_pool_waitlist / match_pool_members 填写的合法 alias
  const recentAliases = [];
  try {
    const wl = await db.get(
      `SELECT alias, updated_at FROM match_pool_waitlist
       WHERE user_sub_hash = ? AND alias <> ''
       ORDER BY updated_at DESC, id DESC LIMIT 1`,
      [userSubHash]
    );
    if (wl?.alias) recentAliases.push({ alias: wl.alias, updatedAt: String(wl.updated_at || "") });
  } catch (_) {}
  try {
    const mem = await db.get(
      `SELECT alias, updated_at FROM match_pool_members
       WHERE user_sub_hash = ? AND alias <> ''
       ORDER BY updated_at DESC, id DESC LIMIT 1`,
      [userSubHash]
    );
    if (mem?.alias) recentAliases.push({ alias: mem.alias, updatedAt: String(mem.updated_at || "") });
  } catch (_) {}

  recentAliases.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const item of recentAliases) {
    if (!isGenericPlatformName(item.alias)) {
      const check = validateCustomNickname(item.alias);
      if (check.ok) return check.nickname;
    }
  }

  // 3) 确定性温和中文昵称·4位后缀
  return deriveDefaultNicknameFromHash(userSubHash);
}

function formatProfileOutput(row, auth) {
  const computedMasked = maskAccountSub(auth?.sub || "");
  return {
    account_owner_key: String(row.user_sub_hash || "").trim(),
    member_code: row.member_code,
    masked_sub: row.masked_sub || computedMasked,
    nickname: row.nickname,
    is_custom_nickname: Boolean(Number(row.is_custom_nickname || 0)),
    platform_name: str(auth?.platformName || auth?.displayName) || "从简用户",
    updated_at: row.updated_at,
  };
}

function classifyProfileUniqueError(err) {
  const msg = String(err?.message || err || "");
  if (/UNIQUE constraint failed:\s*user_profiles\.member_code/i.test(msg)) {
    return "member_code";
  }
  if (
    /UNIQUE constraint failed:\s*user_profiles\.user_sub_hash|PRIMARY KEY constraint failed|SQLITE_CONSTRAINT_PRIMARYKEY/i.test(
      msg
    )
  ) {
    return "user_sub_hash";
  }
  return "";
}

export async function ensureUserProfile(db, auth) {
  const rawSub = str(auth?.sub);
  const userSubHash = str(auth?.subHash) || (rawSub ? await hash(rawSub) : "");
  const computedMasked = maskAccountSub(rawSub);
  const nowIso = new Date().toISOString();

  if (!db?.ready || !userSubHash) {
    throw new Error("PROFILE_STORE_UNAVAILABLE");
  }

  let existing = await db.get(
    `SELECT user_sub_hash, member_code, masked_sub, nickname, is_custom_nickname, created_at, updated_at
     FROM user_profiles WHERE user_sub_hash = ?`,
    [userSubHash]
  );
  if (existing) {
    if (!existing.masked_sub && computedMasked) {
      try {
        await db.run(
          `UPDATE user_profiles SET masked_sub = ? WHERE user_sub_hash = ? AND masked_sub = ''`,
          [computedMasked, userSubHash]
        );
        existing = { ...existing, masked_sub: computedMasked };
      } catch (_) {}
    }
    return formatProfileOutput(existing, auth);
  }

  const initialNickname = await pickInitialNickname(db, userSubHash, auth?.displayName);
  for (let attempt = 0; attempt < 12; attempt++) {
    const seedHex =
      attempt === 0
        ? userSubHash
        : attempt < 10
          ? await hash(`${userSubHash}:mr_code:${attempt}`)
          : randomHex(16);
    const memberCode = deriveMemberCodeFromHex(seedHex);
    try {
      await db.run(
        `INSERT INTO user_profiles(
          user_sub_hash, member_code, masked_sub, nickname, is_custom_nickname, created_at, updated_at
        ) VALUES(?, ?, ?, ?, 0, ?, ?)`,
        [userSubHash, memberCode, computedMasked, initialNickname, nowIso, nowIso]
      );
      const created = await db.get(
        `SELECT user_sub_hash, member_code, masked_sub, nickname, is_custom_nickname, created_at, updated_at
         FROM user_profiles WHERE user_sub_hash = ?`,
        [userSubHash]
      );
      if (created) {
        return formatProfileOutput(created, auth);
      }
      throw new Error("PROFILE_INSERT_UNVERIFIED");
    } catch (err) {
      // L1：精确区分 user_sub_hash 并发建档冲突与 member_code 撞车；其余 DB/约束错误直接抛出绝不掩盖
      const kind = classifyProfileUniqueError(err);
      if (kind === "user_sub_hash") {
        const raced = await db.get(
          `SELECT user_sub_hash, member_code, masked_sub, nickname, is_custom_nickname, created_at, updated_at
           FROM user_profiles WHERE user_sub_hash = ?`,
          [userSubHash]
        );
        if (raced) {
          return formatProfileOutput(raced, auth);
        }
        throw err;
      }
      if (kind === "member_code") {
        continue;
      }
      throw err;
    }
  }

  // L1：重试耗尽严禁返回未落库编号，直接抛错
  throw new Error("PROFILE_CREATE_FAILED");
}

/* ==================== 数据库建表 ==================== */

export async function ensureMeTables(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS user_profiles (
      user_sub_hash TEXT PRIMARY KEY,
      member_code TEXT UNIQUE NOT NULL,
      masked_sub TEXT NOT NULL DEFAULT '',
      nickname TEXT NOT NULL DEFAULT '',
      is_custom_nickname INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_up_member_code ON user_profiles(member_code);

    CREATE TABLE IF NOT EXISTS user_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_uid TEXT UNIQUE NOT NULL,
      user_sub_hash TEXT NOT NULL,
      event_type TEXT NOT NULL,
      target_type TEXT NOT NULL DEFAULT '',
      target_uid TEXT NOT NULL DEFAULT '',
      push_title TEXT NOT NULL,
      push_body TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      read_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ue_user_read_created
      ON user_events(user_sub_hash, is_read, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ue_dedup
      ON user_events(user_sub_hash, event_type, target_uid);

    CREATE TABLE IF NOT EXISTS user_follows (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_sub_hash TEXT NOT NULL,
      candidate_fp TEXT NOT NULL,
      follow_status TEXT NOT NULL DEFAULT 'interested',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_sub_hash, candidate_fp)
    );
    CREATE INDEX IF NOT EXISTS idx_uf_user_updated
      ON user_follows(user_sub_hash, updated_at DESC);
  `);
}

/* ==================== 事件写入与轮次即将截止巡检 ==================== */

export async function emitUserEvent(
  db,
  { userSubHash, eventType, targetType = "", targetUid = "", dedup = false, nowIso = new Date().toISOString() } = {}
) {
  const user = str(userSubHash);
  const type = str(eventType);
  if (!db?.ready || !user || !Object.hasOwn(ACTIONABLE_EVENT_TEMPLATES, type)) {
    return null;
  }
  const tpl = ACTIONABLE_EVENT_TEMPLATES[type];
  const tType = str(targetType).slice(0, 40);
  const tUid = str(targetUid).slice(0, 80);

  if (dedup && tUid) {
    const existing = await db.get(
      `SELECT event_uid FROM user_events
       WHERE user_sub_hash = ? AND event_type = ? AND target_uid = ?
       LIMIT 1`,
      [user, type, tUid]
    );
    if (existing?.event_uid) {
      return existing.event_uid;
    }
  }

  const eventUid = "ue_" + randomHex(12);
  await db.run(
    `INSERT INTO user_events(
      event_uid, user_sub_hash, event_type, target_type, target_uid,
      push_title, push_body, is_read, read_at, created_at
    ) VALUES(?, ?, ?, ?, ?, ?, ?, 0, '', ?)`,
    [eventUid, user, type, tType, tUid, tpl.push_title, tpl.push_body, nowIso]
  );
  return eventUid;
}

export async function checkAndEmitRoundDeadlineSoonEvents(
  db,
  { poolId = 0, userSubHash = "", nowMs = Date.now() } = {}
) {
  if (!db?.ready) return 0;
  const nowIso = new Date(nowMs).toISOString();
  const soonCutoffIso = new Date(nowMs + ROUND_DEADLINE_SOON_MS).toISOString();

  let pools = [];
  if (Number(poolId) > 0) {
    const one = await db.get(
      `SELECT id, pool_uid, current_round, round_ends_at
       FROM match_pools
       WHERE id = ?
         AND status IN ('round_1', 'round_2', 'round_3')
         AND round_ends_at <> ''
         AND round_ends_at > ?
         AND round_ends_at <= ?`,
      [Number(poolId), nowIso, soonCutoffIso]
    );
    if (one?.id) pools = [one];
  } else if (userSubHash) {
    pools = await db.query(
      `SELECT DISTINCT p.id, p.pool_uid, p.current_round, p.round_ends_at
       FROM match_pools p
       JOIN match_pool_members m ON m.pool_id = p.id
       WHERE m.user_sub_hash = ?
         AND m.status = 'active'
         AND p.status IN ('round_1', 'round_2', 'round_3')
         AND p.round_ends_at <> ''
         AND p.round_ends_at > ?
         AND p.round_ends_at <= ?`,
      [userSubHash, nowIso, soonCutoffIso]
    );
  } else {
    pools = await db.query(
      `SELECT id, pool_uid, current_round, round_ends_at
       FROM match_pools
       WHERE status IN ('round_1', 'round_2', 'round_3')
         AND round_ends_at <> ''
         AND round_ends_at > ?
         AND round_ends_at <= ?`,
      [nowIso, soonCutoffIso]
    );
  }

  let emitted = 0;
  for (const p of pools) {
    const roundNo = Number(p.current_round || 0);
    if (roundNo < 1) continue;

    const members = await db.query(
      `SELECT id, user_sub_hash, gender
       FROM match_pool_members
       WHERE pool_id = ? AND status = 'active'`,
      [p.id]
    );
    if (!members.length) continue;

    const males = members.filter((m) => m.gender === "M");
    const females = members.filter((m) => m.gender === "F");
    if (!males.length || !females.length) continue;

    const targetMembers = userSubHash
      ? members.filter((m) => m.user_sub_hash === userSubHash)
      : members;

    const dedupKey = `${p.pool_uid}:r${roundNo}`;
    for (const m of targetMembers) {
      const opps = m.gender === "M" ? females : males;
      // 剔除与本人存在双向拉黑关系的异性，仅统计可评分目标
      let blockedSet = new Set();
      try {
        const bRows = await db.query(
          `SELECT blocker_sub_hash, blocked_sub_hash
           FROM user_blocks
           WHERE blocker_sub_hash = ? OR blocked_sub_hash = ?`,
          [m.user_sub_hash, m.user_sub_hash]
        );
        for (const br of bRows) {
          const other = br.blocker_sub_hash === m.user_sub_hash ? br.blocked_sub_hash : br.blocker_sub_hash;
          if (other) blockedSet.add(other);
        }
      } catch (_) {}

      const rateableOppIds = opps
        .filter((o) => !blockedSet.has(o.user_sub_hash))
        .map((o) => o.id);
      if (!rateableOppIds.length) continue;

      const placeholders = rateableOppIds.map(() => "?").join(",");
      const ratedRow = await db.get(
        `SELECT COUNT(DISTINCT target_member_id) AS cnt
         FROM match_pool_ratings
         WHERE pool_id = ? AND round_no = ? AND rater_member_id = ?
           AND target_member_id IN (${placeholders})`,
        [p.id, roundNo, m.id, ...rateableOppIds]
      );
      if (Number(ratedRow?.cnt || 0) >= rateableOppIds.length) continue;

      const existing = await db.get(
        `SELECT event_uid FROM user_events
         WHERE user_sub_hash = ? AND event_type = 'round_deadline_soon' AND target_uid = ?
         LIMIT 1`,
        [m.user_sub_hash, dedupKey]
      );
      if (existing?.event_uid) continue;

      const created = await emitUserEvent(db, {
        userSubHash: m.user_sub_hash,
        eventType: "round_deadline_soon",
        targetType: "pool_round",
        targetUid: dedupKey,
        dedup: true,
        nowIso,
      });
      if (created) emitted += 1;
    }
  }
  return emitted;
}

/* ==================== 鉴权与接口处理 ==================== */

async function requireAuth(ctx, db, getHeader) {
  const auth = await authenticate(ctx, db, getHeader);
  if (!auth) {
    return {
      ok: false,
      response: errorJson(ctx, 401, "LOGIN_REQUIRED", "请先登录从简账号后再访问个人中心。"),
    };
  }
  if (!auth.ok || auth.verified !== true) {
    return {
      ok: false,
      response: errorJson(
        ctx,
        auth.status || 401,
        auth.code || "AUTH_EXPIRED",
        auth.message || "登录状态已失效，请重新登录从简账号。"
      ),
    };
  }
  return { ok: true, auth };
}

async function releaseUserExpiredWaitlistIfNeeded(db, userSubHash, nowIso) {
  try {
    const expiredMine = await db.query(
      `SELECT id, batch_uid FROM match_pool_waitlist
       WHERE user_sub_hash = ? AND status = 'confirm_pending'
         AND confirm_deadline_at <> '' AND confirm_deadline_at <= ?`,
      [userSubHash, nowIso]
    );
    if (!expiredMine.length) return;
    const batches = new Set();
    for (const row of expiredMine) {
      if (row.batch_uid) batches.add(row.batch_uid);
      await db.run(
        `UPDATE match_pool_waitlist
         SET status = 'expired', batch_uid = '', confirm_deadline_at = '', updated_at = ?
         WHERE id = ? AND status = 'confirm_pending'`,
        [nowIso, row.id]
      );
    }
    for (const batchUid of batches) {
      await db.run(
        `UPDATE match_pool_waitlist
         SET status = 'expired', batch_uid = '', confirm_deadline_at = '', updated_at = ?
         WHERE batch_uid = ? AND status = 'confirm_pending'
           AND confirm_deadline_at <> '' AND confirm_deadline_at <= ?`,
        [nowIso, batchUid, nowIso]
      );
      await db.run(
        `UPDATE match_pool_waitlist
         SET status = 'waiting', batch_uid = '', confirm_deadline_at = '', confirmed_at = '', updated_at = ?
         WHERE batch_uid = ? AND status = 'confirmed'`,
        [nowIso, batchUid]
      );
    }
  } catch (_) {}
}

async function handleMeProfileGet(ctx, db, auth) {
  const profile = await ensureUserProfile(db, auth);
  return respond(ctx, {
    ok: true,
    profile,
  });
}

async function handleMeProfileUpdate(ctx, db, auth, input) {
  const check = validateCustomNickname(input?.nickname);
  if (!check.ok) {
    return errorJson(ctx, check.status, check.code, check.message);
  }

  try {
    await ensureUserProfile(db, auth);
  } catch (_) {
    return errorJson(ctx, 500, "PROFILE_UPDATE_FAILED", "站内账号档案初始化失败，请稍后重试。");
  }

  const nowIso = new Date().toISOString();
  const userSubHash = auth.subHash;
  const rawSub = str(auth?.sub);
  let updatedRow = null;
  try {
    // L1 + R4：更新 user_profiles 与同步 treehole_auth_cache.display_name 纳入同一原子事务（全程使用 tx 绝不自锁）
    updatedRow = await runInDbTransaction(db, async (tx) => {
      const row = await tx.get(
        `UPDATE user_profiles
         SET nickname = ?, is_custom_nickname = 1, updated_at = ?
         WHERE user_sub_hash = ?
         RETURNING user_sub_hash, member_code, masked_sub, nickname, is_custom_nickname, created_at, updated_at`,
        [check.nickname, nowIso, userSubHash]
      );
      if (!row || row.nickname !== check.nickname || Number(row.is_custom_nickname || 0) !== 1) {
        throw new Error("PROFILE_UPDATE_NOT_APPLIED");
      }
      if (rawSub) {
        await tx.run(
          `UPDATE treehole_auth_cache SET display_name = ? WHERE user_sub = ?`,
          [row.nickname, rawSub]
        );
      }
      return row;
    });
  } catch (_) {
    return errorJson(ctx, 500, "PROFILE_UPDATE_FAILED", "站内昵称保存失败，请稍后重试。");
  }

  return respond(ctx, {
    ok: true,
    profile: formatProfileOutput(updatedRow, auth),
    message: "站内昵称已更新",
  });
}

async function handleMeSummary(ctx, db, auth) {
  const userSubHash = auth.subHash;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const lookback24hIso = new Date(nowMs - CONVERTED_WAITLIST_LOOKBACK_MS).toISOString();

  const profile = await ensureUserProfile(db, auth);
  await releaseUserExpiredWaitlistIfNeeded(db, userSubHash, nowIso);
  await checkAndEmitRoundDeadlineSoonEvents(db, { userSubHash, nowMs });

  // 1) 我的候场状态
  let myWaitlist = null;
  let wlRow = await db.get(
    `SELECT waitlist_uid, city, gender, alias, status, preferred_slots_json,
            subscribe_next_pool, batch_uid, confirm_deadline_at, confirmed_at,
            converted_pool_uid, created_at, updated_at
     FROM match_pool_waitlist
     WHERE user_sub_hash = ? AND status IN ('waiting', 'confirm_pending', 'confirmed')
     ORDER BY id DESC LIMIT 1`,
    [userSubHash]
  );
  if (!wlRow) {
    wlRow = await db.get(
      `SELECT waitlist_uid, city, gender, alias, status, preferred_slots_json,
              subscribe_next_pool, batch_uid, confirm_deadline_at, confirmed_at,
              converted_pool_uid, created_at, updated_at
       FROM match_pool_waitlist
       WHERE user_sub_hash = ? AND status = 'converted' AND updated_at >= ?
       ORDER BY id DESC LIMIT 1`,
      [userSubHash, lookback24hIso]
    );
  }
  if (wlRow) {
    myWaitlist = {
      waitlist_uid: wlRow.waitlist_uid,
      city: wlRow.city,
      gender: wlRow.gender,
      alias: wlRow.alias,
      status: wlRow.status,
      preferred_slots: safeParseJsonArray(wlRow.preferred_slots_json),
      subscribe_next_pool: Boolean(Number(wlRow.subscribe_next_pool || 0)),
      batch_uid: wlRow.batch_uid || "",
      confirm_deadline_at: wlRow.confirm_deadline_at || "",
      confirmed_at: wlRow.confirmed_at || "",
      converted_pool_uid: wlRow.converted_pool_uid || "",
      created_at: wlRow.created_at,
      updated_at: wlRow.updated_at,
    };
  }

  // 2) 我参与中的相亲池（优先 active，其次近期 matched_exited 且保留期内）
  let myActivePool = null;
  let poolRow = await db.get(
    `SELECT p.id AS pool_id, p.pool_uid, p.city, p.title, p.status AS pool_status,
            p.current_round, p.scheduled_start_at, p.round_ends_at,
            m.id AS member_id, m.member_uid, m.gender, m.seat_no, m.status AS member_status
     FROM match_pool_members m
     JOIN match_pools p ON p.id = m.pool_id
     WHERE m.user_sub_hash = ?
       AND m.status = 'active'
       AND p.status IN ('recruiting', 'round_1', 'round_2', 'round_3')
     ORDER BY m.id DESC LIMIT 1`,
    [userSubHash]
  );
  if (!poolRow) {
    poolRow = await db.get(
      `SELECT p.id AS pool_id, p.pool_uid, p.city, p.title, p.status AS pool_status,
              p.current_round, p.scheduled_start_at, p.round_ends_at,
              m.id AS member_id, m.member_uid, m.gender, m.seat_no, m.status AS member_status
       FROM match_pool_members m
       JOIN match_pools p ON p.id = m.pool_id
       WHERE m.user_sub_hash = ?
         AND m.status = 'matched_exited'
         AND p.expires_at > ?
       ORDER BY m.id DESC LIMIT 1`,
      [userSubHash, nowIso]
    );
  }
  if (poolRow) {
    myActivePool = {
      pool_uid: poolRow.pool_uid,
      city: poolRow.city,
      title: poolRow.title,
      status: poolRow.pool_status,
      current_round: Number(poolRow.current_round || 0),
      scheduled_start_at: poolRow.scheduled_start_at || "",
      round_ends_at: poolRow.round_ends_at || "",
      member_uid: poolRow.member_uid,
      seat_label: seatLabel(poolRow.gender, poolRow.seat_no),
      my_status: poolRow.member_status,
    };
  }

  // 3) 双向拉黑集合（用于过滤 pending_mutual_matches）
  const blockedSet = new Set();
  const blockRows = await db.query(
    `SELECT blocker_sub_hash, blocked_sub_hash FROM user_blocks
     WHERE blocker_sub_hash = ? OR blocked_sub_hash = ?`,
    [userSubHash, userSubHash]
  );
  for (const br of blockRows) {
    const other = br.blocker_sub_hash === userSubHash ? br.blocked_sub_hash : br.blocker_sub_hash;
    if (other) blockedSet.add(other);
  }

  // 4) 待确认双向心动（严禁返回对方联系方式！）
  const pendingMutualMatches = [];
  const pendingRows = await db.query(
    `SELECT mm.pair_uid, mm.round_no, mm.status,
            mm.male_member_id, mm.female_member_id,
            mm.male_score, mm.female_score,
            mm.male_confirmed, mm.female_confirmed,
            mm.male_decision, mm.female_decision,
            mm.male_contact_value, mm.female_contact_value,
            mm.updated_at,
            p.pool_uid, p.title AS pool_title,
            me.id AS my_member_id,
            partner.member_uid AS partner_member_uid,
            partner.user_sub_hash AS partner_sub_hash,
            partner.gender AS partner_gender,
            partner.seat_no AS partner_seat_no,
            partner.alias AS partner_alias,
            partner.age AS partner_age,
            partner.occupation AS partner_occupation
     FROM match_pool_matches mm
     JOIN match_pools p ON p.id = mm.pool_id
     JOIN match_pool_members me ON (me.id = mm.male_member_id OR me.id = mm.female_member_id)
       AND me.user_sub_hash = ? AND me.status = 'active'
     JOIN match_pool_members partner ON partner.id = CASE
       WHEN me.id = mm.male_member_id THEN mm.female_member_id
       ELSE mm.male_member_id
     END AND partner.status = 'active'
     WHERE mm.status = 'pending_confirm'
       AND p.status IN ('recruiting', 'round_1', 'round_2', 'round_3')
     ORDER BY mm.updated_at DESC
     LIMIT 20`,
    [userSubHash]
  );

  for (const r of pendingRows) {
    if (blockedSet.has(r.partner_sub_hash)) continue;
    const isMale = r.my_member_id === r.male_member_id;
    const myDecision = str(isMale ? r.male_decision : r.female_decision) ||
      (Number(isMale ? r.male_confirmed : r.female_confirmed) === 1 ? "exchange" : "");
    const partnerDecision = str(isMale ? r.female_decision : r.male_decision) ||
      (Number(isMale ? r.female_confirmed : r.male_confirmed) === 1 ? "exchange" : "");
    const myContactRaw = isMale ? r.male_contact_value : r.female_contact_value;
    pendingMutualMatches.push({
      pair_uid: r.pair_uid,
      pool_uid: r.pool_uid,
      pool_title: r.pool_title,
      round_no: Number(r.round_no || 1),
      status: r.status,
      partner_member_uid: r.partner_member_uid,
      partner_seat_label: seatLabel(r.partner_gender, r.partner_seat_no),
      partner_alias: r.partner_alias,
      partner_age: Number(r.partner_age || 0),
      partner_occupation: r.partner_occupation || "",
      my_score: Number(isMale ? r.male_score : r.female_score),
      partner_score: Number(isMale ? r.female_score : r.male_score),
      i_decided: Boolean(myDecision),
      partner_decided: Boolean(partnerDecision),
      my_decision: myDecision,
      my_contact_masked: maskContactValue(myContactRaw),
      i_confirmed: myDecision === "exchange",
      partner_confirmed: partnerDecision === "exchange",
      updated_at: r.updated_at,
    });
  }

  // 5) 各项聚合计数
  const unreadRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM user_events WHERE user_sub_hash = ? AND is_read = 0`,
    [userSubHash]
  );
  const reportsRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM user_reports WHERE reporter_sub_hash = ?`,
    [userSubHash]
  );
  const blocksRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM user_blocks WHERE blocker_sub_hash = ?`,
    [userSubHash]
  );
  const followsRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM user_follows WHERE user_sub_hash = ?`,
    [userSubHash]
  );

  return respond(ctx, {
    ok: true,
    profile,
    my_waitlist: myWaitlist,
    my_active_pool: myActivePool,
    pending_mutual_matches: pendingMutualMatches,
    unread_event_count: Number(unreadRow?.cnt || 0),
    my_reports_count: Number(reportsRow?.cnt || 0),
    my_blocks_count: Number(blocksRow?.cnt || 0),
    follows_count: Number(followsRow?.cnt || 0),
  });
}

async function handleMeEventsGet(ctx, db, userSubHash, query) {
  const unreadOnly = query?.unread_only === "1" || query?.unread_only === "true";
  const rawLimit = Number(query?.limit);
  const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, 100) : 30;

  await checkAndEmitRoundDeadlineSoonEvents(db, { userSubHash, nowMs: Date.now() });

  const unreadRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM user_events WHERE user_sub_hash = ? AND is_read = 0`,
    [userSubHash]
  );

  const where = ["user_sub_hash = ?"];
  const params = [userSubHash];
  if (unreadOnly) {
    where.push("is_read = 0");
  }
  const rows = await db.query(
    `SELECT event_uid, event_type, target_type, target_uid,
            push_title, push_body, is_read, read_at, created_at
     FROM user_events
     WHERE ${where.join(" AND ")}
     ORDER BY created_at DESC, id DESC
     LIMIT ?`,
    [...params, limit]
  );

  return respond(ctx, {
    ok: true,
    unread_count: Number(unreadRow?.cnt || 0),
    events: rows.map((r) => ({
      event_uid: r.event_uid,
      event_type: r.event_type,
      target_type: r.target_type || "",
      target_uid: r.target_uid || "",
      push_title: r.push_title,
      push_body: r.push_body,
      is_read: Boolean(Number(r.is_read || 0)),
      read_at: r.read_at || "",
      created_at: r.created_at,
    })),
  });
}

async function handleMeEventsRead(ctx, db, userSubHash, input) {
  const nowIso = new Date().toISOString();
  const markAll = input?.all === true || input?.all === 1 || input?.all === "1";
  let markedCount = 0;

  if (markAll) {
    const cntRow = await db.get(
      `SELECT COUNT(*) AS cnt FROM user_events WHERE user_sub_hash = ? AND is_read = 0`,
      [userSubHash]
    );
    markedCount = Number(cntRow?.cnt || 0);
    if (markedCount > 0) {
      await db.run(
        `UPDATE user_events SET is_read = 1, read_at = ? WHERE user_sub_hash = ? AND is_read = 0`,
        [nowIso, userSubHash]
      );
    }
  } else {
    const rawUids = Array.isArray(input?.event_uids) ? input.event_uids : [];
    const uids = [];
    for (const raw of rawUids) {
      const s = str(String(raw || ""));
      if (s && s.length <= 80 && /^[A-Za-z0-9_-]+$/.test(s) && !uids.includes(s)) {
        uids.push(s);
        if (uids.length >= 100) break;
      }
    }
    if (!uids.length) {
      return errorJson(ctx, 400, "INVALID_INPUT", "请传入有效的 event_uids 列表或指定 all: true。");
    }
    const placeholders = uids.map(() => "?").join(",");
    const cntRow = await db.get(
      `SELECT COUNT(*) AS cnt FROM user_events
       WHERE user_sub_hash = ? AND is_read = 0 AND event_uid IN (${placeholders})`,
      [userSubHash, ...uids]
    );
    markedCount = Number(cntRow?.cnt || 0);
    if (markedCount > 0) {
      await db.run(
        `UPDATE user_events SET is_read = 1, read_at = ?
         WHERE user_sub_hash = ? AND is_read = 0 AND event_uid IN (${placeholders})`,
        [nowIso, userSubHash, ...uids]
      );
    }
  }

  const remainRow = await db.get(
    `SELECT COUNT(*) AS cnt FROM user_events WHERE user_sub_hash = ? AND is_read = 0`,
    [userSubHash]
  );

  return respond(ctx, {
    ok: true,
    marked_count: markedCount,
    unread_count: Number(remainRow?.cnt || 0),
  });
}

async function handleMeFollowsGet(ctx, db, userSubHash) {
  const rows = await db.query(
    `SELECT candidate_fp, follow_status, note, created_at, updated_at
     FROM user_follows
     WHERE user_sub_hash = ?
     ORDER BY updated_at DESC
     LIMIT 200`,
    [userSubHash]
  );
  return respond(ctx, {
    ok: true,
    follows: rows.map((r) => ({
      candidate_fp: r.candidate_fp,
      follow_status: r.follow_status,
      note: r.note || "",
      created_at: r.created_at,
      updated_at: r.updated_at,
    })),
  });
}

async function handleMeFollowsSync(ctx, db, userSubHash, input) {
  const rawItems = Array.isArray(input?.items) ? input.items : null;
  if (!rawItems) {
    return errorJson(ctx, 400, "INVALID_INPUT", "请传入 items 数组。");
  }
  if (rawItems.length > 100) {
    return errorJson(ctx, 400, "INVALID_INPUT", "单次最多同步 100 条跟进记录。");
  }

  const nowIso = new Date().toISOString();
  let syncedCount = 0;

  for (const item of rawItems) {
    if (!item || typeof item !== "object") continue;
    const fp = str(item.candidate_fp);
    if (!fp || charLen(fp) > 128) {
      return errorJson(ctx, 400, "INVALID_INPUT", "存在无效的 candidate_fp（须为 1–128 字）。");
    }
    const followStatus = str(item.follow_status).toLowerCase() || "interested";
    if (!ALLOWED_FOLLOW_STATUSES.has(followStatus)) {
      return errorJson(ctx, 400, "INVALID_INPUT", "存在无效的 follow_status 状态值。");
    }
    const rawNote = str(item.note);
    if (charLen(rawNote) > 200) {
      return errorJson(ctx, 400, "INVALID_INPUT", "跟进备注不得超过 200 字。");
    }

    if (followStatus === "removed") {
      await db.run(
        `DELETE FROM user_follows WHERE user_sub_hash = ? AND candidate_fp = ?`,
        [userSubHash, fp]
      );
      syncedCount += 1;
      continue;
    }

    let cleanNote = "";
    if (rawNote) {
      const policy = checkImmediateContentPolicy({ body: rawNote });
      if (policy.blocked) {
        return errorJson(ctx, 400, "CONTENT_POLICY_BLOCKED", policy.reason);
      }
      const cleaned = cleanFields({ note: rawNote });
      if (!cleaned) {
        return errorJson(ctx, 400, "BLOCKED_DOMAIN", "备注含禁止引流的商业婚恋域名。");
      }
      cleanNote = cleaned.note;
    }

    await db.run(
      `INSERT INTO user_follows(user_sub_hash, candidate_fp, follow_status, note, created_at, updated_at)
       VALUES(?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_sub_hash, candidate_fp)
       DO UPDATE SET follow_status = excluded.follow_status, note = excluded.note, updated_at = excluded.updated_at`,
      [userSubHash, fp, followStatus, cleanNote, nowIso, nowIso]
    );
    syncedCount += 1;
  }

  return respond(ctx, {
    ok: true,
    synced_count: syncedCount,
  });
}

/* ==================== 主路由器：handleMe ==================== */

export async function handleMe(ctx, db, method, path, deps = {}) {
  const { getQueryParams, getHeader, readJsonBody } = deps;

  if (!db?.ready) {
    return errorJson(ctx, 503, "DATABASE_UNAVAILABLE", "数据库暂时不可用。");
  }

  const check = await requireAuth(ctx, db, getHeader);
  if (!check.ok) return check.response;
  const userSubHash = check.auth.subHash;

  if (path === "/api/me/profile") {
    if (method === "GET") {
      return handleMeProfileGet(ctx, db, check.auth);
    }
    if (method === "POST" || method === "PATCH") {
      const input = (await readJsonBody(ctx.req)) || {};
      return handleMeProfileUpdate(ctx, db, check.auth, input);
    }
    return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "该接口仅支持 GET、POST 或 PATCH 请求。");
  }

  if (path === "/api/me/summary") {
    if (method !== "GET") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "该接口仅支持 GET 请求。");
    }
    return handleMeSummary(ctx, db, check.auth);
  }

  if (path === "/api/me/events") {
    if (method !== "GET") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "该接口仅支持 GET 请求。");
    }
    return handleMeEventsGet(ctx, db, userSubHash, getQueryParams(ctx.req));
  }

  if (path === "/api/me/events/read") {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "标记已读仅支持 POST 请求。");
    }
    const input = (await readJsonBody(ctx.req)) || {};
    return handleMeEventsRead(ctx, db, userSubHash, input);
  }

  if (path === "/api/me/follows") {
    if (method === "GET") {
      return handleMeFollowsGet(ctx, db, userSubHash);
    }
    if (method === "POST") {
      const input = (await readJsonBody(ctx.req)) || {};
      return handleMeFollowsSync(ctx, db, userSubHash, input);
    }
    return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "该接口仅支持 GET 或 POST 请求。");
  }

  return errorJson(ctx, 404, "NOT_FOUND", "未找到对应的个人中心路由。");
}
