import { bodyActionBlock } from "@/core/game/body-state";
import {inspectDue} from "@/core/game/palace-inspection";
import {
  applyTownDeal,
  collectClosingMemory,
  negotiateClosingStay,
  normalizeClosingLog,
  resolveClosingHost,
} from "@/core/game/closing-negotiation";
import {applyMoneyChanges} from "@/core/game/economy";
import {consultCourt} from "@/core/game/palace-dialogue";
import type {CraftContext} from "@/core/game/workshop";
import {advanceRainMarket} from "@/core/game/rain-auction-game";
import { advanceFieldStories } from "@/core/game/field-stories";
import {advanceWorkshops} from "@/core/game/workshop-story";
import {townPossessions} from "@/core/game/city-property";
import {cityMeeting,meetingOp} from "@/core/game/city-meeting";
/* 城中生活 */
import {adventureItems,recordAdventure} from "@/core/game/adventure-items"
import {normalizeEconomy} from "@/core/game/economy"
import {syncCity} from "@/core/game/city-server";
import {isCourtAction} from "@/core/game/palace-service";
import {settleCourtAction} from "@/core/game/palace-service-server";
import {commissionHousehold} from "@/core/game/royal-house-server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { stateWriter } from "@/core/game/state-write";
import {bindWound} from "@/core/game/town-rooms";
import { visitAction, visitView } from "@/core/game/town-visit";
import { settleRoomAction } from "@/core/game/room-dialogue-server";
import { witnessView } from "@/core/game/night-identity";
import {
  generateNightScene,
  resolveScene,
  sceneOps,
  publicVisit,
  syncNightCast,
} from "@/core/game/night-story-server";
import {refreshPower} from "@/core/game/power-server"
import { appendEvent } from "@/core/game/world-memory";
import { applyRelationDelta, seedRelationState } from "@/core/game/relation-state";
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (
    !body ||
    typeof body.sessionId !== "string" || typeof body.op !== "string" ||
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
        const view = visitView(ext, me, sheets,items);
      // 原地等待、结束交谈和被送交卫所不依赖自由移动。
      const escorted=view.watch.held && body.op==="enter" && body.venue==="justice";
      const op=body.op==="roomAction"?body.kind:body.op;
      const actionType=["enter","cross","withdraw","sneak","sneakKit","runWatch"].includes(op)?"move":
        ["chat","talk","watchAsk","recruit"].includes(op)?"speech":
        ["nightSteal","nightRummage","nightSedate","showPapers","steal","return","wake","hug"].includes(op)?"hand":
        op==="inspect"?"look":"custom";
      if(!escorted && !["endScene","wait","dawn","night","sleepInn","giveUp"].includes(op)){
        const reason=bodyActionBlock(sheets[me],{actionType,actionText:body.text});
        if(reason)throw Error(reason);
      }
        const checkedAttire=view.palace||body.venue==="palace"?JSON.stringify(sheets[me]?.attire??null):null;
        if (body.revision !== view.v.revision)
          throw Error("进度已更新，请重试");
        if(view.v.night.scene?.seed==="cityTalk" && !["endScene","enter"].includes(body.op))throw Error("请先结束这段交谈")
        if(view.watch.held&&!(body.op==="enter"&&body.venue==="justice"))throw Error("收押期间请先回巡守卫所。");
        if(view.watch.guard&&!["giveUp","showPapers","runWatch"].includes(body.op))throw Error("请先回应巡夜人的盘问。");
        const witness=witnessView(me,view.crime.masked);
        if(body.op==="roomAction"){
          if(!row.sagaId)throw Error("会话已失效。");
          const target=typeof body.target==="string"?body.target:"";
          const snapshot=(cards:Record<string,any>)=>JSON.stringify([cards[me],cards[target]]);
          const previous=snapshot(sheets);
          const {patch,msg,visit}=await settleRoomAction(ext,view,me,sheets,body,round,items,req.signal);
          return {patch,result:{ok:true,msg,visit},withSheets:{sagaId:row.sagaId,settle(latest:Record<string,any>){
            if(req.signal.aborted||previous!==snapshot(latest))throw Error("人物状态已变，请重新查看。");
            return {};
          }}};
        }
        await consultCourt(body,view,sheets,me,req.signal);
        if(body.op==="closing_negotiate"){
          if(!view.closed)throw Error("此刻并未打烊。");
          const cardNames=Object.keys(sheets).filter((n)=>n!==me&&sheets[n]&&sheets[n].alive!==false&&!sheets[n].dead);
          const resolved=resolveClosingHost({
            venue:view.v.venue,
            room:view.v.room,
            presentPeople:view.people,
            cardNames,
            occupants:view.entry.occupants,
            guestName:view.entry.guest?.name,
          });
          if(!resolved.present)throw Error("此刻门已落闩，此处暂无人应门。");
          const host=resolved.host;
          const mode=body.mode==="linger"?"linger":"negotiate";
          const econ=normalizeEconomy(ext.economy);
          const itemNames=items.map((it:any)=>String(it?.name||"")).filter(Boolean);
          const recentMemory=collectClosingMemory({
            venue:view.v.venue,
            place:view.place,
            host,
            me,
            ext,
            v:view.v as unknown as Record<string,any>,
            sheets,
          });
          const hostSheet=sheets[host];
          const relationHint=hostSheet?.relationState?.label||hostSheet?.role||"寻常客主";
          const playerWords=String(body.text||"").trim()||(mode==="linger"?"我赖在这儿不走了，哪怕打地铺打杂也行，求你别赶我。":"");
          const decision=await negotiateClosingStay({
            venue:view.v.venue,
            room:view.v.room,
            place:view.place,
            host,
            playerName:witness.actor,
            words:playerWords,
            itemNames,
            balance:econ.wallet.amount,
            currency:econ.wallet.currency,
            relationHint:view.crime.masked?"来客蒙面，身份未明":relationHint,
            recentMemory:view.crime.masked?[]:recentMemory,
            mode,
            signal:req.signal,
          });
          let nextExt:Record<string,any>={...ext};
          let paidNote="";
          let dealNote="";
          const vNext={...view.v,last:`${host}：${decision.reply}`} as Record<string,any>;
          const dealTerms=decision.deal?.terms||"";
          if(decision.deal?.accepted){
            const applied=applyTownDeal({
              venue:view.v.venue,
              place:view.place,
              host,
              me,
              day:view.clock.day,
              round,
              deal:decision.deal,
              ext:nextExt,
              v:vNext,
            });
            vNext.jobs=applied.jobs;
            if(applied.brothel)nextExt={...nextExt,brothel:applied.brothel};
            if(applied.jobLabel&&!["pending","checked"].includes(vNext.job))vNext.job=applied.jobLabel;
            dealNote=applied.dealNote;
          }
          if(decision.outcome==="allow"||decision.deal?.accepted){
            if(decision.cost>0&&body.acceptCost===true){
              if(econ.wallet.amount<decision.cost)throw Error(`钱囊不足，${host}开价 ${decision.cost} ${econ.wallet.currency}。`);
              const nextWallet=applyMoneyChanges(econ.wallet,[{who:"主角",delta:-decision.cost,reason:`打烊留宿·${host}`}]).next;
              nextExt={...nextExt,economy:{...econ,wallet:nextWallet}};
              paidNote=`（实付 ${decision.cost} ${econ.wallet.currency}）`;
            }
            vNext.closingStay={
              venue:view.v.venue,
              day:view.clock.day,
              period:view.clock.period,
              host,
              reply:decision.reply,
              ...(dealTerms?{dealTerms}:{}),
            };
          }
          const prevLog=normalizeClosingLog(vNext.closingLog);
          vNext.closingLog=[
            ...prevLog,
            {
              venue:view.v.venue,
              ...(view.v.room?{room:view.v.room}:{}),
              host,
              player:me,
              playerWords:playerWords.slice(0,200),
              reply:decision.reply,
              outcome:decision.outcome,
              mode,
              ...(dealTerms?{dealTerms}:{}),
              day:view.clock.day,
              period:view.clock.period,
            },
          ].slice(-16);
          const summary=witness.line(decision.memory||"")||`${witness.actor}「${playerWords.slice(0,40)}」→ ${host}「${decision.reply.slice(0,48)}」`;
          const cityMemNote=[summary,dealNote].filter(Boolean).join(" · ").slice(0,140);
          if(vNext.city?.people?.[host]){
            const pRec=vNext.city.people[host];
            const oldMem=Array.isArray(pRec.memory)?pRec.memory:[];
            vNext.city={
              ...vNext.city,
              people:{
                ...vNext.city.people,
                [host]:{...pRec,memory:[...new Set([...oldMem,cityMemNote])].slice(-12)},
              },
            };
          }
          const nextView=visitView({...nextExt,townVisit:vNext},me,sheets,items);
          const msg=`${host}：「${decision.reply}」${paidNote}${dealNote?` · ${dealNote}`:""}`;
          const closingPatch:Record<string,any>={
            townVisit:nextView.v,
            ...(nextExt.economy!==ext.economy?{economy:nextExt.economy}:{}),
            ...(nextExt.brothel!==ext.brothel?{brothel:nextExt.brothel}:{}),
            npcEvents:appendEvent(ext.npcEvents,{
              line:`${view.place} · ${cityMemNote}`,
              kind:"panel",
              who:[witness.actor,host],
              knownBy:[me,host],
              round,
              weight:decision.deal?.accepted?"notable":"minor",
            }),
          };
          const withSheets=row.sagaId?{
            sagaId:row.sagaId,
            settle(latest:Record<string,any>){
              let touched=false;
              const memLine=`第${view.clock.day}日 · ${view.place} · ${host} · ${cityMemNote}`;
              if(latest[me]){
                const prev=Array.isArray(latest[me].cityMemory)?latest[me].cityMemory:[];
                latest[me]={...latest[me],cityMemory:[...new Set([...prev,memLine])].slice(-24)};
                touched=true;
              }
              if(latest[host]){
                const prev=Array.isArray(latest[host].cityMemory)?latest[host].cityMemory:[];
                latest[host]={...latest[host],cityMemory:[...new Set([...prev,cityMemNote])].slice(-12)};
                touched=true;
              }
              return {saveSheets:touched};
            },
          }:undefined;
          return {
            withSheets,
            patch:closingPatch,
            result:{ok:true,msg,decision,visit:publicVisit(nextView,sheets,items)},
          };
        }
        if(isCourtAction(body.op)){
          if(!row.sagaId||!stateId)throw Error("请先完成开场，再到值房办事。");
          const result:Record<string,unknown>={};
          return {result,withSheets:{sagaId:row.sagaId,settle(latest:Record<string,any>){
            const out=settleCourtAction({ext,round,items,stateId},me,latest,body);
            Object.assign(result,{ok:true,msg:out.msg,visit:publicVisit(out.view,latest,out.items)});
            return {patch:out.patch,stateWrites:[{id:stateId,items:out.items}],saveSheets:true};
          }}};
        }
        if(body.op==="palaceRoster"){
          if(!row.sagaId||!view.palace||view.v.room!=="court"||view.palace.hidden||!view.palace.allowed.includes("court"))
            throw Error("请先到外朝查阅宫籍。");
          Object.assign(sheets,await commissionHousehold(row.sagaId,me,sheets,req.signal));
        }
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
          : visitAction(ext, me, sheets, body, round, undefined, items);
        const newPages = (patch as any).__writtenItems;
        const reader = (patch as any).__reader as string | undefined;
        delete (patch as any).__writtenItems;
        delete (patch as any).__reader;
        if(newPages&&!stateId)throw Error("请先完成开场，待行囊可用再落笔。");
        const stolenItemMeta = (patch as any).__stolenItem as { name: string; desc: string; owner: string; qty?: number; stolen?: boolean } | undefined;
        const relationShiftMeta = (patch as any).__relationShift as { target: string; delta: Record<string, number>; note: string } | undefined;
        delete (patch as any).__stolenItem;
        delete (patch as any).__relationShift;
        if (body.op==="streetMeet"&&view.street.guest&&row.sagaId) {
          const guest=view.street.guest
          const updated=await stateWriter.updateSheets(row.sagaId,({sheets:latest})=>{
            if(Object.hasOwn(latest,guest.name)||Object.values(latest).some(p=>p?.streetId===guest.streetId))throw Error("过客身份已更新，请重新查看")
            return {sheets:{...latest,[guest.name]:guest}}
          })
          Object.assign(sheets,updated.sheets)
        }
        let next = visitView({ ...ext, ...patch }, me, sheets,newPages??items);
        // 过夜换户与行动一起保存，避免下次读档误判同名、重复建卡。
        if (patch.townVisit) patch.townVisit.street = next.street.state;
        if (patch.townVisit) patch.townVisit.estate = next.entry.estate;
        if (row.sagaId){
          const roster=await syncNightCast(row.sagaId,next,round)
          if(roster&&next.palace)Object.assign(sheets,roster)
          const move=["settle","moveOut"].includes(body.op)?{name:body.target,room:body.op==="settle"?body.room:""}:undefined
          next=await syncCity(row.sagaId,{...ext,...patch},me,sheets,round,move,body.op==="streetSnatch"?body.target:undefined,newPages??items)
          if(patch.townVisit)patch.townVisit.city=next.v.city
        }

        const receipt=next.street.state.book.records.at(-1)
        const sagaId=row.sagaId
        const batch=adventureItems(ext.townVisit?.street,next.street.state,newPages??items,sheets,me,normalizeEconomy("economy" in patch?patch.economy:ext.economy).wallet,round)
        if(sagaId&&(batch.receipts.length||batch.hurt)){
          mirror=()=>stateWriter.updateSheets(sagaId,({sheets})=>recordAdventure(sheets,batch)?{sheets}:{})
        }
        if(sagaId&&receipt&&[receipt.lead,receipt.helper].includes(me)&&receipt.ticket!==ext.townVisit?.street.book.records.at(-1)?.ticket){
          refresh=()=>refreshPower(sagaId,body.sessionId,[receipt.lead,receipt.helper])
        }
        const wallet=("economy" in patch&&patch.economy)?normalizeEconomy(patch.economy).wallet:undefined
        let bag=townPossessions(batch.items,me,round,next.v.estate.deed,wallet)
        if (stolenItemMeta && stolenItemMeta.name) {
          const list = Array.isArray(bag) ? [...bag] : [];
          const idx = list.findIndex((it: any) => it?.name === stolenItemMeta.name && (!it.owner || it.owner === me));
          if (idx >= 0) {
            list[idx] = { ...list[idx], quantity: (Number(list[idx].quantity) || 1) + (stolenItemMeta.qty || 1) };
          } else {
            list.push({
              name: stolenItemMeta.name,
              quantity: stolenItemMeta.qty || 1,
              category: stolenItemMeta.stolen === false ? "信物" : "赃物",
              description: `${stolenItemMeta.desc}（原主：${stolenItemMeta.owner}）`,
              source: view.place,
              owner: me,
              acquiredRound: round,
            });
          }
          bag = list;
        }
        if (relationShiftMeta && row.sagaId && relationShiftMeta.target) {
          const updatedRel = await stateWriter.updateSheets(row.sagaId, ({ sheets: latest }) => {
            const targetSheet = latest[relationShiftMeta.target];
            if (!targetSheet) return {};
            const curRel = seedRelationState({ existing: targetSheet.relationState, tendency: targetSheet.tendency });
            const applied = applyRelationDelta(curRel, relationShiftMeta.delta, relationShiftMeta.note, { kind: "verb" });
            return { sheets: { ...latest, [relationShiftMeta.target]: { ...targetSheet, relationState: applied.next } } };
          });
          Object.assign(sheets, updatedRel.sheets);
        }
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
          next=visitView({...ext,...patch},me,sheets,bag)
        }
        const events =
          body.op === "enter"
            ? {}
            : {
                npcEvents: appendEvent(ext.npcEvents, {
                  line: witness.line(view.place + " · " + msg,view.place+" · 蒙面人来过。"),
                  kind: reader&&body.op!=="palaceVisit"?"gift":"panel",
                  who: reader?[witness.actor,reader]:(body.op.startsWith("street")||["dress","helpNeighbor","receiveThanks"].includes(body.op))&&body.target&&body.target!==me?[witness.actor,body.target]:[witness.actor],
                  knownBy: reader?[me,reader]:body.op==="manuscriptWrite"?[me]:[
                    me,
                    ...view.people.filter((n) => !view.sleeping.includes(n)),
                  ],
                  round,
                  weight: "minor",
                }),
              };
        const result={ok:true,msg,visit:publicVisit(next,sheets,bag)};
        const withSheets=sagaId&&stateId?{sagaId,settle:(latest:Record<string,any>)=>{
          if(checkedAttire!==null&&JSON.stringify(latest[me]?.attire??null)!==checkedAttire)
            throw Error("穿戴已变化，请重新核对通行资格。");
          const before=JSON.stringify(latest);
          const c:CraftContext={ext:{...ext,...patch},items:bag,sheets:latest,me,round};
          if(events.npcEvents)c.ext.npcEvents=events.npcEvents;
          const {changed,lines}=advanceWorkshops(c,true);
          const market=advanceRainMarket(c);
          const inspection=inspectDue(c.ext,latest);
          const moved = advanceFieldStories({...c,ext:c.ext as import("@/core/game/session-extensions").GameExtensions});
          if(!changed&&!inspection&&!market&&!moved)return {};
          const receipt=[...lines,inspection].filter(Boolean).join(" ");
          const update:Record<string,unknown>={...(changed?{workshops:c.ext.workshops,tidings:c.ext.tidings,worldIntel:c.ext.worldIntel,caravan:c.ext.caravan}:{}),...(inspection?{repute:c.ext.repute}:{})};
          if(market)Object.assign(update,{
            rainAuction:c.ext.rainAuction,economy:c.ext.economy,promises:c.ext.promises,
            npcEvents:c.ext.npcEvents,worldIntel:c.ext.worldIntel,
          });
          if (moved) Object.assign(update,{fieldStories:c.ext.fieldStories,npcEvents:c.ext.npcEvents,partyMembers:c.ext.partyMembers});
          if(inspection||market)next=visitView(c.ext,me,latest,c.items);
          if(receipt){
            const keeper=c.ext.workshops?.shops.find((s:any)=>s.city===c.ext.workshops.city&&s.kind===next.v.room)?.keeper;
            const people=[me,...keeper?[keeper]:[]];
            update.npcEvents=appendEvent(c.ext.npcEvents||events.npcEvents||ext.npcEvents,{line:receipt,kind:"panel",who:people,knownBy:people,round,weight:"minor"});
            result.msg=[msg,receipt].filter(Boolean).join(" ");
            next.v.last=result.msg;
            update.townVisit=next.v;
          }
          result.visit=publicVisit(next,latest,c.items);
          return {saveSheets:before!==JSON.stringify(latest),stateWrites:[{id:stateId,items:c.items}],patch:update};
        }}:undefined;
        return {withSheets,stateWrites:stateId&&bag!==items?[{id:stateId,items:bag}]:[],
          patch:{...patch,...events},result};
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
