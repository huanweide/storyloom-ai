import { flourish } from "./battle-flourish";
import { drawUltimateCataclysm } from "./ultimate-cataclysm";
import type { SignatureForm } from "@/core/game/battle-signature";
import type { planContact } from "@/core/game/battle-choreography";
import type { ArtTone, ArtVisual } from "@/core/game/study-loadout";
import {
  particleBudget,
  toneProfile,
  type ArtMotif,
  type RealmCue,
  type UltimateChoreo,
  type WeaponFamily,
} from "@/core/game/battle-fx";
import type { FxStyleSpec } from "./battle-fx-style";

type Plan = ReturnType<typeof planContact>;
type Point = { x: number; y: number };
const tau = Math.PI * 2;
const sat = (a: number) => Math.max(0, Math.min(1, a));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// 与人物的缓入缓出近似对齐。只读已算好的关键帧，绘制期间不测量页面。
function shift(plan: Plan, at: number, role: "attacker" | "defender" = "defender") {
  let i = 1;
  while (i < plan.poses.length - 1 && plan.poses[i].at < at) i++;
  const a = plan.poses[i - 1], b = plan.poses[i];
  const t = sat((at - a.at) / Math.max(1, b.at - a.at));
  const k = a.at === plan.release && plan.collision ? t * (2 - t) : t * t * (3 - 2 * t);
  return { x: mix(a[role].x, b[role].x, k), y: mix(a[role].y, b[role].y, k) };
}

export interface PaintOptions {
  style?: FxStyleSpec;
  family?: WeaponFamily;
  motif?: ArtMotif;
  tier?: 1 | 2 | 3;
  stance?: string;
  allyPoint?: Point;
  realm?: RealmCue;
  force?: number;
  reduced?: boolean;
  clash?: boolean;
  phase?: string;
  spar?: boolean;
  choreo?: UltimateChoreo;
}

