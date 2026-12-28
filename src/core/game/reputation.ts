/**
 * v3.44.0 声望值（知名度）与堕落值（女性的淫乱值）＋ 双修人物统计。
 *
 * 纯函数、零依赖：
 * - 声望 fame（0–100）：知名度。越高，越多素未谋面的人听过你的名字与传闻；越低，陌生人根本不知道你是谁。
 * - 堕落 corruption（0–100，只记女性）：淫乱值。越高越容易动情、放得开，也越容易被有心人盯上、试探、引到色色遭遇里。
 * - 双修人物 dualPartners：与谁双修过、各几次。双修人物统计会推高声望（每多一位新对象、对方越有名，加得越多）。
 *
 * 写入入口：
 * - applyIntimacyToRepute：引擎每轮按「亲密回执」更新（谁是参与者、做了什么、曝光到什么程度）。
 * - applyDualRepute：详细互动里点「双修」时结算（直接 + 双修人物 1 次）。
 * - adjustRepute：手动增减（极少用；测试与特定玩法）。
 *
 * v3.46.0（P4）起：原「堕落（只记女性）」改为私域「本性」四刻面（淫荡 / 纯净 / 邪恶 / 善良，见 tendency.ts），
 * 对所有性别生效；`corruption` 字段保留兼容，恒等于 `tend.lust`（淫荡）。公域加 `marks` 世人评价词。
 */
import {
  buildTendencyContext,
  emptyTendency,
  hasTendency,
  normalizeTendency,
  tendencyOfEntry,
  tendencyWords,
  TENDENCY_MARKS_MAX,
  TENDENCY_MARK_LEN,
  type TendencySet,
} from "./tendency";

export type ReputeExposure = "secret" | "witnessed" | "rumor" | "public";

export interface DualPartner {
  name: string;
  count: number;
  lastRound?: number;
}

export interface ReputeEntry {
  name: string;
  /** 0–100 知名度 */
  fame: number;
  /** 社会评价和知名度分账，旧档从中性开始。 */
  standing?: number;
  /** 0–100 淫乱/淫荡（旧字段，保留兼容；恒等于 tend.lust） */
  corruption?: number;
  /** v3.46.0：私域本性四刻面（淫荡 / 纯净 / 邪恶 / 善良），各 0–100、互不抵消 */
  tend?: TendencySet;
  /** v3.46.0：公域世人评价词（可褒可贬、可混；最多 6 条，每条 ≤12 字） */
  marks?: string[];
  /** 双修人物统计 */
  dualPartners?: DualPartner[];
  lastRound?: number;
}

export interface ReputeBook {
  chars: Record<string, ReputeEntry>;
}

export const REPUTE_MAX = 100;
export const REPUTE_NAME_MAX = 24;
export const REPUTE_DUAL_MAX = 24;
export const REPUTE_CHARS_MAX = 120;

export const FAME_TIERS: { min: number; label: string }[] = [
  { min: 0, label: "无名之辈" },
  { min: 10, label: "略有耳闻" },
  { min: 25, label: "小有名气" },
  { min: 45, label: "声名鹊起" },
  { min: 65, label: "名动一方" },
  { min: 85, label: "天下闻名" },
];

export const CORRUPTION_TIERS: { min: number; label: string }[] = [
  { min: 0, label: "冰清玉洁" },
  { min: 10, label: "春心微澜" },
  { min: 25, label: "情窦已开" },
  { min: 45, label: "纵情声色" },
  { min: 65, label: "放浪形骸" },
  { min: 85, label: "沉溺欲海" },
];

/** 各种亲密动作给女性堕落值的底分（与亲密回执的 acts 词表一致）。 */
export const ACT_CORRUPTION_WEIGHT: Record<string, number> = {
  kiss: 1,
  foreplay: 2,
  oral: 3,
  vaginal: 5,
  anal: 5,
  group: 7,
  dual: 4,
  other: 1,
};
export const CORRUPTION_CLIMAX_BONUS = 1;
/** 曝光程度 → 所有参与者的声望增量（知名度靠「被人知道」）。 */
export const EXPOSURE_FAME: Record<ReputeExposure, number> = {
  secret: 0,
  witnessed: 2,
  rumor: 4,
  public: 7,
};
/** 曝光程度 → 女性额外的堕落增量（被看见、被议论会推着她往下走）。 */
export const EXPOSURE_CORRUPTION: Record<ReputeExposure, number> = {
  secret: 0,
  witnessed: 1,
  rumor: 2,
  public: 3,
};
/** 双修人物统计 → 声望：新对象 +2 起（对方每 25 声望再多 +1），旧对象再双修 +1。 */
export const DUAL_FAME_BASE = 2;
export const DUAL_FAME_PARTNER_STEP = 25;
export const DUAL_FAME_REPEAT = 1;

