import { stateWriter } from "@/core/game/state-write";
import { currentEconomy } from "@/core/game/trade-settlement";
import {lockedFor,observedJson} from "@/core/game/battle-observer";
import { playerItems } from "@/core/game/field-inventory";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionSummary } from "@/core/game/game-engine";
import { classifyError } from "@/lib/api-error";
import { normalizeClock } from "@/core/game/world-clock";
import { normalizePlaces } from "@/core/game/place-ledger";
import { undoBoons } from "@/core/game/boon-history";
import { mergeExtensions, type GameExtensions } from "@/core/game/session-extensions";
import { readNarrative, writeEnvelope, envelopeSeeds } from "@/core/game/narrative/ledger";
import { normalizeFamily } from "@/core/game/family-life";
import { loadPreviousSectionsContext, RECENT_SECTION_CONTEXT_LIMIT } from "@/core/game/section-context";
import { purgeBattlesFromRound } from "@/core/game/battle-store";
import { stripBattleNarratives } from "@/core/game/battle-narrative";

async function visibleSummary(sessionId:string,payload:unknown){
  const row=await prisma.gameSession.findUnique({where:{id:sessionId},select:{
    extensions:true,sagaId:true,saga:{select:{playAsName:true,characterSheets:true}},
  }});
  if(!row?.saga||!row.sagaId)return NextResponse.json(payload);
  return NextResponse.json(observedJson(payload,lockedFor(row.sagaId,{...row.saga,sessions:[{extensions:row.extensions}]})));
}

// PATCH /api/game/state —— 正文编辑（游戏本内直接修改某一轮叙事）
// 入参：{ sessionId, round, narrative }
// 行为：更新该轮 gameState.narrative + wordCount，重算 session.totalWords，
//       返回重算后的全量摘要（形状与 DELETE/GET 一致），前端整体覆盖即可。
export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const sessionId = body?.sessionId as string | undefined;
    const round = body?.round as number | undefined;
    const narrative = body?.narrative as string | undefined;
    if (!sessionId || typeof round !== "number" || typeof narrative !== "string") {
      return NextResponse.json({ ok: false, error: "缺少 sessionId / round / narrative" }, { status: 400 });
    }
    if (round < 1) {
      return NextResponse.json({ ok: false, error: "round 必须为正整数" }, { status: 400 });
    }
    const state = await prisma.gameState.findUnique({
      where: { sessionId_round: { sessionId, round } },
    });
    if (!state) {
      return NextResponse.json({ ok: false, error: `第 ${round} 轮不存在` }, { status: 404 });
    }
    await prisma.gameState.update({
      where: { id: state.id },
      data: { narrative, wordCount: narrative.length },
    });
    // 重算会话累计字数（与 DELETE 回滚同源口径）
    const totalWords = await prisma.gameState.aggregate({
      where: { sessionId },
      _sum: { wordCount: true },
    });
    await prisma.gameSession.update({
      where: { id: sessionId },
      data: { totalWords: totalWords._sum.wordCount || 0 },
    });
    // 返回权威摘要（与 GET 对账接口同形状），前端整体覆盖
    const summary = await getSessionSummary(sessionId);
    return await visibleSummary(sessionId,{
      ok: true,
      summary: {
        // 前端要靠它把 sessionId 接回来（刷新恢复时手里只有 nodeId）
        sessionId,
        sagaId: summary.sagaId,
        currentRound: summary.currentRound,
        totalWords: summary.totalWords,
        maxWords: summary.maxWords,
        plotProgress: summary.plotProgress,
        // 刷新/重进章节时前端靠这两个字段恢复世界层；漏传会把已抵达的位置重置成“所在未详”。
        clock: summary.clock,
        places: summary.places,
        items: await playerItems(sessionId, summary.items),
        entities: summary.entities,
        narrative: summary.allNarrative,
        options: summary.lastOptions,
        turns: summary.turns,
      },
    });
  } catch (e) {
    const info = classifyError(e);
    return NextResponse.json(
      { ok: false, error: info.error, code: info.code, hint: info.hint },
      { status: info.status }
    );
  }
}

