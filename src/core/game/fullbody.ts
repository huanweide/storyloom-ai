/**
 * 全身玩法（v3.48.0）—— 纯函数、无 IO。
 *
 * 斯瑞：「增加大量全身玩法」
 *
 * 三组：
 *   · 摆弄姿态（9）：站好 / 跪下 / 跪伏叩首 / 弯腰翘起 / 坐下 / 仰躺 / 双腿大张 / 抬起双腿 / 双手反剪
 *   · 绳缚拘束（10 + 松绑）：龟甲缚 / 五花大绑 / 缚手腕 / 缚脚踝 / 蒙眼 / 项圈 / 牵绳 / 悬吊 / 分腿器 / 口球
 *       —— 点一下加上，再点一下取下（成对开关）
 *   · 全身调教（22）：打量 / 抚摸 / 舔 / 吻 / 咬 / 打屁股 / 挠痒 / 鞭打 / 滴蜡 / 抹油 / 按摩 /
 *       沐浴 / 剃毛 / 检查身体 / 踩 / 当马骑 / 牵着游街 / 打横抱 / 镜前 / 题字 / 嗅 / 量体
 *
 * 状态都存在人物卡的 attire 上（pose / restraints / marks），与衣装同一份、跨场景持久：
 *   · 主叙事、当面谈、传音、传音房、衣装结算、画像外化描述都会看见这份状态（见 attireContextLine）。
 *   · 每个动作都真调 LLM 让对方（或主角自己的身体）给出第一人称反应；模型失败时有保底，绝不死寂。
 */

import { isMouthGag } from "./body-transition";
import { addAttireMark } from "./mark-heal";
import {
  ATTIRE_MARK_MAX,
  ATTIRE_RESTRAINTS,
  ATTIRE_RESTRAINT_LABEL,
  type AttirePose,
  type AttireRestraint,
  type AttireState,
} from "./attire";
import { fillPromptTemplate, templateOf } from "./prompt-studio";
import type { WillingnessLevel } from "./willingness";

export type FullbodyGroup = "pose" | "bind" | "deed";

export const FULLBODY_GROUP_LABEL: Record<FullbodyGroup, string> = {
  pose: "摆弄姿态",
  bind: "绳缚拘束",
  deed: "全身调教",
};

export interface FullbodyActionDef {
  id: string;
  group: FullbodyGroup;
  label: string;
  icon: string;
  hint: string;
  /** 摆弄姿态：设定成这个姿态 */
  pose?: AttirePose;
  /** 绳缚：成对开关（已有→取下，没有→加上） */
  restraint?: AttireRestraint;
  /** 调教动作做完后的姿态 */
  poseAfter?: AttirePose;
  /** 留下的痕迹（掌印/鞭痕/蜡痕……） */
  mark?: string;
  /** 做的时候顺手加上的束缚（如牵着游街顺手拴上牵绳） */
  alsoRestraint?: AttireRestraint;
  /** 需要用户填字（题字） */
  usesText?: boolean;
  /** 松绑：清掉所有束缚、姿态回站好（保留痕迹） */
  release?: boolean;
  /** 净身：洗去身上痕迹（掌印/鞭痕/蜡痕/墨字/齿印），让疤痕可消失 */
  clearsMarks?: boolean;
}

