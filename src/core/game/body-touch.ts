/**
 * body-touch.ts —— 身体触摸与部位系统（纯函数，零依赖）
 *
 * 用户 2026-12-19 的原话要点：
 *   「这个小人身上有个东西，你点它一下出现一个窗口……你可以触摸这个小人身上的
 *    任何一个部位」「也可以摧毁，砍掉他的左腿」「得先给他禁锢才行，不然砍不了」
 *    「可以自定义名称……可以自定义语义，新增触摸点是屁股，但弹出选择：屁股、小穴……」
 *    「可以定义各种行为，比如定义一个击打……打他，他会恶狠狠地说」
 *
 * 所以这不是"再画一个面板"，而是把**身体当成可交互的实体**：
 *   · 男女各一套剪影部位（一套模型，换的是默认部位名与默认语义）；
 *   · 每个部位的名字与语义（aliases）都能由玩家改；
 *   · 动作分四类：触摸 / 摧毁（砍断）/ 击打 / 自定义互动；
 *   · 摧毁必须**先禁锢**——没禁锢就砍，拒绝并说明原因；
 *   · 每次互动都给 NPC 一句真实反应（文本），并产出可落账的事件；
 *   · 被砍下的部位变成可拾取的物品（"得到他的一只腿"）。
 *
 * 设计铁律（与 person-view.ts 一致）：
 *   1. 好感只改难度，不删部位、不删互动；
 *   2. 纯函数、零 LLM、可单测、可回放；
 *   3. 不判断"该不该"——只结算"做了什么、发生了什么"。
 */

export type BodyGender = "male" | "female";

/** 剪影部位（固定骨架；名字与语义可改） */
export type BodyPartId =
  | "head" | "neck" | "chest" | "abdomen" | "waist"
  | "buttocks" | "genital"
  | "leftArm" | "rightArm" | "leftHand" | "rightHand"
  | "leftLeg" | "rightLeg" | "leftFoot" | "rightFoot";

export interface BodyPart {
  id: BodyPartId;
  /** 显示名（玩家可改，如「屁股」「腚」） */
  label: string;
  /** 语义标签（玩家可改/可增，如 ["屁股","臀部","后臀"]） */
  aliases: string[];
  /** 是否完整；摧毁后为 false */
  intact: boolean;
  /** 受伤/缺失描述 */
  note?: string;
}

export interface BodyModel {
  gender: BodyGender;
  parts: BodyPart[];
}

/** 互动定义：玩家可增删改 */
export interface BodyInteraction {
  id: string;
  label: string;
  kind: "touch" | "destroy" | "strike" | "custom";
  /** 是否需要先禁锢（destroy 恒为 true） */
  requiresRestrain: boolean;
  /** 自定义动作的文本模板，{part} 会被替换成部位名 */
  template?: string;
}

export interface BodyInteractionContext {
  /** 对方是否已被禁锢/束缚 */
  restrained: boolean;
  npcName: string;
  actorName?: string;
}

export interface BodyInteractionResult {
  ok: boolean;
  /** 不成功时给人看的原因 */
  reason?: string;
  /** 结算后的身体模型（纯函数，不改入参） */
  model: BodyModel;
  /** NPC 的反应文本 */
  reaction: string;
  /** 可落账的事件描述 */
  event: string;
  /** 摧毁后掉落的物品（"他的一只腿"） */
  loot?: { name: string; from: string; part: string };
  /** 对关系的影响（由账本消费） */
  relationDelta?: number;
}

const PART_LABEL: Record<BodyGender, Record<BodyPartId, string>> = {
  male: {
    head: "头", neck: "脖子", chest: "胸膛", abdomen: "腹部", waist: "腰",
    buttocks: "玉臀", genital: "玉茎",
    leftArm: "左臂", rightArm: "右臂", leftHand: "左手", rightHand: "右手",
    leftLeg: "左腿", rightLeg: "右腿", leftFoot: "左脚", rightFoot: "右脚",
  },
  female: {
    head: "头", neck: "脖子", chest: "胸口", abdomen: "腹部", waist: "腰",
    buttocks: "玉臀", genital: "玉门",
    leftArm: "左臂", rightArm: "右臂", leftHand: "左手", rightHand: "右手",
    leftLeg: "左腿", rightLeg: "右腿", leftFoot: "左脚", rightFoot: "右脚",
  },
};

