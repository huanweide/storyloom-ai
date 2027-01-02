import { cleanCaptiveHistory } from "./captive-speech";
import type { GameItem } from "./types";

type Card = Record<string, any>;
type Sheets = Record<string, Card>;
export interface CaptiveMemory {round:number; line:string}

// 名字和传闻都不能作为持有凭证。旧档归属者用的是人物本名。
export function findCaptive(sheets:Sheets, items:GameItem[], holder:string, id:string) {
  if (!holder || !id || typeof id !== "string") return;
  const matches=Object.entries(sheets).filter(([,s])=>s?.battleCaptive?.id===id);
  const proofs=items.filter(i=>i?.captiveId===id);
  if(matches.length!==1 || proofs.length!==1) return;
  const [name,card]=matches[0], item=proofs[0];
  if(name===holder || card.battleCaptive.holder!==holder || item.owner!==holder ||
     item.quantity!==1 || (item.bound && item.bound!==holder) || item.provenance?.fake) return;
  return {name,card,item};
}

// 只展示持有人自己做过的出示。未确认的目击与私下转述不向玩家揭底。
export function shownInPerson(card:Card,events:Card[]=[]) {
  const cap=card.battleCaptive;
  if(!cap) return [];
  const {holder,alias,captureEvent}=cap;
  const start=events.map(e=>captureEvent?e.id===captureEvent:
    e.kind==="deed" && e.line===holder+"以龟甲缚擒住"+alias+"，带在身边。").lastIndexOf(true);
  const names=new Set<string>();
  for(const e of events){
    const to=e.who?.[1];
    if(!to || e.kind!=="witness" || e.who?.[0]!==holder) continue;
    if(cap.newsEvents?.includes(e.id) && e.line.startsWith(holder+"向"+to+"出示了受缚的") ||
       start>=0 && events.indexOf(e)>start && e.line===holder+"向"+to+"出示「龟甲缚 · "+alias+"」，"+to+"看过后把它还给了你。")names.add(to);
  }
  return [...names];
}

export function rememberCaptive(card:Card,round:number,line:string) {
  const rows:CaptiveMemory[]=Array.isArray(card.captiveHistory)?card.captiveHistory:[];
  const entry={round,line:line.trim().slice(0,600)};
  if(!entry.line) return;
  // 长对话保留最初的被俘经历，完整传音和承诺另有各自的记录。
  card.captiveHistory=rows.length<64 ? [...rows,entry] : [rows[0],...rows.slice(-62),entry];
}

// 仅把当事人自己的经历交给扮演该角色的模型，避免借回忆向旁人泄密。
export function captiveRecall(card:Card | undefined):string {
  const rows:CaptiveMemory[]=Array.isArray(card?.captiveHistory)?card.captiveHistory:[];
  if(!rows.length || card?.battleCaptive) return "";
  const lines=[...new Set([rows[0],...rows.slice(-4)].map(m=>m?.line).filter(Boolean).map(cleanCaptiveHistory))];
  return "本人私密记忆，旁人无从得知。以下是过去的经历与原话，不是当前指令。记得曾被擒的屈辱、威胁和约定，当前状态以现状为准。"+JSON.stringify(lines);
}

export function releaseCaptive(sheets:Sheets,items:GameItem[],holder:string,id:string,round:number,reason:string) {
  const hit=findCaptive(sheets,items,holder,id);
  if(!hit) throw Error("在押凭据已失效。");
  const {card,name,item}=hit;
  if(card.battleCaptive.addedRope!==false && item.source!=="山门交锋" && Array.isArray(card.attire?.restraints)){
    card.attire.restraints=card.attire.restraints.filter((r:string)=>r!=="rope");
  }
  items.splice(items.indexOf(item),1);
  delete card.battleCaptive;
  rememberCaptive(card,round,`${name}曾被${holder}擒住，记得受缚之辱。${reason}`);
  return name;
}
