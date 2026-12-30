/**
 * dungeon-coach.ts —— 暗牢调教台的可玩性辅助（纯函数、零 LLM）
 *
 * 面板只消费这里算出的「可执行性 / 下一步建议 / 阶段目标 / 状态提醒」：
 *   · 让按钮在点之前就说清门槛、阈值与后果，而不是点完才报错；
 *   · 给新手一条随时可执行的下一步，同时给老手看到阶段目标进度；
 *   · 所有判断与 training-buttons / training-fixed-extra 的真实判定保持一致。
 */
import {
  gradeOfSkill, punishThresholdOf, RULE_DEFS, SKILL_LABEL, TRAINING_BUTTONS,
  type SkillKey, type TrainingButtonDef, type TrainingState,
} from "./training-buttons";

export type ReadinessStatus = "ready" | "warn" | "locked" | "done";
export interface ActionReadiness {
  status: ReadinessStatus;
  label: string;
}

export interface CoachOptions {
  round?: number;
  ownedProps?: string[];
  insertables?: Array<{ name: string; where: string }>;
  threshold?: number;
  /** v3.93：男体用射精值、女体用高潮值，抚慰按钮的预估标签跟着性别走 */
  targetGender?: unknown;
  actorGender?: unknown;
}

function insertablesOf(opts: CoachOptions): Array<{ name: string; where: string }> {
  return Array.isArray(opts.insertables) ? opts.insertables : [];
}

function isMaleGender(gender: unknown): boolean {
  return gender === "male" || gender === "男";
}

/**
 * 某个确定性按钮此刻能不能点、会发生什么。
 * 判定与后端 applyTrainingButton 的硬门槛逐条对齐；warn 仍可点（用来教玩家阈值规则）。
 */
