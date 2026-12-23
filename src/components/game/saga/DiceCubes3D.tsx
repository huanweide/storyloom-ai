"use client";

/**
 * 真 3D 十面骰（d10 × 2：左 = 十位骰，右 = 个位骰）—— 2026-12-19 升级版
 *
 * 旧版是两枚立方体（六个面画随机数字，滚动时靠定时器换字），现在换成：
 *   · 真 d10 几何：五角偏方面体（10 个风筝面，数字 0–9 各刻一面），见 ./DiceD10.ts
 *   · 绒面骰盘 + 烫金环 + 影棚三点光 + 定向光阴影，象牙纸面骰子用 CanvasTexture 现画（不加载外部模型/贴图）
 *   · 翻滚：手写轻量刚体（重力、落地弹震衰减、盘壁反弹、三轴角速度积分）；只要 rolling=true 就一直接着抛
 *   · 落定：rolling 翻 false 时，姿态 slerp 到「结果那一面正对镜头、数字是正的」+ 轻微落桌小弹跳
 *   · 结果揭示：按结果档位给微光脉冲与色温——金区 1–10 赤金最强 / 96–100 朱砂红 / 成功青玉 / 失败灰（需可选 successRate）
 *   · 十位 / 个位 两枚骰子的读数完全由 props.d100 决定：骰子不掷点数、不改点数、不提前泄漏点数
 *   · 尊重 prefers-reduced-motion：不翻滚、不脉冲，结果一步到位
 *   · WebGL 不可用时回退到 DOM 平面骰（仍显示相同的两枚数字、同样的可访问文字）
 *
 * 开源借鉴（没有拷贝任何代码/模型/贴图）：
 *   · byWulf/threejs-dice（MIT；基于 Anton Natarov 的公有领域 Online 3D dice roller）——「点数先定、动画照着演」
 *   · @3d-dice/dice-box（MIT）——读它的 README 了解骰盘/主题生态；未引入其 Babylon/Ammo 运行时
 * 不引入新依赖：只用项目里已有的 three。
 *
 * 对外 props 契约不变：{ rolling: boolean; d100: number }（page.tsx 零改动即可）。
 * 新增可选 { successRate?: number }：传了才能区分「成功 / 失败」色温；不传时只区分 金区 / 大凶 / 中性。
 */

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { buildD10Faces, buildD10Geometry, d10QuaternionForDigit, D10_UV } from "./DiceD10";
import { deriveDiceTone, diceAriaLabel, diceDigits, DICE_TONE_HEX, type DiceTone } from "./DiceTone";

export interface DiceCubes3DProps {
  rolling: boolean;
  d100: number;
  /** 可选：本轮成功率（1–100）。传了才能区分 成功/失败 色温；不传按 金区/大凶/中性。 */
  successRate?: number;
}

/* ────────────────────────── 视觉参数 ────────────────────────── */

const TONE_FX: Record<DiceTone, { hex: number; base: number; amp: number; dur: number; freq: number; light: number }> = {
  lucky: { hex: DICE_TONE_HEX.lucky, base: 0.16, amp: 0.62, dur: 2.6, freq: 1.5, light: 2.6 },
  disaster: { hex: DICE_TONE_HEX.disaster, base: 0.14, amp: 0.55, dur: 2.6, freq: 1.15, light: 2.2 },
  success: { hex: DICE_TONE_HEX.success, base: 0.07, amp: 0.26, dur: 1.9, freq: 1.3, light: 1.1 },
  fail: { hex: DICE_TONE_HEX.fail, base: 0.02, amp: 0.06, dur: 1.3, freq: 1.0, light: 0.35 },
  neutral: { hex: DICE_TONE_HEX.neutral, base: 0.05, amp: 0.14, dur: 1.6, freq: 1.2, light: 0.6 },
};

