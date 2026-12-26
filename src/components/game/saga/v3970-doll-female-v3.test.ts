import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { femaleDollOrder } from "@/components/game/saga/doll-assets";
import { isAnimeFaceMaterial } from "@/components/game/saga/doll-anime-look";
import { inferHosieryStyle, pinkLayersFromAttire } from "@/core/game/pink-layers";

const ROOT = path.resolve(__dirname, "../../../..");
// 2026-12-25 脱敏：人偶模型与贴图是本地自备资产，不随公开仓库分发（见 docs/LOCAL_ASSETS.md）。
// 本地放了资产就照常验证，CI 无资产时自动跳过依赖真文件的用例，纯逻辑用例继续跑。
const hasDollAssets =
  fs.existsSync(path.join(ROOT, "public/dolls/doll-female.glb")) &&
  fs.existsSync(path.join(ROOT, "public/dolls/doll-female-v3.glb"));

function readGlb(rel: string) {
  const buf = fs.readFileSync(path.join(ROOT, rel));
  const jsonLen = buf.readUInt32LE(12);
  return JSON.parse(buf.toString("utf8", 20, 20 + jsonLen)) as {
    nodes: Array<{ name?: string; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; matrix?: number[] }>;
    skins: Array<{ joints: number[] }>;
    meshes: Array<{ name?: string; primitives: Array<{ attributes: Record<string, number> }> }>;
    accessors: Array<{ min?: number[]; max?: number[] }>;
  };
}

