import {startingHp} from "./combat-vitals";
import { cardRealm } from "./combat";
/**
 * arena.ts —— 地下竞技场核心引擎（v3.104.0）
 *
 * 纯函数、确定性随机：同样的 state + 同样的出招选择 → 同样的战局。
 * 干什么：
 *   1. 从角色卡读「本事 / 兵刃 / 装备」生成战力档案（不再是随机伤害抽奖）；
 *   2. 玩家可自选招式（稳击 / 重手 / 架势 / 兵刃绝技 / 本事），AI 侧按血量与风格自动出招；
 *   3. 每回合产出 BattleRound（带 tier / damage / effect），战录文字直接取自角色卡的兵刃与本事名；
 *   4. 赔率由双方战力算出；押注结算 + 上台赏金（赚钱—打架）；
 *   5. 规则分「切磋（点到为止）」与「生死斗（败者可能被杀，玩家自己也可能死）」；
 *   6. 动态排行榜：每场按胜负、KO、击杀、连胜更新积分并重排；
 *   7. 归一化旧季存档里的 arena 结构（兼容 v3.91 只有 hp/odds/rounds 的记录）。
 */
import { activeMoves, battleStats, effectOf } from "./study-loadout";
import { reversedMaster, lessonsOf } from "./study-catalog";
import { battleDamageRule, injuryFactorOf } from "./battle-profile";
import { artTierOf } from "./artifact-tier";
import type { BattleMove, BattleRound } from "./battle-types";

export type ArenaRules = "spar" | "blood";
export type ArenaStatus = "ready" | "fighting" | "finished";
export type ArenaSide = "left" | "right";
export type ArenaRankTag = "本人" | "队友" | "在押" | "NPC";

export interface ArenaFighterProfile {
  name: string;
  tag: ArenaRankTag;
  title: string;
  role: string;
  realm: string;
  weapon: string;
  abilities: string[];
  equipment: string[];
  /** 人设语感（性格/角色短句），写战录时只取气质，不整段照抄 */
  persona: string;
  attack: number;
  defense: number;
  speed: number;
  maxHp: number;
  entryHp?:number;
  /** 综合战力（0-100），赔率与排行榜用 */
  power: number;
  /** 竞技场等级（A/B/C/D，可空） */
  arenaRank: string;
  avatarUrl: string;
}

export interface ArenaLeaderEntry {
  name: string;
  points: number;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  streak: number;
  lastDelta?: number;
  updatedAt?: number;
}

export interface ArenaState {
  id: string;
  leftName: string;
  rightName: string;
  leftHp: number;
  rightHp: number;
  leftMaxHp: number;
  rightMaxHp: number;
  leftOdds: number;
  rightOdds: number;
  rounds: BattleRound[];
  status: ArenaStatus;
  winner?: ArenaSide | "draw";
  bet?: { side: ArenaSide; amount: number; settled?: boolean; won?: boolean; payout?: number };
  battleId?: string;
  rules: ArenaRules;
  /** 玩家可控的一方；none = 纯观战 */
  playerSide: ArenaSide | "none";
  /** 已经打过的回合数（rounds.length 同义，显式存一份防旧档缺字段） */
  turn: number;
  seed: number;
  /** 架势：下一次受到的伤害大幅降低 */
  guardLeft: boolean;
  guardRight: boolean;
  /** 茶饮等带来的左方伤害加成（本场有效，setup 时结算） */
  leftBonusDmg?: number;
  leaderboard: ArenaLeaderEntry[];
  outcome?: {
    deadLeft?: boolean;
    deadRight?: boolean;
    playerDead?: boolean;
    purse?: number;
    killedBy?: string;
    killedName?: string;
  };
  createdAt: number;
  updatedAt?: number;
}

export interface ArenaChoice {
  id: string;
  label: string;
  desc: string;
  kind: "strike" | "heavy" | "guard" | "weapon" | "ability" | "finish";
  /** 本事/兵刃来源（仅 weapon/ability） */
  source?: string;
}

const MOVE_META: Record<string, { atkMul: number; acc: number }> = {
  strike: { atkMul: 1.0, acc: 6 },
  heavy: { atkMul: 1.5, acc: -12 },
  guard: { atkMul: 0, acc: 0 },
  weapon: { atkMul: 1.36, acc: 8 },
  ability: { atkMul: 1.46, acc: 2 },
  finish: { atkMul: 1.85, acc: -18 },
};

export const ARENA_RULES_LABEL: Record<ArenaRules, string> = {
  spar: "切磋 · 点到为止",
  blood: "生死斗 · 败者伏尸",
};

export const ARENA_RANK_TITLES: ReadonlyArray<{ min: number; label: string }> = [
  { min: 420, label: "台上霸主" },
  { min: 260, label: "金阶擂主" },
  { min: 150, label: "银阶擂主" },
  { min: 80, label: "铜牌斗士" },
  { min: 30, label: "铁拳" },
  { min: 0, label: "无名卒" },
];

