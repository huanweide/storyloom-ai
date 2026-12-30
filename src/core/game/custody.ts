/**
 * custody.ts —— 关押 / 看守 / 逃跑判定（v3.105.0）
 *
 * 斯瑞要的自由度底线：
 *   「可以推演把角色打晕抓进来；也可以是骗进来、心服口服自己进来（不用打晕，锁住即可）。
 *     锁住就关起来了，可查看状态，本身需要维持生命；可以雇人看守；
 *     她本人状态和她的重要背景等决定能否逃出去。」
 *
 * 这一层只管：
 *   ① 怎么进来的（打晕 / 迷晕 / 骗入 / 心服口服 / 买入 / 自卖 / 抵债）→ 初始关押方式；
 *   ② 关着的生活（饱食度 → 饿到掉身体底子）——「维持生命」的数值底盘；
 *   ③ 雇人看守（人数 → 看守强度）；
 *   ④ 逃跑概率 = 她本人状态（体力/伤病/束缚/畏惧/信任/情动/前科）× 重要背景（势力/修为/出身）× 看守强度。
 *
 * 不做「关在哪」的存储：唯一事实仍是人物卡 relationState.imprisoned（与暗牢同源），
 * 这里只是附在 extensions.custody[name] 上的一本生活账。
 * 纯函数，零 IO、零 LLM、不掷随机数（掷骰交给调用方传 roll）。
 */

export type CustodyEntry = "knockout" | "drugged" | "tricked" | "willing" | "bought" | "sold" | "debt";
export type CustodyMode = "locked" | "guarded" | "willing";

export interface CustodyGuards {
  /** 雇了几个看守 */
  count: number;
  /** 看守强度 0–100（由人数与雇佣档次换算） */
  strength: number;
  /** 每轮要付的看守钱（灵石） */
  wagePerRound: number;
}

export interface CustodyState {
  version: 1;
  /** 关在哪儿（dungeon / brothel / courtyard / 自定义地名） */
  place: string;
  /** 怎么进来的 */
  entry: CustodyEntry;
  /** 此刻的关法：上锁 / 有看守 / 心服口服自愿留着 */
  mode: CustodyMode;
  sinceRound: number;
  /** 饱食 0–100（每轮掉；0 开始掉身体底子） */
  satiety: number;
  /** 身体底子 0–100（饿垮、受伤、病了就往下掉；也是逃跑的体力底盘） */
  health: number;
  guards: CustodyGuards;
  escapeAttempts: number;
  lastEscapeRound?: number;
  /** 已经逃出去了（从此不在押） */
  escaped: boolean;
  lastNote?: string;
}

export const CUSTODY_ENTRY_LABEL: Record<CustodyEntry, string> = {
  knockout: "打晕带进来",
  drugged: "迷晕带进来",
  tricked: "骗进来",
  willing: "心服口服自愿进来",
  bought: "买入",
  sold: "自卖",
  debt: "抵债",
};

export const CUSTODY_MODE_LABEL: Record<CustodyMode, string> = {
  locked: "锁住",
  guarded: "有人看守",
  willing: "自愿留下",
};

const ENTRIES: CustodyEntry[] = ["knockout", "drugged", "tricked", "willing", "bought", "sold", "debt"];
const MODES: CustodyMode[] = ["locked", "guarded", "willing"];

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));

/** 默认关法：心服口服的人不必上锁；其余先锁住。 */
export function defaultModeFor(entry: CustodyEntry): CustodyMode {
  if (entry === "willing") return "willing";
  return "locked";
}

/** 看守强度：1 人约 18，3 人约 54，5 人以上封顶 100。 */
export function guardStrengthOf(count: number): number {
  const c = clamp(count, 0, 8);
  return clamp(c * 18, 0, 100);
}

