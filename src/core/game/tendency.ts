/**
 * v3.46.0 P4 · 本性（倾向四刻面）与公域评价词 —— 纯函数，零 IO。
 *
 * 斯瑞拍板（R4-Q1..Q5）：
 *   - 私域「本性」= 四刻面：淫荡 / 纯净 / 邪恶 / 善良，各 0–100，**各自累加、互不抵消**（可并存：又纯又淫、外善内恶）。
 *   - **对所有性别生效**（不再是「只记女性的堕落值」）。旧 v3.44.0 的 corruption 迁移为「淫荡」刻面。
 *   - 推演提示词里写全值 + 怎么用；界面只露最突出的 1–2 个词、不露裸数（如「本性：淫荡 · 略邪」）。
 *   - 每一轮推演回执里由模型报 TEND|{"某人":{"lust":+2}}（单次每项 −5..+5），引擎夹取落账。
 *     根据是「实际做了什么」：主动撩拨/享受被看/成事双修 → 淫荡；守礼拒诱/心无杂念 → 纯净；
 *     杀人/下毒/陷害/背信 → 邪恶；救人/守诺/施恩 → 善良。旁人的评价不改变本性（那是公域名声）。
 *   - 公域「世人评价词」marks：由公开事迹/流言生成维护，最多 6 条、每条 ≤12 字、去重、新的挤掉旧的。
 *     没被发现的事不进公域——数字与标签都不动，只有「邪恶」自己涨。
 */

import type { ReputeBook, ReputeEntry } from "./reputation";

export type TendencyFacet = "lust" | "pure" | "evil" | "kind";

export const TENDENCY_FACETS: TendencyFacet[] = ["lust", "pure", "evil", "kind"];

export const TENDENCY_LABEL: Record<TendencyFacet, string> = {
  lust: "淫荡",
  pure: "纯净",
  evil: "邪恶",
  kind: "善良",
};

/** 次要词的简称（「略邪」「略善」…） */
export const TENDENCY_SHORT: Record<TendencyFacet, string> = {
  lust: "淫",
  pure: "纯",
  evil: "邪",
  kind: "善",
};

export interface TendencySet {
  lust: number;
  pure: number;
  evil: number;
  kind: number;
}

export const TENDENCY_MAX = 100;
/** 单次每项最多涨跌 5（模型报的超出就夹取） */
export const TENDENCY_DELTA_CAP = 5;
/** 界面露出本性的门槛：低于它不写这个词 */
export const TENDENCY_SHOW_MIN = 5;
export const TENDENCY_MARKS_MAX = 6;
export const TENDENCY_MARK_LEN = 12;
export const TENDENCY_RECEIPT_NAMES_MAX = 12;

export function emptyTendency(): TendencySet {
  return { lust: 0, pure: 0, evil: 0, kind: 0 };
}

function clamp01(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(TENDENCY_MAX, Math.round(n)));
}

export function normalizeTendency(raw: unknown): TendencySet {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  return {
    lust: clamp01(r.lust),
    pure: clamp01(r.pure),
    evil: clamp01(r.evil),
    kind: clamp01(r.kind),
  };
}

export function clampTendencyDelta(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-TENDENCY_DELTA_CAP, Math.min(TENDENCY_DELTA_CAP, Math.round(n)));
}

export function hasTendency(t: TendencySet | null | undefined): boolean {
  if (!t) return false;
  return TENDENCY_FACETS.some((f) => t[f] >= TENDENCY_SHOW_MIN);
}

/** 某人的本性：存了 tend 用 tend；老存档只有 corruption 就迁成「淫荡」 */
export function tendencyOfEntry(e: Pick<ReputeEntry, "tend" | "corruption"> | null | undefined): TendencySet {
  if (!e) return emptyTendency();
  if (e.tend) return normalizeTendency(e.tend);
  const t = emptyTendency();
  if (e.corruption) t.lust = clamp01(e.corruption);
  return t;
}

/**
 * 界面只露最突出的 1–2 个词、不露裸数。
 * 例：{lust:72, pure:10, evil:33, kind:0} → 「淫荡 · 略邪」；只有一项 → 「纯净」；都没到门槛 → 「未显」。
 */
