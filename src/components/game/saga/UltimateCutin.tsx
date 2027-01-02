"use client";
/**
 * 大招 Cut-in（2027-01-02 · 主线 v2）
 *
 * 长在「正文」里的 16:9 等比大块：左边书法大字（招式名 2–4 字），
 * 右边虚焦人影（看不清脸，只留气场），底下一行喊出来的那句宣言。
 * 时序由 battle-ultimate.ULTIMATE_TIMING 定死：
 *   起势停顿两秒（字砸下来 + 人影渐显）→ 持续击打五拍（闪白/位移）→ 收尾。
 * 零生图、零新依赖：大字 = 本地书法字体（--zm-brush / 马善政），人影 = 现有立绘。
 * data-fx="off" 或 prefers-reduced-motion 时只出静态一帧，不跑动画。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { UltimatePlan } from "@/core/game/battle-ultimate";
import { ultimateBeatSheet } from "@/core/game/battle-ultimate";
import { gameAudio } from "./game-audio";
import "./ultimate-cutin.css";

function reduceMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}
function fxAllowed(): boolean {
  if (typeof document === "undefined") return true;
  return document.documentElement.dataset.fx !== "off";
}

export function UltimateCutin({
  plan,
  portrait,
  onDone,
  fx = true,
  keep = false,
}: {
  plan: UltimatePlan;
  portrait?: string;
  onDone?: () => void;
  fx?: boolean;
  /** 正文里留档：演完不淡出，停在静态一帧上（回看仍是那块大字） */
  keep?: boolean;
}) {
  const still = !fx || !fxAllowed() || reduceMotion();
  const [phase, setPhase] = useState<"pause" | "sustain" | "done">("pause");
  const [beat, setBeat] = useState(0);
  const doneRef = useRef(false);
  const fb = useRef(onDone);
  fb.current = onDone;

  useEffect(() => {
    if (still) {
      const t = window.setTimeout(() => {
        if (doneRef.current) return;
        doneRef.current = true;
        fb.current?.();
      }, 400);
      return () => window.clearTimeout(t);
    }
    const timers: number[] = [];
    setPhase("pause");
    setBeat(0);
    doneRef.current = false;
    const { pauseMs, hits, stepMs, hitstopMs } = plan;
    // 拍点表（四轮）：五拍与舞台三拍读同一张表，不在这里另算一遍
    const sheet = ultimateBeatSheet({ pauseMs, hits, stepMs, hitstopMs });
    timers.push(
      window.setTimeout(() => {
        setPhase("sustain");
        gameAudio.battleSfx("heavy");
      }, sheet.kickAt),
    );
    sheet.beatAt.forEach((at, i) => {
      timers.push(
        window.setTimeout(() => {
          setBeat(i + 1);
          if (i + 1 === sheet.beatAt.length) gameAudio.battleSfx("break");
        }, at),
      );
    });
    timers.push(
      window.setTimeout(() => {
        setPhase("done");
        if (doneRef.current) return;
        doneRef.current = true;
        fb.current?.();
      }, sheet.finishAt),
    );
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [plan.actor, plan.name, plan.pauseMs, plan.hits, plan.stepMs, plan.hitstopMs, still]);

  const glyphs = useMemo(() => Array.from(plan.name || "").slice(0, 4), [plan.name]);
  const showLine = plan.line && plan.line !== plan.name;

  return (
    <figure
      className="bf-ult"
      data-tone={plan.tone}
      data-phase={phase}
      data-still={still ? "true" : undefined}
      data-beat={beat}
      data-keep={keep ? "true" : undefined}
      style={{ ["--u-step" as string]: `${plan.stepMs}ms` }}
      aria-label={`${plan.actor} 大招 · ${plan.name}${showLine ? ` · ${plan.line}` : ""}`}
    >
      <div className="bf-ult-grain" aria-hidden="true" />
      <div className="bf-ult-ray" aria-hidden="true" />
      {portrait && (
        <div className="bf-ult-figure" aria-hidden="true">
          <img src={portrait} alt="" />
        </div>
      )}
      <div className="bf-ult-glyphs" aria-hidden="true">
        {glyphs.map((g, i) => (
          <b key={i} style={{ ["--i" as string]: i }}>
            {g}
          </b>
        ))}
      </div>
      <figcaption className="bf-ult-cap">
        <span className="bf-ult-actor">{plan.actor}</span>
        {showLine && <em>「{plan.line}」</em>}
      </figcaption>
      <div className="bf-ult-hits" aria-hidden="true">
        {Array.from({ length: plan.hits }).map((_, i) => (
          <i key={i} data-on={beat > i ? "true" : undefined} />
        ))}
      </div>
    </figure>
  );
}
