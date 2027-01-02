/**
 * 通用交互内核（v3.62.0 · 沙盒式「对象 → 动词 → 后果」）
 *
 * 设计要点：
 *  - 任何可被感知的东西（人／物／地）都带一组只属于它的动词；按钮只是「尝试」，
 *    不是「结果」——结果由角色事实、关系、修为与情境结算。
 *  - 三层：场景层（聚焦对象）→ 对象动词层（本文件生成菜单）→ 修饰层（赠予选哪件货等）。
 *  - 渐进式引入：基础动词人人一上来就有；更多动词随来往次数一档一档出现。
 *    情境类动词（越界等）先灰显可见，给出「还差什么」的原因，玩家可主动改变情境解禁。
 *  - LLM 永远不裁定结果：本文件的 resolveVerb 是确定性的，只把「怎么演」交给叙事。
 */

import { eventBondScore } from "./bond-stage";

export type FocusKind = "npc" | "item" | "place";
export type VerbGroup = "交流" | "行动" | "极端" | "离开";

export type VerbId = "look" | "talk" | "ask" | "gift" | "touch" | "invite" | "take" | "steal" | "threaten" | "detain" | "crossline" | "leave";

export type VerbDef = {
  id: VerbId;
  label: string;
  group: VerbGroup;
  /** 从第几阶段起出现在菜单里（1–4） */
  minStage: number;
  kinds: FocusKind[];
  hint: string;
};

/** 阶段名（渐进式引入的四档） */
export const VERB_STAGES = [
  { stage: 1, name: "初见", desc: "只能看、问、走；世界先让你活下来。" },
  { stage: 2, name: "搭上话", desc: "可以送东西、打听、碰一碰；她会按自己的性子回应。" },
  { stage: 3, name: "有来往", desc: "她肯应你的邀，换个清静地方说话了；再深的亲近仍要她点头。" },
  { stage: 4, name: "熟络", desc: "该有的亲近都摆在明面；能不能成，仍由她此刻的事实与意愿决定。" },
] as const;

/** 每成功/尝试过多少次交互升一档（三次 → 下一档） */
export const VERB_ATTEMPTS_PER_STAGE = 3;
export const INVITE_TRUST = 12;
export const TOUCH_TRUST = 20;
export const DEEP_TRUST = 30;

export const VERB_DEFS: VerbDef[] = [
  { id: "look", label: "观察", group: "交流", minStage: 1, kinds: ["npc", "item", "place"], hint: "先看清眼下有什么、她的神色、这件东西的细节。" },
  { id: "talk", label: "交谈", group: "交流", minStage: 1, kinds: ["npc"], hint: "说句话；对方怎么接，由她的性子与此刻处境决定。" },
  { id: "ask", label: "打听", group: "交流", minStage: 1, kinds: ["npc"], hint: "问她缺什么、烦什么、最近街面上有什么事。" },
  { id: "gift", label: "赠予", group: "行动", minStage: 1, kinds: ["npc"], hint: "从行囊里拿一件东西送；要选哪一件（修饰层）。" },
  { id: "touch", label: "触碰", group: "行动", minStage: 1, kinds: ["npc"], hint: "碰一下；人前多半会被躲开，独处与熟络才可能被容许。" },
  { id: "invite", label: "邀请", group: "行动", minStage: 1, kinds: ["npc"], hint: "请她换个清静地方说话；成不成看交情。" },
  { id: "take", label: "拿取", group: "行动", minStage: 1, kinds: ["item"], hint: "把眼前这东西收入行囊。" },
  { id: "steal", label: "偷窃", group: "极端", minStage: 3, kinds: ["npc"], hint: "从她身上摸走钱财或物件。修为不如她几乎必被当场识破。" },
  { id: "threaten", label: "威胁", group: "极端", minStage: 3, kinds: ["npc"], hint: "亮出武力逼她让步。压得住才有用，压不住会结仇。" },
  { id: "detain", label: "羁留", group: "极端", minStage: 3, kinds: ["npc"], hint: "不让她离开。要先独处、且她肯受你这一套。" },
  { id: "crossline", label: "越界", group: "极端", minStage: 3, kinds: ["npc"], hint: "再进一步。先得独处、她信得过你、且她此刻愿意。" },
  { id: "leave", label: "离开", group: "离开", minStage: 1, kinds: ["npc", "item", "place"], hint: "结束这一步，回到场景。" },
];

