import { visibleFighterCard } from "@/core/game/battle-formation";
/**
 * 游戏本 · 角色卡（个人界面）
 *
 * GET    /api/game/saga/[sagaId]/characters
 *   → { ok, playAsName, sheets: { [name]: CharacterSheet }, candidates: [{name, role, brief}] }
 *   合并三方来源：saga.characterSheets（玩家/引擎已编辑的档案）> 前传快照角色 > 项目角色卡
 *
 * PATCH  /api/game/saga/[sagaId]/characters
 *   body: { name: string, patch: Partial<CharacterSheet> }
 *   → 合并写入 characterSheets[name]（表单逐项填，未填的字段保留）
 *
 * 设计说明：这是「人」的档案；GameState.entities 是「这一轮谁在场」的引擎识别结果。
 * 两者解耦——档案不随轮次清空，跨章持久。
 */

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getApprovedCharacters } from "@/lib/approved-cards";
import { admissionReason, looksLikePersonName, shouldAdmitCard, sortRoster } from "@/core/game/character-admission";
import { dedupeRoster } from "@/core/game/semantic-identity";
import { proseStyleError } from "@/core/game/game-prose";
import { normalizeWorldSettings } from "@/core/game/npc-line";
import { readNarrative, writeEnvelope, envelopeSeeds } from "@/core/game/narrative/ledger";
import { buildCharacterSheetWrite } from "@/core/game/character-sheet-write";
import { normalizeFamily } from "@/core/game/family-life";
import { parseExtensions } from "@/core/game/session-extensions";
import { buildIntimacyLedger } from "@/core/game/intimacy-ledger";
import { corruptionTier, fameTier, normalizeReputeBook, reputeOf } from "@/core/game/reputation";
import { deriveArousalSnapshot, normalizeWorldStats } from "@/core/game/world-status";
import { CAPSULE_CAP_PER_SAGA, readCapsuleDoc } from "@/core/game/capsule-memory";
import { hydrateNpcProfile } from "@/core/game/npc-profile-seed";
import { editSaga, stateWriter } from "@/core/game/state-write";
import { visiblePromises } from "@/core/game/visible-career";

type Params = { params: Promise<{ sagaId: string }> };

