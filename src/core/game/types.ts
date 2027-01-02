/**
 * 游戏模式（交互式文本冒险）—— 类型定义
 *
 * 游戏模式是"写正文的另一种方式"：
 * 用户输入行动 → AI 生成 1-3 段叙事 → 给出 2-4 个选项 → 循环
 * 最终累积正文保存为章节内容。
 */

import type { WorldClock } from "./world-clock";
import type { PlaceState } from "./place-ledger";

// ─── 行动类型（6 个快捷按钮 + 自定义输入 + 选项选择）──────────

export type GameActionType =
  | "observe"   // 观察环境/人物
  | "dialogue"  // 与 NPC 对话
  | "combat"    // 战斗
  | "explore"   // 探索新区域
  | "use_item"  // 使用背包物品
  | "rest"      // 休息/恢复
  | "option"    // 选择了编号选项
  | "custom"    // 自定义文本输入
  | "declare"   // 兼容旧客户端，进入回合时统一转为意图
  | "pass";     // 空过：不指定行动，让 AI 按局势自行合理推进

export const ACTION_LABELS: Record<GameActionType, string> = {
  observe: "观察",
  dialogue: "对话",
  combat: "战斗",
  explore: "探索",
  use_item: "使用物品",
  rest: "休息",
  option: "选项",
  custom: "自定义",
  declare: "提出意向",
  pass: "空过",
};

export const ACTION_ICONS: Record<GameActionType, string> = {
  observe: "🔍",
  dialogue: "💬",
  combat: "⚔️",
  explore: "🗺️",
  use_item: "🎒",
  rest: "💤",
  option: "🔢",
  custom: "✏️",
  declare: "🖋️",
  pass: "⏭️",
};

// ─── 游戏实体 ─────────────────────────────────────────────────

export interface GameEntity {
  name: string;
  type: string;       // character | location | item | faction | technique | creature | other
  description: string;
  firstSeenRound?: number; // 由引擎在持久化时设置
}

// ─── 背包物品 ─────────────────────────────────────────────────

export interface GameItem {
  captiveId?: string; // 仅作抓获凭据，身份与归属须核对人物卡。
  provenance?: { source:string; truth:string; fake:boolean; use:string };
  battleTraits?: import("./combat-traits").CombatTrait[];
  /** 散货成交后随单件流转；旧档和未拆包库存可以没有编号。 */
  tradeLot?: string;
  origin?: import("./shadow-policy").StolenOrigin;
  /** 百工成品沿用制作时的实物编号，柜存、赎回和交割均保留。 */
  studyPiece?: {id:string;kind:string;grade:string;detail:string;dosed?:boolean};
  /** 游历旅人穿戴的工坊实物，编号与物主同时匹配才有效。 */
  residentId?: string;
  /** 双坊实物。编号跟随物件，主人用 owner，穿戴位置用角色卡。 */
  craft?: {
    id: string; slot: import("./attire").AttireSlot; maker: string; city: string;
    recipe: string; day: number; durability: number; history: string[]; work: number; cut?: "temper"|"reinforce"; resale?: string;
  };
  manorTitle?: string; // 对应宅务唯一地契
  name: string;
  quantity: number;
  category: string;   // consumable | equipment | quest | currency | other
  source: string;     // 获得来源描述
  acquiredRound: number;
  owner?: string;     // 归属者（谁的物品），默认「主角」
  /**
   * 藏着的（2026-11-27）：别人看他的背包时**看不见**，要探查/有人告诉才知道。
   *
   * 判据只有一条：这东西是不是"摆在明面上"。
   * 铁匠打的刀摆在砧上，谁都看得见；他偷来的东西藏在怀里，得凑近看、或者有人点破。
   * 自己的背包当然全看得见——不需要这个字段。
   */
  hidden?: boolean;
  equipped?: boolean; // 是否已装备（阿游 P0-3）
  damaged?: boolean;  // P1 万物可交互：受损（仍存在，可修复/藏内情）
  /** 结构化来源：谁给的 / 从谁那来的（source 是给人看的一句话，这个是给状态核对的） */
  from?: string;
  /** 结构化来源轮次：第几轮到了手上 */
  fromRound?: number;
  /** 最后一次转手给了谁 */
  to?: string;
  /** 第 6 期：机械战力/防御加成（读自 equipped 物品） */
  effect?: { atk?: number; def?: number; hp?: number; qi?: number; speed?: number; special?: string };
  /** 游历与世界大事生成的唯一实物编号，防止重复发放与同名混淆 */
  fieldItemId?: string;
  /** 固定装备槽位：weapon | held | armor | accessory | equipment | outer | top | bottom | shoes */
  slot?: string;
  /** 物品品级：凡 / 良 / 珍 / 绝 */
  rarity?: "common" | "fine" | "rare" | "legend";
  /** 可主动使用的道具/法宝/秘籍元数据（战斗、游历、修炼与洞府共用） */
  usable?: {
    kind: "heal" | "qi" | "damage" | "shield" | "break" | "dispel" | "manual";
    power: number;
    desc: string;
    cost?: string;
    charges?: number;
    maxCharges?: number;
    artName?: string;
    artGrade?: string;
    artLimit?: string;
  };
  /** 装备耐久度（未填写的旧物品视为不受限） */
  durability?: number;
  maxDurability?: number;
  /** 第 6 期：气运禁忌标记（如 "不可丢弃"） */
  bound?: string;
  /** AI 创造/剧情里新编出来的物品（2026-12-19）：可被玩家在修改器里改名、换图标、写描述、定价 */
  custom?: boolean;
  /** 自定义图标（itemGlyph 的 key 或 emoji；空则用默认宝盒） */
  icon?: string;
  /** 自定义描述/作用说明 */
  description?: string;
  /** 自定义价格（文末是「两」/灵石由世界观定） */
  price?: number;
}

