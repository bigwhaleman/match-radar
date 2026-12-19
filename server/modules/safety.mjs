// 寻缘雷达 MatchRadar V5.16.0：真实拉黑、举报与站长处置闭环（user_blocks / user_reports / user_bans）
// 零外部 npm 依赖，纯 ES Module，严格适配 oc-site Fullstack Worker (SQLite db.exec/run/get/query)
// 核心铁律：
// 1) 后端反查 target_user_sub_hash，严禁信任前端直传 sub_hash，严禁任何接口透出他人真实 sub_hash；
// 2) 双向拉黑零穿透：一旦拉黑立即取消双方未完成的 pending_confirm 互选并物理置空临时联系方式；
// 3) 站长处置接口复用 verifyPatrolSecret 常量时间鉴权（失败严守 403 PATROL_FORBIDDEN），真实执行移出相亲池 / 隐藏违规内容 / 24 小时临时封禁并写入举报人反馈事件。

import { authenticate, cleanFields } from "./treehole.mjs";
import {
  checkImmediateContentPolicy,
  markPostImagesDeleted,
  runInDbTransaction,
  verifyPatrolSecret,
} from "./treehole-moderation.mjs";
import { emitUserEvent } from "./me.mjs";

const NO_STORE_HEADERS = Object.freeze({
  "Cache-Control": "private, no-store",
});

const BAN_DURATION_24H_MS = 24 * 3600 * 1000;

const ALLOWED_TARGET_TYPES = new Set([
  "pool_member",
  "pool_photo",
  "pool_message",
  "treehole_post",
  "treehole_reply",
]);

const ALLOWED_REASON_CODES = new Set([
  "harassment",
  "commercial_spam",
  "fake_info",
  "inappropriate_photo",
  "privacy_leak",
  "impersonation",
  "other",
]);

const ALLOWED_REPORT_STATUS_FILTERS = new Set([
  "pending",
  "reviewing",
  "resolved",
  "dismissed",
  "all",
]);

const ALLOWED_RESOLVE_STATUSES = new Set(["reviewing", "resolved", "dismissed"]);

const ALLOWED_RESOLUTION_ACTIONS = new Set([
  "warn",
  "remove_from_pool",
  "hide_content",
  "restore_content",
  "ban_user_24h",
  "no_violation",
]);

const str = (v) => (typeof v === "string" ? v.trim() : "");
const charLen = (s) => Array.from(str(s)).length;
const randomHex = (bytes = 12) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
const normalizeUid = (raw, maxLen = 80) => {
  const s = str(raw);
  if (!s || s.length > maxLen || !/^[A-Za-z0-9_-]+$/.test(s)) return "";
  return s;
};
const parseBoolFlag = (val) => val === true || val === 1 || val === "1" || val === "true";

const respond = (ctx, data, status = 200) => ctx.json(data, status, NO_STORE_HEADERS);
const errorJson = (ctx, status, code, message, extra = {}) =>
  respond(ctx, { ok: false, code, message, ...extra }, status);

/* ==================== 数据库建表 ==================== */

async function ensureUserEventsTable(db) {
  await db.exec(`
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
  `);
}