export function createCustody(input: {
  place?: string;
  entry: CustodyEntry;
  mode?: CustodyMode;
  round?: number;
  guards?: number;
}): CustodyState {
  const entry = ENTRIES.includes(input.entry) ? input.entry : "willing";
  const guards = clamp(Number(input.guards) || 0, 0, 8);
  return {
    version: 1,
    place: String(input.place || "dungeon").trim().slice(0, 40) || "dungeon",
    entry,
    mode: input.mode && MODES.includes(input.mode) ? input.mode : defaultModeFor(entry),
    sinceRound: Math.max(0, Math.round(Number(input.round) || 0)),
    satiety: 80,
    health: 100,
    guards: { count: guards, strength: guardStrengthOf(guards), wagePerRound: guards * 2 },
    escapeAttempts: 0,
    escaped: false,
  };
}

export function normalizeCustody(raw: unknown): CustodyState | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const entry = (ENTRIES.includes(o.entry as CustodyEntry) ? o.entry : "willing") as CustodyEntry;
  const g = (o.guards && typeof o.guards === "object" ? o.guards : {}) as Record<string, unknown>;
  const count = clamp(Number(g.count) || 0, 0, 8);
  return {
    version: 1,
    place: String(o.place || "dungeon").slice(0, 40) || "dungeon",
    entry,
    mode: (MODES.includes(o.mode as CustodyMode) ? o.mode : defaultModeFor(entry)) as CustodyMode,
    sinceRound: Math.max(0, Math.round(Number(o.sinceRound) || 0)),
    satiety: clamp(Number(o.satiety ?? 80) || 0, 0, 100),
    health: clamp(Number(o.health ?? 100) || 0, 0, 100),
    guards: {
      count,
      strength: g.strength === undefined ? guardStrengthOf(count) : clamp(Number(g.strength) || 0, 0, 100),
      wagePerRound: Math.max(0, Math.round(Number(g.wagePerRound ?? count * 2) || 0)),
    },
    escapeAttempts: Math.max(0, Math.round(Number(o.escapeAttempts) || 0)),
    ...(Number.isFinite(Number(o.lastEscapeRound)) ? { lastEscapeRound: Math.round(Number(o.lastEscapeRound)) } : {}),
    escaped: o.escaped === true,
    ...(typeof o.lastNote === "string" && o.lastNote.trim() ? { lastNote: o.lastNote.trim().slice(0, 120) } : {}),
  };
}

export function normalizeCustodyMap(raw: unknown): Record<string, CustodyState> {
  const out: Record<string, CustodyState> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [name, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = String(name || "").trim();
    const state = normalizeCustody(v);
    if (key && state) out[key] = state;
  }
  return out;
}

/** 喂一顿：light +30 饱食 / full +55；同时能把饿出来的亏空慢慢补回一点。 */
export function feedCustody(state: CustodyState, kind: "light" | "full" = "full"): CustodyState {
  const gain = kind === "light" ? 30 : 55;
  const satiety = clamp(state.satiety + gain, 0, 100);
  const health = satiety >= 60 ? clamp(state.health + 4, 0, 100) : state.health;
  return { ...state, satiety, health, lastNote: kind === "light" ? "喂了一碗稀粥" : "管了一顿饱饭" };
}

/** 雇人看守：count 为总人数（不是增量）；同时更新强度与每轮工钱。 */
export function hireGuards(state: CustodyState, count: number, wagePerRound?: number): CustodyState {
  const c = clamp(Number(count) || 0, 0, 8);
  return {
    ...state,
    guards: {
      count: c,
      strength: guardStrengthOf(c),
      wagePerRound: Math.max(0, Math.round(Number(wagePerRound ?? c * 2) || 0)),
    },
    mode: c > 0 && state.mode === "locked" ? "guarded" : state.mode === "guarded" && c === 0 ? "locked" : state.mode,
    lastNote: c > 0 ? `雇了 ${c} 个看守` : "把看守都辞了",
  };
}

/**
 * 过一轮：饱食掉 12；饿到 20 以下开始掉身体底子（重伤也会慢慢回一点）。
 * 返回新状态 + 可在正文/面板显示的一句变化。
 */
