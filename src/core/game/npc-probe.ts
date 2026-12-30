/**
 * NPC 幕间探针（npc-probe）—— 「NPC 也有自己的日子」的节拍器 + 导演
 *
 * 用户定调（2026-12-19）：
 *   「NPC 传音也就是我们设计的信息裂变 + NPC 间互动性……也做成可以显示的，与我们相同逻辑，
 *    比如 A 与 B 交易也是一样的讨价还价——物品转移；A 与 B 切磋战斗也是语义推演，没有什么区别；
 *    当然他们没必要投骰子浪费时间；就是后台语义：比如在下个回合、某几个回合后默认触发一次探针
 *    （不一定要，有理由才干事情，也有限制——裂变也不能太多，为了防止刷屏）」
 *   「NPC 可以自发聊出新角色、新人物，不要只是 LLM 正文提及；LLM 也记录对方卡（如对方的妻子、爸爸还没出现）；
 *    每个人有自己的生活与战斗。」
 *
 * 这一层只做三件事，全部是纯函数（零 IO、零模型调用、零 Math.random 当判据）：
 *   ① `shouldRunProbe` —— 该不该在这轮探一次：每章上限 + 最小间隔 + 不抢开场 + 必须有由头；
 *   ② `pickProbeCast`  —— 谁来跟谁来、干什么（递话 / 谈买卖 / 切磋），同 seed 同结果；
 *   ③ `toFeedItem`     —— 把一次探针的结果整理成「世界动态」条目（WorldFeed 的 FeedItem 形状），
 *                          面板上能看到，不再只在后台悄悄发生；
 *   另附 `rankCandidates`（有动机的人优先）与 `pickNewAcquaintance`（从聊天结果里收新人物，去重/滤泛称/每次至多 1 个）。
 *
 * 设计边界（与既有模块的关系）：
 *   · 真正的「怎么谈、打没打赢、东西到没到手」仍然走 `world-social-round` 的 `runSocialCall`（同一批交互函数），
 *     这里不另造一套判定；`kind` 三个值正好对应现有动词：`transmission` ↔ `talk`、`trade` ↔ `trade`、`spar` ↔ `spar`（语义推演，不投骰）。
 *   · 本模块**不接进**任何主流程（由接线方在回合结束后调用并把结果写进 session.extensions「npcProbes」之类的新键）。
 *   · 时间戳 `at` 由调用方传（`at?: number`）；不传时 `toFeedItem` 才用 `Date.now()` 兜一个数字，不做判定。
 */

import { isGenericName, looksLikePersonName } from "./character-admission";
import { isPlayerAlias } from "./world-social";

// ── 类型与常量 ──────────────────────────────────────────────────────────────

export type ProbeKind = "transmission" | "trade" | "spar";

export const PROBE_KINDS: ProbeKind[] = ["transmission", "trade", "spar"];

export const PROBE_KIND_LABEL: Record<ProbeKind, string> = {
  transmission: "递话",
  trade: "谈买卖",
  spar: "切磋",
};

/** 每章最多探几次（防刷屏的第一道闸） */
export const DEFAULT_PROBE_CAP = 3;
/** 两次探针之间至少相隔多少轮（第 3 轮探过，最早第 5 轮才可能再探） */
export const DEFAULT_PROBE_MIN_GAP = 2;
/** 第 1 轮是开场，世界不抢跑：最早第 2 轮才可能探 */
export const DEFAULT_PROBE_MIN_ROUND = 2;

export interface ProbeState {
  /** 上一次探针发生在第几轮（全局轮号）；从没探过 = undefined */
  lastProbeRound?: number;
  /** 本章已用掉几次探针（换章时由调用方把它归零；lastProbeRound 可保留当间隔参照） */
  probeCountThisChapter?: number;
}

export interface ProbeDecision {
  run: boolean;
  /** 说给人听的缘由——为什么探 / 为什么不探，不许黑箱 */
  reason: string;
}