export const FULLBODY_ACTIONS: FullbodyActionDef[] = [
  // ── 摆弄姿态 ──────────────────────────────────────────────
  { id: "pose-stand", group: "pose", label: "站好", icon: "🧍", hint: "令其垂手站好", pose: "stand" },
  { id: "pose-kneel", group: "pose", label: "跪下", icon: "🙇", hint: "跪在地上", pose: "kneel" },
  { id: "pose-prostrate", group: "pose", label: "跪伏叩首", icon: "⛩", hint: "额头贴地、臀部高抬地跪伏着", pose: "prostrate" },
  { id: "pose-bend", group: "pose", label: "弯腰翘起", icon: "🍑", hint: "弯腰，臀部翘起来", pose: "bend" },
  { id: "pose-sit", group: "pose", label: "坐下", icon: "🪑", hint: "令其坐下", pose: "sit" },
  { id: "pose-lie", group: "pose", label: "仰躺", icon: "🛌", hint: "仰面躺下", pose: "lie" },
  { id: "pose-spread", group: "pose", label: "双腿大张", icon: "🦵", hint: "把双腿大大分开", pose: "spread" },
  { id: "pose-legsUp", group: "pose", label: "抬起双腿", icon: "⬆", hint: "把双腿高高抬起来", pose: "legsUp" },
  { id: "pose-armsBack", group: "pose", label: "双手反剪", icon: "🔗", hint: "双手反剪到背后", pose: "armsBack" },

  // ── 绳缚拘束（成对开关） ───────────────────────────────────
  { id: "bind-rope", group: "bind", label: "龟甲缚", icon: "🪢", hint: "红绳贴身绕胸缚胯，结成龟甲纹", restraint: "rope" },
  { id: "bind-bound", group: "bind", label: "五花大绑", icon: "🎋", hint: "双手反绑、麻绳绕肩捆紧，动弹不得", restraint: "bound" },
  { id: "bind-wrist", group: "bind", label: "缚住手腕", icon: "🤝", hint: "把双手绑在一处", restraint: "wrist" },
  { id: "bind-ankle", group: "bind", label: "缚住脚踝", icon: "🦶", hint: "把两只脚踝绑起来", restraint: "ankle" },
  { id: "bind-blindfold", group: "bind", label: "蒙上眼睛", icon: "🕶", hint: "黑布蒙眼，只能凭触觉", restraint: "blindfold" },
  { id: "bind-collar", group: "bind", label: "戴上项圈", icon: "🐕", hint: "颈间扣上一只项圈", restraint: "collar" },
  { id: "bind-leash", group: "bind", label: "拴上牵绳", icon: "🦮", hint: "牵绳扣在项圈上", restraint: "leash" },
  { id: "bind-suspension", group: "bind", label: "悬吊起来", icon: "🪝", hint: "把双手吊起，脚尖勉强点地", restraint: "suspension" },
  { id: "bind-spreader", group: "bind", label: "架上分腿器", icon: "📏", hint: "两腿被支架撑开，合不上", restraint: "spreader" },
  { id: "bind-gag", group: "bind", label: "含上口球", icon: "⭕", hint: "口里含上口球，只能呜咽", restraint: "gag" },
  { id: "release", group: "bind", label: "松绑放开", icon: "✂", hint: "解开全部束缚，令其站好（痕迹留着）", release: true },

  // ── 全身调教 ──────────────────────────────────────────────
  { id: "gaze", group: "deed", label: "从头到脚打量", icon: "👁", hint: "目光慢慢从发顶扫到脚尖" },
  { id: "stroke", group: "deed", label: "全身抚摸", icon: "✋", hint: "从颈侧一路抚到腿弯" },
  { id: "lick", group: "deed", label: "舔遍全身", icon: "👅", hint: "从脖颈一路舔到脚踝" },
  { id: "kiss", group: "deed", label: "从额头吻到脚背", icon: "💋", hint: "一路吻下去，脚背也不放过" },
  { id: "bite", group: "deed", label: "咬遍全身", icon: "🦷", hint: "在肩头、腰侧、腿根留下齿印", mark: "齿印" },
  { id: "spank", group: "deed", label: "按在膝上打屁股", icon: "🍑", hint: "一下一下，掌心落在臀上", mark: "掌印" },
  { id: "tickle", group: "deed", label: "挠痒", icon: "🪶", hint: "专挑腰窝、腋下、脚心" },
  { id: "whip", group: "deed", label: "藤条抽打", icon: "🌿", hint: "藤条破风，落在臀背", mark: "鞭痕" },
  { id: "wax", group: "deed", label: "滴蜡", icon: "🕯", hint: "红烛倾倒，蜡泪落满胸腹", mark: "蜡痕" },
  { id: "oil", group: "deed", label: "抹遍香油", icon: "🫗", hint: "掌心抹了香油，把全身抹得发亮" },
  { id: "massage", group: "deed", label: "全身按摩", icon: "💆", hint: "从肩到脚，一寸寸揉开" },
  { id: "bath", group: "deed", label: "抱去沐浴净身", icon: "🛁", hint: "打横抱进浴桶，替她洗净，身上的痕迹也一并淡去", clearsMarks: true },
  { id: "shave", group: "deed", label: "剃去体毛", icon: "🪒", hint: "细细剃净，只留下光洁" },
  { id: "inspect", group: "deed", label: "掰开腿检查身体", icon: "🔍", hint: "按着膝盖分开腿，凑近了细看", poseAfter: "spread" },
  { id: "tread", group: "deed", label: "踩在身上", icon: "👟", hint: "鞋底压在胸口，慢慢碾", poseAfter: "lie" },
  { id: "ride", group: "deed", label: "当马骑", icon: "🐎", hint: "跨坐在背上，喝令她往前爬", poseAfter: "prostrate" },
  { id: "parade", group: "deed", label: "牵着游街", icon: "🚶", hint: "牵着绳子，一路走出去给旁人看", alsoRestraint: "leash" },
  { id: "carry", group: "deed", label: "打横抱起", icon: "🤲", hint: "一手抄膝弯、一手托背，抱在怀里" },
  { id: "mirror", group: "deed", label: "押到镜前", icon: "🪞", hint: "让她亲眼看自己此刻的模样" },
  { id: "tattoo", group: "deed", label: "在她身上题字", icon: "🖌", hint: "蘸墨在她身上写几个字（在下面输入）", usesText: true },
  { id: "sniff", group: "deed", label: "埋首嗅遍全身", icon: "👃", hint: "贴在颈窝、腋下、腿根深吸一口气" },
  { id: "measure", group: "deed", label: "量三围", icon: "📐", hint: "拿软尺一寸寸量过去" },

  // v3.48.0 增补：全身玩法更多样（仍然都是真反应、真落状态）
  { id: "tieUpTease", group: "deed", label: "吊起来细细欣赏", icon: "🎐", hint: "吊着手臂，绕着她慢慢看一圈", alsoRestraint: "suspension" },
  { id: "spreadLook", group: "deed", label: "张开腿给旁边的人看", icon: "👀", hint: "分开双腿，让在场的人都看个清楚", poseAfter: "spread" },
];