export function tickCustody(state: CustodyState, opts?: { fed?: boolean; injured?: boolean }): { state: CustodyState; note: string } {
  if (state.escaped) return { state, note: "" };
  let satiety = clamp(state.satiety - (opts?.fed ? 0 : 12), 0, 100);
  let health = state.health;
  const notes: string[] = [];
  if (!opts?.fed) {
    if (satiety < 20) {
      health = clamp(health - (satiety === 0 ? 8 : 4), 0, 100);
      notes.push(satiety === 0 ? "饿得发慌，身上没力气" : "腹里空得发响");
    }
  }
  if (opts?.injured) health = clamp(health - 3, 0, 100);
  else if (satiety >= 60) health = clamp(health + 2, 0, 100);
  return { state: { ...state, satiety, health, lastNote: notes[0] || state.lastNote }, note: notes.join("；") };
}

export interface EscapeSubject {
  /** 她此刻的体力（0–100）；缺省按 health 看 */
  hp?: number;
  axes?: Partial<{ affection: number; trust: number; desire: number; fear: number }>;
  /** 势力 / 靠山（有门派、有官府后台、有人接应） */
  faction?: string;
  /** 修为 / 身份（越高越有本事自己走） */
  realm?: string;
  role?: string;
  background?: string;
  /** 被绑着 / 带镣 */
  restrained?: boolean;
  /** 身上有伤 */
  injured?: boolean;
}

export interface EscapeReason {
  label: string;
  delta: number;
}

export interface EscapeAssessment {
  /** 0–100（100 为封顶 95，永不保证必成） */
  chance: number;
  reasons: EscapeReason[];
}

const HIGH_BACKGROUND_RE = /宗门|世家|贵族|贵女|官府|镇武司|司|宫|帮|庄|镖|修士|真人|长老|嫡女|郡主|公主|将军|统领|掌门|亲传/;

/**
 * 逃跑成功率：可解释的加法表（base 25，各因素加减，封顶 0–95）。
 * 心服口服（mode=willing）→ 0：她不想走，除非哪天亏待了她（那是别的分支）。
 */
export function escapeChance(state: CustodyState, subject: EscapeSubject = {}): EscapeAssessment {
  if (state.escaped) return { chance: 0, reasons: [{ label: "已经逃出去了", delta: -100 }] };
  if (state.mode === "willing") {
    return { chance: 0, reasons: [{ label: "心服口服，不想逃", delta: -100 }] };
  }
  const reasons: EscapeReason[] = [{ label: "底子", delta: 25 }];
  const push = (label: string, delta: number) => { if (delta !== 0) reasons.push({ label, delta }); };

  // 她本人状态
  const hp = Number.isFinite(Number(subject.hp)) ? clamp(Number(subject.hp), 0, 100) : state.health;
  if (hp >= 80) push("体力充足", 5);
  else if (hp < 30) push("身子虚弱", -12);

  const fear = clamp(Number(subject.axes?.fear) || 0, 0, 100);
  if (fear > 0) push("畏惧", -Math.min(15, Math.round(fear * 0.15)));
  const trust = clamp(Number(subject.axes?.trust) || 0, 0, 100);
  if (trust > 0) push("信任", -Math.min(10, Math.round(trust * 0.1)));
  const desire = clamp(Number(subject.axes?.desire) || 0, 0, 100);
  if (desire >= 60) push("情动不舍", -4);

  if (subject.injured) push("身上有伤", -8);
  if (subject.restrained) push("身上绑着", -15);

  // 重要背景
  const bg = `${subject.faction || ""} ${subject.realm || ""} ${subject.role || ""} ${subject.background || ""}`;
  if ((subject.faction || "").trim()) push("有靠山", 6);
  if ((subject.realm || "").trim()) push("有修为", 5);
  if (HIGH_BACKGROUND_RE.test(bg)) push("出身不凡", 5);
  if (/孤女|流浪|乞|奴|婢|贫|无依/.test(bg)) push("无依无靠", -4);

  // 关法与看守
  if (state.mode === "locked") push("上了锁", -8);
  if (state.guards.count > 0) push("有人看守", -4);
  if (state.guards.strength > 0) push("看守严密", -Math.round(state.guards.strength * 0.35));

  // 屡逃屡败，看守学乖
  if (state.escapeAttempts > 0) push("前科被盯紧", -Math.min(18, state.escapeAttempts * 6));

  const sum = reasons.reduce((acc, r) => acc + r.delta, 0);
  return { chance: clamp(sum, 0, 95), reasons };
}