const DICE_CSS = `
.dp-dice{position:relative;display:flex;flex-direction:column;align-items:center;width:100%;max-width:324px;margin:0 auto 2px;user-select:none;-webkit-user-select:none;--dp-glow:rgba(255,210,120,0);}
.dp-dice .dp-stage{position:relative;z-index:1;width:100%;height:172px;border-radius:18px;}
.dp-dice .dp-stage canvas{display:block;width:100% !important;height:100% !important;border-radius:18px;}
.dp-dice .dp-halo{position:absolute;z-index:0;left:50%;top:40%;width:88%;height:80%;transform:translate(-50%,-50%);border-radius:50%;pointer-events:none;filter:blur(16px);opacity:0;background:radial-gradient(ellipse at 50% 50%,var(--dp-glow) 0%,transparent 68%);}
.dp-dice[data-state="settled"][data-tone="lucky"]{--dp-glow:rgba(255,186,74,.66);}
.dp-dice[data-state="settled"][data-tone="disaster"]{--dp-glow:rgba(255,78,54,.58);}
.dp-dice[data-state="settled"][data-tone="success"]{--dp-glow:rgba(120,230,170,.36);}
.dp-dice[data-state="settled"][data-tone="fail"]{--dp-glow:rgba(160,150,140,.18);}
.dp-dice[data-state="settled"][data-tone="neutral"]{--dp-glow:rgba(255,214,150,.30);}
.dp-dice[data-state="settled"] .dp-halo{animation:dp-halo 2.3s ease-out both;}
.dp-dice[data-state="settled"][data-tone="lucky"] .dp-halo{animation-duration:2.6s;}
.dp-dice[data-state="settled"][data-tone="disaster"] .dp-halo{animation-duration:2.6s;}
@keyframes dp-halo{0%{opacity:0;transform:translate(-50%,-50%) scale(.84);}16%{opacity:1;transform:translate(-50%,-50%) scale(1.03);}55%{opacity:.55;transform:translate(-50%,-50%) scale(1.08);}100%{opacity:0;transform:translate(-50%,-50%) scale(1.14);}}
.dp-dice .dp-labels{position:relative;z-index:1;display:flex;width:100%;padding:0 29%;margin-top:1px;box-sizing:border-box;font-family:var(--zm-kai,inherit);font-size:10px;line-height:16px;letter-spacing:.26em;color:#8D7A5C;pointer-events:none;}
.dp-dice .dp-labels span{flex:1 1 0;text-align:center;}
.dp-dice .dp-fallback{position:relative;z-index:1;display:flex;align-items:center;justify-content:center;gap:13%;width:100%;height:172px;}
.dp-dice .dp-fdie{position:relative;width:74px;height:95px;filter:drop-shadow(0 10px 9px rgba(40,22,10,.34));will-change:transform;}
.dp-dice .dp-fdie.is-rolling{animation:dp-fshake .46s ease-in-out infinite;}
.dp-dice .dp-fdie-1.is-rolling{animation-delay:-.17s;}
.dp-dice .dp-fdie.is-settled{animation:dp-fland .55s cubic-bezier(.2,1.35,.4,1) both;}
.dp-dice .dp-fdie-1.is-settled{animation-delay:.06s;}
.dp-dice .dp-fdice-svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;}
.dp-dice .dp-fdigit{position:absolute;left:0;top:0;width:100%;height:100%;display:flex;align-items:center;justify-content:center;padding-top:9px;box-sizing:border-box;font-family:Georgia,"Times New Roman",serif;font-weight:700;font-size:37px;line-height:1;color:#8E2F24;text-shadow:0 1px 0 rgba(255,255,255,.6);}
@keyframes dp-fshake{0%,100%{transform:translateY(0) rotate(-14deg) scale(.98);}25%{transform:translateY(-16px) rotate(6deg) scale(1.03);}50%{transform:translateY(2px) rotate(20deg) scale(.97);}75%{transform:translateY(-9px) rotate(-4deg) scale(1.02);}}
@keyframes dp-fland{0%{transform:translateY(-16px) rotate(-24deg) scale(1.1);opacity:.4;}60%{transform:translateY(2px) rotate(3deg) scale(.97);opacity:1;}100%{transform:translateY(0) rotate(0deg) scale(1);}}
@media (max-width:380px){.dp-dice .dp-stage,.dp-dice .dp-fallback{height:158px;}}
@media (max-height:640px){.dp-dice .dp-stage,.dp-dice .dp-fallback{height:138px;}}
@media (prefers-reduced-motion:reduce){.dp-dice .dp-halo{animation:none !important;opacity:0 !important;}.dp-dice .dp-fdie.is-rolling{animation:none !important;}.dp-dice .dp-fdie.is-settled{animation:none !important;}}
`;

