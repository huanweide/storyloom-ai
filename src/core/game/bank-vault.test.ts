import { describe, expect, it } from "vitest";
import {
  BANK_BASE_VAULT,
  BANK_MIN_TERM,
  BANK_MAX_TERMS,
  bankLine,
  clampAmount,
  closeTerm,
  demandDailyWhole,
  depositDemand,
  earlyInterest,
  emptyBankVault,
  normalizeBankVault,
  openTerm,
  settleBank,
  termInterest,
  vaultCash,
  withdrawDemand,
} from "./bank-vault";

const fresh = (day = 1) => emptyBankVault(day);

describe("钱庄柜房 · 存取与利息（纯函数）", () => {
  it("活期存、取、余额不足拦截", () => {
    let v = fresh(1);
    v = depositDemand(v, 100);
    expect(v.demand).toBe(100);
    v = withdrawDemand(v, 40);
    expect(v.demand).toBe(60);
    expect(() => withdrawDemand(v, 61)).toThrow(/活期不足/);
    expect(() => depositDemand(v, 0)).toThrow();
    expect(() => withdrawDemand(v, 0)).toThrow();
  });

  it("日息 0.5%，不足 1 灵石零头按厘结转（幂等）", () => {
    let v = fresh(1);
    v = depositDemand(v, 100);
    // 100 灵石一天 0.5 → 不进整数，全进厘
    let r = settleBank(v, 2);
    expect(r.vault.demand).toBe(100);
    expect(r.vault.crumbs).toBe(500);
    // 再过一天 500 + 500 = 1000 厘 → 1 灵石
    r = settleBank(r.vault, 3);
    expect(r.vault.demand).toBe(101);
    expect(r.vault.crumbs).toBe(0);
    expect(r.vault.earned).toBe(1);
    // 幂等：同一天再结不动
    const again = settleBank(r.vault, 3);
    expect(again.vault.demand).toBe(101);
    expect(again.vault.earned).toBe(1);
    // 多日一次补算与逐日一致
    const jump = settleBank(depositDemand(fresh(1), 100), 3);
    expect(jump.vault.demand).toBe(101);
    expect(jump.vault.crumbs).toBe(0);
  });

  it("定期 3 日到期 2%，到期日当天本息转入活期", () => {
    let v = fresh(1);
    const opened = openTerm(v, 100, 3, 1);
    expect(opened.term.dueDay).toBe(4);
    v = opened.vault;
    v = depositDemand(v, 10); // 留点活期给利息验证用
    const before = settleBank(v, 3);
    expect(before.matured).toEqual([]);
    expect(before.vault.terms).toHaveLength(1);
    const after = settleBank(before.vault, 4);
    expect(after.matured).toHaveLength(1);
    expect(after.vault.terms).toHaveLength(0);
    // 100 本金 + 2 利息入活期
    expect(after.vault.demand).toBeGreaterThanOrEqual(100 + 2 + 10);
    expect(after.vault.earned).toBeGreaterThanOrEqual(2);
  });

  it("定期 7 日到期 5%；提前支取只按活期日息补", () => {
    expect(termInterest(200, 3)).toBe(4);
    expect(termInterest(200, 7)).toBe(10);
    const opened = openTerm(fresh(1), 200, 7, 1);
    const early = closeTerm(opened.vault, opened.term.id, 3); // 已存 2 日
    expect(early.matured).toBe(false);
    expect(early.interest).toBe(earlyInterest(200, 2));
    expect(early.interest).toBe(2);
    expect(early.payout).toBe(202);
    expect(early.vault.demand).toBe(202);
    expect(early.vault.terms).toHaveLength(0);
    expect(() => closeTerm(early.vault, opened.term.id, 3)).toThrow(/没有这张存单/);
  });

  it("定期起存 10 与同时在存上限 6 笔", () => {
    expect(() => openTerm(fresh(1), BANK_MIN_TERM - 1, 3, 1)).toThrow();
    let v = fresh(1);
    for (let i = 0; i < BANK_MAX_TERMS; i++) v = openTerm(v, 20, 3, 1).vault;
    expect(() => openTerm(v, 20, 3, 1)).toThrow(/在存定期/);
    // 同一天连开不撞号
    const ids = v.terms.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("金库现银 = 底银 + 活期 + 在存定期", () => {
    let v = fresh(1);
    expect(vaultCash(v)).toBe(BANK_BASE_VAULT);
    v = depositDemand(v, 350);
    v = openTerm(v, 100, 3, 1).vault;
    expect(vaultCash(v)).toBe(BANK_BASE_VAULT + 350 + 100);
  });

  it("读档归一：坏数据当空账、夹紧、旧档缺 lastDay 用当日", () => {
    expect(normalizeBankVault(null, 5)).toEqual({
      demand: 0,
      terms: [],
      crumbs: 0,
      earned: 0,
      lastDay: 5,
    });
    const dirty = normalizeBankVault(
      {
        demand: -3,
        crumbs: 9999,
        earned: "x",
        terms: [
          { id: "a", amount: 50, days: 3, openDay: 2, dueDay: 5 },
          { amount: 0, days: 3, openDay: 1 },
          { amount: 30, days: 99, openDay: 1 },
        ],
      },
      1,
    );
    expect(dirty.demand).toBe(0);
    expect(dirty.crumbs).toBe(999);
    expect(dirty.earned).toBe(0);
    expect(dirty.terms).toHaveLength(1);
    expect(dirty.terms[0].dueDay).toBe(5);
    expect(dirty.lastDay).toBe(1);
  });

  it("金额清洗与每日息预览", () => {
    expect(clampAmount("-5", 100)).toBe(0);
    expect(clampAmount("12.9", 100)).toBe(12);
    expect(clampAmount(1000, 350)).toBe(350);
    expect(clampAmount(Number.NaN, 350)).toBe(0);
    const v = depositDemand(fresh(1), 1000);
    expect(demandDailyWhole(v)).toBe(5);
    expect(bankLine(v, 1)).toContain("活期 1000");
    expect(bankLine(v, 1)).toContain("金库约");
  });
});
