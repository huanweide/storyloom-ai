"use client";

/**
 * 流式正文块（2027-01-02）。
 *
 * 只有这两块订阅 sagaStreamBuffer——逐 token 到来时，重渲染被关在这一小块里，
 * gamesaga 页面组件（5000 行）不再跟着每个 token 重跑。
 * 段落排版与改前一致：按行拆段、末段带打字光标、「你的选择」头照旧。
 */

import { useSyncExternalStore, type ReactNode } from "react";
import { sagaStreamBuffer } from "@/core/game/stream-buffer";

const EMPTY = () => "";

function subscribe(cb: () => void) {
  return sagaStreamBuffer.subscribe(cb);
}
function getSnapshot() {
  return sagaStreamBuffer.get();
}

function StreamParas({ text }: { text: string }) {
  const paras = text.split(/\n+/).filter(Boolean);
  const list = paras.length > 0 ? paras : [""];
  return (
    <>
      {list.map((para, pi) => (
        <p key={pi}>
          {para}
          {pi === list.length - 1 && <span className="nv-typing-caret" aria-hidden />}
        </p>
      ))}
    </>
  );
}

/** 无「你的选择」头时的流式正文；streamed 为空时显示 fallback。 */
export function StreamingProse({ fallback }: { fallback?: ReactNode }) {
  const streamed = useSyncExternalStore(subscribe, getSnapshot, EMPTY);
  if (!streamed) return <>{fallback ?? null}</>;
  return (
    <div className="zm-turn zm-prose">
      <StreamParas text={streamed} />
    </div>
  );
}

/**
 * 回合列表末尾的流式占位块：玩家一提交行动就有「你的选择」头，
 * 正文在它下面长出来；done 时同 id 的正式 turn 顶替，结构不变不闪。
 */
export function StreamingTurn({
  pendingTurn,
  nextRound,
}: {
  pendingTurn: { round: number; playerAction: string } | null;
  nextRound: number;
}) {
  const streamed = useSyncExternalStore(subscribe, getSnapshot, EMPTY);
  if (!streamed && !pendingTurn) return null;
  return (
    <div id={`turn-${pendingTurn?.round ?? nextRound}`} className="group/turn relative scroll-mt-4">
      {pendingTurn?.playerAction && !/^开始(游戏|本章)$/.test(pendingTurn.playerAction) && (
        <div className="nv-choice-enter mb-2 border-l-2 border-[var(--nv-creative)]/35 pl-3">
          <div className="flex items-center gap-2">
            <span className="font-serif text-[9px] tracking-[0.2em] text-[var(--nv-creative)]/75">你的选择</span>
          </div>
          <p className="mt-0.5 whitespace-pre-wrap font-serif text-[12.5px] italic leading-6 text-[var(--nv-text-secondary)]">
            {pendingTurn.playerAction}
          </p>
        </div>
      )}
      <div className="zm-turn zm-prose">
        <StreamParas text={streamed} />
      </div>
    </div>
  );
}
