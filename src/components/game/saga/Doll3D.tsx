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
import { PINK_LAYER_OPTIONS, pinkLayersFromAttire, type DollAttireLike, type PinkShowcaseLayers } from "@/core/game/pink-layers";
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
  wounds = [],
  fearLevel = 0,
  hideControls = false,
  reactionPulse = "none",
  pulseKey = 0,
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
  /** 伤残/断肢列表（同 LimbFigure 语义） */
  wounds?: Array<{ part: string; kind: string }>;
  /** 恐惧值 0–100：≥55 轻颤、≥75 急促发抖低头 */
  fearLevel?: number;
  /** 暗牢模式下隐藏日常「起舞/走走」控制条，保留纯净画面 */
  hideControls?: boolean;
  /** v3.89：瞬时反应动画信号（climax 高潮弓背微颤 / hit 受击回弹 / shiver 惊颤） */
  reactionPulse?: "none" | "climax" | "hit" | "shiver";
  pulseKey?: number;
}) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [anim, setAnim] = useState<DollAnim>(() => animForPose(pose));
  // v3.75.0：布偶只是素体人台，不穿任何衣装；衣装由妆阁的衣装槽位单独展示。
  const [wear, setWear] = useState<WearState>("undressed");
  const [nudeReady, setNudeReady] = useState(false);
  const layers = pinkLayersFromAttire(attire);
  const layersKey = `${+layers.puffer}${+layers.cardigan}${+layers.skirt}${+layers.shoes}${+layers.hosiery}${+layers.accessory}`;
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const poseRef = useRef<string>(pose || "stand");
  poseRef.current = pose || "stand";
  const restraintsRef = useRef<string[]>(restraints);
  restraintsRef.current = restraints;
  const woundsRef = useRef<Array<{ part: string; kind: string }>>(wounds);
  woundsRef.current = wounds;
  const fearRef = useRef<number>(fearLevel);
  fearRef.current = fearLevel;
  const pulseRef = useRef<{ kind: "none" | "climax" | "hit" | "shiver"; startAt: number; key: number }>({ kind: "none", startAt: -999, key: -1 });
  useEffect(() => {
    if (reactionPulse && reactionPulse !== "none" && pulseKey !== pulseRef.current.key) {
      pulseRef.current = { kind: reactionPulse, startAt: -1, key: pulseKey };
    }
  }, [reactionPulse, pulseKey]);
  const stageRef = useRef<"ward" | "dungeon">(stage);
  stageRef.current = stage;

  const apiRef = useRef<{
    play: (name: DollAnim) => void;
    applyWear: (next: WearState) => void;
    applyPinkLayers: (next: PinkShowcaseLayers) => void;
    setYaw: (yaw: number) => void;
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
        const [gltf, nudeLoad] = await Promise.all([
          loader.loadAsync(`/dolls/doll-${gender}.glb`),
          textureLoader.loadAsync(`/dolls/doll-${gender}-nude.png`).catch(() => null),
        ]);
        if (disposed) return;
        const nudeTex = nudeLoad;
        if (nudeTex) {
          // GLTF 贴图的 flipY 是 false；用 TextureLoader 单独载入的 PNG 必须对齐同样的 UV 方向
          nudeTex.flipY = false;
          nudeTex.colorSpace = THREE.SRGBColorSpace;
          nudeTex.needsUpdate = true;
        }

        const root = gltf.scene;
        // v3.90：初始化时缓存皮肤/身体材质，避免在 tick() 里每帧 traverse
        const skinMaterials: Array<{ emissive?: { setRGB: (r: number, g: number, b: number) => void }; roughness?: number }> = [];
        root.traverse((o) => {
          const mesh = o as Object3D & { isMesh?: boolean; castShadow: boolean; receiveShadow: boolean; frustumCulled: boolean; material?: unknown };
          if (mesh.isMesh) {
            mesh.castShadow = true;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              const mm = m as { type?: string; name?: string; emissive?: { setRGB: (r: number, g: number, b: number) => void }; roughness?: number } | undefined;
              if (!mm || mm.type !== "MeshStandardMaterial") continue;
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
            new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.75, depthWrite: false }),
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
          let armL = 72, armR = 72, elbowL = 12, elbowR = 12;
          let armSwingL = 0, armSwingR = 0, armRaiseR = 0;
          let legSwingL = 0, legSwingR = 0, kneeL = 5, kneeR = 5;
          let legSpreadL = 2.5, legSpreadR = -2.5;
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

        // ── 轻几何束缚道具组（实时挂接骨骼世界坐标，随动作与姿势走；v3.90 材质质感增强）──
        const ropeMat = new THREE.MeshStandardMaterial({ color: 0x9b2c24, roughness: 0.72, metalness: 0.08 });
        const leatherMat = new THREE.MeshStandardMaterial({ color: 0x1d1614, roughness: 0.42, metalness: 0.22 });
        const steelMat = new THREE.MeshStandardMaterial({ color: 0x908b85, roughness: 0.22, metalness: 0.9 });
        const gagMat = new THREE.MeshStandardMaterial({ color: 0x8f1f1c, roughness: 0.24, metalness: 0.14 });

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
        const chestRope1 = mkTorus(0.145, 0.011, ropeMat);
        const chestRope2 = mkTorus(0.135, 0.010, ropeMat);
        const hipRope = mkTorus(0.165, 0.011, ropeMat);
        const collarRing = mkTorus(0.068, 0.012, leatherMat);
        const leashLine = mkBridge(ropeMat, 0.008);
        const blindfoldBand = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.048, 0.12), leatherMat);
        const gagBall = new THREE.Mesh(new THREE.SphereGeometry(0.032, 16, 12), gagMat);
        const wristCuffL = mkTorus(0.036, 0.008, ropeMat);
        const wristCuffR = mkTorus(0.036, 0.008, ropeMat);
        const wristLink = mkBridge(ropeMat, 0.009);
        const ankleCuffL = mkTorus(0.042, 0.009, steelMat);
        const ankleCuffR = mkTorus(0.042, 0.009, steelMat);
        const spreaderBar = mkBridge(steelMat, 0.012);
        const ankleRope = mkBridge(ropeMat, 0.009);
        const suspLineL = mkBridge(ropeMat, 0.009);
        const suspLineR = mkBridge(ropeMat, 0.009);
        gearGroup.add(
          chestRope1, chestRope2, hipRope, collarRing, leashLine, blindfoldBand, gagBall,
          wristCuffL, wristCuffR, wristLink, ankleCuffL, ankleCuffR, spreaderBar, ankleRope,
          suspLineL, suspLineR,
        );

        const vA = new THREE.Vector3();
        const vB = new THREE.Vector3();
        const vMid = new THREE.Vector3();
        const vDir = new THREE.Vector3();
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
        const boneWorldPos = (femName: string, maleName: string, out: Vector3): boolean => {
          const n = findNode(root, isPink ? femName : maleName);
          if (!n) return false;
          n.getWorldPosition(out);
          return true;
        };
        const updateRestraintGear = () => {
          const rs = new Set(restraintsRef.current || []);
          const hasRope = rs.has("rope") || rs.has("bound");
          chestRope1.visible = hasRope;
          chestRope2.visible = hasRope;
          hipRope.visible = hasRope;
          if (hasRope) {
            if (boneWorldPos("J_Bip_C_Chest", "spine_02", vA)) {
              chestRope1.position.set(vA.x, vA.y + 0.04, vA.z);
              chestRope2.position.set(vA.x, vA.y - 0.05, vA.z);
            }
            if (boneWorldPos("J_Bip_C_Hips", "pelvis", vA)) hipRope.position.copy(vA);
          }
          const hasCollar = rs.has("collar") || rs.has("leash");
          collarRing.visible = hasCollar;
          if (hasCollar && boneWorldPos("J_Bip_C_Neck", "neck_01", vA)) {
            collarRing.position.set(vA.x, vA.y + 0.01, vA.z);
          }
          if (rs.has("leash") && boneWorldPos("J_Bip_C_Neck", "neck_01", vA)) {
            vB.set(vA.x + 0.28, 0.04, vA.z + 0.36);
            placeBridge(leashLine, vA, vB);
          } else leashLine.visible = false;

          blindfoldBand.visible = rs.has("blindfold");
          gagBall.visible = rs.has("gag");
          if ((blindfoldBand.visible || gagBall.visible) && boneWorldPos("J_Bip_C_Head", "head", vA)) {
            const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(root.quaternion);
            if (blindfoldBand.visible) {
              blindfoldBand.position.set(vA.x + forward.x * 0.035, vA.y + 0.09, vA.z + forward.z * 0.035);
              blindfoldBand.quaternion.copy(root.quaternion);
            }
            if (gagBall.visible) {
              gagBall.position.set(vA.x + forward.x * 0.095, vA.y + 0.02, vA.z + forward.z * 0.095);
            }
          }

          const hasWrist = rs.has("wrist") || rs.has("bound");
          const okWL = boneWorldPos("J_Bip_L_Hand", "hand_l", vA);
          const okWR = boneWorldPos("J_Bip_R_Hand", "hand_r", vB);
          wristCuffL.visible = hasWrist && okWL;
          wristCuffR.visible = hasWrist && okWR;
          if (hasWrist && okWL) wristCuffL.position.copy(vA);
          if (hasWrist && okWR) wristCuffR.position.copy(vB);
          if (hasWrist && okWL && okWR) placeBridge(wristLink, vA, vB);
          else wristLink.visible = false;

          const hasAnkle = rs.has("ankle") || rs.has("spreader");
          const okAL = boneWorldPos("J_Bip_L_Foot", "foot_l", vA);
          const okAR = boneWorldPos("J_Bip_R_Foot", "foot_r", vB);
          ankleCuffL.visible = hasAnkle && okAL;
          ankleCuffR.visible = hasAnkle && okAR;
          if (hasAnkle && okAL) ankleCuffL.position.set(vA.x, vA.y + 0.06, vA.z);
          if (hasAnkle && okAR) ankleCuffR.position.set(vB.x, vB.y + 0.06, vB.z);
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
            boneWorldPos("J_Bip_L_Hand", "hand_l", vA);
            boneWorldPos("J_Bip_R_Hand", "hand_r", vB);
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
        const shoeMeshes: Object3D[] = [];
        if (isPink) {
          // 新粉偶：GLTFLoader 把多材质网格拆成子 Mesh，按材质名收集皮肤 / 鞋
          root.traverse((o) => {
            const mm = o as Object3D & { material?: unknown };
            const mats = Array.isArray(mm.material) ? mm.material : mm.material ? [mm.material] : [];
            for (const raw of mats) {
              const mat = raw as SkinMat & { name?: string };
              const nm = mat.name || "";
              if (nm.includes("Body_00_SKIN") && !skinMats.some((x) => x.mat === mat)) skinMats.push({ mat, orig: mat.map });
              if (nm.includes("Shoes_01_CLOTH") && !shoeMeshes.includes(o)) shoeMeshes.push(o);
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
          if (jewelry) jewelry.visible = next.accessory;
          // 腿袜还穿着→用原版带袜贴图；脱掉→换重绘裸体贴图（胸/私处的细节跟着素体走）
          applyNudeSkin(!next.hosiery);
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
        dom.addEventListener("pointerdown", onDown);
        dom.addEventListener("pointermove", onMove);
        dom.addEventListener("pointerup", onUp);
        dom.addEventListener("pointercancel", onUp);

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
            applyWoundBones();
            root.updateMatrixWorld(true);
            updateRestraintGear();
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
            applyWoundBones();
            root.updateMatrixWorld(true);
            updateRestraintGear();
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

        apiRef.current = { play, applyWear, applyPinkLayers, setYaw };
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
      data-doll-ready={!loading && !failed ? "1" : "0"}
      data-nude-ready={nudeReady ? "1" : "0"}
      data-showcase={isFemale && showcase && stage !== "dungeon" ? "1" : "0"}
      data-pink-nude={isFemale ? (layers.nude ? "1" : "0") : undefined}
      data-pink-worn={isFemale ? pinkWorn : undefined}
      data-pink-accessory={isFemale ? (layers.accessory ? "1" : "0") : undefined}
    >
      <div
        className="at-d3-stage"
        ref={mountRef}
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
          </div>
          {isFemale && <p className="at-d3-linked-note">和衣装槽位联动：在左右栏逐件「松 / 半褪 / 脱」，外披→上衣→下裳→鞋袜一层层脱到一件不剩，才是素体。</p>}
        </>
      )}
    </div>
  );
}
