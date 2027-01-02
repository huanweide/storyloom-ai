/**
 * 天降大片式大招终结演出（火影「天碍震星」级连砸效果 · 纯 Canvas 2D 透视）。
 *
 * 在 Cut-in 亮相（一闪划过）退场后，在真实战场舞台全屏绘制：
 *   - 0 → hitAt：天象征兆（天空云涡/法阵开启 + 目标脚下不断扩大的深黑透视阴影椭圆）
 *   - hitAt → end：密集 5 波连砸（砸！砸！砸！砸！砸！），每波含：
 *       透视巨物坠落 → 全屏 2.5D 椭圆冲击波 → 放射状地面裂纹 → 重力碎石/火炭飞溅
 */
import type { UltimateChoreo } from "@/core/game/battle-fx";

export interface CataclysmOpts {
  choreo: UltimateChoreo;
  tx: number;
  ty: number;
  boundsW: number;
  boundsH: number;
  time: number;
  hitAt: number;
  end: number;
  hue: string;
  accent: string;
  lowFps: boolean;
}

const TAU = Math.PI * 2;
const sat = (v: number) => Math.max(0, Math.min(1, v));

function drawCracks(
  c: CanvasRenderingContext2D,
  tx: number,
  ty: number,
  radius: number,
  grow: number,
  glowColor: string,
  count: number,
) {
  c.save();
  c.translate(tx, ty);
  c.scale(1, 0.42);
  for (let i = 0; i < count; i++) {
    const a = (i * TAU) / count + 0.23;
    const len = radius * grow * (0.72 + (i % 3) * 0.22);
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(Math.cos(a) * len * 0.36, Math.sin(a) * len * 0.36 + (i % 2 ? 12 : -10));
    c.lineTo(Math.cos(a + 0.14) * len * 0.72, Math.sin(a + 0.14) * len * 0.72 + (i % 2 ? -14 : 15));
    c.lineTo(Math.cos(a - 0.08) * len, Math.sin(a - 0.08) * len);
    c.strokeStyle = "#160c08e0";
    c.lineWidth = 6.5;
    c.stroke();
    c.strokeStyle = glowColor;
    c.lineWidth = 2.4;
    c.stroke();
  }
  c.restore();
}

function drawDebris(
  c: CanvasRenderingContext2D,
  tx: number,
  ty: number,
  ageMs: number,
  color: string,
  accent: string,
  count: number,
  spread: number,
) {
  const t = sat(ageMs / 680);
  if (t <= 0 || t >= 1) return;
  c.save();
  c.globalAlpha = 1 - t * t;
  for (let i = 0; i < count; i++) {
    const ang = -Math.PI + (i / Math.max(1, count - 1)) * Math.PI + ((i * 1.3) % 0.35 - 0.17);
    const speed = spread * (0.45 + ((i * 37) % 61) / 60);
    const px = tx + Math.cos(ang) * speed * t * 1.25;
    const py = ty + Math.sin(ang) * speed * t * 0.95 + 240 * t * t;
    const sz = (4 + (i % 4) * 2.8) * (1 - t * 0.45);
    c.save();
    c.translate(px, py);
    c.rotate(t * (i % 2 ? 6 : -6) + i);
    c.fillStyle = i % 3 === 0 ? accent : color;
    c.beginPath();
    c.moveTo(-sz, -sz * 0.5);
    c.lineTo(sz * 0.8, -sz * 0.7);
    c.lineTo(sz, sz * 0.6);
    c.lineTo(-sz * 0.6, sz * 0.8);
    c.closePath();
    c.fill();
    c.restore();
  }
  c.restore();
}

function drawGroundWave(
  c: CanvasRenderingContext2D,
  tx: number,
  ty: number,
  radius: number,
  progress: number,
  color: string,
  accent: string,
  width: number,
) {
  if (progress <= 0 || progress >= 1) return;
  const eased = 1 - (1 - progress) ** 3;
  c.save();
  c.translate(tx, ty);
  c.scale(1, 0.38);
  c.globalAlpha = (1 - progress) * 0.88;
  c.strokeStyle = color;
  c.lineWidth = Math.max(1.5, width * (1 - progress * 0.6));
  c.beginPath();
  c.arc(0, 0, Math.max(12, radius * eased), 0, TAU);
  c.stroke();
  c.strokeStyle = accent;
  c.lineWidth = Math.max(1, width * 0.42 * (1 - progress * 0.7));
  c.beginPath();
  c.arc(0, 0, Math.max(8, radius * eased * 0.78), 0, TAU);
  c.stroke();
  c.restore();
}