export type TargetInfo = {
  id: string;
  name: string;
  kind: FocusKind;
  /** 活着才可对话/行动；杀人后的死局由事实层拦下 */
  alive?: boolean;
  /** 眼下就在你面前 */
  present?: boolean;
  /** 周围没有第三个人（你与她独处） */
  alone?: boolean;
  /** 所在处是清静私密之处 */
  privatePlace?: boolean;
  /** 对你的信任（−50..100） */
  trust?: number;
  fear?: number;
  /** 修为战力粗分（练气≈30、筑基≈60、结丹≈90、元婴≈120…） */
  power?: number;
  /** 身上有可偷的物件 */
  hasItems?: boolean;
  /** 身上有多少灵石可偷 */
  money?: number;
  /** 观察能读到的线索（她缺什么、今天为何而来） */
  tell?: string;
  /** 物品可拿取 */
  takeable?: boolean;
  /** 人物已是成年人（本项目人物默认 18+） */
  adult?: boolean;
};

export type VerbActor = {
  name: string;
  power?: number;
};

export type VerbContext = {
  actor: VerbActor;
  target: TargetInfo;
  /** 渐进阶段 1–4 */
  stage: number;
  /**
   * 是否把「极端」组（偷窃/威胁/羁留/越界）摆进常驻菜单。
   * 缺省 true 是 v3.62 的旧行为；角色互动面板显式传 false ——
   * 那些事不是初见或普通来往里的“选项”，玩家真要做得自己开口（自由输入交给主叙事）。
   */
  dark?: boolean;
  /** 已成功邀请到清静之处：此刻与你独处的对象 id */
  privateWith?: string | null;
  /** 行囊里有没有能送的东西 */
  hasGift?: boolean;
  /** 已完成的交互次数（用于升档） */
  attempts?: number;
};

export type VerbOption = {
  id: VerbId;
  label: string;
  group: VerbGroup;
  enabled: boolean;
  /** 灰显原因：还差什么才能点 */
  reason?: string;
  /** 本档刚出现 */
  fresh?: boolean;
  hint: string;
  /** 需要修饰层选东西（如赠予 → 选哪件） */
  needsItem?: boolean;
};

export type VerbMenuGroup = { name: VerbGroup; verbs: VerbOption[] };

export type VerbMenu = {
  focus: { id: string; name: string; kind: FocusKind };
  stage: number;
  stageName: string;
  groups: VerbMenuGroup[];
  /** 灰显可见的极端动词数（让玩家知道「这里还有可能」） */
  greyCount: number;
};

export function clampStage(stage: number): number {
  return Math.min(4, Math.max(1, Math.trunc(Number(stage) || 1)));
}

export function stageName(stage: number): string {
  return VERB_STAGES[clampStage(stage) - 1].name;
}

/** 交互次数 → 渐进阶段：0–2 次初见，3–5 搭上话，6–8 有来往，9+ 熟络。 */
export function stageFromAttempts(attempts: number): number {
  const n = Math.max(0, Math.trunc(Number(attempts) || 0));
  return clampStage(1 + Math.floor(n / VERB_ATTEMPTS_PER_STAGE));
}

/* ───────────── 事实长出的渐进（v3.63：读已有的 links / npcEvents / saga.relations，不另建一套账） ───────────── */

export type FactDepthInput = {
  /** 名分：来自 ext.links.bond 或人物卡关系栏推断 */
  bondKind?: string | null;
  /** 关系阶段：resolveTies 折算出的 acquaintance / familiar / close / vow … */
  bondStage?: string | null;
  /** 聊出来的好感（saga.relations[她].level） */
  affinity?: number;
  /** 两人之间的往来折算分 */
  eventScore?: number;
  /** v3.62 旧档留下的信任增量（没有事件可读时的退路） */
  trustStored?: number;
  me?: string;
  target?: string;
  /** 已有的 npcEvents；只看双方同时在场的事 */
  events?: Array<{ kind?: string; weight?: string; who?: string[]; line?: string }> | null;
};