export function rankTitleOf(points: number): string {
  const p = Number(points) || 0;
  return (ARENA_RANK_TITLES.find((t) => p >= t.min) || ARENA_RANK_TITLES[ARENA_RANK_TITLES.length - 1]).label;
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32：小而稳的确定性伪随机 */
function rngNext(seed: number): { v: number; next: number } {
  let t = (seed + 0x6d2b79f5) >>> 0;
  const v = Math.imul(t ^ (t >>> 15), t | 1);
  t = v ^ Math.imul(t ^ (t >>> 7), t | 61);
  return { v: ((v ^ (t >>> 14)) >>> 0) / 4294967296, next: t };
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function strList(v: unknown, cap = 12): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    const s = typeof x === "string" ? x.trim() : x && typeof x === "object" ? String((x as Record<string, unknown>).name || "").trim() : "";
    if (s && !out.includes(s)) out.push(s.slice(0, 40));
    if (out.length >= cap) break;
  }
  return out;
}

/** 境界 → 战力段位（0-40）。认不出就不加分，不乱判。 */
export function realmScore(realm: string): number {
  const r = String(realm || "").trim();
  if (!r) return 0;
  if (/神君|魔尊|仙尊|大帝|天尊|渡劫|大乘|圣人|半神|真神|域主/.test(r)) return 40;
  if (/合体|炼虚|化神|大能|元婴|宗师|大宗师/.test(r)) return 31;
  if (/金丹|灵寂|真君|真人|序列[0-4一二三四]/.test(r)) return 24;
  if (/筑基|序列[5-7五六七]/.test(r)) return 16;
  if (/炼气|练气|先天|序列[8-9八九]|凡人|武者/.test(r)) return 8;
  return 10;
}

function arenaRankBonus(rank: string): number {
  const r = String(rank || "").toUpperCase();
  if (r === "A") return 10;
  if (r === "B") return 6;
  if (r === "C") return 4;
  if (r === "D") return 2;
  return 0;
}

function equipmentOf(sheet: Record<string, any>): { names: string[]; atk: number; def: number } {
  const names: string[] = [];
  let atk = 0;
  let def = 0;
  const push = (raw: unknown) => {
    if (!raw) return;
    (Array.isArray(raw) ? raw : [raw]).forEach((item: any) => {
      if (!item) return;
      if (typeof item === "string") {
        const n = item.trim();
        if (n) names.push(n.slice(0, 30));
        return;
      }
      if (typeof item !== "object") return;
      const n = String(item.name || item.title || "").trim();
      const equipped = item.equipped !== false;
      if (!n || !equipped) return;
      const cat = String(item.category || "");
      if (cat === "consumable" || cat === "quest" || cat === "currency") return;
      if (names.includes(n) || names.length >= 6) return;
      names.push(n.slice(0, 30));
      atk += Number(item.effect?.atk) || 0;
      def += Number(item.effect?.def) || 0;
    });
  };
  push(sheet.items);
  push(sheet.equipment);
  push(sheet.gear);
  return { names, atk, def };
}

function personaBrief(sheet: Record<string, any>): string {
  const raw = String(sheet.personality || sheet.notes || sheet.background || "").replace(/\s+/g, " ").trim();
  return raw.slice(0, 80);
}

export interface BuildProfileOpts {
  tag?: ArenaRankTag;
  avatarUrl?: string;
  bag?: any[];
}

/** 从角色卡构造战力档案：本事 / 兵刃 / 装备都真进数值与战录。 */
export function buildFighterProfile(name: string, sheet: any, opts: BuildProfileOpts = {}): ArenaFighterProfile {
  const s = (sheet && typeof sheet === "object" ? sheet : {}) as Record<string, any>;
  const weapons = strList(s.weapons, 4);
  const weapon = weapons[0] || "";
  const abilities = activeMoves(s);
  // AI 出招偏好按功法品级排（2026-12-31 用户令：本事系统增强）——
  // 高品功法排前面，aiChoose 的随机命中更常落在高品招上；玩家手选不受影响。
  const abilitiesRanked = [...abilities].sort((a, b) => {
    const ta = artTierOf(a, s, effectOf(a, s as any));
    const tb = artTierOf(b, s, effectOf(b, s as any));
    return tb.mult - ta.mult || tb.glow - ta.glow;
  });
  const vitals = battleStats(s, opts.bag || []);
  const equip = equipmentOf(s);
  const bagEquipNames = (opts.bag || [])
    .filter((i: any) => i && i.equipped && !i.damaged && (typeof i.durability !== "number" || i.durability > 0) && !/consumable|currency|quest|manual/.test(String(i.category || "")))
    .map((i: any) => String(i.name || "").trim())
    .filter(Boolean);
  const mergedEquip = [...new Set([...equip.names, ...bagEquipNames])].slice(0, 8);
  const realm = cardRealm(s);
  const arenaRank = String(s.arenaRank || "").trim();
  const supreme = reversedMaster(s);
  const injured = s.study?.reverseState?.phase === "伤脉";
  const studied = lessonsOf(s).filter(l=>l.category==="martial" && l.xp>=l.need);
  const training = Math.min(12,studied.reduce((n,l)=>n+(l.stage==="炉火纯青"?6:3),0));
  const power = clamp(
    Math.round(
      10 + training + (supreme ? 88 : 0) - (injured ? 16 : 0) +
        realmScore(realm) +
        // 常驻护体不占招式栏，宫禁和赔率仍需计入已掌握的被动功法。
        Math.min(14, (abilities.length + vitals.passives.length) * 2.2) +
        (weapon || vitals.atkBonus > 0 ? 6 : 0) +
        Math.min(10, mergedEquip.length * 2.2 + clamp((equip.atk + equip.def + vitals.atkBonus) * 0.6, 0, 8)) +
        arenaRankBonus(arenaRank),
    ),
    8,
    100,
  );
  const maxHp=Math.max(12, Math.round(vitals.hp * injuryFactorOf(s)));
  return {
    name,
    tag: opts.tag || "NPC",
    title: String(s.title || s.role || "").trim(),
    role: String(s.role || "").trim(),
    realm,
    weapon,
    abilities: abilitiesRanked,
    equipment: mergedEquip,
    persona: personaBrief(s),
    attack: Math.round(10 + power * 0.42) + (supreme ? 42 : 0) + Math.min(14, vitals.atkBonus),
    defense: Math.round(2 + power * 0.13) + vitals.guard,
    speed: Math.round(8 + power * 0.18) + Math.min(8, vitals.speedBonus),
    // 带伤入场：伤势折损与主链路同一判据（2026-12-31 状态兼容）
    maxHp,entryHp:startingHp(s,maxHp),
    power,
    arenaRank,
    avatarUrl: opts.avatarUrl || "",
  };
}