const ACTION_BY_ID = new Map<string, FullbodyActionDef>(FULLBODY_ACTIONS.map((a) => [a.id, a]));

export function fullbodyActionOf(id: string | undefined | null): FullbodyActionDef | undefined {
  return ACTION_BY_ID.get(String(id || ""));
}

export function fullbodyActionsByGroup(group: FullbodyGroup): FullbodyActionDef[] {
  return FULLBODY_ACTIONS.filter((a) => a.group === group);
}

export function isFullbodyRestraint(v: unknown): v is AttireRestraint {
  return typeof v === "string" && (ATTIRE_RESTRAINTS as readonly string[]).includes(v);
}

export interface FullbodyApplyResult {
  ok: boolean;
  error?: string;
  attire: AttireState;
  /** 这一手干了什么（一句话，用于事件与提示词） */
  line: string;
  /** 若是绳缚开关：这次是加上了还是取下了 */
  toggled?: "on" | "off";
}

function copy(a: AttireState): AttireState {
  return {
    worn: { ...a.worn },
    off: { ...a.off },
    insertables: [...a.insertables],
    ...(a.pose ? { pose: a.pose } : {}),
    ...(a.restraints ? { restraints: [...a.restraints] } : {}),
    ...(a.marks ? { marks: a.marks.map((m) => ({ ...m })) } : {}),
    ...(a.wounds ? { wounds: a.wounds.map((w) => ({ ...w })) } : {}),
  };
}

function addRestraint(list: AttireRestraint[], id: AttireRestraint): AttireRestraint[] {
  return list.includes(id) ? list : [...list, id];
}

/**
 * 把一件全身动作落到 attire 上（纯）。
 * —— 姿态组直接改姿态；束缚组是开关；调教组按 def 上的 mark/poseAfter/alsoRestraint 落状态。
 */
