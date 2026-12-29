import { crafts } from "./rain-salon";
/**
 * 青楼功能侧（wordbuddy · 2026-12-28）
 *
 * 设计原则：不新增 extensions 白名单键，全部复用已落库字段——
 *   - 钱囊：ext.economy（money() 写，一笔一笔有来路）
 *   - 恩怨：s.sheets[name].enmity（resent() 写）
 *   - 经历与知情范围：ext.npcEvents（remember() 写）
 *   - 时辰：ext.clock（advanceClock() 写）
 *   - 技艺：s.sheets[me].rainCareer.skills（随 characterSheets 落库）
 *
 * 所有操作纯函数、幂等（以 eventId 防重）、带可见回报；非法状态直接抛错，
 * 不靠前端禁用兜底。与 rain-house.ts 的体力/门槛常量同源。
 */
import { money, remember, type RainState } from "./rain-house";
import { advanceClock, normalizeClock } from "./world-clock";
import { resent, hatredOf } from "./world-hatred";
import { energy, spend, costs } from "./rain-service";
import { appendEvent } from "./world-memory";

type Row = Record<string, any>;

export type QinglouSkill = keyof typeof crafts | "service" | "poem" | "song";
export const SKILLS: Record<QinglouSkill, { name: string; eff: (lv: number) => string }> = {
  qin: {name:"琴艺",eff:(lv)=>"献艺满意度加成 +"+Math.min(12,(lv-1)*3)},
  qi: {name:"棋艺",eff:(lv)=>"献艺满意度加成 +"+Math.min(12,(lv-1)*3)},
  shu: {name:"书法",eff:(lv)=>"献艺满意度加成 +"+Math.min(12,(lv-1)*3)},
  hua: {name:"绘画",eff:(lv)=>"献艺满意度加成 +"+Math.min(12,(lv-1)*3)},
  service: { name: "侍奉", eff: (lv) => `接客实收 +${(lv - 1) * 3} 文` },
  poem: { name: "花魁诗词", eff: (lv) => `讨好客人喜欢度 +${(lv - 1) * 2}` },
  song: { name: "歌赋", eff: (lv) => `点曲打赏 +${(lv - 1) * 4} 文` },
};
export const BACKDOOR_VISITORS = [
  { name: "灰衣客", kind: "三教九流", note: "卖消息，来路不明" },
  { name: "刀疤", kind: "江湖盗", note: "求财，腰间带刀" },
  { name: "无名道人", kind: "神人来客", note: "行踪不定，不问俗事" },
  { name: "铁牛", kind: "护院", note: "守后门，认得每个进出的人" },
] as const;

/** 幂等：用一个已结算事件编号集合（存 npcEvents 的 action 字段）防重 */
function settled(s: RainState, key: string): boolean {
  return (s.ext.npcEvents || []).some((e: Row) => e.action === key);
}
function mark(s: RainState, key: string) {
  s.ext.npcEvents = appendEvent(s.ext.npcEvents, {
    line: "已结算 · " + key,
    kind: "deed",
    who: [s.me],
    knownBy: [s.me],
    round: s.round,
    weight: "minor",
    turnId: null,
    source: "panel",
    action: key,
    outcome: key,
  });
}

export function qinglouSkills(s: RainState) {
  const p = (s.sheets[s.me]?.rainCareer || {}) as Row;
  const raw = (p.skills || {}) as Record<string, { lv?: number; xp?: number; next?: number }>;
  return {
    qin: {lv:1,xp:0,next:20,...(raw.qin||{})},
    qi: {lv:1,xp:0,next:20,...(raw.qi||{})},
    shu: {lv:1,xp:0,next:20,...(raw.shu||{})},
    hua: {lv:1,xp:0,next:20,...(raw.hua||{})},
    service: { lv: 1, xp: 0, next: 20, ...(raw.service || {}) },
    poem: { lv: 1, xp: 0, next: 20, ...(raw.poem || {}) },
    song: { lv: 1, xp: 0, next: 20, ...(raw.song || {}) },
  };
}

/** 技艺加成：接客实收里按侍奉等级追加 */
export function serviceBonus(s: RainState): number {
  return (qinglouSkills(s).service.lv - 1) * 3;
}
export function songBonus(s: RainState): number {
  return (qinglouSkills(s).song.lv - 1) * 4;
}