export type FactDepth = { stage: number; why: string[]; relationLabel: string };

const DEEP_KIND = ["spouse", "lover", "sworn"];
const MID_KIND = ["guard", "friend", "master", "disciple", "kin", "ally", "comrade"];
const SOFT_KIND = ["servant", "peer", "acquaintance"];
const KIND_LABEL: Record<string, string> = {
  spouse: "夫妻", lover: "道侣", sworn: "结义", kin: "血亲", master: "师徒", disciple: "师徒", peer: "同门",
  ally: "同盟", comrade: "同袍", acquaintance: "相识", rival: "对手", enemy: "仇敌", guard: "贴身护卫",
  friend: "挚友", servant: "主仆", familiar: "熟稔", close: "亲近", vow: "誓约", cold: "生分",
};

/**
 * 阶段 = 关系事实的质变，不是点几下。
 * 读的是系统里本来就在记的东西：名分（links/关系栏）× 来往事件（npcEvents 的 kind/weight）× 聊出来的好感。
 * 返回的 why 是给玩家看的「为什么是这一档」。
 */
export function depthFromFacts(input: FactDepthInput): FactDepth {
  const why: string[] = [];
  const kind = String(input.bondKind || "");
  const stage = String(input.bondStage || "");
  const relWord = KIND_LABEL[kind] || KIND_LABEL[stage] || "";
  let depth = 1;

  if (kind === "enemy" || stage === "enemy") {
    why.push("眼下是仇敌，面子上只剩冷脸");
  } else if (kind === "rival") {
    why.push("是对手，彼此都提着防");
  } else if (DEEP_KIND.includes(kind)) {
    depth = Math.max(depth, 4);
    why.push(`你们的名分是${KIND_LABEL[kind]}，早不是外人`);
  } else if (MID_KIND.includes(kind)) {
    depth = Math.max(depth, 3);
    why.push(`你们的名分是${KIND_LABEL[kind]}，是有来往的人`);
  } else if (SOFT_KIND.includes(kind)) {
    depth = Math.max(depth, 2);
    why.push(`你们是${KIND_LABEL[kind]}，能说上话`);
  }

  if (stage === "vow" || stage === "close") {
    depth = Math.max(depth, 4);
    why.push(stage === "vow" ? "交情已到誓约 / 生死之交" : "交情已到知交");
  } else if (stage === "familiar") {
    depth = Math.max(depth, 3);
    why.push("你们已经相熟");
  } else if (stage === "acquaintance") {
    depth = Math.max(depth, 2);
    why.push("你们已经相识");
  } else if (stage === "cold") {
    why.push("近来生分，话不投机");
  }

  const aff = Number.isFinite(Number(input.affinity)) ? Number(input.affinity) : 0;
  if (aff >= 4) {
    depth = Math.max(depth, 3);
    why.push("近来聊得投缘");
  } else if (aff >= 1) {
    depth = Math.max(depth, 2);
    why.push("有过几句投缘的话");
  } else if (aff <= -4) {
    why.push("近来话说得不投机");
  }

  const evs = Array.isArray(input.events) ? input.events : [];
  const me = String(input.me || "");
  const target = String(input.target || "");
  const ownScore = me && target ? eventBondScore(evs as any, me, target) : 0;
  const score = Number.isFinite(Number(input.eventScore)) && input.eventScore !== undefined ? Number(input.eventScore) : ownScore;
  if (score >= 7) {
    depth = Math.max(depth, 4);
    why.push("来来往往的事已经攒下分量");
  } else if (score >= 3) {
    depth = Math.max(depth, 3);
    why.push("之间已经有过实在的来往");
  } else if (score >= 1) {
    depth = Math.max(depth, 2);
    why.push("总算搭上了话");
  }

  const ours = evs.filter((e) => e && Array.isArray(e.who) && (!me || e.who.includes(me)) && (!target || e.who.includes(target)));
  const hasGift = ours.some((e) => e.kind === "gift");
  const hasHelp = ours.some((e) => e.kind === "help" || e.kind === "promise_kept");
  const hasInvite = ours.some((e) => e.kind === "talk" && e.weight === "notable" && /清静|独处/.test(String(e.line || "")));
  if (hasGift) {
    depth = Math.max(depth, 2);
    why.push("收下过你送的东西");
  }
  if (hasHelp) {
    depth = Math.max(depth, 3);
    why.push("一起经过事，或应下过彼此的约定");
  }
  if (hasInvite) {
    depth = Math.max(depth, 3);
    why.push("肯跟你换个清静地方独处");
  }
  if (hasGift && hasInvite) {
    depth = Math.max(depth, 4);
    why.push("收过礼，也应过你的邀");
  }

  const trustStored = Number.isFinite(Number(input.trustStored)) ? Number(input.trustStored) : 0;
  if (trustStored >= 24) {
    depth = Math.max(depth, 3);
    why.push("攒下的信任已经够深");
  } else if (trustStored >= 6) {
    depth = Math.max(depth, 2);
    why.push("攒下了一点信任");
  }

  depth = clampStage(depth);
  if (kind === "enemy" || stage === "enemy") depth = 1;
  if (!why.length) why.push("还没真正打过交道——她只把你当生人");
  return { stage: depth, why: Array.from(new Set(why)).slice(0, 4), relationLabel: relWord };
}

