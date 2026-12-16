"use client";

/**
 * 开源 d20 骰盘封装 —— 照抄 @3d-dice/dice-box-threejs（MIT, 3D Dice, 2022）。
 *
 * 正本：https://github.com/3d-dice/dice-box-threejs
 * 许可：MIT（见 node_modules/@3d-dice/dice-box-threejs/LICENSE）
 *  MIT License, Copyright (c) 2022 3D Dice
 *
 * 为什么用它替代自绘 DiceCubes3D：
 *   · 真实正二十面体几何 + 倒角，不是自己拼 atlas 纹理；
 *   · 材质预设（bloodmoon = 暗红底 / 金数字 / 大理石纹理 / glass 反射）+ 聚光阴影；
 *   · cannon-es 物理抛掷、碰撞、睡眠，成熟动画，不用自己写 slerp；
 *   · 原生「预定结果」roll("1d20@N")：先物理翻滚，停稳后把目标数字面换到朝上——
 *     正好满足本项目「玩家按停点数 = 判定点数 = 骰面数字」三者同源。
 *
 * 只在客户端初始化：库构造时访问 document，故用 dynamic import 放进 useEffect。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { DiceBox as DiceBoxType } from "@3d-dice/dice-box-threejs";

type RollDone = (value: number) => void;

interface Props {
  /** 目标点数（1-20）。不传则由开源库自己随机。 */
  forcedValue?: number | null;
  /** 递增即触发一次抛掷。 */
  rollToken: number;
  onRollStart?: () => void;
  onRollDone?: RollDone;
  /**
   * 真实物理撞击回调（2026-12-16「同步画面实时演算 3 下」）。
   * 只有**前 3 次有效撞击**会回调：ordinal = 第几下(1..3)，speed = cannon-es 撞击速度。
   * 之后骰子虽仍在弹，但不再回调——画面照常翻滚，声音按计划只响 3 下，不吵。
   */
  onImpact?: (ordinal: number, speed: number) => void;
  /**
   * 视觉主题配色。默认是「高可视化」的 starynight（深蓝底 + 浅灰描边 + 亮数字，
   * 在深色舞台里辨识度最高）；血月/青铜/龙鳞仍可切换。
   */
  colorset?: string;
  /**
   * 抛掷力度（开源库 strength，默认 2.2）。越大翻滚越猛、动画越久。
   * 只影响过程，不影响预定结果（forcedValue）——骰面点数始终与判定同源。
   */
  strength?: number;
  /**
   * 重力倍率（开源库 gravity_multiplier，默认 320）。越大落定越快。
   * 注意库把重力写死在 world 上、updateConfig 不重设，故调这个只在新实例生效。
   */
  gravityMultiplier?: number;
}

