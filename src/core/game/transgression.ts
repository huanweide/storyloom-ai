/**
 * transgression.ts —— 越界累积 / 世界态度（v3.82.0 · P0）
 *
 * 世界不会弹窗骂人，也不会失忆。每一次暴力、性越界、囚禁与违约都记一笔；
 * 由此派生「执法关注 / 恐惧传播 / 势力敌意 / 遭遇档位」，交给主叙事化入氛围。
 * 纯函数：不碰数据库、不直接写正文、不含随机数。
 */

export const TRANSGRESSION_KINDS = ["violence", "sexual", "captivity", "contract"] as const;
export type TransgressionKind = (typeof TRANSGRESSION_KINDS)[number];

export const TRANSGRESSION_LABELS: Record<TransgressionKind, string> = {
  violence: "暴力越界",
  sexual: "性越界",
  captivity: "囚禁累积",
  contract: "契约违约",
};

export interface TransgressionIncident {
  id: string;
  kind: TransgressionKind;
  /** 1 轻 / 2 重 / 3 极重；既记次数，也进权重 */
  severity: 1 | 2 | 3;
  actor: string;
  target: string;
  /** 一句客观事实，例如「被强行囚入暗牢」 */
  label: string;
  at: string;
  round: number;
  /** 受害人归属的势力（可空）；用于派生特定势力敌意 */
  affiliations: string[];
}

export interface TransgressionCounts {
  violence: number;
  sexual: number;
  captivity: number;
  contract: number;
}

export interface TransgressionState {
  counts: TransgressionCounts;
  incidents: TransgressionIncident[];
}

export type WorldAttitudeLevel = "calm" | "noticed" | "watched" | "hunted" | "closing_in";
export type EncounterPressure = "none" | "scouts" | "trackers" | "enforcers" | "manhunt";

export interface FactionHostility {
  name: string;
  hostility: number;
  hostile: boolean;
}

export interface WorldAttitude {
  /** 执法势力关注度 0–100 */
  enforcementAttention: number;
  /** NPC 群体恐惧传播强度 0–100 */
  fearSpread: number;
  /** 总档位（由执法关注度派生） */
  level: WorldAttitudeLevel;
  /** 中文档位名，只给界面与叙述者看 */
  levelLabel: string;
  /** 可供正文汲取的氛围信号；不是已发生的事实，不得直接照念数值 */
  signals: string[];
  /** 遭遇生成器读取：野外可出现的压力类型 */
  encounter: EncounterPressure;
  encounterHint: string;
  /** 按受害人所属势力计；达到阈值的势力已产生敌意 */
  factions: FactionHostility[];
}

const INCIDENT_CAP = 160;
export const WORLD_ATTENTION = { noticed: 20, watched: 40, hunted: 65, closing: 85 } as const;
export const FACTION_HOSTILE_AT = 35;

export function emptyTransgressionState(): TransgressionState {
  return { counts: { violence: 0, sexual: 0, captivity: 0, contract: 0 }, incidents: [] };
}

function clampInt(n: unknown, min: number, max: number, fallback = 0): number {
  const x = Number(n);
  if (!Number.isFinite(x)) return fallback;
  return Math.max(min, Math.min(max, Math.round(x)));
}

