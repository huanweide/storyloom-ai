/**
 * /api/game/world/town-life —— 百业志 · 八间铺面与斗兽场的生活层接口（v3.106.0 · M1）
 *
 * GET  ?sessionId=        → 当前百业志状态 + 铺面/斗兽场名录 + 工钱指数 + 视图所需元数据
 *                           （顺手确保百业志的掌柜/场主都是真角色卡：ensureLifeNpcSheets → characterSheets）
 * POST { sessionId, op }  → 四类动作 + 闹事：
 *   enter_shop / leave_shop / move_shop { shop, zone }     走进、离开、换区（闹过事有冷脸期，进不去）
 *   enter_arena / leave_arena / move_arena { zone }        斗兽场进、出、换区
 *   work { building, job }                                 打工（同铺同岗同班次只结一次）
 *   new_plot { building, text } / close_plot { plotId }    自己开一条开场线索 / 收线（顺手再长一条新的）
 *   trouble { building, note? }                            大闹一场 → 被轰出去 + 冷脸期 + 口碑/热度掉，
 *                                                          并同步写进 repute / consequences(越界) / npcEvents
 *
 * 所有读写都走 extensions.townLife 这一份状态（与主推演白名单同一份）：
 *   写入走 stateWriter.updateSession 只交补丁；每次动作前先按时钟结算漏掉的时段（settleTownLife）。
 *   打工与线索了结的赏钱走 economy 的 applyMoneyChanges，钱囊一笔一笔都有来路。
 * 买卖、盘铺、上台比斗仍是原接口的事——这里只添「铺子活着、人打过工、线索开场即止、闹事有后果」这层。
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseExtensions } from "@/core/game/session-extensions";
import { stateWriter } from "@/core/game/state-write";
import { applyMoneyChanges, normalizeEconomy } from "@/core/game/economy";
import { normalizeMarketState, wageIndex } from "@/core/game/market-ledger";
import { normalizeClock, PERIOD_NAMES, PERIODS_PER_DAY } from "@/core/game/world-clock";
import { adjustRepute, normalizeReputeBook } from "@/core/game/reputation";
import { normalizeConsequenceState } from "@/core/game/consequence-state";
import { recordTransgression } from "@/core/game/transgression";
import { appendEvent } from "@/core/game/world-memory";
import {
  ARENA_DEF,
  ARENA_JOBS,
  SHOPS,
  TROUBLE_FAME_DROP,
  addCustomPlot,
  causeTrouble,
  closePlot,
  emptyTownLifeState,
  ensureLifeNpcSheets,
  enterArena,
  enterShop,
  leaveArena,
  leaveShop,
  moveArenaZone,
  moveShopZone,
  normalizeTownLifeState,
  settleTownLife,
  shopDefOf,
  summarizeTownLife,
  workShift,
  type TownLifeState,
} from "@/core/game/town-life";

import {isShut,visitTime,visitState} from "@/core/game/town-visit";
export const dynamic = "force-dynamic";

type Rec = Record<string, any>;

function normClockOf(ext: Rec): { day: number; period: number } {
  const c = normalizeClock(ext.clock);
  return { day: Math.max(1, c.day), period: ((c.period % PERIODS_PER_DAY) + PERIODS_PER_DAY) % PERIODS_PER_DAY };
}

function buildView(state: TownLifeState, round: number, clock: { day: number; period: number }, wi: number, wallet: Rec, me: string) {
  return {
    ok: true as const,
    me,
    round,
    clock,
    periodName: PERIOD_NAMES[clock.period] || "晨",
    wageIndex: wi,
    wallet: { amount: Math.round(Number(wallet?.amount) || 0), currency: String(wallet?.currency || "灵石") },
    shops: SHOPS,
    arena: ARENA_DEF,
    arenaJobs: ARENA_JOBS,
    state,
    summary: summarizeTownLife(state),
  };
}

/** 真 NPC 落卡：百业志的掌柜/场主都有角色卡（已有真卡绝不覆盖，只补缺的 townVenue——补标也要落盘，不只看新建）。 */
async function ensureNpcs(sagaId: string, nowIso = new Date().toISOString()): Promise<void> {
  try {
    await stateWriter.updateSheets(sagaId, ({ sheets }) => {
      const res = ensureLifeNpcSheets(sheets as Record<string, any>, nowIso);
      return res.changed ? { sheets: res.sheets, result: res.createdNames } : { result: [] };
    });
  } catch {
    /* 落卡失败不挡读面板 */
  }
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
    if (session.sagaId) await ensureNpcs(session.sagaId);
    const ext = parseExtensions(session.extensions) as Rec;
    const econ = normalizeEconomy(ext.economy, "");
    const market = normalizeMarketState(ext.market);
    const wi = wageIndex(market);
    const clock = normClockOf(ext);
    const me = String(session.saga?.playAsName || "主角").trim();
    const round = Math.max(1, Number(session.currentRound) || 1);
    // 读也按时钟推到当前时段（纯函数、不落库）：世界自己进账/开赛/晨间长线索，别等玩家先点一下按钮才看见。
    const rawLife = normalizeTownLifeState(ext.townLife);
    const state = rawLife
      ? settleTownLife(rawLife, clock, { round, wageIndex: wi, now: Date.now() }).state
      : emptyTownLifeState();
    return NextResponse.json(buildView(state, round, clock, wi, econ.wallet as Rec, me));
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "读取百业志失败" }, { status: 500 });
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
    const nowIso = new Date().toISOString();
    await ensureNpcs(sagaId, nowIso);

    const out = await stateWriter.updateSession<Rec>(sessionId, async ({ ext: rawExt, round }) => {
      const ext = rawExt as Rec;
      const useRound = Math.max(1, sessionRound || round || 1);
      const clock = normClockOf(ext);
      const econ = normalizeEconomy(ext.economy, "");
      const market = normalizeMarketState(ext.market);
      const wi = wageIndex(market);
      const now = Date.now();
      const sagRow = await prisma.gameSaga.findUnique({ where: { id: sagaId }, select: { playAsName: true } });
      const me = String(sagRow?.playAsName || "主角").trim();
      const currency = String((econ.wallet as Rec)?.currency || "灵石");

      const cur = normalizeTownLifeState(ext.townLife) || emptyTownLifeState();
      const settled = settleTownLife(cur, clock, { round: useRound, wageIndex: wi, now });
      const state0 = settled.state;

      const finish = (next: TownLifeState, message: string, moneyDelta = 0, reason = "") => {
        const patch: Rec = { townLife: next, ...(["work","trouble","close_plot"].includes(op)?visitTime(ext,op==="work"?3:1):{}) };
        if(ext.townVisit&&["move_shop","move_arena","enter_shop","enter_arena"].includes(op)){
          const arena=op.endsWith("arena");
          const venue=arena?"arena":shopId==="erotic"?"erotic-shop":shopId==="black"||shopId==="slave"?"blackmarket":shopId==="tea"?"market":"merchant-street";
          patch.townVisit=visitState({...ext.townVisit,venue,room:arena||shopId==="erotic"?zone:shopId,zone:arena||shopId==="erotic"?"":zone,revision:ext.townVisit.revision+1});
        }
        let wallet = econ.wallet as Rec;
        if (moneyDelta !== 0) {
          const nextEcon = { ...econ, wallet: applyMoneyChanges(econ.wallet, [{ who: "主角", delta: moneyDelta, reason: reason || message.slice(0, 40) }]).next };
          patch.economy = nextEcon;
          wallet = nextEcon.wallet as Rec;
        }
        return { patch, result: { ...buildView(next, useRound, patch.clock||clock, wi, wallet, me), message } };
      };
      const fail = (error: string) => ({ result: { ok: false as const, error } });

      const shopId = String(body.shop || "").trim();
      const zone = String(body.zone || "").trim();
      const building = String(body.building || "").trim();
      const jobId = String(body.job || "").trim();

      if (["work","enter_shop","enter_arena","move_shop","move_arena","close_plot"].includes(op)&&isShut(String(body.building||shopId||(op.includes("arena")?"arena":"")),clock.period))return fail("此处已经打烊，请换个时段再来");
      if (op === "enter_shop") {
        const r = enterShop(state0, shopId, { round: useRound, now, clock });
        if (!r.ok) return fail(r.error || "进不去");
        return finish(r.state, r.note);
      }
      if (op === "leave_shop") {
        const r = leaveShop(state0, shopId, { round: useRound, now });
        if (!r.ok) return fail(r.error || "出不去");
        return finish(r.state, r.note);
      }
      if (op === "move_shop") {
        const r = moveShopZone(state0, shopId, zone, { round: useRound, now });
        if (!r.ok) return fail(r.error || "走不过去");
        return finish(r.state, r.note);
      }
      if (op === "enter_arena") {
        const r = enterArena(state0, { round: useRound, now, clock });
        if (!r.ok) return fail(r.error || "进不去");
        return finish(r.state, r.note);
      }
      if (op === "leave_arena") {
        const r = leaveArena(state0, { round: useRound, now });
        if (!r.ok) return fail(r.error || "出不去");
        return finish(r.state, r.note);
      }
      if (op === "move_arena") {
        const r = moveArenaZone(state0, zone, { round: useRound, now });
        if (!r.ok) return fail(r.error || "走不过去");
        return finish(r.state, r.note);
      }
      if (op === "work") {
        const r = workShift(state0, building, jobId, { round: useRound, clock, wageIndex: wi, now });
        if (!r.ok) return fail(r.error || "这班没做成");
        const msg = `${r.note}${r.pay > 0 ? `（工钱 ${r.pay} ${currency}）` : ""}`;
        return finish(r.state, msg, r.pay, `百业打工 · ${building}/${jobId}`);
      }
      if (op === "new_plot") {
        const r = addCustomPlot(state0, building as any, String(body.text || ""), { round: useRound, now });
        if (r.error || !r.plot) return fail(r.error || "立不起来这条线");
        return finish(r.state, `自开一线：「${r.plot.title}」——只给了开场，后头怎么走，写下你的第一步。`);
      }
      if (op === "close_plot") {
        const plotId = String(body.plotId || "").trim();
        if (!plotId) return fail("没说是哪条线索");
        const r = closePlot(state0, plotId, { round: useRound, now, note: String(body.note || "") });
        if (!r.ok) return fail(r.error || "收不了这条线");
        const p = r.plot!;
        const msg = `线索了结：「${p.title}」${r.rewardMoney > 0 ? `，得赏 ${r.rewardMoney} ${currency}` : ""}${r.followUp ? `；街面上又起一桩事：「${r.followUp.title}」。` : "。"}`;
        return finish(r.state, msg, r.rewardMoney, `线索了结 · ${p.title}`);
      }
      if (op === "trouble") {
        const r = causeTrouble(state0, building, { round: useRound, clock, now, note: String(body.note || "") });
        if (!r.ok) return fail(r.error || "闹不起来");
        const isArena = building === "arena";
        const name = isArena ? ARENA_DEF.name : shopDefOf(building)?.name || "铺子";
        const keeper = isArena ? ARENA_DEF.keeper : shopDefOf(building)?.keeper || "掌柜";
        // 后端联通：主角声望（repute）↓、越界账（consequences.transgression）记一笔、事件流（npcEvents）留一条
        const rep = adjustRepute(normalizeReputeBook(ext.repute), { name: me, fame: -TROUBLE_FAME_DROP, round: useRound });
        const cons0 = normalizeConsequenceState(ext.consequences);
        const tg = recordTransgression(cons0.transgression, {
          kind: "violence",
          severity: 2,
          actor: me,
          target: keeper,
          label: `在${name}大闹一场`,
          at: new Date(now).toISOString(),
          round: useRound,
          id: `life-trouble-${building}-${useRound}-${now}`,
        });
        const nextEvents = appendEvent(ext.npcEvents, {
          line: `${me}在${name}大闹一场，被${keeper}当场轰出门；铺子口碑与主角声望一起掉了。`,
          kind: "fight",
          who: [me, keeper],
          knownBy: [me, keeper],
          round: useRound,
          weight: "notable",
          source: "panel",
          action: "大闹",
          target: keeper,
          outcome: "被轰出去",
        });
        return {
          patch: {
            townLife: r.state,
            repute: rep.book,
            consequences: { ...cons0, transgression: tg.next },
            npcEvents: nextEvents,
          },
          result: {
            ...buildView(r.state, useRound, clock, wi, econ.wallet as Rec, me),
            message: `${r.note}（主角声望 -${TROUBLE_FAME_DROP}）`,
          },
        };
      }
      return fail(`未知操作：${op}`);
    });

    const result = out.result || { ok: false, error: "操作未成" };
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "百业志操作失败" }, { status: 500 });
  }
}
