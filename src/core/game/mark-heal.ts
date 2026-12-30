/**
 * v3.110.0 · 痕迹（掌印 / 鞭痕 / 蜡痕 / 齿印 / 绳痕 / 墨字…）的等级、合并、自然消退与语义治疗
 *
 * 纯函数，零 LLM / 零 DB。
 *  - 等级：轻(light) / 中(mid) / 重(heavy)。同一处同类痕迹每多落一次升一级，封顶「重」。
 *  - 自然消退：按「节」计。轻 1 节、中 2 节、重 3 节 —— 最重三节内必定消失；每过一节降一级。
 *  - 语义治疗：正文里写明已经「上药 / 敷药 / 包扎 / 揉散…」→ 降一级；写明「治好 / 痊愈 / 愈合 / 无痕…」→ 清掉。
 *  - 本人有意识：本人清清楚楚知道痕迹落在哪、多重、碰一下多疼（写进自我状态与正文规则）。
 *  - 旁人可见性：只有该部位裸露在外（衣物没有严实盖住）旁人才看得见；被衣物严实遮着只有本人知道。
 *    重/中度的疼会从动作、坐姿、抽气里露出来，旁人即使看不出痕迹也能察觉「很痛」。
 *  - 合并：同部位同种类只占一串状态（带最高等级），不再一条一掌印地堆满状态栏。
 */
import {
  ATTIRE_MARK_MAX,
  normalizeAttire,
  type AttireMark,
  type AttireState,
  type MarkGrade,
} from "./attire";

export const MARK_GRADE_LABEL: Record<MarkGrade, string> = { light: "轻", mid: "中", heavy: "重" };
/** 各级痕迹自然消退要几节：轻 1 / 中 2 / 重 3 */
export const MARK_HEAL_SECTIONS: Record<MarkGrade, number> = { light: 1, mid: 2, heavy: 3 };

const GRADE_ORDER: MarkGrade[] = ["light", "mid", "heavy"];

export function bumpGrade(g: MarkGrade): MarkGrade {
  return g === "light" ? "mid" : "heavy";
}
/** 剩余节数 → 等级：≥3 重、2 中、1 轻、≤0 消失 */
export function gradeForRemaining(remaining: number): MarkGrade | null {
  if (remaining >= 3) return "heavy";
  if (remaining === 2) return "mid";
  if (remaining === 1) return "light";
  return null;
}

/** 部位词（长的在前，前缀匹配用） */
const PART_WORDS = [
  "左胸", "右胸", "左小腿", "右小腿", "外阴", "肛周",
  "左臀", "右臀", "臀中", "屁股", "后臀", "臀",
  "胸口", "前胸", "胸部", "胸乳", "胸", "乳",
  "后背", "背部", "背", "后腰", "腰间", "腰侧", "腰",
  "小腹", "腹部", "腹", "左腿", "右腿", "腿根", "大腿", "小腿", "腿",
  "左脚", "右脚", "脚背", "脚踝", "脚", "左足", "右足", "足", "脚心",
  "左肩", "右肩", "肩头", "肩", "左臂", "右臂", "手臂", "手腕", "手背", "手",
  "左脸", "右脸", "脸颊", "脸", "脖颈", "颈侧", "后颈", "颈", "喉",
];

/** 状态栏 / 正文里的口语部位名 */
const PART_DISPLAY: Record<string, string> = {
  臀: "屁股", 臀中: "屁股", 屁股: "屁股", 后臀: "屁股",
  胸: "胸部", 胸口: "胸部", 前胸: "胸部", 胸部: "胸部", 胸乳: "胸部",
  背: "后背", 后背: "后背", 背部: "后背",
  腹: "小腹", 腹部: "小腹", 小腹: "小腹",
  腰: "腰", 腰间: "腰", 腰侧: "腰侧", 后腰: "后腰",
  腿: "腿", 大腿: "大腿", 腿根: "腿根", 足: "脚", 脚心: "脚心", 脚背: "脚背", 脚踝: "脚踝",
  颈: "脖颈", 颈侧: "颈侧", 后颈: "后颈", 喉: "喉",
};

/** 老数据 / 没写部位的痕迹：按种类给默认部位 */
const DEFAULT_PART_BY_KIND: Record<string, string> = {
  掌印: "臀",
  鞭痕: "臀",
  蜡痕: "胸",
  齿印: "肩",
  绳痕: "手腕",
  绑痕: "手腕",
  墨字: "",
  疤痕: "",
};

