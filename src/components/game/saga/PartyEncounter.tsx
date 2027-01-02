"use client";

/**
 * 由头卡 · 坊市里的「遇见一个人」（2027-01-02 用户令）
 *
 * 点击队伍里的某人，不再弹「确定组队」这种无理由的表态，而是揭出一张 ? / ! 由头卡：
 * 一个客观发生的小事件 + 一句把球递回对方的起手问话。
 * 「就此搭话」才带这句进入往来，往哪走由聊天自己长出来；「换个由头」原地重掷（不烧模型）。
 *
 * 视觉：受控玻璃态悬浮（.zm-market-*），朱墨配色、按下有落点，只作用于坊市交互层，
 * 不改全局纸本纪律。
 */

import type { PartyOpening } from "@/core/game/party-encounter";

interface Props {
  opening: PartyOpening;
  disabled?: boolean;
  /** 就此搭话：把人名与起手问句带进往来，不替玩家表态组队 */
  onBeginChat: (name: string, opener: string) => void;
  /** 换个由头：原地换一张开头 */
  onReroll: () => void;
  /** 先不理：收起由头卡 */
  onDismiss: () => void;
}

const CAMP_LABEL: Record<PartyOpening["camp"], string> = {
  ally: "同行者",
  neutral: "立场未明",
  hostile: "对立",
};

export function PartyEncounter({
  opening,
  disabled,
  onBeginChat,
  onReroll,
  onDismiss,
}: Props) {
  return (
    <div className="zm-market-encounter" role="group" aria-label={`与 ${opening.name} 的由头`}>
      <div className="zm-market-head">
        <span
          className={`zm-market-sigil zm-market-sigil-${opening.sigil === "!" ? "bang" : "query"}`}
          aria-hidden="true"
        >
          {opening.sigil}
        </span>
        <span className="zm-market-title">{opening.title}</span>
        <em className={`zm-market-camp zm-market-camp-${opening.camp}`}>
          {opening.name} · {CAMP_LABEL[opening.camp]}
        </em>
      </div>
      <p className="zm-market-line">{opening.line}</p>
      <p className="zm-market-opener" title="把这句话带进往来，就这样搭上话">
        「{opening.opener}」
      </p>
      <div className="zm-market-acts">
        <button
          type="button"
          className="zm-market-btn zm-market-btn-go"
          disabled={disabled}
          onClick={() => onBeginChat(opening.name, opening.opener)}
        >
          就此搭话
        </button>
        <button
          type="button"
          className="zm-market-btn"
          disabled={disabled}
          onClick={onReroll}
          title="换一个事件开头（不消耗回合，也不烧模型）"
        >
          换个由头
        </button>
        <button
          type="button"
          className="zm-market-btn zm-market-btn-quiet"
          disabled={disabled}
          onClick={onDismiss}
        >
          先不理
        </button>
      </div>
    </div>
  );
}
