import { bodyState } from "./body-state";
import type { NpcEvent } from "./world-memory";
import type { RemoteThread } from "./world-inbox";
import type { ContactLink } from "./world-contacts";
import type { NpcDramaLine } from "./world-npc-drama";

type Cast = Record<string,Record<string,any>>;
export interface Dispatch {
  eventId:string; fact:string; from:string; to:string; cause:string;
}
type Situation = {
  player:string; here:string; present:string[]; sheets:Cast; round:number;
  events:NpcEvent[]; threads:RemoteThread[]; links?:ContactLink[];
  location?:(name:string)=>string;
};

const danger = /遇袭|伏击|受伤|重伤|中箭|失踪|遇害|被抓|被擒|劫走|被劫|绑走|下狱|围困|围攻|起火|失火|决堤|中毒|危在旦夕|追杀|告急|被困|刺杀|破城|叛变|背叛|毁约|失约|战死|身亡|丧命|处决|通缉|失守|遇险|被杀|遭袭|救命|性命垂危/;
const serious = new Set(["severe_wound","betray","promise_broken"]);
const closeTies=new Set(["kin","spouse","lover","sworn","master","disciple","ally","friend"]);
const unknown=/^(?:未详|未知|不详|别处|此处|不明|远方|暂无|无)$/;
const key=(id:string,a:string,b:string)=>JSON.stringify([id,a,b]);

// 候选来自实际发生的事。发信人只能说自己知道的，收件人需与此事有关。
export function dispatches(s:Situation): Dispatch[] {
  const facts=s.events.filter(e=>e.weight==="notable" && e.round>=s.round-1 && e.round<=s.round &&
    e.id && e.line && (serious.has(e.kind) || (["witness","fight","help","panel","autonomy","reaction"].includes(e.kind) && danger.test(e.line))) &&
    !/^(?:听说|据说)|(?:如果|打算|想要|试图|准备|险些|并未|没有|未曾|假如|可能|传闻)/.test(e.line));
  if(!facts.length) return [];
  const local=new Set([...s.present,s.player]);
  const live=(n:string)=>n===s.player || (Object.hasOwn(s.sheets,n) && !!s.sheets[n] && !s.sheets[n].dead && s.sheets[n].alive!==false);
  const places=new Map<string,string>();
  function place(n:string) {
    if(places.has(n)) return places.get(n)!;
    const c=s.sheets[n];
    const p=String(local.has(n)?s.here:(c?.status?.location||c?.location||c?.place||s.location?.(n)||"")).trim();
    places.set(n,unknown.test(p)?"":p);
    return places.get(n)!;
  }
  const sent=new Set<string>();
  for(const t of s.threads) for(const m of t.messages||[]) if(m.eventId)
    for(const to of t.members) if(to!==m.from) sent.add(key(m.eventId,m.from,to));
  const family=new Map<string,Set<string>>();
  const add=(n:string,k:string)=>{if(!family.has(n))family.set(n,new Set());family.get(n)!.add(k)};
  for(const l of s.links||[]) if(l.status==="accepted" && closeTies.has(l.bond||"")) {
    add(l.a,l.b);add(l.b,l.a);
  }
  const out:Dispatch[]=[];
  for(const e of facts){
    const aware=new Set(e.knownBy);
    const affected=new Set(e.who);
    if(e.target && live(e.target)) affected.add(e.target);
    const recipients=new Set(affected);
    if(danger.test(e.line)||e.kind==="severe_wound") for(const n of affected) {
      for(const other of family.get(n)||[]) recipients.add(other);
    }
    // 同一件事优先由当事人通知，每个不知情的收件人只列一次。
    const speakers=[...aware].filter(n=>n!==s.player && live(n)).sort((a,b)=>Number(affected.has(b))-Number(affected.has(a)));
    for(const to of recipients) {
      if(!live(to)||aware.has(to)||!place(to)) continue;
      if(speakers.some(n=>sent.has(key(e.id,n,to))))continue;
      const from=speakers.find(n=>{
        const state=bodyState(s.sheets[n]);
        return !state.unconscious && state.speech==="clear" && place(n) && place(n)!==place(to) && !(local.has(n)&&local.has(to));
      });
      if(!from)continue;
      out.push({eventId:e.id,from,to,fact:e.line,cause:affected.has(to)?"此事牵涉对方":"其亲友遇险"});
    }
  }
  return out;
}

export function dispatchPrompt(jobs:Dispatch[], sheets:Cast, memories:Map<string,string[]>) {
  return {
    system:"写角色真正会传出去的原话。只从给出的事件里挑非说不可的消息，没人需要听就回 []。每条只能用该发信人已知的事实。说清谁、在哪儿、出了什么事，必要时才开口求助。保留事里原有的地名、人名或伤情。不编新地点、不添结局。按两人关系说话，别报幕，别写动作、括号、寒暄、套话、数值或点评。返回 JSON 数组，每项只有 eventId、from、to、text，前三项照抄。",
    user:JSON.stringify(jobs.map(job=>({...job,性情:sheets[job.from]?.personality||sheets[job.from]?.role,
      前情:memories.get(JSON.stringify([job.from,job.to]))||[]}))),
  };
}

export function acceptDispatches(lines:NpcDramaLine[], jobs:Dispatch[]):NpcDramaLine[]{
  const allowed=new Map(jobs.map(j=>[key(j.eventId,j.from,j.to),j]));
  const accepted:NpcDramaLine[]=[];
  const used=new Set<string>();
  for(const {from,to,text,eventId} of lines){
    if(!eventId || /(?:没有|并未|没事|安然无恙|虚惊一场|误传|别当真)/.test(text))continue;
    const job=allowed.get(key(eventId,from,to));
    const receipt=JSON.stringify([eventId,to]);
    if(!job||used.has(receipt)||/有事相告|有要事|速来一叙|重要消息|请注意|综上|首先|任务目标|综述|好感度|作为.{0,4}助手|【|[*][*]|[（(]/.test(text))continue;
    // 人名、称呼和语气词不能独立充当事件依据。至少复述两处有实意的连续字词。
    const clean=(line:string)=>line.replaceAll(from," ").replaceAll(to," ").replace(/[，。！？、：；「」“”\s]/gu," ");
    const fact=clean(job.fact),spoken=clean(text);
    const matches=new Set<string>();
    for(let i=0;i<spoken.length-1;i++){
      const word=spoken.slice(i,i+2);
      if(!word.includes(" ") && fact.includes(word) && !/^(一个|事情|这件|那件|知道|现在|已经|刚才|发生)$/.test(word))matches.add(word);
    }
    const core=/(?:中箭|中了箭|箭伤)/.test(job.fact)?/箭|伤/.test(text):
      /起火|失火/.test(job.fact)?/火|烧/.test(text):
      /失踪|被劫|被抓/.test(job.fact)?/失踪|人不见|找不到|丢了|劫|抓|绑|带走/.test(text):true;
    if(!core || matches.size<2 || (danger.test(job.fact) && !danger.test(text) && !/箭|伤|血|救|死|毒|劫|火|困|抓|叛|约|兵|袭|逃|杀/.test(text)))continue;
    used.add(receipt);
    accepted.push({from,to,text,eventId});
  }
  return accepted;
}
