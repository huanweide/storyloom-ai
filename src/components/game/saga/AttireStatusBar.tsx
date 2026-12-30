"use client";

import { attireStatusChips, type AttireStatusChip } from "@/core/game/attire-status";

/**
 * 右侧状态栏里的「此刻状态」条：姿态 / 束缚 / 体内物 / 痕迹 / 伤势。
 * 数据来自人物卡的同一份 attire（服务端权威），随每次动作后的重新读取实时刷新。
 */
export function AttireStatusBar({
  attire,
  className = "",
  emptyText = "身上没有束缚、体内物、痕迹与伤势。",
  showClothing = false,
}: {
  attire: unknown;
  className?: string;
  emptyText?: string;
  showClothing?: boolean;
}) {
  const chips: AttireStatusChip[] = attireStatusChips(attire, { clothing: showClothing });
  const summary = chips.map((c) => `${c.tag}·${c.label}`).join("；");
  return (
    <div
      className={`asb${className ? ` ${className}` : ""}`}
      data-attire-status
      data-status-count={chips.length}
      aria-label={chips.length ? `此刻状态：${summary}` : "此刻状态：无"}
    >
      <div className="asb-head">
        <span>此刻状态</span>
        <span className="asb-count">{chips.length ? `${chips.length} 项生效中` : "无束缚"}</span>
      </div>
      {chips.length > 0 ? (
        <div className="asb-chips">
          {chips.map((c) => (
            <span
              key={c.key}
              className={`asb-chip asb-${c.kind}${c.grade ? ` is-grade-${c.grade}` : ""}`}
              data-status-kind={c.kind}
              data-status-grade={c.grade || undefined}
              title={c.detail || `${c.tag}：${c.label}`}
              aria-label={c.detail || `${c.tag}：${c.label}`}
            >
              <i>{c.tag}</i>
              {c.label}
            </span>
          ))}
        </div>
      ) : (
        <p className="asb-empty">{emptyText}</p>
      )}
    </div>
  );
}
