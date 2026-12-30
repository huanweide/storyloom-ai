import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { stateWriter } from "@/core/game/state-write";
import { mergeExtensions } from "@/core/game/session-extensions";
import { readWorld } from "@/core/game/commission-state";
import { BoardError, windowOf } from "@/core/game/commission-sources";
import { applyPact, bindPactCity, issueRevenge, pactView, prepare, requestSchema } from "@/core/game/pact-service";
import { draftFromText } from "@/core/game/pact-dialogue";

export const dynamic="force-dynamic";
export const maxDuration=120;
const answering=new Set<string>();
const json=NextResponse.json;
function fail(e:unknown){
  if(e instanceof BoardError)return json({ok:false,error:e.message},{status:409});
  console.error("[pacts]",e instanceof Error?e.name:"unknown");
  return json({ok:false,error:"约定暂未落账，请稍后重试。"},{status:500});
}
export async function GET(req:Request){
  try{
    const q=new URL(req.url).searchParams, id=q.get("sessionId")||"";
    const {w}=await readWorld(prisma,id);
    if(q.has("name"))bindPactCity(w,{name:q.get("name"),revision:q.get("revision")?Number(q.get("revision")):null});
    return json({ok:true,view:pactView(w)});
  }catch(e){return fail(e)}
}
export async function POST(req:Request){
  const parsed=requestSchema.safeParse(await req.json().catch(()=>null));
  if(!parsed.success)return json({ok:false,error:"请核对本次操作。"},{status:400});
  const b=parsed.data,id=b.sessionId;
  if(answering.has(id))return fail(new BoardError("正在等待另一方回复。"));
  answering.add(id);
  try{
    const before=await readWorld(prisma,id);
    if(!before.active)throw new BoardError("这份存档已结束。");
    bindPactCity(before.w,b.city,b);
    if(b.action==="interpret"){
      if(!b.text)throw new BoardError("先在主对话里写下要谈的事。");
      return json({ok:true,draft:await draftFromText(before.w,b.text),view:pactView(before.w)});
    }
    const prior=before.w.ext.pacts?.jobs.find(j=>j.requestIds?.includes(b.requestId));
    if(prior)return json({ok:true,id:prior.id,message:"此操作已记录。",view:pactView(before.w)});
    // 推演放在事务外，回信后再核对时辰、原约、人物、物品和位置，避免旧回信覆盖新版本。
    const plan=await prepare(before.w,b);
    const result=await stateWriter.exclusive("session:"+id,()=>stateWriter.exclusive("saga:"+before.sagaId,()=>prisma.$transaction(async tx=>{
      const {w,sagaId,raw,active}=await readWorld(tx,id);
      bindPactCity(w,b.city,b);
      const a=before.w;
      if(!active||sagaId!==before.sagaId||w.me!==a.me||w.stateId!==a.stateId||windowOf(w)!==windowOf(a)||
        JSON.stringify([w.ext.pacts,w.ext.pactNews,w.ext.places,w.items,w.sheets,w.ext.economy])!==
        JSON.stringify([a.ext.pacts,a.ext.pactNews,a.ext.places,a.items,a.sheets,a.ext.economy]))
        throw new BoardError("人物、地点或约定已有变化，原操作未生效。");
      if(JSON.stringify([w.relations,w.ext.partyMembers])!==JSON.stringify([a.relations,a.ext.partyMembers]))
        throw new BoardError("关系或同行队伍有变，请重新核对。");
      const j=plan.enemy?issueRevenge(w,plan):applyPact(w,b,plan);
      if(!j){
        const extensions=mergeExtensions(raw,{pactNews:w.ext.pactNews});
        await tx.gameSession.update({where:{id},data:{extensions:extensions as never}});
        return {ok:true,message:"此刻没有新榜。",view:pactView(w)};
      }
      if(!j.requestIds?.includes(b.requestId))j.requestIds=[...j.requestIds||[],b.requestId].slice(-48);
      const {economy,promises,factions,npcEvents,pacts,pactNews,places,townVisit}=w.ext;
      const extensions=mergeExtensions(raw,{commissions:w.book,economy,promises,factions,npcEvents,pacts,pactNews,places,townVisit,partyMembers:w.ext.partyMembers});
      if(!extensions.pacts?.jobs.some(x=>x.id===j.id))throw new BoardError("原约格式不全，未改动钱物。");
      await tx.gameSession.update({where:{id},data:{extensions:extensions as never}});
      await tx.gameState.update({where:{id:w.stateId},data:{items:w.items as never}});
      await tx.gameSaga.update({where:{id:sagaId},data:{characterSheets:w.sheets,relations:w.relations as never}});
      const unchanged=b.action==="tick"&&plan.step==="public"&&a.ext.pacts?.jobs.find(old=>old.id===j.id)?.log.length===j.log.length;
      return {ok:true,id:j.id,message:unchanged?"这回没有新的回帖。":j.log.at(-1)?.line||"已入册",view:pactView(w)};
    })));
    return json(result);
  }catch(e){return fail(e)}
  finally{answering.delete(id)}
}
