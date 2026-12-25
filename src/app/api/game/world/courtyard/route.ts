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
import { seedRelationState } from "@/core/game/relation-state";
import {
  acceptHandover,
  activeQuests,
  appendCustomQuest,
  advanceQuest,
  generateQuest,
  handoverOpening,
  moveResidentIn,
  moveResidentOut,
  normalizeCourtyardState,
  questViewOf,
  restInCourtyard,
  type CourtyardState,
} from "@/core/game/courtyard";

export const dynamic = "force-dynamic";

type Rec = Record<string, any>;

function avatarOf(sagaId: string, name: string): string {
  return `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}`;
}

function prisonersOf(sheets: Record<string, Rec>, sagaId: string) {
  return Object.entries(sheets)
    .filter(([name, s]) => name && s && s.relationState?.imprisoned && !s.relationState?.dead && !s?.dead)
    .map(([name, s]) => ({
      name,
      title: String(s.title || s.role || "在押"),
      roomId: (s.relationState?.courtyardRoom as string) || "",
      avatarUrl: avatarOf(sagaId, name),
    }));
}

function residentNames(state: CourtyardState): string[] {
  return state.rooms.flatMap((r) => r.residents);
}

function buildView(state: CourtyardState, sheets: Record<string, Rec>, sagaId: string, me: string, round: number, wallet: Rec, econCurrency: string) {
  const meSheet = sheets[me] || {};
  const prisoners = prisonersOf(sheets, sagaId).filter((p) => !residentNames(state).includes(p.name));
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
    meStatus: {
      hp: typeof meSheet.status?.hp === "number" ? meSheet.status.hp : null,
      spirit: typeof meSheet.status?.spirit === "number" ? meSheet.status.spirit : null,
      mood: typeof meSheet.status?.mood === "string" ? meSheet.status.mood : "",
    },
    canRest: state.stage === "settled" && state.lastRestRound !== round,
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
      ...buildView(state, sheets, sagaId, me, round, econ.wallet, econ.wallet.currency || "灵石"),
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
      const finish = (next: CourtyardState, extra: Rec = {}, patchExtra: Rec = {}) => ({
        patch: { courtyard: next, ...patchExtra },
        result: {
          ok: true,
          ...extra,
          ...buildView(next, sheets, sagaId, me, useRound, (patchExtra.economy as Rec)?.wallet || econ.wallet, econ.wallet.currency || "灵石"),
        },
      });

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
        if (!name || !sheets[name]) return fail("没有这个人");
        if (!sheets[name]?.relationState?.imprisoned || sheets[name]?.relationState?.dead) {
          return fail("只能带暗牢在押的人进庭院");
        }
        const prev = normalizeCourtyardState(ext.courtyard, sheets);
        const res = moveResidentIn(prev, name, roomId, useRound);
        if (res.error || !res.ok) return fail(res.error || "没能住进来");
        let moved = false;
        await stateWriter.updateSheets(sagaId, ({ sheets: latest }) => {
          const ls = latest as Record<string, Rec>;
          const cur = ls[name];
          if (!cur) return { result: false };
          const rs = seedRelationState({ existing: cur.relationState });
          moved = true;
          return {
            sheets: {
              ...ls,
              [name]: {
                ...cur,
                relationState: { ...rs, courtyardRoom: roomId, courtyardAtRound: useRound },
                updatedAt: new Date().toISOString(),
              },
            },
            result: true,
          };
        }).catch(() => {});
        if (!moved) return fail("此人不在角色卡里");
        return finish(res.state, { message: res.text || `${name}住进了房间。` });
      }

      if (op === "move_out") {
        const name = String(body.name || "").trim();
        const res = moveResidentOut(normalizeCourtyardState(ext.courtyard, sheets), name, useRound);
        if (res.error || !res.ok) return fail(res.error || "没能搬出");
        await stateWriter.updateSheets(sagaId, ({ sheets: latest }) => {
          const ls = latest as Record<string, Rec>;
          const cur = ls[name];
          if (!cur || !cur.relationState) return { result: false };
          const rs = { ...cur.relationState };
          delete rs.courtyardRoom;
          delete rs.courtyardAtRound;
          return { sheets: { ...ls, [name]: { ...cur, relationState: rs, updatedAt: new Date().toISOString() } }, result: true };
        }).catch(() => {});
        return finish(res.state, { message: res.text || `${name}搬出了房间。` });
      }

      if (op === "rest") {
        const meSheet = sheets[me] || {};
        const curHp = typeof meSheet.status?.hp === "number" ? meSheet.status.hp : null;
        const curSpirit = typeof meSheet.status?.spirit === "number" ? meSheet.status.spirit : null;
        const res = restInCourtyard(normalizeCourtyardState(ext.courtyard, sheets), { round: useRound, hp: curHp, spirit: curSpirit });
        if (res.error) return fail(res.error);
        const newHp = curHp != null ? Math.min(100, curHp + res.hpGain) : null;
        const newSpirit = curSpirit != null ? Math.min(100, curSpirit + res.spiritGain) : null;
        await stateWriter.updateSheets(sagaId, ({ sheets: latest }) => {
          const ls = latest as Record<string, Rec>;
          const cur = ls[me] || {};
          const st = (cur.status && typeof cur.status === "object" ? cur.status : {}) as Rec;
          return {
            sheets: {
              ...ls,
              [me]: {
                ...cur,
                status: {
                  ...st,
                  ...(newHp != null ? { hp: newHp } : {}),
                  ...(newSpirit != null ? { spirit: newSpirit } : {}),
                  mood: "松快",
                  restedAtRound: useRound,
                },
                updatedAt: new Date().toISOString(),
              },
            },
            result: true,
          };
        }).catch(() => {});
        const nextEvents = appendEvent(ext.npcEvents, {
          line: `${me}在庭院歇了一轮，气血与心境都缓过来些。`,
          kind: "panel",
          who: [me],
          knownBy: [me],
          round: useRound,
          weight: "minor",
        });
        return finish(res.state, { message: res.text, hpGain: res.hpGain, spiritGain: res.spiritGain }, { npcEvents: nextEvents });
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
