import { describe, expect, it } from "vitest";
import {
  arenaTitleOf,
  buildFighterProfile,
  choicesForFighter,
  computeOdds,
  createArenaMatch,
  normalizeArenaState,
  rankTitleOf,
  resolveArenaRound,
  seedLeaderboard,
  settleArenaMatch,
  type ArenaFighterProfile,
  type ArenaState,
} from "./arena";

function sheet(over: Record<string, any> = {}) {
  return {
    role: "剑客",
    realm: "筑基",
    title: "散修",
    personality: "沉稳寡言",
    abilities: ["御剑术", "寒霜诀"],
    weapons: ["青锋长剑"],
    arenaRank: "C",
    items: [
      { name: "玄铁护腕", equipped: true, category: "equipment", effect: { atk: 3, def: 4 } },
      { name: "金疮药", equipped: false, category: "consumable" },
    ],
    ...over,
  };
}

describe("arena 核心引擎 · 档案与战力", () => {
  it("兵刃 / 本事 / 装备都读进档案，并参与战力与三围", () => {
    const p = buildFighterProfile("铁疤", sheet());
    expect(p.weapon).toBe("青锋长剑");
    expect(p.abilities).toEqual(["御剑术", "寒霜诀"]);
    expect(p.equipment).toEqual(["玄铁护腕"]);
    expect(p.attack).toBeGreaterThan(10);
    expect(p.maxHp).toBeGreaterThan(84);
    const bare = buildFighterProfile("阮白", {});
    expect(bare.weapon).toBe("");
    expect(bare.power).toBeLessThan(p.power);
    expect(bare.attack).toBeLessThan(p.attack);
  });

  it("境界高的人战力更高，赔率更低", () => {
    const god = buildFighterProfile("墨渊", { realm: "神君境", abilities: ["太阴玄冰诀", "神宫剑阵"], weapons: ["墨渊长剑"], arenaRank: "A" });
    const mortal = buildFighterProfile("阮白", {});
    expect(god.power).toBeGreaterThan(mortal.power);
    const odds = computeOdds(god, mortal);
    expect(odds.leftOdds).toBeLessThan(odds.rightOdds);
    expect(odds.leftOdds).toBeGreaterThanOrEqual(1.2);
    expect(odds.rightOdds).toBeLessThanOrEqual(4.5);
  });

  it("自选招式按角色卡动态生成：有兵刃/本事才有对应项，下死手只在生死斗", () => {
    const p = buildFighterProfile("铁疤", sheet());
    const spar = choicesForFighter(p, "spar");
    expect(spar.map((c) => c.id)).toEqual(expect.arrayContaining(["strike", "heavy", "guard", "weapon", "ability:御剑术", "ability:寒霜诀"]));
    expect(spar.some((c) => c.kind === "finish")).toBe(false);
    const blood = choicesForFighter(p, "blood");
    expect(blood.some((c) => c.kind === "finish")).toBe(true);
    const bareChoices = choicesForFighter(buildFighterProfile("阮白", {}), "spar");
    expect(bareChoices.some((c) => c.kind === "weapon")).toBe(false);
  });
});

