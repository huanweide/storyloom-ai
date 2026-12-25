"use client";
/**
 * 布偶 · 3D 小人（v3.72.0）
 * 资源：Quaternius CC0 —— Universal Base Characters + Modular Fantasy Outfits (Ranger) + Universal Animation Library。
 * 合成在 storyloom-upgrade/asset-pipeline/build_dolls.py：一套 65 骨布偶，8 段动作，可整件穿脱。
 * v3.79 起女偶换成 pink-vtuber（CC0，511 骨 VRoid 骨架）：自带开衫/羽绒服/短裙/鞋袜与素体；
 * 脱衣时隐藏 Puffer/Cardigan/Skirt/Choker 与鞋，Body 肤色贴图换成重绘的 /dolls/doll-female-nude.png
 * （乳晕/乳头、外阴、肛门），动作在 JS 里按 VRoid 骨骼程序化驱动；男偶仍走 Quaternius 65 骨 GLB。
 * 全部资源在 /public/dolls，本地无外链。three 已在 Storyloom 依赖里，动态载入，不增包。
 */
import { useEffect, useRef, useState } from "react";
import type { AnimationAction, AnimationMixer, Object3D, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer } from "three";
import { PINK_LAYER_OPTIONS, pinkLayersFromAttire, type DollAttireLike, type HosieryStyle, type PinkShowcaseLayers } from "@/core/game/pink-layers";
import { femaleDollOrder, loadFemaleDoll, readFemaleDollPref, type FemaleDollVer } from "./doll-assets";
import { applyAnimeLook } from "./doll-anime-look";
import { createExpressionDriver, type DollMood } from "./doll-expressions";
export type { DollAttireLike, PinkShowcaseLayers } from "@/core/game/pink-layers";

export type DollAnim = "Idle_Loop" | "Walk_Loop" | "Idle_Talking_Loop" | "Dance_Loop" | "Sitting_Idle_Loop";

const ANIM_OPTIONS: Array<{ id: DollAnim; label: string; hint: string }> = [
  { id: "Idle_Loop", label: "摆动", hint: "原地待机，重心轻轻摆动" },
  { id: "Idle_Talking_Loop", label: "说话", hint: "一边比划一边说话" },
  { id: "Walk_Loop", label: "走走", hint: "原地迈步走" },
  { id: "Dance_Loop", label: "起舞", hint: "跳一段舞" },
  { id: "Sitting_Idle_Loop", label: "坐下", hint: "坐下歇着" },
];
type WearState = "full" | "unstrapped" | "undressed";
const WEAR_OPTIONS: Array<{ id: WearState; label: string; hint: string }> = [
  { id: "full", label: "穿好", hint: "整套穿好" },
  { id: "unstrapped", label: "卸护具", hint: "卸下兜帽、护肩、护臂、腰带与护膝" },
  { id: "undressed", label: "裸体", hint: "去掉全部衣装，全裸素体" },
];
const ALL_OUTFIT = ["outfit.hood", "outfit.pauldrons", "outfit.bracers", "outfit.belt", "outfit.kneepads", "outfit.boots", "outfit.torso", "outfit.legs", "outfit.arms"];
const ACCESSORY = new Set(["outfit.hood", "outfit.pauldrons", "outfit.bracers", "outfit.belt", "outfit.kneepads"]);

function animForPose(pose?: string): DollAnim {
  return pose === "sit" ? "Sitting_Idle_Loop" : "Idle_Loop";
}

function findNode(root: Object3D, name: string): Object3D | undefined {
  // GLTFLoader 会把节点名里的 . 和空格 sanitize 掉（doll.body → dollbody），这里统一去掉分隔符比对
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const target = norm(name);
  let found: Object3D | undefined;
  root.traverse((o) => {
    if (found) return;
    if (o.name === name || norm(o.name) === target) found = o;
  });
  return found;
}

export function Doll3D({
  gender,
  pose,
  side = "front",
  attire,
  showcase = true,
  stage = "ward",
  restraints = [],
  insertables = [],
  wounds = [],
  fearLevel = 0,
  arousal = 0,
  hideControls = false,
  reactionPulse = "none",
  pulseKey = 0,
  contactMove = "none",
  contactKey = 0,
  penetrateMove = "none",
  penetrateKey = 0,
}: {
  gender: "female" | "male";
  pose?: string;
  side?: "front" | "back";
  attire?: DollAttireLike | null;
  showcase?: boolean;
  /** ward=梳妆阁暖瓷展台（默认）；dungeon=暗牢冷石火光地牢 */
  stage?: "ward" | "dungeon";
  /** 实时束缚列表：rope/bound/wrist/ankle/blindfold/collar/leash/suspension/spreader/gag */
  restraints?: string[];
  /** 实时体内物列表：rear 玉塞/肛塞/拉珠等（depth=1..5 表示拉珠塞入节数） */
  insertables?: Array<{ where: string; name: string; depth?: number }>;
  /** 伤残/断肢列表（同 LimbFigure 语义） */
  wounds?: Array<{ part: string; kind: string }>;
  /** 恐惧值 0–100：≥55 轻颤、≥75 急促发抖低头 */
  fearLevel?: number;
  /** 性欲 / 高潮值 0–100：男偶驱动生殖器软硬与尺寸平滑变化 */
  arousal?: number;
  /** 暗牢模式下隐藏日常「起舞/走走」控制条，保留纯净画面 */
  hideControls?: boolean;
  /** v3.89：瞬时反应动画信号（climax 高潮弓背微颤 / hit 受击回弹 / shiver 惊颤） */
  reactionPulse?: "none" | "climax" | "hit" | "shiver";
  pulseKey?: number;
  /** v3.103：女施主手 / 足的虚空接触动画（foot=足交丝足虚踏 / hand=手交·撸动套弄；仅男偶裸体时可见） */
  contactMove?: "none" | "foot" | "hand";
  contactKey?: number;
  /** v3.103.3：被插入的独立肉棒模块（仅女偶裸体时可见；vagina=前穴 / anus=后穴） */
  penetrateMove?: "none" | "vagina" | "anus";
  penetrateKey?: number;
}) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [anim, setAnim] = useState<DollAnim>(() => animForPose(pose));
  // v3.75.0：布偶只是素体人台，不穿任何衣装；衣装由妆阁的衣装槽位单独展示。
  const [wear, setWear] = useState<WearState>("undressed");
  const [nudeReady, setNudeReady] = useState(false);
  // 知识库占位腿袜快捷预览覆盖（null = 跟随 attire.worn.hosiery 自动识别）
  const [hosieryOverride, setHosieryOverride] = useState<HosieryStyle | null>(null);
  const layers = pinkLayersFromAttire(attire);
  const effectiveHosiery: HosieryStyle = hosieryOverride ?? layers.hosieryStyle;
  const layersKey = `${+layers.puffer}${+layers.cardigan}${+layers.skirt}${+layers.shoes}${+layers.hosiery}${effectiveHosiery}${+layers.accessory}`;
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const effectiveHosieryRef = useRef<HosieryStyle>(effectiveHosiery);
  effectiveHosieryRef.current = effectiveHosiery;
  const poseRef = useRef<string>(pose || "stand");
  poseRef.current = pose || "stand";
  const restraintsRef = useRef<string[]>(restraints);
  restraintsRef.current = restraints;
  const insertablesRef = useRef<Array<{ where: string; name: string; depth?: number }>>(insertables);
  insertablesRef.current = insertables;
  const woundsRef = useRef<Array<{ part: string; kind: string }>>(wounds);
  woundsRef.current = wounds;
  const fearRef = useRef<number>(fearLevel);
  fearRef.current = fearLevel;
  const arousalRef = useRef<number>(arousal);
  arousalRef.current = arousal;
  const pulseRef = useRef<{ kind: "none" | "climax" | "hit" | "shiver"; startAt: number; key: number }>({ kind: "none", startAt: -999, key: -1 });
  useEffect(() => {
    if (reactionPulse && reactionPulse !== "none" && pulseKey !== pulseRef.current.key) {
      pulseRef.current = { kind: reactionPulse, startAt: -1, key: pulseKey };
    }
  }, [reactionPulse, pulseKey]);
  const contactRef = useRef<{ kind: "none" | "foot" | "hand"; key: number }>({ kind: "none", key: -1 });
  useEffect(() => {
    contactRef.current = { kind: contactMove && contactMove !== "none" ? contactMove : "none", key: contactKey };
  }, [contactMove, contactKey]);
  const penetrateRef = useRef<{ kind: "none" | "vagina" | "anus"; key: number }>({ kind: "none", key: -1 });
  useEffect(() => {
    penetrateRef.current = { kind: penetrateMove && penetrateMove !== "none" ? penetrateMove : "none", key: penetrateKey };
  }, [penetrateMove, penetrateKey]);
  const stageRef = useRef<"ward" | "dungeon">(stage);
  stageRef.current = stage;

  const apiRef = useRef<{
    play: (name: DollAnim) => void;
    applyWear: (next: WearState) => void;
    applyPinkLayers: (next: PinkShowcaseLayers) => void;
    setYaw: (yaw: number) => void;
    zoomFoot: () => void;
    resetView: () => void;
  } | null>(null);
  const animRef = useRef<DollAnim>(anim);
  const wearRef = useRef<WearState>(wear);
  const sideRef = useRef<"front" | "back">(side);
  animRef.current = anim;
  wearRef.current = wear;
  sideRef.current = side;

  useEffect(() => {
    setAnim(animForPose(pose));
  }, [pose]);

  useEffect(() => {
    let disposed = false;
    let cleanup: () => void = () => {};
    setLoading(true);
    setFailed(false);
    setWear("undressed");
    setNudeReady(false);
    wearRef.current = "undressed";

    (async () => {
      const mount = mountRef.current;
      if (!mount) return;
      try {
        const [THREE, { GLTFLoader }] = await Promise.all([
          import("three"),
          import("three/examples/jsm/loaders/GLTFLoader.js"),
        ]);
        if (disposed) return;

        const renderer: WebGLRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.AgXToneMapping;
        renderer.toneMappingExposure = 1.32;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        const dom = renderer.domElement;
        dom.className = "at-d3-canvas";
        dom.setAttribute("aria-label", "3D 布偶，可拖动转身");
        dom.style.display = "block";
        mount.appendChild(dom);

        const scene: Scene = new THREE.Scene();
        const isPink = gender === "female";
        const camera: PerspectiveCamera = new THREE.PerspectiveCamera(26, 1, 0.1, 20);
        if (isPink) {
          camera.position.set(0, 0.84, 4.78);
          camera.lookAt(0, 0.80, 0);
        } else {
          camera.position.set(0, 1.0, 4.65);
          camera.lookAt(0, 0.93, 0);
        }
        // v3.99：裸模/布偶全界面滚轮缩放（双击复位）；沿相机视轴围绕当前注视点推拉
        const camBasePos = camera.position.clone();
        const camBaseTarget = isPink ? new THREE.Vector3(0, 0.80, 0) : new THREE.Vector3(0, 0.93, 0);
        let camZoom = 1;
        // v23: 可移动的注视点 —— 滚轮以光标所指的 3D 点为中心等比放大（足部/胸部/头部任意一处），不再只绕模型中心
        const camDir = camBasePos.clone().sub(camBaseTarget);
        const camTarget = camBaseTarget.clone();
        const applyCamZoom = () => {
          camera.position.copy(camTarget).addScaledVector(camDir, 1 / camZoom);
          camera.lookAt(camTarget);
          camera.updateProjectionMatrix();
          mount.dataset.dollZoom = camZoom.toFixed(2);
        };

        const isDungeon = stageRef.current === "dungeon";
        let dungeonTorch: { intensity: number } | null = null;
        if (isDungeon) {
          scene.add(new THREE.HemisphereLight(0x8896a8, 0x2a1f18, 0.95));
          const torchLight = new THREE.PointLight(0xff8c42, 4.2, 7.5, 1.4);
          torchLight.position.set(-1.35, 2.15, 2.35);
          torchLight.castShadow = true;
          torchLight.shadow.mapSize.set(1024, 1024);
          scene.add(torchLight);
          dungeonTorch = torchLight;
          const coldRim = new THREE.DirectionalLight(0x6d8aa8, 1.25);
          coldRim.position.set(1.6, 2.2, -2.5);
          scene.add(coldRim);
          const underFill = new THREE.DirectionalLight(0x8c5a3c, 0.65);
          underFill.position.set(0.3, 0.4, 2.4);
          scene.add(underFill);
        } else {
          scene.add(new THREE.HemisphereLight(0xfff4e2, 0x6b5848, 1.75));
          const keyLight = new THREE.DirectionalLight(0xffe8cc, 2.55);
          keyLight.position.set(-2.2, 3.4, 3.2);
          keyLight.castShadow = true;
          keyLight.shadow.mapSize.set(1024, 1024);
          keyLight.shadow.camera.near = 0.5;
          keyLight.shadow.camera.far = 10;
          keyLight.shadow.camera.left = -1.3;
          keyLight.shadow.camera.right = 1.3;
          keyLight.shadow.camera.top = 2.2;
          keyLight.shadow.camera.bottom = -0.2;
          keyLight.shadow.bias = -0.0006;
          scene.add(keyLight);
          const fillLight = new THREE.DirectionalLight(0xd8e4ff, 0.95);
          fillLight.position.set(2.5, 2, 2);
          scene.add(fillLight);
          const rimLight = new THREE.DirectionalLight(0xffd7ad, 1.3);
          rimLight.position.set(0.6, 2.6, -2.6);
          scene.add(rimLight);
        }

        // 暗牢石阶冷地台 + 顶部铁梁（只在 stage="dungeon" 显示）
        const dungeonStage = new THREE.Group();
        dungeonStage.name = "dungeon.stage";
        dungeonStage.visible = isDungeon;
        if (isDungeon) {
          const stoneBase = new THREE.Mesh(
            new THREE.CylinderGeometry(0.95, 1.05, 0.08, 32),
            new THREE.MeshStandardMaterial({ color: 0x2a2926, roughness: 0.92, metalness: 0.08 }),
          );
          stoneBase.position.y = -0.04;
          stoneBase.receiveShadow = true;
          dungeonStage.add(stoneBase);
          const ironBeam = new THREE.Mesh(
            new THREE.BoxGeometry(1.75, 0.07, 0.07),
            new THREE.MeshStandardMaterial({ color: 0x3b3532, roughness: 0.55, metalness: 0.72 }),
          );
          ironBeam.position.set(0, 2.02, -0.02);
          dungeonStage.add(ironBeam);
          for (const bx of [-0.82, 0.82]) {
            const chainRing = new THREE.Mesh(
              new THREE.TorusGeometry(0.055, 0.012, 8, 16),
              new THREE.MeshStandardMaterial({ color: 0x4f4842, roughness: 0.48, metalness: 0.82 }),
            );
            chainRing.position.set(bx, 1.96, -0.02);
            dungeonStage.add(chainRing);
          }
        }
        scene.add(dungeonStage);

        const shadow = new THREE.Mesh(
          new THREE.CircleGeometry(0.52, 48),
          new THREE.ShadowMaterial({ opacity: 0.16 }),
        );
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = 0.002;
        shadow.receiveShadow = true;
        scene.add(shadow);

        const loader = new GLTFLoader();
        const textureLoader = new THREE.TextureLoader();
        let femVer: FemaleDollVer = "v1";
        let animeLook: { dispose: () => void } | null = null;
        let gltf: import("three/examples/jsm/loaders/GLTFLoader.js").GLTF;
        let nudeLoad: import("three").Texture | null;
        let stkBodyTex: import("three").Texture | null = null;
        let stkFeetTex: import("three").Texture | null = null;
        let sckBodyTex: import("three").Texture | null = null;
        let sckFeetTex: import("three").Texture | null = null;
        const prepTex = (tex: import("three").Texture | null) => {
          if (!tex) return null;
          tex.flipY = false;
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.needsUpdate = true;
          return tex;
        };
        if (isPink) {
          const loaded = await loadFemaleDoll(loader, textureLoader, femaleDollOrder(readFemaleDollPref()));
          gltf = loaded.gltf;
          nudeLoad = loaded.nudeTex;
          femVer = loaded.ver;
          if (femVer === "v3") {
            [stkBodyTex, stkFeetTex, sckBodyTex, sckFeetTex] = await Promise.all([
              textureLoader.loadAsync("/dolls/doll-female-stockings-v3.png").then(prepTex).catch(() => null),
              textureLoader.loadAsync("/dolls/doll-female-feet-stockings-v3.png").then(prepTex).catch(() => null),
              textureLoader.loadAsync("/dolls/doll-female-socks-v3.png").then(prepTex).catch(() => null),
              textureLoader.loadAsync("/dolls/doll-female-feet-socks-v3.png").then(prepTex).catch(() => null),
            ]);
          }
        } else {
          [gltf, nudeLoad] = await Promise.all([
            loader.loadAsync(`/dolls/doll-${gender}.glb`),
            textureLoader.loadAsync(`/dolls/doll-${gender}-nude.png`).catch(() => null),
          ]);
        }
        if (disposed) return;
        const nudeTex = prepTex(nudeLoad);

        const root = gltf.scene;
        if (isPink && femVer === "v3") {
          animeLook = applyAnimeLook(root, THREE, { bodyToon: true });
        }
        const exprDriver = isPink ? createExpressionDriver(root) : null;
        // v3.90：初始化时缓存皮肤/身体材质，避免在 tick() 里每帧 traverse
        const skinMaterials: Array<{ emissive?: { setRGB: (r: number, g: number, b: number) => void }; roughness?: number }> = [];
        root.traverse((o) => {
          const mesh = o as Object3D & { isMesh?: boolean; castShadow: boolean; receiveShadow: boolean; frustumCulled: boolean; material?: unknown };
          if (mesh.isMesh) {
            mesh.castShadow = true;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              const mm = m as { type?: string; name?: string; emissive?: { setRGB: (r: number, g: number, b: number) => void }; roughness?: number } | undefined;
              if (!mm || (mm.type !== "MeshStandardMaterial" && mm.type !== "MeshToonMaterial")) continue;
              const n = String((o as any).name || mm.name || "").toLowerCase();
              if (n.includes("skin") || n.includes("body") || n.includes("face")) skinMaterials.push(mm);
            }
            mesh.receiveShadow = true;
            mesh.frustumCulled = false;
          }
        });
        scene.add(root);
        // v3.79 展位：粉偶专属的瓷台 + 玫瑰金描边 + 背光光环 + 浮星；配饰用 Three 原生几何体挂骨，跟呼吸/动作一起动。
        let jewelry: Object3D | null = null;
        let sparkle: Object3D | null = null;
        const jewelryFns: Array<() => void> = [];
        const boothPulse: Object3D[] = [];
        if (isPink && showcase && !isDungeon) {
          const booth = new THREE.Group();
          booth.name = "pink.booth";
          const porcelain = new THREE.MeshStandardMaterial({ color: 0xf6ece2, roughness: 0.42, metalness: 0.08 });
          const roseGold = new THREE.MeshStandardMaterial({ color: 0xdfa568, roughness: 0.28, metalness: 0.8, emissive: 0x3b1f0b, emissiveIntensity: 0.4 });
          const stepMat = new THREE.MeshStandardMaterial({ color: 0xead8c8, roughness: 0.62, metalness: 0.05 });
          const baseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 0.07, 56), porcelain);
          baseMesh.position.y = -0.035;
          baseMesh.receiveShadow = true;
          baseMesh.castShadow = true;
          booth.add(baseMesh);
          const stepMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.58, 0.032, 56), stepMat);
          stepMesh.position.y = -0.086;
          stepMesh.receiveShadow = true;
          booth.add(stepMesh);
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.462, 0.011, 10, 72), roseGold);
          ring.rotation.x = Math.PI / 2;
          ring.position.y = 0.004;
          booth.add(ring);
          const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.548, 0.008, 10, 72), roseGold);
          ring2.rotation.x = Math.PI / 2;
          ring2.position.y = -0.068;
          booth.add(ring2);
          const disc = new THREE.Mesh(
            new THREE.CircleGeometry(0.45, 56),
            new THREE.MeshStandardMaterial({ color: 0xfff6f0, roughness: 0.32, metalness: 0.06, emissive: 0xffe4ec, emissiveIntensity: 0.22 }),
          );
          disc.rotation.x = -Math.PI / 2;
          disc.position.y = 0.001;
          disc.receiveShadow = true;
          booth.add(disc);
          const cv = document.createElement("canvas");
          cv.width = 256;
          cv.height = 256;
          const ctx = cv.getContext("2d");
          if (ctx) {
            const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 128);
            grad.addColorStop(0, "rgba(255,226,236,0.85)");
            grad.addColorStop(0.45, "rgba(255,226,208,0.35)");
            grad.addColorStop(1, "rgba(255,240,230,0)");
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, 256, 256);
          }
          const glowTex = new THREE.CanvasTexture(cv);
          const glow = new THREE.Mesh(
            new THREE.PlaneGeometry(2.2, 2.4),
            new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.34, depthWrite: false }),
          );
          glow.position.set(0, 0.95, -0.72);
          booth.add(glow);
          const halo = new THREE.Mesh(
            new THREE.RingGeometry(0.9, 0.922, 96),
            new THREE.MeshBasicMaterial({ color: 0xf0c88f, transparent: true, opacity: 0.75 }),
          );
          halo.position.set(0, 0.98, -0.6);
          booth.add(halo);
          const halo2 = new THREE.Mesh(
            new THREE.RingGeometry(1.0, 1.012, 96),
            new THREE.MeshBasicMaterial({ color: 0xffc6d8, transparent: true, opacity: 0.6 }),
          );
          halo2.position.set(0, 0.98, -0.62);
          booth.add(halo2);
          boothPulse.push(halo, halo2);
          const sparkGeo = new THREE.BufferGeometry();
          const sparkPos = new Float32Array(42 * 3);
          for (let i = 0; i < 42; i++) {
            const a = i * 2.399;
            const r = 0.58 + 0.52 * (((i * 37) % 23) / 23);
            sparkPos[i * 3] = Math.cos(a) * r;
            sparkPos[i * 3 + 1] = 0.2 + 1.75 * (((i * 53) % 31) / 31);
            sparkPos[i * 3 + 2] = -0.35 + Math.sin(a) * 0.35;
          }
          sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3));
          sparkle = new THREE.Points(
            sparkGeo,
            new THREE.PointsMaterial({ color: 0xffe2b8, size: 0.022, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }),
          );
          booth.add(sparkle);
          scene.add(booth);

          jewelry = new THREE.Group();
          jewelry.name = "pink.jewelry";
          root.add(jewelry);
          const pearlMat = new THREE.MeshStandardMaterial({ color: 0xfff4e6, roughness: 0.18, metalness: 0.2, emissive: 0x5a3d33, emissiveIntensity: 0.25 });
          const gemMat = new THREE.MeshStandardMaterial({ color: 0xff8fb3, roughness: 0.16, metalness: 0.25, emissive: 0x8a2c54, emissiveIntensity: 0.7 });
          const gold = roseGold;
          const neckNode = findNode(root, "J_Bip_C_Neck");
          const headNode = findNode(root, "J_Bip_C_Head");
          const handL = findNode(root, "J_Bip_L_Hand");
          const handR = findNode(root, "J_Bip_R_Hand");
          const hipsNode = findNode(root, "J_Bip_C_Hips");
          const localPos = new THREE.Vector3();
          const placeOn = (obj: Object3D, bone: Object3D | undefined, dx: number, dy: number, dz: number) => {
            if (!bone) return;
            jewelryFns.push(() => {
              bone.getWorldPosition(localPos);
              root.worldToLocal(localPos);
              localPos.x += dx;
              localPos.y += dy;
              localPos.z += dz;
              obj.position.copy(localPos);
            });
          };
          // 项链：细链 + 粉宝石吊坠 + 小珍珠滴
          const neckG = new THREE.Group();
          const chain = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.0032, 8, 48), gold);
          chain.rotation.x = Math.PI / 2;
          chain.scale.set(1.08, 1, 0.86);
          neckG.add(chain);
          const pendant = new THREE.Mesh(new THREE.OctahedronGeometry(0.016, 0), gemMat);
          pendant.position.set(0, -0.058, 0.072);
          pendant.scale.set(1, 1.35, 0.55);
          neckG.add(pendant);
          const pendantFrame = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.0025, 8, 24), gold);
          pendantFrame.position.copy(pendant.position);
          neckG.add(pendantFrame);
          const drop = new THREE.Mesh(new THREE.SphereGeometry(0.006, 10, 10), pearlMat);
          drop.position.set(0, -0.078, 0.072);
          neckG.add(drop);
          jewelry.add(neckG);
          placeOn(neckG, neckNode, 0, -0.02, 0);
          // 发饰：侧面珠花
          const starG = new THREE.Group();
          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2;
            const petal = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 10), pearlMat);
            petal.position.set(Math.cos(a) * 0.015, Math.sin(a) * 0.015, 0);
            starG.add(petal);
          }
          const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.011, 0), gemMat);
          starG.add(core);
          jewelry.add(starG);
          placeOn(starG, headNode, 0.082, 0.07, 0.055);
          // 耳坠：一对珍珠 + 粉坠
          for (const sideX of [-0.082, 0.082]) {
            const earG = new THREE.Group();
            const stud = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 10), pearlMat);
            earG.add(stud);
            const gemDrop = new THREE.Mesh(new THREE.OctahedronGeometry(0.011, 0), gemMat);
            gemDrop.position.set(0, -0.027, 0);
            gemDrop.scale.set(1, 1.5, 0.8);
            earG.add(gemDrop);
            jewelry.add(earG);
            placeOn(earG, headNode, sideX, 0.01, 0.01);
          }
          // 腕链：左右各一环 + 正面小星
          for (const [bone, dx] of [[handL, 0.018], [handR, -0.018]] as Array<[Object3D | undefined, number]>) {
            const wristG = new THREE.Group();
            const band = new THREE.Mesh(new THREE.TorusGeometry(0.029, 0.004, 8, 32), gold);
            band.rotation.x = Math.PI / 2;
            wristG.add(band);
            const charm = new THREE.Mesh(new THREE.OctahedronGeometry(0.008, 0), gemMat);
            charm.position.set(dx, 0, 0.026);
            wristG.add(charm);
            jewelry.add(wristG);
            placeOn(wristG, bone, 0, 0.036, 0);
          }
          // 腰链：椭圆细环 + 粉坠
          const waistG = new THREE.Group();
          const waistBand = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.0045, 8, 64), gold);
          waistBand.rotation.x = Math.PI / 2;
          waistBand.scale.set(1.04, 1, 0.78);
          waistG.add(waistBand);
          const waistGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.014, 0), gemMat);
          waistGem.position.set(0, -0.02, 0.115);
          waistGem.scale.set(1, 1.4, 0.6);
          waistG.add(waistGem);
          jewelry.add(waistG);
          placeOn(waistG, hipsNode, 0, 0.09, 0);
        }

        // 坐下时在身下垫一张素木圆凳（只作场景支撑，坐下才出现）；位置跟着骨盆世界坐标走，正背面都居中
        const woodMat = new THREE.MeshStandardMaterial({ color: 0x9a6b46, roughness: 0.78, metalness: 0.02 });
        const stool = new THREE.Group();
        stool.name = "doll.stool";
        stool.visible = false;
        const seatGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.05, 32);
        const seat = new THREE.Mesh(seatGeo, woodMat);
        seat.position.y = -0.025;
        seat.castShadow = true;
        seat.receiveShadow = true;
        stool.add(seat);
        const legGeo = new THREE.CylinderGeometry(0.018, 0.024, 1, 10);
        const stoolLegs: Array<{ position: { y: number }; scale: { y: number } }> = [];
        for (const [lx, lz] of [[0.13, 0.1], [-0.13, 0.1], [0.13, -0.1], [-0.13, -0.1]]) {
          const leg = new THREE.Mesh(legGeo, woodMat);
          leg.position.x = lx;
          leg.position.z = lz;
          leg.castShadow = true;
          leg.receiveShadow = true;
          stool.add(leg);
          stoolLegs.push(leg);
        }
        scene.add(stool);
        // v3.79 粉色女偶：511 骨 VRoid 骨架，GLB 不带片段，按 clip 程序化摆姿态
        const femBoneNames = [
          "J_Bip_C_Hips", "J_Bip_C_Spine", "J_Bip_C_Chest", "J_Bip_C_UpperChest", "J_Bip_C_Neck", "J_Bip_C_Head",
          "J_Bip_L_Shoulder", "J_Bip_R_Shoulder", "J_Bip_L_UpperArm", "J_Bip_R_UpperArm", "J_Bip_L_LowerArm", "J_Bip_R_LowerArm", "J_Bip_L_Hand", "J_Bip_R_Hand",
          "J_Bip_L_UpperLeg", "J_Bip_R_UpperLeg", "J_Bip_L_LowerLeg", "J_Bip_R_LowerLeg", "J_Bip_L_Foot", "J_Bip_R_Foot",
        ];
        type FemBone = { node: Object3D; rest: Quaternion; parentInv: Quaternion; restPos: Vector3 };
        const femBones = new Map<string, FemBone>();