function partDisplay(part: string): string {
  return PART_DISPLAY[part] || part || "";
}

export function markGradeLabel(g: MarkGrade): string {
  return MARK_GRADE_LABEL[g];
}

/** 解析一条痕迹（兼容只有 label + at 的老数据）：种类、部位、等级、已过节数、次数 */
export interface ResolvedMark {
  kind: string;
  part: string;
  grade: MarkGrade;
  age: number;
  count: number;
  sec?: number;
  at: number;
  /** 例：屁股掌印（重） */
  text: string;
}

export function parseMarkLabel(rawLabel: string): { kind: string; part: string; grade?: MarkGrade } {
  let body = String(rawLabel || "").trim();
  let grade: MarkGrade | undefined;
  const gm = body.match(/^(.+?)[（(]\s*(重|中|轻)\s*[)）]\s*$/);
  if (gm) {
    body = gm[1].trim();
    grade = gm[2] === "重" ? "heavy" : gm[2] === "中" ? "mid" : "light";
  }
  // 1) 「掌印·左臀」/「左臀·掌印」
  const sep = body.match(/^(.+?)\s*[·・|｜]\s*(.+)$/);
  if (sep) {
    const a = sep[1].trim();
    const b = sep[2].trim();
    const aPart = PART_WORDS.includes(a);
    const bPart = PART_WORDS.includes(b);
    if (aPart && !bPart) return { kind: b, part: a, ...(grade ? { grade } : {}) };
    return { kind: a, part: b, ...(grade ? { grade } : {}) };
  }
  // 2) 「左臀掌印」：部位词在前缀
  for (const w of PART_WORDS) {
    if (body.length > w.length && body.startsWith(w)) {
      return { kind: body.slice(w.length).trim() || "痕", part: w, ...(grade ? { grade } : {}) };
    }
  }
  // 3) 只有种类（含「墨字「…」」）
  const kindOnly = body.match(/^([^「]+)/);
  const kind = (kindOnly ? kindOnly[1] : body).trim() || body || "痕";
  const def = DEFAULT_PART_BY_KIND[kind] ?? "";
  return { kind, part: def, ...(grade ? { grade } : {}) };
}

export function resolveMark(m: AttireMark): ResolvedMark {
  const p = parseMarkLabel(m.label);
  const kind = (m.kind || p.kind || "痕").trim();
  const part = (m.part || p.part || "").trim();
  const grade: MarkGrade = m.grade && GRADE_ORDER.includes(m.grade) ? m.grade : p.grade || "light";
  const age = Math.max(0, Math.floor(Number(m.age) || 0));
  const count = Math.max(1, Math.floor(Number(m.count) || 1));
  return {
    kind, part, grade, age, count,
    ...(m.sec != null && Number.isFinite(Number(m.sec)) ? { sec: Math.floor(Number(m.sec)) } : {}),
    at: Number(m.at) || 0,
    text: `${part ? partDisplay(part) : ""}${kind}（${MARK_GRADE_LABEL[grade]}）`,
  };
}

/** 一处痕迹合并后的状态（同部位同种类） */
export interface MergedMark {
  key: string;
  kind: string;
  part: string;
  grade: MarkGrade;
  age: number;
  count: number;
  remaining: number;
  at: number;
  /** 「屁股掌印（重）」 */
  text: string;
  /** 本人的感受（随等级） */
  feeling: string;
}

const MARK_FEELING: Record<MarkGrade, string> = {
  light: "只剩浅浅一点印子，碰着不太疼了",
  mid: "还泛着红，碰一下就疼，坐着得悄悄挪开",
  heavy: "火辣辣地肿疼，一坐下去就忍不住抽气，走路都得侧着避开",
};

