/**
 * room-skin-kit.ts —— 夜间房间 3D 换皮组件大全与 9 套阶层预设（纯函数、零 IO）
 *
 * 设计目标：
 *   1. 三大阶层 × 各 3 套 = 9 套预设皮肤：
 *      - 宫中（palace）：朱漆鎏金寝殿 / 玉华清月宫阁 / 椒房绛纱暖阁
 *      - 一般（common）：栖云客栈素木房 / 民居柴扉暖炕 / 铺面阁楼暗室
 *      - 富有（wealthy）：世家红木大宅 / 豪商香闺绣楼 / 别院竹影水榭
 *   2. 模块化组件大全（背景 × N 复用）：
 *      底图(13) × 氛围滤镜(6) × 3D床型(5) × 3D帷幔(5) × 木色(6) × 织物(6) × 3D室内配饰(6) × 灯光粒子(5)
 *      外门守卫椅(3) 同源切换；所有床型统一对齐床面高度 y = 0.44，兼容既有素体与后续新 GLB 睡眠模型。
 */

export type RoomTier = "palace" | "common" | "wealthy";

export type RoomSkinPresetId =
  | "palace_vermilion"
  | "palace_jade"
  | "palace_crimson"
  | "common_inn"
  | "common_cottage"
  | "common_shop"
  | "wealthy_manor"
  | "wealthy_silk"
  | "wealthy_garden";

export type BackdropId =
  | "night_hall"
  | "imperial_street"
  | "brothel_chamber"
  | "courtyard_night"
  | "night_guest"
  | "night_house1"
  | "night_house2"
  | "inn_coffer"
  | "cloth_pattern"
  | "valley_spring"
  | "night_manor"
  | "night_inn"
  | "night_street";

export type MoodFilterId =
  | "imperial_gold"
  | "crimson_boudoir"
  | "jade_moon"
  | "moon_slate"
  | "amber_inn"
  | "bamboo_mist";

export type BedStyleId =
  | "canopy_imperial"
  | "canopy_manor"
  | "moon_arch"
  | "timber_frame"
  | "simple_kang";

export type CurtainStyleId =
  | "imperial_gold"
  | "double_drape"
  | "back_veil"
  | "bamboo_blind"
  | "none";

export type WoodPaletteId =
  | "vermilion_gold"
  | "rosewood"
  | "celadon_ebony"
  | "pearwood"
  | "pine_plain"
  | "weathered_elm";

export type FabricPaletteId =
  | "imperial_yellow"
  | "crimson_brocade"
  | "jade_silk"
  | "indigo_damask"
  | "lotus_silk"
  | "linen_homespun";

export type PropSetId =
  | "imperial_screen"
  | "manor_vanity"
  | "scholar_shelf"
  | "tea_table"
  | "inn_chest"
  | "none";

export type LightingPresetId =
  | "palace_lantern"
  | "crimson_candle"
  | "jade_moon"
  | "amber_oil"
  | "door_wind_lantern";

export type GuardChairStyleId =
  | "palace_bench"
  | "manor_armchair"
  | "common_stool";

export interface BackdropOption {
  id: BackdropId;
  label: string;
  url: string;
  category: "indoor" | "outdoor";
}

export interface MoodFilterOption {
  id: MoodFilterId;
  label: string;
  swatch: string;
  cssFilter: string;
  tintGradient: string;
  vignetteCss: string;
  glowCss: string;
  borderAccent: string;
  panelBg: string;
}

export interface BedStyleOption {
  id: BedStyleId;
  label: string;
  desc: string;
  bedSurfaceY: number;
}

export interface CurtainStyleOption {
  id: CurtainStyleId;
  label: string;
  desc: string;
}

export interface WoodPaletteOption {
  id: WoodPaletteId;
  label: string;
  swatch: string;
  primary: number;
  dark: number;
  trim: number;
  roughness: number;
  trimMetalness: number;
}

export interface FabricPaletteOption {
  id: FabricPaletteId;
  label: string;
  swatch: string;
  mattress: number;
  quilt: number;
  pillow: number;
  veil: number;
  veilOpacity: number;
}

