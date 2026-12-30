import { describe, it, expect } from "vitest";
import {
  CHAT_LINE_MAX_WEIGHT,
  CHAT_MEMORY_CAP,
  CHAT_THREAD_SETTLE_WEIGHT,
  advanceChatMemory,
  chatLineWeight,
  normalizeChatMemory,
  recentChatMemory,
  renderChatMemoryForPrompt,
  settleLongChats,
  syncChatMemoryFromThreads,
  type ChatMemoryItem,
} from "./world-chat-memory";
import { normalizeThreads } from "./world-inbox";
import type { NpcEvent } from "./world-memory";

const long24 = "一".repeat(24);
const long60 = "一".repeat(60);

const mkThread = (over: Record<string, unknown> = {}) => ({
  id: "th-1",
  kind: "dm",
  with: "墨渊",
  members: ["阮白", "墨渊"],
  topic: "药钱",
  intent: "chat",
  status: "open",
  messages: [
    { id: "m1", from: "阮白", round: 3, text: "药钱我放在紫檀桌上了，你回来记得收进柜子里，别又忘了。", by: "player" },
    { id: "m2", from: "墨渊", round: 3, text: "收到了。", by: "npc" },
  ],
  openedRound: 3,
  lastRound: 3,
  turns: 1,
  resolved: false,
  ...over,
});

describe("传音 · 个人短期记忆：一句话的分量", () => {
  it("空话 0；一句寒暄 1；长过 24 字 +1；长过 60 字再 +1；重话 +1；问号 +1；上限 4", () => {
    expect(chatLineWeight("")).toBe(0);
    expect(chatLineWeight("   ")).toBe(0);
    expect(chatLineWeight("嗯。")).toBe(1);
    expect(chatLineWeight(long24)).toBe(2);
    expect(chatLineWeight("一".repeat(23))).toBe(1);
    expect(chatLineWeight(long60)).toBe(3);
    expect(chatLineWeight("我答应你，三日后一定回来。")).toBe(2); // 重话
    expect(chatLineWeight("你来了？")).toBe(2); // 问号
    expect(chatLineWeight(`${long60}我答应你？`)).toBe(CHAT_LINE_MAX_WEIGHT);
    expect(chatLineWeight(`${long60}我答应你？！`)).toBe(4);
  });
});

describe("传音 · 个人短期记忆：读档容错", () => {
  it("脏条目丢弃、weight 夹到 1–4、id 去重、settled 保留、总量封顶", () => {
    const out = normalizeChatMemory([
      null,
      { owner: "", from: "墨渊", text: "无主" },
      { owner: "阮白", from: "墨渊", text: "", weight: 2 },
      { id: "cm-1", owner: "阮白", from: "墨渊", text: "药可还够？", weight: 99, threadId: "th-1", with: "墨渊", round: 3 },
      { id: "cm-1", owner: "阮白", from: "墨渊", text: "重复的不要", weight: 1 },
      { id: "cm-2", owner: "墨渊", from: "阮白", text: "够。", weight: 0, settled: true },
    ]);
    expect(out.map((i) => i.id)).toEqual(["cm-1", "cm-2"]);
    expect(out[0].weight).toBe(4);
    expect(out[1].weight).toBe(1);
    expect(out[1].settled).toBe(true);
    expect(normalizeChatMemory(undefined)).toEqual([]);
    const many: ChatMemoryItem[] = Array.from({ length: CHAT_MEMORY_CAP + 20 }, (_, i) => ({
      id: `cm-${i}`, owner: "阮白", with: "墨渊", threadId: "th-1", round: i, from: "墨渊", text: "嗯", weight: 1,
    }));
    expect(normalizeChatMemory(many)).toHaveLength(CHAT_MEMORY_CAP);
  });
});