const PART_ORDER: BodyPartId[] = [
  "head", "neck", "chest", "abdomen", "waist", "buttocks", "genital",
  "leftArm", "rightArm", "leftHand", "rightHand",
  "leftLeg", "rightLeg", "leftFoot", "rightFoot",
];

const PART_ALIASES: Partial<Record<BodyPartId, string[]>> = {
  buttocks: ["屁股", "玉臀", "臀部", "后臀", "腚"],
  genital: ["私处", "下体", "玉门", "玉茎", "后庭", "小穴", "阳物"],
};

/** 新建一套身体模型：男女各一套默认；老档缺省时用 female 的"中性"称谓也行——这里强制传 gender */
export function createBodyModel(gender: BodyGender): BodyModel {
  const labels = PART_LABEL[gender];
  const parts: BodyPart[] = PART_ORDER.map((id) => ({
    id,
    label: labels[id],
    aliases: [...(PART_ALIASES[id] || []), labels[id]],
    intact: true,
  }));
  return { gender, parts };
}

/** 部位查找 */
export function findPart(model: BodyModel, partId: string): BodyPart | undefined {
  return model.parts.find((p) => p.id === partId);
}

/** 按语义/显示名找部位（玩家自定义语义后按新词也能定位） */
export function findPartByAlias(model: BodyModel, alias: string): BodyPart | undefined {
  const q = String(alias || "").trim();
  if (!q) return undefined;
  return model.parts.find((p) => p.label === q || p.aliases.includes(q));
}

/** 改部位名与语义（玩家自定义；返回新模型） */
export function renamePart(
  model: BodyModel,
  partId: string,
  patch: { label?: string; aliases?: string[] },
): BodyModel {
  return {
    ...model,
    parts: model.parts.map((p) => {
      if (p.id !== partId) return p;
      const label = patch.label && patch.label.trim() ? patch.label.trim() : p.label;
      const aliases = Array.isArray(patch.aliases)
        ? Array.from(new Set(patch.aliases.map((a) => a.trim()).filter(Boolean)))
        : p.aliases;
      return { ...p, label, aliases: aliases.length ? aliases : [label] };
    }),
  };
}

/** 默认互动集：触摸 / 摧毁 / 击打 —— 玩家可在此之上加自定义动作 */
export const DEFAULT_INTERACTIONS: BodyInteraction[] = [
  { id: "touch", label: "触摸", kind: "touch", requiresRestrain: false },
  { id: "strike", label: "击打", kind: "strike", requiresRestrain: false },
  { id: "destroy", label: "摧毁", kind: "destroy", requiresRestrain: true },
];

/** 新增一条自定义互动（id 重复则覆盖） */
export function upsertInteraction(
  list: BodyInteraction[],
  input: { id?: string; label: string; kind?: BodyInteraction["kind"]; requiresRestrain?: boolean; template?: string },
): BodyInteraction[] {
  const label = input.label.trim();
  if (!label) return list;
  const id = input.id || `custom:${label}`;
  const next: BodyInteraction = {
    id,
    label,
    kind: input.kind || "custom",
    requiresRestrain: input.requiresRestrain ?? false,
    template: input.template || `${label}{part}`,
  };
  return [...list.filter((x) => x.id !== next.id), next];
}

/** 删除一条互动（默认三条不可删） */
export function removeInteraction(list: BodyInteraction[], id: string): BodyInteraction[] {
  if (DEFAULT_INTERACTIONS.some((d) => d.id === id)) return list;
  return list.filter((x) => x.id !== id);
}

const TOUCH_REACTIONS: Record<BodyPartId, string[]> = {
  head: ["别摸我头。", "他的手抬了一下，又放下了。"],
  neck: ["你疯了？", "他下意识地往后缩了缩脖子。"],
  chest: ["拿开你的手。", "他的胸口起伏了一下，没有躲。"],
  abdomen: ["再往下就不是你能碰的地方了。", "腹部绷紧了一下。"],
  waist: ["手放规矩点。", "腰侧往旁边一让。"],
  buttocks: ["你摸哪儿呢！", "他猛地一激灵，回头瞪了你一眼。"],
  genital: ["……你、你做什么！", "他的呼吸一下子乱了。"],
  leftArm: ["轻点，那地方有旧伤。", "左臂微微一僵。"],
  rightArm: ["嗯？", "右臂绷了一下，没躲。"],
  leftHand: ["手怎么这么凉。", "你的手被他不轻不重地握了一下。"],
  rightHand: ["拉着我做什么？", "他低头看了一眼相触的手。"],
  leftLeg: ["腿上有伤，别碰。", "左腿绷了一下，又慢慢放松。"],
  rightLeg: ["痒。", "右腿往旁边挪开半寸。"],
  leftFoot: ["别挠我脚心。", "左脚缩了回去。"],
  rightFoot: ["再碰我踹你了。", "右脚抬了一下，没真踹。"],
};

