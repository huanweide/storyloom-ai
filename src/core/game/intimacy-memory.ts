/**
 * 亲密回执 / 亲密记忆（v3.26.0）
 *
 * 发生亲密后由模型交一条 `===亲密回执===` 段 + `INTIMACY|{JSON}`：
 *   { partners, acts, positions, protection, climax, summary }
 * 引擎把它落成 IntimacyRecord 存进 session.extensions.intimacy，之后每轮注入提示词——
 * 角色「记得」和谁做过什么、什么体位、是否尽兴，下一轮有身体余韵与态度上的回应。
 *
 * 怀孕只是「可能」：无防护的插入/群交记为 high，防护不详记 low；
 * 是否真的怀上仍由家庭账（resolveConceptions）按日子与概率结算，不在本轮宣布。
 */

export const INTIMACY_ACTS = ["kiss", "foreplay", "oral", "foot", "vaginal", "anal", "group", "dual", "other"] as const;
export type IntimacyAct = (typeof INTIMACY_ACTS)[number];

export const INTIMACY_ACT_LABEL: Record<IntimacyAct, string> = {
  kiss: "亲吻",
  foreplay: "爱抚前戏",
  foot: "足交",
  oral: "口交",
  vaginal: "插入做爱",
  anal: "肛交",
  group: "群交",
  dual: "双修",
  other: "其他",
};

const ACT_ALIASES: Record<string, IntimacyAct> = {
  kiss: "kiss", kissing: "kiss", 亲吻: "kiss", 接吻: "kiss", 亲: "kiss", 吻: "kiss",
  foreplay: "foreplay", 前戏: "foreplay", 爱抚: "foreplay", 抚摸: "foreplay", 摸: "foreplay",
  foot:"foot",足交:"foot",足技:"foot",
  oral: "oral", 口交: "oral", 口: "oral", 舔: "oral",
  vaginal: "vaginal", sex: "vaginal", intercourse: "vaginal", 插入: "vaginal", 性交: "vaginal",
  做爱: "vaginal", 性爱: "vaginal", 小穴: "vaginal", 插入做爱: "vaginal",
  anal: "anal", 肛交: "anal", 屁眼: "anal", 后庭: "anal", 走后门: "anal",
  group: "group", 群交: "group", 多人: "group", 多人运动: "group", 乱交: "group", threesome: "group", orgy: "group",
  dual: "dual", 双修: "dual", 合籍: "dual", 采补: "dual",
  other: "other", 其他: "other",
};

export type IntimacyProtection = "none" | "condom" | "pill" | "unknown";
export type PregnancyRisk = "none" | "low" | "high";
/** v3.37.0：有没有射在体内——受孕结算看这个（无防护 + 体内/不详）。 */
export type IntimacyEjaculation = "inside" | "outside" | "none" | "unknown";

export const EJACULATION_LABEL: Record<IntimacyEjaculation, string> = {
  inside: "射在体内",
  outside: "体外",
  none: "未到那一步",
  unknown: "未写明",
};

/** v3.44.0：这桩亲密被谁知道——决定声望（知名度）传得多远、堕落是否又添一层。 */
export type IntimacyExposure = "secret" | "witnessed" | "rumor" | "public";
export const EXPOSURE_LABEL: Record<IntimacyExposure, string> = {
  secret: "无人知晓",
  witnessed: "被人撞见",
  rumor: "流言传开",
  public: "当众·人尽皆知",
};
export function normalizeExposure(raw: unknown): IntimacyExposure {
  const k = String(raw ?? "").trim().toLowerCase();
  if (/witness|seen|撞见|撞破|看见|瞥见|偷看|旁听/.test(k)) return "witnessed";
  if (/rumor|rumour|gossip|流言|流传|传开|风言风语/.test(k)) return "rumor";
  if (/public|当众|人尽皆知|尽人皆知|公开/.test(k)) return "public";
  return "secret";
}

