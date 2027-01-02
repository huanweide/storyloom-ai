// 所有轨迹使用战场坐标；已删除廉价 2D 锯齿太阳花 bloom()，全面升级为 2.5D 透视立体流派特效。
import type { ArtTone, ArtVisual } from "@/core/game/study-loadout";
import type { SignatureForm } from "@/core/game/battle-signature";
import { toneProfile, type ArtMotif } from "@/core/game/battle-fx";
import type { StrokeMode } from "./battle-fx-style";

type Pen = CanvasRenderingContext2D;
const tau = Math.PI * 2;
const sat = (x: number) => Math.max(0, Math.min(1, x));

function petal3d(c: Pen, x: number, y: number, a: number, r: number, spin: number) {
  const flip = Math.max(0.18, Math.abs(Math.cos(spin)));
  c.save();
  c.translate(x, y);
  c.rotate(a);
  c.scale(1, flip);
  c.beginPath();
  c.moveTo(0, 0);
  c.bezierCurveTo(-r * 0.59, -r * 0.22, -r * 0.24, -r * 1.1, 0, -r);
  c.bezierCurveTo(r * 0.78, -r * 0.9, r * 0.39, -r * 0.31, 0, 0);
  c.fill();
  c.restore();
}

function iceCone3d(c: Pen, x: number, y: number, h: number, w: number, light: string, dark: string, tilt: number) {
  c.save();
  c.translate(x, y);
  c.rotate(tilt);
  // 亮面
  c.fillStyle = light;
  c.beginPath();
  c.moveTo(0, -h);
  c.lineTo(-w * 0.55, -h * 0.18);
  c.lineTo(0, 0);
  c.closePath();
  c.fill();
  // 暗面
  c.fillStyle = dark;
  c.beginPath();
  c.moveTo(0, -h);
  c.lineTo(w * 0.55, -h * 0.18);
  c.lineTo(0, 0);
  c.closePath();
  c.fill();
  c.restore();
}

function crescent(c: Pen, r: number, start: number, bow: number, alpha: string) {
  c.fillStyle = alpha;
  c.beginPath();
  c.arc(0, 0, r, start, start + bow);
  const end = start + bow;
  c.quadraticCurveTo(
    Math.cos(end - bow * 0.45) * r * 0.44,
    Math.sin(end - bow * 0.45) * r * 0.44,
    Math.cos(start) * r,
    Math.sin(start) * r,
  );
  c.fill();
}

