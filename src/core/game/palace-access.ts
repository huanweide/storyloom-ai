import {normalizeSelection} from "./palace-selection";
import {palacePlan} from "./palace-check";
import {normalizeJustice} from "./justice";
import {hasHousehold,royalRoom} from "./royal-house";
import {inspectUniform,uniformMemory,type UniformKind} from "./palace-uniform";
import type {GameItem} from "./types";
type Row=Record<string,any>;
export const privateChoices=["kiss","stroke","spank","massage","oil","mirror","tattoo","stage"];
export function chosenActs(raw:unknown):string[]{
  if(!Array.isArray(raw)||raw.length>privateChoices.length||raw.some(c=>!privateChoices.includes(c)))return [];
  return new Set(raw).size===raw.length?raw:[];
}
export type Accord={name:string;room:string;terms:string;choices:string[];closed:boolean;acts:string[]};
export type Shift={accord:Accord|null;ended:string[];day:number;room:string;person:string;maid:string;phase:"ready"|"served"|"alone"|"done";practised:boolean;flirted:boolean;invited?:boolean;lookout:boolean};
export const guardRanks=["宫门亲卫","巡廊校尉","御前统领","禁军都督"];
export const guardPosts=[
 {id:"gate",room:"court",title:"盘验入宫文牒",detail:"两名来人共用一张牒，领头的说是奉旨。你怎么办？",rank:0},
 {id:"watch",room:"garden",title:"巡查内苑",detail:"夹道传来脚步，交班名册却少了一人。写下你的处置。",rank:0},
 {id:"escort",room:"throne",title:"护送密奏",detail:"封泥有一道细纹，递奏人坚持要面圣。你如何护送？",rank:1},
 {id:"muster",room:"garden",title:"调防宫门",detail:"东廊失火，西廊同时示警。如何调防？",rank:2}
];
const clean=(v:unknown)=>typeof v==="string"?v.trim().slice(0,40):"";
export function courtService(raw?:Row){
  const t=raw?.shift;
  const a=t?.accord;
  const accord=a&&t&&((a.name===t.maid&&a.room==="teaNook")||(a.name===t.person&&a.room===t.room))?
    {name:clean(a.name),room:clean(a.room),choices:chosenActs(a.choices),closed:a.closed===true,terms:typeof a.terms==="string"?a.terms.slice(0,120):"",acts:Array.isArray(a.acts)?a.acts.slice(0,16).map(clean):[]}:null;
  const shift:Shift|null=t&&Number.isSafeInteger(t.day)&&royalRoom(t.room)?.wing==="harem"&&["ready","served","alone","done"].includes(t.phase)?
    {accord,ended:Array.isArray(t.ended)?t.ended.slice(0,2).map(clean):[],day:t.day,room:t.room,person:clean(t.person),maid:clean(t.maid),phase:t.phase,practised:!!t.practised,flirted:!!t.flirted,invited:!!t.invited,lookout:!!t.lookout}:null;
  const role=raw?.role;
  return {role:role==="guard"||role==="pending"||role==="sworn"||role==="false"||role==="applicant"?role as "guard"|"pending"|"sworn"|"false"|"applicant":"" as const,
    due:Number(raw?.due)||0,rank:Math.min(3,Math.max(0,Math.floor(+raw?.rank||0))),lastDay:Number(raw?.lastDay)||0,
    reports:Array.isArray(raw?.reports)?raw.reports.slice(-8).map((x:unknown)=>String(x).slice(0,250)) as string[]:[] as string[],
    history:Array.isArray(raw?.history)?raw.history.slice(-12).map((x:Row)=>({name:clean(x?.name),line:String(x?.line||"").slice(0,480)})) as {name:string;line:string}[]:[] as {name:string;line:string}[],
    shift,merit:Math.min(999,Math.max(0,Math.trunc(Number(raw?.merit)||0))),heat:Math.min(6,Math.max(0,Math.trunc(Number(raw?.heat)||0))),
    secret:clean(raw?.secret),last:typeof raw?.last==="string"?raw.last.slice(0,220):"",
    previous:raw?.previous?uniformMemory(raw.previous):null,
    selection:normalizeSelection(raw?.selection)};
}
export function warrantKey(raw:unknown){
  const law=normalizeJustice(raw);
  const charges=law.cases.filter(c=>(c.status==="wanted"||c.status==="escaped")&&c.identityConfirmed!==false);
  if(charges.length)return charges.map(c=>c.id+"/"+c.status).sort().join("|");
  // 兼容旧档中只有通缉等级的记录。匿名悬赏不记到本人头上。
  return !law.cases.length&&["wanted","hunted","dead_or_alive"].includes(law.wanted)?law.wanted:"";
}
type Grant={allowed:string[];grants:string[];covert:string[];warrant:string;accompanied:string;vouched:boolean;service:ReturnType<typeof courtService>};
export function courtAccess(p:Grant,ext:Row,me:string,sheets:Row,items:readonly unknown[]){
  const hero=sheets[me]||{};
  const warrant=warrantKey(ext.justice);
  if(p.warrant!==warrant){
    p.warrant=warrant;p.grants=[];p.covert=[];p.accompanied="";p.vouched=false;
  }
  const sets={
    eunuch:inspectUniform("eunuch",me,hero,items as GameItem[]),
    guard:inspectUniform("guard",me,hero,items as GameItem[]),
  };
  const uniform:UniformKind|""=sets.eunuch.active?"eunuch":sets.guard.active?"guard":"";
  const career=p.service.role;
  const onRoll=career==="pending"||career==="guard"||career==="sworn"||career==="false";
  const employed=onRoll&&!warrant;
  const servant=!warrant&&(uniform==="eunuch"||employed&&career!=="guard");
  const inner=!warrant&&(!!uniform||servant);
  // 底册只记亲自取得的签。每日重算和同日换装都不能把衣服得来的权限抄进底册。
  const base=!warrant||inner?["court","archive","training"]:[];
  if(inner)base.push("garden");
  if(!warrant&&uniform==="guard")base.push("throne");
  if(servant&&hasHousehold(sheets))base.push("harem");
  const shift=p.service.shift;
  if(!servant&&shift&&shift.phase!=="done"){
    if(shift.phase!=="ready")p.grants=p.grants.filter(r=>r!==shift.room);
    shift.phase="done";shift.accord=null;
  }
  if(!base.length){p.grants=[];p.covert=[];p.accompanied=""}
  if(shift?.accord?.room==="teaNook"&&servant)base.push("teaNook");
  p.grants=p.grants.filter(r=>r!=="teaNook");
  p.allowed=[...new Set([...base,...p.grants])];
  p.covert=p.covert.filter(room=>p.grants.includes(room));
  const title=warrant?"通缉在案":career==="guard"?guardRanks[p.service.rank]:uniform==="guard"?"金吾亲卫":servant?employed?"在籍内侍":"内侍装束":warrant?p.allowed.includes("court")?"临时通行":"通缉在案":"外朝通行";
  return {uniform,sets,onRoll,wanted:!!warrant,inner,employed,servant,title};
}
export function claimedUniform(plan:string):UniformKind|""{
  const match=/(?:扮|装[作成]|乔装|伪装|假冒|冒[充用作]|易容|换[穿上]|穿[上着]?|身着|披[上着])[^，。！；？]*?(太监|内侍|宦官|亲卫|金吾卫|御前侍卫|禁军)/u.exec(palacePlan(plan));
  return match?/太监|内侍|宦官/.test(match[1])?"eunuch":"guard":"";
}

