/**
 * 故事弧（2026-12-31）——「有意识的随机事件」
 *
 * 用户原话（拆解）：
 *  - 「不能给我生成一个酒馆，里面的人天天在这喝酒，我进去只能喝杯酒就走，没有任何后续剧情」；
 *  - 「剧情库整体必须是随机进行的，且都是有意识的剧情，毫无重复感，具备延展性」；
 *  - 三类：① 长期事件（华山论剑）② 长期资源渠道（副本，外城/内城/里城）③ 随机事件（最珍贵：
 *    天命/反派系统/神兵天降，**没人知道，只是发生了**，提醒一句）。
 *  - 「不需要写抉择与结局，只要一个框架：地方、物品、每个人要干什么，堆到一起自己就会出戏」。
 *
 * 因此每条弧都必须过「意识检查」arcHasConsciousness：
 *  - stakes（不动它会怎样）非空 —— 没有后果的事不生成；
 *  - 每个 actor 都有 want（他要什么）—— 没有诉求的人不入场；
 *  - 每个 site 都有 purpose（去那儿能干什么）—— 没有功能的地方不生成；
 *  - agenda 至少一步 —— 玩家不理会，世界自己会走。
 *
 * 纯函数、确定性（hash 种子伪随机）：看起来随机，回放完全一致。
 */

import { appendFacts, factHash, type WorldFact } from "./world-facts";

export type ArcKind = "long" | "channel" | "spark";
export type ArcTheme =
  | "tournament"
  | "dungeon"
  | "prodigy"
  | "relic"
  | "resurgence"
  | "anomaly";
export type ArcStage = "seed" | "rumor" | "open" | "active" | "resolved" | "expired";
export type ArcTier = "outer" | "inner" | "core";
export type ArcStance = "guardian" | "rival" | "ally" | "wildcard";

export interface ArcSite {
  name: string;
  tier: ArcTier;
  intro: string;
  /** 进这一层要过什么关（空＝直接可进） */
  gate?: string;
  purpose: string;
}

export interface ArcActor {
  name: string;
  role: string;
  /** 他要什么 —— 必填；没有诉求的人不许生成 */
  want: string;
  stance: ArcStance;
  power: number;
  /** 护照（2026-12-31 丰满化）：出身/门派/师承/为何在此，杜绝「白板人」 */
  identity?: string;
  /** 神人（2026-12-31 智展开）：周伯通式角色，不按常理、来去自如、不受 power 约束 */
  peerless?: boolean;
  /** 他记不记得玩家、对玩家是什么态度（双向记忆：角色得记住玩家） */
  remembersPlayer?: string;
}

export interface ArcAgenda {
  stage: ArcStage;
  text: string;
}

/**
 * 物品（2026-12-31）：物也有诉求。
 * 「让地点、人物、物品各带诉求相互触发剧情」——物不是奖励清单里的一行字：
 * 它想要什么（被认主 / 回到旧主手里 / 被拔出 / 被验明），才会跟人的诉求撞上。
 */
export interface ArcThing {
  name: string;
  /** 这东西要什么 —— 必填（有东西必有诉求） */
  want: string;
  /** 在哪（地方 / 层级 / 去处） */
  at?: string;
  /** 现在在谁手里 */
  holder?: string;
  /** 名实相符的可用效果（2026-12-31 丰满化）：这物品究竟能做什么、对谁生效 */
  effect?: string;
  /** 谁配得上用它 / 能力对应哪个角色（名实相符、大众统一认知） */
  fits?: string;
  /** 外表（2027-01-01）：形制/材质/色泽，供物品卡自动生图，与 effect「作用」缺一不可 */
  appearance?: string;
  /** 品质档位（2027-01-01，见 ARTIFACT_TIERS）：决定物品卡是否达到自动生图阈值 */
  tier?: string;
}

/** 奖励（2026-12-31 丰满化）：功法/修炼资源/器物都必须有实际效果，不是空名 */
export interface ArcReward {
  name: string;
  /** 功法 / 修炼资源 / 器物 / 人脉 / 声望… */
  kind: string;
  /** 拿到后到底有什么用 —— 必填 */
  effect: string;
  /** 外表（2027-01-01）：形制/材质/色泽，供物品卡自动生图 */
  appearance?: string;
  /** 品质档位（2027-01-01）：决定物品卡是否达到自动生图阈值 */
  tier?: string;
}

/** 多层嵌套地图（2026-12-31 丰满化）：site 之内还能再展开的层，如「洞中洞」「塔中塔」 */
export interface ArcNest {
  /** 挂在哪个 site 名之下 */
  under: string;
  name: string;
  intro: string;
  purpose: string;
  /** 更深的门槛 */
  gate?: string;
}

/**
 * 剧情考据载体（2026-12-31 三轮）：让玩家「自己去了解剧情」的确定性入口。
 * 书卷 / 碑文 / 规矩榜 / 守山人口述……玩家可读、可问，不再是提示词里的一句空口径。
 * 即便 NPC 不愿解释，也必须有 refusal（「你不配问」这类明确反馈），杜绝玩家一脸懵逼。
 */
export interface ArcLore {
  /** 载体形式：碑文 / 书卷 / 残页 / 规矩榜 / 壁刻 / 口述 */
  carrier: string;
  /** 载体名（如「论剑碑」「华山规矩录」「守山人」） */
  title: string;
  /** 玩家读/问后能了解到的剧情内容（只写已知事实，不泄天机） */
  text: string;
  /** 可选：由谁守着 / 谁讲（可指向某 actor 名） */
  source?: string;
  /** 可选：不愿解释时的拒答台词，让玩家得到明确反馈而非无回应 */
  refusal?: string;
}

export interface WorldArc {
  id: string;
  kind: ArcKind;
  theme: ArcTheme;
  title: string;
  premise: string;
  place: string;
  truth: "true" | "false" | "unknown";
  stage: ArcStage;
  createdRound: number;
  /** 过期轮次；0＝常驻（长期资源渠道不过期） */
  dueRound: number;
  sites: ArcSite[];
  actors: ArcActor[];
  /** 物也有诉求（缺省空数组＝脏档/旧弧，容错通过） */
  things: ArcThing[];
  /** 不动它会怎样 */
  stakes: string;
  agenda: ArcAgenda[];
  rewards: string[];
  /** 无人知晓：只提醒推演者，不进任何角色视野 */
  hidden: boolean;
  revRound?: number;

  /* ── 延展与回响（2026-12-31 丰满化，全可选，旧档容错） ── */
  /** 完整故事线：本源→来源→本次→后续→可收束的结局，给 LLM 一条清晰主线 */
  storyLine?: string;
  /** 这条弧由哪一条弧引出（本源/上一拍的后续），有来源就有回响 */
  parentArcId?: string;
  /** 后续钩子：玩家不理会时，下一拍会沿它长出的后续事件（可复用、有回响） */
  sequelHook?: string;
  /** 已延续到第几拍（0＝本源，1＝第一次后续…） */
  episode?: number;
  /** 结构化奖励（名字+类别+实际效果）；与 rewards 并列，有则展示效果 */
  rewardItems?: ArcReward[];
  /** 多层嵌套地图：site 之内还能再展开的层 */
  nests?: ArcNest[];

  /* ── 智展开（2026-12-31 二轮，全可选，旧档容错） ── */
  /** 天然展开口子：故事本身留的、玩家能插手的入口；玩家可以选择不去，不去就顺着别人发展 */
  opening?: string;
  /** 玩家不动时，世界自己会走的那一步（不依赖按钮/玩家操作，故事自带方向的力） */
  autoBeat?: string;
  /** 观摩：玩家亲历但不主导的史诗级场面（第一次见到五绝级/神人、两大高手对决…） */
  spectacle?: string;
  /** 玩家锚点：玩家在此事里被世界「定住」的身份/因果（有人记仇、有人托付、名声落下） */
  playerAnchor?: string;
  /** 剧情考据载体：书卷/碑文/规矩榜/NPC 口述，供玩家自己去了解剧情（含拒答反馈） */
  lore?: ArcLore[];
}

