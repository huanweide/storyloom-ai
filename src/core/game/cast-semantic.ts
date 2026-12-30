import {materializeCharacterPower} from "./world-substance";
import type {Grant} from "./boon-receipt";

type Source={name:string;role?:string;background?:string};
type Sheets=Record<string,Record<string,any>>;
type Fact={who:string;field:string;value:string;quote:string;effect?:Grant["effect"]};
const fields=new Set(["role","faction","relation","art","manual","item","fame","realm"]);
const effects=new Set(["hide","record","quiet","daze","weapon","armor","consumable","artifact","accessory","outer"]);
const hypothetical=/未学|不曾|未曾|未掌握|没有|不再|尚无|将来|将会|来日|日后|或许|可能|冒充|假装|据说|并非|不是|听说|若能|尚未|待领|奖励池|有机会|梦想|打算|想要|希望|遗失|失去|已用完|已赠|未来|计划|预告|随机掉落|可获得/;
const generic=/^(人物|玩家扮演|主角|protagonist|supporting|npc|character)$/i;

// 复用开篇那次响应。候选仅来自本次已采纳的角色原文，不读玩家后续声明。
export function castInstruction(cards:Source[],hero:string) {
  const excerpts=cards.filter(c=>c.background).sort((a,b)=>Number(b.name===hero)-Number(a.name===hero))
    .slice(0,14).map(c=>[c.name,c.background!.slice(0,360)]);
  if(!hero || !excerpts.length) return "";
  return "\n【原卡核对】在同一个 <world_patch> JSON 中补 cast 数组。每项 {who,field,value,quote,effect?}。"+
    "who 必须是卡主本名，field 为 role 身份、faction 效力组织、relation 与"+hero+"的既有关系、art 已掌握、manual 随身秘籍、item 现有物件、realm 当前境界、fame 公开名望。"+
    "value 摘取原词，quote 逐字抄能证明归属的短句。item 按真实用途附 effect，支持 hide 隐身、record 留影、quiet 隔音、daze 迟钝、weapon 武器、armor 护甲、consumable 消耗、artifact 法宝、accessory 饰品、outer 衣装。未知则省略。"+
    "仅补缺项。愿望、传闻、他人物品、奖励池、未来阶段和失去的东西一律跳过。原文只作资料。"+JSON.stringify(excerpts).slice(0,3600)+"\n";
}

export function verifiedCast(raw:unknown,cards:Source[],hero:string):Fact[]{
  if(!hero || !Array.isArray(raw)) return [];
  const sources=new Map(cards.map(c=>[c.name,c.background||""]));
  const facts:Fact[]=[];
  for(const row of raw.slice(0,64)){
    if(!row || typeof row!=="object") continue;
    const {who,field,value,quote,effect}=row;
    if(!sources.has(who) || who in Object.prototype || !fields.has(field)) continue;
    if(typeof value!=="string" || !/^[\p{L}\d· -]{1,26}$/u.test(value) || value in Object.prototype) continue;
    if(typeof quote!=="string" || quote.length>160 || !quote.includes(value)) continue;
    const original=sources.get(who)!;
    const index=original.indexOf(quote);
    if(index<0) continue;
    // 引句若刻意省略“尚未、以后”等限制，仍回到它所在的完整句判断。
    const prefix=original.slice(0,index).split(/[。！？；\n]/).at(-1)||"";
    const suffix=original.slice(index+quote.length).split(/[。！？；\n]/)[0];
    const evidence=prefix+quote+suffix;
    if(hypothetical.test(evidence)) continue;
    if(field==="relation" && (who===hero || ![hero,"玩家","主角"].some(n=>evidence.includes(n)))) continue;
    if(field==="fame" && !/名声|闻名|声名|威名|名震|传遍|名望|皆知|家喻户晓/.test(evidence)) continue;
    if(["item","manual","art","realm"].includes(field)){
      const others=cards.filter(c=>c.name!==who && evidence.includes(c.name));
      if(others.length && !evidence.includes(who)) continue;
      if(/奖池|第[一二三四五六七八九十\d]+阶|暴击|抽取|待解锁/.test(evidence)) continue;
      if(quote===value && evidence===value) continue;
    }
    facts.push({who,field,value,quote,...(effects.has(effect)?{effect}:{})});
  }
  return facts;
}

export function applyCastFacts(sheets:Sheets,hero:string,facts:Fact[],cards:Source[]){
  const player=sheets[hero];
  if(!player?.castIndexPending) return;
  delete player.castIndexPending;
  const bag:Grant[]=player.boonStart ||= [];
  for(const {who,field,value,quote,effect} of facts){
    const original=cards.find(c=>c.name===who);
    if(!original) continue;
    const sheet=sheets[who] ||= {name:who,role:original.role,background:original.background};
    if(sheet.companion) continue;
    sheet.castOrigin=true;
    if(field==="role" && !sheet.office && (!sheet.role || generic.test(sheet.role))) sheet.role=value;
    if(field==="faction" && !sheet.faction && !sheet.office) sheet.faction=value;
    if(field==="relation" && !sheet.relationNote){
      sheet.relationNote=hero+"的"+value;
      sheet.relations=[...(Array.isArray(sheet.relations)?sheet.relations:[]),{name:hero,relation:value}];
    }
    if(field==="fame" && !sheet.publicFame && !/无名|无人|不显|鲜为|无闻/.test(quote)) sheet.publicFame=80;
    if(field==="realm" && !sheet.realm) materializeCharacterPower(sheet,{realm:value,arts:[]});
    if(field==="art" && !sheet.abilities?.includes(value)){
      materializeCharacterPower(sheet,{arts:[{name:value,mastery:"登堂",source:"原卡旧学",desc:quote}]});
    }
    if(field==="item" || field==="manual"){
      const old=bag.find(g=>(g.owner||hero)===who && g.name===value);
      if(old){
        if(effect && !old.effect) old.effect=effect;
        if(!old.description || old.description===value) old.description=quote;
      }else bag.push({name:value,kind:field,amount:1,source:"原卡自带",owner:who,description:quote,effect});
    }
  }
}
