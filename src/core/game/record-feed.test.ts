/**
 * P3 · 右栏「记录」统一索引台的数据整形（v3.92.0）
 * 验收：掷骰 / 回合回执 / 城镇胶囊 / 战录 / 约定 → 一条时间线；
 * 五个筛选：全部 / 检定 / 往事 / 战斗 / 约定；每条带 knownBy，可跳转，每条 1–2 行（有截断）。
 */
import { describe, it, expect } from "vitest";
import {
  buildRecordFeed,
  countRecords,
  filterRecords,
  RECORD_FILTERS,
  type RecordFeedInput,
} from "./record-feed";

const base: RecordFeedInput = {
  rollLog: [
    { round: 3, d100: 72, label: "说服掌柜赊账", successRate: 45, eventGist: "掌柜盯着你手里的欠条" },
    { round: 5, d100: 18, label: "翻墙避开更夫", successRate: 60 },
  ],
  turns: [
    { round: 4, receiptDigest: "铜钱 −12；声望 +1" , worldBeat: ["东市米价涨了一成"] },
    { round: 2, receiptDigest: "" }, // 无回执也无世情 → 不进时间线
  ],
  capsules: [
    {
      id: "cap1", venue: "shop", round: 4, actor: "阿福", target: "钱掌柜",
      summary: "在铺子里谈妥：赊三坛桂花酿，三日内还清十二文。",
      knownBy: ["阿福", "钱掌柜"], at: "2026-12-24T08:10:00.000Z",
    },
    {
      id: "cap2", venue: "blackmarket", round: 5, actor: "阿福", target: "黑衣掌柜",
      summary: "".padEnd(0) + "在黑市买到一份来路不明的北城巡防图。".repeat(6),
      knownBy: ["阿福", "黑衣掌柜"], at: "2026-12-24T08:40:00.000Z",
    },
  ],
  battles: [
    {
      id: "b1", title: "北巷截杀", triggerRound: 5, createdAt: 1766563000000,
      status: "finished", result: "阿福险胜，对方脱身", left: ["阿福"], right: ["刀客"],
    },
  ],
  promises: [
    {
      id: "trd_task_t1", source: "trade", sourceId: "tc_task_t1",
      title: "委托「送密信」：把密信送到北城，酬金三十文", from: "阿福", to: "钱掌柜",
      status: "broken", round: 4, knownBy: ["阿福", "钱掌柜"],
    },
    {
      id: "pr_1", source: "promise", title: "明日还伞", from: "阿福", to: "刘掌柜",
      status: "fulfilled", round: 3, knownBy: ["阿福", "刘掌柜"],
    },
  ],
};

