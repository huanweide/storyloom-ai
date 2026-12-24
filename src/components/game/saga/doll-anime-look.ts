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

  const convert = (orig: MatAny): import("three").Material => {
    const cached = cache.get(orig);
    if (cached) return cached;
    const nm = String(orig.name || "");
    const isBodySkin = nm.includes("Body_00_SKIN") || nm.includes("JadeFeet_SKIN");
    const matchFace = isAnimeFaceMaterial(nm);
    if (!matchFace && !(bodyToon && isBodySkin)) return orig;

    const toon = new THREE.MeshToonMaterial({
      name: nm,
      map: orig.map ?? null,
      color: orig.color ? orig.color.clone() : new THREE.Color(0xffffff),
      transparent: Boolean(orig.transparent),
      opacity: typeof orig.opacity === "number" ? orig.opacity : 1,
      alphaTest: typeof orig.alphaTest === "number" ? orig.alphaTest : 0,
      side: orig.side ?? THREE.FrontSide,
      depthWrite: typeof orig.depthWrite === "boolean" ? orig.depthWrite : true,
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
      mesh.material = mesh.material.map((m) => convert(m)) as unknown as MatAny[];
    } else {
      mesh.material = convert(mesh.material) as unknown as MatAny;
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