export interface PropSetOption {
  id: PropSetId;
  label: string;
  desc: string;
}

export interface LightingPresetOption {
  id: LightingPresetId;
  label: string;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  keyColor: number;
  keyIntensity: number;
  accentColor: number;
  accentIntensity: number;
  flameColor: number;
  particleColor: number;
  particleCount: number;
  particleOpacity: number;
}

export interface GuardChairStyleOption {
  id: GuardChairStyleId;
  label: string;
  desc: string;
  stepColor: number;
  weapon: "halberd" | "sabre" | "staff";
  pillarTint: number;
}

export interface RoomSkinPreset {
  id: RoomSkinPresetId;
  tier: RoomTier;
  tierLabel: string;
  name: string;
  subtitle: string;
  badgeColor: string;
  backdrop: BackdropId;
  doorBackdrop: BackdropId;
  moodFilter: MoodFilterId;
  bedStyle: BedStyleId;
  curtainStyle: CurtainStyleId;
  wood: WoodPaletteId;
  fabric: FabricPaletteId;
  propSet: PropSetId;
  lighting: LightingPresetId;
  guardChair: GuardChairStyleId;
}

export interface RoomSkinOverrides {
  backdrop?: BackdropId;
  moodFilter?: MoodFilterId;
  bedStyle?: BedStyleId;
  curtainStyle?: CurtainStyleId;
  wood?: WoodPaletteId;
  fabric?: FabricPaletteId;
  propSet?: PropSetId;
  lighting?: LightingPresetId;
  guardChair?: GuardChairStyleId;
}

export interface ResolvedRoomSkin {
  presetId: RoomSkinPresetId;
  tier: RoomTier;
  tierLabel: string;
  name: string;
  subtitle: string;
  badgeColor: string;
  backdrop: BackdropOption;
  moodFilter: MoodFilterOption;
  bedStyle: BedStyleOption;
  curtainStyle: CurtainStyleOption;
  wood: WoodPaletteOption;
  fabric: FabricPaletteOption;
  propSet: PropSetOption;
  lighting: LightingPresetOption;
  guardChair: GuardChairStyleOption;
}

export const TIER_META: Record<RoomTier, { label: string; desc: string; accent: string }> = {
  palace: { label: "宫中", desc: "皇室重檐、鎏金朱漆、玉阁绛纱", accent: "#e8b85c" },
  common: { label: "一般", desc: "客栈素木、柴扉暖炕、铺面暗室", accent: "#9fb5a8" },
  wealthy: { label: "富有", desc: "世家红木、香闺绣楼、竹影水榭", accent: "#d99272" },
};

/** 13 张真实落盘的实景底图（复用 existing public/weaver/*） */
export const ROOM_BACKDROPS: BackdropOption[] = [
  { id: "night_hall", label: "大宅夜厅", url: "/weaver/ward/night/hall.webp", category: "indoor" },
  { id: "brothel_chamber", label: "绯灯绣阁", url: "/weaver/ward/60.webp", category: "indoor" },
  { id: "courtyard_night", label: "清幽庭院", url: "/weaver/ward/15.webp", category: "indoor" },
  { id: "night_guest", label: "客栈雅房", url: "/weaver/ward/night/guest.webp", category: "indoor" },
  { id: "night_house1", label: "民居西屋", url: "/weaver/ward/night/house1.webp", category: "indoor" },
  { id: "night_house2", label: "民居东屋", url: "/weaver/ward/night/house2.webp", category: "indoor" },
  { id: "inn_coffer", label: "酒楼柜房", url: "/weaver/ward/rooms/inn-coffer.webp", category: "indoor" },
  { id: "cloth_pattern", label: "绣坊内间", url: "/weaver/ward/rooms/cloth-pattern.webp", category: "indoor" },
  { id: "valley_spring", label: "山谷幽泉", url: "/weaver/world/valley-spring.webp", category: "outdoor" },
  { id: "imperial_street", label: "皇城御道", url: "/weaver/world/imperial-street.webp", category: "outdoor" },
  { id: "night_manor", label: "世家大门", url: "/weaver/ward/night/manor.webp", category: "outdoor" },
  { id: "night_inn", label: "酒楼夜门", url: "/weaver/ward/night/inn.webp", category: "outdoor" },
  { id: "night_street", label: "长街檐下", url: "/weaver/ward/night/street.webp", category: "outdoor" },
];

