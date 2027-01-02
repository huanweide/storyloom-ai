import {marketMaskOf} from "./mask-catalog";
import type { WorldAutoEvent } from "./world-auto-events";
import type { ReputeBook } from "./reputation";

export interface CastContext {
  sheets: Record<string,any>;
  repute?: ReputeBook;
  hero: string;
  seed: string;
  place?: string;
  recent?: string;
}

export interface Inspiration {
  name:string;
  faction:string;
  art?:string;
}

// 独立抽签。增删人物不改变原有奇遇的时间、数量、类型和战利品价值。
function draw(key:string) {
  let n=2166136261;
  for (const c of key) n=Math.imul(n ^ c.charCodeAt(0),16777619);
  n=Math.imul(n ^ (n>>>16),0x7feb352d);
  n=Math.imul(n ^ (n>>>15),0x846ca68b);
  return ((n ^ (n>>>16))>>>0)/4294967296;
}

function castWeight(card:Record<string,any>){
  const realm=String(card.realm||card.powerPanel?.realm||"");
  const strong=/元婴|化神|炼虚|合体|大乘|渡劫|大宗师|绝顶|传奇|剑圣|巅峰|无双/.test(realm) || card.arenaRank==="A" ||
    Array.isArray(card.abilities) && card.abilities.length>=5;
  return (strong?1.6:0)+(card.authored || card.fromWish?2:0);
}

// 同一游戏本、同一轮、同一地点固定一位。只补公共场景，人物明确的去处优先。
export function pickVisitor(ctx:CastContext,round:number,present:string[]) {
  if (!ctx.place || !/街|镇口|城门|茶楼|茶馆|市集|集市|酒楼|客栈大堂|渡口|驿站|广场|码头|闹市/.test(ctx.place) ||
    /卧房|寝|密室|私室|内室|地牢|客房/.test(ctx.place) || present.length>=5) return;
  const candidates:{name:string;weight:number}[]=[];
  let total=0;
  for(const [name,card] of Object.entries(ctx.sheets)){
    if(!card || name===ctx.hero || present.includes(name) || card.companion || card.office || card.isTownNpc ||
       card.isPlayer || card.hidden || card.isHidden || marketMaskOf(card)?.worn || card.dead || card.status?.dead || card.missing ||
       card.imprisoned || card.status?.imprisoned || card.away || card.status?.away || card.travelling || card.battleCaptive ||
       card.relationState?.dead || card.relationState?.imprisoned || card.alive===false || card.status?.unconscious)continue;
    if(!card.castOrigin && !card.authored && !card.fromWish && !card.castMember) continue;
    const place=card.status?.location||card.place||card.location;
    if(place && place!==ctx.place)continue;
    if(ctx.recent?.includes(name))continue;
    const fame=ctx.repute?.chars?.[name]?.fame??card.publicFame??0;
    const weight=1+castWeight(card)+Math.max(0,Math.min(100,fame))/100+Math.min(5,card.wishPriority||0);
    candidates.push({name,weight});
    total+=weight;
  }
  const key=ctx.seed+"|visit|"+round+"|"+ctx.place;
  if(!total || draw(key)>=Math.min(.58,total/(total+7)))return;
  let threshold=draw(key+"|pick")*total;
  for(const entry of candidates){
    threshold-=entry.weight;
    if(threshold<0)return entry.name;
  }
}