/** 比赛开始前可用的自选招式（按角色卡动态生成）。 */
export function choicesForFighter(profile: ArenaFighterProfile, rules: ArenaRules): ArenaChoice[] {
  const list: ArenaChoice[] = [
    { id: "strike", label: "稳击", desc: "步步为营，稳中取势。", kind: "strike" },
    { id: "heavy", label: "重手", desc: "倾力一击，命中则重创，落空便露破绽。", kind: "heavy" },
    { id: "guard", label: "架势", desc: "收势护住要害，硬吃下一击也只伤皮毛。", kind: "guard" },
  ];
  if (profile.weapon) {
    list.push({ id: "weapon", label: `兵刃 · ${profile.weapon}`, desc: `亮出「${profile.weapon}」走一道杀招。`, kind: "weapon", source: profile.weapon });
  }
  for (const ab of profile.abilities) {
    list.push({ id: `ability:${ab}`, label: `本事 · ${ab}`, desc: `催动「${ab}」压向对手。`, kind: "ability", source: ab });
  }
  if (rules === "blood") {
    list.push({ id: "finish", label: "下死手", desc: "不留余地的杀招；命中并击倒对手即取其性命。", kind: "finish" });
  }
  return list;
}

function pickAbility(profile: ArenaFighterProfile, rng: number): { ability?: string; next: number } {
  if (!profile.abilities.length) return { ability: undefined, next: rng };
  const r = rngNext(rng);
  return { ability: profile.abilities[Math.floor(r.v * profile.abilities.length) % profile.abilities.length], next: r.next };
}

/** AI 出招：按血量、规则与手牌选一个合理的动作。 */
export function aiChoose(
  profile: ArenaFighterProfile,
  rules: ArenaRules,
  ctx: { hp: number; maxHp: number; enemyHp: number; enemyMaxHp: number; seed: number },
): { choice: ArenaChoice; nextSeed: number } {
  const choices = choicesForFighter(profile, rules);
  const r = rngNext(ctx.seed);
  const hpPct = ctx.maxHp > 0 ? ctx.hp / ctx.maxHp : 0;
  const enemyPct = ctx.enemyMaxHp > 0 ? ctx.enemyHp / ctx.enemyMaxHp : 0;
  let id = "strike";
  if (hpPct < 0.28 && r.v < 0.5) {
    id = "guard";
  } else if (rules === "blood" && enemyPct < 0.3 && ctx.enemyHp > 0 && r.v < 0.72) {
    id = "finish";
  } else if (r.v < 0.22) {
    id = "heavy";
  } else if (r.v < 0.55 && profile.weapon) {
    id = "weapon";
  } else if (r.v < 0.8 && profile.abilities.length) {
    id = "ability";
  }
  const found = choices.find((c) => c.id === id || (id === "ability" && c.kind === "ability")) || choices.find((c) => c.id === "strike")!;
  return { choice: found, nextSeed: r.next };
}

export function computeOdds(left: ArenaFighterProfile, right: ArenaFighterProfile): { leftOdds: number; rightOdds: number } {
  const rule=battleDamageRule(left.realm,right.realm);
  const l = Math.max(8, left.power)*rule.mul;
  const r = Math.max(8, right.power)*battleDamageRule(right.realm,left.realm).mul;
  const sum = l + r;
  const lo = clamp(Number((sum / l * 0.92).toFixed(1)), 1.2, 4.5);
  const ro = clamp(Number((sum / r * 0.92).toFixed(1)), 1.2, 4.5);
  return { leftOdds: lo, rightOdds: ro };
}

export interface CreateMatchOpts {
  id?: string;
  left: ArenaFighterProfile;
  right: ArenaFighterProfile;
  rules?: ArenaRules;
  playerSide?: ArenaSide | "none";
  seed?: number;
  leaderboard?: ArenaLeaderEntry[];
}