/** 6 套氛围滤镜（同一张底图 × 6 种光影气氛） */
export const MOOD_FILTERS: MoodFilterOption[] = [
  {
    id: "imperial_gold",
    label: "皇城鎏金",
    swatch: "linear-gradient(135deg,#6e2815,#d9a54a)",
    cssFilter: "brightness(0.46) saturate(1.18) sepia(0.28) contrast(1.06)",
    tintGradient: "linear-gradient(160deg, #541d0f88 0%, #26120966 48%, #d4a14228 100%)",
    vignetteCss: "radial-gradient(ellipse at 50% 42%, transparent 24%, #140804e0 95%)",
    glowCss: "radial-gradient(circle, #ffd16658 0%, #d4822a22 45%, transparent 72%)",
    borderAccent: "#e7b95c",
    panelBg: "#1b100b",
  },
  {
    id: "crimson_boudoir",
    label: "椒房绛红",
    swatch: "linear-gradient(135deg,#5a1622,#d66a6a)",
    cssFilter: "brightness(0.44) saturate(1.22) hue-rotate(-14deg) contrast(1.05)",
    tintGradient: "linear-gradient(165deg, #4b0f1b99 0%, #2b0b1255 52%, #e06a5c2a 100%)",
    vignetteCss: "radial-gradient(ellipse at 50% 44%, transparent 22%, #19060be2 95%)",
    glowCss: "radial-gradient(circle, #ff7a6650 0%, #b8293b26 48%, transparent 72%)",
    borderAccent: "#d97a72",
    panelBg: "#1c0c10",
  },
  {
    id: "jade_moon",
    label: "翠玉清月",
    swatch: "linear-gradient(135deg,#1d4a4c,#98d8cb)",
    cssFilter: "brightness(0.48) saturate(0.85) hue-rotate(24deg) contrast(1.05)",
    tintGradient: "linear-gradient(160deg, #1032348c 0%, #0b202460 55%, #7de2cb24 100%)",
    vignetteCss: "radial-gradient(ellipse at 50% 40%, transparent 26%, #051316de 95%)",
    glowCss: "radial-gradient(circle, #9ff0dd42 0%, #3ca69a1f 48%, transparent 72%)",
    borderAccent: "#87c9b8",
    panelBg: "#0a1719",
  },
  {
    id: "moon_slate",
    label: "月夜冷青",
    swatch: "linear-gradient(135deg,#1b2c38,#7fa6bf)",
    cssFilter: "brightness(0.45) saturate(0.76) hue-rotate(8deg)",
    tintGradient: "linear-gradient(180deg, #0d1d2970 0%, #07111888 100%)",
    vignetteCss: "radial-gradient(ellipse at 50% 45%, transparent 25%, #050c10e0 95%)",
    glowCss: "radial-gradient(circle, #8ec5e83a 0%, transparent 70%)",
    borderAccent: "#8db2c7",
    panelBg: "#0b141a",
  },
  {
    id: "amber_inn",
    label: "客栈昏黄",
    swatch: "linear-gradient(135deg,#3e2b18,#c99552)",
    cssFilter: "brightness(0.47) saturate(0.92) sepia(0.22)",
    tintGradient: "linear-gradient(170deg, #2d1e1078 0%, #17100988 100%)",
    vignetteCss: "radial-gradient(ellipse at 50% 45%, transparent 24%, #0f0a06e2 95%)",
    glowCss: "radial-gradient(circle, #ffba6642 0%, transparent 70%)",
    borderAccent: "#d4af73",
    panelBg: "#14100b",
  },
  {
    id: "bamboo_mist",
    label: "幽林青雾",
    swatch: "linear-gradient(135deg,#1e3828,#8ec499)",
    cssFilter: "brightness(0.48) saturate(0.9) hue-rotate(16deg)",
    tintGradient: "linear-gradient(160deg, #10241880 0%, #0a181270 55%, #84d69c24 100%)",
    vignetteCss: "radial-gradient(ellipse at 50% 42%, transparent 25%, #06110bde 95%)",
    glowCss: "radial-gradient(circle, #b0e8ba3a 0%, #3d7d521e 50%, transparent 72%)",
    borderAccent: "#84bd90",
    panelBg: "#0a150f",
  },
];

