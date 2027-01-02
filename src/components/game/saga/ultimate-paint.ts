/**
 * 火影式奥义 Cut-in 专属 Canvas 2D 渲染器。
 * 零依赖、确定性、按 UltimateIdentity 绘制：
 *   1. 底韵气雾与高速集中线
 *   2. 6 种个人专属仙气阵纹（emblem）
 *   3. 6 种五拍专属演武（choreo）
 *   4. 绝技四形收尾印记
 */
import type { ArtTone } from "@/core/game/study-loadout";
import { toneProfile, type UltimateIdentity } from "@/core/game/battle-fx";
import type { SignatureForm } from "@/core/game/battle-signature";

export interface UltimatePaintOptions {
  identity: UltimateIdentity;
  tone: ArtTone;
  form?: SignatureForm;
  phase: "pause" | "sustain" | "done";
  beat: number;
  progress: number;
  still: boolean;
}

const TAU = Math.PI * 2;
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

function drawEmblem(
  c: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  rot: number,
  id: UltimateIdentity,
  primary: string,
  accent: string,
  alpha: number,
) {
  c.save();
  c.translate(cx, cy);
  c.rotate(rot);
  c.globalAlpha = alpha;
  c.strokeStyle = accent;
  c.fillStyle = primary;

  switch (id.emblem) {
    case "taiji-cloud": {
      c.lineWidth = 2.6;
      c.beginPath();
      c.arc(0, 0, r, 0, TAU);
      c.stroke();
      c.strokeStyle = primary;
      c.lineWidth = 1.6;
      c.setLineDash([12, 8]);
      c.beginPath();
      c.arc(0, 0, r * 0.84, 0, TAU);
      c.stroke();
      c.setLineDash([]);
      // 双鱼阴阳流弧
      for (let i = 0; i < 2; i++) {
        c.save();
        c.rotate(i * Math.PI);
        c.fillStyle = i === 0 ? accent + "42" : primary + "38";
        c.beginPath();
        c.arc(0, -r * 0.3, r * 0.3, -Math.PI / 2, Math.PI / 2);
        c.arc(0, r * 0.3, r * 0.3, Math.PI / 2, -Math.PI / 2, true);
        c.arc(0, 0, r * 0.6, Math.PI / 2, -Math.PI / 2, true);
        c.closePath();
        c.fill();
        c.fillStyle = i === 0 ? "#ffffffcc" : primary;
        c.beginPath();
        c.arc(0, -r * 0.3, r * 0.08, 0, TAU);
        c.fill();
        c.restore();
      }
      break;
    }
    case "solar-wheel": {
      c.lineWidth = 2.8;
      c.beginPath();
      c.arc(0, 0, r * 0.88, 0, TAU);
      c.stroke();
      c.lineWidth = 1.8;
      c.beginPath();
      c.arc(0, 0, r * 0.62, 0, TAU);
      c.stroke();
      // 16 道日轮芒刺
      for (let i = 0; i < 16; i++) {
        const a = (i * TAU) / 16;
        const inner = r * (i % 2 === 0 ? 0.62 : 0.72);
        const outer = r * (i % 2 === 0 ? 1.18 : 0.98);
        c.strokeStyle = i % 2 === 0 ? "#fff6cc" : primary;
        c.lineWidth = i % 2 === 0 ? 2.8 : 1.5;
        c.beginPath();
        c.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        c.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
        c.stroke();
      }
      break;
    }
    case "sword-array": {
      c.lineWidth = 1.8;
      c.beginPath();
      c.arc(0, 0, r * 0.94, 0, TAU);
      c.stroke();
      // 12 柄环形仙剑齐指阵心
      for (let i = 0; i < 12; i++) {
        c.save();
        c.rotate((i * TAU) / 12);
        c.fillStyle = i % 2 === 0 ? "#f4fbff" : accent;
        c.beginPath();
        c.moveTo(r * 0.42, 0);
        c.lineTo(r * 0.96, -3.5);
        c.lineTo(r * 1.14, 0);
        c.lineTo(r * 0.96, 3.5);
        c.closePath();
        c.fill();
        c.strokeStyle = primary;
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(r * 0.92, -8);
        c.lineTo(r * 0.92, 8);
        c.stroke();
        c.restore();
      }
      break;
    }
    case "blossom-vortex": {
      for (let ring = 0; ring < 2; ring++) {
        const count = ring === 0 ? 8 : 12;
        const dist = r * (ring === 0 ? 0.56 : 0.92);
        for (let i = 0; i < count; i++) {
          const a = (i * TAU) / count + ring * 0.3;
          c.save();
          c.rotate(a);
          c.translate(dist, 0);
          c.rotate(0.7);
          const pr = ring === 0 ? 15 : 10;
          c.fillStyle = i % 2 === 0 ? "#ffeaf3dd" : primary + "cc";
          c.beginPath();
          c.moveTo(0, 0);
          c.bezierCurveTo(-pr * 0.6, -pr * 0.3, -pr * 0.25, -pr * 1.1, 0, -pr);
          c.bezierCurveTo(pr * 0.75, -pr * 0.85, pr * 0.4, -pr * 0.3, 0, 0);
          c.fill();
          c.restore();
        }
      }
      c.lineWidth = 1.5;
      c.strokeStyle = "#ffd9ea99";
      c.beginPath();
      c.arc(0, 0, r * 0.76, 0, TAU);
      c.stroke();
      break;
    }
    case "frost-hex": {
      c.lineWidth = 2.4;
      for (let layer = 0; layer < 2; layer++) {
        const rad = r * (layer === 0 ? 0.95 : 0.64);
        c.save();
        c.rotate(layer * (Math.PI / 6));
        c.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * TAU) / 6;
          if (i === 0) c.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
          else c.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        c.closePath();
        c.stroke();
        c.restore();
      }
      // 雪花棱晶射线
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(Math.cos(a) * r * 1.12, Math.sin(a) * r * 1.12);
        c.stroke();
      }
      break;
    }
    case "shadow-seal": {
      c.strokeStyle = accent;
      c.lineWidth = 2.2;
      c.beginPath();
      c.arc(0, 0, r * 0.96, 0, TAU);
      c.stroke();
      c.setLineDash([6, 10]);
      c.beginPath();
      c.arc(0, 0, r * 0.74, 0, TAU);
      c.stroke();
      c.setLineDash([]);
      // 折裂紫雷纹
      for (let i = 0; i < 5; i++) {
        const a = (i * TAU) / 5 + (id.seed % 7) * 0.1;
        c.save();
        c.rotate(a);
        c.strokeStyle = i % 2 === 0 ? "#efe2ff" : primary;
        c.lineWidth = 2.0;
        c.beginPath();
        c.moveTo(r * 0.25, 0);
        c.lineTo(r * 0.56, 8);
        c.lineTo(r * 0.82, -7);
        c.lineTo(r * 1.12, 4);
        c.stroke();
        c.restore();
      }
      break;
    }
  }
  c.restore();
}