export function createArenaMatch(opts: CreateMatchOpts): ArenaState {
  const left = opts.left;
  const right = opts.right;
  const odds = computeOdds(left, right);
  const rules = opts.rules === "blood" ? "blood" : "spar";
  const seed = Number.isFinite(Number(opts.seed)) ? Number(opts.seed) : (hashSeed(`${left.name}|${right.name}|${Date.now()}`) || 1);
  return {
    id: opts.id || `ar_${Date.now().toString(36)}`,
    leftName: left.name,
    rightName: right.name,
    leftHp: left.entryHp??left.maxHp,
    rightHp: right.entryHp??right.maxHp,
    leftMaxHp: left.maxHp,
    rightMaxHp: right.maxHp,
    leftOdds: odds.leftOdds,
    rightOdds: odds.rightOdds,
    rounds: [],
    status: "ready",
    rules,
    playerSide: opts.playerSide || "none",
    turn: 0,
    seed: seed || 1,
    guardLeft: false,
    guardRight: false,
    leftBonusDmg: 0,
    leaderboard: normalizeLeaderboard(opts.leaderboard),
    createdAt: Date.now(),
  };
}

export function normalizeLeaderboard(raw: unknown): ArenaLeaderEntry[] {
  const out: ArenaLeaderEntry[] = [];
  const seen = new Set<string>();
  for (const x of Array.isArray(raw) ? raw.slice(0, 60) : []) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const name = String(o.name || "").trim().slice(0, 40);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({
      name,
      points: Math.max(0, Math.round(Number(o.points) || 0)),
      wins: Math.max(0, Math.round(Number(o.wins) || 0)),
      losses: Math.max(0, Math.round(Number(o.losses) || 0)),
      kills: Math.max(0, Math.round(Number(o.kills) || 0)),
      deaths: Math.max(0, Math.round(Number(o.deaths) || 0)),
      streak: Math.max(0, Math.round(Number(o.streak) || 0)),
      ...(Number.isFinite(Number(o.lastDelta)) ? { lastDelta: Math.round(Number(o.lastDelta)) } : {}),
      ...(Number.isFinite(Number(o.updatedAt)) ? { updatedAt: Number(o.updatedAt) } : {}),
    });
  }
  return sortLeaderboard(out);
}

export function sortLeaderboard(list: ArenaLeaderEntry[]): ArenaLeaderEntry[] {
  return [...list].sort((a, b) => b.points - a.points || b.wins - a.wins || b.streak - a.streak || a.name.localeCompare(b.name, "zh"));
}

/** 用现有角色卡给榜单打底：没有历史战绩的按战力估一个初始积分，保证榜上有人。 */
export function seedLeaderboard(list: ArenaLeaderEntry[], profiles: ArenaFighterProfile[]): ArenaLeaderEntry[] {
  const out = normalizeLeaderboard(list);
  const have = new Set(out.map((e) => e.name));
  const extra: ArenaLeaderEntry[] = [];
  for (const p of profiles) {
    if (!p.name || have.has(p.name) || p.tag === "本人") continue;
    if (!(p.arenaRank || p.weapon || p.realm)) continue;
    extra.push({ name: p.name, points: Math.round(p.power * 1.15), wins: 0, losses: 0, kills: 0, deaths: 0, streak: 0 });
  }
  return sortLeaderboard([...out, ...extra]);
}

function moveWord(choice: ArenaChoice): string {
  if (choice.kind === "guard") return "架势";
  if (choice.kind === "weapon") return choice.source || "兵刃";
  if (choice.kind === "ability") return choice.source || "本事";
  if (choice.kind === "finish") return "下死手";
  if (choice.kind === "heavy") return "重手";
  return "稳击";
}

const TIER_LABEL: Record<string, string> = {
  critical_success: "大成功",
  success: "命中",
  partial: "勉强",
  fail: "落空",
  critical_fail: "破绽",
};

/** 把本事名转成一点点画面词：只认字面，不乱编效果。 */
export function abilityFlavor(ability: string): string {
  const a = String(ability || "");
  if (/冰|寒|霜|雪|玄阴/.test(a)) return "寒气自袖底漫开，凝成一线寒光";
  if (/火|焰|炎|血月|赤/.test(a)) return "周遭空气骤然灼热，红芒暴涨";
  if (/雷|电|闪/.test(a)) return "雷光在掌间一闪而没";
  if (/剑|刀|枪|刃|锋/.test(a)) return "锋芒破空，杀意直指要害";
  if (/魂|神|识|瞳|摄/.test(a)) return "眼神一沉，精神威压先一步压向对方";
  if (/吞噬|魔|黑|幽/.test(a)) return "黑气翻卷，像要把人连光一起吞掉";
  if (/毒|蛊|瘴/.test(a)) return "一缕异香混着毒雾悄然散开";
  if (/盾|护|罡|甲|不坏|御/.test(a)) return "护体气机一震，硬生生顶了上去";
  if (/移山|山|印|阵|封/.test(a)) return "重压当头落下，退路被一寸寸封死";
  if (/风|身法|遁|影/.test(a)) return "身形一晃，人已抢到近前";
  return "气机骤然一变，招式已递到眼前";
}

