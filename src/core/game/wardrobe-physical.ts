import { ATTIRE_SLOT_IDS, wearItem, type AttireSlot, type AttireState } from "./attire";
import { isSelfOwner } from "./trade-bag";
import type { GameItem } from "./types";
import { closetPieces, outfit } from "./wear-closet";
import { actualItems, type WearPiece } from "./wear-memory";

type Sheet = Record<string, unknown>;
export const isWorkshopId = (id?:string) => typeof id === "string" && id.startsWith("wf:");

// 旧图鉴用名字解锁，只能接收普通衣装。工坊件的历史不构成持有证明。
export function everydayAttire(a: AttireState): AttireState {
  const next = {...a, worn:{...a.worn}, off:{...a.off}, offIds:{...a.offIds},
    pieces:a.pieces?.filter(x=>!isWorkshopId(x.itemId)),
    sockLayers:a.sockLayers?.filter(x=>!isWorkshopId(x.itemId))};
  for (const slot of ATTIRE_SLOT_IDS) {
    if (isWorkshopId(next.worn[slot]?.itemId)) delete next.worn[slot];
    if (isWorkshopId(next.offIds[slot])) {
      delete next.off[slot];
      delete next.offIds[slot];
    }
  }
  return next;
}

const wearable = new Set(["clothing","weapon","equipment","armor","accessory"]);
export function regularBag(items: GameItem[], me:string) {
  return items.filter(it=>it && !it.craft && !it.hidden && (it.quantity ?? 1)>0 && isSelfOwner(it.owner,[me]));
}

export function physicalCatalog(a:AttireState, owner:Sheet, player:Sheet, items:GameItem[], me:string, target:string) {
  const rows = regularBag(items, me);
  const pieces = closetPieces(everydayAttire(a),owner,player,rows.map(row=>({...row})));
  for (const row of items) {
    const craft=row?.craft;
    if (!craft || !isWorkshopId(craft.id) || row.hidden || row.quantity !== 1 || row.damaged || !(craft.durability > 0)) continue;
    if (target===me ? !isSelfOwner(row.owner,[me]) : row.owner!==target) continue;
    if (ATTIRE_SLOT_IDS.includes(craft.slot)) pieces.push({name:row.name,slot:craft.slot,itemId:craft.id});
  }
  return pieces;
}

// 日常衣物允许重穿。未持有的名字不能直接解锁，且不会回收同名的工坊编号。
export function regularWear(a:AttireState,slot:AttireSlot,name:string,owner:Sheet,player:Sheet,items:GameItem[],me:string) {
  const rows = regularBag(items,me);
  const pieces = closetPieces(everydayAttire(a),owner,player,rows.map(row=>({...row})));
  const matches = pieces.filter(w=>w.slot===slot && w.name===name);
  const off = a.off[slot]===name && matches.find(w=>w.itemId===a.offIds?.[slot]);
  const match = off || matches[0];
  if (!match && !rows.some(row=>row.name===name && wearable.has(row.category))) {
    throw Error("这里没有这件衣物。工坊实物请在「工坊」页按编号换上。");
  }
  return wearItem(a,slot,name,match?.itemId ?? "old:"+slot+":"+name);
}

export function updateLook(a:AttireState,catalog:WearPiece[],op:string,raw:string): AttireState {
  const name=raw.trim();
  if (!name || name.length>24) throw Error("穿搭名需为 1 至 24 个字。");
  const presets=a.presets??[];
  const saved=presets.find(x=>x.name===name);
  if (op==="save_look") {
    if (saved) throw Error("已有同名穿搭，请换个名字。");
    if (presets.length>=16) throw Error("穿搭已达 16 套，请先移除旧搭配。");
    const ids=actualItems(a).map(x=>x.itemId);
    if (!ids.length || ids.length>16 || new Set(ids).size!==ids.length || ids.some(id=>!catalog.some(w=>w.itemId===id))) throw Error("穿戴清单为空、重复或已变化，请检查后再存。");
    // 老档衣物未必在图鉴里。保留原物编号，不把实物的归属复制进衣橱。
    const pieces = new Map((a.pieces??[]).map(w=>[w.itemId,w]));
    for (const w of actualItems(a)) if (!isWorkshopId(w.itemId)) pieces.set(w.itemId,w);
    return {...a,pieces:[...pieces.values()],presets:[...presets,{name,ids}]};
  }
  if (!saved) throw Error("这套穿搭已变更，请刷新。");
  if (op==="forget_look") return {...a,presets:presets.filter(x=>x!==saved)};
  if (op!=="use_look" || !saved.ids.length) throw Error("穿搭清单无效。");
  const chosen=saved.ids.map(id=>catalog.find(w=>w.itemId===id));
  if (chosen.some(w=>!w)) throw Error("这套穿搭有衣物已不在手中或已破损，原穿着不变。");
  if (a.insertables.some(it=>it.where!=="mouth") && chosen.some(w=>w?.slot==="bottom" || w?.slot==="underwear")) throw Error("请先取下占用下装的器具。");
  const next=outfit(a,catalog,saved.ids);
  for (const w of Object.values(next.worn)) if (w) w.state="worn";
  return next;
}

export function garmentMatch(query:string, parts:(string|undefined)[]) {
  const haystack=parts.join(" ").toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(term=>haystack.includes(term));
}
