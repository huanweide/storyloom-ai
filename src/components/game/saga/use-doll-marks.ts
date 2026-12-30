import {useEffect,useLayoutEffect,useMemo,useRef} from "react";
import {isDisciplineSpot} from "@/core/game/dungeon-discipline";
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
export function useDollMarks(sessionId:string,target:string,onError:(message:string)=>void,dungeon=false,confirmedAdults=true){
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

type ManualResult={
  revision:number;
  reply:string;
  deltas?:string[];
  discipline:{actions:string[]};
};
type ManualOptions={
  sessionId:string;
  name:string;
  revision:number;
  confirmedAdults:boolean;
  onResult:(result:ManualResult)=>void;
  onError:(name:string)=>void;
  refresh:()=>Promise<void>;
};

type View={current:ManualOptions};
type Batch={
  owner:View;
  name:string;
  confirmedAdults:boolean;
  impacts:Pick<Impact,"spot"|"point">[];
};

// 一个存档共享一条提交队列。切人、卸载只解绑展示，已落下的点击仍归原人。
function createSessionQueue(sessionId:string){
  const views=new Set<{current:View}>();
  const visible=(owner:View)=>[...views].some(view=>view.current===owner);
  const revisions=new Map<string,number>();
  const pending:Batch[]=[];
  const echoes=new Map<View,ManualResult>();
  let active:Promise<boolean>|undefined;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let dirty=false;
  const version=(name:string,observed:number)=>Math.max(observed,revisions.get(name)??-1);
  function collect(batch:Batch,result:ManualResult){
    revisions.set(batch.name,result.revision);
    dirty=true;
    if(!visible(batch.owner))return;
    const last=echoes.get(batch.owner);
    if(!last){echoes.set(batch.owner,result);return}
    const lines=[...last.reply.split("\n"),...result.reply.split("\n")];
    echoes.set(batch.owner,{revision:result.revision,
      reply:lines.filter((line,i)=>line!==lines[i-1]).join("\n"),
      discipline:{actions:[...last.discipline.actions,...result.discipline.actions]}});
  }
  async function refresh(){
    dirty=false;
    await Promise.all([...views].map(view=>view.current.current.refresh()));
  }
  async function drain(){
    let ok=true;
    while(true){
      // 首击立即提交，稍后的同人落点在短间隔内合并，上限 12 次。
      while(pending.length){
        const batch=pending.shift()!;
        const {name,confirmedAdults,impacts}=batch;
        const revision=revisions.get(name)!;
        try{
          const response=await fetch("/api/game/world/dungeon",{
            method:"POST",headers:{"Content-Type":"application/json"},keepalive:true,
            body:JSON.stringify({sessionId,name,act:"discipline",impacts,confirmedAdults,
              requestId:crypto.randomUUID(),revision}),
          });
          const data=await response.json();
          if(!response.ok||!data?.ok||!Number.isSafeInteger(data.revision)||data.revision<=revision
            ||typeof data.reply!=="string"||data.discipline?.actions?.length!==impacts.length)throw Error();
          collect(batch,data);
        }catch{
          // 断线可能发生在服务端提交之后，不重放已发送的请求。重读后再处理其他角色。
          ok=false;
          echoes.delete(batch.owner);
          for(let i=pending.length-1;i>=0;i--)if(pending[i].name===name)pending.splice(i,1);
          revisions.delete(name);
          await refresh();
          for(const view of views)view.current.current.onError(name);
        }
      }
      if(dirty)await refresh();
      if(pending.length)continue;
      if(!timer){
        for(const [owner,result] of echoes)if(visible(owner))owner.current.onResult(result);
        echoes.clear();
      }
      break;
    }
    return ok;
  }
  function release(){
    if(!views.size&&!active&&!timer&&!pending.length)sessions.delete(sessionId);
  }
  function run(){
    if(!active&&(pending.length||dirty||echoes.size)){
      active=drain().finally(()=>{
        active=undefined;
        if(!timer&&(pending.length||dirty||echoes.size))void run();
        release();
      });
    }
    return active;
  }
  function flush(){
    clearTimeout(timer);timer=undefined;
    return run();
  }
  return {
    subscribe(view:{current:View}){
      views.add(view);
      return ()=>{
        views.delete(view);
        echoes.delete(view.current);
        void flush();
        release();
      };
    },
    push(owner:View,{spot,point}:Impact){
      const {name,confirmedAdults,revision}=owner.current;
      if(!name||!visible(owner)||!isDisciplineSpot(spot))return false;
      revisions.set(name,version(name,revision));
      let batch=pending.at(-1);
      if(!batch||batch.owner!==owner||batch.impacts.length>=12){
        batch={owner,name,confirmedAdults,impacts:[]};
        pending.push(batch);
      }
      batch.impacts.push({spot,point});
      const first=!timer;
      clearTimeout(timer);
      timer=setTimeout(flush,260);
      if(first||batch.impacts.length>=12)void run();
      return true;
    },
    version,flush,
  };
}
const sessions=new Map<string,ReturnType<typeof createSessionQueue>>();

export function useManualDiscipline(options:ManualOptions){
  const {sessionId,name,confirmedAdults}=options;
  const owner=useMemo(()=>({current:options}),[sessionId,name,confirmedAdults]);
  const view=useRef(owner);
  useLayoutEffect(()=>{
    owner.current=options;
    if(view.current!==owner){
      view.current=owner;
      void sessions.get(sessionId)?.flush();
    }
  });
  useLayoutEffect(()=>{
    let queue=sessions.get(sessionId);
    if(!queue){
      queue=createSessionQueue(sessionId);
      sessions.set(sessionId,queue);
    }
    return queue.subscribe(view);
  },[sessionId]);
  return {
    push:(hit:Impact)=>sessions.get(sessionId)?.push(owner,hit)??false,
    flush:()=>sessions.get(sessionId)?.flush(),
    version:()=>sessions.get(sessionId)?.version(name,owner.current.revision)??owner.current.revision,
  };
}

export function disciplineImpact(spot:string){
  if(!isDisciplineSpot(spot))return null;
  return spot==="head"?"hit":"spank";
}

// 共享两套骨架的原有头转、脊柱前倾通道。不到一秒收回原姿。
export function disciplineRecoil(kind:string,age:number){
  if(age<0||age>=.8||kind!=="hit"&&kind!=="spank")return {yaw:0,lean:0};
  const envelope=(1-Math.exp(-age*36))*Math.exp(-age*6);
  return kind==="hit"?{yaw:25*envelope,lean:3*envelope}:{yaw:0,lean:12*envelope};
}
