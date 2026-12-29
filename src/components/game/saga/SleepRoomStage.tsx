"use client";
/**
 * SleepRoomStage —— 夜间房间 + 3D 睡眠模型与模块化换皮舞台
 *
 * 特性：
 *   1. 支持 9 套阶层预设（宫中 3 / 一般 3 / 富有 3）与 9 组独立换皮组件实时混搭（背景 × N）；
 *   2. 5 种 3D 床型统一对齐床面 y = 0.44，兼容既有男/女素体与 public/dolls/sleep/manifest.json 新睡眠 GLB；
 *   3. 3 种外门守卫椅（宫门官椅立戟 / 世家太师椅佩刀 / 客栈旧木椅哨棒）；
 *   4. 双人同榻自动分前后两席挂载，切换组件自动释放旧几何体与材质；
 *   5. 无 WebGL 环境（如 jsdom）自动优雅降级。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ageMark } from "./role-age";
import {
  BED_STYLES,
  CURTAIN_STYLES,
  FABRIC_PALETTES,
  GUARD_CHAIR_STYLES,
  LIGHTING_PRESETS,
  MOOD_FILTERS,
  PROP_SETS,
  ROOM_BACKDROPS,
  WOOD_PALETTES,
  listPresetsByTier,
  resolveRoomSkin,
  type BackdropId,
  type BedStyleId,
  type CurtainStyleId,
  type FabricPaletteId,
  type GuardChairStyleId,
  type LightingPresetId,
  type MoodFilterId,
  type PropSetId,
  type ResolvedRoomSkin,
  type RoomSkinOverrides,
  type RoomSkinPresetId,
  type WoodPaletteId,
} from "@/core/game/room-skin-kit";
import {
  SLEEP_MODEL_DEFAULTS,
  resolveSleepModelSpec,
  type SleepModelManifest,
  type SleepModelSpec,
} from "@/core/game/sleep-model-registry";
import type { SleepActorSlot, SleepSceneView } from "@/core/game/sleep-scene";
import "./SleepRoomStage.css";

type Props = {
  scene: SleepSceneView;
  busy?: boolean;
  compact?: boolean;
  skinId?: RoomSkinPresetId;
  skinOverrides?: RoomSkinOverrides;
  showSkinSwitcher?: boolean;
  stageHeight?: number;
  onSkinChange?: (presetId: RoomSkinPresetId, overrides: RoomSkinOverrides) => void;
  onInspectActor?: (name: string) => void;
  onStealGuardKey?: () => void;
};

type ThreeNS = typeof import("three");

const DEPTH_LABEL: Record<SleepActorSlot["sleepDepth"], string> = {
  light: "浅眠",
  deep: "熟睡",
  sedated: "迷睡",
  awake: "已惊醒",
};

const gltfBufferCache = new Map<string, Promise<ArrayBuffer>>();

function fetchGlbBuffer(url: string): Promise<ArrayBuffer> {
  const hit = gltfBufferCache.get(url);
  if (hit) return hit;
  const p = fetch(url).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.arrayBuffer();
  });
  gltfBufferCache.set(url, p);
  return p;
}

function canUseWebGL(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (/jsdom/i.test(window.navigator?.userAgent || "")) return false;
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

function addBox(
  THREE: ThreeNS,
  parent: import("three").Object3D,
  w: number,
  h: number,
  d: number,
  mat: import("three").Material,
  x: number,
  y: number,
  z: number,
) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function buildBedGeometry(
  THREE: ThreeNS,
  group: import("three").Object3D,
  skin: ResolvedRoomSkin,
  mats: {
    wood: import("three").MeshStandardMaterial;
    dark: import("three").MeshStandardMaterial;
    trim: import("three").MeshStandardMaterial;
    mattress: import("three").MeshStandardMaterial;
    quilt: import("three").MeshStandardMaterial;
    pillow: import("three").MeshStandardMaterial;
    stone: import("three").MeshStandardMaterial;
  },
) {
  const style = skin.bedStyle.id;

  // 地台与床体（所有床型褥垫上表面精确对齐 y = 0.44）
  if (style === "canopy_imperial") {
    // 宫廷重檐鎏金拔步床：双层地台 + 雕栏踏步 + 四柱 + 重檐冠 + 鎏金宝顶
    addBox(THREE, group, 2.75, 0.1, 1.72, mats.dark, 0, 0.05, 0.08);
    addBox(THREE, group, 2.66, 0.02, 1.64, mats.trim, 0, 0.105, 0.08);
    addBox(THREE, group, 2.24, 0.21, 1.24, mats.wood, 0, 0.21, -0.02);
    addBox(THREE, group, 2.08, 0.125, 1.12, mats.mattress, 0, 0.3775, -0.02);
    // 床前踏脚矮阶
    addBox(THREE, group, 0.86, 0.1, 0.28, mats.wood, 0, 0.15, 0.72);
    addBox(THREE, group, 0.88, 0.02, 0.3, mats.trim, 0, 0.205, 0.72);
    // 三面雕花围屏护板
    addBox(THREE, group, 2.18, 0.48, 0.05, mats.wood, 0, 0.54, -0.61);
    addBox(THREE, group, 2.1, 0.06, 0.065, mats.trim, 0, 0.78, -0.61);
    addBox(THREE, group, 0.05, 0.42, 1.16, mats.wood, -1.08, 0.52, -0.02);
    addBox(THREE, group, 0.05, 0.42, 1.16, mats.wood, 1.08, 0.52, -0.02);
    // 四柱 + 重檐廊楣
    for (const px of [-1.07, 1.07]) {
      for (const pz of [-0.6, 0.56]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.06, 2.12, 12), mats.wood);
        post.position.set(px, 1.16, pz);
        group.add(post);
        const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.06, 12), mats.trim);
        ring.position.set(px, 0.34, pz);
        group.add(ring);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 10), mats.trim);
        cap.position.set(px, 2.26, pz);
        group.add(cap);
      }
    }
    // 双层重檐顶冠
    addBox(THREE, group, 2.38, 0.09, 1.38, mats.dark, 0, 2.14, -0.02);
    addBox(THREE, group, 2.44, 0.04, 1.44, mats.trim, 0, 2.19, -0.02);
    addBox(THREE, group, 2.1, 0.11, 1.08, mats.wood, 0, 2.28, -0.02);
    addBox(THREE, group, 2.16, 0.035, 1.14, mats.trim, 0, 2.34, -0.02);
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 8), mats.trim);
    finial.position.set(0, 2.46, -0.02);
    group.add(finial);
  } else if (style === "canopy_manor") {
    // 世家雕花架子床：四高柱 + 围屏 + 踏脚矮凳
    addBox(THREE, group, 2.2, 0.16, 1.22, mats.wood, 0, 0.24, 0);
    addBox(THREE, group, 2.06, 0.12, 1.08, mats.mattress, 0, 0.38, 0);
    for (const lx of [-0.98, 0.98]) {
      for (const lz of [-0.52, 0.52]) {
        addBox(THREE, group, 0.1, 0.18, 0.1, mats.dark, lx, 0.09, lz);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.05, 1.98, 10), mats.dark);
        post.position.set(lx, 1.06, lz);
        group.add(post);
      }
    }
    // 围板与顶框
    addBox(THREE, group, 2.04, 0.36, 0.045, mats.wood, 0, 0.52, -0.54);
    addBox(THREE, group, 2.08, 0.05, 0.055, mats.trim, 0, 0.71, -0.54);
    addBox(THREE, group, 0.045, 0.3, 1.06, mats.wood, -1.01, 0.49, 0);
    addBox(THREE, group, 2.16, 0.07, 0.07, mats.wood, 0, 2.02, -0.54);
    addBox(THREE, group, 2.16, 0.07, 0.07, mats.wood, 0, 2.02, 0.54);
    addBox(THREE, group, 0.07, 0.07, 1.14, mats.trim, -1.01, 2.04, 0);
    addBox(THREE, group, 0.07, 0.07, 1.14, mats.trim, 1.01, 2.04, 0);
    // 踏脚凳
    addBox(THREE, group, 0.72, 0.14, 0.28, mats.dark, 0, 0.07, 0.78);
    addBox(THREE, group, 0.76, 0.03, 0.3, mats.trim, 0, 0.15, 0.78);
  } else if (style === "moon_arch") {
    // 香闺圆月拱门卧榻：弧形月洞门框 + 柔曲线床栏
    addBox(THREE, group, 2.22, 0.18, 1.24, mats.wood, 0, 0.23, 0);
    addBox(THREE, group, 2.06, 0.12, 1.1, mats.mattress, 0, 0.38, 0);
    for (const lx of [-0.98, 0.98]) {
      for (const lz of [-0.52, 0.52]) {
        addBox(THREE, group, 0.09, 0.15, 0.09, mats.dark, lx, 0.075, lz);
      }
    }
    const archBack = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.058, 12, 32, Math.PI), mats.wood);
    archBack.position.set(0, 0.65, -0.56);
    group.add(archBack);
    const archTrim = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.02, 10, 32, Math.PI), mats.trim);
    archTrim.position.set(0, 0.65, -0.54);
    group.add(archTrim);
    const archFront = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.04, 10, 32, Math.PI), mats.trim);
    archFront.position.set(0, 0.65, 0.56);
    group.add(archFront);
    for (const px of [-0.95, 0.95]) {
      addBox(THREE, group, 0.07, 0.45, 0.07, mats.wood, px, 0.44, -0.56);
      addBox(THREE, group, 0.06, 0.45, 0.06, mats.wood, px, 0.44, 0.56);
      addBox(THREE, group, 0.06, 0.06, 1.16, mats.trim, px, 0.65, 0);
    }
    // 顶部横连杆
    addBox(THREE, group, 0.06, 0.06, 1.16, mats.trim, 0, 1.6, 0);
  } else if (style === "simple_kang") {
    // 民居暖炕矮榻：青砖砌基 + 苇席边缘 + 矮炕桌
    addBox(THREE, group, 2.38, 0.31, 1.38, mats.stone, 0, 0.155, 0);
    addBox(THREE, group, 2.42, 0.03, 1.42, mats.dark, 0, 0.315, 0);
    addBox(THREE, group, 2.24, 0.11, 1.24, mats.mattress, 0, 0.385, 0);
    // 砖炕沿小木棱与炕头矮壁
    addBox(THREE, group, 2.36, 0.24, 0.06, mats.dark, 0, 0.45, -0.68);
    addBox(THREE, group, 0.46, 0.18, 0.38, mats.wood, 0.82, 0.53, -0.34);
  } else {
    // timber_frame —— 客栈素木架床
    addBox(THREE, group, 2.15, 0.14, 1.18, mats.wood, 0, 0.25, 0);
    addBox(THREE, group, 2.02, 0.12, 1.06, mats.mattress, 0, 0.38, 0);
    for (const px of [-1.02, 1.02]) {
      for (const pz of [-0.54, 0.54]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 2.02, 10), mats.dark);
        post.position.set(px, 1.01, pz);
        group.add(post);
      }
    }
    addBox(THREE, group, 2.14, 0.06, 0.06, mats.wood, 0, 2.0, -0.54);
    addBox(THREE, group, 2.14, 0.06, 0.06, mats.wood, 0, 2.0, 0.54);
    addBox(THREE, group, 0.06, 0.28, 1.08, mats.wood, -1.04, 0.52, 0);
  }

  // 通用枕头与叠被（按织物色板切换）
  addBox(THREE, group, 0.3, 0.11, 0.44, mats.pillow, -0.78, 0.485, -0.22);
  addBox(THREE, group, 0.3, 0.11, 0.44, mats.pillow, -0.78, 0.485, 0.22);
  addBox(THREE, group, 1.14, 0.11, 1.04, mats.quilt, 0.32, 0.48, 0);
  addBox(THREE, group, 0.08, 0.115, 1.05, mats.trim, -0.25, 0.482, 0);
}

function buildCurtainGeometry(
  THREE: ThreeNS,
  group: import("three").Object3D,
  skin: ResolvedRoomSkin,
  mats: {
    veil: import("three").MeshStandardMaterial;
    trim: import("three").MeshStandardMaterial;
    wood: import("three").MeshStandardMaterial;
  },
) {
  const c = skin.curtainStyle.id;
  if (c === "none") return;

  if (c === "back_veil") {
    const veil = new THREE.Mesh(new THREE.PlaneGeometry(2.02, 1.56), mats.veil);
    veil.position.set(0, 1.24, -0.53);
    group.add(veil);
    return;
  }

  if (c === "bamboo_blind") {
    const slats = 11;
    for (let i = 0; i < slats; i++) {
      addBox(THREE, group, 2.0, 0.045, 0.015, mats.wood, 0, 1.92 - i * 0.075, -0.52);
    }
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.04, 10), mats.trim);
    roll.rotation.z = Math.PI / 2;
    roll.position.set(0, 1.1, -0.52);
    group.add(roll);
    return;
  }

  // double_drape / imperial_gold：后纱 + 左右半束前帘
  const back = new THREE.Mesh(new THREE.PlaneGeometry(2.06, 1.66), mats.veil);
  back.position.set(0, 1.22, -0.53);
  group.add(back);

  for (const sx of [-1, 1]) {
    const px = sx * 0.96;
    const drape = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 1.56), mats.veil);
    drape.position.set(px * 0.84, 1.24, 0.54);
    drape.rotation.y = sx < 0 ? 0.12 : -0.12;
    group.add(drape);
    // 紧贴床柱与帷幔收束处的细束带环
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.012, 8, 16), mats.trim);
    tie.rotation.x = Math.PI / 2;
    tie.position.set(px * 0.94, 0.96, 0.55);
    group.add(tie);
  }

  if (c === "imperial_gold") {
    // 顶部厚重金穗横楣
    addBox(THREE, group, 2.16, 0.2, 0.04, mats.veil, 0, 1.94, 0.56);
    addBox(THREE, group, 2.2, 0.045, 0.055, mats.trim, 0, 1.84, 0.57);
    for (let i = -4; i <= 4; i++) {
      const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.14, 6), mats.trim);
      tassel.position.set(i * 0.24, 1.77, 0.57);
      tassel.rotation.x = Math.PI;
      group.add(tassel);
    }
  }
}

function buildPropSetGeometry(
  THREE: ThreeNS,
  group: import("three").Object3D,
  skin: ResolvedRoomSkin,
  mats: {
    wood: import("three").MeshStandardMaterial;
    dark: import("three").MeshStandardMaterial;
    trim: import("three").MeshStandardMaterial;
    flame: import("three").MeshBasicMaterial;
    ceramic: import("three").MeshStandardMaterial;
  },
) {
  const p = skin.propSet.id;
  if (p === "none") return;

  // 床畔小灯烛台（灯盘 + 烛身 + 暖焰，除 none 外均保留）
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.11, 0.5, 10), mats.dark);
  stand.position.set(1.26, 0.25, 0.42);
  group.add(stand);
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.04, 12), mats.trim);
  dish.position.set(1.26, 0.52, 0.42);
  group.add(dish);
  const candleStick = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.18, 10), new THREE.MeshStandardMaterial({ color: 0xf4ead2, roughness: 0.75 }));
  candleStick.position.set(1.26, 0.62, 0.42);
  group.add(candleStick);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.09, 8), mats.flame);
  flame.position.set(1.26, 0.75, 0.42);
  group.add(flame);

  if (p === "imperial_screen") {
    // 三折鎏金屏风 + 鹤足香炉 + 宫灯立架
    for (let i = -1; i <= 1; i++) {
      const panel = addBox(THREE, group, 0.62, 1.48, 0.04, mats.wood, -1.62 + i * 0.54, 0.74, -0.78 + Math.abs(i) * 0.18);
      panel.rotation.y = i * 0.28;
      const border = addBox(THREE, group, 0.66, 0.05, 0.05, mats.trim, -1.62 + i * 0.54, 1.48, -0.78 + Math.abs(i) * 0.18);
      border.rotation.y = i * 0.28;
    }
    const censerBase = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.36, 10), mats.trim);
    censerBase.position.set(-1.35, 0.18, 0.42);
    group.add(censerBase);
    const censerBowl = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), mats.trim);
    censerBowl.scale.set(1, 0.68, 1);
    censerBowl.position.set(-1.35, 0.44, 0.42);
    group.add(censerBowl);
    // 宫灯立架
    addBox(THREE, group, 0.05, 1.42, 0.05, mats.dark, 1.48, 0.71, -0.25);
    const lamp = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), mats.flame);
    lamp.position.set(1.48, 1.38, -0.25);
    group.add(lamp);
  } else if (p === "manor_vanity") {
    // 梳妆台 + 铜镜 + 锦匣 + 火盆
    addBox(THREE, group, 0.78, 0.56, 0.44, mats.wood, -1.58, 0.28, 0.16);
    addBox(THREE, group, 0.82, 0.04, 0.48, mats.trim, -1.58, 0.58, 0.16);
    const mirror = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.03, 20), mats.trim);
    mirror.rotation.z = Math.PI / 2;
    mirror.rotation.y = Math.PI / 2.2;
    mirror.position.set(-1.62, 0.84, 0.06);
    group.add(mirror);
    addBox(THREE, group, 0.22, 0.11, 0.16, mats.dark, -1.36, 0.64, 0.2);
    const brazier = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.14, 0.2, 12), mats.trim);
    brazier.position.set(1.38, 0.1, -0.18);
    group.add(brazier);
    const ember = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), mats.flame);
    ember.scale.set(1, 0.35, 1);
    ember.position.set(1.38, 0.21, -0.18);
    group.add(ember);
  } else if (p === "scholar_shelf") {
    // 博古架 + 青花瓷瓶 + 卷轴
    addBox(THREE, group, 0.92, 1.56, 0.28, mats.dark, -1.62, 0.78, -0.62);
    for (const sy of [0.36, 0.8, 1.24]) {
      addBox(THREE, group, 0.88, 0.04, 0.29, mats.wood, -1.62, sy, -0.62);
    }
    const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.11, 0.28, 12), mats.ceramic);
    vase.position.set(-1.42, 0.96, -0.62);
    group.add(vase);
    const vase2 = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), mats.ceramic);
    vase2.position.set(-1.82, 0.5, -0.62);
    group.add(vase2);
    const scroll = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.38, 8), mats.trim);
    scroll.rotation.z = Math.PI / 2;
    scroll.position.set(-1.58, 1.3, -0.62);
    group.add(scroll);
  } else if (p === "tea_table") {
    // 矮几 + 茶壶茶盏
    addBox(THREE, group, 0.68, 0.06, 0.5, mats.wood, 1.48, 0.38, -0.15);
    for (const lx of [1.2, 1.76]) {
      for (const lz of [-0.34, 0.04]) {
        addBox(THREE, group, 0.06, 0.36, 0.06, mats.dark, lx, 0.18, lz);
      }
    }
    const pot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 10), mats.ceramic);
    pot.position.set(1.42, 0.48, -0.15);
    group.add(pot);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.026, 0.055, 8), mats.ceramic);
    cup.position.set(1.62, 0.44, -0.06);
    group.add(cup);
  } else if (p === "inn_chest") {
    // 包铁行旅木箱 + 陶壶 + 矮凳
    addBox(THREE, group, 0.68, 0.4, 0.44, mats.wood, -1.5, 0.2, 0.3);
    addBox(THREE, group, 0.7, 0.04, 0.04, mats.trim, -1.5, 0.32, 0.52);
    addBox(THREE, group, 0.04, 0.42, 0.46, mats.trim, -1.78, 0.2, 0.3);
    addBox(THREE, group, 0.04, 0.42, 0.46, mats.trim, -1.22, 0.2, 0.3);
    const jug = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.22, 10), mats.ceramic);
    jug.position.set(1.38, 0.11, -0.2);
    group.add(jug);
  }
}

function buildGuardChairGeometry(
  THREE: ThreeNS,
  group: import("three").Object3D,
  skin: ResolvedRoomSkin,
  mats: {
    wood: import("three").MeshStandardMaterial;
    dark: import("three").MeshStandardMaterial;
    trim: import("three").MeshStandardMaterial;
    flame: import("three").MeshBasicMaterial;
  },
) {
  const g = skin.guardChair;
  const stepMat = new THREE.MeshStandardMaterial({ color: g.stepColor, roughness: 0.88 });
  const pillarMat = new THREE.MeshStandardMaterial({ color: g.pillarTint, roughness: 0.68 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xaab4bc, roughness: 0.3, metalness: 0.75 });

  // 台阶
  addBox(THREE, group, 2.75, 0.14, 1.9, stepMat, 0, -0.07, 0);
  if (g.id === "palace_bench") {
    addBox(THREE, group, 2.8, 0.025, 1.95, mats.trim, 0, 0.01, 0);
  }

  // 座椅主体
  const seatW = g.id === "common_stool" ? 0.58 : 0.74;
  const seatD = g.id === "common_stool" ? 0.52 : 0.64;
  addBox(THREE, group, seatW, 0.07, seatD, mats.wood, 0, 0.45, 0);
  const backH = g.id === "palace_bench" ? 0.96 : g.id === "manor_armchair" ? 0.78 : 0.6;
  addBox(THREE, group, seatW, backH, 0.07, mats.wood, 0, 0.48 + backH / 2, -seatD / 2 + 0.03);
  if (g.id !== "common_stool") {
    // 扶手圈椅 / 官椅鎏金帽
    for (const ax of [-seatW / 2 + 0.04, seatW / 2 - 0.04]) {
      addBox(THREE, group, 0.06, 0.24, seatD - 0.12, mats.dark, ax, 0.6, 0.02);
      addBox(THREE, group, 0.07, 0.04, seatD - 0.1, mats.trim, ax, 0.72, 0.02);
    }
    addBox(THREE, group, seatW + 0.08, 0.06, 0.09, mats.trim, 0, 0.48 + backH, -seatD / 2 + 0.03);
  }
  for (const lx of [-seatW / 2 + 0.06, seatW / 2 - 0.06]) {
    for (const lz of [-seatD / 2 + 0.06, seatD / 2 - 0.06]) {
      addBox(THREE, group, 0.06, 0.45, 0.06, mats.dark, lx, 0.225, lz);
    }
  }

  // 门柱与风灯
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(g.id === "palace_bench" ? 0.15 : 0.11, g.id === "palace_bench" ? 0.16 : 0.12, 2.55, 14), pillarMat);
  pillar.position.set(-1.02, 1.27, -0.4);
  group.add(pillar);
  const hook = addBox(THREE, group, 0.3, 0.04, 0.04, mats.trim, -0.86, 2.12, -0.25);
  hook.rotation.y = 0.25;
  const lantern = new THREE.Mesh(
    g.id === "palace_bench" ? new THREE.OctahedronGeometry(0.16, 0) : new THREE.CylinderGeometry(0.11, 0.09, 0.26, 8),
    mats.flame,
  );
  lantern.position.set(-0.74, 1.94, -0.18);
  group.add(lantern);

  // 随身兵器：宫廷立戟 / 世家佩刀 / 巡夜哨棒
  if (g.weapon === "halberd") {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 1.95, 8), mats.dark);
    shaft.position.set(0.56, 0.98, -0.18);
    shaft.rotation.z = -0.1;
    group.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.28, 4), metalMat);
    tip.position.set(0.66, 2.02, -0.18);
    tip.rotation.z = -0.1;
    group.add(tip);
    const crescent = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.02, 6, 12, Math.PI), metalMat);
    crescent.position.set(0.7, 1.84, -0.18);
    crescent.rotation.z = -1.6;
    group.add(crescent);
  } else if (g.weapon === "sabre") {
    const blade = addBox(THREE, group, 0.045, 1.12, 0.09, metalMat, 0.52, 0.56, -0.16);
    blade.rotation.z = -0.18;
    addBox(THREE, group, 0.14, 0.03, 0.14, mats.trim, 0.59, 0.92, -0.16);
  } else {
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, 1.48, 8), mats.wood);
    staff.position.set(0.48, 0.74, -0.16);
    staff.rotation.z = -0.2;
    group.add(staff);
  }
}

export function SleepRoomStage({
  scene,
  busy,
  compact = false,
  skinId,
  skinOverrides,
  showSkinSwitcher = true,
  stageHeight,
  onSkinChange,
  onInspectActor,
  onStealGuardKey,
}: Props) {
  const [open, setOpen] = useState(true);
  const [skinPanelOpen, setSkinPanelOpen] = useState(false);
  const [localPresetId, setLocalPresetId] = useState<RoomSkinPresetId>(skinId || scene.skinId || "common_inn");
  const [localOverrides, setLocalOverrides] = useState<RoomSkinOverrides>(skinOverrides || {});
  const [focusIdx, setFocusIdx] = useState(0);
  const [viewMode, setViewMode] = useState<"near" | "wide">("near");
  const [manifest, setManifest] = useState<SleepModelManifest | null>(null);
  const [webglState, setWebglState] = useState<"checking" | "ready" | "fallback">("checking");
  const [loadNote, setLoadNote] = useState("");
  const mountRef = useRef<HTMLDivElement | null>(null);
  const yawRef = useRef(0);

  const activePresetId = skinId ?? localPresetId;
  const activeOverrides = skinOverrides ?? localOverrides;
  const skin = useMemo(
    () => resolveRoomSkin(activePresetId, activeOverrides, scene.mode),
    [activePresetId, activeOverrides, scene.mode],
  );
  const presetsByTier = useMemo(() => listPresetsByTier(), []);

  useEffect(() => {
    if (!skinId && scene.skinId) {
      setLocalPresetId(scene.skinId);
      setLocalOverrides({});
    }
  }, [skinId, scene.skinId]);

  const applyPreset = (id: RoomSkinPresetId) => {
    setLocalPresetId(id);
    setLocalOverrides({});
    onSkinChange?.(id, {});
  };
  const applyOverride = <K extends keyof RoomSkinOverrides>(key: K, val: RoomSkinOverrides[K]) => {
    const next = { ...activeOverrides, [key]: val };
    setLocalOverrides(next);
    onSkinChange?.(activePresetId, next);
  };

  const actor = scene.actors[Math.min(focusIdx, Math.max(0, scene.actors.length - 1))] || null;
  const actorsKey = scene.actors.map((a) => `${a.name}:${a.gender}:${a.awake ? 1 : 0}:${a.modelSlot}`).join("|");
  const spec: SleepModelSpec | null = useMemo(
    () => (actor ? resolveSleepModelSpec(actor.modelSlot, manifest) : null),
    [actor?.modelSlot, manifest],
  );

  // 动态读取 /dolls/sleep/manifest.json，同事放进新 GLB 改 ready=true 即可秒接
  useEffect(() => {
    let alive = true;
    if (typeof fetch !== "function") return;
    fetch("/dolls/sleep/manifest.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (alive && data && typeof data === "object") setManifest(data as SleepModelManifest);
      })
      .catch(() => {
        if (alive) setManifest({ version: 1, slots: SLEEP_MODEL_DEFAULTS });
      });
    return () => {
      alive = false;
    };
  }, []);

  // Three.js 参数化换皮场景：随 skin / actorsKey / viewMode 实时重构并彻底释放旧资源
  useEffect(() => {
    if (!open || !scene.active || !actor || !spec) return;
    if (!canUseWebGL()) {
      setWebglState("fallback");
      return;
    }
    const host = mountRef.current;
    if (!host) return;

    let disposed = false;
    let raf = 0;
    let cleanupFn = () => {};

    (async () => {
      try {
        const [THREE, { GLTFLoader }] = await Promise.all([
          import("three"),
          import("three/examples/jsm/loaders/GLTFLoader.js"),
        ]);
        if (disposed || !mountRef.current) return;

        const host = mountRef.current;
        if (!host) return;
        const w = Math.max(240, host.clientWidth || 560);
        const h = Math.max(160, host.clientHeight || stageHeight || (compact ? 185 : 240));

        const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.18;
        host.replaceChildren(renderer.domElement);

        const world = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 40);
        const stageGroup = new THREE.Group();
        const furnitureGroup = new THREE.Group();
        stageGroup.add(furnitureGroup);
        world.add(stageGroup);

        // 参数化三点光源 + 悬浮微粒（金屑/火星/月尘/风灯微光）
        const lt = skin.lighting;
        const hemi = new THREE.HemisphereLight(lt.hemiSky, lt.hemiGround, lt.hemiIntensity);
        world.add(hemi);
        const keyLight = new THREE.DirectionalLight(lt.keyColor, lt.keyIntensity);
        keyLight.position.set(-2.4, 3.2, 1.6);
        world.add(keyLight);
        const accentLight = new THREE.PointLight(lt.accentColor, lt.accentIntensity, 8.5, 1.35);
        accentLight.position.set(scene.mode === "door_guard" ? -0.9 : 1.1, scene.mode === "door_guard" ? 2.1 : 1.15, 0.7);
        world.add(accentLight);

        // 漂浮粒子
        let particles: import("three").Points | null = null;
        if (lt.particleCount > 0) {
          const pts = new Float32Array(lt.particleCount * 3);
          for (let i = 0; i < lt.particleCount; i++) {
            pts[i * 3] = (Math.random() - 0.5) * 3.8;
            pts[i * 3 + 1] = 0.25 + Math.random() * 2.2;
            pts[i * 3 + 2] = (Math.random() - 0.5) * 2.2;
          }
          const pGeo = new THREE.BufferGeometry();
          pGeo.setAttribute("position", new THREE.BufferAttribute(pts, 3));
          const pMat = new THREE.PointsMaterial({
            color: lt.particleColor,
            size: 0.036,
            transparent: true,
            opacity: lt.particleOpacity,
            depthWrite: false,
          });
          particles = new THREE.Points(pGeo, pMat);
          world.add(particles);
        }

        // 参数化材质库
        const mats = {
          wood: new THREE.MeshStandardMaterial({ color: skin.wood.primary, roughness: skin.wood.roughness, metalness: 0.08 }),
          dark: new THREE.MeshStandardMaterial({ color: skin.wood.dark, roughness: Math.min(0.95, skin.wood.roughness + 0.08), metalness: 0.06 }),
          trim: new THREE.MeshStandardMaterial({ color: skin.wood.trim, roughness: 0.34, metalness: skin.wood.trimMetalness }),
          mattress: new THREE.MeshStandardMaterial({ color: skin.fabric.mattress, roughness: 0.92 }),
          quilt: new THREE.MeshStandardMaterial({ color: skin.fabric.quilt, roughness: 0.9 }),
          pillow: new THREE.MeshStandardMaterial({ color: skin.fabric.pillow, roughness: 0.88 }),
          veil: new THREE.MeshStandardMaterial({ color: skin.fabric.veil, transparent: true, opacity: skin.fabric.veilOpacity, side: THREE.DoubleSide, roughness: 0.95 }),
          stone: new THREE.MeshStandardMaterial({ color: 0x45494a, roughness: 0.9 }),
          ceramic: new THREE.MeshStandardMaterial({ color: 0xd5e2e8, roughness: 0.28, metalness: 0.1 }),
          flame: new THREE.MeshBasicMaterial({ color: lt.flameColor }),
        };

        if (scene.mode === "room_bed") {
          buildBedGeometry(THREE, furnitureGroup, skin, mats);
          buildCurtainGeometry(THREE, furnitureGroup, skin, mats);
          buildPropSetGeometry(THREE, furnitureGroup, skin, mats);
        } else {
          buildGuardChairGeometry(THREE, furnitureGroup, skin, mats);
        }

        const setCamera = () => {
          const near = viewMode === "near";
          if (scene.mode === "room_bed") {
            camera.position.set(near ? 2.08 : 2.95, near ? 1.72 : 2.25, near ? 3.05 : 4.15);
            camera.lookAt(-0.1, 0.72, 0);
          } else {
            camera.position.set(near ? 1.25 : 2.0, near ? 1.5 : 1.85, near ? 2.55 : 3.45);
            camera.lookAt(0, 0.88, -0.06);
          }
        };
        setCamera();

        // 先立即渲染 3D 家具与氛围灯光，杜绝换皮/加载期间出现空白画布
        setWebglState("ready");
        renderer.render(world, camera);

        let dragging = false;
        let lastX = 0;
        const onDown = (ev: PointerEvent) => { dragging = true; lastX = ev.clientX; };
        const onMove = (ev: PointerEvent) => {
          if (!dragging) return;
          yawRef.current += (ev.clientX - lastX) * 0.008;
          lastX = ev.clientX;
        };
        const onUp = () => { dragging = false; };
        renderer.domElement.addEventListener("pointerdown", onDown);
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);

        const mixers: import("three").AnimationMixer[] = [];
        const breathTargets: Array<{ spine?: import("three").Object3D; head?: import("three").Object3D; spineBaseX: number; headBaseX: number; awake: boolean; phase: number }> = [];

        const startTime = performance.now();
        let lastTime = startTime;
        const animate = () => {
          if (disposed) return;
          raf = requestAnimationFrame(animate);
          const now = performance.now();
          const dt = Math.min(0.1, (now - lastTime) / 1000);
          lastTime = now;
          const t = (now - startTime) / 1000;
          for (const m of mixers) m.update(dt);
          stageGroup.rotation.y = yawRef.current;
          accentLight.intensity = lt.accentIntensity * (0.94 + Math.sin(t * 4.3) * 0.06 + Math.cos(t * 7.1) * 0.03);
          if (particles) {
            particles.rotation.y = t * 0.06;
            particles.position.y = Math.sin(t * 0.9) * 0.06;
          }
          for (const bt of breathTargets) {
            if (!bt.awake) {
              if (bt.spine) bt.spine.rotation.x = bt.spineBaseX + Math.sin(t * 1.4 + bt.phase) * 0.045;
              if (bt.head && scene.mode === "door_guard") {
                const nod = Math.sin(t * 0.75);
                bt.head.rotation.x = bt.headBaseX + 0.28 + Math.max(0, nod) * 0.16;
              }
            }
          }
          renderer.render(world, camera);
        };
        animate();

        // 异步加载 3D 角色模型（走 ArrayBuffer 缓存 + 包围盒自动贴合枕头与床面 y=0.44）
        const loader = new GLTFLoader();
        const visibleActors = scene.mode === "room_bed" ? scene.actors.slice(0, 2) : scene.actors.slice(0, 1);
        let anyCustom = false;

        try {
          for (let i = 0; i < visibleActors.length; i++) {
            const act = visibleActors[i];
            const actSpec = resolveSleepModelSpec(act.modelSlot, manifest);
            const buf = await fetchGlbBuffer(actSpec.url);
            if (disposed) return;
            const gltf = await loader.parseAsync(buf.slice(0), "/dolls/");
            if (disposed) return;
            const root = gltf.scene;
            if (actSpec.isCustom) anyCustom = true;

            if (gltf.animations && gltf.animations.length > 0) {
              const mixer = new THREE.AnimationMixer(root);
              const clip =
                actSpec.preferredClips.map((n) => gltf.animations.find((c) => c.name === n)).find(Boolean) ||
                gltf.animations[0];
              if (clip) mixer.clipAction(clip).play();
              mixers.push(mixer);
            }

            let spineBone: import("three").Object3D | undefined;
            let headBone: import("three").Object3D | undefined;
            root.traverse((o) => {
              if (!spineBone && /spine|chest/i.test(o.name)) spineBone = o;
              if (!headBone && /head/i.test(o.name)) headBone = o;
            });
            breathTargets.push({
              spine: spineBone,
              head: headBone,
              spineBaseX: spineBone?.rotation.x ?? 0,
              headBaseX: headBone?.rotation.x ?? 0,
              awake: act.awake,
              phase: i * 1.4,
            });

            if (actSpec.isCustom) {
              root.position.set(...actSpec.mount.position);
              root.rotation.set(...actSpec.mount.rotation);
              root.scale.setScalar(actSpec.mount.scale);
              if (visibleActors.length > 1) root.position.z += i === 0 ? -0.24 : 0.24;
            } else {
              const baseScale = visibleActors.length > 1 ? 0.78 : act.gender === "female" ? 0.88 : 0.9;
              root.scale.setScalar(baseScale);
              if (scene.mode === "room_bed") {
                const slotZ = visibleActors.length > 1 ? (i === 0 ? -0.24 : 0.24) : 0.0;
                if (!act.awake) {
                  // 尝试收拢默认站姿 T-Pose 的左右上臂，避免躺床时呈大字形伸出床外
                  root.traverse((o) => {
                    if (/upper.?arm|arm_?[lr]$/i.test(o.name)) {
                      if (/left|_l\b|\.l\b/i.test(o.name)) o.rotation.z += 1.05;
                      else if (/right|_r\b|\.r\b/i.test(o.name)) o.rotation.z -= 1.05;
                    }
                  });
                  // 正确朝向：头朝左红枕头(-x)、脚朝右被褥(+x)、面部朝上(+y)
                  root.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
                  root.position.set(0, 0, 0);
                  root.updateMatrixWorld(true);
                  const box = new THREE.Box3().setFromObject(root);
                  const targetHeadX = -0.86;
                  const targetBedY = 0.44;
                  root.position.x = targetHeadX - box.min.x;
                  root.position.y = targetBedY - box.min.y;
                  root.position.z = slotZ - (box.min.z + box.max.z) / 2;
                } else {
                  root.rotation.set(0, 0.25, 0);
                  root.position.set(-0.2, 0.44, slotZ);
                }
              } else {
                // 外门守卫椅打盹：对齐椅面与青石阶
                root.rotation.set(0, 0, 0);
                root.position.set(0, 0, 0);
                root.updateMatrixWorld(true);
                const box = new THREE.Box3().setFromObject(root);
                root.position.y = 0 - box.min.y;
                root.position.z = act.awake ? 0.22 : 0.12;
              }
            }
            stageGroup.add(root);
          }
          setLoadNote(
            anyCustom
              ? "已接入新睡眠 3D 模型"
              : `${skin.bedStyle.label} · ${skin.curtainStyle.label} · 模型已贴合 · 预留新 GLB 插槽`,
          );
        } catch {
          setLoadNote("3D 模型加载失败，已保留参数化房间道具");
        }

        cleanupFn = () => {
          disposed = true;
          cancelAnimationFrame(raf);
          renderer.domElement.removeEventListener("pointerdown", onDown);
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          furnitureGroup.traverse((obj) => {
            const mesh = obj as import("three").Mesh;
            if (mesh.geometry) mesh.geometry.dispose();
            const mat = mesh.material as import("three").Material | import("three").Material[] | undefined;
            if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
            else if (mat) mat.dispose();
          });
          if (particles) {
            particles.geometry.dispose();
            (particles.material as import("three").Material).dispose();
          }
          renderer.dispose();
          if (host.contains(renderer.domElement)) host.removeChild(renderer.domElement);
        };
      } catch {
        if (!disposed) setWebglState("fallback");
      }
    })();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      cleanupFn();
    };
  }, [open, scene.active, scene.mode, actorsKey, skin, viewMode, compact, stageHeight, manifest, actor?.name, spec?.url]);

  if (!scene.active) return null;

  return (
    <section
      className={`srs-shell${compact ? " srs-compact" : ""}${scene.mode === "door_guard" ? " srs-guard" : " srs-bed"}`}
      data-sleep-mode={scene.mode}
      data-skin-preset={skin.presetId}
      data-skin-tier={skin.tier}
      style={{
        borderColor: `${skin.moodFilter.borderAccent}90`,
        borderLeftColor: skin.moodFilter.borderAccent,
        backgroundColor: skin.moodFilter.panelBg,
        ...(stageHeight ? ({ "--srs-height": `${stageHeight}px` } as React.CSSProperties) : null),
      }}
      aria-label={scene.roomTitle}
    >
      <img
        className="srs-backdrop"
        src={skin.backdrop.url}
        alt=""
        aria-hidden="true"
        style={{ filter: skin.moodFilter.cssFilter }}
      />
      <div className="srs-tint" style={{ background: skin.moodFilter.tintGradient }} aria-hidden="true" />
      <div className="srs-vignette" style={{ background: skin.moodFilter.vignetteCss }} aria-hidden="true" />
      <div className="srs-glow" style={{ background: skin.moodFilter.glowCss }} aria-hidden="true" />

      <header className="srs-head">
        <div>
          <strong>
            <span className="srs-tier-pill" style={{ borderColor: skin.badgeColor, color: skin.badgeColor }}>
              {skin.tierLabel}
            </span>
            {scene.mode === "door_guard" ? "外门值守" : "夜宿卧榻"} · {scene.roomTitle}
          </strong>
          <small>
            {skin.name} · {scene.mode === "door_guard" ? "椅子打盹槽 · 1 席" : `床榻容纳 ${scene.actors.length}/${scene.capacity} 席`}
          </small>
        </div>
        <div className="srs-head-btns">
          {scene.actors.length > 1 && scene.actors.map((a, idx) => (
            <button
              key={a.name}
              type="button"
              aria-pressed={idx === focusIdx}
              onClick={() => setFocusIdx(idx)}
            >
              {a.name}
            </button>
          ))}
          {showSkinSwitcher && (
            <button
              type="button"
              aria-pressed={skinPanelOpen}
              data-sleep-action="toggle-skin-drawer"
              onClick={() => setSkinPanelOpen((v) => !v)}
            >
              换皮
            </button>
          )}
          <button type="button" onClick={() => setViewMode((m) => (m === "near" ? "wide" : "near"))}>
            {viewMode === "near" ? "全景" : "近景"}
          </button>
          <button type="button" onClick={() => setOpen((o) => !o)}>
            {open ? "收起3D" : "展开3D"}
          </button>
        </div>
      </header>

      {showSkinSwitcher && skinPanelOpen && (
        <div className="srs-skin-drawer" role="region" aria-label="快速换皮">
          <div className="srs-skin-tiers">
            {(["palace", "common", "wealthy"] as const).map((tier) => (
              <div key={tier} className="srs-tier-row">
                <span className="srs-tier-name">{tier === "palace" ? "宫中" : tier === "common" ? "一般" : "富有"}</span>
                {presetsByTier[tier].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={activePresetId === p.id && Object.keys(activeOverrides).length === 0}
                    onClick={() => applyPreset(p.id)}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="srs-mini-selects">
            <label>
              底图
              <select value={skin.backdrop.id} onChange={(e) => applyOverride("backdrop", e.target.value as BackdropId)}>
                {ROOM_BACKDROPS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
              </select>
            </label>
            <label>
              氛围
              <select value={skin.moodFilter.id} onChange={(e) => applyOverride("moodFilter", e.target.value as MoodFilterId)}>
                {MOOD_FILTERS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
            <label>
              床型
              <select value={skin.bedStyle.id} onChange={(e) => applyOverride("bedStyle", e.target.value as BedStyleId)}>
                {BED_STYLES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
              </select>
            </label>
            <label>
              帷幔
              <select value={skin.curtainStyle.id} onChange={(e) => applyOverride("curtainStyle", e.target.value as CurtainStyleId)}>
                {CURTAIN_STYLES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </label>
            <label>
              木色
              <select value={skin.wood.id} onChange={(e) => applyOverride("wood", e.target.value as WoodPaletteId)}>
                {WOOD_PALETTES.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
              </select>
            </label>
            <label>
              织物
              <select value={skin.fabric.id} onChange={(e) => applyOverride("fabric", e.target.value as FabricPaletteId)}>
                {FABRIC_PALETTES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </select>
            </label>
            <label>
              配饰
              <select value={skin.propSet.id} onChange={(e) => applyOverride("propSet", e.target.value as PropSetId)}>
                {PROP_SETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
            <label>
              灯光
              <select value={skin.lighting.id} onChange={(e) => applyOverride("lighting", e.target.value as LightingPresetId)}>
                {LIGHTING_PRESETS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
              </select>
            </label>
            <label>
              守卫椅
              <select value={skin.guardChair.id} onChange={(e) => applyOverride("guardChair", e.target.value as GuardChairStyleId)}>
                {GUARD_CHAIR_STYLES.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
              </select>
            </label>
          </div>
        </div>
      )}

      {open && (
        <div className="srs-stage-body">
          <div
            className="srs-canvas-wrap"
            data-webgl={webglState}
            data-model-custom={spec?.isCustom ? "1" : "0"}
          >
            <div ref={mountRef} className="srs-canvas-host" />
            {webglState !== "ready" && actor && (
              <div className="srs-fallback-slot">
                <i className="srs-furniture-icon" aria-hidden="true">
                  {scene.mode === "door_guard" ? "椅" : "榻"}
                </i>
                <div>
                  <b>{actor.name} · {ageMark(actor.age)} · {actor.gender === "female" ? "女" : "男"}</b>
                  <small>{actor.role} · {DEPTH_LABEL[actor.sleepDepth]} · {skin.name}</small>
                </div>
              </div>
            )}
            {actor && !actor.awake && (
              <span className="srs-zzz" aria-hidden="true">Zzz</span>
            )}
            <span className="srs-skin-badge">
              {skin.backdrop.label} × {skin.moodFilter.label} × {scene.mode === "door_guard" ? skin.guardChair.label : skin.bedStyle.label}
            </span>
          </div>

          <div className="srs-meta">
            {actor && (
              <div className="srs-actor-chip">
                <span className={`srs-depth srs-depth-${actor.sleepDepth}`}>{DEPTH_LABEL[actor.sleepDepth]}</span>
                <b>{actor.name}</b>
                <span>{ageMark(actor.age)} · {actor.gender === "female" ? "女" : "男"} · {actor.role}</span>
                {onInspectActor && scene.mode !== "door_guard" && (
                  <button type="button" className="srs-link-btn" onClick={() => onInspectActor(actor.name)}>
                    角色卡
                  </button>
                )}
              </div>
            )}
            <p className="srs-atmo">{scene.atmosphere}</p>
            <div className="srs-foot">
              <small className="srs-slot-note">
                {spec?.isCustom ? `新模型：${spec.label}` : `插槽 ${spec?.slot || ""} · ${loadNote || "预留新 3D 睡眠模型位"}`}
              </small>
              {scene.canStealGuardKey && onStealGuardKey && (
                <button
                  type="button"
                  className="srs-key-btn"
                  disabled={busy}
                  data-sleep-action="steal-guard-key"
                  onClick={onStealGuardKey}
                >
                  趁打盹摸门房钥匙
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
