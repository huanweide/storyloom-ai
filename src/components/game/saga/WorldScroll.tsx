"use client";

/**
 * 世界沙盘 · 江山卷（一期「墨晕」）· 2026-12-31
 *
 * 定位：世界推演的画卷视图——把「大事记」从一列文字升维成一幅会走的画。
 * 复盘（第一性原理）：引擎每拍产出四个维度（时间/空间/势力/因果），旧面板把它们
 * 压扁成一维顺序文本流——不是数据缺，是呈现维度坍缩。本组件把维度还给画面：
 *   时间 → 河（x 轴按轮次展开）
 *   空间 → 漩涡挂地名
 *   因果 → 朱线（种下的因沿河漂向未来）
 *   势力 → 三期「星轨」再做，此处不占位
 *
 * 纪律（判据，开工前钉死）：
 *  - **纯投影**：只读 props（world / turns / currentRound / place），不 fetch、
 *    不写库、不调模型、不编一条数据——延续 buildWorldPush 的投影纪律。
 *  - **雾 = awareness 字段的视觉化**：unknown 雾罩，present/witness/heard 显影，
 *    判据一个不放宽；雾罩事件只显轮廓不显文字（作者知道有变、主角不知）。
 *  - **正文零注入**：画卷只存在于面板，renderWorldFacts 的正文链路不碰。
 *  - **颜色一律 --nv-* 令牌**：结构不分支，主题只换令牌（hero-unified 同一条铁律）。
 *  - 动效四件（水波/朱线流动/雾呼吸/墨晕扩散）全部尊重 prefers-reduced-motion。
 */

import { useMemo, useState } from "react";
import type { RawTurn } from "@/core/game/world-simulation";

/** 从 /api/game/world/tick 拿回的世界态（与 WorldPushPanel 同一形状，不重复建模） */
interface ScrollEvent {
  id: string;
  tick: number;
  round: number;
  scope: "local" | "faction" | "global";
  place: string;
  text: string;
  importance: "notable" | "major";
  awareness: "present" | "witness" | "heard" | "unknown";
  source: string;
}
export interface ScrollWorld {
  tick: number;
  every: number;
  events: ScrollEvent[];
  fresh?: ScrollEvent[];
  totals: { all: number; major: number };
  here: Array<{ path: string; value: unknown }>;
  facts: string;
  pending: { intents: number; consequences: number };
  notice?: string;
}

interface Props {
  world: ScrollWorld | null;
  turns: RawTurn[];
  /** 当前轮次（画卷上「你」的船位） */
  currentRound: number;
  /** 当前所在地（此处现状的说明语） */
  place: string;
  /** 牵引入口在面板上层，画卷不重复提供 */
  onOpenLedger?: () => void;
}

/** 画卷画布几何：x 轴 = 轮次河，上下两档交错避免重叠 */
const W = 760;
const RIVER_TOP = 96;
const RIVER_BOT = 208;
const PAD = 56;
const LANES = [RIVER_TOP + 34, RIVER_TOP + 78];
const MAX_PINS = 30;

const AWARENESS_LABEL: Record<string, string> = {
  present: "在场亲历",
  witness: "此处所见",
  heard: "听说",
  unknown: "尚不知情（抵达当地或经人告知才会知晓）",
};
const SCOPE_LABEL: Record<string, string> = {
  local: "一处之变",
  faction: "一势之变",
  global: "天下之变",
};

/** 把轮次线性映射到河宽；单点范围时居中 */
function makeXMapper(rounds: number[]) {
  const lo = Math.min(...rounds);
  const hi = Math.max(...rounds);
  const span = hi - lo || 1;
  return (round: number) => PAD + ((round - lo) / span) * (W - PAD * 2);
}

