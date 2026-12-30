"use client";

/**
 * 尝试回执条（2026-12-19）—— 贴在正文下面的一行「这一拍到哪儿了」。
 *
 * 背景：引擎早就算好了 attemptLabel / attemptNote / attemptHint 并存进 extensions.attempts，
 * 但页面从来没有渲染过 → 真机里玩家看到的只有正文，判定结果=黑箱，未定=「什么都没发生」。
 *
 * 设计约束（来自项目既有定调）：
 *   · 不弹窗、不宣判、不出现「你失败了 / 游戏结束 / 你死了」。
 *   · 默认只占一行（低调入场动画 / 可点开看依据与下一步），不抢阅读。
 *   · 未定档必须明说「还在走」并给 fail-forward 的去处提示，而不是静默。
 */

import { useState } from "react";
import {
  attemptTone,
  attemptNextStep,
  attemptSourceLabel,
  isAttemptSource,
  type AttemptOutcome,
  type AttemptTone,
} from "@/core/game/attempt";

const TONE_COLOR: Record<AttemptTone, string> = {
  good: "var(--nv-success)",
  mixed: "var(--nv-creative)",
  blocked: "var(--nv-warning)",
  grim: "var(--nv-danger)",
  neutral: "var(--nv-text-tertiary)",
};

const VALID: AttemptOutcome[] = ["undecided", "gained", "costly", "blocked", "fatal"];

function asOutcome(v?: string): AttemptOutcome {
  return VALID.includes(v as AttemptOutcome) ? (v as AttemptOutcome) : "undecided";
}

interface Props {
  outcome?: string;
  label?: string;
  note?: string;
  hint?: string;
  /** 判定来源（XAI）：result_line / god_mode / item_evidence / default */
  source?: string;
  /** 是否播放入场轻弹/圆点脉冲；旧回合刷新时不重播（避免整屏一起抖） */
  animate?: boolean;
}

export function AttemptReceipt({ outcome, label, note, hint, source, animate = true }: Props) {
  const [open, setOpen] = useState(false);
  if (!label) return null;

  const known = VALID.includes(outcome as AttemptOutcome);
  const o = asOutcome(outcome);
  const tone = attemptTone(o);
  const color = TONE_COLOR[tone];
  const next = known ? attemptNextStep(o) : "";
  const sourceLabel = source && isAttemptSource(source) ? attemptSourceLabel(source) : "";

  return (
    <div className={`${animate ? "nv-attempt-enter " : ""}mt-3 mb-1 select-none`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="点开看：这一轮判定的依据与下一步"
        className="group/att flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11.5px] leading-5 transition-colors hover:bg-[var(--nv-surface-2)]"
        style={{ borderColor: `color-mix(in oklab, ${color} 38%, transparent)` }}
      >
        <span
          aria-hidden
          className={`${animate ? "nv-attempt-dot " : ""}inline-block h-1.5 w-1.5 shrink-0 rounded-full`}
          style={{ background: color }}
        />
        <span className="font-serif tracking-wide" style={{ color }}>
          {label}
        </span>
        <span className="ml-auto shrink-0 text-[10px] text-[var(--nv-text-muted)] opacity-0 transition-opacity group-hover/att:opacity-100 group-focus-visible/att:opacity-100">
          {open ? "收起" : "依据 · 下一步"}
        </span>
      </button>
      {open && (
        <div className="mt-1 space-y-1 rounded-lg border border-[var(--nv-border-2)] bg-[var(--nv-surface-1)]/70 px-3 py-2 text-[11.5px] leading-relaxed text-[var(--nv-text-secondary)]">
          {sourceLabel && <p>判定来源：{sourceLabel}</p>}
          {note && <p>判定依据：{note}</p>}
          {hint && <p className="opacity-85">{hint}</p>}
          {next && (
            <p style={{ color }} className="pt-0.5">
              下一步：{next}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
