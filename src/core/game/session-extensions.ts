/**
 * 游戏会话扩展态（R9 自由度扩展）—— 纯函数，零运行时依赖
 *
 * 为什么单独一层：
 *   `GameSession.extensions` 是一个 Json 列，里面装着三样跨轮持久的东西——
 *   因果种子（未了的因）、玩家声明事实（作者权）、玩家目标（无强制主线）。
 *   它由数据库读回，可能是 null、可能是旧版本写的、也可能被手工改坏。
 *   若直接在引擎里 `JSON.parse(session.extensions as string)`，
 *   一条脏数据就能让整局游戏打不开——这是"存档能开"的底线问题。
 *
 * 所以这里做三件事，全部可单测：
 *   1. 容错解析：任何形态的输入都返回结构合法的三数组，绝不抛错；
 *   2. 逐条校验：缺字段/类型不对的条目丢弃，不污染提示词；
 *   3. 体量封顶：提示词是有限预算，因果种子最多 40 条、事实 30 条、目标 20 条，
 *      超出时保留"未兑现/较早"的部分（新的因更可能被兑现，旧事实更该被记住）。
 */

import {readOrders} from "./orders";
import {normalizeOrderPrep} from "./order-guard";
import type { CausalitySeed, CausalityType, DeclaredFact, PlayerGoal } from "./types";
import type { TurnReceipt } from "./turn-receipt";
import { normalizeOffscreenConfig, normalizeOffscreenScenes, type OffscreenConfig, type OffscreenScene } from "./offscreen-scene";
import type { FamilyLedger } from "./narrative/types";
import { CAUSALITY_TYPES } from "./causality-ledger";
import { isGameStyleEmpty, normalizeGameStyle } from "./style-channels";
import { readBook, type CommissionBook } from "./commission-book";
import { readPacts, type PactBook } from "./pact-ledger";
import { readPactNews, type PactNews } from "./pact-news";
import { migrateLegacyClock, normalizeClock, type WorldClock } from "./world-clock";
import { normalizeAssets, type PlaceAsset } from "./world-places";
import { normalizePlaces, type PlaceState } from "./place-ledger";
import { normalizeFacts, type WorldFact } from "./world-facts";
import { readArcs, normalizeHeavenSecret, type WorldArc, type HeavenSecret } from "./world-arcs";
import { normalizeExploreMap, type ExploreMapState } from "./explore-map";
import { normalizeWorldEvents, type WorldEvent } from "./world-events";
import { EMPTY_SIM, type WorldSimState } from "./world-sim";
import { normalizeThreads, normalizePendingInbound, type RemoteThread, type PendingInboundMsg } from "./world-inbox";
import {
  normalizeBudget, type AgentBudget, type NpcAgenda, AGENDA_KINDS,
} from "./world-agents";
import { normalizeActions, type PendingAction } from "./world-actions";
import { normalizeLinks, type ContactLink } from "./world-contacts";
import { normalizeMarks, type WorldMark } from "./npc-marks";
import { normalizeMemos, type ChatMemo } from "./world-chat";
import { normalizeDrives, type SocialDrive } from "./world-drive";
import { normalizeSocialLog, type SocialLogEntry } from "./world-social";
import { normalizeNpcEvents, type NpcEvent } from "./world-memory";
import { normalizePromises, type ChatPromise } from "./world-promise";
import { normalizeHeard, type HeardEntry } from "./world-heard";
import { normalizeMoods, type MoodState } from "./chat-delta";
import type { UndercurrentIntent } from "./world-chat-recall";
import { normalizeOffers, type PendingOffer } from "./world-offer";
import { normalizeRumors, type ItemRumor } from "./world-rumor";
import { normalizeInteractScenes, type InteractScene } from "./world-interact";
import { normalizeIntimacyRecords, type IntimacyRecord } from "./intimacy-memory";
import { normalizeAcquaintances, type AcquaintanceEdge } from "./world-acquaintance";
import { normalizeChatMemory, type ChatMemoryItem } from "./world-chat-memory";
import { normalizeWorldWishes,type WorldWish } from "./world-wish-data";
import { normalizeWishes, type Wish } from "./wish-board";
import { normalizePlots, type NpcPlot } from "./world-plots";
import { normalizeReputeBook, type ReputeBook } from "./reputation";
import { normalizeKarmaSettled } from "./karma-ledger";
import { normalizeAuraBuffs, type AuraBuff } from "./aura-buffs";
import { normalizeMyFactions, type MyFaction } from "./world-factions";
import { normalizeFactionLore, type FactionLore } from "./faction-lore";
import { normalizeFaceTalk, type FaceInteraction } from "./face-talk";
import { normalizePromptOverrides, type PromptOverrides } from "./prompt-studio";
import { normalizeEconomy, type EconomyState } from "./economy";
import { normalizeMarketState, type MarketState } from "./market-ledger";
import { normalizeVerbState, type VerbState } from "./verb-core";
import { normalizeTaskState, type TaskState } from "./task-core";
import { normalizeConsequenceState, type ConsequenceState } from "./consequence-state";
import { normalizeJourney, type JourneyState } from "./scene-coherence";
import { normalizeTradeContracts, normalizeShopBuffs, normalizeNpcBiases, type TradeContract, type ShopBuff, type NpcBiasEntry } from "./world-status";
import { normalizeShopRegistry, type ManagedShopId, type ShopEntry } from "./shop-registry";
import { normalizeBlackMarketShop, type BlackMarketShopState } from "./black-market-shop";
import { normalizePartyMembers, normalizePartyBuffs, type PartyBuff } from "./town-gameplay";
import { normalizeArenaState, type ArenaState } from "./arena";
import { normalizeCourtyardState, type CourtyardState } from "./courtyard";
import { readFieldStories, type FieldStories } from "./field-stories";
import { readIntel, type Intel } from "./world-intelligence";
import { normalizeRainAuction, type RainAuctionState } from "./rain-auction";
import { readCaravan, type Caravan } from "./caravan-ledger";
import { readTidings, type Network } from "./tidings-network";
import { normalizeBrothelState, type BrothelState } from "./brothel";
import { normalizeTownLifeState, type TownLifeState } from "./town-life";
import { normalizeCustodyMap, type CustodyState } from "./custody";
import { normalizeCultivationState, type CultivationState } from "./seclusion-cultivation";
import { normalizeWorldAutoState, type WorldAutoState } from "./world-auto-events";

/** 上一次闭关/跳日的记录（v3.39.0）：给界面与下一次开场一个「归来清单」 */
export interface SeclusionRecord {
  at: string;
  years: number;
  kind: "completed" | "interrupted" | "died";
  reason: string;
  diary: string[];
  newDay: number;
}

/**
 * 扩展态（与 schema.prisma 里 GameSession.extensions 的注释一一对应）
 *
 * 前三项是 R9 三件套；后四项是 2026-11-15 世界层：真实时钟 / 地点账 / 世界回声 /
 * 逐轮回执。**全部可选**，因为老存档里没有这些键——`emptyExtensions()` 仍只返回三件套，
 * 老测试与老存档都不受影响；新键只在确实存在时才被读写。
 */
import { visitState } from "./town-visit";
import { normalizeBankVault, type BankVault } from "./bank-vault";
import { normalizeJustice, type JusticeState } from "./justice";
import { normalizeRumorMill, type RumorMillState } from "./rumor-engine";
function savedBag(input:unknown):Record<string,number>{
 return Object.fromEntries(Object.entries(input&&typeof input==="object"?input:{}).filter(([k,v])=>k.length<=100&&Number.isSafeInteger(v)&&Number(v)>0).slice(0,1000));
}
type RoundSnapshot = {
  clock?: WorldClock;
  places?: PlaceState;
  family?: FamilyLedger;
  boonUndo?: import("./boon-history").BoonUndo;
  wishUndo?: import("./world-wish-data").WishUndo;
  economyBefore?: EconomyState | null;
  tradeEvents?: string[];
  treasureBefore?: WorldAutoState;
  assetsBefore?: PlaceAsset[];
  talksBefore?: FaceInteraction[];
};