if (isPink) {
root.updateMatrixWorld(true);
for (const name of femBoneNames) {
const node = findNode(root, name);
            if (!node || !node.parent) continue;
            const pq = new THREE.Quaternion();
            node.parent.getWorldQuaternion(pq);
femBones.set(name, { node, rest: node.quaternion.clone(), parentInv: pq.invert(), restPos: node.position.clone() });
}
}
// v3.97：男偶也缓存程序化骨骼（与粉偶同一套世界轴姿态算法）；站立时叠在自带 Idle 上，特殊姿势才从静息态驱动
const maleBoneNames = [
 "pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head",
 "clavicle_l", "clavicle_r", "upperarm_l", "upperarm_r", "lowerarm_l", "lowerarm_r", "hand_l", "hand_r",
 "thigh_l", "thigh_r", "calf_l", "calf_r", "foot_l", "foot_r",
];
type MaleBone = { node: Object3D; rest: Quaternion; parentInv: Quaternion; restPos: Vector3 };
const maleBones = new Map<string, MaleBone>();
if (!isPink) {
 root.updateMatrixWorld(true);
 for (const name of maleBoneNames) {
 const node = findNode(root, name);
 if (!node || !node.parent) continue;
 const pq = new THREE.Quaternion();
 node.parent.getWorldQuaternion(pq);
 maleBones.set(name, { node, rest: node.quaternion.clone(), parentInv: pq.invert(), restPos: node.position.clone() });
 }
}
const X_AXIS = new THREE.Vector3(1, 0, 0);
        const Y_AXIS = new THREE.Vector3(0, 1, 0);
        const Z_AXIS = new THREE.Vector3(0, 0, 1);
        const DEG = Math.PI / 180;
        const poseRot = (name: string, axis: Vector3, deg: number) => {
          const fb = femBones.get(name);
          if (!fb || !deg) return;
          const localAxis = axis.clone().applyQuaternion(fb.parentInv).normalize();
          const dq = new THREE.Quaternion().setFromAxisAngle(localAxis, deg * DEG);
          fb.node.quaternion.premultiply(dq);
        };
        const poseMove = (name: string, axis: Vector3, dist: number) => {
          const fb = femBones.get(name);
          if (!fb) return;
          fb.node.position.addScaledVector(axis.clone().applyQuaternion(fb.parentInv).normalize(), dist);
        };
        const resetFemPose = () => {
          for (const fb of femBones.values()) { fb.node.quaternion.copy(fb.rest); fb.node.position.copy(fb.restPos); }
        };
        const applyFemalePose = (t: number, clip: string) => {
          if (!femBones.size) return;
          resetFemPose();
          const curPose = poseRef.current || "stand";
          const restSet = new Set(restraintsRef.current || []);
          const fear = Math.max(0, Math.min(100, Number(fearRef.current) || 0));
          const trembleAmp = fear >= 75 ? 1 : fear >= 55 ? 0.45 : 0;
          const tremble = trembleAmp ? Math.sin(t * 28.0) * 1.4 * trembleAmp : 0;
          // v3.90：呼吸节奏随高潮脉冲 / 惊颤 / 束缚（口球/分腿器）/ 恐惧动态变快
          const breatheRate = pulseRef.current.kind === "climax"
            ? 5.6
            : (fear >= 65 || restSet.has("gag") || restSet.has("spreader"))
              ? 3.8
              : 2.0;
          const breathe = Math.sin(t * breatheRate);
          const sway = Math.sin(t * 0.8);
          const slow = Math.sin(t * 0.5);
          // 默认：T-pose 双臂绕 Z 降到身侧、肘略弯；呼吸/重心轻微摆动
          const isV3 = femVer === "v3";
          let armL = isV3 ? 76 : 72, armR = isV3 ? 76 : 72, elbowL = isV3 ? 18 : 12, elbowR = isV3 ? 18 : 12;
          let armSwingL = isV3 ? -5 : 0, armSwingR = isV3 ? -5 : 0, armRaiseR = 0;
          let legSwingL = 0, legSwingR = 0, kneeL = 5, kneeR = 5;
          let legSpreadL = isV3 ? 1.4 : 2.5, legSpreadR = isV3 ? -1.4 : -2.5;
          let hipDrop = 0, bounce = 0;
          let rootTiltX = 0, rootLiftY = 0;
          let spineLeanX = 0, chestLeanX = 0;
          let hipSway = 1.2 * sway;
          let headYaw = 3.5 * slow, headNod = 1.5 * Math.sin(t * 0.7), headTilt = -1.5 * sway;

          // ── 9 种真实程序化骨骼姿态（优先于日常待机）──
          if (restSet.has("suspension")) {
            // 悬吊：双臂高举拉向顶部横梁、脚尖绷直微离地
            armL = -108; armR = -108; elbowL = 14; elbowR = 14;
            armSwingL = -10; armSwingR = -10;
            rootLiftY = 0.14 + 0.01 * Math.sin(t * 1.4);
            legSwingL = 4; legSwingR = 6; kneeL = 12; kneeR = 14;
            headNod = 22 + tremble; spineLeanX = -4;
            hipSway = 2.0 * Math.sin(t * 1.1);
          } else if (curPose === "kneel") {
            hipDrop = -0.34;
            legSwingL = -6; legSwingR = -6;
            kneeL = 112; kneeR = 112;
            spineLeanX = 8; headNod = 14 + tremble;
            armL = 76; armR = 76; elbowL = 28; elbowR = 28;
          } else if (curPose === "prostrate") {
            hipDrop = -0.46;
            spineLeanX = 48; chestLeanX = 32;
            legSwingL = -10; legSwingR = -10;
            kneeL = 116; kneeR = 116;
            armL = 26; armR = 26; armSwingL = -68; armSwingR = -68; elbowL = 20; elbowR = 20;
            headNod = -18 + tremble;
          } else if (curPose === "bend") {
            hipDrop = -0.06;
            spineLeanX = 52; chestLeanX = 24;
            legSpreadL = 12; legSpreadR = -12;
            legSwingL = -14; legSwingR = -14; kneeL = 10; kneeR = 10;
            armL = 54; armR = 54; armSwingL = -36; armSwingR = -36; elbowL = 32; elbowR = 32;
            headNod = -20 + tremble;
          } else if (curPose === "lie") {
            rootTiltX = -86; rootLiftY = 0.14;
            legSpreadL = 8; legSpreadR = -8;
            armL = 42; armR = 42; elbowL = 18; elbowR = 18;
            headNod = -10 + tremble;
          } else if (curPose === "spread") {
            hipDrop = -0.06;
            legSpreadL = 30; legSpreadR = -30;
            kneeL = 16; kneeR = 16;
            armL = 62; armR = 62; elbowL = 26; elbowR = 26;
            headNod = 10 + tremble;
          } else if (curPose === "legsUp") {
            rootTiltX = -86; rootLiftY = 0.16;
            legSwingL = -92; legSwingR = -92;
            legSpreadL = 20; legSpreadR = -20;
            kneeL = 24; kneeR = 24;
            armL = 34; armR = 34; elbowL = 22; elbowR = 22;
            headNod = 12 + tremble;
          } else if (curPose === "armsBack") {
            armL = 78; armR = 78; armSwingL = 28; armSwingR = 28;
            elbowL = 88; elbowR = 88; chestLeanX = -8;
            legSpreadL = 6; legSpreadR = -6;
            headNod = 8 + tremble;
          } else if (curPose === "sit" || clip === "Sitting_Idle_Loop") {
            hipDrop = -0.42; legSwingL = -84; legSwingR = -84; kneeL = 84; kneeR = 84; bounce = 0;
            armL = 70; armR = 70; elbowL = 22; elbowR = 22;
          } else if (clip === "Idle_Talking_Loop") {
            armR = 46; elbowR = 78 + 12 * Math.sin(t * 2.6); armRaiseR = 18 * Math.sin(t * 1.7);
            headYaw = 8 * Math.sin(t * 1.3); headNod = 4 * Math.sin(t * 2.4) + 2;
          } else if (clip === "Walk_Loop" || clip === "Walk_Formal_Loop") {
            const formal = clip === "Walk_Formal_Loop" ? 0.55 : 1;
            const ph = t * 4.2;
            legSwingL = -24 * Math.sin(ph) * formal; legSwingR = 24 * Math.sin(ph) * formal;
            kneeL = 6 + 26 * Math.max(0, Math.sin(ph + 0.9)) * formal; kneeR = 6 + 26 * Math.max(0, -Math.sin(ph + 0.9)) * formal;
            armSwingL = 16 * Math.sin(ph) * formal; armSwingR = -16 * Math.sin(ph) * formal;
            elbowL = 16; elbowR = 16; bounce = Math.abs(Math.cos(ph)) * 0.012 * formal;
            hipSway = 2.2 * Math.sin(ph); headYaw = 2 * Math.sin(ph);
          } else if (clip === "Dance_Loop") {
            const ph = t * 2.4;
            hipSway = 5 * Math.sin(ph);
            armL = 52 + 22 * Math.sin(ph); armR = 52 - 22 * Math.sin(ph);
            armSwingL = -20 + 18 * Math.cos(ph); armSwingR = -20 - 18 * Math.cos(ph);
            elbowL = 34 + 18 * Math.sin(ph + 0.7); elbowR = 34 - 18 * Math.sin(ph + 0.7);
            bounce = Math.abs(Math.sin(ph)) * 0.025; kneeL = 10; kneeR = 10; headTilt = 4 * Math.sin(ph);
          } else if (clip === "Interact") {
            armR = 50; elbowR = 60 + 15 * Math.sin(t * 2.2); headNod = 3 * Math.sin(t * 1.6);
          } else if (clip === "Sword_Idle") {
            armR = 48; armSwingR = -26; elbowR = 52; armL = 68; elbowL = 22;
          }

          // 若绑了分腿器，强制把双腿撑开到足够宽
          if (restSet.has("spreader")) {
            legSpreadL = Math.max(legSpreadL, 28);
            legSpreadR = Math.min(legSpreadR, -28);
          }
          // 若绑了五花大绑 / 缚住手腕，且未悬吊，则双臂收拢或反剪
          if ((restSet.has("bound") || restSet.has("wrist")) && !restSet.has("suspension")) {
            armL = 78; armR = 78; armSwingL = 24; armSwingR = 24; elbowL = 76; elbowR = 76;
          }
          // 恐惧高时低头微颤
          if (fear >= 65) headNod += 6 + tremble * 0.8;

          // v3.89：瞬时反应动画外显（高潮弓背微颤 / 受击回弹 / 惊颤）
          const pr = pulseRef.current;
          if (pr.kind !== "none") {
            if (pr.startAt < 0) pr.startAt = t;
            const age = t - pr.startAt;
            if (pr.kind === "climax" && age < 2.8) {
              const env = Math.sin((age / 2.8) * Math.PI);
              spineLeanX -= 11 * env;
              chestLeanX -= 9 * env;
              headNod -= 12 * env;
              hipSway += Math.sin(age * 22.0) * 2.6 * env;
              armL -= 8 * env;
              armR -= 8 * env;
              kneeL += 6 * env;
              kneeR += 6 * env;
            } else if (pr.kind === "hit" && age < 0.6) {
              const env = Math.exp(-age * 5.2);
              spineLeanX += 14 * env;
              headNod += 10 * env;
              hipSway += Math.sin(age * 38) * 3.2 * env;
            } else if (pr.kind === "shiver" && age < 1.5) {
              const env = Math.max(0, 1 - age / 1.5);
              hipSway += Math.sin(age * 34) * 1.8 * env;
              headYaw += Math.sin(age * 29) * 2.4 * env;
              headNod += 8 * env;
            } else if (age >= 2.8) {
              pr.kind = "none";
            }
          }

          root.rotation.x = rootTiltX * DEG;
          root.position.y = rootLiftY;

          if (hipDrop) poseMove("J_Bip_C_Hips", Y_AXIS, hipDrop);
          if (bounce) poseMove("J_Bip_C_Hips", Y_AXIS, bounce);
          poseRot("J_Bip_C_Hips", Z_AXIS, -hipSway * 0.35 + tremble * 0.3);
          poseRot("J_Bip_C_Spine", Z_AXIS, hipSway * 0.8);
          poseRot("J_Bip_C_Spine", X_AXIS, spineLeanX + 0.8 * breathe);
          poseRot("J_Bip_C_Chest", X_AXIS, chestLeanX - 1.3 * breathe);
          poseRot("J_Bip_C_Chest", Z_AXIS, -hipSway * 0.5);
          poseRot("J_Bip_C_Neck", Z_AXIS, -headTilt * 0.35);
          poseRot("J_Bip_C_Head", X_AXIS, headNod);
          poseRot("J_Bip_C_Head", Y_AXIS, headYaw + tremble * 0.5);
          poseRot("J_Bip_C_Head", Z_AXIS, headTilt);
          poseRot("J_Bip_L_Shoulder", Z_AXIS, -4);
          poseRot("J_Bip_R_Shoulder", Z_AXIS, 4);
          poseRot("J_Bip_L_UpperArm", Z_AXIS, -armL - 1.2 * breathe);
          poseRot("J_Bip_R_UpperArm", Z_AXIS, armR + 1.2 * breathe);
          if (armSwingL) poseRot("J_Bip_L_UpperArm", X_AXIS, armSwingL);
          if (armSwingR) poseRot("J_Bip_R_UpperArm", X_AXIS, armSwingR);
          if (armRaiseR) poseRot("J_Bip_R_UpperArm", X_AXIS, -armRaiseR - 25);
          poseRot("J_Bip_L_LowerArm", Y_AXIS, -elbowL);
          poseRot("J_Bip_R_LowerArm", Y_AXIS, elbowR);
          poseRot("J_Bip_L_Hand", Z_AXIS, 4);
          poseRot("J_Bip_R_Hand", Z_AXIS, -4);
          poseRot("J_Bip_L_UpperLeg", Z_AXIS, legSpreadL);
          poseRot("J_Bip_R_UpperLeg", Z_AXIS, legSpreadR);
          poseRot("J_Bip_L_UpperLeg", X_AXIS, legSwingL - 3);
          poseRot("J_Bip_R_UpperLeg", X_AXIS, legSwingR - 3);
          poseRot("J_Bip_L_LowerLeg", X_AXIS, kneeL);
          poseRot("J_Bip_R_LowerLeg", X_AXIS, kneeR);
          poseRot("J_Bip_L_Foot", X_AXIS, -(legSwingL - 3 + kneeL));
poseRot("J_Bip_R_Foot", X_AXIS, -(legSwingR - 3 + kneeR));
};

