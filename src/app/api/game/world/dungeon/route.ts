import {pairBlock} from "@/core/game/pair-runtime";
/**
 * 地牢 API（v3.82.0 → v3.89.0 确定性调教层 + 规则/工作/烙印）
 *  GET  /api/game/world/dungeon?sessionId=…
 *  POST /api/game/world/dungeon { sessionId, with, act, ... }
 *       支持原有 DungeonAct + v3.89 确定性调教：
 *         act: "train" + buttonId   → 1ms 确定性结算，零 LLM 等待，返回 pulse 驱动 3D 高潮/受击动画
 *         act: "toggle_rule" + ruleId → 开关持续规则条款
 *         act: "set_work" + work      → 分配石室工作
 */
import { trainingAccess } from "@/core/game/doll-equipment";
import { disciplineId, isDisciplineAction } from "@/core/game/dungeon-discipline";
import { recordFor } from "@/core/game/dungeon-world";
import { activeStreet, runWorldRound, worldView, worldAction } from "./world-round";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/game-client";
import { normalizePartyMembers } from "@/core/game/town-gameplay";
import { destinationOf, chooseParty, checkSearch, readyToTravel, trailStatus } from "@/core/game/dungeon-trail";
import { acceptPlaceName } from "@/core/game/map-place-admission";
import { mergeExtensions, parseExtensions } from "@/core/game/session-extensions";
import { stateWriter, StateWriteError } from "@/core/game/state-write";
import { appendEvent } from "@/core/game/world-memory";
import { normalizeConsequenceState } from "@/core/game/consequence-state";
import { deriveWorldAttitude } from "@/core/game/transgression";
import { ENCOUNTER_INFO } from "@/core/game/encounter";
import { normalizeEconomy } from "@/core/game/economy";
import { addAttireMark, markDetails } from "@/core/game/mark-heal";
import { physicalCatalog } from "@/core/game/wardrobe-physical";
import { updateWornSheets } from "@/core/game/wardrobe-writer";
import {memoryContext,recordTrace,cleanTrace,places,type PendingFinish} from "@/core/game/wear-memory";
import {parseAge} from "@/core/game/family-life";
import {stageAvailable} from "@/core/game/duet-stage";
import {outfit,eligible} from "@/core/game/wear-closet";
import {canParticipatePair,UNAVAILABLE_INTERACTION_MSG} from "@/core/game/participant-policy";
import {applyPhysiology} from "@/core/game/training-physiology";
import { CLOUD_SET, CLOUD_SLOTS } from "@/core/game/pink-layers";
import { ATTIRE_MARK_MAX, markPoint, normalizeAttire, attireOfSheetGendered } from "@/core/game/attire";
import {
  applyDungeonAction, buildDungeonReactionPrompt, buildSelfDungeonView, cleanDungeonReaction,
  DUNGEON_ACTION_DEFS, isDungeonAct, listPrisoners, type DungeonRecord,
} from "@/core/game/dungeon";
import {
  applyTrainingButton, calcWorkOutput, normalizeTrainingState, punishThresholdOf, TRAINING_BUTTONS,
  RULE_DEFS, WORK_DEFS, type RuleId, type WorkId, type TrainingState,
} from "@/core/game/training-buttons";
import { resolvePlaceName, normalizePlaces, cleanPlaceName, travelTo, registerPlace } from "@/core/game/place-ledger";
import {
  buildPursuePrompt,
  parsePursueReply, settleClue,
  type IntelClue, type InterrogationProfile,
} from "@/core/game/dungeon-interrogation";
import { applyFreeChat, buildDungeonChatPrompt, normalizeCustomRules } from "@/core/game/dungeon-chat";
import {wearingMarketMask} from "@/core/game/market-mask";
import { witnessView } from "@/core/game/night-identity";
import { normalizeTrainingGender, trainingPronoun } from "@/core/game/training-gender";
import { saveCapsule } from "@/core/game/capsule-memory";
import { memoryTiersOf } from "@/core/game/npc-profile-seed";
import { getBattle, saveBattle } from "@/core/game/battle-store";
import { BATTLE_PUBLIC } from "@/core/game/battle-ledger";
import type { BattleMove, BattleRecord, BattleRound } from "@/core/game/battle-types";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
type AnyRec = Record<string, any>;
function asRecord(v: unknown): AnyRec { return v && typeof v === "object" && !Array.isArray(v) ? (v as AnyRec) : {}; }

function readOwnedProps(ext: AnyRec): string[] {
  return Array.isArray(ext.townProps) ? Array.from(new Set(ext.townProps.map((x) => String(x || "").trim()).filter(Boolean))) : [];
}

/** 口供给前端看的版本：剥掉被审者自己的「内情」（reality 只留在服务端给查证推演做依据）。 */
function intelError(reason:unknown) {
  const message = reason instanceof Error ? reason.message : "";
  if (/402|余额不足|balance is insufficient/i.test(message)) return "推演服务余额不足。当前进度已保留，服务恢复后可重试。";
  if (/429|rate limit/i.test(message)) return "推演服务暂时限流，稍后可重试。";
  return "推演暂未返回结果，当前进度已保留。请重试。";
}

function intelParty(ext:AnyRec, sheets:AnyRec, actor:string) {
  return normalizePartyMembers(ext.partyMembers).filter(n => {
    const person = sheets[n];
    return n !== actor && readyToTravel(person);
  });
}

function cluePlace(clue:IntelClue, places:ReturnType<typeof normalizePlaces>, sheets:AnyRec) {
  const oldPlace = cleanPlaceName(clue.about);
  const raw = destinationOf(clue, places.known) || (oldPlace && clue.claim.includes(oldPlace) ? oldPlace : "");
  const canonical = resolvePlaceName(places,raw).name;
  return raw && acceptPlaceName(canonical,new Set(Object.keys(sheets))) ? canonical : "";
}

function publicClue(c: IntelClue): IntelClue {
  const copy: AnyRec = { ...c };
  delete copy.reality;
  if (copy.trip) {
    const { destination, origin, party } = copy.trip;
    copy.trip = { destination, origin, party };
  }
  return copy as IntelClue;
}
function publicTraining(t: TrainingState): TrainingState {
  if (!t.interrogation) return t;
  return { ...t, interrogation: { ...t.interrogation, clues: t.interrogation.clues.map(publicClue) } };
}

/** 从人物卡里抽「这个人的档案」喂给审讯 / 查证推演（字段名容错，没有就空着）。 */
function interrogationProfileOf(sheet: AnyRec, name: string): InterrogationProfile {
  const str = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
  const identity = str(sheet.identity || sheet.role || sheet.title || sheet.occupation).slice(0, 80);
  const brief = str(sheet.description || sheet.briefDescription || sheet.bio || sheet.background || sheet.summary || sheet.profile || sheet.persona).slice(0, 400);
  const recent: string[] = [];
  // 仅传递本人已收到的见闻，不能把尚在传递中的传闻当成已知事实。
  const history=sheet.relationState?.history;
  if(Array.isArray(history)) for (const entry of history.slice(-8).reverse()) {
    if(["heard","rumor"].includes(entry?.kind) && typeof entry.text==="string")recent.push(str(entry.text).slice(0,140));
  }
  for (const key of ["recentEvents", "personalEvents", "timeline", "memoryDigest"]) {
    const arr = sheet[key];
    if (!Array.isArray(arr)) continue;
    for (const x of arr.slice(-6)) {
      const line = typeof x === "string" ? str(x) : str((x as AnyRec)?.summary || (x as AnyRec)?.text || (x as AnyRec)?.line || (x as AnyRec)?.event || "");
      if (line) recent.push(line.slice(0, 140));
    }
  }
  for (const k of ["biography", "longTermBiography", "longMemory"]) {
    const v = sheet[k];
    if (typeof v === "string" && v.trim()) recent.unshift(v.trim().slice(0, 180));
  }
  return { name, identity, brief, recent: recent.slice(0, 8) };
}