export interface CharacterSheet {
  /**
   * 他自己记下的经历（2026-11-30）。
   * 章纲是客观台账，这是「他用自己的话记的那一条」——第一人称、带口气、只给他本人看。
   */
  experiences?: Array<{ chapter: number; round?: number; text: string; at?: string }>;
  name: string;
  role?: string;          // 身份 / 职业
  title?: string;         // 头衔 / 称号
  age?: string;
  /** 性别由玩家明确填写；用于双修资格、孕育与亲属称谓。 */
  gender?: string;
  /** 家庭系统写入的只读关联：孩子 id、双亲、出生日与成长阶段。 */
  family?: { childId?: string; parents?: string[]; birthDay?: number; stage?: string; age?: number; avatarKey?: string; avatarVersion?: number };
  /**
   * 势力 / 门派 / 阵营（2026-11-27）：他在哪一边。
   * 不是"职业"——铁匠是职业，漕帮是他跟谁一伙。
   */
  faction?: string;
  /**
   * 境界 / 修为 / 官阶（2026-11-27）：这个世界怎么衡量一个人的强弱。
   * 修仙是"筑基三层"，武侠是"后天"，官场是"从六品"，都市可能没有。
   * 由 LLM 按世界观给，玩家可改。
   */
  realm?: string;
  appearance?: string;    // 外貌
  personality?: string;   // 性格
  /** 说话习惯（他开口是什么味） */
  speech?: string;
  /** 三行人格锚（决定"他是不是他本人"） */
  core?: string[];
  background?: string;    // 背景故事
  abilities?: string[];   // 能力 / 技能 / 金手指（检定时作为加成依据）
  status?: {
    hp?: number;          // 体力 0-100
    spirit?: number;      // 精神 0-100
    desire?: number;      // 欲念 0-100（身体流 · 2026-12-19）
    injury?: string;      // 伤势描述
    mood?: string;        // 当前情绪
    location?: string;    // 所在位置
  };
  /** 身体剪影模型（身体触摸面板 · 2026-12-19）：男女两套部位、自定义部位名/语义、缺失状态 */
  body?: unknown;
  /** 身体自定义互动（触摸/击打/摧毁之外的玩家自定义行为） */
  bodyInteractions?: unknown[];
  /** 是否已被禁锢：没禁锢不能摧毁（砍断）部位 */
  restrained?: boolean;
  /**
   * 关系（2026-11-27 分类）：
   *   kind = kin   家族（父/母/兄/姐/子/女/叔伯）
   *   kind = close 亲密（道侣/挚友/师父/结义）
   *   kind = other 其余（仇人/对手/相识）
   * 旧数据没有 kind，界面按 relation 的字面兜底归组。
   */
  relations?: Array<{ name: string; relation: string; level?: number; kind?: "kin" | "close" | "other" }>;
  notes?: string;         // 自由备注（玩家自己记）
  isPlayer?: boolean;     // 是否玩家当前扮演
  dead?: boolean;         // 退场死亡：排序垫后，卡仍可打开（character-admission.ts）
  exitRound?: number;     // 死在第几回合（kill 成功由引擎写，或玩家手动标）
  /** 显式别名（2026-11-26）：正文点到别名时定向到本卡。不填=不给语义定向，绝不靠字猜。 */
  aliases?: string[];
  /** 长期记忆（他第一人称的自述）：聊天/正文共用，换章跟着卡走 */
  memory?: string;
  /** 长期记忆写到第几轮（判断是否需要再总结） */
  memoryRound?: number;
  revealed?: {            // 探查所得（inspect 路由写入）：看清了什么就永久知道什么
    insight?: string;     // 底细洞察（探查成功后生成的一条「他没说但你看出来了」）
    inventory?: Array<{ name: string; desc?: string; round: number }>;
  };
  /**
   * 允许他"自己过日子"（2026-11-23）：默认关。
   * 关着 = 一次模型都不调；打开后每点一次「推进一拍」最多问他一次（与其他 live 的人合并成一次调用）。
   */
  live?: boolean;
  /** 他上一拍做了什么（引擎写，玩家只读；卡上显示一行） */
  lastAct?: { line: string; round: number };
  /**
   * 他手上正在办的那件事（引擎写，`npc-line.ts`）：零模型、每轮推一格。
   * 办成之后东西进 `GameItem`（owner = 他），角色卡的「个人背包」里就能看到。
   */
  pursuit?: {
    what: string;
    /** 办到第几步（1 起） */
    step: number;
    /** 一共几步（step 到 of 即办完） */
    of: number;
    since: number;
    place?: string;
    yield?: { name: string; category: "equipment" | "quest" | "consumable" | "currency"; note?: string };
  };
  /** 他作为扮演者时的好感账存档（换视角时归档，2026-11-26） */
  viewRelations?: Record<string, Record<string, { level?: number; reason?: string }>>;
  /** 他干成过的事（引擎写，最多 8 条）：卡上看得见，不是旁白 */
  deeds?: Array<{ round: number; text: string }>;
  /**
   * 他这一世（引擎写，最多 12 章）：每一章是与他本人同一条生成管线写的正文，
   * 章节列表就是他的传记目录。**不进玩家的正文流**，玩家只遇到结果。
   */
  chapters?: Array<{ title: string; round: number; text: string }>;
  updatedAt?: string;
}