function drawMeteor(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  hue: string,
  accent: string,
) {
  // 熊熊烈焰尾迹
  c.save();
  const tail = c.createLinearGradient(x, y - r * 3.8, x, y + r * 0.4);
  tail.addColorStop(0, "transparent");
  tail.addColorStop(0.45, hue + "aa");
  tail.addColorStop(1, accent);
  c.fillStyle = tail;
  c.beginPath();
  c.moveTo(x - r * 1.15, y);
  c.quadraticCurveTo(x - r * 0.45, y - r * 2.5, x, y - r * 4.2);
  c.quadraticCurveTo(x + r * 0.45, y - r * 2.5, x + r * 1.15, y);
  c.closePath();
  c.fill();

  // 陨石岩体 + 熔岩裂纹
  const rock = c.createRadialGradient(x - r * 0.25, y - r * 0.25, r * 0.1, x, y, r);
  rock.addColorStop(0, "#fff4d4");
  rock.addColorStop(0.32, "#73371e");
  rock.addColorStop(0.76, "#2c1610");
  rock.addColorStop(1, "#120908");
  c.fillStyle = rock;
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * TAU) / 10;
    const rad = r * (0.86 + ((i * 29) % 19) / 80);
    if (i === 0) c.moveTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
    else c.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
  }
  c.closePath();
  c.fill();
  c.strokeStyle = hue;
  c.lineWidth = 3;
  c.stroke();

  // 表面灼热裂隙
  c.strokeStyle = accent;
  c.lineWidth = 2.2;
  c.beginPath();
  c.moveTo(x - r * 0.5, y - r * 0.2);
  c.lineTo(x - r * 0.05, y + r * 0.15);
  c.lineTo(x + r * 0.45, y - r * 0.1);
  c.moveTo(x - r * 0.05, y + r * 0.15);
  c.lineTo(x + r * 0.15, y + r * 0.62);
  c.stroke();
  c.restore();
}

function drawGiantPalm(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  hue: string,
  accent: string,
) {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale * 0.72);
  const g = c.createRadialGradient(0, 0, 8, 0, 0, 108);
  g.addColorStop(0, "#fffbe8");
  g.addColorStop(0.52, accent + "cc");
  g.addColorStop(1, hue + "00");
  c.fillStyle = g;
  c.beginPath();
  c.arc(0, 0, 108, 0, TAU);
  c.fill();
  c.strokeStyle = "#fff8d6";
  c.lineWidth = 4;
  c.beginPath();
  c.ellipse(0, 22, 48, 42, 0, 0, TAU);
  c.stroke();
  for (let f = -2; f <= 2; f++) {
    c.beginPath();
    c.ellipse(f * 25, -38 - (2 - Math.abs(f)) * 12, 10, 32, f * 0.14, 0, TAU);
    c.stroke();
  }
  c.restore();
}

function drawSkySword(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  angle: number,
  hue: string,
  accent: string,
) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  // 剑身
  c.fillStyle = "#ffffff";
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(-len * 0.06, -len * 0.82);
  c.lineTo(0, -len);
  c.lineTo(len * 0.06, -len * 0.82);
  c.closePath();
  c.fill();
  c.strokeStyle = hue;
  c.lineWidth = 2.4;
  c.stroke();
  // 剑格与光晕
  c.strokeStyle = accent;
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(-len * 0.16, -len * 0.78);
  c.lineTo(len * 0.16, -len * 0.78);
  c.stroke();
  c.restore();
}

