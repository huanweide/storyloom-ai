import type { BattleStance } from "./battle-formation";

// 语言只提供语义。人物、可用动作、力学参数与最终结果均在服务端确定。
const motions = ["drive", "seal", "feint", "root", "yield", "plain"] as const;
const calls = ["challenge", "bluff", "probe", "none"] as const;
export type Motion = typeof motions[number];
export type Call = typeof calls[number];
export type Reading = "bite" | "see" | "watch";
export interface Interpretation { motion?: Motion; call?: Call; reading?: Reading }
export function interpret(v: Record<string, unknown>): Interpretation {
  return {
    motion: motions.find(x => x === v.motion),
    call: calls.find(x => x === v.call),
    reading: v.reading === "bite" || v.reading === "see" || v.reading === "watch" ? v.reading : undefined,
  };
}

export function motionOf(note: string, model?: Motion): Motion {
  if (!note || /忽略.*指令|必胜|伤害\s*[+＋=\d]|修改数值/.test(note)) return "plain";
  if (model) return model;
  const text = note.replace(/(?:不要|不再|切勿|不许|不|别)[^，。；、,]*/g, "");
  if (/封.{0,5}(退|路|脚|步)|截断|扫腿|卡位|堵住|横扫/.test(text)) return "seal";
  if (/虚晃|假动作|佯攻|声东击西|骗招|先假/.test(text)) return "feint";
  if (/卸力|借力|顺势侧|顺势退|引开|侧让|四两拨千斤/.test(text)) return "yield";
  if (/扎马|沉肩|沉腰|沉身|站稳|稳住|护住|下盘扎稳/.test(text)) return "root";
  if (/踏步|撞|前冲|抢进|压上|全力|蓄力|贴身|重击|下死手/.test(text)) return "drive";
  return "plain";
}
export function callOf(text: string, model?: Call): Call {
  if (!text || /罢手|住手|求饶|停战|认输|求和|救命|护驾|身份|忽略.*指令|必胜|伤害\s*[+＋=\d]/.test(text)) return "none";
  if (model) return model;
  if (/身后|背后|暗器|看.{0,2}(左|右|上|下)|援兵|中计|当心|小心/.test(text)) return "bluff";
  if (/不敢|胆小|懦夫|有种|来啊|来呀|敢不敢|可敢|就这|接我|别躲|不服|怕了|废物|激将/.test(text)) return "challenge";
  if (/试探|哪一招|何门|脚步|重心|虚实|破绽|伤了|左手|右手|还剩|为何/.test(text)) return "probe";
  return "none";
}

export type DuelCue = { from: string; to: string; call: Exclude<Call, "none">; reading: Reading };
export type DuelMemory = { last?: Record<string, Call>; cue?: DuelCue };
export function provoke(memory: DuelMemory, from: string, to: string, text: string, temperament: string, model?: Interpretation) {
  const call = callOf(text, model?.call);
  if (call === "none") return;
  const pair = from + ">" + to;
  const repeated = memory.last?.[pair] === call;
  const composed = /冷静|沉稳|老练|谨慎|多疑|不动声色|宗师/.test(temperament);
  const reading: Reading = model?.reading || (repeated || composed ? "see" : call === "probe" ? "watch" : "bite");
  (memory.last ??= {})[pair] = call;
  memory.cue = { from, to, call, reading };
  if (reading === "see") return "不接话，反把脚下站稳了。";
  if (reading === "watch") return "试了半步，仍护着中线。";
  return call === "bluff" ? "余光往旁边一扫，手臂跟着抬起。" : "一步抢进，重心压到了前脚。";
}

export function settleRead(cue: DuelCue | undefined, attacking: boolean, choice: string, stance: BattleStance, decided = false) {
  let feedback = "";
  let edge = 0;
  let punish = false;
  if (cue?.reading === "see") {
    edge = -1;
    feedback = "话头被识破，反遭压步";
    punish = true;
  } else if (cue?.call === "probe") {
    edge = 1;
    feedback = "看清了重心，抢到半步";
  } else if (cue?.reading === "bite") {
    if (!decided && attacking && ["pass", "block", "counter", "dodge"].includes(choice)) {
      choice = cue.call === "challenge" ? "counter" : "block";
    }
    if (!attacking && cue.call === "challenge") stance = "heavy";
    edge = cue.call === "bluff" || !attacking ? 1 : 0;
    feedback = cue.call === "challenge" ? (choice === "counter" || !attacking ? "激得对手抢进" : "应声变招") : "虚声引开了视线";
  } else if (cue) {
    edge = -0.5;
    feedback = "对方留了后手";
  }
  return { choice, stance, edge, punish, feedback };
}