/** 底层天机（2026-12-31 智展开）：压在世界底下、牵动所有大事的一条暗线，只给推演者看端倪 */
export interface HeavenSecret {
  id: string;
  /** 天机标题（推演者内部称谓，不下发玩家） */
  title: string;
  /** 真正的幕后/本源：为何五绝齐聚、谁在推动、天命走向 */
  truth: string;
  /** 已经发生的、无人知晓的端倪（只许侧写，不许点破） */
  omens: string[];
  /** 天机不受玩家操作改写：玩家能做的只是陪某段命运走到结尾 */
  inexorable: string;
  round: number;
}

export const MAX_ARCS = 12;

export const ARC_KIND_LABEL: Record<ArcKind, string> = {
  long: "长期事件",
  channel: "长期资源渠道",
  spark: "随机事件",
};

export const ARC_STAGE_LABEL: Record<ArcStage, string> = {
  seed: "已起念",
  rumor: "初闻风声",
  open: "正当时",
  active: "已入局",
  resolved: "已了结",
  expired: "已落幕",
};

export const ARC_TIER_LABEL: Record<ArcTier, string> = {
  outer: "外城",
  inner: "内城",
  core: "里城",
};

/* ── 阶段轨 / 可入局（2026-12-31 体验）──────────────────────── */

export type ArcStepKey = "seed" | "rumor" | "open" | "active";

export interface ArcProgressStep {
  key: ArcStepKey;
  label: string;
  reached: boolean;
  current: boolean;
}

const PROGRESS_STEPS: Array<{ key: ArcStepKey; label: string }> = [
  { key: "seed", label: ARC_STAGE_LABEL.seed },
  { key: "rumor", label: ARC_STAGE_LABEL.rumor },
  { key: "open", label: ARC_STAGE_LABEL.open },
  { key: "active", label: ARC_STAGE_LABEL.active },
];

/** 一条弧走到哪了：四步轨（已起念→初闻风声→正当时→已入局）；了结/落幕后四步都算走过、无当前步。 */
export function arcProgress(arc: WorldArc): ArcProgressStep[] {
  const ended = arc.stage === "resolved" || arc.stage === "expired";
  const idx = ended ? PROGRESS_STEPS.length - 1 : PROGRESS_STEPS.findIndex((s) => s.key === arc.stage);
  return PROGRESS_STEPS.map((s, i) => ({
    key: s.key,
    label: s.label,
    reached: ended ? true : i <= idx,
    current: !ended && i === idx,
  }));
}

/**
 * 能不能「入局」：只有已出风声的可见弧（初闻风声 / 正当时）。
 * 已起念＝还没人知道；隐藏随机事件＝无人知晓；已入局/已了结/已落幕＝不用再入。
 */
export function canEnterArc(arc: WorldArc): boolean {
  if (arc.hidden) return false;
  return arc.stage === "rumor" || arc.stage === "open";
}

export const ARC_STANCE_LABEL: Record<ArcStance, string> = {
  guardian: "守关",
  rival: "争利",
  ally: "可结",
  wildcard: "变数",
};

const KINDS: ArcKind[] = ["long", "channel", "spark"];
const THEMES: ArcTheme[] = ["tournament", "dungeon", "prodigy", "relic", "resurgence", "anomaly"];
const STAGES: ArcStage[] = ["seed", "rumor", "open", "active", "resolved", "expired"];
const TIERS: ArcTier[] = ["outer", "inner", "core"];
const STANCES: ArcStance[] = ["guardian", "rival", "ally", "wildcard"];

/* ── 确定性伪随机 ─────────────────────────────────────────── */

export function makeRng(seed: string): () => number {
  let i = 0;
  return () => {
    i += 1;
    return factHash(`${seed}#${i}`) / 0xffffffff;
  };
}

function pick<T>(rng: () => number, list: T[]): T {
  return list[Math.floor(rng() * list.length) % list.length];
}

/** 人名池：普通中文姓名，刻意避开知名小说原著人物。 */
const SURNAMES = ["沈", "陆", "顾", "裴", "谢", "温", "江", "闻", "宁", "柳", "宋", "贺", "虞", "桑", "阮", "霍"];
const GIVEN = ["砚秋", "长庚", "子陵", "青梧", "照野", "怀山", "听雨", "行简", "斩雪", "折枝", "如晦", "半城", "问渠", "观澜", "拾星", "渡舟"];

function personName(rng: () => number, used: Set<string>): string {
  for (let i = 0; i < 30; i++) {
    const n = pick(rng, SURNAMES) + pick(rng, GIVEN);
    if (!used.has(n)) {
      used.add(n);
      return n;
    }
  }
  const fallback = pick(rng, SURNAMES) + pick(rng, GIVEN) + "生";
  used.add(fallback);
  return fallback;
}

export function arcHashId(kind: ArcKind, place: string, round: number, seed: string): string {
  return `arc_${factHash(`${kind}|${place}|${round}|${seed}`).toString(36)}`;
}

/* ── 校验 ─────────────────────────────────────────────────── */

/** 空话/摆烂生成：只喝酒、纯闲聊、无所事事的地方，一律不算「有意识」。 */
const BORING = /^(?:喝酒|闲聊|歇脚|喝茶|闲坐|无事)\s*$/;

export function arcHasConsciousness(arc: WorldArc): { ok: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!arc.title.trim() || BORING.test(arc.title.trim())) missing.push("title");
  if (arc.premise.trim().length < 6) missing.push("premise");
  if (!arc.place.trim()) missing.push("place");
  if (arc.stakes.trim().length < 4) missing.push("stakes");
  if (arc.rewards.length === 0) missing.push("rewards");
  if (!arc.sites.length) missing.push("sites");
  for (const [i, s] of arc.sites.entries()) {
    if (!s.name.trim() || !s.purpose.trim() || BORING.test(s.purpose.trim())) missing.push(`sites[${i}].purpose`);
  }
  if (!arc.actors.length) missing.push("actors");
  for (const [i, a] of arc.actors.entries()) {
    if (!a.name.trim() || a.want.trim().length < 3) missing.push(`actors[${i}].want`);
  }
  // 物也有诉求：有物就必须说清它要什么，不许只当奖励清单里的一行字
  for (const [i, t] of (arc.things || []).entries()) {
    if (!t.name.trim() || !t.want.trim() || t.want.trim().length < 3) missing.push(`things[${i}].want`);
  }
  if (!arc.agenda.length) missing.push("agenda");
  return { ok: missing.length === 0, missing };
}

/**
 * 丰满度检查（2026-12-31 用户令）：LLM 生成的弧必须过这一关才收。
 * 要求：完整故事线、人物护照（为何在此）、物品可用效果、奖励实际效果、后续钩子、多层嵌套。
 * 旧档/模板弧不强制走这里，只有 LLM 生成路径调用。
 */
export function arcRichness(arc: WorldArc): { ok: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!arc.storyLine || arc.storyLine.trim().length < 12) missing.push("storyLine");
  for (const [i, a] of arc.actors.entries()) {
    if (!a.identity || a.identity.trim().length < 6) missing.push(`actors[${i}].identity`);
  }
  for (const [i, t] of (arc.things || []).entries()) {
    if (!t.effect || t.effect.trim().length < 4) missing.push(`things[${i}].effect`);
    // 作用 + 外表（2027-01-01）：物品卡自动生图要有可画的外表依据，不能只给作用
    if (!t.appearance || t.appearance.trim().length < 4) missing.push(`things[${i}].appearance`);
  }
  const rewards = arc.rewardItems || [];
  if (!rewards.length && !arc.sequelHook) missing.push("rewards/sequelHook");
  for (const [i, r] of rewards.entries()) {
    if (!r.effect || r.effect.trim().length < 4) missing.push(`rewardItems[${i}].effect`);
  }
  if (!arc.sequelHook || arc.sequelHook.trim().length < 6) missing.push("sequelHook");
  // 智展开（2026-12-31 二轮/三轮）：故事本身要留展开的口子、玩家不动时世界自己会长、
  // 有可观摩的场面；角色得记住玩家、至少一位周伯通式神人、玩家被世界定住——皆为确定性门槛，
  // 不靠提示词口径。LLM 漏填就丢弃，绝不拿模板顶替。
  if (!arc.opening || arc.opening.trim().length < 6) missing.push("opening");
  if (!arc.autoBeat || arc.autoBeat.trim().length < 6) missing.push("autoBeat");
  if (!arc.spectacle || arc.spectacle.trim().length < 6) missing.push("spectacle");
  if (!arc.actors.some((a) => a.remembersPlayer && a.remembersPlayer.trim().length >= 4)) {
    missing.push("remembersPlayer");
  }
  if (!arc.playerAnchor) missing.push("playerAnchor");
  if (!arc.actors.some((a) => a.peerless === true)) missing.push("peerless");
  // 激烈度：赌注不能是「讨名分」这类温吞文斗，得有真实代价（生死/存亡/血/夺/覆灭/绝…）
  if (!/死|命|血|杀|覆|灭|亡|夺|废|断|绝|败|屠|裂|战|劫|囚|废掉|身败|存亡|易主|易帜|归谁|归属|生死/.test(arc.stakes)) {
    missing.push("stakes:intensity");
  }
  // 剧情可了解途径（2026-12-31 三轮）：至少一条可读正文（碑文/书卷/规矩榜）供玩家了解剧情，
  // 且至少一条 NPC「不配/拒绝」明确反馈，杜绝「玩家一脸懵逼」。
  if (!arc.lore?.some((l) => (l.text || "").trim().length >= 8)) missing.push("lore:text");
  if (!arc.lore?.some((l) => (l.refusal || "").trim().length >= 6)) missing.push("lore:refusal");
  return { ok: missing.length === 0, missing };
}

