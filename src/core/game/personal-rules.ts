/**
 * personal-rules.ts —— v3.96.0 · 主角「个人调教规矩 + 此刻状态」最高优先级块（纯函数，零 IO）
 *
 * 来源：斯瑞 2026-12-24
 *   「内部调教规则，能够被送 LLM 正文推演，目前我让我自称母狗，但是正文忘了这回事了，
 *     而且正文应该注意我个人状态有优先，修复 LLM 得到的信息角色卡」
 *
 * 现状断层：
 *   1. 自定规矩只在超长 system prompt 的角色列表里占一行「自定规矩（有意识）」，还附了
 *      「若违反就写害羞……例如心里想『好害羞，不想自称……』」的示范——模型照着写「忘了」；
 *   2. 开篇流连主角卡都不一定在角色列表里（characters 没有补主角），也没有任何个人状态；
 *   3. 人物卡里的调教规则（禁止高潮/必须谦卑…）与驯服/自尊/抵抗/畏惧等调教状态，正文推演从没读过。
 *
 * 现在压成一块钉在用户消息最末尾（离生成最近，项目先例：长 system 的尾随段会被整块忽略），
 * 口径是「必须遵守，高于文风与场景氛围」；数据只取人物卡里真实存在的那几项，没有就不写。
 */
import { RULE_DEFS, normalizeTrainingState } from "./training-buttons";
import { attireOfSheetGendered } from "./attire";
import { buildSelfAwarenessContext, deriveArousalSnapshot } from "./world-status";

/** 内置调教规矩 → 正文里「怎么写才算守」的一句话口径（不写数值结算） */
const RULE_WRITING_GUIDE: Record<string, string> = {
  no_orgasm: "不得写到高潮/泄身；快到时必须停住、被拦下或生生忍下来",
  no_masturbation: "不得写到自行抚慰自己；起了念头也要忍住或求助",
  hygiene: "不得写到身上脏污邋遢；要保持洁净",
  silence: "不得开口说话（除非规矩已被解除）",
  humility: "语气姿态要低眉顺眼、不顶嘴、不逞强",
  must_work: "每日要劳作，不得偷懒",
  no_toilet: "起居私事要经允许，不得自行处理",
};

function tamingWord(v: number): string {
  if (v >= 75) return "已深驯，习惯服从";
  if (v >= 45) return "明显驯服，多数时候顺从";
  if (v >= 20) return "初步驯服，服从只到表面";
  return "尚未驯服，仍不服管";
}
function prideWord(v: number): string {
  if (v <= 10) return "自尊极低，几乎不计较脸面";
  if (v <= 30) return "自尊很低，已肯低头";
  if (v <= 60) return "自尊尚存";
  return "自尊高，不肯轻易低头";
}
function resistanceWord(v: number): string {
  if (v <= 15) return "几乎不再抵抗";
  if (v <= 40) return "抵抗微弱";
  if (v <= 70) return "仍有抵抗";
  return "抵抗强烈";
}
function moodWord(v: number): string {
  if (v <= 30) return "低落";
  if (v <= 60) return "平常";
  return "愉悦";
}
function fearWord(v: number): string {
  if (v >= 70) return "深惧";
  if (v >= 40) return "畏惧";
  return "不怎么怕";
}
function dependencyWord(v: number): string {
  if (v >= 50) return "强依赖";
  if (v >= 25) return "依赖";
  return "尚不依赖";
}

/**
 * 构造主角个人规矩与状态块。没有规矩、没有调教状态、也没有身体状态时返回空串（不污染 prompt）。
 */