export const PROTECTION_LABEL: Record<IntimacyProtection, string> = {
  none: "无防护",
  condom: "用了避孕套",
  pill: "用了避孕药",
  unknown: "防护不详",
};

export const PREGNANCY_RISK_LABEL: Record<PregnancyRisk, string> = {
  none: "无",
  low: "有可能（防护不详）",
  high: "可能较高（无防护）",
};

export interface IntimacyRecord {
  id: string;
  round: number;
  partners: string[];
  acts: IntimacyAct[];
  positions: string[];
  protection: IntimacyProtection;
  climax: boolean;
  /** v3.37.0：射精位置（旧记录没有这个字段时按 unknown 看）。 */
  ejaculation?: IntimacyEjaculation;
  /** v3.44.0：曝光程度（旧记录没有时按 secret 看）。 */
  exposure?: IntimacyExposure;
  pregnancyRisk: PregnancyRisk;
  summary: string;
  at: number;
  /** true = 模型没交亲密回执、由正文/行动文本推断出来的（v3.26.0） */
  inferred?: boolean;
}

/** 模型回执解析出来的那部分（还没带 round / id / at / pregnancyRisk）。 */
export interface IntimacyDraft {
  partners: string[];
  acts: IntimacyAct[];
  positions: string[];
  protection: IntimacyProtection;
  climax: boolean;
  ejaculation?: IntimacyEjaculation;
  exposure?: IntimacyExposure;
  summary: string;
}

function strList(raw: unknown, limit = 16): string[] {
  const arr = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[、,，;；\n]+/) : [];
  const out: string[] = [];
  for (const v of arr) {
    const s = String(v ?? "").trim().slice(0, 40);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}

export function normalizeActTokens(raw: unknown): IntimacyAct[] {
  const arr = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[、,，/|;；\s]+/) : [];
  const out: IntimacyAct[] = [];
  for (const v of arr) {
    const k = String(v ?? "").trim().toLowerCase();
    if (!k) continue;
    const act = ACT_ALIASES[k] ?? (INTIMACY_ACTS.includes(k as IntimacyAct) ? (k as IntimacyAct) : undefined);
    if (act && !out.includes(act)) out.push(act);
  }
  return out;
}

export function normalizeProtection(raw: unknown): IntimacyProtection {
  const k = String(raw ?? "").trim().toLowerCase();
  if (["condom", "套", "避孕套", "安全套", "戴套", "有套"].includes(k)) return "condom";
  if (["pill", "药", "避孕药", "吃药"].includes(k)) return "pill";
  if (["none", "无", "无防护", "没戴", "没戴套", "内射", "体内", "raw"].includes(k)) return "none";
  return "unknown";
}

export function normalizeEjaculation(raw: unknown): IntimacyEjaculation {
  const k = String(raw ?? "").trim().toLowerCase();
  if (["inside", "in", "内射", "体内", "射在里面", "射进", "灌满", "射在体内"].includes(k)) return "inside";
  if (["outside", "out", "体外", "射在外面", "外面"].includes(k)) return "outside";
  if (["none", "no", "没有", "未", "没射", "未到"].includes(k)) return "none";
  return "unknown";
}

/** 怀孕可能：只在无防护/防护不详的插入或群交时非零。 */
export function pregnancyRiskFor(acts: IntimacyAct[], protection: IntimacyProtection, ejaculation: IntimacyEjaculation = "unknown"): PregnancyRisk {
  const risky = acts.includes("vaginal") || acts.includes("group");
  if (!risky) return "none";
  if (protection === "condom" || protection === "pill") return "none";
  if (ejaculation === "outside" || ejaculation === "none") return "none";
  return protection === "none" ? "high" : "low";
}

export interface IntimacyDraftInput {
  partners?: unknown;
  acts?: unknown;
  positions?: unknown;
  protection?: unknown;
  climax?: unknown;
  ejaculation?: unknown;
  summary?: unknown;
}

