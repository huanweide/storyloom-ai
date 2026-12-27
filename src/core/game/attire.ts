/**
 * 衣装与可见性（v3.45.0 P3）—— 纯函数，没有 IO。
 *
 * 斯瑞：「装备界面像网游纸娃娃，点衣服塞入肛塞」「没穿内裤被长裙盖着就没人看见，
 *   除非从下往上看、用手掀起来、或发生了突然情况」「可以逐件扒她的衣服」。
 *
 * 模型：
 *   - 每个角色身上有一套「衣装」AttireState，存在人物卡 sheet.attire。
 *   - 槽位（从外到里）：外袍 → 上衫 → 下裳 → 里衣 → 内裤（+ 腿袜/鞋袜/配饰/手持）。
 *     每个槽位一件，状态：worn 穿着 / loose 松了松 / half 半褪 / off 已脱（进 offList）。
 *   - 体内物 Insertable：塞进体内的东西（后入/前入/口中）。由 UI 塞入或取出，也会写进事件。
 *   - 可见性：不在提示词里报数字，直接把「现在的衣装状态 + 可见性解释」注入正文模型，
 *     让叙事自己判断「谁看得见什么」——外袍脱了露出里衣，里衣也脱了才算袒露；
 *     被挡住的部位外人不知道，掀开、弯腰、意外都由故事说了算。
 */

import type { WillingnessLevel } from "./willingness";
import { recognitionRule, refusalTemperRule } from "./interaction-context";
// v3.110.0：痕迹的等级 / 合并 / 本人意识 / 旁人可见性（纯函数；与 mark-heal 的互相引用只在运行时调用，不影响初始化）
import { MARKS_CONTEXT_RULES } from "./mark-context-rules";
import { markDetails, marksContextLines } from "./mark-heal";

import {memoryContext,type WearMemory,type WearPiece,pieceId} from "./wear-memory";
export type AttireSlot =
  | "armor"    // 甲胄（v3.47.0：最外层，可穿甲）
  | "outer"    // 外袍大氅
  | "top"      // 上衫束袖
  | "bottom"   // 下裳长裙
  | "intimate" // 里衣肚兜
  | "underwear"// 内裤亵裤
  | "hosiery"  // 腿袜吊袜
  | "shoes"    // 鞋袜绣鞋
  | "accessory"// 配饰环佩
  | "held";    // 手持兵刃

export const ATTIRE_SLOTS: Array<{ id: AttireSlot; label: string; layer: number }> = [
  { id: "armor", label: "甲胄", layer: 4 },
  { id: "outer", label: "外袍", layer: 3 },
  { id: "top", label: "上衫", layer: 2 },
  { id: "bottom", label: "下裳", layer: 2 },
  { id: "intimate", label: "里衣", layer: 1 },
  { id: "underwear", label: "内裤", layer: 1 },
  { id: "hosiery", label: "腿袜", layer: 1 },
  { id: "shoes", label: "鞋袜", layer: 0 },
  { id: "accessory", label: "配饰", layer: 0 },
  { id: "held", label: "手持", layer: 0 },
];

export const ATTIRE_SLOT_IDS = ATTIRE_SLOTS.map((s) => s.id);

export function slotLabel(id: string): string {
  return ATTIRE_SLOTS.find((s) => s.id === id)?.label || id;
}

/** 默认穿着（没有存档时人人有这套） */
export const DEFAULT_WORN: Record<AttireSlot, string> = {
  armor: "",
  outer: "素色外袍",
  top: "月白束袖上衣",
  bottom: "同色下裙",
  intimate: "素布里衣",
  underwear: "素白亵裤",
  hosiery: "",
  shoes: "绣鞋",
  accessory: "",
  held: "",
};

export type AttireStateV = "worn" | "loose" | "half" | "off";

export const ATTIRE_STATE_LABEL: Record<AttireStateV, string> = {
  worn: "穿着",
  loose: "松了松",
  half: "半褪",
  off: "已脱",
};

/** 每种状态在纸娃娃上的视觉代码（1 完整 → 0 空） */
export function stateVisual(state: AttireStateV): number {
  switch (state) {
    case "worn": return 3;
    case "loose": return 2;
    case "half": return 1;
    case "off": return 0;
  }
}

export interface AttireWorn {
  itemId?:string;
  slot: AttireSlot;
  name: string;
  state: AttireStateV;
}

export interface AttireInsertable {
  name: string;
  where: "rear" | "front" | "mouth";
  at: number;
  /** 可选：多节拉珠当前在体内的节数（1–5） */
  depth?: number;
}

export const INSERT_WHERE_LABEL: Record<AttireInsertable["where"], string> = {
  rear: "后穴",
  front: "前穴",
  mouth: "口中",
};

// ─── v3.48.0：全身玩法 —— 姿态 · 束缚 · 痕迹（都记在同一份 attire 上，跨场景持久） ───

/** 全身姿态：站/跪/跪伏/弯腰/坐/躺/张腿/抬腿/反剪双手 */
export const ATTIRE_POSES = ["stand", "kneel", "prostrate", "bend", "sit", "lie", "spread", "legsUp", "armsBack"] as const;
export type AttirePose = (typeof ATTIRE_POSES)[number];
export const ATTIRE_POSE_LABEL: Record<AttirePose, string> = {
  stand: "站好",
  kneel: "跪着",
  prostrate: "跪伏叩首",
  bend: "弯腰翘起",
  sit: "坐着",
  lie: "仰躺着",
  spread: "双腿大张",
  legsUp: "抬起双腿",
  armsBack: "双手反剪在背后",
};

/** 束缚：绳缚、绑缚、缚手脚、蒙眼、项圈、牵绳、悬吊、分腿器、口球 */
export const ATTIRE_RESTRAINTS = ["rope", "bound", "wrist", "ankle", "blindfold", "collar", "leash", "suspension", "spreader", "gag"] as const;
export type AttireRestraint = (typeof ATTIRE_RESTRAINTS)[number];
export const ATTIRE_RESTRAINT_LABEL: Record<AttireRestraint, string> = {
  rope: "龟甲缚",
  bound: "五花大绑",
  wrist: "缚住手腕",
  ankle: "缚住脚踝",
  blindfold: "蒙着眼",
  collar: "戴着项圈",
  leash: "拴着牵绳",
  suspension: "悬吊起来",
  spreader: "架着分腿器",
  gag: "口里含着口球",
};

/** 痕迹等级：轻 → 中 → 重（v3.110.0，自然恢复按「节」计，最重三节内消退） */
export type MarkGrade = "light" | "mid" | "heavy";

/** 身上留下的痕迹（掌印、绳痕、蜡痕、墨字……） */
export type MarkPoint=[number,number,number];
export function markPoint(raw:unknown):MarkPoint|undefined{
  if(!Array.isArray(raw)||raw.length!==3||!raw.every(Number.isFinite))return;
  const [x,y,z]=raw;
  if(Math.abs(x)>.88||y<-.12||y>1.95||Math.abs(z)>.45)return;
  return [x,y,z];
}
export interface AttireMark {
  point?:MarkPoint;
  /** 同一部位最近的实际落点；状态栏仍按部位合并。 */
  traces?:MarkPoint[];
  label: string;
  at: number;
  /** v3.110.0 痕迹种类（掌印 / 鞭痕 / 蜡痕 / 齿印 / 绳痕 / 墨字 …）；老档缺省时从 label 解析 */
  kind?: string;
  /** 部位（左臀 / 右臀 / 臀 / 胸 / 背 / 腿 / 足 …）；缺省时按种类取默认部位 */
  part?: string;
  /** 等级 */
  grade?: MarkGrade;
  /** 已自然流逝的「节」数 */
  age?: number;
  /** 同一处同类痕迹叠了几次（轻→中→重） */
  count?: number;
  /** 上次结算时的节号（章节 index）——用来算又过了几节 */
  sec?: number;
}
export const ATTIRE_MARK_MAX = 24;

/**
 * 痕迹自然淡去时限（默认 3 日 = 259,200,000ms）。
 * 掌印/鞭痕/蜡痕/齿印/墨字这类浅痕会随日久消退，疤痕可消失；
 * 只有真实毫秒时间戳（>1e12，非老档/测试里的 at:1、at:3 哨兵值）才参与淡去。
 */
export const MARK_FADE_MS = 3 * 24 * 60 * 60 * 1000;
const REAL_TS_MIN = 1e12;

