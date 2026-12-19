// 寻缘雷达 MatchRadar V5.8.0 — 外部简介粘贴入口、0 Token 本地结构化解析与可选 AI 补全 (ES Module)
// 隐私承诺：所有外部导入档案仅保存在本机浏览器 localStorage (`mr_external_candidates_v1`)，
// 不上传公共数据库、不抓存任何照片，并原生接入详情抽屉、AI 背调与横向 PK 对比台。

import {
  COMMON_CITIES_EXPORT,
  CURRENT_YEAR,
  EDU_LABELS,
  maskSensitiveText,
} from "./engine.mjs";
import {
  extractJsonFromModelText,
  getAiEngineStatus,
  invokeClarvyPlatformModel,
} from "./clarvy-ai.mjs";

export const EXTERNAL_CANDIDATES_LS_KEY = "mr_external_candidates_v1";

export const EXTERNAL_PLATFORMS = [
  "二狗",
  "青藤之恋",
  "过早客",
  "小红书",
  "工会·校友会",
  "亲友介绍",
];

const VERIFIED_EXTERNAL_PLATFORMS = new Set(["二狗", "青藤之恋", "工会·校友会"]);

export const WUHAN_DEMO_PROFILE = {
  source_platform: "二狗",
  city: "武汉",
  raw_text: [
    "95年女生，身高165cm，体重98斤，华中科技大学硕士毕业，目前在武汉光谷一家互联网大厂做产品经理，年薪30万左右，已在光谷东购置两居室、有代步车，未婚，老家湖北宜昌。",
    "性格偏温和独立，平时喜欢打羽毛球、周末东湖绿道骑行、偶尔自己做饭看展，不抽烟不泡吧，作息规律。",
    "择偶要求：希望对方89-96年之间，身高174cm以上，本科及以上学历，在武汉稳定工作（光谷/武昌/汉口均可），未婚、情绪稳定有责任感、不抽烟，三观合拍能一起沟通生活。",
  ].join("\n"),
};

const WUHAN_DISTRICTS = [
  "东湖高新",
  "光谷东",
  "光谷",
  "武昌",
  "洪山",
  "江汉",
  "江岸",
  "汉阳",
  "硚口",
  "青山",
  "东西湖",
  "江夏",
  "黄陂",
  "蔡甸",
  "新洲",
  "汉南",
  "经开区",
  "沌口",
  "汉口",
];

const KNOWN_CITIES = Array.from(
  new Set([
    "武汉",
    "杭州",
    "北京",
    "上海",
    "广州",
    "深圳",
    "成都",
    "温州",
    "南京",
    "苏州",
    "重庆",
    "西安",
    "长沙",
    "郑州",
    "合肥",
    "天津",
    "青岛",
    "宁波",
    "无锡",
    "厦门",
    "福州",
    "济南",
    "沈阳",
    "大连",
    "哈尔滨",
    "昆明",
    "贵阳",
    "南昌",
    "太原",
    "石家庄",
    "长春",
    "南宁",
    "兰州",
    "海口",
    "嘉兴",
    "绍兴",
    "常州",
    "金华",
    "台州",
    "南通",
    "徐州",
    "芜湖",
    "绵阳",
    "泉州",
    "洛阳",
    "烟台",
    "威海",
    "宜昌",
    "桂林",
    "大理",
    "保定",
    ...(Array.isArray(COMMON_CITIES_EXPORT) ? COMMON_CITIES_EXPORT : []),
  ])
);

const EDU_LEVEL_MAP = {
  博士: 5,
  硕士: 4,
  研究生: 4,
  本科: 3,
  大专: 2,
  专科: 2,
  高中及以下: 1,
  高中: 1,
  未注明: 0,
};

function simpleHash36(str) {
  let h = 2166136261;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).padStart(7, "0");
}

