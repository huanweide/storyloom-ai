/**
 * world-auto-events.ts —— 世界月度离线自演 · 守关活角色卡 · 真实目击传播招祸（包 3）
 *
 * 严格遵循：
 *   1. 每过 1 个游戏月（30 日）离线快演 1–2 件奇遇 / 异宝 / 秘境 / 金矿；全图活跃上限 4–5 件（硬顶 5）。
 *   2. 有简有繁：含无 Boss 的顺手机密情报（强者不知，只有打听到可先手去），也有多路强者僵持的秘境争宝（去晚只剩余波）。
 *   3. 背景板复用既有高质量古风/奇幻场景图，默认零生图；仅开启 AI 自动生图且地图响应「前往该区块」且无自定义图时触发提前生图。
 *   4. 守关活角色卡强制复用包 1 分层外貌模型（appearance-profile.ts）与防撞脸唯一锁（portrait-uniqueness.ts），
 *      支持说服放行、劝离、收编入伙、开战四种真实解法。
 *   5. 严禁凭空知情：宝物被拿走后，只有现场真实目击者并经信息传播链扩散，知情势力才会上门求购/威胁/派蒙面客截杀，
 *      并导出标准 Pack4AmbushHook 结构供包 4 群战消费。
 */

import { linkEvent, influencePrompt, type CastContext, type Inspiration } from "./cast-trend";
import { normalizeClock, type WorldClock } from "./world-clock";
import { gameMonthOfClock } from "./seclusion-cultivation";
import {
  ensureStructuredAppearanceFields,
  type AppearanceProfile,
  type AttireProfile,
} from "./appearance-profile";
import { resolveUniquePortrait } from "./portrait-uniqueness";
import {
  checkSettingConsistency,
  materializeCharacterPower,
  materializeFieldItem,
  validateArtSubstance,
  validateItemSubstance,
  validateRumorSubstance,
  type WorldTone,
  type WorldToneInfo,
} from "./world-substance";
import type { WorldEvent } from "./world-events";
import { DRAMA_ARCHETYPES, planWorldEventDrama } from "./drama-director";

export const MAX_ACTIVE_WORLD_EVENTS = 5;
export const MONTHLY_SPAWN_MIN = 1;
export const MONTHLY_SPAWN_MAX = 2;

export type WorldEventKind = "simple_secret" | "contested_realm" | "ore_vein" | "relic_treasure";
export type WorldEventStatus = "active" | "claimed" | "aftermath";
export type GuardianState = "guarding" | "persuaded" | "left" | "recruited" | "defeated";
export type GuardianApproach = "fight" | "persuade" | "dismiss" | "recruit";
export type TreasureBuyerKind = "normal_shop" | "wealthy_collector" | "auction_house" | "sect_elder";

/** 复用既有高质量古风/奇幻场景背景板映射（不默认生图） */
export const WORLD_EVENT_BACKDROP_MAP: Readonly<Record<WorldEventKind, string>> = {
  simple_secret: "/quest-scenes/forest.webp",
  contested_realm: "/quest-scenes/sanctum.webp",
  ore_vein: "/quest-scenes/stronghold.webp",
  relic_treasure: "/quest-scenes/ruins.webp",
};

const EXTRA_BACKDROPS: readonly string[] = [
  "/quest-scenes/sky-isle.webp",
  "/quest-scenes/wilds.webp",
  "/dungeon-scenes/river.webp",
  "/dungeon-scenes/sect.webp",
];

export function resolveWorldEventBackdrop(kind: WorldEventKind, tag = ""): string {
  if (/云|天|浮空|仙屿/.test(tag)) return "/quest-scenes/sky-isle.webp";
  if (/荒|漠|戈壁|岭/.test(tag)) return "/quest-scenes/wilds.webp";
  if (/渡|河|潭|溪|钓|桃花/.test(tag)) return "/dungeon-scenes/river.webp";
  if (/宗|殿|阁|峰/.test(tag)) return "/dungeon-scenes/sect.webp";
  return WORLD_EVENT_BACKDROP_MAP[kind] || EXTRA_BACKDROPS[0];
}

/** 按需提前生图判据：仅在开启自动生图、玩家前往该区块、且尚无自定义图时返回 true */
export function shouldPrefetchPlaceImage(input: {
  autoPlaceImage: boolean;
  enteringBlock: boolean;
  hasCustomImage: boolean;
}): boolean {
  return Boolean(input.autoPlaceImage && input.enteringBlock && !input.hasCustomImage);
}

/** 守关活角色卡（完整活人，非死板 Boss；强制接入包 1 外貌模型 + 唯一立绘锁） */
export interface GuardianCharacterCard {
  id: string;
  name: string;
  gender: "男" | "女";
  age: number;
  role: string;
  faction: string;
  realm: string;
  portrait: string;
  appearance: string;
  appearanceProfile: AppearanceProfile;
  attireProfile: AttireProfile;
  background: string;
  disposition: "stern" | "greedy" | "curious" | "honorable";
  arts: Array<{ name: string; mastery: "初学" | "小成" | "大成" | "化境" }>;
  items: string[];
  negotiationHint: string;
  state: GuardianState;
}

export interface WorldEventTreasure {
  id: string;
  name: string;
  kind: "relic" | "manual" | "ore" | "curio";
  value: number;
  valueTier: "ordinary" | "rich_only";
  desc: string;
  holder?: string;
}

export interface WitnessPropagationEntry {
  witness: string;
  faction?: string;
  seenDay: number;
  dueDay: number;
  delivered: boolean;
}

export interface WorldEventAftermath {
  winnerFaction: string;
  settledMonth: number;
  summary: string;
}

