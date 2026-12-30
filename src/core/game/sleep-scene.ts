/**
 * sleep-scene.ts —— 全房间夜间睡觉生态、随机角色卡民居与外门守卫椅子打盹（纯函数、零 IO）
 *
 * 设计要点：
 *   - 只为有真实角色卡的寝房绘制卧榻。清醒者坐起，与同屋熟睡者各自独立。
 *   - 民居（homes）优先按稳定哈希抽选城中在世真实角色卡作为户主（有配偶则双人同榻），
 *     无可用卡片时无缝回退默认 household；
 *   - 外门门口（outside === true）绝不泄露屋内住户姓名，只展示外门守卫椅子打盹（chair_sleep），
 *     并支持趁打盹偷摸「门房钥匙」d20 检定。
 */
import { royalRoom } from "./royal-house";
import { sleepIdentity } from "./sleep-appearance";
import { parseAge } from "./family-life";
import { looksLikePersonName } from "./character-admission";
import type { SleepModelSlotKey } from "./sleep-model-registry";
import {
  defaultPresetForVenue,
  resolveRoomSkin,
  type RoomSkinPresetId,
} from "./room-skin-kit";

type Rec = Record<string, any>;

export interface SleepActorSlot extends Partial<ReturnType<typeof sleepIdentity>> {
  name: string;
  gender: "female" | "male";
  age: number | null;
  role: string;
  pose: "bed_sleep" | "chair_sleep";
  hairColor?:string;
  costume?:import("./pink-layers").DollAttireLike;
  modelSlot: SleepModelSlotKey;
  sleepDepth: "light" | "deep" | "sedated" | "awake";
  awake: boolean;
  avatar?: string;
}

