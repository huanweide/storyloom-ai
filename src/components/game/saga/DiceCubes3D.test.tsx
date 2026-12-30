// @vitest-environment jsdom
/**
 * v3.32 骰子升级 · 组件测试（jsdom 没有 WebGL → 正好验证降级路径）：
 *  · 翻滚 / 落定两态：可访问文字、data-state / data-tone、两枚骰子的读数
 *  · d100=100 → 00；5 → 0/5；未传 successRate 只分 金区 / 大凶 / 中性；传了才分 成功 / 失败
 *  · 降级 DOM 骰：翻滚时数字快闪、落定后定格到 props 的结果（绝不自己掷点）
 *  · prefers-reduced-motion 下仍能渲染、结果不丢
 *  · 源码接线回归：不再用弃用的 PCFSoftShadowMap、用真 d10 几何 + 姿态换算、样式内联注入
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, cleanup, waitFor, act } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DiceCubes3D } from "./DiceCubes3D";

beforeEach(() => {
  // jsdom 没有 WebGL：让 canvas.getContext 直接返回 null（顺带静音 jsdom 的 "Not implemented" 噪音）
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const digitsOf = (container: HTMLElement) =>
  Array.from(container.querySelectorAll(".dp-fdigit")).map((el) => el.textContent);

async function renderFallback(props: { rolling: boolean; d100: number; successRate?: number }) {
  const utils = render(<DiceCubes3D {...props} />);
  await waitFor(() => expect(utils.container.querySelector(".dp-fallback")).not.toBeNull());
  return utils;
}

describe("DiceCubes3D · 翻滚与落定（DOM 降级路径）", () => {
  it("翻滚中：role=img 读作「骰子正在骰盘里翻滚」，不泄漏点数；两枚骰子都是 is-rolling", async () => {
    const { container, getByRole } = await renderFallback({ rolling: true, d100: 0 });
    const root = getByRole("img");
    expect(root.getAttribute("aria-label")).toBe("骰子正在骰盘里翻滚");
    expect(root.getAttribute("data-state")).toBe("rolling");
    expect(root.getAttribute("data-tone")).toBe("neutral");
    expect(container.querySelectorAll(".dp-fdie.is-rolling")).toHaveLength(2);
    expect(container.querySelectorAll(".dp-fdie.is-settled")).toHaveLength(0);
    const labels = Array.from(container.querySelectorAll(".dp-labels span")).map((s) => s.textContent);
    expect(labels).toEqual(["十位", "个位"]);
  });

  it("落定 47：十位骰 4、个位骰 7，data-state=settled，两枚骰子 is-settled", async () => {
    const { container, getByRole, rerender } = await renderFallback({ rolling: true, d100: 0 });
    rerender(<DiceCubes3D rolling={false} d100={47} />);
    const root = getByRole("img");
    expect(root.getAttribute("aria-label")).toBe("骰子已落定：十位骰 4，个位骰 7");
    expect(root.getAttribute("data-state")).toBe("settled");
    expect(root.getAttribute("data-tone")).toBe("neutral");
    expect(digitsOf(container)).toEqual(["4", "7"]);
    expect(container.querySelectorAll(".dp-fdie.is-settled")).toHaveLength(2);
    expect(container.querySelectorAll(".dp-fdie.is-rolling")).toHaveLength(0);
  });

  it("落定 5 → 0 / 5；100 → 0 / 0 且注明「00 记作 100」", async () => {
    const a = await renderFallback({ rolling: false, d100: 5 });
    expect(digitsOf(a.container)).toEqual(["0", "5"]);
    expect(a.getByRole("img").getAttribute("aria-label")).toBe("骰子已落定：十位骰 0，个位骰 5");
    cleanup();

    const b = await renderFallback({ rolling: false, d100: 100 });
    expect(digitsOf(b.container)).toEqual(["0", "0"]);
    const label = b.getByRole("img").getAttribute("aria-label") || "";
    expect(label).toContain("00 记作 100");
    expect(b.getByRole("img").getAttribute("data-tone")).toBe("disaster");
  });

  it("重骰：落定 → 再翻滚 → 再落定到新点数，读数只跟 props 走", async () => {
    const { container, rerender, getByRole } = await renderFallback({ rolling: false, d100: 47 });
    expect(digitsOf(container)).toEqual(["4", "7"]);
    rerender(<DiceCubes3D rolling d100={0} />);
    expect(getByRole("img").getAttribute("data-state")).toBe("rolling");
    expect(container.querySelectorAll(".dp-fdie.is-rolling")).toHaveLength(2);
    rerender(<DiceCubes3D rolling={false} d100={3} />);
    expect(digitsOf(container)).toEqual(["0", "3"]);
    expect(getByRole("img").getAttribute("aria-label")).toBe("骰子已落定：十位骰 0，个位骰 3");
    expect(getByRole("img").getAttribute("data-tone")).toBe("lucky");
  });

  it("翻滚时两枚骰子的数字在快闪（每拍随机换），落定后立刻定格为 props 的点数", async () => {
    vi.useFakeTimers();
    const { container, rerender, getByRole } = render(<DiceCubes3D rolling d100={0} />);
    // WebGL 创建失败 → setState 已在 act 内刷完；时钟仍归我们控制
    const first = digitsOf(container).join("");
    expect(first).toHaveLength(2);
    act(() => {
      vi.advanceTimersByTime(90);
    });
    const second = digitsOf(container).join("");
    expect(second).not.toBe(first);
    act(() => {
      rerender(<DiceCubes3D rolling={false} d100={86} />);
    });
    expect(digitsOf(container)).toEqual(["8", "6"]);
    expect(getByRole("img").getAttribute("data-state")).toBe("settled");
    // 落定后定时器已清：再走时间数字不再变
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(digitsOf(container)).toEqual(["8", "6"]);
    vi.useRealTimers();
  });

  it("挂载后卸载不抛错（清理定时器/监听）", async () => {
    const { container, unmount } = await renderFallback({ rolling: true, d100: 0 });
    expect(() => unmount()).not.toThrow();
    expect(container.querySelector(".dp-dice")).toBeNull();
  });
});

describe("DiceCubes3D · 档位色温（data-tone）", () => {
  it("金区 1–10 → lucky；96–100 → disaster", async () => {
    for (const n of [1, 7, 10]) {
      const { container, unmount } = await renderFallback({ rolling: false, d100: n });
      expect(container.querySelector(".dp-dice")!.getAttribute("data-tone")).toBe("lucky");
      unmount();
    }
    for (const n of [96, 99, 100]) {
      const { container, unmount } = await renderFallback({ rolling: false, d100: n });
      expect(container.querySelector(".dp-dice")!.getAttribute("data-tone")).toBe("disaster");
      unmount();
    }
  });

  it("传了 successRate 才区分 success / fail；不传时非金区/大凶一律 neutral", async () => {
    const ok = await renderFallback({ rolling: false, d100: 30, successRate: 50 });
    expect(ok.container.querySelector(".dp-dice")!.getAttribute("data-tone")).toBe("success");
    ok.unmount();

    const bad = await renderFallback({ rolling: false, d100: 80, successRate: 50 });
    expect(bad.container.querySelector(".dp-dice")!.getAttribute("data-tone")).toBe("fail");
    bad.unmount();

    const plain = await renderFallback({ rolling: false, d100: 30 });
    expect(plain.container.querySelector(".dp-dice")!.getAttribute("data-tone")).toBe("neutral");
  });

  it("翻滚中即使传了成功率也显示 neutral（还没到揭示时刻）", async () => {
    const { container } = await renderFallback({ rolling: true, d100: 0, successRate: 50 });
    expect(container.querySelector(".dp-dice")!.getAttribute("data-tone")).toBe("neutral");
  });
});

describe("DiceCubes3D · prefers-reduced-motion 与样式", () => {
  it("减少动态：组件照样渲染、点数不丢（滚动 → 落定仍立即给出正确读数）", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }));
    const { container, rerender, getByRole } = await renderFallback({ rolling: true, d100: 0 });
    expect(getByRole("img").getAttribute("data-state")).toBe("rolling");
    rerender(<DiceCubes3D rolling={false} d100={64} />);
    expect(digitsOf(container)).toEqual(["6", "4"]);
    expect(getByRole("img").getAttribute("aria-label")).toBe("骰子已落定：十位骰 6，个位骰 4");
  });

  it("样式内联注入、作用域 .dp- 前缀，并含 prefers-reduced-motion 的动画关闭规则", async () => {
    const { container } = await renderFallback({ rolling: false, d100: 47 });
    const css = Array.from(container.querySelectorAll("style")).map((s) => s.textContent).join("\n");
    expect(css).toContain(".dp-dice");
    expect(css).toContain(".dp-stage");
    expect(css).toContain(".dp-halo");
    expect(css).toContain("prefers-reduced-motion:reduce");
    expect(css).toContain("animation:none !important");
    // 每个 data-tone 都有对应光晕变量
    for (const t of ["lucky", "disaster", "success", "fail", "neutral"]) expect(css).toContain(`data-tone="${t}"`);
    expect(css).toMatch(/\.dp-dice\{[^}]*max-width:\s*324px/);
    expect(css).toMatch(/@media \(max-width:380px\)/);
  });
});

describe("DiceCubes3D · 源码接线回归（v3.32 骰子升级）", () => {
  const src = read("src/components/game/saga/DiceCubes3D.tsx");
  const geo = read("src/components/game/saga/DiceD10.ts");
  /** 去掉块注释与行注释，只看真正会执行的代码（注释里可以提旧写法/出处） */
  const codeOf = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  const code = codeOf(src);

  it("WebGL 阴影改用 THREE.PCFShadowMap，不再出现 PCFSoftShadowMap", () => {
    expect(code).toContain("THREE.PCFShadowMap");
    expect(code).not.toContain("PCFSoftShadowMap");
  });

  it("用真 d10 几何（十面、手写）与数字面姿态换算，不再画随机六面立方体", () => {
    expect(src).toContain('from "./DiceD10"');
    expect(src).toContain("buildD10Geometry(DIE_SCALE)");
    expect(src).toContain("d10QuaternionForDigit");
    expect(src).not.toContain("BoxGeometry");
    expect(src).not.toContain("function drawFace(");
    expect(geo).toContain("buildD10Geometry");
    expect(geo).toContain("d10QuaternionForDigit");
    expect(geo).toContain("D10_UV");
  });

  it("点数只从 props 来：不调用 Math.random 决定结果；d100 只经 diceDigits 换算", () => {
    expect(src).toContain("diceDigits(Math.round(targetRef.current))");
    expect(src).toContain("diceAriaLabel(rolling, d100)");
    expect(src).toContain("deriveDiceTone(d100, successRate)");
    // 结果面选择处没有随机
    expect(src).not.toMatch(/targetQuats\[\d\]\[Math\.floor\(Math\.random/);
  });

  it("对外契约不变：{ rolling, d100 } + 可选 successRate；样式与样式表都不外溢", () => {
    expect(src).toContain("export function DiceCubes3D({ rolling, d100, successRate }: DiceCubes3DProps)");
    expect(src).toContain("rolling: boolean;");
    expect(src).toContain("d100: number;");
    expect(src).toContain("successRate?: number;");
    expect(src).toContain("<style dangerouslySetInnerHTML={{ __html: DICE_CSS }} />");
    expect(src).toContain("prefers-reduced-motion: reduce");
    // 不引入新的三方骰子库
    expect(code).not.toMatch(/from\s+["'](?:@3d-dice\/dice-box|cannon-es|cannon|babylonjs)["']/);
  });

  it("保留读屏语义：role=img + aria-label（翻滚 / 落定两态）", () => {
    expect(src).toContain('role="img"');
    expect(src).toContain("aria-label={diceAriaLabel(rolling, d100)}");
    expect(src).toContain("data-state={rolling ? \"rolling\" : \"settled\"}");
    expect(src).toContain("data-tone={tone}");
  });
});