/* ────────────────────────── Canvas 贴图 ────────────────────────── */

function makeCanvasTexture(size: number): { ctx: CanvasRenderingContext2D; texture: THREE.CanvasTexture } {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { ctx, texture };
}

/** 十张骰面：象牙纸底 + 朱砂数字（数字 0–9 各一张；uv 把风筝四角映射到画布上：P 顶、B 底） */
function buildDigitTextures(): THREE.CanvasTexture[] {
  const S = 256;
  const out: THREE.CanvasTexture[] = [];
  const P: [number, number] = [D10_UV.P[0] * S, (1 - D10_UV.P[1]) * S];
  const A: [number, number] = [D10_UV.A[0] * S, (1 - D10_UV.A[1]) * S];
  const B: [number, number] = [D10_UV.B[0] * S, (1 - D10_UV.B[1]) * S];
  const C: [number, number] = [D10_UV.C[0] * S, (1 - D10_UV.C[1]) * S];

  for (let digit = 0; digit < 10; digit++) {
    const { ctx, texture } = makeCanvasTexture(S);
    // 象牙纸面
    const bg = ctx.createLinearGradient(0, 0, S * 0.9, S);
    bg.addColorStop(0, "#FFFBF0");
    bg.addColorStop(0.5, "#F6EAD0");
    bg.addColorStop(1, "#E2CBA2");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, S, S);
    // 左上柔光
    const hl = ctx.createRadialGradient(S * 0.36, S * 0.28, 4, S * 0.36, S * 0.28, S * 0.7);
    hl.addColorStop(0, "rgba(255,255,255,.62)");
    hl.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = hl;
    ctx.fillRect(0, 0, S, S);
    // 风筝形倒角描边（贴图在面外不显示，这条线就是骰面边缘）
    const kite = () => {
      ctx.beginPath();
      ctx.moveTo(P[0], P[1]);
      ctx.lineTo(A[0], A[1]);
      ctx.lineTo(B[0], B[1]);
      ctx.lineTo(C[0], C[1]);
      ctx.closePath();
    };
    kite();
    ctx.strokeStyle = "rgba(112,58,34,.62)";
    ctx.lineWidth = 8;
    ctx.stroke();
    kite();
    ctx.strokeStyle = "rgba(255,248,230,.5)";
    ctx.lineWidth = 2;
    ctx.stroke();

    // 数字（画在风筝最宽处偏上，保证整字落在面内）
    ctx.save();
    ctx.fillStyle = "#8C2E22";
    ctx.font = '700 104px Georgia, "Times New Roman", "Songti SC", "SimSun", serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(90,26,12,.38)";
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 3;
    ctx.fillText(String(digit), S * 0.5, S * 0.55);
    ctx.restore();
    // 数字下方一枚小朱点（像刻印的落款）
    ctx.fillStyle = "rgba(140,46,34,.55)";
    ctx.beginPath();
    ctx.arc(S * 0.5, S * 0.83, 3.2, 0, Math.PI * 2);
    ctx.fill();

    texture.needsUpdate = true;
    out.push(texture);
  }
  return out;
}

/** 骰盘：深色绒面（暖红棕 → 墨黑）+ 细绒噪点 + 两道烫金细环 + 暗角 */
function makeTrayTexture(): THREE.CanvasTexture {
  const S = 512;
  const { ctx, texture } = makeCanvasTexture(S);
  const c = S / 2;
  const g = ctx.createRadialGradient(c * 0.9, c * 0.86, 12, c, c, S * 0.52);
  g.addColorStop(0, "#4B2F26");
  g.addColorStop(0.45, "#35211C");
  g.addColorStop(0.82, "#201310");
  g.addColorStop(1, "#110A09");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(c, c, c, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 2200; i++) {
    const a = Math.random() * Math.PI * 2;
    const rr = Math.sqrt(Math.random()) * c * 0.985;
    ctx.fillStyle = Math.random() > 0.5 ? "rgba(255,220,180,0.030)" : "rgba(0,0,0,0.05)";
    ctx.fillRect(c + Math.cos(a) * rr, c + Math.sin(a) * rr, 1.4, 1.4);
  }
  ctx.strokeStyle = "rgba(212,165,96,0.44)";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(212,165,96,0.18)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.955, 0, Math.PI * 2);
  ctx.stroke();
  const v = ctx.createRadialGradient(c, c, c * 0.55, c, c, c);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,0.55)");
  ctx.fillStyle = v;
  ctx.beginPath();
  ctx.arc(c, c, c, 0, Math.PI * 2);
  ctx.fill();
  texture.needsUpdate = true;
  return texture;
}

