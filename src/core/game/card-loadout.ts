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
export function observerLoadout(rows: UnifiedInventoryItem[], concealed?: ReadonlySet<string>): CardLoadout {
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
    if (
      (slot === "outer" && layers.has("armor")) ||
      ((slot === "top" || slot === "bottom") && (layers.has("armor") || layers.has("outer")))
    )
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