/**
 * 降级模板确定性补齐（2026-12-31 三轮）：LLM 不可用而退回写死模板时，模板弧同样要带
 * 角色护照/记得玩家/神人、展开口子/世界自走/观摩/玩家锚点、以及「自己去打听」的剧情考据
 * 载体（含 NPC「不配」拒答）——不能让降级路径退化成「白板人 + 一脸懵逼」。
 * 内容全部从弧自身已有字段派生，不另造具体剧情；只作用于模板函数，LLM 路径（toArc）
 * 不调用它，缺字段仍由 arcRichness 拒收。
 */
function enrichTemplateArc(arc: WorldArc): WorldArc {
  const place = arc.place;
  const stakes = arc.stakes;
  const actors: ArcActor[] = arc.actors.map((a, i) => ({
    ...a,
    identity: a.identity || `${place}${a.role}一脉出身，因「${stakes.slice(0, 24)}」与此处旧事缠在一起，故身在局中`,
    remembersPlayer: a.remembersPlayer || `记得玩家曾在${place}现身，记着他的来路，却不为他改半分主意`,
    ...(i === arc.actors.length - 1
      ? { peerless: true, identity: `${a.identity || ""}；行踪无定、不按常理，谁也拿捏不住`.trim().slice(0, 120) }
      : {}),
  }));
  // 物品「作用 + 外表」确定性补齐（2027-01-01）：模板物品也要有可画的外表与品质档位，
  // 让物品卡自动生图在降级路径同样有据可依；从名字与诉求派生，不另造剧情。
  const things: ArcThing[] = arc.things.map((t) => ({
    ...t,
    appearance: t.appearance || `${t.name}：依${place}旧制打造的器物，形制端正、色泽沉稳，细处可见使用痕迹`,
    tier: t.tier || (t.want.length >= 10 ? "purple" : "blue"),
  }));
  const rewardItems: ArcReward[] | undefined = arc.rewardItems?.map((r) => ({
    ...r,
    appearance: r.appearance || `${r.name}：按${place}规矩封存的${r.kind}，外观素净而纹样清晰`,
    tier: r.tier || "purple",
  }));
  const gate = actors.find((a) => a.stance === "guardian") || actors[0];
  const lore: ArcLore[] = [
    {
      carrier: "规矩榜",
      title: `${place}·旧例`,
      text: `${arc.premise} 赌注：${stakes}`.slice(0, 240),
      ...(gate ? { source: gate.name } : {}),
    },
    ...(gate
      ? [
          {
            carrier: "口述",
            title: gate.name,
            text: "",
            source: gate.name,
            refusal: `「${place}这点门道，你还不够格问我；先掂量自己接不接得住，再来打听。」`,
          },
        ]
      : []),
  ];
  return {
    ...arc,
    actors,
    things,
    ...(rewardItems?.length ? { rewardItems } : {}),
    opening:
      arc.opening ||
      `${place}留着一处可插手的口子：玩家可趁局势未定递一句话、押一件凭信，也可袖手旁观；不去，自有人替他填这一格`,
    autoBeat:
      arc.autoBeat ||
      `玩家按兵不动，${place}的事也会顺着各人诉求自己往「${stakes.slice(0, 26)}」走，不等任何人点头`,
    spectacle:
      arc.spectacle ||
      `玩家在${place}旁观到一位来去无章法的高手出手，气势压得在场无人敢拦，只能看着，连插手的资格都没有`,
    playerAnchor:
      arc.playerAnchor ||
      `玩家被卷进${place}这桩事里，有人记下他的来历、有人把他当人证，名声与因果一并落在身上`,
    lore: arc.lore?.length ? arc.lore : lore,
  };
}

/* ── 模板 ─────────────────────────────────────────────────── */

function makeTournament(seed: string, place: string, round: number): WorldArc {
  const rng = makeRng(seed + "|tournament");
  const used = new Set<string>();
  const period = pick(rng, [30, 50, 100]);
  const host = personName(rng, used);
  const holder = personName(rng, used);
  const challenger = personName(rng, used);
  return enrichTemplateArc({
    id: arcHashId("long", place, round, seed),
    kind: "long",
    theme: "tournament",
    title: `${place}·论剑`,
    premise: `每隔${period}年，当世绝顶高手登${place}之巅，争一个天下第一；胜者可得一份旧约与人望。`,
    place,
    truth: "true",
    stage: "seed",
    createdRound: round,
    dueRound: round + 8,
    sites: [
      { name: "山门", tier: "outer", intro: "山道尽头的石坊，执帖者在此验名。", purpose: "验明资格、打听本轮对手与赛程" },
      { name: "看台", tier: "inner", intro: "青石垒起的看台，各路人马按席位落座。", gate: "持帖或随人入场", purpose: "观战、结交、开盘押注、看清各家招式来路" },
      { name: "擂台", tier: "core", intro: "四面无遮的方圆石台，台面旧痕层叠。", gate: "报名或夺下上一场胜者", purpose: "下场比武，赢者留名、输者留伤" },
    ],
    actors: [
      { name: host, role: "主事人", want: "把这届论剑办成自己一派的立威场，顺手攥紧「旧约」的盖印权", stance: "wildcard", power: 62 },
      { name: holder, role: "上届魁首", want: "守住「天下第一」的名头，也守住手里的「旧约」", stance: "guardian", power: 88 },
      { name: challenger, role: "无名挑战者", want: "夺下名头，再把「旧约」抢过来让天下记住自己的名字", stance: "rival", power: 79 },
    ],
    things: [
      { name: "旧约", want: "等一个新魁首把名字盖上历代魁首印，只认赢的人", at: "擂台", holder },
      { name: "论剑帖", want: "只发给过了山门验名的人", at: "山门" },
    ],
    stakes: "若无人应战，旧约作废，名头与旧约都落到主事人一派手里。",
    agenda: [
      { stage: "seed", text: "帖子已发；主事人正清点旧约与看台席位。" },
      { stage: "rumor", text: "风声已出；上届魁首动身赴会，挑战者在山下候帖。" },
      { stage: "open", text: "山门开；三人到场，擂台等一个下场的人。" },
      { stage: "resolved", text: "名头已定，旧约有了新主人。" },
    ],
    rewards: ["天下第一的名头", "旧约（一张盖了历代魁首印的契纸）"],
    hidden: false,
  });
}