// ── v3.97：男偶程序化动画（参考粉偶的三条主线：呼吸/重心/九种真实姿势 + 高潮弓背/受击/惊颤）──
const mRot = (name: string, axis: Vector3, deg: number) => {
 const mb = maleBones.get(name);
 if (!mb || !deg) return;
 const localAxis = axis.clone().applyQuaternion(mb.parentInv).normalize();
 mb.node.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(localAxis, deg * DEG));
};
const mMove = (name: string, axis: Vector3, dist: number) => {
 const mb = maleBones.get(name);
 if (!mb || !dist) return;
 mb.node.position.addScaledVector(axis.clone().applyQuaternion(mb.parentInv).normalize(), dist);
};
const resetMaleRest = () => {
 for (const mb of maleBones.values()) { mb.node.quaternion.copy(mb.rest); mb.node.position.copy(mb.restPos); }
};
const applyMalePose = (t: number, clip: string) => {
 if (!maleBones.size) return;
 const curPose = poseRef.current || "stand";
 const restSet = new Set(restraintsRef.current || []);
 const fear = Math.max(0, Math.min(100, Number(fearRef.current) || 0));
 const trembleAmp = fear >= 75 ? 1 : fear >= 55 ? 0.45 : 0;
 const tremble = trembleAmp ? Math.sin(t * 28.0) * 1.4 * trembleAmp : 0;
 const breatheRate = pulseRef.current.kind === "climax"
 ? 5.6
 : (fear >= 65 || restSet.has("gag") || restSet.has("spreader"))
 ? 3.8
 : 2.0;
 const breathe = Math.sin(t * breatheRate);
 const sway = Math.sin(t * 0.8);
 const slow = Math.sin(t * 0.5);
 const pr = pulseRef.current;
 if (pr.kind !== "none" && pr.startAt < 0) pr.startAt = t;
 const prAge = pr.startAt >= 0 ? t - pr.startAt : 0;
 // 日常站姿叠加也要用的重心/头部变量（特殊姿势分支会按 curPose 重算并覆盖）
 let spineLeanX = 0, chestLeanX = 0, hipSway = 1.2 * sway;
 let headYaw = 3.5 * slow, headNod = 1.5 * Math.sin(t * 0.7), headTilt = -1.5 * sway;
 const proceduralBase = clip === "Idle_Loop" || !clip;
 const special = restSet.has("suspension") || restSet.has("spreader")
 || (restSet.has("bound") || restSet.has("wrist"))
 || curPose === "kneel" || curPose === "prostrate" || curPose === "bend" || curPose === "lie"
 || curPose === "spread" || curPose === "legsUp" || curPose === "armsBack" || curPose === "sit"
 || clip === "Sitting_Idle_Loop";

 if (special || proceduralBase) {
 // 站姿与特殊姿势：从静息 T-pose 程序化计算（自带的 Idle_Loop 原姿偏耸肩歪头，不再作为站姿底）
 resetMaleRest();
 let armL = 72, armR = 72, elbowL = 12, elbowR = 12;
 let armSwingL = 0, armSwingR = 0, armRaiseR = 0, legSwingL = 0, legSwingR = 0, kneeL = 5, kneeR = 5;
 let legSpreadL = 2.5, legSpreadR = -2.5, hipDrop = 0, bounce = 0, rootTiltX = 0, rootLiftY = 0;
 spineLeanX = 0; chestLeanX = 0; hipSway = 1.2 * sway;
 headYaw = 3.5 * slow; headNod = 1.5 * Math.sin(t * 0.7); headTilt = -1.5 * sway;
 if (restSet.has("suspension")) {
 armL = -108; armR = -108; elbowL = 14; elbowR = 14; armSwingL = -10; armSwingR = -10;
 rootLiftY = 0.14 + 0.01 * Math.sin(t * 1.4); legSwingL = 4; legSwingR = 6; kneeL = 12; kneeR = 14;
 headNod = 22 + tremble; spineLeanX = -4; hipSway = 2.0 * Math.sin(t * 1.1);
 } else if (curPose === "kneel") {
 hipDrop = -0.34; legSwingL = -6; legSwingR = -6; kneeL = 112; kneeR = 112; spineLeanX = 8; headNod = 14 + tremble;
 armL = 76; armR = 76; elbowL = 28; elbowR = 28;
 } else if (curPose === "prostrate") {
 hipDrop = -0.46; spineLeanX = 48; chestLeanX = 32; legSwingL = -10; legSwingR = -10; kneeL = 116; kneeR = 116;
 armL = 26; armR = 26; armSwingL = -68; armSwingR = -68; elbowL = 20; elbowR = 20; headNod = -18 + tremble;
 } else if (curPose === "bend") {
 hipDrop = -0.06; spineLeanX = 52; chestLeanX = 24; legSpreadL = 12; legSpreadR = -12;
 legSwingL = -14; legSwingR = -14; kneeL = 10; kneeR = 10; armL = 54; armR = 54;
 armSwingL = -36; armSwingR = -36; elbowL = 32; elbowR = 32; headNod = -20 + tremble;
 } else if (curPose === "lie") {
 rootTiltX = -86; rootLiftY = 0.14; legSpreadL = 8; legSpreadR = -8; armL = 42; armR = 42; elbowL = 18; elbowR = 18; headNod = -10 + tremble;
 } else if (curPose === "spread") {
 hipDrop = -0.06; legSpreadL = 30; legSpreadR = -30; kneeL = 16; kneeR = 16; armL = 62; armR = 62; elbowL = 26; elbowR = 26; headNod = 10 + tremble;
 } else if (curPose === "legsUp") {
 rootTiltX = -86; rootLiftY = 0.16; legSwingL = -92; legSwingR = -92; legSpreadL = 20; legSpreadR = -20;
 kneeL = 24; kneeR = 24; armL = 34; armR = 34; elbowL = 22; elbowR = 22; headNod = 12 + tremble;
 } else if (curPose === "armsBack") {
 armL = 78; armR = 78; armSwingL = 28; armSwingR = 28; elbowL = 88; elbowR = 88; chestLeanX = -8;
 legSpreadL = 6; legSpreadR = -6; headNod = 8 + tremble;
 } else if (curPose === "sit" || clip === "Sitting_Idle_Loop") {
 hipDrop = -0.42; legSwingL = -84; legSwingR = -84; kneeL = 84; kneeR = 84; armL = 70; armR = 70; elbowL = 22; elbowR = 22;
 }
 if (restSet.has("spreader")) { legSpreadL = Math.max(legSpreadL, 28); legSpreadR = Math.min(legSpreadR, -28); }
 if ((restSet.has("bound") || restSet.has("wrist")) && !restSet.has("suspension")) {
 armL = 78; armR = 78; armSwingL = 24; armSwingR = 24; elbowL = 76; elbowR = 76;
 }
 if (fear >= 65) headNod += 6 + tremble * 0.8;
 if (pr.kind === "climax" && prAge < 2.8) {
 const env = Math.sin((prAge / 2.8) * Math.PI);
 spineLeanX -= 4.2 * env; chestLeanX -= 3.4 * env; headNod -= 4.5 * env;
 hipSway += Math.sin(prAge * 22.0) * 1.4 * env; armL -= 3.0 * env; armR -= 3.0 * env; kneeL += 2.4 * env; kneeR += 2.4 * env;
 } else if (pr.kind === "hit" && prAge < 0.6) {
 const env = Math.exp(-prAge * 5.2);
 spineLeanX += 14 * env; headNod += 10 * env; hipSway += Math.sin(prAge * 38) * 3.2 * env;
 } else if (pr.kind === "shiver" && prAge < 1.5) {
 const env = Math.max(0, 1 - prAge / 1.5);
 hipSway += Math.sin(prAge * 34) * 1.8 * env; headYaw += Math.sin(prAge * 29) * 2.4 * env; headNod += 8 * env;
 } else if (prAge >= 2.8) {
 pr.kind = "none";
 }
 root.rotation.x = rootTiltX * DEG;
 root.position.y = rootLiftY;
 if (hipDrop) mMove("pelvis", Y_AXIS, hipDrop);
 if (bounce) mMove("pelvis", Y_AXIS, bounce);
 mRot("pelvis", Z_AXIS, -hipSway * 0.35 + tremble * 0.3);
 mRot("spine_01", Z_AXIS, hipSway * 0.45);
 mRot("spine_01", X_AXIS, spineLeanX * 0.55 + 0.6 * breathe);
 mRot("spine_02", X_AXIS, spineLeanX * 0.45 + 0.8 * breathe);
 mRot("spine_02", Z_AXIS, hipSway * 0.35);
 mRot("spine_03", X_AXIS, chestLeanX - 1.2 * breathe);
 mRot("spine_03", Z_AXIS, -hipSway * 0.5);
 mRot("neck_01", Z_AXIS, -headTilt * 0.35);
 mRot("neck_01", X_AXIS, headNod * 0.4);
 mRot("neck_01", Y_AXIS, headYaw * 0.4);
 mRot("head", X_AXIS, headNod * 0.6);
 mRot("head", Y_AXIS, headYaw * 0.6 + tremble * 0.3);
 mRot("head", Z_AXIS, headTilt);
 mRot("clavicle_l", Z_AXIS, -4);
 mRot("clavicle_r", Z_AXIS, 4);
 mRot("upperarm_l", Z_AXIS, -armL - 1.2 * breathe);
 mRot("upperarm_r", Z_AXIS, armR + 1.2 * breathe);
 if (armSwingL) mRot("upperarm_l", X_AXIS, armSwingL);
 if (armSwingR) mRot("upperarm_r", X_AXIS, armSwingR);
 if (armRaiseR) mRot("upperarm_r", X_AXIS, -armRaiseR - 25);
 mRot("lowerarm_l", Y_AXIS, -elbowL);
 mRot("lowerarm_r", Y_AXIS, elbowR);
 mRot("hand_l", Z_AXIS, 4);
 mRot("hand_r", Z_AXIS, -4);
 mRot("thigh_l", Z_AXIS, legSpreadL);
 mRot("thigh_r", Z_AXIS, legSpreadR);
 mRot("thigh_l", X_AXIS, legSwingL - 3);
 mRot("thigh_r", X_AXIS, legSwingR - 3);
 mRot("calf_l", X_AXIS, kneeL);
 mRot("calf_r", X_AXIS, kneeR);
 mRot("foot_l", X_AXIS, -(legSwingL - 3 + kneeL));
 mRot("foot_r", X_AXIS, -(legSwingR - 3 + kneeR));
 return;
 }

 // 日常站姿 / 行走 / 舞蹈：保留 Idle_Loop 等自带动画作底，只在它上面叠加呼吸、重心、微表情与反应脉冲
 root.rotation.x = 0;
 root.position.y = 0;
 const subtle = clip === "Idle_Loop" || clip === "Sitting_Idle_Loop" || !clip;
 mRot("pelvis", Z_AXIS, -hipSway * 0.28 + tremble * 0.3);
 mMove("pelvis", Y_AXIS, 0.0025 * breathe);
 mRot("spine_01", Z_AXIS, hipSway * 0.4);
 mRot("spine_01", X_AXIS, 0.65 * breathe);
 mRot("spine_02", X_AXIS, 0.95 * breathe);
 mRot("spine_02", Z_AXIS, hipSway * 0.25);
 mRot("spine_03", X_AXIS, -1.35 * breathe);
 mRot("spine_03", Z_AXIS, -hipSway * 0.45);
 mRot("neck_01", Z_AXIS, -headTilt * 0.3);
 mRot("neck_01", X_AXIS, headNod * 0.35);
 mRot("neck_01", Y_AXIS, headYaw * 0.35);
 mRot("head", X_AXIS, headNod * 0.65);
 mRot("head", Y_AXIS, headYaw * 0.65 + tremble * 0.35);
 mRot("head", Z_AXIS, headTilt);
 mRot("clavicle_l", Z_AXIS, -0.9 * breathe);
 mRot("clavicle_r", Z_AXIS, 0.9 * breathe);
 mRot("upperarm_l", Z_AXIS, -0.95 * breathe);
 mRot("upperarm_r", Z_AXIS, 0.95 * breathe);
 mRot("lowerarm_l", Y_AXIS, -0.6 * breathe);
 mRot("lowerarm_r", Y_AXIS, 0.6 * breathe);
 if (subtle) {
 mRot("upperarm_l", X_AXIS, 0.7 * slow);
 mRot("upperarm_r", X_AXIS, -0.7 * slow);
 mRot("thigh_l", Z_AXIS, 0.8 * sway);
 mRot("thigh_r", Z_AXIS, -0.8 * sway);
 }
 if (pr.kind === "climax" && prAge < 2.8) {
 const env = Math.sin((prAge / 2.8) * Math.PI);
 mRot("spine_01", X_AXIS, -1.8 * env);
 mRot("spine_02", X_AXIS, -1.6 * env);
 mRot("spine_03", X_AXIS, -1.8 * env);
 mRot("neck_01", X_AXIS, -1.5 * env);
 mRot("head", X_AXIS, -3.0 * env);
 mRot("pelvis", Z_AXIS, Math.sin(prAge * 22.0) * 1.2 * env);
 mRot("upperarm_l", Z_AXIS, -2.2 * env);
 mRot("upperarm_r", Z_AXIS, 2.2 * env);
 mRot("calf_l", X_AXIS, 2.0 * env);
 mRot("calf_r", X_AXIS, 2.0 * env);
 } else if (pr.kind === "hit" && prAge < 0.6) {
 const env = Math.exp(-prAge * 5.2);
 mRot("spine_01", X_AXIS, 7 * env);
 mRot("spine_02", X_AXIS, 7 * env);
 mRot("head", X_AXIS, 9 * env);
 mRot("pelvis", Z_AXIS, Math.sin(prAge * 38) * 3.0 * env);
 } else if (pr.kind === "shiver" && prAge < 1.5) {
 const env = Math.max(0, 1 - prAge / 1.5);
 mRot("pelvis", Z_AXIS, Math.sin(prAge * 34) * 1.8 * env);
 mRot("head", Y_AXIS, Math.sin(prAge * 29) * 2.4 * env);
 mRot("head", X_AXIS, 6 * env);
 mRot("spine_02", Z_AXIS, Math.sin(prAge * 27) * 1.2 * env);
 mRot("upperarm_l", Z_AXIS, -1.6 * env);
 mRot("upperarm_r", Z_AXIS, 1.6 * env);
 } else if (prAge >= 2.8) {
 pr.kind = "none";
 }
};