describe("传音 · 个人短期记忆：从 threads 逐句补记", () => {
  it("私聊双方各记一份、对端正确、id 带线程与消息、幂等", () => {
    const threads = [mkThread()];
    const one = syncChatMemoryFromThreads([], threads);
    // m1 24 字 → 权重 2；m2 → 1；两位 owner 各一份
    expect(one).toHaveLength(4);
    const m1 = one.filter((i) => i.id.includes("-m1-"));
    expect(m1.map((i) => i.owner).sort()).toEqual(["墨渊", "阮白"]);
    expect(m1[0].id).toBe("cm-th-1-m1-墨渊".replace("墨渊", m1[0].owner));
    const forBn = one.find((i) => i.owner === "阮白" && i.id.includes("-m1-"))!;
    expect(forBn.with).toBe("墨渊");
    expect(forBn.from).toBe("阮白");
    expect(forBn.weight).toBe(2);
    expect(forBn.round).toBe(3);
    const forMo = one.find((i) => i.owner === "墨渊" && i.id.includes("-m2-"))!;
    expect(forMo.weight).toBe(1);
    expect(forMo.from).toBe("墨渊");
    expect(forMo.with).toBe("阮白");
    // 幂等：再同步不增加
    expect(syncChatMemoryFromThreads(one, threads)).toHaveLength(4);
  });

  it("旧模板线程（听说了…）、没说过话的线程不记；群聊按群名记给每个成员", () => {
    const legacy = mkThread({ id: "th-old", topic: "听说了「花无瑕在藏经阁托人递了句话", messages: [{ id: "m1", from: "墨渊", round: 1, text: "听说了「花无瑕」想弄明白", by: "npc" }] });
    const empty = mkThread({ id: "th-empty", messages: [] });
    const group = mkThread({
      id: "th-g", kind: "group", with: "神宫小群", members: ["阮白", "墨渊", "青鸾"], topic: "群聊",
      messages: [{ id: "g1", from: "青鸾", round: 5, text: "药炉的火我留着了。", by: "npc" }],
    });
    const out = syncChatMemoryFromThreads([], [legacy, empty, group]);
    expect(out.every((i) => i.threadId !== "th-old" && i.threadId !== "th-empty")).toBe(true);
    expect(out).toHaveLength(3);
    expect(out.map((i) => i.owner).sort()).toEqual(["墨渊", "阮白", "青鸾"]);
    expect(out.every((i) => i.with === "神宫小群" && i.from === "青鸾")).toBe(true);
  });
});

describe("传音 · 个人短期记忆：谈长了才落成事件（长期记忆的原料）", () => {
  const items: ChatMemoryItem[] = [
    { id: "a", owner: "阮白", with: "墨渊", threadId: "th-1", round: 3, from: "墨渊", text: "药可还够？", weight: 4 },
    { id: "b", owner: "墨渊", with: "阮白", threadId: "th-1", round: 3, from: "阮白", text: "够的。", weight: 4 },
    { id: "c", owner: "阮白", with: "墨渊", threadId: "th-1", round: 4, from: "墨渊", text: "不够就说，别硬撑。", weight: 4 },
  ];

  it("未到门槛：不落事件、不标 settled", () => {
    const r = settleLongChats({ memory: items, events: [], round: 4, seed: 7, threshold: 13 });
    expect(r.events).toHaveLength(0);
    expect(r.fresh).toEqual([]);
    expect(r.memory.every((i) => !i.settled)).toBe(true);
  });

  it("合计 ≥ 12：落一条 notable 的 talk 经历，双方都是当事人、都知道；条目标 settled，再跑不重复", () => {
    expect(CHAT_THREAD_SETTLE_WEIGHT).toBe(12);
    const r = settleLongChats({ memory: items, events: [], round: 4, seed: 7 });
    expect(r.events).toHaveLength(1);
    const ev = r.events[0];
    expect(ev.kind).toBe("talk");
    expect(ev.weight).toBe("notable");
    expect(ev.round).toBe(4);
    expect(ev.who.sort()).toEqual(["墨渊", "阮白"]);
    expect(ev.knownBy.sort()).toEqual(["墨渊", "阮白"]);
    expect(ev.line).toContain("阮白与墨渊传音长谈（3句）");
    expect(ev.line).toContain("最后说到「不够就说，别硬撑。」");
    expect(r.fresh).toEqual([ev.line]);
    expect(r.memory.every((i) => i.settled === true)).toBe(true);
    const again = settleLongChats({ memory: r.memory, events: r.events, round: 5, seed: 7 });
    expect(again.events).toHaveLength(1);
    expect(again.fresh).toEqual([]);
  });

  it("群聊三方：事件写群名，当事人为全部成员", () => {
    const g: ChatMemoryItem[] = ["阮白", "墨渊", "青鸾"].map((owner) => ({
      id: `g-${owner}`, owner, with: "神宫小群", threadId: "th-g", round: 6, from: "青鸾", text: "今夜都早些歇着吧。", weight: 4,
    }));
    const r = settleLongChats({ memory: g, events: [], round: 6, seed: 1 });
    expect(r.events).toHaveLength(1);
    expect(r.events[0].line).toContain("在「神宫小群」里传音长谈（3句）");
    expect(r.events[0].who.sort()).toEqual(["墨渊", "阮白", "青鸾"]);
  });
});

