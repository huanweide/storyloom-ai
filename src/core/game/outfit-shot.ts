/**
 * 画像 · 外化描述（v3.48.0）—— 纯函数、无 IO（调用图像模型在路由里）。
 *
 * 斯瑞：「比如绘图，主角的头像是参考图，增加衣服的绘图 + 外化描述」
 *
 * 两件事：
 *   ① 外化描述：把她此刻「从外面看过去是什么模样」写成旁观者能看见的一段话
 *      —— 衣着（哪件穿着、哪件松了、哪件半褪、哪件脱了）、露了什么、什么姿态、
 *      被什么束缚着、身上留着什么痕迹。不写内心，只写看得见的外在。
 *   ② 画像提示词：以人物现存头像为参考图（图生图 / 图像编辑），只改衣着与姿态，
 *      保持同一张脸、同一身段、同一画风，画一张从头到脚的全身立绘。
 *
 * 模型：Qwen/Qwen-Image-Edit-2509（实测 SiliconFlow 同一把文本 Key 可用，约 37 秒出图）。
 */

import {
  ATTIRE_POSES,
  ATTIRE_POSE_LABEL,
  ATTIRE_RESTRAINT_LABEL,
  ATTIRE_SLOT_IDS,
  ATTIRE_STATE_LABEL,
  INSERT_WHERE_LABEL,
  attireExposureOf,
  normalizeAttire,
  slotLabel,
  type AttireState,
} from "./attire";
import { fillPromptTemplate, templateOf } from "./prompt-studio";

export const OUTFIT_EDIT_MODEL = "Qwen/Qwen-Image-Edit-2509";
export const OUTFIT_SHOT_SIZE = "768x1024";

/**
 * 外化描述露骨度（v3.49.0，斯瑞批注「情色化的逐件外化文字 + 可调露骨度」）：
 *   soft     含蓄 · 只写衣着与露了什么（默认，兼容旧行为）
 *   sensual  撩人 · 添贴身、勾勒身段的观感
 *   explicit 直白 · 直写衣料下的身体轮廓与招人看的部位（仍是文字描述，不另生图）
 */
export type ExplicitLevel = "soft" | "sensual" | "explicit";
export const EXPLICIT_LEVELS: ExplicitLevel[] = ["soft", "sensual", "explicit"];
export const EXPLICIT_LEVEL_LABEL: Record<ExplicitLevel, string> = {
  soft: "含蓄",
  sensual: "撩人",
  explicit: "直白",
};
export function normalizeExplicitLevel(raw: unknown): ExplicitLevel {
  const v = String(raw || "").trim();
  return v === "sensual" || v === "explicit" ? v : "soft";
}

function isFemale(gender?: string): boolean {
  return /女|female|^f$/i.test(String(gender || "").trim());
}

/** 衣料的手感/观感（外化描述用）：甲冷硬、纱透、紧身贴肉、绸滑、裘厚 */
function clothFeel(name: string): string {
  if (/甲|护心镜/.test(name)) return "甲片冷硬压着衣料";
  if (/薄纱|轻容|香罗|蝉翼|纱/.test(name)) return "薄得近乎透肉，轮廓若隐若现";
  if (/紧身|束|绷|绑/.test(name)) return "紧紧勒着身子";
  if (/裘|氅/.test(name)) return "厚重暖软";
  if (/丝|绫|绸|锦|罗/.test(name)) return "滑软贴身";
  return "素净";
}

function looseHint(slot: string): string {
  switch (slot) {
    case "armor": return "甲片松了，系带垂着";
    case "outer": return "襟口斜斜敞着，滑到肩下";
    case "top": return "衣襟松松敞着，一抬手便要滑落";
    case "bottom": return "裙腰松了，挂在胯上";
    case "hosiery": return "袜口滑到膝弯";
    case "shoes": return "鞋跟踩着，踢一脚就掉";
    case "accessory": return "松松坠着，碰得叮当响";
    case "intimate":
    case "underwear": return "带子松着，勾在肌肤上";
    default: return "松松垮垮";
  }
}