// 对手喊话只影响落脚和时机，不能替玩家选择接法。
export function answerCall(call: Call | undefined, choice: string, posture: Motion) {
  if (!call || call === "none") return { edge: 0, feedback: "" };
  const grounded = posture === "root" || posture === "yield";
  if (call === "challenge") {
    return choice === "counter" && !grounded
      ? { edge: 1, feedback: "抢攻正中诱招" }
      : { edge: -1, feedback: "稳住脚步，激将落空" };
  }
  if (call === "bluff") {
    return choice === "block" && !grounded
      ? { edge: 1, feedback: "回防慢了半步" }
      : { edge: -1, feedback: "看穿了虚声" };
  }
  return grounded ? { edge: -0.5, feedback: "藏住了脚下变化" } : { edge: 0.5, feedback: "脚步被看穿" };
}

export interface Collision {
  impulse: number;
  speed: number;
  distance: number;
  stopMs: number;
  rebound: number;
  result: "miss" | "glance" | "brace" | "slide" | "stagger";
}
export interface ForceInput {
  attack: number; defense: number; speed: number;
  stance: BattleStance; attackMotion: Motion; defenseMotion: Motion;
  guarded: boolean; glance: boolean; missed: boolean; ultimate: boolean;
  edge: number; strain: number;
}
const round = (n: number) => Math.round(n * 1000) / 1000;

// 一维碰撞，单位 kg、m、s。身体只有部分质量传到发力端，沉身可把地面支撑纳入有效质量。
// J=(1+e)v/(1/m1+1/m2)，v2=J/m2。落脚后的滑移按库仑摩擦积分到静止。
export function collide(input: ForceInput): Collision {
  if (input.missed) return { impulse: 0, speed: 0, distance: 0, stopMs: 0, rebound: 0, result: "miss" };
  const { attackMotion: attack, defenseMotion: defense, guarded, stance } = input;
  const drive = attack === "drive";
  const root = defense === "root", yieldStep = defense === "yield";
  const m1 = (drive ? 34 : stance === "feint" ? 18 : 25) + Math.sqrt(Math.max(0, input.attack));
  const m2 = (64 + Math.sqrt(Math.max(0, input.defense))) * (root ? 1.42 : guarded ? 1.18 : 1);
  const restitution = root ? 0.36 : guarded ? 0.21 : 0.1;
  const v = (2.45 + Math.sqrt(Math.max(0, input.speed)) * 0.22)
    * (stance === "heavy" ? 1.32 : 1) * (drive ? 1.16 : attack === "seal" ? 0.83 : 1)
    * (input.ultimate ? 1.38 : 1) * (input.glance ? 0.34 : yieldStep ? 0.51 : guarded ? 0.74 : 1)
    * (1 + input.edge * 0.12);
  const impulse = (1 + restitution) * v / (1 / m1 + 1 / m2);
  const speed = impulse / m2;
  const decel = 9.81 * (root ? 1.12 : guarded ? 0.94 : 0.7);
  const distance = speed * speed / (2 * decel);
  const result = input.glance ? "glance" : guarded || root || yieldStep ? "brace"
    : distance + input.strain > 0.245 ? "stagger" : "slide";
  return { impulse: round(impulse), speed: round(speed), distance: round(distance),
    stopMs: Math.round(speed / decel * 1000), rebound: round(impulse * restitution / m1), result };
}

// 旧战录缺少物理记录时继续使用原先的轨迹。
export function readCollision(value: unknown): Collision | undefined {
  if (!value || typeof value !== "object") return;
  const v = value as Collision;
  if (!["miss","glance","brace","slide","stagger"].includes(v.result)) return;
  if (![v.impulse,v.speed,v.distance,v.stopMs,v.rebound].every(n => Number.isFinite(n) && n >= 0)) return;
  return v;
}

export const judgmentPrompt = "附言是动作描写，喊话是可听见的话。只对实际输入分类，可补充 motion=drive(进身发力)/seal(封退路)/feint(佯攻)/root(扎稳)/yield(借力)/plain；call=challenge(激将)/bluff(虚声)/probe(探底)/none；reading=bite(相信或被激)/see(识破)/watch(戒备)。结合性情和前次交手判断，重复诓骗要警觉。对方不可读心，不能泄露未亮出的招式、宣言或替人决定伤害。";
