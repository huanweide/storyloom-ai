/**
 * 自由姿态库（v3.103.0）—— 最小成本出最大曲线。
 *
 * 4 个基础骨架态（站 / 坐地 / 跪 / 卧）+ 高收益派生姿态 + 足部形态键叠加。
 * 侧卧两式沿绑定姿势的局部轴弯膝，其他姿势用 glTF 世界轴（+Z 正面、+Y 上、+X 左），由 Doll3D 的 poseRotWorld
 * 施加（每步取当前帧父世界四元数，复刻 Blender rot_world），与 M 字开腿同一套口径。
 *
 * poseTag 与正文词典同源：面板切姿态时，正文可引用同一句体感描写，不割裂。
 */
export type PoseAxis = "X" | "Y" | "Z";
export interface BoneRot { bone: string; axis: PoseAxis; deg: number }

export type FreePoseId =
  | "none"
  | "sit_side" | "kneel_seiza" | "foot_present" | "lean_wall"
  | "bow_low" | "lie_side" | "kneel_arch" | "foot_play"
  | "kneel_forward" | "side_legs" | "sit_lounge" | "stand_arch" | "butt_up"
  | "punish_kneel" | "punish_bound" | "punish_collapsed" | "press_down";

export interface FreePoseDef {
  id: FreePoseId;
  label: string;
  gender: "female" | "male" | "both";
  hint: string;
  /** 骨盆位移（米，glTF 世界轴） */
  hipsDrop?: number;
  hipsShift?: [number, number, number];
  /** 世界轴骨骼角 */
  rots: BoneRot[];
  /** 正文词典：与 3D 同一套体感 */
  poseTag: string;
}

const SYM = (bone: string, axis: PoseAxis, deg: number): BoneRot[] => [
  { bone: bone.replace("{}", "L"), axis, deg },
  { bone: bone.replace("{}", "R"), axis, deg },
];

const ARMZ = (deg: number): BoneRot[] => [
  { bone: "J_Bip_L_UpperArm", axis: "Z", deg: -deg },
  { bone: "J_Bip_R_UpperArm", axis: "Z", deg },
];

