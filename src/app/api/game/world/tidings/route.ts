import { NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { stateWriter } from "@/core/game/state-write";
import { parseExtensions, mergeExtensions } from "@/core/game/session-extensions";
import { advanceWorkshops } from "@/core/game/workshop-story";
import { deal, projectNews, type NewsContext, type NewsMode } from "@/core/game/tidings-trade";
import type { GameItem } from "@/core/game/types";

export const runtime="nodejs";
const params=z.object({sessionId:z.string().trim().min(1).max(120),mode:z.enum(["room","book","broker","host"]).default("room")});
const command=params.extend({rev:z.string().min(1).max(90),op:z.enum(["ask","tell","trace","investigate","sell","share","exchange","hire","buy","show"]),
  person:z.string().max(40).optional(),key:z.string().max(64).optional(),text:z.string().trim().max(160).optional()}).strict();
const select={id:true,sagaId:true,currentRound:true,extensions:true,status:true,
  saga:{select:{characterSheets:true,playAsName:true,relations:true}},
  states:{take:1,orderBy:{round:"desc"},select:{id:true,items:true}}} as const;
const load=(id:string)=>prisma.gameSession.findUnique({where:{id},select});
type Row=NonNullable<Awaited<ReturnType<typeof load>>>;
const rev=(row:Row,mode:NewsMode)=>createHash("sha256").update(JSON.stringify([mode,row])).digest("hex").slice(0,32);
function context(row:Row):NewsContext{
  return {session:row.id,ext:parseExtensions(row.extensions),round:row.currentRound,me:row.saga?.playAsName?.trim()||"主角",
    sheets:(row.saga?.characterSheets||{}) as NewsContext["sheets"],relations:(row.saga?.relations||{}) as NewsContext["relations"],
    items:(Array.isArray(row.states[0]?.items)?row.states[0].items:[]) as unknown as GameItem[]};
}
const fail=(error:string,status=400)=>NextResponse.json({ok:false,error},{status});
function send(row:Row,mode:NewsMode,message=""){
  const c=context(row);
  const v=projectNews(c,mode);
  return NextResponse.json({ok:true,view:{...v,rev:rev(row,mode)},message},{headers:{"Cache-Control":"no-store"}});
}
export async function GET(req:Request){
  const p=params.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if(!p.success)return fail("缺少会话或场所。");
  const row=await load(p.data.sessionId);
  if(!row?.saga||!row.states.length)return fail("没有这处场景。",404);
  if(row.status!=="active")return fail("这段行程已经结束。",409);
  try{return send(row,p.data.mode)}catch{return fail("这里还没有人接应。",403)}
}
export async function POST(req:Request){
  const p=command.safeParse(await req.json().catch(()=>null));
  if(!p.success)return fail("没听清你要办的事。");
  const b=p.data,id=b.sessionId;
  try{
    return await stateWriter.exclusive("session:"+id,async()=>{
      const meta=await prisma.gameSession.findUnique({where:{id},select:{sagaId:true}});
      if(!meta?.sagaId)return fail("没有这处场景。",404);
      return stateWriter.exclusive("saga:"+meta.sagaId,()=>prisma.$transaction(async tx=>{
        const row=await tx.gameSession.findUnique({where:{id},select});
        if(!row?.saga||!row.states.length||row.sagaId!==meta.sagaId)return fail("没有这处场景。",404);
        if(row.status!=="active"||b.rev!==rev(row,b.mode))return fail("刚才那笔话已经变了。",409);
        const c=context(row);
        let message:string;
        try{message=deal(c,b,b.mode)}catch(e){return fail(e instanceof Error&&/^[\u4e00-\u9fff]/.test(e.message)?e.message:"没谈妥。")}
        advanceWorkshops(c,false);
        const ext=mergeExtensions(row.extensions,c.ext);
        if(JSON.stringify(c.items)!==JSON.stringify(row.states[0].items))await tx.gameState.update({where:{id:row.states[0].id},data:{items:JSON.parse(JSON.stringify(c.items))}});
        if(JSON.stringify(c.sheets)!==JSON.stringify(row.saga.characterSheets))await tx.gameSaga.update({where:{id:meta.sagaId!},data:{characterSheets:c.sheets}});
        const next=await tx.gameSession.update({where:{id},data:{extensions:JSON.parse(JSON.stringify(ext))},select});
        // 上层凭证只限当次。话说完若已经散席，保留回话并收起对方的报价。
        try{return send(next,b.mode,message)}
        catch{
          const view=projectNews(context(next),"book");
          return NextResponse.json({ok:true,view:{...view,people:[],rev:rev(next,b.mode)},message},{headers:{"Cache-Control":"no-store"}});
        }
      }));
    });
  }catch{return fail("没能记下这笔往来，请再看一眼。",500)}
}
