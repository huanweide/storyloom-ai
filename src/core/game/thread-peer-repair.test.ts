import { describe, it, expect } from "vitest";
import { normalizeThreads, repairDmPeers } from "./world-inbox";

const raw = (over: Record<string, unknown> = {}) => [
  {
    id: "th-t6nb9p",
    kind: "dm",
    with: "阮白",
    members: ["阮白", "顾砚"],
    status: "open",
    openedRound: 3,
    lastRound: 3,
    turns: 1,
    resolved: false,
    messages: [
      { id: "m1", from: "顾砚", round: 3, text: "凡人旧友，顾砚。听闻你被困神宫，可还安好？", by: "npc" },
    ],
    ...over,
  },
];

describe("repairDmPeers：旧档里记在玩家名下的传音线程改回对方", () => {
  it("with=玩家、members 含对方 → 对话人改成对方，并把玩家补进 members", () => {
    const threads = normalizeThreads(raw());
    const fixed = repairDmPeers(threads, "阮白");
    expect(fixed[0].with).toBe("顾砚");
    expect(fixed[0].members).toEqual(expect.arrayContaining(["阮白", "顾砚"]));
    // 不改原对象
    expect(threads[0].with).toBe("阮白");
  });

  it("members 缺失时按最后一条非玩家发话人判断", () => {
    const threads = normalizeThreads(raw({ members: ["阮白"] }));
    const fixed = repairDmPeers(threads, "阮白");
    expect(fixed[0].with).toBe("顾砚");
  });

  it("members 里只有玩家，靠消息找不到对方 → 原样返回", () => {
    const threads = normalizeThreads(raw({ members: ["阮白"], messages: [{ id: "m1", from: "阮白", round: 1, text: "我说的", by: "player" }] }));
    const fixed = repairDmPeers(threads, "阮白");
    expect(fixed).toBe(threads);
  });

  it("对话人本来就不是玩家 → 返回原数组引用", () => {
    const threads = normalizeThreads(raw({ with: "顾砚" }));
    expect(repairDmPeers(threads, "阮白")).toBe(threads);
  });

  it("群聊不归这里管；玩家名为空也不动", () => {
    const threads = normalizeThreads(raw({ kind: "group", with: "阮白" }));
    expect(repairDmPeers(threads, "阮白")).toBe(threads);
    const dm = normalizeThreads(raw());
    expect(repairDmPeers(dm, "")).toBe(dm);
  });
});
