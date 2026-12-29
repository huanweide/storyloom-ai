import {townPossessions} from "@/core/game/city-property";
import {cityMeeting,meetingOp} from "@/core/game/city-meeting";
/* 城中生活 */
import {adventureItems,recordAdventure} from "@/core/game/adventure-items"
import {normalizeEconomy} from "@/core/game/economy"
import {syncCity} from "@/core/game/city-server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { stateWriter } from "@/core/game/state-write";
import {bindWound} from "@/core/game/town-rooms";
import { visitAction, visitView } from "@/core/game/town-visit";
import {
  generateNightScene,
  resolveScene,
  sceneOps,
  publicVisit,
  syncNightCast,
} from "@/core/game/night-story-server";
import {refreshPower} from "@/core/game/power-server"
import { appendEvent } from "@/core/game/world-memory";
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (
    !body ||
    typeof body.sessionId !== "string" ||
    !Number.isSafeInteger(body.revision)
  )
    return NextResponse.json({ error: "缺少会话或版本" }, { status: 400 });
  try {
    if(meetingOp(body.op))return NextResponse.json(await cityMeeting(body,req.signal))
    let mirror: (()=>Promise<unknown>)|undefined
    let refresh: (()=>Promise<unknown>)|undefined
    const { result } = await stateWriter.updateSession<Record<string, unknown>>(
      body.sessionId,
      async ({ ext, round,items,stateId }) => {
        const row = await prisma.gameSession.findUnique({
          where: { id: body.sessionId },
          select: {
            sagaId: true,
            saga: { select: { playAsName: true, characterSheets: true } },
          },
        });
        if (!row?.saga) throw Error("会话不存在");
        const sheets = (row.saga.characterSheets || {}) as Record<string, any>,
          me = row.saga.playAsName || "主角";
        const view = visitView(ext, me, sheets);
        if (body.revision !== view.v.revision)
          throw Error("进度已更新，请重试");
        if(view.v.night.scene?.seed==="cityTalk" && !["endScene","enter"].includes(body.op))throw Error("请先结束这段交谈")
        if(view.watch.held&&!(body.op==="enter"&&body.venue==="justice"))throw Error("收押期间请先回巡守卫所。");
        if(view.watch.guard&&!["giveUp","showPapers","runWatch"].includes(body.op))throw Error("请先回应巡夜人的盘问。");
        const gen = sceneOps.has(body.op)
          ? await generateNightScene(
              view,
              body.op,
              body.index,
              row.sagaId!,
              req.signal,
              body.custom,
            )
          : null;
        if (req.signal.aborted) throw Error("推演已取消");
        const { patch, msg } = gen
          ? resolveScene(ext, view, sheets, gen)
          : visitAction(ext, me, sheets, body, round);
        if (body.op==="streetMeet"&&view.street.guest&&row.sagaId) {
          const guest=view.street.guest
          const updated=await stateWriter.updateSheets(row.sagaId,({sheets:latest})=>{
            if(Object.hasOwn(latest,guest.name)||Object.values(latest).some(p=>p?.streetId===guest.streetId))throw Error("过客身份已更新，请重新查看")
            return {sheets:{...latest,[guest.name]:guest}}
          })
          Object.assign(sheets,updated.sheets)
        }
        let next = visitView({ ...ext, ...patch }, me, sheets);
        // 过夜换户与行动一起保存，避免下次读档误判同名、重复建卡。
        if (patch.townVisit) patch.townVisit.street = next.street.state;
        if (patch.townVisit) patch.townVisit.estate = next.entry.estate;
        if (row.sagaId){
          await syncNightCast(row.sagaId,next,round)
          const move=["settle","moveOut"].includes(body.op)?{name:body.target,room:body.op==="settle"?body.room:""}:undefined
          next=await syncCity(row.sagaId,{...ext,...patch},me,sheets,round,move,body.op==="streetSnatch"?body.target:undefined)
          if(patch.townVisit)patch.townVisit.city=next.v.city
        }

        const receipt=next.street.state.book.records.at(-1)
        const sagaId=row.sagaId
        const batch=adventureItems(ext.townVisit?.street,next.street.state,items,sheets,me,normalizeEconomy("economy" in patch?patch.economy:ext.economy).wallet,round)
        if(sagaId&&(batch.receipts.length||batch.hurt)){
          mirror=()=>stateWriter.updateSheets(sagaId,({sheets})=>recordAdventure(sheets,batch)?{sheets}:{})
        }
        if(sagaId&&receipt&&[receipt.lead,receipt.helper].includes(me)&&receipt.ticket!==ext.townVisit?.street.book.records.at(-1)?.ticket){
          refresh=()=>refreshPower(sagaId,body.sessionId,[receipt.lead,receipt.helper])
        }
        const wallet=("economy" in patch&&patch.economy)?normalizeEconomy(patch.economy).wallet:undefined
        const bag=townPossessions(batch.items,me,round,next.v.estate.deed,wallet)
        if(!stateId&&bag!==items)throw Error("还没有可交割的行囊，请先进入正文。")
        if(body.op==="dress"){
          const name=String(body.target||"")
          if(!row.sagaId||!name)throw Error("请先选择伤员")
          const healed=await stateWriter.updateSheets(row.sagaId,({sheets:latest})=>{
            const updated=bindWound(latest[name],round)
            if(!updated)throw Error("伤势已经变化，请重新查看")
            return {sheets:{...latest,[name]:updated}}
          })
          Object.assign(sheets,healed.sheets)
          next=visitView({...ext,...patch},me,sheets)
        }
        const events =
          body.op === "enter"
            ? {}
            : {
                npcEvents: appendEvent(ext.npcEvents, {
                  line: view.place + " · " + msg,
                  kind: "panel",
                  who: (body.op.startsWith("street")||["dress","helpNeighbor","receiveThanks"].includes(body.op))&&body.target&&body.target!==me?[me,body.target]:[me],
                  knownBy: [
                    me,
                    ...view.people.filter((n) => !view.sleeping.includes(n)),
                  ],
                  round,
                  weight: "minor",
                }),
              };
        return {
          stateWrites:stateId&&bag!==items?[{id:stateId,items:bag}]:[],
          patch: { ...patch, ...events },
          result: {
            ok: true,
            msg,
            visit: publicVisit(next, sheets, bag),
          },
        };
      },
    );
    if(mirror)await mirror().catch(()=>console.warn("[同行] 角色摘要暂未同步，收据已保存"))
    if(refresh)void refresh().catch(()=>console.warn("[power] 保留原卡"))
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "行动失败" },
      { status: 409 },
    );
  }
}