export interface GameExtensions {
  workshops?: import("./workshop").WorkshopBook;
  townVisit?: ReturnType<typeof visitState>;
  townBag?: Record<string,number>;
  bedrooms?: Record<string,import('./bedroom').RoomLog>;
  /** 栖云酒楼柜房（原钱庄）的存票与定期账 */
  bankVault?: BankVault;
  /** 巡守卫所：立案/通缉/公堂/服刑/赎刑/死刑账 */
  justice?: JusticeState;
  /** 世界舆论与传闻自运行账（采花大盗风声 / 官府联合宣讲） */
  rumorMill?: RumorMillState;
  townProps?: string[];
  /** 未了因果种子库（鬼谷八荒式：种下的因，后面结果） */
  causality: CausalitySeed[];
  /** 玩家声明事实（FATE Core 式共享叙事权威） */
  declaredFacts: DeclaredFact[];
  /** 玩家自定义目标（无强制主线） */
  goals: PlayerGoal[];
  /** v3.80.0 跑团桌面：每回合的戏外回执（按轮次字典，判定/关系 Δ/物品/时钟），零迁移、刷新可回装 */
  turnReceipts?: Record<string, TurnReceipt>;
  /** 幕后戏随幕保存个人记忆，主角不会自动知情 */
  offscreenScenes?: OffscreenScene[];
  /** 幕后配置：大事开关、默认倾向与常驻引导词 */
  offscreenConfig?: OffscreenConfig;
  /** P0 无上限模式：上次后台阶段总结时的字数水位（防重复触发） */
  lastRollingSummaryWords?: number;
  /** 真实世界时钟（第几日 · 晨/午/暮/夜） */
  clock?: WorldClock;
  /** 地点账：此刻在哪、已知可去哪些、去过几次 */
  places?: PlaceState;
  /** 太吾式格子探索地图（v3.32.0）：外部大地图 + 层层嵌套的内部地图，按世界观推演扩展新区域 */
  exploreMap?: ExploreMapState;
  /**
   * 地点资产（P3，2026-11-23）：这里有什么、探到第几段、谁占了它。
   * 与 `places` 分开：`places` 是"去过哪"的流水，这一栏是"那地方本身"——
   * 合成一栏的话，玩家每次移动都要搬一次资产，迟早搬丢。
   */
  placeAssets?: PlaceAsset[];
  /** 最近的「世」行（给提示词一点世界记忆，上限 20 条） */
  worldLog?: string[];
  /**
   * 世界标记（2026-11-27）：通缉 / 禁入 / 挂账——NPC 图谋兑现之后落到世界上的东西。
   * 它**默认静默**：玩家不走运走不到那个地方，就永远不知道有人给他挂了赏格。
   */
  worldMarks?: WorldMark[];
  /** 按轮次存的回执（attempts[round] = { attemptLabel, ..., youLines, worldLines, timeLine }） */
  attempts?: Record<string, Record<string, unknown>>;
  /** 亲密记忆（v3.26.0）：真的发生过的亲密事件，带参与者、动作、体位、防护、尽兴与怀孕可能；后续每轮注入提示词 */
  intimacy?: IntimacyRecord[];
  /**
   * 每轮一份世界层快照，专供「撤回」真回退。
   * 没有它的话，删掉 gameState 只能回滚正文与背包，时钟/地点却停在未来——
   * 玩家撤回一轮，书口还显示「第三日 · 暮」，就是记忆里挂账的那条假撤销。
   */
  worldHistory?: Record<string, RoundSnapshot>;
  /**
   * 世界事件簿：推演出来、**已经成真**的世界事实（notable 及以上）。
   * 2026-11-17 用户定调：推演的不是预言。宗门被屠光了，玩家走到那儿，正文必须知道。
   * 不落这一栏，世界就只是面板上的一句"刷新即逝"——真到了那地方，模型还是一无所知。
   */
  worldEvents?: WorldEvent[];
  /**
   * 推演拍面：世界自己的状态（意图 / 后果队列 / 关系衰减）。
   * 落库之后，世界才会在玩家不看的那些轮里继续长大。
   */
  sim?: WorldSimState;
  /** 自动推演节奏：每 N 轮走一拍；0 或缺失 = 关闭。默认由引擎按 6 轮（约一月）走。 */
  tickEveryRounds?: number;
  /**
   * 往来线程：私聊 / 群聊的会话账本（含「等待推进」状态）。
   * 2026-11-17 用户定调：NPC 也该有自己的面板——能发能收，但一回合只推进一件事。
   * 不落这一栏，玩家发出去的话刷新就没了，所谓"等他回"只是画在界面上。
   */
  threads?: RemoteThread[];
  /**
   * NPC 议程：他这一回合想做什么（约见/图谋/送礼…）与「为什么」。
   * 落库之后才有「世界自己长」的连续性；压在 hold 里的也不算丢，下回合还有机会。
   */
  agendas?: NpcAgenda[];
  /** 行动配额：每回合能推进几件（默认 1 人 1 件 / 全场 3 件 / 同类 1 件） */
  agentBudget?: AgentBudget;
  /**
   * 正在做的事：杀人、偷东西、送信这类要花时间的行动。
   * 定调（2026-11-17）：「做事情需要时间，不能虚空成功」——
   * 一条 action 在这里躺到 dueRound 才可能出结果，绝不会点了就成。
   */
  actions?: PendingAction[];
  /**
   * 传音关系（聊天系统的好友链）。定调 2026-11-17：
   * 「人与人需要加上传音符聊天才能互相聊天，npc 也是」——
   * 单向递帖不算通，只有 accepted 才能互发消息。
   */
  links?: ContactLink[];
  /**
   * 聊天记忆：谁记住了「跟谁谈过什么、结果如何」。
   * 用户原话：「人物要记得聊天记录，聊出来的事情当个事记住」。
   */
  chatMemos?: ChatMemo[];
  /** 每个会话读到第几轮（未读点的唯一依据） */
  chatRead?: Record<string, number>;
  /**
   * NPC 的社会动机：他这一回合想对谁调用哪个交互函数、为什么（`world-drive`）。
   * 落库之后才有「他一直在惦记某件事」的连续性；压住的（hold）也不算丢，下回合还有机会。
   */
  drives?: SocialDrive[];
  /**
   * 交互流水：玩家与 NPC 走同一批函数，也就落在同一份账上（`world-social`）。
   * 定了 2026-11-17 夜：「所有角色均通过同一交互页面和交互函数」——
   * 两本账会立刻分叉（面板上一套、正文里一套），所以只留这一本。
   */
  socialLog?: SocialLogEntry[];
  /**
   * 玩家自定义的「说话方式 / 叙事语气」提示词（2026-11-21）。
   * 用户原话：「说话方式等提示词可给玩家自定义（默认是我们的默认提示词+那个人的人设）」。
   * 空＝完全用默认；写了就追加到默认之后，角色人设始终在、不被覆盖。
   */
  voicePrompt?: string;
  /**
   * 攻防文风（2026-12-11）：四条通道各一段自定义笔法。
   *
   * 与 voicePrompt 的分工：voicePrompt 管「怎么说话」，这里管「怎么描写」——
   * 战斗推演走的是独立链路（/api/game/battle），voicePrompt 到不了那里，
   * 所以攻/防两段必须单独存、单独注入，否则界面上设了等于没设。
   * 形状：{ narrative?: string; attack?: string; defense?: string; dialogue?: string }
   */
  gameStyle?: Record<string, string>;
  /**
   * NPC 经历流（2026-11-23）：他经历过什么、谁对谁做了什么、谁知道。
   *
   * 与 chatMemos 的分工（别混）：
   *   chatMemos = 他跟玩家谈过什么（一句话结论，进世界事实）
   *   npcEvents = 他自己经历过什么（客观记录，进人物卡「记忆」时间线）
   *
   * 事件驱动而非查询驱动：伤害/赠礼/爽约**发生时**就写，不等他提起。
   */
  npcEvents?: NpcEvent[];
  /**
   * 约定账（2026-11-23 P1）：谁应下了什么、第几轮前该兑现、兑现了没有。
   *
   * 为什么单独一栏而不塞进 npcEvents：经历是「已经发生的事」，约定是「还没发生的事」。
   * 混在一起会让"他记得"变成"他经历过"，到期核验也就没法做了。
   */
  promises?: ChatPromise[];
  /**
   * 此刻的心情（P1）：主观态，允许被说服、被激怒；过 `MOOD_DECAY_ROUNDS` 轮自动淡掉。
   * 不写人物卡的 `status.mood`——那一栏是玩家手写的设定，引擎态不该覆盖它。
   */
  moods?: MoodState[];
  /**
   * 听闻录（P1）：只在别人嘴里出现过的人（"听说卡"）。
   * 与人物卡分开：一次提及就建卡，名录三天就刷满（准入仍由玩家点头）。
   */
  heard?: HeardEntry[];
  /**
   * 表装不下的语义变更（2026-11-30）。
   *
   * 用户口径：「每次 LLM 生成完总结提取，能填表的填表，**填表没有的总结章纲**」。
   * 语义层算出「某人心里那点转变」「城里的人开始不信官府」这类事，
   * 人/地/物/势四个容器都装不进——`applySemanticChanges` 把它交出来（overflow），
   * 若没人接就永远消失：那句话从没发生过。
   *
   * 所以这一栏是那段缺口：抽取当场落库，收束写章纲时读出来并进纪要。
   * 上限 30 条，一章的量级够用；跨章不继承（章纲已经把它记住了）。
   */
  overflow?: OverflowChange[];
  /** 第 2 期：世界暗流意图账（仅进主回合参考，老存档无此键） */
  undercurrents?: UndercurrentIntent[];
  /** 第 5 期：赠送意图账（绝不直接改背包，正文交付后才置 fulfilled） */
  offers?: PendingOffer[];
  /** 第 6 期：物品传闻账（whisper -> established） */
  itemRumors?: ItemRumor[];
  /** 第 6 期：本章已升格传闻计数（安全阀 cap 2，跨章清零） */
  rumorPromotedChapter?: number;
  /** 懒生成待读主动消息队列（亮红点，点开才由 LLM 现写人话） */
  pendingInbound?: PendingInboundMsg[];
  /** LLM 推演互动场次（2026-12-08） */
  interactScenes?: InteractScene[];
  /**
   * 相识账（v3.38.0）：见过、共处过、有过来往才算相识——不是名册上有名字就认识。
   * 读的时候还会与 threads / npcEvents / links / 开局快照等证据合并，这里存的是见过的底账。
   */
  acquaintances?: AcquaintanceEdge[];
  /**
   * 传音 · 个人短期记忆（v3.38.0）：每条传音按分量记进双方各自的短期记忆；
   * 同一条线累积够分量（谈长了）才落成 NpcEvent（notable）——那才算长期记忆的原料。
   */
  chatMemory?: ChatMemoryItem[];
  /** 心愿板（v3.39.0）：玩家立的愿、里程碑与期限 */
  wishes?: Wish[];
  worldWishes?: WorldWish[];
  /** 暗中图谋账（v3.39.0）：NPC 背地里定下、会真的执行的事 */
  plots?: NpcPlot[];
  /** v3.44.0：声望（知名度）/ 堕落（女性淫乱值）/ 双修人物统计 */
  repute?: ReputeBook;
  /** 因果账上手标的覆盖状态（v3.39.0）：id → open/settled/broken/festering */
  karmaSettled?: Record<string, string>;
  /** 气运 buff（v3.39.0）：同名叠加层数、会淡 */
  auraBuffs?: AuraBuff[];
  /** 主角的势力身份（v3.39.0）：加入的势力、贡献、位阶 */
  factions?: MyFaction[];
  /** 上一次闭关/跳日的记录 */
  seclusion?: SeclusionRecord;
  /** 包 3：洞府每月硬锁 + 秘籍参悟冷却 + 已悟本事 */
  cultivationState?: CultivationState;
  /** 包 3：世界月度离线自演 + 守关活角色卡 + 目击传播链 */
  worldAutoEvents?: WorldAutoState;
  /** 势力认知卡（v3.41.0）：玩家对各个势力的了解（自称、外人眼里、门规、见闻）与投帖记录 */
  factionLore?: FactionLore[];
  /** 当面交互 · 拉锯（v3.45.0）：面对面的多轮谈话（不进传音、不占正文轮次），只留最近若干场 */
  faceTalk?: FaceInteraction[];
  /** 经济账（v3.49.0 P5）：单主货币钱包 + 物价系数 + 行商店铺账 */
  economy?: EconomyState;
  /** 只保留最近的交易凭据，独立于跨章继承的经济账。 */
  tradeReceipts?: Array<{ round?:number; id: string; signature: string; reply: Record<string, unknown> }>;
  /** 市道（v3.62.0）：开市年景、公开行情 H、暗处市面温度与财富锚点 */
  market?: MarketState;
  /** 通用交互（v3.62.0）：渐进阶段、交互次数、对每个人的信任、独处状态与世界事实 */
  verbs?: VerbState;
  /** 任务区（v3.67.0）：悬赏与短工——谈价中的草稿、手上待动身/进行中的事、已了结的活计 */
  tasks?: TaskState;
  commissions?: CommissionBook;
  pacts?: PactBook;
  pactNews?: PactNews;
  /** 换榜只计当前局的轮次，开新章不继承。 */
  taskRefresh?: { round: number; count: number; seed: number };
  /** v3.82.0：不可逆后果层（越界累积 / 信念传播 / 地牢附属记录），跨章保留。 */
  consequences?: ConsequenceState;
  /** v3.88.0：多段赶路状态机（远行未抵达时绝不瞬移改写 places.current） */
  journey?: JourneyState;
  /**
   * v3.92.0（P2 修复）：商铺/任务谈妥的约定与店长优惠。
   * 以前 town/tasks 路由写了这两个键，但 parse/serialize 白名单没登记，读回即丢；
   * 统一约定账本的前提下必须先让它们真正在 extensions 里往返。
   */
  tradeContracts?: TradeContract[];
  shopBuffs?: ShopBuff[];
  /** P2：统一店铺归属/掌柜账本（此前未进白名单会被 mergeExtensions 静默丢掉） */
  shopRegistry?: Record<ManagedShopId, ShopEntry>;
  blackMarketShop?: BlackMarketShopState;
  /** P2：带当事人作用域的持久偏见/印象（跨换装保留，可化解） */
  npcBiases?: NpcBiasEntry[];
  /** 提示词工坊（v3.51.0）：玩家改过的固化提示词（只存与默认不同的那几条，跨章携带） */
  promptOverrides?: PromptOverrides;
  /** 城镇同行队友（v3.104.0 补白名单：此前写了进库、读回被丢，邀人入队等于白点） */
  partyMembers?: string[];
  /** 城镇战斗增益（茶饮等，v3.104.0 补白名单） */
  partyBuffs?: PartyBuff[];
  /** 地下竞技场：当前场次 + 押注 + 动态排行榜（v3.104.0 补白名单，此前读回即丢） */
  battleMemory?: import("./battle-exchange").BattleMemory;
  arena?: ArenaState;
  /** 庭院：交接/房间/住客/随机支线（v3.104.0） */
  courtyard?: CourtyardState;
  /** 听雨楼（v3.105.0 · M1）：进出、分区与名册/项目/班表/账本；老存档未写过时不生成 */
  fieldStories?: FieldStories;
  worldIntel?: Intel[];
  /** 世界事实簿（2026-12-31）：一账，谁在何时知道什么 */
  worldFacts?: WorldFact[];
  /** 故事弧（2026-12-31）：长期事件 / 长期资源渠道 / 随机事件 */
  worldArcs?: WorldArc[];
  /** 底层天机（2026-12-31 智展开）：牵动所有大事的暗线，只给推演者，不下发玩家 */
  heavenSecret?: HeavenSecret;
  /** 只留在服务端，客户端从在场人物中取实际听见的词句。 */
  tidings?: Network;
  orders?: import("./orders").Order[];
  orderPrep?: import("./order-guard").Preparation;
  caravan?: Caravan;
  rainAuction?: RainAuctionState;
  brothel?: BrothelState;
  /** 百业志（v3.106.0 · M1）：八间铺面与斗兽场的口碑/人气/赛程/打工/线索；老存档未写过时不生成 */
  townLife?: TownLifeState;
  /**
   * 关押生活账（v3.105.0）：入押方式 / 锁住·看守·自愿 / 饱食 / 身体 / 看守 / 逃跑记录。
   * 唯一「在押」事实仍是人物卡 relationState.imprisoned；这里只是生活与逃跑判定的数据底盘。
   */
  custody?: Record<string, CustodyState>;
}

