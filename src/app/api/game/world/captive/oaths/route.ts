import {NextResponse} from "next/server";
import {prisma} from "@/lib/prisma";
import {stateWriter,StateWriteError} from "@/core/game/state-write";
import {readWorld} from "@/core/game/commission-state";
import {atShowing,type Scene} from "@/core/game/commission-actions";
import {seesCapture} from "@/core/game/captive-news";
import {oathList} from "@/core/game/captive-oath";
import {breakOath,revealOath} from "@/core/game/oath-consequences";
import {bodyState} from "@/core/game/body-state";

export const dynamic="force-dynamic";
function fail(message:string):never {throw new StateWriteError(message,409)}
function failure(e:unknown){
 return NextResponse.json({ok:false,error:e instanceof StateWriteError?e.message:"暂时无法查阅约书。"},{status:e instanceof StateWriteError?e.status:409});
}
function visible(w:Scene,to:string){
 return to!==w.me && Object.hasOwn(w.sheets,to) && seesCapture(w.sheets[to]) && atShowing(w,to);
}
export async function GET(req:Request){
 try{
   const sessionId=new URL(req.url).searchParams.get("sessionId");
   if(!sessionId)fail("缺少章节。");
   const {w,active}=await readWorld(prisma,sessionId);
   if(!active)fail("请选择当前章节。");
   const oaths=oathList(w.sheets,w.me);
   const names=oaths.length?Object.keys(w.sheets).filter(n=>visible(w,n)):[];
   return NextResponse.json({ok:true,me:w.me,oaths,names});
 }catch(e){return failure(e)}
}
export async function POST(req:Request){
 try{
   const body=await req.json().catch(()=>null);
   const {sessionId,id,mode,to,reason}=body??{};
   if(!sessionId||typeof sessionId!=="string" || !id||typeof id!=="string" || !["reveal","break"].includes(mode))fail("缺少约书。");
   const {w,sagaId,active}=await readWorld(prisma,sessionId);
   if(!active)fail("请选择当前章节。");
   await stateWriter.updateSession(sessionId,latest=>({withSheets:{sagaId,settle(sheets){
     if(latest.player!==w.me||latest.stateId!==w.stateId||latest.status!=="active"||latest.round!==w.round)fail("场景已变，请重开约定簿。");
     const me=w.me,actor=sheets[me];
     if(!actor||actor.dead||actor.status?.dead||actor.battleCaptive||bodyState(actor).unconscious)fail("眼下无法出示或更改约书。");
     const o=oathList(sheets,me).find(x=>x.id===id);
     if(!o)fail("这份约书与你无关。");
     const c={sheets,me,name:o.partyA===me?o.partyB:o.partyA,round:latest.round,ext:latest.ext};
     const scene:Scene={...w,sheets,ext:latest.ext as Scene["ext"]};
     if(mode==="reveal"){
       if(typeof to!=="string" || !visible(scene,to))fail("须向在场的人出示。");
       revealOath(c,id,to);
     }else{
       if(o.heaven||o.status!=="active"||body.confirm!==true)fail("这份约书不能单方背弃。");
       if(typeof reason!=="string"||!reason.trim()||reason.length>90)fail("请说明背约缘由。");
       breakOath(c,id,reason.trim(),Object.keys(sheets).filter(n=>visible(scene,n)));
     }
     return {saveSheets:true,patch:{npcEvents:latest.ext.npcEvents}};
   }}}));
   return NextResponse.json({ok:true});
 }catch(e){return failure(e)}
}