function text(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function isKind(v: unknown): v is TransgressionKind {
  return (TRANSGRESSION_KINDS as readonly string[]).includes(String(v));
}

/** 读档容错：坏数据丢弃，计数做上下界；旧存档没有本栏 → 空账。 */
export function normalizeTransgressionState(raw: unknown): TransgressionState {
  if (!raw || typeof raw !== "object") return emptyTransgressionState();
  const o = raw as Record<string, unknown>;
  const c = (o.counts && typeof o.counts === "object" ? o.counts : {}) as Record<string, unknown>;
  const counts: TransgressionCounts = { violence: 0, sexual: 0, captivity: 0, contract: 0 };
  for (const k of TRANSGRESSION_KINDS) counts[k] = clampInt(c[k], 0, 999);
  const incidents: TransgressionIncident[] = [];
  const seen = new Set<string>();
  for (const it of Array.isArray(o.incidents) ? o.incidents.slice(-INCIDENT_CAP * 2) : []) {
    if (!it || typeof it !== "object") continue;
    const r = it as Record<string, unknown>;
    if (!isKind(r.kind)) continue;
    const target = text(r.target, 60);
    const label = text(r.label, 120);
    if (!target || !label) continue;
    const id = text(r.id, 100) || `tg-${r.kind}-${counts[r.kind]}-${target}`;
    if (seen.has(id)) continue;
    seen.add(id);
    incidents.push({
      id, kind: r.kind, severity: clampInt(r.severity, 1, 3, 1) as 1 | 2 | 3,
      actor: text(r.actor, 40) || "主角", target, label,
      at: text(r.at, 40) || new Date(0).toISOString(), round: clampInt(r.round, 0, 1e7),
      affiliations: Array.from(new Set((Array.isArray(r.affiliations) ? r.affiliations : []).map((x) => text(x, 40)).filter(Boolean))).slice(0, 6),
    });
  }
  return { counts, incidents: incidents.slice(-INCIDENT_CAP) };
}

export interface RecordTransgressionInput {
  kind: TransgressionKind;
  severity?: 1 | 2 | 3;
  actor: string;
  target: string;
  label: string;
  at: string;
  round: number;
  affiliations?: string[];
  /** 幂等键：同一 id 重放不重复计数 */
  id?: string;
}

/** 记一次越界：计数只增不减。同一 id 重放返回原状态。 */
export function recordTransgression(state: TransgressionState, input: RecordTransgressionInput): { next: TransgressionState; incident: TransgressionIncident; duplicate: boolean } {
  const base = normalizeTransgressionState(state);
  const kind = isKind(input.kind) ? input.kind : "violence";
  const severity = clampInt(input.severity, 1, 3, 1) as 1 | 2 | 3;
  const target = text(input.target, 60) || "无名者";
  const label = text(input.label, 120) || TRANSGRESSION_LABELS[kind];
  const actor = text(input.actor, 40) || "主角";
  const id = text(input.id, 100) || `tg_${kind}_${clampInt(input.round, 0, 1e7)}_${target}_${base.incidents.length + 1}`;
  const existing = base.incidents.find((x) => x.id === id);
  if (existing) return { next: base, incident: existing, duplicate: true };
  const incident: TransgressionIncident = {
    id, kind, severity, actor, target, label, at: text(input.at, 40) || new Date().toISOString(),
    round: clampInt(input.round, 0, 1e7),
    affiliations: Array.from(new Set((input.affiliations || []).map((x) => text(x, 40)).filter(Boolean))).slice(0, 6),
  };
  const counts = { ...base.counts, [kind]: Math.min(999, base.counts[kind] + severity) };
  return { next: { counts, incidents: [...base.incidents, incident].slice(-INCIDENT_CAP) }, incident, duplicate: false };
}

/** 由累积账派生世界态度。没有记录 = 平静，不凭空制造追兵。 */
export function deriveWorldAttitude(state: TransgressionState): WorldAttitude {
  const { counts } = normalizeTransgressionState(state);
  const enforcementAttention = clampInt(counts.violence * 6 + counts.sexual * 5 + counts.captivity * 7 + counts.contract * 3, 0, 100);
  const fearSpread = clampInt(counts.violence * 4 + counts.sexual * 6 + counts.captivity * 5 + counts.contract, 0, 100);
  let level: WorldAttitudeLevel = "calm";
  if (enforcementAttention >= WORLD_ATTENTION.closing) level = "closing_in";
  else if (enforcementAttention >= WORLD_ATTENTION.hunted) level = "hunted";
  else if (enforcementAttention >= WORLD_ATTENTION.watched) level = "watched";
  else if (enforcementAttention >= WORLD_ATTENTION.noticed) level = "noticed";
  const levelLabel: Record<WorldAttitudeLevel, string> = { calm: "风平浪静", noticed: "有人侧目", watched: "暗处有人盯着", hunted: "风声收紧", closing_in: "围网合拢" };
  const signals: string[] = [];
  if (enforcementAttention >= WORLD_ATTENTION.noticed) signals.push("坊市里的修士看你的眼神有些异样，说话声在你走近时低了半分。");
  if (fearSpread >= 25) signals.push("茶余饭后的闲话里多了几分躲闪，有人一见你便借口走开。");
  if (enforcementAttention >= WORLD_ATTENTION.watched) {
    signals.push("你注意到茶寮里有几道目光并不随你离开而移开。");
    signals.push("有人在打听你近来的行踪，问得很细。");
  }
  if (enforcementAttention >= WORLD_ATTENTION.hunted) {
    signals.push("坊市里多了些穿同色袍服的人，挨家挨户问话。");
    signals.push("入夜后巷口总有人守着，像是在等谁经过。");
  }
  if (enforcementAttention >= WORLD_ATTENTION.closing) {
    signals.push("城门与坊口都贴了新告示，画像虽未干透，轮廓已经像你。");
    signals.push("跟踪的人不再藏着脚步，他们正在收网。");
  }
  let encounter: EncounterPressure = "none";
  if (level === "closing_in") encounter = "manhunt";
  else if (level === "hunted") encounter = "enforcers";
  else if (level === "watched") encounter = "trackers";
  else if (level === "noticed") encounter = "scouts";
  const encounterHint: Record<EncounterPressure, string> = {
    none: "不因越界额外生成追兵。",
    scouts: "已进入盯梢档：后果层会按轮次排定探子来袭，只观察、只施压，尚不拿人、不罚钱。",
    trackers: "已进入追查档：后果层会按轮次排定追查者登门盘查，使在押者的搜索压力上升。",
    enforcers: "已进入拿人档：后果层会按轮次排定拿人者破门，罚没有限钱财并救走一名在押者。",
    manhunt: "已进入围捕档：后果层会按轮次排定围捕队收网，罚没更多钱财并救走全部在押者。",
  };
  const weights: Record<TransgressionKind, number> = { violence: 12, sexual: 16, captivity: 20, contract: 8 };
  const byFaction = new Map<string, number>();
  for (const it of state.incidents || []) {
    for (const f of it.affiliations || []) byFaction.set(f, (byFaction.get(f) || 0) + weights[it.kind] * it.severity);
  }
  const factions: FactionHostility[] = Array.from(byFaction.entries())
    .map(([name, n]) => ({ name, hostility: clampInt(n, 0, 100), hostile: n >= FACTION_HOSTILE_AT }))
    .sort((a, b) => b.hostility - a.hostility);
  return { enforcementAttention, fearSpread, level, levelLabel: levelLabel[level], signals, encounter, encounterHint: encounterHint[encounter], factions };
}

/** 给主叙事的世界态度看板：提示只出可化入的氛围与遭遇方向，明令不可直接念数值或捏造已完成通缉。 */
export function buildWorldAttitudeBoard(state: TransgressionState | undefined): string {
  const a = deriveWorldAttitude(state || emptyTransgressionState());
  if (a.level === "calm" && a.fearSpread < 25 && a.factions.every((f) => !f.hostile)) return "";
  const lines: string[] = [];
  lines.push("===世界态度（规则层累积 · 只可化入氛围，不可报数值）===");
  lines.push(`- 当前风向：${a.levelLabel}。${a.signals.length ? "可择一二写进场景：" + a.signals.join(" ") : ""}`);
  if (a.fearSpread >= 25) lines.push(`- 流言与恐惧正在人群里传开（传播强度 ${a.fearSpread}/100）： NPC 的寒暄、注视、躲避应随之变化，但不必人人皆知。`);
  if (a.factions.length) lines.push(`- 势力反应：${a.factions.map((f) => `${f.name}${f.hostile ? "已生出明确敌意，会盘查或阻拦" : "尚在留意，未到敌意"}（${f.hostility}/100）`).join("；")}。`);
  lines.push(`- 遭遇闸门（是否已排定/已发生，以下方「已排定的来袭」为准）：${a.encounterHint}`);
  lines.push("硬约束：以上是当前风向与闸门，不等于追兵已经到场；不得直接对玩家播报数值，也不得另编尚未排定的追捕。真正到点的来袭由规则层写进「已排定的来袭」，那时才可写进正文并必须承认其结果。");
  return lines.join("\n");
}

export interface TransgressionSignal { kind: TransgressionKind; severity: 1 | 2 | 3; label: string; }
/** 全身面板动作 → 越界分类：只记非自愿/被囚时得逞的调教与加缚，自愿玩法不记。 */
export function classifyFullbodyTransgression(def: { id?: string; group?: string; label?: string }, opts: { coerced: boolean }): TransgressionSignal | null {
  if (!opts.coerced) return null;
  const id = String(def.id || ""); const group = String(def.group || ""); const label = String(def.label || "摆弄");
  if (group === "bind") {
    if (id === "release") return null;
    return { kind: "violence", severity: 1, label: "在非自愿下被强行束缚（" + label + "）" };
  }
  if (group === "deed") {
    if (["spank", "whip", "tread", "bite"].includes(id)) return { kind: "violence", severity: 2, label: "在非自愿下遭到" + label };
    if (["parade", "ride", "spreadLook", "wax", "inspect", "tattoo", "shave"].includes(id)) return { kind: "sexual", severity: 2, label: "在非自愿下遭到" + label };
    return { kind: "sexual", severity: 1, label: "在非自愿下被" + label };
  }
  return null;
}

/** 通用动词只有真正得逞的武力威胁/强行羁留才入越界账；自愿越界与未遂拒绝不记。 */
export function classifyVerbTransgression(verb: string, outcome: { status?: string }): TransgressionSignal | null {
  // 真实结算：威胁得逞是 done；羁留得逞是 opened（见 verb-core.resolveVerb），不是 done。
  if (verb === "threaten" && outcome?.status === "done") return { kind: "violence", severity: 1, label: "受到武力威胁，被逼让步" };
  if (verb === "detain" && outcome?.status === "opened") return { kind: "captivity", severity: 1, label: "被强行羁留，不被允许离开" };
  return null;
}
