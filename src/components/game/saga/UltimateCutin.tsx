"use client";
/**
 * 大招 Cut-in · 火影式个人奥义（2027-01-02）
 *
 * 每个人的必杀技根据 (actor + title + tone + family + form) 生成唯一 UltimateIdentity：
 * - 5 种火影开大构图（eye-slash / sky-seal / twin-split / vortex-burst / shadow-lock）
 * - 6 种个人专属仙气阵纹 + 6 种五拍 Canvas 2D 实绘演武
 * - 斜切眼神特写条（聚焦人物眉眼）+ 独创招名大字 + 宣言
 * 零生图、零新依赖；data-fx="off" 或 prefers-reduced-motion 时定格在精华帧。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { UltimatePlan } from "@/core/game/battle-ultimate";
import { ultimateBeatSheet } from "@/core/game/battle-ultimate";
import { ultimateIdentity, weaponFamily } from "@/core/game/battle-fx";
import { fxStyleSpec } from "./battle-fx-style";
import { paintUltimateCutin } from "./ultimate-paint";
import { ArtPlate } from "./ArtPlate";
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

const reactions = {
  guard: "横臂架住",
  break: "架势被破",
  dodge: "侧身避开",
  footwork: "踏风换位",
  graze: "侧身卸劲",
  heavy: "迎招",
  hit: "沉肩迎击",
};

export function UltimateCutin({
  plan,
  portrait,
  opponent,
  reaction,
  sound = true,
  onDone,
  fx = true,
  keep = false,
}: {
  plan: UltimatePlan;
  portrait?: string;
  opponent?: string;
  reaction?: keyof typeof reactions;
  sound?: boolean;
  onDone?: () => void;
  fx?: boolean;
  /** 正文里留档：演完不淡出，停在静态一帧上（回看仍是那块大字） */
  keep?: boolean;
}) {
  const still = !fx || !fxAllowed() || reduceMotion();
  const [phase, setPhase] = useState<"pause" | "sustain" | "done">("pause");
  const [beat, setBeat] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const doneRef = useRef(false);
  const fb = useRef(onDone);
  fb.current = onDone;

  const title = plan.signature?.title || plan.name;
  const rootArt = plan.signature?.art && plan.signature.art !== title ? plan.signature.art : "";
  const family = weaponFamily(plan.signature?.art || plan.name);
  const styleId = fxStyleSpec().id;
  const identity = useMemo(
    () =>
      ultimateIdentity({
        actor: plan.actor,
        title,
        tone: plan.tone,
        family,
        form: plan.form,
      }),
    [plan.actor, title, plan.tone, family, plan.form],
  );
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const beatRef = useRef(beat);
  beatRef.current = beat;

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
    const sheet = ultimateBeatSheet({ pauseMs, hits, stepMs, hitstopMs });
    timers.push(
      window.setTimeout(() => {
        setPhase("sustain");
        if (soundRef.current) gameAudio.battleSfx("heavy");
      }, sheet.kickAt),
    );
    sheet.beatAt.forEach((at, i) => {
      timers.push(
        window.setTimeout(() => {
          setBeat(i + 1);
          if (soundRef.current && i + 1 === sheet.beatAt.length) gameAudio.battleSfx("break");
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

  // 专属 Canvas 2D 奥义演武循环（still 时只画一帧精华定格）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (still) {
      paintUltimateCutin(canvas, {
        identity,
        tone: plan.tone,
        form: plan.form,
        phase: "sustain",
        beat: 3,
        progress: 0.55,
        still: true,
      });
      return;
    }
    if (typeof window === "undefined" || !window.requestAnimationFrame) return;
    const totalMs = Math.max(1, plan.pauseMs + plan.hits * plan.stepMs + plan.hitstopMs);
    let start: number | null = null;
    let raf = 0;
    const loop = (now: number) => {
      if (start === null) start = now;
      const elapsed = now - start;
      const progress = Math.min(1, Math.max(0, elapsed / totalMs));
      paintUltimateCutin(canvas, {
        identity,
        tone: plan.tone,
        form: plan.form,
        phase: phaseRef.current,
        beat: beatRef.current,
        progress,
        still: false,
      });
      if (progress < 1) raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, [identity, plan.tone, plan.form, plan.pauseMs, plan.hits, plan.stepMs, plan.hitstopMs, still]);

  const glyphs = useMemo(() => Array.from(title.replace(/[（(].*$/, "")).slice(0, 6), [title]);
  const showLine = plan.line && plan.line !== title;

  return (
    <figure
      className="bf-ult"
      data-tone={plan.tone}
      data-family={family}
      data-style={styleId}
      data-layout={identity.layout}
      data-emblem={identity.emblem}
      data-choreo={identity.choreo}
      data-phase={phase}
      data-form={plan.form}
      data-long={glyphs.length > 4 ? "true" : undefined}
      data-still={still ? "true" : undefined}
      data-beat={beat}
      data-keep={keep ? "true" : undefined}
      style={{
        ["--u-step" as string]: `${plan.stepMs}ms`,
        ["--u-rise" as string]: `${plan.pauseMs}ms`,
        ["--u-duration" as string]: `${plan.pauseMs + plan.hits * plan.stepMs + plan.hitstopMs}ms`,
        ["--u-angle" as string]: `${identity.angleDeg}deg`,
        ["--u-accent" as string]: identity.accentHex,
        ["--u-seal-bg" as string]: identity.sealBg,
      }}
      aria-label={`${plan.actor} 大招 · ${title}${showLine ? ` · ${plan.line}` : ""}`}
    >
      {plan.signature && <ArtPlate name={plan.signature.art} signature={plan.signature} className="bf-ult-art" />}
      <canvas ref={canvasRef} className="bf-ult-fx" aria-hidden="true" />
      <div className="bf-ult-grain" aria-hidden="true" />
      <div className="bf-ult-ray" aria-hidden="true" />
      <div className="bf-ult-orbit" aria-hidden="true"><i /><i /><i /></div>
      {portrait && (
        <div className="bf-ult-eyestrip" aria-hidden="true">
          <img src={portrait} alt="" />
          <i className="bf-ult-eyeflash" />
        </div>
      )}
      {(plan.form || rootArt) && (
        <strong className="bf-ult-seal" style={{ background: identity.sealBg }}>
          {plan.form || ""}
          {plan.form && rootArt ? " · " : ""}
          {rootArt}
        </strong>
      )}
      {portrait && (
        <div className="bf-ult-figure" aria-hidden="true">
          <img src={portrait} alt="" />
        </div>
      )}
      {reaction && plan.target && plan.target !== plan.actor && (
        <div className="bf-ult-reply" data-response={reaction}>
          {opponent && <img src={opponent} alt="" />}
          <span><small>{plan.target}</small>{reactions[reaction]}</span>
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
