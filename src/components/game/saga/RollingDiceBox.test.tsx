// @vitest-environment jsdom
/**
 * RollingDiceBox（v3.35.0）· 动画接线测试
 * 斯瑞：「骰子只有骰子没有动画效果，找一个开源的契合的」
 * 用开源 @3d-dice/dice-box（MIT）做翻滚舞台：落盘 → 滚停 → 自动再抛下一把，直到按停/裁决回来组件卸载。
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const hoisted = vi.hoisted(() => {
  class FakeDiceBox {
    static instances: FakeDiceBox[] = [];
    static failInit = false;
    cfg: Record<string, unknown>;
    onRollComplete: (r?: unknown) => void = () => {};
    init = vi.fn(async () => {
      if (FakeDiceBox.failInit) throw new Error("no-webgl");
    });
    roll = vi.fn((_n?: string) => undefined);
    clear = vi.fn();
    dispose = vi.fn();
    constructor(cfg: Record<string, unknown>) {
      this.cfg = cfg;
      FakeDiceBox.instances.push(this);
    }
  }
  return { FakeDiceBox };
});

vi.mock("@3d-dice/dice-box", () => ({ default: hoisted.FakeDiceBox }));

import { RollingDiceBox } from "./RollingDiceBox";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterEach(() => {
  cleanup();
  hoisted.FakeDiceBox.instances.length = 0;
  hoisted.FakeDiceBox.failInit = false;
  vi.restoreAllMocks();
});

describe("RollingDiceBox · 开源 3D 物理骰子翻滚", () => {
  it("用开源 @3d-dice/dice-box 的新版配置对象初始化：容器指向自己的舞台、资源走本地 /dice-box/、主题 default、不用 offscreen worker", async () => {
    render(<RollingDiceBox />);
    await waitFor(() => expect(hoisted.FakeDiceBox.instances.length).toBe(1));
    const inst = hoisted.FakeDiceBox.instances[0];
    expect(inst.cfg.assetPath).toBe("/dice-box/");
    expect(inst.cfg.theme).toBe("default");
    expect(inst.cfg.themeColor).toBe("#9B3A2C"); // 朱红骰身，贴合书页朱砂色
    expect(inst.cfg.scale).toBe(7);
    expect(inst.cfg.offscreen).toBe(false);
    expect(String(inst.cfg.container)).toMatch(/^#rd-stage-/);
    expect(inst.init).toHaveBeenCalledTimes(1);
    const host = document.querySelector(".rd-stage") as HTMLElement;
    expect(host.id).toBe(String(inst.cfg.container).slice(1));
    // 舞台给「十位 / 个位」两枚骰子的位置说明
    expect(document.querySelector(".rd-wrap")?.getAttribute("data-rolling-engine")).toBe("dice-box");
    expect(document.querySelector(".rd-labels")?.textContent).toContain("十位");
    expect(document.querySelector(".rd-labels")?.textContent).toContain("个位");
  });

  it("init 完成后立刻 roll(\"2d10\")；滚停后 160ms 自动再抛一把，一直滚到组件卸载", async () => {
    render(<RollingDiceBox />);
    await waitFor(() => expect(hoisted.FakeDiceBox.instances.length).toBe(1));
    const inst = hoisted.FakeDiceBox.instances[0];
    await waitFor(() => expect(inst.roll).toHaveBeenCalledWith("2d10"));
    expect(inst.roll).toHaveBeenCalledTimes(1);
    // 骰子滚停 → 自动下一把
    inst.onRollComplete({});
    await waitFor(() => expect(inst.roll).toHaveBeenCalledTimes(2), { timeout: 1200 });
    expect(inst.roll).toHaveBeenLastCalledWith("2d10");
    // 连续滚：第三把
    inst.onRollComplete({});
    await waitFor(() => expect(inst.roll).toHaveBeenCalledTimes(3), { timeout: 1200 });
  });

  it("卸载（按停 / 裁决落定）后：定时器清掉、dispose 被调、onRollComplete 再来也不再 roll", async () => {
    const { unmount } = render(<RollingDiceBox />);
    await waitFor(() => expect(hoisted.FakeDiceBox.instances.length).toBe(1));
    const inst = hoisted.FakeDiceBox.instances[0];
    await waitFor(() => expect(inst.roll).toHaveBeenCalledTimes(1));
    inst.onRollComplete({}); // 安排 160ms 后再抛
    unmount();
    expect(inst.dispose).toHaveBeenCalledTimes(1);
    await sleep(320);
    expect(inst.roll).toHaveBeenCalledTimes(1); // 卸载后没有第四… 没有第二把
    inst.onRollComplete({});
    await sleep(320);
    expect(inst.roll).toHaveBeenCalledTimes(1);
  });

  it("初始化失败（无 WebGL / 资源 404）→ 不炸页面，自动退回内置 DiceCubes3D 翻滚", async () => {
    hoisted.FakeDiceBox.failInit = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<RollingDiceBox />);
    await waitFor(() => expect(document.querySelector(".dp-dice")).toBeTruthy());
    expect(document.querySelector(".rd-wrap")).toBeNull();
    expect(warn).toHaveBeenCalled();
    expect(document.querySelector(".dp-dice")?.getAttribute("data-state")).toBe("rolling");
  });

  it("不跟 prefers-reduced-motion 联动——翻滚舞台就是要动（源码里不出现 reduced-motion）", () => {
    const raw = read("src/components/game/saga/RollingDiceBox.tsx");
    const src = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(src).not.toContain("prefers-reduced-motion");
    expect(src).not.toContain("matchMedia");
    expect(src).toContain('import("@3d-dice/dice-box")');
    expect(src).toContain('const ROLL_NOTATION = "2d10";');
    expect(src).toContain('await import("@3d-dice/dice-box")');
    expect(src).toContain("setFailed(true)");
    expect(src).toContain("return <DiceCubes3D rolling d100={0} />;");
  });

  it("页面接线：骰子弹窗「翻滚中」改用 <RollingDiceBox />；落定仍是 DiceCubes3D 摆精确点数 + successRate", () => {
    const page = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(page).toContain('import { RollingDiceBox } from "@/components/game/saga/RollingDiceBox";');
    expect(page).toContain("<RollingDiceBox />");
    expect(page).not.toContain("<DiceCubes3D rolling d100={0} />");
    expect(page).toContain("<DiceCubes3D rolling={false} d100={dice.result.d100} successRate={dice.result.successRate ?? 55} />");
    expect(page).toContain("<DiceCubes3D rolling={false} d100={dice.earlyD100} />");
  });

  it("开源资源落到 public/dice-box/（主题配置 + d10 网格），不依赖外网 CDN；依赖已记进 package.json", () => {
    const themeDir = join(process.cwd(), "public/dice-box/themes/default");
    for (const f of ["theme.config.json", "default.json", "diffuse-light.png", "diffuse-dark.png", "normal.png", "specular.jpg"]) {
      expect(existsSync(join(themeDir, f))).toBe(true);
    }
    const cfg = JSON.parse(read("public/dice-box/themes/default/theme.config.json"));
    expect(cfg.diceAvailable).toContain("d10");
    const pkg = JSON.parse(read("package.json"));
    expect(pkg.dependencies["@3d-dice/dice-box"]).toBeTruthy();
  });

  it("样式在 globals.css：.rd-wrap / .rd-stage（暗色骰盘底）/ .rd-loading / .rd-labels，舞台有高度不塌", () => {
    const css = read("src/app/globals.css");
    for (const cls of [".rd-wrap", ".rd-stage", ".rd-stage canvas", ".rd-loading", ".rd-labels"]) expect(css).toContain(cls);
    expect(css).toMatch(/\.rd-stage\s*\{[^}]*height:\s*172px/);
  });
});
