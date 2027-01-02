import {prisma} from "@/lib/prisma";
import {stateWriter,StateWriteError} from "./state-write";
import {applyCaptiveTalk,captiveTalkPatch,planCaptiveTalk} from "./captive-talk";
import {normalizeRelationState} from "./relation-state";
import {promisesWith} from "./world-promise";
import {findCaptive} from "./captive";
import {parseExtensions} from "./session-extensions";
import {bodyState} from "./body-state";
import type {GameItem} from "./types";

function isBag(value:unknown):value is GameItem[]{
  return Array.isArray(value) && value.every(item=>item && typeof item.name==="string");
}

// 旧传音、异步消息与人物卡对话共用同一笔结算。模型等待期间不占写锁。
export async function sendCaptiveMessage(sessionId:string,me:string,name:string,text:string){
  const session=await prisma.gameSession.findUnique({where:{id:sessionId},select:{
    currentRound:true,extensions:true,status:true,sagaId:true,
    saga:{select:{characterSheets:true,playAsName:true}},
    states:{orderBy:{round:"desc"},take:1,select:{id:true,items:true}}
  }});
  const sagaId=session?.sagaId;
  const sheets=(session?.saga?.characterSheets??{}) as Record<string,any>;
  const state=session?.states[0];
  const items=isBag(state?.items)?state.items:[];
  const card=sheets[name];
  if(!session || !sagaId || session.status!=="active" || session.saga?.playAsName?.trim()!==me ||
    !state || findCaptive(sheets,items,me,card?.battleCaptive?.id)?.name!==name)
    throw new StateWriteError("此刻无法直接传音。",403);
  if(text.trim().length>240 || !text.trim())throw new StateWriteError("传音限一至二百四十字。");
  const ext=parseExtensions(session.extensions);
  const round=session.currentRound;
  if(bodyState(card).unconscious)throw new StateWriteError("此刻无法答话。",409);
  const plan=await planCaptiveTalk({me,name,sheets,card,round,items,ext},"talk",text);
  const stale=()=>new StateWriteError("传音已断，重新确认对方和财物后再试。",409);
  let receipt:ReturnType<typeof applyCaptiveTalk>|undefined;
  let relation=normalizeRelationState(card.relationState);
  const saved=await stateWriter.updateSession(sessionId,ctx=>{
    if(ctx.status!=="active" || ctx.player!==me || ctx.round!==round || ctx.stateId!==state.id)throw stale();
    return {withSheets:{sagaId,settle(fresh){
      const speaker=bodyState(fresh[me]);
      if(speaker.unconscious || speaker.speech!=="clear" || fresh[me]?.battleCaptive)throw stale();
      try {
        receipt=applyCaptiveTalk({me,name,sheets:fresh,card:fresh[name],round,items:ctx.items,ext:ctx.ext},plan);
      }catch{throw stale()}
      relation=normalizeRelationState(fresh[name].relationState);
      return {saveSheets:true,patch:captiveTalkPatch(ctx.ext),
        stateWrites:receipt.goods.length?[{id:state.id,items:ctx.items}]:[]};
    }}};
  });
  if(!receipt)throw stale();
  return {...receipt,relation,promises:promisesWith(saved.ext.promises,me,name,6)};
}