function drawChoreo(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  cx: number,
  cy: number,
  id: UltimateIdentity,
  primary: string,
  accent: string,
  effBeat: number,
  progress: number,
) {
  if (effBeat <= 0) return;
  const power = clamp(effBeat / 5, 0.2, 1);
  c.save();
  c.globalCompositeOperation = "lighter";

  switch (id.choreo) {
    case "blade-cleave": {
      const count = Math.min(5, effBeat);
      for (let i = 0; i < count; i++) {
        const ang = (-0.52 + i * 0.26) + (id.angleDeg * Math.PI) / 180;
        const len = w * (0.48 + i * 0.1);
        const thick = 8 + i * 4.5;
        c.save();
        c.translate(cx, cy + (i - 2) * 18);
        c.rotate(ang);
        c.globalAlpha = 0.28 + (i === count - 1 ? 0.58 : 0.18);
        c.fillStyle = i === count - 1 ? "#fffef2" : primary;
        c.beginPath();
        c.moveTo(-len * 0.55, 0);
        c.quadraticCurveTo(0, -thick * 1.8, len * 0.65, 0);
        c.quadraticCurveTo(0, -thick * 0.45, -len * 0.55, 0);
        c.fill();
        c.restore();
      }
      break;
    }
    case "sword-rain": {
      const count = 6 + effBeat * 3;
      for (let i = 0; i < count; i++) {
        const u = ((i * 73 + id.seed) % 100) / 100;
        const sx = u * w;
        const sy = ((i * 41) % 60) * (h / 120) - 20;
        const len = 85 + (i % 4) * 38;
        c.save();
        c.translate(sx, sy + progress * 90);
        c.rotate(Math.PI * 0.34);
        c.globalAlpha = 0.35 + (i % 3 === 0 ? 0.45 : 0.15);
        c.fillStyle = i % 2 === 0 ? "#ffffff" : accent;
        c.beginPath();
        c.moveTo(0, -2.5);
        c.lineTo(len, 0);
        c.lineTo(0, 2.5);
        c.closePath();
        c.fill();
        c.restore();
      }
      if (effBeat >= 4) {
        c.globalAlpha = 0.55;
        const grad = c.createLinearGradient(cx - 28, 0, cx + 28, 0);
        grad.addColorStop(0, "transparent");
        grad.addColorStop(0.5, "#ffffff");
        grad.addColorStop(1, "transparent");
        c.fillStyle = grad;
        c.fillRect(cx - 28, 0, 56, h);
      }
      break;
    }
    case "palm-press": {
      const maxR = Math.min(w, h) * 0.56;
      for (let i = 0; i < Math.min(4, effBeat); i++) {
        const rk = clamp(power * 0.9 - i * 0.16, 0.12, 1);
        c.globalAlpha = (1 - rk * 0.55) * 0.65;
        c.strokeStyle = i % 2 === 0 ? accent : primary;
        c.lineWidth = 4.5 - i * 0.8;
        c.beginPath();
        c.arc(cx, cy, maxR * rk, 0, TAU);
        c.stroke();
      }
      // 巨型掌印轮廓虚影
      c.save();
      c.translate(cx, cy);
      c.scale(0.8 + power * 0.45, 0.8 + power * 0.45);
      c.globalAlpha = 0.28 + power * 0.22;
      c.strokeStyle = "#fff5d2";
      c.lineWidth = 3;
      c.beginPath();
      c.ellipse(0, 24, 52, 46, 0, 0, TAU);
      c.stroke();
      for (let f = -2; f <= 2; f++) {
        c.beginPath();
        c.ellipse(f * 26, -38 - (2 - Math.abs(f)) * 14, 10, 34, f * 0.14, 0, TAU);
        c.stroke();
      }
      c.restore();
      break;
    }
    case "fist-shatter": {
      const rad = Math.min(w, h) * (0.24 + power * 0.36);
      c.strokeStyle = "#fff8dc";
      c.lineWidth = 2.6;
      for (let i = 0; i < 4 + effBeat * 2; i++) {
        const a = (i * TAU) / (4 + effBeat * 2) + (id.seed % 11) * 0.12;
        c.globalAlpha = 0.4 + power * 0.42;
        c.beginPath();
        c.moveTo(cx, cy);
        c.lineTo(cx + Math.cos(a) * rad * 0.45, cy + Math.sin(a) * rad * 0.45 + (i % 2 ? 10 : -9));
        c.lineTo(cx + Math.cos(a + 0.08) * rad * 0.85, cy + Math.sin(a + 0.08) * rad * 0.85 + (i % 2 ? -8 : 11));
        c.lineTo(cx + Math.cos(a - 0.05) * rad * 1.25, cy + Math.sin(a - 0.05) * rad * 1.25);
        c.stroke();
      }
      break;
    }
    case "needle-lock": {
      // 十字锁眼准星 + 极细贯穿光针
      const ringR = Math.max(46, Math.min(w, h) * (0.36 - power * 0.18));
      c.globalAlpha = 0.65;
      c.strokeStyle = accent;
      c.lineWidth = 2.2;
      c.beginPath();
      c.arc(cx, cy, ringR, 0, TAU);
      c.stroke();
      c.beginPath();
      c.moveTo(cx - ringR * 1.4, cy);
      c.lineTo(cx + ringR * 1.4, cy);
      c.moveTo(cx, cy - ringR * 1.4);
      c.lineTo(cx, cy + ringR * 1.4);
      c.stroke();
      for (let i = 0; i < effBeat; i++) {
        const yOff = (i - 2) * 22;
        c.globalAlpha = 0.55 + (i === effBeat - 1 ? 0.4 : 0);
        c.fillStyle = "#ffffff";
        c.fillRect(0, cy + yOff - 1.5, w, 3);
      }
      break;
    }
    case "tide-dragon": {
      // 双股盘旋流光潮龙气带
      for (let s = 0; s < 2; s++) {
        c.strokeStyle = s === 0 ? "#efffff" : primary;
        c.lineWidth = s === 0 ? 5 : 9;
        c.globalAlpha = s === 0 ? 0.72 : 0.42;
        c.beginPath();
        for (let i = 0; i <= 28; i++) {
          const u = i / 28;
          const x = u * w;
          const y = cy + Math.sin(u * Math.PI * 3 + s * Math.PI + progress * 4.5) * (46 + effBeat * 8);
          if (i === 0) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.stroke();
      }
      break;
    }
  }
  c.restore();
}

export function paintUltimateCutin(
  canvas: HTMLCanvasElement | null,
  opts: UltimatePaintOptions,
) {
  if (!canvas || typeof CanvasRenderingContext2D === "undefined") return;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(320, Math.round(rect.width || 960));
  const h = Math.max(180, Math.round(rect.height || 540));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const c = canvas.getContext("2d");
  if (!c) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);

  const { identity, tone, form, phase, beat, progress, still } = opts;
  const tp = toneProfile(tone);
  const effBeat = still ? 3 : phase === "pause" ? 0 : beat;
  const cx = identity.layout === "twin-split" ? w * 0.68 : identity.layout === "sky-seal" ? w * 0.56 : w * 0.52;
  const cy = identity.layout === "sky-seal" ? h * 0.38 : h * 0.5;
  const baseR = Math.min(w, h) * 0.32;

  // 1. 火影式高速集中线（沿个人倾角斜掠）
  c.save();
  c.translate(cx, cy);
  c.rotate((identity.angleDeg * Math.PI) / 180);
  c.strokeStyle = identity.accentHex;
  const lines = 22;
  for (let i = 0; i < lines; i++) {
    const a = (i * TAU) / lines + (identity.seed % 13) * 0.05;
    const inner = baseR * (1.02 + (i % 3) * 0.14);
    const outer = Math.max(w, h) * 0.9;
    c.globalAlpha = 0.08 + (i % 4 === 0 ? 0.12 : 0.03);
    c.lineWidth = i % 3 === 0 ? 2.2 : 1.0;
    c.beginPath();
    c.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    c.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
    c.stroke();
  }
  c.restore();

  // 2. 个人专属仙气阵纹
  const rot = still ? 0.25 : progress * 1.45 * (identity.seed % 2 === 0 ? 1 : -1);
  drawEmblem(c, cx, cy, baseR * (still ? 1.0 : 0.85 + progress * 0.25), rot, identity, tp.primary, identity.accentHex, 0.62);

  // 3. 五拍专属奥义演武
  drawChoreo(c, w, h, cx, cy, identity, tp.primary, identity.accentHex, effBeat, still ? 0.55 : progress);

  // 4. 绝技四形收尾印记
  if (form && effBeat >= 3) {
    c.save();
    c.globalCompositeOperation = "lighter";
    c.globalAlpha = 0.68;
    if (form === "透劲") {
      c.fillStyle = "#fff5c2";
      c.beginPath();
      c.moveTo(0, cy - 3);
      c.lineTo(w, cy);
      c.lineTo(0, cy + 3);
      c.closePath();
      c.fill();
    } else if (form === "追影") {
      c.strokeStyle = "#d9b8ff";
      c.lineWidth = 4;
      c.beginPath();
      c.arc(cx, cy, baseR * 1.18, -0.8, 1.3);
      c.stroke();
      c.beginPath();
      c.arc(cx, cy, baseR * 1.04, 2.1, 4.3);
      c.stroke();
    } else if (form === "回澜") {
      c.strokeStyle = "#8cffdb";
      c.lineWidth = 3.5;
      c.beginPath();
      c.arc(cx, cy, baseR * 0.92, 0.2, 5.4);
      c.stroke();
    } else if (form === "摧锋") {
      c.strokeStyle = "#ffab70";
      c.lineWidth = 3;
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * baseR * 0.45, cy + Math.sin(a) * baseR * 0.45);
        c.lineTo(cx + Math.cos(a) * baseR * 1.32, cy + Math.sin(a) * baseR * 1.32);
        c.stroke();
      }
    }
    c.restore();
  }
}
