/**
 * 跑团桌面 · 时钟与条件清单（v3.80.0，纯函数，可单测）
 *
 * 关系轴是「她此刻怎么看你」，时钟是「再走几步会到哪」。
 * 时钟不是新状态，是从同一份 relationState 派生出来的读数：
 *   说服线：信任钟、情动钟、好感钟（满线 = 她愿意点头的条件）
 *   囚禁线：风声钟（外面多久找上门）、畏惧钟（怕到极处会崩）、信任钟、情动钟
 * 桌面只读这一份结论；镜头不另存一份数，不会漂。
 */
import {
  RELATION_AFFECTION_NEEDED,
  RELATION_EAGER_DESIRE,
  RELATION_FEAR_BREAK,
  RELATION_TRUST_NEEDED,
  RELATION_PRESSURE_ALARM,
} from "./relation-state";

export type ClockTone = "zhu" | "ink" | "amber" | "danger";

export interface DeskClock {
  id: "trust" | "desire" | "affection" | "fear" | "pressure";
  label: string;
  /** 这条钟量的是什么（一句人话，悬停/展开可见） */
  hint: string;
  /** 当前值 0..100 */
  value: number;
  max: number;
  /** 满线在哪；到了这条线意味着什么 */
  line: number;
  /** 满线时的结果 */
  atLine: string;
  tone: ClockTone;
}

export interface ClockSubject {
  mode?: string | null;
  imprisoned?: boolean;
  persuaded?: boolean;
  axes: { affection: number; trust: number; desire: number; fear: number };
  pressure?: number;
}

const clamp100 = (n: unknown): number => {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
};

/** 一条钟亮到第几格（十格刻度，每格十点；大于 0 至少亮一格） */
export function clockFill(value: number, segments = 10): number {
  const v = clamp100(value);
  if (v <= 0) return 0;
  return Math.max(1, Math.min(segments, Math.ceil((v / 100) * segments)));
}

/** 钟离满线还差多少（已满线返回 0） */
export function clockGap(c: Pick<DeskClock, "value" | "line">): number {
  return Math.max(0, c.line - clamp100(c.value));
}

export function clocksFor(subject: ClockSubject | null | undefined, pronoun: "他" | "她" = "她"): DeskClock[] {
  if (!subject) return [];
  if (subject.mode === "self") return [];
  const p = pronoun;
  const a = subject.axes || { affection: 0, trust: 0, desire: 0, fear: 0 };
  const trust: DeskClock = {
    id: "trust", label: "信任", hint: `${p}肯不肯把话交给你、把事情托给你`, value: clamp100(a.trust), max: 100,
    line: RELATION_TRUST_NEEDED, atLine: `${p}信你`, tone: "zhu",
  };
  const desire: DeskClock = {
    id: "desire", label: "情动", hint: "嘴上不认，身子先承认的那一分", value: clamp100(a.desire), max: 100,
    line: RELATION_EAGER_DESIRE, atLine: `${p}不再躲`, tone: "zhu",
  };
  const affection: DeskClock = {
    id: "affection", label: "好感", hint: `${p}心里有没有你的位置`, value: clamp100(a.affection), max: 100,
    line: RELATION_AFFECTION_NEEDED, atLine: `${p}愿意留`, tone: "zhu",
  };
  const fear: DeskClock = {
    id: "fear", label: "畏惧", hint: "怕是会听话的，可怕到极处，人会崩，也会反咬", value: clamp100(a.fear), max: 100,
    line: RELATION_FEAR_BREAK, atLine: "快崩了", tone: "amber",
  };
  const pressure: DeskClock = {
    id: "pressure", label: "风声", hint: `外面的人多久会注意到${p}不见了、找上门来`, value: clamp100(subject.pressure ?? 0), max: 100,
    line: 70, atLine: "快找来了", tone: "danger",
  };

  if (subject.imprisoned) {
    // 囚禁线：风声是开放伤口，每过一回合都会走；畏惧过高会崩。
    return [pressure, fear, trust, desire];
  }
  if (subject.persuaded) {
    // 人已经应下：不再摆条件钟，只留一条被说动之后的情分读数
    return [affection, trust];
  }
  const list: DeskClock[] = [trust, desire, affection];
  if (clamp100(a.fear) >= 30) list.push(fear);
  return list;
}

export interface GateItem {
  id: string;
  label: string;
  value: number;
  need: number;
  done: boolean;
  /** 还差多少（已过线为 0） */
  gap: number;
}

/**
 * 条件清单：深层调教动作的前置条件以「清单 + 钟」摆在桌上，而不是一个锁死的按钮。
 * 说服线：好感 ≥ 60、信任 ≥ 55、她亲口应下；囚禁线：无前置，只看两条钟的走向。
 */
export function gateChecklist(view: {
  mode?: string | null;
  persuaded?: boolean;
  imprisoned?: boolean;
  axes: { affection: number; trust: number; desire: number; fear: number };
} | null | undefined, pronoun: "他" | "她" = "她"): GateItem[] {
  if (!view) return [];
  if (view.imprisoned) return [];
  if (view.mode === "self") return [];
  const p = pronoun;
  const a = view.axes;
  return [
    { id: "affection", label: `${p}心里有你`, value: clamp100(a.affection), need: RELATION_AFFECTION_NEEDED, done: a.affection >= RELATION_AFFECTION_NEEDED, gap: Math.max(0, RELATION_AFFECTION_NEEDED - clamp100(a.affection)) },
    { id: "trust", label: `${p}肯信你`, value: clamp100(a.trust), need: RELATION_TRUST_NEEDED, done: a.trust >= RELATION_TRUST_NEEDED, gap: Math.max(0, RELATION_TRUST_NEEDED - clamp100(a.trust)) },
    { id: "consent", label: `${p}亲口应下`, value: view.persuaded ? 1 : 0, need: 1, done: !!view.persuaded, gap: view.persuaded ? 0 : 1 },
  ];
}

/** 一句话说清「现在能做什么、还差什么」——给 NPC 卡的条件行 */
export function gateLine(items: GateItem[], pronoun: "他" | "她" = "她"): string {
  if (items.length === 0) return "";
  const p = pronoun;
  if (items.every((i) => i.done)) return `条件已齐：${p}已经应下——剩下的只是你亲口把话说到底`;
  const gaps = items.filter((i) => !i.done).map((i) => (i.id === "consent" ? `还等${p}亲口应下` : `${i.label}还差 ${i.gap}`));
  return gaps.join(" · ");
}

/** 风声高低的一句话（≤0 尚未起疑；≥70 催命） */
export function windWords(pressure: number, imprisoned: boolean, pronoun: "他" | "她" = "她"): string {
  const p = clamp100(pressure);
  if (!imprisoned) return `${pronoun}现在还不在你手里——风声钟只在人被留下之后才走`;
  if (p >= 70) return "外面已经有人快找来了";
  if (p >= 40) return "外面已经有人起疑，四下在打听";
  if (p > 0) return "暂时还没人找上门";
  return "外面还没人注意到";
}

export { RELATION_PRESSURE_ALARM, RELATION_FEAR_BREAK, RELATION_TRUST_NEEDED, RELATION_AFFECTION_NEEDED, RELATION_EAGER_DESIRE };