// ─── 物品变动记录 ─────────────────────────────────────────────

export interface ItemChange {
  // 与 game-prompts 的 OP_MAP 归一结果、game-engine.applyItemChanges /
  // reconcile.applyFrontendItemChanges 的分支**逐项对齐**（2026-11-15 补齐漏掉的 transfer/damage）
  operation:
    | "gain"      // 获得
    | "consume"   // 消耗
    | "equip"     // 装备
    | "discard"   // 丢弃
    | "unequip"   // 脱下/解下（仅清 equipped，不删物品）
    | "destroy"   // 损毁（数量递减，归零移除）
    | "transfer"  // 转手（旧主扣减、新主入账）
    | "damage"    // 受损但仍在（不移除）
    | "skip";     // 流转/出售（安全跳过，不入库）
  name: string;
  quantity?: number;
  owner?: string; // 归属者（与背包 name+owner 隔离对齐，阿游 P1）
}

// ─── 游戏选项（下一轮）─────────────────────────────────────────

export interface GameOption {
  index: number;  // 1-4
  text: string;
}

// ─── 玩家行动输入 ─────────────────────────────────────────────

import type { TownTravelRequest } from "./town-travel";

export interface GameActionInput {
  sessionId: string;
  actionType: GameActionType;
  actionText: string;       // 自定义文本 或 按钮标签
  selectedOption?: number;  // 如果选了编号选项
  selectedOptionText?: string; // 上一轮选项对应的文本（承接分支用，由引擎从 states 补全）
  /** 兼容旧版行动文字，等同普通意图，禁止直接写入世界事实 */
  declareText?: string;
  /** JEV 分流：轻回合（看一眼/挪一步）只写过场，不展开——节奏不该被小事拖慢 */
  light?: boolean;
  targetItem?: string;      // 如果用物品，目标物品名
  target?: string;          // 行动目标：本次交互针对的角色/生物/势力/物品名（目标指定，阿游 R-目标）
  /**
   * 事件裁决官已判定「此事无需投骰」（必成/必败/纯流程）。
   * 引擎据此跳过旧的关键词检定路径，避免前端跳过之后引擎又偷偷掷一次。
   */
  skipRoll?: boolean;
  /** 两段式判定：前端已掷的骰（/api/game/roll），引擎直接采用不重掷（AI 只演不判） */
  preRolled?: {
    d100: number;
    successRate: number;
    reasons?: string[];
    /** 事件裁决官理解的整件事（不是单个中间环节） */
    eventGist?: string;
    /** 这件事的现实阶段：正文本轮只推进第一段 */
    stages?: string[];
    /** 成败分别意味着什么 */
    stakes?: string;
  };
  /** 探查通道（人物卡：打量/打听/感知/追底细）——引擎据此注入「这一眼能看见什么」的硬规则 */
  inspectChannel?: "observe" | "inquire" | "sense" | "background";
  /** 玩家对**自己背包**的确定性操作：不需要模型同意，引擎先扣再让模型演绎后果 */
  worldOp?: { kind: "use" | "discard"; item: string; owner?: string };
  /** 点地图格子直接前往（位置落进存档，不是只往输入框打一行字） */
  travelTo?: string;
  /**
   * 这一趟有多远（2026-11-28）：由引擎按地点树算好，给提示词一句硬约束。
   * 形状是「出城走大半日，才到青州」这类人话，不是数字——
   * 模型需要知道"该写多长"，不需要知道"几里"。
   */
  travelNote?: string;
  /** 这一趟花几段时间（来自动作/意图牌的数据，不是引擎对世界的假设） */
  costPeriods?: number;
  /** v3.95：正文 ⇄ 城镇的出行推演（depart=前往前推演缘由/设法脱身，return=回来按最近状态与记忆承接） */
  townTravel?: TownTravelRequest;
  /** 轻量地区/场景认知（不拼入玩家输入前缀，只作为承接上文的地点感知提示） */
  scenePlace?: string;
  townScene?: boolean;
  /** 交互侧重：talk=偏向与 target 对话/互动（同源推演，旁人仍可自然介入）；缺省=自由推演 */
  interactionBias?: "talk" | "act";
}