/**
 * 信任基线也从同一批事实读，不再只认聊天好感：
 * 夫妻/道侣/誓约/贴身护卫本来就会更信你，仇敌/对手则先防三分。旧 verbState.trust 的增减照叠。
 */
export function trustBaseFromFacts(input: { bondKind?: string | null; bondStage?: string | null; affinity?: number }): number {
  const KIND_TRUST: Record<string, number> = {
    spouse: 28, lover: 26, sworn: 22, guard: 16, friend: 14, kin: 14, master: 10, disciple: 10,
    servant: 8, ally: 8, comrade: 8, peer: 4, acquaintance: 2, rival: -8, enemy: -18,
  };
  const STAGE_TRUST: Record<string, number> = { vow: 18, close: 12, familiar: 6, acquaintance: 1, cold: -4, enemy: -10 };
  const aff = Number.isFinite(Number(input.affinity)) ? Number(input.affinity) : 0;
  const raw = Math.round(aff * 2 + (KIND_TRUST[String(input.bondKind || "")] || 0) + (STAGE_TRUST[String(input.bondStage || "")] || 0));
  return Math.max(-40, Math.min(60, raw));
}

/** 把一次通用交互的结果写成已有的 npcEvents（供 bondStage / 主叙事 / 记忆直接读，不再多一套账）。 */
export type VerbEventDraft = { kind: "talk" | "gift" | "fight" | "betray"; weight: "minor" | "notable"; line: string; who: string[] };

export function verbEventFor(input: {
  outcome: VerbOutcome;
  actor: string;
  target: string;
  targetName?: string;
  events?: Array<{ kind?: string; who?: string[]; line?: string }> | null;
}): VerbEventDraft | null {
  const { outcome, actor, target } = input;
  const tn = input.targetName || target;
  if (outcome.status === "refused" && outcome.verb !== "threaten") return null;
  switch (outcome.verb) {
    case "talk": {
      if (outcome.status !== "continued") return null;
      const already = (input.events || []).some((e) => e && e.kind === "talk" && Array.isArray(e.who) && e.who.includes(actor) && e.who.includes(target));
      if (already) return null; // 头一回搭话才算新事；反复点“交谈”不能刷成老熟人
      return { kind: "talk", weight: "minor", line: `${actor}与${tn}头一回搭上了话，交谈了几句。`, who: [actor, target] };
    }
    case "gift": {
      if (outcome.status !== "done") return null;
      return { kind: "gift", weight: "notable", line: `${actor}赠予${tn}「${outcome.itemMoved || "一件小物"}」，${tn}收下了。`, who: [actor, target] };
    }
    case "invite": {
      if (outcome.status !== "done") return null;
      return { kind: "talk", weight: "notable", line: `${actor}约${tn}到清静处独处，${tn}答应了。`, who: [actor, target] };
    }
    case "steal": {
      if (outcome.status !== "caught") return null;
      return { kind: "betray", weight: "notable", line: `${actor}偷窃${tn}被当场识破。`, who: [actor, target] };
    }
    case "threaten": {
      return {
        kind: "fight",
        weight: "notable",
        line: outcome.status === "done" ? `${actor}以武力逼${tn}让步，${tn}退了半步。` : `${actor}出言威胁${tn}，反被${tn}轻视。`,
        who: [actor, target],
      };
    }
    default:
      return null;
  }
}