/** 把模型交的 JSON 文本（可带 ``` 围栏）解析成草稿；缺人或缺动作就当没有。 */
export function parseIntimacyDraft(rawText: string): IntimacyDraft | null {
  let text = String(rawText ?? "").trim();
  if (!text) return null;
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let obj: any;
  try {
    obj = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;
  const partners = strList(obj.partners);
  const acts = normalizeActTokens(obj.acts);
  if (partners.length === 0 || acts.length === 0) return null;
  return {
    partners,
    acts,
    positions: strList(obj.positions),
    protection: normalizeProtection(obj.protection),
    climax: obj.climax === true || obj.climax === "true" || obj.climax === 1,
    ejaculation: normalizeEjaculation(obj.ejaculation),
    exposure: normalizeExposure(obj.exposure),
    summary: String(obj.summary ?? "").trim().slice(0, 200),
  };
}

export function buildIntimacyRecord(input: {
  round: number;
  partners?: unknown;
  acts?: unknown;
  positions?: unknown;
  protection?: unknown;
  climax?: unknown;
  ejaculation?: unknown;
  exposure?: unknown;
  summary?: unknown;
  at?: number;
  inferred?: boolean;
}): IntimacyRecord | null {
  const round = Number.isFinite(Number(input.round)) ? Math.max(0, Math.trunc(Number(input.round))) : 0;
  const partners = strList(input.partners);
  const acts = normalizeActTokens(input.acts);
  if (partners.length === 0 || acts.length === 0) return null;
  const protection = normalizeProtection(input.protection);
  const ejaculation = normalizeEjaculation(input.ejaculation);
  const climax = input.climax === true || input.climax === "true" || input.climax === 1;
  return {
    id: `intimacy-${round}-${partners.join("+")}-${acts.join("+")}`,
    round,
    partners,
    acts,
    positions: strList(input.positions),
    protection,
    climax,
    ejaculation,
    exposure: normalizeExposure(input.exposure),
    pregnancyRisk: pregnancyRiskFor(acts, protection, ejaculation),
    summary: String(input.summary ?? "").trim().slice(0, 200),
    at: Number.isFinite(Number(input.at)) ? Number(input.at) : Date.now(),
    ...(input.inferred ? { inferred: true } : {}),
  };
}

export const INTIMACY_MAX_RECORDS = 40;

export function normalizeIntimacyRecords(raw: unknown): IntimacyRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: IntimacyRecord[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const rec = buildIntimacyRecord(r as any);
    if (!rec) continue;
    const prevAt = Number((r as any).at);
    if (Number.isFinite(prevAt)) rec.at = prevAt;
    const prevId = String((r as any).id ?? "").trim();
    if (prevId) rec.id = prevId;
    const prevRisk = (r as any).pregnancyRisk;
    if (prevRisk === "none" || prevRisk === "low" || prevRisk === "high") rec.pregnancyRisk = prevRisk;
    if ((r as any).inferred === true) rec.inferred = true;
    if (!out.some((x) => x.id === rec.id)) out.push(rec);
  }
  return out.slice(-INTIMACY_MAX_RECORDS);
}

export function appendIntimacyRecord(list: IntimacyRecord[] | undefined, rec: IntimacyRecord, max = INTIMACY_MAX_RECORDS): IntimacyRecord[] {
  const next = [...(list || []).filter((r) => r.id !== rec.id), rec];
  return next.sort((a, b) => a.round - b.round || a.at - b.at).slice(-max);
}