/** 纯函数：按当前时间淡去超时痕迹；sever / cripple 类永久伤不消退。 */
export function fadeAttireMarks(
  attire: unknown,
  nowMs: number = Date.now(),
  maxAgeMs: number = MARK_FADE_MS,
): AttireState {
  const ta = normalizeAttire(attire);
  if (!ta.marks?.length && !ta.wounds?.length) return ta;
  const alive = (at: number) => !(at > REAL_TS_MIN && nowMs - at > maxAgeMs);
  const out: AttireState = { ...ta };
  if (ta.marks?.length) {
    const kept = ta.marks.filter((m) => alive(m.at));
    if (kept.length) out.marks = kept; else delete out.marks;
  }
  if (ta.wounds?.length) {
    const kept = ta.wounds.filter((w) => w.kind === "sever" || w.kind === "cripple" || alive(w.at));
    if (kept.length) out.wounds = kept; else delete out.wounds;
  }
  return out;
}

/** v3.54.0：身上的伤（废手废脚/砍手砍脚/折断/贯穿…）——由「攻击模式」落下，和叙事记忆同在人物卡上 */
export interface AttireWound {
  id: string;
  /** 部位 id：leftHand/rightHand/leftFoot/rightFoot/leftArm/rightArm/leftLeg/rightLeg */
  part: string;
  partLabel: string;
  /** 手法名（废掉/砍下/折断/贯穿…或玩家自定义） */
  method: string;
  kind: "cripple" | "sever" | "break" | "pierce" | "other";
  at: number;
}
export const ATTIRE_WOUND_MAX = 16;

export interface AttireState {
  memory?:WearMemory;
  pieces?:WearPiece[];
  sockLayers?:AttireWorn[];
  offIds?:Partial<Record<AttireSlot,string>>;
  presets?:{name:string;ids:string[]}[];
  worn: Partial<Record<AttireSlot, AttireWorn>>;
  off: Partial<Record<AttireSlot, string>>;
  insertables: AttireInsertable[];
  /** v3.48.0：全身姿态（缺省=站好） */
  pose?: AttirePose;
  /** v3.48.0：身上的束缚 */
  restraints?: AttireRestraint[];
  /** v3.48.0：身上的痕迹（v3.110.0 起带等级 / 部位 / 已过节数） */
  marks?: AttireMark[];
  /** v3.110.0：已按正文语义结算过痕迹治疗的轮次（防止同一段正文重复结算） */
  marksStoryRound?: number;
  /** v3.54.0：身上的伤（攻击模式落下） */
  wounds?: AttireWound[];
}

export const ATTIRE_INSERTABLE_MAX = 6;
export const ATTIRE_OFF_MAX = 12;

export function defaultAttire(): AttireState {
  const worn: Partial<Record<AttireSlot, AttireWorn>> = {};
  for (const [slot, name] of Object.entries(DEFAULT_WORN) as Array<[AttireSlot, string]>) {
    if (name) worn[slot] = { slot, name, state: "worn" };
  }
  return { worn, off: {}, insertables: [] };
}

function normName(v: unknown, max = 24): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/** 旧默认/旧存档里的别名衣裳 → 衣柜库现名（v3.48.0：初始穿着的那几件都要能在衣橱里找回来） */
const LEGACY_CLOTH_ALIAS: Record<string, string> = {
  "亵裤": "素白亵裤",
  "同色长裙": "同色下裙",
  "月白罗裙": "月白罗衫",
  "素色中衣": "月白束袖上衣",
  "丝袜": "白绫袜",
};
function aliasCloth(n: string): string {
  return LEGACY_CLOTH_ALIAS[n] || n;
}

export function normalizeAttire(raw: unknown): AttireState {
  const out: AttireState = { worn: {}, off: {}, insertables: [] };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return defaultAttire();
  const o = raw as Record<string, unknown>;
  const extra=o as unknown as AttireState;
  if(Array.isArray(extra.memory?.events))out.memory={events:extra.memory.events.filter(t=>t&&Array.isArray(t.knownBy))};
  if(extra.offIds)out.offIds={...extra.offIds};
  if(Array.isArray(extra.pieces))out.pieces=extra.pieces.filter(x=>x?.itemId&&ATTIRE_SLOT_IDS.includes(x.slot));
  if(Array.isArray(extra.presets))out.presets=extra.presets.filter(x=>x?.name&&Array.isArray(x.ids));
  if(Array.isArray(extra.sockLayers))out.sockLayers=extra.sockLayers.filter(x=>x?.itemId&&x.slot==="hosiery"&&x.state!=="off");
  const wornSrc = (o.worn && typeof o.worn === "object" && !Array.isArray(o.worn) ? o.worn : {}) as Record<string, unknown>;
  const offSrc = (o.off && typeof o.off === "object" && !Array.isArray(o.off) ? o.off : {}) as Record<string, unknown>;
  for (const slot of ATTIRE_SLOT_IDS) {
    const w = wornSrc[slot];
    if (w && typeof w === "object") {
      const wo = w as Record<string, unknown>;
      const name = aliasCloth(normName(wo.name) || DEFAULT_WORN[slot]);
      const stRaw = String(wo.state || "worn");
      const state: AttireStateV = stRaw === "loose" || stRaw === "half" || stRaw === "off" ? stRaw : "worn";
      if (state === "off") {
        out.off[slot] = name;
        if(typeof wo.itemId==="string")out.offIds={...out.offIds,[slot]:wo.itemId};
      } else {
        out.worn[slot] = { slot, name, state,...(typeof wo.itemId==="string"?{itemId:wo.itemId}:{}) };
      }
    }
    const offName = aliasCloth(normName(offSrc[slot]));
    if (offName && !out.off[slot]) out.off[slot] = offName;
  }
  const insSrc = Array.isArray(o.insertables) ? o.insertables : [];
  for (const it of insSrc) {
    if (!it || typeof it !== "object") continue;
    const io = it as Record<string, unknown>;
    const name = normName(io.name);
    const whereRaw = String(io.where || "");
    const where = whereRaw === "rear" || whereRaw === "front" || whereRaw === "mouth" ? whereRaw : null;
    if (name && where) {
      const rawDepth = Number(io.depth);
      const depth = Number.isFinite(rawDepth) && rawDepth > 0 ? Math.max(1, Math.min(5, Math.round(rawDepth))) : undefined;
      out.insertables.push({ name, where, at: Number(io.at) || 0, ...(depth != null ? { depth } : {}) });
    }
    if (out.insertables.length >= ATTIRE_INSERTABLE_MAX) break;
  }
  // v3.48.0：姿态 / 束缚 / 痕迹 也要在 normalize 里活下来（别像当年 spouse 那样一落库就被剥掉）
  const poseRaw = String(o.pose || "");
  if ((ATTIRE_POSES as readonly string[]).includes(poseRaw)) out.pose = poseRaw as AttirePose;
  const rsSrc = Array.isArray(o.restraints) ? o.restraints : [];
  const rsOut: AttireRestraint[] = [];
  for (const r of rsSrc) {
    const id = String(r || "");
    if ((ATTIRE_RESTRAINTS as readonly string[]).includes(id) && !rsOut.includes(id as AttireRestraint)) {
      rsOut.push(id as AttireRestraint);
    }
  }
  if (rsOut.length) out.restraints = rsOut;
  const mkSrc = Array.isArray(o.marks) ? o.marks : [];
  const mkOut: AttireMark[] = [];
  for (const m of mkSrc) {
    if (!m || typeof m !== "object") continue;
    const mo = m as Record<string, unknown>;
    const label = normName(mo.label);
    if (label) {
      const mk: AttireMark = { label, at: Number(mo.at) || 0 };
      const point=markPoint(mo.point);
      if(point) mk.point=point;
      if(Array.isArray(mo.traces)){
        const points=mo.traces.slice(-8).map(markPoint).filter((v):v is MarkPoint=>!!v);
        if(points.length)mk.traces=points;
      }
      // v3.110.0：等级 / 部位 / 种类 / 已过节数 / 叠加次数 / 节号 都要活下来（别一落库就被剥掉）
      const kind = normName(mo.kind);
      const part = normName(mo.part);
      if (kind) mk.kind = kind.slice(0, 12);
      if (part) mk.part = part.slice(0, 12);
      const g = String(mo.grade || "");
      if (g === "light" || g === "mid" || g === "heavy") mk.grade = g;
      const age = Number(mo.age);
      if (Number.isFinite(age) && age > 0) mk.age = Math.min(99, Math.floor(age));
      const cnt = Number(mo.count);
      if (Number.isFinite(cnt) && cnt > 1) mk.count = Math.min(999, Math.floor(cnt));
      const sec = Number(mo.sec);
      if (Number.isFinite(sec) && sec >= 0) mk.sec = Math.floor(sec);
      mkOut.push(mk);
    }
    if (mkOut.length >= ATTIRE_MARK_MAX) break;
  }
  if (mkOut.length) out.marks = mkOut;
  // v3.110.0：语义治疗结算到哪一轮（防重复结算）
  {
    const msr = Number(o.marksStoryRound);
    if (Number.isFinite(msr) && msr > 0) out.marksStoryRound = Math.floor(msr);
  }
  // v3.54.0：伤也要活下来
  const wdSrc = Array.isArray(o.wounds) ? o.wounds : [];
  const wdOut: AttireWound[] = [];
  const KINDS = ["cripple", "sever", "break", "pierce", "other"];
  for (const w of wdSrc) {
    if (!w || typeof w !== "object") continue;
    const wo = w as Record<string, unknown>;
    const partLabel = normName(wo.partLabel) || normName(wo.part);
    const method = normName(wo.method);
    if (!partLabel || !method) continue;
    const kindRaw = String(wo.kind || "other");
    wdOut.push({
      id: normName(wo.id) || `w${wdOut.length + 1}`,
      part: normName(wo.part) || "body",
      partLabel,
      method,
      kind: (KINDS.includes(kindRaw) ? kindRaw : "other") as AttireWound["kind"],
      at: Number(wo.at) || 0,
    });
    if (wdOut.length >= ATTIRE_WOUND_MAX) break;
  }
  if (wdOut.length) out.wounds = wdOut;
  return out;
}

