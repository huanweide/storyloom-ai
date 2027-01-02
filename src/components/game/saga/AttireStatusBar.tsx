"use client";

import { bodyState, type BodyState } from "@/core/game/body-state";
import ui from "./DeskRealtime.module.css";
import { attireStatusChips, type AttireStatusChip } from "@/core/game/attire-status";

/**
 * 右侧状态栏里的「此刻状态」条：姿态 / 束缚 / 体内物 / 痕迹 / 伤势。
 * 数据来自人物卡的同一份 attire（服务端权威），随每次动作后的重新读取实时刷新。
 */
export function AttireStatusBar({
  attire,
  body,
  className = "",
  emptyText = "身上没有束缚、体内物、痕迹与伤势。",
  showClothing = false,
}: {
  attire: unknown;
  body?: BodyState;
  className?: string;
  emptyText?: string;
  showClothing?: boolean;
}) {
  const chips: AttireStatusChip[] = attireStatusChips(attire, { clothing: showClothing });
  if (showClothing) {
    const pieces=chips.find(c=>c.kind==="clothing")?.pieces ?? [];
    const physical = body ?? bodyState({attire});
    const remaining = chips.filter(c=>!["clothing","pose","restraint"].includes(c.kind) &&
      !(c.kind==="insertable" && /口中|嘴里|口里/.test(c.label) && physical.speech!=="clear"));
    const count = physical.tags.length+remaining.length;
    return <section className={ui.status} aria-label="此刻状态" aria-live="polite" data-attire-status data-status-count={count}>
      <div className={ui.count}>
        <span>{attire ? `穿戴 ${pieces.length} 件` : "穿戴未详"}</span>
      </div>
      {pieces.length>0 && <dl className={ui.pieces}>
        {pieces.map(piece=><div key={piece.slot}><dt>{piece.label}</dt><dd>{piece.name}</dd></div>)}
      </dl>}
      <div className={ui.conditionHead}>
        <span>状态</span>
        {count ? <small>{count} 项</small> : <span>{body || attire ? "无异常" : "未详"}</span>}
      </div>
      {count>0 && <ul className={ui.conditions} aria-label="生效中的状态">
        {physical.tags.map(tag=><li key={tag.id} data-condition={tag.id}>
          <strong>{tag.label}</strong><span>{tag.effect}</span>
        </li>)}
        {remaining.map(c=><li key={c.key} data-status-kind={c.kind} data-status-grade={c.grade} title={c.detail}>
          <strong>{c.tag}</strong><span>{c.label}</span>
        </li>)}
      </ul>}
    </section>;
  }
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
