/**
 * 任务区（v3.67.0）· 悬赏与短工：点一下 → 接到活计 → 和对接人谈价码与底细 → 接下 → 开始行动 → 交差入账。
 *
 *   GET  /api/game/world/tasks?sessionId=…
 *        → 今日任务区告示（短工 3 + 悬赏 3）、正在谈的、手上的、已了结的、钱囊
 *   POST { sessionId, action, taskId, message? }
 *        action = approach | talk | accept | start | complete
 *
 * 规则层 task-core：价码永远夹在对接人的区间内；只有玩家点「接下」才立契；只有「开始行动」后任务才进入进行中；
 * 只有进行中的事才能交差。LLM 只扮演对接人说话、报出区间内的价、透露底细。
 * 状态落 extensions.tasks；关键节点写进已有的 npcEvents，正文由 buildTaskBoard 读同一份事实。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/game-client";
import { parseExtensions } from "@/core/game/session-extensions";
import { stateWriter } from "@/core/game/state-write";
import { applyMoneyChanges, normalizeEconomy, type EconomyState } from "@/core/game/economy";
import { appendEvent } from "@/core/game/world-memory";
import { normalizeMarketState, wageIndex } from "@/core/game/market-ledger";
import { avatarFileHash } from "@/core/game/avatar";
import { normalizeTradeContracts } from "@/core/game/world-status";
import { markTaskContractBroken, recordTradeBreach } from "@/core/game/promise-sync";
import { existsSync } from "fs";
import path from "path";
import {
  buildNegotiationPrompt, buildTaskOffers, ensureNegotiation, applyNegotiationTurn, acceptNegotiation,
  startTask, completeTask, normalizeTaskState, offerOf, parseNegotiationReply, stockNegotiationReply,
  taskKindLabel, taskContactCard, type TaskOffer, type TaskState, type Negotiation, type ActiveTask, type TaskContactCard,
} from "@/core/game/task-core";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type ExtRec = Record<string, any>;

export type TaskContactView = TaskContactCard & { hasAvatar: boolean };

/** 有立绘就显头像；没立绘的记录为 false，前端直接显姓名首字，不白发一次 404。 */
function hasPortrait(sagaId: string, name: string): boolean {
  if (!sagaId || !name) return false;
  const dir = path.join(process.cwd(), "data", "avatars", sagaId);
  const hash = avatarFileHash(name);
  return ["png", "jpeg", "webp"].some((ext) => existsSync(path.join(dir, `${hash}.${ext}`)));
}

function buildContacts(offers: TaskOffer[], state: TaskState, sagaId: string): Record<string, TaskContactView> {
  const out: Record<string, TaskContactView> = {};
  const add = (name: string, fallback?: { giverTitle?: string; location?: string }) => {
    if (!name || out[name]) return;
    out[name] = { ...taskContactCard(name, fallback), hasAvatar: hasPortrait(sagaId, name) };
  };
  for (const o of offers) add(o.giver, { giverTitle: o.giverTitle, location: o.location });
  for (const t of [...state.active, ...state.history]) add(t.giver, { location: t.location });
  return out;
}

/**
 * v3.70.0（候选 2 · 斯瑞改版）：任务区只读，永远不在这里写角色卡。
 * 以前打开任务区 / 谈一句就把六位对接人整包写进游戏本的角色簿（看一眼角色表 29 → 35）。
 * 现在对接人只作为「告示上的临时小传」随 view.contacts 发出：看榜、点角色卡索引、谈价与聊天
 * （buildNegotiationPrompt 只读告示上的对接人信息）照样可用，不占人物池。
 * 真正的角色卡等正文里这个人出现后，由叙事角色建档流程按同一份正文写出来。
 */

const MAX_TASK_REFRESH = 3;

function readRefreshMeta(ext: ExtRec, round: number): { count: number; seed: number; left: number } {
  const m = (ext.taskRefresh && typeof ext.taskRefresh === "object" ? ext.taskRefresh : {}) as Record<string, unknown>;
  const sameDay = Number(m.round) === round;
  const count = sameDay ? Math.max(0, Math.round(Number(m.count) || 0)) : 0;
  const seed = Math.max(0, Math.round(Number(m.seed) || 0));
  return { count, seed, left: Math.max(0, MAX_TASK_REFRESH - count) };
}

