// 寻缘雷达 MatchRadar V5.10.0 — 小城定制渠道地图与避坑指南服务端模块
// 零外部 npm 依赖，兼容 Node.js 与 oc-site Fullstack Worker（纯 Web Crypto API / 128MiB 内存约束）
// 方案 A：0 Token 动态基础版 + 联网证据访客 AI 按需定制 + 30 天 SQLite 全站共享池
// 安全红线：零扣站长额度（严格 401）· 零 http(s) 外链 · 100% PII 脱敏 · 严禁诽谤点名门店 · 检索总出站 <= 3 次

import {
  CITY_COUNTIES_FALLBACK,
  EXPANDED_COUNTY_TO_CITY_MAP,
  isBlockedPseudoLocalDomain,
  getDisabledCrawlReason,
} from "./city-crawlers.mjs";

import {
  executeOpenSearch,
  maskSensitiveText as routerMaskSensitiveText,
} from "./search-router.mjs";

export const CHANNEL_MAP_TTL_DAYS = 30;
const CHANNEL_MAP_TTL_MS = CHANNEL_MAP_TTL_DAYS * 24 * 60 * 60 * 1000;
const MAX_SHARED_LIST_LIMIT = 60;
const MAX_WEB_SNIPPETS_PER_QUERY = 5;
const MAX_FEEDBACK_RL_ENTRIES = 600;
const FEEDBACK_COOLDOWN_MS = 30 * 1000;

const _feedbackRateLimit = new Map();

export const DEFAULT_RIGHTS_ANCHOR = "12315 / 12345 / 公安反诈专线 96110";

// 全国 31 省/直辖市/自治区确定性维权通道锚点（全覆盖）
export const PROVINCE_RIGHTS_ANCHORS = {
  北京: { full: "北京市", anchor: "12315 / 12345 / 京通（北京通）消费投诉" },
  天津: { full: "天津市", anchor: "12315 / 12345 / 津心办消费投诉" },
  河北: { full: "河北省", anchor: "12315 / 12345 / 冀时办消费投诉" },
  山西: { full: "山西省", anchor: "12315 / 12345 / 三晋通消费投诉" },
  内蒙古: { full: "内蒙古自治区", anchor: "12315 / 12345 / 蒙速办消费投诉" },
  辽宁: { full: "辽宁省", anchor: "12315 / 12345 / 辽事通消费投诉" },
  吉林: { full: "吉林省", anchor: "12315 / 12345 / 吉事办消费投诉" },
  黑龙江: { full: "黑龙江省", anchor: "12315 / 12345 / 龙易办消费投诉" },
  上海: { full: "上海市", anchor: "12315 / 12345 / 随申办消费投诉" },
  江苏: { full: "江苏省", anchor: "12315 / 12345 / 苏服办消费投诉" },
  浙江: { full: "浙江省", anchor: "12315 / 12345 / 浙里办消费投诉" },
  安徽: { full: "安徽省", anchor: "12315 / 12345 / 皖事通消费投诉" },
  福建: { full: "福建省", anchor: "12315 / 12345 / 闽政通消费投诉" },
  江西: { full: "江西省", anchor: "12315 / 12345 / 赣服通消费投诉" },
  山东: { full: "山东省", anchor: "12315 / 12345 / 爱山东消费投诉" },
  河南: { full: "河南省", anchor: "12315 / 12345 / 豫事办消费投诉" },
  湖北: { full: "湖北省", anchor: "12315 / 12345 / 鄂汇办消费投诉" },
  湖南: { full: "湖南省", anchor: "12315 / 12345 / 湘易办消费投诉" },
  广东: { full: "广东省", anchor: "12315 / 12345 / 粤省事消费投诉" },
  广西: { full: "广西壮族自治区", anchor: "12315 / 12345 / 智桂通消费投诉" },
  海南: { full: "海南省", anchor: "12315 / 12345 / 海易办消费投诉" },
  重庆: { full: "重庆市", anchor: "12315 / 12345 / 渝快办消费投诉" },
  四川: { full: "四川省", anchor: "12315 / 12345 / 天府通办消费投诉" },
  贵州: { full: "贵州省", anchor: "12315 / 12345 / 贵人服务（多彩宝）消费投诉" },
  云南: { full: "云南省", anchor: "12315 / 12345 / 一部手机办事通消费投诉" },
  西藏: { full: "西藏自治区", anchor: "12315 / 12345 / 西藏政务服务网消费投诉" },
  陕西: { full: "陕西省", anchor: "12315 / 12345 / 秦务员消费投诉" },
  甘肃: { full: "甘肃省", anchor: "12315 / 12345 / 甘快办消费投诉" },
  青海: { full: "青海省", anchor: "12315 / 12345 / 青松办消费投诉" },
  宁夏: { full: "宁夏回族自治区", anchor: "12315 / 12345 / 我的宁夏消费投诉" },
  新疆: { full: "新疆维吾尔自治区", anchor: "12315 / 12345 / 新服办消费投诉" },
};

// 常见地级市/重点小城→省份内置映射（独立调用或单测时亦可 100% 准确推断）
const BUILTIN_CITY_TO_PROVINCE = {
  北京: "北京", 天津: "天津", 上海: "上海", 重庆: "重庆",
  石家庄: "河北", 唐山: "河北", 秦皇岛: "河北", 邯郸: "河北", 邢台: "河北", 保定: "河北", 张家口: "河北", 承德: "河北", 沧州: "河北", 廊坊: "河北", 衡水: "河北",
  太原: "山西", 大同: "山西", 阳泉: "山西", 长治: "山西", 晋城: "山西", 朔州: "山西", 晋中: "山西", 运城: "山西", 忻州: "山西", 临汾: "山西", 吕梁: "山西",
  呼和浩特: "内蒙古", 包头: "内蒙古", 乌海: "内蒙古", 赤峰: "内蒙古", 通辽: "内蒙古", 鄂尔多斯: "内蒙古", 呼伦贝尔: "内蒙古", 巴彦淖尔: "内蒙古", 乌兰察布: "内蒙古",
  沈阳: "辽宁", 大连: "辽宁", 鞍山: "辽宁", 抚顺: "辽宁", 本溪: "辽宁", 丹东: "辽宁", 锦州: "辽宁", 营口: "辽宁", 阜新: "辽宁", 辽阳: "辽宁", 盘锦: "辽宁", 铁岭: "辽宁", 朝阳: "辽宁", 葫芦岛: "辽宁",
  长春: "吉林", 吉林: "吉林", 四平: "吉林", 辽源: "吉林", 通化: "吉林", 白山: "吉林", 松原: "吉林", 白城: "吉林", 延边: "吉林",
  哈尔滨: "黑龙江", 齐齐哈尔: "黑龙江", 鸡西: "黑龙江", 鹤岗: "黑龙江", 双鸭山: "黑龙江", 大庆: "黑龙江", 伊春: "黑龙江", 佳木斯: "黑龙江", 七台河: "黑龙江", 牡丹江: "黑龙江", 黑河: "黑龙江", 绥化: "黑龙江",
  南京: "江苏", 无锡: "江苏", 徐州: "江苏", 常州: "江苏", 苏州: "江苏", 南通: "江苏", 连云港: "江苏", 淮安: "江苏", 盐城: "江苏", 扬州: "江苏", 镇江: "江苏", 泰州: "江苏", 宿迁: "江苏", 昆山: "江苏", 江阴: "江苏",
  杭州: "浙江", 宁波: "浙江", 温州: "浙江", 嘉兴: "浙江", 湖州: "浙江", 绍兴: "浙江", 金华: "浙江", 衢州: "浙江", 舟山: "浙江", 台州: "浙江", 丽水: "浙江", 义乌: "浙江", 慈溪: "浙江",
  合肥: "安徽", 芜湖: "安徽", 蚌埠: "安徽", 淮南: "安徽", 马鞍山: "安徽", 淮北: "安徽", 铜陵: "安徽", 安庆: "安徽", 黄山: "安徽", 滁州: "安徽", 阜阳: "安徽", 宿州: "安徽", 六安: "安徽", 亳州: "安徽", 池州: "安徽", 宣城: "安徽",
  福州: "福建", 厦门: "福建", 莆田: "福建", 三明: "福建", 泉州: "福建", 漳州: "福建", 南平: "福建", 龙岩: "福建", 宁德: "福建", 晋江: "福建",
  南昌: "江西", 景德镇: "江西", 萍乡: "江西", 九江: "江西", 新余: "江西", 鹰潭: "江西", 赣州: "江西", 吉安: "江西", 宜春: "江西", 抚州: "江西", 上饶: "江西",
  济南: "山东", 青岛: "山东", 淄博: "山东", 枣庄: "山东", 东营: "山东", 烟台: "山东", 潍坊: "山东", 济宁: "山东", 泰安: "山东", 威海: "山东", 日照: "山东", 临沂: "山东", 德州: "山东", 聊城: "山东", 滨州: "山东", 菏泽: "山东",
  郑州: "河南", 开封: "河南", 洛阳: "河南", 平顶山: "河南", 安阳: "河南", 鹤壁: "河南", 新乡: "河南", 焦作: "河南", 濮阳: "河南", 许昌: "河南", 漯河: "河南", 三门峡: "河南", 南阳: "河南", 商丘: "河南", 信阳: "河南", 周口: "河南", 驻马店: "河南",
  武汉: "湖北", 黄石: "湖北", 十堰: "湖北", 宜昌: "湖北", 襄阳: "湖北", 鄂州: "湖北", 荆门: "湖北", 孝感: "湖北", 荆州: "湖北", 黄冈: "湖北", 咸宁: "湖北", 随州: "湖北", 恩施: "湖北", 仙桃: "湖北",
  长沙: "湖南", 株洲: "湖南", 湘潭: "湖南", 衡阳: "湖南", 邵阳: "湖南", 岳阳: "湖南", 常德: "湖南", 张家界: "湖南", 益阳: "湖南", 郴州: "湖南", 永州: "湖南", 怀化: "湖南", 娄底: "湖南", 湘西: "湖南",
  广州: "广东", 韶关: "广东", 深圳: "广东", 珠海: "广东", 汕头: "广东", 佛山: "广东", 江门: "广东", 湛江: "广东", 茂名: "广东", 肇庆: "广东", 惠州: "广东", 梅州: "广东", 汕尾: "广东", 河源: "广东", 阳江: "广东", 清远: "广东", 东莞: "广东", 中山: "广东", 潮州: "广东", 揭阳: "广东", 云浮: "广东",
  南宁: "广西", 柳州: "广西", 桂林: "广西", 梧州: "广西", 北海: "广西", 防城港: "广西", 钦州: "广西", 贵港: "广西", 玉林: "广西", 百色: "广西", 贺州: "广西", 河池: "广西", 来宾: "广西", 崇左: "广西",
  海口: "海南", 三亚: "海南", 儋州: "海南",
  成都: "四川", 自贡: "四川", 攀枝花: "四川", 泸州: "四川", 德阳: "四川", 绵阳: "四川", 广元: "四川", 遂宁: "四川", 内江: "四川", 乐山: "四川", 南充: "四川", 眉山: "四川", 宜宾: "四川", 广安: "四川", 达州: "四川", 雅安: "四川", 巴中: "四川", 资阳: "四川", 阿坝: "四川", 甘孜: "四川", 凉山: "四川", 西昌: "四川",
  贵阳: "贵州", 六盘水: "贵州", 遵义: "贵州", 安顺: "贵州", 毕节: "贵州", 铜仁: "贵州", 黔西南: "贵州", 黔东南: "贵州", 黔南: "贵州",
  昆明: "云南", 曲靖: "云南", 玉溪: "云南", 保山: "云南", 昭通: "云南", 丽江: "云南", 普洱: "云南", 临沧: "云南", 楚雄: "云南", 红河: "云南", 文山: "云南", 西双版纳: "云南", 大理: "云南", 德宏: "云南",
  拉萨: "西藏", 日喀则: "西藏", 昌都: "西藏", 林芝: "西藏", 山南: "西藏", 那曲: "西藏", 阿里: "西藏",
  西安: "陕西", 铜川: "陕西", 宝鸡: "陕西", 咸阳: "陕西", 渭南: "陕西", 延安: "陕西", 汉中: "陕西", 榆林: "陕西", 安康: "陕西", 商洛: "陕西",
  兰州: "甘肃", 嘉峪关: "甘肃", 金昌: "甘肃", 白银: "甘肃", 天水: "甘肃", 武威: "甘肃", 张掖: "甘肃", 平凉: "甘肃", 酒泉: "甘肃", 庆阳: "甘肃", 定西: "甘肃", 陇南: "甘肃",
  西宁: "青海", 海东: "青海",
  银川: "宁夏", 石嘴山: "宁夏", 吴忠: "宁夏", 固原: "宁夏", 中卫: "宁夏",
  乌鲁木齐: "新疆", 克拉玛依: "新疆", 吐鲁番: "新疆", 哈密: "新疆", 昌吉: "新疆", 伊犁: "新疆", 喀什: "新疆", 阿克苏: "新疆", 库尔勒: "新疆",
};

