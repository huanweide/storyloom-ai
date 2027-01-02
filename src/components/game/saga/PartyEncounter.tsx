"use client";

/**
 * 由头卡 · 坊市里的「遇见一个人」（2027-01-02 用户令）
 *
 * 点击队伍里的某人，不再弹「确定组队」这种无理由的表态，而是揭出一簇 ? / ! 由头卡：
 * 一个客观发生的小事件 + 一句把球递回对方的起手问话。
 * 「就此搭话」才带这句进入往来，往哪走由聊天自己长出来；「换个由头」原地重掷（不烧模型）。
 *
 * 2027-01-02 二轮（用户令「问号叹号要井喷式慢慢涌入」）：
 *   openings 给一簇（默认 3 张）时，按序错峰淡入（每张 110ms）——像街面上几件事同时凑到眼前；
 *   点一张就选中它，卡片正文跟着换；仍旧只「就此搭话」才进往来。
 *   单张 opening 调用保持原样（向后兼容）。
 *
 * 视觉：受控玻璃态悬浮（.zm-market-*），朱墨配色、按下有落点，只作用于坊市交互层，
 * 不改全局纸本纪律。
 */

import { useEffect, useState } from "react";
import type { PartyOpening } from "@/core/game/party-encounter";

interface Props {
  /** 单张由头（兼容旧调用） */
  opening?: PartyOpening;
  /** 一簇由头：井喷式慢慢涌入（给了就按它渲染，可点选哪一张） */
  openings?: PartyOpening[];
  disabled?: boolean;
  /** 就此搭话：把人名与起手问句带进往来，不替玩家表态组队 */
  onBeginChat: (name: string, opener: string) => void;
  /** 换个由头：原地换一簇开头 */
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
  openings,
  disabled,
  onBeginChat,
  onReroll,
  onDismiss,
}: Props) {
  const list = openings && openings.length > 0 ? openings : opening ? [opening] : [];
  const [pick, setPick] = useState(0);
  // 换一簇（换个由头）时回到第一张
  const lead = list[0]?.variant ?? -1;
  useEffect(() => {
    setPick(0);
  }, [lead, list.length]);

  if (list.length === 0) return null;
  const idx = Math.min(pick, list.length - 1);
  const current = list[idx];

  return (
    <div className="zm-market-encounter" role="group" aria-label={`与 ${current.name} 的由头`}>
      {list.length > 1 && (
        <div className="zm-market-burst" aria-label="涌来的由头">
          {list.map((o, i) => (
            <button
              key={o.variant}
              type="button"
              className={`zm-market-spark zm-market-spark-${o.sigil === "!" ? "bang" : "query"}${i === idx ? " is-on" : ""}`}
              style={{ animationDelay: `${i * 110}ms` }}
              aria-pressed={i === idx}
              disabled={disabled}
              onClick={() => setPick(i)}
              title={`${o.title}：${o.line}`}
            >
              <b aria-hidden="true">{o.sigil}</b>
              <span>{o.title}</span>
            </button>
          ))}
        </div>
      )}
      <div className="zm-market-head">
        <span
          className={`zm-market-sigil zm-market-sigil-${current.sigil === "!" ? "bang" : "query"}`}
          aria-hidden="true"
        >
          {current.sigil}
        </span>
        <span className="zm-market-title">{current.title}</span>
        <em className={`zm-market-camp zm-market-camp-${current.camp}`}>
          {current.name} · {CAMP_LABEL[current.camp]}
        </em>
      </div>
      <p className="zm-market-line">{current.line}</p>
      <p className="zm-market-opener" title="把这句话带进往来，就这样搭上话">
        「{current.opener}」
      </p>
      <div className="zm-market-acts">
        <button
          type="button"
          className="zm-market-btn zm-market-btn-go"
          disabled={disabled}
          onClick={() => onBeginChat(current.name, current.opener)}
        >
          就此搭话
        </button>
        <button
          type="button"
          className="zm-market-btn"
          disabled={disabled}
          onClick={onReroll}
          title="换一阵事件开头（不消耗回合，也不烧模型）"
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