/** 装不进表的一条变更。只留读回提示词要用的四样，不带证据（章纲按摘要说话） */
export interface OverflowChange {
  round: number;
  kind: string;
  who: string;
  field: string;
  to: string;
}

/** 上限：提示词预算，不是数据库限制 */
export const EXT_CAPS = {
  causality: 40,
  declaredFacts: 30,
  goals: 20,
  /** 往来线程上限：40 条够一个人物关系网用，再多面板也读不过来 */
  threads: 40,
  /** 议程上限：只在「想说/想做」的那批人，不做全员排队 */
  agendas: 24,
  /** 表外变更上限：一章攒下来的量级，再多说明抽取在乱写 */
  overflow: 30,
  offers: 12,
  itemRumors: 12,
} as const;

export const EMPTY_EXTENSIONS: GameExtensions = {
  causality: [],
  declaredFacts: [],
  goals: [],
};

/** 空扩展态（每次返回新对象，避免调用方改到共享常量） */
export function emptyExtensions(): GameExtensions {
  return { causality: [], declaredFacts: [], goals: [] };
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function toStr(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function toInt(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

/** 单条因果种子校验（对外导出，便于测试逐条断言） */
export function normalizeSeed(raw: unknown): CausalitySeed | null {
  if (!isObj(raw)) return null;
  const subject = toStr(raw.subject, 120);
  const description = toStr(raw.description, 300);
  if (!subject || !description) return null;
  const type = (CAUSALITY_TYPES as string[]).includes(String(raw.type))
    ? (raw.type as CausalityType)
    : "因果";
  const id = toStr(raw.id, 80) || `cs_${toInt(raw.plantedRound, 0)}_${subject}`;
  return {
    id,
    type,
    subject,
    description,
    plantedRound: toInt(raw.plantedRound, 0),
    triggered: raw.triggered === true,
    ...(raw.triggered === true ? { triggeredRound: toInt(raw.triggeredRound, 0) } : {}),
  };
}

/** 单条声明事实校验 */
export function normalizeFact(raw: unknown): DeclaredFact | null {
  if (!isObj(raw)) return null;
  const text = toStr(raw.text, 200);
  if (text.length < 2) return null;
  return {
    id: toStr(raw.id, 80) || `df_${toInt(raw.declaredRound, 0)}_${text.slice(0, 12)}`,
    text,
    declaredRound: toInt(raw.declaredRound, 0),
  };
}

/** 单条玩家目标校验 */
export function normalizeGoal(raw: unknown): PlayerGoal | null {
  if (!isObj(raw)) return null;
  const text = toStr(raw.text, 200);
  if (!text) return null;
  return {
    id: toStr(raw.id, 80) || `g_${toInt(raw.createdRound, 0)}_${text.slice(0, 12)}`,
    text,
    createdRound: toInt(raw.createdRound, 0),
    ...(raw.done === true ? { done: true } : {}),
  };
}

function dedupeBy<T>(items: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const it of items) {
    const k = key(it);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(it);
  }
  return out;
}

/**
 * 把数据库里的任意值解析成扩展态。
 * 入参可为：null / JSON 字符串 / 已解析对象 / 坏 JSON / 数组。
 * 任何情况下都返回结构合法的对象，绝不抛错。
 */
export function parseExtensions(raw: unknown): GameExtensions {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return emptyExtensions();
    }
  }
  if (!isObj(obj)) return emptyExtensions();

  const causality = dedupeBy(
    asArray((obj as any).causality).map(normalizeSeed).filter((s): s is CausalitySeed => !!s),
    (s) => s.id
  )
    // 超上限时优先保留未兑现的（它们还要在后续兑现），其次保留较新的
    .sort((a, b) => Number(a.triggered) - Number(b.triggered) || b.plantedRound - a.plantedRound)
    .slice(0, EXT_CAPS.causality)
    // 落库顺序按种下轮次升序，读起来像一条时间线
    .sort((a, b) => a.plantedRound - b.plantedRound);

  const declaredFacts = dedupeBy(
    asArray((obj as any).declaredFacts).map(normalizeFact).filter((f): f is DeclaredFact => !!f),
    (f) => f.id
  )
    .sort((a, b) => a.declaredRound - b.declaredRound)
    .slice(-EXT_CAPS.declaredFacts);

  const goals = dedupeBy(
    asArray((obj as any).goals).map(normalizeGoal).filter((g): g is PlayerGoal => !!g),
    (g) => g.id
  )
    .sort((a, b) => a.createdRound - b.createdRound)
    .slice(-EXT_CAPS.goals);

  const out: GameExtensions = { causality, declaredFacts, goals };
  // 世界层四键：老存档没有就完全不带，保证 parseExtensions(null) === emptyExtensions()
  if (Object.prototype.hasOwnProperty.call(obj, "clock")) out.clock = migrateLegacyClock((obj as any).clock);
  if (Object.prototype.hasOwnProperty.call(obj, "places")) out.places = normalizePlaces((obj as any).places);
  if (Object.prototype.hasOwnProperty.call(obj, "exploreMap")) {
    const em = normalizeExploreMap((obj as any).exploreMap);
    if (em) out.exploreMap = em;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "placeAssets")) out.placeAssets = normalizeAssets((obj as any).placeAssets);
  if (Object.prototype.hasOwnProperty.call(obj, "worldLog")) out.worldLog = normalizeWorldLog((obj as any).worldLog);
  if (Object.prototype.hasOwnProperty.call(obj, "worldMarks")) out.worldMarks = normalizeMarks((obj as any).worldMarks);
  if (Object.prototype.hasOwnProperty.call(obj, "attempts")) out.attempts = normalizeAttempts((obj as any).attempts);
  if (Object.prototype.hasOwnProperty.call(obj, "lastRollingSummaryWords")) {
    const lw = Number((obj as any).lastRollingSummaryWords);
    if (Number.isFinite(lw) && lw >= 0) out.lastRollingSummaryWords = Math.trunc(lw);
  }
  // v3.80.0：回合回执字典（只收普通对象；留最近 200 轮）
  if (Object.prototype.hasOwnProperty.call(obj, "turnReceipts")) {
    const tr = (obj as any).turnReceipts;
    if (tr && typeof tr === "object" && !Array.isArray(tr)) {
      const receipts: Record<string, TurnReceipt> = {};
      for (const k of Object.keys(tr).sort((a, b) => Number(b) - Number(a)).slice(0, 200)) {
        const v = tr[k];
        if (v && typeof v === "object") receipts[k] = v as TurnReceipt;
      }
      if (Object.keys(receipts).length) out.turnReceipts = receipts;
    }
  }
  if (Object.prototype.hasOwnProperty.call(obj, "offscreenScenes")) {
    const osc = normalizeOffscreenScenes((obj as any).offscreenScenes);
    if (osc.length) out.offscreenScenes = osc;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "offscreenConfig")) {
    out.offscreenConfig = normalizeOffscreenConfig((obj as any).offscreenConfig);
  }
  if (Array.isArray((obj as any).intimacy)) {
    const recs = normalizeIntimacyRecords((obj as any).intimacy);
    if (recs.length) out.intimacy = recs;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "worldHistory")) out.worldHistory = normalizeWorldHistory((obj as any).worldHistory);
  if (Object.prototype.hasOwnProperty.call(obj, "worldEvents")) out.worldEvents = normalizeWorldEvents((obj as any).worldEvents);
  if (Object.prototype.hasOwnProperty.call(obj, "sim")) out.sim = normalizeSim((obj as any).sim);
  if (Object.prototype.hasOwnProperty.call(obj, "tickEveryRounds")) {
    const n = toInt((obj as any).tickEveryRounds, 0);
    out.tickEveryRounds = n >= 0 ? Math.min(120, n) : 0;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "threads")) out.threads = normalizeThreads((obj as any).threads).slice(-EXT_CAPS.threads);
  if (Object.prototype.hasOwnProperty.call(obj, "agendas")) out.agendas = normalizeAgendas((obj as any).agendas);
  if (Object.prototype.hasOwnProperty.call(obj, "agentBudget")) out.agentBudget = normalizeBudget((obj as any).agentBudget);
  if (Object.prototype.hasOwnProperty.call(obj, "actions")) out.actions = normalizeActions((obj as any).actions);
  if (Object.prototype.hasOwnProperty.call(obj, "links")) out.links = normalizeLinks((obj as any).links);
  if (Object.prototype.hasOwnProperty.call(obj, "chatMemos")) out.chatMemos = normalizeMemos((obj as any).chatMemos);
  if (Object.prototype.hasOwnProperty.call(obj, "npcEvents")) out.npcEvents = normalizeNpcEvents((obj as any).npcEvents);
  if (Object.prototype.hasOwnProperty.call(obj, "promises")) out.promises = normalizePromises((obj as any).promises);
  if (Object.prototype.hasOwnProperty.call(obj, "moods")) out.moods = normalizeMoods((obj as any).moods);
  if (obj.fieldStories) out.fieldStories = readFieldStories(obj.fieldStories);
  if (Object.prototype.hasOwnProperty.call(obj, "heard")) out.heard = normalizeHeard((obj as any).heard);
  if (Object.prototype.hasOwnProperty.call(obj, "chatRead")) out.chatRead = normalizeChatRead((obj as any).chatRead);
  if (Object.prototype.hasOwnProperty.call(obj, "drives")) out.drives = normalizeDrives((obj as any).drives);
  if (Object.prototype.hasOwnProperty.call(obj, "socialLog")) out.socialLog = normalizeSocialLog((obj as any).socialLog);
  if (Object.prototype.hasOwnProperty.call(obj, "voicePrompt")) {
    const v = toStr((obj as any).voicePrompt, 1200);
    if (v) out.voicePrompt = v;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "gameStyle")) {
    const gs = normalizeGameStyle((obj as any).gameStyle);
    if (!isGameStyleEmpty(gs)) out.gameStyle = gs as Record<string, string>;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "overflow")) {
    out.overflow = normalizeOverflow((obj as any).overflow);
  }
  if (Object.prototype.hasOwnProperty.call(obj, "undercurrents")) {
    const uc = normalizeUndercurrents((obj as any).undercurrents);
    if (uc.length) out.undercurrents = uc;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "offers")) {
    const ofrs = normalizeOffers((obj as any).offers);
    if (ofrs.length) out.offers = ofrs;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "itemRumors")) {
    const rms = normalizeRumors((obj as any).itemRumors);
    if (rms.length) out.itemRumors = rms;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "rumorPromotedChapter")) {
    const n = toInt((obj as any).rumorPromotedChapter, 0);
    if (n > 0) out.rumorPromotedChapter = Math.min(20, n);
  }
  if (Object.prototype.hasOwnProperty.call(obj, "pendingInbound")) {
    const inb = normalizePendingInbound((obj as any).pendingInbound);
    if (inb.length) out.pendingInbound = inb;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "interactScenes")) {
    const scenes = normalizeInteractScenes((obj as any).interactScenes);
    if (scenes.length) out.interactScenes = scenes;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "acquaintances")) {
    const acq = normalizeAcquaintances((obj as any).acquaintances);
    if (acq.length) out.acquaintances = acq;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "chatMemory")) {
    const cm = normalizeChatMemory((obj as any).chatMemory);
    if (cm.length) out.chatMemory = cm;
  }
  if (Array.isArray(obj.worldWishes)) out.worldWishes=normalizeWorldWishes(obj.worldWishes);
  if (Object.prototype.hasOwnProperty.call(obj, "wishes")) {
    const ws = normalizeWishes((obj as any).wishes);
    if (ws.length) out.wishes = ws;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "plots")) {
    const ps = normalizePlots((obj as any).plots);
    if (ps.length) out.plots = ps;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "karmaSettled")) {
    const ks = normalizeKarmaSettled((obj as any).karmaSettled);
    if (Object.keys(ks).length) out.karmaSettled = ks;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "auraBuffs")) {
    const ab = normalizeAuraBuffs((obj as any).auraBuffs);
    if (ab.length) out.auraBuffs = ab;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "factions")) {
    const fs = normalizeMyFactions((obj as any).factions);
    if (fs.length) out.factions = fs;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "factionLore")) {
    const fl = normalizeFactionLore((obj as any).factionLore);
    if (fl.length) out.factionLore = fl;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "repute")) {
    const rb = normalizeReputeBook((obj as any).repute);
    if (Object.keys(rb.chars).length) out.repute = rb;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "faceTalk")) {
    const ft = normalizeFaceTalk((obj as any).faceTalk);
    if (ft.length) out.faceTalk = ft;
  }
  if (Array.isArray(obj.tradeReceipts)) {
    out.tradeReceipts = obj.tradeReceipts.filter(r =>
      r && typeof r.id === "string" && typeof r.signature === "string" && isObj(r.reply)
    ).slice(-64);
  }
  if (obj.economy && typeof obj.economy === "object") {
    out.economy = normalizeEconomy(obj.economy);
  }
  if (obj.market && typeof obj.market === "object") {
    out.market = normalizeMarketState(obj.market);
  }
  if (obj.verbs && typeof obj.verbs === "object") {
    out.verbs = normalizeVerbState(obj.verbs);
  }
  if (obj.commissions) out.commissions = readBook(obj.commissions);
  if (obj.pacts) out.pacts = readPacts(obj.pacts);
  if (obj.pactNews) out.pactNews = readPactNews(obj.pactNews);
  const refresh = normalizeTaskRefresh(obj.taskRefresh);
  if (refresh) out.taskRefresh = refresh;
  if (obj.tasks && typeof obj.tasks === "object") {
    out.tasks = normalizeTaskState(obj.tasks);
  }
  if (obj.consequences && typeof obj.consequences === "object") {
    out.consequences = normalizeConsequenceState(obj.consequences);
  }
  if (Array.isArray(obj.tradeContracts)) {
    out.tradeContracts = normalizeTradeContracts(obj.tradeContracts);
  }
  if (Array.isArray(obj.shopBuffs)) {
    out.shopBuffs = normalizeShopBuffs(obj.shopBuffs);
  }
  if (obj.shopRegistry && typeof obj.shopRegistry === "object" && !Array.isArray(obj.shopRegistry)) {
    out.shopRegistry = normalizeShopRegistry(obj.shopRegistry);
  }
  if (obj.blackMarketShop) out.blackMarketShop = normalizeBlackMarketShop(obj.blackMarketShop);
  if (Object.prototype.hasOwnProperty.call(obj, "partyMembers")) {
    const pm = normalizePartyMembers((obj as any).partyMembers);
    if (pm.length) out.partyMembers = pm;
  }
  if (Array.isArray((obj as any).partyBuffs)) {
    const pb = normalizePartyBuffs((obj as any).partyBuffs);
    if (pb.length) out.partyBuffs = pb;
  }
  if (obj.battleMemory && typeof obj.battleMemory === "object") out.battleMemory = obj.battleMemory as GameExtensions["battleMemory"];
  if (Object.prototype.hasOwnProperty.call(obj, "arena")) {
    const ar = normalizeArenaState((obj as any).arena);
    if (ar) out.arena = ar;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "courtyard")) {
    const cy = normalizeCourtyardState((obj as any).courtyard);
    if (cy.stage === "settled" || (cy.log && cy.log.length > 0)) out.courtyard = cy;
  }
  if (Array.isArray(obj.worldIntel)) out.worldIntel=readIntel(obj.worldIntel);
  if (Array.isArray(obj.worldFacts)) out.worldFacts = normalizeFacts(obj.worldFacts);
  if (Array.isArray(obj.worldArcs)) out.worldArcs = readArcs(obj.worldArcs);
  { const hs = normalizeHeavenSecret(obj.heavenSecret); if (hs) out.heavenSecret = hs; }
  const orders=readOrders(obj.orders);
  if(orders.length)out.orders=orders;
  const orderPrep=normalizeOrderPrep(obj.orderPrep);
  if(orderPrep)out.orderPrep=orderPrep;
  if(obj.rainAuction)out.rainAuction=normalizeRainAuction(obj.rainAuction);
  const caravan=readCaravan(obj.caravan);
  if(caravan)out.caravan=caravan;
  const net=readTidings(obj.tidings);
  if(net)out.tidings=net;
  if (Object.prototype.hasOwnProperty.call(obj, "brothel")) {
    const br = normalizeBrothelState((obj as any).brothel);
    if (br) out.brothel = br;
  }
  if(isObj(obj.workshops) && Array.isArray(obj.workshops.shops) && Number.isSafeInteger(obj.workshops.revision)) out.workshops=obj.workshops as unknown as GameExtensions["workshops"];
  if(obj.townVisit) out.townVisit=visitState(obj.townVisit);
  if(obj.townBag) out.townBag=savedBag(obj.townBag);
  if(obj.bedrooms&&typeof obj.bedrooms==='object'&&!Array.isArray(obj.bedrooms))out.bedrooms=obj.bedrooms as GameExtensions['bedrooms'];
  if(obj.bankVault) out.bankVault=normalizeBankVault(obj.bankVault);
  if(obj.justice) out.justice=normalizeJustice(obj.justice);
  if(!out.townBag?.面具){
    if(out.justice?.masked)out.justice.masked=false;
    if(out.rainAuction?.masked)out.rainAuction.masked=false;
  }
  if(obj.rumorMill) out.rumorMill=normalizeRumorMill(obj.rumorMill);
  if(Array.isArray(obj.townProps))out.townProps=obj.townProps.filter((x:unknown)=>typeof x==="string").slice(0,1000);
  if (Object.prototype.hasOwnProperty.call(obj, "townLife")) {
    const tl = normalizeTownLifeState((obj as any).townLife);
    if (tl) out.townLife = tl;
  }
  if ((obj as any).custody && typeof (obj as any).custody === "object" && !Array.isArray((obj as any).custody)) {
    const cu = normalizeCustodyMap((obj as any).custody);
    if (Object.keys(cu).length) out.custody = cu;
  }
  if (Array.isArray(obj.npcBiases)) {
    const nb = normalizeNpcBiases(obj.npcBiases);
    if (nb.length) out.npcBiases = nb;
  }
  const jn = normalizeJourney(obj.journey);
  if (jn) {
    out.journey = jn;
  }
  if (obj.promptOverrides && typeof obj.promptOverrides === "object") {
    const po = normalizePromptOverrides(obj.promptOverrides);
    if (Object.keys(po).length) out.promptOverrides = po;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "seclusion")) {
    const sc = (obj as any).seclusion;
    if (sc && typeof sc === "object" && typeof sc.reason === "string") {
      out.seclusion = {
        at: String(sc.at || ""),
        years: Math.max(0, Math.trunc(Number(sc.years) || 0)),
        kind: sc.kind === "died" || sc.kind === "interrupted" ? sc.kind : "completed",
        reason: String(sc.reason || "").slice(0, 200),
        diary: Array.isArray(sc.diary) ? sc.diary.map((d: unknown) => String(d).slice(0, 160)).slice(-20) : [],
        newDay: Math.max(1, Math.trunc(Number(sc.newDay) || 1)),
      };
    }
  }
  if (Object.prototype.hasOwnProperty.call(obj, "cultivationState")) {
    out.cultivationState = normalizeCultivationState((obj as any).cultivationState);
  }
  if (Object.prototype.hasOwnProperty.call(obj, "worldAutoEvents")) {
    out.worldAutoEvents = normalizeWorldAutoState((obj as any).worldAutoEvents);
  }
  return out;
}