export function actionReadiness(buttonId: string, st: TrainingState, opts: CoachOptions = {}): ActionReadiness {
  const def = TRAINING_BUTTONS.find((b) => b.id === buttonId) as TrainingButtonDef | undefined;
  if (!def) return { status: "locked", label: "未知按钮" };
  if (st.fainted && !["bath", "rest", "force_wake", "soothe"].includes(buttonId)) {
    return { status: "locked", label: "对方昏倒了 · 先休息 / 洗浴，或花生命值强行唤醒" };
  }
  const owned = new Set((opts.ownedProps || []).map((x) => String(x || "").trim()));
  const threshold = opts.threshold ?? punishThresholdOf(st);
  const inserts = insertablesOf(opts);

  if (def.requireItem && !owned.has(def.requireItem)) {
    return { status: "locked", label: `需购入「${def.requireItem}」` };
  }
  if (def.punishLevel != null) {
    if (!def.ignoreThreshold && def.punishLevel < threshold) {
      return { status: "warn", label: `强度 ${def.punishLevel} < 阈值 ${threshold} · 会无效` };
    }
    return {
      status: "ready",
      label: def.ignoreThreshold ? `必中 · 强度 ${def.punishLevel}` : `强度 ${def.punishLevel} ≥ 阈值 ${threshold} · 有效`,
    };
  }

  switch (buttonId) {
    case "bath":
      return st.fainted
        ? { status: "ready", label: "唤醒对方 · 卫生回满/体力恢复" }
        : { status: "ready", label: "卫生回满 · 心境+8 · 体力+12" };
    case "encourage":
      return opts.round != null && st.lastEncourageRound === opts.round
        ? { status: "done", label: "本轮已鼓励 · 下轮再试" }
        : { status: "ready", label: "心境+8 · 依赖+3" };
    case "chastise":
      if (st.spoiling < 10) return { status: "locked", label: "娇惯 < 10 · 无着力点" };
      if (st.chastiseLeft <= 0) return { status: "locked", label: "训诫次数已用完" };
      return { status: "ready", label: `娇惯-6 · 剩 ${st.chastiseLeft} 次` };
    case "voluntary_sex":
      if (st.dependency < 25) return { status: "locked", label: `需依赖 ≥ 25（当前 ${st.dependency}）` };
      return { status: "ready", label: "心境+14 · 绝望-10" };
    case "anal_fisting": {
      const anal = st.skills.anal || 0;
      if (st.taming < 35 || anal < 15) {
        return { status: "locked", label: `需驯服≥35 且肛交≥D-（${st.taming} / ${gradeOfSkill(anal)}）` };
      }
      return { status: "ready", label: "高消耗 · 必触发高潮" };
    }
    case "oral":
      return { status: "ready", label: (st.skills.deepthroat || 0) >= 15 ? "深喉已通 · 效率翻倍" : "深喉未通 · 效率一般" };
    case "exh_train": {
      if (st.exhibitionism === "active") return { status: "done", label: "已质变 active" };
      const hum = st.skills.humiliation || 0;
      const exh = st.skills.exhibitionism || 0;
      if (exh >= 65 && st.pride <= 35 && st.dependency >= 20) {
        return { status: "ready", label: "条件已齐 · 下一次可质变" };
      }
      const missing: string[] = [];
      if (hum < 25) missing.push("羞辱<25");
      if (exh < 65) missing.push(`露出 ${exh}/65`);
      if (st.pride > 35) missing.push(`自尊 ${st.pride}/≤35`);
      if (st.dependency < 20) missing.push(`依赖 ${st.dependency}/20`);
      return { status: hum < 25 ? "warn" : "ready", label: missing.join(" · ") || "可训练" };
    }
    case "self_masturbation":
      return st.rules.includes("no_masturbation")
        ? { status: "warn", label: "会触发「不许自慰」违约" }
        : { status: "ready", label: "不违约 · 心境+8" };
    case "insert_plug":
      return inserts.some((i) => i.name === "玉塞" && i.where === "rear")
        ? { status: "done", label: "后穴已塞玉塞" }
        : { status: "ready", label: "写入后穴 · 持续留身" };
    case "insert_beads": {
      const b = inserts.find((i) => /珠|bead/i.test(i.name) && i.where === "rear") as { depth?: number } | undefined;
      return b
        ? { status: "ready", label: `体内 ${b.depth || 1}/5 节 · 再进一节` }
        : { status: "ready", label: "写入后穴 · 5 节可进出" };
    }
    case "bead_push": {
      const b = inserts.find((i) => /珠|bead/i.test(i.name) && i.where === "rear") as { depth?: number } | undefined;
      if (!b) return { status: "locked", label: "尚未塞入拉珠" };
      const d = Number(b.depth) || 1;
      return d >= 5 ? { status: "done", label: "已全数塞入 5/5 节" } : { status: "ready", label: `推进到 ${d + 1}/5 节` };
    }
    case "bead_pull": {
      const b = inserts.find((i) => /珠|bead/i.test(i.name) && i.where === "rear") as { depth?: number } | undefined;
      if (!b) return { status: "locked", label: "尚未塞入拉珠" };
      const d = Number(b.depth) || 1;
      return { status: "ready", label: d <= 1 ? "拔出最后一节并取出" : `拔出到 ${d - 1}/5 节` };
    }
    case "insert_dildo":
      return inserts.some((i) => i.name === "假阳具" && i.where === "front")
        ? { status: "done", label: "前穴已塞假阳具" }
        : { status: "ready", label: "写入前穴 · 持续留身" };
    case "remove_insertable":
      return inserts.length > 0
        ? { status: "ready", label: `将取出 ${inserts.length} 件体内物` }
        : { status: "locked", label: "体内没有塞物" };
    case "brand":
      return st.branded ? { status: "done", label: "已烙印" } : { status: "ready", label: "不可逆 · 解锁合法出售" };
    case "rest":
      return { status: "ready", label: st.fainted ? "自然醒转 · 双方体力恢复 · 生命值+4" : "双方体力恢复 · 生命值+4" };
    case "force_wake":
      if (!st.fainted) return { status: "locked", label: "对方醒着 · 不需要强行唤醒" };
      if (st.health <= 12) return { status: "locked", label: `生命值只剩 ${st.health} · 不能再强行唤醒` };
      return { status: "ready", label: `生命值-12 · 体力回到 26 · 累计第 ${st.forceWakeCount + 1} 次` };
    case "soothe":
      return {
        status: "ready",
        label: `对方${isMaleGender(opts.targetGender) ? "射精值" : "高潮值"}-24 · 你的${isMaleGender(opts.actorGender) ? "射精值" : "高潮值"}-16 · 留记录`,
      };
    case "cowgirl":
      return { status: "ready", label: "双方高潮值↑ · 双方体力消耗 · 男体可能内射" };
    case "intercrural":
      return { status: "ready", label: "男体射精值↑ · 不插入无受孕 · 双方耗体力" };
    case "nipple_play":
      return { status: "ready", label: "男体射精值+16 · 依赖与心境微涨 · 只对男体开放" };
    case "ball_massage":
      return { status: "ready", label: "男体射精值+22 · 低消耗撩拨 · 只对男体开放" };
    case "prostate_massage":
      return { status: "ready", label: "男体射精值+30 · 体力消耗较大 · 只对男体开放" };
    case "aftercare":
      return { status: "ready", label: "双方体力/生命值回升 · 男性不应期清零 · 留照护记录" };
    case "edge_start":
      return st.edge.active
        ? { status: "done", label: `寸止挑战进行中 · 第 ${st.edge.stage}/4 阶 · 线 ${st.edge.threshold}` }
        : { status: "ready", label: "四阶寸止线 70 / 80 / 88 / 93" };
    case "edge_stroke":
      if (!st.edge.active) return { status: "locked", label: "先点「寸止挑战 · 开始」" };
      if (st.climaxGauge >= 100) return { status: "warn", label: "已到顶 · 会直接射出来" };
      if (st.climaxGauge >= st.edge.threshold) return { status: "warn", label: `已到寸止线 ${st.edge.threshold} · 再撸一下就射` };
      return { status: "ready", label: `推进射精值 · 目标 ${st.edge.threshold}~99 再喊停` };
    case "edge_hold":
      if (!st.edge.active) return { status: "locked", label: "先点「寸止挑战 · 开始」" };
      return st.climaxGauge >= st.edge.threshold
        ? { status: "ready", label: `射精值 ${st.climaxGauge} ≥ ${st.edge.threshold} · 喊停成功进入下一阶` }
        : { status: "warn", label: `射精值 ${st.climaxGauge} < ${st.edge.threshold} · 停太早不算成功` };
    case "edge_abort":
      if (!st.edge.active) return { status: "locked", label: "没有进行中的寸止挑战" };
      return { status: "ready", label: `主动收手 · 不算失败不掉阶 · 保留第 ${st.edge.stage}/4 阶进度` };
    default:
      return { status: "ready", label: "可执行" };
  }
}