function makeDungeon(seed: string, place: string, round: number): WorldArc {
  const rng = makeRng(seed + "|dungeon");
  const used = new Set<string>();
  const warden = personName(rng, used);
  const steward = personName(rng, used);
  const lord = personName(rng, used);
  return enrichTemplateArc({
    id: arcHashId("channel", place, round, seed),
    kind: "channel",
    theme: "dungeon",
    title: `${place}·三重城`,
    premise: `${place}地底有座三重旧城：外城放人进，内城验本事，里城藏着旧主的私库。打得过守路的，就能一层层往下走。`,
    place,
    truth: "true",
    stage: "seed",
    createdRound: round,
    dueRound: 0,
    sites: [
      { name: "城墙下", tier: "outer", intro: "塌了半边的旧城墙，墙根有摊贩与捡漏的人。", purpose: "打探三重城的规矩、买旧料、找同行的人" },
      { name: "青石广场", tier: "inner", intro: "青石广场，四面开门，门上各刻一格律。", gate: "交出外城所得的一件证物，或胜外城守将一场", purpose: "过一场试炼，换进里城的凭证" },
      { name: "旧主府库", tier: "core", intro: "旧主府库，封条未揭，架上物什都有暗记。", gate: "持内城凭证，或破门前三格机关", purpose: "取旧主私库中的物，或只取一件就走" },
    ],
    actors: [
      { name: warden, role: "外城守将", want: "守住「城墙下」那道门，也盘算着把「内城凭证」换一笔路费", stance: "guardian", power: 58 },
      { name: steward, role: "内城执事", want: "把「内城凭证」发给真正能进里城的人，顺手从「旧主私藏」里取出旧主遗命", stance: "wildcard", power: 70 },
      { name: lord, role: "里城旧主", want: "不让「旧主私藏」落在庸人手里", stance: "rival", power: 84 },
    ],
    things: [
      { name: "外城旧料", want: "等识货的人带走，或等下一轮重新回炉", at: "城墙下" },
      { name: "内城凭证", want: "只认亲手过了青石广场试炼的人", at: "青石广场" },
      { name: "旧主私藏", want: "等一个真正识货、也扛得住旧主遗命的人来开箱", at: "旧主府库" },
    ],
    stakes: "三重城每隔些时日会重排守路的人；不理它，好东西也只是被更早下去的人搬空。",
    agenda: [
      { stage: "seed", text: "外城墙根又有人摆摊；守将在清点这一轮的路费。" },
      { stage: "rumor", text: "有人从内城带话出来：这一轮的内城执事换了判法。" },
      { stage: "open", text: "三重城开门纳客，外城内城里都有人等着。" },
    ],
    rewards: ["外城旧料（可换钱或做料）", "内城凭证", "里城旧主的一件私藏"],
    hidden: false,
  });
}

interface SparkSeed {
  theme: ArcTheme;
  title: string;
  premise: string;
  sites: ArcSite[];
  actors: Array<Omit<ArcActor, "name">>;
  things: ArcThing[];
  stakes: string;
  agenda: ArcAgenda[];
  rewards: string[];
}

/**
 * 随机事件池（10 条，2026-12-31 扩）：
 * 每条都带「物也有诉求」；同一局里不重复，池子够 10 条才不至于几轮就撞名。
 * 口径不变：随机事件 hidden=true（无人知晓，只提醒推演者），不写死抉择与结局。
 */
