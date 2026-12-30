/**
 * v3.97.0 · 女偶资产版本管理与回退链
 * 保留 v1（原始 pink_vtuber）/ v2（opt 丰胸版）/ v3（精细化体型 + 二次元卡通着色）三套并行资产。
 * 切换方式：URL 参数 `?doll=v2`（或 `v1` / `v3`），或 localStorage `storyloom_female_doll`。
 */
export type FemaleDollVer = "v3" | "v2" | "v1";

export const FEMALE_DOLL_ASSETS: Record<FemaleDollVer, { glb: string; nude: string }> = {
  v3: { glb: "/dolls/doll-female-v3.glb?v=polish_c3d9bd7ba50f", nude: "/dolls/doll-female-nude-v3.png?v=polish_c3d9bd7ba50f" },
  v2: { glb: "/dolls/doll-female-opt.glb", nude: "/dolls/doll-female-nude-v2.png" },
  v1: { glb: "/dolls/doll-female.glb", nude: "/dolls/doll-female-nude.png" },
};

export function femaleDollOrder(pref?: string | null): FemaleDollVer[] {
  const v = String(pref || "").trim().toLowerCase();
  if (v === "v1") return ["v1"];
  if (v === "v2") return ["v2", "v1"];
  return ["v3", "v2", "v1"];
}

export function readFemaleDollPref(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const qs = new URLSearchParams(window.location.search).get("doll");
    if (qs) return qs;
  } catch {
    /* ignore */
  }
  try {
    const ls = window.localStorage.getItem("storyloom_female_doll");
    if (ls) return ls;
  } catch {
    /* ignore */
  }
  return null;
}

export interface LoadedFemaleDoll<G, T> {
  gltf: G;
  nudeTex: T | null;
  ver: FemaleDollVer;
}

export async function loadFemaleDoll<G, T>(
  loader: { loadAsync: (url: string) => Promise<G> },
  texLoader: { loadAsync: (url: string) => Promise<T> },
  order: FemaleDollVer[] = ["v3", "v2", "v1"],
): Promise<LoadedFemaleDoll<G, T>> {
  let lastErr: unknown;
  for (const ver of order) {
    const asset = FEMALE_DOLL_ASSETS[ver];
    if (!asset) continue;
    try {
      const gltf = await loader.loadAsync(asset.glb);
      const nudeTex = await texLoader.loadAsync(asset.nude).catch(() => null);
      return { gltf, nudeTex, ver };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr ?? new Error("未能加载女偶模型资产");
}