export interface ShouldRunProbeInput {
  round: number;
  state?: ProbeState | null;
  /** 有没有由头：进行中的伏笔、NPC 未了的动机、时间推进到半天/一天、刚发生了大事……没有就不探 */
  hasReason?: boolean;
  /** 每章上限，默认 3；0 = 关闭探针 */
  capPerChapter?: number;
  /** 最小间隔轮数，默认 2 */
  minGapRounds?: number;
  /** 最早从第几轮开始，默认 2（第 1 轮永不触发） */
  minRound?: number;
  /** 确定性种子：同 seed 同 round 同结果（只影响 chance 抽签，可复现） */
  seed?: number;
  /**
   * 过了全部结构闸门后的抽签概率，0–1，默认 1（都过了就触发）。
   * 想「有由头也不是每轮必动、但又可复现」就传 0.5 之类——抽签用 FNV-1a(seed|round)，不用 Math.random。
   */
  chance?: number;
  /** 由头的一句话说明（如「藏经阁的旧账还悬着」），只拼进 reason，不参与判定 */
  why?: string;
}

export interface PickProbeCastInput {
  /** 候选 NPC 名（通常先过 `rankCandidates` 排好序） */
  candidates: string[];
  /** 玩家正面对/在场的人：幕间探针避开他们（留给你眼前这出戏），全被避开时返回 null */
  present?: string[];
  /** 额外要避开的名字（如主角本人） */
  exclude?: string[];
  seed?: number;
}

export interface ProbeCast {
  actor: string;
  target: string;
  kind: ProbeKind;
  /** 这一手的由头（给 LLM / world-relay 的 brief） */
  reason: string;
}

export interface ProbeTranscriptLine {
  from: string;
  text: string;
}

/** 与 WorldFeed 的 FeedItem 对齐：面板「世界动态」直接渲染它 */
export interface ProbeFeedItem {
  id: string;
  at: number;
  round: number;
  kind: ProbeKind;
  from: string;
  to: string;
  preview: string;
  transcript: ProbeTranscriptLine[];
}

export interface ToFeedItemInput {
  actor: string;
  target: string;
  kind: ProbeKind;
  preview: string;
  transcript: ProbeTranscriptLine[];
  round: number;
  /** 毫秒时间戳；不传则用 Date.now() 兜一个 */
  at?: number;
}

export interface CandidateHint {
  name: string;
  /** 他身上的动机/议程（world-drive 的 drive.reason、npc-minds 的 pursuit 都行） */
  drives?: string[];
  /** 上一次动是第几轮（越小越久没动；没动过 = undefined） */
  lastActiveRound?: number;
}

export interface AcquaintanceSuggestion {
  name: string;
  relationTo?: string;
  hint?: string;
}

export interface NewAcquaintance {
  name: string;
  relationTo?: string;
  hint?: string;
}

// ── 小工具 ────────────────────────────────────────────────────────────────