export const FREE_POSES: Record<FreePoseId, FreePoseDef> = {
  none: { id: "none", label: "默认", gender: "both", hint: "跟随当前剧情姿态", rots: [], poseTag: "" },

  // ── 女性 8 套高收益姿态 ────────────────────────────────────────
  sit_side: {
    id: "sit_side", label: "侧坐", gender: "female",
    hint: "鸭子坐 / 侧坐：一条腿的足弓、脚背、大腿内侧弧全露",
    hipsDrop: -0.47, hipsShift: [0.03, 0, 0],
    rots: [
      { bone: "J_Bip_C_Hips", axis: "Y", deg: 18 },
      ...SYM("J_Bip_{}_UpperLeg", "X", -92),
      { bone: "J_Bip_L_UpperLeg", axis: "Z", deg: -14 },
      { bone: "J_Bip_R_UpperLeg", axis: "Z", deg: -26 },
      ...SYM("J_Bip_{}_LowerLeg", "X", 118),
      { bone: "J_Bip_L_Foot", axis: "X", deg: -36 },
      { bone: "J_Bip_R_Foot", axis: "X", deg: -24 },
      { bone: "J_Bip_L_Foot", axis: "Y", deg: 16 },
      { bone: "J_Bip_C_Spine", axis: "Z", deg: -8 },
      { bone: "J_Bip_L_UpperArm", axis: "Z", deg: -66 },
      { bone: "J_Bip_R_UpperArm", axis: "Z", deg: 58 },
      { bone: "J_Bip_L_LowerArm", axis: "X", deg: -28 },
      { bone: "J_Bip_R_LowerArm", axis: "X", deg: -34 },
    ],
    poseTag: "她侧坐在地上，双膝屈向一侧，一条腿的足弓与脚背绷出柔和的弧，脚掌微微侧露。",
  },
  kneel_seiza: {
    id: "kneel_seiza", label: "正坐", gender: "female",
    hint: "折腿正坐：足弓高拱、跟腱弧、臀腿折叠曲线",
    hipsDrop: -0.8,
    rots: [
      ...SYM("J_Bip_{}_UpperLeg", "X", -88),
      ...SYM("J_Bip_{}_UpperLeg", "Z", 10),
      ...SYM("J_Bip_{}_LowerLeg", "X", 146),
      ...SYM("J_Bip_{}_Foot", "X", -78),
      ...SYM("J_Bip_{}_ToeBase", "X", 22),
      { bone: "J_Bip_C_Spine", axis: "X", deg: -6 },
      ...ARMZ(68),
      ...SYM("J_Bip_{}_LowerArm", "Y", 34),
    ],
    poseTag: "她跪坐着，小腿折在身下，脚背贴着地绷出一道高拱的弧。",
  },
  foot_present: {
    id: "foot_present", label: "递足", gender: "female",
    hint: "足控核心：单腿前伸抬起，全段玉足曲线怼镜头",
    hipsDrop: -0.40, hipsShift: [0, 0, 0.04],
    rots: [
      ...SYM("J_Bip_{}_UpperLeg", "X", -84),
      { bone: "J_Bip_L_UpperLeg", axis: "X", deg: -26 },
      { bone: "J_Bip_L_UpperLeg", axis: "Z", deg: -12 },
      { bone: "J_Bip_R_LowerLeg", axis: "X", deg: 104 },
      { bone: "J_Bip_L_LowerLeg", axis: "X", deg: 14 },
      { bone: "J_Bip_L_Foot", axis: "X", deg: -34 },
      { bone: "J_Bip_L_ToeBase", axis: "X", deg: 16 },
      { bone: "J_Bip_R_Foot", axis: "X", deg: -58 },
      { bone: "J_Bip_C_Spine", axis: "X", deg: -10 },
      { bone: "J_Bip_L_UpperArm", axis: "Z", deg: -72 },
      { bone: "J_Bip_R_UpperArm", axis: "Z", deg: 62 },
    ],
    poseTag: "她把一只脚往前送了送，脚背绷着，足弓拉出一道弧，趾尖微微蜷了一下。",
  },
  lean_wall: {
    id: "lean_wall", label: "倚墙", gender: "female",
    hipsDrop: -0.07,
    hint: "肩背贴墙、骨盆前推、单腿微屈点地：胸腰 S 线 + 单脚足弓",
    hipsShift: [0, 0, 0.06],
    rots: [
      { bone: "J_Bip_C_Hips", axis: "X", deg: 10 },
      { bone: "J_Bip_C_Spine", axis: "X", deg: -16 },
      { bone: "J_Bip_C_Chest", axis: "X", deg: -10 },
      { bone: "J_Bip_L_UpperLeg", axis: "X", deg: -14 },
      { bone: "J_Bip_L_LowerLeg", axis: "X", deg: 22 },
      { bone: "J_Bip_L_Foot", axis: "X", deg: -32 },
      { bone: "J_Bip_R_UpperLeg", axis: "X", deg: 6 },
      { bone: "J_Bip_R_UpperLeg", axis: "Z", deg: -8 },
      { bone: "J_Bip_L_UpperArm", axis: "Z", deg: -84 },
      { bone: "J_Bip_R_UpperArm", axis: "Z", deg: 52 },
      { bone: "J_Bip_R_LowerArm", axis: "X", deg: -42 },
      { bone: "J_Bip_C_Head", axis: "X", deg: 8 },
    ],
    poseTag: "她肩背倚着墙，一条腿微微曲着点地，脚背松松地绷着，胸腰拉出一道浅 S。",
  },
  bow_low: {
    id: "bow_low", label: "俯身", gender: "female",
    hint: "上身前倾、臀向后翘：腰臀反弓 + 腿后侧弧 + 足弓拉高",
    hipsDrop: -0.2, hipsShift: [0, 0.06, 0],
    rots: [
      ...SYM("J_Bip_{}_UpperLeg", "X", -34),
      ...SYM("J_Bip_{}_LowerLeg", "X", 44),
      ...SYM("J_Bip_{}_Foot", "X", -24),
      { bone: "J_Bip_C_Hips", axis: "X", deg: 26 },
      { bone: "J_Bip_C_Spine", axis: "X", deg: 22 },
      { bone: "J_Bip_C_Chest", axis: "X", deg: 10 },
      { bone: "J_Bip_C_Head", axis: "X", deg: -14 },
      ...ARMZ(64),
      ...SYM("J_Bip_{}_LowerArm", "Y", 26),
    ],
    poseTag: "她俯下身去，腰臀向后拱起一条反弧，脚背绷直，脚趾抵着地。",
  },
  lie_side: {
    id: "lie_side", label: "侧卧", gender: "female",
    hint: "侧躺蜷腿：腰臀腿一体 S 曲线 + 足踝侧面弧",
    hipsDrop: -0.64, hipsShift: [0.08, 0, 0],
    rots: [
      { bone: "J_Bip_C_Hips", axis: "Z", deg: 86 },
      { bone: "J_Bip_C_Spine", axis: "Z", deg: 4 },
      { bone: "J_Bip_C_Head", axis: "Z", deg: -12 },
      { bone: "J_Bip_L_UpperLeg", axis: "X", deg: -38 },
      { bone: "J_Bip_L_UpperLeg", axis: "Z", deg: 2 },
      { bone: "J_Bip_L_LowerLeg", axis: "X", deg: 54 },
      { bone: "J_Bip_R_UpperLeg", axis: "X", deg: -12 },
      { bone: "J_Bip_R_LowerLeg", axis: "X", deg: 20 },
      { bone: "J_Bip_L_Foot", axis: "X", deg: -27 },
      { bone: "J_Bip_R_Foot", axis: "X", deg: -27 },
      { bone: "J_Bip_L_UpperArm", axis: "Z", deg: -64 },
      { bone: "J_Bip_L_UpperArm", axis: "X", deg: -57 },
      { bone: "J_Bip_L_LowerArm", axis: "Y", deg: -43 },
      { bone: "J_Bip_R_UpperArm", axis: "Z", deg: -78 },
      { bone: "J_Bip_R_UpperArm", axis: "X", deg: 27 },
      { bone: "J_Bip_R_LowerArm", axis: "Y", deg: 62 },
    ],
    poseTag: "她侧躺着，膝微微收起，腰臀与腿连成一道柔软的曲线，脚背松松地绷着。",
  },
  kneel_arch: {
    id: "kneel_arch", label: "跪仰", gender: "female",
    hint: "跪姿后仰挺胸：胸腰 S 线 + 足弓高拱 + 大腿前侧弧",
    hipsDrop: -0.68,
    rots: [
      ...SYM("J_Bip_{}_UpperLeg", "X", -78),
      ...SYM("J_Bip_{}_LowerLeg", "X", 137),
      ...SYM("J_Bip_{}_Foot", "X", -72),
      ...SYM("J_Bip_{}_ToeBase", "X", 18),
      { bone: "J_Bip_C_Hips", axis: "X", deg: -12 },
      { bone: "J_Bip_C_Spine", axis: "X", deg: -18 },
      { bone: "J_Bip_C_Chest", axis: "X", deg: -12 },
      { bone: "J_Bip_C_Head", axis: "X", deg: -14 },
      ...ARMZ(44),
      ...SYM("J_Bip_{}_LowerArm", "Y", -38),
    ],
    poseTag: "她双膝跪着，上身微微后仰，胸挺起来，腰向后反出一道弧，脚背贴地绷直。",
  },
  foot_play: {
    id: "foot_play", label: "足态", gender: "female",
    hint: "单足抬起贴近：足底弧、肉垫、趾腹正面展示",
    hipsDrop: -0.48,
    rots: [
      ...SYM("J_Bip_{}_UpperLeg", "X", -90),
      { bone: "J_Bip_L_UpperLeg", axis: "X", deg: -22 },
      { bone: "J_Bip_L_UpperLeg", axis: "Z", deg: -18 },
      { bone: "J_Bip_L_LowerLeg", axis: "X", deg: 34 },
      { bone: "J_Bip_L_Foot", axis: "X", deg: -58 },
      { bone: "J_Bip_L_Foot", axis: "Y", deg: -18 },
      { bone: "J_Bip_L_ToeBase", axis: "X", deg: 24 },
      { bone: "J_Bip_R_LowerLeg", axis: "X", deg: 122 },
      { bone: "J_Bip_R_Foot", axis: "X", deg: -38 },
      { bone: "J_Bip_C_Spine", axis: "X", deg: -8 },
      { bone: "J_Bip_L_UpperArm", axis: "Z", deg: -70 },
      { bone: "J_Bip_R_UpperArm", axis: "Z", deg: 60 },
    ],
    poseTag: "她抬起一只脚，足底微微朝向你，足弓与趾腹都绷得清晰。",
  },

  // ── v3.105：追加 4 套高收益姿态（跪趴 / 侧卧抬腿 / 斜倚坐 / 挺胸站）──────
  kneel_forward: {
    id: "kneel_forward", label: "跪趴", gender: "female",
    hint: "跪伏翘臀：腰塌臀高、腿后侧弧 + 足弓拉满",
    hipsDrop: -0.62,
    rots: [
      ...SYM("J_Bip_{}_UpperLeg", "X", -49),
      ...SYM("J_Bip_{}_LowerLeg", "X", 91),
      ...SYM("J_Bip_{}_Foot", "X", -29),
      ...SYM("J_Bip_{}_ToeBase", "X", 16),
      { bone: "J_Bip_C_Hips", axis: "X", deg: 60 },
      { bone: "J_Bip_C_Spine", axis: "X", deg: 34 },
      { bone: "J_Bip_C_Chest", axis: "X", deg: 9 },
      { bone: "J_Bip_C_Head", axis: "X", deg: -58 },
      ...ARMZ(82),
      ...SYM("J_Bip_{}_UpperArm", "X", -10),
      ...SYM("J_Bip_{}_LowerArm", "X", -8),
    ],
    poseTag: "她跪伏着，上身压低，腰塌下去，臀向后高高翘起，脚背贴着地绷直。",
  },
  // v3.107.0：撅臀（站姿俯身撑膝、臀向后上高翘）—— 「打屁股」的主姿态
  butt_up: {
    id: "butt_up", label: "撅臀", gender: "female",
    hint: "站定前俯、双膝微屈、臀向后上高翘，双手撑膝：腰塌臀翘 + 腿后侧弧 + 足弓",
    hipsDrop: -0.02, hipsShift: [0, 0, -0.10],
    rots: [
      ...SYM("J_Bip_{}_UpperLeg", "X", -10),
      ...SYM("J_Bip_{}_LowerLeg", "X", 22),
      ...SYM("J_Bip_{}_Foot", "X", -8),
      { bone: "J_Bip_C_Hips", axis: "X", deg: 50 },
      { bone: "J_Bip_C_Spine", axis: "X", deg: 30 },
      { bone: "J_Bip_C_Chest", axis: "X", deg: 4 },
      { bone: "J_Bip_C_Head", axis: "X", deg: -62 },
      ...ARMZ(80),
      ...SYM("J_Bip_{}_UpperArm", "X", -46),
      // 上臂已前摆，前臂再绕左右轴（世界 X）向下屈肘 —— 双手收向膝前（两侧同号）
      ...SYM("J_Bip_{}_LowerArm", "X", 70),
    ],
    poseTag: "她双脚并拢站定，上身前俯，腰塌下去，把臀向后高高翘起，两手撑着膝盖，脚背绷着。",
  },
  side_legs: {
    id: "side_legs", label: "侧卧抬腿", gender: "female",
    hint: "侧躺抬腿：腿内侧弧 + 足弓侧面线一起露",
    hipsDrop: -0.64, hipsShift: [0.08, 0, 0],
    rots: [
      { bone: "J_Bip_C_Hips", axis: "Z", deg: 86 },
      { bone: "J_Bip_C_Spine", axis: "Z", deg: 4 },
      { bone: "J_Bip_C_Head", axis: "Z", deg: -12 },
      { bone: "J_Bip_L_UpperLeg", axis: "X", deg: -21 },
      { bone: "J_Bip_L_UpperLeg", axis: "Z", deg: 42 },
      { bone: "J_Bip_L_LowerLeg", axis: "X", deg: 14 },
      { bone: "J_Bip_R_UpperLeg", axis: "X", deg: -12 },
      { bone: "J_Bip_R_LowerLeg", axis: "X", deg: 20 },
      { bone: "J_Bip_L_Foot", axis: "X", deg: -27 },
      { bone: "J_Bip_R_Foot", axis: "X", deg: -27 },
      { bone: "J_Bip_L_UpperArm", axis: "Z", deg: -64 },
      { bone: "J_Bip_L_UpperArm", axis: "X", deg: -57 },
      { bone: "J_Bip_L_LowerArm", axis: "Y", deg: -43 },
      { bone: "J_Bip_R_UpperArm", axis: "Z", deg: -78 },
      { bone: "J_Bip_R_UpperArm", axis: "X", deg: 27 },
      { bone: "J_Bip_R_LowerArm", axis: "Y", deg: 62 },
    ],
    poseTag: "她侧躺着，一条腿缓缓抬起来，脚背绷得笔直，另一条腿松松屈着。",
  },
  sit_lounge: {
    id: "sit_lounge", label: "斜倚坐", gender: "female",
    hint: "后仰斜坐、一手撑地：腰腹软塌、胸腰 S 线更松",
    hipsDrop: -0.46,
    rots: [
      ...SYM("J_Bip_{}_UpperLeg", "X", -78),
      { bone: "J_Bip_L_UpperLeg", axis: "Z", deg: -16 },
      { bone: "J_Bip_R_UpperLeg", axis: "Z", deg: 22 },
      ...SYM("J_Bip_{}_LowerLeg", "X", 96),
      { bone: "J_Bip_L_Foot", axis: "X", deg: -34 },
      { bone: "J_Bip_R_Foot", axis: "X", deg: -28 },
      { bone: "J_Bip_C_Hips", axis: "X", deg: -16 },
      { bone: "J_Bip_C_Spine", axis: "X", deg: -12 },
      { bone: "J_Bip_C_Chest", axis: "X", deg: -6 },
      { bone: "J_Bip_C_Head", axis: "X", deg: -4 },
      ...ARMZ(54),
      ...SYM("J_Bip_{}_UpperArm", "X", 32),
      ...SYM("J_Bip_{}_LowerArm", "Y", 10),
    ],
    poseTag: "她斜倚着坐在那里，一手撑在身后，腰软软地塌着，双腿斜斜屈在身前。",
  },
  stand_arch: {
    id: "stand_arch", label: "挺胸站", gender: "female",
    hint: "站姿后收腰、挺胸、双手背在身后：胸腰 S 线 + 单脚轻点",
    hipsDrop: 0, hipsShift: [0, 0, 0.04],
    rots: [
      { bone: "J_Bip_C_Hips", axis: "X", deg: -8 },
      { bone: "J_Bip_C_Spine", axis: "X", deg: -14 },
      { bone: "J_Bip_C_Chest", axis: "X", deg: -10 },
      { bone: "J_Bip_C_Head", axis: "X", deg: -8 },
      { bone: "J_Bip_L_UpperLeg", axis: "X", deg: -8 },
      { bone: "J_Bip_L_LowerLeg", axis: "X", deg: 14 },
      { bone: "J_Bip_L_Foot", axis: "X", deg: -20 },
      { bone: "J_Bip_R_UpperLeg", axis: "X", deg: 6 },
      { bone: "J_Bip_R_UpperLeg", axis: "Z", deg: 8 },
      { bone: "J_Bip_R_Foot", axis: "X", deg: -14 },
      { bone: "J_Bip_L_UpperArm", axis: "Z", deg: -58 },
      { bone: "J_Bip_R_UpperArm", axis: "Z", deg: 58 },
      ...SYM("J_Bip_{}_UpperArm", "X", 26),
      ...SYM("J_Bip_{}_LowerArm", "Y", 44),
    ],
    poseTag: "她站得笔直，胸口微微挺起，腰向后收出一道弧，两手背在身后，脚背松松绷着。",
  },

  // ── 男性惩罚三件套 + 压制 ──────────────────────────────────────
  punish_kneel: {
    id: "punish_kneel", label: "罚跪", gender: "male",
    hint: "双膝跪地、脚背绷直、脊柱微塌低头、手背身后",
    hipsDrop: -0.28,
    rots: [
      ...SYM("J_Bip_{}_UpperLeg", "X", -82),
      ...SYM("J_Bip_{}_LowerLeg", "X", 164),
      ...SYM("J_Bip_{}_Foot", "X", -76),
      ...SYM("J_Bip_{}_ToeBase", "X", 18),
      { bone: "J_Bip_C_Hips", axis: "X", deg: 8 },
      { bone: "J_Bip_C_Spine", axis: "X", deg: 16 },
      { bone: "J_Bip_C_Head", axis: "X", deg: 22 },
      ...ARMZ(18),
      ...SYM("J_Bip_{}_UpperArm", "X", 28),
      ...SYM("J_Bip_{}_LowerArm", "Y", 22),
    ],
    poseTag: "他双膝跪着，手背在身后，头低着，背绷得很紧。",
  },
  punish_bound: {
    id: "punish_bound", label: "受缚", gender: "male",
    hint: "手腕后缚、肩胛后收、胸被迫挺出、膝微屈脚一前一后",
    hipsDrop: -0.08,
    rots: [
      { bone: "J_Bip_L_UpperLeg", axis: "X", deg: -12 },
      { bone: "J_Bip_L_LowerLeg", axis: "X", deg: 20 },
      { bone: "J_Bip_L_Foot", axis: "X", deg: -8 },
      { bone: "J_Bip_R_UpperLeg", axis: "X", deg: 8 },
      { bone: "J_Bip_R_UpperLeg", axis: "Z", deg: 10 },
      { bone: "J_Bip_C_Hips", axis: "X", deg: -10 },
      { bone: "J_Bip_C_Spine", axis: "X", deg: -14 },
      { bone: "J_Bip_C_Chest", axis: "X", deg: -8 },
      ...SYM("J_Bip_{}_UpperArm", "X", 36),
      ...ARMZ(22),
      ...SYM("J_Bip_{}_LowerArm", "Y", 48),
      { bone: "J_Bip_C_Head", axis: "X", deg: 12 },
    ],
    poseTag: "他被缚着，肩胛向后收，胸被迫挺出来，膝盖微屈，站不太稳。",
  },
  punish_collapsed: {
    id: "punish_collapsed", label: "罚垮", gender: "male",
    hint: "侧倒瘫坐、腿一伸一屈、手垂地、头侧垂",
    hipsDrop: -0.58, hipsShift: [0.10, 0, 0],
    rots: [
      { bone: "J_Bip_C_Hips", axis: "Z", deg: 72 },
      { bone: "J_Bip_C_Spine", axis: "X", deg: 18 },
      { bone: "J_Bip_C_Head", axis: "Z", deg: 26 },
      { bone: "J_Bip_L_UpperLeg", axis: "X", deg: -24 },
      { bone: "J_Bip_L_LowerLeg", axis: "X", deg: 38 },
      { bone: "J_Bip_R_UpperLeg", axis: "X", deg: -52 },
      { bone: "J_Bip_R_LowerLeg", axis: "X", deg: 66 },
      { bone: "J_Bip_R_Foot", axis: "X", deg: -22 },
      ...ARMZ(34),
      ...SYM("J_Bip_{}_LowerArm", "X", -20),
    ],
    poseTag: "他侧倒在地上，一条腿伸着、一条腿屈着，手垂在一边，头歪向一侧。",
  },
  press_down: {
    id: "press_down", label: "压制", gender: "male",
    hint: "单膝压地、手按住，处置前奏",
    hipsDrop: -0.22,
    rots: [
      { bone: "J_Bip_L_UpperLeg", axis: "X", deg: -76 },
      { bone: "J_Bip_L_LowerLeg", axis: "X", deg: 118 },
      { bone: "J_Bip_L_Foot", axis: "X", deg: -40 },
      { bone: "J_Bip_R_UpperLeg", axis: "X", deg: -38 },
      { bone: "J_Bip_R_LowerLeg", axis: "X", deg: 56 },
      { bone: "J_Bip_C_Hips", axis: "X", deg: 18 },
      { bone: "J_Bip_C_Spine", axis: "X", deg: 22 },
      { bone: "J_Bip_L_UpperArm", axis: "X", deg: -52 },
      { bone: "J_Bip_R_UpperArm", axis: "X", deg: -60 },
      { bone: "J_Bip_L_LowerArm", axis: "Y", deg: 18 },
      { bone: "J_Bip_R_LowerArm", axis: "Y", deg: 18 },
    ],
    poseTag: "他单膝被压在地上，手撑着地，上身被迫前倾。",
  },
};

