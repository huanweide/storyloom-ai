import { parseRealm } from "./combat";
import type { GameItem } from "./types";
import type { JusticeState } from "./justice";

type Cards = Record<string, any>;

export type Preparation = {
  target: string;
  me: string;
  place: string;
  round: number;
  drug: string;
  itemKey?: string;
  mode?: "poison" | "ambush";
};

export type JudicialVerdict = {
  caseId: string;
  target: string;
  status: "death_verdict" | "executed";
  authority?: string;
  verified: boolean;
};

export type GuardContext = {
  sheets: Cards;
  me: string;
  place: string;
  round: number;
  items: GameItem[];
  words: string;
  target?: string | null;
  prepared?: Preparation;
  judicial?: JudicialVerdict[];
  actionType?: string;
};

export type ActionIntent = {
  /** 本轮是否有真实（肯定、非转述、非假设）的施毒动作意图 */
  activePoisonAttack: boolean;
  /** 本轮是否涉及毒物（含备毒，但不含纯传闻/否定/解毒/毒舌） */
  toxic: boolean;
  /** 本轮是否在准备（备毒/勘察/设伏） */
  preparing: boolean;
  /** 本轮是否有真实（肯定、非转述、非假设）的暴力/致命意图 */
  violent: boolean;
  /** 本轮是否只是否定、转述、计划或询问 */
  nonCommitted: boolean;
};

export type GuardAssessment = {
  blocked: Set<string>;
  judicialAllowed: Set<string>;
  focus: Set<string>;
  next?: Preparation;
  spend?: GameItem;
  spendKey?: string;
  toxic: boolean;
  activePoisonAttack: boolean;
  preparing: boolean;
  violent: boolean;
  /** 是否需要在流式期整段暂存等待最终校验 */
  holdStream: boolean;
  /** 给开发与测试诊断用的受阻原因 */
  reasons: Record<string, string[]>;
};

const POISON_NAME_RE = /毒|鸩|砒霜|断肠|鹤顶红|乌头|见血封喉|迷魂散|噬心/;
const ANTIDOTE_RE = /解毒|避毒|抗毒|防毒|验毒|无毒|消毒|清毒|解药/;
const POISON_NOISE_RE = /解毒|避毒|抗毒|防毒|验毒|无毒|消毒|毒舌|毒打|毒瘤|中毒未死|怕毒|防备下毒|毒誓|恶毒|歹毒|狠毒/g;
const VIOLENT_NOISE_RE = /刺绣|刺探|讽刺|刺激|刺眼|冲刺|刺耳|刺骨|勒马|勒索|杀价|杀青|杀气|杀风景|砍价|砍柴|斩钉截铁|笑死|气死|吓死|累死|饿死|困死|急死|忙死|馋死|酸死|丑死|傻死|死活|死寂|死角|死死|装死|拼死|死战|死路|死磕|生死未卜|半死不活|要他死|求死|欲死|不怕死/g;

const LEADER_RE = /掌门|宗主|首领|帮主|教主|门主|城主/;
const PREP_RE = /备毒|准备毒|调配毒|研制毒|配制毒|炼毒|买毒|取毒|寻毒|配毒|勘察|踩点|设伏|埋伏|布陷阱|潜伏等待/;
const ACTIVE_POISON_RE = /下毒|投毒|施毒|放毒|喂毒|灌毒|毒酒|毒茶|毒杀|毒死|鸩杀|掺毒|抹毒|淬毒/;
const ACTIVE_VIOLENT_RE = /下杀手|毒死|毒杀|鸩杀|刺杀|暗杀|击杀|杀死|斩杀|灭口|弄死|杀掉|杀了他|杀了她|砍死|捅死|勒死|掐死|袭击|偷袭|斩向|砍向|刺向|抹脖子|取.{0,3}性命|要.{0,3}的命|击毙|格杀|处决|行刑/;
const GENERIC_ATTACK_RE = /下毒|毒|杀|斩|砍|捅|刺|勒|掐|袭|灭口|弄死/;

