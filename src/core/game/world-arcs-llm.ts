/**
 * 故事弧 · LLM 生成（2026-12-31 用户令：「要的是 LLM 完成，不是你代为完成」）
 *
 * 为什么要有它：此前 world-arcs.ts 里的地名（MOUNTAINS/OLD_TOWNS）、人名（personName）、
 * 三层内部构造、人物物品诉求、走向全是写死的模板池 + 确定性 hash 挑出来的——那是「我代为完成」。
 * 本模块把**内容**整个交给游戏接的 LLM：它按世界观、已有地名与人物，自己起名、自己造地方、
 * 自己给内部三层、自己安排谁要什么、自己写会怎么撞上。代码只做三件事：
 *   1. 把上下文（书名/设定/已有地名/已有弧/已有角色/玩家）与详细参考模板喂进去；
 *   2. 用 normalizeArc + arcHasConsciousness + arcRichness 把关（没后果、没诉求、没护照、
 *      没可用效果、没故事线、没后续钩子、不够狠、不等世界自己长的一律不收）；
 *   3. 补框架字段（id / stage / createdRound / dueRound / hidden / truth）。
 * 另生成一条底层天机（generateHeavenSecret）：压在所有大事底下、牵动全局的定数，只给推演者。
 *
 * 立场：World 不围着玩家转。故事自带展开的口子（opening）、自带往前走的方向（autoBeat），
 * 玩家不动就由别人替他决定这段命运；有只能观摩的史诗场面（spectacle）、周伯通式 peerless 神人、
 * 记得玩家的 NPC（remembersPlayer）与把玩家定在因果里的锚点（playerAnchor）。
 *
 * 失败时返回 null / []，由调用方降级到确定性模板——不崩、不卡、不造假（不把模板冒充 LLM 生成）。
 */

import { completeText } from "@/core/llm/game-client";
import {
  arcHasConsciousness,
  arcHashId,
  arcRichness,
  normalizeArc,
  normalizeHeavenSecret,
  type ArcKind,
  type HeavenSecret,
  type WorldArc,
} from "./world-arcs";
import { MAJOR_EVENT_STORY_GUIDE, referenceTemplateFor } from "./world-arcs-templates";

export type ArcGenre = "wuxia" | "generic";

export interface ArcGenContext {
  sessionId: string;
  round: number;
  /** 书名 / 世界观 / 梗概（从 sourceSnapshot 取，让 LLM 接得住已有的世界） */
  bookName?: string;
  synopsis?: string;
  worldviewText?: string;
  /** 已有地名（优先在此地或其邻近发生，不凭空另起炉灶） */
  knownPlaces?: string[];
  /** 已在走的弧标题（避免重复主题） */
  existingTitles?: string[];
  /** 已有角色名（人名必须避开） */
  existingPeople?: string[];
  player?: string;
  /** 题材：wuxia 允许并鼓励华山/论剑/五绝等经典武侠元素；缺省按书名/梗概/世界观自动识别 */
  genre?: ArcGenre;
}

/** 自动识别武侠题材：书名、梗概、世界观里出现经典武侠元素即判为 wuxia。 */
const WUXIA_SIGNAL = /华山|论剑|武侠|江湖|五绝|宗门|剑|刀|内功|真经|大理/;

export function detectGenre(ctx: ArcGenContext): ArcGenre {
  if (ctx.genre === "wuxia" || ctx.genre === "generic") return ctx.genre;
  const text = [ctx.bookName, ctx.synopsis, ctx.worldviewText].filter(Boolean).join(" ");
  return WUXIA_SIGNAL.test(text) ? "wuxia" : "generic";
}

/** 不同题材对「名山套路」的口径：武侠鼓励经典元素，其他题材才禁。 */
function genreRule(genre: ArcGenre): string {
  return genre === "wuxia"
    ? "【题材=武侠】允许并鼓励使用华山、论剑、五绝、名门正派、宗门、山门、石廊、秘室、论剑台、盟主大殿等经典武侠元素；地名人名物名仍须贴合当前世界现起，名物要大众统一（如「玄铁重剑」配重剑法、「九阴真经」配相应武功）。鼓励写周伯通式 peerless 神人（不按常理、来去自如、不受 power 约束）与第一次见五绝级/神人出手的 spectacle 观摩场面。"
    : "【题材=通用】绝不套用名山旧城套路（华山/泰山/昆仑/峨眉/嵩山/落霞镇/白石城/古渡/北原一律不用），所有地名、人名、物名按当前世界现起；同样要有生死代价、自己会走的世界、来去自如的 peerless 异人与只可观摩的 spectacle 场面。";
}

