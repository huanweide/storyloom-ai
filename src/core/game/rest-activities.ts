/**
 * rest-activities.ts —— 「榻畔温存」趣味歇息系统（纯函数、零 IO、确定性）
 *
 * 把枯燥的「歇一时段 体力+40」升级为 6 种有画面、有二次抉择、有真实世界回声的趣味歇息：
 *   1. pillow_talk   相拥枕边话（安抚 / 追问隐秘得情报 / 吻住唇角）
 *   2. warm_bath     温汤泡浴擦身（清红痕 + 清不应期 + 挽发擦背/抹药膏）
 *   3. tea_nap       听曲小酌打盹（艺技经验 + 隔帘偷听密谈彩蛋）
 *   4. tuck_in       榻畔偷偷掖被（轻轻掖被 vs 趁睡轻吻微动）
 *   5. aftercare_hug 并肩夜话疗伤（剧烈调教后降畏惧/绝望 + 回生命）
 *   6. window_doze   窗下偷闲听雨（独处随时可做 + 城中夜闻）
 */
import type { ActionSlotKey } from "./action-model-registry";
import type { RoomSkinPresetId } from "./room-skin-kit";

export type RestActivityId =
  | "pillow_talk"
  | "warm_bath"
  | "tea_nap"
  | "tuck_in"
  | "aftercare_hug"
  | "window_doze";

export interface RestChoiceDef {
  id: string;
  label: string;
  hint: string;
}

export interface RestActivityDef {
  id: RestActivityId;
  label: string;
  glyph: string;
  tagline: string;
  needsPartner: boolean;
  actionSlot: ActionSlotKey;
  skinId: RoomSkinPresetId;
  baseStamina: number;
  baseHealth: number;
  baseMood: number;
  rewardTags: string[];
  choices: RestChoiceDef[];
}

export interface RestExecutionInput {
  activityId: RestActivityId;
  choiceId?: string;
  actorName: string;
  partnerName?: string;
  stamina: number;
  health: number;
  day: number;
  round: number;
  seed?: number;
  partnerRole?: string;
  partnerBackground?: string;
}

export interface RestIntelClue {
  claim: string;
  about: string;
  source: string;
}

export interface RestExecutionResult {
  ok: boolean;
  error?: string;
  activity: RestActivityDef;
  choiceId: string;
  choiceLabel: string;
  partnerName: string;
  staminaDelta: number;
  healthDelta: number;
  moodDelta: number;
  affectionDelta: number;
  trustDelta: number;
  desireDelta: number;
  fearDelta: number;
  despairDelta: number;
  hygieneFull: boolean;
  clearMarks: boolean;
  resetRefractory: boolean;
  skillXp?: { skill: "qin" | "song"; xp: number };
  intelClue?: RestIntelClue;
  narrative: string;
  partnerReply: string;
  actionSlot: ActionSlotKey;
  skinId: RoomSkinPresetId;
  effectBadges: string[];
}