/** 衣装对象的浅拷贝（连带 v3.48.0 的 pose/restraints/marks 一起带上——否则任何一次穿脱都会把它们冲掉） */
function copyAttire(a: AttireState): AttireState {
  return {
    ...a,
    worn: { ...a.worn },
    off: { ...a.off },
    insertables: [...a.insertables],
    ...(a.restraints ? { restraints: [...a.restraints] } : {}),
    ...(a.marks ? { marks: a.marks.map((m) => ({ ...m })) } : {}),
    ...(a.wounds ? { wounds: a.wounds.map((w) => ({ ...w })) } : {}),
  };
}

export function attireOfSheet(sheet: unknown): AttireState {
  const s = (sheet && typeof sheet === "object" && !Array.isArray(sheet) ? sheet : {}) as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(s, "attire")) return defaultAttire();
  return normalizeAttire(s.attire);
}

/** 穿上/换上：off 里有的先回收，否则新建 */
export function wearItem(attire: AttireState, slot: AttireSlot, name: string,itemId?:string): AttireState {
  const next: AttireState = copyAttire(attire);
  const cleanName = name.trim().slice(0, 24) || DEFAULT_WORN[slot] || slotLabel(slot);
  const fromOff = next.off[slot];
  delete next.off[slot];
  const cur=attire.worn[slot];
  const id=itemId||(fromOff===cleanName?attire.offIds?.[slot]:undefined)||(cur?.name===cleanName?cur.itemId:undefined)||attire.pieces?.find(x=>x.slot===slot&&x.name===cleanName)?.itemId;
  if(slot==="hosiery"&&cleanName!==(fromOff||cur?.name))delete next.sockLayers;
  if(id&&!next.pieces?.some(x=>x.itemId===id))next.pieces=[...next.pieces??[],{itemId:id,slot,name:cleanName}];
  next.worn[slot] = { slot, name: cleanName, state: "worn",...(id?{itemId:id}:{}) };
  return next;
}

/** 脱下：进 off；手持/配饰同样处理 */
export function removeSlot(attire: AttireState, slot: AttireSlot): AttireState {
  const next: AttireState = copyAttire(attire);
  const cur = next.worn[slot];
  if (!cur) return next;
  if(cur.itemId)next.offIds={...next.offIds,[slot]:pieceId(cur)};
  else if(next.offIds?.[slot]){next.offIds={...next.offIds};delete next.offIds[slot]}
  delete next.worn[slot];
  const offNames = Object.values(next.off).filter(Boolean).length;
  if (offNames < ATTIRE_OFF_MAX) next.off[slot] = cur.name;
  return next;
}

/** 调整状态：worn/loose/half；off 等价 removeSlot */
export function setSlotState(attire: AttireState, slot: AttireSlot, state: AttireStateV): AttireState {
  if (state === "off") return removeSlot(attire, slot);
  const next: AttireState = copyAttire(attire);
  const cur = next.worn[slot];
  if (!cur) return next;
  next.worn[slot] = { ...cur, state };
  return next;
}

export function insertItem(attire: AttireState, name: string, where: AttireInsertable["where"]): AttireState {
  const clean = name.trim().slice(0, 24);
  if (!clean) return attire;
  const next: AttireState = copyAttire(attire);
  next.insertables = next.insertables.filter((i) => i.where !== where || i.name !== clean);
  next.insertables.push({ name: clean, where, at: Date.now() });
  if (next.insertables.length > ATTIRE_INSERTABLE_MAX) {
    next.insertables = next.insertables.slice(-ATTIRE_INSERTABLE_MAX);
  }
  return next;
}

export function pulloutItem(attire: AttireState, where ?: AttireInsertable["where"], name ?: string): AttireState {
  const next: AttireState = copyAttire(attire);
  next.insertables = next.insertables.filter((i) => {
    if (where && i.where !== where) return true;
    if (name && i.name !== name.trim().slice(0, 24)) return true;
    return false;
  });
  return next;
}

export function hasInsertable(attire: AttireState, where ?: AttireInsertable["where"]): boolean {
  return where ? attire.insertables.some((i) => i.where === where) : attire.insertables.length > 0;
}

// ─── 可见性 → 提示词 ─────────────────────────────────────────────────────

/** 一行：外袍·已脱 / 里衣·半褪 / 体内·后穴塞着玉塞 */
export function slotLine(w: AttireWorn | undefined, slot: AttireSlot): string {
  if (!w) {
    const off = slotLabel(slot);
    return `${off}：已脱`;
  }
  const st = ATTIRE_STATE_LABEL[w.state];
  return `${slotLabel(slot)}「${w.name}」：${st}`;
}

/**
 * 给正文模型的可见性段：只写给「在场可见」的人。
 * 附可读的遮挡规则，让叙事自己判断谁看见了什么。
 */
export function attireContextLine(name: string, attire: AttireState, pronoun?: string): string {
  const ta = fadeAttireMarks(attire);
  const lines: string[] = [];
  for (const slot of ATTIRE_SLOT_IDS) {
    const w = ta.worn[slot];
    if (w) {
      lines.push(slotLine(w, slot));
    } else if (ta.off[slot]) {
      lines.push(`${slotLabel(slot)}：已脱（${ta.off[slot]}）`);
    }
  }
  const ins = ta.insertables.map((i) => `${INSERT_WHERE_LABEL[i.where]}塞着「${i.name}」`);
  const body = lines.length ? lines.join("；") : "（未记录，按常理穿着）";
  const parts = [`- ${name}：${body}`];
  if (ins.length) parts.push(`　· 体内：${ins.join("，")}。`);
  if (ta.pose && ta.pose !== "stand") parts.push(`　· 姿态：${ATTIRE_POSE_LABEL[ta.pose]}`);
  if (ta.restraints?.length) parts.push(`　· 束缚：${ta.restraints.map((r) => ATTIRE_RESTRAINT_LABEL[r]).join("、")}`);
  // v3.110.0：痕迹带等级、带本人意识与旁人可见性（由 mark-heal 统一出文本）
  if (ta.marks?.length) {
    parts.push(`　· 身上痕迹（分级 · 本人清清楚楚 · 旁人只看得见露出来的部位；被衣料严实遮住的旁人看不见、也不知道疼）：`);
    for (const line of marksContextLines(name, ta)) parts.push(`　　${line}`);
  }
  if (ta.wounds?.length) parts.push(`　· 伤：${ta.wounds.map((w) => `${w.method}${w.partLabel}`).join("、")}（写实带着，别当没发生）`);
  return parts.join("\n");
}

