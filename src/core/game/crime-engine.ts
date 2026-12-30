/**
 * crime-engine.ts —— 高自由度夜潜犯罪、面具隐匿、偷窃、迷香、采花与留字嫁祸（纯函数、零 IO）
 *
 * 所有判定均走真实 d20 骰子与角色技能/气运/噪音/面具/目标性格。
 * 未戴面具或被扯下面具才暴露玩家真名；戴面具作案得手或普通失手只记神秘名号（如「采花大盗」）。
 */

export type TargetTemper = "fierce" | "timid" | "flirty" | "calm";

export interface NightTargetProfile {
  name: string;
  role: string;
  gender: "female" | "male" | "unknown";
  adult: boolean;
  married: boolean;
  temper: TargetTemper;
  alert: number;
  loot: Array<{ name: string; value: number; desc: string }>;
  keepsake: string;
}

const HOUSEHOLD_PROFILES: Record<string, Partial<NightTargetProfile>> = {
  江绣: { gender: "female", adult: true, married: false, temper: "timid", alert: 1, keepsake: "江绣的素绢绣帕", loot: [{ name: "金丝香囊", value: 18, desc: "针脚极细，沾着松烟墨香" }, { name: "未封的家书", value: 10, desc: "迟了十年还未寄出的旧信" }] },
  杜闻舟: { gender: "male", adult: true, married: false, temper: "calm", alert: 0, keepsake: "杜闻舟的折扇坠", loot: [{ name: "润笔碎银", value: 14, desc: "说书攒下的零碎灵石" }] },
  池鹭: { gender: "female", adult: true, married: false, temper: "fierce", alert: 3, keepsake: "池鹭的红缨腕绳", loot: [{ name: "镖局腰牌", value: 24, desc: "沾着风霜痕迹的旧铜牌" }] },
  闻澜: { gender: "female", adult: true, married: true, temper: "flirty", alert: 2, keepsake: "闻澜的贴身翠玉镯", loot: [{ name: "暗格银票", value: 32, desc: "借宿女掌柜藏在枕下的私房票" }, { name: "查账密册", value: 16, desc: "夹着半截外地印记" }] },
  桑行: { gender: "male", adult: true, married: false, temper: "fierce", alert: 3, keepsake: "桑行的旧铜哨", loot: [{ name: "假印拓片", value: 22, desc: "旧捕快追查多日的拓样" }] },
  唐璧: { gender: "male", adult: true, married: false, temper: "timid", alert: 0, keepsake: "唐璧的温玉扣", loot: [{ name: "退婚玉佩", value: 28, desc: "润泽的和田小佩" }] },
  魏婶: { gender: "female", adult: true, married: true, temper: "fierce", alert: 2, keepsake: "魏婶的银簪", loot: [{ name: "柳巷房契副页", value: 25, desc: "几户租客的押银底账" }] },
  温岭: { gender: "male", adult: true, married: false, temper: "calm", alert: 1, keepsake: "温岭的算盘珠串", loot: [{ name: "衙门抄卷草稿", value: 20, desc: "记着几桩未结旧案" }] },
  花棠: { gender: "female", adult: true, married: true, temper: "flirty", alert: 1, keepsake: "花棠的贴身绣帕", loot: [{ name: "绣花荷包", value: 20, desc: "磨坊少妇藏在床头的零钱袋" }, { name: "玉簪", value: 24, desc: "温润的白玉发簪" }] },
};

export function nightTargetProfile(name: string, role: string, sheet?: Record<string, any>): NightTargetProfile {
  const preset = HOUSEHOLD_PROFILES[name] || {};
  const text = `${role || ""} ${sheet?.title || ""} ${sheet?.bio || sheet?.background || ""} ${sheet?.personality || ""}`;
  const rawGender = String(sheet?.gender || "");
  const gender: NightTargetProfile["gender"] =
    preset.gender || (/女|妇|娘|姐|妹|婶/.test(rawGender + text) ? "female" : /男|汉|爷|叔|兄/.test(rawGender + text) ? "male" : "unknown");
  const age = Number(sheet?.age);
  const adult = Number.isFinite(age) ? age >= 18 : preset.adult ?? !/幼|孩|童|少男|少女|未成/.test(text);
  const married = preset.married ?? /人妻|少妇|已婚|妇人|寡居|夫君/.test(text);
  const temper: TargetTemper =
    preset.temper ||
    (/刚烈|泼辣|镖|捕|冷酷|护卫|暴躁/.test(text) ? "fierce" : /娇羞|温柔|风韵|多情|寂寞|媚/.test(text) ? "flirty" : /胆小|腼腆|老实|谨慎/.test(text) ? "timid" : "calm");
  const alert = preset.alert ?? (temper === "fierce" ? 2 : temper === "calm" ? 1 : 0);
  const keepsake = preset.keepsake || `${name}的贴身绣帕`;
  const loot = preset.loot || [{ name: `${name}的荷包`, value: 16, desc: `带着${name}日常气味的随身荷包` }];
  return { name, role: role || String(sheet?.title || "住户"), gender, adult, married, temper, alert, loot, keepsake };
}