/**
 * 表外变更容错：缺字段的丢掉，不去补默认值。
 * 四条字段全空的条目本来就没有信息，留着只会让章纲读到一句空白。
 */
function normalizeUndercurrents(raw: unknown): UndercurrentIntent[] {
  if (!Array.isArray(raw)) return [];
  const out: UndercurrentIntent[] = [];
  for (const x of raw.slice(-12)) {
    if (!x || typeof x !== "object" || Array.isArray(x)) continue;
    const o = x as Record<string, unknown>;
    const actor = toStr(o.actor, 30);
    const target = toStr(o.target, 30);
    const note = toStr(o.note, 100);
    if (!actor || !note) continue;
    const kind = o.kind === "hostile" || o.kind === "travel" || o.kind === "inquire" ? o.kind : "hostile";
    out.push({
      actor,
      target,
      kind,
      note,
      round: toInt(o.round, 0),
      ...(o.staged === true ? { staged: true } : {}),
    });
  }
  return out;
}

function normalizeOverflow(raw: unknown): OverflowChange[] {
  if (!Array.isArray(raw)) return [];
  const out: OverflowChange[] = [];
  for (const x of raw.slice(-EXT_CAPS.overflow)) {
    if (!x || typeof x !== "object" || Array.isArray(x)) continue;
    const o = x as Record<string, unknown>;
    const who = toStr(o.who, 60);
    const to = toStr(o.to, 200);
    if (!who || !to) continue;
    out.push({
      round: toInt(o.round, 0),
      kind: toStr(o.kind, 20) || "world",
      who,
      field: toStr(o.field, 40),
      to,
    });
  }
  return out;
}

