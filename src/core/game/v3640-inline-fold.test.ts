import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("v3.64.0 · 来往贴在角色卡旁，分类收着点开才展开", () => {
  it("不再是盖住半屏的传送面板：内嵌抽屉、宽度随抽屉，不用 portal", () => {
    const s = read("src/components/game/saga/MarketVerbPanel.tsx");
    expect(s).not.toContain("createPortal");
    expect(s).not.toContain("document.body");
    expect(s).toContain('className="mv-panel mv-inline mvi"');
    const hub = read("src/components/game/saga/InteractionHub.tsx");
    expect(hub).toContain("<MarketVerbPanel");
    const relay=hub.search(/onIntent=\{\(text\)\s*=>\s*onAct\(text,\s*\{\s*target:\s*activeName\s*\}\)\}/);
    expect(hub.indexOf("<MarketVerbPanel")).toBeLessThan(relay);
  });

  it("顶层分类只有交流 / 来往（行动）/ 恶意（极端）；赠送只在来往中出现", () => {
    const s = read("src/components/game/saga/MarketVerbPanel.tsx");
    expect(s).toContain('const CAT_ORDER = ["交流", "行动", "极端"] as const');
    expect(s).toContain('"行动": "来往"');
    expect(s).not.toContain('"赠送": "赠送"');
    expect(s).toContain('"极端": "恶意"');
    expect(s).toContain('useState<string>("交流")');
    expect(s).toMatch(/setOpenCat\(c\);\s*setPicked\(null\);\s*setActErr\(""\);/);
    expect(s).toContain('aria-selected={openCat === c}');
    expect(s.match(/data-testid="mvi-btn-gift"/g)).toHaveLength(1);
  });

  it("点「恶意」才看得到侵犯等：顶层不直接列极端动词；未到时机本地占位也全灰", () => {
    const s = read("src/components/game/saga/MarketVerbPanel.tsx");
    const labels = s.slice(s.indexOf("const VERB_LABEL"), s.indexOf("const SUBMIT_LABEL"));
    for (const label of ['crossline: "侵犯"', 'gift: "赠送"', 'touch: "抚摸"']) expect(labels).toContain(label);
    const block = s.slice(s.indexOf("const FALLBACK_EXTREME"), s.indexOf("export function MarketVerbPanel"));
    for (const id of ["steal", "threaten", "detain", "crossline"]) expect(block).toContain(`id: "${id}"`);
    expect(block.match(/enabled: false/g)?.length).toBe(4);
    expect(s).toContain("{!v.enabled && v.reason && v.reason !== \"时机未到\" && <small>{v.reason}</small>}");
  });

  it("只有展开的那一组才渲染动词；恶意与来往分开，不在明面一次摊完", () => {
    const s = read("src/components/game/saga/MarketVerbPanel.tsx");
    expect(s).toContain("const activeVerbs = openCat ? verbsFor(openCat) : [];");
    expect(s).toContain("{activeVerbs.map((v) => {");
    expect(s).not.toContain("hasGiftInOpen");
    expect(s).toContain("INLINE_VERBS");
  });

  it("不向玩家露出内心推演：不显示为什么是这一档、记忆列表、档位与数值、提示词原文", () => {
    const s = read("src/components/game/saga/MarketVerbPanel.tsx");
    for (const leak of ["为什么是这一档", "stageWhy.join", "recentFacts.join", "世界记住的", "packet?.stageDesc", "{packet.stage", "修为粗分", "把这一步交给故事演下去", "提示词"]) {
      expect(s).not.toContain(leak);
    }
    expect(s).toContain("顺势往下");
    expect(s).not.toContain("outcome.intent as string}>\n");
  });

  it("v3.65：坊市不再出现在角色卡来往条里——它是右侧书口的独立入口", () => {
    const s = read("src/components/game/saga/MarketVerbPanel.tsx");
    for (const gone of ["/api/game/world/market", "mvi-marketbtn", "就这样开市", "showMarket", "presetPick"]) expect(s).not.toContain(gone);
    const market = read("src/components/game/saga/MarketPanel.tsx");
    expect(market).toContain("/api/game/world/market");
    // v3.66.0 左转：坊市面板只剩玩家看得见的街面
    expect(market).toContain("摊上今日的价");
    expect(market).toContain("街边招工短笺");
    expect(market).toContain("街口闲话");
    expect(market).not.toContain("就这样开市");
    expect(market).not.toContain("各行事工钱");
    expect(market).not.toContain("万物价梯");
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).toContain("<MarketPanel");
    expect(page).toContain('aria-label="打开坊市面板"');
  });

  it("路由放开极端组，让界面按分类收着而不是从数据里抹掉", () => {
    const s = read("src/app/api/game/world/verbs/route.ts");
    expect(s).toContain("dark: true");
    expect(s).not.toContain("dark: false");
    const core = read("src/core/game/verb-core.ts");
    expect(core).toContain('if (g === "极端" && ctx.dark === false) continue;');
  });

  it("CSS：内嵌块宽度 100%、高度自适应、静态定位，不再固定盖左半屏；隐藏推演稿", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain(".mv-panel.mv-inline{position:static!important");
    expect(css).toContain("width:100%!important");
    expect(css).toContain("height:auto!important");
    expect(css).toContain(".ih-preview[hidden]{display:none!important}");
    const s = read("src/components/game/saga/InteractionHub.tsx");
    expect(s).toContain('aria-label="输入提示词"');
    expect(s).not.toMatch(/>\s*输入提示词[^<]*</);
    expect(s).toContain('className="ih-preview" hidden aria-hidden="true"');
    expect(s).toContain("想做些什么（写一句短句也行）");
    expect(s).toContain("就这么说");
  });
});
