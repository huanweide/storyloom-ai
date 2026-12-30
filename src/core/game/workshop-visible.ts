import type { AttireSlot, AttireWorn } from "./attire";
import { isSelfOwner } from "./trade-bag";
import type { GameItem } from "./types";
import { isWorkshopId } from "./wardrobe-physical";

const publicSlots = [
  "armor", "outer", "top", "bottom", "shoes", "accessory", "held",
] as const satisfies readonly AttireSlot[];
type PublicSlot = (typeof publicSlots)[number];
type Appearance = { name: string; slot: PublicSlot };
type OutfitSource = {
  me: string;
  items: readonly GameItem[];
  sheets: Readonly<Record<string, unknown>>;
};
type Worn = Partial<Record<AttireSlot, Partial<AttireWorn>>>;

// 遮挡先看全部在身衣物。普通外袍、未完全脱下的外层也能遮住双坊出品。
function covered(slot: PublicSlot, worn: Worn): boolean {
  const armor = !!worn.armor && worn.armor.state !== "off";
  if (slot === "outer") return armor;
  if (slot === "top" || slot === "bottom") return armor || (!!worn.outer && worn.outer.state !== "off");
  return false;
}

function publicName(item: GameItem): string {
  const name = typeof item.name === "string" ? item.name.trim() : "";
  // 自拟名称也要经过公开检查，不能借配饰槽带出私衣名、协议行或内部编号。
  if (name.length > 24 || /[\r\n|]|(?:wf|rd|design):|里衣|亵衣|亵裤|内衣|内裤|肚兜|胸衣|贴身小衣/iu.test(name)) return "";
  return name;
}

/** 游历只读玩家当前穿戴。旧档不补默认衣物，也不按姓名关联现场人物。 */
export function visibleWorkshopOutfit({ me, items, sheets }: OutfitSource): Appearance[] {
  if (typeof me !== "string" || !me.trim() || !Array.isArray(items) || !sheets || !Object.hasOwn(sheets, me)) return [];
  const player = sheets[me] as { attire?: { worn?: Worn } } | undefined;
  const worn = player?.attire?.worn;
  if (!worn || typeof worn !== "object") return [];

  // 先查整个物品表，同号有两行时不能靠物主或行序猜测原件。
  const unique = new Map<string, GameItem | null>();
  for (const item of items) {
    const id = item?.craft?.id;
    // 工坊流水与尚衣局分段编号共用 wf:，身份按完整编号核对。
    if (typeof id !== "string" || !isWorkshopId(id) || id.length <= 3 || /\s/.test(id)) continue;
    unique.set(id, unique.has(id) ? null : item);
  }

  const result: Appearance[] = [];
  const entries = Object.values(worn);
  for (const slot of publicSlots) {
    const entry = worn[slot];
    if (!entry?.itemId || entry.state !== "worn" || covered(slot, worn)) continue;
    if (entry.slot != null && entry.slot !== slot) continue;
    if (entries.filter(w => w?.itemId === entry.itemId).length !== 1) continue;
    const item = unique.get(entry.itemId);
    if (!item?.craft || item.craft.slot !== slot || item.quantity !== 1) continue;
    if (item.hidden || item.damaged || item.equipped === false) continue;
    if (typeof item.owner !== "string" || !item.owner.trim() || !isSelfOwner(item.owner, [me])) continue;
    if (!Number.isFinite(item.craft.durability) || item.craft.durability <= 0) continue;
    const name = publicName(item);
    if (name) result.push({ name, slot });
  }
  return result;
}