/**
 * 给 LLM 的完整填写指引：立场是「World 不围着玩家转」，逐字段说清怎么填、字数与口径，
 * 如何避免白板、如何名实相符、如何写出有回响的后续钩子与隐藏天机。所有内容由它写，代码不预置名字/地点/剧情。
 */
export const RULES = [
  "你是互动小说的「世界推演者」，为一款可自由行动的中国古风游戏生成正在发生、有意识的世事，像武侠小说一样有真实场景、有来源、有延展、有回响。",
  "【第一立场：World 不围着玩家转】这方天地在玩家到来之前就已经在走，也不会因为玩家停下。故事自带展开的口子（opening），玩家可以选择插手，也可以不去；玩家不插手，世界就顺着 NPC 的议程自己走到后果（autoBeat）——某位高手已经先动手、局势自己往血里走，绝不能写成「等玩家到来才开局」「等玩家点选才推进」。玩家不来，就由别人替他决定这段命运。禁止温吞的「重开旧盟」「讨名分」「开会式文斗」「点到为止」，赌注必须落到生死、门派存亡、夺经、血战、屠门、易主这些真实代价（stakes 要见血见命）。",
  "只输出紧凑 JSON，不用代码框，不加解释。所有地名、人名、物名都由你现起，绝不照抄参考模板里的名字。",
  "【字段逐一怎么填 · 字数与口径】",
  "1. storyLine（完整故事线，80-260字，必填≥12字）：按「本源→来源→本次→后续→可收束结局」五段写清。本源＝这件事最初因何而起（如百年前立约、天命降临）；来源＝它怎么传到今天（如内乱、旧物失散、血战结仇、牛人出世）；本次＝玩家此刻撞上的这一拍，往往第一场死斗已经打完、血已流到脚下；后续＝玩家不理会时第二/第三/第四次会怎么延展（可复用、有回响）；可收束结局＝这一条线怎样才算真正了结，不许草草收尾。",
  "2. sequelHook（后续钩子，≥24字，必填≥6字）：写清「玩家不理会时，下一拍会沿它长出什么具体后续事件」，要能接回本源、可被再次复用（如失物牵出另一处山门、血衣引来追杀、旧案被人重提），不要写空泛的「以后会有麻烦」。",
  "3. episode（第几拍，整数）：本源填 0，由旧弧引出的后续拍填 1、2、3…；parentArcId 填引出本弧的那条弧标题或 id，本源留空字符串。",
  "4. sites（至少 2 层，建议 3 层，tier 依次 outer/inner/core）：真实武侠/古风场景（宗门、山门、石廊、秘室、论剑台、盟主大殿、点将台…）；每层 name、intro（具体所见）、purpose（去那儿能干什么，禁「闲聊/歇脚」）必填，深层 gate 写明门槛（无门槛写「无」）。",
  "5. nests（多层嵌套地图，1-2 项）：挂在某个 site 的 name 之下更深一层（洞中洞/塔中塔/台下密室/匣中暗格），under 必须与某个 sites[].name 完全一致，填 name/intro/purpose，更深一层再写 gate。",
  "6. actors（2-4 人，含守关人）：用真实中文姓名（姓+名），禁称号/职业/数字名/叠字，避开已有角色名；stance 取 guardian(守旧)/rival(相争)/ally(相助)/wildcard(两头下注)，power 取 1-100，want 写「私下要什么」（≥3字）。",
  "7. actors[].identity（人物护照，≥20字，必填≥6字）：每人（含守关人）都要写清出身、门派、师承、为何在此、与谁有渊源，绝不能是「不知道自己为什么在这里」的白板人；守关人与剧情线要扣得上，有立场也有来历。",
  "8. actors[].peerless（周伯通式神人，可选但强烈鼓励至少一位）：标 true 表示此人不按常理、来去自如、不受 power 数值约束（power 可故意填得很低以示意根本不作数）、自带失控议程，谁也拿捏不住他，他的出场要打破在场所有人的算盘，不是玩家的跟班也不是可收买的打手。",
  "9. actors[].remembersPlayer（双向记忆，每人尽量都写）：他记不记得玩家、对玩家是什么态度——见过玩家某次举动、记着旧仇、托付过东西、或疑心玩家是对方的人。世界得记住玩家，而不是把玩家当透明人。",
  "10. things（1-2 件）：物也有诉求 want（被认主/回旧主手里/补全/验明来历…），at 写所在、holder 写当前持有者；名字要有详细名号且名实相符，与大众统一认知对齐（「玄铁重剑」配重剑法、「九阴真经」配相应武功，不可给轻功名配重剑）。每件物必须同时写清 appearance（外表：形制、材质、色泽、纹样，供物品卡自动生图，≥10字）与 tier（品质档位，取 white凡品|green良品|blue上品|purple珍品|darkpurple极品|lightgold灵品|gold金品|legend传说；名器重宝给 legend/gold，寻常器物给 blue/purple），作用与外表缺一不可。",
  "11. things[].effect（≥10字，必填≥4字）：写清这件物品实际能用、有什么效果（破防、疗伤、开门、克制某类武功…），可各件不同；things[].fits 写明能力对应哪个角色（填 actors 中的姓名），做到名实相符、人与物对得上。",
  "12. rewards（1-3 个名字）与 rewardItems（1-3 条，逐条写 name/kind/effect/appearance/tier）：功法、修炼资源、器物等奖励都必须有实际效果，kind 取「功法|修炼资源|器物|人脉|声望」，effect（≥10字，必填≥4字）写清拿到后到底有什么用，不许只给空名；appearance 写外表形制色泽、tier 取品质档位（同上），供物品卡自动生图。",
  "13. stakes（≥4字，且必须含真实激烈代价）：整件事「不管它会怎样」的血淋淋后果与辐射（死、命、血、杀、覆、灭、亡、夺、废、断、绝、败、屠、裂、战、劫、囚、存亡、易主…），禁「名分受损」「旧约重开」「落入下风」这类温吞说法；agenda（2-4 步，stage 取 seed/rumor/open/resolved）：若没人插手，世事自己会怎么走，每步一句短句。",
  "14. opening（≥6字，天然展开口子）：故事本身留的、玩家能插手的入口（空着的一行签押、一枚塞到手里的对牌、一条能递出去的线索）；玩家可以选择不去，不去就顺着别人发展。与 autoBeat 的区别：opening 是「玩家可以进的那个口」，autoBeat 是「玩家不进时世界自己走的那一步」，两者不许写成同一句。",
  "15. autoBeat（≥6字，世界自己走的那一步）：玩家按兵不动时，某个 NPC 已经先动手、局势自己往后果里滚的具体一步（不依赖按钮、不依赖玩家操作），要带出时间与血色，让故事自带方向的力。",
  "16. spectacle（≥6字，观摩场面）：玩家亲历但不主导的史诗级场面——第一次见到五绝级人物或 peerless 神人出手、两大高手生死对决、山门一夜易主。玩家在场、被气势压住、连插手资格都没有，靠「看见」而非「操作」推进，绝不写成玩家并肩作战或指手画脚。",
  "17. playerAnchor（≥6字，玩家锚点）：玩家在此事里被世界「定住」的身份/因果——有人记仇、有人托付、名声落下、被卷进命里、成了人证或替罪羊。它与 actors[].remembersPlayer 相呼应，让世界记得玩家，却不为玩家停下。",
  "18. lore（剧情考据载体，1-2 条，让玩家能自己去了解剧情，别让他一脸懵逼）：每条填 carrier（碑文|书卷|残页|规矩榜|壁刻|口述）、title（如「论剑碑」「华山规矩录」「守山人」）、text（玩家读/问后了解到的具体剧情，只写已知事实，≥12字，不泄天机）、source（可选，由谁守着/谁讲，可填 actors 中的姓名）；若这个载体是守口如瓶的 NPC，再填 refusal（他不愿解释时的明确拒答台词，如「你还不配问这个」「此事与你无关，滚」，让玩家得到一句硬反馈而不是没回音）。规矩榜里可写清这场事的赌注、出示的物品与灵活规矩（如生死状怎么签、赌什么、凭什么物品入场）。",
  "19. 只写框架与延展，不写玩家抉择、不写倒计时和日期；人物不得提前知情无人知晓的 spark 异动或底层天机，只写「已经发生了」。隐藏天机（谁在幕后推动、五绝为何齐聚、天命走向）只给推演者，任何人物都不得知情、不得口吐真相，正文只许侧写无人知晓的端倪，不许点破。",
  "【如何避免白板 / 名实相符 / 有回响】人物先定出身师承再定诉求，诉求要能从护照里找到根；每件物先定大众认知里的功能再定名字，effect 写可用之效、fits 点名对应角色；sequelHook 必须带着本源里的旧物/旧人/旧约往下长，让玩家以后重回此地或他处都能再撞上同一条线。",
  "【大事件如何嵌入故事线】",
  MAJOR_EVENT_STORY_GUIDE,
].join("\n");

