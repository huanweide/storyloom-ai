import {actualItems} from "./wear-memory";
import {CLOUD_SET} from "./pink-layers";
import type {AttireState} from "./attire";
import { CAST_RECIPES } from "./3d-cast-recipes";
import { canParticipate } from "./participant-policy";
import { stageAvailable } from "./duet-stage";

export type Sex3D = "female" | "male";
type Piece = {name?:string; state?:string; slot?:string; itemId?:string};
export type Sheet3D = {
  spouse?:string; partner?:string; manorPartner?:string; relationState?:{spouse?:string;dead?:boolean;consent?:boolean};
  name?:string; characterId?:string; id?:string; streetId?:string; family?:{childId?:string};
  age?:number|string|null; gender?:string; sex?:string; dead?:boolean; minor?:boolean;
  isMinor?:boolean; consent?:boolean; fainted?:boolean; canStage?:boolean;
  appearance?:string|{hair?:string;hairColor?:string}; hairColor?:string; hair?:string; rainHair?:string;
  appearance3D?:{id?:string;recipeId?:string;hairColor?:string}; recipeId?:string;
  attire?:{worn?:Record<string,Piece>; sockLayers?:Piece[]; actualItems?:Piece[]};
  actualItems?:Piece[]; revealed?:{inventory?:{name:string}[]};
};
export const rigUrls = {female:"/dolls/yunxi/female-rig.glb",male:"/dolls/yunxi/male-rig.glb"};
const tones: [RegExp,string][] = [
  [/银白|雪白|霜白|银|白|灰/,"#d9dce8"],[/乌黑|墨黑|黑|乌|青丝/,"#24202c"],
  [/金|黄/,"#d4a258"],[/栗|棕|褐|茶/,"#70412e"],[/绯|赤|红/,"#a1353b"],
  [/粉|樱/,"#e6a9bd"],[/紫/,"#705188"],[/蓝|靛/,"#344c81"],[/碧|绿/,"#356c58"]
];
function hairTone(value:unknown,freeText=false) {
  if(typeof value!=="string")return;
  const text=value.trim();
  if(/^#[a-f\d]{6}$/i.test(text))return text.toLowerCase();
  const hair=freeText?text.match(/[银雪霜白灰乌墨黑金黄栗棕褐茶绯赤红粉樱紫蓝靛碧绿]{1,3}(?:色|的|柔顺|微卷|长|短|卷|直|碎|秀|头){0,4}[发髮]|青丝|(?:发色|头发|长发)[为是呈：: ]{0,3}[银白黑金黄栗棕褐茶绯赤红粉樱紫蓝靛碧绿]{1,3}/)?.[0]:text;
  if(hair)return tones.find(([pattern])=>pattern.test(hair))?.[1];
}
export function sexOf(sheet:Sheet3D):Sex3D|undefined {
  const gender=String(sheet.gender||sheet.sex||"").trim();
  if(/^(男|男性|男生|male|m)$/i.test(gender))return "male";
  if(/^(女|女性|女生|female|f)$/i.test(gender))return "female";
}
export function castFor(name:string, gender:Sex3D, sheet:Sheet3D={}) {
  const prior=sheet.appearance3D;
  const id=[prior?.id,sheet.characterId,sheet.family?.childId,sheet.streetId,sheet.id]
    .find(s=>typeof s==="string"&&s.trim())?.trim() || "name:"+name.trim();
  const choices=CAST_RECIPES.filter(r=>r.gender===gender);
  let hash=0;
  for(const c of id)hash=(Math.imul(31,hash)+c.charCodeAt(0))>>>0;
  const saved=choices.findIndex(r=>r.id===(prior?.recipeId||sheet.recipeId));
  const index=saved<0?hash%choices.length:saved;
  const recipe=choices[index];
  const a=sheet.appearance;
  const hair=hairTone(sheet.hairColor)??(typeof a==="object" ? hairTone(a?.hairColor)??hairTone(a?.hair) : hairTone(a,true))
    ??hairTone(sheet.hair)??hairTone(sheet.rainHair)??hairTone(prior?.hairColor)??recipe.look.hairColor;
  const look:Record<string,string|number>&{hairColor:string;skin:string}={...recipe.look,hairColor:hair};
  return {id,recipeId:recipe.id,gender,index,hair,look};
}
export type Cast3D=ReturnType<typeof castFor>;
export function assignCast(name:string,sheet:Sheet3D,source?:Sheet3D){
  const gender=sexOf(sheet)??(source&&sexOf(source));
  if(!gender)return sheet.appearance3D;
  const info=castFor(name,gender,{...sheet,hair:sheet.hair??source?.hair,hairColor:sheet.hairColor??source?.hairColor,
    appearance:sheet.appearance||source?.appearance});
  return {...sheet.appearance3D,id:info.id,recipeId:info.recipeId,hairColor:info.hair};
}
export function canRehearse(sheet?:Sheet3D){
  return !!sheet && canParticipate(sheet,{strictAgeFormat:true}) && stageAvailable(sheet);
}
export function roomWitness(name:string,present:string[],sheets:Record<string,Sheet3D>){
  const sheet=sheets[name];
  if(!sheet)return;
  const spouse=(s:Sheet3D)=>s.spouse||s.partner||s.manorPartner||s.relationState?.spouse;
  const others=present.filter(n=>n!==name&&canRehearse(sheets[n]));
  const partner=others.find(n=>n===spouse(sheet)||spouse(sheets[n])===name);
  if(others.length)return {name:partner||others[0],partner:!!partner};
}
export function bedActor(name:string,gender:Sex3D,sheet:Sheet3D) {
  const cast=castFor(name,gender,sheet);
  const source=sheet.actualItems??sheet.attire?.actualItems;
  const worn=Object.fromEntries(Object.entries(sheet.attire?.worn??{}).filter(([,item])=>item?.name)
    .map(([slot,item])=>[slot,{...item,slot}]));
  const sockLayers=(sheet.attire?.sockLayers??[]).map(p=>({...p,slot:"hosiery"}));
  const layers:Piece[]=Array.isArray(source)?source:actualItems({worn,sockLayers} as AttireState);
  const attire:Record<string,string>={};
  for(const item of layers){
    if(!item?.name||!item.slot||item.state==="off"||item.name===CLOUD_SET.hosiery)continue;
    const slot=item.slot==="socks"?"hosiery":item.slot;
    if(!["top","outer","armor","intimate","bottom","underwear","hosiery","shoes"].includes(slot))continue;
    const list=attire[slot]?.split("、")??[];
    if(!list.includes(item.name))attire[slot]=[...list,item.name].join("、");
  }
  return {id:cast.id,name,gender:gender[0],attire,look:cast.look,recipeId:cast.recipeId,
    items:sheet.revealed?.inventory?.map(o=>o.name).filter(Boolean)??[]};
}
