import { instant, canRetell, faceName, heard, hearsay, originate, recordWords, speech, tell } from "./tidings-network";
import { canDisclose } from "./tidings-discretion";
import { rainPost } from "./workshop-presence";
import { inTown, sendOn } from "./tidings-moves";
import type { CraftContext } from "./workshop";

export function fieldKnowledge(c:CraftContext,id:string,hiddenPlaces:string[]=[]){
  return hearsay(c.ext,id).filter(r=>(r.actor===c.me ? canRetell(r,id,instant(c)) : canDisclose(c,id,r))&&!hiddenPlaces.some(p=>p&&speech(r,id).includes(p))).slice(-3).map(r=>speech(r,id));
}
type Meeting={id:string;name:string;role:string;city:string;place:string;heard:string;said:string;hiddenPlaces?:string[];itemQuestion?:boolean};
const ask=/来历|听到|消息|打听|风声|谁的|何处|哪里|货|听说|见闻|怎么来|从哪|听闻/;
const leak=/听说|听人|见到|据说|失踪|寻人|我有|手中|手里|拿着|传言|缺货|涨价|矿|有人|出价|出售|藏在|拿来|收徒|招人|路过/;
export function fieldHearing(c:CraftContext,m:Meeting){
  const available=hearsay(c.ext,m.id).filter(r=>canDisclose(c,m.id,r)&&!heard(r,c.me)&&!m.hiddenPlaces?.some(p=>p&&speech(r,m.id).includes(p)));
  // 单问所携物件，按当事人原话记述，不能附赠真实来历或另一条听闻。
  const tip=m.itemQuestion
    ? available.find(r=>{const words=speech(r,m.id);return words&&m.said.includes(words)})
    : available.find(r=>r.target&&m.heard.includes(r.target.name))??available.at(-1);
  const open=!/保密|别告诉|悄声|私下|别外传/.test(m.heard);
  const masked=/蒙面|覆面/.test(m.role);
  const voice=masked?"蒙面客":m.name;
  if(m.heard.length>=4&&(leak.test(m.heard)||/打听|托你|转告|捎话|放话|风声|消息|听闻|传闻|我见|亲眼|跟你说|我问|说起/.test(m.heard)))recordWords(c,c.me,m.id,m.heard,m.place,open,faceName(c,c.me),m.city);
  if(!m.hiddenPlaces?.some(p=>p&&m.said.includes(p))&&leak.test(m.said)&&m.said.length>=6&&!available.some(r=>m.said.includes(speech(r,m.id)))) {
    recordWords(c,m.id,c.me,m.said,m.place,open,voice,m.city);
  }
  if(ask.test(m.heard)&&tip){
    tell(c,tip,m.id,c.me,{kind:"talk",voice});
    return speech(tip,m.id);
  }
  return "";
}
/** 亲自搬运、持有或现场看见才可作证。没有旁观者就不写消息。 */
export function fieldWitness(c:CraftContext,m:Omit<Meeting,"heard"|"said">,item:{key:string;name:string},fact:string){
  const who=/蒙面|覆面/.test(m.role)?"蒙面客":m.name;
  const event="visit:"+item.key+":"+m.city+":"+m.place;
  if(hearsay(c.ext,m.id).some(r=>r.event===event&&r.actor===m.id))return;
  const r=originate(c,{actor:m.id,voice:who,event,claim:fact,place:m.place,city:m.city,open:true,
    target:{kind:"goods",id:item.key,name:item.name}});
  // 有意走商的见证人只给有来往的渠道送话，不连全城。
  if(!/船|商|镖|搬|脚夫|牙人|伙计|货|渡/.test(m.role))return;
  const contacts=Object.keys(c.sheets).filter(n=>n!==c.me&&n!==m.id&&inTown(c,n,m.city));
  const n=contacts.find(n=>c.sheets[n]?.rain?.visits>0&&/商|客|跑堂|伙计|脚夫/.test(c.sheets[n]?.role||""))??
    contacts.find(n=>rainPost(c,n,m.city)&&/^(?:听雨楼[ ·]*)?(账房|掮客)$/.test(c.sheets[n]?.role||"")&&faceName(c,n)===n);
  if(n)sendOn(c,r,m.id,n);
}
