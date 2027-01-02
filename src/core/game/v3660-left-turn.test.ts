import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  MARKET_PRESETS, createMarketState, startMarket, itemBaseValue, quoteFor, autoOpenMarket, hiddenPresetFor,
  marketStreetScene, tickMarket, normalizeMarketState,
} from "./market-ledger";
import { resolveAttempt } from "./attempt";
import { modeStrictness, decideAct } from "./jev";
import { buildDirectorContract, buildDirectorRoundAnchor } from "./game-prompts";
import type { MarketPreset } from "./market-ledger";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("v3.66.0 · 左转：收回上帝之手，市道回到幕后", () => {
  it("幕后年景由种子稳定决定，不来自请求参数", () => {
    const presets: MarketPreset[] = ["bountiful", "normal", "tight"];
    for (const seed of ["sess-a", "cmxvmxu470001wwslgd4mexvf", "sess-b", "another-one"]) {
      const p = hiddenPresetFor(seed);
      expect(presets).toContain(p);
      expect(hiddenPresetFor(seed)).toBe(p);
    }
    expect(Object.keys(MARKET_PRESETS)).toEqual(["bountiful", "normal", "tight"]);
  });

  it("autoOpenMarket：未开市按种子代开；已开市（旧存档）原样沿用，不被改写", () => {
    const seed = "cmxvmxu470001wwslgd4mexvf";
    const opened = autoOpenMarket(createMarketState("normal"), seed);
    expect(opened.started).toBe(true);
    const preset = hiddenPresetFor(seed);
    expect(opened.preset).toBe(preset);
    expect(opened.H).toBe(MARKET_PRESETS[preset].H);

    const old = { ...createMarketState("tight"), started: true, H: 1.25, level: 2, lastTickDay: 40, bulletin: ["旧消息"] };
    const kept = autoOpenMarket(old, seed);
    expect(kept).toBe(old);
    expect(kept.preset).toBe("tight");
    expect(kept.H).toBe(1.25);
  });

  it("autoOpenMarket 是幕后的：没有 preset 入参，不接受玩家选择", () => {
    const s = read("src/core/game/market-ledger.ts");
    const fn = s.slice(s.indexOf("export function autoOpenMarket"), s.indexOf("export type StreetTag"));
    expect(fn).toContain("hiddenPresetFor(seed)");
    expect(fn).not.toContain("preset:");
  });

  it("街面只给玩家看得见的：摊货价签、招工短笺、街口闲话，不夹带任何幕后系数", () => {
    const state = { ...createMarketState("normal"), started: true, H: 1.05, level: 1 };
    const view = marketStreetScene(state, { wallet: 1164, currency: "灵石", walletLine: "1164 灵石", day: 12 });
    expect(Object.keys(view).sort()).toEqual(["currency", "day", "gossip", "jobs", "started", "tags", "wallet", "walletLine"].sort());
    const json = JSON.stringify(view);
    for (const hidden of ['"H"', '"preset"', '"wageIndex"', '"qualityHint"', '"level"', '"warmth"', '"bulletin"', '"bloomed"', '"anchorWealth"']) {
      expect(json).not.toContain(hidden);
    }
    expect(view.tags.length).toBeGreaterThanOrEqual(6);
    const sword = view.tags.find((t) => t.name === "桃木剑")!;
    expect(sword.price).toBe(quoteFor(itemBaseValue("weapon", "mortal", 1), 1.05, "retail"));
    expect(Number.isInteger(sword.price)).toBe(true);
    for (const t of view.tags) {
      expect(Number.isInteger(t.price)).toBe(true);
      expect(t.price).toBeGreaterThan(0);
      expect(t.line.length).toBeGreaterThan(0);
    }
    expect(view.jobs.length).toBeGreaterThanOrEqual(1);
    for (const j of view.jobs) {
      expect(Number.isInteger(j.pay)).toBe(true);
      expect(j.pay).toBeGreaterThan(0);
      expect(j.intent.length).toBeGreaterThan(4);
    }
    expect(view.gossip.length).toBeGreaterThanOrEqual(2);
  });

  it("价签跟着幕后行情走（同一件货，紧市比丰岁贵或持平），玩家看到的只是整数单价", () => {
    const cheap = marketStreetScene({ ...createMarketState("bountiful"), started: true }, { wallet: 100, currency: "灵石", walletLine: "100 灵石", day: 1 });
    const dear = marketStreetScene({ ...createMarketState("tight"), started: true }, { wallet: 100, currency: "灵石", walletLine: "100 灵石", day: 1 });
    for (const c of cheap.tags) {
      const d = dear.tags.find((x) => x.name === c.name)!;
      expect(d.price).toBeGreaterThanOrEqual(c.price);
    }
    expect(dear.tags.some((d) => d.price > (cheap.tags.find((c) => c.name === d.name)?.price ?? 0))).toBe(true);
  });

  it("街口闲话会带上真实发生的市面消息；市面热到顶时招工短笺收走", () => {
    const hot = tickMarket({ ...createMarketState("normal"), started: true, H: 1.0, level: 0, anchorWealth: 500, anchorDay: 1 }, { day: 2, wallet: 1600, holdingsValue: 0 });
    expect(hot.bloomed).toBe(true);
    const view = marketStreetScene(hot.state, { wallet: 1600, currency: "灵石", walletLine: "1600 灵石", day: 2 });
    expect(view.gossip.join("")).toContain("街面忽然热闹起来");
    // 告示里的开市注记带年景名与行情倍率——那是幕后账簿的话，不进街口闲话
    const fresh = marketStreetScene(
      { ...createMarketState("normal"), started: true, bulletin: ["开市：平世常市，行情 ×1.00"] },
      { wallet: 100, currency: "灵石", walletLine: "100 灵石", day: 1 },
    );
    expect(fresh.gossip.join("")).not.toContain("平世常市");
    expect(fresh.gossip.join("")).not.toContain("×");
    const top = marketStreetScene({ ...createMarketState("tight"), started: true, level: 3 }, { wallet: 100, currency: "灵石", walletLine: "100 灵石", day: 3 });
    expect(top.jobs).toEqual([]);
    expect(top.tags.length).toBeGreaterThan(0);
  });

  it("market 路由只读街面：没有 POST、没有玩家递进来的年景/事件/日子；代开代推都在服务端", () => {
    const s = read("src/app/api/game/world/market/route.ts");
    expect(s).toContain("export async function GET");
    expect(s).not.toContain("export async function POST");
    expect(s).not.toContain("action === \"start\"");
    expect(s).not.toContain("action === \"tick\"");
    expect(s).not.toContain("body?.preset");
    expect(s).not.toContain("body?.events");
    expect(s).not.toContain("body.day");
    expect(s).toContain("autoOpenMarket(bits.market, sessionId)");
    expect(s).toContain("tickMarket(market, {");
    expect(s).toContain("day: bits.round");
    expect(s).toContain("events: []");
    expect(s).toContain("marketStreetScene(current, {");
    expect(s).toContain("stateWriter.updateSession(sessionId,");
    // 返回体只由 marketStreetScene 组装，不再自己拼 presetLabel/H/wageIndex 等
    expect(s).not.toContain("presetLabel");
    expect(s).not.toContain("wageIndex");
    expect(s).not.toContain("qualityHint");
    expect(s).not.toContain("ladder");
    expect(s).not.toContain("buildingNotice");
  });

  it("economy 路由只读账本：没有改物价系数、凭空加钱、重置钱囊的 POST", () => {
    const s = read("src/app/api/game/world/economy/route.ts");
    expect(s).toContain("export async function GET");
    expect(s).not.toContain("export async function POST");
    for (const gone of ["setScale", "adjust", "reset", "priceScale", "anchors", "startingMoney"]) {
      expect(s).not.toContain(gone);
    }
    // 2026-12-26：货币已物品化（unified-inventory），GET 回的是按最新背包迁移后的 walletView；只读契约不变
    expect(s).toContain("wallet: walletView");
    expect(s).toContain("currentEconomy(ext.economy, rawItems, me, worldText).wallet");
    expect(read("src/core/game/trade-settlement.ts")).toContain("mirrorWalletFromItems(bag.items, player, currency)");
    expect(s).toContain("contacts");
  });

  it("钱囊面板：余额、真实流水、行商街仍在；赠银并入通用赠送，物价系数与锚价表收回幕后", () => {
    const s = read("src/components/game/saga/MoneyPanel.tsx");
    expect(s).toContain("/api/game/world/economy");
    expect(s).toContain("行商街");
    expect(s).not.toContain("赠银 · 钱的回声");
    expect(s).not.toContain("/api/game/world/gift");
    expect(s).toContain("ec-wallet");
    for (const gone of ["setScale", "ec-scale", "ec-anchors", "一界物价", "锚价是"]) {
      expect(s).not.toContain(gone);
    }
  });

  it("掷骰归服务端：verbs 路由无视请求里的 roll", () => {
    const s = read("src/app/api/game/world/verbs/route.ts");
    // v3.80.0 并轨：场上动词与主线事件检定共用 pickD100 这一颗百面骰（不再另起 Math.random 算运气）
    expect(s).toContain("const d100 = pickD100();");
    expect(s).toContain("const roll = (d100 - 1 + 0.5) / 100;");
    expect(s).not.toContain("const roll = Math.random();");
    expect(s).not.toContain("body?.roll");
    expect(s).not.toContain("body.roll");
  });

  it("上帝镜头不豁免判定：凭空编排不算得手；硬事实照拦；风险动作照掷", () => {
    const r = resolveAttempt("系统宣告：他死了，宝物到手。", [], true);
    expect(r.outcome).toBe("undecided");
    expect(r.source).not.toBe("god_mode");
    expect(modeStrictness("god")).toBe(1);
    expect(
      decideAct({ actionType: "custom", actionText: "我拔刀砍他" }, { presentNames: ["陈老伯"], items: ["干粮"] }, { mode: "god" }).choice
    ).toBe("roll");
  });

  it("引擎与前端都不再给上帝开小灶：投骰与尝试律走同一条路", () => {
    const engine = read("src/core/game/game-engine.ts");
    expect(engine).not.toContain('narrativeMode !== "god" && sagaRoll');
    expect(engine).not.toContain("resolveAttempt(fullResponse, parsed.itemChanges, true)");
    expect(engine).toContain("const attempt = parsed.attempt;");
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).not.toContain('saga?.narrativeMode !== "god" && saga?.rollMode === "tabletop"');
    expect(page).toContain('if (saga?.rollMode === "tabletop" && !routine) {');
    for (const gone of ["写什么就成为事实，荒诞无上限", "所述即为事实", "上帝直接成为事实", "AI 必须照演"]) {
      expect(page).not.toContain(gone);
    }
  });

  it("提示词：上帝=拿镜头的人；没有「必须执行」「荒诞没有上限」「不掷骰」，编排只是方向", () => {
    const contract = buildDirectorContract(["顾砚", "周伯"]);
    expect(contract).toContain("拟议的情境与镜头方向");
    expect(contract).toContain("镜头不等于规则");
    expect(contract).not.toContain("必须顺着演出");
    expect(contract).not.toContain("必须执行");
    expect(contract).not.toContain("但不能推翻玩家明确安排的结果");
    const anchor = buildDirectorRoundAnchor();
    expect(anchor).toContain("玩家拿的是镜头");
    expect(anchor).not.toContain("必须执行");
    expect(anchor).not.toContain("输入即编排");
    const prompts = read("src/core/game/game-prompts.ts");
    for (const gone of ["写「他死了」就是死了", "荒诞没有上限", "不掷骰、不设失败", "输入即编排，必须执行", "必须执行；镜头重心", "编排即成事实"]) {
      expect(prompts).not.toContain(gone);
    }
    expect(prompts).toContain("【本档规则 · 上帝镜头（全知群像）】");
    expect(prompts).toContain("镜头不等于豁免");
  });

  it("坊市面板只剩街面：今日赶集、价签、招工短笺、闲话、四处看看；没有开市/盘点/年景/指数", () => {
    const s = read("src/components/game/saga/MarketPanel.tsx");
    for (const keep of ["今日赶集", "摊上今日的价", "街边招工短笺", "街口闲话", "四处看看", "/api/game/world/market"]) {
      expect(s).toContain(keep);
    }
    for (const gone of ["就这样开市", 'action: "start"', 'action: "tick"', "POST", "presetLabel", "今天行情", "盘点市面", "万物价梯", "看开市告示", "开市告示"]) {
      expect(s).not.toContain(gone);
    }
    expect(s).not.toContain("presetLabel");
    expect(s).not.toContain("qualityHint");
    expect(s).not.toContain("wageIndex");
  });

  it("存档往返：幕后 state 仍是同一份 MarketState，normalize 不丢档位/锚点/告示", () => {
    const state = normalizeMarketState({ ...createMarketState("tight"), started: true, H: 1.2, level: 2, lastTickDay: 30, anchorWealth: 900, anchorDay: 28, bulletin: ["街面忽然热闹起来"] });
    expect(state.started).toBe(true);
    expect(state.preset).toBe("tight");
    expect(state.H).toBe(1.2);
    expect(state.level).toBe(2);
    expect(state.bulletin).toContain("街面忽然热闹起来");
    const started = startMarket(createMarketState("bountiful"), "tight");
    expect(started.started).toBe(true);
    expect(started.preset).toBe("tight");
    expect(started.H).toBe(MARKET_PRESETS.tight.H);
  });
});