export const ATTIRE_CONTEXT_RULES = [
  "【衣着与可见性 · 按真实遮挡来写】",
  "外袍、上衫、下裳严实穿着时，里面穿的里衣与亵裤旁人绝对看不见，也绝不要强行贴「你其实很暴露」的标签。",
  "外层脱了、半褪或明确透明薄纱时才看得见里层；被衣物挡着的部位与体内物，只有当事人知道（除非被人掀起/扒下/意外走光）。",
  "衣物被改动时，正文要写出是谁、怎么动的（解、褪、撕、扯）；脱下的东西去向合理（丢在一旁/攥在手里）。",
  "【姿态 · 束缚 · 痕迹 · 必须当真】上面若写着某人的姿态、束缚或外显痕迹，那是真实状态：挣不挣得脱、能不能动、说不说得话都按这些来写。",
  "【强弱与尊严边界】未被制服、未囚禁、未得亲密允准时，神君/魔尊/剑尊/妖王等高境界强者绝不容旁人随便宽衣解带；强行下手会当场触发对方的威压、躲避或震怒。",
  "【大人物离场自理】有身份、要脸面的 NPC 若在私密场合被弄乱或少穿衣物，只要没有被囚禁/束缚/明令不许穿，离开去见人时默认自己整好外袍衣冠。",
  MARKS_CONTEXT_RULES,
].join("\n");

export interface AttireBoardInput {
  /** 在场人物 → 衣装 */
  present: Array<{ name: string; attire: AttireState }>;
}

export function buildAttireContext(input: AttireBoardInput): string {
  if (!input.present.length) return "";
  const lines = input.present.flatMap(p=>[attireContextLine(p.name,p.attire),memoryContext(p.name,p.attire)].filter(Boolean));
  return [
    "【此刻身上的衣着】",
    ...lines,
    "",
    ATTIRE_CONTEXT_RULES,
  ].join("\n");
}

/**
 * v3.83：把此刻会持续存在的状态压成事件 effects 快照（姿态/束缚/痕迹/体内物）。
 * 供 main prompt 的待消费事件板、面板推演历史与后续接口共读，确保塞入物、分腿器等不是一次性气泡。
 */
export function attireContinuitySnapshot(attire: AttireState | null | undefined): {
  insertables?: string[];
  restraints?: string[];
  marks?: string[];
  pose?: string;
} {
  const ta = fadeAttireMarks(attire);
  return {
    ...(ta.insertables.length ? { insertables: ta.insertables.map((i) => `${INSERT_WHERE_LABEL[i.where]}：${i.name}`) } : {}),
    ...(ta.restraints?.length ? { restraints: ta.restraints.map((r) => ATTIRE_RESTRAINT_LABEL[r]) } : {}),
    ...(ta.marks?.length ? { marks: markDetails(ta).map((d) => d.text) } : {}),
    ...(ta.pose ? { pose: ta.pose } : {}),
  };
}

// ─── v2 · 权限门控：不俘获、无关系，只能看着 ─────────────────────────────
// 斯瑞规则：「不俘获不能对别人衣装怎么样，顶多只能看着」「自己也可进行」。

export type AttirePermission = "look" | "adjust" | "full";

export const ATTIRE_PERMISSION_LABEL: Record<AttirePermission, string> = {
  look: "只能看",
  adjust: "可整理",
  full: "可处置",
};

export interface AttirePermissionInput {
  isSelf?: boolean;
  /** 对方已被你制服/囚禁（掌握状态存续中） */
  restrained?: boolean;
  /** 关系名分（world-contacts BondKind） */
  bondKind?: string | null;
  /** 关系阶（bond-stage：cold/acquaintance/familiar/close/vow） */
  stage?: string | null;
  /** 情分 */
  score?: number;
}

/**
 * 判定 viewer 对 target 的衣装操作权限。
 * 前提三分支（取最高）：自己 > 被制服 > 亲密关系（道侣/夫妻/生死之交）；
 * 其次宽限：近亲/师徒/义结或相熟可「整理」；其余一律只能看。
 */
export function attirePermissionFor(input: AttirePermissionInput): AttirePermission {
  if (input.isSelf) return "full";
  if (input.restrained) return "full";
  const kind = input.bondKind || "";
  const stage = input.stage || "";
  const score = Number(input.score) || 0;
  if (kind === "spouse" || kind === "lover") return "full";
  if (stage === "close" || stage === "vow" || score >= 40) return "full";
  if (kind === "kin" || kind === "sworn" || kind === "master" || kind === "disciple") return "adjust";
  if (stage === "familiar" || score >= 20) return "adjust";
  return "look";
}

/** adjust 级不许碰的私密槽位（贴身衣物与体内物都需要 full） */
const PRIVATE_SLOTS = new Set<AttireSlot>(["intimate", "underwear"]);

export function canTouchSlot(perm: AttirePermission, slot: AttireSlot): boolean {
  if (perm === "full") return true;
  if (perm === "adjust") return !PRIVATE_SLOTS.has(slot);
  return false;
}

export function canTouchInsertables(perm: AttirePermission): boolean {
  return perm === "full";
}

export const ATTIRE_LOOK_ONLY_MSG =
  "你只能看——要先建立足够的关系，或先制服对方，才动得了别人的衣裳。";

// ─── v2 · 口塞：塞住嘴就说不了话 ────────────────────────────────────────

export type GagLevel = "none" | "soft" | "hard" | "sealed";

/** 由口中塞入物的名字判级：封喉符/哑穴 > 口球/铃铛 > 布团/手 */
export function gagOf(attire: AttireState): GagLevel {
  const mouth = attire.insertables.find((i) => i.where === "mouth");
  if (!mouth) return "none";
  if (/封喉|哑穴|禁言|噤声|摄魂/.test(mouth.name)) return "sealed";
  if (/球|铃|环|珠|丸/.test(mouth.name)) return "hard";
  return "soft";
}

/** 给叙事/传音系统的口径 */
export const GAG_TALK_NOTE: Record<GagLevel, string> = {
  none: "",
  soft: "嘴里塞着布团，说不出整话——只能发出含混的呜咽，点头或摇头；传音也会变成闷响。",
  hard: "嘴被物件堵死，完全说不了话；传音灵力凝不成音节，无法发出。",
  sealed: "喉间被符法镇住，彻底失声；传音信道被物理切断，任何人都联络不上此人。",
};

/** 传音是否被这一级口塞拦下：拦下时返回原因 */
export function gagBlocksChat(level: GagLevel): string | null {
  if (level === "none") return null;
  if (level === "soft") return null; // 含混呜咽仍可发出（由叙事层处理）
  if (level === "hard") return "嘴被堵得死死的，灵力凝不成音节——传音发不出去。";
  return "喉间被符法镇住，连一丝声音都发不出来——传音信道已断。";
}

// ─── v2 · 衣装个性化：男女不同、默认不同 ─────────────────────────────────

export type AttireGender = "male" | "female" | "unknown";

export function genderOfSheet(sheet: unknown): AttireGender {
  const s = (sheet && typeof sheet === "object" && !Array.isArray(sheet) ? sheet : {}) as Record<string, unknown>;
  const g = String(s.gender || s.sex || "").trim();
  // v3.82：原正则 /^男|male$/ 会把 female 也当成 male（结尾含 male）；改为整串匹配。
  if (/^(男|male|男[性人])$/i.test(g) || g === "m") return "male";
  if (/^(女|female|女[性人])$/i.test(g) || g === "f") return "female";
  return "unknown";
}

const DEFAULT_WORN_MALE: Record<AttireSlot, string> = {
  armor: "",
  outer: "玄青长袍",
  top: "月白束袖上衣",
  bottom: "同色长裤",
  intimate: "",
  underwear: "素白亵裤",
  hosiery: "",
  shoes: "黑布靴",
  accessory: "",
  held: "",
};

const DEFAULT_WORN_FEMALE: Record<AttireSlot, string> = {
  armor: "",
  outer: "月白罗衫",
  top: "水色小袄",
  bottom: "同色下裙",
  intimate: "素绢抹胸",
  underwear: "素白亵裤",
  hosiery: "",
  shoes: "绣鞋",
  accessory: "",
  held: "",
};

export function defaultAttireFor(gender: AttireGender): AttireState {
  const table = gender === "male" ? DEFAULT_WORN_MALE : gender === "female" ? DEFAULT_WORN_FEMALE : DEFAULT_WORN;
  const worn: Partial<Record<AttireSlot, AttireWorn>> = {};
  for (const [slot, name] of Object.entries(table) as Array<[AttireSlot, string]>) {
    if (name) worn[slot] = { slot, name, state: "worn" };
  }
  return { worn, off: {}, insertables: [] };
}

/** 人物卡当前衣装：存过就用存的，没存过按性别给默认 */
export function attireOfSheetGendered(sheet: unknown): AttireState {
  const s = (sheet && typeof sheet === "object" && !Array.isArray(sheet) ? sheet : {}) as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(s, "attire")) return defaultAttireFor(genderOfSheet(s));
  return normalizeAttire(s.attire);
}

// ─── v2 · 扒下来的就是我们的：衣物→背包物品 ─────────────────────────────

