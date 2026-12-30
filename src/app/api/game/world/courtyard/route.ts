import {cleanTrace} from "@/core/game/wear-memory";
import {attireOfSheetGendered} from "@/core/game/attire";
/**
 * /api/game/world/courtyard —— 庭院（地牢之上的掩身之所）v3.104.0
 *
 * GET  ?sessionId= → 庭院状态（房间/住客/支线/交接文案）、可收留的地牢人物、主事 NPC、钱包
 * POST { sessionId, op }:
 *   accept                       接过房契（固定开场，只发生一次）
 *   move_in  { name, roomId }    把地牢里的人带进某间房一起生活
 *   move_out { name }            搬出房间
 *   rest                         在院里歇一轮（每轮一次；回气血/心境）
 *   quest_advance { questId, choice }  推进一条支线
 *   quest_new                    再生成一条随机支线
 *   custom { text }              自述一句话 → 立一条开放支线（任意延展）
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseExtensions } from "@/core/game/session-extensions";
import { stateWriter } from "@/core/game/state-write";
import { applyMoneyChanges, normalizeEconomy } from "@/core/game/economy";
import { appendEvent } from "@/core/game/world-memory";
import { residentSheet } from "@/core/game/town-companion";
import { fixedPortraitOf } from "@/core/game/portrait-library";
import {
  acceptHandover,
  activeQuests,
  appendCustomQuest,
  applyCourtyardRestToSheets,
  advanceQuest,
  generateQuest,
  handoverOpening,
  moveResidentIn,
  moveResidentOut,
  normalizeCourtyardState,
  previewCourtyardRest,
  questViewOf,
  readSheetVitals,
  restInCourtyard,
  type CourtyardState,
  type CourtyardRestReport,
} from "@/core/game/courtyard";

export const dynamic = "force-dynamic";

type Rec = Record<string, any>;

function avatarOf(sagaId: string, name: string): string {
  return (
    fixedPortraitOf(name) ||
    `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}`
  );
}

import {eligibleResident,visitTime} from "@/core/game/town-visit";
function prisonersOf(sheets: Record<string, Rec>, sagaId: string, me:string,ext:Rec) {
  return Object.entries(sheets)
    .filter(([name]) => eligibleResident(me,name,sheets,ext))
    .map(([name, s]) => ({
      name,
      title: eligibleResident(me,name,sheets,ext),
      roomId: (s.relationState?.courtyardRoom as string) || "",
      avatarUrl: avatarOf(sagaId, name),
    }));
}

function residentNames(state: CourtyardState): string[] {
  return state.rooms.flatMap((r) => r.residents);
}

function buildView(state: CourtyardState, sheets: Record<string, Rec>, sagaId: string, me: string, round: number, wallet: Rec, econCurrency: string,ext:Rec) {
  const meSheet = sheets[me] || {};
  const prisoners = prisonersOf(sheets,sagaId,me,ext);
  const meVitals = readSheetVitals(meSheet);
  const canRest = state.stage === "settled" && state.lastRestRound !== round;
  // 与角色卡、地牢同一份数值：气血 = status.hp ?? trainingState.health；心境 = status.spirit ?? trainingState.mood
  const residentDetails = state.rooms.flatMap((room) =>
    room.residents.map((name) => {
      const sh = sheets[name];
      const v = readSheetVitals(sh);
      return {
        name,
        roomId: room.id,
        roomName: room.name,
        avatarUrl: avatarOf(sagaId, name),
        title: String(sh?.title || sh?.role || "同住"),
        hp: v.hp,
        spirit: v.spirit,
        health: v.health,
        stamina: v.stamina,
        fainted: v.fainted,
        dead: Boolean(sh?.relationState?.dead || sh?.dead),
      };
    }),
  );
  return {
    state: {
      ...state,
      quests: state.quests.map((q) => ({ ...questViewOf(q), giverAvatarUrl: avatarOf(sagaId, q.giver || state.agentName) })),
      handoverText: state.stage === "settled" ? "" : handoverOpening(state.agentName, me, state.propertyName),
    },
    agent: {
      name: state.agentName,
      role: state.agentRole,
      avatarUrl: avatarOf(sagaId, state.agentName),
    },
    prisoners,
    residents: residentNames(state),
    round,
    wallet,
    currency: econCurrency,
    washing:[...new Set([me,...residentNames(state)])].flatMap(name=>{
      const events=attireOfSheetGendered(sheets[name]).memory?.events??[];
      return [...new Map(events.filter(t=>!t.cleaned).map(t=>[t.itemId,{name,itemId:t.itemId,label:t.garment||"身体"}])).values()];
    }),
    meStatus: {
      hp: meVitals.hp,
      spirit: meVitals.spirit,
      mood: meVitals.mood || (meVitals.fainted ? "昏睡着" : ""),
      health: meVitals.health,
      stamina: meVitals.stamina,
      fainted: meVitals.fainted,
    },
    // 歇一轮的预览：按封顶后的真实增量给前端（满的那一条就是 +0）
    restPreview: canRest ? previewCourtyardRest(meSheet, state) : { hp: 0, spirit: 0, stamina: 0 },
    residentDetails,
    canRest,
    activeCount: activeQuests(state).length,
  };
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sessionId = String(url.searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { id: true, sagaId: true, currentRound: true, extensions: true, saga: { select: { id: true, playAsName: true, characterSheets: true } } },
    });
    if (!session?.saga) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });
    const sagaId = String(session.sagaId || session.saga.id);
    const me = String(session.saga.playAsName || "主角").trim();
    const sheets = (session.saga.characterSheets && typeof session.saga.characterSheets === "object" ? session.saga.characterSheets : {}) as Record<string, Rec>;
    const ext = parseExtensions(session.extensions) as Rec;
    const econ = normalizeEconomy(ext.economy, "");
    const round = Math.max(1, Number(session.currentRound) || 1);
    const state = normalizeCourtyardState(ext.courtyard, sheets);
    return NextResponse.json({
      ok: true,
      sagaId,
      me,
      ...buildView(state, sheets, sagaId, me, round, econ.wallet, econ.wallet.currency || "灵石",ext),
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "读取庭院失败" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Rec;
    const sessionId = String(body.sessionId || "").trim();
    const op = String(body.op || "").trim();
    if (!sessionId || !op) return NextResponse.json({ ok: false, error: "缺少参数" }, { status: 400 });
    const meta = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { sagaId: true, currentRound: true } });
    if (!meta?.sagaId) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });
    const sagaId = String(meta.sagaId);
    const sessionRound = Math.max(1, Number(meta.currentRound) || 0);

    const out = await stateWriter.updateSession<Rec>(sessionId, async ({ ext: rawExt, round }) => {
      const ext = rawExt as Rec;
      const saga = await prisma.gameSaga.findUnique({ where: { id: sagaId }, select: { playAsName: true, characterSheets: true } });
      const me = String(saga?.playAsName || "主角").trim();
      const sheets = (saga?.characterSheets && typeof saga.characterSheets === "object" ? saga.characterSheets : {}) as Record<string, Rec>;
      const econ = normalizeEconomy(ext.economy, "");
      const useRound = Math.max(1, sessionRound || round || 1);
      const state = normalizeCourtyardState(ext.courtyard, sheets);
      const fail = (error: string) => ({ result: { ok: false, error } });
      const finish = (next: CourtyardState, extra: Rec = {}, patchExtra: Rec = {}, viewSheets: Record<string, Rec> = sheets) => ({
        patch: { courtyard: next, ...(op==="rest"?visitTime(ext,3):op==="quest_advance"?visitTime(ext,1):{}), ...patchExtra },
        result: {
          ok: true,
          ...extra,
          ...buildView(next, viewSheets, sagaId, me, useRound, (patchExtra.economy as Rec)?.wallet || econ.wallet, econ.wallet.currency || "灵石",ext),
        },
      });

      if(op==="wash"){
        const name=String(body.name||"").trim();
        if(name!==me&&!residentNames(state).includes(name))return fail("此人不在庭院");
        const itemId=typeof body.itemId==="string"&&body.itemId?body.itemId:undefined;
        const changed=await stateWriter.updateSheets<Record<string,Rec>>(sagaId,({sheets:fresh})=>{
          const p=fresh[name] as Rec;
          if(!p||!Object.hasOwn(fresh,name))return {result:fresh as Record<string,Rec>};
          const updated={...fresh,[name]:{...p,attire:cleanTrace(attireOfSheetGendered(p),itemId)}};
          return {sheets:updated,result:updated as Record<string,Rec>};
        });
        return finish(state,{message:"已清洗，经历保留。"}, {},changed.result);
      }
      if (op === "accept") {
        if (state.stage === "settled") return finish(state);
        const next = acceptHandover(state, useRound, me, `${sagaId}|${me}`);
        const opening = handoverOpening(state.agentName, me, state.propertyName);
        const nextEvents = appendEvent(ext.npcEvents, {
          line: `${state.agentName}在${state.propertyName}把房契与钥匙匆忙交给了${me}。`,
          kind: "panel",
          who: [state.agentName, me],
          knownBy: [state.agentName, me],
          round: useRound,
          weight: "notable",
        });
        return finish(next, { handoverText: opening }, { npcEvents: nextEvents });
      }

      if (op === "move_in") {
        const name = String(body.name || "").trim();
        const roomId = String(body.roomId || "").trim();
        if (!name || !Object.hasOwn(sheets, name) || !sheets[name]) return fail("没有这个人");
        const job = ext.townVisit?.street?.job;
        if (job?.added && job.lead === name) return fail("请先办完或结束这趟临时同行");
        if (!eligibleResident(me,name,sheets,ext)) {
          return fail("只能安排本人、队友、随行者、伴侣或在押者入住");
        }
        const prev = normalizeCourtyardState(ext.courtyard, sheets);
        const res = moveResidentIn(prev, name, roomId, useRound);
        if (res.error || !res.ok) return fail(res.error || "没能住进来");
        const moved = await stateWriter.updateSheets<boolean>(sagaId, ({ sheets: latest }) => {
          const ls = latest as Record<string, Rec>;
          const cur = ls[name];
          if (!cur || cur.alive === false || !eligibleResident(me,name,ls,ext)) return { result: false };
          return {
            sheets: { ...ls, [name]: residentSheet(cur, roomId, useRound) },
            result: true,
          };
        });
        if (!moved.result) return fail("此人已不符合入住条件");
        return finish(res.state, { message: res.text || `${name}住进了房间。` }, {}, moved.sheets);
      }

      if (op === "move_out") {
        const name = String(body.name || "").trim();
        const res = moveResidentOut(normalizeCourtyardState(ext.courtyard, sheets), name, useRound);
        if (res.error || !res.ok) return fail(res.error || "没能搬出");
        const moved = await stateWriter.updateSheets<boolean>(sagaId, ({ sheets: latest }) => {
          const ls = latest as Record<string, Rec>;
          const cur = ls[name];
          // 已无人物卡时仍须允许清理旧档空床，写库异常则不提交庭院变更。
          if (!Object.hasOwn(ls, name) || !cur) return { result: true };
          return { sheets: { ...ls, [name]: residentSheet(cur, "", useRound) }, result: true };
        });
        return finish(res.state, { message: res.text || `${name}搬出了房间。` }, {}, moved.sheets);
      }

      if (op === "rest") {
        const res = restInCourtyard(state, { round: useRound });
        if (res.error) return fail(res.error);
        // v3.109.0：气血/心境/体力真正落到角色卡——主角与同住者一起恢复，外界（主推演、角色卡、地牢）立刻看得见。
        // 先在同一把 saga 锁里读最新 sheets 再写回；写入失败就不推进庭院计数，避免「提示回血了、其实没写」。
        let written: { sheets: Record<string, any>; result: { me: CourtyardRestReport; residents: CourtyardRestReport[] } };
        try {
          written = await stateWriter.updateSheets(sagaId, ({ sheets: latest }) => {
            const done = applyCourtyardRestToSheets(latest as Record<string, Rec>, state, { me, round: useRound });
            return { sheets: done.sheets, result: { me: done.me, residents: done.residents } };
          });
        } catch {
          return fail("这次歇息没写进角色卡，稍后再试一次。");
        }
        const applied = written.result;
        const updatedSheets = written.sheets as Record<string, Rec>;
        const meReport = applied.me;
        const recoveredNames = applied.residents.filter((r) => !r.skipped).map((r) => r.name);
        const meRecovered = meReport.hpGain > 0 || meReport.spiritGain > 0 || meReport.staminaGain > 0;
        const woke = meReport.faintedCleared ? "（原本昏沉着，这一觉自然醒转了）" : "";
        const nextEvents = appendEvent(ext.npcEvents, {
          line: `${me}在庭院歇了一轮，${meRecovered ? `气血 +${meReport.hpGain}、心境 +${meReport.spiritGain}、体力 +${meReport.staminaGain}` : "气力本已饱满，只松了松筋骨"}${woke}。${recoveredNames.length ? `同住的${recoveredNames.join("、")}也一起缓过来些。` : ""}`,
          kind: "panel",
          who: [me, ...recoveredNames],
          knownBy: [me, ...recoveredNames],
          round: useRound,
          weight: "minor",
        });
        return finish(
          res.state,
          {
            message: res.text,
            hpGain: meReport.hpGain,
            spiritGain: meReport.spiritGain,
            staminaGain: meReport.staminaGain,
            faintedCleared: meReport.faintedCleared,
            restReport: meReport,
            residentReports: applied.residents,
          },
          { npcEvents: nextEvents },
          updatedSheets,
        );
      }

      if (op === "quest_advance") {
        const questId = String(body.questId || "").trim();
        const choice = String(body.choice || "").trim();
        const res = advanceQuest(normalizeCourtyardState(ext.courtyard, sheets), questId, { round: useRound, choice });
        if (res.error) return fail(res.error);
        let nextEcon = econ;
        if (res.rewardMoney > 0) {
          nextEcon = { ...econ, wallet: applyMoneyChanges(econ.wallet, [{ who: "主角", delta: res.rewardMoney, reason: `庭院支线·${res.quest?.title || ""}` }]).next };
        }
        const nextEvents = appendEvent(ext.npcEvents, {
          line: `庭院支线「${res.quest?.title || ""}」：${res.quest?.status === "done" ? "已了结" : "有了进展"}。`,
          kind: "panel",
          who: [me, state.agentName].filter(Boolean),
          knownBy: [me, state.agentName].filter(Boolean),
          round: useRound,
          weight: "minor",
        });
        return finish(res.state, { message: res.text, rewardMoney: res.rewardMoney, quest: res.quest ? questViewOf(res.quest) : undefined }, { economy: nextEcon, npcEvents: nextEvents });
      }

      if (op === "quest_new") {
        const cur = normalizeCourtyardState(ext.courtyard, sheets);
        if (cur.stage !== "settled") return fail("还没有接过房契");
        if (activeQuests(cur).length >= 5) return fail("手头支线已够多，先了结几条");
        const gen = generateQuest(cur, { round: useRound, seed: (Date.now() ^ (cur.quests.length * 2654435761)) >>> 0, me });
        if (!gen.quest) return fail("暂时没有新的支线");
        const next: CourtyardState = {
          ...cur,
          quests: [...cur.quests, gen.quest].slice(-24),
          log: [...cur.log, { at: Date.now(), round: useRound, kind: "quest" as const, text: `新支线：${gen.quest.title}` }].slice(-40),
          updatedAt: Date.now(),
        };
        return finish(next, { message: `新支线：${gen.quest.title}`, quest: questViewOf(gen.quest) });
      }

      if (op === "custom") {
        const text = String(body.text || "").trim();
        if (!text) return fail("先写一句要在院里办的事");
        const cur = normalizeCourtyardState(ext.courtyard, sheets);
        if (cur.stage !== "settled") return fail("还没有接过房契");
        const res = appendCustomQuest(cur, text, useRound);
        return finish(res.state, { message: `已记下这条支线：${res.quest.title}`, quest: questViewOf(res.quest) });
      }

      return { result: { ok: false, error: `未知操作：${op}` } };
    });

    const result = out.result || { ok: false, error: "操作未成" };
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "庭院操作失败" }, { status: 500 });
  }
}
