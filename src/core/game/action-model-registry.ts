/**
 * action-model-registry.ts —— 全套 22 个 3D 动作插槽注册表与即插即用解析（纯函数、零 IO）
 *
 * 覆盖：
 *   - P0 核心双人（6）：titjob（乳交/雪拥双峰）、oral_deepthroat、cowgirl、doggy_rear、missionary_bed、hand_foot_edge
 *   - P1 调教专项（6）：intercrural、self_masturbation、cunnilingus_rimming、beads_step、male_tease、punish_faint
 *   - P2 青楼风雅（5）：brothel_qin、brothel_dance、brothel_tea、brothel_games、bath_care
 *   - EXT 高爽感拓展（5）：wall_press、shy_undress、embrace_kiss、bound_struggle、sleep_tease_wake
 */
import type { RoomSkinPresetId } from "./room-skin-kit";

export type ActionTier = "P0" | "P1" | "P2" | "EXT";
export type ActionPhase = "slow" | "fast" | "climax";
export type ActionOriginAnchor = "bed_y0" | "floor_y0" | "wall_y0";
export type ActionStageKind = "bed" | "floor" | "wall" | "bath";

export type ActionSlotKey =
  | "titjob"
  | "oral_deepthroat"
  | "cowgirl"
  | "doggy_rear"
  | "missionary_bed"
  | "hand_foot_edge"
  | "intercrural"
  | "self_masturbation"
  | "cunnilingus_rimming"
  | "beads_step"
  | "male_tease"
  | "punish_faint"
  | "brothel_qin"
  | "brothel_dance"
  | "brothel_tea"
  | "brothel_games"
  | "bath_care"
  | "wall_press"
  | "shy_undress"
  | "embrace_kiss"
  | "bound_struggle"
  | "sleep_tease_wake";

export interface ActionManifestSlot {
  ready?: boolean;
  customModel?: string;
  variants?: Record<string,string>;
  clips?: Partial<Record<ActionPhase, string>>;
  originAnchor?: ActionOriginAnchor;
  participants?: 1 | 2;
}

export interface ActionModelManifest {
  version: number;
  slots: Partial<Record<ActionSlotKey, ActionManifestSlot>>;
}

export interface ActionSlotDef {
  slot: ActionSlotKey;
  tier: ActionTier;
  label: string;
  brothelName: string;
  desc: string;
  buttons: string[];
  originAnchor: ActionOriginAnchor;
  stageKind: ActionStageKind;
  participants: 1 | 2;
  defaultSkinId: RoomSkinPresetId;
  clips: Record<ActionPhase, string>;
  phaseText: Record<ActionPhase, string>;
  /** 未放入真 GLB 时的程序化回退姿态类型 */
  fallbackPose:
    | "titjob"
    | "kneel_oral"
    | "cowgirl"
    | "doggy"
    | "lie_open"
    | "stroke_edge"
    | "side_grinding"
    | "self_touch"
    | "lick_low"
    | "bead_arc"
    | "male_arch"
    | "punish_drop"
    | "sit_qin"
    | "stand_dance"
    | "sit_tea"
    | "stand_game"
    | "bath_soak"
    | "wall_stand"
    | "stand_shy"
    | "bed_hug"
    | "kneel_bound"
    | "sleep_stir";
}

export const ACTION_PHASE_LABEL: Record<ActionPhase, string> = {
  slow: "慢速循环",
  fast: "快速冲刺",
  climax: "高潮余韵",
};

export const ACTION_TIER_META: Record<ActionTier, { label: string; desc: string; accent: string }> = {
  P0: { label: "P0 核心双人", desc: "调教 · 青楼 · 夜潜全复用", accent: "#e8b85c" },
  P1: { label: "P1 调教专项", desc: "已有玩法缺口补齐", accent: "#df8d7a" },
  P2: { label: "P2 青楼风雅", desc: "花厅 / 雅间 / 浴房专属气质", accent: "#88c9b8" },
  EXT: { label: "EXT 高爽感拓展", desc: "壁咚 / 解带 / 温存 / 惊醒", accent: "#c7a3e6" },
};