export function OpenSourceDiceBox({
  forcedValue = null,
  rollToken,
  onRollStart,
  onRollDone,
  onImpact,
  colorset = "starynight",
  strength = 2.2,
  gravityMultiplier = 320,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<DiceBoxType | null>(null);
  const initRef = useRef<Promise<DiceBoxType | null> | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 动画参数用 ref 透传：库的 updateConfig 里是 Object.apply（不是 assign），
  // 对 strength/gravity 不生效；只有直接改实例属性 + 在 roll 前同步才可靠。
  const strengthRef = useRef(strength);
  const gravityRef = useRef(gravityMultiplier);
  strengthRef.current = strength;
  gravityRef.current = gravityMultiplier;
  // 回调与定点数都走 ref：抛掷只认 rollToken。
  // 2026-12-16 修 bug：forcedValue 若进依赖数组，onRollDone 里 setValue(v) 会改变它，
  // 导致 effect 重跑、同一次点击连掷两遍（音效响 6 下而非计划的 3 下、rolling 卡住）。
  const onImpactRef = useRef(onImpact);
  onImpactRef.current = onImpact;
  const forcedValueRef = useRef(forcedValue);
  forcedValueRef.current = forcedValue;

  // 单例初始化：StrictMode 下 effect 会跑两次，用 initRef 挡住重复 new DiceBox。
  useEffect(() => {
    let alive = true;
    if (!initRef.current) {
      initRef.current = (async () => {
        const mod = await import("@3d-dice/dice-box-threejs");
        // 库的 dist 是 default 导出（export { Cp as default }），不是具名 DiceBox。
        const DiceBox = mod.default;
        if (!hostRef.current) return null;
        // 声音交给父组件的 gameAudio（武侠骰声 + 落定结果音），与动画 onRollStart/onRollDone 同步；
        // 库自带 sounds 走的是另一套 mp3，关掉避免两套音叠加。
        const box = new DiceBox("#os-dice-host", {
          assetPath: "/dice/",
          theme_colorset: colorset,
          theme_material: "glass",
          shadows: true,
          sounds: false,
          gravity_multiplier: gravityRef.current,
          strength: strengthRef.current,
          light_intensity: 1.6,
          color_spotlight: 0xfff0cf,
        });
        await box.initialize();
        return box;
      })();
    }
    initRef.current
      .then((box) => {
        if (!alive || !box) return;
        boxRef.current = box;
        setReady(true);
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
    // 初始化只跑一次；换色走下面的 updateConfig effect。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 换材质：库自带 updateConfig，重新加载 colorset，不必重建 WebGL 上下文。
  const firstThemeRef = useRef(true);
  useEffect(() => {
    if (firstThemeRef.current) {
      firstThemeRef.current = false;
      return;
    }
    if (ready && boxRef.current) {
      boxRef.current.updateConfig({ theme_colorset: colorset, theme_material: "glass" }).catch(() => {});
    }
  }, [colorset, ready]);

  // rollToken 变化触发抛掷。0 = 首次挂载，不掷。
  const firstRef = useRef(true);
  useEffect(() => {
    if (firstRef.current) {
      firstRef.current = false;
      return;
    }
    if (!ready || !boxRef.current || rollToken <= 0) return;
    const box = boxRef.current;
    // 抛掷前同步力度：库在 startClickThrow 里读 this.strength 决定抛掷冲量。
    // 重力在 world.gravity 上（库初始化时按 gravity_multiplier 设过），这里按比例重设，
    // 让「动画可调」实时生效，不必重建 WebGL 上下文。
    (box as any).strength = strengthRef.current;
    /**
     * 真机（2026-12-16）抓到：库的 getNotationVectors 按 display.containerWidth/Height
     * 把骰子从四角 ±0.9 处抛出，宽画布里会停在左上角而不是骰盘中央。
     * 这里只把「投放坐标」收进中心附近（不影响相机、光照、翻滚力度），
     * 骰子就在画面中央翻滚落定——照抄开源物理，不改它的算法。
     */
    const display = (box as any).display;
    if (display && typeof display.containerWidth === "number") {
      display.containerWidth = 42;
      display.containerHeight = 42;
    }
    const world = (box as any).world;
    if (world?.gravity) {
      world.gravity.set(0, 0, -9.8 * gravityRef.current);
    }
    const fv = forcedValueRef.current;
    const value = fv && fv >= 1 && fv <= 20 ? fv : null;
    const notation = value ? `1d20@${value}` : "1d20";
    onRollStart?.();

    // 真实碰撞 → 计划好的 3 下声音。库的 roll() 会 clearDice 再 spawnDice 新建 body，
    // 所以监听必须在 roll() 调用之后、从 box.diceList 取到新 body 再绑。
    let hits = 0;
    let lastHitAt = 0;
    const HIT_SPEED_MIN = 180; // 低于此速度是滚动摩擦/轻微擦碰，不算一次“撞击”（库自身阈值 250，这里放宽以兼容低力度抛掷）
    const HIT_GAP_MS = 110; // 去抖：同一次撞击会在多个 world step 重复触发，隔开才算新的一下
    const bindImpact = () => {
      const diceList = (box as any).diceList as Array<{ body?: any }> | undefined;
      if (!Array.isArray(diceList) || !onImpactRef.current) return;
      for (const die of diceList) {
        const body = die?.body;
        if (!body || body.__nfImpactBound) continue;
        body.__nfImpactBound = true;
        body.addEventListener("collide", (e: any) => {
          if (hits >= 3) return; // 只响计划好的 3 下
          const now = Date.now();
          if (now - lastHitAt < HIT_GAP_MS) return;
          const other = e?.body;
          // 取撞击双方里“运动着的那颗骰子”的速度；骰子对桌面时 target 是骰子自身
          const speed = Math.max(
            Number(other?.velocity?.length?.() || 0),
            Number(body?.velocity?.length?.() || 0),
          );
          if (speed < HIT_SPEED_MIN) return;
          lastHitAt = now;
          hits += 1;
          onImpactRef.current?.(hits, speed);
        });
      }
    };

    box
      .roll(notation)
      .then((results) => {
        bindImpact();
        const v = results.sets?.[0]?.rolls?.[0]?.value;
        if (typeof v === "number") onRollDone?.(v);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    // roll() 内 spawnDice 是同步的（rollDice -> spawnDice 在 Promise executor 里同步跑），
    // 但保险起见在 microtask 也绑一次，确保拿到新 body。
    queueMicrotask(bindImpact);
    // onRollStart/onRollDone/forcedValue/onImpact 都是 ref，故意不列入依赖：
    // 抛掷只认 rollToken —— 否则 onRollDone 里 setValue 改 forcedValue 会重掷第二遍。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rollToken, ready]);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <div id="os-dice-host" ref={hostRef} style={{ width: "100%", height: "100%" }} />
      {!ready && !error && (
        <div style={centerOverlay}>骰子加载中…</div>
      )}
      {error && <div style={{ ...centerOverlay, color: "#e79b8a" }}>骰子加载失败：{error}</div>}
    </div>
  );
}

const centerOverlay: React.CSSProperties = {
  position: "absolute",
  inset: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  color: "#a9b4c2",
  fontSize: 13,
  fontFamily: "ui-monospace, monospace",
};