export async function ensureSafetyTables(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS user_blocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      block_uid TEXT UNIQUE NOT NULL,
      blocker_sub_hash TEXT NOT NULL,
      blocked_sub_hash TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT '',
      source_uid TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(blocker_sub_hash, blocked_sub_hash)
    );
    CREATE INDEX IF NOT EXISTS idx_ub_blocker ON user_blocks(blocker_sub_hash);
    CREATE INDEX IF NOT EXISTS idx_ub_blocked ON user_blocks(blocked_sub_hash);

    CREATE TABLE IF NOT EXISTS user_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_uid TEXT UNIQUE NOT NULL,
      reporter_sub_hash TEXT NOT NULL,
      target_user_sub_hash TEXT NOT NULL DEFAULT '',
      target_type TEXT NOT NULL,
      target_uid TEXT NOT NULL,
      pool_uid TEXT NOT NULL DEFAULT '',
      reason_code TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      resolution_action TEXT NOT NULL DEFAULT '',
      resolution_note TEXT NOT NULL DEFAULT '',
      reporter_feedback TEXT NOT NULL DEFAULT '',
      handled_by TEXT NOT NULL DEFAULT '',
      handled_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ur_status_created ON user_reports(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ur_reporter ON user_reports(reporter_sub_hash, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_user_reports_target ON user_reports(target_type, target_uid, reporter_sub_hash);

    CREATE TABLE IF NOT EXISTS user_bans (
      user_sub_hash TEXT PRIMARY KEY,
      banned_until TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      report_uid TEXT NOT NULL DEFAULT '',
      handled_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_uban_until ON user_bans(banned_until);
  `);
  await ensureUserEventsTable(db);
}

/* ==================== 共享安全检查辅助函数 ==================== */

export async function getBlockedSubHashSet(db, userSubHash) {
  const result = new Set();
  const user = str(userSubHash);
  if (!db?.ready || !user) return result;

  const rows = await db.query(
    `SELECT blocker_sub_hash, blocked_sub_hash
     FROM user_blocks
     WHERE blocker_sub_hash = ? OR blocked_sub_hash = ?`,
    [user, user]
  );
  for (const r of rows) {
    const other = r.blocker_sub_hash === user ? r.blocked_sub_hash : r.blocker_sub_hash;
    if (other && other !== user) {
      result.add(other);
    }
  }
  return result;
}

export async function isUserBlockedBetween(db, subHashA, subHashB) {
  const a = str(subHashA);
  const b = str(subHashB);
  if (!db?.ready || !a || !b || a === b) return false;

  const row = await db.get(
    `SELECT 1 AS hit FROM user_blocks
     WHERE (blocker_sub_hash = ? AND blocked_sub_hash = ?)
        OR (blocker_sub_hash = ? AND blocked_sub_hash = ?)
     LIMIT 1`,
    [a, b, b, a]
  );
  return Boolean(row?.hit);
}

export async function isUserBanned(db, userSubHash, nowMs = Date.now()) {
  const user = str(userSubHash);
  if (!db?.ready || !user) {
    return { banned: false, banned_until: "", reason: "" };
  }
  const nowIso = new Date(nowMs).toISOString();
  const row = await db.get(
    `SELECT banned_until, reason FROM user_bans
     WHERE user_sub_hash = ? AND banned_until > ?
     LIMIT 1`,
    [user, nowIso]
  );
  if (!row?.banned_until) {
    return { banned: false, banned_until: "", reason: "" };
  }
  return {
    banned: true,
    banned_until: row.banned_until,
    reason: row.reason || "因收到违规举报并核实，账号当前处于临时限制期。",
  };
}

export async function cancelPendingMatchesBetweenUsers(db, subHashA, subHashB, nowIso = new Date().toISOString()) {
  const a = str(subHashA);
  const b = str(subHashB);
  if (!db?.ready || !a || !b || a === b) return;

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
     WHERE status = 'pending_confirm'
       AND (
         (male_member_id IN (SELECT id FROM match_pool_members WHERE user_sub_hash = ?)
          AND female_member_id IN (SELECT id FROM match_pool_members WHERE user_sub_hash = ?))
         OR
         (male_member_id IN (SELECT id FROM match_pool_members WHERE user_sub_hash = ?)
          AND female_member_id IN (SELECT id FROM match_pool_members WHERE user_sub_hash = ?))
       )`,
    [nowIso, a, b, b, a]
  );
}

/* ==================== 后端权威反查目标用户 ==================== */

async function resolveTargetEntity(db, targetType, targetUid) {
  if (targetType === "pool_member") {
    const row = await db.get(
      `SELECT m.user_sub_hash, p.pool_uid
       FROM match_pool_members m
       LEFT JOIN match_pools p ON p.id = m.pool_id
       WHERE m.member_uid = ? LIMIT 1`,
      [targetUid]
    );
    if (!row) return { found: false };
    return { found: true, targetSubHash: str(row.user_sub_hash), poolUid: str(row.pool_uid) };
  }

  if (targetType === "pool_photo") {
    const row = await db.get(
      `SELECT ph.uploader_sub_hash, p.pool_uid
       FROM match_pool_photos ph
       LEFT JOIN match_pools p ON p.id = ph.pool_id
       WHERE ph.photo_uid = ? LIMIT 1`,
      [targetUid]
    );
    if (!row) return { found: false };
    return { found: true, targetSubHash: str(row.uploader_sub_hash), poolUid: str(row.pool_uid) };
  }

  if (targetType === "pool_message") {
    const row = await db.get(
      `SELECT msg.sender_sub_hash, p.pool_uid
       FROM match_pool_messages msg
       LEFT JOIN match_pools p ON p.id = msg.pool_id
       WHERE msg.msg_uid = ? LIMIT 1`,
      [targetUid]
    );
    if (!row) return { found: false };
    return { found: true, targetSubHash: str(row.sender_sub_hash), poolUid: str(row.pool_uid) };
  }

  if (targetType === "treehole_post") {
    const row = await db.get(
      `SELECT author_sub_hash, status, expires_at FROM treehole_posts WHERE post_uid = ? LIMIT 1`,
      [targetUid]
    );
    if (!row) return { found: false };
    return {
      found: true,
      targetSubHash: str(row.author_sub_hash),
      poolUid: "",
      status: str(row.status),
      expiresAt: str(row.expires_at),
    };
  }

  if (targetType === "treehole_reply") {
    const row = await db.get(
      `SELECT author_sub_hash FROM treehole_replies WHERE reply_uid = ? LIMIT 1`,
      [targetUid]
    );
    if (!row) return { found: false };
    return { found: true, targetSubHash: str(row.author_sub_hash), poolUid: "" };
  }

  return { found: false };
}

async function createOrGetBlock(db, { blockerSubHash, blockedSubHash, sourceType, sourceUid, reason, nowIso }) {
  const existing = await db.get(
    `SELECT block_uid FROM user_blocks
     WHERE blocker_sub_hash = ? AND blocked_sub_hash = ?
     LIMIT 1`,
    [blockerSubHash, blockedSubHash]
  );
  let blockUid = existing?.block_uid || "";
  if (!blockUid) {
    blockUid = "ub_" + randomHex(10);
    await db.run(
      `INSERT OR IGNORE INTO user_blocks(
        block_uid, blocker_sub_hash, blocked_sub_hash, source_type, source_uid, reason, created_at
      ) VALUES(?, ?, ?, ?, ?, ?, ?)`,
      [blockUid, blockerSubHash, blockedSubHash, sourceType, sourceUid, reason, nowIso]
    );
    const reread = await db.get(
      `SELECT block_uid FROM user_blocks
       WHERE blocker_sub_hash = ? AND blocked_sub_hash = ?
       LIMIT 1`,
      [blockerSubHash, blockedSubHash]
    );
    if (reread?.block_uid) blockUid = reread.block_uid;
  }

  // 立即取消双方未完成的待确认互选并物理清空双方临时联系方式
  await cancelPendingMatchesBetweenUsers(db, blockerSubHash, blockedSubHash, nowIso);
  // 同步物理清除双方历史已交换匹配中的残留联系方式，杜绝拉黑后继续回看号码
  await db.run(
    `UPDATE match_pool_matches
     SET male_contact_type = '',
         male_contact_value = '',
         female_contact_type = '',
         female_contact_value = '',
         updated_at = ?
     WHERE status = 'exchanged'
       AND (
         (male_member_id IN (SELECT id FROM match_pool_members WHERE user_sub_hash = ?)
          AND female_member_id IN (SELECT id FROM match_pool_members WHERE user_sub_hash = ?))
         OR
         (male_member_id IN (SELECT id FROM match_pool_members WHERE user_sub_hash = ?)
          AND female_member_id IN (SELECT id FROM match_pool_members WHERE user_sub_hash = ?))
       )`,
    [nowIso, blockerSubHash, blockedSubHash, blockedSubHash, blockerSubHash]
  );
  return blockUid;
}

/* ==================== 用户端安全接口 ==================== */

async function requireAuth(ctx, db, getHeader) {
  const auth = await authenticate(ctx, db, getHeader);
  if (!auth) {
    return {
      ok: false,
      response: errorJson(ctx, 401, "LOGIN_REQUIRED", "请先登录从简账号后再执行安全操作。"),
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

async function handleSafetyBlock(ctx, db, auth, input) {
  const targetType = str(input?.target_type);
  const targetUid = normalizeUid(input?.target_uid);
  if (!ALLOWED_TARGET_TYPES.has(targetType)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "无效的 target_type。");
  }
  if (!targetUid) {
    return errorJson(ctx, 400, "INVALID_INPUT", "请提供有效的 target_uid。");
  }

  const rawReason = str(input?.reason);
  if (charLen(rawReason) > 120) {
    return errorJson(ctx, 400, "INVALID_INPUT", "拉黑原因不得超过 120 字。");
  }
  let cleanReason = "";
  if (rawReason) {
    const cleaned = cleanFields({ reason: rawReason });
    if (!cleaned) return errorJson(ctx, 400, "BLOCKED_DOMAIN", "原因包含禁止引流的商业婚恋域名。");
    cleanReason = cleaned.reason;
  }

  const resolved = await resolveTargetEntity(db, targetType, targetUid);
  if (!resolved.found) {
    return errorJson(ctx, 404, "TARGET_NOT_FOUND", "未找到该操作目标。");
  }
  if (!resolved.targetSubHash || resolved.targetSubHash === "official") {
    return errorJson(ctx, 400, "CANNOT_BLOCK_SYSTEM", "系统主持或官方公告账号不可拉黑。");
  }
  if (resolved.targetSubHash === auth.subHash) {
    return errorJson(ctx, 400, "CANNOT_BLOCK_SELF", "不能拉黑自己。");
  }

  const nowIso = new Date().toISOString();
  const blockUid = await createOrGetBlock(db, {
    blockerSubHash: auth.subHash,
    blockedSubHash: resolved.targetSubHash,
    sourceType: targetType,
    sourceUid: targetUid,
    reason: cleanReason,
    nowIso,
  });

  return respond(ctx, {
    ok: true,
    block_uid: blockUid,
    blocked: true,
  });
}

async function handleSafetyUnblock(ctx, db, auth, input) {
  const blockUid = normalizeUid(input?.block_uid);
  if (!blockUid) {
    return errorJson(ctx, 400, "INVALID_INPUT", "请提供有效的 block_uid。");
  }
  const existing = await db.get(
    `SELECT id FROM user_blocks WHERE block_uid = ? AND blocker_sub_hash = ? LIMIT 1`,
    [blockUid, auth.subHash]
  );
  if (!existing?.id) {
    return errorJson(ctx, 404, "NOT_FOUND", "未找到该拉黑记录。");
  }
  await db.run(
    `DELETE FROM user_blocks WHERE id = ? AND blocker_sub_hash = ?`,
    [existing.id, auth.subHash]
  );
  return respond(ctx, { ok: true, unblocked: true });
}

async function handleSafetyBlocksList(ctx, db, auth) {
  const rows = await db.query(
    `SELECT block_uid, source_type, source_uid, reason, created_at
     FROM user_blocks
     WHERE blocker_sub_hash = ?
     ORDER BY created_at DESC, id DESC
     LIMIT 100`,
    [auth.subHash]
  );
  return respond(ctx, {
    ok: true,
    blocks: rows.map((r) => ({
      block_uid: r.block_uid,
      source_type: r.source_type || "",
      source_uid: r.source_uid || "",
      reason: r.reason || "",
      created_at: r.created_at,
    })),
  });
}

async function handleSafetyReport(ctx, db, auth, input) {
  const targetType = str(input?.target_type);
  const targetUid = normalizeUid(input?.target_uid);
  const reasonCode = str(input?.reason_code);
  const alsoBlock = parseBoolFlag(input?.also_block);

  if (!ALLOWED_TARGET_TYPES.has(targetType)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "无效的举报目标类型 target_type。");
  }
  if (!targetUid) {
    return errorJson(ctx, 400, "INVALID_INPUT", "请提供有效的 target_uid。");
  }
  if (!ALLOWED_REASON_CODES.has(reasonCode)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "无效的举报原因分类 reason_code。");
  }

  const rawDetail = str(input?.detail);
  if (charLen(rawDetail) > 400) {
    return errorJson(ctx, 400, "INVALID_INPUT", "举报补充说明不得超过 400 字。");
  }
  let cleanDetail = "";
  if (rawDetail) {
    const policy = checkImmediateContentPolicy({ body: rawDetail });
    if (policy.blocked) {
      return errorJson(ctx, 400, "CONTENT_POLICY_BLOCKED", policy.reason);
    }
    const cleaned = cleanFields({ detail: rawDetail });
    if (!cleaned) {
      return errorJson(ctx, 400, "BLOCKED_DOMAIN", "说明含禁止引流的商业婚恋域名。");
    }
    cleanDetail = cleaned.detail;
  }

  const resolved = await resolveTargetEntity(db, targetType, targetUid);
  if (!resolved.found) {
    return errorJson(ctx, 404, "TARGET_NOT_FOUND", "未找到该举报目标。");
  }
  if (resolved.targetSubHash && resolved.targetSubHash === auth.subHash) {
    return errorJson(ctx, 400, "CANNOT_REPORT_SELF", "不能举报自己的内容或席位。");
  }

  const preNowIso = new Date().toISOString();

  // H2：禁止举报非 published 或已过期的 treehole_post（事务内亦在写锁后重取时间二次核验）
  if (
    targetType === "treehole_post" &&
    (resolved.status !== "published" || (resolved.expiresAt && resolved.expiresAt <= preNowIso))
  ) {
    return errorJson(ctx, 404, "TARGET_NOT_FOUND", "该帖子已下线或已过期，无需举报。");
  }

  const poolUid = resolved.poolUid || normalizeUid(input?.pool_uid) || "";
  const reportUid = "ur_" + randomHex(10);

  if (targetType === "treehole_post") {
    await ensureUserEventsTable(db);
  }

  // V5.20.0 + H2 + M1 + M2 + Fix-3：取得写锁后在事务内重取 txNowMs/txNowIso 完成目标状态/期限核验、同人判重、小时 10 单限额、入库、独立举报人(仅 pending/reviewing) >= 2 触发自动隐藏与脱敏通知
  let didAutoHide = false;
  let commitNowIso = preNowIso;
  try {
    const txRes = await runInDbTransaction(db, async (tx) => {
      const txNowMs = Date.now();
      const txNowIso = new Date(txNowMs).toISOString();
      const txOneHourAgoIso = new Date(txNowMs - 3600 * 1000).toISOString();

      let txTargetSubHash = resolved.targetSubHash || "";
      if (targetType === "treehole_post") {
        const freshPost = await tx.get(
          `SELECT id, author_sub_hash, status, expires_at FROM treehole_posts WHERE post_uid = ? LIMIT 1`,
          [targetUid]
        );
        if (
          !freshPost ||
          freshPost.status !== "published" ||
          (freshPost.expires_at && freshPost.expires_at <= txNowIso)
        ) {
          const err = new Error("TARGET_NOT_REPORTABLE");
          err.code = "TARGET_NOT_REPORTABLE";
          throw err;
        }
        txTargetSubHash = str(freshPost.author_sub_hash);
      }

      const txDup = await tx.get(
        `SELECT report_uid FROM user_reports
         WHERE reporter_sub_hash = ? AND target_type = ? AND target_uid = ?
           AND status IN ('pending', 'reviewing', 'resolved')
         LIMIT 1`,
        [auth.subHash, targetType, targetUid]
      );
      if (txDup?.report_uid) {
        const err = new Error("DUPLICATE_REPORT");
        err.code = "DUPLICATE_REPORT";
        throw err;
      }

      // M2 + Fix-3：取得写锁后用事务内新鲜时间计数小时 10 单限额，彻底杜绝并发穿透
      const txRateRow = await tx.get(
        `SELECT COUNT(*) AS n FROM user_reports
         WHERE reporter_sub_hash = ? AND created_at > ?`,
        [auth.subHash, txOneHourAgoIso]
      );
      if (Number(txRateRow?.n || 0) >= 10) {
        const err = new Error("REPORT_RATE_LIMIT");
        err.code = "REPORT_RATE_LIMIT";
        throw err;
      }

      await tx.run(
        `INSERT INTO user_reports(
          report_uid, reporter_sub_hash, target_user_sub_hash, target_type, target_uid,
          pool_uid, reason_code, detail, status, resolution_action, resolution_note,
          reporter_feedback, handled_by, handled_at, created_at, updated_at
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', '', '', '', '', ?, ?)`,
        [
          reportUid,
          auth.subHash,
          txTargetSubHash,
          targetType,
          targetUid,
          poolUid,
          reasonCode,
          cleanDetail,
          txNowIso,
          txNowIso,
        ]
      );

      let autoHid = false;
      if (targetType === "treehole_post" && txTargetSubHash && txTargetSubHash !== "official") {
        // M1：仅统计当前轮次有效活跃工单（pending / reviewing）的独立举报人
        const cntRow = await tx.get(
          `SELECT COUNT(DISTINCT reporter_sub_hash) AS cnt
           FROM user_reports
           WHERE target_type = 'treehole_post' AND target_uid = ?
             AND status IN ('pending', 'reviewing')`,
          [targetUid]
        );
        if (Number(cntRow?.cnt || 0) >= 2) {
          // H2 + Fix-3：自动隐藏 UPDATE 使用事务内新鲜 txNowIso 校验 expires_at，绝不把跨到期时刻的帖翻入 auto_hidden
          const updatedPost = await tx.get(
            `UPDATE treehole_posts
             SET status = 'auto_hidden',
                 auto_hidden_reason = 'report_threshold_reached',
                 auto_hidden_at = ?,
                 updated_at = ?
             WHERE post_uid = ?
               AND author_sub_hash <> 'official'
               AND status = 'published'
               AND (expires_at = '' OR expires_at > ?)
             RETURNING id`,
            [txNowIso, txNowIso, targetUid, txNowIso]
          );
          if (updatedPost?.id) {
            autoHid = true;
            const eventUid = "ue_" + randomHex(12);
            await tx.run(
              `INSERT INTO user_events(
                event_uid, user_sub_hash, event_type, target_type, target_uid,
                push_title, push_body, is_read, read_at, created_at
              ) VALUES(?, ?, 'treehole_auto_hidden', 'treehole_post', ?, '内容状态提醒',
                '您发布的一条树洞内容因收到多位用户反馈已被系统暂时隐藏，可查看详情或自行删除', 0, '', ?)`,
              [eventUid, txTargetSubHash, targetUid, txNowIso]
            );
          }
        }
      }
      return { autoHid, txNowIso };
    });
    didAutoHide = Boolean(txRes?.autoHid);
    if (txRes?.txNowIso) commitNowIso = txRes.txNowIso;
  } catch (err) {
    if (err?.code === "TARGET_NOT_REPORTABLE") {
      return errorJson(ctx, 404, "TARGET_NOT_FOUND", "该帖子已下线或已过期，无需举报。");
    }
    if (err?.code === "DUPLICATE_REPORT") {
      return errorJson(ctx, 409, "DUPLICATE_REPORT", "您已举报过该内容，站长正在核查中，请勿重复提交。");
    }
    if (err?.code === "REPORT_RATE_LIMIT") {
      return errorJson(ctx, 429, "REPORT_RATE_LIMIT", "举报操作过于频繁，请稍后再试。");
    }
    throw err;
  }

  let alsoBlocked = false;
  if (alsoBlock && resolved.targetSubHash && resolved.targetSubHash !== "official" && resolved.targetSubHash !== auth.subHash) {
    await createOrGetBlock(db, {
      blockerSubHash: auth.subHash,
      blockedSubHash: resolved.targetSubHash,
      sourceType: targetType,
      sourceUid: targetUid,
      reason: `举报联动拉黑:${reasonCode}`,
      nowIso: commitNowIso,
    });
    alsoBlocked = true;
  }

  return respond(
    ctx,
    {
      ok: true,
      report_uid: reportUid,
      status: "pending",
      also_blocked: alsoBlocked,
      auto_hidden: didAutoHide,
    },
    201
  );
}

async function handleSafetyReportsMine(ctx, db, auth) {
  const rows = await db.query(
    `SELECT report_uid, target_type, target_uid, pool_uid, reason_code,
            status, resolution_action, reporter_feedback, created_at, handled_at
     FROM user_reports
     WHERE reporter_sub_hash = ?
     ORDER BY created_at DESC, id DESC
     LIMIT 50`,
    [auth.subHash]
  );
  return respond(ctx, {
    ok: true,
    reports: rows.map((r) => ({
      report_uid: r.report_uid,
      target_type: r.target_type,
      target_uid: r.target_uid,
      pool_uid: r.pool_uid || "",
      reason_code: r.reason_code,
      status: r.status,
      resolution_action: r.resolution_action || "",
      reporter_feedback: r.reporter_feedback || "",
      created_at: r.created_at,
      handled_at: r.handled_at || "",
    })),
  });
}

/* ==================== 站长处置后台接口（复用 verifyPatrolSecret） ==================== */

async function executeAdminResolutionAction(db, report, action, handledBy, resolutionNote, nowMs, nowIso) {
  const targetUser = str(report.target_user_sub_hash);
  const effect = { action_applied: action, affected_rows: 0, banned_until: "" };

  if (action === "remove_from_pool") {
    if (!targetUser) return effect;
    const activeMembers = await db.query(
      `SELECT m.id, m.pool_id
       FROM match_pool_members m
       JOIN match_pools p ON p.id = m.pool_id
       WHERE m.user_sub_hash = ?
         AND m.status = 'active'
         AND p.status IN ('recruiting', 'round_1', 'round_2', 'round_3')`,
      [targetUser]
    );
    for (const m of activeMembers) {
      await db.run(
        `UPDATE match_pool_photos
         SET data_base64 = '', status = 'burned_deleted', destroyed_at = ?
         WHERE pool_id = ? AND member_id = ?`,
        [nowIso, m.pool_id, m.id]
      );
      await db.run(
        `UPDATE match_pool_members
         SET status = 'left', contact_type = '', contact_value = '', left_at = ?, updated_at = ?
         WHERE id = ? AND status = 'active'`,
        [nowIso, nowIso, m.id]
      );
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
        [nowIso, m.pool_id, m.id, m.id]
      );
      effect.affected_rows += 1;
    }
    // 同步移除其尚未转化的候场资格
    await db.run(
      `UPDATE match_pool_waitlist
       SET status = 'cancelled', batch_uid = '', confirm_deadline_at = '', updated_at = ?
       WHERE user_sub_hash = ? AND status IN ('waiting', 'confirm_pending', 'confirmed')`,
      [nowIso, targetUser]
    );
    return effect;
  }

  if (action === "hide_content") {
    if (report.target_type === "treehole_post") {
      // M1：deleted / expired 为吸收态，严禁无条件覆写为 removed_by_admin
      const postRow = await db.get(
        `SELECT id, status, expires_at FROM treehole_posts WHERE post_uid = ? LIMIT 1`,
        [report.target_uid]
      );
      if (postRow?.id && (postRow.status === "published" || postRow.status === "auto_hidden")) {
        if (postRow.expires_at && postRow.expires_at <= nowIso) {
          const expUpd = await db.get(
            `UPDATE treehole_posts
             SET status = 'expired',
                 auto_hidden_reason = '',
                 auto_hidden_at = '',
                 intro_card_json = '',
                 body = '',
                 updated_at = ?
             WHERE id = ? AND status IN ('published', 'auto_hidden')
             RETURNING id`,
            [nowIso, postRow.id]
          );
          if (expUpd?.id) {
            await markPostImagesDeleted(db, postRow.id);
            effect.affected_rows = 1;
          }
        } else {
          const hideUpd = await db.get(
            `UPDATE treehole_posts
             SET status = 'removed_by_admin', updated_at = ?
             WHERE id = ? AND status IN ('published', 'auto_hidden')
             RETURNING id`,
            [nowIso, postRow.id]
          );
          if (hideUpd?.id) {
            await markPostImagesDeleted(db, postRow.id);
            effect.affected_rows = 1;
          }
        }
      }
    } else if (report.target_type === "treehole_reply") {
      const replyRow = await db.get(
        `SELECT id, post_id, status FROM treehole_replies WHERE reply_uid = ? LIMIT 1`,
        [report.target_uid]
      );
      if (replyRow?.id) {
        await db.run(
          `UPDATE treehole_replies SET status = 'removed_by_admin' WHERE id = ?`,
          [replyRow.id]
        );
        if (replyRow.status === "published") {
          await db.run(
            `UPDATE treehole_posts SET reply_count = MAX(0, reply_count - 1), updated_at = ? WHERE id = ?`,
            [nowIso, replyRow.post_id]
          );
        }
        await db.run(
          `UPDATE treehole_images SET status = 'deleted', data_base64 = '' WHERE target_type = 'reply' AND target_id = ?`,
          [replyRow.id]
        );
        effect.affected_rows = 1;
      }
    } else if (report.target_type === "pool_message") {
      const msgRow = await db.get(
        `SELECT id FROM match_pool_messages WHERE msg_uid = ? LIMIT 1`,
        [report.target_uid]
      );
      if (msgRow?.id) {
        await db.run(`DELETE FROM match_pool_messages WHERE id = ?`, [msgRow.id]);
        effect.affected_rows = 1;
      }
    } else if (report.target_type === "pool_photo") {
      const phRow = await db.get(
        `SELECT id FROM match_pool_photos WHERE photo_uid = ? LIMIT 1`,
        [report.target_uid]
      );
      if (phRow?.id) {
        await db.run(
          `UPDATE match_pool_photos
           SET data_base64 = '', status = 'removed_by_admin', destroyed_at = ?
           WHERE id = ?`,
          [nowIso, phRow.id]
        );
        effect.affected_rows = 1;
      }
    } else if (report.target_type === "pool_member") {
      const mRow = await db.get(
        `SELECT id, pool_id FROM match_pool_members WHERE member_uid = ? LIMIT 1`,
        [report.target_uid]
      );
      if (mRow?.id) {
        await db.run(
          `UPDATE match_pool_photos
           SET data_base64 = '', status = 'removed_by_admin', destroyed_at = ?
           WHERE pool_id = ? AND member_id = ?`,
          [nowIso, mRow.pool_id, mRow.id]
        );
        effect.affected_rows = 1;
      }
    }
    return effect;
  }

  if (action === "restore_content") {
    if (report.target_type === "treehole_post") {
      // M1：在写事务内原子比较状态与到期时间，deleted / expired 为吸收态绝不复活
      const postRow = await db.get(
        `SELECT id, status, expires_at FROM treehole_posts WHERE post_uid = ? LIMIT 1`,
        [report.target_uid]
      );
      if (postRow?.id && (postRow.status === "auto_hidden" || postRow.status === "removed_by_admin")) {
        if (postRow.expires_at && postRow.expires_at <= nowIso) {
          const expUpd = await db.get(
            `UPDATE treehole_posts
             SET status = 'expired',
                 auto_hidden_reason = '',
                 auto_hidden_at = '',
                 intro_card_json = '',
                 body = '',
                 updated_at = ?
             WHERE id = ? AND status IN ('auto_hidden', 'removed_by_admin')
               AND expires_at <> '' AND expires_at <= ?
             RETURNING id`,
            [nowIso, postRow.id, nowIso]
          );
          if (expUpd?.id) {
            await markPostImagesDeleted(db, postRow.id);
            effect.affected_rows = 1;
          }
        } else {
          const pubUpd = await db.get(
            `UPDATE treehole_posts
             SET status = 'published',
                 auto_hidden_reason = '',
                 auto_hidden_at = '',
                 updated_at = ?
             WHERE id = ? AND status IN ('auto_hidden', 'removed_by_admin')
               AND (expires_at = '' OR expires_at > ?)
             RETURNING id`,
            [nowIso, postRow.id, nowIso]
          );
          if (pubUpd?.id) {
            effect.affected_rows = 1;
          }
        }
      }
      await db.run(
        `UPDATE user_reports
         SET status = 'dismissed',
             resolution_action = 'restore_content',
             handled_by = ?,
             handled_at = ?,
             updated_at = ?
         WHERE target_type = 'treehole_post'
           AND target_uid = ?
           AND id <> ?
           AND status IN ('pending', 'reviewing')`,
        [handledBy, nowIso, nowIso, report.target_uid, report.id]
      );
    }
    return effect;
  }

  if (action === "ban_user_24h") {
    if (!targetUser) return effect;
    const bannedUntil = new Date(nowMs + BAN_DURATION_24H_MS).toISOString();
    const banReason = str(resolutionNote) || "因收到违规举报并核实，限制参与活动与社区发言 24 小时。";
    await db.run(
      `INSERT INTO user_bans(user_sub_hash, banned_until, reason, report_uid, handled_by, created_at, updated_at)
       VALUES(?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_sub_hash) DO UPDATE SET
         banned_until = CASE WHEN excluded.banned_until > user_bans.banned_until THEN excluded.banned_until ELSE user_bans.banned_until END,
         reason = excluded.reason,
         report_uid = excluded.report_uid,
         handled_by = excluded.handled_by,
         updated_at = excluded.updated_at`,
      [targetUser, bannedUntil, banReason, report.report_uid, handledBy, nowIso, nowIso]
    );
    await db.run(
      `UPDATE match_pool_waitlist
       SET status = 'cancelled', batch_uid = '', confirm_deadline_at = '', updated_at = ?
       WHERE user_sub_hash = ? AND status IN ('waiting', 'confirm_pending', 'confirmed')`,
      [nowIso, targetUser]
    );
    effect.affected_rows = 1;
    effect.banned_until = bannedUntil;
    return effect;
  }

  return effect;
}

