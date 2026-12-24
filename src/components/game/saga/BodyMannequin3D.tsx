"use client";

/**
 * v3.80.0 · 互动抽屉的 3D 假人（人台）
 *
 * 旧的 react-native-body-highlighter 肌肉剪影只用来选部位；这里换成 Three.js + Blender 导出的
 * 粉偶 / 男偶，站上瓷台、有呼吸和轻微摆动，点身体就近取部位、拖一下可以转身看侧面。
 * 身上的光点（唇 / 耳 / 小穴 / 屁眼 / 阳物）由骨架世界坐标实时投影，跟着人台一起动；
 * 自定义落点仍沿用旧 viewBox 坐标，所以旧存档里的自定义部位能原样叠到 3D 人台上。
 * WebGL 不可用时由父组件切回旧 SVG 肌肉图（并行保留，不破坏任何旧交互）。
 */

import { useEffect, useRef, useState } from "react";
import type { BodyGender, BodySide } from "./body-model-data";
import type { BodyPinDef } from "@/core/game/body-zones";

export interface MannequinCustomMarker {
  id: string;
  name: string;
  x: number;
  y: number;
}

export interface MannequinDraftPoint {
  x: number;
  y: number;
  gender: BodyGender;
  side: BodySide;
}

interface Props {
  gender: BodyGender;
  side: BodySide;
  pins: BodyPinDef[];
  viewBox: string;
  selectedKey: string | null;
  customMarkers: MannequinCustomMarker[];
  customId: string | null;
  draftPos: MannequinDraftPoint | null;
  onPickKey: (key: string) => void;
  onPickCustom: (id: string) => void;
  onFail?: () => void;
}

type Obj3D = import("three").Object3D;
type Vec3 = import("three").Vector3;
type Quat = import("three").Quaternion;
type MatLike = { name?: string; map?: unknown; needsUpdate?: boolean; dispose?: () => void };

const FEM_BONE_NAMES = [
  "J_Bip_C_Hips", "J_Bip_C_Spine", "J_Bip_C_Chest", "J_Bip_C_UpperChest", "J_Bip_C_Neck", "J_Bip_C_Head",
  "J_Bip_L_Shoulder", "J_Bip_R_Shoulder", "J_Bip_L_UpperArm", "J_Bip_R_UpperArm",
  "J_Bip_L_LowerArm", "J_Bip_R_LowerArm", "J_Bip_L_Hand", "J_Bip_R_Hand",
  "J_Bip_L_UpperLeg", "J_Bip_R_UpperLeg", "J_Bip_L_LowerLeg", "J_Bip_R_LowerLeg",
  "J_Bip_L_Foot", "J_Bip_R_Foot", "J_Bip_L_ToeBase", "J_Bip_R_ToeBase",
];

const ALL_OUTFIT = ["outfit.hood", "outfit.pauldrons", "outfit.bracers", "outfit.belt", "outfit.kneepads", "outfit.boots", "outfit.torso", "outfit.legs", "outfit.arms"];

const FRONT_KEYS = new Set(["hair", "face", "lip", "ear", "neck", "shoulder", "chest", "arm", "hand", "waist", "belly", "butt", "thigh_inner", "thigh", "knee", "shin", "ankle", "foot", "vagina", "penis"]);
const BACK_KEYS = new Set(["hair", "ear", "neck", "shoulder", "arm", "hand", "waist", "belly", "butt", "back", "lowerback", "thigh", "hamstring", "knee", "shin", "ankle", "foot", "anus"]);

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

function parseViewBox(vb: string): { x: number; y: number; w: number; h: number } {
  const p = vb.trim().split(/\s+/).map(Number);
  if (p.length === 4 && p.every((n) => Number.isFinite(n)) && p[2] > 0 && p[3] > 0) return { x: p[0], y: p[1], w: p[2], h: p[3] };
  return { x: -50, y: -40, w: 734, h: 1538 };
}

