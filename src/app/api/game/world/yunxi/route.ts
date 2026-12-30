import {NextResponse} from "next/server";
import {prisma} from "@/lib/prisma";
import {parseExtensions,mergeExtensions} from "@/core/game/session-extensions";
import {stateWriter,StateWriteError} from "@/core/game/state-write";
import {canRehearse,roomWitness,sexOf} from "@/core/game/yunxi";
import {visitView} from "@/core/game/town-visit";
import {bedroomCommand} from "@/core/game/bedroom";
import type {GameItem} from "@/core/game/types";

export async function POST(req:Request){
 const body=await req.json().catch(()=>null);
 if(!body||![body.sagaId,body.sessionId,body.name,body.room,body.op].every(k=>typeof k==="string"&&k.trim()&&k.length<=160))
   return NextResponse.json({error:"寝房信息不全"},{status:400});
 const {sessionId,sagaId,name,room}=body;
 try{
  // 与换装共用锁顺序，读取和写入使用同一个数据库事务。
  const result=await stateWriter.exclusive("session:"+sessionId,()=>stateWriter.exclusive("saga:"+sagaId,()=>prisma.$transaction(async tx=>{
   const session=await tx.gameSession.findUnique({where:{id:sessionId},select:{
    sagaId:true,currentRound:true,extensions:true,saga:{select:{characterSheets:true,playAsName:true}},
    states:{orderBy:{round:"desc"},take:1,select:{id:true,items:true}},
   }});
   if(!session?.saga||session.sagaId!==sagaId)throw new StateWriteError("当前存档已更换",409);
   const state=session.states[0];
   if(!state)throw new StateWriteError("请先开始本轮",409);
   const player=(session.saga.playAsName||"主角").trim();
   const sheets=(session.saga.characterSheets??{}) as Record<string,Record<string,any>>;
   const ext=parseExtensions(session.extensions);
   const items:GameItem[]=Array.isArray(state.items)?state.items as unknown as GameItem[]:[];
   const view=visitView(ext,player,sheets,items);
   const scene=view.sleepScene;
   const present=scene?.actors.filter(a=>a.pose==="bed_sleep"&&a.sleepDepth!=="sedated"&&canRehearse({...sheets[a.name],age:a.age??sheets[a.name]?.age})).map(a=>a.name)??[];
   if(!scene?.active||scene.roomTitle!==room||!present.includes(name)||name===player||
    !canRehearse(sheets[player])||!canRehearse(sheets[name])||!sexOf(sheets[name]))throw new StateWriteError("请重新确认在场人物和床位",409);
   const witness=roomWitness(name,present,sheets)?.name;
   let changed;
   try{
    changed=bedroomCommand({player,name,room,round:session.currentRound,ext,sheets,items,witness},body);
   }catch(err){throw new StateWriteError(err instanceof Error?err.message:"物品已变化",409)}
   if(body.op!=="open"&&changed.ext.bedrooms!==ext.bedrooms){
    if(changed.result.names.length){
     await tx.gameState.update({where:{id:state.id},data:{items:changed.items as any}});
     await tx.gameSaga.update({where:{id:sagaId},data:{characterSheets:changed.sheets}});
    }
    const {bedrooms,npcEvents,workshops}=changed.ext;
    const extensions=mergeExtensions(session.extensions,{bedrooms,npcEvents,workshops});
    await tx.gameSession.update({where:{id:sessionId},data:{extensions:extensions as any}});
   }
   return changed.result;
  })));
  return NextResponse.json({ok:true,result});
 }catch(err){
  if(err instanceof StateWriteError)return NextResponse.json({error:err.message},{status:err.status});
  console.error("[寝房]",err instanceof Error?err.name:"write");
  return NextResponse.json({error:"写档失败，请重试"},{status:500});
 }
}