async function handleAdminReportsList(ctx, db, query) {
  const statusFilter = str(query?.status).toLowerCase() || "pending";
  if (!ALLOWED_REPORT_STATUS_FILTERS.has(statusFilter)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "无效的举报工单状态筛选。");
  }
  const rawLimit = Number(query?.limit);
  const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, 200) : 50;

  const where = [];
  const params = [];
  if (statusFilter !== "all") {
    where.push("status = ?");
    params.push(statusFilter);
  }
  const sqlWhere = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const rows = await db.query(
    `SELECT report_uid, target_type, target_uid, pool_uid, reason_code, detail,
            status, resolution_action, resolution_note, reporter_feedback,
            handled_by, handled_at, created_at, updated_at
     FROM user_reports
     ${sqlWhere}
     ORDER BY created_at DESC, id DESC
     LIMIT ?`,
    [...params, limit]
  );

  return respond(ctx, {
    ok: true,
    reports: rows.map((r) => ({
      report_uid: r.report_uid,
      target_type: r.target_type,
      target_uid: r.target_uid,
      pool_uid: r.pool_uid || "",
      reason_code: r.reason_code,
      detail: r.detail || "",
      status: r.status,
      resolution_action: r.resolution_action || "",
      resolution_note: r.resolution_note || "",
      reporter_feedback: r.reporter_feedback || "",
      handled_by: r.handled_by || "",
      handled_at: r.handled_at || "",
      created_at: r.created_at,
      updated_at: r.updated_at,
    })),
  });
}