export interface WorldAutoEvent {
  inspiration?: Inspiration;
  id: string;
  kind: WorldEventKind;
  title: string;
  place: string;
  region: string;
  backdrop: string;
  rumorLine: string;
  detailLine: string;
  createdMonth: number;
  createdDay: number;
  resolveAfterMonth: number;
  status: WorldEventStatus;
  /** 是否已被玩家经由打听 / 情报楼 / 传闻获知 */
  knownByPlayer: boolean;
  /** 参与僵持的多路势力 */
  factions: string[];
  /** 僵持态势 */
  standoffNote?: string;
  /** 守关活角色卡（simple_secret 无守关） */
  guardian?: GuardianCharacterCard;
  treasure: WorldEventTreasure;
  /** 真实目击者列表（空数组 = 无人目击，绝不泄密招祸） */
  witnesses: string[];
  /** 信息传播队列 */
  interception?:{threadId:string;session:string;round:number;target:string;from:string;to:string;accepted:boolean};
  propagationQueue: WitnessPropagationEntry[];
  /** 已通过真实传播链知情的势力（唯一招祸来源） */
  alertedFactions: string[];
  /** 去晚结算后的余波 */
  aftermath?: WorldEventAftermath;
}

export interface WorldAutoState {
  lastSimulatedMonth: number | null;
  serial: number;
  events: WorldAutoEvent[];
}

export function normalizeWorldAutoState(raw: unknown): WorldAutoState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { lastSimulatedMonth: null, serial: 0, events: [] };
  }
  const o = raw as Record<string, unknown>;
  const lastSimulatedMonth =
    typeof o.lastSimulatedMonth === "number" && Number.isFinite(o.lastSimulatedMonth) && o.lastSimulatedMonth >= 0
      ? Math.trunc(o.lastSimulatedMonth)
      : null;
  const serial = Math.max(0, Math.trunc(Number(o.serial) || 0));
  const events = Array.isArray(o.events)
    ? (o.events.filter((e) => e && typeof e === "object" && typeof (e as WorldAutoEvent).id === "string") as WorldAutoEvent[]).slice(-24)
    : [];
  return { lastSimulatedMonth, serial, events };
}

/** 构造强制走包 1 外貌模型与防撞脸唯一锁的守关活角色卡 */
export function buildGuardianCharacterCard(
  input: {
    id?: string;
    name: string;
    gender: "男" | "女";
    age: number;
    role: string;
    faction: string;
    realm?: string;
    requestedPortrait?: string;
    appearanceText: string;
    attireText: string;
    background: string;
    disposition?: GuardianCharacterCard["disposition"];
    artName: string;
    itemName: string;
    negotiationHint?: string;
  },
  usedPortraits: Map<string, string>,
): GuardianCharacterCard {
  const locked = resolveUniquePortrait(
    input.name,
    {
      name: input.name,
      gender: input.gender,
      age: input.age,
      portrait: input.requestedPortrait || "",
      category: "ancient",
    },
    usedPortraits,
  );
  const structured = ensureStructuredAppearanceFields({
    name: input.name,
    gender: input.gender,
    age: input.age,
    role: input.role,
    appearance: input.appearanceText,
    attire: input.attireText,
    background: input.background,
  });
  return {
    id: input.id || `guardian-${input.name}`,
    name: input.name,
    gender: input.gender,
    age: input.age,
    role: input.role,
    faction: input.faction,
    realm: input.realm || "金丹",
    portrait: locked.portrait,
    appearance: String(structured.appearance || input.appearanceText),
    appearanceProfile: structured.appearanceProfile as AppearanceProfile,
    attireProfile: structured.attireProfile as AttireProfile,
    background: input.background,
    disposition: input.disposition || "stern",
    arts: [{ name: input.artName, mastery: "大成" }],
    items: [input.itemName],
    negotiationHint: input.negotiationHint || "以理相商或承诺分润",
    state: "guarding",
  };
}

const SIMPLE_TEMPLATES = [
  {
    title: "青苔石匣秘闻",
    place: "桃花源溪湾",
    rumor: "溪湾老渔翁提过一处退水才现的石匣。",
    detail: "无人知晓的水湾暗龛，里头静静躺着一卷未拆封的古谱。",
    treasureName: "寒溪渔樵谱",
    treasureKind: "manual" as const,
    value: 90,
  },
  {
    title: "荒窑旧匣",
    place: "西岭废弃砖窑",
    rumor: "烧窑人搬走前在灰塘边藏了什么。",
    detail: "无主废窑里留着一只铜扣小匣，强手们不屑一顾。",
    treasureName: "赤铜鉴心镜",
    treasureKind: "curio" as const,
    value: 140,
  },
] as const;

const CONTESTED_TEMPLATES = [
  {
    title: "古冢开禁争宝",
    place: "断碑古冢",
    rumor: "数路强人堵在古冢石阶前，谁也不肯先退。",
    detail: "封存百年的古冢裂开缝隙，各方围绕石门与守墓人僵持不下。",
    treasureName: "太阴玄玉印",
    treasureKind: "relic" as const,
    value: 480,
    guardian: {
      name: "顾沉舟",
      gender: "男" as const,
      age: 38,
      role: "守墓客卿",
      appearanceText: "眉骨带旧疤，长发半束，目色沉静",
      attireText: "玄色旧麻袍，腰悬青铜牌",
      background: "曾为宗门执事，因旧诺独守古冢十余载。",
      artName: "断碑刀法",
      itemName: "青铜古钥",
      disposition: "honorable" as const,
      negotiationHint: "愿替他带话或立下不毁冢碑之诺",
      requestedPortrait: "/portraits/ancient/spare-cold-swordsman.webp",
    },
  },
  {
    title: "云崖秘境对峙",
    place: "落霞云崖",
    rumor: "几拨宗门长老在云崖口争论不休。",
    detail: "石门将启未启，先到的强手互相牵制，只等破局之人。",
    treasureName: "赤霞焚天残卷",
    treasureKind: "manual" as const,
    value: 520,
    guardian: {
      name: "沈疏影",
      gender: "女" as const,
      age: 29,
      role: "云崖巡守",
      appearanceText: "瓜子脸，长眉入鬓，神色清冷",
      attireText: "月白窄袖劲装，佩素银短笛",
      background: "散修出身，守着崖口只为替故人寻一味药引。",
      artName: "疏影步",
      itemName: "素银短笛",
      disposition: "curious" as const,
      negotiationHint: "赠药引或邀其同往外世",
      requestedPortrait: "/portraits/ancient/spare-white-swordswoman.webp",
    },
  },
] as const;