/** FNV-1a 32 位散列（与 world-agents 的 hashInt 同族；这里始终返回无符号整数） */
function fnv1a(text: string): number {
  let h = 2166136261;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function toInt(v: unknown, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.trunc(n);
}

function cleanName(raw: unknown, max = 40): string {
  return String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function collapse(raw: unknown): string {
  return String(raw ?? "").replace(/\s+/g, " ").trim();
}

function normalizeKind(raw: unknown): ProbeKind {
  return raw === "trade" || raw === "spar" || raw === "transmission" ? raw : "transmission";
}

const KIND_PHRASE: Record<ProbeKind, string> = {
  transmission: "递了一句话",
  trade: "谈了一笔买卖",
  spar: "切磋了一手",
};

// ── ① 该不该探 ─────────────────────────────────────────────────────────────

/**
 * 幕间探针的唯一裁决口。顺序：轮次合法 → 不抢开场 → 每章上限 → 最小间隔 → 必须有由头 → 确定性抽签。
 * 任何一关不过都返回 `{ run: false, reason }`，reason 是能直接给人看的中文。
 */
export function shouldRunProbe(input: ShouldRunProbeInput): ProbeDecision {
  const round = toInt(input?.round, NaN);
  if (!Number.isFinite(round) || round < 1) {
    return { run: false, reason: "轮次无效，不触发幕间探针" };
  }
  const minRound = Math.max(0, toInt(input.minRound, DEFAULT_PROBE_MIN_ROUND));
  if (round < minRound) {
    return {
      run: false,
      reason: `第 ${round} 轮太早——开场先让玩家落笔，第 ${minRound} 轮起才可能有幕后`,
    };
  }
  const cap = Math.max(0, toInt(input.capPerChapter, DEFAULT_PROBE_CAP));
  const used = Math.max(0, toInt(input.state?.probeCountThisChapter, 0));
  if (cap <= 0) {
    return { run: false, reason: "幕间探针已关闭（本章上限 0 次）" };
  }
  if (used >= cap) {
    return { run: false, reason: `本章幕间探针已到上限（${used}/${cap} 次），留着下章` };
  }
  const rawLast = input.state?.lastProbeRound;
  const hasLast = rawLast !== undefined && rawLast !== null && Number.isFinite(Number(rawLast));
  const last = hasLast ? Math.trunc(Number(rawLast)) : null;
  const minGap = Math.max(0, toInt(input.minGapRounds, DEFAULT_PROBE_MIN_GAP));
  if (last !== null) {
    const gap = round - last;
    if (gap < minGap) {
      return {
        run: false,
        reason: `离上次幕后（第 ${last} 轮）才 ${gap} 轮，至少隔 ${minGap} 轮才再探`,
      };
    }
  }
  if (input.hasReason !== true) {
    return { run: false, reason: "没有由头——世界不乱动（有伏笔、未了动机或时间推移才值得探一次）" };
  }
  const seed = Number.isFinite(Number(input.seed)) ? Math.trunc(Number(input.seed)) : 1;
  const p = input.chance === undefined ? 1 : Math.min(1, Math.max(0, Number.isFinite(Number(input.chance)) ? Number(input.chance) : 0));
  if (p <= 0) {
    return { run: false, reason: "有由头，但抽签概率为 0（seed 抽签不启用这轮）" };
  }
  if (p < 1) {
    const roll = fnv1a(`${seed}|probe-roll|${round}`) / 4294967296;
    if (roll >= p) {
      return { run: false, reason: `有由头，但这轮确定性抽签没中（seed=${seed}，可复现）` };
    }
  }
  const why = collapse(input.why).slice(0, 60);
  const head = why ? `有由头（${why}）` : "有由头";
  const gapText = last === null ? "本章首次幕间探针" : `距上次（第 ${last} 轮）${round - last} 轮`;
  return {
    run: true,
    reason: `${head}，${gapText}，将用掉本章第 ${used + 1}/${cap} 次`,
  };
}

// ── ② 谁跟谁、干什么 ───────────────────────────────────────────────────────

/**
 * 从候选里挑 1 个发起者 + 1 个对象 + 1 种往来（全确定性）。
 *
 * 规约：
 *   · 候选先去掉空名、主角别名（你/我/主角/玩家）、泛称（店小二/众人/老者…），并去重；
 *   · `present` 是「玩家正面对的人」——**严格避开**：避开后不足 2 人 → 返回 null（宁可不探，也不在你眼前抢戏）；
 *   · `exclude` 里的人同样不参与；
 *   · actor 与 target 必不同；kind 由 seed 决定（transmission / trade / spar 各 1/3）。
 */
export function pickProbeCast(input: PickProbeCastInput): ProbeCast | null {
  const present = new Set((input?.present || []).map((n) => cleanName(n)).filter(Boolean));
  const exclude = new Set((input?.exclude || []).map((n) => cleanName(n)).filter(Boolean));
  const seen = new Set<string>();
  const pool: string[] = [];
  for (const raw of input?.candidates || []) {
    const n = cleanName(raw);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    if (isPlayerAlias(n) || isGenericName(n)) continue;
    if (present.has(n) || exclude.has(n)) continue;
    pool.push(n);
  }
  if (pool.length < 2) return null;
  const seed = Number.isFinite(Number(input?.seed)) ? Math.trunc(Number(input?.seed)) : 1;
  const n = pool.length;
  const actorIdx = fnv1a(`${seed}|actor`) % n;
  const offset = 1 + (fnv1a(`${seed}|target`) % (n - 1));
  const targetIdx = (actorIdx + offset) % n;
  const actor = pool[actorIdx];
  const target = pool[targetIdx];
  const kind = PROBE_KINDS[fnv1a(`${seed}|kind`) % PROBE_KINDS.length] || "transmission";
  return { actor, target, kind, reason: probeReason(kind, actor, target) };
}

/** 某种往来的一句由头（给 LLM 的 brief；不写死具体台词、不写死结果） */
function probeReason(kind: ProbeKind, actor: string, target: string): string {
  switch (kind) {
    case "trade":
      return `${actor}想同${target}谈一笔买卖——各自出什么、换多少，当面讨价还价`;
    case "spar":
      return `${actor}手痒，想同${target}切磋一手、试个深浅（点到为止，语义推演，不投骰）`;
    case "transmission":
    default:
      return `${actor}有句话想私下带给${target}——由头由他当下的处境与动机决定`;
  }
}

// ── ③ 世界动态条目 ─────────────────────────────────────────────────────────

const PREVIEW_MAX = 120;
const TRANSCRIPT_MAX_LINES = 16;
const TRANSCRIPT_TEXT_MAX = 300;

function defaultPreview(kind: ProbeKind, from: string, to: string): string {
  const a = from || "某人";
  const b = to || "某人";
  switch (kind) {
    case "trade":
      return `${a}与${b}谈成了一笔买卖`;
    case "spar":
      return `${a}同${b}切磋了一手`;
    case "transmission":
    default:
      return `${a}给${b}递了一句话`;
  }
}

/**
 * 把一次幕间探针的结果整理成「世界动态」条目（WorldFeed 的 FeedItem 形状）。
 *
 *   · 返回新对象、不修改入参；固定 8 个键：id, at, round, kind, from, to, preview, transcript；
 *   · id 由内容散列而来（同输入同 id，重放不会撞出两个不同的 id）；
 *   · preview 压空白、≤120 字；为空时用一句与 kind 相符的兜底；
 *   · transcript 去空行、裁剪超长文本（≤300 字/行）、最多保留 16 行。
 */
export function toFeedItem(input: ToFeedItemInput): ProbeFeedItem {
  const from = cleanName(input?.actor);
  const to = cleanName(input?.target);
  const kind = normalizeKind(input?.kind);
  const round = Math.max(0, toInt(input?.round, 0));
  const at = input?.at !== undefined && input.at !== null && Number.isFinite(Number(input.at))
    ? Math.trunc(Number(input.at))
    : Date.now();

  const rawTranscript: ProbeTranscriptLine[] = Array.isArray(input?.transcript) ? input.transcript : [];
  const transcript: ProbeTranscriptLine[] = [];
  for (const line of rawTranscript) {
    if (!line || typeof line !== "object") continue;
    const lf = cleanName((line as ProbeTranscriptLine).from);
    const lt = collapse((line as ProbeTranscriptLine).text).slice(0, TRANSCRIPT_TEXT_MAX);
    if (!lf || !lt) continue;
    transcript.push({ from: lf, text: lt });
    if (transcript.length >= TRANSCRIPT_MAX_LINES) break;
  }

  let preview = collapse(input?.preview).slice(0, PREVIEW_MAX);
  if (!preview) {
    preview = transcript.length
      ? `${transcript[0].from}：${transcript[0].text}`.slice(0, PREVIEW_MAX)
      : defaultPreview(kind, from, to);
  }

  const digest = fnv1a(`${from}|${to}|${kind}|${preview}`).toString(16).padStart(8, "0").slice(0, 8);
  const id = `probe-r${round}-${kind}-${digest}`;

  return { id, at, round, kind, from, to, preview, transcript };
}

// ── ④ 候选排序 ─────────────────────────────────────────────────────────────

/**
 * 给候选排优先权（纯函数）：
 *   ① 身上有动机/议程（drives 非空）的人优先；动机条数多的更优先；
 *   ② 同为有/无动机时，越久没动过的越先（lastActiveRound 小；没动过 = 最久）；
 *   ③ 还相同就按名字码位升序（确定性，不用 localeCompare）。
 * 空名、主角别名、泛称丢弃；同名只留一条（取动机条数更多、lastActiveRound 更小的那份）。
 * 返回名字数组，不改入参。
 */
export function rankCandidates(list: CandidateHint[], round: number): string[] {
  const now = Number.isFinite(Number(round)) ? Math.trunc(Number(round)) : 0;
  type Row = { name: string; driveCount: number; last: number };
  const byName = new Map<string, Row>();
  for (const item of list || []) {
    if (!item || typeof item !== "object") continue;
    const name = cleanName((item as CandidateHint).name);
    if (!name || isPlayerAlias(name) || isGenericName(name)) continue;
    const rawDrives = (item as CandidateHint).drives;
    const drives: string[] = Array.isArray(rawDrives) ? rawDrives : [];
    const driveCount = new Set(drives.map((d) => collapse(d)).filter(Boolean)).size;
    const rawLast = (item as CandidateHint).lastActiveRound;
    const last = rawLast !== undefined && rawLast !== null && Number.isFinite(Number(rawLast))
      ? Math.min(Math.trunc(Number(rawLast)), now)
      : Number.NEGATIVE_INFINITY;
    const prev = byName.get(name);
    if (!prev) {
      byName.set(name, { name, driveCount, last });
    } else {
      prev.driveCount = Math.max(prev.driveCount, driveCount);
      prev.last = Math.min(prev.last, last);
    }
  }
  const rows = [...byName.values()];
  rows.sort((a, b) => {
    if (b.driveCount !== a.driveCount) return b.driveCount - a.driveCount;
    if (a.last !== b.last) return a.last < b.last ? -1 : 1;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
  return rows.map((r) => r.name);
}

// ── ⑤ 新人物：去重 / 滤泛称 / 每次至多 1 个 ─────────────────────────────────

const GENERIC_SUFFIXES = [
  "老者", "老人", "老翁", "老妇", "老头", "老太太", "妇人", "妇女", "汉子", "壮汉", "大汉",
  "少年", "少女", "孩子", "孩童", "小孩", "婴儿", "青年", "中年人", "男子", "女子", "男人", "女人",
  "姑娘", "掌柜", "老板娘", "小二", "伙计", "店小二", "道人", "道士", "僧人", "和尚", "尼姑",
  "修士", "散修", "弟子", "门人", "侍卫", "护卫", "守卫", "侍女", "丫鬟", "仆人", "家丁", "管家",
  "路人", "百姓", "平民", "众人", "人群", "士兵", "将士", "兵卒", "侠客", "刀客", "剑客", "刺客", "书生", "秀才",
];

const WRAPPING_RE = /^[\s"'“”‘’「」『』《》【】\[\]]+|[\s"'“”‘’「」『』《》【】\[\]]+$/g;
/** 量词/指示词开头：「一个老者」「一位公子」「那位护卫」「几位修士」「众人」 */
const QUANTIFIED_RE = /^(?:[一二三四五六七八九十两几数多\d]+)?(?:个|位|名|群|伙|些|批|众)(?=.)/;
/** 衣物/体貌开头的描述性指代：「白衣女子」「黑衣刀客」「光头汉子」 */
const DESCRIPTIVE_RE = /^(?:[白黑青红紫黄灰蓝绿][衣袍]|独眼|光头|瘸腿|疤脸|驼背|大胡子)/;

/** 去掉引号/书名号、结尾夹注「（新来的师妹）」、多余空白 */
function normalizePersonName(raw: unknown): string {
  let s = collapse(raw);
  s = s.replace(/[（(][^（）()]*[)）]\s*$/u, "").trim();
  s = s.replace(WRAPPING_RE, "").trim();
  return s.slice(0, 24);
}

/**
 * 名字像不像「一个新人物」——不用作者写简介也敢建档的那种：
 * 长度 2–12、不是主角别名、不是概念/泛称/纯称号（走 character-admission 的 looksLikePersonName），
 * 再挡掉描述性指代与占位符（某甲、某某、路人X、???）。
 */
function isPlausibleNewName(name: string): boolean {
  const n = name;
  if (!n) return false;
  const len = Array.from(n).length;
  if (len < 2 || len > 12) return false;
  if (isPlayerAlias(n) || isGenericName(n)) return false;
  if (!looksLikePersonName(n)) return false;
  if (/[某×]|X{2,}|x{2,}|\?{2,}|？{2,}|\*{2,}/.test(n)) return false;
  if (/[Xx]$/.test(n)) return false;
  if (QUANTIFIED_RE.test(n)) return false;
  // 光杆量词不算人：「一个」「那位」「几个」「一群」「这帮」
  if (/^(?:[一二三四五六七八九十两几数多\d]+|[这那某])?(?:个|位|名|群|伙|些|批|众|帮|只|条)(?:人|家伙)?$/.test(n)) return false;
  if (DESCRIPTIVE_RE.test(n)) return false;
  if (GENERIC_SUFFIXES.some((s) => n.endsWith(s))) return false;
  if (!/^[\p{Script=Han}\p{L}\p{N}·•\- ]+$/u.test(n)) return false;
  return true;
}

/**
 * 从 LLM 已抽好的 `{name, relationTo, hint}[]` 里挑出**至多 1 个**还没在名册里的新人物。
 *
 *   · 去重：与 existing 比对（去空白/引号/结尾夹注、大小写不敏感）；
 *   · 过滤泛称/指代/占位符：「一个老者」「众人」「一位公子」「白衣女子」「那名护卫」「某甲」「???」都不要；
 *   · suggestions 的顺序就是优先级（模型越确定放越前）；第一个合格的 → 返回；
 *   · relationTo / hint 只留非空且裁剪（≤20 / ≤60 字），空就不带这两个键。
 */
export function pickNewAcquaintance(input: {
  existing: string[];
  suggestions: AcquaintanceSuggestion[];
}): NewAcquaintance | null {
  const existing = new Set<string>();
  for (const raw of input?.existing || []) {
    const k = normalizePersonName(raw).toLowerCase();
    if (k) existing.add(k);
  }
  for (const raw of input?.suggestions || []) {
    if (!raw || typeof raw !== "object") continue;
    const name = normalizePersonName((raw as AcquaintanceSuggestion).name);
    if (!isPlausibleNewName(name)) continue;
    if (existing.has(name.toLowerCase())) continue;
    const relationTo = collapse((raw as AcquaintanceSuggestion).relationTo).slice(0, 20);
    const hint = collapse((raw as AcquaintanceSuggestion).hint).slice(0, 60);
    return {
      name,
      ...(relationTo ? { relationTo } : {}),
      ...(hint ? { hint } : {}),
    };
  }
  return null;
}

// ── ⑥ 给正文的一句中文提示 ────────────────────────────────────────────────

/**
 * 幕间探针的一句话中文描述（可进提示词、可进日志）。
 * 措辞刻意写成「幕后在发生」而不是「已经怎样了」——不让正文把推演草稿当既成事实照抄。
 */
export function describeProbe(input: { actor: string; target: string; kind: ProbeKind; reason?: string }): string {
  const actor = cleanName(input?.actor) || "某人";
  const target = cleanName(input?.target) || "某人";
  const kind = normalizeKind(input?.kind);
  const why = collapse(input?.reason).slice(0, 60);
  return `幕后（只是背景，玩家不在场，不必硬写进正文）：${actor}对${target}${KIND_PHRASE[kind]}${why ? `——${why}` : ""}`;
}
