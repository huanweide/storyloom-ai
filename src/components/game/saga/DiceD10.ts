"use client";

/**
 * 真十面骰（pentagonal trapezohedron / 五角偏方面体）几何 —— 手写、零新依赖。
 *
 * 每个 d10 有 10 个风筝形（kite）面，数字 0–9 各占一面：
 *   · 极点 N（上）/ S（下）：z = ±C
 *   · 上环 5 点：半径 1、z = +h，方位角 i·72°
 *   · 下环 5 点：半径 1、z = −h，方位角 i·72° + 36°
 *   · 取 C = 1.25、h = C·(1−cos36°)/(1+cos36°) ≈ 0.13197 时，每个风筝面四点严格共面
 *     （由 det[(U0−N),(L0−N),(U1−N)] = 0 解得 h = C(1−cos36°)/(1+cos36°)）。
 *
 * 共 10 面 × 2 三角 = 20 个三角、60 个顶点；每个面一个 group（material index = 面序号），
 * 贴图 uv 把风筝的四个角映射到画布上的「数字朝向」——P 在正上、B 在正下，落定后数字是正的。
 *
 * 思路参考：byWulf/threejs-dice（MIT；源自 Anton Natarov 的公有领域 Online 3D dice roller）
 * 的「先定结果（prepareValues）、再让动画去演」；几何/贴图/姿态换算为本项目自写，不含第三方资产。
 */

import * as THREE from "three";

export const D10_RING_RADIUS = 1;
export const D10_APEX = 1.25;
/** 环平面高度：保证风筝面共面 */
export const D10_RING_H = (D10_APEX * (1 - Math.cos(Math.PI / 5))) / (1 + Math.cos(Math.PI / 5));

const DEG = Math.PI / 180;

/** 风筝面四角的 uv（v 向上：1 = 画布顶）。P 上、B 下、A 左、C 右；A/C 在长对角线的 ~81% 处（按真实边长解出）。 */
export const D10_UV: { P: [number, number]; A: [number, number]; B: [number, number]; C: [number, number] } = {
  P: [0.5, 0.965],
  A: [0.1, 0.315],
  B: [0.5, 0.035],
  C: [0.9, 0.315],
};

export interface D10Face {
  /** 该面刻的数字 0–9 */
  digit: number;
  /** 风筝四顶点 [P(极点), A(环点), B(对侧环点，数字下方), C(环点)]；已按外法线方向排好绕序。 */
  corners: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  /** 单位外法线 */
  normal: THREE.Vector3;
  /** 面内「向上」方向（从 B 指向 P，已投影到面内）：数字的头顶方向 */
  up: THREE.Vector3;
  /** 面中心 */
  center: THREE.Vector3;
}

/** 生成 10 个风筝面的几何数据（digit 0–9 各一次）。scale 同时缩放顶点。 */
export function buildD10Faces(scale = 1): D10Face[] {
  const ringUp = (i: number) => {
    const a = i * 72 * DEG;
    return new THREE.Vector3(Math.cos(a), Math.sin(a), D10_RING_H);
  };
  const ringLow = (i: number) => {
    const a = (i * 72 + 36) * DEG;
    return new THREE.Vector3(Math.cos(a), Math.sin(a), -D10_RING_H);
  };
  const north = new THREE.Vector3(0, 0, D10_APEX);
  const south = new THREE.Vector3(0, 0, -D10_APEX);

  const raw: Array<{ digit: number; quad: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] }> = [];
  for (let i = 0; i < 5; i++) {
    // 上半：极点 N + 两个上环点 + 夹在它们中间的下环点
    raw.push({ digit: i, quad: [north.clone(), ringUp(i), ringLow(i), ringUp((i + 1) % 5)] });
  }
  for (let i = 0; i < 5; i++) {
    // 下半：极点 S + 两个下环点 + 夹在它们中间的上环点
    raw.push({ digit: 5 + i, quad: [south.clone(), ringLow(i), ringUp((i + 1) % 5), ringLow((i + 1) % 5)] });
  }

  return raw.map(({ digit, quad }) => {
    let [p, a, b, c] = quad;
    const u = new THREE.Vector3().subVectors(a, p);
    const v = new THREE.Vector3().subVectors(b, p);
    const n = new THREE.Vector3().crossVectors(u, v).normalize();
    let center = new THREE.Vector3().addVectors(p, a).add(b).add(c).multiplyScalar(0.25);
    if (n.dot(center) < 0) {
      // 绕序朝内 → 交换 A/C 让绕序逆时针朝外，法线取反
      const tmp = a;
      a = c;
      c = tmp;
      n.negate();
    }
    const upVec = new THREE.Vector3().subVectors(p, b);
    upVec.addScaledVector(n, -upVec.dot(n)).normalize();

    if (scale !== 1) {
      p = p.clone().multiplyScalar(scale);
      a = a.clone().multiplyScalar(scale);
      b = b.clone().multiplyScalar(scale);
      c = c.clone().multiplyScalar(scale);
      center = center.clone().multiplyScalar(scale);
    }
    return { digit, corners: [p, a, b, c] as D10Face["corners"], normal: n, up: upVec, center };
  });
}

