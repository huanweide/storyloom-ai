"use client";

/**
 * 妆阁「肢体」界面 —— 3D 男 / 女玩偶（可互动）
 *
 * 以前这里是六张 Blender 无衣 PNG 拼的平面小人；现在换成与互动页同款的 3D 裸体玩偶：
 *   女：粉发粉偶·优化版（/dolls/doll-female-opt.glb + doll-female-nude-v2.png：丰胸/柔嫩外阴/玉足）；
 *       原版 doll-female.glb + doll-female-nude.png 保留作自动兜底；男：旧写实男偶（/dolls/doll-male.glb）。
 * 身上不再放任何红点标识：鼠标悬浮在手脚 / 胳膊 / 腿 / 脚上时只变手型，点哪里就选哪个部位。
 * 伤口按原来那套语义直接演在玩偶身上：
 *   · 砍下整条胳膊/腿 → 对应骨骼缩到 0，整条从模型上消失；
 *   · 砍下手/脚 → 只把远端手/脚骨骼缩到 0，留腕 / 踝以上的残端；
 *   · 废掉 → 对应肢体缩一截变弱；折断 / 贯穿 → 挂原样的断/废/折/穿小标（只有伤口才显示）。
 * 手法坞（废掉 / 砍下 / 折断 / 贯穿 + 下手）与右侧部位按钮共用同一套状态，其余默认不变。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { BODY_PARTS, type AttackMethod } from "@/core/game/body-attack";
import type { AttireWound } from "@/core/game/attire";
import { FOOT_SHELLS } from "./doll-footwear";
import type {FemaleDollVer} from "./doll-assets";
import {loadRig,styleRig} from "./yunxi-rig";
import {useCast3D} from "./YunxiCast";
import { applyAnimeLook } from "./doll-anime-look";
import { createExpressionDriver } from "./doll-expressions";

type PartId = "leftArm" | "leftHand" | "rightArm" | "rightHand" | "leftLeg" | "leftFoot" | "rightLeg" | "rightFoot";
type Obj3D = import("three").Object3D;
type Vec3 = import("three").Vector3;
type Quat = import("three").Quaternion;
type MatLike = { name?: string; map?: unknown; needsUpdate?: boolean; dispose?: () => void };

const PARTS: PartId[] = ["leftArm", "leftHand", "rightArm", "rightHand", "leftLeg", "leftFoot", "rightLeg", "rightFoot"];
const KIND_MARK: Record<string, string> = { sever: "断", cripple: "废", break: "折", pierce: "穿" };
const ALL_OUTFIT = ["outfit.hood", "outfit.pauldrons", "outfit.bracers", "outfit.belt", "outfit.kneepads", "outfit.boots", "outfit.torso", "outfit.legs", "outfit.arms"];
const FEM_BONE_NAMES = [
  "J_Bip_C_Hips", "J_Bip_C_Spine", "J_Bip_C_Chest", "J_Bip_C_UpperChest", "J_Bip_C_Neck", "J_Bip_C_Head",
  "J_Bip_L_Shoulder", "J_Bip_R_Shoulder", "J_Bip_L_UpperArm", "J_Bip_R_UpperArm",
  "J_Bip_L_LowerArm", "J_Bip_R_LowerArm", "J_Bip_L_Hand", "J_Bip_R_Hand",
  "J_Bip_L_UpperLeg", "J_Bip_R_UpperLeg", "J_Bip_L_LowerLeg", "J_Bip_R_LowerLeg",
  "J_Bip_L_Foot", "J_Bip_R_Foot", "J_Bip_L_ToeBase", "J_Bip_R_ToeBase",
];

function normName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}
function findNode(root: Obj3D, name: string): Obj3D | undefined {
  const want = normName(name);
  if (!want) return undefined;
  let found: Obj3D | undefined;
  root.traverse((o) => {
    if (!found && normName(o.name) === want) found = o;
  });
  return found;
}

export function LimbFigure({
  actorName,
  gender,
  side,
  wounds = [],
  attackMode = false,
  attackPart = "",
  methods = [],
  methodId = "",
  busy = false,
  onPickPart,
  onPickMethod,
  onAttack,
}: {
  actorName?:string;
  gender: "female" | "male";
  side: "front" | "back";
  wounds?: Array<Pick<AttireWound, "part" | "kind" | "method">>;
  attackMode?: boolean;
  attackPart?: string;
  methods?: AttackMethod[];
  methodId?: string;
  busy?: boolean;
  onPickPart?: (id: string) => void;
  onPickMethod?: (id: string) => void;
  onAttack?: () => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const cast=useCast3D(actorName,gender);
  const mountRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [status, setStatus] = useState<"loading" | "ready" | "fallback">("loading");
  const [badges, setBadges] = useState<Record<string, { x: number; y: number; text: string }>>({});
  const pickRef = useRef(onPickPart);
  pickRef.current = onPickPart;
  const woundsRef = useRef(wounds);
  woundsRef.current = wounds;
  const sideRef = useRef(side);
  sideRef.current = side;

  const byPart = useMemo(() => new Map(wounds.map((w) => [w.part, w])), [wounds]);
  const hurt = wounds.length > 0;
  const methodCount = methods.length;

  // 画框按可用高度和 480×920 比例实测（flex 列里的 aspect-ratio 会算成 0，沿用旧做法）。
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const cw = el.clientWidth;
      const ch = el.clientHeight;
      const dock = el.querySelector(".atl-atk") as HTMLElement | null;
      const dockH = dock ? dock.offsetHeight + 4 : 0;
      const fh = Math.max(140, ch - dockH);
      const fw = Math.max(72, Math.min(cw, fh * (480 / 920), 340));
      const nextH = fw * (920 / 480);
      setBox((prev) => (Math.abs(prev.w - fw) < 0.5 && Math.abs(prev.h - nextH) < 0.5 ? prev : { w: fw, h: nextH }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [attackMode, methodCount]);

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    setStatus("loading");
    setBadges({});

    const hasWebGL = typeof window !== "undefined" && typeof (window as unknown as { WebGLRenderingContext?: unknown }).WebGLRenderingContext !== "undefined";
    if (!hasWebGL) {
      setStatus("fallback");
      return;
    }

    (async () => {
      const mount = mountRef.current;
      if (!mount) return;
      try {
        const [THREE, { GLTFLoader }] = await Promise.all([
          import("three"),
          import("three/examples/jsm/loaders/GLTFLoader.js"),
        ]);
        if (disposed) return;

        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.AgXToneMapping;
        renderer.toneMappingExposure = 1.2;
        renderer.setClearColor(0x000000, 0);
        const dom = renderer.domElement;
        dom.className = "atl3d-canvas";
        dom.setAttribute("aria-hidden", "true");
        mount.appendChild(dom);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(24, 0.52, 0.1, 20);
        if (gender === "female") {
          camera.position.set(0, 0.84, 5.15);
          camera.lookAt(0, 0.82, 0);
        } else {
          camera.position.set(0, 0.94, 5.2);
          camera.lookAt(0, 0.93, 0);
        }

        scene.add(new THREE.HemisphereLight(0xfff4e2, 0x6b5848, 1.65));
        const key = new THREE.DirectionalLight(0xffe8cc, 2.35);
        key.position.set(-2.0, 3.4, 3.4);
        scene.add(key);
        const fill = new THREE.DirectionalLight(0xd8e4ff, 0.85);
        fill.position.set(2.4, 2.0, 2.2);
        scene.add(fill);
        const rim = new THREE.DirectionalLight(0xffd7ad, 1.1);
        rim.position.set(0.6, 2.6, -2.6);
        scene.add(rim);

        // 瓷台 + 玫瑰金细环，与互动抽屉的 3D 假人保持一致。
        const baseMat = new THREE.MeshStandardMaterial({ color: 0xf6ece2, roughness: 0.42, metalness: 0.06 });
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.44, 0.045, 48), baseMat);
        base.position.y = -0.024;
        scene.add(base);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.402, 0.006, 8, 48), new THREE.MeshStandardMaterial({ color: 0xdfa568, roughness: 0.3, metalness: 0.7 }));
        ring.rotation.x = Math.PI / 2;
        ring.position.y = -0.002;
        scene.add(ring);

        const loader = new GLTFLoader();
        const texLoader = new THREE.TextureLoader();
        let femVer: FemaleDollVer = "v1";
        let animeLook: { dispose: () => void } | null = null;
        let gltf: import("three/examples/jsm/loaders/GLTFLoader.js").GLTF;
        let nudeTexRaw: import("three").Texture | null;
        const rig=await loadRig(loader,texLoader,gender);
        gltf=rig.gltf;
        nudeTexRaw=rig.nudeTex;
        femVer=rig.ver;
        if(disposed)return;
        mount.dataset.rig=rig.url;
        mount.dataset.recipe=cast?.recipeId??"";
        mount.dataset.hair=cast?.hair??"";
        if (disposed) return;
        const nudeTex = nudeTexRaw;
        if (nudeTex) {
          nudeTex.flipY = false;
          nudeTex.colorSpace = THREE.SRGBColorSpace;
          nudeTex.needsUpdate = true;
        }

        const root = gltf.scene;
        root.rotation.y = sideRef.current === "back" ? Math.PI : 0;
        scene.add(root);

        if (gender === "female" && femVer === "v3") {
          animeLook = applyAnimeLook(root, THREE, { bodyToon: true });
        }
        if(rig.url.startsWith("/dolls/yunxi/"))styleRig(THREE,root,cast);
        const exprDriver = gender === "female" ? createExpressionDriver(root) : null;

        if (gender === "female") {
          const outerwear = ["Puffer", "Cardigan", "Skirt", "Choker"];
          const footwear = [...FOOT_SHELLS, "BellAnklet_L", "BellAnklet_R"];
          for (const nm of [...outerwear, ...footwear]) {
            const n = findNode(root, nm);
            if (n) n.visible = false;
          }
          root.traverse((o) => {
            const mm = o as Obj3D & { material?: MatLike | MatLike[] };
            const mats = Array.isArray(mm.material) ? mm.material : mm.material ? [mm.material] : [];
            for (const mat of mats) {
              const nm = String(mat.name || "");
              if (nm.includes("Shoes_01_CLOTH")) o.visible = false;
              if (nm.includes("Body_00_SKIN") && nudeTex) {
                mat.map = nudeTex;
                mat.needsUpdate = true;
              }
            }
          });
        } else {
          for (const [nm, on] of [["doll.body", true], ["doll.head", false], ["doll.hair", true], ["doll.vulva", true]] as const) {
            const n = findNode(root, nm);
            if (n) n.visible = on;
          }
          for (const nm of ALL_OUTFIT) {
            const n = findNode(root, nm);
            if (n) n.visible = false;
          }
          // 旧男偶贴图上的黑内裤/腰头是用 Superhero 材质贴图画的；换成裸体重绘版，纯裸体不留覆盖。
          root.traverse((o) => {
            const mm = o as Obj3D & { material?: MatLike | MatLike[] };
            const mats = Array.isArray(mm.material) ? mm.material : mm.material ? [mm.material] : [];
            for (const mat of mats) {
              if (String(mat.name || "").includes("Superhero_Male") && nudeTex) {
                mat.map = nudeTex;
                mat.needsUpdate = true;
              }
            }
          });
        }
        root.traverse((o) => {
          const m = o as Obj3D & { isMesh?: boolean; frustumCulled?: boolean };
          if (m.isMesh) m.frustumCulled = false;
        });

        const nodeCache = new Map<string, Obj3D | null>();
        const getBone = (name: string): Obj3D | null => {
          if (!nodeCache.has(name)) nodeCache.set(name, findNode(root, name) || null);
          return nodeCache.get(name) || null;
        };

        let mixer: import("three").AnimationMixer | null = null;
        if (gender === "male") {
          const clip = gltf.animations.find((a) => a.name === "Idle_Loop") || gltf.animations[0];
          if (clip) {
            // v3.82：男偶 Idle_Loop 也会写骨骼缩放；伤势用同一骨骼 scale 演断肢，必须把动画里的 scale 轨剥掉，
            // 否则每帧 mixer.update 先把断肢的 0.001 覆盖回 1，表现为「伤标在、人没事」。
            const poseTracks = clip.tracks.filter((t) => !t.name.endsWith(".scale"));
            const woundSafeClip = new THREE.AnimationClip(clip.name, clip.duration, poseTracks);
            mixer = new THREE.AnimationMixer(root);
            mixer.clipAction(woundSafeClip).play();
          }
        }

        type FemBone = { node: Obj3D; rest: Quat; parentInv: Quat; restPos: Vec3 };
        const femBones = new Map<string, FemBone>();
        if (gender === "female") {
          root.updateMatrixWorld(true);
          for (const name of FEM_BONE_NAMES) {
            const node = getBone(name);
            if (!node || !node.parent) continue;
            const pq = new THREE.Quaternion();
            node.parent.getWorldQuaternion(pq);
            femBones.set(name, { node, rest: node.quaternion.clone(), parentInv: pq.invert(), restPos: node.position.clone() });
          }
        }
        const DEG = Math.PI / 180;
        const X_AXIS = new THREE.Vector3(1, 0, 0);
        const Y_AXIS = new THREE.Vector3(0, 1, 0);
        const Z_AXIS = new THREE.Vector3(0, 0, 1);
        const poseRot = (name: string, axis: Vec3, deg: number) => {
          const fb = femBones.get(name);
          if (!fb || !deg) return;
          const localAxis = axis.clone().applyQuaternion(fb.parentInv).normalize();
          const dq = new THREE.Quaternion().setFromAxisAngle(localAxis, deg * DEG);
          fb.node.quaternion.premultiply(dq);
        };
        const resetFemPose = () => {
          for (const fb of femBones.values()) {
            fb.node.quaternion.copy(fb.rest);
            fb.node.position.copy(fb.restPos);
          }
        };
        const applyFemalePose = (t: number) => {
          if (!femBones.size) return;
          resetFemPose();
          const breathe = Math.sin(t * 1.9);
          const sway = Math.sin(t * 0.72);
          poseRot("J_Bip_C_Hips", Z_AXIS, -0.35 * sway);
          poseRot("J_Bip_C_Spine", Z_AXIS, 0.75 * sway);
          poseRot("J_Bip_C_Spine", X_AXIS, 0.55 * breathe);
          poseRot("J_Bip_C_Chest", X_AXIS, -0.95 * breathe);
          poseRot("J_Bip_C_Chest", Z_AXIS, -0.35 * sway);
          poseRot("J_Bip_C_Neck", Z_AXIS, 0.2 * sway);
          poseRot("J_Bip_C_Head", Y_AXIS, 2.6 * Math.sin(t * 0.5));
          poseRot("J_Bip_C_Head", Z_AXIS, -1.1 * sway);
          poseRot("J_Bip_L_Shoulder", Z_AXIS, -4);
          poseRot("J_Bip_R_Shoulder", Z_AXIS, 4);
          const armZ = femVer === "v3" ? 76 : 72;
          const elbowY = femVer === "v3" ? 18 : 12;
          const legZ = femVer === "v3" ? 1.4 : 2.4;
          poseRot("J_Bip_L_UpperArm", Z_AXIS, -armZ - 1.1 * breathe);
          poseRot("J_Bip_R_UpperArm", Z_AXIS, armZ + 1.1 * breathe);
          if (femVer === "v3") {
            poseRot("J_Bip_L_UpperArm", X_AXIS, -5);
            poseRot("J_Bip_R_UpperArm", X_AXIS, -5);
          }
          poseRot("J_Bip_L_LowerArm", Y_AXIS, -elbowY);
          poseRot("J_Bip_R_LowerArm", Y_AXIS, elbowY);
          poseRot("J_Bip_L_Hand", Z_AXIS, 4);
          poseRot("J_Bip_R_Hand", Z_AXIS, -4);
          poseRot("J_Bip_L_UpperLeg", Z_AXIS, legZ);
          poseRot("J_Bip_R_UpperLeg", Z_AXIS, -legZ);
          poseRot("J_Bip_L_UpperLeg", X_AXIS, -3);
          poseRot("J_Bip_R_UpperLeg", X_AXIS, -3);
          poseRot("J_Bip_L_LowerLeg", X_AXIS, 5);
          poseRot("J_Bip_R_LowerLeg", X_AXIS, 5);
          poseRot("J_Bip_L_Foot", X_AXIS, -2);
          poseRot("J_Bip_R_Foot", X_AXIS, -2);
        };

        // 伤口演在骨骼缩放上：sever 缩到 0（整条消失），cripple 缩到 .74（变弱）；break/pierce 保留原形只挂标。
        const applyWoundBones = () => {
          const map = new Map(woundsRef.current.map((w) => [w.part, w]));
          const scaleBone = (name: string, s: number) => {
            const b = getBone(name);
            if (b) b.scale.setScalar(s);
          };
          const joint = (prefix: "L" | "R", arm: boolean, part: PartId, distalPart: PartId) => {
            const main = map.get(part);
            const distal = map.get(distalPart);
            const upper = gender === "female" ? `J_Bip_${prefix}_${arm ? "UpperArm" : "UpperLeg"}` : `${arm ? "upperarm" : "thigh"}_${prefix.toLowerCase()}`;
            const lower = gender === "female" ? `J_Bip_${prefix}_${arm ? "LowerArm" : "LowerLeg"}` : `${arm ? "lowerarm" : "calf"}_${prefix.toLowerCase()}`;
            const handOrFoot = gender === "female" ? `J_Bip_${prefix}_${arm ? "Hand" : "Foot"}` : `${arm ? "hand" : "foot"}_${prefix.toLowerCase()}`;
            scaleBone(upper, 1);
            scaleBone(lower, 1);
            scaleBone(handOrFoot, 1);
            if (main?.kind === "sever") {
              scaleBone(upper, 0.001);
            } else if (distal?.kind === "sever") {
              scaleBone(handOrFoot, 0.001);
            } else if (main?.kind === "cripple" || distal?.kind === "cripple") {
              scaleBone(lower, 0.74);
            }
          };
          joint("L", true, "leftArm", "leftHand");
          joint("R", true, "rightArm", "rightHand");
          joint("L", false, "leftLeg", "leftFoot");
          joint("R", false, "rightLeg", "rightFoot");
        };

        const resize = () => {
          const w = mount.clientWidth;
          const h = mount.clientHeight;
          if (!w || !h) return;
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        };
        resize();
        const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
        ro?.observe(mount);

        const buildAnchors = (): Array<{ id: PartId; pos: Vec3 }> => {
          root.updateMatrixWorld(true);
          const out: Array<{ id: PartId; pos: Vec3 }> = [];
          const yaw = root.rotation.y;
          const q = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, yaw);
          const off = (dx: number, dy: number, dz: number) => new THREE.Vector3(dx, dy, dz).applyQuaternion(q);
          const world = (name: string): Vec3 | null => {
            const n = getBone(name);
            if (!n) return null;
            const p = new THREE.Vector3();
            n.getWorldPosition(p);
            return p;
          };
          const at = (name: string, dx = 0, dy = 0, dz = 0): Vec3 | null => {
            const p = world(name);
            return p ? p.add(off(dx, dy, dz)) : null;
          };
          const mid = (aName: string, bName: string, t: number, dx = 0, dy = 0, dz = 0): Vec3 | null => {
            const a = world(aName);
            const b = world(bName);
            return a && b ? a.lerp(b, t).add(off(dx, dy, dz)) : null;
          };
          if (gender === "female") {
            const pArm = (s: "L" | "R", id: PartId, handId: PartId) => {
              const a = mid(`J_Bip_${s}_UpperArm`, `J_Bip_${s}_LowerArm`, 0.55, 0, 0, 0.025);
              if (a) out.push({ id, pos: a });
              const h = at(`J_Bip_${s}_Hand`, 0, 0, 0);
              if (h) out.push({ id: handId, pos: h });
            };
            pArm("L", "leftArm", "leftHand");
            pArm("R", "rightArm", "rightHand");
            const pLeg = (s: "L" | "R", id: PartId, footId: PartId) => {
              const a = mid(`J_Bip_${s}_UpperLeg`, `J_Bip_${s}_LowerLeg`, 0.28, 0, 0, 0.02);
              if (a) out.push({ id, pos: a });
              const f = mid(`J_Bip_${s}_LowerLeg`, `J_Bip_${s}_Foot`, 0.5, 0, 0, 0.02);
              if (f) out.push({ id: footId, pos: f });
            };
            pLeg("L", "leftLeg", "leftFoot");
            pLeg("R", "rightLeg", "rightFoot");
          } else {
            const pArm = (s: "l" | "r", id: PartId, handId: PartId) => {
              const a = mid(`upperarm_${s}`, `lowerarm_${s}`, 0.55, 0, 0, 0.02);
              if (a) out.push({ id, pos: a });
              const h = at(`hand_${s}`, 0, 0, 0);
              if (h) out.push({ id: handId, pos: h });
            };
            pArm("l", "leftArm", "leftHand");
            pArm("r", "rightArm", "rightHand");
            const pLeg = (s: "l" | "r", id: PartId, footId: PartId) => {
              const a = mid(`thigh_${s}`, `calf_${s}`, 0.28, 0, 0, 0.02);
              if (a) out.push({ id, pos: a });
              const f = mid(`calf_${s}`, `foot_${s}`, 0.5, 0, 0, 0.02);
              if (f) out.push({ id: footId, pos: f });
            };
            pLeg("l", "leftLeg", "leftFoot");
            pLeg("r", "rightLeg", "rightFoot");
          }
          return out;
        };

        const tmpV = new THREE.Vector3();
        const zoneAt = (clientX: number, clientY: number): PartId | null => {
          const rect = dom.getBoundingClientRect();
          if (!rect.width || !rect.height) return null;
          const cx = clientX - rect.left;
          const cy = clientY - rect.top;
          if (cx < 0 || cy < 0 || cx > rect.width || cy > rect.height) return null;
          let best: PartId | null = null;
          let bestD = Infinity;
          for (const a of buildAnchors()) {
            tmpV.copy(a.pos).project(camera);
            if (tmpV.z < -1 || tmpV.z > 1) continue;
            const px = (tmpV.x * 0.5 + 0.5) * rect.width;
            const py = (-tmpV.y * 0.5 + 0.5) * rect.height;
            const d = Math.hypot(px - cx, py - cy);
            if (d < bestD) {
              bestD = d;
              best = a.id;
            }
          }
          return best && bestD <= Math.max(26, rect.width * 0.3) ? best : null;
        };

        let dragging = false;
        let lastX = 0;
        let moved = 0;
        let dragYaw = 0;
        const onDown = (e: PointerEvent) => {
          dragging = true;
          lastX = e.clientX;
          moved = 0;
          dom.style.cursor = "grabbing";
          try { dom.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        };
        const onMove = (e: PointerEvent) => {
          if (!dragging) {
            const hit = zoneAt(e.clientX, e.clientY);
            dom.style.cursor = hit ? "pointer" : "grab";
            mount.dataset.hoverPart = hit || "";
            return;
          }
          const dx = e.clientX - lastX;
          lastX = e.clientX;
          moved += Math.abs(dx);
          dragYaw += dx * 0.012;
        };
        const onUp = (e: PointerEvent) => {
          if (!dragging) return;
          dragging = false;
          dom.style.cursor = "grab";
          try { dom.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
          if (moved < 6) {
            const hit = zoneAt(e.clientX, e.clientY);
            if (hit) pickRef.current?.(hit);
          }
        };
        const onLeave = () => {
          if (!dragging) dom.style.cursor = "grab";
          mount.dataset.hoverPart = "";
        };
        dom.style.cursor = "grab";
        dom.style.touchAction = "pan-y";
        dom.addEventListener("pointerdown", onDown);
        dom.addEventListener("pointermove", onMove);
        dom.addEventListener("pointerup", onUp);
        dom.addEventListener("pointercancel", onUp);
        dom.addEventListener("pointerleave", onLeave);

        let raf = 0;
        let elapsed = 0;
        let last = performance.now();
        let yawNow = root.rotation.y;
        let badgeAccum = 1;
        let firstFrame = true;
        const updateBadges = () => {
          const ws = woundsRef.current;
          if (!ws.length) {
            setBadges((prev) => (Object.keys(prev).length ? {} : prev));
            return;
          }
          const anchors = buildAnchors();
          const next: Record<string, { x: number; y: number; text: string }> = {};
          for (const w of ws) {
            if (!PARTS.includes(w.part as PartId)) continue;
            const anchor = anchors.find((a) => a.id === w.part);
            if (!anchor) continue;
            tmpV.copy(anchor.pos).project(camera);
            next[w.part] = {
              x: Math.max(0.04, Math.min(0.96, tmpV.x * 0.5 + 0.5)),
              y: Math.max(0.04, Math.min(0.96, -tmpV.y * 0.5 + 0.5)),
              text: KIND_MARK[w.kind] || "伤",
            };
          }
          setBadges((prev) => {
            const pk = Object.keys(prev);
            const nk = Object.keys(next);
            if (pk.length === nk.length && nk.every((k) => prev[k] && prev[k].text === next[k].text && Math.abs(prev[k].x - next[k].x) < 0.004 && Math.abs(prev[k].y - next[k].y) < 0.004)) return prev;
            return next;
          });
        };

        const tick = () => {
          if (disposed) return;
          raf = requestAnimationFrame(tick);
          const now = performance.now();
          const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
          last = now;
          elapsed += dt;
          if (mixer) mixer.update(dt);
          if (gender === "female") {
            applyFemalePose(elapsed);
            exprDriver?.update(dt, elapsed, "calm");
          }
          applyWoundBones();
          const target = (sideRef.current === "back" ? Math.PI : 0) + dragYaw;
          yawNow += (target - yawNow) * Math.min(1, dt * 7);
          const sway = (gender === "female" ? 0.055 : 0.025) * Math.sin(elapsed * 0.55);
          root.rotation.y = yawNow + sway;
          root.updateMatrixWorld(true);
          badgeAccum += dt;
          if (badgeAccum >= 0.1) {
            badgeAccum = 0;
            updateBadges();
          }
          renderer.render(scene, camera);
          if (firstFrame) {
            firstFrame = false;
            setStatus("ready");
          }
        };
        updateBadges();
        tick();

        cleanup = () => {
          cancelAnimationFrame(raf);
          ro?.disconnect();
          dom.removeEventListener("pointerdown", onDown);
          dom.removeEventListener("pointermove", onMove);
          dom.removeEventListener("pointerup", onUp);
          dom.removeEventListener("pointercancel", onUp);
          dom.removeEventListener("pointerleave", onLeave);
          mixer?.stopAllAction();
          root.traverse((o) => {
            const m = o as Obj3D & { geometry?: { dispose?: () => void }; material?: MatLike | MatLike[] };
            m.geometry?.dispose?.();
            const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
            for (const mat of mats) mat.dispose?.();
          });
          nudeTex?.dispose();
          animeLook?.dispose();
          renderer.dispose();
          dom.remove();
        };
      } catch {
        if (!disposed) setStatus("fallback");
      }
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, [gender,cast?.recipeId,cast?.hair,actorName]);

  const activeLabel = BODY_PARTS.find((p) => p.id === attackPart)?.label || "";
  const activeMethod = methods.find((m) => m.id === methodId);

  return (
    <div
      ref={wrapRef}
      className={`at-limbs at-limbs-3d${hurt ? " is-injured" : ""}${attackMode ? " is-attack" : ""}`}
      data-gender={gender}
      data-side={side}
      data-injured={hurt ? "1" : "0"}
      data-attack={attackMode ? "1" : "0"}
      data-attack-part={attackPart || undefined}
      data-limbs-3d={status}
    >
      <div className="atl-frame atl-frame3d" style={{ width: box.w ? `${box.w}px` : undefined, height: box.h ? `${box.h}px` : undefined }}>
        {status === "fallback" ? (
          // WebGL 不可用时的静态兜底（只作展示；正常浏览器都走 3D 玩偶）
          // eslint-disable-next-line @next/next/no-img-element
          <img className="atl atl-full atl-static-fallback" src={`/dolls/limbs/${gender}-${side}-full.png`} alt="" aria-hidden="true" draggable={false} />
        ) : (
          <div className="atl3d-mount" ref={mountRef}>
            {status === "loading" && <span className="atl3d-loading" role="status">玩偶加载中…</span>}
          </div>
        )}
        {status !== "fallback" && Object.entries(badges).map(([part, b]) => (
          <span
            key={part}
            className="atl-wound-badge"
            data-wound-part={part}
            style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%` }}
            aria-hidden="true"
          >
            {b.text}
          </span>
        ))}
      </div>
      {attackMode && methods.length > 0 && (
        <div className="atl-atk" role="group" aria-label="肢体互动 · 直接下手">
          <div className="atl-atk-head">
            <b>{activeLabel ? `选中：${activeLabel}` : "点身上的手 / 足 / 臂 / 腿"}</b>
            <span>{activeMethod?.desc || "选一种手法，再下手"}</span>
          </div>
          <div className="atl-atk-methods">
            {methods.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`atl-atk-method atl-atk-${m.kind}${methodId === m.id ? " is-on" : ""}`}
                data-method={m.id}
                aria-pressed={methodId === m.id}
                title={m.desc}
                onClick={() => onPickMethod?.(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="atl-atk-go"
            disabled={busy || !attackPart}
            onClick={() => onAttack?.()}
          >
            {busy ? "下手…" : activeLabel ? `下手 · ${activeMethod?.label || ""}${activeLabel}` : "先点一个部位"}
          </button>
        </div>
      )}
    </div>
  );
}
