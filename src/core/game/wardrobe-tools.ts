import { type AttireRestraint, type AttireState, normalizeAttire } from "./attire";
import { isEroticTool } from "./erotic-tool";
import { isSelfOwner } from "./trade-bag";
import type { GameItem } from "./types";

export const wearableTools = { blindfold: "眼罩", collar: "项圈", gag: "口球" } as const;
export type ToolSlot = keyof typeof wearableTools;
export type WardrobeTool = {name:string; quantity:number; slot?:ToolSlot};

function slotOf(name:string): ToolSlot | undefined {
  if (/眼罩|蒙眼布/.test(name)) return "blindfold";
  if (/项圈/.test(name)) return "collar";
  if (/口球|口塞/.test(name)) return "gag";
}

// 行囊记录所有权，人物卡记录占用。只计算尚能分配的件数，旧档摘下不会生成物品。
export function availableTools(items:GameItem[],me:string,sheets:Record<string,unknown>):WardrobeTool[] {
  const stock=new Map<string,WardrobeTool>();
  for (const row of items) {
    if (!row || row.hidden || row.damaged || row.equipped || row.craft || !isSelfOwner(row.owner,[me])) continue;
    const name=String(row.name||"").trim();
    const count=row.quantity ?? 1;
    if (!name || name.length>24 || !Number.isSafeInteger(count) || count<1) continue;
    const slot=slotOf(name);
    if (!slot && !isEroticTool(name) && !/布团|布条|塞子|木塞|软塞|铃铛/.test(name)) continue;
    stock.set(name,{name,quantity:(stock.get(name)?.quantity||0)+count,...(slot?{slot}:{})});
  }
  if (!stock.size) return [];
  const fallback:ToolSlot[]=[];
  for (const sheet of Object.values(sheets)) {
    const raw=(sheet as {attire?:AttireState}|null)?.attire;
    if (!raw?.insertables?.length && !raw?.restraints?.length) continue;
    const a=normalizeAttire(raw);
    for (const item of a.insertables) {
      const row=stock.get(item.name);
      if (row) row.quantity--;
    }
    for (const slot of a.restraints||[]) {
      if (!isToolSlot(slot)) continue;
      const name=a.toolNames?.[slot];
      if (!name) fallback.push(slot);
      else {
        const row=stock.get(name);
        if (row?.slot===slot) row.quantity--;
      }
    }
  }
  const rows=[...stock.values()];
  for (const slot of fallback) {
    const row=rows.find(t=>t.slot===slot && t.quantity>0);
    if (row) row.quantity--;
  }
  return rows.filter(t=>t.quantity>0);
}

export function isToolSlot(slot?:AttireRestraint):slot is ToolSlot {
  return !!slot && Object.hasOwn(wearableTools,slot);
}

export function toolConflict(before:AttireState,after:AttireState,stock:WardrobeTool[],requested?:string):string {
  const added=after.insertables.find(i=>!before.insertables.some(prev=>prev.name===i.name && prev.where===i.where));
  const slot=after.restraints?.find(s=>isToolSlot(s) && !before.restraints?.includes(s));
  if (!added && !isToolSlot(slot)) return "";
  const item=stock.find(t=>added ? t.name===added.name && (!t.slot || (t.slot==="gag" && added.where==="mouth"))
    : t.slot===slot && (!requested || requested===t.name));
  if (!item) return "行囊中没有可用的这件器具。";
  if ((slot==="gag" && before.insertables.some(i=>i.where==="mouth")) ||
      (added?.where==="mouth" && before.restraints?.includes("gag"))) return "请先取下口中器具。";
  if (isToolSlot(slot)) after.toolNames={...after.toolNames,[slot]:item.name};
  return "";
}
