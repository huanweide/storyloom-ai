import {dueForInspection,inspectDue} from "@/core/game/palace-inspection";
import {readdir} from "node:fs/promises";
import path from "node:path";
import {avatarFileHash} from "@/core/game/avatar";
import { parseAge } from "@/core/game/family-life";
import {reconcileCareer} from "@/core/game/justice-office";
import {normalizeJustice} from "@/core/game/justice";
import {confined} from "@/core/game/justice-prison";
import {isDeepNight} from "@/core/game/world-clock";
/* 城中生活 */
import {syncCity} from "@/core/game/city-server";
/**
 * /api/game/world/town —— 城镇沙盒统一接口（v3.88.0）
 *
 * GET  ?sessionId=...
 *   - 幂等调用 ensureLifeNpcSheets() 确保商业街/黑市/奴隶/竞技场全员拥有真实 characterSheets 角色卡；
 *   - 返回当前所在位置、在场 NPC、多段赶路状态 journey、钱囊、风声、各场地真卡名册（含头像索引）、
 *     以及最近封装胶囊记忆（不占主正文字数）。
 *
 * POST { sessionId, venue, target, text, actionKind? }
 *   - 在当前城镇背景位置与目标真卡 NPC 就地进行「封装推演」：
 *     1) checkVenueCoherence() 检查是否需要离场过渡（如正与神君对话却进暗牢自调教）；
 *     2) 调 LLM 生成 2–4 句场内即时回应（无 LLM 也有保底）；
 *     3) distillCapsuleLine() 蒸馏 ≤80 字客观经历胶囊，落盘 data/capsules/<sagaId>.json + ext.npcEvents；
 *     4) **绝不跳去正文页、绝不占主正文字数上限**。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/game-client";
import { parseExtensions } from "@/core/game/session-extensions";
import { appendEvent } from "@/core/game/world-memory";
import { normalizeEconomy } from "@/core/game/economy";
import { normalizeConsequenceState } from "@/core/game/consequence-state";
import { deriveWorldAttitude } from "@/core/game/transgression";
import { listPrisoners } from "@/core/game/dungeon";
import { ensureLifeNpcSheets, LIFE_NPC_SEEDS } from "@/core/game/town-life";
import { cityPortrait } from "@/core/game/city-portraits";
import { DEFAULT_TOWN_NPCS } from "@/core/game/town-npc";
import { normalizeJourney, checkVenueCoherence } from "@/core/game/scene-coherence";
import { capsuleToNpcEvent, distillCapsuleLine, loadCapsules, saveCapsule, type CapsuleVenue, type CapsuleVisibility } from "@/core/game/capsule-memory";
import { memoryTiersOf } from "@/core/game/npc-profile-seed";
import { seedRelationState } from "@/core/game/relation-state";
import { applyBodyTransition, protectBodyPatch } from "@/core/game/body-transition";
import { bodyActionBlock, bodyPrompt, bodyState, visibleBodyPrompt } from "@/core/game/body-state";
import { stateWriter } from "@/core/game/state-write";
import { attireOfSheetGendered, ATTIRE_SLOTS, ATTIRE_RESTRAINT_LABEL } from "@/core/game/attire";
import { looksLikePersonName } from "@/core/game/character-admission";
import { normalizePartyBuffs, normalizePartyMembers } from "@/core/game/town-gameplay";
import { corruptionTier, fameTier, normalizeReputeBook, reputeOf } from "@/core/game/reputation";
import { normalizeTrainingState } from "@/core/game/training-buttons";
import { workshopPost } from "@/core/game/workshop-site";
import { fixedPortraitOf, residentPortraitUrl } from "@/core/game/portrait-library";
import {
  applyAttirePatch,
  applyWorldStatsPatch,
  buildSelfAwarenessContext,
  buildWorldPatchInstruction,
  extractWorldPatch,
  formatSpeechWithGag,
  hasGagRestraint,
  hasSpreaderRestraint,
  inferTownNarrativePatch,
  isNudeAttire,
  normalizeShopBuffs,
  normalizeWorldItemGrants,
  normalizeTradeContracts,
  normalizeWorldStats,
  type WorldOutcomePatch,
} from "@/core/game/world-status";

export const dynamic = "force-dynamic";

type Rec = Record<string, any>;

const VENUES: CapsuleVenue[] = ["town", "market", "shop", "blackmarket", "arena", "dungeon"];

function toVenue(v: unknown): CapsuleVenue {
  const s = String(v || "town");
  if (s === "erotic" || s === "erotic-shop") return "blackmarket";
  return (VENUES.includes(s as CapsuleVenue) ? s : "town") as CapsuleVenue;
}

function summarizeSheet(name: string, sheet: Rec, sagaId: string, isSelf: boolean, files:Set<string>) {
  const rs = seedRelationState({ existing: sheet?.relationState });
  return {
    name,
    age:parseAge(sheet?.age),
    isSelf,
    title: String(sheet?.title || (isSelf ? "本人" : "城中人")),
    role: String(sheet?.role || ""),
    faction: String(sheet?.faction || ""),
    gender: sheet?.gender === "male" ? "male" : "female",
    bio: String(sheet?.bio || (sheet?.origin==="town-night" ? sheet?.profile : "") || "").slice(0, 120),
    townVenue: sheet?.townVenue ? String(sheet.townVenue) : undefined,
    isTownNpc: Boolean(sheet?.isTownNpc),
    forSale: Boolean(sheet?.forSale),
    slavePrice: Number(sheet?.slavePrice) || undefined,
    arenaRank: sheet?.arenaRank ? String(sheet.arenaRank) : undefined,
    imprisoned: Boolean(rs.imprisoned),
    dead: Boolean(sheet?.dead || rs.dead),
    axes: rs.axes,
    avatarUrl: sheet?.avatarVersion || sheet?.family?.childId || (files.size>0 && files.has(avatarFileHash(name)))
      ? `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}`
      : fixedPortraitOf(name) ||
        (sheet?.isTownNpc && name==="锦娘" ? cityPortrait("female",4) :
        sheet?.isTownNpc && name==="老赵" ? cityPortrait("male",3) :
        sheet?.isTownNpc && name==="老瘸" ? cityPortrait("male",5) :
        sheet?.origin==="town-resident" && /^\/weaver\/ward\/city\/(?:female|male)-[0-5]\.webp$/.test(sheet.portrait) ? sheet.portrait :
        sheet?.origin==="town-night" && /^\/weaver\/ward\/night\/portrait-[a-z]+\.webp$/.test(sheet?.portrait)?sheet.portrait:
        /^\/portraits\/ancient\/[a-z0-9-]+\.webp$/.test(sheet?.portrait)?sheet.portrait:residentPortraitUrl(name, sheet)),
  };
}

import {publicVisit,syncNightCast} from "@/core/game/night-story-server";
import {streetCast} from "@/core/game/town-residents";
import {visitView} from "@/core/game/town-visit";
import {sealWithdrawnAccord} from "@/core/game/palace-service-server";
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sessionId = String(url.searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });

    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        sagaId: true,
        currentRound: true,
        extensions: true,
        states:{take:1,orderBy:{round:"desc"},select:{items:true}},
        saga: { select: { id: true, playAsName: true, characterSheets: true, sourceSnapshot: true } },
      },
    });
    if (!session || !session.saga) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });

    const sagaId = session.sagaId || session.saga.id;
    const me = String(session.saga.playAsName || "").trim() || "主角";
    const rawSheets = (session.saga.characterSheets && typeof session.saga.characterSheets === "object"
      ? session.saga.characterSheets
      : {}) as Record<string, Rec>;

    // 全员真人 NPC 幂等建卡：首次打开城镇即补齐，绝不覆盖已有卡
    const ensured = ensureLifeNpcSheets(rawSheets);
    if (ensured.changed && sagaId) {
      await stateWriter.updateSheets(sagaId, ({ sheets: latest }) => {
        const res = ensureLifeNpcSheets(latest as Record<string, Rec>);
        return res.changed ? { sheets: res.sheets, result: res.createdNames } : { result: [] };
      }).catch(() => {});
    }
    const sheets = ensured.sheets;
    if(Object.keys(streetCast(sagaId,sheets,me)).length){
      const seeded=await stateWriter.updateSheets(sagaId,({sheets:latest})=>{
        const added=streetCast(sagaId,latest,me)
        return Object.keys(added).length?{sheets:{...latest,...added}}:{}
      })
      Object.assign(sheets,seeded.sheets)
    }
    const ext = parseExtensions(session.extensions) as Rec;
    if(dueForInspection(ext)){
      const current=await stateWriter.updateSession(sessionId,({ext:live})=>({withSheets:{sagaId,settle(latest){
        // 在队列里再读一次，防止并发的交涉或新一天覆盖。
        const note=inspectDue(live,latest);if(!note)return {};Object.assign(sheets,latest);return {saveSheets:true,patch:{townVisit:live.townVisit,repute:live.repute}};
      }}}));
      Object.assign(ext,current.ext);
    }
    // 夜班复用在任巡捕。首次入夜建档，后续只在缺员时递补。
    const duty=ext.justice?.career?.seats;
    if(isDeepNight(ext.clock?.period ?? 0)&&(!duty||["patrol_runner","patrol_captain","commander"].some(k=>{
      const sh=sheets[duty[k]];return !sh||sh.dead||sh.relationState?.dead||sh.alive===false;
    }))){
      const next=await stateWriter.updateSession(sessionId,async({ext:latest,round})=>{
        const law=normalizeJustice(latest.justice);
        const roster=await stateWriter.updateSheets(sagaId,({sheets:current})=>{
          const staffed=reconcileCareer({career:law.career,sheets:current,me,round});
          law.career=staffed.career;
          return staffed.sheetsChanged?{sheets:staffed.sheets}:{};
        });
        Object.assign(sheets,roster.sheets);
        return {patch:{justice:law},result:law};
      });
      ext.justice=next.result;
    }
    const townItems=Array.isArray(session.states[0]?.items)?session.states[0].items:[];
    let nightView=visitView(ext,me,sheets,townItems);
    if(nightView.v.venue==="manor"&&JSON.stringify(ext.townVisit?.estate)!==JSON.stringify(nightView.entry.estate)){
      await stateWriter.updateSession(sessionId,({ext:latest,round})=>{
        const local=visitView(latest,me,sheets);
        if(round!==session.currentRound||local.v.revision!==nightView.v.revision)return {};
        return {patch:{townVisit:local.v}};
      });
    }
    if(sagaId&&["manor","inn","homes","palace"].includes(nightView.v.venue)){
      const updated=await syncNightCast(sagaId,nightView,session.currentRound);
      if(updated)Object.assign(sheets,updated);
    }


    if(sagaId)nightView=await syncCity(sagaId,ext,me,sheets,session.currentRound,undefined,undefined,townItems);
    if(nightView.palace&&nightView.v.palace.service.shift?.accord?.closed&&!ext.townVisit?.palace?.service?.shift?.accord?.closed)
      await sealWithdrawnAccord(sessionId,nightView);
    const econ = normalizeEconomy(ext.economy, typeof session.saga.sourceSnapshot === "string" ? session.saga.sourceSnapshot : "");
    const cons = normalizeConsequenceState(ext.consequences);
    const att = deriveWorldAttitude(cons.transgression);
    const prisoners = listPrisoners(cons.dungeon, sheets);
    const journey = normalizeJourney(ext.journey);
    const currentPlace = String(ext.places?.current || "").trim();
    const presentNames = Array.isArray(ext.places?.present)
      ? ext.places.present.map((x: unknown) => String(x || "").trim()).filter((n: string) => n && n !== me)
      : [];

    const isCleanName = (n: string) =>
      looksLikePersonName(n) && /[\u4e00-\u9fa5A-Za-z]/.test(n) && !/^(角色|位姑娘)$/.test(n);
    // 旧档导入的头像可能没有版本号。一次列出当前游戏本的文件名，避免每张空卡都请求一次 404。
    const files = new Set((await readdir(path.join(process.cwd(),"data","avatars",sagaId)).catch(()=>[] as string[]))
      .filter(f=>/\.(png|jpeg|webp)$/.test(f)).map(f=>path.parse(f).name));
    const allCards = Object.entries(sheets)
      .filter(([name, s]) => name && s && typeof s === "object" && (name === me || isCleanName(name)))
      .map(([name, s]) => summarizeSheet(name, s as Rec, sagaId, name === me,files));

    if(nightView.v.venue==="merchant-street" && (nightView.v.room==="sword"||nightView.v.room==="cloth")){
      const post=workshopPost(ext,nightView.v.room,sheets);
      if(nightView.people.includes(post.name)&&!Object.hasOwn(sheets,post.name))
        allCards.push(summarizeSheet(post.name,post,sagaId,false,files));
    }
    // 确保主角卡也有头像索引
    if (!allCards.some((c) => c.name === me)) {
      allCards.unshift(summarizeSheet(me, {}, sagaId, true,files));
    }

    const capsules = loadCapsules(sagaId, { sessionId, limit: 20 });
    const meSheet = sheets[me] || {};
    const meAttire = attireOfSheetGendered(meSheet);
    const meStats = normalizeWorldStats(meSheet.worldStats);
    const shopBuffs = normalizeShopBuffs(ext.shopBuffs);
    const tradeContracts = normalizeTradeContracts(ext.tradeContracts);
    const meTags: string[] = [];
    if (isNudeAttire(meAttire)) meTags.push("全裸");
    if (hasSpreaderRestraint(meAttire)) meTags.push("分腿器");
    if (hasGagRestraint(meAttire)) meTags.push("口球");
    if ((meAttire.restraints || []).includes("blindfold")) meTags.push("蒙眼");
    if ((meAttire.restraints || []).includes("collar")) meTags.push("项圈");
    if ((meAttire.restraints || []).includes("leash")) meTags.push("牵绳");

    const partyMembers = normalizePartyMembers(ext.partyMembers).filter(n=>!confined(ext.justice,n,nightView.clock.day));
    const partyBuffs = normalizePartyBuffs(ext.partyBuffs);
    const reputeBook = normalizeReputeBook(ext.repute);
    const meRep = reputeOf(reputeBook, me);
    const meCorruption = Math.max(meStats.corruption, meRep.corruption ?? 0);
    const meClothing = ATTIRE_SLOTS
      .filter(({ id }) => Boolean(meAttire.worn?.[id]?.name))
      .map(({ id, label }) => `${label}·${meAttire.worn[id]!.name}`);
    const meRestraints = (meAttire.restraints || []).map((r) => (ATTIRE_RESTRAINT_LABEL as Record<string, string>)[r] || r);

    return NextResponse.json({
      ok: true,
      sagaId,
      me,
      round: Math.max(1, Number(session.currentRound) || 1),
      visit: publicVisit(nightView,sheets,townItems),
      currentPlace,
      presentNames,
      journey,
      wallet: { amount: econ.wallet.amount, currency: econ.wallet.currency },
      attitude: {
        enforcementAttention: att.enforcementAttention,
        levelLabel: att.levelLabel,
        fearSpread: att.fearSpread,
      },
      prisonerCount: prisoners.length,
      prisonerNames: prisoners.map((p) => p.name),
      cards: allCards,
      venueDefaults: [...DEFAULT_TOWN_NPCS,...LIFE_NPC_SEEDS].map((n) => ({ name: n.name, townVenue: n.townVenue })),
      capsules,
      partyMembers,
      partyBuffs,
      meStatus: {
        tags: meTags,
        stats: { ...meStats, corruption: meCorruption },
        nude: isNudeAttire(meAttire),
        gagged: hasGagRestraint(meAttire),
        spreader: hasSpreaderRestraint(meAttire),
        clothing: meClothing,
        restraints: meRestraints,
        hp: typeof meSheet.status?.hp === "number" ? meSheet.status.hp : null,
        spirit: typeof meSheet.status?.spirit === "number" ? meSheet.status.spirit : null,
        mood: typeof meSheet.status?.mood === "string" ? meSheet.status.mood : "",
      },
      meRepute: {
        fame: meRep.fame,
        fameTier: fameTier(meRep.fame),
        corruption: meCorruption,
        corruptionTier: corruptionTier(meCorruption),
      },
      shopBuffs,
      tradeContracts,
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "读取城镇失败" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Rec;
    const sessionId = String(body.sessionId || "").trim();
    const text = String(body.text || "").replace(/\s+/g, " ").trim().slice(0, 200);
    const venue = toVenue(body.venue);
    if (!sessionId || !text) return NextResponse.json({ ok: false, error: "请输入你想说的话或行动" }, { status: 400 });

    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        sagaId: true,
        currentRound: true,
        extensions: true,
        saga: { select: { id: true, playAsName: true, characterSheets: true } },
      },
    });
    if (!session || !session.saga) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });

    const sagaId = session.sagaId || session.saga.id;
    const me = String(session.saga.playAsName || "").trim() || "主角";
    const round = Math.max(1, Number(session.currentRound) || 1);
    const sheets = (session.saga.characterSheets && typeof session.saga.characterSheets === "object"
      ? session.saga.characterSheets
      : {}) as Record<string, Rec>;
    const target = String(body.target || "").trim() || me;
    const targetSheet = sheets[target] || {};
    const ext = parseExtensions(session.extensions) as Rec;
    const currentPlace = String(ext.places?.current || "").trim();
    const presentNames = Object.keys(sheets).filter((n) => n !== me && n !== target).slice(0, 4);
    const actionKind = (body.actionKind || (venue === "dungeon" ? (target === me ? "self_private" : "other_dungeon") : venue === "arena" ? "fight" : (venue === "shop" || venue === "blackmarket") ? "trade" : "talk")) as any;

    const coherence = checkVenueCoherence({
      venue: venue === "market" ? "market" : venue,
      actionKind,
      currentPlace,
      presentNpcs: presentNames,
      targetName: target,
    });

    const isSelf = target === me;
    const rawVenue = String(body.venue || "town");
    const roleDesc = String(targetSheet.role || targetSheet.title || "");
    const bioDesc = String(targetSheet.bio || "");
    const rs = seedRelationState({ existing: targetSheet.relationState });
    const meSheet = sheets[me] || {};
    const meAttire = attireOfSheetGendered(meSheet);
    const meStats = normalizeWorldStats(meSheet.worldStats);
    const actionType=actionKind==="fight"?"combat":actionKind==="travel"?"explore":body.actionKind==="talk"?"speech":actionKind==="undress"?"hand":"custom";
    const blocked=bodyActionBlock(meSheet,{actionType,actionText:text});
    if(blocked)return NextResponse.json({ok:false,error:blocked},{status:409});
    const selfCtx = buildSelfAwarenessContext(me, meAttire, meStats);
    const speech = formatSpeechWithGag(text, meAttire);
    const meTraining = normalizeTrainingState(meSheet.trainingState, meSheet.relationState?.axes);
    const targetTraining = isSelf ? null : normalizeTrainingState(targetSheet.trainingState, targetSheet.relationState?.axes);
    const ruleLines: string[] = [];
    if (meTraining.customRules.length) {
      ruleLines.push(
        `【${me}亲口给自己定下的规矩】${meTraining.customRules.map((r) => `「${r}」`).join("、")}。${me}对这些规矩有自我意识：说话时必须照规矩自称/称呼；若因害羞、难为情或抗拒做不到，必须在${me}的言行或旁白里写出${me}的自我认知（例如“好害羞，不想自称……”），不要装作没这回事。`,
      );
    }
    if (targetTraining?.customRules.length) {
      ruleLines.push(
        `【${target}身上的自定规矩】${targetTraining.customRules.map((r) => `「${r}」`).join("、")}。${target}对身上的规矩是有意识的；若违反，旁白要写出${target}自己意识到违背了哪条规矩。`,
      );
    }
    const rulePrompt = ruleLines.join("\n");
    const buffsNow = normalizeShopBuffs(ext.shopBuffs);
    const contractsNow = normalizeTradeContracts(ext.tradeContracts);
    const relContracts = contractsNow.filter((c) => c.withNpc === target && c.status === "active");
    const relBuffs = buffsNow.filter((b) => (b.shopkeeper === target || b.shopkeeper === "*") && (!b.expiresRound || round <= b.expiresRound));
    const realmLine = meSheet.realm || meSheet.level ? `主角境界/身份：${meSheet.realm || meSheet.level}` : "";

    let rawReply = "";
    try {
      rawReply = await completeText(
        `你正在为互动小说的城镇沙盒生成一段 2–4 句的即时现场自由推演（不推进主线正文，绝不写任何括号规则自检）。\n` +
          `场地：${rawVenue}；主角：${me}；当前面对：${target}${isSelf ? "（本人独处）" : `（${roleDesc}）`}。\n` +
          (bioDesc ? `对象小传：${bioDesc}。\n` : "") +
          (realmLine ? `${realmLine}。\n` : "") +
          (isSelf ? "" : `关系轴：好感${rs.axes.affection}/信任${rs.axes.trust}/情动${rs.axes.desire}/畏惧${rs.axes.fear}。\n`) +
          (relBuffs.length ? `已生效交易优惠：${relBuffs.map((b) => b.label).join("、")}。\n` : "") +
          (relContracts.length ? `双方记着的契约/承诺：${relContracts.map((c) => c.terms).join("；")}。\n` : "") +
          (selfCtx ? `\n${selfCtx}\n` : "") +
        [bodyPrompt(meSheet,me),visibleBodyPrompt(meSheet,me),isSelf?"":bodyPrompt(targetSheet,target)].filter(Boolean).join("\n")+"\n" +
          (rulePrompt ? `\n${rulePrompt}\n` : "") +
          (coherence.requiresLeave ? `\n前提衔接：${coherence.transitionLine}\n` : "") +
          `\n【自由推演法则】留白至上！店长/旁人可以根据你的真实衣着、口球、分腿器、境界与谈话内容自由反应——接受讲价、被威压吓住、要求交换条件（如触碰/人情/承诺）、给你披衣服、解开束缚、或拒绝赶人；若你选择带状态外出，也会按处境自由遇人（路人/执法/故人/好色者或安然躲过），绝不套死模板。\n` +
          buildWorldPatchInstruction() +
          `\n【输出格式】先写 2–3 句现场推演；若真的发生了状态变化（穿衣、解开束缚、主角得到物品、数值/交易变化等），紧接在末尾另起一行输出完整的一行 <world_patch>{...}</world_patch>，不要在标签内写注释或换行，也不要拖长正文导致 JSON 被截断。`,
        `${me}此刻的行动/原话：${speech.text}`,
        { temperature: 0.85, maxTokens: 720 },
      );
      rawReply = String(rawReply || "").trim();
    } catch {
      rawReply = "";
    }
    const { cleanText, patch: parsedPatch } = extractWorldPatch(rawReply);
    let reply = cleanText;
    if (!reply && (bodyState(meSheet).tags.length || (!isSelf && bodyState(targetSheet).tags.length))) {
      return NextResponse.json({ok:false,error:"未能确认现场结果，请重试。"},{status:503});
    }
    if (!reply) {
      if (speech.gagged) {
        reply = isSelf
          ? `嘴里堵着口球，你只能发出「${speech.muffle}」的低哑声息。`
          : `${target}扫见你唇间的口球，唇角微动：「${speech.muffle}？口里堵着东西呢，是想指给我看，还是先让我给你取了？」`;
      } else {
        reply = isSelf
          ? `你独自停在石室阴影里，照着心念完成「${text.slice(0, 28)}」——四周静悄悄的，没有惊动外人。`
          : `${target}听了你的话，目光在你身上停了片刻，按眼下的身份与分寸应了一句。这段经过已封存在此地，没有打乱主线。`;
      }
    }

    // v3.94：LLM 偶尔漏输出/截断 world_patch，或只说了取下口球/披衣却没写字段。
    // 先做保守叙述兜底（只认明确的取下口球、给主角披/穿外衣），再把物品字段规范化。
    let patch: WorldOutcomePatch | null = parsedPatch ? { ...parsedPatch } : null;
    const inferred = inferTownNarrativePatch(reply, meAttire);
    if (inferred) {
      patch = patch || {};
      const pAttire = patch.attire || {};
      const iAttire = inferred.attire || {};
      const wearMap = new Map<string, { slot: string; name: string }>();
      for (const w of pAttire.wear || []) wearMap.set(String(w.slot), w);
      for (const w of iAttire.wear || []) if (!wearMap.has(String(w.slot))) wearMap.set(String(w.slot), w);
      const removeRestraint = Array.from(new Set([...(pAttire.removeRestraint || []), ...(iAttire.removeRestraint || [])]));
      patch.attire = {
        ...pAttire,
        ...(iAttire.clearAllRestraints ? { clearAllRestraints: true } : {}),
        ...(wearMap.size ? { wear: Array.from(wearMap.values()) } : {}),
        ...(removeRestraint.length ? { removeRestraint } : {}),
      };
      // 同一件物品 LLM 已写入 items 时，兜底不再重复叠加数量（避免口球 ×2）
      const existingItemNames = new Set(
        (patch.items || []).map((it) => String((it as { name?: unknown })?.name ?? "").trim()).filter(Boolean),
      );
      const extraItems = (inferred.items || []).filter((it) => !existingItemNames.has(it.name));
      if (extraItems.length) patch.items = [...(patch.items || []), ...extraItems];
    }
    const hadGag = (meAttire.restraints || []).includes("gag");
    const removesGag = Boolean(patch?.attire?.clearAllRestraints) || Boolean(patch?.attire?.removeRestraint?.some((r) => String(r) === "gag"));
    let grants = normalizeWorldItemGrants(patch?.items);
    // 取下口球并交还主角 → 背包一定得到「口球」（LLM 只写 removeRestraint 时自动补齐）
    if (hadGag && removesGag && !grants.some((g) => g.name === "口球")) {
      grants = normalizeWorldItemGrants([
        ...grants,
        { name: "口球", quantity: 1, category: "other", source: "被取下后交还", description: "刚从嘴里取下的口球。" },
      ]);
    }
    if (patch && grants.length) patch.items = grants;

    // 真实回写 <world_patch> 与对方关系摘要：合并为单次写卡（减少一半锁与序列开销）
    const visibility: CapsuleVisibility =
      venue === "arena" ? "public" : (venue === "dungeon" || venue === "blackmarket") ? "secret" : "witnessed";
    const summary = distillCapsuleLine({
      venue,
      actor: me,
      target,
      action: text.slice(0, 28),
      outcome: reply.replace(/[。！\n].*$/, "").slice(0, 28),
    });

    const capsule = saveCapsule({
      sagaId,
      sessionId,
      venue,
      round,
      actor: me,
      target,
      action: text,
      detail: `${me}：${text}\n${target}：${reply}`,
      summary,
      visibility,
      knownBy: visibility === "public" ? [me, target, ...presentNames] : [me, target],
    }, { tiers: memoryTiersOf(sheets, me) });

    let appliedNotes: string[] = [];
    if (patch?.attire || patch?.stats || patch?.conditions || (!isSelf && sheets[target])) {
      await stateWriter.updateSheets(sagaId, ({ sheets: latestSheets }) => {
        const latestAll = { ...(latestSheets as Record<string, Rec>) };
        let changed = false;
        if (patch?.attire || patch?.stats || patch?.conditions) {
          const latestMe = latestAll[me] || {};
          const transition=applyBodyTransition(latestMe,patch.conditions,meSheet);
          const nextMe: Rec = { ...transition };
          let meChanged = transition!==latestMe;
          const attirePatch=protectBodyPatch(attireOfSheetGendered(latestMe),meAttire,patch.attire);
          if (attirePatch && patch.attire) {
            nextMe.attire = applyAttirePatch(latestMe.attire, attirePatch);
            meChanged = true;
            if (patch.attire.clearAllRestraints) appliedNotes.push("束缚已全部解除");
            else if (patch.attire.removeRestraint?.length) appliedNotes.push(`解除${patch.attire.removeRestraint.length}项束缚`);
            if (patch.attire.wear?.length) appliedNotes.push(`穿上「${patch.attire.wear.map((w) => w.name).join("、")}」`);
            if (patch.attire.addMark?.length) appliedNotes.push(`留痕「${patch.attire.addMark.join("、")}」`);
          }
          if (patch.stats) {
            const nextStats = applyWorldStatsPatch(latestMe.worldStats, patch.stats);
            nextMe.worldStats = nextStats;
            meChanged = true;
            if (patch.stats.corruptionDelta) appliedNotes.push(`堕落 ${patch.stats.corruptionDelta > 0 ? "+" : ""}${patch.stats.corruptionDelta}`);
            if (patch.stats.sexPartnersDelta) appliedNotes.push(`性爱人数 +${patch.stats.sexPartnersDelta}`);
            if (patch.stats.exposureDelta) appliedNotes.push(`公开露出 +${patch.stats.exposureDelta}`);
          }
          if (meChanged) {
            nextMe.updatedAt = capsule.at;
            latestAll[me] = nextMe;
            changed = true;
          }
        }
        if (!isSelf && latestAll[target]) {
          const curSheet = latestAll[target];
          const latestRs = seedRelationState({ existing: curSheet.relationState });
          const nextRs = {
            ...latestRs,
            history: [...(latestRs.history || []), { at: capsule.at, kind: `capsule:${venue}`, text: summary, deltas: {} }].slice(-8),
            updatedAt: capsule.at,
          };
          latestAll[target] = { ...curSheet, relationState: nextRs, updatedAt: capsule.at };
          changed = true;
        }
        if (!changed) return { result: false };
        return { sheets: latestAll, result: true };
      }).catch((e: unknown) => {
        console.warn("[town POST] updateSheets failed:", e instanceof Error ? e.message : e);
      });
    }

    // 把精简经历胶囊 + 交易 Buff + 契约写进 session extensions；v3.94：本回合获得的物品同步写进 GameState.items
    await stateWriter.updateSession(sessionId, ({ ext: latestExt, items: latestItems, stateId: latestStateId }) => {
      const le = latestExt as Rec;
      const evInput = capsuleToNpcEvent(capsule);
      const nextEvents = appendEvent(le.npcEvents, {
        ...evInput,
        turnId: null,
        source: "panel",
        action: "town:chat",
        target,
        outcome: summary,
      });
      const extPatch: Rec = { npcEvents: nextEvents };
      if (patch?.buff && patch.buff.label) {
        const curBuffs = normalizeShopBuffs(le.shopBuffs);
        const nb = {
          id: `sb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          shopkeeper: String(patch.buff.shopkeeper || target).trim(),
          label: String(patch.buff.label).trim().slice(0, 40),
          discountPct: Math.max(0, Math.min(100, Math.round(Number(patch.buff.discountPct) || 0))),
          freeNext: Boolean(patch.buff.freeNext),
          ...(Number.isFinite(Number(patch.buff.remainingUses)) && Number(patch.buff.remainingUses) > 0 ? { remainingUses: Math.round(Number(patch.buff.remainingUses)) } : {}),
          ...(Number.isFinite(Number(patch.buff.expiresInRounds)) && Number(patch.buff.expiresInRounds) > 0 ? { expiresRound: round + Math.round(Number(patch.buff.expiresInRounds)) } : {}),
          ...(patch.buff.note ? { note: String(patch.buff.note).slice(0, 80) } : {}),
          createdAt: capsule.at,
        };
        extPatch.shopBuffs = [...curBuffs, nb].slice(-16);
        appliedNotes.push(`获得优惠「${nb.label}」`);
      }
      if (patch?.contract && patch.contract.terms) {
        const curCons = normalizeTradeContracts(le.tradeContracts);
        const nc = {
          id: `tc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          withNpc: String(patch.contract.withNpc || target).trim(),
          terms: String(patch.contract.terms).trim().slice(0, 120),
          owedBy: patch.contract.owedBy === "npc" ? "npc" as const : "player" as const,
          status: "active" as const,
          round,
          createdAt: capsule.at,
        };
        extPatch.tradeContracts = [...curCons, nc].slice(-24);
        appliedNotes.push(`立下契约「${nc.terms.slice(0, 18)}」`);
      }
      const stateWrites: Array<{ id: string; items: unknown[] }> = [];
      if (grants.length && latestStateId) {
        const nextItems: Rec[] = Array.isArray(latestItems) ? latestItems.map((x) => ({ ...(x as Rec) })) : [];
        for (const g of grants) {
          if (nextItems.some(it=>it?.craft && it.name===g.name)) continue;
          const idx = nextItems.findIndex((it) => it && String(it.name) === g.name && (!it.owner || it.owner === me || it.owner === "主角"));
          if (idx >= 0) {
            const prevQty = Number(nextItems[idx].quantity) || 1;
            nextItems[idx] = { ...nextItems[idx], quantity: Math.min(99, prevQty + g.quantity) };
          } else {
            nextItems.push({
              name: g.name,
              quantity: g.quantity,
              category: g.category,
              source: g.source,
              acquiredRound: round,
              owner: me,
              custom: true,
              ...(g.description ? { description: g.description } : {}),
            });
          }
          appliedNotes.push(`获得「${g.name}」×${g.quantity}`);
        }
        stateWrites.push({ id: latestStateId, items: nextItems });
      }
      return { patch: extPatch, result: true, ...(stateWrites.length ? { stateWrites } : {}) };
    });

    return NextResponse.json({
      ok: true,
      reply,
      capsule,
      coherence,
      gagged: speech.gagged,
      appliedNotes,
      patch: patch || null,
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "场内推演失败" }, { status: 500 });
  }
}