// ─── AI 回合输出 ──────────────────────────────────────────────

export interface GameTurnOutput {
  narrative: string;        // 1-3 段叙事正文
  options: GameOption[];    // 2-4 个选项
  newEntities: GameEntity[];
  itemChanges: ItemChange[];
  plotProgress: number;     // 0-100
  wordCount: number;        // 本轮字数
}

// ─── 游戏会话上下文（组装提示词用）────────────────────────────

export interface GameSessionContext {
  bookName: string;
  chapterTitle: string;
  outline: string | null;           // 章纲原文
  existingContent: string | null;   // v0.46.58：本章已有正文（游戏从其后续接）
  characters: Array<{
    name: string;
    role: string;
    currentStatus: string;
    briefDescription: string;
    /** 好感账本现值（saga.relations；undefined=从没打过交道） */
    relationLevel?: number;
    /** 最近一次好感变化的原因（回执口径，让 AI 知道关系是怎么走到今天的） */
    relationReason?: string;
    /** 玩家自定义关系（人物卡「定义关系」，如"我的同门师妹"）——AI 必须按此演 */
    relationNote?: string;
    /** 身体状态（身体流 · 2026-12-19）：让 AI 知道此刻气血/灵力/欲念/伤势，演得出身体反应 */
    status?: { hp?: number; spirit?: number; desire?: number; injury?: string };
    /** v3.94：亲口给自己/被施加的自定规矩（暗牢调教）；正文推演里也要有意识遵守或写出违约认知 */
    customRules?: string[];
  }>;
  worldLore: Array<{
    title: string;
    content: string;
    /**
     * 触发关键词（2026-11-27）。原本只给 title/content 用于拼提示词，
     * 但 geography 条的 keys 是**作者亲手写的真地名**（临江渡/断桥/鬼市…），
     * 拿它从正文里认"此刻在哪"比从正文猜地名可靠得多。给注入用的那份可省略。
     */
    keys?: unknown;
    /** 世界书分类（15 类）。用来区分"临江渡"（地理）与"银两"（货币）——不带这个就没法安全地认地点。 */
    category?: string;
    /** 注入层级 0-4：0=正文前强效 1=指令上方 2=系统上下文常驻 3=背景触发 4=深层背景 */
    depth?: number;
  }>;
  /** 选项密度提示词档位：many 多选择 / balanced 平衡 / few 少选择 */
  choiceDensity?: "many" | "balanced" | "few";
  previousTurns: Array<{
    round: number;
    playerAction: string;
    narrative: string;
  }>;
  entities: GameEntity[];
  items: GameItem[];
  currentRound: number;
  totalWords: number;
  maxWords: number;
  plotProgress: number;
  // 叙事视点（三档，随 AI 演算自然切换玩法感）：
  // first 第一人称单一视角（第二人称「你」，只知道扮演角色所知）
  // third 第三人称小说视角（镜头跟随某角色，像读小说）
  // god   群像上帝/GM（不扮演任何人，全知多线，输入是导演编排）
  // 2026-12-01：群像制（ensemble）下这个字段存的是**生效档位**（群像+沉浸按小说演，
  // 群像+小说无跟随按上帝演）——引擎与提示词只认这一份，不再各自判。
  narrativeMode?: "first" | "third" | "god";
  /** 叙事体制：true=群像制（无固定主角，playAsName 是可空可换的镜头位） */
  ensemble?: boolean;
  playAsName?: string | null; // first/third 的镜头角色
  // 暗账（表层/真相分层，P1）：仅注入 prompt 给 AI，UI 不显示（god 模式例外：上帝本就全知）
  secretLedger?: Array<{ name: string; owner: string; truth: string; round: number }>;
  /** 世界图投影 brief（W12 · 2026-12-19）：上一轮结算后落库的此刻/在场/持有/状态/关系/证据/时间，喂给模型当现状 */
  worldStateBrief?: string;
  /** 亲密记忆段（v3.26.0）：之前发生过的亲密事件——带参与者、动作、体位、防护、尽兴与怀孕可能；引擎每轮注入 */
  intimacySection?: string;
  // R9 自由度扩展：从会话/游戏本持久态读取，注入 prompt 让 AI 围绕其创作
  causalitySeeds?: CausalitySeed[]; // 未了因果种子库（鬼谷八荒式因果链）
  declaredFacts?: DeclaredFact[];   // 玩家既定事实（FATE Core 式共享叙事权威）
  goals?: PlayerGoal[];             // 玩家自定义目标（无强制主线）
  /**
   * 叙事账本上下文（故事线 / 待收伏笔 / 已确认世界卡 / 6 阶段 / 跨章编年）。
   * 由游戏本路径从 saga.causality 信封读出并注入；非游戏本路径为空串。
   * 只有「玩家看得见 + AI 也看得见」才算协同，单做 UI 不算。
   */
  narrativeContext?: string;
  /**
   * 世界卡里的四类名字（2026-11-30 用户：「语义层获取的是世界卡信息」）。
   *
   * 语义抽取靠它认名字。**必须是全量**，不能拿 `worldLore` 顶替——
   * 那是本轮按票据筛过的子集，NPC 灭了玩家没去过、这轮又没注入的城就永远抽不出来。
   */
  cardNames?: {
    people: string[];
    places: string[];
    items: string[];
    factions: string[];
  };
  /** 主剧情召回：近期传音/聊天记忆（<=400字） */
  chatRecall?: string;
  /** 世界暗流：未了意图/赶路/赠送意愿（<=200字，可选演出素材） */
  undercurrents?: string;
  /** 心愿板（v3.39.0）：玩家想做成的事、进度、期限 */
  wishBoard?: string;
  /** 因果账（v3.39.0）：谁欠谁、谁记恨谁、到期旧账 */
  karmaBoard?: string;
  /** 暗中图谋（v3.39.0）：背地里对着主角定下、会真的执行的事 */
  plotsBoard?: string;
  /** 气运 buff（v3.39.0）：层叠的气运与来处 */
  auraBoard?: string;
  /** 关系阶 · 修罗场（v3.39.0） */
  bondBoard?: string;
  /** 声望（知名度）· 堕落（女性淫乱值）· 双修人物统计（v3.44.0） */
  reputeBoard?: string;
  /** v3.45.0：刚才与人当面相谈的近况（拉锯摘要） */
  faceBoard?: string;
/** v3.45.0 P3：在场人物的衣装与可见性 */
attireBoard?: string;
/** v3.96.0：主角个人调教规矩 + 此刻状态（最高优先级；钉在用户消息最末尾，见 personal-rules.ts） */
  personalRulesBlock?: string;
/** v3.77.0：在场人物的关系此刻（说服/囚禁/四轴/最近变化）——主叙事要接着演、也要把相处记回去 */
  relationBoard?: string;
  /** v3.82：面板行动已写入世界事实层、等待这一拍正文消费的事件（turnId=null） */
  pendingEventsBoard?: string;
  /** v3.99.0：玩家这一步的语义标签与「她对这一步会怎么接」的反应模式（不是成败判定，也不是奖励） */
  semanticBoard?: string;
  /** v3.99.0：她此刻正在做什么——自主行为信号（她自己的动作，不是等待指令） */
  autonomyBoard?: string;
/** v3.49.0 P5：银钱与物价（主币、钱囊余额、锚价表、物价系数、店铺） */
economyBoard?: string;
  /** v3.67.0：任务区（主角亲手接下的短工与悬赏、已了结的活计——正文必须认得） */
  taskBoard?: string;
  /** v3.106.0：百业志（铺面打工、铺子/斗兽场线索与赛程——正文必须认得，空板不出字） */
  townLifeBoard?: string;
  /** 世界舆论与传闻自运行看板（供 NPC 谈资与防泄密） */
  rumorBoard?: string;
  /** v3.109.0：庭院近况（竹影小院、同住的人、主角此刻气血/心境/体力、院里待办支线——未接房契时为空） */
  courtyardBoard?: string;
  /** v3.82.0：世界态度与在场者信息差（只演氛围，不播数值；未送达的不能提前知道） */
  consequenceBoard?: string;
  /** v3.102.0：在场核心 NPC 的长期传记与最近个人经历（写了就要读） */
  npcMemoryBoard?: string;
  /** 内部复用快照：避免同一回合多次查同一张 GameSaga */
  _sagaSnap?: Record<string, any>;
  /** 势力与身份（v3.39.0） */
  factionsBoard?: string;
  /** 此刻：时间 / 位置 / 刚被确定性用掉的物品。三件都是逻辑事，不是世界常识 */
  worldNow?: {    clock: string;
    place: string;
    known: string[];
    usedItems: string[];
    /**
     * 当前这地方现在什么样（2026-11-30 语义层写的一句话）。
     *
     * 空 = 没变过，一个字都不加。有值就必须写进提示词——
     * 否则「渡口只剩焦木」进了库却没人读，世界照样是集市（静默失效）。
     */
    placeMood?: string;
  };
  /**
   * 世界**已经发生过**的事（不是预言），已按玩家知情度过滤：亲历 / 此处所见 / 听说。
   * 空串 = 玩家对这个世界一无所知——那就一个字都不许凭空写出来。
   * 2026-11-17 用户定调：宗门被屠光了，玩家走到那儿，正文不许还写香火鼎盛。
   */
  worldFacts?: string;
  /**
   * 天下事 + 天机（2026-12-31，已渲染的纯文本块）：
   * 可见的事件弧（长期事件 / 资源渠道）当世界背景；隐藏的随机事件只提醒推演者，
   * 任何人物都不知情。空串 = 天下无事，整段不出现。
   */
  fateBoard?: string;
  /**
   * 往期章纲（2026-11-30 · 长期记忆，最高权重）。
   *
   * 每一章收束时写的"这一章实际发生了什么"，全量按章序排列。
   * 用户口径：「填表没有的，总结章纲，每章长期记忆就有了」「长期记忆最高权重」——
   * 所以它进提示词最前面，抬头是"已经发生的事实"，末尾钉一句不许矛盾。
   * 空串 = 第一章，整段不出现。
   */
  memorySection?: string;
  /**
   * 玩家自己记下的经历（2026-11-30）。
   *
   * 和 memorySection 的分工：那是客观台账（所有人共用的"发生了什么"），
   * 这是**他亲手写的那一条**（第一人称、带他的口气）。人物卡里也看得见同一份。
   */
  playerExpSection?: string;
  /** 章序元数据，供结算时的 syncRound 记编年 / 算阶段（避免重复查库） */
  sagaMeta?: {
    /** 叙事内部统一使用 0 基章序：数据库第 1 章在这里是 0。 */
    chapterIndex: number;
    chapterTitle: string;
    totalChapters: number;
    worldTime?: string;
  };
}

