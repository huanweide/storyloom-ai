import { describe, it, expect } from "vitest";
import {
  acquaintanceIndex,
  acquaintancesOf,
  deriveAcquaintanceEdges,
  isAcquainted,
  mergeAcquaintanceEdges,
  normalizeAcquaintances,
  pairKey,
  setupAcquaintances,
  snapshotCharactersOf,
} from "./world-acquaintance";

/** 与试玩本 sourceSnapshot 同形的开局快照（8 人里的 4 个核心） */
const snap = {
  characters: [
    { name: "阮白", role: "主角", relations: ["神君带回来的炉鼎"] },
    { name: "墨渊", role: "玄天神宫神君", relations: ["阮白的主人/包养者", "与魔尊厉无殇是宿敌"] },
    { name: "厉无殇", role: "魔尊", relations: ["与神君墨渊争锋；欲夺阮白"] },
    { name: "周伯", role: "外院管事", relations: ["神宫外院管事；畏惧神君"] },
  ],
};

describe("相识账 · 开局背景关系（只在快照里找交情，不猜别名）", () => {
  it("快照里的 relations 文字点到谁的名字，就与谁有旧交情", () => {
    const edges = setupAcquaintances(snap);
    expect(isAcquainted(edges, "墨渊", "阮白")).toBe(true);
    expect(isAcquainted(edges, "厉无殇", "阮白")).toBe(true);
    expect(isAcquainted(edges, "墨渊", "厉无殇")).toBe(true);
    // 「畏惧神君」不是名字——不猜「神君=墨渊」；周伯与谁都没写名字就没有边
    expect(isAcquainted(edges, "周伯", "墨渊")).toBe(false);
    expect(edges.every((e) => e.from === "setup" && e.round === 0 && e.a <= e.b)).toBe(true);
  });

  it("字符串快照 / 坏 JSON / 空值都能吃；只是同在名册上不算有交情", () => {
    expect(snapshotCharactersOf(JSON.stringify(snap))).toHaveLength(4);
    expect(snapshotCharactersOf("{坏 json")).toEqual([]);
    expect(snapshotCharactersOf(null)).toEqual([]);
    expect(setupAcquaintances("{坏")).toEqual([]);
    const cold = { characters: [{ name: "甲", relations: ["独自一人"] }, { name: "乙", relations: ["独来独往"] }] };
    expect(setupAcquaintances(cold)).toEqual([]);
  });

  it("对象形 relations（{name,relation}）也认；只认快照里确实存在的人名", () => {
    const edges = setupAcquaintances({
      characters: [
        { name: "墨渊", relations: [{ name: "青鸾", relation: "她救过我一命" }, { name: "路人甲", relation: "萍水相逢" }] },
        { name: "青鸾", relations: [] },
      ],
    });
    expect(isAcquainted(edges, "墨渊", "青鸾")).toBe(true);
    expect(acquaintancesOf(edges, "墨渊")).toEqual(["青鸾"]);
  });
});

