/**
 * sleep-model-registry.ts —— 3D 睡眠模型插槽注册表与解析器（纯函数、零 IO）
 *
 * 新 GLB 放入 public/dolls/sleep/ 并在 manifest.json 声明候选，仍须实测骨骼与睡眠片段；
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
    mount: { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1 },
  },
  bed_male: {
    label: "男性床榻睡姿",
    customModel: "/dolls/sleep/sleep-male-bed.glb",
    ready: false,
    fallbackModel: "/dolls/doll-male.glb",
    preferredClips: ["Sleep_Bed", "Sleep_Loop", "Lying_Sleep", "Idle_Loop"],
    mount: { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1 },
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
  // 旧清单床高是绝对值。新版挂点一律使用床面局部坐标。
  const position = safeVec3(ov.mount?.position, def.mount.position);
  if ((manifest?.version ?? 1) === 1 && slot !== "guard_chair" && position[1] === .44) position[1] = 0;
  const mount: SleepModelMount = {
    position,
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

/** isCustom 仅标记候选来源，校验通过后才允许挂载。 */
export function validSleepClip(root: import("three").Object3D, clips: import("three").AnimationClip[], spec: SleepModelSpec) {
  const bones = new Set<string>();
  root.traverse(o => {
    const mesh = o as import("three").SkinnedMesh;
    if (mesh.isSkinnedMesh) mesh.skeleton.bones.forEach(b=>bones.add(b.name));
  });
  const names = [...bones];
  if (!names.some(n=>/pelvis|hips/i.test(n)) || !names.some(n=>/head$/i.test(n)) || !names.some(n=>/spine/i.test(n))) return;
  for (const name of spec.preferredClips) {
    if (!/sleep|nap/i.test(name) || (spec.slot==="guard_chair" ? /bed|lying/i : /chair|sitting/i).test(name)) continue;
    const clip=clips.find(c=>c.name===name);
    if (clip && Number.isFinite(clip.duration) && clip.duration>0 && clip.tracks.length && clip.validate()
      && clip.tracks.some(t=>bones.has(t.name.split(".")[0]) && t.times.length>1 && t.values.every(Number.isFinite))) return clip;
  }
}
