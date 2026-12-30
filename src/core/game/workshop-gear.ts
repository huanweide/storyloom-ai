import { attireOfSheetGendered, removeSlot, wearItem } from "./attire";
import type { GameItem } from "./types";

type Sheet = Record<string, any>;
type Sheets = Record<string, Sheet>;

export function setCraftWorn(sheet: Sheet, item: GameItem, equip: boolean): Sheet {
  const c = item.craft;
  if (!c) throw Error("没有实物编号");
  const a = attireOfSheetGendered(sheet);
  if (equip && (c.durability <= 0 || item.damaged)) throw Error("先回坊修整这件物品");
  if (!equip && a.worn[c.slot]?.itemId !== c.id) throw Error("这件已经收起");
  const attire = equip ? wearItem(a, c.slot, item.name, c.id) : removeSlot(a, c.slot);
  if (equip && attire.offIds) {
    attire.offIds = { ...attire.offIds };
    delete attire.offIds[c.slot];
  }
  return { ...sheet, attire };
}

/** 转手清除旧主的穿戴和换装引用。痕迹与过往经历仍保留。 */
export function releaseCraft(sheet: Sheet, item: GameItem): Sheet {
  const { id, slot } = item.craft!;
  const a = attireOfSheetGendered(sheet);
  if (a.worn[slot]?.itemId === id) delete a.worn[slot];
  if (a.offIds?.[slot] === id) { delete a.offIds[slot]; delete a.off[slot]; }
  if (a.pieces) a.pieces = a.pieces.filter(p => p.itemId !== id);
  // 保留穿搭单上的原编号，缺一件便提示补齐，不能悄悄换半套。
  return { ...sheet, attire: a };
}

export function syncCraftEquipment(items: GameItem[], sheets: Sheets, me: string): GameItem[] {
  return items.map(i => {
    const c = i.craft;
    const owner = i.owner || me;
    if (!c || !sheets[owner]) return i;
    const worn = sheets[owner].attire?.worn?.[c.slot];
    const equipped = !i.damaged && c.durability > 0 && worn?.itemId === c.id && worn.state === "worn";
    return equipped === i.equipped ? i : { ...i, equipped };
  });
}

/** 仅在构造参战者时合并。既不把背包复制进卡片，也不凭同名道具加攻防。 */
export function projectWorkshopGear(sheets: Sheets, items: GameItem[]): Sheets {
  const out = { ...sheets };
  for (const i of syncCraftEquipment(items,sheets,"")) {
    if (!i.craft || !i.equipped || !i.owner || !Object.hasOwn(sheets,i.owner)) continue;
    const s = out[i.owner];
    const gear = s.gear ? (Array.isArray(s.gear) ? s.gear : [s.gear]) : [];
    out[i.owner] = { ...s, gear: [i, ...gear] };
    if (i.craft.slot === "held") out[i.owner].weapons = [i.name, ...Array.isArray(s.weapons) ? s.weapons : []];
  }
  return out;
}

/** 每场完成后只结算一次。破损仍能在卡片看见，修好才恢复效果。 */
export function wearAfterBout(items: GameItem[],sheets: Sheets,fighters: string[]) {
  return syncCraftEquipment(items,sheets,"").map(i=>{
    if(!i.craft || !i.equipped || !fighters.includes(i.owner||""))return i;
    const loss=i.craft.cut==="temper"?15:i.craft.cut==="reinforce"?5:10;
    const durability=Math.max(0,i.craft.durability-loss);
    return {...i,damaged:durability===0,equipped:durability>0,craft:{...i.craft,durability}};
  });
}