/** 5 种 3D 床型（床面高度统一 0.44，兼容既有素体与后续新 GLB） */
export const BED_STYLES: BedStyleOption[] = [
  { id: "canopy_imperial", label: "重檐鎏金拔步床", desc: "双层踏台 + 雕栏围屏 + 四柱鎏金重檐顶", bedSurfaceY: 0.44 },
  { id: "canopy_manor", label: "世家雕花架子床", desc: "四高柱 + 雕花围板 + 踏脚矮凳", bedSurfaceY: 0.44 },
  { id: "moon_arch", label: "香闺圆月拱门榻", desc: "圆月镂空拱框 + 柔曲线护栏", bedSurfaceY: 0.44 },
  { id: "timber_frame", label: "客栈素木架床", desc: "方柱简约床架 + 矮木床头", bedSurfaceY: 0.44 },
  { id: "simple_kang", label: "民居暖炕矮榻", desc: "青砖砌基 + 苇席矮榻 + 朴素被褥", bedSurfaceY: 0.44 },
];

/** 5 种 3D 帷幔 */
export const CURTAIN_STYLES: CurtainStyleOption[] = [
  { id: "imperial_gold", label: "鎏金双层垂幔", desc: "金穗横楣 + 双侧厚重垂帐 + 后纱" },
  { id: "double_drape", label: "左右束纱帐", desc: "两侧半束垂帘 + 通透后纱" },
  { id: "back_veil", label: "单幅轻纱帘", desc: "清爽后侧单帘，遮挡最少" },
  { id: "bamboo_blind", label: "半卷细竹帘", desc: "雅致横纹竹帘，适合水榭别院" },
  { id: "none", label: "素净无帷幔", desc: "完整露出床架与人物动作" },
];

/** 6 种木质色板 */
export const WOOD_PALETTES: WoodPaletteOption[] = [
  { id: "vermilion_gold", label: "朱漆鎏金", swatch: "#7c1f1a", primary: 0x6f1d18, dark: 0x3b0f0d, trim: 0xd9a84e, roughness: 0.48, trimMetalness: 0.78 },
  { id: "rosewood", label: "红木酸枝", swatch: "#5a2620", primary: 0x4f211c, dark: 0x2d110e, trim: 0xc49552, roughness: 0.56, trimMetalness: 0.46 },
  { id: "celadon_ebony", label: "沉香乌木", swatch: "#2c3d3b", primary: 0x283534, dark: 0x172020, trim: 0x98c2b3, roughness: 0.54, trimMetalness: 0.35 },
  { id: "pearwood", label: "黄花梨木", swatch: "#754626", primary: 0x6c3e22, dark: 0x3e2212, trim: 0xdfb46c, roughness: 0.58, trimMetalness: 0.42 },
  { id: "pine_plain", label: "素杉原木", swatch: "#735439", primary: 0x6a4e35, dark: 0x453120, trim: 0x8b6c4c, roughness: 0.82, trimMetalness: 0.1 },
  { id: "weathered_elm", label: "老榆灰木", swatch: "#52473c", primary: 0x4d4339, dark: 0x2f2822, trim: 0x6d6052, roughness: 0.88, trimMetalness: 0.08 },
];