const ORE_TEMPLATES = [
  {
    title: "暗河赤金脉",
    place: "黑水暗河口",
    rumor: "采石匠在黑水河床敲出了赤金星子。",
    detail: "新露的赤金灵脉，引来矿主与散修各自盯梢。",
    treasureName: "赤金母矿",
    treasureKind: "ore" as const,
    value: 360,
    guardian: {
      name: "霍铁山",
      gender: "男" as const,
      age: 46,
      role: "守脉老匠",
      appearanceText: "面庞黝黑，指节粗大，须发微霜",
      attireText: "褐布短褐，肩搭粗铁链",
      background: "一辈子守着老矿坑，认死理也讲江湖义气。",
      artName: "开山锤法",
      itemName: "玄铁矿镐",
      disposition: "stern" as const,
      negotiationHint: "留一半矿脉给山民或雇他随行",
      requestedPortrait: "/portraits/ancient/spare-blacksmith.webp",
    },
  },
] as const;

const RELIC_TEMPLATES = [
  {
    title: "沉水玉简现世",
    place: "芦湾寒潭",
    rumor: "潭底夜里泛起青光，似有旧物浮出。",
    detail: "一枚裹在淤泥里的异宝，寻常当铺根本收不起。",
    treasureName: "沧浪青玉简",
    treasureKind: "relic" as const,
    value: 600,
    guardian: {
      name: "叶归澜",
      gender: "女" as const,
      age: 33,
      role: "寒潭隐修",
      appearanceText: "眼尾微挑，青丝以竹簪挽起，气质疏淡",
      attireText: "青灰蓑衣，腕系铜铃",
      background: "独居寒潭多年，不喜纷争，只拦鲁莽闯入者。",
      artName: "听澜掌",
      itemName: "渡水铜铃",
      disposition: "curious" as const,
      negotiationHint: "说清来历，以见闻换她放行",
      requestedPortrait: "/portraits/ancient/spare-red-heroine.webp",
    },
  },
] as const;

/** 按世界基调分档的离线奇遇模板（未传 tone 时沿用默认修仙池，兼容旧测例） */
const TONE_EVENT_POOLS: Partial<Record<WorldTone, ReadonlyArray<{
  kind: WorldEventKind;
  title: string;
  place: string;
  rumor: string;
  detail: string;
  treasureName: string;
  treasureKind: WorldEventTreasure["kind"];
  value: number;
  guardian?: {
    name: string; gender: "男" | "女"; age: number; role: string; realm: string;
    appearanceText: string; attireText: string; background: string;
    artName: string; itemName: string; disposition: GuardianCharacterCard["disposition"];
    negotiationHint: string; requestedPortrait: string;
  };
}>>> = {
  wuxia: [
    {
      kind: "simple_secret",
      title: "断桥暗格剑谱",
      place: "枯柳断桥",
      rumor: "老船夫夜里看见有人在断桥石缝藏了油布包裹的剑谱。",
      detail: "石缝里压着一卷前辈剑客留下的手抄剑谱，江湖豪强尚未察觉。",
      treasureName: "断柳十三剑谱",
      treasureKind: "manual",
      value: 220,
    },
    {
      kind: "contested_realm",
      title: "废庄秘库争锋",
      place: "落雁废庄",
      rumor: "几路镖局与山寨好手堵在废庄地窖外僵持不下。",
      detail: "前朝镖头遗留的兵器暗库露了风声，守门老人只认信物与道义。",
      treasureName: "惊鸿玄铁刀",
      treasureKind: "relic",
      value: 420,
      guardian: {
        name: "陆千帆", gender: "男", age: 44, role: "守库老镖头", realm: "宗师",
        appearanceText: "鬓角微霜，右臂缠旧绷带，眼神锐利",
        attireText: "深灰棉袍，腰挎黑鞘短刀",
        background: "曾走遍七省镖路，为守老东家遗托独居废庄多年。",
        artName: "回风断水刀", itemName: "精钢腰刀", disposition: "honorable",
        negotiationHint: "查明当年劫镖旧案或立誓不滥杀无辜",
        requestedPortrait: "/portraits/ancient/spare-cold-swordsman.webp",
      },
    },
  ],
  historical: [
    {
      kind: "simple_secret",
      title: "旧驿夹墙密册",
      place: "北郭旧驿",
      rumor: "驿卒修墙时撬出半本记着军粮去向的旧账册。",
      detail: "封存多年的夹墙暗格，藏着足以撬动地方官场的一份证词与信物。",
      treasureName: "前任督粮密册",
      treasureKind: "curio",
      value: 260,
    },
    {
      kind: "contested_realm",
      title: "古窑暗仓对峙",
      place: "官窑旧址",
      rumor: "两股势力为争夺一批遗失印信与银票堵在旧窑门口。",
      detail: "窑口藏着前朝督造留下的铁匣，老匠人死守门栓不肯退让。",
      treasureName: "监造玄铜虎符",
      treasureKind: "relic",
      value: 460,
      guardian: {
        name: "韩守义", gender: "男", age: 49, role: "旧窑看守", realm: "名宿",
        appearanceText: "眉目刚毅，掌心满是老茧，神情克制",
        attireText: "靛蓝短打，腰系铜锁",
        background: "原是边军老卒，奉旧主之命看守这批见不得光的凭据。",
        artName: "边军横刀术", itemName: "玄铁短刀", disposition: "stern",
        negotiationHint: "亮明公道立场或助他安置旧部遗孤",
        requestedPortrait: "/portraits/ancient/spare-blacksmith.webp",
      },
    },
  ],
  fantasy: [
    {
      kind: "simple_secret",
      title: "沉星塔残卷",
      place: "苔石星塔",
      rumor: "林地守望者发现塔底暗室的封印裂开了一道缝隙。",
      detail: "无主星塔里留着一卷被遗忘的奥术手稿，高塔议会尚不知情。",
      treasureName: "星辉塑能残卷",
      treasureKind: "manual",
      value: 280,
    },
    {
      kind: "contested_realm",
      title: "翡翠秘库僵持",
      place: "翡翠石门",
      rumor: "佣兵团与圣殿骑士在石门前各自戒备，谁也不敢先破印。",
      detail: "古老的守护法师拦在门前，只等懂得权衡的旅人破局。",
      treasureName: "晨曦秘银圣印",
      treasureKind: "relic",
      value: 500,
      guardian: {
        name: "林岚", gender: "女", age: 31, role: "石门守望者", realm: "高阶",
        appearanceText: "神色冷静，发间别银叶纹饰，目光清透",
        attireText: "墨绿旅袍，手持白蜡木法杖",
        background: "受托看护林地秘库，厌恶贪婪的掠夺者。",
        artName: "风语护盾术", itemName: "秘银星徽", disposition: "curious",
        negotiationHint: "共享外部情报或立誓不毁坏封印",
        requestedPortrait: "/portraits/ancient/spare-white-swordswoman.webp",
      },
    },
  ],
  modern: [
    {
      kind: "simple_secret",
      title: "旧档室失踪卷宗",
      place: "江城旧仓",
      rumor: "夜班保安在废弃仓库的铁柜里发现一份被藏起的加密账本。",
      detail: "无人留意的旧仓暗间，藏着足以扳倒幕后黑手的关键证据。",
      treasureName: "加密资金U盘",
      treasureKind: "curio",
      value: 240,
    },
    {
      kind: "contested_realm",
      title: "码头交接僵局",
      place: "七号货运码头",
      rumor: "两拨人马为一批遗失的关键样品堵在仓库铁门外对峙。",
      detail: "退伍安保老陈守着货箱，双方都忌惮闹大引来警方。",
      treasureName: "核心样本手提箱",
      treasureKind: "relic",
      value: 450,
      guardian: {
        name: "陈卫国", gender: "男", age: 45, role: "仓库安保", realm: "老练",
        appearanceText: "寸头硬朗，左眉有疤，神情警惕",
        attireText: "深色夹克，腰挂对讲机",
        background: "前特种安保，收了委托死守铁门不让闲杂人等靠近。",
        artName: "近身擒拿术", itemName: "防割战术手套", disposition: "stern",
        negotiationHint: "出示可信凭据或承诺护送货主平安",
        requestedPortrait: "/portraits/ancient/spare-blacksmith.webp",
      },
    },
  ],
};