export const ACTION_SLOTS: ReadonlyArray<ActionSlotDef> = Object.freeze([
  // ── P0 核心双人（6）──
  {
    slot: "titjob",
    tier: "P0",
    label: "乳交",
    brothelName: "雪拥双峰",
    desc: "跪坐前倾、双臂内夹聚拢胸部上下挤压起伏，配仰视眼神。",
    buttons: ["titjob"],
    originAnchor: "floor_y0",
    stageKind: "floor",
    participants: 2,
    defaultSkinId: "palace_crimson",
    clips: { slow: "titjob_slow", fast: "titjob_fast", climax: "titjob_climax" },
    phaseText: {
      slow: "缓拢前倾，轻盈上下揉压，呼吸渐热。",
      fast: "双臂收紧加快节奏，胸脯起伏贴合，目光上抬。",
      climax: "顶至极限微颤顿住，肩颈泛红喘息回落。",
    },
    fallbackPose: "titjob",
  },
  {
    slot: "oral_deepthroat",
    tier: "P0",
    label: "口交 / 深喉",
    brothelName: "含英 / 探骊珠",
    desc: "跪姿吞吐循环（慢/快）＋深喉按头停顿、咽喉发颤与轻咳。",
    buttons: ["oral", "deepthroat"],
    originAnchor: "floor_y0",
    stageKind: "floor",
    participants: 2,
    defaultSkinId: "wealthy_manor",
    clips: { slow: "oral_slow", fast: "oral_fast", climax: "deepthroat_climax" },
    phaseText: {
      slow: "跪伏迎上，唇舌轻浅吞吐试探。",
      fast: "按住发顶节奏加速，呼吸破碎。",
      climax: "深喉停顿发颤，退开半寸轻咳泛泪。",
    },
    fallbackPose: "kneel_oral",
  },
  {
    slot: "cowgirl",
    tier: "P0",
    label: "骑乘位（女上）",
    brothelName: "飞燕乘风",
    desc: "跨坐腰胯上下与前后摇摆，支持扶胸或后仰高潮。",
    buttons: ["cowgirl"],
    originAnchor: "bed_y0",
    stageKind: "bed",
    participants: 2,
    defaultSkinId: "wealthy_silk",
    clips: { slow: "cowgirl_slow", fast: "cowgirl_fast", climax: "cowgirl_climax" },
    phaseText: {
      slow: "跨坐腰间缓缓起伏摇曳，烛影随之晃动。",
      fast: "双手扶胸加快频率，腰肢折出饱满弧度。",
      climax: "后仰弓背短促颤抖，力尽伏回胸膛喘息。",
    },
    fallbackPose: "cowgirl",
  },
  {
    slot: "doggy_rear",
    tier: "P0",
    label: "后入 / 跪趴交合",
    brothelName: "云雨 / 后庭花 / 玉关",
    desc: "前后穴共用跪趴骨架微调角度，含慢→快→顶深抽搐循环。",
    buttons: ["vaginal", "anal", "rape", "rape_anal", "prostate_massage"],
    originAnchor: "bed_y0",
    stageKind: "bed",
    participants: 2,
    defaultSkinId: "palace_vermilion",
    clips: { slow: "doggy_slow", fast: "doggy_fast", climax: "doggy_climax" },
    phaseText: {
      slow: "塌腰跪伏承迎，试探般一进一退。",
      fast: "攥住腰窝加快撞击，床帷轻轻晃荡。",
      climax: "抵深短暂停顿，全身痉挛软落枕褥。",
    },
    fallbackPose: "doggy",
  },
  {
    slot: "missionary_bed",
    tier: "P0",
    label: "传教士 / 面对面",
    brothelName: "鸳鸯交颈",
    desc: "仰卧分腿环腰抬腿，直落 9 套 3D 床榻，夜潜采花亦可复用。",
    buttons: ["voluntary_sex"],
    originAnchor: "bed_y0",
    stageKind: "bed",
    participants: 2,
    defaultSkinId: "palace_jade",
    clips: { slow: "missionary_slow", fast: "missionary_fast", climax: "missionary_climax" },
    phaseText: {
      slow: "十指相扣俯身相就，呼吸交缠缓缓律动。",
      fast: "双腿环腰抬高，节拍渐急眼尾潮红。",
      climax: "紧拥胸膛颤鸣，余韵里不肯松手。",
    },
    fallbackPose: "lie_open",
  },
  {
    slot: "hand_foot_edge",
    tier: "P0",
    label: "手交 / 足交 / 寸止",
    brothelName: "纤纤玉手 / 三寸金莲 / 留春",
    desc: "精修手足交互，寸止模式补「加速→急停绷紧→喘息发抖」。",
    buttons: ["handjob", "footjob", "edge_start", "edge_stroke", "edge_hold", "edge_abort"],
    originAnchor: "floor_y0",
    stageKind: "floor",
    participants: 2,
    defaultSkinId: "wealthy_silk",
    clips: { slow: "stroke_slow", fast: "stroke_fast", climax: "edge_hold_climax" },
    phaseText: {
      slow: "纤指与足弓轻拢慢捻，试探敏感处。",
      fast: "节奏陡然加快逼近寸止红线。",
      climax: "卡在临界急停绷紧，呼吸乱成一片发抖。",
    },
    fallbackPose: "stroke_edge",
  },

  // ── P1 调教专项（6）──
  {
    slot: "intercrural",
    tier: "P1",
    label: "素股（腿根夹磨）",
    brothelName: "并蒂莲",
    desc: "并拢大腿前后夹磨，不插入但腿臀曲线张力拉满。",
    buttons: ["intercrural"],
    originAnchor: "bed_y0",
    stageKind: "bed",
    participants: 2,
    defaultSkinId: "wealthy_garden",
    clips: { slow: "intercrural_slow", fast: "intercrural_fast", climax: "intercrural_climax" },
    phaseText: {
      slow: "双腿并拢微夹，顺着腿根温热滑磨。",
      fast: "大腿肌理绷紧加速摩擦，轻喘难抑。",
      climax: "双膝内扣颤抖夹紧，余温湿润腿侧。",
    },
    fallbackPose: "side_grinding",
  },
  {
    slot: "self_masturbation",
    tier: "P1",
    label: "自行抚慰（自慰）",
    brothelName: "独怜花",
    desc: "仰卧或斜倚单手抚胸、一手探下，带违约羞耻表情。",
    buttons: ["self_masturbation"],
    originAnchor: "bed_y0",
    stageKind: "bed",
    participants: 1,
    defaultSkinId: "common_inn",
    clips: { slow: "self_slow", fast: "self_fast", climax: "self_climax" },
    phaseText: {
      slow: "斜倚咬唇，指尖试探着游走于锁骨与腰际。",
      fast: "眼眸泛雾动作加快，压抑不住漏出轻哼。",
      climax: "足尖绷直腰腹微弓，随后羞赧遮眼喘息。",
    },
    fallbackPose: "self_touch",
  },
  {
    slot: "cunnilingus_rimming",
    tier: "P1",
    label: "舔阴 / 舔肛",
    brothelName: "采莲 / 探幽",
    desc: "仰卧抬膝微拱腰或跪伏被捧臀发颤。",
    buttons: ["cunnilingus", "rimming"],
    originAnchor: "bed_y0",
    stageKind: "bed",
    participants: 2,
    defaultSkinId: "palace_crimson",
    clips: { slow: "lick_slow", fast: "lick_fast", climax: "lick_climax" },
    phaseText: {
      slow: "抬膝微张，温热舌尖轻点打转。",
      fast: "腰肢忍不住向上轻拱，指尖抓紧床褥。",
      climax: "全身猛然绷直发颤，呼吸急促断续。",
    },
    fallbackPose: "lick_low",
  },
  {
    slot: "beads_step",
    tier: "P1",
    label: "拉珠逐节推拔",
    brothelName: "玉珠连环",
    desc: "对接 5 节痛感与开发度机制：扶腰绷直→抽动发抖→滑出软倒。",
    buttons: ["insert_beads", "bead_push", "bead_pull", "insert_plug", "insert_dildo", "remove_insertable"],
    originAnchor: "bed_y0",
    stageKind: "bed",
    participants: 1,
    defaultSkinId: "palace_vermilion",
    clips: { slow: "bead_push", fast: "bead_pull", climax: "bead_release" },
    phaseText: {
      slow: "扶腰屏息推进一节，脚趾微微蜷缩。",
      fast: "逐节抽离摩擦带来阵阵热意与颤抖。",
      climax: "末节滑出空虚余韵，整个人软倒榻上。",
    },
    fallbackPose: "bead_arc",
  },
  {
    slot: "male_tease",
    tier: "P1",
    label: "男体乳首 / 囊袋",
    brothelName: "点绛 / 掌中珠",
    desc: "受缚或仰躺被挑逗乳首与囊袋的挺胸绷腰、压抑喘息。",
    buttons: ["nipple_play", "ball_massage"],
    originAnchor: "bed_y0",
    stageKind: "bed",
    participants: 2,
    defaultSkinId: "wealthy_manor",
    clips: { slow: "tease_slow", fast: "tease_fast", climax: "tease_climax" },
    phaseText: {
      slow: "指腹轻碾胸前敏感处，呼吸微滞。",
      fast: "掌心托揉节奏渐紧，腰背绷成直线。",
      climax: "压抑不住低吼仰首，指节抠紧身下衣料。",
    },
    fallbackPose: "male_arch",
  },
  {
    slot: "punish_faint",
    tier: "P1",
    label: "鞭刑 / 滴蜡 / 昏倒",
    brothelName: "静室训诫",
    desc: "连续受击抽缩、半空悬吊轻晃、体力归零软倒与拍醒。",
    buttons: ["flog", "heavy_flog", "spank", "whip", "wax", "fainted", "force_wake"],
    originAnchor: "floor_y0",
    stageKind: "floor",
    participants: 1,
    defaultSkinId: "common_shop",
    clips: { slow: "flog_flinch", fast: "flog_heavy", climax: "collapse_faint" },
    phaseText: {
      slow: "受击瞬间肩背抽缩，咬紧下唇隐忍。",
      fast: "连续落鞭皮肉震颤，汗珠沿颈滑落。",
      climax: "脱力软倒伏地，待休整或拍醒缓转。",
    },
    fallbackPose: "punish_drop",
  },

  // ── P2 青楼风雅（5）──
  {
    slot: "brothel_qin",
    tier: "P2",
    label: "抚琴 / 抱琵琶",
    brothelName: "隔帘听雨",
    desc: "花阁白蘅、客座沈听澜抚琴拨弦演绎核心。",
    buttons: ["show", "qin", "music", "tea_nap"],
    originAnchor: "floor_y0",
    stageKind: "floor",
    participants: 1,
    defaultSkinId: "palace_jade",
    clips: { slow: "qin_idle", fast: "qin_play", climax: "qin_finale" },
    phaseText: {
      slow: "垂眸轻按徽弦，清音随窗风散开。",
      fast: "指尖翻飞急促扫弦，满室灯影跟着震动。",
      climax: "尾音余韵悠长，隔帘抬眼望向来客。",
    },
    fallbackPose: "sit_qin",
  },
  {
    slot: "brothel_dance",
    tier: "P2",
    label: "执扇 / 水袖曼舞",
    brothelName: "回风袖",
    desc: "教习院云姑与客座舞师专属古风曼舞。",
    buttons: ["dance", "perform"],
    originAnchor: "floor_y0",
    stageKind: "floor",
    participants: 1,
    defaultSkinId: "wealthy_silk",
    clips: { slow: "dance_sleeve", fast: "dance_spin", climax: "dance_bow" },
    phaseText: {
      slow: "水袖轻扬折腰款步，铜铃随拍微响。",
      fast: "旋身飞袖衣袂生风，眸光流转顾盼。",
      climax: "一收定格敛衽盈盈，满堂喝彩静声。",
    },
    fallbackPose: "stand_dance",
  },
  {
    slot: "brothel_tea",
    tier: "P2",
    label: "跪坐斟茶 / 劝酒",
    brothelName: "松火分茶",
    desc: "雅间破冰试探：温杯奉茶、举杯相劝与倚肩耳语。",
    buttons: ["tea", "story", "tip", "window_doze"],
    originAnchor: "floor_y0",
    stageKind: "floor",
    participants: 2,
    defaultSkinId: "wealthy_garden",
    clips: { slow: "tea_pour", fast: "tea_toast", climax: "tea_whisper" },
    phaseText: {
      slow: "执壶高冲低斟，茶香随热雾缓缓升起。",
      fast: "执杯浅笑相邀，眼尾带着试探意味。",
      climax: "微微倾身倚肩耳语，声音压在灯影里。",
    },
    fallbackPose: "sit_tea",
  },
  {
    slot: "brothel_games",
    tier: "P2",
    label: "藏钩猜拳 / 投壶",
    brothelName: "雅席行令",
    desc: "席间行令小游戏：拢钩摊掌、执矢投壶。",
    buttons: ["hookLeft", "hookRight", "potNear", "potFar", "odd", "even"],
    originAnchor: "floor_y0",
    stageKind: "floor",
    participants: 2,
    defaultSkinId: "common_inn",
    clips: { slow: "game_hook", fast: "game_pot_aim", climax: "game_pot_hit" },
    phaseText: {
      slow: "双手背转拢钩戏问，眉梢带着笑意。",
      fast: "凝神执矢瞄准壶口，衣袖自然垂落。",
      climax: "矢入铜壶清脆作响，拍手笑讨一杯。",
    },
    fallbackPose: "stand_game",
  },
  {
    slot: "bath_care",
    tier: "P2",
    label: "浴房梳妆 / 擦身",
    brothelName: "温汤洗尘",
    desc: "梳妆浴房与调教 bath / 趣味歇息温汤泡浴共用。",
    buttons: ["bath", "aftercare", "warm_bath"],
    originAnchor: "floor_y0",
    stageKind: "bath",
    participants: 2,
    defaultSkinId: "wealthy_garden",
    clips: { slow: "bath_soak", fast: "bath_wipe", climax: "bath_lean" },
    phaseText: {
      slow: "倚在热汤浴桶边，雾气把灯影熏得朦胧。",
      fast: "湿帕轻拭肩背红痕，顺手拢起垂发。",
      climax: "水波微晃软靠怀中，疲惫与戒备尽数化开。",
    },
    fallbackPose: "bath_soak",
  },

  // ── EXT 高爽感拓展（5）──
  {
    slot: "wall_press",
    tier: "EXT",
    label: "镜前 / 靠墙壁咚",
    brothelName: "菱花照影",
    desc: "脱离床榻的站立靠墙或镜前后入，反差感极强。",
    buttons: ["wall_press", "mirror", "lean_wall"],
    originAnchor: "wall_y0",
    stageKind: "wall",
    participants: 2,
    defaultSkinId: "palace_crimson",
    clips: { slow: "wall_slow", fast: "wall_fast", climax: "wall_climax" },
    phaseText: {
      slow: "单掌撑墙逼近背后，热气洒在耳后。",
      fast: "按腰贴紧墙镜起伏，呼吸与倒影交错。",
      climax: "指节滑落墙砖微颤，回首眸色迷离。",
    },
    fallbackPose: "wall_stand",
  },
  {
    slot: "shy_undress",
    tier: "EXT",
    label: "羞怯自解衣带",
    brothelName: "罗衫半解",
    desc: "脱衣前 1.5s 过渡：扯开领口、松开腰带或羞怯护胸。",
    buttons: ["shy_undress", "ask", "help", "dress"],
    originAnchor: "floor_y0",
    stageKind: "floor",
    participants: 1,
    defaultSkinId: "wealthy_silk",
    clips: { slow: "undress_collar", fast: "undress_sash", climax: "undress_cover" },
    phaseText: {
      slow: "低眉指尖搭上衣襟，迟疑着慢慢松开。",
      fast: "腰带滑落外衫垂至肘弯，露出一截肩线。",
      climax: "双臂下意识微拢护胸，耳根红透垂眼。",
    },
    fallbackPose: "stand_shy",
  },
  {
    slot: "embrace_kiss",
    tier: "EXT",
    label: "拥吻 / 嗅吻 / 相拥",
    brothelName: "枕畔温存",
    desc: "贯穿 kiss / sniff / aftercare / 枕边话的情感温存核心。",
    buttons: ["kiss", "sniff", "touch", "pillow_talk", "aftercare_hug"],
    originAnchor: "bed_y0",
    stageKind: "bed",
    participants: 2,
    defaultSkinId: "palace_jade",
    clips: { slow: "hug_breathe", fast: "kiss_deep", climax: "aftercare_nestle" },
    phaseText: {
      slow: "臂弯收拢贴近胸口，听彼此平稳呼吸。",
      fast: "埋首颈窝嗅吻唇角，温度在沉默中升高。",
      climax: "温存相拥耳语低喃，心境与信任悄然回暖。",
    },
    fallbackPose: "bed_hug",
  },
  {
    slot: "bound_struggle",
    tier: "EXT",
    label: "受缚扭动 / 牵绳爬行",
    brothelName: "静室束缚",
    desc: "龟甲缚、五花大绑、口球与牵绳状态下的扭动挣扎与爬行。",
    buttons: ["bound_struggle", "bind-rope", "bind-bound", "bind-leash", "bind-suspension", "parade"],
    originAnchor: "floor_y0",
    stageKind: "floor",
    participants: 1,
    defaultSkinId: "common_shop",
    clips: { slow: "bound_pant", fast: "bound_squirm", climax: "leash_crawl" },
    phaseText: {
      slow: "反缚双腕跪定喘息，绳结勒出清晰轮廓。",
      fast: "尝试挣动时肩背扭转，喉间溢出闷哼。",
      climax: "牵绳微紧俯身缓爬，顺从与羞耻交织。",
    },
    fallbackPose: "kneel_bound",
  },
  {
    slot: "sleep_tease_wake",
    tier: "EXT",
    label: "睡梦微动 / 惊醒捂嘴",
    brothelName: "夜半惊梦",
    desc: "打通夜间 9 套床榻：偷摸微动 → 惊醒捂嘴 → 按倒过渡。",
    buttons: ["sleep_tease_wake", "tuck_in", "nightSteal", "nightTouch"],
    originAnchor: "bed_y0",
    stageKind: "bed",
    participants: 2,
    defaultSkinId: "common_cottage",
    clips: { slow: "sleep_stir", fast: "wake_hush", climax: "wake_press" },
    phaseText: {
      slow: "沉睡中被触碰轻颤皱眉，呼吸微微紊乱。",
      fast: "猛地睁眼欲呼，被掌心轻轻捂住唇瓣。",
      climax: "低声安抚按回枕畔，心跳在暗夜里如鼓。",
    },
    fallbackPose: "sleep_stir",
  },
]);

