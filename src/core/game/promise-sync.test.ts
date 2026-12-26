/**
 * P2 · 统一约定账本与违约联动（v3.92.0）
 * 验收：任务弃单 → tradeContracts 变 broken + 因果账新增一条失信 + 仅雇主知情（不广播全城）。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  buildUnifiedPromises,
  markTaskContractBroken,
  promisesForKarma,
  recordTradeBreach,
} from "./promise-sync";
import type { TradeContract } from "./world-status";

const ME = "阿福";
const BOSS = "钱掌柜";
const SHOP = "刘掌柜";

function contract(over: Partial<TradeContract>): TradeContract {
  return {
    id: "tc_x",
    withNpc: SHOP,
    terms: "商定条件",
    owedBy: "player",
    status: "active",
    round: 4,
    createdAt: "2026-12-24T08:00:00.000Z",
    ...over,
  };
}

const taskContract = contract({
  id: "tc_task_t1",
  withNpc: BOSS,
  terms: "委托「送密信」：把密信送到北城，酬金三十文",
});
const shopContract = contract({ id: "tc_shop_9", withNpc: SHOP, terms: "预订三坛桂花酿，明日来取" });

const sheets = {
  [ME]: { name: ME },
  [BOSS]: { name: BOSS, role: "杂货铺掌柜", background: "在北城开了十年杂货铺" },
  路人甲: { name: "路人甲", role: "挑夫" },
  路人乙: { name: "路人乙", role: "更夫" },
  路人丙: { name: "路人丙", role: "茶客" },
};

describe("P2 统一约定视图 active / fulfilled / broken", () => {
  it("商铺/任务契约与对话约定镜像到同一个视图", () => {
    const unified = buildUnifiedPromises({
      playerName: ME,
      tradeContracts: [
        taskContract,
        shopContract,
        contract({ id: "tc_done", withNpc: SHOP, terms: "买过一包糖", status: "fulfilled", round: 2 }),
        contract({ id: "tc_bad", withNpc: BOSS, terms: "欠掌柜十文", status: "broken", round: 3 }),
      ],
      promises: [
        { id: "pr_1", by: ME, to: BOSS, what: "明日还伞", madeRound: 5, dueRound: 5, condition: {}, status: "kept", knownBy: [ME, BOSS] },
        { id: "pr_2", by: BOSS, to: ME, what: "替我留一坛酒", madeRound: 4, dueRound: 4, condition: {}, status: "open", knownBy: [BOSS, ME] },
        { id: "pr_3", by: ME, to: SHOP, what: "再不来就赖账", madeRound: 3, dueRound: 3, condition: {}, status: "broken", knownBy: [ME, SHOP] },
      ],
    });
    const byId = new Map(unified.map((p) => [p.id, p]));
    // 契约镜像：trd_<id 去掉 tc_>
    expect(byId.get("trd_task_t1")).toMatchObject({ source: "trade", status: "active", task: true, from: ME, to: BOSS, owedBy: "player" });
    expect(byId.get("trd_done")).toMatchObject({ source: "trade", status: "fulfilled" });
    expect(byId.get("trd_bad")).toMatchObject({ source: "trade", status: "broken" });
    // 对话承诺：open→active / kept→fulfilled / broken→broken
    expect(byId.get("pr_1")).toMatchObject({ source: "promise", status: "fulfilled", from: ME, to: BOSS });
    expect(byId.get("pr_2")).toMatchObject({ source: "promise", status: "active", owedBy: "npc" });
    expect(byId.get("pr_3")).toMatchObject({ source: "promise", status: "broken" });
    // 从新到旧的立约轮次
    expect(unified.map((p) => p.round)).toEqual([...unified.map((p) => p.round)].sort((a, b) => b - a));
  });

  it("因果账视图同时拿到契约镜像与对话约定，同 id 不重复记", () => {
    const forKarma = promisesForKarma({ playerName: ME, tradeContracts: [taskContract, shopContract], promises: [] });
    expect(forKarma.find((p) => p.id === "trd_task_t1")).toMatchObject({ by: ME, to: BOSS, status: "open" });
    expect(forKarma.find((p) => p.id === "trd_shop_9")).toMatchObject({ by: ME, to: SHOP, status: "open" });
    expect(forKarma.filter((p) => p.id === "trd_shop_9")).toHaveLength(1);
  });
});

describe("P2 违约联动：只认明确信号，不替玩家自动判违约", () => {
  it("active 契约单独传给 recordTradeBreach 不会入账（不自动判违约）", () => {
    const res = recordTradeBreach({
      consequences: undefined,
      tradeContracts: [taskContract, shopContract],
      promises: [],
      actor: ME,
      round: 9,
      sheets,
    });
    expect(res.addedCount).toBe(0);
    expect(res.tradeContracts.every((c) => c.status === "active")).toBe(true);
    expect(res.consequences.transgression.incidents).toHaveLength(0);
  });

  it("任务弃单：只有那一份任务契约变 broken，别的契约不动", () => {
    const { tradeContracts, contractId } = markTaskContractBroken([taskContract, shopContract], "t1", "送密信");
    expect(contractId).toBe("tc_task_t1");
    expect(tradeContracts.find((c) => c.id === "tc_task_t1")?.status).toBe("broken");
    expect(tradeContracts.find((c) => c.id === "tc_shop_9")?.status).toBe("active");
  });

  it("任务弃单 → broken + 因果账新增一条失信 + 仅雇主知情（路人不知）", () => {
    const { tradeContracts } = markTaskContractBroken([taskContract, shopContract], "t1", "送密信");
    const res = recordTradeBreach({
      consequences: undefined,
      tradeContracts,
      promises: [],
      actor: ME,
      round: 9,
      sheets,
    });

    // ① 契约变成 broken；另一份商铺契约仍 active
    expect(res.tradeContracts.find((c) => c.id === "tc_task_t1")?.status).toBe("broken");
    expect(res.tradeContracts.find((c) => c.id === "tc_shop_9")?.status).toBe("active");
    expect(res.contractIds).toEqual(["tc_task_t1"]);

    // ② 因果账（越界账）新增一条失信/违约
    const incidents = res.consequences.transgression.incidents;
    expect(incidents).toHaveLength(1);
    expect(incidents[0]).toMatchObject({
      id: "contract:trd_task_t1",
      kind: "contract",
      severity: 2,
      actor: ME,
      target: BOSS,
    });
    expect(incidents[0].label).toContain("应下");
    // 失信镜像并进 promises，后续章节继承/因果账看得到
    expect(res.promises.find((p) => p.id === "trd_task_t1")).toMatchObject({ status: "broken", by: ME, to: BOSS });

    // ③ 即时认知只有雇主；同城的路人甲/乙/丙没有被写入
    expect(res.newlyKnown.length).toBeGreaterThan(0);
    expect(Array.from(new Set(res.newlyKnown.map((k) => k.recipient)))).toEqual([BOSS]);
    for (const other of ["路人甲", "路人乙", "路人丙", SHOP]) {
      expect(res.newlyKnown.some((k) => k.recipient === other)).toBe(false);
    }
    const seededBelief = res.consequences.beliefs as any;
    const holderText = JSON.stringify(seededBelief);
    expect(holderText).toContain(BOSS);
    for (const other of ["路人甲", "路人乙", "路人丙"]) expect(holderText).not.toContain(other);
  });

  it("幂等：同一份 broken 契约再结算一次，不多记第二条失信", () => {
    const { tradeContracts } = markTaskContractBroken([taskContract], "t1", "送密信");
    const first = recordTradeBreach({ consequences: undefined, tradeContracts, promises: [], actor: ME, round: 9, sheets });
    const second = recordTradeBreach({
      consequences: first.consequences,
      tradeContracts: first.tradeContracts,
      promises: first.promises,
      actor: ME,
      round: 10,
      sheets,
    });
    expect(second.addedCount).toBe(0);
    expect(second.added).toBe(false);
    expect(second.newlyKnown).toHaveLength(0);
    expect(second.consequences.transgression.incidents).toHaveLength(1);
    expect(second.consequences.transgression.incidents[0].id).toBe("contract:trd_task_t1");
  });

  it("接线：tasks 路由弃单确实走 markTaskContractBroken + recordTradeBreach 并一起落盘", () => {
    const src = readFileSync(join(__dirname, "..", "..", "app", "api", "game", "world", "tasks", "route.ts"), "utf8");
    expect(src).toContain("markTaskContractBroken(ext.tradeContracts, t.id, t.title)");
    expect(src).toContain("recordTradeBreach({");
    expect(src).toContain("tradeContracts: breach.tradeContracts");
    expect(src).toContain("consequences: breach.consequences");
    expect(src).toContain("promises: breach.promises");
    expect(src).toContain("knownBy: breach.newlyKnown.map((k) => k.recipient)");
  });

  it("接线：回合结算把已 broken 的契约并入统一账本；karma 返回统一 promises", () => {
    const engine = readFileSync(join(__dirname, "game-engine.ts"), "utf8");
    expect(engine).toContain("recordTradeBreach({");
    expect(engine).toContain("promisesAfter = tradeBreach.promises");
    const karma = readFileSync(join(__dirname, "..", "..", "app", "api", "game", "world", "karma", "route.ts"), "utf8");
    expect(karma).toContain("promisesForKarma(");
    expect(karma).toContain("buildUnifiedPromises(");
  });
});