export function tendencyWords(t: TendencySet | null | undefined): string {
  const s = normalizeTendency(t);
  const ranked = TENDENCY_FACETS.map((f, i) => ({ f, v: s[f], i }))
    .filter((x) => x.v >= TENDENCY_SHOW_MIN)
    .sort((a, b) => b.v - a.v || a.i - b.i);
  if (!ranked.length) return "未显";
  const first = TENDENCY_LABEL[ranked[0].f];
  if (ranked.length === 1) return first;
  const second = ranked[1];
  const tail = second.v >= 45 ? `亦${TENDENCY_SHORT[second.f]}` : `略${TENDENCY_SHORT[second.f]}`;
  return `${first} · ${tail}`;
}

/** 推演提示词里写全值：`淫荡 72｜纯净 10｜邪恶 33｜善良 0` */
export function tendencyFullLine(t: TendencySet | null | undefined): string {
  const s = normalizeTendency(t);
  return TENDENCY_FACETS.map((f) => `${TENDENCY_LABEL[f]} ${s[f]}`).join("｜");
}

/** 推演时用的一行：`阮白：淫荡 72｜纯净 10｜邪恶 33｜善良 0（淫荡 · 略邪）` */
export function tendencyPromptLine(name: string, t: TendencySet | null | undefined): string {
  return `${name}：${tendencyFullLine(t)}（${tendencyWords(t)}）`;
}

export interface TendencyContextOptions {
  viewer: string;
  present?: string[];
  known?: string[];
  maxNpc?: number;
}

/**
 * 注入主提示词的「本性」段：主角 + 在场/相识者的四刻面全值 + 怎么用（驱动性格与自我驱动力）。
 * 没有 viewer 返回 ""。
 */
export function buildTendencyContext(book: ReputeBook | null | undefined, opts: TendencyContextOptions): string {
  const viewer = String(opts.viewer ?? "").trim().slice(0, 24);
  if (!viewer) return "";
  const chars = book?.chars || {};
  const lines: string[] = [];
  const mine = chars[viewer];
  lines.push(`- ${tendencyPromptLine(viewer + "（你）", tendencyOfEntry(mine))}`);
  const npcs: string[] = [];
  const push = (raw: string) => {
    const n = String(raw ?? "").trim().slice(0, 24);
    if (n && n !== viewer && !npcs.includes(n)) npcs.push(n);
  };
  for (const n of opts.present || []) push(n);
  for (const n of opts.known || []) push(n);
  const maxNpc = Math.max(0, Math.trunc(opts.maxNpc ?? 10));
  for (const n of npcs.slice(0, maxNpc)) {
    const where = (opts.present || []).map((x) => String(x ?? "").trim()).includes(n) ? "在场" : "相识";
    lines.push(`- ${tendencyPromptLine(n + `（${where}）`, tendencyOfEntry(chars[n]))}`);
  }
  lines.push(
    "- 本性（淫荡 / 纯净 / 邪恶 / 善良）是**私域的内在倾向**——旁人不能直接看到这些数字，只能从言行举止里感受；它驱动每个人物怎么演、怎么反应。",
    "- 淫荡：越高越会撩、越放得开、越享受被看；写她时，眼波、身体先于理智的反应都按「淫荡」来（玩家实际很淫荡，写她的不由自主也照此）。",
    "- 纯净：越高越守礼自持、心无杂念。**纯净高的 NPC 不会接受你的轻薄**——不是硬锁，而是照她的本性真的拒绝、恼怒、拂袖而去；你要磨，得先动别的筹码，或者慢慢把她的纯净磨掉（很难）。",
    "- 邪恶 / 善良：杀人越货、下毒、陷害、背信 → 邪恶↑；救人、守诺、施恩 → 善良↑。邪恶高不代表被抓住——没被发现就只是你心里更黑。",
    "【本性与世人评价 · 这一轮怎么回执】",
    "- 这一拍谁**实际显露**了什么，在文末另起一段交 ===本性回执===，下一行写 TEND|{JSON}：键是人物名，值是该人物这一拍的涨跌（只写涨跌不为 0 的项，单次每项 −5..+5）。例：",
    'TEND|{"阮白":{"lust":2},"顾砚":{"pure":3,"kind":1}}',
    "- 旁人的评价不改变本性（那是公域）；没显露就不写。",
    "- 这一拍**被外人看见/传开**的事改变了世人对谁的称呼与风评，就在同一段里另写一行 MARKS|{JSON}，列出此人**现在的**世人评价词（每条 ≤12 字，最多 6 条，新的会挤掉旧的）。例：",
    'MARKS|{"阮白":["善良守序","侠名远播"]}',
    "- 评价词可褒可贬、可混着来：善良守序、侠名、名满天下、恶贯满盈、人厌狗嫌、淫荡婊子、青楼女子、心狠手辣……没被发现的事不进公域，也不写 MARKS。",
  );
  return ["", "## 本性 · 四刻面（私域 · 驱动性格与 NPC 的自我驱动力）", ...lines].join("\n");
}

