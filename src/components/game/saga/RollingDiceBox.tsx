"use client";

/**
 * RollingDiceBox —— 骰子「翻滚中」的舞台（v3.35.0）
 *
 * 斯瑞：「骰子只有骰子没有动画效果，找一个开源的契合的」
 *
 * 用开源 @3d-dice/dice-box（MIT，3D 物理骰子，Three.js + Ammo WASM）来做等待裁决时的
 * 翻滚表演：骰子从空中落进骰盘、互相碰撞、弹跳、滚停；「按停骰子」或裁决回来时本组件卸载，
 * 结果由我们自己的 DiceCubes3D 静态摆出精确点数（d100 永远是先定后揭，不由这段动画决定）。
 *
 * 要点：
 *   · 开源库的运行时资源（themes/default 等）由 copyAssets 复制到 public/dice-box/，
 *     浏览器从 /dice-box/ 取；不依赖外网 CDN。
 *   · 只在客户端 useEffect 里 dynamic import（Next SSR 不会碰它）。
 *   · 这里故意不跟 prefers-reduced-motion 联动——「投骰」就是要看骰子滚；不想看可按停。
 *   · 初始化失败 / 没有 WebGL / 资源 404 → 自动退回内置的 DiceCubes3D rolling 动画，绝不炸页面。
 */

import { useEffect, useRef, useState } from "react";
import { DiceCubes3D } from "./DiceCubes3D";

/** 2d10：两枚十面骰（外观与 d100 的十位/个位两枚一致；点数不用库的结果） */
const ROLL_NOTATION = "2d10";

export function RollingDiceBox() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (failed) return;
    const host = hostRef.current;
    if (!host) return;
    // 舞台 id 在 effect 里才发：SSR 与 hydration 的随机数不一样会导致 data-reactroot id 对不上，
    // 曾出现 DiceBox 按选择器找不到节点的错；客户端生成后立刻挂上，再把它交给 dice-box。
    const hostId = `rd-stage-${Math.random().toString(36).slice(2, 9)}`;
    host.id = hostId;
    let disposed = false;
    let box: {
      roll?: (n: string) => unknown;
      clear?: () => unknown;
      dispose?: () => unknown;
      onRollComplete?: (r: unknown) => void;
    } | null = null;
    let again = 0;

    (async () => {
      try {
        const mod: unknown = await import("@3d-dice/dice-box");
        const DiceBox = ((mod as { default?: unknown })?.default ?? mod) as new (cfg: Record<string, unknown>) => typeof box;
        if (disposed || !DiceBox) return;
        box = new DiceBox({
          container: `#${hostId}`,
          assetPath: "/dice-box/",
          theme: "default",
          // 朱红骰身贴合书页的朱砂色（dice-box 的 themeColor 给默认材质上色）；骰子放大一点更醒目
          themeColor: "#9B3A2C",
          scale: 7,
          offscreen: false,
          enableShadows: true,
          delay: 4,
        });
        if (!box) return;
        box.onRollComplete = () => {
          if (disposed) return;
          // 还没按停 / 裁决还没回来：继续抛下一把，让骰子一直在滚
          again = window.setTimeout(() => {
            if (disposed) return;
            try {
              box?.roll?.(ROLL_NOTATION);
            } catch {
              /* ignore */
            }
          }, 160);
        };
        await (box as unknown as { init: () => Promise<unknown> }).init();
        if (disposed) return;
        box.roll?.(ROLL_NOTATION);
      } catch (e) {
        console.warn("[RollingDiceBox] @3d-dice/dice-box 初始化失败，退回内置翻滚动画：", e);
        if (!disposed) setFailed(true);
      }
    })();

    return () => {
      disposed = true;
      if (again) window.clearTimeout(again);
      try {
        box?.dispose?.();
      } catch {
        /* ignore */
      }
      try {
        host.querySelectorAll("canvas").forEach((c) => c.remove());
      } catch {
        /* ignore */
      }
    };
  }, [failed]);

  if (failed) return <DiceCubes3D rolling d100={0} />;

  return (
    <div className="rd-wrap" data-rolling-engine="dice-box" aria-hidden="true">
      <div className="rd-stage" ref={hostRef} />
      <div className="rd-labels">
        <span>十位</span>
        <span>个位</span>
      </div>
    </div>
  );
}