/** 注入后续提示词的「亲密记忆」段；没有记录返回空串。 */
export function renderIntimacyContext(records: IntimacyRecord[] | undefined): string {
  const list = records || [];
  if (list.length === 0) return "";
  const lines = list.slice(-INTIMACY_MAX_RECORDS).map((r) => {
    const acts = r.acts.map((a) => INTIMACY_ACT_LABEL[a]).join("、");
    const pos = r.positions.length ? r.positions.join("、") : "未注明";
    return `- 第${r.round}轮｜与${r.partners.join("、")}｜${acts}｜体位：${pos}｜${PROTECTION_LABEL[r.protection]}｜${r.ejaculation && r.ejaculation !== "unknown" ? EJACULATION_LABEL[r.ejaculation] + "｜" : ""}${r.climax ? "尽兴" : "未注明是否尽兴"}｜怀孕可能：${PREGNANCY_RISK_LABEL[r.pregnancyRisk]}${r.inferred ? "｜来源：正文推断" : ""}｜${r.summary || "（未写摘要）"}`;
  });
  return [
    "",
    "## 亲密记忆（你们真的做过什么——角色都记得，后续要有回应）",
    ...lines,
    "- 以上是已经发生的事：角色记得和谁做过什么、在什么体位、是否尽兴。后续正文要带着这份余韵与记忆——身体的酸痛/倦意/气息/痕迹、情绪与态度变化（亲近、羞赧、依恋、吃醋、冷淡…）都该自然表现出来，不要装作没发生。",
    "- 怀孕只是「可能」：没有防护或防护不详的插入/群交才标了可能，别自行宣布已怀孕；孕事由家庭账按时间结算。",
    "",
  ].join("\n");
}

// ── 正文推断兜底（v3.26.0）──
// 实测（2026-12-19 真机）模型有时不交 ===亲密回执=== 段：正文已经写了亲密，回执却没有。
// 这里在「没有回执」时从行动文本 + 正文里做保守推断，只为不让这段经历凭空消失；
// 认不出、或场景里叫不出任何一位在场角色名字时返回 null（宁缺勿滥）。
const KISS_RE = /亲吻|接吻|吻上|吻住|拥吻|热吻|吻了|吻着|吻她|吻他/;
// 2026-12-19 真机误报修正：原「指尖.*(滑|探|抚)」把「指尖顺着书脊滑下去」认成了前戏。
// 只认明确的爱抚词与身体落点，不再用「指尖…滑」这类泛动作。
const FOREPLAY_RE = /爱抚|前戏|抚摸|摩挲|揉捏|揉弄|探进.{0,4}(衣|裙|胸|怀里|腿|股)|解开.{0,4}(衣|扣|带|裙|裤)|宽衣|褪去.{0,4}(衣|裙|裳|裤)|衣裳.{0,6}(落|褪|解|滑)|脱.{0,4}(衣|裙|裤)|(抚|揉|捏).{0,3}(胸|腰|臀|腿|乳|肌肤)/;
const UNDERDRESS_RE = /宽衣|褪去.{0,4}(衣|裙|裳|裤)|解开.{0,4}(衣|带|扣|裙|裤)|衣裳.{0,6}(落|褪|解|滑)|脱.{0,4}(衣|裙|裤)|赤裸|赤身|肌肤相亲|玉体横陈/;
const DUAL_RE = /双修|合籍|阴阳合|周天之礼|采补|共修炉鼎/;
const ORAL_RE = /口交|含住.{0,6}(阳物|阴茎|肉棒|那话儿)|舔.{0,4}(小穴|阴|花|穴)/;
const ANAL_RE = /肛交|后庭|屁眼|走后门|菊穴/;
const VAGINAL_RE = /交欢|交合|做爱|性爱|行房|云雨|巫山|欢好|鱼水之欢|翻云覆雨|颠鸾倒凤|共赴巫山|双修|进入了?她|插入了?她|进入了?他|插入了?他|贯穿|抵进|没入.{0,4}(体内|身子|深处)|要了她|要了他/;
const GROUP_RE = /群交|多人运动|多人一起|几个人一起|三人行|轮番|一男二女|一女二男|两个女人.{0,8}一起|两女一夫/;
const CLIMAX_RE = /高潮|到了顶峰|攀上.{0,4}峰|泄了|射了|射进|内射|灌满|痉挛|尽兴|酣畅淋漓|失神/;
const EJAC_INSIDE_RE = /内射|射在里面|射进.{0,4}(里|内|体内|里面)|灌满|体内射出|射在体内/;
const EJAC_OUTSIDE_RE = /射在外面|射在体外|体外射|射在.{0,3}(外面|身上|肚皮|小腹)/;
const PROTECTION_CONDOM_RE = /戴套|戴了套|避孕套|安全套|套子|隔着一层/;
const PROTECTION_PILL_RE = /避孕药/;
const PROTECTION_NONE_RE = /内射|射在里面|射进.{0,4}(里|内|体内|里面)|射在.{0,4}(里|内|身上)|无套|没戴套|没戴套子|灌满/;
const POSITIONS: Array<{ label: string; re: RegExp }> = [
  { label: "传教士", re: /传教士|正面压|压在身下|仰躺|仰面/ },
  { label: "后入", re: /后入|背后|从后面|趴着|翘起臀|跪趴|俯身/ },
  { label: "女上", re: /女上|骑乘|骑在.{0,4}(身上|腰|胯)|观音坐莲/ },
  { label: "侧入", re: /侧入|侧躺|侧面|侧过身/ },
  { label: "站立", re: /站着|站立|抵在墙上|摁在墙上|压在墙上|按在门板/ },
  { label: "抱举", re: /抱起|抱着她走|抱着他走|腾空/ },
];