export function buildPersonalRulesBlock(name: string, sheet: unknown): string {
  const who = String(name || "").trim();
  if (!who) return "";
  const o = (sheet && typeof sheet === "object" ? sheet : {}) as Record<string, any>;
  const rawTs = o.trainingState && typeof o.trainingState === "object" ? o.trainingState : null;
  const ts = normalizeTrainingState(rawTs, o.relationState?.axes);
  const customRules = ((rawTs ? ts.customRules : []) || []).map((r) => String(r ?? "").trim()).filter(Boolean);
  const rawRules: string[] = rawTs && Array.isArray(rawTs.rules) ? rawTs.rules.map((r: unknown) => String(r ?? "")) : [];
  const defs = RULE_DEFS.filter((d) => rawRules.includes(d.id));
  const body = buildSelfAwarenessContext(
    who,
    attireOfSheetGendered(o),
    o.worldStats,
    deriveArousalSnapshot(o),
    String(o.gender || ""),
  );
  if (!customRules.length && !defs.length && !rawTs && !body) return "";

  const lines: string[] = [];
  lines.push(`【${who}此刻的个人规矩与状态｜最高优先级，高于文风与场景氛围】`);
  lines.push(`写这一拍正文（含对话、独白、心声、旁白与选项文案）之前，先把下面当作不可违背的既成事实：${who}此刻真实的身体、调教状态与必须守的规矩。与文笔偏好、气氛描写冲突时，一律以这一块为准。`);

  if (customRules.length) {
    lines.push(`◆ ${who}亲手立下的自定规矩（必须执行，不是可选表演）：`);
    for (const r of customRules) lines.push(`- 「${r}」`);
    lines.push(`- 写法：只要${who}开口——不论对谁、在什么场合、旁边有谁——每一句由${who}说出口的话（台词、自言自语、心里转述的话、选项文案）都要按上面每一条做到。规矩要求自称什么、先称呼什么、每句先说什么，就把它自然地带进每一句话里；不许只写过一次就改回原样，不许装忘，不许只在心里想却不照做，不许用省略主语绕开。`);
    lines.push(`- 唯一变通：此刻被口球堵嘴、昏迷或别的物理限制确实开不了口时，心意仍要守规矩（含糊的呜咽、笔迹、眼神里仍是按规矩的那个自称/称呼），而不是从此忘掉。`);
  }

  if (defs.length) {
    lines.push(`◆ 正在生效的调教规矩（同样必须遵守）：`);
    for (const d of defs) {
      const guide = RULE_WRITING_GUIDE[d.id] ? `——${RULE_WRITING_GUIDE[d.id]}` : "";
      lines.push(`- 「${d.label}」${guide}（若违反会：${String(d.breach || "").replace(/^违约：/, "")}）`);
    }
  }

  if (rawTs) {
    lines.push(`◆ 此刻调教状态（只用来决定${who}的言行与情绪反应；这些数值绝不写进正文）：`);
    lines.push(`- 驯服 ${ts.taming}/100（${tamingWord(ts.taming)}）；自尊 ${ts.pride}/100（${prideWord(ts.pride)}）；抵抗 ${ts.resistance}/100（${resistanceWord(ts.resistance)}）；心境 ${ts.mood}/100（${moodWord(ts.mood)}）；畏惧 ${ts.fear}/100（${fearWord(ts.fear)}）；依赖 ${ts.dependency}/100（${dependencyWord(ts.dependency)}）`);
    const extra: string[] = [];
    extra.push(`体力 ${ts.stamina}/100${ts.stamina <= 20 ? "（见底，快撑不住）" : ""}`);
    extra.push(`卫生 ${ts.hygiene}/100${ts.hygiene <= 35 ? "（不洁）" : ""}`);
    const gauge = Math.max(0, Math.min(100, Number(ts.climaxGauge) || 0));
    const gaugeName = /男/.test(String(o.gender || "")) ? "射精值" : "高潮值";
    extra.push(`${gaugeName} ${gauge}/100${gauge >= 70 ? "（濒临高潮，身体已压不住）" : ""}`);
    if (ts.fainted) extra.push("此刻昏迷：不能行动、不能说话，只能被摆弄或等醒转");
    if (ts.numb) extra.push("已陷入麻木：反应迟钝");
    if (ts.exhibitionism === "active") extra.push("露出癖已成型：在人前裸露不再只是羞耻，反而会兴奋");
    lines.push(`- ${extra.join("；")}`);
  }

  if (body) {
    lines.push(`◆ 此刻身体与限制（自定规矩与调教状态都建立在它之上）：`);
    lines.push(body);
  }

  lines.push(`◆ 优先级：任何拍子里，先保证上面这些规矩与状态不被写丢——哪怕文风更含蓄、场面更热闹、玩家这一轮没提，它们也都还在。别人在剧情里不让她这样自称、或拿话打趣她「是不是忘了」，不算解除规矩；只有人物卡里确实删了这条规矩，或玩家本轮以作者口吻明确说这条规矩作废，才不执行。`);
  return lines.join("\n");
}