function halfHint(slot: string): string {
  switch (slot) {
    case "armor": return "甲片褪到一半，衣料下透了";
    case "outer": return "外袍半褪到臂弯，里头的衣裳露了出来";
    case "top": return "半边衣裳滑落，一大片肌肤露在外头";
    case "bottom": return "裙腰褪下，腿根露着";
    case "hosiery": return "袜筒卷到小腿，一截腿露在风里";
    case "shoes": return "半挂在脚尖";
    case "intimate":
    case "underwear": return "褪到腿根，只堪堪遮着";
    default: return "半褪挂着";
  }
}

/**
 * 外化描述（旁观者视角）。`forImage` 时略去体内物这类画面模型多半画不出/会拒的细节。
 */
export function composeOutwardLook(input: { name: string; gender?: string; attire: AttireState; forImage?: boolean; level?: ExplicitLevel }): string {
  const a = normalizeAttire(input.attire);
  const female = isFemale(input.gender);
  const name = String(input.name || "").trim() || (female ? "她" : "他");
  const exp = attireExposureOf(a);
  const img = !!input.forImage;
  const level = normalizeExplicitLevel(input.level);
  const out: string[] = [];

  // ① 姿态
  const pose = a.pose && a.pose !== "stand" ? ATTIRE_POSE_LABEL[a.pose] : "";
  out.push(pose ? `${name}此刻${pose}。` : `${name}此刻好好站着。`);

  // ② 身上穿着的（外→内）
  const wornParts: string[] = [];
  for (const slot of ATTIRE_SLOT_IDS) {
    const w = a.worn[slot];
    if (!w || w.state === "off") continue;
    const feel = clothFeel(w.name);
    if (w.state === "worn") wornParts.push(`${slotLabel(slot)}「${w.name}」（${feel}）`);
    else if (w.state === "loose") wornParts.push(`${slotLabel(slot)}「${w.name}」${ATTIRE_STATE_LABEL[w.state]}（${looseHint(slot)}）`);
    else wornParts.push(`${slotLabel(slot)}「${w.name}」${ATTIRE_STATE_LABEL[w.state]}（${halfHint(slot)}）`);
  }
  const offNames: string[] = [];
  for (const slot of ATTIRE_SLOT_IDS) {
    const w = a.worn[slot];
    if (w && w.state !== "off") continue;
    const off = a.off[slot];
    if (off) offNames.push(off);
  }
  if (wornParts.length) out.push(`身上穿着：${wornParts.join("、")}。`);
  else out.push("身上没有一件穿着的东西。");
  if (offNames.length) out.push(`脱下的（${offNames.join("、")}）不在身上。`);

  // ②·露骨度加笔（soft 不写；forImage 生图那份不添油加醋，免得模型画歪）
  if (!img && level !== "soft") {
    const shown = ATTIRE_SLOT_IDS
      .map((slot) => a.worn[slot])
      .filter((w): w is NonNullable<typeof w> => !!w && w.state !== "off");
    if (shown.length) {
      if (level === "sensual") {
        out.push(
          shown.some((w) => w.state === "worn")
            ? "贴身的衣料把身段勾勒出来，走一步衣摆轻晃，叫人忍不住多看两眼。"
            : "松松挂着、半褪着的衣料随着呼吸轻颤，叫人忍不住多看两眼。",
        );
      } else {
        const bits: string[] = [];
        if (shown.some((w) => /抹胸|肚兜|小袄|上衫|里衣|罩衫|薄纱/.test(w.name)) || exp.topFree || a.worn.top || a.worn.intimate) {
          bits.push("胸口随呼吸起伏，被衣料裹出的弧度看得分明");
        }
        if (shown.some((w) => /裙|裤|系带/.test(w.name)) || a.worn.bottom) {
          bits.push("腰肢勒得纤细，裙下的腿根与臀线若隐若现");
        }
        if (bits.length) out.push(`衣料下的身子自有轮廓：${bits.join("；")}。`);
      }
    }
  }

  // ③ 露了什么
  if (exp.naked) out.push(img ? "全身衣物尽除，身上没有一件衣裳。" : "浑身一丝不挂，肌肤寸寸露在外头，连遮掩的布角也不剩。");
  else {
    if (exp.topFree) out.push(img ? "上身没有衣物遮挡。" : "上身已无寸缕遮挡，胸前春光尽露。");
    if (exp.bottomFree) out.push(img ? "下身没有衣物遮挡。" : "下身已没了遮挡，空落落地敞着。");
    if (!exp.topFree && !exp.bottomFree && exp.looseCount > 0) out.push(img ? "衣衫有些松垮。" : "衣衫有些松垮，稍一动作便要滑落走光。");
    if (!exp.topFree && !exp.bottomFree && exp.looseCount === 0) out.push("衣料齐整。");
  }

  // ④ 束缚
  if (a.restraints?.length) out.push(`身上还带着：${a.restraints.map((r) => ATTIRE_RESTRAINT_LABEL[r]).join("、")}。`);
  // ⑤ 痕迹
  if (a.marks?.length) out.push(`身上留着痕迹：${a.marks.map((m) => m.label).join("、")}。`);
  // ⑥ 体内物（只给文字描述；画面模型通常画不出，也不该把这种字眼喂给生图）
  if (!input.forImage && a.insertables?.length) {
    out.push(`（体内还藏着：${a.insertables.map((i) => `${INSERT_WHERE_LABEL[i.where]}里的「${i.name}」`).join("、")}——外人看不出来，只有${female ? "她" : "他"}自己知道。）`);
  }
  // ⑦ 旁人的目光（只给玩家看的外化描述；生图那份不写）
  if (!img) {
    if (exp.naked) out.push("四下若有目光落在身上，哪一处也遮不住，只能任人看个通透。");
    else if (exp.topFree || exp.bottomFree) out.push("遮不住的地方明晃晃露着，旁人一眼便看了去，越看越教人脸上发烫。");
    else if (exp.looseCount > 0) out.push("衣料松松挂着，只消有人多看两眼、或风一吹，便要当众走光。");
    else if (wornParts.length) out.push("衣料虽还齐整——可若有人在你身上多停一停，总会看出哪一处勒得紧、哪一处薄得透。");
  }
  return out.join("");
}