async function handleAdminReportResolve(ctx, db, reportUid, input) {
  const uid = normalizeUid(reportUid);
  if (!uid) {
    return errorJson(ctx, 404, "REPORT_NOT_FOUND", "未找到该举报工单。");
  }
  const report = await db.get(`SELECT * FROM user_reports WHERE report_uid = ? LIMIT 1`, [uid]);
  if (!report) {
    return errorJson(ctx, 404, "REPORT_NOT_FOUND", "未找到该举报工单。");
  }

  const nextStatus = str(input?.status).toLowerCase();
  if (!ALLOWED_RESOLVE_STATUSES.has(nextStatus)) {
    return errorJson(ctx, 400, "INVALID_INPUT", "status 仅支持 reviewing | resolved | dismissed。");
  }

  const action = str(input?.resolution_action).toLowerCase();
  if (action && !ALLOWED_RESOLUTION_ACTIONS.has(action)) {
    return errorJson(
      ctx,
      400,
      "INVALID_INPUT",
      "resolution_action 仅支持 warn | remove_from_pool | hide_content | restore_content | ban_user_24h | no_violation。"
    );
  }
  if ((nextStatus === "resolved" || nextStatus === "dismissed") && !action) {
    return errorJson(ctx, 400, "INVALID_INPUT", "结案状态须指定合法的 resolution_action。");
  }
  // Fix-2①：restore_content 必须配套终态（resolved 或 dismissed），禁止保留 reviewing 活跃票
  if (action === "restore_content" && nextStatus === "reviewing") {
    return errorJson(
      ctx,
      400,
      "INVALID_STATUS",
      "执行 restore_content 恢复内容时，工单状态必须为终态（resolved 或 dismissed），不可保留 reviewing 状态。"
    );
  }

  const resolutionNote = str(input?.resolution_note).slice(0, 400);
  const defaultFeedback =
    nextStatus === "dismissed" || action === "no_violation" || action === "restore_content"
      ? "您的举报已复核，暂未发现明显违规行为，感谢共同维护社区秩序。"
      : "您的举报已核实处理，感谢共同维护社区安全。";
  const reporterFeedback = str(input?.reporter_feedback).slice(0, 400) || defaultFeedback;
  const handledBy = str(input?.handled_by).slice(0, 60) || "site_admin";

  await ensureUserEventsTable(db);

  // M1 + Fix-3：取得写锁后在事务内重取 txNowMs/txNowIso，合并处置动作、关联工单归档与当前工单结案，并禁止重放已结案工单
  let resolvedTx;
  try {
    resolvedTx = await runInDbTransaction(db, async (tx) => {
      const txNowMs = Date.now();
      const txNowIso = new Date(txNowMs).toISOString();

      const freshReport = await tx.get(`SELECT * FROM user_reports WHERE report_uid = ? LIMIT 1`, [uid]);
      if (!freshReport) {
        const err = new Error("REPORT_NOT_FOUND");
        err.code = "REPORT_NOT_FOUND";
        throw err;
      }
      if (freshReport.status === "resolved" || freshReport.status === "dismissed") {
        const err = new Error("REPORT_ALREADY_HANDLED");
        err.code = "REPORT_ALREADY_HANDLED";
        throw err;
      }

      const effect = action
        ? await executeAdminResolutionAction(tx, freshReport, action, handledBy, resolutionNote, txNowMs, txNowIso)
        : { action_applied: "", affected_rows: 0, banned_until: "" };

      await tx.run(
        `UPDATE user_reports
         SET status = ?,
             resolution_action = ?,
             resolution_note = ?,
             reporter_feedback = ?,
             handled_by = ?,
             handled_at = ?,
             updated_at = ?
         WHERE id = ?`,
        [nextStatus, action, resolutionNote, reporterFeedback, handledBy, txNowIso, txNowIso, freshReport.id]
      );

      return { report: freshReport, effect, txNowIso };
    });
  } catch (err) {
    if (err?.code === "REPORT_NOT_FOUND") {
      return errorJson(ctx, 404, "REPORT_NOT_FOUND", "未找到该举报工单。");
    }
    if (err?.code === "REPORT_ALREADY_HANDLED") {
      return errorJson(ctx, 409, "REPORT_ALREADY_HANDLED", "该举报工单已结案，不可重复处置。");
    }
    throw err;
  }

  const finalReport = resolvedTx.report;
  const effect = resolvedTx.effect;
  const handledAt = resolvedTx.txNowIso;

  // 向举报人写入脱敏站内反馈事件
  if (finalReport.reporter_sub_hash && (nextStatus === "resolved" || nextStatus === "dismissed")) {
    await emitUserEvent(db, {
      userSubHash: finalReport.reporter_sub_hash,
      eventType: "report_resolved",
      targetType: "user_report",
      targetUid: finalReport.report_uid,
      dedup: true,
      nowIso: handledAt,
    });
  }

  return respond(ctx, {
    ok: true,
    report_uid: finalReport.report_uid,
    status: nextStatus,
    resolution_action: action,
    reporter_feedback: reporterFeedback,
    action_applied: effect.action_applied,
    affected_rows: effect.affected_rows,
    banned_until: effect.banned_until,
    handled_at: handledAt,
  });
}

