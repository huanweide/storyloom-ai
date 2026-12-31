import { describe, expect, it } from "vitest";
import {
  appendFacts,
  factsKnownBy,
  factId,
  normalizeFacts,
  noteKnows,
  playerFacts,
  propagateFacts,
  whoKnowsFact,
  type WorldFact,
} from "./world-facts";

function fact(over: Partial<WorldFact> & { text: string }): WorldFact {
  const base: WorldFact = {
    id: factId({ kind: over.kind || "event", round: over.round || 1, text: over.text, place: over.place }),
    round: 1,
    kind: "event",
    weight: "notable",
    scope: "local",
    truth: "true",
    knows: [],
    source: "test",
    ...over,
  };
  return base;
}

describe("世界事实账簿 · 一账", () => {
  it("同一件事写两次只留一条（id 去重），knows 取并集", () => {
    const a = fact({ text: "峨眉山下现出一处洞穴", round: 3, place: "峨眉山", knows: [{ name: "陆砚秋", round: 3, via: "witness", confidence: "certain" }] });
    const b = fact({ text: "峨眉山下现出一处洞穴", round: 3, place: "峨眉山", knows: [{ name: "顾长庚", round: 3, via: "heard", confidence: "rumor", from: "陆砚秋" }] });
    const out = appendFacts(appendFacts([], [a]), [b]);
    expect(out).toHaveLength(1);
    expect(out[0].knows.map((k) => k.name).sort()).toEqual(["顾长庚", "陆砚秋"].sort());
  });

  it("说法被证实：unknown 可被 true/false 覆盖，已定的不翻案", () => {
    const rumor = fact({ kind: "rumor", text: "洞里有一本秘籍", truth: "unknown" });
    const proved = fact({ kind: "rumor", text: "洞里有一本秘籍", truth: "false" });
    const flip = fact({ kind: "rumor", text: "洞里有一本秘籍", truth: "true" });
    const out = appendFacts(appendFacts(appendFacts([], [rumor]), [proved]), [flip]);
    expect(out[0].truth).toBe("false");
  });

  it("global 事隔一天才天下皆知；当天不传（不整批全知）", () => {
    const f = fact({ text: "某宗一夜被血洗", scope: "global", weight: "major", day: 5, round: 2 });
    const people = ["张三", "李四", "王五"];
    const sameDay = propagateFacts([f], { round: 2, day: 5, people });
    expect(whoKnowsFact(sameDay[0])).toHaveLength(0);
    const nextDay = propagateFacts(sameDay, { round: 3, day: 6, people });
    expect(whoKnowsFact(nextDay[0]).map((k) => k.name).sort()).toEqual([...people].sort());
    expect(whoKnowsFact(nextDay[0]).every((k) => k.via === "public" && k.confidence === "rumor")).toBe(true);
  });

  it("faction 只在同势力里扩散；传播幂等（重复推不叠人）", () => {
    const f = fact({ text: "青云宗封山", scope: "faction", factions: ["青云宗"], round: 4, day: 10 });
    const people = ["沈砚秋", "闻照野", "外门散人"];
    const factionOf = { 沈砚秋: "青云宗", 闻照野: "青云宗", 外门散人: "散修" };
    const once = propagateFacts([f], { round: 4, day: 10, people, factionOf });
    const twice = propagateFacts(once, { round: 4, day: 10, people, factionOf });
    expect(whoKnowsFact(once[0]).map((k) => k.name).sort()).toEqual(["沈砚秋", "闻照野"].sort());
    expect(whoKnowsFact(twice[0]).map((k) => k.name).sort()).toEqual(["沈砚秋", "闻照野"].sort());
    expect(whoKnowsFact(twice[0]).every((k) => k.via === "faction" && k.confidence === "certain")).toBe(true);
  });

  it("factsKnownBy：只给此人知道的；certainOnly 过滤掉听说", () => {
    const known = fact({
      text: "后山的洞里有东西",
      round: 3,
      knows: [
        { name: "玩家", round: 3, via: "heard", confidence: "rumor" },
        { name: "陆砚秋", round: 3, via: "witness", confidence: "certain" },
      ],
    });
    const hidden = fact({ text: "没人知道的事", round: 3 });
    const list = [known, hidden];
    expect(factsKnownBy(list, "玩家").map((f) => f.text)).toEqual(["后山的洞里有东西"]);
    expect(factsKnownBy(list, "玩家", { certainOnly: true })).toHaveLength(0);
    expect(factsKnownBy(list, "陆砚秋", { certainOnly: true })).toHaveLength(1);
    expect(factsKnownBy(list, "陌生人")).toHaveLength(0);
  });

  it("noteKnows 补一个人；玩家视图剥掉 source 生成痕迹", () => {
    const f = fact({ text: "古祠里灯亮了", round: 2, source: "model:arc-7" });
    const withHim = noteKnows([f], f.id, { name: "玩家", round: 2, via: "heard" });
    const view = playerFacts(withHim, "玩家");
    expect(view).toHaveLength(1);
    expect(view[0].confidence).toBe("rumor");
    expect("source" in view[0]).toBe(false);
  });

  it("脏数据不许拖垮整本账", () => {
    const list = normalizeFacts([null, {}, { text: "" }, { text: "有效一条", round: 1 }, "垃圾"]);
    expect(list).toHaveLength(1);
    expect(list[0].text).toBe("有效一条");
  });

  it("id 稳定：同输入同 id，文本标点归一后仍同 id", () => {
    const a = factId({ kind: "event", round: 1, text: "山洞塌了。" });
    const b = factId({ kind: "event", round: 1, text: "山洞塌了" });
    expect(a).toBe(b);
  });
});