/** 先探一次 WebGL：不可用就直接降级，不去构造 WebGLRenderer（免得在控制台打一条无意义的报错） */
function probeWebGL(): boolean {
  try {
    const probe = document.createElement("canvas");
    const gl: WebGLRenderingContext | WebGL2RenderingContext | null =
      probe.getContext("webgl2") ?? probe.getContext("webgl");
    if (!gl) return false;
    // 探针用完立刻释放上下文，别占着浏览器的 WebGL context 名额
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/* ────────────────────────── 组件 ────────────────────────── */

export function DiceCubes3D({ rolling, d100, successRate }: DiceCubes3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rollingRef = useRef(rolling);
  const targetRef = useRef(d100);
  const rateRef = useRef<number | undefined>(successRate);
  rollingRef.current = rolling;
  targetRef.current = d100;
  rateRef.current = successRate;

  /** WebGL 不可用（禁 GPU / 无头环境 / 老浏览器）→ 回退 DOM 骰，绝不炸页面 */
  const [webglFailed, setWebglFailed] = useState(false);
  const syncRef = useRef<(() => void) | null>(null);

  // props 变了：通知场景（滚动 → 落定、点数更新、成功率档位变化）
  useEffect(() => {
    syncRef.current?.();
  }, [rolling, d100, successRate]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    if (!probeWebGL()) {
      setWebglFailed(true);
      return;
    }
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      setWebglFailed(true);
      return;
    }

    let disposed = false;
    const canvas = renderer.domElement;

    const readSize = () => ({
      w: Math.max(160, Math.round(host.clientWidth || 324)),
      h: Math.max(120, Math.round(host.clientHeight || 172)),
    });
    let { w, h } = readSize();
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(w, h, false);
    renderer.shadowMap.enabled = true;
    // 旧版用 PCFSoftShadowMap，three r18x 会打弃用告警；改用 PCFShadowMap
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.setAttribute("aria-hidden", "true");
    host.appendChild(canvas);

    // ── 场景与镜头（俯视约 36°，骰盘与两枚骰子的顶面、侧面同时可见）
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, w / h, 0.1, 60);
    camera.position.set(0, 5.15, 6.9);
    camera.lookAt(0, 0.18, 0);

    // ── 光：暖主光（投影）+ 冷侧逆光 + 天光 + 档位辉光点光源
    scene.add(new THREE.HemisphereLight(0xfff2dc, 0x2a1710, 0.85));
    const keyLight = new THREE.DirectionalLight(0xfff3dd, 2.7);
    keyLight.position.set(2.8, 6.4, 4.4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -3.4;
    keyLight.shadow.camera.right = 3.4;
    keyLight.shadow.camera.top = 3.4;
    keyLight.shadow.camera.bottom = -3.4;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.bias = -0.0006;
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xffd9b5, 0.5);
    fillLight.position.set(-4.2, 2.6, 3.2);
    scene.add(fillLight);
    const rimLight = new THREE.DirectionalLight(0xbfd8ea, 0.55);
    rimLight.position.set(-2.2, 3.2, -4.6);
    scene.add(rimLight);
    const toneLight = new THREE.PointLight(0xffd27a, 0, 9, 2);
    toneLight.position.set(0, 1.5, 1.0);
    scene.add(toneLight);

    // ── 骰盘：绒面圆盘 + 烫金边环
    const TRAY_R = 2.42;
    const trayTex = makeTrayTexture();
    const trayMat = new THREE.MeshStandardMaterial({ map: trayTex, roughness: 0.82, metalness: 0.12 });
    const trayGeo = new THREE.CircleGeometry(TRAY_R, 72);
    const tray = new THREE.Mesh(trayGeo, trayMat);
    tray.rotation.x = -Math.PI / 2;
    tray.receiveShadow = true;
    scene.add(tray);
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xc79a54,
      roughness: 0.34,
      metalness: 0.7,
      emissive: 0x3a2410,
      emissiveIntensity: 0.35,
    });
    const rimGeo = new THREE.TorusGeometry(TRAY_R, 0.06, 14, 96);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.02;
    scene.add(rim);

    // ── 两枚 d10：共享几何与十张面材质（都是数字 0–9 各一面）
    const DIE_SCALE = 0.78;
    const geometry = buildD10Geometry(DIE_SCALE);
    const baseFaces = buildD10Faces(DIE_SCALE);
    /** 内切球半径 = 静止时骰心离盘面的高度（面贴盘面） */
    const floorY = Math.abs(baseFaces[0].normal.dot(baseFaces[0].corners[0]));
    const textures = buildDigitTextures();
    const maxAniso = renderer.capabilities.getMaxAnisotropy?.() ?? 4;
    for (const t of textures) t.anisotropy = Math.min(8, maxAniso);
    // material index = 面序号；面 i 刻的就是数字 i（见 DiceD10：上 5 面 0–4、下 5 面 5–9）
    const materials: THREE.MeshStandardMaterial[] = textures.map(
      (tex) =>
        new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.36,
          metalness: 0.07,
          emissive: new THREE.Color(0x000000),
          emissiveIntensity: 0,
        }),
    );

    const homes = [new THREE.Vector3(-1.0, floorY, 0.12), new THREE.Vector3(1.0, floorY, -0.06)];
    /** 落定展示方向：略偏向两骰之间（朝镜头），并抬高一点让顶面侧棱更立体 */
    const showDirs = [
      new THREE.Vector3(0.06, 0.7, 0.712).normalize(),
      new THREE.Vector3(-0.06, 0.7, 0.712).normalize(),
    ];
    const WORLD_UP = new THREE.Vector3(0, 1, 0);
    const targetQuats: [THREE.Quaternion[], THREE.Quaternion[]] = [
      Array.from({ length: 10 }, (_, d) => d10QuaternionForDigit(d, showDirs[0], WORLD_UP)),
      Array.from({ length: 10 }, (_, d) => d10QuaternionForDigit(d, showDirs[1], WORLD_UP)),
    ];

    interface DieRuntime {
      mesh: THREE.Mesh;
      vel: THREE.Vector3;
      angVel: THREE.Vector3;
      kickIn: number;
    }
    const dice: DieRuntime[] = homes.map((home) => {
      const mesh = new THREE.Mesh(geometry, materials);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.position.copy(home);
      mesh.quaternion.copy(targetQuats[0][0]);
      scene.add(mesh);
      return { mesh, vel: new THREE.Vector3(), angVel: new THREE.Vector3(), kickIn: 1 };
    });

    /* ── 物理（确定性动画里的「假」物理：只驱动观感，不决定点数） ── */
    const GRAV = 22;
    const REST = 0.46;
    const WALL_DAMP = 0.78;
    const RIM_LIMIT = 1.84; // 骰心离盘心的最远水平距离（再远就撞壁反弹）
    const SETTLE_DUR = 0.62;

    let reduced = false;
    let mql: MediaQueryList | null = null;
    try {
      if (typeof window.matchMedia === "function") {
        mql = window.matchMedia("(prefers-reduced-motion: reduce)");
        reduced = mql.matches;
      }
    } catch {
      /* ignore */
    }
    const onMotionChange = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      if (!reduced && mode === "rolling" && !raf) startLoop();
    };

    type Mode = "idle" | "rolling" | "settling" | "pulse";
    let mode: Mode = "idle";
    let raf = 0;
    let prevT = performance.now();
    let settleClock = 0;
    let pulseClock = 0;
    let settleKey = "";
    let pulseTone: DiceTone = "neutral";
    const settleFromQ: [THREE.Quaternion, THREE.Quaternion] = [new THREE.Quaternion(), new THREE.Quaternion()];
    const settleFromPos: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
    const targetQNow: [THREE.Quaternion, THREE.Quaternion] = [new THREE.Quaternion(), new THREE.Quaternion()];
    const tmpQ = new THREE.Quaternion();
    const tmpAxis = new THREE.Vector3();

    const keyOf = (n: number, rate?: number) =>
      `${Math.round(Number.isFinite(n) ? n : 0)}|${typeof rate === "number" && Number.isFinite(rate) ? rate : "x"}`;

    function startLoop() {
      if (raf || disposed) return;
      prevT = performance.now();
      raf = requestAnimationFrame(tick);
    }

    function tossAll() {
      mode = "rolling";
      settleKey = "";
      for (const m of materials) m.emissiveIntensity = 0;
      toneLight.intensity = 0;
      dice.forEach((d, i) => {
        const dir = i === 0 ? -1 : 1;
        d.mesh.position.set(
          dir * (0.35 + Math.random() * 0.25),
          floorY + 0.75 + Math.random() * 0.35,
          (i === 0 ? 0.18 : -0.12) + (Math.random() - 0.5) * 0.2,
        );
        d.vel.set(dir * (1.5 + Math.random() * 0.9), 4.6 + Math.random() * 1.2, (Math.random() - 0.5) * 2.2);
        d.angVel.set((Math.random() - 0.5) * 26, (Math.random() - 0.5) * 26, (Math.random() - 0.5) * 26);
        d.kickIn = 0.9 + Math.random() * 0.8;
        d.mesh.quaternion.setFromEuler(
          new THREE.Euler(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2),
        );
      });
      if (reduced) {
        // 减少动态：不翻滚，只把骰子静置在盘里；结果出来一步到位
        dice.forEach((d, i) => {
          d.mesh.position.copy(homes[i]);
          d.mesh.quaternion.copy(targetQuats[i][0]);
        });
      }
      startLoop();
    }

    function boost(d: DieRuntime) {
      if (d.mesh.position.y < floorY + 0.12) d.vel.y = 4.0 + Math.random() * 1.5;
      else d.vel.y += 1.2 + Math.random() * 0.8;
      d.vel.x += (Math.random() - 0.5) * 2.4;
      d.vel.z += (Math.random() - 0.5) * 1.6;
      d.angVel.x += (Math.random() - 0.5) * 16;
      d.angVel.y += (Math.random() - 0.5) * 16;
      d.angVel.z += (Math.random() - 0.5) * 16;
    }

    function stepPhysics(dt: number) {
      for (const d of dice) {
        const m = d.mesh;
        d.vel.y -= GRAV * dt;
        m.position.addScaledVector(d.vel, dt);
        // 落地：弹跳衰减 + 触地摩擦 + 角速度受冲量扰动
        if (m.position.y < floorY) {
          m.position.y = floorY;
          if (d.vel.y < 0) {
            const hit = -d.vel.y;
            d.vel.y = hit > 1.0 ? hit * REST : 0;
            d.vel.x *= 0.93;
            d.vel.z *= 0.93;
            d.angVel.multiplyScalar(0.82);
            d.angVel.x += (Math.random() - 0.5) * hit * 1.8;
            d.angVel.y += (Math.random() - 0.5) * hit * 1.8;
            d.angVel.z += (Math.random() - 0.5) * hit * 1.2;
          }
        }
        // 盘壁：反射水平速度并加一点旋转扰动
        const rad = Math.hypot(m.position.x, m.position.z);
        if (rad > RIM_LIMIT) {
          const nx = m.position.x / rad;
          const nz = m.position.z / rad;
          m.position.x = nx * RIM_LIMIT;
          m.position.z = nz * RIM_LIMIT;
          const vn = d.vel.x * nx + d.vel.z * nz;
          if (vn > 0) {
            d.vel.x -= (1 + WALL_DAMP) * vn * nx;
            d.vel.z -= (1 + WALL_DAMP) * vn * nz;
            d.angVel.x += nz * 6 * (0.5 + Math.random());
            d.angVel.z -= nx * 6 * (0.5 + Math.random());
            d.angVel.y += (Math.random() - 0.5) * 6;
          }
        }
        // 姿态：按世界系角速度积分（四元数左乘）
        const spin = d.angVel.length();
        if (spin > 1e-4) {
          tmpAxis.copy(d.angVel).divideScalar(spin);
          tmpQ.setFromAxisAngle(tmpAxis, spin * dt);
          m.quaternion.premultiply(tmpQ);
        }
        d.angVel.multiplyScalar(1 - 0.4 * dt);
      }
    }

    function applyToneAt(tSec: number) {
      const fx = TONE_FX[pulseTone];
      const env = Math.max(0, 1 - tSec / fx.dur);
      const wave = 0.74 + 0.26 * Math.sin(tSec * fx.freq * Math.PI * 2);
      const level = fx.base + fx.amp * env * env * wave;
      for (const m of materials) {
        m.emissive.setHex(fx.hex);
        m.emissiveIntensity = level;
      }
      toneLight.color.setHex(fx.hex);
      toneLight.intensity = fx.light * env * env * wave;
    }

    function beginSettle(key: string) {
      settleKey = key;
      const [tens, ones] = diceDigits(Math.round(targetRef.current));
      targetQNow[0].copy(targetQuats[0][tens]);
      targetQNow[1].copy(targetQuats[1][ones]);
      pulseTone = deriveDiceTone(Math.round(targetRef.current), rateRef.current);
      if (reduced) {
        // 减少动态：直接定格到结果（不经过翻转/插值/脉冲）
        for (let i = 0; i < 2; i++) {
          dice[i].mesh.quaternion.copy(targetQNow[i]);
          dice[i].mesh.position.copy(homes[i]);
        }
        applyToneAt(9999);
        mode = "idle";
        renderer.render(scene, camera);
        return;
      }
      for (let i = 0; i < 2; i++) {
        settleFromQ[i].copy(dice[i].mesh.quaternion);
        settleFromPos[i].copy(dice[i].mesh.position);
      }
      settleClock = 0;
      mode = "settling";
      startLoop();
    }

    function snapResult(key: string) {
      settleKey = key;
      const [tens, ones] = diceDigits(Math.round(targetRef.current));
      targetQNow[0].copy(targetQuats[0][tens]);
      targetQNow[1].copy(targetQuats[1][ones]);
      pulseTone = deriveDiceTone(Math.round(targetRef.current), rateRef.current);
      for (let i = 0; i < 2; i++) {
        dice[i].mesh.quaternion.copy(targetQNow[i]);
        dice[i].mesh.position.copy(homes[i]);
      }
      if (reduced) {
        applyToneAt(9999);
        mode = "idle";
        renderer.render(scene, camera);
        return;
      }
      mode = "pulse";
      pulseClock = 0;
      applyToneAt(0);
      startLoop();
    }

    function updateSettle(dt: number) {
      settleClock += dt;
      for (let i = 0; i < 2; i++) {
        const ti = Math.max(0, Math.min(1, (settleClock - i * 0.04) / SETTLE_DUR));
        const k = 1 - Math.pow(1 - ti, 3);
        const m = dice[i].mesh;
        m.quaternion.copy(settleFromQ[i]).slerp(targetQNow[i], k);
        m.position.lerpVectors(settleFromPos[i], homes[i], k);
        m.position.y += Math.sin(Math.PI * ti) * 0.16 * (1 - ti * 0.6);
      }
      if (settleClock >= SETTLE_DUR + 0.04) {
        for (let i = 0; i < 2; i++) {
          dice[i].mesh.quaternion.copy(targetQNow[i]);
          dice[i].mesh.position.copy(homes[i]);
        }
        mode = "pulse";
        pulseClock = 0;
        applyToneAt(0);
      }
    }

    function sync() {
      if (disposed) return;
      const wantRoll = !!rollingRef.current;
      if (wantRoll) {
        if (mode !== "rolling") tossAll();
        return;
      }
      const key = keyOf(targetRef.current, rateRef.current);
      if (mode === "rolling") {
        beginSettle(key);
        return;
      }
      if (mode === "idle") {
        if (settleKey !== key) snapResult(key);
        return;
      }
      // settling / pulse 途中结果变了 → 从当前姿态重新瞄准新结果
      if (settleKey !== key) beginSettle(key);
    }

    function tick(nowF: number) {
      raf = 0;
      if (disposed) return;
      const now = typeof nowF === "number" ? nowF : performance.now();
      const dt = Math.min(0.045, Math.max(0.0001, (now - prevT) / 1000));
      prevT = now;
      sync();
      if (mode === "rolling") {
        if (!reduced) {
          for (const d of dice) {
            d.kickIn -= dt;
            if (d.kickIn <= 0) {
              boost(d);
              d.kickIn = 0.7 + Math.random() * 0.7;
            }
          }
          stepPhysics(dt / 2);
          stepPhysics(dt / 2);
        }
      } else if (mode === "settling") {
        updateSettle(dt);
      } else if (mode === "pulse") {
        pulseClock += dt;
        applyToneAt(pulseClock);
        if (pulseClock >= TONE_FX[pulseTone].dur) {
          applyToneAt(TONE_FX[pulseTone].dur * 10);
          mode = "idle";
        }
      }
      renderer.render(scene, camera);
      if (!disposed && mode !== "idle" && !(mode === "rolling" && reduced)) raf = requestAnimationFrame(tick);
    }

    // ── 尺寸自适应
    const onResize = () => {
      if (disposed) return;
      const s = readSize();
      if (s.w === w && s.h === h) return;
      w = s.w;
      h = s.h;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (mode === "idle" || !raf) renderer.render(scene, camera);
    };
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => onResize());
      ro.observe(host);
    } else {
      window.addEventListener("resize", onResize);
    }

    const onLost = (ev: Event) => {
      ev.preventDefault();
      if (!disposed) setWebglFailed(true);
    };
    canvas.addEventListener("webglcontextlost", onLost);
    try {
      mql?.addEventListener?.("change", onMotionChange);
    } catch {
      /* 老 Safari 只有 addListener，忽略 */
    }

    syncRef.current = () => sync();
    sync();

    return () => {
      disposed = true;
      if (syncRef.current === sync) syncRef.current = null;
      cancelAnimationFrame(raf);
      raf = 0;
      if (ro) ro.disconnect();
      else window.removeEventListener("resize", onResize);
      try {
        mql?.removeEventListener?.("change", onMotionChange);
      } catch {
        /* ignore */
      }
      canvas.removeEventListener("webglcontextlost", onLost);
      scene.clear();
      geometry.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
      trayGeo.dispose();
      trayMat.dispose();
      trayTex.dispose();
      rimGeo.dispose();
      rimMat.dispose();
      renderer.dispose();
      if (canvas.parentNode === host) host.removeChild(canvas);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tone: DiceTone = rolling ? "neutral" : deriveDiceTone(d100, successRate);

  return (
    <div
      className="dp-dice"
      data-state={rolling ? "rolling" : "settled"}
      data-tone={tone}
      role="img"
      aria-label={diceAriaLabel(rolling, d100)}
    >
      <style dangerouslySetInnerHTML={{ __html: DICE_CSS }} />
      <span className="dp-halo" aria-hidden="true" />
      {webglFailed ? (
        <DiceFallback rolling={rolling} d100={d100} />
      ) : (
        <div className="dp-stage" ref={hostRef} aria-hidden="true" />
      )}
      <div className="dp-labels" aria-hidden="true">
        <span>十位</span>
        <span>个位</span>
      </div>
    </div>
  );
}