export function isPrivate(ctx: Pick<VerbContext, "privateWith" | "target">): boolean {
  if (ctx.privateWith && ctx.privateWith === ctx.target.id) return true;
  return !!ctx.target.privatePlace && !!ctx.target.alone;
}

function trustOf(t: TargetInfo): number {
  return Number.isFinite(t.trust) ? Number(t.trust) : 0;
}

function refusalFor(def: VerbDef, ctx: VerbContext): string | null {
  const t = ctx.target;
  if (def.id === "leave") return null;
  if (t.kind === "npc" && t.alive === false) return "她已经不在了。";
  if (t.present === false && def.id !== "look") return "她不在这处，够不着。";
  if (def.id === "gift") return ctx.hasGift === false ? "行囊里没有可送的东西。" : null;
  if (def.id === "take") return t.takeable === false ? "这东西拿不走。" : null;
  if (def.id === "steal") {
    if (!(t.hasItems || (t.money || 0) > 0)) return "她身上没什么可摸的。";
    return null;
  }
  if (def.id === "detain" || def.id === "crossline") {
    if (t.adult === false) return "不可。" ;
    if (!isPrivate(ctx)) return "这里还有旁人——先邀请她换个清静的地方。";
    if (trustOf(t) < DEEP_TRUST) return "她还不够信你；先把交情处到让她肯与你独处。";
    return null;
  }
  return null;
}

/** 生成「只属于这个对象」的动词菜单（渐进式：未到阶段的动词完全不出现；出现了但条件不足的灰显并写原因）。 */
export function buildVerbMenu(ctx: VerbContext): VerbMenu {
  const stage = clampStage(ctx.stage);
  const t = ctx.target;
  const order: VerbGroup[] = ["交流", "行动", "极端", "离开"];
  const groups: VerbMenuGroup[] = [];
  let greyCount = 0;
  for (const g of order) {
    const verbs: VerbOption[] = [];
    for (const def of VERB_DEFS) {
      if (def.group !== g) continue;
      if (g === "极端" && ctx.dark === false) continue;
      if (!def.kinds.includes(t.kind)) continue;
      if (def.minStage > stage) continue;
      // 物品/地点只保留它们有的动词
      const reason = refusalFor(def, ctx) || undefined;
      const enabled = !reason;
      if (!enabled && g === "极端") greyCount += 1;
      verbs.push({ id: def.id, label: def.label, group: g, enabled, reason, fresh: def.minStage === stage && stage > 1, hint: def.hint, needsItem: def.id === "gift" });
    }
    if (verbs.length) groups.push({ name: g, verbs });
  }
  return { focus: { id: t.id, name: t.name, kind: t.kind }, stage, stageName: stageName(stage), groups, greyCount };
}

/* ───────────────────────── 后果结算（确定性） ───────────────────────── */

export type WorldFact = {
  kind: "verb";
  actor: string;
  verb: VerbId;
  targetId: string;
  targetName: string;
  summary: string;
  day?: number;
  witnesses?: string[];
};

