// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { fireEvent, render, screen, waitFor as waitForCount } from "@testing-library/react";
import { HomeHero } from "./home-hero";

/**
 * 首页 Hero 的唯一结构（2026-12-12 用户令）：
 * 「不是一个孤立的渲染结构，整体是一个风格的产物」——不许再做两套，
 * 也不许给每个主题各配一份。
 *
 * 钉死的不变量：
 *   1) 全站只有一套 Hero，且只有它一个 h1；
 *   2) 终端在那个位置上，两颗门的入口文字仍在（删旧布局不能顺手删功能）；
 *   3) 组件不接受 theme 参数——配色必须来自主题令牌，而不是分支。
 */
describe("首页 Hero：一套结构，所有主题共用", () => {
  it("只有一个 h1，且标题分两句", () => {
    const { container } = render(<HomeHero />);
    const h1 = container.querySelectorAll("h1");
    expect(h1).toHaveLength(1);
    expect(container.querySelector(".yb-dial, .yb-knob, .yb-bars")).toBeNull();
    expect(h1[0].textContent).toContain("一念成书");
    expect(h1[0].textContent).toContain("一步入梦");
  });

  it("终端显示最近在写的那本书，点开能继续", () => {
    render(
      <HomeHero
        recent={{
          title: "青崖纪",
          chapters: 43,
          characters: 6,
          lore: 99,
          updatedLabel: "3 分钟前",
          href: "/workspace/p1",
        }}
      />,
    );
    expect(screen.getByText("继续写 →")).toBeTruthy();
    expect(screen.getByText("青崖纪")).toBeTruthy();
    expect(screen.getByText(/3 分钟前/)).toBeTruthy();
    const link = screen.getByRole("link", { name: /青崖纪/ });
    expect(link.getAttribute("href")).toBe("/workspace/p1");
    expect(link.getAttribute("aria-label")).toContain("点击打开作品");
  });

  it("最近动过的是游戏世界时，终端切游戏措辞并进游戏本（2026-12-31 用户令）", () => {
    render(
      <HomeHero
        recent={{
          title: "雾锁长街",
          chapters: 7,
          characters: 0,
          lore: 0,
          updatedLabel: "1 小时前",
          href: "/gamesaga/g1",
          kind: "game",
          playAs: "沈砚",
        }}
      />,
    );
    // 措辞随内容种类走：玩世界不叫「写」
    expect(screen.getByText("雾锁长街")).toBeTruthy();
    expect(screen.getByText(/最近在玩/)).toBeTruthy();
    expect(screen.getByText(/扮演/)).toBeTruthy();
    expect(screen.queryByText(/最近在写/)).toBeNull();
    expect(screen.getByText("继续 →")).toBeTruthy();
    // 点整张卡直接进这局世界
    const link = screen.getByRole("link", { name: /雾锁长街/ });
    expect(link.getAttribute("href")).toBe("/gamesaga/g1");
  });

  it("没有项目时显示空书架，也还能点进创作", () => {
    render(<HomeHero />);
    const link = screen.getByRole("link", { name: /第一部作品/ });
    expect(link.getAttribute("href")).toBe("/explore");
  });

  it("两条路的入口没丢", () => {
    render(<HomeHero />);
    expect(screen.getByText("写成一本书")).toBeTruthy();
    expect(screen.getByText("走进一个世界")).toBeTruthy();
  });

  it("只展示书架和游戏存档的实际数量", async () => {
    render(<HomeHero games={7} novels={12} />);
    expect(screen.queryByText(/300 万字|99.2%/)).toBeNull();
    await waitForCount(() => {
      expect(screen.getByText(/游戏存档/).textContent).toContain("7");
      expect(screen.getByText(/书架作品/).textContent).toContain("12");
    }, { timeout: 4500 });
  });

  it("真实指针事件 → 卡片姿态变量被写（接线层）", async () => {
    render(<HomeHero />);
    const term = screen.getByRole("link", { name: /第一部作品/ });
    term.getBoundingClientRect = () =>
      ({ left: 100, top: 200, width: 640, height: 300, right: 740, bottom: 500, x: 100, y: 200, toJSON: () => ({}) }) as DOMRect;

    document.dispatchEvent(new MouseEvent("pointermove", { clientX: 700, clientY: 350, bubbles: true }));
    await new Promise((r) => setTimeout(r, 500));

    // 驱动写的是 CSS 变量；这里只验证"接线通了"，数值精度由 tilt-driver.test.ts 负责
    const deg = term.style.getPropertyValue("--yb-deg");
    expect(deg).toMatch(/^-?[\d.]+deg$/);
    expect(Math.abs(parseFloat(deg))).toBeGreaterThan(10);
    expect(parseFloat(term.style.getPropertyValue("--yb-lift"))).toBeGreaterThan(5);
  });
  it("没有第二套 Hero 的残留", () => {
    const { container } = render(<HomeHero />);
    expect(container.querySelector(".nf-hero-legacy")).toBeNull();
  });
});
