"use client";

/**
 * 悬浮终端面板（可复用）。
 *
 * 从「云笔星夜」hero 里抽出来的：同一块面板既要能放在新主题 hero 右侧，
 * 也要能放回原来的「宣纸朱墨」两道门布局里（用户 2026-12-12 要求
 * 「这个终端完全可以用在右边『世界线已就绪』那个位置」）。
 *
 * 三个动效：整块左右漂 → 点左右半边拧 ±6°（上限 ±18°）→ 芯片数字弹出后增长。
 * 旋钮挂在卡片内部 top:-58px，随卡片一起转；转到正上方（±1.5°）亮外环。
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createTiltDriver } from "./tilt-driver";

/** 数字增长：滚到视野内再跑；reduced-motion 直接给终值 */
export function CountUp({
  to,
  duration = 1100,
  decimals = 0,
  suffix = "",
  start = false,
}: {
  to: number;
  duration?: number;
  decimals?: number;
  suffix?: string;
  start?: boolean;
}) {
  const [n, setN] = useState(0);
  const ref = useRef<HTMLSpanElement | null>(null);
  const started = useRef(false);

  useEffect(() => {
    started.current = false;
    setN(0);
  }, [to]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // 老浏览器 / 测试环境可能没有 matchMedia 与 IntersectionObserver：
    // 拿不到就按「不降级、直接跑」处理，不能让首页因为统计数字崩掉
    const mq = typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
    const reduce = mq?.matches ?? false;
    if (reduce) { setN(to); return; }
    let frame = 0;
    const stop = () => cancelAnimationFrame(frame);
    const run = () => {
      if (started.current) return;
      started.current = true;
      const t0 = performance.now();
      const tick = (t: number) => {
        const k = Math.max(0, Math.min(1, (t - t0) / duration));
        setN(to * (1 - Math.pow(1 - k, 3)));
        if (k < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };
    if (start) { run(); return stop; }
    if (typeof IntersectionObserver !== "function") { run(); return stop; }
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && run()),
      { threshold: 0.35 }
    );
    io.observe(el);
    return () => { io.disconnect(); stop(); };
  }, [to, duration, start]);

  return (
    <span ref={ref} className="tabular-nums">
      {decimals > 0 ? n.toFixed(decimals) : Math.round(n).toLocaleString("zh-CN")}
      {suffix}
    </span>
  );
}

export interface LoomBook {
  /** 书名（最近在写的这本） */
  title: string;
  /** 章节/节点数 */
  chapters: number;
  characters: number;
  lore: number;
  /** "3 分钟前" 这类相对时间 */
  updatedLabel: string;
  /** 点整张卡去哪（继续写） */
  href: string;
}

export function LoomTerminal({ book }: { book?: LoomBook }) {
  const cardRef = useRef<HTMLAnchorElement | null>(null);
  const [hovering, setHovering] = useState(false);

  // 一个驱动、一个来源：document 上的 pointermove → 四个 CSS 变量。
  // 组件只负责把 ref 交出去，不再参与姿态计算，也不做 per-move 的 setState。
  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const driver = createTiltDriver({
      card,
      hitPadding: 32,
      lerp: 16,
      releaseDelayMs: 120,
    });
    const onEnter = () => setHovering(true);
    const onLeave = () => setHovering(false);
    card.addEventListener("pointerenter", onEnter);
    card.addEventListener("pointerleave", onLeave);
    return () => {
      driver.destroy();
      card.removeEventListener("pointerenter", onEnter);
      card.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  const title = book?.title ?? "第一部作品";
  const chapters = book?.chapters ?? 0;
  const characters = book?.characters ?? 0;
  const lore = book?.lore ?? 0;
  const updated = book?.updatedLabel ?? "刚刚";
  const href = book?.href ?? "/explore";

  return (
    <div className={`yb-float${hovering ? " is-hovering" : ""}`}>
      <Link
        ref={cardRef}
        href={href}
        className="yb-term"
        aria-label={`${title}，${chapters} 章。点击打开作品`}
      >
        <div className="yb-term-bar">
          <span className="yb-term-path">{book ? "最近在写 · "+updated : "从一个念头开始"}</span>
          <span className="yb-term-tilt">作品手记</span>
        </div>

        <div className="yb-term-body">
          <p className="yb-book-title">{title}</p>
          <p className="yb-book-meta">
            <span><b><CountUp to={chapters} start /></b> 章</span>
            <span><b><CountUp to={characters} start /></b> 位人物</span>
            <span><b><CountUp to={lore} start /></b> 条世界设定</span>
          </p>
          <div className="yb-term-foot">
            <span className="yb-term-continue">{book ? "继续写 →" : "开始探讨 →"}</span>
          </div>
        </div>
      </Link>


    </div>
  );
}

export default LoomTerminal;
