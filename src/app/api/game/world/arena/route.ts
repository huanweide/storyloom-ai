/**
 * /api/game/world/arena —— 地下竞技场实时战斗推演与押注 API（v3.91.0）
 *
 * 复用外界战录数据结构（BattleRecord / BattleMove / data/battles/<sagaId>.json）：
 *   GET  ?sessionId=...  → 当前场次（若有）、待战选手、钱囊、历史战录
 *   POST { sessionId, op: "setup" | "bet" | "round" | "reset", leftName?, rightName?, side?, amount?, shout? }
 *     - setup：安排两位真卡上台（支持本人亲上 / 派同行人 / NPC 对决）
 *     - bet：开打前押注（扣灵石，终局按赔率结算）
 *     - round：自然推进一回合交锋（调用轻量 LLM 写动作或五档保底，真实扣体力、伤势与致命判定，同步写入 BattleRecord）
 *     - 旁观者对话仍走 /api/game/world/town，与战斗完全并行不阻塞！
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { completeText } from "@/core/llm/client";
import { parseExtensions } from "@/core/game/session-extensions";
import { stateWriter } from "@/core/game/state-write";
import { applyMoneyChanges, normalizeEconomy } from "@/core/game/economy";
import { appendEvent } from "@/core/game/world-memory";
import { saveBattle } from "@/core/game/battle-store";
import type { BattleMove, BattleRecord, BattleRound } from "@/core/game/battle-types";
import { BATTLE_PUBLIC, stampBattleExposure } from "@/core/game/battle-ledger";
import { normalizeReputeBook, reputeOf } from "@/core/game/reputation";
import { seedRelationState } from "@/core/game/relation-state";
import { distillCapsuleLine, saveCapsule } from "@/core/game/capsule-memory";
import { memoryTiersOf } from "@/core/game/npc-profile-seed";
import { consumeCombatBuffs, eligibleArenaTeam, normalizePartyBuffs, normalizePartyMembers } from "@/core/game/town-gameplay";

export const dynamic = "force-dynamic";

type Rec = Record<string, any>;

interface ArenaState {
  id: string;
  leftName: string;
  rightName: string;
  leftHp: number;
  rightHp: number;
  leftOdds: number;
  rightOdds: number;
  rounds: BattleRound[];
  status: "ready" | "fighting" | "finished";
  winner?: "left" | "right" | "draw";
  bet?: { side: "left" | "right"; amount: number; settled?: boolean };
  battleId?: string;
}

const TIERS: Array<{ tier: NonNullable<BattleMove["tier"]>; dmg: number }> = [
  { tier: "critical_success", dmg: 26 },
  { tier: "success", dmg: 17 },
  { tier: "partial", dmg: 11 },
  { tier: "fail", dmg: 0 },
  { tier: "critical_fail", dmg: 22 },
];

function computeOdds(sheets: Record<string, Rec>, left: string, right: string) {
  const rankVal = (n: string) => {
    const r = String(sheets[n]?.arenaRank || "");
    if (r === "A") return 5;
    if (r === "B") return 4;
    if (r === "C") return 3;
    if (r === "D") return 2;
    return 1.5;
  };
  const lv = rankVal(left), rv = rankVal(right);
  const sum = lv + rv;
  const lo = Math.max(1.3, Math.min(3.6, Number((sum / lv * 0.92).toFixed(1))));
  const ro = Math.max(1.3, Math.min(3.6, Number((sum / rv * 0.92).toFixed(1))));
  return { leftOdds: lo, rightOdds: ro };
}

function defaultPair(sheets: Record<string, Rec>, me: string): [string, string] {
  const pool = Object.entries(sheets)
    .filter(([n, s]) => n !== me && !s?.relationState?.dead && !s?.relationState?.imprisoned)
    .sort((a, b) => (b[1]?.arenaRank ? 1 : 0) - (a[1]?.arenaRank ? 1 : 0))
    .map(([n]) => n);
  return [pool[0] || "厉行云", pool[1] || "铁疤"];
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sessionId = String(url.searchParams.get("sessionId") || "").trim();
    if (!sessionId) return NextResponse.json({ ok: false, error: "缺少 sessionId" }, { status: 400 });
    const session = await prisma.gameSession.findUnique({
      where: { id: sessionId },
      select: { id: true, sagaId: true, extensions: true, saga: { select: { id: true, playAsName: true, characterSheets: true } } },
    });
    if (!session?.saga) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });
    const sagaId = session.sagaId || session.saga.id;
    const me = String(session.saga.playAsName || "主角").trim();
    const sheets = (session.saga.characterSheets && typeof session.saga.characterSheets === "object" ? session.saga.characterSheets : {}) as Record<string, Rec>;
    const ext = parseExtensions(session.extensions) as Rec;
    const econ = normalizeEconomy(ext.economy, "");
    const partyMembers = normalizePartyMembers(ext.partyMembers);
    const partyBuffs = normalizePartyBuffs(ext.partyBuffs);
    const eligible = eligibleArenaTeam(me, sheets, partyMembers);
    const fighters = [
      { name: me, isSelf: true, tag: "本人" as const, title: String(sheets[me]?.title || ""), avatarUrl: `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(me)}` },
      ...eligible.map((e) => ({
        name: e.name,
        isSelf: false,
        tag: e.tag,
        title: String(sheets[e.name]?.title || ""),
        avatarUrl: `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(e.name)}`,
      })),
    ];
    let arena = ext.arena as ArenaState | undefined;
    if (!arena || !arena.leftName || !arena.rightName) {
      const [l, r] = defaultPair(sheets, me);
      const odds = computeOdds(sheets, l, r);
      arena = { id: `ar_${Date.now().toString(36)}`, leftName: l, rightName: r, leftHp: 100, rightHp: 100, ...odds, rounds: [], status: "ready" };
    }
    return NextResponse.json({ ok: true, sagaId, me, wallet: econ.wallet, arena, fighters, partyBuffs });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "读取竞技场失败" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Rec;
    const sessionId = String(body.sessionId || "").trim();
    const op = String(body.op || "").trim();
    if (!sessionId || !op) return NextResponse.json({ ok: false, error: "缺少参数" }, { status: 400 });

    const meta = await prisma.gameSession.findUnique({ where: { id: sessionId }, select: { sagaId: true } });
    if (!meta?.sagaId) return NextResponse.json({ ok: false, error: "找不到会话" }, { status: 404 });
    const sagaId = String(meta.sagaId);

    const out = await stateWriter.updateSession<Rec>(sessionId, async ({ ext: rawExt, round }) => {
      const ext = rawExt as Rec;
      const saga = await prisma.gameSaga.findUnique({ where: { id: sagaId }, select: { playAsName: true, characterSheets: true } });
      const me = String(saga?.playAsName || "主角").trim();
      const sheets = (saga?.characterSheets && typeof saga.characterSheets === "object" ? saga.characterSheets : {}) as Record<string, Rec>;
      const econ = normalizeEconomy(ext.economy, "");
      let arena = (ext.arena as ArenaState | undefined);
      if (!arena || !arena.leftName || !arena.rightName) {
        const [l, r] = defaultPair(sheets, me);
        const odds = computeOdds(sheets, l, r);
        arena = { id: `ar_${Date.now().toString(36)}`, leftName: l, rightName: r, leftHp: 100, rightHp: 100, ...odds, rounds: [], status: "ready" };
      }

      if (op === "setup" || op === "reset") {
        const l = String(body.leftName || "").trim() || defaultPair(sheets, me)[0];
        const r = String(body.rightName || "").trim() || defaultPair(sheets, me)[1];
        if (l === r) return { result: { ok: false, error: "需两名不同选手登台" } };
        const partyMembers = normalizePartyMembers(ext.partyMembers);
        const allowed = new Set([me, ...eligibleArenaTeam(me, sheets, partyMembers).map((x) => x.name)]);
        if (body.leftName && !allowed.has(l)) {
          return { result: { ok: false, error: "只能派同行队友或名下在押者上台" } };
        }
        const curBuffs = normalizePartyBuffs(ext.partyBuffs);
        const cb = body.leftName && allowed.has(l) ? consumeCombatBuffs(curBuffs) : { hpBonus: 0, dmgBonus: 0, remaining: curBuffs };
        const odds = computeOdds(sheets, l, r);
        const next: ArenaState = { id: `ar_${Date.now().toString(36)}`, leftName: l, rightName: r, leftHp: 100 + cb.hpBonus, rightHp: 100, ...odds, rounds: [], status: "ready" };
        return { patch: { arena: next, partyBuffs: cb.remaining }, result: { ok: true, arena: next, wallet: econ.wallet, partyBuffs: cb.remaining } };
      }

      if (op === "bet") {
        if (arena.status !== "ready") return { result: { ok: false, error: "交锋已起，本场封盘" } };
        if (arena.bet) return { result: { ok: false, error: "本场已落注" } };
        const side: "left" | "right" = body.side === "right" ? "right" : "left";
        const amount = Math.max(10, Math.min(econ.wallet.amount, Math.round(Number(body.amount) || 50)));
        if (econ.wallet.amount < amount || amount <= 0) return { result: { ok: false, error: `${econ.wallet.currency}不足` } };
        const nextEcon = { ...econ, wallet: applyMoneyChanges(econ.wallet, [{ who: "主角", delta: -amount, reason: `擂台押注${side === "left" ? arena.leftName : arena.rightName}` }]).next };
        const next: ArenaState = { ...arena, bet: { side, amount } };
        return { patch: { arena: next, economy: nextEcon }, result: { ok: true, arena: next, wallet: nextEcon.wallet } };
      }

      if (op === "round") {
        if (arena.status === "finished") return { result: { ok: true, arena, wallet: econ.wallet } };
        const shout = String(body.shout || "").trim().slice(0, 80);
        const idx = arena.rounds.length + 1;
        const attackerSide: "left" | "right" = idx % 2 === 1 ? "left" : "right";
        const attacker = attackerSide === "left" ? arena.leftName : arena.rightName;
        const defender = attackerSide === "left" ? arena.rightName : arena.leftName;
        const picked = TIERS[Math.floor(Math.random() * TIERS.length)];
        const isCounter = picked.tier === "critical_fail";
        const targetSide = isCounter ? attackerSide : (attackerSide === "left" ? "right" : "left");

        let moveText = "";
        try {
          moveText = await completeText(
            "你为地下擂台战录写 1 句凌厉动作描写（不超过 45 字，无括号说明）。",
            `${attacker} 对阵 ${defender}，判定档位：${picked.tier}${shout ? `；场边传来喊声：${shout}` : ""}。`,
            { temperature: 0.9, maxTokens: 90 },
          );
          moveText = String(moveText || "").replace(/\s+/g, " ").trim().slice(0, 70);
        } catch {
          moveText = "";
        }
        if (!moveText) {
          moveText = picked.tier === "fail"
            ? `${attacker}一招落空，${defender}贴着铁栅侧身避开。`
            : isCounter
              ? `${attacker}脚步微晃露出破绽，反被${defender}趁隙震退。`
              : `${attacker}稳踏青石抢攻，劲力迫得${defender}气血翻涌。`;
        }

        const move: BattleMove = {
          actor: attacker,
          side: attackerSide,
          move: picked.tier === "critical_success" ? "重击" : picked.tier === "fail" ? "落空" : isCounter ? "失手" : "交锋",
          text: moveText,
          damage: picked.dmg,
          tier: picked.tier,
        };
        const bRound: BattleRound = {
          index: idx,
          moves: [move],
          narration: moveText,
          ...(shout ? { events: [`场边喊声：${shout}`] } : {}),
        };

        const leftHp = Math.max(0, arena.leftHp - (targetSide === "left" ? picked.dmg : 0));
        const rightHp = Math.max(0, arena.rightHp - (targetSide === "right" ? picked.dmg : 0));
        const finished = leftHp <= 0 || rightHp <= 0 || idx >= 12;
        const winner: "left" | "right" | "draw" | undefined = finished
          ? (leftHp === rightHp ? "draw" : leftHp > rightHp ? "left" : "right")
          : undefined;

        let nextEcon = econ;
        let nextEvents = ext.npcEvents;
        const nextBet = arena.bet ? { ...arena.bet } : undefined;
        let battleId = arena.battleId || `arena_${arena.id}`;

        // 战录升级（v3.92）：擂台是战录的一种场面；曝光由「选手名望 + 这一场的分量」决定
        // （无名初场只有在场者知道；名动一方/打出门道 → 流言；天崩地裂/天下闻名 → 人人皆知）。
        const rawRec: BattleRecord = {
          id: battleId,
          sagaId,
          title: `地下擂台 · ${arena.leftName} 对 ${arena.rightName}`,
          mode: "battle",
          venue: "arena",
          left: [arena.leftName],
          right: [arena.rightName],
          hp: { [arena.leftName]: leftHp, [arena.rightName]: rightHp },
          maxHp: { [arena.leftName]: 100, [arena.rightName]: 100 },
          rounds: [...arena.rounds, bRound],
          status: finished ? "finished" : "active",
          outcome: winner,
          result: finished ? (winner === "draw" ? "平手收场" : `${winner === "left" ? arena.leftName : arena.rightName}胜出`) : undefined,
          triggerRound: round,
          sessionId,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        const repBook = normalizeReputeBook((ext as Record<string, any>).repute);
        const fames = [me, arena.leftName, arena.rightName].map((n) => Number(reputeOf(repBook, n).fame) || 0);
        const arenaWitnesses = Array.from(new Set([me, arena.leftName, arena.rightName, "铁疤"].filter(Boolean)));
        const battleRec = stampBattleExposure(rawRec, { fames, witnesses: arenaWitnesses });
        battleRec.stakes = {
          odds: { left: arena.leftOdds, right: arena.rightOdds },
          ...(arena.bet ? { bet: { side: arena.bet.side, amount: arena.bet.amount, settled: Boolean(nextBet?.settled), ...(nextBet?.settled ? { won: nextBet.side === winner } : {}) } } : {}),
          watchers: arenaWitnesses,
        };
        try { await saveBattle(sagaId, battleRec); } catch { /* 忽略战录落盘失败 */ }

        if (finished) {
          const winName = winner === "left" ? arena.leftName : winner === "right" ? arena.rightName : "";
          const loseName = winner === "left" ? arena.rightName : winner === "right" ? arena.leftName : "";
          if (nextBet && !nextBet.settled) {
            nextBet.settled = true;
            if (nextBet.side === winner) {
              const mult = winner === "left" ? arena.leftOdds : arena.rightOdds;
              const payout = Math.round(nextBet.amount * mult);
              nextEcon = { ...econ, wallet: applyMoneyChanges(econ.wallet, [{ who: "主角", delta: payout, reason: `擂台彩头·${winName}胜` }]).next };
            }
          }
          // 败者重伤（若为致命大成功终局且非本人，有小概率阵亡）
          if (loseName && loseName !== me) {
            const fatal = picked.tier === "critical_success" && Math.random() < 0.25;
            await stateWriter.updateSheets(sagaId, ({ sheets: latest }) => {
              const cur = (latest as Record<string, Rec>)[loseName];
              if (!cur) return { result: false };
              const rs = seedRelationState({ existing: cur.relationState });
              const nextRs = fatal
                ? { ...rs, dead: true, deadAt: new Date().toISOString(), history: [...(rs.history || []), { at: new Date().toISOString(), kind: "arena_dead", text: `在地下擂台不敌${winName}，力竭阵亡。`, deltas: {} }].slice(-8) }
                : { ...rs, history: [...(rs.history || []), { at: new Date().toISOString(), kind: "arena_hurt", text: `在地下擂台负于${winName}，身受重伤。`, deltas: {} }].slice(-8) };
              return { sheets: { ...(latest as Record<string, Rec>), [loseName]: { ...cur, relationState: nextRs, updatedAt: new Date().toISOString() } }, result: true };
            }).catch(() => {});
          }
          const summary = distillCapsuleLine({ venue: "arena", actor: winName || arena.leftName, target: loseName || arena.rightName, action: "擂台对决落幕", outcome: battleRec.result });
          const kn = battleRec.knownBy?.length ? battleRec.knownBy : arenaWitnesses;
          const isPublic = battleRec.exposure === "public";
          saveCapsule({ sagaId, sessionId, venue: "arena", round, actor: winName || arena.leftName, target: loseName || arena.rightName, action: "擂台战", detail: summary, summary, visibility: isPublic ? "public" : "witnessed", knownBy: isPublic ? [BATTLE_PUBLIC, me].filter(Boolean) : kn }, { tiers: memoryTiersOf(sheets, me) });
          nextEvents = appendEvent(ext.npcEvents, { line: summary, kind: isPublic || battleRec.exposure === "rumor" ? "rumor" : "fight", who: [arena.leftName, arena.rightName], knownBy: kn, round, weight: "notable" });
        }

        const next: ArenaState = {
          ...arena,
          leftHp,
          rightHp,
          rounds: [...arena.rounds, bRound],
          status: finished ? "finished" : "fighting",
          winner,
          bet: nextBet,
          battleId,
        };
        return { patch: { arena: next, economy: nextEcon, npcEvents: nextEvents }, result: { ok: true, arena: next, wallet: nextEcon.wallet } };
      }

      return { result: { ok: false, error: `未知操作：${op}` } };
    });

    const result = out.result || { ok: false, error: "操作未成" };
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "竞技场操作失败" }, { status: 500 });
  }
}
