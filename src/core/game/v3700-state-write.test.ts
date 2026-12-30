import { describe, it, expect } from "vitest";
import { createStateWriter, StateWriteError, type StateStore } from "./state-write";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function memStore(initRaw: any, initSheets: Record<string, any> = {}, initItems: any[] = [{ name: "玉佩", qty: 2 }]) {
  let raw = JSON.parse(JSON.stringify(initRaw));
  let sheets = JSON.parse(JSON.stringify(initSheets));
  let items = JSON.parse(JSON.stringify(initItems));
  const commits: Array<{ nextRaw: any; stateWrites: any[] }> = [];
  let reads = 0;
  const store: StateStore = {
    async readSession() {
      reads++;
      await sleep(1);
      return { updatedAt:new Date(0), raw: raw === null ? null : JSON.parse(JSON.stringify(raw)), round: 3, stateId: "st1", stateItems: JSON.parse(JSON.stringify(items)) };
    },
    async commitSession(_id, nextRaw, stateWrites) {
      commits.push({ nextRaw, stateWrites });
      raw = JSON.parse(JSON.stringify(nextRaw));
      for (const w of stateWrites) items = JSON.parse(JSON.stringify(w.items));
    },
    async readSheets() {
      await sleep(1);
      return {sheets: JSON.parse(JSON.stringify(sheets)), updatedAt:new Date(0)};
    },
    async commitSheets(_id, next) {
      sheets = JSON.parse(JSON.stringify(next));
    },
  };
  return { store, commits, getRaw: () => raw, getSheets: () => sheets, getItems: () => items, reads: () => reads };
}

describe("state-write v3.70.0 候选1：整包读改写收进深模块", () => {
  it("两个并发写入各改一处：后一个等前一个落定，重读最新，两份改动都在", async () => {
    const m = memStore({ economy: { wallet: { currency: "灵石", amount: 500 }, priceScale: 1 } });
    const w = createStateWriter(m.store);
    const seen: any[] = [];
    const p1 = w.updateSession("s1", async ({ ext }) => {
      await sleep(30);
      return { patch: { verbs: { stage: 2, attempts: 1, trust: { 青鸾: 5 }, facts: [] } } as any, result: "one" };
    });
    const p2 = w.updateSession("s1", ({ ext }) => {
      seen.push(ext);
      return { patch: { economy: { wallet: { currency: "灵石", amount: 123 }, priceScale: 1 } } as any, result: "two" };
    });
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.result).toBe("one");
    expect(r2.result).toBe("two");
    // 第二个 mutator 拿到的是第一个已落定的最新状态
    expect(seen[0].verbs?.attempts).toBe(1);
    expect(seen[0].verbs?.trust?.青鸾).toBe(5);
    // 最终两份补丁都在，没有后写盖先写
    expect(m.getRaw().verbs?.attempts).toBe(1);
    expect(m.getRaw().economy?.wallet?.amount).toBe(123);
    expect(m.commits.length).toBe(2);
    expect(r2.ext.economy.wallet.amount).toBe(123);
    expect(r2.ext.verbs.attempts).toBe(1);
    expect(r2.ext.verbs.trust.青鸾).toBe(5);
  });

  it("mutate 里 await 模型期间，同会话第二个写入排队等待而不是拿旧快照", async () => {
    const m = memStore({});
    const w = createStateWriter(m.store);
    const order: string[] = [];
    const p1 = w.updateSession("s1", async () => { order.push("m1-start"); await sleep(40); order.push("m1-end"); return { patch: { npcEvents: [{ id: "ev1", line: "礼收下了", kind: "gift", who: ["阮白", "青鸾"], round: 3, weight: "notable", knownBy: ["阮白", "青鸾"] }] } as any }; });
    const p2 = w.updateSession("s1", () => { order.push("m2-start"); return { patch: { verbs: { stage: 1, attempts: 2, trust: { 周伯: 3 }, facts: [] } } as any }; });
    await Promise.all([p1, p2]);
    expect(order).toEqual(["m1-start", "m1-end", "m2-start"]);
    expect(m.getRaw().npcEvents?.[0]?.line).toBe("礼收下了");
    expect(m.getRaw().verbs?.attempts).toBe(2);
    expect(m.getRaw().verbs?.trust?.周伯).toBe(3);
  });

  it("stateWrites 与扩展示意一起提交：物件扣一件，账与人情事件同一笔", async () => {
    const m = memStore({});
    const w = createStateWriter(m.store);
    const out = await w.updateSession("s1", async ({ items }) => {
      const built = items.map((it) => ({ ...it, qty: it.qty - 1 }));
      return { patch: { economy: { wallet: { currency: "灵石", amount: 450 }, priceScale: 1 } } as any, stateWrites: [{ id: "st1", items: built }], result: "ok" };
    });
    expect(out.result).toBe("ok");
    expect(m.getItems()[0].qty).toBe(1);
    expect(m.commits.length).toBe(1);
    expect(m.commits[0].stateWrites.length).toBe(1);
    expect(m.getRaw().economy.wallet.amount).toBe(450);
  });

  it("前一个 mutator 抛错不挡后面的；同一会话仍按顺序重读最新", async () => {
    const m = memStore({});
    const w = createStateWriter(m.store);
    const p1 = w.updateSession("s1", async () => { await sleep(10); throw new StateWriteError("钱不够", 400); });
    const p2 = w.updateSession("s1", () => ({ patch: { economy: { wallet: { currency: "灵石", amount: 9 }, priceScale: 1 } } as any }));
    await expect(p1).rejects.toBeInstanceOf(StateWriteError);
    await p2;
    expect(m.getRaw().economy.wallet.amount).toBe(9);
  });

  it("找不到会话 / 游戏本：StateWriteError 带 HTTP 状态码", async () => {
    const m = memStore({});
    const w = createStateWriter({ ...m.store, readSession: async () => null, readSheets: async () => null });
    await expect(w.updateSession("nope", () => ({}))).rejects.toMatchObject({ status: 404 });
    await expect(w.updateSheets("nope", () => ({}))).rejects.toMatchObject({ status: 404 });
  });

  it("角色卡簿也排队：两个并发写不同的人，两个人都留下", async () => {
    const m = memStore({}, { 周伯: { name: "周伯", gender: "男" }, 陈录: { name: "陈录" } });
    const w = createStateWriter(m.store);
    const p1 = w.updateSheets("g1", async ({ sheets }) => { await sleep(25); sheets.周伯.gender = "女"; return { sheets }; });
    const p2 = w.updateSheets("g1", ({ sheets }) => { sheets.陈录.gender = "男"; return { sheets }; });
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(m.getSheets().周伯.gender).toBe("女");
    expect(m.getSheets().陈录.gender).toBe("男");
    expect(r1.sheets.周伯.gender).toBe("女");
    expect(r2.sheets.陈录.gender).toBe("男");
  });

  it("mutate 返回空补丁不提交", async () => {
    const m = memStore({});
    const w = createStateWriter(m.store);
    await w.updateSession("s1", () => ({ result: 1 }));
    expect(m.commits.length).toBe(0);
  });
});