export function battlePainter(
  canvas: HTMLCanvasElement | null,
  plan: Plan,
  source: Point,
  target: Point & { width: number; height: number },
  bounds: { width: number; height: number },
  delivery: ArtVisual,
  portrait: HTMLImageElement | null,
  heavy: boolean,
  solo: boolean,
  tone: ArtTone,
  ward: ArtTone | undefined,
  ultimate: boolean,
  form?: SignatureForm,
  opts: PaintOptions = {},
) {
  if (!canvas || !bounds.width || !bounds.height || typeof CanvasRenderingContext2D === "undefined") return;
  const pen = canvas.getContext("2d");
  if (!pen) return;
  const scale = Math.min(2, window.devicePixelRatio || 1);
  const strokeMode = opts.style?.strokeMode || "aura";
  const dissolveMul = opts.style?.dissolveMul ?? 1.24;
  const glowMul = opts.style?.glow ?? 0.78;
  const family: WeaponFamily = opts.family || (delivery === "hidden" ? "hidden" : delivery === "light" ? "step" : "palm");
  const motif: ArtMotif = opts.motif || "plain";
  const tier: 1 | 2 | 3 = opts.tier || (ultimate ? 3 : heavy ? 2 : 1);
  const realm = opts.realm || "even";
  const isClash = !!opts.clash;
  const isCounter = opts.phase === "counter";
  const isCombo = opts.phase === "combo";
  const isProtect = opts.phase === "protect";
  const isRecoil = opts.phase === "recoil";
  const isFeint = opts.stance === "feint";
  const tProfile = toneProfile(tone);

  const end = plan.poses.at(-1)!.at;
  const { hitAt, impact, response } = plan;
  const center = shift(plan, hitAt);
  const air = response === "footwork" || response === "dodge";
  const block = response === "guard";
  const isBreak = response === "break";
  const isGraze = response === "graze";
  const clashPoint = isClash ? { x: (source.x + target.x) / 2, y: (source.y + target.y) / 2 } : impact;
  const slash = Math.atan2(clashPoint.y - source.y, clashPoint.x - source.x);
  const length = Math.hypot(clashPoint.x - source.x, clashPoint.y - source.y);

  const colors: Partial<Record<ArtTone, string>> = {
    sun: "#f6b446",
    ember: "#e85d38",
    petal: "#f085b4",
    frost: "#8ee6fa",
    tide: "#4ebde8",
    ink: "#d4cdc2",
    shadow: "#9f78e8",
    wind: "#74e8cc",
  };
  const hue = air ? "#72f5e4" : block ? (ward ? colors[ward] || "#f5cb66" : "#80d4f5") : colors[tone] || tProfile.primary;
  const flourishes = flourish(pen, tone, delivery, hue, ultimate, form, strokeMode);
  const energy =
    (ultimate ? 1.38 : isBreak ? 1.24 : heavy ? 1.15 : isGraze ? 0.68 : 1) *
    (realm === "crush" ? 1.1 : 1) *
    (opts.spar ? 0.88 : 1);
  const r = Math.max(32, target.width * 0.62) * energy;

  const reach = r * (air ? 2.4 : 3.8) + 8;
  const originMargin = Math.max(66, r * (form === "回澜" ? 1.8 : 1.45));
  const eventAt = form === "追影" ? hitAt : plan.beatTimes.at(-1) ?? hitAt;
  const lifetime = Math.max(1, end - eventAt);
  const dx = plan.poses.map((k) => k.defender.x), dy = plan.poses.map((k) => k.defender.y);
  const bx = air ? target.x : clashPoint.x - center.x;
  const by = air ? target.y : clashPoint.y - center.y;
  const axMin = opts.allyPoint ? Math.min(source.x, opts.allyPoint.x) : source.x;
  const ayMin = opts.allyPoint ? Math.min(source.y, opts.allyPoint.y) : source.y;
  const axMax = opts.allyPoint ? Math.max(source.x, opts.allyPoint.x) : source.x;
  const ayMax = opts.allyPoint ? Math.max(source.y, opts.allyPoint.y) : source.y;

  // 大招天降大片需全屏透视坐标系（从屏幕顶部砸到目标脚下），普通招仍只分配局部包围盒。
  const left = ultimate ? 0 : Math.max(0, Math.floor(Math.min(axMin - originMargin, bx + Math.min(...dx) - reach)));
  const top = ultimate ? 0 : Math.max(0, Math.floor(Math.min(ayMin - originMargin, by + Math.min(...dy) - reach)));
  const w = ultimate ? Math.max(1, Math.ceil(bounds.width)) : Math.max(1, Math.ceil(Math.min(bounds.width, Math.max(axMax + originMargin, bx + Math.max(...dx) + reach))) - left);
  const h = ultimate ? Math.max(1, Math.ceil(bounds.height)) : Math.max(1, Math.ceil(Math.min(bounds.height, Math.max(ayMax + originMargin, by + Math.max(...dy) + reach))) - top);
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  Object.assign(canvas.style, { inset: "auto", left: left + "px", top: top + "px", width: w + "px", height: h + "px" });
  pen.scale(scale, scale);
  pen.translate(-left, -top);
  pen.lineCap = strokeMode === "steel" ? "butt" : "round";

  const makeSparks = (count: number) =>
    Array.from({ length: count }, (_, i) => {
      // 格挡火星沿切线偏斜飞出；反震反向折回；指/剑更收敛。
      const baseAngle = block
        ? slash + (i % 2 ? Math.PI * 0.56 : -Math.PI * 0.56)
        : isRecoil
          ? slash + Math.PI
          : slash;
      const spread = block ? 0.55 : isGraze ? 0.35 : family === "finger" ? 0.72 : family === "sword" ? 1.15 : 1.9;
      const angle = baseAngle + (((i * 2.39996) % (spread * 2)) - spread);
      const v = (0.9 + ((i * 43) % 71) / 42) * r * (isGraze ? 0.68 : family === "finger" ? 0.58 : 1);
      return { x: Math.cos(angle) * v, y: Math.sin(angle) * v, w: 1 + (i % 3) };
    });

  const normalCap = particleBudget(opts.force ?? (heavy ? 12 : 7), ultimate, false, !!opts.reduced);
  const normalCount = Math.max(4, Math.min(normalCap, Math.round(normalCap * (opts.style?.particleMul ?? 1))));
  const fullSparks = makeSparks(normalCount);
  const lowSparks = makeSparks(particleBudget(opts.force ?? 6, ultimate, true, !!opts.reduced));

  const cracks = isBreak
    ? Array.from({ length: 4 }, (_, i) => {
        const a = slash + (i - 1.5) * 0.62;
        return [
          { x: 0, y: 0 },
          { x: Math.cos(a) * r * 0.38, y: Math.sin(a) * r * 0.38 + (i % 2 ? 7 : -6) },
          { x: Math.cos(a + 0.14) * r * 0.78, y: Math.sin(a + 0.14) * r * 0.78 + (i % 2 ? -5 : 8) },
          { x: Math.cos(a - 0.1) * r * 1.15, y: Math.sin(a - 0.1) * r * 1.15 },
        ];
      })
    : [];

  const arc = (x: number, y: number, radius: number, from: number, to: number, color: string, width: number) => {
    pen.beginPath();
    pen.arc(x, y, radius, from, to);
    pen.lineWidth = width;
    pen.strokeStyle = color;
    pen.stroke();
  };
  const flash = (x: number, y: number, radius: number) => {
    const light = pen.createRadialGradient(x, y, 0, x, y, radius);
    const alpha = Math.round(glowMul * 195).toString(16).padStart(2, "0");
    light.addColorStop(0, "#fffff5" + alpha);
    light.addColorStop(0.24, hue + "88");
    light.addColorStop(1, hue + "00");
    pen.fillStyle = light;
    pen.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  };
  function ribbon(ctx: CanvasRenderingContext2D, len: number, bow: number, width: number, color: string) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.48, bow, len, 0);
    ctx.quadraticCurveTo(len * 0.47, bow + width, 0, 0);
    ctx.fillStyle = color;
    ctx.fill();
  }

  return (time: number, lowFps = false) => {
    pen.clearRect(left, top, w, h);
    const p = shift(plan, time);
    const age = time - hitAt;
    const fade = sat((end - time) / (end * 0.22));
    const ribbonLife = Math.round(tProfile.dissolveMs * dissolveMul * 0.78);
    const activeSparks = lowFps ? lowSparks : fullSparks;
    const strokes = [1, 2, 3].map((width) => activeSparks.filter((s) => s.w === width));

    // 0. 自身调息 / 护体（修复 solo 无画面）
    if (solo) {
      flourishes.soloAura(target.x, target.y, r * 0.92, time, end, block || !!ward, lowFps);
      return;
    }

    // 0.1 大招天降连砸大片（陨石 / 巨掌 / 万剑钉地 / 刀潮 / 冰柱极光）
    if (ultimate && opts.choreo) {
      const targetNowX = clashPoint.x + p.x - center.x;
      const targetNowY = clashPoint.y + p.y - center.y;
      drawUltimateCataclysm(pen, {
        choreo: opts.choreo,
        tx: targetNowX,
        ty: targetNowY,
        boundsW: bounds.width,
        boundsH: bounds.height,
        time,
        hitAt,
        end,
        hue,
        accent: tProfile.accent,
        lowFps,
      });
    }

    // 0.5 起手聚气（遮数字也能看出谁先出手、劲从哪聚起）
    if (time < hitAt && !air) {
      const chargeK = sat(time / Math.max(1, hitAt));
      const lines = tier === 3 ? 4 : tier === 2 ? 3 : 2;
      pen.save();
      pen.translate(source.x, source.y);
      pen.rotate(slash);
      pen.globalAlpha = Math.sin(chargeK * Math.PI) * 0.72;
      for (let i = 0; i < lines; i++) {
        const spread = (i - (lines - 1) / 2) * 0.55;
        const rad = r * (0.95 - chargeK * 0.52);
        pen.strokeStyle = i % 2 === 0 ? tProfile.accent : hue;
        pen.lineWidth = tier === 3 ? 2.2 : 1.5;
        pen.beginPath();
        pen.arc(0, 0, Math.max(10, rad), spread - 0.38, spread + 0.38);
        pen.stroke();
      }
      pen.restore();
    }

    // 0.6 代挡援护风弧（清晰交代谁替谁接招）
    if (isProtect && opts.allyPoint && time < hitAt * 1.1) {
      const pk = sat(time / Math.max(1, hitAt));
      pen.save();
      pen.globalAlpha = (1 - pk * 0.6) * 0.78;
      pen.strokeStyle = "#ffe59e";
      pen.lineWidth = 2.6;
      const mx = (opts.allyPoint.x + target.x) / 2;
      const my = (opts.allyPoint.y + target.y) / 2 - 22;
      pen.beginPath();
      pen.moveTo(opts.allyPoint.x, opts.allyPoint.y);
      pen.quadraticCurveTo(mx, my, target.x, target.y);
      pen.stroke();
      pen.restore();
    }

    // 0.7 反击起手「架开折返」冷十字
    if (isCounter && time < hitAt * 0.48) {
      const ck = sat(time / Math.max(1, hitAt * 0.48));
      pen.save();
      pen.translate(source.x, source.y);
      pen.rotate(slash + 0.4);
      pen.globalAlpha = (1 - ck) * 0.9;
      pen.strokeStyle = "#fff5d2";
      pen.lineWidth = 2.4;
      const len = r * (0.28 + ck * 0.35);
      pen.beginPath();
      pen.moveTo(-len, 0);
      pen.lineTo(len, 0);
      pen.moveTo(0, -len * 0.7);
      pen.lineTo(0, len * 0.7);
      pen.stroke();
      pen.restore();
    }

    // 1. 轨迹/飞行段 —— 九类招式各自独立视觉骨架
    if (time > hitAt * 0.1 && age < ribbonLife) {
      // 虚招前摇先画一条半透明虚线试探影，回收后再出实锋。
      if (isFeint && time < hitAt * 0.7) {
        const fk = sat(time / Math.max(1, hitAt * 0.62));
        pen.save();
        pen.translate(source.x, source.y);
        pen.rotate(slash);
        pen.globalAlpha = 0.42 * (1 - fk * 0.4);
        pen.setLineDash([7, 6]);
        pen.strokeStyle = tProfile.accent;
        pen.lineWidth = 2.2;
        pen.beginPath();
        pen.moveTo(0, 0);
        pen.lineTo(length * 0.68 * fk, -8);
        pen.stroke();
        pen.setLineDash([]);
        pen.restore();
      } else {
        const startRatio = isFeint ? 0.62 : 0.12;
        const k = sat((time / Math.max(1, hitAt) - startRatio) / (1 - startRatio));
        const trail = (air ? length * 1.18 : length) * k * k * (3 - 2 * k);
        pen.save();
        pen.translate(source.x, source.y);
        pen.rotate(slash);
        pen.globalAlpha = (air ? 0.5 : 1) * sat(k * 4) * sat(1 - age / ribbonLife);
        // 3D 空间弹道地面投影：拉出「凌空飞过 3D 沙盘」的悬浮立体感。
        if ((delivery === "ranged" || delivery === "hidden" || family === "finger" || family === "palm") && !air) {
          pen.save();
          pen.strokeStyle = "#06080b66";
          pen.lineWidth = 4;
          pen.beginPath();
          pen.moveTo(0, 34);
          pen.lineTo(trail, 34);
          pen.stroke();
          pen.restore();
        }

        if (family === "fist") {
          // 直拳：短促压缩破空音障锥，厚实不飘。
          const head = trail;
          pen.strokeStyle = tProfile.accent;
          pen.lineWidth = 2.8;
          pen.beginPath();
          pen.moveTo(head - r * 0.65, -r * 0.34);
          pen.quadraticCurveTo(head - r * 0.15, -r * 0.12, head + 4, 0);
          pen.quadraticCurveTo(head - r * 0.15, r * 0.12, head - r * 0.65, r * 0.34);
          pen.stroke();
          ribbon(pen, head, -6, 12, hue + "80");
        } else if (family === "palm") {
          // 掌法：推出双层月牙平推气墙 + 卷云仙气尾。
          const wallX = trail;
          pen.strokeStyle = tProfile.accent;
          pen.lineWidth = 3.2;
          pen.beginPath();
          pen.arc(wallX - r * 0.42, 0, r * 0.64, -0.78, 0.78);
          pen.stroke();
          pen.strokeStyle = hue + "b8";
          pen.lineWidth = 6;
          pen.beginPath();
          pen.arc(wallX - r * 0.62, 0, r * 0.58, -0.68, 0.68);
          pen.stroke();
          if (strokeMode === "aura") ribbon(pen, wallX, -r * 0.18, r * 0.36, hue + "42");
        } else if (family === "sword") {
          // 剑法：极细冷冽白核高速一线剑芒。
          ribbon(pen, trail, -r * 0.06, 5.5, hue + "b8");
          ribbon(pen, trail, -r * 0.04, 2.2, "#ffffff");
          if (delivery === "ranged") flash(0, 0, r * 0.24);
        } else if (family === "blade") {
          // 刀法：大开大合宽厚弯月弧斩。
          const bow = -r * 0.88;
          ribbon(pen, trail, bow, strokeMode === "steel" ? 22 : 30, hue + "88");
          ribbon(pen, trail, bow + 4, 8, "#fffce6");
          pen.strokeStyle = tProfile.accent;
          pen.lineWidth = 2.0;
          pen.beginPath();
          pen.moveTo(0, 0);
          pen.quadraticCurveTo(trail * 0.48, bow - 4, trail, 0);
          pen.stroke();
        } else if (family === "pole") {
          // 长兵：笔直寒星枪影 + 螺旋破风气丝。
          ribbon(pen, trail, 0, 5.5, "#fff6dc");
          ribbon(pen, trail, -5, 13, hue + "60");
          pen.strokeStyle = tProfile.accent + "cc";
          pen.lineWidth = 1.6;
          pen.beginPath();
          for (let i = 0; i <= 14; i++) {
            const u = i / 14;
            const px = trail * u;
            const py = Math.sin(u * Math.PI * 3 - time * 0.014) * (10 * (1 - u * 0.4));
            if (i === 0) pen.moveTo(px, py);
            else pen.lineTo(px, py);
          }
          pen.stroke();
          // 命中后回抽冷线
          if (age > 120 && time < plan.release + 140) {
            pen.strokeStyle = "#ffffffaa";
            pen.lineWidth = 1.8;
            pen.beginPath();
            pen.moveTo(trail * 0.35, 0);
            pen.lineTo(trail * 0.92, 0);
            pen.stroke();
          }
        } else if (family === "finger") {
          // 指法：起点星芒 + 极细气针 + 沿途垂直破空小环。
          flash(0, 0, r * 0.24);
          pen.strokeStyle = "#ffffff";
          pen.lineWidth = 2.2;
          pen.beginPath();
          pen.moveTo(0, 0);
          pen.lineTo(trail, 0);
          pen.stroke();
          pen.strokeStyle = hue + "bb";
          pen.lineWidth = 4.6;
          pen.beginPath();
          pen.moveTo(Math.max(0, trail - r * 1.6), 0);
          pen.lineTo(trail, 0);
          pen.stroke();
          for (let i = 1; i <= 3; i++) {
            const rx = trail - i * 24;
            if (rx < 12) continue;
            pen.save();
            pen.translate(rx, 0);
            pen.scale(0.26, 1);
            arc(0, 0, 12 + i * 2.5, 0, tau, hue + "bb", 1.8);
            pen.restore();
          }
        } else if (family === "hidden") {
          // 暗器：一主两副错落三线极速寒芒。
          for (let i = -1; i <= 1; i++) {
            pen.save();
            pen.translate(trail - 14 * Math.abs(i), i * 14);
            ribbon(pen, -Math.min(82, trail), 0, 3.0, "#dcd0ff");
            pen.beginPath();
            pen.moveTo(0, 0);
            pen.lineTo(-22, -4);
            pen.lineTo(-16, 3);
            pen.closePath();
            pen.fillStyle = "#fffade";
            pen.fill();
            pen.restore();
          }
        } else {
          // ranged 远程气劲 / 拂尘 / 音波：灵气叠环推进。
          flash(0, 0, r * 0.28);
          ribbon(pen, trail, -r * 0.3, 12, hue + "55");
          ribbon(pen, trail, r * 0.3, -12, hue + "55");
          for (let i = 0; i < 2; i++) {
            const rx = trail - i * 28;
            if (rx < 8) continue;
            pen.save();
            pen.translate(rx, 0);
            pen.scale(0.35, 1);
            arc(0, 0, r * (0.28 + i * 0.14), 0, tau, tProfile.accent, 2.2);
            pen.restore();
          }
          flash(trail, 0, r * 0.38);
        }

        if (!lowFps && (!air || age < 0)) flourishes.lead(trail, r, time, k);
        pen.restore();
      }
    }

    // 2. 绝技四形（仅 technique.triggered 为真时传入 form）
    if (form && time >= eventAt) {
      const attacker = form === "回澜" ? shift(plan, time, "attacker") : null;
      const fx = (air ? target.x : clashPoint.x - center.x) + p.x;
      const fy = (air ? target.y : clashPoint.y - center.y) + p.y;
      pen.save();
      pen.globalAlpha = fade;
      flourishes.technique(fx, fy, source.x + (attacker?.x ?? 0), source.y + (attacker?.y ?? 0), r, slash, (time - eventAt) / lifetime);
      pen.restore();
    }

    // 3. 闪避 / 身法残影
    if (air) {
      const alpha = sat(time / Math.max(1, hitAt * 0.35)) * fade;
      const x = target.x + p.x, y = target.y + p.y;
      pen.save();
      if (response === "footwork" && portrait?.naturalWidth && portrait.complete) {
        for (let i = 3; i > 0; i--) {
          const tail = shift(plan, Math.max(0, time - i * 92));
          pen.globalAlpha = alpha * (0.34 - i * 0.06);
          pen.drawImage(portrait, target.x + tail.x - target.width / 2, target.y + tail.y - target.height / 2, target.width, target.height);
        }
      }
      pen.globalAlpha = alpha;
      if (response === "footwork") {
        flourishes.steps(target.x, target.y + target.height * 0.48, r, sat(time / Math.max(1, hitAt)));
        if (age >= 0) flourishes.steps(x, y + target.height * 0.48, r, sat(age / 450));
      }
      pen.translate(x, y);
      pen.rotate(-0.22);
      for (let i = 0; i < 2; i++) {
        pen.save();
        pen.scale(1, 0.3 + i * 0.06);
        const spin = time * 0.005 + i * 2.1;
        arc(0, 0, r * (1.2 + i * 0.22), spin, spin + 4.0, i === 1 ? "#efffff" : hue, 2.4 - i * 0.5);
        pen.restore();
      }
      pen.restore();
      return;
    }

    if (age < 0) return;

    // 4. 命中 / 格挡 / 破防 / 擦中 / 对轰 / 追击 / 反震 —— 按招式族区别收锋
    const x = clashPoint.x + p.x - center.x;
    const y = clashPoint.y + p.y - center.y;
    const beatLife = Math.max(360, tProfile.dissolveMs * dissolveMul);

    for (const beat of plan.beatTimes) {
      const k = (time - beat) / beatLife;
      if (k < 0 || k > 1) continue;
      const f = (1 - k) * (1 - k);
      pen.save();
      pen.globalAlpha = fade * (1 - k);

      if (isGraze) {
        pen.save();
        pen.translate(x, y);
        pen.rotate(slash);
        pen.strokeStyle = "#ffd9b6";
        pen.lineWidth = 2.6 * f + 0.8;
        pen.beginPath();
        pen.moveTo(-r * 0.65, -4);
        pen.lineTo(r * 0.65, 4);
        pen.stroke();
        pen.restore();
      } else if (realm === "dissipate") {
        arc(x, y, r * (0.45 + 0.55 * (1 - f)), slash + 1.8, slash + 4.48, hue, 3.5 * f + 1);
      } else if (isRecoil) {
        // 反震：波形从护体折返指向出招者
        arc(x, y, r * (0.35 + (1 - f) * 0.9), slash + Math.PI - 1.1, slash + Math.PI + 1.1, hue, 3.6 * f + 1);
        arc(x, y, r * (0.2 + (1 - f) * 0.65), slash + Math.PI - 0.8, slash + Math.PI + 0.8, "#f3e6ff", 2);
      } else {
        flash(x, y, r * (family === "finger" ? 0.38 : 0.54) + r * f * 0.62);
        if (!block) flourishes.impact(x, y, r, k, slash, time - beat);
        if (!block && !lowFps) flourishes.motifOverlay(x, y, r, k, slash, motif, tier);

        const radius = r * (0.28 + 1.4 * (1 - f));
        if (block) {
          if (ward) {
            pen.save();
            pen.translate(x, y);
            pen.rotate(slash);
            for (let i = 0; i < 3; i++) {
              arc(0, 0, r * (0.72 + i * 0.18 + 0.28 * k), Math.PI * 0.35, Math.PI * 1.65, i === 1 ? "#fff6bd" : hue, 3.8 - i);
            }
            pen.restore();
          }
          arc(x, y, radius, slash + 2, slash + 4.28, hue, 4.5);
          arc(x, y, radius * 0.91, slash + 1.8, slash + 4.48, "#f4ffff", 2);
        } else {
          if (isBreak && time - beat < 260) {
            pen.save();
            pen.translate(x, y);
            pen.strokeStyle = "#fff6cf";
            pen.lineWidth = 2.4;
            for (const line of cracks) {
              pen.beginPath();
              line.forEach((pt, idx) => (idx === 0 ? pen.moveTo(pt.x, pt.y) : pen.lineTo(pt.x, pt.y)));
              pen.stroke();
            }
            pen.restore();
          }
          if (isCombo) {
            arc(x, y, radius * 0.72, slash - 1.3, slash + 1.3, tProfile.accent + "bb", 2.0 * f + 0.8);
          }

          if (family === "sword") {
            // 剑：干脆斜十字收锋星芒
            pen.save();
            pen.translate(x, y);
            pen.rotate(slash - 0.65);
            ribbon(pen, r * 1.85, -4, 8 * f + 1, "#ffffff");
            ribbon(pen, -r * 1.35, -4, 6 * f + 1, hue);
            pen.rotate(Math.PI / 2);
            ribbon(pen, r * 0.85, -3, 5 * f + 0.8, "#fffef0");
            ribbon(pen, -r * 0.85, -3, 5 * f + 0.8, hue);
            pen.restore();
          } else if (family === "finger") {
            // 指：紧凑点穴星簇（绝不炸大圈）
            pen.save();
            pen.translate(x, y);
            for (let i = 0; i < 4; i++) {
              pen.rotate(Math.PI / 4);
              pen.strokeStyle = i % 2 === 0 ? "#ffffff" : hue;
              pen.lineWidth = 2.2 * f + 0.6;
              pen.beginPath();
              pen.moveTo(-r * 0.42 * (1 - f * 0.3), 0);
              pen.lineTo(r * 0.42 * (1 - f * 0.3), 0);
              pen.stroke();
            }
            pen.restore();
          } else if (family === "fist") {
            // 拳：厚重双层寸劲震环
            arc(x, y, radius * 0.86, 0, tau, hue, 4.4 * f + 1.2);
            arc(x, y, radius * 0.56, 0, tau, "#fffbe8", 2.6 * f + 0.8);
          } else if (family === "palm") {
            // 掌：气浪沿受击者背后扇形排开
            arc(x, y, radius, slash - 1.15, slash + 1.15, tProfile.accent, 3.6 * f + 1);
            arc(x, y, radius * 0.8, slash - 0.9, slash + 0.9, hue, 2.4 * f + 1);
          } else if (isClash) {
            pen.save();
            pen.translate(x, y);
            pen.rotate(slash + Math.PI / 2);
            ribbon(pen, r * 1.25, -5, 10 * f + 1, "#fff6d8");
            ribbon(pen, -r * 1.25, -5, 10 * f + 1, hue);
            pen.restore();
          } else {
            // 统一落到受击者底座的 2.5D 透视地面波纹，去掉廉价扁平正圆与大白条。
            pen.save();
            pen.translate(x, y + 32);
            pen.scale(1, 0.38);
            arc(0, 0, radius, 0, tau, hue, 3.2 * f + 1);
            arc(0, 0, radius * 0.72, slash - 1.8, slash + 1.8, "#fffce9", 2.0);
            pen.restore();
          }
        }
      }

      // 合并火花描边（最多 3 次 stroke 调用）
      const m = 1 - f, fall = r * k * k;
      for (const group of strokes) {
        if (!group.length) continue;
        pen.beginPath();
        for (const spark of group) {
          const x1 = x + spark.x * m, y1 = y + spark.y * m + fall;
          pen.moveTo(x1, y1);
          if (tone === "petal" && !block) pen.quadraticCurveTo(x1 + 10 * f, y1 - 9 * f, x1 - 5 * f, y1 - 8 * f);
          else pen.lineTo(x + spark.x * (m - 0.19 * f), y + spark.y * (m - 0.19 * f) + fall);
        }
        pen.lineWidth = group[0].w;
        pen.strokeStyle = group[0].w === 2 ? "#fffceb" : hue;
        pen.stroke();
      }
      pen.restore();
    }

    // 5. 境界压制：迟 180ms 的沉重余波环。
    if (realm === "crush" && age >= 180 && age < 680) {
      const ek = (age - 180) / 500;
      pen.save();
      pen.globalAlpha = fade * (1 - ek) * 0.72;
      arc(x, y, r * (0.5 + ek * 1.85), 0, tau, hue, 3 * (1 - ek) + 1);
      pen.restore();
    }
  };
}