function sparkSeeds(): SparkSeed[] {
  return [
    {
      theme: "prodigy",
      title: "天命·反派系统临世",
      premise: "一个少年携着『天命·反派系统』落进了这方天地：他每走一步，世事就朝他偏一分；无人知晓，只是已经发生。",
      sites: [
        { name: "落脚处", tier: "outer", intro: "他初到此地，在城外破庙里落脚。", purpose: "找到他、看他要做什么，或先一步与他结仇/结缘" },
        { name: "第一桩事", tier: "inner", intro: "他已经盯上了本地势力的一件东西。", gate: "先一步到场，或替他办成一件事", purpose: "插手这第一桩事：帮、阻、夺、看" },
      ],
      actors: [
        { role: "天命之人", want: "按系统给的指引往上爬，先把「旧派密库」搬空，谁挡路就掀了谁", stance: "rival", power: 55 },
        { role: "旧派门人", want: "趁他未成气候前拔了这根刺，护住「旧派密库」", stance: "guardian", power: 64 },
      ],
      things: [
        { name: "旧派密库", want: "只认旧派血脉的钥匙，外人硬开只会自毁", at: "第一桩事" },
        { name: "天命碎片", want: "往更狠的那条路上催它的主人", at: "落脚处" },
      ],
      stakes: "无人插手，他会在几个月内把这一带势力挨个踩过一遍，那时再谈就晚了。",
      agenda: [
        { stage: "seed", text: "他接受了第一个指引；事已经开始了，只是没人察觉。" },
        { stage: "rumor", text: "一处小势力莫名折了面子，开始有人在暗处猜是谁做的。" },
        { stage: "open", text: "他站在了明面上，下一步要动的人和物已经定了。" },
      ],
      rewards: ["他身上的系统碎片（可窥一次天机）", "或与他结下的一段死仇/人情"],
    },
    {
      theme: "relic",
      title: "神兵天降",
      premise: "昨夜天边坠下一线亮光，落在城外的野地里：一柄不该在这方天地出现的兵刃，已经有它的第一道裂纹。",
      sites: [
        { name: "坠处", tier: "outer", intro: "焦土里插着一件半截入土的兵器，光还没散尽。", purpose: "赶在别人之前看它一眼、拔它出来，或记下纹路回去查" },
        { name: "闻风而来的人", tier: "inner", intro: "已经有人围了那一圈。", gate: "先说通或先打赢围在外头的人", purpose: "谈条件、试手、决定这兵刃归谁" },
      ],
      actors: [
        { role: "拾荒刀客", want: "把「断纹兵刃」卖了换一辈子花不完的钱", stance: "wildcard", power: 53 },
        { role: "一方宿老", want: "不让「断纹兵刃」落进外人手里", stance: "guardian", power: 80 },
      ],
      things: [
        { name: "断纹兵刃", want: "认主：只让第一个把它拔出焦土的人握住，握不稳就反噬", at: "坠处" },
        { name: "焦土残光", want: "在有人靠近时更亮一分，像在引路", at: "坠处" },
      ],
      stakes: "不理它，三天内兵刃就被人带走，再出现时已经换了主人。",
      agenda: [
        { stage: "seed", text: "光落下来了，还没人敢靠近。" },
        { stage: "open", text: "第一个伸手的人到了，兵刃开始认主。" },
      ],
      rewards: ["那柄兵刃（带第一道裂纹的来历）", "一段关于它为何坠下来的线索"],
    },
    {
      theme: "resurgence",
      title: "旧物复苏",
      premise: "五百年前被封死的那座旧祠，昨夜灯亮了：有人听见里面有人在点名字。",
      sites: [
        { name: "旧祠外", tier: "outer", intro: "祠门依旧封条完好，可门缝里有光。", purpose: "验封条、问附近的人这祠供的是谁、要不要破门" },
        { name: "祠内", tier: "inner", intro: "供案上的名字被人重新描过。", gate: "解开封条或从侧门进去", purpose: "看清究竟谁回来了，也看清他们想干什么" },
      ],
      actors: [
        { role: "遗老", want: "确认回来的真是旧主，别让「旧主令牌」落到借名的人手里", stance: "ally", power: 48 },
        { role: "冒名者", want: "借旧主名头收拢旧部，先把「旧主令牌」抢到手", stance: "rival", power: 67 },
      ],
      things: [
        { name: "旧主令牌", want: "只认旧部名录上点过名的手", at: "祠内" },
        { name: "旧部名录", want: "记着每一个还活着的老部曲，只等有人来翻", at: "祠内" },
      ],
      stakes: "不理它，旧部会先被借名的人收走，之后这方天地多一支打着旧旗号的新势力。",
      agenda: [
        { stage: "seed", text: "灯亮了一夜；祠里念的是旧主的名讳。" },
        { stage: "open", text: "已经有人以旧主的名义发帖聚人。" },
      ],
      rewards: ["旧主的信物与旧部名录", "或揭穿借名者，换遗老一脉的一个人情"],
    },
    {
      theme: "anomaly",
      title: "异象·山河倒悬",
      premise: "城外的山影连着三日出现在天上：不是霞，是另一处山河的倒影；看得见的人都知道这是有大事要起。",
      sites: [
        { name: "观象台", tier: "outer", intro: "城里最高的台子，几位老人整夜没下。", purpose: "听他们解释这异象指的是什么，问出下一处会变的地方" },
        { name: "倒影所指", tier: "inner", intro: "倒影里的山形对着城外一处从没走过的谷。", gate: "按观象台指的方位寻到谷口", purpose: "第一个走到异象指向的地方，看那里长出了什么" },
      ],
      actors: [
        { role: "守台人", want: "把这次异象录完，别让寻宝人先把「倒影所照之物」搬走", stance: "ally", power: 42 },
        { role: "寻宝人", want: "抢在所有人前头把「倒影所照之物」搬走", stance: "rival", power: 60 },
      ],
      things: [
        { name: "倒影所照之物", want: "只在谷口显现三日，过了就回到倒影里", at: "倒影所指" },
      ],
      stakes: "异象只亮三日；三日后所指之处会被先动身的人搜刮一空。",
      agenda: [
        { stage: "seed", text: "倒影还挂在天上；有人已经收拾行囊出城。" },
        { stage: "open", text: "倒影散了，谷口多出一条从前没有的路。" },
      ],
      rewards: ["异象所指的一件东西", "观象老人的一份手记"],
    },
    {
      theme: "prodigy",
      title: "天命·气运榜",
      premise: "城中一夜立起一块无字碑，谁的名字浮上碑面，谁的运势便随之涨落；没人知道是谁立的碑。",
      sites: [
        { name: "碑下", tier: "outer", intro: "半人高的无字碑，碑面湿凉，围观的人换了三拨。", purpose: "看碑上有没有名字、打听名字是怎么上去的" },
        { name: "碑后", tier: "inner", intro: "碑后刻着些看不清的小字，像是立碑人的落款。", gate: "绕到碑后，或摸清立碑人夜里的脚程", purpose: "查是谁在替人排榜，又图什么" },
      ],
      actors: [
        { role: "落榜生", want: "把名字重新弄上「无字碑」，不惜替立碑人办一件事", stance: "rival", power: 50 },
        { role: "榜上客", want: "守住「无字碑」上头名，不让落榜生翻上来", stance: "guardian", power: 71 },
      ],
      things: [
        { name: "无字碑", want: "只在夜里显字，谁的名字浮上去，就要拿一样东西去换", at: "碑下" },
      ],
      stakes: "不理它，榜上的名字会一个个被人拿捏住把柄，半座城跟着听人使唤。",
      agenda: [
        { stage: "seed", text: "碑是昨夜立起来的，已经有一个人在碑前站到天亮。" },
        { stage: "open", text: "碑上浮出第三个名字，落榜生开始四处凑那件要换的东西。" },
      ],
      rewards: ["碑上一位的名次与随之而来的运道", "立碑人留下的一枚铜印"],
    },
    {
      theme: "relic",
      title: "搁浅的旧舟",
      premise: "河水退尽，一艘没烂的旧船搁在枯河床上，舱里货还封着；船号是三百年前的。",
      sites: [
        { name: "船外滩", tier: "outer", intro: "河床干裂，旧船斜插在泥沙里，船号还看得清。", purpose: "看船是几时的、货封上是什么印" },
        { name: "船舱", tier: "inner", intro: "舱里货箱码得整整齐齐，封钉没动过。", gate: "撬开封舱的旧钉，或找到随船的钥匙", purpose: "清点舱中之物，或弄清楚船为何会搁在这" },
      ],
      actors: [
        { role: "船主后人", want: "取回「旧船舱货」里那封家书，别的都可以不要", stance: "ally", power: 47 },
        { role: "水上帮", want: "把「旧船舱货」整舱搬空，不留活口知情", stance: "guardian", power: 66 },
      ],
      things: [
        { name: "旧船舱货", want: "只开给认得封上船号的人", at: "船舱" },
        { name: "封舱钥匙", want: "只挂在船主后人的腰间，认血脉不认脸", at: "船外滩" },
      ],
      stakes: "水面还在退；等水一回，船和舱里的事就跟着沉回去，再不浮上来。",
      agenda: [
        { stage: "seed", text: "第一个走到滩上的人看见了船号，转头就往城里走。" },
        { stage: "open", text: "水上帮的人带着撬棍到了滩边，船主后人还在赶来的路上。" },
      ],
      rewards: ["一舱封着的旧货", "一封没拆过的家书"],
    },
    {
      theme: "resurgence",
      title: "雷劈开的旧封土",
      premise: "城外一座无名旧坟被雷劈开封土，露出半扇石门，门缝里有灯；坟前无碑，附近的人只说得出一个姓。",
      sites: [
        { name: "封土外", tier: "outer", intro: "焦黑的土堆裂成两半，热气从缝里往外冒。", purpose: "看土色、听雷击那一夜附近的人怎么说" },
        { name: "石门后", tier: "inner", intro: "门后是长长的墓道，灯还亮着。", gate: "推开石门，或从塌下来的土里刨出侧道", purpose: "摸清墓里封着的是谁，又守着什么东西" },
      ],
      actors: [
        { role: "守墓人", want: "把「墓中灯」吹灭，别让外人惊了旧主长眠", stance: "guardian", power: 56 },
        { role: "盗墓客", want: "从墓里取出「墓中灯」，听说灯油能换十年寿", stance: "rival", power: 61 },
      ],
      things: [
        { name: "墓中灯", want: "点了五百年没灭，灯油只给有缘人添，谁吹灭它就要替它守着", at: "石门后" },
      ],
      stakes: "灯一亮，方圆的人心就散了；不理它，先来的人会把墓搬空再放一把火。",
      agenda: [
        { stage: "seed", text: "灯从封土缝里透出来，附近几户人家连夜搬走。" },
        { stage: "open", text: "盗墓客搭好了绳梯，守墓人提着灯油守在门口。" },
      ],
      rewards: ["燃了五百年的墓中灯", "旧主墓里的一份陪葬契"],
    },
    {
      theme: "anomaly",
      title: "子时夜市",
      premise: "城郊每逢子时起一片集，卖的东西市面上没有；天一亮人和摊一起散，没人知道从哪来的。",
      sites: [
        { name: "集市口", tier: "outer", intro: "子时一到，土路两边就支起摊子，灯是白的。", purpose: "逛摊、问价、打听摊主的来路" },
        { name: "夜市深处", tier: "inner", intro: "再往里走，摊子越来越少，货也越贵。", gate: "拿一样自己的东西去换，或等到子时三刻", purpose: "看最里头那三只摊子卖的是什么，也看谁在收摊" },
      ],
      actors: [
        { role: "换命客", want: "在「夜市契」上按个手印，拿自己一样东西换「夜明珠」", stance: "wildcard", power: 58 },
        { role: "收摊人", want: "在鸡叫前收齐「夜市契」，少一张就少一年", stance: "guardian", power: 69 },
      ],
      things: [
        { name: "夜明珠", want: "只照出人心底最想要的东西，照完要收一点代价", at: "夜市深处" },
        { name: "夜市契", want: "签了便是客，客不能砸摊，摊也欠客一个愿", at: "集市口" },
      ],
      stakes: "夜市只认子时；过了日子再看，原地连脚印都没有，可欠了契的人跑不掉。",
      agenda: [
        { stage: "seed", text: "今晚的摊子比昨夜多了三成，有人在集口数摊。" },
        { stage: "open", text: "最里头那三只摊子亮起灯，换命客已经站到了摊前。" },
      ],
      rewards: ["夜明珠（照出心底所求）", "一张只欠一个愿的夜市契"],
    },
    {
      theme: "anomaly",
      title: "地脉裂口",
      premise: "城郊地脉裂开一道口子，井水跟着变浑，夜里有风从裂口里往上吹，带着温热的土腥气。",
      sites: [
        { name: "裂口边", tier: "outer", intro: "地缝宽可容人，边缘还冒着热气。", purpose: "探深浅、问镇上看井水的人" },
        { name: "地缝深处", tier: "inner", intro: "越往下越暖，石壁上有人刻过路标。", gate: "系好绳、等风停，或跟着采药人的旧路往下", purpose: "看地底是什么在动，也看谁先下去过" },
      ],
      actors: [
        { role: "采药人", want: "从「地脉石乳」里取够救女儿的药引", stance: "ally", power: 45 },
        { role: "镇上乡正", want: "封住「地脉裂口」，别让人再往下送命", stance: "guardian", power: 57 },
      ],
      things: [
        { name: "地脉石乳", want: "一滴要长百年，取多了整道脉就不认人了", at: "地缝深处" },
      ],
      stakes: "裂口一天比一天宽；不理它，先是一个村的水坏了，再是整片地下着的路改道。",
      agenda: [
        { stage: "seed", text: "井水浑了第三口，采药人已经备好了绳。" },
        { stage: "open", text: "裂口里吹出一条路似的风声，夜里有人提着灯下去了。" },
      ],
      rewards: ["一滴地脉石乳", "地脉深处的旧路标（认得一条别人不知道的路）"],
    },
    {
      theme: "relic",
      title: "不认主的孤本",
      premise: "城中书肆甩卖一本无名孤本，买回去的人翻到后面，都发现书上写着自己还没做过的事。",
      sites: [
        { name: "书肆", tier: "outer", intro: "书肆角落压着一摞无名旧书，纸页发黄却不脆。", purpose: "翻书、问来路、找上一个买主" },
        { name: "旧抄阁", tier: "inner", intro: "书肆后头的小阁楼里堆着抄本，墨迹新得反常。", gate: "拿着书回书肆找掌柜，或找到上一个买主", purpose: "问清孤本是谁抄的，又为什么抄着抄着写起了活人" },
      ],
      actors: [
        { role: "书肆掌柜", want: "把「无名孤本」脱手换钱，才算送走一桩麻烦", stance: "wildcard", power: 44 },
        { role: "抄书人", want: "收回「无名孤本」，不许它再写活人的事", stance: "guardian", power: 63 },
      ],
      things: [
        { name: "无名孤本", want: "自己往下写：买了它的人不翻，它就自己改后面的字", at: "书肆" },
      ],
      stakes: "孤本只有一本，卖出去就得有人接着；不理它，读过它的人会一个接一个照着书里去走。",
      agenda: [
        { stage: "seed", text: "书肆把无名孤本摆到了最显眼的架上。" },
        { stage: "open", text: "上一任买主回到书肆，脸色比纸还白。" },
      ],
      rewards: ["自己会往下写的无名孤本", "抄书人的一支旧笔"],
    },
  ];
}