/** 已读位置容错：键是会话 id，值是轮次。脏值丢掉。 */
function normalizeChatRead(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 60)) {
    const n = Math.floor(Number(v));
    if (typeof k === "string" && k && Number.isFinite(n) && n >= 0) out[k.slice(0, 80)] = n;
  }
  return out;
}

/**
 * 议程容错：只认已知的动作类型，理由必须是一句话。
 * 脏数据丢弃而不是硬改成 default——一条说不出理由的议程本来就不该存在。
 */
function normalizeAgendas(raw: unknown): NpcAgenda[] {
  if (!Array.isArray(raw)) return [];
  const kinds = new Set<string>(AGENDA_KINDS);
  const out: NpcAgenda[] = [];
  const seen = new Set<string>();
  for (const x of raw.slice(-EXT_CAPS.agendas)) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, any>;
    if (typeof o.npc !== "string" || !o.npc.trim()) continue;
    if (typeof o.kind !== "string" || !kinds.has(o.kind)) continue;
    if (typeof o.id !== "string" || seen.has(o.id)) continue;
    seen.add(o.id);
    out.push({
      id: o.id.slice(0, 80),
      npc: o.npc.slice(0, 40),
      kind: o.kind as NpcAgenda["kind"],
      target: typeof o.target === "string" ? o.target.slice(0, 40) : "",
      place: typeof o.place === "string" ? o.place.slice(0, 40) : "",
      dueRound: Number.isFinite(Number(o.dueRound)) ? Number(o.dueRound) : 0,
      status: o.status === "done" || o.status === "dropped" ? o.status : "intent",
      reason: typeof o.reason === "string" ? o.reason.slice(0, 80) : "",
    });
  }
  return out;
}

/**
 * 推演拍面容错：任何形态都不抛错，宁可退回空拍面，也不让整局打不开。
 * 这是存档能开的底线——world-sim 的状态是引擎自己算的，但也会被手工改坏。
 */