export function BodyMannequin3D({
  gender,
  side,
  viewBox,
  onPickKey,
  onFail,
}: Props) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "fallback">("loading");
  const pickRef = useRef(onPickKey);
  pickRef.current = onPickKey;
  const sideRef = useRef(side);
  sideRef.current = side;
  const failRef = useRef(onFail);
  failRef.current = onFail;

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    setStatus("loading");

    const hasWebGL = typeof window !== "undefined" && typeof (window as unknown as { WebGLRenderingContext?: unknown }).WebGLRenderingContext !== "undefined";
    if (!hasWebGL) {
      setStatus("fallback");
      failRef.current?.();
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
        renderer.toneMappingExposure = 1.18;
        const dom = renderer.domElement;
        dom.className = "bm3-canvas";
        dom.setAttribute("aria-hidden", "true");
        mount.appendChild(dom);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(26, 0.48, 0.1, 20);
        if (gender === "female") {
          camera.position.set(0, 0.84, 4.95);
          camera.lookAt(0, 0.82, 0);
        } else {
          camera.position.set(0, 0.95, 5.05);
          camera.lookAt(0, 0.94, 0);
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

        // 展台：瓷盘 + 玫瑰金细环，让她像一尊被摆出来的人台。
        const baseMat = new THREE.MeshStandardMaterial({ color: 0xf6ece2, roughness: 0.42, metalness: 0.06 });
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.45, 0.045, 48), baseMat);
        base.position.y = -0.024;
        scene.add(base);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.412, 0.006, 8, 48), new THREE.MeshStandardMaterial({ color: 0xdfa568, roughness: 0.3, metalness: 0.7 }));
        ring.rotation.x = Math.PI / 2;
        ring.position.y = -0.002;
        scene.add(ring);

        const loader = new GLTFLoader();
        const [gltf, nudeTexRaw] = await Promise.all([
          gender === "female"
            ? loader.loadAsync("/dolls/doll-female-opt.glb").catch(() => loader.loadAsync("/dolls/doll-female.glb"))
            : loader.loadAsync(`/dolls/doll-${gender}.glb`),
          new THREE.TextureLoader()
            .loadAsync(gender === "female" ? "/dolls/doll-female-nude-v2.png" : "/dolls/doll-male-nude.png")
            .catch(() => gender === "female"
              ? new THREE.TextureLoader().loadAsync("/dolls/doll-female-nude.png").catch(() => null)
              : null),
        ]);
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

        if (gender === "female") {
          // 与 Doll3D 同款：藏好羽绒服 / 开衫 / 短裙 / 颈环 / 鞋，Body 用重绘裸体贴图（胸 / 阴部细节都在）。
          for (const nm of ["Puffer", "Cardigan", "Skirt", "Choker"]) {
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
          // 男偶素体：body 显示、替代头隐藏、毛发与阳物显示、衣服全藏（与 Doll3D 的 undressed 一致）。
          for (const [nm, on] of [["doll.body", true], ["doll.head", false], ["doll.hair", true], ["doll.vulva", true]] as const) {
            const n = findNode(root, nm);
            if (n) n.visible = on;
          }
          for (const nm of ALL_OUTFIT) {
            const n = findNode(root, nm);
            if (n) n.visible = false;
          }
          // 旧男偶的 Superhero 贴图把黑内裤画进了贴图本身；换成重绘的裸体贴（去掉腰头/内裤、补上胸腹与阳物细节）。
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

        // 骨骼缓存：避免每帧遍历上千节点。
        const nodeCache = new Map<string, Obj3D | null>();
        const getBone = (name: string): Obj3D | null => {
          if (!nodeCache.has(name)) nodeCache.set(name, findNode(root, name) || null);
          return nodeCache.get(name) || null;
        };

        // 男性骨架自带 Idle_Loop；女性沿用粉偶的程序化自然站姿（手垂下、肘微屈、呼吸）。
        let mixer: import("three").AnimationMixer | null = null;
        if (gender === "male") {
          const clip = gltf.animations.find((a) => a.name === "Idle_Loop") || gltf.animations[0];
          if (clip) {
            mixer = new THREE.AnimationMixer(root);
            mixer.clipAction(clip).play();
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
          poseRot("J_Bip_L_UpperArm", Z_AXIS, -72 - 1.1 * breathe);
          poseRot("J_Bip_R_UpperArm", Z_AXIS, 72 + 1.1 * breathe);
          poseRot("J_Bip_L_LowerArm", Y_AXIS, -12);
          poseRot("J_Bip_R_LowerArm", Y_AXIS, 12);
          poseRot("J_Bip_L_Hand", Z_AXIS, 4);
          poseRot("J_Bip_R_Hand", Z_AXIS, -4);
          poseRot("J_Bip_L_UpperLeg", Z_AXIS, 2.4);
          poseRot("J_Bip_R_UpperLeg", Z_AXIS, -2.4);
          poseRot("J_Bip_L_UpperLeg", X_AXIS, -3);
          poseRot("J_Bip_R_UpperLeg", X_AXIS, -3);
          poseRot("J_Bip_L_LowerLeg", X_AXIS, 5);
          poseRot("J_Bip_R_LowerLeg", X_AXIS, 5);
          poseRot("J_Bip_L_Foot", X_AXIS, -2);
          poseRot("J_Bip_R_Foot", X_AXIS, -2);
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

        // 局部朝向（+z 为人物正面）偏移，随 root.rotation.y 旋转。
        const buildAnchors = (): Array<{ key: string; pos: Vec3 }> => {
          root.updateMatrixWorld(true);
          const out: Array<{ key: string; pos: Vec3 }> = [];
          const yaw = root.rotation.y;
          const q = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, yaw);
          const offset = (dx: number, dy: number, dz: number) => new THREE.Vector3(dx, dy, dz).applyQuaternion(q);
          const world = (name: string): Vec3 | null => {
            const n = getBone(name);
            if (!n) return null;
            const p = new THREE.Vector3();
            n.getWorldPosition(p);
            return p;
          };
          const addAt = (key: string, name: string, dx = 0, dy = 0, dz = 0) => {
            const p = world(name);
            if (p) out.push({ key, pos: p.add(offset(dx, dy, dz)) });
          };
          const addMid = (key: string, aName: string, bName: string, t: number, dx = 0, dy = 0, dz = 0) => {
            const a = world(aName);
            const b = world(bName);
            if (a && b) out.push({ key, pos: a.lerp(b, t).add(offset(dx, dy, dz)) });
          };

          if (gender === "female") {
            addAt("hair", "J_Bip_C_Head", 0, 0.14, 0);
            addAt("face", "J_Bip_C_Head", 0, 0.055, 0.085);
            addAt("lip", "J_Bip_C_Head", 0, 0.02, 0.095);
            addAt("ear", "J_Bip_C_Head", 0.082, 0.04, 0);
            addAt("neck", "J_Bip_C_Neck", 0, 0.02, 0.035);
            addAt("chest", "J_Bip_C_UpperChest", 0, 0.035, 0.085);
            addAt("waist", "J_Bip_C_Spine", 0, 0.03, 0.065);
            addAt("belly", "J_Bip_C_Spine", 0, 0.095, 0.075);
            addAt("butt", "J_Bip_C_Hips", 0, -0.0, -0.09);
            addAt("back", "J_Bip_C_UpperChest", 0, 0.04, -0.075);
            addAt("lowerback", "J_Bip_C_Spine", 0, 0.075, -0.065);
            addAt("vagina", "J_Bip_C_Hips", 0, -0.175, 0.085);
            addAt("anus", "J_Bip_C_Hips", 0, -0.13, -0.085);
            for (const [s, sx] of [["L", 1], ["R", -1]] as const) {
              addAt("shoulder", `J_Bip_${s}_UpperArm`, 0, 0, 0);
              addMid("arm", `J_Bip_${s}_UpperArm`, `J_Bip_${s}_LowerArm`, 0.55);
              addAt("hand", `J_Bip_${s}_Hand`, 0, 0, 0);
              addMid("thigh", `J_Bip_${s}_UpperLeg`, `J_Bip_${s}_LowerLeg`, 0.35);
              addMid("thigh_inner", `J_Bip_${s}_UpperLeg`, `J_Bip_${s}_LowerLeg`, 0.22, -sx * 0.036, 0, 0.04);
              addAt("knee", `J_Bip_${s}_LowerLeg`, 0, 0, 0.035);
              addMid("shin", `J_Bip_${s}_LowerLeg`, `J_Bip_${s}_Foot`, 0.5, 0, 0, 0.03);
              addAt("ankle", `J_Bip_${s}_Foot`, 0, 0.035, 0.03);
              addAt("foot", `J_Bip_${s}_ToeBase`, 0, 0, 0.025);
              addMid("hamstring", `J_Bip_${s}_UpperLeg`, `J_Bip_${s}_LowerLeg`, 0.35, 0, 0, -0.05);
            }
          } else {
            addAt("hair", "Head", 0, 0.13, 0);
            addAt("face", "Head", 0, 0.055, 0.08);
            addAt("lip", "Head", 0, 0.005, 0.085);
            addAt("ear", "Head", 0.085, 0.02, 0);
            addAt("neck", "neck_01", 0, 0.02, 0.03);
            addAt("chest", "spine_03", 0, 0.04, 0.09);
            addAt("waist", "spine_01", 0, 0.03, 0.07);
            addAt("belly", "spine_01", 0, 0.10, 0.085);
            addAt("butt", "pelvis", 0, -0.01, -0.10);
            addAt("back", "spine_03", 0, 0.03, -0.09);
            addAt("lowerback", "spine_01", 0, 0.07, -0.075);
            addAt("penis", "pelvis", 0, -0.10, 0.095);
            addAt("anus", "pelvis", 0, -0.075, -0.09);
            for (const [s, sx] of [["l", 1], ["r", -1]] as const) {
              addAt("shoulder", `upperarm_${s}`, 0, 0, 0);
              addMid("arm", `upperarm_${s}`, `lowerarm_${s}`, 0.5);
              addAt("hand", `hand_${s}`, 0, 0, 0);
              addMid("thigh", `thigh_${s}`, `calf_${s}`, 0.35);
              addMid("thigh_inner", `thigh_${s}`, `calf_${s}`, 0.25, -sx * 0.038, 0, 0.035);
              addAt("knee", `calf_${s}`, 0, 0, 0.03);
              addMid("shin", `calf_${s}`, `foot_${s}`, 0.55, 0, 0, 0.02);
              addAt("ankle", `foot_${s}`, 0, 0.03, 0.02);
              addAt("foot", `ball_${s}`, 0, 0, 0.02);
              addMid("hamstring", `thigh_${s}`, `calf_${s}`, 0.35, 0, 0, -0.05);
            }
          }
          return out;
        };

        const tmpV = new THREE.Vector3();
        const zoneAt = (clientX: number, clientY: number): string | null => {
          const rect = dom.getBoundingClientRect();
          if (!rect.width || !rect.height) return null;
          const cx = clientX - rect.left;
          const cy = clientY - rect.top;
          if (cx < 0 || cy < 0 || cx > rect.width || cy > rect.height) return null;
          const allowed = sideRef.current === "back" ? BACK_KEYS : FRONT_KEYS;
          const anchors = buildAnchors();
          let bestKey = "";
          let bestD = Infinity;
          for (const a of anchors) {
            if (!allowed.has(a.key)) continue;
            if (a.key === "penis" && gender !== "male") continue;
            if (a.key === "vagina" && gender !== "female") continue;
            tmpV.copy(a.pos).project(camera);
            if (tmpV.z < -1 || tmpV.z > 1) continue;
            const px = (tmpV.x * 0.5 + 0.5) * rect.width;
            const py = (-tmpV.y * 0.5 + 0.5) * rect.height;
            const d = Math.hypot(px - cx, py - cy);
            if (d < bestD) {
              bestD = d;
              bestKey = a.key;
            }
          }
          return bestKey && bestD <= Math.max(26, rect.width * 0.24) ? bestKey : null;
        };
        const pickAt = (clientX: number, clientY: number) => {
          const hit = zoneAt(clientX, clientY);
          if (hit) pickRef.current(hit);
        };

        // 拖拽转身（水平），轻点选部位；正面/背面按钮仍由父组件控制基准朝向。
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
            // 去掉红点后：整个裸体都是可点的；鼠标悬浮到部位上只把指针变成手型，不盖任何标记。
            const hoverHit = zoneAt(e.clientX, e.clientY);
            dom.style.cursor = hoverHit ? "pointer" : "grab";
            dom.dataset.hoverKey = hoverHit || "";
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
          if (moved < 6) pickAt(e.clientX, e.clientY);
        };
        const onLeave = () => {
          if (!dragging) dom.style.cursor = "grab";
          dom.dataset.hoverKey = "";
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
        let firstFrame = true;
        const tick = () => {
          if (disposed) return;
          raf = requestAnimationFrame(tick);
          const now = performance.now();
          const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
          last = now;
          elapsed += dt;
          if (mixer) mixer.update(dt);
          if (gender === "female") applyFemalePose(elapsed);
          const target = (sideRef.current === "back" ? Math.PI : 0) + dragYaw;
          yawNow += (target - yawNow) * Math.min(1, dt * 7);
          const sway = (gender === "female" ? 0.055 : 0.025) * Math.sin(elapsed * 0.55);
          root.rotation.y = yawNow + sway;
          root.updateMatrixWorld(true);
          renderer.render(scene, camera);
          if (firstFrame) {
            firstFrame = false;
            setStatus("ready");
          }
        };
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
          renderer.dispose();
          dom.remove();
        };
      } catch {
        if (!disposed) {
          setStatus("fallback");
          failRef.current?.();
        }
      }
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, [gender]);

  const vb = parseViewBox(viewBox);
  const toPct = (x: number, y: number) => ({
    x: Math.max(2, Math.min(98, ((x - vb.x) / vb.w) * 100)),
    y: Math.max(2, Math.min(98, ((y - vb.y) / vb.h) * 100)),
  });

  return (
    <div className="bm3" ref={mountRef} data-bm3-status={status} data-gender={gender} data-side={side} />
  );
}
