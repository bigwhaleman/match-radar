// MatchRadar V5.6 - L3 AI 城市冷启动自发现闭环与防伪本地化质检门禁模块
// 纯 ESM、零外部 npm 依赖，适配 oc-site Worker (128MiB 内存 / SQLite / fetch API) 与 Node.js
// 核心职责：SQLite 持久化源目录 · 卡片级 >=60% 防伪本地化门禁 · 零 Key 确定性县域探针 + 开放域发现闭环

import {
  VERIFIED_LOCAL_CMS_SEEDS,
  EXPANDED_COUNTY_TO_CITY_MAP,
  CITY_COUNTIES_FALLBACK,
  PSEUDO_LOCAL_BLOCKED_DOMAINS,
  XIANLV_CITY_SUBDOMAIN_MAP,
  isBlockedPseudoLocalDomain,
  isDisabledCcooDomain,
  isDisabledXianlvDomain,
  getDisabledCrawlReason,
  resolveXianlvSlugCandidates,
  crawlXianlvCity,
  crawlKuaimiSite,
  crawlDiscuzForum,
  crawlCcooPortal,
  crawlZeaiHomepage,
  crawlGenericCardPage,
  detectCmsType,
} from "./city-crawlers.mjs";

import {
  getSearchProviderStatus,
  executeOpenSearch,
  classifySearchResultDomain,
  isSafePublicUrl,
  extractJsonFromText,
} from "./search-router.mjs";

import {
  ensureLinkHealthSchema,
  staticCheckSourceUrl,
  probeUrlReachability,
} from "./link-reachability.mjs";

const TTL_30_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const LOCAL_RATIO_THRESHOLD = 0.6;
const MAX_COLD_START_BUDGET_MS = 22000;
const MAX_PROBE_BYTES = 260 * 1024;

const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
};

// 省级行政区词表（用于识别跨省外地卡）
const ALL_PROVINCES = [
  "北京", "天津", "上海", "重庆",
  "河北", "山西", "辽宁", "吉林", "黑龙江",
  "江苏", "浙江", "安徽", "福建", "江西", "山东",
  "河南", "湖北", "湖南", "广东", "海南",
  "四川", "贵州", "云南", "陕西", "甘肃", "青海", "台湾",
  "内蒙古", "广西", "西藏", "宁夏", "新疆", "香港", "澳门",
];

// 常见全国地级及以上城市词表（用于精准识别外地卡片，严防伪本地化站灌外地数据）
const ALL_PREFECTURE_CITIES = [
  "北京", "上海", "广州", "深圳", "天津", "重庆", "成都", "杭州", "武汉", "南京",
  "西安", "苏州", "郑州", "长沙", "沈阳", "青岛", "宁波", "东莞", "无锡", "佛山",
  "合肥", "大连", "福州", "厦门", "哈尔滨", "济南", "温州", "南宁", "长春", "泉州",
  "石家庄", "贵阳", "南昌", "金华", "常州", "南通", "嘉兴", "太原", "徐州", "惠州",
  "珠海", "中山", "台州", "烟台", "兰州", "绍兴", "海口", "扬州", "昆明", "乌鲁木齐",
  "洛阳", "潍坊", "保定", "镇江", "盐城", "泰州", "湖州", "宿迁", "连云港", "淮安",
  "芜湖", "马鞍山", "安庆", "阜阳", "蚌埠", "滁州", "六安", "亳州", "宿州", "宣城",
  "绵阳", "德阳", "宜宾", "南充", "泸州", "达州", "乐山", "自贡", "内江", "遂宁",
  "广安", "广元", "眉山", "资阳", "攀枝花", "雅安", "巴中", "西昌", "凉山", "阿坝", "甘孜",
  "上饶", "赣州", "九江", "吉安", "宜春", "抚州", "萍乡", "新余", "鹰潭", "景德镇",
  "淄博", "临沂", "济宁", "威海", "泰安", "德州", "聊城", "滨州", "菏泽", "枣庄", "日照", "东营",
  "新乡", "南阳", "许昌", "商丘", "信阳", "驻马店", "周口", "安阳", "开封", "平顶山", "焦作", "濮阳", "漯河", "三门峡", "鹤壁",
  "襄阳", "宜昌", "荆州", "黄冈", "十堰", "孝感", "荆门", "咸宁", "黄石", "鄂州", "随州", "恩施",
  "岳阳", "常德", "衡阳", "株洲", "湘潭", "郴州", "永州", "邵阳", "怀化", "益阳", "娄底", "张家界",
  "汕头", "江门", "湛江", "茂名", "肇庆", "梅州", "清远", "韶关", "揭阳", "阳江", "潮州", "河源", "汕尾", "云浮",
  "柳州", "桂林", "玉林", "梧州", "北海", "百色", "钦州", "贵港", "河池", "贺州", "防城港", "崇左", "来宾",
  "唐山", "邯郸", "沧州", "廊坊", "邢台", "衡水", "秦皇岛", "张家口", "承德",
  "临汾", "运城", "大同", "长治", "晋中", "吕梁", "晋城", "忻州", "阳泉", "朔州",
  "咸阳", "宝鸡", "渭南", "汉中", "榆林", "延安", "安康", "商洛", "铜川",
  "遵义", "六盘水", "毕节", "安顺", "铜仁", "黔南", "黔东南", "黔西南",
  "曲靖", "玉溪", "大理", "红河", "保山", "昭通", "丽江", "普洱", "文山", "楚雄", "西双版纳",
  "莆田", "漳州", "龙岩", "三明", "南平", "宁德",
  "衢州", "丽水", "舟山",
  "鞍山", "抚顺", "本溪", "丹东", "锦州", "营口", "阜新", "辽阳", "盘锦", "铁岭", "朝阳", "葫芦岛",
  "吉林", "四平", "通化", "白山", "辽源", "白城", "松原", "延边",
  "齐齐哈尔", "大庆", "牡丹江", "佳木斯", "绥化", "鸡西", "双鸭山", "伊春", "七台河", "鹤岗", "黑河",
  "包头", "呼和浩特", "赤峰", "鄂尔多斯", "通辽", "呼伦贝尔", "巴彦淖尔", "乌兰察布",
  "银川", "西宁", "拉萨", "三亚", "天水", "酒泉", "张掖", "庆阳", "平凉", "白银",
];

// 一线/强二线高频知名区名（仅用于辅助识别明显外地卡片，如 7799520 灌的深圳南山/福田/宝安/龙岗卡）
const EXTERNAL_MEGA_DISTRICTS = new Map([
  ["南山区", "深圳"], ["福田区", "深圳"], ["宝安区", "深圳"], ["龙岗区", "深圳"], ["罗湖区", "深圳"], ["龙华区", "深圳"],
  ["浦东新区", "上海"], ["徐汇区", "上海"], ["静安区", "上海"], ["闵行区", "上海"],
  ["海淀区", "北京"], ["朝阳区", "北京"], ["丰台区", "北京"], ["昌平区", "北京"],
  ["天河区", "广州"], ["越秀区", "广州"], ["番禺区", "广州"], ["白云区", "广州"],
  ["武侯区", "成都"], ["锦江区", "成都"], ["青羊区", "成都"], ["成华区", "成都"],
  ["西湖区", "杭州"], ["余杭区", "杭州"], ["萧山区", "杭州"], ["滨江区", "杭州"],
]);

// 常见省会/重点二线及三四线城默认省份映射（当调用方未传 province 时自动补全，防止本省名误判为外地）
const CITY_TO_PROVINCE_HINT = {
  绵阳: "四川", 宜宾: "四川", 德阳: "四川", 南充: "四川", 达州: "四川", 泸州: "四川", 乐山: "四川", 成都: "四川",
  洛阳: "河南", 郑州: "河南", 南阳: "河南", 新乡: "河南", 开封: "河南",
  上饶: "江西", 赣州: "江西", 九江: "江西", 南昌: "江西",
  常州: "江苏", 苏州: "江苏", 南京: "江苏", 无锡: "江苏", 南通: "江苏", 扬州: "江苏", 徐州: "江苏",
  嘉兴: "浙江", 杭州: "浙江", 宁波: "浙江", 温州: "浙江", 绍兴: "浙江", 金华: "浙江", 台州: "浙江",
  安庆: "安徽", 芜湖: "安徽", 合肥: "安徽", 阜阳: "安徽",
  临汾: "山西", 太原: "山西", 运城: "山西", 大同: "山西",
  深圳: "广东", 广州: "广东", 东莞: "广东", 佛山: "广东", 惠州: "广东", 珠海: "广东",
  淄博: "山东", 济南: "山东", 青岛: "山东", 临沂: "山东", 烟台: "山东", 潍坊: "山东",
  武汉: "湖北", 襄阳: "湖北", 宜昌: "湖北", 长沙: "湖南", 西安: "陕西", 福州: "福建", 厦门: "福建", 泉州: "福建",
  沈阳: "辽宁", 大连: "辽宁", 长春: "吉林", 哈尔滨: "黑龙江", 昆明: "云南", 贵阳: "贵州",
  石家庄: "河北", 保定: "河北", 唐山: "河北", 南宁: "广西", 桂林: "广西", 柳州: "广西",
  兰州: "甘肃", 海口: "海南", 三亚: "海南", 乌鲁木齐: "新疆", 呼和浩特: "内蒙古", 银川: "宁夏", 西宁: "青海", 拉萨: "西藏",
};

