import { prisma } from "@/lib/prisma";
import { stateWriter, StateWriteError, type SheetsCtx, type SheetsMutateResult } from "./state-write";
import { syncCraftEquipment } from "./workshop-gear";
import type { GameItem } from "./types";
import { mergeExtensions, parseExtensions } from "./session-extensions";
import {onPalaceWardrobe} from "./palace";
import { visitView } from "./town-visit";

// 与工坊统一锁顺序。在一个事务中重读物主、衣装和最新行囊，任一写入失败两边都回滚。
export async function updateWornSheets<T>(
  sessionId:string, sagaId:string, me:string,
  change:(ctx:SheetsCtx & {items:GameItem[]})=>SheetsMutateResult<T>,
) {
  return stateWriter.exclusive("session:"+sessionId,()=>stateWriter.exclusive("saga:"+sagaId,()=>prisma.$transaction(async tx=>{
    const row=await tx.gameSession.findUnique({
      where:{id:sessionId},
      select:{sagaId:true,extensions:true,saga:{select:{playAsName:true,characterSheets:true}},
        states:{orderBy:{round:"desc"},take:1,select:{id:true,items:true}}},
    });
    if (!row?.saga || row.sagaId!==sagaId || (row.saga.playAsName||"主角").trim()!==me) {
      throw new StateWriteError("游戏本已变化，请刷新。",409);
    }
    const state=row.states[0];
    const rows:unknown=state?.items;
    const items:GameItem[]=Array.isArray(rows)?rows:[];
    const sheets=(row.saga.characterSheets||{}) as SheetsCtx["sheets"];
    const next=change({sheets,items});
    if (next.sheets && next.sheets!==sheets) {
      const after=syncCraftEquipment(items,next.sheets,me);
      const ext=parseExtensions(row.extensions);
      const townVisit=JSON.stringify(sheets[me]?.attire)!==JSON.stringify(next.sheets[me]?.attire)?onPalaceWardrobe(ext,me,next.sheets,after):undefined;
      const changedGear=state && after.some((item,i)=>!!item?.equipped!==!!items[i]?.equipped);
      if(changedGear||townVisit){
        const {watch}=visitView(ext,me,sheets,items);
        if (watch.held || watch.guard) throw new StateWriteError("请先处理卫所事务。",409);
        if ((changedGear&&ext.workshops)||townVisit) {
          const workshops=changedGear&&ext.workshops?{...ext.workshops,revision:ext.workshops.revision+1}:undefined;
          const extensions=mergeExtensions(row.extensions,{...(workshops?{workshops}:{}),...(townVisit?{townVisit}:{})});
          await tx.gameSession.update({where:{id:sessionId},data:{extensions:extensions as any}});
        }
        if(changedGear&&state)await tx.gameState.update({where:{id:state.id},data:{items:after as any}});
      }
      await tx.gameSaga.update({where:{id:sagaId},data:{characterSheets:next.sheets}});
    }
    return {result:next.result as T};
  })));
}