function getWorldPos(g: ReturnType<typeof readGlb>, boneName: string): number[] {
  const nodes = g.nodes;
  const parent = new Array(nodes.length).fill(-1);
  nodes.forEach((n, i) => (n.children || []).forEach((c) => { parent[c] = i; }));
  const mul = (a: number[], b: number[]) => {
    const o = new Array(16).fill(0);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  };
  const trs = (n: (typeof nodes)[number]) => {
    if (n.matrix) return n.matrix;
    const [x, y, z, w] = n.rotation || [0, 0, 0, 1];
    const [sx, sy, sz] = n.scale || [1, 1, 1];
    const [tx, ty, tz] = n.translation || [0, 0, 0];
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
    return [(1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0, (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0, (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0, tx, ty, tz, 1];
  };
  const wm = (i: number): number[] => (parent[i] >= 0 ? mul(wm(parent[i]), trs(nodes[i])) : trs(nodes[i]));
  const idx = nodes.findIndex((n) => (n.name || "") === boneName);
  expect(idx, boneName).toBeGreaterThanOrEqual(0);
  const m = wm(idx);
  return [m[12], m[13], m[14]];
}

function pngSize(rel: string): [number, number] {
  const buf = fs.readFileSync(path.join(ROOT, rel));
  expect(buf.toString("hex", 0, 8)).toBe("89504e470d0a1a0a");
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

describe("v3.97.0 · 女偶 v3 精细化资产与回退链", () => {
  it.skipIf(!hasDollAssets)("v3 GLB 与裸体贴图完整存在，511 骨节点齐全且关键骨骼位置与 v1 一致", () => {
    const v1 = readGlb("public/dolls/doll-female.glb");
    const v3 = readGlb("public/dolls/doll-female-v3.glb");
    expect(v3.skins[0].joints.length).toBe(511);
    const names = v3.nodes.map((n) => (n.name || "").toLowerCase().replace(/[^a-z0-9]/g, ""));
    for (const need of ["body", "face", "hair", "cardigan", "puffer", "skirt", "choker", "clawclip", "jadefeet"]) {
      expect(names).toContain(need);
    }
    for (const bone of ["J_Bip_C_Hips", "J_Bip_C_Head", "J_Bip_L_UpperLeg", "J_Bip_L_Foot"]) {
      const a = getWorldPos(v1, bone);
      const b = getWorldPos(v3, bone);
      for (let k = 0; k < 3; k++) expect(Math.abs(a[k] - b[k])).toBeLessThan(1e-4);
    }
    // 自然均衡水滴胸型（参考图1）：Body max.z 大于 v1 (0.1274) 且克制不夸张
    const body = v3.meshes.find((m) => (m.name || "").includes("Body"))!;
    const maxZ = Math.max(...body.primitives.map((p) => v3.accessors[p.attributes.POSITION].max![2]));
    expect(maxZ).toBeGreaterThan(0.155);
    expect(maxZ).toBeLessThan(0.185);
    // 贴图尺寸与 v2 一致
    expect(pngSize("public/dolls/doll-female-nude-v3.png")).toEqual(pngSize("public/dolls/doll-female-nude-v2.png"));
  });

  it("版本回退链与卡通着色材质判定正确", () => {
    expect(femaleDollOrder()).toEqual(["v3", "v2", "v1"]);
    expect(femaleDollOrder("v2")).toEqual(["v2", "v1"]);
    expect(femaleDollOrder("v1")).toEqual(["v1"]);
    expect(isAnimeFaceMaterial("N00_000_00_Body_00_SKIN (Instance)")).toBe(false);
    expect(isAnimeFaceMaterial("N00_000_00_Face_00_SKIN (Instance)")).toBe(true);
    expect(isAnimeFaceMaterial("N00_000_00_EyeIris_00_EYE (Instance)")).toBe(true);
    expect(isAnimeFaceMaterial("N00_001_01_Shoes_01_CLOTH (Instance)")).toBe(false);
  });

  it("知识库黑丝 / 白短袜占位贴图齐全且分层推导正确", () => {
    if (hasDollAssets) {
      for (const rel of [
        "public/dolls/doll-female-stockings-v3.png",
        "public/dolls/doll-female-feet-stockings-v3.png",
        "public/dolls/doll-female-socks-v3.png",
        "public/dolls/doll-female-feet-socks-v3.png",
      ]) {
        const [w, h] = pngSize(rel);
        expect(w).toBeGreaterThanOrEqual(1024);
        expect(h).toBeGreaterThanOrEqual(1024);
      }
    }
    expect(inferHosieryStyle("薄黑丝袜", true)).toBe("stockings");
    expect(inferHosieryStyle("白蕾丝短袜", true)).toBe("socks");
    expect(inferHosieryStyle("白蕾丝短袜", false)).toBe("none");
    // v3.109.1：真实衣橱里的长袜/罗袜/绑腿归丝袜造型；白绫袜仍是短袜
    expect(inferHosieryStyle("赤红罗袜", true)).toBe("stockings");
    expect(inferHosieryStyle("绑腿", true)).toBe("stockings");
    expect(inferHosieryStyle("黑丝长袜", true)).toBe("stockings");
    expect(inferHosieryStyle("白绫袜", true)).toBe("socks");
    expect(pinkLayersFromAttire({ worn: { hosiery: { name: "白短袜", state: "on" } } }).hosieryStyle).toBe("socks");
    expect(pinkLayersFromAttire({ worn: { hosiery: { name: "黑丝长袜", state: "on" } } }).hosieryStyle).toBe("stockings");
    expect(pinkLayersFromAttire({ worn: {} }).hosieryStyle).toBe("none");
  });

  it("衣装 / 肢体 / 地牢三处入口同步，且胸绳/髋绳/肛塞适配 v3 四元数跟随", () => {
    const dollSrc = fs.readFileSync(path.join(ROOT, "src/components/game/saga/Doll3D.tsx"), "utf8");
    const limbSrc = fs.readFileSync(path.join(ROOT, "src/components/game/saga/LimbFigure.tsx"), "utf8");
    const dgSrc = fs.readFileSync(path.join(ROOT, "src/components/game/saga/DungeonPanel.tsx"), "utf8");
    expect(dollSrc).toContain("loadFemaleDoll");
    expect(limbSrc).toContain("loadFemaleDoll");
    expect(dgSrc).toContain("<Doll3D");
    expect(dollSrc).toContain("chestRope1.quaternion.copy(qChest)");
    expect(dollSrc).toContain("hipRope.quaternion.copy(qHips)");
    expect(dollSrc).toContain("collarRing.quaternion.copy(qProp)");
    expect(dollSrc).toContain("applyHosierySkin");
    expect(dollSrc).toContain("-0.068 : -0.092, isPink ? -0.078");
  });
});