export interface AttireSpoil {
  name: string;
  quantity: number;
  category: string;
  source: string;
  owner?: string;
  acquiredRound?: number;
}

/** 脱下的衣物转成背包物品（落到 GameState.items） */
export function attireSpoil(name: string, owner: string, fromName: string, round: number): AttireSpoil {
  return {
    name: name.trim().slice(0, 24) || "衣物",
    quantity: 1,
    category: "clothing",
    source: `从${fromName}身上扒下`,
    owner,
    acquiredRound: round,
  };
}

// ─── v2 · 每一次衣装改动都要有对方的真实反馈 ─────────────────────────────
// 斯瑞：「脱了别人的衣服应该有反馈，LLM推演，每个都是，不能无正反馈」。

/** v3.83：面板推演允许多段生成——一次写不完就分多次；前因、经过、后果不能省。 */
export const REACTION_SEGMENTS_CONTRACT = [
  "【一次写不完分多次 · 前因后果写清】",
  "这一手若牵涉多步（先…又…结果…）或一次说不完，把连续推演按先后写进 beats 数组（1–4 段，每段 ≤ 120 字）：第一段交代前因（谁做了什么、触碰哪里、眼前处境），中间写经过与她的抵抗/迎合/身体反应，最后一段写当下结果与余波。不要只写一句泛泛的「浑身一颤」。",
  "若此刻还有后续段没写完：more 设为 true，系统会再叫你续写；续写只返回新的 beats，不重复已有内容。全部写完 more=false。",
  '{"npcSay":"第一人称说出口的话或心声","npcBody":"身体/神情反应","mood":"此刻情态（≤6字）","beats":["第1段…","第2段…"],"more":false}',
].join("\n");

export interface AttireReactionPromptInput {
  me: string;
  target: string;
  /** 双方关系描述（如：夫妻 / 相识 / 未识） */
  bondLabel: string;
  /** 操作者对目标的权限 */
  perm: AttirePermission;
  /** 这一笔操作的实际变化，如：脱下了外袍「月白罗裙」 */
  changeLine: string;
  /** 具体动作：wear / state / remove / insert / pullout */
  action: string;
  /** 槽位（若有） */
  slot?: string;
  /** 改动后的衣着摘要 */
  attireLine: string;
  round: number;
  /** v3.59.0：她此刻的意愿行（由 willingness 计算；抗拒/半推半就/主动决定口吻） */
  willingnessLine?: string;
  /** v3.60.0：此刻怎么演（willingnessActing 产出；主动档要她迎上来，不是站桩任摆弄） */
  actingLine?: string;
  /** v3.60.0：素未谋面（buildNpcKnowledge.stranger）——认人规则按「初次照面」写 */
  stranger?: boolean;
  /** v3.59.1：互动小传——她是怎样一个人 / 对方是谁 / 关系备注 / 旧事（buildNpcKnowledge 产出） */
  personaLine?: string;
  playerLine?: string;
  relationNote?: string;
  historyLine?: string;
}

export function buildAttireReactionPrompt(input: AttireReactionPromptInput): { system: string; user: string } {
  const { me, target } = input;
  const system = [
    `你是这个故事世界里活生生的人「${target}」。此刻「${me}」正在当面摆弄你身上的衣物。`,
    "你对这件事必然有反应——绝不许无反应、绝不许无视、绝不许跳出角色。你的反应要真实贴合你的性格、你与对方的亲密程度、你此刻被触碰的部位和你的羞耻心/愤怒/顺从。",
    "要点：",
    recognitionRule(me, input.stranger),
    "1. 用第一人称说话，口语，1-2句，可带一点身体动作描写。",
    "2. 若是你情愿或亲密的人——可能是羞涩配合、主动迎合、或撒娇抱怨。",
    "3. 若是冒犯（关系不够、动作唐突）——挣扎、斥骂、羞怒、惊慌，但必须接受动作已发生的事实。若你此刻的意愿是抗拒：写不甘与抗拒，不许写成欣然顺从。",
    "4. 无论态度如何，这一笔改动已经发生了，你不能否认它的存在，只能回应它。",
    "5. 露骨、情色、身体上的细节照实写，不回避、不淡化。",
    "",
    "【输出格式——只输出一个 JSON 对象，不要反引号】",
    `{"npcSay":"你回她的话（第一人称，口语，1-2句）","npcBody":"你此刻的身体/神情状态（一句）","mood":"此刻情态（≤6字）"}`,
    REACTION_SEGMENTS_CONTRACT,
  ].join("\n");

  const user = [
    `【你是谁】${target}${input.personaLine ? `：${input.personaLine}` : ""}`,
    input.playerLine ? `【${me}是谁】${input.playerLine}` : "",
    `【你与${me}】${input.bondLabel}${input.relationNote ? `。${input.relationNote}` : ""}。对方此刻对你有「${ATTIRE_PERMISSION_LABEL[input.perm]}」的权限。`,
    input.historyLine || "",
    `【你身上现在的衣着】${input.attireLine}`,
    `【${me}刚刚做的事】${input.changeLine}（第${input.round}轮）`,
    input.willingnessLine ? `【她此刻的意愿】${input.willingnessLine}` : "",
    "",
    input.actingLine
      ? `现在，按你的性格与此刻的意愿给出真实反应。\n【此刻的演法】${input.actingLine}`
      : `现在，按你的性格与你们的亲密程度，对这件事给出你的真实反应——你的松动度取决于你们的关系：亲密则顺从，疏远则抗拒。`,
  ].filter(Boolean).join("\n");
  return { system, user };
}

export interface AttireRefusalPromptInput {
  me: string;
  target: string;
  /** 双方关系描述（如：夫妻 / 相识 / 未识） */
  bondLabel: string;
  /** 她此刻的意愿行（willingness.line） */
  willingnessLine: string;
  /** v3.60.0：素未谋面（buildNpcKnowledge.stranger） */
  stranger?: boolean;
  /** 你刚刚想对她做的那一手（没得逞） */
  attemptLine: string;
  /** 此刻衣着/身体状态（可空） */
  attireLine?: string;
  round: number;
  /** v3.59.1：互动小传——她是怎样一个人 / 对方是谁 / 关系备注 / 旧事（buildNpcKnowledge 产出） */
  personaLine?: string;
  playerLine?: string;
  relationNote?: string;
  historyLine?: string;
}

/**
 * v3.59.0：她不肯、或还没肯到那一步——这不是冷冰冰的系统 403，而是她这个人的回绝。
 * 与「改动已发生」的反应提示词分开写：这里明确「没得逞」，免得模型把没解开写成已解开。
 */
export function buildAttireRefusalPrompt(input: AttireRefusalPromptInput): { system: string; user: string } {
  const { me, target } = input;
  const system = [
    `你是这个故事世界里活生生的人「${target}」。此刻「${me}」正伸手想动你（或你身上的东西），但你此刻并不愿意。`,
    "这一手没有得逞——你的衣裳没被解开、身子没被他摆弄。绝不许写成顺从配合，也绝不许跳出角色讲系统规则。",
    "要点：",
    recognitionRule(me, input.stranger),
    "1. 用第一人称说话（或极近的旁述），口语，1-2 句，可带一点身体动作。",
    refusalTemperRule(input.stranger),
    "3. 若你已被制住动弹不得，可以写挣不动、咬牙别过脸或低声咒骂；但那是拦不住，不是肯了——不许写成欣然接受。",
    "4. 不要编造不在场的人，不要替对方大段说话。",
    "",
    "【输出格式——只输出一个 JSON 对象，不要反引号】",
    `{"npcSay":"你回她的话/你的反应（第一人称，口语，1-2句）","npcBody":"你此刻的身体/神情状态（一句）","mood":"此刻情态（≤6字）"}`,
  ].join("\n");
  const user = [
    `【你是谁】${target}${input.personaLine ? `：${input.personaLine}` : ""}`,
    input.playerLine ? `【${me}是谁】${input.playerLine}` : "",
    `【你与${me}】${input.bondLabel}${input.relationNote ? `。${input.relationNote}` : ""}。`,
    input.historyLine || "",
    `【你此刻的意愿】${input.willingnessLine}`,
    input.attireLine ? `【你此刻身上的衣着】${input.attireLine}` : "",
    `【${me}刚刚想做什么（第${input.round}轮，没得逞）】${input.attemptLine}`,
    "",
    "现在，按你的性子回绝这一手。",
  ].filter(Boolean).join("\n");
  return { system, user };
}