// DELETE /api/game/state?sessionId=...&round=N
// 删除第 N 轮及之后所有 gameState，并回滚 session 的 currentRound/totalWords/plotProgress 到 N-1 状态，
// 使「回退」操作真正落库（阿游 P0-1）。此前回退仅改前端内存，导出时仍含被回退轮次，导致显示与导出永久错位。
export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const sessionId = searchParams.get("sessionId");
  const roundStr = searchParams.get("round");
  const mode = searchParams.get("mode");
  if (!sessionId || !roundStr) {
    return NextResponse.json({ ok: false, error: "缺少 sessionId 或 round" }, { status: 400 });
  }
  const round = parseInt(roundStr, 10);
  if (isNaN(round)) {
    return NextResponse.json({ ok: false, error: "round 必须为数字" }, { status: 400 });
  }
  // P2：round 非法（<1）直接拒绝
  if (round < 1) {
    return NextResponse.json({ ok: false, error: "round 必须为正整数" }, { status: 400 });
  }
  try {
    // 分支 A：仅撤销第 round 轮及之后的战斗（如第 1 轮开战后一键撤销，使战斗彻底消失、正文还原干净）
    if (mode === "battle") {
      const restored = await stateWriter.exclusive("session:" + sessionId, () =>
        prisma.$transaction(async tx => {
          const session = await tx.gameSession.findUnique({ where: { id: sessionId } });
          if (!session) {
            return {
              ok: true,
              rolledBackTo: 0,
              purgedBattleIds: [] as string[],
              summary: { currentRound: 0, totalWords: 0, plotProgress: 0, items: [], entities: [], narrative: "", options: [] },
            };
          }
          const purgedBattleIds = session.sagaId
            ? await purgeBattlesFromRound(session.sagaId, sessionId, round)
            : [];
          const states = await tx.gameState.findMany({
            where: { sessionId, round: { gte: round } },
            orderBy: { round: "asc" },
          });
          const rawExt = (session.extensions && typeof session.extensions === "object" && !Array.isArray(session.extensions))
            ? ({ ...(session.extensions as Record<string, any>) })
            : {};
          const hist = (rawExt.worldHistory && typeof rawExt.worldHistory === "object" && !Array.isArray(rawExt.worldHistory))
            ? (rawExt.worldHistory as Record<string, any>)
            : {};
          for (const st of states) {
            const cleanedNarrative = stripBattleNarratives(st.narrative || "", purgedBattleIds.length ? purgedBattleIds : undefined);
            const curOpts = Array.isArray(st.options) ? st.options : [];
            const looksPostBattle = curOpts.some((o: any) => /按住伤势|护住随身物品|暂不逞强|记住对方的招式/.test(String(o?.text || "")));
            const restoredOpts = hist[String(st.round)]?.optionsBeforeBattle ?? (looksPostBattle ? [] : curOpts);
            await tx.gameState.update({
              where: { id: st.id },
              data: {
                narrative: cleanedNarrative,
                wordCount: cleanedNarrative.length,
                options: restoredOpts as any,
              },
            });
          }
          const remaining = await tx.gameState.findMany({
            where: { sessionId },
            orderBy: { round: "asc" },
          });
          const last = remaining.length ? remaining[remaining.length - 1] : null;
          const totalWords = remaining.reduce((s, r) => s + (r.wordCount || 0), 0);
          delete rawExt.arena;
          if (rawExt.battleMemory && typeof rawExt.battleMemory === "object") {
            const bm = { ...(rawExt.battleMemory as Record<string, any>) };
            bm.locked = [];
            if (Array.isArray(bm.battles) && purgedBattleIds.length) {
              const drop = new Set(purgedBattleIds);
              bm.battles = bm.battles.filter((b: any) => !drop.has(String(b?.id || "")));
            }
            if (Array.isArray(bm.facts)) {
              bm.facts = bm.facts.filter((f: any) => typeof f?.round !== "number" || f.round < round);
            }
            rawExt.battleMemory = bm;
          }
          await tx.gameSession.update({
            where: { id: sessionId },
            data: { totalWords, extensions: rawExt as any },
          });
          const summary = {
            currentRound: last ? last.round : 0,
            totalWords,
            plotProgress: last ? last.plotProgress : 0,
            clock: normalizeClock(rawExt.clock),
            places: normalizePlaces(rawExt.places),
            items: (last?.items as unknown as any[]) || [],
            entities: (last?.entities as unknown as any[]) || [],
            narrative: remaining.map((r) => r.narrative).filter(Boolean).join("\n\n"),
            options: (last?.options as unknown as any[]) || [],
          };
          return { ok: true, rolledBackTo: summary.currentRound, purgedBattleIds, summary };
        })
      );
      restored.summary.items = await playerItems(sessionId, restored.summary.items);
      return await visibleSummary(sessionId, restored);
    }

    // 先锁会话再开事务，删除轮次、账本回退和人物撤销一次提交。
    const restored = await stateWriter.exclusive("session:" + sessionId, () =>
      prisma.$transaction(async tx => {
        const session = await tx.gameSession.findUnique({ where: { id: sessionId } });
        if (!session) {
          return {
            ok: true,
            rolledBackTo: 0,
            purgedBattleIds: [] as string[],
            summary: { currentRound: 0, totalWords: 0, plotProgress: 0, items: [], entities: [], narrative: "", options: [] },
          };
        }
        const purgedBattleIds = session.sagaId
          ? await purgeBattlesFromRound(session.sagaId, sessionId, round)
          : [];
        // 删除该轮及之后所有 gameState
        await tx.gameState.deleteMany({ where: { sessionId, round: { gte: round } } });
        // 回滚 session 到 N-1 状态：从剩余 rounds 重算累计
        const remaining = await tx.gameState.findMany({
          where: { sessionId, round: { lt: round } },
          orderBy: { round: "asc" },
        });
        const last = remaining.length ? remaining[remaining.length - 1] : null;
        const currentRound = last ? last.round : 0;
        const totalWords = remaining.reduce((s, r) => s + (r.wordCount || 0), 0);
        const plotProgress = last ? last.plotProgress : 0;

        // 世界层真回退：正文/背包能靠删 gameState 回滚，但 clock / places 存在 extensions 里，
        // 不按轮次快照恢复就会出现「撤回一轮，书口还停在未来的第三日」——记忆里挂账的假撤销。
        const rawExt = (session.extensions && typeof session.extensions === "object" && !Array.isArray(session.extensions))
          ? (session.extensions as Record<string, unknown>)
          : {};
        const hist = (rawExt.worldHistory && typeof rawExt.worldHistory === "object" && !Array.isArray(rawExt.worldHistory))
          ? (rawExt.worldHistory as Record<string, any>)
          : {};
        const snap = currentRound > 0 ? hist[String(currentRound)] : undefined;
        const clock = normalizeClock(snap?.clock ?? (currentRound === 0 ? undefined : rawExt.clock));
        const snapPlaces = normalizePlaces(snap?.places ?? (currentRound === 0 ? undefined : rawExt.places));
        // 地点图的版本号是「画过的图」的缓存索引，不是剧情状态——回退不该把画好的图抹掉
        //（真机踩过：图文件按名字落盘还在盘上，版本号跟着快照回到过去，前端就再也不显示）。
        // 与回退前手里的版本做并集：同名取现在那份（那才是最新一笔画），其余都留住。
        const nowPlaces = normalizePlaces(rawExt.places);
        const avatarsMerged = { ...(snapPlaces.avatars || {}), ...(nowPlaces.avatars || {}) };
        const places: typeof snapPlaces = Object.keys(avatarsMerged).length
          ? { ...snapPlaces, avatars: avatarsMerged }
          : snapPlaces;
        const under = (o: unknown): Record<string, unknown> =>
          o && typeof o === "object" && !Array.isArray(o)
            ? Object.fromEntries(Object.entries(o as Record<string, unknown>).filter(([k]) => !/^\d+$/.test(k) || Number(k) < round))
            : {};
        const wishes=Object.keys(hist).filter(k=>Number(k)>=round && hist[k]?.wishUndo)
          .sort((a,b)=>Number(b)-Number(a)).map(k=>hist[k].wishUndo as import("@/core/game/world-wish-data").WishUndo);
        const rolledExt = mergeExtensions(session.extensions, {
          clock,
          places,
          attempts: under(rawExt.attempts) as GameExtensions["attempts"],
          turnReceipts: under(rawExt.turnReceipts) as GameExtensions["turnReceipts"],
          worldHistory: under(rawExt.worldHistory) as GameExtensions["worldHistory"],
        });
        delete (rolledExt as Record<string, any>).arena;
        if (snap?.battleMemory) {
          (rolledExt as Record<string, any>).battleMemory = snap.battleMemory;
        } else if ((rolledExt as Record<string, any>).battleMemory && typeof (rolledExt as Record<string, any>).battleMemory === "object") {
          const bm = { ...((rolledExt as Record<string, any>).battleMemory as Record<string, any>) };
          bm.locked = [];
          if (Array.isArray(bm.battles) && purgedBattleIds.length) {
            const drop = new Set(purgedBattleIds);
            bm.battles = bm.battles.filter((b: any) => !drop.has(String(b?.id || "")));
          }
          if (Array.isArray(bm.facts)) {
            bm.facts = bm.facts.filter((f: any) => typeof f?.round !== "number" || f.round < round);
          }
          (rolledExt as Record<string, any>).battleMemory = bm;
        }
        if (Array.isArray(rolledExt.worldEvents)) {
          rolledExt.worldEvents = rolledExt.worldEvents.filter((ev: any) => typeof ev?.round !== "number" || ev.round < round);
        }
        if (Array.isArray(rolledExt.worldLog)) {
          rolledExt.worldLog = rolledExt.worldLog.filter((ev: any) => typeof ev?.round !== "number" || ev.round < round);
        }
        if (Array.isArray(rolledExt.offscreenScenes)) {
          rolledExt.offscreenScenes = rolledExt.offscreenScenes.filter((sc: any) => typeof sc?.round !== "number" || sc.round < round);
        }
        const discarded = Object.keys(hist).filter(key => Number(key) >= round)
          .sort((a,b) => Number(a)-Number(b)).map(key => hist[key]);
        const checkpoint = discarded.find(entry => entry?.economyBefore !== undefined);
        if (checkpoint) {
          if (checkpoint.economyBefore === null) delete rolledExt.economy;
          else rolledExt.economy = checkpoint.economyBefore;
        } else if (rolledExt.economy && last && Array.isArray(last.items)) {
          // 旧档没有前账时，优先使用保留轮次背包中的实际货币。
          const saga = session.sagaId ? await tx.gameSaga.findUnique({
            where:{id:session.sagaId}, select:{playAsName:true},
          }) : null;
          rolledExt.economy = currentEconomy(rolledExt.economy,last.items as any[],saga?.playAsName || "主角");
        }
        for (const entry of [...discarded].reverse()) {
          if (entry?.treasureBefore) rolledExt.worldAutoEvents = entry.treasureBefore;
          if (entry?.assetsBefore) rolledExt.placeAssets = entry.assetsBefore;
          if (entry?.talksBefore) rolledExt.faceTalk = entry.talksBefore;
        }
        const undoneEvents = new Set(discarded.flatMap(entry => entry?.tradeEvents || []));
        if (rolledExt.npcEvents) {
          rolledExt.npcEvents = rolledExt.npcEvents.filter(ev => !undoneEvents.has(ev.id) && (typeof (ev as any)?.round !== "number" || (ev as any).round < round));
        }
        if (rolledExt.tradeReceipts && round <= session.currentRound) {
          rolledExt.tradeReceipts = rolledExt.tradeReceipts.filter(entry => entry.round !== undefined && entry.round < round);
        }
        for(const prior of wishes) {
          const wish=rolledExt.worldWishes?.find(w=>w.id===prior.id);
          if(wish) Object.assign(wish,{cursor:prior.cursor,delay:prior.delay,last:prior.last,done:false});
          if(prior.seed) rolledExt.causality=rolledExt.causality.filter(seed=>seed.id!==prior.seed);
          if(prior.created && rolledExt.repute?.chars) delete rolledExt.repute.chars[prior.created];
          if(prior.fact) for(const lore of rolledExt.factionLore||[]) lore.facts=lore.facts.filter(f=>f.text!==prior.fact);
        }
        await tx.gameSession.update({
          where: { id: sessionId },
          data: { currentRound, totalWords, plotProgress, extensions: rolledExt as any },
        });

        // 家庭账随正文一起回退：恢复到目标轮次的 worldHistory 快照。
        // 旧快照没有 family 字段时不猜、不清，避免误删老存档的家庭记录。
        const familySnapshot = snap?.family ? normalizeFamily(snap.family) : null;
        const reversed=Object.keys(hist).filter(k=>Number(k)>=round && Array.isArray(hist[k]?.boonUndo))
          .sort((a,b)=>Number(b)-Number(a)).flatMap(k=>hist[k].boonUndo);
        if ((familySnapshot || reversed.length || wishes.length) && session.sagaId) {
          const saga = await tx.gameSaga.findUnique({
            where: { id: session.sagaId },
            select: { causality: true, characterSheets: true },
          });
          if (saga) {
            const ledger = readNarrative(saga.causality);
            const envelope = familySnapshot ? writeEnvelope(saga.causality, envelopeSeeds(saga.causality), {
              ...ledger,
              family: familySnapshot,
            }) : saga.causality;
            const sheets = saga.characterSheets && typeof saga.characterSheets === "object" && !Array.isArray(saga.characterSheets)
              ? { ...(saga.characterSheets as Record<string, any>) }
              : {};
            // 只把仍存在的孩子卡恢复到快照年龄/阶段；不删除撤回轮之后由玩家创建或编辑的人物。
            undoBoons(sheets,reversed);
            const discarded = Object.keys(hist).filter(key => Number(key) >= round)
          .sort((a,b) => Number(a)-Number(b)).map(key => hist[key]);
        const checkpoint = discarded.find(entry => entry?.economyBefore !== undefined);
        if (checkpoint) {
          if (checkpoint.economyBefore === null) delete rolledExt.economy;
          else rolledExt.economy = checkpoint.economyBefore;
        } else if (rolledExt.economy && last && Array.isArray(last.items)) {
          // 旧档没有前账时，优先使用保留轮次背包中的实际货币。
          const saga = session.sagaId ? await tx.gameSaga.findUnique({
            where:{id:session.sagaId}, select:{playAsName:true},
          }) : null;
          rolledExt.economy = currentEconomy(rolledExt.economy,last.items as any[],saga?.playAsName || "主角");
        }
        for (const entry of [...discarded].reverse()) {
          if (entry?.treasureBefore) rolledExt.worldAutoEvents = entry.treasureBefore;
          if (entry?.assetsBefore) rolledExt.placeAssets = entry.assetsBefore;
          if (entry?.talksBefore) rolledExt.faceTalk = entry.talksBefore;
        }
        const undoneEvents = new Set(discarded.flatMap(entry => entry?.tradeEvents || []));
        if (rolledExt.npcEvents) {
          rolledExt.npcEvents = rolledExt.npcEvents.filter(ev => !undoneEvents.has(ev.id) && (typeof (ev as any)?.round !== "number" || (ev as any).round < round));
        }
        if (rolledExt.tradeReceipts && round <= session.currentRound) {
          rolledExt.tradeReceipts = rolledExt.tradeReceipts.filter(entry => entry.round !== undefined && entry.round < round);
        }
        for(const prior of wishes) {
              if(prior.created && sheets[prior.created]?.fromWish===prior.id) delete sheets[prior.created];
            }
            for (const child of familySnapshot?.children || []) {
              if (!child.name || !sheets[child.name]) continue;
              sheets[child.name] = {
                ...sheets[child.name],
                age: String(child.age),
                family: { ...(sheets[child.name].family || {}), stage: child.stage, age: child.age },
              };
            }
            await tx.gameSaga.update({
              where: { id: session.sagaId },
              data: { causality: envelope as any, characterSheets: sheets },
            });
          }
        }
        // P1：返回重算后的全量会话摘要，供前端整体 setState 覆盖（与 rollback 后权威态一致）
        const summary = {
          currentRound,
          totalWords,
          plotProgress,
          clock,
          places,
          items: (last?.items as unknown as any[]) || [],
          entities: (last?.entities as unknown as any[]) || [],
          narrative: remaining.map((r) => r.narrative).filter(Boolean).join("\n\n"),
          options: (last?.options as unknown as any[]) || [],
        };
        return {ok:true,rolledBackTo:currentRound,purgedBattleIds,summary};
      })
    );
    restored.summary.items = await playerItems(sessionId, restored.summary.items);
    return await visibleSummary(sessionId, restored);
  } catch (e) {
    const info = classifyError(e);
    return NextResponse.json(
      { ok: false, error: info.error, code: info.code, hint: info.hint },
      { status: info.status }
    );
  }
}