function cleanVal(val, maxLen = 120) {
  const s = String(val ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();
  if (!s) return "";
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function splitSelfAndReq(text) {
  const cleaned = String(text || "").replace(/\r\n?/g, "\n").trim();
  if (!cleaned) return { selfPart: "", reqPart: "" };

  const reqRe =
    /(?:^|\n|\s|[。；;！!])\s*(?:【?\s*(?:择偶要求|择偶标准|择偶期待|期望对象|理想型|对另一半(?:的)?(?:要求|期待)?|希望对方|希望你|关于你|寻找这样的你|要求如下|期待对方)\s*】?\s*[:：]?)/i;
  const m = cleaned.match(reqRe);
  if (m && typeof m.index === "number") {
    const idx = m.index;
    const selfPart = cleaned.slice(0, idx).trim();
    const reqPart = cleaned
      .slice(idx + m[0].length)
      .replace(/^[:：\s，,。；;]+/, "")
      .trim();
    return {
      selfPart: selfPart || cleaned,
      reqPart,
    };
  }
  return { selfPart: cleaned, reqPart: "" };
}

function parseGenderFromSelf(selfPart, fullText) {
  const s = String(selfPart || "");
  const explicitLine = s.match(/性别\s*[:：]\s*(女|男|女生|男生|小姐姐|小哥哥|女士|先生|F|M)/i);
  if (explicitLine) {
    return /女|小姐姐|女士|F/i.test(explicitLine[1]) ? "F" : "M";
  }

  const head = s.slice(0, 140);
  const fScore =
    (head.match(/女生|女嘉宾|小姐姐|女士|妹子|菇凉|女孩|♀|(?:\d{2}年|\d{2}岁|\d{2}后)\s*女|女\s*[,，/·\s]/g) || []).length +
    (/(?:^|[\s，,。、·])女(?:生|士|孩|嘉宾)?(?:[\s，,。、·]|$)/.test(head) ? 2 : 0);
  const mScore =
    (head.match(/男生|男嘉宾|小哥哥|男士|先生|男孩|♂|(?:\d{2}年|\d{2}岁|\d{2}后)\s*男|男\s*[,，/·\s]/g) || []).length +
    (/(?:^|[\s，,。、·])男(?:生|士|孩|嘉宾)?(?:[\s，,。、·]|$)/.test(head) ? 2 : 0);

  if (fScore > mScore) return "F";
  if (mScore > fScore) return "M";

  // 反向根据择偶要求中的对象性别做辅助推断
  const reqOnly = String(fullText || "").slice(s.length);
  if (/希望(?:男方|他|男生|小哥哥)|找(?:个|一位)?(?:靠谱)?男生|身高17[5-9]|身高18\d/.test(reqOnly)) return "F";
  if (/希望(?:女方|她|女生|小姐姐)|找(?:个|一位)?(?:温柔)?女生/.test(reqOnly)) return "M";
  return "U";
}

function parseBirthYearAndAge(selfPart) {
  const s = String(selfPart || "");
  let birthYear = null;
  let age = null;

  // 4位出生年
  const y4 = s.match(/(?:出生(?:年份)?\s*[:：]?\s*|生于\s*)?(19[6-9]\d|200[0-8])\s*(?:年|\.|-|\/|生)?/);
  if (y4) {
    const yr = Number(y4[1]);
    if (yr >= 1960 && yr <= 2008) birthYear = yr;
  }

  // 2位出生年（如 95年、92年生、00年）
  if (!birthYear) {
    const y2 = s.match(/(?:^|[\s，,。、/·：:（(])([789]\d|0[0-6])\s*年(?:生|出|女|男|小|的|[\s，,。、/·）)]|$)/);
    if (y2) {
      const two = Number(y2[1]);
      birthYear = two >= 50 ? 1900 + two : 2000 + two;
    }
  }

  // 明确岁数
  const ageM = s.match(/(?:年龄\s*[:：]?\s*)?([1-6]\d)\s*岁/);
  if (ageM) {
    const a = Number(ageM[1]);
    if (a >= 18 && a <= 65) age = a;
  }

  // 95后 / 90后 兜底
  if (!birthYear && !age) {
    const cohort = s.match(/(80|85|90|95|00)后/);
    if (cohort) {
      const map = { "80": 1982, "85": 1987, "90": 1992, "95": 1996, "00": 2001 };
      birthYear = map[cohort[1]] || null;
    }
  }

  if (birthYear && !age) {
    age = CURRENT_YEAR - birthYear;
  } else if (age && !birthYear) {
    birthYear = CURRENT_YEAR - age;
  }

  return {
    birth_year: birthYear && birthYear >= 1960 && birthYear <= 2008 ? birthYear : null,
    age: age && age >= 18 && age <= 68 ? age : null,
  };
}

function parseHeightAndWeight(selfPart, gender) {
  const s = String(selfPart || "");
  let heightCm = null;
  let weightKg = null;

  // 1) 明确身高：165cm / 身高165 / 1米65 / 1.65m
  const hExplicit =
    s.match(/身高\s*[:：]?\s*(1[4-9]\d|2[01]\d)(?:\s*(?:cm|厘米|公分))?/i) ||
    s.match(/(1[4-9]\d|2[01]\d)\s*(?:cm|厘米|公分)/i);
  if (hExplicit) {
    heightCm = Number(hExplicit[1]);
  } else {
    const hMeter = s.match(/(?:身高\s*[:：]?\s*)?1\s*(?:米|\.)\s*([4-9]\d)\s*(?:m|米)?/i);
    if (hMeter) {
      heightCm = 100 + Number(hMeter[1]);
    }
  }

  // 2) 明确体重（优先识别「斤」并自动折半转 kg！）
  const wJin = s.match(/(?:体重\s*[:：]?\s*)?(\d{2,3}(?:\.\d+)?)\s*斤/);
  if (wJin) {
    const jinVal = Number(wJin[1]);
    if (jinVal >= 65 && jinVal <= 280) {
      weightKg = Math.round(jinVal / 2);
    }
  }

  if (!weightKg) {
    const wKg = s.match(/(?:体重\s*[:：]?\s*)?(\d{2,3}(?:\.\d+)?)\s*(?:kg|公斤|千克)/i);
    if (wKg) {
      const kgVal = Number(wKg[1]);
      if (kgVal >= 35 && kgVal <= 150) {
        weightKg = Math.round(kgVal);
      }
    }
  }

  // 3) 复合简写如 165/98、165/49、身高体重：165-50
  const hwPair = s.match(/(?:^|[\s，,。、：:])(1[4-9]\d|2[01]\d)\s*[/\\\-]\s*(\d{2,3}(?:\.\d+)?)(?:\s*(斤|kg|公斤))?/i);
  if (hwPair) {
    const hVal = Number(hwPair[1]);
    const wRaw = Number(hwPair[2]);
    const unit = (hwPair[3] || "").toLowerCase();
    if (!heightCm && hVal >= 140 && hVal <= 215) heightCm = hVal;
    if (!weightKg && wRaw >= 35 && wRaw <= 260) {
      if (unit === "斤") {
        weightKg = Math.round(wRaw / 2);
      } else if (unit === "kg" || unit === "公斤") {
        weightKg = Math.round(wRaw);
      } else if (wRaw > 85 && (gender === "F" || wRaw >= 90)) {
        // 无单位且 >85（如女165/98 或 175/140），自动按斤折半
        weightKg = Math.round(wRaw / 2);
      } else if (wRaw >= 35 && wRaw <= 115) {
        weightKg = Math.round(wRaw);
      }
    }
  }

  // 4) 仅写「体重98」或「体重50」
  if (!weightKg) {
    const wBare = s.match(/体重\s*[:：]?\s*(\d{2,3}(?:\.\d+)?)(?!\s*(?:cm|厘米|岁|万|w))/i);
    if (wBare) {
      const val = Number(wBare[1]);
      if (val >= 85 && val <= 260) weightKg = Math.round(val / 2);
      else if (val >= 35 && val < 85) weightKg = Math.round(val);
    }
  }

  return {
    height_cm: heightCm && heightCm >= 140 && heightCm <= 215 ? Math.round(heightCm) : null,
    weight_kg: weightKg && weightKg >= 35 && weightKg <= 150 ? Math.round(weightKg) : null,
  };
}

function parseEducation(selfPart) {
  const s = String(selfPart || "");
  const lineM = s.match(/学历\s*[:：]?\s*(博士后|博士|硕士|研究生|本科|大专|专科|高中)/);
  const probe = lineM ? lineM[1] : s;

  if (/博士/.test(probe)) return { education: "博士", edu_level: 5 };
  if (/硕士|研究生|研[一二三]|MBA|MPA|EMBA|保研|硕博/.test(probe)) return { education: "硕士", edu_level: 4 };
  if (/本科|学士|一本|二本|985|211|双一流|统招本|大学毕业/.test(probe)) return { education: "本科", edu_level: 3 };
  if (/大专|专科/.test(probe)) return { education: "大专", edu_level: 2 };
  if (/高中|中专|职高/.test(probe)) return { education: "高中及以下", edu_level: 1 };
  return { education: "未注明", edu_level: 0 };
}

function parseCityAndDistrict(selfPart, defaultCity = "") {
  const s = String(selfPart || "");
  let city = "";
  let district = "";

  // 显式字段优先：现居/坐标/城市/工作地
  const explicitCityLine = s.match(/(?:现居|坐标|所在城市|城市|定居|工作地|常驻)\s*[:：]?\s*([^\n，,。；;]{2,18})/);
  const searchPool = explicitCityLine ? `${explicitCityLine[1]} ${s}` : s;

  for (const c of KNOWN_CITIES) {
    if (searchPool.includes(c)) {
      city = c;
      break;
    }
  }

  if (!city && defaultCity) {
    city = String(defaultCity).trim().replace(/市$/, "");
  }

  if (city === "武汉") {
    for (const d of WUHAN_DISTRICTS) {
      if (s.includes(d)) {
        district = d;
        break;
      }
    }
  }

  if (!district) {
    const dM = s.match(
      /(?:现居|坐标|住在|定居|在|位于)[^，,。；;\n]{0,6}?([\u4e00-\u9fa5]{2,4}(?:新区|高新区|经开区|区)|未来科技城|科技园|光谷东|光谷|张江|陆家嘴|亦庄)/
    );
    if (dM && dM[1] && !/小区|园区|社区|景区|地区/.test(dM[1])) {
      district = dM[1];
    }
  }

  return { city: city || "未注明", district };
}

function parseHometown(selfPart) {
  const s = String(selfPart || "");
  const m = s.match(/(?:籍贯|老家|家乡|户籍)\s*[:：]?\s*(?:是|在)?\s*([\u4e00-\u9fa5]{2,8})/);
  if (!m) return "";
  return m[1].replace(/[人，,。；;的].*$/, "").trim();
}

function parseOccupation(selfPart) {
  const s = String(selfPart || "");
  const isTizhi =
    /公务员|事业编|体制内|选调生|国企|央企|三甲|公立医院|高校|中学教师|小学教师|大学老师|研究所|科研院所|电网|烟草|省直|市直|机关/.test(s)
      ? 1
      : 0;

  const explicit = s.match(/(?:职业|工作|岗位|行业|单位)\s*[:：]\s*([^\n，,。；;]{2,26})/);
  if (explicit) {
    return { occupation: cleanVal(explicit[1], 28), is_tizhi: isTizhi };
  }

  const workPhrase = s.match(
    /(?:目前在|现就职于|在|任职于|从事)([^\n，,。；;]{2,24}?(?:产品经理|程序员|研发|工程师|算法|架构师|设计师|运营|教师|老师|医生|医师|护士|公务员|事业编|选调生|律师|法务|会计|审计|财务|金融|银行|券商|投行|咨询|科研|研究员|经理|主管|顾问|创业|自由职业|编辑|策划|销售|人力|HR))/i
  );
  if (workPhrase) {
    const cleaned = workPhrase[1]
      .replace(/^(?:武汉|杭州|北京|上海|广州|深圳|成都|温州)?(?:光谷|武昌|洪山|南山|福田|海淀|朝阳|张江|滨江|余杭)?(?:一家|某|大型)?/, "")
      .replace(/做|担任|任/g, "")
      .trim();
    return { occupation: cleanVal(cleaned, 26), is_tizhi: isTizhi };
  }

  const kwMatch = s.match(
    /(互联网大厂[^\n，,。；;]{0,8}|产品经理|软件工程师|算法工程师|研发工程师|程序员|三甲医院医生|医生|护士|高校教师|教师|老师|公务员|事业编|国企[^\n，,。；;]{0,8}|央企[^\n，,。；;]{0,8}|金融从业|银行[^\n，,。；;]{0,6}|律师|法务|注册会计师|会计|审计|设计师|新媒体运营|科研人员|创业者)/
  );
  if (kwMatch) {
    return { occupation: cleanVal(kwMatch[1], 26), is_tizhi: isTizhi };
  }

  return { occupation: "", is_tizhi: isTizhi };
}

function parseIncome(selfPart) {
  const s = String(selfPart || "");
  // 年薪/年入范围：25-30万 / 年薪30w / 税后35万 / 年入20个
  const annualRange = s.match(
    /(?:年薪|年收入|年入|年总包|税前|税后|收入)\s*[:：]?\s*(?:约|大概|大约)?\s*(\d+(?:\.\d+)?)\s*(?:[-~～至到]\s*(\d+(?:\.\d+)?))?\s*(?:万|w|W|个)(?:\+|以上|左右)?/
  );
  if (annualRange) {
    const a = Number(annualRange[1]);
    const b = annualRange[2] ? Number(annualRange[2]) : null;
    if (a >= 3 && a <= 500) {
      const avg = b && b >= a && b <= 600 ? Math.round(((a + b) / 2) * 10) / 10 : a;
      const txt = b ? `${a}-${b}万/年` : `${a}万/年`;
      return { income_text: txt, income_annual_wan: avg };
    }
  }

  // 月薪/月入
  const monthlyW = s.match(/(?:月薪|月收入|月入)\s*[:：]?\s*(?:约)?\s*(\d+(?:\.\d+)?)\s*(?:[-~～至]\s*(\d+(?:\.\d+)?))?\s*(?:万|w|W)/);
  if (monthlyW) {
    const a = Number(monthlyW[1]);
    const b = monthlyW[2] ? Number(monthlyW[2]) : a;
    const annual = Math.round(((a + b) / 2) * 12 * 10) / 10;
    if (annual >= 3 && annual <= 500) {
      return { income_text: `约 ${annual}万/年`, income_annual_wan: annual };
    }
  }

  const monthlyK = s.match(/(?:月薪|月收入|月入)\s*[:：]?\s*(?:约)?\s*(\d{1,2}(?:\.\d+)?)\s*(?:k|K|千)/);
  if (monthlyK) {
    const k = Number(monthlyK[1]);
    const annual = Math.round(((k * 12) / 10) * 10) / 10;
    if (annual >= 3 && annual <= 500) {
      return { income_text: `约 ${annual}万/年`, income_annual_wan: annual };
    }
  }

  const bareW = s.match(/(\d{2,3})\s*(?:w|W|万)\s*(?:\/年|一年|年薪|左右)/);
  if (bareW) {
    const v = Number(bareW[1]);
    if (v >= 5 && v <= 500) {
      return { income_text: `${v}万/年`, income_annual_wan: v };
    }
  }

  return { income_text: "", income_annual_wan: null };
}

function parseHousingCar(selfPart) {
  const s = String(selfPart || "");
  const explicit = s.match(/(?:房车情况|房车|资产情况)\s*[:：]\s*([^\n，,。；;]{2,24})/);
  if (explicit) return cleanVal(explicit[1], 28);

  const parts = [];
  if (/无房|暂未购房|未买房|没买房|租房/.test(s)) {
    parts.push("暂未购房");
  } else if (/已购(?:房|置)|已买房|买了(?:房|一套|两居|三居|小套)|有房|全款房|按揭房|独立购房|购置.{0,4}(?:房|两居|三居)/.test(s)) {
    parts.push("已购房");
  }

  if (/无车|没车|暂未购车/.test(s)) {
    parts.push("无车");
  } else if (/有车|代步车|已购车|买了车|开车通勤/.test(s)) {
    parts.push("有车");
  }

  return parts.join(" · ");
}

function parseMaritalStatus(selfPart) {
  const s = String(selfPart || "");
  if (/离异带娃|离异有孩|离异带一/.test(s)) return "离异带娃";
  if (/离异未育|离异无孩|短婚未育/.test(s)) return "离异未育";
  if (/离异/.test(s)) return "离异";
  if (/丧偶/.test(s)) return "丧偶";
  if (/未婚|母单|单身未婚|从未结过婚/.test(s)) return "未婚";
  return "未婚";
}

function extractAutoNickname(selfPart, parsed) {
  const s = String(selfPart || "");
  const nickM = s.match(/(?:昵称|称呼|姓名|网名|ID|编号)\s*[:：]\s*([^\n，,。；;]{1,14})/i);
  if (nickM && nickM[1].trim()) {
    return cleanVal(nickM[1], 18);
  }
  const bits = [];
  if (parsed.city && parsed.city !== "未注明") {
    bits.push(parsed.district ? `${parsed.city}·${parsed.district}` : parsed.city);
  }
  if (parsed.birth_year) bits.push(`${String(parsed.birth_year).slice(-2)}年`);
  else if (parsed.age) bits.push(`${parsed.age}岁`);
  if (parsed.occupation) bits.push(parsed.occupation.slice(0, 8));
  else if (parsed.education && parsed.education !== "未注明") bits.push(parsed.education);
  const gTxt = parsed.gender === "F" ? "女嘉宾" : parsed.gender === "M" ? "男嘉宾" : "嘉宾";
  return bits.length ? `${bits.join(" ")} ${gTxt}` : `外部导入${gTxt}`;
}

export function parseExternalProfileText(rawText, { defaultCity = "", sourcePlatform = "二狗" } = {}) {
  const maskedFull = maskSensitiveText(String(rawText || "").trim());
  const { selfPart, reqPart } = splitSelfAndReq(maskedFull);
  const gender = parseGenderFromSelf(selfPart, maskedFull);
  const { birth_year, age } = parseBirthYearAndAge(selfPart);
  const { height_cm, weight_kg } = parseHeightAndWeight(selfPart, gender);
  const { education, edu_level } = parseEducation(selfPart);
  const { city, district } = parseCityAndDistrict(selfPart, defaultCity);
  const hometown = parseHometown(selfPart);
  const { occupation, is_tizhi } = parseOccupation(selfPart);
  const { income_text, income_annual_wan } = parseIncome(selfPart);
  const housing_car = parseHousingCar(selfPart);
  const marital_status = parseMaritalStatus(selfPart);

  const parsed = {
    source_platform_key: sourcePlatform || "二狗",
    code_name: "",
    gender,
    birth_year,
    age,
    city,
    district,
    height_cm,
    weight_kg,
    education,
    edu_level,
    occupation,
    is_tizhi,
    income_text,
    income_annual_wan,
    housing_car,
    marital_status,
    hometown,
    self_intro: cleanVal(selfPart, 1200),
    req_raw: cleanVal(reqPart, 800),
    raw_masked: cleanVal(maskedFull, 2000),
  };

  parsed.code_name = extractAutoNickname(selfPart, parsed);
  return parsed;
}

export async function enrichExternalProfileWithAi(rawText, currentFields = {}, { sourcePlatform = "二狗", city = "" } = {}) {
  const aiStatus = getAiEngineStatus();
  if (!aiStatus.ready) {
    return {
      ok: false,
      unauthorized: true,
      error: "当前未授权从简 AI，已由本地 0 Token 规则引擎完成结构化解析。",
      fields: currentFields,
      tokens: 0,
    };
  }

  const maskedText = maskSensitiveText(String(rawText || "").trim()).slice(0, 2200);
  if (!maskedText) {
    return {
      ok: false,
      error: "请先粘贴文字简介再启用 AI 智能补全。",
      fields: currentFields,
      tokens: 0,
    };
  }

  const prompt = [
    "请将用户粘贴的外部相亲/交友文字简介解析为严谨结构化 JSON，仅补全文本中明确或合理隐含的字段，严禁编造不存在的信息。",
    `当前来源平台：${sourcePlatform || "外部平台"}；默认城市参考：${city || currentFields.city || "未注明"}；当前年份：${CURRENT_YEAR}。`,
    "规则：",
    "1. 体重单位必须统一为 kg（若原文写「斤」，必须除以 2 四舍五入为 kg）。",
    "2. 严禁输出任何手机号、微信号、QQ号、邮箱或身份证号。",
    "3. gender 仅限 \"F\" / \"M\" / \"U\"；education 仅限 \"博士\" / \"硕士\" / \"本科\" / \"大专\" / \"高中及以下\" / \"未注明\"。",
    "4. self_intro 为脱敏精炼个人简介；req_raw 为择偶要求；未提及字段填 null 或 \"\"。",
    "",
    "仅输出单个 JSON 对象（```json { ... } ```）：",
    '{"code_name":"","gender":"F","birth_year":1995,"age":31,"city":"武汉","district":"光谷","height_cm":165,"weight_kg":49,"education":"硕士","occupation":"互联网产品经理","is_tizhi":0,"income_text":"30万/年","income_annual_wan":30,"housing_car":"已购房 · 有车","marital_status":"未婚","hometown":"湖北宜昌","self_intro":"","req_raw":"","tags":["标签1","标签2"]}',
    "",
    "原始脱敏简介：",
    maskedText,
  ].join("\n");

  try {
    const res = await invokeClarvyPlatformModel({
      prompt,
      system: "你是寻缘雷达单人外部简介结构化解析助手，严格输出合法 JSON，体重自动将斤折半转 kg，绝不编造字段，绝不输出私人联系方式。",
      expectedAction: "external_profile_extract",
      taskTier: "fast",
      maxTokens: 900,
    });

    if (!res || !res.ok) {
      return {
        ok: false,
        authExpired: Boolean(res?.authExpired || res?.status === 401),
        status: res?.status || 0,
        error: res?.error || "AI 智能补全暂未返回结果，本地解析字段已保留。",
        fields: currentFields,
        tokens: 0,
      };
    }

    const parsed = extractJsonFromModelText(res.text || "");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        ok: false,
        error: "AI 返回内容格式异常，已保留本地解析结果。",
        fields: currentFields,
        tokens: Number(res.tokens || res.usage?.total_tokens || 0),
      };
    }

    const merged = { ...currentFields };
    if (parsed.code_name && String(parsed.code_name).trim()) {
      merged.code_name = cleanVal(parsed.code_name, 26);
    }
    if (["F", "M", "U"].includes(String(parsed.gender || "").toUpperCase())) {
      const g = String(parsed.gender).toUpperCase();
      if (g !== "U" || !merged.gender) merged.gender = g;
    }
    const by = Number(parsed.birth_year);
    if (Number.isFinite(by) && by >= 1960 && by <= 2008) {
      merged.birth_year = Math.round(by);
      merged.age = CURRENT_YEAR - merged.birth_year;
    } else {
      const ag = Number(parsed.age);
      if (Number.isFinite(ag) && ag >= 18 && ag <= 68) {
        merged.age = Math.round(ag);
        merged.birth_year = CURRENT_YEAR - merged.age;
      }
    }
    if (parsed.city && String(parsed.city).trim()) {
      merged.city = cleanVal(String(parsed.city).replace(/市$/, ""), 16);
    }
    if (parsed.district && String(parsed.district).trim()) {
      merged.district = cleanVal(parsed.district, 16);
    }
    const h = Number(parsed.height_cm);
    if (Number.isFinite(h) && h >= 140 && h <= 215) merged.height_cm = Math.round(h);
    const w = Number(parsed.weight_kg);
    if (Number.isFinite(w) && w >= 35 && w <= 150) merged.weight_kg = Math.round(w);

    const eduStr = String(parsed.education || "").trim();
    if (eduStr && EDU_LEVEL_MAP[eduStr] !== undefined && eduStr !== "未注明") {
      merged.education = eduStr;
      merged.edu_level = EDU_LEVEL_MAP[eduStr];
    }
    if (parsed.occupation && String(parsed.occupation).trim()) {
      merged.occupation = cleanVal(parsed.occupation, 32);
    }
    if (parsed.is_tizhi === 1 || parsed.is_tizhi === true) {
      merged.is_tizhi = 1;
    }
    if (parsed.income_text && String(parsed.income_text).trim()) {
      merged.income_text = cleanVal(parsed.income_text, 24);
    }
    const incWan = Number(parsed.income_annual_wan);
    if (Number.isFinite(incWan) && incWan > 0 && incWan <= 500) {
      merged.income_annual_wan = Math.round(incWan * 10) / 10;
    }
    if (parsed.housing_car && String(parsed.housing_car).trim()) {
      merged.housing_car = cleanVal(parsed.housing_car, 32);
    }
    if (parsed.marital_status && String(parsed.marital_status).trim()) {
      merged.marital_status = cleanVal(parsed.marital_status, 12);
    }
    if (parsed.hometown && String(parsed.hometown).trim()) {
      merged.hometown = cleanVal(parsed.hometown, 20);
    }
    if (parsed.self_intro && String(parsed.self_intro).trim()) {
      merged.self_intro = cleanVal(maskSensitiveText(parsed.self_intro), 1200);
    }
    if (parsed.req_raw && String(parsed.req_raw).trim()) {
      merged.req_raw = cleanVal(maskSensitiveText(parsed.req_raw), 800);
    }
    if (Array.isArray(parsed.tags) && parsed.tags.length) {
      merged.tags = parsed.tags
        .map((t) => cleanVal(t, 12))
        .filter(Boolean)
        .slice(0, 6);
    }

    return {
      ok: true,
      fields: merged,
      tokens: Number(res.tokens || res.usage?.total_tokens || 0),
      model: res.resolvedModel || res.model || "",
      resolvedModel: res.resolvedModel || res.model || "",
      requestedModel: res.requestedModel || "",
      fallbackUsed: Boolean(res.fallbackUsed),
    };
  } catch (err) {
    return {
      ok: false,
      error: `AI 智能补全异常（已保留本地解析结果）：${err?.message || "unknown"}`,
      fields: currentFields,
      tokens: 0,
    };
  }
}