function attachTraining<T extends { name: string; axes: { fear: number; affection: number; trust: number } }>(p: T, sheets: AnyRec) {
  const s = asRecord(sheets[p.name]);
  const training = publicTraining(normalizeTrainingState(s.trainingState, p.axes));
  if (s.relationState?.imprisoned && training.health<=30) training.fainted=true;
  return {
    ...p,
    // v3.92：把人物卡真实性别带到前端（Doll3D 与调教门槛共用，不再默认全员女体）
    gender: normalizeTrainingGender(s?.gender, "female"),
    training,
    attire:attireOfSheetGendered(s),
    age:parseAge(s.age),
    canParticipate:eligible(s,true,true),
    canStage:stageAvailable(s) && !training.fainted,
    recordedWillingness:eligible(s,true,false),
    pending:s.pendingFinish??null,
    punishThreshold: punishThresholdOf(training),
    output: calcWorkOutput(training),
  };
}

async function loadCtx(sessionId: string) {
  const session = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { id: true, currentRound: true, extensions: true, sagaChapterId:true, sagaId: true, saga: { select: { id: true, playAsName: true, characterSheets: true } } } });
  if (!session || !session.saga) throw new StateWriteError("找不到这个会话", 404);
  const saga = session.saga as AnyRec;
  return { chapterId:session.sagaChapterId,sagaId: String(session.sagaId || saga.id), me: String(saga.playAsName || "主角").trim(), round: Math.max(0, Math.round(Number(session.currentRound) || 0)), ext: parseExtensions(session.extensions) as AnyRec, sheets: asRecord(saga.characterSheets) };
}

export async function GET(req: Request) {
  try {
    const sessionId = String(new URL(req.url).searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const c = await loadCtx(sessionId);
    const cons = normalizeConsequenceState(c.ext.consequences);
    const selfRaw = buildSelfDungeonView(c.me, c.sheets[c.me], cons.dungeon);
    const prisonersRaw = listPrisoners(cons.dungeon, c.sheets);
    const world = normalizePlaces(c.ext.places);
    const party = intelParty(c.ext,c.sheets,c.me);
    const travel = trailStatus(c.ext.journey,world.current);
    const view = worldView(c.sheets,c.ext,c.me,sessionId,clue=>{
      const destination = cluePlace(clue,world,c.sheets);
      const arrived = !!destination && !travel.onRoad && clue.trip?.destination===destination &&
        !checkSearch(clue.trip,sessionId,world.current,party);
      return { destination, arrived, party:arrived ? clue.trip?.party : undefined };
    });
    return NextResponse.json({
      ok: true,
      me: c.me,
      self: selfRaw ? attachTraining(selfRaw, c.sheets) : null,
      round: c.round,
      world: {...view,...travel},
      currentPlace: world.current || "地牢", party,
      prisoners: prisonersRaw.map(p => {
        const entry = attachTraining(p, c.sheets);
        const source = normalizeTrainingState(c.sheets[p.name]?.trainingState, p.axes);
        if (entry.training.interrogation) {
          entry.training.interrogation.clues = (source.interrogation?.clues || []).map(clue => {
            const safe = publicClue(clue);
            safe.destination = cluePlace(clue,world,c.sheets);
            if (clue.trip?.session !== sessionId) delete safe.trip;
            return safe;
          });
        }
        return entry;
      }),
      attitude: deriveWorldAttitude(cons.transgression),
      actions: DUNGEON_ACTION_DEFS,
      enforcement: cons.encounters,
      raidInfo: ENCOUNTER_INFO,
      upkeep: cons.upkeep,
      wallet: normalizeEconomy((c.ext as AnyRec).economy).wallet,
      ownedProps: readOwnedProps(c.ext),
    });
  } catch (e) {
    if (e instanceof StateWriteError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "读取地牢失败" }, { status: 500 });
  }
}

function allowed(me:AnyRec,other:AnyRec,self:boolean,_b:AnyRec){
  return canParticipatePair(me,other,{self,allowImprisoned:true});
}

