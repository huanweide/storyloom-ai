import {inspectDue} from "@/core/game/palace-inspection";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { stateWriter } from "@/core/game/state-write";
import { parseExtensions, mergeExtensions } from "@/core/game/session-extensions";
import { normalizeEconomy } from "@/core/game/economy";
import { syncWalletToCurrencyItem } from "@/core/game/unified-inventory";
import { appendEvent } from "@/core/game/world-memory";
import { visitTime, visitView, advanceStreet } from "@/core/game/town-visit";
import { confined } from "@/core/game/justice-prison";
import { advanceWorkshops } from "@/core/game/workshop-story";
import { transact, workshopView, type CraftContext } from "@/core/game/workshop";
import { clockIndex, normalizeClock } from "@/core/game/world-clock";
import type { GameItem } from "@/core/game/types";

export const dynamic = "force-dynamic";
const select = {sagaId:true,currentRound:true,extensions:true,
  saga:{select:{playAsName:true,characterSheets:true}},
  states:{take:1,orderBy:{round:"desc"},select:{id:true,items:true}}} as const;
function contextOf(row: {saga:{playAsName:string|null;characterSheets:unknown}|null;extensions:unknown;currentRound:number;states:{items:unknown}[]}):CraftContext {
  return {ext:parseExtensions(row.extensions),me:row.saga?.playAsName||"主角",
    sheets:(row.saga?.characterSheets||{}) as Record<string,any>,round:row.currentRound,
    items:(Array.isArray(row.states[0]?.items)?row.states[0].items:[]) as GameItem[]};
}
const fail=(error:string,status=400)=>NextResponse.json({error},{status});
export async function GET(req:Request){
  const id=new URL(req.url).searchParams.get("sessionId");
  if(!id)return fail("缺少会话");
  const row=await prisma.gameSession.findUnique({where:{id},select});
  if(!row?.saga)return fail("未找到游戏本",404);
  return NextResponse.json(workshopView(contextOf(row)));
}
export async function POST(req:Request){
  const body=await req.json().catch(()=>null);
  if(!body||typeof body.sessionId!=="string"||!body.sessionId||!Number.isSafeInteger(body.revision)||
    typeof body.op!=="string"||["id","address","recipe","text","name","target"].some(k=>body[k]!=null&&typeof body[k]!=="string"))
    return fail("缺少会话、动作或账本版本");
  const id:string=body.sessionId;
  // 与 stateWriter 同序排队。事务中重读，避免钱袋入账了，衣装或订单却没写成。
  try{
    return await stateWriter.exclusive("session:"+id,async()=>{
      const meta=await prisma.gameSession.findUnique({where:{id},select:{sagaId:true}});
      if(!meta?.sagaId)return fail("未找到游戏本",404);
      const sagaId=meta.sagaId;
      return stateWriter.exclusive("saga:"+sagaId,()=>prisma.$transaction(async tx=>{
        const row=await tx.gameSession.findUnique({where:{id},select});
        if(!row?.saga||row.sagaId!==sagaId||!row.states[0])return fail("请先进入正文，再办理交割");
        const c=contextOf(row);
        const {ext,sheets,me,round}=c;
        const here=visitView(ext,me,sheets);
        const personal=body.op==="equip"||body.op==="unequip";
        if(here.watch.held||here.watch.guard)return fail("请先处理卫所事务");
        if(!personal){
          if(here.closed||here.entry.outside||here.entry.infiltrated||here.v.night.scene)return fail("请在营业时进铺办理");
          const keeper=workshopView(c).keeper;
          if(!keeper||body.op!=="refund"&&confined(ext.justice,keeper,here.clock.day)||body.target&&confined(ext.justice,body.target,here.clock.day))
            return fail("当事人不在场");
          if(sheets[keeper]&&!here.people.includes(keeper)&&body.op!=="refund")return fail("师傅未到铺中，请稍后再来");
        }
        let out:ReturnType<typeof transact>;
        try {out=transact(c,body)} catch(e){return fail(e instanceof Error?e.message:"交割失败",409)}
        const updated=out.ext;
        if(!personal){
          const periods=clockIndex(normalizeClock(updated.clock))-clockIndex(here.clock);
          const time=visitTime(ext,periods*3);
          if(periods)advanceStreet(here,time,me,ext.partyMembers||[],out.sheets);
          Object.assign(updated,time);
          const {lines}=advanceWorkshops(out,true);
          if(lines.length)out.message+=" "+lines.join(" ");
          time.townVisit.last=out.message;
        }
        if(JSON.stringify(ext.economy)!==JSON.stringify(updated.economy)){
          const w=normalizeEconomy(updated.economy).wallet;
          out.items=syncWalletToCurrencyItem(out.items,me,w.currency,w.amount,round);
        }
        const people=[...new Set([me,...personal?[]:[workshopView(c).keeper],...body.op==="give"?[body.target]:[]])];
        updated.npcEvents=appendEvent(ext.npcEvents,{line:(personal?"衣装":updated.workshops.city+" · "+here.place)+" · "+out.message,
          kind:"panel",who:people,knownBy:people,round,weight:"minor"});
        const check=inspectDue(updated,out.sheets);if(check)out.message+=" "+check;
        const extensions=mergeExtensions(row.extensions,updated);
        await tx.gameSession.update({where:{id},data:{extensions:extensions as any}});
        await tx.gameState.update({where:{id:row.states[0].id},data:{items:out.items as any}});
        if(check||JSON.stringify(sheets)!==JSON.stringify(out.sheets))
          await tx.gameSaga.update({where:{id:sagaId},data:{characterSheets:out.sheets}});
        return NextResponse.json({...workshopView({...out,ext:extensions}),message:out.message});
      }));
    });
  }catch(e){
    console.error("[workshop] transaction", e instanceof Error ? e.name : "unknown");
    return fail("账目写入失败，请重读后再试",500);
  }
}
