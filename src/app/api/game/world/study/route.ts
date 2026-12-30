import { prisma } from "@/lib/prisma";
import { stateWriter } from "@/core/game/state-write";
import { changeSlots, currentSlots, battleStats } from "@/core/game/study-loadout";

export async function POST(request: Request) {
  const body = await request.json().catch(()=>null);
  if (typeof body?.sessionId!=="string" || !body.sessionId || typeof body.sagaId!=="string" ||
      typeof body.name!=="string" || !Number.isSafeInteger(body.revision)) {
    return Response.json({error:"请重新打开本事页。"},{status:400});
  }
  try {
    const {result} = await stateWriter.updateSession(body.sessionId,async ({ext,items})=>{
      const row=await prisma.gameSession.findUnique({
        where:{id:body.sessionId}, select:{status:true,sagaId:true,saga:{select:{playAsName:true}}},
      });
      const name=row?.saga?.playAsName;
      if (!row?.sagaId || row.status!=="active" || !name || row.sagaId!==body.sagaId || name!==body.name)
        throw Error("当前扮演者或章节已变。");
      const fight=ext.battleMemory?.current;
      if ((fight&&!fight.result) || ext.arena?.status==="fighting") throw Error("交锋未完，收势后再换招。");
      const result: Record<string,unknown>={};
      return {result,withSheets:{sagaId:row.sagaId,settle(sheets){
        const card=Object.hasOwn(sheets,name)&&sheets[name];
        if (!card || card.dead || card.relationState?.dead) throw Error("此刻不能整备。");
        changeSlots(card,body.school,body.names,body.revision);
        Object.assign(result,{loadout:currentSlots(card),revision:card.study.slotRevision,stats:battleStats({...card,name},items)});
        return {saveSheets:true};
      }}};
    });
    return Response.json({ok:true,...result});
  } catch (err) {
    return Response.json({error:err instanceof Error && /^[\u4e00-\u9fa5]/.test(err.message)?err.message:"整备未保存。"},{status:400});
  }
}
