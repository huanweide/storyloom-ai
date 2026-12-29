import { it, expect, vi, beforeEach } from "vitest";
import { patchPower, word, powerEvent, powerCue } from "./power-panel";
import { queuePower, refreshPower } from "./power-server";
const mock = vi.hoisted(() => ({ sheets: {} as Record<string, any>, model: vi.fn(), session: vi.fn() }));
vi.mock("@/core/llm/game-client", () => ({ completeText: mock.model }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    gameSaga: {
      findUnique: async () => ({
        characterSheets: mock.sheets,
        playAsName: "袁",
        worldSettings: { grades: ["灰", "蓝"] },
      }),
    },
    gameSession: { findFirst: mock.session },
  },
}));
vi.mock("./state-write", () => ({
  stateWriter: {
    updateSheets: async (_: string, fn: any) => {
      const r = fn({ sheets: structuredClone(mock.sheets) });
      if (r.sheets) mock.sheets = r.sheets;
      return { sheets: mock.sheets };
    },
  },
}));
beforeEach(() => {
  mock.sheets = {
    袁: { name: "袁", role: "机械师", age: 24, background: "修理义体" },
    白: { name: "白", age: 28 },
  };
  mock.session.mockReset().mockResolvedValue({ extensions: {} });
  mock.model.mockReset().mockResolvedValue(
    JSON.stringify({
      panels: [
        { name: "袁", overview: "手稳", arts: [{ name: "旁路接驳", grade: "金", mastery: "初识" }] },
        { name: "白", overview: "眼快" },
      ],
    }),
  );
});
it("初识过滤额外字段、百分比、数字与无据底牌，保留定性招名", () => {
  const p = patchPower(
    { name: "白" },
    {
      name: "冒名",
      realm: "Lv.5 义体师",
      styleTags: ["力量85", "敏捷９２", "沉着"],
      unknowns: ["不明"],
      hp: 999,
      arts: [{ name: "剑来", grade: "黑", mastery: "小成+10%", desc: "格挡 ９３％", bonus: 22 }],
      ultimate: { name: "灭世" },
    },
    { event: "初识", grades: ["普通", "蓝"] },
  );
  expect(p.name).toBe("白");
  expect(p.ultimate).toBeNull();
  expect(JSON.stringify(p)).not.toMatch(/\d|%|bonus|"hp"|Lv|９/);
  expect(p.arts[0]).toMatchObject({ name: "剑来", grade: "", mastery: "小成" });
  expect(word("初一/十五")).toBe("初一/十五");
});
it("只改有据项：禁止跨段，每次仅一项新发现，旧招、锚点与历史保留", () => {
  const b = { event: "试探", realms: ["学徒", "行家", "大师"] };
  const old = patchPower(
    { name: "白", realm: "学徒" },
    { arts: [{ name: "鉴别", mastery: "初窥" }], unknowns: ["锁匣"] },
    b,
  );
  const s = { name: "白", powerPanel: old };
  const p = patchPower(
    s,
    {
      realm: "大师",
      arts: [{ name: "鉴别", mastery: "圆满" }, { name: "开锁" }],
      unknowns: ["别的"],
      traits: [{ name: "聪明" }],
    },
    { ...b, advance: true },
  );
  expect(p.realm).toBe("学徒");
  expect(p.arts.length + p.unknowns.length + p.traits.length).toBe(3);
  expect(
    patchPower(s, { realm: "行家", arts: [{ name: "鉴别", mastery: "圆满" }] }, b).arts[0].mastery,
  ).toBe("初窥");
  const q = patchPower(
    s,
    { realm: "行家", ultimate: { name: "夜眼" } },
    { ...b, event: "白晋升行家，亮出夜眼", advance: true, expose: true },
  );
  expect(q.realm).toBe("行家");
  expect(q.ultimate?.name).toBe("夜眼");
  expect(powerCue({ powerPanel: q })).toContain("鉴别");
  expect(q.history).toHaveLength(2);
});
it("平时不刷新，未成与假设不能升级，询问可触发", () => {
  expect(powerEvent("散步", "风吹过街口。", "gained")).toBeUndefined();
  expect(powerEvent("我要突破", "你未能突破至宗师。", "blocked")?.advance).toBeFalsy();
  expect(powerEvent("你擅长什么？", "我只会验货。", "undecided")?.event).toContain("验货");
  expect(powerEvent("修习", "你晋升行家。", "gained")?.advance).toBe(true);
});
it("普通开卡并发合并，命中缓存零模型；队友共同完成只多一次请求", async () => {
  const f = () => refreshPower("本", "会话", ["袁"]);
  await Promise.all([f(), f()]);
  await f();
  expect(mock.model).toHaveBeenCalledTimes(1);
  expect(mock.sheets.袁.powerPanel.arts[0].grade).toBe("");
  await queuePower("本", ["袁", "白"], "同一笔", { event: "共同验货", practice: true });
  await refreshPower("本", "会话", ["袁", "白"]);
  expect(mock.model).toHaveBeenCalledTimes(2);
  expect(mock.sheets.白.powerPanel.overview).toBe("眼快");
  await queuePower("本", ["袁"], "同一笔", { event: "重放" });
  await f();
  expect(mock.model).toHaveBeenCalledTimes(2);
});
it("错档不调用，坏回包留原卡，迟到的推演不能覆盖新证据", async () => {
  mock.session.mockResolvedValueOnce(null);
  expect(await refreshPower("本", "错档", ["白"])).toBeNull();
  expect(mock.model).not.toHaveBeenCalled();
  await refreshPower("本", "会话", ["白"]);
  const old = structuredClone(mock.sheets.白.powerPanel);
  await queuePower("本", ["白"], "甲", { event: "交手" });
  mock.model.mockResolvedValueOnce("not JSON");
  expect((await refreshPower("本", "会话", ["白"]))?.failed).toBe(true);
  mock.model.mockImplementationOnce(async () => {
    await queuePower("本", ["白"], "乙", { event: "白受伤" });
    return JSON.stringify({ name: "白", overview: "已痊愈" });
  });
  await refreshPower("本", "会话", ["白"]);
  expect(mock.sheets.白.powerPanel).toEqual(old);
  expect(mock.sheets.白.powerPending.event).toContain("白受伤");
});
