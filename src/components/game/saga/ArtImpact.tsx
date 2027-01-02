"use client";
import { useLayoutEffect, useRef, type CSSProperties, type PointerEvent } from "react";
import type { BattleMove } from "@/core/game/battle-types";
import { canRelease, effectOf, impactOf, type ArtVisual } from "@/core/game/study-loadout";
import type { FieldView } from "@/core/game/battle-formation";
import { gameAudio } from "./game-audio";
import "./art-impact.css";

export type Contact = {
  id: string;
  move: BattleMove;
  revision: number;
  stepIndex: number;
  totalSteps: number;
  sound: boolean;
  fx: boolean;
  art: string;
  visual: ArtVisual;
  duration: number;
  /** 战录重演：只放演出，不改血量、不结算（2027-01-02 三轮） */
  replay?: boolean;
};

export function ArtImpact({
  contact,
  field,
  onHit,
}: {
  contact: Contact;
  field: FieldView;
  onHit?: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const { move, sound, fx, art, visual, duration } = contact;
  const phase = move.phase || "strike";
  const kind = impactOf(move);
  const effect = effectOf(art);
  const hitCalledRef = useRef(false);
  // 父组件每渲染一次 onHit 都是新函数（2027-01-02 三轮修）：不挂依赖，否则重渲染就把演出重跑一遍、命中被重排
  const onHitRef = useRef(onHit);
  onHitRef.current = onHit;
  useLayoutEffect(() => {
    hitCalledRef.current = false;
    const layer = root.current;
    const stage = layer?.parentElement;
    if (!layer || !stage) return;
    const locate = (name?: string) => {
      const seat = field.fighters.find((p) => p.name === name);
      const pieces = stage.querySelectorAll<HTMLElement>(".bf-piece");
      return Array.from(pieces).find((el) => el.dataset.seat === seat?.id);
    };
    const from = locate(move.actor),
      to = locate(move.target);
    if (!from || !to) return;
    const sx = from.offsetLeft,
      sy = from.offsetTop - from.offsetHeight * 0.09;
    const tx = to.offsetLeft,
      ty = to.offsetTop - to.offsetHeight * 0.09;
    const dx = tx - sx,
      dy = ty - sy;
    const length = Math.max(1, Math.hypot(dx, dy));
    const solo = from === to;
    const ux = solo ? 1 : dx / length,
      uy = solo ? 0 : dy / length;
    const isBreak = phase === "break" || /破防/.test(move.effect || "");
    const isCounter = phase === "counter";
    const isCombo = phase === "combo";
    const isProtect = phase === "protect" || (kind === "guard" && !!move.ally);
    const isRecoil = phase === "recoil";
    const heavy =
      isBreak || (kind === "hit" && ((move.damage || 0) >= 24 || effect.force >= 10 || move.stance === "heavy"));
    const strong = kind === "hit" || isBreak || isCounter || isCombo || isRecoil;
    layer.style.setProperty("--path", length + "px");
    layer.style.setProperty("--angle", Math.atan2(dy, dx) + "rad");
    layer.style.setProperty("--tx", tx + "px");
    layer.style.setProperty("--ty", ty + "px");
    layer.style.setProperty("--sx", sx + "px");
    layer.style.setProperty("--sy", sy + "px");
    layer.style.setProperty("--dur", duration + "ms");
    layer.style.setProperty(
      "--caption-x",
      Math.min(
        stage.clientWidth * 0.78,
        Math.max(stage.clientWidth * 0.22, (sx + tx) / 2 + (Math.abs(uy) > 0.7 ? 135 : 0)),
      ) + "px",
    );
    layer.style.setProperty(
      "--caption-y",
      Math.max(40, Math.min(stage.clientHeight - 40, solo ? stage.clientHeight / 2 : (sy + ty) / 2)) + "px",
    );
    const hitAt = Math.round(duration * 0.44);
    const fireHit = () => {
      if (hitCalledRef.current) return;
      hitCalledRef.current = true;
      onHitRef.current?.();
      if (sound && kind !== "evade") {
        const sfxKind = isBreak
          ? "break"
          : isCounter
            ? "counter"
            : isCombo
              ? "combo"
              : isRecoil
                ? "recoil"
                : kind === "guard"
                  ? "guard"
                  : heavy
                    ? "heavy"
                    : "hit";
        gameAudio.battleSfx(sfxKind);
      } else if (sound && kind === "evade") {
        gameAudio.battleSfx("evade");
      }
    };
    if (!fx || !layer.animate) {
      fireHit();
      return;
    }
    const animations: Animation[] = [];
    function animate(el: Element | null, frames: Keyframe[]) {
      if (el) animations.push(el.animate(frames, { duration, easing: "linear", fill: "both" }));
    }
    const shake = isBreak ? 20 : heavy ? 16 : isCounter ? 12 : strong ? 10 : kind === "guard" ? 5 : 0;
    const camera = (z: number, d: number, rot = 0) =>
      "translate(" +
      ((stage!.clientWidth / 2 - tx) * (z - 1) + d) +
      "px," +
      ((stage!.clientHeight / 2 - ty) * (z - 1) - d * 0.5) +
      "px) scale(" +
      z +
      ")" +
      (rot ? " rotate(" + rot + "deg)" : "");
    const zoom = isBreak ? 1.19 : heavy ? 1.16 : isCounter ? 1.14 : strong ? 1.11 : 1.05;
    // 0→16% 蓄势预拉，16→44% 弹道飞行推进，44→56/59% 命中硬核顿挫定格，58→70% 猛烈震屏爆裂
    animate(stage, [
      { transform: camera(1, 0) },
      { offset: 0.16, transform: camera(1.03, 0) },
      { offset: 0.44, transform: camera(zoom, 0) },
      { offset: isBreak ? 0.59 : 0.56, transform: camera(zoom, 0) },
      { offset: 0.59, transform: camera(zoom, shake, isBreak ? -0.55 : 0) },
      { offset: 0.64, transform: camera(zoom, -shake * 0.7, isBreak ? 0.42 : 0) },
      { offset: 0.7, transform: camera(zoom - 0.015, shake * 0.28) },
      { offset: 0.88, transform: camera(1.015, 0) },
      { transform: camera(1, 0) },
    ]);
    const scene = stage.closest(".bf-stage")?.querySelector(".bf-scene");
    animate(scene || null, [
      { transform: "scale(1)" },
      { offset: 0.44, transform: "scale(1.08)" },
      { offset: 0.58, transform: "scale(1.08)" },
      { transform: "scale(1)" },
    ]);
    const slide = (x: number, y: number, rot = 0, sxScale = 1, syScale = 1) =>
      "translate(calc(-50% + " +
      x +
      "px),calc(-50% + " +
      y +
      "px))" +
      (rot ? " rotate(" + rot + "deg)" : "") +
      (sxScale !== 1 || syScale !== 1 ? " scale(" + sxScale + "," + syScale + ")" : "");
    const travel = visual === "hidden" || visual === "ranged" ? 16 : Math.min(90, length * 0.25);
    if (!solo && !isRecoil) {
      animate(from, [
        { transform: slide(0, 0) },
        { offset: 0.16, transform: slide(-ux * 14, -uy * 14, -ux * 2.5) },
        { offset: 0.44, transform: slide(ux * travel, uy * travel, ux * 3.5) },
        { offset: 0.56, transform: slide(ux * travel, uy * travel, ux * 3) },
        {
          offset: 0.68,
          transform: kind === "guard" ? slide(ux * (travel - 22), uy * (travel - 22), -ux * 2.5) : slide(ux * travel * 0.4, uy * travel * 0.4),
        },
        { offset: 0.88, transform: slide(0, 0) },
        { transform: slide(0, 0) },
      ]);
    }
    const dodge = kind === "evade";
    const allyEl = isProtect ? locate(move.ally) : undefined;
    if (isProtect && allyEl && !solo) {
      const ax = allyEl.offsetLeft,
        ay = allyEl.offsetTop - allyEl.offsetHeight * 0.09;
      const midX = (sx + ax) / 2 - tx;
      const midY = (sy + ay) / 2 - ty;
      animate(to, [
        { transform: slide(0, 0), filter: "brightness(1)" },
        { offset: 0.18, transform: slide(midX * 0.4, midY * 0.4), filter: "brightness(1.15)" },
        { offset: 0.42, transform: slide(midX + ux * 8, midY + uy * 8), filter: "brightness(1.45)" },
        { offset: 0.57, transform: slide(midX + ux * 8, midY + uy * 8), filter: "brightness(1.55)" },
        { offset: 0.88, transform: slide(0, 0), filter: "brightness(1)" },
        { transform: slide(0, 0), filter: "brightness(1)" },
      ]);
    } else {
      const shift = dodge
        ? slide(solo ? 70 : uy * 68, solo ? -16 : -ux * 68, solo ? 7 : 9)
        : kind === "guard"
          ? slide(ux * 7, uy * 7, -ux * 1.5, 0.96, 1.03)
          : slide(ux * shake * 2.3, uy * shake * 2.3, ux * 5.2, 0.92, 1.07);
      animate(to, [
        { transform: slide(0, 0), filter: "brightness(1)" },
        { offset: dodge ? 0.24 : 0.42, transform: slide(0, 0), filter: "brightness(1)" },
        {
          offset: 0.44,
          transform: shift,
          filter: isBreak ? "brightness(2.3) contrast(1.25)" : strong ? "brightness(2.05) contrast(1.15)" : "brightness(1.25)",
        },
        {
          offset: 0.56,
          transform: shift,
          filter: isBreak ? "brightness(2.1) contrast(1.2)" : strong ? "brightness(1.85)" : "brightness(1.18)",
        },
        { offset: 0.74, transform: dodge ? shift : slide(-ux * 7, -uy * 7), filter: "brightness(1)" },
        { offset: 0.9, transform: slide(0, 0), filter: "brightness(1)" },
        { transform: slide(0, 0), filter: "brightness(1)" },
      ]);
    }
    const timer = window.setTimeout(fireHit, hitAt);
    return () => {
      window.clearTimeout(timer);
      animations.forEach((a) => a.cancel());
    };
  }, [contact, duration, effect.force, field.fighters, fx, kind, move, phase, sound, visual]);
  const label =
    phase === "break" || /破防/.test(move.effect || "")
      ? "破防"
      : phase === "counter"
        ? "反击"
        : phase === "combo"
          ? "追击"
          : phase === "protect"
            ? "挡刀"
            : phase === "recoil"
              ? "反震"
              : kind === "guard"
                ? move.actor === move.target
                  ? "护体"
                  : "招架"
                : kind === "evade"
                  ? "闪身"
                  : "命中";
  const isBreakVisual = phase === "break" || /破防/.test(move.effect || "");
  return (
    <div
      className="art-impact"
      ref={root}
      data-visual={visual}
      data-tone={effect.tone}
      data-contact={kind}
      data-phase={phase}
      aria-hidden="true"
    >
      <div className="art-focus" />
      <div className="art-path">
        <svg viewBox="0 0 500 180" preserveAspectRatio="none">
          {visual === "hidden" ? (
            [-1, 0, 1].map((i) => (
              <g key={i} transform={"translate(" + -18 * Math.abs(i) + " " + i * 40 + ")"}>
                <path d="M0 90 L437 87 L486 90 L436 93Z" fill="currentColor" opacity=".65" />
                <path
                  d="M415 80 L459 82 L500 90 L459 98 L415 100 L437 90Z"
                  fill="#fffbe2"
                  stroke="currentColor"
                  strokeWidth="2"
                />
                <path d="M439 90 L459 84 L498 90Z" fill="#403558" />
              </g>
            ))
          ) : visual === "ranged" ? (
            <>
              <path d="M0 90 L430 80 L500 90 L430 100Z" fill="currentColor" />
              <path d="M0 90 H500" stroke="#fffdf5" strokeWidth="5" />
              {[70, 228, 380].map((x) => (
                <ellipse key={x} cx={x} cy="90" rx="9" ry="42" stroke="currentColor" strokeWidth="2" fill="none" />
              ))}
            </>
          ) : (
            <>
              <path d="M0 88 Q180 29 335 78 T500 90 Q367 120 250 82 T0 88" fill="currentColor" opacity=".54" />
              <path d="M0 90 C180 10 344 152 500 90 Q398 105 248 68 T0 90" fill="#fff9db" />
              <path
                d="M20 101 Q263 17 454 110 M55 73 C260 138 357 47 500 90"
                stroke="currentColor"
                strokeWidth="2"
                fill="none"
              />
            </>
          )}
        </svg>
      </div>
      <div className="art-burst">
        {isBreakVisual && (
          <svg className="art-shatter" viewBox="0 0 200 220">
            <g className="shard-l">
              <path d="M98 12 L18 42 Q12 158 96 208 L86 130 L102 92 L88 52Z" fill="#3a251be0" stroke="currentColor" strokeWidth="4" />
              <path d="M88 52 L102 92 L86 130" stroke="#fff6d6" strokeWidth="3" fill="none" />
            </g>
            <g className="shard-r">
              <path d="M104 12 L182 42 Q188 158 104 208 L94 130 L110 92 L96 52Z" fill="#3a251be0" stroke="currentColor" strokeWidth="4" />
              <path d="M96 52 L110 92 L94 130" stroke="#fff6d6" strokeWidth="3" fill="none" />
            </g>
          </svg>
        )}
        {!isBreakVisual && phase === "counter" && (
          <svg className="art-cross" viewBox="0 0 200 200">
            <path d="M24 30 L176 170 M176 30 L24 170" stroke="currentColor" strokeWidth="14" strokeLinecap="round" opacity=".68" />
            <path d="M28 34 L172 166 M172 34 L28 166" stroke="#fff7dd" strokeWidth="5" strokeLinecap="round" />
          </svg>
        )}
        {!isBreakVisual && (visual === "guard" || phase === "protect") && (
          <svg className="art-shield" viewBox="0 0 200 220">
            <path d="M100 8 L184 40 Q190 160 100 211 Q10 160 16 40Z" fill="#38302499" stroke="currentColor" strokeWidth="5" />
            <path
              d="M100 24 L170 50 Q170 144 100 192 Q30 144 30 50Z M100 39 V176 M44 88 L100 64 L156 88 M46 106 L100 82 L154 106"
              stroke="currentColor"
              strokeWidth="2"
              fill="none"
            />
          </svg>
        )}
        {visual === "light" && (
          <div className="art-gust">
            {[0, 1, 2].map((i) => (
              <b key={i} />
            ))}
          </div>
        )}
        <div className="art-ring" />
        <div className="art-ring inner" />
        {Array.from({ length: 32 }, (_, i) => (
          <i
            key={i}
            style={
              {
                "--a": i * 137.51 + "deg",
                "--r": 56 + ((i * 41) % 115) + "px",
                "--size": 4 + ((i * 3) % 9) + "px",
                "--trail": 12 + ((i * 11) % 45) + "px",
              } as CSSProperties
            }
          />
        ))}
      </div>
      <span className="art-title">
        {move.move}
        <small>{label}</small>
      </span>
    </div>
  );
}

// 指针滑出接招按钮后仍可在原拍松手。跨拍、取消、多指和长距离拖动均不补发。
export function useReleaseGrace(revision:number) {
  const press=useRef<{id:number;button:HTMLButtonElement;revision:number;left?:number}|null>(null);
  const suppress=useRef<HTMLButtonElement|null>(null);
  return (fire:()=>void)=>({
    onPointerDown(event:PointerEvent<HTMLButtonElement>){
      if (!event.isPrimary || event.button!==0) return;
      suppress.current=null;
      press.current={id:event.pointerId,button:event.currentTarget,revision};
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerMove(event:PointerEvent<HTMLButtonElement>){
      const p=press.current;
      if (!p || p.id!==event.pointerId || p.button!==event.currentTarget) return;
      const r=p.button.getBoundingClientRect();
      const distance=Math.max(r.left-event.clientX,event.clientX-r.right,r.top-event.clientY,event.clientY-r.bottom);
      if (distance<=0) p.left=undefined;
      else if (distance>30) {press.current=null;suppress.current=p.button}
      else if (p.left===undefined) p.left=performance.now();
    },
    onPointerCancel(){press.current=null;suppress.current=null},
    onPointerUp(event:PointerEvent<HTMLButtonElement>){
      const p=press.current;
      if (!p||p.id!==event.pointerId) return;
      press.current=null;
      if (p.left===undefined && p.revision===revision) return;
      suppress.current=p.button;
      if (p.left!==undefined && canRelease(performance.now()-p.left,p.revision,revision)) fire();
    },
    onClick(event:{currentTarget:HTMLButtonElement;detail:number}){
      const ignore=suppress.current===event.currentTarget && event.detail!==0;
      suppress.current=null;
      if(!ignore)fire();
    },
  });
}
