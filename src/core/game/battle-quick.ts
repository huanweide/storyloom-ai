import { cardRealm,parseRealm } from "./combat";
import { battleStats } from "./study-loadout";

export function quickStrength(b:BattleRecord,sheets:Record<string,any>) {
  const names=[...b.left,...b.right];
  const scores=names.map(n=>parseRealm(cardRealm(sheets[n])));
  const known=scores.every(r=>r.rank!=null);
  const floor=Math.min(...scores.map(r=>r.rank??0));
  return Object.fromEntries(names.map((n,i)=>{
    const r=scores[i], v=battleStats(sheets[n]||{});
    const base=Math.min(1.6,1+(v.hp-100)/600+(v.atkBonus+v.guard)/120);
    const factor=known?Math.pow(5,(r.rank??0)-floor)*(1+Math.min(10,r.level-1)*.02):1;
    return [n,base*factor];
  }));
}
/**
 * 战录 · 纯后端瞬时判定（v3.111.0）
 *
 * 斯瑞：「目前战录不结束没法推进，设计成玩家不在纯后端判定胜负，一瞬间结束」
 *
 * 背景：正文里自动接起的战斗一旦写成 active，正文推演会被「战录未收束」闸门拦住；
 * 玩家不在场的那一场（正文里旁人对旁人动起手）没人点招、没人停手，就会永远卡着。
 *
 * 这里提供一个零 LLM、零网络、毫秒返回的判定器：
 *   · 只处理 status === "active" 的战录；已结束的原样返回。
 *   · 按双方人数 / 当前气血折算战力，各乘一次随机扰动，差距一成以内算平手。
 *   · 追加一条回合（narration 写清怎么打完的），败方气血归零，写 outcome / result / finished。
 * 纯函数：不改入参，返回新战录与这一回合；rng 可注入便于单测。
 */

import type { BattleRecord, BattleRound, BattleSide } from "./battle-types";

export interface QuickResolveOpts {
  /** 每个参战者的战力系数（缺省 1）；人数、当前气血都会再折算 */
  strength?: Record<string, number>;
  /** 可注入随机源（返回 0..1），测试用 */
  rng?: () => number;
  now?: number;
}

export interface QuickResolveResult {
  battle: BattleRecord;
  round: BattleRound | null;
  outcome: "left" | "right" | "draw";
}

function sidePower(battle: BattleRecord, side: BattleSide, strength?: Record<string, number>): number {
  const names = side === "left" ? battle.left : battle.right;
  let sum = 0;
  for (const n of names) {
    const max = Math.max(1, Number(battle.maxHp?.[n]) || 100);
    const curRaw = Number(battle.hp?.[n]);
    const cur = Math.max(0, Number.isFinite(curRaw) ? curRaw : max);
    // 气血越足越能打：五成底 + 五成气血占比
    sum += Math.max(0.05, Number(strength?.[n]) || 1) * (0.5 + 0.5 * Math.min(1, cur / max));
  }
  return Math.max(0.05, sum);
}

export function quickResolveBattle(battle: BattleRecord, opts: QuickResolveOpts = {}): QuickResolveResult {
  if (battle.status !== "active") {
    return { battle, round: null, outcome: battle.outcome || "draw" };
  }
  const rng = opts.rng || Math.random;
  const now = opts.now ?? Date.now();
  const leftP = sidePower(battle, "left", opts.strength) * (0.55 + rng());
  const rightP = sidePower(battle, "right", opts.strength) * (0.55 + rng());
  const outcome: "left" | "right" | "draw" =
    Math.abs(leftP - rightP) <= Math.max(leftP, rightP) * 0.1
      ? "draw"
      : leftP > rightP
        ? "left"
        : "right";

  const L = battle.left.join("、");
  const R = battle.right.join("、");
  const winner = outcome === "left" ? L : outcome === "right" ? R : "";
  const loser = outcome === "left" ? R : outcome === "right" ? L : "";
  const spar = battle.mode === "spar";

  let narration = "";
  if (outcome === "draw") {
    narration = spar
      ? `两人你来我往拆了数十招，谁也没占得便宜，各退半步，相视一笑。`
      : `双方斗在一处，旗鼓相当，各自带伤退回，未分胜负。`;
  } else if (spar) {
    narration = `数招过后，${winner}已占上风；${loser}见得差距，收势拱手认负。`;
  } else {
    narration = `${winner}与${loser}交手不过数合，${loser}便被击退，再战不能，低头认输。`;
  }

  const round: BattleRound = {
    index: battle.rounds.length + 1,
    moves: [],
    narration,
    events: ["后端判定 · 玩家不在场"],
    atMs: now,
  };

  const hp: Record<string, number> = { ...battle.hp };
  if (outcome !== "draw") {
    for (const n of outcome === "left" ? battle.right : battle.left) hp[n] = 0;
  }

  const next: BattleRecord = {
    ...battle,
    hp,
    rounds: [...battle.rounds, round],
    status: "finished",
    outcome,
    result:
      outcome === "draw"
        ? "双方旗鼓相当，言和收场"
        : `${winner}胜出（后端判定）`,
    updatedAt: now,
  };
  return { battle: next, round, outcome };
}
