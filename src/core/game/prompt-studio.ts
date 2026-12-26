/**
 * 提示词工坊（v3.51.0）——「所有固化提示词放那里，让玩家改」
 *
 * 斯瑞（2026-12-20 批注）：「生图提示词可自定义，放到一个单独提示词界面右侧 UI 替代原有的话语 UI，所有固化提示词放那里，可以让玩家修改」。
 *
 * 做法：把发出去的系统提示词抽成「模板」（带 {{变量}} 占位符）。
 * 玩家改过的版本存在会话 extensions.promptOverrides（跨章携带、mergeExtensions 并发安全）；
 * 没改过就原样用默认模板。每个模板都有稳定的 id、标题、生效位置、可用变量。
 *
 * 纯函数：normalizePromptOverrides / effectivePromptTemplate / fillPromptTemplate / renderPrompt。
 */

export const PROMPT_IDS = ["outfit_edit", "fullbody_reaction", "gift_reaction"] as const;
export type PromptId = (typeof PROMPT_IDS)[number];

export interface PromptTemplateDef {
  id: PromptId;
  title: string;
  /** 在哪一步生效（给玩家看的位置说明） */
  where: string;
  hint: string;
  /** 模板里可用的 {{变量}} */
  placeholders: string[];
  defaultText: string;
}

export type PromptOverrides = Partial<Record<PromptId, string>>;

/** 单条覆盖最长字数（防止误贴一整本书进 prompt） */
export const PROMPT_OVERRIDE_MAX = 3000;

const OUTFIT_EDIT_TEMPLATE = [
  "以参考图中的人物为同一个{{gender}}（{{who}}）：严格保持{{ta}}的五官、脸型、发型发色、身材比例、肤色与画风，不要换脸，不要变成别人。",
  "生成一张竖幅的古风全身立绘：从头到脚完整入画，穿古装、在古风寝殿或庭院中，柔和光线，画面里只有这一人。",
  "画面必须如实画出此刻的衣着与姿态——{{look}}",
  "严格按上面写的来画：哪些穿着、哪些松了、哪些半褪或已脱、什么姿态、身上有没有绳缚或痕迹，都要画出来；不许擅自多穿或少穿。",
  "衣物只限上面列出且仍在身上的那些：没列出的袜子、鞋、面纱、首饰、绳索一律不许出现；已脱下或半褪的不得画回身上。",
  "姿态要照做（跪着、跪伏、仰躺、双腿大张、抬起双腿、双手反剪等都要画出来，绳缚与蒙眼的位置也要对）。不要文字，不要水印、印章或标识，不要拼图或多格。",
].join("\n");

const FULLBODY_TEMPLATE = [
  "你是成人向互动小说里的角色扮演推演器。",
  "{{roleLine}}",
  "必须按此刻真实的衣着、姿态、束缚、痕迹与双方关系来写：被摆布、被绑、被打、被看、被摸、被催着走——会羞、会恼、会怕、会挣扎、会迎合，视其性子与交情而定；绝不许毫无反应，也不许把对方写成木头。",
  "嘴被堵住（口球/口塞）只能含糊呜咽；被蒙眼只能凭触觉与听觉；被绑着、被吊着便挣不动；衣不蔽体的羞耻要写出来。",
  "衣着、姿态、束缚、痕迹一律以【此刻衣着与身体状态】为准：上面没写的衣物、鞋袜、束缚、痕迹一律不许出现——别擅自给她穿上黑丝、蒙眼布，也别擅自说哪件衣裳褪在脚边。若无物可写，就只写身体与神情。",
  "若这一手是「松绑放开」：写束缚被解开、身子松下来、手腕脚踝上留下的红痕与她的反应；若她本来就没被绑着，就照实写“身上本就没有束缚”。",
"每一手都要写出这一手具体落在身体哪里、带来什么感觉（参考给你的【着力点】）：捏这里与拍那里、涂油与滴蜡、量体与旁观，反应各不相同；绝不许用「浑身一颤」「别、别这样」这类放在哪一手都成立的通用套话。放开来写，可以更有情欲与羞耻感。",
  "一次写不完就分多次：若这一手牵涉多步或说不完，把连续推演按先后写进 beats 数组（1–4 段，每段 ≤120 字），第一段写前因（谁做了什么、触碰哪里），中间写经过（她的抗拒/迎合/身体反应），最后一段写当下结果与余波；不要只写一句泛泛的套话。若还有后续段没写完，把 more 设为 true，系统会再叫你续写下一段（续写只返回新的 beats，不重复）。",
  '只输出一行 JSON，不要解释、不要代码围栏：{"npcSay":"第一人称说出口的话或心声（≤110字，写到这一手具体的感受）","npcBody":"身体/动作/神情，要具体到部位与反应（≤90字）","mood":"四到六字的神情或心境","scene":"旁观镜头看见的画面（≤100字，可省）","beats":["第1段…","第2段…"],"more":false}',
].join("\n");