// GET /api/game/state?sessionId=...
// 返回后端权威会话摘要，供前端在 abort/停止/断网后对账回拉整体覆盖（阿游 P0-2）。
// 取全量 summary（currentRound/totalWords/plotProgress/items/entities/narrative/options/turns），
// 保证前端轮次与背包与后端一致。
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  let sessionId = searchParams.get("sessionId");
  const nodeId = searchParams.get("nodeId");
  const projectId = searchParams.get("projectId");
  // v3.107：无感续节的上文窗口——店里内置只取最近 1 节（contextSections=1），正文页默认最新 5 节
  const contextSections = Math.max(
    1,
    Math.min(8, Math.trunc(Number(searchParams.get("contextSections") || RECENT_SECTION_CONTEXT_LIMIT)) || RECENT_SECTION_CONTEXT_LIMIT),
  );

  /**
   * 2026-11-27：允许按章节查最近一局（只给 sessionId 也行）。
   *
   * 起因是真机踩到的：玩到第 3 轮刷新页面，回到「未开局」，再点「开写」等于重开一局，
   * 前面写的全丢。前端此时手里只有 nodeId，所以这里补一个按 node 找会话的入口——
   * **只认 active**：已导出（completed）的局不该被"继续"，那是工作区的事。
   */
  if (!sessionId && nodeId) {
    const found = await prisma.gameSession.findFirst({
      where: { nodeId, ...(projectId ? { projectId } : {}), status: "active" },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    sessionId = found?.id ?? null;
  }
  if (!sessionId) {
    // 「没有活跃局」不是错误：前端每次进「出发前」都会按 nodeId 探一次活，
    // 没开局是常态。原先回 400，浏览器控制台每进一次准备页就记一条红字
    // （真机踩到：准备页刚打开就 Failed to load resource 400），也把 4xx 当成了真故障。
    return NextResponse.json({ ok: true, sessionId: null, summary: null });
  }
  try {
    const session = await prisma.gameSession.findUnique({ where: { id: sessionId } });
    if (!session) {
      return NextResponse.json({
        ok: true,
        summary: {
          currentRound: 0,
          totalWords: 0,
          plotProgress: 0,
          items: [],
          entities: [],
          narrative: "",
          options: [],
          turns: [],
        },
      });
    }
    const summary = await getSessionSummary(sessionId);
    const contextTurns = await loadPreviousSectionsContext(sessionId, contextSections);
    return await visibleSummary(sessionId,{
      ok: true,
      summary: {
        // 前端要靠它把 sessionId 接回来（刷新恢复时手里只有 nodeId）
        sessionId,
        sagaId: summary.sagaId,
        currentRound: summary.currentRound,
        totalWords: summary.totalWords,
        plotProgress: summary.plotProgress,
        // 刷新/重进章节时前端靠这两个字段恢复世界层；漏传会把已抵达的位置重置成“所在未详”。
        clock: summary.clock,
        places: summary.places,
        items: await playerItems(sessionId, summary.items),
        entities: summary.entities,
        narrative: summary.allNarrative,
        options: summary.lastOptions,
        turns: summary.turns,
        /** 无感续节：当前节之前最近若干节的已写正文（只读上文，负 round 占位，contextOnly=true） */
        contextTurns,
      },
    });
  } catch (e) {
    const info = classifyError(e);
    return NextResponse.json(
      { ok: false, error: info.error, code: info.code, hint: info.hint },
      { status: info.status }
    );
  }
}