export function inferIntimacyDraftFromText(input: {
  actionText?: string;
  narrative?: string;
  partnerNames?: string[];
}): IntimacyDraft | null {
  const text = `${input.actionText || ""}\n${input.narrative || ""}`;
  if (!text.trim()) return null;
  const names = Array.from(new Set((input.partnerNames || []).map((s) => String(s || "").trim()).filter(Boolean)));
  const partners = names.filter((n) => text.includes(n)).slice(0, 8);
  if (partners.length === 0) return null;
  const acts: IntimacyAct[] = [];
  if (KISS_RE.test(text)) acts.push("kiss");
  if (FOREPLAY_RE.test(text) || /衣裳|宽衣|解.{0,3}衣带/.test(text)) acts.push("foreplay");
  if (GROUP_RE.test(text)) acts.push("group");
  if (/足交/.test(text)) acts.push("foot");
  if (ORAL_RE.test(text)) acts.push("oral");
  if (VAGINAL_RE.test(text)) acts.push("vaginal");
  if (ANAL_RE.test(text)) acts.push("anal");
  if (DUAL_RE.test(text)) acts.push("dual");
  // 只认「真的发生了亲密」：至少一个具体动作；单独一个「吻」也算（用户要的记忆里含亲吻）；
  // 只有「前戏」时必须有宽衣/赤裸之类的明确脱衣证据，否则可能是普通触碰的误报。
  if (acts.length === 0) return null;
  const strong = acts.some((a) => a === "vaginal" || a === "anal" || a === "oral" || a === "group" || a === "dual");
  const hasKiss = acts.includes("kiss");
  const hasUndress = UNDERDRESS_RE.test(text);
  if (!strong && !hasKiss && !hasUndress) return null;
  const protection: IntimacyProtection = PROTECTION_CONDOM_RE.test(text)
    ? "condom"
    : PROTECTION_PILL_RE.test(text)
      ? "pill"
      : PROTECTION_NONE_RE.test(text)
        ? "none"
        : "unknown";
  const positions: string[] = [];
  for (const p of POSITIONS) if (p.re.test(text)) positions.push(p.label);
  const climax = CLIMAX_RE.test(text);
  const ejaculation: IntimacyEjaculation = EJAC_OUTSIDE_RE.test(text) ? "outside" : EJAC_INSIDE_RE.test(text) ? "inside" : "unknown";
  const label = (a: IntimacyAct) => INTIMACY_ACT_LABEL[a];
  const summary = `据正文推断：${acts.map(label).join("、")}${positions.length ? `（${positions.join("、")}）` : ""}${climax ? "，尽兴" : ""}（模型没交亲密回执）`;
  return {
    partners,
    acts,
    positions: strong ? positions : positions.slice(0, 2),
    protection: strong ? protection : "unknown",
    climax,
    ejaculation,
    exposure: "secret",
    summary: summary.slice(0, 200),
  };
}