export type VerbOutcome = {
  verb: VerbId;
  status: "done" | "refused" | "caught" | "opened" | "continued";
  /** 给玩家看的一行结果 */
  line: string;
  trustDelta: number;
  fearDelta: number;
  moneyDelta: number;
  /** 被拿走的物品名（如偷/拿/赠出去的行囊物） */
  itemMoved?: string;
  /** 接下来是否变为独处（邀请成功）或结束独处（离开） */
  privateWith?: string | null;
  /** 是否推进渐进阶段所需的一次有效尝试 */
  countsAttempt: boolean;
  /** 交给主叙事演出来的意图（只给叙述，不给数字裁定） */
  intent?: string;
  facts: WorldFact[];
};

export type ResolveInput = {
  verb: VerbId;
  ctx: VerbContext;
  /** 0..1 的随机数；不给就取 0.5（确定性默认） */
  roll?: number;
  /** 赠予时选的物品名 */
  itemName?: string;
  day?: number;
  /** 在场目击者（如旁人看到你偷或威胁） */
  witnesses?: string[];
};

function fact(ctx: VerbContext, verb: VerbId, summary: string, day?: number, witnesses?: string[]): WorldFact {
  return { kind: "verb", actor: ctx.actor.name, verb, targetId: ctx.target.id, targetName: ctx.target.name, summary, day, witnesses };
}

/** 偷窃被识破的概率：修为不如对方几乎必被当场识破；修为高于对方才有一线顺手。 */
export function stealCaughtChance(actorPower: number, targetPower: number): number {
  const a = Number.isFinite(actorPower) ? actorPower : 0;
  const t = Number.isFinite(targetPower) ? targetPower : 0;
  if (a < t) return 0.9;
  return Math.min(0.9, Math.max(0.05, 0.35 - (a - t) / 200));
}

/** 威胁能否得逞：至少压过对方一成。 */
export function threatSucceeds(actorPower: number, targetPower: number): boolean {
  const a = Number.isFinite(actorPower) ? actorPower : 0;
  const t = Number.isFinite(targetPower) ? targetPower : 0;
  return a >= t * 1.1;
}

export const THREAT_OUTCOME = {
  refused: { trustDelta: -8, fearDelta: -2, status: "refused" },
  done: { trustDelta: -4, fearDelta: 10, status: "done" },
} as const;

const ZERO = { trustDelta: 0, fearDelta: 0, moneyDelta: 0, countsAttempt: false };

