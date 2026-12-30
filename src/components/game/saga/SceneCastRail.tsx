"use client";

import { useState } from "react";
import { ageMark } from "./role-age";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { silhouetteForCharacter } from "@/core/game/appearance-profile";
import type { NpcDetachView, ScheduleCompliantAction } from "@/core/game/npc-schedule";
import "./SceneCastRail.css";

export interface SceneCastMember {
  name: string;
  role?: string;
  age?: number | null;
  gender?: string;
  src?: string;
  sleeping?: boolean;
  locked?: boolean;
  schedule?: NpcDetachView;
  sheet?: Record<string, unknown>;
}

export interface SceneCastRailProps {
  cast: SceneCastMember[];
  selected?: string;
  onSelect?: (name: string) => void;
  onTalk?: (name: string) => void;
  onInteract?: (name: string) => void;
  onCompliantAction?: (name: string, action: ScheduleCompliantAction) => void;
  onInterrupt?: (name: string) => void;
  onOpenChange?: (open: boolean) => void;
  busy?: boolean;
  defaultOpen?: boolean;
  label?: string;
  emptyText?: string;
  /** 若场景顶部有固定标题/按钮条，传 true 避开牌匾 */
  avoidTopBar?: boolean;
}

function CastPortrait({ who }: { who: SceneCastMember }) {
  const [failedSrc, setFailedSrc] = useState("");
  const fallback = silhouetteForCharacter({ gender: who.gender, age: who.age });
  const chosen = who.src && failedSrc !== who.src ? who.src : fallback;
  return (
    <img
      src={chosen}
      alt={who.name}
      onError={() => {
        if (who.src && failedSrc !== who.src) setFailedSrc(who.src);
      }}
    />
  );
}

/**
 * 全局统一右侧可收起「在场人物」侧栏（包 1 · 全局底座）
 *   - 默认收起，不压顶部牌匾；
 *   - 展开显示真实在场角色卡 + 解离态标签（如有）；
 *   - 不放「看卡」按钮（点头像仍触发角色卡总线）；
 *   - 常规态显示「交谈 | 交互」；解离态锁死常规私交，只开放场景合规接入与打断入口。
 */
export function SceneCastRail({
  cast,
  selected = "",
  onSelect,
  onTalk,
  onInteract,
  onCompliantAction,
  onInterrupt,
  onOpenChange,
  busy = false,
  defaultOpen = false,
  label = "在场",
  emptyText = "此刻暂无人影",
  avoidTopBar = false,
}: SceneCastRailProps) {
  const [open, setOpen] = useState(defaultOpen);
  const toggle = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };

  if (!open) {
    return (
      <button
        type="button"
        className="scr-tab"
        data-testid="scene-cast-rail-tab"
        onClick={() => toggle(true)}
        aria-label={`展开${label}人物侧栏`}
      >
        ‹ {label} · {cast.length}
      </button>
    );
  }

  return (
    <aside
      className={`scr-rail${avoidTopBar ? " is-overlay-top" : ""}`}
      data-testid="scene-cast-rail"
      aria-label={`${label}人物侧栏`}
    >
      <div className="scr-head">
        <b>{label} · {cast.length}</b>
        <button
          type="button"
          className="scr-toggle"
          onClick={() => toggle(false)}
          aria-label="收起侧栏"
        >
          收起 ›
        </button>
      </div>
      <div className="scr-list">
        {cast.length === 0 ? (
          <p className="scr-empty">{emptyText}</p>
        ) : (
          cast.map((p) => {
            const detached = !!p.schedule?.detached;
            const statusText = p.sleeping
              ? "已睡"
              : detached
                ? p.schedule?.reason || p.schedule?.label || p.role || "在场"
                : p.role || "在场";
            const ageText = p.age != null ? ageMark(p.age) : "";
            const subLine = [ageText, statusText].filter(Boolean).join(" · ");
            return (
              <article
                key={p.name}
                className="scr-card"
                data-selected={selected === p.name ? "1" : undefined}
                data-detached={detached ? "1" : undefined}
                data-npc={p.name}
              >
                <div className="scr-person">
                  <button
                    type="button"
                    className="scr-ava"
                    disabled={busy||p.locked}
                    title={p.name}
                    aria-label={p.name}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!busy&&!p.locked) requestCharacterCard(p.name, p.sheet || { name: p.name, role: p.role, age: p.age, gender: p.gender, portrait: p.src });
                    }}
                  >
                    <CastPortrait who={p} />
                  </button>
                  <button
                    type="button"
                    className="scr-person"
                    disabled={busy}
                    onClick={() => onSelect?.(selected === p.name ? "" : p.name)}
                  >
                    <span className="scr-meta">
                      <span className="scr-name-row">
                        <b>{p.name}</b>
                        {detached && p.schedule?.label && (
                          <span className="scr-badge" data-testid={`npc-detach-${p.name}`}>{p.schedule.label}</span>
                        )}
                      </span>
                      <small>{subLine}</small>
                    </span>
                  </button>
                </div>

                <div className="scr-btns">
                  {detached ? (
                    <>
                      {(p.schedule?.allowedActions || []).map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          disabled={busy}
                          onClick={() => onCompliantAction ? onCompliantAction(p.name, a) : onTalk?.(p.name)}
                        >
                          {a.label}
                        </button>
                      ))}
                      {p.schedule?.interruptLabel && (
                        <button
                          type="button"
                          className="is-interrupt"
                          disabled={busy}
                          onClick={() => onInterrupt ? onInterrupt(p.name) : onInteract?.(p.name)}
                        >
                          {p.schedule.interruptLabel}
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      {!p.sleeping && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onTalk?.(p.name)}
                        >
                          交谈
                        </button>
                      )}
                      <button
                        type="button"
                        className="is-primary"
                        disabled={busy}
                        onClick={() => (onInteract ? onInteract(p.name) : onTalk?.(p.name))}
                      >
                        交互
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </aside>
  );
}
