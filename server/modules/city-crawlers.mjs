// MatchRadar V5.5 — L1 新全国源 + 3 大地方通用 CMS 解析器 + 区县扩展模块
// 纯 ESM · 零外部 npm 依赖 · 适配 oc-site Fullstack Worker (128MiB 堆上限 / Fetch API)
// 合规铁律：拦截 T3 商业站与伪本地站 · 100% 隐私脱敏 · 3年时效红线(>=2023-12-01) · 绝不绕过登录墙/验证码

const CURRENT_YEAR = 2026;
const FRESHNESS_CUTOFF = "2023-12-01";
const DEFAULT_MAX_BYTES = 360 * 1024;
const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

/* ==================== 1. 导出常量与地理映射数据 ==================== */

export const VERIFIED_LOCAL_CMS_SEEDS = {
  绵阳: [
    {
      cms_type: "kuaimi",
      site_name: "绵阳相亲网",
      domain: "myxq.cn",
      seed_url: "http://www.myxq.cn/marryList.html",
      county_scope: "绵阳",
    },
    {
      cms_type: "discuz",
      site_name: "江油论坛交友征婚",
      domain: "sc518.com",
      seed_url: "http://www.sc518.com/forum-41-1.html",
      county_scope: "江油",
    },
  ],
};

// V5.18.0：停采 403 WAF/假锚点/强制登录墙源域名清单
export const DISABLED_CCOO_DOMAINS = [
  "ccoo.cn",
  "pccoo.cn",
  "junlian.me",
];

export const DISABLED_XIANLV_DOMAINS = [
  "xianlv.net",
];

function urlMatchesDomainList(url, domainList) {
  if (!url) return false;
  try {
    const raw = /^https?:\/\//i.test(String(url)) ? String(url) : `http://${url}`;
    const host = new URL(raw).hostname.toLowerCase();
    return domainList.some((d) => host === d || host.endsWith(`.${d}`));
  } catch (_) {
    const s = String(url).toLowerCase();
    return domainList.some((d) => s.includes(d));
  }
}

export function isDisabledCcooDomain(url) {
  return urlMatchesDomainList(url, DISABLED_CCOO_DOMAINS);
}

export function isDisabledXianlvDomain(url) {
  return urlMatchesDomainList(url, DISABLED_XIANLV_DOMAINS);
}

export function getDisabledCrawlReason(url) {
  if (isDisabledCcooDomain(url)) return "ccoo_waf_403_disabled";
  if (isDisabledXianlvDomain(url)) return "xianlv_login_wall_disabled";
  return "";
}

export const PSEUDO_LOCAL_BLOCKED_DOMAINS = [
  "7799520.com",
  "hongniang.com",
  "loveinhere.com",
];

const COMMERCIAL_T3_BLOCKED_DOMAINS = [
  "jiayuan.com",
  "baihe.com",
  "zhenai.com",
  "marry5.com",
  "marry52.com",
  "youyuan.com",
  "zhiji.com",
  "izhenxin.com",
  "yike.com",
  "51taonan.com",
  "qingxun.com",
  ...PSEUDO_LOCAL_BLOCKED_DOMAINS,
];

