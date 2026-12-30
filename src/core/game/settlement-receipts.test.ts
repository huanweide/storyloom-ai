/**
 * W4 回执式结算测试：子集应用 / 未知编号整单拒绝 / 坏数据整单拒绝 / 重放幂等
 */
import { describe, it, expect } from "vitest";
import {
  SettlementReceiptBook,
  SettlementReceiptError,
  emptySettlementState,
  applySelectedReceipts,
} from "./settlement-receipts";

function sampleBook() {
  const book = new SettlementReceiptBook();
  const ids = {
    add: book.record({ op: "item_add", item: { name: "铁剑", owner: "主角", quantity: 1, description: "生锈" } }),
    rel: book.record({ op: "relation_delta", entity: "苏绾", delta: -6 }),
    fact: book.record({ op: "fact_upsert", fact: { subject: "主角", predicate: "佩剑", object: "铁剑" } }),
    hook: book.record({ op: "hook_status", hookId: "hk-1", status: "resolved" }),
    upd: book.record({ op: "item_update", name: "铁剑", owner: "主角", changes: { description: "擦拭后露出沈字", quantity: 1 } }),
    rm: book.record({ op: "item_remove", name: "铁剑", owner: "主角" }),
  };
  return { book, ids };
}

describe("W4 · SettlementReceiptBook 选择子集只应用子集", () => {
  it("6 条回执里只选 2 条 → 状态只反映那 2 条", () => {
    const { book, ids } = sampleBook();
    expect(book.size).toBe(6);
    const res = applySelectedReceipts(emptySettlementState(), book, [ids.rel, ids.fact]);
    expect(res.applied).toEqual([ids.rel, ids.fact]);
    expect(res.skipped).toEqual([]);
    expect(res.state.items).toHaveLength(0);
    expect(res.state.hooks).toEqual({});
    expect(res.state.relations["苏绾"]).toBe(-6);
    expect(res.state.facts).toEqual([{ subject: "主角", predicate: "佩剑", object: "铁剑" }]);
  });

  it("选全部 → 物品被新增→更新→移除，最终背包为空；钩子已兑现；关系只结算一次", () => {
    const { book } = sampleBook();
    const res = applySelectedReceipts(emptySettlementState(), book, [1, 2, 3, 4, 5, 6]);
    expect(res.applied).toHaveLength(6);
    expect(res.state.items).toHaveLength(0);
    expect(res.state.hooks["hk-1"]).toBe("resolved");
    expect(res.state.relations["苏绾"]).toBe(-6);
  });
});

describe("W4 · 未知编号整单拒绝", () => {
  it("不存在的回执号 → STATE_CHANGE_RECEIPT_UNKNOWN，原状态不变", () => {
    const { book, ids } = sampleBook();
    const base = emptySettlementState();
    try {
      applySelectedReceipts(base, book, [ids.rel, 99]);
      throw new Error("应该抛错");
    } catch (e: any) {
      expect(e).toBeInstanceOf(SettlementReceiptError);
      expect(e.code).toBe("STATE_CHANGE_RECEIPT_UNKNOWN");
      expect(e.receiptId).toBe(99);
    }
    expect(base.relations).toEqual({});
    expect(base.appliedKeys).toEqual([]);
  });

  it("0、负数、非整数编号都算未知", () => {
    const { book } = sampleBook();
    for (const bad of [0, -1, 2.5, Number.NaN]) {
      expect(() => applySelectedReceipts(emptySettlementState(), book, [bad])).toThrow(/回执编号/);
    }
  });
});

describe("W4 · 坏数据整单拒绝（不留半截账）", () => {
  it("一条合法 + 一条非法 → 合法那条也不应用，INVALID", () => {
    const book = new SettlementReceiptBook();
    const good = book.record({ op: "relation_delta", entity: "苏绾", delta: 5 });
    const bad = book.record({ op: "hook_status", hookId: "hk-1", status: "not-a-status" as any });
    const base = emptySettlementState();
    try {
      applySelectedReceipts(base, book, [good, bad]);
      throw new Error("应该抛错");
    } catch (e: any) {
      expect(e.code).toBe("STATE_CHANGE_RECEIPT_INVALID");
      expect(e.receiptId).toBe(bad);
    }
    expect(base).toEqual(emptySettlementState());
  });

  it("item_add 缺 name / fact_upsert 缺字段 / relation_delta 非数字 → INVALID", () => {
    const book = new SettlementReceiptBook();
    book.record({ op: "item_add", item: { name: "  " } });
    book.record({ op: "fact_upsert", fact: { subject: "主角", predicate: "佩剑", object: "" } });
    book.record({ op: "relation_delta", entity: "苏绾", delta: Number.POSITIVE_INFINITY });
    const st = emptySettlementState();
    for (const id of [1, 2, 3]) {
      try {
        applySelectedReceipts(st, book, [id]);
        throw new Error("应该抛错");
      } catch (e: any) {
        expect(e.code).toBe("STATE_CHANGE_RECEIPT_INVALID");
      }
    }
  });
});

describe("W4 · 幂等重放", () => {
  it("同一条关系回执重复应用两次 → 第二次 skipped，关系值不变", () => {
    const { book, ids } = sampleBook();
    const first = applySelectedReceipts(emptySettlementState(), book, [ids.rel, ids.fact]);
    expect(first.state.relations["苏绾"]).toBe(-6);
    const second = applySelectedReceipts(first.state, book, [ids.rel, ids.fact]);
    expect(second.applied).toEqual([]);
    expect(second.skipped).toEqual([ids.rel, ids.fact]);
    expect(second.state.relations["苏绾"]).toBe(-6);
    expect(second.state.facts).toHaveLength(1);
  });

  it("同一次选择里重复写同一个编号，只应用一次", () => {
    const { book, ids } = sampleBook();
    const res = applySelectedReceipts(emptySettlementState(), book, [ids.rel, ids.rel, ids.rel]);
    expect(res.applied).toEqual([ids.rel]);
    expect(res.state.relations["苏绾"]).toBe(-6);
  });

  it("同内容的 fact 回执再次登记是新回执：覆盖同一主谓，不产生重复事实", () => {
    const book = new SettlementReceiptBook();
    const a = book.record({ op: "fact_upsert", fact: { subject: "主角", predicate: "佩剑", object: "铁剑" } });
    const b = book.record({ op: "fact_upsert", fact: { subject: "主角", predicate: "佩剑", object: "龙渊" } });
    const r1 = applySelectedReceipts(emptySettlementState(), book, [a]);
    const r2 = applySelectedReceipts(r1.state, book, [b]);
    expect(r2.state.facts).toEqual([{ subject: "主角", predicate: "佩剑", object: "龙渊" }]);
  });
});