export function mergeAttireMarks(marks: AttireMark[] | undefined | null): MergedMark[] {
  const out = new Map<string, MergedMark>();
  for (const m of marks || []) {
    if (!m || typeof m !== "object") continue;
    const r = resolveMark(m);
    const key = `${r.kind}|${r.part}`;
    const prev = out.get(key);
    if (!prev) {
      out.set(key, {
        key, kind: r.kind, part: r.part, grade: r.grade, age: r.age, count: r.count,
        remaining: Math.max(0, MARK_HEAL_SECTIONS[r.grade] - r.age),
        at: r.at, text: r.text, feeling: MARK_FEELING[r.grade],
      });
    } else {
      const grade = GRADE_ORDER.indexOf(r.grade) > GRADE_ORDER.indexOf(prev.grade) ? r.grade : prev.grade;
      const age = Math.min(prev.age, r.age);
      const count = prev.count + r.count;
      const at = Math.max(prev.at, r.at);
      out.set(key, {
        key, kind: r.kind, part: r.part, grade, age, count, at,
        remaining: Math.max(0, MARK_HEAL_SECTIONS[grade] - age),
        text: `${r.part ? partDisplay(r.part) : ""}${r.kind}（${MARK_GRADE_LABEL[grade]}）`,
        feeling: MARK_FEELING[grade],
      });
    }
  }
  return [...out.values()];
}

/** 落一处痕迹（同部位同种类合并升级：轻→中→重；每落一次 age 归零重新计时） */
export type MarkInput = string | { point?: import("./attire").MarkPoint; label?: string; kind?: string; part?: string; grade?: MarkGrade };

export function addAttireMark(
  attire: AttireState,
  input: MarkInput,
  nowMs: number = Date.now(),
  sectionIndex?: number,
): { attire: AttireState; merged: boolean; text: string } {
  const a = normalizeAttire(attire);
  const marks: AttireMark[] = (a.marks || []).map((m) => ({ ...m }));
  const parsed = typeof input === "string" ? parseMarkLabel(input) : (() => {
    const label = String(input.label || "").trim();
    const fromLabel = label ? parseMarkLabel(label) : { kind: "", part: "" };
    const kind = (input.kind || fromLabel.kind || "痕").trim();
    const part = (input.part || fromLabel.part || DEFAULT_PART_BY_KIND[kind] || "").trim();
    const grade = input.grade || ("grade" in fromLabel ? (fromLabel as { grade?: MarkGrade }).grade : undefined);
    return { kind, part, ...(grade ? { grade } : {}) };
  })();
  const kind = (parsed.kind || "痕").trim();
  const part = (parsed.part || "").trim();
  const incoming: MarkGrade = parsed.grade || "light";
  const point=typeof input!=="string"?input.point:undefined;
  const location=point ? {point} : {};
  const idx = marks.findIndex((m) => {
    const r = resolveMark(m);
    return r.kind === kind && r.part === part;
  });
  if (idx >= 0) {
    const cur = resolveMark(marks[idx]);
    const top = GRADE_ORDER.indexOf(incoming) > GRADE_ORDER.indexOf(cur.grade) ? incoming : cur.grade;
    const next: AttireMark = {
      ...marks[idx], ...location,
      ...((kind==="鞭痕"||kind==="掌印") && point ? {traces:[...(marks[idx].traces??(marks[idx].point?[marks[idx].point!]:[])),point].slice(-8)}:{}),
      kind, part,
      grade: bumpGrade(top),
      age: 0,
      count: cur.count + 1,
      at: nowMs,
      ...(sectionIndex != null ? { sec: sectionIndex } : {}),
    };
    marks[idx] = next;
    return { attire: { ...a, marks: marks.slice(-ATTIRE_MARK_MAX) }, merged: true, text: resolveMark(next).text };
  }
  const mk: AttireMark = {
    ...location,
    ...((kind==="鞭痕"||kind==="掌印") && point ? {traces:[point]}:{}),
    label: `${kind}${part ? `·${part}` : ""}`,
    at: nowMs,
    kind, part,
    grade: incoming,
    age: 0,
    count: 1,
    ...(sectionIndex != null ? { sec: sectionIndex } : {}),
  };
  marks.push(mk);
  return { attire: { ...a, marks: marks.slice(-ATTIRE_MARK_MAX) }, merged: false, text: resolveMark(mk).text };
}

/**
 * 过了一节（或几节）：每条痕迹按真实节号差自然恢复。
 *  - 第一次看到（sec 缺省）只记下节号，不降级（老档/新落痕的起算点）。
 *  - 重 3 节 / 中 2 节 / 轻 1 节内必定消失。
 */