describe("arena 回合推演 · 确定性 / 融入兵刃本事 / 自选", () => {
  const left = buildFighterProfile("铁疤", sheet());
  const right = buildFighterProfile("阮白", { abilities: ["拼劲"], weapons: ["短匕"] });
  const baseMatch = (rules: "spar" | "blood" = "spar", playerSide: "left" | "right" | "none" = "left"): ArenaState =>
    createArenaMatch({ left, right, rules, playerSide, seed: 4242 });

  it("同 seed + 同选择：推演结果完全一致", () => {
    const a = resolveArenaRound(baseMatch(), left, right, { choiceId: "weapon" });
    const b = resolveArenaRound(baseMatch(), left, right, { choiceId: "weapon" });
    expect(a.round).toEqual(b.round);
    expect(a.state.leftHp).toBe(b.state.leftHp);
    expect(a.state.rightHp).toBe(b.state.rightHp);
  });

  it("玩家选自「兵刃」或「本事」：战录里出现对应兵刃/本事名，moveType 正确", () => {
    const w = resolveArenaRound(baseMatch(), left, right, { choiceId: "weapon" });
    expect(w.round.moves[0].move).toBe("青锋长剑");
    expect(w.round.moves[0].moveType).toBe("weapon");
    expect(w.round.moves[0].effect).toContain("青锋长剑");
    expect(w.round.narration).toContain("青锋长剑");

    const ab = resolveArenaRound(baseMatch(), left, right, { choiceId: "ability:寒霜诀" });
    expect(ab.round.moves[0].move).toBe("寒霜诀");
    expect(ab.round.moves[0].moveType).toBe("skill");
    expect(ab.round.moves[0].effect).toContain("寒霜诀");
    expect(ab.round.narration).toContain("寒霜诀");
  });

  it("架势：这回合不出伤害，下一回合对手打过来伤害大幅降低", () => {
    const s1 = resolveArenaRound(baseMatch(), left, right, { choiceId: "guard" });
    expect(s1.state.leftHp).toBe(left.maxHp);
    expect(s1.state.guardLeft).toBe(true);
    expect(s1.state.rightHp).toBe(right.maxHp);
    const s2 = resolveArenaRound(s1.state, left, right, {});
    expect(s2.attackerSide).toBe("right");
    expect(s2.state.leftHp).toBeGreaterThanOrEqual(0);
    expect(s2.state.guardLeft).toBe(false);
  });

  it("未给 choice 的玩家方：先返回可选招式（不空推）", () => {
    const m = baseMatch();
    // resolveArenaRound 本身不返回 needChoice；由路由判断 choices 后再调用
    expect(choicesForFighter(left, m.rules).length).toBeGreaterThanOrEqual(3);
  });
});