// 常见地级市拼音与首字母回退表（供零 Key 确定性 xianlv.net 探针使用）
const CITY_PINYIN_HINT = {
  绵阳: { pinyin: "mianyang", initials: "my" },
  宜宾: { pinyin: "yibin", initials: "yb" },
  洛阳: { pinyin: "luoyang", initials: "ly" },
  上饶: { pinyin: "shangrao", initials: "sr" },
  常州: { pinyin: "changzhou", initials: "cz" },
  德阳: { pinyin: "deyang", initials: "dy" },
  南充: { pinyin: "nanchong", initials: "nc" },
  达州: { pinyin: "dazhou", initials: "dz" },
  泸州: { pinyin: "luzhou", initials: "lz" },
  乐山: { pinyin: "leshan", initials: "ls" },
  安庆: { pinyin: "anqing", initials: "aq" },
  临汾: { pinyin: "linfen", initials: "lf" },
  芜湖: { pinyin: "wuhu", initials: "wh" },
  嘉兴: { pinyin: "jiaxing", initials: "jx" },
  赣州: { pinyin: "ganzhou", initials: "gz" },
  九江: { pinyin: "jiujiang", initials: "jj" },
  襄阳: { pinyin: "xiangyang", initials: "xy" },
  宜昌: { pinyin: "yichang", initials: "yc" },
  遵义: { pinyin: "zunyi", initials: "zy" },
  淄博: { pinyin: "zibo", initials: "zb" },
  临沂: { pinyin: "linyi", initials: "ly" },
  衡阳: { pinyin: "hengyang", initials: "hy" },
  岳阳: { pinyin: "yueyang", initials: "yy" },
  常德: { pinyin: "changde", initials: "cd" },
  金华: { pinyin: "jinhua", initials: "jh" },
  绍兴: { pinyin: "shaoxing", initials: "sx" },
  扬州: { pinyin: "yangzhou", initials: "yz" },
  徐州: { pinyin: "xuzhou", initials: "xz" },
  南通: { pinyin: "nantong", initials: "nt" },
  盐城: { pinyin: "yancheng", initials: "yc" },
  泰州: { pinyin: "taizhou", initials: "tz" },
  新乡: { pinyin: "xinxiang", initials: "xx" },
  南阳: { pinyin: "nanyang", initials: "ny" },
  商丘: { pinyin: "shangqiu", initials: "sq" },
  运城: { pinyin: "yuncheng", initials: "yc" },
  宝鸡: { pinyin: "baoji", initials: "bj" },
  汉中: { pinyin: "hanzhong", initials: "hz" },
  咸阳: { pinyin: "xianyang", initials: "xy" },
  柳州: { pinyin: "liuzhou", initials: "lz" },
  桂林: { pinyin: "guilin", initials: "gl" },
  漳州: { pinyin: "zhangzhou", initials: "zz" },
  泉州: { pinyin: "quanzhou", initials: "qz" },
  保定: { pinyin: "baoding", initials: "bd" },
  唐山: { pinyin: "tangshan", initials: "ts" },
  邯郸: { pinyin: "handan", initials: "hd" },
  沧州: { pinyin: "cangzhou", initials: "cz" },
};

/* ==================== 基础兼容封装（SQLite + 城市/区县规范化） ==================== */

function nowIso() {
  return new Date().toISOString();
}

function addDaysIso(days = 30) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function normalizeCityName(raw) {
  return String(raw || "")
    .trim()
    .replace(/(?:市|地区|自治州|盟)$/u, "")
    .trim();
}

function normalizeProvinceName(raw) {
  return String(raw || "")
    .trim()
    .replace(/(?:省|市|壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区)$/u, "")
    .trim();
}

function extractHostname(url) {
  try {
    return new URL(String(url || "").trim()).hostname.toLowerCase();
  } catch (_) {
    return "";
  }
}

/**
 * 兼容 api.mjs 的 wrapped db ({ ready, exec, run, get, query }) 以及原生 node:sqlite / better-sqlite3 ({ exec, prepare })
 */
