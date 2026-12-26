"use client";

/**
 * 回合回执卡（v3.80.0 · 跑团桌面）
 *
 * 贴在本回合正文下面的一张戏外记录：这一拍的判定档位、拍点、谁的关系动了、得了什么、
 * 哪条钟走到了几、时辰。它是桌面记录，不写成小说句子，也不抢正文——默认折成一行，点开看明细。
 * 与尝试回执条（AttemptReceipt）分工：那条说「尝试律档位」，这张说「规则层到底改了什么」。
 */

import { itemOpWords, receiptDigest, type TurnReceipt } from "@/core/game/turn-receipt";

interface Props {
  receipt: TurnReceipt;
  /** 新到的一回合播入场动画；刷新回装的旧回合不重播 */
  animate?: boolean;
}

export function TurnReceiptCard({ receipt: r, animate = false }: Props) {
  const digest = receiptDigest(r);
  return (
    <details
      className={`zd-receipt${animate ? " is-new" : ""}`}
      data-testid="turn-receipt-card"
      data-round={r.round}
    >
      <summary title="点开看这一回合规则层记下了什么">
        <span className="zd-receipt-stamp" aria-hidden>据</span>
        <span className="zd-receipt-k">第 {r.round} 回合 · 桌上记录</span>
        {digest && <span className="zd-receipt-digest">{digest}</span>}
        <svg className="zd-receipt-chev" width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="zd-receipt-body">
        {r.beat && (
          <p className="zd-receipt-beat"><span>这一拍</span>{r.beat}</p>
        )}
        {r.verdict && (r.verdict.label || r.verdict.note || r.verdict.hint) && (
          <div className="zd-receipt-row">
            <span className="zd-receipt-k2">判定</span>
            <div>
              {r.verdict.label && <strong className="zd-receipt-verdict">{r.verdict.label}</strong>}
              {r.verdict.note && <p>{r.verdict.note}</p>}
              {r.verdict.hint && <p className="zd-receipt-dim">{r.verdict.hint}</p>}
            </div>
          </div>
        )}
        {r.people.length > 0 && (
          <div className="zd-receipt-row">
            <span className="zd-receipt-k2">人心</span>
            <ul className="zd-receipt-list">
              {r.people.map((p, i) => (
                <li key={`${p.name}-${i}`}>
                  <b>{p.name}</b>
                  <span className="zd-receipt-delta">{p.words.length ? p.words.join("　") : "神色微动"}</span>
                  {p.note && <em>—— {p.note}</em>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {(r.items.length > 0 || r.titles.length > 0) && (
          <div className="zd-receipt-row">
            <span className="zd-receipt-k2">得失</span>
            <ul className="zd-receipt-list">
              {r.items.map((it, i) => (
                <li key={`${it.name}-${i}`}>
                  <span className="zd-receipt-op">{itemOpWords(it.op)}</span>
                  <b>{it.name}</b>
                  {it.qty > 1 && <em>×{it.qty}</em>}
                </li>
              ))}
              {r.titles.map((t) => (
                <li key={`title-${t}`}>
                  <span className="zd-receipt-op">称号</span>
                  <b>{t}</b>
                </li>
              ))}
            </ul>
          </div>
        )}
        {r.clocks.length > 0 && (
          <div className="zd-receipt-row">
            <span className="zd-receipt-k2">时钟</span>
            <ul className="zd-receipt-list">
              {r.clocks.map((c, i) => (
                <li key={`${c.name}-${c.label}-${i}`}>
                  <b>{c.name} · {c.label}</b>
                  <span className="zd-receipt-delta zd-num">{c.from} → {c.to}</span>
                  {c.alarm && <span className="zd-receipt-alarm">越线</span>}
                  {c.note && <em>—— {c.note}</em>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {r.time && (
          <div className="zd-receipt-row">
            <span className="zd-receipt-k2">时辰</span>
            <p>{r.time}</p>
          </div>
        )}
      </div>
    </details>
  );
}
