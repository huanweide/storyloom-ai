"use client";

/**
 * 翅端 · 落点光效（2026-12-31 半实）
 *
 * 一件「被知道 / 到手」的事发生时，不再在书眉弹一条浮体：
 *   ① 找到正文里那个词的文本锚（Range rect，找不到就退到正文列右缘）；
 *   ② 从锚点起一道带命格字的光，沿弧线飞向落点（行装 / 世界书 / 人物 …）；
 *   ③ 落到落点：光环 + 爆散 + 落章（"已入行装 · 灰褐棉衫"），并把落点按钮点亮一下。
 *
 * 光效品相由 `chiduanPreset`（纯函数）按名字给出：每件东西/每本世界书一道固定的光。
 * 这一层只画外置 canvas（挂到主题根上，pointer-events:none），不碰正文结构。
 */

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  chiduanCueKey,
  chiduanPreset,
  chiduanSinkSelector,
  chiduanStamp,
  CHIDUAN_DEDUPE_MS,
  type ChiduanCue,
  type ChiduanPattern,
  type ChiduanPreset,
} from "@/core/game/chiduan";
import { gameAudio } from "./game-audio";
import "./chiduan.css";

export interface ChiduanFxHandle {
  /** 放一道光：从正文里那个词的锚点飞进它该去的落点 */
  fire: (cue: ChiduanCue) => void;
}

interface Point {
  x: number;
  y: number;
}
type Curve = [Point, Point, Point, Point];
type MoteShape = "dot" | "star" | "ring" | "glyph" | "petal" | "streak";

interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  rot: number;
  spin: number;
  shape: MoteShape;
  hue: number;
  sat: number;
  light: number;
  alpha: number;
  glyph: string;
}

interface Fx {
  id: number;
  preset: ChiduanPreset;
  stamp: string;
  curve: Curve;
  start: number;
  lead: number;
  travel: number;
  arrive: number;
  end: number;
  sinkEl: HTMLElement | null;
  sinkRect: DOMRect | null;
  labelSide: "left" | "right";
  motes: Mote[];
  emit: number;
  arrived: boolean;
}

const LEAD = 80;
const ARRIVE = 820;
const MAX_MOTES = 260;
const MAX_EFFECTS = 5;

/* ── 小工具 ────────────────────────────────────────────────────────── */

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** 起飞曲线：先快后稳，约占一半航程就贴到目标（不和终点磨叽），后段只是停在落点上 */
const easeFly = (p: number) => 1 - Math.pow(1 - clamp(p, 0, 1), 4);
const easeOutCubic = (p: number) => 1 - Math.pow(1 - p, 3);

function bezier(c: Curve, t: number): Point {
  const u = 1 - t;
  const b0 = u * u * u;
  const b1 = 3 * u * u * t;
  const b2 = 3 * u * t * t;
  const b3 = t * t * t;
  return {
    x: b0 * c[0].x + b1 * c[1].x + b2 * c[2].x + b3 * c[3].x,
    y: b0 * c[0].y + b1 * c[1].y + b2 * c[2].y + b3 * c[3].y,
  };
}

function tangent(c: Curve, t: number): Point {
  const u = 1 - t;
  return {
    x: 3 * u * u * (c[1].x - c[0].x) + 6 * u * t * (c[2].x - c[1].x) + 3 * t * t * (c[3].x - c[2].x),
    y: 3 * u * u * (c[1].y - c[0].y) + 6 * u * t * (c[2].y - c[1].y) + 3 * t * t * (c[3].y - c[2].y),
  };
}

/** 起手低、到顶挑一下、再俯冲进落点：像被人「引」过去，不是直线飞 */
function makeCurve(p0: Point, p3: Point, preset: ChiduanPreset): Curve {
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const bow = preset.bow * Math.min(96, len * 0.26);
  const lift = Math.min(118, 28 + len * 0.2);
  const p1: Point = { x: p0.x + dx * 0.3 + nx * bow, y: p0.y + dy * 0.14 - lift };
  const p2: Point = { x: p0.x + dx * 0.72 + nx * bow * 0.7, y: p0.y + dy * 0.62 - lift * 0.45 };
  return [p0, p1, p2, p3];
}