describe("advanceChatMemory：一句一句记，长了才成事", () => {
  it("几条短话只是短期记忆；累积到阈值才追加一条事件，已有事件保留", () => {
    const pre: NpcEvent[] = [{
      id: "ev-1", line: "阮白到了藏经阁", kind: "move", who: ["阮白"], round: 2, weight: "minor", knownBy: ["阮白"],
    }];
    // 每条 4 分（≥24字 + 重话 + 问号），一条线程累计 12 才落账
    const msgs = Array.from({ length: 3 }, (_, i) => ({
      id: `m${i}`, from: i % 2 ? "墨渊" : "阮白", round: 5, text: `${long24}我答应你？`, by: i % 2 ? "npc" : "player",
    }));
    const thread = mkThread({ messages: msgs });
    expect(normalizeThreads([thread])[0].messages).toHaveLength(3);
    const r = advanceChatMemory({ memory: [], events: pre, threads: [thread], round: 5, seed: 3 });
    expect(r.events).toHaveLength(2); // 原有 + 新落成
    expect(r.events[0].id).toBe("ev-1");
    expect(r.events[1].kind).toBe("talk");
    expect(r.memory.filter((i) => i.threadId === "th-1")).toHaveLength(6);
    expect(r.memory.filter((i) => i.threadId === "th-1").every((i) => i.settled)).toBe(true);
    expect(r.fresh).toHaveLength(1);
  });
});

describe("传音短期记忆：喂给提示词", () => {
  const mem: ChatMemoryItem[] = [
    { id: "1", owner: "墨渊", with: "阮白", threadId: "th-1", round: 3, from: "阮白", text: "药钱我放在桌上了。", weight: 2 },
    { id: "2", owner: "墨渊", with: "阮白", threadId: "th-1", round: 4, from: "墨渊", text: "收到了。", weight: 1, settled: true },
    { id: "3", owner: "青鸾", with: "墨渊", threadId: "th-2", round: 4, from: "青鸾", text: "药可还够？", weight: 2 },
  ];

  it("只取他自己的、可按对象过滤、按 limit 截尾", () => {
    expect(recentChatMemory(mem, "墨渊").map((i) => i.id)).toEqual(["1", "2"]);
    expect(recentChatMemory(mem, "墨渊", { limit: 1 }).map((i) => i.id)).toEqual(["2"]);
    expect(recentChatMemory(mem, "墨渊", { with: "阮白" })).toHaveLength(2);
    expect(recentChatMemory(mem, "墨渊", { with: "青鸾" })).toEqual([]);
    expect(recentChatMemory(mem, "谢长歌")).toEqual([]);
    expect(recentChatMemory(mem, "")).toEqual([]);
  });

  it("没有就不占位；有就带口径（短期记忆、不算定论）与说话方向、已落账标记", () => {
    expect(renderChatMemoryForPrompt([], "墨渊")).toBe("");
    const block = renderChatMemoryForPrompt(mem, "墨渊", { limit: 6 });
    expect(block).toContain("【你最近在传音里说过、听过的话（个人短期记忆）】");
    expect(block).toContain("不算已经发生的大事");
    expect(block).toContain("第3轮 收到阮白说：「药钱我放在桌上了。」");
    expect(block).toContain("第4轮 你说：「收到了。」（已谈长，落进经历）");
    expect(block).not.toContain("药可还够");
  });
});