/** 6 种织物色板 */
export const FABRIC_PALETTES: FabricPaletteOption[] = [
  { id: "imperial_yellow", label: "明黄龙锦", swatch: "#d9b04e", mattress: 0xf1e0b2, quilt: 0xc7922e, pillow: 0x8b231d, veil: 0xffe4a0, veilOpacity: 0.28 },
  { id: "crimson_brocade", label: "绛红鸳鸯锦", swatch: "#9f2f35", mattress: 0xf0d6cf, quilt: 0x8c262c, pillow: 0x5c1822, veil: 0xf3a6a0, veilOpacity: 0.27 },
  { id: "jade_silk", label: "月白玉绸", swatch: "#84bab0", mattress: 0xe3efeb, quilt: 0x5c968d, pillow: 0x2d5857, veil: 0xcaf0e6, veilOpacity: 0.26 },
  { id: "indigo_damask", label: "黛青提花缎", swatch: "#3d566d", mattress: 0xdce4ea, quilt: 0x314a61, pillow: 0x24303e, veil: 0xaec9de, veilOpacity: 0.24 },
  { id: "lotus_silk", label: "藕荷苏绣", swatch: "#c38e9c", mattress: 0xf2e4e6, quilt: 0xb17688, pillow: 0x7a4152, veil: 0xf6d5dc, veilOpacity: 0.28 },
  { id: "linen_homespun", label: "素麻粗布", swatch: "#b8a281", mattress: 0xdccbb0, quilt: 0x7a6551, pillow: 0x5c4738, veil: 0xe6d6bc, veilOpacity: 0.2 },
];

/** 6 套 3D 室内配饰 */
export const PROP_SETS: PropSetOption[] = [
  { id: "imperial_screen", label: "鎏金折屏香炉", desc: "三折金边屏风 + 鹤足香炉 + 宫灯架" },
  { id: "manor_vanity", label: "绣楼梳妆铜镜", desc: "梳妆台 + 立镜 + 锦匣 + 鎏金火盆" },
  { id: "scholar_shelf", label: "博古架青花瓶", desc: "错层架柜 + 青花瓷瓶 + 书卷筒" },
  { id: "tea_table", label: "矮几茶具折扇", desc: "床畔方几 + 陶壶茶盏 + 烛台" },
  { id: "inn_chest", label: "行旅木箱陶壶", desc: "包铁木箱 + 矮凳 + 粗陶水壶" },
  { id: "none", label: "精简无配饰", desc: "只留床榻与烛台，帧率最轻" },
];

/** 5 种 3D 灯光与悬浮粒子 */
export const LIGHTING_PRESETS: LightingPresetOption[] = [
  { id: "palace_lantern", label: "皇宫金灯", hemiSky: 0xffe0aa, hemiGround: 0x452216, hemiIntensity: 1.12, keyColor: 0xffd592, keyIntensity: 1.48, accentColor: 0xffa642, accentIntensity: 2.55, flameColor: 0xffe082, particleColor: 0xffd87a, particleCount: 42, particleOpacity: 0.65 },
  { id: "crimson_candle", label: "红烛暖映", hemiSky: 0xf4a89e, hemiGround: 0x3b151a, hemiIntensity: 1.02, keyColor: 0xffb3a0, keyIntensity: 1.25, accentColor: 0xff6e4a, accentIntensity: 2.6, flameColor: 0xffc070, particleColor: 0xff9a76, particleCount: 36, particleOpacity: 0.62 },
  { id: "jade_moon", label: "翠月清辉", hemiSky: 0xa6e8dc, hemiGround: 0x1e3332, hemiIntensity: 1.12, keyColor: 0xc2f6ea, keyIntensity: 1.42, accentColor: 0x6cd8c8, accentIntensity: 1.9, flameColor: 0xdffef5, particleColor: 0xb6f7e6, particleCount: 34, particleOpacity: 0.55 },
  { id: "amber_oil", label: "昏黄油灯", hemiSky: 0x99b8cc, hemiGround: 0x3b2a1e, hemiIntensity: 1.0, keyColor: 0xbcd8ee, keyIntensity: 1.22, accentColor: 0xffb45c, accentIntensity: 2.25, flameColor: 0xffd27a, particleColor: 0xffcc88, particleCount: 22, particleOpacity: 0.42 },
  { id: "door_wind_lantern", label: "檐下风灯", hemiSky: 0x8bb2c9, hemiGround: 0x2c241d, hemiIntensity: 0.96, keyColor: 0x9fd0ee, keyIntensity: 1.32, accentColor: 0xffa84d, accentIntensity: 2.15, flameColor: 0xffd073, particleColor: 0xc5e4f5, particleCount: 18, particleOpacity: 0.38 },
];