describe("相识账 · 从证据推导（名册、听闻、他处名单一律不算）", () => {
  it("只有名字没有来往：谁也不是谁的相识", () => {
    const edges = deriveAcquaintanceEdges({ playerName: "阮白", round: 4 });
    expect(edges).toEqual([]);
    expect(isAcquainted(edges, "阮白", "守门弟子")).toBe(false);
    expect(isAcquainted(edges, "阮白", "顾砚")).toBe(false);
  });

  it("这一拍在跟前的人：与主角、彼此都算见过；泛称「我」「某人」不算人名", () => {
    const edges = deriveAcquaintanceEdges({ playerName: "阮白", round: 6, present: ["青鸾", "墨渊", "我", "某人", "阮白"] });
    expect(isAcquainted(edges, "阮白", "青鸾")).toBe(true);
    expect(isAcquainted(edges, "阮白", "墨渊")).toBe(true);
    expect(isAcquainted(edges, "青鸾", "墨渊")).toBe(true);
    expect(edges.every((e) => e.from === "seen" && e.round === 6)).toBe(true);
    expect(acquaintancesOf(edges, "阮白")).toEqual(["墨渊", "青鸾"].sort((a, b) => (a < b ? -1 : 1)));
  });

  it("传音线程：真说过话的才算；旧模板线（听说了…）、没消息的线、单人名线都不算", () => {
    const edges = deriveAcquaintanceEdges({
      playerName: "阮白",
      round: 7,
      threads: [
        { id: "t1", kind: "dm", with: "老剑主", members: ["阮白", "老剑主"], topic: "听说了「花无瑕在藏经阁托人递了句话出去", messages: [{ id: "m", from: "老剑主", round: 3, text: "听说了「x」，想弄明白" }], lastRound: 3 },
        { id: "t2", kind: "dm", with: "周伯", members: ["阮白", "周伯"], topic: "药钱", messages: [], lastRound: 2 },
        { id: "t3", kind: "dm", with: "花无瑕", members: ["花无瑕"], topic: "小炉鼎，山上风大", messages: [{ id: "m2", from: "花无瑕", round: 2, text: "山上风大，多添件衣裳。" }], lastRound: 2 },
        { id: "t4", kind: "dm", with: "青鸾", members: ["青鸾", "周伯"], topic: "外院的事", messages: [{ id: "m3", from: "青鸾", round: 5, text: "外院的账对不上。" }], lastRound: 5 },
        { id: "t5", kind: "group", with: "神宫小群", members: ["阮白", "周伯", "青鸾"], topic: "群", messages: [{ id: "m4", from: "青鸾", round: 6, text: "都到了？" }], lastRound: 6 },
      ],
    });
    expect(isAcquainted(edges, "阮白", "老剑主")).toBe(false);
    expect(isAcquainted(edges, "青鸾", "周伯")).toBe(true);
    expect(edges.find((e) => pairKey(e.a, e.b) === pairKey("青鸾", "周伯"))?.from).toBe("thread");
    // 群线程：真说话 → 成员两两相识
    expect(isAcquainted(edges, "阮白", "周伯")).toBe(true);
    expect(isAcquainted(edges, "阮白", "青鸾")).toBe(true);
    expect(edges.find((e) => pairKey(e.a, e.b) === pairKey("阮白", "周伯"))?.round).toBe(6);
  });

  it("同过事的当事人、交互流水、名帖/联系链（任何状态）都留下相识的证据", () => {
    const edges = deriveAcquaintanceEdges({
      playerName: "阮白",
      round: 8,
      events: [{ who: ["阮白", "厉无殇"], round: 7 }, { who: ["阮白"], round: 5 }],
      socialLog: [{ actor: "墨渊", target: "谢长歌", round: 5 }],
      links: [{ a: "周伯", b: "厉无殇", round: 2, status: "accepted" }, { a: "扫阁老者", b: "阮白", round: 3, status: "refused" }],
    });
    expect(edges.find((e) => pairKey(e.a, e.b) === pairKey("厉无殇", "阮白"))?.from).toBe("event");
    expect(edges.find((e) => pairKey(e.a, e.b) === pairKey("墨渊", "谢长歌"))?.from).toBe("log");
    expect(isAcquainted(edges, "周伯", "厉无殇")).toBe(true);
    // 拒绝过的名帖也是打过交道（知道世上有这个人）
    expect(isAcquainted(edges, "扫阁老者", "阮白")).toBe(true);
  });

  it("全套证据合起来：试玩本里「该认识的」进、「没来往的」不进", () => {
    const edges = deriveAcquaintanceEdges({
      playerName: "阮白",
      round: 4,
      present: ["墨渊"],
      setup: snap,
      threads: [
        { id: "t-a", kind: "dm", with: "顾砚", members: ["阮白", "顾砚"], topic: "凡人旧友，顾砚也在青阳宗", messages: [{ id: "m1", from: "顾砚", round: 4, text: "你还记得青阳宗后山那棵桃树吗？" }], lastRound: 4 },
      ],
      links: [{ a: "扫阁老者", b: "阮白", round: 3, status: "refused" }],
    });
    expect(acquaintancesOf(edges, "阮白")).toEqual(["厉无殇", "扫阁老者", "墨渊", "顾砚"].sort((a, b) => (a < b ? -1 : 1)));
    for (const stranger of ["守门弟子", "老剑主", "矮胖少年", "周管事", "当铺老头", "崖下老者", "崖底人影"]) {
      expect(isAcquainted(edges, "阮白", stranger), stranger).toBe(false);
    }
  });
});

describe("相识账 · 读档与合并", () => {
  it("normalize：脏条目丢弃、自环丢弃、同对留最早、规范化成 a<=b", () => {
    const list = normalizeAcquaintances([
      null,
      { a: "", b: "甲", round: 1, from: "talk" },
      { a: "乙", b: "乙", round: 1, from: "setup" },
      { a: "乙", b: "甲", round: 4, from: "seen" },
      { a: "甲", b: "乙", round: 2, from: "talk" },
      { a: "丙", b: "甲", round: -3, from: "不存在的来源" },
      { a: "带，标点的", b: "甲", round: 1, from: "talk" },
    ]);
    expect(list).toHaveLength(2);
    const ab = list.find((e) => pairKey(e.a, e.b) === pairKey("甲", "乙"))!;
    expect(ab).toMatchObject({ round: 2, from: "talk" });
    const ac = list.find((e) => e.b === "丙" || e.a === "丙")!;
    expect(ac.round).toBe(0);
    expect(ac.from).toBe("talk");
    expect(normalizeAcquaintances(undefined)).toEqual([]);
  });

  it("merge：同一对留最早；同轮取来源更硬的；索引双向对称", () => {
    const merged = mergeAcquaintanceEdges(
      normalizeAcquaintances([{ a: "B", b: "A", round: 4, from: "seen" }]),
      [{ a: "A", b: "B", round: 4, from: "talk" }],
      [{ a: "B", b: "A", round: 2, from: "log" }],
      [{ a: "C", b: "A", round: 3, from: "setup" }]
    );
    expect(merged).toHaveLength(2);
    expect(merged.find((e) => pairKey(e.a, e.b) === pairKey("A", "B"))).toMatchObject({ a: "A", b: "B", round: 2, from: "log" });
    expect(isAcquainted(merged, "B", "A")).toBe(true);
    expect(isAcquainted(merged, "A", "C")).toBe(true);
    expect(isAcquainted(merged, "A", "A")).toBe(false);
    expect(isAcquainted(merged, "A", "")).toBe(false);
    expect(acquaintancesOf(merged, "A")).toEqual(["B", "C"]);
    expect(acquaintancesOf(merged, "C")).toEqual(["A"]);
    expect(acquaintanceIndex(merged).get("B")?.has("A")).toBe(true);
    expect(merged.every((e) => e.a <= e.b)).toBe(true);
  });
});
