/**
 * A · 十年后仍记得的事 —— 持有者记忆存取与召回判别测试
 *
 * 判据：
 *   ① 同 owner+id 重放保留首次；两人对同一事件说法各异
 *   ② 十年后 pinned 记忆仍可召回；海量琐事按人裁剪、固定记忆不丢
 *   ③ 纠错引用本人旧条目；拒绝跨人/不存在/循环；默认不把被纠正说法当现状
 *   ④ 只召回该 owner 对所问对象的条目；0/超大限额；深冻结输入不可变
 */
import { describe, it, expect } from "vitest";
import {
  ORDINARY_CAP_PER_OWNER,
  RECALL_MAX_LIMIT,
  recall,
  remember,
  type Memory,
  type MemoryBasis,
  type MemoryKind,
} from "./memory";

const mk = (over: Partial<Memory> = {}): Memory => ({
  id: over.id ?? "m1",
  causeId: over.causeId ?? "e1",
  owner: over.owner ?? "白蘅",
  subject: over.subject ?? "樊斯瑞",
  tick: over.tick ?? 1,
  kind: over.kind ?? "ordinary",
  basis: over.basis ?? "seen",
  text: over.text ?? "他在庭院答应明晚赴约",
  pinned: over.pinned ?? false,
  ...(over.corrects === undefined ? {} : { corrects: over.corrects }),
});

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === "object") {
    for (const v of Object.values(obj as Record<string, unknown>)) deepFreeze(v);
    Object.freeze(obj);
  }
  return obj;
}

describe("remember · 写入与幂等", () => {
  it("同 owner+id 重放一次，内容冲突保留首次记录", () => {
    const first = mk({ id: "m1", text: "最初的说法" });
    let list = remember([], first);
    const before = list[0];
    list = remember(list, mk({ id: "m1", text: "后来被改写的说法", tick: 9 }));
    expect(list).toHaveLength(1);
    expect(list[0]).toBe(before);
    expect(list[0].text).toBe("最初的说法");
    expect(list[0].tick).toBe(1);
  });

  it("不同 owner 可以使用相同 id，互不覆盖", () => {
    let list = remember([], mk({ id: "m1", owner: "白蘅", text: "白蘅的说法" }));
    list = remember(list, mk({ id: "m1", owner: "琴童", text: "琴童的说法" }));
    expect(list).toHaveLength(2);
    expect(recall(list, "白蘅", ["樊斯瑞"]).map((m) => m.text)).toEqual(["白蘅的说法"]);
    expect(recall(list, "琴童", ["樊斯瑞"]).map((m) => m.text)).toEqual(["琴童的说法"]);
  });

  it("两人对同一事件（causeId 相同）说法各异，各自视角不串味", () => {
    const cause = "e-庭院之约";
    let list = remember([], mk({
      id: "a1", causeId: cause, owner: "白蘅", subject: "蒙面客",
      text: "我以为蒙面客失约了", basis: "suspected",
    }));
    list = remember(list, mk({
      id: "b1", causeId: cause, owner: "蒙面客", subject: "白蘅",
      text: "她在庭院等了我一整晚", basis: "seen",
    }));
    expect(recall(list, "白蘅", ["蒙面客"])).toHaveLength(1);
    expect(recall(list, "白蘅", ["蒙面客"])[0].text).toBe("我以为蒙面客失约了");
    expect(recall(list, "蒙面客", ["白蘅"])[0].text).toBe("她在庭院等了我一整晚");
    expect(recall(list, "白蘅", ["樊斯瑞"])).toEqual([]);
  });

  it("拒绝空白人物、空白文本、空白 ID 与非法时间", () => {
    const valid = mk({ id: "m1" });
    const bad: Memory[] = [
      mk({ id: "x1", owner: "   " }),
      mk({ id: "x2", subject: "" }),
      mk({ id: "x3", text: " \t " }),
      mk({ id: "   " }),
      mk({ id: "x4", tick: -1 }),
      mk({ id: "x5", tick: 1.5 }),
      mk({ id: "x6", tick: Number.NaN }),
      mk({ id: "x7", tick: Number.POSITIVE_INFINITY }),
    ];
    let list = [valid];
    for (const b of bad) list = remember(list, b);
    expect(list).toEqual([valid]);
    expect(list[0]).toBe(valid);
  });

  it("不原地修改输入，旧对象引用保持不变", () => {
    const old = deepFreeze([mk({ id: "m1" })]);
    const entry = deepFreeze(mk({ id: "m2", text: "新记忆" }));
    const next = remember(old, entry);
    expect(old).toHaveLength(1);
    expect(next).toHaveLength(2);
    expect(next[0]).toBe(old[0]);
    expect(next[1]).toBe(entry);
  });
});

