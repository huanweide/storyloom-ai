import { ENTRY_LAYERS, type EntryLayer, type CustomStyleEntry } from "../style-spec";
import { findProsePreset, PROSE_PRESETS, type ProsePresetId, type ProseScope } from "./prose-presets";

export const PROSE_TITLE = "去AI味文风模板";
export const PROSE_VERSION = "v4.0.0";
export const PROSE_NOTES_LIMIT = 1200;
export const PROSE_STYLE_LIMIT = 12;
export const PROSE_PROMPT_LIMIT = 12000;
export const PROSE_NAME_LIMIT = 40;
export const PROSE_LAYERS: Record<EntryLayer, string> = {
  depth2: "系统开头", system: "系统末尾", depth1: "本轮开头", depth0: "本轮末尾",
};
export type GameProseStyle = {
  /** 旧档整个面板停用的标记，新开关只控制 antiAi。 */
  disabled?: true;
  antiAi?: false;
  antiLayer?: EntryLayer;
  preset?: ProsePresetId;
  presetLayers?: Partial<Record<ProsePresetId, EntryLayer>>;
  customStyles?: CustomStyleEntry[];
  customId?: string;
  notes?: string;
  notesLayer?: EntryLayer;
};

/**
 * 改编自 huanweide/anti-ai-pyramid v4.0.0，prompts/limit-non-definitional.md
 * GitHub blob be30b9c9e3314c98e3ab5b5bf6bf622311c362fb。只取写作段，不向模型发送检测报告或命令。
 */
export const PROSE_TEXT = `开篇一到三段里，直接写眼前出了什么岔子，或有人把话说到了痛处。独处也能从手里的活、冒出来的念头起笔。别先交代几段来龙去脉。

人一急，话能顺着逗号说出老远。忽然被打断，一句短的也能独占一段。逗号用得顺就留，别数虚词，别掐字数断句。惊叹、迟疑、拖腔，照人物的口气用！、……、～。偏心的吐槽、说到一半换了主意，都可以留。

碰上意外转折，在场的人急于弄清同一件事，可以连写 4–7 句极短对白，不必每句都配动作。没人在场就不添人。别凑你一句我一句的俏皮话，也别把一个念头拆成连环问答。

奇事写到眼前看见的异状、旁人各自的反应就够了。刚出现的东西，别立刻倒回去补一段来历。人物真正在乎的那件事可以说透，旁白少替人归纳。用熟悉的实物写触感和气味，别拿指节发白、喉结滚动之类的动作替人人表态。

第三人称换人或可能读岔时，点本名、已有的小名或称谓。连着做事能省主语就省，确实需要才偶用他或她。别拿代词与姓名轮流填句首。心声直接从念头起笔。

少用机械排比和正反两句凑的包袱，尤其避开“坏消息、好消息”那类套话。收笔可以停在一件极日常的小事、半句真话上。别用环境空镜接全知旁白替一场戏升华。`;

export const PRIVATE_PROSE = `贴着当事人写第三人称心声，人前人后的两面都得像本人。嘴硬也能真心操心。怨气、脸红都得有来由。
一个人最难堪的地方常在骂完自己的下一刻。按这人的脾性往下想，真许了那个念头，还会得寸进尺地讨点什么。用本人最放肆的口气把那点具体的私求写进正文，别用发热、心跳或含混的代称蒙混过去。想象归想象。`;

function layerOr(value: unknown, fallback: EntryLayer): EntryLayer {
  return ENTRY_LAYERS.includes(value as EntryLayer) ? value as EntryLayer : fallback;
}

function customError(entry: CustomStyleEntry, existing: CustomStyleEntry[]) {
  if (!entry || typeof entry.id !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(entry.id) ||
      existing.some(item => item.id === entry.id)) return "文风编号无效";
  const name = typeof entry.title === "string" ? entry.title.trim() : "";
  if (!name || name.length > PROSE_NAME_LIMIT || /[\r\n【】]/.test(name)) return "请填写有效的文风名";
  if (["默认", PROSE_TITLE, "去AI味", ...PROSE_PRESETS.map(item => item.name), ...existing.map(item => item.title)]
      .some(title => title.toLowerCase() === name.toLowerCase())) return "文风名已用过";
  if (typeof entry.raw !== "string" || !entry.raw.trim()) return "请粘贴文风提示词";
  if (entry.raw.length > PROSE_PROMPT_LIMIT) return "文风提示词过长";
  return "";
}

/** 保存时整份核对，不能把尚未填完的自定义项静默丢弃。老档读取走下面的容错路径。 */
export function proseStyleError(raw: unknown): string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "文风设置无效";
  const {customStyles = [], customId} = raw as GameProseStyle;
  if (!Array.isArray(customStyles) || customStyles.length > PROSE_STYLE_LIMIT) return "文风列表无效";
  const existing: CustomStyleEntry[] = [];
  for (const entry of customStyles) {
    const error = customError(entry, existing);
    if (error) return error;
    existing.push({...entry, title: entry.title.trim()});
  }
  if (customId !== undefined && !existing.some(entry => entry.id === customId)) return "请重新选择文风";
  return "";
}