// ─── 游戏会话摘要（返回给前端）────────────────────────────────

export interface GameSessionSummary {
  id: string;
  projectId: string | null;
  nodeId: string | null;
  /** 游戏本（Saga）关联：node 会话为 null */
  sagaId?: string | null;
  sagaChapterId?: string | null;
  status: string;
  currentRound: number;
  totalWords: number;
  maxWords: number;
  plotProgress: number;
  entities: GameEntity[];
  items: GameItem[];
  lastOptions: GameOption[];
  allNarrative: string;     // 全部累积正文
  /** 真实世界时钟 / 地点账（放在摘要顶层，前端刷新后不用再猜） */
  clock?: WorldClock;
  places?: PlaceState;
  turns: Array<{
    round: number;
    playerAction: string;
    narrative: string;
    options: GameOption[];
    /** 尝试律回执（extensions.attempts 按轮次恢复，刷新后仍可见） */
    attemptLabel?: string;
    attemptNote?: string;
    attemptHint?: string;
    inspectBrief?: string;
    /** 后果三行：你 / 世 / 时（无变化的行不出现） */
    youLines?: string[];
    worldLines?: string[];
    /** 「与此同时」：本轮世界自己长出来的一件事（正文后一行旁白） */
    worldBeat?: string[];
    timeLine?: string;
  }>;
}