/** 3 种外门守卫椅 */
export const GUARD_CHAIR_STYLES: GuardChairStyleOption[] = [
  { id: "palace_bench", label: "宫门朱漆官椅", desc: "高背官椅 + 朱红殿柱 + 鎏金宫灯 + 立戟", stepColor: 0x5c534c, weapon: "halberd", pillarTint: 0x6e1a15 },
  { id: "manor_armchair", label: "大户太师圈椅", desc: "扶手圈椅 + 青石高阶 + 佩刀 + 铜框灯", stepColor: 0x414d4f, weapon: "sabre", pillarTint: 0x352119 },
  { id: "common_stool", label: "旧木靠背矮椅", desc: "朴素木椅 + 门栓木柱 + 哨棒 + 油纸灯", stepColor: 0x4a453e, weapon: "staff", pillarTint: 0x453222 },
];

/** 9 套阶层预设（宫中 3 / 一般 3 / 富有 3） */
export const ROOM_SKIN_PRESETS: RoomSkinPreset[] = [
  // ── 宫中 3 套 ──
  {
    id: "palace_vermilion",
    tier: "palace",
    tierLabel: "宫中",
    name: "朱漆鎏金寝殿",
    subtitle: "重檐拔步床、明黄龙锦与折屏香炉",
    badgeColor: "#e8b85c",
    backdrop: "night_hall",
    doorBackdrop: "imperial_street",
    moodFilter: "imperial_gold",
    bedStyle: "canopy_imperial",
    curtainStyle: "imperial_gold",
    wood: "vermilion_gold",
    fabric: "imperial_yellow",
    propSet: "imperial_screen",
    lighting: "palace_lantern",
    guardChair: "palace_bench",
  },
  {
    id: "palace_jade",
    tier: "palace",
    tierLabel: "宫中",
    name: "玉华清月宫阁",
    subtitle: "沉香乌木重檐、月白玉绸与清辉月尘",
    badgeColor: "#87d3c2",
    backdrop: "courtyard_night",
    doorBackdrop: "imperial_street",
    moodFilter: "jade_moon",
    bedStyle: "canopy_imperial",
    curtainStyle: "double_drape",
    wood: "celadon_ebony",
    fabric: "jade_silk",
    propSet: "scholar_shelf",
    lighting: "jade_moon",
    guardChair: "palace_bench",
  },
  {
    id: "palace_crimson",
    tier: "palace",
    tierLabel: "宫中",
    name: "椒房绛纱暖阁",
    subtitle: "圆月拱门卧榻、绛红鸳鸯锦与红烛暖映",
    badgeColor: "#e3827a",
    backdrop: "brothel_chamber",
    doorBackdrop: "imperial_street",
    moodFilter: "crimson_boudoir",
    bedStyle: "moon_arch",
    curtainStyle: "imperial_gold",
    wood: "vermilion_gold",
    fabric: "crimson_brocade",
    propSet: "manor_vanity",
    lighting: "crimson_candle",
    guardChair: "palace_bench",
  },

  // ── 一般 3 套 ──
  {
    id: "common_inn",
    tier: "common",
    tierLabel: "一般",
    name: "栖云客栈素木房",
    subtitle: "素杉架床、单幅轻纱与行旅木箱",
    badgeColor: "#d4af73",
    backdrop: "night_guest",
    doorBackdrop: "night_inn",
    moodFilter: "amber_inn",
    bedStyle: "timber_frame",
    curtainStyle: "back_veil",
    wood: "pine_plain",
    fabric: "indigo_damask",
    propSet: "inn_chest",
    lighting: "amber_oil",
    guardChair: "common_stool",
  },
  {
    id: "common_cottage",
    tier: "common",
    tierLabel: "一般",
    name: "民居柴扉暖炕",
    subtitle: "砌砖暖炕矮榻、素麻粗布与陶壶油灯",
    badgeColor: "#a8b4a0",
    backdrop: "night_house1",
    doorBackdrop: "night_street",
    moodFilter: "moon_slate",
    bedStyle: "simple_kang",
    curtainStyle: "none",
    wood: "weathered_elm",
    fabric: "linen_homespun",
    propSet: "tea_table",
    lighting: "amber_oil",
    guardChair: "common_stool",
  },
  {
    id: "common_shop",
    tier: "common",
    tierLabel: "一般",
    name: "铺面阁楼暗室",
    subtitle: "老榆木床、柜房窄间与行商暗锁门",
    badgeColor: "#b8a894",
    backdrop: "inn_coffer",
    doorBackdrop: "night_street",
    moodFilter: "amber_inn",
    bedStyle: "timber_frame",
    curtainStyle: "bamboo_blind",
    wood: "weathered_elm",
    fabric: "linen_homespun",
    propSet: "inn_chest",
    lighting: "door_wind_lantern",
    guardChair: "common_stool",
  },

  // ── 富有 3 套 ──
  {
    id: "wealthy_manor",
    tier: "wealthy",
    tierLabel: "富有",
    name: "世家红木大宅",
    subtitle: "红木酸枝架子床、博古架与太师椅门房",
    badgeColor: "#d99a74",
    backdrop: "night_hall",
    doorBackdrop: "night_manor",
    moodFilter: "moon_slate",
    bedStyle: "canopy_manor",
    curtainStyle: "double_drape",
    wood: "rosewood",
    fabric: "indigo_damask",
    propSet: "scholar_shelf",
    lighting: "amber_oil",
    guardChair: "manor_armchair",
  },
  {
    id: "wealthy_silk",
    tier: "wealthy",
    tierLabel: "富有",
    name: "豪商香闺绣楼",
    subtitle: "黄花梨圆月榻、藕荷苏绣与梳妆铜镜",
    badgeColor: "#e29ead",
    backdrop: "cloth_pattern",
    doorBackdrop: "night_manor",
    moodFilter: "crimson_boudoir",
    bedStyle: "moon_arch",
    curtainStyle: "double_drape",
    wood: "pearwood",
    fabric: "lotus_silk",
    propSet: "manor_vanity",
    lighting: "crimson_candle",
    guardChair: "manor_armchair",
  },
  {
    id: "wealthy_garden",
    tier: "wealthy",
    tierLabel: "富有",
    name: "别院竹影水榭",
    subtitle: "梨木架床、细竹卷帘与幽林青雾茶几",
    badgeColor: "#8ec899",
    backdrop: "valley_spring",
    doorBackdrop: "night_manor",
    moodFilter: "bamboo_mist",
    bedStyle: "canopy_manor",
    curtainStyle: "bamboo_blind",
    wood: "pearwood",
    fabric: "jade_silk",
    propSet: "tea_table",
    lighting: "jade_moon",
    guardChair: "manor_armchair",
  },
];

