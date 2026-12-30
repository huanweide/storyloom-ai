import {hiddenNames} from "./battle-exchange";
import {parseExtensions} from "./session-extensions";

export const observerSessions={orderBy:{updatedAt:"desc" as const},take:1,select:{extensions:true}};
export function lockedFor(sagaId:string,saga:{
  playAsName?:string|null;characterSheets:unknown;sessions?:{extensions:unknown}[];
}){
  return hiddenNames(sagaId,saga.playAsName||"主角",(saga.characterSheets||{}) as Record<string,any>,
    parseExtensions(saga.sessions?.[0]?.extensions));
}

// 只处理将要返回的投影，连同其他卡片的关系键、经历和备注中的姓名一起遮蔽。
export function observedJson(value:unknown,locked:Set<string>){
  if(!locked.size)return value;
  return JSON.parse(JSON.stringify(value,(key,x)=>{
    if(locked.has(key))return undefined;
    if(typeof x==="string"){
      for(const n of locked)if(n)x=x.replaceAll(n,"蒙面客");
    }
    return x;
  }));
}