function buildView(ext: ExtRec, state: TaskState, offers: TaskOffer[], round: number, sagaId: string = "") {
  const econ = normalizeEconomy(ext.economy, "");
  const n = normalizeTaskState(state);
  const meta = readRefreshMeta(ext, round);
  const wallet = { currency: econ.wallet.currency || "灵石", amount: econ.wallet.amount };
  const viewOffers = offers.map((o) => {
    const nego = n.negotiations[o.id];
    const active = [...n.active, ...n.history].find((t) => t.offerId === o.id);
    return {
      id: o.id,
      kind: o.kind,
      title: o.title,
      giver: o.giver,
      giverTitle: o.giverTitle,
      location: o.location,
      summary: o.summary,
      basePay: o.basePay,
      info: o.info.map((i) => ({
        key: i.key,
        label: i.label,
        known: !!nego?.revealed.includes(i.key),
        text: nego?.revealed.includes(i.key) ? i.text : "",
      })),
      state: active ? active.stage : nego ? "negotiating" : "open",
      currentPay: nego ? nego.currentPay : undefined,
      taskId: active?.id,
    };
  });
  const negotiations: Record<string, { currentPay: number; revealed: string[]; messages: Negotiation["messages"]; lastMood?: string }> = {};
  for (const [id, nego] of Object.entries(n.negotiations)) {
    negotiations[id] = { currentPay: nego.currentPay, revealed: nego.revealed, messages: nego.messages, lastMood: nego.lastMood };
  }
  return {
    ok: true,
    day: round,
    wallet,
    sagaId,
    /** 每位对接人的角色卡（含「有没有立绘」）；前端用头像 / 名字索引进入，不把暗价与底细带出去。 */
    contacts: buildContacts(offers, n, sagaId),
    offers: viewOffers,
    negotiations,
    active: n.active,
    history: n.history.slice(-12),
    refreshLeft: meta.left,
    refreshMax: MAX_TASK_REFRESH,
  };
}

function publicNegotiation(nego: Negotiation) {
  return { taskId: nego.taskId, currentPay: nego.currentPay, revealed: nego.revealed, messages: nego.messages, lastMood: nego.lastMood };
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sessionId = (url.searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { id: true, extensions: true, currentRound: true, sagaId: true },
    });
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const ext = parseExtensions(session.extensions) as ExtRec;
    const round = session.currentRound || 0;
    const meta = readRefreshMeta(ext, round);
    const state = normalizeTaskState(ext.tasks);
    const w = wageIndex(normalizeMarketState(ext.market));
    const offers = buildTaskOffers(w, meta.seed);
    return NextResponse.json(buildView(ext, state, offers, round, session.sagaId || ""));
  } catch (e: any) {
    console.error("[tasks GET] error:", e?.message || e);
    return NextResponse.json({ ok: false, error: e?.message || "任务区没开张" }, { status: 500 });
  }
}