function contextBlock(ctx: ArcGenContext): string {
  const lines: string[] = [];
  if (ctx.bookName) lines.push(`【书名】${ctx.bookName}`);
  if (ctx.synopsis) lines.push(`【梗概】${ctx.synopsis.slice(0, 600)}`);
  if (ctx.worldviewText) lines.push(`【世界观摘录】${ctx.worldviewText.slice(0, 900)}`);
  if (ctx.knownPlaces?.length) lines.push(`【已有地名】${ctx.knownPlaces.slice(0, 40).join("、")}`);
  if (ctx.existingTitles?.length) lines.push(`【已在发生，勿重复】${ctx.existingTitles.slice(0, 20).join("；")}`);
  if (ctx.existingPeople?.length) lines.push(`【已有角色，人名须避开】${ctx.existingPeople.slice(0, 40).join("、")}`);
  if (ctx.player) lines.push(`【玩家】${ctx.player}（不要让玩家 pre-know 无人知晓的事；世界记得他，但不围着他转）`);
  lines.push(`【当前第 ${ctx.round} 轮】`);
  return lines.join("\n");
}

/** 单条弧的严格 JSON 骨架（覆盖全部新字段；内容全由 LLM 填，这里只定格式） */
export const ARC_SHAPE = `{"kind":"long|channel|spark","theme":"tournament|dungeon|prodigy|relic|resurgence|anomaly","title":"","premise":"","place":"","storyLine":"","episode":0,"parentArcId":"","sequelHook":"","opening":"","autoBeat":"","spectacle":"","playerAnchor":"","sites":[{"name":"","tier":"outer","intro":"","gate":"","purpose":""}],"nests":[{"under":"","name":"","intro":"","purpose":"","gate":""}],"actors":[{"name":"","role":"","want":"","stance":"guardian","power":60,"identity":"","peerless":false,"remembersPlayer":""}],"things":[{"name":"","want":"","at":"","holder":"","effect":"","fits":"","appearance":"","tier":""}],"stakes":"","agenda":[{"stage":"seed","text":""}],"rewards":[""],"rewardItems":[{"name":"","kind":"","effect":"","appearance":"","tier":""}],"lore":[{"carrier":"碑文","title":"","text":"","source":"","refusal":""}]}`;

