"use client";

/**
 * WorldHudPanel —— 世界状态三区（2026-12-19 · 借鉴 InkOS Play 的 HUD：此刻 / 此时在场 / 手边的东西）
 *
 * 数据来自每回合结算后落库的世界图投影（GET /api/game/saga/[sagaId]/world-graph?sessionId=...）。
 * 默认收起只占一行：时间 · 所在 · 在场；点开看三区（所在与状态 / 在场与关系 / 持有与证据）。
 * 展开/收起记在本地存储里；换会话或回合数变化时自动重取，读不到（还没结算过）就不显示。
 */

import { useEffect, useState } from "react";

export interface WorldHudProjection {
  time: string | null;
  playerLabel: string;
  location: string[];
  present: string[];
  holding: string[];
  status: string[];
  relations: string[];
  evidence: string[];
  brief: string;
}

interface WorldHudPanelProps {
  sagaId: string;
  sessionId: string | null;
  /** 回合数等变化时重取（例如 turns.length） */
  refreshKey?: number | string | null;
  defaultOpen?: boolean;
  /** 本轮回执（v3.22.0）：模型提的世界变动有没有被采用——展开时显示在底部，空则不占位。 */
  note?: string | null;
}

const OPEN_KEY = "novel-smith:world-hud-open";

function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function toProjection(raw: unknown): WorldHudProjection | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  if (!Array.isArray(p.location)) return null;
  return {
    time: typeof p.time === "string" ? p.time : null,
    playerLabel: typeof p.playerLabel === "string" && p.playerLabel ? p.playerLabel : "你",
    location: asStringArray(p.location),
    present: asStringArray(p.present),
    holding: asStringArray(p.holding),
    status: asStringArray(p.status),
    relations: asStringArray(p.relations),
    evidence: asStringArray(p.evidence),
    brief: typeof p.brief === "string" ? p.brief : "",
  };
}

export function WorldHudPanel({ sagaId, sessionId, refreshKey, defaultOpen = false, note }: WorldHudPanelProps) {
  const [projection, setProjection] = useState<WorldHudProjection | null>(null);
  const [round, setRound] = useState<number | null>(null);
  const [open, setOpen] = useState(defaultOpen);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(OPEN_KEY);
      if (saved === "1") setOpen(true);
      else if (saved === "0") setOpen(false);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!sagaId || !sessionId) {
      setProjection(null);
      setRound(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/game/saga/${encodeURIComponent(sagaId)}/world-graph?sessionId=${encodeURIComponent(sessionId)}`
        );
        const json = await res.json().catch(() => null);
        if (cancelled) return;
        if (res.ok && json?.ok) {
          const next = toProjection(json.projection);
          setProjection(next);
          setRound(typeof json.round === "number" ? json.round : null);
          setError(null);
        } else if (res.status === 404) {
          // 还没结算过 / 会话不属于这个游戏本：不摆空壳
          setProjection(null);
          setRound(null);
          setError(null);
        } else {
          setError((json && typeof json.error === "string" && json.error) || "世界状态暂时读不到");
        }
      } catch {
        if (!cancelled) setError("世界状态暂时读不到");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sagaId, sessionId, refreshKey]);

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(OPEN_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  if (!projection) {
    if (!error) return null;
    return (
      <section
        aria-label="世界状态"
        className="mx-[26px] mb-2 shrink-0 border border-[var(--nv-border-2)] bg-[var(--nv-surface-1)] px-3 py-1.5 text-[11px] text-[var(--nv-warning)]"
      >
        {error}
      </section>
    );
  }

  const summaryParts: string[] = [];
  if (projection.time) summaryParts.push(projection.time);
  if (projection.location.length) summaryParts.push(projection.location.join("、"));
  if (projection.present.length) summaryParts.push(`在场 ${projection.present.join("、")}`);

  return (
    <section
      aria-label="世界状态"
      className="mx-[26px] mb-2 shrink-0 border border-[var(--nv-border-2)] bg-[var(--nv-surface-1)]"
    >
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-[11px] tracking-[0.2em] text-[var(--nv-text-tertiary)] transition-colors hover:text-[var(--nv-text-primary)]"
      >
        <span className="shrink-0">世 界 状 态</span>
        {!open && summaryParts.length > 0 && (
          <span className="min-w-0 flex-1 truncate text-[11px] tracking-normal text-[var(--nv-text-secondary)]">
            {summaryParts.join(" · ")}
          </span>
        )}
        {open && <span className="flex-1" />}
        {round != null && (
          <span className="shrink-0 text-[10px] tracking-normal text-[var(--nv-text-tertiary)]">第 {round} 轮</span>
        )}
        <span className="shrink-0 text-[10px] tracking-normal">{open ? "收起" : "展开"}</span>
      </button>

      {open && (
        <div className="grid gap-2 border-t border-[var(--nv-border-2)] px-3 py-2.5 text-[12px] leading-6 md:grid-cols-3">
          <div className="min-w-0">
            <div className="text-[10px] tracking-[0.2em] text-[var(--nv-text-tertiary)]">此 刻</div>
            <div className="text-[var(--nv-text-primary)]">
              {projection.location.length ? projection.location.join("、") : "尚未明确所在"}
            </div>
            <div className="text-[11px] text-[var(--nv-text-secondary)]">
              {projection.time ? `时间：${projection.time}` : "时间未定"}
              {projection.status.length ? ` · ${projection.status.join(" · ")}` : ""}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-[10px] tracking-[0.2em] text-[var(--nv-text-tertiary)]">此 时 在 场</div>
            <div className="text-[var(--nv-text-primary)]">
              {projection.present.length ? projection.present.join("、") : "看不出还有谁在"}
            </div>
            {projection.relations.length > 0 && (
              <div className="text-[11px] text-[var(--nv-text-secondary)]">{projection.relations.join(" · ")}</div>
            )}
          </div>
          <div className="min-w-0">
            <div className="text-[10px] tracking-[0.2em] text-[var(--nv-text-tertiary)]">手 边 的 东 西</div>
            <div className="break-words text-[var(--nv-text-primary)]">
              {projection.holding.length ? projection.holding.join("、") : "两手空空"}
            </div>
            {projection.evidence.length > 0 && (
              <div className="text-[11px] text-[var(--nv-text-secondary)]">{projection.evidence.join(" · ")}</div>
            )}
          </div>
          {note && (
            <div className="border-t border-[var(--nv-border-2)] pt-1.5 text-[11px] text-[var(--nv-text-secondary)] md:col-span-3">
              {note}
            </div>
          )}
        </div>
      )}

      {error && <div className="px-3 pb-2 text-[11px] text-[var(--nv-warning)]">{error}</div>}
    </section>
  );
}
