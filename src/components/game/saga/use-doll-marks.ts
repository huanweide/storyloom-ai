import {useEffect,useMemo} from "react";
import type {MarkPoint} from "@/core/game/attire";

export type Impact={spot:string;count:number;point?:MarkPoint};
const regions:Record<string,string>={
  pelvic:"外阴",rear:"肛周",chestL:"左胸",chestR:"右胸",chest:"胸",belly:"腹",armL:"左臂",armR:"右臂",calfL:"左小腿",calfR:"右小腿",
  buttL:"左臀",buttR:"右臀",butt:"臀",back:"背",thighL:"左腿",thighR:"右腿",
  head:"头面",handL:"左手",handR:"右手",footL:"左足",footR:"右足",neck:"颈部"
};
export function impactMark(tool:"hand"|"whip",hit?:Impact){
  const kind=tool==="whip"?"鞭痕":"掌印",part=regions[hit?.spot||"butt"]||"臀";
  return {label:kind+"·"+part,kind,part,...(hit?.point?{point:hit.point}:{})};
}

// 队列属于会话和角色，切换目标后旧队列仍只写回原目标。
export function useDollMarks(sessionId:string,target:string,onError:(message:string)=>void,dungeon=false,confirmedAdults=false){
  const queue=useMemo(()=>{
    const list:ReturnType<typeof impactMark>[]=[];
    let timer:ReturnType<typeof setTimeout>|undefined,active:Promise<void>|undefined;
    const flush=()=>{
      clearTimeout(timer);
      if(active || !target || !list.length) return active;
      active=(async()=>{
        while(list.length){
          const marks=list.splice(0,12);
          try{
            const response=await fetch(dungeon?"/api/game/world/dungeon":"/api/game/world/attire",{method:"POST",keepalive:true,
              headers:{"Content-Type":"application/json"},
              body:JSON.stringify({sessionId,with:target,action: "mark",marks,confirmedAdults})});
            if(!response.ok||!(await response.json()).ok)throw Error();
          }catch{onError("伤痕未能写入人物卡，请检查连接。");}
        }
      })().finally(()=>{active=undefined});
      return active;
    };
    return {flush,push:(mark:ReturnType<typeof impactMark>)=>{
      list.push(mark);
      if(list.length>=12)void flush();
      else if(list.length===1)timer=setTimeout(flush,320);
    }};
  },[sessionId,target,onError,dungeon,confirmedAdults]);
  useEffect(()=>()=>{void queue.flush()},[queue]);
  return Object.assign(queue.push,{flush:queue.flush});
}
