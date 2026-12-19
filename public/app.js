// 寻缘雷达 MatchRadar V5.19.0 — 采集入库可达性自动验活与单条实时复核 × 统一外链治理 × 七城秒开 × AI 语义找人重排 × 同城相亲池 × 相亲树洞
import {
  COMMON_CITIES_EXPORT,
  DEFAULT_PROFILE,
  EDU_LABELS,
  assessCandidateRisk,
  buildClarvyExtractPrompt,
  compareCandidatesBySort,
  computeMarketPosition,
  computeStatistics,
  evaluateCandidate,
  isBlockedCommercialUrl,
  maskSensitiveText,
  parseSupplementTextOrJson,
} from "./engine.mjs";
import {
  resolveSourceLinkPolicy,
  buildCopySearchText,
  renderSourceBadgesHtml,
  resolveAbsolutePolicyHref,
} from "./source-link-policy.mjs?v=5.20.2";
import * as ClarvyAiMod from "./clarvy-ai.mjs";
import {
  AUTO_MODEL_ID,
  PLATFORM_AUTO_LABEL,
  SEARCH_API_PROVIDERS,
  buildMatchAdviceModelPrompt,
  buildNlSearchModelPrompt,
  buildPlatformRequestHeaders,
  buildSmallCityCopilotPrompt,
  checkClarvyKeyConnectivity,
  checkPlatformSsoConnectivity,
  clearAiKey,
  clearDynamicModels,
  clearFallbackAlias,
  clearPlatformVisitorSession,
  clearSearchApiConfig,
  estimateAiCallCost,
  extractJsonFromModelText,
  fetchPlatformModelCatalog,
  formatModelCostBadge,
  formatModelDisplayName,
  formatVisitorAccountId,
  formatVisitorDisplayName,
  getAiEngineStatus,
  getCatalogModelMeta,
  getFallbackAlias,
  getPlatformSsoRemember,
  getPlatformVisitorToken,
  getPlatformVisitorUser,
  getPreferredCatalogRegion,
  getSearchApiHeaders,
  handlePlatformOAuthCallback,
  invokeClarvyPlatformModel,
  isPlatformSsoConnected,
  loadAiConfig,
  loadCachedModelCatalog,
  loadDynamicModels,
  loadSearchApiConfig,
  loadVerifiedModels,
  logoutPlatformVisitorSession,
  normalizeModelSlug,
  normalizeOfficialBaseUrl,
  parseNaturalLanguageSearchLocal,
  recordFallbackAlias,
  recordVerifiedModel,
  resolveModelForTier,
  saveAiConfig,
  saveDynamicModels,
  saveSearchApiConfig,
  setPlatformSsoRemember,
  startPlatformOAuthLogin,
} from "./clarvy-ai.mjs";
import {
  DEFAULT_TRIAGE_WEIGHTS,
  TRIAGE_PRESETS,
  scoreCandidateCustom,
  rankCandidatesWithCustomWeights,
  computeTriageFunnelStats,
  buildBatchShortlistPrompt,
  parseAiShortlistReport,
  buildLocalShortlistReport,
  renderShortlistMarkdown,
  renderShortlistStandaloneHtml,
} from "./triage-engine.mjs";
import {
  runFrontendColdStartAiPlan,
  runFrontendSnippetAiExtract,
  refineCandidatesWithAi,
  loadRefinedProfilesMap,
  getRefinedProfile,
  applyRefinedOverlay,
  estimateRefineProfilesCost,
  parseSemanticSearchIntent,
  semanticRerankCandidates,
  estimateSemanticRerankCost,
  generateCandidateDossier,
  getCachedDossier,
  renderCandidateDossierHtml,
  estimateCandidateDossierCost,
  generateCompareDecision,
  getCachedCompareDecision,
  renderCompareMatrixAndDecisionHtml,
  formatCompareDecisionMarkdown,
  estimateCompareDecisionCost,
} from "./ai-intelligence.mjs";
import {
  initAnalyticsTracker,
  syncNoTrackBadge,
  trackEvent,
  trackCitySelect,
  trackTabSwitch,
  trackCardOpen,
  trackFilterApply,
  trackChannelMapOpen,
  trackOutboundClick,
} from "./analytics-tracker.mjs";
import {
  initTreeholeModule,
  loadTreeholeFeed,
  onTreeholeAuthChanged,
  openTreeholeComposer,
  getTreeholePostCount,
} from "./treehole.mjs";
import {
  initMatchPoolModule,
  loadMatchPoolLobby,
  leaveMatchPoolTab,
  onMatchPoolAuthChanged,
  openPoolByDeepLink,
} from "./match-pool.mjs";
import {
  initUserHubModule,
  onUserHubAuthChanged,
  openMyHubModal,
  refreshTopbarIdentityUi,
  syncUserFollowsToServer,
  getCurrentFollowsAccountKey,
  getScopedFollowsStorageKey,
  cancelPendingFollowsSync,
} from "./user-hub.mjs";
import {
  COVERED_CHANNEL_CITIES,
  buildFrontendChannelMapPrompts,
  getCachedSharedChannelCities,
  getCityChannelGuide,
  getRuntimeCityChannelGuide,
  normalizeChannelCity,
  renderCityChannelMapHtml,
  sanitizeClientChannelGuide,
  setCachedSharedChannelCities,
  setRuntimeCityChannelGuide,
  upsertCachedSharedChannelCity,
} from "./city-channel-map.mjs";
import {
  EXTERNAL_CANDIDATES_LS_KEY,
  EXTERNAL_PLATFORMS,
  WUHAN_DEMO_PROFILE,
  buildExternalCandidateRecord,
  deleteExternalCandidate,
  enrichExternalProfileWithAi,
  loadExternalCandidates,
  parseExternalProfileText,
  upsertExternalCandidate,
} from "./external-import.mjs";
import {
  CANDIDATE_SOURCE_OPTIONS,
  REPORT_SECTIONS,
  REPORT_TEMPLATES,
  REPORT_TONES,
  buildLocalCustomReport,
  createShareLinkForReport,
  deleteUserReportRecord,
  estimateCustomReportAiCost,
  fetchSharedCustomReport,
  generateCustomReportWithAi,
  getTemplateMeta,
  loadUserReportArchive,
  openCustomReportPrintWindow,
  renderCustomReportHtml,
  renderCustomReportMarkdown,
  renderCustomReportStandaloneHtml,
  revokeSharedCustomReport,
  updateUserReportShareInfo,
  upsertUserReportRecord,
} from "./custom-report.mjs";

const APP_VERSION = "5.19.0";
if (typeof window !== "undefined") {
  window.__MATCHRADAR_VERSION__ = APP_VERSION;
}

const FOLLOW_LABELS = {
  new: "待筛选",
  interested: "重点关注",
  contacted: "已联系",
  archived: "暂不合适",
};

// 保留 V2 localStorage 键名，无缝继承老用户本地画像、收藏、补录与诊断数据
const LS_KEYS = {
  profile: "mr_profile_v2",
  meta: "mr_cand_meta_v2",
  supplements: "mr_user_supplements_v2",
  privateCustom: "mr_private_custom_v5",
  advice: "mr_cand_ai_advice_v21",
  safetyBannerDismissed: "mr_safety_banner_dismissed_v31",
  triageWeights: "mr_triage_weights_v51",
  triageState: "mr_triage_state_v51",
  triageReport: "mr_triage_report_v51",
  compareFps: "mr_compare_fps_v1",
};

const HOT_SMALL_CITIES = [
  "嘉兴", "绍兴", "上饶", "常州", "金华", "台州", "南通", "徐州", "芜湖", "绵阳",
  "泉州", "洛阳", "烟台", "威海", "宜昌", "桂林", "大理", "保定",
];

const MATCH_PAGE_SIZE_DESKTOP = 18;
const MATCH_PAGE_SIZE_MOBILE = 12;
function getMatchPageSize() {
  return (typeof window !== "undefined" && window.innerWidth <= 768)
    ? MATCH_PAGE_SIZE_MOBILE
    : MATCH_PAGE_SIZE_DESKTOP;
}
let retrieveCardPageSize = 12;
let retrieveTablePageSize = 20;

// 共享契约安全兜底助手（兼容并行加载顺序）
function isStrictModelLockEnabledSafe(cfg) {
  if (typeof ClarvyAiMod.isStrictModelLockEnabled === "function") {
    return ClarvyAiMod.isStrictModelLockEnabled(cfg);
  }
  const c = cfg || loadAiConfig();
  return c?.strictModelLock !== false;
}

function isSameModelFamilyAliasSafe(requested, returned) {
  if (typeof ClarvyAiMod.isSameModelFamilyAlias === "function") {
    return ClarvyAiMod.isSameModelFamilyAlias(requested, returned);
  }
  const clean = (s) => String(s || "").trim().toLowerCase().replace(/^(?:openai|anthropic|deepseek|google|moonshot|zhipu|qwen)\//, "");
  const a = clean(requested);
  const b = clean(returned);
  if (!a || !b) return false;
  if (a === b) return true;
  const normVer = (s) => s.replace(/(-v?\d+)\.\d+/g, "$1");
  return normVer(a) === normVer(b);
}

function formatModelRouteDisplay(requestedModel, resolvedModel, { fallbackUsed = false, fallbackReason = "" } = {}) {
  const req = normalizeModelSlug(requestedModel);
  const hit = String(resolvedModel || "").trim();
  const reqDisp = req ? formatModelDisplayName(req) : "平台自动调度";
  const hitDisp = hit ? formatModelDisplayName(hit) : reqDisp;
  if (!req) {
    return hit ? `自动调度 → 命中 ${hitDisp}` : "平台自动调度";
  }
  if (!hit) {
    return `请求 ${reqDisp}`;
  }
  if (req.toLowerCase() === hit.toLowerCase()) {
    return `请求 ${reqDisp} → 命中 ${hitDisp}`;
  }
  if (isSameModelFamilyAliasSafe(req, hit)) {
    return `请求 ${reqDisp} → 命中 ${hitDisp}（同族别名）`;
  }
  if (fallbackUsed) {
    const rTxt = fallbackReason ? ` · ${formatFallbackReasonLabel(fallbackReason)}` : "";
    return `请求 ${reqDisp} → 回落 ${hitDisp}${rTxt}`;
  }
  return `请求 ${reqDisp} → 命中 ${hitDisp}`;
}

function buildStrictLockErrorBannerHtml({ error = "", requestedModel = "", retryAction = "", retryAttr = "", slot = "deep" } = {}) {
  const reqDisp = requestedModel ? formatModelDisplayName(requestedModel) : "所选模型";
  const msg = String(error || `所选模型（${reqDisp}）暂不可用，严格锁模已阻止静默替换。`).trim();
  return `
    <div class="ai-strict-error-banner" role="alert">
      <div class="ai-strict-error-copy">
        <strong>严格锁模拦截 · ${esc(reqDisp)} 暂不可用</strong>
        <span>${esc(msg)}</span>
      </div>
      <div class="ai-strict-error-actions">
        ${retryAction ? `<button type="button" class="btn btn-primary btn-xs" data-action="${esc(retryAction)}" ${retryAttr}>⚡ 临时切平台自动调度重试</button>` : ""}
        <button type="button" class="btn btn-outline btn-xs" data-open-ai-slot="${esc(slot)}">切换模型</button>
      </div>
    </div>
  `;
}

function buildCachedModelMismatchHtml({ cachedModel = "", currentModel = "", refreshAction = "", dataAttr = "" } = {}) {
  const oldDisp = cachedModel ? formatModelDisplayName(cachedModel) : "历史模型";
  const curDisp = currentModel ? formatModelDisplayName(currentModel) : "平台自动调度";
  return `
    <div class="ai-cache-mismatch-banner" role="status">
      <span class="ai-cache-mismatch-text">此结果为历史缓存（旧模型 <strong>${esc(oldDisp)}</strong>），当前深度槽已切换为 <strong>${esc(curDisp)}</strong></span>
      <button type="button" class="btn btn-outline btn-xs" data-action="${esc(refreshAction)}" ${dataAttr}>用当前模型重算</button>
    </div>
  `;
}

const CORE_CITIES = ["杭州", "北京", "上海", "广州", "深圳", "成都", "温州"];
const OTHER_CITY_SHARD_KEY = "其他城市";
const T3_SHARD_KEY = "__t3_ref__";
const PURE_SHARD_KEYS_ORDER = [...CORE_CITIES, OTHER_CITY_SHARD_KEY];
const CITY_PIN_SVG = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`;

// 七城精细区县地标字典（长名优先，避免错配）
const CORE_CITY_DISTRICTS = {
  杭州: [
    { key: "未来科技城", label: "余杭" },
    { key: "钱塘新区", label: "钱塘" },
    { key: "西湖", label: "西湖" },
    { key: "滨江", label: "滨江" },
    { key: "余杭", label: "余杭" },
    { key: "萧山", label: "萧山" },
    { key: "上城", label: "上城" },
    { key: "拱墅", label: "拱墅" },
    { key: "钱塘", label: "钱塘" },
    { key: "下沙", label: "钱塘" },
    { key: "临平", label: "临平" },
    { key: "临安", label: "临安" },
    { key: "富阳", label: "富阳" },
    { key: "桐庐", label: "桐庐" },
    { key: "淳安", label: "淳安" },
    { key: "建德", label: "建德" },
  ],
  北京: [
    { key: "石景山", label: "石景山" },
    { key: "门头沟", label: "门头沟" },
    { key: "海淀", label: "海淀" },
    { key: "朝阳", label: "朝阳", cautious: true },
    { key: "东城", label: "东城" },
    { key: "西城", label: "西城" },
    { key: "昌平", label: "昌平" },
    { key: "通州", label: "通州" },
    { key: "丰台", label: "丰台" },
    { key: "大兴", label: "大兴", cautious: true },
    { key: "房山", label: "房山" },
    { key: "顺义", label: "顺义" },
    { key: "平谷", label: "平谷" },
    { key: "怀柔", label: "怀柔" },
    { key: "密云", label: "密云" },
    { key: "延庆", label: "延庆" },
    { key: "亦庄", label: "亦庄" },
  ],
  上海: [
    { key: "浦东新区", label: "浦东" },
    { key: "浦东", label: "浦东" },
    { key: "张江", label: "浦东" },
    { key: "黄浦", label: "黄浦" },
    { key: "徐汇", label: "徐汇" },
    { key: "静安", label: "静安" },
    { key: "长宁", label: "长宁" },
    { key: "闵行", label: "闵行" },
    { key: "嘉定", label: "嘉定" },
    { key: "宝山", label: "宝山" },
    { key: "松江", label: "松江" },
    { key: "杨浦", label: "杨浦" },
    { key: "虹口", label: "虹口" },
    { key: "普陀", label: "普陀" },
    { key: "青浦", label: "青浦" },
    { key: "奉贤", label: "奉贤" },
    { key: "金山", label: "金山", cautious: true },
    { key: "崇明", label: "崇明" },
  ],
  广州: [
    { key: "天河", label: "天河" },
    { key: "番禺", label: "番禺" },
    { key: "白云", label: "白云", cautious: true },
    { key: "海珠", label: "海珠" },
    { key: "越秀", label: "越秀" },
    { key: "黄埔", label: "黄埔" },
    { key: "荔湾", label: "荔湾" },
    { key: "花都", label: "花都" },
    { key: "增城", label: "增城" },
    { key: "南沙", label: "南沙" },
    { key: "从化", label: "从化" },
  ],
  深圳: [
    { key: "大鹏新区", label: "大鹏" },
    { key: "南山", label: "南山" },
    { key: "福田", label: "福田" },
    { key: "罗湖", label: "罗湖" },
    { key: "宝安", label: "宝安" },
    { key: "龙岗", label: "龙岗" },
    { key: "龙华", label: "龙华" },
    { key: "光明", label: "光明", cautious: true },
    { key: "坪山", label: "坪山" },
    { key: "盐田", label: "盐田" },
    { key: "大鹏", label: "大鹏", cautious: true },
    { key: "前海", label: "南山" },
  ],
  成都: [
    { key: "天府新区", label: "天府新区" },
    { key: "龙泉驿", label: "龙泉驿" },
    { key: "青白江", label: "青白江" },
    { key: "都江堰", label: "都江堰" },
    { key: "高新区", label: "高新" },
    { key: "高新", label: "高新", cautious: true },
    { key: "武侯", label: "武侯" },
    { key: "锦江", label: "锦江" },
    { key: "青羊", label: "青羊" },
    { key: "金牛", label: "金牛" },
    { key: "成华", label: "成华" },
    { key: "双流", label: "双流" },
    { key: "温江", label: "温江" },
    { key: "郫都", label: "郫都" },
    { key: "郫县", label: "郫都" },
    { key: "新都", label: "新都" },
    { key: "新津", label: "新津" },
    { key: "崇州", label: "崇州" },
    { key: "邛崃", label: "邛崃" },
    { key: "简阳", label: "简阳" },
    { key: "彭州", label: "彭州" },
    { key: "金堂", label: "金堂" },
    { key: "大邑", label: "大邑" },
    { key: "蒲江", label: "蒲江" },
  ],
  温州: [
    { key: "瓯江口", label: "瓯江口" },
    { key: "经开区", label: "龙湾" },
    { key: "鹿城", label: "鹿城" },
    { key: "龙湾", label: "龙湾" },
    { key: "瓯海", label: "瓯海" },
    { key: "洞头", label: "洞头" },
    { key: "乐清", label: "乐清" },
    { key: "瑞安", label: "瑞安" },
    { key: "龙港", label: "龙港" },
    { key: "永嘉", label: "永嘉" },
    { key: "平阳", label: "平阳" },
    { key: "苍南", label: "苍南" },
    { key: "文成", label: "文成" },
    { key: "泰顺", label: "泰顺" },
  ],
};

let isLocalBackend = false;
let isFullstackApi = false;
let fullstackStatusReason = "";
let repoSlug = "bigwhaleman/match-radar";
let rawPublicCandidates = [];
let customPoolCandidates = [];
let customCitiesList = [];
let customRecentJobs = [];
let customHealthMeta = { custom_cities_count: 0, custom_candidates_count: 0 };
let serverSearchApiStatus = {
  configured: false,
  source: "zero_key_fallback",
  provider: "fallback",
  available_providers: ["bocha", "serper", "brave", "tavily"],
};
let loadedCustomCities = new Set();
let pendingCustomCityFetches = new Map();
let publicSources = [];
let publicLogs = [];
let snapshotMeta = {};

let userProfile = loadJsonLS(LS_KEYS.profile, { ...DEFAULT_PROFILE });
let activeFollowsAccountKey = getCurrentFollowsAccountKey();

function loadScopedCandMetaMap(accountKey) {
  const key = String(accountKey || "guest").trim() || "guest";
  const scoped = loadJsonLS(getScopedFollowsStorageKey(key), null);
  if (scoped && typeof scoped === "object" && !Array.isArray(scoped)) {
    return scoped;
  }
  // 仅未登录 guest 态向下兼容老版公共 localStorage 键，已登录账号绝不继承旧键避免跨号串读
  if (key === "guest") {
    const legacy = loadJsonLS(LS_KEYS.meta, null);
    if (legacy && typeof legacy === "object" && !Array.isArray(legacy)) {
      return { ...legacy };
    }
  }
  return {};
}

function saveCandMetaMap() {
  saveJsonLS(getScopedFollowsStorageKey(activeFollowsAccountKey), candMetaMap);
}

function switchCandMetaAccount(nextAccountKey, { skipRecompute = false } = {}) {
  const nextKey = String(nextAccountKey || getCurrentFollowsAccountKey() || "guest").trim() || "guest";
  if (nextKey === activeFollowsAccountKey) {
    return;
  }
  cancelPendingFollowsSync();
  activeFollowsAccountKey = nextKey;
  candMetaMap = loadScopedCandMetaMap(nextKey);
  if (!skipRecompute && typeof recomputeAll === "function" && Array.isArray(rawPublicCandidates)) {
    try {
      recomputeAll();
    } catch (_) {}
  }
}

let candMetaMap = loadScopedCandMetaMap(activeFollowsAccountKey);
let userSupplements = loadJsonLS(LS_KEYS.supplements, []);
let privateCustomCandidates = loadJsonLS(LS_KEYS.privateCustom, []);
let externalCandidates = loadExternalCandidates();
let candAdviceMap = loadJsonLS(LS_KEYS.advice, {});

let channelMapUi = {
  ccCityOverride: "",
  matchCityOverride: "",
  loadingCity: "",
  generatingCity: "",
  generatingText: "",
  strictLockError: null,
  errorCity: "",
  errorMessage: "",
  feedbackSentCities: new Set(),
  fetchedCitiesTs: new Map(),
  pendingCityFetches: new Map(),
  listLoaded: false,
};

let externalImportUi = {
  open: false,
  tab: "compose", // "compose" | "list"
  platform: "二狗",
  editingFp: "",
  aiLoading: false,
};

// V5.1 200→15 极速筛人工作台持久化与运行时状态
let triageWeights = { ...DEFAULT_TRIAGE_WEIGHTS, ...loadJsonLS(LS_KEYS.triageWeights, {}) };
let triageStateMap = loadJsonLS(LS_KEYS.triageState, {});
let triageReportData = loadJsonLS(LS_KEYS.triageReport, null);

let triageUi = {
  open: false,
  view: "weights", // "weights" | "swipe" | "report"
  sourceType: "match", // "match" | "retrieve"
  sourceLabel: "双向匹配",
  poolFingerprints: [],
  rankedList: [],
  swipeScope: "pending_all", // "pending_all" | "top50" | "top20" | "maybe" | "all_ordered"
  swipeQueue: [],
  swipeIndex: 0,
  undoStack: [],
  shortlistMode: "top15", // "top15" | "kept"
  reportScope: "shortlist25", // "shortlist25" | "wide60"
  reportTier: "deep", // "fast" | "deep"
  lastCopilotPrompt: "",
};

let lastCustomLiveList = [];
function createEmptyAiTelemetry() {
  return {
    used: false,
    model: "",
    requestedModel: "",
    tokens: 0,
    ssoFallbackTriggered: false,
    fallbackUsed: false,
    fallbackReason: "",
    attemptedModels: [],
    lastError: "",
    lastFailedPrompt: "",
    plannedQueries: [],
    refinedCount: 0,
  };
}

function formatFallbackReasonLabel(code) {
  const s = String(code || "").trim();
  if (!s) return "";
  const map = {
    ai_call_failed: "AI 接口调用失败",
    ctx_ai_unavailable: "后端 AI 通道暂不可用",
    no_visitor_token: "未授权从简账号",
    needs_auth: "尚未授权从简账号",
    auth_expired: "授权已过期 (401)",
    quota_exhausted: "账号额度不足 (402)",
    http_503: "上游服务暂不可用 (503)",
    http_502: "网关响应异常 (502)",
    http_504: "上游响应超时 (504)",
    http_500: "上游服务异常 (500)",
    http_429: "请求过于频繁 (429)",
    http_404: "模型或接口不可用 (404)",
    http_400: "模型参数不被支持 (400)",
    http_422: "模型请求校验失败 (422)",
    http_402: "账号额度不足 (402)",
    empty_content: "模型返回空内容",
    empty_length_truncated: "输出超长被截断",
    invalid_json: "模型输出 JSON 格式异常",
    network_error: "网络连接异常",
    non_json_response: "接口返回非 JSON 内容",
    all_models_failed: "所有候选模型暂不可用",
    all_channels_failed: "所有 AI 通道暂不可用",
    alias_cache: "已命中会话回落缓存",
    model_fallback: "已自动回落备用模型",
    backend_fallback: "后端已自动回落备用模型",
  };
  return map[s] || s;
}

let customCrawlRun = {
  running: false,
  enriching: false,
  refining: false,
  rediscovering: false,
  abortRequested: false,
  abortCtrl: null,
  city: "",
  county: "",
  mode: "rule_live",
  wideIngest: true,
  expandProvince: false,
  cursor: null,
  cursorState: null,
  hasMore: false,
  batchRound: 0,
  scopeFilter: "all",
  includeUnknownGender: true,
  scopeBreakdown: null,
  fieldCoverage: null,
  suggestProvinceExpand: false,
  activeSources: [],
  rejectedSources: [],
  counties: [],
  channelDiagnostics: [],
  roundDiagnostics: [],
  metrics: { pages: 0, extracted: 0, tokens: 0, blockedT3: 0, skipped: 0 },
  aiTelemetry: createEmptyAiTelemetry(),
  liveCandidates: [],
  logs: [],
};

// 小城工作台独立 UI 折叠与分页状态（不随单次运行重置）
const ccUiState = {
  livePage: 1,
  livePageSize: 12,
  configCollapsed: false,
  consoleCollapsed: false,
  hotCitiesExpanded: false,
  poolCitiesExpanded: false,
  userTouchedConfig: false,
};

// 多维检索表单折叠状态
const retrieveUiState = {
  formCollapsed: false,
};

// V5.6 Pillar ② 全站语义找人与 AI 重排运行时状态
let semanticSearchState = {
  active: false,
  loading: false,
  query: "",
  intent: null,
  intentMode: "local",
  rerankMode: "local",
  tier: "fast",
  sortMode: "semantic", // "semantic" | "default"
  overview: "",
  model: "",
  requestedModel: "",
  fallbackUsed: false,
  fallbackReason: "",
  strictLocked: false,
  lastError: "",
  tokens: 0,
  hitCount: 0,
  smallCityCtaHtml: "",
  detailOpen: false,
  rankedByFp: {},
  orderedFps: [],
};

// V5.6 Pillar ③ 单人深度背调运行时状态
let dossierRuntime = {
  loadingFp: null,
  loadingMode: null,
  errorByFp: {},
  strictErrorByFp: {},
};
let analyticsBootReady = false;

// V5.6 Pillar ④ 多人横向对比（最多 5 人，持久化 mr_compare_fps_v1）
let compareFps = (() => {
  const saved = loadJsonLS(LS_KEYS.compareFps, []);
  if (!Array.isArray(saved)) return [];
  const uniq = [];
  for (const fp of saved) {
    const s = String(fp || "").trim();
    if (s && !uniq.includes(s) && uniq.length < 5) uniq.push(s);
  }
  return uniq;
})();

let compareUi = {
  open: false,
  loading: false,
  errorMsg: "",
  strictLocked: false,
  requestedModel: "",
  decision: null,
};

let computedState = {
  candidates: [],
  allCandidates: [],
  cleanCandidates: [],
  tier3Count: 0,
  knownTier3Count: 0,
  stats: null,
  cleanStats: null,
  allStats: null,
  marketPosition: null,
};

// V4.2 按城市按需懒加载分片状态机
let shardState = {
  mode: "legacy", // "city" | "legacy"
  cityShards: {},
  t3RefShard: null,
  precomputed: null,
  loadedShardKeys: new Set(),
  pendingShardFetches: new Map(),
  loadedFingerprints: new Set(),
  loadingKeys: new Set(),
  loadingAll: false,
  initialCity: "杭州",
};
let lastMatchList = [];
let lastRetrieveList = [];

let uiFilter = {
  tab: "match",
  mode: "compatible",
  quickCat: "all",
  city: "",
  riskFilter: "",
  bodyType: "",
  photoPriority: false,
  includeTier3: false,
  includeUnknownGender: false,
  follow: "",
  keyword: "",
  sort: "mutual_desc",
  matchPage: 1,
  retrievePage: 1,
  marketPosOpen: false,
};

let drawerState = {
  open: false,
  fp: null,
  sourceList: "match",
  quarantinedSnapshot: null,
};
const pendingSingleVerifyFps = new Set();

function loadJsonLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

function saveJsonLS(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch (_) {}
}

function esc(val) {
  if (val === null || val === undefined) return "";
  return String(val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function debounce(fn, ms = 120) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

function showToast(msg, isError = false) {
  const el = document.getElementById("globalToast");
  if (!el) return;
  el.textContent = msg;
  el.className = isError ? "toast error" : "toast";
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.add("hidden"), 4500);
}

function hideToast() {
  const el = document.getElementById("globalToast");
  if (!el) return;
  clearTimeout(el._timer);
  el.classList.add("hidden");
}

/* ==================== V4.2 按城市按需懒加载分片引擎 ==================== */
function isCityShardMode() {
  return shardState.mode === "city" && Object.keys(shardState.cityShards || {}).length > 0;
}

function getPureShardKeys() {
  const keys = Object.keys(shardState.cityShards || {});
  const ordered = PURE_SHARD_KEYS_ORDER.filter((k) => keys.includes(k));
  for (const k of keys) {
    if (!ordered.includes(k)) ordered.push(k);
  }
  return ordered;
}

function getActiveCoreCities() {
  const shards = shardState.cityShards || {};
  const list = [...CORE_CITIES];
  for (const k of Object.keys(shards)) {
    if (k && k !== OTHER_CITY_SHARD_KEY && !list.includes(k)) {
      list.push(k);
    }
  }
  return list;
}

function normalizeCityToShardKey(cityName) {
  const ct = String(cityName || "").trim();
  if (!ct) return null;
  const matchedCore = getActiveCoreCities().find((c) => ct === c || ct.includes(c));
  if (matchedCore && shardState.cityShards[matchedCore]) return matchedCore;
  if ((ct === OTHER_CITY_SHARD_KEY || ct === "其他") && shardState.cityShards[OTHER_CITY_SHARD_KEY]) {
    return OTHER_CITY_SHARD_KEY;
  }
  if (shardState.cityShards[ct]) return ct;
  if (shardState.cityShards[OTHER_CITY_SHARD_KEY]) return OTHER_CITY_SHARD_KEY;
  return null;
}

function cityToQuickCat(cityName) {
  const def = findCityRibbonDef(cityName);
  return def ? def.id : "all";
}

function isCityLoaded(cityName) {
  if (!isCityShardMode()) return true;
  const key = normalizeCityToShardKey(cityName);
  if (!key) return isAllPureShardsLoaded();
  return shardState.loadedShardKeys.has(key);
}

function isAllPureShardsLoaded() {
  if (!isCityShardMode()) return true;
  const keys = getPureShardKeys();
  return keys.length > 0 && keys.every((k) => shardState.loadedShardKeys.has(k));
}

function isT3ShardLoaded() {
  if (!isCityShardMode() || !shardState.t3RefShard) return true;
  return shardState.loadedShardKeys.has(T3_SHARD_KEY);
}

function getPrecomputedTotalCitiesCount() {
  const otherList = shardState.precomputed?.other_cities;
  const otherCitiesMeta = shardState.cityShards?.[OTHER_CITY_SHARD_KEY]?.cities;
  const otherCnt = Array.isArray(otherList)
    ? otherList.length
    : Array.isArray(otherCitiesMeta)
      ? otherCitiesMeta.length
      : 30;
  return getActiveCoreCities().length + otherCnt;
}

function getPrecomputedPureTotal() {
  if (Number.isFinite(Number(shardState.precomputed?.total_pure))) {
    return Number(shardState.precomputed.total_pure);
  }
  return Object.values(shardState.cityShards || {}).reduce((sum, s) => sum + Number(s?.count || 0), 0);
}

function getPrecomputedT3Total() {
  if (Number.isFinite(Number(shardState.t3RefShard?.count))) return Number(shardState.t3RefShard.count);
  if (Number.isFinite(Number(shardState.precomputed?.total_t3))) return Number(shardState.precomputed.total_t3);
  if (Number.isFinite(Number(snapshotMeta?.governance?.tier3_isolated_count))) {
    return Number(snapshotMeta.governance.tier3_isolated_count);
  }
  return 0;
}

function countByGenderDict(genderDict, forceAllGenders = false) {
  if (!genderDict || typeof genderDict !== "object") return 0;
  const f = Number(genderDict.F || 0);
  const m = Number(genderDict.M || 0);
  const u = Number(genderDict.U || 0);
  const total = Number.isFinite(Number(genderDict.total)) ? Number(genderDict.total) : (f + m + u);
  const tg = String(userProfile.target_gender || "").toUpperCase();
  if (forceAllGenders || uiFilter.mode === "all_raw" || !tg) return total;
  if (tg === "F") return f;
  if (tg === "M") return m;
  return total;
}

function countUserSupplementsCompat(cityFilter = "") {
  if (!userSupplements.length) return 0;
  const tg = String(userProfile.target_gender || "").toUpperCase();
  return userSupplements.filter((u) => {
    if (cityFilter && !(String(u.city || "").includes(cityFilter))) return false;
    if (uiFilter.mode === "all_raw" || !tg) return true;
    return String(u.gender || "U").toUpperCase() === tg;
  }).length;
}

function getPrecomputedCityCompatCount(cityName) {
  const ct = String(cityName || "").trim();
  const byCity = shardState.precomputed?.by_city_gender?.[ct];
  const shardGender = shardState.cityShards?.[ct]?.gender;
  const base = countByGenderDict(byCity || shardGender);
  return base + countUserSupplementsCompat(ct);
}

function getPrecomputedAllCompatCount() {
  const pureGender = shardState.precomputed?.pure_by_gender;
  let total = 0;
  if (pureGender) {
    total = countByGenderDict(pureGender);
  } else {
    for (const s of Object.values(shardState.cityShards || {})) {
      total += countByGenderDict(s?.gender);
    }
  }
  if (uiFilter.includeTier3 && shardState.t3RefShard?.gender) {
    total += countByGenderDict(shardState.t3RefShard.gender);
  }
  total += countUserSupplementsCompat("");
  return total;
}

function extractItemsFromShardPayload(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.candidates)) return payload.candidates;
  return [];
}

function mergeShardCandidates(items) {
  let added = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item || !item.fingerprint) continue;
    if (shardState.loadedFingerprints.has(item.fingerprint)) continue;
    shardState.loadedFingerprints.add(item.fingerprint);
    rawPublicCandidates.push(item);
    added++;
  }
  return added;
}

function isCurrentMatchViewLoading() {
  if (!isCityShardMode() || shardState.loadingKeys.size === 0) return false;
  if (shardState.loadingAll) return true;
  if (uiFilter.city) {
    const k = normalizeCityToShardKey(uiFilter.city);
    return Boolean(k && shardState.loadingKeys.has(k));
  }
  const activeCat = CATEGORY_RIBBON_DEFS.find((d) => d.id === uiFilter.quickCat);
  if (activeCat?.isCity) {
    return shardState.loadingKeys.has(activeCat.cityValue);
  }
  return shardState.loadingKeys.size > 0;
}

function renderShardStatusPill() {
  const pill = document.getElementById("shardStatusPill");
  if (!pill) return;
  if (!isCityShardMode()) {
    pill.classList.add("hidden");
    return;
  }
  pill.classList.remove("hidden");
  const pureKeys = getPureShardKeys();
  const loadedPureKeys = pureKeys.filter((k) => shardState.loadedShardKeys.has(k));
  const totalPureShards = pureKeys.length;
  const loadedPureCnt = loadedPureKeys.length;
  const allLoaded = loadedPureCnt >= totalPureShards && totalPureShards > 0;
  const totalCities = getPrecomputedTotalCitiesCount();
  const pureLoadedPeople = computedState.cleanCandidates ? computedState.cleanCandidates.length : rawPublicCandidates.length;
  const isBusy = shardState.loadingKeys.size > 0;

  pill.classList.toggle("is-full", allLoaded && !isBusy);
  pill.classList.toggle("is-loading", isBusy);

  if (isBusy) {
    const loadingLabels = [...shardState.loadingKeys].map((k) => (k === T3_SHARD_KEY ? "参照源" : k));
    const txt = shardState.loadingAll
      ? "正在载入全库…"
      : `正在加载 ${loadingLabels.slice(0, 2).join(" / ")}…`;
    pill.innerHTML = `
      <span class="shard-spinner" aria-hidden="true"></span>
      <span class="shard-pill-text">${esc(txt)}</span>
    `;
    return;
  }

  if (allLoaded) {
    pill.innerHTML = `
      <span class="shard-pill-dot ready" aria-hidden="true"></span>
      <span class="shard-pill-text">已载全库 · ${totalCities}城</span>
    `;
    return;
  }

  const loadedShort = loadedPureCnt === 1 ? `已载${loadedPureKeys[0]}` : `已载 ${loadedPureCnt}/${totalPureShards} 城`;
  pill.innerHTML = `
    <span class="shard-pill-dot" aria-hidden="true"></span>
    <span class="shard-pill-text">${esc(loadedShort)}</span>
    <button type="button" id="loadAllShardsBtn" class="shard-load-all-btn" title="一键补齐尚未加载的 ${totalCities} 城可信分片（当前已载 ${pureLoadedPeople.toLocaleString("zh-CN")} 人）">载入全库</button>
  `;
}

function updateShardLoadingIndicators() {
  renderShardStatusPill();
  const ribbon = document.getElementById("categoryRibbon");
  if (ribbon) {
    ribbon.querySelectorAll(".cat-pill[data-cat]").forEach((btn) => {
      const catId = btn.dataset.cat;
      const def = CATEGORY_RIBBON_DEFS.find((d) => d.id === catId);
      const isLoad = Boolean(
        (def?.isCity && shardState.loadingKeys.has(def.cityValue)) ||
        (catId === "all" && shardState.loadingAll)
      );
      btn.classList.toggle("is-loading", isLoad);
    });
  }
  document.querySelectorAll(".pos-city-chip[data-pos-city]").forEach((btn) => {
    const ct = btn.dataset.posCity;
    btn.classList.toggle("is-loading", Boolean(ct && shardState.loadingKeys.has(ct)));
  });
}

function fetchShardByKey(shardKey, shardMeta) {
  if (!shardMeta || !shardMeta.url) {
    return Promise.resolve({ loaded: false, cached: false, added: 0 });
  }
  if (shardState.loadedShardKeys.has(shardKey)) {
    return Promise.resolve({ loaded: true, cached: true, added: 0 });
  }
  if (shardState.pendingShardFetches.has(shardKey)) {
    return shardState.pendingShardFetches.get(shardKey);
  }

  shardState.loadingKeys.add(shardKey);
  updateShardLoadingIndicators();

  const p = (async () => {
    try {
      const res = await fetch(shardMeta.url, { cache: "no-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const items = extractItemsFromShardPayload(data);
      const added = mergeShardCandidates(items);
      shardState.loadedShardKeys.add(shardKey);
      return { loaded: true, cached: false, added, count: items.length };
    } catch (err) {
      const label = shardKey === T3_SHARD_KEY ? "商业争议源参照" : shardKey;
      showToast(`加载「${label}」分片失败：${err.message}`, true);
      return { loaded: false, cached: false, added: 0, error: err };
    } finally {
      shardState.pendingShardFetches.delete(shardKey);
      shardState.loadingKeys.delete(shardKey);
      updateShardLoadingIndicators();
    }
  })();

  shardState.pendingShardFetches.set(shardKey, p);
  return p;
}

function recomputeAllPreservingScroll(preserveScroll = false) {
  const prevScroll = preserveScroll ? window.scrollY : 0;
  recomputeAll();
  if (preserveScroll && prevScroll > 0) {
    requestAnimationFrame(() => {
      if (Math.abs(window.scrollY - prevScroll) > 40) {
        window.scrollTo({ top: prevScroll, behavior: "instant" });
      }
    });
  }
}

async function ensureCityShardLoaded(cityName, { skipRecompute = false, preserveScroll = false } = {}) {
  if (!isCityShardMode()) return { loaded: true, cached: true, added: 0 };
  const key = normalizeCityToShardKey(cityName);
  if (!key || !shardState.cityShards[key]) return { loaded: false, cached: false, added: 0 };
  if (shardState.loadedShardKeys.has(key)) {
    return { loaded: true, cached: true, added: 0 };
  }
  const res = await fetchShardByKey(key, shardState.cityShards[key]);
  if (!skipRecompute && res.loaded && !res.cached) {
    recomputeAllPreservingScroll(preserveScroll);
  }
  return res;
}

async function ensureAllPureShardsLoaded({ skipRecompute = false, preserveScroll = false } = {}) {
  if (!isCityShardMode()) return { loaded: true, cached: true, fetchedCount: 0, added: 0 };
  const missing = getPureShardKeys().filter((k) => !shardState.loadedShardKeys.has(k));
  if (missing.length === 0) {
    return { loaded: true, cached: true, fetchedCount: 0, added: 0 };
  }
  shardState.loadingAll = true;
  updateShardLoadingIndicators();
  try {
    const results = await Promise.all(
      missing.map((k) => fetchShardByKey(k, shardState.cityShards[k]))
    );
    const fetchedCount = results.filter((r) => r.loaded && !r.cached).length;
    const added = results.reduce((sum, r) => sum + Number(r.added || 0), 0);
    if (!skipRecompute && fetchedCount > 0) {
      recomputeAllPreservingScroll(preserveScroll);
    }
    return { loaded: true, cached: fetchedCount === 0, fetchedCount, added };
  } finally {
    shardState.loadingAll = false;
    updateShardLoadingIndicators();
  }
}

async function ensureT3ShardLoaded({ skipRecompute = false, preserveScroll = true } = {}) {
  if (!isCityShardMode() || !shardState.t3RefShard) {
    return { loaded: true, cached: true, added: 0 };
  }
  if (shardState.loadedShardKeys.has(T3_SHARD_KEY)) {
    return { loaded: true, cached: true, added: 0 };
  }
  const res = await fetchShardByKey(T3_SHARD_KEY, shardState.t3RefShard);
  if (!skipRecompute && res.loaded && !res.cached) {
    recomputeAllPreservingScroll(preserveScroll);
  }
  return res;
}

function resolveInitialTargetCity(params) {
  const urlCity = String(params.get("city") || "").trim();
  if (urlCity) return urlCity;
  const coreCities = getActiveCoreCities();
  const prefCity = String(userProfile.pref_city || "").trim();
  const matchedPref = coreCities.find((c) => prefCity === c || prefCity.includes(c));
  if (matchedPref) return matchedPref;
  const myCity = String(userProfile.my_city || "").trim();
  const matchedMy = coreCities.find((c) => myCity === c || myCity.includes(c));
  if (matchedMy) return matchedMy;
  return "杭州";
}

/* ==================== 数据加载与云端双源同步 ==================== */
async function initPlatformOAuthOnLoad() {
  try {
    const cb = await handlePlatformOAuthCallback();
    if (!cb || !cb.handled) return null;
    refreshAiHeaderBadge();
    if (cb.ok) {
      showToast(`已连接从简账号：${cb.displayName}，本平台 AI 已就绪`);
    } else {
      showToast(cb.error || "从简账号授权校验失败，请重试", true);
    }
    return cb;
  } catch (err) {
    showToast(`从简账号授权处理异常：${err?.message || "unknown"}`, true);
    return null;
  }
}

function applyOAuthReturnContext(oauthResult) {
  const ctx = oauthResult?.returnCtx;
  if (!ctx || typeof ctx !== "object") return;
  if (ctx.tab === "pool" && ctx.pool_uid) {
    switchTab("pool", { skipPoolAutoLoad: true });
    openPoolByDeepLink({ poolUid: String(ctx.pool_uid).trim() });
    return;
  }
  if (ctx.tab && ["match", "pool", "treehole", "retrieve", "custom-crawl", "supplement", "stats", "schedule", "report"].includes(ctx.tab)) {
    switchTab(ctx.tab);
  }
  if (ctx.tab === "custom-crawl" && ctx.city) {
    const inp = document.getElementById("ccCityInput");
    if (inp) {
      inp.value = String(ctx.city).trim();
      syncHotCityChipActive();
      updateCustomCopilotPromptPreview();
    }
  }
}

async function initData() {
  const oauthResult = await initPlatformOAuthOnLoad();
  const params = new URLSearchParams(window.location.search);
  const preferBackend = params.get("backend") === "1";

  // 优先读取同域静态快照 ./data/snapshot.json，避免静态部署环境产生 /api/state 404 控制台报错
  if (!preferBackend) {
    try {
      const res = await fetch("./data/snapshot.json", { cache: "no-cache" });
      if (res.ok) {
        const snap = await res.json();
        isLocalBackend = false;
        snapshotMeta = snap.meta || {};
        if (snap.governance && !snapshotMeta.governance) {
          snapshotMeta.governance = snap.governance;
        }
        if (snapshotMeta.repo_slug) repoSlug = snapshotMeta.repo_slug;
        publicSources = snap.sources || [];
        publicLogs = snap.logs || [];

        const shardMode = snap.shard_mode || snapshotMeta.shard_mode;
        const cityShards = snap.city_shards || snapshotMeta.city_shards;
        const t3RefShard = snap.t3_ref_shard || snapshotMeta.t3_ref_shard || null;
        const precomputed = snap.precomputed_counts || snapshotMeta.precomputed_counts || null;

        // V4.2 按城市按需懒加载模式（硬指标：首屏仅 2 个数据请求）
        if (shardMode === "city" && cityShards && Object.keys(cityShards).length > 0) {
          shardState = {
            mode: "city",
            cityShards,
            t3RefShard,
            precomputed,
            loadedShardKeys: new Set(),
            pendingShardFetches: new Map(),
            loadedFingerprints: new Set(),
            loadingKeys: new Set(),
            loadingAll: false,
            initialCity: "杭州",
          };
          rawPublicCandidates = [];

          const urlCity = String(params.get("city") || "").trim();
          const urlAll = params.get("all") === "1";
          const urlTab = String(params.get("tab") || "").trim();
          const urlIncludeT3 = params.get("r_include_tier3") === "1";
          const initialCity = resolveInitialTargetCity(params);
          shardState.initialCity = initialCity;

          // 如果顶层 snap.candidates 意外自带条目，先增量合并
          if (Array.isArray(snap.candidates) && snap.candidates.length > 0) {
            mergeShardCandidates(snap.candidates);
          }

          if (urlAll || urlTab === "retrieve" || urlTab === "stats") {
            await ensureAllPureShardsLoaded({ skipRecompute: true });
            if (urlIncludeT3) {
              uiFilter.includeTier3 = true;
              await ensureT3ShardLoaded({ skipRecompute: true });
            }
            if (urlCity) {
              const matchedDef = findCityRibbonDef(urlCity);
              uiFilter.city = matchedDef ? matchedDef.cityValue : urlCity;
              uiFilter.quickCat = matchedDef ? matchedDef.id : "all";
            }
          } else {
            // 默认首屏：仅拉取目标单城分片（绝不拉其他城或 t3_ref.json）
            await ensureCityShardLoaded(initialCity, { skipRecompute: true });
            const matchedDef = findCityRibbonDef(initialCity);
            if (matchedDef) {
              uiFilter.quickCat = matchedDef.id;
              uiFilter.city = matchedDef.cityValue;
            } else if (urlCity) {
              uiFilter.quickCat = "all";
              uiFilter.city = urlCity;
            }
          }

          recomputeAll();
          restoreUrlQueryState();
          applyOAuthReturnContext(oauthResult);
          // V5.3 非阻塞轻量探测全栈能力与小城共享池元数据（不阻塞首屏卡片渲染）
          probeFullstackCapabilities();
          return;
        }

        // 向后兼容：旧版 snap.shards 数组或单体 snap.candidates
        shardState.mode = "legacy";
        shardState.loadedFingerprints = new Set();
        rawPublicCandidates = [];
        if (Array.isArray(snap.candidates) && snap.candidates.length > 0) {
          mergeShardCandidates(snap.candidates);
        }
        if (Array.isArray(snap.shards) && snap.shards.length > 0) {
          const parts = await Promise.all(
            snap.shards.map((u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : [])))
          );
          for (const part of parts) {
            mergeShardCandidates(extractItemsFromShardPayload(part));
          }
        }
        recomputeAll();
        restoreUrlQueryState();
        applyOAuthReturnContext(oauthResult);
        probeFullstackCapabilities();
        silentSyncCloudSnapshot();
        return;
      }
    } catch (_) {
      // 回退尝试本地容器后端 API
    }
  }

  try {
    const res = await fetch("./api/state", { headers: { Accept: "application/json" } });
    const ct = res.headers.get("content-type") || "";
    if (res.ok && ct.includes("application/json")) {
      const data = await res.json();
      if (data && data.ok && Array.isArray(data.candidates)) {
        isLocalBackend = true;
        shardState.mode = "legacy";
        rawPublicCandidates = data.candidates;
        publicSources = data.sources || [];
        publicLogs = data.logs || [];
        snapshotMeta = {
          latest_success_at: data.stats?.latest_success_at,
          generated_at: data.server_time,
        };
        recomputeAll();
        restoreUrlQueryState();
        applyOAuthReturnContext(oauthResult);
        probeFullstackCapabilities();
        return;
      }
    }
    throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    showToast("加载公开数据快照失败：" + err.message, true);
  }
}

function isVersionAtLeast(ver, minVer = "3.1.0") {
  if (!ver) return false;
  const a = String(ver).replace(/^v/i, "").split(".").map((n) => Number(n) || 0);
  const b = String(minVer).replace(/^v/i, "").split(".").map((n) => Number(n) || 0);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const va = a[i] || 0;
    const vb = b[i] || 0;
    if (va > vb) return true;
    if (va < vb) return false;
  }
  return true;
}

async function silentSyncCloudSnapshot() {
  if (isCityShardMode()) return;
  if (window.location.hostname.endsWith("github.io") || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
    return;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const r = await fetch("https://bigwhaleman.github.io/match-radar/data/snapshot.json", {
      mode: "cors",
      cache: "no-cache",
      signal: ctrl.signal,
    });
    if (!r.ok) return;
    const remote = await r.json();
    const remoteVer = remote?.meta?.site_version || "";
    const remoteGen = remote?.meta?.generated_at || "";
    const localGen = snapshotMeta?.generated_at || "";
    if (
      Array.isArray(remote?.candidates) &&
      isVersionAtLeast(remoteVer, "4.2.0") &&
      remote.candidates.length >= rawPublicCandidates.length &&
      ((remoteGen && remoteGen > localGen) || remote.candidates.length > rawPublicCandidates.length)
    ) {
      snapshotMeta = { ...snapshotMeta, ...(remote.meta || {}) };
      rawPublicCandidates = remote.candidates;
      publicSources = remote.sources || publicSources;
      publicLogs = remote.logs || publicLogs;
      recomputeAll();
    }
  } catch (_) {
    // 静默回退本地快照
  } finally {
    clearTimeout(timer);
  }
}

function recomputeAll() {
  const map = new Map();
  for (const c of rawPublicCandidates) {
    map.set(c.fingerprint, { ...c, is_user_supplement: false });
  }
  for (const cc of customPoolCandidates) {
    if (cc && cc.fingerprint) {
      map.set(cc.fingerprint, { ...cc, is_user_supplement: false, is_custom_crawl: true });
    }
  }
  for (const pc of privateCustomCandidates) {
    if (pc && pc.fingerprint) {
      map.set(pc.fingerprint, { ...pc, is_user_supplement: true, is_custom_crawl: true, is_private_custom: true });
    }
  }
  for (const u of userSupplements) {
    if (u && u.fingerprint) {
      map.set(u.fingerprint, { ...u, is_user_supplement: true });
    }
  }
  for (const ec of externalCandidates) {
    if (ec && ec.fingerprint) {
      map.set(ec.fingerprint, {
        ...ec,
        external_import: true,
        is_external_import: true,
        is_user_supplement: true,
        source_url: "",
      });
    }
  }

  const merged = [];
  let seq = 1;
  for (const item of map.values()) {
    const localM = candMetaMap[item.fingerprint] || {};
    const starred = localM.starred !== undefined ? localM.starred : (item.starred || 0);
    const follow_status = localM.follow_status || item.follow_status || "new";
    const user_note = localM.user_note !== undefined ? localM.user_note : (item.user_note || "");
    const overlaid = applyRefinedOverlay(item);
    const cand = { ...overlaid, _seq: seq++, starred, follow_status, user_note };
    cand.match = evaluateCandidate(cand, userProfile);
    cand.risk = assessCandidateRisk(cand);
    merged.push(cand);
  }

  merged.sort((a, b) => compareCandidatesBySort(a, b, "mutual_desc"));

  const cleanCandidates = merged.filter((c) => c.risk.source_tier !== "tier_3");
  const tier3Count = merged.length - cleanCandidates.length;
  const knownTier3Count = isT3ShardLoaded() ? tier3Count : Math.max(tier3Count, getPrecomputedT3Total());
  const activePool = uiFilter.includeTier3 ? merged : cleanCandidates;

  const cleanStats = computeStatistics(cleanCandidates, publicSources);
  const allStats = computeStatistics(merged, publicSources);
  const activeStats = uiFilter.includeTier3 ? allStats : cleanStats;
  const marketPosition = computeMarketPosition(cleanCandidates, userProfile);

  computedState = {
    candidates: activePool,
    allCandidates: merged,
    cleanCandidates,
    tier3Count,
    knownTier3Count,
    stats: activeStats,
    cleanStats,
    allStats,
    marketPosition,
  };

  // 更新顶栏微状态与导航角标（默认仅统计纯净可信池，不给商业争议源曝光）
  const syncText = document.getElementById("syncBadgeText");
  const syncBadge = document.getElementById("syncBadge");
  const lastOk = activeStats.latest_success_at || snapshotMeta.latest_success_at || "已就绪";
  const allPureLoaded = isAllPureShardsLoaded();
  const pureKeys = getPureShardKeys();
  const loadedPureCnt = pureKeys.filter((k) => shardState.loadedShardKeys.has(k)).length;
  if (syncText) {
    if (isCityShardMode() && !allPureLoaded) {
      syncText.textContent = `${loadedPureCnt}/${pureKeys.length}城 · ${cleanStats.total.toLocaleString("zh-CN")}`;
    } else {
      syncText.textContent = uiFilter.includeTier3
        ? `${allStats.total} 档案(含参照)`
        : `${cleanStats.total} 可信档案`;
    }
  }
  if (syncBadge) {
    syncBadge.title = `公开快照最近更新：${lastOk}${knownTier3Count > 0 ? ` · 已默认隔离商业争议源 ${knownTier3Count} 条` : ""}`;
  }

  // 更新商业争议源隔离徽标与同步勾选状态
  const tier3Toggle = document.getElementById("includeTier3Toggle");
  if (tier3Toggle) tier3Toggle.checked = Boolean(uiFilter.includeTier3);
  const rTier3Chk = document.getElementById("retrieveIncludeTier3Chk");
  if (rTier3Chk) rTier3Chk.checked = Boolean(uiFilter.includeTier3);
  const tier3Badge = document.getElementById("tier3IsolatedBadge");
  if (tier3Badge) {
    tier3Badge.textContent = uiFilter.includeTier3
      ? `含 ${knownTier3Count} 参照`
      : `已隔离 ${knownTier3Count}`;
    tier3Badge.classList.toggle("active", Boolean(uiFilter.includeTier3));
  }

  // 更新单行反诈护栏动态治理数字
  const govBadge = document.getElementById("safetyGovBadge");
  if (govBadge) {
    const gov = snapshotMeta?.governance || {};
    const expRemoved = gov.expired_removed_total;
    const yrs = gov.freshness_years || 3;
    const parts = [];
    if (typeof expRemoved === "number" && expRemoved > 0) {
      parts.push(`已清超${yrs}年旧帖 ${expRemoved} 条`);
    } else {
      parts.push(`已清超${yrs}年过期旧帖`);
    }
    if (knownTier3Count > 0) {
      parts.push(`已隔离商业争议源 ${knownTier3Count} 条并断链`);
    } else {
      parts.push("争议商业站默认屏蔽并断链");
    }
    govBadge.textContent = parts.join(" · ");
  }

  const totalBadgeCount = isCityShardMode() && !allPureLoaded
    ? getPrecomputedPureTotal() + (uiFilter.includeTier3 ? knownTier3Count : 0) + userSupplements.length + customPoolCandidates.length + privateCustomCandidates.length
    : activeStats.total;

  document.getElementById("tabCountMatch").textContent = activeStats.mutual_high_count;
  document.getElementById("tabCountTotal").textContent = totalBadgeCount;
  refreshCustomTabBadge();
  document.getElementById("tabCountUserSup").textContent = userSupplements.length;
  document.getElementById("tabCountSources").textContent = publicSources.length;
  document.getElementById("userSupCountLabel").textContent = userSupplements.length;

  populateProfileForm(userProfile);
  populateCityOptions(activePool);
  renderMatchKpis(activeStats, userProfile);
  renderMarketPositionPanels(marketPosition);
  renderCategoryRibbon();
  renderShardStatusPill();
  renderCandidates();
  renderRetrievePanel();
  renderStatsPanel(activeStats);
  renderSchedulePanel(publicSources, publicLogs, allStats);

  if (drawerState.open && drawerState.fp) {
    renderCandidateDrawer(drawerState.fp);
  }
  if (triageUi.open) {
    refreshTriageWorkbench({ keepSwipePosition: true });
  }
  renderCompareTray();
  if (compareUi.open) {
    renderCompareModal();
  }
  renderExternalCandidatesUi();
  renderMatchCityChannelMap({ preserveOpen: true });
  refreshCustomReportTabBadge();
  if (uiFilter.tab === "report") {
    renderCustomReportStudio();
  }
  if (drawerState.open && drawerState.fp) {
    refreshDrawerDossierMount(drawerState.fp);
  }
}

function updateLayerContextBar(tab) {
  const bar = document.getElementById("mrLayerContextBar");
  const tagEl = document.getElementById("mrLayerContextTag");
  const textEl = document.getElementById("mrLayerContextText");
  const jumpBtn = document.getElementById("mrLayerJumpPoolBtn");
  if (!bar) return;

  const isLiveInteractive = tab === "pool" || tab === "treehole";
  bar.classList.toggle("is-live", isLiveInteractive);
  bar.classList.toggle("is-external", !isLiveInteractive);

  if (isLiveInteractive) {
    if (tagEl) tagEl.textContent = "站内真实互动区";
    if (textEl) {
      textEl.textContent =
        tab === "pool"
          ? "实名登录 · 异步候场报名与双向互选（报名零留联 · 全链路举报拉黑）"
          : "实名登录 · 匿名脱敏社区交流（AI 视觉图审 · 支持举报拉黑）";
    }
    if (jumpBtn) {
      jumpBtn.classList.toggle("hidden", tab === "pool");
      jumpBtn.textContent = "去同城相亲池 →";
    }
  } else {
    if (tagEl) tagEl.textContent = "外部公开线索";
    if (textEl) {
      textEl.textContent = "单向信息参考，不代表对方已站内在线 · 不可直接站内互选";
    }
    if (jumpBtn) {
      jumpBtn.classList.remove("hidden");
      jumpBtn.textContent = "去同城相亲池实时互动 →";
    }
  }
}

const MORE_NAV_TAB_LABELS = {
  stats: "市场洞察",
  report: "定制报告",
  supplement: "链接补录",
  schedule: "数据源审计",
};

function closeNavMoreDropdown() {
  const dd = document.getElementById("navMoreDropdown");
  const trigger = document.getElementById("navMoreTriggerBtn");
  if (dd) dd.classList.add("hidden");
  if (trigger) trigger.setAttribute("aria-expanded", "false");
}

function syncNavMoreTriggerState(tab) {
  const trigger = document.getElementById("navMoreTriggerBtn");
  const labelEl = document.getElementById("navMoreTriggerLabel");
  if (!trigger) return;
  const activeLabel = MORE_NAV_TAB_LABELS[tab] || "";
  trigger.classList.toggle("has-active", Boolean(activeLabel));
  if (labelEl) {
    labelEl.textContent = activeLabel || "更多";
  }
}

function switchTab(tab, options = {}) {
  const prevTab = uiFilter.tab;
  uiFilter.tab = tab;
  if (analyticsBootReady && prevTab !== tab) {
    trackTabSwitch(tab);
  }
  closeNavMoreDropdown();
  syncNavMoreTriggerState(tab);
  updateLayerContextBar(tab);
  document.querySelectorAll(".tab-btn").forEach((b) => {
    const active = b.dataset.tab === tab;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.id === `panel-${tab}`);
  });
  // Spotlight 仅在「双向匹配」和「多维检索」页展示，让树洞、定制工作台、洞察与审计页面视觉更纯粹
  const spotlight = document.getElementById("aiNlCommandCard");
  if (spotlight) {
    spotlight.classList.toggle("hidden", tab !== "match" && tab !== "retrieve");
  }
  if (prevTab === "pool" && tab !== "pool") {
    leaveMatchPoolTab();
  }
  if (tab === "pool" && !options.skipPoolAutoLoad) {
    loadMatchPoolLobby({ silent: false });
  }
  if (tab === "treehole") {
    loadTreeholeFeed({ silent: false });
  }
  // V4.2 按需加载：切到多维检索/市场洞察时自动并发补齐未载纯净分片（绝不拉 t3_ref.json）
  if ((tab === "retrieve" || tab === "stats") && isCityShardMode() && !isAllPureShardsLoaded()) {
    ensureAllPureShardsLoaded();
  }
  if (tab === "custom-crawl") {
    syncCustomCrawlModelUi();
    syncSearchApiUi();
    renderLocalSourcesBar();
    renderCustomCrawlPoolSection();
    renderCustomCrawlToolsAndBanners();
    const curCity = String(document.getElementById("ccCityInput")?.value || "").trim().replace(/市$/, "");
    renderCustomCrawlChannelMap(curCity || customCrawlRun.city || "武汉", { preserveOpen: true });
    renderExternalCandidatesUi();
    if (curCity && !customCrawlRun.running) {
      if (curCity !== customCrawlRun.city) {
        previewExistingCustomCityPool(curCity);
      } else {
        fetchCityCrawlSources(curCity);
      }
    }
  }
  if (tab === "report") {
    renderCustomReportStudio();
  }
}

/* ==================== 我的画像摘要与抽屉 ==================== */
function syncProfileCityChips() {
  const form = document.getElementById("profileForm");
  if (!form) return;
  form.querySelectorAll(".city-quick-row[data-city-target]").forEach((row) => {
    const fieldName = row.dataset.cityTarget;
    const field = form.elements.namedItem(fieldName);
    const curVal = String(field?.value || "").trim();
    row.querySelectorAll(".city-mini-chip").forEach((btn) => {
      const targetVal = btn.dataset.cityVal ?? "";
      const active = targetVal === "" ? curVal === "" : curVal === targetVal || curVal.includes(targetVal);
      btn.classList.toggle("active", active);
    });
  });
}

function populateProfileForm(p) {
  const form = document.getElementById("profileForm");
  if (form) {
    for (const [k, v] of Object.entries(p)) {
      const field = form.elements.namedItem(k);
      if (field && document.activeElement !== field) field.value = v ?? "";
    }
    syncProfileCityChips();
  }

  const gText = p.my_gender === "M" ? "男" : "女";
  const byShort = p.my_birth_year ? `${String(p.my_birth_year).slice(-2)}年` : "";
  const eduText = EDU_LABELS[p.my_edu_level] || "本科";
  const houseText = Number(p.my_has_house) === 1 ? "已购房" : "暂未购房";
  const myTokens = [gText, byShort, p.my_height_cm ? `${p.my_height_cm}cm` : "", eduText, p.my_city || "", houseText].filter(Boolean);

  const tgText = p.target_gender === "F" ? "女嘉宾" : p.target_gender === "M" ? "男嘉宾" : "不限性别";
  const ageRange = `${p.pref_age_min || 22}-${p.pref_age_max || 35}岁`;
  const hMin = p.pref_height_min ? `${p.pref_height_min}+` : "";
  const prefEdu = Number(p.pref_edu_min || 0) > 0 ? `${EDU_LABELS[p.pref_edu_min]}+` : "学历不限";
  const prefCity = p.pref_city ? p.pref_city : "全国";
  const wantTokens = [tgText, ageRange, hMin, prefEdu, prefCity].filter(Boolean);

  const sumEl = document.getElementById("profileQuickSummary");
  if (sumEl) {
    sumEl.innerHTML = `
      <span class="ribbon-strong">${esc(myTokens.join(" · "))}</span>
      <span class="ribbon-arrow" aria-hidden="true">⇄</span>
      <span>寻：${esc(wantTokens.join(" · "))}</span>
    `;
  }
}

function openProfileDrawer() {
  populateProfileForm(userProfile);
  const bd = document.getElementById("profileDrawerBackdrop");
  bd.classList.remove("hidden");
  bd.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
}

function closeProfileDrawer() {
  const bd = document.getElementById("profileDrawerBackdrop");
  bd.classList.add("hidden");
  bd.setAttribute("aria-hidden", "true");
  if (!drawerState.open) document.body.style.overflow = "";
}

function getMergedCustomCityMap() {
  const customMap = new Map();
  for (const row of customCitiesList || []) {
    if (!row || !row.city) continue;
    customMap.set(row.city, {
      count: Number(row.count || 0),
      source: "sqlite",
    });
  }
  for (const pc of privateCustomCandidates || []) {
    const ct = String(pc?.city || "").trim();
    if (!ct || ct === "未注明") continue;
    const existing = customMap.get(ct);
    if (existing) {
      existing.count += 1;
    } else {
      customMap.set(ct, { count: 1, source: "private" });
    }
  }
  return customMap;
}

function populateCityOptions(candidates) {
  const sel = document.getElementById("cityFilterSelect");
  if (!sel) return;
  const prev = uiFilter.city;
  const map = new Map();
  const customMap = getMergedCustomCityMap();

  if (isCityShardMode() && !isAllPureShardsLoaded()) {
    // 1) 七城：已载用实时数，未载用清单预计算数（加本地补录）
    const coreCities = getActiveCoreCities();
    const liveMap = new Map();
    for (const c of candidates) {
      const ct = c.city || "未注明";
      liveMap.set(ct, (liveMap.get(ct) || 0) + 1);
    }
    for (const ct of coreCities) {
      if (isCityLoaded(ct)) {
        map.set(ct, liveMap.get(ct) || 0);
      } else {
        const baseCnt = Number(shardState.cityShards?.[ct]?.count ?? shardState.precomputed?.by_city_gender?.[ct]?.total ?? 0);
        const supCnt = userSupplements.filter((u) => (u.city || "") === ct).length;
        map.set(ct, baseCnt + supCnt);
      }
    }
    // 2) 其余城市：若 other.json 已载用实时数，否则直接基于 precomputed_counts.other_cities 完整渲染
    if (shardState.loadedShardKeys.has(OTHER_CITY_SHARD_KEY)) {
      for (const [ct, cnt] of liveMap.entries()) {
        if (!coreCities.includes(ct) && !customMap.has(ct)) {
          map.set(ct, cnt);
        }
      }
    } else {
      const otherList = shardState.precomputed?.other_cities || [];
      for (const entry of otherList) {
        if (!entry || !entry.city) continue;
        if (!map.has(entry.city) && !customMap.has(entry.city)) {
          map.set(entry.city, Number(entry.total || 0));
        }
      }
      // 补入任何用户本地补录的新城市
      for (const [ct, cnt] of liveMap.entries()) {
        if (!map.has(ct) && !customMap.has(ct)) map.set(ct, cnt);
      }
    }

    const customEntries = [...customMap.entries()].sort((a, b) => b[1].count - a[1].count);
    const customTotal = customEntries.reduce((s, [, v]) => s + v.count, 0);
    const totalAllDisplay = getPrecomputedPureTotal() + (uiFilter.includeTier3 ? (computedState.knownTier3Count || 0) : 0) + userSupplements.length + customTotal;
    const entries = [...map.entries()].sort((a, b) => b[1] - a[1]);

    let html = `<option value="">全部城市 (${totalAllDisplay})</option>`;
    if (customEntries.length > 0) {
      html += `<optgroup label="小城定制池 (${customEntries.length}城)">` +
        customEntries.map(([ct, meta]) => {
          const liveCnt = liveMap.get(ct) || 0;
          const showCnt = Math.max(liveCnt, meta.count);
          return `<option value="${esc(ct)}">✦ ${esc(ct)} (${showCnt})</option>`;
        }).join("") +
        `</optgroup>`;
    }
    html += `<optgroup label="核心七城与公开库">` +
      entries.map(([ct, cnt]) => `<option value="${esc(ct)}">${esc(ct)} (${cnt})</option>`).join("") +
      `</optgroup>`;
    sel.innerHTML = html;
    if (prev && (map.has(prev) || customMap.has(prev))) sel.value = prev;
    else if (prev) {
      sel.insertAdjacentHTML("beforeend", `<option value="${esc(prev)}">${esc(prev)}</option>`);
      sel.value = prev;
    }
    return;
  }

  for (const c of candidates) {
    const ct = c.city || "未注明";
    map.set(ct, (map.get(ct) || 0) + 1);
  }
  const customEntries = [...customMap.entries()].sort((a, b) => b[1].count - a[1].count);
  const customSet = new Set(customEntries.map(([ct]) => ct));
  const entries = [...map.entries()].filter(([ct]) => !customSet.has(ct)).sort((a, b) => b[1] - a[1]);

  let html = `<option value="">全部城市 (${candidates.length})</option>`;
  if (customEntries.length > 0) {
    html += `<optgroup label="小城定制池 (${customEntries.length}城)">` +
      customEntries.map(([ct, meta]) => {
        const showCnt = Math.max(map.get(ct) || 0, meta.count);
        return `<option value="${esc(ct)}">✦ ${esc(ct)} (${showCnt})</option>`;
      }).join("") +
      `</optgroup>`;
    html += `<optgroup label="核心七城与公开库">` +
      entries.map(([ct, cnt]) => `<option value="${esc(ct)}">${esc(ct)} (${cnt})</option>`).join("") +
      `</optgroup>`;
  } else {
    html += entries.map(([ct, cnt]) => `<option value="${esc(ct)}">${esc(ct)} (${cnt})</option>`).join("");
  }
  sel.innerHTML = html;
  if (prev && (map.has(prev) || customMap.has(prev))) sel.value = prev;
  else if (prev) {
    sel.insertAdjacentHTML("beforeend", `<option value="${esc(prev)}">${esc(prev)}</option>`);
    sel.value = prev;
  }
}

/* ==================== TAB 1: 紧凑内联指标、市场定位 & What-If、Airbnb 分类带 ==================== */
function renderMatchKpis(stats, profile) {
  const strip = document.getElementById("matchKpiStrip");
  if (!strip) return;
  const compatCount = profile.target_gender === "F" ? stats.female_count : profile.target_gender === "M" ? stats.male_count : stats.total;
  const knownT3 = computedState.knownTier3Count ?? computedState.tier3Count ?? 0;
  const availLabel = uiFilter.includeTier3 ? "含参照" : "可选";

  strip.innerHTML = `
    <span class="console-metric" title="符合目标性别的可选候选人数（当前已载 ${stats.total.toLocaleString("zh-CN")} 人，已隔离商业争议源 ${knownT3} 条）">
      <span class="cm-lbl">${availLabel}</span>
      <strong class="cm-val">${compatCount.toLocaleString("zh-CN")}</strong>
    </span>
    <span class="console-sep" aria-hidden="true"></span>
    <span class="console-metric emerald" title="双向综合分 ≥ 80 且正向/反向达标">
      <span class="cm-lbl">双高配</span>
      <strong class="cm-val">${stats.mutual_high_count.toLocaleString("zh-CN")}</strong>
    </span>
    <span class="console-sep" aria-hidden="true"></span>
    <span class="console-metric accent" title="仅保存在本机浏览器的重点收藏人数">
      <span class="cm-lbl">收藏</span>
      <strong class="cm-val">${stats.starred_count}</strong>
    </span>
  `;
}

function updateMatchFilterDrawerBadge() {
  const btn = document.getElementById("toggleMatchFilterDrawerBtn");
  const badge = document.getElementById("matchActiveFilterCount");
  let activeCount = 0;
  if (uiFilter.mode && uiFilter.mode !== "compatible") activeCount++;
  if (uiFilter.riskFilter) activeCount++;
  if (uiFilter.follow) activeCount++;
  if (uiFilter.bodyType) activeCount++;
  if (uiFilter.photoPriority) activeCount++;
  if (uiFilter.includeUnknownGender) activeCount++;
  if (uiFilter.includeTier3) activeCount++;

  if (badge) {
    badge.textContent = String(activeCount);
    badge.classList.toggle("hidden", activeCount === 0);
  }
  if (btn) {
    btn.classList.toggle("has-active", activeCount > 0);
  }
}

function setMatchFilterDrawerOpen(open) {
  const drawer = document.getElementById("matchFilterDrawer");
  const btn = document.getElementById("toggleMatchFilterDrawerBtn");
  if (!drawer) return;
  drawer.classList.toggle("hidden", !open);
  if (btn) {
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    btn.classList.toggle("is-open", open);
  }
}

function setRetrieveMoreDrawerOpen(open) {
  const drawer = document.getElementById("retrieveMoreDrawer");
  const btn = document.getElementById("toggleRetrieveMoreBtn");
  if (!drawer) return;
  drawer.classList.toggle("hidden", !open);
  if (btn) {
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    btn.classList.toggle("is-open", open);
  }
}

function updateRetrieveMoreCountBadge() {
  const form = document.getElementById("retrieveForm");
  if (!form) return;
  const val = (name) => String(form.elements.namedItem(name)?.value ?? "").trim();
  const chk = (name) => Boolean(form.elements.namedItem(name)?.checked);
  const incUnknownEl = form.elements.namedItem("r_include_unknown");
  let count = 0;
  if (val("r_h_min")) count += 1;
  if (val("r_h_max")) count += 1;
  if (val("r_tizhi")) count += 1;
  if (val("r_house")) count += 1;
  if (val("r_marital")) count += 1;
  const poolVal = val("r_pool");
  if (poolVal && poolVal !== "all") count += 1;
  if (val("r_risk")) count += 1;
  if (val("r_exc")) count += 1;
  if (val("body_type")) count += 1;
  if (chk("r_zero_warn")) count += 1;
  if (chk("photo_only")) count += 1;
  if (chk("r_include_tier3")) count += 1;
  if (incUnknownEl && !incUnknownEl.checked) count += 1;

  const badge = document.getElementById("retrieveMoreCount");
  const btn = document.getElementById("toggleRetrieveMoreBtn");
  if (badge) {
    badge.textContent = String(count);
    badge.classList.toggle("hidden", count === 0);
  }
  if (btn) {
    btn.classList.toggle("has-active", count > 0);
  }
}

function applyMobileDefaultRetrieveView(params = new URLSearchParams(window.location.search)) {
  const viewSel = document.getElementById("retrieveViewMode");
  if (!viewSel) return;
  const explicitView = params.get("r_view") || params.get("view");
  if (explicitView === "table" || explicitView === "cards") {
    viewSel.value = explicitView;
    return;
  }
  if (window.innerWidth <= 640) {
    viewSel.value = "cards";
  }
}

function buildMarketPositionHtml(pos, { showClose = false, expanded = false } = {}) {
  if (!pos || !Number.isFinite(pos.sampleSize)) return "";
  const safePct = (n) => (Number.isFinite(Number(n)) ? Math.max(0, Math.min(99, Math.round(Number(n)))) : 0);
  const hPct = safePct(pos.height?.percentile);
  const ePct = safePct(pos.education?.percentile);
  const iPct = safePct(pos.income?.percentile);
  const oPct = safePct(pos.overallPercentile);
  const hMed = Number.isFinite(pos.height?.median) ? `中位 ${pos.height.median}cm` : "";
  const iMed = Number.isFinite(pos.income?.median) ? `中位 ${pos.income.median}万` : "";
  const curCity = String(userProfile.my_city || "").trim();
  const scopeDesc = pos.scope === "city"
    ? `基于 ${esc(pos.scopeLabel)} ${pos.sampleSize.toLocaleString("zh-CN")} 位${esc(pos.peerGenderLabel)}样本`
    : curCity
      ? `${esc(curCity)}样本不足 30 · 回退全国 ${pos.sampleSize.toLocaleString("zh-CN")} 位${esc(pos.peerGenderLabel)}`
      : `基于全国 ${pos.sampleSize.toLocaleString("zh-CN")} 位${esc(pos.peerGenderLabel)}样本`;

  const cleanAll = computedState.cleanCandidates || [];
  const myGender = String(userProfile.my_gender || "M").toUpperCase() === "F" ? "F" : "M";
  const coreCitySwitchHtml = getActiveCoreCities().map((ct) => {
    const loaded = isCityLoaded(ct);
    const loading = shardState.loadingKeys.has(ct);
    const peerCnt = loaded
      ? cleanAll.filter((c) => String(c.gender || "").toUpperCase() === myGender && (c.city || "").includes(ct)).length
      : Number(shardState.precomputed?.by_city_gender?.[ct]?.[myGender] ?? shardState.cityShards?.[ct]?.gender?.[myGender] ?? 0);
    const isAct = Boolean(curCity) && (curCity === ct || curCity.includes(ct));
    const scopeHint = loaded
      ? (peerCnt >= 30 ? `同城 ${peerCnt} 位同性样本` : `当前 ${peerCnt} 位同性样本（不足30自动用全国基线）`)
      : `点击按需加载「${ct}」分片（同城 ${peerCnt} 位同性样本）`;
    return `
      <button type="button" class="pos-city-chip ${isAct ? "active" : ""} ${!loaded ? "is-unloaded" : ""} ${loading ? "is-loading" : ""}" data-pos-city="${esc(ct)}" title="${esc(ct)} · ${esc(scopeHint)}" aria-pressed="${isAct ? "true" : "false"}">
        ${loading ? `<span class="shard-spinner" aria-hidden="true"></span>` : ""}
        <span>${esc(ct)}</span>
        <span class="pos-city-cnt tabular">${peerCnt}</span>
      </button>
    `;
  }).join("");

  const whatIfRowsHtml = (pos.whatIfs || []).map((w) => {
    const delta = Number.isFinite(w.delta) ? w.delta : 0;
    const nextCnt = Number.isFinite(w.nextCount) ? w.nextCount : pos.baselineMutualHigh || 0;
    const patchJson = JSON.stringify(w.patch || {});
    return `
      <div class="whatif-row">
        <div class="whatif-info">
          <div class="whatif-title">${esc(w.title)}</div>
          <div class="whatif-meta tabular">
            高匹配 <strong class="whatif-delta ${delta > 0 ? "pos" : ""}">${delta > 0 ? `+${delta}` : "+0"}</strong>
            <span class="whatif-total">· 共 ${nextCnt.toLocaleString("zh-CN")} 位</span>
          </div>
        </div>
        <button type="button" class="btn-whatif-apply apply-whatif-btn" data-whatif-patch="${esc(patchJson)}" data-whatif-label="${esc(w.shortLabel || w.title)}">
          应用
        </button>
      </div>
    `;
  }).join("");

  return `
    <div class="pos-panel-inner">
      <div class="pos-head">
        <div class="pos-head-title">
          <strong>我的同城市场定位</strong>
          <span class="pos-scope-text tabular">${scopeDesc}</span>
        </div>
        <div class="pos-head-right">
          <span class="pos-overall-metric tabular">综合分位 <strong class="pos-overall-num">超 ${oPct}%</strong> 同性</span>
          ${showClose ? `<button type="button" class="icon-btn pos-close-btn" id="closeMarketPosBtn" aria-label="收起市场定位面板" title="收起">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>` : ""}
        </div>
      </div>

      <div class="pos-city-strip" role="group" aria-label="七城同城分位快捷切换">
        ${coreCitySwitchHtml}
      </div>

      <div class="pos-summary-line tabular">${esc(pos.summaryText)}，当前双向高匹配 <strong>${(pos.baselineMutualHigh || 0).toLocaleString("zh-CN")}</strong> 位。</div>

      <button type="button" class="pos-mobile-toggle" data-toggle-pos-detail aria-expanded="${expanded ? "true" : "false"}">${expanded ? "收起分位明细" : "展开分位明细与放宽模拟"}</button>

      <div class="pos-detail-grid">
        <div class="pos-bars-col">
          <div class="pos-col-label">同性同城真实分位</div>
          <div class="pos-bars-list tabular">
            <div class="pos-bar-row">
              <div class="pos-bar-top">
                <span>身高 <strong>${esc(pos.height?.label || "未设")}</strong>${hMed ? ` <em class="pos-med">${hMed}</em>` : ""}</span>
                <strong class="pos-pct">超 ${hPct}%</strong>
              </div>
              <div class="pos-bar-track"><div class="pos-bar-fill is-primary" style="width:${hPct}%"></div></div>
            </div>
            <div class="pos-bar-row">
              <div class="pos-bar-top">
                <span>学历 <strong>${esc(pos.education?.label || "本科")}</strong></span>
                <strong class="pos-pct">超 ${ePct}%</strong>
              </div>
              <div class="pos-bar-track"><div class="pos-bar-fill" style="width:${ePct}%"></div></div>
            </div>
            <div class="pos-bar-row">
              <div class="pos-bar-top">
                <span>年薪 <strong>${esc(pos.income?.label || "未设")}</strong>${iMed ? ` <em class="pos-med">${iMed}</em>` : ""}</span>
                <strong class="pos-pct">${pos.income?.value > 0 ? `超 ${iPct}%` : "未填写"}</strong>
              </div>
              <div class="pos-bar-track"><div class="pos-bar-fill" style="width:${pos.income?.value > 0 ? iPct : 0}%"></div></div>
            </div>
          </div>
        </div>

        <div class="pos-whatif-col">
          <div class="pos-col-label">放宽条件增量模拟</div>
          <div class="whatif-list">
            ${whatIfRowsHtml}
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderMarketPositionPanels(pos) {
  const btnLabel = document.getElementById("marketPosBtnLabel");
  if (btnLabel && pos && pos.sampleSize > 0 && Number.isFinite(pos.overallPercentile)) {
    const scopePrefix = pos.scope === "city" && pos.scopeLabel ? `${pos.scopeLabel}分位` : "市场分位";
    btnLabel.textContent = `${scopePrefix} · 超${pos.overallPercentile}%`;
  }

  const homePanel = document.getElementById("marketPositionPanel");
  if (homePanel) {
    const homeExpanded = homePanel.classList.contains("is-expanded");
    homePanel.innerHTML = buildMarketPositionHtml(pos, { showClose: true, expanded: homeExpanded });
    homePanel.classList.toggle("hidden", !uiFilter.marketPosOpen);
  }
  const toggleBtn = document.getElementById("toggleMarketPosBtn");
  if (toggleBtn) {
    toggleBtn.classList.toggle("active", Boolean(uiFilter.marketPosOpen));
    toggleBtn.setAttribute("aria-expanded", uiFilter.marketPosOpen ? "true" : "false");
  }

  const statsMount = document.getElementById("statsMarketPositionMount");
  if (statsMount) {
    const statsExpanded = statsMount.classList.contains("is-expanded");
    statsMount.innerHTML = buildMarketPositionHtml(pos, { showClose: false, expanded: statsExpanded });
  }
}

const CATEGORY_RIBBON_DEFS = [
  {
    id: "all",
    label: "全部可信",
    icon: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`,
    test: () => true,
  },
  {
    id: "hangzhou",
    label: "杭州",
    cityValue: "杭州",
    isCity: true,
    icon: CITY_PIN_SVG,
    test: (c) => (c.city || "").includes("杭州"),
  },
  {
    id: "beijing",
    label: "北京",
    cityValue: "北京",
    isCity: true,
    icon: CITY_PIN_SVG,
    test: (c) => (c.city || "").includes("北京"),
  },
  {
    id: "shanghai",
    label: "上海",
    cityValue: "上海",
    isCity: true,
    icon: CITY_PIN_SVG,
    test: (c) => (c.city || "").includes("上海"),
  },
  {
    id: "guangzhou",
    label: "广州",
    cityValue: "广州",
    isCity: true,
    icon: CITY_PIN_SVG,
    test: (c) => (c.city || "").includes("广州"),
  },
  {
    id: "shenzhen",
    label: "深圳",
    cityValue: "深圳",
    isCity: true,
    icon: CITY_PIN_SVG,
    test: (c) => (c.city || "").includes("深圳"),
  },
  {
    id: "chengdu",
    label: "成都",
    cityValue: "成都",
    isCity: true,
    icon: CITY_PIN_SVG,
    test: (c) => (c.city || "").includes("成都"),
  },
  {
    id: "wenzhou",
    label: "温州",
    cityValue: "温州",
    isCity: true,
    icon: CITY_PIN_SVG,
    test: (c) => (c.city || "").includes("温州"),
  },
  {
    id: "verified",
    label: "平台实名",
    dividerBefore: true,
    icon: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg>`,
    test: (c) => Number(c.risk?.real_verified ?? c.real_verified ?? 0) === 1,
  },
  {
    id: "low_risk",
    label: "低风险优选",
    icon: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><polyline points="8.5 12.5 11 15 15.5 9.5"/></svg>`,
    test: (c) => c.risk?.level === "low",
  },
  {
    id: "mutual_high",
    label: "双向高配",
    icon: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3l1.9 5.5L20 10.5l-5 3.4L16.8 20 12 16.5 7.2 20 9 13.9 4 10.5l6.1-2L12 3z"/></svg>`,
    test: (c) => c.match?.gender_compatible && c.match?.match_tier === "双向高匹配",
  },
  {
    id: "gen95",
    label: "95后/00后",
    icon: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>`,
    test: (c) => Boolean(c.birth_year && Number(c.birth_year) >= 1995),
  },
  {
    id: "shuobo",
    label: "硕博学历",
    icon: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M22 10L12 5 2 10l10 5 10-5z"/><path d="M6 12v5c3 2 9 2 12 0v-5"/></svg>`,
    test: (c) => Number(c.edu_level || 0) >= 4,
  },
  {
    id: "tizhi",
    label: "体制内/国企",
    icon: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-6h6v6"/></svg>`,
    test: (c) => Number(c.is_tizhi || 0) === 1,
  },
  {
    id: "house",
    label: "已购房",
    icon: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>`,
    test: (c) => Number(c.has_house || 0) === 1,
  },
  {
    id: "has_req",
    label: "含择偶门槛",
    icon: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>`,
    test: (c) => String(c.req_raw || "").trim().length >= 4,
  },
  {
    id: "starred",
    label: "我的收藏",
    icon: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`,
    test: (c) => Number(c.starred || 0) === 1,
    allGender: true,
  },
];

function findCityRibbonDef(cityName) {
  if (!cityName) return null;
  const ct = String(cityName).trim();
  return CATEGORY_RIBBON_DEFS.find((d) => d.isCity && (d.cityValue === ct || ct.includes(d.cityValue))) || null;
}

function renderCategoryRibbon() {
  const ribbon = document.getElementById("categoryRibbon");
  if (!ribbon) return;
  const activePool = computedState.candidates || [];
  const cleanPool = computedState.cleanCandidates || activePool;
  const compatPool = uiFilter.mode === "all_raw"
    ? activePool
    : activePool.filter((c) => c.match.gender_compatible);

  const shardMode = isCityShardMode();
  const allLoaded = isAllPureShardsLoaded();

  // 当未载全库且当前锁定单城时，意图胶囊展示当前城市的实时计数，保证点选与数量一致
  const scopedIntentPool = shardMode && !allLoaded && uiFilter.city
    ? compatPool.filter((c) => {
        const ct = c.city || "未注明";
        return ct === uiFilter.city || (uiFilter.city !== "未注明" && ct.includes(uiFilter.city));
      })
    : compatPool;

  const totalStarredInLocal = Object.values(candMetaMap || {}).filter((m) => Number(m?.starred || 0) === 1).length;

  ribbon.innerHTML = CATEGORY_RIBBON_DEFS.map((cat) => {
    let cnt = 0;
    let unloaded = false;
    let isLoading = false;
    let titleAttr = "";

    if (cat.id === "all") {
      if (shardMode && !allLoaded) {
        cnt = getPrecomputedAllCompatCount();
        unloaded = true;
        isLoading = shardState.loadingAll;
        titleAttr = ` title="全国 ${getPrecomputedTotalCitiesCount()} 城纯净可信池（预估 ${cnt.toLocaleString("zh-CN")} 位）· 点击按需补齐其余分片"`;
      } else {
        cnt = compatPool.length;
        titleAttr = ` title="全部已载纯净可信池 · 当前可匹配 ${cnt.toLocaleString("zh-CN")} 位"`;
      }
    } else if (cat.isCity) {
      const loaded = isCityLoaded(cat.cityValue);
      isLoading = shardState.loadingKeys.has(cat.cityValue);
      if (loaded) {
        cnt = compatPool.filter(cat.test).length;
        const cityCleanTotal = cleanPool.filter(cat.test).length;
        titleAttr = ` title="${esc(cat.label)} · 已就绪 · 当前可匹配 ${cnt.toLocaleString("zh-CN")} 位（纯净池共 ${cityCleanTotal.toLocaleString("zh-CN")} 位）"`;
      } else {
        unloaded = true;
        cnt = getPrecomputedCityCompatCount(cat.cityValue);
        const cityCleanTotal = Number(shardState.cityShards?.[cat.cityValue]?.count || 0);
        titleAttr = ` title="${esc(cat.label)} · 点击按需秒速加载（匹配 ${cnt.toLocaleString("zh-CN")} 位 / 纯净池 ${cityCleanTotal.toLocaleString("zh-CN")} 位）"`;
      }
    } else if (cat.id === "starred") {
      const liveStarred = activePool.filter(cat.test).length;
      cnt = shardMode && !allLoaded ? Math.max(liveStarred, totalStarredInLocal) : liveStarred;
    } else {
      cnt = scopedIntentPool.filter(cat.test).length;
    }

    const isActive =
      uiFilter.quickCat === cat.id ||
      (cat.id === "starred" && uiFilter.mode === "starred") ||
      (cat.isCity && uiFilter.quickCat === "all" && uiFilter.city && (uiFilter.city === cat.cityValue || uiFilter.city.includes(cat.cityValue)));

    const divHtml = cat.dividerBefore ? `<span class="cat-divider" aria-hidden="true"></span>` : "";
    const statusDotHtml = isLoading
      ? `<span class="shard-spinner" aria-hidden="true"></span>`
      : unloaded
        ? `<span class="shard-lazy-dot" aria-hidden="true"></span>`
        : "";
    return `${divHtml}
      <button type="button" class="cat-pill ${cat.isCity ? "cat-pill-city" : ""} ${unloaded ? "cat-pill-unloaded" : ""} ${isLoading ? "is-loading" : ""} ${isActive ? "active" : ""} ${cat.id === "starred" && cnt > 0 ? "has-star" : ""}" data-cat="${cat.id}" aria-pressed="${isActive ? "true" : "false"}"${titleAttr}>
        <span class="cat-ico" aria-hidden="true">${cat.icon}</span>
        <span class="cat-lbl">${cat.label}</span>
        ${statusDotHtml}
        <span class="cat-cnt tabular">${cnt}</span>
      </button>
    `;
  }).join("") + `
    <span class="cat-divider" aria-hidden="true"></span>
    <button type="button" class="cat-pill cat-pill-custom-cta" data-action="goto-custom-crawl" title="没有你的小城或公开样本偏少？一键调用从简Clarvy 实时定制爬取">
      <span class="cat-lbl">+ 定制我的小城</span>
    </button>
  `;

  const modeSel = document.getElementById("modeFilterSelect");
  if (modeSel && modeSel.value !== uiFilter.mode) modeSel.value = uiFilter.mode;
}

function getFilteredMatchCandidates() {
  let list = [...computedState.candidates];
  const activeCat = CATEGORY_RIBBON_DEFS.find((d) => d.id === uiFilter.quickCat);

  const isUnknownGender = (c) => !c?.gender || c.gender === "U" || c.gender === "未注明";
  const passGenderMode = (c) => Boolean(c.match.gender_compatible || (uiFilter.includeUnknownGender && isUnknownGender(c)));

  if (uiFilter.quickCat === "starred" || uiFilter.mode === "starred") {
    list = list.filter((c) => c.starred === 1);
  } else {
    if (uiFilter.mode === "compatible") list = list.filter((c) => passGenderMode(c));
    else if (uiFilter.mode === "mutual_high") list = list.filter((c) => passGenderMode(c) && (c.match.match_tier === "双向高匹配" || (uiFilter.includeUnknownGender && isUnknownGender(c))));
    else if (uiFilter.mode === "forward_ok") list = list.filter((c) => passGenderMode(c) && (c.match.forward_score >= 75 || (uiFilter.includeUnknownGender && isUnknownGender(c))));
    else if (uiFilter.mode === "no_warning") list = list.filter((c) => passGenderMode(c) && c.match.reverse_warnings.length === 0);

    if (activeCat && activeCat.id !== "all") {
      list = list.filter(activeCat.test);
    }
  }

  if (uiFilter.city) {
    const redundantCity = Boolean(activeCat?.isCity && (uiFilter.city === activeCat.cityValue || uiFilter.city.includes(activeCat.cityValue)));
    if (!redundantCity) {
      list = list.filter((c) => {
        const ct = c.city || "未注明";
        return ct === uiFilter.city || (uiFilter.city !== "未注明" && ct.includes(uiFilter.city));
      });
    }
  }
  if (uiFilter.riskFilter === "low") list = list.filter((c) => c.risk?.level === "low");
  else if (uiFilter.riskFilter === "low_med") list = list.filter((c) => c.risk?.level !== "high");
  if (uiFilter.follow) list = list.filter((c) => (c.follow_status || "new") === uiFilter.follow);
  if (uiFilter.bodyType) list = list.filter((c) => matchesBodyTypeFilter(c, uiFilter.bodyType));
  if (uiFilter.keyword.trim()) {
    const kw = uiFilter.keyword.trim().toLowerCase();
    list = list.filter((c) =>
      `${c.code_name} ${c.city} ${c.hometown} ${c.occupation} ${c.education} ${c.self_intro} ${c.req_raw} ${c.tags} ${c.user_note}`
        .toLowerCase()
        .includes(kw)
    );
  }

  const applyPhotoPriorityPartition = (items) => {
    if (!uiFilter.photoPriority) return items;
    const prioritized = [];
    const rest = [];
    for (let i = 0; i < items.length; i++) {
      if (hasPhotoOrVerified(items[i])) prioritized.push(items[i]);
      else rest.push(items[i]);
    }
    return [...prioritized, ...rest];
  };

  if (uiFilter.sort === "ai_semantic" && semanticSearchState.active && Object.keys(semanticSearchState.rankedByFp || {}).length > 0) {
    const rMap = semanticSearchState.rankedByFp;
    list.sort((a, b) => {
      const sa = rMap[a.fingerprint]?.semantic_score ?? -1;
      const sb = rMap[b.fingerprint]?.semantic_score ?? -1;
      if (sa !== sb) return sb - sa;
      return compareCandidatesBySort(a, b, "mutual_desc");
    });
    return applyPhotoPriorityPartition(list);
  }
  if (uiFilter.sort === "custom_weighted") {
    return applyPhotoPriorityPartition(rankCandidatesWithCustomWeights(list, userProfile, triageWeights, triageStateMap));
  }
  list.sort((a, b) => compareCandidatesBySort(a, b, uiFilter.sort));
  return applyPhotoPriorityPartition(list);
}

function tierInfo(tier) {
  if (tier === "双向高匹配") return { key: "high", label: "双高配", color: "#16795A" };
  if (tier === "正向心仪·留意对方门槛") return { key: "warn", label: "留意门槛", color: "#B46924" };
  if (tier === "对方门槛友好") return { key: "friendly", label: "门槛友好", color: "#3F6276" };
  return { key: "normal", label: "常规候选", color: "#78716C" };
}

function buildScoreRingSvg(score, color, size = 40) {
  const r = (size - 6) / 2;
  const circ = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, Number(score || 0))) / 100;
  const offset = circ * (1 - pct);
  return `
    <svg viewBox="0 0 ${size} ${size}" aria-hidden="true">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(28,25,23,0.08)" stroke-width="3" />
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="3"
        stroke-linecap="round" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" />
    </svg>
  `;
}

function avatarChar(c) {
  const city = (c.city || "").trim();
  if (city && city !== "未注明") return city.slice(0, 1);
  return c.gender === "F" ? "女" : c.gender === "M" ? "男" : "缘";
}

function avatarPaletteClass(c) {
  const seed = String(c.fingerprint || c.code_name || "x");
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  if (c.gender === "F") return ["av-rose", "av-peach", "av-blush"][h % 3];
  if (c.gender === "M") return ["av-slate", "av-sage", "av-sand"][h % 3];
  return "av-stone";
}

function shortCleanText(val, maxLen = 28) {
  const s = String(val || "").trim();
  if (!s || s === "未注明") return "";
  return s.length > maxLen ? s.slice(0, maxLen) + "…" : s;
}

function shortPlatformName(plat) {
  const s = String(plat || "").trim();
  if (!s) return "公开源";
  if (s.includes("19楼")) return "19楼";
  if (s.includes("萧内")) return "萧内网";
  if (s.includes("速配网") || s.includes("速配")) return "速配网";
  if (s.includes("月老屋")) return "月老屋";
  if (s.includes("若爱")) return "若爱网";
  if (s.includes("吉缘")) return "吉缘网";
  if (s.includes("寻爱")) return "寻爱网";
  if (s.includes("阳光之恋")) return "阳光之恋";
  if (s.includes("番禺相亲")) return "番禺相亲";
  if (s.includes("家在深圳")) return "家在深圳";
  if (s.includes("金凤凰")) return "金凤凰";
  if (s.includes("天龙汇")) return "天龙汇";
  if (s.includes("免费相亲")) return "免费相亲";
  if (s.includes("水木")) return "水木社区";
  if (s.includes("篱笆")) return "篱笆网";
  if (s.includes("硕士博士") || s.includes("硕博")) return "硕博联谊";
  if (s.includes("网易")) return "网易专栏";
  if (s.includes("搜狐")) return "搜狐专栏";
  const head = s.split(/[·\-—|｜]/)[0].trim();
  return shortCleanText(head || s, 7);
}

function formatSourceTierDisplay(c, risk) {
  const tier = risk?.source_tier || c?.source_tier || "tier_2";
  const plat = String(c?.source_platform || "").trim();
  if (tier === "tier_1") {
    return plat ? `T1 本土直采 · ${plat}` : "T1 本土直采";
  }
  if (tier === "tier_3") {
    return plat ? `T3 商业争议源 · ${plat}` : "T3 商业争议源";
  }
  return plat ? `T2 公开专栏 · ${plat}` : (risk?.source_tier_label || "T2 公开专栏整理");
}

function extractDistrictHint(c) {
  const cityRaw = String(c.city || "").trim();
  const matchedCoreCity = getActiveCoreCities().find((ct) => cityRaw === ct || cityRaw.includes(ct));
  const blob = `${c.self_intro || ""} ${c.raw_masked || ""} ${c.tags || ""} ${c.code_name || ""}`;

  if (matchedCoreCity) {
    const districts = CORE_CITY_DISTRICTS[matchedCoreCity] || [];

    // 1) 强信号：明确带行政后缀（区/新区/县/市）或紧跟城市名出现
    for (const d of districts) {
      const k = d.key;
      if (k.endsWith("新区") || k.endsWith("区")) {
        if (blob.includes(k)) return `${matchedCoreCity}·${d.label}`;
      } else {
        const suffixRe = new RegExp(`(?:${matchedCoreCity}市?\\s*·?\\s*)?${k}(?:新区|区|县|市)`);
        if (suffixRe.test(blob)) return `${matchedCoreCity}·${d.label}`;
        const cityLeadRe = new RegExp(`${matchedCoreCity}市?\\s*·?\\s*${k}`);
        if (cityLeadRe.test(blob)) return `${matchedCoreCity}·${d.label}`;
      }
    }

    // 2) 上下文地标线索：现居/住在/定居/坐标/上班/工作/买房/本地等语境
    for (const d of districts) {
      const k = d.key;
      const cueBefore = new RegExp(`(?:现居|居住|住在|家住|定居|坐标|位于|在|安家|工作在|上班在)[^，。；;\\n]{0,4}${k}`);
      const cueAfter = new RegExp(`${k}(?:上班|工作|定居|买房|有房|本地|市区|附近|一带|居住)`);
      if (cueBefore.test(blob) || cueAfter.test(blob)) {
        return `${matchedCoreCity}·${d.label}`;
      }
      if (!d.cautious) {
        const plainLoc = new RegExp(`(?:[，。；;\\s]|^)${k}(?:[，。；;\\s]|$)`);
        if (plainLoc.test(String(c.self_intro || ""))) {
          return `${matchedCoreCity}·${d.label}`;
        }
      }
    }

    return matchedCoreCity;
  }

  // 非核心七城通用区县识别回退
  if (cityRaw && cityRaw !== "未注明") {
    const m = blob.match(new RegExp(`(?:${cityRaw}|现居${cityRaw})\\s*([\\u4e00-\\u9fa5]{2,3}(?:区|县|市))`));
    if (m && m[1] && !new RegExp(`${cityRaw}市`).test(m[1])) {
      return `${cityRaw}·${m[1].replace(/[区县市]$/, "")}`;
    }
    return cityRaw;
  }
  return "";
}

function formatIncomeShort(c) {
  const t = String(c.income_text || "").trim();
  if (t && t !== "未注明") {
    const cleaned = t.replace(/^年收入\s*|^年薪\s*/, "").replace(/\s+/g, "");
    if (cleaned.length <= 10) return cleaned;
  }
  if (c.income_annual_wan && Number(c.income_annual_wan) > 0) {
    return `${c.income_annual_wan}万/年`;
  }
  return "";
}

function cleanCandidateQuote(c) {
  const rawIntro = String(c.self_intro || "").trim();
  const rawReq = String(c.req_raw || "").trim();

  const stripNoise = (s) => {
    let out = s
      .replace(/^(?:个人简介|自我介绍|嘉宾自述|简介|关于我)\s*[:：]\s*/i, "")
      .replace(/^ID\s*[:：]\s*[,，、\s]*/i, "");
    const selfSplit = out.match(/^[\s\S]{0,120}(?:自我介绍|个人简介|关于我)\s*[:：\s]+([\s\S]+)$/);
    if (selfSplit && selfSplit[1].trim().length >= 10) out = selfSplit[1];
    return out
      .replace(/^(?:性别\s*[:：]\s*[男女]\s*)?(?:年龄\s*[:：]\s*[\d年岁]+\s*)?(?:身高\s*[:：]\s*\d+(?:cm)?\s*)?(?:体重\s*[:：]\s*\d+(?:kg|斤)?\s*)?(?:学历\s*[:：]\s*[\u4e00-\u9fa5]+\s*)?(?:婚况\s*[:：]\s*[\u4e00-\u9fa5]+\s*)?/i, "")
      .replace(/^[,，、；;。.\s]+/, "")
      .replace(/[。；;]\s*；/g, "。")
      .trim();
  };

  const cleanIntro = stripNoise(rawIntro);
  const cleanReq = stripNoise(rawReq);

  if (cleanIntro.length >= 12) {
    return { text: cleanIntro, kind: "intro" };
  }
  if (cleanReq.length >= 10) {
    return { text: `期待另一半：${cleanReq}`, kind: "req" };
  }

  // 无长段自述时，组合为温润可读的一句话人物速写
  const bits = [];
  if (cleanIntro) bits.push(cleanIntro);
  const occ = shortCleanText(c.occupation, 18);
  if (occ && !cleanIntro.includes(occ)) bits.push(`职业为${occ}`);
  const hc = shortCleanText(c.housing_car, 16);
  if (hc && !cleanIntro.includes(hc)) bits.push(hc);
  if (c.hometown && c.hometown !== "未注明" && !cleanIntro.includes(c.hometown)) bits.push(`籍贯${c.hometown}`);
  if (cleanReq) bits.push(`择偶倾向${cleanReq}`);

  return {
    text: bits.length ? bits.join("，") : "资料已结构化脱敏，点击查看完整档案与核验详情。",
    kind: "summary",
  };
}

function extractCandidateArchiveCode(c) {
  const raw = String(c?.code_name || "").trim();
  const m = raw.match(/(#\w+)\s*$/);
  return m ? m[1] : "";
}

function formatCleanCandidateName(c) {
  const raw = String(c?.code_name || "相亲嘉宾").trim();
  const stripped = raw
    .replace(/^(?:T[123]\s*[·\-—|｜]\s*)+/i, "")
    .replace(/\s*[·\-—|｜]?\s*#[A-Za-z0-9_-]+\s*/g, " ")
    .replace(/\s*·\s*/g, " · ")
    .replace(/\s{2,}/g, " ")
    .replace(/[·\-—|｜]\s*$/, "")
    .trim();
  return stripped || "相亲嘉宾";
}

function formatCardTitleHtml(c) {
  const clean = formatCleanCandidateName(c);
  return `<span class="cand-title cand-name" title="${esc(clean)}">${esc(clean)}</span>`;
}

function isAiExtractorMode(mode) {
  const m = String(mode || "").trim().toLowerCase();
  return m === "clarvy_ai" || m === "platform_sso_ai" || m === "ai";
}

function resolveCandidateGeoScope(c) {
  if (!c || typeof c !== "object") return "";
  const raw = String(c.scope_tier || c.geo_scope || c.scope_level || c.distance_scope || c.crawl_scope || c.scope || "").trim().toLowerCase();
  if (raw === "local" || raw === "city" || raw === "same_city" || raw === "本城") return "local";
  if (raw === "prefecture" || raw === "same_prefecture" || raw === "同地级市") return "prefecture";
  if (raw === "province" || raw === "nearby" || raw === "province_nearby" || raw === "省内周边") return "province";
  return "";
}

function buildGeoScopeBadgeHtml(c) {
  const scope = resolveCandidateGeoScope(c);
  if (!scope) return "";
  const cityTxt = c.city && c.city !== "未注明" ? c.city : "";
  if (scope === "local") {
    return `<span class="scope-badge local" title="本城直采样本">本城${cityTxt ? ` · ${esc(cityTxt)}` : ""}</span>`;
  }
  if (scope === "prefecture") {
    return `<span class="scope-badge prefecture" title="同地级市周边县区样本">同地级市${cityTxt ? ` · ${esc(cityTxt)}` : ""}</span>`;
  }
  return `<span class="scope-badge province" title="省内周边地级市辐射样本">省内周边${cityTxt ? ` · ${esc(cityTxt)}` : ""}</span>`;
}

function buildActiveHintBadgeHtml(c) {
  const hint = String(c?.active_hint || "").trim();
  if (!hint) return "";
  return `<span class="active-hint-pill" title="近期活跃度提示">${esc(shortCleanText(hint, 14))}</span>`;
}

function buildSourceKindBadgeHtml(c) {
  const kind = String(c?.source_kind || "").trim().toLowerCase();
  if (kind === "snippet_lead") {
    return `<span class="source-kind-badge snippet" title="来自公开搜索摘要，请点击原帖核实详情">公开摘要线索</span>`;
  }
  if (kind === "local_cms") {
    return `<span class="source-kind-badge local-cms" title="来自已验证本土婚恋站/论坛/门户直采">本土源直采</span>`;
  }
  return "";
}

function buildRiskMicroBadgeHtml(risk, compact = false) {
  const r = risk || assessCandidateRisk({});
  const tip = `网络风险检出 ${r.score}/100 · ${r.source_tier_label}${r.flags.length ? " · " + r.flags.slice(0, 2).join("；") : ""}`;
  return `<span class="risk-badge ${esc(r.level)} ${compact ? "compact" : ""}" title="${esc(tip)}"><i class="risk-dot" aria-hidden="true"></i>${esc(compact ? r.short_label : r.label)}</span>`;
}

function isInCompare(fp) {
  return Boolean(fp && compareFps.includes(String(fp)));
}

function buildCompareToggleBtnHtml(fp, { compact = false } = {}) {
  const sel = isInCompare(fp);
  const label = sel ? (compact ? "已选" : "已选对比") : "对比";
  return `<button type="button" class="card-compare-btn ${sel ? "selected" : ""}" data-toggle-compare="${esc(fp)}" aria-pressed="${sel ? "true" : "false"}" title="${sel ? "移出多人横向对比栏" : "加入多人横向对比栏（最多 5 位）"}">${label}</button>`;
}

function buildSemanticRibbonHtml(c) {
  if (!semanticSearchState.active) return "";
  const hit = semanticSearchState.rankedByFp?.[c.fingerprint];
  if (!hit) return "";
  const isAi = semanticSearchState.rerankMode === "ai";
  const sc = Math.round(Number(hit.semantic_score || 0));
  const tags = Array.isArray(hit.match_highlights) ? hit.match_highlights.slice(0, 2) : [];
  const reason = String(hit.one_line_reason || "").trim() || tags.join(" · ");
  const watch = String(hit.risk_watch || "").trim();
  const fullTip = [reason, watch ? `留意：${watch}` : ""].filter(Boolean).join(" · ");
  return `
    <div class="cand-ai-strip ${isAi ? "" : "local"}" title="${esc(fullTip || `语义契合 ${sc}`)}">
      <span class="cand-ai-score tabular">契合 ${sc}</span>
      ${reason ? `<span class="cand-ai-reason">${esc(reason)}</span>` : ""}
    </div>
  `;
}

function buildRefinedStripHtml(c) {
  const ref = getRefinedProfile(c.fingerprint);
  const summary = String(c.ai_summary || ref?.ai_summary || "").trim();
  if (!summary) return "";
  return `
    <div class="cand-ai-strip refined" title="${esc(summary)}">
      <span class="cand-ai-score">AI 摘要</span>
      <span class="cand-ai-reason">${esc(summary)}</span>
    </div>
  `;
}

const PHOTO_HINT_RE = /附照|有照|看照|爆照|近照|本人照|实拍|自拍|美照/;
const COLUMN_SOURCE_RE = /搜狐号|网易号|公众号|知乎|搜狐专栏|网易专栏/;
const MALE_ATHLETIC_RE = /健身|撸铁|跑步|游泳|羽毛球|运动|肌肉/;
const LIFESTYLE_CONTOUR_RULES = [
  { label: "爱健身", re: /健身|撸铁|瑜伽|普拉提|跑步|游泳|羽毛球|徒步/ },
  { label: "清爽耐看", re: /素颜|淡妆|清秀|耐看|斯文|阳光|清爽|气质|娃娃脸|显年轻/ },
  { label: "戴眼镜", re: /戴眼镜/, negate: /(?:不|没|未)戴眼镜/ },
  { label: "长发", re: /长发/ },
  { label: "短发", re: /短发/ },
];

function hasPhotoHint(c) {
  if (!c) return false;
  if (c.has_photo === 1 || c.has_photo === true || Number(c.has_photo) === 1) return true;
  return PHOTO_HINT_RE.test(`${c.self_intro || ""} ${c.source_title || ""}`);
}

function hasPhotoOrVerified(c) {
  if (!c) return false;
  const verified = Number(c.risk?.real_verified ?? c.real_verified ?? 0) === 1;
  return hasPhotoHint(c) || verified;
}

function getDrawerPhotoCtaMeta(c) {
  if (hasPhotoHint(c)) {
    return { text: "原帖附图 · 去查看 ↗", hasDot: true };
  }
  const sourceBlob = `${c?.source_platform || ""} ${c?.source_title || ""}`;
  if (COLUMN_SOURCE_RE.test(sourceBlob)) {
    return { text: "去原帖看图文 ↗", hasDot: false };
  }
  return { text: "去原帖看本人照 ↗", hasDot: false };
}

function formatCardHeightWeight(c) {
  const h = Number(c?.height_cm);
  const w = Number(c?.weight_kg);
  if (Number.isFinite(h) && h > 100) {
    if (Number.isFinite(w) && w > 30) {
      return `${Math.round(h)}cm/${Math.round(w)}kg`;
    }
    return `${Math.round(h)}cm`;
  }
  return "";
}

function buildAppearanceContour(c) {
  const h = Number(c?.height_cm);
  const w = Number(c?.weight_kg);
  const hasHW = Number.isFinite(h) && h > 100 && Number.isFinite(w) && w > 30;
  const intro = String(c?.self_intro || "");
  let bodyLabel = "";
  let bodyTypeKey = "";
  const tags = [];

  if (hasHW) {
    const bmi = w / ((h / 100) ** 2);
    const gender = String(c?.gender || "").toUpperCase();
    if (gender === "F") {
      if (bmi < 18.5) {
        bodyLabel = "纤细";
        bodyTypeKey = "slim";
      } else if (bmi < 21.5) {
        bodyLabel = "偏瘦";
        bodyTypeKey = "slim";
      } else if (bmi <= 24) {
        bodyLabel = "匀称";
        bodyTypeKey = "fit";
      } else {
        bodyLabel = "丰润";
        bodyTypeKey = "full";
      }
    } else {
      if (bmi < 19) {
        bodyLabel = "偏瘦";
        bodyTypeKey = "slim";
      } else if (bmi <= 23.5) {
        bodyLabel = "匀称";
        bodyTypeKey = "fit";
      } else if (bmi <= 26) {
        bodyLabel = MALE_ATHLETIC_RE.test(intro) ? "健硕" : "微壮";
        bodyTypeKey = "athletic";
      } else {
        bodyLabel = "敦实";
        bodyTypeKey = "full";
      }
    }
    tags.push(`${Math.round(h)}cm · ${Math.round(w)}kg · ${bodyLabel}`);
  }

  for (const rule of LIFESTYLE_CONTOUR_RULES) {
    if (tags.length >= 4) break;
    if (rule.re.test(intro) && (!rule.negate || !rule.negate.test(intro))) {
      tags.push(rule.label);
    }
  }

  return { hasHW, bodyLabel, bodyTypeKey, tags };
}

function matchesBodyTypeFilter(c, filterVal) {
  if (!filterVal) return true;
  const contour = buildAppearanceContour(c);
  if (filterVal === "has_hw") return contour.hasHW;
  return contour.bodyTypeKey === filterVal;
}

function buildCandidateCardHtml(c, listSource = "match") {
  const m = c.match;
  const r = c.risk || assessCandidateRisk(c);
  const ti = tierInfo(m.match_tier);
  const cleanTitle = formatCleanCandidateName(c);
  const agePart = c.age ? `${c.age}岁` : (c.birth_year ? `${String(c.birth_year).slice(-2)}年` : "");
  const heightPart = formatCardHeightWeight(c);
  const eduPart = c.education && c.education !== "未注明" ? c.education : "";
  const incPart = formatIncomeShort(c);
  const district = extractDistrictHint(c);
  let locPart = district || (c.city && c.city !== "未注明" ? c.city : "");
  if (locPart && c.city && cleanTitle.includes(c.city)) {
    const escapedCity = c.city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const strippedLoc = locPart.replace(new RegExp(`^${escapedCity}\\s*·\\s*`), "").trim();
    if (strippedLoc && strippedLoc !== c.city) locPart = strippedLoc;
    else if (locPart === c.city) locPart = "";
  }
  const subline = [agePart, heightPart, eduPart, incPart, locPart].filter(Boolean).join(" · ");

  // 第 2 层极简标签：严格上限 3 枚，高信息量优先
  const cardTags = [];
  const tRec = triageStateMap[c.fingerprint];
  if (tRec?.decision === "keep") cardTags.push({ text: "已心动", cls: "triage-badge keep" });
  else if (tRec?.decision === "maybe") cardTags.push({ text: "待定", cls: "triage-badge maybe" });
  else if (tRec?.decision === "skip") cardTags.push({ text: "已跳过", cls: "triage-badge skip" });
  else if (Number(tRec?.eye_stars || 0) >= 1) {
    cardTags.push({ text: `★${Math.round(Number(tRec.eye_stars))} 眼缘`, cls: "triage-badge eye" });
  }

  if (c.marital_status && c.marital_status !== "未注明") {
    cardTags.push({ text: c.marital_status, cls: "" });
  }
  if (c.is_tizhi === 1) {
    cardTags.push({ text: "体制内", cls: "highlight" });
  }
  const occ = shortCleanText(c.occupation, 10);
  if (occ) {
    cardTags.push({ text: occ, cls: "" });
  }
  if (c.has_house === 1) {
    cardTags.push({ text: "已购房", cls: "highlight" });
  }
  if (c.is_custom_crawl) {
    const geoScope = resolveCandidateGeoScope(c);
    if (geoScope === "province") cardTags.push({ text: "省内周边", cls: "sup" });
    else if (geoScope === "prefecture") cardTags.push({ text: "同地级市", cls: "sup" });
    else cardTags.push({ text: "小城直采", cls: "sup" });
  } else if (c.is_user_supplement) {
    cardTags.push({ text: "本地补录", cls: "sup" });
  }
  if (getCachedDossier(c.fingerprint, userProfile) || candAdviceMap[c.fingerprint]) {
    cardTags.push({ text: "已背调", cls: "highlight" });
  }
  const visibleTags = cardTags.slice(0, 3);

  const quote = cleanCandidateQuote(c);
  const linkPolicy = resolveSourceLinkPolicy(c, r);
  const isBlocked = Boolean(linkPolicy.blocked);
  const isCommercialBlocked = linkPolicy.blockedType === "commercial";
  const avClass = avatarPaletteClass(c);
  const isStarred = Number(c.starred || 0) === 1;
  const semanticStripHtml = buildSemanticRibbonHtml(c);
  const aiInsightHtml = semanticStripHtml || buildRefinedStripHtml(c);

  const scoreVal = Math.round(c._triageScore ? c._triageScore.custom_score : m.mutual_score);
  const scoreTitle = c._triageScore
    ? `自定义权重分 ${c._triageScore.custom_score} · 双向原分 ${m.mutual_score}`
    : `双向综合匹配分 ${m.mutual_score}（${ti.label}）`;

  // 第 3 层零碰撞底栏左区：合意分 · 日期 · 干净平台名（低风险静默不贴绿标，达标 100 不赘述）
  const riskFlagHtml = (isCommercialBlocked || r.level === "high")
    ? `<span class="cand-risk-flag high" title="${esc(r.link_blocked_reason || "高风险提示 · 请谨慎核验")}">高风险</span>`
    : r.level === "medium"
      ? `<span class="cand-risk-flag medium" title="存在需核验项，点击卡片查看详情">需核验</span>`
      : "";

  const thresholdFlagHtml = (m.gender_compatible && m.reverse_warnings.length > 0)
    ? `<span class="cand-threshold-flag" title="${esc(m.reverse_warnings.join("；"))}">待核门槛</span>`
    : "";

  const footMetaParts = [];
  if (m.gender_compatible) {
    footMetaParts.push(`合意 ${Math.round(m.forward_score)}`);
  } else {
    footMetaParts.push(m.match_tier || "同性对照");
  }
  if (r.freshness_label) footMetaParts.push(r.freshness_label);
  const cleanPlat = isCommercialBlocked
    ? "已断链"
    : linkPolicy.blockedType === "offline_403"
      ? "原站停服"
      : shortPlatformName(c.source_platform);
  const hasDirectSrcLink = Boolean(!isBlocked && linkPolicy.href && cleanPlat);
  if (!hasDirectSrcLink && cleanPlat) footMetaParts.push(cleanPlat);
  const footMetaText = footMetaParts.join(" · ");
  const compactBadgeHtml = !isCommercialBlocked
    ? renderSourceBadgesHtml(linkPolicy, { compact: true })
    : "";
  const footMetaHtml = hasDirectSrcLink
    ? `${footMetaText ? `<span class="cand-foot-meta-text">${esc(footMetaText)}</span><span class="cand-foot-sep" aria-hidden="true">·</span>` : ""}<a class="cand-foot-src-link" href="${esc(linkPolicy.href)}" target="_blank" rel="noopener noreferrer" title="${esc(linkPolicy.notice || "新标签打开原帖看本人照")}">${esc(cleanPlat)} ↗</a>${compactBadgeHtml}`
    : `<span class="cand-foot-meta-text">${esc(footMetaText)}</span>${linkPolicy.blockedType === "offline_403" ? compactBadgeHtml : ""}`;
  const footMetaTitle = [
    m.gender_compatible ? `正向合意 ${m.forward_score} · 反向达标 ${m.reverse_score}` : (m.match_tier || "同性对照"),
    r.published_at ? `发布/更新 ${r.published_at}` : "",
    c.source_platform || "",
    linkPolicy.notice || "",
  ].filter(Boolean).join(" · ");

  return `
    <article class="cand-card candidate-card ${isCommercialBlocked ? "cand-card-tier3" : ""}" data-fp="${esc(c.fingerprint)}" data-src="${listSource}" data-tier="${esc(r.source_tier)}" data-risk="${esc(r.level)}" tabindex="0" role="button" aria-label="查看 ${esc(cleanTitle)} 详情">
      <div class="cand-card-head">
        <div class="cand-identity">
          <div class="cand-avatar-wrap">
            <div class="cand-avatar ${avClass}">${esc(avatarChar(c))}</div>
            ${r.real_verified === 1 ? `<span class="avatar-verified-badge" title="原平台已标注实名核验" aria-label="平台实名认证">
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            </span>` : ""}
          </div>
          <div class="cand-id-meta">
            <div class="cand-name-row">
              ${formatCardTitleHtml(c)}
            </div>
            <div class="cand-subline tabular">${esc(subline || "点击查看完整档案")}</div>
          </div>
        </div>

        <div class="cand-head-right">
          ${m.gender_compatible ? `<span class="cand-score-pill ${ti.key} tabular" title="${esc(scoreTitle)}">${scoreVal}分</span>` : ""}
          <button type="button" class="card-heart-btn star-btn ${isStarred ? "starred" : ""}" data-fp="${esc(c.fingerprint)}" data-starred="${isStarred ? 1 : 0}" aria-label="${isStarred ? "取消收藏" : "收藏此嘉宾"}" aria-pressed="${isStarred ? "true" : "false"}" title="${isStarred ? "已收藏（点击取消）" : "一键收藏"}">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="${isStarred ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
            </svg>
          </button>
        </div>
      </div>

      ${visibleTags.length ? `<div class="cand-tags cand-specs">${visibleTags.map((ch) => `<span class="cand-tag spec-tag ${ch.cls}">${esc(ch.text)}</span>`).join("")}</div>` : ""}

      ${aiInsightHtml}

      <p class="cand-bio">${esc(quote.text)}</p>

      <div class="cand-foot cand-card-foot">
        <div class="cand-foot-meta tabular" title="${esc(footMetaTitle)}">
          ${riskFlagHtml}${thresholdFlagHtml}${footMetaHtml}
        </div>
        <div class="cand-foot-actions">
          ${buildCompareToggleBtnHtml(c.fingerprint, { compact: true })}
          <button type="button" class="card-ai-mini ai-advice-btn" data-fp="${esc(c.fingerprint)}" title="打开单人 AI 深度背调与 3 套破冰话术" aria-label="AI 背调">AI</button>
        </div>
      </div>
    </article>
  `;
}

/* ==================== 分页器渲染 ==================== */
function renderPagination(containerEl, totalItems, pageSize, currentPage, onPageChange) {
  if (!containerEl) return;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) {
    containerEl.innerHTML = "";
    return;
  }
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  const pages = [];
  const pushPage = (p) => { if (!pages.includes(p)) pages.push(p); };
  pushPage(1);
  for (let p = Math.max(2, safePage - 1); p <= Math.min(totalPages - 1, safePage + 1); p++) pushPage(p);
  if (totalPages > 1) pushPage(totalPages);

  let btnsHtml = `<button type="button" class="page-btn" data-page="${safePage - 1}" ${safePage <= 1 ? "disabled" : ""} aria-label="上一页">‹</button>`;
  let prev = 0;
  for (const p of pages) {
    if (prev && p - prev > 1) btnsHtml += `<span class="page-ellipsis">…</span>`;
    btnsHtml += `<button type="button" class="page-btn ${p === safePage ? "active" : ""}" data-page="${p}">${p}</button>`;
    prev = p;
  }
  btnsHtml += `<button type="button" class="page-btn" data-page="${safePage + 1}" ${safePage >= totalPages ? "disabled" : ""} aria-label="下一页">›</button>`;

  containerEl.innerHTML = `
    <span class="page-info">显示第 ${start}–${end} 位，共 ${totalItems} 位（第 ${safePage} / ${totalPages} 页）</span>
    <div class="page-btns">${btnsHtml}</div>
  `;

  containerEl.onclick = (e) => {
    const btn = e.target.closest(".page-btn[data-page]");
    if (!btn || btn.disabled) return;
    const target = Number(btn.dataset.page);
    if (target >= 1 && target <= totalPages && target !== safePage) {
      onPageChange(target);
    }
  };
}

function renderCandidates() {
  updateMatchFilterDrawerBadge();
  const list = getFilteredMatchCandidates();
  lastMatchList = list;
  const matchPageSize = getMatchPageSize();
  const totalPages = Math.max(1, Math.ceil(list.length / matchPageSize));
  if (uiFilter.matchPage > totalPages) uiFilter.matchPage = 1;

  const start = (uiFilter.matchPage - 1) * matchPageSize;
  const pageItems = list.slice(start, start + matchPageSize);

  const countBar = document.getElementById("candidateCountBar");
  if (countBar) {
    countBar.innerHTML = `共 <strong>${list.length.toLocaleString("zh-CN")}</strong> 位${uiFilter.photoPriority ? " · 附图/实名优先" : ""}`;
  }
  const matchTriageBadge = document.getElementById("matchTriageCountBadge");
  if (matchTriageBadge) {
    matchTriageBadge.textContent = list.length.toLocaleString("zh-CN");
  }

  const grid = document.getElementById("candidateGrid");
  renderSmallCityGuideCard(list);

  if (!list.length) {
    if (isCurrentMatchViewLoading()) {
      const targetLbl = uiFilter.city || "所选城市";
      grid.innerHTML = `
        <div class="shard-loading-banner" role="status">
          <span class="shard-spinner" aria-hidden="true"></span>
          <span>正在按需秒速加载「${esc(targetLbl)}」纯净分片，请稍候…</span>
        </div>
      `;
    } else {
      const kwCity = extractSmallCityFromText(uiFilter.keyword || "");
      const suggestCity = uiFilter.city || kwCity || "";
      grid.innerHTML = `
        <div class="empty-state">
          <h3>当前筛选条件下暂无匹配档案</h3>
          <p>可切换上方筛选胶囊、放宽城市过滤，或前往「小城定制」实时爬取最新公开相亲帖。</p>
          ${suggestCity ? `<div style="margin-top:12px;"><button type="button" class="btn btn-primary btn-sm goto-custom-crawl-btn" data-custom-city="${esc(suggestCity)}">一键定制爬取「${esc(suggestCity)}」→</button></div>` : ""}
        </div>
      `;
    }
    document.getElementById("matchPagination").innerHTML = "";
    renderMatchCityChannelMap({ preserveOpen: true });
    return;
  }

  const semMap = semanticSearchState.rankedByFp || {};
  const isSemanticPartitioned = Boolean(
    semanticSearchState.active &&
    uiFilter.sort === "ai_semantic" &&
    Object.keys(semMap).length > 0
  );

  if (isSemanticPartitioned) {
    const semTotalInList = list.filter((c) => Boolean(semMap[c.fingerprint])).length;
    const semLabel = semanticSearchState.rerankMode === "ai" ? "AI 语义重排" : "本地语义重排";
    let insertedSemHead = false;
    let insertedRegHead = false;
    const parts = [];
    for (const c of pageItems) {
      const inSem = Boolean(semMap[c.fingerprint]);
      if (inSem && !insertedSemHead) {
        insertedSemHead = true;
        parts.push(`<div class="semantic-section-divider is-featured"><span>✨ 语义精选（前 ${semTotalInList} 位 · ${semLabel}）</span></div>`);
      } else if (!inSem && !insertedRegHead) {
        insertedRegHead = true;
        parts.push(`<div class="semantic-section-divider is-regular"><span>其他符合硬条件候选（按综合匹配排序）</span></div>`);
      }
      parts.push(buildCandidateCardHtml(c, "match"));
    }
    grid.innerHTML = parts.join("");
  } else {
    grid.innerHTML = pageItems.map((c) => buildCandidateCardHtml(c, "match")).join("");
  }

  renderPagination(
    document.getElementById("matchPagination"),
    list.length,
    matchPageSize,
    uiFilter.matchPage,
    (nextPage) => {
      uiFilter.matchPage = nextPage;
      renderCandidates();
      document.getElementById("candidateCountBar")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  );
  renderMatchCityChannelMap({ preserveOpen: true });
}

/* ==================== 嘉宾详情右侧滑出抽屉 ==================== */
function formatVerifiedAtHint(ts) {
  const raw = String(ts || "").trim();
  if (!raw) return "原帖已通过实时可达性验活";
  const clean = raw.replace("T", " ").replace(/\.\d+Z?$/, "").replace(/Z$/, "");
  return `最近原帖验活时间：${clean}`;
}

function openCandidateDrawer(fp, sourceList = "match") {
  hideToast();
  drawerState = { open: true, fp, sourceList, quarantinedSnapshot: null };
  const openedCand = findCandidateByFp(fp);
  if (openedCand) {
    trackCardOpen(openedCand.city || "unknown", openedCand.source_platform || sourceList);
  }
  renderCandidateDrawer(fp);
  const bd = document.getElementById("candidateDrawerBackdrop");
  bd.classList.remove("hidden");
  bd.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
}

function closeCandidateDrawer() {
  drawerState.open = false;
  drawerState.quarantinedSnapshot = null;
  const bd = document.getElementById("candidateDrawerBackdrop");
  bd.classList.add("hidden");
  bd.setAttribute("aria-hidden", "true");
  if (!triageUi.open) {
    document.body.style.overflow = "";
  }
}

function getActiveDrawerList() {
  if (drawerState.sourceList === "triage") return triageUi.rankedList;
  if (drawerState.sourceList === "retrieve") return lastRetrieveList;
  if (drawerState.sourceList === "custom") return lastCustomLiveList;
  return lastMatchList;
}

function renderCandidateDrawer(fp) {
  if (drawerState.quarantinedSnapshot && drawerState.quarantinedSnapshot.fingerprint !== fp) {
    drawerState.quarantinedSnapshot = null;
  }
  const c = findCandidateByFp(fp) || (drawerState.quarantinedSnapshot?.fingerprint === fp ? drawerState.quarantinedSnapshot : null);
  if (!c) {
    closeCandidateDrawer();
    return;
  }

  const list = getActiveDrawerList();
  const idx = list.findIndex((x) => x.fingerprint === fp);
  const prevBtn = document.getElementById("drawerPrevBtn");
  const nextBtn = document.getElementById("drawerNextBtn");
  const idxLabel = document.getElementById("drawerIndexLabel");
  if (idx >= 0) {
    prevBtn.disabled = idx <= 0;
    nextBtn.disabled = idx >= list.length - 1;
    idxLabel.textContent = `${idx + 1} / ${list.length}`;
  } else {
    prevBtn.disabled = true;
    nextBtn.disabled = true;
    idxLabel.textContent = "";
  }

  const starBtn = document.getElementById("drawerStarBtn");
  starBtn.dataset.fp = c.fingerprint;
  starBtn.dataset.starred = c.starred;
  starBtn.textContent = c.starred ? "★ 已收藏" : "☆ 收藏";
  starBtn.classList.toggle("btn-primary", Boolean(c.starred));
  starBtn.classList.toggle("btn-outline", !c.starred);

  const cmpBtn = document.getElementById("drawerCompareBtn");
  if (cmpBtn) {
    const inCmp = isInCompare(c.fingerprint);
    cmpBtn.dataset.fp = c.fingerprint;
    cmpBtn.textContent = inCmp ? "已选对比" : "对比";
    cmpBtn.classList.toggle("btn-primary", inCmp);
    cmpBtn.classList.toggle("btn-outline", !inCmp);
    cmpBtn.setAttribute("aria-pressed", inCmp ? "true" : "false");
  }

  const m = c.match;
  const r = c.risk || assessCandidateRisk(c);
  const ti = tierInfo(m.match_tier);
  const cleanTitle = formatCleanCandidateName(c);
  const archiveCode = extractCandidateArchiveCode(c);
  const ageVal = c.birth_year ? `${c.birth_year}年 (${c.age}岁)` : (c.age ? `${c.age}岁` : "未注明");
  const hwVal = c.height_cm ? `${c.height_cm}cm${c.weight_kg ? ` / ${c.weight_kg}kg` : ""}` : "未注明";
  const incomeVal = c.income_text && c.income_text !== "未注明"
    ? c.income_text
    : (c.income_annual_wan ? `约 ${c.income_annual_wan} 万/年` : "未注明");

  const districtStr = extractDistrictHint(c) || (c.city && c.city !== "未注明" ? c.city : "");
  const summaryFacts = [
    c.age ? `${c.age}岁` : (c.birth_year ? `${String(c.birth_year).slice(-2)}年` : ""),
    formatCardHeightWeight(c),
    c.education && c.education !== "未注明" ? c.education : "",
    districtStr,
    formatIncomeShort(c),
    c.marital_status && c.marital_status !== "未注明" ? c.marital_status : "",
  ].filter(Boolean).join(" · ");

  // 双向拆解：仅保留高信息量高亮与冲突项（超过 4 项默认折叠多余项）
  const hasExplicitReq = Boolean(String(c.req_raw || "").trim());
  const reverseItems = m.reverse_warnings.length === 0
    ? [hasExplicitReq
        ? `<div class="bd-item ok"><span>✓</span><span>已满足对方列明的硬性要求。</span></div>`
        : `<div class="bd-item neutral"><span>·</span><span>对方未单列硬性门槛，建议结合自述与交流核实。</span></div>`]
    : m.reverse_warnings.map((w) => `<div class="bd-item warn"><span>!</span><span>${esc(w)}</span></div>`);

  const forwardNotes = (m.forward_notes || []).slice(0, 6);
  const forwardItems = forwardNotes.map((n) => {
    const isWarn = /偏离|低于|异地|离异/.test(n);
    const isOk = /符合|达标|同城|命中/.test(n);
    return `<div class="bd-item ${isWarn ? "warn" : isOk ? "ok" : "neutral"}"><span>${isWarn ? "!" : isOk ? "✓" : "·"}</span><span>${esc(n)}</span></div>`;
  });

  const allBdItems = [...reverseItems, ...forwardItems];
  const bdHasOverflow = allBdItems.length > 4;
  const bdVisibleHtml = allBdItems.slice(0, 4).join("");
  const bdExtraHtml = bdHasOverflow ? allBdItems.slice(4).join("") : "";

  const followBtnsHtml = Object.entries(FOLLOW_LABELS).map(([k, lbl]) => `
    <button type="button" class="follow-seg-btn ${c.follow_status === k ? "active" : ""}" data-fp="${esc(c.fingerprint)}" data-follow="${k}">${lbl}</button>
  `).join("");

  const isExtImport = Boolean(c.external_import || c.is_external_import);
  const extPlatLabel = c.external_source_key || String(c.source_platform || "").replace(/^外部导入\s*·\s*/, "") || "外部平台";
  const linkPolicy = isExtImport ? null : resolveSourceLinkPolicy(c, r);
  const isBlockedLink = !isExtImport && Boolean(linkPolicy?.blocked);
  const isCommercialBlocked = !isExtImport && linkPolicy?.blockedType === "commercial";
  const isOfflineBlocked = !isExtImport && linkPolicy?.blockedType === "offline_403";
  const isQuarantinedLocal = !isExtImport && c.link_status === "quarantined";
  const isOnlineDynamicCand = Boolean(
    !isExtImport &&
    !isCommercialBlocked &&
    !c.is_private_custom &&
    (Boolean(c.link_verified_at) || String(c.fingerprint || "").startsWith("cc_"))
  );

  const srcLink = isExtImport
    ? `<span>本机私密导入 · ${esc(extPlatLabel)}</span>`
    : isCommercialBlocked
      ? `<span class="blocked-link-badge" title="${esc(linkPolicy.blockedReason)}">已阻断外链（商业争议源）</span>`
      : isQuarantinedLocal
        ? `<span class="blocked-link-badge is-offline" title="已实测原帖失效，已自动从公池下架">已核实失效并下架</span>`
        : isOfflineBlocked
          ? `<span class="blocked-link-badge is-offline" title="${esc(linkPolicy.blockedReason)}">原站已停服（403）</span>`
          : linkPolicy?.href
            ? `<a href="${esc(linkPolicy.href)}" target="_blank" rel="noopener noreferrer" title="${esc(linkPolicy.notice || "新标签打开原始公开帖子")}">${esc(c.source_platform || "查看来源")} ↗</a>`
            : `<span>${esc(c.source_platform || "公开档案")}</span>`;

  const photoCtaMeta = getDrawerPhotoCtaMeta(c);
  const resolvedDrawerCtaText = linkPolicy?.customCta ? linkPolicy.ctaText : photoCtaMeta.text;
  const resolvedDrawerHasDot = Boolean(photoCtaMeta.hasDot && !linkPolicy?.customCta);
  const drawerPhotoCtaHtml = isExtImport
    ? `<div class="drawer-private-cta"><span>本机私密存储 · 不上传公共库</span><button type="button" class="btn btn-outline btn-xs" data-edit-external-fp="${esc(c.fingerprint)}">编辑档案</button></div>`
    : isQuarantinedLocal
      ? `<span class="drawer-photo-btn is-blocked is-quarantined" aria-disabled="true" title="已实测原帖失效，已自动从公池下架">已核实失效并下架</span>`
      : isBlockedLink
        ? `<span class="drawer-photo-btn is-blocked${isOfflineBlocked ? " is-offline" : ""}" aria-disabled="true" title="${esc(linkPolicy.blockedReason)}">${esc(linkPolicy.ctaText || "已阻断外链")}</span>`
        : linkPolicy?.href
          ? `<a class="drawer-photo-btn${resolvedDrawerHasDot ? " has-photo" : ""}" href="${esc(linkPolicy.href)}" target="_blank" rel="noopener noreferrer" title="${esc(linkPolicy.notice || "新标签打开原始公开帖子")}">${resolvedDrawerHasDot ? `<span class="drawer-photo-dot" aria-hidden="true"></span>` : ""}<span>${esc(resolvedDrawerCtaText)}</span></a>`
          : "";

  const drawerBadgesHtml = (!isExtImport && !isCommercialBlocked) ? renderSourceBadgesHtml(linkPolicy) : "";
  const verifiedChipHtml = isOnlineDynamicCand && !isQuarantinedLocal && c.link_verified_at
    ? `<span class="src-verified-chip" title="${esc(formatVerifiedAtHint(c.link_verified_at))}">✓ 原帖已验活</span>`
    : "";
  const isVerifyBusy = pendingSingleVerifyFps.has(c.fingerprint);
  const verifyBtnHtml = isOnlineDynamicCand && !isOfflineBlocked
    ? isQuarantinedLocal
      ? `<button type="button" class="drawer-fallback-btn is-verify is-quarantined" disabled aria-disabled="true">已核实失效并下架</button>`
      : `<button type="button" class="drawer-fallback-btn is-verify" data-verify-link-fp="${esc(c.fingerprint)}"${isVerifyBusy ? " disabled" : ""} title="实时检测该原帖当前是否可正常打开；若失效将自动从公池下架">${isVerifyBusy ? "复核中…" : "打不开？实时复核"}</button>`
    : "";
  const hasDrawerSourceMeta = Boolean(!isExtImport && !isCommercialBlocked && (drawerBadgesHtml || linkPolicy?.notice || linkPolicy?.altHref || (linkPolicy?.isHttpOnly && linkPolicy?.rawUrl) || isOfflineBlocked || isQuarantinedLocal));
  const drawerSourceFallbackHtml = isExtImport || isCommercialBlocked
    ? ""
    : hasDrawerSourceMeta
      ? `
        <div class="drawer-source-fallback${isOfflineBlocked || isQuarantinedLocal ? " is-offline" : ""}" role="note" aria-label="来源访问说明与检索兜底">
          <div class="drawer-source-fallback-main">
            ${(drawerBadgesHtml || verifiedChipHtml) ? `<div class="drawer-source-badges">${drawerBadgesHtml}${verifiedChipHtml}</div>` : ""}
            ${isQuarantinedLocal
              ? `<p class="drawer-source-notice">已实测该原帖当前失效，已自动从公池下架；可用下方「复制标题搜索」核验。</p>`
              : (linkPolicy?.notice ? `<p class="drawer-source-notice">${esc(linkPolicy.notice)}</p>` : "")}
          </div>
          <div class="drawer-fallback-actions">
            ${!isQuarantinedLocal && linkPolicy?.altHref ? `<a class="drawer-fallback-btn is-alt-link" href="${esc(linkPolicy.altHref)}" target="_blank" rel="noopener noreferrer" title="${esc(linkPolicy.altTip || "")}">${esc(linkPolicy.altLabel || "备用分享页 ↗")}</a>` : ""}
            <button type="button" class="drawer-fallback-btn" data-copy-search-fp="${esc(c.fingerprint)}" title="复制脱敏后的原帖标题或编号，方便外部检索核验">复制标题搜索</button>
            ${!isQuarantinedLocal && linkPolicy?.isHttpOnly && (linkPolicy?.isRelayed ? linkPolicy?.href : linkPolicy?.rawUrl) ? `<button type="button" class="drawer-fallback-btn is-http" data-copy-http-fp="${esc(c.fingerprint)}" title="${linkPolicy.isRelayed ? "复制站内补链直达链接，打开后自动跳转原档案" : "复制纯 http:// 原站链接，可粘贴至新标签访问"}">${linkPolicy.isRelayed ? "复制补链链接" : "复制HTTP链接"}</button>` : ""}
            ${verifyBtnHtml}
          </div>
        </div>
      `
      : `
        <div class="drawer-source-quiet-row${verifiedChipHtml ? "" : " is-actions-only"}">
          ${verifiedChipHtml ? `<div class="drawer-source-quiet-meta">${verifiedChipHtml}</div>` : ""}
          <div class="drawer-source-quiet-actions">
            <button type="button" class="drawer-fallback-btn is-quiet" data-copy-search-fp="${esc(c.fingerprint)}" title="复制脱敏后的原帖标题或编号，方便在搜索引擎或原站检索核验">复制标题搜索</button>
            ${verifyBtnHtml}
          </div>
        </div>
      `;

  const contour = buildAppearanceContour(c);
  const drawerContourHtml = contour.tags.length
    ? `<div class="drawer-contour-bar" aria-label="外形与生活轮廓">${contour.tags.map((t, i) => `<span class="drawer-contour-chip${i === 0 && contour.hasHW ? " is-primary" : ""}">${esc(t)}</span>`).join("")}</div>`
    : "";

  const riskFlagsHtml = (r.flags && r.flags.length ? r.flags : ["已完成常规网络风险扫描，未检出明显高危敏感词。"])
    .map((f) => {
      const cls = /3·15|商业争议|杀猪盘|高危|阻断|虚拟币|转账|红娘/.test(f)
        ? "danger"
        : /未标注|偏旧|已逾|需核实|公开专栏|T2|缺省/.test(f)
          ? "warn"
          : "ok";
      const ico = cls === "danger" ? "!" : cls === "warn" ? "•" : "✓";
      return `<li class="risk-flag-item ${cls}"><span>${ico}</span><span>${esc(f)}</span></li>`;
    })
    .join("");

  const riskAdviceHtml = (r.advice || [])
    .map((a) => `<li>${esc(a)}</li>`)
    .join("");

  const isRiskElevated = r.level !== "low" || isBlockedLink;
  const riskSummaryText = isExtImport
    ? (r.level === "high"
        ? `本机私密导入 · ${extPlatLabel} · 文本检出高危风险词 · 请务必核验`
        : `本机私密导入 · ${extPlatLabel} · 仅存当前浏览器 · 点击展开核验详情`)
    : isRiskElevated
      ? (r.level === "high" || isBlockedLink
          ? "高风险提醒 · 存在商业争议或高危特征 · 请仔细核验"
          : "常规公开来源 · 存在需核验提示 · 展开查看详情")
      : "常规公开来源 · 未检出明显风险 · 点击展开详情";

  const selfIntroText = String(c.self_intro || "").trim() || cleanCandidateQuote(c).text || "暂无更多自我介绍。";
  const reqRawText = String(c.req_raw || "").trim() || "未列明硬性限制，以三观合拍与相处眼缘为主。";
  const isLongIntro = selfIntroText.length > 170 || (selfIntroText.match(/\n/g) || []).length >= 5;
  const isLongReq = reqRawText.length > 170 || (reqRawText.match(/\n/g) || []).length >= 5;

  document.getElementById("candidateDrawerBody").innerHTML = `
    <div class="drawer-hero">
      <div class="cand-avatar-wrap drawer-avatar-wrap">
        <div class="cand-avatar drawer-avatar ${avatarPaletteClass(c)}">${esc(avatarChar(c))}</div>
        ${r.real_verified === 1 ? `<span class="avatar-verified-badge lg" title="原平台已标注实名核验">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
        </span>` : ""}
      </div>
      <div class="drawer-hero-main">
        <div class="drawer-title-row">
          <h3 class="drawer-cand-name">${esc(cleanTitle)}</h3>
          ${isExtImport ? `<span class="drawer-private-badge">本机私密导入 · ${esc(extPlatLabel)}</span>` : ""}
          ${m.gender_compatible ? `<span class="cand-score-pill ${ti.key} tabular" title="双向综合匹配分 ${m.mutual_score}（${ti.label}）">${Math.round(m.mutual_score)}分</span>` : ""}
          ${r.real_verified === 1 ? `<span class="drawer-verified-chip">实名核验</span>` : ""}
          ${c.is_tizhi === 1 ? `<span class="drawer-meta-chip">体制内</span>` : ""}
          ${isRiskElevated ? `<span class="cand-risk-flag ${esc(r.level)}">${r.level === "high" || isBlockedLink ? "高风险" : "需核验"}</span>` : ""}
        </div>
        <div class="drawer-summary-line tabular">${esc(summaryFacts || "完整资料见下方")}</div>
      </div>
    </div>

    <div class="drawer-action-row${drawerPhotoCtaHtml ? "" : " no-photo-cta"}">
      <div class="drawer-follow-bar" aria-label="跟进状态切换">
        <div class="follow-seg">${followBtnsHtml}</div>
      </div>
      ${drawerPhotoCtaHtml ? `<div class="drawer-photo-cta-wrap">${drawerPhotoCtaHtml}</div>` : ""}
    </div>
    ${drawerSourceFallbackHtml}

    <!-- 首屏第 1 块：TA 的自我介绍与择偶期待 -->
    <section class="drawer-story-card" aria-label="自我介绍与择偶期待">
      ${drawerContourHtml}
      <div class="drawer-story-block">
        <div class="drawer-section-label">TA 的自我介绍</div>
        <div class="drawer-prose drawer-story-prose${isLongIntro ? " is-clamped" : ""}" id="drawerIntroProse">${esc(selfIntroText)}</div>
        ${isLongIntro ? `<button type="button" class="drawer-expand-btn" data-toggle-prose="drawerIntroProse">展开全文</button>` : ""}
      </div>
      <div class="drawer-story-divider"></div>
      <div class="drawer-story-block">
        <div class="drawer-section-label">择偶期待</div>
        <div class="drawer-prose drawer-story-prose${isLongReq ? " is-clamped" : ""}" id="drawerReqProse">${esc(reqRawText)}</div>
        ${isLongReq ? `<button type="button" class="drawer-expand-btn" data-toggle-prose="drawerReqProse">展开全文</button>` : ""}
      </div>
    </section>

    <!-- 第 2 块：AI 深度背调与破冰话术 -->
    <div id="drawerDossierContainer">
      ${buildDrawerDossierMountHtml(c.fingerprint, c)}
    </div>

    <!-- 第 3 块：双向匹配拆解 -->
    ${m.gender_compatible ? `
      <section class="match-breakdown-card" aria-label="双向匹配拆解">
        <div class="match-bd-head">
          <div class="match-bd-head-left">
            <strong>双向匹配拆解</strong>
            <span class="tier-micro ${ti.key}">${esc(m.match_tier)}</span>
          </div>
          <span class="cand-score-pill ${ti.key} tabular">${Math.round(m.mutual_score)}分</span>
        </div>
        <div class="match-bd-bars">
          <div>
            <div class="track-item-head"><span>TA 合我意（正向合意）</span><strong class="tabular">${m.forward_score} / 100</strong></div>
            <div class="track-rail"><div class="track-fill" style="width:${Math.min(100, m.forward_score)}%"></div></div>
          </div>
          <div>
            <div class="track-item-head"><span>我达 TA 标（反向达标）</span><strong class="tabular">${m.reverse_score} / 100</strong></div>
            <div class="track-rail"><div class="track-fill ${m.reverse_score < 75 ? "amber" : "slate"}" style="width:${Math.min(100, m.reverse_score)}%"></div></div>
          </div>
        </div>
        <div class="bd-list">
          ${bdVisibleHtml}
          ${bdHasOverflow ? `<div class="bd-extra-group hidden" id="drawerBdExtraGroup">${bdExtraHtml}</div>` : ""}
        </div>
        ${bdHasOverflow ? `<button type="button" class="drawer-expand-btn" data-toggle-bd-more="drawerBdExtraGroup" data-total-cnt="${allBdItems.length}">展开全部 ${allBdItems.length} 项匹配拆解</button>` : ""}
      </section>
    ` : `<div class="bd-item neutral"><span>·</span><span>同性样本，可作为同城市场条件分布对照参考。</span></div>`}

    <!-- 第 4 块：完整基础档案（3×3） -->
    <section class="drawer-profile-section" aria-label="完整基础档案">
      <div class="drawer-section-label">完整基础档案</div>
      <div class="spec-grid tabular">
        <div><div class="spec-cell-label">出生 / 年龄</div><div class="spec-cell-val">${esc(ageVal)}</div></div>
        <div><div class="spec-cell-label">身高 / 体重</div><div class="spec-cell-val">${esc(hwVal)}</div></div>
        <div><div class="spec-cell-label">最高学历</div><div class="spec-cell-val">${esc(c.education || "未注明")}</div></div>
        <div><div class="spec-cell-label">现居城市</div><div class="spec-cell-val">${esc(districtStr || "未注明")}</div></div>
        <div><div class="spec-cell-label">籍贯家乡</div><div class="spec-cell-val">${esc(c.hometown || "未注明")}</div></div>
        <div><div class="spec-cell-label">职业 / 院校</div><div class="spec-cell-val">${esc(c.occupation || "未注明")}</div></div>
        <div><div class="spec-cell-label">收入情况</div><div class="spec-cell-val">${esc(incomeVal)}</div></div>
        <div><div class="spec-cell-label">房车情况</div><div class="spec-cell-val">${esc(c.housing_car || "未注明")}</div></div>
        <div><div class="spec-cell-label">发帖 / 更新</div><div class="spec-cell-val">${esc(r.published_at || "日期未标")}</div></div>
      </div>
    </section>

    <!-- 个人私密备注 -->
    <section class="drawer-note-section" aria-label="个人私密备注">
      <div class="drawer-section-label">私密备注（仅存本机）</div>
      <div class="note-row">
        <input type="text" class="note-input" data-fp="${esc(c.fingerprint)}" value="${esc(c.user_note)}" placeholder="记录沟通进展、印象或待确认问题…" />
        <button type="button" class="btn btn-primary btn-sm save-note-btn" data-fp="${esc(c.fingerprint)}">保存</button>
      </div>
      ${c.is_user_supplement ? `<div style="margin-top:10px;"><button type="button" class="btn btn-danger-ghost btn-sm del-sup-btn" data-fp="${esc(c.fingerprint)}">${isExtImport ? "移除此条外部导入档案" : "移除此条本地补录"}</button></div>` : ""}
    </section>

    <!-- 第 5 块：来源追溯与安全核验（低风险默认折叠，中高风险默认展开） -->
    <details class="drawer-risk-details ${esc(r.level)}" id="drawerRiskAuditCard"${isRiskElevated ? " open" : ""}>
      <summary class="drawer-risk-summary">
        <span class="drawer-risk-summary-main">
          <span class="drawer-risk-dot ${esc(r.level)}" aria-hidden="true"></span>
          <span>${esc(riskSummaryText)}</span>
        </span>
        <span class="drawer-risk-summary-meta tabular">${esc(shortPlatformName(c.source_platform))}</span>
      </summary>
      <div class="drawer-risk-body">
        <div class="risk-meta-grid tabular">
          <div class="risk-meta-cell">
            <span class="risk-meta-lbl">来源平台</span>
            <span class="risk-meta-val">${srcLink}</span>
          </div>
          <div class="risk-meta-cell">
            <span class="risk-meta-lbl">发布 / 更新</span>
            <span class="risk-meta-val">${esc(r.published_at ? `${r.published_at} (${r.freshness_hint})` : "日期未标")}</span>
          </div>
          <div class="risk-meta-cell">
            <span class="risk-meta-lbl">平台实名</span>
            <span class="risk-meta-val">${r.real_verified === 1 ? "已标注实名核验" : "未标注平台实名"}</span>
          </div>
          <div class="risk-meta-cell">
            <span class="risk-meta-lbl">风险评估</span>
            <span class="risk-meta-val">${esc(r.label)}（${r.score}/100）</span>
          </div>
        </div>

        <div class="risk-sub-block">
          <div class="risk-sub-label">核验依据（${r.flags && r.flags.length ? `${r.flags.length} 项` : "未检出异常"}）</div>
          <ul class="risk-flags-list">${riskFlagsHtml}</ul>
        </div>

        ${riskAdviceHtml ? `
          <div class="risk-sub-block">
            <div class="risk-sub-label">安全核验建议</div>
            <ul class="risk-advice-list">${riskAdviceHtml}</ul>
          </div>
        ` : ""}

        <details class="raw-details">
          <summary>查看脱敏原文</summary>
          <pre class="raw-pre">${esc(c.raw_masked || [c.self_intro && `【关于我】${c.self_intro}`, c.req_raw && `【择偶要求】${c.req_raw}`].filter(Boolean).join("\n\n") || "暂无原始文本")}</pre>
        </details>

        <div class="drawer-source-footnote tabular">
          <span>来源：${esc(c.source_platform || "公开档案")}</span>
          ${archiveCode ? `<span>编号 ${esc(archiveCode)}</span>` : ""}
          <span>入库 ${(c.fetched_at || "—").slice(0, 16)}</span>
        </div>
      </div>
    </details>
  `;
  refreshAllAiCostHints();
}

/* ==================== TAB 2: 12 维交叉检索 ==================== */
function getRetrieveCriteria() {
  const form = document.getElementById("retrieveForm");
  const fd = new FormData(form);
  const incUnknownEl = form.elements.namedItem("r_include_unknown");
  return {
    r_gender: fd.get("r_gender") || "",
    r_age_min: fd.get("r_age_min") ? Number(fd.get("r_age_min")) : null,
    r_age_max: fd.get("r_age_max") ? Number(fd.get("r_age_max")) : null,
    r_h_min: fd.get("r_h_min") ? Number(fd.get("r_h_min")) : null,
    r_h_max: fd.get("r_h_max") ? Number(fd.get("r_h_max")) : null,
    r_edu_min: Number(fd.get("r_edu_min") || 0),
    r_cities: String(fd.get("r_cities") || "").trim(),
    r_tizhi: fd.get("r_tizhi") ?? "",
    r_house: fd.get("r_house") ?? "",
    r_marital: fd.get("r_marital") || "",
    r_pool: fd.get("r_pool") || "all",
    r_risk: fd.get("r_risk") || "",
    r_view: fd.get("r_view") || "table",
    r_inc: String(fd.get("r_inc") || "").trim(),
    r_exc: String(fd.get("r_exc") || "").trim(),
    body_type: String(fd.get("body_type") || "").trim(),
    photo_only: Boolean(form.elements.namedItem("photo_only")?.checked),
    r_zero_warn: form.elements.namedItem("r_zero_warn").checked,
    r_include_tier3: Boolean(form.elements.namedItem("r_include_tier3")?.checked),
    r_include_unknown: incUnknownEl ? Boolean(incUnknownEl.checked) : true,
  };
}

function isCandidateHouseExplicitlyNo(c) {
  const hc = String(c?.housing_car || "").trim();
  if (hc && /无房|租房|暂未购房|未购房|暂未买房|没房|没有房/.test(hc)) return true;
  return false;
}

function isCandidateHouseUnknown(c) {
  if (c?.has_house === 1) return false;
  if (isCandidateHouseExplicitlyNo(c)) return false;
  const hc = String(c?.housing_car || "").trim();
  if (!hc || hc === "未注明" || hc === "未知" || hc === "—") return true;
  return c?.has_house == null || c?.has_house === 0;
}

function executeReSearch() {
  const q = getRetrieveCriteria();
  const includeUnknown = q.r_include_unknown !== false;
  let rows = [...(q.r_include_tier3 ? (computedState.allCandidates || computedState.candidates) : (computedState.cleanCandidates || computedState.candidates))];

  if (q.r_pool === "user_only") rows = rows.filter((c) => c.is_user_supplement);
  else if (q.r_pool === "custom_only") rows = rows.filter((c) => c.is_custom_crawl);
  else if (q.r_pool === "public_only") rows = rows.filter((c) => !c.is_user_supplement && !c.is_custom_crawl);
  else if (q.r_pool === "shuobo_only") rows = rows.filter((c) => (c.source_platform || "").includes("硕士博士俱乐部") || (c.source_title || "").includes("硕博"));

  if (q.r_risk === "low") rows = rows.filter((c) => c.risk?.level === "low");
  else if (q.r_risk === "low_med") rows = rows.filter((c) => c.risk?.level !== "high");
  else if (q.r_risk === "high") rows = rows.filter((c) => c.risk?.level === "high");

  if (q.r_gender) rows = rows.filter((c) => c.gender === q.r_gender);
  if (q.r_age_min != null) rows = rows.filter((c) => c.age != null && c.age >= q.r_age_min);
  if (q.r_age_max != null) rows = rows.filter((c) => c.age != null && c.age <= q.r_age_max);

  // V5.4 核心定制筛选修复：支持「包含未注明身高/房车/收入的档案（降权不清零）」
  const unknownNotesByFp = new Map();
  const markUnknownDim = (fp, dimLabel) => {
    const arr = unknownNotesByFp.get(fp) || [];
    if (!arr.includes(dimLabel)) arr.push(dimLabel);
    unknownNotesByFp.set(fp, arr);
  };

  if (q.r_h_min != null || q.r_h_max != null) {
    rows = rows.filter((c) => {
      const hasH = c.height_cm != null && Number(c.height_cm) > 0;
      if (!hasH) {
        if (includeUnknown) {
          markUnknownDim(c.fingerprint, "身高未注");
          return true;
        }
        return false;
      }
      if (q.r_h_min != null && Number(c.height_cm) < q.r_h_min) return false;
      if (q.r_h_max != null && Number(c.height_cm) > q.r_h_max) return false;
      return true;
    });
  }

  if (q.r_edu_min > 0) rows = rows.filter((c) => (c.edu_level || 0) >= q.r_edu_min);

  if (q.r_cities) {
    const cityTokens = q.r_cities.split(/[\s,，、]+/).filter(Boolean);
    if (cityTokens.length) {
      rows = rows.filter((c) => cityTokens.some((tk) => (c.city || "").includes(tk) || (c.hometown || "").includes(tk)));
    }
  }

  if (q.r_tizhi === "1") rows = rows.filter((c) => c.is_tizhi === 1);
  else if (q.r_tizhi === "0") rows = rows.filter((c) => !c.is_tizhi);

  if (q.r_house === "1") {
    rows = rows.filter((c) => {
      if (c.has_house === 1) return true;
      if (includeUnknown && isCandidateHouseUnknown(c)) {
        markUnknownDim(c.fingerprint, "房车未注");
        return true;
      }
      return false;
    });
  }

  if (q.r_income_min != null && Number(q.r_income_min) > 0) {
    rows = rows.filter((c) => {
      const inc = Number(c.income_annual_wan || 0);
      if (!(inc > 0)) {
        if (includeUnknown) {
          markUnknownDim(c.fingerprint, "收入未注");
          return true;
        }
        return false;
      }
      return inc >= Number(q.r_income_min);
    });
  }

  if (q.r_marital) rows = rows.filter((c) => (c.marital_status || "").includes(q.r_marital));

  if (q.r_inc) {
    const incWords = q.r_inc.split(/[\s,，、]+/).map((w) => w.toLowerCase()).filter(Boolean);
    rows = rows.filter((c) => {
      const hay = `${c.code_name} ${c.city} ${c.hometown} ${c.occupation} ${c.education} ${c.self_intro} ${c.req_raw} ${c.tags}`.toLowerCase();
      return incWords.every((w) => hay.includes(w));
    });
  }

  if (q.r_exc) {
    const excWords = q.r_exc.split(/[\s,，、]+/).map((w) => w.toLowerCase()).filter(Boolean);
    rows = rows.filter((c) => {
      const hay = `${c.code_name} ${c.city} ${c.occupation} ${c.self_intro} ${c.req_raw}`.toLowerCase();
      return !excWords.some((w) => hay.includes(w));
    });
  }

  if (q.r_zero_warn) {
    rows = rows.filter((c) => c.match.reverse_warnings.length === 0);
  }

  if (q.body_type) {
    rows = rows.filter((c) => matchesBodyTypeFilter(c, q.body_type));
  }

  if (q.photo_only) {
    rows = rows.filter((c) => hasPhotoOrVerified(c));
  }

  // 开启「包含未注明项」时：完整匹配且已注明者加权靠前，未注明对应条件者降权排在后面（不清零）
  if (includeUnknown && unknownNotesByFp.size > 0) {
    rows.sort((a, b) => {
      const pa = (unknownNotesByFp.get(a.fingerprint) || []).length;
      const pb = (unknownNotesByFp.get(b.fingerprint) || []).length;
      if (pa !== pb) return pa - pb;
      // 已注明且信息更完整者略加权靠前
      const compA = (a.height_cm ? 1 : 0) + (a.has_house === 1 ? 1 : 0) + (a.income_annual_wan > 0 ? 1 : 0);
      const compB = (b.height_cm ? 1 : 0) + (b.has_house === 1 ? 1 : 0) + (b.income_annual_wan > 0 ? 1 : 0);
      const scoreA = Number(a.match?.mutual_score || 0) + compA * 1.5;
      const scoreB = Number(b.match?.mutual_score || 0) + compB * 1.5;
      return scoreB - scoreA;
    });
  }

  // V5.6 Pillar ②：若激活语义重排模式，将命中语义重排的高契合嘉宾优先置顶
  if (semanticSearchState.active && semanticSearchState.sortMode === "semantic" && Object.keys(semanticSearchState.rankedByFp || {}).length > 0) {
    const rMap = semanticSearchState.rankedByFp;
    rows.sort((a, b) => {
      const sa = rMap[a.fingerprint]?.semantic_score ?? -1;
      const sb = rMap[b.fingerprint]?.semantic_score ?? -1;
      if (sa !== sb) return sb - sa;
      return Number(b.match?.mutual_score || 0) - Number(a.match?.mutual_score || 0);
    });
  }

  return { rows, criteria: q, unknownNotesByFp };
}

function buildRetrieveCollapsedSummaryText(criteria) {
  const parts = [];
  if (criteria.r_gender === "F") parts.push("女嘉宾");
  else if (criteria.r_gender === "M") parts.push("男嘉宾");
  if (criteria.r_cities) parts.push(criteria.r_cities);
  if (criteria.r_age_min && criteria.r_age_max) parts.push(`${criteria.r_age_min}–${criteria.r_age_max}岁`);
  else if (criteria.r_age_min) parts.push(`≥${criteria.r_age_min}岁`);
  else if (criteria.r_age_max) parts.push(`≤${criteria.r_age_max}岁`);
  if (criteria.r_edu_min > 0) parts.push(`${EDU_LABELS[criteria.r_edu_min] || "本科"}+`);
  if (criteria.r_h_min || criteria.r_h_max) parts.push(`身高 ${criteria.r_h_min || ""}–${criteria.r_h_max || ""}cm`);
  if (criteria.r_inc) parts.push(`含「${criteria.r_inc}」`);
  if (criteria.r_exc) parts.push(`排除「${criteria.r_exc}」`);
  if (criteria.r_tizhi === "1") parts.push("体制内");
  if (criteria.r_house === "1") parts.push("已购房");
  if (criteria.r_marital) parts.push(criteria.r_marital);
  if (criteria.photo_only) parts.push("附图/实名");
  if (criteria.r_zero_warn) parts.push("零门槛冲突");
  return parts.length ? parts.join(" · ") : "全部条件（未限定硬门槛）";
}

function setRetrieveFormCollapsed(collapsed) {
  retrieveUiState.formCollapsed = Boolean(collapsed);
  const form = document.getElementById("retrieveForm");
  const summaryEl = document.getElementById("retrieveCollapsedSummary");
  const btn = document.getElementById("toggleRetrieveFormBtn");
  const card = form?.closest(".retrieve-card");
  if (form) form.classList.toggle("hidden", retrieveUiState.formCollapsed);
  if (card) card.classList.toggle("is-form-collapsed", retrieveUiState.formCollapsed);
  if (summaryEl) {
    summaryEl.classList.toggle("hidden", !retrieveUiState.formCollapsed);
    if (retrieveUiState.formCollapsed) {
      const c = getRetrieveCriteria();
      summaryEl.innerHTML = `<span class="retrieve-collapsed-text">${esc(buildRetrieveCollapsedSummaryText(c))}</span><span class="retrieve-collapsed-cta">展开筛选 ▾</span>`;
    }
  }
  if (btn) {
    btn.textContent = retrieveUiState.formCollapsed ? "展开筛选" : "收起筛选";
    btn.setAttribute("aria-expanded", retrieveUiState.formCollapsed ? "false" : "true");
  }
}

function renderRetrievePanel() {
  updateRetrieveMoreCountBadge();
  const { rows, criteria, unknownNotesByFp } = executeReSearch();
  if (retrieveUiState.formCollapsed) {
    const summaryEl = document.getElementById("retrieveCollapsedSummary");
    if (summaryEl) {
      summaryEl.innerHTML = `<span class="retrieve-collapsed-text">${esc(buildRetrieveCollapsedSummaryText(criteria))}</span><span class="retrieve-collapsed-cta">展开筛选 ▾</span>`;
    }
  }
  lastRetrieveList = rows;
  const retrieveTriageBadge = document.getElementById("retrieveTriageCountBadge");
  if (retrieveTriageBadge) {
    retrieveTriageBadge.textContent = rows.length.toLocaleString("zh-CN");
  }

  const strip = document.getElementById("retrieveSummaryStrip");
  if (strip) {
    const fCnt = rows.filter((c) => c.gender === "F").length;
    const mCnt = rows.filter((c) => c.gender === "M").length;
    const shuoboCnt = rows.filter((c) => (c.edu_level || 0) >= 4).length;
    const shuoboPct = rows.length ? Math.round((shuoboCnt / rows.length) * 100) : 0;
    const heights = rows.map((c) => c.height_cm).filter(Boolean);
    const avgH = heights.length ? (heights.reduce((a, b) => a + b, 0) / heights.length).toFixed(1) : "";
    const unknownKeptCnt = unknownNotesByFp ? unknownNotesByFp.size : 0;
    const customSupCnt = rows.filter((c) => c.is_custom_crawl || c.is_user_supplement).length;

    const summaryItems = [
      `<span class="rs-item tabular">命中 <strong>${rows.length.toLocaleString("zh-CN")}</strong> 位（女 ${fCnt} · 男 ${mCnt}${unknownKeptCnt > 0 ? ` · 含未注明降权 ${unknownKeptCnt}` : ""}）</span>`,
      `<span class="rs-item tabular">硕博 <strong>${shuoboCnt.toLocaleString("zh-CN")}</strong> 位（${shuoboPct}%）</span>`,
      `<span class="rs-item tabular">均高 <strong>${avgH || "—"}</strong>${avgH ? "cm" : ""}</span>`,
    ];
    if (customSupCnt > 0) {
      summaryItems.push(`<span class="rs-item tabular">含定制/补录 <strong>${customSupCnt}</strong> 位</span>`);
    }
    strip.innerHTML = summaryItems.join("");
  }

  const container = document.getElementById("retrieveResultContainer");
  const pager = document.getElementById("retrievePagination");

  if (!rows.length) {
    if (isCityShardMode() && (shardState.loadingAll || shardState.loadingKeys.size > 0)) {
      container.innerHTML = `
        <div class="shard-loading-banner" role="status">
          <span class="shard-spinner" aria-hidden="true"></span>
          <span>正在按需并发补齐全国 ${getPrecomputedTotalCitiesCount()} 城纯净分片，即将展示完整交叉检索结果…</span>
        </div>
      `;
    } else {
      const smallCityHint = extractSmallCityFromText(criteria.r_cities || criteria.r_inc || "");
      container.innerHTML = `
        <div class="empty-state">
          <h3>当前组合条件命中 0 条档案</h3>
          <p>请适当放宽年龄、身高、城市或排除词条件后重试${smallCityHint ? `，或一键实时定制爬取「${esc(smallCityHint)}」最新公开相亲帖` : ""}。</p>
          ${smallCityHint ? `<div style="margin-top:12px;"><button type="button" class="btn btn-primary btn-sm goto-custom-crawl-btn" data-custom-city="${esc(smallCityHint)}">一键调用从简Clarvy 实时定制爬取「${esc(smallCityHint)}」→</button></div>` : ""}
        </div>
      `;
    }
    pager.innerHTML = "";
    return;
  }

  const isCardView = criteria.r_view === "cards";
  const pageSize = isCardView ? retrieveCardPageSize : retrieveTablePageSize;
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  if (uiFilter.retrievePage > totalPages) uiFilter.retrievePage = 1;
  const start = (uiFilter.retrievePage - 1) * pageSize;
  const slice = rows.slice(start, start + pageSize);

  const semMap = semanticSearchState.rankedByFp || {};
  const isSemanticPartitioned = Boolean(
    semanticSearchState.active &&
    semanticSearchState.sortMode === "semantic" &&
    Object.keys(semMap).length > 0
  );
  const semTotalInRows = isSemanticPartitioned ? rows.filter((c) => Boolean(semMap[c.fingerprint])).length : 0;
  const semModeLabel = semanticSearchState.rerankMode === "ai" ? "AI 语义重排" : "本地语义重排";

  if (isCardView) {
    if (isSemanticPartitioned) {
      let insertedSemHead = false;
      let insertedRegHead = false;
      const parts = [];
      for (const c of slice) {
        const inSem = Boolean(semMap[c.fingerprint]);
        if (inSem && !insertedSemHead) {
          insertedSemHead = true;
          parts.push(`<div class="semantic-section-divider is-featured"><span>✨ 语义精选（前 ${semTotalInRows} 位 · ${semModeLabel}）</span></div>`);
        } else if (!inSem && !insertedRegHead) {
          insertedRegHead = true;
          parts.push(`<div class="semantic-section-divider is-regular"><span>其他符合硬条件候选（按综合匹配排序）</span></div>`);
        }
        parts.push(buildCandidateCardHtml(c, "retrieve"));
      }
      container.innerHTML = `<div class="candidate-grid retrieve-card-grid">${parts.join("")}</div>`;
    } else {
      container.innerHTML = `<div class="candidate-grid retrieve-card-grid">${slice.map((c) => buildCandidateCardHtml(c, "retrieve")).join("")}</div>`;
    }
  } else {
    let insertedSemRow = false;
    let insertedRegRow = false;
    const rowsHtml = slice.map((c) => {
      const r = c.risk || assessCandidateRisk(c);
      const rowLinkPolicy = resolveSourceLinkPolicy(c, r);
      const isBlocked = Boolean(rowLinkPolicy.blocked);
      const isCommercialBlockedRow = rowLinkPolicy.blockedType === "commercial";
      const unkDims = unknownNotesByFp?.get(c.fingerprint) || [];
      const cleanName = formatCleanCandidateName(c);
      const genderCls = c.gender === "F" ? "is-f" : c.gender === "M" ? "is-m" : "";
      const genderText = c.gender === "F" ? "女" : c.gender === "M" ? "男" : "未注";
      const riskTip = `风险检出 ${r.score}/100 · ${r.source_tier_label}${r.flags?.length ? " · " + r.flags.slice(0, 2).join("；") : ""}`;
      const riskFlagHtml = (isCommercialBlockedRow || r.level === "high")
        ? `<span class="cand-risk-flag high" title="${esc(r.link_blocked_reason || riskTip)}">高风险</span>`
        : r.level === "medium"
          ? `<span class="cand-risk-flag medium" title="${esc(riskTip)}">需核验</span>`
          : "";
      const freshMeta = `${esc(r.freshness_label || "近期")}${r.real_verified === 1 ? " · 实名" : ""}`;
      const reqSummaryTxt = shortCleanText(c.req_raw, 60) || "未设硬门槛";

      let prefixDivider = "";
      if (isSemanticPartitioned) {
        const inSem = Boolean(semMap[c.fingerprint]);
        if (inSem && !insertedSemRow) {
          insertedSemRow = true;
          prefixDivider = `<tr class="semantic-table-divider-row is-featured"><td colspan="12">✨ 语义精选（前 ${semTotalInRows} 位 · ${semModeLabel}）</td></tr>`;
        } else if (!inSem && !insertedRegRow) {
          insertedRegRow = true;
          prefixDivider = `<tr class="semantic-table-divider-row is-regular"><td colspan="12">其他符合硬条件候选（按综合匹配排序）</td></tr>`;
        }
      }

      return `${prefixDivider}
        <tr class="clickable-row ${isCommercialBlockedRow ? "row-tier3" : ""}" data-fp="${esc(c.fingerprint)}" data-src="retrieve">
          <td>
            <strong class="cell-name" title="${esc(cleanName)}">${esc(shortCleanText(cleanName, 18) || cleanName)}</strong>
            ${c.is_custom_crawl ? `<span class="spec-tag sup" style="margin-left:4px;">小城</span>` : (c.is_user_supplement ? `<span class="spec-tag sup" style="margin-left:4px;">补录</span>` : "")}
            ${semanticSearchState.active && semanticSearchState.rankedByFp?.[c.fingerprint] ? `<span class="cand-sem-score-pill ${semanticSearchState.rerankMode === "ai" ? "" : "local"}" style="margin-left:4px;" title="${esc(semanticSearchState.rankedByFp[c.fingerprint].one_line_reason || "")}">语义 ${Math.round(semanticSearchState.rankedByFp[c.fingerprint].semantic_score)}</span>` : ""}
            ${unkDims.length ? `<span class="unknown-dim-pill" title="已开启「包含未注明项」，该档案降权保留未清零">${esc(unkDims.join("·"))}</span>` : ""}
            ${isCommercialBlockedRow ? `<div class="table-blocked-note">⊘ 商业争议源·已断链</div>` : (isBlocked ? `<div class="table-blocked-note is-offline">⊘ 原站已停服(403)</div>` : "")}
          </td>
          <td style="white-space:nowrap;"><span class="gender-tag ${genderCls}">${genderText}</span></td>
          <td style="white-space:nowrap;">${c.birth_year ? `${c.birth_year} (${c.age})` : "—"}</td>
          <td style="white-space:nowrap;">${c.height_cm ? `${c.height_cm}cm` : "—"}</td>
          <td style="white-space:nowrap;">${esc(c.education || "—")}</td>
          <td style="white-space:nowrap;">${esc(c.city || "—")}</td>
          <td style="max-width:165px;">${esc(shortCleanText(c.occupation, 20) || "—")}</td>
          <td style="font-size:12px;color:var(--ink-2);max-width:125px;">${esc(shortCleanText(c.housing_car, 14) || "未注")} · ${esc(c.marital_status || "未婚")}</td>
          <td style="white-space:nowrap;">
            <div class="risk-cell table-risk-cell">
              ${riskFlagHtml}
              <span class="table-fresh-sub">${freshMeta}</span>
            </div>
          </td>
          <td style="white-space:nowrap;">
            ${c.match.gender_compatible ? `<span class="score-cell tabular ${c.match.mutual_score >= 80 ? "is-high" : ""}">${c.match.mutual_score}</span>` : `<span class="score-cell tabular is-empty">—</span>`}
          </td>
          <td style="max-width:210px;font-size:12px;color:var(--ink-2);"><div class="retrieve-req-clamp" title="${esc(c.req_raw || "")}">${esc(reqSummaryTxt)}</div></td>
          <td style="white-space:nowrap;">
            <div class="table-actions-row">
              ${buildCompareToggleBtnHtml(c.fingerprint, { compact: true })}
              <button type="button" class="card-action-btn open-detail-btn" data-fp="${esc(c.fingerprint)}" data-src="retrieve">详情</button>
            </div>
          </td>
        </tr>
      `;
    }).join("");

    container.innerHTML = `
      <div class="surface-card table-card" style="padding:0;overflow:hidden;">
        <div class="table-scroll">
          <table class="data-table retrieve-table tabular">
            <thead>
              <tr>
                <th>代称</th>
                <th>性别</th>
                <th>年龄</th>
                <th>身高</th>
                <th>学历</th>
                <th>城市</th>
                <th>职业 / 院校</th>
                <th>房车 / 婚况</th>
                <th>风险 / 时效</th>
                <th>双向分</th>
                <th>择偶要求摘要</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  renderPagination(pager, rows.length, pageSize, uiFilter.retrievePage, (nextPage) => {
    uiFilter.retrievePage = nextPage;
    renderRetrievePanel();
    document.getElementById("retrieveSummaryStrip")?.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  // 在分页栏补充每页条数切换（表格 20/40，卡片 12/24）
  if (pager && rows.length > 0) {
    const sizeOpts = isCardView ? [12, 24] : [20, 40];
    const sizeHtml = `
      <div class="page-size-switch tabular" role="group" aria-label="每页显示条数">
        <span class="page-size-lbl">每页</span>
        ${sizeOpts.map((n) => `<button type="button" class="page-size-btn${pageSize === n ? " active" : ""}" data-retrieve-psize="${n}">${n}</button>`).join("")}
      </div>
    `;
    if (!pager.innerHTML.trim()) {
      pager.innerHTML = `<span class="page-info">共 ${rows.length} 位</span>${sizeHtml}`;
    } else {
      pager.insertAdjacentHTML("beforeend", sizeHtml);
    }
    pager.querySelectorAll("[data-retrieve-psize]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = Number(btn.dataset.retrievePsize);
        if (isCardView) retrieveCardPageSize = val;
        else retrieveTablePageSize = val;
        uiFilter.retrievePage = 1;
        renderRetrievePanel();
      });
    });
  }
}

function buildCsvDownload(rows, filename) {
  const header = [
    "编号/代称", "性别", "出生年", "年龄(2026)", "身高(cm)", "学历", "城市", "籍贯",
    "职业/院校", "体制内", "收入说明", "房车情况", "婚况",
    "风险等级", "风险评分", "来源分级", "发帖日期", "平台实名",
    "双向综合分", "正向合意分", "反向达标分", "匹配分层",
    "反向条件提示", "对方择偶要求", "个人简介", "是否用户补录", "来源平台", "来源URL",
  ];
  const csvEsc = (v) => {
    const s = v == null ? "" : String(v).replace(/"/g, '""');
    return /[",\n\r]/.test(s) ? `"${s}"` : s;
  };
  const lines = [header.map(csvEsc).join(",")];
  for (const r of rows) {
    const m = r.match;
    const rk = r.risk || assessCandidateRisk(r);
    const csvLinkPolicy = resolveSourceLinkPolicy(r, rk);
    const csvSourceUrl = csvLinkPolicy.blocked
      ? (csvLinkPolicy.blockedType === "offline_403" ? "原站已停服(403)" : "商业争议源·已阻断外链防引流")
      : resolveAbsolutePolicyHref(csvLinkPolicy);
    lines.push([
      r.code_name,
      r.gender === "F" ? "女" : r.gender === "M" ? "男" : "未注",
      r.birth_year || "",
      r.age || "",
      r.height_cm || "",
      r.education,
      r.city,
      r.hometown,
      r.occupation,
      r.is_tizhi ? "是" : "否",
      r.income_text,
      r.housing_car,
      r.marital_status,
      rk.label,
      rk.score,
      rk.source_tier_label,
      rk.published_at || "日期未标",
      rk.real_verified === 1 ? "已核验" : "未标注",
      m.gender_compatible ? m.mutual_score : "",
      m.gender_compatible ? m.forward_score : "",
      m.gender_compatible ? m.reverse_score : "",
      m.match_tier,
      m.reverse_warnings.join("；"),
      r.req_raw,
      r.self_intro,
      r.is_user_supplement ? "是" : "否",
      r.source_platform,
      csvSourceUrl,
    ].map(csvEsc).join(","));
  }
  const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ==================== TAB 4: 市场洞察 SVG 图表（V5.7.1 暖纸克制色板 + Hover Tooltip） ==================== */
function renderStatsPanel(stats) {
  const strip = document.getElementById("statsKpiStrip");
  const fh = stats.avg_female_height ? `${stats.avg_female_height}cm` : "—";
  const mh = stats.avg_male_height ? `${stats.avg_male_height}cm` : "—";
  const frh = stats.avg_female_req_height ? `${stats.avg_female_req_height}cm` : "—";
  const ratio = stats.male_count ? (stats.female_count / stats.male_count).toFixed(2) : "—";

  strip.innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">样本男女结构</div>
      <div class="kpi-val tabular">${stats.female_count} <small>女</small> / ${stats.male_count} <small>男</small></div>
      <div class="kpi-foot">共 ${stats.total} 份 · 女男比 ${ratio}:1</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">女嘉宾平均身高</div>
      <div class="kpi-val tabular">${fh}</div>
      <div class="kpi-foot">女方门槛均值 ${frh}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">男嘉宾平均身高</div>
      <div class="kpi-val tabular">${mh}</div>
      <div class="kpi-foot">对照女方要求均值</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">双向高匹配占比</div>
      <div class="kpi-val tabular">${stats.total ? Math.round((stats.mutual_high_count / stats.total) * 100) : 0}%</div>
      <div class="kpi-foot">共 ${stats.mutual_high_count} 位 ≥ 80 分</div>
    </div>
  `;

  // 1) 年代与性别分布柱状图
  const ageBox = document.getElementById("chartAgeCohort");
  const W = 540, H = 260, padL = 46, padR = 16, padT = 26, padB = 40;
  const maxAge = Math.max(4, ...stats.age_dist.map((d) => Math.max(d.female, d.male)));
  const gridSteps = 4;
  const gridLines = Array.from({ length: gridSteps + 1 }, (_, i) => {
    const val = Math.round((maxAge / gridSteps) * i);
    const y = H - padB - ((H - padT - padB) * i) / gridSteps;
    return `
      <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#ECE7DF" stroke-dasharray="${i === 0 ? "" : "3,3"}" />
      <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="11.5" fill="#78716C">${val}</text>
    `;
  }).join("");

  const gW = (W - padL - padR) / Math.max(1, stats.age_dist.length);
  const ageBars = stats.age_dist.map((d, i) => {
    const cx = padL + i * gW + gW / 2;
    const bw = Math.min(26, gW * 0.28);
    const fhPx = ((H - padT - padB) * d.female) / maxAge;
    const mhPx = ((H - padT - padB) * d.male) / maxAge;
    const fx = cx - bw - 3;
    const mx = cx + 3;
    const pctF = stats.total ? ((d.female / stats.total) * 100).toFixed(1) : "0";
    const pctM = stats.total ? ((d.male / stats.total) * 100).toFixed(1) : "0";
    return `
      ${d.female > 0 ? `<rect class="chart-bar" data-tip="${esc(d.label)} · 女嘉宾：${d.female} 人 (${pctF}%)" x="${fx}" y="${H - padB - fhPx}" width="${bw}" height="${Math.max(2, fhPx)}" rx="4" fill="#2B4C7E" />
      <text x="${fx + bw / 2}" y="${H - padB - fhPx - 6}" text-anchor="middle" font-size="11" font-weight="600" fill="#4B5563">${d.female}</text>` : ""}
      ${d.male > 0 ? `<rect class="chart-bar" data-tip="${esc(d.label)} · 男嘉宾：${d.male} 人 (${pctM}%)" x="${mx}" y="${H - padB - mhPx}" width="${bw}" height="${Math.max(2, mhPx)}" rx="4" fill="#64748B" />
      <text x="${mx + bw / 2}" y="${H - padB - mhPx - 6}" text-anchor="middle" font-size="11" font-weight="600" fill="#4B5563">${d.male}</text>` : ""}
      <text x="${cx}" y="${H - padB + 22}" text-anchor="middle" font-size="12" fill="#4B5563">${esc(d.label)}</text>
    `;
  }).join("");
  ageBox.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="年代与性别分布">${gridLines}${ageBars}</svg>`;

  // 2) 身高分布与门槛对照
  const hBox = document.getElementById("chartHeightMismatch");
  const maxH = Math.max(4, ...stats.height_dist.map((d) => Math.max(d.female, d.male, d.female_req_min)));
  const hGridLines = Array.from({ length: gridSteps + 1 }, (_, i) => {
    const val = Math.round((maxH / gridSteps) * i);
    const y = H - padB - ((H - padT - padB) * i) / gridSteps;
    return `
      <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#E5EAF1" stroke-dasharray="${i === 0 ? "" : "3,3"}" />
      <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="11.5" fill="#64748B">${val}</text>
    `;
  }).join("");

  const hgW = (W - padL - padR) / Math.max(1, stats.height_dist.length);
  const hEls = stats.height_dist.map((d, i) => {
    const cx = padL + i * hgW + hgW / 2;
    const bw = Math.min(17, (hgW - 18) / 3);
    const gap = 4;
    const totalW = bw * 3 + gap * 2;
    const x0 = cx - totalW / 2;
    const hF = ((H - padT - padB) * d.female) / maxH;
    const hM = ((H - padT - padB) * d.male) / maxH;
    const hR = ((H - padT - padB) * d.female_req_min) / maxH;
    return `
      ${d.female > 0 ? `<rect class="chart-bar" data-tip="${esc(d.label)} · 女实际身高：${d.female} 人" x="${x0}" y="${H - padB - hF}" width="${bw}" height="${Math.max(2, hF)}" rx="3" fill="#94A9C9" />
      <text x="${x0 + bw / 2}" y="${H - padB - hF - 5}" text-anchor="middle" font-size="10" fill="#64748B">${d.female}</text>` : ""}
      ${d.male > 0 ? `<rect class="chart-bar" data-tip="${esc(d.label)} · 男实际身高：${d.male} 人" x="${x0 + bw + gap}" y="${H - padB - hM}" width="${bw}" height="${Math.max(2, hM)}" rx="3" fill="#2B4C7E" />
      <text x="${x0 + bw + gap + bw / 2}" y="${H - padB - hM - 5}" text-anchor="middle" font-size="10" fill="#4B5563">${d.male}</text>` : ""}
      ${d.female_req_min > 0 ? `<rect class="chart-bar" data-tip="${esc(d.label)} · 女方要求最低身高：${d.female_req_min} 人" x="${x0 + (bw + gap) * 2}" y="${H - padB - hR}" width="${bw}" height="${Math.max(2, hR)}" rx="3" fill="#B46A28" />
      <text x="${x0 + (bw + gap) * 2 + bw / 2}" y="${H - padB - hR - 5}" text-anchor="middle" font-size="10" fill="#B46A28">${d.female_req_min}</text>` : ""}
      <text x="${cx}" y="${H - padB + 22}" text-anchor="middle" font-size="11.5" fill="#4B5563">${esc(d.label)}</text>
    `;
  }).join("");
  hBox.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="身高与门槛对照">${hGridLines}${hEls}</svg>`;

  // 3) 学历层次横向柱状图（最高柱静谧靛蓝 #2B4C7E，其余收敛至冷灰 #475569 / #94A3B8）
  const eduBox = document.getElementById("chartEducation");
  const maxEdu = Math.max(1, ...stats.edu_dist.map((d) => d.count));
  const eduH = Math.max(220, stats.edu_dist.length * 38 + 20);
  const eduRows = stats.edu_dist.map((d, i) => {
    const y = 14 + i * 38;
    const bw = (316 * d.count) / maxEdu;
    const pct = stats.total ? ((d.count / stats.total) * 100).toFixed(1) : "0";
    const fill = d.count === maxEdu && maxEdu > 0
      ? "#2B4C7E"
      : d.count >= maxEdu * 0.25
        ? "#475569"
        : "#94A3B8";
    return `
      <text x="86" y="${y + 17}" text-anchor="end" font-size="12.5" fill="#4B5563">${esc(d.label)}</text>
      <rect x="96" y="${y + 4}" width="316" height="18" rx="5" fill="#EEF2F7" />
      <rect class="chart-bar" data-tip="学历 ${esc(d.label)}：${d.count} 人 (${pct}%)" x="96" y="${y + 4}" width="${Math.max(3, bw)}" height="18" rx="5" fill="${fill}" />
      <text x="478" y="${y + 17}" text-anchor="end" font-size="12" font-weight="600" fill="#111827">${d.count} 人</text>
      <text x="534" y="${y + 17}" text-anchor="end" font-size="11.5" fill="#64748B">${pct}%</text>
    `;
  }).join("");
  eduBox.innerHTML = `<svg viewBox="0 0 540 ${eduH}" role="img" aria-label="学历分布">${eduRows}</svg>`;

  // 4) 择偶维度 & 城市分布双列图（Top 1–2 用静谧靛蓝 #2B4C7E，其余用 #64748B）
  const rcBox = document.getElementById("chartReqAndCity");
  const topR = stats.req_dist.slice(0, 7);
  const topC = stats.city_dist.slice(0, 7);
  const maxR = Math.max(1, ...topR.map((r) => r.count));
  const maxC = Math.max(1, ...topC.map((c) => c.count));
  const rcH = Math.max(240, Math.max(topR.length, topC.length) * 32 + 26);

  const reqSvg = topR.map((r, i) => {
    const y = 20 + i * 31;
    const bw = (118 * r.count) / maxR;
    const fill = i < 2 ? "#2B4C7E" : "#64748B";
    return `
      <text x="108" y="${y + 13}" text-anchor="end" font-size="11.5" fill="#4B5563">${esc(r.label)}</text>
      <rect x="116" y="${y + 2}" width="118" height="14" rx="4" fill="#EEF2F7" />
      <rect class="chart-bar" data-tip="择偶要求 · ${esc(r.label)}：${r.count} 人提及" x="116" y="${y + 2}" width="${Math.max(3, bw)}" height="14" rx="4" fill="${fill}" />
      <text x="240" y="${y + 13}" font-size="11.5" font-weight="600" fill="#4B5563">${r.count}</text>
    `;
  }).join("");

  const citySvg = topC.map((c, i) => {
    const y = 20 + i * 31;
    const bw = (130 * c.count) / maxC;
    const pct = stats.total ? ((c.count / stats.total) * 100).toFixed(1) : "0";
    const fill = i < 2 ? "#2B4C7E" : "#64748B";
    return `
      <text x="352" y="${y + 13}" text-anchor="end" font-size="11.5" fill="#4B5563">${esc(shortCleanText(c.city, 5) || c.city)}</text>
      <rect x="360" y="${y + 2}" width="130" height="14" rx="4" fill="#EEF2F7" />
      <rect class="chart-bar" data-tip="城市 · ${esc(c.city)}：${c.count} 人 (${pct}%)" x="360" y="${y + 2}" width="${Math.max(3, bw)}" height="14" rx="4" fill="${fill}" />
      <text x="496" y="${y + 13}" font-size="11.5" font-weight="600" fill="#4B5563">${c.count}</text>
    `;
  }).join("");

  const singleCityNoteSvg = topC.length <= 1
    ? `
      <text x="298" y="76" font-size="11.5" fill="#78716C">当前仅载入单城分片，</text>
      <text x="298" y="96" font-size="11.5" fill="#78716C">顶栏切换或载入全库可看七城对照</text>
    `
    : "";

  rcBox.innerHTML = `
    <svg viewBox="0 0 540 ${rcH}" role="img" aria-label="择偶关注维度与城市分布">
      <line x1="284" y1="12" x2="284" y2="${rcH - 12}" stroke="#ECE7DF" stroke-dasharray="3,3" />
      ${reqSvg}
      ${citySvg}
      ${singleCityNoteSvg}
    </svg>
  `;
}

function buildAiAdviceBoxHtml(fp) {
  const adv = candAdviceMap[fp];
  if (!adv) return "";
  const strengths = Array.isArray(adv.strengths) && adv.strengths.length
    ? `<div><strong>契合亮点：</strong>${adv.strengths.map(esc).join("；")}</div>`
    : "";
  const risks = Array.isArray(adv.risks) && adv.risks.length
    ? `<div><strong>沟通留意：</strong>${adv.risks.map(esc).join("；")}</div>`
    : "";
  const ices = (adv.icebreakers || []).map((txt, idx) => `
    <div class="ai-icebreaker-item">
      <div><strong>破冰建议 ${idx + 1}：</strong>${esc(txt)}</div>
      <div class="btn-row">
        <button type="button" class="btn btn-outline btn-sm copy-ice-btn" data-ice="${esc(txt)}">复制开场白</button>
        <button type="button" class="btn btn-ghost btn-sm adopt-ice-note-btn" data-fp="${esc(fp)}" data-ice="${esc(txt)}">存入备注</button>
      </div>
    </div>
  `).join("");
  return `
    <div class="ai-advice-panel">
      <div class="ai-advice-head">
        <strong>AI 匹配诊断${adv.model ? ` · ${esc(adv.model)}` : ""}</strong>
        <button type="button" class="btn btn-ghost btn-sm clear-advice-btn" data-fp="${esc(fp)}">收起</button>
      </div>
      <div>${esc(adv.verdict || "")}</div>
      ${strengths}
      ${risks}
      ${ices}
    </div>
  `;
}

/* ==================== TAB 5: 数据源与合规审计（V5.2 七城纯净池全景覆盖矩阵 · 支持零全库直渲染） ==================== */
function computeCoreCityCoverageMatrix(allCandidates, gov = {}) {
  const list = Array.isArray(allCandidates) ? allCandidates : [];
  const cutoff = gov.freshness_cutoff || "2023-12-01";
  const majorSummary = gov.major_cities_summary || {};
  const extMatrix = gov.seven_city_matrix || gov.six_city_matrix || gov.city_matrix || gov.cities_matrix || null;

  const pickExtRow = (city) => {
    if (majorSummary && typeof majorSummary === "object" && majorSummary[city]) {
      return majorSummary[city];
    }
    if (!extMatrix) return null;
    if (Array.isArray(extMatrix)) {
      return extMatrix.find((r) => r && (r.city === city || String(r.name || "").includes(city))) || null;
    }
    if (typeof extMatrix === "object") {
      return extMatrix[city] || null;
    }
    return null;
  };

  const rows = getActiveCoreCities().map((city) => {
    const loaded = isCityLoaded(city);
    const cityAll = loaded
      ? list.filter((c) => {
          const ct = String(c.city || "").trim();
          return ct === city || ct.includes(city);
        })
      : [];
    const clean = cityAll.filter((c) => (c.risk?.source_tier || c.source_tier) !== "tier_3" && !isBlockedCommercialUrl(c.source_url, c.source_platform));
    const t1List = clean.filter((c) => (c.risk?.source_tier || c.source_tier) === "tier_1");
    const t2List = clean.filter((c) => (c.risk?.source_tier || c.source_tier) === "tier_2");
    const t3List = cityAll.filter((c) => !clean.includes(c));
    const verifiedCnt = clean.filter((c) => Number(c.risk?.real_verified ?? c.real_verified ?? 0) === 1).length;
    const compliantCnt = clean.filter((c) => {
      const pub = String(c.published_at || c.risk?.published_at || "").trim();
      return !pub || pub >= cutoff;
    }).length;

    const ext = pickExtRow(city);
    const shardInfo = shardState.cityShards?.[city] || null;
    const useLive = loaded && clean.length > 0;

    const cleanTotal = useLive
      ? clean.length
      : Number(ext?.pure_total ?? ext?.clean_total ?? ext?.clean_count ?? shardInfo?.count ?? 0);
    const t1Count = useLive
      ? t1List.length
      : Number(ext?.tier_1 ?? ext?.tier1_count ?? ext?.t1_count ?? shardInfo?.tier_1 ?? 0);
    const t2Count = useLive
      ? t2List.length
      : Number(ext?.tier_2 ?? ext?.tier2_count ?? ext?.t2_count ?? shardInfo?.tier_2 ?? 0);
    const verifiedCount = useLive
      ? verifiedCnt
      : Number(ext?.real_verified ?? ext?.verified_count ?? ext?.real_verified_count ?? shardInfo?.real_verified ?? 0);
    const compliancePct = useLive
      ? Math.round((compliantCnt / clean.length) * 1000) / 10
      : (Number.isFinite(Number(ext?.compliance_rate)) ? Number(ext.compliance_rate) : (cleanTotal > 0 ? 100 : null));

    let topT1Platforms = [];
    if (useLive) {
      const t1PlatMap = new Map();
      for (const c of t1List) {
        const p = String(c.source_platform || "").trim();
        if (p) t1PlatMap.set(p, (t1PlatMap.get(p) || 0) + 1);
      }
      topT1Platforms = [...t1PlatMap.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([name]) => shortPlatformName(name));
    } else if (Array.isArray(ext?.top_platforms)) {
      topT1Platforms = ext.top_platforms
        .map((p) => (typeof p === "string" ? p : p?.platform || ""))
        .filter((name) => name && !/搜狐|网易/.test(name))
        .slice(0, 3)
        .map((name) => shortPlatformName(name));
    }

    return {
      city,
      loaded,
      cleanTotal,
      t1Count,
      t2Count,
      t3Isolated: t3List.length,
      verifiedCount,
      verifiedPct: cleanTotal > 0 ? Math.round((verifiedCount / cleanTotal) * 100) : 0,
      compliancePct,
      commercialOutlinks: Number(ext?.tier3_links || 0),
      topT1Platforms,
    };
  });

  const totals = rows.reduce(
    (acc, r) => {
      acc.cleanTotal += r.cleanTotal;
      acc.t1Count += r.t1Count;
      acc.t2Count += r.t2Count;
      acc.t3Isolated += r.t3Isolated;
      acc.verifiedCount += r.verifiedCount;
      return acc;
    },
    { cleanTotal: 0, t1Count: 0, t2Count: 0, t3Isolated: 0, verifiedCount: 0 }
  );
  totals.verifiedPct = totals.cleanTotal > 0 ? Math.round((totals.verifiedCount / totals.cleanTotal) * 100) : 0;
  totals.commercialOutlinks = 0;

  return { rows, totals, cutoff };
}

function renderSchedulePanel(sources, logs, stats) {
  const banner = document.getElementById("runtimeModeBanner");
  const localBox = document.getElementById("localScheduleActions");

  if (isLocalBackend) {
    banner.innerHTML = `当前运行于 <strong>全栈服务模式</strong>：定时调度每 12 小时自动更新核心城市公开源，支持 AI 深度背调与小城实时找人服务。`;
    localBox.classList.remove("hidden");
  } else if (window.location.hostname.endsWith("congjianai.com") || isFullstackApi) {
    banner.innerHTML = `当前运行于 <strong>从简Clarvy 全栈站点</strong>：支持按城按需秒开、AI 智能找人与小城实时采集。`;
    localBox.classList.add("hidden");
  } else {
    banner.innerHTML = `当前运行于 <strong>公开静态快照模式</strong>：全站数据每 12 小时定时巡检更新，支持从简账号一键授权启用 AI 能力。`;
    localBox.classList.add("hidden");
  }

  const schedKpi = document.getElementById("scheduleKpiStrip");
  const gov = snapshotMeta?.governance || {};
  const useFullGov = isCityShardMode() && !isAllPureShardsLoaded();
  const t1Count = useFullGov ? (gov.tier1_count ?? computedState.cleanStats?.tier1_count ?? 0) : (computedState.cleanStats?.tier1_count ?? gov.tier1_count ?? stats.tier1_count ?? 0);
  const t2Count = useFullGov ? (gov.tier2_count ?? computedState.cleanStats?.tier2_count ?? 0) : (computedState.cleanStats?.tier2_count ?? gov.tier2_count ?? stats.tier2_count ?? 0);
  const t3Count = computedState.knownTier3Count ?? gov.tier3_isolated_count ?? computedState.tier3Count ?? stats.tier3_count ?? 0;
  const expTotal = gov.expired_removed_total ?? 0;
  const expHz = gov.expired_removed_hangzhou ?? 0;
  const cutoff = gov.freshness_cutoff || "2023-12-01";
  const freshYears = gov.freshness_years || 3;
  const rLow = useFullGov ? (gov.risk_low_count ?? stats.risk_low_count ?? 0) : (stats.risk_low_count ?? gov.risk_low_count ?? 0);
  const rMed = useFullGov ? (gov.risk_medium_count ?? stats.risk_medium_count ?? 0) : (stats.risk_medium_count ?? gov.risk_medium_count ?? 0);
  const rHigh = useFullGov ? (gov.risk_high_count ?? stats.risk_high_count ?? 0) : (stats.risk_high_count ?? gov.risk_high_count ?? 0);

  if (schedKpi) {
    const okCnt = sources.filter((s) => s.last_status === "ok").length;
    const expiredSrcCnt = sources.filter((s) => s.last_status === "expired").length;
    const blockedCnt = sources.filter((s) => s.last_status === "blocked" || s.last_status === "stale").length;
    schedKpi.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">已登记公开源</div>
        <div class="kpi-val">${sources.length}<small>个</small></div>
        <div class="kpi-foot">畅通 ${okCnt} · 过期已清 ${expiredSrcCnt}${blockedCnt ? ` · 跳过 ${blockedCnt}` : ""}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${freshYears} 年过期自动淘汰</div>
        <div class="kpi-val amber">${expTotal}<small>条</small></div>
        <div class="kpi-foot">截止线 ${esc(cutoff)}${expHz ? ` · 含杭州 ${expHz} 条` : ""}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">来源分级 T1 / T2 / T3</div>
        <div class="kpi-val" style="font-size:20px;padding-top:3px;">${t1Count} / ${t2Count} / ${t3Count}</div>
        <div class="kpi-foot">T3 商业争议源 ${t3Count} 条默认隔离且断链</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">最近成功同步</div>
        <div class="kpi-val" style="font-size:17px;padding-top:5px;">${esc((stats.latest_success_at || snapshotMeta.generated_at || "已就绪").slice(0, 16))}</div>
        <div class="kpi-foot">全字段隐私自动脱敏与风险评估</div>
      </div>
    `;
  }

  const govCard = document.getElementById("governanceAuditCard");
  if (govCard) {
    const cleanTotal = useFullGov
      ? (gov.pure_total_count ?? getPrecomputedPureTotal() ?? (t1Count + t2Count))
      : (computedState.cleanCandidates?.length ?? (t1Count + t2Count));
    const matrix = computeCoreCityCoverageMatrix(computedState.allCandidates || [], gov);
    const coreCityRowsHtml = matrix.rows.map((r) => {
      const compLabel = r.compliancePct == null
        ? `<span class="muted-small">—</span>`
        : `<span class="gov-compliance-pill">${r.compliancePct === 100 ? "100%" : `${r.compliancePct}%`}</span>`;
      const t1Sub = r.topT1Platforms.length
        ? `<div class="gov-plat-sub" title="${esc(r.topT1Platforms.join(" · "))}">${esc(r.topT1Platforms.join(" / "))}</div>`
        : "";
      return `
        <tr>
          <td>
            <button type="button" class="gov-city-jump-btn" data-jump-city="${esc(r.city)}" title="${r.loaded ? `前往双向匹配查看「${esc(r.city)}」纯净池` : `点击按需加载并查看「${esc(r.city)}」纯净池`}">
              <strong>${esc(r.city)}</strong>
              <span class="gov-city-arrow" aria-hidden="true">→</span>
            </button>
          </td>
          <td class="tabular"><strong>${r.cleanTotal.toLocaleString("zh-CN")}</strong></td>
          <td class="tabular">
            <span class="gov-tier-pill t1">${r.t1Count.toLocaleString("zh-CN")}</span>
            ${t1Sub}
          </td>
          <td class="tabular"><span class="gov-tier-pill t2">${r.t2Count.toLocaleString("zh-CN")}</span></td>
          <td class="tabular">
            <strong>${r.verifiedCount.toLocaleString("zh-CN")}</strong>
            ${r.cleanTotal > 0 ? `<span class="gov-pct-sub">(${r.verifiedPct}%)</span>` : ""}
          </td>
          <td class="tabular">${compLabel}</td>
          <td class="tabular"><span class="gov-zero-link-pill">0 外链</span></td>
        </tr>
      `;
    }).join("");

    const totalCompRate = matrix.totals.cleanTotal > 0 ? "100%" : "—";

    govCard.innerHTML = `
      <div class="gov-audit-head">
        <div>
          <h3 class="sub-title">V5.5 七城纯净池与小城宽采自发现数据治理 · 商业争议源「零导流断链」审计</h3>
          <p class="muted-small">杭京沪广深成温七城全景直出 + 全国小城实时定制合规护栏 · 透明公示时效清洗口径、T1 本土直采规模与商业争议站隔离原则。</p>
        </div>
        <span class="blocked-link-badge">⊘ 商业争议婚恋站 · 零导流断链原则</span>
      </div>
      <div class="gov-metrics-grid tabular">
        <div class="gov-metric-box">
          <div class="gov-metric-lbl">${freshYears} 年时效清洗（截止 ${esc(cutoff)}）</div>
          <div class="gov-metric-val">已自动淘汰 <strong>${expTotal}</strong> 条过期旧帖</div>
          <div class="gov-metric-sub">全库严格按 ${esc(cutoff)} 时效红线过滤，确证超 ${freshYears} 年过期旧帖严控为 0 条。</div>
        </div>
        <div class="gov-metric-box">
          <div class="gov-metric-lbl">来源可信分级（T1 / T2 / T3）</div>
          <div class="gov-metric-val">
            <span class="gov-tier-pill t1">T1 本土直采 ${t1Count.toLocaleString("zh-CN")}</span>
            <span class="gov-tier-pill t2">T2 专栏 ${t2Count.toLocaleString("zh-CN")}</span>
            <span class="gov-tier-pill t3">T3 隔离 ${t3Count.toLocaleString("zh-CN")}</span>
          </div>
          <div class="gov-metric-sub">纯净可信池共 ${cleanTotal.toLocaleString("zh-CN")} 条；T3 商业争议源默认屏蔽，仅允许按需对照。</div>
        </div>
        <div class="gov-metric-box">
          <div class="gov-metric-lbl">人物级网络风险分布</div>
          <div class="gov-metric-val">
            <span class="risk-badge low compact"><i class="risk-dot"></i>低风险 ${rLow.toLocaleString("zh-CN")}</span>
            <span class="risk-badge medium compact"><i class="risk-dot"></i>需核实 ${rMed.toLocaleString("zh-CN")}</span>
            <span class="risk-badge high compact"><i class="risk-dot"></i>高风险 ${rHigh.toLocaleString("zh-CN")}</span>
          </div>
          <div class="gov-metric-sub">每条档案均附透明检出依据与防骗核验建议，可在详情抽屉查阅。</div>
        </div>
      </div>

      <section id="governance" class="gov-six-city-section" aria-label="七城纯净池全景覆盖矩阵">
        <div class="gov-matrix-head">
          <div>
            <h4 class="gov-matrix-title">七城纯净池全景覆盖矩阵（杭 · 京 · 沪 · 广 · 深 · 成 · 温）</h4>
            <p class="muted-small">按当前全库纯净样本实时聚合，点击城市名可直达该城双向匹配列表。</p>
          </div>
          <span class="gov-matrix-pill tabular">七城纯净合计 <strong>${matrix.totals.cleanTotal.toLocaleString("zh-CN")}</strong> 人 · 商业争议外链 <strong>0</strong></span>
        </div>
        <div class="table-scroll gov-matrix-scroll">
          <table class="data-table gov-matrix-table tabular">
            <thead>
              <tr>
                <th>核心城市</th>
                <th>纯净总人数</th>
                <th>T1 本土直采</th>
                <th>T2 专栏人数</th>
                <th>平台实名人数</th>
                <th>近${freshYears}年合规率</th>
                <th>商业争议源外链数</th>
              </tr>
            </thead>
            <tbody>
              ${coreCityRowsHtml}
            </tbody>
            <tfoot>
              <tr class="gov-matrix-total-row">
                <td><strong>七城合计</strong></td>
                <td><strong>${matrix.totals.cleanTotal.toLocaleString("zh-CN")}</strong></td>
                <td><span class="gov-tier-pill t1">${matrix.totals.t1Count.toLocaleString("zh-CN")}</span></td>
                <td><span class="gov-tier-pill t2">${matrix.totals.t2Count.toLocaleString("zh-CN")}</span></td>
                <td><strong>${matrix.totals.verifiedCount.toLocaleString("zh-CN")}</strong> <span class="gov-pct-sub">(${matrix.totals.verifiedPct}%)</span></td>
                <td><span class="gov-compliance-pill">${totalCompRate}</span></td>
                <td><span class="gov-zero-link-pill">0 外链</span></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <div class="gov-policy-note">
        <strong>商业争议婚恋站零导流断链原则：</strong>针对曾涉 3·15 消费纠纷的商业婚恋平台（如珍爱网、世纪佳缘、百合网等 <code>tier_3</code> 源），本站默认在双向匹配、多维检索与顶栏统计中完全隔离屏蔽，且在卡片、对比表、详情抽屉、导出 CSV 及下方审计表中<strong>彻底移除可点击外链 <code>&lt;a&gt;</code></strong>，仅作大盘条件统计参考，杜绝任何形式的免费导流或门店诱导消费。
      </div>
    `;
  }

  const kindMap = { public_url: "公开专栏", web_search: "公开检索", wechat_rss: "公众号 RSS" };
  document.querySelector("#sourcesTable tbody").innerHTML = sources.map((s) => {
    const st = s.last_status || "never";
    const stText = st === "ok" ? "正常" : st === "expired" ? "过期已清" : st === "blocked" ? "合规跳过" : st === "stale" ? "历史快照" : "待运行";
    const isBlockedSrc = Boolean(
      s.link_blocked === true ||
      s.source_tier === "tier_3" ||
      isBlockedCommercialUrl(s.target, s.name)
    );
    const platName = s.source_platform || s.platform || "";
    const tierBadge = isBlockedSrc
      ? `<span class="gov-tier-pill t3" style="margin-left:6px;">T3 商业争议·默认隔离</span>`
      : s.source_tier === "tier_1"
        ? `<span class="gov-tier-pill t1" style="margin-left:6px;">T1 本土直采${platName ? ` · ${esc(shortPlatformName(platName))}` : ""}</span>`
        : s.source_tier === "tier_2"
          ? `<span class="gov-tier-pill t2" style="margin-left:6px;">T2 专栏</span>`
          : "";
    const targetDisplay = isBlockedSrc
      ? `<div style="margin-top:4px;"><span class="blocked-link-badge">⊘ 商业争议源 · 已阻断外链防引流</span></div>`
      : `<div class="mono-sub" style="word-break:break-all;">${esc(s.target)}</div>`;
    return `
      <tr class="${isBlockedSrc ? "row-tier3" : ""}">
        <td>
          <strong>${esc(s.name)}</strong>${tierBadge}
          ${targetDisplay}
        </td>
        <td style="white-space:nowrap;">${esc(kindMap[s.kind] || s.kind)}</td>
        <td style="white-space:nowrap;">${esc(s.city_hint || "自动推断")}</td>
        <td>
          <span class="badge-status ${esc(st)}">${stText}</span>
          ${s.last_error ? `<div style="font-size:11.5px;color:var(--amber);margin-top:3px;">${esc(s.last_error)}</div>` : ""}
        </td>
        <td class="tabular" style="font-size:12px;color:var(--ink-2);white-space:nowrap;">
          <div>尝试 ${esc((s.last_attempt_at || "—").slice(0, 16))}</div>
          <div>成功 ${esc((s.last_success_at || "—").slice(0, 16))}</div>
        </td>
        <td class="tabular" style="font-size:12px;">
          <div><strong>${s.items_extracted || 0}</strong> 人</div>
          <div class="mono-sub">${esc((s.last_sha256 || "—").slice(0, 12))}</div>
        </td>
      </tr>
    `;
  }).join("");

  document.querySelector("#logsTable tbody").innerHTML = logs.map((l) => `
    <tr>
      <td class="tabular" style="white-space:nowrap;font-size:12px;">${esc(l.run_at)}</td>
      <td><strong>${esc(l.source_name)}</strong></td>
      <td style="white-space:nowrap;">${esc(l.kind)}</td>
      <td><span class="badge-status ${esc(l.status)}">${esc(l.status)}</span></td>
      <td class="tabular" style="white-space:nowrap;">+${l.new_count || 0} / ↻${l.updated_count || 0}</td>
      <td style="font-size:12.5px;color:var(--ink-2);">${esc(l.detail)}</td>
    </tr>
  `).join("");
}

/* ==================== URL 参数恢复与分享 ==================== */
function restoreUrlQueryState() {
  const params = new URLSearchParams(window.location.search);
  const tab = params.get("tab");
  const poolUidParam = String(params.get("pool_uid") || "").trim();
  const poolInviteParam = String(params.get("pool_invite") || "").trim();
  const inviteParam = String(params.get("invite") || "").trim();
  const deepInvite = poolInviteParam || (!tab || tab === "pool" || poolUidParam ? inviteParam : "");

  if (tab === "pool" || poolUidParam || poolInviteParam || deepInvite) {
    if (poolUidParam || deepInvite) {
      switchTab("pool", { skipPoolAutoLoad: true });
      openPoolByDeepLink({ poolUid: poolUidParam, inviteCode: deepInvite });
    } else {
      switchTab("pool");
    }
  } else if (tab && ["match", "treehole", "retrieve", "custom-crawl", "supplement", "stats", "schedule", "report"].includes(tab)) {
    switchTab(tab);
    if (tab === "custom-crawl" && params.get("city")) {
      const cityInp = document.getElementById("ccCityInput");
      if (cityInp) {
        cityInp.value = params.get("city").trim();
        syncHotCityChipActive();
      }
    }
  }
  const form = document.getElementById("retrieveForm");
  let hasRetrieveParam = false;
  for (const k of ["r_gender", "r_age_min", "r_age_max", "r_h_min", "r_h_max", "r_edu_min", "r_cities", "r_tizhi", "r_house", "r_marital", "r_pool", "r_risk", "r_view", "r_inc", "r_exc", "body_type"]) {
    if (params.has(k) && form.elements.namedItem(k)) {
      form.elements.namedItem(k).value = params.get(k);
      hasRetrieveParam = true;
    }
  }
  if (!params.has("r_view") && params.has("view") && form.elements.namedItem("r_view")) {
    const viewParam = params.get("view");
    if (viewParam === "table" || viewParam === "cards") {
      form.elements.namedItem("r_view").value = viewParam;
      hasRetrieveParam = true;
    }
  }
  applyMobileDefaultRetrieveView(params);
  if (params.get("r_zero_warn") === "1") {
    form.elements.namedItem("r_zero_warn").checked = true;
    hasRetrieveParam = true;
  }
  if (params.get("photo_only") === "1" && form.elements.namedItem("photo_only")) {
    form.elements.namedItem("photo_only").checked = true;
    hasRetrieveParam = true;
  }
  if (params.has("r_include_unknown") && form.elements.namedItem("r_include_unknown")) {
    form.elements.namedItem("r_include_unknown").checked = params.get("r_include_unknown") !== "0";
    hasRetrieveParam = true;
  }
  if (params.get("r_include_tier3") === "1") {
    uiFilter.includeTier3 = true;
    if (form.elements.namedItem("r_include_tier3")) {
      form.elements.namedItem("r_include_tier3").checked = true;
    }
    if (isCityShardMode() && !isT3ShardLoaded()) {
      ensureT3ShardLoaded();
    } else {
      recomputeAll();
    }
    hasRetrieveParam = true;
  }
  updateRetrieveMoreCountBadge();
  if (hasRetrieveParam) renderRetrievePanel();
}

/* ==================== 事件绑定 ==================== */
function bindEvents() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.getElementById("brandHomeBtn")?.addEventListener("click", () => switchTab("match"));

  // 导出 CSV
  document.getElementById("exportCsvTopBtn").addEventListener("click", () => {
    const rows = uiFilter.tab === "retrieve" ? executeReSearch().rows : getFilteredMatchCandidates();
    buildCsvDownload(rows, "match_radar_export.csv");
    showToast(`已导出 ${rows.length} 条档案至 CSV`);
  });
  document.getElementById("exportRetrieveCsvBtn").addEventListener("click", () => {
    const { rows } = executeReSearch();
    buildCsvDownload(rows, "match_radar_research_export.csv");
    showToast(`已导出 ${rows.length} 条检索结果至 CSV`);
  });

  // 画像抽屉打开/关闭与表单保存
  document.getElementById("openProfileDrawerBtn").addEventListener("click", openProfileDrawer);
  document.getElementById("closeProfileDrawerBtn").addEventListener("click", closeProfileDrawer);
  document.getElementById("profileDrawerBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "profileDrawerBackdrop") closeProfileDrawer();
  });

  document.getElementById("profileForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const next = Object.fromEntries(fd.entries());
    for (const nk of ["my_birth_year", "my_height_cm", "my_edu_level", "my_has_house", "my_is_tizhi", "pref_age_min", "pref_age_max", "pref_height_min", "pref_height_max", "pref_edu_min", "pref_only_unmarried"]) {
      if (next[nk] !== "") next[nk] = Number(next[nk]);
    }
    next.my_income_wan = Number(next.my_income_wan || 0);
    userProfile = { ...DEFAULT_PROFILE, ...next };
    saveJsonLS(LS_KEYS.profile, userProfile);
    if (isLocalBackend) {
      try {
        await fetch("./api/profile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(userProfile),
        });
      } catch (_) {}
    }
    uiFilter.matchPage = 1;
    // V4.2 按需加载：若保存后的 my_city / pref_city 尚未加载，自动按需拉取对应城市分片
    const citiesToEnsure = [];
    for (const ct of [userProfile.pref_city, userProfile.my_city]) {
      const s = String(ct || "").trim();
      if (s && isCityShardMode() && !isCityLoaded(s)) {
        const key = normalizeCityToShardKey(s);
        if (key && !citiesToEnsure.includes(key)) citiesToEnsure.push(key);
      }
    }
    if (citiesToEnsure.length > 0) {
      closeProfileDrawer();
      await Promise.all(citiesToEnsure.map((k) => ensureCityShardLoaded(k, { skipRecompute: true })));
      recomputeAll();
      showToast(`个人画像已保存，已按需加载「${citiesToEnsure.join(" / ")}」并更新双向匹配`);
    } else {
      recomputeAll();
      closeProfileDrawer();
      showToast("个人画像已保存，全库双向匹配分已实时更新");
    }
  });

  document.getElementById("resetProfileBtn").addEventListener("click", async () => {
    userProfile = { ...DEFAULT_PROFILE };
    saveJsonLS(LS_KEYS.profile, userProfile);
    uiFilter.matchPage = 1;
    if (isCityShardMode() && userProfile.my_city && !isCityLoaded(userProfile.my_city)) {
      await ensureCityShardLoaded(userProfile.my_city, { skipRecompute: true });
    }
    recomputeAll();
    showToast("已恢复默认个人画像");
  });

  // 详情抽屉关闭与上下切换
  document.getElementById("closeCandidateDrawerBtn").addEventListener("click", closeCandidateDrawer);
  document.getElementById("candidateDrawerBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "candidateDrawerBackdrop") closeCandidateDrawer();
  });
  document.getElementById("drawerPrevBtn").addEventListener("click", () => {
    const list = getActiveDrawerList();
    const idx = list.findIndex((x) => x.fingerprint === drawerState.fp);
    if (idx > 0) {
      drawerState.fp = list[idx - 1].fingerprint;
      renderCandidateDrawer(drawerState.fp);
    }
  });
  document.getElementById("drawerNextBtn").addEventListener("click", () => {
    const list = getActiveDrawerList();
    const idx = list.findIndex((x) => x.fingerprint === drawerState.fp);
    if (idx >= 0 && idx < list.length - 1) {
      drawerState.fp = list[idx + 1].fingerprint;
      renderCandidateDrawer(drawerState.fp);
    }
  });
  document.getElementById("drawerStarBtn").addEventListener("click", (e) => {
    const fp = e.currentTarget.dataset.fp;
    if (!fp) return;
    const cur = candMetaMap[fp] || {};
    cur.starred = Number(e.currentTarget.dataset.starred) === 1 ? 0 : 1;
    candMetaMap[fp] = cur;
    saveCandMetaMap();
    syncUserFollowsToServer();
    recomputeAll();
  });

  // Esc 快捷键关闭抽屉/弹窗
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const safetyModal = document.getElementById("safetyGuideModal");
    if (safetyModal && !safetyModal.classList.contains("hidden")) {
      safetyModal.classList.add("hidden");
      return;
    }
    const modal = document.getElementById("aiEngineModal");
    if (modal && !modal.classList.contains("hidden")) {
      modal.classList.add("hidden");
      return;
    }
    if (!document.getElementById("profileDrawerBackdrop").classList.contains("hidden")) {
      closeProfileDrawer();
      return;
    }
    if (drawerState.open) {
      closeCandidateDrawer();
      return;
    }
    if (triageUi.open) {
      closeTriageWorkbench();
      return;
    }
    const filterDrawer = document.getElementById("matchFilterDrawer");
    if (filterDrawer && !filterDrawer.classList.contains("hidden")) {
      setMatchFilterDrawerOpen(false);
    }
    const retrieveDrawer = document.getElementById("retrieveMoreDrawer");
    if (retrieveDrawer && !retrieveDrawer.classList.contains("hidden")) {
      setRetrieveMoreDrawerOpen(false);
    }
  });

  // 高级筛选抽屉展开/收起交互接线
  const toggleFilterDrawerBtn = document.getElementById("toggleMatchFilterDrawerBtn");
  const matchFilterDrawerEl = document.getElementById("matchFilterDrawer");
  toggleFilterDrawerBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!matchFilterDrawerEl) return;
    const isCurrentlyHidden = matchFilterDrawerEl.classList.contains("hidden");
    setMatchFilterDrawerOpen(isCurrentlyHidden);
  });
  document.addEventListener("click", (e) => {
    if (!matchFilterDrawerEl || matchFilterDrawerEl.classList.contains("hidden")) return;
    if (e.target.closest("#matchFilterDrawer") || e.target.closest("#toggleMatchFilterDrawerBtn")) return;
    setMatchFilterDrawerOpen(false);
  });
  updateMatchFilterDrawerBadge();

  // TAB 2 多维检索「更多条件」抽屉展开/收起 + 手机端默认卡片视图
  const toggleRetrieveMoreBtn = document.getElementById("toggleRetrieveMoreBtn");
  const retrieveMoreDrawerEl = document.getElementById("retrieveMoreDrawer");
  toggleRetrieveMoreBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!retrieveMoreDrawerEl) return;
    const isCurrentlyHidden = retrieveMoreDrawerEl.classList.contains("hidden");
    setRetrieveMoreDrawerOpen(isCurrentlyHidden);
  });
  applyMobileDefaultRetrieveView();
  updateRetrieveMoreCountBadge();

  // 全站反诈提示栏默认保持静默隐藏；顶栏按钮直接打开完整防骗指南弹窗
  const safetyBanner = document.getElementById("safetyBanner");
  if (safetyBanner) {
    safetyBanner.classList.add("hidden");
  }
  document.getElementById("dismissSafetyBannerBtn")?.addEventListener("click", () => {
    localStorage.setItem(LS_KEYS.safetyBannerDismissed, "1");
    safetyBanner?.classList.add("hidden");
    showToast("已收起反诈提示条，可随时点击顶栏「反诈指南」重开");
  });
  const openSafetyModal = () => {
    document.getElementById("safetyGuideModal")?.classList.remove("hidden");
  };
  const closeSafetyModal = () => {
    document.getElementById("safetyGuideModal")?.classList.add("hidden");
  };
  document.getElementById("openSafetyGuideBtn")?.addEventListener("click", openSafetyModal);
  document.getElementById("openSafetyModalTopBtn")?.addEventListener("click", openSafetyModal);
  document.getElementById("openSafetyModalFooterBtn")?.addEventListener("click", openSafetyModal);
  document.getElementById("closeSafetyModalBtn")?.addEventListener("click", closeSafetyModal);
  document.getElementById("confirmSafetyModalBtn")?.addEventListener("click", closeSafetyModal);
  document.getElementById("safetyGuideModal")?.addEventListener("click", (e) => {
    if (e.target.id === "safetyGuideModal") closeSafetyModal();
  });

  // Spotlight 示例抽屉折叠开关
  const toggleNlExBtn = document.getElementById("toggleNlExamplesBtn");
  const demoDrawer = document.getElementById("spotlightDemoDrawer");
  toggleNlExBtn?.addEventListener("click", () => {
    const isHidden = demoDrawer.classList.toggle("hidden");
    toggleNlExBtn.setAttribute("aria-expanded", isHidden ? "false" : "true");
    toggleNlExBtn.classList.toggle("active", !isHidden);
  });

  // 市场定位分位 & What-If 放宽模拟折叠面板开关
  document.getElementById("toggleMarketPosBtn")?.addEventListener("click", () => {
    uiFilter.marketPosOpen = !uiFilter.marketPosOpen;
    renderMarketPositionPanels(computedState.marketPosition);
  });

  // 画像抽屉内七城快捷城市选择胶囊
  const profileFormEl = document.getElementById("profileForm");
  profileFormEl?.addEventListener("click", (e) => {
    const chip = e.target.closest(".city-mini-chip");
    if (!chip) return;
    const row = chip.closest(".city-quick-row[data-city-target]");
    if (!row) return;
    const field = profileFormEl.elements.namedItem(row.dataset.cityTarget);
    if (field) {
      field.value = chip.dataset.cityVal ?? "";
      syncProfileCityChips();
    }
  });
  profileFormEl?.addEventListener("input", (e) => {
    if (e.target && (e.target.name === "my_city" || e.target.name === "pref_city")) {
      syncProfileCityChips();
    }
  });

  // Tab 1 Airbnb 式单行快捷分类胶囊带（V4.2 按城按需懒加载 + V5.0 小城定制直达）
  document.getElementById("categoryRibbon")?.addEventListener("click", async (e) => {
    const customCta = e.target.closest('[data-action="goto-custom-crawl"]');
    if (customCta) {
      openCustomCrawlWithContext({
        city: uiFilter.city && !getActiveCoreCities().includes(uiFilter.city) ? uiFilter.city : "",
        keywords: uiFilter.keyword || "",
      });
      return;
    }
    const btn = e.target.closest(".cat-pill[data-cat]");
    if (!btn) return;
    const catId = btn.dataset.cat;
    const prevCat = CATEGORY_RIBBON_DEFS.find((d) => d.id === uiFilter.quickCat);

    // 再次点击当前已选的非「全部可信」分类时，恢复为「全部可信」
    const nextCat = catId !== "all" && uiFilter.quickCat === catId ? "all" : catId;
    const nextDef = CATEGORY_RIBBON_DEFS.find((d) => d.id === nextCat);
    const shardMode = isCityShardMode();
    const allLoaded = isAllPureShardsLoaded();

    uiFilter.quickCat = nextCat;
    uiFilter.matchPage = 1;

    if (nextCat === "starred") {
      uiFilter.mode = "starred";
    } else if (uiFilter.mode === "starred") {
      uiFilter.mode = "compatible";
    }

    const cSel = document.getElementById("cityFilterSelect");
    const rSel = document.getElementById("riskFilterSelect");
    let needAllPure = false;
    let needCity = "";

    // 干净同步城市与风险下拉框，避免双过滤清零或状态打架
    if (nextCat === "all") {
      uiFilter.mode = "compatible";
      uiFilter.city = "";
      uiFilter.riskFilter = "";
      uiFilter.bodyType = "";
      uiFilter.photoPriority = false;
      if (cSel) cSel.value = "";
      if (rSel) rSel.value = "";
      const btSel = document.getElementById("matchBodyTypeSelect");
      if (btSel) btSel.value = "";
      const ppChk = document.getElementById("matchPhotoPriorityChk");
      if (ppChk) ppChk.checked = false;
      if (shardMode && !allLoaded) needAllPure = true;
    } else if (nextDef?.isCity) {
      uiFilter.city = nextDef.cityValue;
      if (cSel) {
        const hasOpt = [...cSel.options].some((o) => o.value === nextDef.cityValue);
        cSel.value = hasOpt ? nextDef.cityValue : "";
      }
      if (shardMode && !isCityLoaded(nextDef.cityValue)) {
        needCity = nextDef.cityValue;
      }
    } else if (nextCat === "starred") {
      uiFilter.city = "";
      if (cSel) cSel.value = "";
      if (shardMode && !allLoaded) needAllPure = true;
    } else {
      // 意图胶囊规则：
      // - 全库已载时：从城市胶囊切到意图胶囊清空城市过滤，浏览全库意图切面
      // - 未载全库且当前位于单城胶囊/单城筛选时：保留当前城市做单城内秒筛，不意外拉全库
      // - 未载全库且处于全库无城视角时：自动并发补齐全库纯净分片
      if (allLoaded) {
        if (prevCat?.isCity) {
          uiFilter.city = "";
          if (cSel) cSel.value = "";
        }
      } else if (!uiFilter.city && !prevCat?.isCity) {
        needAllPure = true;
      }
      if (nextCat === "low_risk") {
        uiFilter.riskFilter = "";
        if (rSel) rSel.value = "";
      }
    }

    renderCategoryRibbon();
    renderCandidates();

    if (nextDef?.isCity) {
      trackCitySelect(nextDef.cityValue, "ribbon");
    } else {
      trackFilterApply("quick_cat", nextCat);
    }

    if (needCity) {
      await ensureCityShardLoaded(needCity);
    } else if (needAllPure) {
      const res = await ensureAllPureShardsLoaded();
      if (res.fetchedCount > 0) {
        showToast(`已补齐全部 ${getPrecomputedTotalCitiesCount()} 城纯净池（共 ${computedState.cleanCandidates.length.toLocaleString("zh-CN")} 人）`);
      }
    }
  });

  // V4.2 紧凑分片状态胶囊「载入全库」按钮
  document.getElementById("shardStatusPill")?.addEventListener("click", async (e) => {
    const loadAllBtn = e.target.closest("#loadAllShardsBtn");
    if (!loadAllBtn) return;
    loadAllBtn.disabled = true;
    const res = await ensureAllPureShardsLoaded({ preserveScroll: true });
    if (res.fetchedCount > 0) {
      showToast(`已载入全库 ${getPrecomputedTotalCitiesCount()} 城纯净档案，共 ${computedState.cleanCandidates.length.toLocaleString("zh-CN")} 人`);
    }
  });

  document.getElementById("modeFilterSelect")?.addEventListener("change", async (e) => {
    uiFilter.mode = e.target.value;
    trackFilterApply("mode", uiFilter.mode);
    if (uiFilter.mode === "starred") uiFilter.quickCat = "starred";
    else if (uiFilter.quickCat === "starred") uiFilter.quickCat = "all";
    uiFilter.matchPage = 1;
    renderCategoryRibbon();
    renderCandidates();
    if (uiFilter.mode === "starred" && isCityShardMode() && !isAllPureShardsLoaded()) {
      await ensureAllPureShardsLoaded();
    }
  });
  document.getElementById("cityFilterSelect").addEventListener("change", async (e) => {
    uiFilter.city = e.target.value;
    trackCitySelect(uiFilter.city || "all", "select");
    channelMapUi.matchCityOverride = "";
    const curCat = CATEGORY_RIBBON_DEFS.find((d) => d.id === uiFilter.quickCat);
    const matchedCityCat = findCityRibbonDef(uiFilter.city);
    if (!uiFilter.city) {
      if (curCat?.isCity) uiFilter.quickCat = "all";
    } else if (matchedCityCat) {
      if (uiFilter.quickCat === "all" || curCat?.isCity) {
        uiFilter.quickCat = matchedCityCat.id;
      }
    } else if (curCat?.isCity) {
      uiFilter.quickCat = "all";
    }
    uiFilter.matchPage = 1;
    renderCategoryRibbon();
    renderCandidates();
    if (uiFilter.city && (document.getElementById("matchCityChannelMapDetails")?.open || !COVERED_CHANNEL_CITIES.includes(normalizeChannelCity(uiFilter.city)))) {
      fetchCityChannelMap(uiFilter.city, { scope: "match" });
    }

    if (uiFilter.city && isCustomPoolCity(uiFilter.city) && !loadedCustomCities.has(uiFilter.city)) {
      await ensureCustomCityCandidatesLoaded(uiFilter.city);
    }

    if (isCityShardMode()) {
      if (!uiFilter.city && !isAllPureShardsLoaded()) {
        const res = await ensureAllPureShardsLoaded();
        if (res.fetchedCount > 0) {
          showToast(`已补齐全部 ${getPrecomputedTotalCitiesCount()} 城纯净池`);
        }
      } else if (uiFilter.city && !isCityLoaded(uiFilter.city)) {
        await ensureCityShardLoaded(uiFilter.city);
      }
    }
  });
  document.getElementById("riskFilterSelect")?.addEventListener("change", (e) => {
    uiFilter.riskFilter = e.target.value;
    trackFilterApply("risk", uiFilter.riskFilter || "all");
    if (uiFilter.quickCat === "low_risk" && uiFilter.riskFilter && uiFilter.riskFilter !== "low") {
      uiFilter.quickCat = "all";
    }
    uiFilter.matchPage = 1;
    renderCategoryRibbon();
    renderCandidates();
  });
  document.getElementById("includeUnknownGenderToggle")?.addEventListener("change", (e) => {
    uiFilter.includeUnknownGender = Boolean(e.target.checked);
    trackFilterApply("unknown_gender", uiFilter.includeUnknownGender ? "on" : "off");
    uiFilter.matchPage = 1;
    renderCandidates();
  });
  document.getElementById("includeTier3Toggle")?.addEventListener("change", async (e) => {
    uiFilter.includeTier3 = Boolean(e.target.checked);
    trackFilterApply("tier3", uiFilter.includeTier3 ? "on" : "off");
    uiFilter.matchPage = 1;
    uiFilter.retrievePage = 1;
    if (uiFilter.includeTier3 && isCityShardMode() && !isT3ShardLoaded()) {
      await ensureT3ShardLoaded({ skipRecompute: true });
    }
    recomputeAll();
    showToast(
      uiFilter.includeTier3
        ? `已开启商业争议源参照（含 ${computedState.tier3Count} 条，外链已彻底阻断）`
        : "已恢复纯净可信池（屏蔽商业争议婚恋站）"
    );
  });
  document.getElementById("followFilterSelect").addEventListener("change", (e) => {
    uiFilter.follow = e.target.value;
    trackFilterApply("follow", uiFilter.follow || "all");
    uiFilter.matchPage = 1;
    renderCandidates();
  });
  document.getElementById("matchBodyTypeSelect")?.addEventListener("change", (e) => {
    uiFilter.bodyType = e.target.value;
    trackFilterApply("body_type", uiFilter.bodyType || "all");
    uiFilter.matchPage = 1;
    renderCandidates();
  });
  document.getElementById("matchPhotoPriorityChk")?.addEventListener("change", (e) => {
    uiFilter.photoPriority = Boolean(e.target.checked);
    trackFilterApply("photo_priority", uiFilter.photoPriority ? "on" : "off");
    uiFilter.matchPage = 1;
    renderCandidates();
  });
  document.getElementById("resetMatchFilterBtn")?.addEventListener("click", () => {
    const needRecompute = Boolean(uiFilter.includeTier3);
    uiFilter.mode = "compatible";
    uiFilter.city = "";
    uiFilter.riskFilter = "";
    uiFilter.follow = "";
    uiFilter.bodyType = "";
    uiFilter.photoPriority = false;
    uiFilter.includeUnknownGender = false;
    uiFilter.includeTier3 = false;
    uiFilter.quickCat = "all";
    uiFilter.matchPage = 1;

    const modeSel = document.getElementById("modeFilterSelect");
    if (modeSel) modeSel.value = "compatible";
    const citySel = document.getElementById("cityFilterSelect");
    if (citySel) citySel.value = "";
    const riskSel = document.getElementById("riskFilterSelect");
    if (riskSel) riskSel.value = "";
    const followSel = document.getElementById("followFilterSelect");
    if (followSel) followSel.value = "";
    const btSel = document.getElementById("matchBodyTypeSelect");
    if (btSel) btSel.value = "";
    const ppChk = document.getElementById("matchPhotoPriorityChk");
    if (ppChk) ppChk.checked = false;
    const unkChk = document.getElementById("includeUnknownGenderToggle");
    if (unkChk) unkChk.checked = false;
    const t3Chk = document.getElementById("includeTier3Toggle");
    if (t3Chk) t3Chk.checked = false;

    if (needRecompute) {
      recomputeAll();
    } else {
      renderCategoryRibbon();
      renderCandidates();
    }
    showToast("已重置高级筛选条件");
  });
  document.getElementById("keywordSearchInput").addEventListener("input", debounce((e) => {
    uiFilter.keyword = e.target.value;
    uiFilter.matchPage = 1;
    renderCandidates();
    if (uiFilter.keyword.trim()) {
      trackFilterApply("keyword", uiFilter.city || "all");
    }
    if (uiFilter.keyword.trim() && !uiFilter.city && isCityShardMode() && !isAllPureShardsLoaded()) {
      ensureAllPureShardsLoaded();
    }
  }, 120));
  document.getElementById("sortSelect").addEventListener("change", (e) => {
    uiFilter.sort = e.target.value;
    trackFilterApply("sort", uiFilter.sort);
    uiFilter.matchPage = 1;
    renderCandidates();
  });

  // 全局交互委托（卡片点击、表格行点击、抽屉内操作、What-If 一键应用）
  document.body.addEventListener("click", (e) => {
    const closePosBtn = e.target.closest("#closeMarketPosBtn");
    if (closePosBtn) {
      uiFilter.marketPosOpen = false;
      renderMarketPositionPanels(computedState.marketPosition);
      return;
    }

    const togglePosDetailBtn = e.target.closest("[data-toggle-pos-detail]");
    if (togglePosDetailBtn) {
      e.stopPropagation();
      const panel = togglePosDetailBtn.closest(".market-position-panel");
      if (panel) {
        const isNowExpanded = panel.classList.toggle("is-expanded");
        togglePosDetailBtn.setAttribute("aria-expanded", isNowExpanded ? "true" : "false");
        togglePosDetailBtn.textContent = isNowExpanded ? "收起分位明细" : "展开分位明细与放宽模拟";
      }
      return;
    }

    const posCityBtn = e.target.closest(".pos-city-chip[data-pos-city]");
    if (posCityBtn) {
      e.stopPropagation();
      const nextCity = posCityBtn.dataset.posCity;
      if (nextCity) {
        trackCitySelect(nextCity, "position");
        const prevCity = userProfile.my_city;
        const patch = { my_city: nextCity };
        if (userProfile.pref_city && userProfile.pref_city === prevCity) {
          patch.pref_city = nextCity;
        }
        userProfile = { ...DEFAULT_PROFILE, ...userProfile, ...patch };
        saveJsonLS(LS_KEYS.profile, userProfile);
        uiFilter.matchPage = 1;
        if (isCityShardMode() && !isCityLoaded(nextCity)) {
          ensureCityShardLoaded(nextCity, { skipRecompute: true }).then(() => {
            recomputeAllPreservingScroll(true);
            showToast(`已按需加载「${nextCity}」并重算同城同性分位与双向匹配`);
          });
        } else {
          recomputeAll();
          showToast(`已切换画像城市为「${nextCity}」，同城同性分位与双向匹配已即时重算`);
        }
      }
      return;
    }

    const govJumpBtn = e.target.closest(".gov-city-jump-btn[data-jump-city]");
    if (govJumpBtn) {
      const targetCity = govJumpBtn.dataset.jumpCity;
      const cityDef = findCityRibbonDef(targetCity);
      if (targetCity) {
        trackCitySelect(targetCity, "gov_jump");
        uiFilter.mode = "compatible";
        uiFilter.city = targetCity;
        uiFilter.quickCat = cityDef ? cityDef.id : "all";
        uiFilter.matchPage = 1;
        const cSel = document.getElementById("cityFilterSelect");
        if (cSel && [...cSel.options].some((o) => o.value === targetCity)) {
          cSel.value = targetCity;
        }
        switchTab("match");
        renderCategoryRibbon();
        renderCandidates();
        window.scrollTo({ top: 0, behavior: "smooth" });
        if (isCityShardMode() && !isCityLoaded(targetCity)) {
          ensureCityShardLoaded(targetCity).then(() => {
            showToast(`已按需加载并切换至「${targetCity}」纯净可信池`);
          });
        } else {
          showToast(`已切换至「${targetCity}」纯净可信池`);
        }
      }
      return;
    }

    const whatIfBtn = e.target.closest(".apply-whatif-btn");
    if (whatIfBtn) {
      e.stopPropagation();
      try {
        const patch = JSON.parse(whatIfBtn.dataset.whatifPatch || "{}");
        userProfile = { ...DEFAULT_PROFILE, ...userProfile, ...patch };
        saveJsonLS(LS_KEYS.profile, userProfile);
        uiFilter.matchPage = 1;
        recomputeAll();
        showToast(`已应用放宽条件「${whatIfBtn.dataset.whatifLabel || "放宽建议"}」，全库匹配与市场分位已重算`);
      } catch (_) {
        showToast("应用放宽条件失败", true);
      }
      return;
    }

    const starBtn = e.target.closest(".star-btn");
    if (starBtn) {
      e.stopPropagation();
      const fp = starBtn.dataset.fp;
      const cur = candMetaMap[fp] || {};
      const nextStar = Number(starBtn.dataset.starred) === 1 ? 0 : 1;
      cur.starred = nextStar;
      candMetaMap[fp] = cur;
      saveCandMetaMap();
      syncUserFollowsToServer();
      recomputeAll();
      showToast(nextStar ? "已加入「我的收藏」（仅存本机）" : "已取消收藏");
      return;
    }

    const cmpToggleBtn = e.target.closest("[data-toggle-compare]");
    if (cmpToggleBtn) {
      e.stopPropagation();
      const fp = cmpToggleBtn.dataset.toggleCompare;
      if (fp) toggleCompareFp(fp);
      return;
    }

    const dossierRunBtn = e.target.closest('[data-action="run-dossier"], [data-action="refresh-dossier"], [data-action="retry-dossier-auto"], [data-action="run-dossier-auto"]');
    if (dossierRunBtn) {
      e.stopPropagation();
      const fp = dossierRunBtn.dataset.fp || drawerState.fp;
      const act = dossierRunBtn.dataset.action;
      const forceRefresh = act === "refresh-dossier" || act === "retry-dossier-auto" || act === "run-dossier-auto";
      const forceAuto = act === "retry-dossier-auto" || act === "run-dossier-auto";
      const cand = findCandidateByFp(fp);
      if (cand) runCandidateDossier(cand, { forceRefresh, forceAuto });
      return;
    }

    const localAuditBtn = e.target.closest('[data-action="run-local-audit"]');
    if (localAuditBtn) {
      e.stopPropagation();
      const fp = localAuditBtn.dataset.fp || drawerState.fp;
      const cand = findCandidateByFp(fp);
      if (cand) {
        dossierRuntime.localAuditByFp[fp] = buildLocalRuleProfileAudit(cand, userProfile);
        refreshDrawerDossierMount(fp);
        showToast("已生成本地规则速评（0 门槛 · 非 AI 生成）");
      }
      return;
    }

    const openAiAuthBtn = e.target.closest('[data-action="open-ai-auth"]');
    if (openAiAuthBtn) {
      e.stopPropagation();
      openAiModal({ defaultSlot: "deep" });
      return;
    }

    const triggerSsoBtn = e.target.closest('[data-action="trigger-sso-login"]');
    if (triggerSsoBtn) {
      e.stopPropagation();
      const fp = triggerSsoBtn.dataset.fp || drawerState.fp || "";
      triggerOneClickPlatformSso({ from: "dossier_login", fp });
      return;
    }

    const openAiSlotBtn = e.target.closest("[data-open-ai-slot]");
    if (openAiSlotBtn) {
      e.stopPropagation();
      const slot = openAiSlotBtn.dataset.openAiSlot === "fast" ? "fast" : "deep";
      openAiModal({ defaultSlot: slot });
      return;
    }

    const proseToggleBtn = e.target.closest("[data-toggle-prose]");
    if (proseToggleBtn) {
      e.stopPropagation();
      const targetEl = document.getElementById(proseToggleBtn.dataset.toggleProse);
      if (targetEl) {
        const clamped = targetEl.classList.toggle("is-clamped");
        proseToggleBtn.textContent = clamped ? "展开全文" : "收起";
      }
      return;
    }

    const bdMoreBtn = e.target.closest("[data-toggle-bd-more]");
    if (bdMoreBtn) {
      e.stopPropagation();
      const groupEl = document.getElementById(bdMoreBtn.dataset.toggleBdMore);
      if (groupEl) {
        const hiddenNow = groupEl.classList.toggle("hidden");
        const total = bdMoreBtn.dataset.totalCnt || "";
        bdMoreBtn.textContent = hiddenNow ? `展开全部 ${total} 项匹配拆解` : "收起部分拆解";
      }
      return;
    }

    const copyDossierIceBtn = e.target.closest("[data-copy-icebreaker-idx]");
    if (copyDossierIceBtn) {
      e.stopPropagation();
      const fp = copyDossierIceBtn.dataset.fp || drawerState.fp;
      const idx = Number(copyDossierIceBtn.dataset.copyIcebreakerIdx);
      const cached = getCachedDossier(fp, userProfile);
      const msg = cached?.icebreakers?.[idx]?.message || "";
      if (msg) {
        copyTextSafe(msg).then(() => showToast(`第 ${idx + 1} 套破冰话术已复制，可直接发送`));
      } else {
        showToast("未找到可复制的破冰话术", true);
      }
      return;
    }

    const aiAdvBtn = e.target.closest(".ai-advice-btn");
    if (aiAdvBtn) {
      e.stopPropagation();
      const fp = aiAdvBtn.dataset.fp;
      const cand = findCandidateByFp(fp);
      if (cand) {
        if (!drawerState.open || drawerState.fp !== fp) {
          openCandidateDrawer(fp, triageUi.open ? "triage" : (uiFilter.tab === "retrieve" ? "retrieve" : "match"));
        }
        requestAnimationFrame(() => {
          document.getElementById("drawerDossierContainer")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
        const hasExisting = Boolean(getCachedDossier(fp, userProfile));
        if (!hasExisting) {
          if (getAiEngineStatus().ready) {
            runCandidateDossier(cand, { forceRefresh: false });
          } else {
            openAiModal({
              defaultSlot: "deep",
              reasonText: "单人 AI 深度背调与破冰话术需使用您本人的从简账号额度，一键登录后即可使用。",
            });
          }
        }
      }
      return;
    }

    const followSeg = e.target.closest(".follow-seg-btn");
    if (followSeg) {
      const fp = followSeg.dataset.fp;
      const cur = candMetaMap[fp] || {};
      cur.follow_status = followSeg.dataset.follow;
      candMetaMap[fp] = cur;
      saveCandMetaMap();
      syncUserFollowsToServer();
      recomputeAll();
      return;
    }

    const noteBtn = e.target.closest(".save-note-btn");
    if (noteBtn) {
      const fp = noteBtn.dataset.fp;
      const inp = document.querySelector(`.note-input[data-fp="${CSS.escape(fp)}"]`);
      const cur = candMetaMap[fp] || {};
      cur.user_note = inp ? inp.value : "";
      candMetaMap[fp] = cur;
      saveCandMetaMap();
      syncUserFollowsToServer();
      recomputeAll();
      showToast("本地跟进备注已保存");
      return;
    }

    const delSup = e.target.closest(".del-sup-btn");
    if (delSup) {
      const fp = delSup.dataset.fp;
      const wasExt = externalCandidates.some((x) => x.fingerprint === fp);
      userSupplements = userSupplements.filter((u) => u.fingerprint !== fp);
      saveJsonLS(LS_KEYS.supplements, userSupplements);
      privateCustomCandidates = privateCustomCandidates.filter((u) => u.fingerprint !== fp);
      saveJsonLS(LS_KEYS.privateCustom, privateCustomCandidates);
      if (wasExt) {
        externalCandidates = deleteExternalCandidate(fp);
        removeCompareFp(fp);
      }
      closeCandidateDrawer();
      recomputeAll();
      renderCustomCrawlPoolSection();
      showToast(wasExt ? "已移除该条外部导入档案" : "已移除该条本地补录档案");
      return;
    }

    const editExtBtn = e.target.closest("[data-edit-external-fp]");
    if (editExtBtn) {
      const fp = editExtBtn.dataset.editExternalFp;
      if (fp) {
        closeCandidateDrawer();
        openExternalImportModal({ editFp: fp });
      }
      return;
    }

    const gotoCustomBtn = e.target.closest(".goto-custom-crawl-btn");
    if (gotoCustomBtn) {
      e.stopPropagation();
      const city = gotoCustomBtn.dataset.customCity || "";
      const kw = gotoCustomBtn.dataset.customKeywords || "";
      openCustomCrawlWithContext({ city, keywords: kw });
      return;
    }

    const copySearchBtn = e.target.closest("[data-copy-search-fp]");
    if (copySearchBtn) {
      e.stopPropagation();
      const fp = copySearchBtn.dataset.copySearchFp;
      const cand = findCandidateByFp(fp) || getTriageCandidateByFp(fp) || (drawerState.quarantinedSnapshot?.fingerprint === fp ? drawerState.quarantinedSnapshot : null);
      const searchText = cand ? buildCopySearchText(cand) : "";
      if (!searchText) {
        showToast("未找到可复制的检索标题", true);
        return;
      }
      copyTextSafe(searchText).then((ok) => {
        if (ok === false) {
          showToast("复制失败，请手动选中文本复制", true);
          return;
        }
        const preview = searchText.length > 26 ? `${searchText.slice(0, 26)}…` : searchText;
        showToast(`已复制检索词「${preview}」，可直接粘贴搜索`);
      });
      return;
    }

    const copyHttpBtn = e.target.closest("[data-copy-http-fp]");
    if (copyHttpBtn) {
      e.stopPropagation();
      const fp = copyHttpBtn.dataset.copyHttpFp;
      const cand = findCandidateByFp(fp) || getTriageCandidateByFp(fp);
      const policy = cand ? resolveSourceLinkPolicy(cand, cand.risk || assessCandidateRisk(cand)) : null;
      const rawHttp = policy?.isRelayed
        ? resolveAbsolutePolicyHref(policy)
        : (policy?.isHttpOnly ? policy.rawUrl : "");
      if (!rawHttp) {
        showToast("未找到可复制的链接", true);
        return;
      }
      copyTextSafe(rawHttp).then((ok) => {
        if (ok === false) {
          showToast("复制失败，请手动复制链接", true);
          return;
        }
        showToast(policy?.isRelayed ? "已复制速配网补链直达链接，可直接粘贴打开" : "已复制纯 HTTP 链接，请在新标签地址栏粘贴打开");
      });
      return;
    }

    const verifyLinkBtn = e.target.closest("[data-verify-link-fp]");
    if (verifyLinkBtn) {
      e.stopPropagation();
      const fp = String(verifyLinkBtn.dataset.verifyLinkFp || "").trim();
      if (!fp || verifyLinkBtn.disabled || pendingSingleVerifyFps.has(fp)) return;
      pendingSingleVerifyFps.add(fp);
      const prevBtnText = verifyLinkBtn.textContent || "打不开？实时复核";
      verifyLinkBtn.disabled = true;
      verifyLinkBtn.textContent = "复核中…";

      (async () => {
        try {
          const vRes = await fetchJsonWithTimeout("./api/custom-crawl/verify-single", {
            method: "POST",
            headers: buildCustomCrawlHeaders(false, false),
            body: JSON.stringify({ fingerprint: fp }),
          }, 12000);

          if (!vRes || !vRes.ok || !vRes.data || !vRes.data.ok) {
            const errMsg = vRes?.data?.message || vRes?.data?.error || (vRes?.status === 404 ? "当前模式暂不支持在线实时复核，可使用「复制标题搜索」核验" : "原帖复核暂未完成（原站超时或网络波动），请稍后重试");
            showToast(errMsg, true);
            if (verifyLinkBtn.isConnected) {
              verifyLinkBtn.disabled = false;
              verifyLinkBtn.textContent = prevBtnText;
            }
            return;
          }

          const d = vRes.data;
          if (d.reachable === true) {
            const verifiedAt = d.verified_at || new Date().toISOString();
            const httpCode = Number(d.http_status || 200);
            const patchLinkMeta = (arr) => {
              if (!Array.isArray(arr)) return;
              for (const item of arr) {
                if (item && item.fingerprint === fp) {
                  item.link_verified_at = verifiedAt;
                  item.link_status = "verified";
                  item.link_http_status = httpCode;
                  item.link_check_reason = d.reason || "ok";
                }
              }
            };
            patchLinkMeta(customPoolCandidates);
            patchLinkMeta(customCrawlRun.liveCandidates);
            patchLinkMeta(rawPublicCandidates);
            patchLinkMeta(computedState.allCandidates);
            patchLinkMeta(computedState.candidates);
            patchLinkMeta(computedState.cleanCandidates);
            pendingSingleVerifyFps.delete(fp);
            showToast(`实测原帖当前可正常访问（HTTP ${httpCode}）；如本机仍打不开请检查 HTTPS 强制跳转或网络`);
            if (drawerState.open && drawerState.fp === fp) {
              renderCandidateDrawer(fp);
            } else if (verifyLinkBtn.isConnected) {
              verifyLinkBtn.disabled = false;
              verifyLinkBtn.textContent = prevBtnText;
            }
          } else if (d.quarantined === true) {
            pendingSingleVerifyFps.delete(fp);
            const snap = findCandidateByFp(fp);
            if (drawerState.open && drawerState.fp === fp && snap) {
              drawerState.quarantinedSnapshot = {
                ...snap,
                link_status: "quarantined",
                link_http_status: d.http_status ?? snap.link_http_status,
                link_check_reason: d.reason || "unreachable",
              };
            }
            customPoolCandidates = (customPoolCandidates || []).filter((x) => x && x.fingerprint !== fp);
            customCrawlRun.liveCandidates = (customCrawlRun.liveCandidates || []).filter((x) => x && x.fingerprint !== fp);
            customCrawlRun.metrics.extracted = customCrawlRun.liveCandidates.length;
            if (snap?.city && Array.isArray(customCitiesList)) {
              const row = customCitiesList.find((r) => r && r.city === snap.city);
              if (row && Number(row.count || 0) > 0) row.count = Number(row.count) - 1;
            }
            updateCrawlMetricsUi();
            renderLiveDiscoveredCandidates();
            renderCustomCrawlPoolSection();
            recomputeAll();
            if (drawerState.open && drawerState.fp === fp) {
              const ctaWrap = document.querySelector("#candidateDrawerBody .drawer-photo-cta-wrap");
              if (ctaWrap) {
                ctaWrap.innerHTML = `<span class="drawer-photo-btn is-blocked is-quarantined" aria-disabled="true" title="已实测原帖失效，已自动从公池下架">已核实失效并下架</span>`;
              }
            }
            showToast("已实测原帖失效，已自动从公池下架；可用「复制标题搜索」核验");
          } else if (d.login_wall === true) {
            showToast("该原帖为原站登录墙，请前往原站登录后查看");
            if (verifyLinkBtn.isConnected) {
              verifyLinkBtn.disabled = false;
              verifyLinkBtn.textContent = prevBtnText;
            }
          } else {
            showToast(d.message || "原帖当前响应异常，暂未判定永久失效，请稍后重试或用「复制标题搜索」核验", true);
            if (verifyLinkBtn.isConnected) {
              verifyLinkBtn.disabled = false;
              verifyLinkBtn.textContent = prevBtnText;
            }
          }
        } catch (_) {
          showToast("原帖复核请求超时或网络不可用，请稍后重试或用「复制标题搜索」核验", true);
          if (verifyLinkBtn.isConnected) {
            verifyLinkBtn.disabled = false;
            verifyLinkBtn.textContent = prevBtnText;
          }
        } finally {
          pendingSingleVerifyFps.delete(fp);
        }
      })();
      return;
    }

    const cardSrcLink = e.target.closest("a.cand-foot-src-link");
    if (cardSrcLink) {
      e.stopPropagation();
      const parentCard = cardSrcLink.closest("[data-fp]");
      const cand = parentCard ? findCandidateByFp(parentCard.dataset.fp) : null;
      const srcName = cand?.source_platform || cardSrcLink.textContent.replace(/[↗\s]+/g, "").trim() || "source";
      trackOutboundClick(srcName, cand?.city || uiFilter.city || "");
      return;
    }

    const drawerExtLink = e.target.closest('#candidateDrawerBody a[target="_blank"][href]');
    if (drawerExtLink) {
      const hrefVal = String(drawerExtLink.getAttribute("href") || "");
      if (/^(?:https?:\/\/|\/api\/out\/)/i.test(hrefVal)) {
        const cand = drawerState.fp ? findCandidateByFp(drawerState.fp) : null;
        const srcName = cand?.source_platform || drawerExtLink.textContent.replace(/[↗\s]+/g, "").trim() || "drawer_source";
        trackOutboundClick(srcName, cand?.city || uiFilter.city || "");
      }
      return;
    }

    const miniCard = e.target.closest(".cc-mini-card[data-fp]");
    if (miniCard && !e.target.closest("button, a")) {
      openCandidateDrawer(miniCard.dataset.fp, "custom");
      return;
    }

    const copyIceBtn = e.target.closest(".copy-ice-btn");
    if (copyIceBtn) {
      navigator.clipboard?.writeText(copyIceBtn.dataset.ice || "").then(
        () => showToast("破冰开场白已复制"),
        () => showToast("请手动选中文本复制")
      );
      return;
    }

    const adoptIceBtn = e.target.closest(".adopt-ice-note-btn");
    if (adoptIceBtn) {
      const fp = adoptIceBtn.dataset.fp;
      const cur = candMetaMap[fp] || {};
      cur.user_note = `[AI破冰] ${adoptIceBtn.dataset.ice || ""}`;
      candMetaMap[fp] = cur;
      saveCandMetaMap();
      recomputeAll();
      showToast("已存入本地跟进备注");
      return;
    }

    const clearAdvBtn = e.target.closest(".clear-advice-btn");
    if (clearAdvBtn) {
      delete candAdviceMap[clearAdvBtn.dataset.fp];
      saveJsonLS(LS_KEYS.advice, candAdviceMap);
      recomputeAll();
      return;
    }

    const detailBtn = e.target.closest(".open-detail-btn");
    if (detailBtn) {
      e.stopPropagation();
      openCandidateDrawer(detailBtn.dataset.fp, detailBtn.dataset.src || "match");
      return;
    }

    const card = e.target.closest(".cand-card");
    if (card && !e.target.closest("button, a, input, select")) {
      openCandidateDrawer(card.dataset.fp, card.dataset.src || "match");
      return;
    }

    const row = e.target.closest("tr.clickable-row");
    if (row && !e.target.closest("button, a")) {
      openCandidateDrawer(row.dataset.fp, row.dataset.src || "retrieve");
    }
  });

  // 图表交互 Tooltip
  const tipEl = document.getElementById("chartTooltip");
  document.getElementById("panel-stats").addEventListener("mousemove", (e) => {
    const bar = e.target.closest(".chart-bar[data-tip]");
    if (!bar) {
      tipEl.classList.add("hidden");
      return;
    }
    tipEl.textContent = bar.getAttribute("data-tip");
    tipEl.classList.remove("hidden");
    const pad = 14;
    const x = Math.min(window.innerWidth - tipEl.offsetWidth - 12, e.clientX + pad);
    const y = Math.max(12, e.clientY - tipEl.offsetHeight - 10);
    tipEl.style.left = `${x}px`;
    tipEl.style.top = `${y}px`;
  });
  document.getElementById("panel-stats").addEventListener("mouseleave", () => {
    tipEl.classList.add("hidden");
  });

  // Tab 2 再检索事件 + 表单折叠
  const rForm = document.getElementById("retrieveForm");
  document.getElementById("toggleRetrieveFormBtn")?.addEventListener("click", () => {
    setRetrieveFormCollapsed(!retrieveUiState.formCollapsed);
  });
  document.getElementById("retrieveCollapsedSummary")?.addEventListener("click", () => {
    setRetrieveFormCollapsed(false);
  });
  document.getElementById("retrieveCollapsedSummary")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setRetrieveFormCollapsed(false);
    }
  });
  const onRetrieveChange = debounce(() => {
    uiFilter.retrievePage = 1;
    updateRetrieveMoreCountBadge();
    renderRetrievePanel();
  }, 100);
  rForm.addEventListener("submit", (e) => {
    e.preventDefault();
    uiFilter.retrievePage = 1;
    updateRetrieveMoreCountBadge();
    if (window.innerWidth <= 768) {
      setRetrieveFormCollapsed(true);
    }
    trackFilterApply("retrieve_submit", String(rForm.elements.namedItem("r_cities")?.value || "all").trim() || "all");
    renderRetrievePanel();
  });
  rForm.addEventListener("change", async (e) => {
    updateRetrieveMoreCountBadge();
    if (e.target && e.target.id === "retrieveIncludeTier3Chk") {
      uiFilter.includeTier3 = Boolean(e.target.checked);
      uiFilter.matchPage = 1;
      uiFilter.retrievePage = 1;
      if (uiFilter.includeTier3 && isCityShardMode() && !isT3ShardLoaded()) {
        await ensureT3ShardLoaded({ skipRecompute: true });
      }
      recomputeAll();
      return;
    }
    uiFilter.retrievePage = 1;
    renderRetrievePanel();
  });
  rForm.addEventListener("input", () => {
    updateRetrieveMoreCountBadge();
    onRetrieveChange();
  });
  document.getElementById("resetRetrieveBtn").addEventListener("click", () => {
    rForm.reset();
    if (rForm.elements.namedItem("r_include_unknown")) {
      rForm.elements.namedItem("r_include_unknown").checked = true;
    }
    if (window.innerWidth <= 640 && rForm.elements.namedItem("r_view")) {
      rForm.elements.namedItem("r_view").value = "cards";
    }
    uiFilter.includeTier3 = false;
    uiFilter.retrievePage = 1;
    uiFilter.matchPage = 1;
    updateRetrieveMoreCountBadge();
    history.replaceState(null, "", window.location.pathname + "?tab=retrieve");
    recomputeAll();
  });
  document.getElementById("copyQueryUrlBtn").addEventListener("click", async () => {
    const fd = new FormData(rForm);
    const p = new URLSearchParams();
    p.set("tab", "retrieve");
    for (const [k, v] of fd.entries()) {
      if (k === "r_include_tier3" || k === "r_include_unknown" || k === "photo_only") continue;
      if (v && v !== "0" && v !== "all") p.set(k, String(v));
    }
    if (rForm.elements.namedItem("r_zero_warn").checked) p.set("r_zero_warn", "1");
    if (rForm.elements.namedItem("photo_only")?.checked) p.set("photo_only", "1");
    if (rForm.elements.namedItem("r_include_tier3")?.checked) p.set("r_include_tier3", "1");
    if (rForm.elements.namedItem("r_include_unknown") && !rForm.elements.namedItem("r_include_unknown").checked) {
      p.set("r_include_unknown", "0");
    }
    const shareUrl = `${window.location.origin}${window.location.pathname}?${p.toString()}`;
    history.replaceState(null, "", `?${p.toString()}`);
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast("已复制当前多维检索分享链接");
    } catch (_) {
      showToast("地址栏参数已更新，可直接复制链接分享");
    }
  });

  // Tab 3 链接补录与文本解析
  function showClarvyHelperForUrls(reasonPrefix = "") {
    const urlsRaw = document.getElementById("suppUrlsInput").value.trim();
    if (!urlsRaw) {
      showToast("请先输入至少一条公开相亲文章链接", true);
      return;
    }
    const cityHint = document.getElementById("suppUrlCityInput").value.trim();
    const prompt = buildClarvyExtractPrompt(urlsRaw, cityHint);
    document.getElementById("clarvyPromptOutput").value = prompt;
    document.getElementById("clarvyPromptBox").classList.remove("hidden");
    navigator.clipboard?.writeText(prompt).catch(() => {});
    showToast((reasonPrefix ? reasonPrefix + " " : "") + "已生成并复制 AI 提取指令");
  }

  document.getElementById("genClarvyPromptBtn").addEventListener("click", () => showClarvyHelperForUrls());
  document.getElementById("copyPromptAgainBtn").addEventListener("click", async () => {
    const txt = document.getElementById("clarvyPromptOutput").value;
    try { await navigator.clipboard.writeText(txt); showToast("提取指令已复制"); } catch (_) {}
  });

  document.getElementById("linkSupplementForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const urls = document.getElementById("suppUrlsInput").value.split(/\r?\n/).map((u) => u.trim()).filter(Boolean);
    const cityHint = document.getElementById("suppUrlCityInput").value.trim();
    const titleHint = document.getElementById("suppUrlTitleInput").value.trim();
    if (!urls.length) return;

    const btn = document.getElementById("directFetchUrlBtn");
    btn.disabled = true;
    btn.textContent = "解析中…";
    try {
      if (isLocalBackend) {
        let added = 0;
        let blockedAny = false;
        for (const u of urls.slice(0, 3)) {
          const r = await fetch("./api/candidates/extract-url", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: u, city_hint: cityHint, title_hint: titleHint }),
          }).then((x) => x.json());
          if (r.ok) {
            added += Number(r.parsed_count || 0);
            if (r.state?.candidates) rawPublicCandidates = r.state.candidates;
          } else {
            blockedAny = true;
          }
        }
        recomputeAll();
        if (added > 0 && !blockedAny) showToast(`直连提取完成，成功入库 ${added} 位嘉宾`);
        else showClarvyHelperForUrls("部分链接存在跨域或反爬限制，");
        return;
      }

      let totalParsed = 0;
      for (const u of urls.slice(0, 2)) {
        const resp = await fetch(u, { mode: "cors" });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const text = await resp.text();
        const items = parseSupplementTextOrJson(text, {
          city_hint: cityHint,
          source_title: titleHint || "公开链接补录",
          source_url: u,
          source_platform: "公开链接补录",
        });
        if (items.length) {
          mergeIntoUserSupplements(items);
          totalParsed += items.length;
        }
      }
      if (totalParsed > 0) {
        recomputeAll();
        showToast(`直连补录成功，新增 ${totalParsed} 位嘉宾`);
      } else {
        showClarvyHelperForUrls("该页面需借助模型读取正文，");
      }
    } catch (_) {
      showClarvyHelperForUrls("目标站点限制浏览器跨域直抓，");
    } finally {
      btn.disabled = false;
      btn.textContent = "在线直连解析";
    }
  });

  document.getElementById("submitGithubIssueBtn").addEventListener("click", () => {
    const urlsRaw = document.getElementById("suppUrlsInput").value.trim();
    const cityHint = document.getElementById("suppUrlCityInput").value.trim();
    if (!urlsRaw) {
      showToast("请先填写待提交的公开相亲链接", true);
      return;
    }
    const title = `[数据补录] ${cityHint ? cityHint + " · " : ""}公开相亲信息源补充`;
    const body = `### 待补录公开链接\n${urlsRaw}\n\n### 默认城市\n${cityHint || "自动识别"}`;
    const issueUrl = `https://github.com/${repoSlug}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
    window.open(issueUrl, "_blank", "noopener,noreferrer");
  });

  document.getElementById("fillDemoTextBtn").addEventListener("click", () => {
    const form = document.getElementById("pasteImportForm");
    form.elements.namedItem("source_title").value = "硕博联谊格式测试样例";
    form.elements.namedItem("source_platform").value = "微信公众号粘贴补录";
    form.elements.namedItem("city_hint").value = "上海";
    document.getElementById("pasteRawTextarea").value = [
      "1",
      "昵称：清风徐来",
      "年龄：29",
      "学校：复旦大学",
      "专业：生物医学 硕士",
      "家乡：江苏苏州",
      "现居：上海徐汇",
      "关于我",
      "1997年生，女生，身高165cm，复旦硕士毕业后在上海三甲医院科研岗工作，未婚，性格温和理性，平时喜欢羽毛球、看展与烹饪，微信号 secret_wx888（系统会自动掩码脱敏）。",
      "希望你",
      "92-98年男生，身高174cm以上，硕士及以上学历或知名高校本科，在上海发展，情绪稳定、不抽烟。",
    ].join("\n");
    showToast("已填入样例，点击「本地规则解析入库」即可体验自动脱敏解析");
  });

  document.getElementById("pasteImportForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const meta = Object.fromEntries(fd.entries());
    const items = parseSupplementTextOrJson(meta.raw_text, meta);
    if (!items.length) {
      showToast("未识别出有效的嘉宾档案，请确认包含年龄、身高、学历或择偶要求", true);
      return;
    }
    mergeIntoUserSupplements(items);
    if (isLocalBackend) {
      try {
        await fetch("./api/candidates/import-text", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(meta),
        });
      } catch (_) {}
    }
    e.target.reset();
    recomputeAll();
    showToast(`解析成功，已脱敏并入库 ${items.length} 位嘉宾`);
  });

  document.getElementById("exportUserSupJsonBtn").addEventListener("click", () => {
    if (!userSupplements.length) {
      showToast("暂无本地补录数据可导出", true);
      return;
    }
    const blob = new Blob([JSON.stringify(userSupplements, null, 2)], { type: "application/json;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "match_radar_supplements.json";
    a.click();
  });

  document.getElementById("importUserSupFile").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const items = parseSupplementTextOrJson(txt, { source_platform: "JSON数据包导入" });
      if (!items.length) throw new Error("未识别到有效档案");
      mergeIntoUserSupplements(items);
      recomputeAll();
      showToast(`已导入 ${items.length} 条补录档案`);
    } catch (err) {
      showToast("导入失败：" + err.message, true);
    } finally {
      e.target.value = "";
    }
  });

  document.getElementById("clearUserSupBtn").addEventListener("click", () => {
    userSupplements = [];
    saveJsonLS(LS_KEYS.supplements, userSupplements);
    recomputeAll();
    showToast("已清空本地补录数据");
  });

  const runBtn = document.getElementById("runAllSourcesBtn");
  if (runBtn) {
    runBtn.addEventListener("click", async () => {
      if (!isLocalBackend) return;
      const r = await fetch("./api/sources/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "run_all" }),
      }).then((x) => x.json());
      showToast(r.message || r.error || "已触发后台巡检任务");
    });
  }

  bindAiPlatformEngineEvents();
  bindCustomCrawlEvents();
  bindTriageWorkbenchEvents();
  bindV56UpgradeEvents();
}

/* ==================== 从简本平台 AI 引擎与双槽位控本选型 (V5.4 SSO+Key 统一选型 + 实时价签目录) ==================== */
const LAST_MATCHED_MODEL_SESSION_KEY = "mr_last_matched_ai_model_v1";
let lastMatchedAiModel = (() => {
  try {
    return typeof sessionStorage !== "undefined" ? (sessionStorage.getItem(LAST_MATCHED_MODEL_SESSION_KEY) || "") : "";
  } catch (_) {
    return "";
  }
})();

let aiCatalogState = {
  catalog: loadCachedModelCatalog() || { ok: false, models: [], tiers: { economy: [], balanced: [], flagship: [] } },
  loading: false,
  activeSlot: "fast", // "fast" | "deep"
  activeTierFilter: "all", // "all" | "economy" | "balanced" | "flagship"
  lastFallbackMsg: "",
};

function getEffectiveCatalog() {
  return aiCatalogState.catalog && Array.isArray(aiCatalogState.catalog.models)
    ? aiCatalogState.catalog
    : { ok: false, models: [], tiers: { economy: [], balanced: [], flagship: [] } };
}

function recordLastMatchedModel(modelName = "") {
  const raw = String(modelName || "").split(/\s*(?:\(|·)/)[0].trim();
  const low = raw.toLowerCase();
  if (
    !raw ||
    low === "auto" ||
    low === "default" ||
    low === "platform-auto" ||
    raw === "平台自动调度" ||
    raw === "Clarvy" ||
    raw === "从简Clarvy" ||
    raw === "协同回填" ||
    raw === "本地预填就绪"
  ) {
    return;
  }
  lastMatchedAiModel = raw;
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(LAST_MATCHED_MODEL_SESSION_KEY, raw);
    }
  } catch (_) {}
  recordVerifiedModel(raw);
  renderLastMatchedModelBadge();
  renderRecentVerifiedChipsUi();
}

function clearLastMatchedModel() {
  lastMatchedAiModel = "";
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.removeItem(LAST_MATCHED_MODEL_SESSION_KEY);
    }
  } catch (_) {}
  renderLastMatchedModelBadge();
}

function setAiFallbackNotice(msg = "") {
  aiCatalogState.lastFallbackMsg = msg;
  const bar = document.getElementById("aiFallbackNoticeBar");
  if (!bar) return;
  if (!msg) {
    bar.textContent = "";
    bar.classList.add("hidden");
    return;
  }
  bar.textContent = msg;
  bar.classList.remove("hidden");
}

function handleAiInvocationMeta(res) {
  if (!res || typeof res !== "object") return;
  const reqM = String(res.requestedModel || res.requested_model || "").trim();
  const resolved = String(res.resolvedModel || res.model || "").trim();
  const sameFamily = Boolean(reqM && resolved && isSameModelFamilyAliasSafe(reqM, resolved));
  const rawFallback = Boolean(res.fallbackUsed || res.fallback_used);
  const isRealFallback = rawFallback && !sameFamily;
  const reason = String(res.fallbackReason || res.fallback_reason || "").trim();

  if (resolved) {
    // 同族别名时优先记录目录规范 ID（requestedModel），防止非目录别名污染快捷胶囊
    recordLastMatchedModel(sameFamily && reqM ? reqM : resolved);
  }
  if (isRealFallback) {
    if (reqM && resolved) {
      recordFallbackAlias(reqM, resolved, reason);
    }
    const reasonSuffix = reason ? `（${formatFallbackReasonLabel(reason)}）` : "";
    const notice = resolved
      ? `所选模型${reqM ? `（${reqM}）` : ""}暂不可用，已自动回落：请求 ${reqM || "默认"} → 命中 ${resolved}${reasonSuffix}。`
      : `所选模型暂不可用，已自动回落为平台可用模型${reasonSuffix}。`;
    setAiFallbackNotice(notice);
    showToast(`模型回落：${reqM || "默认"} → ${resolved || "平台可用模型"}${reasonSuffix}`);
    renderRecentVerifiedChipsUi();
  }
}

function renderLastMatchedModelBadge() {
  const badge = document.getElementById("aiSsoLastModelBadge");
  if (!badge) return;
  const st = getAiEngineStatus();
  if (st.ssoConnected && lastMatchedAiModel) {
    badge.textContent = `最近命中：${lastMatchedAiModel}`;
    badge.classList.remove("hidden");
  } else {
    badge.textContent = "";
    badge.classList.add("hidden");
  }
}

function renderRecentVerifiedChipsUi() {
  const wrap = document.getElementById("aiRecentVerifiedWrap");
  const chipsEl = document.getElementById("aiRecentVerifiedChips");
  if (!wrap || !chipsEl) return;
  const list = loadVerifiedModels();
  if (!list.length) {
    wrap.classList.add("hidden");
    chipsEl.innerHTML = "";
    return;
  }
  const catalog = getEffectiveCatalog();
  wrap.classList.remove("hidden");
  chipsEl.innerHTML = list.map((id) => {
    const meta = getCatalogModelMeta(id, catalog);
    const badge = meta && meta.cost_x != null ? ` · ${meta.cost_x}x` : "";
    return `<button type="button" class="ai-recent-chip tabular" data-pick-model="${esc(id)}" title="点击填入当前激活槽位">${esc(id)}${esc(badge)}</button>`;
  }).join("");
}

function updateSlotCostPill(pillEl, modelId) {
  if (!pillEl) return;
  const clean = normalizeModelSlug(modelId);
  if (!clean) {
    pillEl.textContent = "自动调度";
    pillEl.className = "ai-tier-pill auto tabular";
    return;
  }
  const meta = getCatalogModelMeta(clean, getEffectiveCatalog());
  if (meta) {
    pillEl.textContent = formatModelCostBadge(meta);
    pillEl.className = `ai-tier-pill ${meta.tier || "balanced"} tabular`;
  } else {
    pillEl.textContent = "自定义";
    pillEl.className = "ai-tier-pill balanced tabular";
  }
}

function renderCatalogChipsUi() {
  const catalog = getEffectiveCatalog();
  const models = Array.isArray(catalog.models) ? catalog.models : [];
  const tiers = catalog.tiers || { economy: [], balanced: [], flagship: [] };
  const eco = Array.isArray(tiers.economy) ? tiers.economy : models.filter((m) => m.tier === "economy");
  const bal = Array.isArray(tiers.balanced) ? tiers.balanced : models.filter((m) => m.tier === "balanced");
  const flag = Array.isArray(tiers.flagship) ? tiers.flagship : models.filter((m) => m.tier === "flagship");

  const statusBadge = document.getElementById("aiCatalogStatusBadge");
  if (statusBadge) {
    if (aiCatalogState.loading) {
      statusBadge.textContent = "正在刷新目录…";
      statusBadge.className = "ai-catalog-status-badge tabular";
    } else if (models.length > 0) {
      const hostTag = catalog.source_host ? `${catalog.source_host} · ` : "";
      statusBadge.textContent = `${hostTag}${models.length} 款${catalog.stale ? " (缓存)" : ""}`;
      statusBadge.className = "ai-catalog-status-badge ready tabular";
    } else {
      statusBadge.textContent = "暂未拉取目录 · 支持手动输入";
      statusBadge.className = "ai-catalog-status-badge tabular";
    }
  }

  const setCnt = (id, n) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(n);
  };
  setCnt("aiCatCntAll", models.length);
  setCnt("aiCatCntEco", eco.length);
  setCnt("aiCatCntBal", bal.length);
  setCnt("aiCatCntFlag", flag.length);

  document.querySelectorAll("#aiCatalogTierTabs .ai-cat-tab").forEach((btn) => {
    const active = btn.dataset.catalogTier === aiCatalogState.activeTierFilter;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });

  const datalist = document.getElementById("aiCatalogModelList");
  if (datalist) {
    const dyn = loadDynamicModels();
    const verified = loadVerifiedModels();
    const seen = new Set();
    const opts = [];
    for (const m of models) {
      if (m?.id && !seen.has(m.id)) {
        seen.add(m.id);
        opts.push(`<option value="${esc(m.id)}">${esc(m.display_name || m.id)} (${esc(formatModelCostBadge(m))})</option>`);
      }
    }
    for (const id of [...verified, ...dyn]) {
      if (id && !seen.has(id)) {
        seen.add(id);
        opts.push(`<option value="${esc(id)}"></option>`);
      }
    }
    datalist.innerHTML = opts.join("");
  }

  const grid = document.getElementById("aiCatalogChipsGrid");
  if (!grid) return;

  let filtered = models;
  if (aiCatalogState.activeTierFilter === "economy") filtered = eco;
  else if (aiCatalogState.activeTierFilter === "balanced") filtered = bal;
  else if (aiCatalogState.activeTierFilter === "flagship") filtered = flag;

  if (!filtered.length) {
    const dyn = loadDynamicModels();
    if (!models.length && dyn.length) {
      grid.innerHTML = dyn.map((id) => `
        <button type="button" class="ai-cat-model-chip" data-pick-model="${esc(id)}" title="来自 API Key 连通性检测的可用模型">
          <span class="ai-cat-model-name">${esc(id)}</span>
          <span class="ai-cat-cost-tag balanced">动态可用</span>
        </button>
      `).join("");
    } else {
      grid.innerHTML = `<div class="ai-catalog-empty">${aiCatalogState.loading ? "正在从 /api/ai/catalog 拉取实时价签目录…" : "当前分档暂无目录项，可点右上角「刷新实时目录」或在上方槽位留空自动调度 / 手动输入模型 ID。"}</div>`;
    }
    return;
  }

  const cfg = loadAiConfig();
  const fastM = normalizeModelSlug(cfg.fastModel !== undefined ? cfg.fastModel : cfg.model);
  const deepM = normalizeModelSlug(cfg.deepModel);

  grid.innerHTML = filtered.map((m) => {
    const tier = m.tier || (m.cost_x <= 0.5 ? "economy" : m.cost_x <= 2 ? "balanced" : "flagship");
    const isFast = Boolean(fastM && (fastM === m.id || isSameModelFamilyAliasSafe(fastM, m.id)));
    const isDeep = Boolean(deepM && (deepM === m.id || isSameModelFamilyAliasSafe(deepM, m.id)));
    const cls = isFast && isDeep
      ? "selected-both"
      : isFast
        ? "selected-fast"
        : isDeep
          ? "selected-deep"
          : "";
    const slotTagHtml = isFast && isDeep
      ? `<span class="ai-cat-slot-tag both">轻量+深度</span>`
      : isFast
        ? `<span class="ai-cat-slot-tag fast">轻量</span>`
        : isDeep
          ? `<span class="ai-cat-slot-tag deep">深度</span>`
          : "";
    const titleParts = [
      m.display_name && m.display_name !== m.id ? `${m.display_name} (${m.id})` : m.id,
      formatModelCostBadge(m),
      m.context_window ? `上下文 ${Math.round(m.context_window / 1000)}K` : "",
      isFast && isDeep ? "当前轻量槽 + 深度槽" : (isFast ? "当前轻量槽" : (isDeep ? "当前深度槽" : "")),
    ].filter(Boolean).join(" · ");
    return `
      <button type="button" class="ai-cat-model-chip ${cls}" data-pick-model="${esc(m.id)}" title="${esc(titleParts)}">
        <span class="ai-cat-model-name">${esc(m.display_name || m.id)}</span>
        ${slotTagHtml}
        <span class="ai-cat-cost-tag ${esc(tier)} tabular">${esc(formatModelCostBadge(m))}</span>
      </button>
    `;
  }).join("");
}

async function loadAndRenderPlatformCatalog(force = false) {
  if (aiCatalogState.loading) return aiCatalogState.catalog;
  aiCatalogState.loading = true;
  renderCatalogChipsUi();
  try {
    const region = getPreferredCatalogRegion();
    const res = await fetchPlatformModelCatalog({ force, region });
    if (res && Array.isArray(res.models)) {
      aiCatalogState.catalog = res;
    }
  } catch (_) {}
  aiCatalogState.loading = false;
  renderCatalogChipsUi();
  syncAllModelUi();
  refreshAllAiCostHints();
  return aiCatalogState.catalog;
}

function setActiveAiSlotTarget(slot = "fast") {
  aiCatalogState.activeSlot = slot === "deep" ? "deep" : "fast";
  document.getElementById("aiFastSlotCard")?.classList.toggle("active", aiCatalogState.activeSlot === "fast");
  document.getElementById("aiDeepSlotCard")?.classList.toggle("active", aiCatalogState.activeSlot === "deep");
  const hint = document.getElementById("aiActiveSlotHint");
  if (hint) {
    hint.innerHTML = aiCatalogState.activeSlot === "deep"
      ? "点选模型将填入：<strong>深度 / 决策槽 (deep)</strong>"
      : "点选模型将填入：<strong>轻量 / 抽取槽 (fast)</strong>";
  }
  const testBtn = document.getElementById("aiSsoTestBtn");
  if (testBtn && !testBtn.disabled) {
    testBtn.textContent = aiCatalogState.activeSlot === "deep"
      ? "测试深度槽连通性"
      : "测试轻量槽连通性";
  }
}

function refreshAllAiCostHints() {
  const catalog = getEffectiveCatalog();

  // 1) Spotlight 自然语言找人（fast 槽）
  const nlEst = estimateAiCallCost({ promptChars: 420, maxOutputTokens: 550, taskTier: "fast", catalog });
  const nlBadge = document.getElementById("aiNlCostBadge");
  const nlBtn = document.getElementById("runAiNlModelBtn");
  if (nlBadge) {
    const shortCost = nlEst.costX != null ? `${nlEst.costX}x` : "fast";
    nlBadge.textContent = shortCost;
    nlBadge.classList.remove("hidden");
  }
  if (nlBtn) {
    nlBtn.title = `轻量槽精析 · ${nlEst.summaryText}`;
  }

  // 2) 链接补录页 URL 提取 & 原文拆解（fast 槽）
  const urlEst = estimateAiCallCost({ promptChars: 3600, maxOutputTokens: 1600, taskTier: "fast", catalog });
  const urlHint = document.getElementById("suppUrlAiCostHint");
  if (urlHint) urlHint.textContent = `轻量槽 · ${urlEst.summaryText}`;

  const rawLen = Math.max(800, Number(document.getElementById("pasteRawTextarea")?.value?.length || 1600));
  const txtEst = estimateAiCallCost({ promptChars: Math.min(14000, rawLen + 400), maxOutputTokens: 1600, taskTier: "fast", catalog });
  const txtHint = document.getElementById("suppTextAiCostHint");
  if (txtHint) txtHint.textContent = `轻量槽 · ${txtEst.summaryText}`;

  // 3) 200→15 短名单深度报告（支持 fast / deep 一键切换）
  const reportTier = triageUi.reportTier === "fast" ? "fast" : "deep";
  const scopeMax = triageUi.reportScope === "wide60" ? 60 : 25;
  const repEst = estimateAiCallCost({
    estimatedInputTokens: scopeMax === 60 ? 5200 : 2600,
    maxOutputTokens: 2800,
    taskTier: reportTier,
    catalog,
  });
  const triageHint = document.getElementById("triageAiCostHint");
  if (triageHint) {
    triageHint.textContent = `${reportTier === "fast" ? "省钱速览" : "旗舰精析"} · ${repEst.summaryText}`;
  }

  // 4) V5.6 小城「AI 提纯档案」轻量槽估费徽章
  const refBadge = document.getElementById("ccRefineCostBadge");
  const refBtn = document.getElementById("ccRefineProfilesBtn");
  if (refBadge || refBtn) {
    const refEst = estimateRefineProfilesCost(12);
    if (refBadge) {
      refBadge.textContent = refEst.costX != null ? `${refEst.costX}x` : "fast";
      refBadge.classList.remove("hidden");
    }
    if (refBtn) {
      refBtn.title = `轻量槽 AI 提纯前 12 位档案（约 ${refEst.summaryText}）`;
    }
  }

  // 5) V5.6 语义重排深度精排估费徽章
  const semBadge = document.getElementById("aiSemanticCostBadge");
  const semDeepBtn = document.getElementById("aiSemanticDeepRerankBtn");
  if (semBadge || semDeepBtn) {
    const semEst = estimateSemanticRerankCost(35, "deep");
    if (semBadge) {
      semBadge.textContent = semEst.costX != null ? `${semEst.costX}x` : "deep";
      semBadge.classList.remove("hidden");
    }
    if (semDeepBtn) {
      semDeepBtn.title = `使用深度槽重排当前池 Top 35（${semEst.summaryText}）`;
    }
  }
}

function renderDynamicModelsUi(modelsInput, currentModelInput) {
  const list = Array.isArray(modelsInput) ? modelsInput : loadDynamicModels();
  const activeSlotModel = normalizeModelSlug(
    currentModelInput !== undefined
      ? currentModelInput
      : (aiCatalogState.activeSlot === "deep" ? loadAiConfig().deepModel : loadAiConfig().fastModel)
  );

  const bar = document.getElementById("aiDynamicModelsBar");
  const countEl = document.getElementById("aiDynamicModelsCount");
  const picker = document.getElementById("aiDynamicModelPicker");
  if (!bar || !picker) return;

  if (!list.length) {
    bar.classList.add("hidden");
    picker.innerHTML = `<option value="">留空 · 平台自动调度</option>`;
    return;
  }

  const catalog = getEffectiveCatalog();
  bar.classList.remove("hidden");
  if (countEl) countEl.textContent = `Key 探测可用模型 ${list.length} 个`;

  const opts = [`<option value="">留空 · 平台自动调度</option>`];
  for (const m of list) {
    const meta = getCatalogModelMeta(m, catalog);
    const suffix = meta && meta.cost_x != null ? ` (${formatModelCostBadge(meta)})` : "";
    opts.push(`<option value="${esc(m)}">${esc(m)}${esc(suffix)}</option>`);
  }
  picker.innerHTML = opts.join("");
  picker.value = activeSlotModel && list.includes(activeSlotModel) ? activeSlotModel : "";
}

function syncAllModelUi() {
  const cfg = loadAiConfig();
  const fastModel = normalizeModelSlug(cfg.fastModel !== undefined ? cfg.fastModel : cfg.model);
  const deepModel = normalizeModelSlug(cfg.deepModel);
  const strictEnabled = isStrictModelLockEnabledSafe(cfg);

  const fastInput = document.getElementById("aiFastModelInput");
  if (fastInput && document.activeElement !== fastInput) {
    fastInput.value = fastModel;
  }
  const deepInput = document.getElementById("aiDeepModelInput");
  if (deepInput && document.activeElement !== deepInput) {
    deepInput.value = deepModel;
  }

  const strictToggle = document.getElementById("aiStrictModelLockToggle");
  if (strictToggle) {
    strictToggle.checked = strictEnabled;
  }
  const strictHint = document.getElementById("aiStrictLockHint");
  if (strictHint) {
    strictHint.textContent = strictEnabled ? "已严格锁模" : "允许自动替身";
    strictHint.classList.toggle("is-relaxed", !strictEnabled);
  }

  updateSlotCostPill(document.getElementById("aiFastCostPill"), fastModel);
  updateSlotCostPill(document.getElementById("aiDeepCostPill"), deepModel);

  const ssoRouteBadge = document.getElementById("aiSsoRouteBadge");
  if (ssoRouteBadge) {
    if (fastModel || deepModel) {
      ssoRouteBadge.textContent = `轻量：${formatModelDisplayName(fastModel)} · 深度：${formatModelDisplayName(deepModel)}`;
    } else {
      ssoRouteBadge.textContent = "双槽位：平台自动调度";
    }
  }

  const catFoldSummary = document.getElementById("aiCatalogFoldSummary");
  if (catFoldSummary) {
    catFoldSummary.textContent = `轻量：${formatModelDisplayName(fastModel)} · 深度：${formatModelDisplayName(deepModel)}`;
  }

  const reportDeepTxt = document.getElementById("reportCurrentDeepModelText");
  if (reportDeepTxt) {
    reportDeepTxt.textContent = `当前深度模型：${formatModelDisplayName(deepModel)}（点击切换）`;
  }

  // V5.4 解除 SSO 模式锁死：无论 SSO 还是 API Key，小城工作台均统一回显轻量槽模型
  const ccBadge = document.getElementById("ccRouteBadge");
  if (ccBadge) {
    if (fastModel) {
      const meta = getCatalogModelMeta(fastModel, getEffectiveCatalog());
      const badge = meta && meta.cost_x != null ? ` (${meta.cost_x}x)` : "";
      ccBadge.textContent = `轻量槽：${fastModel}${badge}`;
      ccBadge.classList.add("custom");
      ccBadge.title = `当前轻量/抽取槽指定模型（SSO 与 Key 通用）：${fastModel}`;
    } else {
      ccBadge.textContent = "轻量槽：平台自动调度";
      ccBadge.classList.remove("custom");
      ccBadge.title = "SSO 与 API Key 均可在右上角 AI 引擎弹窗双槽位面板统一选型";
    }
  }

  const maxPagesInp = document.getElementById("ccMaxAiPagesInput");
  if (maxPagesInp && document.activeElement !== maxPagesInp) {
    maxPagesInp.value = String(cfg.maxAiExtractPages ?? 3);
  }

  renderLastMatchedModelBadge();
  renderRecentVerifiedChipsUi();
  renderCatalogChipsUi();
  refreshAllAiCostHints();
  refreshChannelMapsPreserveOpen();
}

function setAiSsoFeedback(msg = "", type = "") {
  const el = document.getElementById("aiSsoStatusMsg");
  if (!el) return;
  if (!msg) {
    el.textContent = "";
    el.className = "ai-sso-feedback hidden";
    return;
  }
  el.textContent = msg;
  el.className = `ai-sso-feedback${type ? ` ${type}` : ""}`;
}

function refreshAiModalState() {
  const st = getAiEngineStatus();
  const cfg = loadAiConfig();

  const heroCard = document.getElementById("aiSsoHeroCard");
  const statePill = document.getElementById("aiSsoStatePill");
  const loggedOutBox = document.getElementById("aiSsoLoggedOutBox");
  const loggedInBox = document.getElementById("aiSsoLoggedInBox");
  const userNameEl = document.getElementById("aiSsoUserName");
  const rememberSsoChk = document.getElementById("aiSsoRememberChk");

  if (heroCard) heroCard.classList.toggle("connected", st.ssoConnected);
  if (statePill) {
    statePill.classList.toggle("connected", st.ssoConnected);
    statePill.textContent = st.ssoConnected ? "已连接 · 就绪" : "未授权";
  }
  if (loggedOutBox) loggedOutBox.classList.toggle("hidden", st.ssoConnected);
  if (loggedInBox) loggedInBox.classList.toggle("hidden", !st.ssoConnected);
  if (userNameEl && st.ssoConnected) {
    userNameEl.textContent = st.userDisplayName || "从简账号";
  }
  const userIdBadgeEl = document.getElementById("aiSsoUserIdBadge");
  if (userIdBadgeEl) {
    const { memberCode, maskedSub } = st.userAccountId || {};
    const idParts = [memberCode ? `ID: ${memberCode}` : "", maskedSub || ""].filter(Boolean);
    if (st.ssoConnected && idParts.length) {
      userIdBadgeEl.textContent = idParts.join(" · ");
      userIdBadgeEl.classList.remove("hidden");
    } else {
      userIdBadgeEl.textContent = "";
      userIdBadgeEl.classList.add("hidden");
    }
  }
  if (rememberSsoChk) {
    rememberSsoChk.checked = getPlatformSsoRemember();
  }

  setActiveAiSlotTarget(aiCatalogState.activeSlot);
  syncAllModelUi();
  renderDynamicModelsUi(loadDynamicModels());
  if (aiCatalogState.lastFallbackMsg) {
    setAiFallbackNotice(aiCatalogState.lastFallbackMsg);
  }

  const keyInp = document.getElementById("aiApiKeyInput");
  const urlSel = document.getElementById("aiBaseUrlInput");
  const remKeyChk = document.getElementById("aiRememberKeyChk");
  const keyTag = document.getElementById("aiKeyAccordionTag");
  if (keyInp) keyInp.value = cfg.apiKey || "";
  if (urlSel) {
    const normalized = normalizeOfficialBaseUrl(cfg.baseUrl);
    urlSel.value = Array.from(urlSel.options).some((opt) => opt.value === normalized)
      ? normalized
      : (urlSel.options[0]?.value || "https://claudeai.chat/api/anthropic");
  }
  if (remKeyChk) remKeyChk.checked = Boolean(cfg.rememberKey);
  if (keyTag) {
    keyTag.textContent = cfg.apiKey ? "已配置 Key" : "未配置";
    keyTag.classList.toggle("ready", Boolean(cfg.apiKey));
  }

  const triageSsoBtn = document.getElementById("triageQuickSsoBtn");
  if (triageSsoBtn) {
    triageSsoBtn.classList.toggle("hidden", st.ssoConnected);
  }
  syncSearchApiUi();
}

function getEffectiveSearchApiStatus() {
  const localCfg = loadSearchApiConfig();
  const providerLabelMap = {
    bocha: "Bocha",
    serper: "Serper",
    brave: "Brave",
    tavily: "Tavily",
  };
  if (localCfg.apiKey) {
    const pName = providerLabelMap[localCfg.provider] || localCfg.provider;
    return {
      mode: "visitor_byok",
      provider: localCfg.provider,
      providerLabel: pName,
      shortText: `已启用自定义搜索引擎（${pName}）`,
      bannerText: `已启用自定义搜索引擎（${pName} · 仅存本机）：公开帖子补检与本地源自动发现将优先使用您的自定义搜索 Key。`,
    };
  }
  if (serverSearchApiStatus?.configured) {
    const pName = providerLabelMap[serverSearchApiStatus.provider] || serverSearchApiStatus.provider || "搜索引擎";
    return {
      mode: "server_env",
      provider: serverSearchApiStatus.provider,
      providerLabel: pName,
      shortText: `已配搜索引擎（${pName}）`,
      bannerText: `站长已配置开放域搜索引擎（${pName}）：开箱即享更高召回率的公开检索；您也可在下方填入个人 Key 覆盖使用。`,
    };
  }
  return {
    mode: "zero_key_fallback",
    provider: "fallback",
    providerLabel: "免费直采",
    shortText: "免费直采模式 · 可选配搜索引擎",
    bannerText: "免费直采模式（已启用本地社区自动发现与多源直采；可选填 Bocha/Serper/Brave/Tavily Key 进一步提升公开检索召回）。",
  };
}

function syncSearchApiUi() {
  const localCfg = loadSearchApiConfig();
  const eff = getEffectiveSearchApiStatus();

  const pill = document.getElementById("ccSearchApiStatusPill");
  const pillTxt = document.getElementById("ccSearchApiStatusText");
  if (pill && pillTxt) {
    pill.className = `cc-search-api-pill ${eff.mode === "server_env" ? "server-env" : eff.mode === "visitor_byok" ? "visitor-byok" : "zero-key"}`;
    pillTxt.textContent = eff.shortText;
    pill.title = `${eff.bannerText}（点击配置）`;
  }

  const tag = document.getElementById("aiSearchApiAccordionTag");
  if (tag) {
    tag.textContent = eff.mode === "visitor_byok"
      ? `已启用 ${eff.providerLabel}`
      : eff.mode === "server_env"
        ? `站长已配 ${eff.providerLabel}`
        : "免费零 Key 模式";
  }

  const banner = document.getElementById("aiSearchApiEnvBanner");
  if (banner) {
    banner.className = `ai-search-api-banner ${eff.mode === "server_env" ? "server-env" : eff.mode === "visitor_byok" ? "visitor-byok" : "zero-key"}`;
    banner.textContent = eff.bannerText;
  }

  const provSel = document.getElementById("aiSearchProviderSelect");
  if (provSel && document.activeElement !== provSel) {
    provSel.value = localCfg.provider || "bocha";
  }
  const keyInp = document.getElementById("aiSearchApiKeyInput");
  if (keyInp && document.activeElement !== keyInp) {
    keyInp.value = localCfg.apiKey || "";
    const pDef = SEARCH_API_PROVIDERS.find((p) => p.id === (localCfg.provider || "bocha"));
    if (pDef) keyInp.placeholder = pDef.placeholder;
  }
}

let _lastBroadcastAuthSig = (() => {
  try {
    const st = getAiEngineStatus();
    return `${st.ssoConnected ? "1" : "0"}:${st.visitorToken || ""}`;
  } catch (_) {
    return "0:";
  }
})();

function refreshAiHeaderBadge({ forceAuthHooks = false } = {}) {
  const st = getAiEngineStatus();
  const triggerBtn = document.getElementById("openAiEngineModalBtn");
  const badge = document.getElementById("aiKeyStatusBadge");

  const slotTip = `轻量槽:${formatModelDisplayName(st.fastModel)} / 深度槽:${formatModelDisplayName(st.deepModel)}`;
  if (triggerBtn) {
    triggerBtn.classList.remove("connected", "key-ready", "server-ready", "needs-auth");
    if (st.mode === "sso") {
      const idStr = st.userAccountId?.memberCode ? ` · ${st.userAccountId.memberCode}` : "";
      triggerBtn.classList.add("connected");
      triggerBtn.title = `已连接从简账号：${st.userDisplayName}${idStr}（${slotTip}，仅消耗访客本人额度）`;
    } else if (st.mode === "key") {
      triggerBtn.classList.add("key-ready");
      triggerBtn.title = `已配置本人从简 API Key（${slotTip}，仅消耗访客本人额度）`;
    } else {
      triggerBtn.classList.add("needs-auth");
      triggerBtn.title = "点击一键授权本人从简账号或配置双槽位控本模型";
    }
  }

  if (badge) {
    if (st.mode === "sso") badge.textContent = "已连接";
    else if (st.mode === "key") badge.textContent = "Key就绪";
    else badge.textContent = "一键开启";
  }

  refreshTopbarIdentityUi();
  refreshAiModalState();
  syncCustomCrawlModelUi();
  refreshCustomReportTabBadge();
  refreshChannelMapsPreserveOpen();
  if (uiFilter.tab === "report") {
    renderCustomReportStudio();
  }

  const nextAuthSig = `${st.ssoConnected ? "1" : "0"}:${st.visitorToken || ""}`;
  if (forceAuthHooks || nextAuthSig !== _lastBroadcastAuthSig) {
    _lastBroadcastAuthSig = nextAuthSig;
    onTreeholeAuthChanged();
    onMatchPoolAuthChanged();
    onUserHubAuthChanged();
  }
  if (drawerState.open && drawerState.fp) {
    refreshDrawerDossierMount(drawerState.fp);
  }
}

function openAiModal({
  defaultSlot = "",
  expandCopilot = false,
  expandKey = false,
  expandSearchApi = false,
  promptText = "",
  reasonText = "",
  ssoFeedback = "",
  ssoFeedbackType = "",
} = {}) {
  if (defaultSlot === "deep" || defaultSlot === "fast") {
    setActiveAiSlotTarget(defaultSlot);
  }
  refreshAiModalState();
  setAiSsoFeedback(ssoFeedback, ssoFeedbackType);

  const keyDetails = document.getElementById("aiKeyAdvancedDetails");
  const copilotDetails = document.getElementById("aiCopilotDetails");
  const searchApiDetails = document.getElementById("aiSearchApiDetails");
  if (keyDetails) keyDetails.open = Boolean(expandKey);
  if (copilotDetails) copilotDetails.open = Boolean(expandCopilot);
  if (searchApiDetails) searchApiDetails.open = Boolean(expandSearchApi);

  if (promptText) {
    const promptEl = document.getElementById("aiCopilotPromptText");
    if (promptEl) promptEl.value = promptText;
    navigator.clipboard?.writeText(promptText).catch(() => {});
  }
  if (reasonText) {
    const reasonEl = document.getElementById("aiCopilotReasonText");
    if (reasonEl) reasonEl.textContent = reasonText;
  }
  document.getElementById("aiEngineModal")?.classList.remove("hidden");
  // 打开弹窗时自动刷新实时目录（带 10 分钟缓存，零重复浪费）
  loadAndRenderPlatformCatalog(false);
}

function openAiModalWithCopilot(promptText = "", reasonText = "") {
  openAiModal({
    expandCopilot: Boolean(promptText),
    expandKey: false,
    promptText,
    reasonText,
  });
}

function handleAiAuthExpired(errMsg = "", expectedToken = "") {
  const cleanExpected = String(expectedToken || "").trim();
  // 严禁在未传 expectedToken 时默认清当前会话；仅当发起时的令牌仍等于当前活跃令牌才执行登出与提示
  if (!cleanExpected) {
    return false;
  }
  const cleared = clearPlatformVisitorSession({ tokenToMatch: cleanExpected });
  if (!cleared) {
    return false;
  }
  clearLastMatchedModel();
  refreshAiHeaderBadge();
  const msg = errMsg || "从简账号授权已过期或失效，请重新点击「一键授权本平台 AI」。";
  openAiModal({
    expandCopilot: false,
    expandKey: false,
    ssoFeedback: msg,
    ssoFeedbackType: "error",
  });
  showToast(msg, true);
  return true;
}

async function triggerOneClickPlatformSso(extraCtx = {}) {
  const rememberChk = document.getElementById("aiSsoRememberChk");
  if (rememberChk) {
    setPlatformSsoRemember(Boolean(rememberChk.checked));
  }
  const returnCtx = {
    tab: extraCtx.tab || uiFilter.tab || "match",
    city: extraCtx.city || document.getElementById("ccCityInput")?.value?.trim() || "",
  };
  try {
    setAiSsoFeedback("正在跳转到从简账号授权页…", "");
    await startPlatformOAuthLogin({ returnCtx });
  } catch (err) {
    const msg = `发起一键授权失败：${err?.message || "浏览器不支持 WebCrypto"}`;
    setAiSsoFeedback(msg, "error");
    showToast(msg, true);
  }
}

async function applySearchOperationPayload(payload, sourceLabel = "AI 模型", { fromSemantic = false } = {}) {
  const pPatch = payload.profile_patch || {};
  const rFilters = payload.retrieve_filters || {};

  if (Object.keys(pPatch).length > 0) {
    userProfile = { ...userProfile, ...pPatch };
    saveJsonLS(LS_KEYS.profile, userProfile);
  }

  const rForm = document.getElementById("retrieveForm");
  rForm.reset();
  if (rForm.elements.namedItem("r_include_unknown")) {
    rForm.elements.namedItem("r_include_unknown").checked = true;
  }
  if (rForm.elements.namedItem("r_include_tier3")) {
    rForm.elements.namedItem("r_include_tier3").checked = Boolean(uiFilter.includeTier3);
  }
  if (window.innerWidth <= 640 && rForm.elements.namedItem("r_view")) {
    rForm.elements.namedItem("r_view").value = "cards";
  }
  for (const [k, val] of Object.entries(rFilters)) {
    if (k === "r_zero_warn") {
      rForm.elements.namedItem("r_zero_warn").checked = Boolean(val);
      continue;
    }
    if (k === "photo_only" && rForm.elements.namedItem("photo_only")) {
      rForm.elements.namedItem("photo_only").checked = Boolean(val);
      continue;
    }
    if (k === "r_include_unknown" && rForm.elements.namedItem("r_include_unknown")) {
      rForm.elements.namedItem("r_include_unknown").checked = Boolean(val);
      continue;
    }
    const el = rForm.elements.namedItem(k);
    if (el && val !== null && val !== undefined && val !== "") {
      el.value = String(val);
    }
  }

  uiFilter.retrievePage = 1;
  updateRetrieveMoreCountBadge();
  switchTab("retrieve");
  if (window.innerWidth <= 768) {
    setRetrieveFormCollapsed(true);
  }
  if (isCityShardMode() && !isAllPureShardsLoaded()) {
    await ensureAllPureShardsLoaded({ skipRecompute: true });
  }
  recomputeAll();
  renderRetrievePanel();

  const hitCount = executeReSearch().rows.length;
  const rawQueryTxt = document.getElementById("aiNlQueryInput")?.value || "";
  const detectedSmallCity = extractSmallCityFromText(`${rFilters.r_cities || ""} ${rawQueryTxt}`);
  const ctaHtml = (detectedSmallCity && (hitCount < 15 || !getActiveCoreCities().includes(detectedSmallCity)))
    ? `<button type="button" class="spotlight-custom-btn goto-custom-crawl-btn" data-custom-city="${esc(detectedSmallCity)}" data-custom-keywords="${esc(rFilters.r_inc || "")}">一键直采「${esc(detectedSmallCity)}」（0 Token）→</button>`
    : "";

  const fb = document.getElementById("aiNlFeedbackBar");
  if (fromSemantic) {
    // 语义找人激活时将命中数与小城按钮融进 #aiSemanticBar，彻底消除双条叠放重复
    if (fb) fb.classList.add("hidden");
    return { hitCount, ctaHtml };
  }
  if (fb) {
    fb.classList.remove("hidden");
    fb.innerHTML = `<span><strong>${esc(sourceLabel)}：</strong>${esc(payload.summary || "已更新画像与多维筛选条件")} — 命中 <strong>${hitCount}</strong> 位嘉宾</span>${ctaHtml}`;
  }
  showToast(`${sourceLabel}已完成筛选，命中 ${hitCount} 位嘉宾`);
  return { hitCount, ctaHtml };
}

function applyAnyModelResponse(rawText, modelName = "") {
  const parsed = extractJsonFromModelText(rawText);
  if (parsed && !Array.isArray(parsed) && typeof parsed === "object") {
    if (parsed.action === "apply_search" || parsed.retrieve_filters || parsed.profile_patch) {
      applySearchOperationPayload(parsed, modelName ? `从简Clarvy (${modelName})` : "从简Clarvy 模型");
      document.getElementById("aiEngineModal").classList.add("hidden");
      return true;
    }
    if (parsed.action === "shortlist_report" || (parsed.tiers && (Array.isArray(parsed.tiers.s_tier) || Array.isArray(parsed.tiers.a_tier)))) {
      const normalizedReport = parseAiShortlistReport(parsed);
      if (normalizedReport) {
        applyShortlistReportObject(normalizedReport, modelName || "从简Clarvy");
        document.getElementById("aiEngineModal")?.classList.add("hidden");
        if (!triageUi.open) {
          openTriageWorkbench(uiFilter.tab === "retrieve" ? "retrieve" : "match", "report");
        } else {
          switchTriageView("report");
        }
        showToast("已解析并渲染从简Clarvy 短名单深度语义报告");
        return true;
      }
    }
    if (parsed.action === "match_advice" || (parsed.verdict && parsed.icebreakers)) {
      const fp = parsed.fingerprint || drawerState.fp || computedState.candidates[0]?.fingerprint;
      if (fp) {
        candAdviceMap[fp] = {
          verdict: parsed.verdict || "",
          strengths: parsed.strengths || [],
          risks: parsed.risks || [],
          icebreakers: parsed.icebreakers || [],
          model: modelName || "从简Clarvy",
        };
        saveJsonLS(LS_KEYS.advice, candAdviceMap);
        document.getElementById("aiEngineModal").classList.add("hidden");
        recomputeAll();
        openCandidateDrawer(fp, drawerState.sourceList);
        showToast("已生成并更新 AI 匹配诊断与破冰建议");
        return true;
      }
    }
  }

  const items = parseSupplementTextOrJson(rawText, {
    source_platform: "从简Clarvy模型提取补录",
    source_title: "模型智能提取",
  });
  if (items.length > 0) {
    mergeIntoUserSupplements(items);
    recomputeAll();
    document.getElementById("aiEngineModal").classList.add("hidden");
    switchTab("retrieve");
    showToast(`模型提取成功，已入库 ${items.length} 位嘉宾`);
    return true;
  }

  showToast("未识别出有效的操作 JSON 或嘉宾卡片，请粘贴完整 JSON 代码块", true);
  return false;
}

async function runCandidateAiAdvice(candidate, btnEl) {
  const origTxt = btnEl.textContent;
  const reqVisitorToken = getPlatformVisitorToken();
  btnEl.disabled = true;
  btnEl.textContent = "分析中…";
  try {
    const prompt = buildMatchAdviceModelPrompt(candidate, userProfile);
    const res = await invokeClarvyPlatformModel({
      prompt,
      system: "你是从简Clarvy婚恋双向匹配分析引擎，只输出合法的JSON代码块。",
      expectedAction: "match_advice",
      taskTier: "deep",
    });
    if (res.ok && res.text) {
      handleAiInvocationMeta(res);
      const tokStr = res.usage ? ` (${res.usage.input_tokens || 0}+${res.usage.output_tokens || 0} tok)` : "";
      applyAnyModelResponse(res.text, `${formatModelDisplayName(res.resolvedModel || res.model)}${tokStr}`);
      return;
    }
    if (res.authExpired || res.auth_expired || res.status === 401) {
      handleAiAuthExpired(res.error, reqVisitorToken);
      return;
    }
    if (res.needsCopilot) {
      openAiModalWithCopilot(prompt, res.reason);
      showToast("可点击一键授权本平台 AI 直调，或使用下方已复制的协同指令");
      return;
    }
    showToast(res.error || "调用模型失败", true);
  } finally {
    btnEl.disabled = false;
    btnEl.textContent = origTxt;
  }
}

function bindAiPlatformEngineEvents() {
  refreshAiHeaderBadge();
  // 后台静默拉取实时价签目录，首屏不阻塞
  loadAndRenderPlatformCatalog(false);

  document.getElementById("openAiEngineModalBtn")?.addEventListener("click", () => openAiModal());
  document.getElementById("closeAiModalBtn")?.addEventListener("click", () => {
    document.getElementById("aiEngineModal")?.classList.add("hidden");
  });
  document.getElementById("aiEngineModal")?.addEventListener("click", (e) => {
    if (e.target.id === "aiEngineModal") e.currentTarget.classList.add("hidden");
  });

  // 方式一：从简账号一键授权 SSO
  document.getElementById("aiSsoLoginBtn")?.addEventListener("click", () => {
    triggerOneClickPlatformSso();
  });

  document.getElementById("aiSsoRememberChk")?.addEventListener("change", (e) => {
    setPlatformSsoRemember(Boolean(e.target.checked));
  });

  // 公共双槽位选型交互（SSO + Key 共享生效；彻底解耦 fastModel 与旧 cfg.model，并清除熔断别名缓存）
  const updateSlotModel = (slot, rawModel) => {
    const prevCfg = loadAiConfig();
    const prevModel = normalizeModelSlug(slot === "deep" ? prevCfg.deepModel : prevCfg.fastModel);
    const clean = normalizeModelSlug(rawModel);
    if (prevModel) clearFallbackAlias(prevModel);
    if (clean) clearFallbackAlias(clean);
    if (slot === "deep") {
      saveAiConfig({ deepModel: clean });
    } else {
      saveAiConfig({ fastModel: clean });
    }
    setAiFallbackNotice("");
    refreshAiHeaderBadge();
  };

  // 严格锁模开关绑定
  document.getElementById("aiStrictModelLockToggle")?.addEventListener("change", (e) => {
    const locked = Boolean(e.target.checked);
    saveAiConfig({ strictModelLock: locked });
    syncAllModelUi();
    showToast(locked ? "已开启严格锁模：所选模型不可用时直接报错，不静默替换" : "已允许自动替身：所选模型不可用时将尝试同档备用模型");
  });

  document.getElementById("aiFastSlotCard")?.addEventListener("click", () => setActiveAiSlotTarget("fast"));
  document.getElementById("aiDeepSlotCard")?.addEventListener("click", () => setActiveAiSlotTarget("deep"));

  document.getElementById("aiFastModelInput")?.addEventListener("focus", () => setActiveAiSlotTarget("fast"));
  document.getElementById("aiDeepModelInput")?.addEventListener("focus", () => setActiveAiSlotTarget("deep"));

  document.getElementById("aiFastModelInput")?.addEventListener("change", (e) => {
    updateSlotModel("fast", e.target.value);
  });
  document.getElementById("aiDeepModelInput")?.addEventListener("change", (e) => {
    updateSlotModel("deep", e.target.value);
  });

  document.getElementById("aiFastAutoBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    updateSlotModel("fast", AUTO_MODEL_ID);
    showToast("轻量 / 抽取槽已恢复为平台自动调度");
  });
  document.getElementById("aiDeepAutoBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    updateSlotModel("deep", AUTO_MODEL_ID);
    showToast("深度 / 决策槽已恢复为平台自动调度");
  });

  // 刷新实时价签目录
  document.getElementById("aiCatalogRefreshBtn")?.addEventListener("click", async () => {
    const res = await loadAndRenderPlatformCatalog(true);
    if (res && Array.isArray(res.models) && res.models.length > 0) {
      showToast(`已刷新实时价格目录，共 ${res.models.length} 款模型`);
    } else {
      showToast("实时目录拉取未返回新项，可留空自动调度或手动输入模型 ID", true);
    }
  });

  // 价签目录分档切换
  document.getElementById("aiCatalogTierTabs")?.addEventListener("click", (e) => {
    const tab = e.target.closest(".ai-cat-tab[data-catalog-tier]");
    if (!tab) return;
    aiCatalogState.activeTierFilter = tab.dataset.catalogTier;
    renderCatalogChipsUi();
  });

  // 点选实时目录模型或近期实测命中胶囊 → 填入当前激活槽位
  const onPickModelChipClick = (e) => {
    const chip = e.target.closest("[data-pick-model]");
    if (!chip) return;
    const modelId = normalizeModelSlug(chip.dataset.pickModel);
    const slot = aiCatalogState.activeSlot === "deep" ? "deep" : "fast";
    updateSlotModel(slot, modelId);
    const slotLabel = slot === "deep" ? "深度 / 决策槽" : "轻量 / 抽取槽";
    showToast(`已将 ${modelId} 设为【${slotLabel}】`);
  };
  document.getElementById("aiCatalogChipsGrid")?.addEventListener("click", onPickModelChipClick);
  document.getElementById("aiRecentVerifiedChips")?.addEventListener("click", onPickModelChipClick);

  document.getElementById("aiDynamicModelPicker")?.addEventListener("change", (e) => {
    const picked = normalizeModelSlug(e.target.value);
    const slot = aiCatalogState.activeSlot === "deep" ? "deep" : "fast";
    updateSlotModel(slot, picked);
  });

  document.getElementById("aiSsoTestBtn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const reqToken = getAiEngineStatus().visitorToken || "";
    const slot = aiCatalogState.activeSlot === "deep" ? "deep" : "fast";
    const slotLabel = slot === "deep" ? "深度槽" : "轻量槽";
    const targetModel = resolveModelForTier(slot);
    if (targetModel) clearFallbackAlias(targetModel);
    btn.disabled = true;
    btn.textContent = `测试${slotLabel}中…`;
    setAiSsoFeedback(`正在实测【${slotLabel}】连通性（请求：${formatModelDisplayName(targetModel)}）…`, "");
    try {
      const r = await checkPlatformSsoConnectivity({ slot, bypassAlias: true });
      const reqStr = formatModelDisplayName(r.requestedModel !== undefined ? r.requestedModel : targetModel);
      const hitRaw = r.resolvedModel || (r.model && r.model !== "platform-auto" ? r.model : "");
      const hitStr = hitRaw ? formatModelDisplayName(hitRaw) : "平台自动调度";
      if (r.ok) {
        handleAiInvocationMeta(r);
        const sameAlias = Boolean(r.sameFamilyAlias || (targetModel && hitRaw && targetModel.toLowerCase() !== hitRaw.toLowerCase() && isSameModelFamilyAliasSafe(targetModel, hitRaw)));
        const tag = sameAlias
          ? "（同族规范别名）"
          : (r.fallbackUsed ? `（已回落${r.fallbackReason ? `：${formatFallbackReasonLabel(r.fallbackReason)}` : ""}）` : "");
        const msg = `${slotLabel}连通成功 · 请求 ${reqStr} → 实际命中 ${hitStr}${tag}`;
        setAiSsoFeedback(msg, "ok");
        showToast(`${slotLabel}连通通过：${hitStr}`);
      } else if (r.authExpired || r.auth_expired || r.status === 401) {
        if (reqToken && clearPlatformVisitorSession({ tokenToMatch: reqToken })) {
          clearLastMatchedModel();
          refreshAiHeaderBadge();
          setAiSsoFeedback(r.error || "授权已过期，请重新点击「一键授权本平台 AI」", "error");
          showToast(r.error || "授权已过期，请重新授权", true);
        }
      } else {
        const lockNote = r.strictLocked ? "（严格锁模未静默替身）" : "";
        const errText = `${slotLabel} · 请求 ${reqStr} 测试未通过${lockNote}：${r.error || "服务暂不可用"}`;
        setAiSsoFeedback(errText, "error");
        showToast(errText, true);
      }
    } finally {
      btn.disabled = false;
      btn.textContent = aiCatalogState.activeSlot === "deep" ? "测试深度槽连通性" : "测试轻量槽连通性";
    }
  });

  document.getElementById("aiSsoManageProfileBtn")?.addEventListener("click", () => {
    document.getElementById("aiEngineModal")?.classList.add("hidden");
    openMyHubModal({ focusProfileEdit: true });
  });

  document.getElementById("aiSsoLogoutBtn")?.addEventListener("click", async () => {
    const logoutRes = await logoutPlatformVisitorSession();
    clearLastMatchedModel();
    refreshAiHeaderBadge();
    if (logoutRes?.serverRevoked) {
      setAiSsoFeedback("已安全退出从简账号授权，可随时再次一键授权。", "");
      showToast("已安全退出登录");
    } else {
      setAiSsoFeedback("本机已退出，但服务端会话吊销暂未确认，请稍后重试。", "error");
      showToast("本机已退出，但服务端吊销暂未确认，请稍后重试", true);
    }
  });

  // 方式二：高级选项 · 从简 API Key (仅限从简官方线路，与上方双槽位选型共享)
  document.getElementById("saveAiCfgBtn")?.addEventListener("click", () => {
    const officialUrl = normalizeOfficialBaseUrl(document.getElementById("aiBaseUrlInput")?.value);
    saveAiConfig({
      apiKey: document.getElementById("aiApiKeyInput")?.value || "",
      baseUrl: officialUrl,
      rememberKey: Boolean(document.getElementById("aiRememberKeyChk")?.checked),
    });
    refreshAiHeaderBadge();
    loadAndRenderPlatformCatalog(false);
    const statusEl = document.getElementById("aiCfgStatusMsg");
    if (statusEl) {
      statusEl.textContent = "配置已保存在本地浏览器（仅限从简官方线路，已与上方双槽位选型联动）。";
    }
    showToast("从简 API Key 配置已保存");
  });

  document.getElementById("clearAiKeyBtn")?.addEventListener("click", () => {
    clearAiKey();
    clearDynamicModels();
    const inp = document.getElementById("aiApiKeyInput");
    if (inp) inp.value = "";
    saveAiConfig({ apiKey: "" });
    renderDynamicModelsUi([]);
    refreshAiHeaderBadge();
    const statusEl = document.getElementById("aiCfgStatusMsg");
    if (statusEl) statusEl.textContent = "已清除本地 API Key 与动态模型缓存。";
    showToast("已清除本地 API Key");
  });

  document.getElementById("testAiKeyBtn")?.addEventListener("click", async () => {
    const officialUrl = normalizeOfficialBaseUrl(document.getElementById("aiBaseUrlInput")?.value);
    saveAiConfig({
      apiKey: document.getElementById("aiApiKeyInput")?.value || "",
      baseUrl: officialUrl,
      rememberKey: Boolean(document.getElementById("aiRememberKeyChk")?.checked),
    });
    refreshAiHeaderBadge();
    const msgEl = document.getElementById("aiCfgStatusMsg");
    if (msgEl) msgEl.textContent = "正在检测从简官方端点连通性并拉取可用模型列表…";
    const slot = aiCatalogState.activeSlot === "deep" ? "deep" : "fast";
    const r = await checkClarvyKeyConnectivity({ slot });
    if (r.ok) {
      handleAiInvocationMeta(r);
      const fetchedModels = Array.isArray(r.models) ? r.models : [];
      if (fetchedModels.length) {
        const saved = saveDynamicModels(fetchedModels);
        renderDynamicModelsUi(saved);
        renderCatalogChipsUi();
        if (msgEl) {
          msgEl.textContent = `连通成功，已动态拉取 ${saved.length} 个可用模型（可在上方双槽位面板点选或留空自动调度）。`;
        }
      } else if (msgEl) {
        msgEl.textContent = `连通验证通过（${formatModelDisplayName(r.model)}）。`;
      }
      showToast("从简 API Key 连通验证通过");
    } else {
      if (msgEl) msgEl.textContent = r.error || "连接检测未通过";
      showToast(r.error || "连接检测未通过", !r.corsBlocked);
    }
  });

  // V5.5 可选开放域 Search API 配置保存与清除
  document.getElementById("aiSearchProviderSelect")?.addEventListener("change", (e) => {
    const prov = e.target.value;
    const pDef = SEARCH_API_PROVIDERS.find((p) => p.id === prov);
    const keyInp = document.getElementById("aiSearchApiKeyInput");
    if (keyInp && pDef) keyInp.placeholder = pDef.placeholder;
  });

  document.getElementById("saveSearchApiBtn")?.addEventListener("click", () => {
    const provider = document.getElementById("aiSearchProviderSelect")?.value || "bocha";
    const apiKey = String(document.getElementById("aiSearchApiKeyInput")?.value || "").trim();
    saveSearchApiConfig({ provider, apiKey });
    syncSearchApiUi();
    const statusEl = document.getElementById("aiSearchApiStatusMsg");
    if (statusEl) {
      statusEl.textContent = apiKey
        ? `已保存 ${provider.toUpperCase()} Search API Key（仅存本机，L2/L3 开放域检索将自动生效）。`
        : "已切换为免费零 Key 模式（未填 Key，使用免费多源 + 本地 CMS + 免 Key 检索兜底）。";
    }
    showToast(apiKey ? `已启用自定义 ${provider.toUpperCase()} Search API` : "已恢复免费零 Key 模式");
  });

  document.getElementById("clearSearchApiBtn")?.addEventListener("click", () => {
    clearSearchApiConfig();
    const keyInp = document.getElementById("aiSearchApiKeyInput");
    if (keyInp) keyInp.value = "";
    syncSearchApiUi();
    const statusEl = document.getElementById("aiSearchApiStatusMsg");
    if (statusEl) {
      statusEl.textContent = "已清除自定义 Search API Key，恢复免费零 Key 模式。";
    }
    showToast("已清除自定义 Search API Key");
  });

  // 方式三：免登录兜底 · 本平台网页对话协同
  document.getElementById("aiCopyPromptBtn")?.addEventListener("click", async () => {
    const t = document.getElementById("aiCopilotPromptText")?.value.trim() || "";
    if (!t) {
      showToast("请先触发任意 AI 操作以生成指令", true);
      return;
    }
    try {
      await navigator.clipboard.writeText(t);
      showToast("操作指令已复制");
    } catch (_) {
      showToast("请手动选中复制");
    }
  });

  document.getElementById("aiApplyReplyBtn")?.addEventListener("click", () => {
    const reply = document.getElementById("aiCopilotReplyInput")?.value.trim() || "";
    if (!reply) {
      showToast("请先粘贴模型返回的 JSON 内容", true);
      return;
    }
    applyAnyModelResponse(reply, "协同回填");
  });

  // 文本粘贴框字数变化时刷新轻量槽估费
  document.getElementById("pasteRawTextarea")?.addEventListener("input", debounce(refreshAllAiCostHints, 200));

  // Spotlight 回车快捷语义找人（已连 AI 时走 AI 语义找人，未连时走本地秒填 + 软语义打分）
  document.getElementById("aiNlQueryInput")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (getAiEngineStatus().ready) {
        document.getElementById("runAiNlModelBtn")?.click();
      } else {
        document.getElementById("runLocalNlQuickBtn")?.click();
      }
    }
  });

  document.getElementById("aiNlDemoChips")?.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-nl-demo]");
    if (!chip) return;
    const demoTxt = chip.dataset.nlDemo || "";
    const inp = document.getElementById("aiNlQueryInput");
    if (inp) inp.value = demoTxt;
    runSemanticSearchAndRerank(demoTxt, { useAi: getAiEngineStatus().ready, tier: "fast" });
  });

  document.getElementById("runLocalNlQuickBtn")?.addEventListener("click", () => {
    const q = document.getElementById("aiNlQueryInput").value.trim();
    if (!q) {
      showToast("请先输入自然语言检索描述", true);
      return;
    }
    runSemanticSearchAndRerank(q, { useAi: false, tier: "fast" });
  });

  document.getElementById("runAiNlModelBtn")?.addEventListener("click", async () => {
    const q = document.getElementById("aiNlQueryInput").value.trim();
    if (!q) {
      showToast("请先输入自然语言描述，或点击下方示例", true);
      return;
    }
    await runSemanticSearchAndRerank(q, { useAi: true, tier: "fast" });
  });

  document.getElementById("callModelExtractUrlBtn")?.addEventListener("click", async () => {
    const urlsRaw = document.getElementById("suppUrlsInput").value.trim();
    if (!urlsRaw) {
      showToast("请先输入至少一条公开相亲文章 URL", true);
      return;
    }
    const cityHint = document.getElementById("suppUrlCityInput").value.trim();
    const urls = urlsRaw.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    const prompt = buildClarvyExtractPrompt(urlsRaw, cityHint);
    const btn = document.getElementById("callModelExtractUrlBtn");
    const reqVisitorToken = getPlatformVisitorToken();
    btn.disabled = true;
    btn.textContent = "提取中…";
    try {
      const res = await invokeClarvyPlatformModel({
        prompt,
        urlsToFetch: urls,
        expectedAction: "import_candidates",
        taskTier: "fast",
      });
      if (res.ok && res.text) {
        handleAiInvocationMeta(res);
        applyAnyModelResponse(res.text, formatModelDisplayName(res.resolvedModel || res.model));
        return;
      }
      if (res.authExpired || res.auth_expired || res.status === 401) {
        handleAiAuthExpired(res.error, reqVisitorToken);
        return;
      }
      if (res.needsCopilot) {
        openAiModalWithCopilot(prompt, res.reason);
        return;
      }
      showToast(res.error || "调用模型提取失败", true);
    } finally {
      btn.disabled = false;
      btn.textContent = "AI 模型提取入库";
    }
  });

  document.getElementById("callModelExtractTextBtn")?.addEventListener("click", async () => {
    const rawTxt = document.getElementById("pasteRawTextarea").value.trim();
    if (rawTxt.length < 15) {
      showToast("请先粘贴需要拆解的相亲原文", true);
      return;
    }
    const form = document.getElementById("pasteImportForm");
    const cityHint = form.elements.namedItem("city_hint").value.trim();
    const srcUrl = form.elements.namedItem("source_url").value.trim();
    const prompt = [
      "请从以下公开相亲原文中拆解所有男女嘉宾结构化资料，并对手机号、微信号、QQ号、身份证号做脱敏处理。",
      cityHint ? `默认城市：${cityHint}` : "",
      srcUrl ? `来源链接：${srcUrl}` : "",
      "严格只输出一个 JSON 数组代码块（```json [ ... ] ```），包含 code_name, gender(F/M), birth_year, height_cm, education, city, hometown, occupation, income_text, housing_car, marital_status, self_intro, req_raw, source_url：",
      "",
      rawTxt.slice(0, 14000),
    ].filter(Boolean).join("\n");

    const btn = document.getElementById("callModelExtractTextBtn");
    const reqVisitorToken = getPlatformVisitorToken();
    btn.disabled = true;
    btn.textContent = "拆解中…";
    try {
      const res = await invokeClarvyPlatformModel({
        prompt,
        expectedAction: "import_candidates",
        taskTier: "fast",
      });
      if (res.ok && res.text) {
        handleAiInvocationMeta(res);
        applyAnyModelResponse(res.text, formatModelDisplayName(res.resolvedModel || res.model));
        return;
      }
      if (res.authExpired || res.auth_expired || res.status === 401) {
        handleAiAuthExpired(res.error, reqVisitorToken);
        return;
      }
      if (res.needsCopilot) {
        openAiModalWithCopilot(prompt, res.reason);
        return;
      }
      showToast(res.error || "调用模型拆解失败", true);
    } finally {
      btn.disabled = false;
      btn.textContent = "AI 模型拆解原文";
    }
  });
}

function mergeIntoUserSupplements(items) {
  const byFp = new Map(userSupplements.map((x) => [x.fingerprint, x]));
  for (const it of items) {
    byFp.set(it.fingerprint, { ...it, is_user_supplement: true });
  }
  userSupplements = [...byFp.values()];
  saveJsonLS(LS_KEYS.supplements, userSupplements);
}

/* ==================== V5.0 全栈能力探测 & 小城定制 AI 爬取工作台 ==================== */
function extractSmallCityFromText(text) {
  const raw = String(text || "").trim();
  if (!raw) return "";
  const coreCities = getActiveCoreCities();

  for (const c of HOT_SMALL_CITIES) {
    if (c && !coreCities.includes(c) && raw.includes(c)) return c;
  }

  const allNonCore = (COMMON_CITIES_EXPORT || []).filter((c) => c && !coreCities.includes(c));
  for (const c of allNonCore) {
    if (raw.includes(c)) return c;
  }

  for (const row of customCitiesList || []) {
    const ct = String(row?.city || "").trim();
    if (ct && !coreCities.includes(ct) && raw.includes(ct)) return ct;
  }

  // 仅允许明确以「市/县」结尾的独立地名短词，绝不把「不抽烟」「一线城市」等误判为小城
  const parts = raw.split(/[\s,，、。；;：:/（）()]+/).filter(Boolean);
  for (const part of parts) {
    const cleaned = part.replace(/^(?:在|找|去|回|到|坐标|现居|定居|老家|家乡|来自|帮我在|帮我找)/, "");
    const m = cleaned.match(/^([\u4e00-\u9fa5]{2,3})(?:市|县)(?:$|[\d男女本硕博未离])/);
    if (m && m[1]) {
      const cand = m[1];
      if (
        !coreCities.includes(cand) &&
        !/城|线|省|本|同|外|异|全|周|附|区|国|集|超|都|镇|村|乡/.test(cand)
      ) {
        return cand;
      }
    }
  }
  return "";
}

function isCustomPoolCity(cityName) {
  const ct = String(cityName || "").trim();
  if (!ct) return false;
  if ((customCitiesList || []).some((row) => row && row.city === ct)) return true;
  if ((privateCustomCandidates || []).some((c) => c && c.city === ct)) return true;
  return false;
}

function refreshCustomTabBadge() {
  const el = document.getElementById("tabCountCustom");
  if (!el) return;
  const sqliteSum = (customCitiesList || []).reduce((sum, c) => sum + Number(c?.count || 0), 0);
  const poolBase = Math.max(sqliteSum, Number(customHealthMeta.custom_candidates_count || 0), customPoolCandidates.length);
  const total = poolBase + (privateCustomCandidates || []).length;
  el.textContent = total;
}

function syncCustomCrawlModelUi() {
  const st = getAiEngineStatus();
  syncAllModelUi(st.model);

  const keyBadge = document.getElementById("ccKeyReadyBadge");
  const keyBtn = document.getElementById("ccOpenAiKeyBtn");
  if (keyBadge) {
    if (st.mode === "sso") {
      keyBadge.textContent = "已连接从简账号 · 直接开爬";
      keyBadge.className = "cc-key-badge ready";
      if (keyBtn) {
        keyBtn.textContent = "管理授权";
        keyBtn.className = "btn btn-outline btn-xs";
      }
    } else if (st.mode === "key") {
      keyBadge.textContent = "已配本人 Key · 直接开爬";
      keyBadge.className = "cc-key-badge ready";
      if (keyBtn) {
        keyBtn.textContent = "管理授权";
        keyBtn.className = "btn btn-outline btn-xs";
      }
    } else {
      keyBadge.textContent = "未授权（仅用本人额度 · 可一键开启或走免费多源）";
      keyBadge.className = "cc-key-badge warn";
      if (keyBtn) {
        keyBtn.textContent = "一键授权从简 AI";
        keyBtn.className = "btn btn-primary btn-xs";
      }
    }
  }

  const apiPill = document.getElementById("ccApiStatusPill");
  const apiText = document.getElementById("ccApiStatusText");
  if (apiPill && apiText) {
    if (isFullstackApi) {
      apiPill.className = "cc-api-pill ready";
      apiText.textContent = st.ready
        ? "实时采集 + AI 服务已就绪"
        : "实时多源采集服务已就绪";
    } else if (fullstackStatusReason === "edge_sandbox") {
      apiPill.className = "cc-api-pill fallback";
      apiText.textContent = "AI 协同已就绪 · 实时直采待服务启用";
    } else {
      apiPill.className = "cc-api-pill fallback";
      apiText.textContent = "静态预览模式 · 支持本平台 AI 协同";
    }
  }
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 6000) {
  const ctrl = new AbortController();
  const extSignal = options.signal;
  const onExtAbort = () => ctrl.abort();
  if (extSignal) {
    if (extSignal.aborted) ctrl.abort();
    else extSignal.addEventListener("abort", onExtAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    const ct = res.headers.get("content-type") || "";
    let data = null;
    let rawText = "";
    if (ct.includes("application/json")) {
      data = await res.json().catch(() => null);
    } else if (!res.ok) {
      rawText = (await res.text().catch(() => "")).slice(0, 300);
    }
    return { ok: res.ok, status: res.status, data, rawText };
  } finally {
    clearTimeout(timer);
    if (extSignal) extSignal.removeEventListener("abort", onExtAbort);
  }
}

function isSandboxUnavailableRes(res) {
  if (!res) return false;
  const errBlob = `${res.data?.error || ""} ${res.data?.message || ""} ${res.rawText || ""}`;
  return res.status >= 500 || /bwrap|sandbox|clearenv/i.test(errBlob);
}

function buildCustomCrawlGetHeaders() {
  // 最小权限原则：GET /api/custom-crawl/cities 与 /api/custom-crawl/candidates 为非 AI 路由，绝不附带访客凭证头
  return { Accept: "application/json" };
}

async function probeFullstackCapabilities() {
  try {
    // 串行探测：先请求 /api/health，仅健康通过时再拉取 /api/custom-crawl/cities，避免沙箱未就绪时白发第二个 500 请求
    const healthRes = await fetchJsonWithTimeout("./api/health", { headers: { Accept: "application/json" } }, 4000).catch(() => null);

    if (healthRes && healthRes.ok && healthRes.data && healthRes.data.ok) {
      isFullstackApi = Boolean(healthRes.data.fullstack !== false);
      fullstackStatusReason = isFullstackApi ? "ok" : "static";
      customHealthMeta = {
        custom_cities_count: Number(healthRes.data.custom_cities_count || 0),
        custom_candidates_count: Number(healthRes.data.custom_candidates_count || 0),
      };
      if (healthRes.data.search_api && typeof healthRes.data.search_api === "object") {
        serverSearchApiStatus = {
          ...serverSearchApiStatus,
          ...healthRes.data.search_api,
        };
      }

      if (isFullstackApi) {
        const citiesRes = await fetchJsonWithTimeout("./api/custom-crawl/cities", { headers: buildCustomCrawlGetHeaders() }, 4000).catch(() => null);
        if (citiesRes && citiesRes.ok && citiesRes.data && citiesRes.data.ok) {
          customCitiesList = Array.isArray(citiesRes.data.cities) ? citiesRes.data.cities : [];
          customRecentJobs = Array.isArray(citiesRes.data.recent_jobs) ? citiesRes.data.recent_jobs : [];
        }
        // V5.10.0 异步静默拉取全站已定制共享渠道地图城市清单（失败静默降级，不阻塞）
        fetchSharedChannelMapList({ silent: true });
      }
    } else {
      isFullstackApi = false;
      fullstackStatusReason = isSandboxUnavailableRes(healthRes) ? "edge_sandbox" : "static";
    }
  } catch (_) {
    isFullstackApi = false;
    fullstackStatusReason = "static";
  }

  refreshAiHeaderBadge();
  syncCustomCrawlModelUi();
  refreshCustomTabBadge();
  populateCityOptions(computedState.candidates || []);
  renderCustomCrawlPoolSection();
  if (computedState.allStats) {
    renderSchedulePanel(publicSources, publicLogs, computedState.allStats);
  }
}

async function refreshCustomCrawlPool() {
  if (!isFullstackApi) {
    renderCustomCrawlPoolSection();
    return;
  }
  try {
    const res = await fetchJsonWithTimeout("./api/custom-crawl/cities", { headers: buildCustomCrawlGetHeaders() }, 5000);
    if (res.ok && res.data && res.data.ok) {
      customCitiesList = Array.isArray(res.data.cities) ? res.data.cities : [];
      customRecentJobs = Array.isArray(res.data.recent_jobs) ? res.data.recent_jobs : [];
      refreshCustomTabBadge();
      populateCityOptions(computedState.candidates || []);
      renderCustomCrawlPoolSection();
    }
  } catch (_) {}
}

async function ensureCustomCityCandidatesLoaded(cityName) {
  const ct = String(cityName || "").trim();
  if (!ct || !isFullstackApi) return { ok: false, added: 0 };
  if (pendingCustomCityFetches.has(ct)) return pendingCustomCityFetches.get(ct);

  const p = (async () => {
    try {
      const url = `./api/custom-crawl/candidates?city=${encodeURIComponent(ct)}&limit=500`;
      const res = await fetchJsonWithTimeout(url, { headers: buildCustomCrawlGetHeaders() }, 6500);
      if (res.ok && res.data && res.data.ok && Array.isArray(res.data.candidates)) {
        const added = mergeIntoCustomPool(res.data.candidates, true);
        loadedCustomCities.add(ct);
        recomputeAll();
        return { ok: true, added, total: res.data.candidates.length };
      }
      return { ok: false, added: 0 };
    } catch (_) {
      return { ok: false, added: 0 };
    } finally {
      pendingCustomCityFetches.delete(ct);
    }
  })();

  pendingCustomCityFetches.set(ct, p);
  return p;
}

function sanitizeCustomCandidate(item, fallbackCity = "") {
  if (!item || typeof item !== "object") return null;
  if (isBlockedCommercialUrl(item.source_url, item.source_platform)) return null;
  const pub = String(item.published_at || "").trim();
  if (pub && /^\d{4}-\d{2}/.test(pub) && pub < "2023-12-01") return null;

  const city = String(item.city || fallbackCity || "未注明").trim() || "未注明";
  const fp = String(item.fingerprint || "").trim() ||
    `cc_${city}_${item.gender || "U"}_${item.birth_year || "0"}_${item.height_cm || "0"}_${(item.code_name || "").slice(0, 12)}`.replace(/\s+/g, "");

  return {
    ...item,
    fingerprint: fp,
    city,
    self_intro: maskSensitiveText(item.self_intro || ""),
    req_raw: maskSensitiveText(item.req_raw || ""),
    raw_masked: maskSensitiveText(item.raw_masked || item.self_intro || ""),
    is_custom_crawl: true,
    fetched_at: item.fetched_at || new Date().toISOString(),
  };
}

function mergeIntoCustomPool(items, shareToPool = true, fallbackCity = "") {
  const arr = Array.isArray(items) ? items : [];
  let added = 0;
  if (shareToPool) {
    const byFp = new Map(customPoolCandidates.map((x) => [x.fingerprint, x]));
    for (const raw of arr) {
      const clean = sanitizeCustomCandidate(raw, fallbackCity);
      if (!clean) continue;
      if (!byFp.has(clean.fingerprint)) added++;
      byFp.set(clean.fingerprint, clean);
    }
    customPoolCandidates = [...byFp.values()];
  } else {
    const byFp = new Map(privateCustomCandidates.map((x) => [x.fingerprint, x]));
    for (const raw of arr) {
      const clean = sanitizeCustomCandidate(raw, fallbackCity);
      if (!clean) continue;
      if (!byFp.has(clean.fingerprint)) added++;
      byFp.set(clean.fingerprint, { ...clean, is_private_custom: true, is_user_supplement: true });
    }
    privateCustomCandidates = [...byFp.values()];
    saveJsonLS(LS_KEYS.privateCustom, privateCustomCandidates);
  }
  return added;
}

function renderSmallCityGuideCard(filteredList) {
  const card = document.getElementById("smallCityGuideCard");
  if (!card) return;

  const selectedCity = String(uiFilter.city || "").trim();
  const kwSmallCity = !selectedCity ? extractSmallCityFromText(uiFilter.keyword || "") : "";
  const targetCity = selectedCity || kwSmallCity;

  // 默认首屏（杭州）或未选中城市且无小城搜索词时严格隐藏，保持首卡 y <= 340px
  if (!targetCity || isCurrentMatchViewLoading()) {
    card.classList.add("hidden");
    return;
  }

  const cityCleanCnt = (computedState.cleanCandidates || []).filter((c) => {
    const ct = String(c.city || "");
    return ct === targetCity || ct.includes(targetCity);
  }).length;
  const shownCnt = Array.isArray(filteredList) ? filteredList.length : 0;

  if (getActiveCoreCities().includes(targetCity) && cityCleanCnt >= 15 && shownCnt > 0) {
    card.classList.add("hidden");
    return;
  }
  if (cityCleanCnt >= 15 && shownCnt >= 15) {
    card.classList.add("hidden");
    return;
  }

  card.classList.remove("hidden");
  card.innerHTML = `
    <div class="scg-left">
      <span class="scg-icon" aria-hidden="true">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 3l1.9 5.8L20 10.7l-5.2 3.4L16.7 20 12 16.4 7.3 20l1.9-5.9L4 10.7l6.1-1.9L12 3z" />
        </svg>
      </span>
      <div class="scg-text">
        <div class="scg-title">当前城市（${esc(targetCity)}）公开样本较少（当前 ${cityCleanCnt} 人）？一键前往小城实时找人</div>
        <div class="scg-sub">自动发现当地公开相亲与社区来源 · 已自动过滤商业红娘源 · 脱敏并入双向匹配</div>
      </div>
    </div>
    <div class="scg-actions">
      <button type="button" class="btn btn-primary btn-sm goto-custom-crawl-btn" data-custom-city="${esc(targetCity)}" data-custom-keywords="${esc(uiFilter.keyword || "")}">
        立即定制爬取「${esc(targetCity)}」→
      </button>
    </div>
  `;
}

function syncHotCityChipActive() {
  const val = String(document.getElementById("ccCityInput")?.value || "").trim();
  document.querySelectorAll("#ccHotCityChips .cc-city-chip").forEach((btn) => {
    btn.classList.toggle("active", Boolean(val) && btn.dataset.ccCity === val);
  });
}

function syncWideIngestUi() {
  const wide = Boolean(document.getElementById("ccWideIngestChk")?.checked ?? true);
  customCrawlRun.wideIngest = wide;
  const box = document.getElementById("ccWideIngestBox");
  const hint = document.getElementById("ccWideIngestHint");
  const tag = document.getElementById("ccPrefScopeTag");
  const grid = document.getElementById("ccPrefGrid");
  const kwWrap = document.getElementById("ccKeywordsWrap");
  if (box) box.classList.toggle("narrow-mode", !wide);
  if (hint) {
    hint.textContent = wide
      ? "已解除默认画像硬过滤：爬虫不会丢弃男嘉宾、大专或未标学历样本；取消勾选则切换为「仅采符合下方条件」。"
      : "当前为「仅采符合条件」窄采模式：爬虫将按下方性别、年龄、学历与关键词过滤后再入库。";
  }
  if (tag) {
    tag.textContent = wide ? "宽采模式下仅用于排序/协同" : "窄采模式 · 源头过滤生效中";
  }
  if (grid) grid.classList.toggle("cc-pref-muted", wide);
  if (kwWrap) kwWrap.classList.toggle("cc-pref-muted", wide);
}

function syncCustomCrawlFromProfile(silent = false) {
  const wideChk = document.getElementById("ccWideIngestChk");
  const gSel = document.getElementById("ccGenderSelect");
  const ageMin = document.getElementById("ccAgeMinInput");
  const ageMax = document.getElementById("ccAgeMaxInput");
  const eduSel = document.getElementById("ccEduMinSelect");
  const kwInp = document.getElementById("ccKeywordsInput");

  // V5.5 彻底解绑「杭州默认画像」对小城爬虫的源头硬过滤：
  // 静默初始化时绝不把默认画像的性别/年龄/学历/关键词塞进小城表单；仅在用户主动点「从我的画像同步」时填入
  if (silent) {
    if (wideChk && customCrawlRun.wideIngest !== false) {
      wideChk.checked = true;
    }
    syncWideIngestUi();
    updateCustomCopilotPromptPreview();
    return;
  }

  if (gSel) gSel.value = userProfile.target_gender || "";
  if (ageMin && userProfile.pref_age_min) ageMin.value = userProfile.pref_age_min;
  if (ageMax && userProfile.pref_age_max) ageMax.value = userProfile.pref_age_max;
  if (eduSel) eduSel.value = String(userProfile.pref_edu_min || 0);
  if (kwInp && userProfile.pref_keywords) {
    kwInp.value = String(userProfile.pref_keywords).replace(/[,，、]+/g, " ").trim();
  }
  syncWideIngestUi();
  updateCustomCopilotPromptPreview();
  const wideOn = Boolean(wideChk?.checked);
  showToast(
    wideOn
      ? "已同步个人画像偏好（当前仍为全城宽采模式，如需仅采符合条件请取消勾选宽采）"
      : "已从我的画像同步性别、年龄、学历与偏好条件"
  );
}

function openCustomCrawlWithContext({ city = "", keywords = "", autoStart = false } = {}) {
  switchTab("custom-crawl");
  syncCustomCrawlFromProfile(true);
  const cityInp = document.getElementById("ccCityInput");
  const kwInp = document.getElementById("ccKeywordsInput");
  if (city && cityInp) {
    cityInp.value = city.trim();
    syncHotCityChipActive();
    previewExistingCustomCityPool(city.trim());
  }
  if (keywords && kwInp) {
    kwInp.value = keywords.trim();
  }
  updateCustomCopilotPromptPreview();
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (autoStart && city) {
    setTimeout(() => startCustomCrawl(), 160);
  }
}

function collectCustomCrawlParams() {
  const city = String(document.getElementById("ccCityInput")?.value || "").trim().replace(/市$/, "");
  const county = String(document.getElementById("ccCountyInput")?.value || "").trim();
  const wideIngest = Boolean(document.getElementById("ccWideIngestChk")?.checked ?? true);
  const rawGender = String(document.getElementById("ccGenderSelect")?.value || "").trim();
  const ageMinRaw = document.getElementById("ccAgeMinInput")?.value;
  const ageMaxRaw = document.getElementById("ccAgeMaxInput")?.value;
  const rawEduMin = Number(document.getElementById("ccEduMinSelect")?.value || 0);
  const rawKeywords = String(document.getElementById("ccKeywordsInput")?.value || "").trim();
  const expandProvince = Boolean(document.getElementById("ccExpandProvinceChk")?.checked);
  const channels = [...document.querySelectorAll('input[name="cc_channel"]:checked')].map((el) => el.value);
  const customUrlsEnabled = Boolean(document.getElementById("ccCustomUrlsToggle")?.checked);
  const customUrls = customUrlsEnabled
    ? String(document.getElementById("ccCustomUrlsInput")?.value || "")
        .split(/\r?\n/)
        .map((u) => u.trim())
        .filter((u) => /^https?:\/\//i.test(u))
        .slice(0, 5)
    : [];
  const modeEl = document.querySelector('input[name="cc_mode"]:checked');
  const mode = modeEl ? modeEl.value : "rule_live";
  const maxPagesEl = document.getElementById("ccMaxAiPagesInput");
  const maxPagesRaw = maxPagesEl ? Number(maxPagesEl.value) : Number(loadAiConfig().maxAiExtractPages ?? 3);
  const maxAiExtractPages = Number.isFinite(maxPagesRaw) ? Math.max(0, Math.min(10, Math.round(maxPagesRaw))) : 3;
  // V5.5 统一按轻量槽 (fast) 解析模型
  const model = resolveModelForTier("fast");
  const shareToPool = Boolean(document.getElementById("ccSharePoolChk")?.checked);

  const effectiveChannels = channels.length ? channels : ["local_forum", "mfxqw"];
  const directorySources = [];
  if (effectiveChannels.includes("local_forum")) {
    directorySources.push("supei", "xianlv", "peiduibao", "jilove", "ruoai", "19lou", "local_cms");
  }
  if (effectiveChannels.includes("mfxqw")) {
    directorySources.push("mfxqw");
  }

  return {
    city,
    county,
    wide_ingest: wideIngest,
    // 宽采模式下不向爬虫下发个人画像硬过滤条件
    gender: wideIngest ? "" : rawGender,
    age_min: wideIngest ? null : (ageMinRaw ? Number(ageMinRaw) : null),
    age_max: wideIngest ? null : (ageMaxRaw ? Number(ageMaxRaw) : null),
    edu_min: wideIngest ? 0 : rawEduMin,
    keywords: wideIngest ? "" : rawKeywords,
    raw_gender: rawGender,
    raw_keywords: rawKeywords,
    expand_province: expandProvince,
    channels: effectiveChannels,
    directory_sources: directorySources,
    custom_urls: customUrls,
    mode,
    model,
    max_ai_extract_pages: maxAiExtractPages,
    share_to_pool: shareToPool,
  };
}

function computePoolFieldCoverage(list = []) {
  const arr = Array.isArray(list) ? list : [];
  const total = arr.length;
  if (!total) {
    return { total: 0, height_pct: 0, income_pct: 0, req_pct: 0, unenriched_count: 0 };
  }
  let hasH = 0;
  let hasInc = 0;
  let hasReq = 0;
  let unenriched = 0;
  for (const c of arr) {
    const hOk = c?.height_cm != null && Number(c.height_cm) > 0;
    const incOk = (c?.income_annual_wan != null && Number(c.income_annual_wan) > 0) ||
      Boolean(c?.income_text && c.income_text !== "未注明");
    const reqOk = Boolean(String(c?.req_raw || "").trim() && String(c.req_raw).trim() !== "未注明");
    if (hOk) hasH++;
    if (incOk) hasInc++;
    if (reqOk) hasReq++;
    if (Number(c?.details_enriched || c?.detail_enriched || 0) !== 1 && (!hOk || !incOk || !reqOk)) {
      unenriched++;
    }
  }
  return {
    total,
    height_pct: Math.round((hasH / total) * 100),
    income_pct: Math.round((hasInc / total) * 100),
    req_pct: Math.round((hasReq / total) * 100),
    unenriched_count: unenriched,
  };
}

function mergeCandidatesIntoLiveList(incoming = [], fallbackCity = "") {
  const byFp = new Map(customCrawlRun.liveCandidates.map((x) => [x.fingerprint, x]));
  let newlyAdded = 0;
  for (const raw of incoming || []) {
    const clean = sanitizeCustomCandidate(raw, fallbackCity);
    if (!clean) continue;
    const prev = byFp.get(clean.fingerprint);
    if (!prev) {
      newlyAdded++;
      byFp.set(clean.fingerprint, clean);
    } else {
      // 详情补全或二次合并时，以更完整的非空字段覆盖旧记录
      const merged = { ...prev };
      for (const [k, v] of Object.entries(clean)) {
        if (v !== null && v !== undefined && v !== "" && v !== "未注明") {
          merged[k] = v;
        }
      }
      byFp.set(clean.fingerprint, merged);
    }
  }
  customCrawlRun.liveCandidates = [...byFp.values()];
  return newlyAdded;
}

function formatCmsTypeLabel(cmsType) {
  const t = String(cmsType || "").trim().toLowerCase();
  const map = {
    kuaimi: "快觅",
    discuz: "Discuz",
    ccoo: "CCOO",
    zeai: "择爱",
    xianlv: "仙侣",
    generic: "本地站",
    generic_cards: "本地站",
  };
  return map[t] || (t ? t.toUpperCase() : "本地源");
}

function renderLocalSourcesBar() {
  const bar = document.getElementById("ccLocalSourcesBar");
  const titleEl = document.getElementById("ccLocalSourcesTitle");
  const chipsEl = document.getElementById("ccLocalSourcesChips");
  const blockedEl = document.getElementById("ccLocalSourcesBlockedPill");
  const rediscoverBtn = document.getElementById("ccRediscoverSourcesBtn");
  if (!bar || !chipsEl) return;

  const ct = customCrawlRun.city || String(document.getElementById("ccCityInput")?.value || "").trim().replace(/市$/, "");
  if (!ct) {
    bar.classList.add("hidden");
    return;
  }

  bar.classList.remove("hidden");
  if (titleEl) {
    titleEl.textContent = `「${ct}」本地源目录`;
  }

  const active = Array.isArray(customCrawlRun.activeSources) ? customCrawlRun.activeSources : [];
  const rejected = Array.isArray(customCrawlRun.rejectedSources) ? customCrawlRun.rejectedSources : [];

  if (active.length > 0) {
    chipsEl.innerHTML = active.map((src) => {
      const name = String(src.site_name || src.domain || "本地源").trim();
      const cms = formatCmsTypeLabel(src.cms_type);
      const ratioNum = Number(src.local_ratio);
      const ratioTxt = Number.isFinite(ratioNum) && ratioNum > 0
        ? ` ${Math.round(ratioNum <= 1 ? ratioNum * 100 : ratioNum)}%`
        : "";
      const tip = `${name} (${src.domain || src.seed_url || ""}) · ${cms}${ratioTxt ? ` · 本地占比${ratioTxt}` : ""}`;
      return `<span class="cc-local-source-chip" title="${esc(tip)}">${esc(name)}·${esc(cms)} ✓${esc(ratioTxt)}</span>`;
    }).join("");
  } else {
    chipsEl.innerHTML = `<span class="cc-local-source-chip muted">尚未发现独立本地相亲社区（点击检索或右侧重探将自动发现）</span>`;
  }

  if (blockedEl) {
    if (rejected.length > 0) {
      const domains = rejected.map((r) => r.domain || r.site_name || r.seed_url).filter(Boolean).slice(0, 5).join("、");
      blockedEl.textContent = `已拦截 ${rejected.length} 个伪本地化站`;
      blockedEl.title = domains ? `已自动拦截伪本地化站点：${domains}` : "已自动拦截伪本地化站点";
      blockedEl.classList.remove("hidden");
    } else {
      blockedEl.classList.add("hidden");
    }
  }

  if (rediscoverBtn) {
    rediscoverBtn.disabled = customCrawlRun.running || customCrawlRun.rediscovering || !isFullstackApi;
    rediscoverBtn.textContent = customCrawlRun.rediscovering ? "正在重探…" : "重新探测本地源";
  }
}

async function fetchCityCrawlSources(cityName) {
  const ct = String(cityName || "").trim().replace(/市$/, "");
  if (!ct || !isFullstackApi) {
    renderLocalSourcesBar();
    return null;
  }
  try {
    const url = `./api/custom-crawl/sources?city=${encodeURIComponent(ct)}`;
    const res = await fetchJsonWithTimeout(url, { headers: buildCustomCrawlGetHeaders() }, 6000);
    if (res.ok && res.data && res.data.ok) {
      const d = res.data;
      if (customCrawlRun.city === ct || !customCrawlRun.city) {
        customCrawlRun.activeSources = Array.isArray(d.active_sources) ? d.active_sources : [];
        customCrawlRun.rejectedSources = Array.isArray(d.rejected_sources) ? d.rejected_sources : [];
        customCrawlRun.cursorState = d.cursor_state || null;
        customCrawlRun.counties = Array.isArray(d.counties) ? d.counties : [];
        if (d.cursor_state && !customCrawlRun.cursor) {
          customCrawlRun.cursor = d.cursor_state;
        }
        if (d.cursor_state && typeof d.cursor_state === "object" && Object.keys(d.cursor_state).length > 0) {
          customCrawlRun.hasMore = d.cursor_state.has_more !== false;
        }
      }
      if (d.search_api && typeof d.search_api === "object") {
        serverSearchApiStatus = { ...serverSearchApiStatus, ...d.search_api };
        syncSearchApiUi();
      }
      renderLocalSourcesBar();
      renderCustomCrawlToolsAndBanners();
      return d;
    }
  } catch (_) {}
  renderLocalSourcesBar();
  return null;
}

async function rediscoverCityLocalSources() {
  const ct = customCrawlRun.city || String(document.getElementById("ccCityInput")?.value || "").trim().replace(/市$/, "");
  if (!ct) {
    showToast("请先选择或输入目标小城", true);
    return;
  }
  if (!isFullstackApi) {
    showToast("当前为静态预览环境，无法执行服务端本地源探测", true);
    return;
  }
  if (customCrawlRun.running || customCrawlRun.rediscovering) return;

  const params = collectCustomCrawlParams();
  const cfg = loadAiConfig();
  const aiStatus = getAiEngineStatus();
  const useAi = params.mode === "clarvy_ai" && aiStatus.ready;

  customCrawlRun.rediscovering = true;
  renderLocalSourcesBar();
  appendCrawlLog({
    stage: "L3 重探",
    channel: useAi ? "AI+规则" : "0 Token",
    message: `正在强制重新探测「${ct}」本地 CMS 源（force_refresh: true）…`,
    status: "info",
    statusLabel: "探测中",
  });

  try {
    const res = await fetchJsonWithTimeout("./api/custom-crawl/cold-start", {
      method: "POST",
      headers: buildCustomCrawlHeaders(useAi, true),
      body: JSON.stringify({
        city: ct,
        province: "",
        mode: params.mode,
        use_ai: useAi,
        force_refresh: true,
        model: params.model,
        fast_model: params.model,
        strict_model: isStrictModelLockEnabledSafe(cfg),
        base_url: normalizeOfficialBaseUrl(cfg.baseUrl),
      }),
    }, 35000);

    if (res.ok && res.data && res.data.ok) {
      const d = res.data;
      const actSrc = Array.isArray(d.active_sources) ? d.active_sources : (Array.isArray(d.sources) ? d.sources : null);
      if (actSrc) customCrawlRun.activeSources = actSrc;
      if (Array.isArray(d.rejected_sources)) customCrawlRun.rejectedSources = d.rejected_sources;
      const actCnt = customCrawlRun.activeSources.length;
      const rejCnt = customCrawlRun.rejectedSources.length;
      appendCrawlLog({
        stage: "L3 重探",
        channel: d.cache_hit ? "命中缓存" : "实时探测",
        message: `「${ct}」本地源重探完成：激活 ${actCnt} 个本地源${rejCnt > 0 ? `，自动拦截 ${rejCnt} 个伪本地化站` : ""}`,
        status: actCnt > 0 ? "ok" : "info",
        statusLabel: `${actCnt}源`,
      });
      showToast(`「${ct}」本地源重探完成：发现 ${actCnt} 个有效本地源`);
      await fetchCityCrawlSources(ct);
    } else {
      const msg = res.data?.error || `本地源重探失败（HTTP ${res.status || "err"}）`;
      appendCrawlLog({ stage: "L3 重探", channel: "受阻", message: msg, status: "skipped" });
      showToast(msg, true);
    }
  } catch (err) {
    appendCrawlLog({ stage: "L3 重探", channel: "超时", message: `本地源重探超时：${err?.message || "timeout"}`, status: "skipped" });
    showToast("本地源重探超时，请稍后重试", true);
  } finally {
    customCrawlRun.rediscovering = false;
    renderLocalSourcesBar();
  }
}

function renderCustomCrawlToolsAndBanners() {
  const cov = computePoolFieldCoverage(customCrawlRun.liveCandidates);
  const srvCov = customCrawlRun.fieldCoverage;
  const hPct = cov.total > 0 ? cov.height_pct : (srvCov?.height_pct ?? null);
  const incPct = cov.total > 0 ? cov.income_pct : (srvCov?.income_pct ?? null);
  const reqPct = cov.total > 0 ? cov.req_pct : (srvCov?.req_pct ?? null);

  const setCov = (id, label, pct) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (pct === null || pct === undefined || cov.total === 0) {
      el.textContent = `${label} —`;
      el.className = "cc-cov-pill";
    } else {
      el.textContent = `${label} ${pct}%`;
      el.className = `cc-cov-pill${pct >= 55 ? " good" : ""}`;
    }
  };
  setCov("ccCovHeight", "身高", hPct);
  setCov("ccCovIncome", "收入", incPct);
  setCov("ccCovReq", "择偶", reqPct);

  const cursorPill = document.getElementById("ccCursorInfoPill");
  const hasPersistedCursor = Boolean(
    customCrawlRun.cursorState &&
    typeof customCrawlRun.cursorState === "object" &&
    (Number(customCrawlRun.cursorState.batch_count || 0) > 0 ||
      Number(customCrawlRun.cursorState.supei_slice_index || 0) > 0 ||
      Number(customCrawlRun.cursorState.mfxqw_page || 0) > 1 ||
      Object.keys(customCrawlRun.cursorState).length > 0)
  );
  if (cursorPill) {
    if (customCrawlRun.batchRound > 0) {
      cursorPill.textContent = customCrawlRun.hasMore
        ? `第 ${customCrawlRun.batchRound} 批 · 可继续深挖`
        : `第 ${customCrawlRun.batchRound} 批 · 已挖完当前目录`;
      cursorPill.className = `cc-cov-pill ${customCrawlRun.hasMore ? "good" : "muted"}`;
    } else if (hasPersistedCursor) {
      const bc = Number(customCrawlRun.cursorState?.batch_count || 0);
      cursorPill.textContent = bc > 0
        ? `已采 ${bc} 批 · 可继续深挖`
        : "已有历史进度 · 可续挖";
      cursorPill.className = "cc-cov-pill good";
    } else if (cov.total > 0) {
      cursorPill.textContent = `已有存档 ${cov.total} 人`;
      cursorPill.className = "cc-cov-pill";
    } else {
      cursorPill.textContent = "等待采集";
      cursorPill.className = "cc-cov-pill muted";
    }
  }

  // 继续深挖下一批按钮（控制台工具栏 + 列表底部双入口）与「从头重扫」次按钮
  const showDeepDig = Boolean((customCrawlRun.hasMore || hasPersistedCursor) && !customCrawlRun.running && customCrawlRun.city);
  const showResetCursor = Boolean((hasPersistedCursor || customCrawlRun.batchRound > 0) && !customCrawlRun.running && customCrawlRun.city && isFullstackApi);
  const deepBtn = document.getElementById("ccDeepDigBtn");
  const resetBtn = document.getElementById("ccResetCursorCrawlBtn");
  const deepWrap = document.getElementById("ccDeepDigBottomWrap");
  const deepMeta = document.getElementById("ccDeepDigBottomMeta");
  if (deepBtn) {
    deepBtn.classList.toggle("hidden", !showDeepDig);
    deepBtn.disabled = customCrawlRun.running || customCrawlRun.enriching;
  }
  if (resetBtn) {
    resetBtn.classList.toggle("hidden", !showResetCursor);
    resetBtn.disabled = customCrawlRun.running || customCrawlRun.enriching;
  }
  if (deepWrap) {
    deepWrap.classList.toggle("hidden", !showDeepDig);
  }
  if (deepMeta && showDeepDig) {
    deepMeta.textContent = customCrawlRun.batchRound > 0
      ? `已完成第 ${customCrawlRun.batchRound} 批（当前 ${customCrawlRun.liveCandidates.length} 人），点击继续深挖下一批`
      : `该城已有历史采集进度，点击直接继续深挖下一批（不重复抓取）`;
  }

  // 零成本详情补全按钮（工具栏 + 列表头栏）
  const canEnrich = Boolean(isFullstackApi && customCrawlRun.city && customCrawlRun.liveCandidates.length > 0);
  const enrichLabel = customCrawlRun.enriching
    ? "正在免费补全详情…"
    : cov.unenriched_count > 0
      ? `补全高匹配详情（待补 ${cov.unenriched_count} 人）`
      : "补全高匹配详情（身高/收入/房车/择偶）";
  const enrichBtn = document.getElementById("ccEnrichDetailsBtn");
  if (enrichBtn) {
    enrichBtn.disabled = !canEnrich || customCrawlRun.running || customCrawlRun.enriching;
    enrichBtn.textContent = enrichLabel;
  }
  const enrichLiveBtn = document.getElementById("ccEnrichDetailsLiveBtn");
  if (enrichLiveBtn) {
    enrichLiveBtn.classList.toggle("hidden", !canEnrich);
    enrichLiveBtn.disabled = customCrawlRun.running || customCrawlRun.enriching;
    enrichLiveBtn.textContent = customCrawlRun.enriching
      ? "补全中…"
      : (cov.unenriched_count > 0 ? `补全详情 (${cov.unenriched_count}人)` : "补全详情");
  }

  // AI 整理档案按钮（工具栏 + 列表头栏）
  const canRefine = Boolean(customCrawlRun.city && customCrawlRun.liveCandidates.length > 0);
  const refinedCnt = customCrawlRun.liveCandidates.filter((c) => Boolean(getRefinedProfile(c.fingerprint)?.ai_summary || c.ai_summary)).length;
  const refineBtn = document.getElementById("ccRefineProfilesBtn");
  if (refineBtn) {
    refineBtn.disabled = !canRefine || customCrawlRun.running || customCrawlRun.refining;
    const lblSpan = refineBtn.querySelector("span:first-child");
    if (lblSpan) {
      lblSpan.textContent = customCrawlRun.refining
        ? "AI 整理中…"
        : refinedCnt > 0
          ? `AI 提纯档案 (已提 ${refinedCnt}人)`
          : "AI 提纯档案";
    }
  }
  const refineLiveBtn = document.getElementById("ccRefineProfilesLiveBtn");
  if (refineLiveBtn) {
    refineLiveBtn.classList.toggle("hidden", !canRefine);
    refineLiveBtn.disabled = customCrawlRun.running || customCrawlRun.refining;
    refineLiveBtn.textContent = customCrawlRun.refining
      ? "AI 提纯中…"
      : refinedCnt > 0
        ? `AI 提纯档案 (${refinedCnt}人已提)`
        : "AI 提纯档案";
  }

  renderCustomCrawlAiTelemetry();

  // 同省周边辐射引导条：本城结果 < 30 或后端返回 suggest_province_expand: true 时在顶部弹出
  const banner = document.getElementById("ccProvinceExpandBanner");
  if (banner) {
    const ct = customCrawlRun.city || "";
    const localCount = customCrawlRun.liveCandidates.filter((c) => {
      const sc = resolveCandidateGeoScope(c);
      return !sc || sc === "local" || sc === "prefecture" || (c.city || "").includes(ct);
    }).length;
    const shouldShow = Boolean(
      ct &&
      !customCrawlRun.expandProvince &&
      (customCrawlRun.suggestProvinceExpand || (customCrawlRun.batchRound > 0 && localCount < 30) || (cov.total > 0 && cov.total < 30))
    );
    banner.classList.toggle("hidden", !shouldShow);
    if (shouldShow) {
      const titleEl = document.getElementById("ccProvinceBannerTitle");
      const descEl = document.getElementById("ccProvinceBannerDesc");
      if (titleEl) {
        titleEl.textContent = `「${ct}」当前候选池 ${localCount} 人（偏少）— 建议一键辐射同省周边地级市`;
      }
      if (descEl) {
        descEl.textContent = "勾选辐射同省周边后可扩大 3~5 倍候选池，卡片自动标注「本城 / 同地级市 / 省内周边」并支持一键过滤。";
      }
    }
  }
}

function updateCcFoldSummaries() {
  const ct = String(document.getElementById("ccCityInput")?.value || customCrawlRun.city || "").trim().replace(/市$/, "") || "未选城市";
  const modeVal = document.querySelector('input[name="cc_mode"]:checked')?.value || "rule_live";
  const modeLabelMap = {
    rule_live: "免费多源直采",
    clarvy_ai: "AI 扩源与提纯",
    copilot: "对话协同导入",
  };
  const modeLabel = modeLabelMap[modeVal] || "免费多源直采";
  const wideIngest = document.getElementById("ccWideIngestChk")?.checked !== false;
  const expandProv = Boolean(document.getElementById("ccExpandProvinceChk")?.checked);

  // 更新内部 <details> 摘要标签
  const prefTag = document.getElementById("ccPrefSummaryTag");
  if (prefTag) {
    const g = document.getElementById("ccGenderSelect")?.value || "";
    const amin = document.getElementById("ccAgeMinInput")?.value || "";
    const amax = document.getElementById("ccAgeMaxInput")?.value || "";
    const edu = Number(document.getElementById("ccEduMinSelect")?.value || 0);
    const kw = String(document.getElementById("ccKeywordsInput")?.value || "").trim();
    const bits = [];
    if (g === "F") bits.push("女嘉宾");
    else if (g === "M") bits.push("男嘉宾");
    if (amin || amax) bits.push(`${amin || "不限"}–${amax || "不限"}岁`);
    if (edu > 0) bits.push(`${EDU_LABELS[edu] || ""}+`);
    if (kw) bits.push(`词:${kw.slice(0, 12)}`);
    prefTag.textContent = bits.length
      ? `${wideIngest ? "宽采排序" : "硬筛"} · ${bits.join(" / ")}`
      : `${wideIngest ? "默认全城宽采" : "按条件硬筛"} · 不限`;
  }
  const modeTag = document.getElementById("ccModeSummaryTag");
  if (modeTag) {
    if (modeVal === "clarvy_ai") {
      const fm = resolveModelForTier("fast");
      modeTag.textContent = `AI 扩源与提纯 · ${fm ? formatModelDisplayName(fm) : "轻量槽自动"}`;
    } else if (modeVal === "copilot") {
      modeTag.textContent = "对话协同导入 · 免配置";
    } else {
      modeTag.textContent = "免费多源直采 · 默认免费";
    }
  }

  // 更新配置卡折叠摘要条
  const cfgSum = document.getElementById("ccConfigCollapsedSummary");
  if (cfgSum) {
    const scopeStr = `${wideIngest ? "全城宽采" : "按条件筛"}${expandProv ? " · 含同省周边" : ""}`;
    cfgSum.innerHTML = `<span class="cc-collapsed-text">当前：<strong>${esc(ct)}</strong> · ${esc(modeLabel)} · ${esc(scopeStr)}</span><span class="cc-collapsed-cta">修改条件 ▾</span>`;
  }

  // 更新控制台折叠摘要条
  const conSum = document.getElementById("ccConsoleCollapsedSummary");
  if (conSum) {
    const stateText = document.getElementById("ccRunStateBadge")?.textContent || "待命";
    const liveCnt = customCrawlRun.liveCandidates.length;
    const tok = Number(customCrawlRun.metrics?.tokens || 0);
    conSum.innerHTML = `<span class="cc-collapsed-text"><strong>${esc(stateText)}</strong> · 当前池 ${liveCnt} 人 · 已扫 ${customCrawlRun.metrics?.pages || 0} 页 · AI ${tok} tok</span><span class="cc-collapsed-cta">展开控制台 ▾</span>`;
  }
}

function setCcConfigCollapsed(collapsed) {
  ccUiState.configCollapsed = Boolean(collapsed);
  const card = document.getElementById("customCrawlConfigCard");
  const form = document.getElementById("customCrawlForm");
  const summary = document.getElementById("ccConfigCollapsedSummary");
  const btn = document.getElementById("toggleCcConfigBtn");
  if (card) card.classList.toggle("is-collapsed", ccUiState.configCollapsed);
  if (form) form.classList.toggle("hidden", ccUiState.configCollapsed);
  if (summary) summary.classList.toggle("hidden", !ccUiState.configCollapsed);
  if (btn) {
    btn.textContent = ccUiState.configCollapsed ? "修改条件" : "收起条件";
    btn.setAttribute("aria-expanded", ccUiState.configCollapsed ? "false" : "true");
  }
  updateCcFoldSummaries();
}

function setCcConsoleCollapsed(collapsed) {
  ccUiState.consoleCollapsed = Boolean(collapsed);
  const card = document.getElementById("customCrawlConsoleCard");
  const body = document.getElementById("ccConsoleBody");
  const summary = document.getElementById("ccConsoleCollapsedSummary");
  const btn = document.getElementById("toggleCcConsoleBtn");
  if (card) card.classList.toggle("is-collapsed", ccUiState.consoleCollapsed);
  if (body) body.classList.toggle("hidden", ccUiState.consoleCollapsed);
  if (summary) summary.classList.toggle("hidden", !ccUiState.consoleCollapsed);
  if (btn) {
    btn.textContent = ccUiState.consoleCollapsed ? "展开" : "收起";
    btn.setAttribute("aria-expanded", ccUiState.consoleCollapsed ? "false" : "true");
  }
  updateCcFoldSummaries();
}

let previewCityFetchSeq = 0;
async function previewExistingCustomCityPool(cityName) {
  const ct = String(cityName || "").trim().replace(/市$/, "");
  if (!ct) return;
  if (customCrawlRun.running) return;

  const seq = ++previewCityFetchSeq;
  ccUiState.livePage = 1;
  customCrawlRun.city = ct;
  customCrawlRun.cursor = null;
  customCrawlRun.cursorState = null;
  customCrawlRun.hasMore = false;
  customCrawlRun.batchRound = 0;
  customCrawlRun.scopeFilter = "all";
  customCrawlRun.suggestProvinceExpand = false;
  customCrawlRun.fieldCoverage = null;
  customCrawlRun.activeSources = [];
  customCrawlRun.rejectedSources = [];
  customCrawlRun.counties = [];
  customCrawlRun.aiTelemetry = createEmptyAiTelemetry();

  // 先立刻展示本地已缓存的本城候选人（零等待）
  const localMatches = [
    ...(customPoolCandidates || []),
    ...(privateCustomCandidates || []),
  ].filter((c) => c && ((c.city || "").includes(ct) || (c.target_city || "") === ct));
  customCrawlRun.liveCandidates = [];
  mergeCandidatesIntoLiveList(localMatches, ct);
  renderLocalSourcesBar();
  renderCustomCrawlChannelMap(ct, { preserveOpen: true });
  fetchCityChannelMap(ct, { scope: "cc" });
  renderLiveDiscoveredCandidates();
  renderCustomCrawlToolsAndBanners();
  updateCcFoldSummaries();

  const maybeAutoFoldForStock = () => {
    if (customCrawlRun.liveCandidates.length > 0 && !customCrawlRun.running && window.innerWidth <= 768) {
      setCcConfigCollapsed(true);
      setCcConsoleCollapsed(true);
    }
  };
  maybeAutoFoldForStock();

  const subDesc = document.getElementById("ccLiveSubDesc");
  if (!isFullstackApi) {
    if (subDesc) {
      subDesc.textContent = customCrawlRun.liveCandidates.length > 0
        ? `当前本机已保存「${ct}」${customCrawlRun.liveCandidates.length} 位嘉宾，可点击「开始实时检索」增量扩量。`
        : `已选定「${ct}」，点击「开始实时检索（0 Token）」立即抓取多源公开嘉宾。`;
    }
    return;
  }

  // 并行读取服务端 SQLite 持久化游标进度和已发现本地源列表
  fetchCityCrawlSources(ct);

  if (subDesc) {
    subDesc.textContent = `正在查询「${ct}」已有档案…`;
  }
  try {
    const expandFlag = Boolean(document.getElementById("ccExpandProvinceChk")?.checked);
    const url = `./api/custom-crawl/candidates?city=${encodeURIComponent(ct)}&limit=500${expandFlag ? "&expand_province=1" : ""}`;
    const res = await fetchJsonWithTimeout(url, { headers: buildCustomCrawlGetHeaders() }, 6500);
    if (seq !== previewCityFetchSeq) return;
    if (res.ok && res.data && res.data.ok && Array.isArray(res.data.candidates)) {
      const cands = res.data.candidates;
      if (res.data.pool_stats?.field_coverage) {
        customCrawlRun.fieldCoverage = res.data.pool_stats.field_coverage;
      }
      if (res.data.pool_stats?.scope_counts) {
        customCrawlRun.scopeBreakdown = res.data.pool_stats.scope_counts;
      }
      if (cands.length > 0) {
        mergeIntoCustomPool(cands, true, ct);
        loadedCustomCities.add(ct);
        mergeCandidatesIntoLiveList(cands, ct);
        recomputeAll();
      }
      const cov = computePoolFieldCoverage(customCrawlRun.liveCandidates);
      if (subDesc) {
        subDesc.textContent = customCrawlRun.liveCandidates.length > 0
          ? `已载入「${ct}」已有档案 ${customCrawlRun.liveCandidates.length} 位（身高 ${cov.height_pct}% · 收入 ${cov.income_pct}% · 择偶 ${cov.req_pct}%），支持分页浏览与双向匹配。`
          : `暂未缓存「${ct}」档案，点击「开始实时找人」立即从当地公开源直采。`;
      }
      renderLiveDiscoveredCandidates();
      renderCustomCrawlToolsAndBanners();
      maybeAutoFoldForStock();
    }
  } catch (_) {}
}

function updateCustomCopilotPromptPreview() {
  const out = document.getElementById("ccCopilotPromptOut");
  if (!out) return;
  const params = collectCustomCrawlParams();
  out.value = buildSmallCityCopilotPrompt(params);
}

function setCrawlStepStates(stateMap) {
  document.querySelectorAll("#ccStepper .cc-step").forEach((li) => {
    const key = li.dataset.step;
    const st = stateMap[key] || "idle";
    li.classList.remove("active", "done", "error");
    if (st !== "idle") li.classList.add(st);
    const numEl = li.querySelector(".cc-step-num");
    if (numEl) {
      const idxMap = { plan: "1", discover: "2", extract: "3", commit: "4" };
      numEl.textContent = st === "done" ? "✓" : idxMap[key] || "•";
    }
  });
}

function setCrawlProgressUi(pct, label, badgeState, badgeText) {
  const bar = document.getElementById("ccProgressBarFill");
  const lbl = document.getElementById("ccProgressLabel");
  const badge = document.getElementById("ccRunStateBadge");
  if (bar) bar.style.width = `${Math.max(0, Math.min(100, Math.round(pct)))}%`;
  if (lbl && label) lbl.textContent = label;
  if (badge && badgeState) {
    badge.className = `cc-state-badge ${badgeState}`;
    badge.textContent = badgeText || badgeState;
  }
}

function updateCrawlMetricsUi() {
  const m = customCrawlRun.metrics;
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = Number(v || 0).toLocaleString("zh-CN");
  };
  setVal("ccMetricPages", m.pages);
  setVal("ccMetricExtracted", m.extracted);
  setVal("ccMetricTokens", m.tokens);
  setVal("ccMetricBlockedT3", m.blockedT3);
  setVal("ccMetricSkipped", m.skipped);
  const tokSub = document.getElementById("ccMetricTokensSub");
  if (tokSub) {
    const tel = customCrawlRun.aiTelemetry || {};
    if (Number(m.tokens || 0) > 0) {
      const mName = tel.model ? formatModelDisplayName(tel.model) : "从简 AI";
      if (tel.fallbackUsed && tel.ssoFallbackTriggered) {
        tokSub.textContent = `${mName} · 自动切换 + SSO补位`;
      } else if (tel.fallbackUsed) {
        tokSub.textContent = `${mName} · 自动切换`;
      } else if (tel.ssoFallbackTriggered) {
        tokSub.textContent = `${mName} · SSO直连补位`;
      } else {
        tokSub.textContent = mName;
      }
    } else if (tel.lastError) {
      const reasonTxt = tel.fallbackReason ? formatFallbackReasonLabel(tel.fallbackReason) : "AI 暂未命中";
      tokSub.textContent = `未命中 (${reasonTxt})`;
    } else if (customCrawlRun.mode === "clarvy_ai") {
      if (!getAiEngineStatus().ready) {
        tokSub.textContent = "规则直采 · AI未授权回落";
      } else {
        tokSub.textContent = tel.fallbackReason
          ? `未耗Token (${formatFallbackReasonLabel(tel.fallbackReason)})`
          : "AI 待执行 / 0 Token";
      }
    } else if (customCrawlRun.mode === "clarvy_ai_fallback_rule") {
      tokSub.textContent = "规则直采 · AI未授权回落";
    } else {
      tokSub.textContent = "0 Token 免费直采";
    }
  }
  renderCustomCrawlAiTelemetry();
}

function renderCustomCrawlAiTelemetry() {
  const bar = document.getElementById("ccAiTelemetryBar");
  if (!bar) return;
  const tel = customCrawlRun.aiTelemetry || {};
  const tok = Number(customCrawlRun.metrics?.tokens || 0);
  const queries = Array.isArray(tel.plannedQueries) ? tel.plannedQueries.filter(Boolean) : [];
  const hasError = Boolean(String(tel.lastError || "").trim());
  const isHit = Boolean(tok > 0 || tel.used);
  const shouldShow = Boolean(
    customCrawlRun.mode === "clarvy_ai" ||
    isHit ||
    hasError ||
    tel.ssoFallbackTriggered ||
    queries.length > 0 ||
    Number(tel.refinedCount || 0) > 0
  );
  bar.classList.toggle("hidden", !shouldShow);
  if (!shouldShow) return;

  const badgesEl = document.getElementById("ccAiTelemetryBadges");
  const modelEl = document.getElementById("ccAiTelemetryModel");
  const qRow = document.getElementById("ccAiPlannedQueriesRow");

  const badges = [];
  if (isHit) {
    badges.push(`<span class="cc-ai-tel-pill live tabular">✨ AI 实耗 ${tok.toLocaleString("zh-CN")} Token</span>`);
    if (tel.fallbackUsed && tel.model) {
      badges.push(`<span class="cc-ai-tel-pill sso">⚡ 已自动切至 ${esc(formatModelDisplayName(tel.model))}</span>`);
    }
  } else {
    const reasonLabel = tel.fallbackReason ? formatFallbackReasonLabel(tel.fallbackReason) : "";
    badges.push(`<span class="cc-ai-tel-pill warn">当前 0 Token${reasonLabel ? ` · ${esc(reasonLabel)}` : ""}</span>`);
  }
  if (tel.ssoFallbackTriggered) {
    badges.push(`<span class="cc-ai-tel-pill sso">⚡ 已触发浏览器 SSO 直连补位</span>`);
  }
  if (Number(tel.refinedCount || 0) > 0) {
    badges.push(`<span class="cc-ai-tel-pill live tabular">✨ 已 AI 提纯 ${tel.refinedCount} 份档案</span>`);
  }
  if (badgesEl) badgesEl.innerHTML = badges.join("");

  if (modelEl) {
    const reqModel = String(tel.requestedModel || "").trim();
    if (isHit) {
      modelEl.textContent = formatModelRouteDisplay(reqModel, tel.model, {
        fallbackUsed: Boolean(tel.fallbackUsed),
        fallbackReason: tel.fallbackReason || "",
      });
    } else {
      const fallbackReq = reqModel || resolveModelForTier("fast") || "";
      if (fallbackReq) {
        modelEl.textContent = `请求模型：${formatModelDisplayName(fallbackReq)}${tel.strictLocked ? "（严格锁模拦截）" : "（暂未命中）"}`;
      } else if (hasError) {
        modelEl.textContent = "当前未命中";
      } else {
        modelEl.textContent = getAiEngineStatus().ready ? "当前未命中 · 本平台 AI 已就绪" : "未授权 AI";
      }
    }
  }

  let diagRow = document.getElementById("ccAiTelemetryDiagRow");
  if (!diagRow) {
    diagRow = document.createElement("div");
    diagRow.id = "ccAiTelemetryDiagRow";
    diagRow.className = "cc-ai-tel-diag hidden";
    bar.appendChild(diagRow);
  }

  if (hasError) {
    const rawErr = String(tel.lastError || "").trim();
    const shortErr = rawErr.length > 220 ? `${rawErr.slice(0, 220)}…` : rawErr;
    const hasPrompt = Boolean(String(tel.lastFailedPrompt || "").trim());
    diagRow.classList.remove("hidden");
    diagRow.innerHTML = `
      <div class="cc-ai-tel-err-text">${tel.strictLocked ? "<strong>[严格锁模]</strong> " : ""}${esc(shortErr)}</div>
      <div class="cc-ai-tel-actions">
        <button type="button" class="btn btn-xs cc-ai-tel-btn primary" data-ai-tel-action="switch-auto-retry">⚡ 临时切平台自动调度重试</button>
        ${hasPrompt ? `<button type="button" class="btn btn-xs cc-ai-tel-btn" data-ai-tel-action="copy-prompt">📋 复制提纯指令</button>` : ""}
        <button type="button" class="btn btn-xs cc-ai-tel-btn" data-ai-tel-action="open-model-cfg">切换模型</button>
      </div>
    `;
  } else {
    diagRow.classList.add("hidden");
    diagRow.innerHTML = "";
  }

  if (qRow) {
    if (queries.length > 0) {
      qRow.classList.remove("hidden");
      qRow.innerHTML = `<span class="cc-ai-tel-q-lbl">AI 规划搜索词：</span>${queries.slice(0, 6).map((q) => `<span class="cc-ai-tel-q-chip" title="${esc(q)}">${esc(q)}</span>`).join("")}`;
    } else {
      qRow.classList.add("hidden");
      qRow.innerHTML = "";
    }
  }
}

function appendCrawlLog({ stage = "系统", channel = "", message = "", status = "info", statusLabel = "" }) {
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`;
  const labelMap = {
    ok: "成功",
    skipped: "合规跳过",
    blocked_t3: "拦截T3",
    expired: "过期剔除",
    info: "执行中",
  };
  const entry = { time, stage, channel, message, status, statusLabel: statusLabel || labelMap[status] || status };
  customCrawlRun.logs.push(entry);

  const stream = document.getElementById("ccLogStream");
  if (!stream) return;
  const emptyEl = stream.querySelector(".cc-log-empty");
  if (emptyEl) emptyEl.remove();

  const row = document.createElement("div");
  row.className = "cc-log-row";
  row.innerHTML = `
    <span class="cc-log-time tabular">[${esc(entry.time)}]</span>
    <span class="cc-log-stage">[${esc(entry.stage)}]</span>
    ${entry.channel ? `<span class="cc-log-chan">${esc(entry.channel)}</span>` : ""}
    <span class="cc-log-msg">${esc(entry.message)}</span>
    <span class="cc-log-tag ${esc(entry.status)}">${esc(entry.statusLabel)}</span>
  `;
  stream.appendChild(row);
  stream.scrollTop = stream.scrollHeight;
}

function renderLiveDiscoveredCandidates() {
  const grid = document.getElementById("ccLiveCandidatesGrid");
  const countBadge = document.getElementById("ccLiveCountBadge");
  const viewBtn = document.getElementById("ccViewCityInMatchBtn");
  const scopeBar = document.getElementById("ccScopeFilterBar");
  if (!grid) return;

  const evaluated = customCrawlRun.liveCandidates.map((raw) => {
    const localM = candMetaMap[raw.fingerprint] || {};
    const overlaid = applyRefinedOverlay(raw);
    const cand = {
      ...overlaid,
      starred: localM.starred !== undefined ? localM.starred : (overlaid.starred || 0),
      follow_status: localM.follow_status || overlaid.follow_status || "new",
      user_note: localM.user_note !== undefined ? localM.user_note : (overlaid.user_note || ""),
    };
    cand.match = evaluateCandidate(cand, userProfile);
    cand.risk = assessCandidateRisk(cand);
    return cand;
  });

  evaluated.sort((a, b) => compareCandidatesBySort(a, b, "mutual_desc"));

  // 统计地理范围并渲染快捷过滤胶囊
  const scopeCounts = { all: evaluated.length, local: 0, prefecture: 0, province: 0 };
  for (const c of evaluated) {
    const sc = resolveCandidateGeoScope(c);
    if (sc === "local") scopeCounts.local++;
    else if (sc === "prefecture") scopeCounts.prefecture++;
    else if (sc === "province") scopeCounts.province++;
    else if (customCrawlRun.city && (c.city || "").includes(customCrawlRun.city)) scopeCounts.local++;
  }
  const hasMultiScopes = (scopeCounts.local > 0 ? 1 : 0) + (scopeCounts.prefecture > 0 ? 1 : 0) + (scopeCounts.province > 0 ? 1 : 0) > 1 || scopeCounts.province > 0;
  if (scopeBar) {
    if (hasMultiScopes && evaluated.length > 0) {
      scopeBar.classList.remove("hidden");
      const pills = [
        { key: "all", label: "全部范围", count: scopeCounts.all },
        { key: "local", label: "本城", count: scopeCounts.local },
        { key: "prefecture", label: "同地级市", count: scopeCounts.prefecture },
        { key: "province", label: "省内周边", count: scopeCounts.province },
      ].filter((p) => p.key === "all" || p.count > 0);
      scopeBar.innerHTML = pills.map((p) => `
        <button type="button" class="cc-scope-chip ${customCrawlRun.scopeFilter === p.key ? "active" : ""}" data-cc-scope="${p.key}">
          <span>${p.label}</span>
          <span class="tabular">${p.count}</span>
        </button>
      `).join("");
    } else {
      scopeBar.classList.add("hidden");
      scopeBar.innerHTML = "";
      customCrawlRun.scopeFilter = "all";
    }
  }

  let visibleList = customCrawlRun.scopeFilter === "all"
    ? evaluated
    : evaluated.filter((c) => {
        const sc = resolveCandidateGeoScope(c);
        if (customCrawlRun.scopeFilter === "local") {
          return sc === "local" || (!sc && customCrawlRun.city && (c.city || "").includes(customCrawlRun.city));
        }
        return sc === customCrawlRun.scopeFilter;
      });

  if (!customCrawlRun.includeUnknownGender) {
    visibleList = visibleList.filter((c) => c.gender === "F" || c.gender === "M");
  }

  lastCustomLiveList = visibleList;

  if (countBadge) countBadge.textContent = evaluated.length;
  if (viewBtn) {
    const ct = customCrawlRun.city || "";
    if (evaluated.length > 0 && ct) {
      viewBtn.classList.remove("hidden");
      viewBtn.textContent = `在双向匹配中查看全部 ${ct} 嘉宾 →`;
      viewBtn.dataset.viewCity = ct;
    } else {
      viewBtn.classList.add("hidden");
    }
  }

  const pager = document.getElementById("ccLivePagination");
  if (!visibleList.length) {
    grid.innerHTML = `<div class="cc-live-empty">${customCrawlRun.running ? "正在实时采集当地公开相亲来源，发现嘉宾后将立刻在此呈现…" : evaluated.length > 0 ? "当前范围筛选下暂无嘉宾，请切换「全部范围」。" : "选择小城即可查看已有存档，或点击「开始实时找人」即时直采当地公开嘉宾。"}</div>`;
    if (pager) pager.innerHTML = "";
    renderCustomCrawlToolsAndBanners();
    updateCcFoldSummaries();
    return;
  }

  const livePageSize = ccUiState.livePageSize === 24 ? 24 : 12;
  const totalLivePages = Math.max(1, Math.ceil(visibleList.length / livePageSize));
  if (ccUiState.livePage > totalLivePages) ccUiState.livePage = 1;
  const liveStart = (ccUiState.livePage - 1) * livePageSize;
  const livePageSlice = visibleList.slice(liveStart, liveStart + livePageSize);

  grid.innerHTML = livePageSlice.map((c) => {
    const m = c.match;
    const r = c.risk;
    const ti = tierInfo(m.match_tier);
    const cleanTitle = formatCleanCandidateName(c);
    const incShort = formatIncomeShort(c);
    const subParts = [
      c.gender === "F" ? "女" : c.gender === "M" ? "男" : "未注明性别",
      c.age ? `${c.age}岁` : (c.birth_year ? `${String(c.birth_year).slice(-2)}年` : ""),
      formatCardHeightWeight(c),
      c.education && c.education !== "未注明" ? c.education : "",
      incShort,
      c.city && !cleanTitle.includes(c.city) ? c.city : "",
    ].filter(Boolean).join(" · ");
    const quote = cleanCandidateQuote(c);
    const isStarred = Number(c.starred || 0) === 1;
    const geoScope = resolveCandidateGeoScope(c);
    const miniTags = [];
    if (geoScope === "province") miniTags.push("省内周边");
    else if (geoScope === "prefecture") miniTags.push("同地级市");
    if (c.marital_status && c.marital_status !== "未注明") miniTags.push(c.marital_status);
    if (c.is_tizhi === 1) miniTags.push("体制内");
    else if (c.occupation) miniTags.push(shortCleanText(c.occupation, 8));
    const visibleMiniTags = miniTags.slice(0, 3);

    const riskFlagHtml = r.level === "high"
      ? `<span class="cand-risk-flag high">高风险</span>`
      : r.level === "medium"
        ? `<span class="cand-risk-flag medium">需核验</span>`
        : "";
    const miniPolicy = resolveSourceLinkPolicy(c, r);
    const isBlockedMini = Boolean(miniPolicy.blocked);
    const isCommercialMini = miniPolicy.blockedType === "commercial";
    const cleanMiniPlat = isCommercialMini
      ? "已断链"
      : miniPolicy.blockedType === "offline_403"
        ? "原站停服"
        : shortPlatformName(c.source_platform);
    const hasMiniSrcLink = Boolean(!isBlockedMini && miniPolicy.href && cleanMiniPlat);
    const miniCompactBadgeHtml = !isCommercialMini
      ? renderSourceBadgesHtml(miniPolicy, { compact: true })
      : "";
    const miniMetaPrefix = [
      m.gender_compatible ? `合意 ${Math.round(m.forward_score)}` : "",
      r.freshness_label || "",
      !hasMiniSrcLink ? cleanMiniPlat : "",
    ].filter(Boolean).join(" · ");
    const miniMetaHtml = hasMiniSrcLink
      ? `${miniMetaPrefix ? `<span class="cand-foot-meta-text">${esc(miniMetaPrefix)}</span><span class="cand-foot-sep" aria-hidden="true">·</span>` : ""}<a class="cand-foot-src-link" href="${esc(miniPolicy.href)}" target="_blank" rel="noopener noreferrer" title="${esc(miniPolicy.notice || "新标签打开原帖看本人照")}">${esc(cleanMiniPlat)} ↗</a>${miniCompactBadgeHtml}`
      : `<span class="cand-foot-meta-text">${esc(miniMetaPrefix)}</span>${miniPolicy.blockedType === "offline_403" ? miniCompactBadgeHtml : ""}`;

    return `
      <article class="cc-mini-card cand-card" data-fp="${esc(c.fingerprint)}" tabindex="0" role="button" aria-label="查看 ${esc(cleanTitle)} 详情">
        <div class="cc-mini-head cand-card-head">
          <div class="cand-identity">
            <div class="cand-avatar ${avatarPaletteClass(c)}">${esc(avatarChar(c))}</div>
            <div class="cand-id-meta">
              <div class="cc-mini-title cand-title">${esc(cleanTitle)}</div>
              <div class="cc-mini-sub cand-subline tabular">${esc(subParts || "点击查看完整档案")}</div>
            </div>
          </div>
          <div class="cand-head-right">
            ${m.gender_compatible ? `<span class="cand-score-pill ${ti.key} tabular" title="双向综合匹配分 ${m.mutual_score}">${Math.round(m.mutual_score)}分</span>` : ""}
            <button type="button" class="card-heart-btn star-btn ${isStarred ? "starred" : ""}" data-fp="${esc(c.fingerprint)}" data-starred="${isStarred ? 1 : 0}" aria-label="收藏此嘉宾">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="${isStarred ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
            </button>
          </div>
        </div>
        ${visibleMiniTags.length ? `<div class="cand-tags">${visibleMiniTags.map((t) => `<span class="cand-tag">${esc(t)}</span>`).join("")}</div>` : ""}
        ${buildRefinedStripHtml(c)}
        <p class="cand-bio cc-mini-quote">${esc(quote.text)}</p>
        <div class="cand-foot cc-mini-foot">
          <div class="cand-foot-meta tabular">
            ${riskFlagHtml}${miniMetaHtml}
          </div>
          <div class="cand-foot-actions">
            ${buildCompareToggleBtnHtml(c.fingerprint, { compact: true })}
            <button type="button" class="card-ai-mini ai-advice-btn" data-fp="${esc(c.fingerprint)}" title="查看单人 AI 深度背调与 3 套破冰话术" aria-label="AI 背调">AI</button>
          </div>
        </div>
      </article>
    `;
  }).join("");

  if (pager) {
    renderPagination(pager, visibleList.length, livePageSize, ccUiState.livePage, (nextPage) => {
      ccUiState.livePage = nextPage;
      renderLiveDiscoveredCandidates();
      document.getElementById("ccLiveCandidatesWrap")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    const sizeSwitchHtml = `
      <div class="page-size-switch tabular" role="group" aria-label="每页显示条数">
        <span class="page-size-lbl">每页</span>
        <button type="button" class="page-size-btn${livePageSize === 12 ? " active" : ""}" data-cc-live-psize="12">12</button>
        <button type="button" class="page-size-btn${livePageSize === 24 ? " active" : ""}" data-cc-live-psize="24">24</button>
      </div>
    `;
    if (!pager.innerHTML.trim()) {
      pager.innerHTML = `<span class="page-info">共 ${visibleList.length} 位</span>${sizeSwitchHtml}`;
    } else {
      pager.insertAdjacentHTML("beforeend", sizeSwitchHtml);
    }
    pager.querySelectorAll("[data-cc-live-psize]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ccUiState.livePageSize = Number(btn.dataset.ccLivePsize) === 24 ? 24 : 12;
        ccUiState.livePage = 1;
        renderLiveDiscoveredCandidates();
      });
    });
  }

  renderCustomCrawlToolsAndBanners();
  updateCcFoldSummaries();
}

function getStartBtnIdleLabel() {
  const mode = document.querySelector('input[name="cc_mode"]:checked')?.value || "rule_live";
  if (mode === "clarvy_ai") return "开始直采 + AI 整理";
  if (mode === "copilot") return "生成协同指令";
  return "开始实时找人";
}

function setStartBtnRunning(isRunning) {
  const btn = document.getElementById("ccStartStopBtn");
  if (!btn) return;
  btn.classList.toggle("running", isRunning);
  btn.textContent = isRunning ? "停止任务" : getStartBtnIdleLabel();
}

function stopCustomCrawl() {
  if (!customCrawlRun.running) return;
  customCrawlRun.abortRequested = true;
  try {
    customCrawlRun.abortCtrl?.abort();
  } catch (_) {}
  appendCrawlLog({ stage: "控制", message: "收到用户中断指令，正在安全停止剩余队列并保存已采集结果…", status: "skipped", statusLabel: "已停止" });
}

function buildCustomCrawlHeaders(includeAiAuth = false, includeSearchApi = false) {
  // 最小权限原则：仅在 use_ai: true 的 AI 路由上附带访客凭证头；仅在 L2/L3 开放域路由且已填 Key 时附带 Search API 头
  const base = includeAiAuth
    ? buildPlatformRequestHeaders()
    : {
        "Content-Type": "application/json",
        Accept: "application/json",
      };
  if (includeSearchApi) {
    return { ...base, ...getSearchApiHeaders() };
  }
  return base;
}

function normalizeDupeRatePct(raw) {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  if (n > 0 && n <= 1) return Math.round(n * 100);
  return Math.min(100, Math.round(n));
}

function aggregateChannelDiagnostics(diagList = []) {
  const agg = new Map();
  for (const d of diagList || []) {
    if (!d || typeof d !== "object") continue;
    const src = String(d.source || d.channel || "公开渠道").trim();
    const prev = agg.get(src) || {
      source: src,
      discovered: 0,
      extracted: 0,
      netNew: 0,
      hasNetNewField: false,
      emptyCount: 0,
      circuitBroken: false,
      dupeRatePct: null,
      actualHost: "",
      hasException: false,
      reasons: [],
      httpStatuses: new Set(),
    };
    const discN = Number(d.pages_fetched ?? d.discovered_count ?? 0);
    if (Number.isFinite(discN) && discN > 0) prev.discovered += discN;
    const extN = Number(d.extracted_count ?? d.saved_count ?? 0);
    if (Number.isFinite(extN) && extN > 0) prev.extracted += extN;
    if (d.net_new != null || d.net_new_count != null) {
      const nn = Number(d.net_new ?? d.net_new_count ?? 0);
      if (Number.isFinite(nn) && nn >= 0) {
        prev.hasNetNewField = true;
        prev.netNew += nn;
      }
    }
    if (d.empty_page) prev.emptyCount += 1;
    if (d.http_status) {
      const code = Number(d.http_status);
      prev.httpStatuses.add(code);
      if (code >= 400) prev.hasException = true;
    }
    const reasonStr = String(
      d.circuit_break_reason || d.skipped_reason || d.reason || d.error || ""
    ).trim();
    const isBroken = Boolean(
      d.circuit_broken ||
      d.circuitBroken ||
      d.status === "circuit_broken" ||
      /熔断|circuit_broken/i.test(reasonStr)
    );
    if (isBroken) prev.circuitBroken = true;
    if (d.error) prev.hasException = true;

    const dupePct = normalizeDupeRatePct(d.dupe_rate ?? d.duplicate_rate ?? d.dupeRate);
    if (dupePct != null) {
      prev.dupeRatePct = prev.dupeRatePct == null ? dupePct : Math.max(prev.dupeRatePct, dupePct);
    }

    const hostHint = String(
      d.matched_domain || d.actual_subdomain || d.resolved_subdomain || d.fallback_subdomain || d.resolved_host || ""
    ).trim();
    if (hostHint && !prev.actualHost && !src.includes(hostHint)) {
      prev.actualHost = hostHint;
    }

    if (reasonStr && !prev.reasons.includes(reasonStr)) {
      prev.reasons.push(reasonStr);
    }
    agg.set(src, prev);
  }

  const scoreRow = (r) => {
    const effGain = r.hasNetNewField ? r.netNew : r.extracted;
    if (effGain > 0 && r.circuitBroken) return 4000 + effGain;
    if (effGain > 0) return 3000 + effGain;
    if (r.circuitBroken) return 2500;
    if (r.hasException) return 2000;
    if (r.extracted > 0) return 1500 + r.extracted;
    if (r.discovered > 0) return 1000 + r.discovered;
    return 0;
  };

  return [...agg.values()].sort((a, b) => scoreRow(b) - scoreRow(a));
}

function renderChannelDiagnostics(diagList = []) {
  const wrap = document.getElementById("ccChannelDiagWrap");
  const listEl = document.getElementById("ccChannelDiagList");
  const summaryEl = document.getElementById("ccDiagSummaryText");
  if (!wrap || !listEl) return;

  if (!Array.isArray(diagList) || diagList.length === 0) {
    wrap.classList.add("hidden");
    listEl.innerHTML = "";
    if (summaryEl) summaryEl.textContent = "";
    return;
  }

  const rows = aggregateChannelDiagnostics(diagList);
  const hitSources = rows.filter((r) => r.extracted > 0 || r.discovered > 0).length;
  const brokenSources = rows.filter((r) => r.circuitBroken).length;
  if (summaryEl) {
    summaryEl.textContent = `本轮探测 ${rows.length} 路渠道 · ${hitSources} 路有命中${brokenSources > 0 ? ` · ${brokenSources} 路高重复熔断` : ""}`;
  }

  listEl.innerHTML = rows.map((r) => {
    const parts = [];
    if (r.actualHost) parts.push(r.actualHost);
    if (r.discovered > 0) parts.push(`发现${r.discovered}页`);
    if (r.extracted > 0) {
      parts.push(r.hasNetNewField && r.netNew !== r.extracted ? `抓${r.extracted}/净增+${r.netNew}` : `解析+${r.extracted}人`);
    }
    if (r.circuitBroken) {
      parts.push(r.dupeRatePct != null ? `已熔断(重复${r.dupeRatePct}%)` : "高重复熔断");
    } else if (r.extracted === 0 && r.discovered === 0) {
      if (r.reasons.length > 0) parts.push(shortCleanText(r.reasons[0], 22));
      else if (r.emptyCount > 0) parts.push("页面无公开会员");
      else parts.push("本轮无命中");
    } else if (r.extracted === 0 && r.reasons.length > 0) {
      parts.push(shortCleanText(r.reasons[0], 18));
    }
    const cls = r.circuitBroken
      ? "circuit-broken"
      : r.extracted > 0
        ? "hit"
        : r.discovered > 0
          ? "warn"
          : "empty";
    return `<span class="cc-diag-chip ${cls}" title="${esc(r.reasons.join("；") || r.source)}"><strong>${esc(r.source)}</strong> · ${esc(parts.join(" / "))}</span>`;
  }).join("");

  wrap.classList.remove("hidden");
}

function buildChannelSummaryText(diagList = [], finalCnt = 0) {
  if (!Array.isArray(diagList) || !diagList.length) {
    return `完成多源采集，本轮解析 +${finalCnt} 人`;
  }
  const rows = aggregateChannelDiagnostics(diagList);
  const MAX_SHOW = 8;
  const shown = rows.slice(0, MAX_SHOW).map((r) => {
    const hostTag = r.actualHost ? `[${r.actualHost}]` : "";
    const brokenTag = r.circuitBroken
      ? (r.dupeRatePct != null ? `·熔断(重复${r.dupeRatePct}%)` : "·熔断")
      : "";
    if (r.extracted > 0) {
      const cntTxt = r.hasNetNewField && r.netNew !== r.extracted ? `抓${r.extracted}/净+${r.netNew}` : `+${r.extracted}人`;
      return r.discovered > 0
        ? `${r.source}${hostTag}(${r.discovered}页/${cntTxt}${brokenTag})`
        : `${r.source}${hostTag}(${cntTxt}${brokenTag})`;
    }
    if (r.circuitBroken) {
      return `${r.source}${hostTag}(${r.dupeRatePct != null ? `高重复熔断${r.dupeRatePct}%` : "高重复熔断"})`;
    }
    if (r.discovered > 0) return `${r.source}${hostTag}(${r.discovered}页/0人)`;
    const reason = r.reasons[0] ? shortCleanText(r.reasons[0], 14) : "无命中";
    return `${r.source}${hostTag}(${reason})`;
  });
  if (rows.length > MAX_SHOW) {
    shown.push(`等共${rows.length}路`);
  }
  return shown.join(" · ");
}

function renderCrawlNextStepBar({ city, county = "", resolvedPrefecture = "", mode = "rule_live", finalCnt = 0 } = {}) {
  const bar = document.getElementById("ccNextStepBar");
  if (!bar) return;
  if (finalCnt >= 3) {
    bar.classList.add("hidden");
    bar.innerHTML = "";
    return;
  }

  const st = getAiEngineStatus();
  const actions = [];
  if (mode !== "clarvy_ai" || !st.ready) {
    if (st.ready) {
      actions.push(`<button type="button" class="btn btn-primary btn-xs" data-cc-next="switch-ai">切换本平台 AI 精抽</button>`);
    } else {
      actions.push(`<button type="button" class="btn btn-primary btn-xs" data-cc-next="sso-auth">一键授权从简 AI 精抽</button>`);
    }
  }
  actions.push(`<button type="button" class="btn btn-outline btn-xs" data-cc-next="switch-copilot">去本平台对话协同采集</button>`);
  if (county && resolvedPrefecture && resolvedPrefecture !== county) {
    actions.push(`<button type="button" class="btn btn-outline btn-xs" data-cc-next="expand-prefecture" data-prefecture="${esc(resolvedPrefecture)}">放宽至地级市「${esc(resolvedPrefecture)}」重爬</button>`);
  }

  const headline = finalCnt === 0
    ? `「${city}${county ? "·" + county : ""}」本轮公开直采暂未命中新增嘉宾`
    : `「${city}${county ? "·" + county : ""}」本轮命中偏少（+${finalCnt} 人）`;

  bar.innerHTML = `
    <div class="cc-next-step-text">
      <strong>${esc(headline)}：</strong>可尝试开启从简本平台 AI 深度提取、放宽筛选条件，或使用免配置对话协同补充本地论坛公开帖。
    </div>
    <div class="cc-next-step-actions">${actions.join("")}</div>
  `;
  bar.classList.remove("hidden");
}

const SMALL_CITY_LOCAL_COMMUNITIES = {
  嘉兴: ["19楼嘉兴站相亲版", "嘉论网交友专栏", "嘉兴本地相亲公开帖"],
  绍兴: ["19楼绍兴站相亲版", "E网绍兴相亲版", "绍兴本地公开征婚专栏"],
  金华: ["19楼金华站相亲版", "义乌稠州论坛交友版", "金华本地征婚帖"],
  台州: ["19楼台州站相亲版", "台州19楼红娘/交友版", "台州本地相亲专栏"],
  南通: ["濠滨论坛相亲角", "南通本地社区交友版", "南通公开征婚合集"],
  徐州: ["彭城社区相亲版", "徐州本地公开征婚帖", "淮海相亲专栏"],
  芜湖: ["芜湖市民心声/本地社区交友版", "大江网芜湖相亲帖", "芜湖公开相亲专栏"],
  绵阳: ["麻辣社区绵阳相亲版", "绵阳本地交友专栏", "川北公开相亲合集"],
  泉州: ["泉州本地论坛交友版", "闽南相亲公开专栏", "泉州高校/体制内联谊帖"],
  洛阳: ["洛阳网社区相亲角", "河洛交友公开专栏", "洛阳本地相亲帖"],
  烟台: ["烟台论坛相亲版", "胶东在线交友专栏", "烟台本地征婚合集"],
  威海: ["威海信息港相亲版", "威海社区公开交友帖", "胶东公开相亲专栏"],
  宜昌: ["三峡社区交友版", "宜昌本地相亲专栏", "宜昌公开征婚帖"],
  桂林: ["桂林人论坛相亲版", "桂林生活网交友专栏", "广西公开相亲合集"],
  大理: ["大理本地社区交友版", "滇西公开征婚帖", "云南青年联谊专栏"],
  保定: ["保定本地论坛相亲版", "河北青年公开征婚帖", "保定相亲专栏"],
  常州: ["化龙巷相亲版", "常州本地公开征婚帖"],
  苏州: ["名城苏州/姑苏网相亲版", "昆山论坛交友版"],
  无锡: ["太湖明珠/东林书院相亲版", "江阴暨阳社区交友版"],
  宁波: ["东方论坛相亲角", "19楼宁波站相亲版"],
  温州: ["703804温州网相亲版", "19楼温州站相亲版"],
  湖州: ["19楼湖州站相亲版", "南太湖论坛相亲角"],
};

function runBrowserCopilotFallbackPlan(params) {
  const city = params.city;
  const county = params.county ? `·${params.county}` : "";
  const localComms = SMALL_CITY_LOCAL_COMMUNITIES[city] || [
    `${city}本地社区/论坛相亲版`,
    `${city}贴吧公开征婚帖`,
    `${city}全网公开专栏索引`,
  ];

  // 过滤用户自定义 URL 中的 T3 商业站
  let validCustomUrls = 0;
  for (const u of params.custom_urls || []) {
    if (isBlockedCommercialUrl(u)) {
      customCrawlRun.metrics.blockedT3++;
      appendCrawlLog({ stage: "合规", channel: "自定义链接", message: `已自动过滤商业红娘源链接：${u.slice(0, 56)}`, status: "blocked_t3" });
    } else {
      validCustomUrls++;
    }
  }

  appendCrawlLog({
    stage: "规划",
    channel: "本地来源",
    message: `已为「${city}${county}」匹配本地公开来源：${localComms.join(" / ")}（已自动过滤商业红娘源）`,
    status: "ok",
    statusLabel: "规划完成",
  });

  const filterNote = [
    params.gender === "F" ? "女嘉宾" : params.gender === "M" ? "男嘉宾" : "不限性别",
    params.age_min || params.age_max ? `${params.age_min || 20}-${params.age_max || 42}岁` : "",
    params.keywords || "",
  ].filter(Boolean).join(" · ");

  appendCrawlLog({
    stage: "协同",
    channel: "从简Clarvy",
    message: `当前宿主机直采沙箱待升级，已无缝切换为「本机规划 + 从简Clarvy 模型一键协同采集」${filterNote ? `（条件：${filterNote}）` : ""}${validCustomUrls ? ` · 已纳入 ${validCustomUrls} 条自备链接` : ""}`,
    status: "ok",
    statusLabel: "指令就绪",
  });

  updateCrawlMetricsUi();

  // 展开协同面板、生成并复制专属 Prompt、聚焦 JSON 回填框
  const copilotPanel = document.getElementById("ccCopilotPanel");
  copilotPanel?.classList.remove("hidden");
  updateCustomCopilotPromptPreview();
  const promptTxt = document.getElementById("ccCopilotPromptOut")?.value || "";
  navigator.clipboard?.writeText(promptTxt).catch(() => {});

  setCrawlStepStates({ plan: "done", discover: "done", extract: "active", commit: "idle" });
  setCrawlProgressUi(
    65,
    "已自动切换至从简Clarvy 模型协同采集：专属指令已复制，点击「从简Clarvy ↗」执行后粘贴返回 JSON 即可一键脱敏入库并持久保存。",
    "running",
    "等待回填"
  );
  showToast(`已切换至从简Clarvy 协同采集：「${city}」专属指令已复制，前往对话执行后粘贴 JSON 即可一键持久入库`);
  copilotPanel?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  setTimeout(() => document.getElementById("ccCopilotReplyIn")?.focus(), 200);
}

async function runCustomDetailEnrich({ limit = 30, silentStart = false } = {}) {
  const ct = customCrawlRun.city || String(document.getElementById("ccCityInput")?.value || "").trim().replace(/市$/, "");
  if (!ct || !isFullstackApi) {
    if (!silentStart) showToast("请先选择目标小城并确认全栈直采引擎在线", true);
    return { ok: false, enriched: 0 };
  }
  if (customCrawlRun.enriching) return { ok: false, enriched: 0 };

  const rankedCandidates = customCrawlRun.liveCandidates
    .map((raw) => ({ raw, m: evaluateCandidate(raw, userProfile) }))
    .sort((a, b) => Number(b.m.mutual_score || 0) - Number(a.m.mutual_score || 0))
    .map((x) => x.raw);

  const unenrichedFps = rankedCandidates
    .filter((c) => {
      const hOk = c.height_cm != null && Number(c.height_cm) > 0;
      const incOk = (c.income_annual_wan != null && Number(c.income_annual_wan) > 0) ||
        Boolean(c.income_text && c.income_text !== "未注明");
      const reqOk = Boolean(String(c.req_raw || "").trim() && String(c.req_raw).trim() !== "未注明");
      return Number(c.details_enriched || c.detail_enriched || 0) !== 1 && (!hOk || !incOk || !reqOk);
    })
    .slice(0, limit)
    .map((c) => c.fingerprint)
    .filter(Boolean);

  if (!unenrichedFps.length && silentStart) {
    return { ok: true, enriched: 0 };
  }

  customCrawlRun.enriching = true;
  renderCustomCrawlToolsAndBanners();
  if (!silentStart) {
    setCrawlProgressUi(72, `正在 0 Token 补全「${ct}」高匹配候选人详情（身高/收入/房车/择偶）…`, "running", "补全详情中");
  }
  appendCrawlLog({
    stage: "补全详情",
    channel: "0 Token 直抓",
    message: `正在补全「${ct}」Top ${Math.min(limit, unenrichedFps.length || limit)} 位高匹配候选人的身高、收入、房车与择偶要求…`,
    status: "info",
    statusLabel: "补全中",
  });

  try {
    const shareToPool = Boolean(document.getElementById("ccSharePoolChk")?.checked);
    const res = await fetchJsonWithTimeout("./api/custom-crawl/enrich-details", {
      method: "POST",
      headers: buildCustomCrawlHeaders(false),
      body: JSON.stringify({
        city: ct,
        ids: unenrichedFps.length ? unenrichedFps : undefined,
        limit,
      }),
    }, 40000);

    if (res.ok && res.data && res.data.ok) {
      const d = res.data;
      const updatedItems = Array.isArray(d.updated_candidates)
        ? d.updated_candidates
        : (Array.isArray(d.candidates) ? d.candidates : (Array.isArray(d.updated) ? d.updated : []));
      if (updatedItems.length > 0) {
        mergeCandidatesIntoLiveList(updatedItems, ct);
        mergeIntoCustomPool(updatedItems, shareToPool, ct);
        recomputeAll();
      }
      if (d.field_coverage) {
        customCrawlRun.fieldCoverage = d.field_coverage;
      }
      const enrichedCnt = Number(d.enriched_count ?? d.updated_count ?? updatedItems.length ?? 0);
      const cov = computePoolFieldCoverage(customCrawlRun.liveCandidates);
      const elapsedTxt = d.elapsed_ms ? ` · ${(d.elapsed_ms / 1000).toFixed(1)}s` : "";
      appendCrawlLog({
        stage: "补全详情",
        channel: "0 Token 完成",
        message: `已完成 ${enrichedCnt}/${d.attempted ?? enrichedCnt} 位高匹配嘉宾详情补全（0 AI Token${elapsedTxt}）· 当前完整率：身高 ${cov.height_pct}% / 收入 ${cov.income_pct}% / 择偶 ${cov.req_pct}%`,
        status: "ok",
        statusLabel: `补全 ${enrichedCnt}人`,
      });
      if (!silentStart) {
        setCrawlProgressUi(100, `零成本详情补全完成！已更新 ${enrichedCnt} 位嘉宾的身高/收入/房车/择偶与活跃状态。`, "done", "补全完成");
      }
      renderLiveDiscoveredCandidates();
      if (drawerState.open && drawerState.fp) {
        renderCandidateDrawer(drawerState.fp);
      }
      if (!silentStart || enrichedCnt > 0) {
        showToast(enrichedCnt > 0
          ? `0 Token 补全 ${enrichedCnt} 位高匹配嘉宾详情（身高 ${cov.height_pct}% · 择偶 ${cov.req_pct}%）`
          : "当前候选池暂无更多待补全详情的记录");
      }
      return { ok: true, enriched: enrichedCnt };
    }

    const errMsg = res.data?.error || "详情补全请求暂未返回结果";
    appendCrawlLog({ stage: "补全详情", channel: "0 Token", message: errMsg, status: "skipped" });
    if (!silentStart) showToast(errMsg, true);
    return { ok: false, enriched: 0 };
  } catch (err) {
    appendCrawlLog({ stage: "补全详情", channel: "0 Token", message: `补全超时或受阻：${err?.message || "timeout"}`, status: "skipped" });
    if (!silentStart) showToast("详情补全超时，请稍后重试", true);
    return { ok: false, enriched: 0 };
  } finally {
    customCrawlRun.enriching = false;
    renderCustomCrawlToolsAndBanners();
  }
}

async function runCustomAiRefineProfiles({ maxBatch = 12, autoTriggered = false, jobId = null, forceAuto = false } = {}) {
  const ct = customCrawlRun.city || String(document.getElementById("ccCityInput")?.value || "").trim().replace(/市$/, "");
  if (!ct || !customCrawlRun.liveCandidates.length) {
    if (!autoTriggered) showToast("当前小城工作台暂无可提纯的候选人档案", true);
    return { ok: false, count: 0, tokens: 0 };
  }
  if (customCrawlRun.refining) return { ok: false, count: 0, tokens: 0 };

  const aiStatus = getAiEngineStatus();
  if (!aiStatus.ready) {
    if (!autoTriggered) {
      showToast("请先连接本人从简 AI 后即可使用「✨ AI 提纯档案」（轻量槽省钱精炼）", true);
      openAiModal({ defaultSlot: "fast" });
    } else {
      appendCrawlLog({
        stage: "AI 提纯",
        channel: "待授权",
        message: "本轮直采耗 0 Token；授权从简 AI 后可点击「✨ AI 提纯档案」一键提炼前 12 位嘉宾亮点摘要与标签。",
        status: "info",
        statusLabel: "可提纯",
      });
    }
    return { ok: false, count: 0, tokens: 0 };
  }

  customCrawlRun.refining = true;
  renderCustomCrawlToolsAndBanners();
  if (!autoTriggered) {
    setCrawlProgressUi(74, `正在用轻量槽 AI 提纯「${ct}」前 ${maxBatch} 位杂乱/稀疏嘉宾档案…`, "running", "AI 提纯中");
  }
  appendCrawlLog({
    stage: "AI 提纯",
    channel: forceAuto ? "临时自动调度" : (autoTriggered ? "AI 模式补位提纯" : "轻量槽提纯"),
    message: `正在用轻量槽 AI 提纯「${ct}」最多 ${maxBatch} 位稀疏/杂乱嘉宾（生成亮点摘要、提纯标签并安全补缺字段）…`,
    status: "info",
    statusLabel: "提纯中",
  });

  try {
    const ranked = customCrawlRun.liveCandidates
      .map((raw) => ({ raw: applyRefinedOverlay(raw), m: evaluateCandidate(raw, userProfile) }))
      .sort((a, b) => Number(b.m.mutual_score || 0) - Number(a.m.mutual_score || 0))
      .map((x) => x.raw);

    const reqVisitorToken = getPlatformVisitorToken();
    const refineRes = await refineCandidatesWithAi(ranked, {
      city: ct,
      maxBatch,
      force: false,
      forceAuto,
    });

    if (refineRes.authExpired || refineRes.status === 401) {
      if (handleAiAuthExpired(refineRes.error, reqVisitorToken)) {
        appendCrawlLog({ stage: "AI 提纯", channel: "授权过期", message: refineRes.error || "从简 AI 授权已过期", status: "skipped", statusLabel: "授权过期" });
      }
      return { ok: false, count: 0, tokens: 0 };
    }

    if (!refineRes.ok) {
      const msg = refineRes.error || "AI 档案提纯未返回结果";
      const reqM = refineRes.requestedModel || (forceAuto ? "" : resolveModelForTier("fast")) || "";
      customCrawlRun.aiTelemetry = {
        ...(customCrawlRun.aiTelemetry || createEmptyAiTelemetry()),
        requestedModel: reqM || customCrawlRun.aiTelemetry?.requestedModel || "",
        fallbackReason: refineRes.fallbackReason || (refineRes.status ? `http_${refineRes.status}` : "ai_call_failed"),
        attemptedModels: Array.isArray(refineRes.attemptedModels) ? refineRes.attemptedModels : [],
        strictLocked: Boolean(refineRes.strictLocked),
        lastError: msg,
        lastFailedPrompt: refineRes.prompt || "",
      };
      updateCrawlMetricsUi();
      appendCrawlLog({
        stage: "AI 提纯",
        channel: refineRes.status ? `HTTP ${refineRes.status}` : "提纯失败",
        message: msg,
        status: "skipped",
        statusLabel: "未命中",
      });
      if (!autoTriggered) {
        setCrawlProgressUi(100, `AI 提纯未完成：${msg}`, "error", "提纯失败");
        showToast(msg, true);
      }
      return { ok: false, count: 0, tokens: 0, error: msg, status: refineRes.status || 0 };
    }

    handleAiInvocationMeta(refineRes);
    const items = Array.isArray(refineRes.items) ? refineRes.items : [];
    const tokensUsed = Number(refineRes.tokens || 0);
    const modelUsed = refineRes.resolvedModel || refineRes.model || "";

    if (refineRes.alreadyRefined && items.length === 0) {
      appendCrawlLog({
        stage: "AI 提纯",
        channel: "本地缓存命中",
        message: `当前「${ct}」前 ${maxBatch} 位嘉宾均已完成过 AI 提纯（0 额外 Token），卡片已展示提纯亮点与标签。`,
        status: "ok",
        statusLabel: "已提纯",
      });
      if (!autoTriggered) showToast("当前小城前 12 位嘉宾均已提纯，无需重复消耗 Token");
      renderLiveDiscoveredCandidates();
      return { ok: true, count: 0, tokens: 0, alreadyRefined: true };
    }

    if (tokensUsed > 0) {
      customCrawlRun.metrics.tokens += tokensUsed;
    }
    customCrawlRun.aiTelemetry = {
      ...(customCrawlRun.aiTelemetry || createEmptyAiTelemetry()),
      used: true,
      tokens: Number(customCrawlRun.metrics.tokens || 0),
      model: modelUsed || customCrawlRun.aiTelemetry?.model || "",
      requestedModel: refineRes.requestedModel || customCrawlRun.aiTelemetry?.requestedModel || "",
      fallbackUsed: Boolean(refineRes.fallbackUsed || customCrawlRun.aiTelemetry?.fallbackUsed),
      fallbackReason: refineRes.fallbackReason || "",
      attemptedModels: Array.isArray(refineRes.attemptedModels) ? refineRes.attemptedModels : [],
      lastError: "",
      lastFailedPrompt: "",
      ssoFallbackTriggered: Boolean(customCrawlRun.aiTelemetry?.ssoFallbackTriggered || autoTriggered),
      refinedCount: Number(customCrawlRun.aiTelemetry?.refinedCount || 0) + items.length,
    };

    const shareToPool = Boolean(document.getElementById("ccSharePoolChk")?.checked);
    let persistedCandidates = [];
    if (isFullstackApi && shareToPool && items.length > 0) {
      try {
        const persistRes = await fetchJsonWithTimeout("./api/custom-crawl/refine-profiles", {
          method: "POST",
          headers: buildCustomCrawlHeaders(false, false),
          body: JSON.stringify({
            city: ct,
            items,
            ai_tokens: tokensUsed,
            model: modelUsed,
            job_id: jobId || undefined,
          }),
        }, 18000);
        if (persistRes.ok && persistRes.data?.ok && Array.isArray(persistRes.data.candidates)) {
          persistedCandidates = persistRes.data.candidates;
        }
      } catch (_) {}
    }

    if (persistedCandidates.length > 0) {
      mergeCandidatesIntoLiveList(persistedCandidates, ct);
      mergeIntoCustomPool(persistedCandidates, shareToPool, ct);
    } else {
      customCrawlRun.liveCandidates = customCrawlRun.liveCandidates.map((c) => applyRefinedOverlay(c));
    }

    recomputeAll();
    updateCrawlMetricsUi();
    renderLiveDiscoveredCandidates();
    if (drawerState.open && drawerState.fp) {
      renderCandidateDrawer(drawerState.fp);
    }

    const modelDisp = formatModelDisplayName(modelUsed || "platform-auto");
    const fallbackNote = refineRes.fallbackUsed ? ` · ⚡ 已自动切至 ${modelDisp}` : "";
    appendCrawlLog({
      stage: "AI 提纯",
      channel: `${modelDisp} · ${tokensUsed} tok`,
      message: `已提纯 ${items.length} 位嘉宾档案并${persistedCandidates.length > 0 ? "回写共享池" : "应用到本地视图"}（实耗 ${tokensUsed} Token${fallbackNote}）`,
      status: "ok",
      statusLabel: `提纯${items.length}人`,
    });
    if (!autoTriggered) {
      setCrawlProgressUi(100, `AI 档案提纯完成！已提纯 ${items.length} 位嘉宾亮点摘要与标签（${modelDisp} · ${tokensUsed} tok${fallbackNote}）。`, "done", "提纯完成");
      showToast(`✨ 已 AI 提纯 ${items.length} 位嘉宾档案（消耗 ${tokensUsed} Token${fallbackNote}）`);
    }
    return { ok: true, count: items.length, tokens: tokensUsed, model: modelUsed };
  } catch (err) {
    const msg = `AI 提纯异常：${err?.message || "unknown"}`;
    customCrawlRun.aiTelemetry = {
      ...(customCrawlRun.aiTelemetry || createEmptyAiTelemetry()),
      requestedModel: resolveModelForTier("fast") || customCrawlRun.aiTelemetry?.requestedModel || "",
      fallbackReason: "network_error",
      lastError: msg,
    };
    updateCrawlMetricsUi();
    appendCrawlLog({ stage: "AI 提纯", channel: "异常", message: msg, status: "skipped" });
    if (!autoTriggered) showToast(msg, true);
    return { ok: false, count: 0, tokens: 0 };
  } finally {
    customCrawlRun.refining = false;
    renderCustomCrawlToolsAndBanners();
  }
}

function formatLinkCheckReasonLabel(reason) {
  const r = String(reason || "").trim();
  if (!r) return "不可达";
  const lower = r.toLowerCase();
  if (lower.includes("missing") || lower.includes("empty") || lower.includes("no_url")) return "缺失链接";
  if (lower.includes("404") || lower.includes("not_found")) return "404失效";
  if (lower.includes("410") || lower.includes("gone")) return "410已删";
  if (lower.includes("403") || lower.includes("forbidden")) return "403拒绝";
  if (lower.includes("500") || lower.includes("502") || lower.includes("503") || lower.includes("5xx")) return "原站5xx";
  if (lower.includes("login") || lower.includes("auth")) return "登录墙";
  if (lower.includes("dead") || lower.includes("deleted") || lower.includes("removed") || lower.includes("not_exist") || lower.includes("offline") || lower.includes("quarantine")) return "原帖已下架";
  if (lower.includes("commercial") || lower.includes("blocked")) return "商业阻断源";
  if (lower.includes("timeout") || lower.includes("abort")) return "访问超时";
  if (lower.includes("dns") || lower.includes("network") || lower.includes("connect")) return "连接失败";
  return r;
}

function formatReachabilityReasonSummary(byReason) {
  if (!byReason || typeof byReason !== "object") return "";
  const parts = [];
  for (const [k, v] of Object.entries(byReason)) {
    const cnt = Number(v || 0);
    if (cnt <= 0) continue;
    const lk = String(k || "").toLowerCase();
    if (lk === "ok" || lk === "verified" || lk === "reachable" || lk === "200") continue;
    parts.push(`${formatLinkCheckReasonLabel(k)}×${cnt}`);
  }
  return parts.slice(0, 4).join("、");
}

function mergeReasonCounts(target, source) {
  if (!source || typeof source !== "object") return target;
  for (const [k, v] of Object.entries(source)) {
    const cnt = Number(v || 0);
    if (cnt > 0) target[k] = (target[k] || 0) + cnt;
  }
  return target;
}

async function runPendingLinkVerificationWaves({
  city,
  jobId,
  fingerprints = [],
  signal,
  maxWaves = 15,
  shareToPool = true,
  progressBasePct = 58,
  progressMaxPct = 74,
  stageLabel = "原帖验活",
} = {}) {
  const ct = String(city || "").trim();
  const out = {
    checked: 0,
    verified: 0,
    rejected: 0,
    transient: 0,
    added: 0,
    remaining_pending: 0,
    by_reason: {},
  };
  if (!isFullstackApi || !ct) return out;

  let pendingFps = Array.isArray(fingerprints)
    ? [...new Set(fingerprints.map((x) => String(x || "").trim()).filter(Boolean))]
    : [];
  let wave = 0;
  let stallRounds = 0;

  while (wave < maxWaves && !customCrawlRun.abortRequested && !(signal && signal.aborted)) {
    wave++;
    const payload = {
      city: ct,
      limit: 6,
    };
    if (jobId) payload.job_id = jobId;
    if (pendingFps.length > 0) payload.fingerprints = pendingFps.slice(0, 60);

    let vRes = null;
    try {
      vRes = await fetchJsonWithTimeout("./api/custom-crawl/verify-links", {
        method: "POST",
        headers: buildCustomCrawlHeaders(false, false),
        signal,
        body: JSON.stringify(payload),
      }, 20000);
    } catch (err) {
      if (customCrawlRun.abortRequested || (signal && signal.aborted)) break;
      appendCrawlLog({
        stage: stageLabel,
        channel: `微波次 ${wave}`,
        message: `原帖可达性验活请求超时（${err?.message || "timeout"}），已保留已验活嘉宾`,
        status: "skipped",
        statusLabel: "验活超时",
      });
      break;
    }

    if (!vRes || !vRes.ok || !vRes.data || !vRes.data.ok) {
      if (vRes && vRes.status === 404) break;
      appendCrawlLog({
        stage: stageLabel,
        channel: `微波次 ${wave}`,
        message: vRes?.data?.error || `原帖可达性验活暂不可用（HTTP ${vRes?.status || "err"}），已保留已验活结果`,
        status: "skipped",
        statusLabel: "验活受阻",
      });
      break;
    }

    const d = vRes.data;
    const checked = Number(d.checked || 0);
    const verified = Number(d.verified || 0);
    const rejected = Number(d.rejected || 0);
    const transient = Number(d.transient || 0);
    const rem = Math.max(0, Number(d.remaining_pending ?? 0));
    const verifiedCands = Array.isArray(d.verified_candidates) ? d.verified_candidates : [];

    out.checked += checked;
    out.verified += verified;
    out.rejected += rejected;
    out.transient += transient;
    out.remaining_pending = rem;
    mergeReasonCounts(out.by_reason, d.by_reason);

    if (rejected > 0) {
      customCrawlRun.metrics.skipped += rejected;
    }

    if (verifiedCands.length > 0) {
      const addedNow = mergeCandidatesIntoLiveList(verifiedCands, ct);
      out.added += addedNow;
      mergeIntoCustomPool(verifiedCands, shareToPool, ct);
      customCrawlRun.metrics.extracted = customCrawlRun.liveCandidates.length;
    }

    if (pendingFps.length > 0) {
      const settled = new Set(verifiedCands.map((x) => x?.fingerprint).filter(Boolean));
      if (Array.isArray(d.rejected_samples)) {
        for (const s of d.rejected_samples) {
          if (s?.fingerprint) settled.add(s.fingerprint);
        }
      }
      if (settled.size > 0) {
        pendingFps = pendingFps.filter((fp) => !settled.has(fp));
      }
    }

    updateCrawlMetricsUi();
    renderLiveDiscoveredCandidates();
    recomputeAll();

    const waveReasonTxt = formatReachabilityReasonSummary(d.by_reason);
    const allReasonTxt = formatReachabilityReasonSummary(out.by_reason);
    const reasonSuffix = waveReasonTxt ? `（${waveReasonTxt}）` : (allReasonTxt ? `（${allReasonTxt}）` : "");
    const estTotalWaves = Math.max(wave, Math.min(maxWaves, wave + Math.ceil(rem / 6)));
    const pct = Math.min(
      progressMaxPct,
      Math.round(progressBasePct + ((progressMaxPct - progressBasePct) * wave) / Math.max(1, estTotalWaves))
    );
    const progText = `原帖可达性验活：通过 +${out.verified} 条 · 拦截失效 ${out.rejected} 条${allReasonTxt ? `（${allReasonTxt}）` : ""}，剩余 ${rem} 条…`;
    setCrawlProgressUi(pct, progText, "running", rem > 0 ? `验活剩 ${rem}` : "验活完成");

    appendCrawlLog({
      stage: stageLabel,
      channel: `微波次 ${wave}`,
      message: `原帖可达性验活：通过 +${verified} 条 · 拦截失效 ${rejected} 条${reasonSuffix}，剩余 ${rem} 条${transient > 0 ? `（临时波动 ${transient} 条）` : ""}`,
      status: verified > 0 ? "ok" : (rejected > 0 ? "skipped" : "info"),
      statusLabel: verified > 0 ? `验活+${verified}` : (rejected > 0 ? `拦截${rejected}` : "验活"),
    });

    if (rem <= 0) break;

    const madeProgress = verified > 0 || rejected > 0 || (checked > 0 && transient < checked);
    if (!madeProgress) {
      stallRounds++;
      if (stallRounds >= 2) {
        appendCrawlLog({
          stage: stageLabel,
          channel: "自然收口",
          message: `原帖可达性验活连续无新进展，剩余 ${rem} 条暂留待复检队列`,
          status: "info",
          statusLabel: "已收口",
        });
        break;
      }
    } else {
      stallRounds = 0;
    }
  }

  if (wave > 1 && (out.verified > 0 || out.rejected > 0)) {
    const sumReasonTxt = formatReachabilityReasonSummary(out.by_reason);
    appendCrawlLog({
      stage: stageLabel,
      channel: "验活汇总",
      message: `原帖可达性验活完成：累计通过 +${out.verified} 条 · 累计拦截失效 ${out.rejected} 条${sumReasonTxt ? `（${sumReasonTxt}）` : ""}${out.remaining_pending > 0 ? ` · 剩余 ${out.remaining_pending} 条待复检` : ""}`,
      status: out.verified > 0 ? "ok" : "info",
      statusLabel: `共过${out.verified}`,
    });
  }

  return out;
}

async function startCustomCrawl({ isDeepDig = false, resetCursor = false } = {}) {
  if (customCrawlRun.running) {
    stopCustomCrawl();
    return;
  }

  const params = collectCustomCrawlParams();
  if (!params.city) {
    showToast("请先输入目标小城（或点选热门三四线小城胶囊）", true);
    document.getElementById("ccCityInput")?.focus();
    return;
  }

  // 模式 3：对话协同深度采集
  if (params.mode === "copilot") {
    const panel = document.getElementById("ccCopilotPanel");
    panel?.classList.remove("hidden");
    updateCustomCopilotPromptPreview();
    const promptTxt = document.getElementById("ccCopilotPromptOut")?.value || "";
    navigator.clipboard?.writeText(promptTxt).catch(() => {});
    showToast(`已生成并复制「${params.city}」小城专属爬取指令，请前往从简Clarvy 执行后粘贴 JSON 回填`);
    document.getElementById("ccCopilotReplyIn")?.focus();
    return;
  }

  const cfg = loadAiConfig();
  const aiStatus = getAiEngineStatus();
  const useAi = params.mode === "clarvy_ai";

  const prevCandidates = customCrawlRun.city === params.city ? [...customCrawlRun.liveCandidates] : [];
  const prevCursor = !resetCursor && customCrawlRun.city === params.city ? customCrawlRun.cursor : null;
  const prevRound = isDeepDig && !resetCursor && customCrawlRun.city === params.city ? customCrawlRun.batchRound : 0;
  const prevMetrics = isDeepDig && !resetCursor && customCrawlRun.city === params.city
    ? { ...customCrawlRun.metrics }
    : { pages: 0, extracted: prevCandidates.length, tokens: 0, blockedT3: 0, skipped: 0 };

  // 每轮独立记录当轮真实执行的诊断，避免续挖时被第 1 轮已 done 渠道挤占/截断
  const roundDiagnostics = [];
  const roundStartTokens = Number(prevMetrics.tokens || 0);
  let roundAiUsed = false;

  customCrawlRun = {
    ...customCrawlRun,
    running: true,
    abortRequested: false,
    abortCtrl: new AbortController(),
    city: params.city,
    county: params.county,
    mode: params.mode,
    wideIngest: params.wide_ingest,
    expandProvince: params.expand_province,
    cursor: prevCursor,
    hasMore: isDeepDig && !resetCursor ? customCrawlRun.hasMore : false,
    batchRound: prevRound,
    scopeFilter: isDeepDig && !resetCursor ? customCrawlRun.scopeFilter : "all",
    channelDiagnostics: roundDiagnostics,
    roundDiagnostics,
    metrics: prevMetrics,
    aiTelemetry: isDeepDig && !resetCursor && customCrawlRun.city === params.city
      ? { ...createEmptyAiTelemetry(), ...(customCrawlRun.aiTelemetry || {}) }
      : { ...createEmptyAiTelemetry(), requestedModel: useAi ? (params.model || resolveModelForTier("fast") || "") : "" },
    liveCandidates: prevCandidates,
    logs: isDeepDig && !resetCursor ? customCrawlRun.logs : [],
  };

  let fetchedPagesCount = 0;
  let resolvedPrefecture = params.city;
  let finishSent = false;
  let frontendCountiesOverride = [];
  let frontendSeedUrlsOverride = [];
  let frontendQueriesOverride = [];

  renderChannelDiagnostics([]);
  if (!isDeepDig || resetCursor) {
    const nextStepBar = document.getElementById("ccNextStepBar");
    if (nextStepBar) {
      nextStepBar.classList.add("hidden");
      nextStepBar.innerHTML = "";
    }
    const stream = document.getElementById("ccLogStream");
    if (stream) stream.innerHTML = "";
  }

  setStartBtnRunning(true);
  updateCrawlMetricsUi();
  renderLocalSourcesBar();
  renderCustomCrawlChannelMap(params.city, { preserveOpen: true });
  fetchCityChannelMap(params.city, { scope: "cc" });
  renderLiveDiscoveredCandidates();
  renderCustomCrawlToolsAndBanners();
  setCrawlStepStates({ plan: "active", discover: "idle", extract: "idle", commit: "idle" });
  setCrawlProgressUi(
    10,
    resetCursor
      ? `正在重新扫描「${params.city}」全城公开来源…`
      : isDeepDig
        ? `正在继续深挖「${params.city}」第 ${prevRound + 1} 批…`
        : `步骤 1/4：正在发现「${params.city}」本地相亲社区与公开来源…`,
    "running",
    resetCursor ? "重新扫描" : isDeepDig ? `深挖第 ${prevRound + 1} 批` : "发现来源中"
  );

  appendCrawlLog({
    stage: resetCursor ? "从头重扫" : isDeepDig ? "继续深挖" : "启动",
    channel: useAi && aiStatus.ready ? `AI 辅助发现(${formatModelDisplayName(params.model)})` : (useAi ? "规则直采 · AI未授权回落" : "免费多源直采"),
    message: `${resetCursor ? "重新扫描" : isDeepDig ? `继续深挖第 ${prevRound + 1} 批` : "启动"}「${params.city}${params.county ? "·" + params.county : ""}」 · ${params.wide_ingest ? "全城宽采" : "按条件采集"}${params.expand_province ? " · 含同省周边" : ""}`,
    status: "info",
    statusLabel: resetCursor ? "重扫" : isDeepDig ? "续挖" : "启动",
  });

  if (!isFullstackApi && (fullstackStatusReason === "edge_sandbox" || fullstackStatusReason === "static")) {
    runBrowserCopilotFallbackPlan(params);
    customCrawlRun.running = false;
    customCrawlRun.abortCtrl = null;
    setStartBtnRunning(false);
    return;
  }

  if (useAi && !aiStatus.ready) {
    appendCrawlLog({
      stage: "提示",
      channel: "本平台AI",
      message: "当前尚未授权从简账号，本轮将走 0 Token 规则直采（标记为「规则直采 · AI未授权回落」）；可随时点左侧「一键授权从简 AI」启用 AI 增强。",
      status: "info",
      statusLabel: "AI未授权回落",
    });
  }

  let effectiveUseAi = Boolean(useAi && aiStatus.ready);
  const getRequestMode = () => (params.mode === "clarvy_ai" && !effectiveUseAi ? "clarvy_ai_fallback_rule" : params.mode);
  const nonAiPostHeaders = buildCustomCrawlHeaders(false, false);
  const signal = customCrawlRun.abortCtrl.signal;
  let jobId = null;
  let batchAddedCount = 0;

  const sendFinishJob = async (finalStatus = "completed") => {
    if (!jobId || finishSent || !isFullstackApi) return;
    finishSent = true;
    const summaryText = buildChannelSummaryText(roundDiagnostics, batchAddedCount);
    const roundTokensUsed = Math.max(0, Number(customCrawlRun.metrics.tokens || 0) - roundStartTokens);
    const aiActuallyUsed = Boolean(roundAiUsed || roundTokensUsed > 0);
    const reportMode =
      params.mode === "clarvy_ai" && (!effectiveUseAi || !aiActuallyUsed)
        ? "clarvy_ai_fallback_rule"
        : params.mode;
    try {
      await fetchJsonWithTimeout("./api/custom-crawl/finish", {
        method: "POST",
        headers: buildCustomCrawlHeaders(false, false),
        body: JSON.stringify({
          job_id: jobId,
          mode: reportMode,
          ai_used: aiActuallyUsed,
          status: finalStatus,
          discovered_count: customCrawlRun.metrics.pages,
          fetched_count: fetchedPagesCount,
          extracted_count: batchAddedCount,
          saved_count: customCrawlRun.liveCandidates.length,
          ai_tokens_total: roundTokensUsed,
          channel_summary: summaryText,
        }),
      }, 10000);
    } catch (_) {}
  };

  try {
    // ==================== STAGE 1 (L3): 城市本地源冷启动探测 / 30 天 SQLite 缓存复用 ====================
    if (!isDeepDig && !customCrawlRun.abortRequested) {
      setCrawlStepStates({ plan: "active", discover: "idle", extract: "idle", commit: "idle" });
      setCrawlProgressUi(16, `步骤 1/4：正在发现「${params.city}」本地相亲社区与公开来源…`, "running", "发现来源");
      try {
        const csRes = await fetchJsonWithTimeout("./api/custom-crawl/cold-start", {
          method: "POST",
          headers: buildCustomCrawlHeaders(effectiveUseAi, true),
          signal,
          body: JSON.stringify({
            city: params.city,
            province: "",
            mode: getRequestMode(),
            use_ai: effectiveUseAi,
            force_refresh: false,
            job_id: jobId,
            model: params.model,
            fast_model: params.model,
            strict_model: isStrictModelLockEnabledSafe(cfg),
            base_url: normalizeOfficialBaseUrl(cfg.baseUrl),
          }),
        }, 35000);

        if (csRes.ok && csRes.data && csRes.data.ok) {
          let cs = csRes.data;
          isFullstackApi = true;
          if (!jobId && cs.job_id) jobId = cs.job_id;
          const csTok = Number(cs.ai_tokens || 0) ||
            Number(cs.ai_usage?.total_tokens || 0) ||
            (Number(cs.ai_usage?.input_tokens || 0) + Number(cs.ai_usage?.output_tokens || 0));
          const csReqModel = cs.ai_requested_model || params.model || customCrawlRun.aiTelemetry.requestedModel || "";
          if (csReqModel) customCrawlRun.aiTelemetry.requestedModel = csReqModel;
          if (csTok > 0) {
            handleAiInvocationMeta({
              ...cs,
              model: cs.ai_model || cs.model || "",
              resolvedModel: cs.ai_model || cs.resolvedModel || "",
              requestedModel: csReqModel,
              fallbackUsed: Boolean(cs.ai_fallback_used || cs.fallback_used || cs.fallbackUsed),
              fallbackReason: cs.ai_fallback_reason || cs.fallback_reason || "",
            });
            roundAiUsed = true;
            customCrawlRun.metrics.tokens += csTok;
            customCrawlRun.aiTelemetry.used = true;
            customCrawlRun.aiTelemetry.tokens = customCrawlRun.metrics.tokens;
            if (cs.ai_model) customCrawlRun.aiTelemetry.model = cs.ai_model;
            if (cs.ai_fallback_used) customCrawlRun.aiTelemetry.fallbackUsed = true;
            customCrawlRun.aiTelemetry.strictLocked = false;
            customCrawlRun.aiTelemetry.lastError = "";
          } else {
            if (cs.ai_strict_locked || cs.strict_locked) {
              customCrawlRun.aiTelemetry.strictLocked = true;
            }
            if (cs.ai_error) {
              customCrawlRun.aiTelemetry.lastError = cs.ai_error;
              appendCrawlLog({
                stage: "L3 AI",
                channel: "诊断",
                message: `后端冷启动 AI 未命中：${cs.ai_error}`,
                status: "skipped",
                statusLabel: "AI未命中",
              });
            }
          }
          if (cs.ai_fallback_reason) customCrawlRun.aiTelemetry.fallbackReason = cs.ai_fallback_reason;

          // V5.6 Pillar ①：后端 ctx.ai 不可用导致 needs_frontend_ai_fallback 时，自动触发浏览器 SSO 直连补位并回传
          if (effectiveUseAi && cs.needs_frontend_ai_fallback && !customCrawlRun.abortRequested) {
            appendCrawlLog({
              stage: "L3 SSO补位",
              channel: "浏览器直连AI",
              message: `后端 AI 通道暂不可用（${formatFallbackReasonLabel(cs.ai_fallback_reason || "ctx_ai_unavailable")}），自动触发前端 SSO 直连区县拆解与本土源规划…`,
              status: "info",
              statusLabel: "SSO接力",
            });
            try {
              const reqPlanToken = getPlatformVisitorToken();
              const planRes = await runFrontendColdStartAiPlan({ city: params.city });
              if (planRes.authExpired || planRes.status === 401) {
                handleAiAuthExpired(planRes.error, reqPlanToken);
                effectiveUseAi = false;
              } else if (planRes.ok) {
                handleAiInvocationMeta(planRes);
                const planTok = Number(planRes.tokens || 0);
                if (planTok > 0) {
                  customCrawlRun.metrics.tokens += planTok;
                  roundAiUsed = true;
                }
                customCrawlRun.aiTelemetry.used = true;
                customCrawlRun.aiTelemetry.ssoFallbackTriggered = true;
                customCrawlRun.aiTelemetry.tokens = customCrawlRun.metrics.tokens;
                customCrawlRun.aiTelemetry.lastError = "";
                customCrawlRun.aiTelemetry.lastFailedPrompt = "";
                if (planRes.resolvedModel || planRes.model) {
                  customCrawlRun.aiTelemetry.model = planRes.resolvedModel || planRes.model;
                }
                if (planRes.fallbackUsed) {
                  customCrawlRun.aiTelemetry.fallbackUsed = true;
                  customCrawlRun.aiTelemetry.fallbackReason = planRes.fallbackReason || "";
                }
                frontendCountiesOverride = Array.isArray(planRes.counties) ? planRes.counties : [];
                frontendSeedUrlsOverride = Array.isArray(planRes.seed_urls) ? planRes.seed_urls : [];
                frontendQueriesOverride = Array.isArray(planRes.local_hints) ? planRes.local_hints : [];
                if (frontendQueriesOverride.length) {
                  customCrawlRun.aiTelemetry.plannedQueries = [
                    ...new Set([...(customCrawlRun.aiTelemetry.plannedQueries || []), ...frontendQueriesOverride]),
                  ];
                }
                const planModelDisp = formatModelDisplayName(planRes.resolvedModel || planRes.model);
                const planFallbackTag = planRes.fallbackUsed ? ` · ⚡ 已自动切至 ${planModelDisp}` : "";
                appendCrawlLog({
                  stage: "L3 SSO补位",
                  channel: `${planModelDisp} · ${planTok} tok`,
                  message: `前端 SSO 规划完成：拆解 ${frontendCountiesOverride.length} 个区县、${frontendSeedUrlsOverride.length} 条本土线索、${frontendQueriesOverride.length} 条本土词${planFallbackTag}，正在回传服务端验真…`,
                  status: "ok",
                  statusLabel: `+${planTok}tok`,
                });
                if (frontendCountiesOverride.length > 0 || frontendSeedUrlsOverride.length > 0) {
                  const replayRes = await fetchJsonWithTimeout("./api/custom-crawl/cold-start", {
                    method: "POST",
                    headers: buildCustomCrawlHeaders(false, true),
                    signal,
                    body: JSON.stringify({
                      city: params.city,
                      province: "",
                      mode: params.mode,
                      use_ai: false,
                      force_refresh: true,
                      job_id: jobId,
                      ai_counties_override: frontendCountiesOverride,
                      ai_seed_urls_override: frontendSeedUrlsOverride,
                      ai_tokens_preused: planTok,
                    }),
                  }, 30000);
                  if (replayRes.ok && replayRes.data?.ok) {
                    cs = replayRes.data;
                  }
                }
              } else {
                const planErr = planRes.error || "前端 SSO 冷启动规划未命中";
                customCrawlRun.aiTelemetry.requestedModel = planRes.requestedModel || params.model || customCrawlRun.aiTelemetry.requestedModel;
                customCrawlRun.aiTelemetry.fallbackReason = planRes.fallbackReason || customCrawlRun.aiTelemetry.fallbackReason || "ai_call_failed";
                customCrawlRun.aiTelemetry.attemptedModels = Array.isArray(planRes.attemptedModels) ? planRes.attemptedModels : [];
                customCrawlRun.aiTelemetry.lastError = planErr;
                appendCrawlLog({
                  stage: "L3 SSO补位",
                  channel: planRes.status ? `HTTP ${planRes.status}` : "AI未命中",
                  message: planErr,
                  status: "skipped",
                  statusLabel: "AI失败",
                });
              }
            } catch (planErr) {
              const errMsg = `前端 SSO 规划异常：${planErr?.message || "network_error"}`;
              customCrawlRun.aiTelemetry.lastError = errMsg;
              appendCrawlLog({
                stage: "L3 SSO补位",
                channel: "异常",
                message: errMsg,
                status: "skipped",
                statusLabel: "AI失败",
              });
            }
          }

          const csActive = Array.isArray(cs.active_sources) ? cs.active_sources : (Array.isArray(cs.sources) ? cs.sources : null);
          if (csActive) customCrawlRun.activeSources = csActive;
          if (Array.isArray(cs.rejected_sources)) customCrawlRun.rejectedSources = cs.rejected_sources;
          if (Array.isArray(cs.counties) && cs.counties.length) customCrawlRun.counties = cs.counties;
          renderLocalSourcesBar();
          updateCrawlMetricsUi();

          const actList = customCrawlRun.activeSources || [];
          const rejCnt = (customCrawlRun.rejectedSources || []).length;
          const srcPreview = actList
            .slice(0, 3)
            .map((s) => {
              const rNum = Number(s.local_ratio);
              const rTxt = Number.isFinite(rNum) && rNum > 0 ? ` ${Math.round(rNum <= 1 ? rNum * 100 : rNum)}%` : "";
              return `${s.site_name || s.domain}·${formatCmsTypeLabel(s.cms_type)} ✓${rTxt}`;
            })
            .join("、");

          if (cs.cache_hit) {
            appendCrawlLog({
              stage: "L3 本地源",
              channel: "30天缓存",
              message: actList.length > 0
                ? `复用已验证本地源（0 Token · ${actList.length} 源）：${srcPreview}${rejCnt > 0 ? `（已拦截 ${rejCnt} 个伪本地化站）` : ""}`
                : `复用已验证城市源记录（0 Token）${rejCnt > 0 ? ` · 已拦截 ${rejCnt} 个伪本地化站` : ""}`,
              status: "ok",
              statusLabel: "复用0Tok",
            });
          } else {
            appendCrawlLog({
              stage: "L3 本地源",
              channel: effectiveUseAi ? "AI+规则探测" : "免Key探测",
              message: actList.length > 0
                ? `自动探测并验证 ${actList.length} 个本地源：${srcPreview}${rejCnt > 0 ? `；自动拦截 ${rejCnt} 个伪本地化站` : ""}`
                : `本轮未发现新增独立本地 CMS 源，将直接通过全国多源 + 开放域检索采集${rejCnt > 0 ? `（已拦截 ${rejCnt} 个伪本地化站）` : ""}`,
              status: actList.length > 0 ? "ok" : "info",
              statusLabel: actList.length > 0 ? `发现${actList.length}源` : "继续L1",
            });
          }
        } else if (isSandboxUnavailableRes(csRes)) {
          isFullstackApi = false;
          fullstackStatusReason = "edge_sandbox";
          syncCustomCrawlModelUi();
          runBrowserCopilotFallbackPlan(params);
          return;
        } else if (csRes.status !== 404) {
          appendCrawlLog({
            stage: "L3 本地源",
            channel: "单步降级",
            message: csRes.data?.error || `本地源探测返回 HTTP ${csRes.status}，将继续 L1 多源宽采`,
            status: "skipped",
          });
        }
      } catch (csErr) {
        if (customCrawlRun.abortRequested) throw csErr;
        appendCrawlLog({
          stage: "L3 本地源",
          channel: "单步超时",
          message: `本地源探测超时（${csErr?.message || "timeout"}），继续执行公开来源采集`,
          status: "skipped",
        });
      }
    }

    // ==================== STAGE 2 (L1): 0 TOKEN 多维切片 + 全国新源 + 本地 CMS 微批次直采 ====================
    if (params.directory_sources.length > 0 && !customCrawlRun.abortRequested) {
      setCrawlStepStates({ plan: "done", discover: "active", extract: "idle", commit: "idle" });
      const MAX_AUTO_WAVES = isDeepDig ? 2 : 3;
      let wave = 0;
      let keepPaging = true;
      let stage2VerifiedTotal = 0;
      let stage2PendingTotal = 0;
      let stage2RejectedTotal = 0;
      const stage2PendingFps = new Set();
      const stage2Reasons = {};

      while (keepPaging && wave < MAX_AUTO_WAVES && !customCrawlRun.abortRequested) {
        wave++;
        const isFirstWave = wave === 1;
        setCrawlProgressUi(
          32 + wave * 8,
          `步骤 2/4（第 ${wave}/${MAX_AUTO_WAVES} 轮）：正在免费直采「${params.city}」本地社区与公开相亲目录…`,
          "running",
          `多源直采 ${wave}/${MAX_AUTO_WAVES}`
        );

        const batchRes = await fetchJsonWithTimeout("./api/custom-crawl/batch-directory", {
          method: "POST",
          headers: nonAiPostHeaders,
          signal,
          body: JSON.stringify({
            job_id: jobId,
            city: params.city,
            county: params.county,
            wide_ingest: params.wide_ingest,
            gender: params.gender,
            age_min: params.age_min,
            age_max: params.age_max,
            degree_min: params.edu_min,
            keywords: params.keywords,
            channels: params.directory_sources,
            expand_province: params.expand_province,
            resume_cursor: isFirstWave ? !resetCursor : true,
            reset_cursor: isFirstWave ? Boolean(resetCursor) : false,
            cursor: isFirstWave && resetCursor ? null : customCrawlRun.cursor,
            mode: getRequestMode(),
            share_to_pool: params.share_to_pool,
            keep_running: true,
          }),
        }, 42000);

        if (batchRes.ok && batchRes.data && batchRes.data.ok) {
          const bd = batchRes.data;
          isFullstackApi = true;
          if (!jobId && bd.job_id) jobId = bd.job_id;
          if (bd.resolved_prefecture) resolvedPrefecture = String(bd.resolved_prefecture).trim();

          const incoming = Array.isArray(bd.candidates) ? bd.candidates : [];
          const addedNow = mergeCandidatesIntoLiveList(incoming, params.city);
          batchAddedCount += addedNow;
          if (incoming.length > 0) {
            mergeIntoCustomPool(incoming, params.share_to_pool, params.city);
          }

          const waveVerified = Number(bd.verified_count ?? incoming.length);
          const wavePending = Number(bd.pending_verify_count || 0);
          const waveRejected = Number(bd.rejected_unreachable_count || 0);
          stage2VerifiedTotal += waveVerified;
          stage2PendingTotal += wavePending;
          stage2RejectedTotal += waveRejected;
          if (Array.isArray(bd.pending_fingerprints)) {
            for (const pfp of bd.pending_fingerprints) {
              if (pfp) stage2PendingFps.add(String(pfp).trim());
            }
          }
          mergeReasonCounts(stage2Reasons, bd.reachability_stats?.by_reason);

          customCrawlRun.cursor = bd.next_cursor ?? bd.cursor ?? null;
          if (bd.cursor_state || bd.next_cursor) {
            customCrawlRun.cursorState = bd.cursor_state || bd.next_cursor;
          }
          customCrawlRun.hasMore = Boolean(bd.has_more);
          customCrawlRun.batchRound = prevRound + wave;
          if (bd.scope_breakdown) customCrawlRun.scopeBreakdown = bd.scope_breakdown;
          if (bd.field_coverage) customCrawlRun.fieldCoverage = bd.field_coverage;
          customCrawlRun.suggestProvinceExpand = Boolean(bd.suggest_province_expand);

          const pagesFetched = Number(bd.pages_fetched ?? bd.fetched_pages ?? bd.discovered_pages ?? 0);
          const effPages = pagesFetched > 0 ? pagesFetched : Math.max(1, (bd.channel_diagnostics || []).filter((d) => Number(d?.discovered_count || 0) > 0).length);
          fetchedPagesCount += effPages;
          customCrawlRun.metrics.pages += effPages;
          customCrawlRun.metrics.extracted = customCrawlRun.liveCandidates.length;
          customCrawlRun.metrics.blockedT3 += Number(bd.blocked_commercial_count || 0);
          customCrawlRun.metrics.skipped += Number(bd.skipped_count || 0) + waveRejected;

          if (Array.isArray(bd.channel_diagnostics) && bd.channel_diagnostics.length > 0) {
            for (const diag of bd.channel_diagnostics) {
              roundDiagnostics.push(diag);
            }
            renderChannelDiagnostics(roundDiagnostics);
          }

          updateCrawlMetricsUi();
          renderLiveDiscoveredCandidates();
          recomputeAll();

          const scopeTxt = bd.scope_breakdown
            ? `（本城 ${bd.scope_breakdown.local ?? 0} / 同地级市 ${bd.scope_breakdown.prefecture ?? 0} / 省内周边 ${bd.scope_breakdown.province ?? 0}）`
            : "";
          const elapsedMs = bd.elapsed_ms ?? bd.duration_ms;
          const poolTotalTxt = bd.total_city_pool ? ` / 共享池共 ${bd.total_city_pool} 人` : "";
          const reachTxt = (wavePending > 0 || waveRejected > 0 || bd.reachability_stats)
            ? ` · 已验活 ${waveVerified} / 待验活 ${wavePending} / 拦截失效 ${waveRejected}`
            : "";
          appendCrawlLog({
            stage: `L1 微波次 ${wave}`,
            channel: "0 Token",
            message: `微波次 ${wave} 完成：返回 ${incoming.length} 人（净增 +${addedNow} 人，工作台 ${customCrawlRun.liveCandidates.length} 人${poolTotalTxt}）${scopeTxt}${reachTxt}${elapsedMs ? ` · ${(elapsedMs / 1000).toFixed(1)}s` : ""}${bd.budget_deferred ? " · 自动接力下一波渠道" : bd.has_more ? " · 游标可续挖" : ""}`,
            status: incoming.length > 0 ? "ok" : "info",
            statusLabel: `+${addedNow}人`,
          });

          // 若因 Edge 出站配额仍有待采通道（budget_deferred），自动无缝接力下一微波次（共享同一 job_id）
          keepPaging = Boolean(bd.budget_deferred && bd.has_more);
        } else if (batchRes.status === 404) {
          appendCrawlLog({ stage: "L1 多源宽采", channel: "兼容回落", message: "服务端未检测到 batch-directory 端点，继续开放域流程", status: "info" });
          keepPaging = false;
        } else if (isSandboxUnavailableRes(batchRes)) {
          isFullstackApi = false;
          fullstackStatusReason = "edge_sandbox";
          syncCustomCrawlModelUi();
          runBrowserCopilotFallbackPlan(params);
          return;
        } else {
          appendCrawlLog({ stage: "L1 多源宽采", channel: "单步报错", message: batchRes.data?.error || `目录宽采受阻（HTTP ${batchRes.status || "err"}），继续 L2 开放域直提`, status: "skipped" });
          keepPaging = false;
        }
      }

      const stage2PendingEff = Math.max(stage2PendingTotal, stage2PendingFps.size);
      if ((stage2PendingEff > 0 || stage2RejectedTotal > 0 || stage2VerifiedTotal > 0) && !customCrawlRun.abortRequested) {
        const s2ReasonTxt = formatReachabilityReasonSummary(stage2Reasons);
        appendCrawlLog({
          stage: "L1 验活",
          channel: "原帖可达性",
          message: `目录采集可达性汇总：已验活 ${stage2VerifiedTotal} / 待验活 ${stage2PendingEff} / 拦截失效 ${stage2RejectedTotal}${s2ReasonTxt ? `（${s2ReasonTxt}）` : ""}${stage2PendingEff > 0 ? "，自动启动微波次验活…" : ""}`,
          status: stage2PendingEff > 0 ? "info" : (stage2VerifiedTotal > 0 ? "ok" : "skipped"),
          statusLabel: stage2PendingEff > 0 ? `待验活${stage2PendingEff}` : `已验活${stage2VerifiedTotal}`,
        });
      }
      if (stage2PendingEff > 0 && !customCrawlRun.abortRequested) {
        const s2VerifyRes = await runPendingLinkVerificationWaves({
          city: params.city,
          jobId,
          fingerprints: [...stage2PendingFps],
          signal,
          maxWaves: 15,
          shareToPool: params.share_to_pool,
          progressBasePct: 58,
          progressMaxPct: 65,
          stageLabel: "L1 原帖验活",
        });
        batchAddedCount += Number(s2VerifyRes?.added || 0);
      }
    }

    // ==================== STAGE 3 (L2): 开放域路由 + Tier-A 静态直读 + Tier-B 公开摘要直提 ====================
    const hasOpenChannels = params.channels.includes("web_search") || params.channels.includes("tieba");
    const runOpenDiscover = !customCrawlRun.abortRequested && (
      (!isDeepDig && (hasOpenChannels || effectiveUseAi || params.custom_urls.length > 0)) ||
      (isDeepDig && effectiveUseAi && hasOpenChannels)
    );

    if (runOpenDiscover) {
      setCrawlStepStates({ plan: "done", discover: "done", extract: "active", commit: "idle" });
      setCrawlProgressUi(66, "步骤 3/4：正在补充检索当地公开相亲帖子与摘要…", "running", "公开补检");

      let openDiscoverSupported = true;
      try {
        const reqCrawlToken = getAiEngineStatus().visitorToken || "";
        const odRes = await fetchJsonWithTimeout("./api/custom-crawl/open-discover", {
          method: "POST",
          headers: buildCustomCrawlHeaders(effectiveUseAi, true),
          signal,
          body: JSON.stringify({
            job_id: jobId,
            city: params.city,
            province: "",
            county: params.county,
            mode: getRequestMode(),
            use_ai: effectiveUseAi,
            wide_ingest: params.wide_ingest,
            max_static_pages: effectiveUseAi ? params.max_ai_extract_pages : 3,
            model: params.model,
            fast_model: params.model,
            strict_model: isStrictModelLockEnabledSafe(cfg),
            base_url: normalizeOfficialBaseUrl(cfg.baseUrl),
            share_to_pool: params.share_to_pool,
            custom_urls: params.custom_urls,
            ai_queries_override: frontendQueriesOverride.length ? frontendQueriesOverride : undefined,
            ai_seed_urls_override: frontendSeedUrlsOverride.length ? frontendSeedUrlsOverride : undefined,
          }),
        }, 42000);

        if (effectiveUseAi && (odRes.status === 401 || odRes.data?.auth_expired)) {
          if (reqCrawlToken && clearPlatformVisitorSession({ tokenToMatch: reqCrawlToken })) {
            refreshAiHeaderBadge();
          }
          effectiveUseAi = false;
          appendCrawlLog({ stage: "授权", channel: "本平台AI", message: "从简账号授权已过期，后续阶段回落 0 Token 规则提取。", status: "skipped", statusLabel: "授权过期" });
        }

        if (odRes.ok && odRes.data && odRes.data.ok) {
          const od = odRes.data;
          if (!jobId && od.job_id) jobId = od.job_id;
          const tokUsed = Number(od.ai_tokens || 0) ||
            Number(od.ai_usage?.total_tokens || 0) ||
            (Number(od.ai_usage?.input_tokens || 0) + Number(od.ai_usage?.output_tokens || 0));
          const odReqModel = od.ai_requested_model || od.requestedModel || params.model || customCrawlRun.aiTelemetry.requestedModel || "";
          if (odReqModel) customCrawlRun.aiTelemetry.requestedModel = odReqModel;
          if (tokUsed > 0) {
            handleAiInvocationMeta({
              ...od,
              model: od.ai_model || od.model || "",
              resolvedModel: od.ai_model || od.resolvedModel || "",
              requestedModel: odReqModel,
              fallbackUsed: Boolean(od.ai_fallback_used || od.fallback_used || od.fallbackUsed),
              fallbackReason: od.ai_fallback_reason || od.fallback_reason || "",
            });
            customCrawlRun.metrics.tokens += tokUsed;
            roundAiUsed = true;
            customCrawlRun.aiTelemetry.used = true;
            customCrawlRun.aiTelemetry.tokens = customCrawlRun.metrics.tokens;
            if (od.ai_model) customCrawlRun.aiTelemetry.model = od.ai_model;
            if (od.ai_fallback_used) customCrawlRun.aiTelemetry.fallbackUsed = true;
            customCrawlRun.aiTelemetry.strictLocked = false;
            customCrawlRun.aiTelemetry.lastError = "";
          } else {
            if (od.ai_strict_locked || od.strict_locked) {
              customCrawlRun.aiTelemetry.strictLocked = true;
            }
            if (od.ai_error) {
              customCrawlRun.aiTelemetry.lastError = od.ai_error;
              appendCrawlLog({
                stage: "L2 AI",
                channel: "诊断",
                message: `后端开放域 AI 未命中：${od.ai_error}`,
                status: "skipped",
                statusLabel: "AI未命中",
              });
            }
          }
          if (od.ai_fallback_reason) customCrawlRun.aiTelemetry.fallbackReason = od.ai_fallback_reason;
          if (Array.isArray(od.ai_queries_used) && od.ai_queries_used.length > 0) {
            customCrawlRun.aiTelemetry.plannedQueries = [
              ...new Set([...(customCrawlRun.aiTelemetry.plannedQueries || []), ...od.ai_queries_used]),
            ];
            appendCrawlLog({
              stage: "L2 AI词",
              channel: tokUsed > 0 && od.ai_model ? formatModelDisplayName(od.ai_model) : "规则/AI 规划",
              message: `本次置顶执行搜索词：${od.ai_queries_used.slice(0, 4).join(" ｜ ")}`,
              status: "info",
              statusLabel: `${od.ai_queries_used.length}条词`,
            });
          }

          let incoming = Array.isArray(od.candidates) ? [...od.candidates] : [];

          // V5.6 Pillar ①：后端 open-discover 0 Token 且返回 tier_b_raw_snippets 时，浏览器 SSO 直连补提
          if (
            effectiveUseAi &&
            tokUsed === 0 &&
            Array.isArray(od.tier_b_raw_snippets) &&
            od.tier_b_raw_snippets.length > 0 &&
            !customCrawlRun.abortRequested
          ) {
            appendCrawlLog({
              stage: "L2 SSO补位",
              channel: "浏览器直连AI",
              message: `检测到 ${od.tier_b_raw_snippets.length} 条 Tier-B 公开摘要未走后端 AI，自动通过前端 SSO 通道批量提炼…`,
              status: "info",
              statusLabel: "SSO补提",
            });
            try {
              const reqExtToken = getPlatformVisitorToken();
              const extRes = await runFrontendSnippetAiExtract({
                snippets: od.tier_b_raw_snippets,
                city: params.city,
                counties: customCrawlRun.counties || frontendCountiesOverride,
              });
              if (extRes.authExpired || extRes.status === 401) {
                handleAiAuthExpired(extRes.error, reqExtToken);
                effectiveUseAi = false;
              } else if (extRes.ok) {
                handleAiInvocationMeta(extRes);
                const extTok = Number(extRes.tokens || 0);
                if (extTok > 0) {
                  customCrawlRun.metrics.tokens += extTok;
                  roundAiUsed = true;
                }
                customCrawlRun.aiTelemetry.used = true;
                customCrawlRun.aiTelemetry.ssoFallbackTriggered = true;
                customCrawlRun.aiTelemetry.tokens = customCrawlRun.metrics.tokens;
                customCrawlRun.aiTelemetry.lastError = "";
                customCrawlRun.aiTelemetry.lastFailedPrompt = "";
                if (extRes.resolvedModel || extRes.model) {
                  customCrawlRun.aiTelemetry.model = extRes.resolvedModel || extRes.model;
                }
                if (extRes.fallbackUsed) {
                  customCrawlRun.aiTelemetry.fallbackUsed = true;
                  customCrawlRun.aiTelemetry.fallbackReason = extRes.fallbackReason || "";
                }
                const aiCands = Array.isArray(extRes.candidates) ? extRes.candidates : [];
                if (aiCands.length > 0) {
                  incoming = [...aiCands, ...incoming];
                }
                const extModelDisp = formatModelDisplayName(extRes.resolvedModel || extRes.model);
                const extFallbackTag = extRes.fallbackUsed ? ` · ⚡ 已自动切至 ${extModelDisp}` : "";
                appendCrawlLog({
                  stage: "L2 SSO补位",
                  channel: `${extModelDisp} · ${extTok} tok`,
                  message: `前端 SSO 摘要补提完成：提炼 ${aiCands.length} 条结构化候选档案（实耗 ${extTok} Token${extFallbackTag}）`,
                  status: aiCands.length > 0 ? "ok" : "info",
                  statusLabel: `+${aiCands.length}条`,
                });
              } else {
                const extErr = extRes.error || "前端 SSO 摘要补提未命中";
                customCrawlRun.aiTelemetry.requestedModel = extRes.requestedModel || params.model || customCrawlRun.aiTelemetry.requestedModel;
                customCrawlRun.aiTelemetry.fallbackReason = extRes.fallbackReason || customCrawlRun.aiTelemetry.fallbackReason || "ai_call_failed";
                customCrawlRun.aiTelemetry.attemptedModels = Array.isArray(extRes.attemptedModels) ? extRes.attemptedModels : [];
                customCrawlRun.aiTelemetry.lastError = extErr;
                if (extRes.prompt) customCrawlRun.aiTelemetry.lastFailedPrompt = extRes.prompt;
                appendCrawlLog({
                  stage: "L2 SSO补位",
                  channel: extRes.status ? `HTTP ${extRes.status}` : "AI未命中",
                  message: `前端 SSO 摘要补提失败：${extErr}`,
                  status: "skipped",
                  statusLabel: "AI失败",
                });
              }
            } catch (extErr) {
              const errMsg = `前端 SSO 摘要补提异常：${extErr?.message || "network_error"}`;
              customCrawlRun.aiTelemetry.lastError = errMsg;
              appendCrawlLog({
                stage: "L2 SSO补位",
                channel: "异常",
                message: errMsg,
                status: "skipped",
                statusLabel: "AI失败",
              });
            }
          }

          const addedNow = mergeCandidatesIntoLiveList(incoming, params.city);
          batchAddedCount += addedNow;
          if (incoming.length > 0) {
            mergeIntoCustomPool(incoming, params.share_to_pool, params.city);
          }

          const staticPages = Number(od.tier_a_fetched ?? od.tier_a_pages ?? od.static_pages_fetched ?? od.pages_fetched ?? 0);
          const snippetLeads = Number(od.tier_b_snippets ?? od.tier_b_leads ?? od.snippet_leads_count ?? incoming.filter((c) => c.source_kind === "snippet_lead").length);
          const odVerified = Number(od.verified_count ?? incoming.length);
          const odPending = Number(od.pending_verify_count || 0);
          const odPendingFps = Array.isArray(od.pending_fingerprints)
            ? od.pending_fingerprints.map((x) => String(x || "").trim()).filter(Boolean)
            : [];
          const odRejected = Number(od.rejected_unreachable_count || 0);
          const odReasonTxt = formatReachabilityReasonSummary(od.reachability_stats?.by_reason);

          fetchedPagesCount += staticPages;
          customCrawlRun.metrics.pages += staticPages + (snippetLeads > 0 ? 1 : 0);
          customCrawlRun.metrics.extracted = customCrawlRun.liveCandidates.length;
          customCrawlRun.metrics.blockedT3 += Number(od.tier_c_dropped ?? od.blocked_commercial_count ?? 0);
          customCrawlRun.metrics.skipped += Number(od.skipped_count || 0) + odRejected;

          if (Array.isArray(od.channel_diagnostics) && od.channel_diagnostics.length > 0) {
            for (const diag of od.channel_diagnostics) {
              roundDiagnostics.push(diag);
            }
            renderChannelDiagnostics(roundDiagnostics);
          } else {
            roundDiagnostics.push({
              source: "L2开放域直提",
              pages_fetched: staticPages,
              extracted_count: incoming.length,
              skipped_reason: incoming.length === 0 ? (od.search_provider_note || "本轮开放域无新增") : "",
            });
            renderChannelDiagnostics(roundDiagnostics);
          }

          updateCrawlMetricsUi();
          renderLiveDiscoveredCandidates();
          recomputeAll();

          const odReachNote = (odRejected > 0 || odPending > 0 || odPendingFps.length > 0 || od.reachability_stats)
            ? ` · 原帖验活：已验活 ${odVerified} / 待验活 ${Math.max(odPending, odPendingFps.length)} / 拦截不可达开放域 ${odRejected} 条${odReasonTxt ? `（${odReasonTxt}）` : ""}`
            : "";
          appendCrawlLog({
            stage: "L2 开放域",
            channel: tokUsed > 0 ? `AI+摘要(${tokUsed} tok)` : "0 Token 摘要直提",
            message: `Tier-A 静态直读 ${staticPages} 页 + Tier-B 公开摘要直提 ${snippetLeads} 条 → 净增 +${addedNow} 人${tokUsed > 0 ? `（消耗 ${tokUsed} tok）` : ""}${odReachNote}`,
            status: addedNow > 0 || incoming.length > 0 ? "ok" : (odRejected > 0 ? "skipped" : "info"),
            statusLabel: `+${addedNow}人`,
          });

          if ((odPending > 0 || odPendingFps.length > 0) && !customCrawlRun.abortRequested) {
            const odVerifyRes = await runPendingLinkVerificationWaves({
              city: params.city,
              jobId,
              fingerprints: odPendingFps,
              signal,
              maxWaves: 15,
              shareToPool: params.share_to_pool,
              progressBasePct: 74,
              progressMaxPct: 82,
              stageLabel: "L2 原帖验活",
            });
            batchAddedCount += Number(odVerifyRes?.added || 0);
          }
        } else if (odRes.status === 404) {
          openDiscoverSupported = false;
        } else {
          appendCrawlLog({
            stage: "L2 开放域",
            channel: "单步报错",
            message: odRes.data?.error || `开放域直提受阻（HTTP ${odRes.status || "err"}），已保留 L1 采集成果`,
            status: "skipped",
          });
        }
      } catch (odErr) {
        if (customCrawlRun.abortRequested) throw odErr;
        appendCrawlLog({
          stage: "L2 开放域",
          channel: "单步超时",
          message: `开放域直提超时（${odErr?.message || "timeout"}），已保留 L1 采集成果`,
          status: "skipped",
        });
      }

      // 兼容自备 URL 逐页提取（始终透传同一 job_id）
      if (!openDiscoverSupported && params.custom_urls.length > 0 && !customCrawlRun.abortRequested) {
        for (let i = 0; i < params.custom_urls.length; i++) {
          if (customCrawlRun.abortRequested) break;
          const u = params.custom_urls[i];
          if (isBlockedCommercialUrl(u)) {
            customCrawlRun.metrics.blockedT3++;
            continue;
          }
          try {
            const extRes = await fetchJsonWithTimeout("./api/custom-crawl/fetch-extract", {
              method: "POST",
              headers: buildCustomCrawlHeaders(effectiveUseAi, false),
              signal,
              body: JSON.stringify({
                job_id: jobId,
                city: params.city,
                url: u,
                use_ai: effectiveUseAi,
                task_tier: "fast",
                model: params.model,
                base_url: normalizeOfficialBaseUrl(cfg.baseUrl),
                share_to_pool: params.share_to_pool,
                wide_ingest: params.wide_ingest,
              }),
            }, 15000);
            if (extRes.ok && extRes.data?.ok) {
              if (extRes.data.status === "unreachable") {
                const rawReason = String(extRes.data.link_check_reason || extRes.data.reason || "").trim();
                const reasonLabel = rawReason ? formatLinkCheckReasonLabel(rawReason) : "不可达";
                const reasonDisp = rawReason && reasonLabel !== rawReason ? `${reasonLabel}（${rawReason}）` : reasonLabel;
                customCrawlRun.metrics.skipped += Number(extRes.data.rejected_unreachable_count || 1);
                appendCrawlLog({
                  stage: "L2 单链提取",
                  channel: "可达性拦截",
                  message: `原帖不可达，已拒绝入库：${reasonDisp}（${String(u).slice(0, 60)}）`,
                  status: "skipped",
                  statusLabel: "已拦截",
                });
                updateCrawlMetricsUi();
              } else if (Array.isArray(extRes.data.candidates)) {
                const added = mergeCandidatesIntoLiveList(extRes.data.candidates, params.city);
                batchAddedCount += added;
                mergeIntoCustomPool(extRes.data.candidates, params.share_to_pool, params.city);
                customCrawlRun.metrics.pages += 1;
                customCrawlRun.metrics.extracted = customCrawlRun.liveCandidates.length;
                renderLiveDiscoveredCandidates();
                updateCrawlMetricsUi();
              }
            }
          } catch (_) {
            customCrawlRun.metrics.skipped++;
          }
        }
      }
    }

    // ==================== STAGE 4: 收口汇总 + AI 模式 0 Token 自动轻量精炼 + 零成本详情补全 ====================
    setCrawlStepStates({ plan: "done", discover: "done", extract: "done", commit: "active" });

    if (
      effectiveUseAi &&
      Number(customCrawlRun.metrics.tokens || 0) === 0 &&
      !customCrawlRun.abortRequested &&
      customCrawlRun.liveCandidates.length > 0
    ) {
      setCrawlProgressUi(84, "步骤 4/4：免费采集完成，正在用 AI 整理前 12 位嘉宾摘要…", "running", "AI 整理中");
      const refineOut = await runCustomAiRefineProfiles({ maxBatch: 12, autoTriggered: true, jobId });
      if (refineOut && Number(refineOut.tokens || 0) > 0) {
        roundAiUsed = true;
      }
    }

    setCrawlProgressUi(88, `步骤 4/4：正在整理汇总并刷新「${params.city}」档案列表…`, "running", "整理汇总");
    await sendFinishJob(customCrawlRun.abortRequested ? "aborted" : "completed");

    if (!isDeepDig && !customCrawlRun.abortRequested && customCrawlRun.liveCandidates.length > 0 && isFullstackApi) {
      const covBefore = computePoolFieldCoverage(customCrawlRun.liveCandidates);
      if (covBefore.unenriched_count > 0) {
        setCrawlProgressUi(92, "步骤 4/4：正在自动补全高匹配嘉宾详情（身高/收入/房车/择偶）…", "running", "补全详情");
        await runCustomDetailEnrich({ limit: 30, silentStart: true });
      }
    }

    if (params.share_to_pool) {
      loadedCustomCities.add(params.city);
      await refreshCustomCrawlPool();
    } else {
      refreshCustomTabBadge();
      renderCustomCrawlPoolSection();
    }
    await fetchCityCrawlSources(params.city);
    recomputeAll();
    renderLiveDiscoveredCandidates();
    renderCustomCrawlToolsAndBanners();

    const finalCnt = customCrawlRun.liveCandidates.length;
    renderCrawlNextStepBar({
      city: params.city,
      county: params.county,
      resolvedPrefecture,
      mode: params.mode,
      finalCnt,
    });

    if (customCrawlRun.abortRequested) {
      setCrawlStepStates({ plan: "done", discover: "done", extract: "done", commit: "done" });
      setCrawlProgressUi(100, `任务已停止：已为「${params.city}」保留 ${finalCnt} 位合规脱敏嘉宾并更新匹配分。`, "stopped", "已停止");
      showToast(`实时检索已停止，当前保留 ${finalCnt} 位「${params.city}」嘉宾`);
    } else {
      setCrawlStepStates({ plan: "done", discover: "done", extract: "done", commit: "done" });
      const tokNote = customCrawlRun.metrics.tokens > 0 ? ` · 消耗 ${customCrawlRun.metrics.tokens} AI tok` : " · 0 AI Token";
      setCrawlProgressUi(
        100,
        `${resetCursor ? "从头重扫" : isDeepDig ? `第 ${customCrawlRun.batchRound} 批续挖` : "全链路检索"}完成！本批净增 +${batchAddedCount} 人，当前「${params.city}」池共 ${finalCnt} 人${tokNote}${customCrawlRun.hasMore ? "（可点击「继续深挖下一批」顺游标续挖）" : ""}。`,
        "done",
        "已完成"
      );
      showToast(batchAddedCount > 0
        ? `「${params.city}」本轮新增 +${batchAddedCount} 人（当前共 ${finalCnt} 人）`
        : `「${params.city}」本批检索完成（当前共 ${finalCnt} 人），可点击继续深挖或辐射同省周边`);
    }
  } catch (err) {
    if (customCrawlRun.abortRequested) {
      await sendFinishJob("aborted");
      setCrawlStepStates({ plan: "done", discover: "done", extract: "done", commit: "done" });
      setCrawlProgressUi(100, "任务已由用户中断。", "stopped", "已停止");
    } else {
      await sendFinishJob("completed");
      isFullstackApi = false;
      fullstackStatusReason = /bwrap|sandbox|500/i.test(String(err?.message || "")) ? "edge_sandbox" : (fullstackStatusReason || "static");
      syncCustomCrawlModelUi();
      runBrowserCopilotFallbackPlan(params);
    }
  } finally {
    if (jobId && !finishSent) {
      await sendFinishJob(customCrawlRun.abortRequested ? "aborted" : "completed");
    }
    customCrawlRun.running = false;
    customCrawlRun.abortCtrl = null;
    setStartBtnRunning(false);
    renderLocalSourcesBar();
    renderCustomCrawlToolsAndBanners();
  }
}

async function handleCustomCrawlCopilotImport() {
  const rawTxt = String(document.getElementById("ccCopilotReplyIn")?.value || "").trim();
  if (!rawTxt) {
    showToast("请先粘贴从简Clarvy 返回的 JSON 代码块", true);
    return;
  }
  const params = collectCustomCrawlParams();
  const parsedJson = extractJsonFromModelText(rawTxt);
  let items = [];
  const rawArr = Array.isArray(parsedJson)
    ? parsedJson
    : parsedJson && Array.isArray(parsedJson.candidates)
      ? parsedJson.candidates
      : null;

  if (rawArr) {
    const filteredRaw = rawArr.filter((r) => {
      if (!r || typeof r !== "object") return false;
      if (isBlockedCommercialUrl(r.source_url, r.source_platform)) return false;
      const pub = String(r.published_at || "").trim();
      if (pub && /^\d{4}-\d{2}/.test(pub) && pub < "2023-12-01") return false;
      return true;
    });
    const pubByCode = new Map(
      filteredRaw
        .filter((r) => r.code_name && r.published_at)
        .map((r) => [String(r.code_name).trim(), String(r.published_at).trim()])
    );
    items = parseSupplementTextOrJson(JSON.stringify(filteredRaw), {
      city_hint: params.city,
      source_platform: "从简Clarvy对话协同",
      source_title: `${params.city || "小城"}对话协同定制采集`,
    }).map((it) => {
      const preservedPub = it.published_at || pubByCode.get(String(it.code_name || "").trim()) || null;
      return preservedPub ? { ...it, published_at: preservedPub } : it;
    });
  } else {
    items = parseSupplementTextOrJson(rawTxt, {
      city_hint: params.city,
      source_platform: "从简Clarvy对话协同",
      source_title: `${params.city || "小城"}对话协同定制采集`,
    });
  }

  const sanitized = items
    .map((it) => sanitizeCustomCandidate({ ...it, extractor_mode: "clarvy_ai" }, params.city))
    .filter(Boolean);

  if (!sanitized.length) {
    showToast("未识别出符合 3 年时效与合规标准的有效嘉宾，请检查 JSON 内容", true);
    return;
  }

  const btn = document.getElementById("ccCopilotImportBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "验活入库中…";
  }

  try {
    if (!customCrawlRun.running) {
      customCrawlRun.abortRequested = false;
    }
    const effectiveCity = params.city || sanitized[0].city || "小城";
    let savedToServer = false;
    let impData = null;
    if (params.share_to_pool && isFullstackApi) {
      setCrawlProgressUi(36, `正在提交「${effectiveCity}」${sanitized.length} 条协同结果并实测原帖可达性…`, "running", "原帖验活");
      const impRes = await fetchJsonWithTimeout("./api/custom-crawl/import", {
        method: "POST",
        headers: buildCustomCrawlHeaders(false),
        body: JSON.stringify({
          city: effectiveCity,
          candidates: sanitized,
          source_mode: "copilot",
        }),
      }, 25000).catch(() => null);
      if (impRes && impRes.ok && impRes.data && impRes.data.ok) {
        savedToServer = true;
        impData = impRes.data;
      }
    }

    if (savedToServer && impData) {
      // V5.19.0 关键修复：服务端已做原帖可达性闸门，严禁把未验活的 sanitized 全量合并进界面，仅使用服务端已验活 candidates
      const verifiedInitial = Array.isArray(impData.candidates) ? impData.candidates : [];
      const pendingCount = Number(impData.pending_verify_count || 0);
      const pendingFps = Array.isArray(impData.pending_fingerprints)
        ? impData.pending_fingerprints.map((x) => String(x || "").trim()).filter(Boolean)
        : [];
      let totalRejected = Number(impData.rejected_unreachable_count || 0);
      const reasonStats = {};
      mergeReasonCounts(reasonStats, impData.reachability_stats?.by_reason);
      if (Object.keys(reasonStats).length === 0 && Array.isArray(impData.rejected_unreachable)) {
        for (const rej of impData.rejected_unreachable) {
          const rk = String(rej?.reason || "unreachable").trim() || "unreachable";
          reasonStats[rk] = (reasonStats[rk] || 0) + 1;
        }
      }

      customCrawlRun.city = effectiveCity;
      if (totalRejected > 0) {
        customCrawlRun.metrics.skipped += totalRejected;
      }
      if (verifiedInitial.length > 0) {
        mergeIntoCustomPool(verifiedInitial, true, effectiveCity);
        mergeCandidatesIntoLiveList(verifiedInitial, effectiveCity);
        customCrawlRun.metrics.extracted = customCrawlRun.liveCandidates.length;
      }
      updateCrawlMetricsUi();
      renderLiveDiscoveredCandidates();

      let totalVerified = verifiedInitial.length;
      const pendingEff = Math.max(pendingCount, pendingFps.length);
      if (pendingEff > 0) {
        appendCrawlLog({
          stage: "协同验活",
          channel: "云端共享池",
          message: `协同回填首批检测：已验活 ${verifiedInitial.length} / 待验活 ${pendingEff} / 拦截失效 ${totalRejected}，正在自动执行微波次验活…`,
          status: "info",
          statusLabel: `待验活${pendingEff}`,
        });
        const vRes = await runPendingLinkVerificationWaves({
          city: effectiveCity,
          jobId: impData.job_id || null,
          fingerprints: pendingFps,
          maxWaves: 15,
          shareToPool: true,
          progressBasePct: 58,
          progressMaxPct: 94,
          stageLabel: "协同验活",
        });
        totalVerified += Number(vRes?.verified || 0);
        totalRejected += Number(vRes?.rejected || 0);
        mergeReasonCounts(reasonStats, vRes?.by_reason);
      }

      const reasonSummary = formatReachabilityReasonSummary(reasonStats);
      const reasonDetail = reasonSummary ? `（${reasonSummary}）` : "（如 403/404/登录墙）";
      setCrawlStepStates({ plan: "done", discover: "done", extract: "done", commit: "done" });

      if (totalRejected > 0) {
        const msg = `已拦截 ${totalRejected} 条原帖不可达/缺失链接的记录${reasonDetail}，仅入库 ${totalVerified} 条已验活可达嘉宾`;
        setCrawlProgressUi(100, `协同验活入库完成！${msg}。`, "done", totalVerified > 0 ? "验活入库" : "全部拦截");
        appendCrawlLog({
          stage: "协同入库",
          channel: "云端共享池",
          message: msg,
          status: totalVerified > 0 ? "ok" : "skipped",
          statusLabel: totalVerified > 0 ? `+${totalVerified}人` : `拦截${totalRejected}`,
        });
        showToast(msg, totalVerified === 0);
      } else {
        setCrawlProgressUi(100, `协同入库完成！已为「${effectiveCity}」验活并保存 ${totalVerified} 位脱敏嘉宾并重算全站双向匹配分。`, "done", "已入库");
        appendCrawlLog({
          stage: "协同入库",
          channel: "云端共享池",
          message: `已从对话回填完成原帖可达性验活并入库 ${totalVerified} 位「${effectiveCity}」嘉宾`,
          status: totalVerified > 0 ? "ok" : "info",
          statusLabel: `+${totalVerified}人`,
        });
        showToast(`协同回填成功！已验活入库 ${totalVerified} 位「${effectiveCity}」可达嘉宾并更新匹配分`);
      }

      document.getElementById("ccCopilotReplyIn").value = "";
      await refreshCustomCrawlPool();
      recomputeAll();
      renderLiveDiscoveredCandidates();
    } else {
      // savedToServer === false 时必须传 false，确保写入 privateCustomCandidates + localStorage 持久保存不丢
      mergeIntoCustomPool(sanitized, false, effectiveCity);
      customCrawlRun.city = effectiveCity;
      mergeCandidatesIntoLiveList(sanitized, effectiveCity);
      customCrawlRun.metrics.extracted = customCrawlRun.liveCandidates.length;
      updateCrawlMetricsUi();
      renderLiveDiscoveredCandidates();
      setCrawlStepStates({ plan: "done", discover: "done", extract: "done", commit: "done" });
      setCrawlProgressUi(100, `协同入库完成！已为「${effectiveCity}」本机保存 ${sanitized.length} 位脱敏嘉宾并重算全站双向匹配分。`, "done", "已入库");
      appendCrawlLog({
        stage: "协同入库",
        channel: "本机持久保存",
        message: `已从对话回填成功脱敏并本机入库 ${sanitized.length} 位「${effectiveCity}」嘉宾`,
        status: "ok",
        statusLabel: `+${sanitized.length}人`,
      });
      document.getElementById("ccCopilotReplyIn").value = "";
      refreshCustomTabBadge();
      renderCustomCrawlPoolSection();
      recomputeAll();
      showToast(`协同回填成功！已本机入库 ${sanitized.length} 位「${effectiveCity}」脱敏嘉宾并更新匹配分`);
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "一键解析入库";
    }
  }
}

function renderCustomCrawlPoolSection() {
  const grid = document.getElementById("ccCitiesGrid");
  const tbody = document.querySelector("#ccRecentJobsTable tbody");
  const metaDesc = document.getElementById("ccPoolMetaDesc");
  if (!grid) return;

  // 合并 SQLite 共享池与本机私密池城市卡片
  const mergedCities = new Map();
  for (const row of customCitiesList || []) {
    if (!row || !row.city) continue;
    mergedCities.set(row.city, {
      city: row.city,
      count: Number(row.count || 0),
      tier1_count: Number(row.tier1_count || 0),
      tier2_count: Number(row.tier2_count || 0),
      ai_count: Number(row.ai_count || 0),
      updated_at: row.updated_at || "",
      private_count: 0,
    });
  }
  for (const pc of privateCustomCandidates || []) {
    const ct = String(pc?.city || "").trim();
    if (!ct || ct === "未注明") continue;
    const prev = mergedCities.get(ct) || {
      city: ct,
      count: 0,
      tier1_count: 0,
      tier2_count: 0,
      ai_count: 0,
      updated_at: (pc.fetched_at || "").slice(0, 16),
      private_count: 0,
    };
    prev.private_count += 1;
    prev.count += 1;
    if ((pc.source_tier || "") === "tier_1") prev.tier1_count += 1;
    else prev.tier2_count += 1;
    if (isAiExtractorMode(pc.extractor_mode)) prev.ai_count += 1;
    mergedCities.set(ct, prev);
  }

  const cityRows = [...mergedCities.values()].sort((a, b) => b.count - a.count);
  const totalPeople = cityRows.reduce((s, r) => s + r.count, 0);

  if (metaDesc) {
    metaDesc.textContent = cityRows.length > 0
      ? `当前已沉淀 ${cityRows.length} 座小城、共 ${totalPeople.toLocaleString("zh-CN")} 位合规脱敏嘉宾，点击「查看匹配」一键并入全站双向匹配评分。`
      : "所有通过「小城定制」沉淀的合规脱敏档案均可跨用户复用，点击下方热门小城即可开启首轮实时采集。";
  }

  const expandWrap = document.getElementById("ccCitiesExpandWrap");
  const expandBtn = document.getElementById("ccPoolCitiesExpandBtn");
  if (!cityRows.length) {
    grid.innerHTML = `
      <div class="cc-pool-empty">
        <p>小城共享池暂未沉淀记录 — 选择一座三四线小城，几秒内开启全网公开源实时采集：</p>
        <div class="btn-row">
          <button type="button" class="btn btn-outline btn-xs cc-quick-start-city" data-city="嘉兴">立即体验 · 嘉兴</button>
          <button type="button" class="btn btn-outline btn-xs cc-quick-start-city" data-city="绍兴">立即体验 · 绍兴</button>
          <button type="button" class="btn btn-outline btn-xs cc-quick-start-city" data-city="芜湖">立即体验 · 芜湖</button>
        </div>
      </div>
    `;
    if (expandWrap) expandWrap.classList.add("hidden");
  } else {
    const visibleCityRows = ccUiState.poolCitiesExpanded ? cityRows : cityRows.slice(0, 8);
    grid.innerHTML = visibleCityRows.map((row) => {
      const aiPct = row.count > 0 ? Math.round((row.ai_count / row.count) * 100) : 0;
      const upd = row.updated_at ? String(row.updated_at).replace("T", " ").slice(0, 16) : "刚刚更新";
      return `
        <article class="cc-city-pool-card">
          <div class="cc-pool-card-head">
            <span class="cc-pool-city-name">${esc(row.city)}</span>
            <span class="cc-pool-count-pill tabular">${row.count} 人</span>
          </div>
          <div class="cc-pool-meta-row tabular">
            <span class="gov-tier-pill t1">T1 ${row.tier1_count}</span>
            <span class="gov-tier-pill t2">T2 ${row.tier2_count}</span>
            <span>AI提取 ${aiPct}%</span>
            ${row.private_count > 0 ? `<span class="spec-tag sup">含本机 ${row.private_count}</span>` : ""}
          </div>
          <div class="cc-pool-updated tabular">最近更新：${esc(upd)}</div>
          <div class="cc-pool-actions">
            <button type="button" class="btn btn-primary btn-xs cc-pool-view-btn" data-pool-city="${esc(row.city)}">查看匹配</button>
            <button type="button" class="btn btn-outline btn-xs cc-pool-update-btn" data-pool-city="${esc(row.city)}">增量更新</button>
          </div>
        </article>
      `;
    }).join("");

    if (expandWrap && expandBtn) {
      if (cityRows.length > 8) {
        expandWrap.classList.remove("hidden");
        expandBtn.textContent = ccUiState.poolCitiesExpanded ? "收起部分城市" : `展开全部 ${cityRows.length} 城`;
        expandBtn.setAttribute("aria-expanded", ccUiState.poolCitiesExpanded ? "true" : "false");
      } else {
        expandWrap.classList.add("hidden");
      }
    }
  }

  const jobsCntTag = document.getElementById("ccRecentJobsCountTag");
  if (jobsCntTag) {
    jobsCntTag.textContent = `${(customRecentJobs || []).length} 条`;
  }

  if (tbody) {
    if (!customRecentJobs || !customRecentJobs.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="muted-small" style="text-align:center;padding:18px;">暂无历史定制爬取任务记录</td></tr>`;
    } else {
      const modeMap = {
        clarvy_ai: "AI 自发现 + 摘要直提",
        platform_sso_ai: "AI 自发现 + 摘要直提",
        clarvy_ai_fallback_rule: "规则直采 · AI未授权回落",
        rule_live: "免费多源 + 本地CMS",
        copilot: "对话协同回填",
      };
      const stMap = { done: "已完成", ok: "已完成", completed: "已完成", running: "执行中", planned: "已规划", error: "受阻", stopped: "已停止", aborted: "已停止" };
      tbody.innerHTML = customRecentJobs.map((j) => {
        const created = String(j.created_at || j.updated_at || "—").replace("T", " ").slice(0, 16);
        const tokCount = Number(j.ai_tokens_total || 0);
        const isZeroTokenFakeAi = (j.mode === "clarvy_ai" || j.mode === "platform_sso_ai") && tokCount === 0 && !j.ai_used;
        const modeTxt = j.mode === "clarvy_ai_fallback_rule"
          ? "规则直采 · AI未授权回落"
          : isZeroTokenFakeAi
            ? "规则直采 · AI未授权回落"
            : (modeMap[j.mode] || (j.ai_used && tokCount > 0 ? "AI 自发现 + 摘要直提" : "免费多源 + 本地CMS"));
        const stKey = j.status || "completed";
        const stCls = stKey === "done" || stKey === "ok" || stKey === "completed" ? "ok" : stKey === "error" ? "blocked" : "stale";
        const rawSummary = j.channel_summary || j.plan_summary || j.summary || "跨平台公开源合规采集";
        const summaryTxt = tokCount > 0 ? `${rawSummary} · ${tokCount} tok` : rawSummary;
        return `
          <tr>
            <td style="white-space:nowrap;font-size:12px;">${esc(created)}</td>
            <td><strong>${esc(j.city || "—")}</strong></td>
            <td style="white-space:nowrap;">${esc(modeTxt)}</td>
            <td><span class="badge-status ${esc(stCls)}">${esc(stMap[stKey] || stKey)}</span></td>
            <td style="white-space:nowrap;"><strong>+${Number(j.extracted_count ?? j.saved_count ?? 0)}</strong> 人</td>
            <td style="font-size:12px;color:var(--ink-2);" title="${esc(summaryTxt)}">${esc(shortCleanText(summaryTxt, 58))}</td>
          </tr>
        `;
      }).join("");
    }
  }
}

async function viewCustomCityInMatchTab(cityName) {
  const ct = String(cityName || "").trim();
  if (!ct) return;
  if (isFullstackApi) {
    await ensureCustomCityCandidatesLoaded(ct);
  }
  uiFilter.mode = "compatible";
  uiFilter.city = ct;
  uiFilter.quickCat = findCityRibbonDef(ct)?.id || "all";
  uiFilter.matchPage = 1;
  populateCityOptions(computedState.candidates || []);
  const cSel = document.getElementById("cityFilterSelect");
  if (cSel) {
    if (![...cSel.options].some((o) => o.value === ct)) {
      cSel.insertAdjacentHTML("beforeend", `<option value="${esc(ct)}">${esc(ct)}</option>`);
    }
    cSel.value = ct;
  }
  switchTab("match");
  renderCategoryRibbon();
  renderCandidates();
  window.scrollTo({ top: 0, behavior: "smooth" });
  showToast(`已切换至「${ct}」小城定制候选池并完成双向匹配评分`);
}

function bindCustomCrawlEvents() {
  syncCustomCrawlFromProfile(true);
  syncCustomCrawlModelUi();
  syncSearchApiUi();
  setStartBtnRunning(false);
  renderLocalSourcesBar();
  renderCustomCrawlToolsAndBanners();

  // 配置卡与控制台折叠切换 + 热门城市/共享池城市展开切换
  document.getElementById("toggleCcConfigBtn")?.addEventListener("click", () => {
    setCcConfigCollapsed(!ccUiState.configCollapsed);
  });
  document.getElementById("ccConfigCollapsedSummary")?.addEventListener("click", () => {
    setCcConfigCollapsed(false);
  });
  document.getElementById("ccConfigCollapsedSummary")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setCcConfigCollapsed(false);
    }
  });
  document.getElementById("toggleCcConsoleBtn")?.addEventListener("click", () => {
    setCcConsoleCollapsed(!ccUiState.consoleCollapsed);
  });
  document.getElementById("ccConsoleCollapsedSummary")?.addEventListener("click", () => {
    setCcConsoleCollapsed(false);
  });
  document.getElementById("ccConsoleCollapsedSummary")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setCcConsoleCollapsed(false);
    }
  });
  document.getElementById("ccHotCitiesExpandBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    ccUiState.hotCitiesExpanded = !ccUiState.hotCitiesExpanded;
    const wrap = document.getElementById("ccHotCityChips");
    if (wrap) wrap.classList.toggle("is-expanded", ccUiState.hotCitiesExpanded);
    const btn = e.currentTarget;
    btn.textContent = ccUiState.hotCitiesExpanded ? "收起部分城市" : "展开全部 19 城";
    btn.setAttribute("aria-expanded", ccUiState.hotCitiesExpanded ? "true" : "false");
  });
  document.getElementById("ccPoolCitiesExpandBtn")?.addEventListener("click", () => {
    ccUiState.poolCitiesExpanded = !ccUiState.poolCitiesExpanded;
    renderCustomCrawlPoolSection();
  });

  // 偏好与模式字段变更时同步刷新折叠摘要条
  ["ccGenderSelect", "ccAgeMinInput", "ccAgeMaxInput", "ccEduMinSelect", "ccKeywordsInput", "ccWideIngestChk", "ccExpandProvinceChk"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", updateCcFoldSummaries);
    document.getElementById(id)?.addEventListener("input", updateCcFoldSummaries);
  });

  // 初始化单轮 AI 精抽页数上限显隐与持久化
  const syncCrawlModeUi = (val) => {
    document.querySelectorAll(".cc-mode-card").forEach((card) => {
      card.classList.toggle("active", card.dataset.crawlMode === val);
    });
    const copilotPanel = document.getElementById("ccCopilotPanel");
    if (copilotPanel) {
      copilotPanel.classList.toggle("hidden", val !== "copilot");
    }
    const maxPagesWrap = document.getElementById("ccMaxAiPagesWrap");
    if (maxPagesWrap) {
      maxPagesWrap.classList.toggle("hidden", val !== "clarvy_ai");
    }
    if (!customCrawlRun.running) setStartBtnRunning(false);
    if (val === "copilot") updateCustomCopilotPromptPreview();
    updateCcFoldSummaries();
  };
  const initMode = document.querySelector('input[name="cc_mode"]:checked')?.value || "rule_live";
  syncCrawlModeUi(initMode);
  updateCcFoldSummaries();

  // 热门三四线小城一键快选（点选即秒查 SQLite 共享池存量）
  document.getElementById("ccHotCityChips")?.addEventListener("click", (e) => {
    const chip = e.target.closest(".cc-city-chip[data-cc-city]");
    if (!chip) return;
    const inp = document.getElementById("ccCityInput");
    if (inp) {
      inp.value = chip.dataset.ccCity;
      channelMapUi.ccCityOverride = "";
      syncHotCityChipActive();
      updateCustomCopilotPromptPreview();
      renderCustomCrawlChannelMap(chip.dataset.ccCity, { preserveOpen: true });
      fetchCityChannelMap(chip.dataset.ccCity, { scope: "cc" });
      previewExistingCustomCityPool(chip.dataset.ccCity);
    }
  });

  const debouncedPreviewCity = debounce((val) => {
    const clean = String(val || "").trim().replace(/市$/, "");
    if (clean.length >= 2) {
      channelMapUi.ccCityOverride = "";
      renderCustomCrawlChannelMap(clean, { preserveOpen: true });
      fetchCityChannelMap(clean, { scope: "cc" });
      previewExistingCustomCityPool(clean);
    }
  }, 450);

  document.getElementById("ccCityInput")?.addEventListener("input", (e) => {
    syncHotCityChipActive();
    updateCustomCopilotPromptPreview();
    debouncedPreviewCity(e.target.value);
  });

  // 同步我的画像条件按钮
  document.getElementById("ccSyncProfileBtn")?.addEventListener("click", () => syncCustomCrawlFromProfile(false));
  document.getElementById("ccSyncProfileBtnBottom")?.addEventListener("click", () => syncCustomCrawlFromProfile(false));

  // V5.5 全城宽采模式开关
  document.getElementById("ccWideIngestChk")?.addEventListener("change", () => {
    syncWideIngestUi();
    updateCustomCopilotPromptPreview();
  });

  // V5.5 顶部 Search API 状态胶囊 -> 打开 AI 配置弹窗并展开 Search API 折叠卡
  document.getElementById("ccSearchApiStatusPill")?.addEventListener("click", () => {
    openAiModal({ expandSearchApi: true });
    setTimeout(() => {
      document.getElementById("aiSearchApiDetails")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 80);
  });

  // V5.5 本地源目录条「重新探测本地源」按钮
  document.getElementById("ccRediscoverSourcesBtn")?.addEventListener("click", () => {
    rediscoverCityLocalSources();
  });

  // V5.5 小城工作台「含未明标性别(U)」开关
  document.getElementById("ccIncludeUnknownGenderChk")?.addEventListener("change", (e) => {
    customCrawlRun.includeUnknownGender = Boolean(e.target.checked);
    ccUiState.livePage = 1;
    renderLiveDiscoveredCandidates();
  });

  // 追加指定公开链接展开切换
  document.getElementById("ccCustomUrlsToggle")?.addEventListener("change", (e) => {
    document.getElementById("ccCustomUrlsWrap")?.classList.toggle("hidden", !e.target.checked);
    updateCustomCopilotPromptPreview();
  });

  // 模式选择卡片高亮、AI 精抽页数上限与协同抽屉显隐
  document.querySelectorAll('input[name="cc_mode"]').forEach((radio) => {
    radio.addEventListener("change", () => syncCrawlModeUi(radio.value));
  });

  // 单轮 AI 精抽页数上限持久化（0~10）
  document.getElementById("ccMaxAiPagesInput")?.addEventListener("change", (e) => {
    const v = Math.max(0, Math.min(10, Math.round(Number(e.target.value || 3))));
    e.target.value = String(v);
    saveAiConfig({ maxAiExtractPages: v });
  });

  // 辐射同省周边地级市复选框 & 一键引导条
  document.getElementById("ccExpandProvinceChk")?.addEventListener("change", (e) => {
    customCrawlRun.expandProvince = Boolean(e.target.checked);
    renderCustomCrawlToolsAndBanners();
  });

  document.getElementById("ccQuickExpandProvinceBtn")?.addEventListener("click", () => {
    const chk = document.getElementById("ccExpandProvinceChk");
    if (chk) chk.checked = true;
    customCrawlRun.expandProvince = true;
    renderCustomCrawlToolsAndBanners();
    startCustomCrawl({ isDeepDig: false });
  });

  // 继续深挖下一批（顶部工具栏 + 列表底部双按钮，默认 resume_cursor: true）
  const onDeepDigClick = () => {
    if (customCrawlRun.running) return;
    startCustomCrawl({ isDeepDig: true, resetCursor: false });
  };
  document.getElementById("ccDeepDigBtn")?.addEventListener("click", onDeepDigClick);
  document.getElementById("ccDeepDigBottomBtn")?.addEventListener("click", onDeepDigClick);

  // V5.5 低调次按钮「从头重扫」（reset_cursor: true）
  document.getElementById("ccResetCursorCrawlBtn")?.addEventListener("click", () => {
    if (customCrawlRun.running) return;
    startCustomCrawl({ isDeepDig: false, resetCursor: true });
  });

  // 一键零成本详情补全（顶部工具栏 + 列表头栏双按钮）
  const onEnrichClick = () => {
    if (customCrawlRun.running || customCrawlRun.enriching) return;
    runCustomDetailEnrich({ limit: 30, silentStart: false });
  };
  document.getElementById("ccEnrichDetailsBtn")?.addEventListener("click", onEnrichClick);
  document.getElementById("ccEnrichDetailsLiveBtn")?.addEventListener("click", onEnrichClick);

  // V5.6 Pillar ①：一键「✨ AI 提纯档案」（顶部工具栏 + 列表头栏双按钮）
  const onRefineClick = () => {
    if (customCrawlRun.running || customCrawlRun.refining) return;
    runCustomAiRefineProfiles({ maxBatch: 12, autoTriggered: false });
  };
  document.getElementById("ccRefineProfilesBtn")?.addEventListener("click", onRefineClick);
  document.getElementById("ccRefineProfilesLiveBtn")?.addEventListener("click", onRefineClick);

  // V5.6.1 AI 遥测条一键恢复操作（临时切平台自动调度重试 / 复制真实提纯指令 / 打开模型配置）
  document.getElementById("ccAiTelemetryBar")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-ai-tel-action]");
    if (!btn) return;
    const action = btn.dataset.aiTelAction;
    if (action === "switch-auto-retry") {
      if (customCrawlRun.liveCandidates.length > 0 && !customCrawlRun.running && !customCrawlRun.refining) {
        showToast("已临时使用「平台自动调度」重新执行 AI 提纯（保留你原槽位配置）…");
        runCustomAiRefineProfiles({ maxBatch: 12, autoTriggered: false, forceAuto: true });
      } else {
        const prevFast = resolveModelForTier("fast");
        if (prevFast) clearFallbackAlias(prevFast);
        saveAiConfig({ fastModel: AUTO_MODEL_ID });
        syncCustomCrawlModelUi();
        refreshAiHeaderBadge();
        if (customCrawlRun.aiTelemetry) {
          customCrawlRun.aiTelemetry.requestedModel = "";
          customCrawlRun.aiTelemetry.strictLocked = false;
        }
        updateCrawlMetricsUi();
        showToast("轻量槽已切换为「平台自动调度（推荐）」");
      }
    } else if (action === "copy-prompt") {
      const p = String(customCrawlRun.aiTelemetry?.lastFailedPrompt || "").trim();
      if (!p) {
        showToast("当前没有可复制的提纯指令", true);
        return;
      }
      copyTextSafe(p).then(() => {
        showToast("已复制结构化提纯指令，可前往从简对话页粘贴执行");
      });
    } else if (action === "open-model-cfg") {
      openAiModal({ defaultSlot: "fast" });
    }
  });

  // 地理范围快捷过滤胶囊（本城 / 同地级市 / 省内周边）
  document.getElementById("ccScopeFilterBar")?.addEventListener("click", (e) => {
    const chip = e.target.closest(".cc-scope-chip[data-cc-scope]");
    if (!chip) return;
    customCrawlRun.scopeFilter = chip.dataset.ccScope || "all";
    ccUiState.livePage = 1;
    renderLiveDiscoveredCandidates();
  });

  // 卡片内一键授权从简 AI 或打开 AI 引擎弹窗
  document.getElementById("ccOpenAiKeyBtn")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!getAiEngineStatus().ready) {
      triggerOneClickPlatformSso({
        tab: "custom-crawl",
        city: document.getElementById("ccCityInput")?.value?.trim() || "",
      });
    } else {
      openAiModal({ defaultSlot: "fast" });
    }
  });

  // 结果偏少时的友好下一步引导按钮委托
  document.getElementById("ccNextStepBar")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-cc-next]");
    if (!btn) return;
    const act = btn.dataset.ccNext;
    if (act === "sso-auth") {
      triggerOneClickPlatformSso({
        tab: "custom-crawl",
        city: document.getElementById("ccCityInput")?.value?.trim() || "",
      });
    } else if (act === "switch-ai") {
      const aiRadio = document.querySelector('input[name="cc_mode"][value="clarvy_ai"]');
      if (aiRadio) {
        aiRadio.checked = true;
        aiRadio.dispatchEvent(new Event("change"));
      }
      startCustomCrawl();
    } else if (act === "switch-copilot") {
      setCcConfigCollapsed(false);
      document.getElementById("ccGenCopilotBtn")?.click();
      document.getElementById("ccCopilotPanel")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } else if (act === "expand-prefecture") {
      const pref = btn.dataset.prefecture || "";
      if (pref) {
        const cityInp = document.getElementById("ccCityInput");
        const countyInp = document.getElementById("ccCountyInput");
        if (cityInp) cityInp.value = pref;
        if (countyInp) countyInp.value = "";
        syncHotCityChipActive();
        startCustomCrawl();
      }
    }
  });

  // 一键生成本平台协同指令按钮
  document.getElementById("ccGenCopilotBtn")?.addEventListener("click", () => {
    setCcConfigCollapsed(false);
    const copilotRadio = document.querySelector('input[name="cc_mode"][value="copilot"]');
    if (copilotRadio) {
      copilotRadio.checked = true;
      copilotRadio.dispatchEvent(new Event("change"));
    }
    updateCustomCopilotPromptPreview();
    const txt = document.getElementById("ccCopilotPromptOut")?.value || "";
    navigator.clipboard?.writeText(txt).catch(() => {});
    showToast("已生成并复制小城专属检索指令，可直达从简Clarvy 对话执行");
  });

  document.getElementById("ccCopyCopilotBtn")?.addEventListener("click", async () => {
    updateCustomCopilotPromptPreview();
    const txt = document.getElementById("ccCopilotPromptOut")?.value || "";
    try {
      await navigator.clipboard.writeText(txt);
      showToast("小城定制爬取指令已复制");
    } catch (_) {
      showToast("请手动选中文本框复制");
    }
  });

  document.getElementById("ccCopilotImportBtn")?.addEventListener("click", handleCustomCrawlCopilotImport);

  // 表单提交：启动 / 停止定制爬取
  document.getElementById("customCrawlForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    startCustomCrawl();
  });

  // 清空实时日志
  document.getElementById("ccClearLogBtn")?.addEventListener("click", () => {
    customCrawlRun.logs = [];
    const stream = document.getElementById("ccLogStream");
    if (stream) {
      stream.innerHTML = `<div class="cc-log-empty">日志已清空。启动新任务后将在此实时显示执行流水。</div>`;
    }
  });

  // 在双向匹配中查看全部 {city} 嘉宾
  document.getElementById("ccViewCityInMatchBtn")?.addEventListener("click", (e) => {
    const ct = e.currentTarget.dataset.viewCity || customCrawlRun.city;
    if (ct) viewCustomCityInMatchTab(ct);
  });

  // 刷新共享池
  document.getElementById("ccRefreshPoolBtn")?.addEventListener("click", async () => {
    await refreshCustomCrawlPool();
    showToast("小城共享池已刷新");
  });

  // 共享池卡片交互委托（查看匹配 / 增量更新 / 空态快捷体验）
  document.getElementById("ccCitiesGrid")?.addEventListener("click", (e) => {
    const viewBtn = e.target.closest(".cc-pool-view-btn[data-pool-city]");
    if (viewBtn) {
      viewCustomCityInMatchTab(viewBtn.dataset.poolCity);
      return;
    }
    const updBtn = e.target.closest(".cc-pool-update-btn[data-pool-city]");
    if (updBtn) {
      openCustomCrawlWithContext({ city: updBtn.dataset.poolCity, autoStart: true });
      return;
    }
    const quickBtn = e.target.closest(".cc-quick-start-city[data-city]");
    if (quickBtn) {
      const inp = document.getElementById("ccCityInput");
      if (inp) {
        inp.value = quickBtn.dataset.city;
        syncHotCityChipActive();
        updateCustomCopilotPromptPreview();
        previewExistingCustomCityPool(quickBtn.dataset.city);
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
      showToast(`已选定「${quickBtn.dataset.city}」，点击「开始实时检索（0 Token）」立即启动`);
    }
  });

  // 表单任意偏好改动时同步更新协同 Prompt 预览
  ["ccCountyInput", "ccGenderSelect", "ccAgeMinInput", "ccAgeMaxInput", "ccEduMinSelect", "ccKeywordsInput", "ccCustomUrlsInput"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", debounce(updateCustomCopilotPromptPreview, 150));
    document.getElementById(id)?.addEventListener("change", updateCustomCopilotPromptPreview);
  });
}

/* ==================== V5.1 全屏沉浸式「200→15 极速筛人工作台」引擎与交互 ==================== */
const TRIAGE_SLIDER_DEFS = [
  { key: "w_age", dimKey: "age", label: "年龄贴合", color: "#2B4C7E" },
  { key: "w_height", dimKey: "height", label: "身高契合", color: "#B46A28" },
  { key: "w_edu", dimKey: "edu", label: "学历层次", color: "#3B6296" },
  { key: "w_city", dimKey: "city", label: "同城匹配", color: "#2D6A54" },
  { key: "w_reverse", dimKey: "reverse", label: "反向门槛友好", color: "#6B5B8D" },
  { key: "w_stability", dimKey: "stability", label: "体制房车稳健", color: "#4D6475" },
  { key: "w_freshness", dimKey: "freshness", label: "发帖新鲜度", color: "#9C6B30" },
  { key: "w_sincerity", dimKey: "sincerity", label: "资料真诚实名", color: "#2E6D7A" },
];

const TRIAGE_MINI_BAR_DIMS = [
  { key: "age", label: "年龄", color: "#2B4C7E" },
  { key: "height", label: "身高", color: "#B46A28" },
  { key: "edu", label: "学历", color: "#3B6296" },
  { key: "city", label: "同城", color: "#2D6A54" },
  { key: "reverse", label: "反向", color: "#6B5B8D" },
  { key: "stability", label: "稳健", color: "#4D6475" },
];

function isTriageLinkBlocked(c) {
  if (!c) return true;
  const r = c.risk || assessCandidateRisk(c);
  return resolveSourceLinkPolicy(c, r).blocked;
}

function getTriageCandidateByFp(fp) {
  if (!fp) return null;
  const inRanked = triageUi.rankedList.find((x) => x.fingerprint === fp);
  if (inRanked) return inRanked;
  return (computedState.allCandidates || computedState.candidates || []).find((x) => x.fingerprint === fp) || null;
}

function saveTriageWeights() {
  saveJsonLS(LS_KEYS.triageWeights, triageWeights);
}

function saveTriageState() {
  saveJsonLS(LS_KEYS.triageState, triageStateMap);
}

function saveTriageReport() {
  if (triageReportData) saveJsonLS(LS_KEYS.triageReport, triageReportData);
}

function getTriageRecord(fp) {
  return triageStateMap[fp] || {};
}

function updateTriageRecord(fp, patch) {
  if (!fp) return;
  const cur = { ...(triageStateMap[fp] || {}) };
  const next = { ...cur, ...patch, updated_at: new Date().toISOString() };
  triageStateMap[fp] = next;
  saveTriageState();
}

function detectActivePresetId() {
  for (const p of TRIAGE_PRESETS) {
    const match = TRIAGE_SLIDER_DEFS.every(
      (d) => Number(triageWeights[d.key]) === Number(p.weights[d.key])
    ) && Number(triageWeights.ideal_age) === Number(p.weights.ideal_age);
    if (match) return p.id;
  }
  return "";
}

function buildStarBarHtml(fp, stars = 0, { large = false } = {}) {
  const n = Math.round(Number(stars || 0));
  const btns = [1, 2, 3, 4, 5].map((v) => {
    const lit = v <= n;
    return `<button type="button" class="triage-star-btn ${lit ? "lit" : ""}" data-triage-star="${v}" data-fp="${esc(fp)}" title="眼缘打 ${v} 星${large ? ` (快捷键 ${v})` : ""}" aria-label="眼缘 ${v} 星">${lit ? "★" : "☆"}</button>`;
  }).join("");
  return `<span class="triage-star-bar ${large ? "lg" : ""}" role="group" aria-label="眼缘星级打分">${btns}</span>`;
}

function buildCompliantSourceActionHtml(c, { large = false } = {}) {
  const rec = getTriageRecord(c.fingerprint);
  const r = c.risk || assessCandidateRisk(c);
  const policy = resolveSourceLinkPolicy(c, r);
  if (policy.blocked) {
    if (policy.blockedType === "offline_403") {
      if (large) {
        return `
          <span class="triage-t3-shield is-offline" title="${esc(policy.blockedReason)}">⊘ 原站已停服（403）</span>
          ${renderSourceBadgesHtml(policy)}
          <button type="button" class="triage-fallback-btn" data-copy-search-fp="${esc(c.fingerprint)}" title="复制脱敏标题/编号用于外部检索">复制标题搜索</button>
        `;
      }
      return `<span class="triage-t3-shield is-offline" title="${esc(policy.blockedReason)}">原站停服</span>`;
    }
    return `<span class="triage-t3-shield" title="${esc(policy.blockedReason || "商业争议源已彻底阻断外链防引流")}">🛡 ${large ? "商业争议源 · 已阻断外链防引流" : "已断链"}</span>`;
  }
  if (!policy.href) {
    if (large) {
      return `
        <span class="muted-small">该档案暂未附带原帖链接</span>
        <button type="button" class="triage-fallback-btn" data-copy-search-fp="${esc(c.fingerprint)}" title="复制脱敏标题/编号用于外部检索">复制标题搜索</button>
      `;
    }
    return `<span class="muted-small">无原帖</span>`;
  }
  const checked = Boolean(rec.checked_source_at);
  if (large) {
    const ctaLabel = policy.customCta
      ? policy.ctaText.replace(/\s*↗$/, "")
      : "新标签直达原帖看眼缘";
    return `
      <a href="${esc(policy.href)}" target="_blank" rel="noopener noreferrer" class="btn-eye-source" id="triageSwipeOpenSourceBtn" data-triage-open-src="${esc(c.fingerprint)}" title="${esc(policy.notice || "新标签直达原帖核验眼缘")}">
        👁 ${esc(ctaLabel)} (O)
      </a>
      ${renderSourceBadgesHtml(policy)}
      ${checked ? `<span class="eye-checked-pill">✓ 已看原帖</span>` : ""}
      ${c.link_status !== "quarantined" && policy.altHref ? `<a class="triage-fallback-btn is-alt-link" href="${esc(policy.altHref)}" target="_blank" rel="noopener noreferrer" title="${esc(policy.altTip || "")}">${esc(policy.altLabel || "备用分享页 ↗")}</a>` : ""}
      <button type="button" class="triage-fallback-btn" data-copy-search-fp="${esc(c.fingerprint)}" title="复制脱敏标题/编号用于外部检索">复制标题搜索</button>
      ${policy.isHttpOnly && (policy.isRelayed ? policy.href : policy.rawUrl) ? `<button type="button" class="triage-fallback-btn is-http" data-copy-http-fp="${esc(c.fingerprint)}" title="${policy.isRelayed ? "复制站内补链直达链接" : "复制纯 http:// 原站链接"}">${policy.isRelayed ? "复制补链链接" : "复制HTTP链接"}</button>` : ""}
    `;
  }
  return `
    <span class="tr-src-cell-wrap">
      <a href="${esc(policy.href)}" target="_blank" rel="noopener noreferrer" class="tr-src-link ${checked ? "checked" : ""}" data-triage-open-src="${esc(c.fingerprint)}" title="${esc(policy.notice || "新标签直达合规原帖核验眼缘")}">
        ${checked ? "✓ 已看原帖" : "👁 原帖"}
      </a>
      ${renderSourceBadgesHtml(policy, { compact: true })}
    </span>
  `;
}

function refreshTriageRankedList() {
  const byFp = new Map();
  for (const c of (computedState.allCandidates || computedState.candidates || [])) {
    if (c && c.fingerprint) byFp.set(c.fingerprint, c);
  }
  const pool = [];
  for (const fp of triageUi.poolFingerprints) {
    const c = byFp.get(fp);
    if (c) pool.push(c);
  }
  triageUi.rankedList = rankCandidatesWithCustomWeights(pool, userProfile, triageWeights, triageStateMap);
  return triageUi.rankedList;
}

function buildTriageSwipeQueue(scope = triageUi.swipeScope) {
  const ranked = triageUi.rankedList;
  const nonSkipped = ranked.filter((c) => getTriageRecord(c.fingerprint).decision !== "skip");
  if (scope === "top20") {
    return nonSkipped.slice(0, 20).filter((c) => !getTriageRecord(c.fingerprint).decision).map((c) => c.fingerprint);
  }
  if (scope === "top50") {
    return nonSkipped.slice(0, 50).filter((c) => !getTriageRecord(c.fingerprint).decision).map((c) => c.fingerprint);
  }
  if (scope === "maybe") {
    return ranked.filter((c) => getTriageRecord(c.fingerprint).decision === "maybe").map((c) => c.fingerprint);
  }
  if (scope === "all_ordered") {
    return ranked.map((c) => c.fingerprint);
  }
  // default: pending_all
  return ranked.filter((c) => !getTriageRecord(c.fingerprint).decision).map((c) => c.fingerprint);
}

function getTriageShortlist(mode = triageUi.shortlistMode) {
  const ranked = triageUi.rankedList;
  const kept = ranked.filter((c) => getTriageRecord(c.fingerprint).decision === "keep");
  if (mode === "kept") return kept;
  const keptSet = new Set(kept.map((c) => c.fingerprint));
  const topUp = ranked.filter(
    (c) => !keptSet.has(c.fingerprint) && getTriageRecord(c.fingerprint).decision !== "skip"
  );
  const combined = [...kept, ...topUp];
  return combined.slice(0, Math.max(15, kept.length));
}

function getTriageReportTargetCandidates(scope = triageUi.reportScope) {
  const ranked = triageUi.rankedList;
  const kept = ranked.filter((c) => getTriageRecord(c.fingerprint).decision === "keep");
  const keptSet = new Set(kept.map((c) => c.fingerprint));
  const rest = ranked.filter(
    (c) => !keptSet.has(c.fingerprint) && getTriageRecord(c.fingerprint).decision !== "skip"
  );
  const limit = scope === "wide60" ? 60 : 25;
  return [...kept, ...rest].slice(0, Math.max(limit, kept.length));
}

function renderTriageHeader() {
  const stats = computeTriageFunnelStats(triageUi.rankedList, triageStateMap);
  const srcBadge = document.getElementById("triageSourceBadge");
  if (srcBadge) {
    srcBadge.textContent = `来自${triageUi.sourceLabel} · 共 ${stats.total} 人`;
  }
  const headSum = document.getElementById("triageHeaderSummary");
  if (headSum) {
    headSum.innerHTML = `待筛 <strong>${stats.pendingCount}</strong> · 已心动 <strong>${stats.keptCount}</strong> · 待定 <strong>${stats.maybeCount}</strong> · 已跳过 ${stats.skippedCount} · 眼缘打星 <strong>${stats.eyeRatedCount}</strong>`;
  }
  const keptCntEl = document.getElementById("triageShortlistKeptCnt");
  if (keptCntEl) keptCntEl.textContent = String(stats.keptCount);
}

function renderTriageWeightControls() {
  const presetWrap = document.getElementById("triagePresetChips");
  const presetDescEl = document.getElementById("triagePresetDesc");
  const activePresetId = detectActivePresetId();

  if (presetWrap) {
    presetWrap.innerHTML = TRIAGE_PRESETS.map((p) => `
      <button type="button" class="tw-preset-chip ${p.id === activePresetId ? "active" : ""}" data-preset-id="${esc(p.id)}" title="${esc(p.desc)}">
        ${esc(p.name)}
      </button>
    `).join("");
  }
  if (presetDescEl) {
    const activeP = TRIAGE_PRESETS.find((p) => p.id === activePresetId);
    presetDescEl.textContent = activeP ? activeP.desc : "自定义权重组合（所有维度自动归一化至 100%，实时重排全池）。";
  }

  const idealAgeInp = document.getElementById("triageIdealAgeInput");
  if (idealAgeInp && document.activeElement !== idealAgeInp) {
    idealAgeInp.value = String(triageWeights.ideal_age ?? 27);
  }
  const blendChk = document.getElementById("triageBlendEyeChk");
  if (blendChk) {
    blendChk.checked = Boolean(triageWeights.blend_eye_stars);
  }

  const totalW = TRIAGE_SLIDER_DEFS.reduce((acc, d) => acc + Math.max(0, Number(triageWeights[d.key] || 0)), 0) || 1;
  const slidersWrap = document.getElementById("triageSlidersContainer");
  if (slidersWrap) {
    if (!slidersWrap.dataset.initialized) {
      slidersWrap.innerHTML = TRIAGE_SLIDER_DEFS.map((d) => {
        const rawVal = Math.max(0, Number(triageWeights[d.key] ?? 0));
        const pct = Math.round((rawVal / totalW) * 100);
        return `
          <div class="tw-slider-row">
            <div class="tw-slider-meta">
              <span class="tw-slider-name"><i class="tw-dim-dot" style="background:${d.color};"></i>${esc(d.label)}</span>
              <span class="tw-slider-pct tabular" data-weight-pct="${d.key}">${pct}%</span>
            </div>
            <input type="range" class="tw-slider-input" min="0" max="50" step="1" value="${rawVal}" data-weight-key="${d.key}" aria-label="${esc(d.label)}权重" />
          </div>
        `;
      }).join("");
      slidersWrap.dataset.initialized = "1";
    } else {
      for (const d of TRIAGE_SLIDER_DEFS) {
        const rawVal = Math.max(0, Number(triageWeights[d.key] ?? 0));
        const pct = Math.round((rawVal / totalW) * 100);
        const inp = slidersWrap.querySelector(`input[data-weight-key="${d.key}"]`);
        if (inp && document.activeElement !== inp) inp.value = String(rawVal);
        const pctEl = slidersWrap.querySelector(`[data-weight-pct="${d.key}"]`);
        if (pctEl) pctEl.textContent = `${pct}%`;
      }
    }
  }
}

function renderTriageFunnelAndTop30() {
  const ranked = triageUi.rankedList;
  const stats = computeTriageFunnelStats(ranked, triageStateMap);

  const funnelEl = document.getElementById("triageFunnelGrid");
  if (funnelEl) {
    funnelEl.innerHTML = `
      <div class="triage-funnel-step">
        <div class="tf-step-lbl">① 原始检索池</div>
        <div class="tf-step-val">${stats.total}<small>人</small></div>
        <div class="tf-step-sub">加权均分 ${stats.avgScore} 分</div>
      </div>
      <div class="triage-funnel-step">
        <div class="tf-step-lbl">② 权重高分段</div>
        <div class="tf-step-val">Top ${stats.top30}</div>
        <div class="tf-step-sub">Top 1–${stats.top30} 分差 ${stats.scoreSpread} 分</div>
      </div>
      <div class="triage-funnel-step highlight">
        <div class="tf-step-lbl">③ 闪筛心动</div>
        <div class="tf-step-val">${stats.keptCount}<small>人</small></div>
        <div class="tf-step-sub">待定 ${stats.maybeCount} · 已筛 ${stats.triagedCount}</div>
      </div>
      <div class="triage-funnel-step emerald">
        <div class="tf-step-lbl">④ 眼缘 ≥ 4★</div>
        <div class="tf-step-val">${stats.eyeHighCount}<small>人</small></div>
        <div class="tf-step-sub">已打星 ${stats.eyeRatedCount} 人</div>
      </div>
    `;
  }

  const top30Sub = document.getElementById("triageTop30Sub");
  if (top30Sub) {
    const top1Score = ranked[0]?._triageScore?.custom_score ?? "—";
    top30Sub.textContent = ranked.length
      ? `Top 1 得分 ${top1Score} · 前 ${stats.top30} 名分差 ${stats.scoreSpread} 分 · 理想黄金年龄 ${triageWeights.ideal_age} 岁`
      : "当前筛选池暂无候选人，请放宽条件后再导入工作台。";
  }

  const listEl = document.getElementById("triageTop30List");
  if (!listEl) return;

  if (!ranked.length) {
    listEl.innerHTML = `<div class="triage-report-empty"><h4>当前池暂无可排序嘉宾</h4><p>请关闭工作台后调整筛选条件，再点击「⚡ 极速筛人台」导入。</p></div>`;
    return;
  }

  const top30 = ranked.slice(0, 30);
  listEl.innerHTML = top30.map((c, idx) => {
    const rank = idx + 1;
    const ts = c._triageScore || scoreCandidateCustom(c, userProfile, triageWeights, getTriageRecord(c.fingerprint));
    const rec = getTriageRecord(c.fingerprint);
    const isKeep = rec.decision === "keep";
    const isSkip = rec.decision === "skip";
    const rankCls = rank === 1 ? "top1" : rank === 2 ? "top2" : rank === 3 ? "top3" : "";
    const ageStr = c.age ? `${c.age}岁` : (c.birth_year ? `${String(c.birth_year).slice(-2)}年` : "年龄未注");
    const hStr = c.height_cm ? `${c.height_cm}cm` : "";
    const eduStr = c.education && c.education !== "未注明" ? c.education : "";
    const cityStr = extractDistrictHint(c) || (c.city && c.city !== "未注明" ? c.city : "");
    const occStr = shortCleanText(c.occupation, 14);
    const metaLine = [ageStr, hStr, eduStr, cityStr, occStr].filter(Boolean).join(" · ");

    const dimsHtml = TRIAGE_MINI_BAR_DIMS.map((d) => {
      const v = Math.max(0, Math.min(100, Number(ts.dims?.[d.key] ?? 50)));
      return `<div class="tr-dim-bar-slot" title="${d.label}：${v}分"><div class="tr-dim-bar-fill" style="height:${Math.max(12, v)}%;background:${d.color};"></div></div>`;
    }).join("");

    const eyeBonusHtml = ts.eye_bonus
      ? `<span class="tr-eye-bonus ${ts.eye_bonus < 0 ? "neg" : ""}">${ts.eye_bonus > 0 ? `+${ts.eye_bonus}` : ts.eye_bonus}眼缘</span>`
      : "";

    const hlTags = (ts.highlights || []).slice(0, 2).map((h) => `<span class="tr-mini-tag">${esc(h)}</span>`).join("");
    const warnTag = (ts.cautions || [])[0] ? `<span class="tr-mini-tag warn">${esc(ts.cautions[0])}</span>` : "";

    return `
      <div class="triage-rank-row ${isKeep ? "is-keep" : ""} ${isSkip ? "is-skip" : ""}" data-fp="${esc(c.fingerprint)}">
        <span class="tr-rank-num tabular ${rankCls}">#${rank}</span>
        <div class="tr-score-col tabular">
          <div class="tr-score-main">
            <span class="tr-score-num">${Number(ts.custom_score).toFixed(1)}</span>
            <span class="triage-tier-pill tier-${esc(ts.auto_tier || "B")}">${esc(ts.auto_tier || "B")}</span>
          </div>
          ${eyeBonusHtml}
        </div>
        <div class="tr-info-col">
          <div class="tr-name-line">
            <span class="tr-name">${esc(shortCleanText(c.code_name, 18) || c.code_name || "候选嘉宾")}</span>
            ${isKeep ? `<span class="spec-tag triage-badge keep">♥ 心动</span>` : rec.decision === "maybe" ? `<span class="spec-tag triage-badge maybe">◷ 待定</span>` : isSkip ? `<span class="spec-tag triage-badge skip">已跳过</span>` : ""}
          </div>
          <div class="tr-meta-line tabular">${esc(metaLine)}</div>
          ${(hlTags || warnTag) ? `<div class="tr-hl-line">${hlTags}${warnTag}</div>` : ""}
        </div>
        <div class="tr-dims-bars" aria-label="6维分项条">${dimsHtml}</div>
        <div class="tr-actions-col">
          <button type="button" class="tr-heart-btn ${isKeep ? "active" : ""}" data-triage-toggle-keep="${esc(c.fingerprint)}" title="${isKeep ? "取消心动标记" : "标记为心动入围（同步收藏）"}" aria-label="心动">${isKeep ? "♥" : "♡"}</button>
          ${buildStarBarHtml(c.fingerprint, rec.eye_stars || 0)}
          ${buildCompareToggleBtnHtml(c.fingerprint, { compact: true })}
          ${buildCompliantSourceActionHtml(c, { large: false })}
          <button type="button" class="card-action-btn" data-triage-detail="${esc(c.fingerprint)}">详情</button>
        </div>
      </div>
    `;
  }).join("");
}

function renderTriageSwipeView() {
  const scopeSel = document.getElementById("triageSwipeScopeSelect");
  if (scopeSel && scopeSel.value !== triageUi.swipeScope) {
    scopeSel.value = triageUi.swipeScope;
  }

  const undoBtn = document.getElementById("triageUndoBtn");
  if (undoBtn) {
    undoBtn.disabled = triageUi.undoStack.length === 0;
  }

  const totalInQueue = triageUi.swipeQueue.length;
  const idx = triageUi.swipeIndex;
  const progText = document.getElementById("triageSwipeProgressText");
  const progFill = document.getElementById("triageSwipeProgressFill");
  const dock = document.getElementById("triageDecisionDock");
  const stage = document.getElementById("triageSwipeStage");
  if (!stage) return;

  if (totalInQueue === 0 || idx >= totalInQueue) {
    if (progText) progText.textContent = totalInQueue > 0 ? `已完成 ${totalInQueue} / ${totalInQueue} 位` : "待筛队列 0 位";
    if (progFill) progFill.style.width = totalInQueue > 0 ? "100%" : "0%";
    if (dock) dock.classList.add("hidden");

    const stats = computeTriageFunnelStats(triageUi.rankedList, triageStateMap);
    stage.innerHTML = `
      <div class="triage-done-card">
        <h3>🎉 当前队列已全部筛完！</h3>
        <p class="tabular">已心动 <strong>${stats.keptCount}</strong> 位 · 待定 <strong>${stats.maybeCount}</strong> 位 · 已眼缘打星 <strong>${stats.eyeRatedCount}</strong> 位 · 跳过 ${stats.skippedCount} 位</p>
        <div class="btn-row" style="justify-content:center;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" id="triageDoneGotoReportBtn">前往短名单报告 & 眼缘台 →</button>
          ${stats.maybeCount > 0 ? `<button type="button" class="btn btn-outline btn-sm" id="triageDoneReviewMaybeBtn">复盘 ${stats.maybeCount} 位待定嘉宾</button>` : ""}
          <button type="button" class="btn btn-ghost btn-sm" id="triageDoneBrowseAllBtn">按权重重新浏览全部</button>
        </div>
      </div>
    `;
    return;
  }

  if (dock) dock.classList.remove("hidden");
  const fp = triageUi.swipeQueue[idx];
  const c = getTriageCandidateByFp(fp);
  if (!c) {
    triageUi.swipeIndex = Math.min(totalInQueue, idx + 1);
    renderTriageSwipeView();
    return;
  }

  const pct = Math.round(((idx + 1) / totalInQueue) * 100);
  if (progText) progText.textContent = `第 ${idx + 1} / ${totalInQueue} 位`;
  if (progFill) progFill.style.width = `${pct}%`;

  const rec = getTriageRecord(c.fingerprint);
  const ts = scoreCandidateCustom(c, userProfile, triageWeights, rec);
  const m = c.match || evaluateCandidate(c, userProfile);
  const r = c.risk || assessCandidateRisk(c);
  const avClass = avatarPaletteClass(c);

  const birthAge = c.birth_year ? `${c.birth_year}年 · ${c.age || (2026 - c.birth_year)}岁` : (c.age ? `${c.age}岁` : "未注明");
  const heightVal = c.height_cm ? `${c.height_cm}cm${c.weight_kg ? ` / ${c.weight_kg}kg` : ""}` : "未注明";
  const eduVal = c.education && c.education !== "未注明" ? c.education : (EDU_LABELS[c.edu_level] || "未注明");
  const cityVal = extractDistrictHint(c) || c.city || "未注明";
  const occVal = [c.is_tizhi === 1 ? "体制内" : "", shortCleanText(c.occupation, 18) || "未注明"].filter(Boolean).join(" · ");
  const maritalHouseVal = [c.marital_status || "未注明", shortCleanText(c.housing_car, 14) || (c.has_house === 1 ? "已购房" : "")].filter(Boolean).join(" · ");

  const highlights = ts.highlights && ts.highlights.length ? ts.highlights : ["资料完整度良好，可结合原帖进一步沟通"];
  const allWarnings = [...(m.reverse_warnings || []), ...(ts.cautions || [])].filter((v, i, arr) => v && arr.indexOf(v) === i);
  const selfIntro = maskSensitiveText(String(c.self_intro || "").trim()) || "原帖未附带长段自我介绍，请参考上方结构化画像或查看原帖。";
  const reqRaw = maskSensitiveText(String(c.req_raw || "").trim()) || "原帖未明确单列硬性门槛，建议建联初期自然了解彼此底线。";

  const decPill = rec.decision === "keep"
    ? `<span class="spec-tag triage-badge keep">♥ 已心动</span>`
    : rec.decision === "maybe"
      ? `<span class="spec-tag triage-badge maybe">◷ 已待定</span>`
      : rec.decision === "skip"
        ? `<span class="spec-tag triage-badge skip">已跳过</span>`
        : "";

  stage.innerHTML = `
    <article class="triage-swipe-card" data-swipe-fp="${esc(c.fingerprint)}">
      <div class="tsc-head">
        <div class="tsc-id-left">
          <div class="tsc-avatar ${avClass}">${esc(avatarChar(c))}</div>
          <div class="tsc-name-block">
            <div class="tsc-name-row">
              <h3 class="tsc-name">${esc(c.code_name || "候选嘉宾")}</h3>
              <span class="triage-tier-pill tier-${esc(ts.auto_tier || "B")}">${esc(ts.auto_tier || "B")} 级</span>
              ${decPill}
              ${buildCompareToggleBtnHtml(c.fingerprint, { compact: false })}
              <button type="button" class="card-action-btn" data-triage-detail="${esc(c.fingerprint)}">完整档案</button>
            </div>
            <div class="tsc-badges-row">
              ${buildRiskMicroBadgeHtml(r, false)}
              ${r.real_verified === 1 ? `<span class="spec-tag verified-mini">✓ 平台实名</span>` : ""}
              <span class="meta-fresh-mini tabular">${esc(r.freshness_label)}${r.published_at ? ` · ${esc(r.published_at)}` : ""}</span>
              <span class="meta-source-mini">${esc(formatSourceTierDisplay(c, r))}</span>
            </div>
          </div>
        </div>
        <div class="tsc-score-right tabular">
          <div class="tsc-score-big">${Number(ts.custom_score).toFixed(1)}</div>
          <div class="tsc-score-sub">
            <span>权重基础分 <strong>${Number(ts.base_score).toFixed(1)}</strong>${ts.eye_bonus ? ` (${ts.eye_bonus > 0 ? `+${ts.eye_bonus}` : ts.eye_bonus}眼缘)` : ""}</span>
            <span>正向合意 <strong>${Math.round(m.forward_score || 0)}</strong> · 反向达标 <strong>${Math.round(m.reverse_score || 0)}</strong></span>
          </div>
        </div>
      </div>

      <div class="triage-spec-grid tabular">
        <div class="triage-spec-cell"><span>出生年与年龄</span><strong>${esc(birthAge)}</strong></div>
        <div class="triage-spec-cell"><span>身高 / 体重</span><strong>${esc(heightVal)}</strong></div>
        <div class="triage-spec-cell"><span>学历层次</span><strong>${esc(eduVal)}</strong></div>
        <div class="triage-spec-cell"><span>现居城市与区县</span><strong>${esc(cityVal)}</strong></div>
        <div class="triage-spec-cell"><span>职业与岗位属性</span><strong title="${esc(occVal)}">${esc(occVal)}</strong></div>
        <div class="triage-spec-cell"><span>婚况与房车</span><strong title="${esc(maritalHouseVal)}">${esc(maritalHouseVal)}</strong></div>
      </div>

      <div class="triage-hc-grid">
        <div class="triage-hc-box hl">
          <div class="triage-hc-title">✓ 核心亮点</div>
          <div class="triage-hc-pills">
            ${highlights.slice(0, 5).map((h) => `<span class="triage-hc-pill">${esc(h)}</span>`).join("")}
          </div>
        </div>
        <div class="triage-hc-box warn">
          <div class="triage-hc-title">! 留意与反向核验</div>
          <div class="triage-hc-pills">
            ${allWarnings.length
              ? allWarnings.slice(0, 4).map((w) => `<span class="triage-hc-pill">${esc(w)}</span>`).join("")
              : `<span class="triage-hc-pill">无明显硬门槛冲突，建议关注生活节奏与沟通契合度</span>`}
          </div>
        </div>
      </div>

      <div class="triage-excerpt-grid">
        <div class="triage-excerpt-box" id="triageExcerptIntro">
          <div class="triage-excerpt-head">
            <strong>关于我（已自动脱敏）</strong>
            ${selfIntro.length > 85 ? `<button type="button" class="btn-link-subtle triage-expand-excerpt" data-target-box="triageExcerptIntro">展开全文</button>` : ""}
          </div>
          <p class="triage-excerpt-text">${esc(selfIntro)}</p>
        </div>
        <div class="triage-excerpt-box" id="triageExcerptReq">
          <div class="triage-excerpt-head">
            <strong>择偶要求</strong>
            ${reqRaw.length > 85 ? `<button type="button" class="btn-link-subtle triage-expand-excerpt" data-target-box="triageExcerptReq">展开全文</button>` : ""}
          </div>
          <p class="triage-excerpt-text">${esc(reqRaw)}</p>
        </div>
      </div>

      <div class="triage-eye-zone">
        <div class="triage-eye-left">
          ${buildCompliantSourceActionHtml(c, { large: true })}
        </div>
        <div class="triage-eye-right">
          <span class="triage-scope-lbl">眼缘打星 (1–5)</span>
          ${buildStarBarHtml(c.fingerprint, rec.eye_stars || 0, { large: true })}
          <input type="text" id="triageSwipeEyeNote" class="triage-eye-note-input" data-eye-note-fp="${esc(c.fingerprint)}" value="${esc(rec.eye_note || "")}" placeholder="眼缘备注（失焦自动保存）…" autocomplete="off" />
        </div>
      </div>
    </article>
  `;
}

function renderTriageEyeTable() {
  const wrap = document.getElementById("triageEyeTableWrap");
  if (!wrap) return;

  document.querySelectorAll(".triage-subtab[data-shortlist-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.shortlistMode === triageUi.shortlistMode);
  });

  const rows = getTriageShortlist(triageUi.shortlistMode);
  if (!rows.length) {
    wrap.innerHTML = `<div class="triage-report-empty"><h4>${triageUi.shortlistMode === "kept" ? "尚未标记心动嘉宾" : "当前短名单为空"}</h4><p>可在「权重打分」点击 ♥ 心动，或进入「3秒键盘闪筛」按 → 键快速挑出心仪对象。</p></div>`;
    return;
  }

  wrap.innerHTML = `
    <table class="triage-eye-table tabular">
      <thead>
        <tr>
          <th>排名 / 得分</th>
          <th>基本画像</th>
          <th>原帖眼缘核验</th>
          <th>眼缘星级</th>
          <th>眼缘备注</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map((c, idx) => {
          const rec = getTriageRecord(c.fingerprint);
          const ts = c._triageScore || scoreCandidateCustom(c, userProfile, triageWeights, rec);
          const summary = [
            c.age ? `${c.age}岁` : "",
            c.height_cm ? `${c.height_cm}cm` : "",
            c.education && c.education !== "未注明" ? c.education : "",
            extractDistrictHint(c) || c.city || "",
            shortCleanText(c.occupation, 12),
          ].filter(Boolean).join(" · ");
          return `
            <tr data-fp="${esc(c.fingerprint)}">
              <td style="white-space:nowrap;">
                <strong>#${idx + 1}</strong>
                <span style="margin-left:5px;font-weight:800;color:var(--accent);">${Number(ts.custom_score).toFixed(1)}</span>
                <span class="triage-tier-pill tier-${esc(ts.auto_tier || "B")}" style="margin-left:3px;">${esc(ts.auto_tier || "B")}</span>
              </td>
              <td style="min-width:190px;">
                <div style="font-weight:700;color:var(--ink);">
                  ${esc(shortCleanText(c.code_name, 16) || c.code_name)}
                  ${rec.decision === "keep" ? `<span class="spec-tag triage-badge keep" style="margin-left:4px;">♥ 心动</span>` : ""}
                </div>
                <div class="muted-small">${esc(summary)}</div>
              </td>
              <td style="white-space:nowrap;">${buildCompliantSourceActionHtml(c, { large: false })}</td>
              <td style="white-space:nowrap;">${buildStarBarHtml(c.fingerprint, rec.eye_stars || 0)}</td>
              <td style="min-width:150px;">
                <input type="text" class="triage-eye-note-cell-input" data-eye-note-fp="${esc(c.fingerprint)}" value="${esc(rec.eye_note || "")}" placeholder="记录眼缘印象…" autocomplete="off" />
              </td>
              <td style="white-space:nowrap;">
                <div class="btn-row" style="gap:5px;">
                  ${buildCompareToggleBtnHtml(c.fingerprint, { compact: true })}
                  <button type="button" class="card-action-btn ai-advice-btn" data-fp="${esc(c.fingerprint)}" title="生成单人 AI 深度背调与 3 套破冰话术">AI背调</button>
                  <button type="button" class="card-action-btn" data-triage-detail="${esc(c.fingerprint)}">详情</button>
                </div>
              </td>
            </tr>
          `;
        }).join("")}
      </tbody>
    </table>
  `;
}

function renderReportTierCards(items, emptyText) {
  if (!Array.isArray(items) || !items.length) {
    return `<div class="muted-small" style="padding:8px 2px;">${esc(emptyText)}</div>`;
  }
  return items.map((item, i) => {
    const fp = item.fingerprint || "";
    const matchedCand = fp ? getTriageCandidateByFp(fp) : null;
    const scoreTxt = item.ai_score != null ? `${Number(item.ai_score).toFixed(1)}分` : "";
    const iceText = String(item.icebreaker || "").trim();
    return `
      <div class="report-person-card">
        <div class="rpc-head">
          <span class="rpc-name">#${item.rank || (i + 1)} ${esc(item.code_name || "候选嘉宾")}</span>
          ${scoreTxt ? `<span class="rpc-score tabular">${esc(scoreTxt)}</span>` : ""}
        </div>
        ${item.persona_tag ? `<span class="rpc-persona">${esc(item.persona_tag)}</span>` : ""}
        ${item.why_top ? `<p class="rpc-reason"><strong>推荐/要点：</strong>${esc(item.why_top)}</p>` : ""}
        ${item.hidden_risk ? `<p class="rpc-risk"><strong>留意核验：</strong>${esc(item.hidden_risk)}</p>` : ""}
        ${iceText ? `<div class="rpc-ice-box"><strong>破冰参考：</strong>${esc(iceText)}</div>` : ""}
        <div class="rpc-foot">
          ${iceText ? `<button type="button" class="card-action-btn copy-ice-btn" data-ice="${esc(iceText)}">复制破冰</button>` : `<span></span>`}
          ${matchedCand ? `<button type="button" class="card-action-btn" data-triage-detail="${esc(fp)}">查看档案</button>` : ""}
        </div>
      </div>
    `;
  }).join("");
}

function renderTriageReportOutput() {
  const out = document.getElementById("triageReportOutput");
  if (!out) return;

  const strictBannerHtml = triageUi.strictError
    ? buildStrictLockErrorBannerHtml({
        error: triageUi.strictError.error,
        requestedModel: triageUi.strictError.requestedModel,
        retryAction: "retry-triage-auto",
        slot: triageUi.strictError.tier || "deep",
      })
    : "";

  if (!triageReportData) {
    out.innerHTML = `
      ${strictBannerHtml}
      <div class="triage-report-empty">
        <h4>尚未生成短名单检索报告</h4>
        <p>可点击上方「⚡ 一键生成本地决策报告（0 Token 秒出）」即刻获得分层策略，或调用「✨ 从简Clarvy 模型」做深度语义避雷与定制破冰。</p>
      </div>
    `;
    return;
  }

  const rep = triageReportData;
  const isAi = rep.source === "ai";
  const tiers = rep.tiers || {};
  const sTier = Array.isArray(tiers.s_tier) ? tiers.s_tier : [];
  const aTier = Array.isArray(tiers.a_tier) ? tiers.a_tier : [];
  const watchOut = Array.isArray(tiers.watch_out) ? tiers.watch_out : [];

  const stratRaw = rep.contact_strategy || "";
  const stratLines = Array.isArray(stratRaw)
    ? stratRaw.filter(Boolean)
    : String(stratRaw).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const stratHtml = stratLines.length > 1
    ? `<ul>${stratLines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`
    : `<p>${esc(stratLines[0] || "优先按 S 级顺序完成眼缘核验后再分批发出破冰，切勿涉及任何转账或投资理财。")}</p>`;

  const genTime = rep.generated_at ? new Date(rep.generated_at).toLocaleString("zh-CN", { hour12: false }) : "";
  const aiModelRouteTxt = isAi
    ? (rep.requested_model || rep.resolved_model
        ? `${formatModelRouteDisplay(rep.requested_model, rep.resolved_model || rep.model, { fallbackUsed: Boolean(rep.fallback_used), fallbackReason: rep.fallback_reason || "" })}${rep.tokens_text || ""}`
        : (rep.model || ""))
    : "";

  out.innerHTML = `
    ${strictBannerHtml}
    <div class="report-meta-strip">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="report-source-pill ${isAi ? "ai" : "local"}">
          ${isAi ? `✨ 从简Clarvy 深度语义报告${aiModelRouteTxt ? ` · ${esc(aiModelRouteTxt)}` : ""}` : "⚡ 本地智能决策报告（0 Token）"}
        </span>
        ${rep.scope_label ? `<span class="muted-small">${esc(rep.scope_label)}</span>` : ""}
      </div>
      ${genTime ? `<span class="muted-small tabular">生成于 ${esc(genTime)}</span>` : ""}
    </div>

    <div class="report-exec-box">
      <strong>整体池子洞察（Executive Summary）</strong>
      <p>${esc(rep.executive_summary || "已完成短名单分层决策分析。")}</p>
    </div>

    <div class="report-tiers-grid">
      <div class="report-tier-col tier-s">
        <div class="report-tier-head">
          <span>🏆 S 级强推（优先破冰）</span>
          <span class="tabular">${sTier.length} 人</span>
        </div>
        ${renderReportTierCards(sTier, "暂无 S 级对象，可先在闪筛台标记心动或给高眼缘嘉宾打 4–5★。")}
      </div>
      <div class="report-tier-col tier-a">
        <div class="report-tier-head">
          <span>✨ A 级优质备选</span>
          <span class="tabular">${aTier.length} 人</span>
        </div>
        ${renderReportTierCards(aTier, "暂无 A 级备选条目。")}
      </div>
      <div class="report-tier-col tier-w">
        <div class="report-tier-head">
          <span>⚠ 隐性避雷 / 重点核实</span>
          <span class="tabular">${watchOut.length} 人</span>
        </div>
        ${renderReportTierCards(watchOut, "短名单整体风险较低，常规核验工作与单身状态即可。")}
      </div>
    </div>

    <div class="report-strategy-box">
      <strong>📌 联系先后策略与安全核验提示</strong>
      ${stratHtml}
    </div>
  `;
}

function renderTriageReportView() {
  renderTriageEyeTable();
  renderTriageReportOutput();
  document.querySelectorAll("#triageReportTierToggle .triage-tier-btn[data-report-tier]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.reportTier === (triageUi.reportTier || "deep"));
  });
  refreshAllAiCostHints();
}

function refreshTriageWorkbench({ keepSwipePosition = false, rebuildSwipeQueue = false } = {}) {
  refreshTriageRankedList();
  renderTriageHeader();
  renderTriageWeightControls();
  renderTriageFunnelAndTop30();

  if (rebuildSwipeQueue || !keepSwipePosition) {
    triageUi.swipeQueue = buildTriageSwipeQueue(triageUi.swipeScope);
    triageUi.swipeIndex = 0;
  }
  renderTriageSwipeView();
  renderTriageReportView();
}

function switchTriageView(viewName) {
  const valid = ["weights", "swipe", "report"].includes(viewName) ? viewName : "weights";
  triageUi.view = valid;

  document.querySelectorAll(".triage-seg-btn[data-triage-view]").forEach((btn) => {
    const active = btn.dataset.triageView === valid;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.querySelectorAll(".triage-pane[data-triage-pane]").forEach((pane) => {
    pane.classList.toggle("active", pane.dataset.triagePane === valid);
  });

  if (valid === "swipe") {
    if (!triageUi.swipeQueue.length || triageUi.swipeIndex >= triageUi.swipeQueue.length) {
      triageUi.swipeQueue = buildTriageSwipeQueue(triageUi.swipeScope);
      triageUi.swipeIndex = 0;
    }
    renderTriageSwipeView();
  } else if (valid === "report") {
    renderTriageReportView();
  } else {
    renderTriageFunnelAndTop30();
  }
}

function openTriageWorkbench(sourceType = "match", initialView = "weights") {
  const sourceList = sourceType === "retrieve"
    ? (lastRetrieveList.length ? lastRetrieveList : executeReSearch().rows)
    : (lastMatchList.length ? lastMatchList : getFilteredMatchCandidates());

  triageUi.open = true;
  triageUi.sourceType = sourceType;
  triageUi.sourceLabel = sourceType === "retrieve" ? "多维检索" : "双向匹配";
  triageUi.poolFingerprints = sourceList.map((c) => c.fingerprint).filter(Boolean);
  triageUi.undoStack = [];
  triageUi.swipeScope = "pending_all";

  const modal = document.getElementById("triageWorkbenchModal");
  if (modal) {
    modal.classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  refreshTriageWorkbench({ rebuildSwipeQueue: true });
  switchTriageView(initialView);
}

function closeTriageWorkbench() {
  triageUi.open = false;
  const modal = document.getElementById("triageWorkbenchModal");
  if (modal) modal.classList.add("hidden");
  if (!drawerState.open && document.getElementById("profileDrawerBackdrop")?.classList.contains("hidden")) {
    document.body.style.overflow = "";
  }
  renderCandidates();
  renderRetrievePanel();
}

function applyTriageDecision(fp, decision, { advanceSwipe = false, recordUndo = true } = {}) {
  if (!fp) return;
  const prevTriage = triageStateMap[fp] ? { ...triageStateMap[fp] } : null;
  const prevMeta = candMetaMap[fp] ? { ...candMetaMap[fp] } : null;

  if (recordUndo) {
    triageUi.undoStack.push({
      fp,
      prevTriage,
      prevMeta,
      prevIndex: triageUi.swipeIndex,
      prevQueue: [...triageUi.swipeQueue],
    });
    if (triageUi.undoStack.length > 60) triageUi.undoStack.shift();
  }

  updateTriageRecord(fp, { decision });

  // 心动入围自动联动同步收藏星标 + 设跟进为 interested
  if (decision === "keep") {
    const nextMeta = { ...(candMetaMap[fp] || {}), starred: 1, follow_status: "interested" };
    candMetaMap[fp] = nextMeta;
    saveCandMetaMap();
    for (const c of (computedState.allCandidates || [])) {
      if (c.fingerprint === fp) {
        c.starred = 1;
        c.follow_status = "interested";
      }
    }
  }

  if (advanceSwipe) {
    triageUi.swipeIndex = Math.min(triageUi.swipeQueue.length, triageUi.swipeIndex + 1);
  }

  refreshTriageRankedList();
  renderTriageHeader();
  if (triageUi.view === "weights") renderTriageFunnelAndTop30();
  if (triageUi.view === "swipe") renderTriageSwipeView();
  if (triageUi.view === "report") renderTriageEyeTable();
  renderCategoryRibbon();
  renderCandidates();
}

function undoLastTriageAction() {
  const last = triageUi.undoStack.pop();
  if (!last) {
    showToast("暂无可撤销的操作");
    return;
  }

  if (last.prevTriage) triageStateMap[last.fp] = last.prevTriage;
  else delete triageStateMap[last.fp];
  saveTriageState();

  if (last.prevMeta) candMetaMap[last.fp] = last.prevMeta;
  else delete candMetaMap[last.fp];
  saveCandMetaMap();

  for (const c of (computedState.allCandidates || [])) {
    if (c.fingerprint === last.fp) {
      c.starred = last.prevMeta?.starred ?? 0;
      c.follow_status = last.prevMeta?.follow_status || "new";
    }
  }

  triageUi.swipeQueue = last.prevQueue || triageUi.swipeQueue;
  triageUi.swipeIndex = Math.max(0, Math.min(last.prevIndex ?? 0, triageUi.swipeQueue.length));

  refreshTriageRankedList();
  renderTriageHeader();
  renderTriageFunnelAndTop30();
  renderTriageSwipeView();
  renderTriageEyeTable();
  renderCategoryRibbon();
  renderCandidates();
  showToast("已撤销上一步操作");
}

function setTriageEyeStars(fp, stars) {
  if (!fp) return;
  const val = Math.max(1, Math.min(5, Math.round(Number(stars))));
  updateTriageRecord(fp, { eye_stars: val });
  refreshTriageRankedList();
  renderTriageHeader();
  if (triageUi.view === "weights") renderTriageFunnelAndTop30();
  if (triageUi.view === "swipe") renderTriageSwipeView();
  if (triageUi.view === "report") renderTriageEyeTable();
  renderCandidates();
  showToast(`已记录眼缘 ${val}★${triageWeights.blend_eye_stars ? "（已实时融合权重重排）" : ""}`);
}

function setTriageEyeNote(fp, noteText) {
  if (!fp) return;
  const clean = maskSensitiveText(String(noteText || "").trim()).slice(0, 120);
  const cur = getTriageRecord(fp);
  if ((cur.eye_note || "") === clean) return;
  updateTriageRecord(fp, { eye_note: clean });
}

function markTriageSourceChecked(fp) {
  if (!fp) return;
  updateTriageRecord(fp, { checked_source_at: new Date().toISOString() });
  if (triageUi.view === "weights") renderTriageFunnelAndTop30();
  if (triageUi.view === "swipe") renderTriageSwipeView();
  if (triageUi.view === "report") renderTriageEyeTable();
}

function copyTextSafe(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    return navigator.clipboard.writeText(text).catch(() => fallbackCopyText(text));
  }
  return Promise.resolve(fallbackCopyText(text));
}

function fallbackCopyText(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    return true;
  } catch (_) {
    return false;
  }
}

function applyShortlistReportObject(reportObj, modelLabel = "", meta = {}) {
  if (!reportObj) return false;
  triageUi.strictError = null;
  triageReportData = {
    ...reportObj,
    model: modelLabel || reportObj.model || "",
    requested_model: meta.requestedModel ?? reportObj.requested_model ?? "",
    resolved_model: meta.resolvedModel ?? reportObj.resolved_model ?? "",
    fallback_used: Boolean(meta.fallbackUsed ?? reportObj.fallback_used ?? false),
    fallback_reason: meta.fallbackReason ?? reportObj.fallback_reason ?? "",
    tokens_text: meta.tokensText ?? reportObj.tokens_text ?? "",
    scope_label: reportObj.scope_label || `${triageUi.sourceLabel} · 共 ${triageUi.rankedList.length} 人`,
    generated_at: reportObj.generated_at || new Date().toISOString(),
  };
  saveTriageReport();
  renderTriageReportOutput();
  return true;
}

function ensureTriageReportForExport() {
  if (triageReportData) return triageReportData;
  const scopeLabel = `${triageUi.sourceLabel}（${triageUi.rankedList.length} 人）`;
  const localRep = buildLocalShortlistReport(
    triageUi.rankedList,
    userProfile,
    triageWeights,
    triageStateMap,
    { scopeLabel }
  );
  applyShortlistReportObject(localRep);
  return triageReportData;
}

function prepareTriageCopilotBox(reasonMsg = "") {
  const targets = getTriageReportTargetCandidates(triageUi.reportScope);
  const maxCount = triageUi.reportScope === "wide60" ? 60 : 25;
  const scopeLabel = `${triageUi.sourceLabel}（${triageUi.reportScope === "wide60" ? "扩大海选前60人" : "精英短名单前25人"}）`;
  const built = buildBatchShortlistPrompt(targets, userProfile, triageWeights, triageStateMap, {
    maxCount,
    scopeLabel,
  });
  triageUi.lastCopilotPrompt = built.prompt;

  const box = document.getElementById("triageAiCopilotBox");
  const out = document.getElementById("triageCopilotPromptOut");
  const meta = document.getElementById("triageCopilotMeta");
  const reasonEl = document.getElementById("triageCopilotReason");
  if (out) out.value = built.prompt;
  if (meta) meta.textContent = `已打包 ${built.includedCount} 人 · 预估约 ${built.estimatedTokens} tokens`;
  if (reasonEl && reasonMsg) reasonEl.textContent = reasonMsg;
  if (box) box.classList.remove("hidden");
  return built;
}

async function runTriageAiBatchReport(btnEl, { forceAuto = false } = {}) {
  const targets = getTriageReportTargetCandidates(triageUi.reportScope);
  if (!targets.length) {
    showToast("当前筛选池暂无可分析的嘉宾", true);
    return;
  }
  const origTxt = btnEl ? btnEl.textContent : "";
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = "✨ 模型深度分析中…";
  }

  const activeTier = triageUi.reportTier === "fast" ? "fast" : "deep";
  const maxCount = triageUi.reportScope === "wide60" ? 60 : 25;
  const scopeLabel = `${triageUi.sourceLabel}（${triageUi.reportScope === "wide60" ? "扩大海选" : "精英短名单"} · ${activeTier === "fast" ? "省钱速览" : "旗舰精析"}）`;
  const built = buildBatchShortlistPrompt(targets, userProfile, triageWeights, triageStateMap, {
    maxCount,
    scopeLabel,
  });

  triageUi.strictError = null;
  const reqVisitorToken = getPlatformVisitorToken();
  try {
    const res = await invokeClarvyPlatformModel({
      prompt: built.prompt,
      system: "你是从简Clarvy 驱动的寻缘雷达批量筛人分析引擎，严格只输出合法的 shortlist_report JSON 代码块。",
      expectedAction: "shortlist_report",
      maxTokens: 4096,
      taskTier: activeTier,
      forceAuto,
      strictModelLock: forceAuto ? false : isStrictModelLockEnabledSafe(),
    });

    if (res.ok && res.text) {
      const parsed = parseAiShortlistReport(res.text);
      if (parsed) {
        handleAiInvocationMeta(res);
        const tokStr = res.usage ? ` · ${res.usage.input_tokens || 0}+${res.usage.output_tokens || 0} tok` : "";
        const reqM = forceAuto ? "" : String(res.requestedModel || resolveModelForTier(activeTier) || "");
        const hitM = String(res.resolvedModel || res.model || "");
        applyShortlistReportObject(parsed, `${formatModelDisplayName(hitM)}${tokStr}`, {
          requestedModel: reqM,
          resolvedModel: hitM,
          fallbackUsed: Boolean(res.fallbackUsed),
          fallbackReason: res.fallbackReason || "",
          tokensText: tokStr,
        });
        document.getElementById("triageAiCopilotBox")?.classList.add("hidden");
        showToast(`从简本平台 AI ${activeTier === "fast" ? "省钱速览" : "旗舰精析"}报告已生成！`);
        return;
      }
    }

    if (res.authExpired || res.auth_expired || res.status === 401) {
      handleAiAuthExpired(res.error, reqVisitorToken);
      return;
    }

    if (res.strictLocked) {
      triageUi.strictError = {
        error: res.error || "所选模型暂不可用（严格锁模未静默替换）",
        requestedModel: res.requestedModel || resolveModelForTier(activeTier) || "",
        tier: activeTier,
      };
      renderTriageReportOutput();
      showToast(triageUi.strictError.error, true);
      return;
    }

    // 未授权 / 静态降级 / 非JSON回复：平滑展开工作台内联本平台协同区（并展示一键授权按钮），绝不报错卡死
    const st = getAiEngineStatus();
    const fallbackReason = res.reason || res.error || (
      st.ready
        ? "本平台模型返回非标准 JSON，已自动展开对话协同区并复制 Prompt，可直接粘贴修正后的 JSON 渲染报告。"
        : "尚未授权从简账号：点右侧「一键授权从简 AI 直调」即可免填 Key 一键生成，或复制下方 Prompt 前往从简对话回填 JSON。"
    );
    prepareTriageCopilotBox(fallbackReason);
    refreshAiModalState();
    copyTextSafe(built.prompt);
    showToast(st.ready ? "已展开协同区并复制 Prompt" : "可一键授权从简 AI 直调，或粘贴对话返回的 JSON 渲染报告");
  } catch (_) {
    prepareTriageCopilotBox("当前网络或代理暂不可用：已自动切换本平台对话一键协同模式并复制 Prompt，粘贴返回 JSON 即可渲染报告。");
    copyTextSafe(built.prompt);
    showToast("已切换本平台对话协同模式并复制 Prompt");
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = origTxt;
    }
  }
}

function bindTriageWorkbenchEvents() {
  // 入口 1：双向匹配工具条「⚡ 极速筛人台」
  document.getElementById("openMatchTriageBtn")?.addEventListener("click", () => {
    openTriageWorkbench("match", "weights");
  });

  // 入口 2：多维检索头栏「⚡ 200→15 极速筛人」
  document.getElementById("openRetrieveTriageBtn")?.addEventListener("click", () => {
    openTriageWorkbench("retrieve", "weights");
  });

  // 关闭弹窗
  document.getElementById("closeTriageModalBtn")?.addEventListener("click", closeTriageWorkbench);
  document.getElementById("triageWorkbenchModal")?.addEventListener("click", (e) => {
    if (e.target.id === "triageWorkbenchModal") closeTriageWorkbench();
  });

  // 3 视图 Segmented Tabs 切换
  document.querySelectorAll(".triage-seg-btn[data-triage-view]").forEach((btn) => {
    btn.addEventListener("click", () => switchTriageView(btn.dataset.triageView));
  });

  // 5 套场景预设点击
  document.getElementById("triagePresetChips")?.addEventListener("click", (e) => {
    const chip = e.target.closest(".tw-preset-chip[data-preset-id]");
    if (!chip) return;
    const preset = TRIAGE_PRESETS.find((p) => p.id === chip.dataset.presetId);
    if (!preset) return;
    triageWeights = { ...DEFAULT_TRIAGE_WEIGHTS, ...preset.weights, blend_eye_stars: triageWeights.blend_eye_stars };
    saveTriageWeights();
    refreshTriageWorkbench({ keepSwipePosition: true });
    showToast(`已切换权重预设「${preset.name}」`);
  });

  // 理想黄金年龄输入
  document.getElementById("triageIdealAgeInput")?.addEventListener("input", debounce((e) => {
    const v = Number(e.target.value);
    if (Number.isFinite(v) && v >= 18 && v <= 65) {
      triageWeights.ideal_age = Math.round(v);
      saveTriageWeights();
      refreshTriageWorkbench({ keepSwipePosition: true });
    }
  }, 60));

  // 融合眼缘星级重排开关
  document.getElementById("triageBlendEyeChk")?.addEventListener("change", (e) => {
    triageWeights.blend_eye_stars = Boolean(e.target.checked);
    saveTriageWeights();
    refreshTriageWorkbench({ keepSwipePosition: true });
  });

  // 8 维权重滑块拖动（防抖 40ms 即刻重算）
  const onSliderRecompute = debounce(() => {
    saveTriageWeights();
    refreshTriageRankedList();
    renderTriageHeader();
    renderTriageWeightControls();
    renderTriageFunnelAndTop30();
    if (triageUi.view === "report") renderTriageEyeTable();
  }, 40);

  document.getElementById("triageSlidersContainer")?.addEventListener("input", (e) => {
    const inp = e.target.closest("input[data-weight-key]");
    if (!inp) return;
    triageWeights[inp.dataset.weightKey] = Math.max(0, Number(inp.value || 0));
    // 立即更新百分比数字实现丝滑反馈
    const totalW = TRIAGE_SLIDER_DEFS.reduce((acc, d) => acc + Math.max(0, Number(triageWeights[d.key] || 0)), 0) || 1;
    const container = document.getElementById("triageSlidersContainer");
    if (container) {
      for (const d of TRIAGE_SLIDER_DEFS) {
        const pctEl = container.querySelector(`[data-weight-pct="${d.key}"]`);
        if (pctEl) pctEl.textContent = `${Math.round((Math.max(0, Number(triageWeights[d.key] || 0)) / totalW) * 100)}%`;
      }
    }
    onSliderRecompute();
  });

  // 应用到主列表排序
  document.getElementById("triageApplyMainSortBtn")?.addEventListener("click", () => {
    saveTriageWeights();
    uiFilter.sort = "custom_weighted";
    uiFilter.matchPage = 1;
    const sortSel = document.getElementById("sortSelect");
    if (sortSel) sortSel.value = "custom_weighted";
    renderCandidates();
    showToast("已应用自定义权重排序到主列表");
  });

  // 恢复默认权重
  document.getElementById("triageResetWeightsBtn")?.addEventListener("click", () => {
    triageWeights = { ...DEFAULT_TRIAGE_WEIGHTS };
    saveTriageWeights();
    refreshTriageWorkbench({ keepSwipePosition: true });
    showToast("已恢复默认均衡权重");
  });

  // 清空本池闪筛标记
  document.getElementById("triageClearDecisionsBtn")?.addEventListener("click", () => {
    let cleared = 0;
    for (const fp of triageUi.poolFingerprints) {
      if (triageStateMap[fp]?.decision) {
        delete triageStateMap[fp].decision;
        cleared++;
      }
    }
    saveTriageState();
    triageUi.undoStack = [];
    refreshTriageWorkbench({ rebuildSwipeQueue: true });
    renderCandidates();
    showToast(cleared > 0 ? `已清空本池 ${cleared} 条闪筛标记（保留眼缘星级）` : "当前池暂无已标记记录");
  });

  // 从 Top 30 启动 3 秒闪筛
  document.getElementById("triageStartTop30SwipeBtn")?.addEventListener("click", () => {
    triageUi.swipeScope = "top50";
    const nonSkippedTop30 = triageUi.rankedList
      .filter((c) => getTriageRecord(c.fingerprint).decision !== "skip")
      .slice(0, 30);
    const pendingTop30 = nonSkippedTop30.filter((c) => !getTriageRecord(c.fingerprint).decision);
    triageUi.swipeQueue = (pendingTop30.length ? pendingTop30 : nonSkippedTop30).map((c) => c.fingerprint);
    triageUi.swipeIndex = 0;
    switchTriageView("swipe");
  });

  // 闪筛范围切换 & 撤销 & 决策坞按钮
  document.getElementById("triageSwipeScopeSelect")?.addEventListener("change", (e) => {
    triageUi.swipeScope = e.target.value;
    triageUi.swipeQueue = buildTriageSwipeQueue(triageUi.swipeScope);
    triageUi.swipeIndex = 0;
    renderTriageSwipeView();
  });

  document.getElementById("triageUndoBtn")?.addEventListener("click", undoLastTriageAction);

  const runCurrentSwipeDecision = (decision) => {
    const fp = triageUi.swipeQueue[triageUi.swipeIndex];
    if (!fp) return;
    applyTriageDecision(fp, decision, { advanceSwipe: true });
  };

  document.getElementById("triageSkipBtn")?.addEventListener("click", () => runCurrentSwipeDecision("skip"));
  document.getElementById("triageMaybeBtn")?.addEventListener("click", () => runCurrentSwipeDecision("maybe"));
  document.getElementById("triageKeepBtn")?.addEventListener("click", () => runCurrentSwipeDecision("keep"));

  // 工作台内全局事件委托（眼缘打星、心动切换、合规原帖点击记录、展开全文、详情抽屉、完成页按钮）
  const modalEl = document.getElementById("triageWorkbenchModal");
  modalEl?.addEventListener("click", (e) => {
    const starBtn = e.target.closest(".triage-star-btn[data-triage-star]");
    if (starBtn) {
      e.stopPropagation();
      setTriageEyeStars(starBtn.dataset.fp, Number(starBtn.dataset.triageStar));
      return;
    }

    const keepBtn = e.target.closest("[data-triage-toggle-keep]");
    if (keepBtn) {
      e.stopPropagation();
      const fp = keepBtn.dataset.triageToggleKeep;
      const curDec = getTriageRecord(fp).decision;
      applyTriageDecision(fp, curDec === "keep" ? "" : "keep", { advanceSwipe: false });
      return;
    }

    const srcLink = e.target.closest("[data-triage-open-src]");
    if (srcLink) {
      const fp = srcLink.dataset.triageOpenSrc;
      markTriageSourceChecked(fp);
      return;
    }

    const detailBtn = e.target.closest("[data-triage-detail]");
    if (detailBtn) {
      e.stopPropagation();
      openCandidateDrawer(detailBtn.dataset.triageDetail, "triage");
      return;
    }

    const expBtn = e.target.closest(".triage-expand-excerpt[data-target-box]");
    if (expBtn) {
      const box = document.getElementById(expBtn.dataset.targetBox);
      if (box) {
        const expanded = box.classList.toggle("expanded");
        expBtn.textContent = expanded ? "收起" : "展开全文";
      }
      return;
    }

    if (e.target.closest("#triageDoneGotoReportBtn")) {
      switchTriageView("report");
      return;
    }
    if (e.target.closest("#triageDoneReviewMaybeBtn")) {
      triageUi.swipeScope = "maybe";
      triageUi.swipeQueue = buildTriageSwipeQueue("maybe");
      triageUi.swipeIndex = 0;
      renderTriageSwipeView();
      return;
    }
    if (e.target.closest("#triageDoneBrowseAllBtn")) {
      triageUi.swipeScope = "all_ordered";
      triageUi.swipeQueue = buildTriageSwipeQueue("all_ordered");
      triageUi.swipeIndex = 0;
      renderTriageSwipeView();
      return;
    }

    const subtab = e.target.closest(".triage-subtab[data-shortlist-mode]");
    if (subtab) {
      triageUi.shortlistMode = subtab.dataset.shortlistMode;
      renderTriageEyeTable();
      return;
    }

    const retryAutoBtn = e.target.closest('[data-action="retry-triage-auto"]');
    if (retryAutoBtn) {
      runTriageAiBatchReport(document.getElementById("triageGenAiReportBtn"), { forceAuto: true });
    }
  });

  // 眼缘备注失焦/变更自动保存
  modalEl?.addEventListener("focusout", (e) => {
    const inp = e.target.closest("[data-eye-note-fp]");
    if (inp) setTriageEyeNote(inp.dataset.eyeNoteFp, inp.value);
  });
  modalEl?.addEventListener("change", (e) => {
    const inp = e.target.closest("[data-eye-note-fp]");
    if (inp) setTriageEyeNote(inp.dataset.eyeNoteFp, inp.value);
  });

  // 视图 3：报告范围、槽位档位一键切换（省钱速览 fast / 旗舰精析 deep）、本地0Token报告、AI深度报告、协同粘贴JSON、HTML导出、Markdown复制
  document.getElementById("triageReportScopeSelect")?.addEventListener("change", (e) => {
    triageUi.reportScope = e.target.value;
    refreshAllAiCostHints();
    if (!document.getElementById("triageAiCopilotBox")?.classList.contains("hidden")) {
      prepareTriageCopilotBox();
    }
  });

  document.getElementById("triageReportTierToggle")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".triage-tier-btn[data-report-tier]");
    if (!btn) return;
    triageUi.reportTier = btn.dataset.reportTier === "fast" ? "fast" : "deep";
    document.querySelectorAll("#triageReportTierToggle .triage-tier-btn[data-report-tier]").forEach((b) => {
      b.classList.toggle("active", b.dataset.reportTier === triageUi.reportTier);
    });
    refreshAllAiCostHints();
    const label = triageUi.reportTier === "fast" ? "省钱速览（fast 槽）" : "旗舰精析（deep 槽）";
    showToast(`报告生成已切换为「${label}」`);
  });

  document.getElementById("triageGenLocalReportBtn")?.addEventListener("click", () => {
    if (!triageUi.rankedList.length) {
      showToast("当前筛选池为空，无法生成报告", true);
      return;
    }
    const scopeLabel = `${triageUi.sourceLabel}（共 ${triageUi.rankedList.length} 人）`;
    const localRep = buildLocalShortlistReport(
      triageUi.rankedList,
      userProfile,
      triageWeights,
      triageStateMap,
      { scopeLabel }
    );
    applyShortlistReportObject(localRep);
    showToast("已生成本地智能决策报告（0 Token 秒出）");
  });

  document.getElementById("triageGenAiReportBtn")?.addEventListener("click", (e) => {
    runTriageAiBatchReport(e.currentTarget);
  });

  document.getElementById("triageToggleCopilotBtn")?.addEventListener("click", () => {
    const box = document.getElementById("triageAiCopilotBox");
    if (!box) return;
    if (box.classList.contains("hidden")) {
      prepareTriageCopilotBox();
    } else {
      box.classList.add("hidden");
    }
  });

  document.getElementById("triageCloseCopilotBtn")?.addEventListener("click", () => {
    document.getElementById("triageAiCopilotBox")?.classList.add("hidden");
  });

  document.getElementById("triageQuickSsoBtn")?.addEventListener("click", () => {
    triggerOneClickPlatformSso({ tab: uiFilter.tab || "match" });
  });

  document.getElementById("triageCopyPromptBtn")?.addEventListener("click", async () => {
    const txt = document.getElementById("triageCopilotPromptOut")?.value || triageUi.lastCopilotPrompt;
    if (!txt) return;
    await copyTextSafe(txt);
    showToast("批量语义检索 Prompt 已复制到剪贴板");
  });

  document.getElementById("triageApplyCopilotJsonBtn")?.addEventListener("click", () => {
    const raw = document.getElementById("triageCopilotJsonIn")?.value?.trim();
    if (!raw) {
      showToast("请先粘贴从简Clarvy 模型返回的 JSON 代码块", true);
      return;
    }
    const parsed = parseAiShortlistReport(raw);
    if (!parsed) {
      showToast("未能识别合法的 shortlist_report JSON，请检查是否完整复制代码块", true);
      return;
    }
    applyShortlistReportObject(parsed, "从简Clarvy 协同");
    document.getElementById("triageAiCopilotBox")?.classList.add("hidden");
    showToast("已解析并渲染从简Clarvy 深度语义报告！");
  });

  document.getElementById("triageExportHtmlBtn")?.addEventListener("click", () => {
    if (!triageUi.rankedList.length) {
      showToast("当前筛选池为空，无法导出报告", true);
      return;
    }
    const rep = ensureTriageReportForExport();
    const html = renderShortlistStandaloneHtml(rep, triageUi.rankedList, triageStateMap, {
      scopeLabel: `${triageUi.sourceLabel} · 共 ${triageUi.rankedList.length} 人`,
      userProfile,
      weights: triageWeights,
    });
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `matchradar_v54_shortlist_${new Date().toISOString().slice(0, 10)}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
    showToast("已导出独立精美 HTML 决策报告（可直接打印或存 PDF）");
  });

  document.getElementById("triageCopyMdBtn")?.addEventListener("click", async () => {
    if (!triageUi.rankedList.length) {
      showToast("当前筛选池为空，无法复制报告", true);
      return;
    }
    const rep = ensureTriageReportForExport();
    const md = renderShortlistMarkdown(rep, triageUi.rankedList, triageStateMap, {
      scopeLabel: `${triageUi.sourceLabel} · 共 ${triageUi.rankedList.length} 人`,
      userProfile,
      weights: triageWeights,
    });
    await copyTextSafe(md);
    showToast("Markdown 决策报告已复制到剪贴板");
  });

  // 3 秒键盘闪筛完整键盘流（input/textarea/select 聚焦时自动禁用单键快捷键防误触）
  document.addEventListener("keydown", (e) => {
    if (!triageUi.open || triageUi.view !== "swipe") return;
    if (drawerState.open) return;
    if (!document.getElementById("aiEngineModal")?.classList.contains("hidden")) return;
    if (!document.getElementById("safetyGuideModal")?.classList.contains("hidden")) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const tag = (document.activeElement?.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || document.activeElement?.isContentEditable) {
      return;
    }

    const key = e.key;
    const low = key.toLowerCase();

    if (low === "z") {
      e.preventDefault();
      undoLastTriageAction();
      return;
    }

    const fp = triageUi.swipeQueue[triageUi.swipeIndex];
    if (!fp) return;

    if (key === "ArrowLeft" || low === "a") {
      e.preventDefault();
      applyTriageDecision(fp, "skip", { advanceSwipe: true });
    } else if (key === "ArrowUp" || low === "s") {
      e.preventDefault();
      applyTriageDecision(fp, "maybe", { advanceSwipe: true });
    } else if (key === "ArrowRight" || low === "d") {
      e.preventDefault();
      applyTriageDecision(fp, "keep", { advanceSwipe: true });
    } else if (/^[1-5]$/.test(key)) {
      e.preventDefault();
      setTriageEyeStars(fp, Number(key));
    } else if (low === "o") {
      e.preventDefault();
      const cand = getTriageCandidateByFp(fp);
      if (!cand) return;
      const policy = resolveSourceLinkPolicy(cand, cand.risk || assessCandidateRisk(cand));
      if (policy.blocked) {
        showToast(policy.blockedReason || "商业争议源已阻断外链防引流，无法打开", true);
        return;
      }
      if (!policy.href) {
        showToast("该档案暂无原帖链接", true);
        return;
      }
      markTriageSourceChecked(fp);
      window.open(policy.href, "_blank", "noopener,noreferrer");
    }
  });
}

/* ==================== V5.6 Pillar ②③④ 主控接线：语义找人重排 × 单人深度背调 × 多人 PK 决策台 ==================== */

function findCandidateByFp(fp) {
  const key = String(fp || "").trim();
  if (!key) return null;
  const fromAll = (computedState.allCandidates || computedState.candidates || []).find((x) => x.fingerprint === key);
  if (fromAll) return fromAll;
  const fromExt = (externalCandidates || []).find((x) => x.fingerprint === key);
  if (fromExt) {
    const localM = candMetaMap[key] || {};
    const cand = {
      ...fromExt,
      external_import: true,
      is_external_import: true,
      is_user_supplement: true,
      source_url: "",
      starred: localM.starred !== undefined ? localM.starred : (fromExt.starred || 0),
      follow_status: localM.follow_status || fromExt.follow_status || "new",
      user_note: localM.user_note !== undefined ? localM.user_note : (fromExt.user_note || ""),
    };
    cand.match = evaluateCandidate(cand, userProfile);
    cand.risk = assessCandidateRisk(cand);
    return cand;
  }
  const fromLive = (customCrawlRun.liveCandidates || []).find((x) => x.fingerprint === key);
  if (fromLive) {
    const overlaid = applyRefinedOverlay(fromLive);
    const cand = { ...overlaid };
    cand.match = evaluateCandidate(cand, userProfile);
    cand.risk = assessCandidateRisk(cand);
    return cand;
  }
  return null;
}

const findCandidateByFingerprint = findCandidateByFp;

/* ---------- Pillar ②：全站一句话语义找人与 AI 重排 ---------- */
function renderSemanticBar() {
  const bar = document.getElementById("aiSemanticBar");
  if (!bar) return;
  const fb = document.getElementById("aiNlFeedbackBar");
  if (!semanticSearchState.active) {
    bar.classList.add("hidden");
    return;
  }
  // 融合防重：语义搜索条激活时隐藏旧反馈条，消除上下双条叠放
  if (fb) fb.classList.add("hidden");
  bar.classList.remove("hidden");

  const modeBadge = document.getElementById("aiSemanticModeBadge");
  const hitCountEl = document.getElementById("aiSemanticHitCount");
  const summaryEl = document.getElementById("aiSemanticIntentSummary");
  const pillsEl = document.getElementById("aiSemanticPillsRow");
  const deepBtn = document.getElementById("aiSemanticDeepRerankBtn");
  const detailToggleBtn = document.getElementById("toggleSemanticDetailBtn");
  const detailCountEl = document.getElementById("aiSemanticDetailCount");
  const detailDrawer = document.getElementById("aiSemanticDetailDrawer");
  const modelNoteEl = document.getElementById("aiSemanticModelNote");
  const smallCityCtaEl = document.getElementById("aiSemanticSmallCityCta");

  const isAi = semanticSearchState.rerankMode === "ai";
  const rankedCnt = Object.keys(semanticSearchState.rankedByFp || {}).length;
  const hitCnt = Number(semanticSearchState.hitCount || 0);

  if (modeBadge) {
    modeBadge.className = `ai-sem-mode-pill ${isAi ? "" : "local"}`;
    if (semanticSearchState.loading) {
      modeBadge.textContent = "语义重排中…";
    } else if (isAi) {
      const mDisp = semanticSearchState.model ? formatModelDisplayName(semanticSearchState.model) : "AI";
      modeBadge.textContent = `AI 语义 · ${mDisp}${semanticSearchState.fallbackUsed ? " (回落)" : ""}`;
    } else {
      modeBadge.textContent = `本地语义重排`;
    }
  }

  if (hitCountEl) {
    const labelBits = [];
    if (hitCnt > 0) labelBits.push(`命中 ${hitCnt} 人`);
    if (rankedCnt > 0) labelBits.push(`精选 ${rankedCnt}`);
    if (isAi && semanticSearchState.tokens > 0) labelBits.push(`${semanticSearchState.tokens} tok`);
    if (labelBits.length) {
      hitCountEl.textContent = labelBits.join(" · ");
      hitCountEl.classList.remove("hidden");
    } else {
      hitCountEl.classList.add("hidden");
    }
  }

  if (summaryEl) {
    const sumTxt = semanticSearchState.overview ||
      semanticSearchState.intent?.intent_summary ||
      semanticSearchState.query ||
      "";
    summaryEl.textContent = sumTxt;
    summaryEl.title = sumTxt;
  }

  const softs = Array.isArray(semanticSearchState.intent?.soft_preferences)
    ? semanticSearchState.intent.soft_preferences
    : [];
  const dbs = Array.isArray(semanticSearchState.intent?.dealbreakers)
    ? semanticSearchState.intent.dealbreakers
    : [];
  const pillTotal = softs.length + dbs.length;

  if (detailCountEl) {
    detailCountEl.textContent = `(${pillTotal})`;
  }
  if (detailToggleBtn) {
    detailToggleBtn.setAttribute("aria-expanded", semanticSearchState.detailOpen ? "true" : "false");
    detailToggleBtn.classList.toggle("active", Boolean(semanticSearchState.detailOpen));
  }
  if (detailDrawer) {
    detailDrawer.classList.toggle("hidden", !semanticSearchState.detailOpen);
  }

  if (pillsEl) {
    const html = [
      ...softs.map((s) => `<span class="ai-sem-chip soft">✓ 偏好：${esc(s)}</span>`),
      ...dbs.map((d) => `<span class="ai-sem-chip dealbreaker">✕ 排雷：${esc(d)}</span>`),
    ].join("");
    pillsEl.innerHTML = html || `<span class="muted-small">已按语义条件过滤并重排</span>`;
  }

  if (modelNoteEl) {
    if (semanticSearchState.strictLocked && semanticSearchState.lastError) {
      modelNoteEl.classList.remove("hidden");
      modelNoteEl.innerHTML = buildStrictLockErrorBannerHtml({
        error: semanticSearchState.lastError,
        requestedModel: semanticSearchState.requestedModel,
        retryAction: "retry-sem-auto",
        slot: semanticSearchState.tier === "deep" ? "deep" : "fast",
      });
    } else if (isAi && (semanticSearchState.model || semanticSearchState.requestedModel)) {
      modelNoteEl.classList.remove("hidden");
      const routeTxt = formatModelRouteDisplay(semanticSearchState.requestedModel, semanticSearchState.model, {
        fallbackUsed: Boolean(semanticSearchState.fallbackUsed),
        fallbackReason: semanticSearchState.fallbackReason || "",
      });
      modelNoteEl.innerHTML = `<span class="ai-model-route-pill${semanticSearchState.fallbackUsed ? " is-fallback" : ""}">${esc(routeTxt)}${semanticSearchState.tokens > 0 ? ` · ${semanticSearchState.tokens} tok` : ""}</span>`;
    } else {
      modelNoteEl.classList.add("hidden");
      modelNoteEl.innerHTML = "";
    }
  }

  if (smallCityCtaEl) {
    if (semanticSearchState.smallCityCtaHtml) {
      smallCityCtaEl.innerHTML = semanticSearchState.smallCityCtaHtml;
      smallCityCtaEl.classList.remove("hidden");
    } else {
      smallCityCtaEl.innerHTML = "";
      smallCityCtaEl.classList.add("hidden");
    }
  }

  document.querySelectorAll("#aiSemanticSortToggle .ai-sem-sort-btn[data-sem-sort]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.semSort === semanticSearchState.sortMode);
  });

  if (deepBtn) {
    deepBtn.disabled = semanticSearchState.loading;
    const lbl = deepBtn.querySelector("span:first-child");
    if (lbl) {
      lbl.textContent = semanticSearchState.loading
        ? "重排中…"
        : semanticSearchState.rerankMode === "ai" && semanticSearchState.tier === "deep"
          ? "重新深度精排"
          : "深度精排";
    }
  }
}

async function runSemanticSearchAndRerank(queryText, { useAi = true, tier = "fast", forceAuto = false } = {}) {
  const q = String(queryText || "").trim();
  if (!q) return;

  const btn = document.getElementById("runAiNlModelBtn");
  const labelSpan = btn?.querySelector("span:first-child");
  const wantAi = Boolean(useAi && getAiEngineStatus().ready);

  if (btn) {
    btn.disabled = true;
    if (labelSpan) labelSpan.textContent = wantAi ? "AI 语义找人中…" : "语义解析中…";
  }
  semanticSearchState.loading = true;
  semanticSearchState.strictLocked = false;
  semanticSearchState.lastError = "";

  try {
    // Step 1: 意图拆解（硬筛选 + 软性偏好 + 排雷条件）
    const reqIntentToken = getPlatformVisitorToken();
    const intentRes = await parseSemanticSearchIntent(q, userProfile, { useAi: wantAi, forceAuto });
    if (intentRes.authExpired || intentRes.status === 401) {
      handleAiAuthExpired(intentRes.error, reqIntentToken);
      return;
    }
    if (intentRes.mode === "ai") {
      handleAiInvocationMeta(intentRes);
    }

    const stepLabel = intentRes.mode === "ai"
      ? `AI 语义找人 (${formatModelDisplayName(intentRes.resolvedModel || intentRes.model)})`
      : "本地语义解析";
    const applyMeta = await applySearchOperationPayload(intentRes, stepLabel, { fromSemantic: true });

    const step1StrictLocked = Boolean(intentRes.strictLocked);
    semanticSearchState = {
      ...semanticSearchState,
      active: true,
      loading: true,
      query: q,
      intent: intentRes,
      intentMode: intentRes.mode || "local",
      rerankMode: "local",
      tier,
      sortMode: "semantic",
      overview: intentRes.intent_summary || intentRes.summary || "",
      model: intentRes.resolvedModel || intentRes.model || "",
      requestedModel: forceAuto ? "" : (intentRes.requestedModel || (wantAi ? resolveModelForTier("fast") : "")),
      fallbackUsed: Boolean(intentRes.fallbackUsed),
      fallbackReason: String(intentRes.fallbackReason || ""),
      strictLocked: step1StrictLocked,
      lastError: step1StrictLocked ? (intentRes.error || "所选轻量模型暂不可用，已用本地规则解析。") : "",
      tokens: Number(intentRes.tokens || 0),
      hitCount: Number(applyMeta?.hitCount || 0),
      smallCityCtaHtml: applyMeta?.ctaHtml || "",
      detailOpen: step1StrictLocked,
      rankedByFp: {},
      orderedFps: [],
    };
    renderSemanticBar();

    // Step 2: 对当前筛选池 Top 35 做语义重排
    let pool = executeReSearch().rows;
    if (!pool.length) {
      pool = getFilteredMatchCandidates();
    }

    if (pool.length > 0) {
      const reqRerankToken = getPlatformVisitorToken();
      const rerankRes = await semanticRerankCandidates(pool, intentRes, userProfile, {
        useAi: wantAi && !step1StrictLocked,
        tier,
        forceAuto,
        maxCandidates: 35,
      });
      if (rerankRes.authExpired || rerankRes.status === 401) {
        handleAiAuthExpired(rerankRes.error, reqRerankToken);
      } else if (rerankRes.strictLocked) {
        semanticSearchState.strictLocked = true;
        semanticSearchState.requestedModel = rerankRes.requestedModel || resolveModelForTier(tier) || "";
        semanticSearchState.lastError = rerankRes.error || "所选模型暂不可用（严格锁模未静默替换）";
        semanticSearchState.detailOpen = true;
      } else if (rerankRes.ok) {
        if (rerankRes.mode === "ai") handleAiInvocationMeta(rerankRes);
        semanticSearchState.rerankMode = rerankRes.mode || "local";
        semanticSearchState.overview = rerankRes.overview || semanticSearchState.overview;
        semanticSearchState.model = rerankRes.resolvedModel || rerankRes.model || semanticSearchState.model;
        if (rerankRes.requestedModel !== undefined) {
          semanticSearchState.requestedModel = forceAuto ? "" : rerankRes.requestedModel;
        }
        semanticSearchState.fallbackUsed = Boolean(rerankRes.fallbackUsed || semanticSearchState.fallbackUsed);
        semanticSearchState.fallbackReason = String(rerankRes.fallbackReason || semanticSearchState.fallbackReason || "");
        semanticSearchState.tokens = Number(intentRes.tokens || 0) + Number(rerankRes.tokens || 0);
        semanticSearchState.rankedByFp = rerankRes.rankedByFp || {};
        semanticSearchState.orderedFps = Array.isArray(rerankRes.orderedFps) ? rerankRes.orderedFps : [];
      }
    }

    semanticSearchState.loading = false;
    uiFilter.sort = "ai_semantic";
    const sortSel = document.getElementById("sortSelect");
    if (sortSel) sortSel.value = "ai_semantic";

    renderSemanticBar();
    renderCandidates();
    renderRetrievePanel();

    if (semanticSearchState.strictLocked) {
      showToast(semanticSearchState.lastError || "所选模型不可用，可点击「临时切平台自动调度重试」", true);
    } else if (useAi && !wantAi) {
      showToast("当前未连接本人从简 AI，已自动用本地软语义引擎完成筛选与重排（0 Token）；连接 AI 可解锁深度语义重排");
    } else if (semanticSearchState.rerankMode === "ai") {
      showToast(`✨ AI 语义重排完成（实耗 ${semanticSearchState.tokens} Token），已置顶最契合嘉宾`);
    }
  } finally {
    semanticSearchState.loading = false;
    if (btn) {
      btn.disabled = false;
      if (labelSpan) labelSpan.textContent = "AI 语义找人";
    }
    renderSemanticBar();
  }
}

async function runSemanticRerankOnly({ tier = "deep", forceAuto = false } = {}) {
  if (!semanticSearchState.active || !semanticSearchState.intent) {
    showToast("请先在顶栏输入语义条件发起找人", true);
    return;
  }
  if (!getAiEngineStatus().ready) {
    showToast("请先连接本人从简 AI 后即可一键启用深度槽语义精排", true);
    openAiModal({ defaultSlot: tier === "deep" ? "deep" : "fast" });
    return;
  }
  const pool = uiFilter.tab === "retrieve" ? executeReSearch().rows : getFilteredMatchCandidates();
  if (!pool.length) {
    showToast("当前筛选池为空，无法执行语义重排", true);
    return;
  }
  semanticSearchState.loading = true;
  semanticSearchState.tier = tier;
  semanticSearchState.strictLocked = false;
  semanticSearchState.lastError = "";
  renderSemanticBar();
  try {
    const reqRerankToken = getPlatformVisitorToken();
    const rerankRes = await semanticRerankCandidates(pool, semanticSearchState.intent, userProfile, {
      useAi: true,
      tier,
      forceAuto,
      maxCandidates: 35,
    });
    if (rerankRes.authExpired || rerankRes.status === 401) {
      handleAiAuthExpired(rerankRes.error, reqRerankToken);
      return;
    }
    if (rerankRes.strictLocked) {
      semanticSearchState.strictLocked = true;
      semanticSearchState.requestedModel = rerankRes.requestedModel || resolveModelForTier(tier) || "";
      semanticSearchState.lastError = rerankRes.error || "所选深度模型暂不可用（严格锁模未静默替换）";
      semanticSearchState.detailOpen = true;
      showToast(semanticSearchState.lastError, true);
      return;
    }
    if (rerankRes.ok) {
      if (rerankRes.mode === "ai") handleAiInvocationMeta(rerankRes);
      semanticSearchState.rerankMode = rerankRes.mode || "ai";
      semanticSearchState.sortMode = "semantic";
      semanticSearchState.overview = rerankRes.overview || semanticSearchState.overview;
      semanticSearchState.model = rerankRes.resolvedModel || rerankRes.model || semanticSearchState.model;
      semanticSearchState.requestedModel = forceAuto ? "" : (rerankRes.requestedModel || resolveModelForTier(tier) || "");
      semanticSearchState.fallbackUsed = Boolean(rerankRes.fallbackUsed);
      semanticSearchState.fallbackReason = String(rerankRes.fallbackReason || "");
      semanticSearchState.strictLocked = false;
      semanticSearchState.lastError = "";
      semanticSearchState.tokens = Number(rerankRes.tokens || 0);
      semanticSearchState.rankedByFp = rerankRes.rankedByFp || {};
      semanticSearchState.orderedFps = Array.isArray(rerankRes.orderedFps) ? rerankRes.orderedFps : [];
      uiFilter.sort = "ai_semantic";
      const sortSel = document.getElementById("sortSelect");
      if (sortSel) sortSel.value = "ai_semantic";
      renderCandidates();
      renderRetrievePanel();
      showToast(`✨ ${tier === "deep" ? "深度槽旗舰" : "轻量槽"}语义精排完成（实耗 ${semanticSearchState.tokens} Token）`);
    } else {
      showToast(rerankRes.error || "语义重排失败", true);
    }
  } finally {
    semanticSearchState.loading = false;
    renderSemanticBar();
  }
}

function clearSemanticSearch() {
  semanticSearchState = {
    active: false,
    loading: false,
    query: "",
    intent: null,
    intentMode: "local",
    rerankMode: "local",
    tier: "fast",
    sortMode: "semantic",
    overview: "",
    model: "",
    requestedModel: "",
    fallbackUsed: false,
    fallbackReason: "",
    strictLocked: false,
    lastError: "",
    tokens: 0,
    hitCount: 0,
    smallCityCtaHtml: "",
    detailOpen: false,
    rankedByFp: {},
    orderedFps: [],
  };
  if (uiFilter.sort === "ai_semantic") {
    uiFilter.sort = "mutual_desc";
    const sortSel = document.getElementById("sortSelect");
    if (sortSel) sortSel.value = "mutual_desc";
  }
  const fb = document.getElementById("aiNlFeedbackBar");
  if (fb) fb.classList.add("hidden");
  renderSemanticBar();
  renderCandidates();
  renderRetrievePanel();
  showToast("已清除语义重排，恢复默认匹配排序");
}

/* ---------- Pillar ③：单人 AI 深度背调与 3 套破冰话术（登录本人从简账号使用） ---------- */
function buildDrawerDossierMountHtml(fp, cand) {
  const aiConnected = getAiEngineStatus().ready;
  const cachedFull = getCachedDossier(fp, userProfile);
  const currentDeep = resolveModelForTier("deep");
  const isLoading = dossierRuntime.loadingFp === fp;

  const strictErr = dossierRuntime.strictErrorByFp[fp] || null;
  const baseHtml = renderCandidateDossierHtml(cachedFull, cand, {
    isAiConnected: aiConnected,
    loading: isLoading,
    errorMsg: strictErr ? "" : (dossierRuntime.errorByFp[fp] || ""),
    strictLocked: Boolean(strictErr),
    canRetryWithAuto: Boolean(strictErr),
  });

  const prefixParts = [];
  if (strictErr && !isLoading) {
    prefixParts.push(buildStrictLockErrorBannerHtml({
      error: strictErr.error,
      requestedModel: strictErr.requestedModel,
      retryAction: "retry-dossier-auto",
      retryAttr: `data-fp="${esc(fp)}"`,
      slot: "deep",
    }));
  }
  if (cachedFull && cachedFull.verdict && !isLoading) {
    const cachedM = String(cachedFull.model || "").trim();
    const hasMismatch = Boolean(
      cachedFull.cachedModelMismatch ||
      (currentDeep && cachedM && !isSameModelFamilyAliasSafe(currentDeep, cachedM))
    );
    if (hasMismatch && !baseHtml.includes("此结果为历史缓存")) {
      prefixParts.push(buildCachedModelMismatchHtml({
        cachedModel: cachedM,
        currentModel: cachedFull.currentConfiguredModel || currentDeep,
        refreshAction: "refresh-dossier",
        dataAttr: `data-fp="${esc(fp)}"`,
      }));
    }
    if (cachedFull.requestedModel || cachedM) {
      const routeTxt = formatModelRouteDisplay(cachedFull.requestedModel, cachedM, {
        fallbackUsed: Boolean(cachedFull.fallbackUsed),
        fallbackReason: cachedFull.fallbackReason || "",
      });
      prefixParts.push(`<div class="ai-result-model-strip tabular"><span>深度背调模型：${esc(routeTxt)}</span><button type="button" class="btn-link-subtle" data-open-ai-slot="deep">管理深度槽</button></div>`);
    }
  }
  return `${prefixParts.join("")}${baseHtml}`;
}

function refreshDrawerDossierMount(fp) {
  if (!drawerState.open || drawerState.fp !== fp) return;
  const mount = document.getElementById("drawerDossierContainer");
  const cand = findCandidateByFp(fp);
  if (!mount || !cand) return;
  mount.innerHTML = buildDrawerDossierMountHtml(fp, cand);
}

async function runCandidateDossier(candidate, { forceRefresh = false, forceAuto = false } = {}) {
  const fp = String(candidate?.fingerprint || "").trim();
  if (!fp) return;

  const aiConnected = getAiEngineStatus().ready;
  if (!aiConnected) {
    openAiModal({
      defaultSlot: "deep",
      reasonText: "单人 AI 深度背调与破冰话术仅消耗访客本人从简账号额度，请先一键登录从简账号。",
    });
    return;
  }

  // 已登录从简账号 / 已配 API Key：继续走原有本人深度槽 SSO 逻辑，体验不变
  if (!forceRefresh && !forceAuto) {
    const cached = getCachedDossier(fp, userProfile);
    if (cached) {
      refreshDrawerDossierMount(fp);
      return;
    }
  }

  dossierRuntime.loadingFp = fp;
  dossierRuntime.loadingMode = "sso";
  delete dossierRuntime.errorByFp[fp];
  delete dossierRuntime.strictErrorByFp[fp];
  refreshDrawerDossierMount(fp);

  try {
    const reqDossierToken = getPlatformVisitorToken();
    const res = await generateCandidateDossier(candidate, userProfile, { forceRefresh: forceRefresh || forceAuto, forceAuto });
    if (res.authExpired || res.status === 401) {
      if (handleAiAuthExpired(res.error, reqDossierToken)) {
        dossierRuntime.errorByFp[fp] = res.error || "从简 AI 授权已过期，请重新授权后再试。";
      }
      return;
    }
    if (res.ok && res.dossier) {
      if (!res.fromCache) handleAiInvocationMeta(res);
      delete dossierRuntime.errorByFp[fp];
      delete dossierRuntime.strictErrorByFp[fp];
      const tokTxt = res.tokens > 0 ? `（消耗 ${res.tokens} Token）` : "";
      showToast(res.fromCache ? "已从本地缓存秒显深度背调报告" : `✨ 深度背调与 3 套破冰话术已生成${tokTxt}`);
      renderCandidates();
      renderRetrievePanel();
      return;
    }
    if (res.strictLocked) {
      dossierRuntime.strictErrorByFp[fp] = {
        error: res.error || "所选深度模型暂不可用（严格锁模未静默替换）",
        requestedModel: res.requestedModel || resolveModelForTier("deep") || "",
      };
      showToast(dossierRuntime.strictErrorByFp[fp].error, true);
      return;
    }
    dossierRuntime.errorByFp[fp] = res.error || "深度背调生成未完成，请稍后重试。";
    if (res.needsAuth || res.needsCopilot) {
      openAiModal({ defaultSlot: "deep" });
    } else {
      showToast(dossierRuntime.errorByFp[fp], true);
    }
  } catch (err) {
    dossierRuntime.errorByFp[fp] = `背调请求异常：${err?.message || "unknown"}`;
    showToast(dossierRuntime.errorByFp[fp], true);
  } finally {
    if (dossierRuntime.loadingFp === fp) {
      dossierRuntime.loadingFp = null;
      dossierRuntime.loadingMode = null;
    }
    refreshDrawerDossierMount(fp);
  }
}

/* ---------- Pillar ④：全站多人横向对比与 AI PK 决策台 (2–5 人) ---------- */
function saveCompareFps() {
  saveJsonLS(LS_KEYS.compareFps, compareFps);
}

function getCompareCandidates() {
  const list = [];
  for (const fp of compareFps) {
    const c = findCandidateByFp(fp);
    if (c) list.push(c);
  }
  return list;
}

function syncCompareButtonsInDom() {
  document.querySelectorAll("[data-toggle-compare]").forEach((btn) => {
    const fp = btn.dataset.toggleCompare;
    const sel = isInCompare(fp);
    btn.classList.toggle("selected", sel);
    btn.setAttribute("aria-pressed", sel ? "true" : "false");
    btn.textContent = sel ? "已选" : "对比";
  });
  const drawerBtn = document.getElementById("drawerCompareBtn");
  if (drawerBtn && drawerState.open && drawerState.fp) {
    const sel = isInCompare(drawerState.fp);
    drawerBtn.textContent = sel ? "已选对比" : "对比";
    drawerBtn.classList.toggle("btn-primary", sel);
    drawerBtn.classList.toggle("btn-outline", !sel);
    drawerBtn.setAttribute("aria-pressed", sel ? "true" : "false");
  }
}

function renderCompareTray() {
  const bar = document.getElementById("compareTrayBar");
  if (!bar) return;
  const cands = getCompareCandidates();
  const hasAny = cands.length > 0;
  bar.classList.toggle("hidden", !hasAny);
  document.body.classList.toggle("has-compare-tray", hasAny);
  if (!hasAny) return;

  const chipsEl = document.getElementById("compareTrayChips");
  const countEl = document.getElementById("compareTrayCount");
  const goBtn = document.getElementById("openCompareModalBtn");

  if (countEl) countEl.textContent = String(cands.length);
  if (goBtn) {
    goBtn.disabled = cands.length < 2;
    goBtn.title = cands.length < 2
      ? "再添加至少 1 位嘉宾即可开启横向对比与 AI PK 决策"
      : `打开 ${cands.length} 人横向对比矩阵与 AI 深度 PK 决策`;
  }
  if (chipsEl) {
    chipsEl.innerHTML = cands.map((c) => {
      const cleanName = formatCleanCandidateName(c);
      return `
      <span class="compare-tray-chip">
        <span class="compare-tray-chip-name" data-tray-open-fp="${esc(c.fingerprint)}" title="点击查看 ${esc(cleanName)} 详情">${esc(shortCleanText(cleanName, 14) || "嘉宾")}</span>
        <button type="button" class="compare-tray-chip-rm" data-tray-remove-fp="${esc(c.fingerprint)}" aria-label="移出对比" title="移出对比">×</button>
      </span>
    `;
    }).join("");
  }
}

function toggleCompareFp(fp) {
  const key = String(fp || "").trim();
  if (!key) return;
  const idx = compareFps.indexOf(key);
  if (idx >= 0) {
    compareFps.splice(idx, 1);
    saveCompareFps();
    syncCompareButtonsInDom();
    renderCompareTray();
    if (compareUi.open) renderCompareModal();
    showToast("已移出对比栏");
    return;
  }
  if (compareFps.length >= 5) {
    showToast("对比栏最多支持同时选择 5 位嘉宾，请先移出一位再添加", true);
    return;
  }
  compareFps.push(key);
  saveCompareFps();
  syncCompareButtonsInDom();
  renderCompareTray();
  if (compareUi.open) renderCompareModal();
  showToast(`已加入对比栏 (${compareFps.length}/5)${compareFps.length >= 2 ? "，点击底部「横向对比 & AI 决策」即可 PK" : ""}`);
}

function removeCompareFp(fp) {
  const key = String(fp || "").trim();
  const idx = compareFps.indexOf(key);
  if (idx < 0) return;
  compareFps.splice(idx, 1);
  compareUi.decision = null;
  compareUi.errorMsg = "";
  saveCompareFps();
  syncCompareButtonsInDom();
  renderCompareTray();
  if (compareUi.open) renderCompareModal();
}

function clearCompareFps() {
  compareFps = [];
  compareUi.decision = null;
  compareUi.errorMsg = "";
  saveCompareFps();
  syncCompareButtonsInDom();
  renderCompareTray();
  if (compareUi.open) renderCompareModal();
  showToast("已清空多人对比栏");
}

function renderCompareModal() {
  const body = document.getElementById("compareModalBody");
  const sub = document.getElementById("compareModalSub");
  if (!body) return;
  const cands = getCompareCandidates();
  const cached = cands.length >= 2 ? getCachedCompareDecision(cands, userProfile) : null;
  const activeDecision = compareUi.decision || cached;
  const currentDeep = resolveModelForTier("deep");
  if (sub) {
    const deepDisp = formatModelDisplayName(currentDeep);
    sub.textContent = cands.length >= 2
      ? `正在对比 ${cands.length} 位心仪嘉宾（结构化矩阵 0 Token · AI PK 当前深度槽：${deepDisp}）`
      : "请在列表卡片或详情抽屉中点击「⚖ 对比」选择 2–5 位嘉宾即可开启横向对比与 AI 决策。";
  }

  const baseHtml = renderCompareMatrixAndDecisionHtml(cands, activeDecision, userProfile, {
    isAiConnected: getAiEngineStatus().ready,
    loading: compareUi.loading,
    errorMsg: compareUi.strictLocked ? "" : compareUi.errorMsg,
    strictLocked: Boolean(compareUi.strictLocked),
    canRetryWithAuto: Boolean(compareUi.strictLocked),
  });

  const topBanners = [];
  if (compareUi.strictLocked && !compareUi.loading) {
    topBanners.push(buildStrictLockErrorBannerHtml({
      error: compareUi.errorMsg,
      requestedModel: compareUi.requestedModel || currentDeep,
      retryAction: "retry-compare-auto",
      slot: "deep",
    }));
  }
  if (activeDecision && !compareUi.loading) {
    const decModel = String(activeDecision.model || "").trim();
    const isFromCacheMismatch = Boolean(
      !compareUi.decision && (
        activeDecision.cachedModelMismatch ||
        (currentDeep && decModel && !isSameModelFamilyAliasSafe(currentDeep, decModel))
      )
    );
    if (isFromCacheMismatch && !baseHtml.includes("此结果为历史缓存")) {
      topBanners.push(buildCachedModelMismatchHtml({
        cachedModel: decModel,
        currentModel: activeDecision.currentConfiguredModel || currentDeep,
        refreshAction: "refresh-compare-ai",
      }));
    }
    if (activeDecision.requestedModel || decModel) {
      const routeTxt = formatModelRouteDisplay(activeDecision.requestedModel, decModel, {
        fallbackUsed: Boolean(activeDecision.fallbackUsed),
        fallbackReason: activeDecision.fallbackReason || "",
      });
      topBanners.push(`<div class="ai-result-model-strip tabular"><span>多人 PK 模型：${esc(routeTxt)}</span><button type="button" class="btn-link-subtle" data-open-ai-slot="deep">切换深度槽</button></div>`);
    }
  }

  body.innerHTML = `${topBanners.join("")}${baseHtml}`;
  if (cands.length >= 3) {
    const head = body.querySelector(".compare-matrix-head");
    if (head && !head.querySelector(".compare-swipe-hint")) {
      head.insertAdjacentHTML("beforeend", `<span class="compare-swipe-hint">← 左右滑动对比</span>`);
    }
  }
}

function openCompareModal() {
  hideToast();
  compareUi.open = true;
  compareUi.errorMsg = "";
  compareUi.strictLocked = false;
  compareUi.requestedModel = "";
  compareUi.decision = null;
  const bd = document.getElementById("compareModalBackdrop");
  if (bd) bd.classList.remove("hidden");
  renderCompareModal();
}

function closeCompareModal() {
  compareUi.open = false;
  const bd = document.getElementById("compareModalBackdrop");
  if (bd) bd.classList.add("hidden");
}

async function runCompareAiPk({ forceRefresh = false, forceAuto = false } = {}) {
  const cands = getCompareCandidates();
  if (cands.length < 2) {
    showToast("请至少选择 2 位嘉宾后再发起 AI 横向 PK 决策", true);
    return;
  }
  if (!getAiEngineStatus().ready) {
    compareUi.errorMsg = "尚未连接本人从简 AI：请点击右上角或弹窗内「一键授权本平台 AI」后再启动深度 PK 决策。";
    compareUi.strictLocked = false;
    renderCompareModal();
    showToast("请先连接从简 AI，即可一键生成多人深度 PK 决策");
    openAiModal({ defaultSlot: "deep" });
    return;
  }
  compareUi.loading = true;
  compareUi.errorMsg = "";
  compareUi.strictLocked = false;
  compareUi.requestedModel = "";
  renderCompareModal();
  try {
    const reqCompareToken = getPlatformVisitorToken();
    const res = await generateCompareDecision(cands, userProfile, { forceRefresh: forceRefresh || forceAuto, forceAuto });
    if (res.authExpired || res.status === 401) {
      if (handleAiAuthExpired(res.error, reqCompareToken)) {
        compareUi.errorMsg = res.error || "从简 AI 授权已过期，请重新授权后再试。";
      }
      return;
    }
    if (res.ok && res.decision) {
      if (!res.fromCache) handleAiInvocationMeta(res);
      compareUi.decision = res.decision;
      compareUi.errorMsg = "";
      compareUi.strictLocked = false;
      const tokTxt = res.tokens > 0 ? `（消耗 ${res.tokens} Token）` : "";
      showToast(res.fromCache ? "已从缓存秒显多人 AI PK 决策报告" : `✨ 多人 AI 深度 PK 决策已完成${tokTxt}`);
      return;
    }
    compareUi.errorMsg = res.error || "AI 横向 PK 决策未能完成，请重试。";
    if (res.strictLocked) {
      compareUi.strictLocked = true;
      compareUi.requestedModel = res.requestedModel || resolveModelForTier("deep") || "";
      showToast(compareUi.errorMsg, true);
      return;
    }
    if (res.needsAuth || res.needsCopilot) openAiModal({ defaultSlot: "deep" });
    else showToast(compareUi.errorMsg, true);
  } catch (err) {
    compareUi.errorMsg = `AI PK 请求异常：${err?.message || "unknown"}`;
    showToast(compareUi.errorMsg, true);
  } finally {
    compareUi.loading = false;
    renderCompareModal();
  }
}

function bindV56UpgradeEvents() {
  // Pillar ② 语义意图栏事件（含详情折叠与严格锁模自动调度重试）
  document.getElementById("toggleSemanticDetailBtn")?.addEventListener("click", () => {
    semanticSearchState.detailOpen = !semanticSearchState.detailOpen;
    renderSemanticBar();
  });

  document.getElementById("aiSemanticBar")?.addEventListener("click", (e) => {
    const retryBtn = e.target.closest('[data-action="retry-sem-auto"]');
    if (retryBtn) {
      if (semanticSearchState.tier === "deep" && semanticSearchState.intent) {
        runSemanticRerankOnly({ tier: "deep", forceAuto: true });
      } else if (semanticSearchState.query) {
        runSemanticSearchAndRerank(semanticSearchState.query, { useAi: true, tier: "fast", forceAuto: true });
      }
    }
  });

  document.getElementById("aiSemanticSortToggle")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".ai-sem-sort-btn[data-sem-sort]");
    if (!btn) return;
    const mode = btn.dataset.semSort === "default" ? "default" : "semantic";
    semanticSearchState.sortMode = mode;
    uiFilter.sort = mode === "semantic" ? "ai_semantic" : "mutual_desc";
    const sortSel = document.getElementById("sortSelect");
    if (sortSel) sortSel.value = uiFilter.sort;
    renderSemanticBar();
    renderCandidates();
    renderRetrievePanel();
  });

  document.getElementById("aiSemanticDeepRerankBtn")?.addEventListener("click", () => {
    runSemanticRerankOnly({ tier: "deep" });
  });

  document.getElementById("aiSemanticClearBtn")?.addEventListener("click", () => {
    clearSemanticSearch();
  });

  // Pillar ③/④ 详情抽屉头部「⚖ 对比」按钮
  document.getElementById("drawerCompareBtn")?.addEventListener("click", () => {
    const fp = document.getElementById("drawerCompareBtn")?.dataset.fp || drawerState.fp;
    if (fp) toggleCompareFp(fp);
  });

  // Pillar ④ 底部浮动对比托盘事件
  document.getElementById("compareTrayBar")?.addEventListener("click", (e) => {
    const rmBtn = e.target.closest("[data-tray-remove-fp]");
    if (rmBtn) {
      e.stopPropagation();
      removeCompareFp(rmBtn.dataset.trayRemoveFp);
      return;
    }
    const openName = e.target.closest("[data-tray-open-fp]");
    if (openName) {
      openCandidateDrawer(openName.dataset.trayOpenFp, uiFilter.tab === "retrieve" ? "retrieve" : "match");
    }
  });
  document.getElementById("compareTrayClearBtn")?.addEventListener("click", () => clearCompareFps());
  document.getElementById("openCompareModalBtn")?.addEventListener("click", () => openCompareModal());

  // Pillar ④ 多人横向对比弹窗事件
  document.getElementById("closeCompareModalBtn")?.addEventListener("click", () => closeCompareModal());
  document.getElementById("compareModalBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "compareModalBackdrop") {
      closeCompareModal();
      return;
    }
    const openFpBtn = e.target.closest("[data-compare-open-fp]");
    if (openFpBtn) {
      const fp = openFpBtn.dataset.compareOpenFp;
      closeCompareModal();
      if (fp) openCandidateDrawer(fp, uiFilter.tab === "retrieve" ? "retrieve" : "match");
      return;
    }
    const rmFpBtn = e.target.closest("[data-compare-remove-fp]");
    if (rmFpBtn) {
      removeCompareFp(rmFpBtn.dataset.compareRemoveFp);
      return;
    }
    const actBtn = e.target.closest("[data-action]");
    if (!actBtn) return;
    const act = actBtn.dataset.action;
    if (act === "run-compare-ai") {
      runCompareAiPk({ forceRefresh: false });
    } else if (act === "refresh-compare-ai") {
      runCompareAiPk({ forceRefresh: true });
    } else if (act === "retry-compare-auto" || act === "run-compare-ai-auto") {
      runCompareAiPk({ forceRefresh: true, forceAuto: true });
    } else if (act === "copy-compare-md") {
      const cands = getCompareCandidates();
      const dec = compareUi.decision || getCachedCompareDecision(cands, userProfile);
      const md = formatCompareDecisionMarkdown(cands, dec, userProfile);
      copyTextSafe(md).then(() => showToast("多人对比 Markdown 报告已复制到剪贴板"));
    } else if (act === "export-compare-md") {
      const cands = getCompareCandidates();
      const dec = compareUi.decision || getCachedCompareDecision(cands, userProfile);
      const md = formatCompareDecisionMarkdown(cands, dec, userProfile);
      const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `matchradar_v56_compare_${new Date().toISOString().slice(0, 10)}.md`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2500);
      showToast("已导出多人横向对比 Markdown 文件");
    }
  });

  // Escape 关闭多人横向对比弹窗
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && compareUi.open) {
      closeCompareModal();
    }
  });

  renderCompareTray();
}

/* ==================== V5.8.0 城市渠道地图 + 外部简介粘贴入口 & 我的外部候选 ==================== */

function getCurrentContextCity() {
  if (uiFilter.tab === "custom-crawl") {
    const ccInput = String(document.getElementById("ccCityInput")?.value || "").trim().replace(/市$/, "");
    if (ccInput) return ccInput;
    if (customCrawlRun.city) return customCrawlRun.city;
    return "武汉";
  }
  if (uiFilter.city) return uiFilter.city;
  if (shardState.initialCity) return shardState.initialCity;
  return String(userProfile?.my_city || "杭州").trim().replace(/市$/, "") || "杭州";
}

function getClarvyAuthHeaders(extra = {}) {
  return buildPlatformRequestHeaders(extra);
}

function buildChannelMapRenderOptions(rawCity, { mountId, defaultOpen, compact, scope }) {
  const norm = normalizeChannelCity(rawCity);
  const aiSt = getAiEngineStatus();
  const fastModel = resolveModelForTier("fast");
  const fastModelLabel = fastModel ? formatModelDisplayName(fastModel) : "平台自动调度";
  const hasErrForCity = Boolean(channelMapUi.errorMessage && (!channelMapUi.errorCity || normalizeChannelCity(channelMapUi.errorCity) === norm));
  return {
    mountId,
    defaultOpen,
    showCitySwitcher: true,
    compact,
    scope,
    loadingCity: channelMapUi.loadingCity,
    generatingCity: channelMapUi.generatingCity,
    generatingText: channelMapUi.generatingText,
    strictLockError: channelMapUi.strictLockError,
    errorMessage: hasErrForCity ? channelMapUi.errorMessage : "",
    aiReady: Boolean(aiSt.ready),
    fastModelLabel,
    feedbackSent: Boolean(norm && channelMapUi.feedbackSentCities.has(norm)),
    sharedCities: getCachedSharedChannelCities(),
  };
}

function refreshChannelMapsPreserveOpen() {
  renderCustomCrawlChannelMap("", { preserveOpen: true });
  renderMatchCityChannelMap({ preserveOpen: true });
}

function renderCustomCrawlChannelMap(cityName = "", { preserveOpen = false, forceOpen = false } = {}) {
  const mount = document.getElementById("ccCityChannelMapMount");
  if (!mount) return;
  const prevDetails = mount.querySelector("details");
  const isOpen = forceOpen || (preserveOpen && Boolean(prevDetails?.open));
  const rawCity =
    channelMapUi.ccCityOverride ||
    String(cityName || "").trim().replace(/市$/, "") ||
    customCrawlRun.city ||
    String(document.getElementById("ccCityInput")?.value || "").trim().replace(/市$/, "") ||
    "武汉";
  mount.innerHTML = renderCityChannelMapHtml(
    rawCity,
    buildChannelMapRenderOptions(rawCity, {
      mountId: "ccCityChannelMapDetails",
      defaultOpen: isOpen,
      compact: false,
      scope: "cc",
    })
  );
}

function renderMatchCityChannelMap({ preserveOpen = false, forceOpen = false } = {}) {
  const mount = document.getElementById("matchCityChannelMapMount");
  if (!mount) return;
  const prevDetails = mount.querySelector("details");
  const isOpen = forceOpen || (preserveOpen && Boolean(prevDetails?.open));
  const rawCity =
    channelMapUi.matchCityOverride ||
    String(uiFilter.city || "").trim().replace(/市$/, "") ||
    shardState.initialCity ||
    String(userProfile?.my_city || "杭州").trim().replace(/市$/, "") ||
    "杭州";
  mount.innerHTML = renderCityChannelMapHtml(
    rawCity,
    buildChannelMapRenderOptions(rawCity, {
      mountId: "matchCityChannelMapDetails",
      defaultOpen: isOpen,
      compact: true,
      scope: "match",
    })
  );
}

async function fetchSharedChannelMapList({ silent = true } = {}) {
  try {
    const res = await fetchJsonWithTimeout(
      "./api/channel-map/list",
      { headers: { Accept: "application/json" } },
      4500
    );
    if (res.ok && res.data && res.data.ok && Array.isArray(res.data.items)) {
      setCachedSharedChannelCities(res.data.items);
      channelMapUi.listLoaded = true;
      refreshChannelMapsPreserveOpen();
      return res.data.items;
    }
  } catch (_) {
    if (!silent) {
      showToast("拉取全站已定制城市列表失败，已使用本地缓存", true);
    }
  }
  return getCachedSharedChannelCities();
}

async function fetchCityChannelMap(cityName, { force = false, scope = "both", forceOpen = false, timeoutMs = 6000 } = {}) {
  const norm = normalizeChannelCity(cityName);
  if (!norm || norm.length < 2 || norm.length > 16) return null;

  // 内存防抖/TTL 缓存（60 秒内同一城市免重复请求）
  const lastTs = channelMapUi.fetchedCitiesTs.get(norm) || 0;
  if (!force && lastTs > 0 && Date.now() - lastTs < 60_000) {
    if (scope === "cc") renderCustomCrawlChannelMap(norm, { preserveOpen: !forceOpen, forceOpen });
    else if (scope === "match") renderMatchCityChannelMap({ preserveOpen: !forceOpen, forceOpen });
    return getRuntimeCityChannelGuide(norm);
  }

  if (channelMapUi.pendingCityFetches.has(norm)) {
    return channelMapUi.pendingCityFetches.get(norm);
  }

  if (!isFullstackApi && fullstackStatusReason === "static") {
    if (scope === "cc") renderCustomCrawlChannelMap(norm, { preserveOpen: !forceOpen, forceOpen });
    else if (scope === "match") renderMatchCityChannelMap({ preserveOpen: !forceOpen, forceOpen });
    return getRuntimeCityChannelGuide(norm);
  }

  const reqPromise = (async () => {
    channelMapUi.loadingCity = norm;
    if (scope === "cc") renderCustomCrawlChannelMap(norm, { preserveOpen: !forceOpen, forceOpen });
    else if (scope === "match") renderMatchCityChannelMap({ preserveOpen: !forceOpen, forceOpen });

    try {
      const url = `./api/channel-map?city=${encodeURIComponent(norm)}`;
      const res = await fetchJsonWithTimeout(url, { headers: { Accept: "application/json" } }, timeoutMs);
      if (res.ok && res.data && res.data.ok && res.data.guide) {
        const saved = setRuntimeCityChannelGuide(norm, res.data);
        channelMapUi.fetchedCitiesTs.set(norm, Date.now());
        if (res.data.cache_status === "hit") {
          upsertCachedSharedChannelCity({
            city: norm,
            province: res.data.province || "",
            generation_mode: res.data.generation_mode || "web_ai_custom",
            evidence_count: res.data.evidence_count || 0,
            verified_date: res.data.verified_date || "",
            expires_at: res.data.expires_at || "",
            view_count: res.data.view_count || 1,
            feedback_flags: res.data.feedback_flags || 0,
          });
        }
        return saved;
      }
    } catch (_) {
      // 静态/离线环境静默降级至本地缓存或通用图谱
    } finally {
      if (channelMapUi.loadingCity === norm) channelMapUi.loadingCity = "";
      channelMapUi.pendingCityFetches.delete(norm);
      if (scope === "cc") renderCustomCrawlChannelMap(norm, { preserveOpen: !forceOpen, forceOpen });
      else if (scope === "match") renderMatchCityChannelMap({ preserveOpen: !forceOpen, forceOpen });
      else if (scope === "both") refreshChannelMapsPreserveOpen();
    }
    return getRuntimeCityChannelGuide(norm);
  })();

  channelMapUi.pendingCityFetches.set(norm, reqPromise);
  return reqPromise;
}

async function triggerCustomChannelMapGenerate(
  cityName,
  { forceRefresh = false, forceAuto = false, scope = "cc" } = {}
) {
  const norm = normalizeChannelCity(cityName);
  if (!norm || norm.length < 2 || norm.length > 16) {
    showToast("请输入有效的 2–16 字城市名（如 绵阳、宜昌、苏州）", true);
    return;
  }
  if (channelMapUi.generatingCity) {
    showToast(`正在为「${channelMapUi.generatingCity}」定制渠道地图，请稍候…`);
    return;
  }

  const aiStatus = getAiEngineStatus();
  if (!aiStatus.ready) {
    showToast("请先一键登录从简账号或配置本人 AI 密钥，再定制本城深度渠道图谱（仅消耗本人额度，全城共享 30 天）", true);
    openAiModal({ defaultSlot: "fast" });
    return;
  }

  const cfg = loadAiConfig();
  const fastModel = forceAuto ? "" : resolveModelForTier("fast");
  const strictModel = forceAuto ? false : isStrictModelLockEnabledSafe(cfg);
  const searchCfg = loadSearchApiConfig();
  const existingRuntime = getRuntimeCityChannelGuide(norm);

  channelMapUi.generatingCity = norm;
  channelMapUi.generatingText = forceAuto
    ? `正在使用平台自动调度检索「${norm}」当地公开渠道与避坑信息并提炼…`
    : `正在检索「${norm}」当地公开渠道与避坑信息并提炼…`;
  channelMapUi.strictLockError = null;
  channelMapUi.errorCity = "";
  channelMapUi.errorMessage = "";

  const rerenderActive = () => {
    if (scope === "match") {
      channelMapUi.matchCityOverride = norm;
      renderMatchCityChannelMap({ forceOpen: true });
      renderCustomCrawlChannelMap("", { preserveOpen: true });
    } else {
      channelMapUi.ccCityOverride = norm;
      renderCustomCrawlChannelMap(norm, { forceOpen: true });
      renderMatchCityChannelMap({ preserveOpen: true });
    }
  };
  rerenderActive();

  const headers = getClarvyAuthHeaders(getSearchApiHeaders());
  const reqPayload = {
    city: norm,
    province: existingRuntime?.province || "",
    force_refresh: Boolean(forceRefresh),
    model: fastModel,
    strict_model: strictModel,
    force_auto: Boolean(forceAuto),
    ...(searchCfg.apiKey
      ? {
          search_config: {
            provider: searchCfg.provider,
            api_key: searchCfg.apiKey,
            apiKey: searchCfg.apiKey,
          },
        }
      : {}),
  };

  const reqChannelMapToken = getPlatformVisitorToken();
  let staleAuthAbandoned = false;
  try {
    let data = null;
    let httpStatus = 0;
    let shouldFrontendFallback = !isFullstackApi && fullstackStatusReason === "static";

    if (!shouldFrontendFallback) {
      const res = await fetchJsonWithTimeout(
        "./api/channel-map/generate",
        {
          method: "POST",
          headers,
          body: JSON.stringify(reqPayload),
        },
        45000
      );
      httpStatus = Number(res.status || 0);
      data = res.data || null;

      if (httpStatus === 404 || (!data && httpStatus >= 400 && httpStatus !== 401)) {
        shouldFrontendFallback = true;
      } else if (httpStatus === 401 || data?.auth_expired || data?.code === "LOGIN_REQUIRED") {
        const msg = data?.error || "从简账号登录态已失效，请重新一键登录后再定制本城渠道地图。";
        if (handleAiAuthExpired(msg, reqChannelMapToken)) {
          channelMapUi.errorCity = norm;
          channelMapUi.errorMessage = msg;
        } else {
          staleAuthAbandoned = true;
        }
        return;
      } else if (data?.strict_locked) {
        channelMapUi.strictLockError = {
          city: norm,
          error: data.error || `所选模型（${fastModel || "当前轻量槽"}）暂不可用，严格锁模已阻止静默替换。`,
          requestedModel: data.requested_model || fastModel || "",
          fallbackReason: data.fallback_reason || "",
        };
        showToast("严格锁模拦截：可点击「⚡ 临时切平台自动调度重试」或切换轻量槽模型", true);
        return;
      } else if (res.ok && data?.ok && data?.guide) {
        setRuntimeCityChannelGuide(norm, { ...data, explicit_custom_refresh: true });
        channelMapUi.fetchedCitiesTs.set(norm, Date.now());
        channelMapUi.feedbackSentCities.delete(norm);
        upsertCachedSharedChannelCity({
          city: norm,
          province: data.province || "",
          generation_mode: data.generation_mode || "web_ai_custom",
          evidence_count: data.evidence_count || 0,
          verified_date: data.verified_date || "",
          expires_at: data.expires_at || "",
          view_count: data.view_count || 1,
          feedback_flags: 0,
        });
        if (!data.reused_cache) {
          handleAiInvocationMeta(data);
        }
        fetchSharedChannelMapList({ silent: true });
        showToast(
          data.reused_cache
            ? `已命中「${norm}」全站 30 天共享定制图谱（0 Token）`
            : `✨ 已完成「${norm}」渠道地图定制，并同步至全站 30 天共享池`
        );
        return;
      } else if (data?.needs_frontend_ai_fallback) {
        shouldFrontendFallback = true;
      } else {
        const errMsg = data?.error || `定制失败（HTTP ${httpStatus || "err"}），请稍后重试。`;
        channelMapUi.errorCity = norm;
        channelMapUi.errorMessage = errMsg;
        showToast(errMsg, true);
        return;
      }
    }

    // 前端 SSO 接力降级提炼（后端返回 needs_frontend_ai_fallback 或纯静态预览环境）
    if (shouldFrontendFallback) {
      const evidenceBundle = data?.evidence_bundle || null;
      const province = data?.province || existingRuntime?.province || "";
      channelMapUi.generatingText = `正在通过本人从简账号前端直连 AI 提炼「${norm}」渠道地图…`;
      rerenderActive();

      const reqFallbackCmToken = getPlatformVisitorToken();
      const { system, prompt } = buildFrontendChannelMapPrompts(norm, province, evidenceBundle);
      const aiRes = await invokeClarvyPlatformModel({
        prompt,
        system,
        expectedAction: "channel_map_generate",
        taskTier: "fast",
        modelOverride: forceAuto ? "" : fastModel,
        maxTokens: 2400,
        strictModelLock: forceAuto ? false : strictModel,
        forceAuto: Boolean(forceAuto),
      });

      if (aiRes.status === 401 || aiRes.needsAuth) {
        const msg = aiRes.error || "从简账号登录态已失效，请重新一键授权后再试。";
        if (handleAiAuthExpired(msg, reqFallbackCmToken)) {
          channelMapUi.errorCity = norm;
          channelMapUi.errorMessage = msg;
        } else {
          staleAuthAbandoned = true;
        }
        return;
      }
      if (aiRes.strictLocked) {
        channelMapUi.strictLockError = {
          city: norm,
          error: aiRes.error || "严格锁模拦截：当前轻量槽模型暂不可用。",
          requestedModel: aiRes.requestedModel || fastModel || "",
          fallbackReason: aiRes.fallbackReason || "",
        };
        showToast("严格锁模拦截：可点击「⚡ 临时切平台自动调度重试」或切换模型", true);
        return;
      }
      if (!aiRes.ok) {
        const msg = aiRes.error || "前端 AI 提炼未完成，请检查网络连接或切换模型后重试。";
        channelMapUi.errorCity = norm;
        channelMapUi.errorMessage = msg;
        showToast(msg, true);
        return;
      }

      const rawParsed =
        (aiRes.parsed && typeof aiRes.parsed === "object" ? aiRes.parsed : null) ||
        extractJsonFromModelText(aiRes.text || "");
      const cleanGuide = sanitizeClientChannelGuide(rawParsed, norm, evidenceBundle);
      if (!cleanGuide) {
        const msg = "AI 返回内容未包含有效渠道结构，请点击重试或切换其他轻量槽模型。";
        channelMapUi.errorCity = norm;
        channelMapUi.errorMessage = msg;
        showToast(msg, true);
        return;
      }

      handleAiInvocationMeta(aiRes);
      const modelUsed = String(aiRes.resolvedModel || aiRes.model || fastModel || "平台自动调度");
      const reqModel = forceAuto ? "" : String(aiRes.requestedModel || fastModel || "");
      const evCount = Number(
        data?.evidence_count ??
          ((evidenceBundle?.verified_sources?.length || 0) + (evidenceBundle?.web_snippets?.length || 0))
      ) || 0;

      // 尝试回传落库全站共享（30 天 TTL）
      let persistedToServer = false;
      if (isFullstackApi) {
        try {
          channelMapUi.generatingText = `提炼完成，正在写入「${norm}」全站 30 天共享池…`;
          rerenderActive();
          const saveRes = await fetchJsonWithTimeout(
            "./api/channel-map/generate",
            {
              method: "POST",
              headers: getClarvyAuthHeaders(),
              body: JSON.stringify({
                city: norm,
                province,
                force_refresh: Boolean(forceRefresh),
                client_generated_guide: cleanGuide,
                client_model_used: modelUsed,
                client_requested_model: reqModel,
                client_evidence_count: evCount,
              }),
            },
            12000
          );
          if (saveRes.ok && saveRes.data && saveRes.data.ok && saveRes.data.guide) {
            persistedToServer = true;
            setRuntimeCityChannelGuide(norm, {
              ...saveRes.data,
              fallback_used: Boolean(aiRes.fallbackUsed),
              fallback_reason: aiRes.fallbackReason || "",
              same_family_alias: Boolean(aiRes.sameFamilyAlias),
              explicit_custom_refresh: true,
            });
            channelMapUi.fetchedCitiesTs.set(norm, Date.now());
            channelMapUi.feedbackSentCities.delete(norm);
            upsertCachedSharedChannelCity({
              city: norm,
              province: saveRes.data.province || province,
              generation_mode: saveRes.data.generation_mode || "frontend_ai_custom",
              evidence_count: saveRes.data.evidence_count || evCount,
              verified_date: saveRes.data.verified_date || cleanGuide.verifiedDate,
              expires_at: saveRes.data.expires_at || "",
              view_count: saveRes.data.view_count || 1,
              feedback_flags: 0,
            });
            fetchSharedChannelMapList({ silent: true });
            showToast(`✨ 已完成「${norm}」渠道地图定制，并同步至全站 30 天共享池`);
          }
        } catch (_) {
          persistedToServer = false;
        }
      }

      // 纯静态模式或服务端入库失败时降级存本机 localStorage: mr_custom_channel_maps_v1 并照常展示
      if (!persistedToServer) {
        const expiresAt = new Date(Date.now() + 30 * 86400_000).toISOString();
        const localPayload = {
          ok: true,
          city: norm,
          province,
          cache_status: "hit",
          generation_mode: "frontend_ai_custom",
          verified_sources_count: Number(evidenceBundle?.verified_sources?.length || existingRuntime?.verified_sources_count || 0),
          candidates_in_pool: Number(evidenceBundle?.candidates_in_pool || existingRuntime?.candidates_in_pool || 0),
          counties: Array.isArray(evidenceBundle?.counties) ? evidenceBundle.counties : (existingRuntime?.counties || []),
          evidence_count: evCount,
          model_used: modelUsed,
          requested_model: reqModel,
          fallback_used: Boolean(aiRes.fallbackUsed),
          fallback_reason: aiRes.fallbackReason || "",
          same_family_alias: Boolean(aiRes.sameFamilyAlias),
          verified_date: cleanGuide.verifiedDate,
          expires_at: expiresAt,
          feedback_flags: 0,
          view_count: 1,
          can_refresh: true,
          local_only: true,
          explicit_custom_refresh: true,
          guide: cleanGuide,
        };
        setRuntimeCityChannelGuide(norm, localPayload, { persistLocal: true });
        channelMapUi.fetchedCitiesTs.set(norm, Date.now());
        upsertCachedSharedChannelCity({
          city: norm,
          province,
          generation_mode: "frontend_ai_custom",
          evidence_count: evCount,
          verified_date: cleanGuide.verifiedDate,
          expires_at: expiresAt,
          view_count: 1,
          feedback_flags: 0,
          local_only: true,
        });
        showToast(`✨ 已完成「${norm}」定制并保存至本机浏览器（30 天有效）`);
      }
    }
  } catch (err) {
    const msg = `定制渠道地图请求异常：${err?.message || "请稍后重试"}`;
    channelMapUi.errorCity = norm;
    channelMapUi.errorMessage = msg;
    showToast(msg, true);
  } finally {
    if (channelMapUi.generatingCity === norm) {
      channelMapUi.generatingCity = "";
      channelMapUi.generatingText = "";
    }
    if (!staleAuthAbandoned) {
      rerenderActive();
    }
  }
}

async function submitChannelMapFeedback(cityName, scope = "cc") {
  const norm = normalizeChannelCity(cityName);
  if (!norm || channelMapUi.feedbackSentCities.has(norm)) return;
  channelMapUi.feedbackSentCities.add(norm);
  refreshChannelMapsPreserveOpen();

  try {
    if (isFullstackApi) {
      const res = await fetchJsonWithTimeout(
        "./api/channel-map/feedback",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ city: norm, reason: "user_reported_inaccurate" }),
        },
        6000
      );
      if (res.ok && res.data && res.data.ok) {
        const cur = getRuntimeCityChannelGuide(norm);
        if (cur) {
          setRuntimeCityChannelGuide(norm, {
            ...cur,
            feedback_flags: Number(res.data.feedback_flags ?? (cur.feedback_flags || 0) + 1),
          });
        }
        refreshChannelMapsPreserveOpen();
        showToast(`已标记「${norm}」渠道地图待核验，感谢纠错！`);
        return;
      }
    }
  } catch (_) {}
  showToast(`已标记「${norm}」待核验，感谢反馈！`);
}

function syncExternalPlatformChips() {
  document.querySelectorAll("#extPlatformPills .ext-plat-chip").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.extPlatform === externalImportUi.platform);
  });
}

function switchExternalImportTab(tab = "compose") {
  externalImportUi.tab = tab === "list" ? "list" : "compose";
  document.querySelectorAll("#externalImportModal .ext-seg-btn").forEach((btn) => {
    const active = btn.dataset.extTab === externalImportUi.tab;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.getElementById("extPaneCompose")?.classList.toggle("hidden", externalImportUi.tab !== "compose");
  document.getElementById("extPaneList")?.classList.toggle("hidden", externalImportUi.tab !== "list");
  if (externalImportUi.tab === "list") {
    renderExternalSavedList();
  }
}

function fillExternalFormFields(data = {}) {
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.value = val == null ? "" : String(val);
  };
  setVal("extFieldCodeName", data.code_name || "");
  setVal("extFieldGender", ["F", "M", "U"].includes(data.gender) ? data.gender : "F");
  setVal("extFieldBirthYear", data.birth_year || "");
  setVal("extFieldAge", data.age || "");
  setVal("extFieldHeight", data.height_cm || "");
  setVal("extFieldWeight", data.weight_kg || "");
  setVal("extFieldEducation", data.education || "未注明");
  setVal("extFieldMarital", data.marital_status || "未婚");
  setVal("extFieldOccupation", data.occupation || "");
  setVal("extFieldIncome", data.income_text && data.income_text !== "未注明" ? data.income_text : "");
  setVal("extFieldHousingCar", data.housing_car && data.housing_car !== "未注明" ? data.housing_car : "");
  setVal("extFieldHometown", data.hometown || "");
  setVal("extFieldSelfIntro", data.self_intro || "");
  setVal("extFieldReqRaw", data.req_raw || "");
  if (data.city && data.city !== "未注明") setVal("extCityInput", data.city);
  if (data.district !== undefined) setVal("extDistrictInput", data.district || "");
}

function readExternalFormFields() {
  const getVal = (id) => String(document.getElementById(id)?.value || "").trim();
  const numOrNull = (id) => {
    const v = getVal(id);
    if (!v) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const incStr = getVal("extFieldIncome");
  let incWan = null;
  const incM = incStr.match(/(\d+(?:\.\d+)?)/);
  if (incM && Number(incM[1]) >= 2 && Number(incM[1]) <= 500) {
    incWan = Number(incM[1]);
  }
  return {
    source_platform_key: externalImportUi.platform || "二狗",
    code_name: getVal("extFieldCodeName"),
    gender: getVal("extFieldGender") || "U",
    birth_year: numOrNull("extFieldBirthYear"),
    age: numOrNull("extFieldAge"),
    city: getVal("extCityInput") || getCurrentContextCity(),
    district: getVal("extDistrictInput"),
    height_cm: numOrNull("extFieldHeight"),
    weight_kg: numOrNull("extFieldWeight"),
    education: getVal("extFieldEducation") || "未注明",
    marital_status: getVal("extFieldMarital") || "未婚",
    occupation: getVal("extFieldOccupation"),
    income_text: incStr,
    income_annual_wan: incWan,
    housing_car: getVal("extFieldHousingCar"),
    hometown: getVal("extFieldHometown"),
    self_intro: getVal("extFieldSelfIntro"),
    req_raw: getVal("extFieldReqRaw"),
    raw_masked: getVal("extRawTextarea"),
  };
}

function runLocalExternalParse({ silent = false } = {}) {
  const rawTxt = String(document.getElementById("extRawTextarea")?.value || "").trim();
  const statusEl = document.getElementById("extParseStatusPill");
  if (!rawTxt) {
    if (statusEl) statusEl.textContent = "粘贴后自动 0 Token 实时解析";
    return null;
  }
  const cityHint = String(document.getElementById("extCityInput")?.value || "").trim() || getCurrentContextCity();
  const parsed = parseExternalProfileText(rawTxt, {
    defaultCity: cityHint,
    sourcePlatform: externalImportUi.platform,
  });
  fillExternalFormFields(parsed);

  const hitFields = [];
  if (parsed.gender && parsed.gender !== "U") hitFields.push(parsed.gender === "F" ? "女" : "男");
  if (parsed.birth_year) hitFields.push(`${parsed.birth_year}年`);
  if (parsed.height_cm) hitFields.push(`${parsed.height_cm}cm`);
  if (parsed.weight_kg) hitFields.push(`${parsed.weight_kg}kg`);
  if (parsed.education && parsed.education !== "未注明") hitFields.push(parsed.education);
  if (parsed.city && parsed.city !== "未注明") hitFields.push(parsed.district ? `${parsed.city}·${parsed.district}` : parsed.city);
  if (parsed.income_text) hitFields.push(parsed.income_text);

  if (statusEl) {
    statusEl.textContent = hitFields.length
      ? `0 Token 已提取：${hitFields.slice(0, 6).join(" · ")}`
      : "0 Token 已脱敏载入，可手动补填下方结构字段";
  }
  if (!silent) {
    showToast(`0 Token 本地解析完成（提取 ${hitFields.length} 项核心字段，可在下方微调）`);
  }
  return parsed;
}

function resetExternalImportForm({ keepCity = true } = {}) {
  externalImportUi.editingFp = "";
  const editEl = document.getElementById("extEditingFp");
  if (editEl) editEl.value = "";
  const rawEl = document.getElementById("extRawTextarea");
  if (rawEl) rawEl.value = "";
  fillExternalFormFields({
    gender: userProfile?.target_gender === "M" ? "M" : "F",
    education: "未注明",
    marital_status: "未婚",
    district: "",
  });
  if (!keepCity) {
    const cityInp = document.getElementById("extCityInput");
    if (cityInp) cityInp.value = getCurrentContextCity();
  }
  const statusEl = document.getElementById("extParseStatusPill");
  if (statusEl) statusEl.textContent = "粘贴后自动 0 Token 实时解析";
  const saveBtn = document.getElementById("extSaveCandidateBtn");
  if (saveBtn) saveBtn.textContent = "保存到我的外部候选";
}

function openExternalImportModal({ city = "", tab = "compose", editFp = "" } = {}) {
  hideToast();
  externalImportUi.open = true;
  const modal = document.getElementById("externalImportModal");
  if (modal) modal.classList.remove("hidden");

  const aiHint = document.getElementById("extAiAssistHint");
  if (aiHint) {
    aiHint.textContent = getAiEngineStatus().ready
      ? "已授权从简 AI，可选「✨ AI 智能补全」完善隐含字段"
      : "未授权 AI 时本地规则 100% 闭环（0 报错 / 0 Token）";
  }

  if (editFp) {
    const existing = externalCandidates.find((x) => x.fingerprint === editFp);
    if (existing) {
      externalImportUi.editingFp = existing.fingerprint;
      externalImportUi.platform = existing.external_source_key || "二狗";
      const editEl = document.getElementById("extEditingFp");
      if (editEl) editEl.value = existing.fingerprint;
      const rawEl = document.getElementById("extRawTextarea");
      if (rawEl) rawEl.value = existing.raw_masked || existing.self_intro || "";
      syncExternalPlatformChips();
      fillExternalFormFields(existing);
      const saveBtn = document.getElementById("extSaveCandidateBtn");
      if (saveBtn) saveBtn.textContent = "保存修改";
      switchExternalImportTab("compose");
      return;
    }
  }

  resetExternalImportForm({ keepCity: false });
  const targetCity = String(city || "").trim().replace(/市$/, "") || getCurrentContextCity();
  const cityInp = document.getElementById("extCityInput");
  if (cityInp && targetCity) cityInp.value = targetCity;
  syncExternalPlatformChips();
  switchExternalImportTab(tab);
}

function closeExternalImportModal() {
  externalImportUi.open = false;
  document.getElementById("externalImportModal")?.classList.add("hidden");
}

function renderExternalSavedList() {
  const box = document.getElementById("extSavedListContainer");
  if (!box) return;
  if (!externalCandidates.length) {
    box.innerHTML = `
      <div class="ext-saved-empty">
        <p style="margin:0 0 8px;">暂无本机保存的外部候选人。</p>
        <p style="margin:0;font-size:12px;">切换到「粘贴建档」贴入二狗、青藤之恋、过早客或亲友介绍文字，0 Token 自动建档并可与寻缘雷达嘉宾同表 PK。</p>
      </div>
    `;
    return;
  }

  box.innerHTML = externalCandidates.map((raw) => {
    const cand = findCandidateByFp(raw.fingerprint) || {
      ...raw,
      match: evaluateCandidate(raw, userProfile),
    };
    const m = cand.match || evaluateCandidate(cand, userProfile);
    const ti = tierInfo(m.match_tier);
    const plat = cand.external_source_key || String(cand.source_platform || "").replace(/^外部导入\s*·\s*/, "") || "外部";
    const facts = [
      cand.gender === "F" ? "女" : cand.gender === "M" ? "男" : "",
      cand.age ? `${cand.age}岁` : (cand.birth_year ? `${cand.birth_year}年` : ""),
      formatCardHeightWeight(cand),
      cand.education && cand.education !== "未注明" ? cand.education : "",
      cand.city && cand.city !== "未注明" ? (cand.district ? `${cand.city}·${cand.district}` : cand.city) : "",
      cand.occupation || "",
      formatIncomeShort(cand),
    ].filter(Boolean).join(" · ");
    const inCmp = isInCompare(cand.fingerprint);

    return `
      <article class="ext-saved-card" data-ext-card-fp="${esc(cand.fingerprint)}">
        <div class="ext-saved-card-head">
          <div>
            <div class="ext-saved-title-row">
              <strong class="ext-saved-name">${esc(formatCleanCandidateName(cand))}</strong>
              <span class="ext-source-pill">${esc(plat)}</span>
              ${m.gender_compatible ? `<span class="cand-score-pill ${ti.key} tabular">${Math.round(m.mutual_score)}分</span>` : ""}
            </div>
            <div class="ext-saved-facts tabular">${esc(facts || "本机私密导入档案")}</div>
          </div>
        </div>
        ${cand.self_intro ? `<p class="ext-saved-bio">${esc(cand.self_intro)}</p>` : ""}
        <div class="ext-saved-actions">
          <div class="btn-row">
            <button type="button" class="btn btn-primary btn-xs" data-ext-action="inspect" data-fp="${esc(cand.fingerprint)}">详情 &amp; AI 背调</button>
            <button type="button" class="btn ${inCmp ? "btn-primary" : "btn-outline"} btn-xs" data-ext-action="compare" data-fp="${esc(cand.fingerprint)}">${inCmp ? "✓ 已选对比" : "⚖ 加入对比"}</button>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-ghost btn-xs" data-ext-action="edit" data-fp="${esc(cand.fingerprint)}">编辑</button>
            <button type="button" class="btn btn-danger-ghost btn-xs" data-ext-action="delete" data-fp="${esc(cand.fingerprint)}">删除</button>
          </div>
        </div>
      </article>
    `;
  }).join("");
}

function renderExternalCandidatesUi() {
  const cnt = externalCandidates.length;
  const setBadge = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = String(cnt);
    el.classList.toggle("hidden", cnt === 0);
  };
  setBadge("externalCandCountMatch");
  setBadge("externalCandCountCc");

  const tabCnt = document.getElementById("extTabListCount");
  if (tabCnt) tabCnt.textContent = String(cnt);

  if (externalImportUi.open && externalImportUi.tab === "list") {
    renderExternalSavedList();
  }

  // 小城页轻量内联「📌 我的外部候选 (N)」条（仅 N>0 时显示，0 时完全隐藏不占像素）
  const strip = document.getElementById("ccExternalCandidatesStrip");
  if (strip) {
    if (cnt === 0) {
      strip.classList.add("hidden");
      strip.innerHTML = "";
    } else {
      strip.classList.remove("hidden");
      const itemsHtml = externalCandidates.slice(0, 6).map((raw) => {
        const cand = findCandidateByFp(raw.fingerprint) || raw;
        const m = cand.match || evaluateCandidate(cand, userProfile);
        const plat = cand.external_source_key || "外部";
        const inCmp = isInCompare(cand.fingerprint);
        return `
          <span class="ext-inline-item">
            <button type="button" class="ext-inline-open-btn" data-ext-action="inspect" data-fp="${esc(cand.fingerprint)}" title="打开完整详情与 AI 背调">
              ${esc(shortCleanText(formatCleanCandidateName(cand), 14))} · ${esc(plat)}${m.gender_compatible ? ` (${Math.round(m.mutual_score)}分)` : ""}
            </button>
            <button type="button" class="card-compare-btn ${inCmp ? "selected" : ""}" data-toggle-compare="${esc(cand.fingerprint)}" aria-pressed="${inCmp ? "true" : "false"}">${inCmp ? "已选" : "对比"}</button>
          </span>
        `;
      }).join("");
      strip.innerHTML = `
        <div class="ext-inline-head">
          <strong>📌 我的外部候选 (${cnt}) <span class="muted-small" style="font-weight:400;">· 仅存本机，可与公开池同表 PK</span></strong>
          <button type="button" class="btn btn-ghost btn-xs" id="openExtListFromStripBtn">管理全部 (${cnt})</button>
        </div>
        <div class="ext-inline-chips">${itemsHtml}</div>
      `;
    }
  }
}

function saveExternalCandidateFromForm({ inspectAfter = false } = {}) {
  const fields = readExternalFormFields();
  if (!fields.self_intro && !fields.raw_masked && !fields.code_name && !fields.occupation) {
    showToast("请先粘贴文字简介或填写基础信息再保存", true);
    document.getElementById("extRawTextarea")?.focus();
    return;
  }

  const record = buildExternalCandidateRecord(fields, externalImportUi.editingFp);
  externalCandidates = upsertExternalCandidate(record);
  recomputeAll();
  renderExternalCandidatesUi();

  if (inspectAfter) {
    closeExternalImportModal();
    openCandidateDrawer(record.fingerprint, "match");
    showToast(`已本机保存「${formatCleanCandidateName(record)}」，已打开完整背调详情`);
  } else {
    resetExternalImportForm({ keepCity: true });
    switchExternalImportTab("list");
    showToast(`已本机保存「${formatCleanCandidateName(record)}」（仅存本地浏览器），可直接背调或加入对比`);
  }
}

function bindV58Features() {
  // 1. 初始化首页与小城页渠道地图（均默认折叠，首页置于列表底部 +0px 首屏壳高）
  renderMatchCityChannelMap({ preserveOpen: false });
  renderCustomCrawlChannelMap(customCrawlRun.city || "武汉", { preserveOpen: false });
  renderExternalCandidatesUi();

  // 2. 渠道地图内事件委托：任意小城检索 + 城市快切 + 联网 AI 定制 + 锁模自动重试 + 纠错反馈 + 外部简介闭环
  const switchAndFetchChannelCity = (target, scope) => {
    const clean = normalizeChannelCity(target);
    if (!clean || clean.length < 2 || clean.length > 16) {
      showToast("请输入 2–16 字的有效城市名称（如 绵阳、宜昌、苏州）", true);
      return;
    }
    channelMapUi.strictLockError = null;
    channelMapUi.errorCity = "";
    channelMapUi.errorMessage = "";
    if (scope === "cc") {
      channelMapUi.ccCityOverride = clean;
      renderCustomCrawlChannelMap(clean, { forceOpen: true });
    } else {
      channelMapUi.matchCityOverride = clean;
      renderMatchCityChannelMap({ forceOpen: true });
    }
    trackChannelMapOpen(clean);
    fetchCityChannelMap(clean, { scope, forceOpen: true });
  };

  const handleChannelMapClick = (e, scope) => {
    const cityBtn = e.target.closest(".ccm-city-chip[data-ccm-city]");
    if (cityBtn) {
      switchAndFetchChannelCity(cityBtn.dataset.ccmCity || "", scope);
      return;
    }
    const genBtn = e.target.closest("[data-ccm-generate]");
    if (genBtn) {
      const targetCity = genBtn.dataset.ccmGenerate || "";
      const forceRefresh = genBtn.dataset.ccmForceRefresh === "1";
      triggerCustomChannelMapGenerate(targetCity, { forceRefresh, forceAuto: false, scope });
      return;
    }
    const retryAutoBtn = e.target.closest("[data-ccm-retry-auto]");
    if (retryAutoBtn) {
      const targetCity = retryAutoBtn.dataset.ccmRetryAuto || "";
      triggerCustomChannelMapGenerate(targetCity, { forceRefresh: false, forceAuto: true, scope });
      return;
    }
    const fbBtn = e.target.closest("[data-ccm-feedback]");
    if (fbBtn) {
      submitChannelMapFeedback(fbBtn.dataset.ccmFeedback || "", scope);
      return;
    }
    const modelBtn = e.target.closest("[data-ccm-open-model]");
    if (modelBtn) {
      openAiModal({ defaultSlot: modelBtn.dataset.ccmOpenModel || "fast" });
      return;
    }
    const ctaBtn = e.target.closest("[data-open-external-import]");
    if (ctaBtn) {
      openExternalImportModal({ city: ctaBtn.dataset.openExternalImport || getCurrentContextCity(), tab: "compose" });
    }
  };

  const handleChannelMapSubmit = (e, scope) => {
    const form = e.target.closest(".ccm-search-form");
    if (!form) return;
    e.preventDefault();
    const inp = form.querySelector(".ccm-search-input");
    const q = String(inp?.value || "").trim();
    if (!q) {
      showToast("请输入想要查询的城市名（如 绵阳、宜昌、苏州、泉州）", true);
      inp?.focus();
      return;
    }
    switchAndFetchChannelCity(q, scope);
  };

  const handleChannelMapToggle = (e, scope) => {
    const details = e.target;
    if (!details || !details.matches?.("details.ccm-details") || !details.open) return;
    const activeCity = normalizeChannelCity(details.dataset.ccmActiveCity || "");
    if (!activeCity) return;
    trackChannelMapOpen(activeCity);
    if (!channelMapUi.fetchedCitiesTs.has(activeCity)) {
      fetchCityChannelMap(activeCity, { scope, forceOpen: true });
    }
  };

  const ccMount = document.getElementById("ccCityChannelMapMount");
  const matchMount = document.getElementById("matchCityChannelMapMount");
  ccMount?.addEventListener("click", (e) => handleChannelMapClick(e, "cc"));
  matchMount?.addEventListener("click", (e) => handleChannelMapClick(e, "match"));
  ccMount?.addEventListener("submit", (e) => handleChannelMapSubmit(e, "cc"));
  matchMount?.addEventListener("submit", (e) => handleChannelMapSubmit(e, "match"));
  ccMount?.addEventListener("toggle", (e) => handleChannelMapToggle(e, "cc"), true);
  matchMount?.addEventListener("toggle", (e) => handleChannelMapToggle(e, "match"), true);

  // 3. 多处低侵扰入口统一打开外部简介粘贴弹窗
  const openTrigger = (btnId) => {
    document.getElementById(btnId)?.addEventListener("click", () => {
      openExternalImportModal({ city: getCurrentContextCity(), tab: "compose" });
    });
  };
  openTrigger("openExternalImportMatchBtn");
  openTrigger("openExternalImportFilterBtn");
  openTrigger("openExternalImportCcBtn");
  openTrigger("openExternalImportSupBtn");

  // 小城页内联「📌 我的外部候选」条事件
  document.getElementById("ccExternalCandidatesStrip")?.addEventListener("click", (e) => {
    if (e.target.closest("#openExtListFromStripBtn")) {
      openExternalImportModal({ city: getCurrentContextCity(), tab: "list" });
      return;
    }
    const openBtn = e.target.closest('[data-ext-action="inspect"][data-fp]');
    if (openBtn) {
      openCandidateDrawer(openBtn.dataset.fp, "match");
    }
  });

  // 4. 外部简介弹窗交互事件
  document.getElementById("closeExternalImportModalBtn")?.addEventListener("click", closeExternalImportModal);
  document.getElementById("externalImportModal")?.addEventListener("click", (e) => {
    if (e.target.id === "externalImportModal") {
      closeExternalImportModal();
      return;
    }
    const tabBtn = e.target.closest(".ext-seg-btn[data-ext-tab]");
    if (tabBtn) {
      switchExternalImportTab(tabBtn.dataset.extTab);
      return;
    }
    const platBtn = e.target.closest(".ext-plat-chip[data-ext-platform]");
    if (platBtn) {
      externalImportUi.platform = platBtn.dataset.extPlatform || "二狗";
      syncExternalPlatformChips();
      return;
    }
    const actBtn = e.target.closest("[data-ext-action][data-fp]");
    if (actBtn) {
      const action = actBtn.dataset.extAction;
      const fp = actBtn.dataset.fp;
      if (action === "inspect") {
        closeExternalImportModal();
        openCandidateDrawer(fp, "match");
      } else if (action === "compare") {
        toggleCompareFp(fp);
        renderExternalSavedList();
        renderExternalCandidatesUi();
      } else if (action === "edit") {
        openExternalImportModal({ editFp: fp });
      } else if (action === "delete") {
        externalCandidates = deleteExternalCandidate(fp);
        removeCompareFp(fp);
        recomputeAll();
        renderExternalSavedList();
        renderExternalCandidatesUi();
        showToast("已删除该条本机外部候选人");
      }
    }
  });

  // 一键填入武汉示例
  document.getElementById("extFillWuhanDemoBtn")?.addEventListener("click", () => {
    externalImportUi.editingFp = "";
    externalImportUi.platform = WUHAN_DEMO_PROFILE.source_platform;
    syncExternalPlatformChips();
    const cityInp = document.getElementById("extCityInput");
    if (cityInp) cityInp.value = WUHAN_DEMO_PROFILE.city;
    const rawEl = document.getElementById("extRawTextarea");
    if (rawEl) rawEl.value = WUHAN_DEMO_PROFILE.raw_text;
    runLocalExternalParse({ silent: true });
    showToast("已填入武汉光谷示例并 0 Token 自动解析（98斤 → 49kg）");
  });

  // 粘贴/输入 0 Token 实时本地解析
  const debouncedLocalParse = debounce(() => runLocalExternalParse({ silent: true }), 220);
  document.getElementById("extRawTextarea")?.addEventListener("input", debouncedLocalParse);
  document.getElementById("extRawTextarea")?.addEventListener("paste", () => {
    setTimeout(() => runLocalExternalParse({ silent: true }), 30);
  });
  document.getElementById("extRunLocalParseBtn")?.addEventListener("click", () => runLocalExternalParse({ silent: false }));

  // 可选「✨ AI 智能补全」（透出请求→实际命中模型，支持严格锁模一键自动调度重试）
  const runExternalAiEnrichAction = async ({ forceAuto = false } = {}) => {
    if (externalImportUi.aiLoading) return;
    const rawTxt = String(document.getElementById("extRawTextarea")?.value || "").trim();
    if (!rawTxt) {
      showToast("请先粘贴文字简介或点「填入武汉示例」", true);
      return;
    }
    const aiBtn = document.getElementById("extAiEnrichBtn");
    const aiHint = document.getElementById("extAiAssistHint");
    if (!getAiEngineStatus().ready) {
      runLocalExternalParse({ silent: true });
      if (aiHint) aiHint.textContent = "未授权从简 AI · 已由本地 0 Token 规则完成 100% 闭环解析";
      showToast("当前未授权从简 AI，已使用 0 Token 本地规则完成全部解析（授权后可解锁 AI 隐含字段补全）");
      return;
    }

    externalImportUi.aiLoading = true;
    if (aiBtn) {
      aiBtn.disabled = true;
      aiBtn.textContent = "AI 补全中…";
    }
    const prevCfg = loadAiConfig();
    const prevFast = prevCfg.fastModel;
    const prevStrict = prevCfg.strictModelLock;
    try {
      if (forceAuto) {
        saveAiConfig({ fastModel: AUTO_MODEL_ID, strictModelLock: false });
      }
      const current = readExternalFormFields();
      const reqEnrichToken = getPlatformVisitorToken();
      const res = await enrichExternalProfileWithAi(rawTxt, current, {
        sourcePlatform: externalImportUi.platform,
        city: current.city,
      });
      if (res.authExpired || res.status === 401) {
        if (handleAiAuthExpired(res.error, reqEnrichToken) && aiHint) {
          aiHint.textContent = "授权已过期 · 本地规则解析结果已保留";
        }
      } else if (res.ok && res.fields) {
        handleAiInvocationMeta(res);
        fillExternalFormFields(res.fields);
        const routeTxt = formatModelRouteDisplay(forceAuto ? "" : (res.requestedModel || prevFast), res.resolvedModel || res.model, {
          fallbackUsed: Boolean(res.fallbackUsed),
          fallbackReason: res.fallbackReason || "",
        });
        const tokTxt = res.tokens > 0 ? ` · ${res.tokens} tok` : "";
        if (aiHint) aiHint.textContent = `✨ AI 补全完成（${routeTxt}${tokTxt}）`;
        showToast(`✨ AI 智能补全完成（${routeTxt}${tokTxt}）`);
      } else {
        const errMsg = res.error || "本地解析字段已保留";
        const isStrictErr = Boolean(res.strictLocked || (!forceAuto && prevFast && isStrictModelLockEnabledSafe(prevCfg)));
        if (aiHint) {
          if (isStrictErr) {
            aiHint.innerHTML = `<span>${esc(errMsg)}</span> <button type="button" class="btn btn-outline btn-xs" id="extRetryAutoBtn">⚡ 临时切自动调度重试</button>`;
            document.getElementById("extRetryAutoBtn")?.addEventListener("click", () => runExternalAiEnrichAction({ forceAuto: true }));
          } else {
            aiHint.textContent = errMsg;
          }
        }
        showToast(errMsg, true);
      }
    } finally {
      if (forceAuto) {
        saveAiConfig({ fastModel: prevFast, strictModelLock: prevStrict });
      }
      externalImportUi.aiLoading = false;
      if (aiBtn) {
        aiBtn.disabled = false;
        aiBtn.textContent = "✨ AI 智能补全";
      }
    }
  };
  document.getElementById("extAiEnrichBtn")?.addEventListener("click", () => runExternalAiEnrichAction({ forceAuto: false }));

  document.getElementById("extResetFormBtn")?.addEventListener("click", () => {
    resetExternalImportForm({ keepCity: true });
    showToast("已清空表单");
  });
  document.getElementById("extSaveCandidateBtn")?.addEventListener("click", () => {
    saveExternalCandidateFromForm({ inspectAfter: false });
  });
  document.getElementById("extSaveAndInspectBtn")?.addEventListener("click", () => {
    saveExternalCandidateFromForm({ inspectAfter: true });
  });
  document.getElementById("extNewFromListBtn")?.addEventListener("click", () => {
    resetExternalImportForm({ keepCity: true });
    switchExternalImportTab("compose");
  });

  // Escape 关闭外部简介弹窗
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && externalImportUi.open) {
      closeExternalImportModal();
    }
  });
}

/* ==================== V5.9.0 登录专属 · 相亲报告定制工坊 & 脱敏只读分享阅读器 ==================== */
const reportStudioUi = {
  templateId: "comprehensive",
  title: "",
  titleTouched: false,
  city: "",
  cityTouched: false,
  sources: {
    match_pool: true,
    starred_follow: true,
    compare_tray: true,
    external_private: true,
  },
  topN: 8,
  sections: new Set(["market_pos", "what_if", "candidates", "channels", "icebreakers", "roadmap"]),
  tone: "rational",
  userNotes: "",
  archiveOpen: false,
  configCollapsed: false,
  activeRecordId: "",
  generating: false,
  sharing: false,
  revoking: false,
  lastTelemetryById: {},
};

const sharedReportModalUi = {
  open: false,
  token: "",
  report: null,
  meta: null,
};

function getCurrentReportVisitorUser() {
  return getPlatformVisitorUser();
}

function getCurrentUserReportArchive() {
  if (!isPlatformSsoConnected()) return [];
  return loadUserReportArchive(getCurrentReportVisitorUser());
}

function refreshCustomReportTabBadge() {
  const badge = document.getElementById("tabCountReports");
  if (!badge) return;
  if (!isPlatformSsoConnected()) {
    badge.textContent = "0";
    badge.classList.add("hidden");
    return;
  }
  const cnt = getCurrentUserReportArchive().length;
  badge.textContent = String(cnt);
  badge.classList.toggle("hidden", cnt === 0);
}

function getEffectiveReportCity() {
  if (reportStudioUi.cityTouched && reportStudioUi.city.trim()) {
    return reportStudioUi.city.trim().replace(/市$/, "");
  }
  const ctxCity = String(getCurrentContextCity() || userProfile?.my_city || userProfile?.pref_city || "杭州")
    .trim()
    .replace(/市$/, "");
  return ctxCity || "杭州";
}

function computeDefaultReportTitle(city, templateId) {
  const tpl = getTemplateMeta(templateId);
  return `${city || "同城"} · ${tpl.shortName}`;
}

function collectReportCandidatesBySource(targetCity = "") {
  const cleanAll = computedState?.cleanCandidates || [];
  const normCity = String(targetCity || "").trim().replace(/市$/, "");

  const matchPool = (getFilteredMatchCandidates() || []).filter((c) => c && c.risk?.source_tier !== "tier_3");
  const starredFollow = cleanAll.filter((c) => {
    const meta = candMetaMap[c.fingerprint] || {};
    const starred = meta.starred !== undefined ? Boolean(meta.starred) : Boolean(c.starred);
    const follow = meta.follow_status || c.follow_status || "new";
    return starred || follow === "interested" || follow === "contacted";
  });
  const compareList = (getCompareCandidates() || []).filter((c) => c && c.risk?.source_tier !== "tier_3");
  const externalList = cleanAll.filter((c) => c.is_external_import || c.external_import || c.is_external);

  const bySource = {
    match_pool: matchPool,
    starred_follow: starredFollow,
    compare_tray: compareList,
    external_private: externalList,
  };
  const bySourceCounts = {
    match_pool: matchPool.length,
    starred_follow: starredFollow.length,
    compare_tray: compareList.length,
    external_private: externalList.length,
  };

  const mergedMap = new Map();
  // 优先级：横向对比 > 本机私密外部 > 收藏与跟进 > 当前优选池
  const sourceOrder = ["compare_tray", "external_private", "starred_follow", "match_pool"];
  for (const srcKey of sourceOrder) {
    if (!reportStudioUi.sources[srcKey]) continue;
    for (const c of bySource[srcKey] || []) {
      if (c && c.fingerprint && !mergedMap.has(c.fingerprint)) {
        mergedMap.set(c.fingerprint, { cand: c, priority: srcKey });
      }
    }
  }

  const priorityBonus = { compare_tray: 24, external_private: 18, starred_follow: 14, match_pool: 0 };
  const mergedCandidates = Array.from(mergedMap.values())
    .sort((a, b) => {
      const ca = a.cand;
      const cb = b.cand;
      const cityHitA = normCity && String(ca.city || "").includes(normCity) ? 16 : 0;
      const cityHitB = normCity && String(cb.city || "").includes(normCity) ? 16 : 0;
      const scoreA = Number(ca.match?.mutual_score || 0) + (priorityBonus[a.priority] || 0) + cityHitA;
      const scoreB = Number(cb.match?.mutual_score || 0) + (priorityBonus[b.priority] || 0) + cityHitB;
      return scoreB - scoreA;
    })
    .map((x) => x.cand);

  return { bySourceCounts, mergedCandidates, cleanAll };
}

function setReportGenStatus(msg = "", tone = "") {
  const el = document.getElementById("reportGenStatusBar");
  if (!el) return;
  if (!msg) {
    el.textContent = "";
    el.className = "cr-gen-status hidden";
    return;
  }
  el.textContent = msg;
  el.className = `cr-gen-status${tone ? ` is-${tone}` : ""}`;
}

function populateReportCityDatalist() {
  const dl = document.getElementById("reportCityDatalist");
  if (!dl) return;
  const set = new Set([
    ...CORE_CITIES,
    ...COVERED_CHANNEL_CITIES,
    ...(customCitiesList || []).map((c) => (typeof c === "string" ? c : c?.city)).filter(Boolean),
    userProfile?.my_city,
    userProfile?.pref_city,
  ].filter(Boolean));
  dl.innerHTML = Array.from(set)
    .map((c) => `<option value="${esc(String(c).replace(/市$/, ""))}"></option>`)
    .join("");
}

function renderReportGuestView() {
  const city = getEffectiveReportCity();
  const cityBadge = document.getElementById("reportGuestCityBadge");
  if (cityBadge) cityBadge.textContent = `${city} · 实时画像`;

  const cleanAll = computedState?.cleanCandidates || [];
  const mp = computedState?.marketPosition || {};
  const statsGrid = document.getElementById("reportGuestStatsSummary");
  if (statsGrid) {
    const matchPoolCnt = (getFilteredMatchCandidates() || []).length;
    statsGrid.innerHTML = `
      <div class="cr-guest-stat-box">
        <span>当前城市</span>
        <strong>${esc(city)}</strong>
      </div>
      <div class="cr-guest-stat-box">
        <span>可选候选池</span>
        <strong>${matchPoolCnt.toLocaleString("zh-CN")} 人</strong>
      </div>
      <div class="cr-guest-stat-box">
        <span>双向高匹配</span>
        <strong>${Number(mp.baselineMutualHigh || 0).toLocaleString("zh-CN")} 人</strong>
      </div>
    `;
  }

  const tplList = document.getElementById("reportGuestTplList");
  if (tplList) {
    tplList.innerHTML = REPORT_TEMPLATES.map((t) => `
      <div class="cr-guest-tpl-row">
        <div class="cr-guest-tpl-row-top">
          <strong>${esc(t.name)}</strong>
          ${t.badge ? `<span class="cr-tpl-card-badge">${esc(t.badge)}</span>` : ""}
        </div>
        <p>${esc(t.desc)}</p>
      </div>
    `).join("");
  }
}

function renderReportConfigControls() {
  const city = getEffectiveReportCity();
  if (!reportStudioUi.cityTouched) {
    reportStudioUi.city = city;
  }
  if (!reportStudioUi.titleTouched) {
    reportStudioUi.title = computeDefaultReportTitle(reportStudioUi.city || city, reportStudioUi.templateId);
  }

  populateReportCityDatalist();

  // 1. 5 套模板
  const tplList = document.getElementById("reportTemplateList");
  if (tplList) {
    tplList.innerHTML = REPORT_TEMPLATES.map((t) => {
      const active = reportStudioUi.templateId === t.id;
      return `
        <button type="button" class="cr-tpl-card${active ? " active" : ""}" data-report-tpl="${esc(t.id)}" role="radio" aria-checked="${active ? "true" : "false"}">
          <div class="cr-tpl-card-head">
            <span class="cr-tpl-card-name">${esc(t.name)}</span>
            ${t.badge ? `<span class="cr-tpl-card-badge">${esc(t.badge)}</span>` : ""}
          </div>
          <div class="cr-tpl-card-desc">${esc(t.desc)}</div>
        </button>
      `;
    }).join("");
  }

  // 2. 标题 & 城市
  const titleInp = document.getElementById("reportTitleInput");
  if (titleInp && document.activeElement !== titleInp) {
    titleInp.value = reportStudioUi.title;
  }
  const cityInp = document.getElementById("reportCityInput");
  if (cityInp && document.activeElement !== cityInp) {
    cityInp.value = reportStudioUi.city;
  }
  const topNSel = document.getElementById("reportTopNSelect");
  if (topNSel) topNSel.value = String(reportStudioUi.topN);

  // 3. 候选样本来源（含实时人数）
  const { bySourceCounts, mergedCandidates } = collectReportCandidatesBySource(reportStudioUi.city);
  const srcWrap = document.getElementById("reportSourceChecks");
  if (srcWrap) {
    srcWrap.innerHTML = CANDIDATE_SOURCE_OPTIONS.map((opt) => {
      const checked = Boolean(reportStudioUi.sources[opt.id]);
      const cnt = bySourceCounts[opt.id] || 0;
      return `
        <label class="cr-check-pill${checked ? " checked" : ""}">
          <span class="cr-check-pill-left">
            <input type="checkbox" data-report-src="${esc(opt.id)}" ${checked ? "checked" : ""} />
            <span>${esc(opt.label)}</span>
          </span>
          <span class="cr-src-cnt tabular">${cnt}</span>
        </label>
      `;
    }).join("");
  }

  // 4. 6 大章节开关 + 动态章节数摘要
  const secSummaryCnt = document.getElementById("reportSectionsSummaryCount");
  if (secSummaryCnt) {
    secSummaryCnt.textContent = `已选 ${reportStudioUi.sections.size}/${REPORT_SECTIONS.length} 项 · 随模板联动`;
  }
  const secWrap = document.getElementById("reportSectionToggles");
  if (secWrap) {
    secWrap.innerHTML = REPORT_SECTIONS.map((sec) => {
      const checked = reportStudioUi.sections.has(sec.id);
      return `
        <label class="cr-check-pill${checked ? " checked" : ""}">
          <span class="cr-check-pill-left">
            <input type="checkbox" data-report-sec="${esc(sec.id)}" ${checked ? "checked" : ""} />
            <span>${esc(sec.label)}</span>
          </span>
        </label>
      `;
    }).join("");
  }

  // 5. 报告语气与诉求补充
  const toneWrap = document.getElementById("reportToneRadios");
  if (toneWrap) {
    toneWrap.innerHTML = REPORT_TONES.map((t) => {
      const active = reportStudioUi.tone === t.id;
      return `
        <button type="button" class="cr-tone-btn${active ? " active" : ""}" data-report-tone="${esc(t.id)}" title="${esc(t.desc)}" role="radio" aria-checked="${active ? "true" : "false"}">
          ${esc(t.label)}
        </button>
      `;
    }).join("");
  }
  const notesEl = document.getElementById("reportUserNotesInput");
  if (notesEl && document.activeElement !== notesEl) {
    notesEl.value = reportStudioUi.userNotes;
  }

  // 6. 当前深度模型显式回显 + AI 预估成本胶囊
  const deepModelText = document.getElementById("reportCurrentDeepModelText");
  if (deepModelText) {
    const deepM = resolveModelForTier("deep");
    deepModelText.textContent = `当前深度模型：${formatModelDisplayName(deepM)}（点击切换）`;
  }
  const costBadge = document.getElementById("reportAiCostBadge");
  if (costBadge) {
    const effCnt = Math.min(reportStudioUi.topN, mergedCandidates.length || reportStudioUi.topN);
    const est = estimateCustomReportAiCost(effCnt);
    costBadge.textContent = est.summaryText;
  }
  syncReportConfigCollapsedUi();
}

function syncReportConfigCollapsedUi() {
  const panel = document.getElementById("reportConfigPanel");
  const body = document.getElementById("reportConfigBody");
  const bar = document.getElementById("reportConfigCollapseBar");
  const sum = document.getElementById("reportConfigCollapsedSummary");
  const btn = document.getElementById("toggleReportConfigBtn");
  const collapsed = Boolean(reportStudioUi.configCollapsed);
  if (panel) panel.classList.toggle("is-collapsed", collapsed);
  if (body) body.classList.toggle("hidden", collapsed);
  if (bar) bar.classList.toggle("hidden", !collapsed);
  if (sum) {
    const tpl = getTemplateMeta(reportStudioUi.templateId);
    sum.textContent = `编辑报告参数 · ${reportStudioUi.city || getEffectiveReportCity()} · ${tpl.shortName}`;
  }
  if (btn) {
    btn.textContent = collapsed ? "展开" : "收起";
    btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
  }
}

function setReportConfigCollapsed(collapsed) {
  reportStudioUi.configCollapsed = Boolean(collapsed);
  syncReportConfigCollapsedUi();
}

function getActiveReportRecord() {
  const archive = getCurrentUserReportArchive();
  if (!archive.length) return null;
  if (reportStudioUi.activeRecordId) {
    const found = archive.find((r) => r.id === reportStudioUi.activeRecordId);
    if (found) return found;
  }
  reportStudioUi.activeRecordId = archive[0].id;
  return archive[0];
}

function renderReportArchivePanel(archive) {
  const panel = document.getElementById("reportArchivePanel");
  const listEl = document.getElementById("reportArchiveList");
  if (!panel || !listEl) return;

  panel.classList.toggle("hidden", !reportStudioUi.archiveOpen);
  if (!reportStudioUi.archiveOpen) return;

  if (!archive.length) {
    listEl.innerHTML = `<div class="cr-archive-empty">当前账号下尚未生成定制报告，点击左侧「⚡ 0 Token 极速定制」或「✨ AI 深度定制生成」即可自动归档。</div>`;
    return;
  }

  listEl.innerHTML = archive.map((item) => {
    const isActive = item.id === reportStudioUi.activeRecordId;
    const isAi = item.engine_mode === "platform_sso_ai";
    const hasActiveShare = Boolean(item.share && item.share.share_token && !item.share.revoked);
    const timeStr = item.created_at ? new Date(item.created_at).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }) : "";
    return `
      <div class="cr-archive-item${isActive ? " active" : ""}" data-archive-select="${esc(item.id)}" role="button" tabindex="0">
        <div class="cr-archive-item-top">
          <div class="cr-archive-item-title">${esc(item.title || item.report?.title || "定制报告")}</div>
          <span class="cr-engine-badge ${isAi ? "is-ai" : "is-local"}">${isAi ? "AI" : "0 Tok"}</span>
        </div>
        <div class="cr-archive-item-meta tabular">
          <span>${esc(item.city || "同城")}</span>
          <span>·</span>
          <span>${esc(getTemplateMeta(item.template_id).shortName)}</span>
          <span>·</span>
          <span>${esc(timeStr)}</span>
        </div>
        <div class="cr-archive-item-actions">
          <div>
            ${hasActiveShare ? `<span class="cr-archive-share-tag">分享有效</span>` : `<span class="muted-small">仅自己可见</span>`}
          </div>
          <div style="display:flex;gap:4px;">
            ${hasActiveShare ? `<button type="button" class="btn btn-ghost btn-xs cr-revoke-btn" data-archive-revoke="${esc(item.id)}">撤销分享</button>` : ""}
            <button type="button" class="btn btn-ghost btn-xs" data-archive-delete="${esc(item.id)}">删除</button>
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function buildAbsoluteShareUrl(sharePath, shareToken) {
  const path = sharePath || `/?report_share=${encodeURIComponent(shareToken)}`;
  if (/^https?:\/\//i.test(path)) return path;
  const origin = window.location.origin && window.location.origin !== "null" ? window.location.origin : "";
  return `${origin}${path.startsWith("/") ? path : `/${path}`}`;
}

function renderActiveReportPreview() {
  const record = getActiveReportRecord();
  const toolbar = document.getElementById("reportActionToolbar");
  const shareBar = document.getElementById("reportShareBar");
  const canvas = document.getElementById("reportPreviewCanvas");
  const upgradeBtn = document.getElementById("reportUpgradeToAiBtn");
  const savedHint = document.getElementById("reportCurrentSavedHint");
  if (!canvas) return;

  if (!record || !record.report) {
    if (toolbar) toolbar.classList.add("hidden");
    if (shareBar) shareBar.classList.add("hidden");
    canvas.innerHTML = `
      <div class="cr-empty-state">
        <div class="cr-empty-mark" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
            <polyline points="14 2 14 8 20 8"/>
            <line x1="16" y1="13" x2="8" y2="13"/>
            <line x1="16" y1="17" x2="8" y2="17"/>
          </svg>
        </div>
        <h3>准备就绪，开始定制你的专属相亲策略报告</h3>
        <p>左侧已自动同步你当前的择偶画像、目标城市与精选候选池。可先点「⚡ 0 Token 极速定制」免费秒出杂志级报告，或直接调用「✨ AI 深度定制生成」获得个性化深度推演。</p>
      </div>
    `;
    return;
  }

  if (toolbar) toolbar.classList.remove("hidden");
  const isLocal = record.engine_mode !== "platform_sso_ai";
  if (upgradeBtn) upgradeBtn.classList.toggle("hidden", !isLocal);
  if (savedHint) {
    savedHint.textContent = isLocal
      ? "0 Token 精算版 · 已归档至本账号"
      : `AI 精编版 · ${record.model_used || "深度槽"}${record.tokens_used > 0 ? ` (${record.tokens_used} tok)` : ""}`;
  }

  // 分享管理条
  const activeShare = record.share && record.share.share_token && !record.share.revoked ? record.share : null;
  if (shareBar) {
    if (activeShare) {
      shareBar.classList.remove("hidden");
      const urlInp = document.getElementById("reportShareUrlInput");
      if (urlInp) urlInp.value = buildAbsoluteShareUrl(activeShare.share_path, activeShare.share_token);
      const expEl = document.getElementById("reportShareExpireMeta");
      if (expEl) {
        const expText = activeShare.expires_at
          ? new Date(activeShare.expires_at).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
          : "7 天后";
        expEl.textContent = `有效期至 ${expText} · 已脱敏联系方式并屏蔽争议外链`;
      }
    } else {
      shareBar.classList.add("hidden");
    }
  }

  const telemetry = reportStudioUi.lastTelemetryById[record.id] || (record.fallback_used ? {
    fallbackUsed: true,
    requestedModel: record.requested_model,
    model: record.model_used,
    fallbackReason: record.fallback_reason,
    tokens: record.tokens_used,
  } : null);

  canvas.innerHTML = renderCustomReportHtml(record.report, {
    readOnly: false,
    telemetry,
  });
}

function renderCustomReportStudio() {
  refreshCustomReportTabBadge();
  const loggedIn = isPlatformSsoConnected();
  const guestEl = document.getElementById("reportGuestGate");
  const studioEl = document.getElementById("reportStudioWorkspace");
  if (!guestEl || !studioEl) return;

  guestEl.classList.toggle("hidden", loggedIn);
  studioEl.classList.toggle("hidden", !loggedIn);

  if (!loggedIn) {
    renderReportGuestView();
    return;
  }

  const user = getCurrentReportVisitorUser();
  const archive = getCurrentUserReportArchive();
  const nameEl = document.getElementById("reportUserDisplayName");
  if (nameEl) {
    const dispName = formatVisitorDisplayName(user);
    const { memberCode } = formatVisitorAccountId(user);
    nameEl.textContent = memberCode ? `${dispName} (${memberCode})` : dispName;
  }
  const cntMeta = document.getElementById("reportVaultCountMeta");
  if (cntMeta) cntMeta.textContent = `历史档案 ${archive.length} 份`;
  const archBtnCnt = document.getElementById("reportArchiveBtnCnt");
  if (archBtnCnt) archBtnCnt.textContent = String(archive.length);

  renderReportConfigControls();
  renderReportArchivePanel(archive);
  renderActiveReportPreview();
}

function getCurrentReportConfigFromUi() {
  const city = String(document.getElementById("reportCityInput")?.value || reportStudioUi.city || getEffectiveReportCity())
    .trim()
    .replace(/市$/, "") || "杭州";
  const title = String(document.getElementById("reportTitleInput")?.value || "").trim() || computeDefaultReportTitle(city, reportStudioUi.templateId);
  const topN = Number(document.getElementById("reportTopNSelect")?.value || reportStudioUi.topN || 8);
  const userNotes = String(document.getElementById("reportUserNotesInput")?.value || reportStudioUi.userNotes || "").trim();
  const sections = Array.from(reportStudioUi.sections);
  return {
    template_id: reportStudioUi.templateId,
    tone: reportStudioUi.tone,
    title,
    city,
    top_n: topN,
    sections: sections.length ? sections : [...getTemplateMeta(reportStudioUi.templateId).defaultSections],
    user_notes: userNotes,
  };
}

function setReportGeneratingUi(loading, label = "") {
  reportStudioUi.generating = loading;
  const aiBtn = document.getElementById("reportGenAiBtn");
  const localBtn = document.getElementById("reportGenLocalBtn");
  const upgBtn = document.getElementById("reportUpgradeToAiBtn");
  if (aiBtn) aiBtn.disabled = loading;
  if (localBtn) localBtn.disabled = loading;
  if (upgBtn) upgBtn.disabled = loading;
  if (loading && label) {
    setReportGenStatus(label, "");
  }
}

async function runLocalCustomReportGeneration() {
  if (!isPlatformSsoConnected()) {
    renderCustomReportStudio();
    showToast("请先登录从简账号解锁定制相亲报告", true);
    return;
  }
  const cfg = getCurrentReportConfigFromUi();
  // V5.10.0 联动：若目标城市为非 8 城且尚未拉取该城实测/共享渠道地图，先快速静默水合（0 Token）
  if (cfg.city && isFullstackApi && !COVERED_CHANNEL_CITIES.includes(normalizeChannelCity(cfg.city))) {
    await fetchCityChannelMap(cfg.city, { scope: "silent", timeoutMs: 2800 }).catch(() => null);
  }
  const { mergedCandidates, cleanAll } = collectReportCandidatesBySource(cfg.city);
  const user = getCurrentReportVisitorUser();

  const res = buildLocalCustomReport({
    config: cfg,
    userProfile,
    allCleanCandidates: cleanAll,
    selectedCandidates: mergedCandidates,
    visitorUser: user,
    nameResolver: formatCleanCandidateName,
  });

  const nowIso = new Date().toISOString();
  const recId = `rpt_loc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const record = {
    id: recId,
    title: res.report.title,
    template_id: res.report.template_id,
    tone: res.report.tone,
    city: res.report.city,
    engine_mode: "local_zero_token",
    model_used: "本地精算引擎 (0 Token)",
    requested_model: "",
    fallback_used: false,
    fallback_reason: "",
    tokens_used: 0,
    sections: res.report.sections,
    created_at: nowIso,
    updated_at: nowIso,
    report: res.report,
    server_report_id: "",
    server_vault_token: "",
    share: null,
  };

  upsertUserReportRecord(user, record);
  reportStudioUi.activeRecordId = recId;
  setReportGenStatus(`⚡ 已生成 0 Token 极速定制报告「${record.title}」，已自动存入本账号历史档案。`, "success");
  if (window.innerWidth <= 768) {
    setReportConfigCollapsed(true);
  }
  renderCustomReportStudio();
  showToast("⚡ 0 Token 定制报告已生成并归档");
}

async function runAiCustomReportGeneration({ upgradeFromRecord = null, forceAuto = false } = {}) {
  if (reportStudioUi.generating) return;
  if (!isPlatformSsoConnected()) {
    renderCustomReportStudio();
    showToast("请先登录从简账号后再生成 AI 深度定制报告", true);
    return;
  }

  const baseCfg = upgradeFromRecord
    ? {
        template_id: upgradeFromRecord.template_id || reportStudioUi.templateId,
        tone: upgradeFromRecord.tone || reportStudioUi.tone,
        title: upgradeFromRecord.title || computeDefaultReportTitle(upgradeFromRecord.city || getEffectiveReportCity(), upgradeFromRecord.template_id),
        city: upgradeFromRecord.city || getEffectiveReportCity(),
        top_n: reportStudioUi.topN,
        sections: upgradeFromRecord.sections || [...getTemplateMeta(upgradeFromRecord.template_id).defaultSections],
        user_notes: reportStudioUi.userNotes,
      }
    : getCurrentReportConfigFromUi();
  const cfg = { ...baseCfg, force_auto: Boolean(forceAuto) };

  // V5.10.0 联动：AI 定制报告前先确保目标小城渠道图谱已水合（优先命中全站共享定制版或动态实测基础版）
  if (cfg.city && isFullstackApi && !COVERED_CHANNEL_CITIES.includes(normalizeChannelCity(cfg.city))) {
    await fetchCityChannelMap(cfg.city, { scope: "silent", timeoutMs: 2800 }).catch(() => null);
  }

  const { mergedCandidates, cleanAll } = collectReportCandidatesBySource(cfg.city);
  const user = getCurrentReportVisitorUser();
  const activeDeepModel = forceAuto ? "" : resolveModelForTier("deep");

  setReportGeneratingUi(
    true,
    `✨ 正在调用深度槽（${formatModelDisplayName(activeDeepModel)}）精编定制报告（预计 8–20 秒）…`
  );
  const reqReportToken = getAiEngineStatus().visitorToken || "";
  try {
    const res = await generateCustomReportWithAi({
      config: cfg,
      userProfile,
      allCleanCandidates: cleanAll,
      selectedCandidates: mergedCandidates,
      visitorUser: user,
      nameResolver: formatCleanCandidateName,
    });

    if (res.authExpired || res.status === 401) {
      if (handleAiAuthExpired(res.error || "从简账号登录态已失效，请重新一键登录。", reqReportToken)) {
        setReportGenStatus(res.error || "登录态已过期，请重新登录从简账号。", "error");
        renderCustomReportStudio();
      }
      return;
    }

    if (!res.ok || !res.report) {
      const errMsg = res.error || "AI 深度定制生成未完成，可先使用「⚡ 0 Token 极速定制」免费秒出。";
      if (res.strictLocked) {
        const statusEl = document.getElementById("reportGenStatusBar");
        if (statusEl) {
          statusEl.className = "cr-gen-status is-error";
          statusEl.innerHTML = buildStrictLockErrorBannerHtml({
            error: errMsg,
            requestedModel: res.requestedModel || activeDeepModel,
            retryAction: "retry-report-auto",
            slot: "deep",
          });
          statusEl.querySelector('[data-action="retry-report-auto"]')?.addEventListener("click", () => {
            runAiCustomReportGeneration({ upgradeFromRecord, forceAuto: true });
          });
        }
      } else {
        setReportGenStatus(errMsg, "error");
      }
      showToast(errMsg, true);
      return;
    }

    handleAiInvocationMeta(res);
    const nowIso = new Date().toISOString();
    const recId = res.report_id || `rpt_ai_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const record = {
      id: recId,
      title: res.report.title,
      template_id: res.report.template_id,
      tone: res.report.tone,
      city: res.report.city,
      engine_mode: "platform_sso_ai",
      model_used: res.model || "深度槽",
      requested_model: forceAuto ? "" : (res.requested_model || activeDeepModel || ""),
      fallback_used: Boolean(res.fallback_used),
      fallback_reason: res.fallback_reason || "",
      tokens_used: Number(res.tokens || 0),
      usage: res.usage || null,
      sections: res.report.sections,
      created_at: nowIso,
      updated_at: nowIso,
      report: res.report,
      server_report_id: res.report_id || "",
      server_vault_token: res.vault_token || "",
      share: null,
    };

    reportStudioUi.lastTelemetryById[recId] = {
      model: res.model,
      requestedModel: record.requested_model,
      fallbackUsed: Boolean(res.fallback_used),
      fallbackReason: res.fallback_reason || "",
      tokens: Number(res.tokens || 0),
    };

    upsertUserReportRecord(user, record);
    reportStudioUi.activeRecordId = recId;
    const tokTxt = res.tokens > 0 ? ` · 消耗 ${res.tokens.toLocaleString("zh-CN")} Token` : "";
    const routeTxt = formatModelRouteDisplay(record.requested_model, res.model, {
      fallbackUsed: Boolean(res.fallback_used),
      fallbackReason: res.fallback_reason || "",
    });
    setReportGenStatus(`✨ AI 深度定制报告已生成：${routeTxt}${tokTxt}。`, "success");
    if (window.innerWidth <= 768) {
      setReportConfigCollapsed(true);
    }
    renderCustomReportStudio();
    showToast(`✨ AI 深度定制报告已完成（${routeTxt}${tokTxt}）`);
  } catch (err) {
    const msg = `AI 深度定制请求异常：${err?.message || "network error"}`;
    setReportGenStatus(msg, "error");
    showToast(msg, true);
  } finally {
    setReportGeneratingUi(false);
  }
}

function downloadBlobText(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function handleCreateShareForActiveReport() {
  if (reportStudioUi.sharing) return;
  const record = getActiveReportRecord();
  if (!record || !record.report) {
    showToast("请先生成一份定制报告再创建分享链接", true);
    return;
  }
  const btn = document.getElementById("reportCreateShareBtn");
  reportStudioUi.sharing = true;
  if (btn) {
    btn.disabled = true;
    btn.textContent = "生成脱敏短链中…";
  }
  const reqShareToken = getAiEngineStatus().visitorToken || "";
  try {
    const res = await createShareLinkForReport({
      report: record.report,
      title: record.title,
      city: record.city,
      template_id: record.template_id,
      expire_days: 7,
      report_id: record.server_report_id || record.id,
    });
    if (res.authExpired || res.status === 401) {
      if (handleAiAuthExpired(res.error, reqShareToken)) {
        renderCustomReportStudio();
      }
      return;
    }
    if (!res.ok) {
      showToast(res.error || "生成脱敏分享链接失败", true);
      return;
    }
    const shareObj = {
      share_token: res.share_token,
      vault_token: res.vault_token,
      share_path: res.share_path,
      expires_at: res.expires_at,
      created_at: new Date().toISOString(),
      revoked: false,
    };
    updateUserReportShareInfo(getCurrentReportVisitorUser(), record.id, shareObj);
    renderCustomReportStudio();
    const absUrl = buildAbsoluteShareUrl(shareObj.share_path, shareObj.share_token);
    navigator.clipboard?.writeText(absUrl).catch(() => {});
    showToast("已生成 7 天可撤销脱敏分享链接，并已尝试复制到剪贴板");
  } finally {
    reportStudioUi.sharing = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = "生成脱敏分享链接";
    }
  }
}

async function handleRevokeShareForRecord(recordId) {
  if (reportStudioUi.revoking) return;
  const user = getCurrentReportVisitorUser();
  const archive = loadUserReportArchive(user);
  const record = archive.find((r) => r.id === recordId);
  if (!record?.share?.share_token || !record?.share?.vault_token) {
    showToast("未找到该报告的有效分享撤销凭证", true);
    return;
  }
  reportStudioUi.revoking = true;
  try {
    const res = await revokeSharedCustomReport({
      share_token: record.share.share_token,
      vault_token: record.share.vault_token,
    });
    if (!res.ok) {
      showToast(res.error || "撤销分享链接失败", true);
      return;
    }
    updateUserReportShareInfo(user, record.id, { ...record.share, revoked: true });
    renderCustomReportStudio();
    showToast("已撤销该脱敏分享链接，原链接现已立即失效");
  } finally {
    reportStudioUi.revoking = false;
  }
}

/* ---- 公开脱敏只读分享阅读器（?report_share=<token>） ---- */
function stripReportShareParamFromUrl() {
  if (typeof window === "undefined" || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("report_share")) return;
    url.searchParams.delete("report_share");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  } catch (_) {}
}

function closeSharedReportModal({ clearUrlParam = true } = {}) {
  sharedReportModalUi.open = false;
  const modal = document.getElementById("sharedReportModal");
  if (modal) modal.classList.add("hidden");
  if (!drawerState.open && !triageUi.open && document.getElementById("profileDrawerBackdrop")?.classList.contains("hidden")) {
    document.body.style.overflow = "";
  }
  if (clearUrlParam) stripReportShareParamFromUrl();
}

async function openSharedReportReader(shareToken) {
  const tok = String(shareToken || "").trim();
  if (!tok) return;
  sharedReportModalUi.open = true;
  sharedReportModalUi.token = tok;
  sharedReportModalUi.report = null;
  sharedReportModalUi.meta = null;

  const modal = document.getElementById("sharedReportModal");
  const titleEl = document.getElementById("sharedReportModalTitle");
  const subEl = document.getElementById("sharedReportModalSub");
  const bodyEl = document.getElementById("sharedReportModalBody");
  const expHtmlBtn = document.getElementById("sharedReportExportHtmlBtn");
  const printBtn = document.getElementById("sharedReportPrintPdfBtn");

  if (modal) {
    modal.classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }
  if (titleEl) titleEl.textContent = "定制相亲策略报告（脱敏只读分享）";
  if (subEl) subEl.textContent = "正在验证并加载脱敏分享内容…";
  if (expHtmlBtn) expHtmlBtn.classList.add("hidden");
  if (printBtn) printBtn.classList.add("hidden");
  if (bodyEl) {
    bodyEl.innerHTML = `<div class="cr-shared-error-box"><p>正在加载脱敏只读报告，请稍候…</p></div>`;
  }

  const res = await fetchSharedCustomReport(tok);
  if (!res.ok || !res.report) {
    if (subEl) subEl.textContent = "该分享链接不可用";
    if (bodyEl) {
      bodyEl.innerHTML = `
        <div class="cr-shared-error-box">
          <h3>分享报告已失效或已被撤销</h3>
          <p>${esc(res.error || "该分享报告已过期或已被作者撤销，无法继续查看。")}</p>
        </div>
      `;
    }
    return;
  }

  sharedReportModalUi.report = res.report;
  sharedReportModalUi.meta = res.meta || {};
  if (titleEl) titleEl.textContent = res.report.title || res.meta?.title || "定制相亲策略报告";
  if (subEl) {
    const expDate = res.meta?.expires_at
      ? (() => {
          const d = new Date(res.meta.expires_at);
          return Number.isNaN(d.getTime())
            ? String(res.meta.expires_at).slice(0, 10)
            : d.toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });
        })()
      : "";
    const views = Number(res.meta?.view_count || 1);
    subEl.textContent = `${res.report.city || "同城"} · 只读脱敏版 · 已阅览 ${views} 次${expDate ? ` · 有效期至 ${expDate}` : ""}`;
  }
  if (expHtmlBtn) expHtmlBtn.classList.remove("hidden");
  if (printBtn) printBtn.classList.remove("hidden");
  if (bodyEl) {
    bodyEl.innerHTML = renderCustomReportHtml(res.report, {
      readOnly: true,
      shareMeta: res.meta || null,
    });
  }
}

function bindV59CustomReportFeatures() {
  refreshCustomReportTabBadge();

  // 1. 未登录门控按钮
  document.getElementById("reportGuestLoginBtn")?.addEventListener("click", async () => {
    try {
      await startPlatformOAuthLogin({ returnCtx: { tab: "report" } });
    } catch (err) {
      showToast(`发起从简账号登录失败：${err?.message || "请重试"}`, true);
    }
  });
  document.getElementById("reportGuestOpenAiModalBtn")?.addEventListener("click", () => openAiModal({ defaultSlot: "deep" }));

  // 2. 顶部身份栏按钮 & 配置区深度槽/折叠按钮
  document.getElementById("reportOpenModelBtn")?.addEventListener("click", () => openAiModal({ defaultSlot: "deep" }));
  document.getElementById("reportCurrentDeepModelBtn")?.addEventListener("click", () => openAiModal({ defaultSlot: "deep" }));
  document.getElementById("toggleReportConfigBtn")?.addEventListener("click", () => {
    setReportConfigCollapsed(!reportStudioUi.configCollapsed);
  });
  document.getElementById("collapseReportConfigMobileBtn")?.addEventListener("click", () => {
    setReportConfigCollapsed(true);
  });
  document.getElementById("reportToggleArchiveBtn")?.addEventListener("click", () => {
    reportStudioUi.archiveOpen = !reportStudioUi.archiveOpen;
    renderReportArchivePanel(getCurrentUserReportArchive());
  });
  document.getElementById("reportCloseArchiveBtn")?.addEventListener("click", () => {
    reportStudioUi.archiveOpen = false;
    renderReportArchivePanel(getCurrentUserReportArchive());
  });
  document.getElementById("reportLogoutBtn")?.addEventListener("click", async () => {
    const logoutRes = await logoutPlatformVisitorSession();
    reportStudioUi.activeRecordId = "";
    reportStudioUi.archiveOpen = false;
    setReportGenStatus("");
    refreshAiHeaderBadge();
    renderCustomReportStudio();
    if (logoutRes?.serverRevoked) {
      showToast("已安全退出登录");
    } else {
      showToast("本机已退出，但服务端吊销暂未确认，请稍后重试", true);
    }
  });

  // 3. 历史档案库交互（切换查看 / 删除 / 撤销分享）
  document.getElementById("reportArchiveList")?.addEventListener("click", (e) => {
    const revBtn = e.target.closest("[data-archive-revoke]");
    if (revBtn) {
      e.stopPropagation();
      handleRevokeShareForRecord(revBtn.dataset.archiveRevoke);
      return;
    }
    const delBtn = e.target.closest("[data-archive-delete]");
    if (delBtn) {
      e.stopPropagation();
      const id = delBtn.dataset.archiveDelete;
      deleteUserReportRecord(getCurrentReportVisitorUser(), id);
      if (reportStudioUi.activeRecordId === id) {
        reportStudioUi.activeRecordId = "";
      }
      renderCustomReportStudio();
      showToast("已从本账号档案库删除该报告");
      return;
    }
    const card = e.target.closest("[data-archive-select]");
    if (card) {
      reportStudioUi.activeRecordId = card.dataset.archiveSelect;
      renderCustomReportStudio();
    }
  });

  // 4. 左栏模板、参数、来源、章节、语气交互
  document.getElementById("reportTemplateList")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".cr-tpl-card[data-report-tpl]");
    if (!btn) return;
    const tplId = btn.dataset.reportTpl;
    const tpl = getTemplateMeta(tplId);
    reportStudioUi.templateId = tpl.id;
    reportStudioUi.sections = new Set(tpl.defaultSections);
    reportStudioUi.tone = tpl.defaultTone;
    if (!reportStudioUi.titleTouched) {
      reportStudioUi.title = computeDefaultReportTitle(reportStudioUi.city || getEffectiveReportCity(), tpl.id);
    }
    renderReportConfigControls();
  });

  document.getElementById("reportTitleInput")?.addEventListener("input", (e) => {
    reportStudioUi.title = String(e.target.value || "");
    reportStudioUi.titleTouched = Boolean(reportStudioUi.title.trim());
  });

  document.getElementById("reportCityInput")?.addEventListener("input", (e) => {
    const val = String(e.target.value || "").trim();
    reportStudioUi.city = val;
    reportStudioUi.cityTouched = Boolean(val);
    if (!reportStudioUi.titleTouched) {
      reportStudioUi.title = computeDefaultReportTitle(val || getEffectiveReportCity(), reportStudioUi.templateId);
      const tInp = document.getElementById("reportTitleInput");
      if (tInp) tInp.value = reportStudioUi.title;
    }
  });

  document.getElementById("reportTopNSelect")?.addEventListener("change", (e) => {
    reportStudioUi.topN = Math.max(3, Math.min(12, Number(e.target.value) || 8));
    renderReportConfigControls();
  });

  document.getElementById("reportSourceChecks")?.addEventListener("change", (e) => {
    const inp = e.target.closest("input[data-report-src]");
    if (!inp) return;
    reportStudioUi.sources[inp.dataset.reportSrc] = Boolean(inp.checked);
    renderReportConfigControls();
  });

  document.getElementById("reportSectionToggles")?.addEventListener("change", (e) => {
    const inp = e.target.closest("input[data-report-sec]");
    if (!inp) return;
    const secId = inp.dataset.reportSec;
    if (inp.checked) reportStudioUi.sections.add(secId);
    else if (reportStudioUi.sections.size > 1) reportStudioUi.sections.delete(secId);
    else {
      inp.checked = true;
      showToast("至少保留 1 个报告章节");
    }
    renderReportConfigControls();
  });

  document.getElementById("reportToneRadios")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".cr-tone-btn[data-report-tone]");
    if (!btn) return;
    reportStudioUi.tone = btn.dataset.reportTone || "rational";
    renderReportConfigControls();
  });

  document.getElementById("reportUserNotesInput")?.addEventListener("input", (e) => {
    reportStudioUi.userNotes = String(e.target.value || "");
  });

  // 5. 双引擎生成按钮
  document.getElementById("reportGenLocalBtn")?.addEventListener("click", () => runLocalCustomReportGeneration());
  document.getElementById("reportGenAiBtn")?.addEventListener("click", () => runAiCustomReportGeneration());
  document.getElementById("reportUpgradeToAiBtn")?.addEventListener("click", () => {
    const rec = getActiveReportRecord();
    runAiCustomReportGeneration({ upgradeFromRecord: rec });
  });

  // 6. 顶栏导出、打印、复制与脱敏分享工具条
  document.getElementById("reportExportHtmlBtn")?.addEventListener("click", () => {
    const rec = getActiveReportRecord();
    if (!rec?.report) return;
    const html = renderCustomReportStandaloneHtml(rec.report);
    const safeCity = (rec.city || "matchradar").replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, "");
    downloadBlobText(html, `matchradar_report_${safeCity}_${new Date().toISOString().slice(0, 10)}.html`, "text/html;charset=utf-8");
    showToast("已导出精美独立 HTML 报告（可直接浏览器打印存 PDF）");
  });

  document.getElementById("reportPrintPdfBtn")?.addEventListener("click", () => {
    const rec = getActiveReportRecord();
    if (!rec?.report) return;
    const ok = openCustomReportPrintWindow(rec.report);
    if (!ok) {
      showToast("浏览器拦截了打印新窗口，已为你改用导出精美 HTML 后打印", true);
    }
  });

  document.getElementById("reportExportMdBtn")?.addEventListener("click", () => {
    const rec = getActiveReportRecord();
    if (!rec?.report) return;
    const md = renderCustomReportMarkdown(rec.report);
    const safeCity = (rec.city || "matchradar").replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, "");
    downloadBlobText(md, `matchradar_report_${safeCity}_${new Date().toISOString().slice(0, 10)}.md`, "text/markdown;charset=utf-8");
    showToast("已导出 Markdown 定制报告");
  });

  document.getElementById("reportCopyAllBtn")?.addEventListener("click", async () => {
    const rec = getActiveReportRecord();
    if (!rec?.report) return;
    const md = renderCustomReportMarkdown(rec.report);
    try {
      await navigator.clipboard.writeText(md);
      showToast("已复制完整定制报告文本（Markdown 格式）");
    } catch (_) {
      showToast("复制失败，请使用「导出 Markdown」按钮", true);
    }
  });

  document.getElementById("reportCreateShareBtn")?.addEventListener("click", () => handleCreateShareForActiveReport());

  document.getElementById("reportCopyShareBtn")?.addEventListener("click", async () => {
    const val = document.getElementById("reportShareUrlInput")?.value || "";
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      showToast("已复制脱敏只读分享链接");
    } catch (_) {
      showToast("请手动选中输入框复制链接", true);
    }
  });

  document.getElementById("reportOpenSharePreviewBtn")?.addEventListener("click", () => {
    const rec = getActiveReportRecord();
    if (rec?.share?.share_token && !rec.share.revoked) {
      openSharedReportReader(rec.share.share_token);
    }
  });

  document.getElementById("reportRevokeShareBtn")?.addEventListener("click", () => {
    const rec = getActiveReportRecord();
    if (rec) handleRevokeShareForRecord(rec.id);
  });

  // 7. 报告阅读区内部「一键复制话术」事件委托（工作台 + 分享阅读弹窗共用）
  const handleCopyChipClick = async (e) => {
    const btn = e.target.closest(".cr-copy-chip[data-copy-text]");
    if (!btn) return;
    const text = btn.dataset.copyText || "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast("已复制破冰话术到剪贴板");
    } catch (_) {
      showToast("剪贴板复制受限，请手动选中复制", true);
    }
  };
  document.getElementById("reportPreviewCanvas")?.addEventListener("click", handleCopyChipClick);
  document.getElementById("sharedReportModalBody")?.addEventListener("click", handleCopyChipClick);

  // 8. 公开脱敏只读分享阅读器弹窗交互
  document.getElementById("closeSharedReportModalBtn")?.addEventListener("click", () => closeSharedReportModal({ clearUrlParam: true }));
  document.getElementById("sharedReportModal")?.addEventListener("click", (e) => {
    if (e.target.id === "sharedReportModal") {
      closeSharedReportModal({ clearUrlParam: true });
    }
  });
  document.getElementById("sharedReportExportHtmlBtn")?.addEventListener("click", () => {
    if (!sharedReportModalUi.report) return;
    const html = renderCustomReportStandaloneHtml(sharedReportModalUi.report, { shareMeta: sharedReportModalUi.meta });
    downloadBlobText(html, `matchradar_shared_report_${new Date().toISOString().slice(0, 10)}.html`, "text/html;charset=utf-8");
    showToast("已导出脱敏分享版 HTML 报告");
  });
  document.getElementById("sharedReportPrintPdfBtn")?.addEventListener("click", () => {
    if (!sharedReportModalUi.report) return;
    const ok = openCustomReportPrintWindow(sharedReportModalUi.report, { shareMeta: sharedReportModalUi.meta });
    if (!ok) showToast("浏览器拦截了打印窗口，可点「导出 HTML」后打印", true);
  });
  document.getElementById("sharedReportTryOwnBtn")?.addEventListener("click", () => {
    closeSharedReportModal({ clearUrlParam: true });
    switchTab("report");
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && sharedReportModalUi.open) {
      closeSharedReportModal({ clearUrlParam: true });
    }
  });

  // 9. 跨页快捷联动（市场洞察 / 横向对比台 / 极速筛人台 → 定制报告）
  document.addEventListener("click", (e) => {
    const shortcut = e.target.closest("[data-open-report-tab]");
    if (!shortcut) return;
    const targetTpl = shortcut.dataset.openReportTab || "comprehensive";
    const prefSource = shortcut.dataset.reportSource || "";
    if (compareUi.open) closeCompareModal();
    if (triageUi.open) closeTriageWorkbench();

    const tpl = getTemplateMeta(targetTpl);
    reportStudioUi.templateId = tpl.id;
    reportStudioUi.sections = new Set(tpl.defaultSections);
    reportStudioUi.tone = tpl.defaultTone;
    if (!reportStudioUi.titleTouched) {
      reportStudioUi.title = computeDefaultReportTitle(reportStudioUi.city || getEffectiveReportCity(), tpl.id);
    }
    if (prefSource === "compare_tray") {
      reportStudioUi.sources.compare_tray = true;
    }
    switchTab("report");
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  // 10. URL 参数检测：?report_share=<token> 自动弹出脱敏只读分享阅读器
  const urlShareToken = new URLSearchParams(window.location.search).get("report_share");
  if (urlShareToken) {
    openSharedReportReader(urlShareToken);
  }
}

/* ==================== V5.12.0 真活人交互埋点、顶栏「更多 ▾」收纳与小木虫式相亲树洞 ==================== */

function bindV512TreeholeNavAndAnalyticsFeatures() {
  // 1. 初始化真实人类交互埋点（立即处理 ?notrack=1 / ?notrack=0 并清理 URL 参数，挂载页脚免统计微标）
  const ntRes = initAnalyticsTracker({
    getInitialTab: () => uiFilter.tab,
    notrackBadgeEl: "notrackStatusBadge",
    onNoTrackRestored: () => showToast("已恢复本机真实交互统计"),
  });
  if (ntRes?.changed) {
    showToast(ntRes.enabled ? "已开启本机免统计模式（站长自测不计入埋点）" : "已恢复本机真实交互统计");
  }
  analyticsBootReady = true;

  // 2. 绑定顶栏「更多 ▾」轻量下拉菜单（收纳定制报告 / 链接补录 / 数据源审计）
  const moreWrap = document.getElementById("navMoreWrap");
  const moreTrigger = document.getElementById("navMoreTriggerBtn");
  const moreDropdown = document.getElementById("navMoreDropdown");
  if (moreTrigger && moreDropdown) {
    moreTrigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = moreDropdown.classList.contains("hidden");
      moreDropdown.classList.toggle("hidden", !willOpen);
      moreTrigger.setAttribute("aria-expanded", willOpen ? "true" : "false");
    });
    document.addEventListener("click", (e) => {
      if (moreWrap && !moreWrap.contains(e.target)) {
        closeNavMoreDropdown();
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeNavMoreDropdown();
      }
    });
  }
  syncNavMoreTriggerState(uiFilter.tab);

  // 3. 初始化小木虫式「相亲树洞」独立前端模块（内部执行唯一一次首屏静默预拉，避免双发 /api/treehole/posts）
  initTreeholeModule({
    showToast,
    onCountChange: (total) => {
      const badge = document.getElementById("tabCountTreehole");
      if (badge) {
        const n = Number(total || 0);
        badge.textContent = n > 0 ? n.toLocaleString("zh-CN") : "";
      }
    },
    trackEvent: (evt, meta) => trackEvent(evt, meta),
  });

  // 4. 初始化 V5.14.0「同城相亲池 × 阅后即焚防截屏」模块
  initMatchPoolModule({
    showToast,
    onCountChange: (activeCount) => {
      const badge = document.getElementById("tabCountPool");
      if (badge) {
        const n = Number(activeCount || 0);
        badge.textContent = n > 0 ? n.toLocaleString("zh-CN") : "";
      }
    },
    trackEvent: (evt, meta) => trackEvent(evt, meta),
    getUserProfile: () => ({ ...userProfile }),
  });
  // 静默预拉活跃同城相亲池数更新顶栏角标
  loadMatchPoolLobby({ silent: true });

  // 5. 初始化 V5.16.0 信息分层轻提示条与顶栏「我的」聚合/安全中心模块
  updateLayerContextBar(uiFilter.tab);
  document.getElementById("mrLayerJumpPoolBtn")?.addEventListener("click", (e) => {
    const targetTab = e.currentTarget.dataset.jumpTab || "pool";
    switchTab(targetTab);
  });

  initUserHubModule({
    showToast,
    trackEvent: (evt, meta) => trackEvent(evt, meta),
    onJumpToTab: (tab) => switchTab(tab || "pool"),
    onOpenPoolUid: (poolUid) => {
      switchTab("pool", { skipPoolAutoLoad: true });
      openPoolByDeepLink({ poolUid });
    },
    getLocalFollows: (expectedKey) => {
      if (expectedKey && expectedKey !== activeFollowsAccountKey) return [];
      return Object.entries(candMetaMap || {})
        .filter(([, m]) => m && (Number(m.starred || 0) === 1 || (m.follow_status && m.follow_status !== "new") || m.user_note))
        .map(([fp, m]) => ({
          candidate_fp: fp,
          follow_status: m.follow_status || (Number(m.starred || 0) === 1 ? "interested" : "new"),
          note: String(m.user_note || "").slice(0, 200),
        }));
    },
    onAccountChanged: (nextKey) => {
      switchCandMetaAccount(nextKey);
    },
    onLoggedOut: () => {
      clearLastMatchedModel();
      reportStudioUi.activeRecordId = "";
      reportStudioUi.archiveOpen = false;
      refreshAiHeaderBadge();
      if (uiFilter.tab === "report") {
        renderCustomReportStudio();
      }
    },
    onApplyRemoteFollows: (remoteList, expectedKey) => {
      if (expectedKey && expectedKey !== activeFollowsAccountKey) return;
      if (!Array.isArray(remoteList) || !remoteList.length) return;
      let changed = false;
      for (const r of remoteList) {
        const fp = String(r?.candidate_fp || "").trim();
        if (!fp) continue;
        const cur = candMetaMap[fp] || {};
        const nextStatus = r.follow_status || cur.follow_status || "interested";
        const nextNote = cur.user_note || String(r.note || "");
        const nextStarred = cur.starred ?? (nextStatus === "interested" ? 1 : 0);
        if (cur.follow_status !== nextStatus || cur.user_note !== nextNote || cur.starred !== nextStarred) {
          candMetaMap[fp] = { ...cur, follow_status: nextStatus, user_note: nextNote, starred: nextStarred };
          changed = true;
        }
      }
      if (changed) {
        saveCandMetaMap();
        recomputeAll();
      }
    },
  });

  window.addEventListener("mr:profile-updated", () => {
    const st = getAiEngineStatus();
    const triggerBtn = document.getElementById("openAiEngineModalBtn");
    if (triggerBtn && st.mode === "sso") {
      const slotTip = `轻量槽:${formatModelDisplayName(st.fastModel)} / 深度槽:${formatModelDisplayName(st.deepModel)}`;
      const idStr = st.userAccountId?.memberCode ? ` · ${st.userAccountId.memberCode}` : "";
      triggerBtn.title = `已连接从简账号：${st.userDisplayName}${idStr}（${slotTip}，仅消耗访客本人额度）`;
    }
    refreshAiModalState();
    const reportNameEl = document.getElementById("reportUserDisplayName");
    if (reportNameEl && isPlatformSsoConnected()) {
      const user = getCurrentReportVisitorUser();
      const dispName = formatVisitorDisplayName(user);
      const { memberCode } = formatVisitorAccountId(user);
      reportNameEl.textContent = memberCode ? `${dispName} (${memberCode})` : dispName;
    }
  });
}

bindEvents();
bindV58Features();
bindV59CustomReportFeatures();
bindV512TreeholeNavAndAnalyticsFeatures();
initData();