function normalizeSim(raw: unknown): WorldSimState {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...EMPTY_SIM };
  const o = raw as Record<string, unknown>;
  const factions = Array.isArray(o.factions)
    ? o.factions
        .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x))
        .map((x) => ({
          faction: toStr(x.faction, 60),
          place: toStr(x.place, 60),
          want: toStr(x.want, 120),
          intensity: Math.max(0, Math.min(100, toInt(x.intensity, 0))),
          sinceTick: Math.max(0, toInt(x.sinceTick, 0)),
          ...(x.effect && typeof x.effect === "object" && typeof (x.effect as any).path === "string"
            ? { effect: { path: String((x.effect as any).path).slice(0, 80), value: (x.effect as any).value } }
            : {}),
          ...(x.scope === "global" || x.scope === "faction" ? { scope: x.scope as "global" | "faction" } : {}),
        }))
        .filter((x) => x.faction && x.want)
        .slice(0, 12)
    : [];
  const consequences = Array.isArray(o.consequences)
    ? o.consequences
        .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x))
        .map((x) => ({
          id: toStr(x.id, 60) || "c",
          dueTick: Math.max(0, toInt(x.dueTick, 0)),
          text: toStr(x.text, 200),
          place: toStr(x.place, 60),
          audience: Array.isArray(x.audience) ? x.audience.filter((s): s is string => typeof s === "string").slice(0, 20) : [],
          ...(x.importance === "major" || x.importance === "notable" || x.importance === "minor"
            ? { importance: x.importance as "major" | "minor" | "notable" }
            : {}),
          ...(x.scope === "global" || x.scope === "faction" || x.scope === "local"
            ? { scope: x.scope as "global" | "faction" | "local" }
            : {}),
          ...(Array.isArray(x.effects)
            ? { effects: x.effects.filter((e): e is { path: string; value: unknown } => !!e && typeof (e as any)?.path === "string").slice(0, 8) }
            : {}),
          ...(x.authored === true ? { authored: true } : {}),
        }))
        .filter((x) => x.text)
        .slice(0, 20)
    : [];
  const relations = Array.isArray(o.relations)
    ? o.relations
        .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x))
        .map((x) => ({ a: toStr(x.a, 40), b: toStr(x.b, 40), level: toInt(x.level, 0) }))
        .filter((x) => x.a && x.b && x.level !== 0)
        .slice(0, 30)
    : [];
  return { tick: Math.max(0, toInt(o.tick, 0)), factions, consequences, relations };
}

function normalizeWorldHistory(raw: unknown): Record<string, RoundSnapshot> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, RoundSnapshot> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(-200)) {
    if (!/^\d{1,5}$/.test(k) || !v || typeof v !== "object" || Array.isArray(v)) continue;
    const o = v as Record<string, unknown>;
    out[k] = {
      ...(o.clock !== undefined ? { clock: migrateLegacyClock(o.clock) } : {}),
      ...(o.places !== undefined ? { places: normalizePlaces(o.places) } : {}),
      ...(o.family !== undefined ? { family: o.family as FamilyLedger } : {}),
      ...(o.economyBefore === null ? {economyBefore:null}
        : isObj(o.economyBefore) ? {economyBefore:normalizeEconomy(o.economyBefore)} : {}),
      ...(isObj(o.treasureBefore) ? {treasureBefore:normalizeWorldAutoState(o.treasureBefore)} : {}),
      ...(Array.isArray(o.assetsBefore) ? {assetsBefore:normalizeAssets(o.assetsBefore)} : {}),
      ...(Array.isArray(o.talksBefore) ? {talksBefore:normalizeFaceTalk(o.talksBefore)} : {}),
      ...(Array.isArray(o.tradeEvents) ? {tradeEvents:o.tradeEvents.filter(id => typeof id === "string")} : {}),
      ...(o.wishUndo && typeof o.wishUndo==="object" ? {wishUndo:o.wishUndo as import("./world-wish-data").WishUndo} : {}),
      ...(Array.isArray(o.boonUndo) ? {boonUndo:o.boonUndo} : {}),
    };
  }
  return out;
}

function normalizeWorldLog(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .map((x) => x.trim().slice(0, 120))
    .slice(-20);
}

function normalizeAttempts(raw: unknown): Record<string, Record<string, unknown>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, Record<string, unknown>> = {};
  // 只留最近 200 轮，避免长会话把 Json 列撑爆
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(-200)) {
    if (v && typeof v === "object" && !Array.isArray(v)) out[k] = v as Record<string, unknown>;
  }
  return out;
}

/**
 * 序列化回数据库列。
 * 只保留**已知**键：三件套永远在，世界层四键只在传入时带上。
 * 老测试「不夹带其它键」依旧成立（传 sneaky 会被丢掉）。
 */
