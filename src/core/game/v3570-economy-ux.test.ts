import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createShop, generateIncoming, buyIncoming, setPrice, putOnShelf, grantDiscount, sellToCustomer } from "./shop-core";
import { warmthLine } from "./gift";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

describe("v3.57.0 · 经济面板 tdd-plus 验收修复", () => {
  it("面板分段用实底、选中联系人悬停仍可读（对比度回归）", () => {
    const css = read("src/app/globals.css");
    const hover = css.indexOf(".ec-contact-chip:hover:not(:disabled)");
    const onHover = css.indexOf(".ec-contact-chip.is-on:hover:not(:disabled)");
    expect(hover).toBeGreaterThan(-1);
    expect(onHover).toBeGreaterThan(hover);
    expect(css).toContain(".ec-sec{background:#fffaf0}");
    expect(css).toContain(".ec-gift{background:#fdf6ea}");
    expect(css).toContain("background:#8a2f23;border-color:#8a2f23;color:#fffaf0");
  });

  it("同名物品不再撞 key：互动「使用物品」下拉与交易背包列表都用名字+序号", () => {
    const hub = read("src/components/game/saga/InteractionHub.tsx");
    expect(hub).toContain(".map((it, idx) => (");
    expect(hub).toContain("key={`${it.name}-${idx}`}");
    const tb = read("src/components/game/saga/TradeBoard.tsx");
    expect(tb).toContain("shown.map((it, idx) =>");
    expect(tb).toContain("<li key={`${it.name}-${idx}`} className=\"tt-li\">");
  });

  it("行商店铺补上卖出闭环：货架行有「卖 1 件」按钮，POST sell 走 sellToCustomer 并把主角分成记入钱包", () => {
    const panel = read("src/components/game/saga/MoneyPanel.tsx");
    expect(panel).toContain('action: "sell"');
    expect(panel).toContain("ec-sell-btn");
    expect(panel).toContain("卖 1 件");
    const route = read("src/app/api/game/world/shop/route.ts");
    for (const k of ["sellToCustomer", 'action === "sell"', "res.playerShare", "售出 ${name}", "applyMoneyChanges(econ.wallet"]) expect(route).toContain(k);
  });

  it("卖出结算：八折特惠下 88 定价的一份货营收 70.4、自营进账 70；无货时卖不出", () => {
    const shop0 = createShop({ id: "s_t", name: "验收铺", owner: "阮白", chapter: 1, share: 1 });
    const inc = generateIncoming(3, 10)[0];
    const bought = buyIncoming(shop0, inc, 2);
    expect(bought.ok).toBe(true);
    const priced = setPrice(bought.shop!, inc.name, 88);
    const shelved = putOnShelf(priced, inc.name, 2);
    expect(shelved.ok).toBe(true);
    const disc = grantDiscount(shelved.shop!, 0.8, 1);
    const sold = sellToCustomer(disc, inc.name, 1, 1);
    expect(sold.ok).toBe(true);
    expect(Math.round(sold.revenue * 10) / 10).toBe(70.4);
    expect(Math.round(sold.playerShare)).toBe(70);
    expect(Math.round(sold.storeShare)).toBe(0);
    const noneleft = sellToCustomer(sold.shop, inc.name, 99, 1);
    expect(noneleft.ok).toBe(false);
  });

  it("赠银被拒且 warmth>0：不再写「心软」这种与「略有愠意」打架的话；带 accepted=false 分支", () => {
    const route = read("src/app/api/game/world/gift/route.ts");
    expect(route).toContain("warmthLine(reaction.warmth, reaction.accepted)");
    expect(warmthLine(2, false)).toContain("钱被推了回来");
    expect(warmthLine(2, false)).not.toContain("心软");
    expect(warmthLine(4, false)).toContain("记下了");
    expect(warmthLine(8, false)).toContain("心防");
    expect(warmthLine(2, true)).toContain("心软");
    expect(warmthLine(-2, false)).toContain("审视");
  });

  it("钱囊面板打开时收起全站音乐圆钮，避免压在店铺标题上", () => {
    const panel = read("src/components/game/saga/MoneyPanel.tsx");
    expect(panel).toContain('document.body.classList.add("ec-panel-open")');
    expect(panel).toContain('document.body.classList.remove("ec-panel-open")');
    const css = read("src/app/globals.css");
    expect(css).toContain("body.ec-panel-open .nv-gbar-dock{display:none!important}");
  });

  it("钱囊面板不再对玩家提「模型」；联系人名分用中文（vow→道侣 / 生死之交、acquaintance→相识）", () => {
    const panel = read("src/components/game/saga/MoneyPanel.tsx");
    expect(panel).not.toContain("模型随口报的价");
    // v3.66.0 左转：锚价表与物价系数整块收回幕后，面板不再解释它们
    expect(panel).not.toContain("一界物价");
    const route = read("src/app/api/game/world/economy/route.ts");
    expect(route).toContain("BOND_STAGE_LABEL[row.stage as BondStage]");
    expect(route).not.toContain("bond: row?.stage ? String(row.stage)");
  });
});