describe("remember · 裁剪与固定记忆", () => {
  it("十年后仍能召回固定记忆（大跨度时序 + 中间琐事）", () => {
    let list = remember([], mk({
      id: "hum1", kind: "humiliation", pinned: true, tick: 1,
      text: "当年在花厅当众受辱",
    }));
    for (let i = 0; i < 60; i += 1) {
      list = remember(list, mk({ id: `ord-${i}`, tick: 2 + i, text: `琐事 ${i}` }));
    }
    // 十年 = 3650 天之后
    list = remember(list, mk({ id: "late", tick: 1 + 3650 * 24, text: "十年后的一句寒暄" }));
    const got = recall(list, "白蘅", ["樊斯瑞"], 3);
    expect(got.map((m) => m.id)).toContain("hum1");
    expect(got.find((m) => m.id === "hum1")?.text).toBe("当年在花厅当众受辱");
  });

  it("一万条琐事下，普通条目每人只留最近 24 条，固定记忆不丢，且不影响其他人", () => {
    const pinned = mk({ id: "pin", owner: "白蘅", pinned: true, tick: 0, text: "立过的誓言" });
    const other = mk({ id: "other-1", owner: "琴童", tick: 5, text: "琴童记得的事" });
    const flood: Memory[] = Array.from({ length: 10_000 }, (_, i) =>
      mk({ id: `flood-${i}`, owner: "白蘅", tick: 10 + i, text: `琐事 ${i}` }),
    );
    const next = remember([pinned, other, ...flood], mk({
      id: "last", owner: "白蘅", tick: 20_000, text: "最后一条",
    }));
    const mine = next.filter((m) => m.owner === "白蘅");
    const ordinaries = mine.filter((m) => !m.pinned);
    expect(ordinaries).toHaveLength(ORDINARY_CAP_PER_OWNER);
    expect(mine).toContain(pinned);
    expect(next).toContain(other);
    // 留下的是时间最近的 24 条普通条目
    expect(ordinaries.map((m) => m.id)).toContain("last");
    expect(ordinaries.map((m) => m.id)).not.toContain("flood-0");
  });
});

describe("纠错与和解", () => {
  it("纠错是新记录；默认不把被纠正的说法当现状，历史可追溯", () => {
    let list = remember([], mk({
      id: "m-wrong", kind: "identity", tick: 2, text: "我以为他是仇人",
    }));
    list = remember(list, mk({
      id: "m-hum", kind: "humiliation", pinned: true, tick: 3, text: "当年当众受辱",
    }));
    const wrong = list.find((m) => m.id === "m-wrong")!;
    list = remember(list, mk({
      id: "c1", kind: "correction", tick: 100, corrects: "m-wrong",
      text: "当年认错了人，他并不是仇人",
    }));
    expect(list).toHaveLength(3); // 不删档
    expect(list).toContain(wrong); // 历史仍在，corrects 可追溯
    const got = recall(list, "白蘅", ["樊斯瑞"], 5);
    expect(got.map((m) => m.id)).not.toContain("m-wrong");
    expect(got.map((m) => m.id)).toContain("c1");
    expect(got.map((m) => m.id)).toContain("m-hum"); // 受辱与认错人并存
  });

  it("和解不抹掉过往，旧羞辱与新善意同时存在", () => {
    let list = remember([], mk({
      id: "h1", kind: "humiliation", pinned: true, tick: 1, text: "当年受辱",
    }));
    list = remember(list, mk({
      id: "g1", kind: "grace", tick: 50, text: "他后来登门赔罪，我收下了",
    }));
    const got = recall(list, "白蘅", ["樊斯瑞"], 5);
    expect(got.map((m) => m.id)).toEqual(expect.arrayContaining(["h1", "g1"]));
  });

  it("拒绝跨人纠错、引用不存在记录、缺少 corrects 与循环引用", () => {
    const base = mk({ id: "m1", owner: "白蘅", kind: "identity", text: "旧说法" });
    // 跨人
    expect(remember([base], mk({
      id: "c-cross", owner: "琴童", kind: "correction", corrects: "m1", text: "纠错",
    }))).toHaveLength(1);
    // 引用不存在
    expect(remember([base], mk({
      id: "c-missing", kind: "correction", corrects: "none", text: "纠错",
    }))).toHaveLength(1);
    // 缺少 corrects
    expect(remember([base], mk({
      id: "c-empty", kind: "correction", text: "纠错",
    }))).toHaveLength(1);
    // 循环引用：已有纠错链自身成环时，引用该环的新纠错必须被拒绝
    const cyclic = [
      base,
      mk({ id: "c1", kind: "correction", corrects: "c2", text: "环 A" }),
      mk({ id: "c2", kind: "correction", corrects: "c1", text: "环 B" }),
    ];
    expect(remember(cyclic, mk({
      id: "c3", kind: "correction", corrects: "c1", text: "接入环",
    }))).toHaveLength(3);
    // 自引用
    expect(remember([base], mk({
      id: "c-self", kind: "correction", corrects: "c-self", text: "自己纠正自己",
    }))).toHaveLength(1);
  });

  it("相关纠错在召回中排在最前", () => {
    let list = remember([], mk({ id: "m1", pinned: true, tick: 1, text: "旧说法" }));
    list = remember(list, mk({ id: "m2", pinned: true, tick: 2, text: "受辱" }));
    list = remember(list, mk({
      id: "c1", kind: "correction", tick: 3, corrects: "m1", text: "纠正旧说法",
    }));
    const got = recall(list, "白蘅", ["樊斯瑞"], 5);
    expect(got[0].id).toBe("c1");
  });
});