/**
 * 画像提示词：把人物头像当参考图，只换衣着与姿态，保持同一张脸。
 */
export function composeOutfitEditPrompt(input: { name: string; gender?: string; look: string; overrideTemplate?: string; poseRef?: boolean }): string {
  const female = isFemale(input.gender);
  const ta = female ? "她" : "他";
  const who = input.name || (female ? "她" : "他");
  // v3.51.0：默认模板挪到「提示词工坊」（prompt-studio.ts）；玩家改过就用改过的（overrideTemplate）
  const base = fillPromptTemplate(input.overrideTemplate?.trim() || templateOf("outfit_edit").defaultText, {
    name: input.name, gender: female ? "女子" : "男子", who, ta, look: input.look,
  });
  if (!input.poseRef) return base;
  // v3.52.0：姿态参考（开源假人 Xbot 摆骨渲染）与头像被拼成一张左右对照图，随 refererence 一起给模型
  return (
    base +
    "\n另附的参考图是一张左右对照图：左半是" + who + "的人物参考（五官、发型、衣着、画风只认左半）；右半是仅用来示意此刻体位与四肢朝向的假人模型（姿势只认右半）。请按右半的姿势画完整的新竖幅立绘，不要把假人、分格线或拼图边框画进成品。"
  );
}

/** v3.52.0 · 姿态 → 开源假人姿势参考图文件名（data/pose-ref/<pose>.png）；不认识的姿态返回 null */
export function poseRefFileName(pose: string | undefined | null): string | null {
  const p = String(pose || "stand");
  return (ATTIRE_POSES as readonly string[]).includes(p) ? `${p}.png` : null;
}

