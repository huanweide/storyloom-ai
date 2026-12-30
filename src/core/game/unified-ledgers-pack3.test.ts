import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { mergeIntelligenceFeed } from "./world-intelligence";
import { buildUnifiedGrudgeLedger } from "./unified-grudge";
import { normalizeWorldAutoState, advanceWorldAutoEvents } from "./world-auto-events";

const root = path.resolve(__dirname, "../../..");

describe("情报融合 · 恩怨统一账本 · 废除许愿入境（包 3）", () => {
  it("情报融合按圈层分级，严禁泄露玩家未知的绝密奇遇", () => {
    const auto = advanceWorldAutoEvents(normalizeWorldAutoState(undefined), {
      clock: { day: 31, period: 1, clockVersion: 2 },
      existingPortraits: new Map(),
      factions: ["青岚宗", "黑风楼"],
      forceKinds: ["simple_secret", "contested_realm"],
      rng: () => 0.3,
    });
    const secret = auto.state.events.find((e) => e.kind === "simple_secret")!;
    const contested = auto.state.events.find((e) => e.kind === "contested_realm")!;
    // 只标记 contested 被玩家打听到
    contested.knownByPlayer = true;
    secret.knownByPlayer = false;

    const feed = mergeIntelligenceFeed({
      playerName: "阿青",
      worldIntel: [{ id: "i1", claim: "城西当铺深夜收旧玉", source: "酒保", about: "", destination: "城西当铺", verdict: "unverified", value: 20 }],
      tidings: {
        records: [{
          key: "w1", actor: "掌柜", voice: "掌柜", claim: "桃花源区藏着一处钓鱼圣地", place: "茶棚", edges: [
            { from: "掌柜", to: "阿青", voice: "掌柜", said: "桃花源区藏着一处钓鱼圣地" },
          ],
        }],
      },
      itemRumors: [{ name: "古月镜", saidBy: ["散修"], details: ["据说照得出真身"], stage: "whisper" }],
      autoEvents: [secret, contested],
    });

    expect(feed.some((f) => f.claim.includes("钓鱼圣地"))).toBe(true);
    expect(feed.some((f) => f.claim.includes("城西当铺"))).toBe(true);
    expect(feed.some((f) => f.claim.includes("古月镜"))).toBe(true);
    // 已打听到的秘境进入情报簿
    expect(feed.some((f) => f.claim.includes(contested.title))).toBe(true);
    // 未打听到的顺手机密严禁泄露
    expect(feed.some((f) => f.claim.includes(secret.title))).toBe(false);
    // 每条都有知情圈层分级
    expect(feed.every((f) => ["public", "rumor", "inner", "secret"].includes(f.circle))).toBe(true);
  });

  it("恩怨统一账本合并因果账、仇恨历史与已知暗流，不泄露未知暗谋", () => {
    const unified = buildUnifiedGrudgeLedger({
      playerName: "阿青",
      promises: [{ id: "p1", by: "阿青", to: "沈知微", what: "归还玉簪", madeRound: 1, dueRound: 5, status: "open", condition: { round: 5 }, knownBy: ["阿青", "沈知微"] }],
      events: [{ id: "e1", kind: "help", who: ["沈知微", "阿青"], round: 2, weight: "notable", line: "沈知微替阿青解围", knownBy: ["阿青", "沈知微"] }],
      hatredRows: [{ name: "赵屠", hatred: 45, reasons: [{ round: 3, delta: 45, reason: "当街起了冲突" }] }],
      plots: [
        // 玩家未知的暗谋：严禁暴露
        { id: "pl-secret", owner: "黑袍人", allies: [], target: "阿青", goal: "暗夜下毒", status: "lurking", progress: 20, createdRound: 1, lastRound: 1 },
        // 快收网且已有风声的暗流：可入统一账本
        { id: "pl-known", owner: "赵屠", allies: [], target: "阿青", goal: "堵巷截人", status: "closing_in", progress: 80, createdRound: 2, lastRound: 4, note: "巷口已见人盯梢" },
      ],
    });
    expect(unified.some((x) => x.sourceKind === "karma" && x.title.includes("归还玉簪"))).toBe(true);
    expect(unified.some((x) => x.sourceKind === "hatred" && x.counterparty === "赵屠")).toBe(true);
    expect(unified.some((x) => x.sourceKind === "plot" && x.title.includes("堵巷截人"))).toBe(true);
    expect(unified.some((x) => x.title.includes("暗夜下毒"))).toBe(false);
  });

  it("LivingScene 彻底移除许愿入境输入框与另寻去处表单，encounter 路由禁绝无依据许愿直达", () => {
    const living = fs.readFileSync(path.join(root, "src/components/game/saga/LivingScene.tsx"), "utf8");
    expect(living).not.toContain("想去怎样的地方");
    expect(living).not.toContain("另寻去处");
    expect(living).not.toContain('void run("create")');
    expect(living).not.toContain('move("add")');

    const route = fs.readFileSync(path.join(root, "src/app/api/game/world/encounter/route.ts"), "utf8");
    expect(route).toContain("无此去路");
    expect(route).toContain("status: 403");
  });
});