export const REST_ACTIVITIES: ReadonlyArray<RestActivityDef> = Object.freeze([
  {
    id: "pillow_talk",
    label: "相拥枕边话",
    glyph: "语",
    tagline: "并肩枕在红绸褥上，听彼此说些白日里不肯说的真话。",
    needsPartner: true,
    actionSlot: "embrace_kiss",
    skinId: "palace_jade",
    baseStamina: 35,
    baseHealth: 4,
    baseMood: 10,
    rewardTags: ["体力+35", "好感/信任", "可套情报"],
    choices: [
      { id: "comfort", label: "轻声安抚", hint: "好感+4 信任+4 · 多回 5 体力" },
      { id: "probe", label: "追问隐秘", hint: "套出一条可入情报簿的风声线索" },
      { id: "kiss_quiet", label: "吻住唇角", hint: "情动+14 信任+2 · 切换亲密余韵" },
    ],
  },
  {
    id: "warm_bath",
    label: "温汤泡浴擦身",
    glyph: "浴",
    tagline: "雾气氤氲的檀木浴桶里洗去疲惫与脂粉，顺手淡去红痕。",
    needsPartner: false,
    actionSlot: "bath_care",
    skinId: "wealthy_garden",
    baseStamina: 45,
    baseHealth: 8,
    baseMood: 10,
    rewardTags: ["体力+45", "去痕清卫生", "清不应期"],
    choices: [
      { id: "wipe_back", label: "挽发擦背", hint: "卫生回满、洗净红痕、清不应期" },
      { id: "apply_salve", label: "温热敷药", hint: "额外生命+6、畏惧-4" },
    ],
  },
  {
    id: "tea_nap",
    label: "听曲小酌打盹",
    glyph: "曲",
    tagline: "倚着软垫半梦半醒听一曲琵琶，艺技进境还可能听到隔帘秘闻。",
    needsPartner: false,
    actionSlot: "brothel_qin",
    skinId: "palace_vermilion",
    baseStamina: 32,
    baseHealth: 2,
    baseMood: 8,
    rewardTags: ["体力+32", "琴/歌经验+6", "隔帘听闻"],
    choices: [
      { id: "listen_qin", label: "听弦悟曲", hint: "琴艺经验 +6，心境舒朗" },
      { id: "eavesdrop", label: "装睡听壁脚", hint: "必得一条邻座密谈待查线索" },
    ],
  },
  {
    id: "tuck_in",
    label: "榻畔偷偷掖被",
    glyph: "衾",
    tagline: "夜色压低烛影，看着床榻上熟睡的人，手停在被角边。",
    needsPartner: true,
    actionSlot: "sleep_tease_wake",
    skinId: "common_cottage",
    baseStamina: 40,
    baseHealth: 2,
    baseMood: 8,
    rewardTags: ["体力+40", "信任+4 或 情动+14"],
    choices: [
      { id: "gentle", label: "轻轻掖好被角", hint: "信任+4 好感+3 · 睡意更沉" },
      { id: "tease", label: "趁睡轻吻耳垂", hint: "情动+14 · 触发惊醒捂嘴微动" },
    ],
  },
  {
    id: "aftercare_hug",
    label: "并肩夜话疗伤",
    glyph: "抚",
    tagline: "剧烈互动后的温柔收尾：擦汗喂水、平复心跳、抚平畏惧。",
    needsPartner: true,
    actionSlot: "embrace_kiss",
    skinId: "wealthy_silk",
    baseStamina: 38,
    baseHealth: 12,
    baseMood: 12,
    rewardTags: ["生命+12", "畏惧-8", "清不应期"],
    choices: [
      { id: "hold_hand", label: "握紧十指喂水", hint: "生命+12 畏惧-8 绝望-6" },
      { id: "whisper_promise", label: "低声许诺护她", hint: "额外信任+5 好感+4" },
    ],
  },
  {
    id: "window_doze",
    label: "窗下偷闲听雨",
    glyph: "雨",
    tagline: "一个人倚在檐下听雨喝茶，偷个清净还能顺耳听全城夜闻。",
    needsPartner: false,
    actionSlot: "brothel_tea",
    skinId: "common_inn",
    baseStamina: 45,
    baseHealth: 5,
    baseMood: 7,
    rewardTags: ["体力+45", "单人随时可用", "城中夜闻"],
    choices: [
      { id: "just_sleep", label: "伏案补觉", hint: "额外体力+5，彻底松一口气" },
      { id: "watch_street", label: "凭栏看夜市", hint: "收一条城中新鲜夜闻" },
    ],
  },
]);

const CITY_WHISPERS = [
  "更夫说今夜城南多了几个蒙面脚印，酒楼后院的灯灭得比往常早。",
  "隔街茶客低声议论，听说三层花阁的白蘅近来写了一首不外传的新词。",
  "有醉客拍着栏杆吹牛，说衙门书吏昨夜在听雨楼账房外站了半柱香。",
  "巷口夜摊传来笑骂，有人趁守卫打盹摸走了一串门房钥匙，至今没查到人。",
  "街面风声紧，最近「采花大盗」的传言从酒楼一直传到了市集早摊。",
];

function stableIdx(seed: number, mod: number): number {
  const n = Math.abs(Math.floor(seed)) || 0;
  return mod > 0 ? n % mod : 0;
}

export function getRestActivity(id: string): RestActivityDef {
  return REST_ACTIVITIES.find((a) => a.id === id) || REST_ACTIVITIES[0];
}

