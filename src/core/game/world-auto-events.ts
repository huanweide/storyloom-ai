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

import { normalizeClock, type WorldClock } from "./world-clock";
import { gameMonthOfClock } from "./seclusion-cultivation";
import {
  ensureStructuredAppearanceFields,
  type AppearanceProfile,
  type AttireProfile,
} from "./appearance-profile";
import { resolveUniquePortrait } from "./portrait-uniqueness";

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
    existingPortraits?: Map<string, string>;
    factions?: readonly string[];
    region?: string;
    forceKinds?: WorldEventKind[];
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

  for (let n = 0; n < wantCount; n++) {
    serial++;
    const kind =
      input.forceKinds?.[n] ||
      kindPool[Math.floor(Math.max(0, Math.min(0.9999, rng())) * kindPool.length)];
    const id = `wae-${month}-${serial}`;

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
        summary: `${faction}暗中派出蒙面客，意在半路截夺「${ev.treasure.name}」。`,
        pack4Hook: makePack4("ambush", 3),
      });
    }
  }
  return hooks;
}