export function tickAttireMarksBySection(
  attire: AttireState,
  sectionIndex: number,
  nowMs: number = Date.now(),
): { attire: AttireState; changed: boolean; healed: string[] } {
  const a = normalizeAttire(attire);
  if (!a.marks?.length) return { attire: a, changed: false, healed: [] };
  const now = Number.isFinite(sectionIndex) ? Math.max(0, Math.floor(sectionIndex)) : 0;
  const out: AttireMark[] = [];
  const healed: string[] = [];
  let changed = false;
  for (const m of a.marks) {
    const r = resolveMark(m);
    // 真实时间兜底：真毫秒时间戳超过 3 天的旧痕照样清掉（与节计数并存，谁先到算谁）
    if (m.at > 1e12 && nowMs - m.at > 3 * 24 * 60 * 60 * 1000) { healed.push(r.text); changed = true; continue; }
    const base: AttireMark = {
      ...m, kind: r.kind, part: r.part, grade: r.grade, age: r.age, count: r.count,
    };
    if (r.sec == null) {
      out.push({ ...base, sec: now });
      changed = true;
      continue;
    }
    const elapsed = now - r.sec;
    if (elapsed <= 0) { out.push(base); continue; }
    const remainingBefore = MARK_HEAL_SECTIONS[r.grade] - r.age;
    const remainingAfter = remainingBefore - elapsed;
    changed = true;
    if (remainingAfter <= 0) { healed.push(r.text); continue; }
    const g = gradeForRemaining(remainingAfter);
    if (!g) { healed.push(r.text); continue; }
    out.push({ ...base, grade: g, age: MARK_HEAL_SECTIONS[g] - remainingAfter, sec: now });
  }
  const next: AttireState = { ...a };
  if (out.length) next.marks = out; else delete next.marks;
  return { attire: next, changed, healed };
}

export type MarkTreatMode = "lighten" | "clean";

function partMatches(markPart: string, want?: string): boolean {
  if (!want) return true;
  const w = want.trim();
  if (!w) return true;
  if (markPart === w) return true;
  if (markPart && (markPart.includes(w) || w.includes(markPart))) return true;
  // 「臀」与「左臀 / 右臀 / 屁股」互相算同部位
  const butt = ["臀", "左臀", "右臀", "臀中", "屁股"];
  if (butt.includes(markPart) && (butt.includes(w) || w === "屁股")) return true;
  return false;
}

/** 治疗一处（或全部）痕迹：lighten 降一级；clean 直接消掉 */
export function treatAttireMarks(
  attire: AttireState,
  opts: { part?: string; kind?: string; mode?: MarkTreatMode; sectionIndex?: number } = {},
): { attire: AttireState; changed: boolean; treated: string[] } {
  const a = normalizeAttire(attire);
  const mode = opts.mode || "lighten";
  const text = String(a.marks?.length ? "" : "");
  void text;
  const marks = (a.marks || []).map((m) => ({ ...m }));
  const out: AttireMark[] = [];
  const treated: string[] = [];
  let changed = false;
  for (const m of marks) {
    const r = resolveMark(m);
    const hit = partMatches(r.part, opts.part) && (!opts.kind || r.kind === opts.kind || r.kind.includes(opts.kind));
    if (!hit) { out.push({ ...m, kind: r.kind, part: r.part, grade: r.grade, age: r.age, count: r.count }); continue; }
    changed = true;
    if (mode === "clean") { treated.push(r.text); continue; }
    const remainingBefore = MARK_HEAL_SECTIONS[r.grade] - r.age;
    const remainingAfter = remainingBefore - 1;
    const g = gradeForRemaining(remainingAfter);
    if (!g) { treated.push(r.text); continue; }
    out.push({
      ...m, kind: r.kind, part: r.part, grade: g, age: MARK_HEAL_SECTIONS[g] - remainingAfter, count: r.count,
      ...(opts.sectionIndex != null ? { sec: Math.floor(opts.sectionIndex) } : {}),
    });
  }
  const next: AttireState = { ...a };
  if (out.length) next.marks = out; else delete next.marks;
  return { attire: next, changed, treated };
}

const NARRATIVE_CLEAN = /(治好|痊愈|愈合|无痕|不留痕|痕迹全消|痕跡全消|伤痕尽消|痕迹尽消|尽数洗净|污痕洗尽|痕迹淡去|淡去无痕|全消了|完全好了|彻底好了|好得干干净净)/;
const NARRATIVE_LIGHTEN = /(上药|敷药|涂药|抹药|擦药|上了药|上些药|服药|药膏|药粉|药酒|伤药|草药敷|敷上|包扎|缠好|缠上|冰敷|热敷|冷敷|揉开|揉散|揉一揉|消肿|消了肿|消炎|处理伤口|上了伤药|仔细处理|处置了伤|涂抹药)/;
const NARRATIVE_HURT = /(痕|伤|印|肿|红|疼|痛|掌印|鞭痕|蜡痕|齿印|绳痕|淤|疤痕|血迹|火辣辣|破皮|青紫)/;
const NARRATIVE_ALL = /(浑身|全身|满身|身上|遍体)/;