function makeSpark(seed: string, round: number, idx = 0, avoidTitles?: Set<string>): WorldArc {
  const rng = makeRng(seed + "|spark");
  const seeds = sparkSeeds();
  const base = ((Math.abs(factHash(seed) + idx) % seeds.length) + seeds.length) % seeds.length;
  let chosen = seeds[base];
  // 撞名就往后顺延：同一局里随机事件不从同一个故事开场
  if (avoidTitles && avoidTitles.size) {
    for (let k = 0; k < seeds.length; k++) {
      const cand = seeds[(base + k) % seeds.length];
      if (!avoidTitles.has(cand.title)) {
        chosen = cand;
        break;
      }
    }
  }
  const used = new Set<string>();
  const place = pick(rng, ["城郊野地", "北山旧道", "古祠旁", "无名谷口"]);
  return enrichTemplateArc({
    id: arcHashId("spark", place, round, seed),
    kind: "spark",
    theme: chosen.theme,
    title: chosen.title,
    premise: chosen.premise,
    place,
    truth: "unknown",
    stage: "seed",
    createdRound: round,
    dueRound: round + 4,
    sites: chosen.sites.map((s) => ({ ...s })),
    actors: chosen.actors.map((a) => ({ ...a, name: personName(rng, used) })),
    things: chosen.things.map((t) => ({ ...t })),
    stakes: chosen.stakes,
    agenda: chosen.agenda.map((a) => ({ ...a })),
    rewards: [...chosen.rewards],
    hidden: true,
  });
}

/* ── 归一 / 读 / 追加 ─────────────────────────────────────── */

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}
function int(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
}

export function normalizeArc(raw: unknown): WorldArc | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const kind = (KINDS as string[]).includes(String(o.kind)) ? (o.kind as ArcKind) : "spark";
  const theme = (THEMES as string[]).includes(String(o.theme)) ? (o.theme as ArcTheme) : "anomaly";
  const stage = (STAGES as string[]).includes(String(o.stage)) ? (o.stage as ArcStage) : "seed";
  const title = str(o.title, 40);
  const place = str(o.place, 24);
  const premise = str(o.premise, 180);
  if (!title || !place || premise.length < 4) return null;
  const sites: ArcSite[] = Array.isArray(o.sites)
    ? o.sites
        .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x))
        .map((x) => ({
          name: str(x.name, 20),
          tier: (TIERS as string[]).includes(String(x.tier)) ? (x.tier as ArcTier) : "outer",
          intro: str(x.intro, 80),
          ...(str(x.gate, 40) ? { gate: str(x.gate, 40) } : {}),
          purpose: str(x.purpose, 60),
        }))
        .filter((s) => s.name && s.purpose)
        .slice(0, 6)
    : [];
  const actors: ArcActor[] = Array.isArray(o.actors)
    ? o.actors
        .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x))
        .map((x) => ({
          name: str(x.name, 16),
          role: str(x.role, 20),
          want: str(x.want, 70),
          stance: (STANCES as string[]).includes(String(x.stance)) ? (x.stance as ArcStance) : "wildcard",
          power: Math.max(1, Math.min(100, int(x.power) || 50)),
          ...(str(x.identity, 120) ? { identity: str(x.identity, 120) } : {}),
          ...(x.peerless === true ? { peerless: true } : {}),
          ...(str(x.remembersPlayer, 100) ? { remembersPlayer: str(x.remembersPlayer, 100) } : {}),
        }))
        .filter((a) => a.name && a.want)
        .slice(0, 6)
    : [];
  const things: ArcThing[] = Array.isArray(o.things)
    ? o.things
        .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x))
        .map((x) => ({
          name: str(x.name, 20),
          want: str(x.want, 70),
          ...(str(x.at, 20) ? { at: str(x.at, 20) } : {}),
          ...(str(x.holder, 16) ? { holder: str(x.holder, 16) } : {}),
          ...(str(x.effect, 100) ? { effect: str(x.effect, 100) } : {}),
          ...(str(x.fits, 40) ? { fits: str(x.fits, 40) } : {}),
          ...(str(x.appearance, 120) ? { appearance: str(x.appearance, 120) } : {}),
          ...(str(x.tier, 24) ? { tier: str(x.tier, 24) } : {}),
        }))
        .filter((t) => t.name && t.want)
        .slice(0, 6)
    : [];
  const agenda: ArcAgenda[] = Array.isArray(o.agenda)
    ? o.agenda
        .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
        .map((x) => ({
          stage: (STAGES as string[]).includes(String(x.stage)) ? (x.stage as ArcStage) : "seed",
          text: str(x.text, 80),
        }))
        .filter((a) => a.text)
        .slice(0, 8)
    : [];
  const rewards = Array.isArray(o.rewards) ? o.rewards.map((x) => str(x, 40)).filter(Boolean).slice(0, 6) : [];
  const rewardItems: ArcReward[] = Array.isArray(o.rewardItems)
    ? o.rewardItems
        .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x))
        .map((x) => ({
          name: str(x.name, 30),
          kind: str(x.kind, 20),
          effect: str(x.effect, 100),
          ...(str(x.appearance, 120) ? { appearance: str(x.appearance, 120) } : {}),
          ...(str(x.tier, 24) ? { tier: str(x.tier, 24) } : {}),
        }))
        .filter((r) => r.name && r.effect)
        .slice(0, 6)
    : [];
  const nests: ArcNest[] = Array.isArray(o.nests)
    ? o.nests
        .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x))
        .map((x) => ({
          under: str(x.under, 20),
          name: str(x.name, 20),
          intro: str(x.intro, 80),
          purpose: str(x.purpose, 60),
          ...(str(x.gate, 40) ? { gate: str(x.gate, 40) } : {}),
        }))
        .filter((n) => n.under && n.name && n.purpose)
        .slice(0, 6)
    : [];
  const lore: ArcLore[] = Array.isArray(o.lore)
    ? o.lore
        .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x))
        .map((x) => ({
          carrier: str(x.carrier, 16) || "碑文",
          title: str(x.title, 30),
          text: str(x.text, 240),
          ...(str(x.source, 20) ? { source: str(x.source, 20) } : {}),
          ...(str(x.refusal, 120) ? { refusal: str(x.refusal, 120) } : {}),
        }))
        .filter((l) => l.title && (l.text || l.refusal))
        .slice(0, 4)
    : [];
  return {
    id: str(o.id, 60) || arcHashId(kind, place, int(o.createdRound), title),
    kind,
    theme,
    title,
    premise,
    place,
    truth: o.truth === "true" || o.truth === "false" ? o.truth : "unknown",
    stage,
    createdRound: int(o.createdRound),
    dueRound: int(o.dueRound),
    sites,
    actors,
    things,
    stakes: str(o.stakes, 80),
    agenda,
    rewards,
    hidden: o.hidden === true,
    ...(int(o.revRound) ? { revRound: int(o.revRound) } : {}),
    ...(str(o.storyLine, 400) ? { storyLine: str(o.storyLine, 400) } : {}),
    ...(str(o.parentArcId, 60) ? { parentArcId: str(o.parentArcId, 60) } : {}),
    ...(str(o.sequelHook, 160) ? { sequelHook: str(o.sequelHook, 160) } : {}),
    ...(o.episode !== undefined && o.episode !== null && Number.isFinite(Number(o.episode))
      ? { episode: Math.max(0, Math.min(99, Math.trunc(Number(o.episode)))) }
      : {}),
    ...(rewardItems.length ? { rewardItems } : {}),
    ...(nests.length ? { nests } : {}),
    ...(str(o.opening, 160) ? { opening: str(o.opening, 160) } : {}),
    ...(str(o.autoBeat, 160) ? { autoBeat: str(o.autoBeat, 160) } : {}),
    ...(str(o.spectacle, 160) ? { spectacle: str(o.spectacle, 160) } : {}),
    ...(str(o.playerAnchor, 160) ? { playerAnchor: str(o.playerAnchor, 160) } : {}),
    ...(lore.length ? { lore } : {}),
  };
}

