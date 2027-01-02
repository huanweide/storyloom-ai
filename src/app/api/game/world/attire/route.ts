import {fittedLook} from "@/core/game/yunxi-fittings";
/**
 * 衣装与可见性（v3.45.0 P3 v2 · 玩法规则升级）
 *
 *   GET  /api/game/world/attire?sessionId=…&with=某人
 *     → 衣装视图 + 对此人可做什么的权限 + 口塞状态 + 我的背包（可穿上身的）
 *   POST { sessionId, with, action, slot?, name?, state?, where? }
 *     action: wear | state | remove | insert | pullout
 *
 * 斯瑞规则：
 *   - 不俘获（不满足关系/制服前提）不能动别人的衣装，顶多只能看着；
 *   - 扒下来的衣服就是我们的（进背包，来源标记原主）；
 *   - 不同人衣服不同（男女默认衣装区分）；
 *   - 衣装即装备界面（手持武器、从背包穿上）；
 *   - 塞入口中就说不了话（gag 分级，传音/当面说话都受影响）。
 *
 * 衣装存在人物卡 sheet.attire（跨章持久）；对他人衣装的改动记成 notable 事件。
 */
import { markPoint } from "@/core/game/attire";
import { availableTools, toolConflict, type WardrobeTool } from "@/core/game/wardrobe-tools";
import { insertionBlock } from "@/core/game/doll-equipment";
import { restraintId,ATTIRE_RESTRAINT_LABEL } from "@/core/game/attire";
import { isMouthGag } from "@/core/game/body-transition";
import { bodyActionBlock } from "@/core/game/body-state";
import { NextResponse } from "next/server";
import {personalAction,personalBlock,personalMoves,type PersonalMove} from "@/core/game/personal-action";
import {sexOf} from "@/core/game/yunxi";
import {visitView} from "@/core/game/town-visit";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/game-client";
import { mergeExtensions, parseExtensions, type GameExtensions } from "@/core/game/session-extensions";
import { appendEvent } from "@/core/game/world-memory";
import { stateWriter, StateWriteError } from "@/core/game/state-write";
import { canExecuteWorldAction } from "@/core/game/world-action";
import { deriveArousalSnapshot } from "@/core/game/world-status";
import { continueReactionSegments } from "@/core/game/reaction-continuity";
import { applyRelationDelta, attireRelationDelta, tickPressure, normalizeRelationState, relationView, seedRelationState } from "@/core/game/relation-state";
import { findLink } from "@/core/game/world-contacts";
import { playerRelationships } from "@/core/game/bond-stage";
import { buildNpcKnowledge, resolveTies, type ResolvedTies } from "@/core/game/interaction-context";
import { normalizeReputeBook, reputeLine, reputeOf } from "@/core/game/reputation";
import { seedTendencyBook, tendencyOfEntry } from "@/core/game/tendency";
import {
  effectiveAttirePermission,
  occasionFromPresent,
  willingnessFor,
  willingnessActing,
  willingnessSnapshot,
  withWillingnessTarget,
  type WillingnessOccasion,
  type WillingnessVerdict,
} from "@/core/game/willingness";
import { loadScene } from "@/lib/game-scene";
// v3.110.0：痕迹分级 / 合并 / 按节恢复 / 语义治疗（纯函数）
import { addAttireMark, healAttireMarksFromNarrative, tickAttireMarksBySection, treatAttireMarks, type MarkInput } from "@/core/game/mark-heal";
import { everydayAttire, isWorkshopId, regularBag, regularWear, physicalCatalog, updateLook } from "@/core/game/wardrobe-physical";
import { updateWornSheets } from "@/core/game/wardrobe-writer";
import type { GameItem } from "@/core/game/types";
import { CLOUD_SET, CLOUD_SLOTS } from "@/core/game/pink-layers";
import {eligible} from "@/core/game/wear-closet";
import {canParticipatePair,UNAVAILABLE_INTERACTION_MSG} from "@/core/game/participant-policy";
import {cleanTrace,recordTrace} from "@/core/game/wear-memory";
import { buildWardrobeView, mergeCustomIntoWardrobeView, mergeWardrobeOwned, normalizeCustomWardrobe, upsertCustomGarment } from "@/core/game/wardrobe";
import { autoOutfitImageEnabled } from "@/core/game/avatar-service";
import { generateGarmentImageFile, listGarmentImages } from "@/core/game/garment-image";
import { hydrateNpcProfile, isHighRealmNpc } from "@/core/game/npc-profile-seed";
import {
  ATTIRE_INSERTABLE_MAX,
  ATTIRE_MARK_MAX,
  ATTIRE_STATE_LABEL,
  ATTIRE_SLOT_IDS,
  ATTIRE_SLOTS,
  ATTIRE_LOOK_ONLY_MSG,
  ATTIRE_PERMISSION_LABEL,
  INSERT_WHERE_LABEL,
  attireContextLine,
  attireContinuitySnapshot,
  attireExposureOf,
  attireOfSheetGendered,
  attirePermissionFor,
  attireSpoil,
  buildAttireRefusalPrompt,
  buildAttireReactionPrompt,
  buildAttireSettlePrompt,
  stockAttireSettlement,
  WARDROBE_LIBRARY,
  WARDROBE_KIND_LABEL,
  canTouchInsertables,
  canTouchSlot,
  gagBlocksChat,
  gagOf,
  genderOfSheet,
  insertItem,
  parseAttireReaction,
  slotLabel,
  pulloutItem,
  removeSlot,
  setSlotState,
  stockAttireReaction,
  wearItem,
  type AttireInsertable,
  type AttireReaction,
  type AttireSlot,
  type AttireStateV,
} from "@/core/game/attire";

export const dynamic = "force-dynamic";

type AnyRec = Record<string, any>;

const VALID_SLOTS = new Set<string>(ATTIRE_SLOT_IDS);
const VALID_STATES = new Set<string>(["worn", "loose", "half", "off"]);
const VALID_WHERE = new Set<string>(["rear", "front", "mouth"]);

function loadSession(sessionId: string) {
  return prisma.gameSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      currentRound: true,
      status:true,
      extensions: true,
      // v3.110.0：痕迹按「节」自然恢复，需要知道此刻在第几节
      sagaChapterId: true,
      saga: { select: { id: true, characterSheets: true, playAsName: true, relations: true, sourceSnapshot: true } },
    },
  });
}

/** 最近一轮 GameState 的物品（背包） */
async function latestItems(sessionId: string): Promise<AnyRec[]> {
  const gs = await prisma.gameState.findFirst({
    where: { sessionId },
    orderBy: { round: "desc" },
    select: { items: true },
  });
  const items = (gs?.items as unknown) ?? [];
  return Array.isArray(items) ? (items as AnyRec[]) : [];
}

async function permissionFor(session: NonNullable<Awaited<ReturnType<typeof loadSession>>>, me: string, target: string, sheets: AnyRec, restrained: boolean) {
  return permissionIn(parseExtensions(session.extensions),me,target,restrained);
}

function permissionIn(ext:GameExtensions,me:string,target:string,restrained:boolean){
  const isSelf = target === me;
  const link = findLink(ext.links, me, target);
  const rows = playerRelationships({ playerName: me, links: ext.links, events: ext.npcEvents });
  const row = rows.find((r) => r.name === target);
  const perm = attirePermissionFor({
    isSelf,
    restrained,
    bondKind: link?.bond ?? null,
    stage: row?.stage ?? null,
    score: row?.score ?? 0,
  });
  return { perm, ext, link, row, isSelf };
}

/** v3.59.0：此刻的场合——靠场景层的在场名单推（拿不到就按「不辨场合」，绝不误判成独处） */
async function occasionFor(sessionId: string, me: string, target: string): Promise<WillingnessOccasion> {
  try {
    const { scene } = await loadScene(sessionId);
    return occasionFromPresent((scene?.present || []) as string[], me, target);
  } catch {
    return "unknown";
  }
}

/** v3.59.1：世界快照里的人物（按名取）——补人物卡的来历、以及「她与玩家」的关系栏原话 */
function snapshotPeople(raw: unknown): Record<string, AnyRec> {
  try {
    const snap = typeof raw === "string" ? JSON.parse(raw) : raw;
    const chars = (snap as AnyRec)?.characters;
    if (!Array.isArray(chars)) return {};
    const out: Record<string, AnyRec> = {};
    for (const c of chars) if (c && typeof c === "object" && (c as AnyRec).name) out[String((c as AnyRec).name)] = c as AnyRec;
    return out;
  } catch { return {}; }
}