const STRIKE_REACTIONS: Record<BodyGender, string[]> = {
  male: ["你找死！", "他恶狠狠地盯着你，牙关咬得咯咯响。"],
  female: ["你敢打我？", "她捂着脸，眼里一下子蓄满了泪，又硬生生憋回去。"],
};

function partReactionForTouch(id: BodyPartId, npcName: string): string {
  const pool = TOUCH_REACTIONS[id] || ["他往后退了半步。"];
  const line = pool[Math.floor(Math.random() * pool.length)];
  return `${npcName}：「${line}」`;
}

function clampInt(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.trunc(n)));
}

/**
 * 一次身体互动的结算（纯函数）。
 *
 * 规则：
 *   · touch  —— 永远可做；给一句 NPC 反应，轻微影响关系（+0~-1）
 *   · strike —— 永远可做；恶声相向，关系 -2
 *   · destroy—— **必须先禁锢**；没禁锢直接拒绝（ok=false）。成了：
 *                部位 intact=false，掉落该部位物品，关系 -20，NPC 咆哮
 *   · custom —— 按玩家的模板替换 {part}，给出事件与轻微反应
 */
export function applyBodyInteraction(
  model: BodyModel,
  partId: string,
  interaction: BodyInteraction,
  ctx: BodyInteractionContext,
): BodyInteractionResult {
  const part = findPart(model, partId) || findPartByAlias(model, partId);
  if (!part) {
    return { ok: false, reason: "找不到这个部位", model, reaction: "", event: "" };
  }

  if (!part.intact) {
    return {
      ok: false,
      reason: `${ctx.npcName}的${part.label}已经不在了`,
      model,
      reaction: `${ctx.npcName}：「……已经没了。」`,
      event: "",
    };
  }

  const npc = ctx.npcName || "对方";

  if (interaction.kind === "destroy") {
    if (!ctx.restrained) {
      return {
        ok: false,
        reason: "他还在动，得先禁锢住才下得去手",
        model,
        reaction: `${npc}猛地挣了一下：「你敢！」`,
        event: "",
      };
    }
    const next: BodyModel = {
      ...model,
      parts: model.parts.map((p) => (p.id === part.id ? { ...p, intact: false, note: `被砍去了${p.label}` } : p)),
    };
    const loot = { name: `${npc}的一只${part.label}`, from: npc, part: part.id };
    return {
      ok: true,
      model: next,
      reaction: `${npc}发出一声野兽般的咆哮，身体剧烈地颤抖着：「你……你竟敢——！」`,
      event: `你在禁锢住${npc}之后，砍下了他的${part.label}。`,
      loot,
      relationDelta: -20,
    };
  }

  if (interaction.kind === "strike") {
    const reactions = STRIKE_REACTIONS[model.gender];
    const line = reactions[Math.floor(Math.random() * reactions.length)];
    return {
      ok: true,
      model,
      reaction: `${npc}：「${line}」`,
      event: `你出手击打了${npc}的${part.label}。`,
      relationDelta: -2,
    };
  }

  if (interaction.kind === "touch") {
    return {
      ok: true,
      model,
      reaction: partReactionForTouch(part.id, npc),
      event: `你伸手触碰了${npc}的${part.label}。`,
      relationDelta: 0,
    };
  }

  // custom
  const text = (interaction.template || `${interaction.label}{part}`).replace(/\{part\}/g, part.label);
  return {
    ok: true,
    model,
    reaction: `${npc}：「${text}？……你认真的？」`,
    event: `你对${npc}的${part.label}做了「${interaction.label}」。`,
    relationDelta: 0,
  };
}