// ─── 回执解析 ─────────────────────────────────────────────────────────────

function extractJsonObject(raw: string | null | undefined): unknown {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  // 模型爱把涨跌写成 +2（JSON 不允许前导加号）——宽容地去掉 ":+2" 的加号
  const loose = s.replace(/:\s*\+(\d)/g, ":$1");
  try {
    return JSON.parse(loose);
  } catch {
    const a = loose.indexOf("{");
    const b = loose.lastIndexOf("}");
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(loose.slice(a, b + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export type TendencyDeltaMap = Record<string, Partial<TendencySet>>;

/** 解析 TEND|{JSON}：`{"阮白":{"lust":+2}}` → 只留非零、夹 ±5、最多 12 人 */
export function parseTendencyReceipt(raw: string | null | undefined): TendencyDeltaMap {
  const obj = extractJsonObject(raw);
  const out: TendencyDeltaMap = {};
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
  let n = 0;
  for (const [rawName, val] of Object.entries(obj as Record<string, unknown>)) {
    if (n >= TENDENCY_RECEIPT_NAMES_MAX) break;
    const name = rawName.trim().slice(0, 24);
    if (!name || !val || typeof val !== "object" || Array.isArray(val)) continue;
    const v = val as Record<string, unknown>;
    const d: Partial<TendencySet> = {};
    for (const f of TENDENCY_FACETS) {
      const delta = clampTendencyDelta(v[f]);
      if (delta !== 0) d[f] = delta;
    }
    if (Object.keys(d).length) {
      out[name] = d;
      n++;
    }
  }
  return out;
}

function cleanMarks(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
  const out: string[] = [];
  for (const item of list) {
    const s = String(item ?? "").trim().slice(0, TENDENCY_MARK_LEN);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= TENDENCY_MARKS_MAX) break;
  }
  return out;
}

/** 解析 MARKS|{JSON}：`{"阮白":["侠名远播"]}` → 每人最多 6 条、每条 ≤12 字、去重 */
export function parseMarksReceipt(raw: string | null | undefined): Record<string, string[]> {
  const obj = extractJsonObject(raw);
  const out: Record<string, string[]> = {};
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
  let n = 0;
  for (const [rawName, val] of Object.entries(obj as Record<string, unknown>)) {
    if (n >= TENDENCY_RECEIPT_NAMES_MAX) break;
    const name = rawName.trim().slice(0, 24);
    if (!name) continue;
    const marks = cleanMarks(val);
    if (marks.length) {
      out[name] = marks;
      n++;
    }
  }
  return out;
}

export interface TendencyChange {
  name: string;
  facet: TendencyFacet;
  delta: number;
  from: number;
  to: number;
}

export interface MarksChange {
  name: string;
  marks: string[];
}

export interface TendencyApplyResult {
  book: ReputeBook;
  changes: TendencyChange[];
  marksChanged: MarksChange[];
}

/**
 * 把一轮的 TEND / MARKS 回执落进声望簿：
 * - TEND：各刻面各自夹取累加（单次 ±5，总 0–100），记进 chars[name].tend；保留旧 corruption 镜像 = tend.lust。
 * - MARKS：整组替换该人的世人评价词（模型给的就是「现在」的全组），最多 6 条。
 * 未提及的人原样保留。
 */
export function applyTendencyReceipt(
  book: ReputeBook | null | undefined,
  input: { tendency?: string | null; marks?: string | null; round?: number },
): TendencyApplyResult {
  const chars: Record<string, ReputeEntry> = {};
  for (const [k, v] of Object.entries(book?.chars || {})) {
    chars[k] = { ...v, tend: normalizeTendency(tendencyOfEntry(v)), dualPartners: (v.dualPartners || []).map((p) => ({ ...p })) };
  }
  const changes: TendencyChange[] = [];
  const marksChanged: MarksChange[] = [];
  const round = input.round === undefined ? undefined : Math.max(0, Math.trunc(Number(input.round) || 0));

  const tendMap = parseTendencyReceipt(input.tendency);
  for (const [name, delta] of Object.entries(tendMap)) {
    if (!chars[name]) chars[name] = { name, fame: 0, dualPartners: [], tend: emptyTendency() } as ReputeEntry;
    const e = chars[name];
    const cur = normalizeTendency(e.tend);
    const next = { ...cur };
    let touched = false;
    for (const f of TENDENCY_FACETS) {
      const d = delta[f];
      if (!d) continue;
      const from = cur[f];
      const to = clamp01(from + d);
      if (to === from) continue;
      next[f] = to;
      touched = true;
      changes.push({ name, facet: f, delta: to - from, from, to });
    }
    e.tend = next;
    e.corruption = next.lust;
    if (round !== undefined && touched) e.lastRound = round;
  }

  const marksMap = parseMarksReceipt(input.marks);
  for (const [name, marks] of Object.entries(marksMap)) {
    if (!chars[name]) chars[name] = { name, fame: 0, dualPartners: [], tend: emptyTendency() } as ReputeEntry;
    const e = chars[name];
    const prev = Array.isArray(e.marks) ? e.marks : [];
    const same = prev.length === marks.length && prev.every((m, i) => m === marks[i]);
    if (same) continue;
    e.marks = marks.slice(0, TENDENCY_MARKS_MAX);
    marksChanged.push({ name, marks: e.marks });
  }

  return { book: { chars }, changes, marksChanged };
}

// ─── 人物卡初判（新人 / 还没有回执的人，本性从人物卡字眼里给个底） ───────

interface FacetRule {
  facet: TendencyFacet;
  re: RegExp;
  weight: number;
}

const FACET_RULES: FacetRule[] = [
  { facet: "lust", re: /妖女|狐媚|媚骨|媚|淫|荡|放浪|风流|多情|炉鼎|侍妾|合欢|纵欲|妖娆|狐王|狐族少主/g, weight: 18 },
  { facet: "pure", re: /圣女|冰清|清冷|高洁|守身如玉|贞|素心|清纯|不染|端庄|冰心|洁白|出尘/g, weight: 18 },
  { facet: "evil", re: /魔尊|魔头|魔域|魔族|狠辣|阴险|毒辣|凶名|杀人不眨眼|邪魅|恶毒|心狠/g, weight: 18 },
  { facet: "kind", re: /侠|善良|仁心|医者|悬壶|救死|正道|守诺|君子|剑尊|侠义|济世|慈悲/g, weight: 18 },
];

/**
 * 从人物卡的字眼里初判本性底数（只给还没被回执改过的人一个起点）：
 * 圣女 → 纯净；妖女/炉鼎/侍妾 → 淫荡；魔尊 → 邪恶；剑尊/侠/医 → 善良。看不出来 → 四项全 0。
 */
export function inferInitialTendency(sheet: unknown): TendencySet {
  const s = sheet && typeof sheet === "object" && !Array.isArray(sheet) ? (sheet as Record<string, unknown>) : {};
  const text = [s.title, s.role, s.background, s.identity, s.appearance, s.persona, s.personality, s.faction]
    .filter((x) => typeof x === "string")
    .join(" ");
  if (!text.trim()) return emptyTendency();
  const out = emptyTendency();
  for (const rule of FACET_RULES) {
    const hits = text.match(rule.re);
    const count = hits ? new Set(hits).size : 0;
    out[rule.facet] = Math.min(60, count * rule.weight);
  }
  return out;
}

/**
 * 给提示词用的「底簿」：已有回执改过的条目原样用；没有回执、本性还全零的人，
 * 从人物卡字眼里初判一个起点（不落库，只给推演看）。已有条目一律不覆盖。
 */
export function seedTendencyBook(book: ReputeBook | null | undefined, sheets: Record<string, unknown> | null | undefined): ReputeBook {
  const chars: Record<string, ReputeEntry> = {};
  for (const [k, v] of Object.entries(book?.chars || {})) {
    chars[k] = { ...v, tend: normalizeTendency(tendencyOfEntry(v)) };
  }
  for (const [name, sheet] of Object.entries(sheets || {})) {
    if (!name || !name.trim()) continue;
    const existing = chars[name];
    if (existing && hasTendency(tendencyOfEntry(existing))) continue;
    const guess = inferInitialTendency(sheet);
    if (!hasTendency(guess)) continue;
    chars[name] = existing
      ? { ...existing, tend: guess }
      : ({ name, fame: 0, dualPartners: [], tend: guess } as ReputeEntry);
  }
  return { chars };
}
