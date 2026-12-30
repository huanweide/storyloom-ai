/**
 * /api/game/world/brothel —— 青楼（城镇青楼）接口（v3.105.0 · 青楼 M1 骨架）
 *
 * GET  ?sessionId=          → 此刻楼层状态 + 九区表 + 驻场人物 + 视图所需元数据（轮次/时钟/钱囊）
 * POST { sessionId, op }    → 只做「可进可出 + 在九区走动」：
 *   enter                  从正门进楼，落在花厅（幂等）
 *   leave                  掀帘出楼（幂等）
 *   move { room }          在九区之间走动（room 必须是 hall/chamber/loft/yard/bath/room/ledger/alley/quiet）
 *
 * 所有读写都走 extensions.brothel 这一份状态；写入走 stateWriter.updateSession（只交补丁，不整包覆盖），
 * 主推演的写回白名单也已认这个键，两者不会互相抹掉。
 * 这不是另一套「玩法」接口：评估/契约/项目/班表/赎身在后续里程碑（M2+）接入同一份状态与同一条推演主线。
 */
import { maskAt } from "@/core/game/shadow-policy";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseExtensions } from "@/core/game/session-extensions";
import { stateWriter } from "@/core/game/state-write";
import { normalizeEconomy } from "@/core/game/economy";
import { normalizeClock, PERIOD_NAMES } from "@/core/game/world-clock";
import { envelopeSeeds, readNarrative, writeEnvelope } from "@/core/game/narrative/ledger";
import { ensureBrothelNpcLines, seedBrothelHazyMemories } from "@/core/game/brothel-lines";
import {
  BROTHEL_KEEPER,
  BROTHEL_NAME,
  BROTHEL_PEOPLE,
  BROTHEL_ZONES,
  ensureBrothelCast,
  emptyBrothelState,
  enterBrothel,
  applyBrothelOutburst,
  leaveBrothel,
  moveRoom,
  normalizeBrothelState,
  peopleInRoom,
  type BrothelState,
} from "@/core/game/brothel";

/**
 * 青楼八位驻场各开一条「自己的线」进叙事账本（工作台的数据源），幂等：
 * 八条都在就不写库；补过之后主引擎的 NPC 自主章节（noteNpcChapter）会自然接进同一条线。
 */
async function ensureBrothelStorylines(sagaId: string, round: number): Promise<void> {
  try {
    const sg = await prisma.gameSaga.findUnique({ where: { id: sagaId }, select: { causality: true } });
    if (!sg) return;
    const ledger = readNarrative(sg.causality);
    const { ledger: next, added, updated } = ensureBrothelNpcLines(ledger, { round });
    if (!added.length && !updated.length) return;
    await prisma.gameSaga.update({
      where: { id: sagaId },
      data: { causality: writeEnvelope(sg.causality, envelopeSeeds(sg.causality), next) as any },
    });
  } catch (e) {
    console.warn("[brothel lines]", e);
  }
}

import {visitState} from "@/core/game/town-visit";
export const dynamic = "force-dynamic";

type Rec = Record<string, any>;

function buildView(state: BrothelState, round: number, clock: { day: number; period: number }, wallet: Rec, me: string) {
  const periodCount = PERIOD_NAMES.length;
  const period = ((Math.round(Number(clock?.period) || 0) % periodCount) + periodCount) % periodCount;
  const day = Math.max(1, Math.round(Number(clock?.day) || 1));
  return {
    ok: true as const,
    me,
    round,
    clock: { day, period },
    periodName: PERIOD_NAMES[period],
    wallet: { amount: Math.round(Number(wallet?.amount) || 0), currency: String(wallet?.currency || "灵石") },
    house: { name: state.houseName || BROTHEL_NAME, keeper: BROTHEL_KEEPER },
    state,
    zones: BROTHEL_ZONES,
    /** 此刻这一区里的驻场人（真 NPC 种子，见 BROTHEL_PEOPLE） */
    people: peopleInRoom(state.room),
    staff: BROTHEL_PEOPLE,
    counts: {
      roster: state.members.length,
      activeProjects: state.projects.filter((p) => p.active).length,
      shifts: state.shifts.length,
      ledger: state.ledger.length,
    },
  };
}