describe("P3 统一时间线", () => {
  const items = buildRecordFeed(base);

  it("五个筛选按钮齐全：全部 / 检定 / 往事 / 战斗 / 约定", () => {
    expect(RECORD_FILTERS.map((f) => f.label)).toEqual(["全部", "检定", "往事", "战斗", "约定"]);
    const counts = countRecords(items);
    expect(counts).toEqual({ all: 8, check: 2, memoir: 3, battle: 1, promise: 2 });
  });

  it("按时间从新到旧排：第 5 轮在前，第 2 轮的空回执不进时间线", () => {
    expect(items[0].round).toBe(5);
    for (let i = 1; i < items.length; i++) expect(items[i - 1].round).toBeGreaterThanOrEqual(items[i].round);
    expect(items.some((it) => it.id.startsWith("receipt-2-"))).toBe(false);
  });

  it("每条带分类、已知者（信息差）与一两行截断后的内容", () => {
    for (const it of items) {
      expect(["check", "memoir", "battle", "promise"]).toContain(it.category);
      expect(it.knownBy.length).toBeGreaterThan(0);
      expect(it.title.length).toBeLessThanOrEqual(120);
      expect(it.detail.length).toBeLessThanOrEqual(160);
    }
    const black = items.find((it) => it.id === "cap-cap2")!;
    expect(black.detail.length).toBeLessThanOrEqual(160);
    expect(black.knownBy).toEqual(["阿福", "黑衣掌柜"]);
    const roll = items.find((it) => it.id.startsWith("roll-3-"))!;
    expect(roll.title).toContain("说服掌柜赊账");
    expect(roll.detail).toContain("欠条");
    const receipt = items.find((it) => it.id.startsWith("receipt-4-"))!;
    expect(receipt.category).toBe("memoir");
    expect(receipt.detail).toContain("铜钱 −12");
    expect(receipt.detail).toContain("东市米价涨了一成");
  });

  it("筛选：检定只看掷骰，往事看胶囊+回执，战斗看战录，约定看统一约定", () => {
    expect(filterRecords(items, "all")).toHaveLength(8);
    expect(filterRecords(items, "check").every((it) => it.category === "check")).toBe(true);
    expect(filterRecords(items, "check")).toHaveLength(2);
    const memoir = filterRecords(items, "memoir");
    expect(memoir).toHaveLength(3);
    expect(memoir.filter((it) => it.id.startsWith("cap-"))).toHaveLength(2);
    expect(memoir.filter((it) => it.id.startsWith("receipt-"))).toHaveLength(1);
    const battle = filterRecords(items, "battle");
    expect(battle).toHaveLength(1);
    expect(battle[0]).toMatchObject({ id: "battle-b1", jump: { kind: "battle", target: "b1", label: "跳战录" } });
    expect(battle[0].detail).toContain("阿福、刀客");
    const promise = filterRecords(items, "promise");
    expect(promise).toHaveLength(2);
    expect(promise.every((it) => it.jump?.kind === "heart")).toBe(true);
  });

  it("一键跳转：胶囊 → 跳角色卡记忆（带角色名），约定 → 跳纪事心事", () => {
    const cap = items.find((it) => it.id === "cap-cap1")!;
    expect(cap.jump).toEqual({ kind: "memory", label: "角色记忆", target: "钱掌柜" });
    const p = items.find((it) => it.id === "promise-trd_task_t1")!;
    expect(p.title).toContain("已失信");
    expect(p.detail).toContain("契约");
    expect(p.jump).toEqual({ kind: "heart", label: "跳心事" });
    const done = items.find((it) => it.id === "promise-pr_1")!;
    expect(done.title).toContain("已履约");
  });

  it("空输入不报错，返回空时间线", () => {
    expect(buildRecordFeed({})).toEqual([]);
    expect(countRecords([])).toEqual({ all: 0, check: 0, memoir: 0, battle: 0, promise: 0 });
  });

  it("战录条目按曝光分级显示知晓者：擂台人人皆知，暗牢只有当事人，且标明场面与回合数", () => {
    const pub = buildRecordFeed({
      battles: [{
        id: "pub1", title: "擂台夜战", mode: "battle", venue: "arena", exposure: "public", knownBy: ["众人"],
        left: ["甲"], right: ["乙"], rounds: [1, 2, 3, 4], status: "finished", result: "甲胜", triggerRound: 3,
      }],
    });
    expect(pub[0].title).toContain("地下擂台");
    expect(pub[0].detail).toContain("4 回合");
    expect(pub[0].knownBy).toEqual(["众人皆知"]);
    const sec = buildRecordFeed({
      battles: [{
        id: "sec1", title: "暗牢调教 · 甲 对 乙", mode: "battle", venue: "dungeon", exposure: "secret", knownBy: ["甲", "乙"],
        left: ["甲"], right: ["乙"], rounds: [1], status: "finished", result: "一段调教", triggerRound: 3,
      }],
    });
    expect(sec[0].title).toContain("暗牢调教");
    expect(sec[0].knownBy).toEqual(["甲", "乙"]);
    expect(sec[0].jump).toEqual({ kind: "battle", label: "跳战录", target: "sec1" });
  });
});
