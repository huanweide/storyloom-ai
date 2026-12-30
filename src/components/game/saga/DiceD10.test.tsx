// @vitest-environment node
/**
 * v3.32 骰子升级 · 几何与读数规则单测（不需要 WebGL）：
 *  · 真 d10：五角偏方面体 10 个风筝面，数字 0–9 各一次、四点共面、法线朝外
 *  · 姿态：d10QuaternionForDigit 把「结果面的法线」转到展示方向、数字头顶朝屏幕上方
 *  · 读数：d100 → [十位, 个位]；100 记作 00；档位（金区 / 大凶 / 成功 / 失败 / 中性）；读屏文字不泄漏点数
 */
import { describe, it, expect } from "vitest";
import * as THREE from "three";
import {
  buildD10Faces,
  buildD10Geometry,
  d10QuaternionForDigit,
  D10_APEX,
  D10_RING_H,
  D10_UV,
  type D10Face,
} from "./DiceD10";
import { deriveDiceTone, diceAriaLabel, diceDigits, DICE_TONE_HEX } from "./DiceTone";

const near = (a: THREE.Vector3, b: THREE.Vector3, eps = 1e-6) => a.distanceTo(b) < eps;

describe("D10 十面骰几何（五角偏方面体）", () => {
  const faces = buildD10Faces(1);

  it("恰好 10 个风筝面，数字 0–9 各一次", () => {
    expect(faces).toHaveLength(10);
    expect(faces.map((f) => f.digit).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(new Set(faces.map((f) => f.digit)).size).toBe(10);
  });

  it("参数满足共面条件：h = C·(1−cos36°)/(1+cos36°)", () => {
    expect(D10_APEX).toBe(1.25);
    const expected = (D10_APEX * (1 - Math.cos(Math.PI / 5))) / (1 + Math.cos(Math.PI / 5));
    expect(D10_RING_H).toBeCloseTo(expected, 12);
    expect(D10_RING_H).toBeGreaterThan(0.13);
    expect(D10_RING_H).toBeLessThan(0.135);
  });

  it("每个面四点严格共面、法线是单位向量且朝外（dot(法线, 中心) > 0）", () => {
    for (const f of faces) {
      expect(f.normal.length()).toBeCloseTo(1, 6);
      expect(f.normal.dot(f.center)).toBeGreaterThan(0);
      const [p, a, b, c] = f.corners;
      for (const v of [a, b, c]) {
        // 四个顶点到「过 P 且法线为 normal 的平面」的距离 = 0
        expect(Math.abs(new THREE.Vector3().subVectors(v, p).dot(f.normal))).toBeLessThan(1e-9);
      }
    }
  });

  it("每个面都是有面积的风筝（4 个不同顶点、两两不重合）而不是退化三角形", () => {
    for (const f of faces) {
      const [p, a, b, c] = f.corners;
      const pts = [p, a, b, c];
      for (let i = 0; i < 4; i++) {
        for (let j = i + 1; j < 4; j++) expect(pts[i].distanceTo(pts[j])).toBeGreaterThan(0.3);
      }
      const area =
        new THREE.Vector3().subVectors(a, p).cross(new THREE.Vector3().subVectors(b, p)).length() / 2 +
        new THREE.Vector3().subVectors(b, p).cross(new THREE.Vector3().subVectors(c, p)).length() / 2;
      expect(area).toBeGreaterThan(0.4);
    }
  });

  it("10 个面的外法线互不相同（数字朝向不会重叠成同一面）", () => {
    for (let i = 0; i < faces.length; i++) {
      for (let j = i + 1; j < faces.length; j++) {
        expect(faces[i].normal.dot(faces[j].normal)).toBeLessThan(0.999);
      }
    }
  });

  it("面的「向上」方向垂直于法线、在面内、指向极点", () => {
    for (const f of faces) {
      expect(Math.abs(f.up.dot(f.normal))).toBeLessThan(1e-9);
      expect(f.up.length()).toBeCloseTo(1, 6);
      const [p, , b] = f.corners;
      // up 与 (P − B) 同向
      expect(new THREE.Vector3().subVectors(p, b).dot(f.up)).toBeGreaterThan(0);
    }
  });

  it("uv 四角都在 [0,1] 内、P 在顶、B 在底、A/C 左右对称", () => {
    for (const k of ["P", "A", "B", "C"] as const) {
      const [u, v] = D10_UV[k];
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThanOrEqual(1);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(D10_UV.P[1]).toBeGreaterThan(0.9);
    expect(D10_UV.B[1]).toBeLessThan(0.1);
    expect(D10_UV.P[0]).toBeCloseTo(0.5, 6);
    expect(D10_UV.B[0]).toBeCloseTo(0.5, 6);
    expect(D10_UV.A[0]).toBeCloseTo(1 - D10_UV.C[0], 6);
    expect(D10_UV.A[1]).toBeCloseTo(D10_UV.C[1], 6);
  });

  it("buildD10Geometry：20 三角 / 60 顶点、10 个 group（每面 6 顶点、material index = 面序号）、uv 齐全", () => {
    const geo = buildD10Geometry(0.72);
    expect(geo.getAttribute("position").count).toBe(60);
    expect(geo.getAttribute("uv").count).toBe(60);
    expect(geo.getAttribute("normal").count).toBe(60);
    expect(geo.groups).toHaveLength(10);
    geo.groups.forEach((g, i) => {
      expect(g.start).toBe(i * 6);
      expect(g.count).toBe(6);
      expect(g.materialIndex).toBe(i);
    });
    // 顶点法线：朝外、单位长度；每条与所在面解析法线同向
    const pos = geo.getAttribute("position");
    const nor = geo.getAttribute("normal");
    for (let f = 0; f < 10; f++) {
      for (let k = 0; k < 6; k++) {
        const idx = f * 6 + k;
        const n = new THREE.Vector3().fromBufferAttribute(nor, idx);
        expect(n.length()).toBeCloseTo(1, 4);
        expect(n.dot(faces[f].normal)).toBeGreaterThan(0.9999);
        const p = new THREE.Vector3().fromBufferAttribute(pos, idx);
        expect(p.dot(faces[f].normal)).toBeGreaterThan(0); // 在外侧
      }
    }
    // 缩放 0.72 后内切球半径（静止时骰心高度）> 0.5
    expect(Math.abs(faces[0].normal.dot(faces[0].corners[0])) * 0.72).toBeGreaterThan(0.5);
  });
});

describe("D10 落定姿态：数字面朝向镜头、数字是正的", () => {
  const faces = buildD10Faces(1);
  const worldUp = new THREE.Vector3(0, 1, 0);
  const showDir = new THREE.Vector3(0.06, 0.7, 0.712).normalize();

  it("对 0–9 每个数字：旋转后该面的法线 = showDir，且数字头顶 = 屏幕上方（worldUp 在垂面上的投影）", () => {
    const wantUp = worldUp.clone().addScaledVector(showDir, -worldUp.dot(showDir)).normalize();
    for (let digit = 0; digit <= 9; digit++) {
      const q = d10QuaternionForDigit(digit, showDir, worldUp);
      const face = faces.find((f) => f.digit === digit) as D10Face;
      const n2 = face.normal.clone().applyQuaternion(q);
      expect(near(n2, showDir, 1e-5)).toBe(true);
      const u2 = face.up.clone().applyQuaternion(q);
      expect(near(u2, wantUp, 1e-5)).toBe(true);
      expect(u2.dot(worldUp)).toBeGreaterThan(0.6); // 数字头顶朝上（屏幕上方）
    }
  });

  it("旋转后只有目标数字那一个面正对展示方向（其余 9 个面偏开）", () => {
    const q = d10QuaternionForDigit(7, showDir, worldUp);
    const dots = faces.map((f) => ({ digit: f.digit, dot: f.normal.clone().applyQuaternion(q).dot(showDir) }));
    const top = dots.slice().sort((a, b) => b.dot - a.dot)[0];
    expect(top.digit).toBe(7);
    expect(top.dot).toBeGreaterThan(0.9999);
    for (const d of dots.filter((x) => x.digit !== 7)) expect(d.dot).toBeLessThan(0.97);
  });

  it("两个展示方向（左右骰略向中间偏）都能把任意数字摆正", () => {
    const dirs = [new THREE.Vector3(0.06, 0.7, 0.712).normalize(), new THREE.Vector3(-0.06, 0.7, 0.712).normalize()];
    for (const dir of dirs) {
      for (let digit = 0; digit <= 9; digit++) {
        const q = d10QuaternionForDigit(digit, dir, worldUp);
        const face = faces.find((f) => f.digit === digit) as D10Face;
        expect(near(face.normal.clone().applyQuaternion(q), dir, 1e-5)).toBe(true);
        // 四元数是纯旋转（单位长度）
        expect(q.length()).toBeCloseTo(1, 6);
      }
    }
  });

  it("非法数字（负数 / >9）按 0–9 循环归一，不抛异常", () => {
    const q = d10QuaternionForDigit(-1, showDir);
    const face0 = faces.find((f) => f.digit === 9) as D10Face;
    expect(near(face0.normal.clone().applyQuaternion(q), showDir, 1e-5)).toBe(true);
  });
});

describe("d100 读数规则（十位骰 / 个位骰）", () => {
  it("0 → 0/0；5 → 0/5；47 → 4/7；99 → 9/9；100 → 0/0（00 记作 100）", () => {
    expect(diceDigits(0)).toEqual([0, 0]);
    expect(diceDigits(5)).toEqual([0, 5]);
    expect(diceDigits(47)).toEqual([4, 7]);
    expect(diceDigits(99)).toEqual([9, 9]);
    expect(diceDigits(100)).toEqual([0, 0]);
  });

  it("小数四舍五入、越界钳制、非数字按 0", () => {
    expect(diceDigits(47.4)).toEqual([4, 7]);
    expect(diceDigits(47.6)).toEqual([4, 8]);
    expect(diceDigits(-3)).toEqual([0, 0]);
    expect(diceDigits(150)).toEqual([0, 0]);
    expect(diceDigits(Number.NaN)).toEqual([0, 0]);
  });

  it("每个结果的两枚骰子都落在 0–9，十位×10+个位 = 实际点数（1–99），100 记 00", () => {
    for (let n = 1; n <= 100; n++) {
      const [t, o] = diceDigits(n);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThanOrEqual(9);
      expect(o).toBeGreaterThanOrEqual(0);
      expect(o).toBeLessThanOrEqual(9);
      if (n === 100) expect([t, o]).toEqual([0, 0]);
      else expect(t * 10 + o).toBe(n);
    }
  });
});

describe("档位（色温）规则", () => {
  it("金区 1–10 恒 lucky；96–100 恒 disaster（即使传了成功率）", () => {
    for (let n = 1; n <= 10; n++) expect(deriveDiceTone(n, 99)).toBe("lucky");
    for (let n = 96; n <= 100; n++) expect(deriveDiceTone(n, 1)).toBe("disaster");
    expect(deriveDiceTone(1)).toBe("lucky");
    expect(deriveDiceTone(10)).toBe("lucky");
    expect(deriveDiceTone(96)).toBe("disaster");
    expect(deriveDiceTone(100)).toBe("disaster");
  });

  it("传了成功率：≤ 成功率 → success，> → fail", () => {
    expect(deriveDiceTone(11, 55)).toBe("success");
    expect(deriveDiceTone(55, 55)).toBe("success");
    expect(deriveDiceTone(56, 55)).toBe("fail");
    expect(deriveDiceTone(95, 55)).toBe("fail");
  });

  it("没传成功率：金区/大凶之外一律 neutral；0、越界、NaN 不误判", () => {
    expect(deriveDiceTone(47)).toBe("neutral");
    expect(deriveDiceTone(11)).toBe("neutral");
    expect(deriveDiceTone(95)).toBe("neutral");
    expect(deriveDiceTone(0, 55)).toBe("neutral");
    expect(deriveDiceTone(Number.NaN, 55)).toBe("neutral");
    expect(deriveDiceTone(47, Number.NaN)).toBe("neutral");
  });

  it("五种档位都有各自色值（赤金最暖、大凶朱红、成功青玉）", () => {
    expect(DICE_TONE_HEX.lucky).not.toBe(DICE_TONE_HEX.disaster);
    expect(DICE_TONE_HEX.success).not.toBe(DICE_TONE_HEX.fail);
    expect(typeof DICE_TONE_HEX.neutral).toBe("number");
  });
});

describe("读屏文字：翻滚不泄漏，落定读数", () => {
  it("翻滚中说翻滚、不出现任何点数", () => {
    const label = diceAriaLabel(true, 0);
    expect(label).toContain("翻滚");
    expect(label).not.toMatch(/\d/);
    expect(diceAriaLabel(true, 77)).toBe(label);
  });
  it("落定 47 → 十位骰 4、个位骰 7；100 特别说明 00 记作 100", () => {
    expect(diceAriaLabel(false, 47)).toBe("骰子已落定：十位骰 4，个位骰 7");
    expect(diceAriaLabel(false, 5)).toBe("骰子已落定：十位骰 0，个位骰 5");
    const hundred = diceAriaLabel(false, 100);
    expect(hundred).toContain("十位骰 0");
    expect(hundred).toContain("个位骰 0");
    expect(hundred).toContain("00 记作 100");
  });
});
