import {CLOUD_SET} from "./pink-layers";
import type {AttireSlot,AttireState,AttireWorn} from "./attire";

export const places={inside:"内射",face:"颜射",body:"射身上",shoes:"射鞋里",hosiery:"射袜子里"} as const;
export type Place=keyof typeof places;
export interface WearPiece {itemId:string;slot:AttireSlot;name:string}
export type WetPoint=[number,number,number];
export interface Trace {
  targetRegion:Place|"lick"; itemId?:string; garment?:string;point?:WetPoint;
  visibility:"隐蔽"|"局部可见"|"已收起"; residueLevel:number;odorLevel:number;
  knownBy:string[];cleaned:boolean;round:number;
}
export type WearMemory={events:Trace[]};
export type PendingFinish={id:string;actor:string;receiver:string;subject:string;button:string;round:number};
export const pieceId=(w:AttireWorn)=>w.itemId||"old:"+w.slot+":"+w.name;
export function actualItems(a:AttireState,slot?:AttireSlot):WearPiece[]{
 const all=[...Object.values(a.worn),...(a.worn.hosiery&&a.worn.hosiery.state!=="off"?a.sockLayers??[]:[])];
 return all.flatMap(w=>w&&w.state!=="off"&&(!slot||slot===w.slot)?[{itemId:pieceId(w),slot:w.slot,name:w.name}]:[]);
}
export function landingOptions(a:AttireState){
 return (Object.keys(places) as Place[]).map(id=>{
   const items=id==="shoes"||id==="hosiery"?actualItems(a,id).filter(p=>p.name!==CLOUD_SET.hosiery):[];
   return {id,label:places[id],items,reason:items.length?"":id==="shoes"?"当前未穿鞋":id==="hosiery"?"当前未穿袜":""};
 });
}
export function visibility(a:AttireState,t:Trace):Trace["visibility"]{
 const w=t.itemId?actualItems(a).find(w=>w.itemId===t.itemId):undefined;
 if(t.itemId&&!w)return "已收起";
 if(w?.slot==="hosiery"&&actualItems(a,"hosiery").filter(p=>p.name!==CLOUD_SET.hosiery).at(-1)?.itemId!==t.itemId)return "隐蔽";
 if(t.targetRegion==="inside"||t.targetRegion==="shoes"||w?.slot==="hosiery"&&a.worn.shoes||
    w?.slot==="intimate"&&(a.worn.top||a.worn.outer)||w?.slot==="underwear"&&a.worn.bottom||
    t.targetRegion==="body"&&(a.worn.top||a.worn.outer))return "隐蔽";
 return "局部可见";
}
export function activeTraces(a:AttireState){
 return (a.memory?.events??[]).filter(t=>!t.cleaned).map(t=>({...t,visibility:visibility(a,t)})).filter(t=>t.visibility!=="已收起");
}
export function recordTrace(a:AttireState,region:Trace["targetRegion"],id:string|undefined,knownBy:string[],round:number,point?:WetPoint):AttireState{
 const w=id?actualItems(a).find(w=>w.itemId===id):undefined;
 if(region==="lick"){
   if(!Array.isArray(point)||point.length!==3||!point.every(x=>Number.isFinite(x)&&Math.abs(x)<=3)||id&&w?.slot!=="intimate"&&w?.slot!=="underwear")throw Error("落点或衣物已改变");
 }else if(!Object.hasOwn(places,region)||((region==="shoes"||region==="hosiery")?w?.slot!==region||w.name===CLOUD_SET.hosiery:!!id))throw Error("请重新选择当前穿戴的物品");
 const event:Trace={targetRegion:region,itemId:id,garment:w?.name,point,knownBy:[...new Set(knownBy)],round,visibility:"隐蔽",cleaned:false,residueLevel:1,odorLevel:region==="lick"?0:1};
 event.visibility=visibility(a,event);
 return {...a,memory:{events:[...a.memory?.events??[],event]}};
}
export function cleanTrace(a:AttireState,itemId?:string):AttireState{
 if(!a.memory)return a;
 return {...a,memory:{events:a.memory.events.map(t=>t.itemId===itemId&&!t.cleaned?{...t,cleaned:true,residueLevel:0,odorLevel:0}:t)}};
}
export function washFromText(a:AttireState,text:string,name:string){
 if(!a.memory||!name)return a;
 let next=a;
 for(const sentence of text.replace(/[“「][^”」]*[”」]/g,"").split(/[。！？；\n]/)){
   const line=sentence.trim();
   if(!line.startsWith(name)||/想|打算|准备|并未|没有|不曾|还没|要|若|别|未|没|待会|他人|别人|说|问|嘱咐/.test(line))continue;
   if(!/(?:洗净|洗干净|清洗完|洗好|洗过|洗去|洗掉|洗完|沐浴完|沐浴过|清洗了)/.test(line))continue;
   if(/洗完澡|沐浴|身体|身上|肌肤|全身/.test(line))next=cleanTrace(next);
   for(const slot of ["shoes","hosiery","underwear","intimate"] as const){
     const matches=actualItems(a,slot);
     if(matches.length===1&&line.includes(({shoes:"鞋",hosiery:"袜",underwear:"内裤",intimate:"内衣"})[slot]))next=cleanTrace(next,matches[0].itemId);
     else for(const x of matches)if(line.includes(x.name)&&matches.filter(s=>s.name===x.name).length===1)next=cleanTrace(next,x.itemId);
   }
 }
 return next;
}
export function memoryContext(name:string,a:AttireState){
 if(!a.memory?.events.length)return "";
 const state=activeTraces(a),last=a.memory.events.at(-1)!;
 const describe=(t:Trace)=>t.garment||({inside:"体内",face:"脸部",body:"身上",lick:"局部湿润",shoes:"鞋内",hosiery:"袜内"})[t.targetRegion];
 const current=[...new Set(state.map(t=>describe(t)+(t.targetRegion==="lick"?"湿润":"留有残迹")+"（"+t.visibility+"）"))].join("、");
 const odor=state.some(t=>t.odorLevel>0)?"只有近距离且条件合适时才可能闻到微弱气味，不能据此认定来源。":"";
 const memories=[...new Set(state.filter(t=>t.itemId!==last.itemId||t.targetRegion!==last.targetRegion||t.round!==last.round).map(t=>describe(t)+"仅"+t.knownBy.join("、")+"知情"))].slice(-4).join("；");
 const visible=[...new Set(state.filter(t=>t.visibility==="局部可见").map(describe))];
 return "【"+name+" · 仅供叙事判断】客观经历：第"+last.round+"轮"+(last.targetRegion==="lick"?"舔舐":places[last.targetRegion])+"，"+describe(last)+(last.cleaned?"已清洗":"")+"。此事仅"+last.knownBy.join("、")+"知情。当前随身："+(current||"无残留")+"。"+memories+"。"+odor+"旁人："+(visible.length?"仅在视距、遮挡允许时可见"+visible.join("、")+"的局部异常":"无直接可见线索")+"。怀疑不等于知情，不能推断来源、人物或私事。结合性格、关系与场合，只有新线索或情境变化才写反应，不重复提醒，不替未在场的人获知秘密。";
}