export function applyFullbody(attire: AttireState, actId: string, text?: string, now: number = Date.now()): FullbodyApplyResult {
  const a = copy(attire);
  const def = fullbodyActionOf(actId);
  if (!def) return { ok: false, error: "没有这种全身动作。", attire: a, line: "" };
  if(a.restraints?.includes("suspension") && (def.pose || def.poseAfter) && ["stand","sit","kneel","prostrate","lie"].includes(def.pose || def.poseAfter || "")){
    return {ok:false,error:"仍在悬吊，须先落地。",attire:a,line:""};
  }
  let line = def.label;

  if (def.release) {
    delete a.restraints;
    a.insertables=a.insertables.filter(i=>!isMouthGag(i));
    a.pose = "stand";
    return { ok: true, attire: a, line: "松了绑，站起身来" };
  }

  if (def.group === "pose" && def.pose) {
    a.pose = def.pose;
    return { ok: true, attire: a, line };
  }

  if (def.group === "bind" && def.restraint) {
    const cur = a.restraints || [];
    if (cur.includes(def.restraint)) {
      if(def.restraint==="gag")a.insertables=a.insertables.filter(i=>!isMouthGag(i));
      const nextList = cur.filter((r) => r !== def.restraint);
      if (nextList.length) a.restraints = nextList; else delete a.restraints;
      return { ok: true, attire: a, line: `取下了${ATTIRE_RESTRAINT_LABEL[def.restraint]}`, toggled: "off" };
    }
    a.restraints = addRestraint(cur, def.restraint);
    return { ok: true, attire: a, line: `被${ATTIRE_RESTRAINT_LABEL[def.restraint]}`, toggled: "on" };
  }

  // 调教组
  if (def.usesText) {
    const clean = String(text || "").trim().slice(0, 12);
    if (!clean) return { ok: false, error: "要题什么字？先写下来（最多十二个字）。", attire: a, line: "" };
    line = `${def.label}：「${clean}」`;
    const label = `墨字「${clean}」`;
    const marks = (a.marks || []).filter((m) => m.label !== label);
    marks.push({ label, at: now });
    a.marks = marks.slice(-ATTIRE_MARK_MAX);
    return { ok: true, attire: a, line };
  }
  if (def.clearsMarks) {
    delete a.marks;
    line = `${def.label}，身上痕迹尽数洗净`;
  }
  if (def.poseAfter) a.pose = def.poseAfter;
  if (def.alsoRestraint) a.restraints = addRestraint(a.restraints || [], def.alsoRestraint);
  if (def.mark) {
    // v3.110.0：同部位同种类合并升级（轻→中→重），带部位与等级（掌印落臀、蜡痕落胸、齿印落肩、鞭痕落臀…）
    const bumped = addAttireMark(a, def.mark, now);
    a.marks = bumped.attire.marks || [];
    line = `${line}（${bumped.text}）`;
  }
  return { ok: true, attire: a, line };
}

/** 事件 & 提示词里的一句话：「阮白对顾砚：龟甲缚」 */
export function fullbodyEventLine(def: FullbodyActionDef, me: string, target: string, isSelf: boolean, text?: string): string {
  const tail = text ? `：「${String(text).trim().slice(0, 12)}」` : "";
  return `${me}${isSelf ? "对自己" : `对${target}`}——${def.label}${tail}`;
}

