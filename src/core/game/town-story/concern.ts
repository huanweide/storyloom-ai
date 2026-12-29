/**
 * 城镇传音 · 谁会发现失踪，谁会追查（B）
 *
 * 判据（来自分工单 B）：
 *   ① 把「在意」和「知道」拆开：关系强只提高意愿，不能凭空获知死亡；
 *      整合方负责算失约/断联/公开缺席/目击的证据，本层只读每人的 knows。
 *   ② 过期未归先查音讯（check）；未经证实的死讯先核实（verify）；
 *      目击或确认后才可追问死因（investigate）、求助（askHelp）或悼念（mourn）。
 *      不可直接认定凶手。
 *   ③ 亲人、爱人、受托人、雇主有不同动机；担心、有职责者可求助；
 *      不能行动（canTravel=false / 高风险）不等于无动于衷；无人关心且无职责可无后续。
 *   ④ 每人每知情阶段最多一条，稳定 key 由 eventId、observer、证据阶段生成；
 *      同人重复输入取最可靠证据；优先级排序，平手按 ID；返回全部合格候选。
 *
 * 纯规则模块：不写库、不推进时间、不发消息、不替玩家行动、玩家不在输入里。
 */
export type Observer = {
  id: string;
  alive: boolean;
  relation: "kin" | "partner" | "friend" | "rival" | "employer" | "stranger";
  knows: "none" | "overdue" | "rumour" | "witness" | "confirmed";
  concern: number;
  duty: boolean;
  risk: number;
  canTravel: boolean;
};

export type Consequence = {
  key: string;
  observer: string;
  intent: "check" | "verify" | "search" | "askHelp" | "investigate" | "mourn";
  priority: number;
  basis: Observer["knows"];
};

/** 证据可靠度阶段（低 → 高），同人重复输入取最高者 */
const KNOWS_RANK: Readonly<Record<Observer["knows"], number>> = {
  none: 0, overdue: 1, rumour: 2, witness: 3, confirmed: 4,
};

/** 关系对「意愿」的修正（可调初值，不影响 knows/知情） */
const RELATION_WEIGHT: Readonly<Record<Observer["relation"], number>> = {
  kin: 24,
  partner: 28,
  friend: 12,
  employer: 8,
  rival: -10,
  stranger: -30,
};

/** 以下阈值均为可调初值（0–100 口径），整合方可按手感统一调整 */
export const MIN_CONCERN_TO_ACT = 18;      // 意愿低于此且无职责 → 不产生后续
export const DUTY_BONUS = 20;              // 负有职责的意愿加成
export const RISK_DETERRENT = 65;          // 风险高到不敢亲身前往
export const MOURN_MIN_CONCERN = 70;       // 确认后才可能的悼念意愿门槛
export const PRIORITY_STAGE_STEP = 100;    // 每升一级证据阶段的基础优先级

function clamp100(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.trunc(n)));
}

function cleanId(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** 意愿只由担心、关系、职责决定，与「是否知情」无关 */
function willingness(o: Observer): number {
  return clamp100(o.concern) + (RELATION_WEIGHT[o.relation] ?? 0) + (o.duty ? DUTY_BONUS : 0);
}

/**
 * 依据证据阶段与意愿挑一个动作。同人同阶段只返回一个 intent：
 *   - none        不产生
 *   - overdue     先查音讯；高担心/职责且能出行可 search；不能行动但担心/职责可 askHelp
 *   - rumour      先核实；高风险/不能出行则 askHelp
 *   - witness/confirmed 才允许 investigate / askHelp / mourn，绝不认定凶手
 */
function chooseIntent(o: Observer, will: number): Consequence["intent"] {
  const risk = clamp100(o.risk);
  const daring = o.canTravel && risk < RISK_DETERRENT;
  const caresOrDuty = will >= MIN_CONCERN_TO_ACT || o.duty;

  if (o.knows === "overdue") {
    // 过期未归先查音讯；不能亲身行动但担心/有职责者可求助，不越级搜查或认定凶手
    if (!daring && caresOrDuty) return "askHelp";
    return "check";
  }
  if (o.knows === "rumour") {
    // 未经证实的死讯先核实；不能亲身行动但担心/有职责者可求助
    if (!daring && caresOrDuty) return "askHelp";
    return "verify";
  }
  // witness / confirmed
  if (!daring && caresOrDuty) return "askHelp";
  if (
    o.knows === "confirmed" &&
    !o.duty &&
    will >= MOURN_MIN_CONCERN &&
    (o.relation === "kin" || o.relation === "partner" || o.relation === "friend")
  ) {
    return "mourn";
  }
  return "investigate";
}

/**
 * 规划失踪/失约后的追查候选。
 *
 * @param eventId  现场/失约事件标识（用于稳定 key）
 * @param subject  事件主体标识（死者/失联者，用于排除其本人；按不透明字符串比较）
 * @param rows     观察者列表（只读；玩家不放进输入）
 * @param handled  已处理过的 key 列表（幂等过滤）
 */
export function planConcern(
  eventId: string,
  subject: string,
  rows: readonly Observer[],
  handled: readonly string[] = [],
): Consequence[] {
  const eid = cleanId(eventId);
  const subj = cleanId(subject);
  if (!eid || !rows) return [];
  const list: readonly Observer[] = Array.isArray(rows) ? rows : [];

  const done = new Set((handled || []).map(cleanId).filter(Boolean));

  // 同人重复输入取最可靠证据；死者本人、已死观察者、无信息者直接排除
  const best = new Map<string, Observer>();
  for (const row of list) {
    if (!row || typeof row !== "object") continue;
    const id = cleanId(row.id);
    if (!id || id === subj || !row.alive || row.knows === "none") continue;
    const prev = best.get(id);
    if (!prev || KNOWS_RANK[row.knows] > KNOWS_RANK[prev.knows]) best.set(id, row);
  }

  const out: Consequence[] = [];
  for (const o of best.values()) {
    const will = willingness(o);
    // 无人关心且无职责 → 无后续；不按亲属标签强制所有人做同一件事
    if (will < MIN_CONCERN_TO_ACT && !o.duty) continue;

    const intent = chooseIntent(o, will);
    const key = `${eid}|${o.id}|${o.knows}`;
    if (done.has(key)) continue;

    const priority =
      KNOWS_RANK[o.knows] * PRIORITY_STAGE_STEP +
      will +
      (o.duty ? DUTY_BONUS : 0) -
      Math.trunc(clamp100(o.risk) / 10);

    out.push({ key, observer: o.id, intent, priority, basis: o.knows });
  }

  out.sort((a, b) => (b.priority - a.priority) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return out;
}
