/**
 * 动作语义族 —— 把「没被 8 个基础动词认领的自由输入」归到有代价、有后果的族里
 *
 * 为什么需要这个文件（真实缺口，不是设计洁癖）：
 *   `verbs.ts` 只有 8 个基础动词（送礼/聊天/偷窃/杀死/切磋/论道/教诲/描述），
 *   其余一切自由输入都落进 `describe`，而 `describe` 的代价与好感增量**全是 0**：
 *     · `game-engine.ts` 的 `verbCost = BASE_VERBS[inferVerb(...)]?.costPeriods ?? 0` → 0
 *     · `relation-ledger.ts` 的 `deltasFor` 里 `if (input.verb === "describe") return []`
 *   于是「把他推下悬崖」「扇他一巴掌」「跪下求他」「骗他签下契书」这类
 *   **有明确对象、有明显社会后果**的行动，在账本上等于什么都没发生：
 *   好感不变、目击者不变、时间照旧走一段。玩家会觉得「我做的事，世界不认」。
 *
 *   这不是"要不要加动词"的问题——加动词会把入口越堆越窄；
 *   真正缺的是**分类**：动作落在哪个族，决定这一下有多难、会付出什么。
 *
 * 三条铁律（与 verbs.ts 一致，写在这里防止后来者加"世界常识"）：
 *   1. 只给代价与后果，**永不判断能不能**（能不能由 JEV 规则层与世界书决定）。
 *   2. 分不清就归 `other`（全零），宁可维持现状，也不凭空发明后果。
 *   3. 不按时间/地点/好感改写分类——同一个动作白天夜里都是同一族。
 */

/** 动作族：只描述"这是什么性质的动作"，不描述"能不能做" */
export type ActionFamily =
  | "violence" // 动手伤人
  | "coercion" // 以势压人（逼、威胁、押、拖）
  | "deceive" // 骗、冒充、设局
  | "guard" // 护、挡、救——把风险揽到自己身上
  | "dual" // 双修——以身为炉的亲密修炼，联动身体流
  | "plea" // 求、跪、认错、示弱
  | "intimate" // 亲近的身体接触
  | "stealth" // 潜行、潜伏、窃听、跟踪
  | "give" // 送、交、献
  | "trade" // 买、卖、换、典当
  | "skill" // 运功、修炼、出招（无对象）
  | "observe" // 看、听、查、打量
  | "move" // 走、去、离开
  | "other"; // 分不清——保持零后果

/** 与 VerbSpec 同形的代价与后果（供 verbCost / 关系账本直接消费） */
export interface FamilyProfile {
  family: ActionFamily;
  /** 时间代价：一天四段，半日=2 */
  costPeriods: number;
  risk: boolean;
  /** 判定难度修正（正=更容易）；这是"这一下有多难"，不是"能不能" */
  difficulty: number;
  relationSuccess: number;
  relationCost: number;
  relationFail: number;
  /** 账本里写给人看的一句原因 */
  reason: string;
}

/**
 * 各族的关键词表。
 *
 * 顺序即优先级：越重、越具体的族越靠前。
 * 「推下悬崖」同时含"推"与"下"，只归 violence 一处，不重复计。
 */
const FAMILY_WORDS: Array<{ family: ActionFamily; re: RegExp }> = [
  {
    family: "violence",
    re: /(抢劫|抢走|抢夺|打劫|劫财|杀|砍|捅|刺|劈|砸|揍|殴打|痛打|扇|耳光|踹|踢|推下|推落|掐|勒|摔|毒杀|下毒|下药|迷药|蒙汗药|烧死|毁掉|打伤|打断|打昏|打晕|砍死|捅死|揍死|动手)/,
  },
  {
    family: "coercion",
    re: /(逼|威胁|恐吓|要挟|勒索|胁迫|按住|揪住|拎起|抓住衣领|押着|拖走|绑|捆|堵住|架住|架在|架到|顶住|抵住|逼问|审问|狠话|点破|揭穿|当众说破|拆穿)/,
  },
  {
    family: "deceive",
    re: /(骗|诈|哄骗|蒙骗|冒充|假扮|伪造|设局|下套|做局|偷换|瞒着|谎称|虚报|引他上钩)/,
  },
  {
    family: "guard",
    re: /(挡下|挡在|护住|护着|护在|替他|替她|救下|救起|扶住|接住|背起)/,
  },
  {
    family: "plea",
    re: /(求|跪|哀求|恳求|服软|告饶|认错|赔罪|道歉|示弱|乞求|低头认错|求他)/,
  },
  {
    family: "dual",
    re: /(双修|合籍双修|阴阳双修|周天之礼|采补|欢好|云雨|行房|同衾|共赴巫山)/,
  },
  {
    family: "intimate",
    re: /(抱住|拥抱|亲|吻|牵|搂|依偎|靠在他|抚|摸脸|摸头|摸头发|贴上去|披上|披衣|盖上被子)/,
  },
  {
    family: "stealth",
    re: /(潜行|潜入|溜进|摸进|翻墙|翻窗|撬|躲|藏身|藏进|藏尸|拖进|埋了|埋掉|揣进|塞进怀里|收进袖|窃听|偷听|跟踪|尾随|屏息|蹲在暗处|戳了个洞)/,
  },
  {
    family: "give",
    re: /(送给|赠|献给|献上|递给|塞给|交给|奉上|供奉)/,
  },
  {
    family: "trade",
    re: /(买|卖|换取|换一|典当|押上|押在|抵押|赊|付钱|给钱|付账|结账|讨价|还价|出货|收货)/,
  },
  {
    family: "skill",
    re: /(运功|打坐|修炼|练功|凝气|吐纳|施展|施法|运气|出剑|掐诀|炼丹|炼器|参悟)/,
  },
  {
    family: "observe",
    re: /(看|望|打量|端详|观察|留意|察看|查探|探查|听|闻|嗅|摸一摸|摸了摸|翻看|审视|辨认|数了数|等他|等她|守着)/,
  },
  {
    family: "move",
    re: /(走向|走去|朝.+走|前往|去往|离开|动身|出发|赶路|跑|奔|回城|回屋|出城|上马|下马|进城|进山)/,
  },
];