import { readdir } from "node:fs/promises";
import path from "node:path";
import { bodyState } from "@/core/game/body-state";
import { createRelationReader } from "@/core/game/character-relation";
import { moodOf } from "@/core/game/relation-state";
import { currentOutfit, outfitIdentity } from "@/core/game/current-outfit";
import { promptOverrideHash, normalizePromptOverrides } from "@/core/game/prompt-studio";
import { dressCard } from "@/core/game/npc-profile-seed";
import { cardGender } from "@/core/game/character-gender";
import {assignCast,type Sheet3D} from "@/core/game/yunxi";
import {lockedFor,observerSessions,observedJson} from "@/core/game/battle-observer";
import {hiddenNames} from "@/core/game/battle-exchange";
import { linkRows,spiritView } from "@/core/game/companions";
export async function GET(_req: Request, { params }: Params) {
  const { sagaId } = await params;
  const desk = new URL(_req.url).searchParams.get("desk") === "1";
  const saga = await prisma.gameSaga.findUnique({
    where: { id: sagaId },
    select: { sourceSnapshot: true, characterSheets: true, projectId: true, playAsName: true, worldSettings: true, relations:true, sessions:observerSessions },
  });
  if (!saga) return NextResponse.json({ error: "游戏本不存在" }, { status: 404 });

  let snapshot: any = {};
  try { snapshot = saga.sourceSnapshot ? JSON.parse(saga.sourceSnapshot) : {}; } catch { /* ignore */ }

  const saved: Record<string, CharacterSheet> =
    saga.characterSheets && typeof saga.characterSheets === "object" && !Array.isArray(saga.characterSheets)
      ? (saga.characterSheets as unknown as Record<string, CharacterSheet>)
      : {};

  // 候选（用于「还没有档案时」的初始壳）：项目角色卡优先，其次前传快照
  const sourceLooks=new Map<string,Sheet3D>();
  const candidates: Array<{ name: string; role: string; brief: string }> = [];
  if (saga.projectId) {
    try {
      const chars = await getApprovedCharacters(prisma, saga.projectId, { take: 30 });
      for (const c of chars as any[]) {
        if (!c?.name) continue;
        sourceLooks.set(c.name,c);
        candidates.push({ name: c.name, role: c.role || "", brief: (c.background || "").slice(0, 120) });
      }
    } catch { /* ignore */ }
  }
  if (Array.isArray(snapshot.characters)) {
    // 改名残留：与当前扮演者背景相同、名字不同的旧快照不再回补（2026-12-05 真机）
    const playerBg = String(saved[saga.playAsName || ""]?.background || "").slice(0, 80);
    for (const c of snapshot.characters) {
      if (!c?.name || !looksLikePersonName(String(c.name))) continue;
      if (playerBg && c.name !== saga.playAsName && String(c.background || "").slice(0, 80) === playerBg) continue;
      if(!sourceLooks.has(c.name))sourceLooks.set(c.name,c);
      if (!candidates.some((x) => x.name === c.name)) {
        candidates.push({ name: c.name, role: c.role || "", brief: (c.background || "").slice(0, 120) });
      }
    }
  }

  // 初始壳：未编辑过的角色也能展示（档案字段留空，等玩家填）
  // 2026-11-14 准入机制：泛称无名者（店小二这类）不建卡——他们进 minor 名单，
  // 理由一并返回（名录悬浮提示用）。已建档的永远保留（准入只挡新的，不倒删）。
  // 旧存档和动态住户可能只在字典键中记录姓名，先补齐再去重。
  const sheets: Record<string, CharacterSheet> = Object.fromEntries(
    Object.entries(saved).filter(([,s])=>s&&typeof s==="object")
      .map(([key,s])=>[key,{...s,name:s.name?.trim()||key}])
  );
  const minor: Array<{ name: string; reason: string }> = [];
  for (const c of candidates) {
    if (sheets[c.name]) continue;
    const admit = shouldAdmitCard(c.name, { hasBrief: !!(c.brief || "").trim() });
    if (!admit) {
      minor.push({ name: c.name, reason: admissionReason(c.name, { hasBrief: !!(c.brief || "").trim() }) });
      continue;
    }
    sheets[c.name] = { name: c.name, role: c.role || undefined, background: c.brief || undefined };
  }
  if (saga.playAsName) {
    if (!sheets[saga.playAsName]) sheets[saga.playAsName] = { name: saga.playAsName };
    sheets[saga.playAsName].isPlayer = true;
  }

  // 名录排序：活人在前、退场死亡垫后（死人可开卡，只是不排前面）
  const ordered: Record<string, CharacterSheet> = {};
  // 别名去重（2026-11-26 修「老黄=老九」拆成两张）：某张卡的卡名若被另一张卡
  // 声明为 aliases，就不再单独列出——名录里只留主名（黄老九），点老黄也定向到他。
  // 只影响列目录，不删库：老黄 卡还在，只是不再重复占一行。
  let reputeBook = normalizeReputeBook(null);
  // v3.105.0：交合账本（按 NPC 累计次数 + 最近一次），供角色卡「风月」只读展示
  let bedroomEvents: import('@/core/game/world-memory').NpcEvent[]=[];
  let streetXp:Record<string,number>={}
  let intimacyLedger: ReturnType<typeof buildIntimacyLedger> = {};
  const viewer = saga.playAsName || "";
  let maskExt = parseExtensions(saga.sessions?.[0]?.extensions);
  let knownAgreements = visiblePromises(viewer);
  try {
    const reqSessionId = new URL(_req.url).searchParams.get("sessionId")?.trim() || "";
    const targetSession = reqSessionId
      ? await prisma.gameSession.findFirst({ where: { id: reqSessionId, sagaId }, select: { extensions: true } })
      : await prisma.gameSession.findFirst({
          where: { sagaId },
          orderBy: [{ currentRound: "desc" }, { updatedAt: "desc" }],
          select: { extensions: true },
        });
    if (targetSession?.extensions) {
      const ext = parseExtensions(targetSession.extensions);
      bedroomEvents=(ext.npcEvents??[]).filter(e=>["bedroom","personal"].includes(e.action??"")&&e.knownBy.includes(viewer)).reverse();
      maskExt=ext;
      streetXp = ext.townVisit?.street.xp || {};
      knownAgreements = visiblePromises(viewer, ext.pacts, ext.promises);
      reputeBook = normalizeReputeBook(ext.repute);
      intimacyLedger = buildIntimacyLedger(ext.intimacy);
    }
  } catch { /* ignore */ }
  const capsuleDoc = (() => {
    try { return readCapsuleDoc(sagaId); } catch { return { version: 2 as const, capsules: [], _archive: {} }; }
  })();
  const capsules = capsuleDoc.capsules.slice(-CAPSULE_CAP_PER_SAGA).reverse().filter((c) =>
    c.visibility === "public" || (viewer && (c.actor === viewer || c.knownBy?.includes(viewer))),
  );

  const hydratedPatch: Record<string, any> = {};
  for (const s of dedupeRoster(sortRoster(Object.values(sheets).map((s) => s)))) {
    const raw = s as Record<string, any>;
    const gender = cardGender(raw, sourceLooks.get(s.name));
    const hy = hydrateNpcProfile(gender ? { ...raw, gender } : raw);
    if ((hy.changed || (gender && gender !== raw.gender)) && saved[s.name]) {
      hydratedPatch[s.name] = hy.sheet;
    }
    const rep = reputeOf(reputeBook, s.name);
    const ws = normalizeWorldStats(raw.worldStats);
    const arousal = deriveArousalSnapshot(raw);
    const hasRecordedRepute = Boolean(reputeBook.chars[s.name]);
    const displayFame = hasRecordedRepute ? rep.fame : hy.initialRepute.fame;
    const baseCorr = hasRecordedRepute ? (rep.corruption ?? 0) : hy.initialRepute.corruption;
    const mergedCorruption = Math.max(ws.corruption, baseCorr);
    const displayMarks = hasRecordedRepute && (rep.marks || []).length > 0 ? (rep.marks || []) : hy.initialRepute.marks;
    const bedroomMemories=bedroomEvents.filter(e=>e.knownBy.includes(s.name)).slice(0,20)
      .map(e=>({id:e.id,round:e.round,venue:e.action||'bedroom',summary:e.line}));
    const townMemories = capsules
      .filter((c) => c.actor === s.name || c.target === s.name || (Array.isArray(c.knownBy) && c.knownBy.includes(s.name)))
      .slice(0, hy.memoryPolicy.capsuleKeep)
      .map((c) => ({ id: c.id, round: c.round, venue: c.venue, summary: c.summary, at: c.at }));
    const townArchive = capsuleDoc._archive?.[s.name] || [];
    ordered[s.name] = {
      ...hy.sheet,
      appearance3D:assignCast(s.name,hy.sheet,sourceLooks.get(s.name)),
      personalActs:raw.personalActs?{title:raw.personalActs.title,last:raw.personalActs.last,round:raw.personalActs.round}:undefined,
      isPlayer: !!viewer && viewer === s.name,
      knownAgreements: knownAgreements.get(s.name) ?? [],
      streetXp:streetXp[s.name]||0,
      worldStats: ws,
      intimacyLedger: intimacyLedger[s.name] || null,
      arousal,
      repute: {
        fame: displayFame,
        fameTier: fameTier(displayFame),
        corruption: mergedCorruption,
        corruptionTier: corruptionTier(mergedCorruption),
        marks: displayMarks,
        tend: rep.tend || null,
        dualPartners: rep.dualPartners || [],
      },
      memoryPolicy: hy.memoryPolicy,
      townMemories:[...bedroomMemories,...townMemories].sort((a,b)=>b.round-a.round),
      townArchive,
        } as unknown as CharacterSheet;
  }

  if (!desk && Object.keys(hydratedPatch).length > 0) {
    try {
      await stateWriter.updateSheets(sagaId, ({ sheets: latest }) => {
        const next = { ...latest };
        let any = false;
        for (const [k, v] of Object.entries(hydratedPatch)) {
          if (!next[k]) continue;
          const current = next[k] as Record<string, any>;
          const gender = cardGender(current, sourceLooks.get(k));
          if (k === viewer) {
            const player = dressCard(current, undefined, sourceLooks.get(k));
            if (player !== current) { next[k] = player; any = true; }
            continue;
          }
          const hy = hydrateNpcProfile(gender ? { ...current, gender } : current);
          if (hy.changed || (gender && gender !== current.gender)) {
            next[k] = hy.sheet;
            any = true;
          } else if (v && !next[k].memoryPolicy && (v as any).memoryPolicy) {
            next[k] = { ...next[k], memoryPolicy: (v as any).memoryPolicy };
            any = true;
          }
        }
        return any ? { sheets: next, result: true } : { result: false };
      });
    } catch (e: unknown) {
      console.warn("[characters GET] hydrate updateSheets failed:", e instanceof Error ? e.message : e);
    }
  }

  const locked=hiddenNames(sagaId,viewer,saved,maskExt);
  for(const name of locked){delete ordered[name];delete intimacyLedger[name]}
  // 同次读取决定名单、四轴和穿戴。先遮蔽再投影，不为每一张脸请求关系和衣装。
  const readRelation = createRelationReader({ me:viewer, sheets:saved, links:maskExt.links, events:maskExt.npcEvents, sagaRelations:saga.relations });
  const overrides = normalizePromptOverrides(maskExt.promptOverrides);
  const hash = promptOverrideHash(overrides,"outfit_edit");
  const files = /^[A-Za-z0-9_-]{6,64}$/.test(sagaId)
    ? await readdir(path.join(process.cwd(),"data","outfits",sagaId)).catch(()=>[] as string[]) : [];
  const keys = new Set(files.filter(f=>/^[a-f0-9]{8,32}\.(png|jpeg|webp)$/.test(f)).map(f=>f.split(".")[0]));
  const roster = new Map<string,unknown>();
  for(const [name,card] of Object.entries(ordered)){
    const visible=spiritView(card,viewer);
    const linked=linkRows(saved,name,viewer).filter(r=>!locked.has(r.name));
    const masked = visibleFighterCard({ ...visible, ...(linked.length ? { linked } : {}) } as CharacterSheet, name, viewer);
    const raw = saved[name] ?? masked;
    const latestOutfitShot = currentOutfit(sagaId,name,raw,keys,hash);
    ordered[name] = { ...masked, latestOutfitShot } as CharacterSheet;
    if (desk) {
      const { state } = readRelation(name);
      const { axes, pressure, imprisoned, persuaded } = state;
      const { role, realm, gender, avatarVersion, attire, arousal } = masked as Record<string,any>;
      roster.set(name, {
        name, role, realm, gender, avatarVersion, latestOutfitShot, saved:Object.hasOwn(saved,name),
        established:Boolean((raw as Record<string,any>).relationState?.axes || (typeof saga.relations==="object" && saga.relations && Object.hasOwn(saga.relations,name))),
        axes, pressure, imprisoned, persuaded, mood:moodOf(state).label,
        ...(name===viewer ? {attire,arousal,body:bodyState({...raw,attire})} : {attire:attire ? {worn:attire.worn} : undefined}),
        ...(!latestOutfitShot && saved[name] ? {drawKeys:{
          art:outfitIdentity(name,raw,hash,"art").key,real:outfitIdentity(name,raw,hash,"real").key
        }} : {}),
      });
    }
  }
  if (desk) return NextResponse.json(observedJson({ ok:true, playAsName:viewer, sheets:Object.fromEntries(roster) },locked));
  return NextResponse.json(observedJson({
    ok: true,
    playAsName: saga.playAsName,
    sheets: ordered,
    /** v3.105.0：全局交合账本 { 对象名: { encounters, intimateTimes, lastRound, lastSummary, … } } */
    intimacyLedger,
    candidates:candidates.filter(x=>!locked.has(x.name)),
    minor:minor.filter(x=>!locked.has(x.name)),
    /** 世界开关：全开 = 角色卡上的人都过日子（2026-11-27） */
    world: normalizeWorldSettings((saga as any).worldSettings),
  },locked));
}

