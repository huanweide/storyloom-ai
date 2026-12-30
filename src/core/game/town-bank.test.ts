import { describe, expect, it } from "vitest";
import { parseExtensions, mergeExtensions } from "./session-extensions";
import { townDestination, visitAction, visitPrompt, visitView } from "./town-visit";

const me = "我";
const sheets: Record<string, any> = { 我: {} };

function fixture(over: Record<string, any> = {}) {
  let ext: any = {
    clock: { day: 1, period: 1 },
    economy: { wallet: { currency: "灵石", amount: 350 } },
    townVisit: { venue: "inn", room: "coffer" },
    ...over,
  };
  const view = () => visitView(ext, me, sheets);
  const act = (op: string, fields: Record<string, any> = {}, roll = 0.9) => {
    const { patch, msg } = visitAction(ext, me, sheets, { op, ...fields }, 1, roll);
    ext = parseExtensions(mergeExtensions(ext, patch));
    return msg;
  };
  return {
    view,
    act,
    get ext() {
      return ext;
    },
    get wallet() {
      return ext.economy.wallet.amount;
    },
    setDay(d: number, p = 1) {
      ext = { ...ext, clock: { day: d, period: p, clockVersion: 2 } };
    },
  };
}

describe("栖云酒楼 · 一楼柜房（原钱庄并入）", () => {
  it("钱庄建筑已撤，旧档 bank 与旧存款跨到柜房", () => {
    const g = fixture({
      townVisit: { venue: "bank", room: "counter", deposit: 20 },
    });
    const v = g.view();
    expect(v.v.venue).toBe("inn");
    expect(v.v.room).toBe("coffer");
    expect(v.place).toContain("栖云酒楼");
    expect(v.place).toContain("柜房");
    expect(v.vault?.demand).toBe(20);
    expect(v.closed).toBe(false);
    // 旧存款折算进活期后不再重复计
    g.act("bankPut", { amount: 10 });
    expect(g.view().vault?.demand).toBe(30);
    expect(g.ext.bankVault.demand).toBe(30);
    expect(g.view().v.deposit).toBe(0);
  });

  it("存钱：活期扣钱囊、进账本；服务端拦超额、零元和错地点", () => {
    const g = fixture();
    g.act("bankPut", { amount: 100 });
    expect(g.wallet).toBe(250);
    expect(g.view().vault?.demand).toBe(100);
    expect(g.view().vault?.vaultCash).toBe(600 + 100);
    expect(() => g.act("bankPut", { amount: 9999 })).toThrow(/钱袋不足/);
    expect(() => g.act("bankPut", { amount: 0 })).toThrow();
    const h = fixture({ townVisit: { venue: "inn", room: "lobby" } });
    expect(() => h.act("bankPut", { amount: 10 })).toThrow(/柜房/);
  });

  it("取钱：活期取出回钱囊；超额被拦，账本不变", () => {
    const g = fixture();
    g.act("bankPut", { amount: 100 });
    const msg = g.act("bankTake", { amount: 40 });
    expect(msg).toContain("40");
    expect(g.wallet).toBe(290);
    expect(g.view().vault?.demand).toBe(60);
    expect(() => g.act("bankTake", { amount: 61 })).toThrow(/只有 60/);
    expect(g.view().vault?.demand).toBe(60);
  });

  it("定期 3 日：写进账本、到期日自动转入活期", () => {
    const g = fixture();
    g.act("bankPut", { amount: 60, term: 3 });
    expect(g.wallet).toBe(290);
    const v = g.view();
    expect(v.vault?.terms).toHaveLength(1);
    expect(v.vault?.terms[0]).toMatchObject({ amount: 60, days: 3, dueDay: 4, daysLeft: 3, interest: 1, matured: false });
    // 第 3 日还没到期
    g.setDay(3);
    expect(g.view().vault?.terms).toHaveLength(1);
    // 第 4 日到期：本息 61 进活期，存单消失
    g.setDay(4);
    const after = g.view().vault!;
    expect(after.terms).toHaveLength(0);
    expect(after.demand).toBeGreaterThanOrEqual(61);
    // 到期后可以取出
    g.act("bankTake", { amount: 61 });
    expect(g.wallet).toBe(290 + 61);
  });

  it("定期未到期支取：只按活期日息补", () => {
    const g = fixture();
    g.act("bankPut", { amount: 200, term: 7 });
    const id = g.view().vault!.terms[0].id;
    g.setDay(3); // 已存 2 日 → 200 * 0.005 * 2 = 2
    const before = g.wallet;
    const msg = g.act("bankTake", { id });
    expect(msg).toContain("活期息");
    expect(g.wallet).toBe(before + 202);
    expect(g.view().vault?.terms).toHaveLength(0);
  });

  it("活期跨日结息：第 2 日零头 500 厘，第 3 日进位 1 灵石", () => {
    const g = fixture();
    g.act("bankPut", { amount: 100 });
    g.setDay(2);
    let v = g.view().vault!;
    expect(v.demand).toBe(100);
    expect(v.crumbs).toBe(500);
    g.setDay(3);
    v = g.view().vault!;
    expect(v.demand).toBe(101);
    expect(v.crumbs).toBe(0);
    expect(v.earned).toBe(1);
    // 结息落库：再走一次动作后账本里定住
    g.act("inspect");
    expect(g.ext.bankVault.demand).toBe(101);
    expect(g.ext.bankVault.earned).toBe(1);
  });

  it("柜房入夜落闩：夜里不能存也不能取", () => {
    const g = fixture();
    g.act("bankPut", { amount: 50 });
    g.setDay(1, 5);
    const v = g.view();
    expect(v.closed).toBe(true);
    expect(v.vault?.closed).toBe(true);
    expect(() => g.act("bankPut", { amount: 10 })).toThrow(/落闩/);
    expect(() => g.act("bankTake", { amount: 10 })).toThrow(/落闩/);
  });

  it("服务端兜底：负数额、非数、低于起存、未知存单都拒，且不耗行动", () => {
    const g = fixture();
    g.act("bankPut", { amount: 100 });
    const step0 = g.view().v.step;
    expect(g.view().vault?.demand).toBe(100);
    expect(() => g.act("bankPut", { amount: -5 })).toThrow(/先填/);
    expect(() => g.act("bankPut", { amount: "abc" })).toThrow(/先填/);
    expect(() => g.act("bankPut", { amount: 5, term: 3 })).toThrow(/定期 3 日最少存 10/);
    expect(() => g.act("bankTake", { id: "t-不存在" })).toThrow(/没有这张存单/);
    expect(() => g.act("bankTake", {})).toThrow(/先填/);
    // 零头 / 小数向下取整：1.9 → 存 1
    g.act("bankPut", { amount: 1.9 });
    expect(g.view().vault?.demand).toBe(101);
    // 非法 term 当活期
    g.act("bankPut", { amount: 10, term: 5 });
    expect(g.view().vault?.demand).toBe(111);
    expect(g.view().vault?.terms).toHaveLength(0);
    // 存取不算行动：行动可用数没被扣
    expect(g.view().v.step).toBe(step0);
  });

  it("「去钱庄」自然语言与外迁：都落到栖云酒楼柜房，提示词带账目", () => {
    const dest = townDestination("我走到钱庄存几块灵石", { townVisit: { venue: "market" } });
    expect(dest).toMatchObject({ venue: "inn", room: "coffer" });
    const g = fixture();
    g.act("bankPut", { amount: 80 });
    const prompt = visitPrompt(g.ext, me, sheets);
    expect(prompt).toContain("柜房账目");
    expect(prompt).toContain("活期 80 灵石");
    const h = fixture();
    h.setDay(1, 5);
    expect(visitPrompt(h.ext, me, sheets)).toContain("柜房已落闩");
  });
});
