import { instant, faceName, canRetell, cleanWord, hearsay, recordWords, speech, tell } from "./tidings-network";
import type { RainState } from "./rain-house";
import { canDisclose } from "./tidings-discretion";
import { workshopCity } from "./workshop-site";
import { streetAlive } from "./town-residents";

/** 桌边只谈这一桌有人肯讲的事。取投影不记忆，听见才入簿。 */
export function tableTalk(s:RainState,names:string[],pinnedKey?:string) {
  for(const speaker of names){
    if(!Object.hasOwn(s.sheets,speaker)||!streetAlive(s.sheets[speaker])||speaker===s.me)continue;
    const list=hearsay(s.ext,speaker).filter(r=>canDisclose(s,speaker,r,"public")&&(!pinnedKey||r.key===pinnedKey));
    const last=list.at(-1);
    if(!last)continue;
    const all=speech(last,speaker);
    const head=all.match(/^.{2,}?[。！？；，](?=.)/)?.[0];
    const first=head||("我听到一桩"+(last.city===workshopCity(s.ext)?"本地":"外地")+"的事。");
    return {first,second:head?all.slice(head.length):all,key:last.key,speaker};
  }
}
export function recordTableTalk(s:RainState,names:string[],key:string,how:"listen"|"overhear"|"join"|"reply",said?:string){
  if(key){
    const t=tableTalk(s,names,key),r=s.ext.tidings?.records.find((x:{key:string})=>x.key===key);
    if(!t||!r) throw Error("刚才说话的人已经离席了。");
    const partial=how==="overhear"||how==="join";
    const label=faceName(s,t.speaker)!==t.speaker?"蒙面客":s.sheets[t.speaker]?.metAt || s.sheets[t.speaker]?.relationState?.history?.length ? t.speaker : "花厅客人";
    tell(s,r,t.speaker,s.me,{kind:"listen",voice:label,partial,said:partial?t.first:speech(r,t.speaker)});
  }
  const text=cleanWord(said||"");
  if(text.length>=6)for(const n of names){
    if(n!==s.me&&s.sheets[n]&&streetAlive(s.sheets[n]))recordWords(s,s.me,n,text,"青楼花厅",true);
  }
}