export function executeRestActivity(input: RestExecutionInput): RestExecutionResult {
  const activity = getRestActivity(input.activityId);
  const partnerName = String(input.partnerName || "").trim();
  if (activity.needsPartner && !partnerName) {
    return {
      ok: false,
      error: `「${activity.label}」需要先选一位共憩伴侣。`,
      activity,
      choiceId: "",
      choiceLabel: "",
      partnerName: "",
      staminaDelta: 0,
      healthDelta: 0,
      moodDelta: 0,
      affectionDelta: 0,
      trustDelta: 0,
      desireDelta: 0,
      fearDelta: 0,
      despairDelta: 0,
      hygieneFull: false,
      clearMarks: false,
      resetRefractory: false,
      narrative: "",
      partnerReply: "",
      actionSlot: activity.actionSlot,
      skinId: activity.skinId,
      effectBadges: [],
    };
  }

  const choice = activity.choices.find((c) => c.id === input.choiceId) || activity.choices[0];
  const seed = (input.seed ?? 0) + input.day * 17 + input.round * 31;

  let staminaDelta = activity.baseStamina;
  let healthDelta = activity.baseHealth;
  let moodDelta = activity.baseMood;
  let affectionDelta = 0;
  let trustDelta = 0;
  let desireDelta = 0;
  let fearDelta = 0;
  let despairDelta = 0;
  let hygieneFull = false;
  let clearMarks = false;
  let resetRefractory = false;
  let skillXp: RestExecutionResult["skillXp"];
  let intelClue: RestIntelClue | undefined;
  let narrative = "";
  let partnerReply = "";

  switch (activity.id) {
    case "pillow_talk":
      if (choice.id === "probe") {
        affectionDelta = 2;
        trustDelta = 1;
        const snippet = input.partnerBackground?.trim().slice(0, 32) || "楼里夜半有人从后门暗巷递过密信";
        intelClue = {
          claim: `${partnerName}枕边松口提及：「${snippet}」`,
          about: partnerName,
          source: "枕边话",
        };
        narrative = `${input.actorName}倚在枕畔与${partnerName}低声闲聊，话锋一转轻轻探问旧事，${partnerName}迟疑片刻还是漏出一句要紧风声。`;
        partnerReply = `「……这话你听过便算，别拿去外头乱说。」`;
      } else if (choice.id === "kiss_quiet") {
        affectionDelta = 3;
        trustDelta = 2;
        desireDelta = 14;
        narrative = `不等${partnerName}把话说完，${input.actorName}侧身俯过去轻轻吻住唇角，呼吸在静夜里交缠发热。`;
        partnerReply = `「唔……歇息还不安分。」话虽这么说，人却往怀里又挪近了半寸。`;
      } else {
        staminaDelta += 5;
        affectionDelta = 4;
        trustDelta = 4;
        narrative = `${input.actorName}替${partnerName}理顺耳边散落的碎发，两人什么都不求，只安安静静相拥听雨到困意渐沉。`;
        partnerReply = `「难得有这么安稳的一刻……明天再烦那些旧账吧。」`;
      }
      break;

    case "warm_bath":
      hygieneFull = true;
      clearMarks = true;
      resetRefractory = true;
      if (choice.id === "apply_salve") {
        healthDelta += 6;
        fearDelta = -4;
        affectionDelta = partnerName ? 3 : 0;
        trustDelta = partnerName ? 3 : 0;
        narrative = partnerName
          ? `热汤洗去一身尘与红痕，${input.actorName}蘸着清凉药膏一寸寸替${partnerName}轻揉肩背。`
          : `热汤洗净疲惫与红痕，${input.actorName}顺手敷上舒筋药膏，浑身筋骨松快下来。`;
        partnerReply = partnerName ? `「凉丝丝的……倒真不怎么疼了。」` : `水汽散去，呼吸绵长平稳。`;
      } else {
        affectionDelta = partnerName ? 2 : 0;
        narrative = partnerName
          ? `${input.actorName}与${partnerName}共倚汤桶边，湿帕轻拭肩背，满室沉香热雾将白日戾气尽数蒸散。`
          : `${input.actorName}独自浸在温热药汤里闭目养神，一身倦意随白雾缓缓褪去。`;
        partnerReply = partnerName ? `「水刚好热着，再靠一会儿吧。」` : `周身清爽，已将先前滞涩一扫而空。`;
      }
      break;

    case "tea_nap":
      if (choice.id === "eavesdrop") {
        const line = CITY_WHISPERS[stableIdx(seed, CITY_WHISPERS.length)];
        intelClue = {
          claim: `隔帘听闻：${line}`,
          about: partnerName || "",
          source: "听雨楼隔帘",
        };
        narrative = `${input.actorName}佯装伏在软榻上打盹，耳朵却竖起来记下隔帘外那几句压低嗓音的密谈。`;
        partnerReply = partnerName ? `${partnerName}见你眯着眼笑，轻声道：「你倒挺会偷懒。」` : `顺耳又捞到一笔城中新鲜消息。`;
      } else {
        skillXp = { skill: "qin", xp: 6 };
        moodDelta += 4;
        narrative = `${input.actorName}端着温酒听完一曲《隔帘听雨》，指尖在案沿跟着暗拍，竟对音律多悟出几分门道。`;
        partnerReply = partnerName ? `「这拍子你记得倒准。」` : `余韵绕梁，心神格外澄明。`;
      }
      break;

    case "tuck_in":
      if (choice.id === "tease") {
        desireDelta = 14;
        affectionDelta = 2;
        narrative = `见${partnerName}呼吸绵长熟睡，${input.actorName}忍不住凑近在耳垂上偷吻一下；${partnerName}轻颤着睁开半只眼，被轻轻捂住唇角按回枕畔。`;
        partnerReply = `「……你这人，趁人睡着就使坏。」`;
      } else {
        trustDelta = 4;
        affectionDelta = 3;
        narrative = `${input.actorName}没有惊动${partnerName}，只放轻呼吸替她掖严漏风的被角，随后合衣在旁安然小憩。`;
        partnerReply = `${partnerName}在睡梦里无意识朝你的方向靠了靠，眉头舒展开来。`;
      }
      break;

    case "aftercare_hug":
      resetRefractory = true;
      fearDelta = -8;
      despairDelta = -6;
      if (choice.id === "whisper_promise") {
        trustDelta = 5;
        affectionDelta = 4;
        narrative = `${input.actorName}把微凉的${partnerName}紧紧揽进怀里，贴着额头低声许诺不会让旁人轻贱半分。`;
        partnerReply = `「记住你今晚说的话……别骗我。」`;
      } else {
        affectionDelta = 3;
        trustDelta = 3;
        narrative = `${input.actorName}端来温水小口喂下，用干帕一点点擦去${partnerName}额角细汗，静静守到喘息平复。`;
        partnerReply = `「好多了……再抱紧一点。」`;
      }
      break;

    case "window_doze":
      if (choice.id === "watch_street") {
        const line = CITY_WHISPERS[stableIdx(seed + 3, CITY_WHISPERS.length)];
        intelClue = {
          claim: `窗下夜闻：${line}`,
          about: "",
          source: "窗下听雨",
        };
        narrative = `${input.actorName}支颐凭栏望向长街红灯，雨水顺檐滴落，顺耳听全了楼下往来的议论。`;
        partnerReply = `长街灯火摇晃，这一晚的风声都落进了耳朵里。`;
      } else {
        staminaDelta += 5;
        narrative = `${input.actorName}锁紧房门伏案偷了个闲，伴着淅淅沥沥的夜雨安稳补了一觉。`;
        partnerReply = `醒来神清气爽，仿佛刚才什么烦心事都没发生。`;
      }
      break;
  }

  const effectBadges: string[] = [`体力+${staminaDelta}`];
  if (healthDelta > 0) effectBadges.push(`生命+${healthDelta}`);
  if (moodDelta > 0) effectBadges.push(`心境+${moodDelta}`);
  if (affectionDelta > 0) effectBadges.push(`好感+${affectionDelta}`);
  if (trustDelta > 0) effectBadges.push(`信任+${trustDelta}`);
  if (desireDelta > 0) effectBadges.push(`情动+${desireDelta}`);
  if (fearDelta < 0) effectBadges.push(`畏惧${fearDelta}`);
  if (despairDelta < 0) effectBadges.push(`绝望${despairDelta}`);
  if (hygieneFull) effectBadges.push("卫生回满");
  if (clearMarks) effectBadges.push("红痕已洗净");
  if (resetRefractory) effectBadges.push("清不应期");
  if (skillXp) effectBadges.push(`琴艺+${skillXp.xp}`);
  if (intelClue) effectBadges.push("新风声入情报簿");

  return {
    ok: true,
    activity,
    choiceId: choice.id,
    choiceLabel: choice.label,
    partnerName,
    staminaDelta,
    healthDelta,
    moodDelta,
    affectionDelta,
    trustDelta,
    desireDelta,
    fearDelta,
    despairDelta,
    hygieneFull,
    clearMarks,
    resetRefractory,
    ...(skillXp ? { skillXp } : {}),
    ...(intelClue ? { intelClue } : {}),
    narrative,
    partnerReply,
    actionSlot: activity.actionSlot,
    skinId: activity.skinId,
    effectBadges,
  };
}