export function die20(random: number): number {
  return 1 + Math.floor(Math.min(0.999999, Math.max(0, random)) * 20);
}

export function rollMaskExposure(input: {
  masked: boolean;
  isAcquaintance: boolean;
  /** 熟人须实际听过本次发声，沉默或缺少记录都不能按嗓音指认。 */
  heardVoice?: boolean;
  criticalFail: boolean;
  die: number;
}): { exposed: boolean; maskRipped: boolean; line: string } {
  if (!input.masked) return { exposed: true, maskRipped: false, line: "未戴面具，对方清楚看见你的面容！" };
  if (input.criticalFail) {
    if (input.die <= 10) return { exposed: true, maskRipped: true, line: `大失手扯动面具（判骰 ${input.die}），面巾滑落暴露真容！` };
    return { exposed: false, maskRipped: false, line: `险些暴露，幸好面具扣紧未落（判骰 ${input.die}），对方只记下蒙面身形。` };
  }
  if (input.isAcquaintance && input.heardVoice === true) {
    if (input.die <= 7) return { exposed: true, maskRipped: false, line: `虽蒙着面，熟人仍从身形与嗓音认出了你（判骰 ${input.die}）！` };
    return { exposed: false, maskRipped: false, line: `熟人听到了声音，仍辨不清是谁（判骰 ${input.die}）。` };
  }
  return { exposed: false, maskRipped: false, line: "面具遮住真容，对方只见一名蒙面黑影。" };
}

export function rollNightSteal(input: {
  skill: number;
  luck: number;
  noise: number;
  bag: Record<string, number>;
  awake: boolean;
  sedated: boolean;
  masked: boolean;
  die: number;
  target: NightTargetProfile;
}): {
  ok: boolean;
  criticalFail: boolean;
  die: number;
  total: number;
  dc: number;
  noiseDelta: number;
  money: number;
  item: { name: string; desc: string; owner: string; stolen: true } | null;
  line: string;
} {
  const dc = Math.max(8, 11 + Math.min(6, input.noise) + (input.awake && !input.sedated ? 5 : 0) + (input.sedated ? -4 : 0) + input.target.alert - (input.masked ? 1 : 0));
  const gear = (input.bag["撬锁工具"] > 0 ? 1 : 0) + (input.bag["夜路图"] > 0 ? 1 : 0);
  const total = input.die + input.skill + input.luck + gear;
  const criticalFail = input.die === 1;
  const ok = !criticalFail && (input.die === 20 || total >= dc);
  if (!ok) {
    return {
      ok: false,
      criticalFail,
      die: input.die,
      total,
      dc,
      noiseDelta: criticalFail ? 4 : 3,
      money: 0,
      item: null,
      line: `骰点 ${input.die} ＋ 身法 ${input.skill} ＋ 气运 ${input.luck} ＋ 行装 ${gear} ＝ ${total} / 难度 ${dc} · 摸索失手惊动了${input.target.name}！`,
    };
  }
  const picked = input.target.loot[input.die % input.target.loot.length];
  const money = Math.max(8, Math.min(35, picked.value + (input.die === 20 ? 10 : 0)));
  return {
    ok: true,
    criticalFail: false,
    die: input.die,
    total,
    dc,
    noiseDelta: 1,
    money,
    item: { name: picked.name, desc: picked.desc, owner: input.target.name, stolen: true },
    line: `骰点 ${input.die} ＋ 身法 ${input.skill} ＋ 气运 ${input.luck} ＋ 行装 ${gear} ＝ ${total} / 难度 ${dc} · 暗中得手，摸走「${picked.name}」与 ${money} 灵石！`,
  };
}

export function rollNightSedate(input: {
  skill: number;
  luck: number;
  bag: Record<string, number>;
  die: number;
  target: NightTargetProfile;
}): { ok: boolean; consumeItem: string; die: number; total: number; dc: number; noiseDelta: number; line: string } {
  const consumeItem = input.bag["迷香"] > 0 ? "迷香" : input.bag["配好的药"] > 0 ? "配好的药" : "";
  if (!consumeItem) throw Error("行囊里没有「迷香」或「配好的药」，先去回春堂配药。");
  const dc = 12 + input.target.alert;
  const bonus = input.skill + input.luck + (consumeItem === "迷香" ? 2 : 0);
  const total = input.die + bonus;
  const ok = input.die !== 1 && (input.die === 20 || total >= dc);
  return {
    ok,
    consumeItem,
    die: input.die,
    total,
    dc,
    noiseDelta: ok ? 1 : 2,
    line: ok
      ? `骰点 ${input.die} ＋ 药理/身法 ${bonus} ＝ ${total} / 难度 ${dc} · 借${consumeItem}得手，${input.target.name}陷入沉睡。`
      : `骰点 ${input.die} ＋ 药理/身法 ${bonus} ＝ ${total} / 难度 ${dc} · 药烟漏风，惊动了${input.target.name}！`,
  };
}