const NEGATION_RE = /(?:没|未|不|无|别|莫|勿|并非|绝不|决不|不敢|不愿|不想|不能|不会|差点|险些|未能|未曾|差点儿|哪能|岂会|避开|躲过|挡住|挡下|化解|解开|扛住|没中|没死|未死|无事|无恙|平安|活着|活下来|反制|反击|失败|落空|没能得手|并未)/;
const RUMOR_RE = /(?:听说|据说|传闻|谣传|听人说|有人说|据称|曾说|道是|旁人说|消息称|转述|提到|说起|谈及|打听|询问|问起|查阅|回忆|记得|梦里|梦见|书中|故事|戏里|传说|传言|当年|从前|昔年|曾经|上回|前日|去年|谣言)/;
const PLAN_OR_ASK_RE = /(?:打算|准备|想要|想办法|企图|试图|计划|谋划|考虑|琢磨|盘算|预备|幻想|妄想|如果|若是|若我|若你|若他|若她|若能|若真|倘若|假如|万一|一旦|要是|能否|能不能|可否|是否|怎么|如何|莫非|难道|吗[？?]?$|[？?]$)/;
const WITNESS_FRAME_RE = /(?:听闻|听到|得知|听说|看见|看到|惊闻|消息传到|传到.{0,6}耳中|报给|禀报|告诉|问起|冷笑|笑道|怒道|喝道|看着.{0,6}(?:身亡|死去|断气|暴毙))/;

const FATAL_CLAIM_RE = /丧命|毙命|身亡|断气|气绝|咽气|咽下最后一口气|没了气息|毒发身死|暴毙|身死|死去|死亡|已死|死了|倒地不起|一命呜呼|命丧|魂飞魄散|魂归九泉|再无生息|已无心跳|尸身冰冷|当场身亡|当场殒命|殒命|气绝身亡|伏诛|杀死|毒死|斩杀|击杀|毙于|RESULT\s*\|\s*fatal/i;
const DEATH_IDIOM_RE = /笑死|气死|吓死|累死|饿死|困死|急死|忙死|馋死|酸死|丑死|傻死|死活|死寂|死角|死死|装死|拼死|死战|死路|死磕|生死未卜|半死不活|没死|未死|不死|岂会死|死不了|死不了的|差点死|险些死|差一点死了|没毒死|未毒死|没杀死|未杀死|不会死|不能死|别死|想死|求死|欲死|不怕死|敢死|死士|死仇|死敌|死命令|死党|死穴|死地|死后/g;

function cleanTextForPoison(raw: string): string {
  return String(raw || "").replace(POISON_NOISE_RE, "");
}

function cleanTextForViolent(raw: string): string {
  return String(raw || "").replace(VIOLENT_NOISE_RE, "");
}