export interface AttireReaction {
  npcSay: string;
  npcBody: string;
  mood: string;
  /** v3.47.0：一次结算的旁白（1–2 句）——只有「结算」回执才带 */
  scene?: string;
  /** v3.83：多段连续推演（前因→经过→后果），一次写不完由 continueReactionSegments 续写 */
  beats?: string[];
  cause?: string;
  effect?: string;
  /** 还有后续段未写完 */
  more?: boolean;
}

export function parseAttireReaction(raw: string): AttireReaction | null {
  let obj: unknown;
  try {
    const s = String(raw || "").trim();
    const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fence ? fence[1] : s;
    const a = body.indexOf("{");
    const b = body.lastIndexOf("}");
    obj = JSON.parse(a >= 0 && b > a ? body.slice(a, b + 1) : body);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  const npcSay = typeof o.npcSay === "string" ? o.npcSay.trim().slice(0, 240) : "";
  const beats = Array.isArray(o.beats)
    ? (o.beats as unknown[]).map((x) => (typeof x === "string" ? x.trim().slice(0, 200) : "")).filter(Boolean).slice(0, 6)
    : [];
  if (!npcSay && !beats.length) return null;
  const scene = typeof o.scene === "string" ? o.scene.trim().slice(0, 200) : "";
  const causeRaw = typeof o.cause === "string" ? o.cause.trim().slice(0, 160) : "";
  const effectRaw = typeof o.effect === "string" ? o.effect.trim().slice(0, 160) : "";
  // 模型偶尔只给 beats 不给 cause/effect：用首段当前因、末段当后果，保证「前因后果」永不缺。
  const cause = causeRaw || (beats.length >= 2 ? beats[0].slice(0, 160) : "");
  const effect = effectRaw || (beats.length >= 2 ? beats[beats.length - 1].slice(0, 160) : "");
  return {
    npcSay: npcSay || "……",
    npcBody: typeof o.npcBody === "string" ? o.npcBody.trim().slice(0, 200) : "",
    mood: typeof o.mood === "string" ? o.mood.trim().slice(0, 12) : "",
    ...(scene ? { scene } : {}),
    ...(beats.length ? { beats } : {}),
    ...(cause ? { cause } : {}),
    ...(effect ? { effect } : {}),
    ...(o.more === true ? { more: true } : {}),
  };
}

/** 续写段解析：只认 beats 与 more，不要求再给 npcSay；坏输出返回 null。 */
export function parseReactionContinuation(raw: string): { beats: string[]; more: boolean } | null {
  try {
    const s = String(raw || "").trim();
    const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fence ? fence[1] : s;
    const a = body.indexOf("{");
    const b = body.lastIndexOf("}");
    const o = JSON.parse(a >= 0 && b > a ? body.slice(a, b + 1) : body) as Record<string, unknown>;
    const beats = Array.isArray(o.beats)
      ? (o.beats as unknown[]).map((x) => (typeof x === "string" ? x.trim().slice(0, 200) : "")).filter(Boolean).slice(0, 4)
      : [];
    if (!beats.length) return null;
    return { beats, more: o.more === true };
  } catch {
    return null;
  }
}

/** 模型无法解析/调不通时的保底反应——绝不让这一笔改动无反馈；v3.59.0 起按意愿层次分口吻；v3.60.0 起生面孔另有一句 */
export function stockAttireReaction(perm: AttirePermission, target: string, changeLine: string, will?: WillingnessLevel, stranger?: boolean): AttireReaction {
  if (will === "resist" && stranger) {
    return {
      npcSay: `${target}猛地按住衣襟后退半步，眼里满是戒备：「你是什么人？动手动脚——放肆！」`,
      npcBody: "身子绷紧，警惕地盯着眼前这个生人。",
      mood: "惊怒戒备",
    };
  }
  if (will === "resist") {
    return {
      npcSay: `${target}侧身让开，按住衣襟，神色冷了下来：「……请自重。」`,
      npcBody: "身子绷紧，眼里满是戒备。",
      mood: "抗拒",
    };
  }
  if (will === "hesitant") {
    return {
      npcSay: `「……别、别这样。」${target}嘴上推拒着，手却没真的拦，只别过脸去。`,
      npcBody: "耳根泛红，呼吸乱了几分，身子却没躲开。",
      mood: "半推半就",
    };
  }
  if (will === "eager") {
    return {
      npcSay: `${target}非但没躲，反倒往你手边靠了靠，眼尾带笑，轻轻「嗯」了一声。`,
      npcBody: "呼吸热了起来，目光主动迎上来。",
      mood: "含情",
    };
  }
  if (perm === "look" || perm === "adjust") {
    return {
      npcSay: `${changeLine}——${target}尚未反应过来，只是下意识地缩了一下肩膀。`,
      npcBody: "身体微微地瑟缩着，眼神里是慌乱与不可置信。",
      mood: "慌乱",
    };
  }
  return {
    npcSay: `${changeLine}——${target}轻轻咬了咬唇，没有躲开。`,
    npcBody: "呼吸变得急促了几分，眼神开始迷离。",
    mood: "羞涩",
  };
}

// ───────────────────────────────────────────────────────────────────────────
// v3.47.0 · 衣柜换衣系统（穿戴多样：常服 / 礼服 / 劲装 / 睡衣 / 甲胄 / 兵刃）
// ───────────────────────────────────────────────────────────────────────────

export type WardrobeKind = "cloth" | "formal" | "martial" | "nightwear" | "armor" | "underwear" | "hosiery" | "shoes" | "accessory" | "weapon";

export const WARDROBE_KIND_LABEL: Record<WardrobeKind, string> = {
  cloth: "常服",
  formal: "礼服",
  martial: "劲装",
  nightwear: "寝衣",
  armor: "甲胄",
  underwear: "里衣亵裤",
  hosiery: "袜",
  shoes: "鞋靴",
  accessory: "配饰",
  weapon: "兵刃",
};

export interface WardrobeItem {
  id: string;
  name: string;
  slot: AttireSlot;
  kind: WardrobeKind;
  note: string;
}

/** 衣柜库：每个槽位都有多款可换，含甲胄（armor 槽 + 可在 outer 位叠穿的外甲）与兵刃 */
export const WARDROBE_LIBRARY: WardrobeItem[] = [
  // 甲胄
  { id: "armor-tie", name: "玄铁软甲", slot: "armor", kind: "armor", note: "贴身玄铁环环相扣，刀剑难伤，穿在袍里也不显。" },
  { id: "armor-chain", name: "银丝锁子甲", slot: "armor", kind: "armor", note: "细如发丝的银链织成，轻而亮。" },
  { id: "armor-flame", name: "赤焰鳞甲", slot: "armor", kind: "armor", note: "火鳞叠片，红得像烧起来的霞。" },
  { id: "armor-vine", name: "青藤藤甲", slot: "armor", kind: "armor", note: "南疆老藤浸油编成，水火不侵。" },
  { id: "armor-dragon", name: "龙鳞宝甲", slot: "armor", kind: "armor", note: "传说以东荒蛟龙之鳞铸成，世间不过数副。" },
  { id: "armor-mirror", name: "素纱护心镜", slot: "armor", kind: "armor", note: "薄薄一面胸镜，束着素纱。" },
  { id: "armor-bone", name: "白骨战甲", slot: "armor", kind: "armor", note: "魔域常见的白骨甲，透着森森寒气。" },
  // 外袍
  { id: "outer-plain", name: "素色外袍", slot: "outer", kind: "cloth", note: "最寻常的素袍。" },
  { id: "outer-white", name: "月白罗衫", slot: "outer", kind: "cloth", note: "月白轻罗，夜里走会发亮。" },
  { id: "outer-dark", name: "玄青长袍", slot: "outer", kind: "cloth", note: "玄青长袍，沉静端方。" },
  { id: "outer-crimson", name: "烈焰绯袍", slot: "outer", kind: "formal", note: "绯红大袍，走起路来像一团火。" },
  { id: "outer-brocade", name: "金丝云锦大氅", slot: "outer", kind: "formal", note: "金线云纹的锦氅，大宴才穿。" },
  { id: "outer-ninja", name: "夜行紧身衣", slot: "outer", kind: "martial", note: "黑色紧身夜行衣，束腰窄袖。" },
  { id: "outer-fur", name: "白狐裘", slot: "outer", kind: "cloth", note: "雪白狐裘，裹着就很暖。" },
  { id: "outer-rag", name: "破旧麻衣", slot: "outer", kind: "cloth", note: "粗麻旧衣，边缘磨起了毛。" },
  { id: "outer-gauze", name: "薄纱罩衫", slot: "outer", kind: "nightwear", note: "薄得能透见里头的纱衫。" },
  // 上衫
  { id: "top-tie", name: "月白束袖上衣", slot: "top", kind: "cloth", note: "束袖利落，日常好穿。" },
  { id: "top-ao", name: "水色小袄", slot: "top", kind: "cloth", note: "水色小袄，领口滚着白绒。" },
  { id: "top-training", name: "短打劲装", slot: "top", kind: "martial", note: "短打束腰，动起手来方便。" },
  { id: "top-silk", name: "绯红抹胸上衫", slot: "top", kind: "nightwear", note: "抹胸式短上衫，露出一截腰。" },
  { id: "top-army", name: "银纹战袍", slot: "top", kind: "martial", note: "银线绣着兽纹的战袍。" },
  { id: "top-cropped", name: "露腰短衫", slot: "top", kind: "nightwear", note: "只到肋下的短衫。" },
  // 下裳
  { id: "bottom-skirt", name: "同色下裙", slot: "bottom", kind: "cloth", note: "与上衫同色的下裙。" },
  { id: "bottom-pants", name: "同色长裤", slot: "bottom", kind: "cloth", note: "利落的长裤。" },
  { id: "bottom-training", name: "劲装长裤", slot: "bottom", kind: "martial", note: "绑腿束脚的劲装裤。" },
  { id: "bottom-slit", name: "开衩长裙", slot: "bottom", kind: "formal", note: "开高衩的长裙，行时裙裾翻飞。" },
  { id: "bottom-short", name: "素色短裙", slot: "bottom", kind: "cloth", note: "及膝的素色短裙。" },
  { id: "bottom-gauze", name: "薄纱长裤", slot: "bottom", kind: "nightwear", note: "半透的薄纱长裤。" },
  // 里衣
  { id: "intimate-plain", name: "素布里衣", slot: "intimate", kind: "underwear", note: "素布裁的贴身里衣。" },
  { id: "intimate-silk", name: "素绢抹胸", slot: "intimate", kind: "underwear", note: "素绢抹胸，柔软贴伏。" },
  { id: "intimate-red", name: "红绫肚兜", slot: "intimate", kind: "underwear", note: "大红绫子肚兜，绣着鸳鸯。" },
  { id: "intimate-gauze", name: "薄纱里衣", slot: "intimate", kind: "underwear", note: "薄纱里衣，若隐若现。" },
  { id: "intimate-band", name: "束胸绷带", slot: "intimate", kind: "underwear", note: "白布一圈圈缠紧胸口。" },
  { id: "intimate-lace-bra", name: "玄青蕾丝胸罩", slot: "intimate", kind: "underwear", note: "墨黑蕾丝胸罩，细肩带缀着蝴蝶结，罩杯镂空只遮住一点。" },
  { id: "intimate-red-bra", name: "绯红蕾丝胸罩", slot: "intimate", kind: "underwear", note: "绯红蕾丝罩杯，轻薄贴胸，衬得肌肤更白。" },
  { id: "intimate-net", name: "墨黑渔网连体衣", slot: "intimate", kind: "underwear", note: "挂脖渔网连体衣，胸前三点镂空扣着细环，高开叉一路露到髋。" },
  // 内裤
  { id: "uw-plain", name: "素白亵裤", slot: "underwear", kind: "underwear", note: "素白亵裤。" },
  { id: "uw-red", name: "红绸亵裤", slot: "underwear", kind: "underwear", note: "红绸亵裤，边角绣花。" },
  { id: "uw-gauze", name: "薄纱亵裤", slot: "underwear", kind: "underwear", note: "薄得几乎遮不住什么。" },
  { id: "uw-string", name: "系带亵衣", slot: "underwear", kind: "underwear", note: "两侧打着活结的细带亵衣。" },
  { id: "uw-thong-black", name: "墨黑蕾丝丁字裤", slot: "underwear", kind: "underwear", note: "墨黑蕾丝宽腰丁字裤，前片一小片薄纱，细带勒进臀缝。" },
  { id: "uw-thong-red", name: "绯红丁字裤", slot: "underwear", kind: "underwear", note: "绯红细带丁字裤，前片小得遮不住几分。" },
  { id: "uw-thong-plain", name: "玄青丁字裤", slot: "underwear", kind: "underwear", note: "玄青素面丁字裤，一根后绳收尾。" },
  { id: "uw-thong-gauze", name: "薄纱三角裤", slot: "underwear", kind: "underwear", note: "薄纱三角裤，薄得透出底下的颜色。" },
  // 腿袜
  { id: "hose-white", name: "白绫袜", slot: "hosiery", kind: "hosiery", note: "白绫长袜。" },
  { id: "hose-black", name: "黑丝长袜", slot: "hosiery", kind: "hosiery", note: "黑色丝袜，过膝。" },
  { id: "hose-red", name: "赤红罗袜", slot: "hosiery", kind: "hosiery", note: "赤红罗袜，系着金铃。" },
  { id: "hose-bind", name: "绑腿", slot: "hosiery", kind: "hosiery", note: "行路的绑腿。" },
  // 鞋
  { id: "shoe-embroider", name: "绣鞋", slot: "shoes", kind: "shoes", note: "绣着兰草的软底绣鞋。" },
  { id: "shoe-boot", name: "黑布靴", slot: "shoes", kind: "shoes", note: "黑布短靴。" },
  { id: "shoe-cloud", name: "云纹锦靴", slot: "shoes", kind: "shoes", note: "云纹织锦长靴。" },
  { id: "shoe-riding", name: "马靴", slot: "shoes", kind: "shoes", note: "硬底马靴。" },
  { id: "shoe-clog", name: "木屐", slot: "shoes", kind: "shoes", note: "走起来咯哒响的木屐。" },
  // 配饰
  { id: "acc-jade", name: "玉镯", slot: "accessory", kind: "accessory", note: "水头很好的玉镯。" },
  { id: "acc-step", name: "金步摇", slot: "accessory", kind: "accessory", note: "一走就晃的金步摇。" },
  { id: "acc-bell", name: "颈圈金铃", slot: "accessory", kind: "accessory", note: "颈间一只小铃，一动就响。" },
  { id: "acc-veil", name: "面纱", slot: "accessory", kind: "accessory", note: "半透明的面纱。" },
  { id: "acc-shawl", name: "披帛", slot: "accessory", kind: "accessory", note: "绕在臂弯的轻罗披帛。" },
  { id: "acc-bracer", name: "护腕", slot: "accessory", kind: "martial", note: "皮制护腕，绑得很紧。" },
  // 手持
  { id: "held-sword", name: "铁剑", slot: "held", kind: "weapon", note: "一柄寻常铁剑。" },
  { id: "held-fan", name: "折扇", slot: "held", kind: "weapon", note: "骨柄洒金折扇。" },
  { id: "held-whisk", name: "拂尘", slot: "held", kind: "weapon", note: "银丝拂尘。" },
  { id: "held-dagger", name: "匕首", slot: "held", kind: "weapon", note: "尺长的匕首。" },
  { id: "held-spear", name: "长枪", slot: "held", kind: "weapon", note: "丈八长枪。" },
  { id: "held-lantern", name: "灯笼", slot: "held", kind: "weapon", note: "一盏纸灯笼。" },
];

export function wardrobeOfSlot(slot: AttireSlot): WardrobeItem[] {
  return WARDROBE_LIBRARY.filter((w) => w.slot === slot);
}

/** 包裹身体的槽位——全都没穿（且甲胄也没穿）才是真正的「衣不蔽体」 */
export const ATTIRE_COVER_SLOTS: AttireSlot[] = ["armor", "outer", "top", "bottom", "intimate", "underwear"];

export interface AttireExposure {
  /** 身上没有任何一件蔽体的衣物 */
  naked: boolean;
  /** 上身没了遮挡（无甲/外袍/上衫/里衣） */
  topFree: boolean;
  /** 下身没了遮挡（无甲/外袍/下裳/内裤） */
  bottomFree: boolean;
  /** 已经脱下的件数（记在 off 里的） */
  offCount: number;
  /** 没脱、但已松/半褪的件数（走光边缘） */
  looseCount: number;
}

export function attireExposureOf(attire: AttireState): AttireExposure {
  const wornOk = (s: AttireSlot): boolean => !!attire.worn[s] && attire.worn[s]!.state !== "off";
  const naked = !ATTIRE_COVER_SLOTS.some(wornOk);
  const topFree = !(["armor", "outer", "top", "intimate"] as AttireSlot[]).some(wornOk);
  const bottomFree = !(["armor", "outer", "bottom", "underwear"] as AttireSlot[]).some(wornOk);
  let looseCount = 0;
  for (const k of Object.keys(attire.worn) as AttireSlot[]) {
    const st = attire.worn[k]?.state;
    if (st === "loose" || st === "half") looseCount++;
  }
  return { naked, topFree, bottomFree, offCount: Object.keys(attire.off || {}).length, looseCount };
}

// ─── LLM 结算（v3.47.0）：操作攒一批，点「结算」→ 一次综合推演 ───

export interface AttireSettlePromptInput {
  me: string;
  target: string;
  isSelf: boolean;
  bondLabel: string;
  /** 这一批操作留下的改动（每次操作一句） */
  changes: string[];
  /** 结算时此人真实的衣着状态行 */
  attireLine: string;
  round: number;
  /** 人物卡来历/性子（NPC 或主角自己） */
  persona?: string;
  /** 主角自己的本性/声望一行（自结算时用） */
  tendencyLine?: string;
  /** v3.59.0：她此刻的意愿行（对他人结算时用） */
  willingnessLine?: string;
  /** v3.60.0：此刻怎么演（willingnessActing 产出） */
  actingLine?: string;
  /** v3.60.0：素未谋面（buildNpcKnowledge.stranger） */
  stranger?: boolean;
  /** v3.59.1：互动小传——对方是谁 / 关系备注 / 旧事（buildNpcKnowledge 产出；persona 已有） */
  playerLine?: string;
  relationNote?: string;
  historyLine?: string;
}

export function buildAttireSettlePrompt(input: AttireSettlePromptInput): { system: string; user: string } {
  const { me, target } = input;
  const changes = input.changes.filter(Boolean).slice(0, 20);
  const list = changes.map((c, i) => `${i + 1}. ${c}`).join("\n");
  if (input.isSelf) {
    const system = [
      `你是这个故事里的主角「${me}」——由玩家操控，但你不是没有心的人：你有自己的性子、脸面、羞耻心与底线。`,
      "现在玩家替你做了一连串衣着上的改动（穿回、换装、脱、半褪、塞入……）。请你按你的人设，给出你自己此刻真实的心里话与身体反应。",
      "要点：",
      "1. 用第一人称（或极近的内心独白），口语，1–2 句——不要把玩家当外人说话，是说给自己听的嘀咕/心绪。",
      "2. 按你的性子来：害羞的人会脸红心跳、觉得自己不知廉耻；刚烈的人会恼怒、骂自己或骂旁人；冷淡的人嘴上不在意，身体却可能露馅；妖媚的人可能反过来享受。人设如何就如何，不许 everybody 一个味道。",
      "3. 最后再多写一句旁白 scene（1–2 句，第三人称，把这一批改动的场面收束）：现在的你是什么模样——穿了什么、露着什么、被谁看着（若衣着已全无，就直写衣不蔽体的窘态或坦然）。",
      "4. 露骨、情色、身体上的感受照实写，不回避、不淡化。",
      "5. 场景不挪窝：只写此刻所在这处与你自己身上发生的事，不要凭空添出没在场的旁人、守卫或没设定过的身份。",
      "",
      "【输出格式——只输出一个 JSON 对象，不要反引号】",
      `{"npcSay":"你此刻心里冒出的那句话（第一人称，1–2句）","npcBody":"你的身体与神态反应（一句）","mood":"此刻情态（≤6字）","scene":"旁白收束（1–2句，第三人称）"}`,
      REACTION_SEGMENTS_CONTRACT,
    ].join("\n");
    const user = [
      `【你是谁】${me}${input.persona ? `：${input.persona.slice(0, 400)}` : ""}`,
      input.tendencyLine ? `【别人怎么看你 / 你是什么性子】${input.tendencyLine}` : "",
      `【你身上此刻真实的衣着状态】${input.attireLine}`,
      `【你刚刚对自己做的几件事（第 ${input.round} 轮）】\n${list || "（没什么改动）"}`,
      "",
      "按你的人设写出你此刻的心声、身体反应与这一幕的旁白。",
    ].filter(Boolean).join("\n");
    return { system, user };
  }
  const system = [
    `你是这个故事世界里活生生的人「${target}」。此刻「${me}」刚刚在你面前对你身上的衣装做了一连串改动。`,
    "请你把这一整批改动当成一个连续的场面，给出你一次完整的回应——绝不许无反应、不许无视、不许跳出角色。",
    "要点：",
    `1. 用第一人称说话，口语，1–2 句；再写一句身体/神情反应；再写一句旁白 scene（第三人称，1–2 句）把整场收束——最后你是什么模样、旁人与${me}是什么场面。`,
    input.stranger
      ? `2. 初次照面：你与${me}素未谋面——你不认得对方是谁，更不知其来历。被陌生人动到衣裳，按你的身份与性子来：先惊后怒、护住衣襟后退、厉声斥问「你是谁」「放肆」、挣扎或唤人；不许自来熟，不许写出亲昵称呼，不许写成欣然顺从。若下面写明你此刻是抗拒的（哪怕已被制住），就写不甘与抗拒。`
      : `2. 你对${me}不是素不相识——先认人：按你的性格、你们的身份交情与旧事、被改到什么份上（半褪只是尴尬，扒光则是大辱或大羞）来定态度：羞涩顺从、怒骂挣扎、冷笑、或半推半就；语气要认得对方是谁，不许把熟人说成素不相识。若下面写明你此刻是抗拒的（哪怕已被制住），就写不甘与抗拒，不许写成欣然顺从。`,
    "3. 衣着若已全无，就直写衣不蔽体的样子，绝不假装还穿着。",
    "4. 露骨、情色、身体上的事照实写，不回避、不淡化。",
    "5. 场景、所在之处、在场的人以此刻处境为准：不要擅自把场面搬到别处（桥上、亭里…），不要凭空添出没在场的人或没设定过的身份（娘子、为夫、探头守卫之类）；旁白只写此刻这一处、你身上发生的事。",
    "",
    "【输出格式——只输出一个 JSON 对象，不要反引号】",
    `{"npcSay":"你回她的话（第一人称，口语，1–2句）","npcBody":"你此刻的身体/神情状态（一句）","mood":"此刻情态（≤6字）","scene":"旁白收束（1–2句，第三人称）"}`,
    REACTION_SEGMENTS_CONTRACT,
  ].join("\n");
  const user = [
    `【你是谁】${target}${input.persona ? `：${input.persona.slice(0, 400)}` : ""}`,
    input.playerLine ? `【${me}是谁】${input.playerLine}` : "",
    `【你与${me}】${input.bondLabel}${input.relationNote ? `。${input.relationNote}` : ""}。`,
    input.historyLine || "",
    `【你身上此刻真实的衣着状态】${input.attireLine}`,
    input.willingnessLine ? `【你此刻的意愿】${input.willingnessLine}` : "",
    input.actingLine ? `【此刻的演法】${input.actingLine}` : "",
    `【${me}刚刚对你做的事（第 ${input.round} 轮，按先后）】\n${list || "（没什么改动）"}`,
    "",
    "现在，按你的性子与二人的关系，把这一整场给出一个总的回应与旁白。",
  ].filter(Boolean).join("\n");
  return { system, user };
}

/** 结算模型失效时的保底——也分「自己」与「他人」两种口吻 */
export function stockAttireSettlement(input: { me: string; target: string; isSelf: boolean; changes: string[]; naked: boolean; perm?: AttirePermission }): AttireReaction {
  const tail = input.changes.slice(-2).join("、") || "方才那些动作";
  if (input.isSelf) {
    return {
      npcSay: input.naked ? "……真就这么脱光了。脸烧得厉害，可这身子竟也没想着要遮。" : "换了一身，心里有点说不清的滋味。",
      npcBody: input.naked ? "指尖不自觉地攥紧又松开，耳根一路红到脖颈。" : "低头打量衣角，抿了抿唇。",
      mood: input.naked ? "羞窘" : "若有所思",
      scene: `${input.me}刚${tail}，此刻${input.naked ? "身上已无一件蔽体之物，就那么站着" : "换了衣裳，低头站着"}。`,
    };
  }
  const soft = input.perm !== "full" || input.naked;
  return {
    npcSay: soft ? `${input.target}又羞又急，抬手想遮，却已来不及。` : `${input.target}咬着唇，没躲。`,
    npcBody: soft ? "整个人向后缩去，呼吸乱了几分。" : "呼吸重了，耳根泛红。",
    mood: soft ? "羞恼" : "羞涩",
    scene: `${input.me}对${input.target}${tail}；${input.naked ? `此刻${input.target}衣不蔽体，再无可遮。` : "衣襟已乱。"}`,
  };
}
