/**
 * 战斗 / 切磋模块的数据形状（2026-12-05）。
 *
 * 它只是把正文里的战斗推演单独封装成一个好看、可回看的模块：
 * 内部仍是一轮一轮的 LLM 推演，不是数值游戏。
 * 记录按游戏本存到 data/battles/<sagaId>.json，跨章保留，不占正文。
 */

import type { BattleAilment } from "./battle-profile";

export type BattleSide = "left" | "right";

/**
 * 战录的场面（v3.92 · 战录升级）：一场战录不再只认得「打架」。
 * 城镇入口的擂台（竞技场）与暗牢调教、人物卡切磋、街头打起来，都进同一本战录。
 * 旧记录没有这个字段，读取时由 inferBattleVenue 按 mode / 标题推断。
 */
export type BattleVenue = "street" | "spar" | "arena" | "dungeon";

/**
 * 这场仗被多少人知道（信息差，规则见 battle-ledger.decideBattleExposure）：
 * - secret：仅有当事人知晓（暗牢调教等私密事）
 * - witnessed：只有亲身在场看见的人知道（流浪汉打的一场小比赛，问谁也不知道）
 * - rumor：流言传开（较有分量或小有名气的人）
 * - public：人人皆知（名动一方/天下闻名的人出手，或天崩地裂的大战）
 */
export type BattleExposure = "secret" | "witnessed" | "rumor" | "public";

/** 擂台/竞技场这类「有盘口」的场次附带的事实（只记已结算的结果，不改账）。 */
export interface BattleStakes {
  odds?: { left?: number; right?: number };
  bet?: { side: BattleSide; amount: number; settled?: boolean; won?: boolean };
  purse?: { currency?: string; amount: number };
  watchers?: string[];
  rank?: { winner?: string; before?: string; after?: string };
}

export interface BattleMove {
  actor: string;
  /** 这一手的对象（暗牢调教、群体战里可能不是对面全员） */
  target?: string;
  side: BattleSide;
  /** 招式 / 物品 / 武器 / 临时动作 */
  move: string;
  moveType?: "skill" | "item" | "weapon" | "other";
  /** 这一招在正文里的动作描写 */
  text: string;
  /** 对对方造成的气血伤害（0 = 没打中/非伤害） */
  damage?: number;
  /** 这一招的档位：驱动舞台特效的强度与方向（2026-12-05） */
  tier?: "critical_success" | "success" | "partial" | "fail" | "critical_fail";
  /** 自身状态变化：吸血 / 越战越勇 / 领域等 */
  effect?: string;
  /** 连续交锋演出阶段：主攻 / 反击 / 追击 / 挡刀 / 反震 / 破防 */
  phase?: "strike" | "counter" | "combo" | "protect" | "recoil" | "break";
  /** 本招架势：虚招 / 稳打 / 重击 */
  stance?: "feint" | "steady" | "heavy";
  /** 挡刀时被护住的同伴名 */
  ally?: string;
  /** 结构化变化（调教：轴、潮值、痕迹；擂台/战斗可留空），键值自由，只作记录 */
  effects?: Record<string, unknown> & { technique?: { triggered:boolean; result:string } };
  /** 大招（势满两点击出；2027-01-02）：出手时按共用拍点亮相，保存当时喊出的原话 */
  ultimate?: boolean;
  /** 大招喊出来的那句（可自定义，不一定是招式名） */
  declaration?: string;
  signature?: import("./battle-signature").Signature;
}

export interface BattleRound {
  /** 只记双方可见的动作与结果，不存模型内部推理。 */
  observation?: { context?:string; seen:string; prior?:string; response:string; effect:string; item?:string };
  /** 已存在正文中的开场，不重复归档。 */
  opening?:boolean;
  index: number;
  moves: BattleMove[];
  /** 双方这一轮交锋的叙事正文 */
  narration: string;
  /** 意外、旁观者反应、新突袭者等 */
  events?: string[];
  /** 这一轮落在故事的哪一轮（调教一次按钮、回合回执用） */
  atRound?: number;
  /** 轮次小标（如调教按钮名、擂台喊声） */
  label?: string;
  /** 写入时刻（ms） */
  atMs?: number;
}

export interface BattleNewcomer {
  name: string;
  side: BattleSide;
  reason?: string;
}

export interface BattleRecord {
  formation?: import("./battle-formation").FieldView;
  id: string;
  sagaId: string;
  title: string;
  mode: "battle" | "spar";
  /** 场面（v3.92 战录升级）；缺省由 inferBattleVenue 推断 */
  venue?: BattleVenue;
  /** 知晓范围（v3.92）；缺省按 witnessed 兼容旧记录 */
  exposure?: BattleExposure;
  /** 这场仗谁知道（信息差）；public 时为 ["众人"] 通配（见 battle-ledger.BATTLE_PUBLIC） */
  knownBy?: string[];
  /** 故事时间锚 */
  chapterId?: string;
  chapterIndex?: number;
  storyDay?: number;
  /** 擂台/竞技场盘口 */
  stakes?: BattleStakes;
  /** 收束事实是否已落过（胶囊/当事人认知），幂等标记 */
  factsSettledAt?: number;
  /** 参与者的角色名（头像按名字取角色卡） */
  left: string[];
  right: string[];
  /** 当前气血（0 至该角色上限），key = 角色名 */
  hp: Record<string, number>;
  maxHp: Record<string, number>;
  /**
   * 入场与战斗中持续状态（2026-12-31 用户令）：key = 角色名。
   * 毒/流血每轮结算前 tick 扣血，战录 events 记「发作」。旧记录没有该字段=无状态。
   */
  ailments?: Record<string, BattleAilment[]>;
  /** 入场战力卡（境界/穿着/状态快照，入场时生成，推演器与回看共用） */
  entryBriefs?: string[];
  rounds: BattleRound[];
  status: "active" | "finished" | "exited";
  result?: string;
  /** 系统结算出的优势方；收手/言和为 draw。旧记录可能没有，展示时按 result 兼容推断。 */
  outcome?: "left" | "right" | "draw";
  /**
   * 触发这一场的正文轮次（2026-12-05 用户令）：
   * 战斗卡必须跟在那一段正文后面，而不是全堆在正文末尾。
   */
  triggerRound?: number;
  /**
   * 触发时的会话（2026-12-06 QA）：章号每章从 1 重新计数。
   * 战录回写正文时必须按 sessionId 定位，否则跨章后可能写进另一章的同轮次。
   * 旧记录没有该字段，只能回退到“该游戏本最新的同轮状态”。
   */
  sessionId?: string;
  createdAt: number;
  updatedAt: number;
}