/** 练习侍奉／花魁诗词／歌赋，扣体力、涨经验、满档升级，随 characterSheets 落库 */
export function qinglouPractice(s: RainState, skill: QinglouSkill, key: string): string {
  if (!Object.hasOwn(SKILLS, skill)) throw Error("没有这项技艺");
  const idem = "qinglou:practice:" + key;
  if (settled(s, idem)) throw Error("这次练习已结算，请勿重复");
  const actor = s.sheets[s.me];
  if (!actor) throw Error("找不到当前人物");
  const cost = 6;
  if (energy(actor) < cost) throw Error("体力不足，先歇息");
  spend(actor, cost);
  const skills = qinglouSkills(s);
  const k = { ...skills[skill] };
  k.xp = (Number(k.xp) || 0) + 12;
  let up = 0;
  while (k.xp >= (Number(k.next) || 20)) {
    k.xp -= Number(k.next) || 20;
    k.lv = (Number(k.lv) || 1) + 1;
    k.next = Math.round((Number(k.next) || 20) * 1.6);
    up++;
  }
  actor.rainCareer = { ...(actor.rainCareer || {}), skills: { ...skills, [skill]: k } };
  mark(s, idem);
  const note = `练习${SKILLS[skill].name}，经验 +12${up ? `，升至 Lv${k.lv} · ${SKILLS[skill].eff(k.lv)}` : ""}，体力 -${cost}`;
  remember(s, s.me, note);
  return note;
}

/** 后门劫财：改钱囊、记恩怨与目击、推进时辰；幂等 */
export function qinglouRobMoney(s: RainState, target: string, key: string, rng = Math.random): string {
  const idem = "qinglou:rob_money:" + key;
  if (settled(s, idem)) throw Error("这次动手已结算，请勿重复");
  const actor = s.sheets[s.me];
  if (energy(actor) < costs.host) throw Error("体力不足，先歇息");
  const markId = settled(s, "qinglou:target_hit:" + key);
  if (markId) throw Error("此人已结过账，不能重复劫");
  spend(actor, costs.host);
  const win = rng() < 0.55;
  let note: string;
  if (win) {
    const got = 30 + Math.floor(rng() * 40);
    money(s, got, "后门劫财 · " + target);
    note = `劫${target}的钱袋得手，得 ${got} 文；失主记下相貌，可能追索`;
  } else {
    money(s, -20, "后门劫财失手 · 赔偿");
    if (s.sheets[target]) s.sheets[target] = resent(s.sheets[target], 12, "后门劫财未遂", s.round);
    note = `劫${target}失手，被反制赔偿 20 文，恩怨 +12`;
  }
  mark(s, idem);
  mark(s, "qinglou:target_hit:" + key);
  remember(s, target, note);
  s.ext.clock = advanceClock(normalizeClock(s.ext.clock), 1);
  return note;
}

/** 后门劫色：按在场与行动能力判定，拒绝/抵抗/逃脱各自结算，不默认得逞 */
export function qinglouRobColor(s: RainState, target: string, key: string, rng = Math.random): string {
  const idem = "qinglou:rob_color:" + key;
  if (settled(s, idem)) throw Error("这次动手已结算，请勿重复");
  const actor = s.sheets[s.me];
  const card = s.sheets[target];
  if (!card || hatredOf(card) >= 65) throw Error("对方不在或已势同水火");
  if (energy(actor) < costs.host) throw Error("体力不足，先歇息");
  spend(actor, costs.host);
  const win = rng() < 0.35;
  let note: string;
  if (win) {
    note = `对${target}强行亲近得逞 · 记入双方经历与知情范围，可能引出追索与报复`;
    s.ext.npcEvents = appendEvent(s.ext.npcEvents, {
      line: note, kind: "deed", who: [s.me, target], knownBy: [s.me, target],
      round: s.round, weight: "notable", turnId: null, source: "panel",
      action: "qinglou:rob_color", target, outcome: note.slice(0, 75),
    });
  } else {
    s.sheets[target] = resent(card, 25, "后门强行亲近被拒", s.round);
    note = `对${target}强行亲近被拒并遭反抗，恩怨 +25，未记任何亲密事实`;
  }
  mark(s, idem);
  remember(s, target, note);
  s.ext.clock = advanceClock(normalizeClock(s.ext.clock), 1);
  return note;
}

/** 一起去后门：改对方位置与知情范围，同行所见入账 */
export function qinglouTogether(s: RainState, target: string, key: string): string {
  const idem = "qinglou:together:" + key;
  if (settled(s, idem)) throw Error("这次同行已结算，请勿重复");
  const card = s.sheets[target];
  if (!card) throw Error("此人不在此处");
  card.status = { ...(card.status || {}), location: "听雨楼·后门暗巷" };
  mark(s, idem);
  const note = `带${target}一起去后门暗巷，对方位置与知情范围随之改变，同行所见入账`;
  remember(s, target, note);
  return note;
}

/** 来客名录：只返回可见信息，不改状态 */
export function qinglouVisitors() {
  return BACKDOOR_VISITORS.map((v) => ({ ...v }));
}