function pickFactions(factions: readonly string[], rng: () => number, count: number): string[] {
  const pool = factions.filter(Boolean);
  if (!pool.length) return ["散修盟", "青岚宗"].slice(0, count);
  const out: string[] = [];
  const copy = [...pool];
  while (out.length < count && copy.length) {
    const idx = Math.floor(Math.max(0, Math.min(0.9999, rng())) * copy.length);
    out.push(copy.splice(idx, 1)[0]);
  }
  return out;
}

/**
 * 月度离线自演：
 *   - 每跨过 1 个游戏月（30 日）离线快演 1–2 件奇遇；
 *   - 全图活跃上限 5 件；
 *   - 过期且玩家未前往的僵持秘境自动结算为余波（写明谁带走了宝物）。
 */
export function advanceWorldAutoEvents(
  rawState: WorldAutoState | undefined,
  input: {
    clock: unknown;
    cast?: CastContext;
    existingPortraits?: Map<string, string>;
    factions?: readonly string[];
    region?: string;
    forceKinds?: WorldEventKind[];
    tone?: WorldTone;
    rng?: () => number;
  },
): { state: WorldAutoState; spawned: WorldAutoEvent[]; settled: WorldAutoEvent[] } {
  const st = normalizeWorldAutoState(rawState);
  const clock: WorldClock = normalizeClock(input.clock);
  const month = gameMonthOfClock(clock);
  const rng = input.rng ?? Math.random;
  const usedPortraits = input.existingPortraits ? new Map(input.existingPortraits) : new Map<string, string>();
  const factionsPool = input.factions?.length ? input.factions : ["青岚宗", "黑风楼", "万宝阁"];
  const region = input.region || "落石镇";

  const spawned: WorldAutoEvent[] = [];
  const settled: WorldAutoEvent[] = [];
  let serial = st.serial;
  let events = st.events.map((e) => ({ ...e }));

  // 若已有守关者，先把她们的立绘注册进防撞锁
  for (const ev of events) {
    if (ev.guardian?.portrait) {
      usedPortraits.set(ev.guardian.portrait, ev.guardian.name);
    }
  }

  // 1) 结算去晚过期的活跃事件 -> 余波
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.status === "active" && month >= ev.resolveAfterMonth) {
      const winner = ev.factions[0] || ev.guardian?.faction || "神秘散修";
      const updated: WorldAutoEvent = {
        ...ev,
        status: "aftermath",
        aftermath: {
          winnerFaction: winner,
          settledMonth: month,
          summary: `${ev.place}风波已息，${ev.treasure.name}被${winner}先一步带走，原地只余残迹。`,
        },
        treasure: { ...ev.treasure, holder: winner },
      };
      events[i] = updated;
      settled.push(updated);
    }
  }

  // 2) 仅在跨进新游戏月时生成 1–2 件奇遇
  if (st.lastSimulatedMonth !== null && month <= st.lastSimulatedMonth) {
    return { state: { lastSimulatedMonth: st.lastSimulatedMonth, serial, events }, spawned, settled };
  }

  const activeCount = events.filter((e) => e.status === "active").length;
  const room = Math.max(0, MAX_ACTIVE_WORLD_EVENTS - activeCount);
  if (room <= 0) {
    return { state: { lastSimulatedMonth: month, serial, events }, spawned, settled };
  }

  const wantCount = input.forceKinds?.length
    ? Math.min(room, input.forceKinds.length)
    : Math.min(room, MONTHLY_SPAWN_MIN + (rng() >= 0.45 ? 1 : 0));

  const kindPool: WorldEventKind[] = ["simple_secret", "contested_realm", "ore_vein", "relic_treasure"];
  const tonePool = input.tone && input.tone !== "xianxia" ? TONE_EVENT_POOLS[input.tone] : undefined;

  for (let n = 0; n < wantCount; n++) {
    serial++;
    const id = `wae-${month}-${serial}`;

    if (tonePool?.length && !input.forceKinds?.length) {
      const tpl = tonePool[serial % tonePool.length];
      const involved = tpl.guardian ? pickFactions(factionsPool, rng, tpl.kind === "contested_realm" ? 2 : 1) : [];
      const guardian = tpl.guardian
        ? buildGuardianCharacterCard({ id: `guard-${id}`, ...tpl.guardian, faction: involved[0] || "江湖客" }, usedPortraits)
        : undefined;
      const ev: WorldAutoEvent = {
        id,
        kind: tpl.kind,
        title: tpl.title,
        place: tpl.place,
        region,
        backdrop: resolveWorldEventBackdrop(tpl.kind, tpl.place),
        rumorLine: tpl.rumor,
        detailLine: tpl.detail,
        createdMonth: month,
        createdDay: clock.day,
        resolveAfterMonth: month + (tpl.guardian ? 3 : 4),
        status: "active",
        knownByPlayer: false,
        factions: involved,
        standoffNote: tpl.kind === "contested_realm" && involved.length ? `${involved.join("与")}互不相让，皆忌惮守门人` : undefined,
        ...(guardian ? { guardian } : {}),
        treasure: {
          id: `tr-${id}`,
          name: tpl.treasureName,
          kind: tpl.treasureKind,
          value: tpl.value,
          valueTier: tpl.value >= 300 ? "rich_only" : "ordinary",
          desc: tpl.detail,
        },
        witnesses: [],
        propagationQueue: [],
        alertedFactions: [],
      };
      events.push(ev);
      spawned.push(ev);
      continue;
    }

    const kind =
      input.forceKinds?.[n] ||
      kindPool[Math.floor(Math.max(0, Math.min(0.9999, rng())) * kindPool.length)];

    if (kind === "simple_secret") {
      const tpl = SIMPLE_TEMPLATES[serial % SIMPLE_TEMPLATES.length];
      const ev: WorldAutoEvent = {
        id,
        kind,
        title: tpl.title,
        place: tpl.place,
        region,
        backdrop: resolveWorldEventBackdrop(kind, tpl.place),
        rumorLine: tpl.rumor,
        detailLine: tpl.detail,
        createdMonth: month,
        createdDay: clock.day,
        resolveAfterMonth: month + 4,
        status: "active",
        knownByPlayer: false,
        factions: [],
        treasure: {
          id: `tr-${id}`,
          name: tpl.treasureName,
          kind: tpl.treasureKind,
          value: tpl.value,
          valueTier: tpl.value >= 300 ? "rich_only" : "ordinary",
          desc: tpl.detail,
        },
        witnesses: [],
        propagationQueue: [],
        alertedFactions: [],
      };
      events.push(ev);
      spawned.push(ev);
      continue;
    }

    const tpl =
      kind === "contested_realm"
        ? CONTESTED_TEMPLATES[serial % CONTESTED_TEMPLATES.length]
        : kind === "ore_vein"
          ? ORE_TEMPLATES[serial % ORE_TEMPLATES.length]
          : RELIC_TEMPLATES[serial % RELIC_TEMPLATES.length];

    const involved = pickFactions(factionsPool, rng, kind === "contested_realm" ? 2 : 1);
    const guardian = buildGuardianCharacterCard(
      {
        id: `guard-${id}`,
        ...tpl.guardian,
        faction: involved[0] || "散修",
      },
      usedPortraits,
    );
    const ev: WorldAutoEvent = {
      id,
      kind,
      title: tpl.title,
      place: tpl.place,
      region,
      backdrop: resolveWorldEventBackdrop(kind, tpl.place),
      rumorLine: tpl.rumor,
      detailLine: tpl.detail,
      createdMonth: month,
      createdDay: clock.day,
      resolveAfterMonth: month + 3,
      status: "active",
      knownByPlayer: false,
      factions: involved,
      standoffNote: kind === "contested_realm" ? `${involved.join("与")}互不相让，皆忌惮守门人` : undefined,
      guardian,
      treasure: {
        id: `tr-${id}`,
        name: tpl.treasureName,
        kind: tpl.treasureKind,
        value: tpl.value,
        valueTier: tpl.value >= 300 ? "rich_only" : "ordinary",
        desc: tpl.detail,
      },
      witnesses: [],
      propagationQueue: [],
      alertedFactions: [],
    };
    events.push(ev);
    spawned.push(ev);
  }

  const history=events.slice(0,events.length-spawned.length);
  for(const event of spawned) {
    linkEvent(event,input.cast,history);
    history.push(event);
  }
  return {
    state: {
      lastSimulatedMonth: month,
      serial,
      events: events.slice(-24),
    },
    spawned,
    settled,
  };
}