export async function POST(req: Request) {
  try {
    const body = asRecord(await req.json().catch(() => ({})));
    const sessionId = String(body.sessionId || "").trim();
    const name = String(body.with || body.name || body.target || "").trim();
    const action = String(body.action || body.act || "").trim();
    if (!sessionId || !name) return NextResponse.json({ ok: false, error: "缺少 sessionId / with" }, { status: 400 });

    const c = await loadCtx(sessionId);
    const isSelf = name === c.me;

    if (isSelf && (action==="discipline" || disciplineId(action,body)))
      return NextResponse.json({ok:false,error:"请先选择在押角色。"},{status:400});
    if (worldAction(action,body) && !isSelf) {
      const result = await runWorldRound({sessionId, sagaId:c.sagaId, actor:c.me, name, action, body,
        profile:interrogationProfileOf, destination:cluePlace, message:intelError});
      if(result.ok) {
        const latest=await loadCtx(sessionId);
        const cons=normalizeConsequenceState(latest.ext.consequences);
        result.prisoners=listPrisoners(cons.dungeon,latest.sheets).map(p=>attachTraining(p,latest.sheets));
        if(result.discipline){
          const self=buildSelfDungeonView(latest.me,latest.sheets[latest.me],cons.dungeon);
          result.self=self?attachTraining(self,latest.sheets):null;
        }
      }
      return NextResponse.json(result,{status:result.ok ? 200 : result.status || 400});
    }
    if (isSelf && action==="train" && String(body.buttonId||"").trim()==="naked_walk")
      return NextResponse.json({ok:false,error:"请先选择在押角色。"},{status:400});
    if (action==="interrogate") return NextResponse.json({ok:false,error:"不能审讯自己。"},{status:400});
    const targetSheet=asRecord(c.sheets[name]);
    const outing=activeStreet(c.sheets,sessionId);
    if (outing && !(["wardrobe","outfit","wash"].includes(action) && (body.forSelf===true || isSelf)))
      return NextResponse.json({ok:false,error:"请先结束"+outing+"的示众。"},{status:400});
    const isTrail=action==="depart_intel"||action==="pursue_intel";
    if (!isSelf && targetSheet.dungeonWorld?.session===sessionId && targetSheet.dungeonWorld?.phase==="street" &&
        !(["wardrobe","outfit","wash"].includes(action)&&body.forSelf===true))
      return NextResponse.json({ok:false,error:"请先结束示众，返回地牢。"},{status:400});
    if (!isSelf && !isTrail && targetSheet.relationState?.dead)
      return NextResponse.json({ok:false,error:"角色已经死亡。"},{status:400});
    if (!isSelf && !isTrail && targetSheet.trainingState?.health<=30 && targetSheet.relationState?.imprisoned &&
        !["release","wardrobe","outfit","cancel_finish"].includes(action))
      return NextResponse.json({ok:false,error:"重伤昏迷，需先救治。"},{status:400});

    if(["wardrobe","outfit","wash","wet","finish","cancel_finish"].includes(action)){
      const saved=await updateWornSheets<AnyRec>(sessionId,c.sagaId,c.me,({sheets,items})=>{
        const me=asRecord(sheets[c.me]),subject=asRecord(sheets[name]);
        const fail=(error:string)=>({result:{ok:false,error}});
        if(!Object.hasOwn(sheets,name)||!Object.hasOwn(sheets,c.me)||(!isSelf&&!subject.relationState?.imprisoned))return fail("角色不在本次互动中");
        const pending=me.pendingFinish as PendingFinish|undefined;
        if(action==="cancel_finish"){
          if(!pending||pending.subject!==name||pending.id!==body.ticket)return fail("这次选择已处理，请刷新");
          const next={...me};
          delete next.pendingFinish;
          return {sheets:{...sheets,[c.me]:next},result:{ok:true,notice:"已取消待选，未写入结算。"}};
        }
        const selfLook=body.forSelf===true&&["wardrobe","outfit","wash"].includes(action);
        const receiver=selfLook||(pending?.subject===name&&pending.receiver===c.me)?c.me:name;
        if(receiver!==c.me&&["outfit","wash"].includes(action)&&!allowed(me,subject,false,body))
          return fail(UNAVAILABLE_INTERACTION_MSG);
        const person=asRecord(sheets[receiver]);
        const a=attireOfSheetGendered(person);
        const catalog=physicalCatalog(a,person,me,items,c.me,receiver);
        if(action==="wardrobe")return {result:{ok:true,catalog,attire:a,receiver}};
        const write=(attire:typeof a)=>({sheets:{...sheets,[receiver]:{...person,attire}},result:{ok:true,attire,receiver}});
        try{
          if(action==="outfit"){
            if(a.insertables?.length&&body.ids?.some?.((id:string)=>catalog.some(x=>x.itemId===id&&["underwear","bottom"].includes(x.slot))))return fail("请先取下器具");
            return write(outfit(a,catalog,body.ids,typeof body.preset==="string"?body.preset:undefined));
          }
          if(action==="wash")return write(cleanTrace(a,body.itemId||undefined));
          if(action==="wet"){
            if(receiver!==name)return fail("请先完成待选结算");
            if(!allowed(me,subject,isSelf,body))return fail(UNAVAILABLE_INTERACTION_MSG);
            return write(recordTrace(a,"lick",body.itemId||undefined,[c.me,name],c.round,body.point));
          }
          if(!pending||pending.subject!==name||pending.id!==body.ticket||!allowed(me,subject,isSelf,body))return fail("这次选择已处理，请刷新");
          if(!Object.hasOwn(places,body.place))return fail("请在五项中选择");
          const attire=recordTrace(a,body.place,body.itemId||undefined,[c.me,name],c.round);
          const source=asRecord(sheets[pending.actor]);
          const male=normalizeTrainingState(source.trainingState,source.relationState?.axes);
          const female=normalizeTrainingState(person.trainingState,person.relationState?.axes);
          const inside=body.place==="inside";
          const next=inside?applyPhysiology(female,{round:c.round,actionId:pending.button,actorGender:"male",targetGender:"female",
            partner:pending.actor,target:receiver,climax:false,released:true,confirmedInside:true}).state:female;
          const result:AnyRec={...sheets,[receiver]:{...person,attire,trainingState:next},
            [pending.actor]:{...source,trainingState:{...male,climaxGauge:0,climaxCount:male.climaxCount+1,refractoryRounds:2}}};
          delete result[c.me].pendingFinish;
          return {sheets:result,result:{ok:true,creampie:inside,notice:"已记录 · "+places[body.place as keyof typeof places]}};
        }catch(e){return fail(e instanceof Error?e.message:"未能应用更改")}
      });
      return NextResponse.json(saved.result,{status:saved.result?.ok?200:409});
    }

    // 自由鞭打和掌印只走当前地牢名单，不依赖正文同场判定，也不触发另一轮训练。
    if(action==="mark"){
      const items=Array.isArray(body.marks)?body.marks.slice(0,12):[];
      const hits=items.map(asRecord).filter(m=>(m.kind==="鞭痕" || m.kind==="掌印") && typeof m.part==="string" && m.part.trim() && markPoint(m.point));
      if(!hits.length || hits.length!==items.length) return NextResponse.json({ok:false,error:"缺少有效落点"},{status:400});
      const chapter=c.chapterId?await prisma.gameSagaChapter.findUnique({where:{id:c.chapterId},select:{index:true}}):null;
      const written=await stateWriter.updateSheets<AnyRec>(c.sagaId,({sheets})=>{
        const sheet=asRecord(sheets[name]);
        if(!Object.hasOwn(sheets,name)||(!isSelf && !sheet.relationState?.imprisoned))
          return {result:{ok:false,error:"目标不在地牢内"}};
        if(!allowed(asRecord(sheets[c.me]),sheet,isSelf,body))return {result:{ok:false,error:UNAVAILABLE_INTERACTION_MSG}};
        let attire=attireOfSheetGendered(sheet);
        const now=Date.now();
        for(const m of hits)attire=addAttireMark(attire,{kind:m.kind,part:m.part.trim().slice(0,12),point:markPoint(m.point)},now,chapter?.index??0).attire;
        return {sheets:{...sheets,[name]:{...sheet,attire,updatedAt:new Date(now).toISOString()}},result:{ok:true,marks:attire.marks}};
      });
      return NextResponse.json(written.result,{status:written.result?.ok?200:409});
    }

    // ── v3.89：确定性调教按钮（1ms 结算，零 LLM）──
    if (action === "train") {
      const buttonId = String(body.buttonId || "").trim();
      if (!buttonId) return NextResponse.json({ ok: false, error: "缺少 buttonId" }, { status: 400 });
      const out = await stateWriter.updateSession<AnyRec>(sessionId, async ({ ext, round }) => {
        const now = new Date().toISOString();
        const cons = normalizeConsequenceState((ext as AnyRec).consequences);
        const ownedProps = readOwnedProps(ext as AnyRec);
        const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
          const curSheet = asRecord((sheets as AnyRec)[name]);
          if (!isSelf && !curSheet?.relationState?.imprisoned) {
            return { result: { ok: false, error: `${name}不在地牢里——得先在正文里战胜对方掳走，或将其诱骗进来关押。` } };
          }
          const baseRs = asRecord(curSheet.relationState);
          const curTraining = normalizeTrainingState(curSheet.trainingState, baseRs.axes);
          // v3.92：真实性别与自调标记——自调绝不内射自己 / 不进入受孕分支；男体锁女性专属项目
          const actorSheet = asRecord((sheets as AnyRec)[c.me]);
          const actorGender = normalizeTrainingGender(actorSheet?.gender, "female");
          const targetGender = normalizeTrainingGender(curSheet?.gender, "female");
          // v3.93：施加者（玩家/女施主）自己的高潮值、体力、生命值也存在本人人物卡的 trainingState 里
          const actorTraining = normalizeTrainingState(actorSheet.trainingState, asRecord(actorSheet.relationState).axes);
          const preAttire = normalizeAttire(curSheet.attire || attireOfSheetGendered(curSheet));
          if(actorSheet.pendingFinish)return {result:{ok:false,error:"请先完成与"+actorSheet.pendingFinish.subject+"的待选结算"}};
          const intimate=TRAINING_BUTTONS.some(x=>x.id===buttonId&&x.tab==="sex")||["handjob","edge_stroke","footjob"].includes(buttonId);
          if(intimate&&(/rape/.test(buttonId)||!allowed(actorSheet,curSheet,isSelf,body)))return {result:{ok:false,error:UNAVAILABLE_INTERACTION_MSG}};
          const gearBlock=(!isSelf&&actorGender!==targetGender?
            pairBlock(buttonId,actorGender==="female"?attireOfSheetGendered(actorSheet):preAttire,
              actorGender==="male"?attireOfSheetGendered(actorSheet):preAttire):null)||trainingAccess(preAttire,buttonId);
          if(gearBlock) return {result:{ok:false,error:gearBlock}};
          const curBead = (preAttire.insertables || []).find((i) => i.where === "rear" && /珠|bead/i.test(String(i.name || "")));
          const currentBeadDepth = curBead ? Math.max(1, Math.min(5, Math.round(Number(curBead.depth) || 1))) : 0;
          const curWorldStats = asRecord(curSheet.worldStats);
          const curCorruption = Math.max(0, Math.min(100, Math.round(Number(curWorldStats.corruption) || 0)));
          const res = applyTrainingButton({
            deferFinish:true,
            state: curTraining,
            buttonId,
            actor: c.me,
            target: name,
            round,
            ownedItems: ownedProps,
            nowIso: now,
            actorGender,
            targetGender,
            isSelf,
            actorState: isSelf ? curTraining : actorTraining,
            currentBeadDepth,
            corruption: curCorruption,
            // v3.103：节奏层（不传时数值行为原样；游戏内统一启用）
            paceMode: true,
          });
          if (!res.ok) return { result: res };
          if(!isSelf && res.state.health<=30) {
            res.state.fainted=true; res.fainted=true; res.fixedReply="重伤昏迷，需要先救治。";
          }
          let nextAttire = buttonId==="bath"?cleanTrace(preAttire):preAttire;
          const reverse=actorGender==="female"&&targetGender==="male";
          const peak=!isSelf&&(reverse?res.climax:actorGender==="male"&&targetGender==="female"&&res.actorClimax);
          let pending:PendingFinish|undefined;
          if(peak&&res.actorState&&!res.fainted&&!res.actorFainted){
            if(!allowed(actorSheet,curSheet,false,body))return {result:{ok:false,error:UNAVAILABLE_INTERACTION_MSG}};
            pending={id:crypto.randomUUID(),subject:name,actor:reverse?name:c.me,receiver:reverse?c.me:name,button:buttonId,round};
            const male=reverse?res.state:res.actorState,previous=reverse?curTraining:actorTraining;
            male.climaxCount=previous.climaxCount;
            male.climaxGauge=100;
            male.refractoryRounds=previous.refractoryRounds;
            res.fixedReply="射精值已满，等待选择。";
            res.deltas=[];res.actorDeltas=[];res.pulse="none";
            if(reverse)res.climax=false;else res.actorClimax=false;
          }
          if (res.markLabel) {
            const marks = [...(nextAttire.marks || []), { label: res.markLabel, at: Date.now() }].slice(-ATTIRE_MARK_MAX);
            nextAttire = { ...nextAttire, marks };
          }
          // v3.90.0 / v3.96.0：确定性塞入/取出与拉珠多节 depth 同步到同一张 attire.insertables
          if (Array.isArray(res.insertablePatch) && res.insertablePatch.length > 0) {
            const at = Date.now();
            let insertables = [...(nextAttire.insertables || [])];
            for (const p of res.insertablePatch as Array<{ name: string; where: "rear" | "front" | "mouth"; depth?: number }>) {
              insertables = insertables.filter((i) => i.where !== p.where);
              insertables.push({ name: p.name, where: p.where, at, ...(p.depth != null ? { depth: p.depth } : {}) });
            }
            nextAttire = { ...nextAttire, insertables: insertables.slice(-6) };
          }
          if (res.removeInsertableItem) {
            const rm = res.removeInsertableItem;
            nextAttire = { ...nextAttire, insertables: (nextAttire.insertables || []).filter((i) => !(i.where === rm.where && i.name === rm.name)) };
          }
          if (res.removeInsertables) {
            nextAttire = { ...nextAttire, insertables: [] };
          }
          const nextWorldStats = res.corruptionDelta
            ? { ...curWorldStats, corruption: Math.max(0, Math.min(100, curCorruption + res.corruptionDelta)) }
            : curSheet.worldStats;
          // 同步关系轴（fear/desire/affection/trust）供全游戏共读
          const prevAxes = asRecord(baseRs.axes);
          const nextRs = {
            ...baseRs,
            axes: {
              affection: Number(prevAxes.affection) || 0,
              trust: Math.max(0, Math.min(100, res.state.taming)),
              desire: Number(prevAxes.desire) || 0,
              fear: res.state.fear,
            },
            history: [
              ...(Array.isArray(baseRs.history) ? baseRs.history : []),
              { at: now, kind: `train:${buttonId}`, text: res.capsuleLine, deltas: {} },
            ].slice(-8),
            updatedAt: now,
          };
          const nextSheets: AnyRec = {
            ...(sheets as AnyRec),
            [name]: { ...curSheet, name, trainingState: res.state, attire: nextAttire, relationState: nextRs, ...(nextWorldStats ? { worldStats: nextWorldStats } : {}), updatedAt: now },
          };
          if (!isSelf && res.actorState && (sheets as AnyRec)[c.me]) {
            nextSheets[c.me] = { ...actorSheet, name: c.me, trainingState: res.actorState, updatedAt: now };
          }
          if(pending)nextSheets[c.me].pendingFinish=pending;
          return { sheets: nextSheets, result: { ...res, pending, sheets: nextSheets, attire: nextAttire } };
        });
        const res = written.result;
        if (!res?.ok) return { result: res };
        saveCapsule({
          sagaId: c.sagaId,
          sessionId,
          venue: "dungeon",
          round,
          actor: c.me,
          target: name,
          action: buttonId,
          detail: `${res.fixedReply}${res.ruleBreach ? ` | ${res.ruleBreach}` : ""}`,
summary: res.capsuleLine,
visibility: res.publicEvent ? "public" : "secret",
knownBy: [c.me, name],
}, { tiers: memoryTiersOf((res.sheets || {}) as AnyRec, c.me) });

        // 战录升级（v3.92）：暗牢调教也进战录——一场 = 一名对象 × 当前故事轮次，
        // 每次确定性按钮结算追加一轮（零 LLM）。私密事 exposure=secret，只当事人知道；
        // publicEvent（示众）才写成人人皆知。胶囊与认知已由上面的 saveCapsule/appendEvent 落过，
        // 这里标 factsSettledAt 防止其它入口重复落事实。
        try {
          // 同轮公开事件分开存，不能把此前的私密记录一并公开。
          const battleId = `dun_${name}_${round}${res.publicEvent?"_public":""}`;
          const existing=await getBattle(c.sagaId,battleId);
          const key=existing?.exposure==="public"&&!res.publicEvent?battleId+"_private":battleId;
          const prev=key===battleId?existing:await getBattle(c.sagaId,key);
          const btnLabel = TRAINING_BUTTONS.find((b) => b.id === buttonId)?.label || buttonId;
          const move: BattleMove = {
            actor: c.me,
            target: name,
            side: "left",
            move: btnLabel,
            moveType: "other",
            text: String(res.fixedReply || res.capsuleLine || btnLabel).slice(0, 500),
            ...(res.climax ? { tier: "critical_success" as const } : res.fainted ? { tier: "critical_fail" as const } : {}),
            effects: {
              ...(res.deltas && typeof res.deltas === "object" ? { deltas: res.deltas } : {}),
              climax: Boolean(res.climax),
              pulse: res.pulse || "none",
              ...(res.markLabel ? { mark: res.markLabel } : {}),
              ...(res.ruleBreach ? { ruleBreach: res.ruleBreach } : {}),
              ...(res.fainted ? { fainted: true } : {}),
            },
          };
          const brow: BattleRound = {
            index: (prev?.rounds?.length || 0) + 1,
            moves: [move],
            narration: String(res.capsuleLine || res.fixedReply || btnLabel).slice(0, 2200),
            ...(res.ruleBreach ? { events: [String(res.ruleBreach)] } : {}),
            atRound: round,
            label: btnLabel,
            atMs: Date.now(),
          };
          const atMs = Date.now();
          const rec: BattleRecord = prev
            ? { ...prev, rounds: [...prev.rounds, brow], updatedAt: atMs }
            : {
                id: key,
                sagaId: c.sagaId,
                title: isSelf ? `暗牢调教 · ${name} 自调` : `暗牢调教 · ${c.me} 对 ${name}`,
                mode: "battle",
                venue: "dungeon",
                exposure: res.publicEvent ? "public" : "secret",
                knownBy: res.publicEvent ? [BATTLE_PUBLIC] : [c.me, name].filter(Boolean),
                left: [c.me],
                right: [name],
                hp: {},
                maxHp: {},
                rounds: [brow],
                status: "finished",
                result: res.publicEvent ? "暗牢里当众示众的一场调教" : "暗牢里的一段调教",
                triggerRound: round,
                sessionId,
                factsSettledAt: atMs,
                createdAt: atMs,
                updatedAt: atMs,
              };
          await saveBattle(c.sagaId, rec);
        } catch { /* 战录落盘失败不影响调教结算 */ }

        let nextEvents = appendEvent((ext as AnyRec).npcEvents, {
          line: res.capsuleLine,
          kind: res.publicEvent ? "witness" : (isSelf ? "pose" : "deed"),
          who: Array.from(new Set([c.me, name])).filter(Boolean),
          knownBy: Array.from(new Set([c.me, name])).filter(Boolean),
          round,
          weight: "notable",
          turnId: null,
          source: "panel",
          action: buttonId,
          target: name,
          outcome: res.capsuleLine,
        });
        if (res.publicEvent) {
          nextEvents = appendEvent(nextEvents, {
            line: res.publicEvent,
            kind: "rumor",
            who: [c.me, name],
            knownBy: [c.me, name],
            round,
            weight: "notable",
            turnId: null,
            source: "panel",
            action: buttonId,
            target: name,
            outcome: res.publicEvent,
          });
        }
        const selfRaw = buildSelfDungeonView(c.me, res.sheets[c.me], cons.dungeon);
        const prisonersRaw = listPrisoners(cons.dungeon, res.sheets);
        return {
          patch: { npcEvents: nextEvents },
          result: {
            ok: true,
            me: c.me,
            self: selfRaw ? attachTraining(selfRaw, res.sheets) : null,
            prisoners: prisonersRaw.map((p) => attachTraining(p, res.sheets)),
            reply: res.fixedReply,
            pending:res.pending,
            deltas: res.deltas,
            climax: res.climax,
            pulse: res.pulse,
            ruleBreach: res.ruleBreach,
            publicEvent: res.publicEvent,
            capsuleLine: res.capsuleLine,
            // v3.92：确定性结算的生理字段原样回给状态栏 / 即时反馈（此前只入库未回传，前端永远看不到）
            fainted: Boolean(res.fainted),
            creampie: Boolean(res.creampie),
            ...(res.pregnancyNotice ? { pregnancyNotice: res.pregnancyNotice } : {}),
            // v3.93：施加者自己的高潮/射精值、体力与昏倒同步回传（前端展示双方状态条）
            actorClimax: Boolean(res.actorClimax),
            actorFainted: Boolean(res.actorFainted),
            actorDeltas: Array.isArray(res.actorDeltas) ? res.actorDeltas : [],
            ownedProps,
          },
        };
      });
      const result = out.result || { ok: false, error: "调教失败" };
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    // ── v3.89：开关持续规则条款 ──
    if (action === "toggle_rule") {
      const ruleId = String(body.ruleId || "").trim() as RuleId;
      if (!RULE_DEFS.some((r) => r.id === ruleId)) return NextResponse.json({ ok: false, error: "未知规则" }, { status: 400 });
      const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
        const curSheet = asRecord((sheets as AnyRec)[name]);
        const curSt = normalizeTrainingState(curSheet.trainingState, curSheet.relationState?.axes);
        const has = curSt.rules.includes(ruleId);
        const nextRules = has ? curSt.rules.filter((x) => x !== ruleId) : [...curSt.rules, ruleId];
        const nextSt = { ...curSt, rules: nextRules };
        return {
          sheets: { ...(sheets as AnyRec), [name]: { ...curSheet, name, trainingState: nextSt } },
          result: { ok: true, training: nextSt, ruleId, enabled: !has },
        };
      });
      return NextResponse.json(written.result);
    }

    // ── v3.89：分配石室工作 ──
    if (action === "set_work") {
      const work = String(body.work || "").trim() as WorkId;
      if (!WORK_DEFS.some((w) => w.id === work)) return NextResponse.json({ ok: false, error: "未知工作" }, { status: 400 });
      const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
        const curSheet = asRecord((sheets as AnyRec)[name]);
        const curSt = normalizeTrainingState(curSheet.trainingState, curSheet.relationState?.axes);
        const nextSt = { ...curSt, work };
        return {
          sheets: { ...(sheets as AnyRec), [name]: { ...curSheet, name, trainingState: nextSt } },
          result: { ok: true, training: nextSt, output: calcWorkOutput(nextSt) },
        };
      });
      return NextResponse.json(written.result);
    }

    // ── v3.103：按口供去查证（LLM 裁定真伪与收益；物品进主线背包、钱进钱囊、地点进地图、中伏伤身全部真实落账）──
    if (action === "depart_intel" || action === "pursue_intel") {
      const clueId = String(body.clueId || "").trim();
      if (!clueId) return NextResponse.json({ ok: false, error: "缺少要查证的口供。" }, { status: 400 });
      const out = await stateWriter.updateSession<AnyRec>(sessionId, async ({ ext, round, items, stateId }) => {
        const read = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
          const sheet = asRecord((sheets as AnyRec)[name]);
          const st = normalizeTrainingState(sheet?.trainingState, asRecord(sheet?.relationState).axes);
          return { result: { sheet, sheets, clues: st.interrogation?.clues || [] } };
        });
        const sheet = asRecord(read.result.sheet);
        const clues = (Array.isArray(read.result.clues) ? read.result.clues : []) as IntelClue[];
        const clue = clues.find((x) => x.id === clueId);
        if (!clue) return { result: { ok: false, error: "没有这条口供。" } };
        if (clue.verdict !== "unverified") return { result: { ok: false, error: "这条口供已经查证过了。" } };
        const econ = normalizeEconomy((ext as AnyRec).economy);
        const places = normalizePlaces((ext as AnyRec).places);
        // 行旅途中 current 可能仍为出发地。只有实际停靠才可原地寻找，不能覆盖原行程。
        if (activeStreet(read.result.sheets, sessionId))
          return {result:{ok:false,error:"请先结束示众。"}};
        if (!readyToTravel(read.result.sheets[c.me]))
          return {result:{ok:false,error:"你现在无法出发或寻找，请先恢复行动能力。"}};
        const travel = trailStatus(ext.journey,places.current);
        if (travel.onRoad || (action==="depart_intel" && travel.travelling))
          return { result: { ok: false, error: "尚有行程未结束，请先完成行程或在目的地停靠后寻找。" } };
        if (isSelf || (!sheet.relationState?.imprisoned && !(sheet.relationState?.dead && sheet.dungeonWorld?.session===sessionId)))
          return { result:{ok:false,error:"本局没有这条口供。"} };
        const available = intelParty(ext,read.result.sheets,c.me);
        const here = places.current || "地牢";
        const destination = cluePlace(clue,places,read.result.sheets);
        if (!destination) return {result:{ok:false,error:"地点还不明确，请先追问具体地名。"}};

        // 在会话、人物卡两把现有写锁内提交。模型请求始终在数据库事务之外。
        async function commitIntel(sheets:AnyRec, patch:AnyRec, inventory?:AnyRec[]) {
          await prisma.$transaction(async tx => {
            const live = await tx.gameSession.findUniqueOrThrow({where:{id:sessionId},select:{extensions:true,currentRound:true,sagaId:true}});
            const saga = await tx.gameSaga.findUniqueOrThrow({where:{id:c.sagaId},select:{characterSheets:true}});
            if (live.sagaId !== c.sagaId || live.currentRound !== round ||
                JSON.stringify(parseExtensions(live.extensions)) !== JSON.stringify(ext) ||
                JSON.stringify(saga.characterSheets) !== JSON.stringify(read.result.sheets))
              throw new StateWriteError("人物或世界已变化，请刷新后重试。",409);
            if (inventory && stateId) {
              const row = await tx.gameState.findFirst({where:{sessionId},orderBy:{round:"desc"},select:{id:true,items:true}});
              if (row?.id !== stateId || JSON.stringify(row.items) !== JSON.stringify(items))
                throw new StateWriteError("行囊已经变化，请重新寻找。",409);
              await tx.gameState.update({where:{id:stateId},data:{items:inventory}});
            }
            await tx.gameSaga.update({where:{id:c.sagaId},data:{characterSheets:sheets}});
            await tx.gameSession.update({where:{id:sessionId},data:{extensions:mergeExtensions(live.extensions,patch) as AnyRec}});
          });
        }

        if (action === "depart_intel") {
          const party = chooseParty(body.party,available);
          if (!party) return {result:{ok:false,error:"同行人不在队伍中或无法出行。"}};
          if (!checkSearch(clue.trip,sessionId,places.current,available))
            return {result:{ok:false,error:"已抵达，请直接寻找。"}};
          const walked = travelTo(places, destination, round);
          const trip = {session:sessionId,origin:here,destination:walked.to,party};
          const status = await stateWriter.updateSheets<AnyRec>(c.sagaId, async ({sheets}) => {
            const st = normalizeTrainingState(sheet.trainingState,sheet.relationState.axes);
            const target = st.interrogation?.clues.find(item => item.id === clueId);
            if (!target) return { result:{ok:false,error:"这条口供已失效。"} };
            target.trip = trip;
            const next = {...sheets,[name]:{...sheet,trainingState:st}};
            const label = party.length ? "与"+party.join("、")+"同行" : "独行";
            const line = `${c.me}${label}，从「${here}」抵达「${walked.to}」，准备寻找「${clue.topic}」。`;
            const npcEvents = appendEvent(ext.npcEvents,{line,kind:"deed",who:[c.me,...party],knownBy:[c.me,...party],
              round,weight:"notable",turnId:null,source:"panel",action:"dungeon:depart_intel",target:name,outcome:label});
            await commitIntel(next,{places:walked.moved ? walked.next : places,npcEvents});
            return {result:{ok:true,notice:"已到场，点击寻找。",reply:line,place: walked.to, placeFrom: walked.from,party}};
          });
          return { result:status.result };
        }
        const blocked = checkSearch(clue.trip,sessionId,places.current,available);
        if (blocked || clue.trip?.destination !== destination)
          return {result:{ok:false,error:blocked || "口供地点已变化，请重新出发。"}};
        const party = clue.trip.party;
        const prompt = buildPursuePrompt({
          actor: c.me, target: name, clue, round, profile: interrogationProfileOf(sheet, name),
          world: {
            place: places.current || "地牢",
            knownPlaces: places.known,
            items: (Array.isArray(items) ? items : []).slice(0, 20).map((i: AnyRec) => `${i?.name || "?"}×${Number(i?.quantity) || 1}`),
            townProps: readOwnedProps(ext as AnyRec),
            wallet: `${econ.wallet.amount} ${econ.wallet.currency}`,
          },
        });
        let raw = "";
        try {
          raw = await completeText(prompt.system, prompt.user, { temperature: 0.65, maxTokens: 760, json: true });
        } catch (e) {
          return { result: { ok: false, error: intelError(e) } };
        }
        const outcome = parsePursueReply(raw);
        if (!outcome) return { result: { ok: false, error: "推演回执读不出来（模型没有按约定给出 JSON）——再试一次。" } };

        if (clue.reality?.startsWith("【明确编造】") && outcome.verdict==="confirmed")
          return {result:{ok:false,error:"推演与已记录的事实冲突，本次未结算。请重新寻找。"}};
        if (outcome.place && resolvePlaceName(places,outcome.place).name !== here)
          return {result:{ok:false,error:"推演返回的地点与现场不符，请重新寻找。"}};
        if (outcome.gains.items.length && !stateId)
          return {result:{ok:false,error:"本局还没有行囊记录，请先完成开局再寻找。"}};
        outcome.gains.places = [...new Set(outcome.gains.places.map(p => cleanPlaceName(p)))]
          .filter(p => acceptPlaceName(p,new Set(Object.keys(read.result.sheets))) && !places.known.includes(p));
        // 物品先算好（只在 confirmed 时给）：写进主线当前回合的真实背包 items
        const baseItems: AnyRec[] = Array.isArray(items) ? items.map((i) => ({ ...(i as AnyRec) })) : [];
        const nextItems: AnyRec[] = [...baseItems];
        const gainedItems: Array<{ name: string; quantity: number }> = [];
        if (outcome.verdict === "confirmed") {
          for (const nm of outcome.gains.items) {
            const idx = nextItems.findIndex((i) => i && (!i.owner || i.owner === c.me) && String(i.name) === nm);
            if (idx >= 0) {
              nextItems[idx] = { ...nextItems[idx], quantity: (Number(nextItems[idx].quantity) || 1) + 1 };
            } else {
              nextItems.push({
                name: nm, quantity: 1, category: "other",
                source: `地牢口供「${clue.topic}」查证所得`, acquiredRound: round, owner: c.me,
                custom: true, from: name, fromRound: round,
              });
            }
            gainedItems.push({ name: nm, quantity: 1 });
          }
        }
        const gotItems = gainedItems.length > 0;
        const now = new Date().toISOString();
        // 真实过账：钱进钱囊 / 新地点进地图（只有 confirmed 才有）
        let nextEcon = econ;
        let grantedPlaces: string[] = [];
        if (outcome.verdict === "confirmed") {
          if (outcome.gains.money > 0) nextEcon = { ...econ, wallet: { ...econ.wallet, amount: Math.max(0, Math.round(econ.wallet.amount + outcome.gains.money)) } };
          grantedPlaces = outcome.gains.places.map((p) => cleanPlaceName(p)).filter(Boolean).filter((p) => !places.known.includes(p));
        }
        let nextPlaces = places;
        for (const g of grantedPlaces) nextPlaces = registerPlace(nextPlaces, g);
        const nextEvents = appendEvent((ext as AnyRec).npcEvents, {
          line: `查证口供「${clue.topic}」（从${name}嘴里问出）：在「${here}」${party.length ? "与"+party.join("、")+"共同寻找" : "独自寻找"}，${outcome.verdict === "confirmed" ? "属实" : outcome.verdict === "trap" ? "是饵，中了埋伏" : "落空"}｜${outcome.narration.slice(0, 130)}`.slice(0, 290),
          kind: "deed", who: [c.me, ...party], knownBy: [c.me, ...party], round, weight: "notable", turnId: null,
          source: "panel", action: "dungeon:pursue_intel", target: name, outcome: outcome.verdict,
        });
        const patch: Record<string, unknown> = { npcEvents: nextEvents, places: nextPlaces };
        if (outcome.verdict === "confirmed") patch.economy = nextEcon;
        const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, async ({ sheets }) => {
          const cur = asRecord((sheets as AnyRec)[name]);
          const curSt = normalizeTrainingState(cur.trainingState, asRecord(cur.relationState).axes);
          const settled = settleClue(curSt, clueId, outcome);
          if (!settled.ok) return { result: settled };
          const nextSheets: AnyRec = { ...(sheets as AnyRec), [name]: { ...cur, name, trainingState: settled.state, updatedAt: now } };
          const actorDamage: string[] = [];
          if (outcome.verdict !== "confirmed") {
            const actorSheet = asRecord((nextSheets as AnyRec)[c.me]);
            if (actorSheet && Object.keys(actorSheet).length > 0) {
              const aSt = normalizeTrainingState(actorSheet.trainingState, asRecord(actorSheet.relationState).axes);
              const dh = outcome.verdict === "trap" ? 10 : 4;
              const ds = outcome.verdict === "trap" ? 10 : 6;
              aSt.health = Math.max(0, aSt.health - dh);
              aSt.stamina = Math.max(0, aSt.stamina - ds);
              nextSheets[c.me] = { ...actorSheet, name: c.me, trainingState: aSt, updatedAt: now };
              actorDamage.push(`你的生命值-${dh}`, `你的体力-${ds}`);
            }
          }
          await commitIntel(nextSheets,patch,gotItems ? nextItems : undefined);
          return { result: { ...settled, sheets: nextSheets, actorDamage } };
        });
        const res = written.result;
        if (!res?.ok) return { result: res };

        saveCapsule({
          sagaId: c.sagaId, sessionId, venue: "dungeon", round, actor: c.me, target: name,
          action: "pursue_intel",
          detail: `口供「${clue.topic}」${clue.claim} → ${outcome.narration.slice(0, 260)}`,
          summary: `查证${name}的口供「${clue.topic}」：在「${here}」${party.length ? "与"+party.join("、")+"同行" : "独行"}，${outcome.verdict === "confirmed" ? "属实兑现" : outcome.verdict === "trap" ? "中了埋伏" : "落空"}${gotItems ? `，得 ${gainedItems.map((g) => g.name).join("、")}` : ""}${outcome.verdict === "confirmed" && outcome.gains.money ? `，进账 ${outcome.gains.money}` : ""}`.slice(0, 110),
          visibility: "secret", knownBy: [c.me, ...party],
        }, { tiers: memoryTiersOf((res.sheets || {}) as AnyRec, c.me) });
        return {
          result: {
            ok: true, reply: outcome.narration, verdict: outcome.verdict,
            place: here, party,
            gains: { items: gainedItems.map((g) => g.name), money: outcome.verdict === "confirmed" ? outcome.gains.money : 0, places: grantedPlaces },
            // 只有真实写进 GameState 背包的才算「入包」；没有当前回合状态行时不虚报
            itemsGained: stateId ? gainedItems : [], actorDamage: res.actorDamage || [],
            deltas: [...(res.actorDamage || [])], pulse: outcome.verdict === "confirmed" ? "none" : "hit",
            clue: res.clue ? publicClue(res.clue) : null,
          },
        };
      });
      const result = out.result || { ok: false, error: "查证未成" };
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    // ── v3.91：自由聊天推演（LLM 说人话，数值/上限由确定性分析器结算）──
    if (action === "chat" || action === "free_chat") {
      const message = String(body.text || "").trim().slice(0, 160);
      if (!message) return NextResponse.json({ ok: false, error: "先对她说点什么。" }, { status: 400 });
      const hidden = !isSelf && wearingMarketMask(c.ext,c.sheets,c.me,c.me);
      const witness = witnessView(c.me, hidden);
      const text = witness.line(message, "（蒙面人低声说了几句。）");
      const curSheet0 = asRecord(c.sheets[name]);
      if (!isSelf && !curSheet0?.relationState?.imprisoned) return NextResponse.json({ ok: false, error: `${name}不在地牢里——得先在正文里战胜对方掳走，或将其诱骗进来关押。` }, { status: 400 });
      const sceneBefore=recordFor(curSheet0.dungeonWorld,sessionId);
      if(!isSelf && ((curSheet0.dungeonWorld?.session && curSheet0.dungeonWorld.session!==sessionId) ||
        (body.revision!==undefined && body.revision!==sceneBefore.revision)))
        return NextResponse.json({ok:false,error:"交谈现场已变化，请刷新。"},{status:409});
      const recentActions=sceneBefore.turns.filter(t=>Array.isArray(t.discipline) &&
        t.discipline.length>0 && t.discipline.every(isDisciplineAction)).slice(-3);
      const memories=recentActions.map(t=>witness.line(t.action+" · "+t.reply.slice(0,220))).filter(Boolean);
      const curTraining0 = normalizeTrainingState(curSheet0.trainingState, asRecord(curSheet0.relationState).axes);
      const actorSheet0 = asRecord((c.sheets as AnyRec)[c.me]);
      const actorGender0 = normalizeTrainingGender(actorSheet0?.gender, "female");
      const targetGender0 = normalizeTrainingGender(curSheet0?.gender, "female");
      if (curTraining0.fainted) {
        const who0 = trainingPronoun(targetGender0);
        return NextResponse.json({ ok: false, error: isSelf ? "你已经昏倒，听不进话——先洗浴休整醒来。" : `${who0}已昏倒，听不进话——先洗浴休整让${who0}醒来。` }, { status: 400 });
      }
      let replyOverride = "";
      const recent=markDetails(attireOfSheetGendered(curSheet0))
          .filter(m=>["掌印","鞭痕"].includes(m.kind) && /^[左右前后臀臂腿足手颈部外阴肛周腹胸背小头面大]{1,6}$/.test(m.part))
          .sort((a,b)=>b.at-a.at).slice(0,5);
      try {
        const state = hidden ? {
          ...curTraining0,
          chatLog: curTraining0.chatLog.filter(m => witness.visible(m.text)),
          customRules: curTraining0.customRules.filter(witness.visible),
        } : curTraining0;
        const p = buildDungeonChatPrompt({ actor: witness.actor, target: name, text, state, round: c.round, targetGender: targetGender0, isSelf, recent });
        const scene = witness.line(memoryContext(name,attireOfSheetGendered(curSheet0)));
        const system = [p.system, witness.rule].filter(Boolean).join("\n");
        const memory=memories.length?"你刚经历的动作与当时的回应，按先后排列。只作回忆，不重复执行。\n"+memories.join("\n"):"";
        const raw = await completeText(system, [p.user,scene,memory].filter(Boolean).join("\n"), { temperature: 0.85, maxTokens: 140 }).catch(() => "");
        replyOverride = witness.line(cleanDungeonReaction(raw, ""));
      } catch { replyOverride = ""; }
      const last=recent[0];
      const recalling=/(?:刚才|刚刚|方才|之前|还记得).*(?:什么|怎么|哪|记得|忘了|经过)/u.test(message);
      const phrases={slap:"挨了耳光",spank:"挨了掌责",stand:"被罚站",kneel:"被罚跪"};
      const recall=recalling && recentActions.length
        ? "我记得，"+recentActions.map(t=>[...new Set(t.discipline)].map(id=>phrases[id]).join("，又")).join("，后来又")+"。"
        : "";
      const localResponse=body.impactFeedback===true && last
        ? last.grade==="heavy" ? "我的"+last.part+"还疼，先停一下。" : "刚才是"+last.part+"，"+(last.count>1?"这几下都在同一处。":"现在还有一点感觉。")
        : recall;
      const out = await stateWriter.updateSession<AnyRec>(sessionId, async ({ ext, round }) => {
        if (hidden !== (!isSelf && wearingMarketMask(ext,c.sheets,c.me,c.me))) {
          return { result: { ok: false, error: "面具状态已变化，请重试。" } };
        }
        const now = new Date().toISOString();
        const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
          const sheet = asRecord((sheets as AnyRec)[name]);
          if (!isSelf && !sheet?.relationState?.imprisoned) {
            return { result: { ok: false, error: `${name}不在地牢里——得先在正文里战胜对方掳走，或将其诱骗进来关押。` } };
          }
          if(!isSelf && (sheet.dead || sheet.relationState?.dead || activeStreet(sheets,sessionId) ||
            (sheet.dungeonWorld?.session && sheet.dungeonWorld.session!==sessionId) ||
            recordFor(sheet.dungeonWorld,sessionId).revision!==sceneBefore.revision))
            return {result:{ok:false,error:"交谈现场已变化，旧回应未写入。"}};
          const baseRs = asRecord(sheet.relationState);
          const curTraining = normalizeTrainingState(sheet.trainingState, baseRs.axes);
          // 隐去涉及实名的称谓，保留规矩数量，避免改变日常数值结算。
          const state = hidden ? {
            ...curTraining,
            customRules: curTraining.customRules.map(rule => witness.line(rule)),
          } : curTraining;
          const res = applyFreeChat({
            state, text, actor: witness.actor, target: name, round, nowIso: now,
            actorGender: actorGender0, targetGender: targetGender0, isSelf,
            ...(replyOverride || localResponse ? { replyOverride:replyOverride||localResponse } : {}),
          });
          if (!res.ok) return { result: res };
          if (hidden) res.state.customRules = curTraining.customRules;
          const prevAxes = asRecord(baseRs.axes);
          const nextRs = {
            ...baseRs,
            axes: {
              affection: Number(prevAxes.affection) || 0,
              trust: Math.max(0, Math.min(100, res.state.taming)),
              desire: Number(prevAxes.desire) || 0,
              fear: res.state.fear,
            },
            history: [
              ...(Array.isArray(baseRs.history) ? baseRs.history : []),
              { at: now, kind: "chat:free", text: res.capsuleLine, deltas: {} },
            ].slice(-8),
            updatedAt: now,
          };
          const nextSheets = {
            ...(sheets as AnyRec),
            [name]: { ...sheet, name, trainingState: res.state, relationState: nextRs, updatedAt: now },
          };
          return { sheets: nextSheets, result: { ...res, sheets: nextSheets } };
        });
        const res = written.result;
        if (!res?.ok) return { result: res };
        saveCapsule({
          sagaId: c.sagaId,
          sessionId,
          venue: "dungeon",
          round,
          actor: witness.actor,
          target: name,
          action: "chat",
          detail: `${text} → ${String(res.fixedReply || "").slice(0, 220)}${res.ruleBreach ? ` | ${res.ruleBreach}` : ""}`,
summary: res.capsuleLine,
visibility: "secret",
knownBy: [c.me, name],
}, { tiers: memoryTiersOf((res.sheets || {}) as AnyRec, c.me) });
        const nextEvents = appendEvent((ext as AnyRec).npcEvents, {
          line: res.capsuleLine,
          kind: isSelf ? "pose" : "deed",
          who: Array.from(new Set([witness.actor, name])).filter(Boolean),
          knownBy: Array.from(new Set([c.me, name])).filter(Boolean),
          round,
          weight: "minor",
          turnId: null,
          source: "panel",
          action: "dungeon:chat",
          target: name,
          outcome: res.capsuleLine,
        });
        return {
          patch: { npcEvents: nextEvents },
          result: {
            ok: true,
            reply: res.fixedReply,
            replySource: replyOverride ? "model" : "local",
            deltas: res.deltas,
            climax: res.climax,
            pulse: res.pulse,
            ruleBreach: res.ruleBreach,
            fainted: res.fainted,
            pregnancyNotice: res.pregnancyNotice,
            capsuleLine: res.capsuleLine,
            budgetLeft: res.budgetLeft,
            spent: res.spent,
            chatLog: res.state.chatLog,
          },
        };
      });
      const result = out.result || { ok: false, error: "聊天未成" };
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    // ── v3.91：玩家自定义规矩（与固定规矩一起计入规则数平衡，并喂给聊天推演）──
    if (action === "set_custom_rules") {
      const rawIn = Array.isArray(body.customRules) ? body.customRules : [];
      if (rawIn.length > 8) return NextResponse.json({ ok: false, error: "自定义规矩最多 8 条。" }, { status: 400 });
      const customRules = normalizeCustomRules(rawIn);
      const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
        const curSheet = asRecord((sheets as AnyRec)[name]);
        if (!isSelf && !curSheet?.relationState?.imprisoned) {
          return { result: { ok: false, error: `${name}不在地牢里——得先在正文里战胜对方掳走，或将其诱骗进来关押。` } };
        }
        const curSt = normalizeTrainingState(curSheet.trainingState, curSheet.relationState?.axes);
        const nextSt = { ...curSt, customRules };
        return {
          sheets: { ...(sheets as AnyRec), [name]: { ...curSheet, name, trainingState: nextSt } },
          result: { ok: true, training: nextSt, customRules, notice: customRules.length ? `已记下 ${customRules.length} 条自定义规矩。` : "自定义规矩已清空。" },
        };
      });
      return NextResponse.json(written.result);
    }

    // ── v3.91：一键宽衣/穿衣（直接改同一份 attire，3D 粉偶的衣层随 worn/off 变化）──
    if (action === "set_dress") {
      const mode = body.mode === "piece" ? "piece" : body.mode === "nude" ? "nude" : "clothed";
      const CLOTH_SLOTS = ["armor", "outer", "top", "bottom", "intimate", "underwear", "hosiery", "shoes", "accessory"];
      const FALLBACK: Record<string, string> = { outer: "外袍", top: "月白束袖上衣", bottom: "同色下裙", shoes: "绣鞋" };
      const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
        const curSheet = asRecord((sheets as AnyRec)[name]);
        if (!isSelf && !curSheet?.relationState?.imprisoned) {
          return { result: { ok: false, error: `${name}不在地牢里——得先在正文里战胜对方掳走，或将其诱骗进来关押。` } };
        }
        const curAttire = normalizeAttire(curSheet.attire || attireOfSheetGendered(curSheet));
        const worn = asRecord(curAttire.worn);
        const off = asRecord(curAttire.off);
        if(mode==="piece"){
          const slot=CLOUD_SLOTS.find(k=>k===body.slot);
          const state=body.state;
          if(!slot || (state!=="off" && state!=="worn" && state!=="half") ||
            (state==="half"&&!["bottom","outer","top","intimate","underwear"].includes(slot))){
            return {result:{ok:false,error:"衣物或穿着状态无效。"}};
          }
          const item=asRecord(worn[slot]);
          const active=item.name&&item.state!=="off";
          if(curSheet.gender==="male" || (active?item.name:off[slot])!==CLOUD_SET[slot]){
            return {result:{ok:false,error:"请先在衣柜换上对应的云汐单件。"}};
          }
          worn[slot]={...item,slot,name:CLOUD_SET[slot],state};
          if(state==="off")off[slot]=CLOUD_SET[slot];
          else {
            if(!item.itemId&&curAttire.offIds?.[slot])worn[slot].itemId=curAttire.offIds[slot];
            delete off[slot];
          }
          const attire={...curAttire,worn,off};
          const notice=(state==="off"?"脱下":state==="half"?"半褪":"穿好")+CLOUD_SET[slot];
          return {sheets:{...sheets,[name]:{...curSheet,name,attire}},result:{ok:true,attire,notice}};
        }else if (mode === "nude") {
          for (const slot of CLOTH_SLOTS) {
            const w = asRecord(worn[slot]);
            if (w.name) {
              off[slot] = String(w.name);
              worn[slot] = { ...w, state: "off" };
            }
          }
          if (!off.accessory) off.accessory = "发饰";
        } else {
          for (const slot of CLOTH_SLOTS) {
            const nm = String(off[slot] || "").trim();
            if (nm && nm !== "发饰") {
              worn[slot] = { slot, name: nm, state: "worn",itemId:curAttire.offIds?.[slot as keyof typeof curAttire.worn] };
            }
            delete off[slot];
          }
          const active = (slot: string) => {
            const w = asRecord(worn[slot]);
            return Boolean(w.name) && w.state !== "off";
          };
          if (!active("armor") && !active("outer")) worn.outer = { slot: "outer", name: FALLBACK.outer, state: "worn" };
          if (!active("top") && !active("intimate")) worn.top = { slot: "top", name: FALLBACK.top, state: "worn" };
          if (!active("bottom") && !active("underwear")) worn.bottom = { slot: "bottom", name: FALLBACK.bottom, state: "worn" };
          if (!active("shoes")) worn.shoes = { slot: "shoes", name: FALLBACK.shoes, state: "worn" };
        }
        const nextAttire = { ...curAttire, worn, off } as typeof curAttire;
        return {
          sheets: { ...(sheets as AnyRec), [name]: { ...curSheet, name, attire: nextAttire } },
          result: { ok: true, attire: nextAttire, dressed: mode === "clothed", notice: mode === "nude" ? "衣衫尽褪，只剩赤裸。" : "衣衫重新穿好。" },
        };
      });
      return NextResponse.json(written.result);
    }

    // ── 原有 DungeonAct 兼容（pose / restraint / whip / release / kill ...）──
    if (!isDungeonAct(action)) return NextResponse.json({ ok: false, error: "不认识的处置。" }, { status: 400 });
    const out = await stateWriter.updateSession<AnyRec>(sessionId, async ({ ext, round }) => {
      const cons = normalizeConsequenceState((ext as AnyRec).consequences);
      const now = new Date().toISOString();
      const written = await stateWriter.updateSheets<AnyRec>(c.sagaId, ({ sheets }) => {
        const res = applyDungeonAction(cons, sheets as Record<string, unknown>, {
          actor: c.me,
          name,
          act: action,
          round,
          at: now,
          text: String(body.text || ""),
          confirm: body.confirm === true,
          ...(typeof body.pose === "string" ? { pose: body.pose } : {}),
          ...(typeof body.restraint === "string" ? { restraint: body.restraint } : {}),
        });
        return res.ok ? { sheets: res.sheets as typeof sheets, result: res } : { result: res };
      });
      const res = written.result;
      if (!res.ok || !res.relation) return { result: res };
      let reply = "";
      try {
        const prompt = buildDungeonReactionPrompt({ actor: c.me, name, act: action, relation: res.relation, lastLine: res.stockLine });
        const raw = await completeText(prompt.system, prompt.user, { temperature: 0.9, maxTokens: 180 }).catch(() => "");
        reply = cleanDungeonReaction(raw, res.stockLine);
      } catch { reply = res.stockLine; }
      if (!reply) reply = res.stockLine;
      let dungeon = res.consequences.dungeon;
      dungeon = { records: dungeon.records.map((r: DungeonRecord) => r.name === name && r.lastAct === action ? { ...r, lastLine: reply.slice(0, 240) } : r) };
      const consequences = { ...res.consequences, dungeon };
      const eventKind = ["bind", "dual", "whip", "wax", "spank", "humiliate", "kill"].includes(action) ? "betray" : "talk";
      const npcEvents = res.eventLine
        ? appendEvent((ext as AnyRec).npcEvents, {
            line: res.eventLine,
            kind: eventKind,
            who: [c.me, name],
            knownBy: [c.me, name],
            round,
            weight: "notable",
            turnId: null,
            source: "panel",
            action,
            target: name,
            outcome: res.eventLine,
          })
        : (ext as AnyRec).npcEvents;
      const patch: Record<string, unknown> = { consequences };
      if (res.eventLine) patch.npcEvents = npcEvents;
      const selfRaw = buildSelfDungeonView(c.me, res.sheets[c.me], dungeon);
      const prisonersRaw = listPrisoners(dungeon, res.sheets);
      const publicResult = {
        ok: true, me: c.me,
        self: selfRaw ? attachTraining(selfRaw, res.sheets) : null,
        action, name, reply, note: res.note, deltaWords: res.deltaWords, changed: res.changed,
        disposition: res.disposition, attire: res.attire || null, incident: res.incident || null,
        released: !!res.released, dead: !!res.dead,
        prisoners: prisonersRaw.map((p) => attachTraining(p, res.sheets)),
        attitude: deriveWorldAttitude(consequences.transgression),
        round, enforcement: consequences.encounters, raidInfo: ENCOUNTER_INFO,
        upkeep: consequences.upkeep, wallet: normalizeEconomy((ext as AnyRec).economy).wallet,
        ownedProps: readOwnedProps(ext as AnyRec),
      };
      return { patch, result: publicResult };
    });
    const result = out.result || { ok: false, error: "地牢处置失败" };
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e) {
    if (e instanceof StateWriteError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error("[dungeon] error:", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "地牢处置失败" }, { status: 500 });
  }
}