/** v3.54.0：每一手落在身体哪里、什么感觉——进提示词，避免通用反应 */
const FULLBODY_HINTS: Record<string, string> = {
  "pose-stand": "垂手站好，重心落在脚掌，胸口随呼吸起伏；被人盯着看的局促",
  "pose-kneel": "膝盖压在地上，裙摆堆在腿边，仰起脸看人",
  "pose-prostrate": "额头贴地、臀部高高抬起，脊背绷成一张弓，呼吸都不顺",
  "pose-bend": "弯腰翘臀，裙子滑到腰上，后腰与臀线露出来，回头时又羞又恼",
  "pose-sit": "坐下时裙子绷在腿上，膝盖并拢又松开，坐不太稳",
  "pose-lie": "仰面躺下，后背贴着地面，衣料往两边摊开",
  "pose-spread": "仰躺着双腿大张，腿根与私处被牵扯、发凉的空气贴着皮肤",
  "pose-legsUp": "双腿抬得高高的，腰腹绷紧，裙摆全滑下去，腿根发酸",
  "pose-armsBack": "双手反剪在背后，肩胛被拉得发紧，胸口挺出来",
  "release": "松绑的一瞬，被勒过的手腕脚踝一松，红痕还热着",
  "bind-rope": "绳圈勒进衣料与皮肉，一圈一圈收紧了",
  "bind-bound": "五花大绑，手脚都动不了，只剩胸口起伏",
  "bind-wrist": "两只手腕被并拢勒在一起，挣一下就滑得更紧",
  "bind-ankle": "脚踝被捆住，腿并不开了，身子一歪就想倒",
  "bind-blindfold": "眼前一黑，只能靠听与碰来猜人在哪",
  "bind-collar": "颈圈贴着喉咙，凉而沉，低头就硌",
  "bind-leash": "牵绳一拽，脖子跟着往前一倾",
  "bind-suspension": "整个人被吊起来，脚尖刚离地，重量全落在绳上",
  "bind-spreader": "双腿被分腿器架开，怎么也合不拢，羞得抬不起头",
  "bind-gag": "口球塞满口腔，只能含糊地呜咽，涎水顺着嘴角流",
  "gaze": "被目光从脸一路看到胸口、腰、腿，哪一眼落在身上都发烫",
  "stroke": "指腹顺着皮肤划过去，留下一道酥麻的痒",
  "lick": "湿热的舌尖沿着皮肤舔过，凉了又烫",
  "kiss": "唇落在皮肤上，一下轻一下重",
  "bite": "齿尖陷进皮肉，留一圈齿印，又痛又羞",
  "spank": "巴掌落在臀上，弹了一下，火辣辣地烧起来",
  "tickle": "指尖挠在腰侧，痒得扭身躲，笑骂都变了调",
  "whip": "鞭梢抽落，衣料裂开，皮肉上浮起一道红痕",
  "wax": "热蜡滴在身上，烫得一缩，又很快冷硬",
  "oil": "油被抹开，掌心滑过的地方又热又亮",
  "massage": "手掌揉按酸软的地方，力气一重就哼出声",
  "bath": "热水漫过身子，手指在水下擦过皮肤",
  "shave": "剃刀贴着皮肤刮过，凉丝丝的，叫人不敢动",
  "inspect": "被掰开细看，最见不得人的地方都露在目光里",
  "tread": "脚踩在身上，重量压下来，躲不开",
  "ride": "被人骑着，腰胯一下一下地发软",
  "parade": "被牵着出来示众，一路都是看过来的眼睛",
  "carry": "被抱起来走，脚不着地，只得搂紧",
  "mirror": "镜子里照出自己此刻的样子，脸一下红透",
  "tattoo": "墨针一下一下刺进皮肤，又辣又麻",
  "sniff": "鼻尖凑近，气息落在皮肤上，湿而热",
  "measure": "带着尺或手在身上量，量到胸口腰臀时声音都停了",
  "tieUpTease": "被吊绑着逗弄，挣不动也躲不开",
  "spreadLook": "被掰开细细端详，羞得想并拢腿",
};
export function fullbodyReactionHint(def: FullbodyActionDef): string {
  return FULLBODY_HINTS[def.id] || def.hint || def.label;
}
const POSE_STOCK: Record<string, { say: string; body: string; mood: string }> = {
  "pose-kneel": { say: "跪就跪……你、你要看多久。", body: "膝盖压得发麻，裙摆堆在腿边，她仰起脸，耳根先红了。", mood: "屈辱又羞" },
  "pose-prostrate": { say: "额头都贴地了，还、还要怎样……", body: "脊背绷成一张弓，臀部高高翘着，呼吸又急又浅。", mood: "羞辱难当" },
  "pose-bend": { say: "这样翘着……裙子都滑上去了，你、你别光看着啊。", body: "她弯着腰，裙摆滑到腰际，臀线绷得紧紧的，回头瞪了一眼。", mood: "又羞又恼" },
  "pose-sit": { say: "坐就坐……你的眼睛往哪看呢。", body: "她并了并膝，又坐不稳似的晃了一下，手指绞着裙角。", mood: "局促" },
  "pose-lie": { say: "躺下就躺下……地上凉。", body: "她仰面躺平，衣料往两边摊开，胸口一起一伏。", mood: "不安" },
  "pose-spread": { say: "腿、腿要这样张着……你——你太欺负人了……", body: "双腿被大大分开，腿根牵得发酸，凉气贴在皮肤上，她羞得偏过头去。", mood: "羞愤" },
  "pose-legsUp": { say: "抬这么高做什么……裙子、裙子全滑下去了……", body: "两条腿抬得高高的，腰腹绷紧了，裙摆顺着腿滑落，她喘着气骂了一声。", mood: "腰酸又羞" },
  "pose-armsBack": { say: "手、手别到后面去了……胸口勒得慌。", body: "双手反剪在背后，肩胛拉得紧紧的，胸口被迫挺出来，她挣了一下没挣开。", mood: "狼狈" },
  "pose-stand": { say: "站好就好好站着……你、你别一直盯着看。", body: "她垂着手站定，重心挪了挪，被看得不自在，指尖蜷了起来。", mood: "局促" },
};