describe("recall · 范围、排序与限额", () => {
  it("只返回该 owner 对所问对象的条目；空对象列表返回空", () => {
    const list = [
      mk({ id: "a1", owner: "白蘅", subject: "樊斯瑞" }),
      mk({ id: "a2", owner: "白蘅", subject: "蒙面客" }),
      mk({ id: "a3", owner: "琴童", subject: "樊斯瑞" }),
    ];
    expect(recall(list, "白蘅", ["蒙面客"]).map((m) => m.id)).toEqual(["a2"]);
    expect(recall(list, "白蘅", []).map((m) => m.id)).toEqual([]);
    expect(recall(list, "", ["樊斯瑞"])).toEqual([]);
    expect(recall(list, "白蘅", ["不认识的人"])).toEqual([]);
  });

  it("排序：纠错 > 固定标记 > 时间近 > 稳定 ID，与输入顺序无关", () => {
    const items: Memory[] = [
      mk({ id: "p-old", pinned: true, tick: 10, text: "固定旧" }),
      mk({ id: "n-new", tick: 99, text: "普通新" }),
      mk({ id: "p-new", pinned: true, tick: 20, text: "固定新" }),
      mk({ id: "n-same-a", tick: 5, text: "同刻 A" }),
      mk({ id: "n-same-b", tick: 5, text: "同刻 B" }),
    ];
    const a = recall(items, "白蘅", ["樊斯瑞"], 5);
    const b = recall([...items].reverse(), "白蘅", ["樊斯瑞"], 5);
    expect(a.map((m) => m.id)).toEqual(["p-new", "p-old", "n-new", "n-same-a", "n-same-b"]);
    expect(b.map((m) => m.id)).toEqual(a.map((m) => m.id));
  });

  it("默认 3 条、最多 5 条、limit=0 返回空，只控制取出量不删档", () => {
    const list = Array.from({ length: 12 }, (_, i) =>
      mk({ id: `m${i}`, tick: i + 1, text: `条目 ${i}` }),
    );
    expect(recall(list, "白蘅", ["樊斯瑞"])).toHaveLength(3);
    expect(recall(list, "白蘅", ["樊斯瑞"], 0)).toEqual([]);
    expect(recall(list, "白蘅", ["樊斯瑞"], 100)).toHaveLength(RECALL_MAX_LIMIT);
    expect(list).toHaveLength(12);
  });

  it("深冻结输入下写入与召回都不抛错、不修改数据", () => {
    const base = deepFreeze([
      mk({ id: "m1", pinned: true, tick: 1, text: "旧事" }),
    ]);
    const entry = deepFreeze(mk({
      id: "c1", kind: "correction", tick: 2, corrects: "m1", text: "纠正",
    }));
    const next = remember(base, entry);
    expect(next).toHaveLength(2);
    expect(recall(deepFreeze(next), "白蘅", ["樊斯瑞"], 5).map((m) => m.id)).toEqual(["c1"]);
    expect(base).toHaveLength(1);
  });
});

describe("类型与视角完整性", () => {
  it("所有 kind 与 basis 取值都合法可写入", () => {
    const kinds: MemoryKind[] = [
      "loss", "oath", "grace", "humiliation", "betrayal", "identity", "ordinary", "correction",
    ];
    const bases: MemoryBasis[] = ["seen", "told", "suspected"];
    let list: Memory[] = [];
    kinds.forEach((kind, i) => {
      list = remember(list, mk({
        id: `k-${kind}`, kind, basis: bases[i % bases.length], tick: i + 1,
        ...(kind === "correction" ? { corrects: "k-loss" } : {}),
      }));
    });
    expect(list).toHaveLength(kinds.length);
  });
});