/** v3.59.0：她的意愿 = 情分（名分 / 阶段 / 累计分） × 本性（声望簿，没回执的从人物卡初判） × 场合
 *  v3.59.1：情分改由 resolveTies 收拢——人物卡写明的名分（护卫 / 挚友 / 夫妻…）、没有 link 但真有过往的来往折算、聊出来的好感都算数，不再一律当「未识」。 */
function willingnessOf(input: {
  isSelf: boolean;
  restrained: boolean;
  ties: ResolvedTies;
  ext: AnyRec;
  sheets: AnyRec;
  target: string;
  occasion: WillingnessOccasion;
}): WillingnessVerdict {
  let tendency: ReturnType<typeof tendencyOfEntry> | undefined;
  try {
    const book = seedTendencyBook(normalizeReputeBook(input.ext?.repute), input.sheets);
    tendency = tendencyOfEntry(reputeOf(book, input.target));
  } catch { /* 本性拿不到就按中性算，不拖垮操作 */ }
  return willingnessFor({
    isSelf: input.isSelf,
    restrained: input.restrained,
    bondKind: input.ties.bondKind,
    stage: input.ties.stage,
    score: input.ties.score,
    affinity: input.ties.affinity,
    tendency,
    occasion: input.occasion,
  });
}

/** 身上已捆着（绳缚 / 枷 / 镣铐等）—— 与 body 传来的 restrained 一起算「被制住」 */
function boundByRestraints(attire: AnyRec | undefined | null): boolean {
  return Array.isArray(attire?.restraints) && attire.restraints.length > 0;
}

// v3.59.1：关系口径改由 resolveTies / RELATION_LABEL 统一给出（含护卫 / 挚友 / 主仆），不再在路由里另抄一份映射

function personalScene(ext:GameExtensions,me:string,sheets:AnyRec,scene:{present?:unknown;place?:string},items:AnyRec[]){
  const view=ext.townVisit ? visitView(ext,me,sheets,items as Parameters<typeof visitView>[3]) : null;
  const place=view?.place || scene.place || "此地";
  const people=view ? (view.entry.outside?[]:view.people) : Array.isArray(scene.present)?scene.present:[];
  const present=people.filter((name:string)=>name!==me && typeof name==="string" && sheets[name]
    && !sheets[name].dead && !sheets[name].fainted && !sheets[name].trainingState?.fainted
    && !view?.sleeping.includes(name) && !view?.v.night.sedated?.includes(name));
  const publicPlace=view ? !view.entry.privateDoor && !view.entry.outside &&
    !["courtyard","manor"].includes(view.v.venue) && (!view.v.room || /大厅|大堂|前厅|街道|广场/.test(place))
    : /街|市集|坊市|广场|大堂|集市|大路/.test(place);
  return {present,place,publicPlace,asleep:view?.sleeping??[]};
}

function personalReason(scene:ReturnType<typeof personalScene>,me:string,target:string,actor:AnyRec,
  move:PersonalMove,permission:string,willingness:string){
  if(scene.asleep.includes(target))return target+"还没醒。";
  const allowed=me===target||(!boundByRestraints(actor.attire)&&permission!=="look"&&
    (move!=="self_masturbation"||permission==="full"&&willingness!=="resist"));
  return personalBlock(actor,move,target===me||scene.present.includes(target),allowed);
}