/** 守关活角色卡的非战斗解与开战解 */
export function resolveGuardianApproach(
  ev: WorldAutoEvent,
  approach: GuardianApproach,
  ctx: {
    playerName: string;
    hasLeverage?: boolean;
    reputation?: number;
    offer?: string;
  },
): {
  ok: boolean;
  outcome: "passed" | "combat" | "refused";
  event: WorldAutoEvent;
  recruitedName?: string;
  line: string;
} {
  if (!ev.guardian) {
    return { ok: false, outcome: "passed", event: ev, line: "此处并无守关人。" };
  }
  const g = ev.guardian;
  if (approach === "fight") {
    return {
      ok: true,
      outcome: "combat",
      event: ev,
      line: `${g.name}横兵拦路，准备迎战。`,
    };
  }
  const canPass = Boolean(ctx.hasLeverage) || (ctx.reputation ?? 0) >= 30 || Boolean(ctx.offer);
  if (!canPass) {
    return {
      ok: false,
      outcome: "refused",
      event: ev,
      line: `${g.name}神色未动，不肯轻易放行。`,
    };
  }
  if (approach === "persuade") {
    const next: WorldAutoEvent = { ...ev, guardian: { ...g, state: "persuaded" } };
    return { ok: true, outcome: "passed", event: next, line: `${g.name}听罢颔首，侧身让开去路。` };
  }
  if (approach === "dismiss") {
    const next: WorldAutoEvent = { ...ev, guardian: { ...g, state: "left" } };
    return { ok: true, outcome: "passed", event: next, line: `${g.name}收起随身物，转身隐入山雾。` };
  }
  // recruit
  const next: WorldAutoEvent = { ...ev, guardian: { ...g, state: "recruited" } };
  return {
    ok: true,
    outcome: "passed",
    event: next,
    recruitedName: g.name,
    line: `${g.name}应允同行，自此可随你闯荡外世。`,
  };
}