export async function DELETE(req: Request, { params }: Params) {
  const { sagaId } = await params;
  try {
    const name = new URL(req.url).searchParams.get("name")?.trim() || "";
    if (!name) return NextResponse.json({ error: "缺少角色名" }, { status: 400 });
    return await editSaga(sagaId, async tx => {
      const saga = await tx.gameSaga.findUnique({ where: { id: sagaId },include:{sessions:observerSessions} });
      if (!saga) return NextResponse.json({ error: "游戏本不存在" }, { status: 404 });
      if(lockedFor(sagaId,saga).has(name))return NextResponse.json({error:"此人身份未明"},{status:403});
      if (saga.playAsName === name) {
        return NextResponse.json({ error: "这是当前扮演的角色，先换人再移出" }, { status: 400 });
      }
      const all: Record<string, any> =
        saga.characterSheets && typeof saga.characterSheets === "object"
          ? { ...(saga.characterSheets as Record<string, any>) }
          : {};
      delete all[name];
      let snapshot: any = {};
      try { snapshot = JSON.parse(saga.sourceSnapshot || "{}"); } catch { /* ignore */ }
      if (Array.isArray(snapshot.characters)) {
        snapshot.characters = snapshot.characters.filter((c: any) => c?.name !== name);
      }
      await tx.gameSaga.update({
        where: { id: sagaId },
        data: { characterSheets: all, sourceSnapshot: JSON.stringify(snapshot) },
      });
      return NextResponse.json({ ok: true, name });
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "移出人物失败" }, { status: 500 });
  }
}