/**
 * 语义治疗：正文里把治疗写完了 → 痕迹跟着故事走。
 *  - 「上药 / 敷药 / 包扎 / 揉散 / 冰敷…」→ 该处降一级（并重新计时）
 *  - 「治好 / 痊愈 / 愈合 / 无痕 / 痕迹尽消…」→ 该处清掉
 *  - 文本提到具体部位（左臀 / 胸口 / 后背…）→ 只治那些部位；没提部位或说「全身 / 身上」→ 全部。
 *  - 文本完全没提到疼 / 痕 / 伤 / 肿 / 红 → 不触发（避免「洗手」「料理」之类误判）。
 */
export function healAttireMarksFromNarrative(
  attire: AttireState,
  narrative: string,
  sectionIndex?: number,
): { attire: AttireState; changed: boolean; mode: MarkTreatMode | null; treated: string[] } {
  const a = normalizeAttire(attire);
  const t = String(narrative || "");
  if (!a.marks?.length || !t.trim() || !NARRATIVE_HURT.test(t)) {
    return { attire: a, changed: false, mode: null, treated: [] };
  }
  const mode: MarkTreatMode | null = NARRATIVE_CLEAN.test(t) ? "clean" : NARRATIVE_LIGHTEN.test(t) ? "lighten" : null;
  if (!mode) return { attire: a, changed: false, mode: null, treated: [] };
  const merged = mergeAttireMarks(a.marks);
  let parts: string[] = [];
  if (!NARRATIVE_ALL.test(t)) {
    for (const g of merged) {
      if (!g.part) continue;
      if (t.includes(g.part) || t.includes(partDisplay(g.part))) parts.push(g.part);
      // 「臀 / 屁股」泛称也治左臀右臀
      if (partMatches(g.part, "臀") && /(臀|屁股)/.test(t)) parts.push(g.part);
      if (partMatches(g.part, "胸") && /(胸|乳)/.test(t)) parts.push(g.part);
      if (partMatches(g.part, "腿") && /(腿|膝)/.test(t)) parts.push(g.part);
      if (partMatches(g.part, "背") && /(背|脊)/.test(t)) parts.push(g.part);
    }
    parts = [...new Set(parts)];
  }
  if (!parts.length) parts = [""]; // 没点名部位 → 全部
  let cur = a;
  let changed = false;
  const treated: string[] = [];
  for (const part of parts) {
    const res = treatAttireMarks(cur, { part: part || undefined, mode, sectionIndex });
    if (res.changed) { cur = res.attire; changed = true; treated.push(...res.treated); }
  }
  return { attire: cur, changed, mode, treated };
}

// ─── 旁人可见性 · 本人意识 ────────────────────────────────────────────────

type PartClass = "butt" | "chest" | "back" | "belly" | "leg" | "foot" | "arm" | "neck" | "other";

function partClass(part: string): PartClass {
  const p = part || "";
  if (!p) return "other";
  if (/(臀|屁股|肛周|外阴)/.test(p)) return "butt";
  if (/(胸|乳)/.test(p)) return "chest";
  if (/背/.test(p)) return "back";
  if (/(腰|腹)/.test(p)) return "belly";
  if (/腿/.test(p)) return "leg";
  if (/(足|脚)/.test(p)) return "foot";
  if (/(手|臂|肩)/.test(p)) return "arm";
  if (/(颈|脖|喉)/.test(p)) return "neck";
  return "other";
}

const SLOT_COVER_LABEL: Record<string, string> = {
  armor: "甲胄", outer: "外袍", top: "上衫", intimate: "里衣", bottom: "下裳", underwear: "内裤", hosiery: "腿袜", shoes: "鞋袜", accessory: "配饰",
};

function slotStrictlyWorn(a: AttireState, slot: string): boolean {
  const w = (a.worn as Record<string, { state?: string } | undefined>)[slot];
  return !!w && (w.state || "worn") === "worn";
}

/**
 * 这处痕迹此刻旁人看不看得见。
 * 只有衣物「严实穿着」（state=worn）才算盖住；半褪 / 松脱 / 脱下都算露出来。
 */