function moodWord(profile: ArenaFighterProfile): string {
  const t = `${profile.persona}${profile.role}${profile.title}`;
  if (/冷|寡言|沉|静|淡/.test(t)) return "不声不响";
  if (/狂|暴|狠|傲|嚣|戾|霸道/.test(t)) return "带着几分狠戾";
  if (/稳|谨慎|精明|公道/.test(t)) return "按部就班";
  if (/活泼|灵|巧/.test(t)) return "身法轻灵";
  return "神色不动";
}

/** 写一句战录动作（≤ 80 字），必须带出角色卡里的兵刃/本事。 */
export function buildMoveText(
  attacker: ArenaFighterProfile,
  defender: ArenaFighterProfile,
  choice: ArenaChoice,
  tier: BattleMove["tier"],
  roll: number,
): string {
  const atk = attacker.name;
  const def = defender.name;
  const ability = choice.kind === "ability" ? (choice.source || attacker.abilities[0] || "本事") : "";
  const weapon = choice.kind === "weapon" ? (choice.source || attacker.weapon || "兵刃") : "";
  const mood = moodWord(attacker);
  const open = tier === "critical_success"
    ? `${atk}${mood}，抓住空隙${choice.kind === "ability" ? `催动「${ability}」` : choice.kind === "weapon" ? `挥起「${weapon}」` : "抢先出手"}`
    : tier === "success"
      ? `${atk}${mood}，${choice.kind === "ability" ? `催动「${ability}」` : choice.kind === "weapon" ? `亮出「${weapon}」` : choice.kind === "guard" ? "收势架住门户" : choice.kind === "heavy" ? "沉肩蓄力" : "稳步递招"}`
      : tier === "partial"
        ? `${atk}${mood}，${choice.kind === "ability" ? `动用「${ability}」` : choice.kind === "weapon" ? `横起「${weapon}」` : "试探着递出一招"}`
        : tier === "critical_fail"
          ? `${atk}${mood}，${choice.kind === "ability" ? `强催「${ability}」却气机反噬` : choice.kind === "weapon" ? `「${weapon}」去势太急` : "步子迈老了"}`
          : `${atk}${mood}，${choice.kind === "ability" ? `祭出「${ability}」` : choice.kind === "weapon" ? `挥「${weapon}」` : "一招出手"}`;

  if (choice.kind === "guard") {
    return `${atk}${mood}，双臂一沉摆出架势，先把门户守住，等${def}先动。`;
  }

  let tail = "";
  if (tier === "critical_success") {
    tail = choice.kind === "ability"
      ? `${abilityFlavor(ability)}，正中${def}，把人震得连退两步。`
      : weapon
        ? `刃光贴着${def}的破绽劈落，力道沉得让${def}当场气血翻涌。`
        : choice.kind === "finish"
          ? `这一记直取${def}要害，手下再没有半分余地。`
          : `一掌拍实，${def}闷哼一声被逼退半步。`;
  } else if (tier === "success") {
    tail = choice.kind === "ability"
      ? `${abilityFlavor(ability)}，逼得${def}只能硬接。`
      : weapon
        ? `招法沉稳，刃锋擦过${def}的肩侧，见了血。`
        : `招招落到实处，${def}接得吃力。`;
  } else if (tier === "partial") {
    tail = choice.kind === "ability"
      ? `气机牵动不稳，只在${def}身侧擦出一道浅痕。`
      : `被${def}卸去大半力道，只余一点余劲。`;
  } else if (tier === "critical_fail") {
    tail = choice.kind === "ability"
      ? `反倒被${def}抓住气口，眼看要吃亏。`
      : `被${def}侧身让过，空门露在外面。`;
  } else {
    tail = `被${def}让开，力道全落在空处。`;
  }
  void roll;
  return `${open}——${tail}`.slice(0, 110);
}

export interface ResolveRoundOpts {
  /** 玩家方选择（仅当出手方是 playerSide 时有效） */
  choiceId?: string;
  /** 场边喊话（写进 events） */
  shout?: string;
  /** 玩家方未指定时，由 AI 代选 */
  auto?: boolean;
}

export interface ResolveRoundResult {
  state: ArenaState;
  round: BattleRound;
  attackerSide: ArenaSide;
  defenderSide: ArenaSide;
  choice: ArenaChoice;
  finished: boolean;
}

function normalizeChoice(id: string | undefined, profile: ArenaFighterProfile, rules: ArenaRules): ArenaChoice | null {
  const list = choicesForFighter(profile, rules);
  if (!id) return null;
  return list.find((c) => c.id === id) || null;
}

/**
 * 推进一回合。纯函数，不碰数据库。
 * 出手顺序：奇数次左方出手，偶数次右方出手。
 */