// ── 轻几何束缚与体内道具组（实时挂接骨骼世界坐标与旋转，随动作与姿势走；v3.96 精修眼罩/口球分离 + 肛塞/拉珠）──
        const ropeMat = new THREE.MeshStandardMaterial({ color: 0x9b2c24, roughness: 0.72, metalness: 0.08 });
        const leatherMat = new THREE.MeshStandardMaterial({ color: 0x1a1615, roughness: 0.36, metalness: 0.18 });
        const steelMat = new THREE.MeshStandardMaterial({ color: 0xb7b2aa, roughness: 0.2, metalness: 0.92 });
        const gagMat = new THREE.MeshStandardMaterial({ color: 0x17171a, roughness: 0.32, metalness: 0.12 });
        const holeMat = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.95, metalness: 0.0 });
        const plugMat = new THREE.MeshStandardMaterial({ color: 0x141219, roughness: 0.15, metalness: 0.26 });
        const beadMat = new THREE.MeshStandardMaterial({ color: 0x191522, roughness: 0.18, metalness: 0.22 });
        const gemMat = new THREE.MeshStandardMaterial({ color: 0x6b2c5c, roughness: 0.16, metalness: 0.55 });

        const gearGroup = new THREE.Group();
        gearGroup.name = "restraint.gear";
        scene.add(gearGroup);

        const mkTorus = (r: number, tube: number, mat: import("three").Material) => {
          const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 10, 28), mat);
          m.rotation.x = Math.PI / 2;
          return m;
        };
        const mkBridge = (mat: import("three").Material, radius = 0.012) => {
          const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, 10), mat);
          return m;
        };
        // 按局部椭圆轮廓弯曲一条细扁带（用于眼罩细头带 / 口球水平皮带）
        const mkHeadStrap = (rx: number, rz: number, height: number, thick: number, startA: number, endA: number, mat: import("three").Material) => {
          const segs = 36;
          const pts: Array<import("three").Vector3> = [];
          for (let i = 0; i <= segs; i++) {
            const a = startA + (endA - startA) * (i / segs);
            pts.push(new THREE.Vector3(Math.sin(a) * rx, 0, Math.cos(a) * rz));
          }
          const geom = new THREE.BufferGeometry();
          const verts: number[] = [];
          const indices: number[] = [];
          const hh = height * 0.5;
          const ht = thick * 0.5;
          for (let i = 0; i <= segs; i++) {
            const p = pts[i];
            const nLen = Math.hypot(p.x / (rx * rx), p.z / (rz * rz)) || 1;
            const nx = (p.x / (rx * rx)) / nLen;
            const nz = (p.z / (rz * rz)) / nLen;
            // 外上、外下、内上、内下
            verts.push(
              p.x + nx * ht, hh, p.z + nz * ht,
              p.x + nx * ht, -hh, p.z + nz * ht,
              p.x - nx * ht, hh, p.z - nz * ht,
              p.x - nx * ht, -hh, p.z - nz * ht,
            );
            if (i < segs) {
              const b = i * 4;
              const n = (i + 1) * 4;
              indices.push(b, b + 1, n, b + 1, n + 1, n); // 外
              indices.push(b + 2, n + 2, b + 3, b + 3, n + 2, n + 3); // 内
              indices.push(b, n, b + 2, b + 2, n, n + 2); // 上
              indices.push(b + 1, b + 3, n + 1, b + 3, n + 3, n + 1); // 下
            }
          }
          geom.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
          geom.setIndex(indices);
          geom.computeVertexNormals();
          return new THREE.Mesh(geom, mat);
        };

        // 胸绳/髋绳采用椭圆比例并包裹在 Group 内，完整跟随胸/髋骨四元数（适配 v3 丰满胸型与水蜜桃臀，全姿势零穿模零悬空）
        const chestRope1 = new THREE.Group();
        const chestRope2 = new THREE.Group();
        const hipRope = new THREE.Group();
        const collarRing = new THREE.Group();
        {
          // 实测 Body 在 y=1.168/1.050/0.917 的半宽×半厚 = 0.106×0.106 / 0.095×0.072 / 0.151×0.096
          // 取「皮肤半轴 + 绳管外裕」确保 360° 完整环抱零穿肉、零大幅悬空
          const cr1 = mkTorus(0.114, 0.008, ropeMat);
          cr1.scale.set(isPink ? 1.00 : 1.25, isPink ? 1.00 : 1.08, 1);
          chestRope1.add(cr1);
          const cr2 = mkTorus(0.103, 0.008, ropeMat);
          cr2.scale.set(isPink ? 1.00 : 1.30, isPink ? 0.80 : 1.04, 1);
          chestRope2.add(cr2);
          const hr = mkTorus(isPink ? 0.156 : 0.165, 0.008, ropeMat);
          hr.scale.set(1.00, isPink ? 0.69 : 0.88, 1);
          hipRope.add(hr);
          collarRing.add(mkTorus(isPink ? 0.064 : 0.072, 0.010, leatherMat));
        }
        const leashLine = mkBridge(ropeMat, 0.008);

        // v3.96：黑色宽弧形软垫眼罩（参考经典毛绒/皮具套件：双弧形眼眶全覆、中央鼻梁凹口避让、细松紧带绕脑后）
        const blindfoldMat = new THREE.MeshStandardMaterial({ color: 0x161414, roughness: 0.78, metalness: 0.04, side: THREE.DoubleSide });
        const blindfoldEdgeMat = new THREE.MeshStandardMaterial({ color: 0x262222, roughness: 0.62, metalness: 0.08 });
        const blindfoldBand = new THREE.Group();
        blindfoldBand.name = "restraint.blindfold";
        {
          // 前片双弧形软垫：x ∈ [-0.070, +0.070]，眼眶处低到 -0.021，中央鼻梁凹起到 -0.002，顶部微弧 +0.020
          const shape = new THREE.Shape();
          shape.moveTo(-0.070, 0.005);
          shape.bezierCurveTo(-0.068, 0.019, -0.038, 0.022, 0, 0.017);
          shape.bezierCurveTo(0.038, 0.022, 0.068, 0.019, 0.070, 0.005);
          shape.bezierCurveTo(0.068, -0.016, 0.040, -0.023, 0.016, -0.016);
          shape.quadraticCurveTo(0, -0.001, -0.016, -0.016);
          shape.bezierCurveTo(-0.040, -0.023, -0.068, -0.016, -0.070, 0.005);
          const padGeom = new THREE.ExtrudeGeometry(shape, {
            depth: 0.010,
            bevelEnabled: true,
            bevelThickness: 0.004,
            bevelSize: 0.003,
            bevelSegments: 3,
            curveSegments: 22,
          });
          // 沿 X 轴微弯贴合前脸曲率（覆盖脸面 z≈0.076..0.088，两翼向太阳穴收）
          const posAttr = padGeom.attributes.position as import("three").BufferAttribute;
          for (let i = 0; i < posAttr.count; i++) {
            const x = posAttr.getX(i);
            const z = posAttr.getZ(i);
            const bend = -x * x * 6.2;
            posAttr.setZ(i, z + bend + 0.094);
          }
          padGeom.computeVertexNormals();
          const padMesh = new THREE.Mesh(padGeom, blindfoldMat);
          blindfoldBand.add(padMesh);
          // 细松紧头带（紧贴太阳穴绕到脑后，起点 0.56 与软垫两翼无缝连接不悬空）
          const headStrap = mkHeadStrap(0.088, 0.095, 0.010, 0.004, 0.56, Math.PI * 2 - 0.56, blindfoldEdgeMat);
          headStrap.position.set(0, 0.003, -0.002);
          blindfoldBand.add(headStrap);
          // 脑后小日字扣
          const bfBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.014, 0.006), steelMat);
          bfBuckle.position.set(0, 0.003, -0.098);
          blindfoldBand.add(bfBuckle);
        }

        // v3.96：多孔黑球口球 + 水平黑皮带 + 两侧金属环扣（严格位于眼罩下方，净空≥1.0cm / 鼻梁≥3.0cm，绝不互相遮挡）
        const gagGroup = new THREE.Group();
        gagGroup.name = "restraint.gag";
        {
          // 局部原点放在头骨水平带中心 (0, gagY, 0)，球心贴嘴唇 z = 0.090
          const gagZ = 0.090;
          const ball = new THREE.Mesh(new THREE.SphereGeometry(0.021, 24, 18), gagMat);
          ball.position.set(0, 0, gagZ);
          gagGroup.add(ball);
          // 5 个黑色透气圆孔（中心 1 + 四角对称 4），带细微孔圈立体感
          const holeDirs: Array<[number, number, number]> = [
            [0, 0, 1],
            [-0.58, 0.42, 0.69],
            [0.58, 0.42, 0.69],
            [-0.58, -0.42, 0.69],
            [0.58, -0.42, 0.69],
          ];
          const holeGeo = new THREE.CylinderGeometry(0.0040, 0.0040, 0.003, 14);
          holeGeo.rotateX(Math.PI / 2);
          const rimGeo = new THREE.TorusGeometry(0.0043, 0.0009, 8, 16);
          for (const [dx, dy, dz] of holeDirs) {
            const dir = new THREE.Vector3(dx, dy, dz).normalize();
            const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
            const hole = new THREE.Mesh(holeGeo, holeMat);
            hole.position.copy(dir).multiplyScalar(0.0206).add(new THREE.Vector3(0, 0, gagZ));
            hole.quaternion.copy(q);
            gagGroup.add(hole);
            const rim = new THREE.Mesh(rimGeo, leatherMat);
            rim.position.copy(dir).multiplyScalar(0.0211).add(new THREE.Vector3(0, 0, gagZ));
            rim.quaternion.copy(q);
            gagGroup.add(rim);
          }
          // 穿过口球两侧的短皮耳与银色 D 环金属扣（外扩贴合脸颊外缘，绝不穿脸）
          for (const s of [-1, 1]) {
            const lug = new THREE.Mesh(new THREE.CylinderGeometry(0.0044, 0.0044, 0.011, 10), steelMat);
            lug.rotation.z = Math.PI / 2;
            lug.position.set(s * 0.022, 0, gagZ);
            gagGroup.add(lug);
            const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0076, 0.0018, 10, 20), steelMat);
            ring.rotation.y = Math.PI / 2;
            ring.position.set(s * 0.029, 0, gagZ + 0.001);
            gagGroup.add(ring);
            const tab = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.013, 0.004), leatherMat);
            tab.position.set(s * 0.036, 0, gagZ - 0.004);
            tab.rotation.y = -s * 0.42;
            gagGroup.add(tab);
            const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.0021, 8, 8), steelMat);
            rivet.position.set(s * 0.038, 0, gagZ - 0.002);
            gagGroup.add(rivet);
          }
          // 水平黑皮带（微外扩至 rx=0.095/rz=0.098、起点 0.34，完整环抱脸颊不穿模）
          const gagStrap = mkHeadStrap(0.095, 0.098, 0.013, 0.004, 0.34, Math.PI * 2 - 0.34, leatherMat);
          gagStrap.position.set(0, 0, -0.002);
          gagGroup.add(gagStrap);
          // 侧面皮带银色调节孔眼
          for (const s of [-1, 1]) {
            for (const ang of [1.2, 1.45, 1.7]) {
              const eyelet = new THREE.Mesh(new THREE.TorusGeometry(0.0023, 0.0006, 6, 10), steelMat);
              eyelet.position.set(s * Math.sin(ang) * 0.097, 0, Math.cos(ang) * 0.100 - 0.002);
              eyelet.rotation.y = s * (Math.PI / 2 - ang);
              gagGroup.add(eyelet);
            }
          }
          // 脑后金属扣
          const gagBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.016, 0.006), steelMat);
          gagBuckle.position.set(0, 0, -0.101);
          gagGroup.add(gagBuckle);
        }

        // v3.96/v3.97：臀后肛塞（适配 v3 水蜜桃臀：加长锥身稳入后庭、细颈不撑裂、尾端蝶翼底座清晰露在臀缝外绝不埋没）
        const analPlug = new THREE.Group();
        analPlug.name = "insertable.analPlug";
        {
          // 沿 +Z 指向身体内部插入，-Z 为露在臀缝外的底座尾端
          const lathePts = [
            new THREE.Vector2(0.001, 0.072),
            new THREE.Vector2(0.008, 0.060),
            new THREE.Vector2(0.016, 0.044),
            new THREE.Vector2(0.019, 0.030),
            new THREE.Vector2(0.013, 0.017),
            new THREE.Vector2(0.0075, 0.006),
            new THREE.Vector2(0.0075, -0.010),
          ];
          const bulbGeo = new THREE.LatheGeometry(lathePts, 24);
          bulbGeo.rotateX(Math.PI / 2); // 轴向转到 +Z
          const bulb = new THREE.Mesh(bulbGeo, plugMat);
          analPlug.add(bulb);
          // 精致椭圆/蝶翼防滑底座（贴合新水蜜桃臀缝外侧，清晰可见）
          const base = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.023, 0.008, 24), plugMat);
          base.rotation.x = Math.PI / 2;
          base.scale.set(0.92, 0.64, 1);
          base.position.set(0, 0, -0.013);
          analPlug.add(base);
          // 底座中心金属托与深紫晶饰
          const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.0105, 0.0020, 10, 20), steelMat);
          bezel.position.set(0, 0, -0.018);
          analPlug.add(bezel);
          const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.0095, 1), gemMat);
          gem.scale.set(1, 1, 0.55);
          gem.position.set(0, 0, -0.0195);
          analPlug.add(gem);
        }

        // v3.96：臀后拉珠（5 颗渐大渐小黑亮圆珠 + 细轴 + 末端银色拉环，支持按 depth 逐节显隐）
        const analBeads = new THREE.Group();
        analBeads.name = "insertable.analBeads";
        const beadsSwing = new THREE.Group();
        analBeads.add(beadsSwing);
        const beadMeshes: Array<import("three").Mesh> = [];
        const beadStems: Array<import("three").Mesh> = [];
        {
          const radii = [0.012, 0.015, 0.018, 0.014, 0.010];
          let cy = 0;
          let cz = 0;
          for (let i = 0; i < radii.length; i++) {
            const r = radii[i];
            if (i > 0) {
              const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0038, 0.0038, 0.028, 10), plugMat);
              stem.position.set(0, cy - 0.011, cz - 0.006);
              stem.rotation.x = 0.52;
              beadsSwing.add(stem);
              beadStems.push(stem);
              cy -= 0.023;
              cz -= 0.012;
            }
            const bead = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), beadMat);
            bead.position.set(0, cy, cz);
            beadsSwing.add(bead);
            beadMeshes.push(bead);
          }
          // 末端银色金属拉环
          const pullStem = new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0034, 0.016, 8), plugMat);
          pullStem.position.set(0, cy - 0.014, cz - 0.005);
          pullStem.rotation.x = 0.35;
          beadsSwing.add(pullStem);
          const pullRing = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0025, 10, 24), steelMat);
          pullRing.position.set(0, cy - 0.032, cz - 0.009);
          beadsSwing.add(pullRing);
        }

        // v3.96：男偶轻几何生殖器组（随 arousal 0–100 从垂软平滑过渡到挺起增大一档）
        const maleOrganGroup = new THREE.Group();
        maleOrganGroup.name = "body.maleOrgan";
        const maleSkinMat = new THREE.MeshStandardMaterial({ color: 0x9a5c40, roughness: 0.48, metalness: 0.02 });
        const maleHeadMat = new THREE.MeshStandardMaterial({ color: 0x874741, roughness: 0.40, metalness: 0.03 });
        const shaftPivot = new THREE.Group();
        const shaftTip = new THREE.Object3D();
        maleOrganGroup.add(shaftPivot);
        {
          // 阴囊
          for (const s of [-1, 1]) {
            const test = new THREE.Mesh(new THREE.SphereGeometry(0.019, 14, 12), maleSkinMat);
            test.scale.set(0.92, 1.12, 0.96);
            test.position.set(s * 0.016, -0.026, -0.002);
            maleOrganGroup.add(test);
          }
          // 茎身与龟头沿 +Z 伸出，由 shaftPivot.rotation.x 控制俯仰角度
          const shaftGeo = new THREE.CylinderGeometry(0.013, 0.0155, 0.115, 18);
          shaftGeo.rotateX(Math.PI / 2);
          shaftGeo.translate(0, 0, 0.056);
          const shaft = new THREE.Mesh(shaftGeo, maleSkinMat);
          shaftPivot.add(shaft);
          const glansGeo = new THREE.SphereGeometry(0.0165, 18, 14);
          glansGeo.scale(0.98, 0.94, 1.24);
          const glans = new THREE.Mesh(glansGeo, maleHeadMat);
          glans.position.set(0, 0, 0.114);
          shaftPivot.add(glans);
          shaftTip.position.set(0, 0, 0.134);
          shaftPivot.add(shaftTip);
        }
        maleOrganGroup.visible = false;

        // v3.96：高潮射精 / 女性喷水轻粒子系统（预分配 24 颗，零运行时 GC）
        const fluidGroup = new THREE.Group();
        fluidGroup.name = "fx.fluidBurst";
        const fluidMat = new THREE.MeshStandardMaterial({
          color: isPink ? 0xdcf0f8 : 0xf6f3ea,
          roughness: 0.12,
          metalness: 0.06,
          transparent: true,
          opacity: isPink ? 0.72 : 0.92,
        });
        const DROP_COUNT = 24;
        const fluidDrops: Array<{
          mesh: import("three").Mesh;
          pos: import("three").Vector3;
          vel: import("three").Vector3;
          life: number;
          maxLife: number;
          active: boolean;
        }> = [];
        const dropGeo = new THREE.SphereGeometry(isPink ? 0.009 : 0.010, 8, 8);
        for (let i = 0; i < DROP_COUNT; i++) {
          const m = new THREE.Mesh(dropGeo, fluidMat);
          m.visible = false;
          fluidGroup.add(m);
          fluidDrops.push({
            mesh: m,
            pos: new THREE.Vector3(),
            vel: new THREE.Vector3(),
            life: 0,
            maxLife: 1,
            active: false,
          });
        }
        let lastFluidPulseKey = -1;
        let fluidWavesLeft = 0;
        let fluidNextWaveAt = 0;
        const vEmitOrigin = new THREE.Vector3();
        const vEmitFwd = new THREE.Vector3();
        const emitFluidWave = (isFem: boolean) => {
          if (isFem) {
            if (!boneHips) return;
            boneHips.getWorldPosition(vEmitOrigin);
            boneHips.getWorldQuaternion(qHips);
            qHips.multiply(hipsBindCorr);
            // v3 实测女偶外阴中心 (0, 0.855, 0.028) - Hips (0, 0.9422, 0.0041) = (0, -0.087, 0.024)
            vEmitOrigin.add(new THREE.Vector3(0, -0.086, 0.028).applyQuaternion(qHips));
            vEmitFwd.set(0, -0.22, 0.96).applyQuaternion(qHips).normalize();
          } else {
            shaftTip.getWorldPosition(vEmitOrigin);
            shaftTip.getWorldQuaternion(qHips);
            vEmitFwd.set(0, 0.34, 0.94).applyQuaternion(qHips).normalize();
          }
          let spawned = 0;
          for (const d of fluidDrops) {
            if (d.active) continue;
            d.active = true;
            d.life = 0;
            d.maxLife = isFem ? 0.65 + (spawned % 4) * 0.1 : 0.85 + (spawned % 4) * 0.12;
            d.pos.copy(vEmitOrigin);
            const spreadX = ((spawned % 5) - 2) * (isFem ? 0.11 : 0.06);
            const spreadY = ((spawned % 3) - 1) * (isFem ? 0.09 : 0.07);
            const speed = isFem ? 0.95 + (spawned % 4) * 0.22 : 1.15 + (spawned % 4) * 0.24;
            d.vel.copy(vEmitFwd).multiplyScalar(speed);
            d.vel.x += spreadX;
            d.vel.y += spreadY;
            d.mesh.position.copy(d.pos);
            d.mesh.visible = true;
            spawned += 1;
            if (spawned >= 8) break;
          }
        };
        const updateFluidFx = (dt: number, timeNow: number) => {
          const pr = pulseRef.current;
          if (pr.kind === "climax" && pr.key !== lastFluidPulseKey) {
            lastFluidPulseKey = pr.key;
            fluidWavesLeft = 3;
            fluidNextWaveAt = timeNow;
          }
          if (fluidWavesLeft > 0 && timeNow >= fluidNextWaveAt) {
            emitFluidWave(isPink);
            fluidWavesLeft -= 1;
            fluidNextWaveAt = timeNow + 0.34;
          }
          for (const d of fluidDrops) {
            if (!d.active) continue;
            d.life += dt;
            if (d.life >= d.maxLife) {
              d.active = false;
              d.mesh.visible = false;
              continue;
            }
            d.vel.y -= 2.4 * dt;
            d.pos.addScaledVector(d.vel, dt);
            const k = 1 - d.life / d.maxLife;
            d.mesh.position.copy(d.pos);
            d.mesh.scale.set(0.6 + 0.6 * k, 0.6 + 0.6 * k, 1.0 + 0.9 * k);
          }
        };
        let smoothArousal = 0;

        const wristCuffL = mkTorus(0.036, 0.008, ropeMat);
        const wristCuffR = mkTorus(0.036, 0.008, ropeMat);
        const wristLink = mkBridge(ropeMat, 0.009);
        const ankleCuffL = mkTorus(0.042, 0.009, steelMat);
        const ankleCuffR = mkTorus(0.042, 0.009, steelMat);
        const spreaderBar = mkBridge(steelMat, 0.012);
        const ankleRope = mkBridge(ropeMat, 0.009);
        const suspLineL = mkBridge(ropeMat, 0.009);
        const suspLineR = mkBridge(ropeMat, 0.009);

        // v3.103.2：女施主的手 / 足「虚空接触」动画 —— 不用任何手搓几何体，直接取项目自有 3D 女偶模型
        // （public/dolls/doll-female-v3.glb）的真实部件：右脚 JadeFeet 玉足（叠丝足贴图）+ 右手小臂连五指（Body 皮肤）。
        // 女偶资源懒加载（只有男偶第一次用到接触动画时才拉 16MB），运行时把 SkinnedMesh 目标骨骼烘焙成静态网格，
        // 再转到 maleOrganGroup 局部空间（茎身沿 +Z）做虚踏 / 套弄；contactRig 每帧跟随男偶下体位姿。
        const contactRig = new THREE.Group();
        contactRig.name = "fx.contactRig";
        contactRig.visible = false;
        const realFoot = new THREE.Group();
        realFoot.name = "fx.footModel";
        realFoot.visible = false;
        const realHand = new THREE.Group();
        realHand.name = "fx.handModel";
        realHand.visible = false;
        const footR = new THREE.Group();
        const footL = new THREE.Group();
        footR.name = "fx.footR";
        footL.name = "fx.footL";
        realFoot.add(footR, footL);
        contactRig.add(realFoot, realHand);
        // 接触肢体专用的小补光：让玉足的足弓 / 趾缝 / 掌纹有明暗，而不是靠自发光糊成一片
        const contactLight = new THREE.PointLight(0xffd9c4, 0.55, 0.9, 2);
        contactLight.position.set(0.18, 0.12, 0.2);
        contactRig.add(contactLight);
        // v3.103.3：被插入时的「独立肉棒模块」——一枚自带根囊的直立肉棒，只在动作脉冲期间挂在穴口 / 后门
        const insertRig = new THREE.Group();
        insertRig.name = "fx.insertPenetrate";
        insertRig.visible = false;
        const insPivot = new THREE.Group();
        {
          const insMat = new THREE.MeshStandardMaterial({ color: 0xd8917e, roughness: 0.55, metalness: 0.02, emissive: 0x2a1210, emissiveIntensity: 0.2 });
          const insShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0165, 0.0185, 0.130, 18), insMat);
          insShaft.rotation.x = Math.PI / 2;
          insShaft.position.z = 0.064;
          const insGlans = new THREE.Mesh(new THREE.SphereGeometry(0.0195, 18, 14), insMat);
          insGlans.scale.set(0.98, 0.94, 1.24);
          insGlans.position.z = 0.130;
          const insBallL = new THREE.Mesh(new THREE.SphereGeometry(0.021, 14, 12), insMat);
          insBallL.position.set(-0.018, -0.028, -0.002);
          const insBallR = new THREE.Mesh(new THREE.SphereGeometry(0.021, 14, 12), insMat);
          insBallR.position.set(0.018, -0.028, -0.002);
          insPivot.add(insShaft, insGlans, insBallL, insBallR);
          insertRig.add(insPivot);
        }
        gearGroup.add(insertRig);
        gearGroup.add(
          chestRope1, chestRope2, hipRope, collarRing, leashLine, blindfoldBand, gagGroup,
          analPlug, analBeads, maleOrganGroup, fluidGroup,
          contactRig,
          wristCuffL, wristCuffR, wristLink, ankleCuffL, ankleCuffR, spreaderBar, ankleRope,
          suspLineL, suspLineR,
        );

        let limbStarted = false;
        let limbBuilt = false;
        let contactShowKey = -1;
        let contactShownAt = 0;
        let penShowKey = -1;
        let penShownAt = 0;
        const startLimbAssets = () => {
          if (limbStarted) return;
          limbStarted = true;
          void (async () => {
            try {
              const loadedF = await loadFemaleDoll(loader, textureLoader, ["v3"]);
              if (disposed) return;
              const fRoot = loadedF.gltf.scene;
              const nudeF = prepTex(loadedF.nudeTex);
              if (disposed) return;
              fRoot.updateMatrixWorld(true);

              // 把女偶某个 SkinnedMesh 里「指定骨骼主导」的三角面烘焙成世界坐标下的静态网格（保留原 UV / 贴图材质）。
              const bakeLimb = (matPart: string, boneRe: RegExp, tex: import("three").Texture | null): import("three").Mesh | null => {
                let src: any = null;
                fRoot.traverse((o: any) => {
                  if (src || !o.isSkinnedMesh) return;
                  const mats = Array.isArray(o.material) ? o.material : [o.material];
                  if (mats.some((mm: any) => String(mm?.name || "").includes(matPart))) src = o;
                });
                if (!src || !src.geometry || !src.skeleton || !src.applyBoneTransform) return null;
                const geo = src.geometry;
                const pos = geo.getAttribute("position");
                const si = geo.getAttribute("skinIndex");
                const sw = geo.getAttribute("skinWeight");
                const uvA = geo.getAttribute("uv");
                const idx = geo.getIndex();
                if (!pos || !si || !sw) return null;
                const bonesArr: any[] = src.skeleton.bones || [];
                const keepBone = bonesArr.map((b: any) => boneRe.test(String(b?.name || "")));
                const n = pos.count;
                const keepV = new Uint8Array(n);
                const swArr = sw.array as ArrayLike<number>;
                const siArr = si.array as ArrayLike<number>;
                for (let i = 0; i < n; i++) {
                  let best = 0;
                  let bw = -1;
                  for (let k = 0; k < 4; k++) {
                    const w = swArr[i * 4 + k] || 0;
                    if (w > bw) { bw = w; best = siArr[i * 4 + k] || 0; }
                  }
                  if (keepBone[best]) keepV[i] = 1;
                }
                const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(n / 3);
                const outIdx: number[] = [];
                const remap = new Map<number, number>();
                const positions: number[] = [];
                const uvs: number[] = [];
                const v = new THREE.Vector3();
                const addV = (i: number) => {
                  const had = remap.get(i);
                  if (had !== undefined) return had;
                  v.fromBufferAttribute(pos, i);
                  src.applyBoneTransform(i, v);
                  v.applyMatrix4(src.matrixWorld);
                  const ni = positions.length / 3;
                  positions.push(v.x, v.y, v.z);
                  if (uvA) uvs.push(uvA.getX(i), uvA.getY(i));
                  remap.set(i, ni);
                  return ni;
                };
                for (let t = 0; t < triCount; t++) {
                  const a = idx ? idx.getX(t * 3) : t * 3;
                  const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
                  const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
                  if (!keepV[a] || !keepV[b] || !keepV[c]) continue;
                  outIdx.push(addV(a), addV(b), addV(c));
                }
                if (!outIdx.length) return null;
                const g = new THREE.BufferGeometry();
                g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
                if (uvs.length) g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
                g.setIndex(outIdx);
                g.computeVertexNormals();
                const mats = Array.isArray(src.material) ? src.material : [src.material];
                const srcMat: any = mats.find((mm: any) => String(mm?.name || "").includes(matPart)) || mats[0] || {};
                const mat: any = srcMat && srcMat.isMeshStandardMaterial
                  ? srcMat.clone()
                  : new THREE.MeshStandardMaterial({ map: srcMat?.map || null, roughness: 0.5, metalness: 0.02 });
                if (tex) mat.map = tex;
                mat.color?.set?.(0xffffff);
                mat.roughness = 0.5;
                mat.metalness = 0.02;
                mat.emissive?.set?.(0x33201c);
                mat.emissiveIntensity = 0.13;
                mat.side = THREE.DoubleSide;
                if (mat.map) { mat.map.colorSpace = THREE.SRGBColorSpace; mat.map.needsUpdate = true; }
                mat.needsUpdate = true;
                const mesh = new THREE.Mesh(g, mat);
                mesh.frustumCulled = false;
                mesh.castShadow = false;
                mesh.receiveShadow = false;
                return mesh;
              };

              // —— 双足：女偶 v3 的 JadeFeet 玉足，左右脚各取一只（Foot/ToeBase 主导顶点，保留原皮贴图）；两脚分列茎身左右虚夹 ——
              for (const sd of ["R", "L"] as const) {
                const footMesh = bakeLimb("JadeFeet_SKIN", new RegExp(`^J_Bip_${sd}_(Foot|ToeBase)$`), null);
                if (!footMesh) continue;
                const ankleW = new THREE.Vector3();
                const toeW = new THREE.Vector3();
                (findNode(fRoot, `J_Bip_${sd}_Foot`) as any)?.getWorldPosition(ankleW);
                (findNode(fRoot, `J_Bip_${sd}_ToeBase`) as any)?.getWorldPosition(toeW);
                const fwd = toeW.clone().sub(ankleW);
                fwd.y = 0; // 只取水平朝向：脚的长轴（脚跟→趾尖）在站姿里指向 +Z
                if (fwd.lengthSq() < 1e-10) fwd.set(0, 0, 1);
                fwd.normalize();
                const up0 = new THREE.Vector3(0, 1, 0);
                const up = up0.clone().addScaledVector(fwd, -up0.dot(fwd)).normalize();
                const sideV = new THREE.Vector3().crossVectors(fwd, up).normalize();
                const S = new THREE.Matrix4().makeBasis(fwd, up, sideV);
                const tf = new THREE.Vector3(0, 1, 0);                                   // 趾尖朝上
                const tu = new THREE.Vector3(sd === "R" ? 1 : -1, 0, 0);                 // 脚背朝外 → 脚底朝内（对向茎身）
                const T = new THREE.Matrix4().makeBasis(tf, tu, new THREE.Vector3().crossVectors(tf, tu).normalize());
                const Rm = T.clone().multiply(S.clone().transpose());
                const fg: any = footMesh.geometry;
                fg.applyMatrix4(Rm);
                fg.computeBoundingBox();
                const fb = fg.boundingBox;
                if (fb) {
                  const size = new THREE.Vector3();
                  fb.getSize(size);
                  const dx = sd === "R" ? 0.020 - fb.min.x : -0.020 - fb.max.x;
                  fg.translate(dx, -((fb.min.y + fb.max.y) / 2) - size.y * 0.05, -((fb.min.z + fb.max.z) / 2));
                  fg.computeBoundingBox();
                }
                (sd === "R" ? footR : footL).add(footMesh);
              }

              // —— 手：Body 皮肤网格里的右前臂 + 右手五指；先把手指弯成环握，再烘焙 ——
              const curl = (name: string, rz: number) => {
                const b: any = findNode(fRoot, name);
                if (b) b.rotation.z += rz;
              };
              for (const fn of ["Index", "Middle", "Ring", "Little"]) {
                curl(`J_Bip_R_${fn}1`, -1.05);
                curl(`J_Bip_R_${fn}2`, -1.0);
                curl(`J_Bip_R_${fn}3`, -0.55);
              }
              curl("J_Bip_R_Thumb1", -0.3);
              curl("J_Bip_R_Thumb2", -0.4);
              curl("J_Bip_R_Thumb3", -0.4);
              fRoot.updateMatrixWorld(true);
              const handMesh = bakeLimb(
                "Body_00_SKIN",
                /^J_Bip_R_(LowerArm|Hand|Index[123]|Middle[123]|Ring[123]|Little[123]|Thumb[123])$/,
                nudeF,
              );
              if (handMesh) {
                const hp = (nm: string) => {
                  const v = new THREE.Vector3();
                  (findNode(fRoot, nm) as any)?.getWorldPosition(v);
                  return v;
                };
                const elbowW = hp("J_Bip_R_LowerArm");
                const wristW = hp("J_Bip_R_Hand");
                const kn = ["Index1", "Middle1", "Ring1", "Little1"].map((s) => hp(`J_Bip_R_${s}`));
                const tips = ["Index3", "Middle3", "Ring3", "Little3"].map((s) => hp(`J_Bip_R_${s}`));
                const meanOf = (arr: import("three").Vector3[]) => arr.reduce((acc, p) => acc.add(p), new THREE.Vector3()).multiplyScalar(1 / arr.length);
                const knMean = meanOf(kn);
                const tipMean = meanOf(tips);
                const armDir = wristW.clone().sub(elbowW).normalize();
                const gRaw = kn[3].clone().sub(kn[0]).normalize();
                const gAxis = gRaw.clone().addScaledVector(armDir, -gRaw.dot(armDir)).normalize();
                const aAxis = armDir.clone().addScaledVector(gAxis, -armDir.dot(gAxis)).normalize();
                const S = new THREE.Matrix4().makeBasis(gAxis, aAxis, new THREE.Vector3().crossVectors(gAxis, aAxis).normalize());
                const G = new THREE.Vector3(0, 0, 1);                         // 握持轴沿茎身 +Z
                const A = new THREE.Vector3(-1, 0.14, 0.06).normalize();      // 小臂从画右探入、指向茎身
                const N = new THREE.Vector3().crossVectors(G, A).normalize();
                const T = new THREE.Matrix4().makeBasis(G, A, N);
                const Rm = T.clone().multiply(S.clone().transpose());
                const palmDir = tipMean.clone().sub(knMean).normalize();
                const gripWorld = knMean.clone().addScaledVector(palmDir, 0.022);
                const hg: any = handMesh.geometry;
                hg.applyMatrix4(Rm);
                const gripRot = gripWorld.clone().applyMatrix4(Rm);
                hg.translate(-gripRot.x, -gripRot.y, -gripRot.z);
                realHand.add(handMesh);
              }
              limbBuilt = true;
            } catch {
              /* 女偶资源缺失时仅不显示接触肢体，不影响主场景 */
            }
          })();
        };

        // 缓存关键骨骼引用，避免每帧 traverse 全树
        const boneChest = findNode(root, isPink ? "J_Bip_C_Chest" : "spine_02");
        const boneHips = findNode(root, isPink ? "J_Bip_C_Hips" : "pelvis");
        const analAnchor = isPink ? findNode(root, "AnalAnchor") : undefined;
        const boneNeck = findNode(root, isPink ? "J_Bip_C_Neck" : "neck_01");
        const boneHead = findNode(root, isPink ? "J_Bip_C_Head" : "head");
        const boneHandL = findNode(root, isPink ? "J_Bip_L_Hand" : "hand_l");
        const boneHandR = findNode(root, isPink ? "J_Bip_R_Hand" : "hand_r");
        const boneFootL = findNode(root, isPink ? "J_Bip_L_Foot" : "foot_l");
        const boneFootR = findNode(root, isPink ? "J_Bip_R_Foot" : "foot_r");

        // 计算骨骼在静息态下相对于 root 的反向校正四元数：
        // 女偶 VRoid 的 J_Bip_C_Head 静息态绕 X 轴旋转 -89.4°（localY 指向脑后、localZ 指向头顶）；
        // 乘以 headBindCorr 后，道具始终处于标准「+X右 / +Y上 / +Z前」坐标系且 100% 跟随真实头部转动。
        root.updateMatrixWorld(true);
        const qRootInv = new THREE.Quaternion();
        const qBindTmp = new THREE.Quaternion();
        root.getWorldQuaternion(qRootInv);
        qRootInv.invert();
        const headBindCorr = new THREE.Quaternion();
        if (boneHead) {
          boneHead.getWorldQuaternion(qBindTmp);
          headBindCorr.copy(qRootInv).multiply(qBindTmp).invert();
        }
        const hipsBindCorr = new THREE.Quaternion();
        if (boneHips) {
          boneHips.getWorldQuaternion(qBindTmp);
          hipsBindCorr.copy(qRootInv).multiply(qBindTmp).invert();
        }
        const chestBindCorr = new THREE.Quaternion();
        if (boneChest) {
          boneChest.getWorldQuaternion(qBindTmp);
          chestBindCorr.copy(qRootInv).multiply(qBindTmp).invert();
        }
        const neckBindCorr = new THREE.Quaternion();
        if (boneNeck) {
          boneNeck.getWorldQuaternion(qBindTmp);
          neckBindCorr.copy(qRootInv).multiply(qBindTmp).invert();
        }
        const handLBindCorr = new THREE.Quaternion();
        const handRBindCorr = new THREE.Quaternion();
        if (boneHandL) { boneHandL.getWorldQuaternion(qBindTmp); handLBindCorr.copy(qRootInv).multiply(qBindTmp).invert(); }
        if (boneHandR) { boneHandR.getWorldQuaternion(qBindTmp); handRBindCorr.copy(qRootInv).multiply(qBindTmp).invert(); }
        const footLBindCorr = new THREE.Quaternion();
        const footRBindCorr = new THREE.Quaternion();
        if (boneFootL) { boneFootL.getWorldQuaternion(qBindTmp); footLBindCorr.copy(qRootInv).multiply(qBindTmp).invert(); }
        if (boneFootR) { boneFootR.getWorldQuaternion(qBindTmp); footRBindCorr.copy(qRootInv).multiply(qBindTmp).invert(); }

        const vA = new THREE.Vector3();
        const vB = new THREE.Vector3();
        const vMid = new THREE.Vector3();
        const vDir = new THREE.Vector3();
        const vOff = new THREE.Vector3();
        const qHead = new THREE.Quaternion();
        const qHips = new THREE.Quaternion();
        const qChest = new THREE.Quaternion();
        const qProp = new THREE.Quaternion();
        const qFix = new THREE.Quaternion();
        const eFix = new THREE.Euler();
        const UP_AXIS = new THREE.Vector3(0, 1, 0);
        const placeBridge = (mesh: import("three").Mesh, a: Vector3, b: Vector3) => {
          vMid.addVectors(a, b).multiplyScalar(0.5);
          vDir.subVectors(b, a);
          const len = vDir.length();
          if (len < 0.01) { mesh.visible = false; return; }
          mesh.visible = true;
          mesh.position.copy(vMid);
          mesh.scale.set(1, len, 1);
          mesh.quaternion.setFromUnitVectors(UP_AXIS, vDir.normalize());
        };
        const getBonePos = (bone: Object3D | undefined, out: Vector3): boolean => {
          if (!bone) return false;
          bone.getWorldPosition(out);
          return true;
        };
        const updateRestraintGear = (timeNow = 0, dt = 0.016) => {
          const rs = new Set(restraintsRef.current || []);
          const ins = insertablesRef.current || [];
          const rearIns = ins.filter((i) => i.where === "rear");
          const hasPlug = rearIns.some((i) => /塞|plug/i.test(String(i.name || "")));
          const beadItem = rearIns.find((i) => /珠|bead/i.test(String(i.name || "")));
          const hasBeads = Boolean(beadItem);
          const hasMouthBall = ins.some((i) => i.where === "mouth" && /球|gag/i.test(String(i.name || "")));

          const hasRope = rs.has("rope") || rs.has("bound");
          chestRope1.visible = hasRope;
          chestRope2.visible = hasRope;
          hipRope.visible = hasRope;
          if (hasRope) {
            if (boneChest && getBonePos(boneChest, vA)) {
              boneChest.getWorldQuaternion(qChest);
              qChest.multiply(chestBindCorr);
              vOff.set(0, isPink ? 0.068 : 0.04, isPink ? 0.037 : 0.0).applyQuaternion(qChest);
              chestRope1.position.copy(vA).add(vOff);
              chestRope1.quaternion.copy(qChest);
              vOff.set(0, isPink ? -0.050 : -0.05, isPink ? 0.018 : 0.0).applyQuaternion(qChest);
              chestRope2.position.copy(vA).add(vOff);
              chestRope2.quaternion.copy(qChest);
            }
            if (boneHips && getBonePos(boneHips, vA)) {
              boneHips.getWorldQuaternion(qHips);
              qHips.multiply(hipsBindCorr);
              vOff.set(0, isPink ? -0.025 : 0, isPink ? -0.014 : 0).applyQuaternion(qHips);
              hipRope.position.copy(vA).add(vOff);
              hipRope.quaternion.copy(qHips);
            }
          }
          const hasCollar = rs.has("collar") || rs.has("leash");
          collarRing.visible = hasCollar;
          if (hasCollar && boneNeck && getBonePos(boneNeck, vA)) {
            boneNeck.getWorldQuaternion(qProp);
            qProp.multiply(neckBindCorr);
            vOff.set(0, 0.01, isPink ? 0.004 : 0).applyQuaternion(qProp);
            collarRing.position.copy(vA).add(vOff);
            collarRing.quaternion.copy(qProp);
          }
          if (rs.has("leash") && getBonePos(boneNeck, vA)) {
            vB.set(vA.x + 0.28, 0.04, vA.z + 0.36);
            placeBridge(leashLine, vA, vB);
          } else leashLine.visible = false;

          // v3.96：眼罩 & 口球统一跟随「校正后的头骨世界四元数」，Y 偏移严格错开（净空≥1.0cm / 鼻梁≥3.0cm），互不遮挡
          blindfoldBand.visible = rs.has("blindfold");
          gagGroup.visible = rs.has("gag") || hasMouthBall;
          if ((blindfoldBand.visible || gagGroup.visible) && boneHead && getBonePos(boneHead, vA)) {
            boneHead.getWorldQuaternion(qHead);
            qHead.multiply(headBindCorr);
            if (blindfoldBand.visible) {
              // 女偶 J_Adj_FaceEye 位于 dy=+0.0595；男偶 Face 位于 dy=+0.110
              const bfY = isPink ? 0.062 : 0.110;
              const bfZ = isPink ? 0.002 : 0.006;
              const bfScale = isPink ? 1 : 1.08;
              vOff.set(0, bfY, bfZ).applyQuaternion(qHead);
              blindfoldBand.position.copy(vA).add(vOff);
              blindfoldBand.quaternion.copy(qHead);
              blindfoldBand.scale.setScalar(bfScale);
            }
            if (gagGroup.visible) {
              // 女偶嘴唇位于 dy=+0.004（球半径 0.020 → 上缘 +0.024），与眼罩下缘(+0.039)净空 1.5cm
              const gagY = isPink ? 0.005 : 0.032;
              const gagZ = isPink ? 0.000 : 0.006;
              const gagScale = isPink ? 1 : 1.06;
              vOff.set(0, gagY, gagZ).applyQuaternion(qHead);
              gagGroup.position.copy(vA).add(vOff);
              gagGroup.quaternion.copy(qHead);
              gagGroup.scale.setScalar(gagScale);
            }
          }

          // v3.96：臀后肛塞与拉珠随「校正后的臀骨世界旋转」与高潮脉冲微微跟随
          analPlug.visible = hasPlug;
          analBeads.visible = hasBeads;
          if ((hasPlug || hasBeads) && boneHips && getBonePos(boneHips, vA)) {
            boneHips.getWorldQuaternion(qHips);
            qHips.multiply(hipsBindCorr);
            const prKind = pulseRef.current.kind;
            const swingAmp = prKind === "climax" ? 0.22 : prKind === "shiver" ? 0.14 : fearRef.current >= 55 ? 0.08 : 0.025;
            // v3.99：女偶肛塞/拉珠直接锚定到 GLB 里的 AnalAnchor（新三维肛门正中心，随 Hips 骨骼运动）
            let anchored = false;
            if (isPink && analAnchor) {
              analAnchor.getWorldPosition(vB);
              anchored = true;
            }
            if (hasPlug) {
              // 老模型无 AnalAnchor 时退回相对 Hips 偏移；女偶新模型以肛门浮雕中心为插入点
              if (anchored) {
                analPlug.position.copy(vB);
              } else {
                vOff.set(0, isPink ? -0.068 : -0.092, isPink ? -0.078 : -0.092).applyQuaternion(qHips);
                analPlug.position.copy(vA).add(vOff);
              }
              eFix.set(-0.24, 0, 0);
              qFix.setFromEuler(eFix);
              analPlug.quaternion.copy(qHips).multiply(qFix);
            }
            if (hasBeads) {
              // 按 depth(1..5) 控制有几节埋在体内、几节露在外面（depth=1 露 5 颗，depth=5 仅露末端 1 颗与拉环）
              const rawDepth = Number(beadItem?.depth);
              const depth = Number.isFinite(rawDepth) ? Math.max(1, Math.min(5, Math.round(rawDepth))) : 1;
              const startVisibleIdx = Math.max(0, Math.min(beadMeshes.length - 1, depth - 1));
              for (let i = 0; i < beadMeshes.length; i++) {
                beadMeshes[i].visible = i >= startVisibleIdx;
                if (i > 0) beadStems[i - 1].visible = i >= startVisibleIdx;
              }
              if (anchored) {
                // 拉珠自肛口垂出；同时塞了肛塞时整体下移外移，错开尾饰底座
                vOff.set(0, hasPlug ? -0.026 : -0.004, hasPlug ? -0.014 : -0.006).applyQuaternion(qHips);
                analBeads.position.copy(vB).add(vOff);
              } else {
                // 同时塞了肛塞时微微错开高度与后移，避免新水蜜桃臀肉吞没底座
                const offsetY = (hasPlug ? (isPink ? -0.088 : -0.102) : (isPink ? -0.068 : -0.086)) + startVisibleIdx * 0.018;
                const offsetZ = (hasPlug ? (isPink ? -0.094 : -0.106) : (isPink ? -0.080 : -0.090)) + startVisibleIdx * 0.008;
                vOff.set(0, offsetY, offsetZ).applyQuaternion(qHips);
                analBeads.position.copy(vA).add(vOff);
              }
              analBeads.quaternion.copy(qHips);
              beadsSwing.rotation.z = Math.sin(timeNow * 14) * swingAmp;
              beadsSwing.rotation.x = Math.cos(timeNow * 9) * swingAmp * 0.45;
            }
          }

          // v3.96：男偶生殖器随性欲 arousal 平滑垂软/半勃/挺起增大一档（仅裸体可见）
          const showMaleOrgan = !isPink && wearRef.current === "undressed";
          maleOrganGroup.visible = showMaleOrgan;
          if (showMaleOrgan && boneHips && getBonePos(boneHips, vA)) {
            boneHips.getWorldQuaternion(qHips);
            qHips.multiply(hipsBindCorr);
            vOff.set(0, -0.024, 0.116).applyQuaternion(qHips);
            maleOrganGroup.position.copy(vA).add(vOff);
            maleOrganGroup.quaternion.copy(qHips);
            const targetArousal = Math.max(0, Math.min(100, Number(arousalRef.current) || 0));
            smoothArousal += (targetArousal - smoothArousal) * Math.min(1, dt * 6);
            const t = smoothArousal / 100;
            // 0→垂软(+76°、缩 0.62×)，0.5→半勃(+20°、0.96×)，1→挺起(-22°、增 1.30×)
            const pitch = 1.32 - t * 1.70 + (pulseRef.current.kind === "climax" ? Math.sin(timeNow * 22) * 0.14 : 0);
            const lenScale = 0.62 + t * 0.68;
            const girthScale = 0.90 + t * 0.30;
            shaftPivot.rotation.set(pitch, 0, 0);
            shaftPivot.scale.set(girthScale, girthScale, lenScale);
          }
          // 高潮射精 / 女性喷水粒子
          updateFluidFx(dt, timeNow);

          const hasWrist = rs.has("wrist") || rs.has("bound");
          const okWL = getBonePos(boneHandL, vA);
          const okWR = getBonePos(boneHandR, vB);
          wristCuffL.visible = hasWrist && okWL;
          wristCuffR.visible = hasWrist && okWR;
          if (hasWrist && okWL && boneHandL) {
            wristCuffL.position.copy(vA);
            boneHandL.getWorldQuaternion(qProp);
            qProp.multiply(handLBindCorr);
            wristCuffL.quaternion.copy(qProp);
          }
          if (hasWrist && okWR && boneHandR) {
            wristCuffR.position.copy(vB);
            boneHandR.getWorldQuaternion(qProp);
            qProp.multiply(handRBindCorr);
            wristCuffR.quaternion.copy(qProp);
          }
          if (hasWrist && okWL && okWR) placeBridge(wristLink, vA, vB);
          else wristLink.visible = false;

          const hasAnkle = rs.has("ankle") || rs.has("spreader");
          const okAL = getBonePos(boneFootL, vA);
          const okAR = getBonePos(boneFootR, vB);
          ankleCuffL.visible = hasAnkle && okAL;
          ankleCuffR.visible = hasAnkle && okAR;
          if (hasAnkle && okAL && boneFootL) {
            boneFootL.getWorldQuaternion(qProp);
            qProp.multiply(footLBindCorr);
            vOff.set(0, 0.055, isPink ? 0.014 : 0).applyQuaternion(qProp);
            ankleCuffL.position.copy(vA).add(vOff);
            ankleCuffL.quaternion.copy(qProp);
          }
          if (hasAnkle && okAR && boneFootR) {
            boneFootR.getWorldQuaternion(qProp);
            qProp.multiply(footRBindCorr);
            vOff.set(0, 0.055, isPink ? 0.014 : 0).applyQuaternion(qProp);
            ankleCuffR.position.copy(vB).add(vOff);
            ankleCuffR.quaternion.copy(qProp);
          }
          if (rs.has("spreader") && okAL && okAR) {
            placeBridge(spreaderBar, new THREE.Vector3(vA.x, vA.y + 0.06, vA.z), new THREE.Vector3(vB.x, vB.y + 0.06, vB.z));
            ankleRope.visible = false;
          } else if (rs.has("ankle") && okAL && okAR) {
            placeBridge(ankleRope, new THREE.Vector3(vA.x, vA.y + 0.06, vA.z), new THREE.Vector3(vB.x, vB.y + 0.06, vB.z));
            spreaderBar.visible = false;
          } else {
            spreaderBar.visible = false;
            ankleRope.visible = false;
          }

          if (rs.has("suspension") && okWL && okWR) {
            const topY = 2.02;
            getBonePos(boneHandL, vA);
            getBonePos(boneHandR, vB);
            placeBridge(suspLineL, vA, new THREE.Vector3(vA.x, topY, vA.z));
            placeBridge(suspLineR, vB, new THREE.Vector3(vB.x, topY, vB.z));
          } else {
            suspLineL.visible = false;
            suspLineR.visible = false;
          }
        };

        // ── 伤残/断肢骨骼缩放（合入 LimbFigure 语义）──
        const applyWoundBones = () => {
          const map = new Map((woundsRef.current || []).map((w) => [w.part, w]));
          const scaleBone = (name: string, s: number) => {
            const b = findNode(root, name);
            if (b) b.scale.setScalar(s);
          };
          const joint = (prefix: "L" | "R", arm: boolean, part: string, distalPart: string) => {
            const main = map.get(part);
            const distal = map.get(distalPart);
            const upper = isPink ? `J_Bip_${prefix}_${arm ? "UpperArm" : "UpperLeg"}` : `${arm ? "upperarm" : "thigh"}_${prefix.toLowerCase()}`;
            const lower = isPink ? `J_Bip_${prefix}_${arm ? "LowerArm" : "LowerLeg"}` : `${arm ? "lowerarm" : "calf"}_${prefix.toLowerCase()}`;
            const handOrFoot = isPink ? `J_Bip_${prefix}_${arm ? "Hand" : "Foot"}` : `${arm ? "hand" : "foot"}_${prefix.toLowerCase()}`;
            scaleBone(upper, 1);
            scaleBone(lower, 1);
            scaleBone(handOrFoot, 1);
            if (main?.kind === "sever") scaleBone(upper, 0.001);
            else if (distal?.kind === "sever") scaleBone(handOrFoot, 0.001);
            else if (main?.kind === "cripple" || distal?.kind === "cripple") scaleBone(lower, 0.74);
          };
          joint("L", true, "leftArm", "leftHand");
          joint("R", true, "rightArm", "rightHand");
          joint("L", false, "leftLeg", "leftFoot");
          joint("R", false, "rightLeg", "rightFoot");
        };
        const pelvisNode = findNode(root, isPink ? "J_Bip_C_Hips" : "pelvis");
        const pelvisPos = new THREE.Vector3();

        const mixer: AnimationMixer = new THREE.AnimationMixer(root);
        const actions = new Map<string, AnimationAction>();
        for (const clip of gltf.animations) {
          // 男偶剥离 .scale 轨道，避免 Idle_Loop 等动作每帧把伤残/断肢骨骼缩放拉回 1
          const safeClip = !isPink
            ? (() => {
                const tracks = clip.tracks.filter((t) => !t.name.endsWith(".scale"));
                return tracks.length === clip.tracks.length ? clip : new THREE.AnimationClip(clip.name, clip.duration, tracks);
              })()
            : clip;
          const action = mixer.clipAction(safeClip);
          action.setLoop(THREE.LoopRepeat, Infinity);
          actions.set(clip.name, action);
        }
        let current: AnimationAction | null = null;
        let currentClip = "Idle_Loop";
        const play = (name: DollAnim) => {
          if (isPink) {
            currentClip = name;
            return;
          }
          const next = actions.get(name);
          if (!next || next === current) return;
          next.reset();
          next.setEffectiveTimeScale(1);
          next.setEffectiveWeight(1);
          next.fadeIn(0.22).play();
          if (current) current.fadeOut(0.22);
          current = next;
          currentClip = name;
        };
        const initial = actions.get(animRef.current) || actions.get("Idle_Loop");
        if (initial) {
          initial.reset().setEffectiveWeight(1).play();
          current = initial;
          currentClip = initial.getClip().name;
        } else if (isPink) {
          currentClip = animRef.current;
        }

        type SkinMat = { map?: unknown; needsUpdate?: boolean };
        const skinMats: Array<{ mat: SkinMat; orig: unknown }> = [];
        const jadeFeetMats: Array<{ mat: SkinMat; orig: unknown }> = [];
        const shoeMeshes: Object3D[] = [];
        const footFillMeshes: Object3D[] = [];
        if (isPink) {
          // 新粉偶：GLTFLoader 把多材质网格拆成子 Mesh，按材质名收集皮肤 / 玉足 / 鞋
          root.traverse((o) => {
            const mm = o as Object3D & { material?: unknown };
            const mats = Array.isArray(mm.material) ? mm.material : mm.material ? [mm.material] : [];
            for (const raw of mats) {
              const mat = raw as SkinMat & { name?: string };
              const nm = mat.name || "";
              if (nm.includes("Body_00_SKIN") && !skinMats.some((x) => x.mat === mat)) skinMats.push({ mat, orig: mat.map });
              if (nm.includes("JadeFeet_SKIN") && !jadeFeetMats.some((x) => x.mat === mat)) jadeFeetMats.push({ mat, orig: mat.map });
              if (nm.includes("Shoes_01_CLOTH") && !shoeMeshes.includes(o)) shoeMeshes.push(o);
              // v23: 穿鞋时的原脚/脚踝填充（原 VRoid 脚，与鞋 100% 适配）；裸足时隐藏，改显 JadeFeet
              if (nm.includes("FootFill_SKIN")) {
                if (!footFillMeshes.includes(o)) footFillMeshes.push(o);
                if (!skinMats.some((x) => x.mat === mat)) skinMats.push({ mat, orig: mat.map });
              }
            }
          });
        } else {
          for (const nodeName of ["doll.body", "doll.head"]) {
            const node = findNode(root, nodeName) as (Object3D & { material?: unknown }) | undefined;
            const mats = node && Array.isArray(node.material) ? node.material : node && node.material ? [node.material] : [];
            for (const m of mats) {
              if (!skinMats.some((x) => x.mat === m)) skinMats.push({ mat: m as SkinMat, orig: (m as SkinMat).map });
            }
          }
        }
        const applyNudeSkin = (on: boolean) => {
          for (const { mat, orig } of skinMats) {
            const next = on && nudeTex ? nudeTex : orig;
            if (mat.map !== next) {
              mat.map = next;
              mat.needsUpdate = true;
            }
          }
        };
        const applyHosierySkin = (style: HosieryStyle) => {
          // v3：小腿(Body_00_SKIN) 与玉足(JadeFeet_SKIN) 同步切换知识库黑丝 / 白短袜 / 赤足贴图，绝不露馅光脚
          const bodyNext = style === "stockings" && stkBodyTex
            ? stkBodyTex
            : style === "socks" && sckBodyTex
              ? sckBodyTex
              : nudeTex;
          const feetNext = style === "stockings" && stkFeetTex
            ? stkFeetTex
            : style === "socks" && sckFeetTex
              ? sckFeetTex
              : null;
          for (const { mat, orig } of skinMats) {
            const next = style === "none" ? (nudeTex || orig) : (bodyNext || orig);
            if (mat.map !== next) { mat.map = next; mat.needsUpdate = true; }
          }
          for (const { mat, orig } of jadeFeetMats) {
            const next = feetNext || orig;
            if (mat.map !== next) { mat.map = next; mat.needsUpdate = true; }
          }
        };

        const applyPinkLayers = (next: PinkShowcaseLayers) => {
          const toggle = (name: string, on: boolean) => {
            const node = findNode(root, name);
            if (node) node.visible = on;
          };
          toggle("Puffer", next.puffer);
          toggle("Cardigan", next.cardigan);
          toggle("Skirt", next.skirt);
          toggle("Choker", next.choker);
          const clipNode = findNode(root, "ClawClip");
          if (clipNode) clipNode.visible = true;
          for (const o of shoeMeshes) o.visible = next.shoes;
          for (const o of footFillMeshes) o.visible = next.shoes;
          toggle("JadeFeet", !next.shoes);
          toggle("JadeFeetNails", !next.shoes);
          if (jewelry) jewelry.visible = next.accessory;
          if (femVer === "v3") applyHosierySkin(effectiveHosieryRef.current);
          else applyNudeSkin(!next.hosiery);
        };

        const applyWear = (state: WearState) => {
          if (isPink) {
            // 粉色女偶不再用本组件的三档开关：衣层由妆阁 attire.worn 逐槽推导（见 pinkLayersFromAttire）
            applyPinkLayers(layersRef.current);
            return;
          }
          const body = findNode(root, "doll.body");
          const head = findNode(root, "doll.head");
          const hair = findNode(root, "doll.hair");
          const vulva = findNode(root, "doll.vulva");
          applyNudeSkin(state === "undressed");
          if (state === "undressed") {
            if (body) body.visible = true;
            if (head) head.visible = false;
            if (hair) hair.visible = true;
            if (vulva) vulva.visible = true;
            for (const n of ALL_OUTFIT) {
              const node = findNode(root, n);
              if (node) node.visible = false;
            }
            return;
          }
          if (body) body.visible = false;
          if (head) head.visible = true;
          if (hair) hair.visible = state === "unstrapped";
          if (vulva) vulva.visible = false;
          const unstrapped = state === "unstrapped";
          for (const n of ALL_OUTFIT) {
            const node = findNode(root, n);
            if (node) node.visible = !(unstrapped && ACCESSORY.has(n));
          }
        };
        if (isPink) applyPinkLayers(layersRef.current);
        else applyWear(wearRef.current);

        let targetYaw = sideRef.current === "back" ? Math.PI : 0;
        const setYaw = (yaw: number) => { targetYaw = yaw; };
        if (sideRef.current === "back") root.rotation.y = Math.PI;

        let dragging = false;
        let lastX = 0;
        const onDown = (e: PointerEvent) => {
          dragging = true;
          lastX = e.clientX;
          dom.style.cursor = "grabbing";
          try { dom.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
        };
        const onMove = (e: PointerEvent) => {
          if (!dragging) return;
          targetYaw += (e.clientX - lastX) * 0.012;
          lastX = e.clientX;
        };
        const onUp = (e: PointerEvent) => {
          if (!dragging) return;
          dragging = false;
          dom.style.cursor = "grab";
          try { dom.releasePointerCapture(e.pointerId); } catch { /* 忽略 */ }
        };
        dom.style.cursor = "grab";
        dom.style.touchAction = "pan-y";
        const resetView = () => {
          camZoom = 1;
          camTarget.copy(camBaseTarget);
          applyCamZoom();
        };
        const zoomFoot = () => {
          // 足部特写：注视点移到脚踝/脚背（x=0,y≈0.105），放大到看清鞋袜与脚踝衔接
          camTarget.set(0, 0.105, 0.02);
          camZoom = 5.2;
          applyCamZoom();
        };
        const onWheel = (e: WheelEvent) => {
          e.preventDefault();
          e.stopPropagation();
          const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1;
          const next = Math.max(0.55, Math.min(6.5, camZoom * Math.exp(-e.deltaY * unit * 0.0014)));
          if (next === camZoom) return;
          const rect = dom.getBoundingClientRect();
          const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
          const ny = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
          // 光标射线与"过注视点、垂直视轴"的平面求交；放大时注视点向该点移动，使光标下的部位留在光标下
          camera.updateMatrixWorld();
          const dir = camTarget.clone().sub(camera.position);
          const dist = dir.length();
          if (dist > 1e-4) {
            const n = dir.clone().normalize();
            const ray = new THREE.Vector3(nx, ny, 0.5).unproject(camera).sub(camera.position).normalize();
            const denom = ray.dot(n);
            if (Math.abs(denom) > 1e-5) {
              const hit = camera.position.clone().addScaledVector(ray, dist / denom);
              const f = next / camZoom;
              if (f > 1) {
                camTarget.addScaledVector(hit.clone().sub(camTarget), 1 - 1 / f);
                camTarget.x = Math.max(-0.55, Math.min(0.55, camTarget.x));
                camTarget.y = Math.max(0.02, Math.min(1.6, camTarget.y));
                camTarget.z = Math.max(-0.2, Math.min(0.3, camTarget.z));
              } else if (next <= 1.0001) {
                camTarget.lerp(camBaseTarget, 0.35);
              }
            }
          }
          camZoom = next;
          applyCamZoom();
        };
        const onDblClick = (e: MouseEvent) => {
          e.preventDefault();
          resetView();
        };
        applyCamZoom();
        dom.addEventListener("pointerdown", onDown);
        dom.addEventListener("pointermove", onMove);
        dom.addEventListener("pointerup", onUp);
        dom.addEventListener("pointercancel", onUp);
        dom.addEventListener("wheel", onWheel, { passive: false });
        dom.addEventListener("dblclick", onDblClick);

        const resize = () => {
          const w = mount.clientWidth;
          const h = mount.clientHeight;
          if (!w || !h) return;
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        };
        const ro = new ResizeObserver(resize);
        ro.observe(mount);
        resize();

        let onScreen = true;
        const io = new IntersectionObserver((entries) => {
          onScreen = entries[0] ? entries[0].isIntersecting : true;
        }, { threshold: 0.02 });
        io.observe(mount);

        const clock = new THREE.Clock();
        let poseTime = 0;
        let raf = 0;
        const tick = () => {
          raf = requestAnimationFrame(tick);
          const dt = Math.min(clock.getDelta(), 0.05);
          if (!onScreen) return;
          poseTime += dt;
          // v3.90：暗牢火把自然微闪（增强冷石光影呼吸感）
          if (dungeonTorch) {
            dungeonTorch.intensity = 4.05 + 0.36 * Math.sin(poseTime * 6.3) + 0.18 * Math.sin(poseTime * 11.7);
          }
          // v3.90：肤色潮红 + 汗光反光（直接操作缓存数组，零每帧遍历）
          const flushBoost = pulseRef.current.kind === "climax" ? 0.16 : pulseRef.current.kind === "shiver" ? 0.07 : fearRef.current >= 55 ? 0.05 : 0;
          const sweatActive = flushBoost > 0 || (restraintsRef.current || []).length >= 2;
          for (const m of skinMaterials) {
            if (m.emissive) {
              if (flushBoost > 0) m.emissive.setRGB(flushBoost, flushBoost * 0.28, flushBoost * 0.26);
              else m.emissive.setRGB(0, 0, 0);
            }
            if (typeof m.roughness === "number") m.roughness = sweatActive ? 0.42 : 0.62;
          }
          const diff = targetYaw - root.rotation.y;
          root.rotation.y += diff * Math.min(1, dt * 10);
          mixer.update(dt);
          if (isPink) {
            applyFemalePose(poseTime, currentClip);
            const prKind = pulseRef.current.kind;
            const rsNow = restraintsRef.current || [];
            const fearNow = Number(fearRef.current) || 0;
            const moodNow: DollMood =
              prKind === "climax" ? "climax"
                : prKind === "hit" ? "fear"
                  : fearNow >= 55 ? "fear"
                    : prKind === "shiver" || rsNow.length >= 2 || (insertablesRef.current || []).length > 0 ? "aroused"
                      : layersRef.current.nude ? "shy"
                        : "calm";
            exprDriver?.update(dt, poseTime, moodNow);
            applyWoundBones();
            root.updateMatrixWorld(true);
            updateRestraintGear(poseTime, dt);
            if (jewelry?.visible && !isDungeon) for (const fn of jewelryFns) fn();
            if (boothPulse.length) {
              const pulse = 1 + 0.012 * Math.sin(poseTime * 1.6);
              for (const halo of boothPulse) halo.scale.set(pulse, pulse, 1);
            }
            if (sparkle && !isDungeon) {
              sparkle.rotation.y = poseTime * 0.14;
              sparkle.position.y = 0.03 * Math.sin(poseTime * 0.7);
            }
} else {
 applyMalePose(poseTime, currentClip);
 applyWoundBones();
 root.updateMatrixWorld(true);
 updateRestraintGear(poseTime, dt);
}
          // v3.103.3：女施主手 / 足 → 短时脉冲（每次动作只出现 ~1.6s 就收，不常驻）；足交改为双足左右虚夹、上下交错搓动
          {
            const cm = contactRef.current.kind;
            const ckey = contactRef.current.key;
            if (ckey !== contactShowKey) { contactShowKey = ckey; contactShownAt = poseTime; }
            const cAge = poseTime - contactShownAt;
            const organUp = !isPink && maleOrganGroup.visible && wearRef.current === "undressed";
            if (organUp) startLimbAssets(); // 男偶裸体一出现就在后台预载女偶手/足部件，避免第一次动作的脉冲被加载耗时吃掉
            const wantContact = organUp && cm !== "none" && cAge < 1.6;
            contactRig.visible = wantContact && limbBuilt;
            if (wantContact && limbBuilt) {
              contactRig.position.copy(maleOrganGroup.position);
              contactRig.quaternion.copy(maleOrganGroup.quaternion);
              realFoot.visible = cm === "foot" && realFoot.children.length > 0;
              realHand.visible = cm === "hand" && realHand.children.length > 0;
              const lenNow = Math.max(0.5, Math.min(1.5, shaftPivot.scale.z || 1));
              const zGrip = 0.068 * lenNow;
              if (cm === "foot") {
                const beat = Math.sin(cAge * 11.0);
                const beat2 = Math.sin(cAge * 11.0 + 0.9);
                realFoot.position.set(0, 0.004 * beat, zGrip + 0.012 + 0.040 * Math.sin(cAge * 6.6) * lenNow);
                // 双足绕茎轴各转向镜头 ~29°，脚底相对虚夹；左右轻微交错搓动
                footR.rotation.set(0.05 * beat, 0.50 + 0.05 * Math.sin(cAge * 4.2), 0.05 + 0.06 * beat);
                footL.rotation.set(0.05 * beat2, -(0.50 + 0.05 * Math.sin(cAge * 4.2 + 0.8)), -(0.05 + 0.06 * beat2));
                footR.position.set(0, 0.008 * Math.sin(cAge * 11.0), 0.010 * beat);
                footL.position.set(0, -0.008 * Math.sin(cAge * 11.0), -0.010 * beat);
              } else {
                const beat = Math.sin(cAge * 11.0);
                realHand.position.set(0.004 + 0.006 * Math.sin(cAge * 11.0 + 1), 0.002, zGrip + 0.048 * beat * lenNow);
                realHand.rotation.set(0.10 * beat, 0.0, 0.10 + 0.05 * Math.sin(cAge * 11.0));
              }
            }
          }
          // v3.103.3：被插入（仅女偶裸体）→ 穴口 / 后门挂一枚独立的肉棒模块，脉冲期间 ~1.9s 短促抽插
          {
            const pk = penetrateRef.current.kind;
            const pkey = penetrateRef.current.key;
            if (pkey !== penShowKey) { penShowKey = pkey; penShownAt = poseTime; }
            const pAge = poseTime - penShownAt;
            const showIns = isPink && pk !== "none" && wearRef.current === "undressed" && pAge < 1.9 && !!boneHips && getBonePos(boneHips, vA);
            insertRig.visible = showIns;
            if (showIns) {
              boneHips!.getWorldQuaternion(qHips);
              qHips.multiply(hipsBindCorr);
              const thrust = Math.sin(pAge * 17.0);
              // 真实插入体位：肉棒「根与阴囊」留在体外，茎身沿穴道口斜着没入体内，只在穴口进出——不再把整根贴在耻骨表面或穿出别的皮肤
              if (pk === "anus" && analAnchor) {
                // 后穴：用 GLB 的 AnalAnchor 作肛口；肉棒从身后沿「向前微上」的方向插进去（背面视角可见）。根囊在肛口外 1.6cm
                analAnchor.getWorldPosition(vB);
                qProp.setFromEuler(new THREE.Euler(-0.30, 0, 0));
                const qTip = qHips.clone().multiply(qProp);
                const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(qTip);
                insertRig.position.copy(vB).addScaledVector(dir, -0.016);
                insertRig.quaternion.copy(qTip);
              } else if (pk === "anus") {
                vOff.set(0, -0.043, -0.091).applyQuaternion(qHips);
                insertRig.position.copy(vA).add(vOff);
                qProp.setFromEuler(new THREE.Euler(-0.30, 0, 0));
                insertRig.quaternion.copy(qHips).multiply(qProp);
              } else {
                // 前穴：女偶髋骨实测 hips=(0,0.942,±0.004)、AnalAnchor=(0,0.899,∓0.071)；
                // 穴口取髋下 0.070 / 向前 0.056，根囊点再沿外法线退 1.6cm → 髋系偏移 (0,-0.078,+0.070)
                vOff.set(0, -0.078, 0.070).applyQuaternion(qHips);
                insertRig.position.copy(vA).add(vOff);
                // 茎尖朝「向上、向后（体内）」：Euler(-0.55, π, 0) → 局部 +Z 指向 (0, +0.52, -0.85)
                qProp.setFromEuler(new THREE.Euler(-0.55, Math.PI, 0));
                insertRig.quaternion.copy(qHips).multiply(qProp);
              }
              // 茎身 + 龟头沿插入轴小幅抽送（±0.6cm）：整根都在轴线上，龟头留在体内由身体表面遮挡，抽送时才露出多一点
              insPivot.position.set(0, 0, -0.040 + 0.006 * thrust);
            }
          }
          const sitting = currentClip === "Sitting_Idle_Loop" || poseRef.current === "sit";
          stool.visible = sitting;
          if (sitting && pelvisNode) {
            pelvisNode.getWorldPosition(pelvisPos);
            const topY = Math.max(0.2, pelvisPos.y - 0.065);
            stool.position.set(pelvisPos.x, topY, pelvisPos.z);
            const legH = Math.max(0.08, topY - 0.05);
            for (const leg of stoolLegs) {
              leg.scale.y = legH;
              leg.position.y = -0.05 - legH / 2;
            }
          }
          renderer.render(scene, camera);
        };
        tick();

        apiRef.current = { play, applyWear, applyPinkLayers, setYaw, zoomFoot, resetView };
        if (!disposed) {
          setNudeReady(Boolean(nudeTex));
          setLoading(false);
        }

        cleanup = () => {
          cancelAnimationFrame(raf);
          ro.disconnect();
          io.disconnect();
          dom.removeEventListener("pointerdown", onDown);
          dom.removeEventListener("pointermove", onMove);
          dom.removeEventListener("pointerup", onUp);
          dom.removeEventListener("pointercancel", onUp);
          dom.removeEventListener("wheel", onWheel);
          dom.removeEventListener("dblclick", onDblClick);
          mixer.stopAllAction();
          scene.traverse((o) => {
            const mesh = o as Object3D & { geometry?: { dispose: () => void }; material?: unknown };
            if (mesh.geometry) mesh.geometry.dispose();
            const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
            for (const m of mats) {
              const mat = m as { dispose?: () => void; [k: string]: unknown };
              for (const v of Object.values(mat)) {
                if (v && typeof v === "object" && (v as { isTexture?: boolean }).isTexture) {
                  (v as { dispose: () => void }).dispose();
                }
              }
              if (mat.dispose) mat.dispose();
            }
          });
          shadow.geometry.dispose();
          (shadow.material as { dispose?: () => void }).dispose?.();
          nudeTex?.dispose();
          stkBodyTex?.dispose();
          stkFeetTex?.dispose();
          sckBodyTex?.dispose();
          sckFeetTex?.dispose();
          animeLook?.dispose();
          renderer.dispose();
          dom.remove();
          apiRef.current = null;
        };
      } catch (e) {
        console.warn("[Doll3D] 布偶载入失败", e);
        if (!disposed) {
          setLoading(false);
          setFailed(true);
        }
      }
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, [gender, retry, showcase, stage]);

  useEffect(() => {
    apiRef.current?.play(anim);
  }, [anim]);

  useEffect(() => {
    apiRef.current?.applyWear(wear);
  }, [wear]);

  useEffect(() => {
    if (gender === "female") apiRef.current?.applyPinkLayers(layersRef.current);
  }, [gender, layersKey]);

  useEffect(() => {
    apiRef.current?.setYaw(side === "back" ? Math.PI : 0);
  }, [side]);

  const isFemale = gender === "female";
  const pinkWorn = PINK_LAYER_OPTIONS.filter((l) => layers[l.id]).map((l) => l.id).join(",");

  return (
    <div
      className={`at-d3${stage === "dungeon" ? " is-dungeon" : ""}`}
      data-gender={gender}
      data-stage={stage}
      data-pose={pose || "stand"}
      data-restraints={(restraints || []).join(",")}
      data-insertables={(insertables || []).map((i) => `${i.where}:${i.name}${i.depth ? `#${i.depth}` : ""}`).join(",")}
      data-arousal={Math.max(0, Math.min(100, Math.round(Number(arousal) || 0)))}
      data-doll-ready={!loading && !failed ? "1" : "0"}
      data-nude-ready={nudeReady ? "1" : "0"}
      data-showcase={isFemale && showcase && stage !== "dungeon" ? "1" : "0"}
      data-pink-nude={isFemale ? (layers.nude ? "1" : "0") : undefined}
      data-pink-worn={isFemale ? pinkWorn : undefined}
      data-pink-hosiery={isFemale ? effectiveHosiery : undefined}
      data-pink-accessory={isFemale ? (layers.accessory ? "1" : "0") : undefined}
    >
      <div
        className="at-d3-stage"
        ref={mountRef}
        title="拖动转身 · 滚轮放大缩小 · 双击复位"
        data-action={anim}
        data-wear={isFemale ? (layers.nude ? "undressed" : "dressed") : wear}
        data-side={side}
        data-prop={anim === "Sitting_Idle_Loop" || pose === "sit" ? "stool" : "none"}
        data-nude-ready={nudeReady ? "1" : "0"}
        data-ready={!loading && !failed ? "1" : "0"}
      >
        {loading && !failed && <div className="at-d3-hint" role="status">{stage === "dungeon" ? "火光渐明…" : "正在更衣…"}</div>}
        {failed && (
          <button type="button" className="at-d3-retry" onClick={() => setRetry((n) => n + 1)}>
            布偶没载入 · 重试
          </button>
        )}
        {!failed && (
          <>
            <div className="at-d3-zoomtip" aria-hidden="true">滚轮按光标放大 · 双击复位</div>
            <div className="at-d3-viewbtns" role="group" aria-label="布偶视角">
              <button type="button" className="at-d3-viewbtn" data-doll-view="foot" onClick={() => apiRef.current?.zoomFoot()}>足部放大</button>
              <button type="button" className="at-d3-viewbtn" data-doll-view="reset" onClick={() => apiRef.current?.resetView()}>整体复位</button>
            </div>
          </>
        )}
        {isFemale && !loading && !failed && stage !== "dungeon" && (
          <>
            <div className="at-d3-badge" aria-hidden="true">
              <b>PINK CLAW</b>
              <span>{layers.nude ? "展位 · 素体" : `展位 · 还穿 ${layers.onCount}/5 层`}</span>
            </div>
            <div className="at-d3-layers" role="status" aria-label="粉偶衣层联动">
              {PINK_LAYER_OPTIONS.map((l) => (
                <span key={l.id} className={`at-d3-layer${layers[l.id] ? " is-on" : ""}`} data-pink-layer={l.id} data-on={layers[l.id] ? "1" : "0"}>
                  {l.label}
                </span>
              ))}
            </div>
          </>
        )}
      </div>
      {!hideControls && (
        <>
          <div className="at-d3-bar">
            <div className="bm-seg at-side at-d3-seg" role="group" aria-label="布偶动作">
              {ANIM_OPTIONS.map((a) => (
                <button key={a.id} type="button" data-doll-action={a.id} title={a.hint} aria-pressed={anim === a.id} className={anim === a.id ? "is-on" : ""} onClick={() => setAnim(a.id)}>
                  {a.label}
                </button>
              ))}
            </div>
            {isFemale && (
              <div className="bm-seg at-side at-d3-seg" role="group" aria-label="占位腿袜切换" style={{ marginLeft: 8 }}>
                {([["none", "赤足"], ["stockings", "黑丝"], ["socks", "白短袜"]] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    data-hosiery-opt={id}
                    aria-pressed={effectiveHosiery === id}
                    className={effectiveHosiery === id ? "is-on" : ""}
                    onClick={() => setHosieryOverride((cur) => (cur === id ? null : id))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {isFemale && <p className="at-d3-linked-note">和衣装槽位联动：在左右栏逐件「松 / 半褪 / 脱」，外披→上衣→下裳→鞋袜一层层脱到一件不剩，才是素体。也可点右侧「赤足 / 黑丝 / 白短袜」快速预览知识库占位腿袜。</p>}
        </>
      )}
    </div>
  );
}