/** 底层天机归一（只给推演者，玩家视图永不出现）。 */
export function normalizeHeavenSecret(raw: unknown): HeavenSecret | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const title = str(o.title, 60);
  const truth = str(o.truth, 400);
  if (!title || truth.length < 12) return null;
  const omens = Array.isArray(o.omens) ? o.omens.map((x) => str(x, 120)).filter(Boolean).slice(0, 6) : [];
  return {
    id: str(o.id, 60) || arcHashId("long", title, int(o.round), "heaven-secret"),
    title,
    truth,
    omens,
    inexorable: str(o.inexorable, 200),
    round: int(o.round),
  };
}

export function readArcs(raw: unknown): WorldArc[] {
  if (!Array.isArray(raw)) return [];
  const out: WorldArc[] = [];
  const seen = new Set<string>();
  for (const x of raw) {
    const a = normalizeArc(x);
    if (!a || seen.has(a.id)) continue;
    seen.add(a.id);
    out.push(a);
  }
  return out.slice(-MAX_ARCS);
}

export function appendArc(arcs: WorldArc[], arc: WorldArc): WorldArc[] {
  if (arcs.some((a) => a.id === arc.id)) return arcs;
  return [...arcs, arc].slice(-MAX_ARCS);
}

/* ── 起弧 / 推拍 ─────────────────────────────────────────── */

export interface SeedInput {
  sessionId: string;
  round: number;
  /** 已有地名（优先拿来当事件发生地） */
  knownPlaces?: string[];
}

/** 首批三弧：长期事件 + 长期资源渠道 + 随机事件各一。确定性（同 session 同结果）。 */
/** 长期事件的名山池：事件会按需长出一个没有的地名，挂进地图（峨眉山→山下洞穴）。 */
const MOUNTAINS = ["华山", "泰山", "昆仑", "峨眉", "嵩山"];
/** 长期资源渠道的旧城池 */
const OLD_TOWNS = ["落霞镇", "白石城", "古渡", "北原"];

/**
 * 洞穴样板（2026-12-31）：用户点名的「峨眉山洞」体验——
 * 两位守关人（各有诉求、未必齐心）、一道机关陷阱、五绝只会来一人、可谈可分可打，
 * 大意的人可能被同行者从背后偷袭致死。这里只给框架与诉求，不写死任何抉择。
 */
const CAVE_MOUNTAINS = ["峨眉", "青城", "终南", "雁荡", "崂山"];
const FIVE_PEAKS = ["东剑", "西刀", "南拳", "北掌", "中枪"];

export function makeCave(seed: string, round: number, place?: string): WorldArc {
  const sr = makeRng(`${seed}|cave`);
  const mountain = place || pick(sr, CAVE_MOUNTAINS);
  const used = new Set<string>();
  const guardA = personName(sr, used);
  const guardB = personName(sr, used);
  const peak = pick(sr, FIVE_PEAKS);
  const master = personName(sr, used);
  return enrichTemplateArc({
    id: arcHashId("long", mountain, round, `${seed}|cave`),
    kind: "long",
    theme: "dungeon",
    title: `${mountain}·秘宝洞穴`,
    premise: `${mountain}山腹塌开一个洞口，石壁刻着旧字「两关一宝，过则取之」：洞里只有两位守关人，山外五绝只会来一位，其余各怀心思。`,
    place: mountain,
    truth: "true",
    stage: "seed",
    createdRound: round,
    dueRound: round + 10,
    sites: [
      { name: "洞口", tier: "outer", intro: "藤蔓后一道天然石隙，地上有踩塌的浮土，石缝里往外吹冷风。", purpose: "看洞口痕迹、辨出是陷阱还是真入口；可先与守关人搭话" },
      { name: "石廊", tier: "inner", intro: "窄道两侧石壁有孔，脚下石板空响，前头人的脚印到一半就断了。", gate: "识破或扛过一次机关陷阱，或让守关人带路", purpose: "过陷阱：可拆、可绕、可硬闯，也可让人先走" },
      { name: "石室", tier: "core", intro: "石室中央石台上摆着一件东西，四周刻着一圈旧字，地上有旧打斗的痕。", gate: "过了石廊，且至少一位守关人放行", purpose: "取物、分物、谈条件；这里也是动手与偷袭的地方" },
    ],
    actors: [
      { name: guardA, role: "守关人·甲", want: "守住石室里的「洞中秘宝」，除非来人有本事也讲规矩", stance: "guardian", power: 72 },
      { name: guardB, role: "守关人·乙", want: "把「洞中秘宝」据为己有，正等一个能替他挡刀的人", stance: "rival", power: 68 },
      { name: master, role: `五绝之一·${peak}`, want: "独得「洞中秘宝」，不介意在暗处先放倒几个", stance: "rival", power: 86 },
    ],
    things: [
      { name: "洞中秘宝", want: "只认能活着走到石室、且没被同行人算计的人", at: "石室" },
      { name: "石廊机关", want: "认脚步不认人，踩错了就把人留在廊里", at: "石廊" },
    ],
    stakes: "洞开不过半月；不理它，先来的人要么把东西拿走，要么把命留在里面。守关人未必齐心，后来的人可能被同行者从背后偷袭致死。",
    agenda: [
      { stage: "seed", text: "洞口浮土被人踩塌，石缝里有风。" },
      { stage: "rumor", text: "山下传出此洞有秘宝的风声，五绝中有一位已经动身。" },
      { stage: "open", text: "石台的东西还压着，两位守关人一个守着门，一个在看你的背后。" },
      { stage: "resolved", text: "石室的门重又合上，洞里剩下的事只有进去过的人知道。" },
    ],
    rewards: ["洞中秘宝", "两位守关人的一句实话（洞的来历）"],
    hidden: false,
  });
}

/** 当前还没有一条在走的洞穴弧时，才起一条。 */
export function addCaveIfAbsent(arcs: WorldArc[], input: SeedInput): WorldArc[] {
  if (arcs.some((a) => a.theme === "dungeon" && a.title.endsWith("秘宝洞穴"))) return arcs;
  const round = Math.max(1, Math.trunc(input.round) || 1);
  return appendArc(arcs, makeCave(`${input.sessionId}|${round}`, round));
}

export function seedArcs(input: SeedInput): WorldArc[] {
  const round = Math.max(1, Math.trunc(input.round) || 1);
  const seed = `${input.sessionId}|${round}`;
  const rng = makeRng(seed);
  const longPlace = pick(rng, MOUNTAINS);
  const channelPlace = pick(rng, OLD_TOWNS);
  return [
    makeTournament(seed, longPlace, round),
    makeDungeon(seed, channelPlace, round),
    makeSpark(seed, round, 0),
  ];
}