export function resolveArenaRound(
  state: ArenaState,
  left: ArenaFighterProfile,
  right: ArenaFighterProfile,
  opts: ResolveRoundOpts = {},
): ResolveRoundResult {
  if (state.status === "finished") {
    return {
      state,
      round: state.rounds[state.rounds.length - 1] || { index: 1, moves: [], narration: "" },
      attackerSide: "left",
      defenderSide: "right",
      choice: choicesForFighter(left, state.rules)[0],
      finished: true,
    };
  }
  const idx = state.rounds.length + 1;
  const attackerSide: ArenaSide = idx % 2 === 1 ? "left" : "right";
  const defenderSide: ArenaSide = attackerSide === "left" ? "right" : "left";
  const attacker = attackerSide === "left" ? left : right;
  const defender = defenderSide === "left" ? left : right;

  let seed = (state.seed ^ Math.imul(idx, 0x9e3779b1)) >>> 0;
  const playerControlled = state.playerSide === attackerSide;
  let choice: ArenaChoice | null = null;
  if (playerControlled) choice = normalizeChoice(opts.choiceId, attacker, state.rules);
  if (!choice) {
    // AI（或玩家没选）出招
    const hp = attackerSide === "left" ? state.leftHp : state.rightHp;
    const enemyHp = attackerSide === "left" ? state.rightHp : state.leftHp;
    const enemyMax = attackerSide === "left" ? state.rightMaxHp : state.leftMaxHp;
    const ai = aiChoose(attacker, state.rules, {
      hp, maxHp: attacker.maxHp, enemyHp, enemyMaxHp: enemyMax, seed,
    });
    choice = ai.choice;
    seed = ai.nextSeed;
  }

  const meta = MOVE_META[choice.kind] || MOVE_META.strike;
  const r1 = rngNext(seed);
  const r2 = rngNext(r1.next);
  const r3 = rngNext(r2.next);

  const defenderGuarding = defenderSide === "left" ? state.guardLeft : state.guardRight;
  let damage = 0;
  let tier: NonNullable<BattleMove["tier"]> = "fail";
  let roll = 0;

  if (choice.kind === "guard") {
    tier = "partial";
  } else {
    roll = r1.v * 100 + (attacker.attack - defender.defense) * 2.0 + meta.acc + (attacker.speed - defender.speed) * 0.15;
    // 蓄势/破绽修正
    if (defenderGuarding) roll -= 10;
    tier = roll >= 118 ? "critical_success" : roll >= 76 ? "success" : roll >= 42 ? "partial" : roll >= 16 ? "fail" : "critical_fail";
    const tierMul = tier === "critical_success" ? 1.85 : tier === "success" ? 1.1 : tier === "partial" ? 0.5 : tier === "critical_fail" ? 0.32 : 0;
    if (tierMul > 0) {
      const bonusDmg = attackerSide === "left" ? Number(state.leftBonusDmg) || 0 : 0;
      const raw = attacker.attack * meta.atkMul * tierMul - defender.defense * 0.45 + bonusDmg;
      const variance = 0.9 + r2.v * 0.2;
      damage = Math.max(tier === "critical_fail" ? 1 : 1, Math.round(Math.max(1, raw) * variance));
      if (defenderGuarding) damage = Math.max(1, Math.round(damage * 0.32));
      if (tier === "critical_success") damage += 3;
      // 境界档差硬闸（2026-12-31 用户令②）：与主链路 /api/game/battle 同一套乘区——
      // crush 弱打强 ×0.22/上限 6，强打弱 ×2.2/上限 80；认不出的境界原样放行。
      const dmgRule = battleDamageRule(attacker.realm, defender.realm);
      damage = Math.max(tier === "critical_fail" ? 1 : 1, Math.min(dmgRule.cap, Math.round(damage * dmgRule.mul)));
    }
  }

  const beforeHp = defenderSide === "left" ? state.leftHp : state.rightHp;
  const afterHp = Math.max(0, beforeHp - damage);
  const leftHp = defenderSide === "left" ? afterHp : state.leftHp;
  const rightHp = defenderSide === "right" ? afterHp : state.rightHp;

  // 架势：出手会解除自己的架势；挨了一招也会被卸掉；选「架势」则重新架起
  let guardLeft = state.guardLeft;
  let guardRight = state.guardRight;
  if (attackerSide === "left") guardLeft = false;
  else guardRight = false;
  if (defenderGuarding) {
    if (defenderSide === "left") guardLeft = false;
    else guardRight = false;
  }
  if (choice.kind === "guard") {
    if (attackerSide === "left") guardLeft = true;
    else guardRight = true;
  }

  const text = buildMoveText(attacker, defender, choice, tier, roll);
  const move: BattleMove = {
    actor: attacker.name,
    target: defender.name,
    side: attackerSide,
    move: moveWord(choice),
    moveType: choice.kind === "ability" ? "skill" : choice.kind === "weapon" ? "weapon" : "other",
    text,
    damage,
    tier,
    ...(choice.kind === "ability" ? { effect: `本事 · ${choice.source}` } : {}),
    ...(choice.kind === "weapon" ? { effect: `兵刃 · ${choice.source}` } : {}),
    ...(choice.kind === "guard" ? { effect: "架势护身" } : {}),
    ...(choice.kind === "finish" ? { effect: "杀手" } : {}),
  };

  const finished = leftHp <= 0 || rightHp <= 0 || idx >= 16;
  let winner: ArenaSide | "draw" | undefined;
  if (finished) {
    winner = leftHp === rightHp ? "draw" : leftHp > rightHp ? "left" : "right";
  }

  const events: string[] = [];
  if (opts.shout) events.push(`场边喊声：${opts.shout}`);
  if (tier === "critical_success") events.push(`${attacker.name}这一手占了上风`);
  if (tier === "critical_fail") events.push(`${attacker.name}露出破绽`);
  if (defenderGuarding && damage > 0 && choice.kind !== "guard") events.push(`${defender.name}架势未散，卸去大半力道`);

  const round: BattleRound = {
    index: idx,
    moves: [move],
    narration: text,
    ...(events.length ? { events } : {}),
    label: `${TIER_LABEL[tier] || "交锋"} · 第${idx}合`,
  };

  const next: ArenaState = {
    ...state,
    leftHp,
    rightHp,
    leftMaxHp: state.leftMaxHp || left.maxHp,
    rightMaxHp: state.rightMaxHp || right.maxHp,
    guardLeft,
    guardRight,
    rounds: [...state.rounds, round],
    turn: idx,
    status: finished ? "finished" : "fighting",
    ...(finished ? { winner } : {}),
    updatedAt: Date.now(),
  };

  // r3 留作以后扩展（例如场景事件），避免未使用告警
  void r3;

  return { state: next, round, attackerSide, defenderSide, choice, finished };
}