/**
 * v3.52.0 · 多图接口（百炼 wan2.7-image）用的提示词：图一=头像人物设定，图二=假人姿势参考，两张各自独立、不拼图。
 * 对衣着里过于直白的词做温和替换（服务方的内容检查较严），姿势仍以图二为准。
 */
export function composeOutfitPoseEditPrompt(input: { name: string; gender?: string; look: string; poseLabel: string; poseRef?: boolean }): string {
  const female = isFemale(input.gender);
  const who = input.name || (female ? "她" : "他");
  const look = String(input.look || "")
    .replace(/双腿大张/g, "仰躺着，双膝弯起、两膝分开")
    .replace(/抬起双腿/g, "仰躺着，双腿向上抬起")
    .replace(/素白亵裤|亵裤|素绢抹胸|抹胸|肚兜/g, "内衫");
  const lines = [
    `图一是古风人物「${who}」的人物设定：一位${female ? "年轻女子" : "男子"}。请严格保持图一的五官、脸型、发型、肤色、性别与画风，务必是同一个人本人，不要换脸、不要改性别。`,
    `图二只是一个假人模型，仅借用它的体位与四肢朝向（此刻${input.poseLabel}），绝不要把假人画进成品。`,
    `请生成一张竖幅古风全身立绘：画面里只有${who}一人，从头到脚完整入画，古风寝殿中，柔和光线。`,
    `画面必须如实画出此刻的衣着与姿态——${look}。衣着只限上面列出的；${input.poseRef === false ? "" : "姿态照图二的体位与四肢朝向。"}`,
    `不要假人、分格、拼图、文字、水印、印章或标识。`,
  ];
  if (input.poseRef === false) lines.splice(1, 1);
  return lines.join("\n");
}

/** 画像缓存键：人物 + 此刻衣着/姿态/束缚的指纹 + 盐（头像版本/模型/提示词版本；换头像也要换画） */
export function outfitShotKey(name: string, attire: AttireState, look: string, salt = ""): string {
  const s = `${String(name || "").trim()}|${look}|${outfitSignature(attire)}|${salt}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** 衣着指纹：穿着的件/状态 + 姿态 + 束缚 + 痕迹 */
export function outfitSignature(attire: AttireState): string {
  const a = normalizeAttire(attire);
  const worn = ATTIRE_SLOT_IDS.map((s) => {
    const w = a.worn[s];
    return w && w.state !== "off" ? `${s}:${w.name}:${w.state}` : `${s}:-`;
  }).join(",");
  return `${worn}|${a.pose || "stand"}|${(a.restraints || []).join("+")}|${(a.marks || []).map((m) => m.label).join("+")}`;
}

/** 一句话概览（给面板/按钮 title 用）：姿态 · 束缚 · 痕迹 */
export function outfitStateLine(attire: AttireState): string {
  const a = normalizeAttire(attire);
  const parts: string[] = [];
  parts.push(a.pose && a.pose !== "stand" ? ATTIRE_POSE_LABEL[a.pose] : "站好");
  if (a.restraints?.length) parts.push(a.restraints.map((r) => ATTIRE_RESTRAINT_LABEL[r]).join("、"));
  if (a.marks?.length) parts.push(`痕迹：${a.marks.map((m) => m.label).join("、")}`);
  return parts.join(" · ");
}

/** v3.55.0 · 画像画风：art 古风立绘 / real 写实真人 */
export type OutfitStyle = "art" | "real";
export const OUTFIT_STYLES: OutfitStyle[] = ["art", "real"];
export const OUTFIT_STYLE_LABEL: Record<OutfitStyle, string> = { art: "古风立绘", real: "写实真人" };
export function normalizeOutfitStyle(raw: unknown): OutfitStyle {
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "real" || s === "写实" || s === "真人" || s === "写实真人" || s === "photo" || s === "realistic") return "real";
  return "art";
}
export const OUTFIT_REAL_STYLE_HINT = "【画风 · 写实真人】整张图要像真实摄影棚拍或自然光人像：真实皮肤纹理与毛孔、自然光影、镜头景深、真实布料与金属质感；不要插画感、不要二次元或游戏立绘风。";
