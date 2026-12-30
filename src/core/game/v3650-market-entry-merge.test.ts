import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const page = () => read("src/app/gamesaga/[sagaId]/page.tsx");
const marketPanel = () => read("src/components/game/saga/MarketPanel.tsx");
const verbPanel = () => read("src/components/game/saga/MarketVerbPanel.tsx");

describe("v3.65.0 · 坊市独立入口、纪事合并、角色卡只留精挑的补充", () => {
  it("坊市是右侧书口的独立入口，排在纪事（原家事/心事）上方，且有独立面板", () => {
    const p = page();
    const market = p.indexOf('aria-label="打开坊市面板"');
    const chronicle = p.indexOf('aria-label="打开纪事面板"');
    const spirit = p.indexOf('aria-label="打开或关闭织梦人"');
    expect(market).toBeGreaterThan(0);
    expect(chronicle).toBeGreaterThan(market);
    expect(spirit).toBeGreaterThan(chronicle);
    expect(p).toContain("zm-edge-btn-market");
    expect(p).toContain("zm-edge-btn-chronicle");
    expect(p).toContain("import { MarketPanel }");
    expect(p).toContain("<TownSandbox");
    expect(p).not.toContain('initialVenue="market"');
    expect(p).toContain("<MarketPanel sessionId={sessionId}");
  });

  it("坊市只在独立入口出现：角色卡来往条与互动抽屉里都不再有坊市、行情、开市、工钱", () => {
    const v = verbPanel();
    for (const gone of ["坊市", "行情", "开市", "工钱", "价梯", "/api/game/world/market", "MarketView", "presetPick"]) {
      expect(v).not.toContain(gone);
    }
    const hub = read("src/components/game/saga/InteractionHub.tsx");
    expect(hub).not.toContain("MarketPanel");
    expect(hub).not.toContain("marketOpen");
    expect(hub).not.toContain("坊市");
    expect(hub).not.toContain("市道");
  });

  it("独立坊市面板（v3.66 左转）：只给摊货价签、招工短笺、街口闲话——没有年景、开市、行情、工钱指数、盘点", () => {
    const m = marketPanel();
    expect(m).toContain('data-testid="market-panel"');
    expect(m).toContain("/api/game/world/market");
    expect(m).toContain("摊上今日的价");
    expect(m).toContain("街边招工短笺");
    expect(m).toContain("街口闲话");
    for (const gone of ['action: "start"', 'action: "tick"', "就这样开市", "年景一经选定即锁卷", "今日行情", "工钱指数", "新货成色", "各行事工钱", "万物价梯", "盘点市面", "看开市告示"]) {
      expect(m).not.toContain(gone);
    }
  });

  it("心事与家事合并成「纪事」一个模块：一枚入口、一扇弹窗、页内两枚分页", () => {
    const p = page();
    expect(p).not.toContain("playbookOpen");
    expect(p).not.toContain("打开家事面板");
    expect(p).not.toContain("打开心事面板");
    expect(p).toContain('labelledBy="chronicle-modal-title"');
    expect(p).toContain('id="chronicle-modal-title"');
    expect(p).toContain("<Icon name=\"bookmarked\" size={17} /> 纪事");
    expect(p).toContain('className="ch-tabs" role="tablist" aria-label="纪事分类"');
    expect(p).toContain(">家事</button>");
    expect(p).toContain(">心事</button>");
    expect(p).toContain('chronicleTab === "family" ? (');
    expect(p).toContain("<FamilyPanel");
    expect(p).toContain("<PlaybookPanel");
    expect(p.indexOf("<FamilyPanel")).toBeLessThan(p.indexOf("<PlaybookPanel"));
    // 只保留一扇纪事 Modal：一个开关心事、家事共用
    expect(p.match(/labelledBy="chronicle-modal-title"/g)?.length).toBe(1);
  });

  it("角色卡内的交互按键：v3.67.0 起赠送也并入这里，由后端 LLM 当场回话", () => {
    const v = verbPanel();
    expect(v).toContain("export const INLINE_VERBS");
    for (const k of ['"look"', '"ask"', '"gift"', '"touch"', '"invite"', '"steal"', '"threaten"', '"detain"', '"crossline"']) expect(v).toContain(k);
    expect(v).not.toContain("点一下，对方当场回应");
    expect(v).toContain('className="mvi-say"');
    expect(v).toContain("mvi-outcome");
    // 对话、交易和赠送共用内嵌面板，回到正文走同一入口。
    const hub = read("src/components/game/saga/InteractionHub.tsx");
    expect(hub).toContain("<MarketVerbPanel");
    expect(hub).toMatch(/onIntent=\{\(text\)\s*=>\s*onAct\(text,\s*\{\s*target:\s*activeName\s*\}\)\}/);
    expect(hub).not.toContain("<InteractionTalk");
    expect(hub).toContain('aria-label="输入提示词"');
    expect(hub).not.toContain("mv-open-btn");
  });

  it("样式与口径：纪事分页、坊市面板各有独立暖纸样式与窄屏回退", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain(".ch-tabs{");
    expect(css).toContain(".ch-tab.is-on{");
    expect(css).toContain(".mk-root{");
    expect(css).toContain(".mk-tags{");
    expect(css).toContain(".mk-job{");
    expect(css).toContain(".mk-gossip{");
    expect(css).toContain("@media (max-width:720px){");
    expect(css).toContain(".mk-tags{grid-template-columns:1fr}");
    expect(css).not.toContain(".mk-preset.is-on{");
    expect(css).not.toContain(".mk-stats{");
    expect(verbPanel()).toContain("mvi-catbar");
    expect(css).toContain(".mvi-catbar{");
  });
});