/** 各族的代价与后果（数值与 BASE_VERBS / specForExtended 同量级，不另立一套口径） */
const PROFILES: Record<ActionFamily, Omit<FamilyProfile, "family">> = {
  violence: {
    costPeriods: 1,
    risk: true,
    difficulty: -20,
    relationSuccess: -8,
    relationCost: -5,
    relationFail: -4,
    reason: "你动了手，这一下结结实实地落在他身上",
  },
  coercion: {
    costPeriods: 1,
    risk: true,
    difficulty: -12,
    relationSuccess: -5,
    relationCost: -4,
    relationFail: -3,
    reason: "你是拿势压他，他嘴上应了，心里记下了",
  },
  dual: {
    costPeriods: 2, // 一场双修是半日功夫
    risk: true,
    difficulty: -5,
    relationSuccess: 6,
    relationCost: 2,
    relationFail: -4,
    reason: "你们行了阴阳周天之礼，气机相融，亲密质变",
  },
  deceive: {
    costPeriods: 0,
    risk: true,
    difficulty: -8,
    relationSuccess: -3,
    relationCost: -4,
    relationFail: -6,
    reason: "他信了；但要是哪天回过味来，这笔账会翻倍",
  },
  guard: {
    costPeriods: 1,
    risk: true,
    difficulty: -10,
    relationSuccess: 4,
    relationCost: 1,
    relationFail: -2,
    reason: "你把这一下揽到了自己身上，他看见了",
  },
  plea: {
    costPeriods: 0,
    risk: false,
    difficulty: 5,
    relationSuccess: 1,
    relationCost: 0,
    relationFail: -2,
    reason: "你把姿态放低了，他心里的秤动了一下",
  },
  intimate: {
    costPeriods: 0,
    risk: false,
    difficulty: -5,
    relationSuccess: 2,
    relationCost: 0,
    relationFail: -3,
    reason: "距离一下子近了，成与不成都在这一下",
  },
  stealth: {
    costPeriods: 1,
    risk: true,
    difficulty: -10,
    relationSuccess: 0,
    relationCost: -2,
    relationFail: -6,
    reason: "你贴着暗处走；被发现就不只是丢脸的事",
  },
  give: {
    costPeriods: 0,
    risk: false,
    difficulty: 5,
    relationSuccess: 3,
    relationCost: 1,
    relationFail: -1,
    reason: "东西到了他手上",
  },
  trade: {
    costPeriods: 0,
    risk: false,
    difficulty: 5,
    relationSuccess: 1,
    relationCost: 0,
    relationFail: -1,
    reason: "一手交钱一手交货，谁也不欠谁",
  },
  skill: {
    costPeriods: 1,
    risk: false,
    difficulty: 0,
    relationSuccess: 0,
    relationCost: 0,
    relationFail: 0,
    reason: "这一趟功夫花在自己身上",
  },
  observe: {
    costPeriods: 0,
    risk: false,
    difficulty: 0,
    relationSuccess: 0,
    relationCost: 0,
    relationFail: 0,
    reason: "你只是看着，没动",
  },
  move: {
    costPeriods: 1,
    risk: false,
    difficulty: 0,
    relationSuccess: 0,
    relationCost: 0,
    relationFail: 0,
    reason: "路走完了，人不一定还在原地",
  },
  other: {
    costPeriods: 0,
    risk: false,
    difficulty: 0,
    relationSuccess: 0,
    relationCost: 0,
    relationFail: 0,
    reason: "",
  },
};

/**
 * 判定一个动作属于哪一族。
 *
 * @param text 玩家原话（或动词拼出的行动句）
 * @param actionType 引擎侧的 actionType；`combat` 直接判为 violence
 */
export function classifyActionFamily(text: string, actionType?: string): ActionFamily {
  if (actionType === "combat") return "violence";
  if (actionType === "dual") return "dual";
  const t = String(text ?? "");
  if (!t.trim()) return "other";
  for (const { family, re } of FAMILY_WORDS) {
    if (re.test(t)) return family;
  }
  return "other";
}

/** 取族的代价与后果；`other` 返回全零档（与改动前逐字一致） */
export function familyProfile(family: ActionFamily): FamilyProfile {
  const p = PROFILES[family] || PROFILES.other;
  return { family: p.reason ? family : "other", ...p };
}

/**
 * 「落到 describe 的自由输入」该按什么算。
 *
 * 只有在**分得清族**且族本身有后果时才返回 profile；否则返回 null，
 * 调用方维持描述档的全零行为（不凭空发明代价）。
 */
export function profileForDescribe(
  text: string,
  actionType?: string,
): FamilyProfile | null {
  const family = classifyActionFamily(text, actionType);
  if (family === "other") return null;
  const p = familyProfile(family);
  const hasEffect =
    p.costPeriods !== 0 ||
    p.risk ||
    p.relationSuccess !== 0 ||
    p.relationCost !== 0 ||
    p.relationFail !== 0;
  return hasEffect ? p : null;
}