/** 面序号 → 数字。上 5 面 0–4、下 5 面 5–9。 */
export function d10DigitForFace(faceIndex: number): number {
  return ((faceIndex % 10) + 10) % 10;
}

/**
 * 构造非索引 BufferGeometry：每面 6 顶点（2 三角），带 uv、flat 法线、groups（10 面 × material index = 面序号）。
 * 直接可交给 `new THREE.Mesh(geo, [mat0..mat9])`。
 */
export function buildD10Geometry(scale = 1): THREE.BufferGeometry {
  const faces = buildD10Faces(scale);
  const positions: number[] = [];
  const uvs: number[] = [];
  const push = (v: THREE.Vector3, uv: [number, number]) => {
    positions.push(v.x, v.y, v.z);
    uvs.push(uv[0], uv[1]);
  };
  for (const f of faces) {
    const [p, a, b, c] = f.corners;
    // 三角 1：P-A-B；三角 2：P-B-C（风筝沿长对角线 P→B 切开）
    push(p, D10_UV.P);
    push(a, D10_UV.A);
    push(b, D10_UV.B);
    push(p, D10_UV.P);
    push(b, D10_UV.B);
    push(c, D10_UV.C);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  for (let i = 0; i < faces.length; i++) geo.addGroup(i * 6, 6, i);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * 让「刻着 digit 的那一面」的法线指向 showDir、数字头顶朝向屏幕上方（worldUp 在 showDir 垂面上的投影）。
 * 返回把骰子本地姿态转到世界姿态的四元数（可直接赋给 mesh.quaternion）。
 */
export function d10QuaternionForDigit(
  digit: number,
  showDir: THREE.Vector3,
  worldUp: THREE.Vector3 = new THREE.Vector3(0, 1, 0),
): THREE.Quaternion {
  const faces = buildD10Faces(1);
  const target = faces.find((f) => f.digit === (((Math.round(digit) % 10) + 10) % 10)) ?? faces[0];

  // 本地基：x = y × z, y = 数字上方, z = 面外法线
  const zL = target.normal.clone().normalize();
  const xL = new THREE.Vector3().crossVectors(target.up, zL).normalize();
  const yL = new THREE.Vector3().crossVectors(zL, xL).normalize();
  const base = new THREE.Matrix4().makeBasis(xL, yL, zL);

  // 世界基：z = 展示方向，y = 屏幕上方在该垂面上的投影
  const zW = showDir.clone().normalize();
  const yW = worldUp.clone().addScaledVector(zW, -worldUp.dot(zW));
  if (yW.lengthSq() < 1e-8) yW.set(0, 1, 0);
  yW.normalize();
  const xW = new THREE.Vector3().crossVectors(yW, zW).normalize();
  yW.crossVectors(zW, xW).normalize();
  const want = new THREE.Matrix4().makeBasis(xW, yW, zW);

  // R · base = want  →  R = want · baseᵀ
  const R = want.multiply(base.transpose());
  return new THREE.Quaternion().setFromRotationMatrix(R);
}