const TIER1_CITIES = new Set(["北京", "上海", "广州", "深圳"]);
const TIER2_CITIES = new Set([
  "成都", "重庆", "杭州", "武汉", "苏州", "西安", "南京", "长沙", "天津", "郑州",
  "东莞", "无锡", "宁波", "青岛", "合肥", "佛山", "沈阳", "昆明", "济南", "厦门",
  "福州", "温州", "常州", "大连", "石家庄", "南宁", "哈尔滨", "金华", "南昌", "长春",
  "南通", "泉州", "贵阳", "嘉兴", "太原", "惠州", "徐州", "绍兴", "中山", "台州",
  "烟台", "兰州", "珠海", "海口", "扬州", "乌鲁木齐", "洛阳", "潍坊", "保定",
]);

const CMS_TYPE_LABELS = {
  kuaimi: "本土婚恋门户（公开实测）",
  discuz: "本地论坛相亲版（公开实测）",
  ccoo: "本地城事门户（已停采·403拦截）",
  zeai: "本土相亲站（公开实测）",
  xianlv: "同城公开相亲库（已停采·需原站登录）",
  peiduibao: "同城公开相亲库（公开实测）",
  supei: "同城公开目录（公开实测）",
  jilove: "实名公开目录（公开实测）",
  ruoai: "同城公开目录（公开实测）",
  mfxqw: "免登录公开库（公开实测）",
  generic_cards: "公开本地源（实测可采）",
};

const DISABLED_AUTO_CRAWL_CMS = new Set(["ccoo", "xianlv"]);

function isDisabledChannelSource({ cmsType = "", domain = "", siteName = "" } = {}) {
  const cms = String(cmsType || "").trim().toLowerCase();
  if (DISABLED_AUTO_CRAWL_CMS.has(cms)) return true;
  if (domain && getDisabledCrawlReason(domain)) return true;
  if (/(?:ccoo\.cn|pccoo\.cn|junlian\.me|xianlv\.net|城市中国\s*CCOO|仙侣网)/i.test(String(siteName || ""))) {
    return true;
  }
  return false;
}

const CANONICAL_SECTIONS = {
  public_crawlable: { key: "public_crawlable", defaultTitle: "本站已实测公开本地源", defaultTone: "public" },
  local_community: { key: "local_community", defaultTitle: "本地论坛与同城社区（宜人工核验）", defaultTone: "manual" },
  official_closed: { key: "official_closed", defaultTitle: "官方公益与实名认证圈（优先核验）", defaultTone: "priority" },
  secondary_risk: { key: "secondary_risk", defaultTitle: "次选渠道与本地避坑提示", defaultTone: "caution" },
};

const LEGACY_SECTION_KEY_ALIAS = {
  public_crawlable: "public_crawlable",
  local_community: "local_community",
  manual_community: "local_community",
  official_closed: "official_closed",
  high_density_closed: "official_closed",
  secondary_risk: "secondary_risk",
};

const VALID_SOURCE_TAGS = new Set(["verified_crawl", "web_evidence", "ai_reference"]);
const VALID_TONES = new Set(["public", "manual", "priority", "caution"]);

const BLOCKED_T3_DOMAINS = [
  "zhenai.com",
  "jiayuan.com",
  "baihe.com",
  "marry5.com",
  "tantanapp.com",
  "soulapp.cn",
  "yike.com",
  "7799520.com",
];