let fontCache = "";
/** 画布写字要用解析后的字体族（canvas 不认 CSS 变量） */
function themeFont(): string {
  if (fontCache) return fontCache;
  let fam = "";
  try {
    const el =
      document.querySelector<HTMLElement>(".zm-edge-btn small") ||
      document.querySelector<HTMLElement>(".zm-edge-pg") ||
      document.querySelector<HTMLElement>("[data-game-theme]");
    if (el) fam = getComputedStyle(el).fontFamily || "";
  } catch {
    /* 取不到就用兜底 */
  }
  fontCache = fam && fam !== "serif" ? fam : '"KaiTi","STKaiti","Noto Serif SC","Songti SC",serif';
  return fontCache;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

/* ── 找正文里的锚点 ─────────────────────────────────────────────────── */

/** 在一个元素里找 `name` 的最后一处，返回它的屏幕坐标；找不到/不在视口返回 null */
function textAnchorIn(el: Element, name: string): Point | null {
  if (!name) return null;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes: Array<{ node: Text; start: number }> = [];
  let text = "";
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    if (!t.data) continue;
    nodes.push({ node: t, start: text.length });
    text += t.data;
  }
  if (!text) return null;
  const idx = text.lastIndexOf(name);
  if (idx < 0) return null;
  let lo = 0;
  let hi = nodes.length - 1;
  let pick = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (nodes[mid].start <= idx) {
      pick = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const n = nodes[pick];
  const off = idx - n.start;
  // 名字被热点按钮拆到两个文本节点里：这一处不算，下一轮重试
  if (off + name.length > n.node.data.length) return null;
  try {
    const range = document.createRange();
    range.setStart(n.node, off);
    range.setEnd(n.node, off + name.length);
    const rects = range.getClientRects();
    const rect = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    // 滚出视口（或钻到顶栏底下）就不从这里起——宁可退回正文列，不从屏外飞
    if (rect.bottom < 76 || rect.top > window.innerHeight - 64) return null;
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  } catch {
    return null;
  }
}

function findAnchorPoint(name: string): Point | null {
  if (!name) return null;
  const scroller = document.querySelector(".nv-saga-body") || document;
  const turns = scroller.querySelectorAll<HTMLElement>(".zm-turn.zm-prose");
  for (let i = turns.length - 1; i >= 0; i--) {
    const hit = textAnchorIn(turns[i], name);
    if (hit) return hit;
  }
  return null;
}

/** 名字还没写进正文、或压根没写：从正文列尾部起（不凭空从屏幕中间冒） */
function fallbackAnchor(): Point {
  const turns = document.querySelectorAll<HTMLElement>(".nv-saga-body .zm-turn.zm-prose");
  const el = turns[turns.length - 1];
  if (el) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      return {
        x: clamp(r.right - 46, 60, window.innerWidth - 80),
        y: clamp(r.bottom - 24, 90, window.innerHeight - 90),
      };
    }
  }
  return { x: window.innerWidth * 0.42, y: window.innerHeight * 0.5 };
}

/* ── 画：光 ─────────────────────────────────────────────────────────── */

function hueOf(hue: number, sat: number, light: number, a = 1) {
  return `hsla(${hue} ${sat}% ${light}% / ${a})`;
}