export function clampRepute(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(REPUTE_MAX, Math.round(n)));
}

export function fameTier(fame: number): string {
  const n = clampRepute(fame);
  let label = FAME_TIERS[0].label;
  for (const t of FAME_TIERS) if (n >= t.min) label = t.label;
  return label;
}

export function corruptionTier(corruption: number): string {
  const n = clampRepute(corruption);
  let label = CORRUPTION_TIERS[0].label;
  for (const t of CORRUPTION_TIERS) if (n >= t.min) label = t.label;
  return label;
}

export function normalizeReputeExposure(raw: unknown): ReputeExposure {
  const k = String(raw ?? "").trim().toLowerCase();
  if (/witness|seen|撞见|撞破|看见|瞥见|偷看|旁听/.test(k)) return "witnessed";
  if (/rumor|rumour|gossip|流言|流传|传开|风言风语/.test(k)) return "rumor";
  if (/public|当众|人尽皆知|尽人皆知|公开/.test(k)) return "public";
  return "secret";
}

export function emptyReputeBook(): ReputeBook {
  return { chars: {} };
}

function cleanName(raw: unknown): string {
  return String(raw ?? "").trim().slice(0, REPUTE_NAME_MAX);
}

export function normalizeReputeBook(raw: unknown): ReputeBook {
  const src = raw && typeof raw === "object" ? (raw as { chars?: unknown }).chars : null;
  if (!src || typeof src !== "object") return emptyReputeBook();
  const chars: Record<string, ReputeEntry> = {};
  const keys = Object.keys(src as Record<string, unknown>).slice(0, REPUTE_CHARS_MAX);
  for (const key of keys) {
    const r = (src as Record<string, any>)[key];
    if (!r || typeof r !== "object") continue;
    const name = cleanName(r.name || key);
    if (!name) continue;
    const entry: ReputeEntry = { name, fame: clampRepute(r.fame) };
    if(Number.isFinite(r.standing)) entry.standing=Math.max(-100,Math.min(100,Math.round(r.standing)));
    const hadCorruption = r.corruption !== undefined && r.corruption !== null;
    const tend = normalizeTendency(r.tend ?? (hadCorruption ? { lust: r.corruption } : undefined));
    if (r.tend !== undefined && r.tend !== null) {
      entry.tend = tend;
      entry.corruption = tend.lust;
    } else if (hadCorruption) {
      entry.corruption = clampRepute(r.corruption);
      entry.tend = tend;
    }
    if (Array.isArray(r.marks)) {
      const marks: string[] = [];
      for (const m of r.marks) {
        const s = String(m ?? "").trim().slice(0, TENDENCY_MARK_LEN);
        if (s && !marks.includes(s)) marks.push(s);
        if (marks.length >= TENDENCY_MARKS_MAX) break;
      }
      if (marks.length) entry.marks = marks;
    }
    const partners: DualPartner[] = [];
    if (Array.isArray(r.dualPartners)) {
      for (const p of r.dualPartners) {
        if (!p || typeof p !== "object") continue;
        const pn = cleanName((p as any).name);
        if (!pn || pn === name || partners.some((x) => x.name === pn)) continue;
        const count = Math.max(1, Math.min(999, Math.trunc(Number((p as any).count) || 1)));
        const item: DualPartner = { name: pn, count };
        if (Number.isFinite(Number((p as any).lastRound))) item.lastRound = Math.max(0, Math.trunc(Number((p as any).lastRound)));
        partners.push(item);
        if (partners.length >= REPUTE_DUAL_MAX) break;
      }
    }
    if (partners.length) entry.dualPartners = partners;
    if (Number.isFinite(Number(r.lastRound))) entry.lastRound = Math.max(0, Math.trunc(Number(r.lastRound)));
    chars[name] = entry;
  }
  return { chars };
}

/** 读某人的声望档案（没有就返回零值，不写入 book）。 */
export function reputeOf(book: ReputeBook | null | undefined, name: string): ReputeEntry {
  const key = cleanName(name);
  const hit = book?.chars?.[key];
  if (hit) return hit;
  return { name: key, fame: 0, dualPartners: [] };
}

export interface ReputeChange {
  name: string;
  field: "fame" | "corruption" | "dual";
  delta: number;
  from?: number;
  to?: number;
  partner?: string;
}