/** 足部形态键：叠加在任意姿态上（Foot / ToeBase 世界轴角度） */
export interface FootShapeDef { id: string; label: string; hint: string; rots: BoneRot[] }
export const FOOT_SHAPES: Record<string, FootShapeDef> = {
  arch_high: { id: "arch_high", label: "绷足弓", hint: "脚背绷出高足弓", rots: [...SYM("J_Bip_{}_Foot", "X", -16), ...SYM("J_Bip_{}_ToeBase", "X", 10)] },
  toes_curl: { id: "toes_curl", label: "蜷趾", hint: "五趾微蜷", rots: [...SYM("J_Bip_{}_ToeBase", "X", 20)] },
  toes_spread: { id: "toes_spread", label: "张趾", hint: "五趾微张", rots: [{ bone: "J_Bip_L_ToeBase", axis: "Y", deg: -10 }, { bone: "J_Bip_R_ToeBase", axis: "Y", deg: 10 }] },
  heel_raise: { id: "heel_raise", label: "抬跟", hint: "脚跟微抬、前掌点地", rots: [...SYM("J_Bip_{}_Foot", "X", -22)] },
  inner_roll: { id: "inner_roll", label: "内扣", hint: "脚踝内翻、双足内扣", rots: [{ bone: "J_Bip_L_Foot", axis: "Z", deg: 12 }, { bone: "J_Bip_R_Foot", axis: "Z", deg: -12 }] },
};

