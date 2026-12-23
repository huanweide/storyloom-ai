import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  GIFT_TIER_LABEL,
  buildGiftPrompt,
  giftAmountWarn,
  giftEventLine,
  giftTier,
  parseGiftAmount,
  parseGiftReaction,
  stockGiftReaction,
  warmthLine,
} from "./gift";

describe("v3.50.0 · 赠银 · 钱的回声", () => {
  it("档位按物价系数换算：零钱 / 一份人情 / 重礼 / 豪掷", () => {
    expect(giftTier(20, 1).id).toBe("coin");
    expect(giftTier(50, 1).id).toBe("favor");
    expect(giftTier(299, 1).id).toBe("favor");
    expect(giftTier(300, 1).id).toBe("heavy");
    expect(giftTier(3000, 1).id).toBe("lavish");
    expect(GIFT_TIER_LABEL.lavish).toBe("豪掷");
    // 物价翻倍：门槛也翻倍
    expect(giftTier(80, 2).id).toBe("coin");
    expect(giftTier(100, 2).id).toBe("favor");
    expect(giftTier(600, 2).id).toBe("heavy");
    expect(giftTier(6000, 2).id).toBe("lavish");
    // 清苦之地：门槛减半
    expect(giftTier(300, 0.5).id).toBe("heavy");
    expect(giftTier(1500, 0.5).id).toBe("lavish");
    // 非法系数按 1
    expect(giftTier(300, 0).id).toBe("heavy");
    expect(giftTier(300, NaN).id).toBe("heavy");
  });

  it("parseGiftAmount：只收正整数，向下取整，封顶", () => {
    expect(parseGiftAmount(120)).toBe(120);
    expect(parseGiftAmount("120")).toBe(120);
    expect(parseGiftAmount("1,200")).toBe(1200);
    expect(parseGiftAmount(12.9)).toBe(12);
    expect(parseGiftAmount(-5)).toBe(0);
    expect(parseGiftAmount("abc")).toBe(0);
    expect(parseGiftAmount("")).toBe(0);
    expect(parseGiftAmount(999999999)).toBe(9999999);
  });

  it("giftAmountWarn：先填数目 / 钱不够 / 全副身家 / 正常", () => {
    expect(giftAmountWarn(0, 500)).toContain("数目");
    expect(giftAmountWarn(600, 500)).toContain("钱不够");
    expect(giftAmountWarn(500, 500)).toContain("全部");
    expect(giftAmountWarn(50, 500)).toBeNull();
  });

  it("parseGiftReaction：合法 JSON → 收下 + warmth + 情绪", () => {
    const r = parseGiftReaction('{"npcSay":"……收下了。","npcBody":"她把钱拢进袖里。","mood":"受宠若惊","accepted":true,"warmth":3}');
    expect(r).not.toBeNull();
    expect(r!.accepted).toBe(true);
    expect(r!.warmth).toBe(3);
    expect(r!.mood).toBe("受宠若惊");
    expect(r!.npcSay).toBe("……收下了。");
  });

  it("parseGiftReaction：宽容围栏 / 前后废话 / 字符串 accepted", () => {
    const fenced = parseGiftReaction('好的：\n```json\n{"npcSay":"我不要。","npcBody":"她把钱推回去。","mood":"不为所动","accepted":"false","warmth":-2}\n```');
    expect(fenced).not.toBeNull();
    expect(fenced!.accepted).toBe(false);
    expect(fenced!.warmth).toBe(-2);
  });

  it("parseGiftReaction：warmth 夹取与缺省", () => {
    const hi = parseGiftReaction('{"npcSay":"好。","accepted":true,"warmth":99}');
    expect(hi!.warmth).toBe(8);
    const lo = parseGiftReaction('{"npcSay":"好。","accepted":false,"warmth":-99}');
    expect(lo!.warmth).toBe(-6);
    expect(lo!.accepted).toBe(false);
    expect(parseGiftReaction('{"npcSay":"好。","accepted":true}')!.warmth).toBe(2);
    expect(parseGiftReaction('{"npcSay":"不必。","accepted":false}')!.warmth).toBe(0);
  });

  it("parseGiftReaction：坏 JSON / npcSay 为空 → null", () => {
    expect(parseGiftReaction("不是 JSON")).toBeNull();
    expect(parseGiftReaction('{"npcSay":"  ","accepted":true}')).toBeNull();
    expect(parseGiftReaction("")).toBeNull();
  });

  it("stockGiftReaction：保底仍收下、按档给不同的话与心软", () => {
    const coin = stockGiftReaction(giftTier(20, 1), "顾砚");
    const heavy = stockGiftReaction(giftTier(500, 1), "顾砚");
    const lavish = stockGiftReaction(giftTier(5000, 1), "顾砚");
    expect(coin.accepted).toBe(true);
    expect(coin.npcSay.length).toBeGreaterThan(4);
    expect(coin.warmth).toBe(0);
    expect(heavy.warmth).toBe(3);
    expect(lavish.warmth).toBe(5);
    expect(lavish.npcSay).not.toBe(coin.npcSay);
    expect(typeof lavish.npcBody).toBe("string");
  });

  it("giftEventLine：收下记赠予，被拒记被推回来", () => {
    expect(giftEventLine("阮白", "顾砚", 300, "灵石", true)).toBe("阮白赠顾砚 300 灵石");
    expect(giftEventLine("阮白", "顾砚", 300, "灵石", true, "拿去买衣裳")).toBe("阮白赠顾砚 300 灵石（拿去买衣裳）");
    expect(giftEventLine("阮白", "顾砚", 300, "灵石", false, "陪我")).toBe("阮白向顾砚递出 300 灵石（陪我），被推了回来");
  });

  it("warmthLine：按区间给人话，不露裸分", () => {
    expect(warmthLine(8)).toContain("心防");
    expect(warmthLine(4)).toContain("好感");
    expect(warmthLine(1)).toContain("心软");
    expect(warmthLine(0)).toContain("没有改变");
    expect(warmthLine(-1)).toContain("审视");
    expect(warmthLine(-5)).toContain("戒心");
    expect(warmthLine(8)).not.toContain("8");
  });

  it("buildGiftPrompt：把金额、币名、档位、附言、人设、本性、衣着都交给模型", () => {
    const pr = buildGiftPrompt({
      me: "阮白", target: "顾砚", amount: 300, currency: "灵石", tier: giftTier(300, 1),
      note: "拿去买件好看的衣裳穿给我看", persona: "剑尊 · 清冷", tendencyLine: "声望 3（无名之辈）｜本性：纯净",
      bondLabel: "道侣", attireTarget: "顾砚：外袍「玄青长袍」穿好", attireMe: "阮白：外袍「月白罗衫」穿好", round: 3,
    });
    const all = pr.system + "\n" + pr.user;
    expect(all).toContain("顾砚");
    expect(all).toContain("阮白");
    expect(all).toContain("300 灵石");
    expect(all).toContain("重礼");
    expect(all).toContain("拿去买件好看的衣裳穿给我看");
    expect(all).toContain("剑尊 · 清冷");
    expect(all).toContain("纯净");
    expect(all).toContain("道侣");
    expect(all).toContain("玄青长袍");
    expect(all).toContain("月白罗衫");
    expect(pr.system).toContain("accepted");
    expect(pr.system).toContain("warmth");
    expect(pr.system).toContain("不是");
    expect(pr.system).toContain("JSON");
    expect(pr.system).toContain("收下不等于倾心");
  });

  it("buildGiftPrompt：没附言时写『什么也没说』", () => {
    const pr = buildGiftPrompt({ me: "阮白", target: "青鸾", amount: 20, currency: "灵石", tier: giftTier(20, 1) });
    expect(pr.user).toContain("什么也没说");
    expect(pr.user).toContain("零钱");
  });

  it("接线：gift 路由真调模型、收下才扣钱、记 gift 事件、被拒走 minor", () => {
    const route = fs.readFileSync(path.join(process.cwd(), "src/app/api/game/world/gift/route.ts"), "utf8");
    for (const k of [
      "completeText", "buildGiftPrompt", "parseGiftReaction", "stockGiftReaction", "applyMoneyChanges",
      'kind: "gift"', "weight: \"notable\"", "weight: \"minor\"", "mergeExtensions", "normalizeEconomy",
      "playerRelationships", "attireOfSheetGendered", "attireContextLine", "reputeOf", "giftAmountWarn",
      "if (accepted)", "warmthLine",
    ]) expect(route).toContain(k);
    expect(route).toContain("if (target === me)");
    expect(route).toContain("amount > econ.wallet.amount");
  });

  it("接线：v3.67.0 起赠银并入通用「赠送」——钱囊面板不再有独立赠银区", () => {
    const panel = fs.readFileSync(path.join(process.cwd(), "src/components/game/saga/MoneyPanel.tsx"), "utf8");
    for (const gone of ["赠银 · 钱的回声", "/api/game/world/gift", 'aria-label="赠银金额"', "ec-gift-card", "sendGift", "setGiftRes"]) {
      expect(panel).not.toContain(gone);
    }
    // v3.70.0（斯瑞改版）：赠送全部合并成「赠送」交互行为，回到当面互动的交互按钮行里；角色卡旁补充动作条不再另设赠送
    const talk = fs.readFileSync(path.join(process.cwd(), "src/components/game/saga/InteractionTalk.tsx"), "utf8");
    expect(talk).toContain("要送的礼");
    expect(talk).toContain("送出 · 交给正文");
    expect(talk).toContain("SOCIAL_KINDS.map");
    const verb = fs.readFileSync(path.join(process.cwd(), "src/components/game/saga/MarketVerbPanel.tsx"), "utf8");
    expect(verb).toContain("顺着这一步往下");
    expect(verb).not.toContain("添些灵石");
  });

  it("接线：economy GET 返回可赠银的联系人（按情分排序）", () => {
    const route = fs.readFileSync(path.join(process.cwd(), "src/app/api/game/world/economy/route.ts"), "utf8");
    for (const k of ["playerRelationships", "contacts", "characterSheets", "playAsName"]) expect(route).toContain(k);
  });
});