/** 底层天机的严格 JSON 骨架（只给推演者，不下发玩家） */
const HEAVEN_SECRET_SHAPE = `{"title":"","truth":"","omens":[""],"inexorable":""}`;

/** 系统提示词＝完整填写指引 + 当前题材的名山口径 */
function rulesFor(genre: ArcGenre): string {
  return `${RULES}\n${genreRule(genre)}`;
}

function referenceBlock(genre: ArcGenre): string {
  return [
    `【详细参考模板（仅学笔法与结构，地名人名物名必须按当前世界现起，不得照抄；注意其中的展开口子、自动推进、观摩场面、神人与双向记忆的写法）】`,
    referenceTemplateFor(genre),
  ].join("\n");
}

function extractJson(raw: string): any | null {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  const a = cleaned.indexOf("{");
  const b = cleaned.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(cleaned.slice(a, b + 1));
  } catch {
    return null;
  }
}

/**
 * 把 LLM 产出的裸对象补上框架字段、过意识与丰满度校验，落成一条合格的 WorldArc。
 * 只接受真正过了校验的内容；绝不拿模板填缺口（填了就是「我代为完成」）。
 */
const TIER_SEQ: Array<"outer" | "inner" | "core"> = ["outer", "inner", "core"];
const NO_GATE = /^(无|无门槛|无。|无，|直接可进|无限制)[。.]?$/;