async function ensurePatrolActionsTable(db) {
  await db.exec(`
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
    CREATE INDEX IF NOT EXISTS idx_treehole_patrol_actions_created
      ON treehole_patrol_actions(created_at DESC);
  `);
}

// Fix-2②：独立可审计的站长纠错恢复接口 POST /api/safety/admin/treehole/:post_uid/restore
async function handleAdminTreeholeRestore(ctx, db, postUidRaw, input) {
  const postUid = normalizeUid(postUidRaw);
  if (!postUid) {
    return errorJson(ctx, 404, "NOT_FOUND", "未找到该树洞帖。");
  }
  const handledBy = str(input?.handled_by).slice(0, 60) || "site_admin";
  const note = str(input?.note || input?.resolution_note).slice(0, 400) || "站长复核纠错恢复发布";

  await ensurePatrolActionsTable(db);

  let result;
  try {
    result = await runInDbTransaction(db, async (tx) => {
      const txNowIso = new Date().toISOString();
      const post = await tx.get(
        `SELECT id, post_uid, status, expires_at FROM treehole_posts WHERE post_uid = ? LIMIT 1`,
        [postUid]
      );
      if (!post?.id) {
        return { ok: false, status: 404, code: "NOT_FOUND", message: "未找到该树洞帖。" };
      }
      if (post.status === "deleted" || post.status === "expired") {
        return { ok: false, status: 409, code: "CANNOT_RESTORE", message: "已删除或已过期的帖子为不可逆终态，严禁恢复。" };
      }
      if (post.status !== "auto_hidden" && post.status !== "removed_by_admin") {
        return { ok: false, status: 409, code: "CANNOT_RESTORE", message: "当前帖子状态不可执行恢复操作。" };
      }
      if (post.expires_at && post.expires_at <= txNowIso) {
        await tx.run(
          `UPDATE treehole_posts
           SET status = 'expired',
               auto_hidden_reason = '',
               auto_hidden_at = '',
               intro_card_json = '',
               body = '',
               updated_at = ?
           WHERE id = ? AND status IN ('auto_hidden', 'removed_by_admin')
             AND expires_at <> '' AND expires_at <= ?`,
          [txNowIso, post.id, txNowIso]
        );
        await markPostImagesDeleted(tx, post.id);
        return { ok: false, status: 409, code: "CANNOT_RESTORE", message: "该帖子已过有效期，已转入过期状态并清空载荷，不可恢复。" };
      }

      const updated = await tx.get(
        `UPDATE treehole_posts
         SET status = 'published',
             auto_hidden_reason = '',
             auto_hidden_at = '',
             updated_at = ?
         WHERE id = ?
           AND status IN ('auto_hidden', 'removed_by_admin')
           AND (expires_at = '' OR expires_at > ?)
         RETURNING id`,
        [txNowIso, post.id, txNowIso]
      );
      if (!updated?.id) {
        return { ok: false, status: 409, code: "CANNOT_RESTORE", message: "当前帖子状态不可恢复。" };
      }

      const dismissedRows = await tx.query(
        `UPDATE user_reports
         SET status = 'dismissed',
             resolution_action = 'restore_content',
             resolution_note = CASE WHEN resolution_note = '' THEN ? ELSE resolution_note END,
             handled_by = ?,
             handled_at = ?,
             updated_at = ?
         WHERE target_type = 'treehole_post'
           AND target_uid = ?
           AND status IN ('pending', 'reviewing')
         RETURNING id`,
        [note, handledBy, txNowIso, txNowIso, post.post_uid]
      );

      // 审计写入不可吞错：写入失败必须抛出并触发整个写事务原子回滚
      const auditRunUid = "admin_restore_" + randomHex(8);
      await tx.run(
        `INSERT INTO treehole_patrol_actions(
          run_uid, target_type, target_id, target_uid, action, violation_type, reason, detector, created_at
        ) VALUES(?, 'post', ?, ?, 'restored_by_admin', 'admin_restore', ?, ?, ?)`,
        [auditRunUid, post.id, post.post_uid, note, handledBy, txNowIso]
      );

      return {
        ok: true,
        post_uid: post.post_uid,
        previous_status: post.status,
        status: "published",
        dismissed_reports: (dismissedRows || []).length,
        audit_uid: auditRunUid,
        handled_by: handledBy,
        restored_at: txNowIso,
      };
    });
  } catch (err) {
    return errorJson(ctx, 500, "AUDIT_WRITE_FAILED", "恢复审计日志写入失败，操作已完整回滚。");
  }

  if (!result.ok) {
    return errorJson(ctx, result.status || 409, result.code || "CANNOT_RESTORE", result.message || "无法恢复该帖子。");
  }
  return respond(ctx, result, 200);
}