export interface SettleArenaOpts {
  me: string;
  round: number;
  /** 触发回合（战录用） */
  triggerRound?: number;
}

export interface ArenaSettleResult {
  state: ArenaState;
  /** 本场钱包变动（已包含押注返还；调用方按钱包逐项应用） */
  payout: number;
  purse: number;
  betWon?: boolean;
  leaderboardDelta: Array<{ name: string; delta: number; points: number }>;
  deadNames: string[];
  playerDead: boolean;
  summary: string;
}

/**
 * 终局结算：押注赔付、胜者赏金、排行榜积分、生死判定。
 * 押注本金在 bet 时已经扣过，这里只算返还。
 */
export function settleArenaMatch(
  state: ArenaState,
  left: ArenaFighterProfile,
  right: ArenaFighterProfile,
  opts: SettleArenaOpts,
): ArenaSettleResult {
  if (state.status !== "finished" || state.outcome) {
    return {
      state,
      payout: 0,
      purse: 0,
      betWon: undefined,
      leaderboardDelta: [],
      deadNames: [],
      playerDead: Boolean(state.outcome?.playerDead),
      summary: "本场已结算",
    };
  }
  const winner = state.winner || "draw";
  const winSide = winner === "left" ? "left" : winner === "right" ? "right" : "";
  const winProfile = winSide === "left" ? left : winSide === "right" ? right : null;
  const loseProfile = winSide === "left" ? right : winSide === "right" ? left : null;

  // 1) 押注返还
  let payout = 0;
  let betWon: boolean | undefined;
  const bet = state.bet ? { ...state.bet } : undefined;
  if (bet && !bet.settled) {
    bet.settled = true;
    if (bet.side === winner && winSide) {
      const mult = winSide === "left" ? state.leftOdds : state.rightOdds;
      payout = Math.round(bet.amount * mult);
      bet.won = true;
      bet.payout = payout;
      betWon = true;
    } else {
      bet.won = false;
      bet.payout = 0;
      betWon = false;
    }
  }

  // 2) 赏金：玩家控制的一方获胜才有（观战只吃押注）
  let purse = 0;
  const playerSide = state.playerSide;
  if (playerSide !== "none" && winSide === playerSide && winProfile && loseProfile) {
    const base = state.rules === "blood" ? 90 : 34;
    purse = Math.max(20, Math.round(base + loseProfile.power * (state.rules === "blood" ? 0.7 : 0.42)));
  }

  // 3) 生死判定：生死斗规则下败者伏尸（KO 时；超时按血量判胜则不死）
  const ko = state.leftHp <= 0 || state.rightHp <= 0;
  let deadLeft = false;
  let deadRight = false;
  let playerDead = false;
  if (state.rules === "blood" && ko && winSide) {
    deadRight = winSide === "left" && state.rightHp <= 0;
    deadLeft = winSide === "right" && state.leftHp <= 0;
    // 队友或俘虏也能代表玩家一方出战，死讯只归实际倒下的人。
    playerDead = (deadLeft && playerSide==="left" && state.leftName===opts.me)
      || (deadRight && playerSide==="right" && state.rightName===opts.me);
  }
  const deadNames: string[] = [];
  if (deadLeft) deadNames.push(state.leftName);
  if (deadRight) deadNames.push(state.rightName);

  // 4) 排行榜积分
  const delta: Array<{ name: string; delta: number; points: number }> = [];
  const nextBoard = normalizeLeaderboard(state.leaderboard);
  const upsert = (name: string, change: number, patch: Partial<ArenaLeaderEntry>) => {
    let e = nextBoard.find((x) => x.name === name);
    if (!e) {
      e = { name, points: 0, wins: 0, losses: 0, kills: 0, deaths: 0, streak: 0 };
      nextBoard.push(e);
    }
    const before = e.points;
    e.points = Math.max(0, Math.round(e.points + change));
    e.lastDelta = e.points - before;
    e.updatedAt = Date.now();
    Object.assign(e, patch);
    delta.push({ name, delta: e.points - before, points: e.points });
  };
  if (winSide && winProfile && loseProfile) {
    const gap = loseProfile.power - winProfile.power;
    const baseWin = Math.round(18 + clamp(gap * 0.35, -6, 14) + (ko ? 6 : 0) + (state.rules === "blood" ? 8 : 0));
    const winEntry = nextBoard.find((x) => x.name === winProfile.name);
    upsert(winProfile.name, baseWin, {
      wins: (winEntry?.wins || 0) + 1,
      streak: (winEntry?.streak || 0) + 1,
      ...(deadNames.includes(loseProfile.name) ? { kills: (winEntry?.kills || 0) + 1 } : {}),
    });
    const loseEntry = nextBoard.find((x) => x.name === loseProfile.name);
    upsert(loseProfile.name, -Math.min(8, Math.max(3, Math.round(baseWin * 0.35))), {
      losses: (loseEntry?.losses || 0) + 1,
      streak: 0,
      ...(deadNames.includes(loseProfile.name) ? { deaths: (loseEntry?.deaths || 0) + 1 } : {}),
    });
  }
  const sorted = sortLeaderboard(nextBoard);

  const summary = winner === "draw"
    ? `${state.leftName}与${state.rightName}未分胜负`
    : `${winSide === "left" ? state.leftName : state.rightName}胜出${deadNames.length ? `，${deadNames.join("、")}伏尸台上` : ""}`;

  const settled: ArenaState = {
    ...state,
    bet,
    leaderboard: sorted,
    outcome: {
      deadLeft,
      deadRight,
      ...(playerDead ? { playerDead: true } : {}),
      ...(purse ? { purse } : {}),
      ...(winSide && deadNames.length ? { killedBy: winProfile?.name, killedName: deadNames[0] } : {}),
    },
    updatedAt: Date.now(),
  };

  void opts;
  return {
    state: settled,
    payout,
    purse,
    betWon,
    leaderboardDelta: delta,
    deadNames,
    playerDead,
    summary,
  };
}