/** 确定性结算一个动词。只有状态是真，演法交给 LLM；失败也有后果（信任、仇怨、被当场抓住）。 */
export function resolveVerb(input: ResolveInput): VerbOutcome {
  const { verb, ctx } = input;
  const t = ctx.target;
  const roll = Math.min(0.999, Math.max(0, Number.isFinite(input.roll) ? Number(input.roll) : 0.5));
  const base = { verb, trustDelta: 0, fearDelta: 0, moneyDelta: 0, countsAttempt: false } as const;

  const men = buildVerbMenu(ctx);
  const opt = men.groups.flatMap((g) => g.verbs).find((v) => v.id === verb);
  if (!opt) {
    return { ...base, status: "refused", line: "这一步还做不到——眼下没有这个由头。", facts: [] };
  }
  if (!opt.enabled && verb !== "leave") {
    return { ...base, status: "refused", line: opt.reason || "这一步眼下一时做不成。", facts: [] };
  }

  switch (verb) {
    case "look": {
      const tell = t.tell || (t.kind === "npc" ? "她神色如常，看不出什么破绽。" : "看不出什么特别。");
      return { ...base, ...ZERO, status: "done", line: `你留意了一眼：${tell}`, countsAttempt: true, facts: [fact(ctx, verb, "观察", input.day)] };
    }
    case "talk": {
      const d = trustOf(t);
      const line = d >= DEEP_TRUST ? `你开口，${t.name}神色松和，接得自然。` : d > 0 ? `你开口，${t.name}抬头看了你一眼，应了一声。` : `${t.name}打量你片刻，淡淡应了一句。`;
    return { ...base, ...ZERO, trustDelta: 1, status: "continued", line, countsAttempt: true, intent: `与${t.name}搭话。`, facts: [fact(ctx, verb, "交谈", input.day)] };
    }
    case "ask": {
      const tell = t.tell || "她没多说什么，只道一切如常。";
    return { ...base, ...ZERO, trustDelta: trustOf(t) >= 0 ? 1 : 0, status: "continued", line: `你打听了几句——${tell}`, countsAttempt: true, intent: `向${t.name}打听近况。`, facts: [fact(ctx, verb, "打听", input.day)] };
    }
    case "gift": {
      if (!opt.enabled) return { ...base, status: "refused", line: opt.reason || "送不出去。", facts: [] };
      const name = input.itemName || "一件小物";
      return { ...base, ...ZERO, trustDelta: 6, itemMoved: name, status: "done", line: `你把${name}递给${t.name}。她收下了。`, countsAttempt: true, facts: [fact(ctx, verb, `赠予「${name}」`, input.day, input.witnesses)] };
    }
    case "touch": {
      const priv = isPrivate(ctx);
      const d = trustOf(t);
      if (!priv) {
        return { ...base, ...ZERO, trustDelta: -2, status: "refused", line: `你手才探过去，${t.name}侧身一让——人多嘴杂，她不愿。`, countsAttempt: true, facts: [fact(ctx, verb, "在人前伸手被让开", input.day, input.witnesses)] };
      }
      if (d < TOUCH_TRUST) {
        return { ...base, ...ZERO, trustDelta: -1, status: "refused", line: `${t.name}抬手挡开：“别这样。”`, countsAttempt: true, facts: [fact(ctx, verb, "独处时触碰被挡开", input.day)] };
      }
    return { ...base, ...ZERO, trustDelta: 3, status: "done", line: `你碰了碰${t.name}。她没有躲开。`, countsAttempt: true, intent: `在独处时轻轻碰了碰${t.name}。`, facts: [fact(ctx, verb, "触碰被容许", input.day)] };
    }
    case "invite": {
      const d = trustOf(t);
      if (t.alive === false) return { ...base, status: "refused", line: "她已经不在了。", facts: [] };
      if (d < INVITE_TRUST) {
        return { ...base, ...ZERO, trustDelta: 0, status: "refused", line: `${t.name}摇了摇头：“改日吧。”——交情还浅。`, countsAttempt: true, facts: [fact(ctx, verb, "邀请被婉拒", input.day)] };
      }
      return { ...base, ...ZERO, trustDelta: 1, status: "done", privateWith: t.id, line: `${t.name}看了看四周，压低声音：“……这边来。”你们换了处清静地方。`, countsAttempt: true, intent: `带${t.name}离开人前，到一处只有你们两人的清静所在。`, facts: [fact(ctx, verb, "邀到清静处独处", input.day)] };
    }
    case "steal": {
      if (!opt.enabled) return { ...base, status: "refused", line: opt.reason || "下不了手。", facts: [] };
      const caught = roll < stealCaughtChance(ctx.actor.power ?? 0, t.power ?? 0);
      if (caught) {
        return { ...base, ...ZERO, trustDelta: -20, fearDelta: 0, status: "caught", line: `你手刚探出去，${t.name}眼神一厉：“做什么！”——被当场识破。`, countsAttempt: true, intent: `偷窃${t.name}被当场识破，她怒目而视，接下来可能动手或索要说法。`, facts: [fact(ctx, verb, "偷窃被当场识破", input.day, input.witnesses)] };
      }
      const money = Math.max(0, Math.trunc(t.money || 0));
      const loot = money > 0 ? `摸到 ${money} 灵石` : t.hasItems ? "摸到一件东西" : "什么也没摸着";
      return { ...base, ...ZERO, trustDelta: 0, moneyDelta: money, itemMoved: money > 0 ? undefined : t.hasItems ? "赃物一件" : undefined, status: "done", line: `你手快，${loot}。${t.name}似乎没有察觉。`, countsAttempt: true, facts: [fact(ctx, verb, `偷窃得手（${loot}）`, input.day, input.witnesses)] };
    }
    case "threaten": {
      if (!opt.enabled) return { ...base, status: "refused", line: opt.reason || "威胁不到她。", facts: [] };
      if (!threatSucceeds(ctx.actor.power ?? 0, t.power ?? 0)) {
    return { ...base, ...ZERO, ...THREAT_OUTCOME.refused, line: `${t.name}冷笑一声：“凭你？”——她不吃这一套。`, countsAttempt: true, intent: `出言威胁${t.name}，却没能压住对方。`, facts: [fact(ctx, verb, "威胁不成反结怨", input.day, input.witnesses)] };
      }
    return { ...base, ...ZERO, ...THREAT_OUTCOME.done, line: `${t.name}退了半步，垂下眼：“……你想怎样。”`, countsAttempt: true, intent: `以武力压住${t.name}，令对方退让。`, facts: [fact(ctx, verb, "以武力压住对方", input.day, input.witnesses)] };
    }
    case "detain":
    case "crossline": {
      if (!opt.enabled) return { ...base, status: "refused", line: opt.reason || "她不肯。", facts: [] };
      const label = verb === "detain" ? "羁留" : "越界";
    return { ...base, ...ZERO, trustDelta: verb === "detain" ? -2 : 0, status: "opened", line: verb === "detain" ? `你拦住了${t.name}的去路。她没有立刻挣开，但眼神里全是戒备。` : `你靠近了${t.name}。她没有躲——这是她自己的选择。`, countsAttempt: true, intent: verb === "detain" ? `拦住${t.name}的去路。` : `靠近${t.name}，而她并没有躲开。`, facts: [fact(ctx, verb, label, input.day)] };
    }
    case "take": {
      if (!opt.enabled) return { ...base, status: "refused", line: opt.reason || "拿不走。", facts: [] };
      const name = input.itemName || t.name;
      return { ...base, ...ZERO, itemMoved: name, status: "done", line: `你收起了${name}。`, countsAttempt: true, facts: [fact(ctx, verb, `拿取「${name}」`, input.day)] };
    }
    case "leave":
    default: {
      return { ...base, ...ZERO, status: "done", privateWith: null, line: "你退开一步。", countsAttempt: false, facts: [] };
    }
  }
}

