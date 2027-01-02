import { isLocalPlayerItem } from "./reconcile";
import type { GameItem } from "./types";
import { buildUnifiedInventory } from "./unified-inventory";

export type CardItem = Pick<GameItem, "name"> & Partial<Omit<GameItem, "effect">> & {
  broken?: boolean;
  effect?: GameItem["effect"] | string;
};

type SearchablePerson = {
  name: string; aliases?: string[]; role?: string; title?: string; faction?: string;
  realm?: string; status?: { location?: string }; location?: string;
  relationNote?: string; innRelationship?: string; craftPost?: string;
};

/** 岗位和行踪分开，出门访友的工匠仍在原处任职。 */
export function workshopDuty(post?: string) {
  if (typeof post !== "string") return "";
  const match = /^(.+)\/(sword|cloth)$/.exec(post);
  return match ? match[1] + (match[2] === "sword" ? " · 锻造坊" : " · 制衣坊") : "";
}

/** 多个词可以分别命中不同的公开字段，不查询经历、暗线或物品。 */
export function dossierMatch<T extends SearchablePerson>(person: T, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/);
  if (!words[0]) return true;
  const text = [
    person.name, person.role, person.title, person.faction, person.realm,
    person.status?.location || person.location, person.relationNote, person.innRelationship, workshopDuty(person.craftPost),
    ...(Array.isArray(person.aliases) ? person.aliases : []),
  ].filter(v => typeof v === "string").join("\n").toLowerCase();
  return words.every(word => text.includes(word));
}

/** 另一人持有的实物、尚未知晓的藏品都不能被旧穿戴表“补回来”。 */
export function visiblePack(all: CardItem[], name: string, player: string | null, known: string[] = []) {
  const self = !!player && player === name;
  const revealed = new Set(known);
  const concealed = new Set<string>();
  const items = all.filter(item => {
    // 抓获身份仅由持有人专用名单提供，出示或旧档缺少 hidden 也不沿用物品权限。
    if (item.captiveId) {
      concealed.add(item.name);
      return false;
    }
    const owns = self ? isLocalPlayerItem(item, player) : item.owner === name;
    if (owns && (self || !item.hidden || revealed.has(item.name))) return true;
    if (item.craft?.id) concealed.add(item.craft.id);
    if (owns && item.hidden) concealed.add(item.name);
    return false;
  });
  return { items: self ? items : items.map(item => revealed.has(item.name) && item.hidden ? { ...item, hidden: false } : item), concealed };
}

export function cardBag(items: CardItem[], owner: string, attire: unknown, concealed?: ReadonlySet<string>, sagaId?: string) {
  return buildUnifiedInventory({
    items: items.map(it => ({
      ...it, owner, quantity: it.quantity ?? 1, category: it.category || "other",
      acquiredRound: it.acquiredRound ?? 0, damaged: it.damaged ?? it.broken,
      effect: typeof it.effect === "object" ? it.effect : undefined,
      source: it.source || (typeof it.effect === "string" ? it.effect : ""),
    })),
    owner, attire, sagaId, concealed,
  });
}

export function effectText(effect: GameItem["effect"]) {
  const stat = (label: string, value?: number) =>
    value && Number.isFinite(value) ? label + (value > 0 ? " +" : " ") + value : "";
  return [
    stat("攻击", effect?.atk),
    stat("防御", effect?.def),
    stat("气血", effect?.hp),
    stat("真气", effect?.qi),
    stat("身法", effect?.speed),
    effect?.special ? String(effect.special).trim() : "",
  ].filter(Boolean).join(" · ");
}