function splitClauses(text: string): string[] {
  return String(text || "")
    .split(/[\n。！？；;!?]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 规范化单条准备记录，防止脏档/数组/非整数轮次污染状态 */
export function normalizeOrderPrep(raw: unknown): Preparation | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const target = typeof o.target === "string" ? o.target.trim().slice(0, 60) : "";
  const me = typeof o.me === "string" ? o.me.trim().slice(0, 60) : "";
  const place = typeof o.place === "string" ? o.place.trim().slice(0, 80) : "";
  const drug = typeof o.drug === "string" ? o.drug.trim().slice(0, 80) : "";
  const round = typeof o.round === "number" && Number.isFinite(o.round) ? Math.trunc(o.round) : NaN;
  if (!target || !me || !place || !Number.isInteger(round) || round < 1) return undefined;
  const itemKey = typeof o.itemKey === "string" && o.itemKey.trim() ? o.itemKey.trim().slice(0, 160) : undefined;
  const mode: "poison" | "ambush" = o.mode === "poison" || o.mode === "ambush" ? o.mode : drug ? "poison" : "ambush";
  return {
    target,
    me,
    place,
    round,
    drug,
    ...(itemKey ? { itemKey } : {}),
    mode,
  };
}

/** 物品唯一标识：优先使用工坊/宗门 craft.id，退回稳定属性组合，绝不靠脆弱的对象引用相等 */
export function itemUniqueKey(item: GameItem | undefined | null): string {
  if (!item) return "";
  if (item.craft?.id) return `craft:${item.craft.id}`;
  return `${item.owner || "主角"}::${item.name}::${item.acquiredRound ?? 0}::${item.source || ""}`;
}

export function isRealPoisonItem(item: GameItem | undefined | null, me: string): boolean {
  if (!item) return false;
  const owner = item.owner || me;
  if (owner !== me) return false;
  if (!Number.isFinite(item.quantity) || item.quantity <= 0) return false;
  if (item.damaged) return false;
  if (item.craft && item.craft.durability <= 0) return false;
  const isConsumable = item.category === "consumable" || (!!item.craft && /药|散|膏|丸|饮|液|粉|露|毒/.test(item.name));
  if (!isConsumable) return false;
  if (!POISON_NAME_RE.test(item.name)) return false;
  if (ANTIDOTE_RE.test(item.name)) return false;
  return true;
}

function isUsableWeapon(item: GameItem | undefined | null, actor: any, me: string): boolean {
  if (!item) return false;
  if ((item.owner || me) !== me) return false;
  if (!Number.isFinite(item.quantity) || item.quantity <= 0) return false;
  if (item.damaged) return false;
  if (item.craft) {
    if (item.craft.slot !== "held" || item.craft.durability <= 0) return false;
    const wornId = actor?.attire?.worn?.held?.itemId;
    return !wornId || wornId === item.craft.id;
  }
  return item.equipped === true && item.category === "weapon";
}

/** 从真实司法状态中提取经系统核验、可执行死刑的判决名单（绝不接受玩家口头伪造判决） */
export function judicialVerdictsFromJustice(
  justice: JusticeState | undefined | null,
  round: number,
  targetNames: string[] = []
): JudicialVerdict[] {
  if (!justice || !Array.isArray(justice.cases)) return [];
  const out: JudicialVerdict[] = [];
  for (const c of justice.cases) {
    if (!c || c.verdict !== "death") continue;
    if (c.status === "pardoned" || c.status === "escaped" || c.status === "served") continue;
    if (c.identityConfirmed === false) continue;
    const executable = c.status === "executed" || (c.reviewUntil !== undefined && round >= c.reviewUntil);
    if (!executable) continue;
    const haystack = [
      c.label,
      c.note,
      c.verdictNote,
      c.suspectAlias,
      (c as any).suspectName,
      (c as any).defendant,
      (c as any).target,
    ].filter(Boolean).join(" ");
    for (const name of targetNames) {
      if (!name) continue;
      if (haystack.includes(name) || c.suspectAlias === name) {
        out.push({
          caseId: c.id,
          target: name,
          status: c.status === "executed" ? "executed" : "death_verdict",
          authority: "巡守卫所",
          verified: true,
        });
      }
    }
  }
  return out;
}

function isClauseNonCommitted(clause: string): boolean {
  return RUMOR_RE.test(clause) || PLAN_OR_ASK_RE.test(clause);
}

function isClauseNegatedAction(clause: string): boolean {
  return /(?:没|未|不|无|别|莫|勿|并非|绝不|决不|不敢|不愿|不想|不能|不会|差点|险些|未能|未曾)\s*.{0,4}(?:下毒|投毒|施毒|放毒|毒死|毒杀|杀|斩|砍|捅|刺|勒|掐|袭|灭口|弄死)/.test(clause);
}

/** 语义识别玩家行动意图：区分计划、否定、传闻、准备与真正的行动 */
export function classifyActionIntent(words: string, actionType?: string): ActionIntent {
  const raw = String(words || "").trim();
  const clauses = splitClauses(raw);
  let preparing = false;
  let activePoisonAttack = false;
  let toxic = false;
  let violent = false;
  let sawNonCommitted = false;

  for (const clause of clauses) {
    const cleanP = cleanTextForPoison(clause);
    const cleanV = cleanTextForViolent(clause);
    const nonCommitted = isClauseNonCommitted(clause);
    const negated = isClauseNegatedAction(clause);

    if (nonCommitted || negated) {
      if (POISON_NAME_RE.test(cleanP) || GENERIC_ATTACK_RE.test(cleanV)) {
        sawNonCommitted = true;
      }
      continue;
    }

    if (PREP_RE.test(cleanP) || PREP_RE.test(cleanV)) {
      preparing = true;
      if (POISON_NAME_RE.test(cleanP) || /备毒|准备毒|调配毒|研制毒|配制毒|炼毒|买毒|取毒|寻毒|配毒/.test(cleanP)) {
        toxic = true;
      }
      continue;
    }

    if (ACTIVE_POISON_RE.test(cleanP)) {
      activePoisonAttack = true;
      toxic = true;
      violent = true;
      continue;
    }

    if (ACTIVE_VIOLENT_RE.test(cleanV)) {
      violent = true;
      continue;
    }

    // 简短命令式（如「毒乙」「杀乙」）且非询问/非否定/非转述
    if (/(?:^|[\s，,、])(?:毒|杀|斩|砍|捅|刺)(?:向|死|掉|了)?/.test(cleanV)) {
      violent = true;
      if (/(?:^|[\s，,、])毒/.test(cleanP) && POISON_NAME_RE.test(cleanP)) {
        activePoisonAttack = true;
        toxic = true;
      }
    }
  }

  // actionType === "combat" 视为真实暴力意图（除非文字明确是否定/撤退）
  if (actionType === "combat" && !sawNonCommitted) {
    violent = true;
  }

  return {
    activePoisonAttack,
    toxic,
    preparing,
    violent,
    nonCommitted: sawNonCommitted && !violent && !activePoisonAttack && !preparing,
  };
}

const rank = (s: any) => parseRealm(s?.powerPanel?.realm || s?.realm).rank;
const at = (s: any) => String(s?.status?.location || s?.location || "").trim();

export function assess(c: GuardContext): GuardAssessment {
  const { sheets, me, words, place, round } = c;
  const actor = sheets[me];
  const blocked = new Set<string>();
  const judicialAllowed = new Set<string>();
  const focus = new Set<string>();
  const reasons: Record<string, string[]> = {};

  const intent = classifyActionIntent(words, c.actionType);
  const drug = c.items.find((i) => isRealPoisonItem(i, me));
  const actorRankRaw = rank(actor);
  const actorRank = actorRankRaw ?? 1;

  let next: Preparation | undefined;
  let spend: GameItem | undefined;
  let spendKey: string | undefined;

  const names = Object.keys(sheets);
  const verifiedJudicial = new Set(
    (c.judicial || [])
      .filter((j) => j && j.verified === true && (j.status === "death_verdict" || j.status === "executed"))
      .map((j) => j.target)
  );

  for (const name of names) {
    const s = sheets[name];
    if (!s || s.dead || name === me) continue;

    // 有效司法裁定：与普通攻击分开，不得误挡庭审/依法执行
    if (verifiedJudicial.has(name)) {
      judicialAllowed.add(name);
      if (c.target ? name === c.target : words.includes(name)) focus.add(name);
      continue;
    }

    const primary = c.target ? name === c.target : words.includes(name);
    const leader = Boolean(s.orderLeader) || LEADER_RE.test([s.role, s.title, s.rank, s.identity].join(""));
    const targetRankRaw = rank(s);
    const targetRank = targetRankRaw ?? (leader ? 3 : 1);
    const strong = leader || targetRank > actorRank || Boolean(s.orderId);
    if (!strong && !intent.toxic && !intent.activePoisonAttack) continue;

    const here = Boolean(place) && at(s) === place;
    const guards = s.orderId
      ? names.filter(
          (n) => n !== name && n !== me && sheets[n]?.orderId === s.orderId && at(sheets[n]) === place && !sheets[n].dead && sheets[n].onGuard
        ).length
      : 0;

    const wantsPoison = intent.activePoisonAttack || (intent.preparing && intent.toxic);
    const drugKey = wantsPoison ? drug?.name || "" : "";
    const drugItemKey = wantsPoison ? itemUniqueKey(drug) : "";
    const p = normalizeOrderPrep(c.prepared);
    const prepMatchesItem = !p?.itemKey || !wantsPoison || p.itemKey === drugItemKey;
    const ready = Boolean(
      p &&
        p.target === name &&
        p.place === place &&
        p.me === me &&
        p.round < round &&
        round - p.round <= 3 &&
        (wantsPoison ? p.drug === drugKey && Boolean(drugKey) && prepMatchesItem : p.mode === "ambush" || p.drug === "")
    );

    const trained = (actor?.powerPanel?.arts || []).some((a: any) => /毒|药理|暗杀|医/.test(String(a?.name || "")));
    const weapon = c.items.some((i) => isUsableWeapon(i, actor, me));
    const studied = Array.isArray(actor?.study?.lessons) && actor.study.lessons.some((l:any)=>
      l?.category==="shadow" && l.xp>=l.need && /伪装|易容|行刺|暗杀|跟踪/.test(l.name));
    const lead = actor?.study?.lead;
    const lure = lead?.name===name && lead?.place===c.place && round>lead.round && round-lead.round<=3;
    const attack = actorRank + (studied ? 1 : 0) + (lure ? 1 : 0) + (weapon ? 1 : 0) + (ready ? 2 : 0) + (trained && wantsPoison ? 4 : 0);
    const defence = Math.max(leader ? 3 : 1, targetRank) + Math.min(guards, 2);

    if (primary) {
      focus.add(name);
      if (intent.preparing && here && (!wantsPoison || drug)) {
        next = {
          target: name,
          me,
          place,
          round,
          drug: wantsPoison ? drug?.name || "" : "",
          ...(wantsPoison && drug ? { itemKey: itemUniqueKey(drug) } : {}),
          mode: wantsPoison ? "poison" : "ambush",
        };
      }
    }

    const why: string[] = [];
    if (!primary) why.push("未当面锁定目标");
    if (!here) why.push("不在同一地点");
    if (intent.preparing) why.push("尚在准备阶段");
    if (attack < defence) why.push(`实力/准备不足(${attack}<${defence})`);
    if (intent.activePoisonAttack && (!ready || !drug)) why.push(!drug ? "缺乏可用真实毒物" : "缺少同场同物备毒");
    if (leader && actorRank === 1 && !trained && !weapon && !ready) why.push("凡人无准备无器物难以加害首领");
    if (leader && actorRank === 1 && !trained && !weapon && !intent.activePoisonAttack) why.push("凡人无本事无器物难以正面格杀首领");

    if (why.length > 0) {
      blocked.add(name);
      reasons[name] = why;
    } else if (intent.activePoisonAttack && drug) {
      spend = drug;
      spendKey = itemUniqueKey(drug);
    }
  }

  // 只有在真实高危攻击（且涉及受限目标）时才整段暂存；日常非暴力回合走句级滑窗
  const holdStream = blocked.size > 0 && (intent.violent || intent.activePoisonAttack);

  return {
    blocked,
    judicialAllowed,
    focus,
    next,
    spend,
    spendKey,
    toxic: intent.toxic,
    activePoisonAttack: intent.activePoisonAttack,
    preparing: intent.preparing,
    violent: intent.violent,
    holdStream,
    reasons,
  };
}

function sentenceAssertsDeath(clause: string): boolean {
  const trimmed = clause.trim();
  if (!trimmed) return false;
  if (/^RESULT\s*\|\s*fatal/i.test(trimmed)) return true;
  if (isClauseNonCommitted(trimmed) || isClauseNegatedAction(trimmed)) return false;
  if (WITNESS_FRAME_RE.test(trimmed) && !/(?:亲手|当场).{0,4}(?:杀|毒死|暴毙|毙命|断气)/.test(trimmed)) {
    // 「掌门听闻丙死了，大怒」属于转述/反应句，除非主语本身在句首被写死
    if (!/(?:^|[，,])\s*[^，,]{1,6}(?:当场暴毙|气绝身亡|咽气|断气|毙命|身亡|丧命)/.test(trimmed)) {
      return false;
    }
  }
  const scrubbed = trimmed.replace(DEATH_IDIOM_RE, "");
  if (!FATAL_CLAIM_RE.test(scrubbed)) return false;
  // 排除「没能杀」「未能毒死」「差点丧命」「若他死了」这类否定/未遂/假设
  if (/(?:没|未|不|无|差点|险些|未能|未曾|避开|躲过|解了|扛住|救回)\s*.{0,4}(?:丧命|毙命|身亡|断气|气绝|咽气|暴毙|身死|死去|死了|毒死|杀死|斩杀|击杀|殒命)/.test(scrubbed)) {
    return false;
  }
  return true;
}

/** 校验正文与 world_patch.dead 是否越权写死了受限目标 */
export function checkResult(g: GuardAssessment, story: string, dead: string[]): string {
  // 1. world_patch / 结构化死亡名单硬拦截（排除有效司法裁定）
  if (dead.some((n) => g.blocked.has(n) && !g.judicialAllowed.has(n))) {
    return "死亡名单与在场、实物或本事不符";
  }
  if (!g.blocked.size) return "";

  const text = String(story || "");
  if (!text.trim()) return "";

  // 显式 RESULT|fatal 单独判定：只当目标确实落在受限范围才拦，不连坐无关弱目标
  const hasExplicitFatal = /RESULT\s*\|\s*fatal/i.test(text);
  const blockedNames = [...g.blocked].filter((n) => !g.judicialAllowed.has(n));
  if (!blockedNames.length) return "";

  if (hasExplicitFatal) {
    const focusBlocked = [...g.focus].some((n) => g.blocked.has(n) && !g.judicialAllowed.has(n));
    const focusAllAllowed = g.focus.size > 0 && [...g.focus].every((n) => !g.blocked.has(n));
    if (focusBlocked || (!focusAllAllowed && g.violent)) {
      return "致命结果缺少同场、准备或实力依据";
    }
  }

  // 2. 逐句语义核验（拒绝「提及掌门就整轮误杀」）
  const clauses = splitClauses(text);
  const focusHasBlocked = [...g.focus].some((n) => g.blocked.has(n) && !g.judicialAllowed.has(n));
  const focusOnlyAllowed = g.focus.size > 0 && [...g.focus].every((n) => !g.blocked.has(n));

  for (const clause of clauses) {
    if (!sentenceAssertsDeath(clause)) continue;

    // 情况 A：句子明确点名了某个受限目标，且不是「乙看着丙断气」这种旁观句
    for (const name of blockedNames) {
      if (!clause.includes(name)) continue;
      const bystander = new RegExp(`${name}[^，。]{0,4}(?:听闻|得知|看见|看到|看着|冷笑|笑道|怒道|喝道|避开|躲过|走近|检查|叹气)`);
      if (bystander.test(clause) && !new RegExp(`${name}(?:当场|突然|随即|终于|终究|还是)?(?:丧命|毙命|身亡|断气|气绝|咽气|暴毙|身死|死去|已死|死了|殒命)`).test(clause)) {
        continue;
      }
      return "致命结果缺少同场、准备或实力依据";
    }

    // 情况 B：句子未点名，但直接用「掌门/宗主/首领…」且主语确实是受限目标（并非「丙死了，消息传到掌门耳中」）
    if (LEADER_RE.test(clause) && !focusOnlyAllowed) {
      const leaderIsVictim = /(?:掌门|宗主|首领|帮主|教主|门主|城主)(?:[^，。]{0,6})(?:丧命|毙命|身亡|断气|气绝|咽气|没了气息|毒发身死|暴毙|身死|死去|死亡|已死|死了|一命呜呼|命丧|魂飞魄散|魂归九泉|再无生息|已无心跳|尸身冰冷|殒命|气绝身亡)/.test(clause)
        || /(?:杀死|毒死|斩杀|击杀|毙了|弄死)(?:了|那)?(?:掌门|宗主|首领|帮主|教主|门主|城主)/.test(clause);
      if (leaderIsVictim) {
        return "致命结果缺少同场、准备或实力依据";
      }
    }

    // 情况 C：本轮暴力锁定了受限目标（focus 含 blocked），句中用代词/无主句宣布死亡
    if (focusHasBlocked && g.violent && !focusOnlyAllowed) {
      if (/(?:他|她|对方|那人|此人)?(?:当场|突然|随即)?(?:丧命|毙命|身亡|断气|气绝|咽气|没了气息|毒发身死|暴毙|身死|死去|已死|死了|一命呜呼|再无生息|尸身冰冷|殒命)/.test(clause)) {
        return "致命结果缺少同场、准备或实力依据";
      }
    }
  }

  return "";
}

/** 只有真正发起且已落定结算的施毒回合（非备毒、非未定、非受阻）才扣毒物 */
export function shouldConsumePoison(guard: GuardAssessment, outcome: string): boolean {
  if (!guard.spend || !guard.activePoisonAttack || guard.preparing || guard.next) return false;
  return outcome === "gained" || outcome === "costly" || outcome === "fatal";
}

/** 扣减毒物（幂等防重：若 storedItemChanges 已对同一瓶毒药记过 use/lose/destroy，则不二次扣减） */
export function consumePoisonItem(
  items: GameItem[],
  guard: GuardAssessment,
  outcome: string,
  storedItemChanges: Array<{ operation: string; name: string; owner?: string }> = []
): { items: GameItem[]; consumed: boolean; reason?: string } {
  if (!shouldConsumePoison(guard, outcome)) return { items, consumed: false };
  const targetKey = guard.spendKey || itemUniqueKey(guard.spend);
  const spendName = guard.spend?.name || "";
  const spendOwner = guard.spend?.owner;
  const alreadyDeducted = storedItemChanges.some(
    (c) =>
      c.name === spendName &&
      (c.operation === "consume" || c.operation === "discard" || c.operation === "destroy") &&
      (!c.owner || !spendOwner || c.owner === spendOwner)
  );
  if (alreadyDeducted) {
    return { items, consumed: false, reason: "already_deducted_by_item_changes" };
  }

  let consumed = false;
  const next = items.flatMap((it) => {
    if (!consumed && itemUniqueKey(it) === targetKey && it.quantity > 0) {
      consumed = true;
      return it.quantity > 1 ? [{ ...it, quantity: it.quantity - 1 }] : [];
    }
    return [it];
  });
  return { items: next, consumed };
}

/** 判断某条 itemChange 是否属于本次毒物自动结算（避免误拦买包子等无关消耗品） */
export function shouldDropPoisonItemChange(
  guard: GuardAssessment,
  change: { name: string; operation: string },
  items: GameItem[]
): boolean {
  if (!guard.activePoisonAttack && !(guard.preparing && guard.toxic)) return false;
  if (guard.spend?.name && change.name === guard.spend.name) return true;
  if (guard.toxic && POISON_NAME_RE.test(change.name) && !ANTIDOTE_RE.test(change.name)) {
    if (change.operation === "consume" || change.operation === "discard" || change.operation === "destroy" || change.operation === "use" || change.operation === "lose") return true;
    return items.some((i) => i.name === change.name && i.category === "consumable" && POISON_NAME_RE.test(i.name));
  }
  return false;
}

/**
 * 流式安全闸门：
 *  - holdStream=true（暴力/施毒针对受限目标）：整轮暂存待最终 checkResult；
 *  - holdStream=false（日常对话/开篇/交易/否定/传闻）：按句实时放行，只在遇到疑似致命句时立刻转入暂存，兼顾流畅与安全！
 */
export function createSafeStreamGate(guard: GuardAssessment) {
  let holding = guard.holdStream;
  let sentenceBuf = "";
  const heldEvents: Array<{ type: "token" | "mark"; content: string }> = [];

  const drainSafeSentences = (forceAll: boolean): Array<{ type: "token" | "mark"; content: string }> => {
    if (holding) return [];
    const emit: Array<{ type: "token" | "mark"; content: string }> = [];
    while (true) {
      const m = sentenceBuf.match(/[。！？；!?\n]/);
      if (!m || m.index === undefined) break;
      const cut = m.index + 1;
      const piece = sentenceBuf.slice(0, cut);
      if (guard.blocked.size > 0 && checkResult(guard, piece, [])) {
        holding = true;
        heldEvents.push({ type: "token", content: sentenceBuf });
        sentenceBuf = "";
        return emit;
      }
      sentenceBuf = sentenceBuf.slice(cut);
      emit.push({ type: "token", content: piece });
    }
    if (forceAll && sentenceBuf) {
      if (guard.blocked.size > 0 && checkResult(guard, sentenceBuf, [])) {
        holding = true;
        heldEvents.push({ type: "token", content: sentenceBuf });
        sentenceBuf = "";
      } else {
        emit.push({ type: "token", content: sentenceBuf });
        sentenceBuf = "";
      }
    }
    return emit;
  };

  return {
    get holding() {
      return holding;
    },
    pushToken(text: string): Array<{ type: "token" | "mark"; content: string }> {
      if (!text) return [];
      if (holding) {
        heldEvents.push({ type: "token", content: text });
        return [];
      }
      sentenceBuf += text;
      return drainSafeSentences(false);
    },
    pushMark(mark: string): Array<{ type: "token" | "mark"; content: string }> {
      if (!mark) return [];
      if (holding || /^RESULT\s*\|\s*fatal/i.test(mark.trim())) {
        holding = true;
        if (sentenceBuf) {
          heldEvents.push({ type: "token", content: sentenceBuf });
          sentenceBuf = "";
        }
        heldEvents.push({ type: "mark", content: mark });
        return [];
      }
      return [{ type: "mark", content: mark }];
    },
    flush(): Array<{ type: "token" | "mark"; content: string }> {
      if (holding) {
        if (sentenceBuf) {
          heldEvents.push({ type: "token", content: sentenceBuf });
          sentenceBuf = "";
        }
        return [];
      }
      return drainSafeSentences(true);
    },
    /** 最终 checkResult 通过后释放所有暂存事件 */
    releaseHeld(): Array<{ type: "token" | "mark"; content: string }> {
      const out = heldEvents.slice();
      heldEvents.length = 0;
      return out;
    },
  };
}