const HTTP_URL_RE = /https?:\/\/[^\s<>"'`，。；！？、）】\]（）()]+/gi;
const PROTO_REL_URL_RE = /(?:^|[\s（(])\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s<>"'`，。；！？、）】\]]*)?/gi;
const BLOCKED_T3_DOMAIN_RE =
  /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:zhenai\.com|jiayuan\.com|baihe\.com|marry5\.com|tantanapp\.com|soulapp\.cn|yike\.com|7799520\.com)(?:\/[^\s<>"'`，。；！？、）】\]]*)?/gi;

/* ==================== 基础适配与加密工具 ==================== */

function adaptDb(db) {
  if (!db || db.ready === false) {
    return {
      ready: false,
      exec: async () => {},
      run: async () => ({ changes: 0 }),
      get: async () => null,
      query: async () => [],
    };
  }
  if (typeof db.query === "function" && typeof db.run === "function") {
    return {
      ready: true,
      exec: async (sql) => (typeof db.exec === "function" ? db.exec(sql) : db.run(sql, [])),
      run: async (sql, params = []) => db.run(sql, params),
      get: async (sql, params = []) =>
        typeof db.get === "function" ? db.get(sql, params) : ((await db.query(sql, params))?.[0] ?? null),
      query: async (sql, params = []) => (await db.query(sql, params)) || [],
    };
  }
  if (typeof db.prepare === "function") {
    return {
      ready: true,
      exec: async (sql) => db.exec(sql),
      run: async (sql, params = []) => db.prepare(sql).run(...params),
      get: async (sql, params = []) => db.prepare(sql).get(...params) ?? null,
      query: async (sql, params = []) => db.prepare(sql).all(...params) || [],
    };
  }
  return {
    ready: false,
    exec: async () => {},
    run: async () => ({ changes: 0 }),
    get: async () => null,
    query: async () => [],
  };
}

async function sha256Hex(input) {
  const text = String(input ?? "");
  try {
    if (globalThis.crypto?.subtle?.digest) {
      const data = new TextEncoder().encode(text);
      const buf = await globalThis.crypto.subtle.digest("SHA-256", data);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
  } catch (_) {}
  let h1 = 0xdeadbeef ^ text.length;
  let h2 = 0x41c6ce57 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

function todayDateStr() {
  // 东八区日期 YYYY-MM-DD
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

/* ==================== 1. SQLite 幂等建表 ==================== */

export async function ensureCityChannelMapSchema(db) {
  const conn = adaptDb(db);
  if (!conn.ready) return false;
  await conn.exec(`
    CREATE TABLE IF NOT EXISTS city_channel_maps (
      city TEXT PRIMARY KEY,
      province TEXT DEFAULT '',
      city_tier TEXT DEFAULT '',
      guide_json TEXT NOT NULL,
      generation_mode TEXT DEFAULT 'dynamic_rule',
      model_used TEXT DEFAULT '',
      requested_model TEXT DEFAULT '',
      evidence_count INTEGER DEFAULT 0,
      verified_date TEXT DEFAULT '',
      expires_at TEXT DEFAULT '',
      created_by_hash TEXT DEFAULT '',
      feedback_flags INTEGER DEFAULT 0,
      view_count INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_city_channel_maps_updated ON city_channel_maps(updated_at);
    CREATE INDEX IF NOT EXISTS idx_city_channel_maps_expires ON city_channel_maps(expires_at);
  `);
  return true;
}

/* ==================== 2. 城市规范化、31 省维权锚点与省份推断 ==================== */

export function normalizeChannelMapCity(raw) {
  let s = String(raw || "")
    .replace(/[\u0000-\u001F\u007F<>]/g, "")
    .trim()
    .replace(/\s+/g, "");
  if (!s) return "";
  if (s.length >= 3 && s.endsWith("市")) {
    s = s.slice(0, -1);
  }
  return s;
}

export function isValidChannelMapCity(city) {
  const s = normalizeChannelMapCity(city);
  if (s.length < 2 || s.length > 16) return false;
  // 必须包含中文或字母，排除纯符号/纯数字/URL 注入
  if (/https?:\/\//i.test(s)) return false;
  if (!/[\u4e00-\u9fa5A-Za-z]/.test(s)) return false;
  if (/[<>{}[\]\\'"`;|]/.test(s)) return false;
  return true;
}

export function normalizeProvinceShort(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  for (const shortKey of Object.keys(PROVINCE_RIGHTS_ANCHORS)) {
    if (s === shortKey || s.startsWith(shortKey)) {
      return shortKey;
    }
  }
  return "";
}

export function normalizeProvinceName(raw) {
  const shortKey = normalizeProvinceShort(raw);
  if (shortKey && PROVINCE_RIGHTS_ANCHORS[shortKey]) {
    return PROVINCE_RIGHTS_ANCHORS[shortKey].full;
  }
  return String(raw || "").trim().slice(0, 16);
}

export function getProvinceRightsAnchor(province) {
  const shortKey = normalizeProvinceShort(province);
  if (shortKey && PROVINCE_RIGHTS_ANCHORS[shortKey]) {
    return PROVINCE_RIGHTS_ANCHORS[shortKey].anchor;
  }
  return DEFAULT_RIGHTS_ANCHOR;
}

export function inferCityTier(city) {
  const c = normalizeChannelMapCity(city);
  if (TIER1_CITIES.has(c)) return "一线城市";
  if (TIER2_CITIES.has(c)) return "二线/省会";
  return "地市/小城";
}

export function inferProvinceSync(city, provinceHint = "", resolveCityGeo = null) {
  const explicit = normalizeProvinceShort(provinceHint);
  if (explicit) return PROVINCE_RIGHTS_ANCHORS[explicit].full;

  const normCity = normalizeChannelMapCity(city);
  if (!normCity) return "";

  // 1) 直辖市或省名本身
  if (PROVINCE_RIGHTS_ANCHORS[normCity]) {
    return PROVINCE_RIGHTS_ANCHORS[normCity].full;
  }

  // 2) 优先用 api.mjs 注入的 resolveCityGeo（含全国 330+ 地级市与县区映射）
  if (typeof resolveCityGeo === "function") {
    try {
      const geo = resolveCityGeo(normCity, "");
      if (geo?.provinceName) {
        const full = normalizeProvinceName(geo.provinceName);
        if (full) return full;
      }
    } catch (_) {}
  }

  // 3) 内置常见地级市映射
  if (BUILTIN_CITY_TO_PROVINCE[normCity]) {
    return PROVINCE_RIGHTS_ANCHORS[BUILTIN_CITY_TO_PROVINCE[normCity]].full;
  }

  // 4) 县级市/区县映射回地级市后再推省份
  const mappedPref =
    EXPANDED_COUNTY_TO_CITY_MAP?.[normCity] ||
    EXPANDED_COUNTY_TO_CITY_MAP?.[`${normCity}市`] ||
    EXPANDED_COUNTY_TO_CITY_MAP?.[`${normCity}县`] ||
    EXPANDED_COUNTY_TO_CITY_MAP?.[`${normCity}区`];
  if (mappedPref) {
    const prefNorm = normalizeChannelMapCity(mappedPref);
    if (BUILTIN_CITY_TO_PROVINCE[prefNorm]) {
      return PROVINCE_RIGHTS_ANCHORS[BUILTIN_CITY_TO_PROVINCE[prefNorm]].full;
    }
    if (typeof resolveCityGeo === "function") {
      try {
        const geo = resolveCityGeo(prefNorm, "");
        if (geo?.provinceName) return normalizeProvinceName(geo.provinceName);
      } catch (_) {}
    }
  }

  return "";
}

/* ==================== 3. 严格脱敏与外链剥离（0 URL / 0 PII） ==================== */

function baseMaskPii(text, externalMaskFn = null) {
  let out = String(text ?? "");
  if (!out) return "";

  if (typeof externalMaskFn === "function") {
    try {
      out = externalMaskFn(out);
    } catch (_) {}
  } else {
    out = routerMaskSensitiveText(out);
  }

  // 身份证号（18 位）
  out = out.replace(
    /(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g,
    "[已脱敏]"
  );
  // 电子邮箱
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[已脱敏]");
  // 手机号（11 位，含可选 +86 与分隔符；不误伤 12315 / 12345 / 96110）
  out = out.replace(/(?<!\d)(?:\+?86[-\s]?)?1[3-9]\d[\s.-]?\d{4}[\s.-]?\d{4}(?!\d)/g, "[已脱敏]");
  // 固话（区号+7~8位）
  out = out.replace(/(?<!\d)0\d{2,3}[-\s]\d{7,8}(?!\d)/g, "[已脱敏]");
  // 各类微信号写法（含带前缀与裸 wxid_/wx_/vx_）
  out = out.replace(
    /((?:微信号?|微信|V信|v信|VX|vx|WeChat|wechat|wx|WX|加V|加v|加微)\s*[:：是为号\+＋]?\s*)([A-Za-z0-9_][A-Za-z0-9_-]{3,23})/g,
    "$1[已脱敏]"
  );
  out = out.replace(/(?<![A-Za-z0-9])(?:wxid_|wx_|vx_)[A-Za-z0-9_-]{3,24}\b/gi, "[已脱敏]");
  // QQ 号
  out = out.replace(
    /((?:QQ号?|qq号?|扣扣|企鹅号?|Q|q)\s*[:：是为号]?\s*)(\d{5,12})/g,
    "$1[已脱敏]"
  );
  return out;
}

export function sanitizeChannelText(raw, { maskSensitiveText = null, maxLen = 320 } = {}) {
  if (raw === null || raw === undefined) return "";
  let s = String(raw);
  if (!s) return "";

  // 1) 剥离 HTML 标签与控制字符
  s = s.replace(/<[^>]{1,120}>/g, " ").replace(/[\u0000-\u001F\u007F]/g, " ");

  // 2) 彻底剥离所有 http:// / https:// 外链与协议相对 URL（确保最终 JSON 中 0 条 http(s)://）
  s = s.replace(HTTP_URL_RE, "");
  s = s.replace(PROTO_REL_URL_RE, " ");

  // 3) 剥离 T3 商业婚恋站裸域名
  s = s.replace(BLOCKED_T3_DOMAIN_RE, "商业婚恋平台");

  // 4) 全面 PII 脱敏（手机号、微信号、QQ、邮箱、身份证）
  s = baseMaskPii(s, maskSensitiveText);

  // 5) 二次保险：兜底剥离残留 http(s):// 协议头
  s = s.replace(/https?:\/\//gi, "");

  s = s.replace(/\s{2,}/g, " ").trim();
  if (maxLen > 0 && s.length > maxLen) {
    s = s.slice(0, maxLen).trim();
  }
  return s;
}

function isBlockedCommercialLocal(url = "", text = "", externalCheck = null) {
  if (typeof externalCheck === "function") {
    try {
      if (externalCheck(url, text)) return true;
    } catch (_) {}
  }
  if (url && isBlockedPseudoLocalDomain(url)) return true;
  const combined = `${String(url || "")} ${String(text || "")}`.toLowerCase();
  for (const dom of BLOCKED_T3_DOMAINS) {
    if (combined.includes(dom)) return true;
  }
  return false;
}

/* ==================== 4. 本地 SQLite 实测证据采集 ==================== */

function parseCountiesJson(raw) {
  if (!raw) return [];
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    const arr = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.counties)
        ? parsed.counties
        : [];
    const out = [];
    const seen = new Set();
    for (const item of arr) {
      const name =
        typeof item === "string"
          ? item.trim()
          : String(item?.name || item?.county || item?.label || "").trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        out.push(name);
        if (out.length >= 24) break;
      }
    }
    return out;
  } catch (_) {
    return [];
  }
}

export async function collectLocalCityEvidence(db, city, provinceHint = "", deps = {}) {
  const conn = adaptDb(db);
  const normCity = normalizeChannelMapCity(city);
  const resolveCityGeo = deps.resolveCityGeo || null;
  const maskFn = deps.maskSensitiveText || null;
  const isBlockedFn = deps.isBlockedCommercial || null;

  let dbProvince = "";
  let counties = [];
  let activeSources = [];
  let blockedSources = [];
  let candidatesInPool = 0;
  let sourceBreakdown = [];

  if (conn.ready && normCity) {
    // 1) city_counties_cache
    try {
      const row = await conn.get(
        `SELECT province, counties_json FROM city_counties_cache WHERE city = ?`,
        [normCity]
      );
      if (row) {
        if (row.province) dbProvince = String(row.province).trim();
        counties = parseCountiesJson(row.counties_json);
      }
    } catch (_) {}

    // 2) discovered_city_sources（active 真源 + blocked 伪本地化拦截源）
    try {
      const rows = await conn.query(
        `SELECT domain, cms_type, site_name, county_scope, verified_local_ratio,
                sample_count, status, discovered_by, last_checked_at, ttl_at
         FROM discovered_city_sources
         WHERE city = ?
         ORDER BY verified_local_ratio DESC, sample_count DESC, id ASC`,
        [normCity]
      );
      for (const r of rows || []) {
        const status = String(r.status || "").toLowerCase();
        const item = {
          domain: sanitizeChannelText(r.domain || "", { maskSensitiveText: maskFn, maxLen: 80 }),
          cms_type: String(r.cms_type || "generic_cards").trim(),
          site_name: sanitizeChannelText(r.site_name || "", { maskSensitiveText: maskFn, maxLen: 80 }),
          county_scope: sanitizeChannelText(r.county_scope || "", { maskSensitiveText: maskFn, maxLen: 80 }),
          verified_local_ratio: Number(r.verified_local_ratio || 0),
          sample_count: Number(r.sample_count || 0),
          status,
          discovered_by: String(r.discovered_by || "rule_probe"),
          last_checked_at: String(r.last_checked_at || ""),
        };
        if (status === "active") {
          // V5.18.0：过滤已停采的 ccoo/junlian.me/xianlv 自动采集通道，不影响正常渠道展示
          if (!isDisabledChannelSource({ cmsType: item.cms_type, domain: item.domain, siteName: item.site_name })) {
            activeSources.push(item);
          }
        } else if (status === "blocked" || status === "rejected" || status === "pseudo_local") {
          blockedSources.push(item);
        }
      }
    } catch (_) {}

    // 3) custom_candidates（人数、省份兜底与按来源分布；V5.19.0 强制隔离 pending/dead，兼容老库无 link_status 列）
    try {
      let hasLinkStatusCol = true;
      try {
        const cols = await conn.query(`PRAGMA table_info(custom_candidates)`);
        if (Array.isArray(cols) && cols.length > 0) {
          hasLinkStatusCol = cols.some((c) => String(c?.name || "").toLowerCase() === "link_status");
        }
      } catch (_) {
        hasLinkStatusCol = true;
      }

      const verifiedClause = hasLinkStatusCol
        ? `AND COALESCE(link_status, 'verified') = 'verified'`
        : "";

      const cntRow = await conn.get(
        `SELECT COUNT(*) AS cnt FROM custom_candidates
         WHERE (city = ? OR query_city = ?) ${verifiedClause}`,
        [normCity, normCity]
      );
      candidatesInPool = Number(cntRow?.cnt || 0);

      if (!dbProvince) {
        const provRow = await conn.get(
          `SELECT province FROM custom_candidates
           WHERE (city = ? OR query_city = ?) ${verifiedClause}
             AND province IS NOT NULL AND province != ''
           LIMIT 1`,
          [normCity, normCity]
        );
        if (provRow?.province) dbProvince = String(provRow.province).trim();
      }

      const grpRows = await conn.query(
        `SELECT source_platform, COUNT(*) AS cnt
         FROM custom_candidates
         WHERE (city = ? OR query_city = ?) ${verifiedClause}
           AND source_platform IS NOT NULL AND source_platform != ''
         GROUP BY source_platform
         ORDER BY cnt DESC
         LIMIT 8`,
        [normCity, normCity]
      );
      for (const g of grpRows || []) {
        const name = sanitizeChannelText(g.source_platform || "", { maskSensitiveText: maskFn, maxLen: 60 });
        if (!name || isBlockedCommercialLocal("", name, isBlockedFn)) continue;
        if (isDisabledChannelSource({ siteName: name })) continue;
        sourceBreakdown.push({
          source_platform: name,
          count: Number(g.cnt || 0),
        });
      }
    } catch (_) {}
  }

  // 区县静态兜底
  if (counties.length === 0) {
    const fb = CITY_COUNTIES_FALLBACK?.[normCity] || CITY_COUNTIES_FALLBACK?.[`${normCity}市`];
    if (fb) {
      counties = parseCountiesJson(fb);
    }
  }

  // 省份推断优先级：显式入参 > city_counties_cache / custom_candidates > resolveCityGeo / 内置地级市表
  const province =
    inferProvinceSync(normCity, provinceHint || dbProvince, resolveCityGeo) ||
    normalizeProvinceName(provinceHint || dbProvince);

  const rightsAnchor = getProvinceRightsAnchor(province);
  const cityTier = inferCityTier(normCity);

  // 构建本站实测公开本地源条目（verified_crawl）
  const verifiedItems = [];
  const seenNames = new Set();

  for (const s of activeSources.slice(0, 10)) {
    const label = s.site_name || s.domain || `${normCity}公开本地源`;
    const dedupKey = label.toLowerCase();
    if (seenNames.has(dedupKey)) continue;
    seenNames.add(dedupKey);
    const ratioPct =
      s.verified_local_ratio > 0
        ? Math.round(s.verified_local_ratio <= 1 ? s.verified_local_ratio * 100 : s.verified_local_ratio)
        : 0;
    const noteParts = [];
    if (ratioPct > 0) noteParts.push(`实测本地占比 ${ratioPct}%`);
    if (s.sample_count > 0) noteParts.push(`抽样 ${s.sample_count} 条`);
    if (s.county_scope) noteParts.push(`覆盖 ${s.county_scope}`);
    if (s.domain && s.site_name && !s.site_name.includes(s.domain)) noteParts.push(`来源域名 ${s.domain}`);
    const evidenceNote = noteParts.length > 0 ? noteParts.join(" · ") : "本站冷启动探针实测通过";

    verifiedItems.push({
      name: sanitizeChannelText(label, { maskSensitiveText: maskFn, maxLen: 80 }),
      category: CMS_TYPE_LABELS[s.cms_type] || "公开本地源（实测可采）",
      audience: s.county_scope
        ? `${normCity}（含${s.county_scope}）本地公开征婚与相亲群体`
        : `${normCity}及周边县区公开征婚群体`,
      verification: "免登录公开页，已通过本站防伪本地化门禁实测",
      caution: "公开帖子无强单位核验，交流前请自行核实发帖时效、单身状态与工作信息。",
      source_tag: "verified_crawl",
      evidence_note: sanitizeChannelText(evidenceNote, { maskSensitiveText: maskFn, maxLen: 140 }),
    });
  }

  for (const sb of sourceBreakdown) {
    const dedupKey = sb.source_platform.toLowerCase();
    const alreadyCovered = Array.from(seenNames).some(
      (k) => k.includes(dedupKey) || dedupKey.includes(k)
    );
    if (alreadyCovered) continue;
    seenNames.add(dedupKey);
    verifiedItems.push({
      name: sb.source_platform,
      category: "本站实测入库公开源",
      audience: `${normCity}同城及周边在站公开征友群体`,
      verification: "已由本站规则采集管道实测拉取并完成隐私脱敏",
      caution: "公开目录信息以本人自填为主，建议见面或深聊前二次交叉核验。",
      source_tag: "verified_crawl",
      evidence_note: `本站共享池已实测收录 ${sb.count} 位本地嘉宾`,
    });
    if (verifiedItems.length >= 12) break;
  }

  return {
    city: normCity,
    province,
    cityTier,
    rightsAnchor,
    counties,
    candidatesInPool,
    activeSources,
    blockedSources,
    sourceBreakdown,
    verifiedItems,
    verifiedSourcesCount: verifiedItems.length,
  };
}

/* ==================== 5. 0 Token 动态基础版构建与实测源合并 ==================== */

function buildDefaultRedlines(city, province) {
  const area = city || "本地";
  const provNote = province ? `${province}本地` : "本地";
  return [
    `高度警惕社交媒体或短剧广告中的「${area}高干/体制内免费专场」「0元定制优质对象」引流局，勿轻信电话催促到写字楼门店。`,
    "凡遇婚介红娘要求查看微信余额、支付宝花呗/借呗额度、个税 App 或现场多人施压诱导分期签约高价套餐，立即离场并留存录音/付款凭证。",
    `切勿向未线下核实真实身份与单身状态的网聊对象转账、代购或参与副业投资；如遇消费纠纷及时通过${provNote}官方维权渠道留证申诉。`,
  ];
}

export function buildDynamicBaseGuide(localEvidence, verifiedDate = todayDateStr()) {
  const {
    city,
    province,
    counties,
    candidatesInPool,
    verifiedItems,
    blockedSources,
    rightsAnchor,
  } = localEvidence;

  const countySample = counties.slice(0, 5).join("、");
  const subtitleParts = [];
  if (verifiedItems.length > 0) {
    subtitleParts.push(`已实测 ${verifiedItems.length} 处公开本地源`);
  } else {
    subtitleParts.push("基于本地实测池与省级政务锚点生成基础图谱");
  }
  if (candidatesInPool > 0) {
    subtitleParts.push(`共享池已收录 ${candidatesInPool} 位本地嘉宾`);
  }
  if (countySample) {
    subtitleParts.push(`覆盖${countySample}等区域`);
  }

  const publicSectionItems =
    verifiedItems.length > 0
      ? verifiedItems
      : [
          {
            name: `${city}公开本地相亲源（待首次实测探针）`,
            category: "公开本地源",
            audience: `${city}${countySample ? `（含${countySample}）` : ""}本地及周边适婚青年`,
            verification: "暂无已入库本地直采源，可在「小城实时找人」执行一次实时采集自动探针",
            caution: "未完成实测前请优先点击上方「联网 AI 定制」检索当地真实论坛与官方公益渠道。",
            source_tag: "ai_reference",
            evidence_note: "0 Token 动态基础版占位提示",
          },
        ];

  const secondaryItems = [];
  if (blockedSources.length > 0) {
    secondaryItems.push({
      name: `伪本地化/外地灌水相亲站（本站门禁已拦截 ${blockedSources.length} 处）`,
      category: "防伪本地化拦截提醒",
      audience: "常见于搜索引擎前排“某某同城相亲网”伪分站",
      verification: "本站卡片级 >=60% 本地占比门禁已自动识别并拦截",
      caution: "此类站点表面挂本地城市名，实则大量混杂外省引流资料或商业红娘套路，请勿付费充值或留手机号。",
      source_tag: "verified_crawl",
      evidence_note: `本站防伪本地化门禁已实测拦截 ${blockedSources.length} 个异常源`,
    });
  }
  secondaryItems.push({
    name: `小红书 / 豆瓣 / 抖音同城「${city}脱单」话题`,
    category: "开放社交次选",
    audience: `${city}泛同城年轻群体，内容风格多元`,
    verification: "免实名发帖，真实度与机构引流混杂",
    caution: "搬运号、代发帖与门店暗广占比较高；私聊前务必交叉核验工作单位与单身状态，绝不涉资金往来。",
    source_tag: "ai_reference",
    evidence_note: "通用经验参考，建议自核",
  });

  return {
    city,
    province,
    badge: "动态实测基础版",
    subtitle: subtitleParts.join(" · "),
    verifiedDate,
    isGeneric: false,
    isCustomShared: false,
    generationMode: "dynamic_rule",
    evidenceCount: verifiedItems.length + blockedSources.length,
    sections: [
      {
        key: "public_crawlable",
        title: "本站已实测公开本地源",
        tone: "public",
        items: publicSectionItems,
      },
      {
        key: "local_community",
        title: "本地论坛与同城社区（宜人工核验）",
        tone: "manual",
        items: [
          {
            name: `${city}本地生活论坛 / 百度贴吧相亲相关吧 / 城事公众号`,
            category: "本土社区参考",
            audience: `${city}${countySample ? `（${countySample}等）` : ""}本地定居青年及家长圈`,
            verification: "多为免费发帖或本地号主审核，门槛参差不齐",
            caution: "点击上方「联网 AI 定制」可联网核验并补全本城具体活跃论坛与社区名称；发帖时切勿公开手机号/住址。",
            source_tag: "ai_reference",
            evidence_note: "动态基础版通用指引，联网定制后可替换为本城实名社区",
          },
        ],
      },
      {
        key: "official_closed",
        title: "官方公益与实名认证圈（优先核验）",
        tone: "priority",
        items: [
          {
            name: `${city}共青团 / 总工会 & 企事业单位青年联谊`,
            category: "官方 / 公益实名",
            audience: `${city}机关事业单位、国企、医院学校及本地青年人才`,
            verification: "组织或单位实名背书，商业套路极少、安全性最高",
            caution: "多按季度或节假日举办线下专场，可关注团市委/市总工会官方公众号排期，或点击联网定制查具体活动品牌。",
            source_tag: "ai_reference",
            evidence_note: "官方公益常规通道参考",
          },
          {
            name: "青藤之恋 / 二狗等实名学历认证 App",
            category: "实名认证补充池",
            audience: `${city}返乡/本地本科及以上青年与上班族`,
            verification: "身份 + 学历（部分叠加工作单位）实名核验",
            caution: "三四线小城活跃基数差异较大，建议先免费浏览本地推荐人数，理性控制会员或道具充值。",
            source_tag: "ai_reference",
            evidence_note: "跨城通用实名补充参考",
          },
        ],
      },
      {
        key: "secondary_risk",
        title: "次选渠道与本地避坑提示",
        tone: "caution",
        items: secondaryItems,
      },
    ],
    redlines: buildDefaultRedlines(city, province),
    rightsAnchor,
  };
}

export function sanitizeChannelGuidePayload(
  rawGuide,
  {
    city,
    province = "",
    localEvidence = null,
    generationMode = "web_ai_custom",
    evidenceCount = 0,
    verifiedDate = todayDateStr(),
    requireMinSections = true,
    maskSensitiveText = null,
    isBlockedCommercial = null,
  } = {}
) {
  if (!rawGuide || typeof rawGuide !== "object" || Array.isArray(rawGuide)) {
    return { ok: false, error: "渠道指南内容不是合法 JSON 对象" };
  }

  const normCity = normalizeChannelMapCity(city || rawGuide.city);
  if (!normCity) {
    return { ok: false, error: "缺少有效城市名称" };
  }

  const resolvedProvince =
    normalizeProvinceName(province || localEvidence?.province || rawGuide.province || "") || "";
  const rightsAnchor = getProvinceRightsAnchor(resolvedProvince);
  const cleanStr = (v, maxLen = 280) =>
    sanitizeChannelText(v, { maskSensitiveText, maxLen });

  const verifiedNameSet = new Set(
    (localEvidence?.verifiedItems || []).map((it) => String(it.name || "").trim().toLowerCase()).filter(Boolean)
  );

  // 解析与清洗 sections
  const rawSections = Array.isArray(rawGuide.sections) ? rawGuide.sections : [];
  const sectionMap = new Map();

  for (const sec of rawSections) {
    if (!sec || typeof sec !== "object") continue;
    const rawKey = String(sec.key || "").trim().toLowerCase();
    const mappedKey = LEGACY_SECTION_KEY_ALIAS[rawKey] || "";
    const meta = CANONICAL_SECTIONS[mappedKey];
    if (!meta) continue;

    const title = cleanStr(sec.title, 60) || meta.defaultTitle;
    const rawTone = String(sec.tone || "").trim().toLowerCase();
    const tone = VALID_TONES.has(rawTone) ? rawTone : meta.defaultTone;
    const rawItems = Array.isArray(sec.items) ? sec.items : [];
    const cleanItems = [];
    const seenItemName = new Set();

    for (const item of rawItems) {
      if (!item || typeof item !== "object") continue;
      const name = cleanStr(item.name, 80);
      if (!name || name.length < 2) continue;
      if (isBlockedCommercialLocal("", name, isBlockedCommercial)) continue;
      const nk = name.toLowerCase();
      if (seenItemName.has(nk)) continue;
      seenItemName.add(nk);

      let sourceTag = String(item.source_tag || "ai_reference").trim().toLowerCase();
      if (!VALID_SOURCE_TAGS.has(sourceTag)) sourceTag = "ai_reference";
      // 防伪造 verified_crawl：只有本站 SQLite 实测清单内项目可标 verified_crawl
      if (sourceTag === "verified_crawl" && !verifiedNameSet.has(nk)) {
        sourceTag = "web_evidence";
      }

      const category = cleanStr(item.category, 40) || "同城渠道";
      const audience = cleanStr(item.audience, 160) || `${normCity}本地适婚青年`;
      const verification = cleanStr(item.verification, 160) || "建议线下核验身份与单身状态";
      const caution = cleanStr(item.caution, 240) || "保持理性沟通，谨防诱导付费与资金往来。";
      const evidenceNote =
        cleanStr(item.evidence_note, 140) ||
        (sourceTag === "web_evidence"
          ? "公开检索摘要佐证"
          : sourceTag === "verified_crawl"
            ? "本站实测验证"
            : "经验参考，建议自核");

      cleanItems.push({
        name,
        category,
        audience,
        verification,
        caution,
        source_tag: sourceTag,
        evidence_note: evidenceNote,
      });
      if (cleanItems.length >= 10) break;
    }

    if (cleanItems.length > 0) {
      if (sectionMap.has(mappedKey)) {
        const prev = sectionMap.get(mappedKey);
        const existingNames = new Set(prev.items.map((x) => x.name.toLowerCase()));
        for (const ci of cleanItems) {
          if (!existingNames.has(ci.name.toLowerCase()) && prev.items.length < 10) {
            prev.items.push(ci);
            existingNames.add(ci.name.toLowerCase());
          }
        }
      } else {
        sectionMap.set(mappedKey, {
          key: mappedKey,
          title,
          tone,
          items: cleanItems,
        });
      }
    }
  }

  const validSectionCountBeforeMerge = sectionMap.size;
  if (requireMinSections && validSectionCountBeforeMerge < 2) {
    return {
      ok: false,
      error: `渠道指南有效区块不足（仅解析到 ${validSectionCountBeforeMerge} 个，至少需要 2 个有效区块）`,
    };
  }

  // 强制合并最新 SQLite 实测真源（verified_crawl）到首个 public_crawlable 区块
  const verifiedItems = Array.isArray(localEvidence?.verifiedItems) ? localEvidence.verifiedItems : [];
  if (verifiedItems.length > 0) {
    const existingPublic = sectionMap.get("public_crawlable");
    const merged = [...verifiedItems];
    const usedNames = new Set(merged.map((x) => x.name.toLowerCase()));
    if (existingPublic) {
      for (const it of existingPublic.items) {
        if (!usedNames.has(it.name.toLowerCase()) && merged.length < 12) {
          merged.push(it);
          usedNames.add(it.name.toLowerCase());
        }
      }
    }
    sectionMap.set("public_crawlable", {
      key: "public_crawlable",
      title: existingPublic?.title || CANONICAL_SECTIONS.public_crawlable.defaultTitle,
      tone: "public",
      items: merged,
    });
  }

  // 若本地门禁有拦截的伪本地化站点，且 secondary_risk 中未提及，追加实测拦截提示
  const blockedCount = Number(localEvidence?.blockedSources?.length || 0);
  if (blockedCount > 0) {
    const secRisk = sectionMap.get("secondary_risk") || {
      key: "secondary_risk",
      title: CANONICAL_SECTIONS.secondary_risk.defaultTitle,
      tone: "caution",
      items: [],
    };
    const hasBlockedNote = secRisk.items.some((x) => /伪本地化|门禁已拦截/.test(x.name + x.evidence_note));
    if (!hasBlockedNote) {
      secRisk.items.unshift({
        name: `伪本地化/外地灌水相亲站（本站门禁已拦截 ${blockedCount} 处）`,
        category: "防伪本地化拦截提醒",
        audience: "常见于搜索引擎前排同城伪分站",
        verification: "本站卡片级本地占比门禁已自动识别拦截",
        caution: "此类站点表面挂本地城市名，实则大量混杂外省引流资料或商业套路，请勿付费或留联系方式。",
        source_tag: "verified_crawl",
        evidence_note: `本站防伪本地化门禁已实测拦截 ${blockedCount} 个异常源`,
      });
      secRisk.items = secRisk.items.slice(0, 10);
      sectionMap.set("secondary_risk", secRisk);
    }
  }

  // 按标准顺序输出 sections
  const orderedKeys = ["public_crawlable", "local_community", "official_closed", "secondary_risk"];
  const finalSections = [];
  for (const k of orderedKeys) {
    const sec = sectionMap.get(k);
    if (sec && sec.items.length > 0) {
      finalSections.push(sec);
    }
  }

  // 清洗 redlines（去重、剥外链与 PII、至少保底 2 条）
  const rawRedlines = Array.isArray(rawGuide.redlines) ? rawGuide.redlines : [];
  const cleanRedlines = [];
  const seenRed = new Set();
  for (const line of rawRedlines) {
    const s = cleanStr(line, 200);
    if (s.length >= 8 && !seenRed.has(s)) {
      seenRed.add(s);
      cleanRedlines.push(s);
      if (cleanRedlines.length >= 6) break;
    }
  }
  if (cleanRedlines.length < 2) {
    for (const defLine of buildDefaultRedlines(normCity, resolvedProvince)) {
      if (!seenRed.has(defLine)) {
        seenRed.add(defLine);
        cleanRedlines.push(defLine);
        if (cleanRedlines.length >= 3) break;
      }
    }
  }

  const isCustomShared = generationMode !== "dynamic_rule";
  const badge = isCustomShared ? "全站定制实测图谱" : "动态实测基础版";
  const subtitle =
    cleanStr(rawGuide.subtitle, 160) ||
    `${normCity}${resolvedProvince ? `（${resolvedProvince}）` : ""}本地公开源、官方公益圈与避坑实测图谱`;

  const computedEvidence = Math.max(
    Number(evidenceCount || 0),
    verifiedItems.length + blockedCount
  );

  return {
    ok: true,
    guide: {
      city: normCity,
      province: resolvedProvince,
      badge,
      subtitle,
      verifiedDate: cleanStr(rawGuide.verifiedDate || verifiedDate, 20) || verifiedDate,
      isGeneric: false,
      isCustomShared,
      generationMode,
      evidenceCount: computedEvidence,
      sections: finalSections,
      redlines: cleanRedlines,
      rightsAnchor,
    },
  };
}

/* ==================== 6. 3 路联网证据检索（严格总出站 <= 3 次） ==================== */

function extractCleanDomain(rawUrl) {
  try {
    const u = new URL(String(rawUrl || "").trim());
    return u.hostname.replace(/^www\./i, "").toLowerCase();
  } catch (_) {
    return "";
  }
}

export async function collectWebEvidenceForCity({
  city,
  env = {},
  requestSearchConfig = null,
  deadlineMs = null,
  fetchFn = null,
  maskSensitiveText = null,
  isBlockedCommercial = null,
}) {
  const normCity = normalizeChannelMapCity(city);
  const querySpecs = [
    { group: "official", query: `${normCity} 共青团 总工会 青年联谊 交友` },
    { group: "community", query: `${normCity} 本地论坛 贴吧 相亲 交友` },
    { group: "risk", query: `${normCity} 婚介 相亲 避坑 投诉 12315` },
  ];

  const baseFetch = typeof fetchFn === "function" ? fetchFn : globalThis.fetch;
  let totalOutbound = 0;
  const MAX_TOTAL_OUTBOUND = 3;

  const runSingleQuery = async (spec) => {
    let queryOutbound = 0;
    const budgetedFetch = async (url, init) => {
      if (queryOutbound >= 1 || totalOutbound >= MAX_TOTAL_OUTBOUND) {
        throw new Error("outbound_budget_reached");
      }
      queryOutbound += 1;
      totalOutbound += 1;
      return await baseFetch(url, init);
    };

    try {
      const res = await executeOpenSearch({
        queries: [spec.query],
        env,
        requestSearchConfig,
        maxPerQuery: MAX_WEB_SNIPPETS_PER_QUERY,
        deadlineMs: deadlineMs || Date.now() + 9500,
        timeoutMs: 3200,
        fetchFn: budgetedFetch,
      });
      const items = Array.isArray(res?.results) ? res.results : [];
      const cleaned = [];
      for (const it of items) {
        if (!it) continue;
        if (isBlockedCommercialLocal(it.url, `${it.title || ""} ${it.snippet || ""}`, isBlockedCommercial)) {
          continue;
        }
        const domain = extractCleanDomain(it.url);
        const title = sanitizeChannelText(it.title || "", { maskSensitiveText, maxLen: 100 });
        const snippet = sanitizeChannelText(it.snippet || "", { maskSensitiveText, maxLen: 200 });
        if (!title && !snippet) continue;
        cleaned.push({
          query_group: spec.group,
          domain,
          title,
          snippet,
          published_at: String(it.published_at || "").slice(0, 10),
        });
        if (cleaned.length >= MAX_WEB_SNIPPETS_PER_QUERY) break;
      }
      return cleaned;
    } catch (_) {
      return [];
    }
  };

  // 并行 3 路公开检索，每路严格最多 1 次出站 -> 总出站 <= 3 次
  const groups = await Promise.all(querySpecs.map((spec) => runSingleQuery(spec)));
  const deduped = [];
  const seenKey = new Set();
  for (const list of groups) {
    for (const item of list) {
      const key = `${item.domain}|${item.title.slice(0, 32)}`.toLowerCase();
      if (seenKey.has(key)) continue;
      seenKey.add(key);
      deduped.push(item);
      if (deduped.length >= 15) break;
    }
  }

  return {
    webSnippets: deduped,
    outboundCount: totalOutbound,
  };
}

/* ==================== 7. 防幻觉 + 防诽谤合规 Prompt 构造 ==================== */

export function buildChannelMapAiPrompts(localEvidence, webSnippets = []) {
  const {
    city,
    province,
    cityTier,
    counties,
    candidatesInPool,
    verifiedItems,
    blockedSources,
    rightsAnchor,
  } = localEvidence;

  const systemPrompt = [
    "你是寻缘雷达（MatchRadar）的中国城市相亲渠道与消费避坑研究专家，严格只输出一个合法 JSON 对象，不输出 Markdown 围栏或多余解释。",
    "【绝对合规与防幻觉铁律】",
    "1. 严禁编造不存在的本地论坛、公众号、小程序、App 或官方活动品牌；若联网证据未出现明确本地名称，必须如实写通用形态并将 source_tag 标为 \"ai_reference\"，在 evidence_note 写明“经验参考，建议自核”。",
    "2. 严禁点名指控、曝光或诽谤任何具体民营婚介门店、机构全称或个人姓名；避坑提示仅客观描述行业常见套路（如查余额/诱导分期/引流专场/伪本地化站）。",
    "3. 严禁在任何字段中输出 http://、https:// 网址链接、商业返佣跳转、手机号、微信号、QQ号、邮箱或个人隐私信息。",
    "4. 每条渠道对象必须包含 source_tag（仅限 \"verified_crawl\" | \"web_evidence\" | \"ai_reference\"）与简明 evidence_note：",
    "   - 仅本站提供的已实测公开本地源可标 \"verified_crawl\"；",
    "   - 有下方公开检索摘要明确佐证的本地渠道标 \"web_evidence\"（evidence_note 写明佐证来源域名或关键词）；",
    "   - 通用跨城经验或常规通道标 \"ai_reference\"。",
    "5. 严禁推荐或引流商业高诉平台（珍爱网/世纪佳缘/百合网等）。",
  ].join("\n");

  const verifiedText =
    verifiedItems.length > 0
      ? verifiedItems
          .map((v, i) => `  ${i + 1}. ${v.name} | ${v.category} | ${v.evidence_note}`)
          .join("\n")
      : "  （暂未收录本站实测本地公开源）";

  const blockedText =
    blockedSources.length > 0
      ? `本站防伪本地化门禁已拦截 ${blockedSources.length} 处外地灌水/伪本地化站点。`
      : "暂无拦截记录。";

  const snippetText =
    webSnippets.length > 0
      ? webSnippets
          .map(
            (s, i) =>
              `  [${i + 1}][${s.query_group}][域名:${s.domain || "公开检索"}] ${s.title}${s.snippet ? ` — ${s.snippet}` : ""}`
          )
          .join("\n")
      : "  （本次公开检索未命中额外摘要，请严格遵守防幻觉铁律，仅结合本站实测与通用实名/官方公益经验客观整理，勿杜撰本地专有名称。）";

  const userPrompt = [
    `请为「${city}」（${province || "中国内地"} · ${cityTier}${counties.length > 0 ? ` · 主要区县：${counties.slice(0, 8).join("、")}` : ""}）生成客观、克制、零外链的定制渠道地图与避坑指南。`,
    "",
    `【一、本站本地 SQLite 实测数据】`,
    `- 共享候选池已收录该城嘉宾：${candidatesInPool} 人`,
    `- 本站已实测公开本地源：`,
    verifiedText,
    `- 防伪本地化门禁：${blockedText}`,
    `- 官方政务维权锚点（必须原样写入 rightsAnchor）：${rightsAnchor}`,
    "",
    `【二、本次 3 路公开检索清洗摘要（仅作事实佐证，禁止输出网址）】`,
    snippetText,
    "",
    `【三、必须严格遵守的输出 JSON 结构】`,
    "{",
    `  "city": "${city}",`,
    `  "province": "${province}",`,
    '  "badge": "全站定制实测图谱",',
    `  "subtitle": "一句35字以内概括${city}相亲渠道格局与核心策略",`,
    '  "sections": [',
    "    {",
    '      "key": "public_crawlable",',
    '      "title": "本站已实测公开本地源",',
    '      "tone": "public",',
    '      "items": [{ "name": "...", "category": "...", "audience": "...", "verification": "...", "caution": "...", "source_tag": "verified_crawl", "evidence_note": "..." }]',
    "    },",
    "    {",
    '      "key": "local_community",',
    '      "title": "本地论坛与同城社区（宜人工核验）",',
    '      "tone": "manual",',
    '      "items": [{ "name": "...", "category": "...", "audience": "...", "verification": "...", "caution": "...", "source_tag": "web_evidence", "evidence_note": "..." }]',
    "    },",
    "    {",
    '      "key": "official_closed",',
    '      "title": "官方公益与实名认证圈（优先核验）",',
    '      "tone": "priority",',
    '      "items": [{ "name": "...", "category": "...", "audience": "...", "verification": "...", "caution": "...", "source_tag": "web_evidence", "evidence_note": "..." }]',
    "    },",
    "    {",
    '      "key": "secondary_risk",',
    '      "title": "次选渠道与本地避坑提示",',
    '      "tone": "caution",',
    '      "items": [{ "name": "...", "category": "...", "audience": "...", "verification": "...", "caution": "...", "source_tag": "ai_reference", "evidence_note": "..." }]',
    "    }",
    "  ],",
    '  "redlines": ["具体防骗避坑红线1", "具体防骗避坑红线2", "具体防骗避坑红线3"],',
    `  "rightsAnchor": "${rightsAnchor}"`,
    "}",
  ].join("\n");

  return { systemPrompt, userPrompt };
}

/* ==================== 8. 严格访客鉴权拦截（防匿名与明显伪造凭证） ==================== */

function isJwtExpiredIfDecodable(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return false;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const jsonStr =
      typeof atob === "function"
        ? atob(padded)
        : Buffer.from(padded, "base64").toString("utf8");
    const payload = JSON.parse(jsonStr);
    if (payload && typeof payload.exp === "number" && payload.exp * 1000 < Date.now() - 5000) {
      return true;
    }
  } catch (_) {}
  return false;
}

export function validateVisitorAuthForChannelMap(auth) {
  if (!auth || !auth.hasAny) {
    return {
      ok: false,
      status: 401,
      code: "LOGIN_REQUIRED",
      auth_expired: false,
      error: "请先登录从简账号或配置本平台 API Key 后再定制城市渠道地图（仅消耗访客本人额度）",
    };
  }

  const vt = String(auth.visitorToken || "").trim();
  const ck = String(auth.clarvyKey || "").trim();

  // 1) 仅传 API Key 时，必须符合官方 oc-cc. 密钥格式且非明显伪造
  if (!vt && ck) {
    if (
      !/^oc-cc\.[A-Za-z0-9._-]{10,}$/i.test(ck) ||
      /^oc-cc\.(?:fake|invalid|forged|test|dummy|bad)/i.test(ck)
    ) {
      return {
        ok: false,
        status: 401,
        code: "AUTH_EXPIRED",
        auth_expired: true,
        error: "仅支持从简账号 SSO 令牌或有效的官方 oc-cc. 密钥，请重新登录从简账号",
      };
    }
    return { ok: true };
  }

  // 2) 校验 Visitor Token 基本格式与防明显伪造/过期
  if (vt) {
    const invalidFormat =
      vt.length < 16 ||
      vt.length > 4096 ||
      !/^[A-Za-z0-9._~+/=-]+$/.test(vt) ||
      /^(?:fake|forged|invalid|dummy|bad|null|undefined|none|expired|placeholder)(?:[-_.a-z0-9]*)?$/i.test(vt);
    if (invalidFormat || isJwtExpiredIfDecodable(vt)) {
      return {
        ok: false,
        status: 401,
        code: "AUTH_EXPIRED",
        auth_expired: true,
        error: "从简访客授权令牌无效或已过期，请重新点击「一键授权本平台 AI」后再试",
      };
    }
  }

  return { ok: true };
}

/* ==================== 9. 四个 REST API 路由处理函数 ==================== */

// 1) GET /api/channel-map?city=<城市>（公开 0 Token）
export async function handleChannelMapGet(ctx, db, deps = {}) {
  const conn = adaptDb(db);
  const query = typeof deps.getQueryParams === "function" ? deps.getQueryParams(ctx.req) : {};
  const rawCity = query.city || "";
  const rawProvince = query.province || "";
  const city = normalizeChannelMapCity(rawCity);

  if (!isValidChannelMapCity(city)) {
    return ctx.json(
      {
        ok: false,
        error: "请提供有效的城市名称（2–16 个字符）",
      },
      400
    );
  }

  if (conn.ready) {
    await ensureCityChannelMapSchema(conn);
  }

  const localEvidence = await collectLocalCityEvidence(conn, city, rawProvince, deps);
  let row = null;
  if (conn.ready) {
    try {
      row = await conn.get(
        `SELECT city, province, city_tier, guide_json, generation_mode, model_used, requested_model,
                evidence_count, verified_date, expires_at, feedback_flags, view_count, created_at, updated_at
         FROM city_channel_maps
         WHERE city = ?`,
        [city]
      );
    } catch (_) {}
  }

  if (row && row.guide_json) {
    let parsedGuide = null;
    try {
      parsedGuide = JSON.parse(row.guide_json);
    } catch (_) {}

    if (parsedGuide && typeof parsedGuide === "object") {
      const expiresAtMs = row.expires_at ? Date.parse(row.expires_at) : 0;
      const isExpired = !expiresAtMs || expiresAtMs <= Date.now();
      const cacheStatus = isExpired ? "expired" : "hit";
      let viewCount = Number(row.view_count || 0);

      if (!isExpired && conn.ready) {
        try {
          await conn.run(
            `UPDATE city_channel_maps SET view_count = view_count + 1 WHERE city = ?`,
            [city]
          );
          viewCount += 1;
        } catch (_) {}
      }

      const resolvedProv =
        normalizeProvinceName(row.province || localEvidence.province || "") || localEvidence.province;
      const sanitized = sanitizeChannelGuidePayload(parsedGuide, {
        city,
        province: resolvedProv,
        localEvidence,
        generationMode: row.generation_mode || "web_ai_custom",
        evidenceCount: Number(row.evidence_count || 0),
        verifiedDate: row.verified_date || todayDateStr(),
        requireMinSections: false,
        maskSensitiveText: deps.maskSensitiveText,
        isBlockedCommercial: deps.isBlockedCommercial,
      });

      const finalGuide = sanitized.ok
        ? sanitized.guide
        : buildDynamicBaseGuide(localEvidence, todayDateStr());

      return ctx.json({
        ok: true,
        city,
        province: resolvedProv,
        city_tier: row.city_tier || localEvidence.cityTier,
        cache_status: cacheStatus,
        generation_mode: row.generation_mode || "web_ai_custom",
        verified_sources_count: localEvidence.verifiedSourcesCount,
        candidates_in_pool: localEvidence.candidatesInPool,
        counties: localEvidence.counties,
        evidence_count: Math.max(Number(row.evidence_count || 0), finalGuide.evidenceCount || 0),
        model_used: String(row.model_used || ""),
        requested_model: String(row.requested_model || ""),
        verified_date: String(row.verified_date || finalGuide.verifiedDate || todayDateStr()),
        expires_at: String(row.expires_at || ""),
        feedback_flags: Number(row.feedback_flags || 0),
        view_count: viewCount,
        can_refresh: true,
        guide: finalGuide,
      });
    }
  }

  // 未命中定制缓存 -> 0 Token 动态基础版
  const verifiedDate = todayDateStr();
  const baseGuide = buildDynamicBaseGuide(localEvidence, verifiedDate);

  return ctx.json({
    ok: true,
    city,
    province: localEvidence.province,
    city_tier: localEvidence.cityTier,
    cache_status: "dynamic_base",
    generation_mode: "dynamic_rule",
    verified_sources_count: localEvidence.verifiedSourcesCount,
    candidates_in_pool: localEvidence.candidatesInPool,
    counties: localEvidence.counties,
    evidence_count: baseGuide.evidenceCount,
    model_used: "",
    requested_model: "",
    verified_date: verifiedDate,
    expires_at: "",
    feedback_flags: 0,
    view_count: 0,
    can_refresh: true,
    guide: baseGuide,
  });
}

// 2) GET /api/channel-map/list（公开 0 Token）
export async function handleChannelMapList(ctx, db) {
  const conn = adaptDb(db);
  if (!conn.ready) {
    return ctx.json({ ok: true, items: [], total: 0 });
  }
  await ensureCityChannelMapSchema(conn);
  const nowStr = new Date().toISOString();
  try {
    const rows = await conn.query(
      `SELECT city, province, generation_mode, evidence_count, verified_date,
              expires_at, view_count, feedback_flags, updated_at
       FROM city_channel_maps
       WHERE expires_at > ?
       ORDER BY updated_at DESC
       LIMIT ?`,
      [nowStr, MAX_SHARED_LIST_LIMIT]
    );
    const items = (rows || []).map((r) => ({
      city: String(r.city || ""),
      province: String(r.province || ""),
      generation_mode: String(r.generation_mode || "web_ai_custom"),
      evidence_count: Number(r.evidence_count || 0),
      verified_date: String(r.verified_date || ""),
      expires_at: String(r.expires_at || ""),
      view_count: Number(r.view_count || 0),
      feedback_flags: Number(r.feedback_flags || 0),
      updated_at: String(r.updated_at || ""),
    }));
    return ctx.json({
      ok: true,
      items,
      total: items.length,
    });
  } catch (err) {
    return ctx.json({
      ok: true,
      items: [],
      total: 0,
      warning: String(err?.message || "").slice(0, 120),
    });
  }
}

async function upsertChannelMapCache(conn, record) {
  if (!conn.ready) return false;
  await ensureCityChannelMapSchema(conn);
  await conn.run(
    `INSERT INTO city_channel_maps (
      city, province, city_tier, guide_json, generation_mode,
      model_used, requested_model, evidence_count, verified_date, expires_at,
      created_by_hash, feedback_flags, view_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)
    ON CONFLICT(city) DO UPDATE SET
      province = excluded.province,
      city_tier = excluded.city_tier,
      guide_json = excluded.guide_json,
      generation_mode = excluded.generation_mode,
      model_used = excluded.model_used,
      requested_model = excluded.requested_model,
      evidence_count = excluded.evidence_count,
      verified_date = excluded.verified_date,
      expires_at = excluded.expires_at,
      created_by_hash = excluded.created_by_hash,
      feedback_flags = 0,
      view_count = city_channel_maps.view_count + 1,
      updated_at = excluded.updated_at`,
    [
      record.city,
      record.province,
      record.cityTier,
      JSON.stringify(record.guide),
      record.generationMode,
      record.modelUsed,
      record.requestedModel,
      record.evidenceCount,
      record.verifiedDate,
      record.expiresAt,
      record.createdByHash,
      record.nowIso,
      record.nowIso,
    ]
  );
  return true;
}

// 3) POST /api/channel-map/generate（严格鉴权：无有效登录访客凭证一律 HTTP 401，零扣站长额度）
export async function handleChannelMapGenerate(ctx, db, startedAt, deps = {}) {
  const {
    extractAuthFromReq,
    readJsonBody,
    validateOfficialBaseUrl,
    normalizeModelSlug,
    invokeUnifiedPlatformAi,
    extractJsonFromText,
    extractSearchConfigFromReq,
    maskSensitiveText,
    isBlockedCommercial,
  } = deps;

  const remainingMs = (cap = 48000) => Math.max(0, cap - (Date.now() - startedAt));

  // 入口第一步：严格拦截无凭证及明显伪造凭证 -> HTTP 401
  const auth = typeof extractAuthFromReq === "function" ? extractAuthFromReq(ctx.req) : { hasAny: false };
  const authCheck = validateVisitorAuthForChannelMap(auth);
  if (!authCheck.ok) {
    return ctx.json(
      {
        ok: false,
        status: 401,
        code: authCheck.code,
        auth_expired: Boolean(authCheck.auth_expired),
        error: authCheck.error,
      },
      401
    );
  }

  const body = typeof readJsonBody === "function" ? await readJsonBody(ctx.req) : {};
  const city = normalizeChannelMapCity(body.city || "");
  if (!isValidChannelMapCity(city)) {
    return ctx.json({ ok: false, status: 400, error: "请输入有效的城市名称（2–16 个字符）" }, 400);
  }

  if (body.base_url && typeof validateOfficialBaseUrl === "function") {
    const baseCheck = validateOfficialBaseUrl(body.base_url);
    if (!baseCheck.ok) {
      return ctx.json({ ok: false, status: 400, error: baseCheck.error }, 400);
    }
  }

  const conn = adaptDb(db);
  if (conn.ready) {
    await ensureCityChannelMapSchema(conn);
  }

  const localEvidence = await collectLocalCityEvidence(conn, city, body.province || "", deps);
  const forceRefresh = Boolean(body.force_refresh);
  const hasClientGuide = Boolean(
    body.client_generated_guide &&
      typeof body.client_generated_guide === "object" &&
      !Array.isArray(body.client_generated_guide)
  );

  // A) 复用未过期且 feedback_flags === 0 的全站共享缓存（0 Token 防浪费！）
  if (!forceRefresh && !hasClientGuide && conn.ready) {
    try {
      const cached = await conn.get(
        `SELECT city, province, city_tier, guide_json, generation_mode, model_used, requested_model,
                evidence_count, verified_date, expires_at, feedback_flags, view_count
         FROM city_channel_maps
         WHERE city = ?`,
        [city]
      );
      if (cached && cached.guide_json) {
        const expMs = cached.expires_at ? Date.parse(cached.expires_at) : 0;
        const isFresh = expMs > Date.now();
        const flags = Number(cached.feedback_flags || 0);
        if (isFresh && flags === 0) {
          let parsed = null;
          try {
            parsed = JSON.parse(cached.guide_json);
          } catch (_) {}
          if (parsed && typeof parsed === "object") {
            const sanitized = sanitizeChannelGuidePayload(parsed, {
              city,
              province: cached.province || localEvidence.province,
              localEvidence,
              generationMode: cached.generation_mode || "web_ai_custom",
              evidenceCount: Number(cached.evidence_count || 0),
              verifiedDate: cached.verified_date || todayDateStr(),
              requireMinSections: false,
              maskSensitiveText,
              isBlockedCommercial,
            });
            if (sanitized.ok) {
              try {
                await conn.run(
                  `UPDATE city_channel_maps SET view_count = view_count + 1 WHERE city = ?`,
                  [city]
                );
              } catch (_) {}
              return ctx.json({
                ok: true,
                reused_cache: true,
                city,
                province: sanitized.guide.province,
                city_tier: cached.city_tier || localEvidence.cityTier,
                cache_status: "hit",
                generation_mode: cached.generation_mode || "web_ai_custom",
                verified_sources_count: localEvidence.verifiedSourcesCount,
                candidates_in_pool: localEvidence.candidatesInPool,
                counties: localEvidence.counties,
                evidence_count: Number(cached.evidence_count || sanitized.guide.evidenceCount || 0),
                model: String(cached.model_used || ""),
                model_used: String(cached.model_used || ""),
                requested_model: String(cached.requested_model || ""),
                fallback_used: false,
                fallback_reason: "",
                strict_locked: false,
                same_family_alias: false,
                tokens_used: 0,
                verified_date: String(cached.verified_date || sanitized.guide.verifiedDate),
                expires_at: String(cached.expires_at || ""),
                feedback_flags: 0,
                view_count: Number(cached.view_count || 0) + 1,
                can_refresh: true,
                guide: sanitized.guide,
              });
            }
          }
        }
      }
    } catch (_) {}
  }

  const nowDate = new Date();
  const nowStr = nowDate.toISOString();
  const expiresAt = new Date(nowDate.getTime() + CHANNEL_MAP_TTL_MS).toISOString();
  const verifiedDate = todayDateStr();
  const createdByHash = await sha256Hex(auth.visitorToken || auth.clarvyKey || "visitor");

  // B) 模式 B（前端 SSO 接力落库）
  if (hasClientGuide) {
    const clientEvidenceCount = Math.max(
      0,
      Math.min(200, Math.round(Number(body.client_evidence_count || 0) || 0))
    );
    const sanitized = sanitizeChannelGuidePayload(body.client_generated_guide, {
      city,
      province: body.province || localEvidence.province,
      localEvidence,
      generationMode: "frontend_ai_custom",
      evidenceCount: Math.max(
        clientEvidenceCount,
        localEvidence.verifiedSourcesCount + localEvidence.blockedSources.length
      ),
      verifiedDate,
      requireMinSections: true,
      maskSensitiveText,
      isBlockedCommercial,
    });
    if (!sanitized.ok) {
      return ctx.json({ ok: false, status: 400, error: sanitized.error }, 400);
    }

    const modelUsed = sanitizeChannelText(body.client_model_used || body.model || "platform-sso", {
      maskSensitiveText,
      maxLen: 80,
    });
    const reqModel =
      typeof normalizeModelSlug === "function"
        ? normalizeModelSlug(body.client_requested_model || body.model || "")
        : String(body.client_requested_model || body.model || "").trim().slice(0, 80);

    try {
      await upsertChannelMapCache(conn, {
        city,
        province: sanitized.guide.province,
        cityTier: localEvidence.cityTier,
        guide: sanitized.guide,
        generationMode: "frontend_ai_custom",
        modelUsed,
        requestedModel: reqModel,
        evidenceCount: sanitized.guide.evidenceCount,
        verifiedDate,
        expiresAt,
        createdByHash,
        nowIso: nowStr,
      });
    } catch (_) {}

    return ctx.json({
      ok: true,
      reused_cache: false,
      city,
      province: sanitized.guide.province,
      city_tier: localEvidence.cityTier,
      cache_status: "hit",
      generation_mode: "frontend_ai_custom",
      verified_sources_count: localEvidence.verifiedSourcesCount,
      candidates_in_pool: localEvidence.candidatesInPool,
      counties: localEvidence.counties,
      evidence_count: sanitized.guide.evidenceCount,
      model: modelUsed,
      model_used: modelUsed,
      requested_model: reqModel,
      fallback_used: false,
      fallback_reason: "",
      strict_locked: false,
      same_family_alias: false,
      tokens_used: 0,
      verified_date: verifiedDate,
      expires_at: expiresAt,
      feedback_flags: 0,
      view_count: 1,
      can_refresh: true,
      guide: sanitized.guide,
    });
  }

  // C) 模式 A（后端 3 路公开检索证据 + 访客 AI 提炼）
  const reqSearchCfg =
    body.search_config && typeof body.search_config === "object"
      ? body.search_config
      : typeof extractSearchConfigFromReq === "function"
        ? extractSearchConfigFromReq(ctx.req)
        : null;

  const { webSnippets } = await collectWebEvidenceForCity({
    city,
    env: ctx?.env || {},
    requestSearchConfig: reqSearchCfg,
    deadlineMs: startedAt + Math.min(11000, Math.max(4000, remainingMs(46000) - 18000)),
    maskSensitiveText,
    isBlockedCommercial,
  });

  const evidenceCount =
    localEvidence.verifiedSourcesCount + localEvidence.blockedSources.length + webSnippets.length;
  const { systemPrompt, userPrompt } = buildChannelMapAiPrompts(localEvidence, webSnippets);

  const evidenceBundle = {
    verified_sources: localEvidence.verifiedItems,
    blocked_sources: localEvidence.blockedSources,
    counties: localEvidence.counties,
    candidates_in_pool: localEvidence.candidatesInPool,
    web_snippets: webSnippets,
    rights_anchor: localEvidence.rightsAnchor,
    system_prompt: systemPrompt,
    user_prompt: userPrompt,
  };

  // 若仅有访客 SSO Token 且当前后端运行环境未注入 ctx.ai.chat，直接返回证据包由前端 SSO 无缝接力
  if (auth.visitorToken && !auth.clarvyKey && typeof ctx?.ai?.chat !== "function") {
    return ctx.json({
      ok: false,
      needs_frontend_ai_fallback: true,
      city,
      province: localEvidence.province,
      evidence_bundle: evidenceBundle,
      evidence_count: evidenceCount,
      fallback_reason: "ctx_ai_unavailable",
      error: "当前后端环境未注入平台原生 ctx.ai 通道，已整理联网与本地实测证据包供前端 SSO 接力提炼。",
    });
  }

  const forceAuto = Boolean(body.force_auto);
  const requestedModel = forceAuto
    ? ""
    : typeof normalizeModelSlug === "function"
      ? normalizeModelSlug(body.model || "")
      : String(body.model || "").trim();
  const strictModel = body.strict_model !== false && !forceAuto;

  const baseCheck =
    typeof validateOfficialBaseUrl === "function"
      ? validateOfficialBaseUrl(body.base_url)
      : { ok: true, baseUrl: undefined };

  const aiRes = await invokeUnifiedPlatformAi({
    ctx,
    auth,
    baseUrl: baseCheck.baseUrl,
    model: requestedModel,
    system: systemPrompt,
    prompt: userPrompt,
    maxTokens: 2200,
    timeoutMs: Math.min(34000, Math.max(6000, remainingMs(46000))),
    taskTier: "fast",
    strictModel,
  });

  if (!aiRes || !aiRes.ok) {
    // 1) 401/403 鉴权失败 -> 严格返回 HTTP 401 (auth_expired: true)
    const isAuthErr =
      Boolean(aiRes?.authExpired) || aiRes?.status === 401 || aiRes?.status === 403;
    if (isAuthErr) {
      return ctx.json(
        {
          ok: false,
          status: 401,
          code: "AUTH_EXPIRED",
          auth_expired: true,
          requested_model: aiRes?.requested_model ?? requestedModel,
          fallback_reason: "auth_expired",
          error: String(aiRes?.error || "从简账号授权已过期或无效，请重新登录后重试"),
        },
        401
      );
    }

    // 2) 后端 ctx.ai 运行时不可用 -> 返回证据包供前端 SSO 接力
    if (aiRes?.runtimeUnavailable || aiRes?.fallback_reason === "ctx_ai_unavailable") {
      return ctx.json({
        ok: false,
        needs_frontend_ai_fallback: true,
        city,
        province: localEvidence.province,
        evidence_bundle: evidenceBundle,
        evidence_count: evidenceCount,
        fallback_reason: "ctx_ai_unavailable",
        error: String(
          aiRes?.error || "当前后端环境未注入平台原生 ctx.ai 通道，已整理证据包供前端 SSO 接力提炼。"
        ),
      });
    }

    // 3) 严格锁模拦截 -> 返回可一键自动调度重试诊断
    if (aiRes?.strict_locked && aiRes?.status !== 402) {
      const passStatus = [400, 404, 422, 429, 500, 502, 503, 504].includes(Number(aiRes?.status))
        ? Number(aiRes.status)
        : 503;
      return ctx.json(
        {
          ok: false,
          status: passStatus,
          error: String(aiRes?.error || `所选模型「${requestedModel}」暂不可用，严格锁模未自动切换`),
          strict_locked: true,
          can_retry_with_auto: true,
          requested_model: aiRes?.requested_model ?? requestedModel,
          fallback_reason: String(aiRes?.fallback_reason || `http_${passStatus}`),
          attempted_models: Array.isArray(aiRes?.attempted_models) ? aiRes.attempted_models : [],
        },
        passStatus
      );
    }

    // 4) 余额不足或其他错误
    const passStatus = [400, 402, 404, 422, 429, 500, 502, 503, 504].includes(Number(aiRes?.status))
      ? Number(aiRes.status)
      : 502;
    return ctx.json(
      {
        ok: false,
        status: passStatus,
        code: passStatus === 402 ? "QUOTA_EXCEEDED" : "AI_GENERATE_FAILED",
        requested_model: aiRes?.requested_model ?? requestedModel,
        fallback_reason: String(aiRes?.fallback_reason || `http_${passStatus}`),
        strict_locked: Boolean(aiRes?.strict_locked),
        can_retry_with_auto: Boolean(aiRes?.can_retry_with_auto),
        attempted_models: Array.isArray(aiRes?.attempted_models) ? aiRes.attempted_models : [],
        error: String(aiRes?.error || "渠道地图 AI 提炼失败，请稍后重试"),
      },
      passStatus
    );
  }

  const parsed =
    typeof extractJsonFromText === "function" ? extractJsonFromText(aiRes.text) : null;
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
        same_family_alias: Boolean(aiRes.same_family_alias),
        error: "AI 返回的渠道地图不是合法 JSON，请重试或切换模型",
      },
      502
    );
  }

  const sanitized = sanitizeChannelGuidePayload(parsed, {
    city,
    province: localEvidence.province,
    localEvidence,
    generationMode: "web_ai_custom",
    evidenceCount,
    verifiedDate,
    requireMinSections: true,
    maskSensitiveText,
    isBlockedCommercial,
  });

  if (!sanitized.ok) {
    return ctx.json(
      {
        ok: false,
        status: 502,
        code: "INVALID_GUIDE_STRUCTURE",
        model: String(aiRes.model || ""),
        requested_model: aiRes.requested_model ?? requestedModel,
        error: sanitized.error,
      },
      502
    );
  }

  const actualModel = String(aiRes.model || "platform-auto");
  const promptTokens = Number(aiRes.usage?.prompt_tokens ?? aiRes.usage?.input_tokens ?? 0) || 0;
  const completionTokens = Number(aiRes.usage?.completion_tokens ?? aiRes.usage?.output_tokens ?? 0) || 0;
  const tokensUsed =
    Number(aiRes.usage?.total_tokens ?? promptTokens + completionTokens) ||
    promptTokens + completionTokens;

  try {
    await upsertChannelMapCache(conn, {
      city,
      province: sanitized.guide.province,
      cityTier: localEvidence.cityTier,
      guide: sanitized.guide,
      generationMode: "web_ai_custom",
      modelUsed: actualModel,
      requestedModel: aiRes.requested_model ?? requestedModel,
      evidenceCount: sanitized.guide.evidenceCount,
      verifiedDate,
      expiresAt,
      createdByHash,
      nowIso: nowStr,
    });
  } catch (_) {}

  return ctx.json({
    ok: true,
    reused_cache: false,
    city,
    province: sanitized.guide.province,
    city_tier: localEvidence.cityTier,
    cache_status: "hit",
    generation_mode: "web_ai_custom",
    verified_sources_count: localEvidence.verifiedSourcesCount,
    candidates_in_pool: localEvidence.candidatesInPool,
    counties: localEvidence.counties,
    evidence_count: sanitized.guide.evidenceCount,
    model: actualModel,
    model_used: actualModel,
    requested_model: aiRes.requested_model ?? requestedModel,
    fallback_used: Boolean(aiRes.fallback_used),
    fallback_reason: String(aiRes.fallback_reason || ""),
    strict_locked: Boolean(aiRes.strict_locked),
    same_family_alias: Boolean(aiRes.same_family_alias),
    attempted_models: Array.isArray(aiRes.attempted_models) ? aiRes.attempted_models : [],
    tokens_used: tokensUsed,
    verified_date: verifiedDate,
    expires_at: expiresAt,
    feedback_flags: 0,
    view_count: 1,
    can_refresh: true,
    guide: sanitized.guide,
  });
}

// 4) POST /api/channel-map/feedback（公开，轻量限频/校验）
export async function handleChannelMapFeedback(ctx, db, deps = {}) {
  const conn = adaptDb(db);
  const body = typeof deps.readJsonBody === "function" ? await deps.readJsonBody(ctx.req) : {};
  const city = normalizeChannelMapCity(body.city || "");
  if (!isValidChannelMapCity(city)) {
    return ctx.json({ ok: false, error: "请输入有效的城市名称（2–16 个字符）" }, 400);
  }

  // 轻量内存限频（同客户端+同城市 30s 冷却）
  const reqHeaders = ctx?.req?.headers;
  const getH = (k) => {
    if (!reqHeaders) return "";
    if (typeof reqHeaders.get === "function") return String(reqHeaders.get(k) || "");
    return String(reqHeaders[k] || reqHeaders[k.toLowerCase()] || "");
  };
  const clientIp =
    (getH("cf-connecting-ip") || getH("x-forwarded-for").split(",")[0] || getH("x-real-ip") || "anon").trim();
  const rlKey = `${clientIp}|${city}`;
  const nowMs = Date.now();
  const lastTs = _feedbackRateLimit.get(rlKey) || 0;
  if (lastTs && nowMs - lastTs < FEEDBACK_COOLDOWN_MS) {
    return ctx.json({ ok: false, error: "反馈过于频繁，请稍后再试" }, 429);
  }
  if (_feedbackRateLimit.size >= MAX_FEEDBACK_RL_ENTRIES) {
    for (const [k, ts] of _feedbackRateLimit.entries()) {
      if (nowMs - ts >= FEEDBACK_COOLDOWN_MS) _feedbackRateLimit.delete(k);
    }
    if (_feedbackRateLimit.size >= MAX_FEEDBACK_RL_ENTRIES) {
      _feedbackRateLimit.clear();
    }
  }
  _feedbackRateLimit.set(rlKey, nowMs);

  if (!conn.ready) {
    return ctx.json({ ok: true, city, feedback_flags: 0, flagged: false });
  }

  await ensureCityChannelMapSchema(conn);
  const existing = await conn.get(
    `SELECT city, feedback_flags FROM city_channel_maps WHERE city = ?`,
    [city]
  );
  if (!existing) {
    return ctx.json({
      ok: true,
      city,
      feedback_flags: 0,
      flagged: false,
      message: "该城市暂无共享定制记录",
    });
  }

  const nextFlags = Number(existing.feedback_flags || 0) + 1;
  await conn.run(
    `UPDATE city_channel_maps SET feedback_flags = ?, updated_at = ? WHERE city = ?`,
    [nextFlags, new Date().toISOString(), city]
  );

  return ctx.json({
    ok: true,
    city,
    feedback_flags: nextFlags,
    flagged: true,
  });
}
