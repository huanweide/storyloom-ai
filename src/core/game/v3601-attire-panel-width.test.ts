import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const css = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");

/** 取某个最外层规则块（选择器 + 第一个 {…}），用来说明「这条样式真的在」 */
function ruleAt(selector: string): string {
  const i = css.indexOf(selector);
  if (i < 0) return "";
  const start = css.indexOf("{", i);
  const end = css.indexOf("}", start);
  return start >= 0 && end > start ? css.slice(start + 1, end) : "";
}

describe("v3.60.1 · 衣装面板收窄，不再挡死右侧互动抽屉", () => {
  it("面板宽度让出右侧互动抽屉：抽屉宽 440 + 右距 56 + 4px 缝 = 500px", () => {
    const drawer = ruleAt(".ih-drawer");
    const drawerW = Number(drawer.match(/width:\s*(\d+)px/)?.[1] || 0);
    const drawerRight = Number(drawer.match(/right:\s*(\d+)px/)?.[1] || 0);
    expect(drawerW).toBe(440);
    expect(drawerRight).toBe(56);
    const reserve = drawerW + drawerRight + 4;
    expect(reserve).toBe(500);

    const wide = css.match(/\.di-panel\.at-panel\.at-wide\{[^}]*\}/)?.[0] || "";
    expect(wide).toContain(`width:min(940px,calc(100vw - ${reserve}px))!important`);
    // 旧版 1180 宽 / 97vw 会把 1440 屏上的抽屉（x=944 起）整块盖住
    expect(wide).not.toContain("min(1180px,97vw)");
    expect(wide).not.toContain("97vw");
  });

  it("1440 屏：面板右缘 940 小于抽屉左缘 944，整条抽屉都露出来", () => {
    const wide = css.match(/\.di-panel\.at-panel\.at-wide\{[^}]*\}/)?.[0] || "";
    const m = wide.match(/width:min\((\d+)px,calc\(100vw - (\d+)px\)\)/);
    expect(m).not.toBeNull();
    const panelMax = Number(m![1]);
    const reserve = Number(m![2]);
    const vw = 1440;
    const panelRight = Math.min(panelMax, vw - reserve);
    const drawerLeft = vw - 56 - 440;
    expect(panelRight).toBe(940);
    expect(drawerLeft).toBe(944);
    expect(panelRight).toBeLessThan(drawerLeft);
  });

  it("窄屏放不下并排（≤1100）时整块铺开，并把纸娃娃栏收窄避免内容被挤成一条", () => {
    expect(css).toMatch(/@media\s*\(max-width:1100px\)\s*\{\s*\.di-panel\.at-panel\.at-wide\{width:min\(940px,100vw\)!important\}\s*\}/);
    expect(css).toMatch(/@media\s*\(max-width:1180px\)\s*\{\s*\.at-wide \.at-body\{grid-template-columns:230px minmax\(0,1fr\);gap:14px\}\s*\.at-wide \.at-doll\{max-width:230px\}\s*\}/);
  });
});