function personaLine(sheet: Record<string, any> | undefined): string {
  if (!sheet) return "";
  const bits = [sheet.title, sheet.role, sheet.personality, String(sheet.background || "").slice(0, 80)].filter((x) => typeof x === "string" && x.trim());
  return Array.from(new Set(bits as string[])).join(" · ");
}

export interface FullbodyPromptInput {
  me: string;
  target: string;
  isSelf: boolean;
  bondLabel: string;
  actionLabel: string;
  /** 这一手实际做了什么（含加/取束缚） */
  actionLine: string;
  /** attireContextLine(target, attire) */
  attireLine: string;
  persona?: string;
  tendencyLine?: string;
  /** v3.59.0：她此刻的意愿行（抗拒 / 半推半就 / 主动）——反应按这个口吻写 */
  willingnessLine?: string;
  /** v3.60.0：此刻怎么演（willingnessActing 产出；主动档要她迎合，不是任摆布） */
  actingLine?: string;
  /** v3.60.0：素未谋面（buildNpcKnowledge.stranger）——初识反应：先惊后怒、不许装熟 */
  stranger?: boolean;
  /** v3.59.1：互动小传——对方是谁 / 关系备注 / 旧事（buildNpcKnowledge 产出；persona 已有） */
  playerLine?: string;
  relationNote?: string;
  historyLine?: string;
  round: number;
  /** 提示词工坊里玩家改过的「全身玩法 · 她的一拍回应」系统提示词（可选） */
  systemOverride?: string;
  /** v3.54.0：这一手落在身体哪里、什么感觉（不通用） */
  hint?: string;
}