function cloneBook(book: ReputeBook | null | undefined): ReputeBook {
  const chars: Record<string, ReputeEntry> = {};
  for (const [k, v] of Object.entries(book?.chars || {})) {
    chars[k] = {
      ...v,
      dualPartners: (v.dualPartners || []).map((p) => ({ ...p })),
      ...(v.tend ? { tend: { ...v.tend } } : {}),
      ...(v.marks ? { marks: [...v.marks] } : {}),
    };
  }
  return { chars };
}

function entryIn(b: ReputeBook, name: string): ReputeEntry {
  if (!b.chars[name]) b.chars[name] = { name, fame: 0, dualPartners: [], tend: emptyTendency() };
  return b.chars[name];
}

function bump(e: ReputeEntry, field: "fame" | "corruption", delta: number, changes: ReputeChange[], round?: number): void {
  if (!delta) return;
  const from = field === "fame" ? e.fame : Math.max(e.corruption ?? 0, e.tend?.lust ?? 0);
  const to = clampRepute(from + delta);
  if (to === from) return;
  if (field === "fame") {
    e.fame = to;
  } else {
    e.corruption = to;
    e.tend = { ...(e.tend || emptyTendency()), lust: to };
  }
  if (round !== undefined) e.lastRound = round;
  changes.push({ name: e.name, field, delta: to - from, from, to });
}

export interface IntimacyReputeInput {
  me: string;
  partners: string[];
  acts: string[];
  exposure?: unknown;
  climax?: boolean;
  round: number;
  /** 是不是女性（堕落只记女性）。 */
  isFemale: (name: string) => boolean;
}

export interface ReputeUpdateResult {
  book: ReputeBook;
  changes: ReputeChange[];
}

/**
 * 按一次亲密回执更新：参与者 = 主角 + partners（去重去主角）。
 * - v3.46.0 起「淫荡」刻面对**所有参与者**生效（不分性别）：+= 动作底分之和 + 尽兴 +1 + 曝光附加；corruption 镜像同步（旧档兼容）；
 * - 所有参与者的声望 += 曝光声望 + 双修人物统计带来的声望；
 * - acts 含 dual（双修）时，参与者两两记入双修人物统计：新对象 +1 人（声望 +2 起，对方每 25 声望再 +1），旧对象 +1 次（声望 +1）。
 */
export function applyIntimacyToRepute(book: ReputeBook | null | undefined, input: IntimacyReputeInput): ReputeUpdateResult {
  const b = cloneBook(book);
  const changes: ReputeChange[] = [];
  const me = cleanName(input.me);
  if (!me) return { book: b, changes };
  const partners: string[] = [];
  for (const raw of input.partners || []) {
    const n = cleanName(raw);
    if (n && n !== me && !partners.includes(n)) partners.push(n);
  }
  const everyone = [me, ...partners];
  const acts = (input.acts || []).map((a) => String(a ?? "").trim().toLowerCase()).filter(Boolean);
  const exposure = normalizeReputeExposure(input.exposure);
  const round = Math.max(0, Math.trunc(Number(input.round) || 0));
  const actSum = acts.reduce((s, a) => s + (ACT_CORRUPTION_WEIGHT[a] ?? 0), 0);
  const isDual = acts.includes("dual");
  const exposureFame = EXPOSURE_FAME[exposure];
  const exposureCorruption = EXPOSURE_CORRUPTION[exposure];

  for (const name of everyone) {
    const e = entryIn(b, name);
    // v3.46.0：淫荡刻面对所有参与者生效（不再只记女性）；corruption 字段保留为 tend.lust 的镜像
    const gain = actSum + (input.climax ? CORRUPTION_CLIMAX_BONUS : 0) + exposureCorruption;
    bump(e, "corruption", gain, changes, round);
    let dualFame = 0;
    if (isDual) {
      const list = e.dualPartners || (e.dualPartners = []);
      for (const other of everyone) {
        if (other === name) continue;
        const hit = list.find((p) => p.name === other);
        if (hit) {
          hit.count = Math.min(999, hit.count + 1);
          hit.lastRound = round;
          dualFame += DUAL_FAME_REPEAT;
        } else if (list.length < REPUTE_DUAL_MAX) {
          list.push({ name: other, count: 1, lastRound: round });
          const otherFame = clampRepute(reputeOf(book, other).fame);
          dualFame += DUAL_FAME_BASE + Math.floor(otherFame / DUAL_FAME_PARTNER_STEP);
          changes.push({ name, field: "dual", partner: other, delta: 1 });
        }
      }
    }
    const fameGain = exposureFame + dualFame;
    bump(e, "fame", fameGain, changes, round);
    if (!e.lastRound) e.lastRound = round;
  }
  return { book: b, changes };
}