export function markCoverInfo(attire: AttireState, part: string): { visible: boolean; coveredBy: string } {
  const a = normalizeAttire(attire);
  const cls = partClass(part);
  const pick = (slots: string[]): string => {
    for (const s of slots) if (slotStrictlyWorn(a, s)) return SLOT_COVER_LABEL[s] || s;
    return "";
  };
  let cover = "";
  switch (cls) {
    case "butt": cover = pick(["bottom", "underwear", "outer"]); break;
    case "chest": cover = pick(["top", "intimate", "outer", "armor"]); break;
    case "back": cover = pick(["outer", "top", "intimate", "armor"]); break;
    case "belly": cover = pick(["intimate", "top", "bottom", "outer", "armor"]); break;
    case "leg": cover = pick(["bottom", "hosiery"]); break;
    case "foot": cover = pick(["shoes", "hosiery"]); break;
    case "arm": cover = pick(["intimate", "outer", "top", "armor"]); break;
    default: cover = "";
  }
  return cover ? { visible: false, coveredBy: cover } : { visible: true, coveredBy: "" };
}

export interface MarkDetail extends MergedMark {
  /** 悬浮态看的详细一行 */
  detail: string;
  visible: boolean;
  coveredBy: string;
}

/** 合并 + 可见性 + 感受：状态栏悬浮 / 正文状态行共用的那一份详细数据 */
export function markDetails(attire: AttireState): MarkDetail[] {
  const a = normalizeAttire(attire);
  return mergeAttireMarks(a.marks || []).map((g) => {
    const cover = markCoverInfo(a, g.part);
    const where = g.part ? partDisplay(g.part) : "身上（未记明处）";
    const see = cover.visible
      ? `露在外面：在场的人一眼能看见${g.grade === "light" ? "。" : "，也会觉出你疼。"}`
      : `被${cover.coveredBy}严实遮着：旁人看不见，只有本人知道这里的疼；脱衣、掀开或走光露出这处才会被旁人看见。`;
    const detail = `${g.text}｜部位：${where}｜等级：${MARK_GRADE_LABEL[g.grade]}（自然恢复共需 ${MARK_HEAL_SECTIONS[g.grade]} 节，已过 ${g.age} 节，还剩 ${g.remaining} 节）｜叠加：${g.count} 次｜本人清楚打在哪儿：${g.feeling}｜${see}`;
    return { ...g, detail, visible: cover.visible, coveredBy: cover.coveredBy };
  });
}

/** 状态栏悬浮用的简短详细 */
export function markDetailLine(g: MergedMark, attire: AttireState): string {
  const d = markDetails(attire).find((x) => x.key === g.key);
  return d ? d.detail : `${g.text}｜已过 ${g.age} 节，还剩 ${g.remaining} 节自然消退｜本人清楚这里的疼`;
}

/** 正文 / prompt 里的编号状态行：痕迹：1. 屁股掌印（重） 2. 胸部鞭痕（轻） */
export function marksStatusLine(attire: AttireState): string {
  const ds = markDetails(attire);
  if (!ds.length) return "";
  return `痕迹：${ds.map((d, i) => `${i + 1}. ${d.text}`).join(" ")}`;
}

/** 给正文模型看的痕迹段（含本人意识与旁人可见性） */
export function marksContextLines(name: string, attire: AttireState): string[] {
  const a = normalizeAttire(attire);
  const ds = markDetails(a);
  if (!ds.length) return [];
  const who = name || "本人";
  return ds.map((d, i) => {
    const where = d.part ? partDisplay(d.part) : "身上（未记明处）";
    const see = d.visible
      ? `此处此刻裸露在外，在场的人看得见${d.grade === "light" ? "" : `，也会从${who}的神态动作里看出很痛`}`
      : `此处被${d.coveredBy}严实遮着，旁人看不见，只有${who}自己知道疼；只有这处裸露（脱衣/掀起/走光）才会被旁人看见`;
    return `${i + 1}. ${d.text} —— ${d.kind}落在${where}，${MARK_GRADE_LABEL[d.grade]}度；${d.count > 1 ? `叠了 ${d.count} 次；` : ""}已过 ${d.age} 节，自然消退还需 ${d.remaining} 节；${who}本人清楚这处是怎么来的、${d.feeling}；${see}。`;
  });
}

/** 痕迹相关的正文规则（附在衣着可见性段后） */
export { MARKS_CONTEXT_RULES } from "./mark-context-rules";