async function playPersonal(sessionId:string,target:string,body:AnyRec){
  const session=await loadSession(sessionId);
  if(!session?.saga||session.saga.id!==body.sagaId)throw new StateWriteError("存档已切换",409);
  const saga=session.saga;
  const me=(saga.playAsName||"主角").trim();
  const {scene}=await loadScene(sessionId);
  const output:AnyRec={ok:true};
  await stateWriter.updateSession(sessionId,ctx=>({
    withSheets:{sagaId:saga.id,settle(sheets){
      const card=sheets[target];
      if(!Object.hasOwn(sheets,target)||!card)throw new StateWriteError("人物已离开",409);
      const ext=ctx.ext as GameExtensions;
      const here=personalScene(ext,me,sheets,scene,ctx.items);
      const gender=sexOf(card);
      const profile=hydrateNpcProfile(card);
      const attire=card.attire?attireOfSheetGendered(card):profile.sheet.attire;
      const {link,row,perm}=permissionIn(ext,me,target,false);
      const ties=resolveTies({me,target,link:link as AnyRec|undefined,row:row as AnyRec|undefined,events:ext.npcEvents as never,targetSheet:card,
        targetSnapshot:snapshotPeople(saga.sourceSnapshot)[target]||null,sagaRelations:saga.relations as AnyRec|null});
      const will=willingnessOf({isSelf:me===target,restrained:boundByRestraints(attire),ties,ext,sheets,target,
        occasion:occasionFromPresent(here.present,me,target)});
      const reason=personalReason(here,me,target,{...card,attire},body.move,effectiveAttirePermission(perm,will),will.level);
      if(reason||!gender)throw new StateWriteError(reason||"此刻不便。",409);
      const repute=normalizeReputeBook(ext.repute);
      repute.chars[target]??={name:target,...profile.initialRepute,dualPartners:[]};
      const result=personalAction({...here,gender,round:ctx.round,player:me,name:target,id:body.requestId,
        action:body.move,state:card.personalActs,events:ext.npcEvents,repute});
      Object.assign(output,result.receipt,{duplicate:result.duplicate,title:result.state.title});
      if(result.duplicate)return {};
      sheets[target]={...card,personalActs:result.state};
      return {saveSheets:true,patch:{npcEvents:result.events,repute:result.repute}};
    }},
  }));
  return NextResponse.json(output);
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const sessionId = (url.searchParams.get("sessionId") || "").trim();
  const target = (url.searchParams.get("with") || "").trim();
  if (!sessionId || !target) return NextResponse.json({ ok: false, error: "缺少 sessionId 或 with" }, { status: 400 });
  const session = await loadSession(sessionId);
  if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  const me = ((session.saga?.playAsName || "主角") as string).trim();
  const sheets = (session.saga?.characterSheets || {}) as AnyRec;
  const targetSheet = sheets[target] as AnyRec | undefined;
  if (!targetSheet) return NextResponse.json({ ok: false, error: `人物卡里没有「${target}」` }, { status: 404 });

  const hyGet = hydrateNpcProfile(targetSheet);
  let attire = targetSheet.attire ? attireOfSheetGendered(targetSheet) : hyGet.sheet.attire;
  // v3.110.0：痕迹按「节」自然恢复 —— 读到这一节时结算已过去的节数（轻 1 / 中 2 / 重 3 节内必消）；
  // 同时扫一遍最新正文：写明了上药/包扎（降一级）或治好/无痕（清掉）就按故事走。
  try {
    if (attire.marks?.length && session.saga?.id) {
      let touched = false;
      let cur = attire;
      const chRow = session.sagaChapterId
        ? await prisma.gameSagaChapter.findUnique({ where: { id: session.sagaChapterId }, select: { index: true } })
        : null;
      const secNow = Math.max(0, Math.floor(Number(chRow?.index) || 0));
      // ① 语义治疗：最新一条正文（未结算过的轮次）里把治疗写完了 → 痕迹跟着降级 / 消失
      try {
        const lastGs = await prisma.gameState.findFirst({
          where: { sessionId },
          orderBy: { round: "desc" },
          select: { round: true, narrative: true },
        });
        const lastRound = Number(lastGs?.round) || 0;
        const doneRound = Number(cur.marksStoryRound) || 0;
        const text = String(lastGs?.narrative || "");
        if (lastRound > doneRound && text.trim()) {
          const healedByStory = healAttireMarksFromNarrative(cur, text, secNow);
          if (healedByStory.changed && healedByStory.mode) {
            cur = { ...healedByStory.attire, marksStoryRound: lastRound };
            touched = true;
          } else if (healedByStory.mode === null && /(治好|痊愈|愈合|上药|敷药|涂药|抹药|擦药|药膏|包扎|冰敷|热敷|揉散|消肿)/.test(text)) {
            // 正文提到了治疗但没治到痕迹：也记下已看的轮次，免得每读一次重扫
            cur = { ...cur, marksStoryRound: lastRound };
            touched = true;
          }
        }
      } catch { /* 语义治疗失败不阻断衣装读取 */ }
      // ② 按节自然消退
      const tick = tickAttireMarksBySection(cur, secNow);
      if (tick.changed) { cur = tick.attire; touched = true; }
      if (touched) {
        attire = cur;
        const toSave = cur;
        await stateWriter.updateSheets(session.saga.id, (ctx) => {
          const curSheet = ctx.sheets[target] as AnyRec | undefined;
          if (!curSheet) return {};
          if (JSON.stringify(curSheet.attire)!==JSON.stringify(targetSheet.attire)) {
            attire=attireOfSheetGendered(curSheet);
            return {};
          }
          return { sheets: { ...ctx.sheets, [target]: { ...curSheet, attire: toSave, updatedAt: new Date().toISOString() } } };
        });
      }
    }
  } catch (e: unknown) {
    console.error("[attire] marks section tick failed:", e instanceof Error ? e.message : e);
  }
  const gender = genderOfSheet(targetSheet);
  const { perm, ext: extGet, link: linkGet, row: rowGet } = await permissionFor(session, me, target, sheets, false);
  // v3.59.0 · 意愿层次：她此刻肯不肯（抗拒 / 半推半就 / 主动）——不再只有一个「只能看」的硬锁
  const occasionGet = await occasionFor(sessionId, me, target);
  const snapPeopleGet = snapshotPeople(session.saga?.sourceSnapshot);
  const tiesGet = resolveTies({
    me, target,
    link: linkGet as AnyRec | null | undefined,
    row: rowGet as AnyRec | undefined,
    events: (extGet as AnyRec).npcEvents as never,
    targetSheet: targetSheet as AnyRec,
    targetSnapshot: snapPeopleGet[target] || null,
    sagaRelations: ((session.saga as AnyRec)?.relations || null) as AnyRec | null,
  });
  const willGet = willingnessOf({
    isSelf: target === me,
    restrained: boundByRestraints(attire as AnyRec),
    ties: tiesGet,
    ext: extGet as AnyRec,
    sheets,
    target,
    occasion: occasionGet,
  });
  const effectivePermGet = effectiveAttirePermission(perm, willGet);
  const gag = gagOf(attire);
  const items = await latestItems(sessionId);
  // 可穿上身的背包物品（衣物/装备/武器，未隐藏的）
  const mine = regularBag(items as GameItem[], me);
  const ordinary = everydayAttire(attire);
  const wearable = mine
    .filter((it) => it && !it.hidden && ["clothing", "weapon", "equipment", "armor", "accessory"].includes(String(it.category || "")))
    .map((it) => ({ name: String(it.name || ""), category: String(it.category || ""), quantity: Number(it.quantity) || 1 }));

  // v3.48.0 · 衣橱 · 藏衣阁：自带 ∪ 行囊里对得上衣橱库的 ∪ 此刻身上穿着/脱下的；没得手的压暗标「未得」
  let collection: ReturnType<typeof buildWardrobeView> | null = null;
  try {
    const meSheet = sheets[me] as AnyRec | undefined;
    const ownedRaw = Array.isArray(meSheet?.wardrobeOwned) ? (meSheet!.wardrobeOwned as unknown[]).map((x) => String(x || "")) : [];
    // v3.48.0 补录：老档没有 wardrobeOwned——把自己此刻穿着/脱下的、以及经历里「自己穿过的」衣裳都并进收藏（只增不减）
    const backfill: string[] = [];
    try {
      const ownSheet = sheets[me] as AnyRec | undefined;
      if (ownSheet) {
        const myAttire = everydayAttire(attireOfSheetGendered(ownSheet));
        for (const sid of ATTIRE_SLOT_IDS) {
          const w = (myAttire.worn as AnyRec)[sid];
          if (w && w.state !== "off" && w.name) backfill.push(String(w.name));
          if (myAttire.off[sid]) backfill.push(String(myAttire.off[sid]));
        }
      }
      const extAll = parseExtensions(session.extensions);
      for (const ev of (extAll.npcEvents || []) as AnyRec[]) {
        const line = String((ev && (ev as AnyRec).line) || "");
        // 仅迁移旧档明确穿过的普通衣物。报价、他人衣物和工坊流水不能解锁图鉴。
        if (Array.isArray(meSheet?.wardrobeOwned) || ev?.kind !== "attire" || !me || !line.includes(me) || !/穿上|换上/.test(line)) continue;
        for (const m of line.matchAll(/「([^」]{1,24})」/g)) {
          if (!items.some(it=>it?.craft && it.name===m[1])) backfill.push(m[1]);
        }
      }
    } catch { /* 补录失败不阻断衣橱 */ }
    const ownedMerged = mergeWardrobeOwned(ownedRaw, backfill);
    if (ownedMerged.length !== ownedRaw.length && meSheet && session.saga?.id) {
      try {
        // v3.82：只合并我的 wardrobeOwned（stateWriter 队列内重读最新，不整份覆盖）。
        await stateWriter.updateSheets(session.saga.id, (ctx) => {
          const curMe = (ctx.sheets[me] as AnyRec | undefined) || meSheet;
          const curOwned = Array.isArray(curMe?.wardrobeOwned) ? (curMe.wardrobeOwned as unknown[]).map((x) => String(x || "")) : [];
          const merged = mergeWardrobeOwned(curOwned, backfill);
          return { sheets: { ...ctx.sheets, [me]: { ...curMe, wardrobeOwned: merged } } };
        });
      } catch (e: any) {
        console.error("[attire] wardrobe backfill write failed:", e?.message || e);
      }
    }
    collection = buildWardrobeView({
      bag: (mine as Array<{ name?: string; source?: string; quantity?: number }>).map((b) => ({ name: String(b.name || ""), source: typeof b.source === "string" ? b.source : undefined, quantity: Number(b.quantity) || 1 })),
      attire: ordinary,
      ownedNames: ownedMerged,
    });
    collection = mergeCustomIntoWardrobeView(collection, meSheet?.customWardrobe, ordinary);
  } catch (e: any) {
    console.error("[attire] wardrobe view failed:", e?.message || e);
  }

  // 自定义衣服并入衣柜候选 + 读取已绘制的单件衣服图 + 自动绘图全局开关
  const customWardrobe = normalizeCustomWardrobe((sheets[me] as AnyRec | undefined)?.customWardrobe);
  const mergedWardrobe = [
    ...customWardrobe.map((c) => ({ id: c.id, name: c.name, slot: c.slot, kind: c.kind, note: c.note, custom: true })),
    ...WARDROBE_LIBRARY.filter((w) => !customWardrobe.some((c) => c.name === w.name)),
  ];
  const garmentImages = session.saga?.id
    ? await listGarmentImages(session.saga.id, mergedWardrobe.map((w) => w.name), target).catch(() => ({} as Record<string, string>))
    : {};
  if (collection) {
    collection = {
      ...collection,
      items: collection.items.map((it) => {
        const imgUrl = garmentImages[it.name];
        return imgUrl ? { ...it, imageUrl: it.imageVersion ? `${imgUrl}&v=${it.imageVersion}` : imgUrl } : it;
      }),
    };
  }
  const autoOutfitImage = await autoOutfitImageEnabled().catch(() => false);

  // v3.82：面板与主正文同一前提——此刻她在不在眼前、攻击/调教/衣装能不能发起，和正文用同一句世界内理由。
  let sceneGet: { present?: unknown; place?: string } = {};
  try { sceneGet = (await loadScene(sessionId)).scene || {}; } catch { /* 退回人物卡位置 */ }
  const ctxPreGet = { me, sheets, ext: extGet as AnyRec, round: session.currentRound || 0, scenePresent: sceneGet.present, scenePlace: sceneGet.place };
  const personal=personalScene(extGet,me,sheets,sceneGet,items);
  const preAttackGet = canExecuteWorldAction({ verb: "attack", target }, ctxPreGet);
  const preTrainGet = canExecuteWorldAction({ verb: "train", target }, ctxPreGet);
  const preAttireGet = canExecuteWorldAction({ verb: "attire", target }, ctxPreGet);
  return NextResponse.json({
    ok: true,
    me,
    round: session.currentRound || 0,
    target: {
      name: target,
      gender,
      battleFashion:fittedLook(targetSheet.battleFashion)?.saved,
      attire,
      arousal: deriveArousalSnapshot(targetSheet).value,
      context: attireContextLine(target, attire),
    },
    personal:{
      place:personal.place, title:targetSheet.personalActs?.title, last:targetSheet.personalActs?.last,
      blocks:Object.fromEntries(Object.keys(personalMoves).map(move=>[move,personalReason(
        personal,me,target,{...targetSheet,attire},move as PersonalMove,effectivePermGet,willGet.level)])),
    },
    permission: perm,
    permissionLabel: ATTIRE_PERMISSION_LABEL[perm],
    lookOnly: perm === "look" && target !== me,
    effectivePermission: effectivePermGet,
    willingness: willingnessSnapshot(willGet),
    gag: { level: gag, talk: GAG_TALK_NOTE_SAFE(gag), chatBlocked: gagBlocksChat(gag) },
    tools: availableTools(items as GameItem[],me,sheets),
    wearable,
    wardrobe: mergedWardrobe,
    wardrobeKinds: WARDROBE_KIND_LABEL,
    garmentImages,
    autoOutfitImage,
    exposure: attireExposureOf(attire),
    collection,
    near: preAttireGet.presence.present,
    presenceReason: preAttireGet.presence.reason,
    location: preAttireGet.presence.place || preAttireGet.presence.currentPlace || "",
    place: preAttireGet.presence.currentPlace || sceneGet.place || "",
    preconditions: {
      attack: { allowed: preAttackGet.allowed, code: preAttackGet.code, reason: preAttackGet.reason, gate: preAttackGet.attack || null },
      train: { allowed: preTrainGet.allowed, code: preTrainGet.code, reason: preTrainGet.reason, gate: preTrainGet.relation || null },
      attire: { allowed: preAttireGet.allowed, code: preAttireGet.code, reason: preAttireGet.reason },
    },
    // v3.82：面板历史改从世界事件层读（不再 sessionStorage）——刷新后仍在，标出哪条已进正文。
    panelEvents: ((extGet as AnyRec).npcEvents || [])
      .filter((e: AnyRec) => e && e.source === "panel" && (e.target === target || (Array.isArray(e.who) && e.who.includes(target))))
      .slice(-30)
      .map((e: AnyRec) => ({
        id: String(e.id || ""), line: String(e.line || ""), action: String(e.action || e.kind || ""), outcome: String(e.outcome || ""),
        target: String(e.target || ""), at: Number(e.at || 0), round: Number(e.round || 0), turnId: e.turnId === null ? null : (typeof e.turnId === "number" ? e.turnId : null),
        reaction: e.reaction || null, effects: e.effects || null, consumed: typeof e.turnId === "number",
      })),
  });
}

