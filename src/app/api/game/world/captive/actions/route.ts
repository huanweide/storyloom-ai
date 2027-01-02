import {NextResponse} from "next/server";
import {prisma} from "@/lib/prisma";
import {stateWriter,StateWriteError} from "@/core/game/state-write";
import {applyCaptiveAction} from "@/core/game/captive-actions";

export const dynamic="force-dynamic";

export async function POST(req:Request){
  try{
    const body=await req.json().catch(()=>null);
    const sessionId=typeof body?.sessionId==="string"?body.sessionId.trim():"";
    const id=typeof body?.id==="string"?body.id.trim():"";
    const mode=body?.mode;
    if(!sessionId || !id || (mode!=="kill" && mode!=="castrate") || body?.confirm!==true)
      throw new StateWriteError("请先确认处置对象和方式。");
    const active=await prisma.gameSession.findUnique({where:{id:sessionId},select:{sagaId:true,status:true}});
    const sagaId=active?.sagaId;
    if(!sagaId || active.status!=="active")throw new StateWriteError("此章节未在进行。",409);
    let receipt:ReturnType<typeof applyCaptiveAction>|undefined;
    await stateWriter.exclusive("formation:"+sagaId,()=>stateWriter.updateSession(sessionId,ctx=>{
      const {status,player:me,stateId,ext,items,round}=ctx;
      if(!stateId || !me || status!=="active")throw new StateWriteError("章节已变，请重新确认。",409);
      return {withSheets:{sagaId,settle(sheets){
        const c={sagaId,sessionId,sheets,items,ext,me,round};
        try{receipt=applyCaptiveAction(c,id,mode)}
        catch(e){throw new StateWriteError(e instanceof Error?e.message:"处置未完成。",409)}
        const {justice,worldMarks,partyMembers,npcEvents,economy}=ext;
        return {saveSheets:true,patch:{justice,worldMarks,partyMembers,npcEvents,economy},
          stateWrites:[{id:stateId,items:c.items}]};
      }}};
    }));
    return NextResponse.json({ok:true,...receipt});
  }catch(e){
    if(e instanceof StateWriteError)return NextResponse.json({ok:false,error:e.message},{status:e.status});
    console.error("[captive/actions]",e instanceof Error?e.name:"unknown");
    return NextResponse.json({ok:false,error:"未能完成处置，请重新查阅在押记录。"},{status:500});
  }
}
