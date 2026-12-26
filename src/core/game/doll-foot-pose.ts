/**
 * v3.103.0 · 女偶玉足三档姿态与 M 字开腿（纯数学契约）
 * 由 Doll3D.tsx 消费、Vitest 直接验。零 three / 零 DOM 依赖，保证 flat 零回归。
 *
 * 坐标系换算：Blender（正面 -Y、+X 左、+Z 上）→ glTF / Three.js（正面 +Z、+Y 上、+X 左）
 * 即 Blender (x, y, z) → glTF (x, z, -y)：
 *   Blender X 轴 → glTF X 轴；Blender Y 轴 → glTF -Z 轴；Blender Z 轴 → glTF Y 轴。
 * 该映射是绕 X 轴的 -90° 右手旋转（同手系），故旋转角度符号保持不变，仅轴向量按上表映射。
 */
export type DollFootPose = "flat" | "relaxed" | "pointed";
export type PoseAxis = "X" | "Y" | "Z";

export interface BoneWorldRot {
  bone: string;
  axis: PoseAxis;
  /** 绕世界轴的角度（度）；正号按右手定则，已换算到 glTF 坐标系 */
  deg: number;
}

/** 相对脚踝抵消角的额外 X 轴旋转（+ = 脚尖下垂 / - = 脚尖上勾）与 ToeBase 旋转 */
export const FOOT_POSE_ANGLES: Record<DollFootPose, { footXDeg: number; toeXDeg: number }> = {
  flat: { footXDeg: 0, toeXDeg: 0 },
  relaxed: { footXDeg: 12, toeXDeg: 8 },
  pointed: { footXDeg: 32, toeXDeg: -6 },
};

export const FOOT_POSE_OPTIONS: ReadonlyArray<{ id: DollFootPose; label: string; hint: string }> = [
  { id: "flat", label: "平踩", hint: "脚掌平放，默认站姿" },
  { id: "relaxed", label: "放松", hint: "脚尖放松下垂约 12°，趾根微弯 8°" },
  { id: "pointed", label: "绷脚", hint: "脚尖绷直下压约 32°，趾根轻翘 6°，拉出足背弧线" },
];

/** M 字开腿骨盆下移量（米，同 Doll3D hipDrop 的 poseMove 单位） */
export const M_SPREAD_HIP_DROP = -0.58;

/**
 * M 字开腿精确骨骼角（Blender 实测 → glTF 轴映射，见 feet-and-pose-handover.md 第三节）。
 * 在 applyFemalePose 抹平站姿腿/臂标量后，按 0.25s 平滑系数叠加。
 */
export const M_SPREAD_ROTATIONS: ReadonlyArray<BoneWorldRot> = [
  { bone: "J_Bip_C_Hips", axis: "X", deg: -18 },
  { bone: "J_Bip_C_Spine", axis: "X", deg: -8 },
  // Blender UpperArm Y=±66 → glTF Z=∓66（Y 轴映射为 -Z）
  { bone: "J_Bip_L_UpperArm", axis: "Z", deg: -66 },
  { bone: "J_Bip_R_UpperArm", axis: "Z", deg: 66 },
  { bone: "J_Bip_L_UpperArm", axis: "X", deg: 22 },
  { bone: "J_Bip_R_UpperArm", axis: "X", deg: 22 },
  { bone: "J_Bip_L_LowerArm", axis: "X", deg: 20 },
  { bone: "J_Bip_R_LowerArm", axis: "X", deg: 20 },
  // 大腿抬向前上 + 大张外展
  { bone: "J_Bip_L_UpperLeg", axis: "X", deg: -112 },
  { bone: "J_Bip_R_UpperLeg", axis: "X", deg: -112 },
  { bone: "J_Bip_L_UpperLeg", axis: "Z", deg: -38 },
  { bone: "J_Bip_R_UpperLeg", axis: "Z", deg: 38 },
  // 屈膝收折成 M 字高耸双膝
  { bone: "J_Bip_L_LowerLeg", axis: "X", deg: 108 },
  { bone: "J_Bip_R_LowerLeg", axis: "X", deg: 108 },
  // 勾脚让足底正对镜头 + 脚尖微外八（Blender Z=∓22 → glTF Y=∓22）
  { bone: "J_Bip_L_Foot", axis: "X", deg: -42 },
  { bone: "J_Bip_R_Foot", axis: "X", deg: -42 },
  { bone: "J_Bip_L_Foot", axis: "Y", deg: -22 },
  { bone: "J_Bip_R_Foot", axis: "Y", deg: 22 },
];

/** 指数平滑：0.25s 内到达目标约 95%（tau = 0.0833s） */
export const POSE_EASE_TAU = 1 / 12;

export function easeStep(dt: number): number {
  return 1 - Math.exp(-Math.max(0, Math.min(dt, 0.05)) / POSE_EASE_TAU);
}

/**
 * v3.109.1：按「真实经过时间」算缓动步长（上限 0.5s，防切后台回来跳变）。
 * easeStep 把 dt 夹在 0.05s，低帧率（软件渲染 / 卡顿，一帧 0.2–0.4s）下
 * M 字开腿退出、足态切换会拖成 3–6s；这里直接吃真实帧间隔，0.25s 内到位。
 */
export function easeStepRealtime(dt: number): number {
  return 1 - Math.exp(-Math.max(0, Math.min(dt, 0.5)) / POSE_EASE_TAU);
}
