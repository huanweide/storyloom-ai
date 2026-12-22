/**
 * 气运 · 叠层 buff（v3.39.0）
 *
 * 用户定调：「传音 / 交互可以诞生 1. 新地点 2. 新物品 3. 新气运 buff 被叠加」。
 * 这里管第 3 样：气运不是一句形容词，而是有名字、有层数、有来处、会到期的 buff。
 *   · 同名再来一次 → 层数 +1（封顶 maxStacks），不是多出一条重复的；
 *   · 每过若干轮自动淡一层，淡完消失（气运不是永久属性）；
 *   · 提示词里写明层数，叙事者得让它真的显灵（好运/招祸/引人觊觎…）。
 * 从哪来：传音房/交互里模型写出「新气运」字段（见 world-npc-drama parseNpcDramaAnswer 的可选 aura 字段），
 * 引擎落账到 ext.auraBuffs。纯函数，零依赖，可单测。
 */

export interface AuraBuff {
  id: string;
  name: string;
  desc?: string;
  /** 当前层数 */
  stacks: number;
  maxStacks: number;
  /** 从哪来：谁的传音 / 哪次交互 */
  source?: string;
  round: number;
  /** 每几轮淡一层（缺省 4） */
  decayEvery?: number;
  lastDecayRound?: number;
}

export const AURA_BUFF_MAX = 10;
export const AURA_STACKS_MAX = 9;

function clean(v: unknown, max: number): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function auraHash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function normalizeAuraBuffs(raw: unknown): AuraBuff[] {
  if (!Array.isArray(raw)) return [];
  const out: AuraBuff[] = [];
  for (const x of raw.slice(-AURA_BUFF_MAX * 2)) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const name = clean(o.name, 24);
    if (!name) continue;
    const maxStacks = Math.max(1, Math.min(AURA_STACKS_MAX, Math.trunc(Number(o.maxStacks) || 3)));
    out.push({
      id: clean(o.id, 40) || `aura-${auraHash(name)}`,
      name,
      ...(clean(o.desc, 120) ? { desc: clean(o.desc, 120) } : {}),
      stacks: Math.max(1, Math.min(maxStacks, Math.trunc(Number(o.stacks) || 1))),
      maxStacks,
      ...(clean(o.source, 80) ? { source: clean(o.source, 80) } : {}),
      round: Math.max(0, Math.trunc(Number(o.round) || 0)),
      decayEvery: Math.max(1, Math.trunc(Number(o.decayEvery) || 4)),
      lastDecayRound: Math.max(0, Math.trunc(Number(o.lastDecayRound) || Number(o.round) || 0)),
    });
  }
  return out.slice(-AURA_BUFF_MAX);
}

/** 叠一层气运：同名 → 层数 +1（封顶）；没有 → 新开一层。返回新数组。 */
export function addAuraBuff(
  buffs: AuraBuff[] | undefined,
  input: { name: string; desc?: string; stacks?: number; maxStacks?: number; source?: string; round: number; decayEvery?: number }
): { buffs: AuraBuff[]; buff?: AuraBuff; stacked?: boolean } {
  const list = normalizeAuraBuffs(buffs);
  const name = clean(input.name, 24);
  if (!name) return { buffs: list };
  const add = Math.max(1, Math.min(AURA_STACKS_MAX, Math.trunc(Number(input.stacks) || 1)));
  const round = Math.max(0, Math.trunc(Number(input.round) || 0));
  const idx = list.findIndex((b) => b.name === name);
  if (idx >= 0) {
    const old = list[idx];
    const prev = old.stacks;
    const next: AuraBuff = {
      ...old,
      stacks: Math.min(old.maxStacks, old.stacks + add),
      ...(input.desc && input.desc.length > (old.desc?.length || 0) ? { desc: clean(input.desc, 120) } : {}),
      ...(input.source ? { source: clean(input.source, 80) } : {}),
      lastDecayRound: round,
    };
    return { buffs: list.map((b, i) => (i === idx ? next : b)), buff: next, stacked: next.stacks > prev };
  }
  const maxStacks = Math.max(1, Math.min(AURA_STACKS_MAX, Math.trunc(Number(input.maxStacks) || 3)));
  const fresh: AuraBuff = {
    id: `aura-${auraHash(`${name}|${round}`)}`,
    name,
    ...(clean(input.desc, 120) ? { desc: clean(input.desc, 120) } : {}),
    stacks: Math.min(maxStacks, add),
    maxStacks,
    ...(clean(input.source, 80) ? { source: clean(input.source, 80) } : {}),
    round,
    decayEvery: Math.max(1, Math.trunc(Number(input.decayEvery) || 4)),
    lastDecayRound: round,
  };
  const next = [...list, fresh];
  return { buffs: next.slice(-AURA_BUFF_MAX), buff: fresh, stacked: false };
}

/** 每过一轮调一次：到了 decayEvery 轮没再添，就淡一层；淡到 0 消失。 */
export function tickAuraBuffs(buffs: AuraBuff[] | undefined, round: number): AuraBuff[] {
  return normalizeAuraBuffs(buffs)
    .map((b) => {
      const every = b.decayEvery || 4;
      const since = round - (b.lastDecayRound ?? b.round);
      if (since < every) return b;
      const steps = Math.floor(since / every);
      const stacks = b.stacks - steps;
      return { ...b, stacks, lastDecayRound: (b.lastDecayRound ?? b.round) + steps * every };
    })
    .filter((b) => b.stacks > 0);
}

/** 提示词段：气运层数 → 叙事者得让它真的显灵。 */
export function buildAuraContext(buffs: AuraBuff[] | undefined): string {
  const list = normalizeAuraBuffs(buffs);
  if (!list.length) return "";
  const lines: string[] = ["## 气运（挂在主角身上的福祸，层数越多越明显——写正文时让它自然显灵，不必点破是「buff」）"];
  for (const b of list) {
    lines.push(`- ${b.name} ×${b.stacks}${b.desc ? `：${b.desc}` : ""}${b.source ? `（来自：${b.source}）` : ""}`);
  }
  lines.push("（气运只是风向，不是机械保送：一层是巧合，层数多了才成势；也会招来眼红或反噬。）");
  return lines.join("\n");
}