/** 详细互动里点「双修」：当作一次尽兴的双修结算（无曝光声望；有双修人物统计与女性堕落）。 */
export function applyDualRepute(
  book: ReputeBook | null | undefined,
  input: { a: string; b: string; round: number; isFemale: (name: string) => boolean },
): ReputeUpdateResult {
  return applyIntimacyToRepute(book, {
    me: input.a,
    partners: [input.b],
    acts: ["dual"],
    exposure: "secret",
    climax: true,
    round: input.round,
    isFemale: input.isFemale,
  });
}

/** 手动增减（极少用：特殊玩法给某人加/减声望或堕落）。可传负数。 */
export function adjustRepute(
  book: ReputeBook | null | undefined,
  input: { name: string; fame?: number; corruption?: number; round?: number },
): ReputeUpdateResult {
  const b = cloneBook(book);
  const changes: ReputeChange[] = [];
  const name = cleanName(input.name);
  if (!name) return { book: b, changes };
  const e = entryIn(b, name);
  const round = input.round === undefined ? undefined : Math.max(0, Math.trunc(Number(input.round) || 0));
  if (Number(input.fame)) bump(e, "fame", Math.trunc(Number(input.fame)), changes, round);
  if (Number(input.corruption)) bump(e, "corruption", Math.trunc(Number(input.corruption)), changes, round);
  return { book: b, changes };
}

/** 把结算变化写成给人看的几行（详细互动结算卡用）。 */
export function describeReputeChanges(changes: ReputeChange[]): string[] {
  const lines: string[] = [];
  for (const c of changes) {
    if (c.field === "fame") {
      lines.push(`${c.name} 声望 ${c.delta > 0 ? "+" : ""}${c.delta} → ${c.to}（${fameTier(c.to ?? 0)}）`);
    } else if (c.field === "corruption") {
      lines.push(`${c.name} 本性·淫荡 ${c.delta > 0 ? "+" : ""}${c.delta} → ${c.to}（${corruptionTier(c.to ?? 0)}）`);
    } else if (c.field === "dual" && c.partner) {
      lines.push(`${c.name} 双修人物 +1：${c.partner}`);
    }
  }
  return lines;
}

function dualText(entry: ReputeEntry): string {
  const list = entry.dualPartners || [];
  if (!list.length) return "";
  return list.map((p) => `${p.name}×${p.count}`).join("、");
}

export interface ReputeLineOptions {
  isFemale: (name: string) => boolean;
  withDual?: boolean;
}

/**
 * 一行摘要：`声望 18（略有耳闻）｜世人称：侠名远播｜本性：淫荡 · 略邪｜双修人物：顾砚×2`
 * v3.46.0 起：公域 = 声望 + 世人评价词；私域 = 本性（只露最突出 1–2 个词、不露裸数）；不再叫「堕落」、不分男女都可有。
 */
export function reputeLine(entry: ReputeEntry, opts: ReputeLineOptions): string {
  const parts: string[] = [`声望 ${clampRepute(entry.fame)}（${fameTier(entry.fame)}）`];
  if (entry.standing !== undefined) parts.push(`名声 ${entry.standing}（与知名度分开，仅知情者按见闻反应）`);
  if (Array.isArray(entry.marks) && entry.marks.length) parts.push(`世人称：${entry.marks.join("、")}`);
  const tend = tendencyOfEntry(entry);
  if (hasTendency(tend)) parts.push(`本性：${tendencyWords(tend)}`);
  if (opts.withDual !== false) {
    const d = dualText(entry);
    if (d) parts.push(`双修人物：${d}`);
  }
  return parts.join("｜");
}

/** 简报（传音 / NPC 自主动向 的提示词里用）：`顾砚：声望 4（无名之辈）；阮白：声望 18（略有耳闻）｜堕落 12（春心微澜）…` */
export function buildReputeBrief(book: ReputeBook | null | undefined, names: string[], opts: ReputeLineOptions): string {
  const seen: string[] = [];
  const out: string[] = [];
  for (const raw of names) {
    const name = cleanName(raw);
    if (!name || seen.includes(name)) continue;
    seen.push(name);
    out.push(`${name}：${reputeLine(reputeOf(book, name), opts)}`);
    if (out.length >= 12) break;
  }
  return out.join("；");
}

