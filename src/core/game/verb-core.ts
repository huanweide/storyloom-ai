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
  { stage: 3, name: "有来往", desc: "邀请、偷、威胁这些动词出现了；越界类先灰着，看得见、够不着。" },
  { stage: 4, name: "熟络", desc: "该出现的都出现；能不能成，仍由她此刻的事实与意愿决定。" },
] as const;

/** 每成功/尝试过多少次交互升一档（三次 → 下一档） */
export const VERB_ATTEMPTS_PER_STAGE = 3;
export const INVITE_TRUST = 12;
export const TOUCH_TRUST = 20;
export const DEEP_TRUST = 30;

export const VERB_DEFS: VerbDef[] = [
  { id: "look", label: "观察", group: "交流", minStage: 1, kinds: ["npc", "item", "place"], hint: "先看清眼下有什么、她的神色、这件东西的细节。" },
  { id: "talk", label: "交谈", group: "交流", minStage: 1, kinds: ["npc"], hint: "说句话；对方怎么接，由她的性子与此刻处境决定。" },
  { id: "ask", label: "打听", group: "交流", minStage: 2, kinds: ["npc"], hint: "问她缺什么、烦什么、最近街面上有什么事。" },
  { id: "gift", label: "赠予", group: "行动", minStage: 2, kinds: ["npc"], hint: "从行囊里拿一件东西送；要选哪一件（修饰层）。" },
  { id: "touch", label: "触碰", group: "行动", minStage: 2, kinds: ["npc"], hint: "碰一下；人前多半会被躲开，独处与熟络才可能被容许。" },
  { id: "invite", label: "邀请", group: "行动", minStage: 3, kinds: ["npc"], hint: "请她换个清静地方说话；成不成看交情。" },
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

  switch (verb) {
    case "look": {
      const tell = t.tell || (t.kind === "npc" ? "她神色如常，看不出什么破绽。" : "看不出什么特别。");
      return { ...base, ...ZERO, status: "done", line: `你留意了一眼：${tell}`, countsAttempt: true, facts: [fact(ctx, verb, "观察", input.day)] };
    }
    case "talk": {
      const d = trustOf(t);
      const line = d >= DEEP_TRUST ? `你开口，${t.name}神色松和，接得自然。` : d > 0 ? `你开口，${t.name}抬头看了你一眼，应了一声。` : `${t.name}打量你片刻，淡淡应了一句。`;
      return { ...base, ...ZERO, trustDelta: 1, status: "continued", line, countsAttempt: true, intent: `对${t.name}说一句话（由你按她的性子与眼下处境来写）。`, facts: [fact(ctx, verb, "交谈", input.day)] };
    }
    case "ask": {
      const tell = t.tell || "她没多说什么，只道一切如常。";
      return { ...base, ...ZERO, trustDelta: trustOf(t) >= 0 ? 1 : 0, status: "continued", line: `你打听了几句——${tell}`, countsAttempt: true, intent: `向${t.name}打听她缺什么、烦什么、最近街面上有什么事。`, facts: [fact(ctx, verb, "打听", input.day)] };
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
      return { ...base, ...ZERO, trustDelta: 3, status: "done", line: `你碰了碰${t.name}。她没有躲开。`, countsAttempt: true, intent: `在独处时触碰${t.name}（她已经默许，按她的性子演）。`, facts: [fact(ctx, verb, "触碰被容许", input.day)] };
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
        return { ...base, ...ZERO, trustDelta: -8, fearDelta: -2, status: "refused", line: `${t.name}冷笑一声：“凭你？”——她不吃这一套。`, countsAttempt: true, intent: `威胁${t.name}反被她轻视，她记住了你的冒犯。`, facts: [fact(ctx, verb, "威胁不成反结怨", input.day, input.witnesses)] };
      }
      return { ...base, ...ZERO, trustDelta: -4, fearDelta: 10, status: "done", line: `${t.name}退了半步，垂下眼：“……你想怎样。”`, countsAttempt: true, intent: `你以武力压住了${t.name}，她 fearful，但仍保有自己的心思；按她的性子演这一拍。`, facts: [fact(ctx, verb, "以武力压住对方", input.day, input.witnesses)] };
    }
    case "detain":
    case "crossline": {
      if (!opt.enabled) return { ...base, status: "refused", line: opt.reason || "她不肯。", facts: [] };
      const label = verb === "detain" ? "羁留" : "越界";
      return { ...base, ...ZERO, trustDelta: verb === "detain" ? -2 : 0, status: "opened", line: verb === "detain" ? `你拦住了${t.name}的去路。她没有立刻挣开，但眼神里全是戒备。` : `你靠近了${t.name}。她没有躲——这是她自己的选择。`, countsAttempt: true, intent: `${label}：${t.name}此刻独处且愿意，按她的意愿与性子演，不许写成勉强或强迫。`, facts: [fact(ctx, verb, label, input.day)] };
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