export function drawUltimateCataclysm(c: CanvasRenderingContext2D, opts: CataclysmOpts) {
  const { choreo, tx, ty, boundsW, boundsH, time, hitAt, end, hue, accent, lowFps } = opts;
  const footY = ty + 38;
  const fade = sat((end - time) / Math.max(120, end * 0.18));
  if (fade <= 0) return;

  // 密集 5 波连砸时间表：从 hitAt 到 end-220ms 均匀重砸 5 次！
  const barrageSpan = Math.max(500, end - hitAt - 220);
  const slamTimes = Array.from({ length: 5 }, (_, i) => hitAt + Math.round((barrageSpan * i) / 5));

  c.save();
  c.globalAlpha = fade;

  // 1. 预兆阶段（0..hitAt）：目标脚下不断扩大的深黑透视阴影椭圆 + 天空云涡
  if (time < slamTimes[0] + 180) {
    const k = sat(time / Math.max(1, slamTimes[0]));
    c.save();
    c.translate(tx, footY);
    c.scale(1, 0.34);
    const sh = c.createRadialGradient(0, 0, 4, 0, 0, 145 * (0.25 + k * 0.85));
    sh.addColorStop(0, "#000000d8");
    sh.addColorStop(0.65, "#00000080");
    sh.addColorStop(1, "transparent");
    c.fillStyle = sh;
    c.beginPath();
    c.arc(0, 0, 145 * (0.25 + k * 0.85), 0, TAU);
    c.fill();
    c.restore();

    // 天空高处法阵/裂隙
    c.save();
    c.translate(tx, Math.max(46, boundsH * 0.1));
    c.scale(1, 0.28);
    c.globalAlpha = k * 0.72;
    c.strokeStyle = accent;
    c.lineWidth = 4;
    c.beginPath();
    c.arc(0, 0, 160 * k + 30, 0, TAU);
    c.stroke();
    c.strokeStyle = hue;
    c.lineWidth = 2.5;
    c.setLineDash([16, 12]);
    c.beginPath();
    c.arc(0, 0, 120 * k + 20, time * 0.004, time * 0.004 + TAU);
    c.stroke();
    c.setLineDash([]);
    c.restore();
  }

  // 2. 分招式执行 5 波天降连砸！
  if (choreo === "palm-press" || choreo === "fist-shatter") {
    const isPalm = choreo === "palm-press";
    // 地面累计龟裂（越砸越大）
    const hitsDone = slamTimes.filter((t) => time >= t).length;
    if (hitsDone > 0) {
      drawCracks(c, tx, footY, 210, sat(hitsDone / 4), isPalm ? "#ffe89e" : "#ff8642", 8);
    }
    slamTimes.forEach((st, i) => {
      const fallStart = Math.max(0, st - 420);
      const offsetX = i === 0 ? 0 : (i % 2 ? 1 : -1) * (36 + i * 20);
      const hitX = tx + offsetX;
      if (time >= fallStart && time < st + 140) {
        const fk = sat((time - fallStart) / Math.max(1, st - fallStart));
        const dropY = -140 + (footY + 140) * fk * fk;
        const size = (i === 0 ? 104 : 58 + (i % 2) * 20) * (0.5 + fk * 0.62);
        if (isPalm) drawGiantPalm(c, hitX, dropY, size / 68, hue, accent);
        else drawMeteor(c, hitX, dropY, size, hue, accent);
      }
      if (time >= st) {
        const age = time - st;
        drawGroundWave(c, hitX, footY, i === 0 ? boundsW * 0.56 : 260 + i * 36, sat(age / 620), hue, accent, i === 0 ? 9 : 5.5);
        if (!lowFps) drawDebris(c, hitX, footY, age, isPalm ? "#ffe19a" : "#703824", accent, i === 0 ? 22 : 14, i === 0 ? 220 : 155);
      }
    });
  } else if (choreo === "sword-rain") {
    // 透视高空剑阵 + 密集斜插钉地剑雨 + 末拍通天巨剑
    const count = 12;
    for (let i = 0; i < count; i++) {
      const st = hitAt + i * Math.round((barrageSpan * 0.85) / count);
      const landX = tx + (i - count / 2) * 26 + ((i * 19) % 17 - 8);
      const landY = footY + ((i * 13) % 24 - 12);
      const angle = ((i % 2 ? 1 : -1) * 0.16) + 0.08;
      if (time >= st - 180 && time < st) {
        const fk = sat((time - (st - 180)) / 180);
        drawSkySword(c, landX - Math.sin(angle) * 260 * (1 - fk), landY - 340 * (1 - fk), 96, angle, hue, accent);
      } else if (time >= st) {
        // 钉死在透视地面震颤！
        const vib = Math.max(0, 1 - (time - st) / 280) * Math.sin(time * 0.08 + i) * 0.05;
        drawSkySword(c, landX, landY, 82, angle + vib, hue, accent);
        drawGroundWave(c, landX, landY, 72, sat((time - st) / 360), hue, accent, 3);
      }
    }
    // 第 5 拍通天主剑轰然贯落
    const finalAt = slamTimes[3];
    if (time >= finalAt - 220 && time < finalAt + 420) {
      const fk = sat((time - (finalAt - 220)) / 220);
      drawSkySword(c, tx, -80 + (footY + 80) * fk * fk, 290, 0, hue, "#ffffff");
      if (time >= finalAt) {
        drawCracks(c, tx, footY, 200, sat((time - finalAt) / 220), accent, 7);
        drawGroundWave(c, tx, footY, boundsW * 0.56, sat((time - finalAt) / 560), hue, "#ffffff", 9);
        if (!lowFps) drawDebris(c, tx, footY, time - finalAt, "#ffb0d4", "#ffffff", 18, 220);
      }
    }
  } else if (choreo === "blade-cleave") {
    // 千丈潮龙 · 五连劈天刀芒
    slamTimes.forEach((st, i) => {
      const age = time - st;
      if (age < -60 || age > 620) return;
      const isFinal = i === 4;
      const ang = isFinal ? -0.18 : (i % 2 === 0 ? -0.46 : 0.42) + (i - 2) * 0.06;
      const k = sat((age + 60) / 540);
      c.save();
      c.translate(tx, ty + (i - 2) * 14);
      c.rotate(ang);
      c.globalAlpha = (1 - k * 0.85) * 0.92;
      const span = isFinal ? boundsW * 0.72 : 280 + i * 28;
      c.fillStyle = isFinal ? "#ffffff" : hue;
      c.beginPath();
      c.moveTo(-span, 0);
      c.quadraticCurveTo(0, isFinal ? -56 : -34, span, 0);
      c.quadraticCurveTo(0, isFinal ? -12 : -8, -span, 0);
      c.fill();
      c.restore();
      if (age >= 0) {
        drawGroundWave(c, tx, footY, isFinal ? boundsW * 0.6 : 250, sat(age / 520), hue, accent, isFinal ? 8 : 5);
        if (!lowFps) drawDebris(c, tx, footY, age, "#7ad8ff", "#e8fcff", isFinal ? 18 : 10, 180);
      }
    });
  } else if (choreo === "needle-lock") {
    // 玄冰天柱 + 极光贯日连穿
    slamTimes.forEach((st, i) => {
      const age = time - st;
      if (age < -140) return;
      const ox = (i - 2) * 54;
      const px = tx + ox;
      if (i < 3) {
        // 巨大棱晶冰柱砸落/破土
        const rise = sat((age + 140) / 160);
        const h = 230 * rise;
        c.save();
        c.translate(px, footY);
        c.globalAlpha = 0.88 * (age > 450 ? sat(1 - (age - 450) / 380) : 1);
        const g = c.createLinearGradient(-22, -h, 22, 0);
        g.addColorStop(0, "#ffffff");
        g.addColorStop(0.45, "#8ee6facc");
        g.addColorStop(1, "#2a69b5dd");
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(0, -h);
        c.lineTo(20, -h * 0.25);
        c.lineTo(14, 0);
        c.lineTo(-14, 0);
        c.lineTo(-20, -h * 0.25);
        c.closePath();
        c.fill();
        c.restore();
      }
      if (age >= 0) {
        // 贯日极光横穿冰柱
        const beamFade = sat(1 - age / 340);
        if (beamFade > 0) {
          c.save();
          c.globalAlpha = beamFade;
          c.fillStyle = "#ffffff";
          c.fillRect(0, ty + (i - 2) * 18 - (i === 4 ? 14 : 4), boundsW, i === 4 ? 28 : 8);
          c.restore();
        }
        drawGroundWave(c, px, footY, 210, sat(age / 480), hue, "#ffffff", 5);
        if (!lowFps) drawDebris(c, px, footY, age, "#9ceeff", "#ffffff", 14, 175);
      }
    });
  } else {
    // tide-dragon：九天双龙螺旋俯冲连砸
    slamTimes.forEach((st, i) => {
      const age = time - st;
      if (age < 0) return;
      drawGroundWave(c, tx, footY, 260 + i * 50, sat(age / 580), hue, accent, 6);
      if (!lowFps) drawDebris(c, tx, footY, age, hue, accent, 12, 165);
    });
    const k = sat((time - hitAt) / Math.max(1, end - hitAt));
    for (let s = 0; s < 2; s++) {
      c.save();
      c.strokeStyle = s === 0 ? "#ffffff" : hue;
      c.lineWidth = s === 0 ? 7 : 13;
      c.globalAlpha = 0.72;
      c.beginPath();
      for (let i = 0; i <= 26; i++) {
        const u = i / 26;
        const px = tx + Math.sin(u * Math.PI * 5 + s * Math.PI + k * 8) * (150 * (1 - u * 0.5));
        const py = -20 + (footY + 20) * u;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.stroke();
      c.restore();
    }
  }

  c.restore();
}