/** 宝物出售校验：普通小铺收不起异宝，识货富豪/拍卖行/宗门长老才收得起 */
export function evaluateTreasureSale(
  treasure: WorldEventTreasure,
  buyer: TreasureBuyerKind,
): { accepted: boolean; offer: number; reason: string } {
  if (treasure.valueTier === "rich_only" && buyer === "normal_shop") {
    return {
      accepted: false,
      offer: 0,
      reason: "掌柜连连摆手，这等异宝小铺实在收不起。",
    };
  }
  const mult =
    buyer === "auction_house" ? 1.15 : buyer === "wealthy_collector" ? 1.0 : buyer === "sect_elder" ? 0.95 : 0.7;
  return {
    accepted: true,
    offer: Math.max(1, Math.round(treasure.value * mult)),
    reason: buyer === "normal_shop" ? "掌柜验过后开出实价。" : "识货之人细观良久，愿重金收下。",
  };
}

/** 拿宝时登记真实目击者：无目击者则绝不进入传播队列，严禁凭空知情 */
export function recordTreasureClaim(
  ev: WorldAutoEvent,
  input: {
    holder: string;
    witnesses: readonly string[];
    clock: unknown;
    delayDays?: number;
  },
): WorldAutoEvent {
  const clock = normalizeClock(input.clock);
  const uniqueWitnesses = Array.from(
    new Set(input.witnesses.map((w) => w.trim()).filter((w) => w && w !== input.holder)),
  );
  const delay = Math.max(1, Math.trunc(input.delayDays ?? 3));
  const queue: WitnessPropagationEntry[] = uniqueWitnesses.map((w) => ({
    witness: w,
    seenDay: clock.day,
    dueDay: clock.day + delay,
    delivered: false,
  }));
  return {
    ...ev,
    status: "claimed",
    treasure: { ...ev.treasure, holder: input.holder },
    witnesses: uniqueWitnesses,
    propagationQueue: [...ev.propagationQueue, ...queue],
  };
}

/** 按时间推进真实目击传播链：只有传播到期的目击者才把消息递给其所属势力 */
export function propagateTreasureIntel(
  ev: WorldAutoEvent,
  input: { clock: unknown; witnessFactions: Record<string, string> },
): WorldAutoEvent {
  const clock = normalizeClock(input.clock);
  if (!ev.propagationQueue.length) return ev;
  const alerted = new Set(ev.alertedFactions);
  const nextQueue = ev.propagationQueue.map((entry) => {
    if (entry.delivered || clock.day < entry.dueDay) return entry;
    const fac = entry.faction || input.witnessFactions[entry.witness];
    if (fac) alerted.add(fac);
    return { ...entry, faction: fac, delivered: true };
  });
  return {
    ...ev,
    propagationQueue: nextQueue,
    alertedFactions: Array.from(alerted),
  };
}

/** 供包 4 群战直接消费的蒙面客截杀挂钩数据结构 */
export interface Pack4AmbushHook {
  hookId: string;
  eventId: string;
  trigger: "treasure_ambush";
  faction: string;
  attackerLabel: string;
  masked: true;
  targetTreasure: string;
  squadSize: number;
  sourceWitnesses: string[];
  propagationPath: string[];
  combatants: Array<{
    name: string;
    role: string;
    masked: true;
    realm: string;
    faction: string;
  }>;
}

export interface TreasureTroubleHook {
  id: string;
  eventId: string;
  kind: "buyout" | "threat" | "ambush";
  faction: string;
  title: string;
  summary: string;
  pack4Hook: Pack4AmbushHook;
}