function byId<T extends { id: string }>(list: T[], id: string | undefined, fallback: T): T {
  return (id ? list.find((item) => item.id === id) : undefined) || fallback;
}

export function getPreset(presetId?: RoomSkinPresetId): RoomSkinPreset {
  return (presetId ? ROOM_SKIN_PRESETS.find((p) => p.id === presetId) : undefined) || ROOM_SKIN_PRESETS[3]; // 默认 common_inn
}

export function resolveRoomSkin(
  presetId: RoomSkinPresetId = "common_inn",
  overrides?: RoomSkinOverrides,
  mode: "room_bed" | "door_guard" | "none" = "room_bed",
): ResolvedRoomSkin {
  const preset = getPreset(presetId);
  const chosenBackdropId =
    overrides?.backdrop || (mode === "door_guard" ? preset.doorBackdrop : preset.backdrop);
  return {
    presetId: preset.id,
    tier: preset.tier,
    tierLabel: preset.tierLabel,
    name: preset.name,
    subtitle: preset.subtitle,
    badgeColor: preset.badgeColor,
    backdrop: byId(ROOM_BACKDROPS, chosenBackdropId, ROOM_BACKDROPS[4]),
    moodFilter: byId(MOOD_FILTERS, overrides?.moodFilter || preset.moodFilter, MOOD_FILTERS[4]),
    bedStyle: byId(BED_STYLES, overrides?.bedStyle || preset.bedStyle, BED_STYLES[3]),
    curtainStyle: byId(CURTAIN_STYLES, overrides?.curtainStyle || preset.curtainStyle, CURTAIN_STYLES[2]),
    wood: byId(WOOD_PALETTES, overrides?.wood || preset.wood, WOOD_PALETTES[4]),
    fabric: byId(FABRIC_PALETTES, overrides?.fabric || preset.fabric, FABRIC_PALETTES[3]),
    propSet: byId(PROP_SETS, overrides?.propSet || preset.propSet, PROP_SETS[4]),
    lighting: byId(LIGHTING_PRESETS, overrides?.lighting || preset.lighting, LIGHTING_PRESETS[3]),
    guardChair: byId(GUARD_CHAIR_STYLES, overrides?.guardChair || preset.guardChair, GUARD_CHAIR_STYLES[2]),
  };
}