export interface DungeonMilestone {
  id: string;
  label: string;
  hint: string;
  current: number;
  target: number;
  done: boolean;
}

/** 当前角色的阶段目标：给玩家可见的成长线与解锁进度。 */
export function dungeonMilestones(st: TrainingState): DungeonMilestone[] {
  const anal = st.skills.anal || 0;
  const exh = st.skills.exhibitionism || 0;
  const ruleCount = st.rules.length + (st.customRules?.length || 0);
  return [
    {
      id: "anal_unlock",
      label: "解锁「肛拳交」",
      hint: `需驯服 ≥ 35 且肛交熟练 ≥ D-（15）——当前驯服 ${st.taming}、肛交 ${gradeOfSkill(anal)}`,
      current: Math.min(st.taming, anal),
      target: 35,
      done: st.taming >= 35 && anal >= 15,
    },
    {
      id: "exh_active",
      label: "露出癖质变 · active",
      hint: "需露出熟练 ≥ 65、自尊 ≤ 35、依赖 ≥ 20；羞辱 ≥ 25 时每次训练收益翻倍",
      current: Math.min(65, exh, Math.max(0, 100 - st.pride), Math.round(st.dependency * 3.25)),
      target: 65,
      done: st.exhibitionism === "active",
    },
    {
      id: "rule_balance",
      label: "立好规矩（3–6 条）",
      hint: ruleCount < 3 ? "低于 3 条：每轮娇惯 +2" : ruleCount > 6 ? "高于 6 条：每轮自尊 -1" : "刚刚好：不触发漂移",
      current: Math.min(ruleCount, 3),
      target: 3,
      done: ruleCount >= 3 && ruleCount <= 6,
    },
    {
      id: "branded",
      label: "热铁烙印 · 可合法出售",
      hint: "烙印一旦落下不可撤回，但能在黑市、商店与拍卖场合法卖出",
      current: st.branded ? 1 : 0,
      target: 1,
      done: st.branded,
    },
  ];
}