/** 一根渐细的丝：4 层叠出「芯亮、边晕」的质感（纸面上不用 lighter，用饱和度撑） */
function drawRibbon(ctx: CanvasRenderingContext2D, fx: Fx, head: number, fade = 1) {
  const p = fx.preset;
  const from = Math.max(0, head - p.tail);
  const N = 22;
  const pts: Point[] = [];
  for (let i = 0; i <= N; i++) pts.push(bezier(fx.curve, from + ((head - from) * i) / N));
  const passes = [
    { mul: 24, alpha: 0.12, blur: 20, light: clamp(p.light - 4, 20, 70), sat: p.sat },
    { mul: 11, alpha: 0.34, blur: 9, light: clamp(p.light + 4, 30, 74), sat: p.sat },
    { mul: 4.4, alpha: 0.95, blur: 4, light: clamp(p.light + 18, 40, 78), sat: Math.max(42, p.sat - 8) },
    { mul: 1.7, alpha: 0.98, blur: 0, light: 95, sat: 92 },
  ];
  for (const pass of passes) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.shadowColor = hueOf(p.hue, p.sat, clamp(p.light + 10, 30, 78), 0.6);
    ctx.shadowBlur = pass.blur;
    ctx.strokeStyle = hueOf(p.hue, pass.sat, pass.light, 1);
    for (let i = 1; i <= N; i++) {
      const w = Math.pow(i / N, 1.35);
      ctx.globalAlpha = clamp(pass.alpha * fade * (0.2 + 0.8 * w), 0, 1);
      ctx.lineWidth = Math.max(0.6, pass.mul * w);
      ctx.beginPath();
      ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
      ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** 光头：光晕 + 命格字 + 一圈星芒 */
function drawHead(ctx: CanvasRenderingContext2D, fx: Fx, head: number, now: number) {
  const p = fx.preset;
  const h = bezier(fx.curve, head);
  const pulse = 29 + Math.sin(now / 90) * 3.5;

  ctx.save();
  const g = ctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, pulse + 10);
  g.addColorStop(0, hueOf(p.hue, p.sat, clamp(p.light + 28, 52, 86), 0.82));
  g.addColorStop(0.42, hueOf(p.hue, p.sat, clamp(p.light + 8, 40, 74), 0.38));
  g.addColorStop(1, hueOf(p.hue, p.sat, p.light, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(h.x, h.y, pulse + 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 星芒（两道细十字，慢慢转）
  ctx.save();
  ctx.translate(h.x, h.y);
  ctx.rotate(now / 900);
  ctx.strokeStyle = hueOf(p.hue, p.sat, clamp(p.light + 20, 50, 80), 0.8);
  ctx.lineWidth = 1.4;
  ctx.shadowColor = hueOf(p.hue, p.sat, 70, 0.85);
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.moveTo(-31, 0);
  ctx.lineTo(31, 0);
  ctx.moveTo(0, -31);
  ctx.lineTo(0, 31);
  ctx.stroke();
  ctx.restore();

  // 命格字
  ctx.save();
  ctx.font = `700 19px ${themeFont()}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = hueOf(p.hue, Math.max(50, p.sat), clamp(p.light - 16, 18, 40), 0.96);
  ctx.shadowColor = hueOf(p.hue, p.sat, clamp(p.light + 26, 60, 88), 0.9);
  ctx.shadowBlur = 10;
  ctx.fillText(p.glyph, h.x, h.y + 0.5);
  ctx.restore();
}

function pickShape(pattern: ChiduanPattern, forBurst = false): MoteShape {
  const r = Math.random();
  switch (pattern) {
    case "star":
      return r < 0.55 ? "star" : "dot";
    case "flame":
      return r < 0.7 ? "streak" : "dot";
    case "leaf":
      return r < 0.7 ? "petal" : "dot";
    case "moon":
      return r < 0.55 ? "ring" : "dot";
    case "sigil":
      return r < 0.5 ? "glyph" : "dot";
    case "mist":
    default:
      return "dot";
  }
}

function paintMote(ctx: CanvasRenderingContext2D, m: Mote) {
  const k = m.age / m.life;
  const alpha = clamp((1 - k) * 1.25, 0, 1) * m.alpha;
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);
  const fill = hueOf(m.hue, m.sat, m.light, 1);
  ctx.fillStyle = fill;
  ctx.strokeStyle = fill;
  ctx.shadowColor = hueOf(m.hue, m.sat, clamp(m.light + 8, 40, 86), 0.75);
  ctx.shadowBlur = 7;
  if (m.shape === "star") {
    ctx.translate(m.x, m.y);
    ctx.rotate(m.rot);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const rr = i % 2 === 0 ? m.size * 1.5 : m.size * 0.46;
      const a = (Math.PI * i) / 4;
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else if (m.shape === "ring") {
    ctx.lineWidth = Math.max(1, m.size * 0.42);
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.size * 1.05, 0, Math.PI * 2);
    ctx.stroke();
  } else if (m.shape === "glyph") {
    ctx.font = `700 ${Math.round(m.size * 4.4)}px ${themeFont()}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(m.glyph || "光", m.x, m.y);
  } else if (m.shape === "petal") {
    ctx.translate(m.x, m.y);
    ctx.rotate(m.rot);
    ctx.beginPath();
    ctx.ellipse(0, 0, m.size * 1.7, m.size * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (m.shape === "streak") {
    const ang = Math.atan2(m.vy, m.vx);
    ctx.lineWidth = Math.max(0.9, m.size * 0.85);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(m.x, m.y);
    ctx.lineTo(m.x - Math.cos(ang) * m.size * 4.6, m.y - Math.sin(ang) * m.size * 4.6);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(m.x, m.y, m.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function pushMote(fx: Fx, m: Mote) {
  if (fx.motes.length >= MAX_MOTES) fx.motes.shift();
  fx.motes.push(m);
}

function emitDust(fx: Fx, head: number, dt: number) {
  const p = fx.preset;
  fx.emit += (dt / 1000) * p.dust * 1.7;
  while (fx.emit >= 1) {
    fx.emit -= 1;
    const h = bezier(fx.curve, clamp(head - Math.random() * 0.035, 0, 1));
    const tg = tangent(fx.curve, head);
    const tl = Math.hypot(tg.x, tg.y) || 1;
    const sp = 12 + Math.random() * 52;
    pushMote(fx, {
      x: h.x + (Math.random() - 0.5) * 10,
      y: h.y + (Math.random() - 0.5) * 10,
      vx: -(tg.x / tl) * sp + (Math.random() - 0.5) * 26,
      vy: -(tg.y / tl) * sp + (Math.random() - 0.5) * 26,
      age: 0,
      life: 380 + Math.random() * 460,
      size: 1.2 + Math.random() * 2.4,
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 4,
      shape: pickShape(p.pattern),
      hue: p.hue + (Math.random() - 0.5) * 22,
      sat: clamp(p.sat - 6 + Math.random() * 10, 30, 96),
      light: clamp(p.light + 12 + Math.random() * 14, 40, 78),
      alpha: 0.5 + Math.random() * 0.4,
      glyph: p.glyph,
    });
  }
}

function spawnBurst(fx: Fx) {
  const p = fx.preset;
  const end = fx.curve[3];
  const n = p.burst;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 44 + Math.random() * 150;
    pushMote(fx, {
      x: end.x + Math.cos(a) * 5,
      y: end.y + Math.sin(a) * 4,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp * 0.72 - 18,
      age: 0,
      life: 420 + Math.random() * 430,
      size: 1.1 + Math.random() * 2.1,
      rot: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 5,
      shape: pickShape(p.pattern, true),
      hue: p.hue + (Math.random() - 0.5) * 26,
      sat: clamp(p.sat - 4 + Math.random() * 10, 30, 96),
      light: clamp(p.light + 10 + Math.random() * 16, 40, 80),
      alpha: 0.6 + Math.random() * 0.4,
      glyph: p.glyph,
    });
  }
}

function updateMotes(ctx: CanvasRenderingContext2D, fx: Fx, dt: number) {
  const k = dt / 1000;
  for (let i = fx.motes.length - 1; i >= 0; i--) {
    const m = fx.motes[i];
    m.age += dt;
    if (m.age >= m.life) {
      fx.motes.splice(i, 1);
      continue;
    }
    m.x += m.vx * k;
    m.y += m.vy * k;
    const drag = Math.exp(-dt / (m.age > 300 ? 300 : 900));
    m.vx *= drag;
    m.vy *= drag;
    m.vy += 22 * k;
    m.rot += m.spin * k;
    paintMote(ctx, m);
  }
}

function drawStamp(ctx: CanvasRenderingContext2D, fx: Fx, alpha: number, slide: number) {
  if (alpha <= 0.02) return;
  const p = fx.preset;
  const font = themeFont();
  const text = fx.stamp;
  ctx.save();
  ctx.font = `600 12.5px ${font}`;
  const tw = ctx.measureText(text).width;
  const chipH = 26;
  const glyphBox = 22;
  const w = glyphBox + tw + 20;
  const r = fx.sinkRect;
  let x: number;
  let y: number;
  if (r) {
    x = fx.labelSide === "left" ? r.left - 14 - w : r.right + 14;
    y = r.top + r.height / 2 - chipH / 2;
  } else {
    const e = fx.curve[3];
    x = fx.labelSide === "left" ? e.x - 18 - w : e.x + 18;
    y = e.y - chipH / 2;
  }
  x = clamp(x, 10, Math.max(10, window.innerWidth - w - 10));
  y = clamp(y, 10, Math.max(10, window.innerHeight - chipH - 10));
  x += (fx.labelSide === "left" ? 1 : -1) * (1 - slide) * 12;

  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.shadowColor = "rgba(64,44,14,.24)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  roundRectPath(ctx, x, y, w, chipH, 4);
  ctx.fillStyle = "rgba(252,247,235,.95)";
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  roundRectPath(ctx, x + 0.5, y + 0.5, w - 1, chipH - 1, 4);
  ctx.lineWidth = 1;
  ctx.strokeStyle = hueOf(p.hue, Math.max(42, p.sat), clamp(p.light - 8, 22, 50), 0.55);
  ctx.stroke();
  // 命格印块
  ctx.fillStyle = hueOf(p.hue, p.sat, clamp(p.light, 22, 52), 1);
  roundRectPath(ctx, x + 3, y + 3, glyphBox - 2, chipH - 6, 3);
  ctx.fill();
  ctx.fillStyle = "#fff8e8";
  ctx.font = `700 12px ${font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(p.glyph, x + 3 + (glyphBox - 2) / 2, y + chipH / 2 + 0.5);
  // 落章文字
  ctx.fillStyle = "#3b3327";
  ctx.font = `600 12.5px ${font}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + glyphBox + 6, y + chipH / 2 + 0.5);
  ctx.restore();
}

/* ── 组件 ─────────────────────────────────────────────────────────── */

const ChiduanFxInner = forwardRef<ChiduanFxHandle, { className?: string; enabled?: boolean }>(function ChiduanFxInner(
  { enabled = true },
  ref,
) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const effectsRef = useRef<Fx[]>([]);
  const rafRef = useRef(0);
  const lastRef = useRef(0);
  const dprRef = useRef(1);
  const seqRef = useRef(0);
  const nextStartRef = useRef(0);
  const timersRef = useRef<number[]>([]);
  /** 去重：同一条发现（名字相同）在窗口内只演一次，流里的即时提示与结算的兜底不各放一炮 */
  const seenRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    // 浮层挂到主题根（保住 paper 主题的层叠与样式作用域），拿不到再退回 body
    const themed = document.querySelector<HTMLElement>("[data-game-theme]");
    setHost(themed || document.body);
    return () => {
      setHost(null);
      for (const t of timersRef.current) window.clearTimeout(t);
      timersRef.current = [];
    };
  }, []);

  const pulseSink = useCallback((el: HTMLElement | null, preset: ChiduanPreset) => {
    if (!el) return;
    try {
      el.style.setProperty("--chiduan-glow", `hsl(${preset.hue} ${preset.sat}% ${clamp(preset.light + 6, 35, 68)}%)`);
    } catch {
      /* 只是装饰变量，失败无妨 */
    }
    el.classList.remove("chiduan-hit");
    // 强制重排，保证连点能重播
    void el.offsetWidth;
    el.classList.add("chiduan-hit");
    const timer = window.setTimeout(() => {
      el.classList.remove("chiduan-hit");
      el.style.removeProperty("--chiduan-glow");
    }, 860);
    timersRef.current.push(timer);
  }, []);

  const drawFrame = useCallback((now: number) => {
    rafRef.current = 0;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dt = clamp(now - (lastRef.current || now), 8, 48);
    lastRef.current = now;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const dpr = dprRef.current || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const list = effectsRef.current;
    for (const fx of list) {
      const elapsed = now - fx.start;
      if (elapsed < 0) continue;
      const t = elapsed - fx.lead;
      if (t < 0) {
        // 起势：在锚点上先收一点光（anticipation）
        const a = clamp(1 + t / fx.lead, 0, 1);
        const p = fx.preset;
        const o = fx.curve[0];
        ctx.save();
        const rr = 5 + a * 11;
        ctx.strokeStyle = hueOf(p.hue, p.sat, clamp(p.light + 10, 40, 76), (1 - a * 0.6) * 0.62);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(o.x, o.y, rr, 0, Math.PI * 2);
        ctx.stroke();
        const g = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, 15 + a * 8);
        g.addColorStop(0, hueOf(p.hue, p.sat, 74, 0.5 * a));
        g.addColorStop(1, hueOf(p.hue, p.sat, p.light, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(o.x, o.y, 15 + a * 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }
      if (t < fx.travel) {
        const p = t / fx.travel;
        const head = easeFly(p);
        emitDust(fx, head, dt);
        drawRibbon(ctx, fx, head, 1);
        drawHead(ctx, fx, head, now);
        updateMotes(ctx, fx, dt);
        continue;
      }
      const a = clamp((t - fx.travel) / fx.arrive, 0, 1);
      if (!fx.arrived) {
        fx.arrived = true;
        spawnBurst(fx);
        pulseSink(fx.sinkEl, fx.preset);
        gameAudio.chiduanLand(fx.preset.kind);
      }
      // 尾迹在落点散开
      drawRibbon(ctx, fx, 1, Math.max(0, 1 - a * 2.2));
      updateMotes(ctx, fx, dt);
      // 光环（两圈，第二圈慢半拍）
      const end = fx.curve[3];
      const pr = fx.preset;
      const e1 = easeOutCubic(a);
      // 落点先亮一下（很短的一团光，压过纸面）
      const flash = clamp(1 - a / 0.28, 0, 1);
      if (flash > 0.01) {
        ctx.save();
        const fg = ctx.createRadialGradient(end.x, end.y, 0, end.x, end.y, pr.ring * 1.2);
        fg.addColorStop(0, hueOf(pr.hue, pr.sat, clamp(pr.light + 26, 50, 86), 0.5 * flash));
        fg.addColorStop(0.5, hueOf(pr.hue, pr.sat, clamp(pr.light + 10, 40, 76), 0.22 * flash));
        fg.addColorStop(1, hueOf(pr.hue, pr.sat, pr.light, 0));
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.arc(end.x, end.y, pr.ring * 1.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.save();
      ctx.strokeStyle = hueOf(pr.hue, pr.sat, clamp(pr.light + 4, 30, 70), (1 - a) * 0.85);
      ctx.lineWidth = 3.6 * (1 - a) + 0.5;
      ctx.shadowColor = hueOf(pr.hue, pr.sat, 70, 0.8);
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(end.x, end.y, 6 + pr.ring * e1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      const a2 = clamp((a - 0.16) / 0.84, 0, 1);
      if (a2 > 0) {
        ctx.save();
        ctx.strokeStyle = hueOf(pr.hue, pr.sat, clamp(pr.light + 8, 34, 74), (1 - a2) * 0.5);
        ctx.lineWidth = 2.2 * (1 - a2) + 0.4;
        ctx.beginPath();
        ctx.arc(end.x, end.y, 4 + pr.ring * 0.62 * easeOutCubic(a2), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      // 落章：落定后长出来，停一会儿再散
      const fadeIn = clamp(a / 0.14, 0, 1);
      const fadeOut = a < 0.82 ? 1 : clamp(1 - (a - 0.82) / 0.18, 0, 1);
      drawStamp(ctx, fx, fadeIn * fadeOut, easeOutCubic(fadeIn));
    }

    // 清掉该死的效果
    if (list.length) {
      effectsRef.current = list.filter((fx) => now < fx.end);
    }
    if (effectsRef.current.length > 0) {
      rafRef.current = requestAnimationFrame(drawFrame);
    } else {
      // 最后一道也散完了：把画布擦干净，别留一枚残影钉在屏上
      ctx.clearRect(0, 0, W, H);
      lastRef.current = 0;
    }
  }, [pulseSink]);

  const kick = useCallback(() => {
    if (rafRef.current) return;
    lastRef.current = 0;
    rafRef.current = requestAnimationFrame(drawFrame);
  }, [drawFrame]);

  const makeEffect = useCallback(
    (cue: ChiduanCue, preset: ChiduanPreset, sinkKey: ReturnType<typeof chiduanPreset>["sink"], from: Point) => {
      const sinkEl = document.querySelector<HTMLElement>(chiduanSinkSelector(sinkKey));
      let sinkRect: DOMRect | null = sinkEl ? sinkEl.getBoundingClientRect() : null;
      // 专注模式会藏起书脊/书口：按钮量出来是 0 尺寸，不能把光送到左上角去
      if (sinkRect && (sinkRect.width < 2 || sinkRect.height < 2)) sinkRect = null;
      const to: Point = sinkRect
        ? { x: sinkRect.left + sinkRect.width / 2, y: sinkRect.top + sinkRect.height / 2 }
        : { x: window.innerWidth - 42, y: window.innerHeight * 0.5 };
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      // 短促起飞：不靠时长拖出「飞」的错觉，靠 easeFly 在头半程就贴目标
      const travel = clamp(290 + length * 0.15, 300, 540);
      const now = performance.now();
      const start = Math.max(now + 36, nextStartRef.current + 130);
      nextStartRef.current = start;
      const fx: Fx = {
        id: ++seqRef.current,
        preset,
        stamp: chiduanStamp(cue, preset),
        curve: makeCurve(from, to, preset),
        start,
        lead: LEAD,
        travel,
        arrive: ARRIVE,
        end: start + LEAD + travel + ARRIVE + 80,
        sinkEl,
        sinkRect,
        labelSide: to.x > window.innerWidth / 2 ? "left" : "right",
        motes: [],
        emit: 0,
        arrived: false,
      };
      // 起飞音在排期时就响（不放进首帧 rAF：那帧万一已越过航程，会只剩落地声）
      const flyRate = preset.kind === "event" ? 0.94 : preset.kind === "world" ? 0.98 : 1.04;
      gameAudio.chiduanFly(flyRate);
      const list = effectsRef.current;
      if (list.length >= MAX_EFFECTS) list.shift();
      list.push(fx);
      kick();
    },
    [kick],
  );

  const fire = useCallback(
    (cue: ChiduanCue) => {
      if (typeof window === "undefined" || !enabled) return;
      // 同一条发现只演一遍（流里 NE|/CI| 与 done.discoveries 会各报一次）
      const key = chiduanCueKey(cue);
      if (key) {
        const now = performance.now();
        const seen = seenRef.current;
        for (const [k, t] of seen) {
          if (now - t > CHIDUAN_DEDUPE_MS) seen.delete(k);
        }
        if (seen.has(key)) return;
        seen.set(key, now);
      }
      const preset = chiduanPreset(cue);
      const sinkKey = cue.sink || preset.sink;
      const sinkEl = document.querySelector<HTMLElement>(chiduanSinkSelector(sinkKey));
      const reduced =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduced) {
        // 少动：不飞光，只让落点自己亮一下，落地音保留
        pulseSink(sinkEl, preset);
        gameAudio.chiduanLand(preset.kind);
        return;
      }
      const immediate = findAnchorPoint(cue.name || "");
      if (immediate) {
        makeEffect(cue, preset, sinkKey, immediate);
        return;
      }
      // 那个词可能还没从流里长出来（或模型没把它写进正文）：等一会儿，还没有就从正文列尾起
      const deadline = performance.now() + 1600;
      const tryFind = () => {
        const hit = findAnchorPoint(cue.name || "");
        if (hit) {
          makeEffect(cue, preset, sinkKey, hit);
          return;
        }
        if (performance.now() < deadline) {
          const t = window.setTimeout(tryFind, 90);
          timersRef.current.push(t);
          return;
        }
        makeEffect(cue, preset, sinkKey, fallbackAnchor());
      };
      const t0 = window.setTimeout(tryFind, 70);
      timersRef.current.push(t0);
    },
    [enabled, makeEffect, pulseSink],
  );

  useImperativeHandle(ref, () => ({ fire }), [fire]);

  // 画布尺寸跟视口走（DPR 封顶 2.5，别为一块特效把 4K 屏拖垮）
  useEffect(() => {
    if (!host) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      dprRef.current = dpr;
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
    };
    resize();
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      effectsRef.current = [];
    };
  }, [host]);

  if (!host) return null;
  return createPortal(
    <canvas ref={canvasRef} className="chiduan-fx" aria-hidden="true" data-chiduan-fx="1" />,
    host,
  );
});

export const ChiduanFx = ChiduanFxInner;
export default ChiduanFx;