/** 按场所与关键词自动匹配对应的阶层皮肤 */
export function defaultPresetForVenue(
  venue: string,
  room: string,
  place = "",
  skinIdx = 0,
): RoomSkinPresetId {
  const text = `${venue} ${room} ${place}`;
  if (venue === "palace" || /皇宫|宫中|宫阁|寝殿|椒房|御殿|玉华/.test(text)) {
    if (/玉|翠|清|竹|冷/.test(text)) return "palace_jade";
    if (/椒房|妃|暖阁|绛|红/.test(text)) return "palace_crimson";
    return "palace_vermilion";
  }
  if (venue === "manor") return skinIdx % 2 === 1 ? "wealthy_silk" : "wealthy_manor";
  if (venue === "brothel") return "wealthy_silk";
  if (venue === "courtyard") return "wealthy_garden";
  if (venue === "homes") return room === "bridge" || skinIdx % 2 === 1 ? "common_cottage" : "common_inn";
  if (["workshop", "merchant-street", "erotic-shop", "blackmarket"].includes(venue)) return "common_shop";
  return "common_inn";
}

export function listPresetsByTier(): Record<RoomTier, RoomSkinPreset[]> {
  return {
    palace: ROOM_SKIN_PRESETS.filter((p) => p.tier === "palace"),
    common: ROOM_SKIN_PRESETS.filter((p) => p.tier === "common"),
    wealthy: ROOM_SKIN_PRESETS.filter((p) => p.tier === "wealthy"),
  };
}

export function computeSkinCombinationCount(): {
  backdropXFilter: number;
  indoorTotal: number;
  guardTotal: number;
  grandTotal: number;
} {
  const indoorBackdrops = ROOM_BACKDROPS.filter((b) => b.category === "indoor").length;
  const outdoorBackdrops = ROOM_BACKDROPS.filter((b) => b.category === "outdoor").length;
  const backdropXFilter = ROOM_BACKDROPS.length * MOOD_FILTERS.length;
  const indoorTotal =
    indoorBackdrops *
    MOOD_FILTERS.length *
    BED_STYLES.length *
    CURTAIN_STYLES.length *
    WOOD_PALETTES.length *
    FABRIC_PALETTES.length *
    PROP_SETS.length *
    LIGHTING_PRESETS.length;
  const guardTotal =
    outdoorBackdrops *
    MOOD_FILTERS.length *
    GUARD_CHAIR_STYLES.length *
    WOOD_PALETTES.length *
    LIGHTING_PRESETS.length;
  return {
    backdropXFilter,
    indoorTotal,
    guardTotal,
    grandTotal: indoorTotal + guardTotal,
  };
}

export function pickRandomOverrides(): RoomSkinOverrides {
  const pick = <T extends { id: string }>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)].id;
  return {
    backdrop: pick(ROOM_BACKDROPS) as BackdropId,
    moodFilter: pick(MOOD_FILTERS) as MoodFilterId,
    bedStyle: pick(BED_STYLES) as BedStyleId,
    curtainStyle: pick(CURTAIN_STYLES) as CurtainStyleId,
    wood: pick(WOOD_PALETTES) as WoodPaletteId,
    fabric: pick(FABRIC_PALETTES) as FabricPaletteId,
    propSet: pick(PROP_SETS) as PropSetId,
    lighting: pick(LIGHTING_PRESETS) as LightingPresetId,
    guardChair: pick(GUARD_CHAIR_STYLES) as GuardChairStyleId,
  };
}