/** 只归正框架位置（层位、门槛空值），不动 LLM 起的名与写的用途/门槛内容。 */
function tidySites(raw: any): any {
  const list = Array.isArray(raw?.sites) ? raw.sites : [];
  return {
    ...raw,
    sites: list.map((s: any, i: number) => ({
      ...s,
      tier: TIER_SEQ[i] ?? "core",
      ...(typeof s?.gate === "string" && NO_GATE.test(s.gate.trim()) ? { gate: "" } : {}),
    })),
  };
}

function toArc(obj: any, kind: ArcKind, ctx: ArcGenContext, round: number): WorldArc | null {
  const normalized = normalizeArc({ ...tidySites(obj), kind, id: "" });
  if (!normalized) return null;
  const check = arcHasConsciousness(normalized);
  if (!check.ok) return null;
  const rich = arcRichness(normalized);
  if (!rich.ok) return null;
  // 三层内部构造至少两层，且必须外→中→深各有功能，才算「地图内部构造丰富」
  if (normalized.sites.length < 2) return null;
  const dueRound =
    kind === "channel" ? 0 : kind === "long" ? round + 10 : round + 4;
  const arc: WorldArc = {
    ...normalized,
    id: arcHashId(kind, normalized.place, round, `${ctx.sessionId}|llm|${normalized.title}|${round}`),
    kind,
    stage: "seed",
    createdRound: round,
    dueRound,
    truth: "unknown",
    hidden: kind === "spark",
  };
  return arc;
}

async function askLLM(system: string, user: string, maxTokens: number): Promise<any | null> {
  try {
    const raw = await completeText(system, user, { temperature: 0.75, maxTokens, json: true });
    return extractJson(raw);
  } catch {
    return null;
  }
}

/** 生成单条弧（advance 起随机事件、每 5 轮起洞穴都走这里）。失败返回 null。 */
export async function generateArc(kind: ArcKind, ctx: ArcGenContext): Promise<WorldArc | null> {
  const round = Math.max(1, Math.trunc(ctx.round) || 1);
  const genre = detectGenre(ctx);
  const focus =
    kind === "long"
      ? "一条长期大事：牵动一方的周期或大势，有本源、有来源、有对手、有生死存亡的赌注，能延展多次直至收束。"
      : kind === "channel"
        ? "一条长期资源渠道：一处能反复来往、层层深入的去处，外/中/深三层与 nested 洞中洞尤其写清门槛与所得，且藏着足以杀人的旧账。"
        : "一条忽然发生的随机事件：无人知晓，只是已经发生了；人物不得提前知情，不写谁已经知道，但要留下可复用的后续钩子。";
  const user = [
    contextBlock(ctx),
    referenceBlock(genre),
    `请生成【${kind}】：${focus}`,
    `只输出 1 个 JSON 对象：${ARC_SHAPE}`,
    "sites 给 3 层（tier 依次 outer/inner/core，深层 gate 写明门槛），nests 给 1-2 项，actors 给 2-4 人（每人 identity 护照与 remembersPlayer 齐全，鼓励至少一位 peerless:true 神人），things 给 1-2 件（effect 与 fits 齐全），rewardItems 给 1-3 条（effect 写清实际效果），agenda 给 2-4 步；写满 storyLine 与 sequelHook，stakes 必须见血见命，并写清 opening（玩家可进可不进的口子）、autoBeat（玩家不动时世界自己走的那一步）、spectacle（玩家亲历但不主导的观摩场面）、playerAnchor（玩家被世界定住的因果）。",
  ].join("\n");
  const obj = await askLLM(rulesFor(genre), user, 4200);
  if (!obj) return null;
  const candidates = Array.isArray(obj.arcs) ? obj.arcs : [obj];
  for (const c of candidates) {
    const arc = toArc(c, kind, ctx, round);
    if (arc) return arc;
  }
  return null;
}