export function buildExternalCandidateRecord(fields = {}, existingFp = "") {
  const platKey = cleanVal(fields.source_platform_key || fields.external_source_key || "二狗", 16) || "二狗";
  const genderRaw = String(fields.gender || "U").toUpperCase();
  const gender = ["F", "M", "U"].includes(genderRaw) ? genderRaw : "U";

  let birthYear = Number(fields.birth_year);
  let age = Number(fields.age);
  birthYear = Number.isFinite(birthYear) && birthYear >= 1960 && birthYear <= 2008 ? Math.round(birthYear) : null;
  age = Number.isFinite(age) && age >= 18 && age <= 68 ? Math.round(age) : null;
  if (birthYear && !age) age = CURRENT_YEAR - birthYear;
  if (age && !birthYear) birthYear = CURRENT_YEAR - age;

  let heightCm = Number(fields.height_cm);
  heightCm = Number.isFinite(heightCm) && heightCm >= 140 && heightCm <= 215 ? Math.round(heightCm) : null;

  let weightKg = Number(fields.weight_kg);
  weightKg = Number.isFinite(weightKg) && weightKg >= 35 && weightKg <= 150 ? Math.round(weightKg) : null;

  let eduLevel = Number(fields.edu_level);
  let education = cleanVal(fields.education || "", 12);
  if (!Number.isFinite(eduLevel) || eduLevel < 0 || eduLevel > 5) {
    eduLevel = EDU_LEVEL_MAP[education] ?? 0;
  }
  if (!education || education === "未注明") {
    education = eduLevel > 0 ? EDU_LABELS[eduLevel] || "未注明" : "未注明";
  }

  const city = cleanVal(String(fields.city || "").replace(/市$/, ""), 16) || "未注明";
  const district = cleanVal(fields.district || "", 16);
  const occupation = cleanVal(fields.occupation || "", 36);
  const housingCar = cleanVal(fields.housing_car || "", 36);
  const hometown = cleanVal(fields.hometown || "", 20);
  const marital = cleanVal(fields.marital_status || "未婚", 12) || "未婚";

  let incomeWan = Number(fields.income_annual_wan);
  incomeWan = Number.isFinite(incomeWan) && incomeWan > 0 && incomeWan <= 500 ? Math.round(incomeWan * 10) / 10 : null;
  let incomeText = cleanVal(fields.income_text || "", 28);
  if (!incomeText && incomeWan) incomeText = `${incomeWan}万/年`;

  const selfIntro = cleanVal(maskSensitiveText(fields.self_intro || ""), 1200);
  const reqRaw = cleanVal(maskSensitiveText(fields.req_raw || ""), 800);
  const rawMasked = cleanVal(
    maskSensitiveText(fields.raw_masked || [selfIntro, reqRaw && `择偶要求：${reqRaw}`].filter(Boolean).join("\n")),
    2000
  );

  const isTizhi =
    Number(fields.is_tizhi) === 1 ||
    /公务员|事业编|体制内|选调生|国企|央企|三甲|高校|教师|科研/.test(`${occupation} ${selfIntro}`)
      ? 1
      : 0;

  let codeName = cleanVal(fields.code_name || "", 28);
  if (!codeName) {
    codeName = extractAutoNickname(selfIntro, {
      city,
      district,
      birth_year: birthYear,
      age,
      occupation,
      education,
      gender,
    });
  }

  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const fp =
    existingFp && String(existingFp).startsWith("ext_")
      ? String(existingFp)
      : `ext_${simpleHash36(`${platKey}|${city}|${codeName}|${birthYear || ""}|${heightCm || ""}|${selfIntro.slice(0, 48)}|${Date.now()}`)}`;

  const tagsArr = Array.isArray(fields.tags)
    ? fields.tags.filter(Boolean).map((t) => cleanVal(t, 12))
    : typeof fields.tags === "string"
      ? fields.tags.split(/[,，、\s]+/).filter(Boolean)
      : [];
  if (district && !tagsArr.includes(district)) tagsArr.unshift(district);
  if (platKey && !tagsArr.includes(platKey)) tagsArr.push(platKey);

  return {
    fingerprint: fp,
    external_import: true,
    is_external_import: true,
    is_user_supplement: true,
    external_source_key: platKey,
    source_platform: `外部导入 · ${platKey}`,
    source_title: `本机私密导入 · ${platKey}`,
    source_url: "",
    source_tier: "tier_1",
    source_kind: "external_import",
    real_verified: VERIFIED_EXTERNAL_PLATFORMS.has(platKey) ? 1 : 0,
    code_name: codeName,
    gender,
    birth_year: birthYear,
    age,
    height_cm: heightCm,
    weight_kg: weightKg,
    education,
    edu_level: eduLevel,
    city,
    district,
    hometown,
    occupation,
    is_tizhi: isTizhi,
    income_text: incomeText || "未注明",
    income_annual_wan: incomeWan,
    housing_car: housingCar || "未注明",
    marital_status: marital,
    self_intro: selfIntro,
    req_raw: reqRaw,
    raw_masked: rawMasked,
    tags: tagsArr.slice(0, 6).join(" · "),
    published_at: fields.published_at || today,
    fetched_at: fields.fetched_at || nowIso,
    updated_at: nowIso,
  };
}

export function loadExternalCandidates() {
  try {
    const raw = localStorage.getItem(EXTERNAL_CANDIDATES_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item === "object" && item.fingerprint)
      .map((item) => ({
        ...item,
        external_import: true,
        is_external_import: true,
        is_user_supplement: true,
        source_url: "",
      }));
  } catch (_) {
    return [];
  }
}

export function saveExternalCandidates(list) {
  try {
    const clean = Array.isArray(list) ? list : [];
    localStorage.setItem(EXTERNAL_CANDIDATES_LS_KEY, JSON.stringify(clean));
  } catch (_) {}
}

export function upsertExternalCandidate(record) {
  const list = loadExternalCandidates();
  const idx = list.findIndex((x) => x.fingerprint === record.fingerprint);
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...record, updated_at: new Date().toISOString() };
  } else {
    list.unshift(record);
  }
  saveExternalCandidates(list);
  return list;
}

export function deleteExternalCandidate(fp) {
  const key = String(fp || "").trim();
  const list = loadExternalCandidates().filter((x) => x.fingerprint !== key);
  saveExternalCandidates(list);
  return list;
}