// ─── R9 自由度扩展：因果链 / 声明事实 / 玩家目标 ──────────────

/** 因果类型（与提示词 CAUSE|类型|相关实体|描述 白名单对齐） */
export type CausalityType = "善缘" | "仇怨" | "羁绊" | "因果" | "誓言";

/** 因果种子：玩家某个行动埋下的"因"，后续在合适时机自然回响（鬼谷八荒式"无限可能"引擎） */
export interface CausalitySeed {
  id: string;
  type: CausalityType;
  subject: string;   // 相关实体（人物/势力/地点）—— 因涉及谁
  description: string; // 因的描述（埋下时的情形）
  plantedRound: number; // 埋下轮次
  triggered: boolean;   // 是否已兑现（回响）
  triggeredRound?: number;
  /**
   * 归到哪条故事线（2026-11-29）。
   * 用户原话：「因果伏笔本身就可能是一条线的一个契机」——所以一颗因可以开成一条线，
   * 也可以事后挂到某条已有的线上。空 = 还没归线（工作台把它列在「还没归线的」）。
   */
  lineId?: string;
  /**
   * 这颗因是被谁标成"已了"的（2026-11-29）。
   * engine = 正文里确定性命中；player = 玩家在工作台手动点。
   * 分开记的原因：手标可以不演就销账，事后要能看出哪些账是这么销的。
   */
  triggeredBy?: "engine" | "player";
}

/** 玩家声明事实：玩家用"作者权"直接声明一个世界既定事实（FATE Core 式"declare a story detail"） */
export interface DeclaredFact {
  id: string;
  text: string;       // 声明的事实文本
  declaredRound: number;
}

/** 玩家自定义目标：无强制主线，玩家自定追求，AI 围绕其生成机会但不强行完成 */
export interface PlayerGoal {
  id: string;
  text: string;
  createdRound: number;
  done?: boolean;
}