/* ==================== 主路由器：handleSafety ==================== */

export async function handleSafety(ctx, db, method, path, deps = {}) {
  const { getQueryParams, getHeader, readJsonBody } = deps;

  if (!db?.ready) {
    return errorJson(ctx, 503, "DATABASE_UNAVAILABLE", "安全治理数据库暂时不可用。");
  }

  // 站长处置后台路由（严格复用 verifyPatrolSecret，失败返回 403 PATROL_FORBIDDEN）
  if (path === "/api/safety/admin/reports") {
    if (method !== "GET") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "该接口仅支持 GET 请求。");
    }
    if (!verifyPatrolSecret(ctx, getHeader)) {
      return errorJson(ctx, 403, "PATROL_FORBIDDEN", "站长巡查密钥校验失败，拒绝访问。");
    }
    return handleAdminReportsList(ctx, db, getQueryParams(ctx.req));
  }

  const resolveMatch = /^\/api\/safety\/admin\/reports\/([^/]+)\/resolve$/.exec(path);
  if (resolveMatch) {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "工单处置仅支持 POST 请求。");
    }
    if (!verifyPatrolSecret(ctx, getHeader)) {
      return errorJson(ctx, 403, "PATROL_FORBIDDEN", "站长巡查密钥校验失败，拒绝访问。");
    }
    const input = (await readJsonBody(ctx.req)) || {};
    return handleAdminReportResolve(ctx, db, resolveMatch[1], input);
  }

  const restoreTreeholeMatch = /^\/api\/safety\/admin\/treehole\/([^/]+)\/restore$/.exec(path);
  if (restoreTreeholeMatch) {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "恢复树洞帖仅支持 POST 请求。");
    }
    if (!verifyPatrolSecret(ctx, getHeader)) {
      return errorJson(ctx, 403, "PATROL_FORBIDDEN", "站长巡查密钥校验失败，拒绝访问。");
    }
    const input = (await readJsonBody(ctx.req)) || {};
    return handleAdminTreeholeRestore(ctx, db, restoreTreeholeMatch[1], input);
  }

  // 以下为用户端安全路由，全部强鉴权
  const check = await requireAuth(ctx, db, getHeader);
  if (!check.ok) return check.response;

  if (path === "/api/safety/block") {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "拉黑仅支持 POST 请求。");
    }
    const input = (await readJsonBody(ctx.req)) || {};
    return handleSafetyBlock(ctx, db, check.auth, input);
  }

  if (path === "/api/safety/unblock") {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "解除拉黑仅支持 POST 请求。");
    }
    const input = (await readJsonBody(ctx.req)) || {};
    return handleSafetyUnblock(ctx, db, check.auth, input);
  }

  if (path === "/api/safety/blocks") {
    if (method !== "GET") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "该接口仅支持 GET 请求。");
    }
    return handleSafetyBlocksList(ctx, db, check.auth);
  }

  if (path === "/api/safety/report") {
    if (method !== "POST") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "提交举报仅支持 POST 请求。");
    }
    const input = (await readJsonBody(ctx.req)) || {};
    return handleSafetyReport(ctx, db, check.auth, input);
  }

  if (path === "/api/safety/reports/mine") {
    if (method !== "GET") {
      return errorJson(ctx, 405, "METHOD_NOT_ALLOWED", "该接口仅支持 GET 请求。");
    }
    return handleSafetyReportsMine(ctx, db, check.auth);
  }

  return errorJson(ctx, 404, "NOT_FOUND", "未找到对应的安全治理路由。");
}