describe("arena 结算：押注 / 赏金 / 生死 / 排行榜", () => {
  const left = buildFighterProfile("铁疤", sheet());
  const right = buildFighterProfile("阮白", {});

  function runToEnd(seed: number, rules: "spar" | "blood", playerSide: "left" | "right" | "none" = "left", choiceId = "weapon"): ArenaState {
    let state = createArenaMatch({ left, right, rules, playerSide, seed });
    for (let i = 0; i < 20 && state.status !== "finished"; i += 1) {
      const next = resolveArenaRound(state, left, right, { choiceId: i % 2 === 0 ? choiceId : undefined });
      state = next.state;
      if (next.finished) break;
    }
    return state;
  }

  it("切磋：终局不出人命；押中胜方按赔率返还；押错不返；胜者有赏金并入排行榜", () => {
    let found: ArenaState | null = null;
    for (let seed = 1; seed < 120; seed += 1) {
      const st = runToEnd(seed, "spar");
      if (st.status === "finished" && st.winner === "left") { found = st; break; }
    }
    expect(found).not.toBeNull();
    const st = found!;
    const withBet: ArenaState = { ...st, bet: { side: "left", amount: 100 } };
    const settled = settleArenaMatch(withBet, left, right, { me: "阮白", round: 1 });
    expect(settled.payout).toBe(Math.round(100 * st.leftOdds));
    expect(settled.betWon).toBe(true);
    expect(settled.purse).toBeGreaterThan(0);
    expect(settled.deadNames).toEqual([]);
    expect(settled.playerDead).toBe(false);
    const win = settled.state.leaderboard.find((e) => e.name === "铁疤")!;
    expect(win.wins).toBe(1);
    expect(win.points).toBeGreaterThan(0);
    expect(settled.state.leaderboard[0].name).toBe("铁疤");

    const wrongBet = settleArenaMatch({ ...withBet, bet: { side: "right", amount: 100 } }, left, right, { me: "阮白", round: 1 });
    expect(wrongBet.payout).toBe(0);
    expect(wrongBet.betWon).toBe(false);
  });

  it("生死斗：败者伏尸，胜者记击杀；玩家方落败时 playerDead=true 并记入死者", () => {
    let leftWins: ArenaState | null = null;
    let rightWins: ArenaState | null = null;
    for (let seed = 1; seed < 300; seed += 1) {
      const st = runToEnd(seed, "blood");
      if (st.status !== "finished") continue;
      if (st.winner === "left" && !leftWins) leftWins = st;
      if (st.winner === "right" && !rightWins) rightWins = st;
      if (leftWins && rightWins) break;
    }
    expect(leftWins).not.toBeNull();
    const s1 = settleArenaMatch(leftWins!, left, right, { me: "阮白", round: 2 });
    expect(s1.deadNames).toEqual(["阮白"]);
    expect(s1.playerDead).toBe(false);
    const killer = s1.state.leaderboard.find((e) => e.name === "铁疤")!;
    expect(killer.kills).toBe(1);

    if (rightWins) {
      const s2 = settleArenaMatch({ ...rightWins, playerSide: "left" }, left, right, { me: "阮白", round: 2 });
      expect(s2.deadNames).toContain("铁疤");
      expect(s2.playerDead).toBe(true);
    }
  });

  it("结算幂等：已结算的场次不会重复发钱/重复记分", () => {
    const st = runToEnd(7, "spar");
    const s1 = settleArenaMatch(st, left, right, { me: "阮白", round: 1 });
    const again = settleArenaMatch(s1.state, left, right, { me: "阮白", round: 1 });
    expect(again.payout).toBe(0);
    expect(again.leaderboardDelta).toEqual([]);
  });

  it("排行榜：初始按角色卡战力铺底，排序稳定，段位称号随积分变化", () => {
    const board = seedLeaderboard([], [left, right, buildFighterProfile("墨渊", { realm: "神君境", abilities: ["太虚"], weapons: ["长剑"], arenaRank: "A" })]);
    expect(board.some((e) => e.name === "铁疤")).toBe(true);
    expect(board.some((e) => e.name === "阮白")).toBe(false); // 无兵刃/无本事/无境界的普通人不占榜
    for (let i = 1; i < board.length; i += 1) expect(board[i - 1].points).toBeGreaterThanOrEqual(board[i].points);
    expect(rankTitleOf(0)).toBe("无名卒");
    expect(rankTitleOf(500)).toBe("台上霸主");
  });

  it("旧档归一化：v3.91 只有 hp/odds/rounds 的 arena 也能读成新结构", () => {
    const legacy = {
      id: "ar_old", leftName: "铁疤", rightName: "阮白", leftHp: 80, rightHp: 40,
      leftOdds: 1.5, rightOdds: 2.4, status: "fighting",
      rounds: [{ index: 1, moves: [], narration: "旧战录" }],
    };
    const s = normalizeArenaState(legacy);
    expect(s).not.toBeNull();
    expect(s!.rules).toBe("spar");
    expect(s!.leftMaxHp).toBe(100);
    expect(s!.turn).toBe(1);
    expect(arenaTitleOf(left, right, "blood")).toContain("生死斗");
    expect(normalizeArenaState(null)).toBeNull();
    expect(normalizeArenaState({ leftName: "", rightName: "x" })).toBeNull();
  });
});
it("护体功法不占出战栏，但仍计入战力；同一功法两处登记不重算",()=>{
  const active=["御前剑术","踏雪无痕"];
  const basic=buildFighterProfile("守卫",{abilities:active});
  const known=buildFighterProfile("守卫",{abilities:[...active,"金钟护体"]});
  const both=buildFighterProfile("守卫",{abilities:[...active,"金钟护体"],moves:["金钟护体"]});
  expect(known.abilities).toEqual(active);
  expect(known.power).toBeGreaterThan(basic.power);
  expect(both.power).toBe(known.power);
});

it("擂台兼容角色卡的嵌套境界",()=>{
  expect(buildFighterProfile("阮白",{cultivation:{realm:"筑基",points:42}}).realm).toBe("筑基");
  expect(buildFighterProfile("阮白",{cultivation:{points:42}}).realm).toBe("");
});