export function buildFullbodyPrompt(input: FullbodyPromptInput): { system: string; user: string } {
  const { me, target, isSelf } = input;
  // v3.51.0：系统提示词来自「提示词工坊」模板（玩家可在右侧「提示词」界面改）；默认与旧版逐字一致
  const roleLine = isSelf
    ? `此刻演的是「${target}」（也就是你）被摆弄身体、被要求摆出某种姿态时的反应：写她自己的身子感受、羞恼或顺从的内心。`
    : `此刻演的是「${target}」被「${me}」${input.actionLabel}时的反应：用第一人称（“我”）写${target}，不许替${me}说话。`;
  const system = fillPromptTemplate(input.systemOverride?.trim() || templateOf("fullbody_reaction").defaultText, {
    me, target, isSelf: isSelf ? "1" : "0", roleLine, actionLabel: input.actionLabel, actionLine: input.actionLine,
    attireLine: input.attireLine, persona: input.persona || "", tendencyLine: input.tendencyLine || "", bondLabel: input.bondLabel, round: input.round,
  });
  const user = [
    `【人物】${target}${input.persona ? `：${input.persona}` : "（人物卡未详）"}；与${me}的关系：${input.bondLabel}${input.relationNote ? `（${input.relationNote}）` : ""}。${input.tendencyLine ? `\n【她的声名与本性】${input.tendencyLine}` : ""}`,
    input.playerLine ? `【${me}是谁】${input.playerLine}` : "",
    input.historyLine || "",
    input.stranger ? `【初识】你与${me}素未谋面——你不认得对方是谁，更不知其来历；按你的性子先惊、先恼、先戒备（护住衣襟后退、斥问「你是谁」「放肆」、挣扎或唤人），不许自来熟，不许叫出对方的名字当作熟人，不许写成欣然顺从或亲昵迎合。` : "",
    `【此刻衣着与身体状态】\n${input.attireLine}`,
    input.willingnessLine ? `【她此刻的意愿】${input.willingnessLine}` : "",
    input.actingLine ? `【此刻的演法】${input.actingLine}` : "",
    `【动作】${input.actionLine}（第 ${input.round} 轮）`,
    input.hint ? `【这一手的着力点 · 写具体，不许用通用套话】${input.hint}` : "",
    `请写${target}此刻的反应。`,
  ].filter(Boolean).join("\n\n");
  return { system, user };
}

/** 模型调不通/解析失败时的保底反应（绝不死寂）；v3.60.0 起主动档有一句迎合的保底，不再只会羞赧 */
export function stockFullbodyReaction(def: FullbodyActionDef, target: string, isSelf: boolean, released = false, will?: WillingnessLevel): { npcSay: string; npcBody: string; mood: string } {
  // v3.48.1：解缚/松绑的保底不能再说「被困住」——文字要和真实状态一致
  if (released) {
    return {
      npcSay: isSelf ? "……总算松开了，手脚都勒麻了。" : `（${target}身上的束缚解开了，活动了下手腕，轻轻吐出一口气。）`,
      npcBody: "被勒过的地方还留着浅浅红痕，神色松快了些。",
      mood: "如释重负",
    };
  }
  if (!isSelf && will === "eager") {
    if (def.group === "bind" && def.restraint) {
      return {
        npcSay: `（${target}没挣，反倒自己把手腕并拢递过来，眼尾带笑：「要绑就绑紧些——我等着呢。」）`,
        npcBody: "呼吸热了起来，目光主动迎上来，身子往你手边凑。",
        mood: "含情迎合",
      };
    }
    return {
      npcSay: `（${target}没等吩咐便自己动了，眼尾带笑，还回头看了你一眼：「……这样，可还合你的意？」）`,
      npcBody: "呼吸热了起来，目光主动迎上来，身子往你手边凑。",
      mood: "含情迎合",
    };
  }
  if (def.group === "bind" && def.restraint) {
    return {
      npcSay: isSelf ? `身上一紧——${ATTIRE_RESTRAINT_LABEL[def.restraint]}勒住了，连动一下都难。` : `（${target}被${ATTIRE_RESTRAINT_LABEL[def.restraint]}困住，挣了两下没挣开。）`,
      npcBody: "呼吸乱了一拍，肌肤在绳结下泛起红痕。",
      mood: "又羞又恼",
    };
  }
  if (def.group === "pose" && def.pose) {
    const s = POSE_STOCK[def.id];
    if (s) return { npcSay: isSelf ? s.say : `（${target}依言摆好，${s.body}）`, npcBody: s.body, mood: s.mood };
  }
  // v3.54.0：保底也按这一手的具体着力点来写，不再「浑身一颤」通用一句
  const hint = fullbodyReactionHint(def);
  return {
    npcSay: isSelf ? `唔……${hint}……别、别这样。` : `（${target}被${def.label}，${hint}，她忍不住轻轻哼了一声。）`,
    npcBody: `${hint}。呼吸乱了半拍，皮肤泛起薄红。`,
    mood: "羞赧难当",
  };
}