export async function GET(req: Request) {
  try {
    const sessionId = String(new URL(req.url).searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { extensions: true, currentRound: true, sagaId: true, saga: { select: { playAsName: true } } },
    });
    if (!session) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });
    const ext = parseExtensions(session.extensions);
    const state = normalizeBrothelState(ext.brothel) || emptyBrothelState();
    const econ = normalizeEconomy(ext.economy, "");
    const clock = normalizeClock(ext.clock);
    const me = String(session.saga?.playAsName || "主角").trim();
    const round = Math.max(1, Number(session.currentRound) || 1);
    // 模糊旧闻：每开一局按 session id 给八位驻场各抽一条只有本人知道的旧事，灌进原系统 NPC 经历簿（ext.npcEvents）
    // → world/chat 的 buildMemoryBlock 会把本人的那条放进【他最近经历过的】，其余七位与玩家都看不到（信息差）。
    try {
      await stateWriter.updateSession<Rec>(sessionId, async ({ ext: rawExt }) => {
        const curExt = rawExt as Rec;
        const r = seedBrothelHazyMemories(curExt.npcEvents, { sessionSeed: sessionId, round });
        if (!r.added) return { result: { added: 0 } };
        return { patch: { npcEvents: r.events }, result: { added: r.added } };
      });
    } catch (e) {
      console.warn("[brothel hazy memories]", e);
    }
    // 把驻场八人落成真正的角色卡（只补缺、不覆盖），让原系统（world/chat、world/memory、人物面板）都认他们
    let sheets: Rec = {};
    if (session.sagaId) {
      try {
        const out = await stateWriter.updateSheets<Rec>(String(session.sagaId), ({ sheets: cur }) => {
          const r = ensureBrothelCast(cur);
          // added = 新补进的八张卡；upgraded = 老存档里补上「过日子 / 手上有件事」的种子卡
          return r.added.length + r.upgraded.length ? { sheets: r.sheets, result: r.sheets } : { result: r.sheets };
        });
        sheets = out.result || out.sheets || {};
      } catch {
        sheets = {};
      }
      // 八位驻场自己的线：补进叙事账本（老存档第一次打开青楼时补一次，之后只读）
      await ensureBrothelStorylines(String(session.sagaId), round);
    }
    const view = buildView(state, round, clock, econ.wallet as Rec, me);
    const withSheet = (p: (typeof view.staff)[number]) => {
      const card = sheets[p.name];
      const status = card && typeof card === "object" ? (card as Rec).status : null;
      return {
        ...p,
        /** true = 这名字在 saga.characterSheets 里有一张真实角色卡（world/chat 等原系统可直接找他说话） */
        fromSheet: !!card,
        sheetRole: card && typeof card === "object" ? String((card as Rec).role || "") : "",
        sheetLocation: status && typeof status === "object" ? String((status as Rec).location || "") : "",
      };
    };
    return NextResponse.json({
      ...view,
      people: view.people.map(withSheet),
      staff: view.staff.map(withSheet),
      cast: { realCards: view.staff.filter((p) => !!sheets[p.name]).length, total: view.staff.length },
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "读取青楼失败" }, { status: 500 });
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
    const sessionRound = Math.max(1, Number(meta.currentRound) || 1);

    const out = await stateWriter.updateSession<Rec>(sessionId, async ({ ext: rawExt, round }) => {
      const ext = rawExt as Rec;
      const useRound = Math.max(1, sessionRound || round || 1);
      const cur = normalizeBrothelState(ext.brothel) || emptyBrothelState();
      const saga = await prisma.gameSaga.findUnique({ where: { id: sagaId }, select: { playAsName: true } });
      const me = String(saga?.playAsName || "主角").trim();
      const econ = normalizeEconomy(ext.economy, "");
      const clock = normalizeClock(ext.clock);
      const now = Date.now();

      const finish = (next: BrothelState, message: string) => ({
        patch: { brothel: next,...(op==="move"&&ext.townVisit?.venue==="brothel"?{townVisit:visitState({...ext.townVisit,room:next.room,revision:ext.townVisit.revision+1})}:{}) },
        result: { ...buildView(next, useRound, clock, econ.wallet as Rec, me), message },
      });
      const fail = (error: string) => ({ result: { ok: false as const, error } });

      if (op === "enter") {
        const r = enterBrothel(cur, { round: useRound, now });
        if (r.error) return fail(r.error);
        return finish(r.state, r.note);
      }
      if (op === "outburst") {
        // 外界推演落了重手：在楼里大闹，被逐出去（规则上等同九娘/铁牛翻了脸）
        const r = applyBrothelOutburst(cur, { round: useRound, now, reason: String((body as any).reason || "").trim() || undefined });
        return finish(r.state, r.note);
      }
      if (op === "leave") {
        const r = leaveBrothel(cur, { round: useRound, now });
        return finish(r.state, r.note);
      }
      if (op === "move") {
        const face=maskAt(String(body.room||""),!!ext.justice?.masked);
        if(face.blocked)return fail(face.warning);
        const r = moveRoom(cur, String(body.room || "").trim(), { round: useRound, now });
        if (r.error) return fail(r.error);
        return finish(r.state, r.note);
      }
      return fail(`未知操作：${op}`);
    });

    const result = out.result || { ok: false, error: "操作未成" };
    if (result.ok) await ensureBrothelStorylines(sagaId, Math.max(1, Number((result as Rec).round) || 1));
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "青楼操作失败" }, { status: 500 });
  }
}