/** 把一次结算写回渐进状态（交给调用方持久化）。 */
export type VerbState = {
  /** 收下和退回都使这份礼的旧请求失效。 */
  giftRev?: number;
  stage: number;
  attempts: number;
  trust: Record<string, number>;
  facts: WorldFact[];
  privateWith?: string | null;
};

export function normalizeVerbState(raw: unknown): VerbState {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const trust: Record<string, number> = {};
  if (o.trust && typeof o.trust === "object") {
    for (const [k, v] of Object.entries(o.trust as Record<string, unknown>)) {
      if (Number.isFinite(Number(v))) trust[k] = Math.max(-100, Math.min(100, Math.round(Number(v))));
    }
  }
  const attempts = Math.max(0, Math.trunc(Number(o.attempts) || 0));
  return {
    ...(typeof o.giftRev==="number" && Number.isSafeInteger(o.giftRev) && o.giftRev>0 ? {giftRev:o.giftRev} : {}),
    stage: clampStage(Number(o.stage) || stageFromAttempts(attempts)),
    attempts,
    trust,
    facts: Array.isArray(o.facts) ? (o.facts as WorldFact[]).slice(-60) : [],
    privateWith: typeof o.privateWith === "string" ? o.privateWith : null,
  };
}

export function applyVerbOutcome(state: VerbState, targetId: string, out: VerbOutcome): VerbState {
  const trust = { ...state.trust };
  if (targetId) trust[targetId] = Math.max(-100, Math.min(100, (trust[targetId] || 0) + (out.trustDelta || 0) + (out.status === "done" || out.status === "continued" ? 0 : 0)));
  const attempts = state.attempts + (out.countsAttempt ? 1 : 0);
  const next: VerbState = {
    ...state,
    attempts,
    stage: Math.max(state.stage, stageFromAttempts(attempts)),
    trust,
    facts: [...state.facts, ...out.facts].slice(-60),
  };
  if (out.privateWith !== undefined) next.privateWith = out.privateWith;
  return next;
}