export async function PATCH(req: Request, { params }: Params) {
  const { sagaId } = await params;
  try {
    const body = await req.json();

    // 世界开关单独走一条：它不属于任何一张卡，是整个世界的事（2026-11-27）
    if (body?.world && typeof body.world === "object") {
      if (Object.hasOwn(body.world, "proseStyle")) {
        const error = proseStyleError(body.world.proseStyle);
        if (error) return NextResponse.json({ok:false,error}, {status:400});
      }
      /**
       * 合并而不是替换（2026-11-29）。
       * 旧版直接 normalize(body.world)：前端只想改「章名风格」时，
       * allLive / chaptersPerRound 会被默认值悄悄冲掉——玩家没动过的开关自己变了。
       */
      const prev = await prisma.gameSaga.findUnique({
        where: { id: sagaId },
        select: { worldSettings: true },
      });
      const next = normalizeWorldSettings({
        ...normalizeWorldSettings((prev as any)?.worldSettings),
        ...(body.world as Record<string, unknown>),
      });
      await prisma.gameSaga.update({
        where: { id: sagaId },
        data: { worldSettings: next as any },
      });
      return NextResponse.json({ ok: true, world: next });
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) return NextResponse.json({ error: "缺少角色名" }, { status: 400 });
    /** 改名（2026-12-05 用户令）：角色名是档案的 key，改名要连名录、关系引用、扮演视角一起搬。 */
    const renameTo = typeof body.renameTo === "string" ? body.renameTo.trim() : "";
    const patch = body.patch && typeof body.patch === "object" ? {...body.patch} : {};
    // 旧表单会回传整张卡。永久状态一律沿用服务端原值。
    const protectedKeys=["restrained","body","attire"];
    const attempted=protectedKeys.some(key=>Object.hasOwn(patch,key));
    for (const key of protectedKeys) delete patch[key];
    if (attempted && !Object.keys(patch).length && !renameTo) {
      return NextResponse.json({ok:false,error:"请在互动中处理身体和衣装"}, {status:409});
    }

    return await editSaga(sagaId, async tx => {
      const saga = await tx.gameSaga.findUnique({ where: { id: sagaId }, select: { characterSheets: true, playAsName: true, sourceSnapshot: true, causality: true,sessions:observerSessions } });
      if (!saga) return NextResponse.json({ error: "游戏本不存在" }, { status: 404 });

      const locked=lockedFor(sagaId,saga);
      if(locked.has(name)||locked.has(renameTo))return NextResponse.json({error:"此人身份未明"},{status:403});
      const all: Record<string, any> =
        saga.characterSheets && typeof saga.characterSheets === "object"
          ? { ...(saga.characterSheets as Record<string, any>) }
          : {};

      /**
       * 改名必须三处一起搬（2026-12-05 真机：改完名录出现两个同名同人）：
       *   ① characterSheets 的 key；
       *   ② sourceSnapshot.characters（GET 的 playAsCandidates 从这来——只改 ① 会多出一个旧名壳）；
       *   ③ 其他卡里的关系引用与 playAsName。
       */
      let snapshot: any = {};
      try { snapshot = JSON.parse(saga.sourceSnapshot || "{}"); } catch { /* 坏数据按空处理 */ }

      const nextName = renameTo && renameTo !== name ? renameTo : name;
      // 改名会先删 all[name]；先把原档案留一份，后面的白名单合并才能保住引擎写的 witnessed/experiences/attire 等字段。
      const originalSheet: Record<string, any> | null =
        all[name] && typeof all[name] === "object" ? { ...all[name] }
          : all[nextName] && typeof all[nextName] === "object" ? { ...all[nextName] } : null;
      if (nextName !== name) {
        // 概念词/应答词不允许变成人名（「规矩」「明白了」这类）
        if (!looksLikePersonName(nextName)) {
          return NextResponse.json({ error: "这个名字不像人物名，换一个吧" }, { status: 400 });
        }
        if (Object.hasOwn(all, nextName) || snapshot.characters?.some?.((c: any) => c?.name === nextName)) {
          return NextResponse.json({ error: "已有同名人物" }, { status: 409 });
        }
        delete all[name];
        // 其他角色卡里「关系：某某」的引用一起改，不能留下一个指向旧名的关系
        for (const s of Object.values(all)) {
          if (Array.isArray((s as any)?.relations)) {
            (s as any).relations = (s as any).relations.map((r: any) =>
              r?.name === name ? { ...r, name: nextName } : r,
            );
          }
        }
        if (Array.isArray(snapshot.characters)) {
          snapshot.characters = snapshot.characters.map((c: any) =>
            c?.name === name ? { ...c, name: nextName } : c,
          );
        }
      }

      // 这张卡此前存在吗？前端据此决定要不要立刻给它做「初步档案」（新卡才预设一次），
      // 已经存在的卡不重复烧模型。
      const existed = !!originalSheet;
      const prev: Record<string, any> = originalSheet ? { ...originalSheet, name: nextName } : { name: nextName };
      // 深合并 status / relations 之外的浅字段；abilities 整体替换（表单提交数组）
      const next: any = { ...prev, ...patch, name: nextName };
      // 孩子改名后同步家庭账；信封与角色卡在下面同一次 update 写入，避免两次写同一行互相覆盖。
      let nextCausality: unknown;
      if (nextName !== name) {
        try {
          const ledger = readNarrative(saga.causality);
          const family = normalizeFamily(ledger.family);
          let familyChanged = false;
          if (next.family?.childId) {
            const child = family.children.find((c) => c.id === next.family.childId);
            if (child) {
              child.name = nextName;
              child.named = true;
              familyChanged = true;
            }
          }
          // 父母/道侣改名后，家庭账不能继续显示旧名；只改结构化姓名与亲属事件，
          // 不重写玩家/AI 保存的整段章节摘要。
          for (const child of family.children) {
            if (child.mother === name) { child.mother = nextName; familyChanged = true; }
            if (child.parents.includes(name)) {
              child.parents = child.parents.map((p) => p === name ? nextName : p) as [string, string];
              familyChanged = true;
            }
          }
          for (const pregnancy of family.pregnancies) {
            if (pregnancy.mother === name) { pregnancy.mother = nextName; familyChanged = true; }
            if (pregnancy.parents.includes(name)) {
              pregnancy.parents = pregnancy.parents.map((p) => p === name ? nextName : p) as [string, string];
              familyChanged = true;
            }
          }
          for (const attempt of family.attempts) {
            if (attempt.mother === name) { attempt.mother = nextName; familyChanged = true; }
            if (attempt.parents.includes(name)) {
              attempt.parents = attempt.parents.map((p) => p === name ? nextName : p) as [string, string];
              familyChanged = true;
            }
          }
          if (familyChanged) {
            nextCausality = writeEnvelope(saga.causality, envelopeSeeds(saga.causality), { ...ledger, family });
          }
        } catch {
          // 家庭账损坏时不阻塞角色卡改名。
        }
      }
      if (patch.status && typeof patch.status === "object") {
        next.status = { ...(prev.status || {}), ...patch.status };
      }
      // 只允许白名单字段，避免前端误传覆盖内部字段
      const allowed = ["role", "title", "age", "gender", "faction", "realm", "appearance", "personality", "speech", "background",
        "abilities", "status", "relations", "notes", "isPlayer",
        // 三行人格锚与长期记忆（2026-11-23）：决定"他是不是他本人"
        "core", "memory", "memoryRound",
        // 让他自己过日子（2026-11-23）：开关由玩家点，lastAct 由引擎写（玩家改也无害）
        "live", "lastAct",
        // 他手上的事（2026-11-27）：引擎每轮写；玩家写也无害（等于给他派活）
        "pursuit",
        // 他干成过的事（2026-11-27）：引擎写，卡上看得见
        "deeds",
        // 他这一世（2026-11-27）：引擎写，正文与章节名
        "chapters",
        "dead", "exitRound", "revealed", "avatarVersion", "marked", "relationNote", "aliases",
        // 家庭关联由家庭账维护；普通编辑必须原样保留，否则头像会退化为普通角色名存储。
        "family",
        // 换视角时旧好感账归档到这张卡（2026-11-26）：{ [viewer]: RelationMap }
        "viewRelations",
        // 身体触摸面板（2026-12-19）：剪影部位模型、自定义互动、禁锢状态
        "body", "bodyInteractions", "restrained"];
      // 白名单只限制「这次前端能改哪些字段」；prev 里引擎写的其它字段（经历、旁白、小传、衣装等）必须原样留下，
      // 否则只改一个性别或只改一个头衔，就会把它们整批抹掉（v3.69.0 真机踩到：改性别丢了周伯的 witnessed）。
      const cleaned: any = dressCard(buildCharacterSheetWrite(prev, next, nextName, allowed));
      if(!existed) cleaned.authored=true;
      if(nextName!==name){
        for(const c of Object.values(all)){
          const link=c?.companion;
          if(!link)continue;
          if(link.host===name)link.host=nextName;
          for(const key of ["knownBy","channels","shownTo"]){
            if(Array.isArray(link[key]))link[key]=link[key].map((n:string)=>n===name?nextName:n);
          }
        }
      }
      const profile=assignCast(name,cleaned);
      if(profile)cleaned.appearance3D=profile;
      all[nextName] = cleaned;

      const updated = await tx.gameSaga.update({
        where: { id: sagaId },
        data: {
          characterSheets: all,
          // 改名时同步快照里的旧名，否则 GET 会从 snapshot 再补一个旧名回来
          ...(nextName !== name ? { sourceSnapshot: JSON.stringify(snapshot) } : {}),
          // 改名时若改的正是当前扮演者，扮演视角跟着搬——否则下一轮还在找旧名字
          ...(nextName !== name && saga.playAsName === name ? { playAsName: nextName } : {}),
          ...(nextCausality ? { causality: nextCausality as any } : {}),
        },
        select: { characterSheets: true, playAsName: true },
      });

      const viewer = updated.playAsName || "";
      const roster = (updated.characterSheets || {}) as Record<string, Record<string,any>>;
      const visible = Object.fromEntries(Object.entries(roster).map(([key,card]) => {
        const linked = linkRows(roster, key, viewer).filter(link => !locked.has(link.name));
        return [key, visibleFighterCard({ ...spiritView(card, viewer), ...(linked.length ? {linked} : {}) }, key, viewer)];
      }));
      return NextResponse.json({
        ok: true,
        created: !existed,
        name: nextName,
        sheet: observedJson(visible[nextName], locked),
        sheets: observedJson(visible, locked),
        playAsName: updated.playAsName,
      });
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "保存角色卡失败" }, { status: 500 });
  }
}