const SLOT_MAP = new Map<ActionSlotKey, ActionSlotDef>(ACTION_SLOTS.map((a) => [a.slot, a]));

export function getActionSlot(slot: ActionSlotKey): ActionSlotDef {
  return SLOT_MAP.get(slot) || ACTION_SLOTS[0];
}

export function resolveActionForButton(buttonId: string): ActionSlotDef | null {
  const id = String(buttonId || "").trim();
  if (!id) return null;
  if (SLOT_MAP.has(id as ActionSlotKey)) return SLOT_MAP.get(id as ActionSlotKey)!;
  return ACTION_SLOTS.find((a) => a.buttons.includes(id)) || null;
}

export function resolveActionModelSpec(
  slot: ActionSlotKey,
  manifest?: ActionModelManifest | null,
): {
  def: ActionSlotDef;
  isCustom: boolean;
  url: string;
  clips: Record<ActionPhase, string>;
  originAnchor: ActionOriginAnchor;
  participants: 1 | 2;
} {
  const def = getActionSlot(slot);
  const entry = manifest?.slots?.[slot];
  const isCustom = Boolean(entry?.ready && entry?.customModel);
  return {
    def,
    isCustom,
    url: isCustom ? String(entry!.customModel) : "",
    clips: {
      slow: entry?.clips?.slow || def.clips.slow,
      fast: entry?.clips?.fast || def.clips.fast,
      climax: entry?.clips?.climax || def.clips.climax,
    },
    originAnchor: entry?.originAnchor || def.originAnchor,
    participants: entry?.participants || def.participants,
  };
}