// ── v3.105：姿态微调（6+1 轴滑杆，-1..1）────────────────────────────
// 叠加在自由姿态 / 基础站姿之上；零点越界由 clampTweak 兜住（-1..1）。
export interface DollTweak {
  waist: number;   // 腰：正=前倾，负=后仰（弓腰）
  chest: number;   // 胸：正=含胸，负=挺胸
  head: number;    // 头：正=低头，负=抬头
  hips: number;    // 髋：侧摆/扭胯
  arms: number;    // 臂：正=双臂外展抬高
  legs: number;    // 腿：正=屈髋抬腿
  feet: number;    // 足：正=绷脚背，负=勾脚尖
}
export const DOLL_TWEAK_DEFAULT: DollTweak = { waist: 0, chest: 0, head: 0, hips: 0, arms: 0, legs: 0, feet: 0 };
export const DOLL_TWEAK_AXES: ReadonlyArray<{ id: keyof DollTweak; label: string; hint: string; maxDeg: number }> = [
  { id: "waist", label: "腰", hint: "腰段前后屈：正=前倾，负=后仰弓腰", maxDeg: 16 },
  { id: "chest", label: "胸", hint: "胸段前后屈：正=含胸，负=挺胸", maxDeg: 14 },
  { id: "head", label: "头", hint: "抬头低头：正=低头，负=抬头", maxDeg: 18 },
  { id: "hips", label: "髋", hint: "髋部侧摆扭胯", maxDeg: 12 },
  { id: "arms", label: "臂", hint: "双臂外展抬高", maxDeg: 26 },
  { id: "legs", label: "腿", hint: "屈髋抬腿（双腿）", maxDeg: 22 },
  { id: "feet", label: "足", hint: "足踝：正=绷脚背，负=勾脚尖", maxDeg: 26 },
];
export function clampTweak(v: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(-1, Math.min(1, n)) : 0;
}
/** 微调 → 世界轴骨骼角（与 FREE_POSES 同一口径，Doll3D 用 poseRotWorld 施加） */
export function tweakRotations(raw?: Partial<DollTweak> | null): BoneRot[] {
  if (!raw) return [];
  const t: DollTweak = {
    waist: clampTweak(raw.waist ?? 0), chest: clampTweak(raw.chest ?? 0), head: clampTweak(raw.head ?? 0),
    hips: clampTweak(raw.hips ?? 0), arms: clampTweak(raw.arms ?? 0), legs: clampTweak(raw.legs ?? 0), feet: clampTweak(raw.feet ?? 0),
  };
  const out: BoneRot[] = [];
  const push = (bone: string, axis: PoseAxis, deg: number) => { if (Math.abs(deg) > 0.01) out.push({ bone, axis, deg }); };
  push("J_Bip_C_Spine", "X", t.waist * 16);
  push("J_Bip_C_Chest", "X", t.chest * 14);
  push("J_Bip_C_Head", "X", t.head * 18);
  push("J_Bip_C_Hips", "Z", t.hips * 12);
  push("J_Bip_L_UpperArm", "Z", t.arms * 26);
  push("J_Bip_R_UpperArm", "Z", -t.arms * 26);
  push("J_Bip_L_UpperLeg", "X", -t.legs * 22);
  push("J_Bip_R_UpperLeg", "X", -t.legs * 22);
  push("J_Bip_L_Foot", "X", t.feet * 26);
  push("J_Bip_R_Foot", "X", t.feet * 26);
  return out;
}

export const FREE_POSE_OPTIONS: ReadonlyArray<{ id: FreePoseId; label: string; gender: "female" | "male" | "both" }> =
  (Object.keys(FREE_POSES) as FreePoseId[]).filter((id) => id !== "none").map((id) => ({
    id, label: FREE_POSES[id].label, gender: FREE_POSES[id].gender,
  }));

/** 状态 → 默认姿态（供面板/正文同源取用，不自动改存档） */
export function poseFromState(s: { gender?: string; imprisoned?: boolean; fear?: number; desire?: number; punished?: boolean }): FreePoseId {
  const female = s.gender !== "male";
  if (female) {
    if (s.punished || (s.fear ?? 0) >= 65) return "kneel_seiza";
    if ((s.desire ?? 0) >= 60) return "foot_present";
    if (s.imprisoned) return "sit_side";
    return "lean_wall";
  }
  if (s.punished || s.imprisoned) return (s.fear ?? 0) >= 70 ? "punish_collapsed" : "punish_kneel";
  return "punish_bound";
}
