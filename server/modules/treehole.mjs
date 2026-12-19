// 相亲树洞（V5.17.0）：官方 OAuth 换票与站内身份同步 + 每日官方话题幂等播种 + 图审门禁与待补审一键重扫 + AI 清朗巡查闭环。
import {
  IMAGE_SCAN_LIMIT,
  MAX_IMAGES_PER_POST,
  MAX_IMAGES_PER_REPLY,
  ensureTreeholeModerationTables,
  checkImmediateContentPolicy,
  handleImageScan,
  handleImageRescan,
  handleImageServe,
  hasRawImageBypassField,
  validatePendingImageUids,
  bindImagesToTarget,
  validatePendingRescanUids,
  bindPendingRescansToPost,
  loadAuthorPendingRescansMap,
  loadPublishedImagesMap,
  markPostImagesDeleted,
  handlePatrolPending,
  handlePatrolApply,
  handlePatrolStatus,
  runInDbTransaction,
} from "./treehole-moderation.mjs";
import { ensureUserProfile } from "./me.mjs";
import { getBlockedSubHashSet, isUserBanned } from "./safety.mjs";

const CATEGORIES = ["rant", "help", "avoid", "intro", "goodnews"];
const MAX_INTRO_RENEW_COUNT = 2;
const INTRO_TTL_DAYS = new Set([7, 14]);
const INTRO_EDUCATION_ENUM = new Set(["college", "bachelor", "master", "phd", "other"]);
const INTRO_MARITAL_ENUM = new Set(["never_married", "divorced_no_child", "divorced_with_child", "widowed"]);
const INTRO_INCOME_ENUM = new Set(["", "lt_10w", "10w_20w", "20w_35w", "35w_60w", "gt_60w", "confidential"]);
const INTRO_HOUSING_CAR_ENUM = new Set(["", "both", "house_only", "car_only", "planning", "renting"]);
const INTRO_URL_RE = /(?:https?:\/\/|www\.)\S+/i;
const OBFUSCATED_CONTACT_PII_REPLACE_RES = [
  /(?<!\d)(?:\+?86[\s._·*-]*)?1[\s._·*-]*[3-9](?:[\s._·*-]*\d){9}(?!\d)/g,
  /(?:q[\s._·*-]*q|扣[\s._·*-]*扣|企[\s._·*-]*鹅)[\s._·*:=+是为号-]*\d(?:[\s._·*-]*\d){4,11}/gi,
  /(?<!\d)(?:\d[\s._·*-]+){4,11}\d(?!\d)/g,
  /(?:v|微|威|薇|w)[\s._·*-]*(?:x|信|芯|新)[\s._·*:=+是为号-]*[a-z0-9](?:[\s._·*-]*[a-z0-9_-]){3,}/gi,
  /(?:[零〇一二三四五六七八九壹贰叁肆伍陆柒捌玖][\s._·*-]*){5,}/g,
  // Fix-1：覆盖带引号本地部分、国际化 Unicode 本地部分、@/[at]/(at)/{at}/【at】及 %40 编码变体邮箱
  /["“”'](?:\\.|[^"“”'\\\r\n]){1,64}["“”']\s*(?:@|\[at\]|\(at\)|\{at\}|【at】)\s*(?:(?:[\p{L}\p{N}-]+\s*\.\s*)+[\p{L}]{2,}|\[(?:\d{1,3}\.){3}\d{1,3}\])/giu,
  /[\p{L}\p{N}._%+'-]+\s*(?:@|\[at\]|\(at\)|\{at\}|【at】)\s*(?:(?:[\p{L}\p{N}-]+\s*\.\s*)+[\p{L}]{2,}|\[(?:\d{1,3}\.){3}\d{1,3}\])/giu,
  /(?:%22|")?[^\s，。；：！？"']+?%40(?:[\p{L}\p{N}-]+(?:\.|%2e))+[\p{L}]{2,}/giu,
];
const POST_LIMIT = 30, REPLY_LIMIT = 100, UNVERIFIED_IP_POST_LIMIT = 60;
const DATESHIFT = 8 * 3600000, DAY = 86400000, AUTH_CACHE_TTL_MS = 7 * DAY;
const SITE_SLUG = "match-radar";
const OAUTH_TOKEN_ENDPOINT = `https://claudeai.chat/api/sites/oauth/token?slug=${SITE_SLUG}`;
const moderator = "寻缘雷达·树洞版主";
const DAILY_TOPIC_AUTHOR_ALIAS = "寻缘雷达·每日话题";
const newUid = () => "th_" + Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
const dayBjt = ms => new Date(ms + DATESHIFT).toISOString().slice(0, 10);

const OFFICIAL_DAILY_TOPICS = Object.freeze([
  {
    category: "avoid",
    title: "每日话题｜初次线下见面，哪些细节最能看出对方是否真诚？",
    body: "很多人说相亲第一次见面别急着下结论，但也有些细节一眼就能感受到诚意或敷衍，比如准时程度、提前沟通地点、是否一直低头看手机。你觉得初次见面最靠谱的观察信号是什么？欢迎分享经验（请勿透露他人隐私）。",
  },
  {
    category: "rant",
    title: "每日话题｜相亲聊天最让你瞬间没兴致的一句话是什么？",
    body: "明明双方资料都还合适，但聊着聊着就突然冷场：有人像查户口连环追问，有人全程「嗯嗯哦哦」，也有人刚加微信就试探底线。哪类开场或回复最让你不知道怎么接？一起来聊聊踩过的沟通坑。",
  },
  {
    category: "help",
    title: "每日话题｜第一次见面吃饭喝咖啡，怎么沟通买单最体面？",
    body: "AA 怕显得生分，一方全请又怕后续有心理负担，轮流请客如果没下文也会尴尬。你在相亲初期通常会怎么处理消费分摊，既不委屈自己又能自然看出彼此的消费观？",
  },
  {
    category: "help",
    title: "每日话题｜同省异地或跨城工作，相亲时要不要先聊定居规划？",
    body: "很多人聊了一个月感情升温，才发现双方都不愿离开各自的城市，最后遗憾收场。你倾向于见面之初就把定居城市和换工作可能性摊开聊，还是先看眼缘再商量？",
  },
  {
    category: "rant",
    title: "每日话题｜面对家里高频催婚和「挑花眼」评价，你怎么稳住节奏？",
    body: "一边是长辈不断安排不太合拍的介绍，一边是自己不想将就又怕真的错过合适的人。你是怎么和父母沟通择偶底线、又怎么缓解相亲疲劳感的？",
  },
  {
    category: "help",
    title: "每日话题｜相亲对象聊得很礼貌但推进很慢，该主动约还是体面退出？",
    body: "每天都回消息、语气客气有礼貌，但既不主动约见面也不分享生活，分不清是慢热还是把你当备选。遇到这种温和冷淡期，你一般会观察多久、怎么试探出对方真实态度？",
  },
  {
    category: "avoid",
    title: "每日话题｜还没见过面就被要求发大量生活照或打语音，怎么礼貌设边界？",
    body: "相亲本来就需要保护隐私与安全感，但有时拒绝得太直接怕伤和气，一味迎合又让自己不舒服。你有哪些温和又坚定的边界感表达话术，可以分享给大家参考？",
  },
  {
    category: "help",
    title: "每日话题｜聊到房子、车子和婚后储蓄时，什么时候谈最自然不伤感情？",
    body: "现实条件绕不开，太早问容易被当成太功利，拖到订婚前再谈又容易因预期差闹僵。你在关系推进到哪个阶段会认真聊财务观与居住安排？",
  },
  {
    category: "rant",
    title: "每日话题｜年龄、学历、体制内这些硬标签，真接触后哪些被你打破了滤镜？",
    body: "筛选资料时大家常会设定一串硬门槛，但真正相处下来，有时发现情绪稳定、沟通同频比纸面条件重要得多，也有人验证了某些底线确实不能退。你的真实体会是什么？",
  },
  {
    category: "avoid",
    title: "每日话题｜怎么分辨对方是认真找伴侣，还是只想找免费情绪树洞？",
    body: "有些相亲对象每天都在倾诉工作委屈、前任故事，却很少关心你的生活，也迟迟不落地现实相处。你遇过哪些「只索取情绪价值」的信号？最后是怎么及时止损的？",
  },
  {
    category: "help",
    title: "每日话题｜见完第一面觉得不合适，怎么拒绝最体面又不拉扯？",
    body: "直接消失太不尊重人，说得太细又怕变成评头论足，太委婉又可能让对方误以为还有机会。你平时会怎么发那条体面收尾的消息？",
  },
  {
    category: "goodnews",
    title: "每日话题｜哪一个相处瞬间，让你觉得「和这个人过日子会很安心」？",
    body: "相亲常被吐槽像面试，但其实也有很多温暖时刻：比如记住你随口提过的忌口、遇事不急躁先安抚你、尊重你的节奏。欢迎分享让你重新相信真诚相亲的小瞬间。",
  },
  {
    category: "help",
    title: "每日话题｜工作忙、圈子小，除了亲友介绍还有哪些靠谱的脱单方式？",
    body: "白天上班晚上累到不想社交，周末又不想被硬塞饭局。你在本地是通过兴趣社群、校友联谊、同城活动还是线上先聊再见面认识靠谱对象的？哪些方法效率最高？",
  },
  {
    category: "avoid",
    title: "每日话题｜相亲过程中遇到「画大饼」或前后说法矛盾，怎么温和核实？",
    body: "不必带着审讯心态去相亲，但遇到工作、婚史或家庭情况前后对不上时也不能盲目轻信。你有哪些既不冒犯对方、又能把关键信息确认清楚的沟通经验？",
  },
]);

export async function ensureDailyOfficialTopic(db, nowMs = Date.now()) {
  if (!db?.ready) return { seeded: false, post_uid: "" };
  const dateBjt = dayBjt(nowMs);
  const yyyymmdd = dateBjt.replace(/-/g, "");
  const postUid = `official-daily-${yyyymmdd}`;

  const existing = await db.get(
    "SELECT id FROM treehole_posts WHERE post_uid = ? LIMIT 1",
    [postUid]
  );
  if (existing?.id) {
    return { seeded: false, post_uid: postUid, already_exists: true };
  }

  const dayNumber = Math.floor((nowMs + DATESHIFT) / DAY);
  const idx = ((dayNumber % OFFICIAL_DAILY_TOPICS.length) + OFFICIAL_DAILY_TOPICS.length) % OFFICIAL_DAILY_TOPICS.length;
  const topic = OFFICIAL_DAILY_TOPICS[idx];
  const nowIso = new Date(nowMs).toISOString();

  await db.run(
    `INSERT OR IGNORE INTO treehole_posts(
      post_uid, author_sub_hash, author_alias, category, city, title, body,
      is_anonymous, is_pinned, pii_redacted, status, created_at, updated_at, created_date_bjt
    ) VALUES(?, 'official', ?, ?, '', ?, ?, 0, 0, 0, 'published', ?, ?, ?)`,
    [postUid, DAILY_TOPIC_AUTHOR_ALIAS, topic.category, topic.title, topic.body, nowIso, nowIso, dateBjt]
  );

  return { seeded: true, post_uid: postUid, title: topic.title, category: topic.category };
}

export async function ensureTreeholeTables(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS treehole_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, post_uid TEXT UNIQUE NOT NULL,
      author_sub_hash TEXT NOT NULL, author_alias TEXT NOT NULL, category TEXT NOT NULL,
      city TEXT DEFAULT '', title TEXT NOT NULL, body TEXT NOT NULL,
      is_anonymous INTEGER DEFAULT 1, is_pinned INTEGER DEFAULT 0, like_count INTEGER DEFAULT 0,
      reply_count INTEGER DEFAULT 0, view_count INTEGER DEFAULT 0, pii_redacted INTEGER DEFAULT 0,
      status TEXT DEFAULT 'published', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, created_date_bjt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS treehole_replies (
      id INTEGER PRIMARY KEY AUTOINCREMENT, reply_uid TEXT UNIQUE NOT NULL, post_id INTEGER NOT NULL,
      author_sub_hash TEXT NOT NULL, author_alias TEXT NOT NULL, floor_no INTEGER NOT NULL, is_op INTEGER DEFAULT 0,
      body TEXT NOT NULL, like_count INTEGER DEFAULT 0, pii_redacted INTEGER DEFAULT 0,
      status TEXT DEFAULT 'published', created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS treehole_likes (
      target_type TEXT NOT NULL, target_id INTEGER NOT NULL, user_sub_hash TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY(target_type, target_id, user_sub_hash)
    );
    CREATE TABLE IF NOT EXISTS treehole_daily_quota (
      user_sub_hash TEXT NOT NULL, date_bjt TEXT NOT NULL, post_count INTEGER NOT NULL DEFAULT 0,
      reply_count INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY(user_sub_hash,date_bjt)
    );
    CREATE TABLE IF NOT EXISTS treehole_auth_cache (
      token_hash TEXT PRIMARY KEY, user_sub TEXT NOT NULL, display_name TEXT DEFAULT '', expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS treehole_post_order ON treehole_posts(status,is_pinned DESC,created_at DESC);
    CREATE INDEX IF NOT EXISTS treehole_post_category ON treehole_posts(category,status);
    CREATE INDEX IF NOT EXISTS treehole_reply_order ON treehole_replies(post_id,status,floor_no ASC);
    CREATE UNIQUE INDEX IF NOT EXISTS treehole_floor ON treehole_replies(post_id,floor_no);

    CREATE TRIGGER IF NOT EXISTS treehole_charge_post AFTER INSERT ON treehole_posts
    WHEN NEW.author_sub_hash <> 'official'
    BEGIN
      INSERT INTO treehole_daily_quota(user_sub_hash,date_bjt,post_count,updated_at)
      VALUES(NEW.author_sub_hash,NEW.created_date_bjt,1,NEW.created_at)
      ON CONFLICT(user_sub_hash,date_bjt) DO UPDATE SET post_count=post_count+1,updated_at=excluded.updated_at;
    END;
    CREATE TRIGGER IF NOT EXISTS treehole_charge_reply AFTER INSERT ON treehole_replies BEGIN
      INSERT INTO treehole_daily_quota(user_sub_hash,date_bjt,reply_count,updated_at)
      VALUES(NEW.author_sub_hash,date(NEW.created_at,'+8 hours'),1,NEW.created_at)
      ON CONFLICT(user_sub_hash,date_bjt) DO UPDATE SET reply_count=reply_count+1,updated_at=excluded.updated_at;
      UPDATE treehole_posts SET reply_count=reply_count+1,updated_at=NEW.created_at WHERE id=NEW.post_id;
    END;

    CREATE TRIGGER IF NOT EXISTS treehole_like_add AFTER INSERT ON treehole_likes WHEN NEW.target_type='post' BEGIN
      UPDATE treehole_posts SET like_count=like_count+1 WHERE id=NEW.target_id;
    END;
    CREATE TRIGGER IF NOT EXISTS treehole_like_remove AFTER DELETE ON treehole_likes WHEN OLD.target_type='post' BEGIN
      UPDATE treehole_posts SET like_count=like_count-1 WHERE id=OLD.target_id;
    END;
    CREATE TRIGGER IF NOT EXISTS treehole_like_toggle AFTER UPDATE OF created_at ON treehole_likes
    WHEN NEW.target_type='post' AND NEW.created_at='' BEGIN
      DELETE FROM treehole_likes WHERE target_type='post' AND target_id=NEW.target_id AND user_sub_hash=NEW.user_sub_hash;
    END;
  `);
  await ensureTreeholeModerationTables(db);
  const ms = Date.now(), now = new Date(ms).toISOString();
  // 单条语句判空并写三帖：并发冷启动不会重复播种，删帖也不会重新播种。
  await db.run(`WITH seeds(uid,cat,pin,title,body) AS (VALUES
      ('official-rules','help',1,'树洞版规｜发帖前请读','欢迎交流真实感受。请勿曝光他人身份或联系方式，不发商业引流，不做人身攻击。回复时只谈经历和建议。'),
      ('official-rant','rant',0,'讨论｜相亲时哪些话让你不知怎么接？','约好见面之前，哪些问题你希望先聊清楚？欢迎只描述场景，不要贴聊天截图或对方身份。'),
      ('official-avoid','avoid',0,'讨论｜初次见面前，你会确认哪些事？','一起整理一份见面安全清单吧。场地选择、消费预期、如何礼貌离开，哪条建议最帮得到你？'))
    INSERT INTO treehole_posts(post_uid,category,is_pinned,title,body,author_sub_hash,author_alias,is_anonymous,created_at,updated_at,created_date_bjt)
    SELECT uid,cat,pin,title,body,'official',?,0,?,?,? FROM seeds WHERE NOT EXISTS(SELECT 1 FROM treehole_posts)`,
    [moderator, now, now, dayBjt(ms)]);
}

const fail = (status, code, message) => ({ ok: false, status, code, message });
const expired = () => fail(401, "AUTH_EXPIRED", "登录状态已失效，请重新登录从简账号。");
const unavailable = () => fail(503, "AUTH_VERIFY_UNAVAILABLE", "身份校验服务暂时不可用，请稍后重试。");
export async function hash(s) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
}
async function identity(sub, displayName, verified = false) {
  return { ok: true, verified, sub, subHash: await hash(sub), displayName: string(displayName) };
}

function decodeBase64UrlUtf8(seg) {
  try {
    const clean = String(seg || "").replace(/-/g, "+").replace(/_/g, "/");
    const pad = clean.length % 4 ? "=".repeat(4 - (clean.length % 4)) : "";
    const bin = atob(clean + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return "";
  }
}

function decodeJwtPayload(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || parts.some(p => !/^[A-Za-z0-9_-]+$/.test(p))) return null;
  const rawJson = decodeBase64UrlUtf8(parts[1]);
  if (!rawJson) return null;
  try {
    const obj = JSON.parse(rawJson);
    return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : null;
  } catch {
    return null;
  }
}

function extractClientIp(req, getHeader) {
  for (const name of ["cf-connecting-ip", "x-forwarded-for", "x-real-ip", "true-client-ip"]) {
    const raw = getHeader(req, name);
    if (!raw) continue;
    const first = String(raw).split(",")[0].trim();
    if (first && first.length <= 64) return first;
  }
  return "";
}

function safeDecodeHeaderName(raw) {
  const s = string(raw);
  if (!s) return "";
  try {
    return decodeURIComponent(s).trim().slice(0, 60);
  } catch {
    return s.slice(0, 60);
  }
}

function isHttpsRequest(req, getHeader) {
  const proto = typeof getHeader === "function" ? string(getHeader(req, "x-forwarded-proto")).toLowerCase() : "";
  if (proto === "https") return true;
  const url = string(req?.url).toLowerCase();
  return url.startsWith("https://");
}

function buildAuthCookieHeader(req, getHeader, token, maxAgeSec) {
  const securePart = isHttpsRequest(req, getHeader) ? "; Secure" : "";
  const val = token ? encodeURIComponent(token) : "";
  return `mr_vtok=${val}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSec}${securePart}`;
}

function parseCookieToken(req, getHeader, cookieName = "mr_vtok") {
  if (typeof getHeader !== "function") return "";
  const rawCookie = string(getHeader(req, "Cookie"));
  if (!rawCookie) return "";
  for (const part of rawCookie.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k !== cookieName) continue;
    const rawVal = part.slice(idx + 1).trim();
    if (!rawVal) return "";
    try {
      return decodeURIComponent(rawVal).trim();
    } catch {
      return rawVal;
    }
  }
  return "";
}

async function exchangeOAuthToken(ctx, db, input, getHeader) {
  const code = string(input?.code);
  const codeVerifier = string(input?.code_verifier);
  if (!code || !codeVerifier) {
    return errorJson(ctx, 400, "INVALID_OAUTH_CODE", "缺少授权码或 PKCE 校验码。");
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(OAUTH_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ code, code_verifier: codeVerifier }),
      redirect: "error",
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return respond(ctx, data && Object.keys(data).length ? data : { error: `OAUTH_HTTP_${res.status}` }, res.status);
    }
    const token = string(data?.token || data?.access_token);
    const user = data?.user || data?.profile || null;
    const jwt = token ? decodeJwtPayload(token) : null;
    const rawSub = user?.sub || user?.id || data?.sub || jwt?.sub || jwt?.user_id || jwt?.uid;
    const sub = typeof rawSub === "string" && rawSub.trim()
      ? rawSub.trim()
      : Number.isSafeInteger(rawSub) ? String(rawSub) : "";
    const name = string(user?.displayName || user?.display_name || user?.name || user?.nickname || jwt?.displayName || jwt?.name);
    const extraHeaders = { "Cache-Control": "private, no-store" };
    let responsePayload = data;
    if (token && sub && db?.ready) {
      const subHash = await hash(sub);
      const profile = await ensureUserProfile(db, {
        sub,
        subHash,
        displayName: name,
        platformName: name,
      });
      const cachedDisplayName = profile?.nickname || name;
      const key = await hash(token);
      await db.run(
        `INSERT INTO treehole_auth_cache(token_hash,user_sub,display_name,expires_at) VALUES(?,?,?,?)
         ON CONFLICT(token_hash) DO UPDATE SET user_sub=excluded.user_sub,display_name=excluded.display_name,expires_at=excluded.expires_at`,
        [key, sub, cachedDisplayName, new Date(Date.now() + AUTH_CACHE_TTL_MS).toISOString()]
      );
      extraHeaders["Set-Cookie"] = buildAuthCookieHeader(ctx.req, getHeader, token, 604800);
      const existingUser = data?.user && typeof data.user === "object" ? data.user : {};
      responsePayload = {
        ...data,
        user: {
          ...existingUser,
          sub,
          account_owner_key: profile.account_owner_key,
          displayName: profile.nickname,
          nickname: profile.nickname,
          member_code: profile.member_code,
          masked_sub: profile.masked_sub,
          is_custom_nickname: profile.is_custom_nickname,
        },
        profile: {
          account_owner_key: profile.account_owner_key,
          member_code: profile.member_code,
          masked_sub: profile.masked_sub,
          nickname: profile.nickname,
          is_custom_nickname: profile.is_custom_nickname,
          platform_name: name || profile.platform_name || "从简用户",
          updated_at: profile.updated_at,
        },
      };
    }
    return ctx.json(responsePayload, 200, extraHeaders);
  } catch (err) {
    return errorJson(ctx, 502, "OAUTH_EXCHANGE_FAILED", `授权换票服务暂时不可达（${err?.message || "network_error"}）。`);
  } finally {
    clearTimeout(timer);
  }
}

async function handleTreeholeLogout(ctx, db, getHeader) {
  const authorization = getHeader(ctx.req, "Authorization");
  const explicitToken =
    string(getHeader(ctx.req, "X-OC-Visitor-Token")) ||
    string(/^Bearer\s+(\S+)$/i.exec(authorization)?.[1]);
  const cookieToken = string(parseCookieToken(ctx.req, getHeader, "mr_vtok"));

  // H1：显式传 token 时仅吊销该显式 token，绝不误删多标签页中其他账号的 Cookie 与会话；
  // 仅当未传显式 token（Cookie 登出）或 Cookie 与显式 token 一致时才清 mr_vtok Cookie。
  const targetToken = explicitToken || cookieToken;
  const shouldClearCookie = !explicitToken || (Boolean(cookieToken) && cookieToken === explicitToken);

  if (targetToken && !targetToken.startsWith("dev-mock:")) {
    if (!db?.ready) {
      return errorJson(ctx, 503, "LOGOUT_REVOKE_FAILED", "服务端会话吊销失败，请稍后重试。");
    }
    try {
      const key = await hash(targetToken);
      await db.run("DELETE FROM treehole_auth_cache WHERE token_hash=?", [key]);
    } catch (_) {
      return errorJson(ctx, 503, "LOGOUT_REVOKE_FAILED", "服务端会话吊销失败，请稍后重试。");
    }
  } else if (!db?.ready) {
    return errorJson(ctx, 503, "LOGOUT_REVOKE_FAILED", "服务端会话吊销失败，请稍后重试。");
  }

  const headers = { "Cache-Control": "private, no-store" };
  if (shouldClearCookie) {
    headers["Set-Cookie"] = buildAuthCookieHeader(ctx.req, getHeader, "", 0);
  }
  return ctx.json({ ok: true, logged_out: true, cookie_cleared: shouldClearCookie }, 200, headers);
}

export async function authenticate(ctx, db, getHeader) {
  const authorization = getHeader(ctx.req, "Authorization");
  const token =
    getHeader(ctx.req, "X-OC-Visitor-Token") ||
    /^Bearer\s+(\S+)$/i.exec(authorization)?.[1] ||
    parseCookieToken(ctx.req, getHeader, "mr_vtok");
  if (!token) return null;

  // 1) 本地开发调试开关（生产环境未配置此环境变量，永不放行）
  if (token.startsWith("dev-mock:")) {
    const enabled = ctx.env?.TREEHOLE_DEV_ALLOW_MOCK_AUTH === "1" ||
      globalThis.process?.env?.TREEHOLE_DEV_ALLOW_MOCK_AUTH === "1";
    const id = /^dev-mock:([a-zA-Z0-9_.-]{1,128})$/.exec(token)?.[1];
    return enabled && id ? identity("dev_mock_" + id, "", true) : expired();
  }

  if (/^oc-cc\./i.test(token) || /\s/.test(token) || token.length < 16) return expired();

  // 2) 仅信任经后端官方 /api/treehole/oauth-exchange 验签换票落库的权威会话缓存（杜绝未验签 JWT / X-OC-Visitor-Sub 冒用）
  const key = await hash(token);
  if (db?.ready) {
    const cached = await db.get(
      "SELECT user_sub,display_name FROM treehole_auth_cache WHERE token_hash=? AND expires_at>?",
      [key, new Date().toISOString()]
    );
    if (cached?.user_sub) return identity(cached.user_sub, cached.display_name, true);
  }

  return expired();
}

const string = v => typeof v === "string" ? v.trim() : "";
const chars = s => Array.from(s);
const RESERVED_NICKNAME_RE =
  /(?:官方|版主|站长|管理员|客服|系统通知|寻缘雷达|每日话题|matchradar|admin|moderator)/i;

// M5：统一保留名校验（先 NFKC + 剥离所有 \p{Cf} 零宽/格式字符与空白/标点/符号，拦截一切拆字冒充）
export function hasReservedNickname(raw) {
  const nfkc = string(raw).normalize("NFKC");
  if (!nfkc) return false;
  const compact = nfkc.replace(/[\p{Cf}\s\p{P}\p{S}]+/gu, "");
  return RESERVED_NICKNAME_RE.test(nfkc) || RESERVED_NICKNAME_RE.test(compact);
}

// M5 + Fix-1：拦截分隔符拆分手机号/QQ/微信号、中文数字连写号码及国际化/带引号/变体邮箱
const OBFUSCATED_CONTACT_PII_PATTERNS = [
  /(?<!\d)(?:\+?86[\s._·*-]*)?1[\s._·*-]*[3-9](?:[\s._·*-]*\d){9}(?!\d)/,
  /(?:q[\s._·*-]*q|扣[\s._·*-]*扣|企[\s._·*-]*鹅)[\s._·*:=+是为号-]*\d(?:[\s._·*-]*\d){4,11}/i,
  /(?:^|[^\d])(?:\d[\s._·*-]+){4,11}\d(?=$|[^\d])/,
  /(?:v|微|威|薇|w)[\s._·*-]*(?:x|信|芯|新)[\s._·*:=+是为号-]*[a-z0-9](?:[\s._·*-]*[a-z0-9_-]){3,}/i,
  /(?:[零〇一二三四五六七八九壹贰叁肆伍陆柒捌玖][\s._·*-]*){5,}/,
  /["“”'](?:\\.|[^"“”'\\\r\n]){1,64}["“”']\s*(?:@|\[at\]|\(at\)|\{at\}|【at】)\s*(?:(?:[\p{L}\p{N}-]+\s*\.\s*)+[\p{L}]{2,}|\[(?:\d{1,3}\.){3}\d{1,3}\])/iu,
  /[\p{L}\p{N}._%+'-]+\s*(?:@|\[at\]|\(at\)|\{at\}|【at】)\s*(?:(?:[\p{L}\p{N}-]+\s*\.\s*)+[\p{L}]{2,}|\[(?:\d{1,3}\.){3}\d{1,3}\])/iu,
  /(?:%22|")?[^\s，。；：！？"']+?%40(?:[\p{L}\p{N}-]+(?:\.|%2e))+[\p{L}]{2,}/iu,
];

export function hasObfuscatedContactPii(raw) {
  const nfkc = string(raw).replace(/\p{Cf}+/gu, "").normalize("NFKC");
  if (!nfkc) return false;
  return OBFUSCATED_CONTACT_PII_PATTERNS.some((re) => re.test(nfkc));
}

const blocked = /zhenai\.com|jiayuan\.com|baihe\.com|tantanapp|soulapp/i;
const masks = [
  // Fix-1：覆盖标准邮箱、带引号本地部分、国际化 Unicode 本地部分、@/[at]/(at)/{at}/【at】及 %40 变体
  /["“”'](?:\\.|[^"“”'\\\r\n]){1,64}["“”']\s*(?:@|\[at\]|\(at\)|\{at\}|【at】)\s*(?:(?:[\p{L}\p{N}-]+\s*\.\s*)+[\p{L}]{2,}|\[(?:\d{1,3}\.){3}\d{1,3}\])/giu,
  /[\p{L}\p{N}._%+'-]+\s*(?:@|\[at\]|\(at\)|\{at\}|【at】)\s*(?:(?:[\p{L}\p{N}-]+\s*\.\s*)+[\p{L}]{2,}|\[(?:\d{1,3}\.){3}\d{1,3}\])/giu,
  /(?:%22|")?[^\s，。；：！？"']+?%40(?:[\p{L}\p{N}-]+(?:\.|%2e))+[\p{L}]{2,}/giu,
  /wxid_[a-z\d_-]+/gi,
  /(?:微信(?:号码?|ID)?|微讯|weixin|wechat|vx|wx|v信|加微|加v)\s*[:=+是为号]*\s*[a-z\d][a-z\d_-]*/gi,
  /(?:v|微|威|薇|w)[\s._·*-]*(?:x|信|芯|新)[\s._·*:=+是为号-]*[a-z\d](?:[\s._·*-]*[a-z\d_-]){3,}/gi,
  /(?:qq(?:号码?)?|扣扣|企鹅号)\s*[:=是为]*\s*\d(?:[\s._·*-]*\d){4,11}(?!\d)/gi,
  /(?<!\d)\d{17}[\dXx](?!\d)/g,
  /(?<!\d)(?:\+?86[- .]?)?1[3-9]\d[- .]?\d{4}[- .]?\d{4}(?!\d)/g,
  /(?<!\d)(?:\+?86[\s._·*-]*)?1[\s._·*-]*[3-9](?:[\s._·*-]*\d){9}(?!\d)/g,
  /一[\s._·*-]*[三四五六七八九](?:[\s._·*-]*[零〇一二三四五六七八九]){9}/g,
  /(?<!\d)(?:\+?86[- .]?)?(?:\(0\d{2,3}\)|0\d{2,3})[- .]?\d{7,8}(?:[-转]\d{1,6})?(?!\d)/g,
  /(?:座机|电话|tel)\s*[:是为]?\s*\d{7,8}(?!\d)/gi,
  /(?<!\d)\d{5,12}(?!\d)/g, // 未加标签的纯数字 QQ 号与其他长号码不可区分，保守脱敏。
];
export function cleanFields(fields) {
  const result = {}, marker = "[已脱敏]";
  let redacted = 0;
  for (const [key, input] of Object.entries(fields)) {
    const source = string(input).replace(/[\u200B-\u200D\uFEFF\p{Cf}]/gu, "");
    // 在规范化副本上识别全角号码，映射回原文，只替换敏感片段，保留中文标点。
    const starts = [], ends = [];
    let value = "", offset = 0;
    for (const ch of source) {
      const norm = ch.normalize("NFKC");
      value += norm;
      for (let i=0; i<norm.length; i++) { starts.push(offset); ends.push(offset+ch.length); }
      offset += ch.length;
    }
    // 浏览器会将 URL 主机中的百分号编码还原；筛查同样按解码后的域名判断。
    if (blocked.test(value.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex,16))))) return null;
    // 合并在原文中的匹配区间，以免一项规则先遮掉前缀、另一项规则漏掉后半段。
    const ranges = masks.flatMap(re => Array.from(value.matchAll(re), m => [starts[m.index], ends[m.index + m[0].length - 1]]));
    let end = 0, clean = "";
    for (const [a,b] of ranges.sort((x,y) => x[0]-y[0])) {
      if (a >= end) clean += source.slice(end,a) + marker;
      end = Math.max(end,b);
    }
    if (ranges.length) redacted = 1;
    clean += source.slice(end);
    result[key] = key === "alias" && hasReservedNickname(clean) ? "树友" : clean;
  }
  return { ...result, redacted };
}

async function quota(db, subHash, ms = Date.now()) {
  const date = dayBjt(ms);
  const row = subHash && await db.get("SELECT post_count, reply_count, image_scan_count FROM treehole_daily_quota WHERE user_sub_hash=? AND date_bjt=?", [subHash, date]);
  const used = row?.post_count || 0;
  const replyUsed = row?.reply_count || 0;
  const imageScanUsed = row?.image_scan_count || 0;
  return {
    logged_in: Boolean(subHash),
    daily_limit: POST_LIMIT,
    used,
    remaining: Math.max(0, POST_LIMIT - used),
    reply_daily_limit: REPLY_LIMIT,
    reply_used: replyUsed,
    reply_remaining: Math.max(0, REPLY_LIMIT - replyUsed),
    image_scan_daily_limit: IMAGE_SCAN_LIMIT,
    image_scan_used: imageScanUsed,
    image_scan_remaining: Math.max(0, IMAGE_SCAN_LIMIT - imageScanUsed),
    max_images_per_post: MAX_IMAGES_PER_POST,
    max_images_per_reply: MAX_IMAGES_PER_REPLY,
    date_bjt: date,
    reset_date_bjt: dayBjt(ms + DAY),
  };
}

// 只选择公开字段；数据库完成归属/点赞判断，不把账号或摘要交给客户端。
const postFields = `p.id,p.post_uid,p.author_alias,p.category,p.city,p.title,p.body,p.is_anonymous,p.is_pinned,
  p.like_count,p.reply_count,p.view_count,p.pii_redacted,p.status,
  p.intro_card_json,p.expires_at,p.renew_count,p.auto_hidden_reason,p.auto_hidden_at,
  p.created_at,p.updated_at,
  EXISTS(SELECT 1 FROM treehole_likes l WHERE l.target_type='post' AND l.target_id=p.id AND l.user_sub_hash=?) AS liked,
  p.author_sub_hash=? AS is_mine`;
const replyFields = `id,reply_uid,floor_no,author_alias,is_op,body,like_count,pii_redacted,created_at,author_sub_hash=? AS is_mine`;

function safeParseJson(raw) {
  const s = string(raw);
  if (!s) return null;
  try {
    const obj = JSON.parse(s);
    return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : null;
  } catch {
    return null;
  }
}

function decodePercentBounded(raw, maxRounds = 3) {
  let cur = String(raw || "");
  let rounds = 0;
  for (let i = 0; i < maxRounds; i++) {
    const next = cur.replace(/%([0-9a-f]{2})/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return code >= 0x20 && code <= 0x7e ? String.fromCharCode(code) : `%${hex}`;
    });
    if (next === cur) break;
    cur = next;
    rounds++;
  }
  const stillEncoded = rounds >= maxRounds && /%(?:2[0-9a-f]|[3-6][0-9a-f]|7[0-9a-e])/i.test(cur);
  return { decoded: cur, stillEncoded };
}

function hasIntroBlockedLinkOrDomain(raw) {
  const nfkc = string(raw).replace(/[\u200B-\u200D\uFEFF\p{Cf}]/gu, "").normalize("NFKC");
  if (!nfkc) return false;
  if (blocked.test(nfkc) || INTRO_URL_RE.test(nfkc)) return true;
  const { decoded, stillEncoded } = decodePercentBounded(nfkc, 3);
  if (stillEncoded) return true;
  const decodedNorm = decoded.replace(/[\u200B-\u200D\uFEFF\p{Cf}]/gu, "").normalize("NFKC");
  return blocked.test(decodedNorm) || INTRO_URL_RE.test(decodedNorm);
}

function redactObfuscatedContactPii(raw) {
  const source = string(raw).replace(/[\u200B-\u200D\uFEFF\p{Cf}]/gu, "");
  if (!source || !hasObfuscatedContactPii(source)) {
    return { text: source, redacted: false };
  }
  const starts = [], ends = [];
  let value = "", offset = 0;
  for (const ch of source) {
    const norm = ch.normalize("NFKC");
    value += norm;
    for (let i = 0; i < norm.length; i++) { starts.push(offset); ends.push(offset + ch.length); }
    offset += ch.length;
  }
  const ranges = OBFUSCATED_CONTACT_PII_REPLACE_RES.flatMap((re) =>
    Array.from(value.matchAll(re), (m) => [starts[m.index], ends[m.index + m[0].length - 1]])
  );
  if (!ranges.length) {
    let fallback = value;
    for (const re of OBFUSCATED_CONTACT_PII_REPLACE_RES) {
      fallback = fallback.replace(re, "[已脱敏]");
    }
    return { text: fallback, redacted: fallback !== source };
  }
  let end = 0, clean = "";
  for (const [a, b] of ranges.sort((x, y) => x[0] - y[0])) {
    if (a >= end) clean += source.slice(end, a) + "[已脱敏]";
    end = Math.max(end, b);
  }
  clean += source.slice(end);
  return { text: clean, redacted: true };
}

function parseStrictInt(val) {
  if (typeof val === "number") return Number.isInteger(val) ? val : null;
  if (typeof val === "string" && /^\d+$/.test(val.trim())) {
    const n = Number(val.trim());
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

function normalizeIntroGender(raw) {
  const s = string(raw);
  if (s === "M" || s === "m" || s === "男") return "M";
  if (s === "F" || s === "f" || s === "女") return "F";
  return "";
}

function sanitizeIntroTextBundle(fieldsMap) {
  for (const val of Object.values(fieldsMap)) {
    if (!val) continue;
    const pol = checkImmediateContentPolicy({ title: "", body: val, alias: "" });
    if (pol.blocked) {
      return { ok: false, status: 400, code: "CONTENT_POLICY_BLOCKED", message: pol.reason };
    }
    if (hasIntroBlockedLinkOrDomain(val)) {
      return { ok: false, status: 400, code: "BLOCKED_DOMAIN", message: "自荐卡严禁包含外部链接或商业婚介引流信息。" };
    }
  }

  const cleaned = cleanFields(fieldsMap);
  if (!cleaned) {
    return { ok: false, status: 400, code: "BLOCKED_DOMAIN", message: "自荐卡严禁包含外部链接或商业婚介引流信息。" };
  }

  let redacted = cleaned.redacted ? 1 : 0;
  const sanitized = {};
  for (const k of Object.keys(fieldsMap)) {
    let v = cleaned[k];
    if (hasObfuscatedContactPii(v)) {
      const obf = redactObfuscatedContactPii(v);
      v = obf.text;
      if (obf.redacted) redacted = 1;
    }
    sanitized[k] = v;
  }

  return { ok: true, redacted, fields: sanitized };
}

function validateAndSanitizeIntroCard(rawCard, { title = "", body = "", city = "" } = {}, ms = Date.now()) {
  if (!rawCard || typeof rawCard !== "object" || Array.isArray(rawCard)) {
    return { ok: false, status: 400, code: "INVALID_INPUT", message: "发布自荐帖须提供完整的结构化自荐卡对象 intro_card。" };
  }
  const gender = normalizeIntroGender(rawCard.gender);
  if (!gender) {
    return { ok: false, status: 400, code: "INVALID_INPUT", message: "自荐卡性别仅支持男生(M)或女生(F)。" };
  }
  const currentYear = new Date(ms + DATESHIFT).getUTCFullYear();
  const maxBirthYear = currentYear - 18;
  const birthYear = parseStrictInt(rawCard.birth_year);
  if (birthYear === null || birthYear < 1965 || birthYear > maxBirthYear) {
    return { ok: false, status: 400, code: "INVALID_INPUT", message: `自荐卡出生年份须为 1965–${maxBirthYear} 的整数（须年满 18 岁）。` };
  }
  const heightCm = parseStrictInt(rawCard.height_cm);
  if (heightCm === null || heightCm < 140 || heightCm > 220) {
    return { ok: false, status: 400, code: "INVALID_INPUT", message: "自荐卡身高须为 140–220 cm 的整数。" };
  }
  const education = string(rawCard.education);
  if (!INTRO_EDUCATION_ENUM.has(education)) {
    return { ok: false, status: 400, code: "INVALID_INPUT", message: "请选择有效的学历选项。" };
  }
  const maritalStatus = string(rawCard.marital_status);
  if (!INTRO_MARITAL_ENUM.has(maritalStatus)) {
    return { ok: false, status: 400, code: "INVALID_INPUT", message: "请选择有效的婚况选项。" };
  }
  const incomeBand = rawCard.income_band === undefined || rawCard.income_band === null ? "" : string(rawCard.income_band);
  if (!INTRO_INCOME_ENUM.has(incomeBand)) {
    return { ok: false, status: 400, code: "INVALID_INPUT", message: "请选择有效的年收入区间选项。" };
  }
  const housingCar = rawCard.housing_car === undefined || rawCard.housing_car === null ? "" : string(rawCard.housing_car);
  if (!INTRO_HOUSING_CAR_ENUM.has(housingCar)) {
    return { ok: false, status: 400, code: "INVALID_INPUT", message: "请选择有效的房车情况选项。" };
  }

  const occupationArea = string(rawCard.occupation_area);
  const rawCityLive = string(rawCard.city_live);
  const hometown = string(rawCard.hometown);
  const aboutMe = string(rawCard.about_me);
  const lookingFor = string(rawCard.looking_for);

  if (!inRange(occupationArea, 2, 30)) {
    return { ok: false, status: 400, code: "INVALID_INPUT", message: "职业/行业领域须为 2–30 字。" };
  }
  if (!inRange(rawCityLive, 0, 24)) {
    return { ok: false, status: 400, code: "INVALID_INPUT", message: "现居城市不超过 24 字。" };
  }
  if (!inRange(hometown, 0, 24)) {
    return { ok: false, status: 400, code: "INVALID_INPUT", message: "籍贯不超过 24 字。" };
  }
  if (!inRange(aboutMe, 10, 300)) {
    return { ok: false, status: 400, code: "INVALID_INPUT", message: "「关于我」须为 10–300 字。" };
  }
  if (!inRange(lookingFor, 10, 300)) {
    return { ok: false, status: 400, code: "INVALID_INPUT", message: "「期待的 TA」须为 10–300 字。" };
  }

  // H3：先合并 city_live 回退，再对标题/正文/城市/全部自荐卡文本统一执行同一严格脱敏策略
  const mergedCityLive = rawCityLive || chars(string(city)).slice(0, 24).join("");
  const bundle = sanitizeIntroTextBundle({
    title: string(title),
    body: string(body),
    city: string(city),
    occupation_area: occupationArea,
    city_live: mergedCityLive,
    hometown,
    about_me: aboutMe,
    looking_for: lookingFor,
  });
  if (!bundle.ok) return bundle;

  const s = bundle.fields;
  const finalCityLive = chars(s.city_live).slice(0, 24).join("");
  return {
    ok: true,
    redacted: bundle.redacted,
    title: s.title,
    body: string(s.body) ? s.body : s.about_me,
    city: s.city,
    card: {
      gender,
      birth_year: birthYear,
      height_cm: heightCm,
      education,
      marital_status: maritalStatus,
      occupation_area: s.occupation_area,
      city_live: finalCityLive,
      hometown: s.hometown,
      income_band: incomeBand,
      housing_car: housingCar,
      about_me: s.about_me,
      looking_for: s.looking_for,
    },
  };
}

function publicPost(p, images = [], pendingRescans = null) {
  const isMine = Boolean(p.is_mine);
  const status = p.status || "published";
  const {
    intro_card_json,
    auto_hidden_reason,
    auto_hidden_at,
    ...rest
  } = p;
  const out = {
    ...rest,
    status,
    intro_card: p.category === "intro" && intro_card_json ? safeParseJson(intro_card_json) : null,
    expires_at: p.expires_at || "",
    renew_count: Number(p.renew_count || 0),
    max_renew_count: MAX_INTRO_RENEW_COUNT,
    auto_hidden_reason: isMine && status === "auto_hidden" ? (auto_hidden_reason || "") : "",
    auto_hidden_at: isMine && status === "auto_hidden" ? (auto_hidden_at || "") : "",
    excerpt: chars(p.body).slice(0, 120).join(""),
    liked: Boolean(p.liked),
    is_mine: isMine,
    images,
  };
  if (isMine && Array.isArray(pendingRescans)) {
    out.pending_rescans = pendingRescans;
  }
  return out;
}
function publicReply(r, images = []) { return { ...r, is_mine: Boolean(r.is_mine), images }; }
const idColumn = id => /^\d+$/.test(id) ? "id" : "post_uid";
function findPost(db, id, user, nowIso = new Date().toISOString()) {
  return db.get(
    `SELECT ${postFields} FROM treehole_posts p
     WHERE p.${idColumn(id)}=? AND p.status='published' AND (p.expires_at='' OR p.expires_at>?)`,
    [user, user, id, nowIso]
  );
}
const inRange = (v, min, max) => { const n = chars(string(v)).length; return n >= min && n <= max; };
// 同一 URL 可同时返回游客/个人视图，不允许共享缓存复用它。
const respond = (ctx, data, status=200) => ctx.json(data,status,{"Cache-Control":"private, no-store"});
const errorJson = (ctx,status,code,message,extra={}) => respond(ctx,{ok:false,code,message,...extra},status);
const missing = ctx => errorJson(ctx,404,"NOT_FOUND","未找到该树洞帖。");
const invalid = (ctx,msg) => errorJson(ctx,400,"INVALID_INPUT",msg);
const blockedInput = ctx => errorJson(ctx,400,"BLOCKED_DOMAIN","内容含禁止引流的商业婚恋域名。");
const aliasFor = (input, defaultName) => string(input) || defaultName || "匿名树友";
const positive = (value, fallback) => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 1 ? n : fallback;
};

const normalizeCat = (v) => {
  const s = string(v).toLowerCase();
  if (s === "pitfall" || s === "avoid" || s === "避坑") return "avoid";
  if (s === "吐槽") return "rant";
  if (s === "求助") return "help";
  if (s === "自荐") return "intro";
  if (s === "报喜") return "goodnews";
  return s;
};

async function list(ctx, db, user, q) {
  try {
    await ensureDailyOfficialTopic(db, Date.now());
  } catch (_) {}
  const category = normalizeCat(q.category) || "all";
  if (category !== "all" && !CATEGORIES.includes(category)) return invalid(ctx,"未知板块。");
  const orders = { latest:"p.created_at DESC", hot:"(p.like_count*3+p.reply_count*2+p.view_count) DESC",
    replies:"p.reply_count DESC" };
  const sort = q.sort || "latest";
  if (!Object.hasOwn(orders,sort)) return invalid(ctx,"未知排序方式。");
  const page = positive(q.page,1), limit = Math.min(positive(q.limit,20),50);
  const nowIso = new Date().toISOString();
  const params = [nowIso], where = ["p.status='published'", "(p.expires_at='' OR p.expires_at>?)"];
  if (user) {
    const blockedSet = await getBlockedSubHashSet(db, user);
    if (blockedSet.size > 0) {
      const blockedList = Array.from(blockedSet);
      where.push(`p.author_sub_hash NOT IN (${blockedList.map(() => "?").join(",")})`);
      params.push(...blockedList);
    }
  }
  if (string(q.city)) { where.push("p.city=?"); params.push(string(q.city)); }
  if (string(q.q)) { where.push("(instr(lower(p.title),lower(?))>0 OR instr(lower(p.body),lower(?))>0)"); params.push(string(q.q),string(q.q)); }
  const counts = Object.fromEntries(["all",...CATEGORIES].map(k => [k,0]));
  for (const row of await db.query(`SELECT p.category,COUNT(*) AS n FROM treehole_posts p WHERE ${where.join(" AND ")} GROUP BY p.category`,params)) {
    counts[row.category] = row.n;
    counts.all += row.n;
  }
  let total = counts[category];
  const offset = (page-1)*limit;
  if (category !== "all") { where.push("p.category=?"); params.push(category); }
  let hasIntroExtraFilter = false;
  if (category === "intro") {
    const introGender = normalizeIntroGender(q.intro_gender);
    if (introGender === "M" || introGender === "F") {
      where.push("p.intro_card_json <> '' AND json_extract(CASE WHEN json_valid(p.intro_card_json) THEN p.intro_card_json ELSE '{}' END, '$.gender') = ?");
      params.push(introGender);
      hasIntroExtraFilter = true;
    }
    const introEdu = string(q.intro_edu);
    if (introEdu === "bachelor_plus") {
      where.push("p.intro_card_json <> '' AND json_extract(CASE WHEN json_valid(p.intro_card_json) THEN p.intro_card_json ELSE '{}' END, '$.education') IN ('bachelor','master','phd')");
      hasIntroExtraFilter = true;
    } else if (introEdu === "master_plus") {
      where.push("p.intro_card_json <> '' AND json_extract(CASE WHEN json_valid(p.intro_card_json) THEN p.intro_card_json ELSE '{}' END, '$.education') IN ('master','phd')");
      hasIntroExtraFilter = true;
    }
  }
  if (hasIntroExtraFilter) {
    const cntRow = await db.get(`SELECT COUNT(*) AS n FROM treehole_posts p WHERE ${where.join(" AND ")}`, params);
    total = Number(cntRow?.n || 0);
  }
  const rows = offset >= total ? [] : await db.query(`SELECT ${postFields} FROM treehole_posts p WHERE ${where.join(" AND ")}
    ORDER BY p.is_pinned DESC,${orders[sort]},p.created_at DESC,p.id DESC LIMIT ? OFFSET ?`, [user,user,...params,limit,offset]);
  const imgMap = await loadPublishedImagesMap(db, "post", rows.map(r => r.id));
  const myPostIds = user ? rows.filter(r => r.is_mine).map(r => r.id) : [];
  const pendingRescanMap = myPostIds.length ? await loadAuthorPendingRescansMap(db, user, myPostIds) : new Map();
  return respond(ctx,{
    ok:true,
    posts:rows.map(r => publicPost(r, imgMap.get(r.id) || [], r.is_mine ? (pendingRescanMap.get(r.id) || []) : null)),
    total,page,limit,has_more:offset+limit<total,
    category_counts:counts,my_quota:await quota(db,user),
  });
}

async function createPost(ctx,db,auth,input,getHeader) {
  const ban = await isUserBanned(db, auth.subHash);
  if (ban.banned) {
    return errorJson(ctx,403,"USER_BANNED",ban.reason || "您当前处于临时封禁期，暂时无法发布树洞帖。",{ banned_until: ban.banned_until });
  }
  if (hasRawImageBypassField(input)) {
    return errorJson(ctx,400,"IMAGE_SCAN_REQUIRED","严禁跳过 AI 视觉安全扫描直接提交原始图片数据，请先上传扫描后再绑定发布。");
  }
  const cat = normalizeCat(input.category);
  const bodyText = input.body ?? input.content;
  const aliasText = input.author_alias ?? input.alias;
  if (!CATEGORIES.includes(cat)) {
    return invalid(ctx,"请选择有效板块；标题 2–80 字，正文 8–2000 字，城市和马甲不超过 80 字。");
  }

  const ms = Date.now(), now = new Date(ms).toISOString(), date = dayBjt(ms);
  let introResult = null;
  let expiresAt = "";
  let complianceAckedAt = "";

  const validBodyRange = cat === "intro" ? inRange(bodyText, 0, 2000) : inRange(bodyText, 8, 2000);
  if (cat === "intro") {
    if (input.compliance_ack !== true) {
      return errorJson(ctx, 400, "COMPLIANCE_ACK_REQUIRED", "发布自荐卡前须阅读并勾选真实性与隐私合规声明。");
    }
    // 仅缺省(undefined)回落 14 天；显式 null/非 7|14 均返 400
    const rawTtl = input.ttl_days === undefined ? 14 : input.ttl_days;
    if (typeof rawTtl !== "number" || !Number.isInteger(rawTtl) || !INTRO_TTL_DAYS.has(rawTtl)) {
      return invalid(ctx, "自荐卡有效期仅支持 7 天或 14 天。");
    }
    if (!inRange(input.title, 2, 80) || !validBodyRange || !inRange(input.city, 0, 80) || !inRange(aliasText, 0, 80)) {
      return invalid(ctx, "标题 2–80 字，补充正文不超过 2000 字，城市和马甲不超过 80 字。");
    }
    introResult = validateAndSanitizeIntroCard(
      input.intro_card,
      { title: input.title, body: bodyText, city: input.city },
      ms
    );
    if (!introResult.ok) {
      return errorJson(ctx, introResult.status, introResult.code, introResult.message);
    }
    expiresAt = new Date(ms + rawTtl * DAY).toISOString();
    complianceAckedAt = now;
  } else if (!inRange(input.title,2,80) || !validBodyRange ||
      !inRange(input.city,0,80) || !inRange(aliasText,0,80)) {
    return invalid(ctx,"请选择有效板块；标题 2–80 字，正文 8–2000 字，城市和马甲不超过 80 字。");
  }
  const policy = checkImmediateContentPolicy({ title: input.title, body: bodyText, alias: aliasText });
  if (policy.blocked) return errorJson(ctx,400,"CONTENT_POLICY_BLOCKED",policy.reason);
  // M5：普通用户发帖马甲严禁冒充官方/版主/每日话题或暗藏拆分/中文数字联系方式
  if (string(aliasText)) {
    if (hasReservedNickname(aliasText)) {
      return errorJson(ctx, 400, "INVALID_NICKNAME", "马甲不可包含官方、版主、每日话题、管理员、客服或平台名称等保留称谓。");
    }
    if (hasObfuscatedContactPii(aliasText)) {
      return errorJson(ctx, 400, "INVALID_NICKNAME", "马甲不可包含手机号、微信号、QQ 或邮箱。");
    }
  }
  const anon = [false,0].includes(input.is_anonymous) ? 0 : 1;
  let defaultNonAnonAlias = auth.displayName;
  if (!anon && !string(aliasText)) {
    try {
      const prof = await ensureUserProfile(db, auth);
      if (prof?.nickname) defaultNonAnonAlias = prof.nickname;
    } catch (_) {}
  }
  // M5：对最终准备落库的 candidateAlias（含显式手填、档案昵称或回退展示名）统一执行保留名 + 隐蔽 PII 检查
  const candidateAlias = aliasFor(aliasText, anon ? "" : defaultNonAnonAlias);
  if (hasReservedNickname(candidateAlias)) {
    return errorJson(ctx, 400, "INVALID_NICKNAME", "马甲不可包含官方、版主、每日话题、管理员、客服或平台名称等保留称谓。");
  }
  if (hasObfuscatedContactPii(candidateAlias)) {
    return errorJson(ctx, 400, "INVALID_NICKNAME", "马甲不可包含手机号、微信号、QQ 或邮箱。");
  }
  let finalTitle = "";
  let finalBody = "";
  let finalCity = "";
  let finalAlias = "";
  let introCardJson = "";
  let piiRedacted = 0;

  if (cat === "intro" && introResult) {
    const aliasClean = cleanFields({ alias: candidateAlias });
    if (!aliasClean) return blockedInput(ctx);
    if (aliasClean.alias.includes("[已脱敏]")) {
      return errorJson(ctx, 400, "INVALID_NICKNAME", "马甲不可包含手机号、微信号、QQ 或邮箱。");
    }
    finalTitle = introResult.title;
    finalBody = introResult.body;
    finalCity = introResult.city;
    finalAlias = aliasClean.alias;
    introCardJson = JSON.stringify(introResult.card);
    piiRedacted = (introResult.redacted || aliasClean.redacted) ? 1 : 0;
  } else {
    const f = cleanFields({title:input.title,body:bodyText,city:input.city,alias:candidateAlias});
    if (!f) return blockedInput(ctx);
    if (f.alias.includes("[已脱敏]")) {
      return errorJson(ctx, 400, "INVALID_NICKNAME", "马甲不可包含手机号、微信号、QQ 或邮箱。");
    }
    finalTitle = f.title;
    finalBody = f.body;
    finalCity = f.city;
    finalAlias = f.alias;
    piiRedacted = f.redacted ? 1 : 0;
  }
  const uid = newUid(), user = auth.subHash;

  const imgCheck = await validatePendingImageUids(db, user, input.image_uids, MAX_IMAGES_PER_POST, now);
  if (!imgCheck.ok) return errorJson(ctx, imgCheck.status, imgCheck.code, imgCheck.message);

  const pendingRescanCheck = await validatePendingRescanUids(
    db,
    user,
    input.pending_rescan_uids,
    Math.max(0, MAX_IMAGES_PER_POST - imgCheck.uids.length),
    now
  );
  if (!pendingRescanCheck.ok) {
    return errorJson(ctx, pendingRescanCheck.status, pendingRescanCheck.code, pendingRescanCheck.message);
  }

  // 未经后端 oauth-exchange 验签的存量/外源令牌：叠加同 IP 每日发帖护栏，防脚本伪造 sub 刷屏
  let ipQuotaKey = "";
  if (!auth.verified) {
    const preUserQuota = await quota(db, user, ms);
    if (preUserQuota.used >= POST_LIMIT) {
      return errorJson(ctx,429,"TREEHOLE_DAILY_LIMIT",`每个账号每日最多发布 ${POST_LIMIT} 篇树洞帖，您今日 ${POST_LIMIT}/${POST_LIMIT} 篇额度已用完，明日 00:00（北京时间）重置。`,{ quota:preUserQuota });
    }
    const clientIp = extractClientIp(ctx.req, getHeader);
    if (clientIp) {
      ipQuotaKey = "ip:" + await hash(clientIp);
      const ipRow = await db.get(
        "SELECT post_count FROM treehole_daily_quota WHERE user_sub_hash=? AND date_bjt=?",
        [ipQuotaKey, date]
      );
      if ((ipRow?.post_count || 0) >= UNVERIFIED_IP_POST_LIMIT) {
        return errorJson(
          ctx,
          429,
          "TREEHOLE_IP_LIMIT",
          "当前网络今日发帖频率已达上限，请重新登录后再试或明日 00:00（北京时间）重置。"
        );
      }
    }
  }

  // M2 + R4：发帖 + 绑图 + 绑待补审占位 + 扣额纳入同一紧致 SQLite 事务（全程仅使用 tx 绝不自锁）
  let txResult;
  try {
    txResult = await runInDbTransaction(db, async (tx) => {
      await tx.run(`INSERT INTO treehole_posts(post_uid,author_sub_hash,author_alias,category,city,title,body,is_anonymous,
          pii_redacted,intro_card_json,expires_at,compliance_acked_at,created_at,updated_at,created_date_bjt)
        SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE COALESCE((SELECT post_count FROM treehole_daily_quota WHERE user_sub_hash=? AND date_bjt=?),0) < ?`,
        [uid,user,finalAlias,cat,finalCity,finalTitle,finalBody,anon,piiRedacted,introCardJson,expiresAt,complianceAckedAt,now,now,date,user,date,POST_LIMIT]);
      const p = await findPost(tx,uid,user,now);
      if (!p) {
        const err = new Error("TREEHOLE_DAILY_LIMIT");
        err.code = "TREEHOLE_DAILY_LIMIT";
        err.status = 429;
        throw err;
      }

      const boundImages = await bindImagesToTarget(tx, user, imgCheck.uids, "post", p.id, now, { strict: true });
      const boundPendingRescans = await bindPendingRescansToPost(tx, user, pendingRescanCheck.uids, p.id, now, { strict: true });

      if (ipQuotaKey) {
        await tx.run(
          `INSERT INTO treehole_daily_quota(user_sub_hash,date_bjt,post_count,updated_at) VALUES(?,?,1,?)
           ON CONFLICT(user_sub_hash,date_bjt) DO UPDATE SET post_count=post_count+1,updated_at=excluded.updated_at`,
          [ipQuotaKey, date, now]
        );
      }
      return { p, boundImages, boundPendingRescans };
    });
  } catch (err) {
    if (err?.code === "TREEHOLE_DAILY_LIMIT") {
      const used = await quota(db, user, ms);
      return errorJson(ctx,429,"TREEHOLE_DAILY_LIMIT",`每个账号每日最多发布 ${POST_LIMIT} 篇树洞帖，您今日 ${POST_LIMIT}/${POST_LIMIT} 篇额度已用完，明日 00:00（北京时间）重置。`,{ quota:used });
    }
    if (err?.code === "IMAGE_BIND_CONFLICT") {
      return errorJson(ctx, 409, "IMAGE_BIND_CONFLICT", err.publicMessage || "所选图片或待补审占位已被其他帖子占用，请刷新后重试。");
    }
    throw err;
  }

  const used = await quota(db, user, ms);
  return respond(
    ctx,
    { ok: true, post: publicPost(txResult.p, txResult.boundImages, txResult.boundPendingRescans), quota: used, pii_redacted: piiRedacted },
    201
  );
}

async function reply(ctx,db,user,p,input) {
  const ban = await isUserBanned(db, user);
  if (ban.banned) {
    return errorJson(ctx,403,"USER_BANNED",ban.reason || "您当前处于临时封禁期，暂时无法回复树洞帖。",{ banned_until: ban.banned_until });
  }
  if (hasRawImageBypassField(input)) {
    return errorJson(ctx,400,"IMAGE_SCAN_REQUIRED","严禁跳过 AI 视觉安全扫描直接提交原始图片数据，请先上传扫描后再绑定回复。");
  }
  const bodyText = input.body ?? input.content;
  const aliasText = input.author_alias ?? input.alias;
  if (!inRange(bodyText,2,800) || !inRange(aliasText,0,80)) return invalid(ctx,"回复正文 2–800 字，马甲不超过 80 字。");
  const policy = checkImmediateContentPolicy({ body: bodyText, alias: aliasText });
  if (policy.blocked) return errorJson(ctx,400,"CONTENT_POLICY_BLOCKED",policy.reason);
  const candidateAlias = aliasFor(aliasText, "");
  if (hasReservedNickname(candidateAlias)) {
    return errorJson(ctx, 400, "INVALID_NICKNAME", "马甲不可包含官方、版主、每日话题、管理员、客服或平台名称等保留称谓。");
  }
  if (hasObfuscatedContactPii(candidateAlias)) {
    return errorJson(ctx, 400, "INVALID_NICKNAME", "马甲不可包含手机号、微信号、QQ 或邮箱。");
  }
  const f = cleanFields({body:bodyText,alias:candidateAlias});
  if (!f) return blockedInput(ctx);
  if (f.alias.includes("[已脱敏]")) {
    return errorJson(ctx, 400, "INVALID_NICKNAME", "马甲不可包含手机号、微信号、QQ 或邮箱。");
  }
  const ms = Date.now(), now = new Date(ms).toISOString(), uid = newUid();
  const imgCheck = await validatePendingImageUids(db, user, input.image_uids, MAX_IMAGES_PER_REPLY, now);
  if (!imgCheck.ok) return errorJson(ctx, imgCheck.status, imgCheck.code, imgCheck.message);

  // M2 + R4：回帖 + 绑图 + 计费纳入同一紧致 SQLite 事务（全程仅使用 tx 绝不自锁）
  let txResult;
  try {
    txResult = await runInDbTransaction(db, async (tx) => {
      await tx.run(`INSERT INTO treehole_replies(reply_uid,post_id,author_sub_hash,author_alias,floor_no,is_op,body,pii_redacted,created_at)
        SELECT ?,p.id,?,?,1+COALESCE((SELECT MAX(floor_no) FROM treehole_replies WHERE post_id=p.id),0),p.author_sub_hash=?,?,?,?
        FROM treehole_posts p WHERE p.id=? AND p.status='published' AND (p.expires_at='' OR p.expires_at>?) AND
        COALESCE((SELECT reply_count FROM treehole_daily_quota WHERE user_sub_hash=? AND date_bjt=?),0) < ?`,
        [uid,user,f.alias,user,f.body,f.redacted,now,p.id,now,user,dayBjt(ms),REPLY_LIMIT]);
      const r = await tx.get(`SELECT ${replyFields} FROM treehole_replies WHERE reply_uid=?`,[user,uid]);
      const parent = await tx.get("SELECT reply_count FROM treehole_posts WHERE id=? AND status='published' AND (expires_at='' OR expires_at>?)",[p.id,now]);
      if (!parent) {
        const err = new Error("NOT_FOUND");
        err.code = "NOT_FOUND";
        throw err;
      }
      if (!r) {
        const err = new Error("TREEHOLE_REPLY_LIMIT");
        err.code = "TREEHOLE_REPLY_LIMIT";
        throw err;
      }
      const boundImages = await bindImagesToTarget(tx, user, imgCheck.uids, "reply", r.id, now, { strict: true });
      return { r, parent, boundImages };
    });
  } catch (err) {
    if (err?.code === "NOT_FOUND") return missing(ctx);
    if (err?.code === "TREEHOLE_REPLY_LIMIT") {
      const currentQuota = await quota(db, user, ms);
      return errorJson(ctx,429,"TREEHOLE_REPLY_LIMIT",`每个账号每日最多回复 ${REPLY_LIMIT} 条，您今日 ${REPLY_LIMIT}/${REPLY_LIMIT} 条额度已用完，明日 00:00（北京时间）重置。`,{ quota:currentQuota });
    }
    if (err?.code === "IMAGE_BIND_CONFLICT") {
      return errorJson(ctx, 409, "IMAGE_BIND_CONFLICT", err.publicMessage || "所选图片已被其他内容绑定或已过期，请重新扫描后再试。");
    }
    throw err;
  }

  const currentQuota = await quota(db, user, ms);
  return respond(
    ctx,
    { ok: true, reply: publicReply(txResult.r, txResult.boundImages), reply_count: txResult.parent.reply_count, quota: currentQuota },
    201
  );
}

export async function handleTreehole(ctx,db,method,path,deps) {
  const {
    getQueryParams,
    getHeader,
    readJsonBody,
    extractAuthFromReq,
    extractJsonFromText,
    extractTextFromAiResponse,
    validateOfficialBaseUrl,
    normalizeModelSlug,
  } = deps || {};
  if (method === "POST" && path === "/api/treehole/oauth-exchange") {
    return exchangeOAuthToken(ctx, db, await readJsonBody(ctx.req), getHeader);
  }
  if (method === "POST" && path === "/api/treehole/logout") {
    return handleTreeholeLogout(ctx, db, getHeader);
  }
  if (method === "GET" && path === "/api/treehole/patrol/status") {
    return handlePatrolStatus(ctx, db);
  }
  if (method === "GET" && path === "/api/treehole/patrol/pending") {
    return handlePatrolPending(ctx, db, { getHeader });
  }
  if (method === "POST" && path === "/api/treehole/patrol/apply") {
    return handlePatrolApply(ctx, db, { getHeader, readJsonBody });
  }
  if (method === "POST" && path === "/api/treehole/images/scan") {
    const auth = await authenticate(ctx, db, getHeader);
    if (!auth) return errorJson(ctx, 401, "LOGIN_REQUIRED", "请先登录从简账号。");
    if (!auth.ok || auth.verified !== true) {
      return errorJson(ctx, auth.status || 401, auth.code || "AUTH_EXPIRED", auth.message || "登录状态已失效，请重新登录从简账号。");
    }
    if (!db.ready) return errorJson(ctx, 503, "DATABASE_UNAVAILABLE", "树洞数据库暂时不可用。");
    return handleImageScan(ctx, db, auth, {
      getHeader,
      readJsonBody,
      extractAuthFromReq,
      extractJsonFromText,
      extractTextFromAiResponse,
      validateOfficialBaseUrl,
      normalizeModelSlug,
    });
  }
  if (method === "POST" && path === "/api/treehole/images/rescan") {
    const auth = await authenticate(ctx, db, getHeader);
    if (!auth) return errorJson(ctx, 401, "LOGIN_REQUIRED", "请先登录从简账号。");
    if (!auth.ok || auth.verified !== true) {
      return errorJson(ctx, auth.status || 401, auth.code || "AUTH_EXPIRED", auth.message || "登录状态已失效，请重新登录从简账号。");
    }
    if (!db.ready) return errorJson(ctx, 503, "DATABASE_UNAVAILABLE", "树洞数据库暂时不可用。");
    return handleImageRescan(ctx, db, auth, {
      getHeader,
      readJsonBody,
      extractAuthFromReq,
      extractJsonFromText,
      extractTextFromAiResponse,
      validateOfficialBaseUrl,
      normalizeModelSlug,
    });
  }
  const imgServeMatch = /^\/api\/treehole\/images\/([^/]+)$/.exec(path);
  if (method === "GET" && imgServeMatch) {
    if (!db.ready) return errorJson(ctx, 503, "DATABASE_UNAVAILABLE", "树洞数据库暂时不可用。");
    return handleImageServe(ctx, db, imgServeMatch[1], { authenticate, getHeader });
  }

  const match = /^\/api\/treehole\/posts(?:\/([^/]+)(?:\/(replies|like|delete|renew))?)?$/.exec(path);
  const [,id,action] = match || [];
  const quotaRoute = method === "GET" && path === "/api/treehole/quota";
  if (!quotaRoute && !(match && ((method === "GET" && !action) ||
      (method === "POST" && (!id || action)) || (method === "DELETE" && id && !action))))
    return errorJson(ctx,404,"NOT_FOUND","未找到树洞路由。");
  const auth = await authenticate(ctx,db,getHeader);
  const authValid = Boolean(auth?.ok && auth.verified === true);
  const authStale = Boolean(auth && !authValid);
  // 公开只读 GET 接口即使收到过期/失效令牌也优雅降级游客态返回 200，绝不触发前端授权死循环
  if (method !== "GET") {
    if (!auth) return errorJson(ctx,401,"LOGIN_REQUIRED","请先登录从简账号。");
    if (!authValid) return errorJson(ctx,auth.status || 401,auth.code || "AUTH_EXPIRED",auth.message || "登录状态已失效，请重新登录从简账号。");
  }
  if (!db.ready) return errorJson(ctx,503,"DATABASE_UNAVAILABLE","树洞数据库暂时不可用。");
  const user = authValid ? auth.subHash : "";
  if (quotaRoute) return respond(ctx,{ok:true,...await quota(db,user),...(authStale ? { auth_stale: true } : {})});
  if (!id) {
    if (method === "GET") return list(ctx,db,user,getQueryParams(ctx.req));
    return createPost(ctx,db,auth,await readJsonBody(ctx.req),getHeader);
  }
  const blockedSet = user ? await getBlockedSubHashSet(db, user) : new Set();
  if (blockedSet.size > 0) {
    const postAuthorRow = await db.get(
      `SELECT author_sub_hash FROM treehole_posts WHERE ${idColumn(id)}=? LIMIT 1`,
      [id]
    );
    if (postAuthorRow && blockedSet.has(postAuthorRow.author_sub_hash)) {
      if (method === "GET" || action === "renew") return missing(ctx);
      return errorJson(ctx,403,"USER_BLOCKED","双方存在屏蔽关系，无法对该内容进行互动。");
    }
  }

  // V5.20.0：自荐卡续期（POST /api/treehole/posts/:id/renew）
  if (action === "renew") {
    const ban = await isUserBanned(db, user);
    if (ban.banned) {
      return errorJson(ctx, 403, "USER_BANNED", ban.reason || "您当前处于临时封禁期，暂时无法续期自荐帖。", { banned_until: ban.banned_until });
    }
    const target = await db.get(
      `SELECT id, post_uid, author_sub_hash, category, status, expires_at, renew_count
       FROM treehole_posts WHERE ${idColumn(id)}=? LIMIT 1`,
      [id]
    );
    if (!target || blockedSet.has(target.author_sub_hash)) return missing(ctx);
    if (target.author_sub_hash !== user) {
      return errorJson(ctx, 403, "FORBIDDEN", "只能续期自己的自荐帖。");
    }
    if (target.category !== "intro") {
      return errorJson(ctx, 400, "INVALID_INPUT", "仅自荐卡帖子支持续期。");
    }
    if (target.status !== "published") {
      return errorJson(ctx, 409, "CANNOT_RENEW", "当前帖子状态不可续期。");
    }
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    if (target.expires_at && target.expires_at <= nowIso) {
      return errorJson(ctx, 409, "INTRO_ALREADY_EXPIRED", "自荐卡已过期，无法续期，请重新发布。");
    }
    if (Number(target.renew_count || 0) >= MAX_INTRO_RENEW_COUNT) {
      return errorJson(ctx, 409, "RENEW_LIMIT_REACHED", "每条自荐卡最多续期 2 次。");
    }
    const nextExpiresAt = new Date(nowMs + 14 * DAY).toISOString();
    const updated = await db.get(
      `UPDATE treehole_posts
       SET expires_at = ?, renew_count = renew_count + 1, updated_at = ?
       WHERE id = ? AND author_sub_hash = ? AND category = 'intro'
         AND status = 'published' AND renew_count < 2 AND (expires_at = '' OR expires_at > ?)
       RETURNING renew_count`,
      [nextExpiresAt, nowIso, target.id, user, nowIso]
    );
    if (!updated) {
      return errorJson(ctx, 409, "CANNOT_RENEW", "当前帖子状态不可续期。");
    }
    const newRenewCount = Number(updated.renew_count || 0);
    return respond(ctx, {
      ok: true,
      post_uid: target.post_uid,
      expires_at: nextExpiresAt,
      renew_count: newRenewCount,
      remaining_renews: Math.max(0, MAX_INTRO_RENEW_COUNT - newRenewCount),
    });
  }

  // V5.20.0：一键物理销毁（支持作者删除 published / auto_hidden / expired 帖子并物理清空正文、自荐卡与图片二进制）
  if (method === "DELETE" || action === "delete") {
    const target = await db.get(
      `SELECT id, author_sub_hash, status FROM treehole_posts WHERE ${idColumn(id)}=? LIMIT 1`,
      [id]
    );
    if (!target) return missing(ctx);
    if (target.author_sub_hash !== user) {
      return errorJson(ctx, 403, "FORBIDDEN", "只能删除自己的树洞帖。");
    }
    if (!["published", "auto_hidden", "expired"].includes(target.status)) {
      return missing(ctx);
    }
    const delNow = new Date().toISOString();
    const didDelete = await runInDbTransaction(db, async (tx) => {
      const updated = await tx.get(
        `UPDATE treehole_posts
         SET status = 'deleted',
             title = CASE WHEN category = 'intro' THEN '[已删除]' ELSE title END,
             body = '',
             intro_card_json = '',
             updated_at = ?
         WHERE id = ? AND author_sub_hash = ? AND status IN ('published', 'auto_hidden', 'expired')
         RETURNING id`,
        [delNow, target.id, user]
      );
      if (!updated?.id) return false;
      await markPostImagesDeleted(tx, target.id);
      return true;
    });
    if (!didDelete) return missing(ctx);
    return respond(ctx, { ok: true, deleted: true, post_id: target.id });
  }

  const nowIso = new Date().toISOString();
  const p = await findPost(db, id, user, nowIso);
  if (!p) {
    // 作者本人查看自己的 auto_hidden / expired 帖子边界（不递增 view_count，不返回任何举报人信息）
    if (method === "GET" && user) {
      const minePost = await db.get(
        `SELECT ${postFields} FROM treehole_posts p
         WHERE p.${idColumn(id)}=? AND p.author_sub_hash=? AND p.status IN ('published', 'auto_hidden', 'expired')`,
        [user, user, id, user]
      );
      if (minePost) {
        const isExpired =
          minePost.status === "expired" ||
          Boolean(minePost.expires_at && minePost.expires_at <= nowIso);
        const effectiveStatus =
          minePost.status === "published" && isExpired ? "expired" : minePost.status;
        // H2：作者查看已过期帖（无论 Cron 是否已执行或处于 auto_hidden）均不序列化敏感自荐卡与正文载荷
        const sanitizedMine = isExpired
          ? { ...minePost, status: effectiveStatus, intro_card_json: "", body: "" }
          : { ...minePost, status: effectiveStatus };
        return respond(ctx, {
          ok: true,
          post: publicPost(sanitizedMine, [], null),
          replies: [],
          my_quota: await quota(db, user),
        });
      }
    }
    return missing(ctx);
  }
  if (method === "GET") {
    await db.run(
      `UPDATE treehole_posts SET view_count=view_count+1 WHERE id=? AND status='published' AND (expires_at='' OR expires_at>?)`,
      [p.id, nowIso]
    );
    p.view_count = Number(p.view_count || 0) + 1;
    let replyWhere = "post_id=? AND status='published'";
    const replyParams = [user, p.id];
    if (blockedSet.size > 0) {
      const blockedList = Array.from(blockedSet);
      replyWhere += ` AND author_sub_hash NOT IN (${blockedList.map(() => "?").join(",")})`;
      replyParams.push(...blockedList);
    }
    const rows = await db.query(`SELECT ${replyFields} FROM treehole_replies WHERE ${replyWhere} ORDER BY floor_no`, replyParams);
    const postImgMap = await loadPublishedImagesMap(db, "post", [p.id]);
    const replyImgMap = await loadPublishedImagesMap(db, "reply", rows.map(r => r.id));
    const pendingRescanMap =
      user && p.is_mine ? await loadAuthorPendingRescansMap(db, user, [p.id]) : new Map();
    return respond(ctx,{
      ok:true,
      post:publicPost(p, postImgMap.get(p.id) || [], p.is_mine ? (pendingRescanMap.get(p.id) || []) : null),
      replies:rows.map(r => publicReply(r, replyImgMap.get(r.id) || [])),
      my_quota:await quota(db,user),
    });
  }
  if (action === "replies") return reply(ctx,db,user,p,await readJsonBody(ctx.req));
  if (action === "like") {
    const likeNow = new Date().toISOString();
    // 主键冲突即撤赞；触发器在本语句内同步更新计数，无「先查再写」竞态。
    const row = await db.get(`INSERT INTO treehole_likes(target_type,target_id,user_sub_hash,created_at)
      SELECT 'post',id,?,? FROM treehole_posts WHERE id=? AND status='published' AND (expires_at='' OR expires_at>?)
      ON CONFLICT(target_type,target_id,user_sub_hash) DO UPDATE SET created_at=''
      RETURNING created_at<>'' AS liked,
        (SELECT like_count FROM treehole_posts WHERE id=target_id) + CASE WHEN created_at='' THEN -1 ELSE 1 END AS like_count`,
      [user,likeNow,p.id,likeNow]);
    // RETURNING 先于 AFTER 触发器求值，返回本次增减后的值，而非下一次并发操作的结果。
    return row ? respond(ctx,{ok:true,liked:Boolean(row.liked),like_count:row.like_count}) : missing(ctx);
  }
  return missing(ctx);
}
