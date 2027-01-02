"use client";
import { useLayoutEffect, useRef, type PointerEvent } from "react";
import type { BattleMove } from "@/core/game/battle-types";
import { canRelease, effectOf, impactOf, type ArtVisual } from "@/core/game/study-loadout";
import type { FieldView } from "@/core/game/battle-formation";
import { gameAudio } from "./game-audio";
import { advancePose, deliveryOf, planContact, type FighterBox } from "@/core/game/battle-choreography";
import { battlePainter } from "./battle-paint";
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
  roundIndex?: number;
};

export function ArtImpact({
  contact,
  field,
  onHit,
  onFinish,
}: {
  contact: Contact;
  field: FieldView;
  onHit?: (beat?:number,total?:number) => void;
  onFinish?: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const { move, sound, fx, art, visual, duration } = contact;
  const phase = move.phase || "strike";
  const kind = impactOf(move);
  const delivery = deliveryOf(move, visual);
  const effect = effectOf(art);
  const technique=move.effects?.technique;
  const ward=typeof move.effects?.guardArt==="string" ? effectOf(move.effects.guardArt).tone : undefined;
  const tone=move.signature?.tone || effect.tone;
  const hitCalledRef = useRef(false);
  // 父组件每渲染一次 onHit 都是新函数（2027-01-02 三轮修）：不挂依赖，否则重渲染就把演出重跑一遍、命中被重排
  const onHitRef = useRef(onHit);
  onHitRef.current = onHit;
  const finishRef = useRef(onFinish);
  finishRef.current = onFinish;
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
    const finish = () => finishRef.current?.();
    if (!from || !to) {
      finish();
      return;
    }
    const bounds = stage.getBoundingClientRect();
    const measure = (piece: HTMLElement): FighterBox => {
      const card = piece.getBoundingClientRect();
      const face = piece.querySelector(".bf-face")?.getBoundingClientRect() ?? card;
      return {
        x: face.left - bounds.left + face.width / 2,
        y: face.top - bounds.top + face.height / 2,
        width: face.width, height: face.height,
        left: card.left - bounds.left, top: card.top - bounds.top,
        right: card.right - bounds.left, bottom: card.bottom - bounds.top,
      };
    };
    const actor = measure(from);
    const defender = measure(to);
    const ally = move.ally && locate(move.ally);
    const plan = planContact({
      from: actor, to: defender, ally: ally ? measure(ally) : undefined,
      width: bounds.width, height: bounds.height, move, visual, duration,
    });
    const { x: sx, y: sy } = actor;
    const { x: tx, y: ty } = plan.impact;
    const dx = tx - sx, dy = ty - sy;
    const length = Math.max(1, Math.hypot(dx, dy));
    const solo = from === to;
    const uy = solo ? 0 : dy / length;
    const isBreak = plan.response === "break";
    const isCounter = phase === "counter";
    const isCombo = phase === "combo";
    const isRecoil = phase === "recoil";
    const heavy = isBreak || plan.response === "heavy" || (kind === "hit" && effect.force >= 10);
    const strong = kind === "hit" || isBreak || isCounter || isCombo || isRecoil;
    if (plan.collision) layer.dataset.contactForce = plan.collision.result;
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
    const { hitAt } = plan;
    const multi=move.ultimate && plan.beatTimes.length>1 && (move.damage||0)>=plan.beatTimes.length;
    const fireHit = (count=1) => {
      if (hitCalledRef.current) return;
      hitCalledRef.current = true;
      onHitRef.current?.(1,count);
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
      const end = window.setTimeout(finish, duration);
      return () => window.clearTimeout(end);
    }
    const animations: Animation[] = [];
    // CSS 的 translate 已经居中。这里的 transform 只放以原位为零的像素增量。
    const ease = "cubic-bezier(.38,0,.55,1)";
    // 三次贝塞尔精确表示匀减速位移 2t−t²。其余段保留柔和的起止速度。
    const frame = (at: number, transform: string): Keyframe => ({
      offset: at / duration, transform,
      easing: at === plan.release && plan.collision && plan.collision.result !== "miss"
        ? "cubic-bezier(.333333,.666667,.666667,1)" : ease,
    });
    function animate(el: Element | null, frames: Keyframe[]) {
      if (el) animations.push(el.animate(frames, { duration, fill: "both" }));
    }
    for (const [piece, role] of [[from, "attacker"], [to, "defender"]] as const) {
      if (solo && role === "attacker") continue;
      animate(piece, plan.poses.map((pose) => {
        const { x, y } = pose[role];
        return frame(pose.at, "translate3d(" + x + "px," + y + "px,0)");
      }));
    }
    const paint = battlePainter(layer.querySelector("canvas"), plan, actor, defender, bounds, delivery, to.querySelector("img"), heavy, solo, tone, ward, Boolean(move.ultimate), technique?.triggered ? move.signature?.form : undefined);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const zoom = reduced ? 1 : heavy ? 1.065 : strong ? 1.04 : 1.02;
    const camera = (z: number, d = 0) =>
      "translate3d(" + ((bounds.width / 2 - tx) * (z - 1) + d) + "px," +
      ((bounds.height / 2 - ty) * (z - 1) - d * 0.4) + "px,0) scale(" + z + ")";
    const shake = reduced || kind === "evade" ? 0 : isBreak ? 4 : heavy ? 3 : 1.5;
    const { release } = plan;
    const kick = Math.min(145,(duration-release)*.85);
    animate(stage, [
      frame(0, camera(1)), frame(hitAt, camera(zoom)), frame(release, camera(zoom)),
      frame(release + kick*.45, camera(zoom, shake)), frame(release + kick, camera(zoom, -shake * 0.45)),
      frame(duration, camera(1)),
    ]);
    // 以实际画出的帧计时。首次绘制、切回前台或长任务之后，不能一次追完漏掉的位移。
    if (!layer.getAnimations || !window.requestAnimationFrame) {
      const hit = window.setTimeout(()=>fireHit(), hitAt);
      const end = window.setTimeout(finish, duration);
      return () => {
        window.clearTimeout(hit);
        window.clearTimeout(end);
        animations.forEach((a) => a.cancel());
      };
    }
    // 人物和镜头由合成器插值。转折处或掉帧时才对齐时钟，不逐帧暂停并改写每条动画。
    const tracks = new Set([...animations, ...layer.getAnimations({ subtree:true })]);
    const caption = stage.querySelector(".bf-center");
    if(caption)for(const track of caption.getAnimations())tracks.add(track);
    let start: number | undefined;
    let elapsed = 0;
    let last: number | undefined;
    let beat = 0;
    let raf: number;
    const tick = (now: number) => {
      elapsed = advancePose(plan.poses, elapsed, now - (last ?? now));
      last = now;
      paint?.(elapsed);
      if (start === undefined || Math.abs(now - elapsed - start) > 0.001) {
        start = now - elapsed;
        for(const track of tracks) track.startTime=start;
      }
      while (beat < plan.beatTimes.length && elapsed >= plan.beatTimes[beat]) {
        if (beat === 0) fireHit(multi ? plan.beatTimes.length : 1);
        else {
          if (multi) onHitRef.current?.(beat+1,plan.beatTimes.length);
          if(sound)gameAudio.battleSfx(multi && beat===plan.beatTimes.length-1?"heavy":"combo");
        }
        beat++;
      }
      if (elapsed < duration) raf = window.requestAnimationFrame(tick);
      else finish();
    };
    raf = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(raf);
      animations.forEach((a) => a.cancel());
    };
  }, [contact, duration, tone, effect.force, field.fighters, fx, kind, move, phase, sound, visual]);
  const label =
    /擦中/.test(move.effect || "") ? "擦中" :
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
                  ? move.effects?.step ? "移步" : "闪身"
                  : "命中";
  return (
    <div
      className="art-impact"
      ref={root}
      data-visual={visual}
      data-delivery={delivery}
      data-tone={tone}
      data-form={move.signature?.form}
      data-triggered={technique?.triggered}
      data-ultimate={move.ultimate || undefined}
      data-ward={move.effects?.guardArt?"true":undefined}
      data-contact={kind}
      data-phase={phase}
      aria-hidden="true"
    >
      <div className="art-focus" />
      <canvas className="art-paint" />
      <span className="art-title">
        {move.move}
        <small>{label}</small>
        {technique && move.signature ? <em className="art-reading">{move.signature.form} · {technique.result}</em> :
          typeof move.effects?.feedback === "string" && <em className="art-reading">{move.effects.feedback}</em>}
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
