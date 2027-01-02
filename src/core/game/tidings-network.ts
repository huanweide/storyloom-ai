import {wearingMarketMask} from "./market-mask";
import { clockIndex, normalizeClock } from "./world-clock";
import { readIntel, noteIntel, matchWords } from "./world-intelligence";
import { workshopCity } from "./workshop-site";
import type { RainState } from "./rain-house";

export type Conversation = Pick<RainState,"ext"|"me"|"sheets"|"round">;
export type Lead = {kind:"shelf"|"sale"|"held"|"person"|"site"|"goods"|"society"; id:string; name:string; keeper?:string; shop?:"sword"|"cloth"};
type Kind = "talk"|"buy"|"exchange"|"listen"|"ask"|"show"|"report"|"relay"|"witness"|"sell";
type Passage = {from:string; to:string; voice:string; said:string; at:number; kind:Kind; cost?:number; open:boolean; via?:string; partial?:boolean};
export type Word = {key:string; event?:string; actor:string; voice:string; claim:string; at:number; city:string; place:string; open:boolean;
  target?:Lead; edges:Passage[]};
export type Errand = {key:string; who:string; kind:"check"|"seek"|"report"|"carry"; at:number; due:number; to?:string; result?:string; city:string};
export type Network = {serial:number; records:Word[]; jobs:Errand[]; last?:number; posts?:{guard:string;city:string;place:string;at:number;until:number}[]};
type Store={tidings?:Network};
export const instant=(c:Conversation)=>clockIndex(normalizeClock(c.ext.clock));
const txt = (v:unknown,n=160)=>typeof v==="string" && v.trim() && v.length<=n && !/[\u0000-\u001f]/u.test(v);
const ordinal=(x:unknown)=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;
export const cleanWord = (text:string)=>String(text||"").replace(/[\u0000-\u001f<>|]/g," ").trim().slice(0,160);
export {matchWords};
const validVoice=(x:string)=> !/(?:\bwf:|\brd:|field:|\border:|<<|>>|\|)/iu.test(x);
export const faceName=(c:Conversation,who:string)=>{
  if(wearingMarketMask(c.ext,c.sheets,c.me,who))return who===c.me?"蒙面人":"蒙面客";
  const card=c.sheets[who];
  // 独立的易容仍有效，角色称谓和旧蒙面开关不能代替黑市实物。
  if(card?.disguised)return "蒙面客";
  return spokenName(who);
};
export const spokenName=(name:string)=>validVoice(name)?cleanWord(name).slice(0,32):"一名过客";
const kinds = ["talk","buy","exchange","listen","ask","show","report","relay","witness","sell"];
/** 持久化的每次转述只含说话人已知的版本。人物名相同也不能合并持久身份。 */
export function readTidings(raw:unknown):Network|undefined {
  if(!raw||typeof raw!=="object")return;
  const data=raw as Network;
  if(!Array.isArray(data.records)||!Array.isArray(data.jobs)||!ordinal(data.serial))return;
  const seen=new Set<string>();
  const records:Word[]=[];
  for(const r of data.records.slice(-240)){
    if(!r||!/^w[1-9]\d{0,15}$/.test(r.key)||seen.has(r.key)||!txt(r.actor)||!txt(r.claim,240)||!validVoice(r.claim)||
       !txt(r.voice,40)||!txt(r.city,80)||!txt(r.place,80)||!ordinal(r.at)||typeof r.open!=="boolean"||!Array.isArray(r.edges))continue;
    if(r.target&&(!["shelf","sale","held","person","goods","site","society"].includes(r.target.kind)||
      !txt(r.target.id)||!txt(r.target.name,80)))continue;
    const known=new Set([r.actor]);
    const edges:Passage[]=[];
    for(const e of r.edges.slice(0,96)){
      if(!e||!known.has(e.from)||!txt(e.to)||!txt(e.said,240)||!validVoice(e.said)||!txt(e.voice,40)||!ordinal(e.at)||
          !kinds.includes(e.kind)||typeof e.open!=="boolean"||e.from===e.to)continue;
      known.add(e.to);edges.push(e);
    }
    records.push({...r,edges});seen.add(r.key);
  }
  const jobs=data.jobs.filter(j=>j&&seen.has(j.key)&&txt(j.who)&&txt(j.city)&&ordinal(j.at)&&ordinal(j.due)&&
    j.due>j.at&&["check","seek","report","carry"].includes(j.kind)&&(!j.to||txt(j.to))).slice(-80);
  const posts=Array.isArray(data.posts)?data.posts.filter(p=>p&&txt(p.guard,70)&&txt(p.city,80)&&txt(p.place,80)&&ordinal(p.at)&&ordinal(p.until)&&p.at<p.until).slice(-24):[];
  return {...(posts.length?{posts}:{}),serial:Math.max(data.serial,0,...records.map(r=>Number(r.key.slice(1)))),records,jobs,...(ordinal(data.last)?{last:data.last}:{})};
}
export function ledger(s:Conversation):Network {
  return s.ext.tidings??={serial:0,records:[],jobs:[]};
}
export const heard=(r:Word,who:string)=>r.actor===who||r.edges.some(e=>e.to===who);
export const reach=(r:Word)=>new Set([r.actor,...r.edges.map(e=>e.to)]).size;
export const hearsay=(ext:Store,who:string):Word[]=>(ext.tidings?.records??[]).filter(r=>heard(r,who) && !(r.actor===who && r.event?.startsWith("question:")));
export const witnesses=(ext:Store,who:string,event:string)=>new Set(hearsay(ext,who).filter(r=>r.event===event).map(r=>r.actor)).size;
export const arrival=(r:Word,who:string,at=Infinity)=>r.edges.find(e=>e.to===who&&!e.partial&&e.at<=at)??r.edges.find(e=>e.to===who&&e.at<=at);
export const speech=(r:Word,who:string,at=Infinity)=>r.at>at?"":r.actor===who?r.claim:arrival(r,who,at)?.said??"";
export const canRetell=(r:Word,who:string,at=Infinity)=>{
  if(r.at>at)return false;
  const got=arrival(r,who,at);
  return r.actor===who?r.open:!!got?.open&&!got.partial&&got.at<=at;
};
export const heardBy=(r:Word,who:string,at:number)=>r.at<=at&&(r.actor===who||!!r.edges.some(e=>e.to===who&&e.at<=at));
// 部分话、未来的投递或转述者没说出的货名，均不可用后台索引寻货。
export function actionable(r:Word,who:string,at:number){
  if(!heardBy(r,who,at))return false;
  if(who===r.actor)return true;
  const e=arrival(r,who,at);
  return !!e&&!e.partial&&e.at<=at&&(!r.target||matchWords(e.said).includes(matchWords(r.target.name)));
}
export const heardHere=(s:Conversation,who:string)=>hearsay(s.ext,who).filter(r=>heardBy(r,who,instant(s)));
export const knownWords=(s:Conversation,who:string)=>heardHere(s,who).slice(-6).map(r=>speech(r,who,instant(s)));
export function originate(s:Conversation,input:Pick<Word,"actor"|"claim"|"city"|"place"|"open">&Partial<Pick<Word,"event"|"voice"|"target"|"at">>):Word {
  const actor=input.actor,claim=cleanWord(input.claim);
  if(!txt(actor)||!claim||!validVoice(claim)||!txt(input.city,80)||!txt(input.place,80))throw Error("这句话听不清楚。");
  const t=ledger(s);
  const existing=t.records.find(r=>r.actor===actor&&(input.event?r.event===input.event:!r.event&&matchWords(r.claim)===matchWords(claim)&&r.place===input.place&&r.city===input.city));
  if(existing)return existing;
  const r:Word={...input,actor,key:"w"+(++t.serial),voice:spokenName(input.voice||actor),claim,at:input.at??instant(s),edges:[]};
  if(t.records.length>=240){
    const drop=t.records.findIndex(row=>!t.jobs.some(j=>j.key===row.key)&&!heard(row,s.me));
    const i=drop<0?t.records.findIndex(row=>!t.jobs.some(j=>j.key===row.key)):drop;
    if(i<0)throw Error("手中事情太多，暂时腾不出空。");
    t.records.splice(i,1);
  }
  t.records.push(r);
  return r;
}
function pin(s:Conversation,r:Word) {
  const claim=speech(r,s.me,instant(s)), source=arrival(r,s.me,instant(s))?.voice??"自己说过";
  const book=readIntel(s.ext.worldIntel);
  const old=book.find(x=>x.thread===r.key);
  if(old){old.claim=claim;old.source=source;s.ext.worldIntel=book;return}
  s.ext.worldIntel=noteIntel(book,{claim,source,thread:r.key});
}
type Say={kind:Kind; said?:string; cost?:number; voice?:string; open?:boolean; partial?:boolean; at?:number};
export function tell(s:Conversation,r:Word,from:string,to:string,opts:Say) {
  const at=opts.at??instant(s);
  if(!heardBy(r,from,at)||!txt(to)||to===from)throw Error("这人不知情。");
  const words=speech(r,from,at);
  const said=cleanWord(opts.said||words);
  if(!said||!validVoice(said))throw Error("这句话听不清楚。");
  const partial=!!opts.partial||!!arrival(r,from,at)?.partial;
  if(r.actor===to||r.edges.some(e=>e.from===from&&e.to===to&&(!e.partial||partial)))return false;
  if(r.edges.length>=96)throw Error("这话传得太广，没人再出价了。");
  const voice=spokenName(opts.voice||(from===r.actor?r.voice:faceName(s,from)));
  const e:Passage={from,to,voice,said,at,kind:opts.kind,open:opts.open??canRetell(r,from,at),
    ...(opts.cost?{cost:opts.cost}:{}),...(partial?{partial:true}:{})};
  r.edges.push(e);
  if(to===s.me&&e.at<=instant(s))pin(s,r);
  return true;
}
/** 没证据的吹嘘只记说法。把听来的话再说给人听沿原来路走。 */
export function recordWords(s:Conversation,from:string,to:string,line:string,place:string,open=false,voice?:string,city=workshopCity(s.ext)){
  const text=cleanWord(line);
  if(!text||!validVoice(text)||from===to)return;
  const old=heardHere(s,from).slice().reverse().find(r=>{
    const quote=matchWords(speech(r,from,instant(s)));
    return quote.length>=4 && matchWords(text).includes(quote);
  });
  const r=old??originate(s,{actor:from,claim:text,city,place,open,voice:voice||faceName(s,from)});
  tell(s,r,from,to,{kind:"talk",open,voice,said:old?speech(r,from,instant(s)):text});
  if(from===s.me)pin(s,r);
  return r;
}
export function reveal(r:Word,who:string,listener:string,at=Infinity) {
  const got=r.edges.find(e=>e.to===listener&&e.from===who&&e.at<=at&&!e.partial);
  const previous=arrival(r,who,at);
  if(!got||!previous||previous.partial)return;
  got.via=previous.voice;
  return previous.voice;
}