export interface EscapeOutcome {
  success: boolean;
  chance: number;
  roll: number;
  note: string;
  state: CustodyState;
}

/** 掷一次逃跑（roll 由调用方掷 0–99；不掷随机数，方便单测与回放）。 */
export function attemptEscape(state: CustodyState, subject: EscapeSubject, roll: number, round = 0): EscapeOutcome {
  const { chance, reasons } = escapeChance(state, subject);
  const r = clamp(roll, 0, 99);
  if (chance <= 0) {
    return { success: false, chance, roll: r, note: reasons[0]?.label || "逃不了", state };
  }
  if (r < chance) {
    const next: CustodyState = { ...state, escaped: true, lastEscapeRound: round, escapeAttempts: state.escapeAttempts + 1, lastNote: "逃了出去" };
    return { success: true, chance, roll: r, note: "她趁看守疏忽，逃了出去。", state: next };
  }
  const next: CustodyState = {
    ...state,
    lastEscapeRound: round,
    escapeAttempts: state.escapeAttempts + 1,
    lastNote: "想逃，没逃成",
  };
  return { success: false, chance, roll: r, note: "她试探着想走，被拦了回去。", state: next };
}

/** 从自由推演文本里认「这人是怎么进来的」（打晕 / 迷晕 / 骗 / 自愿 / 买入 / 自卖 / 抵债）。认不出返回 null。 */
export function detectCustodyEntry(text: string): CustodyEntry | null {
  const s = String(text || "");
  if (!s.trim()) return null;
  if (/迷晕|迷药|蒙汗药|下药|药倒|灌醉|醉倒/.test(s)) return "drugged";
  if (/打晕|击昏|敲晕|打昏|劈晕|手刀/.test(s)) return "knockout";
  if (/抵债|拿她抵|以人抵|押给人/.test(s)) return "debt";
  if (/自卖|卖身葬|卖了自己|自卖自身/.test(s)) return "sold";
  if (/买下|买入|买回来|花钱买|买了个|赎买/.test(s)) return "bought";
  if (/骗|哄进|诱进|拐进|哄骗|诈进/.test(s)) return "tricked";
  if (/愿意|甘愿|自愿|主动进|自荐|心服口服|喜欢被调教/.test(s)) return "willing";
  return null;
}

export interface CustodyView {
  place: string;
  entryLabel: string;
  modeLabel: string;
  /** 饱食度标签 */
  satietyLabel: string;
  /** 身体底子标签 */
  healthLabel: string;
  guardLabel: string;
  /** 逃跑成功率（只读，给界面显示；真掷骰在推演里） */
  escapeChance: number;
  escapeReasons: EscapeReason[];
  escaped: boolean;
}

export function custodyView(state: CustodyState, subject: EscapeSubject = {}): CustodyView {
  const satietyLabel = state.satiety >= 60 ? "吃得饱" : state.satiety >= 30 ? "半饥" : state.satiety > 0 ? "饿着" : "饿坏了";
  const healthLabel = state.health >= 80 ? "康健" : state.health >= 50 ? "带伤" : state.health >= 25 ? "虚弱" : "垮了";
  const guardLabel = state.guards.count > 0 ? `${state.guards.count} 人看守（每轮 ${state.guards.wagePerRound} 灵石）` : "无人看守";
  const assess = escapeChance(state, subject);
  return {
    place: state.place,
    entryLabel: CUSTODY_ENTRY_LABEL[state.entry],
    modeLabel: CUSTODY_MODE_LABEL[state.mode],
    satietyLabel,
    healthLabel,
    guardLabel,
    escapeChance: assess.chance,
    escapeReasons: assess.reasons,
    escaped: state.escaped,
  };
}