export function WorldScroll({ world, turns, currentRound, place, onOpenLedger }: Props) {
  const [selected, setSelected] = useState<ScrollEvent | null>(null);

  /** 河上的事：只取最近 MAX_PINS 条，按轮次升序铺开 */
  const pins = useMemo(() => {
    const events = (world?.events ?? []).slice(-MAX_PINS);
    const rounds = events.map((e) => e.round).concat([currentRound || 0]);
    const xOf = makeXMapper(rounds.length ? rounds : [0, 1]);
    return events.map((e, i) => ({
      event: e,
      x: xOf(e.round),
      y: LANES[i % LANES.length],
      fresh: (world?.fresh ?? []).some((f) => f.id === e.id),
    }));
  }, [world, currentRound]);

  const shipX = useMemo(() => {
    const events = (world?.events ?? []).slice(-MAX_PINS);
    const rounds = events.map((e) => e.round).concat([currentRound || 0]);
    return makeXMapper(rounds.length ? rounds : [0, 1])(currentRound || 0);
  }, [world, currentRound]);

  /** 时间说法：每轮的 timeLine 是引擎写下的原话，只罗列不推算；缺了退化成「第 N 轮」 */
  const timeMarks = useMemo(() => {
    const byRound = new Map<number, string>();
    for (const t of turns) {
      const label = (t.timeLine || "").trim();
      if (label && !byRound.has(t.round)) byRound.set(t.round, label);
    }
    const events = (world?.events ?? []).slice(-MAX_PINS);
    const rounds = events.map((e) => e.round).concat([currentRound || 0]);
    const xOf = makeXMapper(rounds.length ? rounds : [0, 1]);
    const current = byRound.get(currentRound) || `第 ${currentRound || 0} 轮`;
    const marks: Array<{ x: number; label: string; current: boolean }> = [
      { x: shipX, label: current, current: true },
    ];
    for (const [round, label] of byRound) {
      if (round === currentRound) continue;
      marks.push({ x: xOf(round), label, current: false });
    }
    // 位置太挤的往左躲（同点标签只留最后一个，先来的 current 优先）
    const seen: Array<{ x: number; label: string; current: boolean }> = [];
    for (const m of marks.sort((a, b) => (b.current ? 1 : 0) - (a.current ? 1 : 0))) {
      const dup = seen.some((s) => Math.abs(s.x - m.x) < 64);
      if (!dup || m.current) seen.push(m);
    }
    return seen.slice(0, 6);
  }, [world, turns, currentRound, shipX]);

  const seedCount = world?.pending.consequences ?? 0;
  const empty = !world || (pins.length === 0 && seedCount === 0);

  return (
    <div className="ws-wrap">
      {/* 卷首：一句话交代这扇窗现在是活的 */}
      <div className="ws-head">
        <span className="ws-head-title">江 山 卷</span>
        <span className="ws-head-meta">
          已推演 {world?.tick ?? 0} 拍 · 大事 {world?.totals.major ?? 0} 件 · 要闻 {world?.totals.all ?? 0} 条
        </span>
        {onOpenLedger && (
          <button onClick={onOpenLedger} className="ws-head-btn" title="换回一列文字的台账视图">
            台账
          </button>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} 300`}
        className="ws-canvas"
        role="img"
        aria-label="世界沙盘画卷：时间河上漂着世界大事，你种的因沿朱线漂向未来"
        onClick={() => setSelected(null)}
      >
        {/* 河床：两条岸线夹出时间河，水面三道波纹缓缓下游 */}
        <path
          d={`M20,${RIVER_TOP} C180,${RIVER_TOP - 10} 380,${RIVER_TOP + 8} ${W - 20},${RIVER_TOP - 4}`}
          fill="none" stroke="var(--nv-border-2)" strokeWidth="1"
        />
        <path
          d={`M20,${RIVER_BOT} C180,${RIVER_BOT + 12} 380,${RIVER_BOT - 6} ${W - 20},${RIVER_BOT + 4}`}
          fill="none" stroke="var(--nv-border-2)" strokeWidth="1"
        />
        <rect x="20" y={RIVER_TOP} width={W - 40} height={RIVER_BOT - RIVER_TOP} fill="var(--nv-surface-2)" opacity="0.45" />
        <g className="ws-water" opacity="0.5">
          <path d={`M40,${RIVER_TOP + 40} q30,-6 60,0 t60,0 t60,0 t60,0 t60,0 t60,0 t60,0 t60,0 t60,0 t60,0`} fill="none" stroke="var(--nv-text-tertiary)" strokeWidth="0.6" />
          <path d={`M40,${RIVER_TOP + 70} q30,6 60,0 t60,0 t60,0 t60,0 t60,0 t60,0 t60,0 t60,0 t60,0 t60,0`} fill="none" stroke="var(--nv-text-tertiary)" strokeWidth="0.6" />
        </g>

        {/* 时间说法：引擎原话落在河岸上方，只罗列、不推算 */}
        {timeMarks.map((m, i) => (
          <g key={`${m.label}-${i}`}>
            <line x1={m.x} y1={RIVER_TOP - 26} x2={m.x} y2={RIVER_TOP - 4} stroke="var(--nv-border-2)" strokeWidth="0.5" />
            <text
              x={Math.min(Math.max(m.x, 44), W - 44)}
              y={RIVER_TOP - 30}
              fontSize="11"
              textAnchor="middle"
              fill={m.current ? "var(--nv-creative)" : "var(--nv-text-tertiary)"}
              fontWeight={m.current ? 500 : 400}
            >
              {m.label}
            </text>
          </g>
        ))}

        {/* 你的船：当前轮的船位，画卷的时间锚 */}
        <g transform={`translate(${shipX}, ${RIVER_TOP + 56})`}>
          <path d="M-14,0 L14,0 L8,9 L-8,9 Z" fill="var(--nv-text-primary)" opacity="0.85" />
          <line x1="0" y1="0" x2="0" y2="-14" stroke="var(--nv-text-primary)" strokeWidth="1.2" />
          <path d="M0,-14 L10,-6 L0,-4 Z" fill="var(--nv-creative)" opacity="0.9" />
          <text y="24" fontSize="11" textAnchor="middle" fill="var(--nv-text-primary)" fontWeight="500">
            你{place ? ` · ${place}` : ""}
          </text>
        </g>

        {/* 事件漩涡：major 朱心、notable 墨心；unknown 雾罩只显轮廓；fresh 墨晕扩散 */}
        {pins.map(({ event: e, x, y, fresh }) => {
          const fogged = e.awareness === "unknown";
          const major = e.importance === "major";
          const r = major ? 11 : 8;
          return (
            <g
              key={e.id}
              className="ws-pin"
              onClick={(ev) => { ev.stopPropagation(); setSelected(fogged ? null : e); }}
            >
              {fresh && <circle className="ws-ripple" cx={x} cy={y} r={r + 6} fill="none" stroke="var(--nv-creative)" strokeWidth="1.5" />}
              <circle cx={x} cy={y} r={r} fill="var(--nv-surface)" stroke={major ? "var(--nv-creative)" : "var(--nv-text-tertiary)"} strokeWidth={major ? 1.6 : 1} />
              <circle cx={x} cy={y} r={3} fill={major ? "var(--nv-creative)" : "var(--nv-text-tertiary)"} />
              {fogged ? (
                <g className="ws-fog">
                  <circle cx={x} cy={y} r={r + 7} fill="var(--nv-surface-2)" opacity="0.85" stroke="var(--nv-text-tertiary)" strokeWidth="0.8" strokeDasharray="3 3" />
                  <text x={x} y={y + 4} fontSize="11" textAnchor="middle" fill="var(--nv-text-tertiary)">雾</text>
                </g>
              ) : (
                <text x={x} y={y - r - 6} fontSize="11" textAnchor="middle" fill="var(--nv-text-secondary)" style={{ maxWidth: 120 }}>
                  {e.place || "不在某处"}
                </text>
              )}
            </g>
          );
        })}

        {/* 朱线因果：已种未熟的因，从船沿河漂向下游（数量真实，不编原话） */}
        {seedCount > 0 && Array.from({ length: Math.min(seedCount, 6) }).map((_, i) => {
          const y0 = RIVER_TOP + 56 + (i - (Math.min(seedCount, 6) - 1) / 2) * 7;
          const y1 = RIVER_TOP + 62 + (i - (Math.min(seedCount, 6) - 1) / 2) * 9;
          return (
            <g key={`seed-${i}`}>
              <path
                d={`M${shipX + 16},${y0} Q${(shipX + W) / 2},${y0 - 14} ${W - 28},${y1}`}
                fill="none" stroke="var(--nv-creative)" strokeWidth="1.1" className="ws-flow" opacity="0.8"
              />
              <circle cx={W - 28} cy={y1} r="3" fill="var(--nv-creative)" opacity="0.7" />
            </g>
          );
        })}
        {seedCount > 0 && (
          <text x={W - 28} y={RIVER_TOP + 96} fontSize="11" textAnchor="end" fill="var(--nv-creative)" opacity="0.85">
            已种 {seedCount} 条因 · 约两拍后成真
          </text>
        )}
      </svg>

      {/* 空态：河还是干的，不装作有水声 */}
      {empty && (
        <div className="ws-empty">
          <p>河还没有水声。推进一轮，或种下一条因，画卷开始记事。</p>
        </div>
      )}

      {/* 此处现状：画卷脚下这块地此刻的样子 */}
      {(world?.here.length ?? 0) > 0 && (
        <p className="ws-here">此处现状：{world!.here.map((h) => String(h.value)).join("；")}</p>
      )}

      {/* 详情卡：点漩涡展开——生产端四个维度全部摊开给作者看 */}
      {selected && (
        <div className="ws-detail">
          <div className="ws-detail-head">
            <span className={selected.importance === "major" ? "ws-detail-major" : "ws-detail-minor"}>
              {selected.importance === "major" ? "大变" : "要闻"}
            </span>
            <span>{SCOPE_LABEL[selected.scope] || selected.scope}</span>
            <span>{selected.place || "不在某处"}</span>
            <span>第 {selected.round} 轮起</span>
            <span>{AWARENESS_LABEL[selected.awareness] || selected.awareness}</span>
            <button onClick={() => setSelected(null)} className="ws-detail-close">收起</button>
          </div>
          <p className="ws-detail-text">{selected.text}</p>
        </div>
      )}

      {world?.notice && <p className="ws-notice">{world.notice}</p>}
    </div>
  );
}

export default WorldScroll;
