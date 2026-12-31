import { describe, expect, it } from "vitest";
import { appendFacts, factId, normalizeFacts, renderLedgerForPrompt, type WorldFact } from "./world-facts";
import { factsFromKnownEvents } from "./world-facts-adapters";
import type { KnownEvent, WorldEvent } from "./world-events";

function ev(partial: Partial<WorldEvent>): WorldEvent {
  return {
    id: "e1",
    tick: 1,
    round: 3,
    scope: "local",
    place: "落霞镇",
    text: "清河宗一夜被血洗，山门封了。",
    importance: "major",
    knownBy: ["路人甲"],
    source: "test",
    ...partial,
  };
}

function known(event: WorldEvent, awareness: KnownEvent["awareness"]): KnownEvent {
  return { event, awareness };
}

function fact(partial: Partial<WorldFact> & { text: string }): WorldFact {
  return {
    id: partial.id || `wf_${partial.text.length}_${Math.abs([...partial.text].reduce((a, c) => a + c.charCodeAt(0), 0))}`,
    round: 2,
    kind: "event",
    weight: "notable",
    scope: "local",
    truth: "true",
    knows: [],
    source: "test",
    ...partial,
  };
}

describe("世界事实簿 · 渲染与旧账适配", () => {
  it("旧账适配：亲历 / 此处所见 / 听说三种口径一一对应到事实簿知情", () => {
    const k = [
      known(ev({ text: "亲眼所见的事", round: 3 }), "present"),
      known(ev({ id: "e2", text: "到了才知道的事", round: 3 }), "witness"),
      known(ev({ id: "e3", text: "听人说的事", round: 3 }), "heard"),
    ];
    const facts = factsFromKnownEvents(k, { round: 3, player: "阿青" });
    expect(facts).toHaveLength(3);
    const find = (t: string) => facts.find((f) => f.text === t)!;
    expect(find("亲眼所见的事").knows.find((x) => x.name === "阿青")).toMatchObject({ via: "witness", confidence: "certain" });
    expect(find("到了才知道的事").knows.find((x) => x.name === "阿青")).toMatchObject({ via: "read", confidence: "certain" });
    expect(find("听人说的事").knows.find((x) => x.name === "阿青")).toMatchObject({ via: "heard", confidence: "rumor" });
    // 旧账里写明知道的人照旧保留
    expect(find("亲眼所见的事").knows.some((x) => x.name === "路人甲")).toBe(true);
    // 来源是内部字段，不进玩家视图
    expect(find("亲眼所见的事").source).toBe("legacy-world-events");
  });

  it("渲染：按三组口径分组；玩家不知道的事一个字都不出现；隐藏弧没知情就不出现", () => {
    const facts = appendFacts(
      [
        fact({ text: "亲历：擂台旧痕", knows: [{ name: "阿青", round: 2, via: "witness", confidence: "certain" }] }),
        fact({ text: "听说：嵩山论剑", knows: [{ name: "阿青", round: 2, via: "heard", confidence: "rumor" }], place: "嵩山" }),
        fact({ text: "无人知晓的天命", knows: [] }),
      ],
      [],
    );
    const out = renderLedgerForPrompt(facts, "阿青");
    expect(out).toContain("### 亲历");
    expect(out).toContain("### 听说");
    expect(out).toContain("- 〔嵩山〕听说：嵩山论剑");
    expect(out).not.toContain("无人知晓的天命");
    expect(out.indexOf("### 亲历")).toBeLessThan(out.indexOf("### 听说"));
  });

  it("渲染：旧账适配后与事实簿合并，同一件事不重复出现", () => {
    const legacy = factsFromKnownEvents([known(ev({ text: "清河宗覆灭" }), "heard")], { round: 3, player: "阿青" });
    const ledger = [fact({ id: factId({ kind: "event", round: 3, text: "清河宗覆灭", place: "落霞镇" }), text: "清河宗覆灭", round: 3, place: "落霞镇", knows: [] })];
    const merged = appendFacts(normalizeFacts(ledger), legacy);
    // 文本/地点/轮次一致 → 同 id 合并成一条
    expect(merged.filter((f) => f.text === "清河宗覆灭")).toHaveLength(1);
    const out = renderLedgerForPrompt(merged, "阿青");
    expect(out.split("清河宗覆灭").length - 1).toBe(1);
  });

  it("渲染：状态附加行跟着事实走（「此处所见」的后果）", () => {
    const facts = [
      fact({
        text: "清河宗一夜被血洗",
        knows: [{ name: "阿青", round: 3, via: "read", confidence: "certain" }],
        effects: [{ path: "place.清河宗.status", value: "已毁·山门封闭" }],
      }),
    ];
    const out = renderLedgerForPrompt(facts, "阿青");
    expect(out).toContain("### 此处所见");
    expect(out).toContain("清河宗 现状：已毁·山门封闭");
  });

  it("渲染：预算与上限生效，超出丢掉但不炸", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      fact({
        id: `f${i}`,
        text: `第${i}件事`.repeat(12),
        knows: [{ name: "阿青", round: 2, via: "heard", confidence: "rumor" }],
      }),
    );
    const out = renderLedgerForPrompt(many, "阿青", { maxItems: 3, budgetChars: 600 });
    const lines = out.split("\n").filter((l) => l.startsWith("- "));
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(lines.length).toBeGreaterThan(0);
    expect(renderLedgerForPrompt([], "阿青")).toBe("");
  });
});
