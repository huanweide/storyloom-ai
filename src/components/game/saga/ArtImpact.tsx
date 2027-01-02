"use client";
import { useLayoutEffect, useRef, type PointerEvent } from "react";
import type { BattleMove } from "@/core/game/battle-types";
import { canRelease, effectOf, impactOf, type ArtVisual } from "@/core/game/study-loadout";
import type { FieldView } from "@/core/game/battle-formation";
import { gameAudio } from "./game-audio";
import { advancePose, deliveryOf, planContact, type FighterBox } from "@/core/game/battle-choreography";
import {
  artMotif,
  attackDirection,
  detailTier,
  intensityOf,
  motionProfile,
  realmCue,
  ultimateIdentity,
  weaponFamily,
} from "@/core/game/battle-fx";
import { fxStyleSpec } from "./battle-fx-style";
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
  onHit?: (beat?: number, total?: number) => void;
  onFinish?: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const { move, sound, fx, art, visual, duration } = contact;
  const phase = move.phase || "strike";
  const kind = impactOf(move);
  const delivery = deliveryOf(move, visual);
  const effect = effectOf(art);
  const technique = move.effects?.technique;
  const ward = typeof move.effects?.guardArt === "string" ? effectOf(move.effects.guardArt).tone : undefined;
  const tone = move.signature?.tone || effect.tone;
  const family = weaponFamily(art, delivery);
  const motif = artMotif(art);
  const tier = detailTier(effect.force, Boolean(move.ultimate));
  const styleSpec = fxStyleSpec();
  const targetMax = field.fighters.find((p) => p.name === move.target)?.max ?? 100;
  const rCue = realmCue(move, targetMax);
  const intensity = intensityOf(move, field.venue);
  const isClash = /对轰/.test(move.effect || "");
  const isSpar = field.venue === "spar";
  const hitCalledRef = useRef(false);
  const finishedRef = useRef(false);
  // 父组件每渲染一次 onHit 都是新函数（2027-01-02 三轮修）：不挂依赖，否则重渲染就把演出重跑一遍、命中被重排
  const onHitRef = useRef(onHit);
  onHitRef.current = onHit;
  const finishRef = useRef(onFinish);
  finishRef.current = onFinish;

  useLayoutEffect(() => {
    hitCalledRef.current = false;
    finishedRef.current = false;
    const layer = root.current;
    const stage = layer?.parentElement;
    if (!layer || !stage) return;

    const finish = () => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      finishRef.current?.();
    };
    const locate = (name?: string) => {
      const seat = field.fighters.find((p) => p.name === name);
      const pieces = stage.querySelectorAll<HTMLElement>(".bf-piece");
      return Array.from(pieces).find((el) => el.dataset.seat === seat?.id);
    };
    const from = locate(move.actor);
    const to = locate(move.target || move.actor);

    const fireHit = (count = 1) => {
      if (hitCalledRef.current) return;
      hitCalledRef.current = true;
      onHitRef.current?.(1, count);
      if (sound && kind !== "evade") {
        const sfxKind = phase === "break" || /破防/.test(move.effect || "")
          ? "break"
          : phase === "counter"
            ? "counter"
            : phase === "combo"
              ? "combo"
              : phase === "recoil"
                ? "recoil"
                : kind === "guard"
                  ? "guard"
                  : intensity >= 0.62
                    ? "heavy"
                    : "hit";
        gameAudio.battleSfx(sfxKind);
      } else if (sound && kind === "evade") {
        gameAudio.battleSfx("evade");
      }
    };

    // 看门狗：无论 rAF / animationend 是否正常触发，超时必补发未落命中并推进回合，绝不卡死。
    const watchdog = window.setTimeout(() => {
      fireHit();
      finish();
    }, duration + 400);

    if (!from || !to) {
      fireHit();
      const end = window.setTimeout(finish, Math.min(duration, 240));
      return () => {
        window.clearTimeout(watchdog);
        window.clearTimeout(end);
      };
    }

    const bounds = stage.getBoundingClientRect();
    const measure = (piece: HTMLElement): FighterBox => {
      const card = piece.getBoundingClientRect();
      const face = piece.querySelector(".bf-face")?.getBoundingClientRect() ?? card;
      return {
        x: face.left - bounds.left + face.width / 2,
        y: face.top - bounds.top + face.height / 2,
        width: face.width,
        height: face.height,
        left: card.left - bounds.left,
        top: card.top - bounds.top,
        right: card.right - bounds.left,
        bottom: card.bottom - bounds.top,
      };
    };
    const actor = measure(from);
    const defender = measure(to);
    const allyEl = move.ally ? locate(move.ally) : undefined;
    const allyBox = allyEl ? measure(allyEl) : undefined;
    const profile = motionProfile(move, family);
    const plan = planContact({
      from: actor,
      to: defender,
      ally: allyBox,
      width: bounds.width,
      height: bounds.height,
      move,
      visual,
      duration,
      profile,
    });
    const { x: sx, y: sy } = actor;
    const { x: tx, y: ty } = plan.impact;
    const dx = tx - sx, dy = ty - sy;
    const length = Math.max(1, Math.hypot(dx, dy));
    const solo = from === to;
    const fromDir = attackDirection(dx, dy);
    const uy = solo ? 0 : dy / length;
    layer.dataset.fromDir = fromDir;
    if (!solo) {
      from.dataset.striking = "true";
      to.dataset.hitFrom = fromDir;
      to.dataset.hitTone = tone;
    }
    const clearPieceMarks = () => {
      delete from.dataset.striking;
      delete to.dataset.hitFrom;
      delete to.dataset.hitTone;
    };
    const isBreak = plan.response === "break";
    const isCounter = phase === "counter";
    const isCombo = phase === "combo";
    const isRecoil = phase === "recoil";
    const heavy = isBreak || plan.response === "heavy" || (kind === "hit" && effect.force >= 10 && (move.damage || 0) > 0);
    const strong = kind === "hit" || isBreak || isCounter || isCombo || isRecoil;
    if (plan.collision) layer.dataset.contactForce = plan.collision.result;
    layer.style.setProperty("--dur", duration + "ms");
    layer.style.setProperty("--fx-dim", String(styleSpec.backdropDim));
    layer.style.setProperty("--fx-glow", String(styleSpec.glow));
    const cx = isClash ? (sx + defender.x) / 2 : tx;
    const cy = isClash ? (sy + defender.y) / 2 : ty;
    layer.style.setProperty("--impact-x", Math.round(cx) + "px");
    layer.style.setProperty("--impact-y", Math.round(cy) + "px");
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
    const multi = move.ultimate && plan.beatTimes.length > 1 && (move.damage || 0) >= plan.beatTimes.length;
    const reduced = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) layer.dataset.reduced = "true";
    else delete layer.dataset.reduced;

    // 演出途中窗口缩放/换位：立即补发未落命中并收尾，下一镜会重新测量锚点。
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      const initW = Math.round(bounds.width);
      const initH = Math.round(bounds.height);
      ro = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (!rect) return;
        if (Math.abs(rect.width - initW) > 6 || Math.abs(rect.height - initH) > 6) {
          fireHit();
          finish();
        }
      });
      ro.observe(stage);
    }

    if (!fx || !layer.animate) {
      fireHit();
      const end = window.setTimeout(finish, duration);
      return () => {
        window.clearTimeout(watchdog);
        window.clearTimeout(end);
        ro?.disconnect();
        clearPieceMarks();
      };
    }

    const animations: Animation[] = [];
    const ease = "cubic-bezier(.38,0,.55,1)";
    const frame = (at: number, transform: string): Keyframe => ({
      offset: at / duration,
      transform,
      easing:
        at === plan.release && plan.collision && plan.collision.result !== "miss"
          ? "cubic-bezier(.333333,.666667,.666667,1)"
          : ease,
    });
    function animate(el: Element | null, frames: Keyframe[]) {
      if (el) animations.push(el.animate(frames, { duration, fill: "both" }));
    }
    const moveScale = reduced ? 0.15 : isSpar ? 0.85 : 1;
    const tiltSign = sx <= tx ? 1 : -1;
    for (const [piece, role] of [[from, "attacker"], [to, "defender"]] as const) {
      if (solo && role === "attacker") continue;
      if (reduced) {
        animate(
          piece,
          plan.poses.map((pose) => {
            const { x, y } = pose[role];
            return frame(pose.at, `translate3d(${x * moveScale}px,${y * moveScale}px,0)`);
          }),
        );
        continue;
      }
      const isGuard = plan.response === "guard" || phase === "protect";
      const isEvade = plan.response === "dodge" || plan.response === "footwork";
      const isGraze = plan.response === "graze";
      const isFeint = move.stance === "feint";
      const frames: Keyframe[] = plan.poses.map((pose, idx) => {
        const { x, y } = pose[role];
        const isHitPhase = pose.at >= plan.hitAt && pose.at <= plan.release;
        const isWindup = idx === 1;
        let baseZ = 0;
        let rx = 7;
        let ry = 0;
        let rz = 0;
        let sc = 1;

        if (role === "attacker") {
          if (isRecoil) {
            baseZ = isHitPhase ? -14 : 0;
            rx = isHitPhase ? -16 : 7;
          } else if (isCounter) {
            baseZ = isWindup ? -8 : isHitPhase ? 28 : 4;
            rx = isWindup ? -9 : isHitPhase ? 16 : 7;
            ry = isHitPhase ? tiltSign * 10 : 0;
          } else if (isFeint && idx === 2) {
            baseZ = 14;
            rx = 11;
            ry = tiltSign * 6;
          } else if (isFeint && idx === 3) {
            baseZ = 2;
            rx = 4;
            ry = 0;
          } else {
            baseZ = isHitPhase ? 24 : 4;
            rx = isHitPhase ? (isFeint ? 15 : 13) : 7;
            ry = isHitPhase ? tiltSign * 9 : 0;
          }
        } else {
          if (isEvade) {
            baseZ = isHitPhase ? 20 : 0;
            rx = isHitPhase ? 5 : 7;
            ry = isHitPhase ? -tiltSign * 34 : 0;
            rz = isHitPhase ? -tiltSign * 6 : 0;
          } else if (isGuard) {
            baseZ = isHitPhase ? 12 : 0;
            rx = isHitPhase ? 4 : 7;
            ry = isHitPhase ? -tiltSign * 22 : 0;
          } else if (isGraze) {
            baseZ = isHitPhase ? -4 : 0;
            rx = isHitPhase ? -6 : 7;
            ry = isHitPhase ? -tiltSign * 16 : 0;
          } else if (isBreak) {
            baseZ = isHitPhase ? -22 : 0;
            rx = isHitPhase ? -30 : 7;
            ry = isHitPhase ? -tiltSign * 18 : 0;
            rz = isHitPhase ? -tiltSign * 8 : 0;
            sc = isHitPhase ? 0.93 : 1;
          } else {
            baseZ = isHitPhase ? -16 : 0;
            rx = isHitPhase ? (move.ultimate || heavy ? -22 : -14) : 7;
            ry = isHitPhase ? -tiltSign * 12 : 0;
            sc = isHitPhase && (move.ultimate || heavy) ? 0.95 : 1;
          }
        }
        return frame(
          pose.at,
          `translate3d(${x * moveScale}px,${y * moveScale}px,${baseZ}px) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg) scale(${sc})`,
        );
      });
      // 大招受击方在连砸期间追加 5 次高频压震（砸！砸！砸！砸！砸！）
      if (move.ultimate && role === "defender") {
        const slamSpan = Math.max(480, duration - plan.hitAt - 220);
        for (let i = 0; i < 5; i++) {
          const st = Math.min(duration - 40, plan.hitAt + Math.round((slamSpan * i) / 5));
          const p0 = plan.poses[Math.min(2, plan.poses.length - 1)].defender;
          frames.push(frame(st, `translate3d(${p0.x * moveScale}px,${p0.y * moveScale + (i % 2 ? 7 : 10)}px,-22px) rotateX(-24deg) rotateY(${i % 2 ? 12 : -12}deg) scale(0.92)`));
          frames.push(frame(Math.min(duration - 10, st + 85), `translate3d(${p0.x * moveScale}px,${p0.y * moveScale - 4}px,4px) rotateX(4deg) rotateY(0deg) scale(1.01)`));
        }
        frames.sort((a, b) => (a.offset ?? 0) - (b.offset ?? 0));
      }
      animate(piece, frames);
    }

    const ultId = move.ultimate
      ? ultimateIdentity({
          actor: move.actor,
          title: move.signature?.title || move.move,
          tone,
          family,
          form: move.signature?.form,
        })
      : undefined;

    const paint = battlePainter(
      layer.querySelector("canvas"),
      plan,
      actor,
      defender,
      bounds,
      delivery,
      to.querySelector("img"),
      heavy,
      solo,
      tone,
      ward,
      Boolean(move.ultimate),
      technique?.triggered ? move.signature?.form : undefined,
      {
        style: styleSpec,
        family,
        motif,
        tier,
        stance: move.stance,
        allyPoint: allyBox ? { x: allyBox.x, y: allyBox.y } : undefined,
        realm: rCue,
        force: effect.force,
        reduced,
        clash: isClash,
        phase,
        spar: isSpar,
        choreo: ultId?.choreo,
      },
    );

    const zoom = reduced ? 1 : heavy ? styleSpec.cameraZoom + 0.012 : strong ? styleSpec.cameraZoom : 1.015;
    const camera = (z: number, d = 0) =>
      `translate3d(${(bounds.width / 2 - tx) * (z - 1) + d}px,${(bounds.height / 2 - ty) * (z - 1) - d * 0.4}px,0) scale(${z})`;
    const shake = reduced || kind === "evade" ? 0 : isBreak ? styleSpec.shake * 1.25 : heavy ? styleSpec.shake : styleSpec.shake * 0.45;
    const { release } = plan;
    const kick = Math.min(145 * styleSpec.pushMs, (duration - release) * 0.85);
    if (!reduced) {
      animate(stage, [
        frame(0, camera(1)),
        frame(hitAt, camera(zoom)),
        frame(release, camera(zoom)),
        frame(release + kick * 0.45, camera(zoom, shake)),
        frame(release + kick, camera(zoom, -shake * 0.45)),
        frame(duration, camera(1)),
      ]);
    }

    if (!layer.getAnimations || !window.requestAnimationFrame) {
      const hit = window.setTimeout(() => fireHit(), hitAt);
      const end = window.setTimeout(finish, duration);
      return () => {
        window.clearTimeout(watchdog);
        window.clearTimeout(hit);
        window.clearTimeout(end);
        ro?.disconnect();
        clearPieceMarks();
        animations.forEach((a) => a.cancel());
      };
    }

    const tracks = new Set([...animations, ...layer.getAnimations({ subtree: true })]);
    const caption = stage.querySelector(".bf-center");
    if (caption) for (const track of caption.getAnimations()) tracks.add(track);
    let start: number | undefined;
    let elapsed = 0;
    let last: number | undefined;
    let beat = 0;
    let raf: number;
    const frameWindow: number[] = [];
    const tick = (now: number) => {
      if (finishedRef.current) return;
      const frameMs = Math.max(0, now - (last ?? now));
      if (last !== undefined) {
        frameWindow.push(frameMs);
        if (frameWindow.length > 6) frameWindow.shift();
      }
      const avgFrameMs = frameWindow.length >= 4
        ? frameWindow.reduce((sum, v) => sum + v, 0) / frameWindow.length
        : 16;
      const lowFps = avgFrameMs > 26;
      elapsed = reduced ? Math.min(duration, elapsed + frameMs) : advancePose(plan.poses, elapsed, frameMs);
      last = now;
      paint?.(reduced ? hitAt : elapsed, lowFps);
      if (start === undefined || Math.abs(now - elapsed - start) > 0.001) {
        start = now - elapsed;
        for (const track of tracks) track.startTime = start;
      }
      while (beat < plan.beatTimes.length && elapsed >= plan.beatTimes[beat]) {
        if (beat === 0) fireHit(multi ? plan.beatTimes.length : 1);
        else {
          if (multi) onHitRef.current?.(beat + 1, plan.beatTimes.length);
          if (sound) gameAudio.battleSfx(multi && beat === plan.beatTimes.length - 1 ? "heavy" : "combo");
        }
        beat++;
      }
      if (elapsed < duration) raf = window.requestAnimationFrame(tick);
      else finish();
    };
    raf = window.requestAnimationFrame(tick);
    return () => {
      window.clearTimeout(watchdog);
      window.cancelAnimationFrame(raf);
      ro?.disconnect();
      clearPieceMarks();
      animations.forEach((a) => a.cancel());
    };
  }, [contact, duration, tone, effect.force, field.fighters, fx, kind, move, phase, sound, visual, family, motif, tier, styleSpec, rCue, intensity, isClash, isSpar]);

  const label =
    /擦中/.test(move.effect || "") ? "擦中" :
    isClash ? "对轰" :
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
                  : kind === "quiet"
                    ? move.actor === move.target ? "调息" : "虚晃"
                    : "命中";
  return (
    <div
      className="art-impact"
      ref={root}
      data-visual={visual}
      data-delivery={delivery}
      data-tone={tone}
      data-style={styleSpec.id}
      data-family={family}
      data-motif={motif}
      data-tier={tier}
      data-realm={rCue}
      data-clash={isClash ? "true" : undefined}
      data-form={move.signature?.form}
      data-triggered={technique?.triggered}
      data-ultimate={move.ultimate || undefined}
      data-ward={move.effects?.guardArt ? "true" : undefined}
      data-contact={kind}
      data-phase={phase}
      aria-hidden="true"
    >
      <div className="art-focus" />
      <canvas className="art-paint" />
      <span className="art-title">
        {move.move}
        <small>{label}</small>
        {technique && move.signature ? (
          <em className="art-reading">{move.signature.form} · {technique.result}</em>
        ) : (
          typeof move.effects?.feedback === "string" && <em className="art-reading">{move.effects.feedback}</em>
        )}
      </span>
    </div>
  );
}

