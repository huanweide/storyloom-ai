/**
 * sleep-model-registry.ts —— 3D 睡眠模型插槽注册表与解析器（纯函数、零 IO）
 *
 * 新 GLB 放入 public/dolls/sleep/ 并在 manifest.json 将对应 ready 设为 true 即可秒接；
 * 未就绪时自动回退现有 /dolls/doll-female.glb / /dolls/doll-male.glb + 程序化睡姿。
 */

export type SleepModelSlotKey = "bed_female" | "bed_male" | "guard_chair";

export interface SleepModelMount {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: number;
}

export interface SleepModelSlotConfig {
  label: string;
  customModel: string;
  ready: boolean;
  fallbackModel: string;
  preferredClips: string[];
  mount: SleepModelMount;
}

export interface SleepModelManifest {
  version: number;
  updatedAt?: string;
  slots: Partial<Record<SleepModelSlotKey, Partial<SleepModelSlotConfig>>>;
}

export interface SleepModelSpec {
  slot: SleepModelSlotKey;
  label: string;
  url: string;
  isCustom: boolean;
  fallbackUrl: string;
  preferredClips: string[];
  mount: SleepModelMount;
}

export const SLEEP_MODEL_DEFAULTS: Record<SleepModelSlotKey, SleepModelSlotConfig> = {
  bed_female: {
    label: "女性床榻睡姿",
    customModel: "/dolls/sleep/sleep-female-bed.glb",
    ready: false,
    fallbackModel: "/dolls/doll-female.glb",
    preferredClips: ["Sleep_Bed", "Sleep_Loop", "Lying_Sleep", "Idle_Loop"],
    mount: { position: [0, 0.44, 0], rotation: [0, 0, 0], scale: 1 },
  },
  bed_male: {
    label: "男性床榻睡姿",
    customModel: "/dolls/sleep/sleep-male-bed.glb",
    ready: false,
    fallbackModel: "/dolls/doll-male.glb",
    preferredClips: ["Sleep_Bed", "Sleep_Loop", "Lying_Sleep", "Idle_Loop"],
    mount: { position: [0, 0.44, 0], rotation: [0, 0, 0], scale: 1 },
  },
  guard_chair: {
    label: "外门守卫椅子打盹",
    customModel: "/dolls/sleep/guard-chair-sleep.glb",
    ready: false,
    fallbackModel: "/dolls/doll-male.glb",
    preferredClips: ["Sleep_Chair", "Sitting_Sleep", "Sitting_Idle_Loop", "Idle_Loop"],
    mount: { position: [0, 0, 0.06], rotation: [0, 0, 0], scale: 1 },
  },
};

function safeVec3(raw: unknown, fallback: [number, number, number]): [number, number, number] {
  if (!Array.isArray(raw) || raw.length !== 3) return fallback;
  const nums = raw.map((x) => Number(x));
  return nums.every((n) => Number.isFinite(n)) ? [nums[0], nums[1], nums[2]] : fallback;
}

export function resolveSleepModelSpec(
  slot: SleepModelSlotKey,
  manifest?: Partial<SleepModelManifest> | null,
): SleepModelSpec {
  const def = SLEEP_MODEL_DEFAULTS[slot];
  const ov = manifest?.slots?.[slot] || {};
  const customModel = typeof ov.customModel === "string" && ov.customModel.trim() ? ov.customModel.trim() : def.customModel;
  const fallbackUrl = typeof ov.fallbackModel === "string" && ov.fallbackModel.trim() ? ov.fallbackModel.trim() : def.fallbackModel;
  const isCustom = ov.ready === true && Boolean(customModel);
  const preferredClips =
    Array.isArray(ov.preferredClips) && ov.preferredClips.length
      ? ov.preferredClips.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : def.preferredClips;
  const mount: SleepModelMount = {
    position: safeVec3(ov.mount?.position, def.mount.position),
    rotation: safeVec3(ov.mount?.rotation, def.mount.rotation),
    scale: typeof ov.mount?.scale === "number" && Number.isFinite(ov.mount.scale) && ov.mount.scale > 0 ? ov.mount.scale : def.mount.scale,
  };
  return {
    slot,
    label: typeof ov.label === "string" && ov.label.trim() ? ov.label.trim() : def.label,
    url: isCustom ? customModel : fallbackUrl,
    isCustom,
    fallbackUrl,
    preferredClips,
    mount,
  };
}
