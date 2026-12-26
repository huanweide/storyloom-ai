/**
 * 带有效期的三元事实账本测试（吸收自 InkOS factOps）
 */
import { describe, it, expect } from "vitest";
import {
  emptyFactLedger,
  applyFactDelta,
  activeFacts,
  factsAbout,
  renderFactLines,
  type FactLedger,
} from "./fact-ledger";

describe("applyFactDelta · 事实的生效与封口", () => {
  it("第一章写入事实：validFrom=1，validUntil=null，source=1", () => {
    const l = applyFactDelta(emptyFactLedger(), {
      chapter: 1,
      upsert: [{ subject: "主角", predicate: "佩剑", object: "生锈的铁剑" }],
    });
    expect(l.chapter).toBe(1);
    expect(l.facts).toHaveLength(1);
    expect(l.facts[0]).toMatchObject({ validFromChapter: 1, validUntilChapter: null, sourceChapter: 1 });
  });

  it("同主谓的新值自动把旧值封口到上一章；历史章仍读旧值", () => {
    let l = applyFactDelta(emptyFactLedger(), {
      chapter: 3,
      upsert: [{ subject: "主角", predicate: "佩剑", object: "生锈的铁剑" }],
    });
    l = applyFactDelta(l, {
      chapter: 8,
      upsert: [{ subject: "主角", predicate: "佩剑", object: "龙渊剑" }],
    });
    expect(activeFacts(l, 5).map((f) => f.object)).toEqual(["生锈的铁剑"]);
    expect(activeFacts(l, 8).map((f) => f.object)).toEqual(["龙渊剑"]);
    const old = l.facts.find((f) => f.object === "生锈的铁剑")!;
    expect(old.validUntilChapter).toBe(7);
    expect(old.validFromChapter).toBe(3);
  });

  it("expire 显式作废：给选择器封口，不给 object 则同主谓全部作废", () => {
    let l = applyFactDelta(emptyFactLedger(), {
      chapter: 2,
      upsert: [
        { subject: "剑", predicate: "持有者", object: "主角" },
        { subject: "主角", predicate: "位置", object: "临江渡" },
      ],
    });
    l = applyFactDelta(l, {
      chapter: 5,
      expire: [{ subject: "剑", predicate: "持有者" }],
    });
    expect(activeFacts(l, 5).map((f) => `${f.subject}/${f.predicate}`)).toEqual(["主角/位置"]);
    expect(activeFacts(l, 4).length).toBe(2);
    expect(l.facts.find((f) => f.subject === "剑")!.validUntilChapter).toBe(4);
  });

  it("重复 upsert 完全相同的事实：跳过，不重复追加", () => {
    let l = applyFactDelta(emptyFactLedger(), {
      chapter: 1,
      upsert: [{ subject: "A", predicate: "p", object: "v" }],
    });
    l = applyFactDelta(l, {
      chapter: 2,
      upsert: [{ subject: "A", predicate: "p", object: "v" }],
    });
    expect(l.facts).toHaveLength(1);
    expect(l.facts[0].validFromChapter).toBe(1);
  });

  it("chapter 倒退抛错；同章重放默认抛错，allowReapply 幂等", () => {
    const l = applyFactDelta(emptyFactLedger(), {
      chapter: 4,
      upsert: [{ subject: "A", predicate: "p", object: "v" }],
    });
    expect(() => applyFactDelta(l, { chapter: 3, upsert: [{ subject: "B", predicate: "q", object: "w" }] })).toThrow(/backwards/);
    expect(() => applyFactDelta(l, { chapter: 4, upsert: [{ subject: "B", predicate: "q", object: "w" }] })).toThrow();
    const again = applyFactDelta(
      l,
      { chapter: 4, upsert: [{ subject: "A", predicate: "p", object: "v" }] },
      { allowReapply: true },
    );
    expect(again.facts.filter((f) => f.subject === "A")).toHaveLength(1);
    expect(again.facts.find((f) => f.subject === "A")!.validFromChapter).toBe(4);
  });

  it("空字段拒绝；纯函数不修改入参", () => {
    expect(() => applyFactDelta(emptyFactLedger(), { chapter: 1, upsert: [{ subject: "A", predicate: " ", object: "v" }] })).toThrow();
    const before: FactLedger = applyFactDelta(emptyFactLedger(), {
      chapter: 1,
      upsert: [{ subject: "A", predicate: "p", object: "v1" }],
    });
    const snapshot = JSON.stringify(before);
    applyFactDelta(before, { chapter: 2, upsert: [{ subject: "A", predicate: "p", object: "v2" }] });
    expect(JSON.stringify(before)).toBe(snapshot);
  });
});

describe("查询与渲染", () => {
  it("factsAbout 只给某主体当前有效事实；renderFactLines 输出人话行", () => {
    let l = applyFactDelta(emptyFactLedger(), {
      chapter: 1,
      upsert: [
        { subject: "主角", predicate: "佩剑", object: "铁剑" },
        { subject: "临江渡", predicate: "天气", object: "夜雨" },
      ],
    });
    l = applyFactDelta(l, { chapter: 2, upsert: [{ subject: "主角", predicate: "佩剑", object: "龙渊" }] });
    expect(factsAbout(l, "主角").map((f) => f.object)).toEqual(["龙渊"]);
    expect(factsAbout(l, "主角", 1).map((f) => f.object)).toEqual(["铁剑"]);
    const lines = renderFactLines(l);
    expect(lines).toContain("主角：佩剑 = 龙渊");
    expect(lines).toContain("临江渡：天气 = 夜雨");
  });
});