/** 归一化扩展态里存的 arena（兼容 v3.91 旧结构与脏数据）。 */
export function normalizeArenaState(raw: unknown): ArenaState | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, any>;
  const leftName = String(o.leftName || "").trim();
  const rightName = String(o.rightName || "").trim();
  if (!leftName || !rightName) return null;
  const rounds: BattleRound[] = Array.isArray(o.rounds)
    ? o.rounds.filter((r: any) => r && typeof r === "object").slice(-24).map((r: any, i: number) => ({
        index: Math.max(1, Math.round(Number(r.index) || i + 1)),
        moves: Array.isArray(r.moves) ? r.moves : [],
        narration: String(r.narration || ""),
        ...(Array.isArray(r.events) ? { events: r.events.map(String).slice(0, 8) } : {}),
        ...(r.label ? { label: String(r.label) } : {}),
      }))
    : [];
  const leftHp = clamp(Math.round(Number(o.leftHp) || 0), 0, 999);
  const rightHp = clamp(Math.round(Number(o.rightHp) || 0), 0, 999);
  const status: ArenaStatus = o.status === "fighting" || o.status === "finished" ? o.status : "ready";
  return {
    id: String(o.id || `ar_${Date.now().toString(36)}`),
    leftName,
    rightName,
    leftHp,
    rightHp,
    leftMaxHp: Math.max(1, Math.round(Number(o.leftMaxHp) || 100)),
    rightMaxHp: Math.max(1, Math.round(Number(o.rightMaxHp) || 100)),
    leftOdds: clamp(Number(o.leftOdds) || 1.5, 1, 9),
    rightOdds: clamp(Number(o.rightOdds) || 1.5, 1, 9),
    rounds,
    status,
    ...(o.winner === "left" || o.winner === "right" || o.winner === "draw" ? { winner: o.winner } : {}),
    ...(o.bet && typeof o.bet === "object"
      ? {
          bet: {
            side: o.bet.side === "right" ? "right" : "left",
            amount: Math.max(0, Math.round(Number(o.bet.amount) || 0)),
            ...(o.bet.settled ? { settled: true } : {}),
            ...(typeof o.bet.won === "boolean" ? { won: o.bet.won } : {}),
            ...(Number.isFinite(Number(o.bet.payout)) ? { payout: Math.round(Number(o.bet.payout)) } : {}),
          },
        }
      : {}),
    ...(o.battleId ? { battleId: String(o.battleId) } : {}),
    rules: o.rules === "blood" ? "blood" : "spar",
    playerSide: o.playerSide === "right" || o.playerSide === "none" ? o.playerSide : "left",
    turn: rounds.length,
    seed: Number.isFinite(Number(o.seed)) && Number(o.seed) !== 0 ? Number(o.seed) >>> 0 : 1,
    guardLeft: Boolean(o.guardLeft),
    guardRight: Boolean(o.guardRight),
    leftBonusDmg: Math.max(0, Math.round(Number(o.leftBonusDmg) || 0)),
    leaderboard: normalizeLeaderboard(o.leaderboard),
    ...(o.outcome && typeof o.outcome === "object" ? { outcome: o.outcome } : {}),
    createdAt: Number(o.createdAt) || Date.now(),
    ...(Number(o.updatedAt) ? { updatedAt: Number(o.updatedAt) } : {}),
  };
}

/** 给界面看的选手/榜单视图（头像由 API 补）。 */
export function arenaTitleOf(left: ArenaFighterProfile, right: ArenaFighterProfile, rules: ArenaRules): string {
  return `地下擂台 · ${left.name} 对 ${right.name}${rules === "blood" ? "（生死斗）" : ""}`;
}
