/**
 * 翅端 · 游戏模式的即时渲染（2026-12-31 半实）
 *
 * 一件「被知道 / 到手」的事发生时，不再在书眉弹一条浮体，
 * 而是从正文里那个词起一道光，沿弧线飞进对应的落点（行装 / 世界书 / 人物 …），
 * 在落点留一枚印，顺手把那个入口点亮一下。
 *
 * 本文件只放**纯函数**：事件 → 光效预设（可单测、零 DOM、零 LLM）。
 *   · 每类事件有自己的底色与落点（item → 行装；world → 世界书；character → 人物）。
 *   · 「每张物品卡 / 每本世界书有一种效果」：名字哈希决定命格字、纹样与色相偏转，
 *     同一件东西每次出现都是同一道光（可认人），不同东西不一样（有品相）。
 */

import type { DiscoveryKind } from "./discovery-view";

/** 「人」不在发现提示的七类里，但翅端要单独给人留一种光 */
export type ChiduanKind = DiscoveryKind | "character";

/** 落点：一律用页面上**已经有**的入口，不新造面板 */
export type ChiduanSink = "bag" | "world" | "person" | "foreshadow" | "plot";

/** 落定后在落点旁留的那行小字 */
export const CHIDUAN_SINK_LABEL: Record<ChiduanSink, string> = {
  bag: "已入行装",
  world: "已录世界书",
  person: "已记人物",
  foreshadow: "已记伏笔",
  plot: "已记此局",
};

export const CHIDUAN_SINK_ORDER: ChiduanSink[] = ["bag", "world", "person", "foreshadow", "plot"];

/** 纹样：只在尾尘、落点爆散的形状上分家，光本身仍是一道 */
export type ChiduanPattern = "star" | "flame" | "leaf" | "moon" | "sigil" | "mist";
const PATTERNS: ChiduanPattern[] = ["star", "flame", "leaf", "moon", "sigil", "mist"];

/** 命格字：落在光头上与落章里的一枚单字 */
const GLYPHS = ["星", "月", "焰", "霜", "符", "岚", "雷", "云", "玉", "金"];

interface KindBase {
  /** 主色相（HSL 0-360） */
  hue: number;
  sat: number;
  light: number;
  sink: ChiduanSink;
}

/**
 * 七类发现 + 人，底色各归各的：
 * 物品金、世界卡紫金、人青玉、称号翠、关系桃、线索青、时辰月白、变故焰橙。
 * （旧浮体已有一类一色，这里沿用同一套心理联想，只是换成光。）
 */
const KIND_BASE: Record<ChiduanKind, KindBase> = {
  item: { hue: 38, sat: 92, light: 50, sink: "bag" },
  world: { hue: 268, sat: 68, light: 54, sink: "world" },
  character: { hue: 164, sat: 58, light: 38, sink: "person" },
  title: { hue: 150, sat: 56, light: 36, sink: "person" },
  relation: { hue: 344, sat: 68, light: 52, sink: "person" },
  clue: { hue: 204, sat: 68, light: 44, sink: "foreshadow" },
  time: { hue: 214, sat: 20, light: 48, sink: "plot" },
  event: { hue: 18, sat: 82, light: 48, sink: "plot" },
};

export interface ChiduanPreset {
  kind: ChiduanKind;
  /** 命格字 */
  glyph: string;
  pattern: ChiduanPattern;
  hue: number;
  sat: number;
  light: number;
  /** 弧线弯法（-1..1，越小越往下兜，越大越往上挑） */
  bow: number;
  /** 尾迹占全线的比例（0.28~0.5） */
  tail: number;
  /** 每秒尾尘数 */
  dust: number;
  /** 落点爆散粒子数 */
  burst: number;
  /** 落点光环半径（px） */
  ring: number;
  /** 落点 */
  sink: ChiduanSink;
}

export interface ChiduanCue {
  kind: ChiduanKind;
  /** 用于在正文里找锚点、也用于选光效（同一件东西每次同一道光） */
  name: string;
  /** 落章文字（缺省用 name） */
  text?: string;
  /** 想指定落点时给；缺省按 kind 走 */
  sink?: ChiduanSink;
}

/** FNV-1a 32 位：短、稳、无依赖 */
export function chiduanHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 这类事件该飞进哪个落点（与页面 data-chiduan-sink 对应） */
export function chiduanSinkFor(kind: ChiduanKind): ChiduanSink {
  return (KIND_BASE[kind] || KIND_BASE.event).sink;
}

/** 同一件事的去重窗（2026-12-31）：流里 CI|/NE| 与 done.discoveries 会各报一次，
 *  同一条发现只该放一道光、响一次声——「自动做完一遍就行了，没有必要重复」。 */
export const CHIDUAN_DEDUPE_MS = 20000;

/** 去重键：按「东西的名字」归一（同一次获得从流和结算两条路来，名字一样） */
export function chiduanCueKey(cue: Pick<ChiduanCue, "name" | "text">): string {
  return (cue.name || cue.text || "").trim().toLowerCase();
}

/** 落点在 DOM 里的选择器（入口是页面已有按钮，不新造面板） */
export function chiduanSinkSelector(sink: ChiduanSink): string {
  return `[data-chiduan-sink="${sink}"]`;
}

/**
 * 事件 → 光效预设。
 * 名字一哈希：命格字、纹样、色相偏转、弧度、尾迹、尘数、爆散、环径，全部定死。
 * 空名也给出合法预设（按 kind 的基础形）。
 */
export function chiduanPreset(cue: Pick<ChiduanCue, "kind" | "name" | "sink">): ChiduanPreset {
  const kind: ChiduanKind = KIND_BASE[cue.kind] ? cue.kind : "event";
  const base = KIND_BASE[kind];
  const name = (cue.name || "").trim();
  const h = chiduanHash(`${kind}|${name}`);
  const hueShift = ((h >>> 8) % 29) - 14; // -14..14
  return {
    kind,
    glyph: GLYPHS[(h >>> 3) % GLYPHS.length],
    pattern: PATTERNS[h % PATTERNS.length],
    hue: (((base.hue + hueShift) % 360) + 360) % 360,
    sat: base.sat,
    light: base.light,
    bow: (((h >>> 12) % 41) - 20) / 20,
    tail: 0.28 + ((h >>> 19) % 21) / 100,
    dust: 30 + ((h >>> 5) % 26),
    burst: 18 + ((h >>> 11) % 12),
    ring: 46 + ((h >>> 16) % 18),
    sink: cue.sink || base.sink,
  };
}

/** 落章那行字：`已入行装 · 灰褐棉衫`。字太长会截，别让它盖住界面 */
export function chiduanStamp(cue: ChiduanCue, preset: ChiduanPreset = chiduanPreset(cue)): string {
  const raw = (cue.text || cue.name || "").trim();
  const cut = raw.length > 14 ? `${raw.slice(0, 13)}…` : raw;
  const head = CHIDUAN_SINK_LABEL[preset.sink] || CHIDUAN_SINK_LABEL.plot;
  return cut ? `${head} · ${cut}` : head;
}