function GAG_TALK_NOTE_SAFE(level: string): string {
  // 避免 UI 侧再引一份映射；直接同步 attire.ts 的档位文案
  const notes: Record<string, string> = {
    none: "",
    soft: "嘴里塞着布团，说不出整话——只能发出含混的呜咽，点头或摇头；传音也会变成闷响。",
    hard: "嘴被物件堵死，完全说不了话；传音灵力凝不成音节，无法发出。",
    sealed: "喉间被符法镇住，彻底失声；传音信道被物理切断，任何人都联络不上此人。",
  };
  return notes[level] || "";
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const sessionId = String(body?.sessionId || "").trim();
  const target = String(body?.with || body?.target || "").trim();
  const action = String(body?.action || "").trim();

  if (!sessionId || !target || !action) return NextResponse.json({ ok: false, error: "缺少 sessionId / with / action" }, { status: 400 });

  if(action==="personal"){
    if(typeof body.sagaId!=="string"||typeof body.move!=="string"||!Object.hasOwn(personalMoves,body.move)
      ||typeof body.requestId!=="string"||!/^[\w-]{8,80}$/.test(body.requestId))
      return NextResponse.json({error:"动作无效"},{status:400});
    try{return await playPersonal(sessionId,target,body)}
    catch(error){
      if(error instanceof StateWriteError)return NextResponse.json({error:error.message},{status:error.status});
      console.error("[衣柜动作]",error instanceof Error?error.name:"write");
      return NextResponse.json({error:"写档失败，请重试。"},{status:500});
    }
  }
  const session = await loadSession(sessionId);
  if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
  const me = ((session.saga?.playAsName || "主角") as string).trim();
  const sheets = { ...((session.saga?.characterSheets || {}) as AnyRec) };
  const targetSheet = sheets[target] as AnyRec | undefined;
  if (!targetSheet) return NextResponse.json({ ok: false, error: `人物卡里没有「${target}」` }, { status: 404 });

  const isSelf = target === me;
  if(action==="battle_fashion"){
    const sagaId=session.saga?.id;
    if(!isSelf || !sagaId || sagaId!==body.sagaId || session.status!=="active")return NextResponse.json({error:"只能更换本人时装。"},{status:403});
    try{
      await stateWriter.updateSession(sessionId,({ext})=>{
        const fight=ext.battleMemory?.current;
        if((fight&&!fight.result)||ext.arena?.status==="fighting")throw new StateWriteError("收势后再换时装。",409);
        return {result:true,withSheets:{sagaId,settle(latest){
          const card=latest[target];
          if(!Object.hasOwn(latest,target)||!card||card.dead)throw new StateWriteError("人物已离场。",409);
          const look=fittedLook(body.look);
          if(body.look===null)delete card.battleFashion;
          else if(!look || look.saved.gender!==genderOfSheet(card))throw new StateWriteError("请重新选一套时装。",400);
          else card.battleFashion=look.saved;
          return {saveSheets:true};
        }}};
      });
      return NextResponse.json({ok:true});
    }catch(e){
      return NextResponse.json({error:e instanceof StateWriteError?e.message:"时装未保存。"},{status:e instanceof StateWriteError?e.status:409});
    }
  }
  const hyPost = hydrateNpcProfile(targetSheet);
  const attire = targetSheet.attire ? attireOfSheetGendered(targetSheet) : hyPost.sheet.attire;
  const roundNum = session.currentRound || 0;
  const isBound = boundByRestraints(attire as AnyRec);
  const { perm, ext: extLatest, link: linkLatest, row: rowLatest } = await permissionFor(session, me, target, sheets, isBound);
  // v3.94.0 强弱边界：未受制、无亲密允准时，高境界强者绝不容旁人轻慢动其衣冠
  if (!isSelf && !isBound && perm === "look" && isHighRealmNpc(targetSheet)) {
    return NextResponse.json(
      { ok: false, code: "HIGH_REALM_BOUNDARY", error: `${target}乃高境界强者，未受制时绝不容旁人轻慢动其衣冠。` },
      { status: 403 },
    );
  }
  // v3.82 共享前提：不在眼前的人不能伸手（主引擎当前场景 + 人物卡位置）；与正文同一句世界内理由。
  let scenePost: { present?: unknown; place?: string } = {};
  try { scenePost = (await loadScene(sessionId)).scene || {}; } catch { /* 判不出场景 → 退回人物卡位置 */ }
  const prePost = canExecuteWorldAction({ verb: "attire", target }, { me, sheets, ext: extLatest as AnyRec, round: roundNum, scenePresent: scenePost.present, scenePlace: scenePost.place });
  const changesClothing=!["save_look","forget_look"].includes(action);
  if (changesClothing && prePost.code==="BODY_BLOCKED")
    return NextResponse.json({ok:false,error:prePost.reason,code:prePost.code},{status:409});
  if (prePost.code === "ABSENT" || prePost.code === "MISSING_TARGET") {
    return NextResponse.json({ ok: false, code: prePost.code, error: prePost.reason, precondition: prePost }, { status: 409 });
  }
  // v3.59.0 · 意愿层次：她此刻肯不肯（情分 × 本性 × 场合）；被制住是「拦不住」，不是「肯了」
  const occasion = await occasionFor(sessionId, me, target);
  // v3.59.1：先把「你与她的关系」收拢（名分 / 来往 / 好感），再把「她该知道的事」备好喂给提示词
  const snapPeople = snapshotPeople(session.saga?.sourceSnapshot);
  const sagaRel = ((session.saga as AnyRec)?.relations || null) as AnyRec | null;
  const ties = resolveTies({
    me, target,
    link: linkLatest as AnyRec | null | undefined,
    row: rowLatest as AnyRec | undefined,
    events: (extLatest as AnyRec).npcEvents as never,
    targetSheet: targetSheet as AnyRec,
    targetSnapshot: snapPeople[target] || null,
    sagaRelations: sagaRel,
  });
  const knowledge = target === me ? null : buildNpcKnowledge({
    me, target,
    meSheet: sheets[me] as AnyRec | undefined,
    targetSheet: targetSheet as AnyRec,
    meSnapshot: snapPeople[me] || null,
    targetSnapshot: snapPeople[target] || null,
    ties,
    events: (extLatest as AnyRec).npcEvents as never,
  });
  const knowledgeFields = knowledge
    ? { personaLine: knowledge.personaLine, playerLine: knowledge.playerLine, relationNote: knowledge.relationNote, historyLine: knowledge.historyLine, stranger: knowledge.stranger }
    : {};
  const will = willingnessOf({
    isSelf,
    restrained: isBound,
    ties,
    ext: extLatest as AnyRec,
    sheets,
    target,
    occasion,
  });
  const effPerm = effectiveAttirePermission(perm, will);
  const willLine = withWillingnessTarget(will, target);
  const actingLine = isSelf ? "" : willingnessActing(will.level, target);
  const bondLabelPost = ties.label;
  let next = attire;
  let changeLine = "";
  let speechNote = "";
  const slotArg = String(body?.slot || "") || undefined;

  /** 她不肯（或还没肯到那一步）：给一句她自己的回绝，不落任何改动、不记事件 */
  const refuse = async (attemptLine: string, note: string): Promise<NextResponse> => {
    let reaction: AttireReaction | null = null;
    try {
      const pr = buildAttireRefusalPrompt({
        me, target, bondLabel: bondLabelPost, willingnessLine: willLine,
        attemptLine, attireLine: attireContextLine(target, attire), round: roundNum,
        ...knowledgeFields,
      });
      const raw = await completeText(pr.system, pr.user, { temperature: 0.85, maxTokens: 220, json: true }).catch((e) => {
        console.error("[attire/refuse] completeText failed:", e?.message || e);
        return "";
      });
      reaction = parseAttireReaction(raw);
    } catch (e: any) { console.error("[attire/refuse] threw:", e?.message || e); }
    if (!reaction) reaction = stockAttireReaction("look", target, attemptLine, will.level, !!knowledgeFields.stranger);
    return NextResponse.json({
      ok: true,
      refused: true,
      refusedBy: will.level,
      note,
      help: ATTIRE_LOOK_ONLY_MSG,
      change: "",
      reaction,
      willingness: willingnessSnapshot(will),
    });
  };

  // ── 2026-12-24：新增自定义衣服（默认支持绘图，按 autoOutfitImage 自动绘） ──
  if (action === "add_garment") {
    const name = String(body?.name || "").trim().slice(0, 24);
    const slot = String(body?.slot || "").trim() as AttireSlot;
    const kind = String(body?.kind || "cloth").trim() as any;
    const note = String(body?.note || "").trim().slice(0, 120);
    const lore = String(body?.lore || "").trim().slice(0, 240);
    if (!name) return NextResponse.json({ ok: false, error: "请输入衣服名称" }, { status: 400 });
    if (!ATTIRE_SLOT_IDS.includes(slot)) return NextResponse.json({ ok: false, error: "未知槽位" }, { status: 400 });
    if (!session.saga?.id) return NextResponse.json({ ok: false, error: "缺少游戏本档案" }, { status: 400 });
    let createdItem: ReturnType<typeof upsertCustomGarment>["item"] | null = null;
    await stateWriter.updateSheets(session.saga.id, (ctx) => {
      const meSheet = (ctx.sheets[me] || {}) as AnyRec;
      const up = upsertCustomGarment(meSheet.customWardrobe, { name, slot, kind, note, lore });
      createdItem = up.item;
      const prevOwned = Array.isArray(meSheet.wardrobeOwned) ? (meSheet.wardrobeOwned as unknown[]) : [];
      const mergedOwned = mergeWardrobeOwned(prevOwned, [name]);
      return {
        sheets: {
          ...ctx.sheets,
          [me]: {
            ...meSheet,
            customWardrobe: up.list,
            wardrobeOwned: mergedOwned,
          },
        },
      };
    });
    const autoOn = await autoOutfitImageEnabled().catch(() => false);
    const shouldAutoDraw = body?.autoDraw === true && autoOn;
    if (shouldAutoDraw && createdItem) {
      // 类型收窄：createdItem 在事务回调里赋值，TS 控制流看不到，真值分支里会被当成 never
      const itemRef = createdItem as ReturnType<typeof upsertCustomGarment>["item"];
      void generateGarmentImageFile({
        sagaId: session.saga.id,
        name: itemRef.name,
        personName: target,
        personSheet: targetSheet,
        slot: itemRef.slot,
        kind: itemRef.kind,
        note: itemRef.note,
        lore: itemRef.lore,
        ownerName: me,
      }).catch(() => null);
    }
    return NextResponse.json({
      ok: true,
      garment: createdItem,
      autoOutfitImage: autoOn,
      imageDrawing: shouldAutoDraw,
    });
  }

  // 意愿门槛（v3.59.0）：按「有效权限」放行——effPerm 已把她的意愿算进去。
  // full 都可动；adjust 只到日常衣物（外/上/下/袜/鞋/饰/手持），贴身与体内还不行；look 什么都不能动。
  // 不肯或还没肯到那一步：不是冷冰冰的 403，而是她当面回绝（refuse），改动不发生。
  const slotGuard = (slot: string): { attempt: string; note: string } | null => {
    if (effPerm === "full") return null;
    if (canTouchSlot(effPerm, slot as AttireSlot)) return null;
    const attempt = `${me}伸手想动${target}身上的${slotLabel(slot)}`;
    if (effPerm === "look") {
      return { attempt, note: `${target}此刻不肯——${will.reason}。先处好情分，或另想办法制住她。` };
    }
    return { attempt, note: `${target}只肯让你理到外衣这一档——${slotLabel(slot)}还碰不得（${will.reason}）。` };
  };

  // ── v3.105.0：手动落手落痕（掌印/鞭痕）——只往 attire.marks 追加痕记，不触发回应推演 ──
  // v3.110.0：同部位同种类合并升级（轻→中→重）；落点部位随痕写入；带等级的「重 / 中 / 轻」可在 marks[].grade 指定
  if (action === "mark") {
    const raw = Array.isArray(body?.marks) ? (body.marks as unknown[]) : [];
    const inputs: MarkInput[] = [];
    for (const m of raw.slice(0, 12)) {
      if (typeof m === "string") {
        const s = m.trim().slice(0, 16);
        if (s) inputs.push(s);
      } else if (m && typeof m === "object") {
        const mo = m as AnyRec;
        const label = String(mo.label || "").trim().slice(0, 24);
        const kind = String(mo.kind || "").trim().slice(0, 12);
        const part = String(mo.part || "").trim().slice(0, 12);
        const g = String(mo.grade || "");
        const grade = g === "light" || g === "mid" || g === "heavy" ? g : undefined;
        const point=markPoint(mo.point);
        if (label || kind) inputs.push({ ...(point?{point}:{}), ...(label ? { label } : {}), ...(kind ? { kind } : {}), ...(part ? { part } : {}), ...(grade ? { grade } : {}) });
      }
    }
    if (!inputs.length) return NextResponse.json({ ok: false, error: "缺少痕记" }, { status: 400 });
    const markAt = Date.now();
    // 当前在第几节：落痕时就记下 sec，之后按节恢复才有时钟起点
    let secNow = 0;
    try {
      const chRow = session.sagaChapterId
        ? await prisma.gameSagaChapter.findUnique({ where: { id: session.sagaChapterId }, select: { index: true } })
        : null;
      secNow = Math.max(0, Math.floor(Number(chRow?.index) || 0));
    } catch { /* 节号取不到就按 0 起算 */ }
    await stateWriter.updateSheets(session.saga!.id, (ctx) => {
      const sheet=ctx.sheets[target] as AnyRec;
      // 写入时重读人物卡，连击不覆盖另一批伤痕或刚完成的换装。
      let cur=sheet?.attire ? attireOfSheetGendered(sheet) : attire;
      for (const inp of inputs) cur=addAttireMark(cur,inp,markAt,secNow).attire;
      next=cur;
      return {sheets:{...ctx.sheets,[target]:{...sheet,attire:next,updatedAt:new Date().toISOString()}}};
    });
    return NextResponse.json({ ok: true, marks: next.marks || [] });
  }

  if(action==="wash_piece"||action==="wet"){
    if(action==="wet"&&!canParticipatePair((sheets[me] as AnyRec)||{},targetSheet,{self:isSelf,allowImprisoned:true}))
      return NextResponse.json({ok:false,error:UNAVAILABLE_INTERACTION_MSG},{status:403});
    if(!isSelf&&perm==="look")return NextResponse.json({ok:false,error:"尚未获得衣物操作许可"},{status:403});
    try{
      const result=await stateWriter.updateSheets<typeof attire>(session.saga!.id,({sheets})=>{
        const s=sheets[target] as AnyRec;
        const a=attireOfSheetGendered(s);
        const changed=action==="wash_piece"?cleanTrace(a,body.itemId||undefined):
          recordTrace(a,"lick",body.itemId||undefined,[me,target],roundNum,body.point);
        return {sheets:{...sheets,[target]:{...s,attire:changed}},result:changed};
      });
      return NextResponse.json({ok:true,attire:result.result,change:action==="wet"?"已记录":"已洗净"});
    }catch{return NextResponse.json({ok:false,error:"物品已改变，请重试"},{status:409})}
  }
  // ── v3.110.0：痕迹治疗 —— 语义完成后（上药/包扎/揉散 → 降一级；治好/洗净/无痕 → 清掉）的结算入口 ──
  if (action === "treat") {
    const part = String(body?.part || "").trim().slice(0, 12) || undefined;
    const kind = String(body?.kind || "").trim().slice(0, 12) || undefined;
    const modeRaw = String(body?.mode || body?.level || "lighten");
    const mode = modeRaw === "clean" || modeRaw === "cure" || modeRaw === "clear" || modeRaw === "remove" ? "clean" : "lighten";
    const resTreat = treatAttireMarks(attire, { part, kind, mode });
    if (!resTreat.changed) {
      return NextResponse.json({ ok: true, marks: attire.marks || [], treated: [], mode, note: "没有可治的痕迹" });
    }
    next = resTreat.attire;
    const treated=await stateWriter.updateSheets(session.saga!.id, (ctx) => {
      const current=ctx.sheets[target];
      if (!current || JSON.stringify(current.attire)!==JSON.stringify(targetSheet.attire)) return {result:false};
      return {sheets:{ ...ctx.sheets, [target]: { ...current, attire: next, updatedAt: new Date().toISOString() } },result:true};
    });
    if (!treated.result) return NextResponse.json({ok:false,error:"衣装已有变化，请刷新。"}, {status:409});
    return NextResponse.json({ ok: true, marks: next.marks || [], treated: resTreat.treated, mode, note: mode === "clean" ? "痕迹已洗净/治好" : "痕迹淡去一级" });
  }

  switch (action) {
    case "settle": {
      // v3.47.0：把这一批改动（脱光再结算 / 只脱内裤就结算）交给 LLM 做一次综合结算。
      // 主角自己也一样要结算——按自己的人设给心声与身体反应（会害羞、会觉得不知廉耻……）。
      const rawChanges = Array.isArray(body?.changes) ? (body.changes as unknown[]) : [];
      const changes = rawChanges.map((c) => String(c || "").trim().slice(0, 120)).filter(Boolean).slice(0, 20);
      if (!changes.length) return NextResponse.json({ ok: false, error: "还没有改动可以结算——先穿或脱点什么，再点结算。" }, { status: 400 });
      const freshAtt = attireOfSheetGendered(sheets[target]);
      const expo = attireExposureOf(freshAtt);
      const bondLabel = bondLabelPost;
      let tendencyLine = "";
      try {
        if (isSelf) {
          const rb = normalizeReputeBook((extLatest as AnyRec)?.repute);
          const entry = reputeOf(rb, me);
          tendencyLine = reputeLine(entry, { isFemale: (n) => n === me ? genderOfSheet(targetSheet) === "female" : false });
        }
      } catch { /* ignore */ }
      const personaParts = [targetSheet.title ? `称号：${String(targetSheet.title)}` : "", targetSheet.role ? `身份：${String(targetSheet.role)}` : "", targetSheet.background ? String(targetSheet.background) : "", targetSheet.personality ? `性子：${typeof targetSheet.personality === "string" ? targetSheet.personality : JSON.stringify(targetSheet.personality)}` : ""].filter(Boolean);
      let settlement: AttireReaction | null = null;
      try {
        const pr = buildAttireSettlePrompt({
          me, target, isSelf, bondLabel,
          changes,
          attireLine: attireContextLine(target, freshAtt),
          round: roundNum,
          persona: personaParts.join("；").slice(0, 500),
          ...(tendencyLine ? { tendencyLine } : {}),
          ...(isSelf ? {} : { willingnessLine: willLine, actingLine, stranger: knowledgeFields.stranger }),
          ...(isSelf ? {} : { playerLine: knowledgeFields.playerLine, relationNote: knowledgeFields.relationNote, historyLine: knowledgeFields.historyLine }),
        });
        const rawSettle = await completeText(pr.system, pr.user, { temperature: 0.9, maxTokens: 720, json: true }).catch((e) => { console.error("[attire/settle] completeText failed:", e?.message || e); return ""; });
        settlement = parseAttireReaction(rawSettle);
      } catch (e: any) { console.error("[attire/settle] threw:", e?.message || e); }
      if (!settlement) {
        settlement = stockAttireSettlement({ me, target, isSelf, changes, naked: expo.naked, perm: effPerm });
      }
      if (settlement?.more) settlement = await continueReactionSegments(settlement, { temperature: 0.85 });
      // 记事件：自结算也记（只自己知道），让他人/正文记得这一场
      try {
        const settleSeed = (Math.floor(Math.random() * 0x7fffffff) ^ Date.now()) >>> 0;
        await stateWriter.updateSession(sessionId, ({ ext: rawExt, round: latestRound }) => {
          const latestEvents = parseExtensions(rawExt).npcEvents;
          const nextEvents = appendEvent(latestEvents, {
            line: isSelf ? `${me}${changes.join("；")}。` : `${me}对${target}${changes.join("；")}。`,
            kind: "attire",
            who: isSelf ? [me] : [me, target],
            knownBy: isSelf ? [me] : [me, target],
            round: latestRound || roundNum,
            weight: "notable",
            seed: settleSeed,
            turnId: null,
            source: "panel",
            action: "attire",
            target,
            outcome: "settle",
            reaction: settlement,
            effects: { attire: "settle", ...attireContinuitySnapshot(freshAtt) },
            at: Date.now(),
          });
          return { patch: { npcEvents: nextEvents } };
        });
      } catch { /* 记事件失败不阻断结算 */ }
      return NextResponse.json({
        ok: true,
        settlement: { reaction: settlement, changes, exposed: expo, at: Date.now() },
        reaction: settlement,
        willingness: willingnessSnapshot(will),
      });
    }
    case "save_look":
    case "use_look":
    case "forget_look": {
      if (!isSelf) return NextResponse.json({ok:false,error:"只能管理自己的穿搭。"}, {status:403});
      const title=String(body?.preset||"").trim();
      changeLine=(action==="save_look"?"已存穿搭":action==="forget_look"?"已移除穿搭":"换上穿搭")+"「"+title+"」";
      break;
    }
    case "cloud_set": {
      if (targetSheet.gender === "male") return NextResponse.json({ok:false,error:"云汐套装适配女偶。"}, {status:400});
      for (const slot of CLOUD_SLOTS) {
        const g = slotGuard(slot);
        if (g) return refuse(g.attempt,g.note);
      }
      changeLine = "换上云汐套装 · 八件齐备";
      break;
    }
    case "wear": {
      const slot = String(body?.slot || "") as AttireSlot;
      const name = String(body?.name || "").trim();
      if (!ATTIRE_SLOT_IDS.includes(slot)) return NextResponse.json({ ok: false, error: "未知槽位" }, { status: 400 });
      const g = slotGuard(slot);
      if (g) return refuse(g.attempt, g.note);
      if (!name || name.length>24) return NextResponse.json({ok:false,error:"请从衣橱中选择一件衣物。"}, {status:400});
      changeLine = `${isSelf ? "" : "为对方"}穿上了${slotLabel(slot)}「${name}」`;
      break;
    }
    case "state": {
      const slot = String(body?.slot || "") as AttireSlot;
      const state = String(body?.state || "") as AttireStateV;
      if (!VALID_SLOTS.has(slot)) return NextResponse.json({ ok: false, error: "未知槽位" }, { status: 400 });
      if (!VALID_STATES.has(state)) return NextResponse.json({ ok: false, error: "未知状态" }, { status: 400 });
      const g = slotGuard(slot);
      if (g) return refuse(g.attempt, g.note);
      if (!next.worn[slot]) return NextResponse.json({ ok: false, error: `该槽位没有穿着的衣物。` }, { status: 400 });
      next = setSlotState(next, slot, state);
      if (state === "off") {
        changeLine = `脱下了${slotLabel(slot)}「${next.off[slot] || ""}」`;
      } else {
        changeLine = `将${slotLabel(slot)}${ATTIRE_STATE_LABEL[state]}`;
      }
      break;
    }
    case "remove": {
      const slot = String(body?.slot || "") as AttireSlot;
      if (!ATTIRE_SLOT_IDS.includes(slot)) return NextResponse.json({ ok: false, error: "未知槽位" }, { status: 400 });
      const g = slotGuard(slot);
      if (g) return refuse(g.attempt, g.note);
      if (!next.worn[slot]) return NextResponse.json({ ok: false, error: `该槽位没有穿着的衣物。` }, { status: 400 });
      const removedName = next.worn[slot]?.name || "";
      if (body?.expectedName && String(body.expectedName).trim() !== removedName) {
        return NextResponse.json({ok:false,error:"装备已变化，请重新选择"}, {status:409});
      }
      next = removeSlot(next, slot);
      changeLine = `脱下了${slotLabel(slot)}「${removedName}」`;
      break;
    }
    case "insert": {
      const name = String(body?.name || "").trim();
      const whereRaw = String(body?.where || "");
      if (!VALID_WHERE.has(whereRaw)) return NextResponse.json({ ok: false, error: "未知部位" }, { status: 400 });
      if (!name) return NextResponse.json({ ok: false, error: "缺少物品名" }, { status: 400 });
      if (!isSelf && !canTouchInsertables(effPerm)) {
        return refuse(
          `${me}伸手想把「${name}」塞进${target}的${INSERT_WHERE_LABEL[whereRaw as AttireInsertable["where"]]}`,
          `${target}还不肯让你碰到那一处——${will.reason}。`,
        );
      }
      const blocked=insertionBlock(attire,whereRaw);
      if(blocked) return NextResponse.json({ok:false,error:blocked},{status:409});
      next = insertItem(attire, name, whereRaw as AttireInsertable["where"]);
      if (next.insertables.length > ATTIRE_INSERTABLE_MAX) {
        return NextResponse.json({ ok: false, error: `体内物品最多 ${ATTIRE_INSERTABLE_MAX} 件。` }, { status: 400 });
      }
      changeLine = `将「${name}」塞入${INSERT_WHERE_LABEL[whereRaw as AttireInsertable["where"]]}`;
      if (whereRaw === "mouth") speechNote = GAG_TALK_NOTE_SAFE(gagOf(next)) || GAG_TALK_NOTE_SAFE("soft");
      break;
    }
    case "pullout": {
      const whereRaw = String(body?.where || "");
      const name = String(body?.name || "").trim();
      if (!whereRaw && !name) return NextResponse.json({ ok: false, error: "缺少 where 或 name" }, { status: 400 });
      if (!isSelf && !canTouchInsertables(effPerm)) {
        return refuse(`${me}伸手想从${target}体内取出东西`, `${target}还不肯让你碰到那一处——${will.reason}。`);
      }
      const before = next.insertables.length;
      next = pulloutItem(next, VALID_WHERE.has(whereRaw) ? (whereRaw as AttireInsertable["where"]) : undefined, name || undefined);
      if (next.insertables.length === before) return NextResponse.json({ ok: false, error: "没有找到对应的体内物品。" }, { status: 400 });
      const pulled = attire.insertables.find((i: any) => (!whereRaw || i.where === whereRaw) && (!name || i.name === name));
      changeLine = `取出了${pulled ? INSERT_WHERE_LABEL[pulled.where as keyof typeof INSERT_WHERE_LABEL] + "的" : ""}「${pulled?.name || name || "体内物品"}」`;
      break;
    }
    case "restraint": {
      if (!isSelf && (!Array.isArray(scenePost.present) || !scenePost.present.includes(target) || targetSheet.dead || targetSheet.alive===false)) {
        return NextResponse.json({ok:false,error:"对方不在跟前"},{status:409});
      }
      if (!isSelf && body.on!==false && will.level==="resist") {
        return refuse(me+"想拿起器具",target+"躲开了。");
      }
      const rName=restraintId(body?.restraint);
      if(!rName)return NextResponse.json({ok:false,error:"未知器具"},{status:400});
      if (!isSelf && !canTouchInsertables(effPerm)) {
        return refuse(`${me}伸手想动${target}身上的器具`, `${target}还不肯让你靠近——${will.reason}。`);
      }
      const curList = Array.isArray(next.restraints) ? [...next.restraints] : [];
      const turnOn = body?.on !== false;
      const hasNow = curList.includes(rName as any);
      if (turnOn && !hasNow) curList.push(rName as any);
      else if (!turnOn && hasNow) curList.splice(curList.indexOf(rName as any), 1);
      next = { ...next, restraints: curList };
      if(!turnOn && rName==="gag")next.insertables=next.insertables.filter((i:Parameters<typeof isMouthGag>[0])=>!isMouthGag(i));
      changeLine = `${turnOn ? "佩戴了" : "摘除了"}「${ATTIRE_RESTRAINT_LABEL[rName]}」`;
      break;
    }
    default:
      return NextResponse.json({ ok: false, error: "没有这种操作" }, { status: 400 });
  }

  // 落库（v3.82）：目标衣装 + 关系后果（脱衣/穿衣写情动·羞耻·信任）+ 我的衣橱收藏，全部走 stateWriter 字段级合并。
  let relationAfter: ReturnType<typeof normalizeRelationState> | null = null;
  let relationChangedOut: Record<string, number> = {};
  let relationNoteOut = "";
  let gearConflict="";
  let tools:WardrobeTool[]|undefined;
  await updateWornSheets(sessionId,session.saga!.id,me,(ctx) => {
    const curTarget = ctx.sheets[target] as AnyRec | undefined;
    const blocked=changesClothing && bodyActionBlock(ctx.sheets[me],{actionType:"hand"});
    if(blocked){gearConflict=blocked;return {};}
    if (!curTarget || JSON.stringify(curTarget.attire)!==JSON.stringify(targetSheet.attire)) {
      gearConflict="衣装已变化，请刷新后再试。";
      return {};
    }
    const latest=curTarget.attire ? attireOfSheetGendered(curTarget) : attire;
    const player=ctx.sheets[me] || {};
    if (["save_look","forget_look","use_look","wear"].includes(action)) {
      try {
        next=action==="wear"
          ? regularWear(latest,String(body.slot) as AttireSlot,String(body.name).trim(),curTarget,player,ctx.items,me)
          : updateLook(latest,physicalCatalog(latest,curTarget,player,ctx.items,me,target),action,String(body.preset||""));
      } catch(error) {
        gearConflict=error instanceof Error?error.message:"穿搭已变化，请重新选择。";
        return {};
      }
    } else if(action==="cloud_set"){
      if(latest.insertables.some((i:AttireInsertable)=>i.where==="front"||i.where==="rear")){
        gearConflict="请先取下占用下装的器具。";
        return {sheets:ctx.sheets};
      }
      next=CLOUD_SLOTS.reduce((a,slot)=>wearItem(a,slot,CLOUD_SET[slot],"old:"+slot+":"+CLOUD_SET[slot]),latest);
    } else if(action==="insert"){
      const where=String(body.where) as AttireInsertable["where"];
      gearConflict=insertionBlock(latest,where) || "";
      if(gearConflict) return {sheets:ctx.sheets};
      if (latest.insertables.length>=ATTIRE_INSERTABLE_MAX || String(body.name).trim().length>24) {
        gearConflict="器具数量或名称超限。";
        return {};
      }
      next=insertItem(latest,String(body.name),where);
    }
    const usesTools=action==="insert" || action==="pullout" || action==="restraint";
    if (usesTools) {
      gearConflict=toolConflict(latest,next,availableTools(ctx.items,me,ctx.sheets),String(body.name||"").trim());
      if (gearConflict) return {};
    }
    const nextSheets: Record<string, any> = { ...ctx.sheets };
    if (!isSelf) {
      const curRel = seedRelationState({ existing: curTarget.relationState });
      const shift = attireRelationDelta(curRel, { action, nextState: String(body?.state || ""), slot: String(body?.slot || ""), where: String(body?.where || "") });
      if (Object.keys(shift.delta).length) {
        const st = applyRelationDelta(curRel, shift.delta, shift.note, { kind: "attire" });
        relationAfter = shift.undressing ? tickPressure(st.next,"attire") : st.next;
        relationChangedOut = st.changed as Record<string, number>;
        relationNoteOut = shift.note;
      } else {
        relationAfter = curRel;
      }
    }
    nextSheets[target] = {
      ...curTarget,
      attire: next,
      updatedAt: new Date().toISOString(),
      ...(relationAfter ? { relationState: relationAfter } : {}),
    };
    if (usesTools) tools=availableTools(ctx.items,me,nextSheets);
    // v3.48.0：衣橱收藏 —— 你穿过的、给别人换上的，都留在藏衣阁里（换下来不会变回「未得」）
    try {
      const add: string[] = [];
      const named = String(body?.name || "").trim();
      if (action === "wear" && named) add.push(named);
      if (action==="cloud_set") {
        const owner=nextSheets[me]||{};
        let list=owner.customWardrobe;
        for (const slot of CLOUD_SLOTS) {
          const name=CLOUD_SET[slot];
          list=upsertCustomGarment(list,{name,slot,kind:"cloth",note:"云汐 · 三维分件",lore:""}).list;
          add.push(name);
        }
        nextSheets[me]={...owner,customWardrobe:list};
      }
      if (isSelf) {
        // 动作前与动作后的自己都算：直接换甲会把旧甲从 worn 顶掉，不快照就丢了
        for (const snap of [attire, next]) {
          const regular=everydayAttire(snap);
          const wornSnap = regular.worn as AnyRec;
          for (const sid of ATTIRE_SLOT_IDS) {
            const w = wornSnap[sid];
            if (w && w.state !== "off" && w.name) add.push(String(w.name));
            if (regular.off[sid]) add.push(String(regular.off[sid]));
          }
        }
      }
      const ownerBefore = ((nextSheets[me] as AnyRec | undefined) || {}) as AnyRec;
      const prevList = Array.isArray(ownerBefore.wardrobeOwned) ? (ownerBefore.wardrobeOwned as unknown[]) : [];
      const mergedList = mergeWardrobeOwned(prevList, add);
      if (mergedList.length !== prevList.length) nextSheets[me] = { ...ownerBefore, wardrobeOwned: mergedList };
    } catch { /* 收藏名单不阻断穿脱本身 */ }
    return { sheets: nextSheets };
  }).catch(error=>{
    if (!(error instanceof StateWriteError)) throw error;
    gearConflict=error.message;
  });

  if(gearConflict) return NextResponse.json({ok:false,error:gearConflict},{status:409});
  if (action==="save_look" || action==="forget_look") {
    return NextResponse.json({ok:true,change:changeLine,target:{name:target,attire:next}});
  }
  const fresh = await loadSession(sessionId);
  const freshSheets = (((fresh?.saga?.characterSheets || sheets) as AnyRec)[target]) as AnyRec | undefined;
  const freshAttire = attireOfSheetGendered(freshSheets);
  const freshGag = gagOf(freshAttire);

  // v3.45.0 v2：对他人衣装的每一笔改动，都让对方真实回应（LLM推演）——不能无反馈
  let reaction: AttireReaction | null = null;
  if (target !== me) {
    const bondLabel = bondLabelPost;
    try {
      const pr = buildAttireReactionPrompt({
        me, target, bondLabel, perm: effPerm,
        changeLine: `${me}对${target}${changeLine}`,
        action, ...(slotArg ? { slot: slotArg } : {}),
        attireLine: attireContextLine(target, next),
        round: roundNum,
        willingnessLine: willLine,
        actingLine,
        ...knowledgeFields,
      });
      const rawReaction = await completeText(pr.system, pr.user, { temperature: 0.85, maxTokens: 520, json: true }).catch((e) => { console.error("[attire/reaction] completeText failed:", e?.message || e); return ""; });
      reaction = parseAttireReaction(rawReaction);
      if (!reaction && rawReaction) console.error("[attire/reaction] parse failed, raw head:", rawReaction.slice(0, 160));
    } catch (e: any) { console.error("[attire/reaction] threw:", e?.message || e); /* 反应生成失败时用保底 */ }
    if (!reaction) {
      reaction = stockAttireReaction(effPerm, target, changeLine, will.level, !!knowledgeFields.stranger);
    }
    if (reaction?.more) reaction = await continueReactionSegments(reaction, { temperature: 0.8 });
  }

  // v3.82 统一世界事件（turnId=null 待下一主回合消费）+ 扒下的衣物进背包；同一 stateWriter 事务。
  let eventId = "";
  try {
    const eventSeed = (Math.floor(Math.random() * 0x7fffffff) ^ Date.now()) >>> 0;
    const removedSlot = String(body?.slot || "");
    const removed=(attire.worn as AnyRec)[removedSlot];
    // 工坊实物已有主人及编号，脱下不能生成第二件同名物品。
    const removedName = isWorkshopId(removed?.itemId) ? "" : String(removed?.name || "");
    const evOut = await stateWriter.updateSession<string>(sessionId, ({ ext: rawExt, round: latestRound, items, stateId }) => {
      const latestEvents = parseExtensions(rawExt).npcEvents;
      const nextEvents = appendEvent(latestEvents, {
        line: `${me}对${target}${changeLine}。`,
        kind: "attire",
        who: [me, target],
        knownBy: [me, target],
        round: latestRound || roundNum,
        weight: "notable",
        seed: eventSeed,
        turnId: null,
        source: "panel",
        action: target === me ? "attire" : "attire",
        target,
        outcome: action,
        ...(reaction ? { reaction } : {}),
        effects: {
          attire: changeLine,
          ...attireContinuitySnapshot(next),
          ...(Object.keys(relationChangedOut).length ? { relationChanged: relationChangedOut, relationNote: relationNoteOut } : {}),
          wounds: Array.isArray((next as AnyRec).wounds) ? (next as AnyRec).wounds.map((w: AnyRec) => `${w.method}${w.partLabel}`) : [],
        },
        at: Date.now(),
      });
      const added = nextEvents[nextEvents.length - 1];
      const stateWrites: Array<{ id: string; items: any[] }> = [];
      // 扒下的衣物 → 背包：「扒下来就是我们的获取了」
      if (target !== me && action === "remove" && removedName && stateId) {
        const nextItems = [...items, attireSpoil(removedName, me, target, latestRound || roundNum)];
        stateWrites.push({ id: stateId, items: nextItems });
      }
      return { patch: { npcEvents: nextEvents }, stateWrites, result: added?.id || "" };
    });
    eventId = evOut.result;
  } catch (e: any) { console.error("[attire] event write failed:", e?.message || e); }

  const autoOutfitOut = await autoOutfitImageEnabled().catch(() => false);
  return NextResponse.json({
    ok: true,
    change: changeLine,
    target: { name: target, attire: freshAttire },
    gag: { level: freshGag, talk: GAG_TALK_NOTE_SAFE(freshGag), chatBlocked: gagBlocksChat(freshGag) },
    ...(speechNote ? { speechNote } : {}),
    ...(reaction ? { reaction: reaction } : {}),
    willingness: willingnessSnapshot(will),
    ...(relationAfter && !isSelf ? { relation: relationView(relationAfter, { occasion }), relationNote: relationNoteOut, relationChanged: relationChangedOut } : {}),
    eventId,
    pending: true,
    ...(tools ? {tools} : {}),
    autoOutfitImage: autoOutfitOut,
  });
}

function parseExt(raw: unknown): { npcEvents: unknown[] } {
  try {
    const obj = typeof raw === "string" ? JSON.parse(raw) : raw;
    return { npcEvents: (obj as any)?.npcEvents || [] };
  } catch {
    return { npcEvents: [] };
  }
}