export function serializeExtensions(ext: GameExtensions): GameExtensions {
  const out: GameExtensions = {
    causality: ext.causality || [],
    declaredFacts: ext.declaredFacts || [],
    goals: ext.goals || [],
  };
  if (ext.clock) out.clock = normalizeClock(ext.clock);
  if (ext.places) out.places = normalizePlaces(ext.places);
  if (ext.exploreMap) {
    const em = normalizeExploreMap(ext.exploreMap);
    if (em) out.exploreMap = em;
  }
  if (ext.placeAssets) out.placeAssets = normalizeAssets(ext.placeAssets);
  if (ext.worldLog) out.worldLog = normalizeWorldLog(ext.worldLog);
  if (ext.worldMarks) out.worldMarks = normalizeMarks(ext.worldMarks);
  if (ext.attempts) out.attempts = normalizeAttempts(ext.attempts);
  if (ext.lastRollingSummaryWords !== undefined && Number.isFinite(Number(ext.lastRollingSummaryWords))) {
    out.lastRollingSummaryWords = Math.max(0, Math.trunc(Number(ext.lastRollingSummaryWords)));
  }
  if (ext.turnReceipts && typeof ext.turnReceipts === "object" && !Array.isArray(ext.turnReceipts)) {
    const receipts: Record<string, TurnReceipt> = {};
    for (const k of Object.keys(ext.turnReceipts).sort((a, b) => Number(b) - Number(a)).slice(0, 200)) {
      const v = ext.turnReceipts[k];
      if (v && typeof v === "object") receipts[k] = v as TurnReceipt;
    }
    if (Object.keys(receipts).length) out.turnReceipts = receipts;
  }
  if (Array.isArray(ext.offscreenScenes) && ext.offscreenScenes.length) {
    const osc = normalizeOffscreenScenes(ext.offscreenScenes);
    if (osc.length) out.offscreenScenes = osc;
  }
  if (ext.offscreenConfig) {
    out.offscreenConfig = normalizeOffscreenConfig(ext.offscreenConfig);
  }
  if (Array.isArray(ext.intimacy) && ext.intimacy.length) out.intimacy = normalizeIntimacyRecords(ext.intimacy);
  if (ext.worldHistory) out.worldHistory = normalizeWorldHistory(ext.worldHistory);
  if (ext.worldEvents) out.worldEvents = normalizeWorldEvents(ext.worldEvents);
  if (ext.sim) out.sim = normalizeSim(ext.sim);
  if (typeof ext.tickEveryRounds === "number") out.tickEveryRounds = Math.max(0, Math.min(120, Math.trunc(ext.tickEveryRounds)));
  if (ext.threads) out.threads = normalizeThreads(ext.threads).slice(-EXT_CAPS.threads);
  if (ext.agendas) out.agendas = normalizeAgendas(ext.agendas);
  if (ext.agentBudget) out.agentBudget = normalizeBudget(ext.agentBudget);
  if (ext.actions) out.actions = normalizeActions(ext.actions);
  if (ext.links) out.links = normalizeLinks(ext.links);
  if (ext.chatMemos) out.chatMemos = normalizeMemos(ext.chatMemos);
  if (ext.npcEvents) out.npcEvents = normalizeNpcEvents(ext.npcEvents);
  if (ext.promises) out.promises = normalizePromises(ext.promises);
  if (ext.moods) out.moods = normalizeMoods(ext.moods);
  if (ext.fieldStories) out.fieldStories = ext.fieldStories;
  if (ext.heard) out.heard = normalizeHeard(ext.heard);
  if (ext.chatRead) out.chatRead = normalizeChatRead(ext.chatRead);
  if (ext.drives) out.drives = normalizeDrives(ext.drives);
  if (ext.socialLog) out.socialLog = normalizeSocialLog(ext.socialLog);
  if (ext.overflow) out.overflow = normalizeOverflow(ext.overflow);
  if (Array.isArray(ext.undercurrents) && ext.undercurrents.length) {
    out.undercurrents = ext.undercurrents.slice(-12);
  }
  if (Array.isArray(ext.offers) && ext.offers.length) {
    out.offers = normalizeOffers(ext.offers);
  }
  if (Array.isArray(ext.itemRumors) && ext.itemRumors.length) {
    out.itemRumors = normalizeRumors(ext.itemRumors);
  }
  if (typeof ext.rumorPromotedChapter === "number" && ext.rumorPromotedChapter > 0) {
    out.rumorPromotedChapter = Math.min(20, Math.trunc(ext.rumorPromotedChapter));
  }
  if (Array.isArray(ext.pendingInbound) && ext.pendingInbound.length) {
    out.pendingInbound = normalizePendingInbound(ext.pendingInbound);
  }
  if (Array.isArray(ext.interactScenes) && ext.interactScenes.length) {
    out.interactScenes = normalizeInteractScenes(ext.interactScenes);
  }
  if (Array.isArray(ext.acquaintances) && ext.acquaintances.length) {
    out.acquaintances = normalizeAcquaintances(ext.acquaintances);
  }
  if (Array.isArray(ext.chatMemory) && ext.chatMemory.length) {
    out.chatMemory = normalizeChatMemory(ext.chatMemory);
  }
  if (ext.worldWishes?.length) out.worldWishes=normalizeWorldWishes(ext.worldWishes);
  if (Array.isArray(ext.wishes) && ext.wishes.length) {
    out.wishes = normalizeWishes(ext.wishes);
  }
  if (Array.isArray(ext.partyMembers) && ext.partyMembers.length) {
    out.partyMembers = normalizePartyMembers(ext.partyMembers);
  }
  if (Array.isArray(ext.partyBuffs) && ext.partyBuffs.length) {
    out.partyBuffs = normalizePartyBuffs(ext.partyBuffs);
  }
  if (ext.battleMemory) out.battleMemory = ext.battleMemory;
  if (ext.arena) {
    const ar = normalizeArenaState(ext.arena);
    if (ar) out.arena = ar;
  }
  if (ext.courtyard) out.courtyard = normalizeCourtyardState(ext.courtyard);
  if (ext.worldIntel) out.worldIntel=readIntel(ext.worldIntel);
  if (ext.worldFacts?.length) out.worldFacts = normalizeFacts(ext.worldFacts);
  if (ext.worldArcs?.length) out.worldArcs = readArcs(ext.worldArcs);
  if (ext.heavenSecret) out.heavenSecret = normalizeHeavenSecret(ext.heavenSecret) ?? undefined;
  if(ext.orders?.length)out.orders=readOrders(ext.orders);
  const cleanOrderPrep=normalizeOrderPrep(ext.orderPrep);
  if(cleanOrderPrep)out.orderPrep=cleanOrderPrep;
  if (ext.rainAuction) out.rainAuction=normalizeRainAuction(ext.rainAuction);
  if (ext.caravan) out.caravan=readCaravan(ext.caravan);
  if (ext.tidings) out.tidings=readTidings(ext.tidings);
  if (ext.brothel) {
    const br = normalizeBrothelState(ext.brothel);
    if (br) out.brothel = br;
  }
  if(ext.workshops) out.workshops=ext.workshops;
  if(ext.townVisit) out.townVisit=visitState(ext.townVisit);
  if(ext.townBag) out.townBag=savedBag(ext.townBag);
  if(ext.bedrooms)out.bedrooms=ext.bedrooms;
  if(ext.bankVault) out.bankVault=normalizeBankVault(ext.bankVault);
  if(ext.justice) out.justice=normalizeJustice(ext.justice);
  if(!out.townBag?.面具){
    if(out.justice?.masked)out.justice.masked=false;
    if(out.rainAuction?.masked)out.rainAuction.masked=false;
  }
  if(ext.rumorMill) out.rumorMill=normalizeRumorMill(ext.rumorMill);
  if(ext.townProps) out.townProps=ext.townProps;
  if (ext.townLife) {
    const tl = normalizeTownLifeState(ext.townLife);
    if (tl) out.townLife = tl;
  }
  if (ext.custody) {
    const cu = normalizeCustodyMap(ext.custody);
    if (Object.keys(cu).length) out.custody = cu;
  }
  if (Array.isArray(ext.plots) && ext.plots.length) {
    out.plots = normalizePlots(ext.plots);
  }
  if (ext.karmaSettled && Object.keys(normalizeKarmaSettled(ext.karmaSettled)).length) {
    out.karmaSettled = normalizeKarmaSettled(ext.karmaSettled);
  }
  if (Array.isArray(ext.auraBuffs) && ext.auraBuffs.length) {
    out.auraBuffs = normalizeAuraBuffs(ext.auraBuffs);
  }
  if (Array.isArray(ext.factions) && ext.factions.length) {
    out.factions = normalizeMyFactions(ext.factions);
  }
  if (ext.seclusion) {
    out.seclusion = ext.seclusion;
  }
  if (ext.cultivationState) {
    out.cultivationState = normalizeCultivationState(ext.cultivationState);
  }
  if (ext.worldAutoEvents) {
    out.worldAutoEvents = normalizeWorldAutoState(ext.worldAutoEvents);
  }
  if (Array.isArray(ext.factionLore) && ext.factionLore.length) {
    out.factionLore = normalizeFactionLore(ext.factionLore);
  }
  if (ext.repute && typeof ext.repute === "object") {
    const rb = normalizeReputeBook(ext.repute);
    if (Object.keys(rb.chars).length) out.repute = rb;
  }
  if (Array.isArray(ext.faceTalk) && ext.faceTalk.length) {
    const ft = normalizeFaceTalk(ext.faceTalk);
    if (ft.length) out.faceTalk = ft;
  }
  if (ext.tradeReceipts?.length) out.tradeReceipts = ext.tradeReceipts.slice(-64);
  if (ext.economy && typeof ext.economy === "object") {
    out.economy = normalizeEconomy(ext.economy);
  }
  if (ext.market && typeof ext.market === "object") {
    out.market = normalizeMarketState(ext.market);
  }
  if (ext.verbs && typeof ext.verbs === "object") {
    out.verbs = normalizeVerbState(ext.verbs);
  }
  if (ext.commissions) out.commissions = readBook(ext.commissions);
  if (ext.pacts) out.pacts = readPacts(ext.pacts);
  if (ext.pactNews) out.pactNews = readPactNews(ext.pactNews);
  const refresh = normalizeTaskRefresh(ext.taskRefresh);
  if (refresh) out.taskRefresh = refresh;
  if (ext.tasks && typeof ext.tasks === "object") {
    out.tasks = normalizeTaskState(ext.tasks);
  }
  if (ext.consequences && typeof ext.consequences === "object") {
    out.consequences = normalizeConsequenceState(ext.consequences);
  }
  if (Array.isArray(ext.tradeContracts)) {
    out.tradeContracts = normalizeTradeContracts(ext.tradeContracts);
  }
  if (Array.isArray(ext.shopBuffs)) {
    out.shopBuffs = normalizeShopBuffs(ext.shopBuffs);
  }
  if (ext.shopRegistry && typeof ext.shopRegistry === "object" && !Array.isArray(ext.shopRegistry)) {
    out.shopRegistry = normalizeShopRegistry(ext.shopRegistry);
  }
  if (ext.blackMarketShop) out.blackMarketShop = normalizeBlackMarketShop(ext.blackMarketShop);
  if (Array.isArray(ext.npcBiases)) {
    const nb = normalizeNpcBiases(ext.npcBiases);
    if (nb.length) out.npcBiases = nb;
  }
  const jn2 = normalizeJourney(ext.journey);
  if (jn2) {
    out.journey = jn2;
  }
  if (ext.promptOverrides && typeof ext.promptOverrides === "object") {
    const po = normalizePromptOverrides(ext.promptOverrides);
    if (Object.keys(po).length) out.promptOverrides = po;
  }
  const vp = toStr(ext.voicePrompt, 1200);
  if (vp) out.voicePrompt = vp;
  const gs = normalizeGameStyle(ext.gameStyle);
  if (!isGameStyleEmpty(gs)) out.gameStyle = gs as Record<string, string>;
  return out;
}

/**
 * 并发安全的扩展态写入（2026-11-21 系统解剖发现的 bug 修复）。
 *
 * 为什么需要它：
 *   老写法是 `serializeExtensions({ ...ext, threads: newThreads })`——`ext` 是请求进来时读的快照。
 *   聊天等模型 5–30 秒，期间正文推进在 t3 写下「宗门被屠」（worldEvents），
 *   t4 聊天用旧快照整份写回，就把世界大事静默吞了。2988 项测试全绿因为没人模拟交错。
 *
 * 新契约（两步，缺一不可）：
 *   ① 写入方在**真正落库前**重新读一次数据库里的当前值 → `latest`（原始 Json / 字符串 / 对象皆可）；
 *   ② 只把本次要改的键放进 `patch`，交给本函数：`parseExtensions(latest)` 打底 + 覆盖 patch 的键。
 *
 * 这样 patch 没提到的键（sim / worldEvents / attempts / chatRead…）一律保留 latest 的，
 * 谁先写谁后写都不会互相吞。serializeExtensions 再滤掉未知键，老测试「不夹带其它键」不破。
 */
export function mergeExtensions(latestRaw: unknown, patch: Partial<GameExtensions>): GameExtensions {
  const latest = parseExtensions(latestRaw);
  // patch 里显式给的键才覆盖；undefined 不算给（防止 {...ext, sim: undefined} 把现存的清掉）
  const applied: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) applied[k] = v;
  }
  return serializeExtensions({ ...latest, ...applied } as GameExtensions);
}

/**
 * 跨章记忆继承（2026-11-26）。
 *
 * 问题：一章一个新 GameSession，而「人物经历 / 约定 / 听闻 / 心情 / 往来 / 传音关系 /
 * 说话方式」全存在 GameSession.extensions 里——换章就清零。玩家上一章跟老黄出生入死，
 * 下一章他像刚认识你；说好的话不算数；加过的传音也没了。
 *
 * 这里搬「属于人、属于关系」的部分、玩家目标/既定事实，以及时钟 / 地点等连续世界事实；
 * **不搬**世界推演态 / 本章因果种子 / 按回合的 worldHistory（那些是章节内的事）。
 * 因果种子走 GameSaga 总账继承，不能在这里再复制一份，否则下一章会重复注入。
 * 只从上一个会话读一次，之后两边各走各的。
 */
