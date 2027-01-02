import { effectOf,shortArt,visualFor } from "./study-loadout";
import { bestUltimateArt,ultimateEligibility } from "./ultimate-persona";
import { isMovementArt,readSignature,signatureForms,utilityArt,type Signature,type SignatureForm } from "./battle-signature";
import { declarationFor } from "./battle-ultimate";

type Card=Record<string,any>;
export type PersonalTechnique={
  art:string; signature?:Signature; title?:string; occasion?:string;
  tradition?:string;
};

// 只从本人的现有招式还原根基。同名、空手缺械和未带上场不能借用另一招。
function resolveBase(name:unknown,available:string[]) {
  if(typeof name!=="string"||!name.trim())return;
  if(available.includes(name))return name;
  const same=available.filter(a=>shortArt(a)===name);
  return same.length===1?same[0]:undefined;
}
export function personalTechnique(card:Card, pool:string[], remembered?:Signature):PersonalTechnique|undefined{
  const profile=card.ultimate;
  const available=pool.filter(n=>n!=="直拳"&&!isMovementArt(n)&&!utilityArt.test(n)&&effectOf(n,card).force>0);
  if(!available.length)return;
  const bound=profile?.art || profile?.signature?.art;
  const original=resolveBase(bound,available);
  if(bound && !original)return;
  const normalized=original && profile?.signature?.art===shortArt(original)
    ? {...profile.signature,art:original} : profile?.signature;
  const known=original && readSignature(normalized,original);
  if(known&&original)return {art:original,signature:known};
  const old=card.powerPanel?.ultimate;
  if(!original && !old?.name && !ultimateEligibility(card).eligible)return;
  const previous=remembered && readSignature(remembered,remembered.art);
  if(previous && available.includes(previous.art) && (!original||original===previous.art))
    return {art:previous.art,signature:previous};
  const best=bestUltimateArt(card);
  const base=original||resolveBase(old?.name,available)||resolveBase(best?.name,available)
    ||available.reduce((a,b)=>effectOf(a,card).force>=effectOf(b,card).force?a:b);
  const name=String(profile?.title||old?.name||"").trim();
  return {art:base,
    tradition:[old?.desc,old?.effect,old?.cost].filter(t=>typeof t==="string").join(" · ").slice(0,160)||undefined,
    title:/^[\u3400-\u9fff]{2,6}$/.test(name)?name:undefined,
    occasion:typeof old?.trigger==="string"?old.trigger.slice(0,90):undefined};
}

// 模型选择使用时机，已定的招名、招意与特性不随一句别名变动。
// 旧人物仅有根基时，按实际功法补足演出，模型仍决定打、守、留势或抽身。
export function resolvePersonalForm(plan:PersonalTechnique,card:Card,name:string,draft:unknown,words:string):Signature{
  if(plan.signature)return plan.signature;
  const generated=readSignature(draft,plan.art);
  if(generated)return {...generated,title:plan.title||generated.title};
  const base=shortArt(plan.art);
  const delivery=visualFor(base,"hit",undefined,()=>0);
  const tone=effectOf(plan.art,card).tone;
  const form:SignatureForm=delivery==="hidden"?"追影":delivery==="ranged"?"透劲":
    tone==="tide"||tone==="wind"?"回澜":"摧锋";
  const prefix:Record<SignatureForm,string>={追影:"逐影",透劲:"贯日",回澜:"回潮",摧锋:"崩岳"};
  const tail=base.replace(/[^\u3400-\u9fff]/g,"").slice(-4);
  const title=plan.title||prefix[form]+(tail||"破阵");
  const line=String(card.ultimateLine||(card.ultimate?.source!=="pool" && card.ultimate?.line)||words||declarationFor(name,card)).trim().slice(0,30);
  const scene=delivery==="hidden"?"袖口斜掠，几线寒芒交错飞出":delivery==="ranged"?"前脚点地，劲力沿臂凝成一线":
    "脚掌碾地，腰肩拧转，积下的力道尽数送出";
  return {title,form,art:plan.art,tone,line,scene};
}
export function describePrivateForm(plan:PersonalTechnique,full:boolean) {
  const s=plan.signature;
  return {
    根基:plan.art,时机:plan.occasion,所学:plan.tradition,可以施展:full,
    ...(s?{本人特性:s.form,发挥条件:signatureForms[s.form]}:{可选招意:signatureForms}),
  };
}