export interface DungeonWarning {
  tone: "danger" | "warn" | "info";
  text: string;
}

/** 状态提醒：把「为什么产出低 / 为什么要关注」直接写在面板上。 */
export function dungeonWarnings(st: TrainingState): DungeonWarning[] {
  const out: DungeonWarning[] = [];
  if (st.fainted) out.push({ tone: "danger", text: "她已昏倒：先点奖励页的「洗浴整理」让她醒来" });
  if (st.numb) out.push({ tone: "danger", text: "已陷入麻木：继续重罚没有收益，先安抚修复" });
  if (st.hygiene < 35) out.push({ tone: "warn", text: `卫生偏低（${st.hygiene}）：建议「洗浴整理」` });
  if (st.stamina < 25) out.push({ tone: "warn", text: `体力偏低（${st.stamina}）：强罚会迅速透支` });
  if (st.despair >= 55) out.push({ tone: "danger", text: `绝望偏高（${st.despair}）：用奖励或「天堂之夜」安抚` });
  if (st.resistance > 60) out.push({ tone: "warn", text: `抵抗偏高（${st.resistance}）：纺线等产出减半，容易磨洋工` });
  const totalRules = st.rules.length + (st.customRules?.length || 0);
  if (totalRules < 3) out.push({ tone: "warn", text: "规则不足 3 条：每轮娇惯 +2" });
  if (totalRules > 6) out.push({ tone: "warn", text: "规则超过 6 条：每轮自尊 -1" });
  if (st.pregnancy?.confirmed) out.push({ tone: "info", text: `已有身孕（第 ${st.pregnancy.confirmedRound ?? "?"} 轮显脉）：体力消耗要留意，剧烈惩罚易动胎气` });
  if (st.heavyStreak >= 2 && !st.numb) out.push({ tone: "danger", text: `已连续重鞭 ${st.heavyStreak} 次：再罚将陷入麻木` });
  return out;
}

export interface DungeonSuggestion {
  title: string;
  detail: string;
  /** 建议直接执行的确定性按钮（存在时面板给一个「照做」按钮） */
  actionId?: string;
  /** 或者建议切到某个页签（规则页） */
  tab?: "rules" | "spec" | "pose" | "goals";
  tone: "care" | "train" | "risk" | "done";
}