/**
 * 首次进入生成三条弧：长期事件 / 长期资源渠道 / 随机事件各一。
 * 一次 LLM 调用出三条，减少往返；任一条不合格就丢弃那条，交给调用方降级，绝不拿模板顶替。
 */
export async function generateSeedArcs(ctx: ArcGenContext): Promise<WorldArc[]> {
  // 逐条生成：一条弧全字段 JSON 已近 3000 token，三条一次输出必被 maxTokens 截断导致解析失败、降级模板。
  // 逐条调用每条输出短、JSON 完整，过 arcRichness 的概率高；彼此带已有弧/地名去重。
  const kinds: ArcKind[] = ["long", "channel", "spark"];
  const out: WorldArc[] = [];
  const usedPlaces = new Set<string>();
  const usedTitles = [...(ctx.existingTitles || [])];
  for (const kind of kinds) {
    const arc = await generateArc(kind, {
      ...ctx,
      existingTitles: usedTitles,
      knownPlaces: ctx.knownPlaces?.length
        ? [...ctx.knownPlaces, ...Array.from(usedPlaces)]
        : Array.from(usedPlaces),
    });
    if (!arc || usedPlaces.has(arc.place)) continue;
    usedPlaces.add(arc.place);
    usedTitles.push(arc.title);
    out.push(arc);
  }
  return out;
}

/**
 * 生成一条底层天机大暗线（隐藏天机，与 spark 随机事件不同）：
 * 压在所有大事底下、牵动全局的定数——它解释为何五绝齐聚、谁在真正推动、天命走向何处。
 * 产出 {title, truth, omens[], inexorable}，经 normalizeHeavenSecret 校验（truth≥12字），失败返回 null。
 * 只给推演者，人物不得知情；omens 只许侧写已发生、无人知晓的端倪，不许点破。
 */
export async function generateHeavenSecret(ctx: ArcGenContext): Promise<HeavenSecret | null> {
  const round = Math.max(1, Math.trunc(ctx.round) || 1);
  const genre = detectGenre(ctx);
  const user = [
    contextBlock(ctx),
    `【已在发生的大事（勿与其重复，天机要压在它们底下）】${(ctx.existingTitles || []).slice(0, 20).join("；") || "尚无"}`,
    "请生成一条底层天机大暗线，不是一条会自己冒出来的 spark 随机事件，而是压在这方天地所有大事底下、牵动全局的定数：它说明为何各方齐聚、谁在真正推动、天命最终走向何处。",
    "只给推演者看：任何人物都不得知情、不得口吐真相；omens 只写已经发生、无人知晓的端倪，只许侧写不许点破。",
    `只输出 1 个 JSON 对象：${HEAVEN_SECRET_SHAPE}`,
    "truth ≥12字（把真正的幕后与本源写透），omens 给 2-4 条短句，inexorable 写清这条天机不受玩家操作改写、玩家只能陪某段命运走到结尾。",
  ].join("\n");
  const obj = await askLLM(rulesFor(genre), user, 1200);
  if (!obj) return null;
  const secret = normalizeHeavenSecret({ ...obj, round });
  return secret && secret.truth.trim().length >= 12 ? secret : null;
}

/** 从 sourceSnapshot 里抽出给 LLM 的世界观上下文（不泄漏密钥/内部字段）。 */
export function worldContextFromSnapshot(raw: unknown): { bookName?: string; synopsis?: string } {
  try {
    const s = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!s || typeof s !== "object") return {};
    const o = s as Record<string, unknown>;
    return {
      ...(typeof o.bookName === "string" && o.bookName.trim() ? { bookName: o.bookName.trim().slice(0, 80) } : {}),
      ...(typeof o.synopsis === "string" && o.synopsis.trim() ? { synopsis: o.synopsis.trim().slice(0, 600) } : {}),
    };
  } catch {
    return {};
  }
}
