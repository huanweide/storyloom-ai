import { hashUnit } from "./detailed-bond";
import type { UnifiedInventoryItem } from "./unified-inventory";

export const slotTitles = {
  held: "手持",
  weapon: "兵器",
  armor: "护甲",
  outer: "外袍",
  top: "上衣",
  bottom: "下装",
  shoes: "鞋履",
  accessory: "配饰",
  equipment: "装备",
};
type Slot = keyof typeof slotTitles;
export type CardLoadout = {
  gear: { name: string; slot: Slot }[];
  bag: { name: string; claim?: string; seen?: string }[];
};

export function publicItemName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    !!name.trim() &&
    !/[\r\n|]|(?:wf|rd|design):|里衣|亵衣|亵裤|内衣|内裤|肚兜|胸衣|贴身小衣/iu.test(name)
  );
}
export function publicSlot(slot: unknown): slot is Slot {
  return typeof slot === "string" && Object.hasOwn(slotTitles, slot);
}

// 现场只接收可见字段，不把临时人物的物名送回正式档查找。
export function readCardLoadout(value: unknown): CardLoadout {
  const { gear, bag } = (value ?? {}) as Partial<CardLoadout>;
  return {
    gear: Array.isArray(gear)
      ? gear.flatMap((g) =>
          publicItemName(g?.name) && publicSlot(g.slot) ? [{ slot: g.slot, name: g.name }] : [],
        )
      : [],
    bag: Array.isArray(bag)
      ? bag.flatMap((b) =>
          publicItemName(b?.name)
            ? [
                {
                  name: b.name,
                  ...(typeof b.claim === "string" ? { claim: b.claim } : {}),
                  ...(typeof b.seen === "string" ? { seen: b.seen } : {}),
                },
              ]
            : [],
        )
      : [],
  };
}
/** 以书和人物为种子。开关页面、调整排序或读档都不会重新抽取。 */
export function glimpseBag<T extends { name: string }>(bag: T[], saga: string, owner: string, known: string[]): T[] {
  const names = [...new Map(bag.map(item => [item.name, item])).values()];
  const score = (item: T) => hashUnit([saga, owner, item.name].join("|"));
  names.sort((a,b) => score(a) - score(b) || a.name.localeCompare(b.name));
  const revealed = new Set(known);
  return names.filter((item, index) => index < 3 || revealed.has(item.name));
}

export function observerLoadout(rows: UnifiedInventoryItem[], concealed?: ReadonlySet<string>, publicGear = false): CardLoadout {
  const result: CardLoadout = { gear: [], bag: [] };
  const layers = new Set(rows.filter((x) => x.worn).map((x) => x.slot));
  const ids = new Map<string, number>();
  for (const { craft } of rows) if (craft?.id) ids.set(craft.id, (ids.get(craft.id) ?? 0) + 1);
  for (const row of rows) {
    const { name, craft } = row;
    if (
      row.hidden ||
      !publicItemName(name) ||
      (craft && (ids.get(craft.id) !== 1 || concealed?.has(craft.id) || row.quantity !== 1))
    )
      continue;
    const slot = row.slot || craft?.slot;
    if (slot !== undefined && !publicSlot(slot)) continue;
    if (!row.worn) {
      result.bag.push({ name });
      continue;
    }
    if (!row.equipped || row.damaged) continue;
    if (!publicGear && (
      (slot === "outer" && layers.has("armor")) ||
      ((slot === "top" || slot === "bottom") && (layers.has("armor") || layers.has("outer")))
    ))
      continue;
    result.gear.push({
      name,
      slot: (!slot || slot === "held") && row.rawCategory === "weapon" ? "weapon" : slot || "equipment",
    });
  }
  return result;
}
export function askAboutItem(name: string, draft: string) {
  const line = "这件「" + name + "」有什么来历？";
  return draft.includes(line) ? draft : draft.trim() ? draft + " " + line : line;
}