export function rollNightPluck(input: {
  mode: "tease" | "bold";
  skill: number;
  luck: number;
  noise: number;
  sedated: boolean;
  masked: boolean;
  affection: number;
  desire: number;
  die: number;
  target: NightTargetProfile;
}): {
  outcome: "stealth_success" | "romance" | "caught";
  criticalFail: boolean;
  die: number;
  total: number;
  dc: number;
  noiseDelta: number;
  keepsake: string;
  willReport: boolean;
  relationDelta: { affection: number; desire: number; trust: number; fear: number } | null;
  rumorAlias: string;
  line: string;
} {
  if (!input.target.adult) throw Error("此目标不可执行该操作。");
  const dc = Math.max(
    9,
    (input.mode === "bold" ? 15 : 12) + Math.min(5, input.noise) + input.target.alert + (input.sedated ? -4 : 0) - (input.masked ? 1 : 0),
  );
  const bonus = input.skill + input.luck;
  const total = input.die + bonus;
  const criticalFail = input.die === 1;
  const ok = !criticalFail && (input.die === 20 || total >= dc);

  if (ok) {
    const willReport = input.target.temper === "fierce" || (!input.target.married && input.target.temper === "calm");
    return {
      outcome: "stealth_success",
      criticalFail: false,
      die: input.die,
      total,
      dc,
      noiseDelta: input.mode === "bold" ? 2 : 1,
      keepsake: input.target.keepsake,
      willReport,
      relationDelta: input.sedated ? null : { affection: 0, desire: 3, trust: -1, fear: 2 },
      rumorAlias: "采花大盗",
      line: `骰点 ${input.die} ＋ 身法 ${bonus} ＝ ${total} / 难度 ${dc} · 趁${input.target.name}${input.sedated ? "迷睡" : "熟睡"}潜近${input.mode === "bold" ? "采花得手" : "轻挑留香"}，带走「${input.target.keepsake}」${willReport ? "（对方次日多半会暗中报官）" : "（爱惜名节，未必敢声张）"}。`,
    };
  }

  // 惊醒后若情感基础足够或性格易动情，且非暴力粗暴大失手 → 转为暗夜暧昧情缘
  const receptive = !criticalFail && (input.affection >= 45 || input.desire >= 30 || (input.target.temper === "flirty" && input.mode === "tease"));
  if (receptive) {
    return {
      outcome: "romance",
      criticalFail: false,
      die: input.die,
      total,
      dc,
      noiseDelta: 1,
      keepsake: input.target.keepsake,
      willReport: false,
      relationDelta: { affection: 3, desire: 6, trust: 1, fear: 0 },
      rumorAlias: "",
      line: `骰点 ${input.die} ＋ 身法 ${bonus} ＝ ${total} / 难度 ${dc} · ${input.target.name}醒来认出动静，却没有呼救，只压低声音将你留住，赠下「${input.target.keepsake}」——暗中情愫滋生！`,
    };
  }

  return {
    outcome: "caught",
    criticalFail,
    die: input.die,
    total,
    dc,
    noiseDelta: 4,
    keepsake: "",
    willReport: true,
    relationDelta: { affection: -6, desire: 0, trust: -10, fear: 12 },
    rumorAlias: "采花大盗",
    line: `骰点 ${input.die} ＋ 身法 ${bonus} ＝ ${total} / 难度 ${dc} · ${input.target.name}惊醒呼救！`,
  };
}

export function rollNightRummage(input: {
  skill: number;
  luck: number;
  noise: number;
  die: number;
  target: NightTargetProfile;
  place: string;
}): { ok: boolean; die: number; total: number; dc: number; noiseDelta: number; clue: string; item: string; line: string } {
  const dc = 11 + Math.min(5, input.noise) + Math.min(2, input.target.alert);
  const bonus = input.skill + input.luck;
  const total = input.die + bonus;
  const ok = input.die !== 1 && (input.die === 20 || total >= dc);
  if (!ok) {
    return {
      ok: false, die: input.die, total, dc, noiseDelta: 2, clue: "", item: "",
      line: `骰点 ${input.die} ＋ 身法 ${bonus} ＝ ${total} / 难度 ${dc} · 翻箱倒柜碰响木匣，没找到要紧物事。`,
    };
  }
  const clue = `在${input.place}翻出「${input.target.name}的私密书信」，可作公堂把柄或游说佐证。`;
  return {
    ok: true, die: input.die, total, dc, noiseDelta: 1, clue, item: "私密书信",
    line: `骰点 ${input.die} ＋ 身法 ${bonus} ＝ ${total} / 难度 ${dc} · 暗格得手，取得「私密书信」！`,
  };
}

export function createNightMark(input: { alias: string; message: string; place: string; day: number }): {
  alias: string;
  note: string;
  clue: string;
} {
  const alias = String(input.alias || "").trim().slice(0, 20) || "无名夜客";
  const message = String(input.message || "").trim().slice(0, 80) || `${alias}到此一游`;
  const note = `「${alias}」留字：${message}（${input.place}）`;
  return { alias, note, clue: `第${input.day}日 · 在${input.place}留下署名为「${alias}」的字条：${message}` };
}