export interface ReputeContextOptions {
  viewer: string;
  isFemale: (name: string) => boolean;
  present?: string[];
  known?: string[];
  maxNpc?: number;
}

/**
 * 注入主提示词的段落（无 viewer 返回 ""）。
 * 内容 = 主角自己的声望/堕落/双修人物 + 在场与相识者的数值 + 这些数字该怎么用（NPC 自我驱动力）。
 */
export function buildReputeContext(book: ReputeBook | null | undefined, opts: ReputeContextOptions): string {
  const viewer = cleanName(opts.viewer);
  if (!viewer) return "";
  const b = book || emptyReputeBook();
  const mine = reputeOf(b, viewer);
  const lines: string[] = [];
  lines.push(`- ${viewer}（你）：${reputeLine(mine, { isFemale: opts.isFemale })}`);
  const npcs: string[] = [];
  const push = (raw: string) => {
    const n = cleanName(raw);
    if (n && n !== viewer && !npcs.includes(n)) npcs.push(n);
  };
  for (const n of opts.present || []) push(n);
  for (const n of opts.known || []) push(n);
  for (const p of mine.dualPartners || []) push(p.name);
  const maxNpc = Math.max(0, Math.trunc(opts.maxNpc ?? 10));
  for (const n of npcs.slice(0, maxNpc)) {
    const e = reputeOf(b, n);
    const where = (opts.present || []).map(cleanName).includes(n) ? "在场" : "相识";
    lines.push(`- ${n}（${where}）：${reputeLine(e, { isFemale: opts.isFemale })}`);
  }
  lines.push(
    "- 声望是知名度：越高，素未谋面的人越可能听过你的名字、传闻与事迹，称呼、态度、警惕或巴结也会跟着变；越低，陌生人根本不知道你是谁，也不在意你。",
    "- 世人称：是公域的评价词——世人怎么讲你（可褒可贬、可混着来）。没被外人看见、传开的事不进公域：声望数字与评价词都不动；被发现了，才会多出「恶名」之类的词，并引来寻仇、惧怕或疏远。",
    "- 本性（淫荡 / 纯净 / 邪恶 / 善良）是私域的内在倾向，见下段——它驱动每个人物怎么演、怎么反应；不再只记女子，人人都有。",
    "- 双修人物统计会推高声望：每多一位双修对象、或与旧对象再添往来，都会成为流言、窥探与求欢的由头；对方越有名，传得越快。",
    "【自我驱动力 · NPC 不是等主角开口的背景板】",
    "- 按各自性格、立场、欲望与上面这些数值主动出手：试探、挑逗、邀约双修、设局、争风吃醋、散布流言，甚至她们彼此之间也会有色色遭遇。主角本性越发外露、或声望渐响时，这种事只会更多；不必每一次都等主角先开口。",
    "- 写到了就如实收尾：真的发生了亲密（无论成与不成、主角还是旁人），交 ===亲密回执=== 与 INTIMACY|{JSON}，并在 exposure 里写明有没有被人撞见、是否已传成流言或当众；声望与双修人物统计据此更新，本性按回执另交 TEND（见下）。没发生就不写。",
  );
  const tend = buildTendencyContext(b, { viewer, present: opts.present, known: opts.known, maxNpc: opts.maxNpc });
  return ["", "## 声望与本性（世情人心 · 别人怎么看你，她们又是什么样）", ...lines, tend].join("\n");
}

/** 从人物卡判断是不是女性：先看 gender/sex；缺省时从称号、身份、外貌里的女儿家字眼保守推断（判断不了按非女性算）。 */
export function femaleResolverFromSheets(sheets: Record<string, any> | null | undefined): (name: string) => boolean {
  return (name: string) => {
    const s = sheets && typeof sheets === "object" ? (sheets as Record<string, any>)[name] : null;
    if (!s || typeof s !== "object") return false;
    const raw = String(s.gender ?? s.sex ?? "").trim();
    if (raw) {
      if (/其他|other|非二元/i.test(raw)) return false;
      if (/女|female|woman|girl/i.test(raw) && !/男/.test(raw)) return true;
      if (/男|male/i.test(raw) && !/女/.test(raw)) return false;
    }
    const text = [s.title, s.role, s.identity, s.appearance].filter((x) => typeof x === "string").join(" ");
    return /女|她|娘|妃|夫人|姑娘|小姐|侍女|圣女|仙子|妖女|妇人|少女|母/.test(text);
  };
}