/** 从已通过真实目击传播知情的势力中派生招祸挂钩（严禁凭空招祸） */
export function deriveTreasureTroubleHooks(
  events: readonly WorldAutoEvent[],
  ctx: { playerName: string; clock: unknown },
): TreasureTroubleHook[] {
  const hooks: TreasureTroubleHook[] = [];
  for (const ev of events) {
    if (ev.treasure.holder !== ctx.playerName) continue;
    if (!ev.witnesses.length || !ev.alertedFactions.length) continue;
    for (const faction of ev.alertedFactions) {
      const path = ev.propagationQueue
        .filter((q) => q.delivered && q.faction === faction)
        .map((q) => `${q.witness} → ${faction}`);
      const makePack4 = (suffix: string, squadSize: number): Pack4AmbushHook => ({
        hookId: `p4-${ev.id}-${faction}-${suffix}`,
        eventId: ev.id,
        trigger: "treasure_ambush",
        faction,
        attackerLabel: "蒙面截杀客",
        masked: true,
        targetTreasure: ev.treasure.name,
        squadSize,
        sourceWitnesses: [...ev.witnesses],
        propagationPath: path,
        combatants: Array.from({ length: squadSize }, (_, idx) => ({
          name: idx === 0 ? "蒙面领队" : `蒙面杀手${idx}`,
          role: idx === 0 ? "头目" : "刺客",
          masked: true,
          realm: idx === 0 ? "金丹" : "筑基",
          faction,
        })),
      });
      hooks.push({
        id: `trb-${ev.id}-${faction}-buyout`,
        eventId: ev.id,
        kind: "buyout",
        faction,
        title: `${faction}登门求购`,
        summary: `风声传至${faction}，遣人开价求购「${ev.treasure.name}」。`,
        pack4Hook: makePack4("buyout", 2),
      });
      hooks.push({
        id: `trb-${ev.id}-${faction}-ambush`,
        eventId: ev.id,
        kind: "ambush",
        faction,
        title: "蒙面客截道",
        summary: `${faction}已听到风声，有人觊觎「${ev.treasure.name}」。`,
        pack4Hook: makePack4("ambush", 3),
      });
    }
  }
  return hooks;
}

/** 把守关活人转化为完整实装的角色卡（含 powerPanel / study.lessons / attire.worn） */
export function guardianToCharacterSheet(
  g: GuardianCharacterCard,
  place: string,
  round: number,
): { sheet: Record<string, any>; item?: import("./types").GameItem } {
  const item = g.items[0]
    ? materializeFieldItem({
        name: g.items[0],
        desc: `${g.name}随身所持之物，见于${place}`,
        owner: g.name,
        round,
        fieldItemId: `guardian-item:${g.id}`,
        equipped: true,
        source: `${g.name}随身`,
      })
    : undefined;
  const base: Record<string, any> = {
    name: g.name,
    gender: g.gender,
    age: g.age,
    role: g.role,
    faction: g.faction,
    realm: g.realm,
    portrait: g.portrait,
    appearance: g.appearance,
    appearanceProfile: g.appearanceProfile,
    attireProfile: g.attireProfile,
    background: g.background,
    location: place,
    status: { location: place },
  };
  const sheet = materializeCharacterPower(base, {
    realm: g.realm,
    arts: g.arts.map((a) => ({
      name: a.name,
      mastery: a.mastery,
      grade: a.mastery === "化境" ? "绝品" : a.mastery === "大成" ? "上品" : "中品",
      limit: `${g.negotiationHint || "需耗气力稳住收势"}`,
      source: g.faction,
    })),
    item,
    event: `守驻${place}`,
  });
  return { sheet, item };
}

/** 把已打听或已结算余波的世界大事转为标准 WorldEvent（严格保持 knownBy 信息差） */
export function worldAutoEventToWorldEvent(
  ev: WorldAutoEvent,
  opts: { round: number; knownBy: string[] },
): WorldEvent {
  const isAftermath = ev.status === "aftermath" && ev.aftermath;
  return {
    id: isAftermath ? `we-aftermath-${ev.id}` : `we-auto-${ev.id}`,
    tick: 0,
    round: opts.round,
    scope: isAftermath ? "faction" : "local",
    place: ev.place,
    text: isAftermath ? ev.aftermath!.summary : `${ev.place}出现「${ev.title}」：${ev.rumorLine}`,
    importance: isAftermath || ev.kind === "contested_realm" ? "major" : "notable",
    knownBy: Array.from(new Set(opts.knownBy.filter(Boolean))),
    source: isAftermath ? "world_auto:aftermath" : "world_auto:discover",
  };
}

/** 构造动态世界大事生成提示词（结合本局世界观、势力与已知地点） */
export function buildWorldEventPrompt(input: {
  title: string;
  toneInfo: WorldToneInfo;
  region: string;
  factions: readonly string[];
  existingTitles: readonly string[];
  clockDay: number;
  recentMotifs?: readonly string[];
}): string {
  const drama = planWorldEventDrama({ toneInfo: input.toneInfo, recentMotifs: input.recentMotifs });
  return JSON.stringify({
    任务: "生成1件契合本局世界观的高质量新地点奇遇/秘境/大事，拒绝水货死鱼废品，拒绝无条件无敌神器。",
    戏剧方向: drama.directive,
    世界: input.title,
    基调: `${input.toneInfo.label}（${input.toneInfo.forbiddenHint}）`,
    地区: input.region,
    势力: input.factions.slice(0, 6),
    已有事件避免重复: input.existingTitles.slice(-8),
    输出格式: {
      kind: "simple_secret|contested_realm|ore_vein|relic_treasure",
      title: "6-14字事件名",
      place: "新地点名",
      rumor: "传闻一句，含具体利益或冲突悬念",
      detail: "现场实情，含可介入的矛盾",
      treasureName: "具体器物/秘籍/矿藏名",
      treasureKind: "relic|manual|ore|curio",
      treasureValue: 180,
      guardian: "可选：{name,gender,age,role,realm,appearanceText,attireText,background,artName,artLimit,itemName,negotiationHint}",
    },
  });
}