export function flourish(
  c: Pen,
  tone: ArtTone,
  delivery: ArtVisual,
  hue: string,
  ult: boolean,
  form: SignatureForm | undefined,
  strokeMode: StrokeMode = "aura",
) {
  const ranged = delivery === "ranged" || delivery === "hidden";
  const profile = toneProfile(tone);
  const widthMul = strokeMode === "steel" ? 0.68 : strokeMode === "aura" ? 1.24 : 1.0;
  const blend: GlobalCompositeOperation = strokeMode === "steel" ? "source-over" : "lighter";

  function lead(x: number, r: number, t: number, k: number) {
    c.save();
    c.globalCompositeOperation = blend;
    c.translate(x, 0);
    const scale = (ult ? 1.12 : 0.82) * (strokeMode === "aura" ? 1.06 : strokeMode === "steel" ? 0.92 : 1);
    c.scale(scale, scale);
    const spread = Math.min(Math.max(12, x), 1.85 * r * profile.spread * 0.82);

    if (tone === "petal") {
      for (let i = 0; i < 8; i++) {
        const u = (t / 560 + i / 8) % 1;
        c.fillStyle = i % 3 === 0 ? profile.accent : hue + "bb";
        petal3d(c, -spread * u, Math.sin(i * 2.4 + u * 5) * r * 0.54 * (u + 0.2), i * 2 + u * 5, 5 + 8 * u, t * 0.008 + i * 1.3);
      }
    } else if (tone === "frost") {
      for (let i = -1; i <= 1; i++) {
        iceCone3d(c, -Math.abs(i) * 14 - spread * 0.25, i * 10, 26 + (i === 0 ? 12 : 0), 9, "#e8fcffdd", "#4fa8f0bb", Math.PI * 0.45 + i * 0.14);
      }
    } else if (tone === "sun") {
      // 双轴透视金环
      for (let i = 0; i < 2; i++) {
        c.save();
        c.rotate(i * 0.9 + t * 0.006);
        c.scale(1, 0.36);
        c.strokeStyle = i === 0 ? profile.accent : hue;
        c.lineWidth = 2.2 * widthMul;
        c.beginPath();
        c.arc(0, 0, r * 0.44, 0, tau);
        c.stroke();
        c.restore();
      }
    } else if (tone === "ember") {
      for (let i = -2; i <= 2; i++) {
        const lift = Math.sin(t * 0.014 + i * 1.7) * 7 - Math.abs(i) * 3;
        c.fillStyle = i === 0 ? profile.accent + "cc" : hue + "b0";
        c.beginPath();
        c.moveTo(-spread * 0.68, i * 6 + 6);
        c.quadraticCurveTo(-spread * 0.3, i * 10 + lift - 9, 4, i * 3);
        c.quadraticCurveTo(-spread * 0.28, i * 5 + lift + 6, -spread * 0.68, i * 6 + 6);
        c.fill();
      }
    } else if (tone === "tide") {
      c.save();
      c.scale(1, 0.48);
      c.strokeStyle = profile.accent;
      c.lineWidth = 2.6 * widthMul;
      c.beginPath();
      c.arc(-spread * 0.3, 0, r * 0.68, -1.3, 1.3);
      c.stroke();
      c.restore();
    } else if (tone === "wind") {
      c.strokeStyle = profile.accent;
      for (let i = -1; i <= 1; i++) {
        c.lineWidth = (i === 0 ? 2.2 : 1.2) * widthMul;
        c.beginPath();
        c.moveTo(-spread, i * 10 + Math.sin(t * 0.018 + i) * 3);
        c.quadraticCurveTo(-spread * 0.42, i * 5 - 4, 6, i * 2);
        c.stroke();
      }
    } else if (tone === "shadow") {
      c.strokeStyle = "#180a29dd";
      c.lineWidth = 5 * widthMul;
      c.beginPath();
      c.moveTo(-spread * 0.85, 0);
      c.lineTo(2, 0);
      c.stroke();
      c.strokeStyle = profile.accent;
      c.lineWidth = 1.4;
      c.beginPath();
      c.moveTo(-spread * 0.72, 0);
      c.lineTo(4, 0);
      c.stroke();
    } else {
      c.strokeStyle = hue;
      for (let i = -1; i <= 1; i++) {
        c.lineWidth = (i === 0 ? 3.2 : 1.4) * widthMul;
        c.beginPath();
        c.moveTo(-spread, i * 8);
        c.quadraticCurveTo(-spread * 0.45, i * 4 - 4, -spread * 0.06, i * 2);
        c.stroke();
      }
    }
    c.restore();

    if (!ranged || delivery === "hidden") return;
    c.save();
    c.globalAlpha *= sat(k * 6);
    c.fillStyle = profile.accent;
    c.beginPath();
    c.moveTo(x + 5, 0);
    c.lineTo(x - Math.min(x, r * 2.6), 1.2 * widthMul);
    c.lineTo(x - 14, -2.6 * widthMul);
    c.closePath();
    c.fill();
    c.restore();
  }

  /** 8 种流派全面 2.5D 透视受击特效（贴合 3D 沙盘地面）。 */
  function impact(x: number, y: number, r: number, k: number, angle: number, elapsedFromHitMs = 0) {
    if (profile.delayMs > 0 && elapsedFromHitMs < profile.delayMs) return;
    const eased = 1 - (1 - k) ** 3;
    const footY = y + 30;
    c.save();
    c.globalCompositeOperation = blend;
    c.globalAlpha *= sat(1 - k);

    if (tone === "frost") {
      // 3D 双面体棱晶冰锥破土而出
      for (let i = -2; i <= 2; i++) {
        const spreadX = x + i * r * 0.28 * (0.6 + eased * 0.5);
        const h = r * (i === 0 ? 1.1 : 0.72) * (1 - k * 0.35);
        iceCone3d(c, spreadX, footY, h, 14, "#f0fdff", "#3d8ee0cc", i * 0.22);
      }
    } else if (tone === "tide") {
      // 透视翻卷浪弧 + 贴地椭圆水花
      const roll = k < 0.5 ? eased * 1.35 : 1.35 - (k - 0.5) * 1.1;
      c.save();
      c.translate(x, footY);
      c.scale(1, 0.38);
      c.strokeStyle = hue;
      c.lineWidth = 4 * widthMul;
      c.beginPath();
      c.arc(0, 0, Math.max(12, r * roll), 0, tau);
      c.stroke();
      c.restore();
      c.save();
      c.translate(x, y);
      c.rotate(angle);
      crescent(c, Math.max(10, r * roll * 0.78), -1.1, 2.2, profile.accent + "96");
      c.restore();
    } else if (tone === "sun") {
      // 双轴交错 3D 陀螺金环 + 贴地灼纹
      for (let i = 0; i < 2; i++) {
        c.save();
        c.translate(x, y);
        c.rotate(i * 1.05 + eased * 2.1);
        c.scale(1, 0.34);
        c.strokeStyle = i === 0 ? "#fff4c2" : hue;
        c.lineWidth = 3 * widthMul;
        c.beginPath();
        c.arc(0, 0, r * (0.48 + eased * 0.85), 0, tau);
        c.stroke();
        c.restore();
      }
    } else if (tone === "ember") {
      // 旋转升腾立体螺旋火柱 + 重力余烬
      c.strokeStyle = hue;
      c.lineWidth = 3.2 * widthMul;
      c.beginPath();
      for (let i = 0; i <= 16; i++) {
        const u = i / 16;
        const px = x + Math.sin(u * Math.PI * 3.5 + eased * 6) * r * (0.55 * (1 - u * 0.3));
        const py = footY - u * r * (1.2 + eased * 0.9);
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.stroke();
      for (let i = 0; i < 6; i++) {
        const ex = x + Math.cos(i * 1.1) * r * eased * 0.9;
        const ey = y - r * k * 0.85 + r * k * k * 0.45;
        c.fillStyle = i % 2 ? profile.accent : hue;
        c.beginPath();
        c.arc(ex, ey, 3.6 * (1 - k * 0.5), 0, tau);
        c.fill();
      }
    } else if (tone === "wind") {
      // 多层透视龙卷风螺旋环（由下至上渐宽）
      for (let i = 0; i < 3; i++) {
        c.save();
        c.translate(x, footY - i * r * 0.42 * (0.5 + eased * 0.6));
        c.scale(1, 0.32);
        c.strokeStyle = i === 1 ? "#ffffff" : hue;
        c.lineWidth = (2.8 - i * 0.4) * widthMul;
        const s = i * 2 + eased * 4;
        c.beginPath();
        c.arc(0, 0, r * (0.36 + i * 0.28 + eased * 0.45), s, s + 2.2);
        c.stroke();
        c.restore();
      }
    } else if (tone === "petal") {
      // 3D 翻滚飞花
      for (let i = 0; i < 10; i++) {
        const a = (i * tau) / 10 + eased * 1.6;
        const dist = r * eased * 1.55;
        c.fillStyle = i % 2 ? "#ff9fc6" : profile.accent;
        petal3d(c, x + Math.cos(a) * dist, y + Math.sin(a) * dist * 0.52 + r * k * k * 0.8, a + k * 4, 8 + 4 * (i % 3), k * 9 + i * 1.4);
      }
    } else if (tone === "shadow") {
      // 延迟 120ms 撕开的透视空间裂口
      c.save();
      c.translate(x, y);
      c.rotate(angle);
      c.fillStyle = "#120622f0";
      c.beginPath();
      c.moveTo(-r * (0.95 + eased * 0.4), 0);
      c.quadraticCurveTo(0, -14 * (1 - k * 0.5), r * (0.95 + eased * 0.4), 0);
      c.quadraticCurveTo(0, 14 * (1 - k * 0.5), -r * (0.95 + eased * 0.4), 0);
      c.fill();
      c.strokeStyle = profile.accent;
      c.lineWidth = 2;
      c.stroke();
      c.restore();
    } else {
      // 水墨：贴地洇墨椭圆 + 枯笔飞白弧
      c.save();
      c.translate(x, footY);
      c.scale(1, 0.36);
      c.fillStyle = "#101417aa";
      c.beginPath();
      c.arc(0, 0, r * (0.4 + eased * 0.9), 0, tau);
      c.fill();
      c.strokeStyle = profile.accent + "cc";
      c.lineWidth = 2.6 * widthMul;
      c.beginPath();
      c.arc(0, 0, r * (0.45 + eased * 0.95), 0.3, 4.9);
      c.stroke();
      c.restore();
    }

    c.restore();
  }

  function steps(x: number, y: number, r: number, k: number) {
    c.save();
    c.translate(x, y);
    c.scale(1, 0.24);
    c.globalAlpha *= 1 - k;
    c.strokeStyle = strokeMode === "steel" ? "#e5f6ff" : "#affff2";
    c.lineWidth = 3.2 * widthMul;
    c.beginPath();
    c.arc(0, 0, r * (0.18 + 1.28 * k), 0, tau);
    c.stroke();
    c.strokeStyle = hue;
    c.lineWidth = 1.6 * widthMul;
    c.beginPath();
    c.arc(0, 0, r * (0.15 + 1.65 * k), 0, tau);
    c.stroke();
    c.restore();
  }

  function technique(x: number, y: number, ax: number, ay: number, r: number, angle: number, k: number) {
    if (!form || k < 0 || k >= 1) return;
    const u = 1 - (1 - k) ** 3;
    c.save();
    c.globalCompositeOperation = blend;
    c.globalAlpha *= Math.min(1, 3 * (1 - k));
    if (form === "回澜") {
      const dx = ax - x, dy = ay - y;
      for (let lane = -1; lane <= 1; lane++) {
        const bend = r * (0.9 + lane * 0.42);
        const t = Math.min(1, k * 1.37 - lane * 0.06);
        if (t < 0) continue;
        c.beginPath();
        for (let i = 0; i <= 7; i++) {
          const v = Math.max(0, t - (7 - i) * 0.043);
          const px = x + dx * v + lane * 0.14 * r * Math.sin(Math.PI * v);
          const py = y + dy * v - 4 * v * (1 - v) * bend;
          if (i === 0) c.moveTo(px, py);
          else c.lineTo(px, py);
        }
        c.lineWidth = (lane === 0 ? 4 : 2) * widthMul;
        c.strokeStyle = lane === 0 ? "#ecffdf" : "#4befbe";
        c.stroke();
      }
      if (k > 0.63) {
        c.save();
        c.translate(ax, ay + 24);
        c.scale(1, 0.36);
        c.beginPath();
        c.arc(0, 0, r * (k - 0.63) * 2.4, 0, tau);
        c.strokeStyle = "#80ffc8";
        c.lineWidth = 3.5;
        c.stroke();
        c.restore();
      }
    } else {
      c.translate(x, y);
      c.rotate(angle);
      if (form === "透劲") {
        const end = r * (0.25 + 2.2 * u);
        for (let j = -1; j <= 1; j++) {
          c.save();
          c.rotate(j * 0.14);
          c.fillStyle = j ? "#ffad3da8" : "#fff9c7";
          c.beginPath();
          c.moveTo(-r * 0.95, 0);
          c.lineTo(-r * 0.08, -r * 0.08 * (1 - k));
          c.lineTo(end * (j ? 0.68 : 1), 0);
          c.lineTo(-r * 0.1, r * 0.08 * (1 - k));
          c.fill();
          c.restore();
        }
        c.scale(0.28, 1);
        c.strokeStyle = "#ffdf93";
        c.lineWidth = 3.8;
        c.beginPath();
        c.arc(0, 0, r * (0.24 + u * 0.56), 0, tau);
        c.stroke();
      } else if (form === "追影") {
        c.strokeStyle = "#dbbcff";
        for (let j = -1; j <= 1; j += 2) {
          c.beginPath();
          c.moveTo(-1.54 * r, j * r * (1 - u));
          c.quadraticCurveTo(-0.38 * r, -j * r * 1.6, r * (u - 0.15), j * r * (0.12 + 0.45 * u));
          c.lineWidth = (5 - 3 * k) * widthMul;
          c.stroke();
          crescent(c, r * (1.35 - 0.78 * u), j * 1.52 + k, 0.93, "#faf1ff");
        }
      } else {
        for (let i = 0; i < 8; i++) {
          c.rotate(tau / 8);
          const inner = r * (0.19 + u * 0.71);
          const outer = inner + r * (i % 2 ? 0.55 : 0.92) * (1 - k);
          c.beginPath();
          c.moveTo(inner, 0);
          c.lineTo(outer, r * 0.09);
          c.lineTo(inner + r * 0.16, r * 0.14);
          c.lineTo(inner + r * 0.05, r * 0.3);
          c.closePath();
          c.fillStyle = i % 2 ? "#ff8a4b" : "#ffefae";
          c.fill();
        }
      }
    }
    c.restore();
  }

  function motifOverlay(
    x: number,
    y: number,
    r: number,
    k: number,
    angle: number,
    motif: ArtMotif,
    tier: 1 | 2 | 3,
  ) {
    if (motif === "plain" || tier < 2 || k < 0 || k > 1) return;
    const eased = 1 - (1 - k) ** 3;
    const scaleBoost = tier === 3 ? 1.18 : 0.92;
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.globalCompositeOperation = blend;
    c.globalAlpha *= sat((1 - k) * (tier === 3 ? 0.88 : 0.64));
    c.strokeStyle = profile.accent;
    c.fillStyle = hue + "88";

    if (motif === "cloud") {
      c.scale(1, 0.42);
      c.lineWidth = 2.2 * widthMul;
      for (let s = -1; s <= 1; s += 2) {
        c.beginPath();
        c.arc(s * r * 0.25 * eased, 0, r * (0.36 + eased * 0.48) * scaleBoost, s > 0 ? -0.4 : 2.7, s > 0 ? 2.1 : 5.2);
        c.stroke();
      }
    } else if (motif === "solar") {
      c.scale(1, 0.38);
      c.lineWidth = 1.8 * widthMul;
      const rad = r * (0.48 + eased * 0.56) * scaleBoost;
      c.beginPath();
      c.arc(0, 0, rad, 0, tau);
      c.stroke();
    } else if (motif === "blossom") {
      for (let i = 0; i < 5; i++) {
        const a = (i * tau) / 5 + eased * 2.2;
        const d = r * (0.35 + eased * 0.85) * scaleBoost;
        petal3d(c, Math.cos(a) * d, Math.sin(a) * d * 0.45, a + 0.6, 8 + (i % 2) * 3, k * 8 + i);
      }
    } else if (motif === "ripple") {
      c.scale(1, 0.36);
      for (let i = 0; i < 3; i++) {
        const rk = sat(k * 1.2 - i * 0.18);
        if (rk <= 0) continue;
        c.lineWidth = Math.max(1, (2.2 - i * 0.5) * widthMul);
        c.beginPath();
        c.arc(0, 0, r * (0.28 + rk * 1.05) * scaleBoost, -1.2, 1.2);
        c.stroke();
      }
    } else if (motif === "crystal") {
      c.scale(1, 0.4);
      const rad = r * (0.42 + eased * 0.55) * scaleBoost;
      c.lineWidth = 1.8 * widthMul;
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * tau) / 6;
        if (i === 0) c.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else c.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      c.closePath();
      c.stroke();
    } else if (motif === "inkcut") {
      c.lineWidth = 3.0 * widthMul;
      c.beginPath();
      c.moveTo(-r * 0.82 * scaleBoost, -r * 0.2);
      c.quadraticCurveTo(-r * 0.15, r * 0.12, r * 0.9 * scaleBoost, -r * 0.06);
      c.stroke();
    } else if (motif === "gale") {
      c.scale(1, 0.36);
      c.lineWidth = 1.8 * widthMul;
      for (let i = 0; i < 2; i++) {
        const s = i * Math.PI + eased * 3.1;
        c.beginPath();
        c.arc(0, 0, r * (0.38 + eased * 0.82) * scaleBoost, s, s + 1.65);
        c.stroke();
      }
    } else if (motif === "venom") {
      c.lineWidth = 2.0 * widthMul;
      c.beginPath();
      c.moveTo(-r * 0.7 * scaleBoost, 0);
      c.lineTo(-r * 0.15, r * 0.12);
      c.lineTo(r * 0.18, -r * 0.1);
      c.lineTo(r * 0.75 * scaleBoost, 0.04 * r);
      c.stroke();
    }
    c.restore();
  }

  function soloAura(
    x: number,
    y: number,
    r: number,
    time: number,
    duration: number,
    isWard: boolean,
    lowFps = false,
  ) {
    const k = sat(time / Math.max(1, duration));
    const fade = Math.sin(k * Math.PI);
    c.save();
    c.globalAlpha *= fade * 0.78;
    c.translate(x, y);

    c.save();
    c.translate(0, r * 0.42);
    c.scale(1, 0.34);
    c.strokeStyle = isWard ? "#ffe296" : profile.accent;
    c.lineWidth = 2.4 * widthMul;
    c.beginPath();
    c.arc(0, 0, r * (0.72 + k * 0.42), 0, tau);
    c.stroke();
    c.strokeStyle = hue + "aa";
    c.lineWidth = 1.4;
    c.beginPath();
    c.arc(0, 0, r * (0.54 + k * 0.28), 0, tau);
    c.stroke();
    c.restore();

    if (!lowFps) {
      const count = 8;
      for (let i = 0; i < count; i++) {
        const u = (k * 1.15 + i / count) % 1;
        const a = (i * tau) / count + k * 1.6;
        const px = Math.cos(a) * r * (0.68 + (i % 2) * 0.18);
        const py = r * 0.4 - u * r * 1.45;
        c.fillStyle = i % 2 === 0 ? profile.accent : hue;
        c.beginPath();
        c.arc(px, py, 2.2 + (1 - u) * 1.4, 0, tau);
        c.fill();
      }
    }
    c.restore();
  }

  return { lead, impact, steps, technique, motifOverlay, soloAura };
}