export function pickInfluence(ctx:CastContext,key:string,history:WorldAutoEvent[]=[]):Inspiration|undefined {
  const rows:{person:Inspiration;weight:number}[]=[];
  const counts=new Map<string,number>();
  const last=history.slice(-4).map(e=>e.inspiration?.name);
  for (const [name,card] of Object.entries(ctx.sheets)) {
    if (name===ctx.hero || !card || card.companion || card.dead || card.status?.dead || card.hidden || card.isHidden || card.missing) continue;
    const faction=String(card.faction||card.sect||"").trim();
    if (!faction || /^(?:无|无门无派|未详|未知|散修)$/.test(faction) || faction.length>24) continue;
    if (!card.castMember && !card.office && !card.publicFame && !card.castOrigin) continue;
    const fame=Math.max(0,Math.min(100,Number(ctx.repute?.chars?.[name]?.fame ?? card.publicFame ?? 0)||0));
    const local=!!ctx.place && [card.status?.location,card.location,card.home].includes(ctx.place);
    const mentioned=!!ctx.recent && (ctx.recent.includes(name)||ctx.recent.includes(faction));
    const involved=!!card.relationNote && String(card.relationNote).includes(ctx.hero);
    const repeat=last.at(-1)===name ? 0.12 : last.includes(name) ? 0.55 : 1;
    const weight=(0.24+0.3*castWeight(card)+Math.min(6,Number(card.wishPriority)||0)+2.7*(fame/100)**2+(local?0.8:0)+(mentioned?1:0)+(involved?0.35:0))*repeat;
    const arts=Array.isArray(card.abilities)?card.abilities.filter((v:unknown)=>typeof v==="string" && v.length<=22):[];
    const art=arts[Math.floor(draw(key+name)*arts.length)];
    rows.push({person:{name,faction,...(art?{art}:{})},weight});
    counts.set(faction,(counts.get(faction)||0)+1);
  }
  if (!rows.length) return;
  rows.sort((a,b)=>a.person.name.localeCompare(b.person.name,"zh"));
  let total=0;
  for (const r of rows) {
    r.weight/=Math.sqrt(counts.get(r.person.faction)!);
    total+=r.weight;
  }
  // 留出独立于已知人物的新故事，防止名人垄断所有事件。
  if (draw(ctx.seed+"|world|"+key)>=Math.min(.78,total/(total+6))) return;
  let position=draw(ctx.seed+"|actor|"+key)*total;
  for(const row of rows) {
    position-=row.weight;
    if(position<0) return row.person;
  }
}

export function influencePrompt(ctx:CastContext,key:string,history:WorldAutoEvent[]=[]) {
  const origin=pickInfluence(ctx,key,history);
  if (!origin) return "";
  const {name,faction,art}=origin;
  const sheet=ctx.sheets[name];
  const background=String(sheet.background||"").split(/## [^\n]*背景[^\n]*\n/).at(-1)?.split("\n##")[0]?.trim().slice(0,170);
  return "\n【可延展的旧线】"+name+" · "+faction+(art?" · "+art:"")+"。"+(background||"")+
    "\n若本场合适，可从旧案、门人、对手或流散器物中选一条牵出新线。只取与当下有关的公开事实，勿凭名声推定私交、行踪或授艺。新出场者沿用正常人物登记。\n";
}

export function linkEvent(event:WorldAutoEvent,ctx:CastContext|undefined,history:WorldAutoEvent[]){
  if (!ctx) return;
  const source=pickInfluence(ctx,event.id,history);
  if (!source) return;
  const {name,faction,art}=source;
  event.inspiration=source;
  const count=Math.max(1,event.factions.length);
  event.factions=[faction,...event.factions.filter(n=>n!==faction)].slice(0,count);
  if (event.standoffNote) event.standoffNote=event.factions.join("与")+"在此对峙，谁都没肯先走。";
  const clues=[
    faction+"早年失散的一页账上，曾把"+name+"和"+event.place+"写在同一行。",
    "去往"+event.place+"的旧路引上，盖着"+faction+"的印，落款提到了"+name+"。",
    "旧主人托人捎话，要拿此物去"+faction+"问一问"+name+"的旧事。",
  ];
  const clue=clues[Math.floor(draw(ctx.seed+event.id+"clue")*clues.length)];
  event.detailLine+=" "+clue;
  event.rumorLine+=" 听说"+faction+"也在打听。";
  const roll=draw(ctx.seed+event.id+"treasure");
  if (roll<.6){
    if (event.treasure.kind==="manual" && art) {
      const old=event.treasure.name;
      event.treasure.name=art+"残页";
      event.detailLine=event.detailLine.replaceAll(old,event.treasure.name);
      event.rumorLine=event.rumorLine.replaceAll(old,event.treasure.name);
      event.title=event.title.replaceAll(old,event.treasure.name);
    }
    event.treasure.desc=clue+event.treasure.desc.replace(/^\s+/,"");
  }
  const guard=event.guardian;
  if (!guard) return;
  const previous=guard.faction;
  guard.faction=faction;
  guard.background=guard.background.replaceAll(previous,faction)+" "+clue;
  if(guard.name===name || Object.hasOwn(ctx.sheets,guard.name)) {
    const old=guard.name;
    guard.name=old+"·"+event.id.split("-").at(-1);
    guard.background=guard.background.replaceAll(old,guard.name);
    event.detailLine=event.detailLine.replaceAll(old,guard.name);
  }
  if (art && draw(ctx.seed+event.id+"pupil")<.4) {
    if(!guard.arts.some(a=>a.name===art)) guard.arts.push({name:art,mastery:"初学"});
    guard.background+=" 曾从流散抄本里学过几手"+art+"。";
  }
}