/** 校验模型生成的世界大事草稿（过串戏、反死鱼、反开挂三道闸） */
export function parseWorldEventProposal(
  raw: string,
  ctx: {
    id: string;
    month: number;
    day: number;
    region: string;
    factions: readonly string[];
    toneInfo: WorldToneInfo;
    usedPortraits: Map<string, string>;
  },
): WorldAutoEvent | null {
  try {
    const o = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, "")) as Record<string, any>;
    const kind: WorldEventKind = ["simple_secret", "contested_realm", "ore_vein", "relic_treasure"].includes(o.kind)
      ? o.kind
      : "contested_realm";
    const title = String(o.title || "").trim().slice(0, 24);
    const place = String(o.place || "").trim().slice(0, 24);
    const rumor = String(o.rumor || "").trim().slice(0, 120);
    const detail = String(o.detail || "").trim().slice(0, 160);
    const tName = String(o.treasureName || "").trim().slice(0, 32);
    const tKind: WorldEventTreasure["kind"] = ["relic", "manual", "ore", "curio"].includes(o.treasureKind) ? o.treasureKind : "relic";
    const value = Math.max(60, Math.min(800, Math.trunc(Number(o.treasureValue) || 260)));

    if (!title || !place) return null;
    if (!checkSettingConsistency(`${title} ${place} ${rumor} ${detail} ${tName}`, ctx.toneInfo.tone, ctx.toneInfo).ok) return null;
    if (!validateRumorSubstance(rumor).ok) return null;
    if (!validateItemSubstance({ name: tName, desc: detail }).ok) return null;

    let guardian: GuardianCharacterCard | undefined;
    if (o.guardian && typeof o.guardian === "object" && o.guardian.name) {
      const g = o.guardian;
      const gName = String(g.name).trim().slice(0, 12);
      if (DRAMA_ARCHETYPES.some((a) => a.label === gName) || (/(?:怪才|宗师|孤臣|双璧|毒圣|狂客|邪客|器痴|遗孤|密使|奇女|庄主)$/.test(gName) && gName.length >= 4)) return null;
      const artCheck = validateArtSubstance({ name: String(g.artName || ""), limit: String(g.artLimit || "耗气较重") });
      if (!artCheck.ok) return null;
      if (!checkSettingConsistency(`${g.role || ""} ${g.realm || ""} ${g.artName || ""} ${g.itemName || ""}`, ctx.toneInfo.tone, ctx.toneInfo).ok) return null;
      guardian = buildGuardianCharacterCard(
        {
          id: `guard-${ctx.id}`,
          name: String(g.name).trim().slice(0, 12),
          gender: g.gender === "女" ? "女" : "男",
          age: Math.max(18, Math.min(999, Math.trunc(Number(g.age) || 35))),
          role: String(g.role || "守关人").trim().slice(0, 20),
          faction: ctx.factions[0] || "散修",
          realm: String(g.realm || ctx.toneInfo.realms.at(-2) || "好手").trim().slice(0, 16),
          appearanceText: String(g.appearanceText || "神情沉静，目光有神").trim().slice(0, 60),
          attireText: String(g.attireText || "深色旅袍，衣襟利落").trim().slice(0, 60),
          background: String(g.background || "因旧诺独守此处。").trim().slice(0, 120),
          artName: String(g.artName).trim().slice(0, 24),
          itemName: String(g.itemName || "佩剑").trim().slice(0, 24),
          negotiationHint: String(g.negotiationHint || "以理相商或出示凭据").trim().slice(0, 60),
        },
        ctx.usedPortraits,
      );
    }

    return {
      id: ctx.id,
      kind,
      title,
      place,
      region: ctx.region,
      backdrop: resolveWorldEventBackdrop(kind, place),
      rumorLine: rumor,
      detailLine: detail,
      createdMonth: ctx.month,
      createdDay: ctx.day,
      resolveAfterMonth: ctx.month + 3,
      status: "active",
      knownByPlayer: false,
      factions: [...ctx.factions].slice(0, kind === "contested_realm" ? 2 : 1),
      ...(guardian ? { guardian } : {}),
      treasure: { id: `tr-${ctx.id}`, name: tName, kind: tKind, value, valueTier: value >= 300 ? "rich_only" : "ordinary", desc: detail },
      witnesses: [],
      propagationQueue: [],
      alertedFactions: [],
    };
  } catch {
    return null;
  }
}

/** 支持可选模型动态生成 + 严格闸门校验 + 离线同基调池兜底 */
export async function advanceWorldAutoEventsWithModel(
  rawState: WorldAutoState | undefined,
  input: {
    clock: unknown;
    title: string;
    toneInfo: WorldToneInfo;
    cast?: CastContext;
    existingPortraits?: Map<string, string>;
    factions?: readonly string[];
    region?: string;
    ask?: (prompt: string) => Promise<string>;
  },
): Promise<{ state: WorldAutoState; spawned: WorldAutoEvent[]; settled: WorldAutoEvent[] }> {
  const st = normalizeWorldAutoState(rawState);
  const clock = normalizeClock(input.clock);
  const month = gameMonthOfClock(clock);
  if (!input.ask || (st.lastSimulatedMonth !== null && month <= st.lastSimulatedMonth)) {
    return advanceWorldAutoEvents(st, { ...input, tone: input.toneInfo.tone });
  }
  const usedPortraits = input.existingPortraits ? new Map(input.existingPortraits) : new Map<string, string>();
  const factions = input.factions?.length ? input.factions : ["青岚宗", "黑风楼"];
  const region = input.region || "落石镇";
  const base = advanceWorldAutoEvents(st, { ...input, tone: input.toneInfo.tone, forceKinds: [] });
  const activeCount = base.state.events.filter((e) => e.status === "active").length;
  if (activeCount >= MAX_ACTIVE_WORLD_EVENTS) return base;

  const serial = base.state.serial + 1;
  const id = `wae-${month}-${serial}`;
  const prompt = buildWorldEventPrompt({
    title: input.title,
    toneInfo: input.toneInfo,
    region,
    factions,
    existingTitles: base.state.events.map((e) => e.title),
    clockDay: clock.day,
  });
  const hint=input.cast?influencePrompt(input.cast,id,base.state.events):"";
  const raw = await input.ask(prompt+hint).catch(() => "");
  const dynamic = raw
    ? parseWorldEventProposal(raw, { id, month, day: clock.day, region, factions, toneInfo: input.toneInfo, usedPortraits })
    : null;
  if (!dynamic) return advanceWorldAutoEvents(st, { ...input, tone: input.toneInfo.tone });
  linkEvent(dynamic,input.cast,base.state.events);
  const events = [...base.state.events, dynamic].slice(-24);
  return { state: { lastSimulatedMonth: month, serial, events }, spawned: [...base.spawned,dynamic], settled: base.settled };
}