/** 每次推进入一个新事件（拿着已有弧的 id 做种子，避免与现有重复；撞名顺延到下一个故事）。 */
export function nextArc(arcs: WorldArc[], input: SeedInput, idx: number): WorldArc {
  const round = Math.max(1, Math.trunc(input.round) || 1);
  const usedTitles = new Set(arcs.filter((a) => a.stage !== "expired" && a.stage !== "resolved").map((a) => a.title));
  return makeSpark(`${input.sessionId}|${round}|${arcs.length}|${idx}`, round, idx, usedTitles);
}

/**
 * 按轮推一拍：
 *  - seed → rumor（下一轮）
 *  - rumor → open（到 due 前两轮或已过两轮）
 *  - 过期：spark 在 due+2 后 expired（被别人得了手）；long 在 due+4 后 resolved；channel 永驻。
 */
export function tickArcs(arcs: WorldArc[], round: number): WorldArc[] {
  const r = Math.max(1, Math.trunc(round) || 1);
  let changed = false;
  const next = arcs.map((arc) => {
    if (arc.stage === "resolved" || arc.stage === "expired" || arc.stage === "active") return arc;
    let stage: ArcStage = arc.stage;
    if (stage === "seed" && r >= arc.createdRound + 1) stage = "rumor";
    if (stage === "rumor" && (r >= arc.dueRound - 2 || r >= arc.createdRound + 2)) stage = "open";
    if (arc.kind === "spark" && arc.dueRound > 0 && r >= arc.dueRound + 2) stage = "expired";
    if (arc.kind === "long" && arc.dueRound > 0 && r >= arc.dueRound + 4) stage = "resolved";
    if (stage === arc.stage) return arc;
    changed = true;
    return { ...arc, stage, revRound: r };
  });
  return changed ? next : arcs;
}

/** 玩家到过此地 / 入局：升为 active。 */
export function enterArc(arcs: WorldArc[], arcId: string, round: number): WorldArc[] {
  return arcs.map((a) =>
    a.id === arcId && a.stage !== "resolved" && a.stage !== "expired"
      ? { ...a, stage: "active", revRound: round }
      : a,
  );
}

/* ── 转成事实（写入世界事实簿） ───────────────────────────── */

export function arcFacts(arc: WorldArc, ctx: { round: number; day?: number; player?: string }): WorldFact[] {
  const round = Math.max(1, Math.trunc(ctx.round) || 1);
  const facts: WorldFact[] = [];
  const knownFor = (): WorldFact["knows"] => {
    // 隐藏随机事件：无人知晓（连谁做的都不落名）——只提醒推演者
    if (arc.hidden) return [];
    const knows: WorldFact["knows"] = [];
    // 局中人知道自己正在做的事（不是全知，是「在场」）
    for (const a of arc.actors) {
      if (a.name.trim()) knows.push({ name: a.name, round, via: "witness", confidence: "certain" });
    }
    const name = ctx.player?.trim();
    if (!name) return knows;
    // 只有真正入局（active）才算亲见；风声、正当时都只是听说
    const sure = arc.stage === "active";
    if (!knows.some((k) => k.name === name)) {
      knows.push({
        name,
        round,
        via: sure ? "witness" : "heard",
        confidence: sure ? "certain" : "rumor",
      });
    }
    return knows;
  };
  facts.push({
    id: "",
    round,
    ...(typeof ctx.day === "number" ? { day: ctx.day } : {}),
    kind: arc.kind === "long" ? "world" : arc.kind === "channel" ? "discovery" : "event",
    weight: arc.kind === "spark" ? "major" : "notable",
    scope: arc.kind === "long" ? "global" : "local",
    place: arc.place,
    text: `${arc.title}：${arc.premise}`.slice(0, 200),
    truth: arc.truth,
    ...(arc.actors.length ? { who: arc.actors.map((a) => a.name).slice(0, 12) } : {}),
    knows: knownFor(),
    arcId: arc.id,
    source: "world-arc",
    ...(arc.hidden ? { authored: true } : {}),
  });
  for (const a of arc.actors) {
    facts.push({
      id: "",
      round,
      ...(typeof ctx.day === "number" ? { day: ctx.day } : {}),
      kind: "person",
      weight: "minor",
      scope: "local",
      place: arc.place,
      text: `${a.name}：${a.role}，${a.want}`.slice(0, 200),
      truth: "true",
      who: [a.name],
      // 人至少知道自己是谁、要什么（隐藏弧也是如此，只是外人与玩家不知道）
      knows: a.name.trim() ? [{ name: a.name, round, via: "witness", confidence: "certain" }] : [],
      arcId: arc.id,
      source: "world-arc",
    });
  }
  // id 必须等 text 定稿后再算
  // 同一弧的同一条事跨轮次共用 id：阶段推进只会合并（knows 升格），不会重复长出一条
  return facts.map((f) => ({ ...f, id: `wf_${factHash(`${f.arcId}|${f.kind}|${f.text}`).toString(36)}` }));
}

/** 把弧的事实并入总账（自带 append 去重）。 */
export function mergeArcFacts(existing: WorldFact[], arcs: WorldArc[], ctx: { round: number; day?: number; player?: string }): WorldFact[] {
  let out = existing;
  for (const arc of arcs) {
    // 只有「风声已出 / 正当时」的弧才落成传闻；seed 阶段还没人知道；隐藏的照样落（只进推演，不进玩家视野）
    if (!arc.hidden && arc.stage === "seed") continue;
    if (arc.stage === "resolved" || arc.stage === "expired") continue;
    out = appendFacts(out, arcFacts(arc, ctx));
  }
  return out;
}

/** 给 UI 的玩家可见视图：隐藏的随机事件标记「无人知晓」。 */
export interface ArcView {
  id: string;
  kind: ArcKind;
  kindLabel: string;
  theme: ArcTheme;
  title: string;
  premise: string;
  place: string;
  stage: ArcStage;
  stageLabel: string;
  stakes: string;
  sites: Array<ArcSite & { tierLabel: string }>;
  actors: Array<ArcActor & { stanceLabel: string }>;
  things: ArcThing[];
  agenda: ArcAgenda[];
  rewards: string[];
  hidden: boolean;
  storyLine?: string;
  sequelHook?: string;
  episode?: number;
  rewardItems?: ArcReward[];
  nests?: ArcNest[];
  opening?: string;
  autoBeat?: string;
  spectacle?: string;
  playerAnchor?: string;
  lore?: ArcLore[];
}

/** 层名：长期资源渠道用「外城/内城/里城」，其余事件用「外围/内层/核心」。 */
const STAGE_TIER_LABEL: Record<ArcTier, string> = { outer: "外围", inner: "内层", core: "核心" };

export function arcView(arc: WorldArc): ArcView {
  const tierLabel = (t: ArcTier) => (arc.kind === "channel" ? ARC_TIER_LABEL[t] : STAGE_TIER_LABEL[t]);
  return {
    id: arc.id,
    kind: arc.kind,
    kindLabel: ARC_KIND_LABEL[arc.kind],
    theme: arc.theme,
    title: arc.title,
    premise: arc.premise,
    place: arc.place,
    stage: arc.stage,
    stageLabel: ARC_STAGE_LABEL[arc.stage],
    stakes: arc.stakes,
    sites: arc.sites.map((s) => ({ ...s, tierLabel: tierLabel(s.tier) })),
    actors: arc.actors.map((a) => ({ ...a, stanceLabel: ARC_STANCE_LABEL[a.stance] })),
    things: arc.things.map((t) => ({ ...t })),
    agenda: arc.agenda.filter((a) => a.stage === arc.stage || a.stage === "seed" || a.stage === "open"),
    rewards: arc.rewards,
    hidden: arc.hidden,
    ...(arc.storyLine ? { storyLine: arc.storyLine } : {}),
    ...(arc.sequelHook ? { sequelHook: arc.sequelHook } : {}),
    ...(arc.episode !== undefined ? { episode: arc.episode } : {}),
    ...(arc.rewardItems?.length ? { rewardItems: arc.rewardItems } : {}),
    ...(arc.nests?.length ? { nests: arc.nests } : {}),
    ...(arc.opening ? { opening: arc.opening } : {}),
    ...(arc.autoBeat ? { autoBeat: arc.autoBeat } : {}),
    ...(arc.spectacle ? { spectacle: arc.spectacle } : {}),
    ...(arc.playerAnchor ? { playerAnchor: arc.playerAnchor } : {}),
    ...(arc.lore?.length ? { lore: arc.lore } : {}),
  };
}