export interface SleepSceneView {
  active: boolean;
  mode: "room_bed" | "door_guard" | "none";
  skinId: RoomSkinPresetId;
  backdrop: string;
  roomTitle: string;
  atmosphere: string;
  capacity: number;
  actors: SleepActorSlot[];
  guardDozeBonus: number;
  canStealGuardKey: boolean;
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function genderOf(name: string, sheet?: Rec): "female" | "male" {
  const raw = `${sheet?.gender || ""} ${sheet?.sex || ""} ${sheet?.role || ""} ${sheet?.title || ""} ${sheet?.bio || ""} ${sheet?.background || ""}`;
  if (/^(女|female|f)$/i.test(String(sheet?.gender || "").trim())) return "female";
  if (/^(男|male|m)$/i.test(String(sheet?.gender || "").trim())) return "male";
  if (/女|妇|娘|姐|妹|婶|姑|姬|妻|妾|花魁|绣娘/.test(raw)) return "female";
  if (/男|汉|爷|叔|兄|郎|翁|老者|捕头|推官|铁匠/.test(raw)) return "male";
  return /娘|绣|兰|蓉|棠|鹭|澜|姐|婶|婉|嫣|雪|月|霜|灵|音|瑶|柔/.test(name) ? "female" : "male";
}

function aliveCard(s?: Rec): boolean {
  return Boolean(s && !s.dead && s.alive !== false && !s.relationState?.dead && !s.relationState?.imprisoned);
}

/** 从城中在世真实角色卡稳定抽取某户民居的居住者（含配偶/伴侣双人同榻） */
export function resolveRandomHomeOccupants(input: {
  room: string;
  day: number;
  skin: number;
  me: string;
  sheets: Rec;
  excluded: Iterable<string>;
  fallback: { name: string; role: string };
}): { names: string[]; primary: { name: string; role: string }; fromRandomCard: boolean } {
  const excl = new Set([input.me, ...Array.from(input.excluded || [])]);
  // 商户、宫人和按街巷日程移动的人，不能在展开寝房时被再次抽成住户。
  const atHome = (name:string, s?:Rec) => {
    if (!name || excl.has(name) || !s || !aliveCard(s) || s.imprisoned || s.careerPost || s.palaceSeat) return false;
    const venue=s.townVenue || s.relationState?.townVenue;
    if (venue && venue!=="homes") return false;
    if (s.homeRoom) return s.homeRoom===input.room;
    return venue==="homes" || (!s.isTownNpc && !s.streetId &&
      !["town-resident","ward-career","town-night","palace","brothel"].includes(s.origin));
  };
  const pool = Object.entries(input.sheets || {})
    .filter(([name, s]) => {
      if (!atHome(name,s)) return false;
      if (!looksLikePersonName(name)) return false;
      const hasProfile = Boolean(s?.title || s?.role || s?.bio || s?.background || s?.personality || s?.gender || s?.age);
      return hasProfile;
    })
    .map(([name, s]) => ({ name, sheet: s }))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN"));

  if (!pool.length) {
    return {
      names: atHome(input.fallback.name,input.sheets[input.fallback.name]) ? [input.fallback.name] : [],
      primary: input.fallback,
      fromRandomCard: false,
    };
  }

  const pick = pool.find(p=>p.sheet.homeRoom===input.room) ?? pool.find(p=>p.name===input.fallback.name)
    ?? pool[hashStr(`${input.room}:${input.day}:${input.skin}`) % pool.length];
  const names = [pick.name];
  const spouseRaw = String(pick.sheet?.spouse || pick.sheet?.partner || pick.sheet?.relationState?.spouse || "").trim();
  if (spouseRaw && spouseRaw !== pick.name && atHome(spouseRaw,input.sheets[spouseRaw])) {
    names.push(spouseRaw);
  }
  const role = String(pick.sheet?.title || pick.sheet?.role || "民居住户").slice(0, 24);
  return {
    names,
    primary: { name: pick.name, role },
    fromRandomCard: true,
  };
}

/** 判定当前地址是否属于带可睡卧榻的室内房间 */
export function hasSleepingRoom(venue: string, room: string, zone = "", place = ""): boolean {
  if (venue === "palace") return !!royalRoom(room) || (room==="main" && /寝殿|寝宫/.test(place));
  if (venue === "inn") return ["plum", "bamboo", "rain"].includes(room);
  if (venue === "homes") return ["willow", "bridge", "mill"].includes(room);
  if (venue === "manor") return room === "wing";
  if (venue === "courtyard") return ["main", "east", "west"].includes(room);
  if (venue === "brothel") return room === "room";
  return false;
}

function backdropFor(venue: string, room: string, outside: boolean, skin = 0): string {
  if (outside) {
    if (venue === "manor") return "/weaver/ward/night/manor.webp";
    if (venue === "inn") return "/weaver/ward/night/inn.webp";
    return "/weaver/ward/night/street.webp";
  }
  if (venue === "inn") return "/weaver/ward/night/guest.webp";
  if (venue === "homes") return (room === "bridge") !== Boolean(skin) ? "/weaver/ward/night/house1.webp" : "/weaver/ward/night/house2.webp";
  if (venue === "manor") return "/weaver/ward/night/hall.webp";
  if (venue === "courtyard") return "/weaver/ward/15.webp";
  if (venue === "brothel") return "/weaver/ward/60.webp";
  return "/weaver/ward/night/guest.webp";
}

export function buildSleepScene(input: {
  venue: string;
  room: string;
  zone?: string;
  night: boolean;
  outside: boolean;
  infiltrated: boolean;
  noise: number;
  guardAlerted: boolean;
  people: string[];
  sleeping: string[];
  sedated: string[];
  awake: string[];
  patrol: string[];
  sheets: Rec;
  me: string;
  place: string;
  hasGuardKey?: boolean;
  skin?: number;
  privateDoor?: boolean;
}): SleepSceneView {
  const empty: SleepSceneView = {
    active: false,
    mode: "none",
    skinId: "common_inn",
    backdrop: "",
    roomTitle: "",
    atmosphere: "",
    capacity: 0,
    actors: [],
    guardDozeBonus: 0,
    canStealGuardKey: false,
  };
  if (input.outside && !input.night) return empty;
  const skinId = defaultPresetForVenue(input.venue, input.room, input.place, input.skin || 0);

  // 外门门口：只显示门口值守椅子打盹的守卫，严禁泄露任何屋内住户！
  if (input.outside) {
    const showGuard = input.privateDoor || ["palace", "manor", "inn", "homes", "brothel", "workshop", "merchant-street", "erotic-shop", "blackmarket"].includes(input.venue);
    if (!showGuard) return empty;
    const guardName = input.patrol.find(n=>n!==input.me && aliveCard(input.sheets[n]));
    if(!guardName) return empty;
    const guardSheet = input.sheets[guardName];
    const isAwake = input.guardAlerted || input.awake.includes(guardName) || input.noise >= 3;
    const actor: SleepActorSlot = {
      ...sleepIdentity(guardSheet, `sleep:${input.venue}:${input.room}:guard`),
      name: guardName,
      gender: genderOf(guardName, guardSheet),
      age: parseAge(guardSheet?.age),
      role: String(guardSheet?.title || guardSheet?.role || "外门守卫").slice(0, 20),
      pose: "chair_sleep",
      modelSlot: "guard_chair",
      sleepDepth: isAwake ? "awake" : "light",
      awake: isAwake,
      avatar: typeof guardSheet?.portrait === "string" ? guardSheet.portrait : undefined,
    };
    return {
      active: true,
      mode: "door_guard",
      skinId,
      backdrop: resolveRoomSkin(skinId, undefined, "door_guard").backdrop.url || backdropFor(input.venue, input.room, true, input.skin),
      roomTitle: `${input.place.replace(/\s*·\s*门前$/, "")} · 外门值守`,
      atmosphere: isAwake
        ? `${guardName}已惊醒按刀盯视门阶，风灯摇晃不停。`
        : `檐下风灯昏黄，${guardName}倚着木椅垂首打盹，呼吸均匀。`,
      capacity: 1,
      actors: [actor],
      guardDozeBonus: isAwake ? 0 : 1,
      canStealGuardKey: !isAwake && !input.hasGuardKey,
    };
  }

  // 地点 ID 和实际角色卡同时命中才展开，空屋仍为空屋。
  // 御前校场夜间兼作当届侍卫营房，白天仍是选拔场。旧档靠实际入籍的制服和席位识别。
  const barracks = input.venue==="palace" && input.room==="training" && input.night
    && input.people.some(n=>input.sheets[n]?.courtUniform==="guard" && aliveCard(input.sheets[n]));
  if (!barracks && !hasSleepingRoom(input.venue, input.room, input.zone, input.place)) return empty;
  const sleepers = Array.from(new Set(input.people)).filter(
    (n) => n && n !== input.me && !input.patrol.includes(n) && aliveCard(input.sheets[n]),
  ).slice(0, 2);
  if (!sleepers.length) return empty;

  const actors: SleepActorSlot[] = sleepers.map((name, index) => {
    const sh = input.sheets[name] || {};
    const g = genderOf(name, sh);
    const isSedated = input.sedated.includes(name);
    const isAwake = !isSedated && !input.sleeping.includes(name);
    const sleepDepth: SleepActorSlot["sleepDepth"] = isSedated ? "sedated" : isAwake ? "awake" : input.infiltrated ? "deep" : "light";
    return {
      ...sleepIdentity(sh, `sleep:${input.venue}:${input.room}:${index}`),
      name,
      gender: g,
      age: parseAge(sh?.age),
      role: String(sh?.title || sh?.role || "住户").slice(0, 20),
      pose: "bed_sleep",
      modelSlot: g === "female" ? "bed_female" : "bed_male",
      sleepDepth,
      awake: isAwake,
      avatar: typeof sh?.portrait === "string" ? sh.portrait : undefined,
    };
  });

  const sleepingCount = actors.filter((a) => !a.awake).length;
  return {
    active: true,
    mode: "room_bed",
    skinId,
    backdrop: barracks ? "/weaver/ward/night/guest.webp" : resolveRoomSkin(skinId, undefined, "room_bed").backdrop.url || backdropFor(input.venue, input.room, false, input.skin),
    roomTitle: input.place.replace(/\s*·\s*潜入$/, ""),
    atmosphere: sleepingCount
      ? `月色透入窗棂，烛影压低，床榻上${actors.filter((a) => !a.awake).map((a) => a.name).join("与")}正安然沉睡。`
      : `屋内灯火尚明，${actors.map((a) => a.name).join("、")}仍保持警醒。`,
    capacity: 2,
    actors,
    guardDozeBonus: 0,
    canStealGuardKey: false,
  };
}

/** 趁外门守卫在椅子上打盹偷摸门房钥匙（d20 检定） */
export function rollStealGuardKey(input: {
  skill: number;
  luck: number;
  noise: number;
  die: number;
  guardName: string;
}): { ok: boolean; die: number; total: number; dc: number; noiseDelta: number; line: string } {
  const dc = 11 + Math.min(4, Math.max(0, input.noise));
  const bonus = input.skill + input.luck;
  const die = Math.max(1, Math.min(20, Math.round(input.die)));
  const total = die + bonus;
  const ok = die !== 1 && (die === 20 || total >= dc);
  return {
    ok,
    die,
    total,
    dc,
    noiseDelta: ok ? 1 : 3,
    line: ok
      ? `骰点 ${die} ＋ 身法气运 ${bonus} ＝ ${total} / 难度 ${dc} · 趁${input.guardName}在椅上打盹，轻轻顺走「门房钥匙」（潜入 +4）！`
      : `骰点 ${die} ＋ 身法气运 ${bonus} ＝ ${total} / 难度 ${dc} · 触响腰间铁环，${input.guardName}猛然惊醒喝问！`,
  };
}
