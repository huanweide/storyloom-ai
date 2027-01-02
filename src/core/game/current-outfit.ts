import { attireOfSheetGendered, genderOfSheet } from "./attire";
import { OUTFIT_EDIT_MODEL, composeOutwardLook, outfitShotKey, type OutfitStyle } from "./outfit-shot";

type Sheet = Record<string, any>;
const SHOT_PROMPT_REV = "v6";

export function shotSalt(sheet: Sheet, overrideHash = "", style: OutfitStyle = "art"): string {
  return `${Number(sheet?.avatarVersion) || 0}|${OUTFIT_EDIT_MODEL}|${SHOT_PROMPT_REV}|style:${style}${overrideHash ? `|ov:${overrideHash}` : ""}`;
}

export function shotUrl(sagaId: string, key: string): string {
  return `/api/game/world/attire/shot?sagaId=${encodeURIComponent(sagaId)}&key=${key}`;
}

/** 缓存命中需要同人、同装、同头像版本及同一套绘图参数。 */
export function outfitIdentity(name: string, sheet: Sheet, overrideHash: string, style: OutfitStyle) {
  const attire = attireOfSheetGendered(sheet);
  const look = composeOutwardLook({ name, gender:genderOfSheet(sheet), attire, forImage:true });
  return { key:outfitShotKey(name,attire,look,shotSalt(sheet,overrideHash,style)), look };
}

type OutfitEntry = { key:string; binding:string; look:string };
/** 归属与绘图缓存分开。姿势和痕迹会变，头像版本与衣物状态必须相符。 */
export function outfitBinding(name:string, sheet:Sheet, overrideHash:string) {
  const attire=attireOfSheetGendered(sheet);
  const layers=attire.worn.hosiery ? attire.sockLayers?.map(x=>[x.name,x.state]) : undefined;
  return outfitShotKey(name,{...attire,pose:"stand",restraints:[],marks:[]},JSON.stringify(layers??[]),shotSalt(sheet,overrideHash));
}

export function recordOutfit(sheet:Sheet,name:string,shot:OutfitEntry & {url:string},overrideHash:string):Sheet {
  const entry={binding:shot.binding,key:shot.key,look:shot.look.slice(0,260)};
  const previous:OutfitEntry[]=Array.isArray(sheet.outfitCards) ? sheet.outfitCards : [];
  const outfitCards=[entry,...previous.filter(e=>e?.binding && e.binding!==shot.binding)];
  const current=outfitBinding(name,sheet,overrideHash)===entry.binding;
  return {...sheet,outfitCards,...(current && {latestOutfitShot:{...entry,url:shot.url,at:Date.now()}})};
}

export function currentOutfit(sagaId:string, name:string, sheet:Sheet, files:ReadonlySet<string>, overrideHash:string) {
  if (!files.size) return;
  if (Array.isArray(sheet.outfitCards)) {
    const binding=outfitBinding(name,sheet,overrideHash);
    const saved=sheet.outfitCards.find((e:OutfitEntry)=>e?.binding===binding && files.has(e.key));
    if (saved) return {key:saved.key,url:shotUrl(sagaId,saved.key),look:saved.look};
  }
  const latest = sheet.latestOutfitShot;
  const variants = (["art","real"] as const).map(style=>outfitIdentity(name,sheet,overrideHash,style));
  const hit = variants.find(v=>v.key===latest?.key && files.has(v.key)) ?? variants.find(v=>files.has(v.key));
  if (!hit) return;
  return {key:hit.key,url:shotUrl(sagaId,hit.key),look:hit.look.slice(0,260)};
}