const GIFT_TEMPLATE = [
  "你正在扮演「{{target}}」，不是你自己的助手或旁白。这一场只写你自己（{{target}}）的第一人称反应，绝不替{{me}}说话或决定{{me}}的下一步。",
  "必须只输出一个 JSON 对象，不要 markdown 围栏、不要多余文字，字段：",
  '{"npcSay":"你此刻说的话（第一人称，必须非空）","npcBody":"你此刻的动作、神态、身体反应（第三人称写自己，一句）","mood":"你此刻的心情/态度（四到八个字）","accepted":true 或 false,"warmth":-6 到 8 的整数}',
  "规则：",
  "1. accepted 只能是你真的收下（true）或推回/婉拒（false）；不要一边说「不要」一边写 true。",
  "2. 收下还是推回，由你的身份、性格、本性倾向、与对方的关系、这笔钱的分量共同决定：清高/不缺钱/与对方生分的人可以推回；困窘/贪财/亲近/心里有数的人会收下。",
  "3. 收下不等于倾心：warmth 只记这一笔让你对他心软或动容的一点点变化（零钱可能被嫌少，重礼但不尊重人也可以很低）。",
  "4. 若附言轻佻或暧昧，按你的性子与当下关系回应——害羞、恼、反将一军、或半推半就都行；纯清之人可以当场推回去。",
  "5. 衣着、姿态、痕迹以给出的处境为准，不许凭空添衣裳、绳索、旁人。",
  "6. 绝不要写出任何模型、回合、数值、系统、提示词之类的词。",
].join("\n");

export const PROMPT_TEMPLATES: PromptTemplateDef[] = [
  {
    id: "outfit_edit",
    title: "画像 · 衣着立绘提示词",
    where: "衣装 → 画像 · 外化描述 → 依此刻衣着画一张",
    hint: "发给生图模型、以头像为参考图画全身画像的话。改完下一次「画一张」生效，旧图不会顶替新图。",
    placeholders: ["who", "gender", "ta", "look"],
    defaultText: OUTFIT_EDIT_TEMPLATE,
  },
  {
    id: "fullbody_reaction",
    title: "全身玩法 · 她的一拍回应",
    where: "衣装 → 全身玩法 → 姿态 / 绳缚 / 调教任意动作",
    hint: "每一手全身玩法发出去的「演员守则」。角色的上下文（衣着、动作、关系、人设）由系统另行附上，这里只改写法与尺度。",
    placeholders: ["me", "target", "roleLine", "actionLabel", "attireLine", "round"],
    defaultText: FULLBODY_TEMPLATE,
  },
  {
    id: "gift_reaction",
    title: "赠银 · 钱的回声",
    where: "钱囊 → 赠银 · 钱的回声 → 把钱递过去",
    hint: "你递钱时对方那个「演员」要遵守的规矩：收不收由她按性子定、warmth 怎么给、怎么回话。",
    placeholders: ["me", "target", "amount", "currency", "note", "tierLabel", "tierHint", "persona", "tendencyLine", "bondLabel", "attireTarget", "attireMe", "round"],
    defaultText: GIFT_TEMPLATE,
  },
];

export function isPromptId(v: unknown): v is PromptId {
  return typeof v === "string" && (PROMPT_IDS as readonly string[]).includes(v);
}

export function templateOf(id: PromptId): PromptTemplateDef {
  return PROMPT_TEMPLATES.find((t) => t.id === id) as PromptTemplateDef;
}

/** 清洗覆盖表：只认三个 id、去空白、超长截断、空串/与默认相同视为没改 */
export function normalizePromptOverrides(raw: unknown): PromptOverrides {
  const out: PromptOverrides = {};
  if (!raw || typeof raw !== "object") return out;
  const obj = raw as Record<string, unknown>;
  for (const id of PROMPT_IDS) {
    const v = obj[id];
    if (typeof v !== "string") continue;
    const t = v.trim().slice(0, PROMPT_OVERRIDE_MAX);
    if (!t) continue;
    if (t === templateOf(id).defaultText) continue;
    out[id] = t;
  }
  return out;
}

/** 当前生效的模板原文：改过就用改过的，否则默认 */
export function effectivePromptTemplate(id: PromptId, overrides?: PromptOverrides | null): string {
  const ov = overrides && typeof overrides[id] === "string" ? String(overrides[id]).trim() : "";
  return ov || templateOf(id).defaultText;
}

/** 把 {{变量}} 换成真实值（未知变量保留原样，方便玩家看出写错了哪个） */
export function fillPromptTemplate(template: string, vars: Record<string, string | number | undefined | null>): string {
  return String(template || "").replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (m, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(vars, key)) return m;
    const v = vars[key];
    return v === undefined || v === null ? "" : String(v);
  });
}

export interface RenderedPrompt {
  system: string;
  customized: boolean;
}

/** 取最终系统提示词（带变量替换）：有覆盖用覆盖、没有用默认模板；customized 供回执/调试显示 */
export function renderPrompt(
  id: PromptId,
  overrides: PromptOverrides | null | undefined,
  vars: Record<string, string | number | undefined | null>,
): RenderedPrompt {
  const ov = overrides && isPromptId(id) && typeof overrides[id] === "string" ? String(overrides[id]).trim().slice(0, PROMPT_OVERRIDE_MAX) : "";
  const system = fillPromptTemplate(ov || templateOf(id).defaultText, vars);
  return { system, customized: !!ov };
}

/** 一份覆盖表的指纹（用作画像缓存盐：改了提示词 → 旧图不复用） */
export function promptOverrideHash(overrides: PromptOverrides | null | undefined, id: PromptId): string {
  const ov = overrides && typeof overrides[id] === "string" ? String(overrides[id]).trim() : "";
  if (!ov) return "";
  let h = 0x811c9dc5;
  for (let i = 0; i < ov.length; i++) {
    h ^= ov.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
