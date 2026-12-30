/** 门牌层可改名，借用现有地点父级找城。城内场景覆盖 current 后仍认上次抵达的城。 */
import type { WorkshopBook } from "./workshop";
export type Kind = "sword" | "cloth";
type Area = { places?: { current?: string; parents?: Record<string,string> }; workshops?: WorkshopBook };

export function workshopCity(ext: Area) {
  let p = ext.places?.current?.trim() || "";
  const seen = new Set<string>();
  while (p && !seen.has(p) && seen.size < 12) {
    if (/^(?:帝都|京师|京都)$|[城镇都寨堡宗郡县府州港]$/.test(p) && !p.includes(" · ")) return p;
    seen.add(p);
    p = ext.places?.parents?.[p] || "";
  }
  return ext.workshops?.city || "落石镇";
}

export function workshopKeeper(ext: Area, kind: Kind, sheets: Record<string, any>) {
  const city = workshopCity(ext);
  const shop = ext.workshops?.shops.find(s => s.city === city && s.kind === kind);
  if (shop) return shop.keeper;
  if (city === "落石镇") return kind === "sword" ? "陆青砚" : "锦娘";
  const hash = Array.from(city + kind).reduce((h, x) => (Math.imul(h,31) + x.charCodeAt(0)) >>> 0, 7);
  const given = kind === "sword" ? ["铸秋","长庚","定川","砺锋","青冶","百炼"] : ["云裁","缃绮","疏雨","秋绫","纫香","如织"];
  const base = "程秦顾沈梁萧杜谢许方唐林楚严"[hash % 14] + given[Math.floor(hash / 14) % given.length];
  let name = base;
  for (let n = 1; Object.hasOwn(sheets,name) && sheets[name]?.craftPost !== city + "/" + kind; n++) name = base + "·" + n;
  return name;
}

export function workshopPost(ext: Area, kind: Kind, sheets: Record<string, any>) {
  const city = workshopCity(ext);
  const name = workshopKeeper(ext,kind,sheets);
  const sword = kind === "sword";
  return { name, age: sword ? 43 : 36, gender: sword ? "male" : "female", isTownNpc:true, alive:true,
    role: sword ? "铸剑师" : "制衣师", craftPost: city + "/" + kind, location:city,
    bio:city+(sword?"铸剑师，擅长修旧刃。":"裁缝，擅长绗缝。"),
    personality: sword ? "认铁看断口，认人看守约。爱收旧刃，不肯在劣铁上落款。" : "先问穿衣的人要走多远，再决定留几寸余量。肯把针法教给耐心人。",
    background: city + (sword ? "的铸师，长于复合锻接与水淬。" : "的裁缝，长于夹衬与折褶。") };
}