/** 根据当前状态推荐一个立即可执行的下一步；让新手不查手册也知道该点哪里。 */
export function suggestNextAction(st: TrainingState, opts: CoachOptions = {}): DungeonSuggestion {
  const rounds = opts.round;
  if (st.fainted) {
    return { title: "先把她唤醒", detail: "体力见底昏倒了：点奖励页的「洗浴整理」喂点温水、擦洗，醒过来才听得进话、受得住调教。", actionId: "bath", tone: "care" };
  }
  if (st.numb || st.hygiene < 35 || st.stamina < 25) {
    return { title: "先修复状态", detail: "洗浴整理会把卫生回满、补回体力并改善心境，是持久经营的地基。", actionId: "bath", tone: "care" };
  }
  if (st.despair >= 55) {
    if (st.dependency >= 25) {
      return { title: "安抚濒临崩溃的心", detail: "依赖已够 25，主动迎上来的「天堂之夜」能大幅回心境、掉绝望。", actionId: "voluntary_sex", tone: "care" };
    }
    return { title: "先给一点甜", detail: "赠甜食/礼物能稳心境、降绝望，并慢慢把依赖养到 25。", actionId: "gift_sweet", tone: "care" };
  }
  const totalRules = st.rules.length + (st.customRules?.length || 0);
  if (totalRules < 3) {
    return { title: "把规矩立起来", detail: "现在只有 2 条或更少规矩，每轮都会娇惯 +2；去规则页加到 3–6 条最稳。", tab: "rules", tone: "risk" };
  }
  if (totalRules > 6) {
    return { title: "规矩太多会压自尊", detail: "超过 6 条每轮自尊 -1；撤掉一两条不常用的，留 3–6 条。", tab: "rules", tone: "risk" };
  }
  const hum = st.skills.humiliation || 0;
  const exh = st.skills.exhibitionism || 0;
  if (st.exhibitionism === "budding" || (hum >= 25 && exh > 0 && st.exhibitionism !== "active")) {
    if (exh < 65 || st.pride > 35 || st.dependency < 20) {
      const missing: string[] = [];
      if (exh < 65) missing.push(`露出 ${exh}/65`);
      if (st.pride > 35) missing.push(`自尊 ${st.pride}（需≤35）`);
      if (st.dependency < 20) missing.push(`依赖 ${st.dependency}（需≥20）`);
      return {
        title: "推向露出质变",
        detail: `已萌芽，羞辱前置已通；还差：${missing.join("、")}。继续「露出训练」会稳定涨露出并压自尊。`,
        actionId: "exh_train",
        tone: "train",
      };
    }
    return { title: "只差最后一下", detail: "露出、自尊与依赖三项条件都已齐：再点一次「露出训练」即可质变 active。", actionId: "exh_train", tone: "train" };
  }
  if (st.resistance > 60) {
    return { title: "先磨掉磨洋工的抵抗", detail: `抵抗 ${st.resistance} 偏高会让产出打折；「抚慰链 · 足交」温和降抵抗又能开技能，或用「威胁」短平快。`, actionId: "footjob", tone: "train" };
  }
  if ((st.skills.deepthroat || 0) < 15) {
    return { title: "打开口交前置链", detail: "先点一次「口交链 · 深喉」把前置打开（≥15），之后口交效率翻倍。", actionId: "deepthroat", tone: "train" };
  }
  if ((st.skills.humiliation || 0) < 25) {
    return { title: "给露出线铺路", detail: "羞辱 ≥ 25 时露出训练收益翻倍；「羞辱训练」还顺带压自尊，为质变铺路。", actionId: "humiliate_train", tone: "train" };
  }
  if (rounds != null && st.lastEncourageRound !== rounds && st.mood < 55) {
    return { title: "顺手安抚一句", detail: "本轮还没鼓励过：不花钱、不耗道具，心境 +8、依赖 +3。", actionId: "encourage", tone: "care" };
  }
  return { title: "稳步推进一门技能链", detail: "挑一门还没成形的技能慢慢刷熟练；达 D- 后会开始出现高潮反应，也能解锁更高阶动作。", actionId: "footjob", tone: "train" };
}

/** 概览卡片关注度：危险 > 提醒 > 平静；供排序与筛选使用。 */
export function watchLevel(st: TrainingState | undefined): "calm" | "watch" | "danger" {
  if (!st) return "calm";
  const w = dungeonWarnings(st);
  if (w.some((x) => x.tone === "danger")) return "danger";
  if (w.some((x) => x.tone === "warn")) return "watch";
  return "calm";
}

/** 页签上的按钮数（供 UI 标数，不参与计算）。 */
export function skillsWithGrades(st: TrainingState): Array<{ key: SkillKey; label: string; value: number; grade: string }> {
  return (Object.keys(SKILL_LABEL) as SkillKey[]).map((key) => ({
    key, label: SKILL_LABEL[key], value: st.skills[key] || 0, grade: gradeOfSkill(st.skills[key] || 0),
  }));
}

export const RULE_GUIDE = RULE_DEFS;
