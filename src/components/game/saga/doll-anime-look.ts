/**
 * v3.97.0 · 女偶 v3 二次元卡通着色（Toon Shading）
 * VRoid 原始材质是 MToon，导出 GLB 时被压成 PBR MeshStandardMaterial，网页里会发灰显假。
 * 本模块仅对女偶 v3 把脸 / 眼 / 发（可选连身体）换成 MeshToonMaterial + 阶梯 gradientMap，
 * 让肤色明亮通透、眉眼清澈，同时保留材质名与皮肤潮红 emissive 通道兼容。
 */
const ANIME_FACE_PATTERNS = [
  "_FACE",
  "_EYE",
  "Face_00_SKIN",
  "Face_Blush",
  "Face_Marks",
  "Face_Patch",
  "_HAIR",
];

export function isAnimeFaceMaterial(name: string): boolean {
  const s = String(name || "");
  if (!s) return false;
  return ANIME_FACE_PATTERNS.some((p) => s.includes(p));
}

type ThreeMod = typeof import("three");
type MatAny = import("three").Material & {
  name?: string;
  map?: import("three").Texture | null;
  color?: import("three").Color;
  transparent?: boolean;
  opacity?: number;
  alphaTest?: number;
  side?: import("three").Side;
  depthWrite?: boolean;
  dispose?: () => void;
};

function makeGradientMap(THREE: ThreeMod, stops: number[]): import("three").DataTexture {
  const data = new Uint8Array(stops.length * 4);
  for (let i = 0; i < stops.length; i++) {
    const v = Math.max(0, Math.min(255, Math.round(stops[i])));
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, stops.length, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function remapAnusVertexColors(geometry: import("three").BufferGeometry | undefined, THREE: ThreeMod) {
  if (!geometry) return;
  const colAttr = geometry.getAttribute?.("color");
  if (!colAttr || !colAttr.array) return;
  const arr = colAttr.array as Float32Array;
  const itemSize = colAttr.itemSize || 3;
  // 精准对齐 Body_00_SKIN 臀缝实测色 sRGB (252.6, 225.5, 223.6) → 线性 RGB (0.979, 0.757, 0.742)
  // 旧值 (0.94, 0.85, 0.84) 的 G/B 偏高 +0.09~0.10，在 Toon 阶梯下形成偏青白发灰色块
  const skinR = 0.979;
  const skinG = 0.757;
  const skinB = 0.742;
  // 褶皱暗部保持同色相暖调、略深一档，避免比肌肤更青白
  const foldR = 0.90;
  const foldG = 0.66;
  const foldB = 0.65;
  for (let i = 0; i + 2 < arr.length; i += itemSize) {
    const r = arr[i];
    const g = arr[i + 1];
    const b = arr[i + 2];
    const lum = Math.max(0, Math.min(1, 0.299 * r + 0.587 * g + 0.114 * b));
    // 把旧的 0..0.73 暗灰高对比度彻底拉平到柔和浅过渡，视觉自然无割裂圆斑
    const t = Math.pow(Math.min(1, lum / 0.65), 0.55);
    const k = Math.max(0, Math.min(1, t));
    arr[i] = foldR + (skinR - foldR) * k;
    arr[i + 1] = foldG + (skinG - foldG) * k;
    arr[i + 2] = foldB + (skinB - foldB) * k;
  }
  colAttr.needsUpdate = true;
  // 确保材质不会因为 Three 版本差异变成黑块
  void THREE;
}

export function applyAnimeLook(
  root: import("three").Object3D,
  THREE: ThreeMod,
  opts: { bodyToon?: boolean } = {},
): { replaced: number; dispose: () => void } {
  const bodyToon = Boolean(opts.bodyToon);
  const faceGrad = makeGradientMap(THREE, [166, 216, 255]);
  const bodyGrad = makeGradientMap(THREE, [176, 204, 226, 244, 255]);
  const cache = new Map<MatAny, import("three").MeshToonMaterial>();
  const oldToDispose = new Set<MatAny>();
  let replaced = 0;

  const convert = (orig: MatAny, meshRef?: import("three").Mesh): import("three").Material => {
    const cached = cache.get(orig);
    if (cached) return cached;
    const nm = String(orig.name || "");
    const isAnus = nm.includes("AnusRosetteSkin") || String(meshRef?.name || "").includes("AnusRosette");
    const isFootFill = nm.includes("FootFill_SKIN");
    const isJadeFeet = nm.includes("JadeFeet_SKIN");
    // FootFill_SKIN 是鞋口内脚背填充，漏进 Toon 会在穿鞋态显成一块发灰的 PBR 色块
    const isBodySkin = nm.includes("Body_00_SKIN") || isJadeFeet || isFootFill || isAnus;
    const matchFace = isAnimeFaceMaterial(nm);
    if (!matchFace && !(bodyToon && isBodySkin) && !isAnus) return orig;

    if (isAnus && meshRef?.geometry) {
      remapAnusVertexColors(meshRef.geometry, THREE);
    }

    const toon = new THREE.MeshToonMaterial({
      name: nm,
      map: orig.map ?? null,
      color: isAnus
        ? new THREE.Color(0xffffff)
        : orig.color
          ? orig.color.clone()
          : new THREE.Color(0xffffff),
      vertexColors: isJadeFeet ? !!meshRef?.geometry?.getAttribute("color") : isAnus ? Boolean(meshRef?.geometry?.getAttribute?.("color")) : false,
      // GLB 里 FootFill_SKIN 误带 alphaMode:MASK（GLTFLoader → alphaTest=0.5），
      // 不归零会把不透明脚背按 alpha 裁出破洞；玉足与脚背填充统一单面渲染，
      // 避免 doubleSided 把 0.0018m 体素微起伏在 Toon 色阶下放大成竖条纹色块。
      transparent: isFootFill ? false : Boolean(orig.transparent),
      opacity: typeof orig.opacity === "number" ? orig.opacity : 1,
      alphaTest: isFootFill ? 0 : typeof orig.alphaTest === "number" ? orig.alphaTest : 0,
      side: isJadeFeet || isFootFill ? THREE.FrontSide : orig.side ?? THREE.FrontSide,
      depthWrite: isFootFill ? true : typeof orig.depthWrite === "boolean" ? orig.depthWrite : true,
      gradientMap: isBodySkin ? bodyGrad : faceGrad,
    });

    if (nm.includes("EyeIris")) {
      toon.emissive = new THREE.Color(0xffffff);
      toon.emissiveMap = orig.map ?? null;
      toon.emissiveIntensity = 0.18;
    } else if (nm.includes("EyeHighlight")) {
      toon.emissive = new THREE.Color(0xffffff);
      toon.emissiveMap = orig.map ?? null;
      toon.emissiveIntensity = 0.5;
    }

    cache.set(orig, toon);
    oldToDispose.add(orig);
    replaced += 1;
    return toon;
  };

  root.traverse((o) => {
    const mesh = o as import("three").Object3D & { isMesh?: boolean; material?: MatAny | MatAny[] };
    if (!mesh.isMesh || !mesh.material) return;
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((m) => convert(m, mesh as import("three").Mesh)) as unknown as MatAny[];
    } else {
      mesh.material = convert(mesh.material, mesh as import("three").Mesh) as unknown as MatAny;
    }
  });

  for (const old of oldToDispose) {
    old.dispose?.();
  }

  return {
    replaced,
    dispose: () => {
      faceGrad.dispose();
      bodyGrad.dispose();
    },
  };
}
