/**
 * 「此地人物」指向性红测（2026-12-16 用户令）
 *   1. 此地任务的端到端交互不完整，无对指向性
 *   2. 逻辑不对，确认其有一个此地的人物是此地的
 *
 * 核心：此地人物 = 最近正文出现过的在场者，不是「项目全部角色卡名」。
 */
import { describe, it, expect } from "vitest";
import { deriveHerePeople } from "./here-people";

describe("deriveHerePeople · 此地人物的单一口径", () => {
  const cards = ["终前", "陆沉", "从那封信", "书门", "李尘"];

  it("只列真在场（present）∩ 角色卡，且过人名闸门，排除玩家自己", () => {
    const r = deriveHerePeople({
      presentNames: ["终前", "陆沉", "从那封信", "李尘"],
      hotspotNames: cards,
      playAsName: "李尘",
    });
    // 终前/从那封信是碎片（静态闸门挡）；李尘是玩家自己；只剩陆沉
    expect(r).toEqual(["陆沉"]);
  });

  it("present 为空 → 空列表，不拿全部角色卡冒充「此地人物」", () => {
    const r = deriveHerePeople({
      presentNames: [],
      hotspotNames: cards,
      playAsName: "李尘",
    });
    expect(r).toEqual([]);
  });

  it("present 里有卡外真名也保留（正文点名即可交互，不依赖建卡）", () => {
    const r = deriveHerePeople({
      presentNames: ["克莱恩", "陆沉"],
      hotspotNames: ["陆沉"],
      playAsName: "李尘",
    });
    expect(r).toEqual(["克莱恩", "陆沉"]);
  });
});