async function saveTasks(sessionId: string, _rawExt: unknown, patches: Partial<ExtRec>): Promise<void> {
  await stateWriter.updateSession(sessionId, () => ({ patch: patches as Record<string, unknown>, result: null }));
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const sessionId = String(body?.sessionId || "").trim();
    const action = String(body?.action || "").trim();
    const taskId = String(body?.taskId || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    if (!["approach", "talk", "accept", "start", "complete", "abandon", "refresh"].includes(action)) {
      return NextResponse.json({ ok: false, error: "不认识的动作" }, { status: 400 });
    }
    if (action !== "refresh" && !taskId) return NextResponse.json({ ok: false, error: "缺少 taskId" }, { status: 400 });
    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true, extensions: true, currentRound: true, sagaId: true,
        saga: { select: { playAsName: true } },
      },
    });
    if (!session) return NextResponse.json({ ok: false, error: "找不到这个会话" }, { status: 404 });
    const rawExt = (session.extensions || {}) as ExtRec;
    const ext = parseExtensions(rawExt) as ExtRec;
    const me = String((session.saga as any)?.playAsName || "主角").trim() || "主角";
    const round = session.currentRound || 0;
    let state = normalizeTaskState(ext.tasks);
    const econ = normalizeEconomy(ext.economy, "") as EconomyState;
    const currency = econ.wallet.currency || "灵石";
    const meta = readRefreshMeta(ext, round);
    const offers = buildTaskOffers(wageIndex(normalizeMarketState(ext.market)), meta.seed);
    const sagaId = session.sagaId || "";
    const offer = offerOf(offers, taskId);
    const viewNow = (nextState: TaskState, nextExt: ExtRec = ext) => {
      const m = readRefreshMeta(nextExt, round);
      const list = buildTaskOffers(wageIndex(normalizeMarketState(nextExt.market)), m.seed);
      return buildView(nextExt, nextState, list, round, sagaId);
    };

    if (action === "refresh") {
      // 多个窗口共享一个会话。轮次与剩余次数都在同一个写入队列里重读。
      const { ext: updated, result } = await stateWriter.updateSession(sessionId, ({ ext: latest, round: current }) => {
        const fresh = readRefreshMeta(latest, current);
        if (fresh.left <= 0) return { result: null };
        const next = { round: current, count: fresh.count + 1, seed: fresh.seed + 1 };
        return { patch: { taskRefresh: next }, result: next };
      });
      if (!result) {
        return NextResponse.json({ ok: false, error: `本轮刷新次数已用完（${MAX_TASK_REFRESH}/${MAX_TASK_REFRESH}）。` }, { status: 409 });
      }
      const batch = buildTaskOffers(wageIndex(normalizeMarketState(updated.market)), result.seed);
      return NextResponse.json({
        ok: true,
        msg: `已换上一批新告示（本轮剩余 ${MAX_TASK_REFRESH - result.count}/${MAX_TASK_REFRESH} 次）。`,
        view: buildView(updated, normalizeTaskState(updated.tasks), batch, result.round, sagaId),
      });
    }

    if (action === "approach") {
      if (!offer) return NextResponse.json({ ok: false, error: "任务区没有这桩事。" }, { status: 404 });
      const already = [...state.active, ...state.history].find((t) => t.offerId === taskId);
      if (already) return NextResponse.json({ ok: true, negotiation: null, already, view: viewNow(state) });
      const res = ensureNegotiation(state, offer, round);
      if (res.created) await saveTasks(sessionId, session.extensions, { tasks: res.state });
      return NextResponse.json({ ok: true, negotiation: publicNegotiation(res.negotiation), created: res.created, view: viewNow(res.state) });
    }

    if (action === "talk") {
      if (!offer) return NextResponse.json({ ok: false, error: "任务区没有这桩事。" }, { status: 404 });
      if ([...state.active, ...state.history].some((t) => t.offerId === taskId)) {
        return NextResponse.json({ ok: false, error: "这桩事已经接过或办过了。" }, { status: 409 });
      }
      const message = String(body?.message || "").trim().slice(0, 300);
      if (!message) return NextResponse.json({ ok: false, error: "先说点什么——问价、问底细、还个价都行。" }, { status: 400 });
      // 没 approach 过也允许直接开口（自动建谈局）
      if (!state.negotiations[taskId]) state = ensureNegotiation(state, offer, round).state;
      const nego = state.negotiations[taskId];
      const pr = buildNegotiationPrompt({ offer, negotiation: nego, playerLine: message, me, round });
      let reply = null;
      try {
        const raw = await completeText(pr.system, pr.user, { temperature: 0.8, maxTokens: 320, json: true }).catch((e: any) => {
          console.error("[tasks talk] llm failed:", e?.message || e);
          return "";
        });
        reply = parseNegotiationReply(String(raw || ""));
      } catch (e: any) {
        console.error("[tasks talk] error:", e?.message || e);
      }
      if (!reply) reply = stockNegotiationReply(offer, nego, message);
      const turned = applyNegotiationTurn(state, offer, message, reply, round);
      if (!turned.ok) return NextResponse.json({ ok: false, error: turned.error }, { status: 409 });
      await saveTasks(sessionId, session.extensions, { tasks: turned.state });
      return NextResponse.json({ ok: true, negotiation: publicNegotiation(turned.negotiation), view: viewNow(turned.state) });
    }

    if (action === "accept") {
      if (!offer) return NextResponse.json({ ok: false, error: "任务区没有这桩事。" }, { status: 404 });
      if (state.active.length >= 1) {
        return NextResponse.json({ ok: false, error: `手上已有未了之托「${state.active[0].title}」，须先交付或弃单。` }, { status: 409 });
      }
      const res = acceptNegotiation(state, offer, { currency, round });
      if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: 409 });
      const ev = appendEvent((ext.npcEvents || []) as any, {
        line: `${me}与${res.task.giver}谈妥${taskKindLabel(res.task.kind)}「${res.task.title}」的酬劳 ${res.task.pay} ${currency}，接下了这桩事。`,
        kind: "promise", who: [me, res.task.giver], knownBy: [me, res.task.giver], round, weight: "notable", seed: 37,
      } as any);
      const prevCons = normalizeTradeContracts(ext.tradeContracts);
      const nextCons = [
        ...prevCons,
        {
          id: `tc_task_${res.task.id}`,
          withNpc: res.task.giver,
          terms: `委托「${res.task.title}」· 谈妥酬劳 ${res.task.pay} ${currency}`,
          // v3.92.0（P2）：任务是玩家应下要交付的事——履约人写玩家，弃单才会记到玩家头上。
          owedBy: "player" as const,
          status: "active" as const,
          round,
          createdAt: new Date().toISOString(),
        },
      ].slice(-24);
      await saveTasks(sessionId, session.extensions, { tasks: res.state, npcEvents: ev, tradeContracts: nextCons });
      return NextResponse.json({ ok: true, task: res.task, view: viewNow(res.state, { ...ext, tradeContracts: nextCons }) });
    }

    if (action === "start") {
      const res = startTask(state, taskId, round);
      if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: 409 });
      const t = res.task;
      const ev = appendEvent((ext.npcEvents || []) as any, {
        line: `${me}开始行动：${taskKindLabel(t.kind)}「${t.title}」（对接人 ${t.giver}，谈妥 ${t.pay} ${t.currency}）。`,
        kind: "help", who: [me, t.giver], knownBy: [me, t.giver], round, weight: "notable", seed: 41,
      } as any);
      await saveTasks(sessionId, session.extensions, { tasks: res.state, npcEvents: ev });
      // 这句会作为「你的选择」显示在正文页上：只写玩家真的去做什么；任务、酬劳、底细由 taskBoard 注入给叙事。
      const intent = `${me}动身去${t.location}，找${t.giver}，开始做${taskKindLabel(t.kind)}「${t.title}」（已谈妥酬劳 ${t.pay} ${t.currency}）。`;
      return NextResponse.json({ ok: true, task: t, intent, view: viewNow(res.state) });
    }

    if (action === "complete") {
      const res = completeTask(state, taskId, round);
      if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: 409 });
      const t = res.task;
      const paid = applyMoneyChanges(econ.wallet, [{ who: "主角", delta: t.pay, reason: `交差：${t.title}` }]);
      if (paid.rejected.length) return NextResponse.json({ ok: false, error: paid.rejected[0].why }, { status: 400 });
      const nextEcon = { ...econ, wallet: paid.next };
      const ev = appendEvent((ext.npcEvents || []) as any, {
        line: `${me}办完了${taskKindLabel(t.kind)}「${t.title}」，在${t.giver}处交差，如约领到 ${t.pay} ${t.currency}。`,
        kind: "promise_kept", who: [me, t.giver], knownBy: [me, t.giver], round, weight: "notable", seed: 43,
      } as any);
      const nextCons = normalizeTradeContracts(ext.tradeContracts).map((c) =>
        c.id === `tc_task_${t.id}` || c.terms.includes(`委托「${t.title}」`) ? { ...c, status: "fulfilled" as const } : c,
      );
      await saveTasks(sessionId, session.extensions, { tasks: res.state, npcEvents: ev, economy: nextEcon, tradeContracts: nextCons });
      return NextResponse.json({
        ok: true, task: { ...t, stage: "done" }, paid: t.pay, wallet: paid.next,
        msg: `「${t.title}」交差了，${t.pay} ${t.currency}入账。`,
      view: buildView({ ...ext, economy: nextEcon, tradeContracts: nextCons }, res.state, offers, round, sagaId),
      });
    }

    if (action === "abandon") {
      const idx = state.active.findIndex((t) => t.id === taskId || t.offerId === taskId);
      if (idx < 0) return NextResponse.json({ ok: false, error: "手上没有这桩委托" }, { status: 404 });
      const t = state.active[idx];
      const nextActive = state.active.filter((_, i) => i !== idx);
      const nextHistory = [...state.history, { ...t, stage: "done" as const, outcome: "abandoned" as const, completedRound: round }];
      const nextState: TaskState = { ...state, active: nextActive, history: nextHistory };
      const ev = appendEvent((ext.npcEvents || []) as any, {
        line: `${me}半途弃单跑路，未向${t.giver}交付「${t.title}」。`,
        kind: "betray", who: [me, t.giver], knownBy: [me, t.giver], round, weight: "notable", seed: 53,
      } as any);
      // v3.92.0（P2）：只把这一份任务契约判为 broken；随后交给 recordTradeBreach 统一入账
      const { tradeContracts: nextCons } = markTaskContractBroken(ext.tradeContracts, t.id, t.title);
      let sheetsForBreach: Record<string, any> | null = null;
      if (sagaId) {
        const up = await stateWriter.updateSheets(sagaId, ({ sheets }) => {
          const curMe = sheets[me] || {};
          const prevStats = curMe.worldStats && typeof curMe.worldStats === "object" ? curMe.worldStats : {};
          sheets[me] = {
            ...curMe,
            worldStats: { ...prevStats, corruption: Math.min(100, (Number(prevStats.corruption) || 0) + 3), lastNote: `弃单「${t.title}」` },
          };
          if (sheets[t.giver]?.relationState?.axes) {
            const ax = sheets[t.giver].relationState.axes;
            sheets[t.giver] = {
              ...sheets[t.giver],
              relationState: { ...sheets[t.giver].relationState, axes: { ...ax, trust: Math.max(0, (ax.trust || 0) - 15), affection: Math.max(0, (ax.affection || 0) - 10) } },
            };
          }
          return { sheets, result: sheets };
        }).catch((e: unknown) => {
          console.warn("[tasks abandon] updateSheets failed:", e instanceof Error ? e.message : e);
          return null;
        });
        sheetsForBreach = up?.sheets || null;
      }
      // v3.92.0（P2）：弃单跑路是明确的失信信号 → 契约转 broken 后统一走 recordTradeBreach：
      // 因果账（contract 越界 + 失信约定镜像）落一笔；即时只有雇主知道，不广播全城。
      const breach = recordTradeBreach({
        consequences: ext.consequences,
        tradeContracts: nextCons,
        promises: ext.promises,
        actor: me,
        round,
        sheets: sheetsForBreach,
      });
      await saveTasks(sessionId, session.extensions, {
        tasks: nextState, npcEvents: ev, tradeContracts: breach.tradeContracts,
        consequences: breach.consequences, promises: breach.promises,
      });
      return NextResponse.json({
        ok: true,
        msg: `已弃下「${t.title}」，无酬劳，雇主心生不满。`,
        breachRecorded: breach.addedCount > 0,
        knownBy: breach.newlyKnown.map((k) => k.recipient),
        view: viewNow(nextState, { ...ext, tradeContracts: breach.tradeContracts }),
      });
    }

    return NextResponse.json({ ok: false, error: "不认识的动作" }, { status: 400 });
  } catch (e: any) {
    console.error("[tasks POST] error:", e?.message || e);
    return NextResponse.json({ ok: false, error: e?.message || "这一步没走通" }, { status: 500 });
  }
}