export function isBlockedPseudoLocalDomain(url) {
  if (!url) return false;
  try {
    const raw = /^https?:\/\//i.test(String(url)) ? String(url) : `http://${url}`;
    const host = new URL(raw).hostname.toLowerCase();
    return PSEUDO_LOCAL_BLOCKED_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch (_) {
    const s = String(url).toLowerCase();
    return PSEUDO_LOCAL_BLOCKED_DOMAINS.some((d) => s.includes(d));
  }
}

function isBlockedCommercialOrPseudoUrl(url) {
  if (!url) return false;
  try {
    const raw = /^https?:\/\//i.test(String(url)) ? String(url) : `http://${url}`;
    const host = new URL(raw).hostname.toLowerCase();
    return COMMERCIAL_T3_BLOCKED_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch (_) {
    const s = String(url).toLowerCase();
    return COMMERCIAL_T3_BLOCKED_DOMAINS.some((d) => s.includes(d));
  }
}

// 扩展县区 -> 地级市映射（覆盖绵阳全 9 区县市及四川/河南/江西/江苏/浙江/安徽/山西等 210+ 项）
export const EXPANDED_COUNTY_TO_CITY_MAP = {
  // 四川 - 绵阳（全 9 区县市 + 历史名安县）
  涪城: "绵阳", 涪城区: "绵阳",
  游仙: "绵阳", 游仙区: "绵阳",
  安州: "绵阳", 安州区: "绵阳", 安县: "绵阳",
  江油: "绵阳", 江油市: "绵阳",
  三台: "绵阳", 三台县: "绵阳",
  盐亭: "绵阳", 盐亭县: "绵阳",
  梓潼: "绵阳", 梓潼县: "绵阳",
  平武: "绵阳", 平武县: "绵阳",
  北川: "绵阳", 北川县: "绵阳", 北川羌族自治县: "绵阳",
  高新区: "绵阳", 经开区: "绵阳", 科创区: "绵阳", 仙海: "绵阳",
  // 四川 - 宜宾
  翠屏: "宜宾", 翠屏区: "宜宾", 南溪: "宜宾", 叙州: "宜宾", 江安: "宜宾",
  长宁: "宜宾", 高县: "宜宾", 珙县: "宜宾", 筠连: "宜宾", 兴文: "宜宾", 屏山: "宜宾",
  // 四川 - 德阳
  旌阳: "德阳", 罗江: "德阳", 广汉: "德阳", 什邡: "德阳", 绵竹: "德阳", 中江: "德阳",
  // 四川 - 南充
  顺庆: "南充", 高坪: "南充", 嘉陵: "南充", 阆中: "南充", 南部: "南充",
  营山: "南充", 蓬安: "南充", 仪陇: "南充", 西充: "南充",
  // 四川 - 达州
  通川: "达州", 达川: "达州", 万源: "达州", 宣汉: "达州", 开江: "达州", 大竹: "达州", 渠县: "达州",
  // 四川 - 泸州
  江阳: "泸州", 纳溪: "泸州", 龙马潭: "泸州", 泸县: "泸州", 合江: "泸州", 叙永: "泸州", 古蔺: "泸州",
  // 四川 - 乐山
  市中区: "乐山", 沙湾: "乐山", 五通桥: "乐山", 金口河: "乐山", 峨眉山: "乐山",
  犍为: "乐山", 井研: "乐山", 夹江: "乐山", 沐川: "乐山", 峨边: "乐山", 马边: "乐山",
  // 四川 - 其他地级市
  船山: "遂宁", 安居: "遂宁", 射洪: "遂宁", 蓬溪: "遂宁", 大英: "遂宁",
  东坡: "眉山", 彭山: "眉山", 仁寿: "眉山", 洪雅: "眉山", 丹棱: "眉山", 青神: "眉山",
  隆昌: "内江", 威远: "内江", 资中: "内江", 华蓥: "广安", 岳池: "广安", 武胜: "广安", 邻水: "广安",
  // 河南 - 洛阳
  老城: "洛阳", 西工: "洛阳", 瀍河: "洛阳", 涧西: "洛阳", 偃师: "洛阳", 孟津: "洛阳",
  洛龙: "洛阳", 新安: "洛阳", 栾川: "洛阳", 嵩县: "洛阳", 汝阳: "洛阳", 宜阳: "洛阳", 洛宁: "洛阳", 伊川: "洛阳",
  // 河南 - 其他高频
  巩义: "郑州", 新郑: "郑州", 登封: "郑州", 新密: "郑州", 荥阳: "郑州", 中牟: "郑州",
  禹州: "许昌", 长葛: "许昌", 鄢陵: "许昌", 襄城: "许昌",
  卫辉: "新乡", 辉县: "新乡", 长垣: "新乡", 邓州: "南阳", 镇平: "南阳", 内乡: "南阳", 西峡: "南阳", 唐河: "南阳",
  汝州: "平顶山", 舞钢: "平顶山", 林州: "安阳", 滑县: "安阳", 永城: "商丘", 固始: "信阳", 项城: "周口",
  // 江西 - 上饶及其他
  信州: "上饶", 信州区: "上饶", 广丰: "上饶", 广丰区: "上饶", 广信: "上饶", 广信区: "上饶", 上饶县: "上饶",
  玉山: "上饶", 铅山: "上饶", 横峰: "上饶", 弋阳: "上饶", 余干: "上饶", 鄱阳: "上饶", 万年: "上饶", 婺源: "上饶", 德兴: "上饶",
  瑞昌: "九江", 共青城: "九江", 庐山: "九江", 修水: "九江", 永修: "九江", 都昌: "九江",
  瑞金: "赣州", 龙南: "赣州", 南康: "赣州", 于都: "赣州", 兴国: "赣州", 信丰: "赣州", 宁都: "赣州",
  丰城: "宜春", 樟树: "宜春", 高安: "宜春", 乐平: "景德镇", 贵溪: "鹰潭", 井冈山: "吉安",
  // 江苏 - 常州及其他
  天宁: "常州", 钟楼: "常州", 新北: "常州", 新北区: "常州", 武进: "常州", 武进区: "常州", 金坛: "常州", 溧阳: "常州",
  昆山: "苏州", 张家港: "苏州", 常熟: "苏州", 太仓: "苏州", 吴江: "苏州",
  江阴: "无锡", 宜兴: "无锡", 海门: "南通", 如皋: "南通", 启东: "南通", 如东: "南通", 海安: "南通",
  丹阳: "镇江", 句容: "镇江", 扬中: "镇江", 靖江: "泰州", 泰兴: "泰州", 兴化: "泰州",
  仪征: "扬州", 高邮: "扬州", 江都: "扬州", 东台: "盐城", 大丰: "盐城", 新沂: "徐州", 邳州: "徐州",
  // 浙江 - 嘉兴及其他
  南湖: "嘉兴", 秀洲: "嘉兴", 嘉善: "嘉兴", 海盐: "嘉兴", 海宁: "嘉兴", 平湖: "嘉兴", 桐乡: "嘉兴",
  诸暨: "绍兴", 上虞: "绍兴", 柯桥: "绍兴", 嵊州: "绍兴", 新昌: "绍兴",
  义乌: "金华", 东阳: "金华", 永康: "金华", 兰溪: "金华", 浦江: "金华",
  慈溪: "宁波", 余姚: "宁波", 象山: "宁波", 宁海: "宁波", 奉化: "宁波",
  瑞安: "温州", 乐清: "温州", 苍南: "温州", 永嘉: "温州", 龙港: "温州",
  温岭: "台州", 临海: "台州", 玉环: "台州", 天台: "台州", 长兴: "湖州", 德清: "湖州", 安吉: "湖州",
  // 安徽 - 安庆 / 芜湖
  迎江: "安庆", 大观: "安庆", 宜秀: "安庆", 桐城: "安庆", 潜山: "安庆", 怀宁: "安庆", 太湖: "安庆", 宿松: "安庆", 望江: "安庆", 岳西: "安庆",
  镜湖: "芜湖", 弋江: "芜湖", 鸠江: "芜湖", 湾沚: "芜湖", 繁昌: "芜湖", 南陵: "芜湖", 无为: "芜湖",
  // 山西 - 临汾
  尧都: "临汾", 侯马: "临汾", 霍州: "临汾", 曲沃: "临汾", 翼城: "临汾", 襄汾: "临汾",
  洪洞: "临汾", 古县: "临汾", 安泽: "临汾", 浮山: "临汾", 吉县: "临汾", 乡宁: "临汾", 蒲县: "临汾", 隰县: "临汾",
};

// 常见三四线城市区县与拼音映射（用于 0-Token 扩圈与属地校验）
export const CITY_COUNTIES_FALLBACK = {
  绵阳: {
    province: "四川",
    pinyin: "mianyang",
    initials: "my",
    counties: [
      { name: "涪城", pinyin: "fucheng", initials: "fc" },
      { name: "游仙", pinyin: "youxian", initials: "yx" },
      { name: "安州", pinyin: "anzhou", initials: "az" },
      { name: "安县", pinyin: "anxian", initials: "ax" },
      { name: "江油", pinyin: "jiangyou", initials: "jy" },
      { name: "三台", pinyin: "santai", initials: "st" },
      { name: "盐亭", pinyin: "yanting", initials: "yt" },
      { name: "梓潼", pinyin: "zitong", initials: "zt" },
      { name: "平武", pinyin: "pingwu", initials: "pw" },
      { name: "北川", pinyin: "beichuan", initials: "bc" },
    ],
  },
  宜宾: {
    province: "四川",
    pinyin: "yibin",
    initials: "yb",
    counties: [
      { name: "翠屏", pinyin: "cuiping", initials: "cp" },
      { name: "南溪", pinyin: "nanxi", initials: "nx" },
      { name: "叙州", pinyin: "xuzhou", initials: "xz" },
      { name: "江安", pinyin: "jiangan", initials: "ja" },
      { name: "长宁", pinyin: "changning", initials: "cn" },
      { name: "高县", pinyin: "gaoxian", initials: "gx" },
      { name: "珙县", pinyin: "gongxian", initials: "gx" },
      { name: "筠连", pinyin: "junlian", initials: "jl" },
      { name: "兴文", pinyin: "xingwen", initials: "xw" },
      { name: "屏山", pinyin: "pingshan", initials: "ps" },
    ],
  },
  洛阳: {
    province: "河南",
    pinyin: "luoyang",
    initials: "ly",
    counties: [
      { name: "老城", pinyin: "laocheng", initials: "lc" },
      { name: "西工", pinyin: "xigong", initials: "xg" },
      { name: "涧西", pinyin: "jianxi", initials: "jx" },
      { name: "洛龙", pinyin: "luolong", initials: "ll" },
      { name: "偃师", pinyin: "yanshi", initials: "ys" },
      { name: "孟津", pinyin: "mengjin", initials: "mj" },
      { name: "新安", pinyin: "xinan", initials: "xa" },
      { name: "栾川", pinyin: "luanchuan", initials: "lc" },
      { name: "嵩县", pinyin: "songxian", initials: "sx" },
      { name: "汝阳", pinyin: "ruyang", initials: "ry" },
      { name: "宜阳", pinyin: "yiyang", initials: "yy" },
      { name: "洛宁", pinyin: "luoning", initials: "ln" },
      { name: "伊川", pinyin: "yichuan", initials: "yc" },
    ],
  },
  上饶: {
    province: "江西",
    pinyin: "shangrao",
    initials: "sr",
    counties: [
      { name: "信州", pinyin: "xinzhou", initials: "xz" },
      { name: "广丰", pinyin: "guangfeng", initials: "gf" },
      { name: "广信", pinyin: "guangxin", initials: "gx" },
      { name: "玉山", pinyin: "yushan", initials: "ys" },
      { name: "铅山", pinyin: "yanshan", initials: "ys" },
      { name: "横峰", pinyin: "hengfeng", initials: "hf" },
      { name: "弋阳", pinyin: "yiyang", initials: "yy" },
      { name: "余干", pinyin: "yugan", initials: "yg" },
      { name: "鄱阳", pinyin: "poyang", initials: "py" },
      { name: "万年", pinyin: "wannian", initials: "wn" },
      { name: "婺源", pinyin: "wuyuan", initials: "wy" },
      { name: "德兴", pinyin: "dexing", initials: "dx" },
    ],
  },
  常州: {
    province: "江苏",
    pinyin: "changzhou",
    initials: "cz",
    counties: [
      { name: "天宁", pinyin: "tianning", initials: "tn" },
      { name: "钟楼", pinyin: "zhonglou", initials: "zl" },
      { name: "新北", pinyin: "xinbei", initials: "xb" },
      { name: "武进", pinyin: "wujin", initials: "wj" },
      { name: "金坛", pinyin: "jintan", initials: "jt" },
      { name: "溧阳", pinyin: "liyang", initials: "ly" },
    ],
  },
  德阳: {
    province: "四川",
    pinyin: "deyang",
    initials: "dy",
    counties: [
      { name: "旌阳", pinyin: "jingyang", initials: "jy" },
      { name: "罗江", pinyin: "luojiang", initials: "lj" },
      { name: "广汉", pinyin: "guanghan", initials: "gh" },
      { name: "什邡", pinyin: "shifang", initials: "sf" },
      { name: "绵竹", pinyin: "mianzhu", initials: "mz" },
      { name: "中江", pinyin: "zhongjiang", initials: "zj" },
    ],
  },
  南充: {
    province: "四川",
    pinyin: "nanchong",
    initials: "nc",
    counties: [
      { name: "顺庆", pinyin: "shunqing", initials: "sq" },
      { name: "高坪", pinyin: "gaoping", initials: "gp" },
      { name: "嘉陵", pinyin: "jialing", initials: "jl" },
      { name: "阆中", pinyin: "langzhong", initials: "lz" },
      { name: "南部", pinyin: "nanbu", initials: "nb" },
      { name: "营山", pinyin: "yingshan", initials: "ys" },
      { name: "蓬安", pinyin: "pengan", initials: "pa" },
      { name: "仪陇", pinyin: "yilong", initials: "yl" },
      { name: "西充", pinyin: "xichong", initials: "xc" },
    ],
  },
  达州: {
    province: "四川",
    pinyin: "dazhou",
    initials: "dz",
    counties: [
      { name: "通川", pinyin: "tongchuan", initials: "tc" },
      { name: "达川", pinyin: "dachuan", initials: "dc" },
      { name: "万源", pinyin: "wanyuan", initials: "wy" },
      { name: "宣汉", pinyin: "xuanhan", initials: "xh" },
      { name: "开江", pinyin: "kaijiang", initials: "kj" },
      { name: "大竹", pinyin: "dazhu", initials: "dz" },
      { name: "渠县", pinyin: "quxian", initials: "qx" },
    ],
  },
  泸州: {
    province: "四川",
    pinyin: "luzhou",
    initials: "lz",
    counties: [
      { name: "江阳", pinyin: "jiangyang", initials: "jy" },
      { name: "纳溪", pinyin: "naxi", initials: "nx" },
      { name: "龙马潭", pinyin: "longmatan", initials: "lmt" },
      { name: "泸县", pinyin: "luxian", initials: "lx" },
      { name: "合江", pinyin: "hejiang", initials: "hj" },
      { name: "叙永", pinyin: "xuyong", initials: "xy" },
      { name: "古蔺", pinyin: "gulin", initials: "gl" },
    ],
  },
  乐山: {
    province: "四川",
    pinyin: "leshan",
    initials: "ls",
    counties: [
      { name: "沙湾", pinyin: "shawan", initials: "sw" },
      { name: "五通桥", pinyin: "wutongqiao", initials: "wtq" },
      { name: "峨眉山", pinyin: "emeishan", initials: "ems" },
      { name: "犍为", pinyin: "qianwei", initials: "qw" },
      { name: "井研", pinyin: "jingyan", initials: "jy" },
      { name: "夹江", pinyin: "jiajiang", initials: "jj" },
      { name: "沐川", pinyin: "muchuan", initials: "mc" },
    ],
  },
  安庆: {
    province: "安徽",
    pinyin: "anqing",
    initials: "aq",
    counties: [
      { name: "迎江", pinyin: "yingjiang", initials: "yj" },
      { name: "大观", pinyin: "daguan", initials: "dg" },
      { name: "宜秀", pinyin: "yixiu", initials: "yx" },
      { name: "桐城", pinyin: "tongcheng", initials: "tc" },
      { name: "潜山", pinyin: "qianshan", initials: "qs" },
      { name: "怀宁", pinyin: "huaining", initials: "hn" },
      { name: "太湖", pinyin: "taihu", initials: "th" },
      { name: "宿松", pinyin: "susong", initials: "ss" },
      { name: "望江", pinyin: "wangjiang", initials: "wj" },
      { name: "岳西", pinyin: "yuexi", initials: "yx" },
    ],
  },
  临汾: {
    province: "山西",
    pinyin: "linfen",
    initials: "lf",
    counties: [
      { name: "尧都", pinyin: "yaodu", initials: "yd" },
      { name: "侯马", pinyin: "houma", initials: "hm" },
      { name: "霍州", pinyin: "huozhou", initials: "hz" },
      { name: "曲沃", pinyin: "quwo", initials: "qw" },
      { name: "翼城", pinyin: "yicheng", initials: "yc" },
      { name: "襄汾", pinyin: "xiangfen", initials: "xf" },
      { name: "洪洞", pinyin: "hongtong", initials: "ht" },
      { name: "乡宁", pinyin: "xiangning", initials: "xn" },
    ],
  },
  芜湖: {
    province: "安徽",
    pinyin: "wuhu",
    initials: "wh",
    counties: [
      { name: "镜湖", pinyin: "jinghu", initials: "jh" },
      { name: "弋江", pinyin: "yijiang", initials: "yj" },
      { name: "鸠江", pinyin: "jiujiang", initials: "jj" },
      { name: "湾沚", pinyin: "wanzhi", initials: "wz" },
      { name: "繁昌", pinyin: "fanchang", initials: "fc" },
      { name: "南陵", pinyin: "nanling", initials: "nl" },
      { name: "无为", pinyin: "wuwei", initials: "ww" },
    ],
  },
  嘉兴: {
    province: "浙江",
    pinyin: "jiaxing",
    initials: "jx",
    counties: [
      { name: "南湖", pinyin: "nanhu", initials: "nh" },
      { name: "秀洲", pinyin: "xiuzhou", initials: "xz" },
      { name: "嘉善", pinyin: "jiashan", initials: "js" },
      { name: "海盐", pinyin: "haiyan", initials: "hy" },
      { name: "海宁", pinyin: "haining", initials: "hn" },
      { name: "平湖", pinyin: "pinghu", initials: "ph" },
      { name: "桐乡", pinyin: "tongxiang", initials: "tx" },
    ],
  },
};

export const SUPEI_CITY_DISTRICT_CODES = {
  绵阳: ["510701", "510781", "510722", "510724", "510723", "510725", "510726", "510727"],
  "5107": ["510701", "510781", "510722", "510724", "510723", "510725", "510726", "510727"],
};

// V5.8.0 P0-1：仙侣网 (xianlv.net) 省会/直辖市/重点二线及高频地级市实测子域映射表
// 经真实 HTTP 200 响应体长度与 <title> 核验，避免全拼空包(1B)与首拼碰撞串城（如 sz=深圳/suzhou=苏州、jn=济宁/jinan=济南、hk=香港/haikou=海口、fz=福州/fuzhou=抚州）
export const XIANLV_CITY_SUBDOMAIN_MAP = {
  // 直辖市 & 一线
  北京: "bj",
  上海: "sh",
  广州: "gz",
  深圳: "sz",
  天津: "tj",
  重庆: "cq",
  // 省会 & 副省级 & 重点二线（全部实测核验）
  武汉: "wh",
  郑州: "zz",
  南京: "nj",
  长沙: "cs",
  西安: "xian",
  合肥: "hf",
  福州: "fz",
  济南: "jinan",
  青岛: "qd",
  沈阳: "sy",
  大连: "dl",
  哈尔滨: "heb",
  昆明: "km",
  贵阳: "gy",
  南昌: "nc",
  太原: "ty",
  石家庄: "sjz",
  苏州: "suzhou",
  宁波: "ningbo",
  无锡: "wuxi",
  厦门: "sm",
  长春: "cc",
  南宁: "nn",
  兰州: "lz",
  海口: "haikou",
  三亚: "sanya",
  成都: "cd",
  杭州: "hz",
  温州: "wz",
  乌鲁木齐: "wlmq",
  呼和浩特: "hhht",
  银川: "yc",
  西宁: "xn",
  拉萨: "lasa",
  // 重点地级市（避免碰撞串城与 1B 空包）
  佛山: "fs",
  东莞: "dg",
  珠海: "zh",
  泉州: "quanzhou",
  烟台: "yt",
  芜湖: "wuhu",
  洛阳: "luoyang",
  绵阳: "my",
  南通: "nt",
  汕头: "st",
  济宁: "jn",
  衢州: "qz",
  抚州: "fuzhou",
  临沂: "ly",
  丽水: "ls",
  开封: "kf",
  秦皇岛: "qhd",
  平顶山: "pds",
  张家口: "zjk",
  黄石: "hs",
  黄冈: "hg",
  自贡: "zg",
  聊城: "lc",
  铜川: "tc",
  商洛: "sl",
  克拉玛依: "klmy",
  乌兰察布: "wlcb",
  嘉峪关: "jyg",
  宜宾: "yibin",
  德阳: "deyang",
  南充: "nanchong",
  达州: "dazhou",
  泸州: "luzhou",
  绍兴: "shaoxing",
  威海: "weihai",
  临汾: "linfen",
  盐城: "yancheng",
  赣州: "ganzhou",
  柳州: "liuzhou",
  咸阳: "xianyang",
  沧州: "cangzhou",
  株洲: "zhuzhou",
  枣庄: "zaozhuang",
  衡水: "hengshui",
  邵阳: "shaoyang",
  安阳: "anyang",
  吉林: "jilin",
  锦州: "jinzhou",
  四平: "siping",
  潮州: "chaozhou",
  雅安: "yaan",
  安康: "ankang",
  鹤壁: "hebi",
  阜新: "fuxin",
  三明: "sanming",
};

export function resolveXianlvSlugCandidates(city, { cityPinyin = "", cityInitials = "" } = {}) {
  const normCity = normalizeCityName(city);
  const fb = CITY_COUNTIES_FALLBACK[normCity];
  const mappedSlug = XIANLV_CITY_SUBDOMAIN_MAP[normCity] || "";
  const rawList = [
    mappedSlug,
    String(cityInitials || "").trim().toLowerCase(),
    fb?.initials || "",
    String(cityPinyin || "").trim().toLowerCase(),
    fb?.pinyin || "",
  ];
  return rawList.filter((s, idx, arr) => s && /^[a-z]{2,20}$/.test(s) && arr.indexOf(s) === idx);
}

const _supeiDistrictCache = new Map();
const SUPEI_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

/* ==================== 2. 通用底层工具（编码/隐私/日期/解析） ==================== */

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function decodeHtmlEntities(str) {
  if (!str) return "";
  return String(str)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&hellip;/gi, "…");
}

const PLACEHOLDER_IMG_RE =
  /default|noface|nophoto|no_photo|noavatar|no-avatar|blank|spacer|placeholder|loading|icon|logo|badge|vip|level|star|male\.(?:png|jpg|gif)|female\.(?:png|jpg|gif)|boy\.(?:png|jpg)|girl\.(?:png|jpg)|avatar_0|nopic|1x1|data:image\/(?:gif|svg)|\.svg(?:[?#]|$)/i;

const TINY_IMG_DIM_RE = /\b(?:width|height)\s*=\s*["']?(?:[1-2]\d|\d)(?:px)?["']?(?=[\s/>]|$)/i;

// 零存图布尔探测：仅判断 HTML 片段中是否存在疑似真实照片的 <img> 标签，严禁保存或返回任何图片 URL
export function detectHasRealPhoto(htmlFragment) {
  if (!htmlFragment || typeof htmlFragment !== "string") return 0;
  const imgTagRe = /<img\b[^>]*>/gi;
  let m;
  while ((m = imgTagRe.exec(htmlFragment)) !== null) {
    const tag = m[0];
    if (TINY_IMG_DIM_RE.test(tag)) continue;

    const attrRe = /\b(?:data-original|data-src|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
    let am;
    while ((am = attrRe.exec(tag)) !== null) {
      const val = String(am[1] ?? am[2] ?? am[3] ?? "").trim();
      if (!val || val.length < 4 || val.startsWith("#") || /^javascript:/i.test(val)) continue;
      if (PLACEHOLDER_IMG_RE.test(val)) continue;
      return 1;
    }
  }
  return 0;
}

function stripTags(html) {
  if (!html) return "";
  return decodeHtmlEntities(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li|tr|dd|dt|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t\r\u00a0\u3000]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function maskSensitiveText(text) {
  if (!text) return "";
  let out = String(text);
  // 18 位身份证号
  out = out.replace(
    /(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g,
    "[已脱敏]"
  );
  // 邮箱
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[已脱敏]");
  // 显式标注手机号/座机
  out = out.replace(
    /((?:手机号?|联系电话|联系方式|电话|座机|Tel)\s*[:：是为]?\s*)(?:\+?86[-\s]?)?(?:1[3-9]\d[\s.-]?\d{4}[\s.-]?\d{4}|0\d{2,3}[-\s]?\d{7,8})/gi,
    "$1[已脱敏]"
  );
  // 独立 11 位大陆手机号
  out = out.replace(/(?<!\d)1[3-9]\d[\s.-]?\d{4}[\s.-]?\d{4}(?!\d)/g, "[已脱敏]");
  // 微信号 / VX / WeChat / wx
  out = out.replace(
    /((?:微信号?|微信|V信|v信|VX|vx|WeChat|wechat|wx|WX|加V|加v|加微)\s*[:：是为号\+＋]?\s*)([A-Za-z0-9][A-Za-z0-9_-]{4,24})/g,
    "$1[已脱敏]"
  );
  out = out.replace(
    /((?:^|[\s，。；,;])(?:v|V)\s*[:：]\s*)([A-Za-z0-9][A-Za-z0-9_-]{4,24})/g,
    "$1[已脱敏]"
  );
  // QQ 号 / 扣扣 / Q:
  out = out.replace(
    /((?:QQ号?|qq号?|扣扣|企鹅号?|Q|q)\s*[:：是为号]?\s*)(\d{5,12})/g,
    "$1[已脱敏]"
  );
  return out;
}

function normalizeCityName(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  return s.replace(/(?:市|地区|自治州|盟)$/, "").trim() || s;
}

function getExpandedCityTokens(city, cityCounties = []) {
  const normCity = normalizeCityName(city);
  const tokens = new Set();
  if (normCity) tokens.add(normCity);
  for (const c of cityCounties || []) {
    const s = String(c || "").trim();
    if (!s) continue;
    tokens.add(s);
    const bare = s.replace(/(?:区|县|市|自治县)$/, "");
    if (bare.length >= 2) tokens.add(bare);
  }
  const fb = CITY_COUNTIES_FALLBACK[normCity];
  if (fb?.counties) {
    for (const item of fb.counties) {
      if (item.name) tokens.add(item.name);
    }
  }
  for (const [k, v] of Object.entries(EXPANDED_COUNTY_TO_CITY_MAP)) {
    if (v === normCity && k.length >= 2) tokens.add(k);
  }
  return Array.from(tokens);
}

function detectDistrictFromText(text, city, cityCounties = []) {
  const s = String(text || "");
  if (!s) return "";
  const normCity = normalizeCityName(city);
  const candidates = [];
  for (const c of cityCounties || []) {
    const bare = String(c || "").trim().replace(/(?:区|县|市|自治县)$/, "");
    if (bare.length >= 2 && bare !== normCity) candidates.push(bare);
  }
  const fb = CITY_COUNTIES_FALLBACK[normCity];
  if (fb?.counties) {
    for (const item of fb.counties) {
      if (item.name && item.name !== normCity) candidates.push(item.name);
    }
  }
  for (const [k, v] of Object.entries(EXPANDED_COUNTY_TO_CITY_MAP)) {
    if (v === normCity && k.length >= 2 && !/(?:区|县|市)$/.test(k)) {
      candidates.push(k);
    }
  }
  const uniq = [...new Set(candidates)].sort((a, b) => b.length - a.length);
  for (const d of uniq) {
    if (s.includes(d)) return d;
  }
  return "";
}

function isLocationMatchingCity(locText, city, cityCounties = []) {
  const s = String(locText || "").trim();
  if (!s || /^(?:未填写|未注明|未知|保密|不限|-+)$/.test(s)) return true;
  const tokens = getExpandedCityTokens(city, cityCounties);
  if (tokens.some((t) => s.includes(t))) return true;
  // 若明确提到其他地级市或映射表中的其他城市区县，则判为串城
  for (const [cnty, pref] of Object.entries(EXPANDED_COUNTY_TO_CITY_MAP)) {
    if (cnty.length >= 2 && s.includes(cnty) && pref !== normalizeCityName(city)) {
      return false;
    }
  }
  return false;
}

const EDU_LABELS = ["未注明", "高中及以下", "中专/高中", "大专", "本科", "硕士及以上"];

function parseEdu(text) {
  const s = String(text || "");
  if (/博士|硕士|研究生/.test(s)) return ["硕士及以上", 5];
  if (/本科|一本|二本|双一流|985|211|全日制大学/.test(s)) return ["本科", 4];
  if (/大专|专科/.test(s)) return ["大专", 3];
  if (/中专|职高|技校|高中/.test(s)) return ["中专/高中", 2];
  if (/初中|小学/.test(s)) return ["高中及以下", 1];
  return ["未注明", 0];
}

function normalizeBirthYearAndAge(rawYear, rawAge) {
  let by = rawYear ? Number(rawYear) : null;
  let age = rawAge ? Number(rawAge) : null;
  if (by && by >= 50 && by <= 99) by = 1900 + by;
  else if (by && by >= 0 && by <= 9) by = 2000 + by;
  if (by && (by < 1955 || by > CURRENT_YEAR - 18)) by = null;
  if (age && (age < 18 || age > 70)) age = null;
  if (by && !age) age = CURRENT_YEAR - by;
  if (!by && age) by = CURRENT_YEAR - Math.round(age);
  if (age && (age < 18 || age > 70)) {
    age = null;
    by = null;
  }
  return { birth_year: by, age: age ? Math.round(age) : null };
}

function parseDateToIso(raw, nowDate = new Date()) {
  if (!raw) return null;
  const s = String(raw).trim();
  // YYYY-MM-DD / YYYY/MM/DD / YYYY年MM月DD日（两位数日期优先匹配，避免 19 被 0?[1-9] 截断为 1）
  let m = s.match(/(20[12]\d)\s*[-/.年]\s*(1[0-2]|0?[1-9])\s*[-/.月]\s*(3[01]|[12]\d|0?[1-9])(?!\d)/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (y >= 2010 && y <= CURRENT_YEAR + 1) {
      return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }
  // 相对时间：今天/刚刚/小时前/分钟前/昨天/前天/N天前
  const pad = (n) => String(n).padStart(2, "0");
  const fmt = (dt) => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  if (/刚刚|今天|半小时前|\d+\s*(?:分钟|秒|小时)前/.test(s)) {
    return fmt(nowDate);
  }
  if (/昨天/.test(s)) {
    return fmt(new Date(nowDate.getTime() - 86400000));
  }
  if (/前天/.test(s)) {
    return fmt(new Date(nowDate.getTime() - 2 * 86400000));
  }
  const daysM = s.match(/(\d{1,2})\s*天前/);
  if (daysM) {
    return fmt(new Date(nowDate.getTime() - Number(daysM[1]) * 86400000));
  }
  return null;
}

function isExpiredDate(isoDate) {
  if (!isoDate) return false;
  return isoDate < FRESHNESS_CUTOFF;
}

function resolveUrl(href, baseUrl) {
  if (!href) return "";
  const clean = decodeHtmlEntities(String(href)).trim();
  if (!clean || /^javascript:/i.test(clean) || clean.startsWith("#")) return "";
  try {
    return new URL(clean, baseUrl).href;
  } catch (_) {
    return "";
  }
}

function buildCandidate(fields) {
  const { birth_year, age } = normalizeBirthYearAndAge(fields.birth_year, fields.age);
  const rawEdu = fields.edu_label || fields.education || "";
  const [parsedEduLabel, parsedEduLevel] = parseEdu(rawEdu);
  const edu_level =
    Number.isInteger(fields.edu_level) && fields.edu_level >= 0 && fields.edu_level <= 5
      ? fields.edu_level || parsedEduLevel
      : parsedEduLevel;
  const edu_label = parsedEduLevel > 0 ? parsedEduLabel : EDU_LABELS[edu_level] || "未注明";

  const genderRaw = String(fields.gender || "U").trim().toUpperCase();
  const gender = genderRaw === "M" || genderRaw === "F" ? genderRaw : "U";

  let height_cm = fields.height_cm ? Math.round(Number(fields.height_cm)) : null;
  if (height_cm && (height_cm < 140 || height_cm > 215)) height_cm = null;

  const maritalRaw = String(fields.marital_status || "未注明").trim();
  const marital_status = /离异带娃|离异有娃|离异有孩/.test(maritalRaw)
    ? "离异带娃"
    : /离异|离婚/.test(maritalRaw)
      ? "离异"
      : /丧偶/.test(maritalRaw)
        ? "丧偶"
        : /未婚|单身/.test(maritalRaw)
          ? "未婚"
          : "未注明";

  const nickname = maskSensitiveText(String(fields.nickname || "").trim()).slice(0, 32) || "匿名嘉宾";
  const occupation =
    maskSensitiveText(String(fields.occupation || "").trim())
      .replace(/^(?:未填写|保密|其他|其它|暂无|无)$/, "")
      .slice(0, 48) || "未注明";
  const income_label =
    maskSensitiveText(String(fields.income_label || "").trim())
      .replace(/^(?:未填写|保密|登录后可查看|暂无)$/, "")
      .slice(0, 40) || "未注明";
  const housing_car =
    maskSensitiveText(String(fields.housing_car || "").trim())
      .replace(/^(?:未填写|保密|登录后可查看|暂无)$/, "")
      .slice(0, 48) || "未注明";
  const city = normalizeCityName(fields.city || "") || "未注明";
  const district = maskSensitiveText(String(fields.district || "").trim()).slice(0, 24);
  const self_intro = maskSensitiveText(String(fields.self_intro || "").trim()).slice(0, 420);
  const mate_req = maskSensitiveText(String(fields.mate_req || "").trim()).slice(0, 260);
  const raw_text = maskSensitiveText(
    String(
      fields.raw_text ||
        `${nickname} | ${gender} | ${age ? `${age}岁` : ""} | ${height_cm ? `${height_cm}cm` : ""} | ${edu_label} | ${occupation} | ${city}${district ? `·${district}` : ""} | ${self_intro}`
    ).trim()
  ).slice(0, 800);

  return {
    nickname,
    gender,
    birth_year,
    age,
    height_cm,
    edu_level,
    edu_label,
    occupation,
    income_label,
    marital_status,
    housing_car,
    city,
    district,
    self_intro,
    mate_req,
    source_platform: String(fields.source_platform || "公开本地相亲源").slice(0, 48),
    source_url: String(fields.source_url || "").trim(),
    source_tier: fields.source_tier === "T2" ? "T2" : "T1",
    source_kind: String(fields.source_kind || "generic_card"),
    post_date: fields.post_date || null,
    has_photo: Number(fields.has_photo) ? 1 : 0,
    raw_text,
  };
}

async function runWithConcurrency(items, concurrency, workerFn, delayMs = 350) {
  const results = new Array(items.length);
  let nextIdx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async (_, wId) => {
    if (wId > 0 && delayMs > 0) await sleep(Math.round((delayMs * wId) / concurrency));
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await workerFn(items[idx], idx);
      if (nextIdx < items.length && delayMs > 0) {
        await sleep(delayMs);
      }
    }
  });
  await Promise.all(workers);
  return results;
}

/* ==================== 3. 内置安全抓取器（自动识别 UTF-8 / GBK） ==================== */

export async function fetchHtml(
  url,
  { timeoutMs = 6500, maxBytes = DEFAULT_MAX_BYTES, fetchFn = null, headers = {} } = {}
) {
  if (!url || isBlockedCommercialOrPseudoUrl(url)) {
    return { ok: false, status: 0, url: String(url || ""), html: "", error: "blocked_or_empty_url" };
  }
  const fn = typeof fetchFn === "function" ? fetchFn : globalThis.fetch;
  if (typeof fn !== "function") {
    return { ok: false, status: 0, url, html: "", error: "no_fetch_api" };
  }

  const ms = Math.max(1500, Math.min(15000, Number(timeoutMs) || 6500));
  const cap = Math.max(16 * 1024, Math.min(512 * 1024, Number(maxBytes) || DEFAULT_MAX_BYTES));

  try {
    const res = await fn(url, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": DEFAULT_USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9",
        ...headers,
      },
      signal: AbortSignal.timeout(ms),
    });

    const finalUrl = res.url || url;
    if (isBlockedCommercialOrPseudoUrl(finalUrl)) {
      return { ok: false, status: res.status, url: finalUrl, html: "", error: "redirected_to_blocked" };
    }
    if (!res.ok) {
      return { ok: false, status: res.status, url: finalUrl, html: "", error: `http_${res.status}` };
    }

    const ct = String(res.headers?.get?.("content-type") || "");
    let bytes;
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const chunks = [];
      let total = 0;
      try {
        while (total < cap) {
          const { done, value } = await reader.read();
          if (done || !value) break;
          const take = Math.min(value.byteLength, cap - total);
          chunks.push(take === value.byteLength ? value : value.subarray(0, take));
          total += take;
          if (total >= cap) break;
        }
      } finally {
        try {
          await reader.cancel();
        } catch (_) {}
      }
      bytes = new Uint8Array(total);
      let offset = 0;
      for (const c of chunks) {
        bytes.set(c, offset);
        offset += c.byteLength;
      }
    } else {
      const ab = await res.arrayBuffer();
      bytes = new Uint8Array(ab.byteLength > cap ? ab.slice(0, cap) : ab);
    }

    // 先以 UTF-8 解码头部探测 meta charset，再决定是否切换 gb18030
    const headUtf8 = new TextDecoder("utf-8", { fatal: false }).decode(
      bytes.subarray(0, Math.min(4096, bytes.byteLength))
    );
    const metaCharset = (headUtf8.match(/charset\s*=\s*["']?([a-zA-Z0-9_-]+)/i) || [])[1] || "";
    const charsetHint = `${ct} ${metaCharset}`.toLowerCase();
    let html = "";
    if (/gbk|gb2312|gb18030/.test(charsetHint)) {
      html = new TextDecoder("gb18030", { fatal: false }).decode(bytes);
    } else {
      html = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
      // 兜底：若 UTF-8 出现大量替换字符且不含明确 utf-8 标记，尝试 gb18030
      if (!/utf-?8/.test(charsetHint)) {
        const replacementCount = (html.slice(0, 6000).match(/\uFFFD/g) || []).length;
        if (replacementCount >= 8) {
          const gbkTry = new TextDecoder("gb18030", { fatal: false }).decode(bytes);
          const gbkRep = (gbkTry.slice(0, 6000).match(/\uFFFD/g) || []).length;
          if (gbkRep < replacementCount) html = gbkTry;
        }
      }
    }

    return { ok: true, status: res.status, url: finalUrl, html, bytes: bytes.byteLength, contentType: ct };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      url,
      html: "",
      error: String(err?.name === "TimeoutError" ? "timeout" : err?.message || err).slice(0, 100),
    };
  }
}

/* ==================== 4. 速配网动态 6 位区县码解析 ==================== */

export async function fetchSupeiDistrictCodes(provinceCode, cityCode4, fetchFn = null) {
  const prov = String(provinceCode || "").replace(/\D/g, "").slice(0, 2);
  const c4 = String(cityCode4 || "").replace(/\D/g, "").slice(0, 4);
  if (!prov || !c4) {
    return { ok: false, codes: [], districts: [], cached: false, source_url: "", error: "invalid_codes" };
  }

  const cacheKey = `${prov}_${c4}`;
  const now = Date.now();
  const cached = _supeiDistrictCache.get(cacheKey);
  if (cached && now - cached.ts < SUPEI_CACHE_TTL_MS) {
    return { ...cached.data, cached: true };
  }

  // 实测 http://www.supei.com/city/_51.htm 响应极快，https 易超时，先尝试 http 再兜底 https
  const urls = [
    `http://www.supei.com/city/_${prov}.htm`,
    `https://www.supei.com/city/_${prov}.htm`,
  ];

  let lastErr = "";
  for (const u of urls) {
    const res = await fetchHtml(u, { timeoutMs: 5500, maxBytes: 128 * 1024, fetchFn });
    if (!res.ok || !res.html) {
      lastErr = res.error || "fetch_failed";
      continue;
    }
    const districts = [];
    const seen = new Set();
    const re = new RegExp(`(${c4}\\d{2})["']?\\s*>\\s*([^<\\n]{1,24})`, "g");
    let m;
    while ((m = re.exec(res.html)) !== null) {
      const code = m[1];
      const name = decodeHtmlEntities(m[2]).replace(/[\s\u3000]+/g, "").trim();
      if (!seen.has(code)) {
        seen.add(code);
        districts.push({ code, name });
      }
    }
    if (districts.length > 0) {
      const data = {
        ok: true,
        codes: districts.map((d) => d.code),
        districts,
        cached: false,
        source_url: res.url || u,
      };
      if (_supeiDistrictCache.size > 120) _supeiDistrictCache.clear();
      _supeiDistrictCache.set(cacheKey, { ts: now, data });
      return data;
    }
    lastErr = "no_matching_city_codes";
  }

  // 静态兜底
  const fallbackCodes = SUPEI_CITY_DISTRICT_CODES[c4] || [];
  if (fallbackCodes.length > 0) {
    return {
      ok: true,
      codes: [...fallbackCodes],
      districts: fallbackCodes.map((code) => ({ code, name: "" })),
      cached: false,
      source_url: "fallback_static",
      fallback: true,
      error: lastErr,
    };
  }
  return { ok: false, codes: [], districts: [], cached: false, source_url: urls[0], error: lastErr };
}

/* ==================== 5. 5 大抓取器与通用解析器 ==================== */

// 5.1 仙侣网 (xianlv.net) — V5.18.0 已停采（全站强制登录墙，保留导出签名平滑返回空候选）
export async function crawlXianlvCity({
  city = "",
  cityPinyin = "",
  cityInitials = "",
  maxPages = 2,
  maxFetches = 4,
  fetchFn = null,
  timeoutMs = 6500,
} = {}) {
  void city;
  void cityPinyin;
  void cityInitials;
  void maxPages;
  void maxFetches;
  void fetchFn;
  void timeoutMs;
  return {
    ok: false,
    candidates: [],
    pages_fetched: 0,
    fetches_used: 0,
    urls_tried: [],
    attempts: [],
    active_slug: "",
    active_domain: "",
    active_url: "",
    fallback_used: false,
    empty_body_fallback: false,
    skipped_reason: "xianlv_login_wall_disabled",
    diagnostic: "xianlv_login_wall_disabled",
  };
}

// 5.2 配对宝 (peiduibao.com)
export async function crawlPeiduibaoCity({
  city,
  province = "",
  fetchFn = null,
  timeoutMs = 6500,
} = {}) {
  const normCity = normalizeCityName(city);
  const normProv = String(province || CITY_COUNTIES_FALLBACK[normCity]?.province || "")
    .replace(/(?:省|市|自治区|壮族自治区|回族自治区|维吾尔自治区)$/, "")
    .trim();

  if (!normCity) {
    return { ok: false, candidates: [], pages_fetched: 0, urls_tried: [], diagnostic: "missing_city" };
  }

  const urls_tried = [];
  const candidateUrls = normProv
    ? [
        `https://www.peiduibao.com/search/${encodeURIComponent("交友网")}/${encodeURIComponent("中国")}/${encodeURIComponent(normProv)}/${encodeURIComponent(normCity)}`,
      ]
    : [
        `https://www.peiduibao.com/search/${encodeURIComponent("交友网")}/${encodeURIComponent("中国")}/${encodeURIComponent(normCity)}`,
      ];

  let pages_fetched = 0;
  const candidates = [];
  const seenUrls = new Set();

  for (const url of candidateUrls) {
    urls_tried.push(url);
    const res = await fetchHtml(url, { timeoutMs, fetchFn });
    if (!res.ok || !res.html) continue;
    pages_fetched += 1;

    const decoded = decodeHtmlEntities(res.html);
    // 按卡片起始标记切分，避免内部嵌套 div（如 .centered）导致截断
    const chunks = decoded.split(/(?=<div[^>]*class=["'][^"']*single-friend[^"']*["'])/i).slice(1);
    for (const chunk of chunks) {
      const pathM = chunk.match(/onclick=["'][^"']*['"](\/home\/[a-zA-Z0-9-]+)['"]/i);
      if (!pathM) continue;
      const relPath = pathM[1];
      const block = chunk.slice(0, 1800);
      const profileUrl = `https://www.peiduibao.com${relPath}`;
      if (seenUrls.has(profileUrl)) continue;

      const nickM = block.match(/<p[^>]*class=["'][^"']*date[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
      const nickname = nickM ? stripTags(nickM[1]).trim() : "配对宝嘉宾";

      let gender = "U";
      if (/fa-female|female\.png/i.test(block)) gender = "F";
      else if (/fa-male|male\.png/i.test(block)) gender = "M";

      // 去除嵌套的 <span class="isvarify">...</span> 后提取完整 <span class="info">
      const cleanBlock = block.replace(/<span[^>]*class=["'][^"']*isvarify[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, "");
      const spanInfoM = cleanBlock.match(/<span[^>]*class=["'][^"']*info[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
      const spanInfo = spanInfoM ? stripTags(spanInfoM[1]).replace(/\s+/g, " ").trim() : "";

      const pInfoM = cleanBlock.match(/<p[^>]*class=["'][^"']*info[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
      const pInfo = pInfoM ? stripTags(pInfoM[1]).replace(/\s+/g, " ").trim() : "";

      // 严格属地校验：spanInfo 形如 "37岁, 四川 - 绵阳"
      if (spanInfo && !isLocationMatchingCity(spanInfo, normCity)) {
        continue;
      }

      const ageM = spanInfo.match(/(\d{2})\s*岁/);
      const age = ageM ? Number(ageM[1]) : null;

      const heightM = pInfo.match(/(\d{3})\s*cm/i);
      const height_cm = heightM ? Number(heightM[1]) : null;

      const parts = pInfo
        .split(/[,，]/)
        .map((x) => x.trim())
        .filter(Boolean);
      let marital_status = "未注明";
      let occupation = "";
      for (const part of parts) {
        if (/未婚|离异|丧偶|单身/.test(part)) {
          marital_status = part;
        } else if (!/^\d+\s*(?:cm|kg)$/i.test(part)) {
          occupation = occupation ? `${occupation} ${part}` : part;
        }
      }

      const district = detectDistrictFromText(spanInfo, normCity);
      seenUrls.add(profileUrl);
      candidates.push(
        buildCandidate({
          nickname,
          gender,
          age,
          height_cm,
          occupation,
          marital_status,
          city: normCity,
          district,
          self_intro: `${spanInfo}${pInfo ? ` · ${pInfo}` : ""}`,
          source_platform: `配对宝·${normCity}站`,
          source_url: profileUrl,
          source_tier: "T1",
          source_kind: "peiduibao",
          post_date: null,
          has_photo: detectHasRealPhoto(block),
          raw_text: `${nickname} | ${spanInfo} | ${pInfo}`,
        })
      );
    }
  }

  return {
    ok: candidates.length > 0,
    candidates,
    pages_fetched,
    urls_tried,
    diagnostic: `prov=${normProv || "none"}, parsed=${candidates.length}`,
  };
}

// 5.3 快觅 SaaS 通用解析器 (Kuaimi: marryList.html & marry-{uuid}.html)
function parseKuaimiDetailHtml(html) {
  const patch = {};
  if (!html) return patch;

  // 性别：优先 icon-nv / icon-nan，其次由择偶条件反向推断
  if (/icon-nv\b|class=["'][^"']*female/i.test(html)) {
    patch.gender = "F";
  } else if (/icon-nan\b|class=["'][^"']*male/i.test(html)) {
    patch.gender = "M";
  }

  // 基本资料键值提取
  const kvRe = /<span[^>]*class=["'][^"']*color_9[^"']*["'][^>]*>([^<]{1,16})[:：]\s*<\/span>([\s\S]*?)<\/p>/gi;
  let m;
  const housingParts = [];
  while ((m = kvRe.exec(html)) !== null) {
    const key = stripTags(m[1]).replace(/[:：]/g, "").trim();
    const val = stripTags(m[2]).replace(/\s+/g, " ").trim();
    if (!val || /登录后可查看|未填写|保密/.test(val)) continue;
    if (key === "所在地" || key === "居住地") patch.location = val;
    else if (key === "户籍地" || key === "籍贯") patch.hometown = val;
    else if (key === "身高") {
      const hm = val.match(/(\d{3})/);
      if (hm) patch.height_cm = Number(hm[1]);
    } else if (key === "学历") {
      patch.edu_label = val;
    } else if (key === "职业" || key === "行业" || key === "工作") {
      patch.occupation = val;
    } else if (key === "月薪" || key === "月收入" || key === "年薪" || key === "收入") {
      patch.income_label = val;
    } else if (key === "购房" || key === "住房") {
      housingParts.push(`房:${val}`);
    } else if (key === "购车" || key === "车辆") {
      housingParts.push(`车:${val}`);
    } else if (key === "婚姻" || key === "婚况") {
      patch.marital_status = val;
    }
  }
  if (housingParts.length > 0) patch.housing_car = housingParts.join(" / ");

  // 择偶条件
  const reqSecM = html.match(/择偶条件[\s\S]{0,600}<dd[^>]*>([\s\S]*?)<\/dd>/i);
  if (reqSecM) {
    const reqText = stripTags(reqSecM[1]).replace(/\s+/g, " ").trim();
    if (reqText) {
      patch.mate_req = reqText;
      if (!patch.gender) {
        if (/性别[:：]\s*男/.test(reqText)) patch.gender = "F";
        else if (/性别[:：]\s*女/.test(reqText)) patch.gender = "M";
      }
    }
  }

  // 自我介绍 / 内心独白
  const introM = html.match(/(?:内心独白|自我介绍|个人简介)[\s\S]{0,400}<dd[^>]*>([\s\S]*?)<\/dd>/i);
  if (introM) {
    const introText = stripTags(introM[1]).replace(/\s+/g, " ").trim();
    if (introText && !/登录后可查看|暂无/.test(introText)) {
      patch.self_intro = introText;
    }
  }

  patch.has_photo = detectHasRealPhoto(html);

  return patch;
}

export async function crawlKuaimiSite({
  seedUrl,
  city,
  cityCounties = [],
  siteName = "",
  pageNo = 1,
  maxPages = 2,
  fetchDetails = true,
  maxDetails = 8,
  fetchFn = null,
  timeoutMs = 6500,
} = {}) {
  const normCity = normalizeCityName(city);
  const disabledReason = getDisabledCrawlReason(seedUrl);
  if (disabledReason) {
    return { ok: false, candidates: [], pages_fetched: 0, details_fetched: 0, urls_tried: [], skipped_reason: disabledReason, diagnostic: disabledReason };
  }
  if (!seedUrl || isBlockedCommercialOrPseudoUrl(seedUrl)) {
    return { ok: false, candidates: [], pages_fetched: 0, details_fetched: 0, urls_tried: [], diagnostic: "invalid_or_blocked_seed" };
  }

  const urls_tried = [];
  let pages_fetched = 0;
  let details_fetched = 0;
  const rawItems = [];
  const seenUrls = new Set();

  let baseOrigin = "";
  try {
    baseOrigin = new URL(seedUrl).origin;
  } catch (_) {}

  for (let p = pageNo; p < pageNo + Math.max(1, maxPages); p++) {
    let pageUrl = seedUrl;
    try {
      const u = new URL(seedUrl);
      u.searchParams.set("pageNo", String(p));
      if (!u.searchParams.has("pageSize")) u.searchParams.set("pageSize", "30");
      pageUrl = u.href;
    } catch (_) {}

    urls_tried.push(pageUrl);
    const res = await fetchHtml(pageUrl, { timeoutMs, fetchFn });
    if (!res.ok || !res.html) break;
    pages_fetched += 1;

    const dlRe = /<dl[^>]*class=["'][^"']*ulist_dl[^"']*["'][^>]*>([\s\S]*?)<\/dl>/gi;
    let m;
    let foundOnPage = 0;
    while ((m = dlRe.exec(res.html)) !== null) {
      const block = m[1];
      const hrefM = block.match(/href=["'](marry-[a-zA-Z0-9_-]+\.html|[^"']*marry-[a-zA-Z0-9_-]+\.html)["']/i);
      const detailUrl = hrefM ? resolveUrl(hrefM[1], res.url || pageUrl) : "";
      if (!detailUrl || seenUrls.has(detailUrl)) continue;

      const nameM = block.match(/<h3[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);
      const nickname = nameM ? stripTags(nameM[1]).trim() : "快觅嘉宾";

      const metaM = block.match(/<p[^>]*class=["'][^"']*color_6[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
      const metaText = metaM ? stripTags(metaM[1]).replace(/\s+/g, " ").trim() : "";

      const introM = block.match(/<p[^>]*class=["'][^"']*color_9[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
      const introText = introM ? stripTags(introM[1]).replace(/\s+/g, " ").trim() : "";

      const ageM = metaText.match(/(\d{2})\s*岁/);
      const heightM = metaText.match(/(\d{3})\s*cm/i);
      const maritalM = metaText.match(/(未婚|离异带娃|离异|丧偶|单身)/);
      const locCandidate = metaText.split(/\s+/)[0] || "";

      // 若卡片标明了地区，校验归属地防串城
      if (locCandidate && !/^\d/.test(locCandidate) && !/未婚|离异|丧偶/.test(locCandidate)) {
        if (!isLocationMatchingCity(locCandidate, normCity, cityCounties)) {
          continue;
        }
      }

      seenUrls.add(detailUrl);
      foundOnPage += 1;
      rawItems.push({
        nickname,
        gender: "U",
        age: ageM ? Number(ageM[1]) : null,
        height_cm: heightM ? Number(heightM[1]) : null,
        marital_status: maritalM ? maritalM[1] : "未注明",
        district: detectDistrictFromText(`${locCandidate} ${metaText}`, normCity, cityCounties),
        self_intro: introText,
        source_url: detailUrl,
        has_photo: detectHasRealPhoto(block),
        raw_text: `${nickname} | ${metaText} | ${introText}`,
      });
    }

    if (foundOnPage === 0) break;
    if (p + 1 < pageNo + maxPages) await sleep(380);
  }

  // 并发 <= 3 抓取详情页补全性别/学历/择偶要求等
  if (fetchDetails && rawItems.length > 0 && maxDetails > 0) {
    const targets = rawItems.slice(0, Math.min(maxDetails, rawItems.length));
    await runWithConcurrency(
      targets,
      3,
      async (item) => {
        const dRes = await fetchHtml(item.source_url, { timeoutMs, fetchFn });
        if (!dRes.ok || !dRes.html) return;
        details_fetched += 1;
        const patch = parseKuaimiDetailHtml(dRes.html);
        if (patch.location && !isLocationMatchingCity(patch.location, normCity, cityCounties)) {
          item._crossCity = true;
          return;
        }
        if (patch.gender) item.gender = patch.gender;
        if (patch.height_cm && !item.height_cm) item.height_cm = patch.height_cm;
        if (patch.edu_label) item.edu_label = patch.edu_label;
        if (patch.occupation) item.occupation = patch.occupation;
        if (patch.income_label) item.income_label = patch.income_label;
        if (patch.housing_car) item.housing_car = patch.housing_car;
        if (patch.marital_status && item.marital_status === "未注明") item.marital_status = patch.marital_status;
        if (patch.mate_req) item.mate_req = patch.mate_req;
        if (patch.self_intro && patch.self_intro.length > (item.self_intro || "").length) {
          item.self_intro = patch.self_intro;
        }
        if (!item.district && (patch.location || patch.hometown)) {
          item.district = detectDistrictFromText(`${patch.location || ""} ${patch.hometown || ""}`, normCity, cityCounties);
        }
        if (patch.has_photo) item.has_photo = 1;
      },
      380
    );
  }

  const platformName = siteName || (baseOrigin ? `快觅本地站(${new URL(baseOrigin).hostname})` : "快觅本地相亲网");
  const candidates = rawItems
    .filter((it) => !it._crossCity)
    .map((it) =>
      buildCandidate({
        ...it,
        city: normCity,
        source_platform: platformName,
        source_tier: "T1",
        source_kind: "kuaimi",
        post_date: null,
      })
    );

  return {
    ok: candidates.length > 0,
    candidates,
    pages_fetched,
    details_fetched,
    urls_tried,
    diagnostic: `pages=${pages_fetched}, details=${details_fetched}, parsed=${candidates.length}`,
  };
}

// 5.4 Discuz! 通用论坛解析器 (forum-{fid}-{page}.html)
const DISCUZ_EXCLUDE_TITLE_RE =
  /置顶|公告|版规|须知|通知|招聘|求职|出租|出售|转让|二手|求购|广告|推广|删帖|投诉|曝光|维权|寻物|寻人启事|求助|咨询|代办|贷款|兼职|红娘招聘|活动报名总结/;

function extractPersonFieldsFromFreeText(title, body, { city, cityCounties = [] }) {
  const full = `${title}\n${body}`;
  // 性别推断（优先匹配发帖人自述与明确征寻方向，避免“找一个女孩”被误判为女）
  let gender = "U";
  if (
    /(?:本人男|我是男|大龄剩男|剩男|独生子|离异男士|未婚男士|单身男|小伙|帮侄儿|帮儿子|帮弟弟|找(?:一个|个)?(?:女友|女朋友|媳妇|老婆|女孩|女生|姑娘)|征女友|寻女友)/.test(
      full
    )
  ) {
    gender = "M";
  } else if (
    /(?:本人女|我是女|大龄剩女|剩女|独生女|离异女士|未婚女士|单身女|帮女儿|帮妹妹|帮侄女|找(?:一个|个)?(?:男友|男朋友|老公|男孩|男生|男士)|征男友|寻男友)/.test(
      full
    )
  ) {
    gender = "F";
  } else if (/(?:男[，,、\s]|男士|小哥)/.test(full)) {
    gender = "M";
  } else if (/(?:女[，,、\s]|女士|姑娘|小姐姐)/.test(full)) {
    gender = "F";
  }

  // 出生年与年龄
  let birth_year = null;
  let age = null;
  const byM = full.match(/(?:19[6-9]\d|200[0-8])\s*年(?:生|出)?/) || full.match(/(?<!\d)([789]\d|0[0-6])\s*年(?:生|的|女|男|小伙|姑娘|单身)/);
  if (byM) {
    const rawY = byM[1] || byM[0].replace(/\D/g, "");
    birth_year = Number(rawY);
  }
  const ageM = full.match(/(?<!\d)([1-5]\d)\s*岁/);
  if (ageM) age = Number(ageM[1]);

  // 身高（必须带“身高/净高”前缀或 cm/厘米 后缀，避免把“2015年”误识为 201cm）
  let height_cm = null;
  const hCm =
    full.match(/(?:身高|净高)\s*(?:不理想[，,]?\s*(?:只有|才)?)?\s*[:：是为]?\s*(1[5-9]\d|20\d)(?!\d|年)/) ||
    full.match(/(?<!\d)(1[5-9]\d|20\d)\s*(?:cm|CM|厘米|公分)/) ||
    full.match(/(?:9[0-9]|8[0-9]|0[0-5])年\s+(1[5-9]\d|20\d)(?!\d|年)/);
  if (hCm) {
    height_cm = Number(hCm[1]);
  } else {
    const hMeter = full.match(/(?:身高|净高)\s*[:：]?\s*1\.([5-9]\d?)/);
    if (hMeter) {
      const dec = hMeter[1].length === 1 ? `${hMeter[1]}0` : hMeter[1];
      height_cm = Number(`1${dec}`);
    }
  }

  // 学历
  const [edu_label, edu_level] = parseEdu(full);

  // 婚况
  let marital_status = "未注明";
  if (/离异带娃|离异有娃|离异有孩/.test(full)) marital_status = "离异带娃";
  else if (/离异|离婚/.test(full)) marital_status = "离异";
  else if (/丧偶/.test(full)) marital_status = "丧偶";
  else if (/未婚|单身/.test(full)) marital_status = "未婚";

  // 房车
  const hc = [];
  if (/有房有车|房车都有|房车全/.test(full)) hc.push("有房有车");
  else {
    if (/有房|已购房|自建房|全款房|按揭房/.test(full) && !/无房|没房/.test(full)) hc.push("有房");
    if (/有车|已购车|代步车/.test(full) && !/无车|没车/.test(full)) hc.push("有车");
  }
  const housing_car = hc.join(" / ");

  // 职业
  let occupation = "";
  const occM = full.match(
    /(?:职业|工作|从事)\s*[:：是为]?\s*([^\n，,。；;]{2,18})/
  ) || full.match(
    /(公务员|事业编|教师|医生|护士|程序员|工程师|设计师|会计|财务|厨师|创业|个体|经商|自由职业|国企|银行|警察|律师|销售|运营)/
  );
  if (occM) occupation = occM[1].trim();

  // 收入
  let income_label = "";
  const incM = full.match(/((?:月薪|月入|年薪|年入|收入)\s*[:：]?\s*\d+(?:\.\d+)?(?:\s*[-~到至]\s*\d+(?:\.\d+)?)?\s*(?:k|K|千|万|元)?)/);
  if (incM) income_label = incM[1].trim();

  // 择偶要求
  let mate_req = "";
  const reqM = full.match(/(?:择偶(?:要求|条件|标准)?|希望(?:对方|遇见|找个?)|想找(?:一个|个)?|要求)\s*[:：]?\s*([^\n。！？!?]{4,120})/);
  if (reqM) mate_req = reqM[0].trim();

  const district = detectDistrictFromText(full, city, cityCounties);
  const { birth_year: normBy, age: normAge } = normalizeBirthYearAndAge(birth_year, age);

  const signalCount = [
    gender !== "U",
    Boolean(normBy || normAge),
    Boolean(height_cm),
    edu_level > 0,
    Boolean(occupation),
    Boolean(housing_car),
    Boolean(mate_req),
    marital_status !== "未注明",
  ].filter(Boolean).length;

  return {
    gender,
    birth_year: normBy,
    age: normAge,
    height_cm,
    edu_level,
    edu_label,
    occupation,
    income_label,
    marital_status,
    housing_car,
    district,
    mate_req,
    signalCount,
  };
}

export async function crawlDiscuzForum({
  seedUrl,
  city,
  cityCounties = [],
  siteName = "",
  pageNo = 1,
  maxThreads = 10,
  fetchFn = null,
  timeoutMs = 6500,
} = {}) {
  const normCity = normalizeCityName(city);
  const disabledReason = getDisabledCrawlReason(seedUrl);
  if (disabledReason) {
    return {
      ok: false,
      candidates: [],
      pages_fetched: 0,
      threads_fetched: 0,
      expired_skipped: 0,
      urls_tried: [],
      skipped_reason: disabledReason,
      diagnostic: disabledReason,
    };
  }
  if (!seedUrl || isBlockedCommercialOrPseudoUrl(seedUrl)) {
    return {
      ok: false,
      candidates: [],
      pages_fetched: 0,
      threads_fetched: 0,
      expired_skipped: 0,
      urls_tried: [],
      diagnostic: "invalid_or_blocked_seed",
    };
  }

  let listUrl = seedUrl;
  if (pageNo > 1) {
    if (/forum-(\d+)-\d+\.html/i.test(seedUrl)) {
      listUrl = seedUrl.replace(/(forum-\d+-)\d+(\.html)/i, `$1${pageNo}$2`);
    } else {
      try {
        const u = new URL(seedUrl);
        u.searchParams.set("page", String(pageNo));
        listUrl = u.href;
      } catch (_) {}
    }
  }

  const urls_tried = [listUrl];
  const listRes = await fetchHtml(listUrl, { timeoutMs, fetchFn });
  if (!listRes.ok || !listRes.html) {
    return {
      ok: false,
      candidates: [],
      pages_fetched: 0,
      threads_fetched: 0,
      expired_skipped: 0,
      urls_tried,
      diagnostic: listRes.error || "list_fetch_failed",
    };
  }

  const nowDate = new Date();
  const threadStubs = [];
  let expired_skipped = 0;

  // 严格只解析 normalthread_（自动跳过 stickthread_ 置顶公告/广告）
  const tbodyRe = /<tbody[^>]*id=["']normalthread_(\d+)["'][^>]*>([\s\S]*?)<\/tbody>/gi;
  let m;
  while ((m = tbodyRe.exec(listRes.html)) !== null) {
    const tid = m[1];
    const block = m[2];

    const titleA = block.match(/<a[^>]*href=["']([^"']+)["'][^>]*class=["'][^"']*xst[^"']*["'][^>]*>([\s\S]*?)<\/a>/i)
      || block.match(/<a[^>]*class=["'][^"']*xst[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!titleA) continue;

    const hrefRaw = titleA[1];
    const title = stripTags(titleA[2]).replace(/\s+/g, " ").trim();
    if (!title || title.length < 2 || DISCUZ_EXCLUDE_TITLE_RE.test(title)) continue;

    // 关键合规：只读取首个 <td class="by">（发帖作者与发帖日期单元格），绝不读取侧栏或最后回复日期
    const firstByCell = (block.match(/<td[^>]*class=["']by["'][^>]*>([\s\S]*?)<\/td>/i) || [])[1] || "";
    const authorM = firstByCell.match(/<cite[^>]*>([\s\S]*?)<\/cite>/i);
    const author = authorM ? stripTags(authorM[1]).trim() : "";

    const emHtml = (firstByCell.match(/<em[^>]*>([\s\S]*?)<\/em>/i) || [])[1] || "";
    const titleDateM = emHtml.match(/title=["']([^"']+)["']/i);
    const rawDateStr = titleDateM ? titleDateM[1] : stripTags(emHtml);
    const post_date = parseDateToIso(rawDateStr, nowDate);

    if (post_date && isExpiredDate(post_date)) {
      expired_skipped += 1;
      continue;
    }

    const threadUrl = resolveUrl(hrefRaw, listRes.url || listUrl);
    if (!threadUrl) continue;

    threadStubs.push({ tid, title, author, post_date, threadUrl });
  }

  // 优先选择带明显征婚/相亲特征的帖子进入正文抓取
  const scoredStubs = threadStubs
    .map((s) => {
      const hasPersonHint =
        /(?:征婚|相亲|找对象|寻缘|单身|未婚|离异|男|女|\d{2}年|\d{2}岁|1[5-9]\d|身高|有房|有车|找男友|找女友|找媳妇|找老公|伴侣)/.test(
          s.title
        );
      return { ...s, priority: hasPersonHint ? 2 : 1 };
    })
    .sort((a, b) => b.priority - a.priority)
    .slice(0, Math.max(1, Math.min(20, maxThreads)));

  let threads_fetched = 0;
  const candidates = [];
  const platformName = siteName || `本地Discuz论坛(${new URL(listRes.url || listUrl).hostname})`;

  await runWithConcurrency(
    scoredStubs,
    3,
    async (stub) => {
      const tRes = await fetchHtml(stub.threadUrl, { timeoutMs, fetchFn });
      if (!tRes.ok || !tRes.html) return;
      threads_fetched += 1;

      // 提取一楼正文 <td class="t_f">
      const tfM = tRes.html.match(/<td[^>]*class=["'][^"']*\bt_f\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i);
      let bodyText = tfM ? stripTags(tfM[1]) : "";
      bodyText = bodyText
        .replace(/本帖最后由[\s\S]{0,40}编辑/g, "")
        .replace(/来自:\s*(?:iPhone|Android|手机)客户端/gi, "")
        .replace(/\s+/g, " ")
        .trim();

      // 若列表页未提取到发帖日期，从一楼 authi 中补提（依然只看楼主发表时间）
      let postDate = stub.post_date;
      if (!postDate) {
        const firstAuthi = (tRes.html.match(/<em[^>]*id=["']authorposton\d+["'][^>]*>([\s\S]*?)<\/em>/i) || [])[1] || "";
        const spanT = (firstAuthi.match(/title=["']([^"']+)["']/i) || [])[1] || stripTags(firstAuthi);
        postDate = parseDateToIso(spanT, nowDate);
        if (postDate && isExpiredDate(postDate)) {
          expired_skipped += 1;
          return;
        }
      }

      const extracted = extractPersonFieldsFromFreeText(stub.title, bodyText, {
        city: normCity,
        cityCounties,
      });

      // 排除纯灌水/吐槽贴（至少需要 2 个有效人物/征婚特征，或标题含明确征婚词且有 1 个特征）
      const explicitDatingTitle = /(?:征婚|相亲|找对象|寻缘|找男友|找女友|找媳妇|找老公|帮.{1,3}征婚)/.test(stub.title);
      if (extracted.signalCount < 2 && !(explicitDatingTitle && extracted.signalCount >= 1 && bodyText.length >= 15)) {
        return;
      }

      const defaultDistrict =
        extracted.district || detectDistrictFromText(`${siteName} ${stub.title} ${bodyText}`, normCity, cityCounties);

      candidates.push(
        buildCandidate({
          nickname: stub.author || `论坛发帖人#${stub.tid}`,
          gender: extracted.gender,
          birth_year: extracted.birth_year,
          age: extracted.age,
          height_cm: extracted.height_cm,
          edu_level: extracted.edu_level,
          edu_label: extracted.edu_label,
          occupation: extracted.occupation,
          income_label: extracted.income_label,
          marital_status: extracted.marital_status,
          housing_car: extracted.housing_car,
          city: normCity,
          district: defaultDistrict,
          self_intro: `${stub.title}${bodyText ? `：${bodyText}` : ""}`,
          mate_req: extracted.mate_req,
          source_platform: platformName,
          source_url: stub.threadUrl,
          source_tier: "T1",
          source_kind: "discuz",
          post_date: postDate,
          has_photo: tfM ? detectHasRealPhoto(tfM[1]) : 0,
          raw_text: `${stub.title}\n${bodyText}`,
        })
      );
    },
    380
  );

  return {
    ok: candidates.length > 0,
    candidates,
    pages_fetched: 1,
    threads_fetched,
    expired_skipped,
    urls_tried,
    diagnostic: `stubs=${threadStubs.length}, fetched=${threads_fetched}, expired=${expired_skipped}, parsed=${candidates.length}`,
  };
}

// 5.5 城市中国 CCOO (/xqjy/) 与 junlian.me — V5.18.0 已停采（WAF 403 且禁止假锚点 #uid=，保留导出签名平滑返回空候选）
export async function crawlCcooPortal({
  seedUrl = "",
  city = "",
  cityCounties = [],
  siteName = "",
  pageNo = 1,
  fetchFn = null,
  timeoutMs = 6500,
} = {}) {
  void seedUrl;
  void city;
  void cityCounties;
  void siteName;
  void pageNo;
  void fetchFn;
  void timeoutMs;
  return {
    ok: false,
    candidates: [],
    pages_fetched: 0,
    fetches_used: 0,
    urls_tried: [],
    skipped_reason: "ccoo_waf_403_disabled",
    diagnostic: "ccoo_waf_403_disabled",
  };
}

// 5.6 择爱 CMS 仅首页公开卡片轻采（严禁请求 /user/ 登录墙）
export async function crawlZeaiHomepage({
  seedUrl,
  city,
  cityCounties = [],
  siteName = "",
  fetchFn = null,
  timeoutMs = 6000,
} = {}) {
  const normCity = normalizeCityName(city);
  const disabledReason = getDisabledCrawlReason(seedUrl);
  if (disabledReason) {
    return { ok: false, candidates: [], pages_fetched: 0, urls_tried: [], skipped_reason: disabledReason, diagnostic: disabledReason };
  }
  if (!seedUrl || isBlockedCommercialOrPseudoUrl(seedUrl)) {
    return { ok: false, candidates: [], pages_fetched: 0, urls_tried: [], diagnostic: "invalid_or_blocked_seed" };
  }
  // 严禁访问 /user/ 登录墙路径
  if (/\/user(?:\/|$|\?)/i.test(seedUrl)) {
    return { ok: false, candidates: [], pages_fetched: 0, urls_tried: [], diagnostic: "blocked_login_wall_path" };
  }

  const urls_tried = [seedUrl];
  const res = await fetchHtml(seedUrl, { timeoutMs, fetchFn });
  if (!res.ok || !res.html) {
    return { ok: false, candidates: [], pages_fetched: 0, urls_tried, diagnostic: res.error || "fetch_failed" };
  }

  const html = res.html;
  const finalUrl = res.url || seedUrl;
  const platformName = siteName || `择爱本地相亲网(${new URL(finalUrl).hostname})`;
  const candidates = [];
  const seen = new Set();

  // 择爱首页常见卡片：<li ...> 或 <a ...> 包含年龄/身高/学历/性别类（sex1 男 / sex2 女）
  const blockRe = /<(?:li|dl|div)[^>]*class=["'][^"']*(?:ulist|u_list|user_list|member|item|li_box)[^"']*["'][^>]*>([\s\S]{30,1200}?)<\/(?:li|dl|div)>/gi;
  let m;
  while ((m = blockRe.exec(html)) !== null) {
    const block = m[1];
    const text = stripTags(block).replace(/\s+/g, " ").trim();
    if (!/\d{2}\s*岁|19[789]\d|200\d|1[5-9]\d\s*cm/i.test(text)) continue;

    let gender = "U";
    if (/sex2|icon-nv|female|女/.test(block)) gender = "F";
    else if (/sex1|icon-nan|male|男/.test(block)) gender = "M";

    const extracted = extractPersonFieldsFromFreeText("", text, { city: normCity, cityCounties });
    if (extracted.signalCount < 2) continue;

    const nickM = block.match(/<(?:h[3-5]|b|strong|em|span)[^>]*class=["'][^"']*(?:name|nick|title)[^"']*["'][^>]*>([\s\S]*?)<\/(?:h[3-5]|b|strong|em|span)>/i);
    const nickname = nickM ? stripTags(nickM[1]).trim() : text.split(/\s+/)[0]?.slice(0, 16) || "本地嘉宾";
    const key = `${nickname}_${extracted.age}_${extracted.height_cm}`;
    if (seen.has(key)) continue;
    seen.add(key);

    candidates.push(
      buildCandidate({
        nickname,
        gender: gender !== "U" ? gender : extracted.gender,
        birth_year: extracted.birth_year,
        age: extracted.age,
        height_cm: extracted.height_cm,
        edu_level: extracted.edu_level,
        edu_label: extracted.edu_label,
        occupation: extracted.occupation,
        income_label: extracted.income_label,
        marital_status: extracted.marital_status,
        housing_car: extracted.housing_car,
        city: normCity,
        district: extracted.district,
        self_intro: text.slice(0, 200),
        mate_req: extracted.mate_req,
        source_platform: platformName,
        source_url: finalUrl,
        source_tier: "T1",
        source_kind: "zeai",
        post_date: null,
        has_photo: detectHasRealPhoto(block),
        raw_text: text,
      })
    );
    if (candidates.length >= 30) break;
  }

  return {
    ok: candidates.length > 0,
    candidates,
    pages_fetched: 1,
    urls_tried,
    diagnostic: `parsed=${candidates.length}`,
  };
}

// 5.7 通用卡片/列表页兜底解析器（用于 L3 发现的非标准本地相亲页）
export async function crawlGenericCardPage({
  seedUrl,
  city,
  cityCounties = [],
  siteName = "",
  fetchFn = null,
  timeoutMs = 6000,
} = {}) {
  const normCity = normalizeCityName(city);
  const disabledReason = getDisabledCrawlReason(seedUrl);
  if (disabledReason) {
    return { ok: false, candidates: [], pages_fetched: 0, urls_tried: [], skipped_reason: disabledReason, diagnostic: disabledReason };
  }
  if (!seedUrl || isBlockedCommercialOrPseudoUrl(seedUrl)) {
    return { ok: false, candidates: [], pages_fetched: 0, urls_tried: [], diagnostic: "invalid_or_blocked_seed" };
  }

  const urls_tried = [seedUrl];
  const res = await fetchHtml(seedUrl, { timeoutMs, fetchFn });
  if (!res.ok || !res.html) {
    return { ok: false, candidates: [], pages_fetched: 0, urls_tried, diagnostic: res.error || "fetch_failed" };
  }

  const redirectedDisabled = getDisabledCrawlReason(res.url || seedUrl);
  if (redirectedDisabled) {
    return { ok: false, candidates: [], pages_fetched: 0, urls_tried, skipped_reason: redirectedDisabled, diagnostic: redirectedDisabled };
  }

  // 若命中已知 CMS 指纹，自动转交专用解析器
  const cms = detectCmsType(res.html, res.url || seedUrl);
  if (cms.confidence >= 0.75) {
    if (cms.cms_type === "kuaimi") {
      return crawlKuaimiSite({
        seedUrl: cms.listUrl || res.url || seedUrl,
        city: normCity,
        cityCounties,
        siteName,
        maxPages: 1,
        fetchDetails: true,
        maxDetails: 6,
        fetchFn,
        timeoutMs,
      });
    }
    if (cms.cms_type === "ccoo") {
      return crawlCcooPortal({ seedUrl: res.url || seedUrl, city: normCity, cityCounties, siteName, fetchFn, timeoutMs });
    }
    if (cms.cms_type === "discuz") {
      return crawlDiscuzForum({ seedUrl: res.url || seedUrl, city: normCity, cityCounties, siteName, maxThreads: 8, fetchFn, timeoutMs });
    }
    if (cms.cms_type === "zeai") {
      return crawlZeaiHomepage({ seedUrl: res.url || seedUrl, city: normCity, cityCounties, siteName, fetchFn, timeoutMs });
    }
  }

  const finalUrl = res.url || seedUrl;
  const platformName = siteName || `本地相亲页(${new URL(finalUrl).hostname})`;
  const candidates = [];
  const seen = new Set();

  const cardRe = /<(?:li|dl|article|tr|div)[^>]*class=["'][^"']*(?:card|item|member|user|list|profile|guest|xq|marry)[^"']*["'][^>]*>([\s\S]{25,1500}?)<\/(?:li|dl|article|tr|div)>/gi;
  let m;
  while ((m = cardRe.exec(res.html)) !== null) {
    const block = m[1];
    const text = stripTags(block).replace(/\s+/g, " ").trim();
    if (text.length < 12 || text.length > 900) continue;

    const extracted = extractPersonFieldsFromFreeText("", text, { city: normCity, cityCounties });
    if (extracted.signalCount < 2) continue;

    const postDate = parseDateToIso(text);
    if (postDate && isExpiredDate(postDate)) continue;

    const hrefM = block.match(/href=["']([^"']+)["']/i);
    const itemUrl = (hrefM ? resolveUrl(hrefM[1], finalUrl) : "") || finalUrl;
    if (isBlockedCommercialOrPseudoUrl(itemUrl) || getDisabledCrawlReason(itemUrl)) continue;

    const nickM = block.match(/<(?:h[2-5]|b|strong|a)[^>]*>([^<]{2,20})<\/(?:h[2-5]|b|strong|a)>/i);
    const nickname = nickM ? stripTags(nickM[1]).trim() : "本地嘉宾";

    const key = `${nickname}_${extracted.gender}_${extracted.age}_${extracted.height_cm}`;
    if (seen.has(key)) continue;
    seen.add(key);

    candidates.push(
      buildCandidate({
        nickname,
        gender: extracted.gender,
        birth_year: extracted.birth_year,
        age: extracted.age,
        height_cm: extracted.height_cm,
        edu_level: extracted.edu_level,
        edu_label: extracted.edu_label,
        occupation: extracted.occupation,
        income_label: extracted.income_label,
        marital_status: extracted.marital_status,
        housing_car: extracted.housing_car,
        city: normCity,
        district: extracted.district,
        self_intro: text.slice(0, 260),
        mate_req: extracted.mate_req,
        source_platform: platformName,
        source_url: itemUrl,
        source_tier: "T2",
        source_kind: "generic_card",
        post_date: postDate,
        has_photo: detectHasRealPhoto(block),
        raw_text: text,
      })
    );
    if (candidates.length >= 25) break;
  }

  return {
    ok: candidates.length > 0,
    candidates,
    pages_fetched: 1,
    urls_tried,
    diagnostic: `cms=${cms.cms_type}, parsed=${candidates.length}`,
  };
}

/* ==================== 6. 纯函数 CMS 指纹识别（供 L3 复用） ==================== */

export function detectKuaimiFingerprint(html, url = "") {
  const h = String(html || "");
  const u = String(url || "");
  let score = 0;
  if (/static\.kuaimi\.com|kmymfile\.ikuaimi\.com|kmsite-xq/i.test(h)) score += 0.55;
  if (/marryList\.html/i.test(u) || /marryList\.html/i.test(h)) score += 0.3;
  if (/marry-[a-f0-9]{16,32}\.html/i.test(h)) score += 0.3;
  if (/class=["'][^"']*ulist_dl/i.test(h) && /pop_jdchat/i.test(h)) score += 0.25;

  const confidence = Math.min(1, Number(score.toFixed(2)));
  const matched = confidence >= 0.5;
  let listUrl;
  if (matched && u) {
    try {
      const parsed = new URL(u);
      listUrl = `${parsed.origin}/marryList.html`;
    } catch (_) {}
  }
  return { matched, confidence, cms_type: "kuaimi", ...(listUrl ? { listUrl } : {}) };
}

export function detectDiscuzFingerprint(html, url = "") {
  const h = String(html || "");
  const u = String(url || "");
  let score = 0;
  if (/meta[^>]*name=["']generator["'][^>]*content=["'][^"']*Discuz/i.test(h)) score += 0.55;
  if (/discuz_uid|forum\.php\?mod=(?:viewthread|forumdisplay)/i.test(h)) score += 0.35;
  if (/id=["']normalthread_\d+["']/i.test(h)) score += 0.35;
  if (/forum-\d+-\d+\.html/i.test(u)) score += 0.25;

  const confidence = Math.min(1, Number(score.toFixed(2)));
  return { matched: confidence >= 0.5, confidence, cms_type: "discuz" };
}

export function detectCcooFingerprint(html, url = "") {
  const h = String(html || "");
  const u = String(url || "");
  let score = 0;
  if (/\.ccoo\.cn|junlian\.me/i.test(u) || /pccoo\.cn|ccoo\.cn|junlian\.me/i.test(h)) score += 0.55;
  if (/\/xqjy(?:\/|$)/i.test(u) || /\/xqjy\//i.test(h)) score += 0.25;
  if (/class=["'][^"']*hovbox/i.test(h) && /icon-x(?:nan|nv)/i.test(h)) score += 0.35;

  const confidence = Math.min(1, Number(score.toFixed(2)));
  return { matched: confidence >= 0.5, confidence, cms_type: "ccoo" };
}

export function detectZeaiFingerprint(html, url = "") {
  const h = String(html || "");
  const u = String(url || "");
  let score = 0;
  if (/zeai\.cn|zeai_cn|www\.zeai\.cn/i.test(h)) score += 0.55;
  if (/zeai\.js|zeai_div|zeai_box|ZEAI/i.test(h)) score += 0.35;
  if (/\/p\/u\.php|\/m\/u\.php/i.test(h) || /\/p\/u\.php/i.test(u)) score += 0.25;

  const confidence = Math.min(1, Number(score.toFixed(2)));
  return { matched: confidence >= 0.5, confidence, cms_type: "zeai" };
}

export function detectCmsType(html, url = "") {
  const results = [
    detectKuaimiFingerprint(html, url),
    detectDiscuzFingerprint(html, url),
    detectCcooFingerprint(html, url),
    detectZeaiFingerprint(html, url),
  ].sort((a, b) => b.confidence - a.confidence);

  const best = results[0];
  if (best && best.matched) {
    return {
      cms_type: best.cms_type,
      confidence: best.confidence,
      ...(best.listUrl ? { listUrl: best.listUrl } : {}),
    };
  }
  return { cms_type: "unknown", confidence: best ? best.confidence : 0 };
}