function adaptDb(db) {
  if (!db) {
    return {
      ready: false,
      exec: async () => {},
      run: async () => ({ changes: 0 }),
      get: async () => null,
      query: async () => [],
    };
  }
  if (db.ready === false) {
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

function normalizeCountyList(rawList) {
  const out = [];
  const seen = new Set();
  const list = Array.isArray(rawList)
    ? rawList
    : Array.isArray(rawList?.counties)
      ? rawList.counties
      : [];

  for (const item of list) {
    let name = "";
    let customStem = "";
    let pinyin = "";
    let initials = "";
    if (typeof item === "string") {
      name = item.trim();
    } else if (item && typeof item === "object") {
      name = String(item.name || item.county || item.label || "").trim();
      customStem = String(item.stem || "").trim();
      pinyin = String(item.pinyin || item.py || item.slug || "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
      initials = String(item.initials || "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
    }
    if (!name && customStem) name = customStem;
    if (!name) continue;
    const derivedStem = (customStem || name).replace(/(?:市|区|县|自治县|旗)$/u, "").trim();
    const stem = derivedStem.length >= 2 ? derivedStem : name;
    const key = stem || name;
    if (seen.has(key)) {
      const existing = out.find((x) => x.stem === key || x.name === name);
      if (existing) {
        if (pinyin && !existing.pinyin) existing.pinyin = pinyin;
        if (initials && !existing.initials) existing.initials = initials;
      }
      continue;
    }
    seen.add(key);
    out.push({
      name,
      stem,
      pinyin,
      initials,
    });
  }
  return out;
}

function collectKnownCountiesForCity(normCity, extraCounties = []) {
  const combined = [];
  if (Array.isArray(extraCounties)) combined.push(...extraCounties);

  const fb = CITY_COUNTIES_FALLBACK?.[normCity] || CITY_COUNTIES_FALLBACK?.[`${normCity}市`];
  if (fb) {
    if (Array.isArray(fb)) combined.push(...fb);
    else if (Array.isArray(fb.counties)) combined.push(...fb.counties);
  }

  if (EXPANDED_COUNTY_TO_CITY_MAP && typeof EXPANDED_COUNTY_TO_CITY_MAP === "object") {
    for (const [countyName, mappedCity] of Object.entries(EXPANDED_COUNTY_TO_CITY_MAP)) {
      if (normalizeCityName(mappedCity) === normCity) {
        combined.push(countyName);
      }
    }
  }
  return normalizeCountyList(combined);
}

/* ==================== 1. SQLite 持久化表初始化与 CRUD ==================== */

export async function ensureDiscoveryTables(db) {
  const conn = adaptDb(db);
  if (!conn.ready) return false;
  await conn.exec(`
    CREATE TABLE IF NOT EXISTS discovered_city_sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      city TEXT NOT NULL,
      domain TEXT NOT NULL,
      cms_type TEXT DEFAULT 'generic_cards',
      seed_url TEXT NOT NULL,
      site_name TEXT DEFAULT '',
      county_scope TEXT DEFAULT '',
      verified_local_ratio REAL DEFAULT 0,
      sample_count INTEGER DEFAULT 0,
      status TEXT DEFAULT 'active',
      discovered_by TEXT DEFAULT 'rule_probe',
      last_checked_at TEXT NOT NULL,
      ttl_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(city, seed_url)
    );
    CREATE INDEX IF NOT EXISTS idx_discovered_city_sources_city_status
      ON discovered_city_sources(city, status);
    CREATE TABLE IF NOT EXISTS city_counties_cache (
      city TEXT PRIMARY KEY,
      province TEXT DEFAULT '',
      counties_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );
  `);
  try {
    await ensureLinkHealthSchema(db);
  } catch (_) {}
  return true;
}

export async function getActiveDiscoveredSources(db, city) {
  const conn = adaptDb(db);
  const normCity = normalizeCityName(city);
  if (!conn.ready || !normCity) return [];
  const now = nowIso();
  try {
    const rows = await conn.query(
      `SELECT id, city, domain, cms_type, seed_url, site_name, county_scope,
              verified_local_ratio, sample_count, status, discovered_by,
              last_checked_at, ttl_at, created_at
       FROM discovered_city_sources
       WHERE city = ? AND status = 'active' AND ttl_at > ?
       ORDER BY verified_local_ratio DESC, sample_count DESC, id ASC`,
      [normCity, now]
    );
    return (Array.isArray(rows) ? rows : []).filter((r) => {
      const cms = String(r?.cms_type || "").trim().toLowerCase();
      if (cms === "ccoo" || cms === "xianlv") return false;
      if (getDisabledCrawlReason(r?.seed_url || r?.domain || "")) return false;
      return true;
    });
  } catch (_) {
    return [];
  }
}

export async function getAllCitySources(db, city) {
  const conn = adaptDb(db);
  const normCity = normalizeCityName(city);
  if (!conn.ready || !normCity) return [];
  try {
    const rows = await conn.query(
      `SELECT id, city, domain, cms_type, seed_url, site_name, county_scope,
              verified_local_ratio, sample_count, status, discovered_by,
              last_checked_at, ttl_at, created_at
       FROM discovered_city_sources
       WHERE city = ?
       ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, verified_local_ratio DESC, id ASC`,
      [normCity]
    );
    return Array.isArray(rows) ? rows : [];
  } catch (_) {
    return [];
  }
}

export async function upsertDiscoveredSource(db, rec = {}) {
  const conn = adaptDb(db);
  const normCity = normalizeCityName(rec.city);
  const seedUrl = String(rec.seed_url || "").trim();
  if (!conn.ready || !normCity || !seedUrl) return null;

  const domain = String(rec.domain || extractHostname(seedUrl)).toLowerCase();
  const cmsType = String(rec.cms_type || "generic_cards").trim() || "generic_cards";
  const siteName = String(rec.site_name || domain).trim().slice(0, 80);
  const countyScope = String(rec.county_scope || normCity).trim().slice(0, 40);
  const ratio = Number.isFinite(Number(rec.verified_local_ratio))
    ? Number(Number(rec.verified_local_ratio).toFixed(4))
    : 0;
  const sampleCount = Math.max(0, Math.round(Number(rec.sample_count || 0)));
  const status = String(rec.status || "active").trim();
  const discoveredBy = String(rec.discovered_by || "rule_probe").trim();
  const ts = nowIso();
  const lastCheckedAt = String(rec.last_checked_at || ts);
  const ttlAt = String(rec.ttl_at || addDaysIso(30));
  const createdAt = String(rec.created_at || ts);

  await conn.run(
    `INSERT INTO discovered_city_sources (
      city, domain, cms_type, seed_url, site_name, county_scope,
      verified_local_ratio, sample_count, status, discovered_by,
      last_checked_at, ttl_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(city, seed_url) DO UPDATE SET
      domain = excluded.domain,
      cms_type = excluded.cms_type,
      site_name = CASE WHEN excluded.site_name != '' THEN excluded.site_name ELSE discovered_city_sources.site_name END,
      county_scope = CASE WHEN excluded.county_scope != '' THEN excluded.county_scope ELSE discovered_city_sources.county_scope END,
      verified_local_ratio = excluded.verified_local_ratio,
      sample_count = excluded.sample_count,
      status = excluded.status,
      discovered_by = excluded.discovered_by,
      last_checked_at = excluded.last_checked_at,
      ttl_at = excluded.ttl_at`,
    [
      normCity,
      domain,
      cmsType,
      seedUrl,
      siteName,
      countyScope,
      ratio,
      sampleCount,
      status,
      discoveredBy,
      lastCheckedAt,
      ttlAt,
      createdAt,
    ]
  );

  return {
    city: normCity,
    domain,
    cms_type: cmsType,
    seed_url: seedUrl,
    site_name: siteName,
    county_scope: countyScope,
    verified_local_ratio: ratio,
    sample_count: sampleCount,
    status,
    discovered_by: discoveredBy,
    last_checked_at: lastCheckedAt,
    ttl_at: ttlAt,
  };
}

export async function getCachedCityCounties(db, city) {
  const conn = adaptDb(db);
  const normCity = normalizeCityName(city);
  if (!conn.ready || !normCity) return null;
  try {
    const row = await conn.get(
      `SELECT city, province, counties_json, updated_at FROM city_counties_cache WHERE city = ?`,
      [normCity]
    );
    if (!row) return null;
    let counties = [];
    try {
      const parsed = JSON.parse(row.counties_json || "[]");
      counties = normalizeCountyList(parsed);
    } catch (_) {}
    return {
      city: row.city,
      province: row.province || "",
      counties,
      updated_at: row.updated_at || "",
    };
  } catch (_) {
    return null;
  }
}

export async function saveCachedCityCounties(db, city, province = "", counties = []) {
  const conn = adaptDb(db);
  const normCity = normalizeCityName(city);
  if (!conn.ready || !normCity) return false;
  const cleanCounties = normalizeCountyList(counties).map((c) => ({
    name: c.name,
    stem: c.stem || c.name,
    pinyin: c.pinyin || "",
    initials: c.initials || "",
  }));
  const ts = nowIso();
  await conn.run(
    `INSERT INTO city_counties_cache (city, province, counties_json, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(city) DO UPDATE SET
       province = CASE WHEN excluded.province != '' THEN excluded.province ELSE city_counties_cache.province END,
       counties_json = excluded.counties_json,
       updated_at = excluded.updated_at`,
    [normCity, normalizeProvinceName(province), JSON.stringify(cleanCounties), ts]
  );
  return true;
}

/* ==================== 2. 防伪本地化质检门禁（卡片级严格属地核验） ==================== */

function isLoginWallOrBlockedHtml(html = "") {
  const s = String(html || "");
  if (!s.trim()) return true;
  if (s.length < 180) return true;
  const hasLoginWall =
    /(?:请先登录|登录后查看|扫码登录|立即登录查看|微信扫码登录|安全验证|人机验证|滑块验证|请输入验证码|wappass\.baidu\.com|访问受限|403\s*Forbidden)/i.test(
      s
    );
  const hasT3Brand = /(?:zhenai\.com|jiayuan\.com|baihe\.com|珍爱网红娘|世纪佳缘红娘)/i.test(s);
  return hasLoginWall || hasT3Brand;
}

export function evaluateLocalRatioGate({
  candidates = [],
  html = "",
  city = "",
  counties = [],
  province = "",
} = {}) {
  const normCity = normalizeCityName(city);
  const normProv = normalizeProvinceName(province || CITY_TO_PROVINCE_HINT[normCity] || "");
  const list = Array.isArray(candidates) ? candidates : [];

  // 抽样卡片为 0：检查登录墙 / 验证码 / T3 / 空页面，直接硬拒绝
  if (list.length === 0) {
    const blocked = isLoginWallOrBlockedHtml(html);
    return {
      passed: false,
      reason: "login_wall_or_empty",
      localRatio: 0,
      localMatchedCount: 0,
      geoTaggedCount: 0,
      sampleCount: 0,
      blocked_html: blocked,
    };
  }

  // 构建目标本地地名集合（目标市 + 目标下属区县全名与词干）
  const countyEntries = collectKnownCountiesForCity(normCity, counties);
  const localTokens = new Set();
  if (normCity) localTokens.add(normCity);
  for (const c of countyEntries) {
    if (c.name) localTokens.add(c.name);
    if (c.stem && c.stem.length >= 2) localTokens.add(c.stem);
  }
  const localTokenArr = [...localTokens];

  // 构建外部城市与外部省份词表（排除目标市、目标区县、目标省）
  const externalCities = ALL_PREFECTURE_CITIES.filter(
    (c) => c !== normCity && !localTokens.has(c)
  );
  const externalProvinces = ALL_PROVINCES.filter(
    (p) => p !== normProv && p !== normCity && !localTokens.has(p)
  );

  const containsAny = (text, tokens) => {
    if (!text) return false;
    for (const tk of tokens) {
      if (tk && text.includes(tk)) return true;
    }
    return false;
  };

  const hasExternalMegaDistrict = (text) => {
    if (!text) return false;
    for (const [dist, ownerCity] of EXTERNAL_MEGA_DISTRICTS.entries()) {
      if (ownerCity !== normCity && text.includes(dist)) return true;
    }
    return false;
  };

  let geoTaggedCount = 0;
  let localMatchedCount = 0;
  let externalMatchedCount = 0;

  for (const card of list) {
    if (!card || typeof card !== "object") continue;

    // 优先查卡片自身文本与区县字段（防止爬虫把页面 <title> 的目标城市默认写进 card.city 而掩盖外地卡片！）
    const primaryBody = [
      card.district,
      card.location,
      card.area,
      card.raw_text,
      card.raw_masked,
      card.self_intro,
      card.nickname,
      card.code_name,
    ]
      .filter(Boolean)
      .join(" ");

    const cardCityField = normalizeCityName(card.city || "");
    const cardHometownField = String(card.hometown || "").trim();

    const bodyHasLocal = containsAny(primaryBody, localTokenArr);
    const bodyHasExternal =
      containsAny(primaryBody, externalCities) ||
      containsAny(primaryBody, externalProvinces) ||
      hasExternalMegaDistrict(primaryBody);

    const cityFieldIsLocal = Boolean(cardCityField && localTokens.has(cardCityField));
    const cityFieldIsExternal = Boolean(
      cardCityField &&
        !localTokens.has(cardCityField) &&
        (containsAny(cardCityField, externalCities) || containsAny(cardCityField, externalProvinces))
    );

    const homeHasExternal =
      Boolean(cardHometownField) &&
      !containsAny(cardHometownField, localTokenArr) &&
      (containsAny(cardHometownField, externalCities) || containsAny(cardHometownField, externalProvinces));

    // 判定逻辑（严格防止伪本地化站浑水摸鱼）：
    // 1) 如果卡片显式 city 字段就是外地（如深圳/淄博/济南）→ 外地卡
    // 2) 如果正文/区县字段明确写着外地（如广东深圳/南山区/山东淄博），且正文/区县里完全没有本地词 → 外地卡（即使 parser 默认填了 city=绵阳）
    // 3) 如果正文/区县命中本地词，或无外地冲突且 city 字段命中本地词 → 本地卡
    // 4) 仅 hometown 是外地且没有本地词 → 外地卡
    if (cityFieldIsExternal && !bodyHasLocal) {
      geoTaggedCount++;
      externalMatchedCount++;
    } else if (bodyHasExternal && !bodyHasLocal) {
      geoTaggedCount++;
      externalMatchedCount++;
    } else if (bodyHasLocal || cityFieldIsLocal) {
      geoTaggedCount++;
      localMatchedCount++;
    } else if (homeHasExternal) {
      geoTaggedCount++;
      externalMatchedCount++;
    }
  }

  const localRatio =
    geoTaggedCount > 0 ? Number((localMatchedCount / geoTaggedCount).toFixed(4)) : 0;

  // 硬拒绝 1：可识别地理位置卡片 >= 3 且本地占比 < 60%（专门拦杀 7799520 等伪本地化站！）
  if (geoTaggedCount >= 3 && localMatchedCount / geoTaggedCount < LOCAL_RATIO_THRESHOLD) {
    return {
      passed: false,
      reason: "pseudo_local_below_threshold",
      localRatio,
      localMatchedCount,
      externalMatchedCount,
      geoTaggedCount,
      sampleCount: list.length,
    };
  }

  // 硬拒绝 2：虽然仅 1-2 张带地理标签的卡，但 100% 全部为外地卡
  if (geoTaggedCount > 0 && geoTaggedCount < 3 && localMatchedCount === 0) {
    return {
      passed: false,
      reason: "pseudo_local_below_threshold",
      localRatio: 0,
      localMatchedCount: 0,
      externalMatchedCount,
      geoTaggedCount,
      sampleCount: list.length,
    };
  }

  return {
    passed: true,
    reason: "passed",
    localRatio: geoTaggedCount > 0 ? localRatio : 0.7,
    localMatchedCount,
    externalMatchedCount,
    geoTaggedCount,
    sampleCount: list.length,
  };
}

/* ==================== 3. L3 城市冷启动自发现闭环 ==================== */

async function fetchHtmlForProbe(url, timeoutMs = 4000, fetchFn = null) {
  const doFetch = typeof fetchFn === "function" ? fetchFn : globalThis.fetch;
  const ms = Math.max(1200, Math.min(5000, Math.round(timeoutMs)));
  const s0 = Date.now();
  try {
    const res = await doFetch(url, {
      method: "GET",
      redirect: "follow",
      headers: {
        ...DEFAULT_HEADERS,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(ms),
    });
    const status = res.status;
    const finalUrl = res.url || url;
    if (!res.ok) {
      return { ok: false, status, finalUrl, html: "", durationMs: Date.now() - s0, error: `http_${status}` };
    }
    const ct = String(res.headers?.get?.("content-type") || "").toLowerCase();
    const buf = new Uint8Array(await res.arrayBuffer());
    const sliced = buf.byteLength > MAX_PROBE_BYTES ? buf.subarray(0, MAX_PROBE_BYTES) : buf;
    let html = "";
    const looksGbk = /gbk|gb2312|gb18030/i.test(ct);
    if (looksGbk) {
      try {
        html = new TextDecoder("gb18030", { fatal: false }).decode(sliced);
      } catch (_) {
        html = new TextDecoder("utf-8", { fatal: false }).decode(sliced);
      }
    } else {
      html = new TextDecoder("utf-8", { fatal: false }).decode(sliced);
      if (/charset\s*=\s*["']?\s*(?:gbk|gb2312|gb18030)/i.test(html.slice(0, 2000))) {
        try {
          html = new TextDecoder("gb18030", { fatal: false }).decode(sliced);
        } catch (_) {}
      }
    }
    return { ok: true, status, finalUrl, html, durationMs: Date.now() - s0 };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      finalUrl: url,
      html: "",
      durationMs: Date.now() - s0,
      error: String(err?.message || err).slice(0, 80),
    };
  }
}

function extractPageTitle(html = "") {
  const m = String(html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!m) return "";
  return m[1]
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 50);
}

function isCandidateSourceBlocked(url, rejectedDomainsSet, forceRefresh = false) {
  if (!url || !isSafePublicUrl(url)) return true;
  if (getDisabledCrawlReason(url)) return true;
  if (typeof isBlockedPseudoLocalDomain === "function" && isBlockedPseudoLocalDomain(url)) {
    return true;
  }
  const host = extractHostname(url);
  for (const dom of Array.isArray(PSEUDO_LOCAL_BLOCKED_DOMAINS) ? PSEUDO_LOCAL_BLOCKED_DOMAINS : []) {
    if (host === dom || host.endsWith(`.${dom}`)) return true;
  }
  if (classifySearchResultDomain(url).tier === "C") return true;
  if (!forceRefresh && rejectedDomainsSet.has(host)) return true;
  return false;
}

async function runWithConcurrency(items, concurrency, workerFn) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const workers = Array.from({ length: limit }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await workerFn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

function extractCandidatesArray(res) {
  if (Array.isArray(res)) return res;
  if (Array.isArray(res?.candidates)) return res.candidates;
  return [];
}

function extractAiTextAndTokens(aiResult) {
  if (!aiResult) {
    return {
      ok: false,
      text: "",
      tokens: 0,
      model: "",
      requested_model: "",
      attempted_models: [],
      fallback_used: false,
      fallback_reason: "",
      strict_locked: false,
      error: "empty_ai_response",
    };
  }
  if (typeof aiResult === "string") {
    const ok = Boolean(aiResult.trim());
    return {
      ok,
      text: aiResult,
      tokens: 0,
      model: "",
      requested_model: "",
      attempted_models: [],
      fallback_used: false,
      fallback_reason: "",
      strict_locked: false,
      error: ok ? "" : "empty_ai_text",
    };
  }
  const rawModel = String(aiResult.model || "").trim();
  const requestedModel = String(aiResult.requested_model || "").trim();
  const attemptedModels = Array.isArray(aiResult.attempted_models)
    ? aiResult.attempted_models.map((m) => String(m || "").trim()).filter(Boolean)
    : [];
  const fallbackUsed = Boolean(aiResult.fallback_used);
  const fallbackReason = String(aiResult.fallback_reason || "").trim();
  const strictLocked = Boolean(aiResult.strict_locked);
  const errText = String(aiResult.error || "").trim();
  if (aiResult.ok === false) {
    return {
      ok: false,
      text: "",
      tokens: 0,
      model: "",
      requested_model: requestedModel || rawModel,
      attempted_models: attemptedModels,
      fallback_used: fallbackUsed,
      fallback_reason: fallbackReason,
      strict_locked: strictLocked,
      error: errText || "ai_call_failed",
    };
  }
  const text =
    typeof aiResult.text === "string"
      ? aiResult.text
      : typeof aiResult.content === "string"
        ? aiResult.content
        : typeof aiResult.output_text === "string"
          ? aiResult.output_text
          : "";
  const usage = aiResult.usage || {};
  const tokens =
    Number(aiResult.ai_tokens || 0) ||
    Number(aiResult.tokens || 0) ||
    Number(usage.total_tokens || 0) ||
    (Number(usage.input_tokens ?? usage.prompt_tokens ?? 0) +
      Number(usage.output_tokens ?? usage.completion_tokens ?? 0));
  const ok = Boolean(text.trim());
  return {
    ok,
    text,
    tokens: Number.isFinite(tokens) ? tokens : 0,
    model: ok ? rawModel : "",
    requested_model: requestedModel || (!ok ? rawModel : ""),
    attempted_models: attemptedModels,
    fallback_used: fallbackUsed,
    fallback_reason: fallbackReason,
    strict_locked: strictLocked,
    error: ok ? "" : errText || "empty_ai_text",
  };
}

function isLikelyLocalSourceSearchResult(item) {
  const url = String(item?.url || "").toLowerCase();
  const host = extractHostname(url);
  if (!host) return false;
  if (getDisabledCrawlReason(url)) return false;
  // 排除纯综合资讯站与已停采域（它们属于 L2 摘要或禁采源，不属于 L3 本地 CMS 源目录）
  if (
    /(?:163\.com|sohu\.com|qq\.com|sina\.com\.cn|ifeng\.com|baidu\.com|toutiao\.com|zhihu\.com|weibo\.com|weibo\.cn|douban\.com|bilibili\.com|wikipedia\.org|ccoo\.cn|pccoo\.cn|junlian\.me|xianlv\.net|10100\.com)/i.test(
      host
    )
  ) {
    return false;
  }
  const blob = `${url} ${item?.title || ""} ${item?.snippet || ""}`;
  return /(?:marrylist|forum-|thread-|相亲网|相亲交友|征婚网|婚恋网|本地论坛|在线相亲|交友征婚)/i.test(
    blob
  );
}

export async function runCityColdStartDiscovery({
  db = null,
  city = "",
  province = "",
  cityPinyin = "",
  cityInitials = "",
  knownCounties = [],
  aiCountiesOverride = [],
  aiSeedUrlsOverride = [],
  aiChatFn = null,
  useAi = false,
  env = {},
  requestSearchConfig = null,
  forceRefresh = false,
  deadlineMs = null,
  fetchFn = null,
} = {}) {
  const startedAt = Date.now();
  const hardDeadline = Math.min(
    startedAt + MAX_COLD_START_BUDGET_MS,
    deadlineMs ? Number(deadlineMs) : startedAt + MAX_COLD_START_BUDGET_MS
  );
  const remainingMs = () => Math.max(0, hardDeadline - Date.now());

  const normCity = normalizeCityName(city);
  const fbMeta = CITY_COUNTIES_FALLBACK?.[normCity] || CITY_COUNTIES_FALLBACK?.[`${normCity}市`] || null;
  const normProvince = normalizeProvinceName(
    province || fbMeta?.province || CITY_TO_PROVINCE_HINT[normCity] || ""
  );
  const searchProvider = getSearchProviderStatus(env, requestSearchConfig);

  if (!normCity) {
    return {
      ok: false,
      error: "missing_city",
      cache_hit: false,
      ai_used: false,
      ai_tokens: 0,
      ai_model: "",
      ai_requested_model: "",
      ai_attempted_models: [],
      ai_fallback_used: false,
      ai_fallback_reason: "",
      strict_locked: false,
      ai_error: "",
      search_provider: searchProvider,
      counties: [],
      sources: [],
      discovered_sources: [],
      rejected_sources: [],
      probe_diagnostics: [],
      elapsed_ms: Date.now() - startedAt,
    };
  }

  await ensureDiscoveryTables(db);

  // Step 0: 查询 SQLite 30 天有效缓存，命中直接 0-Token 秒返（若前端传入 AI override 则继续落库并探针验真）
  const existingActive = await getActiveDiscoveredSources(db, normCity);
  const existingAll = await getAllCitySources(db, normCity);
  const existingRejected = existingAll.filter(
    (r) => r.status === "rejected_pseudo_local" || r.status === "rejected_detail_unreachable"
  );
  const rejectedDomainsSet = new Set(existingRejected.map((r) => String(r.domain || "").toLowerCase()));

  const overrideCounties = normalizeCountyList(aiCountiesOverride);
  const rawOverrideSeeds = Array.isArray(aiSeedUrlsOverride)
    ? aiSeedUrlsOverride.map((u) => String(u || "").trim()).filter(Boolean)
    : [];
  const hasFrontendOverride = overrideCounties.length > 0 || rawOverrideSeeds.length > 0;

  const cachedCountyRec = await getCachedCityCounties(db, normCity);
  let counties = collectKnownCountiesForCity(normCity, [
    ...overrideCounties,
    ...(cachedCountyRec?.counties || []),
    ...(Array.isArray(knownCounties) ? knownCounties : []),
  ]);

  if (!forceRefresh && !hasFrontendOverride && existingActive.length > 0) {
    return {
      ok: true,
      cache_hit: true,
      ai_used: false,
      ai_tokens: 0,
      ai_model: "",
      ai_requested_model: "",
      ai_attempted_models: [],
      ai_fallback_used: false,
      ai_fallback_reason: "",
      strict_locked: false,
      ai_error: "",
      search_provider: searchProvider,
      counties,
      sources: existingActive,
      discovered_sources: existingActive,
      rejected_sources: existingRejected,
      probe_diagnostics: [
        {
          step: "sqlite_cache",
          hit: true,
          active_count: existingActive.length,
          rejected_count: existingRejected.length,
        },
      ],
      elapsed_ms: Date.now() - startedAt,
    };
  }

  const probeDiagnostics = [];
  let aiUsed = false;
  let aiTokens = 0;
  let aiModel = "";
  let aiRequestedModel = "";
  let aiAttemptedModels = [];
  let aiFallbackUsed = false;
  let strictLocked = false;
  let aiError = "";
  let aiFallbackReason = "";
  let aiCandidateUrls = [];
  let aiExtraQueries = [];

  // Step A: 优先接纳前端 SSO 预计算覆盖结果（依然严格通过 isBlockedPseudoLocalDomain & >=60% 属地硬门禁！）
  if (hasFrontendOverride) {
    aiUsed = true;
    aiModel = "frontend_sso_override";
    if (overrideCounties.length > 0) {
      await saveCachedCityCounties(db, normCity, normProvince, counties);
    }
    let blockedOverrideSeedCount = 0;
    for (const u of rawOverrideSeeds.slice(0, 6)) {
      if (isCandidateSourceBlocked(u, rejectedDomainsSet, forceRefresh)) {
        blockedOverrideSeedCount++;
        continue;
      }
      if (!aiCandidateUrls.includes(u)) aiCandidateUrls.push(u);
    }
    probeDiagnostics.push({
      step: "frontend_ai_override",
      ok: true,
      counties_override_count: overrideCounties.length,
      seed_urls_accepted: aiCandidateUrls.length,
      seed_urls_blocked: blockedOverrideSeedCount,
    });
  } else if (useAi) {
    // 后端直调 LLM 区县拆解 + 寻源查询（留足 9500ms 超时预算，绝不静默掩盖失败）
    if (typeof aiChatFn !== "function") {
      aiUsed = false;
      aiFallbackReason = "no_ai_channel";
      aiError = "未提供可用的 AI 调用通道";
      probeDiagnostics.push({
        step: "ai_county_plan",
        ok: false,
        reason: aiFallbackReason,
        note: aiError,
      });
    } else if (remainingMs() <= 5000) {
      aiUsed = false;
      aiFallbackReason = "deadline_budget_tight";
      aiError = "剩余执行预算不足，跳过 AI 区县拆解";
      probeDiagnostics.push({
        step: "ai_county_plan",
        ok: false,
        reason: aiFallbackReason,
        note: aiError,
      });
    } else {
      const aiTimeoutMs = Math.min(9500, Math.max(2500, remainingMs() - 4000));
      try {
        const prompt = [
          `你正在为中国地级市「${normProvince ? `${normProvince}·` : ""}${normCity}」执行本地相亲征婚源冷启动探测。`,
          `请严格输出合法 JSON 对象，不要附加解释：`,
          `{"counties":[{"name":"区县中文名(含区/县/市)","pinyin":"纯小写无空格拼音","initials":"拼音首字母"}],"queries":["最多4条用于搜索该城本地快觅相亲网/Discuz论坛相亲板块的查询词"],"candidate_urls":["最多4个可能存在的公开本地相亲/论坛URL，不确定可留空数组"]}`,
        ].join("\n");

        const aiRes = await aiChatFn({
          system: "你是寻缘雷达L3城市本地源冷启动规划器，严格输出紧凑合法JSON，严禁输出商业婚恋站(珍爱/佳缘/百合/7799520)。",
          prompt,
          maxTokens: 1200,
          timeoutMs: aiTimeoutMs,
          fast: true,
        });
        const parsedAi = extractAiTextAndTokens(aiRes);
        aiTokens += parsedAi.tokens;
        aiRequestedModel = parsedAi.requested_model || "";
        aiAttemptedModels = parsedAi.attempted_models || [];
        aiFallbackUsed = Boolean(parsedAi.fallback_used);
        strictLocked = Boolean(parsedAi.strict_locked);
        if (parsedAi.ok) {
          aiModel = parsedAi.model || "";
          if (parsedAi.fallback_reason) aiFallbackReason = parsedAi.fallback_reason;
          const obj = extractJsonFromText(parsedAi.text);
          if (obj && typeof obj === "object") {
            aiUsed = true;
            if (Array.isArray(obj.counties) && obj.counties.length > 0) {
              counties = normalizeCountyList([...obj.counties, ...counties]);
              await saveCachedCityCounties(db, normCity, normProvince, counties);
            }
            if (Array.isArray(obj.queries)) {
              aiExtraQueries = obj.queries
                .map((q) => String(q || "").trim())
                .filter((q) => q && !/zhenai|jiayuan|baihe|7799520|ccoo|junlian\.me|xianlv/i.test(q))
                .slice(0, 4);
            }
            if (Array.isArray(obj.candidate_urls)) {
              aiCandidateUrls = obj.candidate_urls
                .map((u) => String(u || "").trim())
                .filter((u) => !isCandidateSourceBlocked(u, rejectedDomainsSet, forceRefresh))
                .slice(0, 4);
            }
            probeDiagnostics.push({
              step: "ai_county_plan",
              ok: true,
              ai_model: aiModel,
              counties_count: counties.length,
              ai_queries_count: aiExtraQueries.length,
              ai_urls_count: aiCandidateUrls.length,
              ai_tokens: parsedAi.tokens,
            });
          } else {
            aiUsed = false;
            aiFallbackReason = "invalid_json";
            aiError = "AI 区县拆解返回非合法 JSON";
            probeDiagnostics.push({
              step: "ai_county_plan",
              ok: false,
              reason: aiFallbackReason,
              note: aiError,
            });
          }
        } else {
          aiUsed = false;
          aiModel = "";
          aiFallbackReason = parsedAi.fallback_reason || "ai_call_failed";
          aiError = parsedAi.error || "AI 区县拆解调用失败";
          probeDiagnostics.push({
            step: "ai_county_plan",
            ok: false,
            reason: aiFallbackReason,
            ai_requested_model: aiRequestedModel,
            ai_attempted_models: aiAttemptedModels,
            note: aiError,
          });
        }
      } catch (err) {
        const msg = String(err?.message || err || "ai_exception").slice(0, 120);
        aiUsed = false;
        aiModel = "";
        aiFallbackReason = /timeout|abort/i.test(msg) ? "ai_timeout" : "ai_exception";
        aiError = msg;
        probeDiagnostics.push({
          step: "ai_county_plan",
          ok: false,
          reason: aiFallbackReason,
          note: aiError,
        });
      }
    }
  } else if (counties.length > 0 && !cachedCountyRec) {
    try {
      await saveCachedCityCounties(db, normCity, normProvince, counties);
    } catch (_) {}
  }

  // Step B: 双路候选源收集（高优先级已验真种子 + 确定性零 Key 县域/仙侣探针 + 开放域搜索）
  const candidateTargets = [];
  const seenTargetUrl = new Set();

  const pushTarget = (target) => {
    const rawUrl = String(target?.seed_url || "").trim();
    const rawCms = String(target?.cms_type || "").trim().toLowerCase();
    if (rawCms === "ccoo" || isDisabledCcooDomain(rawUrl)) {
      probeDiagnostics.push({
        step: "probe_skipped_disabled",
        url: rawUrl,
        cms_type: rawCms || "ccoo",
        skipped_reason: "ccoo_waf_403_disabled",
      });
      return;
    }
    if (rawCms === "xianlv" || isDisabledXianlvDomain(rawUrl)) {
      probeDiagnostics.push({
        step: "probe_skipped_disabled",
        url: rawUrl,
        cms_type: "xianlv",
        skipped_reason: "xianlv_login_wall_disabled",
      });
      return;
    }
    if (!rawUrl || isCandidateSourceBlocked(rawUrl, rejectedDomainsSet, forceRefresh)) return;
    const key = rawUrl.replace(/\/+$/, "").toLowerCase();
    if (seenTargetUrl.has(key)) return;
    seenTargetUrl.add(key);
    candidateTargets.push({
      seed_url: rawUrl,
      cms_type: target.cms_type || "",
      site_name: target.site_name || "",
      county_scope: target.county_scope || normCity,
      discovered_by: target.discovered_by || "rule_probe",
      priority: Number(target.priority || 50),
    });
  };

  // B1) 已验真种子表 VERIFIED_LOCAL_CMS_SEEDS[normCity]
  // V5.5.1 Edge 配额优化：已验真种子直接零请求落库激活（不消耗生产 Edge 单次 8 次出站 fetch 配额），把配额留给县域自动发现！
  const verifiedSeeds =
    VERIFIED_LOCAL_CMS_SEEDS?.[normCity] || VERIFIED_LOCAL_CMS_SEEDS?.[`${normCity}市`] || [];
  const verifiedScopes = new Set();
  const newlyDiscovered = [];
  const newlyRejected = [];

  for (const s of Array.isArray(verifiedSeeds) ? verifiedSeeds : []) {
    if (s.county_scope) verifiedScopes.add(normalizeCityName(s.county_scope));
    const seedUrl = String(s?.seed_url || "").trim();
    const seedCms = String(s?.cms_type || "").trim().toLowerCase();
    const seedDisabledReason =
      seedCms === "ccoo"
        ? "ccoo_waf_403_disabled"
        : seedCms === "xianlv"
          ? "xianlv_login_wall_disabled"
          : getDisabledCrawlReason(seedUrl);
    if (seedDisabledReason) {
      probeDiagnostics.push({
        step: "verified_seed_skipped_disabled",
        url: seedUrl,
        cms_type: seedCms || "disabled",
        skipped_reason: seedDisabledReason,
      });
      continue;
    }
    if (!seedUrl || !isSafePublicUrl(seedUrl) || isBlockedPseudoLocalDomain(seedUrl)) continue;
    const saved = await upsertDiscoveredSource(db, {
      city: normCity,
      domain: extractHostname(seedUrl),
      cms_type: s.cms_type || "generic_cards",
      seed_url: seedUrl,
      site_name: s.site_name || `${normCity}本地相亲源`,
      county_scope: s.county_scope || normCity,
      verified_local_ratio: 1,
      sample_count: 25,
      status: "active",
      discovered_by: "verified_seed",
    });
    if (saved) newlyDiscovered.push(saved);
    seenTargetUrl.add(seedUrl.toLowerCase());
    probeDiagnostics.push({
      step: "verified_seed_activated",
      url: seedUrl,
      cms_type: s.cms_type || "generic_cards",
      status: "active",
      local_ratio: 1,
      duration_ms: 0,
    });
  }

  // V5.18.0：停用 B2（deterministic_ccoo_probe）与 B3（deterministic_xianlv_probe）确定性探针，避免浪费冷启动时间预算
  probeDiagnostics.push(
    {
      step: "deterministic_probe_disabled",
      probe_type: "ccoo",
      skipped_reason: "ccoo_waf_403_disabled",
    },
    {
      step: "deterministic_probe_disabled",
      probe_type: "xianlv",
      skipped_reason: "xianlv_login_wall_disabled",
    }
  );

  // B4) AI 推荐候选 URL（含前端 SSO 覆盖 URL，统一经 isCandidateSourceBlocked 与 >=60% 属地硬门禁验真）
  for (const u of aiCandidateUrls) {
    pushTarget({
      seed_url: u,
      cms_type: "",
      site_name: "",
      county_scope: normCity,
      discovered_by: hasFrontendOverride ? "frontend_ai_override_url" : "ai_suggested_url",
      priority: hasFrontendOverride ? 12 : 20,
    });
  }

  // B5) 开放域搜索寻找本地快觅/Discuz/CCOO 站点（仅当配置了 Search API 或确定性探针不足 3 个时触发，严控总出站请求 <= 7）
  const searchQueries = aiExtraQueries.length
    ? aiExtraQueries.slice(0, 1)
    : [`${normCity} 相亲网 marryList OR 交友征婚`];

  // V5.19.0：统一统计本次冷启动全流程真实出站 fetch 次数，严格保护 oc-site 单次请求 <= 7 次（硬上限 8 次）
  const rawFetchFn = typeof fetchFn === "function" ? fetchFn : globalThis.fetch;
  const MAX_TOTAL_COLD_START_FETCHES = 7;
  let totalOutboundFetches = 0;
  const searchCountedFetchFn = async (...args) => {
    totalOutboundFetches++;
    return rawFetchFn(...args);
  };

  let edgeFetchBudget = 6;
  if (remainingMs() > 6500 && (searchProvider.configured || candidateTargets.length < 3)) {
    const searchDeadline = Math.min(hardDeadline - 5500, Date.now() + 3500);
    if (searchDeadline - Date.now() > 1500) {
      edgeFetchBudget = Math.max(2, edgeFetchBudget - (searchProvider.configured ? 1 : 2));
      const searchRes = await executeOpenSearch({
        queries: searchQueries,
        env,
        requestSearchConfig,
        maxPerQuery: 8,
        deadlineMs: searchDeadline,
        timeoutMs: 3200,
        fetchFn: searchCountedFetchFn,
      });
      let searchAdded = 0;
      for (const it of searchRes.by_tier?.A || []) {
        if (isLikelyLocalSourceSearchResult(it)) {
          pushTarget({
            seed_url: it.url,
            cms_type: "",
            site_name: (it.title || "").slice(0, 32),
            county_scope: normCity,
            discovered_by: `open_search_${it.engine || "web"}`,
            priority: 30,
          });
          searchAdded++;
          if (searchAdded >= 3) break;
        }
      }
      probeDiagnostics.push({
        step: "open_search_discovery",
        provider: searchRes.provider_status?.provider || "fallback",
        used_fallback: searchRes.used_fallback,
        tier_a_total: searchRes.by_tier?.A?.length || 0,
        candidate_urls_added: searchAdded,
        elapsed_ms: searchRes.elapsed_ms,
      });
    }
  }

  // 按优先级排序，严格控制在 Edge 单次出站配额内（最多探测 edgeFetchBudget 个候选 URL）
  candidateTargets.sort((a, b) => a.priority - b.priority);
  const probeQueue = candidateTargets.slice(0, Math.min(5, edgeFetchBudget));
  const countyNamesForParsers = counties.map((c) => c.name);

  // V5.19.0：Step C 单次运行内复用同 URL 列表页 GET 缓存（避免指纹识别 + 爬虫对同一列表页发 2 次出站请求，省下配额做详情页抽检！）
  const inRunGetCache = new Map();
  const makeReplayResponse = (entry) => ({
    ok: entry.status >= 200 && entry.status < 300,
    status: entry.status,
    url: entry.url,
    headers: {
      get: (k) => (String(k || "").toLowerCase() === "content-type" ? entry.contentType : null),
    },
    body: null,
    async arrayBuffer() {
      return entry.bytes.buffer.slice(
        entry.bytes.byteOffset,
        entry.bytes.byteOffset + entry.bytes.byteLength
      );
    },
    async text() {
      return new TextDecoder("utf-8", { fatal: false }).decode(entry.bytes);
    },
  });

  const countedFetchFn = async (urlArg, opts = {}) => {
    const key = String(urlArg || "").trim();
    const isFollow = !opts?.redirect || opts.redirect === "follow";
    if (isFollow && inRunGetCache.has(key)) {
      return makeReplayResponse(inRunGetCache.get(key));
    }
    totalOutboundFetches++;
    const res = await rawFetchFn(urlArg, opts);
    if (isFollow && res?.ok) {
      try {
        const ab = await res.arrayBuffer();
        const u8 = new Uint8Array(ab);
        const sliced = u8.byteLength > MAX_PROBE_BYTES ? u8.subarray(0, MAX_PROBE_BYTES) : u8;
        const entry = {
          status: res.status,
          url: res.url || key,
          contentType: String(res.headers?.get?.("content-type") || "text/html; charset=utf-8"),
          bytes: sliced,
        };
        inRunGetCache.set(key, entry);
        if (entry.url && entry.url !== key) inRunGetCache.set(entry.url, entry);
        return makeReplayResponse(entry);
      } catch (_) {
        return res;
      }
    }
    return res;
  };

  const detailCountedFetchFn = async (urlArg, opts = {}) => {
    totalOutboundFetches++;
    return rawFetchFn(urlArg, opts);
  };

  const pickSampleDetailUrl = (candList, listPageUrl) => {
    const normList = String(listPageUrl || "").trim().replace(/\/+$/, "").toLowerCase();
    for (const c of Array.isArray(candList) ? candList : []) {
      if (!c || typeof c !== "object") continue;
      const raw = String(c.source_url || c.detail_href || "").trim();
      if (!raw) continue;
      let resolved = raw;
      try {
        resolved = new URL(raw, listPageUrl).href;
      } catch (_) {}
      const normResolved = resolved.replace(/\/+$/, "").toLowerCase();
      if (normResolved && normResolved !== normList) {
        return resolved;
      }
    }
    return "";
  };

  // Step C: CMS 指纹探针 + 抽样解析 + >=60% 防伪本地化门禁 + 样本详情页可达性门禁 + 持久化（并发 <= 3，单超时 <= 4200ms）
  await runWithConcurrency(probeQueue, 3, async (target) => {
    if (remainingMs() < 1600) {
      probeDiagnostics.push({
        step: "probe_skipped_budget",
        url: target.seed_url,
        reason: "deadline_guard",
      });
      return;
    }

    const singleTimeout = Math.min(
      target.discovered_by === "deterministic_ccoo_probe" ? 3500 : 4500,
      Math.max(1500, remainingMs() - 350)
    );
    const p0 = Date.now();
    let cmsType = target.cms_type;
    let resolvedSeedUrl = target.seed_url;
    let siteName = target.site_name;
    let sampleHtml = "";
    let candidates = [];
    let probeErr = "";

    try {
      // V5.18.0：遇到已停用的 ccoo/junlian.me 或 xianlv.net 直接跳过并记录原因，不消耗出站预算
      if (cmsType === "xianlv" || isDisabledXianlvDomain(resolvedSeedUrl)) {
        probeDiagnostics.push({
          step: "probe_skipped_disabled",
          url: resolvedSeedUrl,
          cms_type: "xianlv",
          skipped_reason: "xianlv_login_wall_disabled",
          duration_ms: Date.now() - p0,
        });
        return;
      }
      if (cmsType === "ccoo" || isDisabledCcooDomain(resolvedSeedUrl)) {
        probeDiagnostics.push({
          step: "probe_skipped_disabled",
          url: resolvedSeedUrl,
          cms_type: "ccoo",
          skipped_reason: "ccoo_waf_403_disabled",
          duration_ms: Date.now() - p0,
        });
        return;
      }
      {
        // 对未知 CMS 类型，先温和 GET 识别指纹
        if (!cmsType) {
          const fetched = await fetchHtmlForProbe(resolvedSeedUrl, Math.min(3800, singleTimeout), countedFetchFn);
          if (!fetched.ok) {
            probeDiagnostics.push({
              step: "probe_fetch_failed",
              url: resolvedSeedUrl,
              status: fetched.status,
              error: fetched.error,
              duration_ms: Date.now() - p0,
            });
            return;
          }
          sampleHtml = fetched.html;
          resolvedSeedUrl = fetched.finalUrl || resolvedSeedUrl;
          const postFetchDisabled = getDisabledCrawlReason(resolvedSeedUrl);
          if (postFetchDisabled) {
            probeDiagnostics.push({
              step: "probe_skipped_disabled",
              url: resolvedSeedUrl,
              cms_type: postFetchDisabled.startsWith("ccoo") ? "ccoo" : "xianlv",
              skipped_reason: postFetchDisabled,
              duration_ms: Date.now() - p0,
            });
            return;
          }
          if (!siteName) siteName = extractPageTitle(sampleHtml);
          if (isLoginWallOrBlockedHtml(sampleHtml)) {
            probeDiagnostics.push({
              step: "probe_login_wall",
              url: resolvedSeedUrl,
              duration_ms: Date.now() - p0,
            });
            return;
          }
          const fp = detectCmsType(sampleHtml, resolvedSeedUrl);
          cmsType = fp?.cms_type && fp.cms_type !== "unknown" ? fp.cms_type : "generic_cards";
          if (cmsType === "ccoo") {
            probeDiagnostics.push({
              step: "probe_skipped_disabled",
              url: resolvedSeedUrl,
              cms_type: "ccoo",
              skipped_reason: "ccoo_waf_403_disabled",
              duration_ms: Date.now() - p0,
            });
            return;
          }
          if (fp?.listUrl && isSafePublicUrl(fp.listUrl)) {
            resolvedSeedUrl = fp.listUrl;
          }
        }

        // 按 CMS 类型调度抽样解析（快采抽样，不抓大量详情页）
        if (cmsType === "kuaimi") {
          const r = await crawlKuaimiSite({
            seedUrl: resolvedSeedUrl,
            city: normCity,
            cityCounties: countyNamesForParsers,
            siteName,
            pageNo: 1,
            maxPages: 1,
            fetchDetails: false,
            maxDetails: 0,
            fetchFn: countedFetchFn,
            timeoutMs: singleTimeout,
          });
          candidates = extractCandidatesArray(r);
          if (r?.html) sampleHtml = r.html;
        } else if (cmsType === "discuz") {
          const r = await crawlDiscuzForum({
            seedUrl: resolvedSeedUrl,
            city: normCity,
            cityCounties: countyNamesForParsers,
            siteName,
            pageNo: 1,
            maxThreads: 1,
            fetchFn: countedFetchFn,
            timeoutMs: singleTimeout,
          });
          candidates = extractCandidatesArray(r);
          if (r?.html) sampleHtml = r.html;
        } else if (cmsType === "ccoo") {
          probeDiagnostics.push({
            step: "probe_skipped_disabled",
            url: resolvedSeedUrl,
            cms_type: "ccoo",
            skipped_reason: "ccoo_waf_403_disabled",
            duration_ms: Date.now() - p0,
          });
          return;
        } else if (cmsType === "zeai") {
          const r = await crawlZeaiHomepage({
            seedUrl: resolvedSeedUrl,
            city: normCity,
            cityCounties: countyNamesForParsers,
            siteName,
            fetchFn: countedFetchFn,
            timeoutMs: singleTimeout,
          });
          candidates = extractCandidatesArray(r);
          if (r?.html) sampleHtml = r.html;
        } else {
          const r = await crawlGenericCardPage({
            seedUrl: resolvedSeedUrl,
            city: normCity,
            cityCounties: countyNamesForParsers,
            siteName,
            fetchFn: countedFetchFn,
            timeoutMs: singleTimeout,
          });
          candidates = extractCandidatesArray(r);
          if (r?.html) sampleHtml = r.html;
        }
      }

      // 执行卡片级 >=60% 防伪本地化质检门禁
      const gate = evaluateLocalRatioGate({
        candidates,
        html: sampleHtml,
        city: normCity,
        counties,
        province: normProvince,
      });

      const domain = extractHostname(resolvedSeedUrl);

      if (gate.passed) {
        // V5.19.0：样本详情页可达性硬门禁（先 0 成本静态规则，再在剩余配额允许时抽检 1 条独立详情 URL）
        const sampleDetailUrl = pickSampleDetailUrl(candidates, resolvedSeedUrl);
        let detailRejected = false;
        let detailRejectReason = "";
        let detailHttpStatus = 0;
        let detailProbeStatus = "skipped_same_as_list";

        if (sampleDetailUrl) {
          const staticDetail = staticCheckSourceUrl(sampleDetailUrl);
          if (!staticDetail.ok) {
            detailRejected = true;
            detailRejectReason = staticDetail.reason;
            detailProbeStatus = "static_dead";
          } else {
            const leftForDetail = Math.max(0, MAX_TOTAL_COLD_START_FETCHES - totalOutboundFetches);
            if (leftForDetail > 0 && remainingMs() > 1400) {
              const detailRes = await probeUrlReachability(sampleDetailUrl, {
                db,
                fetchFn: detailCountedFetchFn,
                timeoutMs: Math.min(3500, Math.max(1200, remainingMs() - 400)),
                maxFetches: Math.min(2, leftForDetail),
              });
              detailHttpStatus = Number(detailRes.http_status || 0);
              detailProbeStatus = detailRes.status;
              if (detailRes.status === "dead") {
                detailRejected = true;
                detailRejectReason = detailRes.reason || "detail_unreachable";
              }
            } else {
              detailProbeStatus = "skipped_budget";
            }
          }
        }

        if (detailRejected) {
          // 样本详情页 403/登录墙/软404/假锚点/踢回首页：拒绝新站点入库并拉黑记录到 rejected_sources！
          const savedRejDetail = await upsertDiscoveredSource(db, {
            city: normCity,
            domain,
            cms_type: cmsType || "generic_cards",
            seed_url: resolvedSeedUrl,
            site_name: siteName || domain,
            county_scope: target.county_scope || normCity,
            verified_local_ratio: gate.localRatio,
            sample_count: gate.sampleCount,
            status: "rejected_detail_unreachable",
            discovered_by: target.discovered_by,
            ttl_at: addDaysIso(30),
          });
          newlyRejected.push({
            ...(savedRejDetail || {
              city: normCity,
              domain,
              cms_type: cmsType || "generic_cards",
              seed_url: resolvedSeedUrl,
              site_name: siteName || domain,
              status: "rejected_detail_unreachable",
              verified_local_ratio: gate.localRatio,
              sample_count: gate.sampleCount,
            }),
            reject_reason: detailRejectReason,
            sample_detail_url: sampleDetailUrl,
            detail_http_status: detailHttpStatus,
          });
          probeDiagnostics.push({
            step: "probe_rejected_detail_unreachable",
            url: resolvedSeedUrl,
            sample_detail_url: sampleDetailUrl,
            cms_type: cmsType,
            reason: detailRejectReason,
            http_status: detailHttpStatus,
            sample_count: gate.sampleCount,
            local_ratio: gate.localRatio,
            duration_ms: Date.now() - p0,
          });
          return;
        }

        const saved = await upsertDiscoveredSource(db, {
          city: normCity,
          domain,
          cms_type: cmsType || "generic_cards",
          seed_url: resolvedSeedUrl,
          site_name: siteName || `${normCity}·${domain}`,
          county_scope: target.county_scope || normCity,
          verified_local_ratio: gate.localRatio,
          sample_count: gate.sampleCount,
          status: "active",
          discovered_by: target.discovered_by,
          ttl_at: addDaysIso(30),
        });
        newlyDiscovered.push(
          saved || {
            city: normCity,
            domain,
            cms_type: cmsType || "generic_cards",
            seed_url: resolvedSeedUrl,
            site_name: siteName || domain,
            county_scope: target.county_scope || normCity,
            verified_local_ratio: gate.localRatio,
            sample_count: gate.sampleCount,
            status: "active",
            discovered_by: target.discovered_by,
          }
        );
        probeDiagnostics.push({
          step: "probe_passed",
          url: resolvedSeedUrl,
          cms_type: cmsType,
          sample_count: gate.sampleCount,
          local_ratio: gate.localRatio,
          detail_probe_status: detailProbeStatus,
          sample_detail_url: sampleDetailUrl || undefined,
          duration_ms: Date.now() - p0,
        });
      } else if (gate.reason === "pseudo_local_below_threshold") {
        // 伪本地化站：永久写库拉黑（30天 TTL）防重踩！
        const savedRej = await upsertDiscoveredSource(db, {
          city: normCity,
          domain,
          cms_type: cmsType || "generic_cards",
          seed_url: resolvedSeedUrl,
          site_name: siteName || domain,
          county_scope: target.county_scope || normCity,
          verified_local_ratio: gate.localRatio,
          sample_count: gate.sampleCount,
          status: "rejected_pseudo_local",
          discovered_by: target.discovered_by,
          ttl_at: addDaysIso(30),
        });
        newlyRejected.push(
          savedRej || {
            city: normCity,
            domain,
            seed_url: resolvedSeedUrl,
            status: "rejected_pseudo_local",
            verified_local_ratio: gate.localRatio,
            sample_count: gate.sampleCount,
          }
        );
        probeDiagnostics.push({
          step: "probe_rejected_pseudo_local",
          url: resolvedSeedUrl,
          cms_type: cmsType,
          sample_count: gate.sampleCount,
          local_ratio: gate.localRatio,
          local_matched: gate.localMatchedCount,
          geo_tagged: gate.geoTaggedCount,
          duration_ms: Date.now() - p0,
        });
      } else {
        probeDiagnostics.push({
          step: "probe_empty_or_blocked",
          url: resolvedSeedUrl,
          cms_type: cmsType,
          reason: gate.reason,
          error: probeErr,
          duration_ms: Date.now() - p0,
        });
      }
    } catch (err) {
      probeDiagnostics.push({
        step: "probe_exception",
        url: resolvedSeedUrl,
        cms_type: cmsType,
        error: String(err?.message || err).slice(0, 80),
        duration_ms: Date.now() - p0,
      });
    }
  });

  // 从 SQLite 读回最新完整列表（若无 DB 实例则用本次内存结果）
  const dbActive = await getActiveDiscoveredSources(db, normCity);
  const dbAll = await getAllCitySources(db, normCity);
  const finalActive = dbActive.length > 0 ? dbActive : newlyDiscovered;
  const finalRejected =
    dbAll.length > 0
      ? dbAll.filter(
          (r) => r.status === "rejected_pseudo_local" || r.status === "rejected_detail_unreachable"
        )
      : [...existingRejected, ...newlyRejected];

  return {
    ok: true,
    cache_hit: false,
    ai_used: aiUsed,
    ai_tokens: aiTokens,
    ai_model: aiModel,
    ai_requested_model: aiRequestedModel,
    ai_attempted_models: aiAttemptedModels,
    ai_fallback_used: aiFallbackUsed,
    ai_fallback_reason: aiFallbackReason,
    strict_locked: strictLocked,
    ai_error: aiError,
    search_provider: searchProvider,
    counties,
    sources: finalActive,
    discovered_sources: finalActive,
    newly_discovered: newlyDiscovered,
    rejected_sources: finalRejected,
    probe_diagnostics: probeDiagnostics,
    elapsed_ms: Date.now() - startedAt,
  };
}