export function inheritCrossChapterMemory(raw: unknown): Partial<GameExtensions> {
  const ext = parseExtensions(raw);
  const tail = <T>(arr: T[] | undefined, n: number): T[] => (arr || []).slice(-n);
  // v3.41.1：世界事件只带 60 条，但真正的大事（major，如出关时的宗主更替/战事）不能被后来的小事挤掉
  const keepWorldEvents = (evs: NonNullable<GameExtensions["worldEvents"]> | undefined, n: number) => {
    const list = evs || [];
    if (list.length <= n) return list;
    const major = list.filter((e) => e.importance === "major").slice(-n);
    const rest = list.filter((e) => e.importance !== "major");
    const room = Math.max(0, n - major.length);
    const keepRest = room > 0 ? rest.slice(-room) : [];
    return [...keepRest, ...major].sort((a, b) => (a.round || 0) - (b.round || 0));
  };
  return {
    // 人物经历：只带最近 80 条（够"他记得你"，又不至于把新章 prompt 撑爆）
    npcEvents: tail(ext.npcEvents, 80),
    // 还没了结的约定才带（open=还开着，due=到期未核验）——
    // 已经兑现/作废的带过去只会让模型翻旧账。
    promises: (ext.promises || []).filter((p) => p.status === "open" || p.status === "due").slice(-20),
    ...(ext.fieldStories ? { fieldStories: ext.fieldStories } : {}),
    heard: tail(ext.heard, 60),
    moods: tail(ext.moods, 20),
    chatMemos: tail(ext.chatMemos, 40),
    threads: tail(ext.threads, 20),
    // 传音关系是"人"的资产，不是本章的：不加回去，下一章连话都递不出去
    links: ext.links || [],
    // 玩家亲自立下的目标与世界事实属于「这个人、这本书」，不是本章临时状态。
    // 旧版漏带，导致换章后目标从界面和提示词里同时消失。
    goals: ext.goals || [],
    declaredFacts: ext.declaredFacts || [],
    // 玩家写的说话方式/叙事语气是全局偏好，必须跟着走
    ...(ext.voicePrompt ? { voicePrompt: ext.voicePrompt } : {}),
    // 攻防文风同理：换章之后「打斗要怎么写」不该被重置（真机换章即丢过一次）
    ...(!isGameStyleEmpty(ext.gameStyle) ? { gameStyle: ext.gameStyle } : {}),
    // 世界发生过的事（宗门被屠这种）跨章仍该被角色记得
    worldEvents: keepWorldEvents(ext.worldEvents, 60),
    // 亲密记忆是「这两个人之间发生过的事」，换章也得带着走（角色不会睡一觉就忘了）
    ...(ext.intimacy?.length ? { intimacy: tail(ext.intimacy, 40) } : {}),
    ...(ext.offscreenScenes?.length ? { offscreenScenes: tail(ext.offscreenScenes, 15) } : {}),
    ...(ext.offscreenConfig ? { offscreenConfig: normalizeOffscreenConfig(ext.offscreenConfig) } : {}),
    ...(ext.itemRumors?.length ? { itemRumors: tail(ext.itemRumors, 8) } : {}),
    /**
     * 时钟与地点是世界事实，不是“本章局势”（2026-12-06 QA-20）。
     * 旧实现刻意不搬，导致第 2 章从第 1 日晨重新开始、地图只剩新开场的一棵树。
     * 这里只搬当前值与长期地点档案；worldHistory 不搬——每章回退快照必须从自己的第 1 轮记。
     */
    ...(ext.clock ? { clock: normalizeClock(ext.clock) } : {}),
    ...(ext.places ? { places: normalizePlaces(ext.places) } : {}),
    // 相识与传音短期记忆属于「人」的经验：换章也带着走
    ...(ext.acquaintances?.length ? { acquaintances: normalizeAcquaintances(ext.acquaintances) } : {}),
    ...(ext.chatMemory?.length ? { chatMemory: normalizeChatMemory(ext.chatMemory) } : {}),
    // v3.39.0：心愿、气运、势力身份、未收网的图谋都跨章带着走
    // v3.41.1：因果账只认真事，v3.39 残留的手标覆盖（karmaSettled）不再跨章携带
    ...(ext.worldWishes?.length ? {worldWishes:normalizeWorldWishes(ext.worldWishes),tickEveryRounds:ext.tickEveryRounds} : {}),
    ...(ext.wishes?.length ? { wishes: normalizeWishes(ext.wishes) } : {}),
    ...(ext.auraBuffs?.length ? { auraBuffs: normalizeAuraBuffs(ext.auraBuffs) } : {}),
    ...(ext.factions?.length ? { factions: normalizeMyFactions(ext.factions) } : {}),
    ...(ext.factionLore?.length ? { factionLore: normalizeFactionLore(ext.factionLore) } : {}),
    ...(ext.plots?.length ? { plots: normalizePlots(ext.plots) } : {}),
    // v3.44.0：声望 / 堕落 / 双修人物统计是「人」的名声，换章也带着走
    ...(ext.repute && Object.keys(normalizeReputeBook(ext.repute).chars).length ? { repute: normalizeReputeBook(ext.repute) } : {}),
    // v3.45.0：当面谈的话，换章也记得（还留着的最近几场）
    ...(ext.faceTalk?.length ? { faceTalk: normalizeFaceTalk(ext.faceTalk).slice(-2) } : {}),
    // v3.49.0：钱囊与店铺账跟着人走，换章不清空
    ...(ext.economy ? { economy: normalizeEconomy(ext.economy) } : {}),
    // 听雨楼是城镇里的固定屋宇：名册、账本与分区跟着人换章走（老档没写过就不生成）
    ...(ext.worldIntel ? {worldIntel:readIntel(ext.worldIntel)} : {}),
    ...(ext.worldFacts?.length ? {worldFacts:normalizeFacts(ext.worldFacts)} : {}),
    ...(ext.worldArcs?.length ? {worldArcs:readArcs(ext.worldArcs)} : {}),
    ...(ext.heavenSecret ? {heavenSecret:normalizeHeavenSecret(ext.heavenSecret) ?? undefined} : {}),
    ...(ext.orders?.length?{orders:readOrders(ext.orders)}:{}),
    // orderPrep 绑定本章 round 与临时地点快照，跨章换新 session（round 从 1 重算）不继承，防止轮次错位与旧准备跨章生效。
    ...(ext.rainAuction ? {rainAuction:normalizeRainAuction(ext.rainAuction)} : {}),
    ...(ext.caravan ? {caravan:readCaravan(ext.caravan)} : {}),
    ...(ext.tidings ? {tidings:readTidings(ext.tidings)} : {}),
    ...(normalizeBrothelState(ext.brothel) ? { brothel: normalizeBrothelState(ext.brothel)! } : {}),
    // 百业志是城镇铺面与斗兽场的活账：打过工、追过的线索与榜上积分跟着人换章走（老档没写过就不生成）
    ...(ext.courtyard?{courtyard:ext.courtyard}:{}),
    ...(ext.workshops?{workshops:ext.workshops}:{}),
    ...(ext.townVisit?{townVisit:ext.townVisit}:{}),
    ...(ext.partyMembers?.length?{partyMembers:normalizePartyMembers(ext.partyMembers)}:{}),
    ...(ext.townBag?{townBag:ext.townBag}:{}),
    ...(ext.bankVault?{bankVault:normalizeBankVault(ext.bankVault)}:{}),
    ...(ext.justice?{justice:normalizeJustice(ext.justice)}:{}),
    ...(ext.rumorMill?{rumorMill:normalizeRumorMill(ext.rumorMill)}:{}),
    ...(ext.townProps?{townProps:ext.townProps}:{}),
    ...(normalizeTownLifeState(ext.townLife) ? { townLife: normalizeTownLifeState(ext.townLife)! } : {}),
    // v3.62.0：市道（年景/行情/暗处市面温度）与通用交互进度跟着人走，换章不清空
    ...(ext.market ? { market: normalizeMarketState(ext.market) } : {}),
    ...(ext.verbs ? { verbs: normalizeVerbState(ext.verbs) } : {}),
    ...(ext.commissions ? { commissions: readBook(ext.commissions) } : {}),
    ...(ext.pacts ? { pacts: readPacts(ext.pacts) } : {}),
    ...(ext.pactNews ? { pactNews: readPactNews(ext.pactNews) } : {}),
    ...(ext.tasks ? { tasks: normalizeTaskState(ext.tasks) } : {}),
    ...(ext.consequences ? { consequences: normalizeConsequenceState(ext.consequences) } : {}),
    // v3.92.0：约定与店长优惠是「人」的账，跨章跟着走（已兑现/失信的也留着，因果账要认）
    ...(ext.tradeContracts?.length ? { tradeContracts: normalizeTradeContracts(ext.tradeContracts) } : {}),
    ...(ext.shopBuffs?.length ? { shopBuffs: normalizeShopBuffs(ext.shopBuffs) } : {}),
    ...(ext.shopRegistry ? { shopRegistry: normalizeShopRegistry(ext.shopRegistry) } : {}),
    ...(ext.blackMarketShop ? { blackMarketShop: normalizeBlackMarketShop(ext.blackMarketShop) } : {}),
    ...(ext.npcBiases?.length ? { npcBiases: normalizeNpcBiases(ext.npcBiases) } : {}),
    ...(normalizeJourney(ext.journey) ? { journey: normalizeJourney(ext.journey)! } : {}),
    // v3.51.0：玩家改过的固化提示词也跟着人走，换章不清空
    ...(ext.promptOverrides && Object.keys(normalizePromptOverrides(ext.promptOverrides)).length ? { promptOverrides: normalizePromptOverrides(ext.promptOverrides) } : {}),
    // 包 3：洞府修炼与月度世界奇遇跨章延续
    ...(ext.cultivationState ? { cultivationState: normalizeCultivationState(ext.cultivationState) } : {}),
    ...(ext.battleMemory ? {battleMemory:{locked:ext.battleMemory.locked,seen:ext.battleMemory.seen,aliases:ext.battleMemory.aliases,used:ext.battleMemory.used}} : {}),
    ...(ext.worldAutoEvents ? { worldAutoEvents: normalizeWorldAutoState(ext.worldAutoEvents) } : {}),
  };
}

/**
 * 只取因果种子（给 loadGameContext 合并 saga 跨章种子用）。
 * 注意：`GameSaga.causality` 存的是**裸数组**，而 `GameSession.extensions` 存的是三件套对象，
 * 两种形态都要认——只认一种就会让跨章因果悄悄丢失（而且不会报错，最难查）。
 */
export function causalityOnly(raw: unknown): CausalitySeed[] {
  let v: unknown = raw;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return [];
    }
  }
  if (Array.isArray(v)) return parseExtensions({ causality: v }).causality;
  return parseExtensions(v).causality;
}

function normalizeTaskRefresh(value: unknown): GameExtensions["taskRefresh"] {
  if (!value || typeof value !== "object") return;
  const { round, count, seed } = value as Record<string, unknown>;
  const valid = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (valid(round) && valid(count) && valid(seed)) return { round, count, seed };
}