/**
 * WebGL 不可用时的 DOM 兜底：两枚风筝形 d10 平面骰（SVG 分面 + 朱砂数字），
 * 翻滚时数字快闪、落定后显示与 3D 版相同的结果（props.d100 决定），同样尊重 prefers-reduced-motion。
 */
function DiceFallback({ rolling, d100 }: { rolling: boolean; d100: number }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!rolling) return;
    const id = window.setInterval(() => setTick((v) => (v + 1) % 1000), 90);
    return () => window.clearInterval(id);
  }, [rolling]);

  const [tens, ones] = diceDigits(d100);
  const shown = rolling ? [(tick * 7 + 2) % 10, (tick * 3 + 5) % 10] : [tens, ones];

  return (
    <div className="dp-fallback" aria-hidden="true">
      {shown.map((digit, i) => (
        <div key={i} className={`dp-fdie dp-fdie-${i} ${rolling ? "is-rolling" : "is-settled"}`}>
          <svg className="dp-fdice-svg" viewBox="0 0 100 128" aria-hidden="true">
            <polygon points="50,3 94,72 50,125 6,72" fill="#F1E1C2" />
            <polygon points="50,3 94,72 50,86 6,72" fill="#FDF6E4" />
            <polygon points="50,86 94,72 50,125 6,72" fill="#E2CCA3" />
            <path d="M6 72 L94 72 M50 3 L50 86 L50 125" stroke="rgba(143,58,43,.32)" strokeWidth="1" fill="none" />
            <polygon
              points="50,3 94,72 50,125 6,72"
              fill="none"
              stroke="#8F3A2B"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>
          <span className="dp-fdigit">{digit}</span>
        </div>
      ))}
    </div>
  );
}