export function normalizeProseStyle(raw: unknown): GameProseStyle | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const row = raw as GameProseStyle;
  const out: GameProseStyle = {};
  if (row.disabled === true) out.disabled = true;
  if (row.antiAi === false) out.antiAi = false;
  const antiLayer = layerOr(row.antiLayer, "system");
  if (antiLayer !== "system") out.antiLayer = antiLayer;
  const notesLayer = layerOr(row.notesLayer, "depth0");
  if (notesLayer !== "depth0") out.notesLayer = notesLayer;
  const notes = typeof row.notes === "string" ? row.notes.trim().slice(0, PROSE_NOTES_LIMIT) : "";
  if (notes) out.notes = notes;
  for (const {id} of PROSE_PRESETS) {
    const layer = layerOr(row.presetLayers?.[id], "system");
    if (layer !== "system") (out.presetLayers ??= {})[id] = layer;
  }
  const custom: CustomStyleEntry[] = [];
  if (Array.isArray(row.customStyles)) {
    for (const item of row.customStyles.slice(0, PROSE_STYLE_LIMIT)) {
      if (customError(item, custom)) continue;
      custom.push({id:item.id, title:item.title.trim(), raw:item.raw.trim(), layer:layerOr(item.layer, "depth1")});
    }
  }
  if (custom.length) out.customStyles = custom;
  const preset = findProsePreset(row.preset)?.id;
  if (custom.some(item => item.id === row.customId)) out.customId = row.customId;
  else if (preset) out.preset = preset;
  return Object.keys(out).length ? out : undefined;
}

export function selectedGameStyle(style?: GameProseStyle) {
  if (!style || style.disabled) return;
  const custom = style.customStyles?.find(entry => entry.id === style.customId);
  return custom ? {name:custom.title, id:custom.id} : findProsePreset(style.preset);
}

/** 旧幕是续写最靠近的样稿。只看短尾的叙述，不改正文或对白，也不额外调模型。 */
export function continuationProseCue(body: string): string {
  const prose = body.slice(-2600).replace(/“[^”]*”|「[^」]*」|"[^"]*"/g, "").slice(-800);
  const cues: string[] = [];
  if ((prose.match(/(?:^|[。！？；\n])\s*[他她](?!们)/g) ?? []).length >= 3) {
    cues.push("上段代词起句偏多。接下来同一个人从动作起笔，换人再点名。譬如“推门进去，摸黑把灯芯捻亮了”。");
  }
  if (/[？?][^。！？?\n]{0,60}[？?]/.test(prose)) {
    cues.push("上段已连问，直接接答案或写人物定下的主意。");
  }
  return cues.join("");
}

export function bookProse(settings: unknown, scope: ProseScope) {
  const world = settings && typeof settings === "object" ? settings as Record<string, unknown> : {};
  return gameProse(world.proseStyle, scope);
}

/** 系统和本轮各有首尾两处。同层先放通用写法，再放所选文风和本书补充。 */
export function gameProse(raw: unknown, scope: ProseScope) {
  const style = normalizeProseStyle(raw);
  const anti = !style?.disabled && style?.antiAi !== false;
  const selected = selectedGameStyle(style);
  const preset = !style?.disabled && findProsePreset(style?.preset);
  const custom = !style?.disabled && style?.customStyles?.find(item => item.id === style.customId);
  const notes = !style?.disabled && style?.notes;
  const target = scope === "offscreen" ? "body" : scope === "battle" ? "narration" : "小说正文";
  const buckets: Record<EntryLayer,string[]> = {depth2:[],system:[],depth1:[],depth0:[]};
  if (anti) buckets[style?.antiLayer ?? "system"].push("【" + PROSE_TITLE + " · " + PROSE_VERSION + "】\n" + PROSE_TEXT);
  if (preset) {
    buckets[style?.presetLayers?.[preset.id] ?? "system"].push("【" + preset.name + "】\n" + preset.prompt + "\n" + preset.cue[scope]);
  } else if (custom) {
    buckets[custom.layer].push("【" + custom.title + "】\n" + custom.raw);
  }
  if (notes) buckets[style?.notesLayer ?? "depth0"].push("【本书文风补充，仅供措辞】" + JSON.stringify(notes));
  if (anti || selected || notes || (scope === "offscreen" && !style?.disabled)) {
    if (scope === "offscreen") buckets.system.push(PRIVATE_PROSE);
    const lens = scope === "offscreen"
      ? "正文和心声都用第三人称，用本人的话写透私心，幻想和事实分清。"
      : scope === "battle" ? "只修饰交锋描写，严格按实际战果。" : "服从本书已定视角，扮演模式的主角称呼照旧。";
    buckets.depth0.push("【落笔】文风只影响" + target + "，不改事实、人物所知、行动判定或输出格式。" + lens);
  }
  return {
    systemHead:buckets.depth2.join("\n\n"), system:buckets.system.join("\n\n"),
    userHead:buckets.depth1.join("\n\n"), tail:buckets.depth0.join("\n\n"),
    preset:style?.disabled ? undefined : style?.preset, active:!!selected, anti, legacyTone:!style?.disabled && !selected,
  };
}

/** 层级以实际创作上下文为界。身体限制、个人规矩和 JSON 收口仍由调用方保留。 */
export function composeGameProse(system: string, user: string, prose?: ReturnType<typeof gameProse>) {
  if (!prose) return {system, user};
  return {
    system: [prose.systemHead, system, prose.system].filter(Boolean).join("\n\n"),
    user: [prose.userHead, user, prose.tail].filter(Boolean).join("\n\n"),
  };
}