export function actionProjection(slot:ActionSlotKey,manifest?:ActionModelManifest|null,action=""){
  const spec=resolveActionModelSpec(slot,manifest);
  const variants=manifest?.slots?.[slot]?.variants;
  if(spec.isCustom && variants && Object.hasOwn(variants,action)){
    return {...spec,url:variants[action]};
  }
  return spec;
}

export function groupActionSlotsByTier(): Record<ActionTier, ActionSlotDef[]> {
  return {
    P0: ACTION_SLOTS.filter((a) => a.tier === "P0"),
    P1: ACTION_SLOTS.filter((a) => a.tier === "P1"),
    P2: ACTION_SLOTS.filter((a) => a.tier === "P2"),
    EXT: ACTION_SLOTS.filter((a) => a.tier === "EXT"),
  };
}

export function actionCoverageSummary(manifest?: ActionModelManifest | null) {
  const byTier = groupActionSlotsByTier();
  const readyCount = ACTION_SLOTS.filter((s) => Boolean(manifest?.slots?.[s.slot]?.ready)).length;
  return {
    total: ACTION_SLOTS.length,
    P0: byTier.P0.length,
    P1: byTier.P1.length,
    P2: byTier.P2.length,
    EXT: byTier.EXT.length,
    readyCount,
  };
}