// 指针滑出接招按钮后仍可在原拍松手。跨拍、取消、多指和长距离拖动均不补发。
export function useReleaseGrace(revision: number) {
  const press = useRef<{ id: number; button: HTMLButtonElement; revision: number; left?: number } | null>(null);
  const suppress = useRef<HTMLButtonElement | null>(null);
  return (fire: () => void) => ({
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (!event.isPrimary || event.button !== 0) return;
      suppress.current = null;
      press.current = { id: event.pointerId, button: event.currentTarget, revision };
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      const p = press.current;
      if (!p || p.id !== event.pointerId || p.button !== event.currentTarget) return;
      const r = p.button.getBoundingClientRect();
      const distance = Math.max(r.left - event.clientX, event.clientX - r.right, r.top - event.clientY, r.bottom - event.clientY);
      if (distance <= 0) p.left = undefined;
      else if (distance > 30) { press.current = null; suppress.current = p.button; }
      else if (p.left === undefined) p.left = performance.now();
    },
    onPointerCancel() { press.current = null; suppress.current = null; },
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      const p = press.current;
      if (!p || p.id !== event.pointerId) return;
      press.current = null;
      if (p.left === undefined && p.revision === revision) return;
      suppress.current = p.button;
      if (p.left !== undefined && canRelease(performance.now() - p.left, p.revision, revision)) fire();
    },
    onClick(event: { currentTarget: HTMLButtonElement; detail: number }) {
      const ignore = suppress.current === event.currentTarget && event.detail !== 0;
      suppress.current = null;
      if (!ignore) fire();
    },
  });
}
