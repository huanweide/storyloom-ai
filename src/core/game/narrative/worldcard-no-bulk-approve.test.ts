import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { approvedCards, registerCard } from "./worldcard";
import { pickSagaLore } from "../lore-source";
import type { SagaWorldCard } from "./types";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

describe("架构守卫：世界卡默认生效，禁止退回「全确认」门槛", () => {
  it("WorldWorkbench 与 NarrativePanels 均不得再出现「全确认」按钮或 bulkApprove 触发", () => {
    for (const file of [
      "src/components/game/saga/WorldWorkbench.tsx",
      "src/components/game/saga/NarrativePanels.tsx",
    ]) {
      const src = read(file);
      expect(src, `${file} 不应再出现「全确认」按钮`).not.toMatch(/全确认\s*[（(]/);
      expect(src, `${file} 不应再调用 bulkApprove`).not.toContain('action: "bulkApprove"');
    }
  });

  it("registerCard 默认即 approved 生效，不依赖用户手动确认", () => {
    const r = registerCard([], {
      title: "临江渡铁律",
      category: "law",
      source: "entity",
      round: 1,
    });
    expect(r.added?.reviewStatus).toBe("approved");
    expect(approvedCards(r.cards).map((c) => c.title)).toEqual(["临江渡铁律"]);
  });

  it("老存档 pending 卡只要未停用即生效；enabled=false 仍可正常停用", () => {
    const cards: SagaWorldCard[] = [
      {
        id: "old_pending",
        title: "旧待审常驻卡",
        category: "law",
        keys: ["旧待审"],
        content: "未停用就必须生效。",
        depth: 2,
        enabled: true,
        reviewStatus: "pending",
        createdRound: 1,
        source: "entity",
      },
      {
        id: "disabled_card",
        title: "已停用卡",
        category: "law",
        keys: ["已停用"],
        content: "用户明确停用，不可注入。",
        depth: 2,
        enabled: false,
        reviewStatus: "approved",
        createdRound: 1,
        source: "player",
      },
    ];
    expect(approvedCards(cards).map((c) => c.title)).toEqual(["旧待审常驻卡"]);
    expect(pickSagaLore(cards, [], "任意输入").cards.map((c) => c.title)).toEqual(["旧待审常驻卡"]);
  });
});
