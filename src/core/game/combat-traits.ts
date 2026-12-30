// 只有实物和已学会的招式提供特性。战阵仅保存当前受影响者的状态。
export const traitNames = [
  "毒伤",
  "虚弱",
  "灼伤",
  "流血",
  "迟缓",
  "破甲",
  "汲取",
  "抗毒",
  "护体",
  "回气",
  "生息",
  "反震",
  "迅捷",
  "强攻",
] as const;
export type TraitName = (typeof traitNames)[number];
export type CombatTrait = { kind: TraitName; power: number };
export type Condition = CombatTrait & { remaining: number; source: string };
export type TraitFighter = {
  id: string;
  hp: number;
  max: number;
  qi?: number;
  maxQi?: number;
  out?: boolean;
  conditions?: Condition[];
};
type Card = Record<string, any>;
const durations: Partial<Record<TraitName, number>> = {
  毒伤: 3,
  虚弱: 2,
  灼伤: 2,
  流血: 3,
  迟缓: 2,
  破甲: 2,
};
const value = (traits: readonly CombatTrait[], kind: TraitName) =>
  traits.find((t) => t.kind === kind)?.power || 0;
const ailment = (f: TraitFighter, k: TraitName) => value(f.conditions || [], k);

export function traitsOf(
  card: Card,
  items: Card[],
  owner: string,
  passives: string[],
  move?: string,
  player = false,
) {
  const result = new Map<TraitName, number>();
  function add(values: unknown) {
    if (!Array.isArray(values)) return;
    for (const t of values) {
      if (!t || !traitNames.includes(t.kind) || !Number.isInteger(t.power) || t.power < 1 || t.power > 3)
        continue;
      result.set(t.kind, Math.max(result.get(t.kind) || 0, t.power));
    }
  }
  for (const item of items) {
    if (
      !item?.equipped ||
      item.quantity <= 0 ||
      item.damaged ||
      item.hidden ||
      item.residentId ||
      item.durability <= 0 ||
      item.craft?.durability <= 0
    )
      continue;
    if (
      item.owner !== owner &&
      !(player && (!item.owner || ["主角", "你", "玩家", "player"].includes(item.owner)))
    )
      continue;
    if (item.craft) {
      const slot = card.attire?.worn?.[item.craft.slot];
      if (!item.craft.id || slot?.itemId !== item.craft.id || slot.state === "off") continue;
    }
    add(item.battleTraits);
  }
  for (const name of passives) add(card.sectArts?.[name]);
  if (move) add(card.sectArts?.[move]);
  return [...result.entries()].map(([kind, power]) => ({ kind, power }));
}
export function traitSpeed(f: TraitFighter, own: CombatTrait[]) {
  return value(own, "迅捷") * 2 - ailment(f, "迟缓") * 3;
}
export function adjustHit(
  raw: number,
  attacker: TraitFighter,
  attack: readonly CombatTrait[],
  defense: readonly CombatTrait[],
  defender?: TraitFighter,
) {
  if (raw <= 0) return 0;
  const amount =
    raw +
    value(attack, "强攻") * 2 -
    value(defense, "护体") * 2 +
    (defender ? ailment(defender, "破甲") * 2 : 0);
  return Math.max(1, Math.floor((amount * (10 - ailment(attacker, "虚弱") * 2)) / 10));
}

export function strikeTraits(
  a: TraitFighter,
  d: TraitFighter,
  attack: readonly CombatTrait[],
  defense: readonly CombatTrait[],
  damage: number,
) {
  if (damage <= 0 || d.out) return "";
  const notes: string[] = [];
  for (const t of attack) {
    const remaining = durations[t.kind];
    if (!remaining || d.hp <= 0) continue;
    const power = t.power - (t.kind === "毒伤" ? value(defense, "抗毒") : 0);
    if (power <= 0) {
      notes.push("毒性被化解");
      continue;
    }
    const active = (d.conditions ??= []);
    const old = active.find((x) => x.kind === t.kind);
    if (old && old.power > power) continue;
    const condition = { kind: t.kind, remaining, power, source: a.id };
    if (old) Object.assign(old, condition);
    else active.push(condition);
    notes.push(t.kind + "持续" + remaining + "次行动");
  }
  const heal = Math.min(damage, a.max - a.hp, value(attack, "汲取") * 2);
  if (heal > 0 && a.hp > 0) {
    a.hp += heal;
    notes.push("汲取气血" + heal);
  }
  const back = Math.min(a.hp, damage, value(defense, "反震") * 2);
  if (back > 0) {
    a.hp -= back;
    notes.push("反震气血" + back);
  }
  return notes.length ? notes.join("，") + "。" : "";
}

// 每次完成自身行动才消耗一拍。发言、开背包、等待玩家应对均不扣时长。
export function tickTraits(f: TraitFighter, own: readonly CombatTrait[]) {
  const notes: string[] = [];
  let lethal = "";
  if (!f.out && f.hp > 0) {
    for (const t of f.conditions || []) {
      if (t.kind === "毒伤" || t.kind === "灼伤" || t.kind === "流血") {
        const loss = Math.min(f.hp, t.power + (t.kind === "灼伤" ? 1 : 0));
        if (loss) {
          f.hp -= loss;
          notes.push(t.kind + "，气血减" + loss);
        }
        if (f.hp === 0) {
          lethal = t.source;
          break;
        }
      }
      t.remaining--;
      if (!t.remaining) notes.push(t.kind + "消退");
    }
    if (f.conditions) f.conditions = f.conditions.filter((t) => t.remaining > 0);
    const hp = Math.min(value(own, "生息"), f.max - f.hp);
    const qi = Math.min(2 * value(own, "回气"), (f.maxQi ?? 40) - (f.qi ?? 40));
    if (f.hp > 0 && hp > 0) {
      f.hp += hp;
      notes.push("气血回升" + hp);
    }
    if (f.hp > 0 && qi > 0) {
      f.qi = (f.qi ?? 40) + qi;
      notes.push("内息恢复" + qi);
    }
  }
  return { lethal, text: notes.length ? notes.join("，") + "。" : "" };
}
